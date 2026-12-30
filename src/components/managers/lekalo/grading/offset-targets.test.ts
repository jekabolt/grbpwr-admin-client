import { readFile } from 'node:fs/promises';
import { it, expect, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { readShirtSizeState, checkShirtSize } from '../size-range';
import { shirtSeamStorageKey, seamSpanFromSide } from '../sewing';
import { planSeamWalk } from '../seam-walk';
import { updateSectionEase } from '../seam-pressing';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';
import { verifyOffsetTargets } from './offset-targets';
import { offsetChecks, offsetDraft } from './seam-offset';
import { sizeOffsetProject } from './offset-project';
import { collectSizeRange, restoreSizeRange } from './grade-archive';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
it.skipIf(!source)(
  'preserves planned ease in L when changing armhole depth, including history and a cold M project ZIP',
  async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    try {
      const file = async (path: string) =>
        new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
      const files = {
        file: await file(source!),
        rul: await file(source!.replace(/\.dxf$/i, '.rul')),
      };
      const { fixture: owner, source: original } = await readShirtPatternSource(files, 'M');
      const { fixture: raw } = await readShirtPatternSource(files, 'L');
      const initial = readShirtSizeState(raw).fixture;
      const [side, arm] = ['Right side', 'R armhole 1'].map(
        (name) => initial.seams.find((s) => s.name === name)!,
      );
      const sections = planSeamWalk(initial, arm);
      if (sections.status !== 'ready') throw Error(sections.message);
      const overrides = [side, arm].map(({ id, name, sideA, sideB, direction, stitchOn }) => ({
        id,
        name,
        direction,
        stitchOn,
        preserveBaseGeometry: true as const,
        a: seamSpanFromSide(sideA),
        b: seamSpanFromSide(sideB),
        ...(id === side.id
          ? { plannedRatio: 1.00055 }
          : {
              notchSections: true as const,
              sectionEase: updateSectionEase(undefined, sections.sections[1].key, -1),
            }),
      }));
      const key = shirtSeamStorageKey(raw);
      const saved = JSON.stringify(overrides);
      store.set(key, saved);
      const doc = readShirtSizeState(raw);
      const inherited = (await collectSizeRange(files, owner))!;
      expect(inherited.rows).toHaveLength(0);
      expect(inherited.seamEdits?.[0].seams).toEqual(doc.seams);
      expect((await collectSizeRange(files, raw))?.seamEdits).toBeUndefined();
      const before = checkShirtSize(doc.fixture, 'mm', 0.2);
      expect(before.find((c) => c.seam.id === side.id)?.report.length).toBe('OUTSIDE');
      expect(before.find((c) => c.seam.id === arm.id)?.report.sections[1].deviation).toBeCloseTo(
        -0.17,
        2,
      );
      let undo!: () => void, redo!: () => void;
      const save = sizeOffsetProject(
        owner,
        doc,
        {},
        (a, b, write) => {
          write(b);
          undo = () => write(a);
          redo = () => write(b);
        },
        () => {},
      );
      const draft = offsetDraft({ doc, save }, side.id, [
        { side: 0, line: 'stitch', depth: true, mm: 8, blend: 60 },
      ])!;
      const verify = (edits: typeof doc.seams) =>
        verifyOffsetTargets(raw, doc.fixture, draft.candidate, edits, new Set(['FP_R']));
      verify(doc.seams);
      for (const bad of [
        { a: { ...overrides[0].a, from: 'gone' } },
        { replaceBaseSpans: true as const },
        { aTail: [overrides[1].a] },
        { symmetryPeer: 'other' },
        { plannedRatio: 2 },
        { preserveBaseGeometry: undefined },
      ])
        expect(() => verify([{ ...overrides[0], ...bad }])).toThrow();
      expect(() => verify([...doc.seams, doc.seams[1]])).toThrow();
      expect(() =>
        verify([{ ...overrides[1], sectionEase: updateSectionEase(undefined, 'missing', -1) }]),
      ).toThrow();
      const after = offsetChecks(doc.fixture, draft, 'mm', 0.2);
      expect(after.state.get(side.id)).toBe('Resolved');
      expect(after.rows.find((c) => c.seam.id === arm.id)?.report.notchWarning).toBe(true);
      expect(
        offsetChecks(doc.fixture, draft, '%', 0.02).rows.find((c) => c.seam.id === side.id)?.report
          .length,
      ).toBe('OUTSIDE');
      expect(
        offsetChecks(doc.fixture, draft, 'mm').rows.find((c) => c.seam.id === side.id)?.report
          .length,
      ).toBe('NOT CHECKED');
      store.set(key, JSON.stringify([overrides[0]]));
      expect(() => draft.apply()).toThrow('changed');
      expect(store.size).toBe(1);
      store.set(key, saved);
      draft.apply();
      expect(store.get(key)).toBe(saved);
      undo();
      expect(store).toEqual(new Map([[key, saved]]));
      redo();
      const { blob } = await makeShirtProjectDownload(owner, original, {
        placements: owner.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
          pieceId,
          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
          translationM: positionM,
          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        })),
        gradingRules: files.rul,
        editable: { geometry: readShirtSizeState(owner).geometry, edits: {}, seams: [] },
        collectSizeRange: () => collectSizeRange(files, owner),
      });
      store.clear();
      const copy = await readShirtProjectArchive(new File([blob], 'planned-ease.zip'));
      if (!('file' in copy.document)) throw Error('Missing archived DXF');
      const range = copy.editable.sizeRange!;
      const savedL = range.seamEdits![0];
      for (const seamEdits of [
        [savedL, savedL],
        [{ ...savedL, size: 'M' }],
        [{ ...savedL, sha256: '0'.repeat(64) }],
        [{ ...savedL, seams: [...savedL.seams, savedL.seams[0]] }],
      ]) {
        await expect(
          restoreSizeRange(copy.document, 'M', { ...range, seamEdits }),
        ).rejects.toThrow();
      }
      expect(store.size).toBe(0);
      for (const [k, v] of copy.sizeEntries) store.set(k, JSON.stringify(v));
      const restored = readShirtSizeState(
        (await readShirtPatternSource(copy.document, 'L')).fixture,
      );
      expect(restored.seams).toEqual(doc.seams);
      const restoredOwner = (await readShirtPatternSource(copy.document, 'M')).fixture;
      expect((await collectSizeRange(copy.document, restoredOwner))?.seamEdits).toEqual(
        range.seamEdits,
      );
      expect(readShirtSizeState(restoredOwner).seams).toEqual([]);
      const reopened = checkShirtSize(restored.fixture, 'mm', 0.2);
      for (const seam of [arm, side])
        expect(reopened.find((c) => c.seam.id === seam.id)?.report).toEqual(
          after.rows.find((c) => c.seam.id === seam.id)?.report,
        );
    } finally {
      vi.unstubAllGlobals();
    }
  },
  120000,
);

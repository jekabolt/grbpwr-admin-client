import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { captureSizeRange, collectSizeRange, restoreSizeRange } from './grading/grade-archive';
import { offsetPending } from './grading/offset-storage';
import { shirtDartsKey } from './darts';
import { elasticKey } from './elastic';
import { fastenersKey } from './fasteners';
import { readSkippedSeamIds, skippedSeamIdsKey } from './fitting-operations';
import { workspacePatternKey } from './workspace-pieces';
import { shirtPieceStorageKey } from './piece-edits';
import { shirtPomsKey } from './points-of-measure';
import { makeShirtProjectDownload, readShirtProjectArchive } from './export-project';
import { chestFit } from './grading/chest-fit';
import { readShirtChest } from './chest-adjustment';
import { prepareFashionCraftButtons } from './fashioncraft-buttons';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { shirtWorkspaceIdentity, type ShirtFixture } from './fixture';
import { preFoldGuides, sameGuide } from './pre-fold-guides';
import { shirtConstructionFeatures } from './sewing';
import { fromPieceFraction, patternMarksKey } from './pattern-marks';
import { readShirtConstructionEdits } from './shirt-construction-edits';
import { readShirtPatternSource } from './pattern-source';
import { evaluateShirtPom, shirtChestPom } from './points-of-measure';
import {
  readSizeRangeEdits,
  sizeRangeKey,
  checkShirtSize,
  projectShirtSizeChest,
  readShirtSizeState,
  withGradeSizeGeometry,
} from './size-range';

const source = process.env.LEKALO_SHIRT_TEST_DXF ?? process.env.LEKALO_SHIRT_DXF;
const rule = source?.replace(/\.dxf$/i, '.rul');

function emptyStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  });
}

afterEach(() => vi.unstubAllGlobals());

it.skipIf(!source || !rule || !existsSync(rule))(
  'freezes peer construction and explicit removals without requiring a chest change',
  async () => {
    emptyStorage();
    const files = {
      file: new File([Uint8Array.from(await readFile(source!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rule!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture: base, source: original } = await readShirtPatternSource(files, 'M');
    const { fixture: peer } = await readShirtPatternSource(files, 'L');
    const { fixture: small } = await readShirtPatternSource(files, 'S');
    const id = shirtWorkspaceIdentity(peer);
    const pending = offsetPending(shirtPieceStorageKey(peer));
    localStorage.setItem(pending, 'interrupted');
    await expect(captureSizeRange(files, base)).rejects.toThrow('size L');
    expect(localStorage.getItem(pending)).toBe('interrupted');
    localStorage.removeItem(pending);
    const dart = {
      id: 'waist',
      kind: 'fish-eye',
      pieceId: 'BP_1',
      widthMm: 8,
      top: { x: 0.4, y: 0.35 },
      bottom: { x: 0.4, y: 0.65 },
      widest: 0.5,
    };
    const sleeve = peer.pieces.find((p) => p.pieceId === 'SL_R')!;
    const [start, end] = sleeve.contours[0].vertices;
    const elastic = {
      id: 'sleeve',
      pieceId: sleeve.pieceId,
      kind: 'elastic',
      target: { type: 'edge', from: start.vertexId, to: end.vertexId },
      ratio: 1.15,
      rows: 1,
      spacingMm: 10,
      widthMm: 5,
    };
    const button = {
      id: 'front',
      name: 'Front',
      diameterMm: 10,
      holeAngle: 90,
      a: { pieceId: 'FP_R', point: { x: 0.85, y: 0.45 } },
      b: { pieceId: 'FP_L', point: { x: 0.15, y: 0.45 } },
    };
    const skipped = [peer.seams.find((s) => s.name === 'Right side')!.id];
    localStorage.setItem(shirtDartsKey(id), JSON.stringify([dart]));
    localStorage.setItem(elasticKey(id), JSON.stringify([elastic]));
    localStorage.setItem(fastenersKey(peer), JSON.stringify([button]));
    localStorage.setItem(skippedSeamIdsKey(peer), JSON.stringify(skipped));
    localStorage.setItem(fastenersKey(small), '[]');
    expect(localStorage.getItem(sizeRangeKey(base))).toBeNull();
    expect(localStorage.getItem(workspacePatternKey(peer))).toBeNull();
    const frozen = await captureSizeRange(files, base);
    expect(frozen).toBeDefined();
    // Another tab continues to work while the automatic backup is being encoded.
    localStorage.setItem(shirtDartsKey(id), '[]');
    localStorage.removeItem(fastenersKey(small));
    localStorage.setItem(skippedSeamIdsKey(peer), JSON.stringify(['missing']));
    await expect(collectSizeRange(files, base)).rejects.toThrow('skipped seams in size L');
    const { blob } = await makeShirtProjectDownload(
      base,
      original,
      {
        placements: base.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
          pieceId,
          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
          translationM: positionM,
          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        })),
        gradingRules: files.rul,
        editable: { geometry: { pieces: [], removed: [] }, edits: {}, seams: [] },
        collectSizeRange: frozen,
      },
      'recovery',
    );
    emptyStorage();
    const copy = await readShirtProjectArchive(new File([blob], 'peer-backup.zip'));
    if (!('file' in copy.document)) throw Error('Missing archived DXF');
    const restored = (await readShirtPatternSource(copy.document, 'L')).fixture;
    const restoredS = (await readShirtPatternSource(copy.document, 'S')).fixture;
    const range = copy.editable.sizeRange!;
    const row = range.rows.find((r) => r.size === 'L')!;
    for (const invalid of [
      { skippedSeamIds: ['missing'] },
      { fasteners: [...row.cut!.fasteners!, ...row.cut!.fasteners!] },
      { darts: [{ ...row.cut!.darts![0], pieceId: 'missing' }] },
    ]) {
      await expect(
        restoreSizeRange(copy.document, 'M', {
          ...range,
          rows: [{ ...row, cut: { ...row.cut!, ...invalid } }],
        }),
      ).rejects.toThrow('size L');
    }
    expect(localStorage.getItem(fastenersKey(restored))).toBeNull();
    for (const [k, v] of copy.rangeEntries) localStorage.setItem(k, JSON.stringify(v));
    const doc = readShirtSizeState(restored);
    expect(doc.darts).toEqual([dart]);
    expect(doc.fixture.authoredDarts?.[0].dart).toEqual(dart);
    expect(doc.elastic).toEqual([elastic]);
    expect(doc.fixture.authoredElastic?.[0].operation).toEqual(elastic);
    expect(doc.fasteners).toEqual([button]);
    expect(readSkippedSeamIds(restored)).toEqual(skipped);
    expect(localStorage.getItem(fastenersKey(restoredS))).toBe('[]');
    expect(localStorage.getItem(fastenersKey(peer))).toBeNull();
    const owner = (await readShirtPatternSource(copy.document, 'M')).fixture;
    expect(localStorage.getItem(workspacePatternKey(owner))).toBeNull();
    expect(await collectSizeRange(copy.document, owner)).toEqual(range);
  },
  180000,
);

it.skipIf(!source || !rule || !existsSync(rule))(
  'uses the verified seam assembly and the same chest geometry for grade edits and Techpack',
  async () => {
    emptyStorage();
    const sample = {
      file: new File([Uint8Array.from(await readFile(source!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rule!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture: base } = await readShirtPatternSource(sample, 'M');
    expect(base.sizeOptions).toEqual(['XS', 'S', 'M', 'L', 'XL']);
    const wider = projectShirtSizeChest(readShirtSizeState(base), 20, 60).fixture;
    expect(wider.authoredPatternMarks).toHaveLength(3);
    for (const mark of wider.authoredPatternMarks!) {
      const piece = wider.pieces.find((p) => p.pieceId === mark.pieceId)!;
      const lines = shirtConstructionFeatures(wider, mark.pieceId)!.internal.filter(
        (line) => !line.closed,
      );
      const path = mark.points.map((p) => fromPieceFraction(piece, p));
      expect(
        preFoldGuides(lines.map((line) => line.pts)).some((guide) => sameGuide(guide, path)),
      ).toBe(true);
    }
    const ids = base.seams.map(({ id }) => id);
    const projected = new Map<string, ShirtFixture>();
    for (const size of ['XS', 'S', 'L', 'XL']) {
      const { fixture } = await readShirtPatternSource(sample, size);
      expect(fixture.gradedShirt).toBe(true);
      expect(fixture.seams.map(({ id }) => id)).toEqual(ids);
      const before = readShirtChest(fixture);
      const change = size === 'XL' ? 12 : size === 'L' ? 0 : 20;
      const state = readShirtSizeState(fixture);
      const turns = readShirtConstructionEdits(fixture).marks;
      expect(turns).toHaveLength(3);
      expect(state.fixture.authoredPatternMarks).toEqual(turns);
      const adjusted = projectShirtSizeChest(state, change, 60).fixture;
      expect(adjusted.authoredPatternMarks).toEqual(readShirtConstructionEdits(adjusted).marks);
      const key = patternMarksKey(fixture);
      expect(localStorage.getItem(key)).toBeNull();
      localStorage.setItem(key, JSON.stringify(turns));
      expect(() => projectShirtSizeChest(readShirtSizeState(fixture), 20, 60)).toThrow(
        /independent construction/,
      );
      localStorage.setItem(key, '[]');
      expect(readShirtSizeState(fixture).fixture.authoredPatternMarks ?? []).toEqual([]);
      localStorage.removeItem(key);
      const after = readShirtChest(adjusted);
      expect(after.front - before.front, size).toBeCloseTo(change * 0.6, 6);
      expect(after.back - before.back, size).toBeCloseTo(change * 0.4, 6);
      const review = checkShirtSize(adjusted);
      expect(review.filter(({ lengths }) => lengths?.every(Number.isFinite))).toHaveLength(20);
      expect(
        review.some(({ unpairedNotches }) => unpairedNotches),
        size,
      ).toBe(true);
      if (size === 'XS' || size === 'XL') {
        const fixture = {
          ...adjusted,
          pieces: adjusted.pieces.filter(({ pieceId }) => pieceId === 'FP_L' || pieceId === 'FP_R'),
          seams: [],
        };
        const input = prepareFashionCraftInput(fixture, initialFashionCraftPlacements(fixture), {
          bodyPositionsM: new Float32Array(48),
          bodyTriangles: new Uint32Array(12),
        });
        const buttons = prepareFashionCraftButtons(fixture, input);
        expect(buttons.map(({ id }) => id)).toEqual(
          Array.from({ length: 6 }, (_, index) => 'placket-button-' + (index + 1)),
        );
      }
      projected.set(size, adjusted);
    }
    const catalog = withGradeSizeGeometry(base, projected);
    const pom = shirtChestPom(catalog, [])!;
    for (const [size, fixture] of projected) {
      const actual = readShirtChest(fixture);
      expect(evaluateShirtPom(catalog, pom, size)?.mm).toBeCloseTo(actual.front + actual.back, 6);
    }
    expect(evaluateShirtPom(catalog, pom, 'XL')?.mm).toBeCloseTo(653.657671, 4);
  },
  120_000,
);

it.skipIf(!source || !rule || !existsSync(rule))(
  'keeps verified pre-sewing folds when reopening an M archive and comparing sizes',
  async () => {
    emptyStorage();
    const files = {
      file: new File([Uint8Array.from(await readFile(source!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rule!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const loaded = await readShirtPatternSource(files, 'M');
    const { fixture } = readShirtSizeState(loaded.fixture);
    const { blob } = await makeShirtProjectDownload(fixture, loaded.source, {
      placements: fixture.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
        pieceId,
        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
      })),
      gradingRules: files.rul,
      patternMarks: fixture.authoredPatternMarks,
      editable: { geometry: { pieces: [], removed: [] }, edits: {}, seams: [] },
    });
    const archive = await readShirtProjectArchive(new File([blob], 'folds.zip'));
    const reopened = archive.document;
    if (!('file' in reopened)) throw Error('Missing archived pattern.');
    const { fixture: base } = await readShirtPatternSource(reopened, 'M');
    const { fixture: small } = await readShirtPatternSource(reopened, 'S');
    const saved = archive.project.patternMarks!;
    expect(saved).toHaveLength(3);
    const key = patternMarksKey(base);
    localStorage.setItem(key, JSON.stringify(saved));
    const intake = (raw: ShirtFixture) =>
      checkShirtSize(readShirtSizeState(raw).fixture).find((r) => r.seam.operationNumber === 50)
        ?.pleatIntakeMm;
    expect(intake(base)).toBeCloseTo(50.206, 2);
    expect(intake(small)).toBeCloseTo(50.208, 2);
    for (const size of ['XS', 'L', 'XL']) {
      const current = (await readShirtPatternSource(reopened, size)).fixture;
      const original = (await readShirtPatternSource(files, size)).fixture;
      expect(intake(current), size).toBeCloseTo(intake(original)!, 5);
    }
    const wider = projectShirtSizeChest(readShirtSizeState(small), 10, 60);
    expect(wider.fixture.authoredPatternMarks).toHaveLength(3);
    expect(localStorage.getItem(patternMarksKey(small))).toBeNull();
    localStorage.setItem(patternMarksKey(small), '[]');
    expect(intake(small)).toBeUndefined();
    localStorage.removeItem(patternMarksKey(small));
    expect(intake({ ...small, archiveId: 'unrelated' })).toBeUndefined();
    localStorage.setItem(
      key,
      JSON.stringify(
        saved.map((mark) =>
          mark.pieceId === 'BP_1'
            ? { ...mark, points: mark.points.map((p) => ({ ...p, x: p.x + 0.01 })) }
            : mark,
        ),
      ),
    );
    expect(intake(small)).toBeUndefined();
    localStorage.setItem(
      key,
      JSON.stringify(
        saved.map((mark) =>
          mark.pieceId === 'BP_1' ? { ...mark, clothFold: { ...mark.clothFold, angle: 90 } } : mark,
        ),
      ),
    );
    expect(intake(small)).toBeUndefined();
    localStorage.setItem(key, '[]');
    expect(intake(small)).toBeUndefined();
  },
);

it.skipIf(!source || !rule || !existsSync(rule))(
  'round trips independent and shared native cuts without drawing them into the base size',
  async () => {
    emptyStorage();
    const files = {
      file: new File([Uint8Array.from(await readFile(source!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rule!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture: base, source: original } = await readShirtPatternSource(files, 'M');
    expect(await collectSizeRange(files, base)).toBeUndefined();
    const changes = { L: { independent: true }, S: { independent: false } };
    const before = new Map<string, ReturnType<typeof projectShirtSizeChest>>();
    for (const size of ['L', 'S']) {
      const { fixture } = await readShirtPatternSource(files, size);
      const next = projectShirtSizeChest(readShirtSizeState(fixture), size === 'L' ? 10 : -6, 60);
      before.set(size, next);
      localStorage.setItem(workspacePatternKey(fixture), JSON.stringify(next.geometry));
      localStorage.setItem(shirtPieceStorageKey(fixture), JSON.stringify(next.edits));
      if (size === 'S') localStorage.setItem(shirtPomsKey(fixture), JSON.stringify(next.poms));
    }
    localStorage.setItem(sizeRangeKey(base), JSON.stringify(changes));
    const range = (await collectSizeRange(files, base))!;
    expect(range.rows.map((r) => r.size)).toEqual(['L', 'S']);
    // Match File > Export. Only recovery injects a previously captured range.
    // The full export must include even the siblings without explicit changes.
    const download = async (fixture: ShirtFixture, sourceFile: typeof original) => {
      const { blob } = await makeShirtProjectDownload(fixture, sourceFile, {
        placements: fixture.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
          pieceId,
          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
          translationM: positionM,
          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
        })),
        gradingRules: files.rul,
        editable: { geometry: { pieces: [], removed: [] }, edits: {}, seams: [] },
      });
      return readShirtProjectArchive(new File([blob], 'range.zip'));
    };
    const first = await download(base, original);
    expect(first.project.requiredFeatures).toEqual(['size-range']);
    const reopened = first.document;
    if (!('file' in reopened)) throw Error('Missing archived pattern.');
    const { fixture: restored, source: dxf } = await readShirtPatternSource(reopened, 'M');
    expect(localStorage.getItem(sizeRangeKey(restored))).toBeNull();
    emptyStorage();
    for (const [key, data] of first.sizeEntries) {
      expect(key).toContain(reopened.archiveId);
      localStorage.setItem(key, JSON.stringify(data));
    }
    expect(localStorage.getItem(workspacePatternKey(restored))).toBeNull();
    expect(readSizeRangeEdits(restored)).toEqual(changes);
    for (const size of ['L', 'S']) {
      const { fixture } = await readShirtPatternSource(reopened, size);
      const state = readShirtSizeState(fixture);
      const expected = before.get(size)!;
      expect(state.geometry).toEqual(JSON.parse(JSON.stringify(expected.geometry)));
      expect(readShirtChest(state.fixture).front).toBeCloseTo(
        readShirtChest(expected.fixture).front,
        6,
      );
      if (size === 'S') expect(state.poms).toEqual(expected.poms);
      else expect(localStorage.getItem(shirtPomsKey(fixture))).toBeNull();
      const open = await collectSizeRange(reopened, fixture);
      expect(open?.rows.find((r) => r.size === size)?.cut).toBeUndefined();
    }
    const second = await download(restored, dxf);
    expect(second.editable.sizeRange).toEqual(first.editable.sizeRange);
    const row = range.rows[0]!;
    for (const rows of [
      [row, row],
      [{ ...row, size: 'unknown' }],
      [{ ...row, size: 'M' }],
      [{ ...row, cut: undefined }],
      [{ ...row, cut: { ...row.cut!, sha256: '0'.repeat(64) } }],
    ]) {
      await expect(restoreSizeRange(reopened, 'M', { ...range, rows })).rejects.toThrow();
    }
    await expect(restoreSizeRange(files, 'M', range)).rejects.toThrow();
    // The full ZIP also carries inherited construction for the new archive identity.
    const construction = first.editable.sizeRange!.construction!;
    expect(construction.map((r) => r.size).sort()).toEqual(['L', 'S', 'XL', 'XS']);
    const collected = (await collectSizeRange(reopened, restored))!;
    // Storage insertion order can differ from the DXF size order.
    const bySize = (rows: typeof range.rows) =>
      [...rows].sort((a, b) => a.size.localeCompare(b.size));
    expect({ ...collected, rows: bySize(collected.rows) }).toEqual({
      ...range,
      rows: bySize(range.rows),
      construction,
    });
    // On the cutting table L is a fitting size. It must see the same
    // independent cuts as M without sharing unrelated projects.
    const large = await readShirtPatternSource(files, 'L');
    emptyStorage();
    localStorage.setItem(sizeRangeKey(base), JSON.stringify(changes));
    for (const [size, edit] of before) {
      const { fixture } = await readShirtPatternSource(files, size);
      localStorage.setItem(workspacePatternKey(fixture), JSON.stringify(edit.geometry));
      localStorage.setItem(shirtPieceStorageKey(fixture), JSON.stringify(edit.edits));
    }
    expect(readSizeRangeEdits(large.fixture)).toEqual(changes);
    expect(readSizeRangeEdits({ ...large.fixture, archiveId: 'other' })).toEqual({});
    const archiveL = await download(large.fixture, large.source);
    const fromL = archiveL.document;
    if (!('file' in fromL)) throw Error('Missing archived L.');
    emptyStorage();
    for (const [key, data] of archiveL.sizeEntries) localStorage.setItem(key, JSON.stringify(data));
    const owner = (await readShirtPatternSource(fromL, 'M')).fixture;
    expect(readSizeRangeEdits(owner)).toEqual(changes);
    for (const size of ['M', 'S']) {
      const peer = (await readShirtPatternSource(fromL, size)).fixture;
      const check = checkShirtSize(readShirtSizeState(peer).fixture).find(
        (r) => r.seam.operationNumber === 50,
      );
      expect(check?.pleatIntakeMm, size + ' fold after export from L').toBeCloseTo(50.21, 2);
    }
  },
  120000,
);

it.skipIf(!source || !rule || !existsSync(rule))(
  'keeps intentionally removed peer drawings when exporting an untouched fitting size',
  async () => {
    emptyStorage();
    const files = {
      file: new File([Uint8Array.from(await readFile(source!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rule!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture: large } = await readShirtPatternSource(files, 'L');
    const { fixture: small } = await readShirtPatternSource(files, 'S');
    localStorage.setItem(patternMarksKey(small), '[]');
    const range = (await collectSizeRange(files, large))!;
    expect(range.rows).toEqual([]);
    const drawings = range.construction!;
    const owner = drawings.find((r) => r.size === 'M')!;
    expect(owner.marks).toHaveLength(3);
    expect(drawings.find((r) => r.size === 'S')?.marks).toEqual([]);
    const reopened = { ...files, archiveId: 'archived-L' };
    const fresh = (await readShirtPatternSource(reopened, 'S')).fixture;
    expect(sizeRangeKey(fresh)).not.toBe(sizeRangeKey(small));
    for (const construction of [
      [owner, owner],
      [{ ...owner, size: 'L' }],
      [{ ...owner, size: 'missing' }],
      [{ ...owner, sha256: '0'.repeat(64) }],
    ])
      await expect(restoreSizeRange(reopened, 'L', { ...range, construction })).rejects.toThrow();
    const entries = await restoreSizeRange(reopened, 'L', range);
    expect(localStorage.getItem(patternMarksKey(fresh))).toBeNull();
    for (const [key, value] of entries) localStorage.setItem(key, JSON.stringify(value));
    expect(localStorage.getItem(patternMarksKey(fresh))).toBe('[]');
    expect(readShirtSizeState(fresh).fixture.authoredPatternMarks ?? []).toHaveLength(0);
    const inherited = (await readShirtPatternSource(reopened, 'XS')).fixture;
    expect(readShirtSizeState(inherited).fixture.authoredPatternMarks).toHaveLength(3);
    const { fixture: base } = await readShirtPatternSource(files, 'M');
    localStorage.setItem(patternMarksKey(base), '[]');
    const removed = await collectSizeRange(files, large);
    expect(removed?.construction?.find((r) => r.size === 'M')?.marks).toEqual([]);
  },
  120000,
);

it.skipIf(!source || !rule || !existsSync(rule))(
  'compares two cuts of one uncommitted size, preserves a full chest spec and refuses a different size',
  async () => {
    emptyStorage();
    const sample = {
      file: new File([Uint8Array.from(await readFile(source!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rule!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const base = readShirtSizeState((await readShirtPatternSource(sample, 'M')).fixture);
    const current = readShirtSizeState((await readShirtPatternSource(sample, 'L')).fixture);
    const draft = projectShirtSizeChest(current, 10, 60);
    const pom = {
      ...shirtChestPom(base.fixture, [])!,
      fullRound: true as const,
      specMm: { L: 1240 },
    };
    const pair = chestFit(base.fixture, base.geometry, 'L', current, draft, [pom], 'BP_1');
    expect(pair.sizes.map((s) => s.size)).toEqual(['L', 'L']);
    expect(pair.sizes[0].fixture).toBe(current.fixture);
    expect(pair.sizes[1].fixture).toBe(draft.fixture);
    expect(pair.focus.piece).toBe('BP_1');
    expect(
      pair.sizes.map(({ fixture, size }) =>
        evaluateShirtPom(fixture, pair.poms[0], size)?.mm.toFixed(2),
      ),
    ).toEqual(['621.64', '631.64']);
    expect(pom.fullRound).toBe(true);
    expect(pom.specMm.L).toBe(1240);
    expect(localStorage.getItem(workspacePatternKey(current.raw))).toBeNull();
    expect(() => chestFit(base.fixture, base.geometry, 'L', current, base, [])).toThrow(
      /different size/,
    );
  },
  120_000,
);

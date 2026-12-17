import { readFile } from 'node:fs/promises';
import { RUL_SAME_PLACE_MM } from 'lib/pattern-import/adapters/rul';
import { minimumNotchSectionMm } from './seam-span';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { expect, it, vi } from 'vitest';
import {
  prepareLekaloShirtFixture,
  readLekaloShirtCatalog,
  shirtFixtureFromCatalog,
} from './fixture';
import { shirtConstructionFeatures } from './sewing';
import { canonicalPlacketFasteners, canonicalPlacketMarks, isPlacketFastener } from './fasteners';
import { applyShirtDrawnMarks, patternMarksKey } from './pattern-marks';
import { defaultSeamLengthLimits, seamLengthDiagnostics } from './seam-length-check';
import { readShirtConstructionEdits, sampleProject } from './shirt-construction-edits';
import assembly from './assembly.json';
import {
  applyShirtReferencePose,
  referenceSleeves,
  referenceViews,
  shirtReferenceRoles,
  shirtReferenceSchema,
} from './shirt-reference';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import {
  applyShirtPieceEdits,
  readShirtPieceEdits,
  restoredPieceOrders,
  shirtPieceStorageKey,
} from './piece-edits';

const gradedSource = process.env.LEKALO_SHIRT_TEST_RUL_DXF;
it.skipIf(!gradedSource)(
  'transfers source turns to actual graded lines and preserves a saved removal',
  async () => {
    const { readShirtPatternSource } = await import('./pattern-source');
    const { preFoldGuides, sameGuide, guideTranslation } = await import('./pre-fold-guides');
    const { fromPieceFraction } = await import('./pattern-marks');
    const files = {
      file: new File([Uint8Array.from(await readFile(gradedSource!))], 'pattern.dxf'),
      rul: new File(
        [Uint8Array.from(await readFile(gradedSource!.replace(/\.dxf$/i, '.rul')))],
        'pattern.rul',
      ),
    };
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null });
    try {
      const { fixture: base } = await readShirtPatternSource(files);
      expect(base.canonicalShirt).toBe(true);
      const original = readShirtConstructionEdits(base).marks;
      saved.set(patternMarksKey(base), '[]');
      for (const size of base.sizeOptions.filter((s) => s !== base.projection.sizeToken)) {
        const { fixture } = await readShirtPatternSource(files, size);
        const turns = readShirtConstructionEdits(fixture).marks;
        expect(turns.map((m) => m.id)).toEqual(original.map((m) => m.id));
        for (const turn of turns) {
          const path = (line: Pick<typeof turn, 'pieceId' | 'points'>) => {
            const piece = fixture.pieces.find((p) => p.pieceId === line.pieceId)!;
            const guide = line.points.map((p) => fromPieceFraction(piece, p));
            const lines = shirtConstructionFeatures(fixture, line.pieceId)!.internal;
            const candidates = preFoldGuides(lines.filter((l) => !l.closed).map((l) => l.pts));
            expect(candidates.filter((p) => sameGuide(p, guide))).toHaveLength(1);
            return guide;
          };
          const main = path(turn);
          const inner = turn.clothFold?.innerLayer;
          if (inner) expect(guideTranslation(main, path(inner))).toBeDefined();
        }
        const matched = new Set<string>();
        const bindings: { old: string; expected: string; saved: string }[] = [];
        let interior = false;
        for (const [i, seam] of base.seams.entries()) {
          for (const key of ['sideA', 'sideB'] as const) {
            const side = seam[key];
            const next = fixture.seams[i]![key];
            const piece = fixture.pieces.find((p) => p.pieceId === side.pieceId)!;
            const before = shirtConstructionFeatures(base, side.pieceId)!.notches;
            const after = shirtConstructionFeatures(fixture, next.pieceId)!.notches;
            for (const end of [0, -1]) {
              const p = side.samples.at(end)!;
              const slot = before.findIndex(({ at }) => at.x === p.x && at.y === p.y);
              if (slot < 0) {
                expect(next.vertexIds.at(end)).toEqual(side.vertexIds.at(end));
                continue;
              }
              const q = next.samples.at(end)!;
              const { at } = after[slot]!;
              const old = piece.contours[0].vertices.find(
                (v) => v.vertexId === side.vertexIds.at(end),
              )!;
              const station = piece.contours[0].vertices.find(
                (v) => Math.hypot(at.x - v.pointMm.x, at.y - v.pointMm.y) <= RUL_SAME_PLACE_MM,
              )!;
              const shift = (station.normalizedArc - old.normalizedArc) * piece.total;
              const moved = Math.abs(shift) >= minimumNotchSectionMm;
              if (seam.notchSections && moved && (end === 0 ? shift > 0 : shift < 0))
                interior = true;
              const saved = next.vertexIds.at(end)!;
              if (saved !== old.vertexId)
                expect(Math.hypot(at.x - q.x, at.y - q.y)).toBeLessThanOrEqual(RUL_SAME_PLACE_MM);
              bindings.push({
                old: old.vertexId,
                expected: moved ? station.vertexId : old.vertexId,
                saved,
              });
              matched.add(side.vertexIds.at(end)!);
            }
          }
        }
        expect(matched.size).toBeGreaterThan(0);
        for (const { old, expected, saved } of bindings)
          expect(saved).toBe(interior ? expected : old);
        for (const seam of fixture.seams.filter((s) => s.notchSections)) {
          const path = pairShirtPatternSeam(fixture, seam, 10);
          expect(path.status, seam.name).toBe('matched');
        }
        const ready = applyShirtDrawnMarks(fixture, turns);
        const folded = seamLengthDiagnostics(ready).measured;
        expect(folded).toHaveLength(fixture.seams.length);
        const open = seamLengthDiagnostics(fixture).measured;
        const longest = open.reduce((a, b) => (a.differenceMm > b.differenceMm ? a : b));
        for (const row of folded) {
          expect(Math.abs(row.differenceMm)).toBeLessThanOrEqual(
            Number(defaultSeamLengthLimits.mm),
          );
          if (interior || row.seam.id === longest.seam.id)
            expect(Math.abs(row.differencePercent)).toBeLessThanOrEqual(
              Number(defaultSeamLengthLimits['%']),
            );
        }
        const flat = { ...ready, panelLayout: { ...ready.panelLayout!, arms: [] } };
        const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
        const scene = prepareFashionCraftInput(flat, initialFashionCraftPlacements(ready), body, {
          onSewingLine: true,
        });
        expect(scene.seams).toHaveLength(ready.seams.length);
        expect(scene.seams.every((s) => s.pairs.length > 0)).toBe(true);
        expect(readShirtConstructionEdits({ ...fixture, archiveId: sampleProject }).marks).toEqual(
          turns,
        );
        expect(readShirtConstructionEdits({ ...fixture, archiveId: 'zip' }).marks).toEqual([]);
        saved.set(patternMarksKey(fixture), '[]');
        expect(readShirtConstructionEdits(fixture).marks).toEqual([]);
        saved.set(patternMarksKey(fixture), JSON.stringify(turns.slice(1)));
        expect(readShirtConstructionEdits(fixture).marks).toEqual(turns.slice(1));
      }
    } finally {
      vi.unstubAllGlobals();
    }
  },
  90000,
);

const source = process.env.LEKALO_SHIRT_TEST_DXF ?? process.env.LEKALO_SHIRT_DXF;
it.skipIf(!source)('drops only closed copies of the sewing outline on every piece', async () => {
  const catalog = await readLekaloShirtCatalog(Uint8Array.from(await readFile(source!)).buffer);
  const original = shirtFixtureFromCatalog(catalog);
  const checked = new Set<string>();
  const authoredPieces = new Map(catalog.authoredPieces);
  for (const { block, pieceId } of original.pieces) {
    const native = authoredPieces.get(block);
    const seam = native?.features.find(({ kind }) => kind === 'seam');
    if (!native || !seam || seam.kind !== 'seam') continue;
    const duplicate = {
      ...seam,
      kind: 'internal' as const,
      closed: true,
      pts: seam.pts.slice().reverse(),
    };
    authoredPieces.set(block, {
      ...native,
      features: [...native.features, duplicate, { ...duplicate, closed: false }],
    });
    checked.add(pieceId);
  }
  expect(checked.size).toBeGreaterThan(1);
  const imported = shirtFixtureFromCatalog({ ...catalog, authoredPieces });
  for (const pieceId of checked) {
    const before = shirtConstructionFeatures(original, pieceId)!;
    const after = shirtConstructionFeatures(imported, pieceId)!;
    expect(after.fold).toEqual(before.fold);
    expect(after.internal.slice(0, -1)).toEqual(before.internal);
    expect(after.internal.at(-1)?.closed).toBe(false);
  }
});

it.skipIf(!source)(
  'transfers only the placement, preserving the target solver settings',
  async () => {
    const sample = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(source!)).buffer);

    const binding = shirtReferenceSchema.parse(
      shirtReferenceRoles.map(({ role }) => ({ role, pieceId: role })),
    );
    expect(shirtReferenceRoles.map(({ label }) => label)).toEqual(
      Object.values(sample.panelLayout!.labels!),
    );
    expect(shirtReferenceSchema.safeParse(binding.slice(1)).success).toBe(false);
    expect(
      shirtReferenceSchema.safeParse(binding.map((entry) => ({ ...entry, pieceId: 'one' })))
        .success,
    ).toBe(false);
    const renamed = binding.map(({ role }, i) => ({ role, pieceId: 'other-' + i }));
    const renamedViews = referenceViews(renamed);
    const sleeves = assembly.panelLayout.arms.map(
      ({ piece }) => renamed.find(({ role }) => role === piece)!.pieceId,
    );
    expect(referenceSleeves(renamed.slice().reverse())).toEqual(new Set(sleeves));
    expect(referenceSleeves().size).toBe(0);
    expect(
      renamedViews.inspections?.every((view) =>
        view.stack.every((piece) => piece.startsWith('other-')),
      ),
    ).toBe(true);
    expect(renamedViews.buttonRow?.hole.startsWith('other-')).toBe(true);
    const placement = initialFashionCraftPlacements(sample);
    const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    // Test pose transfer on the flat pieces without wrapping around an avatar.
    const flat = { ...sample, panelLayout: { ...sample.panelLayout!, arms: [] } };
    const scene = prepareFashionCraftInput(flat, placement, body, { onSewingLine: true });
    const options = {
      ...scene.options,
      iterations: 3,
      maxSubsteps: 2,
      drapeFrames: 1,
      holdPanelsUntilFirstSeam: [],
    };
    const signal = new AbortController().signal;
    const transfer = applyShirtReferencePose(
      { ...scene, options },
      scene,
      binding,
      sample,
      sample,
      placement,
      placement,
      signal,
    );
    expect(transfer.options).toBe(options);
    expect(transfer.vertices.every(({ world }) => world.every(Number.isFinite))).toBe(true);
    expect(() =>
      applyShirtReferencePose(scene, scene, binding, sample, sample, placement, [], signal),
    ).toThrow('Missing reference placement');
  },
  30000,
);

it.skipIf(!source)(
  'imports pre-sewing turns from the exact source and respects removals and saved projects',
  async () => {
    const pattern = await prepareLekaloShirtFixture(
      Uint8Array.from(await readFile(source!)).buffer,
    );
    const sample = { ...pattern, archiveId: sampleProject };
    const sourceRow = sample.panelLayout!.buttonRow!;
    const original = canonicalPlacketFasteners(sample);
    expect(original).toHaveLength(6);
    const buttonRow = { button: 'piece-a', hole: 'piece-b' };
    const renamed = {
      ...sample,
      canonicalShirt: false,
      gradedShirt: false,
      panelLayout: { ...sample.panelLayout!, buttonRow },
      pieces: sample.pieces.map((p) =>
        p.pieceId === sourceRow.button
          ? { ...p, pieceId: buttonRow.button }
          : p.pieceId === sourceRow.hole
            ? { ...p, pieceId: buttonRow.hole }
            : p,
      ),
      sourcePlacketDrills: new Map(
        Object.entries(buttonRow).map(([role, id]) => [
          id,
          canonicalPlacketMarks(sample, sourceRow[role as keyof typeof sourceRow])
            .slice(0, 3)
            .map((station) => ({ ...station, sizeMm: 12 })),
        ]),
      ),
    };
    const closure = canonicalPlacketFasteners(renamed);
    expect(closure.map((pair) => pair.diameterMm)).toEqual([12, 12, 12]);
    expect(closure.every((pair) => isPlacketFastener(renamed, pair))).toBe(true);
    expect(canonicalPlacketFasteners({ ...sample, panelLayout: undefined })).toEqual([]);
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null });
    try {
      const turns = readShirtConstructionEdits(pattern).marks;
      expect(turns).toEqual(
        assembly.patternMarks.filter((m) => m.clothFold.beforeSewing && m.clothFold.preFold),
      );
      expect(turns.filter((m) => m.clothFold?.innerLayer)).toHaveLength(1);
      expect(turns.filter((m) => !m.clothFold?.innerLayer).map((m) => m.clothFold?.toward)).toEqual(
        ['inside', 'outside'],
      );
      expect(readShirtConstructionEdits({ ...pattern, sha256: 'changed' }).marks).toEqual([]);
      expect(readShirtConstructionEdits({ ...pattern, canonicalShirt: false }).marks).toEqual([]);
      const readLengths = () =>
        seamLengthDiagnostics(
          applyShirtDrawnMarks(pattern, readShirtConstructionEdits(pattern).marks),
        );
      const folded = readLengths();
      expect(folded.unavailable).toEqual([]);
      expect(folded.measured).toHaveLength(20);
      saved.set(patternMarksKey(pattern), '[]');
      expect(readShirtConstructionEdits(pattern).marks).toEqual([]);
      const flat = readLengths();
      expect(flat.measured).toHaveLength(folded.measured.length);
      const back = flat.measured.reduce((a, b) => (a.differenceMm > b.differenceMm ? a : b));
      expect(back.differenceMm).toBeCloseTo(49.99, 2);
      for (const row of folded.measured) {
        const before = flat.measured.find((other) => other.seam.id === row.seam.id)!;
        if (row.seam.id === back.seam.id) {
          expect(row.differenceMm).toBeCloseTo(-0.21, 2);
        } else {
          expect(row.a).toBeCloseTo(before.a, 9);
          expect(row.b).toBeCloseTo(before.b, 9);
        }
      }
      saved.delete(patternMarksKey(pattern));
      expect(readShirtConstructionEdits(pattern, true).marks).toEqual(assembly.patternMarks);
      const orders = readShirtPieceEdits(sample);
      expect(Object.fromEntries(applyShirtPieceEdits(sample, orders).layerByPiece!)).toEqual(
        assembly.panelLayout.layers,
      );
      expect(orders.BP?.name).toBe(assembly.panelLayout.labels.BP);
      expect(orders.BP?.canvasLabel).not.toBe(orders.BP?.name);
      const id = Object.keys(assembly.panelLayout.layers)[0]!;
      const changed = { [id]: { ...orders[id]!, layerOrder: -1 } };
      expect(restoredPieceOrders(sample, changed)[id]!.layerOrder).toBe(-1);
      expect(restoredPieceOrders(sample, {})).toEqual(orders);
      saved.set(
        shirtPieceStorageKey(sample),
        JSON.stringify({ [id]: { ...orders[id]!, layerOrder: undefined } }),
      );
      expect(readShirtPieceEdits(sample)[id]!.layerOrder).toBeUndefined();
      const marks = readShirtConstructionEdits(sample).marks;
      expect(marks).toEqual(assembly.patternMarks);
      expect(marks.some((m) => m.clothFold?.innerLayer)).toBe(true);
      expect(readShirtConstructionEdits({ ...pattern, archiveId: 'archive' }).marks).toEqual([]);
      expect(readShirtConstructionEdits({ ...sample, canonicalShirt: false }).marks).toEqual([]);
      saved.set(patternMarksKey(pattern), JSON.stringify(marks.slice(1)));
      expect(readShirtConstructionEdits(pattern, true).marks).toEqual(marks.slice(1));
      expect(readShirtConstructionEdits(sample).marks).toEqual(marks);
      saved.set(patternMarksKey(sample), '[]');
      expect(readShirtConstructionEdits(sample).marks).toEqual([]);
      expect(readShirtConstructionEdits(pattern).marks).toEqual(marks.slice(1));
    } finally {
      vi.unstubAllGlobals();
    }
  },
  30000,
);

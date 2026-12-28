import { beforeAll, describe, expect, it, vi } from 'vitest';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { readShirtDraftProject } from './draft-project';
import { unfoldShirtForFitting } from './cut-on-fold';
import { prepareFashionCraftInput, initialFashionCraftPlacements } from './fashioncraft-input';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { ShirtFixture } from './fixture';
import { nameUnlinkedSeams, planUnlinkedSeams, proportionalSewingPlan, resolveProportionalSeam } from './multi-edge-sewing';
import { applyShirtDrawnMarks } from './pattern-marks';
import { applyShirtCustomSeams, shirtSeamDisplayLengths, type ShirtSeamSpan } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';

const widths = { a1: 80, a2: 120, b1: 30, b2: 55, b3: 75 };
let fixture: ShirtFixture;
let a: ShirtSeamSpan[];
let b: ShirtSeamSpan[];
const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
const unlink = (fixture: ShirtFixture, seam: Parameters<typeof nameUnlinkedSeams>[0]) =>
  nameUnlinkedSeams(seam, planUnlinkedSeams(fixture, seam));
const fold = (pieceId: string) => ({
  id: pieceId + '-fold', pieceId, mode: 'cut-fold', points: [],
  edges: [pieceId + ':cut:3', pieceId + ':cut:0'],
} as const);
beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000036', name: 'Multi-edge sewing', size: 'M',
  });
  fixture = applyWorkspacePattern(draft, {
    removed: [],
    pieces: Object.entries(widths).map(([id, width], index) => {
      const x = index * 190;
      return { id, name: id, outline: [{ x, y: 0 }, { x: x + width, y: 0 }, { x: x + width, y: 90 }, { x, y: 90 }] };
    }),
  });
  const span = (pieceId: string): ShirtSeamSpan => ({ pieceId, from: `${pieceId}:cut:0`, to: `${pieceId}:cut:1` });
  a = ['a1', 'a2'].map(span);
  b = ['b1', 'b2', 'b3'].map(span);
});

describe('M:N segment sewing', () => {
  it('uses physical lengths and order to pair 2 edges with 3, reversing the full B chain', () => {
    const seam = resolveProportionalSeam(fixture, [a, b], 'reversed');
    const plan = proportionalSewingPlan(fixture, seam);
    expect(plan.sections.map(({ a, b }) => [a[0].pieceId, b[0].pieceId])).toEqual([
      ['a1', 'b3'], ['a2', 'b3'], ['a2', 'b2'], ['a2', 'b1'],
    ]);
    expect(plan.sections[0]!.b[0].pointMm.x).toBe(4 * 190 + 75);
    expect(plan.lengthsMm).toEqual([200, 160]);
    expect(plan.ratio).toBe(0.8);
    expect(plan.sections[0]!.a[1].arcMm).toBeCloseTo(80);
    const matched = pairShirtPatternSeam(fixture, seam, 10);
    expect(matched.status).toBe('matched');
    if (matched.status !== 'matched') throw new Error(matched.message);
    expect(matched.pairs.every(({ a, b }) => Math.abs(b.arcMm - 0.8 * a.arcMm) < 1e-8)).toBe(true);
    const sewn = { ...fixture, seams: [seam] };
    const input = prepareFashionCraftInput(sewn, initialFashionCraftPlacements(sewn), body);
    expect(input.seams).toHaveLength(1);
    expect(input.seams[0]!.chainMetrics?.lengthsM).toEqual([0.2, 0.16]);
  });

  it('keeps distinct section IDs on LAN origins without crypto.randomUUID', () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      const seam = resolveProportionalSeam(fixture, [a, b], 'reversed');
      const edits = unlink(fixture, seam);
      expect(edits.length).toBeGreaterThan(1);
      expect(edits[0].id).toBe(seam.id);
      expect(new Set(edits.map(({ id }) => id)).size).toBe(edits.length);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('unlinks all sections with the same physical endpoints, including trimmed portions and direction', () => {
    const seam = resolveProportionalSeam(fixture, [a, b.map((side, index) =>
      index === 1 ? { ...side, trim: [0.05, 0.1], walkBackward: true } : side)], 'reversed');
    const before = proportionalSewingPlan(fixture, seam);
    const edits = unlink(fixture, { ...seam, plannedRatio: 1, equalLength: true });
    const split = applyShirtCustomSeams(fixture, edits);
    expect(split.seams).toHaveLength(before.sections.length);
    expect(split.seams.every(({ plannedRatio, equalLength }) => plannedRatio === 1 && equalLength)).toBe(true);
    split.seams.forEach((section, index) => {
      const after = proportionalSewingPlan(split, section).sections[0]!;
      for (const side of ['a', 'b'] as const) {
        expect(after[side].map(({ pieceId }) => pieceId)).toEqual(before.sections[index]![side].map(({ pieceId }) => pieceId));
        after[side].forEach(({ pointMm }, endpoint) => {
          expect(pointMm.x).toBeCloseTo(before.sections[index]![side][endpoint]!.pointMm.x, 6);
          expect(pointMm.y).toBeCloseTo(before.sections[index]![side][endpoint]!.pointMm.y, 6);
        });
      }
    });
  });

  it('uses existing imported sewing boundaries and matches in proportion despite unmatched notches', () => {
    const tableProjection = { ...fixture.tableProjection, pieces: fixture.tableProjection.pieces.map((piece) => {
      if (piece.pieceId !== 'b3') return piece;
      const vertices = piece.contours[0].vertices.map((vertex) => ({ ...vertex, pointMm: {
        x: vertex.pointMm.x === 760 ? 765 : 830, y: vertex.pointMm.y === 0 ? 8 : 80,
      } }));
      return { ...piece, contours: [...piece.contours, { ...piece.contours[0], contourId: 'stitch', role: 'sewing-boundary' as const, vertices }] };
    }) };
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === 'a1')!;
    const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
    const features = fixture.pieceFeatures.get(key)!;
    const pieceFeatures = new Map(fixture.pieceFeatures).set(key, {
      ...features, notches: [...features.notches, { kind: 'notch', origin: 'operator',
        at: { x: 15, y: 0 }, seg: [{ x: 15, y: 0 }, { x: 15, y: 3 }], confidence: 1, ranges: [], depthMm: 3 }],
    });
    const imported = { ...fixture, tableProjection, pieceFeatures };
    const seam = resolveProportionalSeam(imported, [a, b], 'same');
    expect(shirtSeamDisplayLengths(imported, seam)).toEqual([200, 150]);
    const plan = proportionalSewingPlan(imported, seam);
    expect(plan.lengthsMm).toEqual([200, 150]);
    expect(plan.sections.find(({ b }) => b[0].pieceId === 'b3')?.b[0].pointMm.y).toBe(8);
    expect(pairShirtPatternSeam(imported, seam, 12).status).toBe('matched');
    expect(unlink(imported, seam)).toHaveLength(4);
  });

  it('rejects repeated or overlapping spans and an empty side', () => {
    expect(() => resolveProportionalSeam(fixture, [[a[0]!, a[0]!], b], 'same')).toThrow('overlapping');
    expect(() => resolveProportionalSeam(fixture, [a, [a[0]!]], 'same')).toThrow('overlapping');
    expect(() => resolveProportionalSeam(fixture, [a, []], 'same')).toThrow('each side');
  });

  it('keeps the group available when the split would create a section shorter than 1 mm', () => {
    const first = { pieceId: 'b1', from: 'b1:cut:1', to: 'b1:cut:2', trim: [0, 0.11] } as const;
    const seam = resolveProportionalSeam(fixture, [a, [first, b[1]!, { ...b[2]!, trim: [0, 10 / 75] }]], 'same');
    expect(proportionalSewingPlan(fixture, seam).sections).toHaveLength(4);
    expect(() => planUnlinkedSeams(fixture, seam)).toThrow('at least 1 mm');
  });

  it('preserves the absence of reflected stitching when a mixed cut-on-fold seam is unlinked', () => {
    const folded = applyShirtDrawnMarks(fixture, [fold('a1'), fold('b1')]);
    const seam = resolveProportionalSeam(folded, [a, b.slice(0, 2)], 'same');
    expect(unfoldShirtForFitting({ ...folded, seams: [seam] }).seams).toHaveLength(1);
    const edits = unlink(folded, seam);
    expect(edits[0]!.skipFoldMirror).toBe(true);
    const split = unfoldShirtForFitting(applyShirtCustomSeams(folded, edits));
    expect(split.seams).toHaveLength(edits.length);
    expect(split.seams.some(({ foldReflection }) => foldReflection)).toBe(false);
  });

  it('uses the reflected half of imported sewing boundaries when all pieces are cut on fold', () => {
    const folded = applyShirtDrawnMarks(fixture, [fold('a1'), fold('b1')]);
    const imported = { ...folded, tableProjection: { ...folded.tableProjection,
      pieces: folded.tableProjection.pieces.map((piece) => {
        if (piece.pieceId !== 'a1' && piece.pieceId !== 'b1') return piece;
        const [cut] = piece.contours;
        const [left, right] = cut.vertices;
        const vertices = cut.vertices.map((vertex) => ({ ...vertex, pointMm: {
          x: vertex.pointMm.x === left!.pointMm.x ? left!.pointMm.x + 5 : right!.pointMm.x - 5,
          y: vertex.pointMm.y === 0 ? 8 : 80,
        } }));
        return { ...piece, contours: [...piece.contours, { ...cut, contourId: 'inner', role: 'sewing-boundary' as const, vertices }] };
      }),
    } };
    const seam = resolveProportionalSeam(imported, [[a[0]!], [b[0]!]], 'same');
    const sewn = { ...imported, seams: [seam] };
    const input = prepareFashionCraftInput(sewn, initialFashionCraftPlacements(sewn), body);
    expect(input.seams).toHaveLength(2);
    expect(input.seams[1]!.id).toBe(seam.id + ':fold-copy');
    expect(input.seams[0]!.chainMetrics?.lengthsM).toEqual(proportionalSewingPlan(imported, seam).lengthsMm.map((mm) => mm / 1000));
    expect(input.seams[1]!.chainMetrics?.lengthsM).toEqual(input.seams[0]!.chainMetrics?.lengthsM);
  });

  it('drops a self-stitch at a shared corner and keeps the remaining mesh correspondence', () => {
    const adjacent = { pieceId: 'a1', from: 'a1:cut:1', to: 'a1:cut:2' };
    const seam = resolveProportionalSeam(fixture, [[{ ...a[0]!, walkBackward: true }, a[1]!], [adjacent]], 'same');
    const sewn = { ...fixture, seams: [seam] };
    const input = prepareFashionCraftInput(sewn, initialFashionCraftPlacements(sewn), body);
    expect(input.seams[0]!.pairs.length).toBeGreaterThan(1);
    expect(input.seams[0]!.pairs.every(([first, second]) => first !== second)).toBe(true);
    const metrics = input.seams[0]!.chainMetrics!;
    expect(metrics.weightsM).toHaveLength(input.seams[0]!.pairs.length);
    expect(metrics.weightsM.every((weight) => weight > 0)).toBe(true);
    expect(metrics.weightsM.reduce((sum, weight) => sum + weight, 0))
      .toBeCloseTo((metrics.lengthsM[0] + metrics.lengthsM[1]) / 2, 9);
  });

  it('still has enough physical stitches when a short seam shares one end vertex', () => {
    const adjacent = { pieceId: 'a1', from: 'a1:cut:1', to: 'a1:cut:2', trim: [0, 0.98] } as const;
    const short = { ...a[0]!, walkBackward: true, trim: [0.98, 0] } as const;
    const seam = resolveProportionalSeam(fixture, [[short], [adjacent]], 'same');
    const sewn = { ...fixture, seams: [seam] };
    const input = prepareFashionCraftInput(sewn, initialFashionCraftPlacements(sewn), body);
    expect(input.seams[0]!.pairs.length).toBeGreaterThanOrEqual(2);
  });
});

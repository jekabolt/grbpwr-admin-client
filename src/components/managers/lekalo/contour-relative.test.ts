import { needsLinkedFix } from './contour-seams';
import { describe, it, expect } from 'vitest';
import { pathOf, dist } from 'lib/grade-map/geom';
import { outwardNormal } from './contour-geometry';
import { offsetRun, locateOnRun, stitchingRun } from './contour-relative';
import { applyWorkspacePattern } from './workspace-pieces';
import { readShirtDraftProject } from './draft-project';
import { applyShirtCustomSeams } from './sewing';
import { applyShirtDrawnMarks } from './pattern-marks';
import { reviewContour } from './contour-review';
import { compareSections, validateShift } from './contour-seams';

const ring = [
  { x: 0, y: 0 },
  { x: 60, y: 0 },
  { x: 100, y: 30 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
].map((pointMm, i) => ({ pointMm, vertexId: 'v' + i }));
describe('piece-relative edits', () => {
  it('offsets each segment of a bent side by exactly five regardless of winding', () => {
    for (const vertices of [ring, [...ring].reverse()]) {
      const ids = vertices
        .filter((v) => ['v0', 'v1', 'v2'].includes(v.vertexId))
        .map((v) => v.vertexId);
      for (const amount of [5, -5]) {
        const move = offsetRun(vertices, ids, amount, { before: 0, after: 0 });
        expect(move.offsets).toHaveLength(3);
        ids.slice(0, -1).forEach((key, i) => {
          const axis = outwardNormal(
            vertices,
            vertices.findIndex((v) => v.vertexId === key),
            true,
          )!;
          for (const id of ids.slice(i, i + 2)) {
            const v = move.offsets!.find((o) => o.vertexId === id)!;
            expect(v.dx * axis.x + v.dy * axis.y).toBeCloseTo(amount, 7);
          }
        });
      }
    }
  });
  it('measures along both legs from either end and handles the closing edge', () => {
    const stations = [ring[4]!, ring[0]!, ring[1]!];
    const path = pathOf(
      stations.map((v) => v.pointMm),
      false,
    )!;
    const a = locateOnRun(ring, stations, path, false, 120)!;
    const b = locateOnRun(ring, stations, path, true, 40)!;
    expect(a.point).toEqual({ x: 20, y: 0 });
    expect(dist(a.point, b.point)).toBeCloseTo(0);
    expect(a.index).toBe(0);
    expect(a.ratio).toBeCloseTo(1 / 3);
    expect(locateOnRun(ring, stations, path, true, 161)).toBeUndefined();
  });
  it('keeps the stitch path distinct from the cut and projects the mark back', () => {
    const selected = ring.slice(0, 2);
    const stitch = stitchingRun(selected, [
      { x: 5, y: 5 },
      { x: 90, y: 5 },
      { x: 90, y: 90 },
      { x: 5, y: 90 },
    ])!;
    expect(stitch.total).toBeCloseTo(55);
    const p = locateOnRun(ring, selected, stitch, false, 20)!;
    expect(p.cut.x).toBeCloseTo(25);
    expect(p.point.y).toBeCloseTo(5);
    expect(p.precise).toBe(true);
  });
  it('projects a measured stitch station normally across a changing allowance in either direction', () => {
    const stations = [
      { x: 0, y: 8 },
      { x: 100, y: 18 },
    ].map((pointMm, i) => ({ pointMm, vertexId: 's' + i }));
    const path = pathOf(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      false,
    )!;
    for (const reverse of [false, true]) {
      const at = locateOnRun(stations, stations, path, reverse, reverse ? 40 : 60)!;
      expect(at.precise).toBe(true);
      expect(at.cut).toEqual({ x: 60, y: 14 });
      expect(at.ratio).toBeCloseTo(0.6);
    }
    const doubled = [...stations, { pointMm: { x: 0, y: 25 }, vertexId: 's2' }];
    expect(locateOnRun(doubled, doubled, path, false, 60)?.precise).toBe(false);
  });
  it('offsets each segment of a bent side by exactly five regardless of winding', () => {
    for (const vertices of [ring, [...ring].reverse()]) {
      const ids = vertices
        .filter((v) => ['v0', 'v1', 'v2'].includes(v.vertexId))
        .map((v) => v.vertexId);
      for (const amount of [5, -5]) {
        const move = offsetRun(vertices, ids, amount, { before: 0, after: 0 });
        expect(move.offsets).toHaveLength(3);
        ids.slice(0, -1).forEach((key, i) => {
          const axis = outwardNormal(
            vertices,
            vertices.findIndex((v) => v.vertexId === key),
            true,
          )!;
          for (const id of ids.slice(i, i + 2)) {
            const v = move.offsets!.find((o) => o.vertexId === id)!;
            expect(v.dx * axis.x + v.dy * axis.y).toBeCloseTo(amount, 7);
          }
        });
      }
    }
  });
  it('measures along both legs from either end and handles the closing edge', () => {
    const stations = [ring[4]!, ring[0]!, ring[1]!];
    const path = pathOf(
      stations.map((v) => v.pointMm),
      false,
    )!;
    const a = locateOnRun(ring, stations, path, false, 120)!;
    const b = locateOnRun(ring, stations, path, true, 40)!;
    expect(a.point).toEqual({ x: 20, y: 0 });
    expect(dist(a.point, b.point)).toBeCloseTo(0);
    expect(a.index).toBe(0);
    expect(a.ratio).toBeCloseTo(1 / 3);
    expect(locateOnRun(ring, stations, path, true, 161)).toBeUndefined();
  });
  it('keeps the stitch path distinct from the cut and projects the mark back', () => {
    const selected = ring.slice(0, 2);
    const stitch = stitchingRun(selected, [
      { x: 5, y: 5 },
      { x: 90, y: 5 },
      { x: 90, y: 90 },
      { x: 5, y: 90 },
    ])!;
    expect(stitch.total).toBeCloseTo(55);
    const p = locateOnRun(ring, selected, stitch, false, 20)!;
    expect(p.cut.x).toBeCloseTo(25);
    expect(p.point.y).toBeCloseTo(5);
    expect(p.precise).toBe(true);
  });
});
async function example() {
  const { fixture } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000033',
    name: 'Review',
    size: 'M',
  });
  const base = applyWorkspacePattern(fixture, {
    removed: [],
    pieces: ['a', 'b'].map((id) => ({
      id,
      name: id,
      outline: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
    })),
  });
  const joined = applyShirtCustomSeams(base, [
    {
      id: 'seam',
      name: 'Side',
      direction: 'reversed',
      notchSections: true,
      a: { pieceId: 'a', from: 'a:cut:1', to: 'a:cut:2' },
      b: { pieceId: 'b', from: 'b:cut:1', to: 'b:cut:2' },
    },
  ]);
  return (fraction: number, fixed = false, omit = false) =>
    applyShirtDrawnMarks(
      joined,
      (omit ? ['a'] : ['a', 'b']).map((pieceId) => ({
        id: pieceId + '-n',
        pieceId,
        mode: 'notch',
        points: [],
        edges: [pieceId + ':cut:1', pieceId + ':cut:2'],
        edgeFraction: pieceId === 'a' ? 0.5 : fraction,
        notchDistance: fixed && pieceId === 'b' ? { from: 'start', mm: fraction * 100 } : undefined,
      })),
    );
}
describe('notch review in Edit Contour', () => {
  it('finds compensating shifts even with exactly the same outline and seam lengths', async () => {
    const sample = await example(),
      prior = sample(0.5),
      after = sample(0.44);
    const result = reviewContour(prior, after, 'b', new Set());
    expect(result.seams).toHaveLength(1);
    const { check, row } = result.seams[0]!;
    expect(row?.differenceMm).toBeCloseTo(0);
    expect(check.kind).toBe('notch');
    expect(check.delta).toBeCloseTo(6);
    expect(check.repair?.delta).toBeCloseTo(-6);
    expect(check.repair?.at.y).toBeCloseTo(50);
    expect(() => validateShift(row, check.repair!)).toThrow();
    const restored = reviewContour(
      prior,
      sample(0.5),
      'b',
      new Set(),
      undefined,
      undefined,
      check.repair,
    );
    expect(restored.seams[0]?.restored).toBe(true);
  });
  it('leaves pre-existing gaps out of automatic linked corrections', async () => {
    const sample = await example(),
      tolerance = { unit: 'mm' as const, limit: 3 };
    const initial = sample(0.5),
      shifted = sample(0.44);
    const broken = reviewContour(initial, shifted, 'b', new Set(), tolerance).seams[0]!;
    expect(needsLinkedFix(broken, tolerance)).toBe(true);
    const existing = reviewContour(
      shifted,
      shifted,
      'b',
      new Set(),
      tolerance,
      undefined,
      undefined,
      new Set([broken.id]),
    ).seams[0]!;
    expect(needsLinkedFix(existing, tolerance)).toBe(false);
    const corrected = reviewContour(shifted, initial, 'b', new Set(), tolerance).seams[0]!;
    expect(needsLinkedFix(corrected, tolerance)).toBe(false);
  });
  it('highlights a new mismatch even when a bigger one was reduced elsewhere', async () => {
    const sample = await example();
    const row = reviewContour(sample(0.5), sample(0.44), 'b', new Set()).seams[0]!.row!;
    const withErrors = (differences: number[]) => ({
      ...row,
      notches: {
        ...row.notches!,
        sections: row.notches!.sections!.map((s, i) => ({ ...s, differenceMm: differences[i]! })),
      },
    });
    expect(
      compareSections(withErrors([15, 0]), withErrors([1, 5]), { unit: 'mm', limit: 3 }).level,
    ).toMatchObject({ kind: 'section', index: 1, delta: 5 });
  });
  it('does not silently move a fixed notch or one without a peer', async () => {
    const sample = await example();
    const prior = sample(0.5);
    const fixed = reviewContour(prior, sample(0.44, true), 'b', new Set()).seams[0]!;
    expect(fixed.check.repair).toBeUndefined();
    const missing = reviewContour(prior, sample(0.5, false, true), 'b', new Set()).seams[0]!;
    expect(missing.check.kind).toBe('pair');
    expect(missing.check.repair).toBeUndefined();
  });
});

import { describe, it, expect } from 'vitest';
import type { ShirtSeam, ShirtSide } from '../fixture';
import { pairSewingPaths, type SavedSewingSide } from '../pair-sewing-paths';
import { gradingSchema } from './document';
import { registrationSource, registeredPaths, matchPreview } from './seam-registration';

const p = (x: number, y = 0) => ({ x, y });
const span = (pieceId: string): ShirtSide => ({
  pieceId,
  range: [0, 1],
  lengthMm: 120,
  vertexIds: ['P', 'Q'],
  samples: [p(0), p(120)],
  contourId: 'cut',
});
const seam: ShirtSeam = {
  id: 'join',
  name: 'Join',
  operationNumber: 10,
  direction: 'same',
  sideA: span('A'),
  sideB: span('B'),
};
function side(pieceId: string, notches: number[], lift = 0): SavedSewingSide {
  return {
    spans: [{ pieceId, cutStations: [p(0), p(120)], sewingPath: [p(0, lift), p(120, lift)] }],
    notches: notches.map((x) => ({ spanIndex: 0, point: p(x, lift), on: 'sewing' as const })),
  };
}
const source = (a: number[], b: number[], direction: ShirtSeam['direction'] = 'same', lift = 0) =>
  registrationSource(
    'L',
    { ...seam, direction },
    { direction, a: side('A', a, lift), b: side('B', b) },
  )!;

describe('manual notch registration in sewing order', () => {
  it('uses the saved orientation for both real and virtual marks on reversed B', () => {
    const input = source([30, 60, 92], [28, 56], 'reversed');
    const before = JSON.stringify(input.paths);
    const result = matchPreview(input, [
      { a: 60, b: 64 },
      { a: 30, b: 32 },
      { a: 92, b: 92 },
    ]);
    expect(result.remaining).toBe(0);
    expect(result.sections.map((s) => s.delta)).toEqual([2, 2, -4, 0]);
    expect(result.paths.b.notches.map((n) => n.point.x)).toEqual([28, 56, 88]);
    for (const spacingMm of [2, 14, 500]) {
      const plan = pairSewingPaths({ ...result.paths, spacingMm });
      expect(
        plan.status === 'matched' && plan.pairs.filter((p) => p.notch).map((p) => p.b.arcMm),
      ).toEqual([32, 64, 92]);
    }
    expect(JSON.stringify(input.paths)).toBe(before);
  });
  it('does not silently fill interior gaps or reuse stale stations', () => {
    const input = source([40, 90], []);
    const one = matchPreview(input, [{ a: 40, b: 43 }]);
    expect(one.remaining).toBe(1);
    expect(() => registeredPaths(source([40, 90], [], 'same', 0.01), one.record)).toThrow(
      /changed/,
    );
    expect(() => registeredPaths(source([41, 90], []), one.record)).toThrow(/changed/);
    expect(() => registeredPaths(source([40, 90], [], 'reversed'), one.record)).toThrow(/changed/);
    expect(() => registeredPaths({ ...input, size: 'S' }, one.record)).toThrow(/changed/);
    expect(() => registeredPaths({ ...input, seam: 'other' }, one.record)).toThrow(/changed/);
    const doc = { version: 1, sheets: [], seamMatches: [one.record] };
    expect(gradingSchema.parse(doc).seamMatches).toEqual([one.record]);
    expect(gradingSchema.safeParse({ ...doc, seamMatches: [one.record, one.record] }).success).toBe(
      false,
    );
  });
  it('forbids crossed, repeated, short, unanchored and out-of-range stations', () => {
    const input = source([40, 90], []);
    for (const pairs of [
      [
        { a: 40, b: 44 },
        { a: 90, b: 39 },
      ],
      [
        { a: 40, b: 42 },
        { a: 40, b: 86 },
      ],
      [
        { a: 40, b: 42 },
        { a: 90, b: 42 },
      ],
      [
        { a: 40, b: 42 },
        { a: 90, b: 42.9 },
      ],
      [{ a: 40, b: 0.99 }],
      [{ a: 90, b: 119.2 }],
      [{ a: 30, b: 30 }],
      [{ a: 90, b: 121 }],
      [{ a: 90, b: Infinity }],
    ])
      expect(() => matchPreview(input, pairs)).toThrow();
  });
  it('separates boundary marks from interior stations and never cuts a new notch', () => {
    const input = source([0, 119.93], [0.2, 1.3, 120]);
    expect(input.a.ends).toHaveLength(2);
    expect(input.b.ends).toHaveLength(2);
    expect(matchPreview(input, []).remaining).toBe(1);
    const result = matchPreview(input, [{ a: 2, b: 1.3 }]);
    expect(result.sections).toHaveLength(2);
    expect(input.paths.a.notches?.length).toBe(2);
    expect(result.paths.a.notches[0].point.x).toBeCloseTo(2);
    const edge = source([0, 119.93], []);
    expect(matchPreview(edge, []).sections).toEqual([{ a: 120, b: 120, delta: 0 }]);
  });
  it('does not offer manual stitching on a fold, unverified cut or proportional operation', () => {
    const paths = source([30], []).paths;
    for (const change of [
      { foldReflection: true as const },
      { stitchOn: 'cut' as const },
      { proportional: true as const },
    ])
      expect(registrationSource('L', { ...seam, ...change }, paths)).toBeUndefined();
    expect(
      registrationSource('L', seam, {
        ...paths,
        a: { spans: [{ pieceId: 'A', cutStations: [p(0), p(120)] }] },
      }),
    ).toBeUndefined();
  });
});

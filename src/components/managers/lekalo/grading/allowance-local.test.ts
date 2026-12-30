import { correspondLines, registeredCuts } from 'lib/pattern-import/adapters/rul/correspond';
import { polylineLength } from 'lib/pattern-import/write/geom';
import { expect, it } from 'vitest';
import { allowanceRuns } from './allowance-runs';
import { offsetRegisteredEdges } from './allowance-edge-offset';
import { netFromCut } from './allowance-rule';

const original = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 60 },
  { x: 0, y: 60 },
];
it('keeps the physical side for both windings and any start vertex', () => {
  for (const ring of [original, [...original].reverse()]) {
    for (let i = 0; i < ring.length; i++) {
      const cut = [...ring.slice(i), ...ring.slice(0, i)];
      const sewing = netFromCut(cut, 10);
      const { from, to } = allowanceRuns(sewing).edges.find((e) =>
        e.points.every((p) => p.x === 110),
      )!;
      const expected = cut.map((p) => ({ ...p, x: p.x === 120 ? 125 : 0 }));
      expect(
        offsetRegisteredEdges(cut, sewing, 10, {
          defaultMm: 10,
          edges: [{ from, to, mm: 15 }],
          corners: [],
        }),
      ).toEqual(expected);
    }
  }
});
it('rejects unknown, duplicated, folded or collapsed runs', () => {
  const seam = netFromCut(original, 10);
  const { from, to } = allowanceRuns(seam).edges[0];
  const e = { from, to, mm: 15 };
  const profile = { defaultMm: 10, edges: [e], corners: [] };
  for (const edges of [[{ ...e, from: 'missing' }], [e, e], [{ ...e, mm: 0 }]]) {
    expect(() => offsetRegisteredEdges(original, seam, 10, { ...profile, edges })).toThrow();
  }
  expect(() =>
    offsetRegisteredEdges(original, seam, 10, { ...profile, foldEdges: [{ from, to }] }),
  ).toThrow();
});

it('retains the length of closely spaced sewing vertices without shifting the other sizes', () => {
  const straight = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
  ];
  const turns = Array.from({ length: 20 }, (_, i) => ({ x: 60 + i * 0.004, y: i % 2 ? 0.008 : 0 }));
  const curved = [straight[0], ...turns, straight[1]];
  const lines = [straight, curved, straight.slice().reverse()];
  const legacy = correspondLines(lines, false);
  const result = correspondLines(lines, false, true);
  if (!legacy.ok || !result.ok) throw Error('Missing matching end points.');
  expect(polylineLength(curved, false) - polylineLength(legacy.lines[1], false)).toBeGreaterThan(
    0.05,
  );
  expect(result.lines[1]).toHaveLength(curved.length);
  for (const [i, line] of result.lines.entries()) {
    expect(polylineLength(line, false)).toBeCloseTo(polylineLength(lines[i], false), 8);
    expect(line.length).toBe(curved.length);
    for (const [j, p] of line.entries()) {
      if (j) expect(p.x).toBeGreaterThan(line[j - 1].x);
      expect(p.x).toBeCloseTo(curved[j].x, 0);
      expect(p.y).toBeCloseTo(i === 1 ? curved[j].y : 0, 9);
    }
  }
});

it('keeps verified stations through a shifted start and subdivisions, refusing ambiguous or reordered claims', () => {
  const next = original.map((p) => ({ x: p.x * 1.1, y: p.y + 2 }));
  const rotated = [...next.slice(1), next[0]];
  expect(registeredCuts([original, rotated], [original, next])).toEqual([original, next]);
  const split = [...rotated, { x: 66, y: 2 }];
  const result = registeredCuts([original, split], [original, next]);
  expect(result?.[0]).toEqual([original[0], { x: 60, y: 0 }, ...original.slice(1)]);
  expect(result?.[1]).toEqual([next[0], { x: 66, y: 2 }, ...next.slice(1)]);
  const invalid = [next[0], next[2], next[1], next[3]];
  expect(registeredCuts([original, rotated], [original, invalid])).toBeUndefined();
  expect(registeredCuts([original, rotated], [original, original])).toBeUndefined();
  expect(registeredCuts([original, [...rotated, next[0]]], [original, next])).toBeUndefined();
});

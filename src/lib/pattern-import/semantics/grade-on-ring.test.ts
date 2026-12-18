import { expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PtMm, SizeRun } from '../types';
import { gradeOnRing } from './grade-on-ring';

const p = (x: number, y = 0): PtMm => ({ x, y });
const old = [p(3, 0.2), p(5, 0.1), p(7)];
const wall = [p(6), p(9)];
const outer = [p(0), p(5), p(10), p(10, 10), p(0, 10)];
const candidate: PieceCandidate = {
  seed: 0,
  rank: 0,
  outcome: 'closed',
  outer,
  inside: [],
  walls: [],
  textsInside: [],
  bbox: { minX: 0, maxX: 10, minY: 0, maxY: 10 },
  areaMm2: 100,
  p95Mm: 0,
  sourceCoverage: 1,
  systemDraft: { method: 'shown', from: [] },
  derived: [{ kind: 'grade-draw', pts: old }],
};
const run: SizeRun = {
  encoding: 'declared-dash',
  evidence: [],
  sizes: [
    { label: 'M', classId: 1, rank: 0, file: null },
    { label: 'L', classId: 2, rank: 1, file: null },
  ],
};
const stroke = [p(2), p(4)];
function fixture(lines: PtMm[][] = [stroke, [p(4), p(8)]], foreign: PtMm[][] = []): ChainSet {
  return {
    chains: [],
    classes: [],
    bundles: [],
    orphans: [],
    warnings: [],
    printedInk: [
      { classId: 1, sourceLabel: 'M', lines },
      { classId: 2, sourceLabel: 'L', lines: foreign },
    ],
  };
}

it('reports the selected arc in the direction of the grade and keeps the original stroke', () => {
  for (const ring of [outer, outer.slice().reverse(), [...outer.slice(1), outer[0]]]) {
    const result = gradeOnRing({ ...candidate, outer: ring }, fixture(), run, [wall]);
    expect(result.updates.get(old)).toEqual([p(3), p(5), p(7)]);
    expect([...result.extra]).toEqual([stroke]);
  }
  expect(old[0]).toEqual(p(3, 0.2));
});
it('does not use a point, a crossing, a missing middle or another size as evidence', () => {
  for (const set of [
    fixture([[p(3)], [p(4), p(8)]]),
    fixture([
      [p(3, -2), p(3, 2)],
      [p(4), p(8)],
    ]),
    fixture([stroke]),
    fixture([], [stroke, [p(4), p(8)]]),
    fixture(undefined, [[p(5, -1), p(5, 1)]]),
    fixture(undefined, [[p(4, 0.05), p(7, 0.05)]]),
  ]) {
    const result = gradeOnRing(candidate, set, run, [wall]);
    expect(result.extra.size).toBe(0);
    expect(result.updates.size).toBe(0);
  }
});
it('keeps manual choices, shared pens, detours and spans missing both anchors unchanged', () => {
  expect(
    gradeOnRing({ ...candidate, operatorCorner: outer }, fixture(), run, [wall]).updates.size,
  ).toBe(0);
  expect(
    gradeOnRing(
      candidate,
      fixture(),
      { ...run, sizes: run.sizes.map((s) => ({ ...s, classId: 1 })) },
      [wall],
    ).updates.size,
  ).toBe(0);
  expect(
    gradeOnRing({ ...candidate, outer: [p(0), p(5, 3), ...outer.slice(2)] }, fixture(), run, [wall])
      .updates.size,
  ).toBe(0);
  expect(gradeOnRing(candidate, fixture(), run, [[p(0), p(1)]]).updates.size).toBe(0);
});
it('does not rebind to ink with an ambiguous or changed size label', () => {
  const set = fixture();
  const layer = set.printedInk![0];
  layer.sourceLabel = 'L';
  expect(gradeOnRing(candidate, set, run, [wall]).updates.size).toBe(0);
  layer.sourceLabel = 'M';
  set.printedInk!.push({ ...layer });
  expect(gradeOnRing(candidate, set, run, [wall]).updates.size).toBe(0);
});
it('keeps the previous span when a new ring takes a shortcut across a corner', () => {
  const bent = [p(3), p(5, 2), p(7)];
  const result = gradeOnRing(
    { ...candidate, derived: [{ kind: 'grade-draw', pts: bent }] },
    fixture(),
    run,
    [wall],
  );
  expect(result.updates.size).toBe(0);
});

import { automaticDrafts } from './automatic-draft';
import type { PieceCandidate, PieceFamily, Sheet, ChainSet, SizeRun } from '../types';
import { expect, it } from 'vitest';
import { sharedRecess, restoreRecess } from './shared-recess';
import type { PtMm } from '../types';

const box = [
  { x: 0, y: 0 },
  { x: 80, y: 0 },
  { x: 80, y: 60 },
  { x: 0, y: 60 },
];
const slot = [
  { x: 55, y: 60 },
  { x: 55, y: 15 },
  { x: 25, y: 15 },
  { x: 25, y: 60 },
];
const fill = [...box.slice(0, 3), ...slot, box[3]];
const shifted = fill.map((p) => ({ ...p, x: p.x + 5 }));
const read = (a: PtMm[], b: PtMm[], own = slot, outer = fill) =>
  sharedRecess(
    outer,
    box,
    [own],
    [
      { rank: 0, outer: a },
      { rank: 2, outer: b },
    ],
  );

it('retains the original recessed boundary across the ring seam', () => {
  const rotated = [...fill.slice(5), ...fill.slice(0, 5)];
  expect(read(fill, fill, slot, rotated)).toEqual({ points: rotated, from: [0, 2] });
});
it('does not borrow a neighbouring recess or follow an unsupported side', () => {
  expect(read(fill, shifted)).toBeUndefined();
  expect(read(fill, fill, [])).toBeUndefined();
  expect(
    read(fill, fill, slot, [...fill.slice(0, 1), { x: 40, y: -5 }, ...fill.slice(1)]),
  ).toBeUndefined();
});
it('does not choose a self-intersection or a small notch as the missing side', () => {
  expect(read(fill, fill, slot, [box[0], box[2], box[1], ...slot, box[3]])).toBeUndefined();
  const notch = [
    { x: 43, y: 60 },
    { x: 40, y: 54 },
    { x: 37, y: 60 },
  ];
  const small = [...box.slice(0, 3), ...notch, box[3]];
  expect(read(small, small, notch, small)).toBeUndefined();
});

it('trims only a snap-sized crossover and retains both original sides', () => {
  const crossed = (d: number) => [
    box[0],
    { x: 40 + d, y: d / 10 },
    { x: 40 - d, y: d / 10 },
    box[1],
    ...fill.slice(2),
  ];
  // Crossing diagonals at the join, with a tiny return between them.
  const tiny = read(fill, fill, slot, crossed(0.1));
  expect(tiny?.points).toHaveLength(fill.length + 1);
  expect(tiny?.points[1].x).toBeCloseTo(40);
  expect(read(fill, fill, slot, crossed(1))).toBeUndefined();
});

it('does not count the same rank twice', () => {
  expect(
    sharedRecess(
      fill,
      box,
      [slot],
      [
        { rank: 1, outer: fill },
        { rank: 1, outer: fill },
      ],
    ),
  ).toBeUndefined();
});

it('records a retained fill in the draft and keeps the original guard and manual decisions', () => {
  const guard = {
    status: 'held' as const,
    issues: [{ kind: 'corner_blind' as const, at: slot[0] }],
  };
  const held = {
    seed: 0,
    rank: 1,
    outer: fill,
    outcome: 'closed',
    guard,
    cornerBase: { points: box, guard },
  } as PieceCandidate;
  const ready = (rank: number) => ({
    ...held,
    rank,
    guard: { status: 'ready' as const, issues: [] },
    cornerBase: undefined,
  });
  const apply = (c: PieceCandidate) =>
    automaticDrafts(
      [{ seed: 0, candidates: [ready(0), c, ready(2)] } as PieceFamily],
      { texts: [] } as unknown as Sheet,
      {
        classes: [{ id: 1, role: 'size', chains: [0] }],
        chains: [{ id: 0, pts: slot }],
      } as unknown as ChainSet,
      [],
      { sizes: [{ rank: 1, label: 'M', classId: 1 }] } as SizeRun,
    )[0].candidates[1];
  expect(apply(held)).toMatchObject({
    outer: fill,
    systemDraft: { method: 'retained-fill', from: [0, 2], guard },
  });
  const manual = { ...held, operatorCorner: box };
  expect(apply(manual)).toBe(manual);
});

it('restores a straight shortcut only from the same directed path and its own ink', () => {
  const shortcut = [...box.slice(0, 3), slot[0], { x: 40, y: 60 }, slot[3], box[3]];
  const readArc = (second: PtMm[], own = slot, ring = shortcut) =>
    restoreRecess(
      ring,
      box,
      [own],
      [
        { rank: 0, outer: fill },
        { rank: 2, outer: second },
      ],
    );
  const rotated = [...fill.slice(5), ...fill.slice(0, 5)];
  const result = readArc(rotated);
  expect(result?.from).toEqual([0, 2]);
  expect(result?.points).toEqual(expect.arrayContaining(fill));
  expect(result?.points).toHaveLength(fill.length);
  expect(readArc(shifted)).toBeUndefined();
  expect(readArc([...fill].reverse())).toBeUndefined();
  expect(readArc(fill, [])).toBeUndefined();
  expect(
    readArc(
      fill,
      slot,
      shortcut.map((p, i) => (i === 4 ? { ...p, y: 58 } : p)),
    ),
  ).toBeUndefined();
});

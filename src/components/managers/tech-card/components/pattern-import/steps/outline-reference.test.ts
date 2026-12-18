import { expect, it } from 'vitest';
import type { PieceCandidate, PieceFamily, SizeRun } from 'lib/pattern-import/types';
import { outlineReference } from './outline-reference';

const pts = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 3, y: 2 },
];
const open = { rank: 1, outer: [], outcome: 'leak' } as unknown as PieceCandidate;
const closed = { rank: 2, outer: pts, outcome: 'closed' } as PieceCandidate;
const family = { candidates: [open, closed] } as PieceFamily;
const run = {
  sizes: [
    { rank: 1, label: 'S' },
    { rank: 2, label: 'M' },
    { rank: 3, label: 'L' },
  ],
} as SizeRun;

it('labels a stored extrapolation with both source sizes, keeping it distinct from a physical cut', () => {
  const candidate = {
    ...open,
    gradeHint: {
      pred: pts,
      from: [2, 3] as [number, number],
      extrapolated: true,
      refusals: ['not-bracketed'],
    },
  };
  expect(outlineReference(candidate, family, run)).toMatchObject({
    name: 'Grade estimate',
    points: pts,
    description: expect.stringContaining('Extrapolated outline from sizes M and L'),
  });
  expect(candidate.outer).toEqual([]);
});
it('shows only a named usable sibling of this family when there is no estimate', () => {
  expect(outlineReference(open, family, run)?.name).toBe('Reference size M');
  expect(outlineReference(open, { ...family, candidates: [open] }, run)).toBeUndefined();
  expect(outlineReference(closed, family, run)).toBeUndefined();
  expect(outlineReference(open, family)).toBeUndefined();
});

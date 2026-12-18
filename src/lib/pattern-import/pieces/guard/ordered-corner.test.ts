import { expect, it } from 'vitest';
import { arcLengths, bboxOfPts } from '../grade/vec';
import { followsAxis } from './ordered-corner';

it('requires a single traversal of the visible turn, in either direction', () => {
  const corner = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ];
  const axis = { points: corner, lengths: arcLengths(corner), box: bboxOfPts(corner) };
  expect(followsAxis([...corner].reverse(), axis)).toBe(true);
  expect(followsAxis([corner[0], { x: 2, y: 0 }, ...corner.slice(1)], axis)).toBe(true);
  expect(followsAxis([corner[0], corner[2]], axis)).toBe(false);
  expect(followsAxis([...corner.slice(0, 2), { x: 9, y: 0 }, ...corner.slice(1)], axis)).toBe(
    false,
  );
  expect(
    followsAxis(
      corner.map((p) => ({ ...p, x: p.x + 0.02 })),
      axis,
    ),
  ).toBe(false);
});

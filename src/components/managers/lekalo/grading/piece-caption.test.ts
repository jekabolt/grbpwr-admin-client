import { it, expect } from 'vitest';
import { pieceCaption } from './piece-caption';
const rect = (w: number, h: number) => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

it('moves the caption away from grain and placket on narrow fronts', () => {
  const cut = rect(234, 630);
  const grain = { a: { x: 117, y: 190 }, b: { x: 117, y: 470 } };
  const placement = pieceCaption(cut, undefined, grain, 1, 'Right front', 'S');
  expect(placement.lines).toEqual(['Right front · S']);
  expect(placement.x).toBe(117);
  expect(placement.y < 178 || placement.y > 482).toBe(true);
});

it('fits two lines before placing a label below a small piece', () => {
  const cut = rect(90, 150);
  expect(pieceCaption(cut, undefined, undefined, 1, 'Sleeve', 'XL').lines).toEqual([
    'Sleeve',
    'XL',
  ]);
  expect(pieceCaption(cut, undefined, undefined, 2, 'Sleeve', 'XL').y).toBeLessThan(0);
});

it('avoids the opening of a concave outline even when its centre is empty', () => {
  const cut = [
    ...rect(200, 150).slice(0, 3),
    { x: 140, y: 150 },
    { x: 140, y: 40 },
    { x: 60, y: 40 },
    { x: 60, y: 150 },
    { x: 0, y: 150 },
  ];
  const point = pieceCaption(cut, undefined, undefined, 1, 'Panel', 'M');
  expect(point.y).toBeLessThanOrEqual(28);
});

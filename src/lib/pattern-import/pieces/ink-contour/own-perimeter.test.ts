import { describe, expect, it } from 'vitest';
import { ownPerimeter } from './own-perimeter';

const p = (x: number, y: number) => ({ x, y });
const ring = [p(0, 0), p(20, 0), p(20, 10), p(0, 10)];
const box = { minX: -1, minY: -1, maxX: 21, maxY: 11 };
const rest = [ring[1], ring[2], ring[3], ring[0]];
const prove = (strokes: (typeof ring)[]) => ownPerimeter(strokes, box, 0.3, [1])(ring);

describe('whole-perimeter printed support', () => {
  it('accepts a uniquely aligned short break in the printed row', () => {
    expect(prove([rest, [ring[0], p(9.5, 0)], [p(10.5, 0), ring[1]]])).toBe(true);
  });
  it('rejects a missing interval even when all ring vertices are on their size', () => {
    expect(prove([rest, [ring[0], p(4, 0)], [p(7, 0), ring[1]]])).toBe(false);
  });
  it('requires both ends of a break to have a single mate', () => {
    expect(
      prove([rest, [ring[0], p(9.5, 0)], [p(10.5, 0), ring[1]], [p(10.5, 0.1), p(13, 0.1)]]),
    ).toBe(false);
  });
  it('refuses an aligned gap that the printed size key does not declare', () => {
    const ink = [rest, [ring[0], p(9.5, 0)], [p(10.5, 0), ring[1]]];
    expect(ownPerimeter(ink, box, 0.3, [0.4])(ring)).toBe(false);
  });
  it('checks the closing edge and refuses a different size row outside snap', () => {
    expect(prove([ring])).toBe(false);
    expect(prove([rest, [p(0, 0.7), p(20, 0.7)]])).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';

import { removeRetracedTips, signedArea } from './geom';

const p = (x: number, y: number) => ({ x, y });
const ring = [p(0, 0), p(5, 0), p(5, 8), p(7, 8), p(4, 8), p(0, 8)];

describe('removeRetracedTips', () => {
  it('cancels the duplicated edge interval and preserves the enclosed area', () => {
    for (const oriented of [ring, ring.slice().reverse()]) {
      for (let i = 0; i < ring.length; i++) {
        const rotated = [...oriented.slice(i), ...oriented.slice(0, i)];
        for (const pts of [rotated, [...rotated, rotated[0]]]) {
          const cleaned = removeRetracedTips(pts);
          expect(cleaned).not.toContain(ring[3]);
          expect(cleaned).toHaveLength(pts.length - 1);
          expect(signedArea(cleaned)).toBe(signedArea(pts));
        }
      }
    }
  });

  it('retains a narrow notch with distinct sides', () => {
    const notch = ring.map((point, i) => (i === 3 ? p(point.x, point.y + 0.001) : point));
    expect(removeRetracedTips(notch)).toBe(notch);
  });
});

import { describe, expect, it } from 'vitest';
import { cornerPatch } from './corner';
const p = (x: number, y: number) => ({ x, y });
const ring = [p(-20, 0), p(-4, 0), p(0, 4), p(0, 20), p(-20, 20)];
const own = [p(-12, 0), p(-6, 0), p(0, 6), p(0, 12)];
const pick = { issue: p(-2, 2), pin: own[1], handles: own };
describe('operator corner', () => {
  it('restores the intersection and leaves the other side of a cyclic outline in place', () => {
    for (const r of [ring, ring.slice().reverse()]) {
      const result = cornerPatch(r, pick, own);
      expect(result.vertex).toEqual(p(0, 0));
      expect(result.points).toContainEqual(ring[4]);
      expect(result.points).not.toContainEqual(ring[1]);
    }
  });
  it('requires owned marks and a pin on the replaced arc', () => {
    expect(cornerPatch(ring, pick, own.slice(1)).points).toBeUndefined();
    expect(cornerPatch(ring, { ...pick, pin: ring[4] }, [...own, ring[4]]).points).toBeUndefined();
  });
});

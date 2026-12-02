import { describe, expect, it } from 'vitest';
import { WorkBudget } from '../../adapters/budget';
import { cornerPatch, missingRepeatedMarks, skipsPrintedAxis } from './corner';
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
  it('rejects a chord without intermediate evidence at the spacing of the opposite arm', () => {
    const oneSide = [...own, p(0, 8), p(0, 10)];
    expect(missingRepeatedMarks(pick.handles, oneSide)).toBe(true);
    expect(missingRepeatedMarks(pick.handles, [...oneSide, p(-9, 0)])).toBe(false);
  });
  it('protects the centre of a printed segment on the removed arc in either direction', () => {
    const original = [p(-4, 0), p(0, 0), p(0, 4)];
    const chord = [original[0], original[2]];
    const axis = [p(-3, 0), p(-2, 0)];
    for (const line of [axis, axis.slice().reverse()]) {
      expect(skipsPrintedAxis(original, chord, [line], new WorkBudget())).toBe(true);
      expect(skipsPrintedAxis(original, original, [line], new WorkBudget())).toBe(false);
    }
    const crossing = [p(-2, -1), p(-2, 1)];
    expect(skipsPrintedAxis(original, chord, [crossing], new WorkBudget())).toBe(false);
  });
  it('requires owned marks and a pin on the replaced arc', () => {
    expect(cornerPatch(ring, pick, own.slice(1)).points).toBeUndefined();
    expect(cornerPatch(ring, { ...pick, pin: ring[4] }, [...own, ring[4]]).points).toBeUndefined();
  });
});

import { expect, it } from 'vitest';
import { unfoldedGradeSpan } from './fold';

const fold = { a: { x: 0, y: 0 }, b: { x: 0, y: 100 } };
it('joins the mirrored grade at either exact fold endpoint in either traversal direction', () => {
  for (const end of [fold.a, fold.b]) {
    const arm = [{ x: 4, y: end.y + 1 }, { x: 2, y: end.y }, end];
    const whole = [...arm, { x: -2, y: end.y }, { x: -4, y: end.y + 1 }];
    expect(unfoldedGradeSpan(arm, fold)).toEqual(whole);
    expect(unfoldedGradeSpan(arm.slice().reverse(), fold)).toEqual(whole);
    expect(arm.length).toBe(3);
  }
});
it('keeps the original landing checks for gaps, interior contacts and crossings', () => {
  const start = { x: 4, y: 0 };
  for (const pts of [
    [start, { x: 0.01, y: 0 }],
    [start, { x: 0, y: 45 }],
    [start, { x: -1, y: 0 }, fold.a],
    [fold.b, fold.a],
    [start, { x: 0, y: 12 }, fold.a],
  ]) {
    expect(unfoldedGradeSpan(pts, fold)).toBeUndefined();
  }
});

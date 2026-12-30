import { describe, expect, it } from 'vitest';
import { registerFrames, registrationMarks } from './paper-registration';

describe('temporary pattern registration', () => {
  const a = { x: 850, y: 435 },
    b = { x: -521, y: -210 };
  const frames = [a, b].map(({ x, y }, i) => ({
    drawing: {
      cut: [
        { x, y },
        { x: x + 120, y: y + 100 },
        { x: x - 10 - i * 80, y: y - 30 },
      ],
    },
    x: 0,
    y: 0,
    w: 210,
    h: 130,
  }));
  it('coincides at the chosen points without rotating, resizing or editing either piece', () => {
    const source = JSON.stringify(frames);
    const result = registerFrames(frames, [a, b]);
    for (const [i, pin] of [a, b].entries()) {
      const f = result.frames[i]!;
      expect({ x: pin.x - f.x, y: -pin.y - f.y }).toEqual(result.origin);
      expect(f.w).toBe(220);
      expect(f.h).toBe(140);
      expect(f.drawing).toBe(frames[i].drawing);
      for (const point of f.drawing.cut) {
        expect(Math.abs(point.x - f.x)).toBeLessThanOrEqual(f.w / 2 - 5);
        expect(Math.abs(-point.y - f.y)).toBeLessThanOrEqual(f.h / 2 - 5);
      }
    }
    expect(JSON.stringify(frames)).toEqual(source);
  });
  it('ignores a missing or invalid anchor on either layer', () => {
    expect(registerFrames(frames, [a, undefined]).frames).toBe(frames);
    expect(registerFrames(frames, [a, { x: 1, y: NaN }]).frames).toBe(frames);
  });
  it('keeps a single anchor for a group and excludes ambiguous stations', () => {
    const marks = [{ seg: [a, b] }, { seg: [b, a] }, { seg: [a, b] }];
    const points = [a, b];
    const lines = marks.map(({ seg }) => ({ points, label: 'Left corner to centre', target: seg }));
    expect(registrationMarks(marks, [...lines, lines[0]])).toEqual([
      { id: 1, point: b, points, label: lines[1].label },
    ]);
  });
});

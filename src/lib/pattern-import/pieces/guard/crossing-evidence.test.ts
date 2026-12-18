import { expect, it } from 'vitest';
import { shapeFaults, type Mark } from './geometry';

const p = (x: number, y: number) => ({ x, y });
const ring = [p(0, 0), p(-40, 0), p(-40, -40), p(0, -40)];
const crossing = [p(-10, 1.4), p(-4, 0.76), p(-3, 0.74), p(-2, 0.72), p(-2, -2)];
const sides = [[-14, -12, -10, -8].map((x) => p(x, 0)), [-12, -9, -6, -3].map((y) => p(0, y))];
function cornerFaults(lines: typeof sides, grouped: boolean, outline = ring) {
  const marks: Mark[] = lines.flatMap((stroke) =>
    stroke.map((point) => ({
      ...point,
      size: 'M',
      stroke: grouped ? stroke : undefined,
    })),
  );
  return shapeFaults(
    outline,
    (q, r) => marks.filter((m) => Math.hypot(m.x - q.x, m.y - q.y) <= r),
    'M',
  ).filter((f) => Math.hypot(f.at.x, f.at.y) < 4);
}
it('uses a corroborated straight stroke when another painted path crosses the corner band', () => {
  const lines = [...sides, crossing];
  expect(cornerFaults(lines, false).some((f) => f.kind === 'corner_miss')).toBe(true);
  expect(cornerFaults(lines, true)).toEqual([]);
  expect(cornerFaults(lines, true, [p(0, -2), p(-2, 0), ...ring.slice(1)]).length).toBeGreaterThan(
    0,
  );
});
it('keeps the original evidence when the competing path stays on one side', () => {
  const lines = [...sides, crossing.slice(0, -1)];
  expect(cornerFaults(lines, true)).toEqual(cornerFaults(lines, false));
});

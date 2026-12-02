import { describe, expect, it } from 'vitest';
import { bracketedRowRepair } from './bracketed-row';

const point = (x: number, y: number) => ({ x, y });
const issue = point(0, 1.5);
const bottom = Array.from({ length: 31 }, (_, i) => point(i - 15, 0));
const ring = [
  ...bottom.map((p) => (Math.abs(p.x) < 3 ? point(p.x, 1.5 - Math.abs(p.x) / 2) : p)),
  point(15, 20),
  point(-15, 20),
];
const row = (y: number) => bottom.slice(2, -2).map((p) => [point(p.x, y)]);
const neighbour = (y: number, turn = false) => [
  point(-16, y),
  ...(turn ? [point(-2, y), point(0, issue.y + y), point(2, y)] : []),
  point(16, y),
  point(16, 20),
  point(-16, 20),
];
const repair = (rows: ReturnType<typeof row>[], turn = false) =>
  bracketedRowRepair(ring, issue, rows, [neighbour(-0.15, turn), neighbour(0.15, turn)], 0.3);

describe('printed row between ready neighbours', () => {
  it('replaces only the excursion with the unique supported source row', () => {
    expect(repair([row(0)])).toEqual([...bottom, ...ring.slice(-2)]);
  });
  it('refuses two supported routes even if one lies closer', () => {
    expect(repair([row(0), row(0.02)])).toBeUndefined();
  });
  it('preserves a real corner followed by both neighbouring outlines', () => {
    expect(repair([row(0)], true)).toBeUndefined();
  });
  it('requires source operations inside the replacement as well as on both approaches', () => {
    expect(repair([row(0).filter(([p]) => Math.abs(p.x) >= 3)])).toBeUndefined();
  });
});

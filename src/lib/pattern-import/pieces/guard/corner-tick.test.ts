import { describe, expect, it } from 'vitest';
import type { PtMm } from '../../types';
import { acrossOwnMarks, samples, shapeFaults, type Mark } from './geometry';

/*
 * Leah FAC_L_B, size 00, sheet (1255.4, 278.5), from the 11 Dec read: the print draws the corner as
 * a tick — the upper side ends at (1256.65, 276.09), a short stroke turns at (1255.79, 277.74) onto
 * the lower side. The fill carried the upper side on to (1255.41, 278.52), 0.87 mm past the vertex,
 * and the guard said «ready».
 */
const p = (x: number, y: number): PtMm => ({ x, y });
const upper = [p(1266.0, 257.1), p(1262.51, 263.66), p(1260.58, 268.28), p(1256.65, 276.09)];
const tick = [p(1256.39, 276.58), p(1255.79, 277.74), p(1256.62, 278.75)];
const lower = [p(1259.3, 281.98), p(1294.05, 323.93)];
const print = [upper, tick, lower];
const overshoot = p(1255.41, 278.52);
// the fill as it ran, closed far away from the corner
const fill = [...upper, overshoot, p(1257.04, 279.25), ...lower, p(1330, 300), p(1300, 240)];
const drawn = [...upper, p(1255.79, 277.74), ...lower, p(1330, 300), p(1300, 240)];

const marks: Mark[] = print.flatMap((l) =>
  samples(l, 0.5, false).map((q) => ({ ...q, size: '00' })),
);
const near = (q: PtMm, r: number) => marks.filter((m) => Math.hypot(m.x - q.x, m.y - q.y) <= r);
// the corner checks at the tick (the far corners of the test ring have no print: corner_blind)
const atTick = (ring: PtMm[]) =>
  shapeFaults(ring, near, '00').filter(
    (f) => f.kind.startsWith('corner') && Math.hypot(f.at.x - 1255.8, f.at.y - 277.8) < 5,
  );

describe('a corner printed as a tick (Leah FAC_L_B 00)', () => {
  it('holds the fill that runs 0.87 mm past the printed vertex', () => {
    const faults = atTick(fill);
    expect(faults.map((f) => f.kind)).toEqual(['corner_over']);
    expect(faults[0].mm).toBeGreaterThan(0.5);
    expect(Math.hypot(faults[0].at.x - 1255.79, faults[0].at.y - 277.74)).toBeLessThan(0.2);
  });

  it('passes the cut through the vertex', () => {
    expect(atTick(drawn)).toEqual([]);
  });

  it('does not carry the upper side past the tick', () => {
    const far = near(overshoot, 14).map(({ x, y }) => p(x, y));
    expect(acrossOwnMarks(overshoot, far)!.d).toBeGreaterThan(0.5);
  });

  it('still carries a side past a mark where the print just ends', () => {
    const far = upper.flatMap((l, i) => (i ? samples([upper[i - 1], l], 0.5, false) : []));
    const past = p(1256.65 - 0.456 * 1.5, 276.09 + 0.89 * 1.5 + 0.1);
    expect(acrossOwnMarks(past, far)!.d).toBeLessThan(0.3);
  });
});

describe('a corner whose vertex is not printed', () => {
  // the bottom side ends in a mark at (−1.3, 0), the right side starts 1.3 mm above the vertex
  const marks = [p(-8, 0), p(-4, 0), p(-1.3, 0), p(0, -1.3), p(0, -6), p(0, -10)];
  it('still carries the bottom side on to the vertex', () =>
    expect(acrossOwnMarks(p(-0.2, 0.1), marks)!.d).toBeLessThan(0.15));
});

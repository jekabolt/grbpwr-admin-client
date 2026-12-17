import { describe, expect, it } from 'vitest';
import { closedHeadSizes } from './sheet-button-support';
import type { FastenerFinish } from './button-finishing';

function fastener(
  id: string,
  button: FastenerFinish['button'],
  diameterMm: number,
  sewing?: FastenerFinish['sewing'],
) {
  const finish: FastenerFinish = { color: '#323235', hole: 'straight', button, sewing };
  return { id, diameterMm, finish };
}

describe('button support below a cover', () => {
  it('includes the top thread and respects changes to a single fastening', () => {
    const row = [
      fastener('a', 'four-hole', 12, 'Square'),
      fastener('b', 'four-hole', 12, 'Cross'),
      fastener('c', 'four-hole', 12, 'Square'),
    ];
    const closed = new Set(row.map((btn) => btn.id));
    const sizes = closedHeadSizes(row, closed);
    expect(sizes.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(sizes[0]!.radiusM).toBeCloseTo(0.006);
    expect(sizes[0]!.heightM).toBe(sizes[2]!.heightM);
    expect(sizes[1]!.heightM).toBeGreaterThan(sizes[0]!.heightM);
    const changed = closedHeadSizes([fastener('a', 'four-hole', 16, 'Square')], closed);
    expect(changed[0]!.heightM).toBeGreaterThan(sizes[0]!.heightM);
    closed.delete('a');
    expect(closedHeadSizes(row, closed)).toEqual(sizes.slice(1));
  });

  it('does not assume an oval, a plain marker or an open button has a round head over the eye', () => {
    expect(
      closedHeadSizes(
        [
          fastener('a', 'stud', 10),
          fastener('b', 'toggle', 14),
          fastener('c', 'frog', 12),
          { id: 'd', diameterMm: 12 },
        ],
        new Set(['b', 'c', 'd']),
      ),
    ).toEqual([]);
  });
});

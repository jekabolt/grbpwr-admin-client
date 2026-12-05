import { describe, expect, it } from 'vitest';

import type { PtMm } from 'lib/pattern-import/types';

import { operatorGrainOn } from './build';
import { grainOutsideMm } from './grain-inside';

// The Oahu belt: strips 70 mm wide with a common bottom (y = 1569) and the top higher each size.
const strip = (top: number): PtMm[] => [
  { x: 463.4, y: top },
  { x: 533.3, y: top },
  { x: 533.3, y: 1569.4 },
  { x: 463.4, y: 1569.4 },
];
const TOPS = [1004.3, 953.4, 902.8, 826.4, 737.6, 636, 534.4, 420, 305.8];
// «horizontal» set on the largest strip: through its middle, 70 % of its width
const set = { a: { x: 473.876, y: 937.6 }, b: { x: 522.79, y: 937.6 } };
const deg = (a: PtMm, b: PtMm) => ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 180) % 180;

describe("the operator's grainline on every size of a nested piece", () => {
  it('lies inside each size and keeps its direction', () => {
    for (const top of TOPS) {
      const ring = strip(top);
      const [a, b] = operatorGrainOn(set, ring);
      expect(grainOutsideMm(a, b, [ring], 0)).toBe(0);
      expect(deg(a, b)).toBeCloseTo(deg(set.a, set.b), 6);
    }
  });

  it('a line already inside stays where the operator put it', () => {
    const ring = strip(305.8);
    expect(operatorGrainOn(set, ring)).toEqual([set.a, set.b]);
  });
});

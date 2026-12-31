import { describe, it, expect } from 'vitest';
import { writtenInternalPaths } from 'lib/pattern-import/adapters/dxf/written-internal';
import { firstAllowanceHit, projectAllowance, moveAllowanceNotch } from './seam-allowance';
import { assertPatternLayers } from './outline-quality';
import type { ShirtPoint } from './fixture';
const p = (x: number, y: number) => ({ x, y });
const box = (x: number, y: number, w: number, h: number) => [
  p(x, y),
  p(x + w, y),
  p(x + w, y + h),
  p(x, y + h),
];
describe('Production marks, corners and projection', () => {
  it('distinguishes an empty drill list from a legacy file and validates both R12 and R2000 blocks', () => {
    const symbol = { id: 1, closed: true, pts: box(0, 0, 10, 10) };
    const inside = { ...symbol, id: 0, pts: box(10, 12, 8, 7) };
    expect(writtenInternalPaths(undefined, [inside], 0, [])).toBeUndefined();
    expect(writtenInternalPaths({ internal: 1, drills: 0 }, [inside], 0, [])).toEqual(new Set([0]));
    for (const centers of [[], [{ at: p(5, 5) }]]) {
      const meta = { internal: 2, drills: 1 };
      expect(writtenInternalPaths(meta, [inside, symbol], 1, centers)).toEqual(new Set([0]));
      expect(writtenInternalPaths(meta, [symbol, inside], 1, centers)).toBeUndefined();
      expect(writtenInternalPaths(meta, [inside, symbol], 0, centers)).toBeUndefined();
    }
    expect(
      writtenInternalPaths({ internal: 1, drills: 1 }, [inside, symbol], 0, [{ at: p(3, 5) }]),
    ).toBeUndefined();
  });
  it('never borrows a distant edge or snaps behind a notch, including with near-zero normals', () => {
    const cut = box(0, 0, 10, 10);
    expect(firstAllowanceHit(p(-2, 3), p(1, 0), cut)).toBeUndefined();
    expect(firstAllowanceHit(p(0, 3), p(0, 1), cut)).toEqual(p(0, 3));
    expect(firstAllowanceHit(p(5, 3), p(0, 0), cut)).toBeUndefined();
    for (const scale of [1e-12, 1, 1e8])
      expect(firstAllowanceHit(p(0.001, 3), p(scale, 0), cut)).toEqual(p(10, 3));
    const u = [p(0, 0), p(60, 0), p(60, 60), p(45, 60), p(45, 20), p(20, 20), p(20, 60), p(0, 60)];
    expect(firstAllowanceHit(p(14, 32), p(1, 0), u)).toEqual(p(20, 32));
  });
  it('retains the notch station and depth across corner types, widths, rotation and winding', () => {
    for (const sign of [-1, 1])
      for (const angle of [0, 0.31, 1.3])
        for (const kind of ['mitre', 'square', 'clip', 'round'] as const) {
          const map = ({ x, y }: ShirtPoint) =>
            p(
              42 + sign * (x * Math.cos(angle) - y * Math.sin(angle)),
              12 + y * Math.cos(angle) + x * Math.sin(angle),
            );
          const sewing = box(0, 0, 80, 160).map(map);
          const stations = sewing.map((pointMm, i) => ({ pointMm, vertexId: 's' + i }));
          const at = map(p(80, 34));
          const notch = {
            at,
            kind: 'notch' as const,
            origin: 'operator' as const,
            depthMm: 3,
            seg: [at, map(p(77, 34))] as [ShirtPoint, ShirtPoint],
            ranges: [],
            confidence: 1,
          };
          let current = notch as Parameters<typeof moveAllowanceNotch>[0],
            previous = sewing;
          for (const defaultMm of [5, 17, 5]) {
            const { cut } = projectAllowance(stations, {
              defaultMm,
              corners: [{ at: 's1', kind }],
              edges: [],
            });
            assertPatternLayers(cut, sewing);
            current = moveAllowanceNotch(current, previous, sewing, cut);
            const goal = map(p(80 + defaultMm, 34));
            expect(Math.hypot(current.at.x - goal.x, current.at.y - goal.y)).toBeLessThan(0.02);
            expect(
              Math.hypot(current.seg[1].x - current.seg[0].x, current.seg[1].y - current.seg[0].y),
            ).toBeCloseTo(3);
            previous = cut;
          }
        }
  });
});

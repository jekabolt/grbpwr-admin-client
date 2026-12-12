import { describe, expect, it } from 'vitest';
import { signedArea } from 'lib/grade-map/geom';
import type { ShirtPoint } from './fixture';
import { inspectCornerFold } from './corner-fold-check';
import { allowanceLayout, projectAllowance, type AllowanceProfile } from './seam-allowance';

const rectangle = [{ x: 0, y: 0 }, { x: 110, y: 0 }, { x: 110, y: 90 }, { x: 0, y: 90 }];
const stations = rectangle.map((pointMm, index) => ({ vertexId: 'v' + index, pointMm }));
const standard: AllowanceProfile = { defaultMm: 10, edges: [], corners: [] };
const at = (layout: ReturnType<typeof allowanceLayout>, id = 'v0') => layout.corners.find((corner) => corner.at === id)!;

describe('checking a folded allowance corner', () => {
  it('finds matching cuts on either axis and preserves each clipped layer through both folds', () => {
    const layout = allowanceLayout(stations);
    const { cut } = projectAllowance(stations, standard);
    for (const first of ['before', 'after'] as const) {
      const result = inspectCornerFold(layout, at(layout), standard, cut, first);
      expect(result.limited).toBe(false);
      expect(result.checkedDepth).toBeCloseTo(10, 4);
      expect(result.gap).toBeUndefined();
      expect(result.overhang).toBeUndefined();
      expect(result.layers.map((layers) => layers.length)).toEqual([1, 2, 4]);
      const layerArea = (layers: (typeof result.layers)[number]) =>
        layers.reduce((area, { polygon }) => area + Math.abs(signedArea(polygon)), 0);
      expect(layerArea(result.layers[1])).toBeCloseTo(layerArea(result.layers[0]), 8);
      expect(layerArea(result.layers[2])).toBeCloseTo(layerArea(result.layers[0]), 8);
    }
  });

  it('distinguishes a clipped corner gap from an imported protrusion in the moving allowance', () => {
    const layout = allowanceLayout(stations);
    const clipped: AllowanceProfile = { ...standard, corners: [{ at: 'v0', kind: 'clip' }] };
    const gap = inspectCornerFold(layout, at(layout), clipped, projectAllowance(stations, clipped).cut, 'after');
    expect(gap.gap?.mm).toBeCloseTo(10, 3);
    expect(gap.overhang).toBeUndefined();
    const cut = [
      { x: -10, y: 100 }, { x: -10, y: 0 }, { x: -13, y: -10 },
      { x: 120, y: -10 }, { x: 120, y: 100 },
    ];
    const overhang = inspectCornerFold(layout, at(layout), standard, cut, 'after');
    expect(overhang.overhang?.mm).toBeCloseTo(3, 4);
    expect(overhang.gap).toBeUndefined();
  });

  it('keeps the physical first edge and measured depth when an imported ring is reversed', () => {
    const profile: AllowanceProfile = { ...standard, edges: [{ from: 'v0', to: 'v1', mm: 18 }] };
    const layout = allowanceLayout(stations);
    const cut = projectAllowance(stations, profile).cut;
    const direct = inspectCornerFold(layout, at(layout), profile, cut, 'after');
    const reversedLayout = allowanceLayout([...stations].reverse());
    const reversedProfile = { ...profile, edges: [{ from: 'v1', to: 'v0', mm: 18 }] };
    const reversed = inspectCornerFold(reversedLayout, at(reversedLayout), reversedProfile, [...cut].reverse(), 'before');
    const swap = inspectCornerFold(layout, at(layout), profile, cut, 'before');
    expect([direct.width, direct.nextWidth]).toEqual([18, 10]);
    expect([swap.width, swap.nextWidth]).toEqual([10, 18]);
    expect(direct.firstEdge).toBe(swap.nextEdge);
    expect(direct.nextEdge).toBe(swap.firstEdge);
    expect(reversed.width).toBe(direct.width);
    expect(reversed.checkedDepth).toBe(direct.checkedDepth);
    expect(reversed.limited).toBe(false);
    expect(reversed.overhang).toEqual(direct.overhang);
    expect(reversed.gap).toEqual(direct.gap);
  });

  it('reports remaining material past the first crease after both folds even when the first two cuts match', () => {
    const triangle = [stations[0]!, stations[1]!, { vertexId: 'v2', pointMm: { x: 110, y: 110 } }];
    const layout = allowanceLayout(triangle);
    const profile: AllowanceProfile = { ...standard, corners: [{ at: 'v0', kind: 'foldback-after' }] };
    const result = inspectCornerFold(layout, at(layout), profile, projectAllowance(triangle, profile).cut, 'after');
    expect(result.gap?.mm ?? 0).toBeLessThan(0.001);
    expect(result.overhang?.mm ?? 0).toBeLessThan(0.001);
    expect(result.secondOverhang?.mm).toBeCloseTo(Math.SQRT2 * 10, 3);
  });

  it('honors a saved zero-width cut-on-fold edge even when a new fold is absent', () => {
    const layout = allowanceLayout(stations);
    const profile: AllowanceProfile = { ...standard, foldEdges: [{ from: 'v0', to: 'v1' }] };
    expect(() => inspectCornerFold(layout, at(layout), profile, projectAllowance(stations, profile).cut, 'after'))
      .toThrow('Both edges need an allowance');
  });

  it('rejects a second arm of the cut that crosses the same fold area', () => {
    const narrow = [[0, 0], [40, 0], [40, 40], [-24, 40], [-24, -15], [-12, -15], [-12, 12], [0, 12]]
      .map(([x, y], index) => ({ vertexId: 'v' + index, pointMm: { x: x!, y: y! } }));
    const layout = allowanceLayout(narrow);
    const profile: AllowanceProfile = { ...standard, defaultMm: 5, corners: [{ at: 'v0', kind: 'clip' }] };
    expect(() => inspectCornerFold(layout, at(layout), profile, projectAllowance(narrow, profile).cut, 'after'))
      .toThrow(/another edge|nearby edge/i);
  });

  it('measures a slanted cut to the sampled edge and avoids a match when no depth is available', () => {
    const narrow = [[0, 0], [40, 0], [40, 40], [0, 40]]
      .map(([x, y], index) => ({ vertexId: 'v' + index, pointMm: { x: x!, y: y! } }));
    const layout = allowanceLayout(narrow);
    const slant = [{ x: -10, y: -12 }, { x: 50, y: -7 }, { x: 50, y: 50 }, { x: -10, y: 50 }];
    const partial = inspectCornerFold(layout, at(layout), standard, slant, 'after');
    expect(partial.limited).toBe(true);
    expect(partial.checkedDepth).toBeCloseTo(9, 4);

    const zero = [{ x: -1, y: 0 }, { x: 41, y: 0 }, { x: 41, y: 41 }, { x: -1, y: 41 }];
    const absent = inspectCornerFold(layout, at(layout), { ...standard, defaultMm: 0.05 }, zero, 'after');
    expect(absent.checkedDepth).toBe(0);
    expect(absent.limited).toBe(true);
  });

  it('reports the available depth of a shorter actual cut and rejects a missing allowance', () => {
    const layout = allowanceLayout(stations);
    const importedCut: ShirtPoint[] = [
      { x: -10, y: -6 }, { x: 120, y: -6 }, { x: 120, y: 100 }, { x: -10, y: 100 },
    ];
    const result = inspectCornerFold(layout, at(layout), standard, importedCut, 'after');
    expect(result.limited).toBe(true);
    expect(result.checkedDepth).toBeCloseTo(6, 4);
    expect(result.layers[1]).toHaveLength(2);
    expect(() => inspectCornerFold(layout, at(layout), { ...standard, defaultMm: 0 }, importedCut, 'after'))
      .toThrow('Both edges need an allowance');
  });
});

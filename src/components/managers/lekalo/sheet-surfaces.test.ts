import { describe, expect, it } from 'vitest';
import { type ShirtFixture, type ShirtPoint } from './fixture';
import {
  shirtLayerGuideSchema,
  stationsOnLayerGuide,
  surfaceStitchPoints,
  type ShirtLayerGuide,
} from './layer-guides';
import {
  preserveGuideEnds,
  orderSurfaceGuides,
  registeredOpenMark,
  registeredSurfaceStitches,
  sizeSurfaceGuides,
  surfaceStitchPlan,
} from './sheet-surfaces';
import { pathOf } from 'lib/grade-map/geom';
import { boundarySupport } from './fashioncraft-layers';
import type { FashionCraftInput } from './fashioncraft-input';

const p = (x: number, y = 0) => ({ x, y });
it('keeps a sub-micron rounding residual off a boundary without changing a shared triangle edge', () => {
  const triangle = [0, 1, 2] as const;
  const model = {
    triangles: [triangle],
    vertices: [
      [0, 0],
      [0.1, 0],
      [0, 0.1],
      [0, -0.1],
    ].map((flat) => ({ flat })),
  } as unknown as FashionCraftInput;
  const near = { vertices: triangle, weights: [0.749995, 0.25, 0.000005] } as const;
  expect(boundarySupport(model, near).weights).toEqual([0.75, 0.25, 0]);
  const inside = { vertices: triangle, weights: [0.7499, 0.25, 0.0001] } as const;
  expect(boundarySupport(model, inside)).toBe(inside);
  const shared = {
    ...model,
    triangles: [triangle, [1, 0, 3] as const],
  } as unknown as FashionCraftInput;
  expect(boundarySupport(shared, near)).toBe(near);
});
it('registers a single whole internal mark by its outline ends and the full mating path', () => {
  const contour = [p(0), p(40), p(40, 20), p(0, 20)];
  const mate = pathOf([p(70, 5), p(90, 5), p(110, 5)], false)!;
  const mark = [p(40, 11), p(30, 11), p(0, 11)];
  expect(registeredOpenMark(contour, [mark], mate)).toMatchObject({
    reverse: true,
    from: 'e1',
    to: 'e3',
  });
  expect(registeredOpenMark(contour, [[...mark].reverse()], mate)).toMatchObject({
    reverse: false,
    from: 'e3',
    to: 'e1',
  });
  expect(registeredOpenMark(contour, [mark, [p(0, 6), p(40, 6)]], mate)).toBeUndefined();
  expect(registeredOpenMark(contour, [[p(1, 11), p(41, 11)]], mate)).toBeUndefined();
  expect(registeredOpenMark(contour, [[p(0, 11), p(20, 11.01), p(40, 11)]], mate)).toBeUndefined();
  expect(registeredOpenMark(contour, [mark], pathOf([p(0), p(40.01)], false)!)).toBeUndefined();
});

const end = (pieceId: string, ...points: ShirtPoint[]) => ({ pieceId, points });
const row = (n: number, a: ShirtLayerGuide['a'], b: ShirtLayerGuide['b']): ShirtLayerGuide => ({
  id: 'group-' + n,
  name: 'surface',
  stations: 5,
  a,
  b,
});
const first = row(0, end('p', p(0), p(0.5)), end('body', p(0, 0.1), p(0.5, 0.1)));
const next = row(1, end('q', p(0.1), p(0.6)), end('body', p(0.5, 0.1), p(1, 0.1)));

function sample({
  earlier = true,
  review = false,
  reversed = false,
  stale = false,
  guides = [first, next],
} = {}) {
  const panel = (pieceId: string) => ({
    pieceId,
    cameraMm: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
  });
  const result = {
    pieces: ['body', 'p', 'q'].map(panel),
    layerGuides: guides.map((g) => shirtLayerGuideSchema.parse(JSON.parse(JSON.stringify(g)))),
    seams: [
      {
        id: 's',
        direction: reversed ? 'reversed' : 'same',
        sideA: { pieceId: 'p', fitSewingSamples: [p(50), p(50, 20)] },
        sideB: { pieceId: 'q', fitSewingSamples: [p(10), p(10, 20)] },
      },
    ],
    sheetLayers: {
      guides,
      card: {
        operations: [
          { operationNumber: earlier ? 1 : 3, seamKeys: ['s'] },
          { operationNumber: 2, seamKeys: ['group'] },
        ],
        seams: [
          { seam_key: 's', status: 'confirmed', kind: 'edge', review },
          {
            seam_key: 'group',
            status: 'confirmed',
            kind: 'surface',
            side_b: guides.map(() => ({})),
            stale,
          },
        ],
      },
    },
  };
  return result as unknown as ShirtFixture;
}

describe('surface stitches', () => {
  it('uses the same stations for corresponding bends and retains interior tacks on a drawn guide', () => {
    const a = [p(0), p(2), p(2), p(4), p(4, 9)],
      b = [p(5, 1), p(9.1, 1), p(9.1, 10)];
    const sewn = surfaceStitchPoints(a, b, 6)!;
    expect(sewn.a).toEqual([p(0), p(2), p(4), p(4, 3), p(4, 6), p(4, 9)]);
    expect(sewn.b[2]).toEqual(b[1]);
    expect(sewn.b.at(-1)).toEqual(b.at(-1));
    expect(stationsOnLayerGuide([p(0), p(12)], 2)).toEqual([p(4), p(8)]);
    expect(surfaceStitchPoints(a, b, 2)).toBeUndefined();
    expect(surfaceStitchPoints(a, [p(0), p(13)], 6)).toBeUndefined();
    expect(surfaceStitchPoints(a, [p(0), p(5), p(5, 8)], 6)).toBeUndefined();
  });

  it('keeps the ends of long joins and validates the pitch before allocating samples', () => {
    const guides = [
      { ...first, stations: 24 },
      { ...next, stations: 66 },
    ];
    const imported = sizeSurfaceGuides(sample({ guides }), guides);
    expect(imported.map((g) => g.stations)).toEqual([25, 67]);
    const joins = registeredSurfaceStitches(sample({ guides: imported }));
    expect(joins.get(next.id)?.a).toHaveLength(67);
    expect(joins.get(first.id)?.b.at(-1)).toEqual(joins.get(next.id)?.b[0]);
    expect(stationsOnLayerGuide([p(0), p(400)], 128)).toHaveLength(128);
    expect(() => stationsOnLayerGuide([p(0), p(4)], 1e9)).toThrow(/stitches/);
    expect(surfaceStitchPoints([p(0), p(4)], [p(0), p(4)], 1e9)).toBeUndefined();
    expect(shirtLayerGuideSchema.safeParse({ ...first, stations: 2.5 }).success).toBe(false);
  });

  it('requires an unambiguous turn for a single imported row', () => {
    const a = end('p', p(0), p(0.2), p(0.2, 0.4));
    const b = end('body', p(0, 0.2), p(0.2, 0.2), p(0.2, 0.6));
    const run = (g: ShirtLayerGuide) => registeredSurfaceStitches(sample({ guides: [g] }));
    expect(run(row(0, a, b)).size).toBe(1);
    expect(run(row(0, a, { ...b, points: [...b.points].reverse() })).size).toBe(0);
    expect(run(first).size).toBe(0);
  });

  it('pins a complete straight line only when both the import and the saved guide register the ends', () => {
    const guide = { ...first, fullSpan: true as const };
    const f = sample({ guides: [guide] });
    expect(
      registeredSurfaceStitches(f)
        .get(guide.id)
        ?.a.map((q) => q.x),
    ).toEqual([0, 12.5, 25, 37.5, 50]);
    const current = (g: ShirtLayerGuide) => registeredSurfaceStitches({ ...f, layerGuides: [g] });
    expect(current(first).size).toBe(0);
    const updated = preserveGuideEnds(f, { ...first, stations: 67 });
    expect(current(updated).get(guide.id)?.a).toHaveLength(67);
    expect(current(updated).get(guide.id)?.a.at(-1)).toEqual(p(50));
    expect(
      preserveGuideEnds(f, { ...first, stations: 67, b: end('body', p(0.1), p(0.4)) }).keepEnds,
    ).toBeUndefined();
    expect(current({ ...guide, stations: guide.stations + 1 }).size).toBe(0);
    expect(current({ ...guide, b: end('body', p(0, 0.2), p(0.5, 0.2)) }).size).toBe(0);
    expect(
      registeredSurfaceStitches({ ...sample({ guides: [first] }), layerGuides: [guide] }).size,
    ).toBe(0);
  });

  it('joins both parts at the same host station only for the active earlier seam', () => {
    const f = sample(),
      match = registeredSurfaceStitches(f);
    expect(match.get(first.id)!.b.at(-1)).toEqual(match.get(next.id)!.b[0]);
    expect(match.get(next.id)!.a[0]).toEqual(p(10));
    for (const test of [{ earlier: false }, { reversed: true }, { review: true }, { stale: true }])
      expect(registeredSurfaceStitches(sample(test)).size).toBe(0);
    expect(registeredSurfaceStitches({ ...f, seams: [] }).size).toBe(0);
    expect(registeredSurfaceStitches({ ...f, seams: [...f.seams, ...f.seams] }).size).toBe(0);
  });

  it('does not reassign the other half when a guide has been adjusted or removed', () => {
    const f = sample();
    for (const layerGuides of [
      [first],
      [first, { ...next, stations: 4 }],
      [first, { ...next, id: 'manual' }],
      [first, { ...next, a: end('q', p(0.2), p(0.7)) }],
    ])
      expect(registeredSurfaceStitches({ ...f, layerGuides }).size).toBe(0);
  });

  it('reports the planned positions separately from the edge seam rows', () => {
    const f = sample();
    const [sewn] = surfaceStitchPlan(f);
    expect(sewn).toMatchObject({ steps: [2], missing: false, unavailable: false });
    expect(sewn!.paths.map((p) => [p.stations, p.insetA, p.insetB])).toEqual([
      [5, 0, 0],
      [5, 0, 0],
    ]);
    const [loose] = surfaceStitchPlan({ ...f, seams: [], layerGuides: [first] });
    expect(loose!.paths[0]).toMatchObject({ a: 50, b: 50, insetA: 50 / 6, insetB: 50 / 6 });
    expect(loose!.missing).toBe(true);
    const reduced = { ...f, pieces: f.pieces.filter((p) => p.pieceId !== 'body') };
    expect(surfaceStitchPlan(reduced)[0]).toMatchObject({ paths: [], missing: true });
    expect(surfaceStitchPlan({ ...f, sheetLayers: undefined })).toEqual([]);
  });

  it('retains a failed lookup for review without inventing a stitch count', () => {
    const f = sample();
    const unresolved = { surfaces: ['group'], skipped: [], stale: [], missing: [], stillFits: [] };
    const sheetLayers = { ...f.sheetLayers!, guides: [], unresolved };
    expect(surfaceStitchPlan({ ...f, sheetLayers })[0]).toMatchObject({
      paths: [],
      missing: true,
      unavailable: true,
    });
  });

  it('only assigns the immediately preceding edge in the original sequence during import', () => {
    const f = sample(),
      g = [first, next];
    const edges = [
      { ...f.seams[0]!, operationNumber: 1 },
      { ...f.seams[0]!, id: 'later', operationNumber: 2 },
    ];
    const base = f.sheetLayers!.card!;
    const set = (step = 3, seams = edges, guide = g, ops = base.operations) => {
      const card = {
        ...base,
        seams: [...base.seams, { ...base.seams[0]!, seam_key: 'later' }],
        operations: [
          ...ops,
          { ...base.operations[0]!, seamKeys: ['later'], operationNumber: step },
        ],
      };
      return orderSurfaceGuides(
        { ...f, seams, sheetLayers: { ...f.sheetLayers!, card } },
        guide,
      ).map((row) => row.afterSeamId);
    };
    expect(set()).toEqual(['s', 's']);
    expect(set(2)).toEqual([undefined, undefined]);
    expect(set(1)).toEqual([undefined, undefined]);
    expect(set(3, [edges[0]!])).toEqual([undefined, undefined]);
    expect(set(3, [edges[0]!, { ...edges[1]!, operationNumber: 3 }])).toEqual([
      undefined,
      undefined,
    ]);
    expect(set(3, edges, [{ ...first, afterSeamId: 'later' }, next])).toEqual(['later', 's']);
    expect(set(3, edges, g, [...base.operations, base.operations[1]!])).toEqual([
      undefined,
      undefined,
    ]);
    expect(first.afterSeamId).toBeUndefined();
  });

  it('keeps both ends and the same pitch when other lines take the total past 64', () => {
    const f = sample();
    expect(sizeSurfaceGuides(f, [first, next]).map((g) => g.stations)).toEqual([6, 6]);
    const full = [
      first,
      next,
      ...[2, 3, 4].map((i) => ({ ...first, id: 'other-' + i, stations: 18 })),
    ];
    expect(sizeSurfaceGuides(f, full).map((g) => g.stations)).toEqual([6, 6, 18, 18, 18]);
    expect(first.stations).toBe(5);
  });
});

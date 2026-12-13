import { describe, expect, it } from 'vitest';
import { type ShirtFixture, type ShirtPoint } from './fixture';
import {
  shirtLayerGuideSchema,
  stationsOnLayerGuide,
  surfaceStitchPoints,
  type ShirtLayerGuide,
} from './layer-guides';
import { registeredSurfaceStitches, sizeSurfaceGuides, surfaceStitchPlan } from './sheet-surfaces';

const p = (x: number, y = 0) => ({ x, y });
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

  it('requires an unambiguous turn for a single imported row', () => {
    const a = end('p', p(0), p(0.2), p(0.2, 0.4));
    const b = end('body', p(0, 0.2), p(0.2, 0.2), p(0.2, 0.6));
    const run = (g: ShirtLayerGuide) => registeredSurfaceStitches(sample({ guides: [g] }));
    expect(run(row(0, a, b)).size).toBe(1);
    expect(run(row(0, a, { ...b, points: [...b.points].reverse() })).size).toBe(0);
    expect(run(first).size).toBe(0);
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

  it('keeps the import pitch only within the original garment budget', () => {
    const f = sample();
    expect(sizeSurfaceGuides(f, [first, next]).map((g) => g.stations)).toEqual([6, 6]);
    const full = [
      first,
      next,
      ...[2, 3, 4].map((i) => ({ ...first, id: 'other-' + i, stations: 18 })),
    ];
    expect(sizeSurfaceGuides(f, full)).toBe(full);
    expect(first.stations).toBe(5);
  });
});

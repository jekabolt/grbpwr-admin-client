import { describe, expect, it } from 'vitest';
import type { ShirtFixture } from './fixture';
import type { FashionCraftInput } from './fashioncraft-input';
import { bridgeInPlace, bridgeRectangle, startRegisteredBridge } from './sheet-band-bridge';

describe('short ends of an inside insert', () => {
  const box = [
    { x: 7, y: 1 },
    { x: 37, y: 1 },
    { x: 87, y: 1 },
    { x: 87, y: 20 },
    { x: 7, y: 20 },
  ];
  it('uses the entire short edges with or without extra vertices', () => {
    const expected = {
      w: 80,
      h: 19,
      cx: 47,
      cy: 10.5,
      ends: [
        [box[0], box[4]],
        [box[2], box[3]],
      ],
    };
    expect(bridgeRectangle(box)).toEqual(expected);
    expect(bridgeRectangle([...box].reverse())).toEqual(expected);
  });
  it('declines curved sides, missing corners and ambiguous squares', () => {
    expect(bridgeRectangle(box.map((p, i) => (i === 1 ? { ...p, y: 3 } : p)))).toBeUndefined();
    expect(bridgeRectangle(box.slice(1, 4))).toBeUndefined();
    expect(bridgeRectangle(box.map((p) => ({ ...p, x: ((p.x - 7) * 19) / 80 })))).toBeUndefined();
  });
  it('leaves a moved, removed or re-ordered user stitch untouched', () => {
    const guides = ['one', 'two'].map((id, i) => ({
      id,
      stations: 2,
      fullSpan: true,
      afterSeamId: 'earlier',
      a: {
        pieceId: 'insert',
        points: [
          { x: i, y: 0 },
          { x: i, y: 1 },
        ],
      },
      b: {
        pieceId: id,
        points: [
          { x: 0.1, y: 0 },
          { x: 0.1, y: 1 },
        ],
      },
    }));
    const fixture = (layerGuides: typeof guides) =>
      ({
        sheetLayers: { splitBridge: { guides } },
        layerGuides,
        seams: [{ id: 'earlier' }],
      }) as unknown as ShirtFixture;
    const edits = structuredClone(guides);
    expect(bridgeInPlace(fixture(edits))).toBeDefined();
    expect(bridgeInPlace(fixture(edits.slice(1)))).toBeUndefined();
    const denser = guides.map((g) => ({ ...g, stations: 37, keepEnds: true as const }));
    expect(bridgeInPlace(fixture(denser))?.guides.map((g) => g.stations)).toEqual([37, 37]);
    edits[0]!.b.points[0]!.x += 0.02;
    expect(bridgeInPlace(fixture(edits))).toBeUndefined();
    expect(
      bridgeInPlace(fixture(guides.map((g) => ({ ...g, afterSeamId: 'late' })))),
    ).toBeUndefined();
  });
});

describe('starting a turned insert', () => {
  function run(
    edit?: (guides: ShirtFixture['layerGuides'], points: number[][]) => void,
    omit = false,
  ) {
    const guides = ['one', 'two'].map((id, i) => ({
      id,
      name: id,
      stations: 2,
      fullSpan: true as const,
      afterSeamId: 'earlier',
      stageA: true as const,
      a: {
        pieceId: 'middle',
        points: [
          { x: i, y: 0 },
          { x: i, y: 1 },
        ],
      },
      b: {
        pieceId: id,
        points: [
          { x: 0.1, y: 0 },
          { x: 0.1, y: 1 },
        ],
      },
    }));
    const current = structuredClone(guides);
    const f = {
      sheetLayers: { splitBridge: { pieceId: 'middle', guides } },
      layerGuides: current,
      seams: [{ id: 'earlier' }],
    } as unknown as ShirtFixture;
    const points = [0, 0.01, 0.02, 0.03].flatMap((y) => [
      [0, y, -0.1],
      [0.001, y, -0.102],
    ]);
    edit?.(current, points);
    const mesh = { vertices: points.map((world) => ({ world })) } as unknown as FashionCraftInput;
    const at = (i: number) => ({ vertices: [i, i, i] as const, weights: [1, 0, 0] as const });
    const rows = new Map(
      guides.map(
        ({ id }, j) =>
          [
            id,
            [4 * j, 4 * j + 2].map((i) => ({ a: at(i), b: at(i + 1), afterOperation: 7 })),
          ] as const,
      ),
    );
    const stitches = [...rows.values()].flat();
    if (omit) rows.delete('two');
    startRegisteredBridge(f, mesh, rows);
    return stitches.map((t) => t.afterOperation);
  }
  it('starts both ends together without adding stitches', () => {
    expect(run()).toEqual([undefined, undefined, undefined, undefined]);
  });
  it('keeps both ends scheduled when one end was changed, omitted or displaced', () => {
    const later = [7, 7, 7, 7];
    expect(run(undefined, true)).toEqual(later);
    expect(
      run((_, p) => {
        p[7]![2] = -0.099;
      }),
    ).toEqual(later);
    expect(
      run((_, p) => {
        p[7]![1] = 0.02;
      }),
    ).toEqual(later);
    expect(
      run((_, p) => {
        p[7]![0] = 0.01;
      }),
    ).toEqual(later);
    expect(
      run((g) => {
        Object.assign(g![1]!, { holdBacking: true });
      }),
    ).toEqual(later);
    expect(
      run((g) => {
        Object.assign(g![1]!, { stageA: undefined });
      }),
    ).toEqual(later);
    expect(
      run((g) => {
        Object.assign(g![1]!, { afterSeamId: 'changed' });
      }),
    ).toEqual(later);
  });
});

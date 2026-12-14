import { describe, expect, it } from 'vitest';
import type { ShirtFixture } from './fixture';
import { bridgeInPlace, bridgeRectangle } from './sheet-band-bridge';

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

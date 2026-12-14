import { afterEach, expect, it, vi } from 'vitest';
import type { ShirtFixture } from './fixture';
import { placeSheetPanels } from './sheet-placement';

function sample() {
  const pieces = ['a', 'b'].map((pieceId) => ({
    pieceId,
    positionM: [0, 0, 0],
    rotationRad: [0, 0, 0],
    sourceCenterMm: { x: 50, y: 50 },
    cameraMm: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
  }));
  const side = (pieceId: string, x: number) => ({
    pieceId,
    lengthMm: 100,
    samples: [
      { x, y: 0 },
      { x, y: 100 },
    ],
  });
  const seams = [{ id: 'later', sideA: side('a', 100), sideB: side('b', 0), direction: 'same' }];
  const card = {
    seams: [{ seam_key: 'later', review: true, status: 'confirmed' }],
    operations: [],
    mounts: [{ lineKey: 'a', x: 0, height: 1, angle: 0, back: false, depth: 0.3 }],
  };
  return {
    pieces,
    seams,
    sha256: 'example',
    projection: { pieces, sizeToken: 'small' },
    tableProjection: { pieces },
    sheetLayers: { card, lineByPiece: new Map(pieces.map((p) => [p.pieceId, p.pieceId])) },
  } as unknown as ShirtFixture;
}

afterEach(() => vi.unstubAllGlobals());

it('keeps the deferred seam editable without using it to position fabric', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const f = sample();
  const actual = placeSheetPanels(f);
  expect(actual.seams).toBe(f.seams);
  expect(actual.pieces).toEqual(placeSheetPanels({ ...f, seams: [] }).pieces);
  expect(actual.pieces[1]!.positionM[1]).toBe(0);
});

it('uses an explicit decision to re-enable the join before assigning the initial positions', () => {
  const f = sample();
  vi.stubGlobal('localStorage', { getItem: () => '[]' });
  const active = placeSheetPanels(f);
  expect(active.pieces[1]!.positionM[1]).toBeCloseTo(0.95);
  expect(active.pieces[1]!.positionM[0]).toBeCloseTo(0.1);
  expect(f.pieces[1]!.positionM).toEqual([0, 0, 0]);
});

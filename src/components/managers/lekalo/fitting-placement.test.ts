import { describe, expect, it } from 'vitest';
import {
  fittingPlacementRotationDegreesV1,
  setFittingPlacementAxisV1,
} from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-fitting-placement-v1';

const piece = {
  pieceId: 'front',
  sourceOriginM: [0, 0, 0],
  translationM: [0.1, 0.3, 0.02],
  rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
} as const;

describe('exact piece placement', () => {
  it('accepts millimetres in both position tools and keeps the original available for undo', () => {
    const next = setFittingPlacementAxisV1(piece, 'depth', 2, 128.125);
    expect(next.translationM).toEqual([0.1, 0.3, 0.128125]);
    expect(next.rotationRowMajor).toBe(piece.rotationRowMajor);
    expect(setFittingPlacementAxisV1(next, 'move', 0, -50).translationM).toEqual([
      -0.05, 0.3, 0.128125,
    ]);
    expect(piece.translationM[2]).toBe(0.02);
  });

  it('rotates on each axis without translating or creating redundant edits', () => {
    for (const axis of [0, 1, 2] as const) {
      const next = setFittingPlacementAxisV1(piece, 'rotate', axis, 15);
      expect(fittingPlacementRotationDegreesV1(next)[axis]).toBeCloseTo(15);
      expect(next.translationM).toBe(piece.translationM);
      expect(setFittingPlacementAxisV1(next, 'rotate', axis, 375)).toBe(next);
      expect(setFittingPlacementAxisV1(next, 'rotate', axis, NaN)).toBe(next);
    }
  });
});

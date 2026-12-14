import { expect, it } from 'vitest';
import { belowTools, checkedSeamBounds } from './seam-check-focus';

it('keeps the complete unselected layout below the toolbar as the available height changes', () => {
  const original = Object.freeze({ minX: -26, minY: -67, maxX: 45, maxY: 105 });
  for (const [height, covered] of [
    [540, 80],
    [320, 96],
    [205, 56],
  ] as const) {
    const fitted = belowTools(original, height, covered);
    const scale = height / (fitted.maxY - fitted.minY);
    expect((fitted.maxY - original.maxY) * scale).toBeCloseTo(covered);
    expect(fitted).toEqual({ ...original, maxY: fitted.maxY });
  }
  expect(belowTools(original, 0, 0)).toBe(original);
  expect(belowTools(original, 80, 90)).toBe(original);
  expect(belowTools(original, 220, 0)).toBe(original);
});

function piece(pieceId: string, x: number, y: number, rotationDegrees = 0) {
  return {
    identity: { pieceId, pieceLineKey: pieceId, key: pieceId },
    sourceBounds: { minX: -200, maxX: 200, minY: -200, maxY: 200 },
    sourceMaterialRings: [],
    offsetMm: { x, y },
    rotationDegrees,
  };
}

function span(id: string, x: number, y: number) {
  return {
    seam: { id },
    part: {
      samples: [
        { x, y: 0 },
        { x, y },
      ],
    },
  };
}

const pieces = [piece('left', 10, 30), piece('right', 90, 20, 90)];
const spans = new Map([
  ['left', [span('other', -150, 100), span('join', 10, 5), span('join', 0, 10)]],
  ['right', [span('join', 0, 20)]],
]);

it('fits just the selected paths, including a parallel edge and a rotated piece below the toolbar', () => {
  const box = checkedSeamBounds('join', spans, pieces, 480, 80)!;
  const scale = 480 / (box.maxY - box.minY);
  expect((box.maxY - 40) * scale - 80).toBeCloseTo((20 - box.minY) * scale);
  expect(box.minX).toBeLessThan(10);
  expect(box.maxX).toBeGreaterThan(90);
  expect(box.minX + box.maxX).toBeCloseTo(100);
  expect(box.maxX - box.minX).toBeLessThan(120);
  expect(box.maxY - box.minY).toBeLessThan(60);
  const uncovered = checkedSeamBounds('join', spans, pieces, 480, 0)!;
  expect(uncovered.maxY + uncovered.minY).toBeCloseTo(60);
});

it('falls back to the full pieces for missing layout, incomplete geometry or a closed viewport', () => {
  expect(checkedSeamBounds('join', spans, pieces.slice(1), 480, 80)).toBeUndefined();
  expect(checkedSeamBounds('missing', spans, pieces, 480, 80)).toBeUndefined();
  expect(checkedSeamBounds('join', spans, pieces, 0, 80)).toBeUndefined();
  expect(
    checkedSeamBounds('join', new Map([['left', [span('join', 1, NaN)]]]), pieces, 480, 80),
  ).toBeUndefined();
});

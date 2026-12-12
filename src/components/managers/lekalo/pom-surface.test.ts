import { describe, expect, it } from 'vitest';
import { bindPomPath, indexPomSurface, patternPointAtClothHit, readPomSurface } from './pom-surface';
import type { ShirtClothFrame } from './simulation';

const chart = Float32Array.of(0, 0, 100, 0, 0, 100, 0, 0, 100, 0, 0, 100);
const frame: ShirtClothFrame = {
  patternPositionsMm: chart,
  positionsM: Float32Array.of(0, 0, 0, .1, 0, 0, 0, .1, 0, 0, 0, .3, .1, 0, .3, 0, .1, .3),
  ranges: [
    { patternPieceId: 'Front', triangleOffset: 0, triangleCount: 1, color: 0 },
    { patternPieceId: 'Back', triangleOffset: 1, triangleCount: 1, color: 0 },
  ],
  frameNumber: 1,
  maximumSeamGapMm: 0,
  isCurrent: () => true,
  seamPairsForOperation: () => new Float32Array(),
};

describe('POM cloth chart', () => {
  const locate = indexPomSurface(chart, frame.ranges);

  it('resolves material coordinates per piece and follows changes in world positions', () => {
    const anchor = { pieceId: 'Back', at: { x: 25, y: 25 } };
    const station = locate(anchor)!;
    expect(station.triangleIndex).toBe(1);
    expect(patternPointAtClothHit(frame, station)).toEqual(anchor);
    const line = bindPomPath({ pieceId: 'Back', points: [{ x: 25, y: 25 }, { x: 50, y: 25 }] }, locate)!;
    expect(readPomSurface(frame, [line])?.mm).toBeCloseTo(25);
    const next = { ...frame, frameNumber: 2, positionsM: frame.positionsM.map((n) => 2 * n) };
    expect(readPomSurface(next, [line])?.mm).toBeCloseTo(50);
    expect(readPomSurface(next, [line], true)?.mm).toBeCloseTo(100);
  });

  it('never invents a path across missing fabric and retains zero-length point markers', () => {
    const a = { x: 15, y: 15 };
    expect(bindPomPath({ pieceId: 'Back', points: [a, { x: 70, y: 70 }] }, locate)).toBeUndefined();
    const pin = bindPomPath({ pieceId: 'Front', points: [a] }, locate)!;
    expect(readPomSurface(frame, [pin])?.paths[0]).toHaveLength(1);
    expect(readPomSurface(frame, [pin])?.mm).toBeUndefined();
  });

  it('measures a direct 3D span between separate fabric pieces', () => {
    const at = { x: 20, y: 20 };
    const stations = ['Front', 'Back'].map((pieceId) => locate({ pieceId, at })!);
    expect(readPomSurface(frame, [stations])?.mm).toBeCloseTo(300);
  });
});

import { expect, it } from 'vitest';
import { capturePomTorsoSection } from './pom-torso-section';
import type { ShirtClothFrame } from './simulation';

function wall(radius: number, x: number, n: number, faces = n) {
  const positions: number[] = [];
  const chart: number[] = [];
  const point = (index: number, height: number) => {
    const angle = 2 * Math.PI * index / n;
    positions.push(x + radius * Math.cos(angle), height, radius * Math.sin(angle));
    chart.push(index * 10, height * 1000);
  };
  for (let i = 0; i < faces; i++) {
    point(i, 0); point(i + 1, 0); point(i + 1, 1);
    point(i, 0); point(i + 1, 1); point(i, 1);
  }
  return { positions, chart };
}

const body = wall(0.1, 0, 16);
const model = {
  bodyPositionsM: Float32Array.from(body.positions),
  bodyTriangles: Uint32Array.from({ length: body.positions.length / 3 }, (_, index) => index),
};
const picked = { triangleIndex: 0, barycentric: [0.2, 0.3, 0.5] } as const;

it('captures a closed horizontal circumference across panels and skips the disconnected sleeve', () => {
  const torso = wall(0.2, 0, 32);
  const sleeve = wall(0.06, 0.38, 12);
  const frame = {
    positionsM: Float32Array.from([...torso.positions, ...sleeve.positions]),
    patternPositionsMm: Float32Array.from([...torso.chart, ...sleeve.chart]),
    frameNumber: 1,
    maximumSeamGapMm: 0,
    seamPairsForOperation: () => new Float32Array(),
    isCurrent: () => true,
    ranges: [
      { patternPieceId: 'Front', color: 0xffffff, triangleOffset: 0, triangleCount: 32 },
      { patternPieceId: 'Back', color: 0xffffff, triangleOffset: 32, triangleCount: 32 },
      { patternPieceId: 'Sleeve', color: 0xffffff, triangleOffset: 64, triangleCount: 24 },
    ],
  } as ShirtClothFrame;
  const result = capturePomTorsoSection(frame, picked, model, new Set(['Front', 'Back', 'Sleeve']), 'M');
  expect(result?.section.capturedMm).toBeCloseTo(2 * 32 * 200 * Math.sin(Math.PI / 32), -1);
  expect(result?.section.paths.map(({ pieceId }) => pieceId).sort()).toEqual(['Back', 'Front']);
  expect(result?.points[0]).toEqual(result?.points.at(-1));
});

it('does not close a broad gap by inventing missing fabric', () => {
  const torso = wall(0.2, 0, 32, 24);
  const frame = {
    positionsM: Float32Array.from(torso.positions),
    patternPositionsMm: Float32Array.from(torso.chart),
    frameNumber: 1,
    maximumSeamGapMm: 0,
    seamPairsForOperation: () => new Float32Array(),
    isCurrent: () => true,
    ranges: [{ patternPieceId: 'Torso', color: 0xffffff, triangleOffset: 0, triangleCount: 48 }],
  } as ShirtClothFrame;
  expect(capturePomTorsoSection(frame, picked, model, new Set(['Torso']), 'M')).toBeUndefined();
});

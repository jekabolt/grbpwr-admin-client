import type { MeasurementSurfaceAcceptedClothPointV1 as ClothHit } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import type { ShirtPoint } from './fixture';
import type { PomSpatialPoint } from './points-of-measure';
import type { ShirtClothFrame } from './simulation';
import { worldShirtSurfacePoint, type ShirtSurfacePoint } from './surface-measurements';

export type PomPatternPath = Readonly<{ pieceId: string; points: readonly ShirtPoint[] }>;
export type PomSurfaceReading = Readonly<{ paths: readonly ShirtSurfacePoint[][]; mm?: number }>;

const cellSize = 25;
const cell = (value: number) => Math.floor(value / cellSize);
const cellKey = (x: number, y: number) => `${x}/${y}`;
const pieceOf = (range: ShirtClothFrame['ranges'][number]) =>
  range.patternPieceId ?? range.sourcePiece?.pieceId;

export function patternPointAtClothHit(frame: ShirtClothFrame, hit: ClothHit): PomSpatialPoint | undefined {
  const chart = frame.patternPositionsMm;
  const offset = hit.triangleIndex * 6;
  if (!chart || offset < 0 || offset + 5 >= chart.length) return;
  const range = frame.ranges.find(({ triangleOffset, triangleCount }) =>
    hit.triangleIndex >= triangleOffset && hit.triangleIndex < triangleOffset + triangleCount);
  const pieceId = range && pieceOf(range);
  if (!pieceId) return;
  const [a, b, c] = hit.barycentric;
  return { pieceId, at: {
    x: a * chart[offset] + b * chart[offset + 2] + c * chart[offset + 4],
    y: a * chart[offset + 1] + b * chart[offset + 3] + c * chart[offset + 5],
  } };
}

export function indexPomSurface(chart: Float32Array, ranges: ShirtClothFrame['ranges']) {
  const pieces = new Map<string, Map<string, number[]>>();
  for (const range of ranges) {
    const pieceId = pieceOf(range);
    if (!pieceId) continue;
    const bins = pieces.get(pieceId) ?? new Map<string, number[]>();
    pieces.set(pieceId, bins);
    for (let i = range.triangleOffset; i < range.triangleOffset + range.triangleCount; i++) {
      const o = 6 * i;
      const xs = [chart[o], chart[o + 2], chart[o + 4]];
      const ys = [chart[o + 1], chart[o + 3], chart[o + 5]];
      for (let x = cell(Math.min(...xs)); x <= cell(Math.max(...xs)); x++) {
        for (let y = cell(Math.min(...ys)); y <= cell(Math.max(...ys)); y++) {
          const key = cellKey(x, y);
          const faces = bins.get(key);
          if (faces) faces.push(i);
          else bins.set(key, [i]);
        }
      }
    }
  }
  return ({ pieceId, at }: PomSpatialPoint): ClothHit | undefined => {
    const faces = pieces.get(pieceId)?.get(cellKey(cell(at.x), cell(at.y)));
    for (const triangleIndex of faces ?? []) {
      const o = 6 * triangleIndex;
      const x = chart[o], y = chart[o + 1];
      const bx = chart[o + 2] - x, by = chart[o + 3] - y;
      const cx = chart[o + 4] - x, cy = chart[o + 5] - y;
      const det = bx * cy - by * cx;
      if (Math.abs(det) < 1e-8) continue;
      const dx = at.x - x, dy = at.y - y;
      const b = (dx * cy - dy * cx) / det;
      const c = (bx * dy - by * dx) / det;
      const a = 1 - b - c;
      if (Math.min(a, b, c) >= -1e-5) return { triangleIndex, barycentric: [a, b, c] };
    }
  };
}

export function bindPomPath(path: PomPatternPath, locate: ReturnType<typeof indexPomSurface>) {
  const hits: ClothHit[] = [];
  const { pieceId, points } = path;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const n = Math.max(1, Math.min(256, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 5)));
    for (let j = i === 1 ? 0 : 1; j <= n; j++) {
      const at = { x: a.x + (b.x - a.x) * j / n, y: a.y + (b.y - a.y) * j / n };
      const hit = locate({ pieceId, at });
      if (!hit) return;
      hits.push(hit);
    }
  }
  if (points.length === 1) {
    const hit = locate({ pieceId, at: points[0] });
    return hit ? [hit] : undefined;
  }
  return hits.length >= 2 ? hits : undefined;
}

export function readPomSurface(
  frame: ShirtClothFrame,
  bindings: readonly (readonly ClothHit[])[],
  fullRound?: true,
  closed?: boolean,
): PomSurfaceReading | undefined {
  let mm = 0;
  const paths: ShirtSurfacePoint[][] = [];
  for (const binding of bindings) {
    const points: ShirtSurfacePoint[] = [];
    for (const hit of binding) {
      const point = worldShirtSurfacePoint(frame, hit);
      if (!point) return;
      const prior = points.at(-1);
      if (prior) mm += 1000 * Math.hypot(point[0] - prior[0], point[1] - prior[1], point[2] - prior[2]);
      points.push(point);
    }
    paths.push(points);
  }
  if (closed && paths.length) {
    const bridges: ShirtSurfacePoint[][] = [];
    for (const [index, path] of paths.entries()) {
      const first = path.at(-1), last = paths[(index + 1) % paths.length][0];
      if (!first || !last) return;
      const gap = Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]);
      if (gap > 0.035) return;
      if (gap > 1e-7) bridges.push([first, last]);
      mm += gap * 1000;
    }
    paths.push(...bridges);
  }
  return paths.length ? { paths, mm: mm > 1e-6 ? mm * (fullRound && !closed ? 2 : 1) : undefined } : undefined;
}

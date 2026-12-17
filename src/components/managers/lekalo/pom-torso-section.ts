import { measureMeshPlaneSectionPerimetersV1 } from 'lib/cloth/body/mesh-plane-section-perimeter-v1';
import type { MeasurementSurfaceAcceptedClothPointV1 as ClothHit } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import type { ShirtPoint } from './fixture';
import type { PomTorsoSection } from './points-of-measure';
import type { ShirtClothFrame } from './simulation';
import { worldShirtSurfacePoint, type ShirtSurfacePoint } from './surface-measurements';

const stations = 360;
const maximumJoinM = 0.025;
const minimumRadiusM = 0.025;

type SlicePoint = { x: number; z: number; pattern: ShirtPoint };
type SliceEdge = { pieceId: string; first: SlicePoint; last: SlicePoint };
type Station = { pieceId: string; point: SlicePoint; distance: number };
type BodyMesh = { bodyPositionsM: Float32Array; bodyTriangles: Uint32Array };

function sliceEdges(frame: ShirtClothFrame, height: number, pieces: ReadonlySet<string>) {
  const edges: SliceEdge[] = [];
  const chart = frame.patternPositionsMm;
  if (!chart) return edges;
  const mesh = frame.positionsM;
  for (const range of frame.ranges) {
    const pieceId = range.patternPieceId ?? range.sourcePiece?.pieceId;
    if (!pieceId || !pieces.has(pieceId) || range.visible === false) continue;
    const end = range.triangleOffset + range.triangleCount;
    for (let triangle = range.triangleOffset; triangle < end; triangle++) {
      const corners: SlicePoint[] = [];
      const offset = triangle * 9;
      const uv = triangle * 6;
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3;
        const i = offset + a * 3, j = offset + b * 3;
        const first = mesh[i + 1], last = mesh[j + 1];
        if ((first <= height) === (last <= height)) continue;
        const t = (height - first) / (last - first);
        const u = uv + a * 2, v = uv + b * 2;
        corners.push({
          x: mesh[i] + (mesh[j] - mesh[i]) * t,
          z: mesh[i + 2] + (mesh[j + 2] - mesh[i + 2]) * t,
          pattern: { x: chart[u] + (chart[v] - chart[u]) * t, y: chart[u + 1] + (chart[v + 1] - chart[u + 1]) * t },
        });
      }
      if (corners.length === 2) edges.push({ pieceId, first: corners[0], last: corners[1] });
    }
  }
  return edges;
}

function firstClothOnRay(edges: readonly SliceEdge[], x: number, z: number, dx: number, dz: number) {
  let nearest: Station | undefined;
  for (const { pieceId, first, last } of edges) {
    const sx = last.x - first.x, sz = last.z - first.z;
    const determinant = dx * sz - dz * sx;
    if (Math.abs(determinant) < 1e-10) continue;
    const ax = first.x - x, az = first.z - z;
    const distance = (ax * sz - az * sx) / determinant;
    const t = (ax * dz - az * dx) / determinant;
    if (distance < minimumRadiusM || t < -1e-7 || t > 1 + 1e-7 || (nearest && distance >= nearest.distance))
      continue;
    nearest = { pieceId, distance, point: {
      x: x + distance * dx,
      z: z + distance * dz,
      pattern: { x: first.pattern.x + (last.pattern.x - first.pattern.x) * t,
        y: first.pattern.y + (last.pattern.y - first.pattern.y) * t },
    } };
  }
  return nearest;
}

export function capturePomTorsoSection(
  frame: ShirtClothFrame,
  hit: ClothHit,
  body: BodyMesh,
  pieces: ReadonlySet<string>,
  size: string,
): { section: PomTorsoSection; points: ShirtSurfacePoint[] } | undefined {
  const chosen = worldShirtSurfacePoint(frame, hit);
  if (!chosen || !frame.patternPositionsMm) return;
  const height = chosen[1] + 1e-7;
  const bodySection = measureMeshPlaneSectionPerimetersV1({
    positionsM: body.bodyPositionsM, triangleIndices: body.bodyTriangles,
    planeOriginM: [0, height, 0], planeNormal: [0, 1, 0],
    selection: { kind: 'nearest-seed', seedM: [0, height, 0] },
  });
  const torso = bodySection.ok && bodySection.selectedLoop;
  if (!torso) return;
  const [x, , z] = torso.centroidM;
  const angle = Math.atan2(chosen[2] - z, chosen[0] - x);
  const edges = sliceEdges(frame, height, pieces);
  const readings = Array.from({ length: stations }, (_, i) => {
    const at = angle + i * Math.PI * 2 / stations;
    return firstClothOnRay(edges, x, z, Math.cos(at), Math.sin(at));
  });
  const start = readings[0]?.point;
  if (!start || Math.hypot(start.x - chosen[0], start.z - chosen[2]) > 0.045) return;
  const ring = readings.filter((sample): sample is Station => sample !== undefined);
  if (ring.length < stations * 0.94) return;
  let lengthM = 0;
  const paths: PomTorsoSection['paths'] = [];
  for (const [i, { pieceId, point }] of ring.entries()) {
    const other = ring[(i + 1) % ring.length].point;
    const join = Math.hypot(other.x - point.x, other.z - point.z);
    if (join > maximumJoinM) return;
    lengthM += join;
    const before = paths.at(-1);
    if (before?.pieceId === pieceId) before.points.push(point.pattern);
    else paths.push({ pieceId, points: [point.pattern] });
  }
  if (lengthM < 0.18 || paths.length > 64) return;
  if (paths.length > 1 && paths[0].pieceId === paths.at(-1)?.pieceId)
    paths[0].points.unshift(...paths.pop()!.points);
  const points = ring.map(({ point }): ShirtSurfacePoint => [point.x, height, point.z]);
  return { section: { size, capturedMm: lengthM * 1000, paths }, points: [...points, points[0]] };
}

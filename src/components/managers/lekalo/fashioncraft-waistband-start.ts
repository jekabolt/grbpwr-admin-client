import { measureMeshPlaneSectionPerimetersV1 } from 'lib/cloth/body/mesh-plane-section-perimeter-v1';
import { pathOf, pointAt, project } from 'lib/grade-map/geom';
import { offsetContour } from 'lib/pattern-import/semantics/offset';
import { convexHull } from 'lib/pattern-import/write/geom';

type Point3 = readonly [number, number, number];

export function startClosedWaistband({
  bodyPositionsM, bodyTriangles, waistPointsM, chartMm, worldM, vertexStart, vertexCount,
  startX, startY, widthMm, lengthMm,
}: {
  bodyPositionsM: Float32Array;
  bodyTriangles: Uint32Array;
  waistPointsM: readonly Point3[];
  chartMm: Float64Array;
  worldM: Float32Array;
  vertexStart: number;
  vertexCount: number;
  startX: number;
  startY: number;
  widthMm: number;
  lengthMm: number;
}) {
  if (waistPointsM.length < 3) return false;
  const [x, y, z] = [0, 1, 2].map((axis) =>
    waistPointsM.reduce((sum, point) => sum + point[axis]!, 0) / waistPointsM.length,
  ) as [number, number, number];

  const section = (height: number) => {
    const result = measureMeshPlaneSectionPerimetersV1({
      positionsM: bodyPositionsM, triangleIndices: bodyTriangles,
      planeOriginM: [x, height, z], planeNormal: [0, 1, 0],
    });
    if (!result.ok) return;
    return [...result.loops].sort((a, b) => b.perimeterM - a.perimeterM)[0];
  };
  const top = y + widthMm * 0.001 + 0.008;
  const bottomLoop = section(y);
  const topLoop = section(top);
  if (!bottomLoop || !topLoop) return false;
  const [cx, , cz] = bottomLoop.centroidM;
  // Respect a flat table arrangement. Only prewrap when the sewn waist has been placed around the form.
  if (Math.hypot(x - cx, z - cz) > 0.13) return false;
  const spaced = convexHull([...bottomLoop.pointsM, ...topLoop.pointsM].map(([u, , w]) =>
    ({ x: u * 1000, y: w * 1000 }),
  ));
  const offset = offsetContour(spaced, 14);
  const path = offset.report.ok && pathOf(offset.pts, true);
  if (!path) return false;
  const projected = waistPointsM.map(([u, , w]) => project(path, { x: u * 1000, y: w * 1000 }).s);
  const anchor = projected[0]!;
  let walk = 0;
  let coverage = 0;
  for (let i = 1; i < projected.length; i++) {
    const step = projected[i]! - projected[i - 1]!;
    const signed = step - Math.round(step / path.total) * path.total;
    walk += signed;
    coverage += Math.abs(signed);
  }
  if (Math.abs(walk) < path.total * 0.58 || Math.abs(walk) < coverage * 0.65) return false;

  // Leave the two splice allowances apart before the join, with the printed chart unchanged.
  const gap = Math.min(42, path.total * 0.07);
  const run = path.total - gap;
  const direction = Math.sign(walk);
  for (let i = vertexStart; i < vertexStart + vertexCount; i++) {
    const u = (chartMm[i * 2]! - startX) / lengthMm;
    const v = chartMm[i * 2 + 1]! - startY;
    const p = pointAt(path, anchor + direction * (gap / 2 + run * u));
    worldM[i * 4] = p.x * 0.001;
    worldM[i * 4 + 1] = y + 0.008 + v * 0.001;
    worldM[i * 4 + 2] = p.y * 0.001;
  }
  return true;
}

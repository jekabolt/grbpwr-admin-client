import type { ShirtPlacement } from './simulation';
import type { FashionCraftFinishedScene } from './fashioncraft-finished-back';

type Point = FashionCraftFinishedScene['vertices'][number]['world'];

const average = (points: readonly Point[], axis: 0 | 1 | 2) =>
  points.reduce((sum, point) => sum + point[axis], 0) / points.length;

/** Balance the default M back between its actual opposing side-seam runs before sewing. */
export function balanceFashionCraftBackStart(
  scene: FashionCraftFinishedScene,
  backId: string,
): FashionCraftFinishedScene {
  const back = scene.panels.find(({ id }) => id === backId);
  const firstSide = scene.seams.find(({ operation }) => operation === 10);
  const secondSide = scene.seams.find(({ operation }) => operation === 20);
  if (!back || !firstSide || !secondSide) return scene;
  const owns = (vertex: number) =>
    vertex >= back.vertexStart && vertex < back.vertexStart + back.vertexCount;
  const backEdge = (pairs: typeof firstSide.pairs) =>
    pairs.flatMap(([a, b]) => {
      if (owns(a) === owns(b)) return [];
      return [scene.vertices[owns(a) ? a : b]!.world];
    });
  const first = backEdge(firstSide.pairs);
  const second = backEdge(secondSide.pairs);
  if (first.length < 2 || second.length < 2) return scene;

  const spanX = average(second, 0) - average(first, 0);
  const skewZ = average(second, 2) - average(first, 2);
  if (Math.abs(spanX) < 0.1) return scene;
  const yaw = Math.atan2(skewZ * Math.sign(spanX), Math.abs(spanX));
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const sides = [...second].reverse().concat(first);
  const centerX = average(sides, 0);
  const centerZ = average(sides, 2);
  const torso = scene.body.vertices.filter(
    ([px, py]) => py > 1.13 && py < 1.26 && Math.abs(px) < 0.16,
  );
  if (torso.length < 2) return scene;
  const xs = torso.map(([px]) => px);
  const bodyX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const rearClearanceM = 0.012;
  return {
    ...scene,
    vertices: scene.vertices.map((vertex, index) => {
      if (!owns(index)) return vertex;
      const [x, y, z] = vertex.world;
      const u = x - centerX;
      const w = z - centerZ;
      const world: Point = [
        bodyX + cos * u + sin * w,
        y,
        centerZ - sin * u + cos * w - rearClearanceM,
      ];
      return { ...vertex, world };
    }),
  };
}

/** Keep the two yoke layers planar until the shoulder joins take over. */
export function stageFlatAuthoredYoke(
  scene: FashionCraftFinishedScene,
  yoke: { yoke: string; facing: string },
  placements: readonly ShirtPlacement[],
): FashionCraftFinishedScene {
  const vertices = [...scene.vertices];
  for (const id of [yoke.yoke, yoke.facing]) {
    const panel = scene.panels.find((part) => part.id === id);
    const placement = placements.find((part) => part.pieceId === id);
    if (!panel || !placement) return scene;
    const { sourceOriginM: origin, rotationRowMajor: r, translationM: t } = placement;
    const raisedByM = 0.06;
    const rearClearanceM = 0.02;
    for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; i++) {
      const vertex = vertices[i]!;
      const u = vertex.flat[0] - origin[0];
      const v = vertex.flat[1] - origin[1];
      const w = -origin[2];
      vertices[i] = {
        ...vertex,
        world: [
          t[0] + r[0] * u + r[1] * v + r[2] * w,
          t[1] + raisedByM + r[3] * u + r[4] * v + r[5] * w,
          t[2] - rearClearanceM + r[6] * u + r[7] * v + r[8] * w,
        ],
      };
    }
  }
  return { ...scene, vertices };
}

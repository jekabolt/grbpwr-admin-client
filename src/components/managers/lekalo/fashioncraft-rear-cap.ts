import { Vector3 } from 'three';
import type { FashionCraftFinishedScene } from './fashioncraft-finished-back';

type Pair = readonly [number, number];
type Panel = FashionCraftFinishedScene['panels'][number];

const rearArmholeOperations = new Set([110, 120, 140, 150]);
const owns = (panel: Panel, vertex: number) =>
  vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;
const edgeKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;

/** Form the raw edges on both sides of the actual rear armhole sewing lines. */
export function prepareFashionCraftRearArmholeAllowances(
  scene: FashionCraftFinishedScene,
  sleeveIds: readonly string[],
): FashionCraftFinishedScene {
  const incident = new Map<string, number[]>();
  for (const [a, b, c] of scene.triangles) {
    for (const [u, v, tip] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ] as const) {
      const key = edgeKey(u, v);
      if (!incident.has(key)) incident.set(key, []);
      incident.get(key)!.push(tip);
    }
  }
  const raw = new Set<number>();
  for (const [edge, faces] of incident) {
    if (faces.length === 1) edge.split(':').forEach((index) => raw.add(Number(index)));
  }
  const needles = new Set(scene.seams.flatMap(({ pairs }) => pairs.flat()));
  const world = (i: number) => new Vector3(...scene.vertices[i]!.world);
  const flat = (i: number) => scene.vertices[i]!.flat;
  const centers = new Map<string, Vector3>();
  for (const panel of scene.panels.filter(({ id }) => sleeveIds.includes(id))) {
    const center = new Vector3();
    for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; ++i) {
      center.add(world(i));
    }
    centers.set(panel.id, center.divideScalar(panel.vertexCount));
  }
  const goals = new Map<number, Vector3[]>();
  const creases = new Map<string, Pair>();
  for (const { operation, pairs } of scene.seams) {
    if (!rearArmholeOperations.has(operation) || pairs.length < 2) continue;
    for (const side of [0, 1] as const) {
      const [xStart, yStart] = flat(pairs[0]![side]);
      const [xEnd, yEnd] = flat(pairs.at(-1)![side]);
      const panel = scene.panels.find((part) => owns(part, pairs[0]![side]));
      if (!panel || pairs.some((pair) => !owns(panel, pair[side]))) continue;
      for (let k = 1; k < pairs.length; k++) {
        const a = pairs[k - 1]![side],
          b = pairs[k]![side];
        const key = edgeKey(a, b);
        const faces = incident.get(key);
        if (faces?.length !== 2) continue;
        const tips = faces.filter((index) => raw.has(index) && !needles.has(index));
        if (tips.length !== 1) continue;
        const [tip] = tips as [number];
        const shell = faces.find((index) => index !== tip)!;
        const [x, y] = flat(tip);
        const [ax, ay] = flat(a),
          [bx, by] = flat(b);
        const dx = bx - ax,
          dy = by - ay;
        const length = Math.hypot(dx, dy);
        if (length <= 1e-10) continue;
        const width = Math.abs(dx * (y - ay) - dy * (x - ax)) / length;
        if (width < 0.001 || width > 0.021) continue;
        const cornerDistance = Math.min(
          Math.hypot(x - xStart, y - yStart),
          Math.hypot(x - xEnd, y - yEnd),
        );
        const taper = Math.max(0, Math.min(1, (cornerDistance - 0.011) / 0.019));
        const angle = ((120 * Math.PI) / 180) * taper * taper * (3 - 2 * taper);
        if (angle <= 0.05) continue;

        const origin = world(a);
        const axis = world(b).sub(origin);
        const station = ((x - ax) * dx + (y - ay) * dy) / (length * length);
        const at = origin.addScaledVector(axis, station);
        const along = axis.normalize();
        const across = world(shell).sub(at);
        across.addScaledVector(along, -across.dot(along)).normalize();
        const inward = new Vector3().crossVectors(along, across);
        const center = centers.get(panel.id);
        const reference = center?.clone().sub(at) ?? new Vector3(-0.3 * at.x, 0, 1);
        if (inward.dot(reference) < 0) inward.negate();
        const goal = at
          .addScaledVector(across, -width * Math.cos(angle))
          .addScaledVector(inward, width * Math.sin(angle));
        if (!goals.has(tip)) goals.set(tip, []);
        goals.get(tip)!.push(goal);
        creases.set(key, [Math.min(a, b), Math.max(a, b)]);
      }
    }
  }
  if (!creases.size) return scene;
  const vertices = [...scene.vertices];
  for (const [tip, positions] of goals) {
    const at = positions
      .reduce((sum, point) => sum.add(point), new Vector3())
      .divideScalar(positions.length);
    vertices[tip] = { ...vertices[tip]!, world: [at.x, at.y, at.z] };
  }
  const existing = scene.options?.hemCreases ?? [];
  const known = new Set(existing.map(([a, b]) => edgeKey(a, b)));
  return {
    ...scene,
    vertices,
    options: {
      ...scene.options,
      hemCreases: [
        ...existing,
        ...[...creases.values()]
          .sort(([a, b], [c, d]) => a - c || b - d)
          .filter(([a, b]) => !known.has(edgeKey(a, b))),
      ],
    },
  };
}

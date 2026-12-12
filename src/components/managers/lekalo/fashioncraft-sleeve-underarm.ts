import { Vector3 } from 'three';
import type { FashionCraftFinishedScene } from './fashioncraft-finished-back';

type Pair = readonly [number, number];
type Panel = FashionCraftFinishedScene['panels'][number];

const edgeKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
const owns = (panel: Panel, vertex: number) =>
  vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;
const underarmTurn = (130 * Math.PI) / 180;

function planUnderarmTurn(
  scene: FashionCraftFinishedScene,
  panel: Panel,
  pairs: readonly Pair[],
) {
  const incident = new Map<string, number[]>();
  for (const [a, b, c] of scene.triangles) {
    if (!owns(panel, a)) continue;
    for (const [u, v, tip] of [[a, b, c], [b, c, a], [c, a, b]] as const) {
      const key = edgeKey(u, v);
      const tips = incident.get(key) ?? [];
      tips.push(tip);
      incident.set(key, tips);
    }
  }
  const outline = new Set<number>();
  for (const [key, tips] of incident) {
    if (tips.length === 1) key.split(':').forEach((index) => outline.add(Number(index)));
  }
  const world = (i: number) => new Vector3(...scene.vertices[i]!.world);
  const flat = (i: number) => scene.vertices[i]!.flat;
  const center = new Vector3();
  for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; ++i) {
    center.add(world(i));
  }
  center.divideScalar(panel.vertexCount);

  const folds = new Map<number, Vector3[]>();
  const creases: Pair[] = [];
  for (const side of [0, 1] as const) {
    const [footX, footY] = flat(pairs[0]![side]);
    const [capX, capY] = flat(pairs.at(-1)![side]);
    for (let i = 1; i < pairs.length; ++i) {
      const a = pairs[i - 1]![side];
      const b = pairs[i]![side];
      const opposite = incident.get(edgeKey(a, b));
      if (!opposite || opposite.length !== 2) return;
      const [c, d] = opposite as [number, number];
      if (outline.has(c) === outline.has(d)) return;
      const [tip, shell] = outline.has(c) ? [c, d] : [d, c];
      const [x, y] = flat(tip);
      const [ax, ay] = flat(a);
      const [bx, by] = flat(b);
      const dx = bx - ax;
      const dy = by - ay;
      const width = Math.abs(dx * (y - ay) - dy * (x - ax)) / Math.hypot(dx, dy);
      if (!(width > 0) || !Number.isFinite(width)) return;

      const origin = world(a);
      const edge = world(b).sub(origin);
      const station = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
      const at = origin.addScaledVector(edge, station);
      const tangent = edge.normalize();
      const across = world(shell).sub(at);
      across.addScaledVector(tangent, -across.dot(tangent)).normalize();
      const inward = new Vector3().crossVectors(tangent, across);
      if (inward.dot(center.clone().sub(at)) < 0) inward.negate();

      // Feather the inward turn where the sleeve bottom and cap meet the seam allowance.
      const endDistance = Math.min(Math.hypot(x - footX, y - footY), Math.hypot(x - capX, y - capY));
      const ramp = Math.max(0, Math.min(1, (endDistance - 0.01) / 0.02));
      if (!ramp) continue;
      const angle = underarmTurn * ramp * ramp * (3 - 2 * ramp);
      const folded = at.addScaledVector(across, -width * Math.cos(angle))
        .addScaledVector(inward, width * Math.sin(angle));
      const goals = folds.get(tip) ?? [];
      goals.push(folded);
      folds.set(tip, goals);
      creases.push([a, b]);
    }
  }
  return { folds, creases };
}

function hasMarkedCuff(
  scene: FashionCraftFinishedScene,
  panel: Panel,
  [a, b]: Pair,
) {
  const [ax, ay] = scene.vertices[a]!.flat;
  const [bx, by] = scene.vertices[b]!.flat;
  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (length < 0.08 || length > 0.9) return false;
  const onCuff = (index: number) => {
    if (!owns(panel, index)) return false;
    const [x, y] = scene.vertices[index]!.flat;
    return Math.abs(dx * (y - ay) - dy * (x - ax)) / length < 0.0015;
  };
  return [a, b].every((index) =>
    scene.options?.hemCreases?.some((edge) => edge.includes(index) && edge.every(onCuff)),
  );
}

/** Turn the attached allowances inside the prewrapped M sleeve using the actual sewing edges. */
export function prepareFashionCraftSleeveUnderarm(
  scene: FashionCraftFinishedScene,
  sleeveIds: readonly string[],
): FashionCraftFinishedScene {
  const vertices = [...scene.vertices];
  const creases: Pair[] = [];
  const pressedCuffs = new Set<number>();
  for (const id of sleeveIds) {
    const panel = scene.panels.find((piece) => piece.id === id);
    if (!panel) continue;
    const selfSeams = scene.seams.filter(({ pairs }) =>
      pairs.length >= 2 && pairs.every(([a, b]) => owns(panel, a) && owns(panel, b)),
    );
    if (selfSeams.length !== 1) continue;
    const seam = selfSeams[0]!;
    const turn = planUnderarmTurn(scene, panel, seam.pairs);
    if (!turn) continue;
    if (hasMarkedCuff(scene, panel, seam.pairs[0]!)) pressedCuffs.add(seam.operation);
    for (const [tip, goals] of turn.folds) {
      const at = goals.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(goals.length);
      vertices[tip] = { ...vertices[tip]!, world: [at.x, at.y, at.z] };
    }
    creases.push(...turn.creases);
  }
  if (!creases.length) return scene;
  const append = (existing: readonly Pair[] = []) => {
    const seen = new Set(existing.map(([a, b]) => edgeKey(a, b)));
    return [...existing, ...creases.filter(([a, b]) => !seen.has(edgeKey(a, b)))];
  };
  return {
    ...scene,
    vertices,
    options: {
      ...scene.options,
      hemCreases: append(scene.options?.hemCreases),
      pressedAllowanceCreases: append(scene.options?.pressedAllowanceCreases),
      ...(sleeveIds.length === 2 &&
        pressedCuffs.size === 2 && {
          cuffCreasePress: { operations: [...pressedCuffs], weightScale: 2.5, angleDegrees: 110 },
        }),
    },
  };
}

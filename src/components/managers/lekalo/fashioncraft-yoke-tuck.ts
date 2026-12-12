import { Vector3 } from 'three';
import type { AuthoredYokeRoles } from './fashioncraft-authored-yoke';
import type { FashionCraftFinishedScene } from './fashioncraft-finished-back';

type Panel = FashionCraftFinishedScene['panels'][number];

const owns = (panel: Panel, vertex: number) =>
  vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;

const edgeKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;

export function prepareFashionCraftYokeTuck(
  scene: FashionCraftFinishedScene,
  roles: AuthoredYokeRoles,
  joinId: string,
  backSide: 0 | 1,
): FashionCraftFinishedScene {
  const outer = scene.panels.find(({ id }) => id === roles.yoke);
  const lining = scene.panels.find(({ id }) => id === roles.facing);
  const back = scene.panels.find(({ id }) => id === roles.back);
  const join = scene.seams.find(({ id }) => id === joinId);
  const creases = scene.options?.pressedAllowanceCreases;
  if (!outer || !lining || !back || !join || !creases) return scene;

  const lastFacingOperation = Math.max(
    ...scene.seams
      .filter(({ pairs }) =>
        pairs.every(
          ([a, b]) => (owns(outer, a) && owns(lining, b)) || (owns(lining, a) && owns(outer, b)),
        ),
      )
      .map(({ operation }) => operation),
  );
  const isFacingTack = ({ a, b }: FashionCraftFinishedScene['layerTacks'][number]) =>
    (a.vertices.every((i) => owns(outer, i)) && b.vertices.every((i) => owns(lining, i))) ||
    (a.vertices.every((i) => owns(lining, i)) && b.vertices.every((i) => owns(outer, i)));
  if (!Number.isFinite(lastFacingOperation) || scene.layerTacks.filter(isFacingTack).length !== 18)
    return scene;

  const backNodes = new Set(join.pairs.map((pair) => pair[backSide]));
  const incident = new Map<string, number[]>();
  for (const [a, b, c] of scene.triangles) {
    if (!owns(back, a)) continue;
    for (const [u, v, other] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ] as const) {
      const key = edgeKey(u, v);
      if (!incident.has(key)) incident.set(key, []);
      incident.get(key)!.push(other);
    }
  }

  const world = (i: number) => new Vector3(...scene.vertices[i]!.world);
  const flat = (i: number) => scene.vertices[i]!.flat;
  const goals = new Map<number, Vector3[]>();
  const shallowTurn = (33 * Math.PI) / 180;
  for (const [first, second] of creases) {
    if (!backNodes.has(first) || !backNodes.has(second)) continue;
    const [a, b] = flat(first)[0] <= flat(second)[0] ? [first, second] : [second, first];
    const faces = incident.get(edgeKey(a, b));
    if (faces?.length !== 2) return scene;

    const ax = flat(a)[0],
      ay = flat(a)[1];
    const dx = flat(b)[0] - ax,
      dy = flat(b)[1] - ay;
    const signedSide = (i: number) => dx * (flat(i)[1] - ay) - dy * (flat(i)[0] - ax);
    const [c, tip] = signedSide(faces[0]!) < 0 ? [faces[0]!, faces[1]!] : [faces[1]!, faces[0]!];
    if (signedSide(c) >= 0 || signedSide(tip) <= 0) return scene;
    const width = signedSide(tip) / Math.hypot(dx, dy);
    const t = Math.max(
      0,
      Math.min(1, ((flat(tip)[0] - ax) * dx + (flat(tip)[1] - ay) * dy) / (dx * dx + dy * dy)),
    );
    const start = world(a);
    const along = world(b).sub(start);
    const axis = along.clone().normalize();
    const foot = start.addScaledVector(along, t);
    const towardBack = world(c).sub(foot);
    towardBack.addScaledVector(axis, -towardBack.dot(axis)).normalize();
    const inward = new Vector3().crossVectors(axis, towardBack);
    // Orient the turn toward the chest center on the selected reference mannequin.
    if (inward.dot(new Vector3(-foot.x, 0, 0.027 - foot.z)) < 0) inward.negate();
    const goal = foot
      .addScaledVector(towardBack, -width * Math.cos(shallowTurn))
      .addScaledVector(inward, width * Math.sin(shallowTurn));
    if (!goals.has(tip)) goals.set(tip, []);
    goals.get(tip)!.push(goal);
  }
  if (goals.size !== 34) return scene;

  return {
    ...scene,
    vertices: scene.vertices.map((vertex, i) => {
      const targets = goals.get(i);
      if (!targets) return vertex;
      const sum = targets.reduce((total, target) => total.add(target), new Vector3());
      return {
        ...vertex,
        world: [sum.x / targets.length, sum.y / targets.length, sum.z / targets.length] as const,
      };
    }),
    layerTacks: scene.layerTacks.map((tack) =>
      isFacingTack(tack) ? { ...tack, afterOperation: lastFacingOperation } : tack,
    ),
  };
}

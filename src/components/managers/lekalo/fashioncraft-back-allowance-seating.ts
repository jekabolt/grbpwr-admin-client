import type { AuthoredYokeRoles } from './fashioncraft-authored-yoke';
import type { FashionCraftAllowanceSeating, FashionCraftInput } from './fashioncraft-input';

type Pair = readonly [number, number];
type Panel = FashionCraftInput['panels'][number];
type Joints = Readonly<{ joinId: string; facingId: string }>;

const edgeKey = (a: number, b: number): string => (a < b ? `${a}:${b}` : `${b}:${a}`);
const owns = (part: Panel, vertex: number): boolean =>
  vertex >= part.vertexStart && vertex < part.vertexStart + part.vertexCount;

export function deriveDraftMBackAllowanceSeating(
  scene: FashionCraftInput,
  roles: AuthoredYokeRoles,
  joints: Joints,
): FashionCraftAllowanceSeating | undefined {
  const yoke = scene.panels.find((part) => part.id === roles.yoke);
  const back = scene.panels.find((part) => part.id === roles.back);
  const facing = scene.panels.find((part) => part.id === roles.facing);
  const join = scene.seams.find((stitch) => stitch.id === joints.joinId);
  const facingJoin = scene.seams.find((stitch) => stitch.id === joints.facingId);
  if (
    !yoke ||
    !back ||
    !facing ||
    !join ||
    join.operation !== 50 ||
    !facingJoin ||
    yoke.vertexCount !== facing.vertexCount
  )
    return;

  const route = join.pairs.map(([a, b]): Pair => (owns(yoke, a) ? [a, b] : [b, a]));
  const facingPairs = facingJoin.pairs.map(([a, b]): Pair => (owns(yoke, a) ? [a, b] : [b, a]));
  if (
    route.some(([a, b]) => !owns(yoke, a) || !owns(back, b)) ||
    facingPairs.some(([a, b]) => !owns(yoke, a) || !owns(facing, b))
  )
    return;
  const opposed = new Map<number, number>(facingPairs);
  const pressed = new Set(scene.options?.pressedAllowanceCreases?.map(([a, b]) => edgeKey(a, b)));
  const incident = new Map<string, number[]>();
  for (const [a, b, c] of scene.triangles) {
    for (const [from, to, other] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ] as const) {
      const key = edgeKey(from, to);
      const old = incident.get(key) ?? [];
      old.push(other);
      incident.set(key, old);
    }
  }
  const boundary = new Set<number>();
  for (const [edge, faces] of incident) {
    if (faces.length === 1) {
      for (const vertex of edge.split(':')) boundary.add(Number(vertex));
    }
  }
  const shellFor = (edge: Pair) => {
    const faces = incident.get(edgeKey(...edge)) ?? [];
    if (faces.length !== 2) return;
    if (boundary.has(faces[0]!) === boundary.has(faces[1]!)) return;
    const [a, b] = [faces[0]!, faces[1]!];
    return boundary.has(a) ? { shell: b, raw: a } : { shell: a, raw: b };
  };

  let arcM = 0;
  const stations: FashionCraftAllowanceSeating['stations'][number][] = [];
  for (let i = 1; i < route.length; i++) {
    const [bp0, bp10] = route[i - 1]!;
    const [bp1, bp11] = route[i]!;
    const [x0, y0] = scene.vertices[bp10]!.flat;
    const [x1, y1] = scene.vertices[bp11]!.flat;
    const width = Math.hypot(x1 - x0, y1 - y0);
    const middle = arcM + width / 2;
    arcM += width;
    // The affected six marked hinges occupied arc 34.89–104.66 mm on this saved sewing line.
    if (middle < 0.028 || middle > 0.112) continue;
    const edge: Pair = [bp10, bp11];
    const yokeEdge: Pair = [bp0, bp1];
    const facing0 = opposed.get(bp0);
    const facing1 = opposed.get(bp1);
    if (facing0 === undefined || facing1 === undefined || !pressed.has(edgeKey(...edge))) return;
    const facingEdge: Pair = [facing0, facing1];
    const backFold = shellFor(edge);
    const yokeFold = shellFor(yokeEdge);
    const facingFold = shellFor(facingEdge);
    if (!backFold || !yokeFold || !facingFold) return;
    stations.push({
      edge,
      shell: backFold.shell,
      tip: backFold.raw,
      yokeEdge,
      yokeShell: yokeFold.shell,
      facingEdge,
      facingShell: facingFold.shell,
    });
  }
  if (stations.length !== 6) return;
  return {
    operation: join.operation,
    startFrame: 0,
    endFrame: 33,
    angleDegrees: 133,
    stiffness: 75,
    stations,
  };
}

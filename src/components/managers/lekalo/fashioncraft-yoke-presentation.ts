import { Vector3 } from 'three';
import type { FashionCraftAttachment } from './fashioncraft-attachment';
import type { AuthoredYokeRoles } from './fashioncraft-authored-yoke';
import {
  interpolateFashionCraftMaterial,
  locateFashionCraftMaterialSupport,
  type FashionCraftFinishedScene,
} from './fashioncraft-finished-back';
import { remapFashionCraftZipRails, type FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { shirtConstructionFeatures } from './sewing';

type Vec2 = readonly [number, number];
type Triangle = readonly [number, number, number];
type Panel = FashionCraftInput['panels'][number];
type ClothPoint = FashionCraftInput['vertices'][number];
type Scene = FashionCraftFinishedScene;

const owns = (panel: Panel, index: number) =>
  index >= panel.vertexStart && index < panel.vertexStart + panel.vertexCount;
const distance = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const key = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
const chart = ({ x, y }: { x: number; y: number }): Vec2 => [x * 0.001, y * 0.001];

// The first pull has the force of the measured 6.156 mm finishing gap,
// even at the 328.558 mm approach distance before the lower back is sewn.
const firstPull = 6.156 / 328.558;
const backSewingApproach = [1, 2.4, 5.9, 16, 30].map((scale, index) => ({
  frames: index === 0 ? 8 : 4,
  stiffnessScale: firstPull * scale,
}));

/** Prepare the matched yoke plies before sewing the lower back of the default M. */
export function prepareFashionCraftYokePresentation(
  scene: Scene,
  unfolded: FashionCraftInput,
  fixture: ShirtFixture,
  roles: AuthoredYokeRoles,
  joint: { joinId: string; facingId: string },
) {
  const lateCloth = scene.lateCloth;
  const outer = scene.panels.find(({ id }) => id === roles.yoke);
  const facing = scene.panels.find(({ id }) => id === roles.facing);
  const original = unfolded.panels.find(({ id }) => id === roles.yoke);
  const rawCut = shirtConstructionFeatures(fixture, roles.facing)?.seamAllowance?.cut;
  const backSeam = scene.seams.find(({ id }) => id === joint.joinId);
  const facingSeam = scene.seams.find(({ id }) => id === joint.facingId);
  if (!lateCloth || !outer || !facing || !original || !rawCut || !backSeam || !facingSeam) return;

  const sharedRoute = facingSeam.pairs.map(([a, b]) => (owns(outer, a) ? [a, b] : [b, a]) as Vec2);
  if (sharedRoute.length < 3 || sharedRoute.some(([a, b]) => !owns(outer, a) || !owns(facing, b)))
    return;
  const guideTacks = scene.layerTacks.filter(({ a, b }) => {
    const spans = (front: Panel, back: Panel) =>
      a.vertices.every((vertex) => owns(front, vertex)) &&
      b.vertices.every((vertex) => owns(back, vertex));
    return spans(outer, facing) || spans(facing, outer);
  });
  if (guideTacks.length !== 18) return;
  const guideIds = new Set(guideTacks.map(({ id }) => id));
  const originalEnd = facing.vertexStart + facing.vertexCount;
  const addedVertices = outer.vertexCount - facing.vertexCount;
  const copy = (i: number) => facing.vertexStart + i - outer.vertexStart;
  const source = (i: number) => scene.vertices[i]!.flat;
  const translation = sharedRoute.reduce(
    ([x, y], [a, b]): Vec2 => [x + source(b)[0] - source(a)[0], y + source(b)[1] - source(a)[1]],
    [0, 0] as Vec2,
  );
  const offset: Vec2 = [translation[0] / sharedRoute.length, translation[1] / sharedRoute.length];
  if (
    sharedRoute.some(
      ([a, b]) =>
        distance(source(b), [source(a)[0] + offset[0], source(a)[1] + offset[1]]) > 0.00015,
    )
  )
    return;

  const lining = Array.from({ length: outer.vertexCount }, (_, index): ClothPoint => {
    const [x, y] = source(index + outer.vertexStart);
    return { flat: [x + offset[0], y + offset[1]], world: [0, 0, 0] };
  });
  const nearest = (point: Vec2) =>
    lining.reduce(
      (best, vertex, index) =>
        distance(point, vertex.flat) < distance(point, lining[best]!.flat) ? index : best,
      0,
    );
  const needles = new Map<number, number>();
  const facingNeedles = new Set(
    scene.seams.flatMap(({ pairs }) => pairs.flat()).filter((i) => owns(facing, i)),
  );
  for (const index of facingNeedles) {
    const point = source(index);
    const local = nearest(point);
    if (distance(point, lining[local]!.flat) > 0.00000015) return;
    lining[local] = { ...lining[local]!, flat: point };
    needles.set(index, facing.vertexStart + local);
  }
  const protectedNeedles = new Set(needles.values());
  for (const rawPoint of rawCut) {
    const point = chart(rawPoint);
    const local = nearest(point);
    if (
      distance(point, lining[local]!.flat) > 0.00005 ||
      protectedNeedles.has(facing.vertexStart + local)
    )
      return;
    lining[local] = { ...lining[local]!, flat: point };
  }

  const remap = (i: number) => {
    if (!owns(facing, i)) return i < originalEnd ? i : i + addedVertices;
    const mapped = needles.get(i);
    if (mapped === undefined)
      throw new Error('A facing reference does not follow a sewn or material point.');
    return mapped;
  };
  const edge = ([a, b]: Vec2): Vec2 => [remap(a), remap(b)];
  const triangle = ([a, b, c]: Triangle): Triangle => [remap(a), remap(b), remap(c)];
  const exteriorTriangles = scene.triangles.filter(([a]) => owns(outer, a));
  const liningTriangles = exteriorTriangles.map(
    ([a, b, c]): Triangle => [copy(a), copy(b), copy(c)],
  );
  const addedTriangles =
    liningTriangles.length - scene.triangles.filter(([a]) => owns(facing, a)).length;
  const vertices = [
    ...scene.vertices.slice(0, facing.vertexStart),
    ...lining,
    ...scene.vertices.slice(originalEnd),
  ];
  const panels = scene.panels.map((panel) =>
    panel.id === roles.facing
      ? { ...panel, vertexCount: lining.length }
      : { ...panel, vertexStart: remap(panel.vertexStart) },
  );
  const triangles = scene.panels.flatMap((panel) =>
    panel.id === roles.facing
      ? liningTriangles
      : scene.triangles.filter(([a]) => owns(panel, a)).map(triangle),
  );
  const locateLining = locateFashionCraftMaterialSupport(
    panels.find(({ id }) => id === roles.facing)!,
    { ...scene, vertices, triangles, panels },
  );
  const attach = (anchor: FashionCraftAttachment): FashionCraftAttachment => {
    if (!owns(facing, anchor.vertices[0]))
      return { ...anchor, vertices: triangle(anchor.vertices) };
    const point = interpolateFashionCraftMaterial(scene, anchor, 'flat');
    const { gap, vertices, weights } = locateLining(point);
    if ((gap ?? 0) > 0.000002)
      throw new Error('A facing stitch falls outside its original material.');
    return { vertices, weights };
  };
  const remapJoints = <J extends Scene['layerTacks'][number]>(joints: readonly J[]): J[] =>
    joints.map((value) => ({ ...value, a: attach(value.a), b: attach(value.b) }));

  const sewingNodes = new Set(sharedRoute.map(([a]) => a));
  const creases = scene.options?.hemCreases ?? [];
  const roots = creases.filter(([a, b]) => sewingNodes.has(a) && sewingNodes.has(b));
  if (roots.length !== sharedRoute.length - 1) return;
  const rootKeys = new Set(roots.map(([a, b]) => key(a, b)));
  const height = sharedRoute.reduce((sum, [a]) => sum + source(a)[1], 0) / sharedRoute.length;
  const tips = Array.from(
    { length: outer.vertexCount },
    (_, index) => index + outer.vertexStart,
  ).filter((index) => source(index)[1] < height - 0.00015);
  if (
    !tips.length ||
    tips.some((i) => scene.seams.some(({ pairs }) => pairs.some((pair) => pair.includes(i))))
  )
    return;
  const rawTips = new Set(tips);
  const inwardFace = (a: number, b: number) =>
    exteriorTriangles
      .find(
        (face) =>
          face.includes(a) && face.includes(b) && face.every((vertex) => !rawTips.has(vertex)),
      )
      ?.find((vertex) => vertex !== a && vertex !== b);
  const tracks = roots.map(([a, b]) => ({ a, b, shell: inwardFace(a, b) }));
  if (tracks.some(({ shell }) => shell === undefined)) return;

  const pose = (i: number) => new Vector3(...scene.vertices[i]!.world);
  for (let i = outer.vertexStart; i < outer.vertexStart + outer.vertexCount; ++i) {
    const outerPoint = pose(i);
    const facingPoint = outerPoint.clone().add(new Vector3(0, 0.012, 0.016));
    vertices[i] = { ...vertices[i]!, world: outerPoint.add(new Vector3(0, 0.012, 0)).toArray() };
    const j = copy(i);
    vertices[j] = { ...vertices[j]!, world: facingPoint.toArray() };
  }
  const foldAngle = (145 * Math.PI) / 180;
  for (const tip of tips) {
    const chartTip = source(tip);
    const nearest = tracks
      .map(({ a, b, shell }) => {
        const start = source(a),
          end = source(b);
        const du = end[0] - start[0],
          dv = end[1] - start[1];
        const length = Math.hypot(du, dv);
        const u = chartTip[0] - start[0],
          v = chartTip[1] - start[1];
        const t = (du * u + dv * v) / (length * length);
        const onEdge = Math.max(0, Math.min(1, t));
        return {
          a,
          b,
          shell: shell!,
          t,
          distance: Math.hypot(u - du * onEdge, v - dv * onEdge),
          width: Math.abs(du * v - dv * u) / length,
        };
      })
      .sort((a, b) => a.distance - b.distance)[0]!;
    const { a, b, shell, t, width } = nearest;
    if (width < 0.001 || width > 0.025) return;
    for (const [part, direction, clearance] of [
      [(i: number) => i, 1, 0],
      [copy, -1, 0.016],
    ] as const) {
      const root = pose(a).lerp(pose(b), t);
      const axis = pose(b).sub(pose(a)).normalize();
      const inward = pose(shell).sub(root);
      inward.addScaledVector(axis, -inward.dot(axis)).normalize();
      const between = axis.clone().cross(inward).normalize();
      if (between.z * direction < 0) between.negate();
      const world = root
        .addScaledVector(inward, -Math.cos(foldAngle) * width)
        .addScaledVector(between, Math.sin(foldAngle) * width)
        .add(new Vector3(0, 0.012, clearance));
      const i = part(tip);
      vertices[i] = { ...vertices[i]!, world: world.toArray() };
    }
  }

  const shoulderCreases = (scene.options?.pressedAllowanceCreases ?? [])
    .filter(([a, b]) => owns(outer, a) && owns(outer, b) && !rootKeys.has(key(a, b)))
    .map(([a, b]): Vec2 => [copy(a), copy(b)]);
  const liningRoots = roots.map(([a, b]): Vec2 => [copy(a), copy(b)]);
  const retainedCreases = (items: readonly Vec2[]) =>
    items.filter(([a, b]) => !owns(facing, a) && !owns(facing, b)).map(edge);
  const bastingAfterOperation = Math.max(
    ...scene.seams
      .filter(
        ({ pairs, operation }) =>
          operation < backSeam.operation &&
          pairs.every(([a, b]) => !owns(outer, a) && !owns(outer, b)),
      )
      .map(({ operation }) => operation),
  );
  if (!Number.isFinite(bastingAfterOperation)) return;
  const stage = scene.options?.stagePanelsUntilFirstSeam?.filter(
    (id) => id !== roles.facing && id !== roles.yoke,
  );
  const layerTacks = remapJoints(scene.layerTacks).map((tack) =>
    guideIds.has(tack.id) ? { ...tack, afterOperation: bastingAfterOperation } : tack,
  );

  const result: Scene = {
    ...scene,
    vertices,
    panels,
    triangles,
    seams: scene.seams.map((seam) => ({ ...seam, pairs: seam.pairs.map(edge) })),
    zipperRails: remapFashionCraftZipRails(scene.zipperRails, (vertex) => {
      if (!owns(facing, vertex)) return remap(vertex);
      const known = needles.get(vertex);
      if (known !== undefined) return known;
      const point = source(vertex);
      const local = nearest(point);
      if (distance(point, lining[local]!.flat) <= 0.00000015) return facing.vertexStart + local;
    }),
    closures: remapJoints(scene.closures),
    facingTacks: remapJoints(scene.facingTacks),
    layerTacks,
    lateCloth: {
      ...lateCloth,
      baseVertexCount: lateCloth.baseVertexCount + addedVertices,
      baseTriangleCount: lateCloth.baseTriangleCount + addedTriangles,
      placements: lateCloth.placements.map((placement) => ({
        ...placement,
        host: attach(placement.host),
      })),
      returnRows: lateCloth.returnRows.map((row) => ({
        ...row,
        first: remap(row.first),
        turn: remap(row.turn),
        roots: edge(row.roots),
      })),
      creaseEdges: lateCloth.creaseEdges.map(edge),
      anchors: lateCloth.anchors.map((anchor) => ({
        ...anchor,
        ...attach(anchor),
        patch: remap(anchor.patch),
      })),
    },
    options: {
      ...scene.options,
      stagePanelsUntilFirstSeam: stage,
      holdPanelsUntilFirstSeam: [
        ...new Set([...(scene.options?.holdPanelsUntilFirstSeam ?? []), roles.yoke, roles.facing]),
      ],
      pinnedVertices: scene.options?.pinnedVertices?.map(remap),
      fabricFoldCreases: scene.options?.fabricFoldCreases?.map((crease) => ({
        ...crease,
        edge: edge(crease.edge),
        fixedVertex: remap(crease.fixedVertex),
      })),
      hemCreases: [...retainedCreases(creases), ...shoulderCreases, ...liningRoots],
      pressedAllowanceCreases: [
        ...retainedCreases(scene.options?.pressedAllowanceCreases ?? []),
        ...shoulderCreases,
        ...liningRoots,
      ],
      contactLayerTackIds: [...guideIds],
      contactSewingOperations: [facingSeam.operation],
      yokeTurns: [
        {
          panelId: roles.yoke,
          opposedPanelId: roles.facing,
          edges: roots,
          tips,
          towardBody: true,
          afterOperation: bastingAfterOperation,
          angleDegrees: 145,
          weightScale: 4,
        },
      ],
      sewingApproachByOperation: { [backSeam.operation]: backSewingApproach },
    },
  };
  // The unturned cut is required because a modified pattern must retain its own default layout.
  const fromUnfolded = locateFashionCraftMaterialSupport(original, unfolded);
  if (tips.some((index) => (fromUnfolded(source(index)).gap ?? 0) > 0.002)) return;
  return { scene: result, remapAttachment: attach };
}

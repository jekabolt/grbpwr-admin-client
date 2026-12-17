import type { FashionCraftFinishedScene as Scene } from '../fashioncraft-finished-back';
import type { FashionCraftAttachment as Anchor } from '../fashioncraft-attachment';

type Triangle = Scene['triangles'][number];
const atVertex = (e: Anchor) => e.vertices[e.weights.indexOf(1)];

// Inserting a fastening beside an existing diagonal can leave the
// attachment on a nearly straight hinge. If the opposite angles are
// both obtuse, the two triangle circumcentres are on the wrong sides
// of their shared edge. Use the other diagonal of that convex quad.
// No point moves and no boundary, stitch line or fold changes.
export function fasteningFans(scene: Scene): Scene {
  if (!scene.closures?.length || scene.lateCloth) return scene;
  const anchors = new Set<number>();
  const fixed = new Set<number>();
  const all = [...scene.closures, ...(scene.facingTacks ?? []), ...(scene.layerTacks ?? [])];
  for (const joint of all)
    for (const end of [joint.a, joint.b]) {
      const v = atVertex(end);
      if (v === undefined) for (const i of end.vertices) fixed.add(i);
      else anchors.add(v);
    }
  for (const seam of [...scene.seams, ...(scene.zipperRails ?? [])])
    for (const [a, b] of seam.pairs) {
      fixed.add(a);
      fixed.add(b);
    }
  for (const line of scene.elasticLines ?? []) for (const i of line.vertices) fixed.add(i);
  const folds = new Set(scene.foldLines?.flatMap((line) => line.panels));
  for (const panel of scene.panels)
    if (folds.has(panel.id))
      for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; i++)
        anchors.delete(i);
  if (!anchors.size) return scene;

  const pos = (i: number) => scene.vertices[i]!.flat;
  const obtuse = (a: number, b: number, c: number) => {
    const [x, y] = pos(c),
      [ax, ay] = pos(a),
      [bx, by] = pos(b);
    return (ax - x) * (bx - x) + (ay - y) * (by - y) < 0;
  };
  const turn = (a: number, b: number, c: number) => {
    const [x, y] = pos(c),
      [ax, ay] = pos(a),
      [bx, by] = pos(b);
    return Math.sign((ax - x) * (by - y) - (ay - y) * (bx - x));
  };
  const count = scene.vertices.length;
  const edge = (a: number, b: number) => Math.min(a, b) * count + Math.max(a, b);
  const faces = scene.triangles.slice();
  const candidates = new Map<number, { face: number; a: number; b: number; c: number }>();
  faces.forEach((face, i) => {
    face.forEach((c, j) => {
      if (!anchors.has(c)) return;
      const a = face[(j + 1) % 3]!,
        b = face[(j + 2) % 3]!;
      if (!fixed.has(a) && !fixed.has(b) && obtuse(a, b, c))
        candidates.set(edge(a, b), { face: i, a, b, c });
    });
  });
  if (!candidates.size) return scene;
  const touched = new Set<number>();
  const keys = new Set<number>();
  for (const face of faces)
    for (let j = 0; j < 3; j++) keys.add(edge(face[j]!, face[(j + 1) % 3]!));
  for (const [i, t] of faces.entries()) {
    if (touched.has(i)) continue;
    for (let j = 0; j < 3; j++) {
      const d = t[j]!,
        x = t[(j + 1) % 3]!,
        y = t[(j + 2) % 3]!;
      const other = candidates.get(edge(x, y));
      if (!other || other.face === i || touched.has(other.face)) continue;
      const { face, a, b, c } = other;
      if (x !== b || y !== a || keys.has(edge(c, d)) || !obtuse(a, b, d)) continue;
      const sign = turn(a, b, c);
      if (!sign || turn(b, a, d) !== sign || turn(a, d, c) !== sign || turn(d, b, c) !== sign)
        continue;
      faces[face] = [a, d, c];
      faces[i] = [d, b, c];
      touched.add(face);
      touched.add(i);
      keys.add(edge(c, d));
      break;
    }
  }
  if (!touched.size) return scene;
  const changed = new Map<number, Triangle>();
  for (const i of touched) for (const v of faces[i]!) changed.set(v, faces[i]!);
  const move = (end: Anchor): Anchor => {
    const v = atVertex(end);
    if (v === undefined) return end;
    const vertices = changed.get(v);
    if (!vertices) return end;
    const weights: Triangle = [+(vertices[0] === v), +(vertices[1] === v), +(vertices[2] === v)];
    return { ...end, vertices, weights };
  };
  const remap = <T extends { a: Anchor; b: Anchor }>(joint: T) => ({
    ...joint,
    a: move(joint.a),
    b: move(joint.b),
  });
  return {
    ...scene,
    triangles: faces,
    closures: scene.closures.map(remap),
    facingTacks: scene.facingTacks?.map(remap),
    layerTacks: scene.layerTacks?.map(remap),
  };
}

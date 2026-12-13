/**
 * The fronts' order in a start where they already overlap below the top button (a seated drape).
 * Geometry of the start only: the core is not touched.
 */
type Vec3 = [number, number, number];
type Panel = { id: string; vertexStart: number; vertexCount: number };
type End = { vertices: number[]; weights: number[] };
export type FrontScene = {
  vertices: { flat: number[] }[];
  panels: Panel[];
  triangles: readonly (readonly number[])[];
  closures?: { id: string; a: End; b: End }[];
};

/**
 * Which front lies over the other below the top button, for a start where they already overlap (a seated
 * drape): each vertex of `fronts.top` (the closure's buttonhole piece, layer-order.ts) is lifted to lie `gap` over the other front
 * along that front's outward normal, and the other front's triangles under it, so the placket pairs (held in
 * the same order, prepare-shirt `top`) do not pull one front through the other. Fronts that start apart are
 * left alone: the pairs set their order as the buttons close them. `positions` are vec4 per vertex, local to
 * `origin`.
 */
export function lapFronts(
  positions: Float32Array,
  origin: readonly number[],
  scene: FrontScene,
  fronts: Readonly<{ top: string; other: string }>,
  o: { gap?: number; reach?: number } = {},
) {
  const gap = o.gap ?? 0.003,
    reach = o.reach ?? 0.015;
  const T = scene.panels.find((q) => q.id === fronts.top),
    U = scene.panels.find((q) => q.id === fronts.other);
  if (!T || !U) return { lifted: 0, wereUnder: 0 };
  const p = positions;
  const at = (v: number): Vec3 => [0, 1, 2].map((a) => p[4 * v + a]! + origin[a]!) as Vec3;
  const inside = (q: Panel, v: number) => v >= q.vertexStart && v < q.vertexStart + q.vertexCount;
  const trisOf = (q: Panel) =>
    scene.triangles.filter((t) => t.every((v) => inside(q, v))) as unknown as [
      number,
      number,
      number,
    ][];
  const triT = trisOf(T),
    triU = trisOf(U);
  // below the top button only: above it the fronts are turned open
  // A fastener is a material point. Its triangle can change order on
  // refinement, and the first corner may carry no weight at all.
  const height = ({ vertices, weights }: End) =>
    vertices.reduce((sum, v, j) => sum + weights[j]! * at(v)[1], 0);
  const buttonY = Math.max(
    ...(scene.closures ?? []).flatMap(({ a, b }) => {
      const first = a.vertices[0]!,
        second = b.vertices[0]!;
      if (!((inside(T, first) && inside(U, second)) || (inside(U, first) && inside(T, second))))
        return [];
      return [height(a), height(b)];
    }),
  );
  let mid: Vec3 = [0, 0, 0];
  for (let v = 0; v < scene.vertices.length; v++) mid = add(mid, at(v), 1 / scene.vertices.length);
  // the nearest point of the other front's surface over or under x, with that front's outward normal
  const onto = (x: Vec3, tris: readonly [number, number, number][]) => {
    let best = Infinity,
      hit: { q: Vec3; n: Vec3; t: [number, number, number] } | null = null;
    for (const t of tris) {
      const a = at(t[0]);
      if (Math.abs(a[0] - x[0]) > 0.03 || Math.abs(a[1] - x[1]) > 0.03) continue;
      const b = at(t[1]),
        c = at(t[2]);
      const q = closestOnTriangle(x, a, b, c);
      const d = Math.hypot(...sub(x, q));
      if (d < best) [best, hit] = [d, { q, n: unit(cross(sub(b, a), sub(c, a))), t }];
    }
    if (!hit || best > reach) return null;
    if (dot(hit.n, sub(hit.q, mid)) < 0) hit.n = [-hit.n[0], -hit.n[1], -hit.n[2]];
    const r = sub(x, hit.q),
      d = dot(r, hit.n);
    // over or under the other front, not beside its edge
    return Math.hypot(...add(r, hit.n, -d)) > 0.003 ? null : { ...hit, d };
  };
  const lifted = new Set<number>();
  let wereUnder = 0;
  const raise = (v: number, n: Vec3, by: number) => {
    for (let a = 0; a < 3; a++) p[4 * v + a] = p[4 * v + a]! + by * n[a]!;
    lifted.add(v);
  };
  for (let pass = 0; pass < 4; pass++) {
    let moved = 0;
    // each vertex of the top front `gap` over the other front
    for (let v = T.vertexStart; v < T.vertexStart + T.vertexCount; v++) {
      if (at(v)[1] > buttonY - 0.005) continue;
      const h = onto(at(v), triU);
      if (!h || h.d >= gap - 1e-4) continue;
      if (pass === 0 && h.d < 0) wereUnder++;
      raise(v, h.n, gap - h.d);
      moved++;
    }
    // and each vertex of the other front `gap` under the top one: its triangle goes up
    for (let v = U.vertexStart; v < U.vertexStart + U.vertexCount; v++) {
      if (at(v)[1] > buttonY - 0.005) continue;
      const h = onto(at(v), triT);
      if (!h || h.d <= -gap + 1e-4) continue;
      for (const w of h.t) raise(w, h.n, h.d + gap);
      moved++;
    }
    if (!moved) break;
  }
  return { lifted: lifted.size, wereUnder };
}

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** The closest point of triangle abc to x (Ericson). */
function closestOnTriangle(x: Vec3, a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ab = sub(b, a),
    ac = sub(c, a),
    ap = sub(x, a);
  const d1 = dot(ab, ap),
    d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(x, b),
    d3 = dot(ab, bp),
    d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, ab, d1 / (d1 - d3));
  const cp = sub(x, c),
    d5 = dot(ab, cp),
    d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
    return add(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)));
  const den = 1 / (va + vb + vc);
  return add(add(a, ab, vb * den), ac, vc * den);
}
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

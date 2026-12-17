type Vec = readonly [number, number, number];
type Face = readonly [Vec, Vec, Vec];
type Bounds = { a: Vec; b: Vec; c: Vec; low: Vec; high: Vec };

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// Separating axes of two triangles. If they meet now, the first axis to
// separate them as the sleeve moves down the arm gives the exit distance.
function contactExit(a: Face, b: Face, direction: Vec) {
  let exit = Infinity;
  function separated(n: Vec) {
    const x = dot(a[0], n),
      y = dot(a[1], n),
      z = dot(a[2], n);
    const u = dot(b[0], n),
      v = dot(b[1], n),
      w = dot(b[2], n);
    const low = Math.min(u, v, w) - Math.max(x, y, z);
    const high = Math.max(u, v, w) - Math.min(x, y, z);
    if (low > 0 || high < 0) return true;
    const rate = dot(direction, n);
    if (rate) exit = Math.min(exit, (rate < 0 ? low : high) / rate);
    return false;
  }
  const edges = ([p, q, r]: Face) => [sub(q, p), sub(r, q), sub(p, r)] as const;
  const e = edges(a),
    f = edges(b);
  const an = cross(e[0], e[1]),
    bn = cross(f[0], f[1]);
  if (!dot(an, an) || !dot(bn, bn) || separated(an) || separated(bn)) return;
  for (const i of e) for (const j of f) if (separated(cross(i, j))) return;
  // Include in-plane axes for coplanar faces.
  for (const i of e) if (separated(cross(i, an))) return;
  for (const j of f) if (separated(cross(j, bn))) return;
  return exit;
}

function bounds(a: Vec, b: Vec, c: Vec): Bounds {
  return {
    a,
    b,
    c,
    low: [Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]), Math.min(a[2], b[2], c[2])],
    high: [Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1]), Math.max(a[2], b[2], c[2])],
  };
}

// Test the actual triangles, including the lining and any wrist strip.
// Only correct a colliding initial placement. Require a clear result
// within one upper-arm radius before moving the entire sleeve together.
export function sleeveSlideM(
  direction: Vec,
  limit: number,
  gap: number,
  world: Float32Array,
  faces: readonly Vec[],
  ranges: readonly { vertexOffset: number; vertexCount: number }[],
  body: Float32Array,
  triangles: Uint32Array,
) {
  if (!body.length || !(gap > 0)) return 0;
  const byY = (a: Bounds, b: Bounds) => a.low[1] - b.low[1];
  const vertex = (p: Float32Array, i: number): Vec => [p[i]!, p[i + 1]!, p[i + 2]!];
  const point = (i: number) => vertex(world, 4 * i);
  const cloth = faces
    .filter(([a]) => ranges.some((r) => a >= r.vertexOffset && a < r.vertexOffset + r.vertexCount))
    .map(([a, b, c]) => bounds(point(a), point(b), point(c)))
    .sort(byY);
  if (!cloth.length) return 0;
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity];
  for (const c of cloth)
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k]!, c.low[k]! + Math.min(0, direction[k]! * limit));
      high[k] = Math.max(high[k]!, c.high[k]! + Math.max(0, direction[k]! * limit));
    }
  const nearby: Bounds[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const x = 3 * triangles[i]!,
      y = 3 * triangles[i + 1]!,
      z = 3 * triangles[i + 2]!;
    let k = 0;
    for (; k < 3; k++) {
      const a = body[x + k]!,
        b = body[y + k]!,
        c = body[z + k]!;
      if (Math.max(a, b, c) < low[k]! || Math.min(a, b, c) > high[k]!) break;
    }
    if (k === 3) nearby.push(bounds(vertex(body, x), vertex(body, y), vertex(body, z)));
  }
  nearby.sort(byY);
  for (let slide = 0; slide <= limit; ) {
    let first = 0,
      next = slide;
    const shift = (p: Vec): Vec => [
      Math.fround(p[0] + direction[0] * slide),
      Math.fround(p[1] + direction[1] * slide),
      Math.fround(p[2] + direction[2] * slide),
    ];
    for (const f of cloth) {
      const lo = shift(f.low),
        hi = shift(f.high);
      while (first < nearby.length && nearby[first]!.high[1] < lo[1]) first++;
      for (let j = first; j < nearby.length && nearby[j]!.low[1] <= hi[1]; j++) {
        const g = nearby[j]!;
        if (
          lo[0] > g.high[0] ||
          lo[2] > g.high[2] ||
          lo[1] > g.high[1] ||
          hi[0] < g.low[0] ||
          hi[2] < g.low[2]
        )
          continue;
        const exit = contactExit([shift(f.a), shift(f.b), shift(f.c)], [g.a, g.b, g.c], direction);
        if (exit !== undefined) next = Math.max(next, slide + exit + gap);
      }
    }
    if (next === slide) return slide;
    slide = next;
  }
  return 0;
}

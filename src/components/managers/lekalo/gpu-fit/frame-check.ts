// Acceptance of a folded start (frame 0) and of the first step after it (frame 1), for the plies of every fold
// line in the scene. Nothing in it knows a garment: the plies come from the fold lines, the gap and the pairs a
// contact ignores from the solver's own settings and topology.
//
// In the page (after a GPU fit, with the fit's `__gf` exposed): `frameCheck(__gf, __gf.start, frame1)`.
// Frame 0:
//   close    pairs (ply vertex, triangle not ignored by contact) closer than `selfGap`, of all within `selfQuery`
//   through  ply edges through a triangle, and edges through ply triangles (pairs contact ignores left out: a seam)
//   edges    ply edges off their pattern length by more than ±2 %, and the worst stretch / squeeze
// Frame 1 (when given):
//   crushed  ply edges shorter than 90 % of their pattern length
//   flipped  pairs within `selfQuery` at frame 0 whose point changed side of the triangle's plane
import * as solverModule from './vendor/cloth-gpu/src/solver.js';

// exported by the solver but not declared in its types (vendor is not edited)
const { selfTopology } = solverModule as unknown as {
  selfTopology: (pack: unknown, reach: number) => { near: Uint32Array };
};

type V3 = [number, number, number];
type Fit = {
  scene: {
    triangles: number[][];
    panels: { id: string; vertexStart: number; vertexCount: number }[];
  };
  pack: { n: number; uv: Float32Array; indices?: Uint32Array };
  foldLines: readonly { panels: readonly string[] }[];
  /** A ply carried on another (follow-layer): not simulated, left out of every count. */
  follower?: { follower: string };
  solver: { settings: { selfGap: number; selfQuery: number; selfExclude: number } };
};

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Distance from p to the triangle abc (Ericson, closest point). */
function pointTriangle(p: V3, a: V3, b: V3, c: V3) {
  const ab = sub(b, a),
    ac = sub(c, a),
    ap = sub(p, a);
  const d1 = dot(ab, ap),
    d2 = dot(ac, ap);
  const at = (q: V3) => Math.hypot(...sub(p, q));
  if (d1 <= 0 && d2 <= 0) return at(a);
  const bp = sub(p, b),
    d3 = dot(ab, bp),
    d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const t = d1 / (d1 - d3);
    return at([a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]]);
  }
  const cp = sub(p, c),
    d5 = dot(ab, cp),
    d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const t = d2 / (d2 - d6);
    return at([a[0] + t * ac[0], a[1] + t * ac[1], a[2] + t * ac[2]]);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const t = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return at([b[0] + t * (c[0] - b[0]), b[1] + t * (c[1] - b[1]), b[2] + t * (c[2] - b[2])]);
  }
  const den = 1 / (va + vb + vc),
    v = vb * den,
    w = vc * den;
  return at([
    a[0] + ab[0] * v + ac[0] * w,
    a[1] + ab[1] * v + ac[1] * w,
    a[2] + ab[2] * v + ac[2] * w,
  ]);
}

/** Whether the segment pq passes through the triangle abc (Möller–Trumbore on the segment). */
function segmentThrough(p: V3, q: V3, a: V3, b: V3, c: V3) {
  const d = sub(q, p),
    e1 = sub(b, a),
    e2 = sub(c, a),
    h = cross(d, e2),
    det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return false;
  const s = sub(p, a),
    u = dot(s, h) / det;
  if (u < 0 || u > 1) return false;
  const k = cross(s, e1),
    v = dot(d, k) / det;
  if (v < 0 || u + v > 1) return false;
  const t = dot(e2, k) / det;
  return t > 0 && t < 1;
}

/** Signed distance of p from the plane of abc. */
const planeSide = (p: V3, a: V3, b: V3, c: V3) => {
  const n = cross(sub(b, a), sub(c, a));
  return dot(sub(p, a), n) / (Math.hypot(...n) || 1);
};

export function frameCheck(
  fit: Fit,
  frame0: ArrayLike<number>,
  frame1?: ArrayLike<number>,
  out?: { close?: [number, number, number][] },
) {
  const { scene, pack, solver } = fit;
  const { selfGap: gap, selfQuery: query, selfExclude } = solver.settings;
  const uv = pack.uv;
  const carried = fit.follower?.follower;
  const plyIds = new Set(
    fit.foldLines.flatMap((line) => line.panels).filter((id) => id !== carried),
  );
  if (!plyIds.size)
    throw new Error('frameCheck: the scene has no fold line, so no plies to check.');
  const isPly = new Uint8Array(pack.n);
  for (const panel of scene.panels)
    if (plyIds.has(panel.id))
      for (let v = panel.vertexStart; v < panel.vertexStart + panel.vertexCount; v++) isPly[v] = 1;
  const skip = new Uint8Array(pack.n);
  for (const panel of scene.panels)
    if (panel.id === carried)
      for (let v = panel.vertexStart; v < panel.vertexStart + panel.vertexCount; v++) skip[v] = 1;
  const { near } = selfTopology(pack, selfExclude);
  const ignored = (v: number, w: number) => {
    if (v === w) return true;
    for (let i = near[v]!; i < near[v + 1]!; i++) if (near[i] === w) return true;
    return false;
  };
  const triangles = scene.triangles.filter((t) => !t.some((v) => skip[v]));
  const X = (W: ArrayLike<number>, v: number): V3 => [W[3 * v]!, W[3 * v + 1]!, W[3 * v + 2]!];

  // a hashed grid of triangles by their boxes, cell = query
  const grid = (W: ArrayLike<number>) => {
    const cells = new Map<string, number[]>();
    const key = (i: number, j: number, k: number) => `${i},${j},${k}`;
    triangles.forEach((t, ti) => {
      const c = t.map((v) => X(W, v));
      const lo = [0, 1, 2].map((a) =>
        Math.floor((Math.min(c[0]![a]!, c[1]![a]!, c[2]![a]!) - query) / query),
      );
      const hi = [0, 1, 2].map((a) =>
        Math.floor((Math.max(c[0]![a]!, c[1]![a]!, c[2]![a]!) + query) / query),
      );
      for (let i = lo[0]!; i <= hi[0]!; i++)
        for (let j = lo[1]!; j <= hi[1]!; j++)
          for (let k = lo[2]!; k <= hi[2]!; k++) {
            const s = key(i, j, k);
            (cells.get(s) ?? cells.set(s, []).get(s)!).push(ti);
          }
    });
    return (p: V3) =>
      cells.get(
        key(Math.floor(p[0] / query), Math.floor(p[1] / query), Math.floor(p[2] / query)),
      ) ?? [];
  };

  // pairs within the query at frame 0 (ply vertex x triangle contact does not ignore)
  const find0 = grid(frame0);
  const pairs: [number, number, number][] = [];
  const panelOf = new Int32Array(pack.n);
  scene.panels.forEach((panel, i) =>
    panelOf.fill(i, panel.vertexStart, panel.vertexStart + panel.vertexCount),
  );
  let close = 0,
    closeOwn = 0,
    closest = Infinity;
  for (let v = 0; v < pack.n; v++) {
    if (!isPly[v]) continue;
    const p = X(frame0, v);
    for (const ti of find0(p)) {
      const t = triangles[ti]!;
      if (t.some((w) => ignored(v, w))) continue;
      const d = pointTriangle(p, X(frame0, t[0]!), X(frame0, t[1]!), X(frame0, t[2]!));
      if (d >= query) continue;
      pairs.push([v, ti, d]);
      closest = Math.min(closest, d);
      if (d < gap) {
        close++;
        out?.close?.push([v, ti, d]);
        if (t.every((w) => panelOf[w] === panelOf[v])) closeOwn++;
      }
    }
  }

  // edges of the plies and of every triangle, for through and for lengths
  const edgeSet = new Map<string, [number, number]>();
  for (const t of triangles)
    for (const [a, b] of [
      [t[0]!, t[1]!],
      [t[1]!, t[2]!],
      [t[2]!, t[0]!],
    ] as const)
      edgeSet.set(a < b ? `${a},${b}` : `${b},${a}`, a < b ? [a, b] : [b, a]);
  const edges = [...edgeSet.values()];
  const plyEdges = edges.filter(([a, b]) => isPly[a] && isPly[b]);
  const rest = (a: number, b: number) =>
    Math.hypot(uv[2 * a]! - uv[2 * b]!, uv[2 * a + 1]! - uv[2 * b + 1]!);
  const ratio = (W: ArrayLike<number>, a: number, b: number) =>
    Math.hypot(...sub(X(W, a), X(W, b))) / (rest(a, b) || 1);

  const through = (W: ArrayLike<number>) => {
    const find = grid(W);
    const hit = new Set<string>();
    for (const [a, b] of edges) {
      const p = X(W, a),
        q = X(W, b);
      const mid: V3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      for (const ti of find(mid)) {
        const t = triangles[ti]!;
        if (!isPly[a] && !isPly[b] && !t.some((w) => isPly[w])) continue;
        if (t.some((w) => ignored(a, w) || ignored(b, w))) continue;
        if (segmentThrough(p, q, X(W, t[0]!), X(W, t[1]!), X(W, t[2]!))) hit.add(`${a},${b}`);
      }
    }
    return hit.size;
  };

  let off = 0,
    longest = 0,
    shortest = Infinity;
  for (const [a, b] of plyEdges) {
    const r = ratio(frame0, a, b);
    if (Math.abs(r - 1) > 0.02) off++;
    longest = Math.max(longest, r);
    shortest = Math.min(shortest, r);
  }
  const pct = (r: number) => +(100 * (r - 1)).toFixed(1);
  const result: Record<string, unknown> = {
    plies: [...plyIds],
    frame0: {
      close: `${close} / ${pairs.length}`,
      closeWithinPly: closeOwn,
      closestMm: +(1000 * closest).toFixed(2),
      through: through(frame0),
      edgesOff2pct: `${off} / ${plyEdges.length}`,
      stretchPct: [pct(shortest), pct(longest)],
    },
  };
  if (frame1) {
    let crushed = 0,
      flipped = 0;
    for (const [a, b] of plyEdges) if (ratio(frame1, a, b) < 0.9) crushed++;
    for (const [v, ti] of pairs) {
      const t = triangles[ti]!;
      const s0 = planeSide(X(frame0, v), X(frame0, t[0]!), X(frame0, t[1]!), X(frame0, t[2]!));
      const s1 = planeSide(X(frame1, v), X(frame1, t[0]!), X(frame1, t[1]!), X(frame1, t[2]!));
      if (s0 * s1 < 0) flipped++;
    }
    result.frame1 = {
      crushed: `${crushed} / ${plyEdges.length}`,
      flipped: `${flipped} / ${pairs.length}`,
      through: through(frame1),
    };
  }
  return result;
}

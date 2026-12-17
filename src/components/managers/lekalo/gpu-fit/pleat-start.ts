/**
 * A pleat laid into a seam starts folded: before the first step the piece is laid as the pleat is made
 * up, a Z across its two creases, so the solver relaxes a pleat instead of folding a flat piece over by
 * itself (from flat the creases turn through each other). In the piece's flat chart the cloth between the
 * inner crease and the visible one turns over the inner crease, and the cloth past the visible crease
 * moves back by twice the pleat's depth there, so the visible crease lies over the line the seam brings it
 * to; where the creases meet nothing moves. Each chart point is then put where the start lay has that
 * point of the cloth (the lay's own curve), lifted off it by a layer's gap per layer it lies over.
 */
import { pathFraction, sideDistance, type FoldVec2, type SceneFoldLine } from './fold-terms';

type V3 = [number, number, number];
type Panel = Readonly<{ id: string; vertexStart: number; vertexCount: number }>;
type Pack = {
  positions: Float32Array;
  uv: Float32Array;
  indices: Uint32Array | number[];
  origin: ArrayLike<number>;
};

/** The pleats on the scene's fold lines: each panel's visible crease ('inside') with its inner one. */
export function scenePleats(lines: readonly SceneFoldLine[]) {
  const byPanel = new Map<string, { outer?: SceneFoldLine; inner?: SceneFoldLine }>();
  for (const line of lines) {
    if (!line.pleat) continue;
    const entry = byPanel.get(line.panels[0]!) ?? {};
    byPanel.set(line.panels[0]!, entry);
    entry[line.toward === 'inside' ? 'outer' : 'inner'] = line;
  }
  return [...byPanel].flatMap(([panel, { outer, inner }]) =>
    outer && inner
      ? [
          {
            panel,
            outer: outer.path,
            inner: inner.path,
            span: outer.laidSpan ?? outer.taperSpan ?? 1,
          },
        ]
      : [],
  );
}

export function pleatStart(
  pack: Pack,
  panels: readonly Panel[],
  pleat: Readonly<{
    panel: string;
    outer: readonly FoldVec2[];
    inner: readonly FoldVec2[];
    span: number;
  }>,
  /** a point inside the body, world: the lay's normal is turned away from it */
  bodyCentre: V3,
  gap: number,
) {
  const panel = panels.find(({ id }) => id === pleat.panel);
  if (!panel) return { moved: 0, under: 0, before: 1, worst: 1, worstAtMm: [0, 0] };
  const { uv, positions: p, indices, origin } = pack;
  const from = panel.vertexStart,
    to = from + panel.vertexCount;
  const flat = (v: number): FoldVec2 => [uv[2 * v]!, uv[2 * v + 1]!];
  const lay = (v: number): V3 => [p[4 * v]!, p[4 * v + 1]!, p[4 * v + 2]!];
  // signed across each crease: + toward the visible crease's side for the inner one, + past it for the outer
  const innerSide = sideDistance(pleat.outer[0]!, pleat.inner, 1) >= 0 ? 1 : -1;
  const outerSide = sideDistance(pleat.inner[0]!, pleat.outer, 1) >= 0 ? -1 : 1;
  const tris: [number, number, number][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const t: [number, number, number] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    if (t.every((v) => v >= from && v < to)) tris.push(t);
  }
  // the start lay at a chart point: the lay of the triangle that holds it (or the nearest one)
  const layAt = (q: FoldVec2) => {
    let best: { w: V3; t: [number, number, number]; miss: number } | undefined;
    for (const t of tris) {
      const [a, b, c] = t.map(flat) as [FoldVec2, FoldVec2, FoldVec2];
      const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(det) < 1e-14) continue;
      const wb = ((q[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (q[1] - a[1])) / det;
      const wc = ((b[0] - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (b[1] - a[1])) / det;
      const w: V3 = [1 - wb - wc, wb, wc];
      const miss = -Math.min(0, ...w);
      if (!best || miss < best.miss) best = { w, t, miss };
      if (miss === 0) break;
    }
    if (!best) return undefined;
    const w = best.w.map((x) => Math.max(0, x));
    const s = w[0]! + w[1]! + w[2]!;
    const [A, B, C] = best.t.map(lay) as [V3, V3, V3];
    const at = [0, 1, 2].map((k) => (w[0]! * A[k]! + w[1]! * B[k]! + w[2]! * C[k]!) / s) as V3;
    const e1 = [0, 1, 2].map((k) => B[k]! - A[k]!),
      e2 = [0, 1, 2].map((k) => C[k]! - A[k]!);
    const n = [
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ];
    const l = Math.hypot(...n) || 1;
    const out = [0, 1, 2].map((k) => at[k]! + origin[k]! - bodyCentre[k]!);
    out[1] = 0;
    const sign = n[0]! * out[0]! + n[2]! * out[2]! >= 0 ? 1 : -1;
    return { at, normal: n.map((x) => (sign * x) / l) as V3 };
  };
  // the nearest point of the inner crease, and its normal there toward the visible crease
  const onInner = (q: FoldVec2) => {
    let best = { d: Infinity, c: q, n: [0, 0] as FoldVec2 };
    for (let i = 0; i + 1 < pleat.inner.length; i++) {
      const [ax, ay] = pleat.inner[i]!,
        [bx, by] = pleat.inner[i + 1]!;
      const dx = bx - ax,
        dy = by - ay,
        l = Math.hypot(dx, dy) || 1;
      const t = Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy) / (l * l)));
      const c: FoldVec2 = [ax + t * dx, ay + t * dy];
      const d = Math.hypot(q[0] - c[0], q[1] - c[1]);
      // left of the segment's direction is (-dy, dx)
      if (d < best.d) best = { d, c, n: [(-dy / l) * innerSide, (dx / l) * innerSide] };
    }
    return best;
  };
  const placed: [number, V3][] = [];
  let under = 0;
  for (let v = from; v < to; v++) {
    const q = flat(v);
    const dInner = sideDistance(q, pleat.inner, innerSide as 1 | -1);
    if (dInner <= 0) continue;
    const { c, n } = onInner(q);
    // the pleat's depth at this height: from the inner crease across to the visible one (none past their meeting)
    // laid over the length the creases hold, a shallower pleat past half of it, none past its end
    const along = pathFraction(c, pleat.inner) / pleat.span;
    const laid = Math.max(0, Math.min(1, 2 - 2 * along));
    const depth = laid * Math.max(0, -sideDistance(c, pleat.outer, outerSide as 1 | -1));
    if (depth < 1e-5) continue;
    const middle = dInner < depth;
    const back = 2 * (middle ? dInner : depth);
    const target: FoldVec2 = [q[0] - n[0] * back, q[1] - n[1] * back];
    const layers = middle ? 1 : 2;
    if (middle) under++;
    const at = layAt(target);
    if (!at) continue;
    placed.push([v, at.at.map((x, k) => x + at.normal[k]! * gap * layers) as V3]);
  }
  const strays = () => {
    // how far the lay strays from the cloth's own lengths: the worst edge, stretched or squeezed
    let worst = 1,
      worstAt: FoldVec2 = [0, 0];
    for (const t of tris)
      for (let k = 0; k < 3; k++) {
        const a = t[k]!,
          b = t[(k + 1) % 3]!;
        const rest = Math.hypot(uv[2 * a]! - uv[2 * b]!, uv[2 * a + 1]! - uv[2 * b + 1]!);
        if (rest < 1e-6) continue;
        const now = Math.hypot(...[0, 1, 2].map((i) => p[4 * a + i]! - p[4 * b + i]!));
        const r = Math.max(now / rest, rest / Math.max(now, 1e-9));
        if (r > worst) {
          worst = r;
          worstAt = flat(a);
        }
      }
    return { worst, worstAtMm: worstAt.map((x) => Math.round(1000 * x)) };
  };
  const before = strays();
  for (const [v, x] of placed) for (let k = 0; k < 3; k++) p[4 * v + k] = x[k]!;
  const after = strays();
  return { moved: placed.length, under, before: before.worst, ...after };
}

/** At rest: the seam the pleat is laid into (gap max and p95, mm), the pleat's cloth passing through
 * itself near the creases (edges through triangles), and each crease's turn at the seam and half way down. */
export function pleatMeasure(
  world: Float64Array,
  pack: Pick<Pack, 'uv' | 'indices'>,
  panels: readonly Panel[],
  seams: readonly { id?: string; pairs: readonly (readonly [number, number])[] }[],
  pleat: Readonly<{ panel: string; outer: readonly FoldVec2[]; inner: readonly FoldVec2[] }>,
) {
  const panel = panels.find(({ id }) => id === pleat.panel)!;
  const from = panel.vertexStart,
    to = from + panel.vertexCount;
  const { uv, indices } = pack;
  const flat = (v: number): FoldVec2 => [uv[2 * v]!, uv[2 * v + 1]!];
  const X = (v: number): V3 => [world[3 * v]!, world[3 * v + 1]!, world[3 * v + 2]!];
  const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const own = (v: number) => v >= from && v < to;
  // the seam: the one sewn nearest the visible crease's top
  const top = pleat.outer[1]!;
  let seam: (typeof seams)[number] | undefined,
    near = Infinity;
  for (const s of seams)
    for (const pair of s.pairs)
      for (const v of pair)
        if (own(v)) {
          const d = Math.hypot(flat(v)[0] - top[0], flat(v)[1] - top[1]);
          if (d < near) [near, seam] = [d, s];
        }
  const gaps = (seam?.pairs ?? [])
    .map(([a, b]) => 1000 * Math.hypot(...sub(X(a), X(b))))
    .sort((a, b) => a - b);
  const tris: [number, number, number][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const t: [number, number, number] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    if (t.every(own)) tris.push(t);
  }
  const centre = (t: readonly number[]) =>
    [0, 1].map(
      (k) => (flat(t[0]!)[k]! + flat(t[1]!)[k]! + flat(t[2]!)[k]!) / 3,
    ) as unknown as FoldVec2;
  const normal = (t: readonly number[]) => {
    const n = cross(sub(X(t[1]!), X(t[0]!)), sub(X(t[2]!), X(t[0]!)));
    const l = Math.hypot(...n) || 1;
    return n.map((x) => x / l) as V3;
  };
  // the crease's turn at a fraction down it: the cloth's normals 3-9 mm either side of it, 0 flat, 180 folded over
  const turnAt = (path: readonly FoldVec2[], f: number) => {
    let length = 0;
    for (let i = 1; i < path.length; i++)
      length += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
    let left = f * length,
      at: FoldVec2 = path[0]!,
      dir: FoldVec2 = [0, 1];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!,
        b = path[i]!,
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (left <= l || i === path.length - 1) {
        const t = Math.min(1, left / (l || 1));
        at = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        dir = [(b[0] - a[0]) / (l || 1), (b[1] - a[1]) / (l || 1)];
        break;
      }
      left -= l;
    }
    // a coarse mesh has no triangle that close: widen the window until both sides have one
    const side = (s: 1 | -1, w = 1): V3 | undefined => {
      const sum: V3 = [0, 0, 0];
      for (const t of tris) {
        const c = centre(t);
        const along = (c[0] - at[0]) * dir[0] + (c[1] - at[1]) * dir[1];
        const across = s * (-(c[0] - at[0]) * dir[1] + (c[1] - at[1]) * dir[0]);
        if (Math.abs(along) > 0.006 * w || across < 0.002 || across > 0.009 * w) continue;
        const n = normal(t);
        for (let k = 0; k < 3; k++) sum[k] += n[k]!;
      }
      const l = Math.hypot(...sum);
      return l ? (sum.map((x) => x / l) as V3) : w < 4 ? side(s, w * 2) : undefined;
    };
    const a = side(1),
      b = side(-1);
    return a && b
      ? Math.round((Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI)
      : NaN;
  };
  // edges of the pleat's cloth through its own triangles, within 40 mm of a crease
  const close = (v: number) =>
    Math.min(
      Math.abs(sideDistance(flat(v), pleat.outer, 1)),
      Math.abs(sideDistance(flat(v), pleat.inner, 1)),
    ) < 0.04;
  const zone = tris.filter((t) => t.some(close));
  const edges = new Map<number, [number, number]>();
  for (const t of zone)
    for (let k = 0; k < 3; k++) {
      const a = Math.min(t[k]!, t[(k + 1) % 3]!),
        b = Math.max(t[k]!, t[(k + 1) % 3]!);
      edges.set(a * 1e7 + b, [a, b]);
    }
  let through = 0;
  for (const [u, v] of edges.values()) {
    const A = X(u),
      D = sub(X(v), A);
    for (const t of zone) {
      if (t.includes(u) || t.includes(v)) continue;
      const t0 = X(t[0]),
        e1 = sub(X(t[1]), t0),
        e2 = sub(X(t[2]), t0);
      const h = cross(D, e2),
        det = dot(e1, h);
      if (Math.abs(det) < 1e-18) continue;
      const s = sub(A, t0),
        uu = dot(s, h) / det;
      if (uu < 0 || uu > 1) continue;
      const q = cross(s, e1),
        vv = dot(D, q) / det;
      if (vv < 0 || uu + vv > 1) continue;
      const tt = dot(e2, q) / det;
      if (tt > 0 && tt < 1) {
        through++;
        break;
      }
    }
  }
  let squeezed = 0;
  for (const [u, v] of edges.values()) {
    const rest = Math.hypot(flat(u)[0] - flat(v)[0], flat(u)[1] - flat(v)[1]);
    if (Math.hypot(...sub(X(u), X(v))) < 0.9 * rest) squeezed++;
  }
  const pick = (f: number) =>
    gaps.length ? gaps[Math.floor(f * (gaps.length - 1))]!.toFixed(2) : '-';
  return {
    seam: seam?.id ?? '?',
    seamMm: `max ${pick(1)} p95 ${pick(0.95)}`,
    through,
    squeezed,
    edges: edges.size,
    turn: `visible ${turnAt(pleat.outer, 0.05)}° at the seam, ${turnAt(pleat.outer, 0.5)}° half way; inner ${turnAt(pleat.inner, 0.05)}°, ${turnAt(pleat.inner, 0.5)}°`,
  };
}

/**
 * A piece sewn around its outline to another is carried by the outer layer.
 * Each follower vertex is tied to a point of the leader's surface by the
 * pattern mapping through their joining seams (as twoLayerPairs) and sits `gap` off it on the side it
 * started on. In the solve the follower is pinned and parked under the cloth, its own terms are off, and
 * its seams to other pieces (the neck) are moved onto the leader's vertex at the same pattern point, so no
 * layer of it can cross the leader. Its place is written back into each read world, for the picture.
 * Probe behind a flag; the core is not touched.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { affine } from './prepare-shirt';
import { withoutCandidates } from './vendor/cloth-gpu/src/package.js';

type Seam = { pairs: [number, number][] };
export type Follower = {
  follower: string;
  leader: string;
  /** per follower vertex (from its vertexStart): leader triangle and weights */
  ties: { v: number; tri: [number, number, number]; w: [number, number, number] }[];
  side: number;
  gap: number;
  /** pattern-mapping error of the joining seam pairs, mm (max) */
  seamErrorMm: number;
  /** follower vertices with no leader triangle under them (tied to the nearest leader vertex) */
  loose: number;
  moved: { terms: number; worstMm: number };
  off: number;
};

const READS: Record<number, number> = { 0: 3, 1: 4, 4: 2, 14: 4 };

export function followLayer(
  pack: any,
  seams: readonly Seam[],
  o: { follower: string; leader: string; gap: number },
): { pack: any; follower: Follower } | undefined {
  const uv: Float32Array = pack.uv,
    p: Float32Array = pack.positions,
    n: number = pack.n;
  const part = (id: string) => (pack.panels ?? []).find((q: any) => q.id === id);
  const F = part(o.follower),
    L = part(o.leader);
  if (!F || !L) return undefined;
  const inF = (v: number) => v >= F.vertexStart && v < F.vertexStart + F.vertexCount;
  const inL = (v: number) => v >= L.vertexStart && v < L.vertexStart + L.vertexCount;
  const joins: [number, number][] = [];
  for (const seam of seams)
    for (const [a, b] of seam.pairs)
      if (inF(a) && inL(b)) joins.push([a, b]);
      else if (inL(a) && inF(b)) joins.push([b, a]);
  if (joins.length < 3) return undefined;
  const map = affine(
    joins.map(([a, b]) => [
      [uv[2 * a]!, uv[2 * a + 1]!],
      [uv[2 * b]!, uv[2 * b + 1]!],
    ]),
  );
  if (!map) return undefined;
  let seamError = 0;
  for (const [a, b] of joins) {
    const q = map(uv[2 * a]!, uv[2 * a + 1]!);
    seamError = Math.max(seamError, Math.hypot(q[0] - uv[2 * b]!, q[1] - uv[2 * b + 1]!));
  }
  const tris: [number, number, number][] = [];
  for (let i = 0; i < pack.indices.length; i += 3)
    if (inL(pack.indices[i]))
      tris.push([pack.indices[i], pack.indices[i + 1], pack.indices[i + 2]]);
  // the leader point under each follower vertex: inside a triangle, else the nearest leader vertex
  let loose = 0;
  const ties: Follower['ties'] = [];
  const nearest = new Map<number, { u: number; d: number }>();
  for (let v = F.vertexStart; v < F.vertexStart + F.vertexCount; v++) {
    const q = map(uv[2 * v]!, uv[2 * v + 1]!);
    let tie: Follower['ties'][number] | undefined;
    for (const [a, b, c] of tris) {
      const det =
        (uv[2 * b]! - uv[2 * a]!) * (uv[2 * c + 1]! - uv[2 * a + 1]!) -
        (uv[2 * c]! - uv[2 * a]!) * (uv[2 * b + 1]! - uv[2 * a + 1]!);
      if (Math.abs(det) < 1e-18) continue;
      const s =
        ((q[0] - uv[2 * a]!) * (uv[2 * c + 1]! - uv[2 * a + 1]!) -
          (uv[2 * c]! - uv[2 * a]!) * (q[1] - uv[2 * a + 1]!)) /
        det;
      const r =
        ((uv[2 * b]! - uv[2 * a]!) * (q[1] - uv[2 * a + 1]!) -
          (q[0] - uv[2 * a]!) * (uv[2 * b + 1]! - uv[2 * a + 1]!)) /
        det;
      if (s >= -1e-6 && r >= -1e-6 && s + r <= 1 + 1e-6) {
        tie = { v, tri: [a, b, c], w: [1 - s - r, s, r] };
        break;
      }
    }
    let best = { u: L.vertexStart, d: Infinity };
    for (let u = L.vertexStart; u < L.vertexStart + L.vertexCount; u++) {
      const d = Math.hypot(uv[2 * u]! - q[0], uv[2 * u + 1]! - q[1]);
      if (d < best.d) best = { u, d };
    }
    nearest.set(v, best);
    if (!tie) {
      loose++;
      tie = { v, tri: [best.u, best.u, best.u], w: [1, 0, 0] };
    }
    ties.push(tie);
  }
  // which side of the leader the follower started on
  let side = 0;
  for (const t of ties) side += Math.sign(offNormal(p, t, t.v));
  side = Math.sign(side) || -1;
  // terms: the follower's seams to other pieces move onto the leader, everything else of it is off
  const u32 = new Uint32Array(pack.terms);
  let movedTerms = 0,
    worst = 0,
    off = 0;
  for (let t = 0; t < u32.length / 20; t++) {
    const kind = u32[20 * t + 4]!;
    if (kind >= 10 && kind <= 13) continue;
    const reads = kind === 2 ? u32[20 * t + 5]! : READS[kind] ?? Math.max(1, u32[20 * t + 5]!);
    const ids = [...u32.subarray(20 * t, 20 * t + reads)];
    if (!ids.some((v) => v < n && inF(v))) continue;
    const others = ids.filter((v) => v < n && !inF(v));
    if (kind === 2 && others.length && !others.some(inL)) {
      for (let j = 0; j < reads; j++) {
        const v = u32[20 * t + j]!;
        if (v >= n || !inF(v)) continue;
        const hit = nearest.get(v)!;
        u32[20 * t + j] = hit.u;
        worst = Math.max(worst, hit.d);
      }
      movedTerms++;
      continue;
    }
    u32[20 * t + 5] = 0;
    off++;
  }
  // pinned and parked a metre under the lowest cloth, laid out flat (no cloth reaches it)
  let low = Infinity;
  for (let v = 0; v < n; v++) if (!inF(v)) low = Math.min(low, p[4 * v + 1]!);
  for (let v = F.vertexStart; v < F.vertexStart + F.vertexCount; v++) {
    p[4 * v] = uv[2 * v]!;
    p[4 * v + 1] = low - 1;
    p[4 * v + 2] = uv[2 * v + 1]!;
    p[4 * v + 3] = 1;
  }
  // the incidence lists of the leader vertices that took over a seam, and the colouring over them
  relist(pack, u32);
  const follower: Follower = {
    follower: o.follower,
    leader: o.leader,
    ties,
    side,
    gap: o.gap,
    seamErrorMm: seamError * 1000,
    loose,
    moved: { terms: movedTerms, worstMm: worst * 1000 },
    off,
  };
  return { pack: withoutCandidates(pack), follower };
}

/** The follower's place in a read world (xyz per vertex, world): on the leader, `gap` off on its side. */
export function placeFollower(world: Float64Array | Float32Array, f: Follower) {
  for (const { v, tri, w } of f.ties) {
    const at = (k: number) => [0, 1, 2].map((a) => world[3 * tri[k]! + a]!);
    const [a, b, c] = [at(0), at(1), at(2)];
    const nrm = normal(a, b, c);
    for (let k = 0; k < 3; k++)
      world[3 * v + k] = w[0] * a[k]! + w[1] * b[k]! + w[2] * c[k]! + f.side * f.gap * nrm[k]!;
  }
}

function offNormal(p: Float32Array, t: Follower['ties'][number], v: number) {
  const at = (u: number) => [0, 1, 2].map((a) => p[4 * u + a]!);
  const [a, b, c] = [at(t.tri[0]), at(t.tri[1]), at(t.tri[2])];
  const nrm = normal(a, b, c);
  const x = at(v);
  let d = 0;
  for (let k = 0; k < 3; k++)
    d += (x[k]! - (t.w[0] * a[k]! + t.w[1] * b[k]! + t.w[2] * c[k]!)) * nrm[k]!;
  return d;
}

function normal(a: number[], b: number[], c: number[]) {
  const e = [0, 1, 2].map((k) => b[k]! - a[k]!),
    f = [0, 1, 2].map((k) => c[k]! - a[k]!);
  const nrm = [
    e[1]! * f[2]! - e[2]! * f[1]!,
    e[2]! * f[0]! - e[0]! * f[2]!,
    e[0]! * f[1]! - e[1]! * f[0]!,
  ];
  const l = Math.hypot(...nrm) || 1;
  return nrm.map((x) => x / l);
}

/** Rebuilds the main incidence lists from the terms as they now read (tails stay). */
function relist(pack: any, u32: Uint32Array) {
  const n: number = pack.n;
  const lists: number[][] = Array.from({ length: n }, () => []);
  const tails: number[][] = Array.from({ length: n }, (_, v) => [
    ...pack.incident.subarray(pack.ranges[4 * v + 2], pack.ranges[4 * v + 3]),
  ]);
  const inTail = new Set(tails.flat());
  for (let t = 0; t < u32.length / 20; t++) {
    if (inTail.has(t)) continue;
    const kind = u32[20 * t + 4]!;
    if (kind >= 10 && kind <= 13) continue;
    const reads = kind === 2 ? u32[20 * t + 5]! : READS[kind] ?? Math.max(1, u32[20 * t + 5]!);
    for (const v of new Set(u32.subarray(20 * t, 20 * t + reads))) if (v < n) lists[v]!.push(t);
  }
  const total = lists.reduce((s, l, v) => s + l.length + tails[v]!.length, 0);
  const incident = new Uint32Array(total),
    ranges = new Uint32Array(4 * n);
  let cursor = 0;
  for (let v = 0; v < n; v++) {
    ranges[4 * v] = cursor;
    incident.set(lists[v]!, cursor);
    cursor += lists[v]!.length;
    ranges[4 * v + 1] = ranges[4 * v + 2] = cursor;
    incident.set(tails[v]!, cursor);
    cursor += tails[v]!.length;
    ranges[4 * v + 3] = cursor;
  }
  pack.incident = incident;
  pack.ranges = ranges;
}

/**
 * The leader carries both plies: mass, stretch and bend of its own terms are the sum of the two layers of
 * cloth (the follower is the same cut of the same cloth), no stiffness of its own beyond that.
 */
export function carryBothPlies(pack: any, leader: string) {
  const L = (pack.panels ?? []).find((q: any) => q.id === leader);
  if (!L) return { terms: 0, vertices: 0 };
  const inL = (v: number) => v >= L.vertexStart && v < L.vertexStart + L.vertexCount;
  for (let v = L.vertexStart; v < L.vertexStart + L.vertexCount; v++) pack.masses[v] *= 2;
  const u32 = new Uint32Array(pack.terms),
    f32 = new Float32Array(pack.terms);
  let terms = 0;
  for (let t = 0; t < u32.length / 20; t++) {
    const kind = u32[20 * t + 4]!;
    if (kind !== 0 && kind !== 1) continue;
    const reads = READS[kind]!;
    if (![...u32.subarray(20 * t, 20 * t + reads)].every(inL)) continue;
    // stretch: its energy scale (a.w); bend: its weight (a.x)
    f32[20 * t + (kind === 0 ? 11 : 8)] *= 2;
    terms++;
  }
  return { terms, vertices: L.vertexCount };
}

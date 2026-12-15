// Add layer contacts to the packed solver scene. Keep the closure weights
// and per-piece bending terms that were compiled from the project.
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  freeVertices,
  placketPairsFromPattern,
  withLayerPairs,
} from './vendor/cloth-gpu/src/package.js';

import { Box3, Ray, Triangle, Vector3 } from 'three';
import type { LayerClosure, LayerRelation } from '../layer-order';
import { SELF_GAP } from './gpu-fit-shared';

type Fastening = LayerClosure & { top: string };

// The physical button stays on its original piece when the operator
// changes layer order. A garment can have several independent closures.
export function closurePanels(
  closures: readonly LayerClosure[],
  relations: readonly LayerRelation[],
) {
  return relations.flatMap((relation): Fastening[] => {
    if (relation.by !== 'closure') return [];
    const { over, under } = relation;
    const source = closures.find(
      ({ button, hole }) =>
        (button === under && hole === over) || (button === over && hole === under),
    );
    return source ? [{ ...source, top: over }] : [];
  });
}

type PanelRange = { id: string; vertexStart: number; vertexCount: number };
type LayerPair = { outerVertex: number; lowerTriangle: readonly number[]; side: number };
type Crossing = {
  key: string;
  outerVertex: number;
  lowerTriangle: [number, number, number];
} & ({ direction: Vector3; clearance?: number } | { side: number });

// A crossed edge can leave both its endpoints outside the other
// triangle. Use the actual moving surfaces, including open ends.
export function crossedEdges(
  positions: Float32Array,
  indices: Uint32Array,
  panels: readonly PanelRange[],
  layers: readonly LayerPair[],
  closures: readonly Fastening[],
  reach = 0,
) {
  return surfaceCrossings(
    positions,
    indices,
    panels,
    layers,
    closures.map(({ button, hole }) => [button, hole]),
    reach,
  );
}

// For a double layer the normal order is known on both charts only
// until a turn reverses it. The shared stitch itself closes to zero.
export function crossedPlies(
  positions: Float32Array,
  indices: Uint32Array,
  panels: readonly PanelRange[],
  layers: readonly LayerPair[],
  relations: readonly LayerRelation[],
  seams: readonly (readonly [number, number])[],
) {
  const pairs = relations.filter((r) => r.by === 'sewn-layers' && r.source === 'set' && !r.turned);
  if (!pairs.length) return [];
  const linked = new Map<number, Set<number>>();
  for (const [a, b] of seams) {
    if (!linked.has(a)) linked.set(a, new Set());
    if (!linked.has(b)) linked.set(b, new Set());
    linked.get(a)!.add(b);
    linked.get(b)!.add(a);
  }
  return surfaceCrossings(
    positions,
    indices,
    panels,
    layers,
    pairs.map(({ over, under }) => [over, under]),
    0,
    linked,
  );
}

// A fastening can turn the free margin through its own panel. In
// that case there is no prescribed layer order. Only separate actual
// intersections with an interior edge pair on opposite support planes.
export function crossedMargins(
  positions: Float32Array,
  indices: Uint32Array,
  panels: readonly PanelRange[],
  closures: readonly Fastening[],
) {
  const ids = new Set(closures.flatMap(({ button, hole }) => [button, hole]));
  return surfaceCrossings(
    positions,
    indices,
    panels,
    [],
    Array.from(ids, (id) => [id, id]),
    0,
    undefined,
    true,
  );
}

function surfaceCrossings(
  positions: Float32Array,
  indices: Uint32Array,
  panels: readonly PanelRange[],
  layers: readonly LayerPair[],
  pairs: readonly [string, string][],
  reach: number,
  linked?: ReadonlyMap<number, ReadonlySet<number>>,
  self = false,
) {
  const edges = new Map<string, Crossing>();
  const points = new Map<string, Crossing>();
  const on = (p: PanelRange, v: number) => v >= p.vertexStart && v < p.vertexStart + p.vertexCount;
  const point = (i: number) => new Vector3().fromArray(positions, 4 * i);
  const surface = (panel: PanelRange) => {
    const faces = [];
    for (let i = 0; i < indices.length; i += 3) {
      if (!on(panel, indices[i]!)) continue;
      const ids = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
      const p = ids.map(point);
      const triangle = new Triangle(p[0]!, p[1]!, p[2]!);
      const box = new Box3().setFromPoints(p).expandByScalar(reach / 2);
      faces.push({ ids, p, triangle, box });
    }
    return faces.sort((a, b) => a.box.min.y - b.box.min.y);
  };
  type Face = ReturnType<typeof surface>[number];
  const hit = new Vector3(),
    ray = new Ray();
  const crossesFace = (a: Face, b: Face) =>
    a.p.some((p, j) => {
      ray.origin.copy(p);
      const length = ray.direction.subVectors(a.p[(j + 1) % 3]!, p).length();
      ray.direction.normalize();
      const t = b.triangle;
      return (
        ray.intersectTriangle(t.a, t.b, t.c, false, hit) &&
        hit.distanceToSquared(p) > 0 &&
        hit.distanceToSquared(p) < length * length
      );
    });
  const ends = (face: Face) =>
    face.ids.map((v, j) => {
      const w = face.ids[(j + 1) % 3]!;
      return [Math.min(v, w), Math.max(v, w)] as const;
    });
  // A corner can pass through the middle of a face even when all
  // projected edge crossings have separated. Choose the shorter
  // normal displacement, without extending support beyond the face.
  const inside = (a: Face, b: Face, side: number) => {
    const normal = b.triangle.getNormal(new Vector3()).multiplyScalar(side);
    return a.p.flatMap((p, index) => {
      const depth = normal.dot(b.triangle.a.clone().sub(p));
      if (depth <= 0 || !b.triangle.containsPoint(p)) return [];
      const outerVertex = a.ids[index]!;
      const key = 'face/' + [outerVertex, ...b.ids].join('/');
      const lowerTriangle: [number, number, number] = [b.ids[0]!, b.ids[1]!, b.ids[2]!];
      return [{ depth, contact: { key, outerVertex, lowerTriangle, side } }];
    });
  };
  // Shortest separating translation supported by a pair of line
  // segments. Reject vertex contacts and axes that would leave the
  // opposite corner on the wrong side of either support plane.
  const separate = (a: Face, b: Face) => {
    let best: Crossing | undefined,
      depth = Infinity;
    for (const [i, j] of ends(a))
      for (const [k, l] of ends(b)) {
        const p = point(i),
          q = point(k),
          e = point(j).sub(p),
          f = point(l).sub(q);
        const axis = e.clone().cross(f);
        const den = axis.lengthSq();
        if (!den) continue;
        const d = q.clone().sub(p);
        const u = d.clone().cross(f).dot(axis) / den;
        const v = d.clone().cross(e).dot(axis) / den;
        if (!(u > 0 && u < 1 && v > 0 && v < 1)) continue;
        const distance = d.dot(axis.normalize());
        if (!distance || Math.abs(distance) >= depth) continue;
        axis.multiplyScalar(Math.sign(distance));
        const r = point(a.ids.find((t) => t !== i && t !== j)!);
        const s = point(b.ids.find((t) => t !== k && t !== l)!);
        if (r.sub(p).dot(axis) < 0 || s.sub(q).dot(axis) > 0) continue;
        depth = Math.abs(distance);
        const key = 'margin/' + [i, j, k, l].sort((x, y) => x - y).join('/');
        best = { key, outerVertex: i, lowerTriangle: [j, k, l], direction: axis };
      }
    return best;
  };
  for (const [firstId, secondId] of pairs) {
    const a = panels.find((p) => p.id === firstId),
      b = panels.find((p) => p.id === secondId);
    if (!a || !b) continue;
    if (self) {
      const faces = surface(a);
      for (let i = 0; i < faces.length; i++) {
        const left = faces[i]!;
        for (let j = i + 1; j < faces.length; j++) {
          const right = faces[j]!;
          if (right.box.min.y > left.box.max.y) break;
          if (!left.box.intersectsBox(right.box) || left.ids.some((v) => right.ids.includes(v)))
            continue;
          if (!crossesFace(left, right) && !crossesFace(right, left)) continue;
          const support = separate(left, right);
          if (support) edges.set(support.key, support);
        }
      }
      continue;
    }
    const side = (u: PanelRange, v: PanelRange) =>
      layers.find((l) => on(u, l.outerVertex) && on(v, l.lowerTriangle[0]!))?.side;
    const ab = side(a, b),
      ba = side(b, a);
    if (!ab || !ba) continue;
    const other = surface(b);
    let first = 0;
    for (const left of surface(a)) {
      while (first < other.length && other[first]!.box.max.y < left.box.min.y) first++;
      for (let z = first; z < other.length; z++) {
        const right = other[z]!;
        if (right.box.min.y > left.box.max.y) break;
        if (!left.box.intersectsBox(right.box)) continue;
        if (linked && left.ids.some((v) => right.ids.some((w) => linked.get(v)?.has(w)))) continue;
        if (!reach) {
          if (!(crossesFace(left, right) || crossesFace(right, left))) continue;
          const nearest = [...inside(left, right, ab), ...inside(right, left, ba)].sort(
            (x, y) => x.depth - y.depth,
          )[0]?.contact;
          if (nearest) points.set(nearest.key, nearest);
        }
        const direction = right.triangle
          .getNormal(new Vector3())
          .multiplyScalar(ab)
          .addScaledVector(left.triangle.getNormal(new Vector3()), -ba)
          .normalize();
        // Project to the shared tangent plane. A negative signed
        // separation at a crossing is a reversal of the layer order.
        for (const [i, j] of ends(left))
          for (const [k, l] of ends(right)) {
            const p = point(i),
              q = point(k),
              e = point(j).sub(p),
              f = point(l).sub(q);
            const axis = e.clone().cross(f);
            const den = direction.dot(axis);
            if (!den) continue;
            const d = q.sub(p);
            const u = d.clone().cross(f).dot(direction) / den;
            const v = d.clone().cross(e).dot(direction) / den;
            if (u < 0 || u > 1 || v < 0 || v > 1) continue;
            const distance = -d.dot(axis) / den;
            // Before a drag, protect the interior of nearby edges even
            // when all four endpoints have ample face clearance. Keep
            // their current normal gap if narrower than the fabric gap.
            if (reach) {
              if (!(distance > 0 && distance <= reach) || !u || !v || u === 1 || v === 1) continue;
            } else if (distance >= 0) continue;
            const key = [i, j, k, l].join('/');
            edges.set(key, {
              key,
              outerVertex: i,
              lowerTriangle: [j, k, l],
              direction,
              ...(reach ? { clearance: (distance * Math.abs(den)) / axis.length() } : {}),
            });
          }
      }
    }
  }
  // Resolve the common edge first. A large slide can carry what
  // looked like a pierced corner out of the triangle altogether.
  return [...edges.values(), ...points.values()];
}

// The self-contact search excludes one-ring neighbours. A fold can
// then close completely over its own hinge and block every move that
// would reverse the signed volume. Protect the two non-adjacent edges
// where their projections meet, while allowing them to slide apart.
export function hingeSupports(
  positions: Float32Array,
  terms: ArrayBuffer,
  panels: readonly PanelRange[],
  thickness: (panel: PanelRange) => number | undefined,
) {
  const words = new Uint32Array(terms);
  const values = new Float32Array(terms);
  const p = new Vector3(),
    q = new Vector3(),
    r = new Vector3(),
    s = new Vector3();
  const edge = new Vector3(),
    left = new Vector3(),
    right = new Vector3();
  const n = new Vector3(),
    m = new Vector3();
  const supports: Crossing[] = [];
  for (let o = 0; o < words.length; o += 20) {
    // Intentional folds have their own prescribed angle and support.
    if (words[o + 4] !== 1 || words[o + 5] !== 4 || values[o + 9] !== 0) continue;
    const a = words[o]!,
      b = words[o + 1]!,
      c = words[o + 2]!,
      d = words[o + 3]!;
    p.fromArray(positions, 4 * a);
    q.fromArray(positions, 4 * b);
    r.fromArray(positions, 4 * c);
    s.fromArray(positions, 4 * d);
    edge.subVectors(q, p);
    left.subVectors(r, p);
    right.subVectors(s, p);
    n.crossVectors(edge, left);
    m.crossVectors(right, edge);
    if (n.dot(m) >= 0) continue;
    const panel = panels.find((t) => a >= t.vertexStart && a < t.vertexStart + t.vertexCount);
    if (!panel) throw Error('missing hinge panel');
    const mm = thickness(panel);
    if (!mm || mm <= 0 || !Number.isFinite(mm)) throw Error('missing fabric thickness');
    const gap = mm / 1000;
    n.normalize();
    m.normalize();
    // Require both wings to lie within a cloth thickness of the
    // opposite plane. Short edges alone do not indicate a collapse.
    if (Math.max(Math.abs(n.dot(right)), Math.abs(m.dot(left))) >= gap) continue;
    const normal = n.clone().sub(m).normalize();
    for (const [i, j, first, second] of [
      [a, b, p, q],
      [b, a, q, p],
    ] as const) {
      const e = r.clone().sub(first),
        f = s.clone().sub(second);
      const axis = e.clone().cross(f);
      const den = normal.dot(axis);
      if (!den) continue;
      const delta = second.clone().sub(first);
      const u = delta.clone().cross(f).dot(normal) / den;
      const v = delta.clone().cross(e).dot(normal) / den;
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) continue;
      const sign = Math.sign(-delta.dot(axis) / den);
      if (!sign) continue;
      supports.push({
        key: 'hinge/' + o,
        outerVertex: i,
        lowerTriangle: [c, j, d],
        direction: normal.multiplyScalar(sign),
        clearance: gap,
      });
      break;
    }
  }
  return supports;
}

export function supportCrossings<
  T extends { terms: ArrayBuffer; termCount: number; layerPairs?: unknown[] },
>(pack: T, edges: Crossing[], pressure: ReturnType<typeof contactPressure>, gap: number): T {
  const next = withLayerPairs(pack, edges, { ...pressure, gap });
  next.layerPairs = pack.layerPairs;
  const words = new Uint32Array(next.terms);
  const values = new Float32Array(next.terms);
  edges.forEach((contact, i) => {
    const start = 20 * (pack.termCount + i);
    if ('direction' in contact) {
      words[start + 7] = 1;
      if (contact.clearance !== undefined) values[start + 8] = Math.min(gap, contact.clearance);
      contact.direction.toArray(values, start + 16);
    } else {
      values[start + 12] = 1;
      values[start + 15] = contact.side;
    }
  });
  return next;
}

type ShirtOptions = {
  layerReferenceMassKg?: number;
  fastenings?: readonly Fastening[];
  twoLayers?: readonly TwoLayers[];
  gap?: number;
  bend?: number;
};
export type TwoLayers = {
  /** Signed chart side specified by the operator when both layers bend together. */
  side?: 1 | -1;
  /** the piece that lies outside (away from the body) in the finished garment */
  outer: string;
  lower: string;
  seams: readonly { pairs: readonly (readonly [number, number])[] }[];
};
export function prepareShirt(pack: any, o: ShirtOptions = {}): any {
  let out = freeVertices(pack);
  const gap = o.gap ?? SELF_GAP;
  const massRef = o.layerReferenceMassKg ?? contactPressure(pack.masses).massRef;
  for (const pair of o.fastenings ?? []) out = placketAndButtons(out, pair, gap, massRef);
  for (const layers of o.twoLayers ?? []) out = twoLayerPairs(out, layers, gap, massRef);
  out.settings = { ...(out.settings ?? {}), bendScale: o.bend ?? 0.1 };
  return out;
}

const PAIR_STIFFNESS = 5000;
// The solver scales a vertex contact by its mass. Using the source
// mesh as the denominator keeps the total stiffness unchanged when
// the same fabric is subdivided. A measured calibration has priority.
export function contactPressure(
  masses?: ArrayLike<number>,
  source?: { sourceVertices?: number; layerReferenceMassKg?: number },
) {
  if (!masses?.length) throw Error('missing cloth mass for layer contact');
  const count = source?.sourceVertices ?? masses.length;
  if (!Number.isSafeInteger(count) || count < 1) throw Error('missing source vertex count');
  let mass = 0;
  for (let i = 0; i < masses.length; i++) {
    const value = masses[i]!;
    if (!(value >= 0)) throw Error('invalid cloth mass for layer contact');
    mass += value;
  }
  const massRef = source?.layerReferenceMassKg ?? mass / count;
  if (!(mass > 0) || !Number.isFinite(mass) || !Number.isFinite(massRef) || massRef <= 0)
    throw Error('missing cloth mass for layer contact');
  return { stiffness: PAIR_STIFFNESS, massRef };
}

/**
 * Two pieces sewn around their outline lie one over the other: every vertex of each piece is paired with
 * the other piece's triangle under it, both ways, as the placket's pairs. The seams that join the two carry
 * one pattern onto the other (a least-squares affine map from the seam pairs); vertices on those seams stay
 * with the seam alone. The outer piece's side comes from the start lay, where the package stacks them.
 */
function twoLayerPairs(
  pack: any,
  { outer, lower, seams, side: declared }: TwoLayers,
  gap: number,
  massRef: number,
): any {
  const uv = pack.uv,
    p = pack.positions;
  const part = (id: string) => (pack.panels ?? []).find((q: any) => q.id === id);
  const top = part(outer),
    bottom = part(lower);
  if (!top || !bottom) return pack;
  const inside = (q: any, v: number) => v >= q.vertexStart && v < q.vertexStart + q.vertexCount;
  const joins: [number, number][] = [];
  for (const seam of seams)
    for (const [a, b] of seam.pairs)
      if (inside(top, a) && inside(bottom, b)) joins.push([a, b]);
      else if (inside(bottom, a) && inside(top, b)) joins.push([b, a]);
  if (joins.length < 3) return pack;
  const sewn = new Set(joins.flat());
  const there = affine(
    joins.map(([a, b]) => [
      [uv[2 * a], uv[2 * a + 1]],
      [uv[2 * b], uv[2 * b + 1]],
    ]),
  );
  const back = affine(
    joins.map(([a, b]) => [
      [uv[2 * b], uv[2 * b + 1]],
      [uv[2 * a], uv[2 * a + 1]],
    ]),
  );
  if (!there || !back) return pack;
  const trianglesOf = (q: any) => {
    const list: number[][] = [];
    for (let i = 0; i < pack.indices.length; i += 3)
      if (inside(q, pack.indices[i])) list.push([...pack.indices.subarray(i, i + 3)]);
    return list;
  };
  const pairsOnto = (from: any, onto: any, map: (x: number, y: number) => [number, number]) => {
    const triangles = trianglesOf(onto).filter((t) => !t.every((v) => sewn.has(v)));
    const pairs: any[] = [];
    for (let v = from.vertexStart; v < from.vertexStart + from.vertexCount; v++) {
      if (sewn.has(v)) continue;
      const q = map(uv[2 * v], uv[2 * v + 1]);
      for (const [a, b, c] of triangles) {
        const det =
          (uv[2 * b] - uv[2 * a]) * (uv[2 * c + 1] - uv[2 * a + 1]) -
          (uv[2 * c] - uv[2 * a]) * (uv[2 * b + 1] - uv[2 * a + 1]);
        if (Math.abs(det) < 1e-18) continue;
        const u =
          ((q[0] - uv[2 * a]) * (uv[2 * c + 1] - uv[2 * a + 1]) -
            (uv[2 * c] - uv[2 * a]) * (q[1] - uv[2 * a + 1])) /
          det;
        const r =
          ((uv[2 * b] - uv[2 * a]) * (q[1] - uv[2 * a + 1]) -
            (q[0] - uv[2 * a]) * (uv[2 * b + 1] - uv[2 * a + 1])) /
          det;
        // the same reach past a triangle's edge as the placket's pairs (core placketPairsFromPattern)
        if (u >= -0.02 && r >= -0.02 && u + r <= 1.02) {
          pairs.push({ outerVertex: v, lowerTriangle: [a, b, c], weights: [1 - u - r, u, r] });
          break;
        }
      }
    }
    return pairs;
  };
  const forward = pairsOnto(top, bottom, there);
  const reverse = pairsOnto(bottom, top, back);
  // side: where the outer piece lies against the lower triangle's normal in the start lay
  const at = (v: number) => [p[4 * v], p[4 * v + 1], p[4 * v + 2]];
  let along = 0,
    against = 0;
  for (const {
    outerVertex,
    lowerTriangle: [a, b, c],
  } of forward) {
    const [A, B, C, O] = [at(a), at(b), at(c), at(outerVertex)];
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]],
      e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const s = n[0] * (O[0] - A[0]) + n[1] * (O[1] - A[1]) + n[2] * (O[2] - A[2]);
    if (s > 0) along++;
    else if (s < 0) against++;
  }
  if (!forward.length || (!declared && along === against)) return pack;
  const side = declared ?? (along > against ? 1 : -1);
  const kept = pack.layerPairs ?? [];
  let out = withLayerPairs(pack, forward, {
    gap,
    stiffness: PAIR_STIFFNESS,
    side,
    massRef,
  });
  const added = out.layerPairs;
  out = withLayerPairs(out, reverse, {
    gap,
    stiffness: PAIR_STIFFNESS,
    side: -side,
    massRef,
  });
  out.layerPairs = [...kept, ...added, ...out.layerPairs];
  console.info(
    `[gpufit] two layers ${outer} over ${lower}: ${forward.length} + ${reverse.length} pairs, side ${declared ? 'from pre-fold' : 'from the start lay'}`,
  );
  return out;
}

/** Least-squares affine map of 2D points, from [from, to] couples. */
export function affine(
  couples: number[][][],
): ((x: number, y: number) => [number, number]) | undefined {
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0],
    bx = [0, 0, 0],
    by = [0, 0, 0];
  for (const [[x, y], [tx, ty]] of couples) {
    const r = [x, y, 1];
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 3; k++) m[3 * j + k] += r[j] * r[k];
      bx[j] += r[j] * tx;
      by[j] += r[j] * ty;
    }
  }
  const solve = (b: number[]) => {
    const a = [0, 1, 2].map((i) => [m[3 * i], m[3 * i + 1], m[3 * i + 2], b[i]]);
    for (let i = 0; i < 3; i++) {
      let pivot = i;
      for (let j = i + 1; j < 3; j++) if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j;
      [a[i], a[pivot]] = [a[pivot], a[i]];
      if (Math.abs(a[i][i]) < 1e-18) return undefined;
      for (let j = 0; j < 3; j++)
        if (j !== i) {
          const f = a[j][i] / a[i][i];
          for (let k = i; k < 4; k++) a[j][k] -= f * a[i][k];
        }
    }
    return a.map((row, i) => row[3] / row[i]);
  };
  const [cx, cy] = [solve(bx), solve(by)];
  if (!cx || !cy) return undefined;
  return (x, y) => [cx[0] * x + cx[1] * y + cx[2], cy[0] * x + cy[1] * y + cy[2]];
}

function placketAndButtons(pack: any, fronts: Fastening, gap: number, massRef: number): any {
  const kept = pack.layerPairs ?? [];
  let out = pack;
  // the core holds the button piece over the buttonhole piece; the other order holds each list from the other side
  const file = placketPairsFromPattern(out, { outer: fronts.button, lower: fronts.hole });
  const weighed = (pair: any) => pair.weights.every((w: number) => w > -0.02 && w < 1.02);
  // the pattern's height of a closure end and of a pair's own vertex, along the button column (up = +)
  const panelOf = (id: string) => (out.panels ?? []).find((q: any) => q.id === id);
  const within = (q: any, v: number) =>
    q && v >= q.vertexStart && v < q.vertexStart + q.vertexCount;
  const closed: any[] = (out.manifest?.closures ?? out.closures ?? []).filter(
    (c: any) =>
      within(panelOf(fronts.button), c.a.vertices[0]) &&
      within(panelOf(fronts.hole), c.b.vertices[0]),
  );
  const uvAt = ({ vertices, weights }: any, k: number) =>
    vertices.reduce((sum: number, v: number, j: number) => sum + weights[j] * out.uv[2 * v + k], 0);
  const world = (c: any) =>
    c.a.vertices.reduce(
      (sum: number, v: number, j: number) => sum + c.a.weights[j] * out.positions[4 * v + 1],
      0,
    );
  const byHeight = [...closed].sort((a, b) => world(b) - world(a));
  const topOf = (end: 'a' | 'b') => {
    if (byHeight.length < 2 || world(byHeight[0]) === world(byHeight.at(-1))) return () => true;
    const [high, low] = [byHeight[0][end], byHeight.at(-1)[end]];
    const [x, y] = [uvAt(high, 0), uvAt(high, 1)];
    const dx = x - uvAt(low, 0),
      dy = y - uvAt(low, 1);
    // A closure inside a triangle transmits load to every corner with
    // positive weight, even across the end of the fastening line. Keep
    // contact there, while the unfastened margin beyond it stays free.
    const loaded = (point: { vertices: readonly number[]; weights: readonly number[] }) =>
      new Set(point.vertices.filter((_v, i) => point.weights[i]! > 0));
    const support = loaded(high);
    const opposite = loaded(byHeight[0][end === 'a' ? 'b' : 'a']);
    return ({ outerVertex, lowerTriangle }: Pick<LayerPair, 'outerVertex' | 'lowerTriangle'>) => {
      const k = outerVertex * 2;
      if ((out.uv[k] - x) * dx + (out.uv[k + 1] - y) * dy <= 0) return true;
      // Beyond the closure, its mate must share a loaded edge with
      // the contact face. A lone vertex can fan out to unrelated folds.
      return support.has(outerVertex) && lowerTriangle.filter((v) => opposite.has(v)).length >= 2;
    };
  };
  const [belowA, belowB] = [topOf('a'), topOf('b')];
  const ok = (pair: any) => weighed(pair) && belowA(pair);
  const okReverse = (pair: any) => weighed(pair) && belowB(pair);
  const pairs = file.pairs.filter(ok);
  if (!pairs.length) return out;
  const p = out.positions;
  let facing = 0;
  for (const {
    lowerTriangle: [a, b, c],
  } of pairs)
    facing +=
      (p[4 * b] - p[4 * a]) * (p[4 * c + 1] - p[4 * a + 1]) -
      (p[4 * b + 1] - p[4 * a + 1]) * (p[4 * c] - p[4 * a]);
  const side = (Math.sign(facing) || 1) * (fronts.top === fronts.hole ? -1 : 1);
  out = withLayerPairs(out, pairs, { gap, stiffness: PAIR_STIFFNESS, side, massRef });
  const forward = [...kept, ...out.layerPairs];
  if (file.reverse?.length) {
    out = withLayerPairs(out, file.reverse.filter(okReverse), {
      gap,
      stiffness: PAIR_STIFFNESS,
      side: -side,
      massRef,
    });
    out.layerPairs = [...forward, ...out.layerPairs];
  } else out.layerPairs = forward;
  return out;
}

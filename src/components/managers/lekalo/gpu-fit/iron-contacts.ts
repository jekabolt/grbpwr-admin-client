import { Box3, Triangle, Vector3 } from 'three';
import { regionTest, regionsOverlap, type LayerPress } from '../iron';

type Panel = { id: string; sourcePieceId?: string; vertexStart: number; vertexCount: number };
type Mesh = { positions: Float32Array; uv: Float32Array; indices: Uint32Array | number[] };
type Contact = {
  outerVertex: number;
  lowerTriangle: [number, number, number];
  height: number;
  anchor?: Vector3;
};

// A convex ridge or peak can be the closest point of the lower cloth
// even when neither adjacent face contains the perpendicular foot.
// Only support interior features. At a cut the upper ply may overhang.
function interiorFeatures(at: (v: number) => Vector3) {
  // A directed edge points to the third vertex of its incident
  // face. Duplicate directed edges have no unambiguous normal.
  const fans = new Map<number, Map<number, number | null>>();
  function connect(a: number, b: number, c: number) {
    const row = fans.get(a) ?? new Map<number, number | null>();
    row.set(b, row.has(b) ? null : c);
    fans.set(a, row);
  }
  function face(a: number, b: number, c: number) {
    connect(a, b, c);
    connect(b, c, a);
    connect(c, a, b);
  }
  function internal(a: number, b: number) {
    const left = fans.get(a)?.get(b),
      right = fans.get(b)?.get(a);
    return left != null && right != null && left !== right;
  }
  function closedRing(v: number, start: number) {
    const row = fans.get(v)!;
    let next = start;
    for (let i = 0; i < row.size; i++) {
      if (!internal(v, next)) return false;
      next = row.get(next)!;
      if (next === start) return i + 1 === row.size;
    }
    return false;
  }
  function anchor(
    ids: Contact['lowerTriangle'],
    tri: Triangle,
    p: Vector3,
    foot: Vector3,
    weights: Vector3,
  ) {
    const vertex = [tri.a, tri.b, tri.c].findIndex((p) => p.equals(foot));
    if (vertex >= 0) {
      if (!closedRing(ids[vertex]!, ids[(vertex + 1) % 3]!)) return;
      // A peak is the nearest point of the ring only when none of
      // its outgoing edges point towards the upper layer.
      const offset = p.clone().sub(foot);
      for (const other of fans.get(ids[vertex]!)!.keys())
        if (offset.dot(at(other).sub(foot)) > 0) return;
      return new Vector3().setComponent(vertex, 1);
    }
    // For a clamped point strictly between corners the opposite
    // barycentric coordinate vanishes (up to roundoff).
    const other = weights.toArray().indexOf(Math.min(weights.x, weights.y, weights.z));
    let u = (other + 1) % 3,
      v = (other + 2) % 3;
    if (!internal(ids[u]!, ids[v]!)) return;
    // Use the same endpoints in the same order on both sides.
    // Otherwise rounding in the two closest-point queries can pick
    // a different normal when the triangle corners are cycled.
    if (ids[u]! > ids[v]!) [u, v] = [v, u];
    const corners = [tri.a, tri.b, tri.c],
      start = corners[u]!;
    const edge = corners[v]!.clone().sub(start);
    const value = p.clone().sub(start).dot(edge) / edge.lengthSq();
    if (!(value > 0 && value < 1)) return;
    // A clamped point must be nearest on both incident faces.
    // Otherwise an unpainted part of the neighbouring face is
    // closer and the edge would pull sideways across the mask.
    const closest = start.clone().addScaledVector(edge, value);
    const offset = p.clone().sub(closest);
    const a = ids[u]!,
      b = ids[v]!;
    if (
      offset.dot(at(fans.get(a)!.get(b)!).sub(closest)) > 0 ||
      offset.dot(at(fans.get(b)!.get(a)!).sub(closest)) > 0
    )
      return;
    foot.copy(closest);
    return new Vector3().setComponent(u, 1 - value).setComponent(v, value);
  }
  return { face, anchor };
}

// Limit the press to the overlap of the two painted regions after the folds
// have been laid out. Membership on the lower layer is tested at the material
// projection. A triangle straddling a painted edge may be only partly inside.
export function ironContacts(
  mesh: Mesh,
  panels: readonly Panel[],
  press: LayerPress,
  thicknessMm: (panel: Panel) => number | undefined,
  // At placement, bind only plies within the contact search distance.
  reach?: number,
) {
  const upper = panels.find((p) => p.id === press.upper.pieceId),
    lower = panels.find((p) => p.id === press.lower.pieceId);
  if (!upper || !lower) throw Error('missing iron layer');
  if (regionsOverlap(press.upper, press.lower)) throw Error('separate iron areas');
  const top = thicknessMm(upper),
    base = thicknessMm(lower);
  if (!top || !base || top <= 0 || base <= 0 || !Number.isFinite(top + base))
    throw Error('missing fabric thickness');
  const height = (press.side * (top + base)) / 2000;
  const { indices, uv, positions } = mesh;
  const xy = (v: number) => ({ x: 1000 * uv[2 * v]!, y: 1000 * uv[2 * v + 1]! });
  const at = (v: number) => new Vector3().fromArray(positions, v * 4);
  const inUpper = regionTest(press.upper),
    inLower = regionTest(press.lower);
  const points = new Map<number, Vector3>();
  for (let v = upper.vertexStart; v < upper.vertexStart + upper.vertexCount; v++)
    if (inUpper(xy(v))) points.set(v, at(v));
  if (!points.size) throw Error('widen upper area');
  // Keep the nearest feature even if it is a free edge. A farther
  // face can belong to the opposite wall of a fold.
  const features = interiorFeatures(at);
  const triangles = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!;
    if (a < lower.vertexStart || a >= lower.vertexStart + lower.vertexCount) continue;
    const b = indices[i + 1]!,
      c = indices[i + 2]!;
    const tri = new Triangle(at(a), at(b), at(c));
    if (!tri.getArea()) continue;
    features.face(a, b, c);
    const bounds = new Box3().setFromPoints([tri.a, tri.b, tri.c]);
    const ids: Contact['lowerTriangle'] = [a, b, c];
    triangles.push({ a, b, c, tri, bounds, ids });
  }
  const outside = new Map<number, number>();
  const contacts = new Map<number, { distance: number; normalGap: number; pair?: Contact }>();
  const n = new Vector3(),
    nearest = new Vector3(),
    weight = new Vector3(),
    projected = new Vector3();
  for (const { a, b, c, tri, bounds, ids } of triangles) {
    tri.getNormal(n);
    const u = xy(a),
      v = xy(b),
      w = xy(c);
    for (const [vertex, p] of points) {
      if (vertex === a || vertex === b || vertex === c) continue;
      const prior = contacts.get(vertex);
      if (prior && bounds.clampPoint(p, nearest).distanceToSquared(p) > prior.distance) continue;
      tri.closestPointToPoint(p, nearest);
      if (!tri.getBarycoord(nearest, weight)) continue;
      const projection = tri.getBarycoord(p, projected);
      const inside = projection && Math.min(projection.x, projection.y, projection.z) >= 0;
      const anchor = inside ? undefined : features.anchor(ids, tri, p, nearest, weight);
      const distance = nearest.distanceToSquared(p);
      if (prior && distance > prior.distance) continue;
      if (anchor) weight.copy(anchor);
      const foot = {
        x: weight.x * u.x + weight.y * v.x + weight.z * w.x,
        y: weight.x * u.y + weight.y * v.y + weight.z * w.y,
      };
      if (!inLower(foot)) {
        // The entire other panel can occlude a farther painted face.
        // On one panel a different fold may intentionally lie closer.
        if (upper !== lower && distance < (outside.get(vertex) ?? Infinity))
          outside.set(vertex, distance);
        continue;
      }
      const normalGap = Math.abs(n.dot(p) - n.dot(nearest));
      // Prefer a perpendicular foot, then the face normal most
      // closely aligned with the separation at the common feature.
      if (prior && distance === prior.distance && prior.pair) {
        if (!prior.pair.anchor) continue;
        if (!inside && (!anchor || normalGap < prior.normalGap)) continue;
        if (anchor && normalGap === prior.normalGap) {
          const old = prior.pair.lowerTriangle;
          const first = Math.min(...ids.filter((i) => !old.includes(i)));
          if (first >= Math.min(...old.filter((i) => !ids.includes(i)))) continue;
        }
      }
      const pair = { outerVertex: vertex, lowerTriangle: ids, height, ...(anchor && { anchor }) };
      contacts.set(vertex, { distance, normalGap, ...((inside || anchor) && { pair }) });
    }
  }
  const pairs = Array.from(contacts.values()).flatMap(({ pair, distance }) =>
    pair && distance <= (outside.get(pair.outerVertex) ?? Infinity) ? [pair] : [],
  );
  if (press.beforePlay) {
    if (!(reach && reach > 0 && Number.isFinite(reach))) throw Error('missing contact distance');
    for (const { outerVertex, lowerTriangle } of pairs) {
      const row = contacts.get(outerVertex)!;
      if (row.distance > reach * reach) throw Error('align iron areas');
      const [a, b, c] = lowerTriangle;
      const normal = new Triangle(at(a), at(b), at(c)).getNormal(new Vector3());
      if (at(outerVertex).sub(at(a)).dot(normal) * press.side < 0) throw Error('check iron side');
    }
  }
  if (!pairs.length) throw Error('align iron areas');
  return pairs;
}

// A press replaces the normal contact clearance on its own patch.
// A point contacts a fan of adjacent triangles, from either side.
// Use the same neighbour test for permanent and per-step contacts.
export function syncPressGaps(terms: ArrayBuffer, before: number, contacts: readonly Contact[]) {
  const edges = new Map<number, Map<number, number>>();
  function connect(a: number, b: number, gap: number) {
    const row = edges.get(a) ?? new Map<number, number>();
    row.set(b, gap);
    edges.set(a, row);
  }
  for (const { outerVertex, lowerTriangle, height } of contacts) {
    for (const v of lowerTriangle) {
      connect(v, outerVertex, Math.abs(height));
      connect(outerVertex, v, Math.abs(height));
    }
  }
  const words = new Uint32Array(terms);
  const values = new Float32Array(terms);
  for (let t = 0; t < before; t++) {
    const o = 20 * t;
    // The overlap constraint over a fastening joins two triangles.
    // Only the two pressed plies change clearance. A solid disk has
    // no order flag and must retain its full support height.
    if (words[o + 4] === 16 && words[o + 5] === 6 && values[o + 15] === 1) {
      for (let i = 0; i < 3; i++) {
        const row = edges.get(words[o + i]!);
        if (!row) continue;
        const gap = row.get(words[o + 3]!) ?? row.get(words[o + 6]!) ?? row.get(words[o + 7]!);
        if (gap !== undefined) {
          values[o + 13] = gap;
          break;
        }
      }
      continue;
    }
    if (words[o + 4] !== 14 || !words[o + 5]) continue;
    const row = edges.get(words[o]!);
    if (!row) continue;
    const gap = row.get(words[o + 1]!) ?? row.get(words[o + 2]!) ?? row.get(words[o + 3]!);
    // Closing terms use a negative gap and the reversed face normal.
    // Preserve the sign if both halves of a fold support are present.
    if (gap !== undefined) values[o + 8] = values[o + 8]! < 0 ? -gap : gap;
  }
}

export function ironClearance(shader: string, start: number, count: number) {
  const marker = 'let f=tris[which[k]];';
  // A later press can be added after a press at placement. Reuse
  // the existing clearance variable and keep both material ranges.
  const declaration = 'var clearance = find.gap;';
  const existing = shader.includes(declaration);
  const i = shader.indexOf(existing ? declaration : marker);
  if (i < 0 || !count) return shader;
  const j = shader.indexOf('terms[slot+k]=term;', i);
  if (j < 0) throw Error('missing contact slot');
  return (
    shader.slice(0, i) +
    (existing ? declaration : marker + '\n            ' + declaration) +
    `
            for (var pairIndex = ${start}u; pairIndex < ${start + count}u; pairIndex++) {
                let pair = terms[pairIndex].ids;
                if (pair.x == v && (any(pair.yzw == vec3u(f.x)) ||
                    any(pair.yzw == vec3u(f.y)) || any(pair.yzw == vec3u(f.z)))) ||
                    (any(pair.yzw == vec3u(v)) && any(f.xyz == vec3u(pair.x))) {
                    clearance = terms[pairIndex].a.x;
                    break;
                }
            }` +
    (existing
      ? shader.slice(i + declaration.length, j)
      : shader.slice(i + marker.length, j).replaceAll('find.gap', 'clearance')) +
    shader.slice(j)
  );
}

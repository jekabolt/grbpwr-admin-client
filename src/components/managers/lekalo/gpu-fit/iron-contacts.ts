import { Triangle, Vector3 } from 'three';
import { regionTest, regionsOverlap, type LayerPress } from '../iron';

type Panel = { id: string; sourcePieceId?: string; vertexStart: number; vertexCount: number };
type Mesh = { positions: Float32Array; uv: Float32Array; indices: Uint32Array | number[] };
type Contact = { outerVertex: number; lowerTriangle: [number, number, number]; height: number };

// Limit the press to the overlap of the two painted regions after the folds
// have been laid out. Membership on the lower layer is tested at the material
// projection. A triangle straddling a painted edge may be only partly inside.
export function ironContacts(
  mesh: Mesh,
  panels: readonly Panel[],
  press: LayerPress,
  thicknessMm: (panel: Panel) => number | undefined,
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
  // A point can project onto the opposite wall of a fold while the
  // nearest surface is an edge. In that case there is no face to press.
  const contacts = new Map<number, { distance: number; pair?: Contact }>();
  const n = new Vector3(),
    nearest = new Vector3(),
    weight = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!,
      b = indices[i + 1]!,
      c = indices[i + 2]!;
    if (a < lower.vertexStart || a >= lower.vertexStart + lower.vertexCount) continue;
    const tri = new Triangle(at(a), at(b), at(c));
    tri.getNormal(n);
    if (!n.lengthSq()) continue;
    const u = xy(a),
      v = xy(b),
      w = xy(c);
    for (const [vertex, p] of points) {
      if (vertex === a || vertex === b || vertex === c) continue;
      tri.closestPointToPoint(p, nearest);
      const distance = nearest.distanceToSquared(p);
      const prior = contacts.get(vertex);
      if (prior && (distance > prior.distance || (distance === prior.distance && prior.pair)))
        continue;
      if (!tri.getBarycoord(nearest, weight)) continue;
      if (
        !inLower({
          x: weight.x * u.x + weight.y * v.x + weight.z * w.x,
          y: weight.x * u.y + weight.y * v.y + weight.z * w.y,
        })
      )
        continue;
      // Keep edge distances as blockers. A face term requires a real
      // perpendicular foot inside the triangle, not a clamped position.
      const inside = tri.getBarycoord(p, weight) && Math.min(weight.x, weight.y, weight.z) >= 0;
      contacts.set(vertex, {
        distance,
        ...(inside && { pair: { outerVertex: vertex, lowerTriangle: [a, b, c], height } }),
      });
    }
  }
  const pairs = Array.from(contacts.values()).flatMap(({ pair }) => (pair ? [pair] : []));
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
    if (words[o + 4] !== 14 || !words[o + 5]) continue;
    const row = edges.get(words[o]!);
    if (!row) continue;
    const gap = row.get(words[o + 1]!) ?? row.get(words[o + 2]!) ?? row.get(words[o + 3]!);
    if (gap !== undefined) values[o + 8] = gap;
  }
}

export function ironClearance(shader: string, start: number, count: number) {
  const marker = 'let f=tris[which[k]];';
  const i = shader.indexOf(marker);
  if (i < 0 || !count) return shader;
  const j = shader.indexOf('terms[slot+k]=term;', i);
  if (j < 0) throw Error('missing contact slot');
  return (
    shader.slice(0, i) +
    marker +
    `
            var clearance = find.gap;
            for (var pairIndex = ${start}u; pairIndex < ${start + count}u; pairIndex++) {
                let pair = terms[pairIndex].ids;
                if (pair.x == v && (any(pair.yzw == vec3u(f.x)) ||
                    any(pair.yzw == vec3u(f.y)) || any(pair.yzw == vec3u(f.z)))) ||
                    (any(pair.yzw == vec3u(v)) && any(f.xyz == vec3u(pair.x))) {
                    clearance = terms[pairIndex].a.x;
                    break;
                }
            }` +
    shader.slice(i + marker.length, j).replaceAll('find.gap', 'clearance') +
    shader.slice(j)
  );
}

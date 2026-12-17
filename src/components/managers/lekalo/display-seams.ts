import { MathUtils, Vector3 } from 'three';
import {
  planAssemblyWeld,
  type AssemblySeam,
  type ChartVertex,
  type UV,
} from './net-assembly-weld';
import { prepareDisplayLighting, prepareFoldLift, type DisplayFold } from './display-lighting';
import { layerInputFromScene, layerOrder, type LayerScene } from './layer-order';

type Cut = Readonly<{
  foldLines?: readonly DisplayFold[];
  triangles?: LayerScene['triangles'];
  vertices: readonly Readonly<{ flat: UV }>[];
  panels: readonly Readonly<{
    id: string;
    sourcePieceId?: string;
    vertexStart: number;
    vertexCount: number;
  }>[];
}>;
type Run = Readonly<{ from: number; to: number; path: readonly number[] }>;
type Triple = readonly [number, number, number];

/** The native cut already ends on the sewing line. Only subdivide its boundary where
 * the opposite chart contributes extra knots. Each new face keeps its source triangle. */
export function prepareSewnDisplay(
  cut: Cut,
  indices: Uint32Array,
  seams: readonly Pick<AssemblySeam, 'id' | 'operation' | 'pairs'>[],
  runs: readonly Run[],
  fastened: ReadonlySet<number> = new Set(),
  regions: readonly { triangleOffset: number; waistbandId?: string }[] = [],
) {
  const count = cut.vertices.length;
  const chart: ChartVertex[] = new Array(count);
  for (const { id, vertexStart, vertexCount } of cut.panels) {
    for (let i = vertexStart; i < vertexStart + vertexCount; i++)
      chart[i] = { panelId: id, flat: cut.vertices[i]!.flat, nativeEndpoint: i };
  }

  const paths = new Map(runs.map(({ from, to, path }) => [from * count + to, path]));
  const rail = (a: number, b: number) => ({
    points: [a, ...(paths.get(a * count + b) ?? []), b].map((v) => chart[v]!.flat),
  });
  const spans: AssemblySeam[] = [];
  for (const { id, operation, pairs } of seams) {
    for (let i = 1; i < pairs.length; i++) {
      const first = pairs[i - 1]!,
        last = pairs[i]!;
      const [a, b] = first,
        [c, d] = last;
      // At a pleat intake only the endpoints are sewn. Never collapse the folded fabric.
      if (a === c || b === d || a === b || c === d) continue;
      const same = chart[a]!.panelId === chart[b]!.panelId;
      if (same && (a === d || b === c)) continue;
      spans.push({
        id,
        operation,
        kind: same ? 'underarm' : 'assembly',
        pairs: [first, last],
        rails: { 0: { a: rail(a, c), b: rail(b, d) } },
      });
    }
  }
  const plan = planAssemblyWeld(chart, indices, chart, spans);
  const corners = plan.indices;
  const lighting = prepareDisplayLighting(plan.vertices, corners, cut.foldLines ?? []);
  const n = plan.vertices.length;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (v: number) => {
    while (parent[v] !== v) v = parent[v] = parent[parent[v]!]!;
    return v;
  };
  const joined = new Set<number>();
  for (const { a, b } of plan.joins) {
    parent[find(a)] = find(b);
    joined.add(a).add(b);
  }
  const groups = new Map<number, number[]>();
  for (const vertex of joined) {
    const root = find(vertex);
    const group = groups.get(root) ?? [];
    group.push(vertex);
    groups.set(root, group);
  }

  // A cut may carry more than one color. Follow the parent triangle through
  // subdivision, including every extra face introduced at a sewing station.
  const pieces = new Map(cut.panels.map(({ id, sourcePieceId }) => [id, sourcePieceId ?? id]));
  const ranges: {
    panelId: string;
    pieceId: string;
    triangleOffset: number;
    triangleCount: number;
    waistbandId?: string;
  }[] = [];
  let region = 0;
  for (const [i, parent] of plan.parentTriangle.entries()) {
    if (regions[region + 1]?.triangleOffset === parent) region++;
    const waistbandId = regions[region]?.waistbandId;
    const panelId = plan.vertices[corners[3 * i]!]!.panelId;
    const last = ranges[ranges.length - 1];
    if (last && last.panelId === panelId && last.waistbandId === waistbandId) last.triangleCount++;
    else
      ranges.push({
        panelId,
        pieceId: pieces.get(panelId)!,
        triangleOffset: i,
        triangleCount: 1,
        waistbandId,
      });
  }
  const flat = (v: number) => plan.vertices[v]!.flat;

  // Distances to up to three sewn edges, interpolated in the same chart as the fabric.
  // Require two distinct boundary edges with the same welded endpoints. This excludes
  // internal diagonals, uncaught folds and free edges passing through a seam junction.
  const edgeKey = (a: number, b: number) => Math.min(a, b) * n + Math.max(a, b);
  const boundary = new Map<number, number>();
  const nearClosure = new Set<number>();
  const next = (i: number) => (i % 3 === 2 ? i - 2 : i + 1);
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!,
      b = corners[next(i)]!;
    if (fastened.has(a)) {
      nearClosure
        .add(a)
        .add(b)
        .add(corners[next(next(i))]!);
    }
    if (!fastened.size && !joined.has(a) && !joined.has(b)) continue;
    const edge = edgeKey(a, b);
    boundary.set(edge, boundary.has(edge) ? -1 : i);
  }
  const common = new Map<number, number[]>();
  const closureEdges: [number, number][] = [];
  for (const i of boundary.values()) {
    if (i < 0) continue;
    const u = corners[i]!,
      v = corners[next(i)]!;
    if (!joined.has(u) && !joined.has(v) && (nearClosure.has(u) || nearClosure.has(v)))
      closureEdges.push([u, v]);
    if (!joined.has(u) || !joined.has(v)) continue;
    const a = find(corners[i]!),
      b = find(corners[next(i)]!);
    if (a === b) continue;
    const edge = edgeKey(a, b);
    const copies = common.get(edge) ?? [];
    copies.push(i);
    common.set(edge, copies);
  }

  // A sewn edge has a fixed winding even as the cloth passes through a
  // right angle. Backed pieces turn over onto themselves at their join,
  // so keep the two-sided shading rule there and at unpaired junctions.
  const backed = new Set<string>();
  if (cut.triangles) {
    const { vertices, triangles, panels } = cut;
    const order = layerOrder(layerInputFromScene({ vertices, triangles, panels, seams }));
    for (const { by, over, under } of order.relations)
      if (by === 'sewn-layers') backed.add(over).add(under);
    for (const { by, pieces } of order.refusals)
      if (by === 'sewn-layers') backed.add(pieces[0]).add(pieces[1]);
  }
  const winding = new Map<number, number>();
  for (const copies of common.values()) {
    if (copies.length !== 2) continue;
    const i = copies[0]!,
      j = copies[1]!;
    const a = corners[i]!,
      b = corners[next(i)]!;
    const c = corners[j]!,
      d = corners[next(j)]!;
    if (backed.has(plan.vertices[a]!.panelId) || backed.has(plan.vertices[c]!.panelId)) continue;
    // Edges traversed in the same direction have opposite face normals.
    const same = find(a) === find(c);
    winding.set(edgeKey(a, same ? c : d), same ? -1 : 1);
    winding.set(edgeKey(b, same ? d : c), same ? -1 : 1);
  }

  // Opposite corners of a multi-way join may have no edge in common.
  // Propagate winding through the intervening edges once, before draping.
  // Keep the two-sided fallback for disconnected or ambiguous layers.
  for (const group of groups.values()) {
    if (group.length < 3) continue;
    const signs = new Map<number, number>([[group[0]!, 1]]);
    let consistent = true;
    for (const [a, sign] of signs) {
      for (const b of group) {
        const step = winding.get(edgeKey(a, b));
        if (step === undefined) continue;
        const expected = sign * step;
        if (signs.has(b) && signs.get(b) !== expected) consistent = false;
        else signs.set(b, expected);
      }
    }
    if (consistent && signs.size === group.length)
      for (const [v, sign] of signs) winding.set(edgeKey(group[0]!, v), sign);
  }

  const seamDistancesM = new Float32Array(corners.length * 3).fill(1);
  const along = new Map<number, number[]>();
  for (const copies of common.values()) {
    if (copies.length < 2) continue;
    for (const i of copies) {
      const j = next(i),
        k = next(j);
      const a = corners[i]!,
        b = corners[j]!;
      const [x, y] = flat(a),
        [u, v] = flat(b),
        [s, t] = flat(corners[k]!);
      const length = Math.hypot(u - x, v - y);
      if (!length) continue;
      const axis = k % 3;
      seamDistancesM[i * 3 + axis] = seamDistancesM[j * 3 + axis] = 0;
      seamDistancesM[k * 3 + axis] = Math.abs((s - x) * (v - y) - (t - y) * (u - x)) / length;
      along.set(a, [...(along.get(a) ?? []), b]);
      along.set(b, [...(along.get(b) ?? []), a]);
    }
  }

  // Inside a fan, some triangles touch the seam at a single knot. Extend
  // its distance field across those corners too, otherwise a magnified
  // thread has a notch at every change of triangle. Never extend a loose end.
  for (const [i, vertex] of corners.entries()) {
    const adjacent = along.get(vertex);
    if (!adjacent || adjacent.length < 2) continue;
    const j = next(i),
      k = next(j);
    // Either neighbouring edge already carries this knot, or both slots
    // are free. The opposite edge keeps its own slot even at a junction.
    if (seamDistancesM[i * 3 + (j % 3)] === 0 || seamDistancesM[i * 3 + (k % 3)] === 0) continue;
    const [x, y] = flat(vertex);
    const axis = j % 3;
    seamDistancesM[i * 3 + axis] = 0;
    for (const other of [j, k]) {
      const [u, v] = flat(corners[other]!);
      const dx = u - x,
        dy = v - y;
      let distance = Math.hypot(dx, dy);
      for (const neighbour of adjacent) {
        const [s, t] = flat(neighbour);
        const a = s - x,
          b = t - y;
        const projection = Math.min(1, Math.max(0, (a * dx + b * dy) / (a * a + b * b)));
        const gap = Math.hypot(dx - a * projection, dy - b * projection);
        if (gap > 0) distance = Math.min(distance, gap);
      }
      seamDistancesM[other * 3 + axis] = distance;
    }
  }

  function sourceHit(offset: number, picked: Triple) {
    const start = plan.parentTriangle[offset / 3]! * 3;
    const vertices: Triple = [indices[start]!, indices[start + 1]!, indices[start + 2]!];
    const weights: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const vertex = corners[offset + i]!;
      const blend = plan.generated[vertex - count];
      if (!blend) weights[vertices.indexOf(vertex)]! += picked[i]!;
      else
        for (const [j, v] of blend.vertices.entries())
          weights[vertices.indexOf(v)]! += blend.weights[j]! * picked[i]!;
    }
    return { vertices, weights };
  }

  function expand(read: (v: number, axis: number) => number) {
    const buffer = new Float32Array(3 * n);
    for (let v = 0; v < count; v++) for (let k = 0; k < 3; k++) buffer[3 * v + k] = read(v, k);
    for (const [j, { vertices, weights }] of plan.generated.entries())
      for (let k = 0; k < 3; k++)
        buffer[3 * (count + j) + k] = vertices.reduce(
          (sum, v, i) => sum + weights[i]! * buffer[3 * v + k]!,
          0,
        );
    return buffer;
  }

  // The maximum gap can rebound as the sewn garment starts to drape.
  // Once joined, the cut stays joined for this run. A new layout or cut
  // creates a new display. Zippers are never part of these permanent joins.
  let sewn = false;
  function draw(
    position: (v: number, axis: number) => number,
    normal: (v: number, axis: number) => number,
    closeSeams: boolean,
  ) {
    sewn ||= closeSeams;
    const positions = expand(position);
    const normals = lighting.smooth(positions, expand(normal));
    if (sewn) {
      const original = normals.slice();
      for (const [v, neighbours] of along) {
        for (let k = 0; k < 3; k++) {
          const sum = neighbours.reduce((s, u) => s + original[u * 3 + k]!, 0);
          normals[v * 3 + k] = (original[v * 3 + k]! + sum / neighbours.length) / 2;
        }
      }
    }
    if (sewn)
      for (const group of groups.values()) {
        // Reversed chart winding needs the opposite sign for the same two-sided lighting.
        const ref = group[0]! * 3;
        const center = [0, 0, 0],
          shared = [0, 0, 0];
        const signs = group.map((v) => {
          let dot = 0;
          for (let k = 0; k < 3; k++) dot += normals[ref + k]! * normals[3 * v + k]!;
          const sign =
            v === group[0] ? 1 : winding.get(edgeKey(group[0]!, v)) ?? (dot < 0 ? -1 : 1);
          for (let k = 0; k < 3; k++) {
            center[k]! += positions[3 * v + k]! / group.length;
            shared[k]! += sign * normals[3 * v + k]!;
          }
          return sign;
        });
        const length = Math.hypot(...shared);
        for (const [i, v] of group.entries())
          for (let k = 0; k < 3; k++) {
            positions[3 * v + k] = center[k]!;
            if (length) normals[3 * v + k] = (signs[i]! * shared[k]!) / length;
          }
      }
    // The centroid supporting a split triangle has no separate lighting sample.
    // Interpolate from the joined corners so it cannot produce a radial highlight.
    if (sewn)
      for (const [i, { vertices, weights }] of plan.generated.entries()) {
        if (vertices.length !== 3) continue;
        for (let k = 0; k < 3; k++)
          normals[3 * (count + i) + k] = vertices.reduce(
            (sum, v, j) => sum + weights[j]! * normals[v * 3 + k]!,
            0,
          );
      }
    return {
      positions,
      normals,
      normalCorners: lighting.slots,
      seamDistancesM: sewn ? seamDistancesM : undefined,
    };
  }

  // Don't let the display offset pull a folded placket apart. Where the offset
  // varies by more than the fabric thickness along a free cut, reduce it at
  // both ends. Agreeing offsets (flat overlap) are left exactly as they are.
  function limitEdgeLift(
    normals: Float32Array,
    side: Float32Array,
    offset: number,
    thickness: number,
  ) {
    if (!offset || !(thickness > 0) || !closureEdges.length) return;
    const limits = new Map<number, number>();
    for (const [a, b] of closureEdges) {
      let deltaSq = 0;
      for (let i = 0; i < 3; i++)
        deltaSq += (normals[a * 3 + i]! * side[a]! - normals[b * 3 + i]! * side[b]!) ** 2;
      const divergence = Math.abs(offset) * Math.sqrt(deltaSq);
      if (divergence <= thickness) continue;
      const limit = thickness / divergence;
      limits.set(a, Math.min(limits.get(a) ?? 1, limit));
      limits.set(b, Math.min(limits.get(b) ?? 1, limit));
    }
    for (const [v, factor] of limits) side[v]! *= factor;
  }

  // A cut edge can fold right back near a fastening. Lifting its inner
  // neighbours can push them through the return even if the edge stays put.
  // Cache only hinges next to a seam, with one endpoint on the free rim.
  const returns: { a: number; b: number; c: number; d: number; inside: number[] }[] = [];
  if (nearClosure.size) {
    const rim = new Set<number>();
    for (const i of boundary.values()) if (i >= 0) rim.add(corners[i]!).add(corners[next(i)]!);
    const opposite = new Map<number, number>();
    for (const [i, a] of corners.entries()) {
      const b = corners[next(i)]!;
      if (!nearClosure.has(a) && !nearClosure.has(b)) continue;
      if (rim.has(a) === rim.has(b) || joined.has(a) || joined.has(b)) continue;
      const c = corners[next(next(i))]!,
        key = edgeKey(a, b),
        d = opposite.get(key);
      if (d === undefined) {
        opposite.set(key, c);
        continue;
      }
      if (!joined.has(c) && !joined.has(d)) continue;
      const patch = [a, b, c, d];
      if (patch.some((v) => v >= count || lighting.crease.has(v))) continue;
      const inside = patch.filter((v) => !rim.has(v) && !joined.has(v) && !fastened.has(v));
      if (inside.length) returns.push({ a, b, c, d, inside });
    }
  }

  // Three or more plies meeting along one edge can pull the display
  // offset in different directions at adjacent stations. Keep only the
  // original sewn edges away from authored creases and fasteners.
  const fixed = (k: number) => k >= count || lighting.crease.has(k) || nearClosure.has(k);
  const candidates: { a: number[]; b: number[]; length: number }[] = [];
  for (const copies of common.values()) {
    if (copies.length < 3) continue;
    const i = copies[0]!;
    const a = groups.get(find(corners[i]!))!,
      b = groups.get(find(corners[next(i)]!))!;
    if ([...a, ...b].some(fixed)) continue;
    const length = Math.min(
      ...copies.map((index) => {
        const [x, y] = flat(corners[index]!),
          [u, v] = flat(corners[next(index)]!);
        return Math.hypot(u - x, v - y);
      }),
    );
    if (length) candidates.push({ a, b, length });
  }
  // Pair in the flat chart once so a moving station cannot switch neighbours.
  const paired = new Set<number[]>();
  const stacked = candidates
    .sort((a, b) => a.length - b.length)
    .filter(({ a, b }) => {
      if (paired.has(a) || paired.has(b)) return false;
      paired.add(a).add(b);
      return true;
    });

  // A lining can leave a junction beside a seam that continues through
  // two other plies. Compare only the very next points on those two rims.
  const junctions: { root: number[]; seam: number[]; free: number }[] = [];
  for (const i of boundary.values()) {
    if (i < 0) continue;
    const a = corners[i]!,
      b = corners[next(i)]!;
    if (joined.has(a) === joined.has(b)) continue;
    const tip = joined.has(a) ? a : b,
      free = tip === a ? b : a;
    const root = groups.get(find(tip))!;
    if (root.length < 3 || root.some((k) => k >= count)) continue;
    const adjacent = new Set(root.flatMap((k) => along.get(k) ?? []).map(find));
    for (const nextRoot of adjacent) {
      const seam = groups.get(nextRoot)!;
      if (seam === root || paired.has(seam) || [...seam, free].some(fixed)) continue;
      junctions.push({ root, seam, free });
    }
  }

  function limitSeamStretch(
    positions: Float32Array,
    original: Float32Array,
    reach: number,
    nearest: (x: number, y: number, z: number) => readonly number[] | undefined,
    raise?: Float32Array,
  ) {
    if (!sewn || (!stacked.length && !junctions.length && !returns.length) || !reach) return;
    const read = (v: number) => new Vector3().fromArray(original, 3 * v);
    const center = (group: number[]) =>
      group.reduce((p, v) => p.add(read(v)), new Vector3()).divideScalar(group.length);
    // If the normal offsets would reverse the order of nearly aligned
    // rims, ease both offsets back to the actual cloth. Never join the rims.
    const drawn = (v: number) => new Vector3().fromArray(positions, 3 * v);
    if (returns.length) {
      const limits = new Map<number, number>();
      for (const { a, b, c, d, inside } of returns) {
        const pivot = read(a),
          axis = read(b).sub(pivot);
        const first = read(c).sub(pivot).cross(axis).normalize();
        const second = axis.cross(read(d).sub(pivot)).normalize();
        // Fade only at a nearly closed turn (154 to 169 degrees).
        const retain = MathUtils.smoothstep(first.dot(second), -0.98, -0.9);
        if (retain < 1) for (const v of inside) limits.set(v, Math.min(retain, limits.get(v) ?? 1));
      }
      for (const [v, retain] of limits) {
        if (raise?.[v]) continue;
        const cloth = read(v),
          end = drawn(v),
          nearestPoint = nearest(end.x, end.y, end.z);
        if (!nearestPoint) continue;
        const body = new Vector3().fromArray(nearestPoint);
        const distance = cloth.distanceTo(body);
        if (distance > end.distanceTo(body)) continue;
        const reduce = (1 - retain) * MathUtils.smoothstep(distance, reach, 2 * reach);
        end.lerp(cloth, reduce).toArray(positions, 3 * v);
      }
    }
    for (const { root, seam, free } of junctions) {
      if (raise && (raise[free] || seam.some((i) => raise[i]))) continue;
      const p = center(seam),
        q = read(free),
        gap = p.clone().sub(q);
      const distance = gap.length();
      if (!distance || distance >= reach) continue;
      const left = drawn(seam[0]!),
        right = drawn(free);
      const remaining = left.clone().sub(right).dot(gap) / gap.lengthSq();
      if (remaining >= 0.5) continue;
      const origin = center(root);
      const alignment = p.clone().sub(origin).normalize().dot(q.clone().sub(origin).normalize());
      const amount =
        (1 - MathUtils.smoothstep(remaining, 0, 0.5)) *
        (1 - MathUtils.smoothstep(distance / reach, 0.5, 1)) *
        MathUtils.smoothstep(distance / reach, 0, 0.2) *
        MathUtils.smoothstep(alignment, 0.9, 0.98);
      if (!amount) continue;
      const safe = (start: Vector3, end: Vector3) => {
        const ref = nearest(end.x, end.y, end.z);
        if (!ref) return false;
        const body = new Vector3().fromArray(ref);
        return start.distanceToSquared(body) <= end.distanceToSquared(body);
      };
      if (
        !safe(p, left) ||
        !safe(q, right) ||
        seam.some((k) => p.distanceToSquared(read(k)) > left.distanceToSquared(read(k)))
      )
        continue;
      left.lerp(p, amount);
      for (const k of seam) left.toArray(positions, 3 * k);
      right.lerp(q, amount).toArray(positions, 3 * free);
    }

    for (const { a, b, length } of stacked) {
      if (length > reach) break;
      if (raise && (a.some((i) => raise[i]) || b.some((i) => raise[i]))) continue;
      const p = center(a),
        q = center(b);
      const gap = p.distanceTo(q);
      if (gap < length / 4 || gap > 2 * length) continue;
      const left = new Vector3().fromArray(positions, 3 * a[0]!);
      const right = new Vector3().fromArray(positions, 3 * b[0]!);
      const u = left.clone().sub(p),
        v = right.clone().sub(q);
      if (u.dot(v) <= 0) continue;
      const blend = MathUtils.smoothstep(u.distanceTo(v) / gap, 0.5, 1);
      if (!blend) continue;
      const shared = u.clone().lerp(v, 0.5).normalize();
      const ends = [
        [a, p, left],
        [b, q, right],
      ] as const;
      let spread = 0,
        scale = Math.min(u.length(), v.length());
      for (const [group, start, end] of ends) {
        const body = nearest(end.x, end.y, end.z);
        if (!body) {
          scale = 0;
          break;
        }
        // Keep the new point within its old distance of both the mannequin
        // and each physical vertex. Intersect the ray with those spheres.
        const bound = (ref: Vector3) => {
          const along = start.clone().sub(ref).dot(shared);
          const margin = end.distanceToSquared(ref) - start.distanceToSquared(ref);
          scale = Math.min(scale, margin > 0 ? Math.sqrt(along * along + margin) - along : 0);
        };
        bound(new Vector3().fromArray(body));
        for (const k of group) {
          const ref = read(k);
          spread = Math.max(spread, start.distanceTo(ref));
          bound(ref);
        }
      }
      // Wait until each station is substantially tighter than its spacing.
      const amount = blend * (1 - MathUtils.smoothstep(spread / length, 0.25, 0.5));
      if (!amount || !(scale > 0)) continue;
      for (const [group, start, end] of ends) {
        end.lerp(start.addScaledVector(shared, scale), amount);
        for (const k of group) end.toArray(positions, 3 * k);
      }
    }
  }

  const foldLift = prepareFoldLift(count, indices, lighting.crease);
  return {
    corners,
    ranges,
    flat,
    physicalFlat: flat,
    draw,
    sourceHit,
    groups,
    limitEdgeLift,
    limitSeamStretch,
    foldLift,
  };
}

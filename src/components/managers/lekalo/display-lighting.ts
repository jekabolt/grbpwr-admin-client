import type { ChartVertex, UV } from './net-assembly-weld';

export type DisplayFold = Readonly<{
  panels: readonly string[];
  path: readonly UV[];
  angle: number;
}>;

// Two creases can converge to less than one face apart. A centre just
// inside the narrowing strip can then give one triangle a third lighting
// region all to itself. Continue both neighbours across its tip, keeping
// the crease along the base and the original offset stencil unchanged.
function connectFoldTipNormals(
  fan: readonly number[][],
  corners: Uint32Array,
  split: ReadonlySet<number>,
  slots: Uint32Array,
) {
  const next = (i: number) => (i % 3 === 2 ? i - 2 : i + 1);
  const prev = (i: number) => (i % 3 === 0 ? i + 2 : i - 1);
  const junctions = new Set(
    [...split].filter((v) => new Set(fan[v]!.map((i) => slots[i])).size === 3),
  );
  const join = (i: number, source: number) => {
    const v = corners[i]!;
    slots[i] = slots[source]!;
    // Keep the first normal addressable by the original vertex.
    if (fan[v]!.every((j) => slots[j] !== v)) {
      const slot = slots[i];
      for (const j of fan[v]!) if (slots[j] === slot) slots[j] = v;
    }
  };
  if (junctions.size < 2) return;
  for (const v of split) {
    if (junctions.has(v)) continue;
    for (const i of fan[v]!) {
      const a = next(i),
        b = prev(i);
      if (!junctions.has(corners[a]!) || !junctions.has(corners[b]!)) continue;
      // The two flanks must already agree at the tip.
      const left = fan[v]!.find((j) => corners[prev(j)] === corners[a]);
      const right = fan[v]!.find((j) => corners[next(j)] === corners[b]);
      if (
        left === undefined ||
        right === undefined ||
        slots[left] !== slots[right] ||
        slots[i] === slots[left]
      )
        continue;
      // Leave both ends distinct from the face across the continuous fold.
      const base = fan[corners[a]!]!.find((j) => corners[prev(j)] === corners[b]);
      if (base === undefined || slots[base] === slots[a] || slots[prev(base)] === slots[b])
        continue;
      if (slots[base] === slots[prev(left)] || slots[prev(base)] === slots[next(right)]) continue;
      join(i, left);
      join(a, prev(left));
      join(b, next(right));
    }
  }
}

// A short edge between two large triangles can compress a whole change
// of light into a hairline. Limit this to isolated edges inside a panel,
// keeping the crease fans, boundary normals and all positions intact.
function shortEdgeLighting(
  chart: readonly ChartVertex[],
  fan: readonly number[][],
  neighbours: readonly number[][],
  split: ReadonlySet<number>,
) {
  const distance = (a: number, b: number) => {
    const [x, y] = chart[a]!.flat,
      [u, v] = chart[b]!.flat;
    return Math.hypot(u - x, v - y);
  };
  // A closed fan has as many neighbours as incident triangles.
  const spans = chart.map(({ panelId }, v) => {
    const ring = neighbours[v]!;
    if (
      !ring.length ||
      ring.length !== fan[v]!.length ||
      split.has(v) ||
      ring.some((u) => chart[u]?.panelId !== panelId || split.has(u))
    )
      return 0;
    return ring.reduce((sum, u) => sum + distance(v, u), 0) / ring.length;
  });
  const cutoff = 1 / 8;
  const mate = spans.map((span, v) => {
    if (!span) return -1;
    const short = neighbours[v]!.filter((u) => distance(v, u) < cutoff * Math.min(span, spans[u]!));
    return short.length === 1 ? short[0]! : -1;
  });
  const fade = (x: number) => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };
  const pairs: { a: number; b: number; mix: number }[] = [];
  for (const [v, u] of mate.entries()) {
    if (u <= v || mate[u] !== v) continue;
    const ratio = distance(v, u) / Math.min(spans[v]!, spans[u]!);
    pairs.push({ a: v * 3, b: u * 3, mix: 0.5 * (1 - ratio) * fade(3 * (1 - ratio / cutoff)) });
  }
  return (normals: Float32Array) => {
    for (const { a, b, mix } of pairs) {
      // Let a sharp turn in the cloth keep its full contrast.
      const dot =
        normals[a]! * normals[b]! +
        normals[a + 1]! * normals[b + 1]! +
        normals[a + 2]! * normals[b + 2]!;
      const w = mix * fade((dot - 0.4) / 0.4);
      if (!w) continue;
      for (let k = 0; k < 3; k++) {
        const d = (normals[a + k]! - normals[b + k]!) * w;
        normals[a + k]! -= d;
        normals[b + k]! += d;
      }
      for (const i of [a, b]) {
        const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
        for (let k = 0; k < 3; k++) normals[i + k]! /= length;
      }
    }
  };
}

// A drawn crease need not follow mesh edges. Split only the NORMAL fan where its
// incident triangle centres straddle the nearest finite part of an authored line.
// Both sides keep the exact same position and original triangle attachment.
export function prepareDisplayLighting(
  chart: readonly ChartVertex[],
  corners: Uint32Array,
  folds: readonly DisplayFold[],
) {
  const size = chart.length;
  const fan = Array.from({ length: size }, () => [] as number[]);
  const centres = new Float64Array((corners.length / 3) * 2);
  for (const [i, v] of corners.entries()) {
    fan[v]!.push(i);
    const at = Math.floor(i / 3) * 2;
    centres[at]! += chart[v]!.flat[0] / 3;
    centres[at + 1]! += chart[v]!.flat[1] / 3;
  }
  const slots = corners.slice();
  let total = size;
  const split = new Set<number>();
  const origins = new Map<string, [number, number]>();
  if (folds.some(({ panels }) => panels.length > 1)) {
    for (const {
      panelId,
      flat: [x, y],
    } of chart) {
      const origin = origins.get(panelId);
      if (origin) {
        origin[0] = Math.min(origin[0], x);
        origin[1] = Math.min(origin[1], y);
      } else origins.set(panelId, [x, y]);
    }
  }
  for (const { panels, path, angle } of folds) {
    if (!angle || path.length < 2) continue;
    const home = origins.get(panels[0]!);
    for (const [v, { panelId, flat }] of chart.entries()) {
      if (!panels.includes(panelId) || fan[v]!.length < 2) continue;
      // The guide belongs to the first ply. Each additional ply has the
      // same chart relative to its own lower corner.
      const origin = origins.get(panelId);
      const dx0 = origin && home ? origin[0] - home[0] : 0;
      const dy0 = origin && home ? origin[1] - home[1] : 0;
      const x = flat[0] - dx0,
        y = flat[1] - dy0;
      let best = Infinity,
        nx = 0,
        ny = 0,
        offset = 0;
      for (let j = 1; j < path.length; j++) {
        const [a, b] = path[j - 1]!,
          [c, d] = path[j]!;
        const dx = c - a,
          dy = d - b,
          length2 = dx * dx + dy * dy;
        if (!length2) continue;
        const t = ((x - a) * dx + (y - b) * dy) / length2;
        const u = Math.max(0, Math.min(1, t));
        const distance2 = (x - a - u * dx) ** 2 + (y - b - u * dy) ** 2;
        if (distance2 >= best) continue;
        best = distance2;
        nx = -dy;
        ny = dx;
        offset = nx * (a + dx0) + ny * (b + dy0);
        if ((j === 1 && t < 0) || (j === path.length - 1 && t > 1)) nx = ny = offset = 0;
      }
      const sides = new Map<number, number>();
      const negative = new Set<number>();
      const side = (i: number) => {
        const at = Math.floor(i / 3) * 2;
        return centres[at]! * nx + centres[at + 1]! * ny - offset;
      };
      for (const i of fan[v]!) if (side(i) < 0) negative.add(slots[i]!);
      for (const i of fan[v]!) {
        const slot = slots[i]!;
        if (!negative.has(slot) || side(i) < 0) continue;
        if (!sides.has(slot)) sides.set(slot, total++);
        slots[i] = sides.get(slot)!;
        split.add(v);
      }
    }
  }

  if (folds.length > 1) connectFoldTipNormals(fan, corners, split, slots);
  const links = Array.from({ length: total }, () => new Set<number>());
  const splitFaces: number[] = [];
  for (let i = 0; i < corners.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = slots[i + j]!,
        b = slots[i + ((j + 1) % 3)]!;
      links[a]!.add(b);
      links[b]!.add(a);
    }
    if (split.has(corners[i]!) || split.has(corners[i + 1]!) || split.has(corners[i + 2]!))
      splitFaces.push(i);
  }
  const neighbours = links.map((adjacent) => [...adjacent]);
  const softenShortEdges = shortEdgeLighting(chart, fan, neighbours, split);
  const scratch = new Float32Array(total * 3);
  const splitSlots = [...split, ...Array.from({ length: total - size }, (_, i) => size + i)];

  function smooth(positions: Float32Array, original: Float32Array) {
    const normals = new Float32Array(total * 3);
    normals.set(original);
    for (const v of split) normals.fill(0, 3 * v, 3 * v + 3);
    for (const i of splitFaces) {
      const a = corners[i]! * 3,
        b = corners[i + 1]! * 3,
        c = corners[i + 2]! * 3;
      const ux = positions[b]! - positions[a]!,
        uy = positions[b + 1]! - positions[a + 1]!,
        uz = positions[b + 2]! - positions[a + 2]!;
      const vx = positions[c]! - positions[a]!,
        vy = positions[c + 1]! - positions[a + 1]!,
        vz = positions[c + 2]! - positions[a + 2]!;
      for (let j = i; j < i + 3; j++) {
        if (!split.has(corners[j]!)) continue;
        const at = 3 * slots[j]!;
        normals[at]! += uy * vz - uz * vy;
        normals[at + 1]! += uz * vx - ux * vz;
        normals[at + 2]! += ux * vy - uy * vx;
      }
    }
    for (const v of splitSlots) {
      const at = v * 3;
      const length = Math.hypot(normals[at]!, normals[at + 1]!, normals[at + 2]!) || 1;
      for (let k = 0; k < 3; k++) normals[at + k]! /= length;
    }

    // Only the light field is filtered. Use local connectivity, never spatial
    // proximity: two layers touching each other do not share their lighting.
    for (let pass = 0; pass < 2; pass++) {
      const from = pass ? scratch : normals,
        to = pass ? normals : scratch;
      for (let v = 0; v < total; v++) {
        const at = 3 * v;
        const x = from[at]!,
          y = from[at + 1]!,
          z = from[at + 2]!;
        const weight = neighbours[v]!.length || 1;
        let sx = x * weight,
          sy = y * weight,
          sz = z * weight;
        for (const u of neighbours[v]!) {
          const j = 3 * u;
          const cosine = Math.max(0, x * from[j]! + y * from[j + 1]! + z * from[j + 2]!);
          const w = cosine * cosine;
          sx += w * from[j]!;
          sy += w * from[j + 1]!;
          sz += w * from[j + 2]!;
        }
        const length = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
        to[at] = sx / length;
        to[at + 1] = sy / length;
        to[at + 2] = sz / length;
      }
    }
    softenShortEdges(normals);
    return normals;
  }
  return { slots, smooth, crease: split };
}

// At a sharp crease the unsplit vertex normal can point along the cloth
// and flip between adjacent samples. Continue the existing offset vectors
// across the crease from its two flanks. Never filter the actual positions,
// normalize the result or mix layers just because they're close in space.
export function prepareFoldLift(count: number, corners: Uint32Array, crease: ReadonlySet<number>) {
  const edges = new Map<number, Set<number>>();
  const link = (a: number, b: number) => {
    if (a >= count || b >= count) return;
    if (!edges.has(a)) edges.set(a, new Set());
    edges.get(a)!.add(b);
  };
  if (crease.size) {
    for (let i = 0; i < corners.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = corners[i + j]!,
          b = corners[i + ((j + 1) % 3)]!;
        link(a, b);
        link(b, a);
      }
    }
  }
  const band = new Set<number>();
  for (const v of crease) {
    if (v >= count) continue;
    band.add(v);
    for (const u of edges.get(v) ?? []) band.add(u);
  }
  const stencil = [...band].map((v) => {
    const neighbours = [...(edges.get(v) ?? [])];
    return { v, neighbours, flanks: crease.has(v) ? neighbours.filter((u) => !crease.has(u)) : [] };
  });
  const result = new Float64Array(band.size ? count * 3 : 0);
  const buffer = new Float64Array(band.size * 3);
  return (normals: Float32Array, side: Float32Array, offset: number) => {
    if (!stencil.length || !offset) return;
    for (let v = 0; v < count; v++)
      for (let k = 0; k < 3; k++) result[v * 3 + k] = offset * side[v]! * normals[v * 3 + k]!;
    for (const { v, flanks } of stencil) {
      if (!flanks.length) continue;
      for (let k = 0; k < 3; k++)
        result[v * 3 + k] = flanks.reduce((s, u) => s + result[u * 3 + k]!, 0) / flanks.length;
    }
    for (let pass = 0; pass < 3; pass++) {
      for (const [i, { v, neighbours }] of stencil.entries()) {
        for (let k = 0; k < 3; k++) {
          const sum = neighbours.reduce((s, u) => s + result[u * 3 + k]!, result[v * 3 + k]!);
          buffer[i * 3 + k] = sum / (neighbours.length + 1);
        }
      }
      for (const [i, { v }] of stencil.entries())
        for (let k = 0; k < 3; k++) result[v * 3 + k] = buffer[i * 3 + k]!;
    }
    return result;
  };
}

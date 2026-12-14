import type { Turn } from './pre-fold-start';

export class FoldStackError extends Error {}

export type Band = { widthM: number; shiftM: number };
type Bend = {
  source: number;
  root: number;
  axis: number;
  tip: number;
  along: number;
  face: number;
  sign: number;
  parent: number;
  child: number;
};

// A straight stack has a one-dimensional material section. Each full
// turn adds a strip above or below the preceding strip. A new strip
// cannot be inserted through a bend which joins two existing layers.
type Outline = Iterable<readonly [number, number]>;
export function fullTurnBands(lines: readonly Turn[], outline: Outline) {
  const first = lines[0];
  if (lines.length === 1 && first?.angle === 180 && first.path.length === 2)
    return [{ widthM: first.widthM, shiftM: 0 }];
  return stackBands(lines, outline);
}

// The sagitta of a chord of angle theta is r * (1 - cos(theta / 2)).
// Divide each half separately to always retain the crown of the turn.
export function arcStops({ widthM, shiftM }: Band, toleranceM: number) {
  const radius = widthM / Math.PI;
  const half = Math.max(
    1,
    Math.ceil(Math.PI / (4 * Math.acos(Math.max(0, 1 - toleranceM / radius)))),
  );
  return Array.from({ length: 2 * half + 1 }, (_, j) => shiftM + widthM * (j / (2 * half) - 0.5));
}

export function stackBands(lines: readonly Turn[], outline?: Outline): Band[] | undefined {
  if (lines.length < 3) return;
  const first = lines[0]!;
  if (lines.some((l) => l.angle !== 180 || l.widthM !== first.widthM || !l.widthM)) return;
  const [x0, y0] = first.path[0]!;
  const [x1, y1] = first.path.at(-1)!;
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (!length) return;
  const nx = (y0 - y1) / length,
    ny = (x1 - x0) / length;
  // Same coincidence tolerance as the pattern guide joiner.
  const join = 0.0001;
  for (const { path } of lines) {
    const [ax, ay] = path[0]!;
    if (path.some(([x, y]) => Math.abs((x - ax) * nx + (y - ay) * ny) > join)) return;
  }
  const bends: Bend[] = [];
  const previous = new Map<number, Bend>();
  const ends = new Map<number, number>();
  for (const [source, l] of lines.entries()) {
    const [ax, ay] = l.path[0]!,
      [bx, by] = l.path.at(-1)!;
    const along = Math.sign(((ay - by) * nx + (bx - ax) * ny) * l.side);
    if (!along) return;
    const axis = (ax - x0) * nx + (ay - y0) * ny;
    const prev = previous.get(along);
    const span = prev ? along * (axis - prev.axis) : 0;
    if (prev && span <= 0)
      throw new FoldStackError('Order parallel folds from the fixed strip out to each edge.');
    const face = prev ? -prev.face : along;
    const tip = prev ? prev.tip + face * span : axis;
    const bend = {
      source,
      axis,
      tip,
      along,
      face,
      root: prev?.root ?? source,
      sign: face * along * (l.toward === 'inside' ? 1 : -1),
      parent: prev?.child ?? 0,
      child: source + 1,
    };
    if (prev) ends.set(prev.child, tip);
    previous.set(along, bend);
    bends.push(bend);
  }
  // Opposite wings must leave a fixed strip between them.
  const left = bends.find((b) => b.along < 0),
    right = bends.find((b) => b.along > 0);
  if (left && right && left.axis >= right.axis)
    throw new FoldStackError('Choose the fixed strip between opposite folds.');
  let lo = -Infinity,
    hi = Infinity;
  if (outline) {
    lo = Infinity;
    hi = -Infinity;
    for (const [x, y] of outline) {
      const t = (x - x0) * nx + (y - y0) * ny;
      lo = Math.min(t, lo);
      hi = Math.max(t, hi);
    }
    if (lo > hi) throw new FoldStackError('Missing panel outline for parallel folds.');
    for (const b of previous.values()) {
      const remaining = b.along > 0 ? hi - b.axis : b.axis - lo;
      ends.set(b.child, b.tip - b.face * remaining);
    }
  }
  const spans = [[left?.axis ?? lo, right?.axis ?? hi]];
  for (const b of bends) {
    const end = ends.get(b.child) ?? -b.face * Infinity;
    spans.push([Math.min(b.tip, end), Math.max(b.tip, end)]);
  }
  const between = (rank: number[], b: Bend, layer: number) =>
    (rank[layer]! - rank[b.parent]!) * (rank[layer]! - rank[b.child]!) < 0;
  let order = [0];
  const ranks = (rows: number[]) => {
    const rank: number[] = [];
    rows.forEach((v, i) => {
      rank[v] = i;
    });
    return rank;
  };
  function allowed(rows: number[]) {
    const rank = ranks(rows);
    for (const b of bends) {
      if (b.child >= rows.length) break;
      for (const row of rows) {
        if (!between(rank, b, row)) continue;
        const edge = spans[row]![b.face > 0 ? 1 : 0]!;
        if (b.face * (edge - b.tip) > join) return false;
        // A free edge inside a turn must stop before its tangent.
        const end = row === 0 || (ends.has(row) && !bends.some((k) => k.parent === row));
        if (
          end &&
          !bends.some((k) => k.face === b.face && (k.parent === row || k.child === row)) &&
          b.face * (edge - b.tip) > (-first.widthM * Math.abs(rank[b.child]! - rank[b.parent]!)) / 2
        )
          return false;
      }
      // Interleaving arcs at the same end of a stack cross.
      for (const a of bends) {
        if (a.source >= b.source) break;
        if (
          a.face === b.face &&
          Math.abs(a.tip - b.tip) <= join &&
          between(rank, a, b.parent) !== between(rank, a, b.child)
        )
          return false;
      }
    }
    return true;
  }
  for (const b of bends) {
    let slot = order.indexOf(b.parent) + (b.sign > 0 ? 1 : 0);
    for (; ; slot += b.sign) {
      if (slot < 0 || slot > order.length)
        throw new FoldStackError('Check fold directions and order on the same piece.');
      const next = order.slice();
      next.splice(slot, 0, b.child);
      if (allowed(next)) {
        order = next;
        break;
      }
    }
  }
  const rank = ranks(order);
  const bands = bends.map((b) => ({
    widthM: first.widthM * Math.abs(rank[b.child]! - rank[b.parent]!),
    shiftM: 0,
  }));
  // Match tangents without moving the projected ends of the cloth.
  // Shifting a crease moves the rest of that wing twice as far.
  const response = (at: Bend, moved: Bend) =>
    at.root !== moved.root || moved.source > at.source ? 0 : moved.face * (at === moved ? 1 : 2);
  const tangent = (b: Bend) => b.face * b.tip - bands[b.source]!.widthM / 2;
  const limits: { gradient: number[]; gap: number; reason: string }[] = [];
  const room = 'Not enough fabric between folds for the layer thickness.';
  const wrap = 'Not enough fabric to wrap the nested folds.';
  const inside = 'Not enough clearance inside the folded piece.';
  for (const b of bends) {
    const half = bands[b.source]!.widthM / 2;
    // The authored axis must stay inside its own bend.
    for (const sign of [-1, 1])
      limits.push({ gradient: bends.map((k) => (k === b ? sign : 0)), gap: half, reason: wrap });
    for (const row of order) {
      if (!between(rank, b, row)) continue;
      const end = bends.find((k) => k.face === b.face && (k.parent === row || k.child === row));
      const edge = end ? tangent(end) : b.face * spans[row]![b.face > 0 ? 1 : 0]!;
      if (end && row === end.child && between(rank, b, end.parent)) continue;
      limits.push({
        gradient: bends.map((k) => b.face * (response(b, k) - (end ? response(end, k) : 0))),
        gap: tangent(b) - edge,
        reason: inside,
      });
    }
    const parent = bends[b.parent - 1];
    if (parent)
      limits.push({
        gradient: bends.map((k) => (k === b ? 1 : k === parent ? -1 : 0)),
        gap: b.along * (b.axis - parent.axis) - half - bands[parent.source]!.widthM / 2,
        reason: room,
      });
    if (previous.get(b.along) === b && outline)
      limits.push({
        gradient: bends.map((k) => (k === b ? -1 : 0)),
        gap: (b.along > 0 ? hi - b.axis : b.axis - lo) - half,
        reason: room,
      });
    if (!parent && !(left && right) && outline)
      limits.push({
        gradient: bends.map((k) => (k === b ? 1 : 0)),
        gap: (b.along > 0 ? b.axis - lo : hi - b.axis) - half,
        reason: room,
      });
  }
  if (left && right)
    limits.push({
      gradient: bends.map((k) => (k === left || k === right ? 1 : 0)),
      gap: right.axis - left.axis - (bands[left.source]!.widthM + bands[right.source]!.widthM) / 2,
      reason: room,
    });
  const tolerance =
    Number.EPSILON * bends.length * Math.max(length, ...bends.map((b) => Math.abs(b.axis)));
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0);
  // One fixed projection per wing. Each correction fixes one additional
  // independent tangent, so there are at most as many steps as bends.
  const axes = Array.from(previous.values(), (b) =>
    bends.map((k) => (k.root === b.root ? k.face : 0)),
  );
  const shifts = bends.map(() => 0);
  for (;;) {
    let target,
      deficit = tolerance;
    for (const limit of limits) {
      const shortfall = -limit.gap - dot(limit.gradient, shifts);
      if (shortfall > deficit) {
        target = limit;
        deficit = shortfall;
      }
    }
    if (!target) break;
    const direction = target.gradient.slice();
    for (const axis of axes) {
      const scale = dot(axis, direction) / dot(axis, axis);
      for (const [i, v] of axis.entries()) direction[i] = direction[i]! - v * scale;
    }
    const norm2 = dot(direction, direction);
    if (
      axes.length >= bends.length ||
      norm2 <= (Number.EPSILON * bends.length) ** 2 * dot(target.gradient, target.gradient)
    )
      throw new FoldStackError(target.reason);
    for (const [i, v] of direction.entries()) shifts[i] = shifts[i]! + (v * deficit) / norm2;
    axes.push(direction);
  }
  bands.forEach((band, i) => (band.shiftM = shifts[i]!));
  return bands;
}

// Give the section the same material limits in preview, rest angles,
// supports and placement. Detached point probes can omit the outline.
export function panelBands(
  lines: readonly Turn[],
  uv: ArrayLike<number>,
  panel: { vertexStart: number; vertexCount: number },
) {
  if (lines.length < 3) return;
  return stackBands(
    lines,
    Array.from({ length: panel.vertexCount }, (_, i) => {
      const v = 2 * (panel.vertexStart + i);
      return [uv[v]!, uv[v + 1]!] as const;
    }),
  );
}

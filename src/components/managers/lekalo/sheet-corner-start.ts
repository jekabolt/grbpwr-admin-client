import type { ShirtFixture } from './fixture';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import type { ShirtPlacement } from './simulation';
import { samePlacement } from './torso-placement';

type Range = { pieceId: string; vertexOffset: number; vertexCount: number };
type Triangle = readonly [number, number, number];

// Initial pose only. Across the projecting corner the material follows a
// quarter circle, then its tangent. Arc length is the original flat run.
export function cornerSection(x: number, radius: number, gap: number) {
  const run = radius + gap - x;
  if (run <= 0) return { x, advance: 0 };
  const arc = Math.min(run, (radius * Math.PI) / 2);
  return {
    x: gap + radius * (1 - Math.sin(arc / radius)),
    advance: radius * (1 - Math.cos(arc / radius)) + (run - arc),
  };
}

// Only bend the two projecting corners of a registered four-way join.
// All attached panels and both ends of a manual placement stay put.
export function startRearCorners(
  f: ShirtFixture,
  placements: readonly ShirtPlacement[],
  defaults: readonly ShirtPlacement[],
  ranges: readonly Range[],
  body: Float32Array,
  indices: Uint32Array,
  _flat: ArrayLike<number>,
  world: Float32Array,
  faces: readonly Triangle[],
) {
  const rear = f.sheetLayers?.rearJunction;
  if (
    !rear ||
    f.sheetLayers?.sleeves?.size ||
    rear.units.size !== 2 ||
    f.panelLayout ||
    f.layerByPiece?.size ||
    !body.length ||
    !indices.length ||
    !faces.length ||
    rear.seams.length !== f.seams.filter((s) => !s.foldPly).length ||
    placements.length !== defaults.length ||
    placements.length !== ranges.length
  )
    return;
  if (
    placements.some(
      (p) =>
        !samePlacement(
          p,
          defaults.find((d) => d.pieceId === p.pieceId),
        ),
    )
  )
    return;
  const live = new Map(f.seams.map((s) => [s.id, s]));
  const tailMatches = (a: (typeof f.seams)[number]['sideATail'], b: typeof a) =>
    (a?.length ?? 0) === (b?.length ?? 0) && !a?.some((part, i) => part !== b?.[i]);
  if (
    rear.seams.some((s) => {
      const now = live.get(s.id);
      return (
        !now ||
        now.sideA !== s.sideA ||
        now.sideB !== s.sideB ||
        now.direction !== s.direction ||
        !tailMatches(s.sideATail, now.sideATail) ||
        !tailMatches(s.sideBTail, now.sideBTail)
      );
    })
  )
    return;

  const hosts = new Set(rear.units.keys());
  const back = new Set([...rear.units.values()].flat());
  const gap = SELF_GAP;
  let start = Infinity,
    depth = Infinity;
  const panels = [];
  for (const { pieceId, vertexOffset: a, vertexCount } of ranges) {
    if (!vertexCount || f.pieceHolds?.[pieceId]) return;
    const end = a + vertexCount;
    if (!back.has(pieceId)) {
      for (let i = a; i < end; i++) if (!(world[4 * i + 2]! > gap)) return;
      continue;
    }
    const z = world[a * 4 + 2]!;
    if (!(z < -gap)) return;
    depth = Math.min(depth, -z);
    let lo = Infinity,
      hi = -Infinity;
    for (let i = a; i < end; i++) {
      if (world[4 * i + 2] !== z) return;
      lo = Math.min(lo, world[4 * i]!);
      hi = Math.max(hi, world[4 * i]!);
    }
    const sign = Math.sign(lo + hi);
    const inner = sign > 0 ? lo : -hi;
    if (hosts.has(pieceId)) panels.push({ a, end, sign, inner });
    else start = Math.min(start, inner - gap);
    back.delete(pieceId);
  }
  if (
    back.size ||
    panels.length !== 2 ||
    panels[0]!.sign * panels[1]!.sign !== -1 ||
    !Number.isFinite(start) ||
    !(start > gap) ||
    panels.some((p) => p.inner >= 0)
  )
    return;

  const next = world.slice(),
    touched = new Set<number>();
  for (const { a, end, sign, inner } of panels) {
    const radius = Math.min(start - gap, (gap - inner) / (Math.PI / 2 - 1));
    if (!(radius > gap)) return;
    for (let i = a; i < end; i++) {
      const q = cornerSection(sign * world[4 * i]!, radius, gap);
      if (q.advance === 0) continue;
      if (!(q.advance < depth - gap)) return;
      next[4 * i] = sign * q.x;
      next[4 * i + 2] = world[4 * i + 2]! + q.advance;
      touched.add(i);
    }
  }
  if (!touched.size) return;
  if (clearTurn(faces, touched, world, next, body, indices, gap)) world.set(next);
}

// No new nodes are added. Leave a coarse mesh flat if any chord loses
// more than one layer spacing. Check the full swept area against the body.
function clearTurn(
  faces: readonly Triangle[],
  touched: Set<number>,
  world: Float32Array,
  next: Float32Array,
  body: Float32Array,
  indices: Uint32Array,
  gap: number,
) {
  const edge = (p: Float32Array, i: number, j: number) =>
    Math.hypot(p[4 * i]! - p[4 * j]!, p[4 * i + 1]! - p[4 * j + 1]!, p[4 * i + 2]! - p[4 * j + 2]!);
  const swept = [];
  let top = -Infinity,
    bottom = Infinity,
    front = -Infinity;
  for (const face of faces) {
    if (!face.some((i) => touched.has(i))) continue;
    const low = [Infinity, Infinity, Infinity],
      high = [-Infinity, -Infinity, -Infinity];
    for (const [j, i] of face.entries()) {
      const other = face[(j + 1) % 3]!;
      if (edge(world, i, other) - edge(next, i, other) > 2 * gap) return false;
      for (let k = 0; k < 3; k++) {
        const u = world[4 * i + k]!,
          v = next[4 * i + k]!;
        low[k] = Math.min(low[k]!, u, v);
        high[k] = Math.max(high[k]!, u, v);
      }
    }
    top = Math.max(top, high[1]!);
    bottom = Math.min(bottom, low[1]!);
    front = Math.max(front, high[2]!);
    swept.push({ low, high });
  }
  if (!swept.length) return false;
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i]!,
      b = 3 * indices[i + 1]!,
      c = 3 * indices[i + 2]!;
    const minY = Math.min(body[a + 1]!, body[b + 1]!, body[c + 1]!) - gap;
    const maxY = Math.max(body[a + 1]!, body[b + 1]!, body[c + 1]!) + gap;
    const minZ = Math.min(body[a + 2]!, body[b + 2]!, body[c + 2]!) - gap;
    if (minY > top || maxY < bottom || minZ > front) continue;
    const maxZ = Math.max(body[a + 2]!, body[b + 2]!, body[c + 2]!) + gap;
    const minX = Math.min(body[a]!, body[b]!, body[c]!) - gap;
    const maxX = Math.max(body[a]!, body[b]!, body[c]!) + gap;
    for (const { low, high } of swept) {
      if (
        minY > high[1]! ||
        maxY < low[1]! ||
        minX > high[0]! ||
        maxX < low[0]! ||
        minZ > high[2]! ||
        maxZ < low[2]!
      )
        continue;
      return false;
    }
  }
  return true;
}

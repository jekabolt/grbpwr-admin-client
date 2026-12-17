import { Box3, Vector3 } from 'three';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { FrontCorner } from './sheet-layers';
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
  flat: ArrayLike<number>,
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
  if (!clearTurn(faces, touched, world, next, body, indices, gap)) return;
  world.set(next);
  if (f.authoredPins?.length || f.authoredLayers?.length || f.authoredHems?.size) return;
  if (rear.fronts?.length) placeFronts(rear.fronts, flat, ranges, world, faces, body, indices, gap);
  if (!rear.pocketOffsets?.size) return;
  // Slide each wall as a whole in its original plane, only on the
  // original arrangement and with the body clear of the swept area.
  next.set(world);
  touched.clear();
  for (const { pieceId, vertexOffset: a, vertexCount } of ranges) {
    const shift = rear.pocketOffsets.get(pieceId);
    if (!shift) continue;
    for (let i = a; i < a + vertexCount; i++) {
      const x = world[4 * i]!;
      if (!(x * (x + shift.x) > 0 && Math.abs(x + shift.x) > gap)) return;
      next[4 * i] = x + shift.x;
      next[4 * i + 1] = world[4 * i + 1]! + shift.y;
      touched.add(i);
    }
  }
  if (clearTurn(faces, touched, world, next, body, indices, gap)) world.set(next);
}

// Fit each original triangle by a rigid rotation about its centroid.
// For a given outward normal N the best first axis is parallel to
// U + V x N, projected onto the tangent plane (least squares).
// Average the positions only at shared vertices of the free corner.
// This is an initial placement. There are no pins or simulation forces.
function fitTurn(
  base: Vector3[],
  placed: Vector3[],
  patch: readonly Triangle[],
  free: Set<number>,
  sign: number,
  gap: number,
) {
  const center = (points: Vector3[], [a, b, c]: Triangle) =>
    new Vector3()
      .add(points[a]!)
      .add(points[b]!)
      .add(points[c]!)
      .multiplyScalar(1 / 3);
  const local = patch.map((face) => ({ face, pivot: center(base, face) }));
  const votes = new Map([...free].map((i) => [i, { sum: new Vector3(), count: 0 }]));
  const u = new Vector3(),
    v = new Vector3(),
    d = new Vector3(),
    n = new Vector3();
  for (let pass = 0; pass < 32; pass++) {
    for (const q of votes.values()) {
      q.sum.setScalar(0);
      q.count = 0;
    }
    for (const { face, pivot } of local) {
      const current = center(placed, face);
      u.setScalar(0);
      v.setScalar(0);
      for (const i of face) {
        d.subVectors(placed[i]!, current);
        u.addScaledVector(d, base[i]!.x - pivot.x);
        v.addScaledVector(d, base[i]!.y - pivot.y);
      }
      n.crossVectors(u, v);
      n.z = Math.max(0, n.z);
      n.x = sign * Math.min(0, sign * n.x);
      if (!n.lengthSq()) return false;
      n.normalize();
      u.addScaledVector(n, -u.dot(n)).add(v.cross(n)).normalize();
      v.crossVectors(n, u);
      for (const i of face) {
        const q = votes.get(i);
        if (!q) continue;
        q.sum
          .add(current)
          .addScaledVector(u, base[i]!.x - pivot.x)
          .addScaledVector(v, base[i]!.y - pivot.y);
        q.count++;
      }
    }
    for (const [i, q] of votes) {
      if (!q.count) return false;
      const p = placed[i]!.copy(q.sum).multiplyScalar(1 / q.count);
      p.x = sign * Math.max(gap, sign * p.x);
      p.z = Math.min(base[i]!.z, p.z);
    }
  }
  // The oriented projection halfway through the turn must stay regular.
  const projected = (p: Vector3[], [i, j, k]: Triangle) => {
    u.subVectors(p[j]!, p[i]!);
    v.subVectors(p[k]!, p[i]!);
    n.crossVectors(u, v);
    return n.z - sign * n.x;
  };
  return patch.every((t) => projected(base, t) * projected(placed, t) > 0);
}

// The opposite end of the front join is held by the closure. Turn
// about the line to the far end of the adjoining run, leaving both
// stations in place. Require their actual nodes on the sewing line.
function frontTurn(
  front: FrontCorner,
  range: Range,
  flat: ArrayLike<number>,
  faces: readonly Triangle[],
  base: Vector3[],
  placed: Vector3[],
  gap: number,
) {
  const first = range.vertexOffset,
    end = first + range.vertexCount;
  const panel = base.slice(first, end);
  const station = (p: ShirtPoint) => {
    const matches = panel.filter(
      (_, j) =>
        Math.fround(flat[2 * (first + j)]!) === Math.fround(p.x) &&
        Math.fround(flat[2 * (first + j) + 1]!) === Math.fround(p.y),
    );
    return matches.length === 1 ? matches[0] : undefined;
  };
  const top = station(front.top),
    tip = station(front.tip),
    foot = station(front.foot);
  if (
    !top ||
    !tip ||
    !foot ||
    !(foot.y < tip.y && tip.y < top.y) ||
    panel.some((p) => p.z !== tip.z)
  )
    return;
  const sign = Math.sign(foot.x);
  if (sign * tip.x >= 0 || sign * top.x <= 0 || sign * (foot.x - top.x) <= 0) return;
  const axis = top.distanceTo(foot),
    c = (top.y - foot.y) / axis,
    s = (sign * (foot.x - top.x)) / axis;
  const across = (p: Vector3) => sign * (top.x - p.x) * c + s * (top.y - p.y);
  const shift = (gap - sign * tip.x) / c,
    limit = across(tip) - shift;
  let keep = 0;
  for (const p of panel) if (p.y >= top.y || p.y <= foot.y) keep = Math.max(keep, across(p));
  const radius = Math.min(limit - keep, shift / (Math.PI / 2 - 1));
  if (!(radius > gap)) return;
  const free = new Set<number>();
  for (let i = first; i < end; i++) {
    const p = base[i]!;
    if (p.y >= top.y || p.y <= foot.y) continue;
    const run = limit - across(p),
      section = cornerSection(run, radius, 0);
    if (!section.advance) continue;
    const delta = section.x - run;
    placed[i]!.set(p.x + sign * c * delta, p.y + s * delta, p.z - section.advance);
    free.add(i);
  }
  if (!free.size) return;
  // Include one ring of interior neighbours. Keep the end rows flat.
  const inside = (i: number) => base[i]!.y > foot.y && base[i]!.y < top.y;
  const adjacent = new Set<number>();
  const local = faces.filter((t) => t[0] >= first && t[0] < end);
  for (const t of local) if (t.some((i) => free.has(i))) for (const i of t) adjacent.add(i);
  for (const t of local) if (!t.every(inside)) for (const i of t) adjacent.delete(i);
  for (const i of adjacent) free.add(i);
  const patch = local.filter((t) => t.some((i) => free.has(i)));
  if (!fitTurn(base, placed, patch, free, sign, gap)) return;
  for (const i of free)
    if (!(placed[i]!.y < top.y && placed[i]!.y > foot.y && placed[i]!.z > gap)) return;
  return { sign, free };
}

function placeFronts(
  fronts: readonly FrontCorner[],
  flat: ArrayLike<number>,
  ranges: readonly Range[],
  world: Float32Array,
  faces: readonly Triangle[],
  body: Float32Array,
  indices: Uint32Array,
  gap: number,
) {
  if (fronts.length !== 2 || !flat.length) return;
  const base = Array.from({ length: world.length / 4 }, (_, i) =>
    new Vector3().fromArray(world, i * 4),
  );
  const placed = base.map((p) => p.clone());
  const touched = new Set<number>(),
    owner: string[] = new Array(base.length);
  for (const range of ranges)
    owner.fill(range.pieceId, range.vertexOffset, range.vertexOffset + range.vertexCount);
  let sign = 0;
  for (const front of fronts) {
    const range = ranges.find((r) => r.pieceId === front.pieceId);
    if (!range) return;
    const turn = frontTurn(front, range, flat, faces, base, placed, gap);
    if (!turn || turn.sign === sign) return;
    sign = turn.sign;
    for (const i of turn.free) touched.add(i);
  }
  const next = world.slice();
  for (const i of touched) placed[i]!.toArray(next, 4 * i);
  if (!clearTurn(faces, touched, world, next, body, indices, gap)) return;
  // The two fronts start on distinct planes. Check their new positions
  // against one another and the entire swept area against attachments.
  const frontsOnly = new Set(fronts.map((p) => p.pieceId));
  const boxes = faces.map((face) => {
    const box = new Box3();
    for (const i of face) box.expandByPoint(placed[i]!);
    return { id: owner[face[0]]!, box, face };
  });
  for (const { id, box, face } of boxes) {
    if (!face.some((i) => touched.has(i))) continue;
    const end = box.clone().expandByScalar(gap);
    const swept = box.clone();
    for (const i of face) swept.expandByPoint(base[i]!);
    swept.expandByScalar(gap);
    for (const q of boxes)
      if (q.id !== id && q.box.intersectsBox(frontsOnly.has(q.id) ? end : swept)) return;
  }
  world.set(next);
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
      if (!(Math.abs(edge(world, i, other) - edge(next, i, other)) <= 2 * gap)) return false;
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

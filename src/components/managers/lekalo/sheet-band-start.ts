import { bridgeInPlace } from './sheet-band-bridge';
import { pathOf, pointAt, project, type Path } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import { seamChains } from './seam-chain';
import type { ShirtPlacement } from './simulation';
import { samePlacement } from './torso-placement';
import { bandTurnEdges } from './sheet-seam-turn';
import { laySeamTurns } from './sheet-seam-turn-start';

type Range = { pieceId: string; vertexOffset: number; vertexCount: number };
type Face = readonly [number, number, number];
type Station = { i: number; u: number; h: number; inside: boolean };

// Follow the sewn curve. Estimate its tangent over one strip width so
// tessellation corners do not create jumps between adjacent stitches.
// The centre line shortens by half the width times the angle turned.
export function stripStation(edge: Path, p: ShirtPoint, width: number) {
  const { s } = project(edge, p),
    q = pointAt(edge, s);
  const a = pointAt(edge, s - width),
    b = pointAt(edge, s + width);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const c = Math.cos(angle),
    t = Math.sin(angle);
  const x = p.x - q.x,
    y = p.y - q.y;
  return { u: s + c * x + t * y - (width * angle) / 2, h: c * y - t * x };
}

// Develop each half from the actual rear corner of its attachment seam.
// The straight stretch at the back is the cylinder axis reference, not
// the sloping grain line or the bounding rectangle of the pattern.
function develop(
  f: ShirtFixture,
  ranges: readonly Range[],
  flat: ArrayLike<number>,
  world: Float32Array,
) {
  const sheets = f.sheetLayers!;
  const turns = bandTurnEdges(f);
  if (turns?.length !== 2) return;
  const byId = new Map(ranges.map((r) => [r.pieceId, r]));
  const bands = new Set<string>(),
    hosts = new Set<string>(),
    presses = new Set<string>();
  const halves: { hand: number; points: Station[]; enabled: boolean; press: string }[] = [];
  for (const row of turns) {
    if (row.stale || row.review || row.status !== 'confirmed') return;
    const stack = sheets.stackedEdges?.find((r) => r.seamId === row.seam_key);
    const edge = f.seams.find((s) => s.id === row.turnUnderAt);
    const pair = f.seams.find((s) => s.id === row.seam_key);
    if (
      !stack ||
      !edge ||
      !pair ||
      edge.operationNumber <= pair.operationNumber ||
      pair.direction !== 'same'
    )
      return;
    const { upper, lower } = stack;
    const [a, b] = seamChains(edge);
    const [band, shell] = a.length === 1 ? [a, b] : [b, a];
    const strip = band[0]!,
      line = strip.fitSewingSamples;
    if (
      band.length !== 1 ||
      strip.pieceId !== upper ||
      !line ||
      line.length < 2 ||
      shell.length < 2 ||
      !sheets.edgeSections?.has(line) ||
      bands.has(upper) ||
      bands.has(lower)
    )
      return;
    bands.add(upper);
    bands.add(lower);
    if (stack.pressed) presses.add('press-' + stack.seamId);
    for (const s of shell) hosts.add(s.pieceId);
    const faces = shell.map((s) => {
      const r = byId.get(s.pieceId);
      return r && Math.sign(world[4 * r.vertexOffset + 2]!);
    });
    if (
      !faces.includes(-1) ||
      !faces.includes(1) ||
      faces.filter((side, j) => j && faces[j - 1] !== side).length !== 1
    )
      return;
    const rearLast = (faces[0] === 1) !== (edge.direction === 'reversed');
    const backwards = rearLast !== !!strip.walkBackward;
    const rear = backwards ? line.at(-1)! : line[0]!;
    const toward = backwards ? line.at(-2)! : line[1]!;
    const start = byId.get(upper),
      mate = byId.get(lower);
    if (!start || !mate || world[4 * start.vertexOffset + 2]! <= world[4 * mate.vertexOffset + 2]!)
      return;
    const dx = toward.x - rear.x,
      dy = toward.y - rear.y;
    const hand = -Math.sign(dx),
      span = Math.hypot(dx, dy);
    const back = byId.get(shell[faces[0] === -1 ? 0 : shell.length - 1]!.pieceId)!;
    if (!hand || !(Math.abs(dx) > Math.abs(dy)) || hand * world[4 * back.vertexOffset]! <= 0)
      return;
    const c = dx / span,
      s = dy / span;
    const axis = pathOf(
      (backwards ? [...line].reverse() : line).map((p) => ({
        x: (c * (p.x - rear.x) + s * (p.y - rear.y)) / 1000,
        y: (Math.sign(c) * (c * (p.y - rear.y) - s * (p.x - rear.x))) / 1000,
      })),
      false,
    );
    if (!axis) return;
    const points: Station[] = [];
    let corner = false;
    const host = f.pieces.find((p) => p.pieceId === upper);
    for (const r of [start, mate]) {
      const z = world[r.vertexOffset * 4 + 2]!;
      const piece = f.pieces.find((p) => p.pieceId === r.pieceId);
      if (!piece || !host || !(z > 0)) return;
      const x0 = piece.sourceCenterMm.x + rear.x - host.sourceCenterMm.x;
      const y0 = piece.sourceCenterMm.y + rear.y - host.sourceCenterMm.y;
      for (let i = r.vertexOffset; i < r.vertexOffset + r.vertexCount; i++) {
        if (world[i * 4 + 2] !== z) return;
        const x = (flat[2 * i]! - x0) / 1000,
          y = (flat[2 * i + 1]! - y0) / 1000;
        const u = c * x + s * y,
          h = Math.sign(c) * (c * y - s * x);
        if (r === start && Math.hypot(x, y) < 1e-7) corner = true;
        if (h < -PATIMPORT.snapMm / 1000) return;
        points.push({ i, u, h, inside: r === mate });
      }
    }
    if (!corner || !points.length) return;
    const width = Math.max(0, ...points.filter((p) => p.u <= 0).map((p) => p.h));
    if (!(width > SELF_GAP)) return;
    for (const point of points) {
      const { u, h } = stripStation(axis, { x: point.u, y: point.h }, width);
      point.u = u;
      point.h = h;
    }
    const implicit =
      sheets.card?.seams.some((r) => r.turnUnderAt === edge.id) &&
      (!sheets.folds?.some((m) => m.foldAtSeam?.seamId === edge.id) || !f.authoredPatternMarks);
    const enabled =
      !!implicit ||
      [upper, lower].every((id) =>
        f.authoredPatternMarks?.some(
          (m) =>
            m.pieceId === id &&
            m.foldAtSeam?.seamId === edge.id &&
            m.foldAtSeam.side === (band === a ? 'a' : 'b') &&
            m.foldAtSeam.toward === 'inside',
        ),
      );
    halves.push({ hand, points, enabled, press: 'press-' + stack.seamId });
  }
  if (halves[0]!.hand * halves[1]!.hand !== -1 || [...hosts].some((id) => bands.has(id))) return;
  return { bands, hosts, halves, presses };
}

// A closed stadium leaves straight runs where the depth between the
// front and back sheets limits the bend. Its parameter is arc length.
export function bandSection(distance: number, radius: number, straight: number, inset: number) {
  const alpha = Math.min(Math.PI, Math.max(0, (distance - straight) / radius));
  const tail = Math.max(0, distance - straight - radius * Math.PI);
  return {
    x: Math.min(distance, straight) + (radius - inset) * Math.sin(alpha) - tail,
    z: -(radius - inset) * Math.cos(alpha),
  };
}

// A station on either layer must clear the mannequin over the whole
// height of the turn, including the inward sag of each mesh chord.
function fitsBody(
  body: Float32Array,
  indices: Uint32Array,
  bottom: number,
  top: number,
  center: number,
  straight: number,
  radius: number,
  limit: number,
) {
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [3 * indices[i]!, 3 * indices[i + 1]!, 3 * indices[i + 2]!];
    if (
      tri.every((j) => body[j + 1]! > top) ||
      tri.every((j) => body[j + 1]! < bottom) ||
      tri.every((j) => body[j]! > limit) ||
      tri.every((j) => body[j]! < -limit)
    )
      continue;
    if (
      tri.some(
        (j) =>
          !(Math.hypot(Math.max(0, Math.abs(body[j]!) - straight), body[j + 2]! - center) < radius),
      )
    )
      return false;
  }
  return true;
}

// Initial coordinates only. The cloth is free after placement. The
// toolbox iron, when explicitly present, still controls both plies.
export function turnSheetBands(
  f: ShirtFixture,
  placements: readonly ShirtPlacement[],
  defaults: readonly ShirtPlacement[],
  ranges: readonly Range[],
  body: Float32Array,
  indices: Uint32Array,
  flat: ArrayLike<number>,
  world: Float32Array,
  faces: readonly Face[],
) {
  laySeamTurns(f, placements, defaults, ranges, flat, world);
  const keep = f.layerPresses,
    rear = f.sheetLayers?.rearJunction;
  if (
    !rear ||
    !bandTurnEdges(f).length ||
    f.panelLayout ||
    f.layerByPiece?.size ||
    f.pieceHolds ||
    f.authoredPins?.length ||
    f.authoredLayers?.length ||
    f.authoredHems?.size ||
    !body.length ||
    !indices.length ||
    !faces.length ||
    placements.length !== defaults.length ||
    placements.some(
      (p) =>
        !samePlacement(
          p,
          defaults.find((d) => d.pieceId === p.pieceId),
        ),
    )
  )
    return keep;
  const live = f.seams.filter((s) => !s.foldPly);
  if (
    live.length !== rear.seams.length ||
    rear.seams.some((s) => {
      const current = live.find((r) => r.id === s.id);
      return (
        !current ||
        s.direction !== current.direction ||
        seamChains(s).some((chain, k) => {
          const other = seamChains(current)[k]!;
          return chain.length !== other.length || chain.some((side, i) => side !== other[i]);
        })
      );
    })
  )
    return keep;
  const plan = develop(f, ranges, flat, world);
  if (!plan) return keep;
  const { halves, bands, hosts, presses } = plan;
  // A manually painted region or a manual change of side takes precedence.
  for (const p of keep ?? []) {
    if (!bands.has(p.upper.pieceId) && !bands.has(p.lower.pieceId)) continue;
    const seed = f.sheetLayers?.irons?.find((m) => m.id === p.id)?.iron;
    const mark = f.authoredPatternMarks?.find((m) => m.id === p.id)?.iron;
    if (!presses.has(p.id) || !seed || !mark || seed.side !== p.side || seed.side !== mark.side)
      return keep;
    for (const key of ['upper', 'lower'] as const) {
      const area = seed[key],
        now = mark[key];
      if (
        now.pieceId !== area.pieceId ||
        p[key].pieceId !== area.pieceId ||
        now.kind !== area.kind ||
        area.points.length !== now.points.length ||
        area.points.some((a, i) => a.x !== now.points[i]?.x || a.y !== now.points[i]?.y)
      )
        return keep;
    }
  }
  if (f.authoredPatternMarks?.some((m) => bands.has(m.pieceId) && !m.iron && !m.foldAtSeam))
    return keep;
  let seamHeight = -Infinity,
    width = 0,
    depth = 0,
    low = 0,
    high = 0;
  for (const { pieceId, vertexCount, vertexOffset } of ranges)
    if (hosts.has(pieceId)) {
      for (let i = vertexOffset; i < vertexOffset + vertexCount; i++)
        seamHeight = Math.max(seamHeight, world[4 * i + 1]!);
    }
  for (const { points } of halves)
    for (const { h, u } of points) {
      if (u <= 0) width = Math.max(width, h);
      low = Math.min(low, u);
      high = Math.max(high, u);
      depth = Math.max(depth, h);
    }
  const gap = SELF_GAP,
    inset = 2 * gap;
  const top = seamHeight + inset,
    bottom = top - depth;
  if (!(width > gap && low < 0 && high > width && Number.isFinite(top))) return keep;
  let front = Infinity,
    back = -Infinity;
  const touched = new Set(halves.flatMap((half) => half.points.map((p) => p.i)));
  const insert = halves.every((h) => h.enabled) ? bridgeInPlace(f) : undefined;
  const panel = insert && ranges.find((r) => r.pieceId === insert.pieceId);
  if (panel && insert) {
    if (bands.has(panel.pieceId) || hosts.has(panel.pieceId)) return keep;
    for (let i = panel.vertexOffset; i < panel.vertexOffset + panel.vertexCount; i++)
      touched.add(i);
  }
  for (const face of faces) {
    if (
      touched.has(face[0]) ||
      face.every((i) => world[4 * i + 1]! < bottom - gap) ||
      face.every((i) => world[4 * i + 1]! > top + gap)
    )
      continue;
    for (const i of face) {
      const z = world[4 * i + 2]!;
      if (z > 0) front = Math.min(front, z);
      else back = Math.max(back, z);
    }
  }
  const half = high - low + 2 * gap;
  const radius = Math.min(half / Math.PI, (front - back) / 2 - inset);
  // A longer overlap may pass the front centre, provided the two
  // ends remain apart. Share the straight runs between the halves.
  const length = halves.reduce(
    (sum, h) => sum + Math.max(...h.points.map((p) => p.u)) - low + 2 * gap,
    0,
  );
  const straight = Math.max(0, (length / 2 - Math.PI * radius) / 2);
  // A lap across the centre needs clearance on both sides. A pocket
  // wall can limit the radius away from the centre without occupying
  // the space in front of the lap. Check the entire candidate arc.
  let center = (front + back) / 2 + gap;
  if (!(radius > inset && Number.isFinite(center))) return keep;
  if (half > Math.PI * radius + 2 * straight) {
    const room = faces.every((face) => {
      if (
        touched.has(face[0]) ||
        face.every((i) => world[4 * i + 1]! < bottom - gap) ||
        face.every((i) => world[4 * i + 1]! > top + gap)
      )
        return true;
      const z = Math.min(...face.map((i) => world[4 * i + 2]!));
      if (z <= 0) return true;
      const x = Math.max(
        0,
        Math.min(...face.map((i) => world[4 * i]!)),
        -Math.max(...face.map((i) => world[4 * i]!)),
      );
      return Math.hypot(Math.max(0, x - straight), z - center - gap) >= radius + gap;
    });
    if (room) center += gap;
  }
  const next = world.slice();
  for (const { hand, points } of halves)
    for (const { i, u, h, inside } of points) {
      const p = bandSection(u - low + gap, radius, straight, inside ? inset : 0);
      next[4 * i] = hand * p.x;
      next[4 * i + 1] = top - h;
      next[4 * i + 2] = center + p.z;
    }
  // The added strip sits one ply nearer the body behind the split.
  // Leave the short ends to the same surface stitches shown on the table.
  const innermost = panel ? 2 * inset : inset;
  if (panel && insert)
    for (let i = panel.vertexOffset; i < panel.vertexOffset + panel.vertexCount; i++) {
      const across = (insert.cx - flat[2 * i]!) / 1000;
      const h = (flat[2 * i + 1]! - insert.cy + insert.depth / 2) / 1000;
      if (h < 0 || h > depth + gap) return keep;
      const p = bandSection(Math.abs(across), radius, straight, innermost);
      next[4 * i] = Math.sign(across) * p.x;
      next[4 * i + 1] = top - h;
      next[4 * i + 2] = center + p.z;
    }
  let chord = 0;
  for (const face of faces)
    if (touched.has(face[0])) {
      for (let k = 0; k < 3; k++) {
        const i = face[k]! * 4,
          j = face[(k + 1) % 3]! * 4;
        chord = Math.max(chord, Math.hypot(next[i]! - next[j]!, next[i + 2]! - next[j + 2]!));
      }
    }
  const clear = Math.sqrt((radius - innermost) ** 2 - chord ** 2 / 4) - gap;
  if (!(radius - innermost - clear < inset)) return keep;
  if (
    !(clear > 0) ||
    !fitsBody(
      body,
      indices,
      bottom - gap,
      top + gap,
      center,
      straight,
      clear,
      radius + straight + gap,
    )
  )
    return keep;
  for (const half of halves)
    if (!half.enabled) {
      for (const { i } of half.points) next.set(world.subarray(i * 4, i * 4 + 4), i * 4);
      presses.delete(half.press);
    }
  world.set(next);
  // A turned strip has its material normal pointing inwards. Preserve
  // the user's other iron regions and the original saved instructions.
  return keep?.map((p) => (presses.has(p.id) ? { ...p, side: -p.side as 1 | -1 } : p));
}

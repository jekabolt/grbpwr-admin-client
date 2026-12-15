import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { seamSpacingMm } from './folded-seam';
import { sewingPathStops, sewingSectionKey } from './pair-sewing-paths';
import { dist, mod, pathOf, pointAt, project } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { seamChains } from './seam-chain';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import type { LayerCard, SheetLayers } from './sheet-layers';

type Stack = NonNullable<SheetLayers['stackedEdges']>[number];
type Span = { id: string; points: ShirtPoint[]; backward: boolean; length: number };
type Portion = (id: string, points: ShirtPoint[], reverse: boolean) => ShirtSide | undefined;
const near = (a: ShirtPoint, b: ShirtPoint) => dist(a, b) <= PATIMPORT.snapMm;

function walk(s: ShirtSide) {
  const path = [...(s.fitSewingSamples ?? [])];
  return s.walkBackward ? path.reverse() : path;
}

// Take only the short, unambiguous arc of the original stitching line.
// In particular an end of a split must stay on the same pattern piece.
export function shortArc(contour: readonly ShirtPoint[], start: ShirtPoint, end: ShirtPoint) {
  const ring = pathOf(contour, true);
  if (!ring || near(start, end)) return;
  const a = project(ring, start),
    b = project(ring, end);
  if (a.d > PATIMPORT.snapMm || b.d > PATIMPORT.snapMm) return;
  const forward = mod(b.s - a.s, ring.total);
  if (Math.abs(2 * forward - ring.total) <= PATIMPORT.snapMm) return;
  const backward = forward > ring.total / 2;
  const offset = (s: number) => mod(backward ? a.s - s : s - a.s, ring.total);
  const length = offset(b.s);
  const inside = ring.pts
    .map((p, i) => ({ p, at: offset(ring.cum[i]!) }))
    .filter((v) => v.at > 1e-6 && v.at < length - 1e-6)
    .sort((x, y) => x.at - y.at);
  const points = [pointAt(ring, a.s), ...inside.map((v) => v.p), pointAt(ring, b.s)];
  return { points, backward, length };
}

function between(f: ShirtFixture, id: string, a: ShirtPoint, b: ShirtPoint): Span | undefined {
  const outline = shirtStitchingContour(f, id);
  const arc = outline && shortArc(outline, a, b);
  return arc && { id, ...arc };
}

function parallel(f: ShirtFixture, from: string, to: string, points: ShirtPoint[]) {
  const a = f.pieces.find((p) => p.pieceId === from)?.sourceCenterMm;
  const b = f.pieces.find((p) => p.pieceId === to)?.sourceCenterMm;
  if (!a || !b || !points.length) return;
  const shifted = points.map((p) => ({ x: p.x - a.x + b.x, y: p.y - a.y + b.y }));
  const span = between(f, to, shifted[0]!, shifted.at(-1)!);
  const source = pathOf(shifted, false),
    target = span && pathOf(span.points, false);
  if (!source || !target || Math.abs(target.total - source.total) > PATIMPORT.snapMm) return;
  // Verify bends in both directions, including unequal sampling densities.
  if (
    source.pts.some((p) => project(target, p).d > PATIMPORT.snapMm) ||
    target.pts.some((p) => project(source, p).d > PATIMPORT.snapMm)
  )
    return;
  return span;
}

function finishTurn(
  f: ShirtFixture,
  stack: Stack,
  waist: ShirtSeam,
  split: ShirtSeam,
  end: ShirtSeam,
) {
  const { upper, lower } = stack;
  const [a, b] = seamChains(waist);
  const [strip, hosts] = a.length === 1 ? [a, b] : [b, a];
  const base = strip[0]!;
  if (strip.length !== 1 || base.pieceId !== upper || hosts.length < 2) return;
  const line = walk(base),
    mate = parallel(f, upper, lower, line);
  const turn = seamChains(end)
    .flat()
    .find((p) => p.pieceId === upper);
  if (!mate || !turn) return;
  const ends = walk(turn);
  const choices = [true, false].flatMap((first) => {
    const host = (first ? hosts[0] : hosts.at(-1))!;
    const side = seamChains(split)
      .flat()
      .filter((p) => p.pieceId === host.pieceId);
    if (side.length !== 1) return [];
    const panel = walk(host),
      edge = walk(side[0]!);
    if (!panel.length || !edge.length || !ends.length) return [];
    const foot = first ? panel[0]! : panel.at(-1)!;
    const start = first !== (waist.direction === 'reversed') ? line[0]! : line.at(-1)!;
    const free = [ends[0]!, ends.at(-1)!];
    const opposite = start === line[0] ? line.at(-1)! : line[0]!;
    if (free.some((p) => near(p, start)) || free.filter((p) => near(p, opposite)).length !== 1)
      return [];
    const cut = between(f, upper, start, free.find((p) => !near(p, opposite))!);
    if (!cut) return [];
    const inner = parallel(f, upper, lower, cut.points);
    if (!inner) return [];
    return [edge[0]!, edge.at(-1)!].flatMap((p) => {
      const own = between(f, host.pieceId, foot, p);
      return own && Math.abs(own.length - cut.length) <= PATIMPORT.snapMm
        ? [{ own, cut, inner }]
        : [];
    });
  });
  return choices.length === 1 ? { ...choices[0]!, base, mate } : undefined;
}

// The top of a pocket ends at the closing seam of its walls. Its width
// is independent of the width of the front panel and of the fly.
function catchWalls(f: ShirtFixture, opening: ShirtSeam, waist: ShirtSeam, walls: ShirtSeam) {
  const edges = seamChains(opening).flat(),
    closing = seamChains(walls).flat();
  if (edges.length !== 2 || closing.length !== 2) return;
  const front = seamChains(waist)
    .flat()
    .filter((h) => edges.some((e) => e.pieceId === h.pieceId));
  if (front.length !== 1) return;
  const host = front[0]!,
    outside = edges.find((e) => e.pieceId === host.pieceId);
  const lip = edges.find((e) => e !== outside);
  const edge = closing.find((e) => e.pieceId === lip?.pieceId),
    mate = closing.find((e) => e !== edge);
  if (
    !outside ||
    !lip ||
    !edge ||
    !mate ||
    mate.pieceId === edge.pieceId ||
    [outside, lip, edge, mate, host].some((e) => !e.fitSewingSamples?.length)
  )
    return;
  const end = (e: ShirtSide, first: boolean) => (first ? walk(e)[0]! : walk(e).at(-1)!);
  const choices = [true, false].flatMap((first) => {
    const start = end(outside, first);
    const origin = end(lip, first !== (opening.direction === 'reversed'));
    const path = walk(host);
    if (near(start, path.at(-1)!)) path.reverse();
    const line = pathOf(path, false);
    if (!line || !near(start, path[0]!)) return [];
    return [true, false].flatMap((atStart) => {
      const wall = between(f, edge.pieceId, origin, end(edge, atStart));
      if (!wall || wall.length > line.total + PATIMPORT.snapMm) return [];
      const inside = parallel(f, edge.pieceId, mate.pieceId, wall.points);
      if (
        !inside ||
        !near(inside.points.at(-1)!, end(mate, atStart !== (walls.direction === 'reversed')))
      )
        return [];
      const panel = between(
        f,
        host.pieceId,
        path[0]!,
        pointAt(line, Math.min(line.total, wall.length)),
      );
      return panel && Math.abs(panel.length - wall.length) <= PATIMPORT.snapMm
        ? [{ panel, wall, inside }]
        : [];
    });
  });
  return choices.length === 1 ? choices[0] : undefined;
}

// The same physical mark must be a stitch on all three plies. A signed
// amount before the notch is taken up in the other direction after it.
// This preserves the total length check, including any residual at the end.
export function matchPocketMark(f: ShirtFixture, toFront: ShirtSeam, toWall: ShirtSeam) {
  if (toFront.sideB !== toWall.sideA || toFront.direction !== 'same' || toWall.direction !== 'same')
    return;
  const register = (s: ShirtSeam) => {
    const next = { ...s, proportional: undefined, notchSections: true as const };
    const plan = pairShirtPatternSeam(f, next, seamSpacingMm);
    if (plan.status !== 'matched') return;
    const stops = sewingPathStops(plan.pairs);
    if (stops.length !== 3) return;
    const [start, mark, end] = stops.map((i) => plan.pairs[i]!);
    return { next, start: start!, mark: mark!, end: end! };
  };
  const host = register(toFront),
    bag = register(toWall);
  if (
    !host ||
    !bag ||
    dist(host.mark.b.pointMm, bag.mark.a.pointMm) > PATIMPORT.snapMm ||
    Math.abs(bag.mark.a.arcMm - bag.mark.b.arcMm) > PATIMPORT.snapMm
  )
    return;
  const { start, mark, end } = host;
  const ease = mark.b.arcMm - mark.a.arcMm;
  if (Math.abs(end.a.arcMm - end.b.arcMm) > PATIMPORT.snapMm) return;
  const sectionEase = [
    { section: sewingSectionKey(start, mark), easeMm: ease },
    { section: sewingSectionKey(mark, end), easeMm: -ease },
  ];
  return [{ ...host.next, sectionEase }, bag.next] as const;
}

export function finishSheetEdges(
  f: ShirtFixture,
  card: LayerCard,
  stacks: readonly Stack[],
  seams: ShirtSeam[],
  excluded: ReadonlySet<string>,
  skipped: string[],
  portion: Portion,
) {
  const ids = new Set<string>();
  const valid = new Set(
    card.seams
      .filter((r) => !r.stale && !r.review && r.status === 'confirmed')
      .map((r) => r.seam_key),
  );
  const read = (key: string) =>
    valid.has(key) && !excluded.has(key) ? seams.find((s) => s.id === key) : undefined;
  const side = (s?: Span) => s && portion(s.id, s.points, s.backward);
  function add(
    key: string,
    joins: readonly (readonly [string, string, ShirtSide | undefined, ShirtSide | undefined])[],
  ) {
    if (joins.some(([suffix, , a, b]) => !a || !b || seams.some((s) => s.id === key + suffix))) {
      skipped.push(...joins.map(([s]) => key + s));
      return;
    }
    for (const [suffix, name, a, b] of joins) {
      const id = key + suffix;
      ids.add(id);
      seams.push({
        id,
        name,
        operationNumber: seams.length + 1,
        sideA: a!,
        sideB: b!,
        direction: 'same',
        stitchOn: 'sewing',
        proportional: true,
      });
    }
  }
  const rows = card.seams
    .filter((r) => r.finishAt)
    .sort(
      (a, b) =>
        (read(a.turnUnderAt ?? '')?.operationNumber ?? Infinity) -
        (read(b.turnUnderAt ?? '')?.operationNumber ?? Infinity),
    );
  for (const row of rows) {
    const key = row.seam_key;
    const end = read(key),
      waist = read(row.turnUnderAt ?? ''),
      split = read(row.finishAt!);
    const stack = stacks.find((s) => s.seamId === key);
    const plan = stack && waist && split && end && finishTurn(f, stack, waist, split, end);
    const cut = side(plan?.cut);
    const joins = [
      ['-inside', 'inside waist', plan?.base, side(plan?.mate)],
      ['-split', 'split edge', side(plan?.own), cut],
      ['-inside-split', 'inside split edge', cut, side(plan?.inner)],
    ] as const;
    add(key, joins);
  }
  for (const row of card.seams) {
    if (!row.catchAt) continue;
    const edge = read(row.seam_key),
      waist = read(row.catchAt.waist),
      walls = read(row.catchAt.walls);
    const plan = edge && waist && walls && catchWalls(f, edge, waist, walls);
    const wall = side(plan?.wall);
    const start = seams.length;
    add(row.seam_key, [
      ['-top', 'pocket at waist', side(plan?.panel), wall],
      ['-inside-top', 'inside pocket at waist', wall, side(plan?.inside)],
    ]);
    if (row.catchAt.alignMark && seams.length === start + 2) {
      const match = matchPocketMark(f, seams[start]!, seams[start + 1]!);
      if (match) seams.splice(start, 2, ...match);
    }
  }
  return ids;
}

// The last section of a compound join is on the facing. Continue
// around the corner only for an explicitly selected short end, up
// to the actual mark on the shell. Never span the rest of the opening.
export function markedTurnEnd(
  contour: readonly ShirtPoint[],
  corner: ShirtPoint,
  back: ShirtPoint,
  marks: readonly ShirtPoint[],
  hem: readonly ShirtPoint[],
) {
  const ring = pathOf(contour, true);
  if (!ring || hem.length < 3 || near(hem[0]!, hem[1]!)) return;
  const tip = hem[0]!;
  // Stop at the first bend even if there are extra collinear samples.
  let stop = 1;
  while (stop + 1 < hem.length) {
    const chord = pathOf([tip, hem[stop + 1]!], false);
    if (!chord || hem.slice(1, stop + 1).some((q) => project(chord, q).d > PATIMPORT.snapMm)) break;
    stop++;
  }
  if (stop + 1 === hem.length) return;
  const used = shortArc(contour, corner, back);
  if (!used) return;
  const width = pathOf(hem.slice(0, stop + 1), false)!.total;
  const candidates = marks.flatMap((mark) => {
    const end = pointAt(ring, project(ring, mark).s);
    const arc = shortArc(contour, corner, end);
    if (
      !arc ||
      arc.backward === used.backward ||
      Math.abs(arc.length - width) > PATIMPORT.snapMm ||
      !contour.some((p) => near(p, end)) ||
      Math.abs(dist(corner, end) - arc.length) > PATIMPORT.snapMm
    )
      return [];
    return [arc];
  });
  return candidates.length === 1 ? { shell: candidates[0]!, end: hem[stop]! } : undefined;
}

export function catchTurnEnd(
  f: ShirtFixture,
  waist: ShirtSeam,
  cover: ShirtSeam,
  edge: ShirtSeam,
  strip: string,
  portion: Portion,
) {
  const [a, b] = seamChains(waist);
  const [turn, hosts] = a.length === 1 ? [a, b] : [b, a];
  const first = hosts[0] === cover.sideB;
  if (
    turn.length !== 1 ||
    turn[0]!.pieceId !== strip ||
    hosts.length < 2 ||
    first === (hosts.at(-1) === cover.sideB)
  )
    return;
  const band = walk(turn[0]!),
    front = walk(cover.sideA);
  const side = seamChains(edge)
    .flat()
    .find((s) => s.pieceId === strip);
  if (!side || !band.length || !front.length) return;
  const start = band.at(first !== (waist.direction === 'reversed') ? 0 : -1)!;
  const last = first !== (cover.direction === 'reversed');
  const corner = front.at(last ? 0 : -1)!;
  const back = front.at(last ? -1 : 0)!;
  const hem = walk(side);
  if (hem.length < 3 || near(hem[0]!, start) === near(hem.at(-1)!, start)) return;
  if (!near(hem[0]!, start)) hem.reverse();
  const id = cover.sideA.pieceId;
  const contour = shirtStitchingContour(f, id);
  const marks = shirtConstructionFeatures(f, id)?.notches.map((n) => n.seamSourceAt ?? n.at);
  if (!contour || !marks?.length) return;
  const pair = markedTurnEnd(contour, corner, back, marks, hem);
  const cut = pair && between(f, strip, start, pair.end);
  if (!cut || !pair || Math.abs(pair.shell.length - cut.length) > PATIMPORT.snapMm) return;
  const sideA = portion(id, pair.shell.points, pair.shell.backward);
  const sideB = portion(strip, cut.points, cut.backward);
  if (sideA && sideB) return { sideA, sideB };
}

import type { FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import { stationWeldMm } from './mesh-station';
import { dist, pathOf, pointAt, project } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import { sameRunLen } from 'lib/seams/resolve';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { seamSpacingMm } from './folded-seam';
import {
  layerGuidePath,
  surfaceStitchPoints,
  validateLayerGuides,
  type ShirtLayerGuide,
} from './layer-guides';
import { toPieceFraction } from './pattern-marks';
import { seamChains } from './seam-chain';
import type { SheetLayers } from './sheet-layers';
import { registeredSurfaceStitches } from './sheet-surfaces';
import { shortArc } from './sheet-band-joins';
import { shirtStitchingContour } from './sewing';
import type { RunEnds } from './sheet-walk';

const near = (a: ShirtPoint, b: ShirtPoint) => dist(a, b) <= PATIMPORT.snapMm;

type Station = { strip: ShirtPoint; host: ShirtPoint; pieceId: string };

// A seam can meet either or both sides of a junction. Take just one
// side of the already sewn pair. Never sew across a pocket opening.
export function crossingAt(
  junction: readonly Station[],
  seam: ShirtSeam,
  hem: readonly ShirtPoint[],
  stitches: readonly ShirtPoint[],
  hostId?: string,
) {
  if (seam.zipper || seam.stitchOn !== 'sewing') return;
  return crossingOn(junction, seamChains(seam).flat(), hem, stitches, hostId);
}

function crossingOn(
  junction: readonly Station[],
  sides: readonly Pick<ShirtSide, 'pieceId' | 'fitSewingSamples'>[],
  hem: readonly ShirtPoint[],
  stitches: readonly ShirtPoint[],
  hostId?: string,
) {
  const opposite = pathOf(hem, false);
  if (!opposite) return;
  const starts = sides.flatMap((side) => {
    const points = side.fitSewingSamples;
    if (!points || points.length < 2) return [];
    return junction.flatMap(({ strip, host, pieceId }) => {
      if (pieceId !== side.pieceId) return [];
      const start = near(points[0]!, host),
        end = near(points.at(-1)!, host);
      if (start === end) return [];
      const path = pathOf(start ? points : [...points].reverse(), false);
      return path ? [{ strip, path, pieceId }] : [];
    });
  });
  const selected = hostId === undefined ? starts : starts.filter((s) => s.pieceId === hostId);
  if (hostId !== undefined && selected.length !== 1) return;
  const first = selected[0];
  if (!first || starts.some((s) => !near(s.strip, first.strip))) return;
  const { strip, path, pieceId } = first;
  const { s, d } = project(opposite, strip);
  if (d < 1 || d > path.total || s <= PATIMPORT.snapMm || opposite.total - s <= PATIMPORT.snapMm)
    return;
  // Land on the nearest existing stitch of the opposite edge. A
  // second fixed point a fraction of a pitch away splits the same
  // mesh edge twice, leaving a sliver when the strip is remeshed.
  const foot = pointAt(opposite, s);
  const candidates = stitches
    .filter((p) => project(opposite, p).d <= PATIMPORT.snapMm)
    .sort((a, b) => dist(a, foot) - dist(b, foot));
  const end = candidates[0];
  if (
    !end ||
    dist(end, foot) > seamSpacingMm / 2 ||
    near(end, opposite.pts[0]!) ||
    near(end, opposite.pts.at(-1)!)
  )
    return;
  const length = dist(strip, end);
  if (length > path.total) return;
  const a = [strip, end];
  const b = path.pts.filter((_, i) => path.cum[i]! < length).concat(pointAt(path, length));
  const stations = 1 + Math.ceil(length / seamSpacingMm);
  if (surfaceStitchPoints(a, b, stations)) return { a, b, pieceId, stations };
}

// Reuse existing holes in a topstitch. A new interior vertex a
// fraction of a stitch away from a hole can leave a sliver.
export function followTopstitch(path: ReturnType<typeof crossingAt>, holes: readonly ShirtPoint[]) {
  if (!path) return;
  const onLine = holes.filter((p) => near(p, path.b.at(-1)!));
  if (onLine.length !== 1) return;
  const b = [...path.b.slice(0, -1), onLine[0]!];
  const aligned = surfaceStitchPoints(path.a, b, path.stations);
  if (!aligned || !aligned.b.every((q) => holes.some((p) => dist(p, q) <= stationWeldMm))) return;
  return { ...path, b };
}

// Locate each requested crossing in the sewing plan. A cut-edge offset
// or a fraction of the waistband would move it away from its notch
// when a panel is graded, mirrored or replaced by a facing.
export function stitchTurnedBands(
  f: ShirtFixture,
  stacks: NonNullable<SheetLayers['stackedEdges']>,
  reviewed: ReadonlySet<string>,
  unavailable: string[],
) {
  const card = f.sheetLayers?.card;
  const guides: ShirtLayerGuide[] = [];
  if (!card?.seams.some((r) => r.stitchAcross)) return guides;
  const surfaces = registeredSurfaceStitches(f);
  const step = (key: string) =>
    card.operations.find((o) => o.seamKeys?.includes(key))?.operationNumber;
  const keyOf = (value: string | { seamKey: string }) =>
    typeof value === 'string' ? value : value.seamKey;
  function read(key?: string) {
    const row = card?.seams.find((r) => r.seam_key === key);
    if (!key || !row || row.stale || row.review || row.status !== 'confirmed' || reviewed.has(key))
      return;
    return f.seams.find((s) => s.id === key);
  }
  for (const row of card.seams) {
    if (!row.stitchAcross) continue;
    const group = row.seam_key + '-across';
    const stack = stacks.find((s) => s.seamId === row.seam_key);
    const waist = read(row.turnUnderAt),
      edge = read(row.seam_key);
    const panel = stack && f.pieces.find((p) => p.pieceId === stack.upper);
    const hem =
      edge &&
      seamChains(edge)
        .flat()
        .find((s) => s.pieceId === panel?.pieceId)?.fitSewingSamples;
    const added: ShirtLayerGuide[] = [];
    if (
      waist &&
      panel &&
      hem &&
      edge &&
      edge.operationNumber < waist.operationNumber &&
      new Set(row.stitchAcross.map(keyOf)).size === row.stitchAcross.length
    ) {
      const plan = pairShirtPatternSeam(f, waist, seamSpacingMm);
      const far = pairShirtPatternSeam(f, edge, seamSpacingMm);
      if (plan.status === 'matched' && far.status === 'matched') {
        const stitches = far.pairs.flatMap(({ a, b }) =>
          [a, b].filter((p) => p.pieceId === panel.pieceId).map((p) => p.pointMm),
        );
        const points = plan.pairs.flatMap(({ a, b }) => {
          const [strip, host] = a.pieceId === panel.pieceId ? [a, b] : [b, a];
          return strip.pieceId === panel.pieceId && host.pieceId !== panel.pieceId
            ? [{ strip: strip.pointMm, host: host.pointMm, pieceId: host.pieceId }]
            : [];
        });
        for (const entry of row.stitchAcross) {
          const key = keyOf(entry);
          const seam = read(key);
          let path: ReturnType<typeof crossingAt>, label: string;
          const hosts =
            typeof entry === 'string'
              ? []
              : f.pieces.filter(
                  (p) => f.sheetLayers?.lineByPiece.get(p.pieceId) === entry.pieceLineKey,
                );
          if (typeof entry !== 'string' && hosts.length !== 1) break;
          const target = hosts[0]?.pieceId;
          if (seam) {
            if (seam.operationNumber >= waist.operationNumber) break;
            path = crossingAt(points, seam, hem, stitches, target);
            label = '#' + seam.operationNumber;
          } else {
            // A topstitch inside the shell is a valid continuation only
            // when it is registered, earlier and explicitly selected.
            const source = card.seams.find((r) => r.seam_key === key);
            const guide = f.layerGuides?.find((g) => g.id === key + '-0');
            const prior = step(key),
              attach = step(waist.id);
            if (
              !target ||
              !source ||
              source.kind !== 'surface' ||
              source.stale ||
              source.review ||
              source.side_b.length !== 1 ||
              reviewed.has(key) ||
              !guide ||
              !surfaces.has(guide.id) ||
              prior === undefined ||
              attach === undefined ||
              prior >= attach
            )
              break;
            const sides = [guide.a, guide.b].map((g) => ({
              pieceId: g.pieceId,
              fitSewingSamples: layerGuidePath(f, g),
            }));
            const match = surfaces.get(guide.id)!;
            const holes = target === guide.a.pieceId ? match.a : match.b;
            path = followTopstitch(crossingOn(points, sides, hem, stitches, target), holes);
            label = 'step ' + prior;
          }
          const base = path && f.pieces.find((p) => p.pieceId === path.pieceId);
          if (!path || !base) break;
          added.push({
            id: group + '-' + added.length,
            name: 'Stitch in seam · ' + label,
            afterSeamId: waist.id,
            fullSpan: true,
            stations: path.stations,
            a: { pieceId: panel.pieceId, points: path.a.map((p) => toPieceFraction(panel, p)) },
            b: { pieceId: base.pieceId, points: path.b.map((p) => toPieceFraction(base, p)) },
          });
        }
      }
    }
    try {
      validateLayerGuides(f, added);
    } catch {
      added.length = 0;
    }
    if (added.length === row.stitchAcross.length) guides.push(...added);
    else unavailable.push(group);
  }
  return guides;
}

export function coverAcrossFacing(
  fixture: ShirtFixture,
  waist: ShirtSeam,
  guide: ShirtLayerGuide,
  partial: ReadonlyMap<ShirtSide, RunEnds>,
  edgePortion: (id: string, points: ShirtPoint[], reverse: boolean) => ShirtSide | undefined,
) {
  const pairs = [];
  const cover = layerGuidePath(fixture, guide.b),
    facing = layerGuidePath(fixture, guide.a);
  for (const chain of seamChains(waist))
    for (const [i, host] of chain.entries()) {
      if (host.pieceId !== guide.b.pieceId || !host.fitSewingSamples) continue;
      const rest = [...partial].find(([s]) => s.fitSewingSamples === host.fitSewingSamples)?.[1];
      const free = rest?.from ?? rest?.to;
      if (!free || (rest?.from && rest.to)) continue;
      const contour = shirtStitchingContour(fixture, host.pieceId);
      for (const j of [i - 1, i + 1]) {
        const mate = chain[j];
        if (!contour || mate?.pieceId !== guide.a.pieceId || !mate.fitSewingSamples) continue;
        const start = host.fitSewingSamples.at(j < i !== !!host.walkBackward ? 0 : -1)!;
        const corner = mate.fitSewingSamples.at(j < i !== !!mate.walkBackward ? -1 : 0)!;
        if (![0, -1].some((k) => near(cover.at(k)!, start) && near(facing.at(k)!, corner)))
          continue;
        const arc = shortArc(contour, start, free),
          next = pathOf(mate.fitSewingSamples, false);
        if (!arc || !next || !sameRunLen(arc.length, next.total)) continue;
        const sideA = edgePortion(host.pieceId, arc.points, arc.backward);
        if (sideA)
          pairs.push({
            sideA,
            sideB: mate,
            direction: j < i ? ('reversed' as const) : ('same' as const),
          });
      }
    }
  return pairs.length === 1 ? pairs[0] : undefined;
}

// The first stitch is normally shared with the attachment seam. It
// already has an activation step in the solver. Do not pack the same
// pair again, even if the UI walks the two panels in opposite order.
export function startsOnSeam(
  mesh: Pick<FashionCraftInput, 'vertices' | 'seams' | 'panels'>,
  id: string,
  a: ShirtPoint,
  b: ShirtPoint,
  strip: string,
  host: string,
) {
  const match = (v: number, panel: string, p: ShirtPoint) => {
    const owner = mesh.panels.find((q) => q.id === panel);
    if (!owner || v < owner.vertexStart || v >= owner.vertexStart + owner.vertexCount) return false;
    const [x, y] = mesh.vertices[v]!.flat;
    return Math.hypot(x * 1000 - p.x, y * 1000 - p.y) <= stationWeldMm;
  };
  return mesh.seams.some(
    (s) =>
      s.id === id &&
      s.pairs.some(
        ([i, j]) =>
          (match(i, strip, a) && match(j, host, b)) || (match(j, strip, a) && match(i, host, b)),
      ),
  );
}

// For a turn already laid along its base, both lines must run away
// from the shared stitch in the same direction. If either side folds
// back, keep the staged approach until its supporting seam is closed.
export function alignedTurn(
  mesh: Pick<FashionCraftInput, 'vertices'>,
  row: readonly { a: FashionCraftAttachment; b: FashionCraftAttachment }[],
) {
  const component = (end: FashionCraftAttachment, axis: 0 | 1 | 2) =>
    end.vertices.reduce((sum, i, j) => sum + mesh.vertices[i]!.world[axis] * end.weights[j]!, 0);
  const axes = [0, 1, 2] as const;
  return (
    row.length > 1 &&
    row.slice(1).every((next, i) => {
      const prev = row[i]!;
      return (
        axes.reduce<number>(
          (dot, axis) =>
            dot +
            (component(next.a, axis) - component(prev.a, axis)) *
              (component(next.b, axis) - component(prev.b, axis)),
          0,
        ) > 0
      );
    })
  );
}

// The new cover and the waistband meet on the same facing. Splitting
// that short run independently makes adjacent holes on one layer and
// propagates the tiny interval to every other layer on subdivision.
// Reuse the holes in material order, preserving both original curves.
export function sharedFacingGrid(
  path: readonly ShirtPoint[],
  covering: NonNullable<ShirtSeam['notchPlan']>['pattern'],
  joining: NonNullable<ShirtSeam['notchPlan']>['pattern'],
  shortEnd = false,
) {
  const { pairs, chainMetrics } = covering;
  const [a, b] = chainMetrics.lengthsM.map((m) => m * 1000) as [number, number];
  if (
    path.length < 2 ||
    pairs.length < 3 ||
    !(a > 0 && b > 0) ||
    pairs.some((p) => p.notch) ||
    covering.geometry.a.length !== 1 ||
    covering.geometry.b.length !== 1
  )
    return;
  const start = pairs[0]!,
    end = pairs.at(-1)!;
  const forward = near(path[0]!, start.a.pointMm);
  const base = pathOf(forward ? path : [...path].reverse(), false);
  if (
    !base ||
    Math.abs(base.total - a) > 1e-6 ||
    !near(base.pts[0]!, start.a.pointMm) ||
    !near(base.pts.at(-1)!, end.a.pointMm)
  )
    return;
  const shared = joining.pairs
    .flatMap((p) => [p.a, p.b])
    .filter((p) => p.pieceId === start.b.pieceId);
  // A return can end at the corner of a longer, already sewn edge.
  // Its endpoint is the actual corner. Only reuse the holes that lie
  // on the straight part before the turn.
  if (shortEnd) {
    if (
      shared.length < pairs.length ||
      shared.some((q) => q.source !== 'sewing' || q.spanIndex !== shared[0]!.spanIndex)
    )
      return;
    if (!near(shared[0]!.pointMm, start.b.pointMm)) shared.reverse();
    const direct = pathOf([start.b.pointMm, end.b.pointMm], false);
    if (
      !direct ||
      Math.abs(direct.total - b) > PATIMPORT.snapMm ||
      !near(shared[0]!.pointMm, start.b.pointMm)
    )
      return;
    const hole = shared[pairs.length - 1]!;
    if (
      Math.abs(hole.arcMm - shared[0]!.arcMm) < b - stationWeldMm ||
      shared.slice(1, pairs.length - 1).some((q) => {
        const aim = project(direct, q.pointMm);
        return aim.d > 1e-5 || Math.abs(aim.s - Math.abs(q.arcMm - shared[0]!.arcMm)) > 1e-5;
      })
    )
      return;
    const dir = Math.sign(hole.arcMm - shared[0]!.arcMm);
    shared.splice(pairs.length - 1, shared.length, {
      ...end.b,
      arcMm: shared[0]!.arcMm + dir * b,
      spanIndex: shared[0]!.spanIndex,
    });
  }
  if (
    shared.length !== pairs.length ||
    shared.some((q) => q.source !== 'sewing' || q.spanIndex !== shared[0]!.spanIndex)
  )
    return;
  if (!near(shared[0]!.pointMm, start.b.pointMm)) shared.reverse();
  if (!near(shared[0]!.pointMm, start.b.pointMm) || !near(shared.at(-1)!.pointMm, end.b.pointMm))
    return;
  const arcs = shared.map((q) => Math.abs(q.arcMm - shared[0]!.arcMm));
  if (Math.abs(arcs.at(-1)! - b) > 1e-6) return;
  const weightsM = pairs.map(() => 0);
  for (let i = 1; i < arcs.length; i++) {
    const gap = arcs[i]! - arcs[i - 1]!;
    if (
      gap * Math.min(1, a / b) <= stationWeldMm ||
      gap * Math.max(1, a / b) > seamSpacingMm + 1e-6
    )
      return;
    const half = (gap * (1 + a / b)) / 4000;
    weightsM[i - 1]! += half;
    weightsM[i]! += half;
  }
  const aligned = pairs.map((p, i) => {
    if (!i || i === pairs.length - 1) return p;
    const v = arcs[i]!,
      u = (v * a) / b;
    return {
      a: { ...p.a, pointMm: pointAt(base, u), arcMm: u, spanArcMm: u },
      b: { ...p.b, pointMm: shared[i]!.pointMm, arcMm: v, spanArcMm: v },
    };
  });
  return { ...covering, pairs: aligned, chainMetrics: { ...chainMetrics, weightsM } };
}

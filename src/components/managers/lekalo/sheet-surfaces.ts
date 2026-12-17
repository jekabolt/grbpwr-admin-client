import { bridgeInPlace } from './sheet-band-bridge';
import { dist, pathOf, pointAt, project, type Path } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import { frameOf, rmsFit, runsOfPiece, runSamples, toUV, type PieceFrame } from 'lib/seams/frame';
import { sameRunLen } from 'lib/seams/resolve';
import { anchorOf } from 'lib/seams/anchor';
import { SEAMS } from 'lib/seams/types';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  layerGuidePath,
  shirtLayerGuideSchema,
  surfaceStitchPoints,
  validateLayerGuides,
  type ShirtLayerGuide,
} from './layer-guides';
import { patchSewingLine, translatedPath } from './sheet-patch';
import { toPieceFraction } from './pattern-marks';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import type { LayerCard } from './sheet-layers';
import { resolveSheetRuns } from './sheet-runs';
import { poseSize, type GradePanel } from './sheet-pockets';

type Runs = ReturnType<typeof resolveSheetRuns>;
type Anchor = LayerCard['seams'][number]['side_a'][number];
type Piece = ShirtFixture['pieces'][number];
const score = (a: Anchor, frame: ReturnType<typeof frameOf>, points: readonly ShirtPoint[]) =>
  rmsFit(
    a.samples.map((p) => [p.u, p.v]),
    runSamples(frame, { pts: points.map((p) => [p.x, p.y]) }),
  );

function findSurfaceLine(
  fixture: ShirtFixture,
  piece: Piece,
  a: Anchor,
  runs: Runs,
  mateLength?: number,
) {
  const geom = runs.byKey.get(a.piece_line_key);
  if (!geom || a.samples.length !== 5 || a.range_from || (a.range_to && a.range_to !== 1)) return;
  const frame = frameOf(geom, runs.grainDeg.get(a.piece_line_key));
  const candidates: { fit: number; line: Path; closed: boolean; run?: string }[] = [];
  function check(pts: ShirtPoint[], closed: boolean, run?: string) {
    const line = pathOf(pts, false);
    if (
      !line ||
      line.total < a.len_mm * SEAMS.lenRatio[0] ||
      line.total > a.len_mm * SEAMS.lenRatio[1]
    )
      return;
    // Grading can move a neighbouring mark closer to the stored samples.
    // Only rank open marks that can actually take the full mating edge.
    // A closed mark can match a single side or a chain, checked below.
    if (mateLength !== undefined && !closed && !sameRunLen(line.total, mateLength)) return;
    const fit = score(a, frame, line.pts);
    if (fit <= SEAMS.fitMax) candidates.push({ line, fit, closed, run });
  }
  if (mateLength !== undefined) {
    // The card's internal-line index also counts marks which the DXF editor
    // classifies separately. Locate by the five shape samples, not that index.
    for (const mark of shirtConstructionFeatures(fixture, piece.pieceId)?.internal ?? []) {
      const points = [...mark.pts];
      if (!mark.closed) {
        check(points, false);
        check([...points].reverse(), false);
      } else {
        if (points.length && dist(points[0]!, points.at(-1)!) === 0) points.pop();
        if (points.length < 3) continue;
        const origin = a.samples[0]!;
        for (let i = 0; i < points.length; i++) {
          // Reject impossible starts before building both walks of a long curve.
          const [u, v] = toUV(frame, [points[i]!.x, points[i]!.y]);
          if (Math.hypot(u - origin.u, v - origin.v) > SEAMS.fitMax * Math.sqrt(a.samples.length))
            continue;
          const ring = [...points.slice(i), ...points.slice(0, i), points[i]!];
          check(ring, true);
          check([...ring].reverse(), true);
        }
      }
    }
  } else {
    for (const run of runsOfPiece(geom, SEAMS.maxChain)) {
      check(
        run.pts.map(([x, y]) => ({ x, y })),
        false,
        run.id,
      );
    }
  }
  const [best, next] = candidates.sort((a, b) => a.fit - b.fit);
  if (!best || (next && next.fit - best.fit < SEAMS.tieMargin)) return;
  return best;
}

// For a closed welt mark the mate spans one long edge. Use the lower
// edge, leaving the middle opening free, with the right ends together.
export function lowerWeltLine(rectangle: Path, mateLength: number) {
  return weltLine(rectangle, mateLength, 'lower');
}

function weltLine(rectangle: Path, mateLength: number, edge: 'lower' | 'upper' = 'lower') {
  if (rectangle.pts.length !== 5) return;
  const edges = rectangle.pts.slice(1).map((p, i) => [rectangle.pts[i]!, p] as const);
  const matching = edges.filter(([p, q]) => sameRunLen(dist(p, q), mateLength));
  if (
    matching.length !== 2 ||
    edges.some(([p, q]) => dist(p, q) > mateLength && !sameRunLen(dist(p, q), mateLength))
  )
    return;
  const [first, second] = matching.sort(([a, b], [c, d]) => a.y + b.y - c.y - d.y);
  if (first![0].y + first![1].y === second![0].y + second![1].y) return;
  return pathOf(edge === 'upper' ? second! : first!, false);
}

// innerAnchor stores the five stations in the host frame rounded
// to thousandths. A rigid mark can stay at the same distances from
// two edges while the rest of the panel grows around it.
function registeredRing(line: Path, a: Anchor, frame: PieceFrame, origin: PieceFrame) {
  if (frame.deg !== origin.deg || Math.round(line.total * 10) !== Math.round(a.len_mm * 10))
    return false;
  const samples = runSamples(frame, { pts: line.pts.map((p) => [p.x, p.y]) });
  const matches = (axis: 0 | 1, factor: number) =>
    [0, 1].some((corner) =>
      samples.every((sample, i) => {
        const expected = axis ? a.samples[i]!.v : a.samples[i]!.u;
        const at = corner + (sample[axis] - corner) * factor;
        return expected > 0 && expected < 1 && Math.round(at * 1000) / 1000 === expected;
      }),
    );
  return matches(0, frame.w / origin.w) && matches(1, frame.h / origin.h);
}

function gradedRing(
  fixture: ShirtFixture,
  row: LayerCard['seams'][number],
  piece: Piece,
  mate: number,
  runs: Runs,
  read: GradePanel,
) {
  const card = fixture.sheetLayers?.card;
  const a = row.side_a[0]!,
    key = a.piece_line_key;
  const geom = runs.byKey.get(key);
  if (
    !card ||
    !geom ||
    !a.contour_sig ||
    a.samples.length !== 5 ||
    a.range_from ||
    (a.range_to && a.range_to !== 1)
  )
    return;
  const rings = (shirtConstructionFeatures(fixture, piece.pieceId)?.internal ?? []).filter(
    (mark) => mark.closed && (mark.pts.length === 4 || mark.pts.length === 5),
  );
  if (!rings.length) return;
  const frame = frameOf(geom, runs.grainDeg.get(key));
  // The placement and stitch must name both of the same outlines
  // in the card, including their original contour signatures.
  const mateAnchor = row.side_b[0]!;
  const same = (x: Anchor, y: Anchor) =>
    x.piece_line_key === y.piece_line_key && x.contour_sig && x.contour_sig === y.contour_sig;
  const poses = card.seams.filter(
    (p) =>
      p.kind === 'pose' &&
      p.status === 'confirmed' &&
      !p.stale &&
      p.side_a.length === 1 &&
      p.side_b.length === 1 &&
      p.side_a[0]!.placement &&
      same(p.side_b[0]!, a) &&
      same(p.side_a[0]!, mateAnchor),
  );
  if (poses.length !== 1) return;
  const size = poseSize(fixture, row, poses[0]!, read);
  const panel = size && read(key, size);
  if (!size || !panel) return;
  const source = resolveSheetRuns({ ...card, seams: [] }, [panel], size);
  const origin = frameOf(source.byKey.get(key)!, source.grainDeg.get(key));
  let match: Path | undefined;
  for (const mark of rings) {
    const points = [...mark.pts];
    if (dist(points[0]!, points.at(-1)!) === 0) points.pop();
    if (points.length !== 4) continue;
    for (let i = 0; i < points.length; i++) {
      const start = [...points.slice(i), ...points.slice(0, i), points[i]!];
      for (const walk of [start, [...start].reverse()]) {
        const path = pathOf(walk, false);
        if (!path || !lowerWeltLine(path, mate) || !registeredRing(path, a, frame, origin))
          continue;
        if (match) return;
        match = path;
      }
    }
  }
  return match && { closed: true, line: match };
}

// An open internal line spanning an entire panel can move in the normalized
// frame when the panel is graded. Match both ends on the original outline
// and the whole mating edge before using points from the new size.
export function registeredOpenMark(
  contour: readonly ShirtPoint[],
  marks: readonly (readonly ShirtPoint[])[],
  mate: Path,
) {
  const ring = pathOf([...contour], true);
  if (!ring) return;
  const position = (point: ShirtPoint) => {
    const hit = project(ring, point);
    if (hit.d > 0.001) return;
    const vertex = ring.pts.findIndex((p) => dist(point, p) <= 0.001);
    return vertex >= 0 ? 'v' + vertex : 'e' + ring.cum.findLastIndex((s) => s <= hit.s);
  };
  const matches = [];
  for (const mark of marks) {
    const line = pathOf([...mark], false);
    if (!line || Math.abs(line.total - mate.total) > 0.001) continue;
    const from = position(line.pts[0]!),
      to = position(line.pts.at(-1)!);
    if (!from || !to || from === to) continue;
    for (const reverse of [false, true]) {
      if (translatedPath(line, mate, reverse, 0.001))
        matches.push({ line, from, to, reverse, count: ring.pts.length });
    }
  }
  return matches.length === 1 ? matches[0] : undefined;
}

function gradedOpenMark(
  fixture: ShirtFixture,
  row: LayerCard['seams'][number],
  piece: Piece,
  mate: { line: Path; run: string },
  runs: Runs,
  read: GradePanel,
) {
  const card = fixture.sheetLayers?.card,
    size = row.anchored_size;
  const a = row.side_a[0]!,
    b = row.side_b[0]!;
  if (
    !card ||
    !size ||
    size === fixture.projection.sizeToken ||
    row.review ||
    !fixture.sizeOptions.includes(size) ||
    row.fitting !== 'verify' ||
    row.direction !== 'unknown' ||
    [a, b].some((s) => s.samples.length !== 5 || s.range_from || (s.range_to && s.range_to !== 1))
  )
    return;
  const host = read(a.piece_line_key, size),
    other = read(b.piece_line_key, size);
  const contour = shirtStitchingContour(fixture, piece.pieceId);
  if (!host?.openMarks || !other || !contour || host.key === other.key) return;
  const source = resolveSheetRuns({ ...card, seams: [] }, [host, other], size);
  const panel = source.byKey.get(other.key)!;
  const edges = runsOfPiece(panel, SEAMS.maxChain).filter((edge) => {
    if (edge.notches !== b.notches || Math.round(edge.lenMm * 10) / 10 !== b.len_mm) return false;
    const exact = anchorOf(panel, edge, source.grainDeg.get(other.key));
    return exact.samples.every(([x, y], i) => x === b.samples[i]!.u && y === b.samples[i]!.v);
  });
  const edge = edges[0],
    target = runs.byKey.get(other.key);
  if (
    !edge ||
    edges.length !== 1 ||
    !target ||
    target.edges.length !== panel.edges.length ||
    edge.id !== mate.run ||
    !runsOfPiece(target, SEAMS.maxChain).some((r) => r.id === mate.run && r.notches === b.notches)
  )
    return;
  const original = pathOf(
    edge.pts.map(([x, y]) => ({ x, y })),
    false,
  );
  const old = original && registeredOpenMark(host.contour, host.openMarks, original);
  if (!old || Math.round(old.line.total * 10) / 10 !== a.len_mm) return;
  const frame = frameOf(source.byKey.get(host.key)!, source.grainDeg.get(host.key));
  const stations = runSamples(frame, { pts: old.line.pts.map((p) => [p.x, p.y]) });
  if (
    !stations.every(
      ([x, y], i) =>
        Math.round(x * 1000) / 1000 === a.samples[i]!.u &&
        Math.round(y * 1000) / 1000 === a.samples[i]!.v,
    )
  )
    return;
  const marks = shirtConstructionFeatures(fixture, piece.pieceId)
    ?.internal.filter((m) => !m.closed)
    .map((m) => m.pts);
  const current = marks && registeredOpenMark(contour, marks, mate.line);
  if (
    !current ||
    old.count !== current.count ||
    old.from !== current.from ||
    old.to !== current.to ||
    old.reverse !== current.reverse
  )
    return;
  return { closed: false, line: current.line };
}

function segment(line: Path, start: number, end: number) {
  return [
    pointAt(line, start),
    ...line.pts.filter((_, i) => line.cum[i]! > start && line.cum[i]! < end),
    pointAt(line, end),
  ];
}

// A shorter top edge may replace the end of a longer one once the
// two panels are joined along an internal line. Identify that corner
// from the actual earlier stitch, never by balancing the total length.
export function surfaceJunction(
  line: Path,
  range: readonly [number, number],
  original: number,
  next: Path,
  onLine: readonly ShirtPoint[],
  onNext: readonly ShirtPoint[],
) {
  const [a, b] = range;
  if ((a === 0) === (b === 1) || a < 0 || a >= b || b > 1 || onLine.length < 2 || onNext.length < 2)
    return;
  const from = a > 0;
  const omitted = original * (from ? a : 1 - b);
  if (!sameRunLen(next.total, omitted)) return;
  const candidates: number[] = [];
  for (const end of [0, -1]) {
    const p = project(line, onLine.at(end)!);
    if (p.d > PATIMPORT.snapMm || p.s <= 0 || p.s >= line.total) continue;
    const replacement = from ? p.s : line.total - p.s;
    if (!sameRunLen(replacement, omitted) || !sameRunLen(replacement, next.total)) continue;
    const corner = onNext.at(end)!;
    const sides = [next.pts[0]!, next.pts.at(-1)!].filter(
      (q) => dist(corner, q) <= PATIMPORT.snapMm,
    );
    if (sides.length === 1) candidates.push(p.s / line.total);
  }
  if (candidates.length !== 1) return;
  const t = candidates[0]!;
  return from ? ([t, b] as [number, number]) : ([a, t] as [number, number]);
}

const unchanged = (a: ShirtLayerGuide['a'], b: ShirtLayerGuide['a']) =>
  a.pieceId === b.pieceId &&
  a.points.length === b.points.length &&
  a.points.every((p, i) => dist(p, b.points[i]!) <= Number.EPSILON);

// An edit to the pitch alone keeps the anchors of a registered line.
// Older edited guides without this intent must keep their interior tacks.
export function preserveGuideEnds(fixture: ShirtFixture, draft: ShirtLayerGuide) {
  const saved = fixture.layerGuides ?? [];
  const prior = saved.find((g) => g.id === draft.id);
  if (
    !prior ||
    prior.afterSeamId !== draft.afterSeamId ||
    !unchanged(prior.a, draft.a) ||
    !unchanged(prior.b, draft.b) ||
    !registeredSurfaceStitches(fixture).has(prior.id)
  )
    return draft;
  const guide = {
    ...draft,
    a: prior.a,
    b: prior.b,
    fullSpan: prior.fullSpan,
    keepEnds: true as const,
  };
  const layerGuides = saved.map((g) => (g.id === guide.id ? guide : g));
  if (!registeredSurfaceStitches({ ...fixture, layerGuides }).has(guide.id))
    throw new Error('Adjust the stitch count to include both ends and every turn.');
  return guide;
}

// Imported lines can meet on the same panel. Only sew a common end if
// both parts still share an earlier seam there in the active assembly.
// A hand-drawn or reshaped guide keeps its own interior placement tacks.
export function registeredSurfaceStitches(fixture: ShirtFixture) {
  const found = new Map<string, NonNullable<ReturnType<typeof surfaceStitchPoints>>>();
  const { card, guides } = fixture.sheetLayers ?? {};
  if (!card || !guides?.length || !fixture.layerGuides?.length) return found;
  const rows = new Map(
    card.seams
      .filter(
        (r) =>
          r.status === 'confirmed' &&
          !r.review &&
          (!r.stale || (r.kind === 'surface' && r.fitting === 'verify' && r.anchored_size)),
      )
      .map((r) => [r.seam_key, r]),
  );
  const steps = new Map<string, number>();
  for (const op of card.operations)
    for (const key of op.seamKeys ?? [])
      steps.set(key, Math.min(steps.get(key) ?? Infinity, op.operationNumber));
  const insert = bridgeInPlace(fixture);
  for (const g of insert?.guides ?? []) {
    const points = surfaceStitchPoints(
      layerGuidePath(fixture, g.a),
      layerGuidePath(fixture, g.b),
      g.stations,
    );
    if (points) found.set(g.id, points);
  }
  const current = new Map(fixture.layerGuides.map((g) => [g.id, g]));
  for (const base of fixture.sheetLayers?.turnStitches ?? []) {
    const g = current.get(base.id);
    if (
      !g ||
      !g.fullSpan ||
      (g.stations !== base.stations && !g.keepEnds) ||
      g.afterSeamId !== base.afterSeamId ||
      !unchanged(base.a, g.a) ||
      !unchanged(base.b, g.b)
    )
      continue;
    const points = surfaceStitchPoints(
      layerGuidePath(fixture, g.a),
      layerGuidePath(fixture, g.b),
      g.stations,
    );
    if (points) found.set(g.id, points);
  }
  for (const [key, row] of rows) {
    const step = steps.get(key);
    if (row.kind !== 'surface' || step === undefined || !row.side_b.length) continue;
    const joins = row.side_b.flatMap((_, i) => {
      const id = key + '-' + i;
      const base = guides.find((g) => g.id === id),
        guide = current.get(id);
      if (
        !base ||
        !guide ||
        (guide.stations !== base.stations && !guide.keepEnds) ||
        !unchanged(base.a, guide.a) ||
        !unchanged(base.b, guide.b)
      )
        return [];
      const a = layerGuidePath(fixture, guide.a),
        b = layerGuidePath(fixture, guide.b);
      const points = surfaceStitchPoints(a, b, guide.stations);
      if (!points) return [];
      const path = pathOf(a, false)!,
        mate = pathOf(b, false)!;
      const full =
        base.fullSpan &&
        guide.fullSpan &&
        row.side_b.length === 1 &&
        translatedPath(path, mate, false, 0.001) &&
        !translatedPath(path, mate, true, 0.001);
      if (row.stale && !full) return [];
      return [
        {
          id,
          part: guide.a.pieceId,
          host: guide.b.pieceId,
          points,
          full,
          aligned: translatedPath(path, mate, false) && !translatedPath(path, mate, true),
        },
      ];
    });
    if (joins.length !== row.side_b.length || !joins.some((j) => j.aligned)) continue;
    // A single straight, unmarked edge has no unique starting end.
    if (joins.length === 1 && !joins[0]!.points.hasCorner && !joins[0]!.full) continue;
    const continuous = joins.slice(1).every((right, i) => {
      const left = joins[i]!;
      if (
        left.host !== right.host ||
        left.part === right.part ||
        dist(left.points.b.at(-1)!, right.points.b[0]!) > PATIMPORT.snapMm
      )
        return false;
      const matching = fixture.seams.filter((s) => {
        if (
          !rows.has(s.id) ||
          (steps.get(s.id) ?? Infinity) >= step ||
          s.zipper ||
          s.sideATail?.length ||
          s.sideBTail?.length
        )
          return false;
        const [a, b] = s.sideA.pieceId === left.part ? [s.sideA, s.sideB] : [s.sideB, s.sideA];
        if (a.pieceId !== left.part || b.pieceId !== right.part) return false;
        const x = a.fitSewingSamples,
          y = b.fitSewingSamples;
        if (!x?.length || !y?.length) return false;
        const reversed =
          (Boolean(a.walkBackward) !== Boolean(b.walkBackward)) !== (s.direction === 'reversed');
        return [0, -1].some(
          (k) =>
            dist(x.at(k)!, left.points.a.at(-1)!) <= PATIMPORT.snapMm &&
            dist(y.at(reversed ? -1 - k : k)!, right.points.a[0]!) <= PATIMPORT.snapMm,
        );
      });
      return matching.length === 1;
    });
    if (continuous) for (const j of joins) found.set(j.id, j.points);
  }
  return found;
}

// The interior guide count describes the number of intervals needed
// for the imported pitch. Including both ends needs one more point.
// Do this only on import, never borrowing a station from another row.
export function sizeSurfaceGuides(fixture: ShirtFixture, guides: ShirtLayerGuide[]) {
  if (!guides.length) return guides;
  const stitches = registeredSurfaceStitches({ ...fixture, layerGuides: guides });
  return guides.map((g) => (stitches.has(g.id) ? { ...g, stations: g.stations + 1 } : g));
}

// Match an internal sewing step to a gap in the ordered edge seams.
// Only a fresh import may provide this default. An unknown, skipped or
// conflicting step must not move any constraint ahead of an active seam.
export function orderSurfaceGuides(fixture: ShirtFixture, guides: ShirtLayerGuide[]) {
  const card = fixture.sheetLayers?.card;
  if (!card || !guides.length) return guides;
  const live = new Set(
    card.seams
      .filter((r) => r.status === 'confirmed' && !r.stale && !r.review)
      .map((r) => r.seam_key),
  );
  const order = new Map<string, number>();
  for (const op of card.operations)
    for (const id of op.seamKeys ?? []) {
      if (!live.has(id)) continue;
      order.set(id, order.has(id) ? NaN : op.operationNumber);
    }
  const active = fixture.seams.filter((s) => Number.isFinite(order.get(s.id)));
  const exact = registeredSurfaceStitches({ ...fixture, layerGuides: guides });
  return guides.map((g) => {
    if (g.afterSeamId || !exact.has(g.id)) return g;
    const step = order.get(g.id.replace(/-\d+$/, ''));
    if (step === undefined || !Number.isFinite(step)) return g;
    if (active.some((s) => order.get(s.id) === step)) return g;
    const before = active.filter((s) => order.get(s.id)! < step);
    const after = active.filter((s) => order.get(s.id)! > step);
    const start = before.at(-1),
      next = after[0];
    if (
      !start ||
      !next ||
      start.operationNumber + 1 !== next.operationNumber ||
      before.some(
        (s) => s.operationNumber > start.operationNumber || order.get(s.id)! > order.get(start.id)!,
      ) ||
      after.some(
        (s) => s.operationNumber < next.operationNumber || order.get(s.id)! < order.get(next.id)!,
      )
    )
      return g;
    return { ...g, afterSeamId: start.id };
  });
}

// These rows join an edge to the inside of a panel. They do not have
// two selectable seam spans and are never candidates for an edge repair.
export function surfaceStitchPlan(fixture: ShirtFixture) {
  const { card, guides, unresolved } = fixture.sheetLayers ?? {};
  if (!card) return [];
  const pieces = new Set(fixture.pieces.map((p) => p.pieceId));
  const active = new Map(
    fixture.layerGuides
      ?.filter((g) => pieces.has(g.a.pieceId) && pieces.has(g.b.pieceId))
      .map((g) => [g.id, g]),
  );
  const exact = registeredSurfaceStitches({ ...fixture, layerGuides: [...active.values()] });
  const review = card.seams.filter((r) => r.kind === 'surface' && r.status === 'confirmed');
  const groups = review.map((row) => ({
    key: row.seam_key,
    count: row.side_b.length,
    steps: card.operations
      .filter((op) => op.seamKeys?.includes(row.seam_key))
      .map((op) => op.operationNumber),
  }));
  for (const op of card.operations)
    if (op.bridgeTurns)
      groups.push({
        key: 'bridge-' + op.operationNumber,
        count: 2,
        steps: [op.operationNumber],
      });
  for (const row of card.seams)
    if (row.stitchAcross)
      groups.push({
        key: row.seam_key + '-across',
        count: row.stitchAcross.length,
        steps: card.operations
          .filter((op) => row.turnUnderAt && op.seamKeys?.includes(row.turnUnderAt))
          .map((op) => op.operationNumber),
      });
  return groups
    .map(({ key, steps, count }) => {
      const paths = Array.from({ length: count }, (_, i) => i).flatMap((i) => {
        const id = key + '-' + i;
        const guide = active.get(id);
        if (!guide || !guides?.some((g) => g.id === id)) return [];
        const a = pathOf(layerGuidePath(fixture, guide.a), false);
        const b = pathOf(layerGuidePath(fixture, guide.b), false);
        if (!a || !b || a.total < 1 || b.total < 1) return [];
        const pinned = exact.get(id);
        const inset = (length: number) => (pinned ? 0 : length / (guide.stations + 1));
        return [
          {
            id,
            part: guide.a.pieceId,
            host: guide.b.pieceId,
            stations: guide.stations,
            after: guide.afterSeamId
              ? fixture.seams.find((s) => s.id === guide.afterSeamId)?.operationNumber
              : undefined,
            a: a.total,
            b: b.total,
            differenceMm: b.total - a.total,
            differencePercent: (100 * (b.total - a.total)) / a.total,
            insetA: inset(a.total),
            insetB: inset(b.total),
            corners: pinned?.hasCorner,
          },
        ];
      });
      const unavailable = !!unresolved?.surfaces.includes(key);
      const missing = unavailable || !paths.length || paths.length !== count;
      return { key, steps, paths, missing, unavailable };
    })
    .sort((a, b) => (a.steps[0] ?? Infinity) - (b.steps[0] ?? Infinity));
}

// A straight join has a known orientation if both recorded placements
// agree without rotation or reflection, and a single line spans the
// host from boundary to boundary with exactly the same shape as its mate.
function fullSurfaceSpan(
  fixture: ShirtFixture,
  row: LayerCard['seams'][number],
  piece: Piece,
  mate: Path,
  line: Path,
  reverse: boolean,
) {
  const host = row.side_a[0]!,
    part = row.side_b[0]!;
  const a = host.placement,
    b = part.placement;
  if (
    row.review ||
    !row.anchored_size ||
    row.fitting !== 'verify' ||
    row.direction !== 'unknown' ||
    !a ||
    !b ||
    a.flip ||
    b.flip ||
    a.rot_deg ||
    b.rot_deg ||
    a.x_mm !== b.x_mm ||
    a.y_mm !== b.y_mm ||
    !part.notches ||
    !translatedPath(line, mate, reverse, 0.001)
  )
    return false;
  const contour = shirtStitchingContour(fixture, piece.pieceId);
  const marks = shirtConstructionFeatures(fixture, piece.pieceId)
    ?.internal.filter((m) => !m.closed)
    .map((m) => m.pts);
  const match = marks && contour && registeredOpenMark(contour, marks, mate);
  return (
    match &&
    match.line.pts.length === line.pts.length &&
    match.line.pts.every((p, i) => dist(p, line.pts[i]!) <= 0.001)
  );
}

export function sheetSurfaceGuides(
  fixture: ShirtFixture,
  card: LayerCard,
  byLine: Map<string, Piece>,
  runs: Runs,
  grade?: GradePanel,
) {
  const guides: ShirtLayerGuide[] = [];
  const zones: ReadonlySet<string>[] = [];
  const unresolved: string[] = [];
  const endpoint = (p: Piece, pts: ShirtPoint[]) => ({
    pieceId: p.pieceId,
    points: pts.map((point) => toPieceFraction(p, point)),
  });
  for (const row of card.seams) {
    if (row.kind !== 'surface' || row.status !== 'confirmed') continue;
    const key = row.seam_key;
    const [host] = row.side_a;
    const piece = host && byLine.get(host.piece_line_key);
    if (
      (row.stale && row.fitting !== 'verify') ||
      !piece ||
      row.side_a.length !== 1 ||
      !/^i\d+$/.test(host!.edge_hint)
    ) {
      unresolved.push(key);
      continue;
    }
    const parts = row.side_b.flatMap((a) => {
      const panel = byLine.get(a.piece_line_key);
      const edge = panel && findSurfaceLine(fixture, panel, a, runs);
      return panel && edge?.run ? [{ panel, line: edge.line, run: edge.run }] : [];
    });
    const length = parts.reduce((sum, p) => sum + p.line.total, 0);
    if (!parts.length || parts.length !== row.side_b.length) {
      unresolved.push(key);
      continue;
    }
    const mark =
      findSurfaceLine(fixture, piece, host!, runs, length) ??
      (grade && parts.length === 1
        ? gradedRing(fixture, row, piece, length, runs, grade) ??
          gradedOpenMark(fixture, row, piece, parts[0]!, runs, grade)
        : undefined);
    const patch =
      mark?.closed && parts.every((p) => p.panel === parts[0]?.panel)
        ? patchSewingLine(
            mark.line,
            parts.map((p) => p.line),
            row.direction,
          )
        : undefined;
    const line = mark?.closed
      ? patch?.line ?? weltLine(mark.line, length, row.weltEdge)
      : mark?.line;
    if (!line || !sameRunLen(line.total, length)) {
      unresolved.push(key);
      continue;
    }
    let start = 0;
    const reverse = patch?.reversed ?? row.direction === 'reversed';
    const joins = (reverse ? [...parts].reverse() : parts).map(
      ({ panel, line: part }, i): ShirtLayerGuide => {
        const end = start + (part.total * line.total) / length;
        const hostPts = segment(line, start, end);
        start = end;
        const partPts = [...part.pts];
        const a = hostPts[0]!,
          b = hostPts.at(-1)!,
          c = partPts[0]!,
          d = partPts.at(-1)!;
        const backwards =
          reverse ||
          (!patch &&
            row.direction === 'unknown' &&
            (b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y) < 0);
        if (backwards) partPts.reverse();
        return {
          id: key + '-' + i,
          name: 'surface seam',
          a: endpoint(panel, partPts),
          b: endpoint(piece, hostPts),
          ...(!mark?.closed &&
          parts.length === 1 &&
          fullSurfaceSpan(fixture, row, piece, part, line, backwards)
            ? { fullSpan: true as const }
            : {}),
          stations: Math.max(2, Math.ceil(part.total / 14)),
        };
      },
    );
    try {
      for (const join of joins) shirtLayerGuideSchema.parse(join);
      validateLayerGuides(fixture, [...guides, ...joins]);
      guides.push(...joins);
      if (new Set(parts.map((p) => p.panel.pieceId)).size > 1)
        zones.push(new Set(parts.map((p) => p.run)));
    } catch {
      unresolved.push(key);
    }
  }
  return { guides, unresolved, zones };
}

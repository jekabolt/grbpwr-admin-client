import { mapCutSpanToSewing, type Point } from './authored-yoke';
import { stationWeldMm } from './mesh-station';
import { minimumNotchSectionMm } from './seam-span';
import { sameRunLen } from 'lib/seams/resolve';
import { SKELETON } from 'lib/assembly-skeleton/types';

export type SavedSewingSpan = Readonly<{
  pieceId: string;
  /** Saved cut span, in its contour order. All coordinates and lengths are millimetres. */
  cutStations: readonly Point[];
  /** A closed authored inner contour, when the side was originally selected on the cut. */
  sewingContour?: readonly Point[];
  /** An already selected inner span, in the same orientation as cutStations. */
  sewingPath?: readonly Point[];
  walkBackward?: boolean;
}>;

export type SewingNotch = Readonly<{
  spanIndex: number;
  /** Base of the notch in the piece's material chart. */
  point: Point;
  /** Supply only for explicit correspondences. Otherwise match the ordered notches. */
  matchKey?: string;
  sourceId?: string;
  on?: 'cut' | 'sewing';
}>;

export type SavedSewingSide = Readonly<{
  /** Head followed by the saved tails. */
  spans: readonly SavedSewingSpan[];
  /** In traversal order after per-span walkBackward and before global B reversal. */
  notches?: readonly SewingNotch[];
}>;

type Geometry = 'sewing' | 'cut';
type Side = 'a' | 'b';
type FailureCode =
  | 'path-invalid'
  | 'inner-span-ambiguous'
  | 'notch-count'
  | 'notch-identity'
  | 'notch-location'
  | 'notch-order';

type Ambiguous = Readonly<{
  status: 'ambiguous';
  code: FailureCode;
  message: string;
  side?: Side;
  spanIndex?: number;
  notchIndex?: number;
}>;

type SpanGeometry = Readonly<{
  pieceId: string;
  spanIndex: number;
  source: Geometry;
  lengthMm: number;
}>;

export type SewingPathStation = Readonly<{
  pieceId: string;
  spanIndex: number;
  source: Geometry;
  pointMm: Point;
  /** Continuous chain distance, without the flat-chart gap between pieces. */
  arcMm: number;
  spanArcMm: number;
}>;

type MatchedNotch = Readonly<{ a: SewingNotch; b: SewingNotch }>;
type Pair = Readonly<{ a: SewingPathStation; b: SewingPathStation; notch?: MatchedNotch }>;

type Matched = Readonly<{
  status: 'matched';
  interpolated?: true;
  geometry: Readonly<{ a: readonly SpanGeometry[]; b: readonly SpanGeometry[] }>;
  pairs: readonly Pair[];
  chainMetrics: Readonly<{ lengthsM: readonly [number, number]; weightsM: readonly number[] }>;
}>;

export type PairedSewingPaths = Ambiguous | Matched;

type Segment = Readonly<{ a: Point; b: Point; length: number; start: number }>;
type Path = Readonly<{ segments: readonly Segment[]; length: number }>;
type CutAnchor = Readonly<{ cut: Point; arcMm: number }>;
type Run = SpanGeometry &
  Readonly<{
    cut: Path;
    sewing: Path;
    cutAnchors?: readonly CutAnchor[];
    start: number;
    end: number;
  }>;
type Chain = Readonly<{ runs: readonly Run[]; length: number }>;
type ProjectedNotch = Readonly<{ mark: SewingNotch; arcMm: number }>;

const epsilonMm = 1e-6;
const notchProjectionMm = 2;
const projectionTieMm = 0.02;
const ambiguousBranchesMm = 1;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const clamp = (x: number) => Math.max(0, Math.min(1, x));

function polyline(points: readonly Point[]): Path | undefined {
  let total = 0;
  const segments: Segment[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = distance(a, b);
    if (!Number.isFinite(length)) return;
    if (length <= epsilonMm) continue;
    segments.push({ a, b, length, start: total });
    total += length;
  }
  return segments.length ? { segments, length: total } : undefined;
}

function sample(path: Path, arcMm: number): Point {
  const edge = path.segments.find((v) => arcMm <= v.start + v.length) ?? path.segments.at(-1)!;
  return mix(edge.a, edge.b, clamp((arcMm - edge.start) / edge.length));
}

function project(path: Path, target: Point, knownArcMm?: number) {
  const possibilities = path.segments.map(({ a, b, start, length }) => {
    const dot = (target.x - a.x) * (b.x - a.x) + (target.y - a.y) * (b.y - a.y);
    const t = clamp(dot / (length * length));
    const point = mix(a, b, t);
    return { point, arcMm: start + length * t, gapMm: distance(point, target) };
  });
  const closest = possibilities.reduce((a, b) => (b.gapMm < a.gapMm ? b : a));
  if (!Number.isFinite(closest.gapMm)) return;
  const local = possibilities.filter(
    (candidate) => candidate.gapMm <= closest.gapMm + projectionTieMm,
  );
  const separates = (a: typeof closest, b: typeof closest) =>
    Math.abs(a.arcMm - b.arcMm) > ambiguousBranchesMm;
  if (!local.some((candidate) => separates(candidate, closest))) return closest;
  if (knownArcMm === undefined) return;
  // A cut notch at a known chart vertex keeps its mapped sewing station even
  // if nearby rounded join segments have nearly equal Euclidean projections.
  const hinted = local.filter(
    (candidate) => Math.abs(candidate.arcMm - knownArcMm) <= projectionTieMm,
  );
  if (!hinted.length || hinted.some((candidate) => separates(candidate, hinted[0]!))) return;
  return hinted.reduce((a, b) => (b.gapMm < a.gapMm ? b : a));
}

function fail(
  code: FailureCode,
  message: string,
  context?: Pick<Ambiguous, 'side' | 'spanIndex' | 'notchIndex'>,
): Ambiguous {
  return { status: 'ambiguous', code, message, ...context };
}

function resolveChain(side: Side, saved: SavedSewingSide, reverse: boolean): Chain | Ambiguous {
  const indexed = saved.spans.map((span, spanIndex) => ({ span, spanIndex }));
  if (!indexed.length) return fail('path-invalid', 'Select a span on each side.', { side });
  if (reverse) indexed.reverse();
  const runs: Run[] = [];
  let length = 0;
  for (const { span, spanIndex } of indexed) {
    const backward = Boolean(span.walkBackward) !== reverse;
    const cutStations = backward ? [...span.cutStations].reverse() : span.cutStations;
    const cut = polyline(cutStations);
    const context = { side, spanIndex };
    if (!span.pieceId || !cut)
      return fail('path-invalid', 'A saved cut span has no measurable path.', context);
    let sewing = cut;
    let cutAnchors: readonly CutAnchor[] | undefined;
    const hasInner = span.sewingContour !== undefined || span.sewingPath !== undefined;
    if (hasInner) {
      try {
        let points = span.sewingPath;
        if (points !== undefined) {
          if (backward) points = [...points].reverse();
        } else {
          const contour = span.sewingContour!;
          if (contour.length < 3)
            return fail(
              'inner-span-ambiguous',
              'The authored sewing contour does not form a ring.',
              context,
            );
          const mapped = mapCutSpanToSewing({ cutStations, sewingContour: contour });
          points = mapped.sewingPath;
          // Only monotone, traced mappings can resolve ties later.
          if (
            mapped.stations.every(
              (anchor, i) => i === 0 || anchor.arcMm >= mapped.stations[i - 1]!.arcMm - epsilonMm,
            )
          )
            cutAnchors = mapped.stations;
        }
        const inner = polyline(points);
        if (!inner)
          return fail(
            'inner-span-ambiguous',
            'The authored sewing span has no measurable path.',
            context,
          );
        sewing = inner;
      } catch {
        return fail(
          'inner-span-ambiguous',
          'Cannot resolve this cut span to the authored sewing contour.',
          context,
        );
      }
    }
    const start = length;
    length += sewing.length;
    runs.push({
      start,
      end: length,
      pieceId: span.pieceId,
      spanIndex,
      source: hasInner ? 'sewing' : 'cut',
      cut,
      sewing,
      cutAnchors,
      lengthMm: sewing.length,
    });
  }
  return { runs, length };
}

function projectNotches(
  side: Side,
  chain: Chain,
  marks: readonly SewingNotch[],
  toleranceMm: number,
): ProjectedNotch[] | Ambiguous {
  const result: ProjectedNotch[] = [];
  const matchKeys = new Set<string>();
  for (const [notchIndex, mark] of marks.entries()) {
    const run = chain.runs.find((span) => span.spanIndex === mark.spanIndex);
    const context = { side, spanIndex: mark.spanIndex, notchIndex };
    if (!run) return fail('notch-location', 'A notch refers to a span outside this seam.', context);
    if (mark.matchKey !== undefined) {
      if (!mark.matchKey || matchKeys.has(mark.matchKey))
        return fail(
          'notch-identity',
          'An explicit notch match key is missing or repeated.',
          context,
        );
      matchKeys.add(mark.matchKey);
    }
    const markedPath = mark.on === 'sewing' ? run.sewing : run.cut;
    const onMarkedPath = project(markedPath, mark.point);
    if (!onMarkedPath || onMarkedPath.gapMm > toleranceMm)
      return fail(
        'notch-location',
        'A notch does not identify a unique location on its selected span.',
        context,
      );
    const cutAnchor = run.cutAnchors?.find(
      (anchor) => distance(anchor.cut, onMarkedPath.point) <= projectionTieMm,
    );
    const onSewingPath =
      markedPath === run.sewing
        ? onMarkedPath
        : project(run.sewing, onMarkedPath.point, cutAnchor?.arcMm);
    if (!onSewingPath)
      return fail(
        'notch-location',
        'A cut notch projects to more than one sewing location.',
        context,
      );
    const arcMm = run.start + onSewingPath.arcMm;
    if (result.length && arcMm - result.at(-1)!.arcMm <= epsilonMm)
      return fail(
        'notch-order',
        'The notches do not follow the sewing direction at distinct stations.',
        context,
      );
    result.push({ mark, arcMm });
  }
  return result;
}

// A notch cut into a corner can be equally close to two sewing positions.
// For inspection only, extend its recorded direction. Require one crossing,
// at one of the original near-tied stations. Never assign a sewing pair here.
function directedNotch(run: Run, mark: SewingNotch, tip: Point) {
  const cut = project(run.cut, mark.point);
  if (!cut || cut.gapMm > epsilonMm || project(run.sewing, cut.point)) return;
  const dx = tip.x - mark.point.x,
    dy = tip.y - mark.point.y;
  const depth = Math.hypot(dx, dy);
  if (!(depth > epsilonMm)) return;
  let arc: number | undefined;
  for (const { a, b, start, length } of run.sewing.segments) {
    const ex = b.x - a.x,
      ey = b.y - a.y;
    const x = a.x - mark.point.x,
      y = a.y - mark.point.y;
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) <= epsilonMm * depth) {
      if (Math.abs(dx * y - dy * x) <= epsilonMm * depth) return;
      continue;
    }
    const t = (x * ey - y * ex) / cross;
    const u = (x * dy - y * dx) / cross;
    if (t <= 0 || u < 0 || u > 1) continue;
    const s = start + length * u;
    if (arc !== undefined && Math.abs(arc - s) > epsilonMm) return;
    arc = s;
  }
  if (arc === undefined || !project(run.sewing, cut.point, arc)) return;
  return run.start + arc;
}

/** Inspect one side without requiring the opposite side to have the same marks. */
export function sewingNotchReadings(
  side: Side,
  saved: SavedSewingSide,
  reverse: boolean,
  tipOf?: (mark: SewingNotch, pieceId: string) => Point | undefined,
) {
  const chain = resolveChain(side, saved, reverse);
  if ('status' in chain) return;
  const marks = saved.notches ?? [];
  // Two neighbouring pieces may both mark a junction. Keep both readings.
  // Pairing below still requires distinct stations in the correct order.
  return (reverse ? [...marks].reverse() : marks).map((mark) => {
    const projected = projectNotches(side, chain, [mark], notchProjectionMm);
    if (!('status' in projected)) return { mm: projected[0]!.arcMm, directed: false };
    if (!tipOf || mark.on !== 'cut' || projected.code !== 'notch-location') return;
    const run = chain.runs.find((r) => r.spanIndex === mark.spanIndex);
    if (!run || run.source !== 'sewing') return;
    const tip = tipOf(mark, run.pieceId);
    const mm = tip && directedNotch(run, mark, tip);
    if (mm !== undefined) return { mm, directed: true };
  });
}

export function sewingNotchDistances(side: Side, saved: SavedSewingSide, reverse: boolean) {
  const marks = sewingNotchReadings(side, saved, reverse);
  if (marks && marks.every((m) => m !== undefined)) return marks.map((m) => m.mm);
}

// Use the very same oriented paths for the preview, manual stations and
// stitching. A manually selected station never becomes a mark on the cut.
export function sewingRegistrationSide(side: Side, saved: SavedSewingSide, reverse: boolean) {
  const chain = resolveChain(side, saved, reverse);
  if ('status' in chain || chain.runs.length !== 1 || chain.runs[0].source !== 'sewing') return;
  const ordered = [...(saved.notches ?? [])];
  if (reverse) ordered.reverse();
  const projected = projectNotches(side, chain, ordered, notchProjectionMm);
  if ('status' in projected) return;
  const run = chain.runs[0];
  const points = [run.sewing.segments[0].a, ...run.sewing.segments.map((s) => s.b)];
  const interior = projected.filter(
    ({ arcMm }) => Math.min(arcMm, chain.length - arcMm) >= minimumNotchSectionMm,
  );
  const ends = projected.filter(
    ({ arcMm }) => Math.min(arcMm, chain.length - arcMm) < minimumNotchSectionMm,
  );
  return {
    length: chain.length,
    points,
    interior,
    ends,
    reverse,
    piece: run.pieceId,
    at: (mm: number) => station(chain, mm, false).pointMm,
    witness: [
      run.pieceId,
      saved.spans[0].cutStations.map((p) => [p.x, p.y]),
      points.map((p) => [p.x, p.y]),
      projected.map(({ mark, arcMm }) => [
        arcMm,
        mark.on,
        mark.point.x,
        mark.point.y,
        mark.sourceId,
      ]),
    ],
  };
}

function station(chain: Chain, arcMm: number, before: boolean): SewingPathStation {
  const run =
    chain.runs.find(
      (v) => arcMm < v.end - epsilonMm || (before && Math.abs(arcMm - v.end) <= epsilonMm),
    ) ?? chain.runs.at(-1)!;
  const spanArcMm = Math.max(0, Math.min(run.lengthMm, arcMm - run.start));
  return {
    arcMm,
    spanArcMm,
    spanIndex: run.spanIndex,
    pieceId: run.pieceId,
    source: run.source,
    pointMm: sample(run.sewing, spanArcMm),
  };
}

// One continuous edge takes both ends of each join on the other side.
// If the mesh would weld a free stitch to that join, centre it in the
// remaining interval. Neither new gap can exceed the old uniform step.
function spaceAroundJoins(count: number, joins: readonly number[], shorterMm: number) {
  const ticks: number[] = [];
  for (let j = 1; j < count; j++) {
    const t = j / count;
    let left = ticks.at(-1) ?? 0;
    let right = (j + 1) / count;
    for (const join of joins) {
      if (join < t) left = Math.max(left, join);
      else right = Math.min(right, join);
    }
    const gap = Math.min(t - left, right - t) * shorterMm;
    const room = (right - left) * shorterMm >= 2 * stationWeldMm;
    ticks.push(gap > epsilonMm && gap < stationWeldMm && room ? (left + right) / 2 : t);
  }
  return ticks;
}

const joints = (chain: Chain) => chain.runs.slice(0, -1).map(({ end }) => end);
const spanGeometry = (chain: Chain) =>
  chain.runs.map(({ pieceId, spanIndex, source, lengthMm }) => ({
    pieceId,
    spanIndex,
    source,
    lengthMm,
  }));

export function sewingSectionKey(start: Pair, end: Pair) {
  function stop(pair: Pair, boundary: 'start' | 'end') {
    return (['a', 'b'] as const).map((side) => {
      const station = pair[side];
      const notch = pair.notch?.[side];
      return [
        station.pieceId,
        station.spanIndex,
        notch?.sourceId ?? notch?.matchKey ?? (notch ? [notch.point.x, notch.point.y] : boundary),
      ];
    });
  }
  return JSON.stringify([stop(start, 'start'), stop(end, 'end')]);
}

export function sewingPathStops(pairs: readonly Pair[]) {
  const stops = [0];
  for (let i = 1; i < pairs.length - 1; i++) {
    const current = pairs[i]!;
    const previous = pairs[stops.at(-1)!]!;
    if (
      current.notch &&
      current.a.arcMm - previous.a.arcMm > epsilonMm &&
      current.b.arcMm - previous.b.arcMm > epsilonMm
    )
      stops.push(i);
  }
  if (pairs.length > 1) stops.push(pairs.length - 1);
  return stops;
}

type ArcPair = { a: number; b: number };

// Register the fraction of a stitch at a mark without forcing a mesh node
// there. Only simple, uniquely directed runs with at least two interior
// marks qualify. The ordinary proportional row remains the fallback.
function alignBetween(knots: readonly ArcPair[], spacing: number): ArcPair[] | undefined {
  if (knots.length < 4) return;
  const last = knots.at(-1)!;
  const count = Math.ceil(Math.max(last.a, last.b) / spacing);
  if (!Number.isSafeInteger(count) || count > 32768 || count <= 0) return;
  const runs = knots.slice(1).map((p, i) => ({ a: p.a - knots[i]!.a, b: p.b - knots[i]!.b }));
  const agrees = ({ a, b }: ArcPair) =>
    Math.min(a, b) >= minimumNotchSectionMm && Math.abs(a - b) <= SKELETON.lenAbsMm;
  if (
    !agrees(last) ||
    !runs.every(agrees) ||
    runs.every(({ a }, i) => {
      const b = runs[runs.length - 1 - i]!.b;
      return sameRunLen(Math.max(a, b), Math.min(a, b));
    }) ||
    knots.every(
      (p) => Math.abs(p.a * last.b - p.b * last.a) <= epsilonMm * Math.min(last.a, last.b),
    )
  )
    return;

  // Sample a shared ruler using the longer side of each section. Across
  // a mark both sides advance equally. Share the remaining difference
  // between the free stitches leading into and out of that interval.
  const track = [0];
  for (const { a, b } of runs) track.push(track.at(-1)! + Math.max(a, b));
  const step = track.at(-1)! / count;
  if (step > spacing + epsilonMm) return;
  const stops = [{ i: 0, a: 0, b: 0 }];
  for (let k = 1; k < knots.length - 1; k++) {
    const t = track[k]!;
    const nearest = Math.round(t / step);
    const exact = Math.abs(nearest * step - t) <= epsilonMm;
    const lo = exact ? nearest : Math.floor(t / step);
    const hi = exact ? nearest : lo + 1;
    if (lo <= stops.at(-1)!.i || hi >= count) return;
    for (let i = lo; i <= hi; i++) {
      const d = exact ? 0 : i * step - t;
      stops.push({ i, a: knots[k]!.a + d, b: knots[k]!.b + d });
    }
  }
  stops.push({ i: count, a: last.a, b: last.b });
  const result = [knots[0]!];
  for (let k = 1; k < stops.length; k++) {
    const u = stops[k - 1]!,
      v = stops[k]!,
      n = v.i - u.i;
    const a = (v.a - u.a) / n,
      b = (v.b - u.b) / n;
    if (Math.min(a, b) <= stationWeldMm || Math.max(a, b) > spacing + epsilonMm) return;
    for (let j = 1; j < n; j++) result.push({ a: u.a + j * a, b: u.b + j * b });
    result.push({ a: v.a, b: v.b });
  }
  return result;
}

/** Build physical stitch correspondences on matching material paths. */
export function pairSewingPaths(
  request: Readonly<{
    a: SavedSewingSide;
    b: SavedSewingSide;
    direction?: 'same' | 'reversed';
    spacingMm?: number;
    notchToleranceMm?: number;
    /** Try a regular grid with matching fractions between stitches on simple edges. */
    interpolateNotches?: boolean;
    /** One verified join can take the place of a missing mark on that side. */
    registerJoin?: boolean;
  }>,
): PairedSewingPaths {
  const spacingMm = request.spacingMm ?? 14;
  const toleranceMm = request.notchToleranceMm ?? notchProjectionMm;
  if (
    !Number.isFinite(spacingMm) ||
    spacingMm <= 0 ||
    !Number.isFinite(toleranceMm) ||
    toleranceMm < 0
  )
    return fail(
      'path-invalid',
      'Sewing spacing and notch projection tolerance must be valid millimetres.',
    );
  const reversed = request.direction === 'reversed';
  const a = resolveChain('a', request.a, false);
  if ('status' in a) return a;
  const b = resolveChain('b', request.b, reversed);
  if ('status' in b) return b;
  const aMarks = projectNotches('a', a, request.a.notches ?? [], toleranceMm);
  if ('status' in aMarks) return aMarks;
  const orderedB = request.b.notches ?? [];
  const bMarks = projectNotches('b', b, reversed ? [...orderedB].reverse() : orderedB, toleranceMm);
  if ('status' in bMarks) return bMarks;
  const aJoints = joints(a);
  const bJoints = joints(b);
  const singleJoin =
    request.registerJoin &&
    aJoints.length + bJoints.length === 1 &&
    aMarks.length === 1 - aJoints.length &&
    bMarks.length === 1 - bJoints.length;
  if (!singleJoin && aMarks.length !== bMarks.length)
    return fail('notch-count', 'The sewn sides have different numbers of corresponding notches.');

  type Knot = { a: number; b: number; notch?: MatchedNotch };
  const endpoints: [Knot, Knot] = [
    { a: 0, b: 0 },
    { a: a.length, b: b.length },
  ];
  const knots: Knot[] = [endpoints[0]];
  if (singleJoin) {
    const x = aJoints[0] ?? aMarks[0]!.arcMm,
      y = bJoints[0] ?? bMarks[0]!.arcMm;
    if (
      Math.min(x, y, a.length - x, b.length - y) < minimumNotchSectionMm ||
      Math.max(Math.abs(x - y), Math.abs(a.length - x - (b.length - y))) > SKELETON.lenAbsMm
    )
      return fail('notch-location', 'The mark and panel join do not match.');
    knots.push({ a: x, b: y });
  }
  for (let i = 0; !singleJoin && i < aMarks.length; i++) {
    const u = aMarks[i]!;
    const v = bMarks[i]!;
    if (u.mark.matchKey !== v.mark.matchKey)
      return fail('notch-identity', 'The ordered notches have different explicit match keys.', {
        notchIndex: i,
      });
    const notch = { a: u.mark, b: v.mark };
    const aEndpoint = u.arcMm <= epsilonMm ? 0 : a.length - u.arcMm <= epsilonMm ? 1 : null;
    const bEndpoint = v.arcMm <= epsilonMm ? 0 : b.length - v.arcMm <= epsilonMm ? 1 : null;
    if (aEndpoint !== bEndpoint)
      return fail('notch-order', 'A seam endpoint is paired with an interior notch.', {
        notchIndex: i,
      });
    if (aEndpoint !== null) endpoints[aEndpoint].notch = notch;
    else knots.push({ a: u.arcMm, b: v.arcMm, notch });
  }
  knots.push(endpoints[1]);
  const aligned =
    request.interpolateNotches && !aJoints.length && !bJoints.length
      ? alignBetween(knots, spacingMm)
      : undefined;
  const ticks: Knot[] = aligned ?? [knots[0]!];
  for (let i = 1; !aligned && i < knots.length; i++) {
    const start = knots[i - 1]!;
    const end = knots[i]!;
    const da = end.a - start.a;
    const db = end.b - start.b;
    const count = Math.ceil(Math.max(da, db) / spacingMm);
    if (!Number.isSafeInteger(count) || count > 32768)
      return fail('path-invalid', 'The requested station spacing exceeds the seam resolution.');
    const atFraction = (arc: number, offset: number, length: number) => (arc - offset) / length;
    const joins = [
      ...aJoints.map((arc) => atFraction(arc, start.a, da)),
      ...bJoints.map((arc) => atFraction(arc, start.b, db)),
    ];
    // Two composite edges can have separate joins on the same interval.
    // Preserve their original registration until both have been checked.
    const oneContinuousEdge = (aJoints.length === 0) !== (bJoints.length === 0);
    const regular = oneContinuousEdge
      ? spaceAroundJoins(count, joins, Math.min(da, db))
      : Array.from({ length: count - 1 }, (_, j) => (j + 1) / count);
    const fractions = [...regular, ...joins]
      .filter((t) => t > epsilonMm / Math.max(da, db) && t < 1 - epsilonMm / Math.max(da, db))
      .sort((x, y) => x - y);
    let previous = 0;
    for (const t of fractions) {
      if ((t - previous) * Math.max(da, db) <= epsilonMm) continue;
      ticks.push({ a: start.a + da * t, b: start.b + db * t });
      previous = t;
    }
    ticks.push(end);
  }
  const pairs = ticks.flatMap((tick) => {
    const atJoint =
      aJoints.some((arc) => Math.abs(arc - tick.a) <= epsilonMm) ||
      bJoints.some((arc) => Math.abs(arc - tick.b) <= epsilonMm);
    return (atJoint ? [true, false] : [false]).map((before) => ({
      a: station(a, tick.a, before),
      b: station(b, tick.b, before),
      ...(tick.notch && { notch: tick.notch }),
    }));
  });
  const weightsM = pairs.map(() => 0);
  for (let i = 1; i < pairs.length; i++) {
    const previous = pairs[i - 1]!;
    const current = pairs[i]!;
    // Each junction has two rows with equal arclength and zero length between them.
    const halfMeanM =
      (current.a.arcMm - previous.a.arcMm + current.b.arcMm - previous.b.arcMm) * 0.00025;
    weightsM[i - 1]! += halfMeanM;
    weightsM[i]! += halfMeanM;
  }
  return {
    status: 'matched',
    ...(aligned && { interpolated: true as const }),
    geometry: { a: spanGeometry(a), b: spanGeometry(b) },
    pairs,
    chainMetrics: { lengthsM: [a.length * 0.001, b.length * 0.001], weightsM },
  };
}

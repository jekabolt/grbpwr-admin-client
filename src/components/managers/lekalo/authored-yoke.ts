export type Point = Readonly<{ x: number; y: number }>;

export type AuthoredSewingSide = Readonly<{
  /** Points on the saved cut-side span in the same order used for sewing. */
  cutStations: readonly Point[];
  /** Closed, authored inner contour, in millimetres. */
  sewingContour: readonly Point[];
}>;

type Segment = Readonly<{ a: Point; b: Point; start: number; length: number }>;
type Path = Readonly<{ segments: readonly Segment[]; length: number }>;
type Projection = Readonly<{ point: Point; arcMm: number; distanceMm: number }>;

const epsilonMm = 1e-6;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const wrap = (value: number, length: number) => ((value % length) + length) % length;

export function path(points: readonly Point[], closed = false): Path {
  const segments: Segment[] = [];
  let length = 0;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const size = distance(a, b);
    if (!Number.isFinite(size)) throw new Error('The contour contains a non-finite point.');
    if (size <= epsilonMm) continue;
    segments.push({ a, b, start: length, length: size });
    length += size;
  }
  if (!segments.length) throw new Error('The contour has no measurable segment.');
  return { segments, length };
}

export function nearest(point: Point, curve: Path): Projection {
  let best: Projection | undefined;
  for (const { a, b, start, length } of curve.segments) {
    // Dense DXF contours are sampled once for each cut station. A segment
    // outside the current search square cannot contain a closer point.
    if (best) {
      const r = best.distanceMm + epsilonMm;
      if (
        Math.min(a.x, b.x) > point.x + r ||
        Math.max(a.x, b.x) < point.x - r ||
        Math.min(a.y, b.y) > point.y + r ||
        Math.max(a.y, b.y) < point.y - r
      )
        continue;
    }
    const along =
      ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (length * length);
    const t = Math.max(0, Math.min(1, along));
    const candidate = mix(a, b, t);
    const gap = distance(candidate, point);
    if (!best || gap < best.distanceMm)
      best = { point: candidate, arcMm: start + length * t, distanceMm: gap };
  }
  return best!;
}

function at(curve: Path, arcMm: number): Point {
  const segment =
    curve.segments.find(({ start, length }) => start + length >= arcMm) ?? curve.segments.at(-1)!;
  return mix(
    segment.a,
    segment.b,
    Math.max(0, Math.min(1, (arcMm - segment.start) / segment.length)),
  );
}

function allowance(sewing: Point, cut: Point) {
  const offsetMm = distance(sewing, cut);
  return {
    cut,
    offsetMm,
    towardCut:
      offsetMm > epsilonMm
        ? { x: (cut.x - sewing.x) / offsetMm, y: (cut.y - sewing.y) / offsetMm }
        : { x: 0, y: 0 },
  };
}

export function clothStation(curve: Path, cut: Path, arcMm: number) {
  const sewing = at(curve, arcMm);
  return { sewing, arcMm, ...allowance(sewing, nearest(sewing, cut).point) };
}
export type SewingStation = ReturnType<typeof clothStation>;

/** Sample a directed sewing span returned by mapCutSpanToSewing. Arclength is in mm. */
export function sampleSewingPath(sewingPath: readonly Point[], arcMm: number): Point {
  return at(path(sewingPath), arcMm);
}

/** Follow the existing inner contour in the same physical direction as the saved cut span. */
export function mapCutSpanToSewing({ cutStations, sewingContour }: AuthoredSewingSide) {
  const cut = path(cutStations);
  const inner = path(sewingContour, true);
  const projections = cutStations.map((point) => nearest(point, inner));
  const origin = projections[0]!.arcMm;
  const relative = [0];
  for (let i = 1; i < projections.length; i++) {
    const delta = projections[i]!.arcMm - projections[i - 1]!.arcMm;
    relative.push(
      relative.at(-1)! + wrap(delta + inner.length * 0.5, inner.length) - inner.length * 0.5,
    );
  }
  const direction = relative.at(-1)! < 0 ? -1 : 1;
  const lengthMm = direction * relative.at(-1)!;
  if (lengthMm <= epsilonMm || lengthMm >= inner.length - epsilonMm)
    throw new Error('The saved cut span does not select a unique inner sewing run.');
  const offsets = relative.map((value) => direction * value);
  if (offsets.some((value, i) => i > 0 && value < offsets[i - 1]! - 2))
    throw new Error('The cut span reverses direction on the inner sewing line.');

  const first = projections[0]!.point;
  const last = projections.at(-1)!.point;
  const innerStations = inner.segments
    .flatMap((segment) => {
      const offset = wrap(direction * (segment.start - origin), inner.length);
      return offset > epsilonMm && offset < lengthMm - epsilonMm
        ? [{ arcMm: offset, point: segment.a }]
        : [];
    })
    .sort((a, b) => a.arcMm - b.arcMm);
  const sewingPath = [first, ...innerStations.map(({ point }) => point), last];
  const stations = projections.map((projection, i) => ({
    arcMm: offsets[i]!,
    sewing: projection.point,
    ...allowance(projection.point, cutStations[i]!),
  }));
  return {
    stations,
    sewingPath,
    lengthMm,
    direction,
    cutLengthMm: cut.length,
  };
}

export type AuthoredYokeRequest = Readonly<{
  yoke: AuthoredSewingSide;
  back: AuthoredSewingSide;
  /** Raw cut-edge marks. The hem mark is ignored by geometric projection to the upper run. */
  backNotches: readonly Point[];
  spacingMm?: number;
}>;

/**
 * Preserve the continuous back chart while fitting the two wings on either side of the
 * pleat. The outer marks share one yoke catch. Fabric between them retains its raw material
 * arclength and receives no yoke constraint.
 */
export function prepareAuthoredYoke(request: AuthoredYokeRequest) {
  const yoke = mapCutSpanToSewing(request.yoke);
  const back = mapCutSpanToSewing(request.back);
  const yokeLine = path(yoke.sewingPath);
  const backLine = path(back.sewingPath);
  const yokeCut = path(request.yoke.cutStations);
  const backCut = path(request.back.cutStations);
  const spacingMm = request.spacingMm ?? 14;
  if (!Number.isFinite(spacingMm) || spacingMm <= 0)
    throw new Error('Sewing station spacing must be positive.');
  const outerOffsets = back.stations.map(({ offsetMm }) => offsetMm).sort((a, b) => a - b);
  const typicalAllowance = outerOffsets[Math.floor(outerOffsets.length / 2)]!;
  const nearbyNotches = request.backNotches
    .flatMap((cut) => {
      const hit = nearest(cut, backLine);
      const onSpan = hit.arcMm > epsilonMm && hit.arcMm < backLine.length - epsilonMm;
      return onSpan && hit.distanceMm <= typicalAllowance + 4
        ? [{ sewing: hit.point, arcMm: hit.arcMm, ...allowance(hit.point, cut) }]
        : [];
    })
    .sort((a, b) => a.arcMm - b.arcMm);
  const [first, turn, last] = nearbyNotches;
  if (
    nearbyNotches.length !== 3 ||
    !first ||
    !turn ||
    !last ||
    turn.arcMm - first.arcMm <= epsilonMm ||
    last.arcMm - turn.arcMm <= epsilonMm
  )
    throw new Error('The upper back sewing run needs three distinct authored pleat marks.');
  const intakeMm = last.arcMm - first.arcMm;
  const backingSewnLengthMm = backLine.length - intakeMm;
  const yokeCatchArcMm = (first.arcMm / backingSewnLengthMm) * yokeLine.length;
  const makePairs = (yokeBegin: number, yokeEnd: number, backBegin: number, backEnd: number) => {
    const count = Math.ceil(Math.max(yokeEnd - yokeBegin, backEnd - backBegin) / spacingMm);
    return Array.from({ length: count + 1 }, (_, i) => {
      const t = i / count;
      return {
        yoke: clothStation(yokeLine, yokeCut, yokeBegin + (yokeEnd - yokeBegin) * t),
        back: clothStation(backLine, backCut, backBegin + (backEnd - backBegin) * t),
      };
    });
  };
  const wings = [
    makePairs(0, yokeCatchArcMm, 0, first.arcMm),
    makePairs(yokeCatchArcMm, yokeLine.length, last.arcMm, backLine.length),
  ] as const;
  const stitchPairs = wings.flat();
  const weightsM = wings.flatMap((wing) => {
    const weights = wing.map(() => 0);
    for (let i = 1; i < wing.length; i++) {
      const previous = wing[i - 1]!;
      const current = wing[i]!;
      const yokeLength = current.yoke.arcMm - previous.yoke.arcMm;
      const backLength = current.back.arcMm - previous.back.arcMm;
      // Trapezoidal line weights on the mean sewn length in metres.
      const measure = (yokeLength + backLength) * 0.00025;
      weights[i - 1]! += measure;
      weights[i]! += measure;
    }
    return weights;
  });
  const rawBackingArcs = [
    ...backLine.segments.map(({ start }) => start),
    ...stitchPairs.map((pair) => pair.back.arcMm),
    first.arcMm,
    turn.arcMm,
    last.arcMm,
    backLine.length,
  ]
    .sort((a, b) => a - b)
    .filter((value, i, all) => i === 0 || value - all[i - 1]! > epsilonMm);
  const backing = rawBackingArcs.map((arcMm) => {
    const free = arcMm > first.arcMm + epsilonMm && arcMm < last.arcMm - epsilonMm;
    const sewnArc = arcMm - (arcMm >= last.arcMm - epsilonMm ? intakeMm : 0);
    return {
      ...clothStation(backLine, backCut, arcMm),
      yoke: free
        ? null
        : clothStation(yokeLine, yokeCut, (sewnArc * yokeLine.length) / backingSewnLengthMm),
    };
  });

  return {
    yoke,
    back,
    pleat: {
      first,
      turn,
      last,
      intakeMm,
      backingSewnLengthMm,
      excessAfterIntakeMm: backingSewnLengthMm - yokeLine.length,
      yokeCatch: clothStation(yokeLine, yokeCut, yokeCatchArcMm),
    },
    wings,
    stitchPairs,
    // These are compatible with the native seam's chainMetrics. Do not assign
    // stitch measure to the free material interval between the two catch rows.
    chainMetrics: {
      lengthsM: [yokeLine.length * 0.001, backingSewnLengthMm * 0.001] as const,
      weightsM,
    },
    backing,
  };
}

/** Share the shell's exact stations along the sewn lower edge of the yoke facing. */
export function pairFacingToYoke(
  yokeStations: readonly SewingStation[],
  facingCutStations: readonly Point[],
  facingSewingContour: readonly Point[],
  direction: 'same' | 'reversed' = 'same',
) {
  const facing = mapCutSpanToSewing({
    cutStations: facingCutStations,
    sewingContour: facingSewingContour,
  });
  const facingLine = path(facing.sewingPath);
  const facingCut = path(facingCutStations);
  const yoke = yokeStations.filter(
    (point, index) =>
      index === 0 || Math.abs(point.arcMm - yokeStations[index - 1]!.arcMm) > epsilonMm,
  );
  const origin = yoke[0]?.arcMm ?? 0;
  const span = (yoke.at(-1)?.arcMm ?? 0) - origin;
  if (span <= epsilonMm || yoke.some((point, i) => i > 0 && point.arcMm <= yoke[i - 1]!.arcMm))
    throw new Error('The yoke facing needs ordered, distinct yoke stations.');
  const pairs = yoke.map((point) => {
    const t = (point.arcMm - origin) / span;
    const facingArc = facingLine.length * (direction === 'same' ? t : 1 - t);
    return { yoke: point, facing: clothStation(facingLine, facingCut, facingArc) };
  });
  const weightsM = pairs.map(() => 0);
  for (let i = 1; i < pairs.length; i++) {
    const yokeLength = pairs[i]!.yoke.arcMm - pairs[i - 1]!.yoke.arcMm;
    const facingLength = Math.abs(pairs[i]!.facing.arcMm - pairs[i - 1]!.facing.arcMm);
    const measure = (yokeLength + facingLength) * 0.00025;
    weightsM[i - 1]! += measure;
    weightsM[i]! += measure;
  }
  return {
    facing,
    pairs,
    chainMetrics: { lengthsM: [span * 0.001, facingLine.length * 0.001] as const, weightsM },
  };
}

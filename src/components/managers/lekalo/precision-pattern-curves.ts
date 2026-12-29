import { dist, lerp } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { fromPieceFraction, type PatternMark } from './pattern-marks';

type Piece = ShirtFixture['pieces'][number];
type Cubic = readonly [ShirtPoint, ShirtPoint, ShirtPoint, ShirtPoint];
type Span = Readonly<{ points: Cubic; curved: boolean }>;
export type CurveInterval = Readonly<{ segment: number; from: number; to: number }>;

function markCurveSpans(mark: PatternMark, map: (point: ShirtPoint) => ShirtPoint) {
  const handles = mark.incomingTangentFractions ?? mark.tangentFractions;
  return mark.points.slice(1).map((end, index): Span => {
    const start = mark.points[index]!;
    const outgoing = mark.tangentFractions?.[index];
    const incoming = handles?.[index + 1];
    return {
      points: [
        map(start),
        map(outgoing ? { x: start.x + outgoing.x, y: start.y + outgoing.y } : start),
        map(incoming ? { x: end.x - incoming.x, y: end.y - incoming.y } : end),
        map(end),
      ],
      curved: Boolean(outgoing || incoming),
    };
  });
}

export function splitCubic([a, b, c, d]: Cubic, t: number): readonly [Cubic, Cubic] {
  const ab = lerp(a, b, t),
    bc = lerp(b, c, t),
    cd = lerp(c, d, t);
  const left = lerp(ab, bc, t),
    right = lerp(bc, cd, t);
  const at = lerp(left, right, t);
  return [
    [a, ab, left, at],
    [at, right, cd, d],
  ];
}

export function samplePrecisionMark(piece: Piece, mark: PatternMark) {
  const spans = markCurveSpans(mark, (point) => fromPieceFraction(piece, point));
  const points: ShirtPoint[] = spans.length ? [spans[0]!.points[0]] : [];
  const intervals: CurveInterval[] = [];
  function sample(cubic: Cubic, interval: CurveInterval, depth: number) {
    const [a, b, c, d] = cubic;
    const chord = dist(a, d);
    const perimeter = dist(a, b) + dist(b, c) + dist(c, d);
    const width = interval.to - interval.from;
    const parameterDeviation = Math.max(dist(b, lerp(a, d, 1 / 3)), dist(c, lerp(a, d, 2 / 3)));
    if (depth >= 14 || (perimeter - chord < 0.002 * width && parameterDeviation <= 0.003)) {
      points.push(d);
      intervals.push(interval);
      return;
    }
    const half = (interval.from + interval.to) / 2;
    const [left, right] = splitCubic(cubic, 0.5);
    sample(left, { ...interval, to: half }, depth + 1);
    sample(right, { ...interval, from: half }, depth + 1);
  }
  for (const [segment, span] of spans.entries()) {
    if (span.curved) sample(span.points, { segment, from: 0, to: 1 }, 0);
    else {
      points.push(span.points[3]);
      intervals.push({ segment, from: 0, to: 1 });
    }
  }
  return { points, intervals };
}

export function dividePrecisionMark(
  mark: PatternMark,
  cuts: readonly Readonly<{ segment: number; ratio: number }>[],
) {
  const spans = markCurveSpans(mark, (point) => point);
  const ratios = new Map<number, number[]>();
  for (const { segment, ratio } of cuts) {
    if (ratio <= 1e-7 || ratio >= 1 - 1e-7) continue;
    const group = ratios.get(segment) ?? [];
    group.push(ratio);
    ratios.set(segment, group);
  }
  const points: ShirtPoint[] = [mark.points[0]!];
  const outgoing: (ShirtPoint | null)[] = [];
  const incoming: (ShirtPoint | null)[] = [null];
  function append([a, b, c, d]: Cubic, curved: boolean) {
    outgoing.push(curved && dist(a, b) > 1e-12 ? { x: b.x - a.x, y: b.y - a.y } : null);
    incoming.push(curved && dist(c, d) > 1e-12 ? { x: d.x - c.x, y: d.y - c.y } : null);
    points.push(d);
  }
  for (const [index, span] of spans.entries()) {
    const cuts = ratios.get(index) ?? [];
    let prior = 0,
      remainder = span.points;
    for (const ratio of cuts) {
      // A straight span has linear parameterization. Its repeated control points are irrelevant.
      const [left, right] = span.curved
        ? splitCubic(remainder, (ratio - prior) / (1 - prior))
        : (() => {
            const at = lerp(span.points[0], span.points[3], ratio);
            return [
              [remainder[0], remainder[0], at, at],
              [at, at, remainder[3], remainder[3]],
            ] as const;
          })();
      append(left, span.curved);
      remainder = right;
      prior = ratio;
    }
    append(remainder, span.curved);
  }
  outgoing.push(null);
  return {
    ...mark,
    points,
    tangentFractions: outgoing.some(Boolean) ? outgoing : undefined,
    incomingTangentFractions:
      incoming.some(Boolean) || outgoing.some(Boolean) ? incoming : undefined,
  };
}

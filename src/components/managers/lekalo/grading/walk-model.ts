import {
  planSeamWalk,
  type SeamWalkPlan,
  seamWalkPosition,
  seamWalkContact,
  seamWalkSliderPosition,
} from '../seam-walk';
import { sheetPoint, type PairReading } from './pairs';
import { path } from '../authored-yoke';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { seamChains } from '../seam-chain';
import { shirtGeneratedCut } from '../sewing';
import type { MatchSide } from './seam-registration';

// Include intermediate vertices so that a curved intake is measured along
// the same path as the stitched wings on either side of the fold.
function pleatStations(side: MatchSide, from: number, to: number) {
  const stops = path(side.points)
    .segments.map((s) => s.start)
    .filter((s) => s > from && s < to);
  return [from, ...stops, to];
}

export function pleatIntakes(pleat: NonNullable<PairReading['pleat']>) {
  const axis = pleat.side === 0 ? 'a' : 'b';
  const side = pleat.input[axis];
  return pleat.spans.slice(1).map((next, i) => {
    const from = pleat.spans[i][axis].to;
    const to = next[axis].from;
    return {
      pieceId: side.piece,
      samples: pleatStations(side, from, to).map((mm) => side.at(mm)),
      mm: to - from,
    };
  });
}

// Sample each sewn interval separately. At a catch the mate stays put,
// while the folded side jumps over the free fabric on its flat chart.
function pleatWalk(pleat: NonNullable<PairReading['pleat']>, ratio: number): SeamWalkPlan {
  const { input, spans } = pleat;
  function run(side: MatchSide, span: { from: number; to: number }) {
    const { from, to } = span;
    return [
      {
        pieceId: side.piece,
        stations: pleatStations(side, from, to).map((arcMm) => ({
          pieceId: side.piece,
          spanIndex: 0,
          source: 'sewing' as const,
          pointMm: side.at(arcMm),
          arcMm,
          spanArcMm: arcMm,
        })),
      },
    ];
  }
  let walked = 0;
  const stops = [{ progress: 0 }];
  const sections = spans.map(({ a, b }, i) => {
    const aMm = a.to - a.from,
      bMm = b.to - b.from;
    walked += aMm + bMm;
    stops.push({ progress: walked });
    return {
      key: 'fold:' + i,
      a: run(input.a, a),
      b: run(input.b, b),
      aMm,
      bMm,
      deltaMm: bMm - aMm,
      residualMm: bMm - aMm * ratio,
    };
  });
  for (const stop of stops) stop.progress /= walked;
  return { status: 'ready', sections, stops, ratio, staleEase: false };
}

// Stitch pairs locate the stops, but connecting them with chords skips bends.
// Trace the original vertices between stops only when every station confirms
// the same piece, span, direction and distance. Keep special folded paths intact.
function traceStitching(plan: SeamWalkPlan, diagnostic: NonNullable<PairReading['diagnostic']>) {
  const trace = (axis: 'a' | 'b', run: SeamWalkPlan['sections'][number]['a'][number]) => {
    const first = run.stations[0],
      last = run.stations.at(-1)!;
    const span = diagnostic.sides[axis === 'a' ? 0 : 1][first.spanIndex];
    if (!span || span.pieceId !== run.pieceId) return run;
    const reverse =
      !!span.walkBackward !== (axis === 'b' && diagnostic.seam.direction === 'reversed');
    const path = pathOf(reverse ? [...span.samples].reverse() : span.samples, false);
    if (
      !path ||
      last.spanArcMm > path.total + 1e-6 ||
      run.stations.some((s) => dist(pointAt(path, s.spanArcMm), s.pointMm) > 1e-6)
    )
      return run;
    const stations = [first];
    for (const [i, spanArcMm] of path.cum.entries()) {
      if (spanArcMm <= first.spanArcMm + 1e-6 || spanArcMm >= last.spanArcMm - 1e-6) continue;
      stations.push({
        ...first,
        pointMm: path.pts[i],
        spanArcMm,
        arcMm: first.arcMm + (spanArcMm - first.spanArcMm),
      });
    }
    stations.push(last);
    return { ...run, stations };
  };
  return {
    ...plan,
    sections: plan.sections.map((s) => ({
      ...s,
      a: s.a.map((r) => trace('a', r)),
      b: s.b.map((r) => trace('b', r)),
    })),
  };
}
export function makeGradeWalk(row: PairReading) {
  const { walkSource, diagnostic } = row;
  if (!walkSource || !diagnostic || walkSource.projection.sizeToken !== row.size) return;
  if (row.notchIssue) return { row, message: row.notchIssue };
  try {
    const plan = row.pleat
      ? pleatWalk(row.pleat, diagnostic.ratio)
      : planSeamWalk(walkSource, diagnostic.seam);
    if (plan.status === 'blocked') return { row, message: plan.message };
    if (!plan.sections.length || plan.staleEase || diagnostic.notches?.message)
      return {
        row,
        message: diagnostic.notches?.message ?? 'Review notch pairs and section ease.',
      };
    return { row, plan: row.pleat ? plan : traceStitching(plan, diagnostic) };
  } catch (err) {
    return { row, message: err instanceof Error ? err.message : 'Check the seam geometry.' };
  }
}
export type GradeWalk = NonNullable<ReturnType<typeof makeGradeWalk>>;
// The ends follow the sewing direction, but distance is measured on the
// physical cut. Sewing notches are not assumed to be cut stations.
export function walkCut(row: PairReading, axis: 'a' | 'b') {
  const fixture = row.walkSource;
  const seam = row.diagnostic?.seam;
  if (!fixture || !seam || row.pleat || fixture.projection.sizeToken !== row.size) return;
  const chains = seamChains(seam);
  const chain = chains[axis === 'a' ? 0 : 1];
  if (chain.length !== 1) return;
  const side = chain[0];
  const id = side.pieceId;
  if (shirtGeneratedCut(fixture, id) || fixture.finishingCuts?.has(id)) return;
  const reverse = !!side.walkBackward !== (axis === 'b' && seam.direction === 'reversed');
  const points = reverse ? [...side.samples].reverse() : side.samples;
  if (points.length < 2 || !Number.isFinite(side.lengthMm) || side.lengthMm <= 0) return;
  const curve = pathOf(points, false);
  if (!curve || !Number.isFinite(curve.total)) return;
  const length = curve.total;
  if (Math.abs(length - side.lengthMm) > 0.01) return;
  return {
    pieceId: id,
    points,
    length,
    at: (distance: number, fromEnd = false) =>
      Number.isFinite(distance) && distance >= 0 && distance <= length
        ? pointAt(curve, fromEnd ? length - distance : distance)
        : undefined,
  };
}

export function walkSample({ plan, row }: GradeWalk, progress: number) {
  if (!plan) return;
  const { index, section, fraction } = seamWalkPosition(
    plan,
    seamWalkSliderPosition(plan, progress),
  );
  const runs = [...section.a, ...section.b].map((r) =>
    row.offsets?.has(r.pieceId)
      ? {
          ...r,
          stations: r.stations.map((s) => ({
            ...s,
            pointMm: sheetPoint(row, r.pieceId, s.pointMm),
          })),
        }
      : r,
  );
  const contacts = [
    seamWalkContact(section.a, fraction),
    seamWalkContact(section.b, fraction),
  ].flatMap((q, i) =>
    q
      ? [{ id: i ? 'B' : 'A', pieceId: q.run.pieceId, at: sheetPoint(row, q.run.pieceId, q.at) }]
      : [],
  );
  return { runs, contacts, index, section, fraction };
}

// Progress describes a shared sewing timeline, not a physical length.
// Resolve on the chosen piece first, then interpolate inside the matching section.
export function locateOnWalk(plan: SeamWalkPlan, side: 'a' | 'b', from: number, mm: number) {
  const key = side === 'a' ? 'aMm' : 'bMm';
  if (!Number.isInteger(from) || !plan.stops[from] || !Number.isFinite(mm)) return;
  const stops = [0];
  for (const section of plan.sections) {
    if (!(section[key] > 0) || !Number.isFinite(section[key])) return;
    stops.push(stops[stops.length - 1] + section[key]);
  }
  if (stops.length !== plan.stops.length || stops.length < 2) return;
  const point = stops[from] + mm;
  if (point < -1e-8 || point > stops[stops.length - 1] + 1e-8) return;
  const end = stops.findIndex((s) => s >= point - 1e-8);
  if (!end || Math.abs(stops[end] - point) < 1e-8) return plan.stops[end].progress;
  const f = (point - stops[end - 1]) / (stops[end] - stops[end - 1]);
  return (
    plan.stops[end - 1].progress + f * (plan.stops[end].progress - plan.stops[end - 1].progress)
  );
}

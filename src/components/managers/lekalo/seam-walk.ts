import { plannedSectionEase } from './seam-pressing';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { ShirtFixture, ShirtPoint, ShirtSeam } from './fixture';
import { sewingPathStops, sewingSectionKey, type SewingPathStation } from './pair-sewing-paths';
import { seamForNotchReview, shirtSeamCheckGeometry, shirtUnverifiedStitchPieces } from './sewing';

type SeamWalkRun = {
  pieceId: string;
  stations: SewingPathStation[];
};

type SeamWalkSection = {
  key: string;
  easeMm?: number;
  a: SeamWalkRun[];
  b: SeamWalkRun[];
  aMm: number;
  bMm: number;
  deltaMm: number;
  residualMm: number;
};

type SeamWalkNotch = { pieceId: string; point: ShirtPoint };

type SeamWalkStop = {
  landmark?: string;
  progress: number;
  notch?: { a: SeamWalkNotch; b: SeamWalkNotch };
};

export type SeamWalkPlan = {
  status: 'ready';
  sections: SeamWalkSection[];
  stops: SeamWalkStop[];
  ratio: number;
  staleEase: boolean;
};

function sectionRuns(stations: readonly SewingPathStation[]) {
  const runs: SeamWalkRun[] = [];
  for (const station of stations) {
    const run = runs.at(-1);
    const previous = run?.stations.at(-1);
    if (run && previous?.spanIndex === station.spanIndex) {
      if (station.arcMm > previous.arcMm) run.stations.push(station);
    } else {
      runs.push({ pieceId: station.pieceId, stations: [station] });
    }
  }
  return runs.filter(({ stations: points }) => points.length > 1);
}

export function planSeamWalk(
  fixture: ShirtFixture,
  seam: ShirtSeam,
): SeamWalkPlan | { status: 'blocked'; message: string } {
  const blocked = (message: string) => ({ status: 'blocked' as const, message });
  const unverified = shirtUnverifiedStitchPieces(fixture, seam);
  if (unverified.length) {
    const pieces = unverified.map((id) => fixture.pieceDisplayNames.get(id) ?? id);
    return blocked('Verify the stitch line on ' + pieces.join(', ') + ' in Check lengths.');
  }
  if (seam.stitchOn === 'cut')
    return blocked('This seam uses the cut edge. Choose the stitch line in Edit seam.');
  const geometry = shirtSeamCheckGeometry(fixture, seam);
  if (!geometry)
    return blocked('A stitch line could not be resolved. Review this seam in Check lengths.');
  const pair = pairShirtPatternSeam(fixture, seamForNotchReview(seam), 2);
  if (pair.status === 'ambiguous') return blocked(pair.message);
  if (
    pair.chainMetrics.lengthsM.some(
      (length, i) => Math.abs(length * 1000 - geometry.lengths[i]!) > 0.1,
    )
  )
    return blocked(
      'This seam takes up fabric before sewing. Review its finished stitch lengths in Check lengths.',
    );
  const ratio = seam.plannedRatio ?? 1;
  const stops = sewingPathStops(pair.pairs);
  const sections = stops.slice(1).map((endIndex, i) => {
    const startIndex = stops[i]!;
    const start = pair.pairs[startIndex]!;
    const end = pair.pairs[endIndex]!;
    const span = pair.pairs.slice(startIndex, endIndex + 1);
    const aMm = end.a.arcMm - start.a.arcMm;
    const bMm = end.b.arcMm - start.b.arcMm;
    const key = sewingSectionKey(start, end);
    const easeMm = stops.length > 2 ? plannedSectionEase(seam.sectionEase, key, aMm) : undefined;
    return {
      a: sectionRuns(span.map(({ a }) => a)),
      b: sectionRuns(span.map(({ b }) => b)),
      key,
      easeMm,
      aMm,
      bMm,
      deltaMm: bMm - aMm,
      residualMm: bMm - (easeMm === undefined ? aMm * ratio : aMm + easeMm),
    };
  });
  const last = pair.pairs.at(-1)!;
  // Both sides advance together within a section. Use their combined arclength
  // so longer sections also occupy more of the slider.
  const length = last.a.arcMm + last.b.arcMm;
  const walkStops = stops.map((pairIndex): SeamWalkStop => {
    const { a, b, notch } = pair.pairs[pairIndex]!;
    return {
      landmark:
        pairIndex === 0
          ? 'start'
          : pairIndex === pair.pairs.length - 1
            ? 'end'
            : JSON.stringify([
                a.pieceId,
                notch?.a.sourceId ?? notch?.a.matchKey ?? notch?.a.point,
                b.pieceId,
                notch?.b.sourceId ?? notch?.b.matchKey ?? notch?.b.point,
              ]),
      progress: (a.arcMm + b.arcMm) / length,
      notch: notch && {
        a: { pieceId: a.pieceId, point: notch.a.point },
        b: { pieceId: b.pieceId, point: notch.b.point },
      },
    };
  });
  const staleEase = Boolean(
    seam.sectionEase?.some(
      ({ section }) => !sections.some(({ key, easeMm }) => key === section && easeMm !== undefined),
    ),
  );
  return { status: 'ready', sections, stops: walkStops, ratio, staleEase };
}

export function seamWalkPosition(plan: SeamWalkPlan, position: number) {
  const offset = Math.max(0, Math.min(position, plan.sections.length));
  const index = Math.max(0, Math.ceil(offset) - 1);
  return { section: plan.sections[index]!, index, fraction: offset - index };
}

export function seamWalkSliderPosition(plan: SeamWalkPlan, progress: number) {
  const end = plan.stops.findIndex((stop) => stop.progress >= progress);
  if (end === 0) return 0;
  if (end < 0) return plan.sections.length;
  const startProgress = plan.stops[end - 1]!.progress;
  const endProgress = plan.stops[end]!.progress;
  return end - 1 + (progress - startProgress) / (endProgress - startProgress);
}

export function seamWalkContact(runs: readonly SeamWalkRun[], fraction: number) {
  const first = runs[0];
  const last = runs.at(-1);
  if (!first || !last) return;
  const start = first.stations[0]!.arcMm;
  const end = last.stations.at(-1)!.arcMm;
  const arc = start + (end - start) * fraction;
  const run = runs.find(({ stations }) => arc <= stations.at(-1)!.arcMm + 1e-6) ?? last;
  const index = run.stations.findIndex((point, i) => i > 0 && point.arcMm >= arc);
  const to = index < 0 ? run.stations.length - 1 : index;
  const a = run.stations[to - 1]!,
    b = run.stations[to]!;
  const t = Math.max(0, Math.min(1, (arc - a.arcMm) / (b.arcMm - a.arcMm)));
  const tangent = {
    x: b.pointMm.x - a.pointMm.x,
    y: b.pointMm.y - a.pointMm.y,
  };
  const at: ShirtPoint = { x: a.pointMm.x + tangent.x * t, y: a.pointMm.y + tangent.y * t };
  return { run, at, tangent };
}

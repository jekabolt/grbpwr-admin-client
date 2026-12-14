import { plannedSectionEase } from './seam-pressing';
import type { ShirtFixture, ShirtSeam } from './fixture';
import {
  seamForNotchReview,
  shirtConstructionFeatures,
  shirtSeamCheckGeometry,
  shirtUnverifiedStitchPieces,
} from './sewing';
import { pairShirtPatternSeam, savedShirtPatternSeam } from './fashioncraft-pattern-seams';
import { distanceToPolyline } from 'lib/grade-map/geom';
import { seamChains } from './seam-chain';
import { effectiveSkippedSeams, fittingAssembly, readSkippedSeamIds } from './fitting-operations';
import {
  pairSewingPaths,
  sewingNotchReadings,
  sewingPathStops,
  sewingSectionKey,
  type SewingNotch,
} from './pair-sewing-paths';

// Measure outwards from each end in sewing order. Only compare spans
// on the same recorded edge. These distances say nothing about other
// edges or attachments across the surface.
export function sheetEdgeDistances(fixture: ShirtFixture, selected: ShirtSeam) {
  const sections = fixture.sheetLayers?.edgeSections;
  if (
    !sections?.size ||
    !selected.proportional ||
    selected.stitchOn !== 'sewing' ||
    fixture.seams.some((s) => s.foldPly && s.operationNumber === selected.operationNumber) ||
    !fixture.seams.some((s) => s.id === selected.id || s.joinedPlyOf === selected.id)
  )
    return [];
  const active = fixture.seams.flatMap((seam) =>
    seam.stitchOn === 'sewing' && !seam.foldPly
      ? seamChains(seam)
          .flat()
          .flatMap((side) => {
            const interval = side.fitSewingSamples && sections.get(side.fitSewingSamples);
            return interval
              ? [{ ...interval, piece: side.pieceId, number: seam.operationNumber }]
              : [];
          })
      : [],
  );
  return seamChains(selected).flatMap((chain, index) => {
    const reverse = index === 1 && selected.direction === 'reversed';
    return (reverse ? [...chain].reverse() : chain).flatMap((side) => {
      const edge = side.fitSewingSamples && sections.get(side.fitSewingSamples);
      if (!edge || Math.abs(edge.from - edge.to) === edge.length) return [];
      const a = Math.min(edge.from, edge.to),
        b = Math.max(edge.from, edge.to);
      const neighbors = active.filter(
        (s) =>
          s.piece === side.pieceId &&
          s.run === edge.run &&
          s.number !== selected.operationNumber &&
          Math.abs(s.length - edge.length) < 1e-4,
      );
      const outward = (at: number, sign: 1 | -1) => {
        let mm = sign === 1 ? edge.length - at : at;
        const seams = new Set<number>();
        for (const other of neighbors) {
          const x = (other.from - at) * sign,
            y = (other.to - at) * sign;
          if (Math.max(x, y) <= 0) continue;
          const distance = Math.max(0, Math.min(x, y));
          if (distance > mm + 1e-4) continue;
          if (distance < mm - 1e-4) seams.clear();
          seams.add(other.number);
          mm = Math.min(mm, distance);
        }
        return { mm, seams: [...seams].sort((x, y) => x - y) };
      };
      const low = outward(a, -1),
        high = outward(b, 1);
      const backward = edge.from > edge.to !== (!!side.walkBackward !== reverse);
      return [
        {
          side: index ? 'B' : 'A',
          piece: side.pieceId,
          before: backward ? high : low,
          after: backward ? low : high,
        },
      ];
    });
  });
}

export type SeamLengthUnit = 'mm' | '%';

export const defaultSeamLengthLimits: Record<SeamLengthUnit, string> = {
  mm: '3',
  '%': '1',
};

function difference(a: number, b: number, ratio: number, easeMm?: number) {
  const expectedB = easeMm === undefined ? a * ratio : a + easeMm;
  const differenceMm = b - expectedB;
  return { a, b, expectedB, differenceMm, differencePercent: (100 * differenceMm) / expectedB };
}

function hasAdjoiningSeam(fixture: ShirtFixture, seam: ShirtSeam) {
  const others = fixture.seams
    .filter(({ id }) => id !== seam.id)
    .flatMap((entry) => seamChains(entry).flat());
  return seamChains(seam)
    .flat()
    .some(({ pieceId, samples }) => {
      const start = samples[0]!;
      const end = samples.at(-1)!;
      return others.some(
        (part) =>
          part.pieceId === pieceId &&
          [start, end].some((point) => distanceToPolyline(point, part.samples, false) <= 0.3),
      );
    });
}

type ReviewPaths = ReturnType<typeof savedShirtPatternSeam>;

// Unlike the notch walk, the proportional plan has no forced notch pairs.
// Even at coarse spacing it includes both sides of each junction.
function stitchPositions(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  paths: ReviewPaths,
  lengths: readonly [number, number],
) {
  if (!seam.proportional || (!seam.sideATail?.length && !seam.sideBTail?.length)) return;
  const plan = pairShirtPatternSeam(fixture, seam, Math.max(...lengths));
  if (
    plan.status !== 'matched' ||
    plan.chainMetrics.lengthsM.some((length, i) => Math.abs(length * 1000 - lengths[i]!) > 0.1)
  )
    return;
  const { a, b, direction } = paths;
  const joins = plan.pairs.flatMap((next, i) => {
    const prev = plan.pairs[i - 1];
    if (!prev) return [];
    return (['a', 'b'] as const).flatMap((side) =>
      prev[side].spanIndex === next[side].spanIndex
        ? []
        : [
            {
              side,
              from: prev[side].pieceId,
              to: next[side].pieceId,
              a: next.a.arcMm,
              b: next.b.arcMm,
            },
          ],
    );
  });
  if (!joins.length) return;
  const tipOf = (mark: SewingNotch, pieceId: string) => {
    const matches = shirtConstructionFeatures(fixture, pieceId)?.notches.filter(
      (n) =>
        n.origin === 'detected' &&
        n.ranges.length === 1 &&
        n.seg[0].x === mark.point.x &&
        n.seg[0].y === mark.point.y,
    );
    if (matches?.length === 1) return matches[0]!.seg[1];
  };
  const readings = [
    sewingNotchReadings('a', a, false, tipOf),
    sewingNotchReadings('b', b, direction === 'reversed', tipOf),
  ] as const;
  const directed = readings.map((side) => side?.map((m) => !!m?.directed));
  return {
    joins,
    a: readings[0]?.map((m) => m?.mm),
    b: readings[1]?.map((m) => m?.mm),
    ...(directed.some((side) => side?.some(Boolean)) ? { directed } : {}),
  };
}

function checkNotches(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  review: ShirtSeam,
  paths: ReviewPaths,
  lengths: readonly [number, number],
  ratio: number,
) {
  const { a, b, direction } = paths;
  const countA = a.notches?.length ?? 0;
  const countB = b.notches?.length ?? 0;
  if (!countA && !countB && !seam.sectionEase?.length) return;
  if ((!countA || !countB) && !seam.notchSections && !seam.proportional) return;

  const readSections = (walk: typeof direction) => {
    const spacingMm = Math.max(...lengths);
    const plan =
      walk === direction
        ? pairShirtPatternSeam(fixture, review, spacingMm)
        : pairSewingPaths({ a, b, direction: walk, spacingMm });
    if (plan.status === 'ambiguous') return { message: plan.message };
    // Some assembly operations take up fabric in a fold before the seam is walked.
    if (plan.chainMetrics.lengthsM.some((length, i) => Math.abs(length * 1000 - lengths[i]!) > 0.1))
      return;
    const ends = sewingPathStops(plan.pairs).map((index) => plan.pairs[index]!);
    const sections = ends.slice(1).map((end, i) => {
      const start = ends[i]!;
      const key = sewingSectionKey(start, end);
      const aMm = end.a.arcMm - start.a.arcMm;
      const easeMm = ends.length > 2 ? plannedSectionEase(seam.sectionEase, key, aMm) : undefined;
      return { key, easeMm, ...difference(aMm, end.b.arcMm - start.b.arcMm, ratio, easeMm) };
    });
    const stale = seam.sectionEase?.some(
      ({ section }) => !sections.some(({ key, easeMm }) => section === key && easeMm !== undefined),
    );
    const message =
      stale && walk === direction
        ? 'Review ease targets with changed notch pairs or invalid lengths.'
        : undefined;
    return { sections, message };
  };
  const current = readSections(direction);
  if (!current) return;
  const oppositeDirection = direction === 'same' ? 'reversed' : 'same';
  const opposite =
    seam.zipper || seam.sideA.pieceId === seam.sideB.pieceId
      ? undefined
      : readSections(oppositeDirection);
  return {
    countA,
    countB,
    ...current,
    opposite: opposite?.sections,
    canReverse: Boolean(
      !seam.proportional && opposite?.sections && !hasAdjoiningSeam(fixture, seam),
    ),
  };
}

// Compare complete assigned spans on both sides. A shared endpoint,
// an extra ply or a second sewing pass on a different path is not a
// repeated pair. Mixed chains without a one-to-one pairing are ambiguous.
export function repeatedSeamSpans(seams: readonly ShirtSeam[]) {
  const groups = new Map<string, Set<ShirtSeam>>();
  for (const seam of seams) {
    if (seam.zipper || seam.id.startsWith('layer:')) continue;
    const [a, b] = seamChains(seam);
    if (a.length !== b.length) continue;
    const reversed = seam.direction === 'reversed';
    for (const [i, first] of a.entries()) {
      const second = b[reversed ? b.length - 1 - i : i]!;
      const span = (side: typeof first) =>
        JSON.stringify([side.pieceId, side.contourId, side.range, side.trim, side.crossesOrigin]);
      const opposed = (Boolean(first.walkBackward) !== Boolean(second.walkBackward)) !== reversed;
      const key = JSON.stringify([
        seam.stitchOn ?? 'sewing',
        opposed,
        ...[span(first), span(second)].sort(),
      ]);
      const group = groups.get(key) ?? new Set<ShirtSeam>();
      group.add(seam);
      groups.set(key, group);
    }
  }
  const repeated = new Map<string, Set<number>>();
  for (const group of groups.values()) {
    if (group.size < 2) continue;
    for (const seam of group) {
      const others = repeated.get(seam.id) ?? new Set<number>();
      for (const other of group) if (other !== seam) others.add(other.operationNumber);
      repeated.set(seam.id, others);
    }
  }
  return repeated;
}

function measureSeams(fixture: ShirtFixture, seams: readonly ShirtSeam[]) {
  const unavailable: ShirtSeam[] = [];
  const unverifiedPieceIds = new Set<string>();
  const measured = seams.flatMap((seam) => {
    if (seam.id.startsWith('layer:')) return [];
    const suspect = shirtUnverifiedStitchPieces(fixture, seam);
    if (suspect.length) {
      suspect.forEach((id) => unverifiedPieceIds.add(id));
      unavailable.push(seam);
      return [];
    }
    const geometry = shirtSeamCheckGeometry(fixture, seam);
    if (!geometry) {
      unavailable.push(seam);
      return [];
    }
    const [a, b] = geometry.lengths;
    const ratio = seam.plannedRatio ?? 1;
    const expectedB = a * ratio;
    if (!Number.isFinite(expectedB) || expectedB <= 0 || !Number.isFinite(b) || b <= 0) {
      unavailable.push(seam);
      return [];
    }
    const review = seamForNotchReview(seam);
    const paths =
      seam.stitchOn === 'cut' || review.proportional
        ? undefined
        : savedShirtPatternSeam(fixture, review, 'sewing');
    const notches =
      (paths && checkNotches(fixture, seam, review, paths, geometry.lengths, ratio)) ??
      (seam.sectionEase?.length
        ? {
            countA: 0,
            countB: 0,
            sections: undefined,
            opposite: undefined,
            canReverse: false,
            message: 'Review ease targets with changed notch pairs or invalid lengths.',
          }
        : undefined);
    const expectedEase = notches?.sections?.some(({ easeMm }) => easeMm !== undefined)
      ? notches.sections.reduce((total, section) => total + section.expectedB, 0) - a
      : undefined;
    return [
      {
        seam,
        sides: geometry.sides,
        positions: paths && stitchPositions(fixture, seam, paths, geometry.lengths),
        ratio,
        ...difference(a, b, ratio, expectedEase),
        notches,
      },
    ];
  });
  return {
    measured,
    unavailable,
    unverifiedPieceIds: [...unverifiedPieceIds],
    unverifiedPieces: [...unverifiedPieceIds].map((id) => fixture.pieceDisplayNames.get(id) ?? id),
  };
}

type Measurement = ReturnType<typeof measureSeams>['measured'][number];
export type SeamLengthDiagnostic = Measurement & { passes?: readonly Measurement[] };

// Keep the editable row and both original highlights, but compare the host
// separately with each ply only when the fitting plan actually does so.
export function seamLengthDiagnostics(fixture: ShirtFixture, fit?: Pick<ShirtFixture, 'seams'>) {
  const report = measureSeams(fixture, fixture.seams);
  const assembled =
    fit ??
    (fixture.sheetLayers?.card && !fixture.seams.some((s) => s.joinedPlyOf)
      ? fittingAssembly(fixture, effectiveSkippedSeams(fixture.seams, readSkippedSeamIds(fixture)))
      : fixture);
  const plies = new Map<string, ShirtSeam[]>();
  for (const seam of assembled.seams) {
    if (!seam.joinedPlyOf) continue;
    const group = plies.get(seam.joinedPlyOf) ?? [];
    group.push(seam);
    plies.set(seam.joinedPlyOf, group);
  }
  const measured = report.measured.map((row): SeamLengthDiagnostic => {
    const pair = plies.get(row.seam.id);
    if (row.seam.joinedPlyOf || pair?.length !== 2) return row;
    const passes = measureSeams(fixture, pair).measured;
    if (passes.length !== pair.length) return row;
    const worst = (key: 'differenceMm' | 'differencePercent') =>
      passes.reduce((a, b) => (Math.abs(a[key]) >= Math.abs(b[key]) ? a : b));
    return {
      ...worst('differenceMm'),
      differencePercent: worst('differencePercent').differencePercent,
      notches:
        passes.find((p) => p.notches?.message)?.notches ?? passes.find((p) => p.notches)?.notches,
      seam: row.seam,
      sides: row.sides,
      positions: undefined,
      passes,
    };
  });
  return { ...report, measured };
}

export function seamLengthOutsideTolerance(
  diagnostics: readonly SeamLengthDiagnostic[],
  unit: SeamLengthUnit,
  limit: number,
) {
  const distance = (entry: SeamLengthDiagnostic) =>
    Math.abs(unit === 'mm' ? entry.differenceMm : entry.differencePercent);
  return diagnostics
    .filter((entry) => sewingDifferenceOutsideTolerance(entry, unit, limit))
    .sort((a, b) => distance(b) - distance(a));
}

type SewingDifference = Pick<SeamLengthDiagnostic, 'differenceMm' | 'differencePercent'>;

export function sewingDifferenceOutsideTolerance(
  entry: SewingDifference,
  unit: SeamLengthUnit,
  limit: number,
) {
  return Math.abs(unit === 'mm' ? entry.differenceMm : entry.differencePercent) - limit > 1e-8;
}

export function hasNotchWarning(
  entry: SeamLengthDiagnostic,
  unit: SeamLengthUnit,
  limit: number,
): boolean {
  if (entry.passes) return entry.passes.some((pass) => hasNotchWarning(pass, unit, limit));
  const notches = entry.notches;
  return Boolean(
    notches &&
      (notches.message ||
        notches.sections?.some((part) => sewingDifferenceOutsideTolerance(part, unit, limit))),
  );
}

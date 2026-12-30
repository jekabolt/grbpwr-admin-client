import {
  pairSewingPaths,
  type SavedSewingSide,
  type SewingNotch,
  type SewingPathStation,
} from './pair-sewing-paths';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import {
  previewShirtStitchingSide,
  proportionalSewingContour,
  seamSpansOverlap,
  shirtConstructionFeatures,
  shirtGeneratedCut,
  shirtStitchingContour,
} from './sewing';
import { foldedCourses } from './seam-course-measurements';
import { minimumNotchSectionMm } from './seam-span';
import { inheritedStitching, shirtMNotchMigrations } from './shirt-m-notch-migration';
import { allowancePressAngle, type AllowancePress } from './seam-pressing';
import { seamChains } from './seam-chain';
import { registeredPaths, registrationSource, seamMatchFor } from './grading/seam-registration';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';

export function usedFittingCut(fixture: ShirtFixture, pieceId: string) {
  const variedCut = fixture.allowanceProfiles?.has(pieceId) && fixture.finishingCuts?.get(pieceId);
  return (
    fixture.authoredDartCuts?.get(pieceId) ?? (variedCut || shirtGeneratedCut(fixture, pieceId))
  );
}

/** The signed side of the sewing line occupied by the panel, away from its allowance. */
export function markedShellSide(
  fixture: ShirtFixture,
  stations: readonly SewingPathStation[],
  requireCut?: readonly ShirtPoint[],
): -1 | 1 | undefined {
  const owner = stations[0]?.pieceId;
  if (!owner || stations.some(({ pieceId }) => pieceId !== owner)) return;
  const contour = shirtStitchingContour(fixture, owner);
  if (!contour) return;
  let direction = 0;
  let measured = 0;
  let supported = 0;
  for (let i = 1; i < stations.length; ++i) {
    const { pointMm: a } = stations[i - 1]!;
    const { pointMm: b } = stations[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.1) continue;
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const x = (0.75 * (a.y - b.y)) / length;
    const y = (0.75 * (b.x - a.x)) / length;
    const plus = { x: center.x + x, y: center.y + y };
    const minus = { x: center.x - x, y: center.y - y };
    const positive = inside(plus, contour);
    const negative = inside(minus, contour);
    if (positive === negative) continue;
    measured += length;
    direction += (positive ? 1 : -1) * length;
    if (requireCut && inside(plus, requireCut) && inside(minus, requireCut)) supported += length;
  }
  if (requireCut && (supported < 0.45 * measured || Math.abs(direction) < 0.75 * measured)) return;
  if (Math.abs(direction) > 1e-6) return direction > 0 ? 1 : -1;
}

export function stitchingStationRuns(stations: readonly SewingPathStation[]) {
  const runs: SewingPathStation[][] = [];
  for (const station of stations) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (
      run &&
      last?.pieceId === station.pieceId &&
      last.spanIndex === station.spanIndex &&
      last.source === station.source
    )
      run.push(station);
    else runs.push([station]);
  }
  return runs.filter((run) => run.length > 1 && run[0]!.source === 'sewing');
}

export function allowancePressConflict(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  press: AllowancePress,
) {
  if (seam.zipper || seam.stitchOn === 'cut') return;
  const [a, b] = seamChains(seam);
  const targetSides = [
    ['a', a],
    ['b', b],
  ] as const;
  return fixture.seams.find((other) => {
    const otherPress = other.allowancePress;
    if (other.id === seam.id || !otherPress || other.zipper || other.stitchOn === 'cut')
      return false;
    const [otherA, otherB] = seamChains(other);
    return targetSides.some(([side, spans]) =>
      (
        [
          ['a', otherA],
          ['b', otherB],
        ] as const
      ).some(
        ([otherSide, otherSpans]) =>
          allowancePressAngle(press, side) !== allowancePressAngle(otherPress, otherSide) &&
          spans.some((span) => otherSpans.some((otherSpan) => seamSpansOverlap(span, otherSpan))),
      ),
    );
  });
}

export function canPressSeamAllowances(fixture: ShirtFixture, seam: ShirtSeam) {
  if (seam.zipper || seam.stitchOn === 'cut' || seam.id.startsWith('layer:')) return false;
  const pattern = pairShirtPatternSeam(
    fixture,
    seam,
    14,
    'sewing',
    useFittingNotches(fixture, seam),
  );
  if (pattern.status !== 'matched') return false;
  return (['a', 'b'] as const).every((side) =>
    stitchingStationRuns(pattern.pairs.map((pair) => pair[side])).some((run) => {
      const pieceId = run[0]!.pieceId;
      const cut =
        usedFittingCut(fixture, pieceId) ??
        fixture.pieces
          .find((piece) => piece.pieceId === pieceId)
          ?.contours[0].vertices.map(({ pointMm }) => pointMm);
      return cut && markedShellSide(fixture, run, cut) !== undefined;
    }),
  );
}

export function useFittingNotches(fixture: ShirtFixture, seam: ShirtSeam) {
  // Moving an ordinary imported operation to a stitch path must not invent notch pairs.
  return Boolean(
    seam.notchSections ||
      seam.stitchOn ||
      seamMatchFor(fixture, seam) ||
      inheritedStitching(fixture, seam)?.orderedNotches,
  );
}

function positionOnPath(point: ShirtPoint, path: readonly ShirtPoint[]) {
  let length = 0;
  let best = { distance: Infinity, arc: 0, point };
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const size = Math.hypot(dx, dy);
    if (size < 1e-8) continue;
    const t = Math.max(
      0,
      Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (size * size)),
    );
    const distance = Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
    if (distance < best.distance)
      best = { distance, arc: length + t * size, point: { x: a.x + t * dx, y: a.y + t * dy } };
    length += size;
  }
  return { ...best, length };
}

function savedSide(
  fixture: ShirtFixture,
  sides: readonly ShirtSide[],
  stitchOn: 'sewing' | 'cut',
  seam: Pick<ShirtSeam, 'notchSections' | 'proportional'>,
): SavedSewingSide {
  const { notchSections, proportional } = seam;
  const notches: SewingNotch[] = [];
  const spans = sides.map((side, spanIndex) => {
    const features = shirtConstructionFeatures(fixture, side.pieceId);
    const sewingContour = side.fitSewingSamples
      ? undefined
      : proportional
        ? proportionalSewingContour(fixture, side.pieceId, stitchOn)
        : stitchOn === 'sewing'
          ? shirtStitchingContour(fixture, side.pieceId)
          : shirtGeneratedCut(fixture, side.pieceId);
    if (proportional)
      return {
        pieceId: side.pieceId,
        cutStations: side.samples,
        sewingContour,
        sewingPath: side.fitSewingSamples,
        walkBackward: side.walkBackward,
      };
    const sewingPath =
      side.fitSewingSamples ??
      (sewingContour && previewShirtStitchingSide(fixture, side, stitchOn)?.samples);
    const ordered =
      (stitchOn === 'sewing' ? features?.notches : undefined)?.flatMap((notch) => {
        const at = notch.seamSourceAt ?? notch.at;
        const cut = positionOnPath(at, side.samples);
        const sewing = sewingPath && positionOnPath(at, sewingPath);
        if (cut.distance > 2 && (!sewing || sewing.distance > 2)) return [];
        const on = sewing && sewing.distance < cut.distance ? 'sewing' : 'cut';
        const projected = on === 'sewing' ? sewing! : cut;
        if (notchSections) {
          const nearStart = cut.arc < minimumNotchSectionMm;
          const nearEnd = cut.length - cut.arc < minimumNotchSectionMm;
          if (
            (spanIndex === 0 && (side.walkBackward ? nearEnd : nearStart)) ||
            (spanIndex === sides.length - 1 && (side.walkBackward ? nearStart : nearEnd))
          )
            return [];
        }
        const sourceId =
          notch.markId ??
          notch.authoredGroup?.groupId ??
          (notch.ranges.length
            ? JSON.stringify(notch.ranges.map(({ path, from, to }) => [path, from, to]))
            : undefined);
        return [{ point: at, spanIndex, on, cut, arc: projected.arc, sourceId }];
      }) ?? [];
    ordered.sort((a, b) => (side.walkBackward ? b.arc - a.arc : a.arc - b.arc));
    for (const { point, on, sourceId } of ordered) {
      if (
        notches.some(
          (mark) =>
            sides[mark.spanIndex]?.pieceId === side.pieceId &&
            Math.hypot(mark.point.x - point.x, mark.point.y - point.y) < 0.2,
        )
      )
        continue;
      notches.push({ point, spanIndex, on: on as 'cut' | 'sewing', sourceId });
    }
    let arc = 0;
    const cutVertices = side.samples.map((point, i) => {
      const previous = side.samples[i - 1];
      if (previous) arc += Math.hypot(point.x - previous.x, point.y - previous.y);
      return { point, arc };
    });
    const cutStations = [
      ...cutVertices,
      ...ordered.filter(({ on }) => on === 'cut').map(({ cut }) => cut),
    ]
      .sort((a, b) => a.arc - b.arc)
      .filter(({ arc }, i, all) => i === 0 || arc - all[i - 1]!.arc > 1e-6)
      .map(({ point }) => point);
    return {
      pieceId: side.pieceId,
      cutStations,
      sewingContour,
      sewingPath: side.fitSewingSamples,
      walkBackward: side.walkBackward,
    };
  });
  return { spans, notches };
}

function sourceShirtPatternSeam(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  stitchOn: 'sewing' | 'cut',
) {
  return {
    id: seam.id,
    operationNumber: seam.operationNumber,
    direction: seam.direction,
    a: savedSide(fixture, [seam.sideA, ...(seam.sideATail ?? [])], stitchOn, seam),
    b: savedSide(fixture, [seam.sideB, ...(seam.sideBTail ?? [])], stitchOn, seam),
  };
}

export function inspectSeamMarks(fixture: ShirtFixture, seam: ShirtSeam) {
  // Review copies filter marks near the cut endpoints. Resolve the original
  // marks first so that explicit boundary confirmations stay verifiable.
  const original = fixture.seams.find((item) => item.id === seam.id);
  const paths = sourceShirtPatternSeam(
    fixture,
    { ...seam, notchSections: original?.notchSections },
    'sewing',
  );
  return registrationSource(fixture.projection.sizeToken, seam, paths);
}

// A pleat is a many-to-one catch, not a series of independent notch pairs.
// Only use the fitting engine's actual course and account for every raw mark.
export function confirmedPleat(fixture: ShirtFixture, seam: ShirtSeam) {
  const joint = foldedCourses(fixture).get(seam.id);
  if (!joint?.backing || seamMatchFor(fixture, seam)) return;
  const { side, guides } = joint.backing;
  const input = inspectSeamMarks(fixture, seam);
  if (!input || input.a.ends.length || input.b.ends.length) return;
  const backing = side === 0 ? input.a : input.b;
  const mate = side === 0 ? input.b : input.a;
  const marks = guides.flatMap((g) => g.marks);
  if (mate.interior.length || !marks.length || marks.length !== backing.interior.length) return;
  const same = (p: ShirtPoint, q: ShirtPoint) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-5;
  if (marks.some((p, i) => !same(p, backing.interior[i].mark.point))) return;
  const intakeMm = guides.reduce((sum, g) => sum + g.endMm - g.startMm, 0);
  const lengths = joint.chainMetrics.lengthsM;
  if (
    Math.abs(lengths[side] * 1000 + intakeMm - backing.length) > 0.1 ||
    Math.abs(lengths[1 - side] * 1000 - mate.length) > 0.1
  )
    return;
  const first = joint.pairs[0],
    last = joint.pairs.at(-1);
  if (
    !first ||
    !last ||
    !same(input.a.at(0), first.a.point) ||
    !same(input.b.at(0), first.b.point) ||
    !same(input.a.at(input.a.length), last.a.point) ||
    !same(input.b.at(input.b.length), last.b.point)
  )
    return;
  let from = 0,
    start = 0;
  const spans = [];
  for (const g of [
    ...guides,
    {
      startMm: backing.length,
      endMm: backing.length,
      catchMm: mate.length,
      catchPoint: mate.at(mate.length),
    },
  ]) {
    if (
      g.startMm - start < minimumNotchSectionMm ||
      g.catchMm - from < minimumNotchSectionMm ||
      !same(mate.at(g.catchMm), g.catchPoint)
    )
      return;
    const folded = { from: start, to: g.startMm };
    const straight = { from, to: g.catchMm };
    spans.push(side === 0 ? { a: folded, b: straight } : { a: straight, b: folded });
    start = g.endMm;
    from = g.catchMm;
  }
  return { side, intakeMm, flatMm: backing.length, spans, input };
}

function manualPaths(fixture: ShirtFixture, seam: ShirtSeam) {
  const record = seamMatchFor(fixture, seam);
  if (!record) return;
  try {
    const source = inspectSeamMarks(fixture, seam);
    if (!source) return null;
    const result = registeredPaths(source, record);
    if (result.remaining) return null;
    return { ...result.paths, id: seam.id, operationNumber: seam.operationNumber };
  } catch {
    return null;
  }
}

export function savedShirtPatternSeam(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  stitchOn: 'sewing' | 'cut',
) {
  if (stitchOn === 'sewing' && !seam.proportional) {
    const paths = manualPaths(fixture, seam);
    if (paths) return paths;
  }
  return sourceShirtPatternSeam(fixture, seam, stitchOn);
}

// Use the very same passes and spacing as the size fitting. A one-sided
// notch can leave seam lengths valid while preventing a paired walk.
export function fittingNotches(fixture: ShirtFixture, passes: readonly { seam: ShirtSeam }[]) {
  const pleat = passes.length === 1 ? confirmedPleat(fixture, passes[0].seam) : undefined;
  let notchCount = 0;
  let manualPairs: number | undefined;
  let warning: string | undefined;
  let counts: readonly [number, number] | undefined;
  let notchSides: readonly [SavedSewingSide, SavedSewingSide] | undefined;
  for (const { seam } of passes) {
    if (pleat) break;
    const line = seam.stitchOn === 'cut' ? 'cut' : 'sewing';
    const plan = pairShirtPatternSeam(fixture, seam, 14, line);
    if (plan.status === 'matched') {
      notchCount += plan.pairs.filter(({ notch }) => notch).length;
      if (passes.length === 1 && line === 'sewing' && !seam.proportional)
        manualPairs = seamMatchFor(fixture, seam)?.pairs.length;
    }
    if (plan.status !== 'ambiguous' || warning !== undefined) continue;
    warning = plan.message;
    if (passes.length === 1 && !seam.foldPly && !seam.notchPlan) {
      const { a, b } = savedShirtPatternSeam(fixture, seam, line);
      notchSides = [a, b];
      counts = [a.notches?.length ?? 0, b.notches?.length ?? 0];
    }
  }
  return { notchCount, warning, counts, notchSides, manualPairs, pleat };
}

export function pairShirtPatternSeam(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  spacingMm: number,
  stitchOn: 'sewing' | 'cut' = 'sewing',
  useOrderedNotches = true,
) {
  if (stitchOn === 'sewing' && useOrderedNotches && !seam.proportional) {
    const paths = manualPaths(fixture, seam);
    if (paths === null)
      return {
        status: 'ambiguous' as const,
        code: 'notch-identity' as const,
        message: 'Seam or marks changed. Review the match.',
      };
    if (paths) return pairSewingPaths({ ...paths, spacingMm });
  }
  if (stitchOn === 'sewing' && seam.foldPly) return seam.foldPly;
  if (stitchOn === 'sewing' && useOrderedNotches && seam.notchPlan?.spacingMm === spacingMm)
    return seam.notchPlan.pattern;
  const ordinary = sourceShirtPatternSeam(fixture, seam, stitchOn);
  if (!seam.proportional && stitchOn === 'sewing') {
    const { operations, addedMarks } = shirtMNotchMigrations({
      workspaceSha256: fixture.sha256,
      pieces: fixture.pieces,
      seams: [ordinary],
      marks: fixture.authoredPatternMarks ?? [],
    });
    const recovered = operations[0];
    if (recovered && !addedMarks.length) return pairSewingPaths({ ...recovered, spacingMm });
  }
  if (useOrderedNotches) return pairSewingPaths({ ...ordinary, spacingMm });
  // A contour migration has no authority to make new notch correspondences.
  return pairSewingPaths({
    ...ordinary,
    a: { ...ordinary.a, notches: [] },
    b: { ...ordinary.b, notches: [] },
    spacingMm,
  });
}

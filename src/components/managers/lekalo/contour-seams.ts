import { compound, orderedSpans, type SpanAddress } from './desk-chain';
import { seamChains } from './seam-chain';
import { pathOf, pointAt, project } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { seamForNotchReview } from './sewing';
import { sewingPathStops } from './pair-sewing-paths';
import {
  hasNotchWarning,
  sewingDifferenceOutsideTolerance,
  type SeamLengthDiagnostic as Row,
  type SeamLengthUnit,
} from './seam-length-check';

export type Tolerance = { unit: SeamLengthUnit; limit: number };

// A matching total can hide a mismatch between notches or on a separate pass.
export function seamWithinTolerance(
  { row, check }: { row?: Row; check: Check },
  { unit, limit }: Tolerance,
) {
  if (!row || check.kind === 'pair') return false;
  const passes = row.passes ?? [row];
  return [...passes, ...(row.combined ? [row.combined] : [])].every(
    (pass) =>
      !hasNotchWarning(pass, unit, limit) && !sewingDifferenceOutsideTolerance(pass, unit, limit),
  );
}
// The linked preview may repair only newly introduced or worsened mismatches.
// Keep existing out-of-tolerance seams visible for deliberate manual review.
export function needsLinkedFix(
  change: { row?: Row; prior?: Row; check: Check },
  tolerance: Tolerance,
) {
  return (
    !seamWithinTolerance(change, tolerance) &&
    (!change.prior || !change.row || change.check.priority >= 3)
  );
}
export type Repair = {
  id: string;
  seamId: string;
  at: ShirtPoint;
  index: number;
  delta: number;
  keys: string[];
  residuals: number[];
};
export type Check = {
  kind: 'pair' | 'notch' | 'length' | 'section' | 'ok' | 'prior';
  priority: number;
  delta: number;
  index?: number;
  at?: ShirtPoint;
  target?: ShirtPoint;
  peer?: ShirtPoint;
  repair?: Repair;
};
const epsilon = 0.02;
const peak = (x: number, y: number) => (Math.abs(x) > Math.abs(y) ? x : y);
const parts = (row: Row) => row.notches?.sections ?? row.referenceSections ?? [];

export function compareSections(before: Row, after: Row, tolerance: Tolerance) {
  const old = parts(before),
    now = parts(after);
  const mismatch =
    old.length !== now.length ||
    before.notches?.countA !== after.notches?.countA ||
    before.notches?.countB !== after.notches?.countB ||
    after.notches?.sections?.some((part, i) => part.key !== before.notches?.sections?.[i]?.key);
  const changed = now.map((part, i) => part.differenceMm - (old[i]?.differenceMm ?? 0));
  const delta = after.differenceMm - before.differenceMm;
  const outside = (row: Pick<Row, 'differenceMm' | 'differencePercent'>) =>
    sewingDifferenceOutsideTolerance(row, tolerance.unit, tolerance.limit);
  const largest = changed.reduce(peak, 0);
  const updated =
    !!mismatch ||
    Math.abs(largest) > epsilon ||
    Math.abs(delta) > epsilon ||
    Math.abs(before.a - after.a) > epsilon ||
    Math.abs(before.b - after.b) > epsilon ||
    before.notches?.message !== after.notches?.message;
  const index = changed.findIndex(
    (v, i) => Math.abs(v) > epsilon && Math.abs(v + (changed[i + 1] ?? Infinity)) < 0.05,
  );
  // A larger improvement on another span must not hide the span that got worse.
  let issue = -1;
  for (const [i, s] of now.entries()) {
    if (
      outside(s) &&
      Math.abs(s.differenceMm) > Math.abs(old[i]?.differenceMm ?? 0) + epsilon &&
      (issue < 0 || Math.abs(changed[i]!) > Math.abs(changed[issue]!))
    )
      issue = i;
  }
  const lengthIssue =
    outside(after) && Math.abs(after.differenceMm) > Math.abs(before.differenceMm) + epsilon;
  const level: Check =
    mismatch || after.notches?.message
      ? { kind: 'pair', priority: 5, delta }
      : index >= 0 &&
          after.notches?.sections &&
          Math.abs(delta) < 0.05 &&
          changed.filter((v) => Math.abs(v) > epsilon).length === 2
        ? { kind: 'notch', priority: issue >= 0 ? 4 : 2, delta: changed[index]!, index }
        : issue >= 0
          ? { kind: 'section', priority: 4, delta: changed[issue]!, index: issue }
          : lengthIssue
            ? { kind: 'length', priority: 3, delta }
            : {
                kind: outside(after) || now.some(outside) ? 'prior' : 'ok',
                priority: 1,
                delta: peak(delta, largest),
              };
  return { updated, level };
}

export function inspectSeam(before: Row | undefined, row: Row | undefined, tolerance: Tolerance) {
  if (!row || !before)
    return { updated: true, level: { kind: 'pair', priority: 5, delta: 0 } as Check };
  const prior = before.passes ?? [before],
    next = row.passes ?? [row];
  if (prior.length !== next.length)
    return { updated: true, level: { kind: 'pair', priority: 5, delta: 0 } as Check };
  const checks = next.map((pass, i) => compareSections(prior[i]!, pass, tolerance));
  if (row.combined && before.combined)
    checks.push(compareSections(before.combined, row.combined, tolerance));
  return (
    checks
      .filter((c) => c.updated)
      .sort(
        (a, b) =>
          b.level.priority - a.level.priority || Math.abs(b.level.delta) - Math.abs(a.level.delta),
      )[0] ?? checks[0]!
  );
}

// A repair is offered only for a single stable pair with opposite residuals.
// Measure from the start in sewing order, preserving the original distribution
// (including any intentional, unrecorded ease).
export function locateShift(
  fixture: ShirtFixture,
  id: string,
  before: Row,
  row: Row,
  check: Check,
  manualShift?: number,
  address?: SpanAddress,
): Check {
  const { seam } = row;
  const i = check.index;
  if (
    i === undefined ||
    check.kind !== 'notch' ||
    row.passes ||
    seam.zipper ||
    seam.foldPly ||
    seam.proportional ||
    seam.stitchOn === 'cut'
  )
    return check;
  const sections = row.notches?.sections,
    old = before.notches?.sections;
  if (!sections || !old || !sections[i] || !sections[i + 1]) return check;
  if (compound(seam) && !address) return check;
  const group = address?.side ?? (seam.sideA.pieceId === id ? 0 : 1);
  const side = group === 0 ? 'a' : 'b';
  const index = address?.index ?? 0;
  const current = seamChains(seam)[group][index];
  if (!current || current.pieceId !== id || (!address && seam.sideA.pieceId === seam.sideB.pieceId))
    return check;
  const plan = pairShirtPatternSeam(fixture, seamForNotchReview(seam), Math.max(row.a, row.b));
  if (plan.status !== 'matched') return { ...check, kind: 'pair', priority: 5 };
  const stop = plan.pairs[sewingPathStops(plan.pairs)[i + 1]!];
  if (!stop?.notch) return check;
  const opposite = side === 'a' ? 'b' : 'a';
  const source = stop.notch[side].sourceId;
  const amount =
    manualShift ??
    (side === 'a'
      ? check.delta / (sections[i]!.easeMm === undefined ? row.ratio : 1)
      : -check.delta);
  const segment = orderedSpans(row, group).find((v) => v.index === index);
  if (!segment) return check;
  const { span: axis, reverse, lo, hi } = segment;
  const path = pathOf(axis.samples, false);
  const position = stop[side].arcMm;
  if (
    address &&
    (position <= lo + 0.001 ||
      position >= hi - 0.001 ||
      !path ||
      project(path, stop[side].pointMm).d > 0.1)
  )
    return check;
  const at = stop[side].pointMm;
  const found = { ...check, at, peer: stop[opposite].pointMm, delta: -amount };
  if (!path || Math.abs(path.total - axis.lengthMm) > 0.1) return found;
  const s = position - lo + amount;
  if (s <= 0 || s >= path.total) return found;
  const target = pointAt(path, reverse ? path.total - s : s);
  const candidate = { ...found, target };
  const mark = fixture.authoredPatternMarks?.find(
    (m) => m.id === source && m.pieceId === id && m.mode === 'notch',
  );
  if (
    !mark ||
    !mark.edges ||
    mark.notchDistance ||
    mark.pointBindings?.length ||
    mark.seamTrim ||
    mark.stitchOn ||
    !stop.notch[opposite].sourceId ||
    !seam.notchSections
  )
    return candidate;
  const cut = pathOf(current.samples, false);
  if (!cut) return candidate;
  const landing = pointAt(cut, project(cut, target).s);
  return {
    ...candidate,
    repair: {
      id: mark.id,
      seamId: seam.id,
      index: i,
      delta: amount,
      at: landing,
      keys: sections.map((p) => p.key),
      residuals: old.map((p) => p.differenceMm),
    },
  };
}

export function validateShift(row: Row | undefined, repair: Repair) {
  const parts = row?.notches?.sections;
  if (
    !parts ||
    row?.notches?.message ||
    parts.length !== repair.keys.length ||
    parts.some(
      (p, i) => p.key !== repair.keys[i] || Math.abs(p.differenceMm - repair.residuals[i]!) > 0.1,
    )
  )
    throw new Error('Cannot restore this notch precisely. Check the pair in Walk.');
}

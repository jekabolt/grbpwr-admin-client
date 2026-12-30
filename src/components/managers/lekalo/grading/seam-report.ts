import type { ShirtSeam } from '../fixture';
import {
  hasNotchWarning,
  sewingDifferenceOutsideTolerance,
  type SeamLengthDiagnostic,
  type SeamLengthUnit,
} from '../seam-length-check';

export function targetSource(seam: ShirtSeam) {
  if (seam.sectionEase?.length) return 'Section ease';
  if (seam.plannedRatio !== undefined) return 'Ratio × ' + seam.plannedRatio;
  return seam.equalLength ? 'Equal lengths' : 'No target';
}

// A displayed length difference is not necessarily a deviation from the
// planned ease. Keep registration, length, and section checks independent.
export function seamReport(
  row: {
    a?: number;
    b?: number;
    source: string;
    reason?: string;
    target?: number;
    differenceMm?: number;
    differencePercent?: number;
    diagnostic?: SeamLengthDiagnostic;
    notchIssue?: string;
  },
  unit: SeamLengthUnit,
  limit?: number,
) {
  const { a, b, source, diagnostic, differenceMm, differencePercent } = row;
  const raw =
    a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b)
      ? b - a
      : undefined;
  const valid = limit !== undefined && Number.isFinite(limit) && limit >= 0;
  const targetKnown =
    source !== 'No target' &&
    !row.reason &&
    differenceMm !== undefined &&
    differencePercent !== undefined &&
    Number.isFinite(differenceMm) &&
    Number.isFinite(differencePercent);
  const length =
    !valid || !targetKnown
      ? 'NOT CHECKED'
      : sewingDifferenceOutsideTolerance({ differenceMm, differencePercent }, unit, limit)
        ? 'OUTSIDE'
        : 'WITHIN';
  const passes = diagnostic?.passes ?? (diagnostic ? [diagnostic] : []);
  const sections = passes.flatMap((pass, run) =>
    (pass.notches?.sections ?? pass.referenceSections ?? []).map((s, index) => ({
      run,
      index,
      a: s.a,
      b: s.b,
      raw: s.b - s.a,
      deviation: targetKnown ? s.differenceMm : undefined,
      outside: valid && targetKnown && sewingDifferenceOutsideTolerance(s, unit, limit),
    })),
  );
  const notchWarning =
    !!row.notchIssue ||
    !!diagnostic?.notches?.message ||
    !!(valid && targetKnown && diagnostic && hasNotchWarning(diagnostic, unit, limit));
  return {
    raw,
    source,
    unit,
    limit,
    length,
    notchWarning,
    sections,
    deviation: targetKnown ? differenceMm : undefined,
    reason: row.reason,
    status: length === 'WITHIN' && notchWarning ? 'CHECK NOTCHES' : length,
  };
}

type Trace = { pieceId: string; samples: readonly { x: number; y: number }[] };
type Check = {
  stitching?: readonly (readonly Trace[])[];
  notchSides?: readonly import('../pair-sewing-paths').SavedSewingSide[];
  manualPairs?: number;
  seam: { id: string };
  lengths?: readonly number[];
  notchCount: number;
  notchIssue?: string;
  lengthIssue: boolean;
  pleatIntakeMm?: number;
  report: ReturnType<typeof seamReport>;
};
// A translated copy or another tessellation of the same straight edge
// should not crowd out a bend that changed shape at the same length.
function sameSpan(a: Trace, b: Trace) {
  if (a.pieceId !== b.pieceId) return false;
  function segments({ samples }: Trace) {
    return samples.slice(1).flatMap((point, i) => {
      const dx = point.x - samples[i].x;
      const dy = point.y - samples[i].y;
      const mm = Math.hypot(dx, dy);
      return mm > 1e-8 ? [{ x: dx / mm, y: dy / mm, mm }] : [];
    });
  }
  const left = segments(a),
    right = segments(b);
  let i = 0,
    j = 0,
    dx = 0,
    dy = 0;
  while (left[i] && right[j]) {
    const first = left[i],
      second = right[j];
    const step = Math.min(first.mm, second.mm);
    dx += step * (first.x - second.x);
    dy += step * (first.y - second.y);
    if (Math.hypot(dx, dy) >= 0.005) return false;
    first.mm -= step;
    second.mm -= step;
    if (first.mm <= 1e-8) i++;
    if (second.mm <= 1e-8) j++;
  }
  return [...left.slice(i), ...right.slice(j)].reduce((sum, s) => sum + s.mm, 0) < 0.005;
}

function shapeChanged(a: Check, b: Check) {
  return (
    a.stitching?.length !== b.stitching?.length ||
    a.stitching?.some((side, i) => {
      const other = b.stitching?.[i];
      return (
        !other || other.length !== side.length || side.some((span, j) => !sameSpan(span, other[j]))
      );
    })
  );
}
function marksChanged(a: Check, b: Check) {
  return (
    a.manualPairs !== b.manualPairs ||
    a.notchSides?.length !== b.notchSides?.length ||
    a.notchSides?.some((side, i) => {
      const other = b.notchSides?.[i];
      return (
        side.notches?.length !== other?.notches?.length ||
        side.notches?.some((mark, j) => {
          const prior = other?.notches?.[j];
          if (
            !prior ||
            prior.spanIndex !== mark.spanIndex ||
            prior.on !== mark.on ||
            prior.matchKey !== mark.matchKey
          )
            return true;
          const start = side.spans[mark.spanIndex]?.cutStations[0];
          const from = other?.spans[prior.spanIndex]?.cutStations[0];
          return (
            !start ||
            !from ||
            Math.hypot(
              mark.point.x - start.x - (prior.point.x - from.x),
              mark.point.y - start.y - (prior.point.y - from.y),
            ) >= 0.005
          );
        })
      );
    })
  );
}

export function seamChanges<T extends Check>(
  current: readonly T[],
  before: readonly T[] | undefined,
  sideIds: readonly string[],
) {
  const prior = new Map(before?.map((item) => [item.seam.id, item]));
  const rows = [...new Map(current.map((item) => [item.seam.id, item])).values()];
  const state = new Map<string, string>();
  for (const item of rows) {
    const id = item.seam.id;
    const was = prior.get(id);
    prior.delete(id);
    if (!before) continue;
    if (!was) {
      state.set(id, 'New');
      continue;
    }
    const issue = !!(item.lengthIssue || item.notchIssue);
    const previous = !!(was.lengthIssue || was.notchIssue);
    const changed =
      item.notchIssue !== was.notchIssue ||
      item.lengthIssue !== was.lengthIssue ||
      item.notchCount !== was.notchCount ||
      item.pleatIntakeMm !== was.pleatIntakeMm ||
      item.report.source !== was.report.source ||
      !!item.lengths !== !!was.lengths ||
      item.lengths?.some((v, i) => was.lengths && Math.abs(v - was.lengths[i]) >= 0.005) ||
      JSON.stringify(item.report.sections) !== JSON.stringify(was.report.sections);
    if (!changed) {
      if (shapeChanged(item, was)) state.set(id, 'Shape changed');
      else if (marksChanged(item, was)) state.set(id, 'Notches changed');
      continue;
    }
    const delta = Math.abs(item.report.deviation ?? 0) - Math.abs(was.report.deviation ?? 0);
    state.set(
      id,
      !item.lengths
        ? 'Not checked'
        : issue && !previous
          ? 'New issue'
          : item.report.length === 'NOT CHECKED'
            ? 'Changed'
            : previous && !issue
              ? 'Resolved'
              : delta >= 0.005
                ? 'Worse'
                : delta <= -0.005
                  ? 'Improved'
                  : 'Changed',
    );
  }
  const relevant = rows.filter((item) => sideIds.includes(item.seam.id) || state.has(item.seam.id));
  const other = rows.filter(
    (item) => !relevant.includes(item) && (item.lengthIssue || item.notchIssue),
  );
  return { rows, relevant, other, state, lost: [...prior.values()] };
}

// Keep the edited pair visible even if moving just the cut leaves both
// stitching lengths unchanged. Existing, unrelated issues stay in All seams.
export function offsetImpact<T extends Check>(
  changes: ReturnType<typeof seamChanges<T>>,
  id: string,
) {
  const selected = changes.rows.find((row) => row.seam.id === id);
  const related = changes.relevant.filter((row) => row.seam.id !== id);
  const rows = selected ? [selected, ...related] : related;
  const checks = rows.filter((row) => row.notchIssue || row.lengthIssue || !row.lengths);
  return { rows, count: checks.length + changes.lost.length, lost: changes.lost };
}

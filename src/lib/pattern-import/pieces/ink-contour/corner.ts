import { apply } from '../../adapters/raster/affine';
import { printedSpans, sameReviewOutline } from './source-span';
import { visibleSizeAxes, contourSources, type GuardPage } from '../guard/pdf-ink';
import { WorkBudget } from '../../adapters/budget';
import { PATIMPORT } from '../../types';
import type { ChainSet, PieceCandidate, PtMm, Sheet, SizeRun } from '../../types';
import { holeHit, holeCuts } from '../holes';
import { signedArea, segIntersect, segNearest } from '../geom';
import { cross, dist, sub, unit } from '../grade/vec';
import { prepareGuard, type GuardVerdict } from '../guard';

export type CornerBase = { points: PtMm[]; guard: GuardVerdict };
export type CornerSelection = {
  issue: PtMm;
  pin: PtMm;
  handles: PtMm[];
  baseKind?: 'fill';
  printed?: boolean;
  strokeIndex?: number;
  expectedPatch?: PtMm[];
};
export type CornerPreview = {
  error?: string;
  own: PtMm[];
  handles: PtMm[];
  patch?: PtMm[];
  vertex?: PtMm;
  remaining?: number;
  strokeCount?: number;
};

export function nearestOnRing(ring: PtMm[], p: PtMm) {
  let index = 0,
    hit = segNearest(p, ring[0], ring[1]);
  for (let i = 1; i < ring.length; i++) {
    const next = segNearest(p, ring[i], ring[(i + 1) % ring.length]);
    if (next.d < hit.d) {
      index = i;
      hit = next;
    }
  }
  return { ...hit, index };
}

function suggest(ring: PtMm[], issue: PtMm, own: PtMm[]) {
  const centre = nearestOnRing(ring, issue).index;
  const sides = [-1, 1].map((sign) => {
    const span: { p: PtMm; length: number }[] = [];
    let i = centre,
      length = 0;
    for (let n = 1; n < ring.length / 2 && length < 24; n++) {
      const j = (i + sign + ring.length) % ring.length;
      length += dist(ring[i], ring[j]);
      span.push({ p: ring[j], length });
      i = j;
    }
    return [16, 6].flatMap((target, slot) => {
      if (!span.length) return [];
      const pivot = span.reduce((a, b) =>
        Math.abs(a.length - target) < Math.abs(b.length - target) ? a : b,
      ).p;
      const best = own
        .slice()
        .sort((a, b) => dist(a, pivot) - dist(b, pivot))
        .find((p) => slot === 1 || nearestOnRing(ring, p).d <= 0.3);
      return best ? [best] : [];
    });
  });
  return [...sides[0], ...sides[1].reverse()];
}

/** On a repeated dotted pen one side can establish the spacing expected on the other.
 * An empty span covering several such intervals gives no support for the proposed chord. */
export function missingRepeatedMarks(handles: PtMm[], own: PtMm[]) {
  const arms = [
    [handles[0], handles[1]],
    [handles[2], handles[3]],
  ].map(([a, b]) => {
    const length = dist(a, b);
    const stations = own
      .flatMap((p) => {
        const hit = segNearest(p, a, b);
        const station = hit.u * length;
        return hit.d <= 0.3 && station > 0.3 && station < length - 0.3 ? [station] : [];
      })
      .sort((x, y) => x - y);
    const gaps: number[] = [];
    let last = 0;
    for (const station of stations) {
      if (station - last <= 0.3) continue;
      gaps.push(station - last);
      last = station;
    }
    gaps.push(length - last);
    return { length, gaps };
  });
  return arms.some((arm, i) => {
    const opposite = arms[1 - i].gaps;
    return arm.gaps.length === 1 && opposite.length >= 3 && arm.length >= 2 * Math.max(...opposite);
  });
}

/** Require a length of coincident source axis: touching a crossing at one point is insufficient. */
export function skipsPrintedAxis(
  removed: PtMm[],
  patch: PtMm[],
  lines: PtMm[][],
  budget: WorkBudget,
) {
  const bound = (coord: 'x' | 'y', sign: number) =>
    removed.reduce((m, p) => Math.max(m, sign * p[coord]), -Infinity) + 0.001;
  const left = -bound('x', -1),
    right = bound('x', 1),
    bottom = -bound('y', -1),
    top = bound('y', 1);
  function near(p: PtMm, line: PtMm[], tolerance: number) {
    budget.spend(line.length, 'corner source comparison');
    return line.some((b, i) => i > 0 && segNearest(p, line[i - 1], b).d <= tolerance);
  }
  for (const line of lines) {
    budget.spend(line.length, 'corner source segments');
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i];
      if (a.x < left || a.x > right || a.y < bottom || a.y > top || dist(a, b) < PATIMPORT.snapMm)
        continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const samples = [a, mid, b];
      if (
        samples.every((p) => near(p, removed, 0.001)) &&
        samples.some((p) => !near(p, patch, PATIMPORT.snapMm))
      )
        return true;
    }
  }
  return false;
}

/** Replace just the arc containing the pin. The four handles must be actual marks of this size. */
export function cornerPatch(ring: PtMm[], selection: CornerSelection, own: PtMm[]) {
  const { issue, pin, handles } = selection;
  if (
    ring.length < 3 ||
    handles.length !== 4 ||
    ![pin, ...handles].every((p) => own.some((q) => dist(p, q) < 1e-6))
  )
    return { error: 'Choose four printed points of this size.' };
  const [a, b, d, e] = handles,
    u = unit(sub(b, a)),
    v = unit(sub(d, e)),
    den = cross(u, v);
  if (dist(a, b) < 2 || dist(d, e) < 2 || Math.abs(den) < Math.sin(Math.PI / 9))
    return { error: 'Choose two distinct points along each side of the corner.' };
  const t = cross(sub(e, a), v) / den,
    w = cross(sub(e, a), u) / den;
  const vertex = { x: a.x + t * u.x, y: a.y + t * u.y };
  if (t < dist(a, b) - 0.3 || w < dist(e, d) - 0.3 || dist(vertex, issue) > 8)
    return { error: 'The two sides do not meet at the marked corner.' };
  let lo = nearestOnRing(ring, a),
    hi = nearestOnRing(ring, e);
  if (Math.max(lo.d, hi.d) > 0.3)
    return { error: 'Place points 1 and 4 on the sound outline beyond the jumps.' };
  const n = ring.length,
    wrap = (x: number) => (x + n) % n,
    offset = (h: typeof lo) => h.index + h.u;
  const way = [a, b, vertex, d, e],
    target = offset(nearestOnRing(ring, issue));
  if (wrap(target - offset(lo)) > wrap(offset(hi) - offset(lo))) {
    [lo, hi] = [hi, lo];
    way.reverse();
  }
  const span = wrap(offset(hi) - offset(lo));
  if (!span || span > n / 2 || wrap(offset(nearestOnRing(ring, pin)) - offset(lo)) > span)
    return { error: 'Place points 1 and 4 on opposite sides of the marked area.' };
  const clean = (points: PtMm[]) => points.filter((p, i) => !i || dist(p, points[i - 1]) > 1e-6);
  const patch = clean([lo.q, ...way, hi.q]),
    rest: PtMm[] = [];
  for (let i = (hi.index + 1) % n; i !== (lo.index + 1) % n; i = (i + 1) % n) rest.push(ring[i]);
  const unchanged = [hi.q, ...rest, lo.q];
  for (let i = 1; i < patch.length; i++)
    for (let j = 1; j < unchanged.length; j++) {
      const h = segIntersect(patch[i - 1], patch[i], unchanged[j - 1], unchanged[j]);
      if (h && dist(h.p, lo.q) > 1e-6 && dist(h.p, hi.q) > 1e-6)
        return { error: 'The replacement crosses the outline.' };
    }
  const removed = [lo.q];
  if (lo.index !== hi.index)
    for (let i = (lo.index + 1) % n; i !== (hi.index + 1) % n; i = (i + 1) % n)
      removed.push(ring[i]);
  removed.push(hi.q);
  return { points: clean([...patch, ...rest]), patch, vertex, removed };
}

const printedPaths = new WeakMap<GuardPage[], ReturnType<typeof contourSources>['paths']>();
function pathsForReview(pages: GuardPage[]) {
  let paths = printedPaths.get(pages);
  if (!paths) {
    paths = contourSources(pages).paths;
    printedPaths.set(pages, paths);
  }
  return paths;
}
export function previewCorner(
  c: PieceCandidate,
  sheet: Sheet,
  set: ChainSet,
  run: SizeRun,
  selection: CornerSelection,
  pages: GuardPage[] = [],
): CornerPreview & { points?: PtMm[] } {
  const base =
      selection.baseKind === 'fill'
        ? c.outcome === 'closed' && c.guard?.status === 'held'
          ? { points: c.outer, guard: c.guard }
          : undefined
        : c.cornerBase,
    size = run.sizes.find((s) => s.rank === c.rank);
  const empty = { own: [], handles: [], error: 'This outline is no longer available.' };
  if (!base || !size || !base.guard.issues.some((f) => dist(f.at, selection.issue) < 1e-6))
    return empty;
  const labels = new Map(run.sizes.map((s) => [s.classId, s.label]));
  const ink = new Map<string, PtMm[][]>();
  for (const layer of set.printedInk ?? []) {
    const label = labels.get(layer.classId);
    if (label) ink.set(label, layer.lines);
  }
  const own = (ink.get(size.label) ?? []).flat().filter((p) => dist(p, selection.issue) < 39);
  const ring = signedArea(base.points) < 0 ? base.points.slice().reverse() : base.points;
  if (selection.printed) {
    const layer = set.printedInk?.find((l) => l.classId === size.classId);
    if (!layer) return empty;
    const label = layer.sourceLabel ?? size.label;
    const paths = pathsForReview(pages)
      .filter((p) => p.sizes.length === 1 && p.sizes[0] === label)
      .map((p) => p.points);
    const judge = prepareGuard(sheet, set, run, ink);
    const choices: { points: PtMm[]; patch: PtMm[] }[] = [];
    try {
      for (const result of printedSpans(ring, selection.issue, paths, layer.lines)) {
        if (
          selection.expectedPatch &&
          (selection.expectedPatch.length !== result.patch.length ||
            result.patch.some((p, i) => dist(p, selection.expectedPatch![i]) > 1e-6))
        )
          continue;
        if (
          sheet.holes?.length &&
          holeHit(
            { outcome: 'closed', outer: result.points, walls: c.walls },
            holeCuts(set, sheet.holes),
          )
        )
          continue;
        if (
          choices.some((other) => sameReviewOutline(result.points, other.points)) ||
          judge(result.points, size.label).status !== 'ready'
        )
          continue;
        choices.push(result);
        if (selection.expectedPatch || choices.length === 3) break;
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
      return { own, handles: [], error: 'Too many segments to verify this printed stroke.' };
    }
    const picked = choices[selection.expectedPatch ? 0 : selection.strokeIndex ?? 0];
    if (picked) return { own, handles: [], ...picked, remaining: 0, strokeCount: choices.length };
    return {
      own,
      handles: [],
      error: 'No continuous printed stroke of this size resolves the marked area.',
    };
  }
  const suggested = selection.handles.length
    ? selection.handles
    : suggest(ring, selection.issue, own);
  const handles =
    suggested.length === 4
      ? suggested
      : [selection.pin, selection.pin, selection.pin, selection.pin];
  const result = cornerPatch(ring, { ...selection, handles }, own);
  if (!result.points) return { own, handles, error: result.error };
  const sourceLabel =
    set.printedInk?.find((l) => l.classId === size.classId)?.sourceLabel ?? size.label;
  const budget = new WorkBudget();
  try {
    if (
      pages.some(
        (page) =>
          (!size.file || page.pose.file === size.file) &&
          skipsPrintedAxis(
            result.removed,
            result.patch,
            visibleSizeAxes(page, sourceLabel, budget),
            budget,
          ),
      )
    )
      return {
        own,
        handles,
        error: 'The corner skips a printed stroke followed by the original outline.',
      };
  } catch (error) {
    if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
    return { own, handles, error: 'Too many segments to verify this corner.' };
  }
  if (missingRepeatedMarks(handles, own)) {
    const dots = pages.flatMap(({ pose, glyphs }) =>
      (glyphs ?? []).flatMap((g) => {
        if (g.size !== sourceLabel || g.marks.length !== 1) return [];
        const p = apply(pose.toSheet, g.marks[0].x, g.marks[0].y);
        return dist(p, selection.issue) < 39 ? [p] : [];
      }),
    );
    if (
      handles.every((p) => dots.some((q) => dist(p, q) < 1e-6)) &&
      missingRepeatedMarks(handles, dots)
    )
      return {
        own,
        handles,
        error:
          'One side skips the repeated marks of this size. Choose points on the same printed row.',
      };
  }
  if (
    sheet.holes?.length &&
    holeHit({ outcome: 'closed', outer: result.points, walls: c.walls }, holeCuts(set, sheet.holes))
  )
    return { own, handles, error: 'The new outline crosses a missing sheet.' };
  const verdict = prepareGuard(sheet, set, run, ink)(result.points, size.label);
  return {
    own,
    handles,
    points: result.points,
    patch: result.patch,
    vertex: result.vertex,
    remaining: verdict.issues.length,
    error: verdict.status === 'ready' ? undefined : 'The whole outline still needs review.',
  };
}

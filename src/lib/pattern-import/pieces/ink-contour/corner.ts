import { deformCornerPath, type ElasticGesture } from './elastic-path';
export { deformCornerPath, type ElasticGesture } from './elastic-path';
import { fingerprint } from '../../fabrics/draft';
import { simpleOuterRing } from '../shared-outline';
import { apply } from '../../adapters/raster/affine';
import { ownPerimeter } from './own-perimeter';
import { orderedDotSpans } from './ordered-dot-spans';
import { printedSpans, sameReviewOutline } from './source-span';
import { regionSpans, splicePrintedSpans } from './printed-spans';
import { visibleSizeAxes, contourSources, type GuardPage } from '../guard/pdf-ink';
import { WorkBudget } from '../../adapters/budget';
import { PATIMPORT } from '../../types';
import type {
  ChainSet,
  PieceCandidate,
  PieceEdit,
  PieceFamily,
  PtMm,
  Sheet,
  SizeRun,
} from '../../types';
import { holeHit, holeCuts } from '../holes';
import { signedArea, segIntersect, segNearest } from '../geom';
import { cross, dist, median, sub, unit } from '../grade/vec';
import { prepareGuard, type GuardVerdict } from '../guard';
import { describeFault, type Fault } from '../guard/geometry';
import { routePatch, spliceRoute } from './route';
import { tracePdf, type PdfPick } from './pdf-trace';

export type CornerBase = { points: PtMm[]; guard: GuardVerdict };
export type CornerSelection = {
  issue: PtMm;
  pin: PtMm;
  handles: PtMm[];
  /**
   * 'fill' = the held fill outline; 'place' (5a) = the outline as it is written (the operator's
   * own, else the closed fill), edited at any point of it the operator opened — a gate place on
   * the check step, a doubtful spot on the pieces step. `issue` is then that point, not a fault.
   */
  baseKind?: 'fill' | 'place';
  printed?: boolean;
  strokeIndex?: number;
  /** Undeformed proposal selected by the operator. */
  expectedPatch?: PtMm[];
  gestures?: ElasticGesture[];
  expectedResultPatch?: PtMm[];
  expectedBaseKey?: string;
  acceptLocal?: boolean;
  /** Keep a hand-drawn correction in the working outline while its guard still holds it. */
  keepForReview?: boolean;
  /** A hand-drawn cut explicitly confirmed by the operator at this place. */
  confirmTrace?: boolean;
  /** Replay this decision on the reviewed fill, including program mends. */
  onReviewedBase?: boolean;
  /**
   * Stage 4 «route through points»: the stretch between two printed marks of the size's own pen,
   * on the outline either side of the marked fault, follows the size's marks (`./route`). Until
   * both are chosen the preview only returns the marks to choose from.
   */
  route?: { from?: PtMm; to?: PtMm };
  /** Original PDF strokes explicitly assigned to this place and size by the operator. */
  pdfTrace?: PdfPick[];
};
export type OperatorSection = CornerBase & {
  patch: PtMm[];
  baseKind?: 'fill';
  confirmedTraces?: PtMm[][];
};
export type CornerPreview = {
  baseKey?: string;
  localOnly?: boolean;
  reviewWarning?: string;
  strokeSegments?: [PtMm, PtMm][];
  error?: string;
  own: PtMm[];
  handles: PtMm[];
  patch?: PtMm[];
  vertex?: PtMm;
  remaining?: number;
  strokeCount?: number;
  /** Why a checked section is not kept: the faults that stop it, each with why it counts. */
  left?: LeftFault[];
  /** A route through points: its length and its longest gap between printed marks, mm. */
  route?: { mm: number; gapMm: number };
};

/** A fault that keeps a checked section out: it lies in the new section, it was not on the
 *  outline before, or it is the very fault the section was drawn for. */
export type LeftFault = Fault & { why: 'in the new section' | 'new' | 'the marked one' };

/** A checked section that is not kept says why: the faults that stop it (in the new section,
 *  new on the outline, or the marked fault still there), the first named with its size and place. */
export function refusal(
  verdict: GuardVerdict,
  prior: Fault[],
  patch: PtMm[],
  issue: PtMm,
): { remaining: number; left: LeftFault[]; error: string } {
  const snap = PATIMPORT.snapMm;
  const inPatch = (at: PtMm) =>
    patch.slice(1).some((q, i) => segNearest(at, patch[i], q).d <= snap);
  const left = verdict.issues.flatMap((f): LeftFault[] => {
    if (inPatch(f.at)) return [{ ...f, why: 'in the new section' }];
    const before = prior.filter((g) => g.kind === f.kind && dist(g.at, f.at) <= snap);
    if (!before.length) return [{ ...f, why: 'new' }];
    return before.every((g) => dist(g.at, issue) <= 1e-6) ? [{ ...f, why: 'the marked one' }] : [];
  });
  const remaining = verdict.issues.length;
  const named = left[0];
  const head = 'The whole outline still needs review';
  const error = named
    ? `${head}: ${describeFault(named)}, ${named.why}${left.length > 1 ? `; ${left.length - 1} more` : ''}.`
    : verdict.status === 'not-judged'
      ? `${head}: the outline could not be judged.`
      : `${head}: ${remaining} of ${prior.length} warnings remain.`;
  return { remaining, left, error };
}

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

/** Join visible singleton marks only on two regularly sampled arms sharing the same printed tip. */
function dottedCornerRows(handles: PtMm[], vertex: PtMm, dots: PtMm[], snap: number) {
  function row(start: PtMm, inner: PtMm) {
    const length = dist(start, vertex);
    const marks = dots
      .map((p) => ({ p, hit: segNearest(p, start, vertex) }))
      .filter((m) => m.hit.d <= snap)
      .sort((a, b) => a.hit.u - b.hit.u)
      .filter((m, i, all) => !i || dist(m.p, all[i - 1].p) > 1e-6);
    if (
      marks.length < 5 ||
      dist(marks[0].p, start) > snap ||
      !marks.some((m) => dist(m.p, inner) <= snap) ||
      dist(marks.at(-1)!.p, vertex) > snap
    )
      return;
    const gaps = marks.slice(1).map((m, i) => (m.hit.u - marks[i].hit.u) * length);
    const pitch = median(gaps);
    // A competing station or a missing repeat breaks the row.
    if (gaps.some((g) => g < pitch * 0.5 || g > pitch * 1.5 || Math.abs(g - pitch) > 2 * snap))
      return;
    return marks.map((m) => m.p);
  }
  const first = row(handles[0], handles[1]),
    second = row(handles[3], handles[2]);
  return first && second && dist(first.at(-1)!, second.at(-1)!) < 1e-6 ? [first, second] : [];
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

/** The size's printed lines by size label (the guard's and the review's ink). */
function inkByLabel(set: ChainSet, run: SizeRun): Map<string, PtMm[][]> {
  const labels = new Map(run.sizes.map((s) => [s.classId, s.label]));
  const ink = new Map<string, PtMm[][]>();
  for (const layer of set.printedInk ?? []) {
    const label = labels.get(layer.classId);
    if (label) ink.set(label, layer.lines);
  }
  return ink;
}

/**
 * 5a: the outline a place is edited on — what the size writes: the operator's outline, else the
 * closed fill. None for a size derived from its neighbours or with no closed outline.
 */
export function placeOutline(c: PieceCandidate): PtMm[] | undefined {
  if (c.adjacentGrade || c.operatorAbsent) return undefined;
  if (c.operatorCorner?.length) return c.operatorCorner;
  return c.outcome === 'closed' && c.outer.length > 2 ? c.outer : undefined;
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
): CornerPreview & { points?: PtMm[]; verdict?: GuardVerdict } {
  const atPlace = selection.baseKind === 'place';
  const size = run.sizes.find((s) => s.rank === c.rank);
  // a place: the written outline, its faults measured afresh by the same guard (an operator's
  // outline carries no verdict of its own)
  const written = atPlace ? placeOutline(c) : undefined;
  const base: CornerBase | undefined = atPlace
    ? written && size
      ? {
          points: written,
          guard: prepareGuard(sheet, set, run, inkByLabel(set, run))(written, size.label),
        }
      : undefined
    : c.operatorSection ??
      (selection.baseKind === 'fill'
        ? c.outcome === 'closed' && c.guard?.status === 'held'
          ? { points: c.outer, guard: c.guard }
          : undefined
        : c.cornerBase);
  const empty = { own: [], handles: [], error: 'This outline is no longer available.' };
  if (
    !base ||
    !size ||
    (!atPlace && !base.guard.issues.some((f) => dist(f.at, selection.issue) < 1e-6))
  )
    return empty;
  const layer = set.printedInk?.find((l) => l.classId === size.classId);
  const label = size.label,
    sourceLabel = layer?.sourceLabel ?? label;
  const sourcePages =
    size.file && pages.some((page) => page.pose.file !== size.file)
      ? pages.filter((page) => page.pose.file === size.file)
      : pages;
  const priorIssues = base.guard.issues;
  const ink = inkByLabel(set, run);
  const own = (ink.get(size.label) ?? []).flat().filter((p) => dist(p, selection.issue) < 39);
  const ring = signedArea(base.points) < 0 ? base.points.slice().reverse() : base.points;
  const baseKey = fingerprint(JSON.stringify([ring, base.guard]));
  const stale = {
    own,
    handles: selection.handles,
    baseKey,
    error: 'The reviewed outline has changed. Review the current stroke again.',
  };
  if (
    (selection.expectedBaseKey && selection.expectedBaseKey !== baseKey) ||
    (selection.gestures?.length && !selection.expectedPatch)
  )
    return stale;
  const samePatch = (a: PtMm[], b: PtMm[]) =>
    a.length === b.length &&
    a.every(
      (p, i) => Number.isFinite(b[i]?.x) && Number.isFinite(b[i]?.y) && dist(p, b[i]) <= 1e-6,
    );
  const judge = prepareGuard(sheet, set, run, ink);
  const cuts = sheet.holes?.length ? holeCuts(set, sheet.holes) : undefined;
  function checked(
    result: { patch: PtMm[]; points: PtMm[] },
    handles: PtMm[],
    vertex?: PtMm,
    sourceRow?: PtMm[],
  ): CornerPreview & { points?: PtMm[]; verdict?: GuardVerdict } {
    if (selection.expectedPatch && !samePatch(result.patch, selection.expectedPatch)) return stale;
    const patch = selection.gestures?.length
      ? deformCornerPath(result.patch, selection.gestures)
      : result.patch;
    if (!patch) return { ...stale, error: 'The drag no longer starts on the selected stroke.' };
    if (selection.expectedResultPatch && !samePatch(patch, selection.expectedResultPatch))
      return stale;
    const points =
      patch === result.patch
        ? result.points
        : [...patch, ...result.points.slice(result.patch.length)];
    const view = {
      own,
      handles,
      baseKey,
      patch,
      vertex: selection.gestures?.length ? undefined : vertex,
    };
    if (selection.gestures?.some((g) => dist(g.to, selection.issue) > 40))
      return { ...view, error: 'The moved section leaves the area of the reviewed strokes.' };
    if (selection.gestures?.length) {
      // The advisory guard samples the whole piece. A dragged section needs
      // continuous coverage of its own by visible, uniquely attributed ink.
      if (new Set(sourcePages.map((page) => page.pose.file)).size > 1)
        return { ...view, error: 'The source file of this stroke is ambiguous.' };
      const at = selection.issue;
      const box = { minX: at.x - 40, minY: at.y - 40, maxX: at.x + 40, maxY: at.y + 40 };
      const budget = new WorkBudget();
      try {
        const glyphs = sourcePages.flatMap((page) =>
          (page.glyphs ?? [])
            .filter((g) => g.size === sourceLabel)
            .map((g) => g.marks.map((m) => apply(page.pose.toSheet, m.x, m.y))),
        );
        const strokes = [
          ...sourcePages.flatMap((page) => visibleSizeAxes(page, sourceLabel, budget)),
          ...glyphs,
        ];
        const gaps =
          sourcePages[0]?.printedDashes
            ?.find((k) => k.size === sourceLabel)
            ?.dash.filter((_, i) => i % 2 === 1) ?? [];
        const dots = glyphs
          .filter((line) => line.length === 1)
          .map((line) => line[0])
          .filter((p) => dist(p, at) < 40);
        const dotted =
          vertex && handles.length === 4
            ? dottedCornerRows(handles, vertex, dots, PATIMPORT.snapMm)
            : [];
        if (sourceRow) dotted.push(sourceRow);
        if (!ownPerimeter(strokes, box, PATIMPORT.snapMm, gaps, dotted)(patch, false))
          return { ...view, error: 'The moved section leaves the printed stroke of this size.' };
      } catch (error) {
        if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
        return { ...view, error: 'Too many segments to verify the moved section.' };
      }
    }
    if (selection.gestures?.length && (!simpleOuterRing(points) || signedArea(points) <= 0))
      return { ...view, error: 'The replacement crosses or folds back on the outline.' };
    if (cuts && holeHit({ outcome: 'closed', outer: points, walls: c.walls }, cuts))
      return { ...view, error: 'The new outline crosses a missing sheet.' };
    const verdict = judge(points, label);
    if (
      !atPlace &&
      selection.confirmTrace &&
      selection.pdfTrace?.every((p) => p.free) &&
      selection.pdfTrace.length >= 2 &&
      verdict.status === 'held'
    ) {
      // Only local geometric observations on a confirmed stroke are answered. A different
      // size, an unassigned stroke, or a distant corner still needs its own decision.
      const strokes = [...(c.operatorSection?.confirmedTraces ?? []), patch];
      const unresolved = verdict.issues.filter((f) => {
        if (f.kind === 'jump' || f.kind === 'own') return true;
        const foot = nearestOnRing(points, f.at).q;
        return !strokes.some((s) =>
          s.slice(1).some((b, i) => segNearest(foot, s[i], b).d <= PATIMPORT.snapMm),
        );
      });
      if (unresolved.length < verdict.issues.length)
        return {
          ...view,
          points,
          verdict: { ...verdict, issues: unresolved },
          remaining: unresolved.length,
          localOnly: unresolved.length > 0,
        };
    }
    const remaining = verdict.issues.length;
    if (verdict.status === 'ready') return { ...view, points, verdict, remaining };
    const containsFault = (at: PtMm) =>
      patch.slice(1).some((q, i) => segNearest(at, patch[i], q).d <= PATIMPORT.snapMm);
    // a place has no marked fault to remove: the outline is kept when the section adds none —
    // every fault left was on the written outline before, none lies in the new section
    if (
      atPlace &&
      verdict.issues.every(
        (f) =>
          !containsFault(f.at) &&
          priorIssues.some((g) => g.kind === f.kind && dist(g.at, f.at) <= PATIMPORT.snapMm),
      )
    )
      return { ...view, points, verdict, remaining };
    // Keep a section only if the marked fault disappeared and every remaining
    // fault was already present elsewhere on this very outline.
    if (
      verdict.status === 'held' &&
      remaining > 0 &&
      remaining < priorIssues.length &&
      verdict.issues.every(
        (f) =>
          !containsFault(f.at) &&
          priorIssues.some(
            (g) =>
              g.kind === f.kind &&
              dist(g.at, selection.issue) > 1e-6 &&
              dist(g.at, f.at) <= PATIMPORT.snapMm,
          ),
      )
    )
      return { ...view, points, verdict, remaining, localOnly: true };
    const reason = refusal(verdict, priorIssues, patch, selection.issue);
    if (
      !atPlace &&
      verdict.status === 'held' &&
      selection.keepForReview &&
      selection.pdfTrace?.length &&
      selection.pdfTrace.every((pick) => pick.free)
    ) {
      return { ...view, points, verdict, remaining, localOnly: true, reviewWarning: reason.error };
    }
    return { ...view, ...reason };
  }
  if (selection.pdfTrace) {
    const trace = tracePdf(sheet, size.file, selection.pdfTrace);
    const view = { own: [], handles: trace.handles, baseKey };
    if (
      (!atPlace && !selection.pdfTrace.every((p) => p.free)) ||
      trace.error ||
      trace.handles.length < 2
    )
      return {
        ...view,
        error: trace.error ?? 'Add points on either side of the marked place.',
      };
    if (
      selection.confirmTrace &&
      [trace.path[0], trace.path.at(-1)!].some((p) => nearestOnRing(ring, p).d > PATIMPORT.snapMm)
    )
      return { ...view, error: 'Anchor both ends on the cut of this piece and size.' };
    const routed = spliceRoute(ring, selection.issue, trace.path);
    if ('error' in routed) return { ...view, error: routed.error };
    if (!simpleOuterRing(routed.points) || signedArea(routed.points) <= 0)
      return { ...view, error: 'The traced section crosses or folds back on the outline.' };
    return checked(routed, trace.handles);
  }
  if (selection.route) {
    // the marks of the size's own pen around the outline: the ones the two clicks choose from
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const p of ring) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    const reach = PATIMPORT.snapMm;
    const near = (p: PtMm) =>
      p.x >= x0 - reach && p.x <= x1 + reach && p.y >= y0 - reach && p.y <= y1 + reach;
    const lines = (ink.get(size.label) ?? []).filter((l) => l.some(near));
    const marks = lines.flat().filter(near);
    const { from, to } = selection.route;
    const picked = [from, to].filter((p): p is PtMm => !!p);
    if (!from || !to)
      return {
        own: marks,
        strokeSegments: lines.flatMap((line) =>
          line
            .slice(1)
            .flatMap((b, i) =>
              segNearest(selection.issue, line[i], b).d < 39 ? [[line[i], b] as [PtMm, PtMm]] : [],
            ),
        ),
        handles: picked,
        baseKey,
        error: from
          ? 'Click the printed mark where the route ends.'
          : 'Click the printed mark where the route starts.',
      };
    // the marks between the two points: within half their distance of the box they span
    const half = dist(from, to) / 2;
    const span = (p: PtMm) =>
      p.x >= Math.min(from.x, to.x) - half &&
      p.x <= Math.max(from.x, to.x) + half &&
      p.y >= Math.min(from.y, to.y) - half &&
      p.y <= Math.max(from.y, to.y) + half;
    const routed = routePatch(
      ring,
      selection.issue,
      from,
      to,
      lines.filter((l) => l.some(span)),
    );
    if ('error' in routed) return { own: marks, handles: picked, baseKey, error: routed.error };
    const reviewed = checked(routed, picked);
    return { ...reviewed, own: marks, route: { mm: routed.mm, gapMm: routed.gapMm } };
  }
  if (selection.printed) {
    if (!layer) return empty;
    const paths = pathsForReview(sourcePages)
      .filter((p) => p.sizes.length === 1 && p.sizes[0] === sourceLabel)
      .map((p) => p.points);
    const choices: ReturnType<typeof checked>[] = [];
    try {
      const atIssue = priorIssues.filter((f) => dist(f.at, selection.issue) < 1e-6);
      const retraced = atIssue.some((f) => f.kind === 'spur' || f.kind === 'jog');
      const dots = retraced ? orderedDotSpans(sourcePages, sourceLabel, selection.issue) : [];
      const inkLines = layer.lines;
      function* spans() {
        for (const result of printedSpans(ring, selection.issue, paths, inkLines))
          yield { result, sourceRow: undefined };
        for (const sourceRow of dots)
          for (const result of printedSpans(ring, selection.issue, [sourceRow], [sourceRow]))
            yield { result, sourceRow };
        // The size pen can span several PDF operations, including the solid turn between dashes.
        if (
          !atIssue.some(
            (f) =>
              f.kind === 'corner_miss' || f.kind === 'corner_over' || f.kind === 'corner_blind',
          ) ||
          new Set(sourcePages.map((p) => p.pose.file)).size !== 1
        )
          return;
        const { issue } = selection;
        const snap = PATIMPORT.snapMm;
        const box = {
          minX: issue.x - snap,
          maxX: issue.x + snap,
          minY: issue.y - snap,
          maxY: issue.y + snap,
        };
        const nearby = regionSpans(sourcePages, box, sourceLabel).filter((span) =>
          span.points.some((p, i) => i > 0 && segNearest(issue, span.points[i - 1], p).d <= snap),
        );
        const fixed = splicePrintedSpans(ring, nearby, snap);
        if (fixed.spans.length === 1 && simpleOuterRing(fixed.points)) {
          const patch = fixed.spans[0].points.filter(
            (p, i, line) => !i || dist(p, line[i - 1]) > 1e-8,
          );
          if (samePatch(patch, fixed.points.slice(0, patch.length)))
            yield { result: { points: fixed.points, patch }, sourceRow: patch };
        }
      }
      for (const { result, sourceRow } of spans()) {
        if (selection.expectedPatch && !samePatch(result.patch, selection.expectedPatch)) continue;
        const reviewed = checked(result, [], undefined, sourceRow);
        if (selection.expectedPatch && reviewed.error) return reviewed;
        const { points } = reviewed;
        if (
          !points ||
          choices.some((other) =>
            sourceRow
              ? other.patch && samePatch(result.patch, other.patch)
              : other.points && sameReviewOutline(points, other.points),
          )
        )
          continue;
        choices.push(reviewed);
        if (selection.expectedPatch || choices.length === 3) break;
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'InputTooLarge')) throw error;
      return { own, handles: [], error: 'Too many segments to verify this printed stroke.' };
    }
    const picked = choices[selection.expectedPatch ? 0 : selection.strokeIndex ?? 0];
    if (picked) return { ...picked, strokeCount: choices.length };
    if (selection.expectedPatch) return stale;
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
  const reviewed = checked(result, handles, result.vertex);
  if (!reviewed.patch || (selection.gestures?.length && reviewed.error)) return reviewed;
  const budget = new WorkBudget();
  try {
    if (
      pages.some(
        (page) =>
          (!size.file || page.pose.file === size.file) &&
          skipsPrintedAxis(
            result.removed,
            reviewed.patch!,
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
  return reviewed;
}

/** Rebuild operator choices in order from their original base. The last valid
 * section stays reviewable if a later edit has gone stale. */
export function replayCornerChoices(
  c: PieceCandidate,
  sheet: Sheet,
  set: ChainSet,
  run: SizeRun,
  pages: GuardPage[],
  edits: PieceEdit[],
): PieceCandidate {
  const next: PieceCandidate = { ...c };
  for (const edit of edits) {
    if (edit.kind !== 'corner' || edit.seed !== c.seed || edit.rank !== c.rank) continue;
    // a place edit (5a) is laid on the decided outline, after the acceptances (`applyPlaceEdits`)
    if (edit.baseKind === 'place') continue;
    if (
      (edit.printed && !edit.expectedPatch?.length) ||
      ((edit.pdfTrace || edit.gestures?.length || edit.acceptLocal) &&
        (!edit.expectedPatch?.length || !edit.expectedResultPatch?.length || !edit.expectedBaseKey))
    )
      break;
    const preview = previewCorner(next, sheet, set, run, edit, pages);
    if (
      preview.error ||
      !preview.points ||
      !preview.patch ||
      !preview.verdict ||
      Boolean(edit.acceptLocal) !== Boolean(preview.localOnly)
    )
      break;
    next.operatorPatches = [...(next.operatorPatches ?? []), preview.patch];
    if (preview.localOnly) {
      next.operatorSection = {
        points: preview.points,
        guard: preview.verdict,
        patch: preview.patch,
        ...(edit.confirmTrace || next.operatorSection?.confirmedTraces
          ? {
              confirmedTraces: [
                ...(next.operatorSection?.confirmedTraces ?? []),
                ...(edit.confirmTrace ? [preview.patch] : []),
              ],
            }
          : {}),
        ...(edit.baseKind === 'fill' ? { baseKind: 'fill' as const } : {}),
      };
    } else {
      next.operatorCorner = preview.points;
      next.ringOrigin = 'ring';
      delete next.operatorSection;
      break;
    }
  }
  return next;
}

type CornerEdit = Extract<PieceEdit, { kind: 'corner' }>;

/** A place edit after one the worker refused on the same size. */
export const EARLIER_REFUSED = 'Not applied: an earlier edit on this size was refused.';

/**
 * 5a: the operator's edits made at a place (`baseKind: 'place'`), laid in order on the outline as
 * decided — after the corner choices and the acceptances, so a place on an accepted outline edits
 * that outline. Each passes the same preview and guard as when it was made; the first that no
 * longer does stops the size's list (the outline stays as the edits before it left it). An edit
 * that applies makes the outline the operator's (`operatorCorner`), its acceptance no longer the
 * last word on it.
 */
export function applyPlaceEdits(
  families: PieceFamily[],
  sheet: Sheet,
  set: ChainSet,
  run: SizeRun,
  pages: GuardPage[],
  edits: readonly PieceEdit[],
): PieceFamily[] {
  const place = edits.flatMap<{ e: CornerEdit; at: number }>((e, at) =>
    e.kind === 'corner' && e.baseKind === 'place' ? [{ e, at }] : [],
  );
  if (!place.length) return families;
  return families.map((f) => {
    let changed = false;
    const candidates = f.candidates.map((c) => {
      let next = c;
      const refused: { edit: number; error: string }[] = [];
      for (const { e: edit, at } of place) {
        if (edit.seed !== c.seed || edit.rank !== c.rank) continue;
        // the first edit that no longer lies stops the size's list (order and meaning unchanged);
        // every edit from it on is said, the first with the worker's reason (b9, 7 Dec: Leah 00)
        if (refused.length) {
          refused.push({ edit: at, error: EARLIER_REFUSED });
          continue;
        }
        if (
          (edit.printed && !edit.expectedPatch?.length) ||
          (edit.pdfTrace &&
            (!edit.expectedPatch?.length ||
              !edit.expectedResultPatch?.length ||
              !edit.expectedBaseKey)) ||
          (edit.gestures?.length &&
            (!edit.expectedPatch?.length || !edit.expectedResultPatch?.length))
        ) {
          refused.push({ edit: at, error: 'The edit was saved without its proposal.' });
          continue;
        }
        const preview = previewCorner(next, sheet, set, run, edit, pages);
        if (preview.error || !preview.points || !preview.patch || preview.localOnly) {
          refused.push({
            edit: at,
            error:
              preview.error ??
              (preview.localOnly
                ? 'The edit keeps only part of the outline here.'
                : 'The edit gives no outline here.'),
          });
          continue;
        }
        const { operatorAccepted: _, ...rest } = next;
        next = {
          ...rest,
          operatorCorner: preview.points,
          ringOrigin: 'ring',
          operatorPatches: [...(next.operatorPatches ?? []), preview.patch],
        };
      }
      if (refused.length) next = { ...next, placeRefused: refused };
      if (next !== c) changed = true;
      return next;
    });
    return changed ? { ...f, candidates } : f;
  });
}

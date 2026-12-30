import { pathOf, pointAt, project, type Path } from 'lib/grade-map/geom';
import { closestOnSegment } from 'lib/pattern-import/write/geom';
import type { ShirtPoint } from '../fixture';
import type { PieceGrading } from './operations';
import { sheetPoint } from './pairs';
import { gradeFrame, stackProtects, type GradeStack } from './stack';
import type { WalkAxis } from './walk-join';
import { walkCut, walkSample, type GradeWalk } from './walk-model';

// Two segments meeting at one vertex give the same station. Two different
// stations at equal distance on a returning curve are an ambiguous pick.
export function uniqueFoot(path: Path, point: ShirtPoint) {
  const hit = project(path, point);
  for (let i = 1; i < path.pts.length; i++) {
    const { d, t } = closestOnSegment(point, path.pts[i - 1], path.pts[i]);
    if (Math.abs(d - hit.d) > 1e-8) continue;
    const s = path.cum[i - 1] + t * (path.cum[i] - path.cum[i - 1]);
    if (Math.abs(s - hit.s) > 1e-5) return;
  }
  return hit.s;
}

// Use the measured notch on the physical cut. Sewing fractions are not cut
// fractions, particularly around a curved armhole with a variable allowance.
export function inspectWalkPoint(
  walk: GradeWalk,
  progress: number,
  model: PieceGrading,
  stack?: GradeStack,
  side?: WalkAxis,
  pinned?: string,
) {
  const { row, plan } = walk;
  const { size } = row;
  const { pieceId, base, locked } = model.sheet;
  if (
    !plan ||
    row.independent ||
    row.localStitching ||
    model.sheet.constant ||
    !Number.isFinite(progress) ||
    progress < 0 ||
    progress > 1 ||
    size === base ||
    locked.includes(size) ||
    model.stale.has(size) ||
    model.stale.has(base)
  )
    return;
  const ring = model.rings.get(size);
  const original = model.rings.get(base);
  const sample = walkSample(walk, progress);
  if (!sample || !ring || !original || ring.anchors.size < 2) return;
  if (stack && !gradeFrame(stack, original, ring)) return;
  const contacts = sample.contacts.filter((c) => c.pieceId === pieceId);
  const contact =
    contacts.length === 1 ? contacts[0] : contacts.find((c) => c.id === side?.toUpperCase());
  if (!contact) return;
  const axis = contact.id === 'A' ? 'a' : 'b';
  const cut = walkCut(row, axis);
  if (!cut || cut.pieceId !== pieceId) return;
  const path = pathOf(
    cut.points.map((p) => sheetPoint(row, pieceId, p)),
    false,
  );
  if (!path) return;
  const station = (point: ShirtPoint) => {
    const hit = project(path, point);
    return hit.d <= 1e-5 ? hit.s : undefined;
  };
  const stop = (index: number) => {
    if (index === 0) return 0;
    if (index === plan.sections.length) return path.total;
    const mark = plan.stops[index]?.notch?.[axis];
    if (mark?.pieceId === pieceId) return station(sheetPoint(row, pieceId, mark.point));
  };
  const start = stop(sample.index),
    end = stop(sample.index + 1);
  if (start === undefined || end === undefined || end <= start) return;
  const here =
    sample.fraction < 1e-8
      ? start
      : sample.fraction > 1 - 1e-8
        ? end
        : uniqueFoot(path, contact.at);
  if (!pinned && (here === undefined || here < start || here > end)) return;
  const stations = new Map<string, number>();
  let best: { id: string; distance: number; at: number } | undefined;
  let tied = false;
  for (const [id, point] of ring.anchors) {
    const at = station(point);
    if (at === undefined || at < start - 1e-4 || at > end + 1e-4) continue;
    stations.set(id, at);
    // A small nudge can put a different vertex closer to the same contact.
    // Keep measuring the chosen vertex as long as it is still on this section.
    if (pinned && id !== pinned) continue;
    const distance = Math.abs(at - (here ?? at));
    if (!best || distance < best.distance - 1e-6) {
      best = { id, distance, at };
      tied = false;
    } else if (Math.abs(distance - best.distance) < 1e-6) tied = true;
  }
  // Don't skip a protected point in favour of a more distant one.
  if (!best || tied || !original.anchors.has(best.id)) return;
  if (stackProtects(stack, best.id)) return 'held' as const;
  const directions = new Map<string, string>();
  const from = sample.index,
    to = from + 1;
  for (const [id, at] of stations) {
    if (id === best.id) continue;
    const toward = at < best.at ? from : to;
    const label =
      toward === 0 ? 'start' : toward === plan.sections.length ? 'end' : 'notch ' + toward;
    directions.set(id, 'Toward ' + label);
  }
  return {
    id: best.id,
    segment: stack?.kind === 'segment' ? stack : undefined,
    projection:
      // The hit stays in pattern coordinates. Only the overlay and Lens
      // use the Stack frame. Check adjacency on the measured edges at insertion.
      here !== undefined && here > start && here < end
        ? { size, at: pointAt(path, here), mm: here - start, remaining: end - here }
        : undefined,
    mm: Math.max(0, best.at - start),
    remaining: Math.max(0, end - best.at),
    from,
    directions,
    anchors: ring.anchors,
  };
}
export function walkPoint(...args: Parameters<typeof inspectWalkPoint>) {
  const found = inspectWalkPoint(...args);
  return found === 'held' ? undefined : found;
}
// A nudge can put the foot of the seam on a different, existing cut point.
// Keep the edited point selected and allow an explicit round trip instead of
// silently moving focus or inserting a duplicate.
export function contactAlternative(
  current: NonNullable<ReturnType<typeof walkPoint>>,
  focus: WalkFocus,
  walk: GradeWalk,
  progress: number,
  model: PieceGrading,
  stack?: GradeStack,
  side?: WalkAxis,
) {
  const p = current.projection;
  if (!p || current.id !== focus.id) return;
  const back =
    focus.anchors === current.anchors && Math.abs(current.mm - p.mm) < 1e-5
      ? focus.previous
      : undefined;
  if (!back && Math.abs(current.mm - p.mm) < 0.01) return;
  const point = walkPoint(walk, progress, model, stack, side, back);
  if (!point || point.id === current.id || (!back && Math.abs(point.mm - p.mm) > 1e-5)) return;
  return { point, back: !!back, distance: Math.abs(current.mm - point.mm) };
}
export type WalkFocus = Pick<
  NonNullable<ReturnType<typeof walkPoint>>,
  'id' | 'directions' | 'anchors'
> & { contact: boolean; previous?: string };

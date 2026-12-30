import type { ShirtPoint } from '../fixture';
import { footOnSegment } from 'lib/pattern-import/semantics/geom';
import { lerp } from 'lib/grade-map/geom';
import { adjacentGradeArcs, influenceWeights, orientInfluence } from './contour';
import { gradeSheetSchema, saveGradeSheet, type CurveInfluence } from './document';
import type { PieceGrading } from './operations';

export type InfluenceEntry = {
  model: PieceGrading;
  id: string;
  size: string;
  limits: CurveInfluence;
  linked?: boolean;
  keypad?: { side: ReachSide; text: string };
};
export type ReachSide = 'before' | 'after';
export function openInfluence(
  model: PieceGrading,
  id: string,
  size: string,
  reset = false,
): InfluenceEntry {
  const current = model.sheet.anchors.find((a) => a.id === id);
  if (!current) throw new Error('Choose a grade point.');
  const base = model.rings.get(model.sheet.base)!;
  return {
    model,
    id,
    size,
    limits: orientInfluence(base.outline, reset ? undefined : current.influence),
  };
}

// Parametrize the displayed path by distance on the original measured contour.
// Editing the same point twice must not stretch its own influence zone.
export type InfluenceStation = { at: ShirtPoint; weight: number; mm: number };

export function reachLocation(stations: InfluenceStation[], mm: number) {
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1],
      b = stations[i];
    if (b.mm >= mm && b.mm > a.mm)
      return lerp(a.at, b.at, Math.max(0, (mm - a.mm) / (b.mm - a.mm)));
  }
  return stations[stations.length - 1].at;
}

export function projectReach(stations: InfluenceStation[], point: ShirtPoint, current: number) {
  let distance = Infinity,
    mm = current;
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1],
      b = stations[i];
    const { d, t } = footOnSegment(point, a.at, b.at);
    const candidate = a.mm + t * (b.mm - a.mm);
    if (
      d < distance ||
      (d === distance && Math.abs(candidate - current) < Math.abs(mm - current))
    ) {
      mm = candidate;
      distance = d;
    }
  }
  return mm;
}

export function influenceGuide({ model, id, size, limits }: InfluenceEntry) {
  const ring = model.rings.get(size);
  if (!ring || model.stale.has(size)) throw new Error('Review point bindings on ' + size + '.');
  const reference = model.sheet.rows.find((r) => r.size === size)?.original ?? ring.outline;
  const arcs = adjacentGradeArcs({ ...ring, outline: reference }, id);
  const oriented = orientInfluence(reference, limits);
  const flipped = oriented.clockwise !== limits.clockwise;
  return (['before', 'after'] as const).map((side) => {
    const arc = arcs[flipped ? (side === 'before' ? 'after' : 'before') : side];
    const limit = limits[side];
    let error: string | undefined;
    let weights: ReturnType<typeof influenceWeights> = [];
    try {
      weights = influenceWeights(arc, limit, limits.profile);
    } catch (e) {
      // Keep the grips live so the user can extend an invalid pinned range.
      error = e instanceof Error ? e.message : String(e);
    }
    const stations: InfluenceStation[] = [
      { at: ring.outline[arcs.start], weight: 1, mm: 0 },
      ...arc.stations.map(({ index, mm }, i) => ({
        at: ring.outline[index],
        mm,
        weight: weights[i]?.w ?? 0,
      })),
      { at: ring.anchors.get(arc.id)!, weight: 0, mm: arc.mm },
    ];
    const mm = arc.mm * limit.fraction;
    return {
      side,
      anchor: arc.id,
      stations,
      error,
      max: arc.mm,
      handle: reachLocation(stations, mm),
      mm,
      moving: weights.filter((s) => s.w > 0).length,
    };
  });
}

export type InfluenceGuide = ReturnType<typeof influenceGuide>;

export function reachLimit(guide: InfluenceGuide, side: ReachSide, linked = false) {
  return linked ? Math.min(...guide.map((a) => a.max)) : guide[side === 'before' ? 0 : 1].max;
}

export function changeReach(
  entry: InfluenceEntry,
  guide: InfluenceGuide,
  side: ReachSide,
  distance: number,
) {
  const max = reachLimit(guide, side, entry.linked);
  if (!Number.isFinite(distance) || distance < 0 || distance > max)
    throw new Error('Distance outside the selected arc.');
  const limits = { ...entry.limits };
  for (const arc of guide) {
    if (arc.side === side || entry.linked)
      limits[arc.side] = { ...limits[arc.side], fraction: distance / arc.max };
  }
  return { ...entry, limits, keypad: undefined };
}

export function setInfluence(entry: InfluenceEntry) {
  const { model, id, limits } = entry;
  const { sheet, workspace } = model;
  // Validate the discrete constraints on every matched, editable outline.
  // A coarse size must not silently lose a tangent lock.
  for (const size of sheet.sizes) {
    if (
      size === sheet.base ||
      sheet.locked.includes(size) ||
      !model.rings.get(size)?.bindings.has(id)
    )
      continue;
    try {
      const problem = influenceGuide({ ...entry, size }).find((arc) => arc.error);
      if (problem) throw new Error(problem.error);
    } catch (e) {
      throw new Error(size + ' · ' + (e instanceof Error ? e.message : String(e)));
    }
  }
  const defaultLimits =
    limits.profile === 'smooth' &&
    !limits.before.pin &&
    !limits.after.pin &&
    limits.before.fraction === 1 &&
    limits.after.fraction === 1;
  const anchors = sheet.anchors.map((a) =>
    a.id === id ? { ...a, influence: defaultLimits ? undefined : limits } : a,
  );
  return saveGradeSheet(workspace, gradeSheetSchema.parse({ ...sheet, anchors }));
}

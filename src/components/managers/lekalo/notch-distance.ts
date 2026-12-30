import { z } from 'zod';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import type { ShirtPoint } from './fixture';
import { allowanceCutPoint } from './seam-allowance';
import { locateOnRun } from './contour-relative';
import { correspondingRuns } from './grading/hint-runs';

// Older fixed notches always measured the cut.
export const notchDistanceSchema = z.object({
  from: z.enum(['start', 'end']),
  mm: z.number().min(0).max(10000),
  stitching: z.literal(true).optional(),
});
export type NotchDistance = z.infer<typeof notchDistanceSchema>;
export const notchReferenceSchema = z.object({
  edges: z.tuple([z.string().min(1), z.string().min(1)]).refine(([a, b]) => a !== b),
  distance: notchDistanceSchema,
});
export type NotchReference = z.infer<typeof notchReferenceSchema>;

type Line = readonly ShirtPoint[];
export function notchStitchRun(ring: Line, sewing: Line, section: Line) {
  const pairs = correspondingRuns(ring, sewing)?.filter(
    ([cut]) => cut.length === section.length && cut.every((p, i) => dist(p, section[i]) <= 1e-6),
  );
  if (pairs?.length === 1) return pairs[0][1];
}

export function notchProjectsBack(ring: Line, sewing: Line, at: ShirtPoint, measured: ShirtPoint) {
  if (sewing.length < 3) return false;
  const foot = closestOnPolyline(at, sewing, true);
  const reverse = allowanceCutPoint(foot, sewing, ring);
  return !!reverse && dist(at, reverse) <= 0.05 && dist(foot.q, measured) <= 0.05;
}

// Recompute on the current two curves. A missed station has no fallback to
// the old edge fraction or to the nearest point of another seam.
export function stitchingStation(ring: Line, sewing: Line, section: Line, distance: NotchDistance) {
  const points = notchStitchRun(ring, sewing, section);
  const arc = points && pathOf(points, false);
  const cut = pathOf(section, false);
  if (!arc || !cut) return;
  const stations = cut.pts.map((pointMm) => ({ pointMm }));
  const located = locateOnRun(stations, stations, arc, distance.from === 'end', distance.mm);
  if (!located?.precise || !notchProjectsBack(ring, sewing, located.cut, located.point)) return;
  const s =
    cut.cum[located.index] + located.ratio * (cut.cum[located.index + 1] - cut.cum[located.index]);
  if (!Number.isFinite(s) || dist(pointAt(cut, s), located.cut) > 1e-6) return;
  return s;
}

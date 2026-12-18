import { PATIMPORT, type ChainSet, type PieceCandidate, type PtMm, type SizeRun } from '../types';
import { ownPrint } from '../pieces/ink-contour/auto-mend';
import { bboxOf, SegIndex, closestOnPolyline, dist, sampleAlong } from './geom';

// Locate the old span on the actual selected ring, including any intermediate vertices.
// Reject shortcuts, reversed progress and walks around the long side of the piece.
function selectedArc(old: PtMm[], ring: PtMm[]) {
  const hits = old.map((p) => closestOnPolyline(p, ring, true));
  if (hits.some((h) => h.d > PATIMPORT.snapMm)) return;
  const a = hits[0],
    b = hits[hits.length - 1];
  const arc = [a.q];
  if (a.seg !== b.seg) {
    const n = ring.length;
    const step = (b.seg - a.seg + n) % n;
    const maxLength = old
      .slice(1)
      .reduce((sum, p, i) => sum + dist(p, old[i]), 2 * PATIMPORT.snapMm);
    for (const dir of [1, -1]) {
      const route = [a.q];
      for (let j = 0; j < (dir === 1 ? step : n - step); j++)
        route.push(ring[(a.seg + (dir === 1 ? 1 : 0) + dir * j + n) % n]);
      route.push(b.q);
      if (route.slice(1).reduce((sum, p, i) => sum + dist(p, route[i]), 0) > maxLength) continue;
      if (arc.length > 1) return;
      arc.push(...route.slice(1));
    }
    if (arc.length === 1) return;
  } else arc.push(b.q);
  if (dist(a.q, b.q) <= 2 * PATIMPORT.snapMm) return;
  let previous = -1;
  for (const p of sampleAlong(arc, false, PATIMPORT.snapMm)) {
    const h = closestOnPolyline(p, old, false);
    if (h.d > PATIMPORT.snapMm || h.seg + h.t < previous) return;
    previous = h.seg + h.t;
  }
  return arc;
}

/** A draft can replace a graded fill while retaining its old gap coordinates.
 * Only rebind the gap when the selected arc follows the size's own dash pattern.
 * Only real strokes can support a landing, never an interpolated blank. */
export function gradeOnRing(c: PieceCandidate, set: ChainSet, run: SizeRun, walls: PtMm[][]) {
  const updates = new Map<PtMm[], PtMm[]>();
  const extra = new Set<PtMm[]>();
  const result = { updates, extra };
  if (
    c.systemDraft?.method !== 'shown' ||
    c.operatorCorner ||
    !walls.length ||
    !set.printedInk ||
    !c.derived?.some((d) => d.kind === 'grade-draw')
  )
    return result;
  const size = run.sizes.find((s) => s.rank === c.rank);
  if (size?.classId == null || run.sizes.filter((s) => s.classId === size.classId).length !== 1)
    return result;
  const own = set.printedInk.filter((l) => l.classId === size.classId);
  if (own.length !== 1 || own[0].sourceLabel !== size.label) return result;
  const tol = PATIMPORT.sagittaMm,
    snap = PATIMPORT.snapMm;
  const support = new SegIndex(walls.map((pts) => ({ pts, closed: false })));
  const boundary = new SegIndex([{ pts: c.outer, closed: true }]);
  let ink: SegIndex | undefined;
  for (const edge of c.derived) {
    if (edge.kind !== 'grade-draw' || edge.pts.length < 2) continue;
    const oldEnds = [edge.pts[0], edge.pts[edge.pts.length - 1]];
    const missing = oldEnds.map((p) => support.nearest(p, snap) > snap);
    if (missing[0] === missing[1]) continue;
    const arc = selectedArc(edge.pts, c.outer);
    if (!arc) continue;
    const end = missing[0] ? arc[0] : arc[arc.length - 1],
      anchor = missing[0] ? arc[arc.length - 1] : arc[0];
    if (support.nearest(anchor, snap) > snap) continue;
    const strokes = own[0].lines.filter(
      (line) =>
        line.length > 1 &&
        dist(line[0], line[line.length - 1]) > 2 * snap &&
        closestOnPolyline(end, line, false).d <= tol &&
        sampleAlong(line, false, snap).every((p) => boundary.nearest(p, tol) <= tol),
    );
    if (strokes.length !== 1) continue;
    const samples = sampleAlong(arc, false, snap);
    ink ??= new SegIndex(
      ownPrint(set, run, c.rank)
        .filter((l) => l.length > 1)
        .map((pts) => ({ pts, closed: false })),
    );
    if (samples.some((p) => ink!.nearest(p, tol) > tol)) continue;
    const box = bboxOf([...arc, ...strokes[0]]);
    const route = new SegIndex([
      { pts: arc, closed: false },
      { pts: strokes[0], closed: false },
    ]);
    if (
      set.printedInk.some(
        (l) =>
          l !== own[0] &&
          l.lines.some((line) => {
            if (!line.length) return false;
            const b = bboxOf(line);
            if (
              b.minX > box.maxX + 2 * tol ||
              b.maxX < box.minX - 2 * tol ||
              b.minY > box.maxY + 2 * tol ||
              b.maxY < box.minY - 2 * tol
            )
              return false;
            return sampleAlong(line, false, tol).some((p) => route.nearest(p, 2 * tol) <= 2 * tol);
          }),
      )
    )
      continue;
    extra.add(strokes[0]);
    updates.set(edge.pts, arc);
  }
  return result;
}

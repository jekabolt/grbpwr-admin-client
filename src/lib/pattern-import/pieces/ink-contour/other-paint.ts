import { WorkBudget } from '../../adapters/budget';
import { apply } from '../../adapters/raster/affine';
import { srcKey } from '../../clean';
import { PATIMPORT, type BoxMm, type PathSource, type PtMm } from '../../types';
import { bboxOf, COORD_IDENTITY_MM, pointInPoly, segNearest } from '../geom';
import { boxOverlap, dist, growBox } from '../grade/vec';
import type { GuardPage } from '../guard/pdf-ink';
import { LineIndex } from '../tails';
import { CUT_TOLERANCE_MM } from '../operator-cut';
import { visibleEdges } from '../source-visibility';
import { crossesMark } from './through-mark';

/** A corridor certificate. An off-axis stretch may move freely while no competing paint can
 * be closer. In a bundle, require coordinate identity with the certified side. Overestimating
 * other paint (including dash blanks) can keep a question open, never remove one. */
export function otherPaintCheck(
  pages: GuardPage[],
  sources: PathSource[],
  bounds: BoxMm,
  clearanceMm = 0,
  rings?: { shown: readonly PtMm[]; printed: readonly PtMm[] },
) {
  const claimed = new Set(sources.map(srcKey)),
    budget = new WorkBudget();
  const lines: { chain: number; pts: PtMm[]; closed: boolean }[] = [];
  const fills: { box: BoxMm; pts: PtMm[] }[] = [];
  const marks = new Map<number, { a: PtMm; b: PtMm; radius: number }>();
  const crossings = new Map<number, boolean>();
  let error = 0;
  for (const page of pages) {
    const { toSheet: t, widthMm: w, heightMm: h } = page.pose;
    const transform = (p: PtMm) => apply(t, p.x, p.y);
    const frame = bboxOf(
      [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
      ].map(transform),
    );
    if (!boxOverlap(frame, bounds)) continue;
    if (!page.polygonPaint) return;
    const sagitta = PATIMPORT.sagittaMm * Math.hypot(t.a, t.b, t.c, t.d);
    error = Math.max(error, sagitta);
    for (const path of page.polygonPaint.paths) {
      if (claimed.has(srcKey(path.src)) || !path.pts.length) continue;
      budget.spend(path.pts.length, 'competing PDF paths');
      const pts = path.pts.map(transform),
        box = growBox(bboxOf(pts), sagitta);
      const style = page.styles[path.style];
      const penRadius =
        clearanceMm && style?.strokeRgb ? (style.widthMm * Math.hypot(t.a, t.b, t.c, t.d)) / 2 : 0;
      if (!boxOverlap(growBox(box, penRadius), bounds)) continue;
      error = Math.max(error, sagitta + penRadius);
      if (!style || path.unknownPaint) return;
      // Original fill geometry can lie completely outside its own PDF clip. Compare in page
      // coordinates and include the flattening error before ruling out a painted competitor.
      const clip = style.clip ? page.polygonPaint.clips?.[style.clip]?.box : undefined;
      if (
        style.fill &&
        style.widthMm === 0 &&
        clip &&
        !boxOverlap(growBox(bboxOf(path.pts), PATIMPORT.sagittaMm), clip)
      )
        continue;
      if (
        rings &&
        pts.length === 2 &&
        !path.closed &&
        page.polygonPaint.straight.has(path.id) &&
        style.strokeRgb &&
        style.widthMm > 0 &&
        !style.fill &&
        !style.dash?.length
      ) {
        const clipInfo = style.clip ? page.polygonPaint.clips?.[style.clip] : undefined;
        if (
          (!style.clip ||
            (clipInfo?.masks?.length === 0 &&
              visibleEdges(path.pts, clipInfo.box, false) === true)) &&
          visibleEdges(path.pts, { minX: 0, minY: 0, maxX: w, maxY: h }, false) === true
        ) {
          marks.set(lines.length, {
            a: pts[0],
            b: pts[1],
            radius:
              CUT_TOLERANCE_MM + sagitta + (style.widthMm * Math.hypot(t.a, t.b, t.c, t.d)) / 2,
          });
        }
      }
      if (style.fill) fills.push({ box, pts });
      lines.push({
        chain: lines.length,
        pts: pts.length === 1 ? [pts[0], pts[0]] : pts,
        closed: path.closed || style.fill,
      });
    }
  }
  const index = new LineIndex(lines);
  // Test only marks actually met by the two routes. Never count them among the
  // size's supporting sources or remove other paint at the same crossing.
  function throughMark(id: number) {
    const mark = marks.get(id);
    if (!mark || !rings) return false;
    if (!crossings.has(id)) {
      budget.spend(rings.shown.length + rings.printed.length, 'transverse PDF mark');
      crossings.set(
        id,
        crossesMark(rings.shown, mark.a, mark.b, mark.radius) &&
          crossesMark(rings.printed, mark.a, mark.b, mark.radius),
      );
    }
    return crossings.get(id)!;
  }
  function clear(a: PtMm, b: PtMm, ownA: PtMm, ownB: PtMm): boolean {
    budget.spend(1, 'stroke changes on the printed route');
    const offset = Math.max(segNearest(a, ownA, ownB).d, segNearest(b, ownA, ownB).d);
    if (!clearanceMm && offset <= COORD_IDENTITY_MM) return true;
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const radius = dist(a, b) / 2,
      reach = radius + Math.max(clearanceMm, offset) + error;
    if (
      fills.some(
        (f) =>
          m.x >= f.box.minX &&
          m.x <= f.box.maxX &&
          m.y >= f.box.minY &&
          m.y <= f.box.maxY &&
          pointInPoly(m, f.pts),
      )
    )
      return false;
    const other = index.nearest(m, reach, marks.size ? throughMark : undefined).d;
    if (other > reach) return true;
    if (
      other + error < Math.max(clearanceMm, segNearest(m, ownA, ownB).d) ||
      radius <= COORD_IDENTITY_MM
    )
      return false;
    const ownM = { x: (ownA.x + ownB.x) / 2, y: (ownA.y + ownB.y) / 2 };
    return clear(a, m, ownA, ownM) && clear(m, b, ownM, ownB);
  }
  return clear;
}

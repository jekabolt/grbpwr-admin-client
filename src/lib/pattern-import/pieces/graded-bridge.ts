import { apply, invert } from '../adapters/raster/affine';
import { fingerprint } from '../fabrics/draft';
import { srcKey } from '../clean';
import type { PieceCandidate, PtMm } from '../types';
import { facingBridges } from './bridges';
import { bboxOf, dist, segNearest } from './geom';
import { arcLengths, growBox, projectOn } from './grade/vec';
import type { GuardPage } from './guard/pdf-ink';
import { otherPaintCheck } from './ink-contour/other-paint';
import { CUT_TOLERANCE_MM } from './operator-cut';
import type { FoundLine, StretchGap } from './stretch';

/** A short missing stretch is supported by both graded sides, the two facing printed
 * ends and a run of named glyph marks across the gap. A competing branch stays for review. */
export function gradedBridge(
  c: PieceCandidate,
  line: FoundLine,
  gap: StretchGap,
  pages: GuardPage[],
) {
  const grade = gap.grade;
  if (
    !grade ||
    !(grade.outsideGradeMm <= CUT_TOLERANCE_MM) ||
    !pages.length ||
    !c.printedMarkSources?.length ||
    gap.proposal?.foreign?.length
  )
    return;
  const refs = c.printedFragmentSources ?? [];
  const at = (p: PtMm) =>
    refs.filter(
      (r) => r.line.length >= 2 && (dist(r.line[0], p) < 1e-7 || dist(r.line.at(-1)!, p) < 1e-7),
    );
  const first = at(gap.from),
    last = at(gap.to);
  if (first.length !== 1 || last.length !== 1 || first[0] === last[0]) return;
  const anchors = [first[0], last[0]];
  if (anchors.some((r) => !c.printedMarkSources!.some((m) => srcKey(m.src) === srcKey(r.src))))
    return;
  const joins = facingBridges(
    anchors.map((r, chain) => ({ chain, pts: r.line })),
    gap.mm,
  );
  const facing = joins.some(
    (j) =>
      (dist(j.from, gap.from) < 1e-7 && dist(j.to, gap.to) < 1e-7) ||
      (dist(j.to, gap.from) < 1e-7 && dist(j.from, gap.to) < 1e-7),
  );
  if (!facing) {
    // At a matched exterior corner one printed arm ends at the vertex. The opposite
    // arm extends back across its dash marks. Read the direction of BOTH arms on
    // BOTH bracketing outlines; a nearby corner alone does not establish a turn.
    const turn = grade.turn;
    if (!turn) return;
    const corner = turn.end === 'from' ? gap.from : gap.to;
    const before =
      dist(first[0].line[0], gap.from) < 1e-7 ? first[0].line.at(-1)! : first[0].line[0];
    const after = dist(last[0].line[0], gap.to) < 1e-7 ? last[0].line.at(-1)! : last[0].line[0];
    const fitsArm = (delta: PtMm, p: PtMm, q: PtMm) => {
      const mm = dist(p, q),
        reach = Math.hypot(delta.x, delta.y);
      if (mm < reach || !reach) return false;
      return (
        Math.hypot(((q.x - p.x) * reach) / mm - delta.x, ((q.y - p.y) * reach) / mm - delta.y) <=
        CUT_TOLERANCE_MM
      );
    };
    if (
      !turn.arms.every(
        (a) =>
          fitsArm(a.before, gap.from, before) &&
          fitsArm(a.after, gap.to, after) &&
          (turn.end === 'from'
            ? fitsArm(a.after, corner, gap.to)
            : fitsArm(a.before, corner, gap.from)),
      )
    )
      return;
    // The extension of the outgoing (or incoming) printed axis must itself meet the vertex.
    const [p, q] = turn.end === 'from' ? [after, gap.to] : [before, gap.from];
    const dx = q.x - p.x,
      dy = q.y - p.y,
      length = dist(p, q);
    if (
      !length ||
      (corner.x - q.x) * dx + (corner.y - q.y) * dy < 0 ||
      Math.abs((corner.x - q.x) * dy - (corner.y - q.y) * dx) / length > CUT_TOLERANCE_MM
    )
      return;
  }

  const points = grade.points,
    arc = arcLengths(points),
    length = arc.at(-1)!;
  // A grade that bends across a corner requires a printed turn. Here only an uninterrupted
  // side is established. Both the straight bridge and the two grade transfers must agree.
  if (!length || points.some((p) => segNearest(p, gap.from, gap.to).d > CUT_TOLERANCE_MM)) return;
  // Withdrawing a stroke withdraws its marks as evidence for this gap. It remains
  // in the source page when checking the proposed route for competing paint.
  const excluded = new Set<string>();
  const removed = new Set(line.out.flatMap((r) => r.pts.map((p) => p.x + ',' + p.y)));
  for (const ref of [
    ...refs.map((r) => ({ src: r.src, points: r.line })),
    ...c.printedMarkSources,
  ]) {
    if (ref.points.some((p) => removed.has(p.x + ',' + p.y))) excluded.add(srcKey(ref.src));
  }
  if (anchors.some((r) => excluded.has(srcKey(r.src)))) return;
  const sources = new Map(anchors.map((r) => [srcKey(r.src), r.src]));
  const witnesses: number[] = [];
  for (const mark of c.printedMarkSources) {
    const key = srcKey(mark.src);
    if (sources.has(key) || excluded.has(key)) continue;
    const projected = mark.points.map((p) => projectOn(points, arc, p));
    if (!projected.every((h) => h.u > 0 && h.u < length && h.d <= CUT_TOLERANCE_MM)) continue;
    sources.set(key, mark.src);
    witnesses.push(...projected.map((h) => h.u));
  }
  if (!witnesses.length) return;
  const stations = [0, ...witnesses.sort((a, b) => a - b), length];
  if (stations.some((u, i) => i > 0 && u - stations[i - 1] > line.joinMm)) return;
  const evidence = [...sources.values()];
  const source = anchors[0].src;
  if (evidence.some((s) => s.file !== source.file || s.page !== source.page)) return;
  const page = pages.find((pg) => pg.pose.file === source.file && pg.pose.page === source.page);
  if (!page?.polygonPaint) return;
  const required = new Set(evidence.map(srcKey));
  for (const path of page.polygonPaint.paths) required.delete(srcKey(path.src));
  if (required.size) return;
  const t = page.pose.toSheet;
  if (Math.abs(t.a * t.d - t.b * t.c) < 1e-15) return;
  const inverse = invert(t);
  if (
    !points.every((p) => {
      const q = apply(inverse, p.x, p.y);
      return q.x >= 0 && q.y >= 0 && q.x <= page.pose.widthMm && q.y <= page.pose.heightMm;
    })
  )
    return;
  try {
    const clear = otherPaintCheck(
      pages,
      evidence,
      growBox(bboxOf(points), CUT_TOLERANCE_MM),
      CUT_TOLERANCE_MM,
    );
    if (!clear || points.slice(1).some((b, i) => !clear(points[i], b, points[i], b))) return;
  } catch (error) {
    if (error instanceof Error && error.name === 'InputTooLarge') return;
    throw error;
  }
  const key = fingerprint(JSON.stringify([1, line.key, gap.i, grade, anchors, evidence, stations]));
  return { key, sources: evidence };
}

import { apply } from '../../adapters/raster/affine';
import type { PtMm } from '../../types';
import { segNearest } from '../geom';
import { dist, dot, median, sub, unit } from '../grade/vec';
import type { GuardPage } from '../guard/pdf-ink';

/** Local smooth runs of single-dot operations. Keep page, clip and paint order:
 * a crossing row of the very same size can pass through the same coordinates. */
export function orderedDotSpans(pages: GuardPage[], size: string, issue: PtMm) {
  const paths: PtMm[][] = [];
  for (const { pose, glyphs } of pages) {
    let run: PtMm[] = [];
    let lastOp = -1;
    let stride = 0;
    let clip: string | undefined;
    function finish() {
      if (run.length >= 5) {
        const gaps = run.slice(1).map((p, i) => dist(p, run[i]));
        const pitch = median(gaps);
        if (gaps.every((g) => g >= pitch * 0.6 && g <= Math.min(4, pitch * 1.5))) paths.push(run);
      }
      run = [];
      stride = 0;
    }
    for (const g of glyphs ?? []) {
      if (g.size !== size || g.marks.length !== 1 || !g.clip) {
        finish();
        continue;
      }
      const p = apply(pose.toSheet, g.marks[0].x, g.marks[0].y);
      if (dist(p, issue) > 40) {
        finish();
        continue;
      }
      const a = run.at(-1),
        b = run.at(-2);
      if (
        a &&
        (clip !== g.clip ||
          g.op <= lastOp ||
          (stride && g.op - lastOp !== stride) ||
          (b && dot(unit(sub(a, b)), unit(sub(p, a))) < Math.cos(Math.PI / 6)))
      )
        finish();
      if (run.length) stride = g.op - lastOp;
      run.push(p);
      lastOp = g.op;
      clip = g.clip;
    }
    finish();
  }
  return joinRepeatedRows([...paths, ...orderedImpressionSpans(pages, size, issue)]);
}

// A PDF may interleave adjacent impressions or alternate long dashes with dots.
// Recover their spatial order only inside one uninterrupted paint sequence.
function orderedImpressionSpans(pages: GuardPage[], size: string, issue: PtMm) {
  const paths: PtMm[][] = [];
  for (const { pose, glyphs } of pages) {
    let run: PtMm[][] = [];
    let lastOp = -1,
      stride = 0,
      clip: string | undefined;
    function finish() {
      if (run.length >= 5) {
        const axis = unit(sub(run.at(-1)![0], run[0][0]));
        const along = (p: PtMm) => dot(sub(p, run[0][0]), axis);
        const entries = run.map((points, i) => ({
          points: along(points[0]) <= along(points.at(-1)!) ? points : points.slice().reverse(),
          i,
        }));
        entries.sort((a, b) => along(a.points[0]) - along(b.points[0]));
        const ordered = entries.flatMap((g) => g.points);
        const gaps = ordered.slice(1).map((p, i) => dist(p, ordered[i]));
        const pitch = median(gaps);
        const monotone =
          entries.every((g, i) => Math.abs(i - g.i) <= 1) &&
          ordered.every((p, i) => i === 0 || along(p) > along(ordered[i - 1]));
        if (
          monotone &&
          gaps.every((g) => g >= pitch * 0.6 && g <= Math.min(4, pitch * 1.5)) &&
          ordered.every(
            (p, i) =>
              !i ||
              i === ordered.length - 1 ||
              segNearest(p, ordered[i - 1], ordered[i + 1]).d <= 0.3,
          )
        )
          paths.push(ordered);
      }
      run = [];
      stride = 0;
    }
    for (const glyph of glyphs ?? []) {
      if (glyph.size !== size || !glyph.clip || !glyph.marks.length) {
        finish();
        continue;
      }
      const points = glyph.marks.map((m) => apply(pose.toSheet, m.x, m.y));
      if (points.every((p) => dist(p, issue) > 22)) {
        finish();
        continue;
      }
      if (
        run.length &&
        (clip !== glyph.clip || glyph.op <= lastOp || (stride && glyph.op - lastOp !== stride))
      )
        finish();
      if (run.length) stride = glyph.op - lastOp;
      run.push(points);
      lastOp = glyph.op;
      clip = glyph.clip;
    }
    finish();
  }
  return paths;
}

// Adjacent PDF tiles repeat a number of identical impressions. They are the
// same printed route only when every station in the full overlap agrees.
function joinRepeatedRows(rows: PtMm[][]) {
  function joined(a: PtMm[], b: PtMm[]) {
    for (const candidate of [b, [...b].reverse()]) {
      const start = a.findIndex((p) => dist(p, candidate[0]) < 1e-6);
      if (start < 0) continue;
      const count = Math.min(a.length - start, candidate.length);
      if (count >= 5 && candidate.slice(0, count).every((p, i) => dist(p, a[start + i]) < 1e-6))
        return [...a, ...candidate.slice(count)];
    }
  }
  const combined: PtMm[][] = [];
  for (const row of rows) {
    let path = row;
    for (let i = combined.length - 1; i >= 0; i--) {
      const merge = joined(combined[i], path) ?? joined(path, combined[i]);
      if (merge) {
        path = merge;
        combined.splice(i, 1);
      }
    }
    combined.push(path);
  }
  return combined;
}

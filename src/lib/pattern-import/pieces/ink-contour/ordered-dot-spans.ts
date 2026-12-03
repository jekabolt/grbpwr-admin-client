import { apply } from '../../adapters/raster/affine';
import type { PtMm } from '../../types';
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
  return paths;
}

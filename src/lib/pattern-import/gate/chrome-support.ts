import { PATIMPORT, type PtMm } from '../types';
import { closestOnPolyline, dist, sampleAlong } from '../write/geom';
import { CHROME_GATE, ChromeIndex, onChrome, type OnChrome } from './chrome';

export type ChromeSupport = {
  print: PtMm[][];
  cut: PtMm[];
  seamAllowance?: number;
};

/** A nearby tile mark cannot explain a straight garment edge that continues on
 * its own print on both sides. A turn, a coincident mark or a missing shoulder
 * keeps the original finding. Test a derived seam against its written cut. */
export function supportedPassage(
  run: OnChrome,
  ring: PtMm[],
  marks: ChromeIndex,
  support: ChromeSupport,
  seam: boolean,
): boolean {
  const offset = seam ? support.seamAllowance : 0;
  if (offset == null || !Number.isFinite(offset) || (seam && offset <= 0)) return false;
  const { from, to } = run;
  const length = dist(from, to);
  const reach = CHROME_GATE.alongMinMm;
  const tol = PATIMPORT.sagittaMm;
  if (length < reach || Math.abs(length - run.lengthMm) > tol) return false;
  const dx = (to.x - from.x) / length,
    dy = (to.y - from.y) / length;
  const point = (t: number) => ({ x: from.x + t * dx, y: from.y + t * dy });
  const shoulder = [point(-reach), point(length + reach)];
  const edge = closestOnPolyline(from, ring, true).seg;
  const cutEdge = closestOnPolyline(from, support.cut, true).seg;
  const print = new ChromeIndex(support.print);
  const projected: PtMm[] = [];
  for (const p of sampleAlong(shoulder, false, PATIMPORT.snapMm)) {
    const gap = marks.along(p, dx, dy, tol);
    if (gap !== null) return false;
    const h = closestOnPolyline(p, ring, true);
    if (h.seg !== edge || h.d > tol) return false;
    const foot = closestOnPolyline(p, support.cut, true);
    if (
      foot.seg !== cutEdge ||
      Math.abs(foot.d - offset) > tol ||
      print.along(foot.q, dx, dy, tol) === null
    )
      return false;
    projected.push(foot.q);
  }
  // Dash blanks connect existing vertices. Require distinct original vertices
  // before, inside and after the contact, so a single blank cannot prove it.
  const start = projected[0];
  const zones = new Set<number>();
  for (const line of support.print)
    for (const p of line) {
      const x = p.x - start.x,
        y = p.y - start.y;
      if (Math.abs(x * dy - y * dx) > tol) continue;
      const t = x * dx + y * dy - reach;
      if (t < -reach || t > length + reach) continue;
      zones.add(t < 0 ? -1 : t > length ? 1 : 0);
    }
  if (zones.size !== 3) return false;
  // Use the same separation test as independently keyed source contours.
  const expected = projected.map((q, i) => {
    const p = point(-reach + ((length + 2 * reach) * i) / (projected.length - 1));
    const sign = Math.sign((p.y - q.y) * dx - (p.x - q.x) * dy);
    return { x: q.x - sign * dy * offset, y: q.y + sign * dx * offset };
  });
  const reference = seam ? new ChromeIndex([expected]) : print;
  return onChrome([from, to], false, marks, reference).length === 0;
}

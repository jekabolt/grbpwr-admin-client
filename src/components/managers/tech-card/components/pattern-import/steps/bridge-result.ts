import { DERIVED_LEN_MAX_MM } from 'lib/pattern-import/gate/checks';
import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';
import { nearestLine } from './line-pick';

/** A drawn end this close to a line has landed (operator bridges overshoot by 0.6 mm). */
const LANDED_MM = 1;
/** How far to look for the line an end missed, mm. */
const MISS_REACH_MM = 200;

const len = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * 6f, 7 Dec: after «draw a stretch» the operator is told what it did, never silence. Display only:
 * the fill and the file check (G15, `DERIVED_LEN_MAX_MM`) are unchanged.
 * - the size closed along the stretch and the stretch is longer than the file check allows;
 * - the size still leaks and an end of the stretch is off every line (the ring goes there);
 * - the size still leaks with both ends on lines.
 * null: the size closed and the stretch is within the file check (the usual hint stands).
 */
export function bridgeResult(
  c: PieceCandidate | undefined,
  b: { from: PtMm; to: PtMm },
  previews: readonly Float32Array[],
  skip: ReadonlySet<number>,
): { text: string; ring?: PtMm } | null {
  if (!c) return null;
  const mm = Math.round(len(b.from, b.to));
  if (c.outcome === 'closed') {
    const max = DERIVED_LEN_MAX_MM['operator-bridge'];
    const used = c.derived?.some(
      (d) =>
        d.kind === 'operator-bridge' &&
        d.pts.length === 2 &&
        ((len(d.pts[0], b.from) < 0.1 && len(d.pts[1], b.to) < 0.1) ||
          (len(d.pts[0], b.to) < 0.1 && len(d.pts[1], b.from) < 0.1)),
    );
    return used && mm > max
      ? {
          text: `Drawn — ${mm} mm with no print under it; the file check allows ${max} mm. It will stop the file on Check.`,
        }
      : null;
  }
  const missOf = (p: PtMm) => {
    const n = nearestLine(previews, p, MISS_REACH_MM, skip);
    return n ? len(n.at, p) : MISS_REACH_MM;
  };
  const ends = [b.from, b.to].map((p) => ({ p, miss: missOf(p) }));
  const worst = ends.reduce((a, e) => (e.miss > a.miss ? e : a));
  if (worst.miss > LANDED_MM)
    return {
      text: `Drawn, but the size still leaks — the end did not land on a line (${Math.round(worst.miss)} mm away).`,
      ring: worst.p,
    };
  return { text: 'Drawn, but the size still leaks — both ends are on lines; it leaks elsewhere.' };
}

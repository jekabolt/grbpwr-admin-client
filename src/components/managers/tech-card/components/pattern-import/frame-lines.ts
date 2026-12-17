// The tile frames left on the assembled sheet — display only.
//
// The clean stage keeps a page frame whose end another line touches (its ownEnds guard: a frame
// stroke may be a piece's edge on the page border), and on tiled PDFs a neighbour tile's frame copy
// almost always touches it (Opal PDF 5, 16 Dec: 0.09 mm). So the frames reach the sheet. The
// reading is right to keep them; the canvas need not show them (owner, 16 Dec: hide them).
//
// A line is a frame here when it is straight and axis-parallel, lies in a page's edge band, and
// the same page-relative place carries such a line on at least two different rows or columns of
// pages — and no piece outline runs along it. Nothing here changes what is read or written.
import type { PagePose, PtMm } from 'lib/pattern-import/types';

const STRAIGHT_MM = 0.3;
const EDGE_BAND_MM = 25;
const REL_STEP_MM = 1;
const ON_OUTLINE_MM = 0.5;

type Axis = 'v' | 'h';
type Cand = { id: number; axis: Axis; c: number; lo: number; hi: number };

function straightAxis(a: Float32Array): Cand | null {
  const n = a.length / 2;
  if (n < 2) return null;
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (let i = 0; i < a.length; i += 2) {
    x0 = Math.min(x0, a[i]);
    x1 = Math.max(x1, a[i]);
    y0 = Math.min(y0, a[i + 1]);
    y1 = Math.max(y1, a[i + 1]);
  }
  if (x1 - x0 <= STRAIGHT_MM && y1 - y0 >= 3)
    return { id: -1, axis: 'v', c: (x0 + x1) / 2, lo: y0, hi: y1 };
  if (y1 - y0 <= STRAIGHT_MM && x1 - x0 >= 3)
    return { id: -1, axis: 'h', c: (y0 + y1) / 2, lo: x0, hi: x1 };
  return null;
}

/** The page-relative places of a line: its offset from each page it lies on, near an edge. */
function relsOf(k: Cand, poses: readonly PagePose[]): number[] {
  const out: number[] = [];
  for (const p of poses) {
    const ox = p.toSheet.e;
    const oy = p.toSheet.f;
    const [o, size, lo, hi] =
      k.axis === 'v' ? [ox, p.widthMm, oy, oy + p.heightMm] : [oy, p.heightMm, ox, ox + p.widthMm];
    const rel = k.c - o;
    if (rel < -1 || rel > size + 1) continue;
    if (k.hi < lo - 1 || k.lo > hi + 1) continue;
    if (rel > EDGE_BAND_MM && rel < size - EDGE_BAND_MM) continue;
    out.push(Math.round(rel / REL_STEP_MM));
  }
  return out;
}

/** Does a piece outline run along the line (a piece edge on the page border)? */
function onOutline(k: Cand, outlines: readonly (readonly PtMm[])[]): boolean {
  for (const o of outlines) {
    for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
      const p = o[j];
      const q = o[i];
      const [pc, qc, pa, qa] = k.axis === 'v' ? [p.x, q.x, p.y, q.y] : [p.y, q.y, p.x, q.x];
      if (Math.abs(pc - k.c) > ON_OUTLINE_MM || Math.abs(qc - k.c) > ON_OUTLINE_MM) continue;
      const lo = Math.max(Math.min(pa, qa), k.lo);
      const hi = Math.min(Math.max(pa, qa), k.hi);
      if (hi - lo >= 2) return true;
    }
  }
  return false;
}

/** The chain ids (indices of `chainPreview`) the canvas does not draw: tile frames. */
export function frameLines(
  previews: readonly Float32Array[],
  poses: readonly PagePose[] | undefined,
  outlines: readonly (readonly PtMm[])[] = [],
): ReadonlySet<number> {
  const hidden = new Set<number>();
  if (!poses || poses.length < 2) return hidden;
  const cands: (Cand & { rels: number[] })[] = [];
  previews.forEach((a, id) => {
    const k = straightAxis(a);
    if (!k) return;
    const rels = relsOf(k, poses);
    if (rels.length) cands.push({ ...k, id, rels });
  });
  // a frame place repeats on different rows or columns: distinct line positions per (axis, place)
  const places = new Map<string, Set<number>>();
  for (const k of cands)
    for (const r of k.rels) {
      const key = `${k.axis}:${r}`;
      if (!places.has(key)) places.set(key, new Set());
      places.get(key)!.add(Math.round(k.c));
    }
  for (const k of cands) {
    const framed = k.rels.some((r) => (places.get(`${k.axis}:${r}`)?.size ?? 0) >= 2);
    if (framed && !onOutline(k, outlines)) hidden.add(k.id);
  }
  return hidden;
}

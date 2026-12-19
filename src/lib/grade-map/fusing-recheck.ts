// Fusing re-check after a new DXF in a slot (owner 19.12): a piece that carries fusing and whose
// geometry moved under it is shown again so the owner confirms the fusing still fits.
//
//   shape      — its contour changed in a size that existed before (signature tolerance, mm)
//   new_sizes  — the new file has sizes for it that the old file did not have
//
// Data only: the pair of parsed entries in, the reasons out. Nothing here stores anything.

import type { PieceFuseFields } from 'lib/fusing-dxf/types';

import { contourSignature, sameContourSignature, type SigPt } from './signature';

export type FusingRecheckReason = 'shape' | 'new_sizes';

/** One piece in a parsed sheet (lib/dxf-reconcile SheetEntry, structurally): bare size → contour, cm. */
export type FusingRecheckEntry = {
  sizes: readonly string[];
  bySize: ReadonlyMap<string, { poly: readonly SigPt[] }>;
};

export type FusingRecheckPiece = Partial<Pick<PieceFuseFields, 'fused' | 'fusingMode'>> & {
  lineKey?: string;
};

/** The piece carries fusing: fused, in any mode (whole, strip, zone). */
export function pieceHasFusing(p: FusingRecheckPiece): boolean {
  return !!p.fused;
}

const bare = (t: string) => t.trim().toLowerCase();
const sigOf = (poly: readonly SigPt[]) =>
  contourSignature(poly.map((p) => ({ x: p.x * 10, y: p.y * 10 })));

/**
 * Why a fused piece needs a re-check after `before` → `after`, [] when it does not.
 * A single unsized block on both sides is the same (ungraded) size. A piece missing on either side
 * is not a re-check (it is a new or a removed piece, the reconcile review owns that).
 */
export function fusingRecheckReasons(
  before: FusingRecheckEntry | null | undefined,
  after: FusingRecheckEntry | null | undefined,
): FusingRecheckReason[] {
  if (!before || !after || !before.sizes.length || !after.sizes.length) return [];
  const ungraded = before.sizes.length === 1 && after.sizes.length === 1;
  const pairs: [string, string][] = ungraded
    ? [[before.sizes[0], after.sizes[0]]]
    : before.sizes.filter((s) => after.bySize.has(s)).map((s) => [s, s]);
  const out: FusingRecheckReason[] = [];
  const shape = pairs.some(([b, a]) => {
    const pb = before.bySize.get(b)?.poly;
    const pa = after.bySize.get(a)?.poly;
    if (!pb?.length || !pa?.length) return false;
    const sb = sigOf(pb);
    const sa = sigOf(pa);
    return !!sb && !!sa && !sameContourSignature(sb, sa);
  });
  if (shape) out.push('shape');
  if (!ungraded) {
    const had = new Set(before.sizes.map(bare));
    if (after.sizes.some((s) => !had.has(bare(s)))) out.push('new_sizes');
  }
  return out;
}

/**
 * Every fused card piece with its reasons: line key (lower-cased) → reasons. `entryOf` finds the
 * piece's entry in a parse (by its alias / identity); pieces with no reason are left out.
 */
export function fusingRecheckByPiece(
  pieces: readonly FusingRecheckPiece[],
  entryOf: (
    piece: FusingRecheckPiece,
    side: 'before' | 'after',
  ) => FusingRecheckEntry | null | undefined,
): Map<string, FusingRecheckReason[]> {
  const out = new Map<string, FusingRecheckReason[]>();
  for (const p of pieces) {
    const k = bare(p.lineKey ?? '');
    if (!k || !pieceHasFusing(p)) continue;
    const reasons = fusingRecheckReasons(entryOf(p, 'before'), entryOf(p, 'after'));
    if (reasons.length) out.set(k, reasons);
  }
  return out;
}

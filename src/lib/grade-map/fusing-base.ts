// Fusing markup key — the base a piece's fusing markup (strip edges / zone) was drawn against: the
// base size and the signature of that size's cut contour. Stored on the card piece
// (`TechCardPiece.fusing_base`); the server keeps it opaque and never compares it.
//
// Owner's rule (12.11): the pattern was replaced and the shape changed → the markup stays, marked;
// it is never reset. So everything here is data: whether the markup is stale and why.

import type { common_TechCardPiece, common_TechCardPieceFusingBase } from 'api/proto-http/admin';
import { fuseSpecFromPiece, type PieceFuseFields } from 'lib/fusing-dxf/types';

import {
  contourSignature,
  decodeContourSignature,
  sameContourSignature,
  type SigPt,
} from './signature';

export type FusingBaseKey = { baseSizeId: number; contourSignature: string };

/**
 * Why a fused piece reads stale:
 *   no_key · base_size_changed · contour_changed (the base size's contour) ·
 *   sizes_changed (the piece's size set is another) · grade_changed (another size's contour moved).
 * The last two read only off a key with a grade suffix (below); an older key compares its base only.
 */
export type FusingMarkupStaleReason =
  | 'base_size_changed'
  | 'contour_changed'
  | 'sizes_changed'
  | 'grade_changed'
  | 'no_key';
export type FusingMarkupStale = {
  stale: boolean;
  reason?: FusingMarkupStaleReason;
  /** Every reason that applies, `reason` first. */
  reasons?: FusingMarkupStaleReason[];
};

/** One size of a piece in its grade: a stable key (`id:<sizeId>` or `t:<token>`) and its contour, mm. */
export type FusingGradeSize = { sizeKey: string; contour: readonly SigPt[] };

// GRADE SUFFIX (owner 19.12, «new sizes count too»). The key's signature is the base contour's v1
// signature (51 characters) + `~` + 10 characters: 5 for the size set, 5 for the contours of the
// other sizes. The server keeps the string opaque (≤ 64 printable characters). The contours are
// coarse (area to 1 cm², lengths to 1 mm) so a re-export does not flip it; the base contour keeps
// its own tolerant compare.
const SUFFIX_SEP = '~';
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
const enc30 = (n: number) => {
  let out = '';
  for (let i = 4; i >= 0; i--) out += B64[(n >>> (i * 6)) & 63];
  return out;
};

/** The grade suffix (10 characters) of a piece's sizes; `baseSizeKey` is left out of the contours. */
export function fusingGradeSuffix(
  grade: readonly FusingGradeSize[],
  baseSizeKey: string,
): string | null {
  const sizes = [...new Set(grade.map((g) => g.sizeKey))].sort();
  if (!sizes.length) return null;
  const contours = [...grade]
    .filter((g) => g.sizeKey !== baseSizeKey)
    .sort((a, b) => (a.sizeKey < b.sizeKey ? -1 : a.sizeKey > b.sizeKey ? 1 : 0))
    .map((g) => {
      const sig = contourSignature(g.contour);
      const m = sig ? decodeContourSignature(sig) : null;
      const coarse = m ? m.map((v, i) => Math.round(i === 0 ? v / 100 : v)).join(',') : '-';
      return `${g.sizeKey}:${coarse}`;
    });
  return enc30(fnv1a(sizes.join(','))) + enc30(fnv1a(contours.join('|')));
}

/** A key's signature in its parts: the base contour's v1 signature and the grade suffix, if any. */
export function splitFusingSignature(signature: string): {
  base: string;
  sizes?: string;
  grade?: string;
} {
  const cut = signature.indexOf(SUFFIX_SEP);
  if (cut < 0) return { base: signature };
  const suffix = signature.slice(cut + 1);
  if (suffix.length !== 10) return { base: signature.slice(0, cut) };
  return { base: signature.slice(0, cut), sizes: suffix.slice(0, 5), grade: suffix.slice(5) };
}

/** Same key: same base size, same signature string. */
export function sameFusingBase(
  a: FusingBaseKey | null | undefined,
  b: FusingBaseKey | null | undefined,
): boolean {
  return !!a && !!b && a.baseSizeId === b.baseSizeId && a.contourSignature === b.contourSignature;
}

/** The fuse fields a markup check reads, in the tech-card form's shape, plus the stored key. */
export type FusingMarkupPiece = Partial<
  Pick<PieceFuseFields, 'fused' | 'fusingMode' | 'fusingEdges' | 'fusingZone'>
> & { fusingBase?: FusingBaseKey | null };

const MAX_SIGNATURE = 64;

/** A usable key: a positive size id and a non-empty signature of at most 64 characters. */
export function validFusingBase(k: Partial<FusingBaseKey> | null | undefined): k is FusingBaseKey {
  const sig = k?.contourSignature?.trim() ?? '';
  return !!k && Number.isInteger(k.baseSizeId) && k.baseSizeId! > 0 && !!sig && sig.length <= 64;
}

/** The wire key → the form's key; half a key or none reads as null. */
export function fusingBaseFromWire(
  w: common_TechCardPieceFusingBase | null | undefined,
): FusingBaseKey | null {
  const k = { baseSizeId: Number(w?.baseSizeId ?? 0), contourSignature: w?.contourSignature ?? '' };
  return validFusingBase(k) ? { ...k, contourSignature: k.contourSignature.trim() } : null;
}

/**
 * The key of a base contour, or null when the size or the contour is not usable. With `grade` (every
 * size of the piece, the base among them) the signature carries the grade suffix.
 */
export function fusingBaseKeyOf(
  baseSizeId: number | null | undefined,
  baseContour: readonly SigPt[] | null | undefined,
  grade?: { sizes: readonly FusingGradeSize[]; baseSizeKey: string },
): FusingBaseKey | null {
  if (!baseContour || !baseSizeId) return null;
  const base = contourSignature(baseContour);
  if (!base) return null;
  const suffix = grade ? fusingGradeSuffix(grade.sizes, grade.baseSizeKey) : null;
  const sig = suffix ? `${base}${SUFFIX_SEP}${suffix}` : base;
  if (sig.length > MAX_SIGNATURE) return null;
  const k = { baseSizeId, contourSignature: sig };
  return validFusingBase(k) ? k : null;
}

/**
 * The key belongs to every fused piece (owner 19.12): a whole-piece fusing is cut from the contour
 * too, so a new contour or new sizes under it ask for a re-check like strip edges or a zone do.
 */
export function hasFusingMarkup(p: FusingMarkupPiece): boolean {
  return !!p.fused;
}

/**
 * Is the piece's fusing markup stale against the current pattern file?
 *   not fused → not stale · no stored key → stale `no_key` · another base size → `base_size_changed`
 *   · contour unknown now → not stale (cannot tell) · base signature does not match →
 *   `contour_changed` · and, when both the stored key and `currentKey` carry a grade suffix:
 *   another size set → `sizes_changed`, else another grade → `grade_changed`.
 * Data only: the markup itself is never touched.
 */
export function fusingMarkupStale(
  piece: FusingMarkupPiece,
  currentBaseContour: readonly SigPt[] | null | undefined,
  currentBaseSizeId: number | null | undefined,
  currentKey?: FusingBaseKey | null,
): FusingMarkupStale {
  if (!hasFusingMarkup(piece)) return { stale: false };
  const key = piece.fusingBase;
  if (!validFusingBase(key)) return { stale: true, reason: 'no_key', reasons: ['no_key'] };
  if (currentBaseSizeId && currentBaseSizeId !== key.baseSizeId)
    return { stale: true, reason: 'base_size_changed', reasons: ['base_size_changed'] };
  if (!currentBaseContour || !currentBaseSizeId) return { stale: false };
  const now = contourSignature(currentBaseContour);
  if (!now) return { stale: false };
  const reasons: FusingMarkupStaleReason[] = [];
  const stored = splitFusingSignature(key.contourSignature);
  if (!sameContourSignature(stored.base, now)) reasons.push('contour_changed');
  const current = currentKey ? splitFusingSignature(currentKey.contourSignature) : null;
  if (stored.sizes && current?.sizes) {
    if (stored.sizes !== current.sizes) reasons.push('sizes_changed');
    else if (stored.grade !== current.grade) reasons.push('grade_changed');
  }
  return reasons.length ? { stale: true, reason: reasons[0], reasons } : { stale: false };
}

/**
 * The base size of a piece, by the fusing generator's rule (`buildFusingSheets`): the card's base
 * sample size when the piece has it, else the first size in grade order. `sizes` are in grade order.
 */
export function fusingBaseSizeOf<S extends { sizeId: number }>(
  sizes: readonly S[],
  cardBaseSizeId: number | null | undefined,
): S | null {
  return sizes.find((s) => !!cardBaseSizeId && s.sizeId === cardBaseSizeId) ?? sizes[0] ?? null;
}

/** A wire piece as the save builds it (the fields the markup and the key live on). */
type WirePiece = Partial<common_TechCardPiece> & Pick<common_TechCardPiece, 'fused'>;

/** The piece's markup in one comparable string ('' = none), read the way the generator reads it. */
function wireMarkupOf(p: Partial<common_TechCardPiece>): string {
  const spec = fuseSpecFromPiece({
    fused: !!p.fused,
    fusingMode: p.fusingMode,
    fusingWidthMm: p.fusingWidthMm,
    fusingEdges: p.fusingEdges,
    fusingZone: p.fusingZone,
  });
  if (!spec) return '';
  return JSON.stringify([spec.mode, spec.edges, spec.zone]);
}

/**
 * The save's source of keys: the current key of a piece (null = contour not known), plus the keys a
 * screen asked to write without a markup change — the old geometry's key a re-upload leaves on a
 * fused piece for re-check, or the current one an «ok» writes (`pending`). `settle` drops a pending
 * key once a markup change sends the current one instead.
 */
export type FusingBaseResolve = ((pieceLineKey: string) => FusingBaseKey | null) & {
  pending?: (pieceLineKey: string) => FusingBaseKey | null;
  settle?: (pieceLineKey: string) => void;
};

/**
 * SAVE — put the fusing markup key on the wire pieces.
 *
 * (1) The markup differs from the stored card's (or the piece is not stored yet) and the current
 * base contour is known → the current key; a pending key for the piece is settled.
 * (2) Otherwise a pending key that is not the stored one → that key.
 * Otherwise the field stays absent and the server keeps what it has. Resending the current contour
 * on a save that did not touch the markup would re-bless markup drawn on a replaced pattern and
 * erase the very flag it exists for. Never an empty key: the server clears it with the fusing.
 */
export function fusingBaseAttacher(
  stored: readonly Partial<common_TechCardPiece>[] | undefined,
  resolve: FusingBaseResolve | undefined,
): <P extends WirePiece>(p: P) => P {
  if (!resolve) return (p) => p;
  const storedByKey = new Map(
    (stored ?? []).map((s) => [(s.lineKey ?? '').trim().toLowerCase(), s] as const),
  );
  return (p) => {
    const lineKey = (p.lineKey ?? '').trim();
    if (!lineKey) return p;
    const now = wireMarkupOf(p);
    if (!now) return p;
    const before = storedByKey.get(lineKey.toLowerCase());
    if (!before || wireMarkupOf(before) !== now) {
      const key = resolve(lineKey);
      if (!validFusingBase(key)) return p;
      resolve.settle?.(lineKey);
      return { ...p, fusingBase: { ...key } };
    }
    const pending = resolve.pending?.(lineKey);
    if (!validFusingBase(pending)) return p;
    if (sameFusingBase(pending, fusingBaseFromWire(before.fusingBase))) {
      // Already stored: nothing to send, and the key is no longer work for the save.
      resolve.settle?.(lineKey);
      return p;
    }
    return { ...p, fusingBase: { ...pending } };
  };
}

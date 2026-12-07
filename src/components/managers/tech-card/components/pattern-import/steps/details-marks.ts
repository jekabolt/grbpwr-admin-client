// The Meaning step's question about a piece's marks (b9, 7 Dec; mockup meaning-marks-mockup.html):
// every piece that goes to the file with holes or inner lines is shown with them, and the operator
// says they are on the pattern — or boxes what is a label or a note. What the box takes off is the
// existing «ignore this line» edit, one per chain (pieces/operator.ts ignoredChains).
//
// The count in the box and what is removed are one set: the chains wholly inside the box, and the
// marks built from those chains. A chain the box crosses is neither taken nor counted.
import type {
  BoxMm,
  ChainId,
  PieceFamily,
  PieceSizeSpec,
  PieceSpec,
  SeedId,
} from 'lib/pattern-import/types';

export type MarkCount = { holes: number; lines: number };

/** The size the question speaks for: the one with the most marks (sizes usually agree). */
export function markSize(spec: PieceSpec | undefined): PieceSizeSpec | undefined {
  let best: PieceSizeSpec | undefined;
  for (const z of spec?.sizes ?? [])
    if (!best || z.drills.length + z.internal.length > best.drills.length + best.internal.length)
      best = z;
  return best;
}

export function markCount(spec: PieceSpec | undefined): MarkCount {
  const z = markSize(spec);
  return { holes: z?.drills.length ?? 0, lines: z?.internal.length ?? 0 };
}

/**
 * The fingerprint a «Yes, cut them» is given against: the marks per size, nothing of the outline —
 * an outline edit that leaves the marks as they were keeps the answer (b9, 7 Dec).
 */
export function marksKey(spec: PieceSpec): string {
  return spec.sizes.map((z) => `${z.sizeToken}:${z.drills.length}/${z.internal.length}`).join(' ');
}

/** The pieces with marks whose answer is not given for the marks they carry now, in spec order. */
export function openMarks(
  pieces: readonly PieceSpec[] | undefined,
  confirmed: Partial<Record<SeedId, string>> | undefined,
): PieceSpec[] {
  return (pieces ?? []).filter((p) => {
    const c = markCount(p);
    return c.holes + c.lines > 0 && confirmed?.[p.seed] !== marksKey(p);
  });
}

/**
 * The frame the box mode opens on: the question size's holes and inner lines with a 10 mm margin —
 * a name plate is a small spot on a whole piece, and the box is dragged over it. null = no marks.
 */
export function marksFrame(spec: PieceSpec | undefined): BoxMm | null {
  const z = markSize(spec);
  const pts = [...(z?.drills.map((d) => d.at) ?? []), ...(z?.internal.flatMap((f) => f.pts) ?? [])];
  if (!pts.length) return null;
  const m = 10;
  return {
    minX: Math.min(...pts.map((p) => p.x)) - m,
    minY: Math.min(...pts.map((p) => p.y)) - m,
    maxX: Math.max(...pts.map((p) => p.x)) + m,
    maxY: Math.max(...pts.map((p) => p.y)) + m,
  };
}

const within = (b: BoxMm, p: { x: number; y: number }) =>
  p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;

/** The box from two corners, in any order. */
export function boxOf(a: { x: number; y: number }, b: { x: number; y: number }): BoxMm {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

/** A chain as the UI holds it: the session's preview polyline (index = ChainId). */
export type ChainLine = readonly { x: number; y: number }[];

/** The preview polylines, unpacked (x, y pairs). */
export function chainLines(preview: readonly Float32Array[] | undefined): ChainLine[] {
  return (preview ?? []).map((a) => {
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i + 1 < a.length; i += 2) out.push({ x: a[i], y: a[i + 1] });
    return out;
  });
}

/** The chains a hole or an inner line of this piece was read from, in any of its sizes. */
export function markChains(spec: PieceSpec | undefined): Set<ChainId> {
  const out = new Set<ChainId>();
  for (const z of spec?.sizes ?? [])
    for (const f of [...z.drills, ...z.internal]) if (f.chain != null) out.add(f.chain);
  return out;
}

/**
 * The chains of this piece lying wholly in the box that carry one of its marks (`markChains`),
 * minus the ones the operator already ignored. A chain with no mark (a letter of the print) is not
 * taken: what the box removes is exactly what it counts.
 */
export function chainsInBox(
  spec: PieceSpec | undefined,
  fam: PieceFamily | undefined,
  lines: readonly ChainLine[],
  ignored: ReadonlySet<ChainId>,
  box: BoxMm,
): ChainId[] {
  if (!fam) return [];
  const marked = markChains(spec);
  const ids = new Set<ChainId>();
  for (const c of fam.candidates)
    for (const id of c.inside) if (!ignored.has(id) && marked.has(id)) ids.add(id);
  const out: ChainId[] = [];
  for (const id of ids) {
    const l = lines[id];
    if (l && l.length && l.every((p) => within(box, p))) out.push(id);
  }
  return out.sort((a, b) => a - b);
}

/**
 * The marks of the question's size read from these chains — by the chain id semantics stamps on
 * each mark (`DrillFeature.chain` / `InternalFeature.chain`). A mark with no chain of its own (a
 * graded, derived or proposed one) is never taken by the box and never counted.
 */
export function marksOfChains(spec: PieceSpec | undefined, ids: readonly ChainId[]): MarkCount {
  const z = markSize(spec);
  if (!z || !ids.length) return { holes: 0, lines: 0 };
  const taken = new Set(ids);
  const from = (f: { chain?: ChainId }) => f.chain != null && taken.has(f.chain);
  return { holes: z.drills.filter(from).length, lines: z.internal.filter(from).length };
}

export const holesWord = (n: number) => `${n} ${n === 1 ? 'hole' : 'holes'}`;
export const linesWord = (n: number) => `${n} inner ${n === 1 ? 'line' : 'lines'}`;
export const marksWords = (c: MarkCount) => `${holesWord(c.holes)} and ${linesWord(c.lines)}`;

/**
 * The piece row's marks line (6f, 8 Dec): «3 inner lines · 2 holes»; null when the piece has none.
 * They are written into the piece as marking — never asked.
 */
export function marksLine(c: MarkCount): string | null {
  const parts = [c.lines ? linesWord(c.lines) : '', c.holes ? holesWord(c.holes) : ''];
  return parts.some(Boolean) ? parts.filter(Boolean).join(' · ') : null;
}

// Check by size (b9, 7 Dec — check-built-outlines-mockup.html): how each size of a piece was closed,
// and its written cut split into stretches by where each came from — the print of this size, the
// shape of a neighbour size, the operator's hand, or «as drawn» (not checked). Display only: what
// the session already records (operatorLine, operatorShape, stretchLine, operatorPatches).
import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';
import { placeOutline } from 'lib/pattern-import/pieces/ink-contour/corner';

export type How = 'print' | 'neighbour' | 'strokes' | 'drawn' | 'derived';
export type StretchKind = 'print' | 'size' | 'hand' | 'drawn';

/** How the size's written cut came to be. */
export function howClosed(c: PieceCandidate): How {
  if (c.operatorAsDrawn) return 'drawn';
  if (c.operatorShape || c.operatorLine?.outlineOf != null) return 'neighbour';
  if (c.operatorLine) return 'strokes';
  if (c.adjacentGrade) return 'derived';
  return 'print';
}

export const HOW_WORD: Record<How, string> = {
  print: 'read from the print',
  neighbour: 'taken from a neighbour size',
  strokes: 'built from its strokes',
  drawn: 'as drawn',
  derived: 'made from its neighbours',
};

/** The ring that is written for the size (a derived size: its derived ring). */
export function writtenRing(c: PieceCandidate): PtMm[] | undefined {
  if (c.adjacentGrade?.points.length) return c.adjacentGrade.points;
  return placeOutline(c);
}

/** The sentence of the right panel: «Size 10 was taken from size 14.» */
export function howSentence(c: PieceCandidate, label: (rank: number) => string): string {
  const size = label(c.rank);
  switch (howClosed(c)) {
    case 'drawn':
      return `Size ${size} was taken as drawn — not checked against the print.`;
    case 'neighbour': {
      const of = c.operatorLine?.outlineOf;
      if (of != null) return `Size ${size} was cut exactly as size ${label(of)}.`;
      const [a, b] = c.operatorShape!.from;
      return `Size ${size} was taken from the shape of sizes ${label(a)} and ${label(b)}.`;
    }
    case 'strokes':
      return `Size ${size} was built from its found strokes.`;
    case 'derived': {
      const [a, b] = c.adjacentGrade!.from;
      return `Size ${size} was made by the program from sizes ${label(a)} and ${label(b)}.`;
    }
    default:
      return c.operatorPatches?.length
        ? `Size ${size} was read from the print and mended by you.`
        : `Size ${size} was read from the print.`;
  }
}

export type Stretch = { kind: StretchKind; pts: PtMm[]; mm: number; note?: string };

const dist = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
const length = (pts: readonly PtMm[]) => pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]), 0);

/** A grid over polylines: is a point within `reach` of any of them. */
function nearIndex(lines: readonly (readonly PtMm[])[], reach: number) {
  const cell = Math.max(reach * 2, 2);
  const grid = new Map<string, [PtMm, PtMm][]>();
  const key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  for (const l of lines)
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1],
        b = l[i];
      const x0 = Math.floor(Math.min(a.x, b.x) / cell) - 1,
        x1 = Math.floor(Math.max(a.x, b.x) / cell) + 1;
      const y0 = Math.floor(Math.min(a.y, b.y) / cell) - 1,
        y1 = Math.floor(Math.max(a.y, b.y) / cell) + 1;
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const k = `${x},${y}`;
          const at = grid.get(k);
          if (at) at.push([a, b]);
          else grid.set(k, [[a, b]]);
        }
    }
  const segD = (p: PtMm, a: PtMm, b: PtMm) => {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  };
  return (p: PtMm) => (grid.get(key(p.x, p.y)) ?? []).some(([a, b]) => segD(p, a, b) <= reach);
}

/** Consecutive ring edges of one kind joined into stretches (the ring is closed). */
function runsOf(ring: readonly PtMm[], kindAt: (a: PtMm, b: PtMm) => StretchKind): Stretch[] {
  const n = ring.length;
  if (n < 2) return [];
  const kinds = ring.map((p, i) => kindAt(p, ring[(i + 1) % n]));
  // start where the kind changes, so a run never wraps around the start
  let s = kinds.findIndex((k, i) => k !== kinds[(i + n - 1) % n]);
  if (s < 0) return [{ kind: kinds[0], pts: [...ring, ring[0]], mm: length([...ring, ring[0]]) }];
  const out: Stretch[] = [];
  for (let j = 0; j < n; j++) {
    const i = (s + j) % n;
    const a = ring[i],
      b = ring[(i + 1) % n];
    const last = out[out.length - 1];
    if (last && last.kind === kinds[i]) {
      last.pts.push(b);
      last.mm += dist(a, b);
    } else out.push({ kind: kinds[i], pts: [a, b], mm: dist(a, b) });
  }
  return out;
}

/**
 * The size's written cut in stretches by origin. `reachMm`: how near a printed stroke an edge of
 * the ring lies to count as on the print (the same 1 mm the stretch tool snaps by).
 */
export function stretchesOf(
  c: PieceCandidate,
  label: (rank: number) => string,
  reachMm = 1,
): Stretch[] {
  const ring = writtenRing(c);
  if (!ring?.length) return [];
  const how = howClosed(c);
  const mid = (a: PtMm, b: PtMm) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  if (how === 'drawn') return runsOf(ring, () => 'drawn');
  if (how === 'neighbour' || how === 'derived') {
    const [whole] = runsOf(ring, () => 'size');
    const of = c.operatorLine?.outlineOf;
    const note =
      of != null
        ? `the outline of size ${label(of)}, as it is`
        : c.operatorShape
          ? `${fmt(whole.mm - c.operatorShape.noPrintMm)} of it has print under it, ${fmt(c.operatorShape.noPrintMm)} has none`
          : c.adjacentGrade
            ? `sizes ${label(c.adjacentGrade.from[0])} and ${label(c.adjacentGrade.from[1])}`
            : undefined;
    return [{ ...whole, ...(note ? { note } : {}) }];
  }
  if (how === 'strokes' && c.stretchLine) {
    const line = c.stretchLine;
    const onPrint = nearIndex([...line.strokes.map((s) => s.pts), ...line.joins], reachMm);
    const closed = line.gaps.flatMap((g) => (g.closed ? [g.closed] : []));
    const byGap = closed.map((e) => ({
      near: nearIndex([e.pts], reachMm),
      kind: (e.source === 'size' ? 'size' : e.source === 'print' ? 'print' : 'hand') as StretchKind,
    }));
    return runsOf(ring, (a, b) => {
      const m = mid(a, b);
      if (onPrint(m)) return 'print';
      return byGap.find((g) => g.near(m))?.kind ?? 'hand';
    });
  }
  // read from the print; a place the operator mended is his hand
  const patches = c.operatorPatches ?? [];
  if (!patches.length) return runsOf(ring, () => 'print');
  const mended = nearIndex(patches, reachMm);
  return runsOf(ring, (a, b) => (mended(mid(a, b)) ? 'hand' : 'print'));
}

/** 612 mm, 1.94 m. */
export const fmt = (mm: number) =>
  mm >= 1000 ? `${(mm / 1000).toFixed(2)} m` : `${Math.round(mm)} mm`;

/**
 * A remark's note narrowed to the blocks of one size. Gate notes that speak of many blocks list
 * them as `«BP_L 00-0: …; BP_R 00-0: …»` (the block id with its last `_` as a space); the check
 * shows only the parts that name a block of this size. A note none of whose parts names a block
 * of the check is not a list — it is kept whole.
 */
export function noteOn(
  note: string,
  checkBlocks: readonly string[],
  sizeBlocks: ReadonlySet<string>,
): string {
  const parts = note.split('; ');
  const names = (part: string, block: string) => {
    const i = block.lastIndexOf('_');
    const spoken = i < 0 ? block : `${block.slice(0, i)} ${block.slice(i + 1)}`;
    return part.startsWith(`${spoken}:`) || part.startsWith(`${block}:`);
  };
  const named = (part: string) => checkBlocks.some((b) => names(part, b));
  if (!parts.some(named)) return note;
  return parts.filter((p) => [...sizeBlocks].some((b) => names(p, b))).join('; ');
}

/**
 * A remark said in the operator's words for one size, or null when there is nothing to say.
 * G28 (internal lines carried) becomes one line — the size's worst side — with no gate code;
 * any other remark keeps its code and its narrowed note.
 */
export function remarkLine(id: string, narrowed: string): string | null {
  if (!narrowed.trim()) return null;
  if (!id.startsWith('G28')) return `${id.split('-')[0]} · ${narrowed}`;
  let worst: { carried: number; inside: number; removed: number } | null = null;
  for (const m of narrowed.matchAll(
    /(\d+) of (\d+) internal lines carried(?: \((\d+) removed by the operator\))?/g,
  )) {
    const e = { carried: +m[1], inside: +m[2], removed: m[3] ? +m[3] : 0 };
    if (!worst || e.inside - e.carried - e.removed > worst.inside - worst.carried - worst.removed)
      worst = e;
  }
  if (!worst) return narrowed;
  if (worst.carried + worst.removed >= worst.inside) return null;
  return (
    `${worst.carried} of ${worst.inside} inner lines of this size are written to the file` +
    (worst.removed ? ` (${worst.removed} removed by you)` : '') +
    '.'
  );
}

// Check by size (b9, 7 Dec — check-built-outlines-mockup.html): how each size of a piece was closed,
// and its written cut split into stretches by where each came from — the print of this size, the
// shape of a neighbour size, the operator's hand, or «as drawn» (not checked). Display only: what
// the session already records (operatorLine, operatorShape, stretchLine, operatorPatches).
import type { PieceCandidate, PieceEdit, ProgramMend, PtMm } from 'lib/pattern-import/types';
import { placeOutline } from 'lib/pattern-import/pieces/ink-contour/corner';
import { faultWords } from 'lib/pattern-import/pieces/guard/geometry';

export type How = 'print' | 'neighbour' | 'strokes' | 'drawn' | 'derived';
export type StretchKind = 'print' | 'size' | 'hand' | 'drawn';

/**
 * How the size's written cut came to be. The operator's own closing comes first (6f, 7 Dec): a
 * size closed by a shape, a copy or its strokes and then confirmed «as drawn» keeps its origin —
 * «drawn» is the size where «as drawn» is the only thing the operator said (notCheckedNote says
 * the rest as a remark).
 */
export function howClosed(c: PieceCandidate): How {
  if (c.operatorShape || c.operatorLine?.outlineOf != null) return 'neighbour';
  if (c.operatorLine) return 'strokes';
  if (c.operatorAsDrawn) return 'drawn';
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
 * A remark said in the operator's words for one size — what is wrong and where to mend it — or
 * null when nothing of this size is named. Owner, 7 Dec: «leave the error and how to fix it»: no
 * gate code, no block names, no raw note; the raw text stays in the manifest. Only numbers the
 * note gives for this size are read (G28's carried lines, G22's share on its own line).
 */
export function remarkLine(id: string, narrowed: string): string | null {
  if (!narrowed.trim()) return null;
  if (id.startsWith('G28')) {
    let worst: { carried: number; inside: number; removed: number } | null = null;
    for (const m of narrowed.matchAll(
      /(\d+) of (\d+) internal lines carried(?: \((\d+) removed by the operator\))?/g,
    )) {
      const e = { carried: +m[1], inside: +m[2], removed: m[3] ? +m[3] : 0 };
      if (!worst || e.inside - e.carried - e.removed > worst.inside - worst.carried - worst.removed)
        worst = e;
    }
    if (worst && worst.carried + worst.removed >= worst.inside) return null;
    return worst
      ? `${worst.carried} of ${worst.inside} inner lines of this size are written to the file` +
          (worst.removed ? ` (${worst.removed} removed by you)` : '') +
          '. Mark the rest as not needed on meaning, or they are left out.'
      : 'Some inner lines of this size are not written to the file. Look at them on meaning.';
  }
  if (id.startsWith('G22')) {
    const own = [...narrowed.matchAll(/(\d+) % on its own line/g)].map((m) => +m[1]);
    const pct = own.length ? Math.min(...own) : null;
    return (
      (pct == null || pct === 0
        ? "None of this size's outline lies on its own printed line"
        : `Only ${pct} % of this size's outline lies on its own printed line`) +
      '. Show the line of this size on pieces, or write it as drawn.'
    );
  }
  return REMARK[id.split('-')[0]] ?? 'A file check did not pass on this size. Mend it on pieces.';
}

/** Each check's error in the operator's words, with where it is mended. */
const REMARK: Record<string, string> = {
  G3: "Part of this size's cut does not follow its printed line. Mend it on pieces.",
  G4: "This size's cut runs off its printed line. Mend it on pieces.",
  G5: 'Notches, drills or the grainline differ between sizes of this piece. Fix them on meaning.',
  G6: 'The seam allowance of this size is not clean. Check the allowance on meaning.',
  G8: 'This size is not larger than the size below it. Check which line is this size on pieces.',
  G12: 'The right side does not mirror the left. Check the pair on meaning.',
  G15: 'A gap the program closed does not land on a printed line, or is too long. Mend it on pieces.',
  G20: 'Another piece is drawn inside this one. Check it on pieces.',
  G21: 'This size closes through another line with nothing to show it may. Mend it on pieces.',
  G24: 'This outline holds more than one piece. Split it on pieces.',
  G25: 'This size is not in the file. Close it on pieces, or mark it not in the file.',
  G27: "This size's cut crosses or touches itself. Mend it on pieces.",
};

/**
 * «As drawn» on a size the operator also closed another way: the second label, a remark of the
 * size — the cut keeps its origin's colour, never the red of «as drawn».
 */
export function notCheckedNote(c: PieceCandidate): string | null {
  if (!c.operatorAsDrawn || howClosed(c) === 'drawn') return null;
  return "You also wrote it as drawn: which printed line is this size's was not checked.";
}

/**
 * The places the program mended on this size by itself (6f, 8 Dec: «fixes made by the program apply
 * without confirmation»): one row per mend for Check to show and undo. `undo` is the edit that takes
 * the mend back; the place is then a question on Pieces again, and the same edit with `undo: true`
 * restores the mend.
 */
export type MendRow = {
  word: string;
  witness: ProgramMend['witness'];
  /** where the fault was */
  at: PtMm;
  /** the changed stretch */
  patch: PtMm[];
  /** how far the cut moved, and the length of the changed stretch, mm */
  shiftMm: number;
  lenMm: number;
  undo: Extract<PieceEdit, { kind: 'mend-undo' }>;
};

export const WITNESS_WORD: Record<ProgramMend['witness'], string> = {
  print: 'on the print of this size',
  shape: 'off the print, on the shape of the neighbour sizes',
};

export function programMendRows(c: PieceCandidate): MendRow[] {
  return (c.programMends ?? []).map((m) => ({
    word: faultWords[m.kind],
    witness: m.witness,
    at: m.at,
    patch: m.patch,
    shiftMm: m.shiftMm,
    lenMm: m.lenMm,
    undo: { kind: 'mend-undo', seed: c.seed, rank: c.rank, fault: m.kind, at: m.at },
  }));
}

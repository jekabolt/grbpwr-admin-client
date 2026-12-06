// (iii) A line the operator declared shared by sizes of a piece (`shared-line` edit): how much of a
// size's ring it holds. The gate measures the written line the same way (gate/checks.ts
// `g4Shared`); this is the source-frame count the manifest records per size.
import type {
  ChainId,
  ChainSet,
  ManifestSharedLine,
  PieceFamily,
  PtMm,
  SharedLineState,
} from '../types';
import { PATIMPORT } from '../types';
import { SegmentIndex, dist, sampleAlong } from '../write/geom';

const linesOf = (set: ChainSet, ids: readonly ChainId[]): PtMm[][] =>
  ids
    .map((id) => set.chains[id])
    .filter((ch) => !!ch && ch.pts.length > 1)
    .map((ch) => (ch.closed ? [...ch.pts, ch.pts[0]] : ch.pts));

/**
 * The length of closed ring `outer` (mm) that lies on `declared` (within snap) and not on its own
 * `walls` — what G4 holds to the declared line instead of the size's own print.
 */
export function heldToShared(
  outer: readonly PtMm[],
  declared: readonly (readonly PtMm[])[],
  walls: readonly (readonly PtMm[])[],
  snap = PATIMPORT.snapMm,
): number {
  if (outer.length < 3 || !declared.length) return 0;
  const idx = (ls: readonly (readonly PtMm[])[]) =>
    ls.length
      ? new SegmentIndex(
          ls.map((pts) => ({ pts: [...pts], closed: false })),
          5,
        )
      : null;
  const on = idx(declared)!;
  const own = idx(walls);
  const s = sampleAlong([...outer], true, 0.5);
  const held = s.map((p) => on.nearest(p, snap) <= snap && (!own || own.nearest(p, snap) > snap));
  let mm = 0;
  for (let i = 0; i < s.length; i++) {
    const j = (i + 1) % s.length;
    if (held[i] && held[j]) mm += dist(s[i], s[j]);
  }
  return mm;
}

/**
 * The manifest's record of each shared-line edit for the pieces of one file: the piece, the line
 * keys, and per declared size the mm of its ring held to the line. Sizes the piece has no closed
 * ring for are listed with mm null.
 */
export function sharedLinesForManifest(
  lines: readonly SharedLineState[],
  identities: readonly { identity: string; seed: number }[],
  families: readonly PieceFamily[],
  set: ChainSet,
  tokenOf: (rank: number) => string | undefined,
): ManifestSharedLine[] {
  return lines.flatMap((l) => {
    const ids = identities.filter((x) => x.seed === l.seed).map((x) => x.identity);
    if (!ids.length) return [];
    const fam = families.find((f) => f.seed === l.seed);
    const declared = linesOf(set, l.chains);
    const sizes = l.ranks.flatMap((rank) => {
      const token = tokenOf(rank);
      if (!token) return [];
      const c = fam?.candidates.find((x) => x.rank === rank);
      const mm =
        c && c.outcome === 'closed' && declared.length
          ? Math.round(heldToShared(c.outer, declared, linesOf(set, c.walls)) * 10) / 10
          : null;
      return [{ token, mm }];
    });
    return [...new Set(ids)].map((identity) => ({
      identity,
      sheet: l.sheet,
      keys: [...l.keys],
      sizes,
      ...(l.stale.length ? { stale: l.stale.map((s) => s.key) } : {}),
    }));
  });
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** Off the line through `a`, `b` (mm). */
const offLine = (a: PtMm, b: PtMm) => {
  const len = dist(a, b);
  return (p: PtMm) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
};

/** A chain is straight: open, longer than `snap`, every point within `snap` of its own chord. */
export function isStraight(set: ChainSet, id: ChainId, snap = PATIMPORT.snapMm): boolean {
  const c = set.chains[id];
  if (!c || c.closed || c.pts.length < 2) return false;
  const a = c.pts[0];
  const b = c.pts[c.pts.length - 1];
  if (dist(a, b) <= snap) return false;
  const off = offLine(a, b);
  return c.pts.every((p) => off(p) <= snap);
}

/**
 * (iii) The line a click means, from the lines within the click's reach (`near`, distance to the
 * click on the drawn preview): only a straight one (b9, 6 Dec: a chain turning a corner carries
 * one size's own side — declared shared it would explain another size's cut on it). The nearest
 * straight one; within `snap` of each other's distance, the shortest. Null: nothing straight under
 * the click, nothing is declared.
 */
export function pickStraight(
  set: ChainSet,
  near: readonly { id: ChainId; d: number }[],
  snap = PATIMPORT.snapMm,
): ChainId | null {
  const ok = near.filter((n) => isStraight(set, n.id, snap));
  if (!ok.length) return null;
  const d0 = Math.min(...ok.map((n) => n.d));
  const lenOf = (id: ChainId) => {
    const p = set.chains[id].pts;
    return dist(p[0], p[p.length - 1]);
  };
  return ok
    .filter((n) => n.d <= d0 + snap)
    .sort((x, y) => lenOf(x.id) - lenOf(y.id) || x.id - y.id)[0].id;
}

/**
 * (iii) The chains of one declared line still form one straight line: some chain of them is
 * straight and every chain lies within `snap` of its line — what a click builds by construction
 * (`collinearChains`). An edit whose keys find anything else (a replayed or hand-made answer, a
 * line that changed under its key) declares nothing.
 */
export function onOneStraightLine(
  set: ChainSet,
  ids: readonly ChainId[],
  snap = PATIMPORT.snapMm,
): boolean {
  const live = ids.filter((id) => set.chains[id]?.pts.length > 1);
  if (!live.length) return false;
  return live.some((r) => {
    if (!isStraight(set, r, snap)) return false;
    const p = set.chains[r].pts;
    const off = offLine(p[0], p[p.length - 1]);
    return live.every((id) => set.chains[id].pts.every((q) => off(q) <= snap));
  });
}

/**
 * (iii) The lines one click on chain `id` declares shared (b9, 6 Dec). A shared line (a fold, the
 * centre front, a band's end) is straight, and the read cuts it into pieces of several rows: if
 * every point of the clicked chain lies within `snap` of its end-to-end chord, every chain of the
 * set lying WHOLLY within `snap` of that chord's line (carried on both ways) is taken; a chain only
 * partly on it (one turning a hem corner) is not. A chain that is not straight takes nothing (b9,
 * 6 Dec: only a straight line is declared shared). No other number than `snap`. `box` (the piece's rings) bounds what is taken, so a collinear line of
 * another piece is neither lit nor keyed — the clicked chain too: it gives the line, and is taken only
 * if it lies in the box (a short piece past a band's corner, 6 Dec). `outside` counts what it left
 * out.
 */
export function collinearChains(
  set: ChainSet,
  id: ChainId,
  box?: Box,
  snap = PATIMPORT.snapMm,
): { chains: ChainId[]; straight: boolean; outside: number } {
  if (!isStraight(set, id, snap)) return { chains: [], straight: false, outside: 0 };
  const c = set.chains[id];
  const off = offLine(c.pts[0], c.pts[c.pts.length - 1]);
  const inBox = (p: PtMm) =>
    !box ||
    (p.x >= box.minX - snap &&
      p.x <= box.maxX + snap &&
      p.y >= box.minY - snap &&
      p.y <= box.maxY + snap);
  const chains: ChainId[] = [];
  let outside = 0;
  set.chains.forEach((k, kid) => {
    if (!k || k.pts.length < 2 || k.pts.some((p) => off(p) > snap)) return;
    if (!k.pts.every(inBox)) {
      outside++;
      return;
    }
    chains.push(kid);
  });
  return { chains, straight: true, outside };
}

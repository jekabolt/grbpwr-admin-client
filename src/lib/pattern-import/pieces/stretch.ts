// pieces/ — «участок» (C), owner 7 Dec 2026: a size that does not close is built from its own found
// strokes. The program lays the strokes of size N (`printedFragments`, plus the chains the operator
// already named N with «follow this line») in order along the closed outline of a neighbouring size
// (or the grade prediction), joins them across blanks no longer than the size's own dash blanks (the
// rhythm already read: the class's recovered motif, with the dash-train tolerances), and lists what
// is left as gaps. Nothing is taken silently: the found line is a proposal the operator accepts, and
// every gap is closed by the operator — along a printed line (the program's single candidate, or a
// line the operator clicks), a straight line, a hand-drawn line, or the shape of another size. When
// the line is accepted and no gap is left, the ring is the operator's outline (`operatorCorner`);
// every stretch not on print is written as drawn (`operatorPatches`) and comes to the check step.
// The only refusal is geometry that is not an outline (it crosses itself). No threshold of its own:
// `PATIMPORT.snapMm` and `DASH_TRAIN` gap tolerances only.
import { fitStretch, localGrade, type LocalGrade } from './local-grade';
import type { GuardPage } from './guard/pdf-ink';
import { clippedGapInk } from './ink-contour/clipped-gap-ink';
import { gradedBridge } from './graded-bridge';
import { gradedCrossings } from './graded-crossings';
import { fingerprint } from '../fabrics/draft';
import { PATIMPORT } from '../types';
import type {
  ChainId,
  ChainSet,
  PieceCandidate,
  PieceEdit,
  PieceFamily,
  Sheet,
  PtMm,
  SizeRun,
} from '../types';
import { DASH_TRAIN } from '../sizes/dash-train';
import { ringDefects, simpleOuterRing, type RingDefect } from './shared-outline';
import { bboxOf, segNearest, signedArea } from './geom';
import { measureShape, type ShapeMeasure } from './shape-from';

export type FoundLineEdit = Extract<PieceEdit, { kind: 'found-line' }>;
export type StretchEdit = Extract<PieceEdit, { kind: 'stretch' }>;
export type OutlineOfEdit = Extract<PieceEdit, { kind: 'outline-of' }>;
export type StretchSource = StretchEdit['source'];

export type StretchGap = {
  /** Index in the found line: the gap after run `i`. */
  i: number;
  /** The end of the found run before the gap, and the start of the run after it. */
  from: PtMm;
  to: PtMm;
  /** Straight distance between the two ends, mm. */
  mm: number;
  /**
   * What the program proposes, drawn before the operator decides: the one printed line that runs
   * from end to end (`print`), else a straight line when the neighbour's shape is straight there.
   * None when two printed lines would do, or when the gap bends (a corner) — the operator draws it.
   */
  proposal?: {
    source: 'print' | 'straight';
    pts: PtMm[];
    chain?: ChainId;
    of?: string[];
    /**
     * The other sizes whose print the proposal runs along (6f, 7 Dec): never in a batch, never
     * applied by itself — the operator's own click on the gap only. Absent: own print or common.
     */
    foreign?: string[];
  };
  /** A proposal the ring could not take (it turned back or crossed on this stretch): not shown. */
  refused?: 'print' | 'straight';
  /** Printed lines found from end to end (0, 1 or more). */
  printed: number;
  /** The neighbour's shape is not straight across the gap: likely a corner, the operator's call. */
  bends: boolean;
  /** Corresponding local arcs of two ready sizes fitted to these printed ends. */
  grade?: LocalGrade;
  /** The operator's stretch laid on this gap, if any. */
  proof?: NonNullable<ReturnType<typeof gradedBridge>>;
  closed?: StretchEdit | (Omit<StretchEdit, 'by'> & { by: 'system' });
};

export type FoundLine = {
  seed: number;
  rank: number;
  /** The outline the strokes are ordered along: a closed size, else the grade prediction. */
  template: { rank: number | null; ring: PtMm[] };
  /** Runs of strokes joined across their own blanks, in order along the template. */
  runs: PtMm[][];
  /** The joins inside runs: straight pieces across the dash blanks (shown blue). */
  joins: PtMm[][];
  gaps: StretchGap[];
  /** A stroke this far from the end of the run before it continues the run, mm. */
  joinMm: number;
  /** Ink of the strokes kept, mm (a dash-dot line's blanks not counted). */
  foundMm: number;
  /**
   * The length of the size's line the found strokes cover, mm: the runs, the dash's own blanks
   * inside a run included — the measure to set against a perimeter (6f, 7 Dec: «43 mm of ~315 mm»
   * compared ink with a line).
   */
  lineMm: number;
  key: string;
  accepted: boolean;
  /** The strokes the line is built from (sheet mm, as read), each with its `strokeKey`. */
  strokes: { key: string; pts: PtMm[] }[];
  /** The strokes the operator took out ('stroke-out'), in the order taken. */
  out: { key: string; pts: PtMm[]; fromGrade?: true }[];
};

const len = (l: readonly PtMm[]) =>
  l.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - l[i].x, p.y - l[i].y), 0);
const d2 = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
/** The same stored point, no tolerance. */
const same = (a: PtMm, b: PtMm) => a.x === b.x && a.y === b.y;

/**
 * The longest blank of the size's own dash, with the dash-train tolerance; snap with no rhythm.
 * `declared`: with no recovered rhythm, the dash the file declares for the size (auto-mend: Leah's
 * lines carry only a declared dash; «участок» keeps reading the recovered one alone).
 */
export function ownBlankMm(
  set: Pick<ChainSet, 'classes'>,
  run: SizeRun,
  rank: number,
  declared = false,
): number {
  const size = run.sizes.find((s) => s.rank === rank);
  const cls = size && set.classes.find((c) => c.id === size.classId);
  const motif = cls?.evidence.find((e) => e.kind === 'recovered-motif');
  const dash = declared ? cls?.evidence.find((e) => e.kind === 'declared-dash') : undefined;
  const blanks =
    motif && 'motif' in motif
      ? (motif.motif as number[]).filter((_, i) => i % 2 === 1)
      : dash && 'dash' in dash
        ? (dash.dash as number[]).filter((_, i) => i % 2 === 1)
        : [];
  if (!blanks.length) return PATIMPORT.snapMm;
  const b = Math.max(...blanks);
  return b + DASH_TRAIN.gapTolMm + DASH_TRAIN.gapTolRel * b;
}

/** Arc-length frame of a closed ring: project a point to its arc position. */
function arcFrame(ring: readonly PtMm[]) {
  const n = ring.length;
  const cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i] + d2(ring[i], ring[(i + 1) % n]));
  const L = cum[n];
  const project = (p: PtMm) => {
    let best = { d: Infinity, s: 0, q: ring[0] };
    for (let i = 0; i < n; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % n];
      const h = segNearest(p, a, b);
      if (h.d < best.d) best = { d: h.d, s: cum[i] + d2(a, h.q), q: h.q };
    }
    return best;
  };
  const at = (s: number) => {
    const t = ((s % L) + L) % L;
    let i = 0;
    while (i < n - 1 && cum[i + 1] < t) i++;
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const k = cum[i + 1] - cum[i] ? (t - cum[i]) / (cum[i + 1] - cum[i]) : 0;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  };
  /** The ring from arc position s0 forward to s1 (wrapping), endpoints included. */
  const between = (s0: number, s1: number) => {
    const span = (((s1 - s0) % L) + L) % L;
    const mids: { rel: number; p: PtMm }[] = [];
    for (let k = 0; k < n; k++) {
      const rel = (((cum[k] - s0) % L) + L) % L;
      if (rel > 0 && rel < span) mids.push({ rel, p: ring[k] });
    }
    mids.sort((x, y) => x.rel - y.rel);
    return [at(s0), ...mids.map((m) => m.p), at(s0 + span)];
  };
  return { L, project, between };
}

/** The template a size's strokes are ordered along: the nearest closed size, else the prediction. */
/** The operator opened «участок» on this held size, and has not closed it again. */
export function heldOpened(c: PieceCandidate, edits: readonly PieceEdit[]): boolean {
  if (c.outcome !== 'closed' || (c.guard ?? c.cornerBase?.guard)?.status !== 'held') return false;
  const last = edits.findLast(
    (e) => e.kind === 'stretch-open' && e.seed === c.seed && e.rank === c.rank,
  );
  return !!last && !(last.kind === 'stretch-open' && last.undo);
}

export function templateOf(f: PieceFamily, c: PieceCandidate): FoundLine['template'] | undefined {
  const closed = f.candidates
    .filter((o) => o.rank !== c.rank && o.outcome === 'closed' && o.outer.length >= 3)
    .sort((a, b) => Math.abs(a.rank - c.rank) - Math.abs(b.rank - c.rank) || b.rank - a.rank);
  const ring = closed[0]?.outer ?? c.gradeHint?.pred;
  if (!ring || ring.length < 3) return undefined;
  const ccw = signedArea(ring) < 0 ? ring.slice().reverse() : ring.slice();
  return { rank: closed[0]?.rank ?? null, ring: ccw };
}

/**
 * A size that can be built here: no outline of its own yet, strokes found — or a HELD size the
 * operator opened (`stretch-open`, b9 7 Dec): closed, but the guard holds it and the operator sees
 * the outline off its own line (palto 21/72). A ready size never: no reason to re-lay a good ring.
 */
export function canAssemble(c: PieceCandidate, edits: readonly PieceEdit[] = []): boolean {
  return (
    (c.outcome !== 'closed' || heldOpened(c, edits)) &&
    !c.operatorCorner &&
    !c.operatorAbsent &&
    !c.adjacentGrade &&
    !!c.printedFragments?.length
  );
}

/**
 * The size's found line along the template. `named` are chains the operator named this size
 * («follow this line»): taken with the strokes. `chains` are the sheet's lines the program may
 * propose across a gap (one printed line from end to end).
 */
/** A stroke's name in a 'stroke-out' edit: its points as read, at 0.01 mm. */
export function strokeKey(pts: readonly PtMm[]): string {
  return fingerprint(
    JSON.stringify(pts.map((p) => [Math.round(p.x * 100), Math.round(p.y * 100)])),
  );
}

/** The stroke of the found line nearest `at` (a place the line is no ring, a click), within
 *  `maxMm`; one stroke never: the line needs one to stand on. */
export function strokeAt(
  line: FoundLine,
  at: PtMm,
  maxMm: number,
): FoundLine['strokes'][number] | undefined {
  if (line.strokes.length < 2) return undefined;
  let best: FoundLine['strokes'][number] | undefined;
  let bd = maxMm;
  for (const s of line.strokes)
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const d = segNearest(at, s.pts[i], s.pts[i + 1]).d;
      if (d <= bd) [best, bd] = [s, d];
    }
  return best;
}

/** The operator's «remove this stroke» (or, `undo`, put it back). */
export const strokeOutEdit = (line: FoundLine, stroke: string, undo?: true): PieceEdit => ({
  kind: 'stroke-out',
  seed: line.seed,
  rank: line.rank,
  stroke,
  ...(undo ? { undo } : {}),
});

/** The strokes in the template's direction, ordered by where they start, joined across the dash's
 *  own blanks into runs; the last run meets the first across the seam. */
function runsOf(
  frame: ReturnType<typeof arcFrame>,
  pieces: readonly PtMm[][],
  joinMm: number,
): { lines: PtMm[][]; joins: PtMm[][] } | undefined {
  const placed = pieces
    .filter((l) => l.length >= 2 && len(l) > 0)
    .map((l) => {
      let pts = l;
      let s0 = frame.project(pts[0]).s;
      let s1 = frame.project(pts[pts.length - 1]).s;
      const fwd = (((s1 - s0) % frame.L) + frame.L) % frame.L;
      if (fwd > frame.L / 2) {
        pts = pts.slice().reverse();
        [s0, s1] = [s1, s0];
      }
      return { pts, s0, s1: s0 + ((((s1 - s0) % frame.L) + frame.L) % frame.L) };
    })
    .sort((a, b) => a.s0 - b.s0);
  if (!placed.length) return undefined;
  const runs: { pts: PtMm[]; s1: number }[] = [];
  const joins: PtMm[][] = [];
  for (const p of placed) {
    const cur = runs[runs.length - 1];
    if (cur && p.s1 <= cur.s1) continue; // a stroke the run already covers along the template
    if (cur && d2(cur.pts[cur.pts.length - 1], p.pts[0]) <= joinMm) {
      const end = cur.pts[cur.pts.length - 1];
      if (d2(end, p.pts[0]) > 1e-6) joins.push([end, p.pts[0]]);
      cur.pts.push(...(d2(end, p.pts[0]) <= 1e-6 ? p.pts.slice(1) : p.pts));
      cur.s1 = Math.max(cur.s1, p.s1);
    } else runs.push({ pts: p.pts.slice(), s1: p.s1 });
  }
  // the last run meets the first across the seam
  if (runs.length > 1) {
    const last = runs[runs.length - 1];
    const first = runs[0];
    const end = last.pts[last.pts.length - 1];
    if (d2(end, first.pts[0]) <= joinMm) {
      if (d2(end, first.pts[0]) > 1e-6) joins.push([end, first.pts[0]]);
      first.pts = [...last.pts, ...first.pts];
      runs.pop();
    }
  }
  return { lines: runs.map((r) => r.pts), joins };
}

export function foundLine(
  f: PieceFamily,
  c: PieceCandidate,
  set: Pick<ChainSet, 'classes' | 'chains'>,
  run: SizeRun,
  edits: readonly PieceEdit[],
  pages: GuardPage[] = [],
): FoundLine | undefined {
  if (!canAssemble(c, edits)) return undefined;
  const template = templateOf(f, c);
  if (!template) return undefined;
  const frame = arcFrame(template.ring);
  // the piece's extent: the template and the size's own strokes
  const box = bboxOf([...template.ring, ...(c.printedFragments ?? []).flat()]);
  const inBox = (p: PtMm) =>
    p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
  const named = new Set<ChainId>();
  for (const e of edits) if (e.kind === 'set-wall' && e.rank === c.rank) named.add(e.chain);
  const pieces: PtMm[][] = [...(c.printedFragments ?? []).map((l) => l.slice())];
  for (const ch of set.chains)
    if (named.has(ch.id) && ch.pts.some(inBox)) pieces.push(ch.pts.slice());
  const keyed = pieces.map((pts) => ({ key: strokeKey(pts), pts }));
  const joinMm = ownBlankMm(set, run, c.rank);
  const all = runsOf(frame, pieces, joinMm);
  if (!all) return undefined;
  const legacyKey = fingerprint(
    JSON.stringify([c.seed, c.rank, template.rank, all.lines.map((l) => l.map((p) => [p.x, p.y]))]),
  );
  // A line already reviewed on an older import retains its stroke selection and gap edits.
  const legacy = edits.some(
    (e) =>
      (e.kind === 'found-line' || e.kind === 'stretch') &&
      e.seed === c.seed &&
      e.rank === c.rank &&
      e.key === legacyKey,
  );
  const grade = legacy ? [] : gradedCrossings(f, c, joinMm);
  const fromGrade = new Set(grade.map((r) => strokeKey(r.line)));
  for (const ch of set.chains) if (named.has(ch.id)) fromGrade.delete(strokeKey(ch.pts));
  const outKeys = new Set(fromGrade);
  for (const e of edits)
    if (e.kind === 'stroke-out' && e.seed === c.seed && e.rank === c.rank) {
      fromGrade.delete(e.stroke);
      if (e.undo) outKeys.delete(e.stroke);
      else outKeys.add(e.stroke);
    }
  const taken = keyed
    .filter((k) => outKeys.has(k.key))
    .map((k) => (fromGrade.has(k.key) ? { ...k, fromGrade: true as const } : k));
  const kept = keyed.filter((k) => !outKeys.has(k.key));
  const built = taken.length
    ? runsOf(
        frame,
        kept.map((k) => k.pts),
        joinMm,
      )
    : all;
  if (!built) return undefined;
  const { lines, joins } = built;
  const foundMm = Math.round(kept.reduce((a, k) => a + len(k.pts), 0));
  const lineMm = Math.round(lines.reduce((a, l) => a + len(l), 0));
  // the key names the strokes as found: taking one out keeps the acceptance and every stretch on a
  // gap it does not touch (a stretch is matched by its two ends)
  const key = grade.length
    ? fingerprint(JSON.stringify([legacyKey, grade.map((r) => [r.src, r.from, r.to])]))
    : legacyKey;
  const accepted = edits.some(
    (e) => e.kind === 'found-line' && e.seed === c.seed && e.rank === c.rank && e.key === key,
  );
  const stretches = edits.filter(
    (e): e is StretchEdit =>
      e.kind === 'stretch' && e.seed === c.seed && e.rank === c.rank && e.key === key,
  );
  const gaps: StretchGap[] = lines.map((l, i) => {
    const from = l[l.length - 1];
    const to = lines[(i + 1) % lines.length][0];
    const closed = stretches.findLast(
      (e) => d2(e.from, from) <= 1e-6 && d2(e.to, to) <= 1e-6 && !e.undo,
    );
    const lastWord = stretches.findLast((e) => d2(e.from, from) <= 1e-6 && d2(e.to, to) <= 1e-6);
    const shape = neighbourShape(frame, from, to);
    const bends = shape.some((p) => segNearest(p, from, to).d > PATIMPORT.snapMm);
    const printed = printedAcross(set.chains, from, to, joinMm, named);
    const proposal =
      printed.length === 1
        ? { source: 'print' as const, pts: printed[0].pts, chain: printed[0].chain }
        : printed.length === 0 && !bends
          ? { source: 'straight' as const, pts: [from, to] }
          : undefined;
    return {
      i,
      from,
      to,
      mm: d2(from, to),
      proposal,
      printed: printed.length,
      bends,
      ...(closed && lastWord === closed ? { closed } : {}),
    };
  });
  const out: FoundLine = {
    seed: c.seed,
    rank: c.rank,
    template,
    runs: lines,
    joins,
    gaps,
    joinMm,
    foundMm,
    lineMm,
    key,
    accepted,
    strokes: kept,
    out: taken,
  };
  // b9, 7 Dec (palto 22/72): the program proposes no stretch the ring cannot take — a printed line
  // that turns back or crosses itself, or the outline, on its own stretch. The gap stays the
  // operator's. The other open gaps are tried as straight chords, as `stretchCrosses` does.
  const takes = (g: StretchGap, pts: readonly PtMm[]) =>
    !stretchDefects(out, g, pts).some((d) => d.part.gap === g.i);
  out.gaps = gaps.map((g) =>
    !g.closed && g.proposal && !takes(g, g.proposal.pts)
      ? { ...g, proposal: undefined, refused: g.proposal.source }
      : g,
  );
  // 6f, 7 Dec (palto piece 5/72: a 40 mm gap across a corner printed once, as size 80's tail, the
  // common line and size 88's line): where nothing is proposed, one printed path of several chains
  // joined end to end within the size's own blank — only when it is the one such path and the ring
  // takes it. Never in place of a proposal already made; the operator accepts it or not.
  const whose = (id: ChainId) => {
    const cls = set.classes.find((k) => k.chains?.includes(id));
    if (cls?.role === 'common') return 'common';
    return run.sizes.find((z) => z.classId === cls?.id)?.label ?? '?';
  };
  out.gaps = out.gaps.map((g) => {
    if (g.closed || g.proposal) return g;
    // only the paths the ring takes count: one is proposed, two are «2 printed lines» (6f, (A))
    const paths = printedPaths(set.chains, g.from, g.to, joinMm, offPath(set, named)).filter((p) =>
      takes(g, p.pts),
    );
    if (paths.length !== 1) return g;
    const of = paths[0].chains.map(whose).filter((w, i, l) => w !== l[i - 1]);
    return { ...g, proposal: { source: 'print' as const, pts: paths[0].pts, of } };
  });
  // 6f, 7 Dec (palto 5/76: 269 mm of size 80's print in place of 76's own line): a printed
  // proposal on the print of ANOTHER size — one chain of its class is enough; the common line is
  // nobody's — is a kind of its own: never in a batch, never applied by itself, the operator's own
  // click on that gap only.
  const own = run.sizes.find((z) => z.rank === c.rank)?.label;
  out.gaps = out.gaps.map((g) => {
    const p = g.proposal;
    if (g.closed || p?.source !== 'print') return g;
    const sizes = (p.of ?? (p.chain != null ? [whose(p.chain)] : [])).filter(
      (w, i, l) => w !== 'common' && w !== '?' && w !== own && l.indexOf(w) === i,
    );
    return sizes.length ? { ...g, proposal: { ...p, foreign: sizes } } : g;
  });
  const transfer = localGrade(f, c);
  if (transfer)
    for (const g of out.gaps) {
      if (g.closed) continue;
      const grade = transfer(g.from, g.to);
      if (!grade || !takes(g, grade.points)) continue;
      g.grade = grade;
      if (
        !pages.length ||
        c.outcome === 'closed' ||
        c.hole ||
        stretches.some((e) => same(e.from, g.from) && same(e.to, g.to))
      )
        continue;
      const proof = gradedBridge(c, out, g, pages);
      if (!proof) continue;
      g.proof = proof;
      if (
        edits.some(
          (e) =>
            e.kind === 'system-stretch' &&
            e.seed === c.seed &&
            e.rank === c.rank &&
            e.key === proof.key,
        )
      )
        g.closed = {
          kind: 'stretch',
          seed: c.seed,
          rank: c.rank,
          key,
          from: g.from,
          to: g.to,
          pts: grade.points,
          source: 'size',
          by: 'system',
        };
    }
  return out;
}

/** The template between the two ends, moved evenly so it starts at `from` and ends at `to`. */
function neighbourShape(frame: ReturnType<typeof arcFrame>, from: PtMm, to: PtMm): PtMm[] {
  const a = frame.project(from);
  const b = frame.project(to);
  const arc = frame.between(a.s, b.s);
  return fitStretch(arc, from, to);
}

/** The shape of the size the found line is ordered along, between two ends (the last source). */
export function sizeShapeStretch(line: FoundLine, gap: Pick<StretchGap, 'from' | 'to'>): PtMm[] {
  return neighbourShape(arcFrame(line.template.ring), gap.from, gap.to);
}

/** The piece of a printed line between the points nearest two ends, or undefined. */
function sliceBetween(pts: readonly PtMm[], from: PtMm, to: PtMm) {
  const near = (p: PtMm) => {
    let best = { d: Infinity, i: 0, q: pts[0] };
    for (let i = 0; i + 1 < pts.length; i++) {
      const h = segNearest(p, pts[i], pts[i + 1]);
      if (h.d < best.d) best = { d: h.d, i, q: h.q };
    }
    return best;
  };
  const a = near(from);
  const b = near(to);
  if (a.i === b.i && d2(a.q, b.q) <= 1e-6) return undefined;
  const mid =
    a.i <= b.i
      ? pts.slice(a.i + 1, b.i + 1)
      : pts
          .slice(b.i + 1, a.i + 1)
          .slice()
          .reverse();
  return {
    pts: [from, a.q, ...mid, b.q, to].filter((p, i, l) => !i || d2(p, l[i - 1]) > 1e-6),
    dA: a.d,
    dB: b.d,
  };
}

/** Printed lines that run from one end to the other: both ends within the size's own blank. */
function printedAcross(
  chains: ChainSet['chains'],
  from: PtMm,
  to: PtMm,
  joinMm: number,
  skip: ReadonlySet<ChainId>,
) {
  const lo = { x: Math.min(from.x, to.x) - joinMm, y: Math.min(from.y, to.y) - joinMm };
  const hi = { x: Math.max(from.x, to.x) + joinMm, y: Math.max(from.y, to.y) + joinMm };
  const out: { chain: ChainId; pts: PtMm[] }[] = [];
  for (const ch of chains) {
    if (skip.has(ch.id) || ch.pts.length < 2) continue;
    if (!ch.pts.some((p) => p.x >= lo.x && p.x <= hi.x && p.y >= lo.y && p.y <= hi.y)) continue;
    const s = sliceBetween(ch.pts, from, to);
    if (!s || s.dA > joinMm || s.dB > joinMm || s.pts.length < 3) continue;
    out.push({ chain: ch.id, pts: s.pts });
  }
  return out;
}

/**
 * Chains no path may use, unless the operator named them: the ignored ones (an 'ignore' class) and
 * the ones that are nobody's print — in no size class and not the common line (6f, 7 Dec).
 */
export function offPath(
  set: Pick<ChainSet, 'classes' | 'chains'>,
  named: ReadonlySet<ChainId>,
): Set<ChainId> {
  const print = new Set<ChainId>();
  const ignored = new Set<ChainId>();
  for (const k of set.classes)
    for (const id of k.chains ?? [])
      (k.role === 'size' || k.role === 'common'
        ? print
        : k.role === 'ignore'
          ? ignored
          : null
      )?.add(id);
  const out = new Set<ChainId>();
  for (const ch of set.chains)
    if (!named.has(ch.id) && (ignored.has(ch.id) || !print.has(ch.id))) out.add(ch.id);
  return out;
}

/** At most this many printed chains in one path across a gap. */
const PATH_MAX_CHAINS = 4;

/**
 * Printed paths of two or more chains from one end of a gap to the other (6f, 7 Dec): a chain that
 * passes `from` within the size's own blank, followed to one of its ends; there a chain whose end
 * lies within the same blank, followed through; … until a chain passes `to` within the blank. The
 * class is not asked. Paths that lie on one another (the same print drawn twice) are one.
 */
export function printedPaths(
  chains: ChainSet['chains'],
  from: PtMm,
  to: PtMm,
  joinMm: number,
  skip: ReadonlySet<ChainId>,
): { chains: ChainId[]; pts: PtMm[] }[] {
  const reach = d2(from, to) + 2 * joinMm;
  const lo = { x: Math.min(from.x, to.x) - reach, y: Math.min(from.y, to.y) - reach };
  const hi = { x: Math.max(from.x, to.x) + reach, y: Math.max(from.y, to.y) + reach };
  const near = chains.filter(
    (ch) =>
      !skip.has(ch.id) &&
      ch.pts.length >= 2 &&
      d2(ch.pts[0], ch.pts[ch.pts.length - 1]) > 1e-6 &&
      ch.pts.some((p) => p.x >= lo.x && p.x <= hi.x && p.y >= lo.y && p.y <= hi.y),
  );
  const nearest = (pts: readonly PtMm[], p: PtMm) => {
    let best = { d: Infinity, i: 0, q: pts[0] };
    for (let i = 0; i + 1 < pts.length; i++) {
      const h = segNearest(p, pts[i], pts[i + 1]);
      if (h.d < best.d) best = { d: h.d, i, q: h.q };
    }
    return best;
  };
  const found: { chains: ChainId[]; pts: PtMm[] }[] = [];
  // walk on from `at` (index `i` on chain `ch`, the point `q`) towards its end `dir`
  const walk = (
    ch: (typeof near)[number],
    i: number,
    q: PtMm,
    dir: 1 | -1,
    ids: ChainId[],
    acc: PtMm[],
  ) => {
    const tail = dir === 1 ? ch.pts.slice(i + 1) : ch.pts.slice(0, i + 1).reverse();
    // does this chain reach `to` on the way? On the first chain that is a one-chain path
    // (`printedAcross`'s), not this search's: that way stops there
    const t = nearest(ch.pts, to);
    const ahead = dir === 1 ? t.i >= i : t.i <= i;
    if (t.d <= joinMm && ahead) {
      if (ids.length >= 2) {
        const mid =
          dir === 1 ? ch.pts.slice(i + 1, t.i + 1) : ch.pts.slice(t.i + 1, i + 1).reverse();
        found.push({ chains: ids, pts: [...acc, q, ...mid, t.q, to] });
      }
      return;
    }
    if (ids.length >= PATH_MAX_CHAINS) return;
    const end = tail.length ? tail[tail.length - 1] : q;
    // the joint is the next chain's end: this chain's end is dropped, else two ends a hair apart
    // turn the path back on itself there (palto 5/72: 1261's end and 1264's, 0.01 mm)
    const path = [...acc, q, ...tail].slice(0, -1);
    for (const nx of near) {
      if (ids.includes(nx.id)) continue;
      const n = nx.pts.length - 1;
      if (d2(nx.pts[0], end) <= joinMm) walk(nx, 0, nx.pts[0], 1, [...ids, nx.id], path);
      else if (d2(nx.pts[n], end) <= joinMm) walk(nx, n, nx.pts[n], -1, [...ids, nx.id], path);
    }
  };
  for (const ch of near) {
    const a = nearest(ch.pts, from);
    if (a.d > joinMm) continue;
    walk(ch, a.i, a.q, 1, [ch.id], [from]);
    walk(ch, a.i, a.q, -1, [ch.id], [from]);
  }
  // one print drawn twice is one path: every point of one within the blank of the other
  const on = (p: PtMm, pts: readonly PtMm[]) => nearest(pts, p).d <= joinMm;
  const distinct: typeof found = [];
  for (const f of found)
    if (!distinct.some((g) => f.pts.every((p) => on(p, g.pts)) && g.pts.every((p) => on(p, f.pts))))
      distinct.push({ ...f, pts: f.pts.filter((p, i, l) => !i || d2(p, l[i - 1]) > 1e-6) });
  return distinct;
}

/**
 * «Follow a printed stroke I click»: the clicked line between the two ends. Refused when an end is
 * further from the line than the size's own blank — probably the line of another size.
 */
export function clickedStretch(
  line: FoundLine,
  gap: Pick<StretchGap, 'from' | 'to'>,
  chain: { id: ChainId; pts: PtMm[] },
): { pts: PtMm[]; endsMm: [number, number] } | { error: string; endsMm?: [number, number] } {
  const s = sliceBetween(chain.pts, gap.from, gap.to);
  if (!s) return { error: 'This line does not run between your two ends.' };
  const endsMm: [number, number] = [s.dA, s.dB];
  if (Math.max(s.dA, s.dB) > line.joinMm)
    return {
      error: `This line does not come to your ends: its own blanks are ${line.joinMm.toFixed(1)} mm, your ends are ${s.dA.toFixed(1)} and ${s.dB.toFixed(1)} mm away. It is probably the line of another size.`,
      endsMm,
    };
  return { pts: s.pts, endsMm };
}

/** A hand-drawn stretch: the operator's points between the two ends, smoothed (Catmull-Rom). */
export function handStretch(from: PtMm, via: readonly PtMm[], to: PtMm): PtMm[] {
  const p = [from, ...via, to];
  if (p.length === 2) return p;
  const out: PtMm[] = [p[0]];
  for (let i = 0; i + 1 < p.length; i++) {
    const p0 = p[Math.max(0, i - 1)];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[Math.min(p.length - 1, i + 2)];
    const steps = Math.max(2, Math.ceil(d2(p1, p2)));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const w = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: w(p0.x, p1.x, p2.x, p3.x), y: w(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return out;
}

/** The ring the found line and the stretches make, once every gap is closed; else undefined. */
export function lineRing(line: FoundLine): PtMm[] | undefined {
  return lineRingParts(line)?.pts;
}

/** Which part of the found line a ring vertex comes from: a run of strokes or a gap's stretch. */
export type LinePart = { run: number; gap?: undefined } | { gap: number; run?: undefined };

function lineRingParts(line: FoundLine): { pts: PtMm[]; parts: LinePart[] } | undefined {
  if (line.gaps.some((g) => !g.closed)) return undefined;
  const ring: PtMm[] = [];
  const of: LinePart[] = [];
  line.runs.forEach((r, i) => {
    for (const p of r) {
      ring.push(p);
      of.push({ run: i });
    }
    for (const p of line.gaps[i].closed!.pts.slice(1, -1)) {
      ring.push(p);
      of.push({ gap: i });
    }
  });
  const keep = ring.map((p, i) => d2(p, ring[(i + ring.length - 1) % ring.length]) > 1e-6);
  return dropSpikes(
    ring.filter((_, i) => keep[i]),
    of.filter((_, i) => keep[i]),
  );
}

/**
 * b9, 7 Dec (palto 22/72): a vertex the path leaves and comes back from through the same stored
 * point — out and back, no area (a dash's 0.37 mm cross-stroke laid into the line) — is dropped,
 * and the repeated point with it. Exact coordinates only: a near return stays a defect.
 */
function dropSpikes(pts: PtMm[], parts: LinePart[]) {
  const p = pts.slice();
  const o = parts.slice();
  for (let i = 0; p.length >= 3 && i < p.length; ) {
    const n = p.length;
    const a = (i + n - 1) % n;
    if (!same(p[a], p[(i + 1) % n])) {
      i++;
      continue;
    }
    // drop the spike and the second copy of its foot
    const drop = [i, (i + 1) % n].sort((x, y) => y - x);
    for (const k of drop) {
      p.splice(k, 1);
      o.splice(k, 1);
    }
    i = Math.max(0, Math.min(i, p.length) - 2);
  }
  return p.length >= 3 ? { pts: p, parts: o } : undefined;
}

/** A place the closed line is not a simple ring: where, what, and which part it lies on. */
export type LineDefect = { kind: RingDefect['kind']; at: PtMm; part: LinePart };

/**
 * Why a closed line is no outline (b9, 7 Dec: «No gap left» with no ring was a dead end without a
 * word): `simpleOuterRing`'s own places, each on the run or the stretch it lies in. A crossing is
 * told by its later edge when that one is a stretch, so a stretch that crosses a run is named.
 * Empty while a gap is open, or when the ring is simple.
 */
export function lineDefects(line: FoundLine): LineDefect[] {
  const r = lineRingParts(line);
  if (!r) return [];
  // one place, one row: crossings between neighbouring edges are the same knot (palto 22/72: a
  // stroke laid out and back crosses its two neighbours twice each — four pairs, one place)
  const knots: RingDefect[] = [];
  const found = ringDefects(r.pts).sort(
    (a, b) => a.at - b.at || (a.kind === 'crosses' && b.kind === 'crosses' ? a.other - b.other : 0),
  );
  for (const d of found) {
    const k = knots.at(-1);
    if (
      d.kind === 'crosses' &&
      k?.kind === 'crosses' &&
      Math.abs(d.at - k.at) <= 1 &&
      Math.abs(d.other - k.other) <= 1
    )
      continue;
    knots.push(d);
  }
  return knots.map((d) => {
    const i = d.kind === 'crosses' && r.parts[d.other].gap != null ? d.other : d.at;
    return { kind: d.kind, at: r.pts[i], part: r.parts[i] };
  });
}

/** The defects of the ring with one gap closed by `pts` and the other open ones by straight chords. */
function stretchDefects(line: FoundLine, gap: StretchGap, pts: readonly PtMm[]): LineDefect[] {
  return lineDefects(trialLine(line, gap, pts));
}

/** The finished ring against the print, as «take the shape» measures it (condition 3). */
export function measureLine(
  ring: readonly PtMm[],
  ink: readonly (readonly PtMm[])[],
  f: PieceFamily,
  rank: number,
): ShapeMeasure {
  const others = f.candidates
    .filter((o) => o.rank !== rank && o.outcome === 'closed' && o.outer.length >= 3)
    .map((o) => ({ rank: o.rank, ring: o.outer }));
  return measureShape(ring, ink, others);
}

/**
 * «Use the outline of size M»: how far the strokes found for size N lie from M's outline — the
 * operator sees it before confirming (owner via b9: over 0.5 mm the size likely has a line of its own).
 */
export function outlineOfMeasure(c: PieceCandidate, m: PieceCandidate) {
  const pts = (c.printedFragments ?? []).flat();
  const frame = arcFrame(m.outer);
  const ds = pts.map((p) => frame.project(p).d);
  const foundMm = Math.round((c.printedFragments ?? []).reduce((a, l) => a + len(l), 0));
  const meanMm = ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : null;
  return { foundMm, meanMm };
}

/** The closed sizes of the piece another size could take the outline of. */
export function outlineSources(f: PieceFamily, c: PieceCandidate): PieceCandidate[] {
  if (c.outcome === 'closed' || c.operatorCorner || c.operatorAbsent || c.adjacentGrade) return [];
  return f.candidates.filter(
    (o) => o.rank !== c.rank && o.outcome === 'closed' && o.outer.length >= 3,
  );
}

/**
 * The operator's decisions laid on the families: a found line accepted with every gap closed
 * becomes the size's ring; an «outline of size M» copies M's ring. The last word per size holds.
 */
export function applyStretches(
  families: PieceFamily[],
  set: Pick<ChainSet, 'classes' | 'chains'> | undefined,
  run: SizeRun | undefined,
  edits: readonly PieceEdit[],
  pages: GuardPage[] = [],
  draft?: { sheet: Sheet; set: ChainSet },
): PieceFamily[] {
  if (!families.some((f) => f.candidates.some((c) => canAssemble(c, edits)))) return families;
  return families.map((f) => {
    let changed = false;
    const candidates = f.candidates.map((c) => {
      const of = edits.findLast(
        (e): e is OutlineOfEdit =>
          e.kind === 'outline-of' && e.seed === c.seed && e.rank === c.rank,
      );
      if (of && of.from != null) {
        const m = outlineSources(f, c).find((o) => o.rank === of.from);
        if (m) {
          changed = true;
          return {
            ...c,
            operatorCorner: m.outer.slice(),
            operatorPatches: [],
            ringOrigin: 'ring' as const,
            operatorLine: { outlineOf: m.rank, foundMm: 0, stretches: [] },
          };
        }
      }
      if (!set || !run) return c;
      let line = foundLine(f, c, set, run, edits, pages);
      if (!line) return c;
      // Recover ink before issuing the proof for this found line: its key includes the
      // full stroke selection. Existing accepted and operator-edited lines keep their keys.
      if (
        draft &&
        c.outcome === 'leak' &&
        line.gaps.some((g) => g.proof) &&
        !line.gaps.some((g) => g.closed) &&
        !c.operatorCorner &&
        !edits.some(
          (e) =>
            'seed' in e &&
            e.seed === c.seed &&
            'rank' in e &&
            e.rank === c.rank &&
            e.kind !== 'system-stretch',
        )
      ) {
        const size = run.sizes.find((s) => s.rank === c.rank);
        const extra =
          size &&
          clippedGapInk({ ...c, stretchLine: line }, size.label, pages, draft.sheet, draft.set);
        if (extra?.length) {
          const candidate = {
            ...c,
            printedFragments: [...(c.printedFragments ?? []), ...extra.map((r) => r.line)],
            printedFragmentSources: [...(c.printedFragmentSources ?? []), ...extra],
            draftCornerSources: extra.map((r) => r.src),
          };
          const rebuilt = foundLine(f, candidate, set, run, edits, pages);
          // Keep the bridge geometry and primary PDF sources identical across the rebuild.
          const previous = line.gaps.filter((g) => g.proof);
          if (
            rebuilt &&
            previous.every((g) =>
              rebuilt.gaps.some(
                (q) =>
                  q.proof &&
                  JSON.stringify(q.grade) === JSON.stringify(g.grade) &&
                  JSON.stringify(q.proof.sources) === JSON.stringify(g.proof!.sources),
              ),
            )
          ) {
            c = candidate;
            line = rebuilt;
          }
        }
      }
      changed = true;
      const ring = line.accepted ? lineRing(line) : undefined;
      if (!ring || !simpleOuterRing(ring)) return { ...c, stretchLine: line };
      const drawn = line.gaps.filter((g) => g.closed!.source !== 'print');
      return {
        ...c,
        stretchLine: line,
        operatorCorner: ring,
        operatorPatches: drawn.map((g) => g.closed!.pts.slice()),
        ringOrigin: 'ring' as const,
        operatorLine: {
          foundMm: line.foundMm,
          ...(line.out.some((s) => !s.fromGrade)
            ? { strokesOut: line.out.filter((s) => !s.fromGrade).length }
            : {}),
          stretches: line.gaps.map((g) => ({
            source: g.closed!.source,
            by: g.closed!.by,
            mm: Math.round(len(g.closed!.pts)),
            ...(g.closed!.of?.length ? { of: g.closed!.of.slice() } : {}),
          })),
        },
      };
    });
    return changed ? { ...f, candidates } : f;
  });
}

/** The edits that change the outline of a size here (the fill never reads them). */
export const isStretchEdit = (e: PieceEdit) =>
  e.kind === 'found-line' ||
  e.kind === 'system-stretch' ||
  e.kind === 'stretch' ||
  e.kind === 'outline-of' ||
  e.kind === 'stretch-open' ||
  e.kind === 'stroke-out';

/** Whether a gap's stretch, once laid, is still a valid outline piece (a quick self-cross test). */
export function stretchCrosses(line: FoundLine, gap: StretchGap, pts: readonly PtMm[]): boolean {
  const ring = lineRing(trialLine(line, gap, pts));
  return !ring || !simpleOuterRing(ring);
}

function trialLine(line: FoundLine, gap: Pick<StretchGap, 'i'>, pts: readonly PtMm[]): FoundLine {
  return {
    ...line,
    gaps: line.gaps.map((g) =>
      g.i === gap.i
        ? {
            ...g,
            closed: {
              kind: 'stretch',
              seed: line.seed,
              rank: line.rank,
              key: line.key,
              from: g.from,
              to: g.to,
              pts: pts.slice(),
              source: 'straight',
              by: 'operator',
            },
          }
        : g.closed
          ? g
          : {
              ...g,
              closed: {
                kind: 'stretch',
                seed: line.seed,
                rank: line.rank,
                key: line.key,
                from: g.from,
                to: g.to,
                pts: [g.from, g.to],
                source: 'straight',
                by: 'operator',
              },
            },
    ),
  };
}

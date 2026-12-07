// pieces/ — stage 3 (owner, 7 Dec 2026): "Take the shape from size M".
//
// A size whose line the program cannot find gets the grade prediction the repair already made for it
// (`gradeHint.pred`, from two anchor sizes) — as it is: not read from this size's line, not moved
// onto any print. The operator sees it checked against the print first and confirms it; nothing here
// runs by itself. Measured with the existing snap (`PATIMPORT.snapMm`), no tolerance of its own:
//   · how much of the prediction lies on some printed line, and the stretches with none under them;
//   · how much of it runs on the closed outline of ANOTHER size of the piece — the main sign of a
//     wrong prediction ("on some print" hides it). Shown only; it never blocks the confirmation.
// The stretches with no print are written as drawn (operatorPatches → GRADE_DRAWN, write/drawn.ts)
// and come to the check step as places.
import { fingerprint } from '../fabrics/draft';
import { PATIMPORT } from '../types';
import type { PieceCandidate, PieceEdit, PieceFamily, PtMm } from '../types';
import { SegGrid } from '../chains/geom';
import { bboxOf, signedArea } from './geom';

export type ShapeFromEdit = Extract<PieceEdit, { kind: 'shape-from' }>;

/** The prediction a size would take, or undefined: none made, or the size already has a cut. */
export function shapeFromPrediction(c: PieceCandidate): PtMm[] | undefined {
  const pred = c.gradeHint?.pred;
  if (!pred || pred.length < 3) return undefined;
  if (c.operatorCorner || c.adjacentGrade || c.operatorAbsent) return undefined;
  if (c.outcome === 'closed' && c.guard?.status !== 'held') return undefined;
  return pred;
}

/** The version of the prediction: a changed prediction no longer takes an earlier confirmation. */
export function shapeFromKey(c: Pick<PieceCandidate, 'seed' | 'rank'>, pred: readonly PtMm[]) {
  return fingerprint(JSON.stringify([c.seed, c.rank, pred.map((p) => [p.x, p.y])]));
}

export type ShapeMeasure = {
  lengthMm: number;
  onPrintMm: number;
  /** Stretches of the prediction with no printed line under them (sheet mm), and their length. */
  noPrint: PtMm[][];
  noPrintMm: number;
  /** Per other size of the piece: how much of the prediction runs on its closed outline. */
  onOther: { rank: number; mm: number; stretches: PtMm[][] }[];
};

/** Polylines in sheet mm, as the sheet preview keeps them: [n, x0, y0, …] runs, y up. */
export type InkPolylines = readonly (readonly PtMm[])[];

const STEP_MM = 1;

/** Points every STEP_MM along the closed ring, with the arc length at each. */
function samples(ring: readonly PtMm[]): PtMm[] {
  const out: PtMm[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(L / STEP_MM));
    for (let k = 0; k < n; k++)
      out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

function gridOf(lines: InkPolylines) {
  const grid = new SegGrid(4);
  lines.forEach((l, i) => grid.addPolyline(i, l as PtMm[]));
  return grid;
}

function near(grid: SegGrid, lines: InkPolylines, p: PtMm, r: number) {
  let hit = false;
  grid.near(p, r, (o, s) => {
    if (hit) return;
    const a = lines[o][s];
    const b = lines[o][s + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    if (Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) <= r) hit = true;
  });
  return hit;
}

/** Runs of consecutive flagged samples (across the seam) as polylines, and their total length. */
function runs(pts: readonly PtMm[], flag: readonly boolean[]) {
  const n = pts.length;
  const out: PtMm[][] = [];
  if (!n) return { out, mm: 0 };
  if (flag.every(Boolean)) return { out: [[...pts, pts[0]]], mm: n * STEP_MM };
  const start = flag.findIndex((f) => !f);
  let cur: PtMm[] | null = null;
  let mm = 0;
  for (let k = 1; k <= n; k++) {
    const i = (start + k) % n;
    if (flag[i]) {
      if (!cur) cur = [pts[(i - 1 + n) % n]];
      cur.push(pts[i]);
      mm += STEP_MM;
    } else if (cur) {
      cur.push(pts[i]);
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return { out, mm };
}

/**
 * The prediction against the print: `ink` every printed line of the sheet, `others` the closed
 * outlines of the piece's other sizes. Both in the prediction's frame (sheet mm).
 */
export function measureShape(
  pred: readonly PtMm[],
  ink: InkPolylines,
  others: readonly { rank: number; ring: readonly PtMm[] }[],
): ShapeMeasure {
  const r = PATIMPORT.snapMm;
  const pts = samples(pred);
  const inkGrid = gridOf(ink);
  const off = pts.map((p) => !near(inkGrid, ink, p, r));
  const free = runs(pts, off);
  const lengthMm = pts.length * STEP_MM;
  const onOther = others.flatMap((o) => {
    const ring = [...o.ring, o.ring[0]];
    const g = gridOf([ring]);
    const on = pts.map((p) => near(g, [ring], p, r));
    const got = runs(pts, on);
    return got.mm > 0 ? [{ rank: o.rank, mm: got.mm, stretches: got.out }] : [];
  });
  return {
    lengthMm,
    onPrintMm: lengthMm - free.mm,
    noPrint: free.out,
    noPrintMm: free.mm,
    onOther,
  };
}

/** The edit that confirms the prediction as measured, or undefined when there is none to take. */
export function shapeFromEdit(c: PieceCandidate, m: ShapeMeasure): ShapeFromEdit | undefined {
  const pred = shapeFromPrediction(c);
  if (!pred || !c.gradeHint) return undefined;
  return {
    kind: 'shape-from',
    seed: c.seed,
    rank: c.rank,
    key: shapeFromKey(c, pred),
    from: c.gradeHint.from,
    noPrint: m.noPrint,
    noPrintMm: Math.round(m.noPrintMm),
  };
}

/**
 * Each pair's latest confirmation, only while the prediction still matches its key: the prediction
 * becomes the operator's ring (a cut, operator-cut `cutOf`), the stretches with no print its
 * unconfirmed patches.
 */
export function applyShapeFrom(
  families: PieceFamily[],
  edits: readonly PieceEdit[],
): PieceFamily[] {
  const all = edits.filter((e): e is ShapeFromEdit => e.kind === 'shape-from');
  if (!all.length) return families;
  return families.map((f) => {
    let changed = false;
    const candidates = f.candidates.map((c) => {
      const e = all.findLast((x) => x.seed === c.seed && x.rank === c.rank);
      const pred = e && shapeFromPrediction(c);
      if (!e || !pred || shapeFromKey(c, pred) !== e.key) return c;
      changed = true;
      const ring = pred.slice();
      return {
        ...c,
        operatorCorner: ring,
        operatorPatches: e.noPrint.map((s) => s.slice()),
        ringOrigin: 'ring' as const,
        operatorShape: { from: e.from, key: e.key, noPrintMm: e.noPrintMm },
        ...(c.outcome === 'closed'
          ? { outer: ring, areaMm2: Math.abs(signedArea(ring)), bbox: bboxOf(ring) }
          : {}),
      };
    });
    return changed ? { ...f, candidates } : f;
  });
}

/**
 * The operator's decisions laid on the filled families (`decide` in the worker): a shape taken, a
 * size left out. The fill must lay them on even when nothing else is under review — palto, 8 Dec:
 * a file with no held / shared outline never reached `decide`, and both edits were dropped.
 */
export function hasOperatorDecision(edits: readonly PieceEdit[]): boolean {
  return edits.some(
    (e) =>
      e.kind === 'shape-from' ||
      e.kind === 'ladder' ||
      e.kind === 'absent-size' ||
      e.kind === 'as-drawn' ||
      e.kind === 'found-line' ||
      e.kind === 'stretch' ||
      e.kind === 'outline-of' ||
      e.kind === 'stretch-open' ||
      e.kind === 'stroke-out',
  );
}

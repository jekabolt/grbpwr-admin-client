import { PATIMPORT } from '../../types';
import type {
  ChainSet,
  PieceCandidate,
  PieceEdit,
  PieceFamily,
  ProgramMend,
  PtMm,
  Sheet,
  SizeRun,
} from '../../types';
import { resample, segNearest } from '../geom';
import type { GuardPage } from '../guard/pdf-ink';
import { CORNER_ARM_MM, CORNER_BAND_MM, fitLine, type Fault } from '../guard/geometry';
import { shownBase, shownBaseKind } from '../accept-outline';
import { ownBlankMm } from '../stretch';
import { CUT_TOLERANCE_MM } from '../operator-cut';
import { anchorOf, ladderPreview } from '../size-ladder';
import { previewCorner, type CornerSelection } from './corner';

/*
 * 6f, 8 Dec (owner: «fixes made by the program apply without confirmation; they may leave the
 * print if it is not critical»): a place on the outline the operator is shown (the assembly, else
 * the fill) is mended by the program itself when its ready fix — the corner window's «Use suggested
 * stroke», else the fix pinned to the nearest own stroke — passes all of:
 *  (a) the fault is gone by the same guard measure;
 *  (b) the guard finds nothing new;
 *  (c) the changed stretch is within CUT_TOLERANCE_MM of the size's own print, or, where it is
 *      further, within CUT_TOLERANCE_MM of a second witness: the shape of the neighbours (the ladder
 *      from the nearest anchors, else the size's `gradeHint`). No witness and off the print: no.
 * No new numbers. Each mend is written down (`programMends`) so Check can show and undo it; an
 * undone place (`mend-undo`) is a question to the operator again. Prints of other sizes and the
 * stretches across gaps are not mends.
 */

const len = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
const same = (f: Pick<Fault, 'kind' | 'at'>, g: Pick<Fault, 'kind' | 'at'>) =>
  f.kind === g.kind && len(f.at, g.at) <= PATIMPORT.snapMm;
const isCorner = (k: Fault['kind']) =>
  k === 'corner_miss' || k === 'corner_over' || k === 'corner_blind';

function distTo(p: PtMm, lines: readonly (readonly PtMm[])[]) {
  let best = Infinity;
  for (const l of lines) {
    if (l.length === 1) best = Math.min(best, len(p, l[0]));
    for (let i = 1; i < l.length; i++) best = Math.min(best, segNearest(p, l[i - 1], l[i]).d);
  }
  return best;
}

/**
 * The size's own print: its ink layer when the sheet has one, else the chains of its class — with
 * the blanks of its own dash: two strokes whose ends are no further apart than the size's blank
 * (`ownBlankMm`, as the stretch tool joins them) are one printed line (Leah 5/32: the fix runs along the
 * side through a 5 mm blank, 2.9 mm from the nearest ink yet on the line).
 */
export function ownPrint(
  set: Pick<ChainSet, 'classes' | 'chains' | 'printedInk'>,
  run: SizeRun,
  rank: number,
): PtMm[][] {
  const size = run.sizes.find((z) => z.rank === rank);
  if (!size) return [];
  const layer = set.printedInk?.find((l) => l.classId === size.classId);
  const ids = new Set(set.classes.find((k) => k.id === size.classId)?.chains ?? []);
  const lines = layer?.lines.length
    ? layer.lines
    : set.chains.filter((c) => ids.has(c.id)).map((c) => c.pts);
  return [...lines, ...blanks(lines, ownBlankMm(set, run, rank, true))];
}

/** The blanks between strokes: a segment between two ends of different strokes no further apart
 *  than `blank`. */
function blanks(lines: readonly PtMm[][], blank: number): PtMm[][] {
  const ends = lines.flatMap((l, i) =>
    l.length
      ? [
          { i, p: l[0] },
          { i, p: l[l.length - 1] },
        ]
      : [],
  );
  const cellOf = (p: PtMm) => `${Math.floor(p.x / blank)},${Math.floor(p.y / blank)}`;
  const grid = new Map<string, typeof ends>();
  for (const e of ends) grid.set(cellOf(e.p), [...(grid.get(cellOf(e.p)) ?? []), e]);
  const out: PtMm[][] = [];
  for (const e of ends) {
    const cx = Math.floor(e.p.x / blank);
    const cy = Math.floor(e.p.y / blank);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const o of grid.get(`${cx + dx},${cy + dy}`) ?? [])
          if (o.i > e.i && len(o.p, e.p) <= blank) out.push([e.p, o.p]);
  }
  return out;
}

/**
 * The neighbours' shape for the size, by interpolation only (6f, 8 Dec — palto 0/80: a shape carried
 * past the anchors on one side argues with a cut that lies on its print): the ladder from the nearest
 * anchor below and the nearest above, else the size's own grade prediction when its anchors bracket
 * it. With anchors on one side only there is no shape: it neither confirms nor disputes. A closed
 * ring or null.
 */
export function shapeWitness(f: PieceFamily, c: PieceCandidate): PtMm[] | null {
  const anchors = f.candidates
    .filter((z) => z.rank !== c.rank && anchorOf(z).ok)
    .map((z) => z.rank);
  const below = anchors.filter((r) => r < c.rank).sort((a, b) => b - a);
  const above = anchors.filter((r) => r > c.rank).sort((a, b) => a - b);
  const ladder =
    below.length && above.length
      ? ladderPreview(f, below[0], above[0]).rows.find(
          (r) => r.rank === c.rank && r.state === 'built',
        )?.pts
      : undefined;
  const hint = c.gradeHint;
  const bracketed =
    !!hint &&
    !hint.extrapolated &&
    Math.min(...hint.from) < c.rank &&
    Math.max(...hint.from) > c.rank;
  const pts = ladder ?? (bracketed ? hint.pred : undefined);
  return pts && pts.length >= 3 ? [...pts, pts[0]] : null;
}

/**
 * The print a corner's stretch is measured against: the own print, from the printed crossing `v` the
 * continuation of each side to where the stretch meets its print again, and each side's line as the
 * guard's corner check fits it (6f, 8 Dec — Leah 4/32: a 5.9 mm break in the side's own strokes
 * inside the check's arm is print): the own marks from 1.5 to CORNER_ARM_MM along the side within
 * CORNER_BAND_MM of the stretch's own side, fitted into a line, kept over the arm.
 */
function cornerPrint(print: PtMm[][], patch: PtMm[], v: PtMm): PtMm[][] {
  let k = 0;
  for (let i = 1; i < patch.length; i++) if (len(patch[i], v) < len(patch[k], v)) k = i;
  const sides = [patch.slice(0, k + 1).reverse(), patch.slice(k)];
  const legs = sides.flatMap((side) => {
    const on = side.find((p) => distTo(p, print) <= CUT_TOLERANCE_MM);
    return on ? [[v, on]] : [];
  });
  const marks = print.flatMap((l) => resample(l, CUT_TOLERANCE_MM / 2));
  const arms = sides.flatMap((side) => {
    const leg = resample(side, CUT_TOLERANCE_MM / 2).filter((p) => len(p, v) <= CORNER_ARM_MM);
    if (leg.length < 2) return [];
    const axis = fitLine(leg);
    const far = leg[leg.length - 1];
    const d =
      (far.x - v.x) * axis.d.x + (far.y - v.y) * axis.d.y < 0
        ? { x: -axis.d.x, y: -axis.d.y }
        : axis.d;
    const along = (m: PtMm) => (m.x - v.x) * d.x + (m.y - v.y) * d.y;
    const off = (m: PtMm) => Math.abs((m.x - axis.o.x) * d.y - (m.y - axis.o.y) * d.x);
    const own = marks.filter(
      (m) => along(m) > 1.5 && along(m) < CORNER_ARM_MM && off(m) < CORNER_BAND_MM,
    );
    if (own.length < 2) return [];
    const line = fitLine(own);
    const s = line.d.x * d.x + line.d.y * d.y < 0 ? -1 : 1;
    const at = (t: number) => ({ x: line.o.x + s * line.d.x * t, y: line.o.y + s * line.d.y * t });
    const t0 = (v.x - line.o.x) * s * line.d.x + (v.y - line.o.y) * s * line.d.y;
    return [[at(t0), at(t0 + CORNER_ARM_MM)]];
  });
  return [...print, ...legs, ...arms];
}

/**
 * The rule on one ready fix: 'print' or 'shape' (the witness it stands on) when the program applies
 * it, null when the place stays a question. `prior`: the faults before, `after`: the guard's verdict
 * on the fixed outline, `patch`: the changed stretch, `print`: the size's own print, `witness`: the
 * neighbours' shape (asked only when the stretch leaves the print).
 */
export function judgeMend(
  fault: Pick<Fault, 'kind' | 'at'>,
  prior: readonly Fault[],
  after: readonly Fault[],
  patch: readonly PtMm[],
  print: PtMm[][],
  witness: () => PtMm[] | null,
): ProgramMend['witness'] | null {
  // (a) the fault is gone; (b) nothing new
  if (after.some((g) => same(g, fault))) return null;
  if (after.some((g) => !prior.some((p) => same(p, g)))) return null;
  // (c) on the print, else on the shape where it leaves the print
  const lines = isCorner(fault.kind) ? cornerPrint(print, [...patch], fault.at) : print;
  const off = resample(patch, CUT_TOLERANCE_MM / 2).filter(
    (p) => distTo(p, lines) > CUT_TOLERANCE_MM,
  );
  if (!off.length) return 'print';
  const w = witness();
  return w && off.every((p) => distTo(p, [w]) <= CUT_TOLERANCE_MM) ? 'shape' : null;
}

/** Whether the operator took the program's mend at this place back (the last word holds). */
export function undone(
  edits: readonly PieceEdit[],
  c: PieceCandidate,
  f: Pick<Fault, 'kind' | 'at'>,
) {
  let out = false;
  for (const e of edits)
    if (
      e.kind === 'mend-undo' &&
      e.seed === c.seed &&
      e.rank === c.rank &&
      same({ kind: e.fault, at: e.at }, f)
    )
      out = !e.undo;
  return out;
}

/**
 * The program's mends on one size's shown outline, in the order of its faults, each on the outline
 * the earlier ones left. Returns the candidate with the mended outline and `programMends`, or `c`
 * itself when nothing was mended. Never on a size the operator has edited at a place or corner.
 */
export function autoMend(
  f: PieceFamily,
  c: PieceCandidate,
  sheet: Sheet,
  set: ChainSet,
  run: SizeRun,
  pages: GuardPage[],
  edits: readonly PieceEdit[],
): PieceCandidate {
  if (c.operatorCorner || c.operatorSection || c.hole) return c;
  if (edits.some((e) => e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank)) return c;
  const kind = shownBaseKind(c, undefined);
  const base = shownBase(c, undefined);
  if (!base || base.guard.status !== 'held' || (kind !== 'assembly' && kind !== 'fill')) return c;
  const baseKind = kind === 'fill' ? ('fill' as const) : undefined;
  const print = ownPrint(set, run, c.rank);
  let witness: PtMm[] | null | undefined;
  const mends: ProgramMend[] = [];
  let cur = base;
  const on = (b: typeof base): PieceCandidate =>
    baseKind === 'fill' ? { ...c, outer: b.points, guard: b.guard } : { ...c, cornerBase: b };
  for (const fault of base.guard.issues) {
    const still = cur.guard.issues.find((g) => same(g, fault));
    if (!still || undone(edits, c, still)) continue;
    const at = on(cur);
    const sel: CornerSelection = { issue: still.at, pin: still.at, handles: [], baseKind };
    let r = previewCorner(at, sheet, set, run, { ...sel, printed: true }, pages);
    if (!r.patch) {
      const own = r.own.length ? r.own : previewCorner(at, sheet, set, run, sel, pages).own;
      const pin = own.reduce<PtMm | undefined>(
        (a, p) => (!a || len(p, still.at) < len(a, still.at) ? p : a),
        undefined,
      );
      if (pin) r = previewCorner(at, sheet, set, run, { ...sel, pin }, pages);
    }
    if (!r.patch || !r.points || !r.verdict) continue;
    const by = judgeMend(still, cur.guard.issues, r.verdict.issues, r.patch, print, () =>
      witness === undefined ? (witness = shapeWitness(f, c)) : witness,
    );
    if (!by) continue;
    const ring = [...cur.points, cur.points[0]];
    const shiftMm = Math.max(
      0,
      ...resample(r.points, CUT_TOLERANCE_MM / 2, true).map((p) => distTo(p, [ring])),
    );
    let lenMm = 0;
    for (let i = 1; i < r.patch.length; i++) lenMm += len(r.patch[i - 1], r.patch[i]);
    mends.push({
      kind: still.kind,
      at: still.at,
      mm: still.mm,
      shiftMm,
      lenMm,
      witness: by,
      patch: r.patch,
    });
    cur = { points: r.points, guard: r.verdict };
  }
  if (!mends.length) return c;
  return { ...on(cur), programMends: mends };
}

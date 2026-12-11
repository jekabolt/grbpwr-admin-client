// Scratch (6f, 7 Dec): for every closed size the guard held, every fault: does the program already
// have a fix of that place (the corner window's «Use suggested stroke», previewCorner), and is the
// fix clean by the frozen guard measure + CUT_TOLERANCE_MM. No src change. Not committed.
// npx vite-node scripts/pattern-import/.guard-fix-measure.ts <snap.gz> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { readSnapshot } from './pieces-bench-lib';
import { Session } from 'lib/pattern-import/worker/session';
import { previewCorner, type CornerSelection } from 'lib/pattern-import/pieces/ink-contour/corner';
import { fitLine, type Fault } from 'lib/pattern-import/pieces/guard/geometry';
import { segNearest } from 'lib/pattern-import/pieces/geom';
import { CUT_TOLERANCE_MM } from 'lib/pattern-import/pieces/operator-cut';
import { PATIMPORT } from 'lib/pattern-import/types';
import { shownBase, shownBaseKind } from 'lib/pattern-import/pieces/accept-outline';
import { anchorOf, ladderPreview } from 'lib/pattern-import/pieces/size-ladder';
import type {
  ChainSet,
  GuardPage,
  PieceCandidate,
  PtMm,
  Sheet,
  SizeRun,
} from 'lib/pattern-import/types';

const DERIVED = ['textSeeds', 'codeHeld', 'measureHeld', 'sizeFaces', 'faces', 'pieceSession', 'pieceKey'];
const s = readSnapshot(readFileSync(process.argv[2]));
const session = Object.create(Session.prototype) as Session;
Object.assign(session, deserialize(serialize(s.fields)));
const own = session as unknown as Record<string, unknown>;
for (const k of DERIVED) own[k] = k === 'pieceKey' ? '' : null;
const out = await session.runStage('pieces', s.input, { progress: () => {}, checkCancel: () => {} });
const sheet = own.sheet as Sheet;
const set = own.wallSet as ChainSet;
const run = own.run as SizeRun;
const pages = (own.guardPages as GuardPage[] | undefined) ?? [];

const d = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
const snap = PATIMPORT.snapMm;
const labelOf = new Map(run.sizes.map((z) => [z.rank, z.label]));
const inkOf = new Map<string, PtMm[][]>();
for (const l of set.printedInk ?? []) {
  const lab = run.sizes.find((z) => z.classId === l.classId)?.label;
  if (lab) inkOf.set(lab, l.lines);
}
// 6f: the common line as a candidate of its own ('common'), from the chains of 'common' classes
const commonIds = new Set(set.classes.filter((k) => k.role === 'common').flatMap((k) => k.chains));
const commonInk = set.chains.filter((ch) => commonIds.has(ch.id)).map((ch) => ch.pts as PtMm[]);
const distTo = (p: PtMm, lines: readonly (readonly PtMm[])[]) => {
  let best = Infinity;
  for (const l of lines) {
    if (l.length === 1) best = Math.min(best, d(p, l[0]));
    for (let i = 0; i + 1 < l.length; i++) best = Math.min(best, segNearest(p, l[i], l[i + 1]).d);
  }
  return best;
};
const resample = (pts: readonly PtMm[], step: number) => {
  const o: PtMm[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const n = Math.max(1, Math.ceil(d(pts[i], pts[i + 1]) / step));
    for (let k = 0; k < n; k++)
      o.push({ x: pts[i].x + ((pts[i + 1].x - pts[i].x) * k) / n, y: pts[i].y + ((pts[i + 1].y - pts[i].y) * k) / n });
  }
  if (pts.length) o.push(pts[pts.length - 1]);
  return o;
};
const lenOf = (pts: readonly PtMm[]) => pts.slice(1).reduce((a, p, i) => a + d(p, pts[i]), 0);
const isCorner = (k: Fault['kind']) => k === 'corner_miss' || k === 'corner_over' || k === 'corner_blind';
const same = (f: Fault, g: Fault) => f.kind === g.kind && d(f.at, g.at) <= snap;

// the two printed sides at a corner, as the guard fits them: the size's own ink in a band along the
// old cut's legs; returned as rays from v (the «continuation of the two sides to the crossing»)
function legsAt(ring: PtMm[], v: PtMm, label: string): PtMm[][] {
  const n = ring.length;
  let i0 = 0;
  for (let i = 0; i < n; i++) if (d(ring[i], v) < d(ring[i0], v)) i0 = i;
  const at = (i: number) => ring[((i % n) + n) % n];
  const ink = (inkOf.get(label) ?? []).flat().filter((p) => d(p, v) < 16);
  const rays: PtMm[][] = [];
  for (const sign of [-1, 1]) {
    const leg = Array.from({ length: 24 }, (_, j) => at(i0 + sign * (5 + j)));
    const { o, d: dir } = fitLine(leg);
    const u = (leg[23].x - v.x) * dir.x + (leg[23].y - v.y) * dir.y < 0 ? { x: -dir.x, y: -dir.y } : dir;
    const band = ink.filter((m) => {
      const along = (m.x - v.x) * u.x + (m.y - v.y) * u.y;
      return along > 1.5 && along < 15 && Math.abs((m.x - o.x) * u.y - (m.y - o.y) * u.x) < 0.8;
    });
    const f = band.length >= 2 ? fitLine(band) : { o, d: u };
    const w = (f.d.x * u.x + f.d.y * u.y) < 0 ? { x: -f.d.x, y: -f.d.y } : f.d;
    rays.push([v, { x: v.x + 15 * w.x, y: v.y + 15 * w.y }]);
  }
  return rays;
}

// the same corner on a neighbour size: its guard's printed crossing there, else its sharpest cut vertex
function cornerOn(c: PieceCandidate, near: PtMm): PtMm | undefined {
  const b = shownBase(c, undefined);
  const f = (b?.guard ?? c.guard)?.issues.find((g) => isCorner(g.kind) && d(g.at, near) < 15);
  if (f) return f.at;
  const r = b?.points ?? c.outer;
  const n = r.length;
  let best: { p: PtMm; turn: number } | undefined;
  for (let i = 0; i < n; i++) {
    if (d(r[i], near) > 15) continue;
    const back = (() => { for (let j = 1; j < n; j++) { const q = r[(i - j + n) % n]; if (d(q, r[i]) >= 3) return q; } return r[i]; })();
    const fwd = (() => { for (let j = 1; j < n; j++) { const q = r[(i + j) % n]; if (d(q, r[i]) >= 3) return q; } return r[i]; })();
    const a = Math.atan2(r[i].y - back.y, r[i].x - back.x);
    const b = Math.atan2(fwd.y - r[i].y, fwd.x - r[i].x);
    let t = Math.abs(b - a);
    if (t > Math.PI) t = 2 * Math.PI - t;
    if (!best || t > best.turn) best = { p: r[i], turn: t };
  }
  return best && best.turn > Math.PI / 9 ? best.p : undefined;
}

type Row = Record<string, unknown>;
const W = 15;
const local = (pts: readonly PtMm[] | undefined, at: PtMm) =>
  pts ? resample([...pts, pts[0]], 0.5).filter((p) => d(p, at) <= W) : [];
const ladderFor = (f: (typeof out.families)[number], c: PieceCandidate, lo: number, hi: number) =>
  ladderPreview(f, lo, hi).rows.find((r) => r.rank === c.rank && r.state === 'built')?.pts;
/**
 * The shape of the neighbours at a place: the ladder from the nearest anchors below and above (or
 * the two nearest on one side), and a second pair for how far two shapes agree; the size's own
 * «shape from» prediction (gradeHint.pred) when it has one.
 */
function shapeSays(f: (typeof out.families)[number], c: PieceCandidate, label: string, at: PtMm): Row {
  const anchors = f.candidates.filter((z) => z !== c && anchorOf(z).ok).map((z) => z.rank);
  const below = anchors.filter((r) => r < c.rank).sort((a, b) => b - a);
  const above = anchors.filter((r) => r > c.rank).sort((a, b) => a - b);
  const pairs: [number, number][] = [];
  if (below[0] != null && above[0] != null) pairs.push([below[0], above[0]]);
  if (below[1] != null && above[0] != null) pairs.push([below[1], above[0]]);
  if (below[0] != null && above[1] != null) pairs.push([below[0], above[1]]);
  if (below.length >= 2 && !above.length) pairs.push([below[1], below[0]]);
  if (above.length >= 2 && !below.length) pairs.push([above[0], above[1]]);
  const preds = pairs.map((p) => ({ p, pts: ladderFor(f, c, p[0], p[1]) })).filter((x) => x.pts);
  const pred = preds[0]?.pts ?? c.gradeHint?.pred;
  const o: Row = {
    s_from: preds[0] ? preds[0].p.map((r) => labelOf.get(r)) : c.gradeHint?.pred ? 'gradeHint' : null,
  };
  const L = local(pred, at);
  if (!L.length) return { ...o, s_none: true };
  const ownInk = (inkOf.get(label) ?? []).filter((l) => l.some((q) => d(q, at) < W + 5));
  const shown = shownBase(c, undefined)?.points ?? c.outer;
  const ring = [shown.concat([shown[0]])];
  // (1)
  o.s_toCut = Number(Math.max(...L.map((p) => distTo(p, ring))).toFixed(2));
  const toOwn = L.map((p) => distTo(p, ownInk));
  // (2) every size's print near the place: which the shape is nearest to (on the points that have print)
  const cand: { lab: string; mm: number }[] = [];
  for (const [lab, lines] of [...inkOf, ['common', commonInk] as [string, PtMm[][]]]) {
    const near = lines.filter((l) => l.some((q) => d(q, at) < W + 5));
    if (!near.length) continue;
    const ds = L.map((p) => distTo(p, near)).filter((x) => x < 5);
    if (ds.length < L.length / 3) continue;
    ds.sort((a, b) => a - b);
    cand.push({ lab, mm: ds[Math.floor(ds.length / 2)] }); // median over the covered points
  }
  cand.sort((a, b) => a.mm - b.mm);
  o.s_cands = cand.slice(0, 4).map((x) => `${x.lab}:${x.mm.toFixed(2)}`);
  o.s_nearest = cand[0]?.lab ?? null;
  o.s_picksOwn = cand[0]?.lab === label;
  o.s_onCommon = cand[0]?.lab === 'common';
  o.s_second = cand[1] ? Number((cand[1].mm - cand[0].mm).toFixed(2)) : null;
  const covered = toOwn.filter((x) => x <= snap * 4);
  o.s_toOwnMedian = covered.length ? Number(covered.sort((a, b) => a - b)[Math.floor(covered.length / 2)].toFixed(2)) : null;
  o.s_toOwnMax = covered.length ? Number(Math.max(...covered).toFixed(2)) : null;
  o.s_disputes = o.s_toOwnMax != null && (o.s_toOwnMax as number) > CUT_TOLERANCE_MM;
  // (3) no own print under the shape: its length, and how far two pairs' shapes differ there
  const bare = L.filter((_, i) => toOwn[i] > snap * 4);
  o.s_bareMm = Number((bare.length * 0.5).toFixed(1));
  if (bare.length && preds[1]) {
    const other = [preds[1].pts!.concat([preds[1].pts![0]])];
    o.s_pairsSplit = Number(Math.max(...bare.map((p) => distTo(p, other))).toFixed(2));
    o.s_pair2 = preds[1].p.map((r) => labelOf.get(r));
  }
  return o;
}
const rows: Row[] = [];
const mends: Row[] = [];
const sizes: Row[] = [];
for (const f of out.families) {
  const closed = f.candidates.filter((c) => c.outcome === 'closed');
  for (const c of closed) {
    // the outline the operator is asked about (pieces-left.tsx:65): the assembly when there is one
    const base0 = shownBase(c, undefined);
    if (!base0 || base0.guard.status !== 'held') continue;
    const kind0 = shownBaseKind(c, undefined);
    const baseKind = kind0 === 'fill' ? ('fill' as const) : undefined;
    const label = labelOf.get(c.rank) ?? `#${c.rank}`;
    const value = (z: PieceCandidate) => {
      const n = Number(labelOf.get(z.rank));
      return Number.isFinite(n) ? n : z.rank;
    };
    // sequential application for «would the size's question disappear»
    let cur: PieceCandidate = c;
    let allClean = true;
    for (const fault of base0.guard.issues) {
      const row: Row = {
        piece: f.seed,
        size: label,
        kind: fault.kind,
        mm: fault.mm != null ? Number(fault.mm.toFixed(2)) : null,
        at: [Number(fault.at.x.toFixed(1)), Number(fault.at.y.toFixed(1))],
      };
      // 6f: the outline the operator is asked about vs the one the window edits by default
      row.shown = shownBaseKind(c, undefined) ?? null;
      if (c.cornerBase) {
        const g = c.cornerBase.guard.issues.find((x) => same(x, fault));
        row.asm_status = c.cornerBase.guard.status;
        row.asm_faults = c.cornerBase.guard.issues.length;
        row.asm_same = g ? (g.mm != null ? Number(g.mm.toFixed(2)) : 'yes') : 'absent';
        row.asked_not_written = !g;
      } else row.asm_status = null;
      const sel: CornerSelection = { issue: fault.at, pin: fault.at, handles: [], baseKind };
      let how = 'previewCorner printed:true (corner.ts:324 → printedSpans)';
      let r = previewCorner(c, sheet, set, run, { ...sel, printed: true }, pages);
      if (!r.patch) {
        const nearest = r.own.reduce<PtMm | undefined>((a, b) => (!a || d(b, fault.at) < d(a, fault.at) ? b : a), undefined)
          ?? previewCorner(c, sheet, set, run, sel, pages).own.reduce<PtMm | undefined>((a, b) => (!a || d(b, fault.at) < d(a, fault.at) ? b : a), undefined);
        if (nearest) {
          how = 'previewCorner pinned (corner.ts:240 cornerPatch)';
          r = previewCorner(c, sheet, set, run, { ...sel, pin: nearest }, pages);
        }
      }
      row.fix = r.patch ? how : 'none';
      row.error = r.error ?? null;
      if (r.patch && r.points && r.verdict) {
        const prior = base0.guard.issues;
        const after = r.verdict.issues;
        row.a_gone = !after.some((g) => same(g, fault));
        row.b_new = after.filter((g) => !prior.some((p) => same(p, g))).map((g) => `${g.kind}${g.mm != null ? ' ' + g.mm.toFixed(2) : ''}`);
        row.b_before_after = `${prior.length}→${after.length} ${r.verdict.status}`;
        const lines = [...(inkOf.get(label) ?? []), ...(isCorner(fault.kind) ? legsAt(base0.points, fault.at, label) : [])];
        const off = Math.max(...resample(r.patch, 0.25).map((p) => distTo(p, lines)));
        row.c_offPrint = Number(off.toFixed(2));
        row.c_within = off <= CUT_TOLERANCE_MM;
        const newS = resample(r.points, 0.5);
        const oldS = resample(base0.points, 0.5);
        const shift = Math.max(
          ...newS.map((p) => distTo(p, [base0.points.concat([base0.points[0]])])),
          ...oldS.map((p) => distTo(p, [r.points!.concat([r.points![0]])])),
        );
        row.d_shift = Number(shift.toFixed(2));
        row.d_len = Number(lenOf(r.patch).toFixed(1));
        row.clean = !!row.a_gone && !(row.b_new as string[]).length && !!row.c_within;
      } else row.clean = false;
      if (isCorner(fault.kind)) {
        const others = closed.filter((z) => z !== c).map((z) => ({ z, at: cornerOn(z, fault.at), v: value(z) })).filter((o) => o.at);
        const lo = others.filter((o) => o.v < value(c)).sort((a, b) => b.v - a.v)[0];
        const hi = others.filter((o) => o.v > value(c)).sort((a, b) => a.v - b.v)[0];
        const pair = lo && hi ? [lo, hi] : others.sort((a, b) => Math.abs(a.v - value(c)) - Math.abs(b.v - value(c))).slice(0, 2);
        if (pair.length === 2 && pair[0].v !== pair[1].v) {
          const t = (value(c) - pair[0].v) / (pair[1].v - pair[0].v);
          const pred = { x: pair[0].at!.x + (pair[1].at!.x - pair[0].at!.x) * t, y: pair[0].at!.y + (pair[1].at!.y - pair[0].at!.y) * t };
          row.w_from = pair.map((o) => labelOf.get(o.z.rank));
          row.w_pred = pred;
          row.w_pred_to_v = Number(d(pred, fault.at).toFixed(2));
          row.w_pred_to_cut = Number(distTo(pred, [base0.points.concat([base0.points[0]])]).toFixed(2));
          if (r.points) row.w_pred_to_fix = Number(distTo(pred, [r.points.concat([r.points[0]])]).toFixed(2));
        } else row.w_from = null;
      }
      // 6f (owner): what the neighbours' shape says at the place, ±15 mm
      if (['jump', 'jog', 'spur'].includes(fault.kind) || isCorner(fault.kind)) Object.assign(row, shapeSays(f, c, label, fault.at));
      rows.push(row);
    }
    // 6f, 8 Dec — the auto-mend rule, applied in order on the evolving shown outline
    const shapeRing = (() => {
      const anchors = f.candidates.filter((z) => z !== c && anchorOf(z).ok).map((z) => z.rank);
      const below = anchors.filter((r) => r < c.rank).sort((a, b) => b - a);
      const above = anchors.filter((r) => r > c.rank).sort((a, b) => a - b);
      const pair = below[0] != null && above[0] != null ? [below[0], above[0]] : below.length >= 2 ? [below[1], below[0]] : above.length >= 2 ? [above[0], above[1]] : null;
      const pts = (pair && ladderFor(f, c, pair[0], pair[1])) ?? c.gradeHint?.pred;
      return pts ? [pts.concat([pts[0]])] : null;
    })();
    for (const fault of base0.guard.issues) {
      const rr: Row = { piece: f.seed, size: label, kind: fault.kind, mm: fault.mm != null ? Number(fault.mm.toFixed(2)) : null };
      mends.push(rr);
      const curBase = shownBase(cur, undefined)!;
      const still = curBase.guard.issues.find((g) => same(g, fault));
      if (!still) { rr.result = 'gone by an earlier mend'; continue; }
      const sel: CornerSelection = { issue: still.at, pin: still.at, handles: [], baseKind };
      let r = previewCorner(cur, sheet, set, run, { ...sel, printed: true }, pages);
      let how = 'printed';
      if (!r.patch) {
        const own = r.own.length ? r.own : previewCorner(cur, sheet, set, run, sel, pages).own;
        const nearest = own.reduce<PtMm | undefined>((a, b) => (!a || d(b, still.at) < d(a, still.at) ? b : a), undefined);
        if (nearest) { how = 'pinned'; r = previewCorner(cur, sheet, set, run, { ...sel, pin: nearest }, pages); }
      }
      rr.fix = r.patch ? how : 'none';
      if (!r.patch || !r.points || !r.verdict) { rr.result = 'not applied: no fix' + (r.error ? ` (${r.error.slice(0, 50)})` : ''); continue; }
      if (r.verdict.issues.some((g) => same(g, fault))) { rr.result = 'not applied: fault not gone'; continue; }
      const added = r.verdict.issues.filter((g) => !curBase.guard.issues.some((p) => same(p, g)));
      if (added.length) { rr.result = `not applied: new fault ${added.map((g) => g.kind).join(',')}`; continue; }
      const lines = [...(inkOf.get(label) ?? []), ...(isCorner(fault.kind) ? legsAt(curBase.points, still.at, label) : [])];
      const P = resample(r.patch, 0.25);
      const offs = P.map((q) => distTo(q, lines));
      rr.offPrint = Number(Math.max(...offs).toFixed(2));
      let witness: string | null = null;
      if ((rr.offPrint as number) <= CUT_TOLERANCE_MM) witness = 'print';
      else {
        const far = P.filter((_, i) => offs[i] > CUT_TOLERANCE_MM);
        if (shapeRing) {
          rr.farToShape = Number(Math.max(...far.map((q) => distTo(q, shapeRing))).toFixed(2));
          if ((rr.farToShape as number) <= CUT_TOLERANCE_MM) witness = 'shape';
        }
        if (!witness && isCorner(fault.kind)) {
          const row = rows.find((x) => x.piece === f.seed && x.size === label && x.kind === fault.kind && (x.at as number[])[0] === Number(fault.at.x.toFixed(1)));
          const pred = row?.w_pred as PtMm | undefined;
          if (pred) {
            rr.cornerWitnessToFix = Number(distTo(pred, [r.points.concat([r.points[0]])]).toFixed(2));
            if ((rr.cornerWitnessToFix as number) <= CUT_TOLERANCE_MM) witness = 'shape';
          }
        }
        if (!witness) {
          rr.result = shapeRing || isCorner(fault.kind) ? 'not applied: beyond 0.5 from print and from shape' : 'not applied: no second witness';
          if (!shapeRing && !(rr.cornerWitnessToFix != null)) rr.result = 'not applied: no second witness';
          continue;
        }
      }
      const newS = resample(r.points, 0.5);
      rr.shift = Number(Math.max(...newS.map((q) => distTo(q, [curBase.points.concat([curBase.points[0]])]))).toFixed(2));
      rr.len = Number(lenOf(r.patch).toFixed(1));
      rr.witness = witness;
      rr.result = 'applied';
      cur = baseKind === 'fill' ? { ...cur, outer: r.points, guard: r.verdict } : { ...cur, cornerBase: { points: r.points, guard: r.verdict } };
    }
    {
    const end = shownBase(cur, undefined)?.guard.status;
    sizes.push({ piece: f.seed, size: label, base: kind0, faults: base0.guard.issues.length, applied: mends.filter((m) => m.piece === f.seed && m.size === label && m.result === 'applied').length, after: end, left: shownBase(cur, undefined)?.guard.issues.length });
    }
  }
}
writeFileSync(process.argv[3], JSON.stringify({ rows, sizes, mends }, null, 1));
const n = rows.length;
const sh = rows.filter((r) => 's_from' in r && !r.s_none);
console.log(`shape: places ${sh.length} · picks own ${sh.filter((r) => r.s_picksOwn).length} · on common ${sh.filter((r) => r.s_onCommon).length} · picks another size ${sh.filter((r) => r.s_nearest && !r.s_picksOwn && !r.s_onCommon).length} · disputes print >0.5 ${sh.filter((r) => r.s_disputes).length} · with bare stretch ${sh.filter((r) => (r.s_bareMm as number) > 0).length}`);
console.log(
  `faults ${n} · with fix ${rows.filter((r) => r.fix !== 'none').length} · clean ${rows.filter((r) => r.clean).length} · held sizes ${sizes.length}`,
);

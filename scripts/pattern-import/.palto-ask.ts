// Scratch (6f, 7 Dec): palto — (A) shape vs foreign paths; (B) 72/seed4 crossings — whose strokes; (C) 22/72 foundMm>lineMm.
import { readFileSync, writeFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { foundLine, lineDefects, lineRing } from 'lib/pattern-import/pieces/stretch';
import { anchorOf, ladderPreview } from 'lib/pattern-import/pieces/size-ladder';
import { resample } from 'lib/pattern-import/pieces/geom';
import type { ChainSet, PieceEdit, PieceFamily, PtMm, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const { chains: set } = s.fields as { chains: ChainSet };
const run = (s.fields as { sizes?: { run: SizeRun } }).sizes?.run ?? (s.fields as { run: SizeRun }).run;
const lab = (r: number) => run.sizes.find((z) => z.rank === r)?.label ?? '?';
const d = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
function distTo(p: PtMm, poly: PtMm[], closed = false) {
  let best = Infinity;
  const n = closed ? poly.length : poly.length - 1;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y));
  }
  return best;
}
const med = (xs: number[]) => { const a = xs.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : NaN; };
const r2 = (x: number) => Number(x.toFixed(2));
const roleOf = new Map<number, string[]>();
for (const k of set.classes) for (const id of k.chains) {
  const w = k.role === 'size' ? (run.sizes.find((z) => z.classId === k.id)?.label ?? `size#${k.id}`) : k.role;
  roleOf.set(id, [...(roleOf.get(id) ?? []), w]);
}
const out = await replaySnapshot(s);
const fam = (seed: number) => out.families.find((x) => x.seed === seed)!;
function prediction(f: PieceFamily, r: number) {
  const c = f.candidates.find((x) => x.rank === r)!;
  if (c.gradeHint?.pred) return { pred: c.gradeHint.pred, from: c.gradeHint.from.map(lab).join('+') + ' (gradeHint)' };
  const ok = f.candidates.filter((x) => x.rank !== r && anchorOf(x).ok).map((x) => x.rank);
  const pairs: [number, number][] = [];
  for (const a of ok) for (const b of ok) if (a < b) pairs.push([a, b]);
  pairs.sort((p, q) => {
    const br = (x: [number, number]) => (x[0] < r && r < x[1] ? 0 : 1);
    return br(p) - br(q) || (Math.abs(p[0] - r) + Math.abs(p[1] - r)) - (Math.abs(q[0] - r) + Math.abs(q[1] - r));
  });
  for (const [a, b] of pairs) {
    const row = ladderPreview(f, a, b).rows.find((x) => x.rank === r);
    if (row?.pts) return { pred: row.pts, from: `${lab(a)}+${lab(b)} (ladderPreview)` };
  }
  return null;
}
// (A)
const A: unknown[] = [];
for (const [seed, rank] of [[2, 0], [4, 0], [4, 1], [4, 2], [6, 0], [6, 1]] as const) {
  const f = fam(seed);
  const c = f.candidates.find((x) => x.rank === rank)!;
  const line = foundLine(f, c, set, run, []);
  const p = prediction(f, rank);
  for (const g of line?.gaps ?? []) {
    if (g.closed || !g.proposal?.foreign) continue;
    const path = resample(g.proposal.pts, 1);
    const row: Record<string, unknown> = { at: `${seed}/${rank} (${lab(rank)})`, gapMm: r2(g.mm), pathMm: Math.round(path.length), of: g.proposal.of ?? [g.proposal.chain], foreign: g.proposal.foreign };
    if (!p) { row.pred = 'none'; A.push(row); continue; }
    row.predFrom = p.from;
    row.predToPath_med = r2(med(path.map((q) => distTo(q, p.pred, true))));
    row.predToPath_max = r2(Math.max(...path.map((q) => distTo(q, p.pred, true))));
    for (const fl of g.proposal.foreign) {
      const fr = run.sizes.find((z) => z.label === fl)!.rank;
      const fc = f.candidates.find((x) => x.rank === fr);
      const ink = set.printedInk?.find((l) => l.classId === run.sizes.find((z) => z.label === fl)!.classId)?.lines ?? [];
      // the prediction's stretch along the path, against the foreign size's print and cut
      const along = p.pred.filter((q) => path.some((x) => d(x, q) < 15));
      const toInk = (q: PtMm) => Math.min(...ink.filter((l) => l.length > 1).map((l) => distTo(q, l)));
      row[`pathTo${fl}print_med`] = r2(med(path.map(toInk)));
      row[`predTo${fl}print_med`] = r2(med(resample(along.length > 1 ? along : p.pred, 1).filter((q) => path.some((x) => d(x, q) < 15)).map(toInk)));
      if (fc?.outer.length) row[`predTo${fl}cut_med`] = r2(med(path.map((q) => distTo(q, p.pred, true)).map((_, i) => distTo(p.pred.reduce((b, x) => (d(x, path[i]) < d(b, path[i]) ? x : b)), fc.outer, true))));
    }
    // the size's own print near the path: how far the prediction is from it (the shape's own anchor)
    const own = set.printedInk?.find((l) => l.classId === run.sizes.find((z) => z.rank === rank)!.classId)?.lines ?? [];
    const ownNear = own.flat().filter((q) => path.some((x) => d(x, q) < 15));
    row.predToOwnPrintNear_med = ownNear.length ? r2(med(ownNear.map((q) => distTo(q, p.pred, true)))) : 'no own print within 15 mm';
    A.push(row);
  }
}
writeFileSync(process.argv[3] + ".A.json", JSON.stringify(A, null, 1)); console.log("SEEDS", out.families.map((f, i) => `${i}:${f.seed}`).join(" "));
if (process.argv[4] === 'B') {
// (B) seed 4 rank 0 (72): accept every proposal (foreign too, as before), crossings — whose strokes
{
  const seed = 4, f = fam(seed), edits: PieceEdit[] = [];
  for (const c of f.candidates) {
    if (c.outcome === 'closed') continue;
    const line = foundLine(f, c, set, run, []);
    if (!line) continue;
    edits.push({ kind: 'found-line', seed, rank: c.rank, key: line.key } as PieceEdit);
    for (const g of line.gaps.filter((x) => !x.closed && x.proposal))
      edits.push({ kind: 'stretch', seed, rank: c.rank, key: line.key, from: g.from, to: g.to, pts: g.proposal!.pts, source: g.proposal!.source, by: 'program', ...(g.proposal!.chain != null ? { chain: g.proposal!.chain } : {}), ...(g.proposal!.of ? { of: g.proposal!.of } : {}) } as PieceEdit);
  }
  const s2 = { ...s, input: { ...s.input, edits: [...((s.input as { edits?: PieceEdit[] }).edits ?? []), ...edits] } } as typeof s;
  const after = await replaySnapshot(s2);
  const c = after.families.find((x) => x.seed === seed)!.candidates.find((x) => x.rank === 0)!;
  const L = c.stretchLine!;
  const defs = lineDefects(L);
  const frags = c.printedFragments ?? [];
  const chainOf = (fr: PtMm[]) => {
    let best = { id: -1, hit: 0 };
    for (const ch of set.chains) {
      const hit = fr.filter((q) => distTo(q, ch.pts) < 0.1).length / fr.length;
      if (hit > best.hit) best = { id: ch.id, hit };
    }
    return best;
  };
  const B = defs.map((df) => {
    const near = frags.map((fr, i) => ({ i, fr })).filter((x) => x.fr.length > 1 && distTo(df.at, x.fr) < 0.5);
    return {
      kind: df.kind, at: [r2(df.at.x), r2(df.at.y)], part: df.part,
      strokes: near.map((x) => { const ch = chainOf(x.fr); return { frag: x.i, mm: r2(x.fr.slice(1).reduce((a, q, k) => a + d(q, x.fr[k]), 0)), chain: ch.id, onChain: r2(ch.hit), roles: roleOf.get(ch.id) ?? ['none'] }; }),
      stretchNear: L.gaps.filter((g) => g.closed && distTo(df.at, g.closed.pts) < 0.5).map((g) => ({ mm: r2(g.mm), source: g.closed!.source })),
    };
  });
  console.log("B cut", !!c.operatorCorner, "defects", defs.length); for (const b of B) console.log("B", b.kind, JSON.stringify(b.at), JSON.stringify(b.part), b.strokes.map((x) => `${x.chain}:${x.roles.join("+")}:${x.mm}mm`).join(" "), JSON.stringify(b.stretchNear));
  writeFileSync(process.argv[3], JSON.stringify({ runs: L.runs, frags, ring: lineRing(L), defects: B, stretches: L.gaps.map((g) => g.closed?.pts ?? []) }));
}
}
// (C) every open 72: foundMm vs lineMm — where the difference goes
for (const f of out.families) {
  const c = f.candidates.find((x) => x.rank === 0);
  if (!c || c.outcome === 'closed') continue;
  const line = foundLine(f, c, set, run, []);
  if (!line) continue;
  const frags = (c.printedFragments ?? []).filter((x) => x.length > 1);
  const len = (l: PtMm[]) => l.slice(1).reduce((a, q, k) => a + d(q, l[k]), 0);
  let dup = 0;
  const kinds: Record<string, number> = {};
  for (let i = 0; i < frags.length; i++) for (let j = i + 1; j < frags.length; j++)
    if (frags[i].every((q) => distTo(q, frags[j]) < 0.05) || frags[j].every((q) => distTo(q, frags[i]) < 0.05)) {
      dup++;
      const li = len(frags[i]), lj = len(frags[j]);
      const same = Math.abs(li - lj) < 0.01;
      const end = Math.max(...frags[i].map((q) => Math.min(...frags[j].map((w) => d(q, w)))));
      kinds[same ? (end < 1e-6 ? 'equal-exact' : `equal-off(${end < 0.001 ? '<1µm' : end.toFixed(3)})`) : 'one-inside-other'] = (kinds[same ? (end < 1e-6 ? 'equal-exact' : `equal-off(${end < 0.001 ? '<1µm' : end.toFixed(3)})`) : 'one-inside-other'] ?? 0) + 1;
    }
  let onRun = 0, offRun = 0;
  for (const fr of frags) for (const q of resample(fr, 0.5)) (line.runs.some((r) => r.length > 1 && distTo(q, r) < 0.1) ? onRun++ : offRun++);
  const joinsMm = Math.round((line.joins ?? []).reduce((a: number, j: PtMm[]) => a + len(j), 0));
  console.log('C', f.seed, JSON.stringify({ foundMm: line.foundMm, lineMm: line.lineMm, joinsMm, frags: frags.length, duplicatePairs: dup, fragOnRunMm: onRun / 2, fragOffRunMm: offRun / 2, gaps: line.gaps.length, kinds }));
}

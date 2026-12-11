// Scratch: palto piece 5, size 72, the 40 mm gap — the printed line across it and the trial ring.
import { readFileSync, writeFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { foundLine, lineDefects, lineRing, ownBlankMm } from 'lib/pattern-import/pieces/stretch';
import { segNearest } from 'lib/pattern-import/pieces/geom';
import type { ChainSet, PtMm, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const { chains } = s.fields as { chains: ChainSet };
const run = (s.fields as { sizes?: { run: SizeRun } }).sizes?.run ?? (s.fields as { run: SizeRun }).run;
const out = await replaySnapshot(s);
const f = out.families.find((x) => x.seed === 4)!;
const c = f.candidates.find((x) => x.rank === 0)!;
const line = foundLine(f, c, chains, run, [])!;
const g = line.gaps.find((x) => x.mm > 5)!;
const joinMm = ownBlankMm(chains, run, 0);
const d2 = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
// stretch.ts sliceBetween / printedAcross, copied (not exported)
function slice(pts: PtMm[], from: PtMm, to: PtMm) {
  const near = (p: PtMm) => { let b = { d: Infinity, i: 0, q: pts[0] }; for (let i = 0; i + 1 < pts.length; i++) { const h = segNearest(p, pts[i], pts[i + 1]); if (h.d < b.d) b = { d: h.d, i, q: h.q }; } return b; };
  const a = near(from), b = near(to);
  if (a.i === b.i && d2(a.q, b.q) <= 1e-6) return undefined;
  const mid = a.i <= b.i ? pts.slice(a.i + 1, b.i + 1) : pts.slice(b.i + 1, a.i + 1).slice().reverse();
  return { pts: [from, a.q, ...mid, b.q, to].filter((p, i, l) => !i || d2(p, l[i - 1]) > 1e-6), dA: a.d, dB: b.d };
}
const across: { chain: number; pts: PtMm[]; dA: number; dB: number }[] = [];
for (const ch of chains.chains) {
  if (ch.pts.length < 2) continue;
  const sl = slice(ch.pts, g.from, g.to);
  if (!sl || sl.dA > joinMm || sl.dB > joinMm || sl.pts.length < 3) continue;
  across.push({ chain: ch.id, ...sl });
}
const clsOf = (id: number) => chains.classes.filter((k) => k.chains.includes(id)).map((k) => `${k.id}:${k.role}`);
const trial = { ...line, gaps: line.gaps.map((x) => (x.i === g.i ? { ...x, closed: { kind: 'stretch', seed: 4, rank: 0, key: line.key, from: x.from, to: x.to, pts: across[0].pts, source: 'print', by: 'program' } } : x)) } as typeof line;
const ring = lineRing(trial);
const defects = lineDefects(trial);
writeFileSync(process.argv[3], JSON.stringify({
  joinMm, gap: g, runs: line.runs, strokes: line.strokes.map((k) => k.pts),
  across: across.map((a) => ({ ...a, classes: clsOf(a.chain), mm: a.pts.slice(1).reduce((t, p, i) => t + d2(p, a.pts[i]), 0) })),
  ring, defects,
}));
console.log('joinMm', joinMm.toFixed(2), 'gap', g.mm.toFixed(1), 'across', across.map((a) => `${a.chain} ${clsOf(a.chain)} dA ${a.dA.toFixed(2)} dB ${a.dB.toFixed(2)} pts ${a.pts.length}`), 'defects', JSON.stringify(defects));

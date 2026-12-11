// Scratch: palto piece 5 — «участок» per open size after the ignore fix; accept every proposal.
import { readFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { applyStretches, foundLine } from 'lib/pattern-import/pieces/stretch';
import type { ChainSet, PieceEdit, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const { chains } = s.fields as { chains: ChainSet };
const run = (s.fields as { sizes?: { run: SizeRun } }).sizes?.run ?? (s.fields as { run: SizeRun }).run;
const out = await replaySnapshot(s);
const f = out.families.find((x) => x.seed === 4)!;
const per = (r: number[][] | { x: number; y: number }[]) => {
  const o = r as { x: number; y: number }[];
  return o.reduce((a, p, i) => a + Math.hypot(o[(i + 1) % o.length].x - p.x, o[(i + 1) % o.length].y - p.y), 0);
};
for (const c of f.candidates) {
  if (c.outcome === 'closed') continue;
  const line = foundLine(f, c, chains, run, []);
  if (!line) { console.log(c.rank, 'no found line'); continue; }
  const tpl = Math.round(per(line.template.ring));
  const proposals = line.gaps.filter((g) => g.proposal);
  const edits: PieceEdit[] = [
    { kind: 'found-line', seed: c.seed, rank: c.rank, key: line.key },
    ...proposals.map((g) => ({ kind: 'stretch' as const, seed: c.seed, rank: c.rank, key: line.key, from: g.from, to: g.to, pts: g.proposal!.pts, source: g.proposal!.source, by: 'program' as const, ...(g.proposal!.chain != null ? { chain: g.proposal!.chain } : {}) })),
  ];
  const after = applyStretches([f], chains, run, edits)[0].candidates.find((x) => x.rank === c.rank)!;
  const near = (g: { from: { x: number; y: number } }) => Math.hypot(g.from.x - 772, g.from.y - 1145) < 12;
  console.log(JSON.stringify({
    rank: c.rank, ink: line.foundMm, lineMm: line.lineMm, template: tpl, templateOf: line.template.rank,
    runs: line.runs.length,
    gapsN: line.gaps.length, _g: line.gaps.slice(0,0).map((g) => `${g.mm.toFixed(1)}${g.proposal ? ':' + g.proposal.source : g.refused ? ':refused-' + g.refused : g.bends ? ':corner' : ':none'}(printed ${g.printed})${near(g) ? '@772,1145' : ''}`),
    proposed: proposals.length, left: line.gaps.length - proposals.length,
    big: line.gaps.filter((g) => g.mm > 5).map((g) => ({ mm: g.mm, from: [Math.round(g.from.x), Math.round(g.from.y)], to: [Math.round(g.to.x), Math.round(g.to.y)], printedChains: (g as { printedChains?: unknown }).printedChains })),
    closesWithAll: !!after.operatorCorner, defects: after.stretchLine ? undefined : 'no line',
  }));
}

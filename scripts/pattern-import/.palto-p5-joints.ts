// Scratch: palto piece 5/72 40 mm gap — endpoints of chains 1261, 1264, 1229 and the joints.
import { readFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { foundLine, ownBlankMm } from 'lib/pattern-import/pieces/stretch';
import { segNearest } from 'lib/pattern-import/pieces/geom';
import type { ChainSet, PtMm, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const { chains } = s.fields as { chains: ChainSet };
const run = (s.fields as { sizes?: { run: SizeRun } }).sizes?.run ?? (s.fields as { run: SizeRun }).run;
const out = await replaySnapshot(s);
const f = out.families.find((x) => x.seed === 4)!;
const c = f.candidates.find((x) => x.rank === 0)!;
const line = foundLine(f, c, chains, run, [])!;
const g = line.gaps.find((x) => x.mm > 30)!;
const joinMm = ownBlankMm(chains, run, 0);
const d = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (pts: PtMm[], p: PtMm) => Math.min(...pts.slice(1).map((q, i) => segNearest(p, pts[i], q).d));
console.log('gap', g.from, g.to, 'joinMm', joinMm.toFixed(2));
const ids = [1261, 1264, 1229];
for (const id of ids) {
  const ch = chains.chains.find((x) => x.id === id)!;
  const cls = chains.classes.filter((k) => k.chains.includes(id)).map((k) => `${k.id}:${k.role}`);
  console.log(id, cls, 'n', ch.pts.length, 'ends', ch.pts[0], ch.pts[ch.pts.length - 1], 'toFrom', near(ch.pts, g.from).toFixed(2), 'toTo', near(ch.pts, g.to).toFixed(2));
}
for (const a of ids) for (const b of ids) if (a < b) {
  const A = chains.chains.find((x) => x.id === a)!.pts, B = chains.chains.find((x) => x.id === b)!.pts;
  const ea = [A[0], A[A.length - 1]], eb = [B[0], B[B.length - 1]];
  console.log(a, b, 'end-end', Math.min(...ea.flatMap((p) => eb.map((q) => d(p, q)))).toFixed(2), 'endA-onB', Math.min(...ea.map((p) => near(B, p))).toFixed(2), 'endB-onA', Math.min(...eb.map((p) => near(A, p))).toFixed(2));
}
const { printedPaths, offPath, lineDefects } = await import('lib/pattern-import/pieces/stretch');
const paths = printedPaths(chains.chains, g.from, g.to, joinMm, offPath(chains, new Set()));
const lenOf = (pts: PtMm[]) => pts.slice(1).reduce((a, p, i) => a + d(p, pts[i]), 0);
for (const p of paths) console.log('path', p.chains, 'mm', lenOf(p.pts).toFixed(1), 'pts', p.pts.length);
const p0 = paths.find((p) => p.chains.join() === '1261,1264,1229');
if (p0) {
  const trial = { ...line, gaps: line.gaps.map((x) => (x.i === g.i ? { ...x, closed: { kind: 'stretch', seed: 4, rank: 0, key: line.key, from: x.from, to: x.to, pts: p0.pts, source: 'print', by: 'program' } } : x)) } as typeof line;
  console.log('defects', JSON.stringify(lineDefects(trial).map((q) => ({ kind: q.kind, part: q.part }))).slice(0, 600));
}
{
  const { writeFileSync } = await import('node:fs');
  const trial = (pts: PtMm[]) => ({ ...line, gaps: line.gaps.map((x) => (x.i === g.i ? { ...x, closed: { kind: 'stretch', seed: 4, rank: 0, key: line.key, from: x.from, to: x.to, pts, source: 'print', by: 'program' } } : x)) }) as typeof line;
  writeFileSync(process.argv[3], JSON.stringify({ gap: g, runs: line.runs, paths: paths.map((p) => ({ ...p, defects: lineDefects(trial(p.pts)).map((q) => ({ at: q.at, gap: q.part.gap })) })) }));
}

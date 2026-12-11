// Scratch: palto piece 5 — accept every proposal of each open size's found line, replay, outcome.
import { readFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { foundLine } from 'lib/pattern-import/pieces/stretch';
import type { ChainSet, PieceEdit, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const seed = Number(process.argv[3] ?? 4);
const { chains } = s.fields as { chains: ChainSet };
const run = (s.fields as { sizes?: { run: SizeRun } }).sizes?.run ?? (s.fields as { run: SizeRun }).run;
const before = await replaySnapshot(s);
const f = before.families.find((x) => x.seed === seed)!;
const edits: PieceEdit[] = [];
for (const c of f.candidates) {
  if (c.outcome === 'closed') continue;
  const line = foundLine(f, c, chains, run, []);
  if (!line) { console.log('rank', c.rank, c.outcome, 'no found line'); continue; }
  const open = line.gaps.filter((g) => !g.closed);
  const prop = open.filter((g) => g.proposal);
  console.log('rank', c.rank, run.sizes.find((z) => z.rank === c.rank)?.label, c.outcome, 'gaps', open.length, 'proposed', prop.length, 'left', open.filter((g) => !g.proposal).map((g) => `${g.mm.toFixed(0)}mm${g.refused ? ' refused-' + g.refused : ''}`).join(' '));
  edits.push({ kind: 'found-line', seed, rank: c.rank, key: line.key } as PieceEdit);
  for (const g of prop)
    edits.push({ kind: 'stretch', seed, rank: c.rank, key: line.key, from: g.from, to: g.to, pts: g.proposal!.pts, source: g.proposal!.source, by: 'program', ...(g.proposal!.chain != null ? { chain: g.proposal!.chain } : {}), ...(g.proposal!.of ? { of: g.proposal!.of } : {}) } as PieceEdit);
}
s.input = { ...s.input, edits: [...((s.input as { edits?: PieceEdit[] }).edits ?? []), ...edits] } as typeof s.input;
const after = await replaySnapshot(s);
const f2 = after.families.find((x) => x.seed === seed)!;
for (const c of f2.candidates) {
  const was = f.candidates.find((x) => x.rank === c.rank)!;
  console.log('AFTER', run.sizes.find((z) => z.rank === c.rank)?.label, was.outcome, '-> cut', !!c.operatorCorner, 'accepted', c.stretchLine?.accepted ?? '-', 'open', c.stretchLine?.gaps.filter((g) => !g.closed).length ?? '-', 'stretches', JSON.stringify(c.operatorLine?.stretches?.map((x) => [x.source, x.mm, x.of]) ?? null).slice(0, 200));
}
{
  const { writeFileSync } = await import('node:fs');
  const { lineDefects, lineRing } = await import('lib/pattern-import/pieces/stretch');
  const dump = f2.candidates.filter((c) => c.stretchLine).map((c) => ({
    rank: c.rank, label: run.sizes.find((z) => z.rank === c.rank)?.label,
    runs: c.stretchLine!.runs, stretches: c.stretchLine!.gaps.map((g) => ({ gap: g.mm, pts: g.closed?.pts ?? [] })),
    ring: lineRing(c.stretchLine!), defects: lineDefects(c.stretchLine!).map((d) => ({ kind: d.kind, at: d.at, part: d.part })),
  }));
  writeFileSync(process.argv[4], JSON.stringify(dump));
}

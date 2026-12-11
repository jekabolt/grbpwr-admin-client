// Scratch: per open size with a found line, every gap and what the program proposes.
import { readFileSync, writeFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { foundLine } from 'lib/pattern-import/pieces/stretch';
import type { ChainSet, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const { chains } = s.fields as { chains: ChainSet };
const run = (s.fields as { sizes?: { run: SizeRun } }).sizes?.run ?? (s.fields as { run: SizeRun }).run;
const out = await replaySnapshot(s);
const gaps: Record<string, string> = {};
for (const f of out.families)
  for (const c of f.candidates) {
    if (c.outcome === 'closed') continue;
    const line = foundLine(f, c, chains, run, []);
    if (!line) continue;
    for (const g of line.gaps) {
      const p = g.proposal as { source: string; pts: { x: number; y: number }[]; of?: string[]; foreign?: string[]; chain?: number } | undefined;
      gaps[`${f.seed}/${c.rank}/${g.from.x.toFixed(2)},${g.from.y.toFixed(2)}`] = p
        ? `${p.foreign ? 'FOREIGN{' + p.foreign.join(',') + '}' + (p.chain != null ? 'single' : 'multi') + ' ' : ''}${p.source}${p.of ? '[' + p.of.join(',') + ']' : ''}:${p.pts.length}:${p.pts.map((q) => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join(';').slice(0, 200)}`
        : `none${g.refused ? ':refused-' + g.refused : ''}:${g.mm.toFixed(1)}`;
    }
  }
writeFileSync(process.argv[3], JSON.stringify(gaps));
console.log('gaps', Object.keys(gaps).length);

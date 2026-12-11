// Scratch: per open size, the strokes «участок» is offered (printedFragments) — count and ink mm.
import { readFileSync, writeFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
const s = readSnapshot(readFileSync(process.argv[2]));
const out = await replaySnapshot(s);
const len = (l: { x: number; y: number }[]) => l.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - l[i].x, p.y - l[i].y), 0);
const rows: Record<string, { n: number; mm: number; keys: string[] }> = {};
for (const f of out.families)
  for (const c of f.candidates) {
    const fr = c.printedFragments ?? [];
    if (!fr.length) continue;
    rows[`${f.seed}/${c.rank}`] = { n: fr.length, mm: Math.round(fr.reduce((a, l) => a + len(l), 0) * 10) / 10, keys: fr.map((l) => l.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(';')) };
  }
writeFileSync(process.argv[3], JSON.stringify(rows));
console.log('rows', Object.keys(rows).length);

// Scratch: held shown outlines and the program's mends after a replay
import { readFileSync, writeFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { shownBase, shownBaseKind } from 'lib/pattern-import/pieces/accept-outline';
import type { SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const run = (s.fields as { sizes?: { run: SizeRun } }).sizes?.run ?? (s.fields as { run: SizeRun }).run;
const lab = (r: number) => run.sizes.find((z) => z.rank === r)?.label;
const out = await replaySnapshot(s);
let held = 0, faults = 0;
const mends: unknown[] = [];
for (const f of out.families) for (const c of f.candidates) {
  const b = shownBase(c, undefined);
  if (b?.guard.status === 'held') { held++; faults += b.guard.issues.length; console.log('HELD', f.seed, lab(c.rank), shownBaseKind(c, undefined), b.guard.issues.map((i) => i.kind + (i.mm != null ? ' ' + i.mm.toFixed(2) : '')).join(', ')); }
  for (const m of c.programMends ?? []) mends.push({ seed: f.seed, size: lab(c.rank), status: c.guard?.status, operatorCorner: !!c.operatorCorner, kind: m.kind, mm: m.mm && +m.mm.toFixed(2), witness: m.witness, shiftMm: +m.shiftMm.toFixed(2), lenMm: +m.lenMm.toFixed(1), at: [+m.at.x.toFixed(1), +m.at.y.toFixed(1)] });
}
console.log('TOTAL held', held, 'faults', faults, 'mends', mends.length);
for (const m of mends) console.log('MEND', JSON.stringify(m));
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ held, faults, mends }));

import { readFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { waitsForOperator, shownBase, shownBaseKind } from 'lib/pattern-import/pieces/accept-outline';
const s = readSnapshot(readFileSync(process.argv[2]));
const out = await replaySnapshot(s);
for (const f of out.families) {
  const w = f.candidates.filter((c) => waitsForOperator(c, f));
  const why: Record<string, number> = {};
  for (const c of w) { const k = `${c.outcome}/${c.guard?.status ?? '-'}/${shownBaseKind(c, undefined) ?? '-'}/${shownBase(c, undefined)?.guard.status ?? '-'}/${c.programMends?.length ? 'mended' : ''}`; why[k] = (why[k] ?? 0) + 1; }
  console.log('LEFT', f.seed, `${w.length} of ${f.candidates.length}`, JSON.stringify(why));
}

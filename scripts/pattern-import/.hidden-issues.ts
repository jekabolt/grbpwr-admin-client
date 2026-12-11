// Scratch: first calc — sizes whose outlines carry guard issues while the Pieces list does not show them.
import { readFileSync, writeFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
import { waitsForOperator, shownBaseKind } from 'lib/pattern-import/pieces/accept-outline';
const s = readSnapshot(readFileSync(process.argv[2]));
const out = await replaySnapshot(s);
const rows: unknown[] = [];
for (const f of out.families) {
  const tally: Record<string, number> = {};
  for (const c of f.candidates) {
    const w = waitsForOperator(c, f);
    const iss = (b?: { guard?: { status: string; issues: { kind: string; mm?: number }[] } }) =>
      b?.guard ? `${b.guard.status}:${b.guard.issues.map((i) => i.kind + (i.mm != null ? i.mm.toFixed(1) : '')).join('+')}` : '-';
    const own = c.guard?.issues.length ?? 0, asm = c.cornerBase?.guard.issues.length ?? 0;
    const key = `${c.operatorAbsent ? "ABSENT " : ""}${w ? 'LISTED' : 'hidden'} ${c.outcome} guard=${c.guard?.status ?? '-'} shown=${shownBaseKind(c, undefined) ?? '-'} ${own || asm ? 'ISSUES' : 'clean'}${c.programMends?.length ? ' mended' : ''}`;
    tally[key] = (tally[key] ?? 0) + 1;
    if (own || asm) rows.push({ seed: f.seed, rank: c.rank, listed: w, outcome: c.outcome, guard: iss(c as never), assembly: iss(c.cornerBase as never), shown: shownBaseKind(c, undefined) ?? null, mends: c.programMends?.length ?? 0, issues: c.guard?.issues, asmIssues: c.cornerBase?.guard.issues });
  }
  console.log('PIECE', f.seed, JSON.stringify(tally));
}
for (const r of rows) console.log('ROW', JSON.stringify(r).slice(0, 400));
writeFileSync(process.argv[3], JSON.stringify(rows));

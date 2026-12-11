// @ts-nocheck
// Scratch: every guard remark left on any outline of a saved run (shown or not) + program mends, as place rows
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
const d = deserialize(readFileSync(process.argv[2]));
const { out, run } = d;
const lab = (r) => run.sizes.find((z) => z.rank === r)?.label ?? '?' + r;
const rows = [];
for (const f of out.families) for (const c of f.candidates) {
  const add = (where, i) => rows.push({ check: where + ':' + i.kind, block: `s${f.seed}_${lab(c.rank)}`, located: true, seed: f.seed, rank: c.rank, size: lab(c.rank), at: [+i.at.x.toFixed(1), +i.at.y.toFixed(1)], mm: i.mm ?? null, own: null, other: null, otherSize: null, guard: c.guard?.status ?? null, src: c.contourSource ?? (c.adjacentGrade ? 'derived' : 'fill'), mends: c.programMends?.length ?? 0 });
  for (const i of c.guard?.issues ?? []) add('guard', i);
  for (const i of c.cornerBase?.guard?.issues ?? []) add('asm', i);
  for (const i of c.adjacentGrade?.guard?.issues ?? []) add('derived', i);
  for (const m of c.programMends ?? []) add('MEND-' + m.witness, m);
}
writeFileSync(process.argv[3], JSON.stringify(rows));
for (const r of rows) console.log(r.check, r.block, r.at, r.mm?.toFixed?.(2) ?? '', r.src, r.guard);

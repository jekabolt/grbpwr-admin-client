// Scratch: from a saved replay — what waits for the operator and why. argv: out.v8
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { shownBase, shownBaseKind, waitsForOperator } from 'lib/pattern-import/pieces/accept-outline';
import type { PieceFamily, SizeRun } from 'lib/pattern-import/types';
const d = deserialize(readFileSync(process.argv[2])) as { out: { families: PieceFamily[] }; run: SizeRun };
const lab = (r: number) => d.run.sizes.find((z) => z.rank === r)?.label ?? '?' + r;
const tally: Record<string, number> = {};
const kinds: Record<string, number> = {};
for (const f of d.out.families) {
  const row: string[] = [];
  for (const c of f.candidates) {
    const w = waitsForOperator(c, f);
    const b = shownBase(c, undefined);
    const k = `${w ? 'WAITS' : 'ok'} ${c.outcome} guard=${c.guard?.status ?? '-'} shown=${shownBaseKind(c, undefined) ?? '-'}${c.programMends?.length ? ' mended' : ''}${c.operatorCorner ? ' opCorner' : ''}`;
    tally[k] = (tally[k] ?? 0) + 1;
    if (w) {
      const iss = (b?.guard.issues ?? c.guard?.issues ?? []).map((i) => i.kind + (i.mm != null ? i.mm.toFixed(2) : '') + `@${i.at.x.toFixed(0)},${i.at.y.toFixed(0)}`);
      for (const i of b?.guard.issues ?? c.guard?.issues ?? []) kinds[i.kind] = (kinds[i.kind] ?? 0) + 1;
      row.push(`${lab(c.rank)}[${c.outcome}/${shownBaseKind(c, undefined) ?? '-'}${c.cornerBase ? ' asm=' + c.cornerBase.guard.status : ''}: ${iss.join(' ')}]`);
    }
  }
  console.log('PIECE', f.seed, (f as { label?: string }).label ?? '', 'n', f.candidates.length, row.length ? '\n   ' + row.join('\n   ') : 'all ok');
}
console.log(JSON.stringify(tally, null, 1));
console.log('fault kinds among waiting', JSON.stringify(kinds));

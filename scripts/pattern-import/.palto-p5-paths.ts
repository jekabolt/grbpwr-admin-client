import { readFileSync } from 'node:fs';
import { readSnapshot } from './pieces-bench-lib';
import type { ChainSet, Sheet } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const { chains, sheet } = s.fields as { chains: ChainSet; sheet: Sheet };
const clsOf = new Map<number, number[]>();
for (const c of chains.classes) for (const id of c.chains) clsOf.set(id, [...(clsOf.get(id) ?? []), c.id]);
const byPath = new Map<number, Set<number>>();
for (const ch of chains.chains) for (const r of ch.ranges) for (const k of clsOf.get(ch.id) ?? []) byPath.set(r.path, (byPath.get(r.path) ?? new Set()).add(k));
for (const id of [1234, 1236, 1245, 1261]) {
  const ch = chains.chains.find((c) => c.id === id)!;
  const rows = ch.ranges.map((r) => {
    const p = sheet.paths.find((x) => x.id === r.path)!;
    const pts = p.pts.slice(r.from, r.to + 1);
    const y = pts.map((q) => q.y);
    return `${r.path}[${[...(byPath.get(r.path) ?? [])].join('/')}${p.printedSize ? ' ps=' + p.printedSize : ''}${sheet.styles[p.style]?.dash?.length ? ' dash' : ''}] y${Math.round(Math.min(...y))}-${Math.round(Math.max(...y))}`;
  });
  console.log(id, 'classes', clsOf.get(id), 'ranges', ch.ranges.length);
  console.log('  ', [...new Set(rows)].slice(0, 40).join(' | '));
}
console.log('classes', chains.classes.map((c) => `${c.id}:${c.role}`).join(' '));

// Scratch: which chains of one size class cover the same path segments (palto 72)
import { readFileSync } from 'node:fs';
import { readSnapshot } from './pieces-bench-lib';
import type { ChainSet, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const { chains: set } = s.fields as { chains: ChainSet };
const run = (s.fields as { sizes?: { run: SizeRun } }).sizes?.run ?? (s.fields as { run: SizeRun }).run;
const ignored = new Set(set.classes.filter((k) => k.role === 'ignore').flatMap((k) => k.chains));
for (const z of run.sizes) {
  const cls = set.classes.find((k) => k.id === z.classId);
  if (!cls) continue;
  const seg = new Map<string, number[]>();
  for (const id of cls.chains) {
    const ch = set.chains.find((c) => c.id === id);
    for (const r of ch?.ranges ?? []) for (let i = r.from; i < r.to; i++) { const k = `${r.path}:${i}`; seg.set(k, [...(seg.get(k) ?? []), id]); }
  }
  const dup = [...seg].filter(([, ids]) => ids.length > 1);
  const pairs = new Map<string, number>();
  for (const [, ids] of dup) { const k = [...new Set(ids)].join('+') + (new Set(ids).size < ids.length ? '(self)' : ''); pairs.set(k, (pairs.get(k) ?? 0) + 1); }
  const top = [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k}${k.split('+').some((x) => ignored.has(Number(x.replace('(self)', '')))) ? '[ign]' : ''}:${n}`);
  const multi = cls.chains.filter((id) => set.classes.filter((k) => k.chains.includes(id)).length > 1);
  console.log(z.label, 'chains', cls.chains.length, 'segments twice+', dup.length, top.join(' '), '| chains also in another class', multi.length, multi.slice(0, 8).map((id) => `${id}:${set.classes.filter((k) => k.chains.includes(id)).map((k) => k.role + k.id).join('/')}`).join(' '));
}
{
  const sheet = (s.fields as { sheet?: { paths: { id: number; pts: { x: number; y: number }[]; src: { file: string; page: number; op: number; sub?: number } }[] } }).sheet;
  if (!sheet) console.log('no sheet in fields', Object.keys(s.fields as object).join(','));
  else for (const z of run.sizes) {
    const cls = set.classes.find((k) => k.id === z.classId)!;
    const ids = new Set(cls.chains.flatMap((id) => set.chains.find((c) => c.id === id)?.ranges.map((r) => r.path) ?? []));
    const byGeo = new Map<string, number[]>();
    for (const p of sheet.paths) if (ids.has(p.id)) { const k = p.pts.map((q) => q.x.toFixed(2) + ',' + q.y.toFixed(2)).join(';'); byGeo.set(k, [...(byGeo.get(k) ?? []), p.id]); }
    const twins = [...byGeo.values()].filter((v) => v.length > 1);
    const ex = twins[0]?.map((id) => { const p = sheet.paths.find((q) => q.id === id)!; return `${id}@${p.src.page}/op${p.src.op}/sub${p.src.sub}`; });
    // and twin geometry where only one of the pair is in the class (other size / ignore)
    console.log('PDF', z.label, 'paths', ids.size, 'same-geometry groups', twins.length, 'paths in them', twins.flat().length, 'e.g.', JSON.stringify(ex));
  }
}

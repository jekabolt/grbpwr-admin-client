// @ts-nocheck
// Scratch: classify every located gate place of a saved offline gate run against the raw print.
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { segNearest } from 'lib/pattern-import/pieces/geom';
const d = deserialize(readFileSync(process.argv[2]));
const { out, set, run, audit } = d;
const lab = (r) => run.sizes.find((z) => z.rank === r)?.label ?? '?' + r;
const classOf = (r) => run.sizes.find((z) => z.rank === r)?.classId;
const inkOf = new Map((set.printedInk ?? []).map((l) => [l.classId, l.lines]));
const sizeClass = new Set(run.sizes.map((z) => z.classId));
// grid over ink per class for speed
function index(lines) {
  const g = new Map();
  const put = (k, v) => { let a = g.get(k); if (!a) g.set(k, (a = [])); a.push(v); };
  for (const l of lines) {
    if (l.length === 1) put(Math.floor(l[0].x / 8) + ',' + Math.floor(l[0].y / 8), [l[0], l[0]]);
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4));
      const seen = new Set();
      for (let j = 0; j <= n; j++) {
        const k = Math.floor((a.x + ((b.x - a.x) * j) / n) / 8) + ',' + Math.floor((a.y + ((b.y - a.y) * j) / n) / 8);
        if (!seen.has(k)) { seen.add(k); put(k, [a, b]); }
      }
    }
  }
  return (p, r = 16) => {
    let best = Infinity;
    const R = Math.ceil(r / 8);
    const cx = Math.floor(p.x / 8), cy = Math.floor(p.y / 8);
    for (let x = cx - R; x <= cx + R; x++) for (let y = cy - R; y <= cy + R; y++)
      for (const [a, b] of g.get(x + ',' + y) ?? []) best = Math.min(best, segNearest(p, a, b).d);
    return best;
  };
}
const inkIdx = new Map([...inkOf].map(([k, v]) => [k, index(v)]));
const chainIdxOfClass = new Map(set.classes.map((c) => [c.id, index(c.chains.map((id) => set.chains[id]?.pts ?? []).filter((p) => p.length))]));
const roleOf = new Map(set.classes.map((c) => [c.id, c.role]));
const rows = [];
for (const s of audit.scopes) for (const c of s.checks) for (const p of c.places ?? []) {
  const b = s.blocks.find((x) => x.block === p.block);
  if (!p.sheet || !b || b.seed == null) { rows.push({ check: c.id, block: p.block, located: false }); continue; }
  const at = Array.isArray(p.sheet) ? { x: p.sheet[0], y: p.sheet[1] } : p.sheet;
  const fam = out.families.find((f) => f.seed === b.seed);
  const cand = fam?.candidates.find((x) => x.rank === b.rank);
  const cls = classOf(b.rank);
  const own = inkIdx.get(cls)?.(at) ?? Infinity;
  let other = Infinity, otherRank = null;
  for (const z of run.sizes) if (z.classId !== cls) { const v = inkIdx.get(z.classId)?.(at) ?? Infinity; if (v < other) { other = v; otherRank = z.rank; } }
  const ownChain = chainIdxOfClass.get(cls)?.(at) ?? Infinity;
  let common = Infinity;
  for (const k of set.classes) if (k.role === 'common') common = Math.min(common, chainIdxOfClass.get(k.id)(at));
  const wallIdx = index((cand?.walls ?? []).map((id) => set.chains[id]?.pts ?? []).filter((q) => q.length));
  rows.push({
    check: c.id, block: p.block, located: true, seed: b.seed, rank: b.rank, size: lab(b.rank), at: [+at.x.toFixed(1), +at.y.toFixed(1)], mm: p.mm ?? null, what: p.what,
    fromSel: p.fromSelectedMm == null ? null : +p.fromSelectedMm.toFixed(2),
    own: +own.toFixed(2), other: +other.toFixed(2), otherSize: otherRank == null ? null : lab(otherRank), ownChain: +ownChain.toFixed(2), common: +common.toFixed(2), wall: +wallIdx(at, 24).toFixed(2),
    guard: cand?.guard?.status ?? null, src: cand?.contourSource ?? (cand?.adjacentGrade ? 'derived' : cand?.operatorCorner ? 'operator' : 'fill'), mends: cand?.programMends?.length ?? 0, rankFrom: cand?.rankFrom,
  });
}
writeFileSync(process.argv[3], JSON.stringify(rows));
const t = {};
for (const r of rows) {
  const k = r.check + ' | ' + (!r.located ? 'not located' : r.fromSel > 0.5 ? 'place off the ring (mirror/feature)' : r.own <= 0.5 ? 'cut ON own raw print' : r.other <= 0.5 ? 'cut on ANOTHER size print, own ' + (r.own < 3 ? '<3' : r.own < 8 ? '<8' : '>=8') : r.own <= 1.6 ? 'own within 1.6' : 'no print within 0.5 (own ' + (r.own < 3 ? '<3' : '>=3') + ')');
  t[k] = (t[k] ?? 0) + 1;
}
for (const k of Object.keys(t).sort()) console.log(String(t[k]).padStart(5), k);
console.log('checks:', audit.scopes.map((s) => s.checks.map((c) => `${c.id}:${c.status ?? c.pass}:${c.blocks?.length ?? 0}b/${c.places?.length ?? 0}p`).join(' ')).join('\n'));
console.log('ink classes', inkOf.size, 'sizes', run.sizes.length);

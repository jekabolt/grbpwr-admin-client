// @ts-nocheck
// Scratch: crops around gate places for pictures. argv: gate.v8, places.json, out.json, halfMm
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { ownPrint } from 'lib/pattern-import/pieces/ink-contour/auto-mend';
const d = deserialize(readFileSync(process.argv[2]));
const places = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const H = Number(process.argv[5] ?? 14);
const { out, set, run } = d;
const classOf = (r) => run.sizes.find((z) => z.rank === r)?.classId;
const lab = new Map(run.sizes.map((z) => [z.classId, z.label]));
const inBox = (p, c) => Math.abs(p.x - c.x) <= H && Math.abs(p.y - c.y) <= H;
const clip = (lines, c) => lines.filter((l) => l.some((p) => inBox(p, c)) || (l.length > 1 && l.some((p, i) => i && segHits(l[i - 1], p, c)))).map((l) => l.map((p) => [+p.x.toFixed(2), +p.y.toFixed(2)]));
function segHits(a, b, c) { const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / H) + 1; for (let j = 0; j <= n; j++) if (inBox({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n }, c)) return true; return false; }
const res = [];
const ownCache = new Map();
for (const p of places) {
  if (!p.located) continue;
  const c = { x: p.at[0], y: p.at[1] };
  const cls = classOf(p.rank);
  const cand = out.families.find((f) => f.seed === p.seed)?.candidates.find((x) => x.rank === p.rank);
  if (!ownCache.has(p.rank)) ownCache.set(p.rank, ownPrint(set, run, p.rank));
  const ink = set.printedInk ?? [];
  const ring = cand?.operatorCorner ?? cand?.adjacentGrade?.points ?? cand?.outer ?? [];
  res.push({
    ...p, own_d: p.own, other_d: p.other, mends_n: p.mends,
    own: clip(ink.find((l) => l.classId === cls)?.lines ?? [], c),
    ownPrint: clip(ownCache.get(p.rank), c),
    other: ink.filter((l) => l.classId !== cls).flatMap((l) => clip(l.lines, c).map((pts) => ({ size: lab.get(l.classId), pts }))),
    walls: clip((cand?.walls ?? []).map((id) => set.chains[id]?.pts ?? []), c),
    chains: set.classes.flatMap((k) => clip(k.chains.map((id) => set.chains[id]?.pts ?? []), c).map((pts) => ({ role: k.role, own: k.id === cls, size: k.sizeLabel ?? lab.get(k.id) ?? null, pts }))),
    ring: clip([[...ring, ring[0]].filter(Boolean)], c),
    fill: cand?.outer && ring !== cand.outer ? clip([[...cand.outer, cand.outer[0]].filter(Boolean)], c) : [],
    mends: (cand?.programMends ?? []).map((m) => ({ kind: m.kind, at: [m.at.x, m.at.y], witness: m.witness })).filter((m) => Math.abs(m.at[0] - c.x) <= H && Math.abs(m.at[1] - c.y) <= H),
    issues: (cand?.guard?.issues ?? []).map((i) => ({ kind: i.kind, at: [i.at.x, i.at.y] })),
  });
}
writeFileSync(process.argv[4], JSON.stringify(res));
console.log('crops', res.length);

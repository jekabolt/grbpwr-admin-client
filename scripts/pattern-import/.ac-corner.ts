// @ts-nocheck
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { prepareGuard } from 'lib/pattern-import/pieces/guard';
const [, , file, ...rows] = process.argv; const A = deserialize(readFileSync(file)); const byClass = new Map(A.run.sizes.map((s) => [s.classId, s.label])); const lab = (r) => A.run.sizes.find((s) => s.rank === r)?.label;
const judge = prepareGuard(A.sheet, A.set, A.run, new Map(A.set.printedInk.flatMap((l) => { const s = byClass.get(l.classId); return s ? [[s, l.lines]] : []; })));
const fmt = (g) => g.status + ' own ' + g.ownShare + ' ' + g.issues.map((i) => i.kind + '@' + i.at.x.toFixed(1) + ',' + i.at.y.toFixed(1) + (i.mm != null ? ' ' + i.mm.toFixed(2) : '')).join('; ');
const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
for (const row of rows) { const [seed, rank, which] = row.split(':'); const f = A.out.families.find((f) => f.seed === +seed); const c = f.candidates.find((c) => c.rank === +rank); const base = which === 'shown' ? c.cornerBase : { points: c.outer, guard: c.guard }; let R = base.points.map((p) => ({ x: p.x, y: p.y })); const faults = base.guard.issues;
  console.log(seed + '/' + lab(+rank), which, '| before:', fmt(base.guard), '| recheck:', fmt(judge(R, lab(+rank)))); let abst = '';
  for (const flt of faults) { if (!flt.kind.startsWith('corner_')) { abst = 'non-corner fault ' + flt.kind; break; }
    const sib = f.candidates.filter((o) => o.rank !== c.rank && o.outcome === 'closed' && o.guard?.status === 'ready').sort((a, b) => Math.abs(a.rank - c.rank) - Math.abs(b.rank - c.rank))[0]; if (!sib) { abst = 'no ready sibling'; break; }
    const sv = sib.outer.reduce((m, p) => (d(p, flt.at) < d(m, flt.at) ? p : m)); const sn = sib.outer.filter((p) => d(p, sv) < 4).length; if (sn !== 1) { abst = 'sibling ' + lab(sib.rank) + ' has ' + sn + ' vertices within 4 mm of its corner'; break; }
    const n = R.length; const inW = R.map((p) => d(p, flt.at) < 4); if (!inW.some(Boolean)) { abst = 'no ring vertex in the window'; break; } let s = inW.findIndex((v, i) => v && !inW[(i + n - 1) % n]); let e = s; while (inW[(e + 1) % n]) e = (e + 1) % n;
    const a0 = R[(s + n - 2) % n], a1 = R[(s + n - 1) % n], b0 = R[(e + 1) % n], b1 = R[(e + 2) % n]; const ux = a1.x - a0.x, uy = a1.y - a0.y, vx = b1.x - b0.x, vy = b1.y - b0.y; const den = ux * vy - uy * vx; if (Math.abs(den) < 1e-9) { abst = 'parallel edges'; break; }
    const t = ((b0.x - a0.x) * vy - (b0.y - a0.y) * vx) / den; const X = { x: a0.x + t * ux, y: a0.y + t * uy }; const removed = []; const out = []; for (let i = 0; i < n; i++) { const k = (s + i) % n; const within = ((k - s + n) % n) <= ((e - s + n) % n); if (within) removed.push(R[k]); else out.push(R[k]); } out.unshift(X);
    console.log('   fault', flt.kind, '| sibling', lab(sib.rank), 'sharp | removed', removed.length, 'vertices, farthest from the new point', Math.max(...removed.map((p) => d(p, X))).toFixed(2), 'mm | new point', X.x.toFixed(2) + ',' + X.y.toFixed(2), '| to the guard\'s fitted vertex', d(X, flt.at).toFixed(2), '| edges used', d(a0, a1).toFixed(1), d(b0, b1).toFixed(1), 'mm'); R = out; }
  if (abst) { console.log('   ABSTAIN:', abst); continue; } console.log('   after:', fmt(judge(R, lab(+rank)))); }

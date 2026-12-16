// @ts-nocheck
import { readFileSync, writeFileSync } from 'node:fs';
const DUMP = [];
import { deserialize } from 'node:v8';
import { prepareGuard } from 'lib/pattern-import/pieces/guard';
const [, , file, ...rows] = process.argv; const A = deserialize(readFileSync(file)); const byClass = new Map(A.run.sizes.map((s) => [s.classId, s.label])); const lab = (r) => A.run.sizes.find((s) => s.rank === r)?.label;
const judge = prepareGuard(A.sheet, A.set, A.run, new Map(A.set.printedInk.flatMap((l) => { const s = byClass.get(l.classId); return s ? [[s, l.lines]] : []; })));
const fmt = (g) => g.status + ' own ' + g.ownShare + ' ' + g.issues.map((i) => i.kind + '@' + i.at.x.toFixed(1) + ',' + i.at.y.toFixed(1) + (i.mm != null ? ' ' + i.mm.toFixed(2) : '')).join('; ');
const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const dense = (R) => { const o = []; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length], n = Math.max(1, Math.round(d(a, b) / 0.5)); for (let k = 0; k < n; k++) o.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n }); } return o; };
const fit = (pts) => { const n = pts.length, mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n; let sxx = 0, sxy = 0, syy = 0; for (const p of pts) { sxx += (p.x - mx) ** 2; sxy += (p.x - mx) * (p.y - my); syy += (p.y - my) ** 2; } const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); return { o: { x: mx, y: my }, d: { x: Math.cos(th), y: Math.sin(th) } }; };
const sdp = (p, q, r) => { const dx = r.x - q.x, dy = r.y - q.y, l = dx * dx + dy * dy; let t = l ? ((p.x - q.x) * dx + (p.y - q.y) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - q.x - t * dx, p.y - q.y - t * dy); };
const rd = (p, R) => { let m = 1e9; for (let i = 0; i < R.length; i++) m = Math.min(m, sdp(p, R[i], R[(i + 1) % R.length])); return m; };
for (const row of rows) { const [seed, rank, which, ax, ay] = row.split(':'); const f = A.out.families.find((f) => f.seed === +seed); const c = f.candidates.find((c) => c.rank === +rank); const base = which === 'shown' ? c.cornerBase : { points: c.outer, guard: c.guard }; const apex = ax ? { x: +ax, y: +ay } : null;
  let R = base.points.map((p) => ({ x: p.x, y: p.y })); console.log(seed + '/' + lab(+rank), which, '| before:', fmt(base.guard), apex ? '| ring to printed apex ' + rd(apex, R).toFixed(2) : '');
  const sib = f.candidates.filter((o) => o.rank !== c.rank && o.outcome === 'closed' && o.guard?.status === 'ready').sort((a, b) => Math.abs(a.rank - c.rank) - Math.abs(b.rank - c.rank))[0]; if (!sib) { console.log('   ABSTAIN: no ready sibling'); continue; } let abst = '';
  for (const flt of base.guard.issues) { if (!flt.kind.startsWith('corner_')) { abst = 'non-corner fault ' + flt.kind; break; } const P = dense(R), n = P.length; let i0 = 0; P.forEach((p, i) => { if (d(p, flt.at) < d(P[i0], flt.at)) i0 = i; }); const at = (i) => P[((i % n) + n) % n];
    const A1 = fit(Array.from({ length: 22 }, (_, j) => at(i0 - 8 - j))), B1 = fit(Array.from({ length: 22 }, (_, j) => at(i0 + 8 + j))); const den = A1.d.x * B1.d.y - A1.d.y * B1.d.x; if (Math.abs(den) < Math.sin(Math.PI / 9)) { abst = 'sides nearly parallel'; break; }
    const t = ((B1.o.x - A1.o.x) * B1.d.y - (B1.o.y - A1.o.y) * B1.d.x) / den; const X = { x: A1.o.x + t * A1.d.x, y: A1.o.y + t * A1.d.y }; const out = [X]; for (let j = 9; j < n - 8; j++) out.push(at(i0 + j)); 
    console.log('   sibling', lab(sib.rank), 'ready | new point', X.x.toFixed(2) + ',' + X.y.toFixed(2), '| moved from the old ring', rd(X, R).toFixed(2), 'mm | to the guard\'s fitted vertex', d(X, flt.at).toFixed(2), apex ? '| to the printed apex ' + d(X, apex).toFixed(2) : ''); R = out; }
  if (abst) { console.log('   ABSTAIN:', abst); continue; } console.log('   after:', fmt(judge(R, lab(+rank)))); DUMP.push({ row: seed + '-' + lab(+rank), ring: base.points.map((p) => [p.x, p.y]) }, { row: seed + '-' + lab(+rank) + 'r', ring: R.map((p) => [p.x, p.y]) }); }
if (process.env.DUMP) writeFileSync(process.env.DUMP, JSON.stringify({ poses: A.pages.map((p) => p.pose), rows: DUMP }));

// @ts-nocheck
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { prepareGuard } from 'lib/pattern-import/pieces/guard';
import { ringDefects } from 'lib/pattern-import/pieces/shared-outline';
const [, , file, ...rows] = process.argv; const A = deserialize(readFileSync(file)); const byClass = new Map(A.run.sizes.map((s) => [s.classId, s.label])); const lab = (r) => A.run.sizes.find((s) => s.rank === r)?.label;
const judge = prepareGuard(A.sheet, A.set, A.run, new Map(A.set.printedInk.flatMap((l) => { const s = byClass.get(l.classId); return s ? [[s, l.lines]] : []; })));
const fmt = (g) => g.status + ' own ' + g.ownShare + ' ' + g.issues.map((i) => i.kind + '@' + i.at.x.toFixed(1) + ',' + i.at.y.toFixed(1) + (i.mm != null ? ' ' + i.mm.toFixed(2) : '')).join('; ');
const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const fit = (pts) => { const n = pts.length, mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n; let sxx = 0, sxy = 0, syy = 0; for (const p of pts) { sxx += (p.x - mx) ** 2; sxy += (p.x - mx) * (p.y - my); syy += (p.y - my) ** 2; } const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); return { o: { x: mx, y: my }, d: { x: Math.cos(th), y: Math.sin(th) } }; };
const dedupe = (R) => R.filter((p, i) => d(p, R[(i + R.length - 1) % R.length]) > 1e-9);
const simple = (R) => { const x = ringDefects(dedupe(R), 3); return x.length ? x.map((e) => e.kind).join(',') : 'simple'; };
const DUMP = [];
for (const row of rows) { const [seed, rank, which] = row.split(':'); const f = A.out.families.find((f) => f.seed === +seed); const c = f.candidates.find((c) => c.rank === +rank); const base = which === 'shown' ? c.cornerBase : { points: c.outer, guard: c.guard };
  let R = base.points.map((p) => ({ x: p.x, y: p.y })); const R0 = R; const n0 = R.length; console.log(seed + '/' + lab(+rank), which, '| before:', fmt(base.guard), '|', simple(R)); let abst = ''; const T = []; let removedAll = 0;
  for (const flt of base.guard.issues) { const n = R.length; const cum = [0]; for (let i = 0; i < n; i++) cum.push(cum[i] + d(R[i], R[(i + 1) % n])); const L = cum[n];
    const at = (s) => { s = ((s % L) + L) % L; let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; } const a = R[lo], b = R[(lo + 1) % n], t = cum[lo + 1] > cum[lo] ? (s - cum[lo]) / (cum[lo + 1] - cum[lo]) : 0; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; };
    let s0 = 0, best = 1e9; for (let i = 0; i < n; i++) { const a = R[i], b = R[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy; let t = l ? ((flt.at.x - a.x) * dx + (flt.at.y - a.y) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); const q = d(flt.at, { x: a.x + t * dx, y: a.y + t * dy }); if (q < best) { best = q; s0 = cum[i] + t * Math.sqrt(l); } }
    const A1 = fit(Array.from({ length: 23 }, (_, j) => at(s0 - 4 - j * 0.5))), B1 = fit(Array.from({ length: 23 }, (_, j) => at(s0 + 4 + j * 0.5))); const den = A1.d.x * B1.d.y - A1.d.y * B1.d.x; if (Math.abs(den) < Math.sin(Math.PI / 9)) { abst = 'sides nearly parallel'; break; }
    const t = ((B1.o.x - A1.o.x) * B1.d.y - (B1.o.y - A1.o.y) * B1.d.x) / den; const X = { x: A1.o.x + t * A1.d.x, y: A1.o.y + t * A1.d.y };
    const inW = (i) => { let ds = cum[i] - s0; ds = ((ds % L) + L) % L; if (ds > L / 2) ds -= L; return Math.abs(ds) < 4; }; const keep = []; let removed = 0, far = 0, ins = -1; for (let i = 0; i < n; i++) { if (inW(i)) { removed++; far = Math.max(far, d(R[i], X)); if (ins < 0) ins = keep.length; } else keep.push(R[i]); } if (ins < 0) { let k = 0; while (k < n && cum[k] < s0) k++; ins = keep.indexOf(R[k % n]); if (ins < 0) ins = keep.length; }
    keep.splice(ins, 0, X); removedAll += removed; T.push(X); console.log('   ', flt.kind, '| ring to fault', best.toFixed(2), '| removed', removed, 'vertices, farthest', far.toFixed(2), 'mm from the new point | new point to the guard\'s vertex', d(X, flt.at).toFixed(2), '| angle', (Math.asin(Math.min(1, Math.abs(den))) * 180 / Math.PI).toFixed(0)); R = keep; }
  if (abst) { console.log('   ABSTAIN:', abst); continue; } const set0 = new Set(R0.map((p) => p.x + ',' + p.y)); const kept = R.filter((p) => set0.has(p.x + ',' + p.y)).length; const g = judge(R, lab(+rank));
  console.log('   after:', fmt(g), '|', simple(R), '| original vertices kept', kept, 'of', n0, '(removed ' + removedAll + ', added ' + (R.length - kept) + ')'); DUMP.push({ row: seed + '-' + lab(+rank), tiles: T, verdict: g.status, ring: R0.map((p) => [p.x, p.y]) }, { row: seed + '-' + lab(+rank) + 'r', ring: R.map((p) => [p.x, p.y]) }); }
if (process.env.DUMP) writeFileSync(process.env.DUMP, JSON.stringify({ poses: A.pages.map((p) => p.pose), rows: DUMP }));

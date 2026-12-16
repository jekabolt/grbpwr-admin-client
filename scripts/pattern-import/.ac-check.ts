// @ts-nocheck
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { prepareGuard } from 'lib/pattern-import/pieces/guard';
const A = deserialize(readFileSync(process.argv[2])), D = deserialize(readFileSync(process.argv[3]));
const byClass = new Map(A.run.sizes.map((s) => [s.classId, s.label]));
const judge = prepareGuard(A.sheet, A.set, A.run, new Map(A.set.printedInk.flatMap((l) => { const s = byClass.get(l.classId); return s ? [[s, l.lines]] : []; })));
const sdp = (p, q, r) => { const dx = r.x - q.x, dy = r.y - q.y, l = dx * dx + dy * dy; let t = l ? ((p.x - q.x) * dx + (p.y - q.y) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - q.x - t * dx, p.y - q.y - t * dy); };
const hd = (X, Y) => { let m = 0; for (const p of X) { let d = 1e9; for (let i = 0; i < Y.length; i++) d = Math.min(d, sdp(p, Y[i], Y[(i + 1) % Y.length])); m = Math.max(m, d); } return m; };
const fam = D.base.fam[0]; const sp = D.base.sem.pieces[0]; let n = 0, changed = 0, flagged = 0, flaggedSame = 0;
for (const s of sp.sizes) { const c = fam.candidates.find((c) => c.rank === s.rank); if (c.guard?.status !== 'ready') continue; n++; const d = Math.max(hd(s.cut, c.outer), hd(c.outer, s.cut)); const g = judge(s.cut, s.sizeToken); const bad = g.status !== 'ready' || (g.ownShare ?? 0) < 0.98; if (d > 0.01) changed++; if (bad) { flagged++; if (d <= 0.01) flaggedSame++; }
  console.log(s.sizeToken, 'cut vs pieces ring', d.toFixed(2), 'mm | check-side verdict', g.status, 'own', g.ownShare, g.issues.map((i) => i.kind).join(',')); }
console.log('ready at pieces', n, '| cut changed after pieces', changed, '| flagged by the check-side test', flagged, '| flagged with unchanged cut', flaggedSame);

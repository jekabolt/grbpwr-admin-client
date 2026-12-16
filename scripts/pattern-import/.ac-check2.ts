// @ts-nocheck
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { prepareGuard } from 'lib/pattern-import/pieces/guard';
const A = deserialize(readFileSync(process.argv[2])), D = deserialize(readFileSync(process.argv[3]));
const byClass = new Map(A.run.sizes.map((s) => [s.classId, s.label])); const ink = A.set.printedInk;
const judge = ink?.length ? prepareGuard(A.sheet, A.set, A.run, new Map(ink.flatMap((l) => { const s = byClass.get(l.classId); return s ? [[s, l.lines]] : []; }))) : null;
const sdp = (p, q, r) => { const dx = r.x - q.x, dy = r.y - q.y, l = dx * dx + dy * dy; let t = l ? ((p.x - q.x) * dx + (p.y - q.y) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - q.x - t * dx, p.y - q.y - t * dy); };
const hd = (X, Y) => { let m = 0; for (const p of X) { let d = 1e9; for (let i = 0; i < Y.length; i++) d = Math.min(d, sdp(p, Y[i], Y[(i + 1) % Y.length])); m = Math.max(m, d); } return m; };
const X = D.base; console.log('ink layers', ink?.length ?? 0, '| sem err', X.err ?? '-', '| sem pieces', X.sem?.pieces.length, '| blocked', X.sem?.blocked?.length, JSON.stringify(X.sem?.blocked?.slice(0, 4)).slice(0, 300), '| gradeAsks', X.sem?.gradeAsks?.length);
const T = { readyInSem: 0, heldInSem: 0, openInSem: 0, readyChanged: 0, readyFlagged: 0, readyFlaggedSame: 0, heldAtPieces: 0, openAtPieces: 0 }; const ex = []; const seen = new Set();
for (const f of X.fam) for (const c of f.candidates) { if (c.outcome !== 'closed') T.openAtPieces++; else if (c.guard?.status === 'held') T.heldAtPieces++; }
for (const p of X.sem?.pieces ?? []) { if (seen.has(p.seed)) continue; seen.add(p.seed); const f = X.fam.find((f) => f.seed === p.seed); for (const s of p.sizes) { const c = f?.candidates.find((c) => c.rank === s.rank); if (!c) continue; const st = c.outcome !== 'closed' ? 'open' : c.guard?.status === 'held' ? 'held' : 'ready'; if (st === 'open') { T.openInSem++; ex.push(p.seed + '/' + s.sizeToken + ' OPEN at pieces, in output'); continue; } if (st === 'held') { T.heldInSem++; if (ex.length < 14) ex.push(p.seed + '/' + s.sizeToken + ' HELD at pieces, in output unaccepted'); continue; } T.readyInSem++; const d = Math.max(hd(s.cut, c.outer), hd(c.outer, s.cut)); if (d > 0.01) T.readyChanged++; if (judge) { const g = judge(s.cut, s.sizeToken); if (g.status !== 'ready' || (g.ownShare ?? 0) < 0.98) { T.readyFlagged++; if (d <= 0.01) T.readyFlaggedSame++; if (ex.length < 14) ex.push(p.seed + '/' + s.sizeToken + ' READY at pieces, check-side ' + g.status + ' own ' + g.ownShare + ' ' + g.issues.map((i) => i.kind).join(',') + ' cut moved ' + d.toFixed(2)); } } } }
console.log(JSON.stringify(T)); for (const e of ex) console.log(' ', e);

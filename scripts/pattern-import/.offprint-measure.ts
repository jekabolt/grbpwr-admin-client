// Scratch (6f B, 8 Dec): per closed size — share of the cut further than 0.5 mm from ANY print
// (with own-dash blanks), and places > 0.5 mm from the neighbours' shape where one is built.
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { readSnapshot } from './pieces-bench-lib';
import { Session } from 'lib/pattern-import/worker/session';
import { ownPrint, shapeWitness } from 'lib/pattern-import/pieces/ink-contour/auto-mend';
import { CUT_TOLERANCE_MM } from 'lib/pattern-import/pieces/operator-cut';
import { resample, segNearest } from 'lib/pattern-import/pieces/geom';
import type { ChainSet, PtMm, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const session = Object.create(Session.prototype) as Session;
Object.assign(session, deserialize(serialize(s.fields)));
const own = session as unknown as Record<string, unknown>;
for (const k of ['textSeeds', 'codeHeld', 'measureHeld', 'sizeFaces', 'faces', 'pieceSession', 'pieceKey']) own[k] = k === 'pieceKey' ? '' : null;
const out = await session.runStage('pieces', s.input, { progress: () => {}, checkCancel: () => {} });
const set = own.wallSet as ChainSet, run = own.run as SizeRun;
const lab = (r: number) => run.sizes.find((z) => z.rank === r)?.label;
const keep = new Set(set.classes.filter((k) => k.role !== 'ignore').flatMap((k) => k.chains));
const all = [...run.sizes.flatMap((z) => ownPrint(set, run, z.rank)), ...set.chains.filter((c) => keep.has(c.id)).map((c) => c.pts), ...(set.printedInk ?? []).flatMap((l) => l.lines)];
console.log('CLASSES', JSON.stringify(set.classes.map((k) => [k.id, k.role, k.chains.length])));
// grid index over segments
const C = 4, grid = new Map<string, [PtMm, PtMm][]>();
const put = (a: PtMm, b: PtMm) => { for (let x = Math.floor(Math.min(a.x, b.x) / C) - 1; x <= Math.floor(Math.max(a.x, b.x) / C) + 1; x++) for (let y = Math.floor(Math.min(a.y, b.y) / C) - 1; y <= Math.floor(Math.max(a.y, b.y) / C) + 1; y++) { const k = x + ',' + y; (grid.get(k) ?? grid.set(k, []).get(k)!).push([a, b]); } };
for (const l of all) { if (l.length === 1) put(l[0], l[0]); for (let i = 1; i < l.length; i++) put(l[i - 1], l[i]); }
const dAny = (p: PtMm) => Math.min(CUT_TOLERANCE_MM * 4, ...(grid.get(Math.floor(p.x / C) + ',' + Math.floor(p.y / C)) ?? []).map(([a, b]) => segNearest(p, a, b).d));
const dLine = (p: PtMm, l: PtMm[]) => { let m = Infinity; for (let i = 1; i < l.length; i++) m = Math.min(m, segNearest(p, l[i - 1], l[i]).d); return m; };
const STEP = CUT_TOLERANCE_MM / 2;
const rows: unknown[] = [];
for (const f of out.families) for (const c of f.candidates) {
  if (c.outcome !== 'closed' || c.outer.length < 3) continue;
  const pts = resample([...c.outer, c.outer[0]], STEP, true);
  const off = pts.map((p) => dAny(p) > CUT_TOLERANCE_MM);
  const w = shapeWitness(f, c);
  const offW = w ? pts.map((p) => dLine(p, w) > CUT_TOLERANCE_MM) : null;
  const places = (mask: boolean[]) => { const r: { at: number[]; mm: number }[] = []; let cur: { at: number[]; mm: number } | null = null; mask.forEach((m, i) => { if (m) { if (!cur) { cur = { at: [+pts[i].x.toFixed(1), +pts[i].y.toFixed(1)], mm: 0 }; r.push(cur); } cur.mm += STEP; } else cur = null; }); return r.filter((x) => x.mm >= 1).map((x) => ({ ...x, mm: +x.mm.toFixed(1) })); };
  const row = { seed: f.seed, size: lab(c.rank), status: c.guard?.status ?? 'none', cutMm: +(pts.length * STEP).toFixed(0), offPrintShare: +(off.filter(Boolean).length / pts.length).toFixed(3), offPrint: places(off), shape: w ? 'built' : 'none', offShape: offW ? places(offW) : null };
  rows.push(row);
  console.log('ROW', row.seed, row.size, row.status, 'cut', row.cutMm, 'off', row.offPrintShare, 'places', row.offPrint.length, 'longest', Math.max(0, ...row.offPrint.map((x) => x.mm)), 'shape', row.shape, 'offShape', offW ? row.offShape!.length : '-', offW ? Math.max(0, ...row.offShape!.map((x) => x.mm)) : '');
}
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(rows));

// Scratch: dump a window over the sheet: cut, neighbours' shape (ladder pair named), ink by class.
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { readSnapshot } from './pieces-bench-lib';
import { Session } from 'lib/pattern-import/worker/session';
import { shownBase } from 'lib/pattern-import/pieces/accept-outline';
import { anchorOf, ladderPreview } from 'lib/pattern-import/pieces/size-ladder';
import { previewCorner } from 'lib/pattern-import/pieces/ink-contour/corner';
import type { ChainSet, GuardPage, PtMm, Sheet, SizeRun } from 'lib/pattern-import/types';
const [snap, outFile, ...jobsArg] = process.argv.slice(2);
const s = readSnapshot(readFileSync(snap));
const session = Object.create(Session.prototype) as Session;
Object.assign(session, deserialize(serialize(s.fields)));
const own = session as unknown as Record<string, unknown>;
for (const k of ['textSeeds', 'codeHeld', 'measureHeld', 'sizeFaces', 'faces', 'pieceSession', 'pieceKey']) own[k] = k === 'pieceKey' ? '' : null;
const out = await session.runStage('pieces', s.input, { progress: () => {}, checkCancel: () => {} });
const sheet = own.sheet as Sheet, set = own.wallSet as ChainSet, run = own.run as SizeRun;
const pages = (own.guardPages as GuardPage[] | undefined) ?? [];
const labels = [...run.sizes].sort((a, b) => a.rank - b.rank).map((z) => z.label);
const res: unknown[] = [];
for (const job of jobsArg) {
  const [seedS, label, xs, ys, Rs, fix] = job.split(',');
  const at = { x: +xs, y: +ys }, R = +Rs;
  const inWin = (l: PtMm[]) => l.some((p) => Math.abs(p.x - at.x) < R * 1.5 && Math.abs(p.y - at.y) < R * 1.5);
  const z = run.sizes.find((x) => x.label === label)!;
  const f = out.families.find((x) => x.seed === +seedS)!;
  const c = f.candidates.find((x) => x.rank === z.rank)!;
  const ink: Record<string, PtMm[][]> = {};
  for (const sz of run.sizes) {
    const layer = set.printedInk?.find((l) => l.classId === sz.classId);
    const ids = new Set(set.classes.find((k) => k.id === sz.classId)?.chains ?? []);
    ink[sz.label] = (layer?.lines.length ? layer.lines : set.chains.filter((ch) => ids.has(ch.id)).map((ch) => ch.pts)).filter(inWin);
  }
  const byRole = (role: string) => set.classes.filter((k) => k.role === role).flatMap((k) => set.chains.filter((ch) => k.chains.includes(ch.id)).map((ch) => ch.pts)).filter(inWin);
  const anchors = f.candidates.filter((q) => q.rank !== c.rank && anchorOf(q).ok).map((q) => q.rank);
  const below = anchors.filter((r) => r < c.rank).sort((a, b) => b - a), above = anchors.filter((r) => r > c.rank).sort((a, b) => a - b);
  const pair = below.length && above.length ? [below[0], above[0]] : below.length >= 2 ? [below[1], below[0]] : above.length >= 2 ? [above[0], above[1]] : null;
  const lad = pair ? ladderPreview(f, pair[0], pair[1]).rows.find((r) => r.rank === c.rank && r.state === 'built')?.pts : undefined;
  const shape = lad ?? c.gradeHint?.pred;
  const lab = (r: number) => run.sizes.find((q) => q.rank === r)?.label;
  const base = shownBase(c, undefined);
  let fixPts: PtMm[] | undefined, fault;
  if (fix && base) {
    fault = base.guard.issues[0];
    const r = previewCorner(c, sheet, set, run, { issue: fault.at, pin: fault.at, handles: [], printed: true }, pages);
    fixPts = r.patch;
  }
  res.push({ seed: +seedS, label, at, R, labels, ink, common: byRole('common'), notch: byRole('notch'), internal: byRole('internal'), cut: base?.points ?? c.outer, cutKind: base ? 'shown' : 'outer', shape: shape ?? null, shapeFrom: lad ? `ladder ${lab(pair![0])}+${lab(pair![1])}` : c.gradeHint?.pred ? 'gradeHint' : 'none', anchors: anchors.map(lab), fix: fixPts ?? null, fault: fault ?? null });
}
writeFileSync(outFile, JSON.stringify(res));

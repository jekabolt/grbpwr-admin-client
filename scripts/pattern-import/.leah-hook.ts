// Scratch: Leah piece 5 (seed 4) size 32 — the hooked corner: cut, own strokes, neighbours, v, fix.
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { readSnapshot } from './pieces-bench-lib';
import { Session } from 'lib/pattern-import/worker/session';
import { previewCorner } from 'lib/pattern-import/pieces/ink-contour/corner';
import { shownBase } from 'lib/pattern-import/pieces/accept-outline';
import type { ChainSet, GuardPage, PtMm, Sheet, SizeRun } from 'lib/pattern-import/types';
const s = readSnapshot(readFileSync(process.argv[2]));
const session = Object.create(Session.prototype) as Session;
Object.assign(session, deserialize(serialize(s.fields)));
const own = session as unknown as Record<string, unknown>;
for (const k of ['textSeeds', 'codeHeld', 'measureHeld', 'sizeFaces', 'faces', 'pieceSession', 'pieceKey']) own[k] = k === 'pieceKey' ? '' : null;
const out = await session.runStage('pieces', s.input, { progress: () => {}, checkCancel: () => {} });
const sheet = own.sheet as Sheet, set = own.wallSet as ChainSet, run = own.run as SizeRun;
const pages = (own.guardPages as GuardPage[] | undefined) ?? [];
const seed = Number(process.argv[4]), label = process.argv[5];
const z = run.sizes.find((x) => x.label === label)!;
const f = out.families.find((x) => x.seed === seed)!;
const c = f.candidates.find((x) => x.rank === z.rank)!;
const base = shownBase(c, undefined)!;
const fault = base.guard.issues[0];
const r = previewCorner(c, sheet, set, run, { issue: fault.at, pin: fault.at, handles: [], printed: true }, pages);
const d = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
const R = 25;
const ink: Record<string, PtMm[][]> = {};
for (const l of set.printedInk ?? []) {
  const lab = run.sizes.find((q) => q.classId === l.classId)?.label;
  if (lab) ink[lab] = l.lines.filter((li) => li.some((p) => d(p, fault.at) < R));
}
const commonIds = new Set(set.classes.filter((k) => k.role === 'common').flatMap((k) => k.chains));
writeFileSync(process.argv[3], JSON.stringify({
  label, fault, base: base.points, fill: c.outer, origin: c.ringOrigin ?? null, operatorSection: !!c.operatorSection,
  fix: r.patch ?? null, err: r.error ?? null, ink, labels: run.sizes.map((q) => q.label),
  common: set.chains.filter((ch) => commonIds.has(ch.id) && ch.pts.some((p) => d(p, fault.at) < R)).map((ch) => ch.pts),
  issuesFill: c.guard?.issues ?? [],
}));
console.log('fault', JSON.stringify(fault), 'fix', !!r.patch, r.error ?? '');

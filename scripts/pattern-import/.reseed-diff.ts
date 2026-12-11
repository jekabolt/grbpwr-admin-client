// Scratch (9 Dec, Leah TRY ANOTHER SPOT): why a reseed fills a piece worse than the first pass.
// Replays a pieces snapshot, then refills one seed four ways and compares with the first pass:
//   A  as edits.ts refill does: this seed alone, at the new spot, origin click, variant null
//   B  this seed alone, at its ORIGINAL spot, origin click, variant null
//   C  this seed alone, original spot, its own origin and variant
//   D  every seed, the clicked one moved to the new spot (variant null), only this one kept
// Usage: vite-node .reseed-diff.ts <snap.gz> <seed> <x> <y> [<seed> <x> <y> …]
import { readFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { readSnapshot } from './pieces-bench-lib';
import { Session } from 'lib/pattern-import/worker/session';
import { fillPiecesDetailed, hausdorffMm } from 'lib/pattern-import/pieces/fill';
import type { PieceFamily, Seed } from 'lib/pattern-import/types';

const [snap, ...rest] = process.argv.slice(2);
const s = readSnapshot(readFileSync(snap));
const session = Object.create(Session.prototype) as Session;
Object.assign(session, deserialize(serialize(s.fields)));
const own = session as unknown as Record<string, unknown>;
for (const k of ['textSeeds', 'codeHeld', 'measureHeld', 'sizeFaces', 'faces', 'pieceSession', 'pieceKey'])
  own[k] = k === 'pieceKey' ? '' : null;
const out = await session.runStage('pieces', s.input, { progress: () => {}, checkCancel: () => {} });
const ps = own.pieceSession as {
  sheet: never;
  set: never;
  run: never;
  seeds: Seed[];
  opts: never;
  walls: never;
  families: PieceFamily[];
};
const summary = (f: PieceFamily | undefined, ref: PieceFamily | undefined) => {
  if (!f) return 'no family';
  const t: Record<string, number> = {};
  let worst = 0;
  for (const c of f.candidates) {
    t[c.outcome] = (t[c.outcome] ?? 0) + 1;
    const r = ref?.candidates.find((x) => x.rank === c.rank);
    if (c.outcome === 'closed' && r?.outcome === 'closed') worst = Math.max(worst, hausdorffMm(c.outer, r.outer));
  }
  const diff = f.candidates.filter((c) => {
    const r = ref?.candidates.find((x) => x.rank === c.rank);
    return !r || r.outcome !== c.outcome || (c.outcome === 'closed' && hausdorffMm(c.outer, r.outer) > 0.5);
  }).length;
  return `${JSON.stringify(t)} · differ from first-pass fill (>0.5 mm or outcome): ${diff} · worst ${worst.toFixed(1)} mm`;
};
for (let i = 0; i < rest.length; i += 3) {
  const id = +rest[i],
    at = { x: +rest[i + 1], y: +rest[i + 2] };
  const orig = ps.seeds.find((x) => x.id === id)!;
  const ref = ps.families.find((f) => f.seed === id);
  const final = out.families.find((f) => f.seed === id);
  console.log(`SEED ${id} origin ${orig.origin} variant ${orig.variant == null ? 'null' : JSON.stringify(orig.variant).slice(0, 160)} at (${orig.at.x.toFixed(1)}, ${orig.at.y.toFixed(1)}) → new (${at.x.toFixed(1)}, ${at.y.toFixed(1)})`);
  console.log('  first-pass fill  ', summary(ref, ref));
  console.log('  first-pass final ', summary(final, ref));
  const run1 = (seeds: Seed[], only?: Set<number>) =>
    fillPiecesDetailed(ps.sheet, ps.set, ps.run, seeds, { ...(ps.opts as object), ...(only ? { only } : {}) } as never, undefined, ps.walls).families.find((f) => f.seed === id);
  console.log('  A alone new  click null', summary(run1([{ id, at, origin: 'click', variant: null }]), ref));
  console.log('  B alone orig click null', summary(run1([{ id, at: orig.at, origin: 'click', variant: null }]), ref));
  console.log('  C alone orig own        ', summary(run1([orig]), ref));
  console.log('  D all   new  click null', summary(run1(ps.seeds.map((x) => (x.id === id ? { id, at, origin: 'click' as const, variant: null } : x)), new Set([id])), ref));
  console.log('  E all   new  own variant', summary(run1(ps.seeds.map((x) => (x.id === id ? { ...x, at } : x)), new Set([id])), ref));
}

// Scratch (not committed): palto piece 5 — replay operator edits on the pieces snapshot.
import { readFileSync, writeFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';

const [snapFile, outFile] = process.argv.slice(2);
const base = readSnapshot(readFileSync(snapFile));
const labels = base.ranks?.map((r) => `${r.rank}:${r.label}:${r.exported}`);
const edits0 = (base.input as { edits?: unknown[] }).edits ?? [];
const SEED = 4;
const inside = { x: 745, y: 1165 };
const lower = [1228, 1229, 1260];
const variants: Record<string, unknown[]> = {
  base: [],
  sharedLine: [{ kind: 'shared-line', seed: SEED, sheet: 0, keys: lower.map(String), ranks: [0, 1, 2, 3] }],
  setWallLower: lower.map((chain) => ({ kind: 'set-wall', chain, rank: null })),
  reseedOnly: [{ kind: 'reseed', seed: SEED, at: inside }],
  setWallLowerReseed: [
    ...lower.map((chain) => ({ kind: 'set-wall', chain, rank: null })),
    { kind: 'reseed', seed: SEED, at: inside },
  ],
};
const res: Record<string, unknown> = { labels, edits0: edits0.length };
for (const [name, add] of Object.entries(variants)) {
  const s = readSnapshot(readFileSync(snapFile));
  (s.input as { edits?: unknown[] }).edits = [...edits0, ...add];
  try {
    const out = await replaySnapshot(s);
    const f = out.families.find((x) => x.seed === SEED);
    const sd = out.seeds.find((x) => x.id === SEED);
    res[name] = {
      seedAt: sd?.at,
      cells: f?.candidates.map((c) => ({
        rank: c.rank,
        outcome: c.outcome,
        nest: c.nest ?? null,
        outer: c.outer.map((q) => [Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10]),
      })),
    };
  } catch (e) {
    res[name] = { error: String(e).slice(0, 400) };
  }
  console.log(name, 'done');
}
writeFileSync(outFile, JSON.stringify(res));

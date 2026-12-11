import { readFileSync, writeFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
const s = readSnapshot(readFileSync(process.argv[2]));
const out = await replaySnapshot(s);
const f = out.families.find((x) => x.seed === 4)!;
writeFileSync(process.argv[3], JSON.stringify(f.candidates.map((c) => ({ rank: c.rank, frags: c.printedFragments ?? [] }))));

import { readFileSync } from 'node:fs';
import { readSnapshot, replaySnapshot } from './pieces-bench-lib';
const s = readSnapshot(readFileSync(process.argv[2]));
const out = await replaySnapshot(s);
console.log('SEEDS', out.families.map((f, i) => `${i}:${f.seed}`).join(' '));

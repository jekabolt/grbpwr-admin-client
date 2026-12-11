// Scratch: one replay of a pieces snapshot; saves the stage output and the session's sheet data
// so later looks need no second replay. argv: snapshot, out.v8
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { readSnapshot } from './pieces-bench-lib';
import { Session } from 'lib/pattern-import/worker/session';
const s = readSnapshot(readFileSync(process.argv[2]));
const session = Object.create(Session.prototype) as Session;
Object.assign(session, deserialize(serialize(s.fields)));
const own = session as unknown as Record<string, unknown>;
for (const k of ['textSeeds', 'codeHeld', 'measureHeld', 'sizeFaces', 'faces', 'pieceSession', 'pieceKey'])
  own[k] = k === 'pieceKey' ? '' : null;
const t = Date.now();
const out = await session.runStage('pieces', s.input, { progress: () => {}, checkCancel: () => {} });
console.log('replay s', ((Date.now() - t) / 1000).toFixed(0), 'families', out.families.length);
writeFileSync(
  process.argv[3],
  serialize({ out, sheet: own.sheet, set: own.wallSet, run: own.run, pages: own.guardPages ?? [], input: s.input }),
);

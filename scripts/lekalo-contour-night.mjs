// Run only the local sample, never the API or a user's project.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { loadavg } from 'node:os';
const out = 'test-results/stitch-night';
fs.mkdirSync(out, { recursive: true });
const now = Date.now();
const file = out + '/run.json';
const run = fs.existsSync(file)
  ? JSON.parse(fs.readFileSync(file, 'utf8'))
  : { start: now, end: now + 36000000 };
fs.writeFileSync(file, JSON.stringify(run));
const log = (data) =>
  fs.appendFileSync(out + '/events.jsonl', JSON.stringify({ time: new Date(), ...data }) + '\n');
const root = 'src/components/managers/lekalo';
const suites = [
  ['--session'],
  ['--session', '--webkit'],
  ['--desk'],
  ['--desk', '--webkit'],
  ['--mobile'],
  ['--interruptions'],
  ['--fit', '--desktop-only'],
  ['--fit', '--webkit'],
  ['--mobile', '--webkit'],
  ['--touch-only'],
];
async function check(tag, args) {
  const name = out + '/' + Date.now() + '-' + tag + '.log';
  const fd = fs.openSync(name, 'a');
  log({ name, args });
  const p = spawn(process.execPath, args, { stdio: ['ignore', fd, fd], detached: true });
  fs.closeSync(fd);
  const timer = setTimeout(
    () => {
      try {
        process.kill(-p.pid, 'SIGTERM');
      } catch {}
    },
    Math.min(900000, Math.max(5000, run.end - Date.now())),
  );
  const code = await new Promise((r) => p.once('close', r));
  clearTimeout(timer);
  log({ name, code });
}
log({ run, pid: process.pid });
let i = 0;
while (Date.now() < run.end) {
  const t = Date.now();
  // A timer can wake a few milliseconds early at the final deadline.
  // Never start a suite that cannot finish inside the remaining window.
  if (run.end - t < 60000) {
    await delay(run.end - t);
    continue;
  }
  const tests = fs
    .readdirSync(root)
    .filter((n) =>
      /^(contour-.*|grade-lengths|symmetry|seam-allowance|edge-length)\.test\.ts$/.test(n),
    )
    .map((n) => root + '/' + n);
  await check('geometry', [
    'node_modules/vitest/vitest.mjs',
    'run',
    '--maxWorkers=1',
    '--dir',
    root,
    ...tests,
  ]);
  if (fs.existsSync(out + '/ready') && Date.now() + 240000 < run.end) {
    const flags = suites[i++ % suites.length];
    await check('browser' + flags.join(''), ['scripts/lekalo-contour-smoke.mjs', ...flags]);
  }
  log({ cycle: t, load: loadavg() });
  await delay(Math.max(0, Math.min(run.end, t + 1800000) - Date.now()));
}
log({ finished: true });

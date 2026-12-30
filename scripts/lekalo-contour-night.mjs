// Run only the local sample, never the API or a user's project.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { loadavg } from 'node:os';
const studio = process.argv.includes('--studio');
if (studio) process.env.LEKALO_STUDIO_NIGHT = '1';
const out = studio ? 'test-results/contour-studio-night' : 'test-results/stitch-night';
fs.mkdirSync(out, { recursive: true });
const now = Date.now();
const file = out + '/run.json';
const previous = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
const run =
  previous && previous.end > now
    ? previous
    : { start: now, end: now + (studio ? 8 : 10) * 3600000 };
fs.writeFileSync(file, JSON.stringify(run));
const log = (data) =>
  fs.appendFileSync(out + '/events.jsonl', JSON.stringify({ time: new Date(), ...data }) + '\n');
const root = 'src/components/managers/lekalo';
const suites = studio
  ? [
      ['--studio'],
      ['--construct'],
      ['--rail'],
      ['--hand'],
      ['--hand-chain'],
      ['--hand-pair'],
      ['--fitting'],
      ['--session'],
      ['--rules'],
      ['--desk'],
      ['--stitch'],
      ['--mobile'],
      ['--interruptions'],
      ['--fit'],
      ['--desk-tools'],
      ['--live-check'],
      ['--target-check'],
      ['--locks'],
      ['--aligned-hand'],
      ['--hand-pen'],
      ['--hand-grades'],
      ['--precision'],
      ['--relative'],
      ['--menu-audit'],
      ['--pair'],
      ...(process.env.LEKALO_SHIRT_TEST_RUL_DXF ? [['--real-sizes']] : []),
      ['internal', '--unified'],
      ['internal', '--unified', '--groups'],
      ['internal', '--unified', '--rules'],
      ['internal', '--audit'],
      ['internal', '--construction', '--joint', '--edge'],
      ['internal', '--extended'],
      ['internal', '--gestures'],
      ['--layout'],
    ].flatMap((flags) =>
      ['--interruptions', '--menu-audit', '--precision', '--relative', '--pair'].includes(flags[0])
        ? [flags]
        : [flags, [...flags, '--webkit']],
    )
  : [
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
  const code = await new Promise((r) => {
    p.once('close', r);
    p.once('error', () => r(-1));
  });
  clearTimeout(timer);
  log({ name, code });
  if (studio) {
    const lines = fs.readFileSync(name, 'utf8').trim().split('\n');
    const notes = lines
      .filter((line) =>
        code === 0
          ? /^\s*Tests +\d+/i.test(line)
          : !line.includes('✓') && /error|assert|failed|tests +\d+/i.test(line),
      )
      .slice(0, 3)
      .join(' ')
      .slice(0, 260);
    fs.appendFileSync(
      out + '/results.tsv',
      [new Date().toISOString(), tag, code === 0 ? 'PASS' : 'FAIL', notes].join('\t') + '\n',
    );
    console.log(tag, code, notes);
  }
}
log({ run, pid: process.pid });
let i =
  studio && previous?.start === run.start && fs.existsSync(out + '/results.tsv')
    ? fs
        .readFileSync(out + '/results.tsv', 'utf8')
        .split('\n')
        .filter(
          (line) => line.includes('\tbrowser') && Date.parse(line.split('\t')[0]) >= run.start,
        ).length
    : 0;
if (studio) {
  const tests = fs
    .readdirSync(root)
    .filter((n) =>
      /^(contour-.*|grade-lengths|studio|desk-.*|internal-.*|hand-.*|symmetry|seam-allowance|edge-length|rotate-dart|dart-fold|fullness|export|export-readiness|size-range|sheet-grades|point-line-binding|curve-truing|corner-fold-check|chest-adjustment|project-store|shirt-construction-edits|collar-unit|seam-length-check|seam-pressing|points-of-measure)\.test\.ts$/.test(
        n,
      ),
    )
    .map((n) => root + '/' + n);
  while (Date.now() + 300000 < run.end) {
    if (i % suites.length === 0)
      await check('geometry', [
        'node_modules/vitest/vitest.mjs',
        'run',
        '--maxWorkers=1',
        '--testTimeout=120000',
        '--dir',
        root,
        ...tests,
      ]);
    const flags = suites[i++ % suites.length],
      internal = flags[0] === 'internal';
    if (Date.now() + 300000 > run.end) break;
    await check('browser' + flags.join(''), [
      internal ? 'scripts/lekalo-internal-lines.mjs' : 'scripts/lekalo-contour-smoke.mjs',
      ...(internal ? flags.slice(1) : flags),
    ]);
    log({ iteration: i, load: loadavg() });
    await delay(12000);
  }
  log({ finished: true, runs: i });
  const latest = new Map(
    fs
      .readFileSync(out + '/results.tsv', 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split('\t'))
      .filter((row) => Date.parse(row[0]) >= run.start)
      .map((row) => [row[1], row[2]]),
  );
  const failed = [...latest].filter(([, status]) => status !== 'PASS').map(([name]) => name);
  log({ failed, checked: latest.size, expected: suites.length + 1 });
  process.exit(failed.length || latest.size < suites.length + 1 ? 1 : 0);
}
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

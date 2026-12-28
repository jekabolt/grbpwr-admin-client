#!/usr/bin/env node
// D4 — UI PROBE OF THE ASSEMBLY SKELETON (01-PLAN §2 lane D, acceptance item 5 «nothing applied
// silently»). Headless chromium on the REAL door, panel and OperationsField over a real RHF form;
// only the proposal comes from a mock provider (scripts/assembly-skeleton/ui-probe-entry.tsx).
//
//   node scripts/assembly-skeleton/ui-probe.mjs                     run
//   node scripts/assembly-skeleton/ui-probe.mjs --mutate-autoapply   the door applies the proposal
//                                                                    the moment it is read — the
//                                                                    «nothing silently» checks MUST fail
//   node scripts/assembly-skeleton/ui-probe.mjs --mutate-pictures-churn  the card's unit pictures
//                                                                    re-read the graph whenever the
//                                                                    contour Map changes identity —
//                                                                    the «BOM keystroke» check MUST fail
//   node scripts/assembly-skeleton/ui-probe.mjs --mutate-undo-media   the undo of a skeleton apply
//                                                                    forgets to restore mediaCleared
//                                                                    — U2 MUST fail
//   node scripts/assembly-skeleton/ui-probe.mjs --mutate-auto-default  auto mode hands out the manual
//                                                                    defaults (guesses unticked, no
//                                                                    AUTO marks) — AU and G MUST fail
//   node scripts/assembly-skeleton/ui-probe.mjs --mutate-tie-autopick  auto mode ticks a tie like any
//                                                                    other reading — AT MUST fail
//   node scripts/assembly-skeleton/ui-probe.mjs --mutate-stale-apply   apply stays live while a chosen
//                                                                    reading is read in, and the door
//                                                                    takes any generation — RB MUST fail
//   SHOT_DIR=/path node … — where the screenshots go (default tmp/plans/assembly-from-pattern/shots/d)
//
// Scenarios:
//   A  look, don't apply: open → proposal → close; the form is byte-identical, autosave never asked
//   B  apply all accepted → N rows; rules 1–3/6/7 clean; zod clean; MACHINE rows carry a machine;
//      autosave asked with 'skeleton'; rail marks the rows «draft»; a touch takes one mark off
//   C  apply this step + ambiguous variant + a guess unticked by default
//   D  existing steps: append numbers after them; replace is one press, what goes said beside it
//   E  shut doors: released card, no engine — disabled and saying why in words; a card with no
//      DXF has NO header door at all (owner 09.10: silent, like the silhouette line), the reason
//      only in the empty-state door
//   H  readings: choosing the second reading REBUILDS the proposal; «apply all» then keeps the
//      order (sweep clean); readings lock once a step is applied; a remounted field does not replay
//   I  replace over steps with photos / units declares mediaCleared / assemblyCleared and says so
//   J  typing in the BOM (contour Map churns identity) does NOT re-read the seam graph
//   K  THE REAL ENGINE on the blazer: every step ticked, the second reading of an ambiguous join
//      chosen, «apply all» — the order stays clean (skipped, loudly, without the corpus)
//   AU AUTO MODE (07-ENGINE-QUALITY §5, the panel's default): every step ticked, each guess and
//      open reading marked AUTO and listed by kind, «to decide» 0; a person's untick takes the mark
//      off and survives auto ↔ manual; manual = the old default ticks; a chosen reading rebuilds and
//      is the person's; apply all writes the whole skeleton. Every other scenario switches the
//      panel to manual first, so their counts stay the manual defaults they were written for.
//   AT A TIE (07 review): a decision the engine broke by name only is NOT auto-picked — unticked,
//      «1 tie to decide», listed with its readings, the steps built on it waiting; taking a reading
//      ticks it and the rest of the order again.
//   RB A REBUILD IN FLIGHT (07 review): a chosen reading is read in by a slow provider — apply one /
//      apply all are disabled and say «rebuilding…», a press writes nothing; once it lands, apply
//      all writes the NEW reading.
//   G  THE REAL ENGINE on SS26-005 (25 pieces, sewing lines from the DXF): the production provider
//      reads the pattern; unit inputs and outputs carry real pictograms; after apply the schematic
//      shows unit glyphs through CardUnitPicturesProvider. Skipped, loudly, without the plans folder.
import { build as esbuild } from '../probe-esbuild.mjs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MUTATE_AUTOAPPLY = process.argv.includes('--mutate-autoapply');
const MUTATE_CHURN = process.argv.includes('--mutate-pictures-churn');
const MUTATE_UNDO_MEDIA = process.argv.includes('--mutate-undo-media');
const MUTATE_DRAFT_PRINT = process.argv.includes('--mutate-draft-print');
const MUTATE_ROW_WIDE = process.argv.includes('--mutate-suggestion-row-wide');
const MUTATE_UNDO_REBASE = process.argv.includes('--mutate-undo-rebase');
const MUTATE_THREAD_ARRAY = process.argv.includes('--mutate-thread-whole-array');
const MUTATE_BATCH_ONLY = process.argv.includes('--mutate-undo-batch-only');
const MUTATE_SNAPSHOT_SUGG = process.argv.includes('--mutate-snapshot-suggestion');
const MUTATE_AUTO_DEFAULT = process.argv.includes('--mutate-auto-default');
const MUTATE_TIE_AUTOPICK = process.argv.includes('--mutate-tie-autopick');
const MUTATE_STALE_APPLY = process.argv.includes('--mutate-stale-apply');

function resolvePlaywright() {
  const req = createRequire(import.meta.url);
  try {
    return req.resolve('playwright');
  } catch {
    /* npx cache next */
  }
  try {
    const root = `${homedir()}/.npm/_npx`;
    if (!existsSync(root)) return null;
    const found = execFileSync(
      'find',
      [root, '-maxdepth', '4', '-type', 'd', '-name', 'playwright', '-path', '*node_modules*'],
      { encoding: 'utf8' },
    )
      .split('\n')
      .filter(Boolean)[0];
    return found ? `${found}/index.js` : null;
  } catch {
    return null;
  }
}

const entryPath = resolvePlaywright();
if (!entryPath) {
  console.log('playwright not found — probe skipped (not a failure)');
  process.exit(0);
}
const mod = await import(entryPath);
const chromium = mod.chromium ?? mod.default?.chromium;
if (!chromium) {
  console.log('playwright without chromium — probe skipped');
  process.exit(0);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const SHOT_DIR =
  process.env.SHOT_DIR ?? resolve(REPO, '../tmp/plans/assembly-from-pattern/shots/d');
mkdirSync(SHOT_DIR, { recursive: true });
const outfile = resolve(tmpdir(), `skeleton-ui-${process.pid}.js`);

// ── mutation (in the bundler's memory, never in the file) ───────────────────────────────────────
const AUTOAPPLY_FIX = `    applyRequest,\n    onSkeletonApplied: (r) => {`;
const AUTOAPPLY_BROKEN = `    applyRequest: applyRequest ?? (ready ? { steps: ready.steps, mode: 'append', nonce: -1 } : null),\n    onSkeletonApplied: (r) => {`;
// Instrumentation (always on, in memory): count the card pictures' seam-graph reads.
// Any argument list: the SEAMS wave passes the card's seam decisions too.
const GRAPH_READ = /g = liveCardSeamGraph\(/;
const GRAPH_READ_COUNTED = `g = ((window.__graphReads = (window.__graphReads || 0) + 1), liveCardSeamGraph)(`;
const CHURN_FIX = `}, [factsSig, live]);`;
const CHURN_BROKEN = `}, [factsSig, live, shapes]);`;
const plugins = [
  {
    name: 'skeleton-instrument',
    setup(b) {
      b.onLoad({ filter: /card-unit-pictures\.tsx$/ }, async (args) => {
        let src = await readFile(args.path, 'utf8');
        if (!GRAPH_READ.test(src)) throw new Error('instrumentation did not find its line');
        src = src.replace(GRAPH_READ, GRAPH_READ_COUNTED);
        if (MUTATE_CHURN) {
          if (!src.includes(CHURN_FIX)) throw new Error('churn mutation did not find its line');
          src = src.replace(CHURN_FIX, CHURN_BROKEN);
        }
        return { contents: src, loader: 'tsx' };
      });
    },
  },
];
const UNDO_MEDIA_FIX = `      setValue('mediaCleared', rec.before.mediaCleared, { shouldDirty: true });\n`;
// The pre-review print: only the «what the step is» fields — an allowance edit slipped through.
const PRINT_FIX = `  return JSON.stringify(canonRow(row ?? {}, true));`;
const PRINT_BROKEN = `  const r = (row ?? {}) as Record<string, unknown>;
  return JSON.stringify(['inputKeys', 'outputUnitKey', 'outputUnitName', 'operationType', 'zone',
    'machineType', 'pressEquipment', 'work', 'seamClass', 'smv', 'calloutNumber', 'note'].map((f) => r[f] ?? null));`;
if (MUTATE_DRAFT_PRINT)
  plugins.push({
    name: 'draft-print-mutation',
    setup(b) {
      b.onLoad({ filter: /last-mutation\.ts$/ }, async (args) => {
        const src = await readFile(args.path, 'utf8');
        if (!src.includes(PRINT_FIX)) throw new Error('print mutation did not find its line');
        return { contents: src.replace(PRINT_FIX, PRINT_BROKEN), loader: 'ts' };
      });
    },
  });
// The pre-re-review exemption: any suggestion on a row accepted the WHOLE row as not-a-touch.
const EXEMPT_FIX = `      const bySuggestion =
        sugg !== undefined && (ref === undefined || draftPrint(withSuggested(ref, sugg)) === print);`;
const EXEMPT_BROKEN = `      const bySuggestion = sugg !== undefined;`;
// The thread recorded as the WHOLE array it ended as (pre-review): a hand link beside it is covered.
const EXEMPT_THREAD_ARRAY = `      const bySuggestion =
        sugg !== undefined && (ref === undefined || draftPrint({ ...withSuggested(ref, sugg),
          ...(sugg.thread.length ? { bomLineKeys: row.bomLineKeys } : {}) }) === print);`;
// Undo forgives what the draft detector forgives (pre-orchestrator decision): the batch snapshot is
// rebased onto every row that is still draft.
const REBASE_FIX = `    if (!frozen)\n      for (const index of touched)`;
const REBASE_BROKEN = `    {
      const t = peekUndo(history.current);
      if (t?.kind === 'skeleton') {
        const rows = [...t.after.rows];
        for (let i = t.from; i < t.from + t.count; i++)
          if (next.has(fields[i]?.id ?? '')) rows[i - t.from] = structuredClone(ops[i]) as never;
        setHistory({ undo: [...history.current.undo.slice(0, -1), { ...t, after: { ...t.after, rows, all: structuredClone(ops) as never } }], redo: history.current.redo });
      }
    }
    if (!frozen)
      for (const index of touched)`;
// The apply snapshots the open step WITH its live suggestion (pre-fix): undo restores it unmarked.
const REVOKE_FIX = `    revokeSuggestions.current?.();\n`;
if (MUTATE_ROW_WIDE || MUTATE_UNDO_REBASE || MUTATE_THREAD_ARRAY || MUTATE_SNAPSHOT_SUGG)
  plugins.push({
    name: 'draft-exemption-mutations',
    setup(b) {
      b.onLoad({ filter: /operations-field\.tsx$/ }, async (args) => {
        let src = await readFile(args.path, 'utf8');
        const swap = (fix, broken) => {
          if (!src.includes(fix)) throw new Error('mutation did not find its line');
          src = src.replace(fix, broken);
        };
        if (MUTATE_ROW_WIDE) swap(EXEMPT_FIX, EXEMPT_BROKEN);
        if (MUTATE_THREAD_ARRAY) swap(EXEMPT_FIX, EXEMPT_THREAD_ARRAY);
        if (MUTATE_UNDO_REBASE) swap(REBASE_FIX, REBASE_BROKEN);
        if (MUTATE_SNAPSHOT_SUGG) swap(REVOKE_FIX, '');
        return { contents: src, loader: 'tsx' };
      });
    },
  });
// The pre-review guard: only the batch rows are compared, not the rest of what undo writes.
const WHOLE_CARD_FIX = `  if (!sameCardAsApplied(rec, st)) return false;\n`;
if (MUTATE_BATCH_ONLY)
  plugins.push({
    name: 'undo-batch-only-mutation',
    setup(b) {
      b.onLoad({ filter: /last-mutation\.ts$/ }, async (args) => {
        const src = await readFile(args.path, 'utf8');
        if (!src.includes(WHOLE_CARD_FIX))
          throw new Error('batch-only mutation did not find its line');
        return { contents: src.replace(WHOLE_CARD_FIX, ''), loader: 'ts' };
      });
    },
  });
if (MUTATE_UNDO_MEDIA)
  plugins.push({
    name: 'undo-media-mutation',
    setup(b) {
      b.onLoad({ filter: /operations-field\.tsx$/ }, async (args) => {
        const src = await readFile(args.path, 'utf8');
        if (!src.includes(UNDO_MEDIA_FIX)) throw new Error('undo mutation did not find its line');
        return { contents: src.replace(UNDO_MEDIA_FIX, ''), loader: 'tsx' };
      });
    },
  });
if (MUTATE_AUTOAPPLY)
  plugins.push({
    name: 'skeleton-mutation',
    setup(b) {
      b.onLoad({ filter: /assembly-skeleton-panel\.tsx$/ }, async (args) => {
        const src = await readFile(args.path, 'utf8');
        if (!src.includes(AUTOAPPLY_FIX)) throw new Error('mutation did not find its line');
        return { contents: src.replace(AUTOAPPLY_FIX, AUTOAPPLY_BROKEN), loader: 'tsx' };
      });
    },
  });

// Auto mode that silently hands out the manual defaults: picksFor ignores `auto`.
const AUTO_BASE_FIX = `kept(i) ?? (auto ? autoPick(s) : defaultPick(s))`;
const AUTO_RETURN_FIX = `return auto ? settled : closeOrder(steps, settled, keep);`;
if (MUTATE_AUTO_DEFAULT)
  plugins.push({
    name: 'auto-default-mutation',
    setup(b) {
      b.onLoad({ filter: /assembly-skeleton-ticks\.ts$/ }, async (args) => {
        const src = await readFile(args.path, 'utf8');
        if (!src.includes(AUTO_BASE_FIX) || !src.includes(AUTO_RETURN_FIX))
          throw new Error('auto mutation did not find its lines');
        return {
          contents: src
            .replace(AUTO_BASE_FIX, 'kept(i) ?? defaultPick(s)')
            .replace(AUTO_RETURN_FIX, 'return closeOrder(steps, settled, keep);'),
          loader: 'ts',
        };
      });
    },
  });

// Auto mode that ticks a tie like any other reading (pre-review): autoPick ignores `decision.tie`.
const TIE_FIX = `  !isDerived(s) && isTie(s)\n    ? { accepted: false, applied: false, tie: true }`;
if (MUTATE_TIE_AUTOPICK)
  plugins.push({
    name: 'tie-autopick-mutation',
    setup(b) {
      b.onLoad({ filter: /assembly-skeleton-ticks\.ts$/ }, async (args) => {
        const src = await readFile(args.path, 'utf8');
        if (!src.includes(TIE_FIX)) throw new Error('tie mutation did not find its line');
        return {
          contents: src.replace(
            TIE_FIX,
            `  false && isTie(s)\n    ? { accepted: false, applied: false, tie: true }`,
          ),
          loader: 'ts',
        };
      });
    },
  });

// The pre-review panel: the old proposal stays `ready` and applicable during a rebuild, and the
// door writes whatever steps it is handed.
const REBUILD_FIX = `const rebuilding = run.status === 'ready' && !!run.rebuilding;`;
const GEN_FIX = `if (!isCurrent(gen)) {`;
if (MUTATE_STALE_APPLY)
  plugins.push({
    name: 'stale-apply-mutation',
    setup(b) {
      b.onLoad({ filter: /assembly-skeleton-panel\.tsx$/ }, async (args) => {
        const src = await readFile(args.path, 'utf8');
        if (!src.includes(REBUILD_FIX) || !src.includes(GEN_FIX))
          throw new Error('stale-apply mutation did not find its lines');
        return {
          contents: src
            .replace(REBUILD_FIX, 'const rebuilding = run.status !== run.status;')
            .replace(GEN_FIX, 'if (!isCurrent(gen) && gen < 0) {'),
          loader: 'tsx',
        };
      });
    },
  });

await esbuild({
  entryPoints: [resolve(HERE, 'ui-probe-entry.tsx')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  outfile,
  logLevel: 'warning',
  absWorkingDir: REPO,
  jsx: 'automatic',
  loader: { '.svg': 'text', '.png': 'dataurl', '.woff2': 'dataurl' },
  plugins,
  define: {
    'import.meta.env.VITE_SERVER_URL': '"http://stub.invalid"',
    'import.meta.env': '{"VITE_SERVER_URL":"http://stub.invalid","MODE":"production"}',
    'process.env.NODE_ENV': '"production"',
  },
  alias: {
    components: resolve(REPO, 'src/components'),
    lib: resolve(REPO, 'src/lib'),
    api: resolve(REPO, 'src/api'),
    utils: resolve(REPO, 'src/utils'),
    ui: resolve(REPO, 'src/ui'),
    constants: resolve(REPO, 'src/constants'),
    store: resolve(REPO, 'src/store'),
    hooks: resolve(REPO, 'src/hooks'),
  },
});
const bundle = readFileSync(outfile, 'utf8');

// THE BUILT ADMIN CSS (dist/assets/index-*.css, as construction-audit-probe does). The checks do not
// depend on it; the screenshots do — without it no tailwind class exists. Run `yarn build` first
// for faithful shots; a missing build is said aloud, not hidden.
let css = '';
try {
  const dir = resolve(REPO, process.env.DIST_DIR ?? 'dist', 'assets');
  css = readdirSync(dir)
    .filter((name) => /^index-.*\.css$/.test(name))
    .map((name) => readFileSync(resolve(dir, name), 'utf8'))
    .join('\n');
} catch {
  /* no build */
}
if (!css) console.log('note: dist CSS missing — screenshots are unstyled (run `yarn build`)');

// SS26-005 as a card: the DXF through the product parser (node), the sewing line per block, keyed by
// the card's lineKeys from the B4 fixture — the same facts the tech card would build.
async function loadRealCard() {
  const plans = process.env.SKELETON_PLANS ?? resolve(REPO, '../tmp/plans');
  const dxf = resolve(plans, 'assembly-from-pattern/probe/data/ss26-005-shirt.dxf');
  if (!existsSync(dxf)) return null;
  const nodeOut = resolve(tmpdir(), `skeleton-ui-node-${process.pid}.mjs`);
  await esbuild({
    entryPoints: [resolve(HERE, 'seams-entry.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: nodeOut,
    logLevel: 'warning',
    absWorkingDir: REPO,
  });
  const { loadFacts } = await import(nodeOut);
  const buf = readFileSync(dxf);
  const quiet = [console.log, console.warn];
  console.log = () => {};
  console.warn = () => {};
  const { facts } = await loadFacts(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    'M',
    'shirt',
  );
  [console.log, console.warn] = quiet;
  const card = JSON.parse(readFileSync(resolve(HERE, 'fixtures/ss26-005.json'), 'utf8')).facts;
  const byName = new Map(facts.pieces.map((p) => [p.name, p.piece]));
  return {
    category: 'shirts',
    pieces: card.pieces
      .filter((p) => byName.has(p.name))
      .map((p) => ({ lineKey: p.pieceKey, name: p.name, piece: byName.get(p.name) })),
  };
}

// The blazer (46 pieces, lined, numbered names) — the corpus card whose skeleton has readings.
async function loadBlazer() {
  const plans = process.env.SKELETON_PLANS ?? resolve(REPO, '../tmp/plans');
  const dxf = resolve(plans, 'pdf-to-dxf/corpus/dxf-clo/blazer.dxf');
  if (!existsSync(dxf)) return null;
  const nodeOut = resolve(tmpdir(), `skeleton-ui-node-${process.pid}.mjs`);
  await esbuild({
    entryPoints: [resolve(HERE, 'seams-entry.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: nodeOut,
    logLevel: 'warning',
    absWorkingDir: REPO,
  });
  const { loadFacts } = await import(nodeOut);
  const buf = readFileSync(dxf);
  const quiet = [console.log, console.warn];
  console.log = () => {};
  console.warn = () => {};
  const { facts } = await loadFacts(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    'M',
    'jacket-lined',
  );
  [console.log, console.warn] = quiet;
  return {
    category: 'blazers',
    lining: true,
    pieces: facts.pieces.map((p) => ({
      lineKey: p.pieceKey,
      name: p.name,
      piece: p.piece,
      cloth: p.cloth ?? 'main',
    })),
  };
}

let bad = 0;
const ck = (ok, what, d = '') => {
  if (!ok) bad++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}${d ? `  — ${d}` : ''}`);
};
const head = (s) => console.log(`\n${s}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
await page.route('http://probe.local/**', (route) =>
  route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: `<!doctype html><html><head><style>${css}</style></head><body class="bg-pageBg"><div id="root"></div></body></html>`,
  }),
);
await page.route('http://stub.invalid/**', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: '{"works":[]}' }),
);

// `ready` — what proves the stand is up. A door by default; a RELEASED card with steps has none at
// all since tabs-lite (de5ed2fe1: the header drops its door when the header already names the reason,
// and the empty state is not drawn over steps), so that mount waits for the field itself.
async function mount(m, { ready = '[data-skeleton-door]' } = {}) {
  await page.goto('http://probe.local/');
  await page.addScriptTag({ content: bundle });
  await page.evaluate((mm) => window.__sk.mount(mm), m);
  await page.waitForSelector(ready, { timeout: 20000 });
  await page.waitForTimeout(300);
}
const shot = async (name, el) => {
  const path = resolve(SHOT_DIR, `${name}.png`);
  if (el) await page.locator(el).screenshot({ path });
  else await page.screenshot({ path, fullPage: true });
  console.log(`        shot → ${path}`);
};
const ops = () => page.evaluate(() => window.__sk.ops());
const requests = () => page.evaluate(() => window.__sk.autosaveRequests());
const isDirty = () => page.evaluate(() => window.__sk.form().formState.isDirty);
// The auto ↔ manual switch (07 §5). The panel opens in auto; the switch outlives a close.
// THE SWITCH SITS BEHIND «options». tabs-lite (de5ed2fe1; 01-TASKS S2 «options folded») put the
// template line, «press open» and the auto switch under a closed `options` FoldCaret in the panel —
// state of the panel itself, so every fresh panel opens it again. Opened here, before any of them is read.
const openOptions = async () => {
  if (await page.locator('[data-skeleton-auto]').count()) return;
  await page
    .locator('[data-skeleton-panel] button[aria-expanded="false"]', { hasText: 'options' })
    .click();
};
const setAuto = async (on) => {
  const want = on ? 'on' : 'off';
  await openOptions();
  await page.waitForSelector('[data-skeleton-auto]', { timeout: 5000 });
  if ((await page.getAttribute('[data-skeleton-auto]', 'data-skeleton-auto')) === want) return;
  await page.click('[data-skeleton-auto]');
  await page.waitForSelector(`[data-skeleton-auto="${want}"]`, { timeout: 5000 });
};
// A card with steps asks «add or replace» before anything is read: `mode` answers it. The scenarios
// written before auto mode count the MANUAL default ticks, so the panel is switched to manual unless
// a scenario asks for auto.
const openPanel = async (where = 'header', mode = null, { auto = false } = {}) => {
  await page.click(`[data-skeleton-door="${where}"]`);
  if (mode) {
    await page.waitForSelector('[data-skeleton-modes="unchosen"]', { timeout: 5000 });
    await page.click(`[data-skeleton-mode="${mode}"]`);
  }
  await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 5000 });
  await setAuto(auto);
};
const autoSteps = () =>
  page
    .locator('[data-skeleton-step-auto]')
    .evaluateAll((n) => n.map((x) => Number(x.getAttribute('data-skeleton-step-auto'))));
const headAttr = async (a) =>
  page.locator('[data-skeleton-to-decide]').getAttribute(`data-skeleton-${a}`);
const closePanel = async () => {
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-skeleton-panel]', { state: 'detached', timeout: 5000 });
};

const MACHINE = 'TECH_CARD_OPERATION_TYPE_MACHINE';

// ── A ───────────────────────────────────────────────────────────────────────────────────────────
head('A — look, do not apply: the form does not move');
await mount({});
const before = JSON.stringify(await ops());
ck(
  await page.locator('[data-skeleton-door="header"]').isEnabled(),
  'header door is open on a card with pieces',
);
ck(
  (await page.locator('[data-skeleton-door="empty"]').count()) === 1,
  'the empty state carries the second door',
);
const headerDoor = page.locator('[data-skeleton-door="header"]');
await headerDoor.focus();
await page.keyboard.press('Enter');
await page.waitForSelector('[data-skeleton-check="0"]');
await closePanel();
await page.waitForTimeout(100);
ck(
  await headerDoor.evaluate((el) => el === document.activeElement),
  'Escape returns focus to header',
);
await openPanel('empty');
const shownSteps = await page.locator('[data-skeleton-step]').count();
ck(shownSteps === 6, 'the proposal shows 6 steps', `shown ${shownSteps}`);
const tick = page.locator('[data-skeleton-check="0"]');
const stepLabel = tick.locator('..');
const area = await stepLabel.boundingBox();
ck(
  area?.width >= 44 && area.height >= 32,
  'step number and checkbox have one target',
  JSON.stringify(area),
);
const prevTick = await tick.getAttribute('aria-checked');
await stepLabel.locator(':scope > span').last().click();
ck((await tick.getAttribute('aria-checked')) !== prevTick, 'clicking the number toggles its step');
await tick.click();
ck((await tick.getAttribute('aria-checked')) === prevTick, 'clicking the box restores its step');
await shot('a-panel');
// fiddle: untick, switch press open, pick the second reading — still nothing written
await page.click('[data-skeleton-press]');
await page.click('[data-skeleton-variant="2.1"]');
await page.waitForFunction(
  () =>
    document.querySelector('[data-skeleton-variant="2.1"]')?.getAttribute('aria-current') ===
    'true',
  null,
  { timeout: 5000 },
);
await page.click('[data-skeleton-variant="2.0"]');
await page.waitForFunction(
  () =>
    document.querySelector('[data-skeleton-variant="2.0"]')?.getAttribute('aria-current') ===
    'true',
  null,
  { timeout: 5000 },
);
await page.click('[data-skeleton-press]');
await closePanel();
await page.waitForTimeout(200);
ck(
  await page.evaluate(() => document.activeElement?.dataset.skeletonDoor === 'empty'),
  'Escape returns focus to the empty state',
);
ck(JSON.stringify(await ops()) === before, 'operations unchanged after look + fiddle + close');
ck((await requests()).length === 0, 'autosave never asked', JSON.stringify(await requests()));
ck(!(await isDirty()), 'the form is not dirty');

// ── B ───────────────────────────────────────────────────────────────────────────────────────────
head('B — apply all accepted');
await mount({ machines: [{ machineType: 'TECH_CARD_MACHINE_TYPE_OVERLOCK' }] });
await openPanel();
const accepted = await page.locator('[data-skeleton-accepted="1"]').count();
ck(accepted === 5, 'five steps ticked by default (the guess is not)', `ticked ${accepted}`);
ck(
  (await page.locator('[data-skeleton-step="5"]').getAttribute('data-skeleton-accepted')) === '0',
  'the 0.4 hem step is unticked — shown, not applied',
);
ck(
  (await page.locator('[data-skeleton-checkflag]').count()) >= 4,
  'every MACHINE step says «check the machine»',
);
const ev = await page.locator('[data-skeleton-evidence="0"]').innerText();
ck(/128 = 128 mm/.test(ev) && /1 notch/.test(ev), 'evidence in words', ev);
ck(
  (await page.locator('[data-skeleton-leftout]').getAttribute('data-skeleton-leftout')) === '1',
  'the pocket is an honest gap',
);
ck(
  (await page.locator('[data-skeleton-nocontour]').count()) === 1,
  'the label without a contour is named',
);
await shot('b-panel-before-apply', '[data-skeleton-panel]');
await page.click('[data-skeleton-apply-all]');
await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
await shot('b-panel-after-apply', '[data-skeleton-panel]');
const rows = await ops();
ck(rows.length === 5, 'five rows in the form', `rows ${rows.length}`);
const machines = rows.filter((r) => r.operationType === MACHINE);
ck(
  machines.length === 4 &&
    machines.every((r) => r.machineType === 'TECH_CARD_MACHINE_TYPE_OVERLOCK'),
  'MACHINE rows carry the card default machine',
  machines.map((r) => r.machineType).join(','),
);
ck(
  rows.some(
    (r) =>
      r.operationType === 'TECH_CARD_OPERATION_TYPE_PRESS_OPEN' &&
      r.pressEquipment === 'TECH_CARD_PRESS_EQUIPMENT_IRON',
  ),
  'press open carries pressing equipment (server-required)',
);
ck(
  rows.every((r) => r.zone && r.zone !== 'TECH_CARD_GARMENT_ZONE_UNKNOWN'),
  'every row has a zone',
);
ck(
  rows.every((r) => !r.work && !r.smv),
  'work and SMV stay empty for the technologist',
);
const viol = await page.evaluate(() => window.__sk.sweep());
const hard = viol.filter((v) => v.rule !== 4);
ck(hard.length === 0, 'assemblySweep: no violations of rules 1–3/6/7', JSON.stringify(hard));
console.log(
  `        rule 4 (release gate, words): ${
    viol
      .filter((v) => v.rule === 4)
      .map((v) => v.message)
      .join(' | ') || '—'
  }`,
);
ck((await page.evaluate(() => window.__sk.opErrors())) === 0, 'zod: the applied rows validate');
ck(
  (await requests()).includes('skeleton'),
  'autosave asked with «skeleton»',
  JSON.stringify(await requests()),
);
await closePanel();
// A card with units opens on the SCHEMATIC: the mark rides the step's label there.
const schematicDrafts = await page.evaluate(
  () => (document.body.textContent ?? '').match(/· draft/g)?.length ?? 0,
);
ck(schematicDrafts === 5, 'the schematic labels five steps «· draft»', `seen ${schematicDrafts}`);
await shot('b-schematic-draft');
await page.click('[role="radiogroup"][aria-label="sequence view"] [role="radio"]:has-text("list")');
await page.waitForSelector('[data-rail-step="0"]', { timeout: 5000 });
ck(
  (await page.locator('[data-rail-draft]').count()) === 5,
  'the list rail marks five rows «draft»',
);
await shot('b-rail-draft');
await page.evaluate(() => window.__sk.touch(1));
await page.waitForTimeout(250);
const drafts = await page
  .locator('[data-rail-draft]')
  .evaluateAll((n) => n.map((x) => x.getAttribute('data-rail-draft')));
ck(
  drafts.length === 4 && !drafts.includes('1'),
  'a touch takes the mark off that row only',
  drafts.join(','),
);
await page.evaluate(() =>
  window.__sk.form().setValue('operations.1.smv', '', { shouldDirty: true }),
);
await page.waitForTimeout(250);
ck(
  (await page.locator('[data-rail-draft]').count()) === 4,
  'undoing the touch does not bring the mark back',
);
// reopen: same proposal, applied marks kept, no second read
await openPanel();
ck(
  (await page.locator('[data-skeleton-step-applied]').count()) === 5,
  'reopened panel keeps «applied» marks',
);
ck(
  (await page.evaluate(() => window.__sk.providerCalls())) === 1,
  'reopening does not read the pattern again',
);
await closePanel();
{
  const n = (await ops()).length;
  await page.evaluate(() => window.__sk.remountField());
  await page.waitForTimeout(300);
  ck(
    (await ops()).length === n,
    'a remounted field does not replay the apply',
    `${n} → ${(await ops()).length}`,
  );
}

// ── M0 ──────────────────────────────────────────────────────────────────────────────────────────
// 03-P2 §6 SUSPECTED DEFECT, MEASURED: «autosave re-mints row ids on a length change, so the draft
// marks keyed by field id die seconds after apply». The apply changes the length BEFORE the save; the
// save then lands the same length, and settle writes leaves. Measured on the real mapper both ways and
// the real settleFormAfterSave: are the rows the same DOM nodes (React key = field id), and do the
// draft marks survive?
head('M0 — an autosave after apply: row ids and draft marks survive the settle');
await mount({ machines: [{ machineType: 'TECH_CARD_MACHINE_TYPE_OVERLOCK' }] });
await openPanel();
await page.click('[data-skeleton-apply-all]');
await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
await closePanel();
await page.click('[role="radiogroup"][aria-label="sequence view"] [role="radio"]:has-text("list")');
await page.waitForSelector('[data-rail-step="0"]', { timeout: 5000 });
{
  const marksBefore = await page.locator('[data-rail-draft]').count();
  await page.evaluate(() =>
    document.querySelectorAll('[data-rail-step]').forEach((n) => (n.__probeTag = 1)),
  );
  await page.evaluate(() => window.__sk.settleLikeAutosave());
  await page.waitForTimeout(400);
  const sameNodes = await page.evaluate(() =>
    [...document.querySelectorAll('[data-rail-step]')].every((n) => n.__probeTag === 1),
  );
  const marksAfter = await page.locator('[data-rail-draft]').count();
  console.log(
    `        measured: rows kept their DOM nodes (ids not re-minted): ${sameNodes}; draft marks ${marksBefore} → ${marksAfter}`,
  );
  ck(marksBefore === 5, 'five draft marks before the save', `${marksBefore}`);
  ck(sameNodes, 'the settle does not re-mint the applied rows');
  ck(
    marksAfter === marksBefore,
    'the draft marks survive the autosave settle',
    `${marksBefore} → ${marksAfter}`,
  );
}

// ── M ───────────────────────────────────────────────────────────────────────────────────────────
// 03-P2 §7: «draft» is a FIELD of the step (0410), not session state. It rides the write, comes back
// on a reload, an edit takes it off, and a click on the chip says «reviewed» without touching the step.
head('M — the draft mark is stored on the step: reload keeps it, edit or click takes it off');
{
  ck(
    (await ops()).every((r) => r.draft === true),
    'every applied row carries draft = true in the form',
  );
  const wire = await page.evaluate(() => window.__sk.wireDrafts());
  ck(
    wire.length === 5 && wire.every((d) => d === true),
    'the write sends draft = true on every applied step',
    JSON.stringify(wire),
  );
  const reloaded = await page.evaluate(() => window.__sk.reloadedOps());
  await mount({ ops: reloaded });
  const labels = await page.evaluate(
    () => (document.body.textContent ?? '').match(/· draft/g)?.length ?? 0,
  );
  ck(labels === 5, 'a reload (mount from the DTO) keeps five «· draft» labels', `seen ${labels}`);
  await page.click(
    '[role="radiogroup"][aria-label="sequence view"] [role="radio"]:has-text("list")',
  );
  await page.waitForSelector('[data-rail-step="0"]', { timeout: 5000 });
  ck(
    (await page.locator('[data-rail-draft]').count()) === 5,
    'the rail of the reloaded card marks five rows «draft»',
  );
  ck(!(await isDirty()), 'loading drafts does not dirty the form');
  await page.evaluate(() => window.__sk.touch(1));
  await page.waitForTimeout(250);
  const afterEdit = await ops();
  ck(
    afterEdit[1].draft === false && afterEdit.filter((r) => r.draft).length === 4,
    'an edit takes the mark off that row only, in the data',
    afterEdit.map((r) => (r.draft ? 1 : 0)).join(''),
  );
  ck((await page.locator('[data-rail-draft]').count()) === 4, 'the rail shows four chips');
  const beforeClick = JSON.stringify({ ...(await ops())[3], draft: null });
  await page.click('[data-rail-step="3"]');
  await page.click('[data-editor-draft="3"]', { timeout: 5000 });
  await page.waitForTimeout(250);
  const afterClick = await ops();
  ck(afterClick[3].draft === false, 'mark reviewed in the selected step clears its draft');
  ck(
    JSON.stringify({ ...afterClick[3], draft: null }) === beforeClick,
    'reviewing touches no other field of the step',
  );
  ck((await page.locator('[data-rail-draft]').count()) === 3, 'three chips left');
  ck(await isDirty(), 'reviewing dirties the form, so the autosave carries it');
  await shot('m-rail-reviewed', '[data-rail-step="0"]');
}
{
  // A released card: the chip is there, but «reviewed» is an edit and does nothing.
  const reloaded = await page.evaluate(() => window.__sk.reloadedOps());
  const SEQUENCE_VIEW = '[role="radiogroup"][aria-label="sequence view"]';
  await mount({ ops: reloaded, frozen: true }, { ready: SEQUENCE_VIEW });
  await page.click(`${SEQUENCE_VIEW} [role="radio"]:has-text("list")`);
  await page.waitForSelector('[data-rail-step="0"]', { timeout: 5000 });
  const n = await page.locator('[data-rail-draft]').count();
  const first = await page.locator('[data-rail-draft]').first().getAttribute('data-rail-draft');
  await page.click(`[data-rail-step="${first}"]`);
  const review = page.locator(`[data-editor-draft="${first}"]`);
  await review.waitFor({ timeout: 5000 });
  ck(await review.isDisabled(), 'review is disabled on the frozen step');
  await review.click({ force: true });
  await page.waitForTimeout(200);
  ck(
    (await page.locator('[data-rail-draft]').count()) === n && n === 3,
    'a frozen card keeps its marks: reviewing is an edit',
    `${n}`,
  );
}

// ── U ───────────────────────────────────────────────────────────────────────────────────────────
// 03-P2 §6: one record kind 'skeleton' in the field's history; the panel's «undo» takes the whole
// batch back while its rows are still draft — photos (mediaId) and mediaCleared included.
head('U — undo of a skeleton apply: append, replace over photos, refused after an edit');
const U_OWN = [
  {
    operationType: MACHINE,
    machineType: 'TECH_CARD_MACHINE_TYPE_LOCKSTITCH',
    zone: 'TECH_CARD_GARMENT_ZONE_POCKET',
    inputKeys: ['PKT'],
  },
  {
    operationType: 'TECH_CARD_OPERATION_TYPE_HANDWORK',
    zone: 'TECH_CARD_GARMENT_ZONE_OTHER',
    inputKeys: ['LBL'],
  },
];
{
  // U1 append → undo: the card is exactly as before, no draft left; re-apply works again.
  await mount({ ops: U_OWN });
  const before = JSON.stringify(await ops());
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  const added = (await ops()).length - 2;
  ck(added > 0, 'append wrote the batch after the two own steps', `+${added}`);
  ck((await page.locator('[data-skeleton-undo]').count()) === 1, 'the panel offers «undo»');
  await shot('u-append-undo-offered', '[data-skeleton-panel]');
  await page.click('[data-skeleton-undo]');
  await page.waitForSelector('[data-skeleton-undone]', { timeout: 5000 });
  const after = await ops();
  ck(after.length === 2, 'undo: the length is as before', `${after.length}`);
  ck(JSON.stringify(after) === before, 'undo: the own steps are byte-identical');
  ck(
    after.every((r) => !r.draft),
    'undo: no draft left',
  );
  ck((await page.locator('[data-skeleton-undo]').count()) === 0, '«undo» is gone after it ran');
  ck(
    (await page.locator('[data-skeleton-step-applied]').count()) === 0,
    'the panel un-marks the steps it took back',
  );
  await shot('u-append-undone', '[data-skeleton-panel]');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  ck((await ops()).length === 2 + added, 'the same batch applies again after an undo');
  await closePanel();
}
{
  // U2 replace over a step with photos → undo: the photos come back by mediaId, mediaCleared off.
  const PH = { mediaId: 7, caption: 'cuff', annotations: [] };
  await mount({
    ops: [
      {
        operationType: MACHINE,
        machineType: 'TECH_CARD_MACHINE_TYPE_LOCKSTITCH',
        zone: 'TECH_CARD_GARMENT_ZONE_POCKET',
        inputKeys: ['PKT', 'FP'],
        outputUnitKey: 'FRONT-P',
        outputUnitName: 'Front with pocket',
        media: [PH, { ...PH, mediaId: 8 }],
      },
    ],
  });
  const before = await ops();
  await openPanel('header', 'replace');
  // ONE PRESS REPLACES since tabs-lite (de5ed2fe1, assembly-skeleton-panel.tsx: «said beside the one
  // apply (no second confirm: the applied steps are drafts and the apply is undoable)»). What goes is
  // said BEFORE the press, in the footer beside the apply. A second press would replace again.
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  ck(
    (await page.evaluate(() => window.__sk.form().getValues('mediaCleared'))) === true,
    'replace over photos declared mediaCleared',
  );
  await page.click('[data-skeleton-undo]');
  await page.waitForSelector('[data-skeleton-undone]', { timeout: 5000 });
  const after = await ops();
  const ids = (rows) => rows.flatMap((r) => (r.media ?? []).map((m) => m.mediaId)).join(',');
  ck(
    after.length === 1 && ids(after) === ids(before) && ids(after) === '7,8',
    'undo: the step comes back with its photos (same mediaId)',
    ids(after),
  );
  ck(after[0].outputUnitKey === 'FRONT-P', 'undo: its unit comes back');
  ck(
    (await page.evaluate(() => window.__sk.form().getValues('mediaCleared'))) === false,
    'undo: mediaCleared is off again — the save keeps the photos',
  );
  await closePanel();
}
{
  // U3 an edit of one applied row: the record is no longer valid — the button goes, and a press
  // that races the edit is refused in words, nothing written.
  await mount({ ops: U_OWN });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  const n = (await ops()).length;
  await page.evaluate(() => {
    window.__sk.touch(3);
    document.querySelector('[data-skeleton-undo]')?.click();
  });
  await page.waitForSelector('[data-skeleton-undo-refused]', { timeout: 5000 });
  const t = await page.locator('[data-skeleton-undo-refused]').innerText();
  ck(/card changed since the apply/.test(t), 'undo refused in words after an edit', t);
  ck((await ops()).length === n, 'the refusal writes nothing');
  ck((await page.locator('[data-skeleton-undo]').count()) === 0, 'no «undo» button any more');
  await shot('u-refused', '[data-skeleton-panel]');
  await closePanel();
}
{
  // U4 «reviewed» on one applied row is a decision on the batch, too: undo goes.
  await mount({ ops: U_OWN });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  await closePanel();
  await openPanel('header');
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 1,
    'control: a reopened panel still offers «undo» for the untouched batch',
  );
  await closePanel();
  await page.click(
    '[role="radiogroup"][aria-label="sequence view"] [role="radio"]:has-text("list")',
  );
  await page.waitForSelector('[data-rail-draft="2"]', { timeout: 5000 });
  await page.click('[data-rail-step="2"]');
  await page.click('[data-editor-draft="2"]', { timeout: 5000 });
  await openPanel('header');
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 0,
    'a step marked reviewed takes «undo» away',
  );
  await closePanel();
}

{
  // U5 (Codex P2) an edit OUTSIDE the old «what the step is» fields — the seam allowance — is an
  // edit of the batch: the mark goes, and undo is refused in words (it would erase the allowance).
  await mount({ ops: U_OWN });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  const n = (await ops()).length;
  await page.evaluate(() => {
    window.__sk.form().setValue('operations.3.seamAllowanceMm', '8', { shouldDirty: true });
    document.querySelector('[data-skeleton-undo]')?.click();
  });
  await page.waitForSelector('[data-skeleton-undo-refused], [data-skeleton-undone]', {
    timeout: 5000,
  });
  const refused = await page.locator('[data-skeleton-undo-refused]').count();
  const r = await ops();
  ck(refused === 1, 'an allowance edit on an applied row: undo refused in words');
  ck(
    r.length === n && r[3].seamAllowanceMm === '8',
    'the allowance survives — nothing was taken back',
    `${r.length} rows, allowance ${r[3]?.seamAllowanceMm}`,
  );
  ck(r[3].draft === false, 'the allowance edit takes the draft mark off');
  await closePanel();
}
{
  // U6 an autosave in between (the real mappers + settle): the batch is still the apply's own.
  await mount({ ops: U_OWN });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  await page.evaluate(() => window.__sk.settleLikeAutosave());
  await page.waitForTimeout(300);
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 1,
    'after an autosave settle «undo» is still offered',
  );
  await page.click('[data-skeleton-undo]');
  await page.waitForSelector('[data-skeleton-undone]', { timeout: 5000 });
  ck((await ops()).length === 2, 'and it takes the batch back');
  await closePanel();
}
{
  // U7 the step editor's suggestion (one sewing thread on the card) is not a human edit for the
  // DRAFT mark (a wrong label loses nothing) — but UNDO is strict (orchestrator, 10.10): the batch
  // is no longer exactly what the apply wrote, so undo goes. Revoking the suggestion (another step
  // opened) brings the batch back to its snapshot, and undo with it.
  await mount({
    ops: U_OWN,
    bom: [
      {
        lineKey: 'TH1',
        name: 'sewing thread',
        section: 'TECH_CARD_BOM_SECTION_THREAD',
        kind: 'TECH_CARD_BOM_KIND_SEWING_THREAD',
      },
    ],
  });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  await page.waitForTimeout(400);
  const r = await ops();
  const opened = r.findIndex((x, i) => i >= 2 && (x.bomLineKeys ?? []).includes('TH1'));
  ck(opened >= 2, 'control: the editor suggested the thread on an applied step', `row ${opened}`);
  ck(opened >= 2 && r[opened].draft === true, 'a suggestion does not take the draft mark off');
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 0,
    'strict undo: a suggestion on an applied row takes «undo» away',
  );
  await closePanel();
  await page.click(
    '[role="radiogroup"][aria-label="sequence view"] [role="radio"]:has-text("list")',
  );
  await page.waitForSelector('[data-rail-step="3"]', { timeout: 5000 });
  await page.click('[data-rail-step="3"]');
  await page.waitForTimeout(300);
  await openPanel('header');
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 1,
    'another step opened: the suggestion is revoked, the batch is as applied, «undo» is back',
  );
  await page.click('[data-skeleton-undo]');
  await page.waitForSelector('[data-skeleton-undone]', { timeout: 5000 });
  ck((await ops()).length === 2, 'and it takes the batch back');
  await closePanel();
}

{
  // U8 (Codex re-check) a suggestion and a HUMAN edit of another field land in one commit: the
  // person turns the applied press step into a machine step, and the editor suggests the card's
  // only thread for it. The exemption covers the thread only — the type change is an edit: the mark
  // goes, the batch snapshot is not rewritten, and undo is refused in words.
  await mount({
    ops: U_OWN,
    bom: [
      {
        lineKey: 'TH1',
        name: 'sewing thread',
        section: 'TECH_CARD_BOM_SECTION_THREAD',
        kind: 'TECH_CARD_BOM_KIND_SEWING_THREAD',
      },
    ],
  });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  await closePanel();
  await page.click(
    '[role="radiogroup"][aria-label="sequence view"] [role="radio"]:has-text("list")',
  );
  await page.waitForSelector('[data-rail-step="3"]', { timeout: 5000 });
  await page.click('[data-rail-step="3"]');
  await page.waitForTimeout(300);
  const pressRow = (await ops())[3];
  ck(
    pressRow.operationType === 'TECH_CARD_OPERATION_TYPE_PRESS_OPEN' && pressRow.draft === true,
    'control: row 3 is the applied press step, still draft',
    `${pressRow.operationType}`,
  );
  await openPanel('header');
  ck((await page.locator('[data-skeleton-undo]').count()) === 1, 'control: «undo» offered');
  await page.evaluate((MACHINE) => {
    window.__sk.form().setValue('operations.3.operationType', MACHINE, { shouldDirty: true });
    document.querySelector('[data-skeleton-undo]')?.click();
  }, MACHINE);
  await page.waitForSelector('[data-skeleton-undo-refused], [data-skeleton-undone]', {
    timeout: 5000,
  });
  await page.waitForTimeout(300);
  const r = await ops();
  ck(
    (r[3]?.bomLineKeys ?? []).includes('TH1'),
    'control: the thread was suggested in that commit',
    JSON.stringify(r[3]?.bomLineKeys),
  );
  ck(
    (await page.locator('[data-skeleton-undo-refused]').count()) === 1,
    'suggestion + human type change: undo refused in words',
  );
  ck(
    r.length === 7 && r[3]?.operationType === MACHINE,
    'the human type change survives',
    `${r.length} rows, ${r[3]?.operationType}`,
  );
  ck(r[3]?.draft === false, 'the human type change takes the draft mark off');
  await closePanel();
}

{
  // U9 (Codex) the auto thread TH1 is suggested on an applied overlock step; the person links TH2 by
  // hand — the editor revokes TH1 in the same commit (a thread is linked now). The revocation is a
  // DELTA (remove TH1), not «the list is [TH2]»: the hand TH2 is an edit — draft off; undo stays gone.
  await mount({
    ops: U_OWN,
    machines: [{ machineType: 'TECH_CARD_MACHINE_TYPE_OVERLOCK' }],
    bom: [
      {
        lineKey: 'TH1',
        name: 'overlock thread',
        section: 'TECH_CARD_BOM_SECTION_THREAD',
        kind: 'TECH_CARD_BOM_KIND_OVERLOCK_THREAD',
      },
      {
        lineKey: 'TH2',
        name: 'sewing thread',
        section: 'TECH_CARD_BOM_SECTION_THREAD',
        kind: 'TECH_CARD_BOM_KIND_SEWING_THREAD',
      },
    ],
  });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  await page.waitForTimeout(400);
  let r = await ops();
  ck(
    JSON.stringify(r[2]?.bomLineKeys) === '["TH1"]' && r[2]?.draft === true,
    'control: TH1 suggested on the opened applied step, draft kept',
    JSON.stringify(r[2]?.bomLineKeys),
  );
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 0,
    'strict undo: gone while the suggestion stands',
  );
  await page.evaluate(() => {
    const f = window.__sk.form();
    f.setValue('operations.2.bomLineKeys', [...f.getValues('operations.2.bomLineKeys'), 'TH2'], {
      shouldDirty: true,
    });
  });
  await page.waitForTimeout(400);
  r = await ops();
  ck(
    JSON.stringify(r[2]?.bomLineKeys) === '["TH2"]',
    'control: the editor revoked TH1 once a thread was linked by hand',
    JSON.stringify(r[2]?.bomLineKeys),
  );
  ck(r[2]?.draft === false, 'a hand thread link takes the draft mark off');
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 0,
    'undo is refused (not offered) — it would delete the hand TH2',
  );
  await closePanel();
}

{
  // U10 (Codex) undo writes the WHOLE card it remembers — the older steps and the flags too. After
  // an append, the person clears the photos of an OLDER step: the batch rows are untouched, but undo
  // would put the photos back over that intent. Refused in words, nothing written.
  const PHOTO = { mediaId: 9, caption: '', annotations: [] };
  await mount({ ops: [{ ...U_OWN[0], media: [PHOTO] }, U_OWN[1]] });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  const n = (await ops()).length;
  await page.evaluate(() => {
    const f = window.__sk.form();
    f.setValue('operations.0.media', [], { shouldDirty: true });
    f.setValue('mediaCleared', true, { shouldDirty: true });
    document.querySelector('[data-skeleton-undo]')?.click();
  });
  await page.waitForSelector('[data-skeleton-undo-refused], [data-skeleton-undone]', {
    timeout: 5000,
  });
  const t = await page
    .locator('[data-skeleton-undo-refused]')
    .innerText()
    .catch(() => '');
  ck(/card changed since the apply/.test(t), 'photos cleared on an older step: undo refused', t);
  const r = await ops();
  ck(r.length === n, 'nothing taken back', `${r.length} of ${n}`);
  ck(
    (r[0]?.media ?? []).length === 0 &&
      (await page.evaluate(() => window.__sk.form().getValues('mediaCleared'))) === true,
    'the clearing intent stands',
  );
  await closePanel();
}
{
  // U11 an issue flagged on an applied step after the apply: undo would leave it pointing at a step
  // that is gone (or rewrite the issue list). Refused in words.
  await mount({ ops: U_OWN });
  await openPanel('header', 'append');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  const n = (await ops()).length;
  await page.evaluate(() => {
    const f = window.__sk.form();
    f.setValue(
      'issues',
      [...(f.getValues('issues') ?? []), { operationNumber: 40, description: 'seam puckers' }],
      { shouldDirty: true },
    );
    document.querySelector('[data-skeleton-undo]')?.click();
  });
  await page.waitForSelector('[data-skeleton-undo-refused], [data-skeleton-undone]', {
    timeout: 5000,
  });
  ck(
    (await page.locator('[data-skeleton-undo-refused]').count()) === 1,
    'an issue on an applied step: undo refused in words',
  );
  ck((await ops()).length === n, 'the step the issue points at is still there');
  ck(
    (await page.evaluate(() => window.__sk.form().getValues('issues').length)) === 1,
    'the issue stands',
  );
  await closePanel();
}

{
  // U12 the open step shows an auto-suggested thread (marked «suggested») when the person replaces
  // the steps. The snapshot «before» takes the step as the PERSON left it — the suggestion revoked —
  // so undo brings the step back and the editor suggests the thread again, WITH its mark, instead of
  // restoring it as a plain, unmarked link. The replace confirmation says how long undo lives.
  await mount({
    ops: [U_OWN[0]],
    bom: [
      {
        lineKey: 'TH1',
        name: 'sewing thread',
        section: 'TECH_CARD_BOM_SECTION_THREAD',
        kind: 'TECH_CARD_BOM_KIND_SEWING_THREAD',
      },
    ],
  });
  await page.click(
    '[role="radiogroup"][aria-label="sequence view"] [role="radio"]:has-text("list")',
  );
  await page.waitForSelector('[data-rail-step="0"]', { timeout: 5000 });
  await page.click('[data-rail-step="0"]');
  await page.waitForTimeout(300);
  ck(
    JSON.stringify((await ops())[0]?.bomLineKeys) === '["TH1"]' &&
      (await page.locator('[data-suggested="thread"]').count()) === 1,
    'control: the open step shows the thread as a marked suggestion',
  );
  await openPanel('header', 'replace');
  // ONE PRESS REPLACES since tabs-lite (de5ed2fe1, assembly-skeleton-panel.tsx: «said beside the one
  // apply (no second confirm: the applied steps are drafts and the apply is undoable)»). What goes is
  // said BEFORE the press, in the footer beside the apply. A second press would replace again.
  // RETARGETED: the confirmation and its «undo is available until the next save» went with the second
  // press. The equivalent now: the line says what goes before the press, and the apply is offered back.
  {
    const t = await page.locator('[data-skeleton-replace-loses]').innerText();
    ck(/removes 1 step\b/.test(t), 'the replace says what goes beside the one apply', t);
  }
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  ck(
    await page.locator('[data-skeleton-replace-loses]').isVisible(),
    'replace still explains what the next press removes after a successful apply',
  );
  // The applied machine step opens and gets the thread suggested too (strict undo: gone); open the
  // applied press step instead — the suggestion is revoked and the batch is as applied again.
  await closePanel();
  await page.click(
    '[role="radiogroup"][aria-label="sequence view"] [role="radio"]:has-text("list")',
  );
  await page.waitForSelector('[data-rail-step="1"]', { timeout: 5000 });
  await page.click('[data-rail-step="1"]');
  await page.waitForTimeout(300);
  await openPanel('header');
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 1,
    'and the replace is offered back as «undo»',
  );
  await page.click('[data-skeleton-undo]');
  await page.waitForSelector('[data-skeleton-undone]', { timeout: 5000 });
  await page.waitForTimeout(300);
  const r = await ops();
  ck(r.length === 1, 'undo brings the one step back');
  ck(
    JSON.stringify(r[0]?.bomLineKeys) === '["TH1"]' &&
      (await page.locator('[data-suggested="thread"]').count()) === 1,
    'the thread is back as a MARKED suggestion, not a plain link',
    `${JSON.stringify(r[0]?.bomLineKeys)}, marks ${await page.locator('[data-suggested="thread"]').count()}`,
  );
  await closePanel();
}

// ── C ───────────────────────────────────────────────────────────────────────────────────────────
head('C — apply this step, readings, a ticked guess');
await mount({});
await openPanel();
ck(
  (await page.locator('[data-skeleton-variants="2"] [data-skeleton-variant]').count()) === 2,
  'ambiguous join shows two readings',
);
ck(
  (await page.locator('[data-skeleton-variant="2.0"]').getAttribute('aria-current')) === 'true',
  'the first reading is preselected',
);
ck(
  await page.locator('[data-skeleton-apply-one="2"]').isDisabled(),
  '«apply this step» refuses a step whose unit is not made yet',
);
await page.click('[data-skeleton-apply-one="0"]');
await page.waitForSelector('[data-skeleton-applied="1"]', { timeout: 5000 });
let r = await ops();
ck(
  r.length === 1 && r[0].outputUnitKey === 'SHOULDERS',
  'one step applied, the first',
  JSON.stringify(r.map((x) => x.outputUnitKey)),
);
ck(
  await page.locator('[data-skeleton-apply-one="2"]').isEnabled(),
  'now the next join may go on its own',
);
await page.click('[data-skeleton-check="5"]');
ck(
  (await page.locator('[data-skeleton-step="5"]').getAttribute('data-skeleton-accepted')) === '1',
  'a guess can be ticked by hand',
);
await page.click('[data-skeleton-apply-all]');
await page.waitForSelector('[data-skeleton-applied="5"]', { timeout: 5000 });
r = await ops();
ck(
  r.length === 6,
  'apply all adds the rest (ticked guess included), not the applied one twice',
  `rows ${r.length}`,
);
ck(
  (await page.evaluate(() => window.__sk.sweep())).filter((v) => v.rule !== 4).length === 0,
  'still no violations',
);
await closePanel();

// ── AU ──────────────────────────────────────────────────────────────────────────────────────────
head('AU — auto mode: one press, the whole skeleton picked, every guess marked');
await mount({});
await page.click('[data-skeleton-door="empty"]');
await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 5000 });
{
  const stepsShown = await page.locator('[data-skeleton-step]').count();
  // The mode switch sits behind the «options» fold since tabs-lite (de5ed2fe1); read it there.
  await openOptions();
  ck(
    (await page.getAttribute('[data-skeleton-auto]', 'data-skeleton-auto')) === 'on',
    'the panel opens in auto mode',
  );
  ck(
    (await page.locator('[data-skeleton-accepted="1"]').count()) === stepsShown,
    'every step is ticked, the 0.4 hem guess included',
    `${await page.locator('[data-skeleton-accepted="1"]').count()} of ${stepsShown}`,
  );
  ck((await headAttr('to-decide')) === '0', 'nothing is left «to decide»');
  ck(
    JSON.stringify(await autoSteps()) === '[2,5]',
    'AUTO on exactly the open reading and the guess',
    JSON.stringify(await autoSteps()),
  );
  ck((await headAttr('auto-picked')) === '2', 'the header counts 2 auto-picked');
  const headText = (await page.locator('[data-skeleton-to-decide]').innerText()).replace(
    /\s+/g,
    ' ',
  );
  ck(/all picked · 2 auto-picked/.test(headText), 'the header says it in words', headText);
  const kinds = await page
    .locator('[data-skeleton-auto-kind]')
    .evaluateAll((n) =>
      n.map(
        (x) =>
          `${x.getAttribute('data-skeleton-auto-kind')}:${x.getAttribute('data-skeleton-auto-kind-n')}`,
      ),
    );
  ck(
    (await page.locator('[data-skeleton-auto-notice="2"]').count()) === 1 &&
      kinds.join() === 'decision:reading:1,guess:process:1',
    'the notice lists the guesses by kind',
    kinds.join(),
  );
  ck(
    (await page.locator('[data-skeleton-step-autoguess]').count()) === 2,
    'each auto-picked line says it is a guess to check',
  );
  ck(
    Number(await page.getAttribute('[data-skeleton-apply-all]', 'data-skeleton-apply-all')) ===
      stepsShown,
    '«apply all accepted» would write the whole skeleton',
  );
  ck(JSON.stringify(await ops()) === '[]', 'auto picks write nothing to the form');
  ck((await requests()).length === 0, 'autosave never asked');
  await shot('auto-mode-mock', '[data-skeleton-panel]');

  // A person's untick: the mark goes, the count drops, and it survives auto → manual → auto.
  await page.click('[data-skeleton-check="5"]');
  ck(
    JSON.stringify(await autoSteps()) === '[2]' && (await headAttr('auto-picked')) === '1',
    'unticking an auto step takes its mark off and the count down',
    `${JSON.stringify(await autoSteps())} · ${await headAttr('auto-picked')}`,
  );
  ck(
    /1 unticked · 1 auto-picked/.test(await page.locator('[data-skeleton-to-decide]').innerText()),
    'the header says one is unticked',
  );
  await setAuto(false);
  ck((await headAttr('to-decide')) === '2', 'manual: the 2 open choices are «to decide» again');
  ck(
    (await autoSteps()).length === 0 && (await headAttr('auto-picked')) === null,
    'manual: no AUTO marks',
  );
  ck(
    (await page.locator('[data-skeleton-step="2"]').getAttribute('data-skeleton-accepted')) ===
      '1' &&
      (await page.locator('[data-skeleton-step="5"]').getAttribute('data-skeleton-accepted')) ===
        '0',
    'manual: the default ticks (sure and likely ticked, the guess not)',
  );
  await setAuto(true);
  ck(
    (await page.locator('[data-skeleton-step="5"]').getAttribute('data-skeleton-accepted')) ===
      '0' && JSON.stringify(await autoSteps()) === '[2]',
    'back in auto: the person’s untick is kept, the rest auto again',
    JSON.stringify(await autoSteps()),
  );
  await page.click('[data-skeleton-check="5"]');
  ck(
    (await page.locator('[data-skeleton-step="5"]').getAttribute('data-skeleton-accepted')) ===
      '1' && JSON.stringify(await autoSteps()) === '[2]',
    'ticked by hand it is the person’s: no AUTO mark',
  );

  // Flipping a reading still rebuilds through the pins; the chosen reading is the person's now.
  await page.click('[data-skeleton-variant="2.1"]');
  await page.waitForFunction(
    () =>
      document.querySelector('[data-skeleton-variant="2.1"]')?.getAttribute('aria-current') ===
      'true',
    null,
    { timeout: 5000 },
  );
  ck(
    /Body with pocket/.test(await page.locator('[data-skeleton-step="2"]').innerText()) &&
      (await page.evaluate(() => window.__sk.providerCalls())) === 2,
    'the second reading rebuilt the proposal',
  );
  {
    // The flipped join is the person's decision; the steps it rebuilt are new, so auto again.
    const marked = await autoSteps();
    ck(
      !marked.includes(2) && Number(await headAttr('auto-picked')) === marked.length,
      'the chosen reading is the person’s: no AUTO on it',
      JSON.stringify(marked),
    );
  }
  ck(
    (await page.locator('[data-skeleton-accepted="0"]').count()) === 0 &&
      (await headAttr('to-decide')) === '0',
    'still every step ticked, nothing to decide',
  );
  ck((await page.locator('[data-skeleton-violation]').count()) === 0, 'no step breaks the order');
  const n = await page.locator('[data-skeleton-step]').count();
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  ck(
    (await ops()).length === n,
    'apply all writes the whole skeleton',
    `${(await ops()).length} of ${n}`,
  );
  const hard = (await page.evaluate(() => window.__sk.sweep())).filter((v) => v.rule !== 4);
  ck(hard.length === 0, 'assemblySweep clean on the auto skeleton', JSON.stringify(hard));
  ck(
    (await page.locator('[data-skeleton-step-applied]').count()) === n,
    'every applied line is marked applied',
  );
  await closePanel();
  await openPanel('header', null, { auto: true });
  ck(
    (await page.getAttribute('[data-skeleton-auto]', 'data-skeleton-auto')) === 'on' &&
      (await page.locator('[data-skeleton-step-applied]').count()) === n,
    'reopened: still auto, the applied marks kept',
  );
  await closePanel();
}

// ── AT ──────────────────────────────────────────────────────────────────────────────────────────
head('AT — a tie is not auto-picked: it waits «to decide», with what is built on it');
await mount({ tie: true });
await page.click('[data-skeleton-door="empty"]');
await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 5000 });
{
  const acc = (i) =>
    page.locator(`[data-skeleton-step="${i}"]`).getAttribute('data-skeleton-accepted');
  await openOptions(); // behind the «options» fold since de5ed2fe1
  ck((await page.getAttribute('[data-skeleton-auto]', 'data-skeleton-auto')) === 'on', 'auto mode');
  ck(
    (await acc(2)) === '0' && (await acc(3)) === '0' && (await acc(4)) === '0',
    'the tie (step 2) is unticked, and so are the joins built on its unit',
    `${await acc(2)} ${await acc(3)} ${await acc(4)}`,
  );
  ck((await acc(0)) === '1', 'the steps before it stay ticked');
  ck((await headAttr('to-decide')) === '1', 'the header counts 1 to decide');
  const headText = (await page.locator('[data-skeleton-to-decide]').innerText()).replace(
    /\s+/g,
    ' ',
  );
  ck(/1 tie to decide/.test(headText), 'the header says «1 tie to decide»', headText);
  ck(
    !(await autoSteps()).includes(2),
    'the tie is not marked AUTO',
    JSON.stringify(await autoSteps()),
  );
  const notice = (await page.locator('[data-skeleton-tie="2"]').count())
    ? await page.locator('[data-skeleton-tie="2"]').innerText()
    : '';
  ck(
    /is a tie/.test(notice) && /fit the body alike/.test(notice),
    'the notice names the tie and why, in words',
    notice.replace(/\s+/g, ' '),
  );
  ck(
    (await page.locator('[data-skeleton-step-tie="2"]').count()) === 1,
    'its line says it is a tie left for the person',
  );
  await shot('auto-tie-mock', '[data-skeleton-panel]');
  // Taking the engine's reading from the notice ticks it — and the order waiting on it.
  await page.click('[data-skeleton-tie-variant="2.0"]');
  await page.waitForTimeout(150);
  ck(
    (await acc(2)) === '1' && (await acc(3)) === '1' && (await acc(4)) === '1',
    'taking the first reading ticks the tie and the joins built on it',
    `${await acc(2)} ${await acc(3)} ${await acc(4)}`,
  );
  ck(
    (await headAttr('to-decide')) === '0' &&
      (await page.locator('[data-skeleton-tie]').count()) === 0,
    'nothing is left to decide',
  );
  await closePanel();
  // The other reading: a rebuild with it pinned is the person's — no tie, ticked.
  await mount({ tie: true });
  await page.click('[data-skeleton-door="empty"]');
  await page.waitForSelector('[data-skeleton-tie-variant="2.1"]', { timeout: 5000 });
  await page.click('[data-skeleton-tie-variant="2.1"]');
  await page.waitForSelector('[data-skeleton-tie]', { state: 'detached', timeout: 5000 });
  ck(
    (await acc(2)) === '1' && (await headAttr('to-decide')) === '0',
    'choosing the other reading rebuilds it as the person’s pick: ticked, nothing to decide',
  );
  await closePanel();
}

// ── RB ──────────────────────────────────────────────────────────────────────────────────────────
head('RB — a rebuild in flight: nothing applies from the old reading, then the new one applies');
await mount({ holdRebuilds: true });
await page.click('[data-skeleton-door="empty"]');
await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 5000 });
{
  const allDisabled = () => page.locator('[data-skeleton-apply-all]').isDisabled();
  const liveOnes = () =>
    page
      .locator('[data-skeleton-apply-one]')
      .evaluateAll((n) => n.filter((b) => !b.disabled && b.textContent !== 'applied').length);
  ck(!(await allDisabled()), 'before: «apply all» is live');
  await page.click('[data-skeleton-variant="2.1"]');
  await page.waitForTimeout(200);
  ck(
    (await page.evaluate(() => window.__sk.heldRebuilds())) === 1,
    'the chosen reading is being read in (the provider holds it)',
  );
  ck(
    (await page.locator('[data-skeleton-state="rebuilding"]').count()) === 1,
    'the panel says it is rebuilding',
  );
  ck(await allDisabled(), '«apply all» is disabled while it rebuilds');
  ck((await liveOnes()) === 0, 'every «apply this step» is disabled while it rebuilds');
  ck(
    /rebuilding…/i.test(await page.locator('[data-skeleton-apply-all]').innerText()),
    '«apply all» says «rebuilding…»',
  );
  // A press on either now writes nothing (forced: a disabled button takes no click).
  await page
    .locator('[data-skeleton-apply-all]')
    .click({ force: true, timeout: 2000 })
    .catch(() => {});
  await page
    .locator('[data-skeleton-apply-one="0"]')
    .click({ force: true, timeout: 2000 })
    .catch(() => {});
  await page.waitForTimeout(200);
  ck(
    JSON.stringify(await ops()) === '[]',
    'nothing written from the old reading while it rebuilds',
    JSON.stringify((await ops()).map((o) => o.outputUnitName)),
  );
  await page.evaluate(() => window.__sk.release());
  await page.waitForSelector('[data-skeleton-state="rebuilding"]', {
    state: 'detached',
    timeout: 5000,
  });
  ck(!(await allDisabled()), 'after it lands: «apply all» is live again');
  const before = (await ops()).length;
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  const names = (await ops()).slice(before).map((o) => o.outputUnitName);
  ck(
    names.includes('Body with pocket') && !names.includes('Body with neckband'),
    'apply all writes the NEW reading (the pocket), not the old one (the neckband)',
    JSON.stringify(names),
  );
  await closePanel();
}

// ── D ───────────────────────────────────────────────────────────────────────────────────────────
head('D — a card that already has steps');
const EXIST = [
  {
    operationType: MACHINE,
    machineType: 'TECH_CARD_MACHINE_TYPE_LOCKSTITCH',
    zone: 'TECH_CARD_GARMENT_ZONE_POCKET',
    inputKeys: ['PKT'],
  },
  {
    operationType: 'TECH_CARD_OPERATION_TYPE_HANDWORK',
    zone: 'TECH_CARD_GARMENT_ZONE_OTHER',
    inputKeys: ['LBL'],
  },
];
await mount({ ops: EXIST });
ck(
  (await page.locator('[data-skeleton-door="empty"]').count()) === 0,
  'no empty state, only the header door',
);
await page.click('[data-skeleton-door="header"]');
await page.waitForSelector('[data-skeleton-modes="unchosen"]', { timeout: 5000 });
ck(
  (await page.locator('[data-skeleton-step]').count()) === 0 &&
    (await page.evaluate(() => window.__sk.providerCalls())) === 0,
  'a card with steps: nothing is read until «add» or «replace» is chosen',
);
{
  const t = await page.locator('[data-skeleton-mode="replace"]').innerText();
  // Copy shortened in tabs-lite (de5ed2fe1): «Goes when you apply: …» → «removes …», same fact.
  ck(
    /replace the 2 steps/i.test(t) && /removes 2 steps\b/i.test(t),
    'the replace choice says what goes',
    t.replace(/\s+/g, ' '),
  );
}
await shot('d-mode-choice', '[data-skeleton-panel]');
await page.click('[data-skeleton-mode="append"]');
await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 5000 });
await setAuto(false);
ck(
  (await page.locator('[data-skeleton-step="0"] .tabular-nums').first().innerText()).trim() ===
    '30',
  'append numbers start after step 20',
);
await page.click('[data-skeleton-mode="replace"]');
// ONE PRESS REPLACES since tabs-lite (de5ed2fe1, assembly-skeleton-panel.tsx: «said beside the one
// apply (no second confirm: the applied steps are drafts and the apply is undoable)»). What goes is
// said BEFORE the press, in the footer beside the apply. A second press would replace again.
// RETARGETED from «the first press only asks to confirm»: before the one press nothing is written and
// the footer says what goes; the press itself replaces.
await page.waitForSelector('[data-skeleton-replace-loses]', { timeout: 5000 });
{
  const t = await page.locator('[data-skeleton-replace-loses]').innerText();
  ck(
    (await ops()).length === 2 && /removes 2 steps\b/.test(t),
    'replace: nothing is written before the press, and what goes is said beside it',
    t,
  );
}
await shot('d-replace-confirm', '[data-skeleton-panel]');
await page.click('[data-skeleton-apply-all]');
await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
r = await ops();
ck(
  r.length === 5 && r[0].outputUnitKey === 'SHOULDERS',
  'one press replaces: the five proposal rows only',
  `rows ${r.length}`,
);
await closePanel();

// ── E ───────────────────────────────────────────────────────────────────────────────────────────
head('E — shut doors say why');
await mount({ noDxf: true });
ck(
  (await page.locator('[data-skeleton-door="header"]').count()) === 0 &&
    (await page.locator('[data-skeleton-why="header"]').count()) === 0,
  'no DXF: the header carries no door and no reason (silent)',
);
ck(
  await page.locator('[data-skeleton-door="empty"]').isDisabled(),
  'no DXF: the empty-state door is disabled',
);
{
  const w = (await page.locator('[data-skeleton-why="empty"]').textContent()) ?? '';
  ck(/no pattern/.test(w), 'no DXF: the empty state says why in words', w);
}
await shot('e-nodxf', 'section');
for (const [m, why, name] of [
  [{ frozen: true }, /released/, 'released card'],
  [{ noProvider: true }, /not connected/, 'no engine'],
]) {
  await mount(m);
  // A RELEASED CARD: NO HEADER DOOR SINCE tabs-lite (de5ed2fe1, assembly-skeleton-panel.tsx `door()`:
  // «nor while the header already names the reason: a released card …» → null). The shut door that is
  // left is the empty state's, and it still has to say why in words.
  const where = name === 'released card' ? 'empty' : 'header';
  if (where === 'empty')
    ck(
      (await page.locator('[data-skeleton-door="header"]').count()) === 0 &&
        (await page.locator('[data-skeleton-why="header"]').count()) === 0,
      `${name}: the header carries no door and no second reason`,
    );
  ck(
    await page.locator(`[data-skeleton-door="${where}"]`).isDisabled(),
    `${name}: the ${where === 'empty' ? 'empty-state' : 'header'} door is disabled`,
  );
  const w =
    (await page
      .locator(`[data-skeleton-why="${where}"]`)
      .textContent()
      .catch(() => '')) ?? '';
  ck(why.test(w), `${name}: says why in words`, w);
  if (name === 'released card') await shot('e-frozen-header', 'section');
}

// ── F ───────────────────────────────────────────────────────────────────────────────────────────
head('F — a failing engine is named, not swallowed');
await mount({ failProvider: true });
await page.click('[data-skeleton-door="header"]');
await page.waitForSelector('[data-skeleton-state="error"]', { timeout: 5000 });
ck(
  /mock engine failed/.test(
    (await page.locator('[data-skeleton-state="error"]').textContent()) ?? '',
  ),
  'the error is shown with its reason',
);
ck((await ops()).length === 0, 'and nothing is written');

// ── H ───────────────────────────────────────────────────────────────────────────────────────────
head('H — the second reading rebuilds the order; apply all keeps it clean');
await mount({});
await openPanel();
await page.click('[data-skeleton-variant="2.1"]');
await page.waitForFunction(
  () =>
    document.querySelector('[data-skeleton-variant="2.1"]')?.getAttribute('aria-current') ===
    'true',
  null,
  { timeout: 5000 },
);
ck(
  /Body with pocket/.test(await page.locator('[data-skeleton-step="2"]').innerText()),
  'the chosen reading is the step now (rebuilt, not patched)',
);
ck((await page.evaluate(() => window.__sk.providerCalls())) === 2, 'one rebuild for one choice');
ck((await page.locator('[data-skeleton-violation]').count()) === 0, 'no step breaks the order');
await page.click('[data-skeleton-apply-all]');
await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
r = await ops();
ck(
  r.some((x) => x.outputUnitKey === 'NECK' && (x.inputKeys ?? []).includes('PKT')),
  'the applied order carries the chosen reading',
);
{
  const hard = (await page.evaluate(() => window.__sk.sweep())).filter((v) => v.rule !== 4);
  ck(hard.length === 0, 'assemblySweep clean after the second reading', JSON.stringify(hard));
}
ck(
  await page.locator('[data-skeleton-variant="2.0"]').isDisabled(),
  'readings lock once a step of the skeleton is applied',
);
await closePanel();

// ── I ───────────────────────────────────────────────────────────────────────────────────────────
head('I — replace over steps with photos and units says what goes, and tells the server');
const PHOTO = { mediaId: 7, caption: '', annotations: [] };
await mount({
  ops: [
    {
      operationType: MACHINE,
      machineType: 'TECH_CARD_MACHINE_TYPE_LOCKSTITCH',
      zone: 'TECH_CARD_GARMENT_ZONE_POCKET',
      inputKeys: ['PKT', 'FP'],
      outputUnitKey: 'FRONT-P',
      outputUnitName: 'Front with pocket',
      media: [PHOTO, { ...PHOTO, mediaId: 8 }],
    },
  ],
});
await openPanel('header', 'replace');
// ONE PRESS REPLACES since tabs-lite (de5ed2fe1, assembly-skeleton-panel.tsx: «said beside the one
// apply (no second confirm: the applied steps are drafts and the apply is undoable)»). What goes is
// said BEFORE the press, in the footer beside the apply. A second press would replace again.
{
  const t =
    (await page
      .locator('[data-skeleton-replace-loses]')
      .innerText()
      .catch(() => '')) ?? '';
  ck(/2 step photos/.test(t), 'the confirmation says the photos go', t);
}
await shot('i-replace-photos', '[data-skeleton-panel]');
await page.click('[data-skeleton-apply-all]');
await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
{
  const f = await page.evaluate(() => ({
    media: window.__sk.form().getValues('mediaCleared'),
    units: window.__sk.form().getValues('assemblyCleared'),
  }));
  ck(f.media === true, 'replace over photos declares mediaCleared', JSON.stringify(f));
  ck(f.units === false, 'replace with unit rows keeps assemblyCleared off', JSON.stringify(f));
}
await closePanel();
await mount({
  unitless: true,
  ops: [
    {
      operationType: MACHINE,
      machineType: 'TECH_CARD_MACHINE_TYPE_LOCKSTITCH',
      zone: 'TECH_CARD_GARMENT_ZONE_POCKET',
      inputKeys: ['PKT', 'FP'],
      outputUnitKey: 'FRONT-P',
      outputUnitName: 'Front with pocket',
    },
  ],
});
await openPanel('header', 'replace');
{
  // Before the one press (see D).
  const t =
    (await page
      .locator('[data-skeleton-replace-loses]')
      .innerText()
      .catch(() => '')) ?? '';
  ck(/the unit markup/.test(t), 'the confirmation says the unit markup goes', t);
}
await page.click('[data-skeleton-apply-all]');
await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
ck(
  (await page.evaluate(() => window.__sk.form().getValues('assemblyCleared'))) === true,
  'replace with no unit rows over a card with units declares assemblyCleared',
);
await closePanel();

// ── J ───────────────────────────────────────────────────────────────────────────────────────────
head('J — typing in the BOM does not re-read the seam graph');
await mount({ churnShapes: true });
await openPanel();
await page.click('[data-skeleton-apply-all]');
await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
await closePanel();
await page.evaluate(() =>
  window.__sk.form().setValue('bomItems', [{ lineKey: 'B1', name: '' }], { shouldDirty: true }),
);
await page.waitForTimeout(1500);
const readsBefore = await page.evaluate(() => window.__graphReads ?? 0);
ck(readsBefore >= 1, 'the unit pictures read the graph once units exist', `${readsBefore} reads`);
const word = 'cotton twill';
for (let i = 1; i <= word.length; i++) {
  await page.evaluate(
    (v) => window.__sk.form().setValue('bomItems.0.name', v, { shouldDirty: true }),
    word.slice(0, i),
  );
  await page.waitForTimeout(40);
}
await page.waitForTimeout(1500);
const readsAfter = await page.evaluate(() => window.__graphReads ?? 0);
ck(
  readsAfter === readsBefore,
  `${word.length} BOM keystrokes (contour Map re-created each time) re-read the graph 0 times`,
  `${readsAfter - readsBefore} extra reads`,
);

// ── K ───────────────────────────────────────────────────────────────────────────────────────────
head('K — the real engine on the blazer: the second reading, everything ticked, apply all');
const blazer = await loadBlazer();
if (!blazer) {
  ck(false, 'blazer DXF found (SKELETON_PLANS)', 'corpus missing');
} else {
  await mount({ real: blazer });
  await page.click('[data-skeleton-door="header"]');
  await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 20000 });
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 568 });
  const panel = page.locator('[data-skeleton-panel]');
  const mobileCounts = panel.locator('[data-modal-body] [data-skeleton-to-decide]');
  await mobileCounts.waitFor();
  const headHeight =
    (await panel.locator('[data-modal-body]').boundingBox()).y - (await panel.boundingBox()).y;
  ck(
    headHeight <= 58 && (await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)),
    '320px: compact proposal header, counts beside options',
    String(headHeight),
  );
  const optionsLines = await panel
    .getByRole('button', { name: /^options$/i })
    .evaluate((button) => {
      const label = document.createRange();
      label.selectNodeContents(button.firstChild);
      return label.getClientRects().length;
    });
  ck(optionsLines === 1, '320px: OPTIONS stays on a single line', String(optionsLines));
  await page.setViewportSize(desktop);
  await mobileCounts.waitFor({ state: 'detached' });
  const first = page.locator('[data-skeleton-variants]').first();
  const at = await first.getAttribute('data-skeleton-variants');
  const before = await page.locator('[data-skeleton-step]').allInnerTexts();
  await page.click(`[data-skeleton-variant="${at}.1"]`);
  await page.waitForFunction(
    (sel) => document.querySelector(sel)?.getAttribute('aria-current') === 'true',
    `[data-skeleton-variant="${at}.1"]`,
    { timeout: 10000 },
  );
  const after = await page.locator('[data-skeleton-step]').allInnerTexts();
  ck(
    JSON.stringify(after) !== JSON.stringify(before),
    `choosing reading ${at}.1 rebuilt the proposal`,
  );
  // tick everything still unticked, in order (a join's tick carries its riders)
  for (;;) {
    const off = page.locator(
      '[data-skeleton-accepted="0"]:not([data-skeleton-step-applied]) [data-skeleton-check]',
    );
    if ((await off.count()) === 0) break;
    await off.first().click();
  }
  const blocked = await page.locator('[data-skeleton-violation]').count();
  ck(blocked === 0, 'the whole rebuilt proposal keeps the order', `${blocked} violations`);
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  const hard = (await page.evaluate(() => window.__sk.sweep())).filter((v) => v.rule !== 4);
  ck(
    hard.length === 0,
    'assemblySweep clean on the applied blazer order (second reading)',
    JSON.stringify(hard).slice(0, 300),
  );
  await shot('k-blazer-second-reading', '[data-skeleton-panel]');
  // Saving compacts unit blocks. A generated sequence must not jump to a
  // different order here or the strict undo check will reject its own batch.
  const beforeSave = (await ops()).map((row) => row.historyKey);
  await page.evaluate(() => window.__sk.settleLikeAutosave());
  await page.waitForTimeout(300);
  const afterSave = (await ops()).map((row) => row.historyKey);
  ck(
    beforeSave.length > 0 && JSON.stringify(afterSave) === JSON.stringify(beforeSave),
    'blazer: every generated step keeps its position across autosave',
  );
  ck(
    (await page.locator('[data-skeleton-undo]').count()) === 1,
    'blazer: still undoable across autosave',
  );
  await closePanel();
}

// ── L ───────────────────────────────────────────────────────────────────────────────────────────
head('L — the AI second opinion (stub asker): shown beside the steps, used only on a press');
if (!blazer) {
  ck(false, 'blazer DXF found (SKELETON_PLANS)', 'corpus missing');
} else {
  // The steps in their order, without the AI's own marks (its pills and its «AI:» lines).
  const stepWords = async () =>
    (await page.locator('[data-skeleton-step]').allInnerTexts()).map((t) =>
      t
        .split('\n')
        .filter((l) => !/^AI\b/.test(l.trim()))
        .join(' ')
        .replace(/\s+/g, ' ')
        .replace(/ · AI\b/g, ''),
    );
  const aiCalls = () => page.evaluate(() => window.__sk.aiCalls());
  await mount({ real: blazer, ai: true });
  await page.click('[data-skeleton-door="header"]');
  await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 20000 });
  ck((await page.locator('[data-skeleton-ai="idle"]').count()) === 1, 'the AI bar is there, idle');
  ck((await aiCalls()) === 0, 'opening the panel asks the AI nothing');
  const engineCalls = await page.evaluate(() => window.__sk.providerCalls());
  const opsBefore = JSON.stringify(await ops());
  const before = await stepWords();

  await page.click('[data-skeleton-ai-ask]');
  await page.waitForSelector('[data-skeleton-ai="ready"]', { timeout: 10000 });
  ck((await aiCalls()) === 1, 'one press, one call');
  ck(
    JSON.stringify(await stepWords()) === JSON.stringify(before),
    'the answer is SHOWN: the steps stay in the engine order',
  );
  ck(JSON.stringify(await ops()) === opsBefore, 'the form does not move');
  ck((await requests()).length === 0, 'autosave never asked');
  const places = await page.locator('[data-skeleton-ai-place]').count();
  ck(places >= 10, 'each ordered step carries its AI place', `${places} AI places`);
  const picksShown = await page.locator('[data-skeleton-ai-pick]').count();
  ck(picksShown >= 1, 'the AI pick is marked on the reading chips', `${picksShown}`);
  {
    const cost = await page.locator('[data-skeleton-ai-cost="0.0123"]').innerText();
    ck(
      /2 calls/i.test(cost) && cost.includes('$0.0123') && /1 with no known charge/i.test(cost),
      'every call of the press is printed, the unpriced one named',
      cost,
    );
  }
  ck(
    (await page.locator('[data-skeleton-ai-warning]').count()) === 1,
    'the AI doubt sits on its step',
  );
  const moved = Number(
    await page.locator('[data-skeleton-ai-use-order]').getAttribute('data-skeleton-ai-use-order'),
  );
  ck(moved > 0, 'the AI order moves steps — offered, not applied', `${moved} would move`);
  await shot('l-ai-shown', '[data-skeleton-panel]');

  // Structure: the AI's category + units rebuild the skeleton; «back to the engine» restores it.
  {
    const label = await page.locator('[data-skeleton-ai-use-structure]').innerText();
    ck(
      /use AI structure \(as tee, 1 unit\)/i.test(label),
      'the AI structure is offered with its category and units, not applied',
      label,
    );
    const before = await stepWords();
    const calls = await page.evaluate(() => window.__sk.providerCalls());
    await page.click('[data-skeleton-ai-use-structure]');
    await page.waitForFunction((n) => window.__sk.providerCalls() > n, calls, { timeout: 10000 });
    await page.waitForSelector('[data-skeleton-ai-use-structure="in-use"]', { timeout: 10000 });
    const after = await stepWords();
    ck(
      after.some((t) => t.includes('Stub unit')) && !before.some((t) => t.includes('Stub unit')),
      '«use AI structure» rebuilds the skeleton with the AI unit',
      after.slice(0, 4).join(' / '),
    );
    ck(
      JSON.stringify(await ops()) === opsBefore,
      'using the AI structure writes nothing to the form',
    );
    await page.click('[data-skeleton-ai-structure-back]');
    await page.waitForSelector(
      '[data-skeleton-ai-use-structure]:not([data-skeleton-ai-use-structure="in-use"])',
      {
        timeout: 10000,
      },
    );
    ck(
      JSON.stringify(await stepWords()) === JSON.stringify(before),
      '«back to the engine» restores the engine’s skeleton',
    );
  }

  // Readings first: a rebuild, and the order read on the old readings is no longer offered.
  await page.click('[data-skeleton-ai-use-readings]');
  await page.waitForFunction((n) => window.__sk.providerCalls() > n, engineCalls, {
    timeout: 10000,
  });
  await page.waitForSelector('[data-skeleton-ai-order-blocked]', { timeout: 10000 });
  ck(
    /changed since the AI read it/.test(
      await page.locator('[data-skeleton-ai-order-blocked]').innerText(),
    ),
    'after the AI readings the old AI order is refused in words',
  );
  ck(JSON.stringify(await ops()) === opsBefore, 'still nothing in the form');

  // Ask again on the rebuilt skeleton, then use its order.
  await page.click('[data-skeleton-ai-again]');
  await page.waitForFunction(() => window.__sk.aiCalls() === 2, null, { timeout: 10000 });
  await page.waitForSelector('[data-skeleton-ai="ready"]', { timeout: 10000 });
  const beforeOrder = await stepWords();
  await page.click('[data-skeleton-ai-use-order]');
  await page.waitForFunction(
    () => document.querySelector('[data-skeleton-ai-use-order]')?.textContent?.includes('in use'),
    null,
    { timeout: 10000 },
  );
  const afterOrder = await stepWords();
  ck(
    JSON.stringify(afterOrder) !== JSON.stringify(beforeOrder) &&
      // Step numbers («30», «↳ with 30») follow the order; what each step IS does not.
      JSON.stringify(afterOrder.map((t) => t.replace(/\d+/g, '#')).sort()) ===
        JSON.stringify(beforeOrder.map((t) => t.replace(/\d+/g, '#')).sort()),
    '«use AI order» reorders the same steps on screen',
  );
  ck(JSON.stringify(await ops()) === opsBefore, 'using the AI order writes nothing to the form');
  for (;;) {
    const off = page.locator(
      '[data-skeleton-accepted="0"]:not([data-skeleton-step-applied]) [data-skeleton-check]',
    );
    if ((await off.count()) === 0) break;
    await off.first().click();
  }
  const blocked = await page.locator('[data-skeleton-violation]').count();
  ck(blocked === 0, 'the AI-ordered batch keeps the order', `${blocked} violations`);
  // Asked BEFORE the apply: once every piece is in the order an appended skeleton has nothing left
  // to read, so the reopened panel shows no proposal (and no AI bar) at all.
  await closePanel();
  await page.click('[data-skeleton-door="header"]');
  await page.waitForSelector('[data-skeleton-ai="ready"]', { timeout: 5000 });
  ck((await aiCalls()) === 2, 'reopening shows the answer again without asking');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  const hard = (await page.evaluate(() => window.__sk.sweep())).filter((v) => v.rule !== 4);
  ck(
    hard.length === 0,
    'assemblySweep clean on the applied AI order',
    JSON.stringify(hard).slice(0, 300),
  );
  await shot('l-ai-applied', '[data-skeleton-panel]');
  await closePanel();

  // A refusal after the provider was paid says so: the AI_SPEND detail is printed with the error.
  await mount({ real: blazer, ai: 'fail' });
  await page.click('[data-skeleton-door="header"]');
  await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 20000 });
  await page.click('[data-skeleton-ai-ask]');
  await page.waitForSelector('[data-skeleton-ai-error]', { timeout: 10000 });
  const refusal = await page.locator('[data-skeleton-ai-error]').innerText();
  ck(
    /charged anyway: 2 calls · \$0\.0200/i.test(refusal),
    'a refused press still prints what it was charged',
    refusal,
  );
  ck(JSON.stringify(await ops()) === '[]', 'the refusal writes nothing');
  await closePanel();
}

// ── G ───────────────────────────────────────────────────────────────────────────────────────────
head('G — the real engine on SS26-005: pictograms in the panel and on the schematic');
const real = await loadRealCard();
if (!real) {
  ck(false, 'SS26-005 DXF found (SKELETON_PLANS)', 'plans folder missing');
} else {
  await mount({ real });
  await page.click('[data-skeleton-door="header"]');
  await page.waitForSelector('[data-skeleton-step="0"]', { timeout: 20000 });
  const steps = await page.locator('[data-skeleton-step]').count();
  ck(steps >= 18, 'the real engine proposes the order', `${steps} steps`);
  // AUTO MODE on the real card — relations, not the engine's numbers (another lane moves them).
  const autoK = Number(await headAttr('auto-picked'));
  {
    console.log(
      `        auto header: ${(await page.locator('[data-skeleton-to-decide]').innerText()).replace(/\s+/g, ' ')}`,
    );
    ck((await headAttr('to-decide')) === '0', 'auto: nothing left to decide');
    ck(
      (await page.locator('[data-skeleton-accepted="1"]').count()) === steps,
      'auto: every step ticked',
      `${await page.locator('[data-skeleton-accepted="1"]').count()} of ${steps}`,
    );
    ck(
      autoK > 0 && (await autoSteps()).length === autoK,
      'auto: each auto-picked step carries its AUTO mark',
      `${autoK} counted, ${(await autoSteps()).length} marked`,
    );
    const listed = await page
      .locator('[data-skeleton-auto-kind]')
      .evaluateAll((n) =>
        n.reduce((a, x) => a + Number(x.getAttribute('data-skeleton-auto-kind-n')), 0),
      );
    const kinds = await page
      .locator('[data-skeleton-auto-kind]')
      .evaluateAll((n) =>
        n.map(
          (x) =>
            `${x.getAttribute('data-skeleton-auto-kind')}×${x.getAttribute('data-skeleton-auto-kind-n')}`,
        ),
      );
    console.log(`        auto kinds: ${kinds.join(' · ')}`);
    ck(listed === autoK, 'auto: the notice lists every one of them by kind', `${listed} listed`);
    const blockedAuto = await page.locator('[data-skeleton-violation]').count();
    ck(blockedAuto === 0, 'auto: the whole skeleton keeps the order', `${blockedAuto} violations`);
    await shot('auto-mode-real', '[data-skeleton-panel]');
    await setAuto(false);
    ck(
      Number(await headAttr('to-decide')) === autoK,
      'manual: exactly the auto-picked steps are «to decide»',
      `${await headAttr('to-decide')} to decide vs ${autoK} auto-picked`,
    );
  }
  {
    const head = page.locator('[data-skeleton-to-decide]');
    const n = Number(await head.getAttribute('data-skeleton-to-decide'));
    const riders = await page.locator('[data-skeleton-follows]').count();
    console.log(`        header: ${(await head.innerText()).replace(/\s+/g, ' ')}`);
    // The genuine guesses of SS26-005: collar with stand, collar into the neckline, set sleeves —
    // + 3 closure steps of P2 lane Z whose side CLO does not draw (buttonholes / buttons ×6 on the
    // plackets, the collar band's two slits): counted from the pattern, the side is a decision.
    ck(n <= 8, 'only the genuine guesses are left to decide', `${n} to decide, ${riders} riders`);
    ck(riders >= 15, 'presses and processing ride on their joins', `${riders} riders`);
  }
  const outPics = await page.locator('[data-skeleton-unit] svg[role="img"]').count();
  ck(outPics >= 8, 'unit outputs carry their pictogram', `${outPics} pictograms`);
  const inPics = await page.locator('[data-skeleton-unit-input] svg[role="img"]').count();
  ck(inPics >= 4, 'earlier units taken as inputs are drawn, not «▣ key»', `${inPics} unit inputs`);
  const blocked = await page.locator('[data-skeleton-violation]').count();
  ck(blocked === 0, 'the default ticks make a batch that keeps the order', `${blocked} violations`);
  await shot('g-real-panel', '[data-skeleton-panel]');
  if (process.env.SKELETON_DEBUG) {
    for (const t of await page.locator('[data-skeleton-violation]').allTextContents())
      console.log('   VIOLATION', t);
    for (const t of await page.locator('[data-skeleton-step]').allInnerTexts())
      console.log('   STEP', t.replace(/\s+/g, ' ').slice(0, 220));
  }
  // Back to auto: a person's untick takes one mark off; their tick back is theirs, not AUTO.
  await setAuto(true);
  ck(Number(await headAttr('auto-picked')) === autoK, 'auto again: the same auto-picked count');
  {
    const first = (await autoSteps())[0];
    if (first === undefined) ck(false, 'auto: a step marked AUTO to untick', 'none marked');
    else {
      await page.click(`[data-skeleton-check="${first}"]`);
      ck(
        Number(await headAttr('auto-picked')) === autoK - 1 && !(await autoSteps()).includes(first),
        'unticking an auto step: its mark off, the count −1',
      );
      await page.click(`[data-skeleton-check="${first}"]`);
      ck(
        Number(await headAttr('auto-picked')) === autoK - 1 &&
          (await page
            .locator(`[data-skeleton-step="${first}"]`)
            .getAttribute('data-skeleton-accepted')) === '1',
        'ticked back by hand: the person’s, not AUTO',
      );
    }
  }
  ck((await page.locator('[data-skeleton-violation]').count()) === 0, 'auto: still no violation');
  await page.click('[data-skeleton-apply-all]');
  await page.waitForSelector('[data-skeleton-applied]', { timeout: 5000 });
  ck(
    Number(await page.getAttribute('[data-skeleton-applied]', 'data-skeleton-applied')) === steps,
    'auto: apply all writes every step',
    `${await page.getAttribute('[data-skeleton-applied]', 'data-skeleton-applied')} of ${steps}`,
  );
  {
    const hard = (await page.evaluate(() => window.__sk.sweep())).filter((v) => v.rule !== 4);
    ck(
      hard.length === 0,
      'assemblySweep clean on the applied auto skeleton',
      JSON.stringify(hard).slice(0, 300),
    );
  }
  await closePanel();
  await page.waitForTimeout(500);
  const glyphs = await page.locator('section svg[role="img"][aria-label*=" pieces · "]').count();
  ck(glyphs >= 4, 'after apply the schematic draws unit glyphs', `${glyphs} glyphs`);
  await shot('g-real-schematic', 'section');
}

ck(pageErrors.length === 0, 'the page threw nothing', pageErrors.join(' | '));
await browser.close();
console.log(
  `\n${bad === 0 ? 'all checks passed' : `${bad} checks FAILED`}${MUTATE_AUTOAPPLY ? '  (mutation: autoapply)' : ''}${MUTATE_UNDO_MEDIA ? '  (mutation: undo forgets mediaCleared)' : ''}${MUTATE_DRAFT_PRINT ? '  (mutation: 12-field draft print)' : ''}${MUTATE_ROW_WIDE ? '  (mutation: row-wide suggestion exemption)' : ''}${MUTATE_UNDO_REBASE ? '  (mutation: undo rebased)' : ''}${MUTATE_THREAD_ARRAY ? '  (mutation: thread as whole array)' : ''}${MUTATE_BATCH_ONLY ? '  (mutation: undo guards the batch rows only)' : ''}${MUTATE_SNAPSHOT_SUGG ? '  (mutation: suggestion baked into the snapshot)' : ''}${MUTATE_AUTO_DEFAULT ? '  (mutation: auto mode hands out the manual defaults)' : ''}${MUTATE_TIE_AUTOPICK ? '  (mutation: auto mode ticks a tie)' : ''}${MUTATE_STALE_APPLY ? '  (mutation: apply live during a rebuild)' : ''}`,
);
if (bad) process.exitCode = 1;

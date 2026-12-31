import { inspectGroupUI } from './lekalo-regression/group-ui.mjs';
import { inspectPairUI, savedPairUI } from './lekalo-regression/pair-ui.mjs';
import { isDeepStrictEqual as same } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium, webkit } from '@playwright/test';
import { setupRelease, releaseUrl } from './lekalo-desk-release.mjs';
import { unzipSync, strFromU8 } from 'fflate';
import { createHash } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
const root = process.env.LEKALO_ZIP_SET;
if (!root) throw Error('Set LEKALO_ZIP_SET to an isolated project directory.');
const profile = process.env.LEKALO_UI_PROFILE;
const groups = process.env.LEKALO_GROUPS === '1';
const expectGradeWorker = process.env.LEKALO_GRADE_WORKER === '1';
if (groups && (process.env.LEKALO_PAIR_SAVE || process.env.LEKALO_PAIR))
  throw Error('Run group edits separately from individual outline edits.');
const modes = ['desktop', 'phone', 'tablet'];
if (profile && !modes.includes(profile)) throw Error('Choose desktop, tablet or phone.');
const folder =
  (process.env.LEKALO_UI_ROOT ?? 'test-results/archive-review-final') +
  '/' +
  (profile ? profile + '/' : '');
await mkdir(folder, { recursive: true });
const names = (await readdir(root)).filter((n) => n.endsWith('.zip')).map((n) => n.slice(0, -4));
if (!names.length) throw Error('No projects found');
const read = (b) => JSON.parse(strFromU8(unzipSync(b)['project.json']));
const summary = (x) => ({
  size: x.size,
  marks: x.patternMarks?.length,
  seams: x.editable.seams.length,
  pieces: x.pieces?.length,
  cutEdits: Object.keys(x.editable.edits).length,
  fasteners: x.fasteners?.length,
  darts: x.darts?.length,
  sheets: x.source.sheets?.length,
  POM: x.pointsOfMeasure?.length,
});
const results = [];
const pairTrials = new Map();
if (process.env.LEKALO_PAIR_SAVE) {
  for (const line of (await readFile(process.env.LEKALO_PAIR_SAVE + '/results.jsonl', 'utf8'))
    .trim()
    .split('\n')) {
    const row = JSON.parse(line);
    if (row.archiveDxf !== 'stitch') continue;
    const trial = row.pairs?.find(
      (p) => p.notches && p.trials.some((t) => t.mode === 'outside' && t.valid),
    );
    if (trial) pairTrials.set(row.id, trial.id);
  }
}
for (const mode of profile ? [profile] : modes) {
  const touch = mode !== 'desktop';
  const browser = await (touch ? webkit : chromium).launch();
  for (const name of touch && !profile && !process.env.LEKALO_UI_ALL
    ? names.filter((n) =>
        [
          'outline-conflict',
          'pants-m-fixed',
          'trousers-replica-final',
          'simple-a-pinned',
          'pleated-turnup-drawn-с-инструментами',
        ].includes(n),
      )
    : names) {
    if (process.env.LEKALO_UI_CASES && !process.env.LEKALO_UI_CASES.split(',').includes(name))
      continue;
    const payload = await readFile(root + '/' + name + '.zip');
    const orig = read(payload);
    const record = { name, mode, before: summary(orig), errors: [] };
    results.push(record);
    const page = await browser.newPage({
      viewport:
        mode === 'phone'
          ? { width: 390, height: 844 }
          : touch
            ? { width: 1180, height: 820 }
            : { width: 1440, height: 900 },
      hasTouch: touch,
      isMobile: touch,
    });
    page.setDefaultTimeout(37000);
    let phase = 'open';
    page.on('pageerror', (e) => record.errors.push(phase + ' · ' + e.message.slice(0, 350)));
    page.on('requestfailed', (r) => {
      if (!r.url().includes('.worker-')) return;
      (record.workerRequests ??= []).push([
        phase,
        r.url().split('/').pop(),
        r.failure()?.errorText,
      ]);
    });
    try {
      console.log('opening', name);
      await setupRelease(page);
      // The fallback parser produces the same file. Check the actual message
      // from the worker on both loads so a blocked main thread cannot pass.
      if (expectGradeWorker)
        await page.addInitScript(() => {
          window.gradeResults = [];
          window.Worker = class extends window.Worker {
            constructor(...args) {
              super(...args);
              if (String(args[0]).includes('graded-source.worker'))
                this.addEventListener('message', ({ data }) => {
                  if (data?.catalog) window.gradeResults.push(data.sizes);
                });
            }
          };
        });
      const project = {
        id: 'QA20',
        lockVersion: 1,
        currentRevision: 1,
        title: name,
        format: orig.schemaVersion,
        payloadSize: payload.length,
        payloadSha256: createHash('sha256').update(payload).digest('hex'),
      };
      const url = new URL(releaseUrl);
      url.searchParams.set('project', project.id);
      let reads = 0,
        current = payload;
      await page.route('**/api/admin/pattern-project/QA20*', (r) => {
        reads++;
        return r.fulfill({ json: { project, payload: current.toString('base64') } });
      });
      await page.route('**/api/admin/pattern-project/save', async (r) => {
        const body = r.request().postDataJSON();
        const bytes = Buffer.from(body.payload, 'base64');
        const saved = read(bytes);
        current = bytes;
        Object.assign(project, {
          lockVersion: 2,
          currentRevision: 2,
          payloadSize: bytes.length,
          payloadSha256: createHash('sha256').update(bytes).digest('hex'),
        });
        record.cornerIdsKept = orig.editable.geometry.pieces.every((p) =>
          same(p.cornerIds, saved.editable.geometry.pieces.find((x) => x.id === p.id)?.cornerIds),
        );
        record.saves = (record.saves || 0) + 1;
        record.after = summary(saved);
        record.changedQuantity = Object.entries(saved.editable.edits)
          .filter(
            ([key, value]) =>
              value.cutQuantity !== orig.editable.edits[key]?.cutQuantity && value.cutQuantity > 1,
          )
          .map(([key]) => key);
        record.extensions = ['arrangement', 'fabrics', 'edgeHolds', 'edgeFinishes'].every((k) =>
          same(orig[k], saved[k]),
        );
        record.waistband = orig.patternMarks
          ?.filter((m) => m.waistband)
          .every((mark) =>
            same(mark.waistband, saved.patternMarks?.find((m) => m.id === mark.id)?.waistband),
          );
        record.fabricIds = Object.entries(orig.editable.edits).every(
          ([k, v]) => v.fabricId === saved.editable.edits[k]?.fabricId,
        );
        record.projectId = body.projectId;
        record.reads = reads;
        for (const [k, a, b] of [
          ['marks', orig.patternMarks, saved.patternMarks],
          ['seams', orig.editable.seams, saved.editable.seams],
        ]) {
          record[k + 'Lost'] = a?.filter(
            (item) => !b?.some((other) => other.id === item.id),
          ).length;
        }
        await r.fulfill({ json: { project } });
      });
      await page.goto(url.href, { waitUntil: 'commit', timeout: 60000 });
      const button = (label) => page.getByRole('button', { name: label, exact: true }).first();
      const press = async (el) => (touch ? el.tap() : el.click());
      if (name === 'outline-conflict') {
        const dialog = page.locator('[data-archive-conflict]');
        await dialog.waitFor({ timeout: 110000 });
        const text = await dialog.innerText();
        if (!text.includes('1600 ×') || !text.includes('520 ×') || record.after)
          throw Error('Missing conflict dimensions or premature save');
        await page.screenshot({ path: folder + 'conflict-' + mode + '.png' });
        if (!touch) {
          const [original] = await Promise.all([
            page.waitForEvent('download'),
            press(button('Download original ZIP')),
          ]);
          if (!(await readFile(await original.path())).equals(payload))
            throw Error('Original archive changed');
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'hidden' });
          if (record.after) throw Error('Cancel saved the project');
          await page.reload({ waitUntil: 'commit' });
          await dialog.waitFor({ timeout: 110000 });
        }
        await press(button('Open editable version'));
        await dialog.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => !new URL(location.href).searchParams.has('project'));
      }
      await button('File actions').waitFor({ timeout: 110000 });

      await page
        .locator('[data-cad-zero-connect-piece] [data-cad-zero-connect-material]')
        .first()
        .waitFor({ state: 'visible', timeout: 45000 });
      await page.waitForFunction(
        () => document.querySelector('[data-cad-zero-connect-piece]'),
        {},
        { timeout: 35000 },
      );
      record.rendered = await page.locator('[data-cad-zero-connect-piece]').count();
      await page.screenshot({ path: folder + 'after20-' + name + '-' + mode + '.png' });
      if (name === 'outline-conflict') {
        record.conflictOpened = !record.after && record.rendered === orig.pieces.length;
        continue;
      }
      let prior;
      const production = async () => {
        if (expectGradeWorker) {
          const loaded = await page.evaluate(() => window.gradeResults);
          (record.grades ??= []).push(loaded);
          if (!loaded.some((sizes) => same(sizes, ['XS', 'S', 'M', 'L', 'XL'])))
            throw Error('Missing graded worker result on ' + phase);
        }
        await page
          .locator('[data-production-status]:not([data-production-status=pending])')
          .first()
          .waitFor({ state: 'attached', timeout: 85000 });
        const status = await page
          .locator('[data-production-status]')
          .first()
          .getAttribute('data-production-status');
        await press(button('Production check'));
        const panel = page.locator('[data-production-review]');
        if (process.env.LEKALO_SURVEY === '1' && name === '76348bf4f0a2e9') {
          // The file is blocked on BP. A separate authored notch is off
          // CLR_4. The overview must expose both before and after a ZIP save.
          await press(panel.getByRole('button', { name: 'Review all', exact: true }));
          const survey = panel.locator('[data-production-survey=ready]');
          await survey.waitFor({ timeout: 85000 });
          const blocker = await panel.locator('[data-survey-role]').first().innerText();
          if (!blocker.includes('BP') || !blocker.includes('Check drill marks and internal lines'))
            throw Error('Missing internal line check on BP');
          const mark = panel.locator('[data-survey-role=mark]').filter({
            hasText: /CLR_4[\s\S]*Notch 2 · 0\.19 mm off cut/,
          });
          await press(mark);
          await press(panel.getByRole('button', { name: 'review notch', exact: true }));
          const pin = page.locator('[data-desk-location]').first();
          const distance = await pin.evaluate((node) => {
            const a = node.getBoundingClientRect();
            const b = node.ownerSVGElement.getBoundingClientRect();
            return Math.hypot(
              a.x + a.width / 2 - b.x - b.width / 2,
              a.y + a.height / 2 - b.y - b.height / 2,
            );
          });
          if (distance > 2) throw Error('Notch marker is not centred');
          (record.notchFocus ??= []).push(distance);
          await press(button('Back to pattern'));
          await survey.waitFor({ timeout: 85000 });
          if ((await mark.getAttribute('aria-pressed')) !== 'true')
            throw Error('Selected notch lost on return');
        }
        await press(panel.getByRole('button', { name: 'Review DXF' }));
        const output = panel.locator('[data-production-file]');
        const detail = (await output.innerText()).slice(0, 200);
        const overflow = await panel.evaluate((el) => el.scrollWidth - el.clientWidth);
        const show = panel.getByRole('button', { name: /^show piece$/i });
        const jump = panel.getByRole('button', { name: /^open /i });
        if (groups) {
          record.group = await inspectGroupUI(
            page,
            panel,
            press,
            record.group,
            read(current).editable.edits,
            name,
          );
        } else if (phase === 'reopen' && ((await show.isVisible()) || (await jump.isVisible()))) {
          const size = (await show.isVisible())
            ? orig.size
            : (await jump.innerText()).replace(/^open\s+/i, '').trim();
          await press((await show.isVisible()) ? show : jump);
          await panel.locator('[data-production-paper]').waitFor({ timeout: 60000 });
          await page
            .locator('[data-production-status]:not([data-production-status=pending])')
            .first()
            .waitFor({ state: 'attached', timeout: 85000 });
          record.issueSize = await panel.getAttribute('data-review-size');
          if (record.issueSize?.toUpperCase() !== size.toUpperCase())
            throw Error('Incorrect issue size ' + record.issueSize);
          record.target = await panel.getAttribute('data-review-piece');
          if (!orig.pieces.some((piece) => piece.pieceId === record.target))
            throw Error('Wrong production target ' + record.target);
          record.finding = await panel.getAttribute('data-review-issue');
          record.heading = await panel.locator('[data-review-title]').innerText();
          if (!record.finding || !record.heading.includes(detail.split('\n')[0]))
            throw Error('Incorrect finding ' + record.heading);
          if (process.env.LEKALO_PAIR && !['stitch', 'cut', 'readback'].includes(record.finding)) {
            await press(panel.getByRole('button', { name: 'Review drawing', exact: true }));
            if ((await panel.getAttribute('data-review-piece')) !== record.target)
              throw Error('Drawing switched to a different piece');
          }
          if (process.env.LEKALO_PAIR)
            record.pair = await inspectPairUI(page, panel, press, folder + 'pair-' + name + '.png');
        }
        if (pairTrials.has(name)) {
          prior = await savedPairUI(
            page,
            panel,
            press,
            pairTrials.get(name),
            prior,
            folder + 'paired-' + name,
          );
          if (phase === 'reopen') {
            if (read(current).editable.edits[pairTrials.get(name)]?.allowanceMm !== 7.5)
              throw Error('Missing allowance in saved ZIP');
            record.pairSaved = true;
          }
        }
        await press(panel.getByRole('button', { name: 'Back to pattern' }));
        await panel.waitFor({ state: 'hidden' });
        if (/interrupted|another tab|I\/O read|stale drawing/i.test(detail) || overflow > 1)
          throw Error('Incorrect check ' + detail);
        return { status, detail };
      };
      record.readyBefore = await production();
      phase = 'edit';
      const shape = page
        .locator('[data-cad-zero-connect-piece] [data-cad-zero-connect-material]')
        .first();
      const box = await shape.boundingBox();
      const pos = [box.x + box.width / 2, box.y + box.height / 2];
      if (touch) await page.touchscreen.tap(...pos);
      else await page.mouse.click(...pos);
      if (touch && !(await button('Increase cut quantity').isVisible())) {
        if (await button('Pattern tools and panels').isVisible())
          await press(button('Pattern tools and panels'));
        await press(button('Design Summary'));
      }
      await press(button('Increase cut quantity'));

      if (touch && (await button('Close Design Summary').isVisible()))
        await press(button('Close Design Summary'));
      await press(button('File actions'));
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/admin/pattern-project/save') &&
            response.request().method() === 'POST' &&
            response.ok(),
          { timeout: 90000 },
        ),
        press(
          page
            .getByText(/^save$/i)
            .filter({ visible: true })
            .first(),
        ),
      ]);

      // Reload the actual save response as soon as the application goes idle.
      page.on('dialog', async (d) => {
        console.log('dialog', d.type(), d.message().slice(0, 90));
        if (d.type() === 'beforeunload' && record.saves === 1) await d.accept();
        else await d.dismiss();
      });
      await page.waitForLoadState('networkidle', { timeout: 8500 }).catch(() => {});
      phase = 'reload';
      await page.reload({ waitUntil: 'commit', timeout: 60000 });
      phase = 'reopen';
      await button('File actions').waitFor({ timeout: 50000 });
      await page
        .locator('[data-cad-zero-connect-piece] [data-cad-zero-connect-material]')
        .first()
        .waitFor({ state: 'visible', timeout: 45000 });
      await page.waitForFunction(
        (n) => document.querySelectorAll('[data-cad-zero-connect-piece]').length === n,
        record.before.pieces,
        { timeout: 20000 },
      );
      record.readyAfter = await production();
      if (!groups && record.readyBefore.status !== record.readyAfter.status)
        throw Error('Cut quantity changed the DXF verdict');
      record.reopened = reads === 2 && record.saves === 1 && record.cornerIdsKept;
      if (!record.reopened) throw Error('Missing second read, duplicate save or lost corners');
    } catch (e) {
      record.error = String(e).slice(0, 460);
      record.message = (
        await page
          .locator('body')
          .innerText({ timeout: 4000 })
          .catch(() => '')
      ).slice(0, 220);
    } finally {
      console.log(JSON.stringify(record));
      await writeFile(folder + 'after20.json', JSON.stringify(results, null, 2));
      await page.close();
    }
  }
  await browser.close();
}

if (
  !results.length ||
  results.some(
    (r) =>
      r.error ||
      r.errors.length ||
      (r.name === 'outline-conflict'
        ? !r.conflictOpened
        : r.projectId !== 'QA20' ||
          r.reads !== 1 ||
          r.rendered !== r.before.pieces ||
          !r.after ||
          r.before.pieces !== r.after.pieces ||
          r.before.size !== r.after.size ||
          r.before.marks !== r.after.marks ||
          r.before.seams !== r.after.seams ||
          !r.reopened ||
          ['fasteners', 'sheets', 'darts', 'POM'].some((k) => r.before[k] !== r.after[k]) ||
          r.changedQuantity?.length !== 1 ||
          !r.extensions ||
          r.waistband === false ||
          !r.fabricIds ||
          r.seamsLost ||
          r.marksLost),
  )
)
  process.exitCode = 1;

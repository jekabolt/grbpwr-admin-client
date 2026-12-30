import { isDeepStrictEqual as same } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium, webkit } from '@playwright/test';
import { setupRelease, releaseUrl } from './lekalo-desk-release.mjs';
import { unzipSync, strFromU8 } from 'fflate';
import { createHash } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
const root = process.env.LEKALO_ZIP_SET;
if (!root) throw Error('Set LEKALO_ZIP_SET to an isolated project directory.');
const folder = 'test-results/archive-review-final/';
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
for (const mode of ['desktop', 'phone', 'tablet']) {
  const touch = mode !== 'desktop';
  const browser = await (touch ? webkit : chromium).launch();
  for (const name of touch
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
    page.setDefaultTimeout(16000);
    page.on('pageerror', (e) => record.errors.push(e.message.slice(0, 100)));
    try {
      await setupRelease(page);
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
      let reads = 0;
      await page.route('**/api/admin/pattern-project/QA20*', (r) => {
        reads++;
        return r.fulfill({ json: { project, payload: payload.toString('base64') } });
      });
      await page.route('**/api/admin/pattern-project/save', async (r) => {
        const body = r.request().postDataJSON();
        const bytes = Buffer.from(body.payload, 'base64');
        const saved = read(bytes);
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
        await r.fulfill({
          json: {
            project: {
              ...project,
              lockVersion: 2,
              currentRevision: 2,
              payloadSize: bytes.length,
              payloadSha256: createHash('sha256').update(bytes).digest('hex'),
            },
          },
        });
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
      await page.waitForTimeout(1400);
      if (mode === 'phone') {
        await press(button('View and size'));
        await press(
          page
            .getByRole('group', { name: 'Workspace view' })
            .getByRole('button', { name: 'Pattern' }),
        );
      }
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
      await page.waitForTimeout(700);
    } catch (e) {
      record.error = String(e).slice(0, 160);
      record.message = (await page.locator('body').innerText()).slice(0, 220);
    } finally {
      console.log(JSON.stringify(record));
      await writeFile(folder + 'after20.json', JSON.stringify(results, null, 2));
      await page.close();
    }
  }
  await browser.close();
}

if (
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
          r.changedQuantity?.length !== 1 ||
          !r.extensions ||
          r.waistband === false ||
          !r.fabricIds ||
          r.seamsLost ||
          r.marksLost),
  )
)
  process.exitCode = 1;

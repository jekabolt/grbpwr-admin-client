// Smoke-test a real project archive against the client bundle. The API is isolated:
// no QA sessions, writes or test archives ever go to the deployed workspace.
import { readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { chromium, webkit } from '@playwright/test';
import { capture, setupRelease, releaseUrl } from './lekalo-desk-release.mjs';
import { unzipSync, strFromU8 } from 'fflate';

const fixture = process.env.LEKALO_RANGE_ZIP;
if (!fixture) throw Error('Set LEKALO_RANGE_ZIP to the edited Shirt M or L project.');
const payload = await readFile(fixture);
const read = (bytes) => JSON.parse(strFromU8(unzipSync(bytes)['project.json']));
const original = read(payload);
const expected = new Set([original.size, ...original.editable.sizeRange.rows.map((r) => r.size)]);
assert.ok(expected.has('M') && expected.has('L'));
const project = {
  id: 'QA19',
  lockVersion: 1,
  currentRevision: 1,
  title: 'QA Shirt',
  format: original.schemaVersion,
  payloadSize: payload.length,
  payloadSha256: createHash('sha256').update(payload).digest('hex'),
};
const url = new URL(releaseUrl);
url.searchParams.set('project', project.id);

async function run(width, engine) {
  const touch = width !== 1440;
  const name = 'range-' + engine.name() + '-' + width;
  const browser = await engine.launch();
  const page = await browser.newPage({
    viewport: { width, height: width === 390 ? 844 : width === 1180 ? 820 : 900 },
    isMobile: touch,
    hasTouch: touch,
  });
  const errors = [];
  let writes = 0,
    saved;
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(20000);
  await setupRelease(page);
  await page.route('**/api/admin/pattern-project/QA19*', (r) =>
    r.fulfill({ json: { project, payload: payload.toString('base64') } }),
  );
  await page.route('**/api/admin/pattern-project/save', async (r) => {
    writes++;
    if (writes === 1) return r.abort('failed');
    const body = r.request().postDataJSON();
    saved = body;
    const received = Buffer.from(body.payload, 'base64');
    return r.fulfill({
      json: {
        project: {
          ...project,
          lockVersion: 2,
          currentRevision: 2,
          payloadSize: received.length,
          payloadSha256: createHash('sha256').update(received).digest('hex'),
        },
      },
    });
  });
  const button = (label) => page.getByRole('button', { name: label, exact: true }).first();
  const press = async (el) => (touch ? el.tap() : el.click());
  try {
    await page.goto(url.href, { waitUntil: 'commit', timeout: 60000 });
    await page.waitForFunction(
      () =>
        Object.entries(localStorage).filter(
          ([k, v]) => k.includes('shirt-pieces:1:') && JSON.parse(v)?.BP_1?.moves?.length,
        ).length === 2,
      undefined,
      { timeout: 180000 },
    );
    const moved = await page.evaluate(() =>
      Object.entries(localStorage)
        .filter(
          ([k, v]) =>
            k.includes('shirt-pattern-marks:1:') &&
            Array.isArray(JSON.parse(v)) &&
            JSON.parse(v).filter((m) => m.selectionGroup === 'pair').length === 2,
        )
        .map(([k]) => k.split(':').at(-1))
        .sort(),
    );
    assert.deepEqual(moved, ['L', 'M']);
    if (width === 390) {
      await press(button('View and size'));
      await press(
        page
          .getByRole('group', { name: 'Workspace view' })
          .getByRole('button', { name: 'Pattern' }),
      );
    }
    const back = page
      .locator('[data-cad-zero-connect-piece="BP_1"] [data-cad-zero-connect-material]')
      .first();
    await back.waitFor();
    const rect = await back.boundingBox();
    const pos = [rect.x + rect.width / 4, rect.y + rect.height / 2];
    if (touch) await page.touchscreen.tap(...pos);
    else await page.mouse.click(...pos);
    await press(button(/^edit contour$/i));
    await page.locator('[data-contour-focus]').first().waitFor();
    await capture(page, name + '-open', touch);
    await press(button('Back to pattern'));
    await press(button('File actions'));
    const save = () =>
      press(
        page
          .getByText(/^save$/i)
          .filter({ visible: true })
          .first(),
      );
    await save();
    await page.waitForFunction(() => document.body.innerText.toLowerCase().includes('save failed'));
    assert.equal(writes, 1);
    await press(button('File actions'));
    await save();
    await page.waitForFunction(() => document.body.innerText.toLowerCase().includes('saved'));
    assert.equal(writes, 2);
    assert.equal(saved.projectId, project.id);
    assert.equal(Number(saved.expectedLockVersion), 1);
    const next = read(Buffer.from(saved.payload, 'base64'));
    assert.equal(next.size, original.size);
    assert.deepEqual(
      next.editable.sizeRange.rows.map((r) => [r.size, r.cut?.edits.BP_1?.moves]),
      original.editable.sizeRange.rows.map((r) => [r.size, r.cut?.edits.BP_1?.moves]),
    );
    assert.equal(next.patternMarks.filter((m) => m.selectionGroup === 'pair').length, 2);
    assert.equal(
      next.editable.sizeRange.construction
        .flatMap((r) => r.marks)
        .filter((m) => m.selectionGroup === 'pair').length,
      2,
    );
    assert.deepEqual(errors, []);
    console.log(name, 'open, contour, interrupted save and retry passed');
  } catch (e) {
    console.log(
      name,
      writes,
      errors.slice(0, 2),
      (await page.locator('body').innerText()).slice(0, 780),
    );
    await page.screenshot({ path: 'test-results/' + name + '-error.png' });
    throw e;
  } finally {
    await browser.close();
  }
}
for (const width of process.argv.includes('--desktop') ? [1440] : [1440, 390, 1180])
  await run(width, width === 1440 ? chromium : webkit);

import { chromium, webkit } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { setupRelease, releaseUrl } from './lekalo-desk-release.mjs';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
let attaches = 0,
  uploads = 0;
assert.ok(
  process.env.LEKALO_CARD_SOURCE,
  'Provide the seven-piece pocketing DXF as LEKALO_CARD_SOURCE',
);
const width = Number(process.env.LEKALO_CARD_WIDTH ?? 1440),
  touch = width < 1440;
const browser = await (touch ? webkit : chromium).launch();
const p = await browser.newPage({
  viewport: { width, height: width === 390 ? 844 : width === 1180 ? 820 : 900 },
  isMobile: touch,
  hasTouch: touch,
});
if (!touch && process.env.LEKALO_CPU) {
  const cpu = await p.context().newCDPSession(p);
  await cpu.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.LEKALO_CPU) });
}
const press = async (el) => (touch ? el.tap({ timeout: 11000 }) : el.click({ timeout: 11000 }));
p.setDefaultTimeout(25000);
const source = await readFile(process.env.LEKALO_CARD_SOURCE);
const purpose = 'TECH_CARD_BOM_PURPOSE_MAIN',
  rowId = '01PATTERNROW000000000000001',
  src = 'https://workspace.test/media/qa.dxf';
const entry = {
  techCard: '271',
  cardName: 'QA',
  slot: purpose,
  purpose,
  slotLabel: 'Main',
  target: rowId,
  source: src,
  sourceName: 'qa.dxf',
  openSource: '1',
};
const url = new URL(releaseUrl);
url.search = new URLSearchParams(entry).toString();
let project, payload, output;
const savedUrl = 'https://workspace.test/media/new.dxf';
const card = {
  id: 271,
  lockVersion: 1,
  techCard: {
    name: 'QA',
    styleNumber: 'QA',
    sizeIds: [1],
    baseSampleSizeId: 1,
    patterns: [
      {
        lineKey: rowId,
        url: src,
        filename: 'qa.dxf',
        sizeId: 1,
        fabricPurpose: purpose,
        version: 1,
      },
    ],
    pieces: [],
    bomItems: [
      {
        lineKey: '01BOMITEM00000000000000001',
        name: 'Main',
        purpose,
        section: 'TECH_CARD_BOM_SECTION_FABRIC',
        fabricPurpose: purpose,
      },
    ],
  },
};
await setupRelease(p);
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 150));
});
const router = async (r) => {
  const req = r.request(),
    path = new URL(req.url()).pathname;

  if (process.env.LEKALO_SLOW_SYNC && path.includes('/tech-card-operations-')) {
    console.log('simulate delayed operations chunk');
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  if (path === '/media/qa.dxf') return r.fulfill({ body: source, contentType: 'application/dxf' });
  if (path.endsWith('/dictionary'))
    return r.fulfill({
      json: { dictionary: { sizes: [{ id: 1, name: 'S' }] }, sizes: [{ id: 1, name: 'S' }] },
    });
  if (path.endsWith('/content/pattern')) {
    const b = req.postDataJSON();
    uploads++;
    output = Buffer.from(b.raw, 'base64');
    console.log('staged', output.length);
    return r.fulfill({ json: { url: savedUrl, filename: 'qa.dxf', sizeBytes: output.length } });
  }
  if (path === '/media/new.dxf') return r.fulfill({ body: output, contentType: 'application/dxf' });
  if (path.endsWith('/tech-card/update')) {
    const b = req.postDataJSON();
    if (Number(b.expectedLockVersion) !== card.lockVersion)
      return r.fulfill({ status: 409, json: {} });
    console.log(
      'card write',
      card.lockVersion,
      'UNI pieces',
      b.techCard.pieces?.filter((p) => p.ungraded).length,
    );
    card.techCard = b.techCard;
    card.lockVersion++;
    return r.fulfill({ json: { lockVersion: card.lockVersion } });
  }
  if (path.endsWith('/pattern-project/QA20/attach')) {
    if (++attaches === 1) return r.fulfill({ json: {} });
    project.techCardId = 271;
    project.lockVersion++;
    return r.fulfill({ json: { project } });
  }
  if (path.endsWith('/tech-card/271')) return r.fulfill({ json: { techCard: card } });
  if (path.endsWith('/pattern-project/save')) {
    const b = req.postDataJSON();
    payload = b.payload;
    project = {
      id: 'QA20',
      lockVersion: 1 + (project?.lockVersion ?? 0),
      currentRevision: 1 + (project?.currentRevision ?? 0),
      title: b.title,
      format: b.format,
      payloadSha256: b.payloadSha256,
      payloadSize: Buffer.from(payload, 'base64').length,
    };
    return r.fulfill({ json: { project } });
  }
  if (path.endsWith('/pattern-project/QA20')) return r.fulfill({ json: { project, payload } });
  return r.fallback();
};
// Some engines scope a worker request to the context instead of the page.
await p.context().route('**/media/*.dxf', router);
await p.route('**/*', router);
try {
  await p.goto(url.href, { waitUntil: 'commit' });
  await p.getByRole('button', { name: 'File actions' }).first().waitFor({ timeout: 60000 });
  const button = (n) => p.getByRole('button', { name: n, exact: true }).first();
  if (width === 390) {
    await press(button('View and size'));
    await press(
      p.getByRole('group', { name: 'Workspace view' }).getByRole('button', { name: 'Pattern' }),
    );
  }
  const shape = p.locator('[data-cad-zero-connect-piece] [data-cad-zero-connect-material]').first();
  await shape.waitFor({ timeout: 25000 });
  const box = await shape.boundingBox();
  const pos = [box.x + box.width / 2, box.y + box.height / 2];
  if (touch) await p.touchscreen.tap(...pos);
  else await p.mouse.click(...pos);
  if (touch && !(await button('Increase cut quantity').isVisible())) {
    if (await button('Pattern tools and panels').isVisible())
      await press(button('Pattern tools and panels'));
    await press(button('Design Summary'));
  }
  await press(button('Increase cut quantity'));
  if (await button('Close Design Summary').isVisible()) await press(button('Close Design Summary'));
  if (!(await button('done').isVisible())) await press(button('File actions'));
  await press(button('done'));
  await button('AUTO').waitFor();
  const pending = () => {
    assert.equal(project.currentRevision, 1);
    assert.equal(attaches, 0);
    assert.equal(card.lockVersion, 1);
  };
  pending();
  await press(p.getByRole('button', { name: /^cancel$/i }).last());
  await button('Retry sync').waitFor({ timeout: 5000 });
  pending();
  await press(button('Retry sync'));
  await button('AUTO').waitFor();
  pending();
  await press(button('AUTO'));
  await p.getByText(/attachment incomplete/).waitFor({ timeout: 9000 });
  assert.equal(card.techCard.patterns[0].url, savedUrl);
  const before = [uploads, card.lockVersion, project.currentRevision];
  await press(button('Retry sync'));
  await p.getByText('Project and pattern saved').waitFor();
  assert.deepEqual([uploads, card.lockVersion, project.currentRevision], before);
  assert.equal(attaches, 2);
  assert.equal(project.currentRevision, 2);
  assert.equal(project.techCardId, 271);
  assert.equal(card.techCard.patterns.length, 1);
  assert.equal(card.techCard.pieces.length, 7);
  // All seven blocks in this pocketing fixture are UNI. A separate late
  // prefill would either miss the first save or bump the card twice.
  assert.ok(card.techCard.pieces.every((piece) => piece.ungraded === true));
  const archive = JSON.parse(strFromU8(unzipSync(Buffer.from(payload, 'base64'))['project.json']));
  assert.ok(Object.values(archive.editable.edits).some((edit) => edit.cutQuantity === 2));
  assert.deepEqual(before, [1, 2, 2]);
  await p
    .getByText(/^7 pieces$/i)
    .first()
    .waitFor({ timeout: 15000 });
  assert.equal(await p.getByText(/^not loaded$/i).count(), 0);
  await p.screenshot({ path: 'test-results/card-delivered-' + width + '.png' });
  const second = await browser.newPage();
  second.on('pageerror', (e) => errors.push(e.message));
  await setupRelease(second);
  await second.context().route('**/media/*.dxf', router);
  await second.route('**/*', router);
  await second.goto('https://workspace.test/tech-cards/271?tab=patterns', { waitUntil: 'commit' });
  await second
    .getByText(/^7 pieces$/i)
    .first()
    .waitFor({ timeout: 15000 });
  assert.equal(await second.getByText(/^not loaded$/i).count(), 0);
  await second
    .getByRole('button', { name: 'history', exact: true })
    .last()
    .click({ timeout: 9000 });
  await second.getByText('download', { exact: true }).last().click({ timeout: 5000 });
  const [downloading] = await Promise.all([
    second.waitForEvent('download', { timeout: 8500 }),
    second.getByText('DXF graded', { exact: true }).first().click({ timeout: 4000 }),
  ]);
  assert.ok((await readFile(await downloading.path())).equals(output));
  assert.deepEqual(errors, []);
  assert.ok(!source.equals(output));
  console.log('Verified new DXF in separate session', width, output.length);
} catch (e) {
  console.log((await p.locator('body').innerText()).slice(-700));
  console.log(
    'buttons',
    await p
      .getByRole('button')
      .evaluateAll((nodes) =>
        nodes.map((el) => el.getAttribute('aria-label') || el.innerText).slice(-34),
      ),
  );
  await p.screenshot({ path: 'test-results/card-failure-' + width + '.png' });
  throw e;
} finally {
  await browser.close();
}

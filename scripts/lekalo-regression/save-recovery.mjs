// Private fixtures stay in memory. All editor requests go to setupRelease's
// isolated origin. Two pages have their own sessions and one versioned server.
import { readFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { chromium, webkit } from '@playwright/test';
import { setupRelease, releaseUrl } from '../lekalo-desk-release.mjs';
const manifest = JSON.parse(
  await readFile(process.env.LEKALO_MANIFEST ?? 'test-results/20d/in.json', 'utf8'),
);
const id = process.env.LEKALO_SAVE_CASE ?? 'bdb748576c7c20';
const root = process.env.LEKALO_UI_ROOT ?? 'test-results/lekalo-save';
await mkdir(root, { recursive: true });
const bytes = await readFile(manifest.find((row) => row.id === id).path);
const hash = (b) => createHash('sha256').update(b).digest('hex');
const read = (b) => JSON.parse(strFromU8(unzipSync(b)['project.json']));
const quantities = (b) =>
  Object.entries(read(b).editable.edits)
    .filter(([, v]) => v.cutQuantity > 1)
    .map(([k, v]) => [k, v.cutQuantity]);
assert.equal(hash(bytes).slice(0, 14), id);
for (const width of process.env.LEKALO_WIDTH
  ? [Number(process.env.LEKALO_WIDTH)]
  : [1440, 390, 1180]) {
  const touch = width !== 1440;
  const browser = await (touch ? webkit : chromium).launch();
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : touch ? 820 : 900 },
    isMobile: touch,
    hasTouch: touch,
  });
  const project = {
    id: 'QA30',
    title: 'Save test',
    lockVersion: 1,
    currentRevision: 1,
    format: 'lekalo-shirt-project/1',
    payloadSize: bytes.length,
    payloadSha256: hash(bytes),
  };
  let blob = bytes,
    mode = 'normal',
    writes = 0,
    committed = 0,
    local,
    offline = false;
  const errors = [];
  const press = async (el) => (touch ? el.tap() : el.click());
  async function session(noStorage = false) {
    const p = await context.newPage();
    if (noStorage)
      await p.addInitScript(() => {
        const open = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function (name, ...args) {
          if (name.includes('lekalo-saves-1-'))
            throw new DOMException('No storage', 'QuotaExceededError');
          return open.call(this, name, ...args);
        };
      });
    p.setDefaultTimeout(15500);
    p.on('pageerror', (e) => errors.push(String(e).slice(0, 100)));
    p.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()));
    await setupRelease(p);
    await p.route('**/api/admin/pattern-project/QA30*', (r) =>
      offline ? r.abort() : r.fulfill({ json: { project, payload: blob.toString('base64') } }),
    );
    await p.route('**/api/admin/pattern-project/save', async (r) => {
      const x = r.request().postDataJSON();
      writes++;
      const candidate = Buffer.from(x.payload, 'base64');
      assert.equal(hash(candidate), x.payloadSha256);
      if (mode === 'drop-before') return r.abort('failed');
      if (Number(x.expectedLockVersion) !== project.lockVersion) {
        local = candidate;
        return r.fulfill({ status: 409, json: { code: 10, message: 'project changed' } });
      }
      committed++;
      blob = candidate;
      Object.assign(project, {
        title: x.title,
        format: x.format,
        lockVersion: project.lockVersion + 1,
        currentRevision: project.currentRevision + 1,
        payloadSha256: x.payloadSha256,
        payloadSize: blob.length,
      });
      if (mode === 'drop-after') return r.abort('failed');
      if (mode === 'lose-both') {
        offline = true;
        return r.abort('failed');
      }
      return r.fulfill({ json: { project } });
    });
    const button = (name) => p.getByRole('button', { name, exact: true }).first();
    const go = async (label) => press(button(label));
    const file = async (label) => {
      await go('File actions');
      await press(p.getByText(label, { exact: true }).filter({ visible: true }).first());
    };
    async function loaded() {
      await button('File actions').waitFor({ timeout: 60000 });
      if (width !== 390)
        await press(
          p
            .getByRole('group', { name: 'Workspace view' })
            .getByRole('button', { name: 'Pattern', exact: true }),
        );
      await p
        .locator('[data-cad-zero-connect-piece] [data-cad-zero-connect-material]')
        .first()
        .waitFor({ timeout: 60000 });
    }
    const url = new URL(releaseUrl);
    url.search = '?project=' + project.id;
    await p.goto(url.href, { waitUntil: 'commit' });
    await loaded();
    async function increase(n = 1) {
      await p.bringToFront();
      const shape = p
        .locator('[data-cad-zero-connect-piece] [data-cad-zero-connect-material]')
        .first();
      const box = await shape.boundingBox();
      const at = [box.x + box.width / 2, box.y + box.height / 2];
      if (touch) await p.touchscreen.tap(...at);
      else await p.mouse.click(...at);
      if (touch && !(await button('Increase cut quantity').isVisible())) {
        if (await button('Pattern tools and panels').isVisible())
          await go('Pattern tools and panels');
        await go('Design Summary');
      }
      for (let i = 0; i < n; i++) await go('Increase cut quantity');
      if (touch && (await button('Close Design Summary').isVisible()))
        await go('Close Design Summary');
    }
    const save = () => file(/^save$/i);
    const version = (n) =>
      p.waitForFunction(
        (n) => Number(new URL(location.href).searchParams.get('projectLock')) === n,
        n,
        { timeout: 30000 },
      );
    const panel = p.locator('[data-project-recovery]');
    const state = (s) =>
      p.locator('[data-project-recovery="' + s + '"]').waitFor({ timeout: 30000 });
    const action = (name) => press(panel.getByRole('button', { name, exact: true }).first());
    return { p, go, file, loaded, increase, save, version, panel, state, action };
  }
  async function lostCreationReply(closeTab = false) {
    const a = await session(),
      { p } = a;
    let reads = 0,
      creates = 0,
      created;
    const title = 'First receipt ' + width;
    let payload;
    await a.increase();
    await p.route('**/api/admin/pattern-project/save', async (route) => {
      const x = route.request().postDataJSON();
      creates++;
      assert.match(x.creationId, /^[A-Z2-7]{26}$/);
      assert.equal(x.projectId, '');
      assert.equal(x.title, title);
      const b = Buffer.from(x.payload, 'base64');
      assert.equal(hash(b), x.payloadSha256);
      created = {
        ...project,
        currentRevision: 1,
        lockVersion: 1,
        title: x.title,
        id: x.creationId,
        payloadSha256: x.payloadSha256,
        payloadSize: b.length,
      };
      payload = x.payload;
      await p.route('**/api/admin/pattern-project/' + created.id + '*', (q) => {
        reads++;
        return q.fulfill({ json: { project: created, payload: x.payload } });
      });
      return route.abort('failed');
    });
    await a.file(/^save as$/i);
    const modal = p.locator('[data-cad-dialog]').filter({ hasText: /project name/i });
    await modal.locator('input').fill(title);
    await press(modal.getByRole('button', { name: /^save$/i }));
    if (closeTab) {
      await p.waitForFunction(() => !!document.querySelector('[data-project-recovery]'));
      assert.ok(payload);
      await p.close({ runBeforeUnload: false });
      const b = await session();
      await b.p.route('**/api/admin/pattern-project/' + created.id + '*', (q) =>
        q.fulfill({ json: { project: created, payload } }),
      );
      await b.file(/^local copies$/i);
      await b.state('copies');
      await b.action('check server');
      await b.panel.getByText('Saved on server · v1').waitFor();
      const [copy] = await Promise.all([b.p.waitForEvent('download'), b.action('download zip')]);
      assert.equal(hash(await readFile(await copy.path())), created.payloadSha256);
      assert.equal(creates, 1);
      console.log(width, 'local copy verified after closing the tab');
      await b.p.close();
      return;
    }
    await a.state('saved');
    await a.action('use receipt');
    await p.waitForFunction(
      (id) => new URL(location.href).searchParams.get('project') === id,
      created.id,
    );
    await p.reload({ waitUntil: 'commit' });
    await a.loaded();
    assert.equal(creates, 1);
    assert.ok(reads >= 2);
    console.log(width, 'first write recovered', creates, reads);
    await p.close();
  }
  try {
    if (process.env.LEKALO_FIRST_SAVE === '1') await lostCreationReply();
    const a = await session(),
      b = await session();
    await a.increase();
    await a.save();
    await a.version(2);
    const saved2 = hash(blob);
    console.log(width, 'v2', writes, committed);
    await b.increase(2);
    await b.save();
    await b.state('conflict');
    assert.match(await b.panel.innerText(), /ZIP kept on this device/i);
    assert.equal(hash(blob), saved2);
    assert.notDeepEqual(quantities(blob), quantities(local));
    await b.p.screenshot({ path: root + '/conflict-' + width + '.png' });
    await b.action('reload…');
    await b.action('cancel');
    const [event] = await Promise.all([b.p.waitForEvent('download'), b.action('download zip')]);
    assert.equal(hash(await readFile(await event.path())), hash(local));
    await b.action('reload…');
    await b.action('load server version');
    await b.panel.waitFor({ state: 'hidden' });
    await b.version(2);
    await b.p.reload({ waitUntil: 'commit' });
    await b.loaded();
    await b.file(/^local copies$/i);
    await b.state('copies');
    const [copy] = await Promise.all([b.p.waitForEvent('download'), b.action('download zip')]);
    assert.equal(hash(await readFile(await copy.path())), hash(local));
    await b.action('open copy');
    await b.p.waitForFunction(() => !new URL(location.href).searchParams.has('project'));
    await b.loaded();
    assert.equal(hash(blob), saved2);
    assert.equal(writes, 2);
    console.log(width, 'conflict, cancel, download, reload, recover exact bytes, detach');
    await b.p.close();
    mode = 'drop-before';
    await a.increase();
    await a.save();
    await a.state('unchanged');
    assert.equal(writes, 3);
    assert.equal(hash(blob), saved2);
    mode = 'normal';
    await a.action('retry save');
    await a.version(3);
    assert.equal(writes, 4);
    mode = 'drop-after';
    await a.increase();
    await a.save();
    await a.version(4);
    assert.equal(writes, 5);
    console.log(width, 'before and after write verified');
    mode = 'lose-both';
    await a.increase();
    await a.save();
    await a.panel.getByRole('alert').waitFor();
    offline = false;
    await a.action('check again');
    await a.state('saved');
    await a.action('use receipt');
    await a.version(5);
    assert.equal(writes, 6);
    assert.equal(committed, 4);
    console.log(width, 'verified receipt after reconnect', writes, committed, 'OK');
    mode = 'normal';
    const stale = await session();
    const limited = await session(true);
    await a.increase();
    await a.save();
    await a.version(6);
    await stale.increase(2);
    await stale.save();
    await stale.state('conflict');
    await stale.action('reload…');
    await a.increase();
    await a.save();
    await a.version(7);
    await stale.action('load server version');
    await stale.panel.getByText(/Server version not loaded/i).waitFor();
    await stale.action('cancel');
    await stale.action('check again');
    await stale.state('conflict');
    assert.match(await stale.panel.innerText(), /v7/);
    await stale.action('keep editing');
    await stale.p.close();
    const newest = hash(blob);
    await limited.increase();
    await limited.save();
    await limited.state('conflict');
    assert.match(await limited.panel.innerText(), /ZIP in this tab only/i);
    assert.equal(await limited.panel.getByRole('button', { name: 'reload…' }).count(), 0);
    const [kept] = await Promise.all([
      limited.p.waitForEvent('download'),
      limited.action('download zip'),
    ]);
    assert.equal(hash(await readFile(await kept.path())), hash(local));
    assert.equal(hash(blob), newest);
    assert.equal(committed, 6);
    assert.equal(writes, 10);
    if (process.env.LEKALO_FIRST_SAVE === '1') await lostCreationReply(true);
    assert.deepEqual(errors, []);
    console.log(width, 'stale confirmation and quota failure protected', writes, committed, 'OK');
  } catch (error) {
    for (const [i, p] of context.pages().entries())
      await p
        .screenshot({ path: root + '/save-failed-' + width + '-' + i + '.png' })
        .catch(() => {});
    console.log('fail', width, writes, committed, errors);
    throw error;
  } finally {
    await browser.close();
  }
}

import { chromium, webkit } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { setupRelease, releaseUrl } from './lekalo-desk-release.mjs';
import { nativeSample, unlabelledSample } from './lekalo-regression/native-sample.mjs';
const folder = 'test-results/20e/ui';
await mkdir(folder, { recursive: true });
for (const width of process.env.LEKALO_WIDTH
  ? [Number(process.env.LEKALO_WIDTH)]
  : [1440, 390, 1180]) {
  const touch = width !== 1440;
  const b = await (touch ? webkit : chromium).launch();
  try {
    for (const [name, opts] of [
      ['marks', { stitch: true }],
      ['stitch', { layer: 14, marks: false }],
      ['flat', {}],
    ]) {
      const p = await b.newPage({
        viewport: { width, height: width === 1440 ? 900 : width === 390 ? 844 : 820 },
        hasTouch: touch,
        isMobile: touch,
      });
      p.setDefaultTimeout(50000);
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      const press = async (el) => (touch ? el.tap() : el.click());
      const button = (name) => p.getByRole('button', { name, exact: true }).first();
      try {
        await setupRelease(p);
        const url = new URL(releaseUrl);
        url.search = '?import=1';
        await p.goto(url.href, { waitUntil: 'commit', timeout: 60000 });
        const input = p.locator('input[accept=".dxf,.rul"]').first();
        await input.waitFor({ state: 'attached', timeout: 90000 });
        await input.setInputFiles({
          name: name + '.dxf',
          mimeType: 'application/dxf',
          buffer: Buffer.from(name === 'flat' ? unlabelledSample() : nativeSample(opts)),
        });
        if (name === 'flat') {
          const preview = p.locator('[data-flat-preview]');
          await preview.waitFor();
          await p.screenshot({ path: folder + '/flat-' + width + '.png' });
          for (const label of ['Stitch', 'Cut', 'All']) {
            await press(preview.getByRole('button', { name: label, exact: true }));
            assert.equal(await preview.locator('svg path').count(), label === 'All' ? 2 : 1);
          }
          await press(button('Back to pattern'));
          await preview.waitFor({ state: 'hidden' });
          assert.deepEqual(errors, []);
          console.log(width, name, 'passed');
          continue;
        }
        await button('File actions').waitFor();
        if (width === 390) {
          await press(button('View and size'));
          await press(
            p
              .getByRole('group', { name: 'Workspace view' })
              .getByRole('button', { name: 'Pattern' }),
          );
        }
        const pieces = p.locator('[data-cad-zero-connect-piece] [data-cad-zero-connect-material]');
        await p.waitForFunction(
          () => document.querySelectorAll('[data-cad-zero-connect-piece]').length === 1,
          {},
          { timeout: 90000 },
        );
        await pieces.first().waitFor({ timeout: 40000 });
        const box = await pieces.first().boundingBox();
        const at = [box.x + box.width * 0.55, box.y + box.height * 0.52];
        if (touch) await p.touchscreen.tap(...at);
        else await p.mouse.click(...at);
        const panel = p.locator('[data-native-review]').first();
        if (touch && !(await panel.isVisible())) {
          if (await button('Pattern tools and panels').isVisible())
            await press(button('Pattern tools and panels'));
          if (await button('Design Summary').isVisible()) await press(button('Design Summary'));
        }
        await panel.waitFor();
        await panel.scrollIntoViewIfNeeded();
        await p.screenshot({ path: folder + '/' + name + '-' + width + '.png' });
        if (name === 'marks') {
          await press(button('Keep as internal line'));
          await button('Undo internal line').waitFor();
          await press(button('Next mark'));
          await press(button('Move notch to cut'));
          await button('Undo move').waitFor();
          await press(button('Previous mark'));
          await press(button('Undo internal line'));
          await button('Keep as internal line').waitFor();
        } else {
          await press(button('Confirm 0 mm allowance'));
          await press(button('Undo zero allowance'));
          await button('Confirm 0 mm allowance').waitFor();
        }
        assert.deepEqual(errors, []);
        console.log(width, name, 'passed');
      } catch (e) {
        console.log(width, name, (await p.locator('body').innerText()).slice(0, 900), errors);
        await p.screenshot({ path: folder + '/failure-' + name + '-' + width + '.png' });
        throw e;
      } finally {
        await p.close();
      }
    }
  } finally {
    await b.close();
  }
}

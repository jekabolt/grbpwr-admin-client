import { correctSleeve } from './grading-from-dxf.mjs';
import { inspectPairUI } from './pair-ui.mjs';
import { chromium, webkit } from '@playwright/test';
import { setupRelease, releaseUrl } from '../lekalo-desk-release.mjs';
import { readFileSync as read, appendFileSync as append, mkdirSync } from 'node:fs';
import { basename } from 'node:path';
import { createHash } from 'node:crypto';
// Read only the local corpus. The application and all requests are isolated
// by setupRelease. Never upload fixtures to an API.
const width = Number(process.env.LEKALO_WIDTH);
if (![390, 1180, 1440].includes(width)) throw Error('Choose LEKALO_WIDTH=390, 1180 or 1440');
const touch = width !== 1440;
const folder = process.env.LEKALO_UI_ROOT ?? 'test-results/production-ui';
mkdirSync(folder, { recursive: true });
const out = folder + '/dxf-' + width + '.jsonl';
const report = process.env.LEKALO_REPORT ?? 'test-results/20e/review';
const load = (p) => JSON.parse(read(p));
const cases = load(process.env.LEKALO_MANIFEST ?? 'test-results/20d/in.json').filter((x) =>
  /\.dxf$/i.test(x.name),
);
const before = new Map(
  read(report + '/results.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((s) => {
      let r = JSON.parse(s);
      return [r.id, r];
    }),
);
let failed = 0;
const selection = process.env.LEKALO_UI_CASES?.split(',');
const b = await (touch ? webkit : chromium).launch();
let page,
  errors = [],
  iter = 0;
const btn = (name) => page.getByRole('button', { name, exact: true }).first();
const shapes = '[data-cad-zero-connect-piece]';
async function checkPairLabel(button) {
  await button.waitFor({ state: 'visible' });
  const fits = await button.evaluate(async (el) => {
    await document.fonts.ready;
    const rect = el.getBoundingClientRect();
    const text = document.createRange();
    text.selectNodeContents(el);
    return [...text.getClientRects()].every(
      (r) =>
        r.left >= rect.left &&
        r.right <= rect.right &&
        r.top >= rect.top &&
        r.bottom <= rect.bottom,
    );
  });
  if (!fits) throw Error('Clipped size comparison label: ' + (await button.innerText()));
}
try {
  for (const item of cases) {
    const { id, path, name, rul } = item;
    if (selection && !selection.includes(id)) continue;
    const old = before.get(id);
    if (!old || (old.stage !== 'import' && !old.preflight))
      throw Error('Run the current collection test first.');
    const r = {
      id,
      width,
      expected: old.pieces ?? (old.previewOnly ? 'preview' : 'refusal'),
      rul: !!rul,
    };
    const start = Date.now();
    errors = [];
    try {
      if (!page || iter % 10 === 0 || old.stage === 'import') {
        if (page) await page.close();
        page = await b.newPage({
          viewport: { width, height: width === 390 ? 844 : touch ? 820 : 900 },
          hasTouch: touch,
          isMobile: touch,
        });
        page.on('pageerror', (e) => errors.push(e.message.slice(0, 170)));
        page.setDefaultTimeout(45000);
        await setupRelease(page);
        const url = new URL(releaseUrl);
        url.search = '?import=1';
        await page.goto(url.href, { waitUntil: 'commit', timeout: 90000 });
      }
      const picker = page.locator('input[accept=".dxf,.rul"]').first();
      await picker.waitFor({ state: 'attached', timeout: 90000 });
      const prev = await page.evaluate(() => history.state?.lekaloSourceId);
      const files = [{ name, buffer: read(path), mimeType: 'application/dxf' }];
      if (rul) files.push({ name: basename(rul), buffer: read(rul), mimeType: 'text/plain' });
      if (
        files
          .map((file, i) =>
            createHash('sha256')
              .update(file.buffer)
              .digest('hex')
              .slice(0, i ? 10 : 14),
          )
          .join('-') !== id
      )
        throw Error('Changed input');
      await picker.setInputFiles(files);
      if (old.stage === 'import') {
        if (old.previewOnly) {
          await page.locator('[data-flat-preview] svg path').first().waitFor({ state: 'attached' });
          r.actual = 'preview';
        } else {
          await page
            .getByText(rul ? /grade rule table|cannot be graded exactly/i : /3D mesh/i)
            .first()
            .waitFor({ timeout: 15000 });
          r.actual = 'refusal';
        }
        if ((await page.evaluate(() => history.state?.lekaloSourceId)) !== prev)
          throw Error('Unexpected document switch');
      } else {
        const opened = await page.waitForFunction(
          (id) =>
            document.body.innerText.toLowerCase().includes('add fabric sheets')
              ? 'support'
              : history.state?.lekaloSourceId && history.state.lekaloSourceId !== id
                ? 'ok'
                : null,
          prev,
          { timeout: 45000 },
        );
        if ((await opened.jsonValue()) === 'support') {
          r.supportOnly = true;
          r.ok =
            [
              '6c0135560b3710',
              '9346af8908969d',
              '2233744896f04d',
              '6964d23971e6df',
              'dd7d3874b7549a',
              '8e73a53dfd2a1d',
            ].includes(id) && !errors.length;
          if (!r.ok) failed++;
          r.errors = errors;
          append(out, JSON.stringify(r) + '\n');
          console.log(++iter, 'support', id);
          await page.close();
          page = null;
          continue;
        }
        await btn('File actions').waitFor();
        await page.waitForFunction(
          ([s, n]) => document.querySelectorAll(s).length === n,
          [shapes, old.pieces],
          { timeout: 14000 },
        );
        r.actual = await page.locator(shapes).count();
        await page
          .locator(shapes + ' [data-cad-zero-connect-material]')
          .first()
          .waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForSelector(
          '[data-production-status]:not([data-production-status=pending])',
          { state: 'attached', timeout: 65000 },
        );
        r.status = await page
          .locator('[data-production-status]')
          .first()
          .getAttribute('data-production-status');
        const press = async (el) => (touch ? el.tap() : el.click());
        const review = page.locator('[data-production-review]');
        const command = (n) => press(review.getByRole('button', { name: n, exact: true }));
        await press(btn('Production check'));
        if (process.env.LEKALO_SURVEY === '1') {
          await command('Review all');
          const survey = review.locator('[data-production-survey=ready]');
          await survey.waitFor({ timeout: 85000 });
          r.overview = await review.locator('[data-survey-role]').count();
          if (await review.evaluate((el) => el.scrollWidth > el.clientWidth + 1))
            throw Error('Overflow in production overview');
          if (
            old.issue?.code === 'outline' &&
            ['db86ba2d970a60', '1687fb05d8297d', 'b68d83b5966dc3', 'e01babea7d5ce0'].includes(id)
          ) {
            const selected = review.locator('[data-survey-role=contour][aria-pressed=true]');
            if ((await selected.getAttribute('data-piece-id')) !== old.issue.pieceId)
              throw Error('Wrong initial outline');
            const title = await selected.innerText();
            await command('edit contour');
            const focus = page.locator('[data-desk-location]').first();
            await focus.waitFor();
            r.targetDistance = await focus.evaluate((el) => {
              const a = el.getBoundingClientRect(),
                b = el.ownerSVGElement.getBoundingClientRect();
              return Math.hypot(
                a.x + a.width / 2 - b.x - b.width / 2,
                a.y + a.height / 2 - b.y - b.height / 2,
              );
            });
            if (r.targetDistance > 2) throw Error('Outline not centred on reported crossing');
            await press(btn('Back to pattern'));
            await survey.waitFor({ timeout: 85000 });
            if (
              (await selected.innerText()) !== title ||
              (await selected.getAttribute('data-piece-id')) !== old.issue.pieceId
            )
              throw Error('Review lost the selected issue');
          }
        }
        await command('Review DXF');
        const outcome = review.locator('[data-production-file]');
        await outcome.waitFor();
        r.file = (await outcome.innerText()).slice(0, 200);
        if (r.file.includes('interrupted') || r.status !== old.preflight)
          throw Error('Incorrect readiness ' + r.status + ' / ' + old.preflight + ' ' + r.file);
        if (process.env.LEKALO_GRADE_EDIT && id === '43ddab60b7e95f') {
          r.adjustment = await correctSleeve({ page, review, press, touch, folder, width });
        } else if (old.issue) {
          const { size, pieceId, code } = old.issue;
          if (
            old.issue.pairs?.length ||
            (await review.getByRole('button', { name: 'Compare sizes', exact: true }).isVisible())
          ) {
            const compare = review.getByRole('button', { name: 'Compare sizes', exact: true });
            for (const [k, pair] of (old.issue.pairs ?? []).entries()) {
              if (!k) continue;
              await review.getByLabel('Compare size pair').selectOption(String(k));
              await checkPairLabel(compare);
              await press(compare);
              const studio = page.locator('#lekalo-grade-studio');
              const banner = studio.locator('[data-grade-check]');
              await banner.waitFor({ timeout: 25000 });
              const chosen = await banner.getAttribute('data-grade-check');
              const visible = (await banner.getAttribute('data-grade-compare')).split(' ');
              if (pair.size !== chosen || !visible.includes(pair.peer) || visible.length !== 2)
                throw Error('Incorrect secondary grade jump ' + chosen + ' ' + visible);
              (r.switches ??= []).push([pair.peer, pair.size]);
              await press(studio.getByRole('button', { name: 'Return to DXF check' }));
              await review.locator('[data-production-file=blocked]').waitFor({ timeout: 65000 });
            }
            await checkPairLabel(compare);
            const label = await compare.innerText({ timeout: 22000 });
            await press(compare);
            const grade = page.locator('#lekalo-grade-studio');
            const address = grade.locator('[data-grade-check]');
            await address.waitFor({ timeout: 25000 });
            if ((await grade.getAttribute('data-lens')) === 'true')
              throw Error('Unexpected grading lens');
            const active = await address.getAttribute('data-grade-check');
            const visible = (await address.getAttribute('data-grade-compare')).split(' ');
            const picker = grade.getByLabel('Graded piece', { exact: true }).first();
            const selected = await picker.inputValue();
            if (touch) {
              await picker.waitFor({ state: 'visible' });
              const reachable = await picker.evaluate((select) => {
                const b = select.getBoundingClientRect();
                const x = b.left + b.width / 2;
                const y = b.top + b.height / 2;
                const hits = (dx, dy) => document.elementFromPoint(x + dx, y + dy) === select;
                return (
                  Math.min(b.width, b.height) >= 43.9 &&
                  hits(0, 0) &&
                  hits(0, -20) &&
                  hits(0, 20) &&
                  hits(-20, 0) &&
                  hits(20, 0)
                );
              });
              if (!reachable) throw Error('Graded piece selector is clipped or covered');
            }
            r.grade = {
              active,
              visible,
              selected,
              label,
              summary: await address.innerText(),
              loc: await grade.locator('[data-grade-checked-turn]').count(),
            };
            await page.screenshot({ path: folder + '/grade-' + width + '-' + id + '.png' });
            if (
              old.issue.pairs &&
              (!visible.includes(old.issue.pairs[0].peer) ||
                !!r.grade.loc !== !!old.issue.pairs[0].at)
            )
              throw Error('Incorrect peer or marker');
            if (
              active !== size ||
              selected !== pieceId ||
              visible.length !== 2 ||
              !visible.every((v) => label.toUpperCase().includes(v.toUpperCase()))
            )
              throw Error('Wrong grade target ' + JSON.stringify(r.grade));
            await press(grade.getByRole('button', { name: 'Return to DXF check' }));
            await review.locator('[data-production-file=blocked]').waitFor({ timeout: 30000 });
          }
          if (size === old.size) {
            await command(code === 'notch' ? /^show notch$/i : /^show piece$/i);
          } else {
            const openSize = review
              .getByRole('button', { name: /^open /i })
              .filter({ hasText: size });
            await press(openSize);
            r.link = size;
          }
          await review.locator('[data-production-paper]').waitFor({ timeout: 45000 });
          if (code === 'notch')
            await review.locator('[data-notch-target]').waitFor({ timeout: 8000 });
          const target = await review.evaluate((node) => [
            node.dataset.reviewSize,
            node.dataset.reviewPiece,
          ]);
          if (target[0] !== size || target[1] !== pieceId)
            throw Error('Target mismatch ' + target.join('/'));
          r.focus = true;
          if (code !== 'notch') {
            await page
              .locator('[data-production-status]:not([data-production-status=pending])')
              .first()
              .waitFor({ state: 'attached', timeout: 65000 });
            r.title = await review.locator('[data-review-title]').innerText();
            if (
              !r.title.includes(r.file.split('\n')[0]) ||
              (await review.getAttribute('data-review-issue')) !== code
            )
              throw Error('Different issue ' + r.title + ' ' + code);
            r.footer = await review.locator('footer').innerText();
            const action = review.getByRole('button', { name: 'Compare sizes', exact: true });
            if (await action.isVisible()) await checkPairLabel(action);
          }
          if (process.env.LEKALO_PAIR && (code === 'cut' || code === 'stitch')) {
            r.pair = await inspectPairUI(
              page,
              review,
              press,
              folder + '/pair-' + width + '-' + id + '.png',
              true,
            );
          }
        }
        r.overflow = await review.evaluate((node) => node.scrollWidth - node.clientWidth);
        await command('Back to pattern');
        await review.waitFor({ state: 'hidden' });
        r.mainOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
      }
      r.ok =
        r.expected === r.actual && !errors.length && !(r.overflow > 1) && !(r.mainOverflow > 1);
    } catch (e) {
      r.ok = false;
      r.error = String(e).slice(0, 220);
      if (page && !page.isClosed()) {
        r.message = await page
          .locator('body')
          .innerText({ timeout: 2500 })
          .then((s) => s.slice(0, 350))
          .catch(() => null);
        r.count = await page
          .locator(shapes)
          .count()
          .catch(() => -1);
      }
    }
    r.errors = errors;
    r.ms = Date.now() - start;
    append(out, JSON.stringify(r) + '\n');
    console.log(++iter, r.ok ? 'ok' : 'fail', r.id, r.ms, r.error || '');
    if (!r.ok || old.stage === 'import') {
      if (page && !page.isClosed()) {
        if (!r.ok || iter === 1)
          await page
            .screenshot({ path: folder + '/' + width + '-' + id + '.png', timeout: 4000 })
            .catch(() => {});
        await page.close();
      }
      page = null;
    }
    if (!r.ok) failed++;
  }
} finally {
  await b.close();
}

if (!iter || failed) throw Error(failed + ' failures in ' + iter + ' inputs');

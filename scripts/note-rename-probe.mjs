// Run with the CSS of the local build. Use the actual note routes, deny network traffic.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';
const css = readProbeStyles({ inlineFonts: true });
assert.ok(css);
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import { createRoot } from 'react-dom/client';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { MemoryRouter, Routes, Route } from 'react-router-dom';
      import { NewNotePage } from 'components/managers/files/note/new-note-page';
      import { NotePage } from 'components/managers/files/note/note-page';
      import { TooltipProvider } from 'ui';
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      });
      const root = createRoot(document.getElementById('root'));
      window.start = (fresh) => {
        root.render(
          <TooltipProvider>
            <QueryClientProvider client={qc}>
              <MemoryRouter initialEntries={[fresh ? '/files/new-note' : '/files/7/note']}>
                <Routes>
                  <Route path="/files/new-note" element={<NewNotePage />} />
                  <Route path="/files/:id/note" element={<NotePage />} />
                  <Route path="*" element={<p>returned</p>} />
                </Routes>
              </MemoryRouter>
            </QueryClientProvider>
          </TooltipProvider>,
        );
      };
    `,
  },
  bundle: true,
  write: false,
  outfile: 'note-rename.js',
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': '{}',
    'import.meta.url': 'location.href',
  },
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl' },
  plugins: [
    {
      name: 'note-requests',
      setup(b) {
        b.onResolve({ filter: /(^|\/)api\/api$/ }, () => ({ path: 'note', namespace: 'requests' }));
        b.onLoad({ filter: /.*/, namespace: 'requests' }, () => ({
          contents: `
      window.writes = [];
      const file = {
        id: 7,
        fileName: 'spec.md',
        contentType: 'text/markdown',
        sizeBytes: 12,
        topics: [{ id: 3, name: 'notes' }],
        uploadedBy: 'qa',
        createdAt: '2026-09-01T00:00:00Z',
      };
      const service = new Proxy(
        {},
        {
          get: (_, key) => async (arg) => {
            switch (key) {
              case 'GetLibraryFile':
                if (window.failRead) {
                  window.failed = true;
                  throw Error('offline');
                }
                if (window.otherName) return { file: { ...file, fileName: window.otherName } };
                return {
                  file: window.moreLabels
                    ? { ...file, topics: [...file.topics, { id: 5, name: 'new' }] }
                    : file,
                };
              case 'GetLibraryNoteContent':
                return {
                  content: 'Body',
                  sha256: 'x',
                  lastEditedBy: 'qa',
                  lastEditedAt: '2026-09-01T00:00:00Z',
                };
              case 'GetCurrentAccount':
                return { account: { username: 'qa', isSuper: true, permissions: [] } };
              case 'ListAccountSections':
                return { sections: [] };
              case 'CreateLibraryNote':
              case 'UpdateLibraryFile':
                window.writes.push([key, arg.fileName, arg.topicIds]);
                return { file };
              default:
                return {};
            }
          },
        },
      );
      export const abortableAdminService = () => service,
        adminService = service,
        authService = service,
        frontendService = service;
      export const requestHandler = () => Promise.reject(new Error('network blocked'));
    `,
        }));
      },
    },
  ],
});
// CI installs only Chromium. Exercise Safari's engine as well when installed.
const engines = existsSync(webkit.executablePath()) ? [chromium, webkit] : [chromium];
for (const engine of engines) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({ hasTouch: true, isMobile: true });
    p.setDefaultTimeout(12000);
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message.slice(0, 200));
    });
    await p.route('**/*', (r) =>
      r.request().isNavigationRequest()
        ? r.fulfill({
            contentType: 'text/html',
            body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root" style="padding:10px"></div>',
          })
        : r.abort(),
    );
    const size = (width) => p.setViewportSize({ width, height: 740 });
    const button = (name) => p.getByRole('button', { name, exact: true });
    const title = p.locator('[name=noteRename]');
    const save = button('save');
    const open = async (fresh, width) => {
      await size(width);
      await p.goto('https://workspace.test/');
      await p.addStyleTag({ content: css });
      await p.addScriptTag({ content: outputFiles[0].text });
      await p.evaluate((f) => window.start(f), fresh);
      await button('rename').waitFor();
      await p.evaluate(() => document.fonts.ready);
      await button('rename').tap();
      await expect(title).toBeFocused();
    };
    const mac = await p.evaluate(() =>
      /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent),
    );
    const selectAll = () => p.keyboard.press(mac ? 'Meta+a' : 'Control+a');
    const selected = () => p.evaluate(() => window.getSelection()?.toString().trim());
    for (const fresh of [true, false]) {
      await open(fresh, 320);
      const name = 'Рукав №42 ' + 'Ф'.repeat(70) + '.md';
      await title.fill(name);
      await expect(save).toBeEnabled();
      const native = await title.evaluate(
        (input, mac) =>
          input.dispatchEvent(
            new KeyboardEvent('keydown', {
              code: 'KeyA',
              key: 'a',
              ctrlKey: !mac,
              metaKey: mac,
              bubbles: true,
              cancelable: true,
            }),
          ),
        mac,
      );
      assert.equal(native, true, 'keep native title selection');
      const field = await title.boundingBox();
      console.log(
        engine.name(),
        fresh,
        'field',
        field,
        'can save',
        (await save.count()) > 0 && (await save.isEnabled()),
      );
      if (process.env.SHOTS)
        await p.screenshot({
          path: process.env.SHOTS + '-' + engine.name() + '-' + fresh + '.png',
        });
      assert.ok(field.width > 125);
      const controls = await Promise.all(
        [title, button('save name'), button('cancel rename'), save].map((b) => b.boundingBox()),
      );
      assert.ok(
        controls.every(
          (c) =>
            c.height === controls[0].height &&
            c.height >= 32 &&
            c.y === controls[0].y &&
            c.x >= 0 &&
            c.x + c.width <= 320,
        ),
        JSON.stringify(controls),
      );
      for (const width of [375, 667, 767]) {
        await size(width);
        await expect(title).toHaveValue(name);
        await expect(save).toBeInViewport({ ratio: 1 });
      }
      await size(1032);
      const desktop = p.locator('[name=noteName]');
      await desktop.waitFor();
      await expect(desktop).toHaveValue(name);
      await expect(desktop).toBeInViewport({ ratio: 1 });
      await size(320);
      await button('rename').tap();
      await expect(title).toHaveValue(name);
      await title.fill('canceled');
      await button('cancel rename').tap();
      await button('rename').tap();
      await expect(title).toHaveValue(name);
      await title.fill('escape');
      await title.press('Escape');
      await button('rename').tap();
      await expect(title).toHaveValue(name);
      const final = 'Сохранено.md';
      await title.fill(final);
      if (fresh) await save.tap();
      else await title.press('Control+s');
      await expect
        .poll(() => p.evaluate(() => window.writes))
        .toEqual([[fresh ? 'CreateLibraryNote' : 'UpdateLibraryFile', final, fresh ? [] : [3]]]);
      console.log('rotation cancel escape save', fresh, 'OK');
    }
    await open(false, 390);
    await title.fill('tag check.md');
    await button('save name').tap();
    await p.evaluate(() => {
      window.failRead = true;
    });
    await save.tap();
    await p.waitForFunction(() => window.failed);
    await expect(save).toBeEnabled();
    assert.deepEqual(await p.evaluate(() => window.writes), []);
    await p.evaluate(() => {
      window.failRead = false;
      window.moreLabels = true;
    });
    await save.tap();
    await expect
      .poll(() => p.evaluate(() => window.writes))
      .toEqual([['UpdateLibraryFile', 'tag check.md', [3, 5]]]);
    console.log('no write after failed label refresh, retry with both tags OK');
    await open(false, 375);
    await title.fill('Changed');
    await title.press('Enter');
    await button('note actions').tap();
    await p.getByRole('menuitem', { name: 'edit as text' }).tap();
    await button('back').tap();
    const dialog = p.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'cancel', exact: true }).focus();
    await selectAll();
    assert.ok(await dialog.evaluate((el) => el.contains(window.getSelection()?.anchorNode)));
    await dialog.getByRole('button', { name: 'cancel', exact: true }).tap();
    await button('rename').tap();
    await expect(title).toHaveValue('Changed');
    await title.fill('after cancel');
    await save.tap();
    await expect
      .poll(() => p.evaluate(() => window.writes))
      .toEqual([['UpdateLibraryFile', 'after cancel', [3]]]);
    await open(false, 390);
    await title.fill('discarded');
    await title.press('Enter');
    await size(1032);
    await button('back').tap();
    await dialog.getByRole('button', { name: 'discard' }).tap();
    await expect(p.getByText('returned', { exact: true })).toBeVisible();
    assert.deepEqual(await p.evaluate(() => window.writes), []);
    console.log('text view back guard, cancel, discard and save OK');
    await open(false, 320);
    await title.fill('Mine.md');
    await p.evaluate(() => {
      window.otherName = 'Shared-' + 'Д'.repeat(130) + '.md';
    });
    await save.tap();
    const conflict = p.getByRole('alert').filter({ hasText: 'Choose which name' });
    await expect(conflict).toBeVisible();
    await expect(save).toBeDisabled();
    await title.press('Control+s');
    assert.deepEqual(await p.evaluate(() => window.writes), []);
    assert.ok(await conflict.evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (process.env.SHOTS)
      await p.screenshot({ path: process.env.SHOTS + '-' + engine.name() + '-conflict.png' });
    await button('keep mine').tap();
    await save.tap();
    await expect
      .poll(() => p.evaluate(() => window.writes))
      .toEqual([['UpdateLibraryFile', 'Mine.md', [3]]]);
    await open(false, 390);
    await title.fill('Mine.md');
    await p.evaluate(() => {
      window.otherName = 'Other.md';
    });
    await save.tap();
    await button('use theirs').tap();
    await expect(title).toHaveValue('Other.md');
    await expect(save).toBeDisabled();
    assert.deepEqual(await p.evaluate(() => window.writes), []);
    console.log('conflicting rename, both choices and long names OK');
    const selectOutside = async (expected) => {
      await button('rename').focus();
      await selectAll();
      await expect.poll(selected).toBe(expected);
      await expect(button('rename')).toBeFocused();
      await p.keyboard.press('x');
      await expect(button('rename')).toBeFocused();
    };
    await open(false, 390);
    await title.press('Escape');
    await selectOutside('Body');
    const block = p.locator('div[aria-label^="edit "]').first();
    await block.tap();
    await expect
      .poll(() =>
        block.evaluate(
          (el) => getComputedStyle(el).webkitUserSelect || getComputedStyle(el).userSelect,
        ),
      )
      .toBe('none');
    console.log('blocks keyboard selection and reset on tap OK');
    await open(false, 390);
    await title.press('Escape');
    await button('rename').focus();
    await p.keyboard.press('Escape');
    await button('back').focus();
    await selectAll();
    await expect.poll(selected).toBe('Body');
    console.log('reading view selects only the document OK');
    for (const fresh of [false, true]) {
      await open(fresh, 390);
      await title.press('Escape');
      if (!fresh) {
        await button('note actions').tap();
        await p.getByRole('menuitem', { name: 'edit as text' }).tap();
      }
      const body = p.locator('[contenteditable=true][role=textbox]').first();
      await body.fill('My note');
      await selectOutside('My note');
      await expect(body).toHaveText('My note');
      console.log('selection from header stays out of editor', fresh, 'OK');
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

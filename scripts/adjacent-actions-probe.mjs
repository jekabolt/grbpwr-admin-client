// Exercise neighboring edit, move and delete controls using the built app CSS.
// Let esbuild expose private rows only inside this test bundle.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';
const css = readProbeStyles({ inlineFonts: true });
assert.ok(css);
const { outputFiles } = await build({
  logOverride: { 'empty-import-meta': 'silent' },
  plugins: [
    {
      name: 'row-test',
      setup(b) {
        b.onLoad(
          {
            filter:
              /\/(manual-entry-modal|monthly-tab|assembly-fullscreen|construction-draft|details-editor|snackbar|dictionary-provider|attachment-tiles)\.tsx$/,
          },
          ({ path }) => {
            const symbol = {
              'manual-entry-modal': 'LineRow',
              'monthly-tab': 'LineRow',
              'assembly-fullscreen': 'SketchSticker',
              'construction-draft': 'RestoreRow',
              'details-editor': 'AspectRow',
              snackbar: 'ToastRow',
              'dictionary-provider': 'DictionaryContext',
              'attachment-tiles': 'REMOVE',
            }[path.split('/').pop().slice(0, -4)];
            const source = readFileSync(path, 'utf8');
            if (!new RegExp('(?:const|function) ' + symbol + '\\b').test(source)) return;
            return { contents: source + '\nexport { ' + symbol + ' };', loader: 'tsx' };
          },
        );
      },
    },
  ],
  stdin: {
    resolveDir: resolve('src'),
    loader: 'tsx',
    contents: `
import { DictionaryContext } from 'lib/providers/dictionary-provider';
import { createRoot } from 'react-dom/client';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { FormProvider, useForm } from 'react-hook-form';
import { TooltipProvider } from 'ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
const root = createRoot(document.getElementById('root'));
import { LineRow as Journal } from 'components/managers/accounting/journal/components/manual-entry-modal';
import { HeroProductPicker } from 'components/managers/hero/components/hero-product-picker';
import { ModelMedia } from 'components/managers/model/components/model-media';
import { LineRow as Expense } from 'components/managers/opex/components/monthly-tab';
import { LayCard } from 'components/managers/production-runs/components/lay-card';
import { LaySectionRows } from 'components/managers/production-runs/components/lay-section-rows';
import { UploadTile } from 'components/managers/tasks/task-detail/upload-tile';
import { SketchSticker } from 'components/managers/tech-card/components/assembly-fullscreen';
import { RestoreRow } from 'components/managers/tech-card/components/design/head/construction-draft';
import { SuggestedCallouts } from 'components/managers/tech-card/components/design/suggested-callouts';
import { AspectRow } from 'components/managers/tech-card/components/details-editor';
import { LabelPrintsEditor } from 'components/managers/tech-card/components/label-prints-editor';
import { OutputVariantsPanel } from 'components/managers/tech-card/components/output-variants-field';
import { SewnLabelModal, bornLabelFacts } from 'components/managers/tech-card/components/sewn-label-row';

import { ToastRow } from 'components/shell/snackbar';
import { REMOVE } from 'components/managers/tasks/task-detail/attachment-tiles';
import { accountsKeys } from 'components/managers/accounts/utils/hooks';
import { adminService } from 'api/api';
client.setQueryData(accountsKeys.current(), { account: { username: 'qa', isSuper: true } });
document.addEventListener(
  'click',
  (e) => {
    window.hit = e.target.closest('button,[role="button"]');
  },
  true,
);
const mark = (v) => () => window.events.push(v);
const edit = mark('edit'),
  remove = mark('remove'),
  noop = () => {};
adminService.UpsertTechCardOutputVariant = async () => {
  edit();
  return {};
};
adminService.DeleteTechCardOutputVariant = async () => {
  remove();
  return {};
};
const photo = { id: 1, media: { compressed: { mediaUrl: 'https://rows.test/pic.jpg' } } };
function Demo({ i, locked, epoch }) {
  const ref = useRef(null);
  const form = useForm({
    defaultValues: {
      mediaIds: [1],
      lines: [{ amountMode: 'base', side: 'debit' }],
      bomItems: [
        { lineKey: 'brand-stock', section: 'TECH_CARD_BOM_SECTION_LABEL', materialId: 5 },
        { lineKey: 'neighbor', section: 'TECH_CARD_BOM_SECTION_LABEL', materialId: 7 },
      ],
      garmentLabels: [
        {
          ...bornLabelFacts('lbl_brand'),
          key: 'brand',
          bomLineKey: i === 13 ? 'brand-stock' : '',
          source: i === 13 ? 'stock' : 'make',
          files: i === 13 ? [] : [{ libraryFileId: 8, publicUrl: 'example' }],
        },
      ],
    },
  });
  window.readForm = () => form.getValues();
  const canEdit = !locked;
  const panels = [
    <Journal index={0} count={3} accountOptions={[]} onRemove={remove} onDuplicate={edit} />,
    <HeroProductPicker
      uid="a"
      formPath="products"
      api={{
        products: { a: [{ id: 1 }, { id: 2 }] },
        reorderProducts: edit,
        saveSelection: remove,
        closeSelection: noop,
      }}
    />,
    <div style={{ width: 160 }}>
      <ModelMedia model={{ media: [photo] }} canEdit />
    </div>,
    <Expense
      line={{ id: 1, name: 'line', currency: 'EUR', amount: { value: '12' } }}
      base="EUR"
      canRead
      canWrite
      onEdit={edit}
      onDelete={remove}
    />,
    <LayCard
      lay={{ id: 1, name: 'cloth' }}
      index={0}
      colorwayLabel={() => 'blue'}
      sizeLabel={() => 'M'}
      canEdit
      onEdit={edit}
      onDelete={remove}
    />,
    <LaySectionRows
      sections={[1, 2].map((n) => ({ markerId: n, sectionKey: '' + n, plies: '2' }))}
      runMarkers={[{ id: 1, name: 'front'.repeat(60), usedLengthCm: { value: '93.4' } }]}
      copySources={[]}
      onChange={(next) => (next.length === 2 ? edit() : remove())}
    />,
    <div style={{ width: 140, height: 204 }}>
      <UploadTile
        item={{ file: new File(['a'], 'pic.pdf'), failed: 'upload failed' }}
        onRetry={edit}
        onCancel={remove}
        closeClassName={REMOVE}
      />
    </div>,
    <div ref={ref} style={{ height: 320, position: 'relative' }}>
      <SketchSticker stageRef={ref} pos={{ x: 0, y: 0 }} onPos={noop} onFold={edit} onClose={remove}>
        preview
      </SketchSticker>
    </div>,
    <RestoreRow
      offer={{
        fill: { id: 'qa', label: 'sleeve', target: { kind: 'fit' } },
        words: 'original',
        from: 1,
      }}
      onRestore={edit}
      onDismiss={remove}
    />,
    <SuggestedCallouts
      rows={[
        { id: 'one', description: 'note', mediaId: 1, missing: ['size', 'placement', 'colour', 'code'] },
      ]}
      flats={[{ name: 'front', mediaId: 1 }]}
      open
      onHover={noop}
      onAccept={edit}
      onDismiss={remove}
      onReveal={mark('reveal')}
    />,
    <AspectRow
      aspectKey="front"
      text="sample"
      ids={[1, 2]}
      inputIds={new Set()}
      urlOf={() => photo.media.compressed.mediaUrl}
      mediaOf={() => photo}
      onOpenViewer={edit}
      onRemoveImage={remove}
      onText={noop}
    />,
    <LabelPrintsEditor
      prints={Array.from({ length: i === 16 ? 3 : 1 }, (_, n) => ({
        name: 'embroidery' + n,
        widthMm: '20',
        heightMm: '10',
        method: 'screen',
        colour: 'red',
      }))}
      selectedIndex={i === 16 ? 2 : -1}
      disabled={locked}
      onSelect={(n) => {
        edit();
        window.chosen = n;
      }}
      onChange={(rows) => {
        remove();
        window.remaining = rows.map((r) => r.name);
      }}
    />,
    <OutputVariantsPanel
      techCardId={1}
      variants={[{ id: 3, colorCode: 'RED', colorName: 'red', active: true }]}
      canEdit
    />,
    ...[13, 14].map((j) => (
      <SewnLabelModal
        open
        labelKey="brand"
        title="brand"
        canEdit={canEdit}
        onOpenChange={noop}
        material={j === 13 ? { id: 5, name: 'sample' } : undefined}
        onPickMaterial={edit}
      />
    )),
    <ToastRow
      toast={{
        sev: 'warn',
        subject: 'upload failed',
        detail: 'please try again',
        action: { label: 'retry', onClick: edit },
      }}
      held
      first
      more={0}
      reading={() => false}
      hold={noop}
    />,
  ];
  return (
    <FormProvider {...form}>
      <div data-panel={epoch}>{panels[i === 16 ? 11 : i]}</div>
    </FormProvider>
  );
}
let key = 0;
window.renderRow = (i, locked = false) => {
  window.events = [];
  window.hit = null;
  const epoch = ++key;
  window.chosen = null;
  window.remaining = null;
  root.render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <DictionaryContext.Provider value={{ dictionary: { modelPhotoTechCardId: 7 } }}>
          <TooltipProvider>
            <Demo key={epoch} epoch={epoch} i={i} locked={locked} />
          </TooltipProvider>
        </DictionaryContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return epoch;
};
`,
  },
  bundle: true,
  write: false,
  outfile: 'rows.js',
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': '{}',
    'import.meta.url': 'location.href',
  },
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl' },
});
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    for (const hasTouch of [true, false]) {
      const page = await browser.newPage({
        hasTouch,
        isMobile: hasTouch,
        viewport: { width: 1032, height: 820 },
      });
      const errors = [];
      page.on('pageerror', (err) => {
        errors.push(err.message);
        console.error(err.message.slice(0, 120));
      });
      await page.route('**/*', (r) =>
        r.request().isNavigationRequest()
          ? r.fulfill({
              contentType: 'text/html',
              body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root" style="max-width:420px;margin:16px"></div>',
            })
          : r.abort(),
      );
      await page.goto('https://rows.test/');
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: outputFiles.find((o) => o.path.endsWith('.js')).text });
      page.setDefaultTimeout(5000);

      const pairs = [
        ['duplicate', 'remove journal line'],
        ['move product later', 'remove product'],
        ['white bg', 'remove photo'],
        ['edit', 'delete line'],
        ['edit', 'delete lay cloth'],
        ['move section 1 down', 'delete section 1'],
        ['retry', 'cancel pic.pdf'],
        ['collapse the sketch to its head', 'hide the sketch'],
        ['[data-c19-restore]', '[data-c19-restore-dismiss]'],
        ['accept', 'dismiss'],
        ['view the image', 'remove image'],
        ['button[aria-pressed]', 'remove print'],
        ['retire', 'delete colour RED'],
        ['change', 'unpick stock'],
        ['change', 'remove file'],
        ['retry', 'dismiss'],
      ];
      const find = (name) =>
        (name.includes('[')
          ? page.locator(name)
          : page.getByRole('button', { name, exact: true })
        ).first();
      const render = async (i, locked = false) => {
        const epoch = await page.evaluate(([i, l]) => window.renderRow(i, l), [i, locked]);
        await page.locator('[data-panel="' + epoch + '"]').waitFor({ state: 'attached' });
      };
      const click = (loc) => (hasTouch ? loc.tap() : loc.click());
      for (const [i, [action, destructive]] of pairs.entries()) {
        await render(i);
        const a = find(action),
          d = find(destructive);
        await expect(d).toBeVisible();
        await expect(a).toBeEnabled();
        const metrics = [];
        for (const width of [320, 375, 820, 1032, 1376]) {
          await page.setViewportSize({ width, height: 900 });
          await a.evaluate((el) =>
            el.scrollIntoView({ block: 'center', inline: 'end', behavior: 'instant' }),
          );
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
          );
          if (engine === webkit && hasTouch && width === 320 && process.env.EMIT) {
            await page.waitForTimeout(170);
            await page.screenshot({
              path: process.env.EMIT + '-' + i + '.png',
              clip: { x: 0, y: 0, width: 320, height: 560 },
            });
          }
          const m = await a.evaluate(
            (el, close) => {
              const b = el.getBoundingClientRect(),
                c = close.getBoundingClientRect();
              const hits = (x, y) => close.contains(document.elementFromPoint(x, y));
              let stolen = 0;
              for (let x = b.right - 1; x > b.left; x--)
                if (hits(x, b.top + b.height / 2)) stolen++;
              return {
                stolen,
                box: [b.width, b.height, c.width, c.height].map(Math.round),
                nested: el.contains(close),
                closeOK: hits(c.left + c.width / 2, c.top + c.height / 2),
                overflow: document.documentElement.scrollWidth - innerWidth,
                dy: Math.round(b.top + b.height / 2 - c.top - c.height / 2),
              };
            },
            await d.elementHandle(),
          );
          const goal = hasTouch && width >= 768 ? 44 : 32;
          assert.equal(m.stolen, 0, action + ' overlapped at ' + width);
          assert.equal(m.nested, false);
          assert.ok(m.closeOK, action + ' close unreachable at ' + width);
          assert.ok(m.overflow <= 1, action + ' scrolls the page at ' + width);
          assert.ok(
            m.box.every((side) => side >= goal),
            action + ' undersized ' + m.box,
          );
          if (![1, 2, 6, 10].includes(i))
            assert.ok(Math.abs(m.dy) <= 1, action + ' vertical misalignment ' + m.dy);
          if (i === 5) {
            const placeholder = page.getByText('select marker', { exact: true }).first();
            assert.ok(await placeholder.evaluate((el) => el.scrollWidth <= el.clientWidth));
            assert.equal(
              await page
                .locator('table')
                .first()
                .evaluate((t) => t.parentElement.scrollWidth - t.parentElement.clientWidth),
              0,
            );
          }
          metrics.push(m);
        }
        console.log(
          engine.name(),
          hasTouch,
          i,
          action,
          JSON.stringify(metrics.map((m) => m.stolen)),
          metrics[0].box,
          metrics[3].box,
          metrics.some((m) => m.nested),
          metrics.map((m) => (m.closeOK ? 1 : 0)).join(''),
          metrics.map((m) => m.overflow).join('/'),
          metrics.map((m) => m.dy).join('/'),
        );
        const candidate = await a.elementHandle();
        const b = await a.boundingBox();
        const x = b.x + b.width - 2,
          y = b.y + b.height / 2;
        if (hasTouch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await expect.poll(() => page.evaluate(() => Boolean(window.hit))).toBe(true);
        assert.ok(
          await candidate.evaluate((el) => window.hit === el),
          action + ' edge clicked wrong button',
        );
        if (![2, 14].includes(i))
          await expect.poll(() => page.evaluate(() => window.events)).toEqual(['edit']);
        if (i === 13 || i === 14) {
          const {
            garmentLabels: [label],
            bomItems,
          } = await page.evaluate(() => window.readForm());
          assert.equal(bomItems.length, 2);
          if (i === 13) assert.equal(label.bomLineKey, 'brand-stock');
          if (i === 14) assert.equal(label.files[0].libraryFileId, 8);
        }
        await render(i);
        await expect(d).toBeVisible();
        const target = await d.elementHandle();
        await click(d);
        await expect.poll(() => page.evaluate(() => Boolean(window.hit))).toBe(true);
        assert.ok(
          await target.evaluate((el) => window.hit === el),
          destructive + ' direct tap missed',
        );
        if ([0, 1, 3, 4, 5, 6, 7, 8, 9, 10].includes(i))
          assert.deepEqual(await page.evaluate(() => window.events), ['remove'], destructive);
        if (i === 13 || i === 14) {
          const {
            garmentLabels: [label],
            bomItems,
          } = await page.evaluate(() => window.readForm());
          assert.equal(label.key, 'brand');
          assert.equal(label.files.length, 0);
          assert.equal(label.bomLineKey, '');
          assert.deepEqual(
            bomItems.map((item) => item.lineKey),
            i === 13 ? ['neighbor'] : ['brand-stock', 'neighbor'],
          );
          await render(i, true);
          await expect(d).toHaveCount(0);
          await expect(a).toHaveCount(0);
        }
        if (i === 12) {
          await expect(d).toHaveCount(0);
          await click(find('undo'));
          await expect(d).toBeVisible();
          assert.deepEqual(await page.evaluate(() => window.events), []);
        }
      }

      await render(11, true);
      await expect(find('remove print')).toHaveCount(0);
      await expect(find('+ print')).toHaveCount(0);
      await render(16);
      const firstPrint = find('button[aria-pressed]');
      await firstPrint.focus();
      // WebKit's default Tab advances between text fields. Option+Tab includes buttons.
      await page.keyboard.press(engine === webkit ? 'Alt+Tab' : 'Tab');
      await expect(find('remove print')).toBeFocused();
      await page.keyboard.press('Enter');
      assert.deepEqual(await page.evaluate(() => [window.remaining, window.chosen]), [
        ['embroidery1', 'embroidery2'],
        1,
      ]);
      console.log(
        engine.name(),
        hasTouch,
        '16 pairs, 5 widths, edge + direct tap, read-only and keyboard OK',
      );
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

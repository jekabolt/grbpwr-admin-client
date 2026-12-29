// Run after yarn build: node scripts/whiteboard-layout-probe.mjs
// Exercise the editor and its local storage adapter with a fresh board in each browser context.
import assert from 'node:assert/strict';
import { chromium, webkit, expect } from '@playwright/test';
import { prepareBoard } from './whiteboard-fixture.mjs';
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    for (const hasTouch of [true, false]) {
      const page = await browser.newPage({
        viewport: { width: 1032, height: 770 },
        hasTouch,
        isMobile: hasTouch,
      });
      const errors = [];
      page.on('pageerror', (e) => {
        errors.push(e.message);
        console.error(e.message.slice(0, 200));
      });
      const openBoard = await prepareBoard(page);
      const boardId = await openBoard();
      const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
      await tools.waitFor({ timeout: 5000 });
      await page.keyboard.press('Tab');
      for (const selector of ['.dock-sticky', '.dock-marker', '[aria-pressed="true"]']) {
        const tool = page.locator('.whiteboard-dock > button' + selector).first();
        await tool.focus();
        await expect(tool).toBeFocused();
        await expect(tool).toHaveCSS('outline-style', 'none');
        await expect(tool).toHaveCSS('box-shadow', /inset/);
      }
      console.log(engine.name(), hasTouch, 'keyboard focus on sticky, marker and current tool OK');
      const plus = page.getByRole('button', { name: 'Zoom in', exact: true });
      for (let i = 0; i < 12 && (await plus.isEnabled()); i++)
        await (hasTouch ? plus.tap() : plus.click());
      await expect(plus).toBeDisabled();
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      for (const width of [
        320, 344, 359, 360, 374, 379, 380, 390, 430, 479, 480, 500, 568, 639, 640, 667, 740, 767,
        768, 820, 1032, 1180, 1279, 1280, 1290, 1320, 1336, 1343, 1344, 1366, 1376, 1440,
      ]) {
        await page.setViewportSize({ width, height: width >= 568 && width < 768 ? 320 : 740 });
        await page.evaluate(
          () =>
            new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
        );
        const info = await page.evaluate(() => {
          const title = document.querySelector('[name="whiteboard-title"]');
          const rect = (e) => e.getBoundingClientRect();
          const items = [
            ...new Set(
              document.querySelectorAll(
                '[aria-label="Board"] button,[aria-label="Zoom"] button,.whiteboard-dock > button,[name="whiteboard-title"]',
              ),
            ),
          ];
          const marks = [];
          for (const node of items) {
            const { x, y, width: w, height: h, right, bottom } = rect(node);
            const name = node.ariaLabel || node.title || node.textContent || node.name;
            if (!w) continue;
            if (
              x < 0 ||
              y < 0 ||
              right > innerWidth + 0.01 ||
              bottom > innerHeight + 0.01 ||
              h < 32 ||
              w < 32
            )
              marks.push([name, x, y, w, h]);
            if (node.disabled) continue;
            for (const f of [0.15, 0.5, 0.85]) {
              const target = document.elementFromPoint(x + w * f, y + h / 2);
              if (!node.contains(target)) {
                marks.push([name, 'blocked', target?.closest('button')?.ariaLabel]);
                break;
              }
            }
          }
          const dock = rect(document.querySelector('.whiteboard-dock'));
          const zoom = rect(document.querySelector('[aria-label="Zoom"]'));
          return {
            title: rect(title).width,
            dock: dock.width,
            zoom: zoom.width,
            gap: zoom.bottom > dock.top ? zoom.x - dock.right : null,
            marks,
          };
        });
        assert.deepEqual(
          info.marks,
          [],
          engine.name() + ' @ ' + width + ': ' + JSON.stringify(info.marks),
        );
        assert.ok(
          info.title >= 72 && (info.gap === null || info.gap >= 8),
          JSON.stringify({ width, ...info }),
        );
        if ([320, 1280, 1344].includes(width))
          console.log(engine.name(), hasTouch, width, JSON.stringify(info));
      }
      await page.setViewportSize({ width: 375, height: 740 });
      const more = tools.getByRole('button', { name: 'More', exact: true });
      const btn = page.getByRole('button', { name: 'Main menu', exact: true });
      const actions = tools.getByRole('button', { name: 'Actions', exact: true });
      for (const [trigger, selector, kind] of [
        [more, '[aria-label="More"][role=dialog] button', 'more'],
        [btn, '[role=menuitem]', 'menu'],
        [actions, '[role=option]', 'actions'],
      ]) {
        await (hasTouch ? trigger.tap() : trigger.click());
        await page.locator(selector).first().waitFor({ timeout: 2600 });
        const commands = await page
          .locator(selector)
          .evaluateAll((els) => els.map((el) => el.innerText.split('\n')[0]));
        assert.ok(
          commands.length >= 3 && commands.every((name) => name === name.toUpperCase()),
          JSON.stringify(commands),
        );

        const dim = await page
          .locator(selector)
          .last()
          .evaluate((e) => {
            const panel = e.closest('[role=dialog],[role=menu]');
            return [
              Math.round(panel.getBoundingClientRect().bottom - e.getBoundingClientRect().bottom),
              panel.clientWidth,
              panel.scrollWidth,
            ];
          });
        assert.ok(
          dim[1] === dim[2] && dim[0] >= 0 && dim[0] <= 12,
          kind + ': ' + JSON.stringify(dim),
        );
        await page.keyboard.press('Escape');
        await page.locator(selector).first().waitFor({ state: 'hidden', timeout: 2600 });
      }
      await page.setViewportSize({ width: 667, height: 320 });
      const search = page.getByRole('textbox', { name: 'Search actions' });
      const list = page.getByRole('listbox', { name: 'Actions' });
      await (hasTouch ? actions.tap() : actions.click());
      await search.waitFor({ timeout: 2600 });
      const selected = () =>
        list.evaluate((l) => {
          const el = l.querySelector('[aria-selected=true]');
          if (!el) return false;
          const b = el.getBoundingClientRect(),
            r = l.getBoundingClientRect();
          return b.top >= r.top - 1 && b.bottom <= r.bottom + 1;
        });
      const disabled = await list.getByRole('option', { name: /undo/i }).isDisabled();
      await search.fill('a');
      const gridY = () => page.locator('[data-board-surface] pattern').first().getAttribute('y');
      const startY = await gridY();
      const scroll = () => list.evaluate((node) => node.scrollTop);
      const box = await list.boundingBox();
      if (!hasTouch) {
        await list.hover();
        await page.mouse.wheel(0, 89);
      } else if (engine === chromium) {
        const cd = await page.context().newCDPSession(page);
        const x = box.x + box.width / 2;
        const y = box.y + box.height - 8;
        const touch = (type, dy = 0) =>
          cd.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y: y - dy }],
          });
        await touch('touchStart');
        for (let i = 1; i <= 8; i++) await touch('touchMove', i * 10);
        await touch('touchEnd');
        await cd.detach();
      }
      if (!hasTouch || engine === chromium) {
        await expect.poll(scroll).toBeGreaterThan(0);
        assert.equal(await gridY(), startY);
        console.log(engine.name(), hasTouch, 'actions scroll', await scroll(), 'grid unchanged');
        await search.fill('');
        await search.fill('a');
        await expect.poll(scroll).toBe(0);
      }
      const tenth = await list.locator('[role=option]:enabled').nth(10).getAttribute('id');
      for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowDown');
      await expect.poll(selected).toBe(true);
      assert.ok(disabled);
      const visible = await selected();
      await expect(search).toHaveAttribute('aria-activedescendant', tenth);
      await expect(list.locator('[aria-selected=true]')).toHaveAttribute('id', tenth);
      console.log(engine.name(), hasTouch, '10th move visible', visible, 'undo disabled', disabled);
      await expect(search).toBeFocused();
      await page.getByLabel('Clear search').click();
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('');
      await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Escape');
      if (!hasTouch) {
        await page.mouse.move(110, 157);
        await page.mouse.wheel(0, 89);
        await expect.poll(gridY).not.toBe(startY);
      }
      if (hasTouch) {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.getByTitle('Zoom to 100% (Shift+0)').tap();
        const undo = page.getByRole('button', { name: 'Undo', exact: true });
        const redo = page.getByRole('button', { name: 'Redo', exact: true });
        const note = page.locator('[data-object][aria-label=sticky]');
        await tools.getByRole('button', { name: 'Sticky note', exact: true }).tap();
        await page.touchscreen.tap(302, 205);
        const editor = page.getByRole('textbox', { name: 'Object text' });
        await editor.fill('Note retained');
        await editor.press('Escape');
        await expect(undo).toBeEnabled();
        await expect(note).toContainText('Note retained');
        const b = await more.boundingBox();
        await page.touchscreen.tap(b.x + b.width - 7, b.y + b.height / 2);
        const menu = page.getByRole('dialog', { name: 'More', exact: true });
        await expect(menu).toBeVisible();
        console.log(
          engine.name(),
          'MORE',
          await menu.count(),
          'note',
          await note.count(),
          'can redo',
          await redo.isEnabled(),
        );
        await expect(redo).toBeDisabled();
        await expect(note).toContainText('Note retained');
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await undo.tap();
        await expect(redo).toBeEnabled();
        await redo.tap();
        await expect(note).toContainText('Note retained');
        const ratio = async () => {
          const r = await note.boundingBox();
          return Math.round((100 * r.width) / r.height);
        };
        const grab = async (side, dx, dy) => {
          const grip = page.locator('[data-resize="' + side + '"]');
          await expect(grip).toBeVisible();
          const b = await grip.boundingBox();
          const x = b.x + b.width / 2,
            y = b.y + b.height / 2;
          if (!cd) {
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + dx, y + dy, { steps: 10 });
            await page.mouse.up();
            return;
          }
          await finger('touchStart', x, y);
          for (let i = 1; i <= 8; i++)
            await finger('touchMove', x + (i * dx) / 8, y + (i * dy) / 8);
          await finger('touchEnd');
        };
        const cd = engine === chromium ? await page.context().newCDPSession(page) : null;
        const finger = (type, x, y) =>
          cd.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
          });
        await note.tap();
        await expect.poll(ratio).toBe(100);
        const start = await note.boundingBox();
        const grabX = Math.round(start.x + start.width / 2);
        const grabY = Math.round(start.y + start.height / 2);
        const moved = { ...start, x: start.x + 420, y: start.y + 110 };
        // A single large move, then loss of capture before pointerup. WebKit sends
        // (0,0) on lostpointercapture. Cancel and pinch below must still roll back.
        const surface = page.locator('[data-board-surface]');
        await page.mouse.move(grabX, grabY);
        await page.mouse.down();
        await surface.evaluate((svg) => {
          svg.addEventListener(
            'pointermove',
            (event) => {
              if (svg.hasPointerCapture(event.pointerId)) {
                svg.releasePointerCapture(event.pointerId);
                svg.dataset.captureReleased = 'true';
              }
            },
            { once: true },
          );
        });
        await page.mouse.move(grabX + 420, grabY + 110);
        await page.mouse.up();
        await expect(surface).toHaveAttribute('data-capture-released', 'true');
        await expect.poll(() => note.boundingBox()).toEqual(moved);
        await undo.tap();
        await expect.poll(() => note.boundingBox()).toEqual(start);
        await redo.tap();
        await expect.poll(() => note.boundingBox()).toEqual(moved);
        await undo.tap();
        await expect.poll(() => note.boundingBox()).toEqual(start);
        console.log(engine.name(), 'fast move with lost capture, undo redo undo OK');
        if (cd) {
          await finger('touchStart', grabX, grabY);
          await expect(page.locator('[data-touch-delete=held]')).toBeVisible();
          await finger('touchMove', grabX + 420, grabY + 110);
          await finger('touchEnd');
          await expect.poll(() => note.boundingBox()).toEqual(moved);
          await undo.tap();
          await expect.poll(() => note.boundingBox()).toEqual(start);
          console.log('touch drag after hold, one undo OK');
          const square = await note.boundingBox();
          const edge = await page.locator('[data-resize="e"]').boundingBox();
          const x = edge.x + edge.width / 2;
          const y = edge.y + edge.height / 2;
          for (const secondFinger of [false, true]) {
            await finger('touchStart', x, y);
            await finger('touchMove', x + 104, y);
            await expect.poll(ratio).toBe(150);
            if (secondFinger) {
              await cd.send('Input.dispatchTouchEvent', {
                type: 'touchStart',
                touchPoints: [
                  { x: x + 104, y },
                  { x: x + 240, y },
                ],
              });
              await finger('touchEnd');
            } else {
              await cd.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
            }
            await expect.poll(() => note.boundingBox()).toEqual(square);
            await expect(page.locator('[data-resize="e"]')).toBeVisible();
          }
          // Placement and typing are separate history entries.
          await undo.tap();
          await expect(note).toHaveCount(1);
          await expect(note).not.toContainText('Note retained');
          await undo.tap();
          await expect(note).toHaveCount(0);
          await redo.tap();
          await expect(note).toHaveCount(1);
          await redo.tap();
          await expect(note).toContainText('Note retained');
          await note.tap();
          console.log('sticky resize interrupted by touchCancel and second finger, history intact');
        }
        await grab('e', 100, 0);
        await expect.poll(ratio).toBe(150);
        const wide = await note.boundingBox();
        await grab('se', -65, -36);
        await expect
          .poll(async () => (await note.boundingBox()).width)
          .toBeLessThan(wide.width - 10);
        await expect.poll(ratio).toBe(150);
        console.log(
          engine.name(),
          cd ? 'touch' : 'mouse',
          'sticky',
          wide.width,
          '→',
          (await note.boundingBox()).width,
          'ratio 3:2',
        );
        const resized = await note.boundingBox();
        const rightEdge = async () => {
          const box = await note.boundingBox();
          return box.x + box.width;
        };
        const pinned = await rightEdge();
        await grab('w', 85, 0);
        await expect.poll(ratio).toBe(100);
        expect(Math.abs((await rightEdge()) - pinned)).toBeLessThan(1);
        await undo.tap();
        await expect.poll(ratio).toBe(150);
        expect(await note.boundingBox()).toEqual(resized);
        await redo.tap();
        await expect.poll(ratio).toBe(100);
        expect(Math.abs((await rightEdge()) - pinned)).toBeLessThan(1);
        await undo.tap();
        await expect.poll(ratio).toBe(150);
        expect(await note.boundingBox()).toEqual(resized);
        console.log(engine.name(), 'left edge, fixed right edge, undo and redo OK');
        if (!(await page.locator('[data-resize="e"]').isVisible())) await note.tap();
        if (cd) {
          const n = await note.boundingBox();
          const remove = page.getByRole('button', { name: 'Delete selection', exact: true });
          await expect(remove).toHaveAttribute('data-touch-delete', 'ready');
          const beforeHold = await remove.boundingBox();
          await finger('touchStart', n.x + n.width / 2, n.y + n.height / 2);
          await expect(remove).toHaveAttribute('data-touch-delete', 'held');
          expect(await remove.boundingBox()).toEqual(beforeHold);
          await finger('touchEnd');
          await expect(note).toBeVisible();
          await remove.tap();
          await expect(note).toHaveCount(0);
          await undo.tap();
          await expect(note).toContainText('Note retained');
          await expect.poll(ratio).toBe(150);
          console.log('long press, release, delete and undo passed');
          // A connector fixed to two notes must still be deletable without a keyboard.
          await tools.getByRole('button', { name: 'Sticky note', exact: true }).tap();
          await page.touchscreen.tap(882, 205);
          await editor.press('Escape');
          await expect(note).toHaveCount(2);
          await tools.getByRole('button', { name: 'Shapes and connectors' }).tap();
          await page.getByRole('button', { name: 'Connector', exact: true }).tap();
          await finger('touchStart', 410, 280);
          await finger('touchMove', 720, 280);
          await finger('touchMove', 982, 280);
          await finger('touchEnd');
          await tools.getByRole('button', { name: 'Select', exact: true }).tap();
          const line = page.locator('[data-object][aria-label=line]');
          await expect(line).toHaveCount(1);
          const box = await line.boundingBox();
          const x = box.x + box.width / 2;
          const y = box.y + box.height / 2;
          await page.touchscreen.tap(x, y);
          await finger('touchStart', x, y);
          await finger('touchMove', x, y + 26);
          await page.waitForTimeout(600);
          await finger('touchEnd');
          await expect(remove).toHaveAttribute('data-touch-delete', 'ready');
          const lineTrash = await remove.boundingBox();
          expect(await line.boundingBox()).toEqual(box);
          await finger('touchStart', x, y);
          await expect(remove).toHaveAttribute('data-touch-delete', 'held');
          expect(await remove.boundingBox()).toEqual(lineTrash);
          await finger('touchEnd');
          await expect(page.getByRole('button', { name: 'Rotate selection' })).toHaveCount(0);
          await remove.tap();
          await expect(line).toHaveCount(0);
          await expect(note).toHaveCount(2);
          await undo.tap();
          await expect(line).toHaveCount(1);
          expect(await line.boundingBox()).toEqual(box);
          // Dragging the anchored body must not add another history entry.
          await undo.tap();
          await expect(line).toHaveCount(0);
          await redo.tap();
          await expect(line).toHaveCount(1);
          await page.touchscreen.tap(x, y);
          const controls = page
            .getByRole('toolbar', { name: 'Object properties' })
            .getByRole('button');
          for (const width of [320, 375, 390, 430]) {
            await page.setViewportSize({ width, height: 800 });
            await expect(controls).toHaveCount(8);
            const rowCounts = () =>
              controls.evaluateAll((buttons) => {
                const counts = new Map();
                for (const button of buttons) {
                  const b = button.getBoundingClientRect();
                  if (b.x < 0 || b.right > innerWidth || b.width < 44 || b.height < 44) return [];
                  counts.set(b.y, (counts.get(b.y) ?? 0) + 1);
                }
                return [...counts.values()];
              });
            await expect.poll(rowCounts).toEqual(width < 378 ? [4, 4] : [8]);
          }
          console.log('anchored connector hold, delete, undo and compact layout passed');
          await cd.detach();
        }
      }
      console.log(
        engine.name(),
        hasTouch,
        '32 widths checked, menu labels, history and action navigation OK',
      );
      await page.setViewportSize({ width: 320, height: 650 });
      const tapButton = (locator) => (hasTouch ? locator.tap() : locator.click());
      await tapButton(tools.getByRole('button', { name: 'Marker', exact: true }));
      await page.evaluate(() => window.access('READ'));
      await expect(tools.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(tools.getByRole('button')).toHaveCount(2);
      await expect(page.locator('[name=whiteboard-title]')).toHaveJSProperty('readOnly', true);
      await expect(page.getByRole('group', { name: 'History' })).toHaveCount(0);
      await tapButton(tools.getByRole('button', { name: 'Hand', exact: true }));
      await expect(tools.getByRole('button', { name: 'Hand', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const small = await tools.boundingBox();
      assert.ok(small.height < 55 && small.width < 130);
      await tapButton(btn);
      const mainMenu = page.getByRole('menu', { name: 'Main menu' });
      await expect(mainMenu.getByRole('menuitem')).toHaveCount(3);
      await tapButton(mainMenu.getByRole('menuitem', { name: /find/i }));
      await expect(page.getByRole('textbox', { name: 'Find text' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Replace with' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.keyboard.press('s');
      await expect(tools.getByRole('button')).toHaveCount(2);
      await page.evaluate(() => window.access('WRITE'));
      await expect(tools.getByRole('button')).toHaveCount(12);
      const byName = (name) => page.getByRole('button', { name, exact: true });
      await tapButton(byName('Shapes and connectors'));
      await tapButton(byName('Square'));
      await (hasTouch ? page.touchscreen.tap(137, 269) : page.mouse.click(137, 269));
      await page.keyboard.press('Escape');
      const fill = page
        .getByRole('toolbar', { name: 'Object properties' })
        .getByRole('button', { name: 'Color', exact: true });
      await expect(fill).toBeVisible();
      const sample = fill.locator('span.size-4').first();
      await expect(sample).toHaveCSS('border-radius', '0px');
      await expect(sample).toHaveCSS('border-top-width', '0px');
      await tapButton(fill);
      await expect(page.getByRole('dialog', { name: 'Color', exact: true })).toBeVisible();
      console.log(engine.name(), hasTouch, 'square fill sample and palette OK');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Color', exact: true })).toBeHidden();
      const shape = page.locator('[data-object][aria-label=shape]').last();
      await expect(shape.locator('svg path').first()).toHaveCSS('stroke', 'none');
      const trash = byName('Delete selection');
      await expect(trash).toBeVisible();
      await tapButton(trash);
      await expect(shape).toHaveCount(0);
      await page.keyboard.press('Control+z');
      await expect(shape).toBeVisible();
      await page.setViewportSize({ width: 1032, height: 770 });
      await tapButton(shape);
      await page.keyboard.press('Enter');
      const shapeField = page.getByRole('textbox', { name: 'Object text' });
      await shapeField.fill('Corner');
      await expect(trash).toBeVisible();
      await expect(page.locator('[data-sticky-author]')).toHaveCount(0);
      await expect(shapeField).toHaveCSS('text-align', 'left');
      const topLeft = await shapeField.boundingBox();
      const expected = await shape.evaluate((element) => {
        const { x, y } = new DOMPoint(8, 8).matrixTransform(element.getScreenCTM());
        return { x, y };
      });
      console.log('shape text origin', topLeft.x, topLeft.y, expected);
      assert.ok(Math.abs(topLeft.x - expected.x) < 1);
      assert.ok(Math.abs(topLeft.y - expected.y) < 1);
      await tapButton(byName('Text alignment'));
      const axis = (position) => byName('Text align ' + position);
      for (const position of ['left', 'top', 'center', 'middle', 'right', 'bottom']) {
        if (position !== 'left' && position !== 'top') await tapButton(axis(position));
        await expect(axis(position)).toHaveAttribute('aria-pressed', 'true');
      }
      await page.keyboard.press('Escape');
      if (await shapeField.count()) await shapeField.press('Escape');
      const caption = shape.locator('foreignObject > div');
      await expect(caption).toHaveCSS('text-align', 'right');
      await expect(caption).toHaveCSS('justify-content', 'flex-end');
      await expect(caption).toContainText('Corner');
      if (await byName('Shape properties').isVisible()) await tapButton(byName('Shape properties'));
      await tapButton(byName('Line style'));
      await tapButton(page.getByRole('button', { name: /^dashed$/i }));
      await expect(shape.locator('svg path').first()).not.toHaveCSS('stroke', 'none');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+z');
      await expect(shape.locator('svg path').first()).toHaveCSS('stroke', 'none');
      console.log(engine.name(), hasTouch, 'shape without stroke, delete, undo, text placement OK');
      // Exercise the board clipboard schema without changing the system clipboard.
      const shapes = page.locator('[data-object][aria-label=shape]');
      const beforePaste = await shapes.count();
      const handled = await page.evaluate(() => {
        const data = new DataTransfer();
        return ['copy', 'paste'].map((type) => {
          const event = new ClipboardEvent(type, {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          });
          if (event.clipboardData !== data)
            Object.defineProperty(event, 'clipboardData', { value: data });
          document.body.dispatchEvent(event);
          return event.defaultPrevented;
        });
      });
      assert.deepEqual(handled, [true, true]);
      await expect(shapes).toHaveCount(beforePaste + 1);
      await expect(caption).toHaveCSS('text-align', 'right');
      await expect(caption).toHaveCSS('justify-content', 'flex-end');
      await expect(caption).toContainText('Corner');
      await expect(shape.locator('svg path').first()).toHaveCSS('stroke', 'none');
      await page.keyboard.press('Control+z');
      await expect(shapes).toHaveCount(beforePaste);
      console.log(engine.name(), hasTouch, 'shape clipboard alignment and undo OK');
      if (hasTouch) {
        await page.keyboard.press('Escape');
        await page.setViewportSize({ width: 390, height: 720 });
        await byName('Sticky note').tap();
        await page.touchscreen.tap(155, 242);
        const editor = page.getByRole('textbox', { name: 'Object text' });
        const people = page.getByRole('listbox', { name: 'people' });
        const gap = () =>
          people.evaluate((list) => {
            const caret = document.querySelector('[data-block-caret]').getBoundingClientRect();
            const menu = list.closest('[role=dialog]').getBoundingClientRect();
            return Math.round(Math.max(caret.top - menu.bottom, menu.top - caret.bottom));
          });
        await editor.fill('@');
        await expect(page.locator('[data-sticky-author]')).toHaveText('qa');
        await expect(page.locator('[data-sticky-author]')).toBeVisible();
        await expect(people.getByRole('option')).toHaveCount(6);
        await expect.poll(gap).toBe(4);
        await page.setViewportSize({ width: 667, height: 320 });
        await expect.poll(gap).toBe(4);
        await editor.fill('sample text '.repeat(27) + '@');
        await expect.poll(gap).toBe(4);
        for (let i = 0; i < 5; i++) await editor.press('ArrowDown');
        const last = people.getByRole('option').last();
        await expect(last).toHaveAttribute('aria-selected', 'true');
        await expect(last).toBeInViewport({ ratio: 0.95 });
        await last.tap();
        await expect(editor).toHaveValue(/@person5 $/);
        await expect(editor).toBeFocused();
        await expect(people).toHaveCount(0);
        await editor.press('Escape');
        await page.setViewportSize({ width: 1032, height: 770 });
        await expect(trash).toBeVisible();
        await trash.tap();
        await expect(page.locator('[data-sticky-author]')).toHaveCount(0);
        console.log(
          engine.name(),
          'sticky mention follows rotation and typing, last option tapped',
        );
      }
      console.log(engine.name(), hasTouch, 'read only', small.width, small.height, 'restore OK');
      await expect
        .poll(() =>
          page.evaluate(async () => {
            const item = (await window.savedObjects()).find((o) => o.kind === 'shape');
            return [item?.text, item?.alignment, item?.verticalAlignment];
          }),
        )
        .toEqual(['Corner', 'right', 'bottom']);
      await openBoard(boardId);
      await expect(caption).toHaveCSS('text-align', 'right');
      await expect(caption).toHaveCSS('justify-content', 'flex-end');
      await expect(caption).toContainText('Corner');
      await expect(shape.locator('svg path').first()).toHaveCSS('stroke', 'none');
      console.log(engine.name(), hasTouch, 'text placement and no outline after reload OK');
      // Overflow must not shift the start of the label above the shape or
      // change the geometry of the object when editing ends.
      await openBoard();
      await tapButton(byName('Shapes and connectors'));
      await tapButton(byName('Right arrow'));
      await (hasTouch ? page.touchscreen.tap(403, 245) : page.mouse.click(403, 245));
      if (!(await shapeField.count())) await page.keyboard.press('Enter');
      const longText = 'ABCD'.repeat(40);
      await shapeField.fill(longText);
      await tapButton(byName('Text alignment'));
      await tapButton(axis('middle'));
      await page.keyboard.press('Escape');
      if (!(await shapeField.count())) await page.keyboard.press('Enter');
      await expect(shapeField).toHaveValue(longText);
      const inputBox = await shapeField.boundingBox();
      const bounds = await shape.boundingBox();
      await shapeField.press('Escape');
      const lines = caption.locator(':scope > span');
      await expect(lines).toHaveCSS('-webkit-line-clamp', '2');
      const savedBox = await lines.boundingBox();
      for (const key of ['x', 'y', 'width', 'height'])
        assert.ok(Math.abs(savedBox[key] - inputBox[key]) < 1, key);
      assert.deepEqual(await shape.boundingBox(), bounds);
      await page.keyboard.press('Enter');
      await expect(shapeField).toHaveValue(longText);
      console.log(
        engine.name(),
        hasTouch,
        'two complete lines inside arrow, full text on reopen OK',
      );
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

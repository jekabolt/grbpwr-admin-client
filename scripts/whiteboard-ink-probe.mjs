// Run on a signed-in Playwright page showing the local Whiteboards list.
// Creates a fresh test board. Supply the same page in desktop and touch contexts.
import { expect } from '@playwright/test';

export async function checkWhiteboardInk(page, snapshot = async () => {}) {
  const engine = page.context().browser().browserType().name();
  const touch = await page.evaluate(() => matchMedia('(pointer:coarse)').matches);
  const w = touch ? 390 : 1280;
  await page.setViewportSize({ width: w, height: 844 });
  const act = (locator) => (touch ? locator.tap() : locator.click());
  const create = page.getByRole('button', { name: /^[+] (create )?whiteboard$/i }).first();
  await create.waitFor({ timeout: 45000 });
  await act(create);
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  await tools.waitFor({ timeout: 15000 });
  const tap = (name) => act(tools.getByRole('button', { name, exact: true }));
  const stroke = page.locator('[data-object][aria-label=marker]');
  const art = stroke.locator('path').nth(1);
  const props = page.getByRole('toolbar', { name: 'Object properties' });
  const handles = page.locator('[data-resize]');
  const bounds = () => stroke.locator('rect').first().boundingBox();
  const check = async (action) => {
    await expect(page.getByText(/^x -?\d+ · y -?\d+$/)).toHaveCount(0);
    await expect(stroke).toHaveCount(1);
    await expect(props).toBeVisible();
    await expect(handles).toHaveCount(4);
    await expect(page.locator('g[data-resize]')).toHaveCount(4);
    console.log('ink', engine, touch, action);
  };
  // Playwright WebKit can tap, but only Chromium supports touch drags via CDP.
  const cd = touch && engine === 'chromium' ? await page.context().newCDPSession(page) : null;
  const send = (type, x, y) =>
    cd.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  const path = async ([[x, y], ...rest]) => {
    if (cd) {
      await send('touchStart', x, y);
      for (const pt of rest) await send('touchMove', ...pt);
      await send('touchEnd');
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (const pt of rest) await page.mouse.move(...pt, { steps: 10 });
      await page.mouse.up();
    }
  };
  const pick = (a, b) => (touch ? page.touchscreen.tap(a, b) : page.mouse.click(a, b));
  const undo = () => page.keyboard.press('Control+z');
  const scale = touch ? 0.55 : 1;
  const coords = (dx, dy) => [Math.round(w / 2 + scale * dx), Math.round(370 + scale * dy)];
  const pts = [
    [64, -16],
    [0, 28],
    [-70, 65],
    [-137, 93],
    [-176, 92],
    [-194, 76],
    [-202, 52],
    [-198, 20],
    [-181, -8],
    [-142, -31],
    [-76, -41],
    [-16, -32],
    [50, -7],
    [102, 23],
    [114, 47],
    [106, 68],
    [79, 76],
    [15, 74],
    [-56, 60],
    [-111, 29],
    [-140, -2],
    [-141, -26],
    [-128, -53],
    [-96, -76],
    [-55, -91],
    [0, -98],
    [64, -99],
    [110, -91],
    [153, -78],
    [182, -49],
    [195, -15],
    [200, 30],
    [189, 98],
  ].map((v) => coords(...v));

  try {
    const paint = async (container, name) => {
      const current = container.getByRole('button', { name, exact: true });
      await expect(current).toHaveAttribute('aria-pressed', 'true');
      await expect(current).toHaveCSS('border-top-width', '0px');
      await expect(current.locator('svg')).toHaveCount(1);
    };
    const checkHeader = async (mobile) => {
      const header = page.getByRole('toolbar', { name: 'Board', exact: true });
      const bounds = await header.boundingBox();
      const icon = await header
        .locator('[aria-label="Main menu"] svg path')
        .evaluate((node) => node.getBoundingClientRect().x);
      const title = await header.locator('input[name="whiteboard-title"]').boundingBox();
      const last = mobile
        ? await header.getByRole('button', { name: /^fit$/i }).boundingBox()
        : title;
      const left = icon - bounds.x;
      const right = bounds.x + bounds.width - last.x - last.width;
      expect(Math.abs(left - right)).toBeLessThan(1);
      if (mobile) {
        expect(title.width).toBeGreaterThanOrEqual(72);
        expect(title.x + title.width).toBeLessThan(last.x);
        expect(Math.abs(title.y + title.height / 2 - last.y - last.height / 2)).toBeLessThan(1);
      }
    };
    await checkHeader(touch);
    const history = page.getByRole('group', { name: 'History' });
    const back = history.getByRole('button', { name: 'Undo' });
    const forward = history.getByRole('button', { name: 'Redo' });
    const trash = page.getByRole('button', { name: 'Delete selection' });
    if (touch) {
      await expect(back).toBeDisabled();
      await expect(forward).toBeDisabled();
      await page.setViewportSize({ width: 320, height: 844 });
      await expect
        .poll(async () => {
          const r = await page.getByRole('group', { name: 'Zoom', exact: true }).boundingBox();
          return r && r.x >= 0 && r.x + r.width <= 320;
        })
        .toBe(true);
      await checkHeader(true);
      await page.setViewportSize({ width: w, height: 844 });
    } else await expect(history).toHaveCount(0);
    await tap('Marker');
    await paint(page.getByRole('toolbar', { name: 'Drawing tools' }), 'Black');
    await path(pts);
    await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeHidden();
    await expect(art).toHaveAttribute('stroke-width', '4');
    await pick(...pts[11]);
    await check('tap ink in marker mode');
    await expect(trash).toBeVisible();
    await snapshot('SELECTED');
    const before = await bounds();
    await act(props.getByRole('button', { name: 'Stroke width' }));
    await act(page.getByRole('button', { name: /^thick$/i }));
    await expect(art).toHaveAttribute('stroke-width', '8');
    await act(props.getByRole('button', { name: 'Stroke color' }));
    await paint(page.getByRole('dialog', { name: 'Stroke color' }), 'Black');
    await snapshot('INKCOLORS');
    await act(page.getByRole('button', { name: 'Blue', exact: true }));
    await expect(art).toHaveAttribute('stroke', '#3dadff');
    await snapshot('RECOLOR');
    await undo();
    await expect(art).toHaveAttribute('stroke', '#1e1e1e');
    await undo();
    await expect(art).toHaveAttribute('stroke-width', '4');
    await pick(50, 173);
    await expect(handles).toHaveCount(0);
    await path([
      [before.x - 21, before.y - 22],
      [before.x + before.width + 20, before.y + before.height + 21],
    ]);
    await check('marquee');
    const se = await page.locator('[data-resize=se]').boundingBox();
    const x = Math.round(se.x + se.width / 2),
      y = Math.round(se.y + se.height / 2);
    // Shrink from a single axis. The other dimension follows; the opposite corner stays put.
    await path([
      [x, y],
      [x - 57, y],
    ]);
    const smaller = await bounds();
    expect(smaller.width).toBeLessThan(before.width - 30);
    expect(smaller.width / smaller.height).toBeCloseTo(before.width / before.height, 1);
    expect(smaller.x).toBeCloseTo(before.x, 0);
    expect(smaller.y).toBeCloseTo(before.y, 0);
    await snapshot('SHRUNK');
    await undo();
    await expect.poll(async () => (await bounds()).width).toBeCloseTo(before.width, 0);
    await path([
      [x, y],
      [x + 22, y + 30],
    ]);
    await expect.poll(async () => (await bounds()).width).toBeGreaterThan(before.width + 12);
    await undo();
    await expect.poll(async () => (await bounds()).width).toBeCloseTo(before.width, 0);
    await path([pts[11], [pts[11][0] + 24, pts[11][1] + 34]]);
    await expect.poll(async () => (await bounds()).x).toBeGreaterThan(before.x + 16);
    await undo();
    await expect.poll(async () => (await bounds()).x).toBeCloseTo(before.x, 0);
    await tap('Marker');
    await expect(props).toHaveCount(0);
    await expect(handles).toHaveCount(0);
    await path([pts[11], coords(0, 123)]);
    await expect(stroke).toHaveCount(2);
    await undo();
    await expect(stroke).toHaveCount(1);
    await tap('Select');
    const zoom = page.getByRole('group', { name: 'Zoom', exact: true });
    const out = zoom.getByRole('button', { name: 'Zoom out' });
    for (const percent of [75, 50, 25]) {
      await act(out);
      await expect(zoom.getByText(percent + '%', { exact: true })).toBeVisible();
    }
    await expect.poll(async () => (await art.boundingBox()).width).toBeLessThan(before.width * 0.3);
    const probe = await art.evaluate((el) => {
      const pt = el.getPointAtLength(el.getTotalLength() * 0.34).matrixTransform(el.getScreenCTM());
      return [Math.round(pt.x), Math.round(pt.y) + 6];
    });
    await pick(...probe);
    await check('25% zoom, 6px offset');
    await snapshot('DISTANT');

    // A small vertical span is normal for pen strokes. Resizing horizontally
    // should never stretch the other axis to the minimum size of a sticky note.
    await page.keyboard.press('Delete');
    await expect(stroke).toHaveCount(0);
    await act(zoom.getByText('25%', { exact: true }));
    await expect(zoom.getByText('100%', { exact: true })).toBeVisible();
    const x0 = w / 2 - 80;
    const line = (i) => stroke.nth(i).locator('path').nth(1);
    // Playwright's SVG boundingBox may include the stroke in one engine.
    const geometry = (i) =>
      line(i).evaluate((el) => {
        const { x, y, width, height } = el.getBBox();
        const m = el.getScreenCTM();
        return { x: x * m.a + m.e, y: y * m.d + m.f, width: width * m.a, height: height * m.d };
      });
    const resizeRight = async (deltaY = 0) => {
      const handle = await page.locator('[data-resize=se] rect').last().boundingBox();
      const cx = Math.round(handle.x + handle.width / 2);
      const cy = Math.round(handle.y + handle.height / 2);
      await path([
        [cx, cy],
        [cx + 24, cy + deltaY],
      ]);
    };
    await tap('Marker');
    for (const y of [320, 420, 540])
      await path([
        [x0, y],
        [x0 + 160, y + 8],
      ]);
    await expect(stroke).toHaveCount(3);
    await tap('Select');
    await pick(x0 + 80, 324);
    await resizeRight();
    const alone = await geometry(0);
    console.log('thin', engine, touch, 'single', alone);
    await undo();
    await expect.poll(async () => (await geometry(0)).width).toBeCloseTo(160, 0);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(async () => (await geometry(0)).width).toBeCloseTo(184, 0);
    await undo();

    const box = async (bottom) => {
      await page.keyboard.press('Escape');
      await path([
        [x0 - 26, 280],
        [x0 + 190, bottom],
      ]);
    };
    await box(462);
    await page.keyboard.press('Control+g');
    await page.keyboard.press('Escape');
    await pick(x0 + 80, 324);
    const cornerY = () =>
      page
        .locator('[data-resize=se] rect')
        .last()
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.top + r.height / 2;
        });
    await expect.poll(cornerY).toBeCloseTo(428, 0);
    await resizeRight(16);
    const group = await Promise.all([0, 1, 2].map((i) => geometry(i)));
    console.log('thin', engine, touch, 'group', JSON.stringify(group));
    await undo();
    await expect.poll(async () => (await geometry(1)).width).toBeCloseTo(160, 0);
    // Intersect just the top member. Delete and undo prove which items are selected.
    await box(356);
    await expect.poll(cornerY).toBeCloseTo(428, 0);
    await snapshot('THIN');
    await expect(trash).toBeVisible();
    await act(trash);
    console.log('thin', engine, touch, 'remaining', await stroke.count());
    await expect(stroke).toHaveCount(1);
    await expect.poll(async () => (await geometry(0)).y).toBeCloseTo(540, 0);
    await undo();
    await expect(stroke).toHaveCount(3);
    for (const [index, actual] of [alone, ...group].entries()) {
      expect(actual.x).toBeCloseTo(x0, 0);
      expect(actual.y).toBeCloseTo([320, 320, 435, 540][index], 0);
      expect(actual.width).toBeCloseTo(index === 3 ? 160 : 184, 0);
      expect(actual.height).toBeCloseTo(index === 3 ? 8 : 9.2, 0);
    }

    await page.keyboard.press('Escape');
    await path([
      [x0 + 25, 360],
      [x0 + 120, 387],
    ]);
    await expect(handles).toHaveCount(0);
    if (!touch) {
      // The modifier bypasses the group for editing an individual member.
      await page.keyboard.down('Meta');
      try {
        await box(356);
      } finally {
        await page.keyboard.up('Meta');
      }
      await expect.poll(cornerY).toBeCloseTo(328, 0);
    }
    await box(356);
    await path([
      [x0 + 80, 324],
      [x0 + 104, 344],
    ]);
    for (const [i, y] of [340, 440, 540].entries()) {
      await expect.poll(async () => (await geometry(i)).y).toBeCloseTo(y, 0);
    }
    await undo();
    await expect.poll(async () => (await geometry(1)).y).toBeCloseTo(420, 0);
    await box(356);
    // Only the four corners resize. The empty middle of selected ink is a move target.
    await expect(handles).toHaveCount(4);
    await path([
      [x0 + 80, 374],
      [x0 + 98, 374],
    ]);
    for (const i of [0, 1]) {
      await expect.poll(async () => (await geometry(i)).x).toBeCloseTo(x0 + 18, 0);
      expect((await geometry(i)).width).toBeCloseTo(160, 0);
    }
    await undo();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await tools.waitFor({ timeout: 60000 });
    await expect(stroke).toHaveCount(3, { timeout: 15000 });
    // The camera may have been fitted after reload. Click at the actual stroke point.
    const reloaded = await geometry(0);
    await pick(reloaded.x + reloaded.width / 2, reloaded.y + reloaded.height / 2);
    const peer = await geometry(1);
    await expect.poll(cornerY).toBeCloseTo(peer.y + peer.height, 0);
    console.log(
      'thin',
      engine,
      touch,
      'resize, group, move, empty gap, delete, undo, redo, reload OK',
    );
    await page.keyboard.press('Escape');
    // A drag must cross the popover dismissal layer and place exactly one sticker.
    await page.keyboard.press('Alt+2');
    const sheet = page.getByRole('menu', { name: 'Stickers' });
    await expect(sheet).toBeVisible();
    const star = sheet.getByRole('menuitem', { name: 'Star', exact: true });
    const stickerTool = tools.getByRole('button', { name: 'Stickers', exact: true });
    const stars = page.locator('[data-object] svg[aria-label="star monster"]');
    for (const [source, x] of [
      [star, w / 2 - 50],
      [stickerTool, w / 2 + 50],
    ]) {
      const box = await source.boundingBox();
      await path([
        [box.x + box.width / 2, box.y + box.height / 2],
        [x, 280],
        [x, 250],
      ]);
      await expect(sheet).toBeHidden();
      await expect(stickerTool.locator('svg')).toHaveAttribute('aria-label', 'star monster');
      await expect(stars).toHaveCount(source === star ? 1 : 2);
    }
    await undo();
    await undo();
    await expect(stars).toHaveCount(0);
    await tap('Stickers');
    await act(page.getByRole('menuitem', { name: 'Thumbs up', exact: true }));
    await pick(w / 2, 290);
    const stamp = page.locator('[data-object][aria-label=stamp]');
    await expect(stamp).toHaveCount(1);
    await expect(props).toHaveCount(1);
    await page.keyboard.press('Escape');
    await act(stamp);
    await expect(page.locator('g[data-resize]')).toHaveCount(4);
    await expect(props).toHaveCount(1);
    const rotate = page.getByRole('button', { name: 'Rotate selection' });
    await expect(rotate).toHaveCount(0);
    await snapshot('STAMP');
    await expect(trash).toBeVisible();
    if (!touch) {
      await act(trash);
      await expect(stamp).toHaveCount(0);
      await undo();
      await expect(stamp).toHaveCount(1);
    }
    if (cd) {
      const center = async () => {
        // Measure the stationary frame, not the mascot bouncing after a tap.
        const rect = await stamp.locator('rect').first().boundingBox();
        return [rect.x + rect.width / 2, rect.y + rect.height / 2];
      };
      const [x, y] = await center();
      await send('touchStart', x, y);
      await send('touchMove', x + 25, y + 10);
      await page.waitForTimeout(600);
      await expect(rotate).toHaveCount(0);
      await send('touchEnd');
      await expect.poll(async () => (await center())[0]).toBeCloseTo(x + 25, 0);
      await act(back);
      await expect.poll(async () => (await center())[0]).toBeCloseTo(x, 0);
      await page.keyboard.press('Control+Shift+l');
      await expect(handles).toHaveCount(0);
      await send('touchStart', x, y);
      await page.waitForTimeout(600);
      await send('touchEnd');
      await expect(trash).toHaveCount(0);
      await act(back);
      await expect(page.locator('g[data-resize]')).toHaveCount(4);
      await send('touchStart', x, y);
      await cd.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { x, y },
          { x: x + 68, y },
        ],
      });
      await page.waitForTimeout(600);
      await send('touchEnd');
      await expect(rotate).toHaveCount(0);
      await send('touchStart', x, y);
      await send('touchMove', x + 2, y + 2);
      await expect(rotate).toBeVisible({ timeout: 2000 });
      await send('touchEnd');
      await expect(stamp).toHaveCount(1);
      await expect(trash).toBeVisible();
      await expect(rotate).toBeVisible();
      await snapshot('DELETE');
      const angle = () => stamp.evaluate((el) => el.parentElement.getAttribute('transform') || '');
      await act(rotate);
      await expect.poll(angle).toMatch(/^rotate\(-90 /);
      await expect(rotate).toHaveCount(0);
      await act(back);
      await expect.poll(angle).not.toMatch(/^rotate/);
      const hold = async () => {
        await send('touchStart', x, y);
        await expect(rotate).toBeVisible({ timeout: 2200 });
        await send('touchEnd');
      };
      await hold();
      const knob = await rotate.boundingBox();
      await path([
        [knob.x + knob.width / 2, knob.y + knob.height / 2],
        [x + 50, y - 35],
        [x + 60, y],
      ]);
      await expect.poll(angle).toMatch(/^rotate\(/);
      await act(back);
      await expect.poll(angle).not.toMatch(/^rotate/);
      console.log('ink', engine, touch, 'no floating grip, rotate tap and drag, undo OK');
      await hold();
      await act(trash);
      await expect(stamp).toHaveCount(0);
      await expect(trash).toHaveCount(0);
      console.log('ink', engine, touch, 'hold, drag, lock, pinch cancellation, explicit delete OK');
    }
    if (touch) {
      if (!cd) await act(trash);
      await expect(stamp).toHaveCount(0);
      await act(back);
      await expect(stamp).toHaveCount(1);
      await act(forward);
      await expect(stamp).toHaveCount(0);
      await act(back);
      await expect(stamp).toHaveCount(1);
      await snapshot('HISTORY');
      console.log('ink', engine, touch, 'history buttons undo redo undo OK');
    }
    await tap('Sticky note');
    const sticky = page.getByRole('toolbar', { name: 'Sticky colors' });
    await act(sticky.getByRole('button', { name: 'White', exact: true }));
    await paint(sticky, 'White');
    await snapshot('STICKYCOLORS');
    // Keep the full wide card visible even on a 390px screen.
    await pick(touch ? 15 : 420, 272);
    const field = page.getByRole('textbox', { name: 'Object text' });
    await expect(field).toHaveValue('');
    await expect(field).toHaveAttribute('placeholder', /@mention/);
    await expect(field).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await field.fill('Fit check');
    await field.press('Escape');
    const note = page.locator('[data-object][aria-label=sticky]');
    const paper = () =>
      note
        .locator('path')
        .first()
        .evaluate((el) => {
          const r = el.getBBox(),
            m = el.getScreenCTM();
          return { x: m.e, y: m.f, width: r.width, height: r.height };
        });
    const dimensions = async (width, height) => {
      await expect
        .poll(async () => {
          const r = await paper();
          return [Math.round(r.width), Math.round(r.height)];
        })
        .toEqual([width, height]);
    };
    const dragHandle = async (name, dx, dy) => {
      const r = await page.locator('[data-resize=' + name + ']').boundingBox();
      const x = r.x + r.width / 2,
        y = r.y + r.height / 2;
      await path([
        [x, y],
        [x + dx / 2, y + dy / 2],
        [x + dx, y + dy],
      ]);
    };
    await dimensions(240, 240);
    await expect(handles).toHaveCount(6);
    await expect(page.locator('[data-resize=n],[data-resize=s]')).toHaveCount(0);
    await dragHandle('e', 24, 10);
    await dimensions(240, 240);
    await dragHandle('e', 85, 17);
    await dimensions(360, 240);
    await snapshot('WIDENOTE');
    await undo();
    await dimensions(240, 240);
    await page.keyboard.press('Control+Shift+z');
    await dimensions(360, 240);
    const wide = await paper();
    await dragHandle('w', 103, 10);
    await dimensions(240, 240);
    expect((await paper()).x).toBeCloseTo(wide.x + 120, 0);
    await dragHandle('w', -85, 0);
    await dimensions(360, 240);
    await dragHandle('nw', 90, 60);
    await dimensions(270, 180);
    const small = await paper();
    expect(small.x).toBeCloseTo(wide.x + 90, 0);
    expect(small.y).toBeCloseTo(wide.y + 60, 0);
    await page.keyboard.press('Enter');
    await field.fill('Line of text\n'.repeat(18));
    await expect.poll(async () => (await paper()).height).toBeGreaterThan(180);
    await field.press('Escape');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await tools.waitFor({ timeout: 45000 });
    await expect(note).toBeVisible();
    await act(note);
    await page.keyboard.press('Enter');
    await field.fill('Fit check');
    await field.press('Escape');
    await dimensions(270, 180);
    await snapshot('SHORTNOTE');
    await act(trash);
    await expect(note).toHaveCount(0);
    // On the fresh QA board, two notes 30 units apart must keep a gap even
    // when the lower-right corner is pulled almost to the opposite corner.
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    for (const y of [168, 438]) {
      await tap('Sticky note');
      await pick(touch ? 60 : 420, y);
      await field.press('Escape');
    }
    await expect(note).toHaveCount(2);
    await page.keyboard.press('Control+a');
    await dragHandle('se', -230, -500);
    const sizes = () =>
      note.evaluateAll((els) =>
        els.map((el) => {
          const paper = el.querySelector('path');
          const { width, height } = paper.getBBox();
          return [Math.round(width), Math.round(height), Math.round(paper.getScreenCTM().f)];
        }),
      );
    await expect
      .poll(async () => (await sizes()).map((r) => r.slice(0, 2)))
      .toEqual([
        [48, 48],
        [48, 48],
      ]);
    const [first, second] = await sizes();
    expect(Math.abs(second[2] - first[2])).toBeCloseTo(54, 0);
    await undo();
    await expect
      .poll(async () => (await sizes()).map((r) => r.slice(0, 2)))
      .toEqual([
        [240, 240],
        [240, 240],
      ]);
    await page.keyboard.press('Delete');
    await expect(note).toHaveCount(0);
    console.log('ink', engine, touch, 'group minimum, gap and undo OK');
    console.log(
      'ink',
      engine,
      touch,
      'sticky square, wide, both sides, anchored corner, undo, redo, grow, reload, shrink OK',
    );
    console.log(
      'ink',
      engine,
      touch,
      'shrink, four corners, interior move, stamp without empty bar OK',
    );
    if (touch) {
      await page.keyboard.press('r');
      await pick(100, 300);
      await field.press('Escape');
      const buttons = props.getByRole('button');
      await expect(buttons).toHaveCount(5);
      await expect(trash).toBeVisible();
      const boxes = await buttons.evaluateAll((items) =>
        items.map((button) => {
          const { x, y, width, height } = button.getBoundingClientRect();
          return [x, y, width, height];
        }),
      );
      boxes.forEach((rect, i) => expect(rect).toEqual([boxes[0][0] + i * 48, boxes[0][1], 44, 44]));
      await act(props.getByRole('button', { name: 'Edit text' }));
      await field.fill('Label');
      await act(props.getByRole('button', { name: /^Bold/ }));
      await expect(props.getByRole('button', { name: /^Bold/ })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await act(props.getByRole('button', { name: 'Shape properties' }));
      await act(trash);
      await expect(props).toHaveCount(0);
    }
    console.log('pass', engine, 'select style undo drag resize marquee draw-through zoom');
  } finally {
    await cd?.detach();
  }
}

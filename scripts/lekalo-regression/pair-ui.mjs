import { strict as assert } from 'node:assert';

// The two collection runners always serve files and saves in an isolated
// browser context. Check real drawings without replacing a source file.
export async function inspectPairUI(page, review, press, shot, allowHistory = false) {
  const button = (name) => review.getByRole('button', { name, exact: true });
  const select = (name) => press(button(name));
  const result = {};
  const id = await review.getAttribute('data-review-piece');
  await select('Stitch and cut');
  await review.locator('[data-pair-review]').waitFor();
  assert.equal(await review.getAttribute('data-review-piece'), id);
  const paper = review.locator('[data-production-paper]');
  const checkSize = async () => {
    assert((await paper.boundingBox()).height > 100);
    const over = await review.evaluate((node) =>
      [node, ...node.querySelectorAll('footer,header,[data-pair-review]')].some(
        (n) => n.scrollWidth > n.clientWidth + 1,
      ),
    );
    assert(!over, 'pair review overflow');
  };
  await checkSize();
  const outline = paper.locator('polygon').first();
  const initial = await outline.getAttribute('points');
  const notches = button('Inspect next notch');
  if (await notches.isVisible()) {
    await press(notches);
    result.notch = await notches.innerText();
    await checkSize();
  }
  const action = (await button('add stitch').isVisible())
    ? 'add stitch'
    : (await button('add cut').isVisible())
      ? 'add cut'
      : null;
  if (action) {
    await select(action);
    result.action = action;
    const field = review.getByLabel('Allowance in millimetres');
    await field.fill('7.5');
    const apply = button('Apply allowance');
    await checkSize();
    if (await apply.isEnabled()) {
      result.preview = true;
      if (action === 'add stitch') assert.equal(await outline.getAttribute('points'), initial);
      if (shot) await page.screenshot({ path: shot });
      if (allowHistory) {
        await press(apply);
        await review.locator('[data-pair-review=current]').waitFor();
        await checkSize();
        const actual = await outline.getAttribute('points');
        await select('Undo');
        assert.equal(await outline.getAttribute('points'), initial);
        await select('Redo');
        assert.equal(await outline.getAttribute('points'), actual);
        await select('Undo');
        assert.equal(await outline.getAttribute('points'), initial);
        result.history = true;
      } else await select(/^cancel$/i);
    } else {
      result.held = await review.getByRole('alert').first().innerText();
      await select(/^cancel$/i);
    }
    assert.equal(await outline.getAttribute('points'), initial);
  } else {
    result.protected = true;
    if (shot) await page.screenshot({ path: shot });
  }
  await select('Back to check');
  assert.equal(await review.getAttribute('data-review-piece'), id);
  return result;
}

// Capture the actual production sketch, including both contours and the
// notch strokes, across the server-save simulation and a fresh page read.
export async function savedPairUI(page, review, press, piece, prior, shot) {
  const button = (name) => review.getByRole('button', { name, exact: true });
  const select = (name) => press(button(name));
  await select('Review drawing');
  await select('Stitch and cut');
  const picker = review.getByLabel('Check item');
  const count = await picker.locator('option').count();
  for (let i = 0; i < count && (await review.getAttribute('data-review-piece')) !== piece; i++) {
    await picker.selectOption(String(i));
  }
  assert.equal(await review.getAttribute('data-review-piece'), piece);
  const scene = review.locator('[data-production-paper]');
  const frame = () =>
    scene.evaluate((svg) =>
      Array.from(
        svg.querySelectorAll('g[data-seam-piece] > polygon, g[data-seam-piece] > polyline'),
      ).map((el) => el.getAttribute('points')),
    );
  const current = await frame();
  if (!prior) {
    await select('add cut');
    await review.getByLabel('Allowance in millimetres').fill('7.5');
    await select('Inspect next notch');
    await review.locator('[data-pair-gauge]').waitFor();
    await page.screenshot({ path: shot + '-focus.png' });
    await select('Fit pattern');
    await page.screenshot({ path: shot + '-before.png' });
    await select('Apply allowance');
    await review.locator('[data-pair-review=current]').waitFor();
    const drawn = await frame();
    assert.notDeepEqual(drawn, current);
    await select('Undo');
    assert.deepEqual(await frame(), current);
    await select('Redo');
    assert.deepEqual(await frame(), drawn);
    await select('Back to check');
    return drawn;
  }
  assert.deepEqual(current, prior);
  await page.screenshot({ path: shot + '-reopened.png' });
  await select('Back to check');
  return prior;
}

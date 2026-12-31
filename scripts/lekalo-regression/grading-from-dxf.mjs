// The single SL_R file has no supplied grading rules. Establish the two
// stations in Grading, then change L while keeping the M overlay fixed.
export async function correctSleeve({ page, review, press, touch, folder, width }) {
  const compare = review.getByRole('button', { name: 'Compare sizes', exact: true });
  await press(compare);
  const grade = page.locator('#lekalo-grade-studio');
  const address = grade.locator('[data-grade-check]');
  await address.waitFor({ timeout: 25000 });
  if ((await address.getAttribute('data-grade-check')) !== 'L') throw Error('Expected L over M');
  const settle = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const button = (name) => grade.getByRole('button', { name, exact: true });
  const toggle = (name) => press(button(name));
  const sheet = grade.locator('[data-grade-overlay="sheet"]');
  const bindAtTip = async (right = false) => {
    const nodes = sheet.locator('[data-grade-vertex]');
    await nodes.first().waitFor({ state: 'attached' });
    // Entering binding mode changes the footer. Wait for the viewport
    // and SVG to agree before targeting a specific sampled vertex.
    await settle();
    const point = await nodes.evaluateAll(
      (nodes, right) =>
        nodes
          .map((node) => {
            const { x, y } = new DOMPoint(
              node.cx.baseVal.value,
              node.cy.baseVal.value,
            ).matrixTransform(node.getScreenCTM());
            return { x, y, index: Number(node.dataset.gradeVertex) };
          })
          .sort((a, b) => (right ? b.x - a.x : a.x - b.x))[0],
      right,
    );

    if (touch) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
    const one = grade.getByRole('button', { name: new RegExp('^V' + (point.index + 1) + ' ·') });
    await settle();
    if (await one.count()) await press(one);
    await nodes.first().waitFor({ state: 'detached', timeout: 5000 });
  };
  const hit = async (target) => {
    await target.waitFor({ timeout: 9000 });
    const box = await target.boundingBox();
    if (!box || (touch && Math.min(box.width, box.height) < 43.9))
      throw Error('Small grade binding control ' + JSON.stringify(box));
    await press(target);
  };
  for (const right of [false, true]) {
    for (const label of ['M', 'L']) {
      const pick = grade.locator('[data-grade-bind-next="' + label + '"]');
      await hit(pick);
      await bindAtTip(right);
    }
  }
  if (await grade.locator('[data-grade-bind-next]').count()) throw Error('Still needs point pairs');
  if ((await grade.getAttribute('data-rules')) !== 'true') await toggle('RULES');

  const field = grade.getByLabel(/^P\d+ L X base mm$/).first();
  await field.waitFor();
  const name = await field.getAttribute('aria-label');
  const before = Number(await field.inputValue());
  const next = before === 1 ? 2 : 1;
  const contour = (size) =>
    sheet.locator('[data-grade-size="' + size + '"]').getAttribute('points');
  const expected = await contour('L'),
    other = await contour('M');

  if (!expected || !other) throw Error('Missing production overlays');
  if (touch) {
    await field.tap();
    const pad = grade.getByLabel('Grade value in millimetres');
    await pad.waitFor();
    await toggle(String(next));
    if (Number(await pad.inputValue()) !== next) throw Error('keypad mismatch');
  } else {
    await field.focus();
    await field.press('ControlOrMeta+a');
    await field.pressSequentially(String(next));
    await field.press('Enter');
  }
  if (await button('APPLY').count()) await toggle('APPLY');
  await settle();

  const modified = await contour('L');
  if (
    Number(await field.inputValue()) !== next ||
    expected === modified ||
    other !== (await contour('M'))
  )
    throw Error('No isolated edit');
  for (const [command, target, x] of [
    ['Undo grading', expected, before],
    ['Redo grading', modified, next],
  ]) {
    await toggle(command);
    await settle();
    if (
      (await contour('L')) !== target ||
      (await contour('M')) !== other ||
      Number(await field.inputValue()) !== x
    )
      throw Error('Grade history mismatch ' + command);
  }
  await page.screenshot({ path: folder + '/edit-' + width + '.png' });
  await toggle('Return to DXF check');
  await review
    .locator('[data-production-file]:not([data-production-file=pending])')
    .waitFor({ timeout: 60000 });
  const after = await review
    .locator('[data-production-file]:not([data-production-file=pending])')
    .innerText();

  if (!after.includes('SL_R · XL')) throw Error('Expected the next conflict on XL, got ' + after);
  await press(compare);
  await address.waitFor();
  if (
    (await address.getAttribute('data-grade-check')) !== 'XL' ||
    !(await address.innerText()).includes('L ↔ XL')
  )
    throw Error('Reopened stale size pair');
  await page.screenshot({ path: folder + '/checked-' + width + '.png' });
  // Reuse both anchors established with M. Requesting another point on
  // the base here would create a duplicate and leave XL without a limit.
  const reuse = new Set();
  for (let i = 0; i < 2; i++) {
    const pick = grade.locator('[data-grade-bind-next="XL"]');
    await pick.waitFor({ timeout: 9000 });
    const point = (await pick.innerText()).match(/P[12]/)?.[0];
    if (!point || reuse.has(point)) throw Error('Incorrect point offered for XL');
    reuse.add(point);
    await hit(pick);
    await bindAtTip(point === 'P2');
  }
  if (await grade.locator('[data-grade-bind-next]').count()) throw Error('Incomplete second size');
  await toggle('Return to DXF check');
  await review
    .locator('[data-production-file]:not([data-production-file=pending])')
    .waitFor({ timeout: 60000 });
  return { name, before, next, after, reused: [...reuse] };
}

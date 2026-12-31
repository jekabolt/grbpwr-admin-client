import assert from 'node:assert/strict';

// Only for the single-size missing-stitch archive cohort. The width and grain
// direction are controlled test input, never a production recommendation.
export async function inspectGroupUI(page, panel, press, previous, edits, archive) {
  const button = (name) => panel.getByRole('button', { name, exact: true });
  const click = (name) => press(button(name));
  const ready = async () => {
    await panel.locator('[data-production-survey=ready]').waitFor({ timeout: 85000 });
    await page
      .locator('[data-production-status]:not([data-production-status=pending])')
      .first()
      .waitFor({ state: 'attached', timeout: 85000 });
    await panel.locator('[data-production-survey=ready]').waitFor({ timeout: 85000 });
    assert.equal(await panel.evaluate((el) => el.scrollWidth - el.clientWidth), 0);
  };
  const ids = (role) =>
    panel
      .locator('[data-survey-role=' + role + ']')
      .evaluateAll((rows) => rows.map((el) => el.dataset.pieceId).sort());
  await click('Review all');
  await ready();
  if (previous) {
    assert.deepEqual(await ids('stitch'), []);
    assert.deepEqual(await ids('grain'), []);
    for (const id of previous.stitch)
      assert.equal(edits[id]?.allowanceMm ?? edits[id]?.allowanceProfile?.defaultMm, 7.5, id);
    for (const id of previous.grain) assert.equal(edits[id]?.grainAngleDeg, 90, id);
    return previous;
  }
  const initial = { stitch: await ids('stitch'), grain: await ids('grain') };
  assert.ok(initial.stitch.length, 'Choose an archive missing stitch lines');
  // This real hood has a paired right half. Selecting just the left one
  // needs explicit consent for both, even after turning the device.
  if (archive === '4dfa6c6d89e113') {
    await click('Group outlines');
    await click('keep stitch');
    await click('Include Hood L');
    await panel.getByLabel('Group value').fill('7.5');
    await click('Preview group');
    const linked = panel.getByRole('checkbox', { name: 'Include linked pieces' });
    await linked.waitFor();
    assert.ok(await button('Apply group').isDisabled());
    const viewport = page.viewportSize();
    if (viewport.width !== 1440) {
      await page.setViewportSize({ width: viewport.height, height: viewport.width });
      const hit = await linked.boundingBox();
      assert.ok(hit?.width >= 44 && hit.height >= 44, 'Mirror consent target');
      assert.ok(await button('Apply group').isDisabled());
      await press(linked);
      await page.setViewportSize(viewport);
    } else await press(linked);
    assert.ok(await button('Apply group').isEnabled());
    await click('← selection');
    await click('Preview group');
    assert.ok(await button('Apply group').isDisabled());
    await press(linked);
    await click('Apply group');
    await ready();
    assert.equal((await ids('stitch')).length, initial.stitch.length - 2);
    const right = panel.locator('[data-survey-role=grain]').filter({ hasText: 'Hood R' });
    await press(right);
    assert.equal(await right.getAttribute('aria-pressed'), 'true');
    // Cancelling a second, uncommitted group on the linked piece must
    // preserve the first transaction, including when a keyboard is attached.
    await click('set grain');
    await click('↑ vertical');
    await click('Preview group');
    await panel.locator('[data-production-group=preview]').waitFor();
    const cancel =
      viewport.width === 1440 ? 'Control+z' : viewport.width === 1180 ? 'Meta+z' : 'Escape';
    await page.keyboard.press(cancel);
    await ready();
    assert.equal((await ids('stitch')).length, initial.stitch.length - 2);
    assert.deepEqual(await ids('grain'), initial.grain);
    await click('Undo');
    await ready();
    assert.deepEqual(await ids('stitch'), initial.stitch);
    if (viewport.width === 1440) {
      await page.keyboard.press('Control+y');
      await ready();
      assert.equal((await ids('stitch')).length, initial.stitch.length - 2);
      await page.keyboard.press('Control+z');
      await ready();
      assert.deepEqual(await ids('stitch'), initial.stitch);
    }
  }
  if (archive === '74eb694d93f019') {
    await click('Group outlines');
    await click('Select all eligible pieces');
    await click('keep cut');
    for (const v of ['', '0', '-1', '101', '0,05']) {
      await panel.getByLabel('Group value').fill(v);
      assert.ok(await button('Preview group').isDisabled());
    }
    await panel.getByLabel('Group value').fill('7,5');
    await click('Preview group');
    assert.match(await panel.getByRole('alert').innerText(), /collapse|cross/i);
    assert.equal(await button('Apply group').count(), 0);
    await click('← all');
    await ready();
    assert.deepEqual(await ids('stitch'), initial.stitch);
  }
  for (const role of ['stitch', 'grain']) {
    if (!initial[role].length) continue;
    await click(role === 'stitch' ? 'Group outlines' : 'Group grainlines');
    await click('Select all eligible pieces');
    if (role === 'stitch') {
      await click('keep stitch');
      await panel.getByLabel('Group value').fill('7,5');
    } else await click('↑ vertical');
    await click('Preview group');
    await panel.locator('[data-production-group=preview]').waitFor();
    await click('Compare original');
    assert.ok(await button('Apply group').isDisabled());
    await click('Compare original');
    await click('Apply group');
    await ready();
    assert.deepEqual(await ids(role), []);
    await click('Undo');
    await ready();
    assert.deepEqual(await ids(role), initial[role]);
    await click('Redo');
    await ready();
    assert.deepEqual(await ids(role), []);
  }
  return initial;
}

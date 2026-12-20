import { expect, test } from '@playwright/test';

test('hold, slide to discard or lock, then insert text', async ({ page }) => {
  await page.route(/^(?!http:\/\/localhost:\d+\/)/, (route) => route.abort());
  await page.goto('/ui-kit');
  await page.getByRole('textbox', { name: 'find' }).fill('VoiceRecorder');
  const mic = page.getByRole('button', { name: 'dictate', exact: true });
  const stop = page.getByRole('button', { name: 'stop dictation' });
  await mic.hover();
  const box = (await mic.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.down();
  await page.mouse.move(x - 80, y);
  await expect(page.getByRole('button', { name: 'release to cancel' })).toBeVisible();
  await page.mouse.up();
  await expect(mic).toBeVisible();
  await mic.hover();
  await page.mouse.down();
  await page.mouse.move(x + 80, y);
  await page.mouse.up();
  await expect(stop).toBeVisible();
  const wave = stop.locator('path[vector-effect="non-scaling-stroke"]');
  await expect(wave).toHaveAttribute('stroke-width', '1');
  const firstFrame = await wave.getAttribute('d');
  await expect.poll(() => wave.getAttribute('d')).not.toBe(firstFrame);
  const dot = page.locator('[data-voice-rec]');
  await expect(dot).toHaveCSS('animation-name', 'pulse');
  await page.keyboard.press('Escape');
  await expect(dot).toHaveCount(0);
  await mic.click();
  await stop.click();
  await expect(page.getByRole('button', { name: 'transcribing' })).toBeVisible();
  await expect(page.locator('[data-voice-demo]')).toHaveText(/^[a-zA-Z0-9]{6}$/);
  await expect(page.getByText('Check the sleeve length before cutting.')).toBeVisible();
  await mic.focus();
  await page.keyboard.down('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Space');
  await expect(stop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mic).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mic.click();
  await expect(dot).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: 'cancel dictation' }).click();
  await expect(mic).toBeVisible();
});

test('task dictation sends a WAV, inserts markdown at the selection and undoes it in one step', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  test.slow();
  let wav: Buffer | undefined;
  let finish: () => void;
  const delayed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route(/^(?!http:\/\/localhost:\d+\/)/, (route) => route.abort());
  await page.route('/api/**', async (route) => {
    if (!route.request().url().endsWith('/api/admin/ai/voice')) return route.fulfill({ json: {} });
    if (wav) await delayed;
    wav = Buffer.from(route.request().postDataJSON().audio, 'base64');
    await route.fulfill({ json: { markdown: '**Манжета**', raw: 'манжета' } });
  });
  await page.goto('/tests/ui-kit/voice-editor.html');
  const field = page.getByRole('textbox', { name: 'description' });
  await field.click();
  await page.keyboard.press('End');
  await page.keyboard.type(': ');
  const mic = page.getByRole('button', { name: 'dictate', exact: true });
  await mic.hover();
  const box = (await mic.boundingBox())!;
  expect(box.width).toBe(44);
  await page.mouse.down();
  await page.mouse.move(box.x + 22, box.y - 60);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'stop dictation' })).toBeVisible();
  await page.keyboard.press('Escape');
  await mic.hover();
  await page.mouse.down();
  await expect(page.getByText(/^0:01/)).toBeVisible();
  await expect(page.locator('[data-voice-rec]')).toHaveCSS('animation-name', 'pulse');
  await page.mouse.up();
  await expect(field.locator('strong')).toHaveText('Манжета');
  await expect(field.locator('.voice-reveal')).toHaveCount(0);
  expect((await mic.boundingBox())?.y).toBe(box.y);
  expect(wav?.toString('ascii', 0, 4)).toBe('RIFF');
  expect(wav?.readUInt32LE(24)).toBe(16000);
  await expect(field).toHaveText('Sleeve: Манжета');
  await page.getByRole('button', { name: 'raw', exact: true }).click();
  await expect(page.getByText('манжета', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'undo', exact: true }).click();
  await expect(field).toHaveText('Sleeve:');

  // Cancelling in-flight recognition must not insert a late response.
  await mic.click();
  await expect(page.getByText(/^0:01/)).toBeVisible();
  const request = page.waitForRequest('**/api/admin/ai/voice');
  await page.getByRole('button', { name: 'stop dictation' }).click();
  await request;
  await expect(field.locator('.voice-wait')).toHaveAttribute('data-voice-mask', /^[a-zA-Z0-9]{6}$/);
  await expect(field).toHaveText('Sleeve:');
  await expect(page.locator('[data-voice-rec]')).toHaveCount(0);
  const aborted = page.waitForEvent('requestfailed', {
    predicate: (r) => r.url().endsWith('/api/admin/ai/voice'),
  });
  await page.getByRole('button', { name: 'cancel dictation' }).click();
  finish!();
  await aborted;
  await expect(field.locator('.voice-wait')).toHaveCount(0);
  await expect(mic).toBeVisible();
  await expect(field).toHaveText('Sleeve:');
});

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const origin = process.env.LEKALO_URL || 'http://127.0.0.1:4186/lekalo';
const artifacts = process.env.LEKALO_ARTIFACTS || '/private/tmp/lekalo-3d-acceptance';
const fitTimeoutMs = Number(process.env.LEKALO_FIT_TIMEOUT_MS || 600_000);
await mkdir(artifacts, { recursive: true });

const server = process.env.LEKALO_SPAWN_SERVER
  ? spawn('node_modules/.bin/vite', ['--host', '127.0.0.1', '--port', '4186', '--strictPort'], {
      stdio: 'inherit',
    })
  : undefined;
if (server) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch('http://127.0.0.1:4186/');
      if (response.ok) break;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (attempt === 119) throw new Error('Vite did not start.');
  }
}

const browser = await chromium.launch({
  ...(process.env.LEKALO_BROWSER ? { channel: process.env.LEKALO_BROWSER } : {}),
  headless: true,
  args: ['--use-angle=swiftshader', '--disable-gpu-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
const heartbeat = setInterval(() => console.log(`waiting ${new Date().toISOString()}`), 20_000);

const jwtPayload = Buffer.from(
  JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
).toString('base64url');
await page.addInitScript(
  (token) => localStorage.setItem('authToken', token),
  `e30.${jwtPayload}.x`,
);
await page.addInitScript(() => {
  window.__lekaloWorkerCommands = [];
  const send = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (message, transfer) {
    if (message?.type === 'commands' && message.commands instanceof ArrayBuffer) {
      window.__lekaloWorkerCommands.push(
        ...new TextDecoder()
          .decode(message.commands)
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line).type),
      );
    }
    return send.call(this, message, transfer);
  };
});
if (process.env.LEKALO_FAST_ACCEPTANCE === '1') {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, transfer) {
      if (message?.type === 'fit' && message.request instanceof ArrayBuffer) {
        const request = JSON.parse(new TextDecoder().decode(message.request));
        const quickOperations = Object.fromEntries(
          request.seams.map(({ operation }) => [operation, 1]),
        );
        const requestBuffer = new TextEncoder().encode(
          JSON.stringify({
            ...request,
            options: {
              ...request.options,
              sewingFramesPerOperation: 1,
              sewingFramesByOperation: quickOperations,
              drapeFrames: 6,
              iterations: 4,
              maxSubsteps: 4,
            },
          }),
        ).buffer;
        message = {
          ...message,
          request: requestBuffer,
        };
        transfer = [requestBuffer];
      }
      return send.call(this, message, transfer);
    };
  });
}

const button = (name, root = page) =>
  root
    .getByRole('button', { name, exact: typeof name === 'string' })
    .filter({ visible: true })
    .first();
const canvas = page.getByTestId('measurement-watertight-surface-v1-canvas');

async function canvasHash() {
  return createHash('sha256')
    .update(await canvas.screenshot({ timeout: 10_000 }))
    .digest('hex');
}

async function startFrameObserver() {
  await canvas.evaluate((element) => {
    const state = {
      lastAt: performance.now(),
      frame: Number(element.dataset.acceptedClothFrame || -1),
    };
    window.__lekaloFrameObserver = state;
    new MutationObserver(() => {
      const frame = Number(element.dataset.acceptedClothFrame || -1);
      if (frame === state.frame) return;
      state.frame = frame;
      state.lastAt = performance.now();
    }).observe(element, { attributes: true, attributeFilter: ['data-accepted-cloth-frame'] });
  });
}

async function waitForRest() {
  await page.locator('[data-fitting-ready]').waitFor({ timeout: fitTimeoutMs });
  const doneFrame = Number(await canvas.getAttribute('data-accepted-cloth-frame'));
  await page.waitForFunction(
    () =>
      Boolean(
        window.__lekaloFrameObserver &&
          window.__lekaloFrameObserver.frame >= 0 &&
          performance.now() - window.__lekaloFrameObserver.lastAt >= 4_000,
      ),
    undefined,
    { timeout: 180_000, polling: 500 },
  );
  const observed = await page.evaluate(() => ({
    now: performance.now(),
    ...window.__lekaloFrameObserver,
  }));
  return { doneFrame, restFrame: observed.frame, restAt: observed.lastAt };
}

async function measures(name) {
  return page.evaluate(
    (entryName) =>
      performance.getEntriesByName(entryName).map((entry) => ({
        duration: entry.duration,
        detail: entry.detail,
      })),
    name,
  );
}

async function playToRest() {
  await page.evaluate(() => {
    performance.clearMeasures('lekalo-fashioncraft:first-load');
    performance.clearMeasures('lekalo-fashioncraft:fit');
  });
  const startedAt = await page.evaluate(() => performance.now());
  await button('Play').click();
  const frames = await waitForRest();
  const [loads, fits] = await Promise.all([
    measures('lekalo-fashioncraft:first-load'),
    measures('lekalo-fashioncraft:fit'),
  ]);
  return {
    ...frames,
    playToRestMs: frames.restAt - startedAt,
    firstLoad: loads.at(-1),
    fit: fits.at(-1),
  };
}

async function waitForPlay() {
  const play = button('Play');
  await play.waitFor({ timeout: 120_000 });
  for (let second = 0; second < 240; second += 1) {
    if (await play.isEnabled()) return;
    if (second % 20 === 0) {
      const status = (await page.getByRole('main').innerText())
        .split('\n')
        .filter((line) => /prepar|import|seam|error|unavailable/i.test(line))
        .slice(-12);
      console.log('Play disabled:', status.join(' | '));
    }
    await page.waitForTimeout(1_000);
  }
  throw new Error('Play remained disabled.');
}

async function dragVisibleCloth() {
  const bounds = await canvas.boundingBox();
  assert(bounds, '3D canvas is visible');
  for (const relativeY of [0.44, 0.47, 0.41, 0.51, 0.38, 0.55]) {
    for (const relativeX of [0.5, 0.54, 0.46, 0.59, 0.42, 0.64, 0.38]) {
      const point = {
        x: bounds.x + bounds.width * relativeX,
        y: bounds.y + bounds.height * relativeY,
      };
      await page.mouse.move(point.x, point.y);
      const beforeFrame = Number(await canvas.getAttribute('data-accepted-cloth-frame'));
      const beforeHash = await canvasHash();
      await canvas.screenshot({ path: join(artifacts, 'grab-before.png') });
      await page.mouse.down();
      await page.mouse.move(point.x + 8, point.y - 6);
      if ((await canvas.getAttribute('data-cloth-grab-active')) === 'true') {
        let acknowledgedFrame = beforeFrame;
        await page.waitForFunction(
          (before) =>
            Number(
              document.querySelector('canvas[data-accepted-cloth-frame]')?.dataset
                .acceptedClothFrame,
            ) > before,
          beforeFrame,
          { timeout: 60_000 },
        );
        await page
          .getByText('Dragging cloth', { exact: true })
          .filter({ visible: true })
          .first()
          .waitFor({ timeout: 10_000 });
        assert.equal(
          await canvas.evaluate((element) => getComputedStyle(element).cursor),
          'grabbing',
        );
        acknowledgedFrame = Number(await canvas.getAttribute('data-accepted-cloth-frame'));
        for (let step = 1; step <= 6; step += 1) {
          await page.mouse.move(point.x + 8 + step * 7, point.y - 6 - step * 4);
          await page.waitForFunction(
            (previous) =>
              Number(
                document.querySelector('canvas[data-accepted-cloth-frame]')?.dataset
                  .acceptedClothFrame,
              ) > previous,
            acknowledgedFrame,
            { timeout: 60_000 },
          );
          acknowledgedFrame = Number(await canvas.getAttribute('data-accepted-cloth-frame'));
        }
        const afterHash = await canvasHash();
        assert.notEqual(afterHash, beforeHash, 'cloth pixels follow the pointer');
        await canvas.screenshot({ path: join(artifacts, 'grab-after.png') });
        await page.screenshot({ path: join(artifacts, 'product-after-grab.png') });
        await page.mouse.up();
        await page.waitForFunction(
          () =>
            !document.querySelector('canvas[data-accepted-cloth-frame]')?.dataset.clothGrabActive,
          undefined,
          { timeout: 10_000 },
        );
        return {
          beforeFrame,
          afterFrame: Number(await canvas.getAttribute('data-accepted-cloth-frame')),
          commands: await page.evaluate(() => window.__lekaloWorkerCommands.slice()),
        };
      }
      await page.mouse.up();
    }
  }
  throw new Error('No visible simulated cloth triangle could be grabbed.');
}

try {
  await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await button('File actions').waitFor({ timeout: 120_000 });
  await button('File actions').click();
  await button('Open sample shirt').click();
  await button('Fitting').click({ timeout: 120_000 });
  await waitForPlay();
  await canvas.waitFor({ timeout: 120_000 });
  await startFrameObserver();

  const first = await playToRest();
  const firstHash = await canvasHash();
  await page.screenshot({ path: join(artifacts, 'product-after-play.png') });
  const drag = await dragVisibleCloth();

  let edit;
  let second;
  let secondHash;
  if (process.env.LEKALO_SINGLE_ACCEPTANCE !== '1') {
    await button('Initial layout').click();
    const patterns = page.getByRole('list', { name: 'Patterns' });
    await button('Right front', patterns).click();
    const pieceTools = page.getByRole('group', { name: '3D piece tools' });
    if (!(await pieceTools.isVisible())) await button('Arrange pattern pieces').click();
    await button('Move', pieceTools).click();
    const moveX = page.getByRole('spinbutton', { name: 'Move X (mm)', exact: true });
    const previousX = Number(await moveX.inputValue());
    await moveX.fill(String(previousX + 20));
    await page.keyboard.press('Enter');

    second = await playToRest();
    secondHash = await canvasHash();
    assert.notEqual(secondHash, firstHash, 'the 2D piece edit changes the next fit');
    await page.screenshot({ path: join(artifacts, 'product-after-2d-edit-play.png') });
    edit = { piece: 'Right front', moveXFromMm: previousX, moveXToMm: previousX + 20 };
  }

  assert.deepEqual(pageErrors, []);
  console.log(
    JSON.stringify(
      {
        origin,
        artifacts,
        first,
        drag,
        edit,
        second,
        canvasHashes: { first: firstHash, second: secondHash },
      },
      null,
      2,
    ),
  );
} catch (error) {
  await page.screenshot({ path: join(artifacts, 'product-failure.png') }).catch(() => undefined);
  console.error(
    (
      await page
        .getByRole('main')
        .innerText()
        .catch(() => '')
    ).slice(-8_000),
  );
  throw error;
} finally {
  clearInterval(heartbeat);
  await browser.close();
  server?.kill('SIGTERM');
}

import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({
  stdin: {
    contents: "export * from './src/components/managers/whiteboards/model/image';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const m = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`
);
const near = (a, b) =>
  Object.keys(b).forEach((k) =>
    typeof b[k] === 'object'
      ? near(a[k], b[k])
      : assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k}: ${a[k]} != ${b[k]}`),
  );

const item = { x: 100, y: 50, width: 200, height: 100 };
const full = m.fullImage(item);
near(full, item);
// Crop the right half: the window moves, the picture stays.
const half = m.cropTo(m.resizeCrop(item, full, 'w', 100, 0), full);
near(half, { x: 200, width: 100, crop: { x: 0.5, y: 0, width: 0.5, height: 1 } });
near(m.fullImage(half), full);
// The box never leaves the picture and never collapses.
near(m.resizeCrop(item, full, 'e', 500, 0), { width: 200 });
near(m.resizeCrop(item, full, 'nw', 1000, 1000), { width: 16, height: 16 });
// Panning keeps the box covered.
const box = { x: 200, y: 50, width: 100, height: 100 };
near(m.panImage(box, full, 300, 0), { x: 200 });
near(m.panImage(box, full, -300, 0), { x: 100 });
// Zoom 1 is the smallest cover; zoom 2 doubles it about the box centre.
near(m.zoomImage(box, full, 1), { width: 200, height: 100 });
assert.equal(m.imageZoom(box, m.zoomImage(box, full, 2)), 2);
// Ratios fit inside the picture.
near(m.fitRatio(item, full, 1), { x: 150, y: 50, width: 100, height: 100 });
near(m.fitRatio(box, full, 0), { width: 200, height: 100 });
// Four quarter turns come back home; two flips come back home.
let turned = { ...half, imageTurn: 0 };
const once = { ...turned, ...m.turnImage(turned) };
near(once, {
  width: 100,
  height: 100,
  crop: { x: 0, y: 0.5, width: 1, height: 0.5 },
  imageTurn: 1,
});
for (let i = 0; i < 4; i++) turned = { ...turned, ...m.turnImage(turned) };
near(turned, half);
assert.equal(turned.imageTurn, 0);
const flipped = { ...half, ...m.flipImage(half, 'x') };
near(flipped.crop, { x: 0, width: 0.5 });
near({ ...flipped, ...m.flipImage(flipped, 'x') }.crop, half.crop);
// A mirrored picture turned keeps its mirror on the other axis.
assert.equal(m.turnImage({ ...item, flipX: true }).flipY, true);
// Cover crop of a wide picture into a square box keeps the middle.
near(m.coverCrop(1, 2), { x: 0.25, y: 0, width: 0.5, height: 1 });
for (const zoom of [0.1, 0.5, 1, 4]) {
  for (const width of [16, 44, 88, 125, 400]) {
    const frame = { ...item, width };
    const targets = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'].map((handle) =>
      m.cropTarget(frame, handle, zoom),
    );
    for (const a of targets) {
      if (width * zoom >= 88 && frame.height * zoom >= 88)
        near(a, { width: 44 / zoom, height: 44 / zoom });
      for (const b of [
        ...targets,
        { x: frame.x + width / 2, y: frame.y + frame.height / 2, width: 0, height: 0 },
      ]) {
        if (a === b) continue;
        assert.ok(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
        );
      }
    }
  }
}
console.log('whiteboard image ok');

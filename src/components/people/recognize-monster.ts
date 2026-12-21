import { expressions } from './monsters';
import { browPaths, portraitScale } from './pattern-face';
import { fabrics, patternInks, pieces } from './patterns';

// A different browser only gets the exported PNG. Match the cut, fabric and
// expression against our own artwork once per image. Keep unfamiliar images intact.
const cache = new Map<string, number | undefined>();
const palette = [...fabrics, patternInks.ink, patternInks.paper].map((hex) =>
  parseInt(hex.slice(1), 16),
);

function identify(image: HTMLImageElement) {
  if (image.naturalWidth !== 256 || image.naturalHeight !== 256) return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, 256, 256).data;
  const pixel = (x: number, y: number) => (Math.floor(y) * 256 + Math.floor(x)) * 4;
  const rgb = (i: number) => (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
  const counts = palette.map(() => 0);
  let unknown = 0;
  for (let y = 4; y < 256; y += 8)
    for (let x = 4; x < 256; x += 8) {
      const i = pixel(x, y);
      if (pixels[i + 3] !== 255) continue;
      const color = palette.indexOf(rgb(i));
      if (color === -1) {
        if (++unknown > 32) return;
      } else counts[color]++;
    }
  const fabric = counts.indexOf(Math.max(...counts));
  if (
    fabric >= fabrics.length ||
    counts[fabric] < 160 ||
    !counts[fabrics.length] ||
    !counts[fabrics.length + 1]
  )
    return;

  // Allow for subpixel differences at antialiased edges between rendering engines.
  const cut = pieces.findIndex((piece) => {
    ctx.setTransform(2.56, 0, 0, 2.56, 128, 128);
    ctx.rotate((piece.tilt * Math.PI) / 180);
    ctx.translate(-50, -50);
    const path = new Path2D(piece.cut);
    let misses = 0;
    for (let y = 4; y < 256; y += 8)
      for (let x = 4; x < 256; x += 8) {
        const inside = pixels[pixel(x, y) + 3] > 127;
        if (ctx.isPointInPath(path, x + 0.5, y + 0.5) !== inside && ++misses > 12) return false;
      }
    return true;
  });
  if (cut < 0) return;

  // Each preset has a distinct pair of eyebrows. Sample in expression coordinates
  // so the comparison is independent of the piece's tilt and scale.
  const piece = pieces[cut];
  ctx.translate(piece.x, piece.y);
  const scale = portraitScale(piece);
  ctx.scale(scale, scale);
  const matrix = ctx.getTransform();
  ctx.resetTransform();
  ctx.lineWidth = 3.5;
  ctx.lineCap = ctx.lineJoin = 'round';
  const samples: { x: number; y: number; ink: boolean }[] = [];
  for (let y = -23; y <= -11; y++)
    for (let x = -19; x <= 19; x++) {
      const point = matrix.transformPoint({ x, y });
      const i = pixel(point.x, point.y);
      samples.push({ x, y, ink: pixels[i + 3] > 127 && rgb(i) === palette[fabrics.length] });
    }
  const face = expressions.findIndex(({ brows }) => {
    const path = new Path2D(browPaths[brows]);
    let misses = 0;
    for (const { x, y, ink } of samples) {
      if (ctx.isPointInStroke(path, x, y) !== ink && ++misses > 42) return false;
    }
    return true;
  });
  if (face >= 0) return (cut * expressions.length + face) * fabrics.length + fabric;
}

export function recognizeMonster(image: HTMLImageElement) {
  const url = image.currentSrc || image.src;
  if (cache.has(url)) return cache.get(url);
  try {
    const id = identify(image);
    if (cache.size >= 128) cache.clear();
    cache.set(url, id);
    return id;
  } catch {
    // Canvas readback can be disabled. The original picture remains usable.
    return undefined;
  }
}

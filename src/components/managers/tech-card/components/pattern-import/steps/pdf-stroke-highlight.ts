import type { PtMm } from 'lib/pattern-import/types';
import { segNearest } from 'lib/pattern-import/pieces/geom';

/** Highlight only ink connected to the nearest visible pixel within the small sample window. */
export function connectedInk(image: ImageData, x: number, y: number, reach: number) {
  const { width, height, data } = image;
  const ink = (i: number) =>
    data[4 * i + 3] > 0 && Math.min(data[4 * i], data[4 * i + 1], data[4 * i + 2]) < 245;
  let seed = -1,
    best = reach * reach;
  for (let j = Math.max(0, Math.floor(y - reach)); j <= Math.min(height - 1, y + reach); j++) {
    for (let i = Math.max(0, Math.floor(x - reach)); i <= Math.min(width - 1, x + reach); i++) {
      const d = (i - x) ** 2 + (j - y) ** 2,
        k = j * width + i;
      if (d <= best && ink(k)) {
        best = d;
        seed = k;
      }
    }
  }
  if (seed < 0) return;
  const seen = new Uint8Array(width * height),
    queue = [seed];
  seen[seed] = 1;
  for (let j = 0; j < queue.length; j++) {
    const k = queue[j],
      px = k % width,
      py = Math.floor(k / width);
    for (let v = Math.max(0, py - 1); v <= Math.min(height - 1, py + 1); v++)
      for (let u = Math.max(0, px - 1); u <= Math.min(width - 1, px + 1); u++) {
        const n = v * width + u;
        if (!seen[n] && ink(n)) {
          seen[n] = 1;
          queue.push(n);
        }
      }
  }
  let path = '';
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      if (!seen[j * width + i]) continue;
      const start = i;
      while (i + 1 < width && seen[j * width + i + 1]) i++;
      const length = i - start + 1;
      path += `M${start} ${j}h${length}v1h-${length}z`;
    }
  return { path, x: seed % width, y: Math.floor(seed / width) };
}

/** Segment actually drawn by the vector-only preview, cropped around the pointer. */
export function vectorInk(lines: readonly Float32Array[], at: PtMm, reach: number) {
  let best = reach,
    result;
  for (const line of lines)
    for (let i = 2; i < line.length; i += 2) {
      const a = { x: line[i - 2], y: line[i - 1] },
        b = { x: line[i], y: line[i + 1] };
      if (
        at.x < Math.min(a.x, b.x) - best ||
        at.x > Math.max(a.x, b.x) + best ||
        at.y < Math.min(a.y, b.y) - best ||
        at.y > Math.max(a.y, b.y) + best
      )
        continue;
      const hit = segNearest(at, a, b),
        len = Math.hypot(b.x - a.x, b.y - a.y);
      if (!len || hit.d > best) continue;
      const half = (reach * 6) / len,
        from = Math.max(0, hit.u - half),
        to = Math.min(1, hit.u + half);
      const coord = (t: number) => `${a.x + (b.x - a.x) * t} ${-a.y - (b.y - a.y) * t}`;
      best = hit.d;
      result = { path: `M${coord(from)}L${coord(to)}`, at: hit.q };
    }
  return result;
}

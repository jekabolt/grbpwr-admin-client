import { JpegImage } from 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs';
import { compress, type Rendition } from './picture-codec';

export async function renderJpegPreviews(bytes: ArrayBuffer, sizes: number[]) {
  const jpeg = new JpegImage();
  jpeg.parse(new Uint8Array(bytes));
  const longest = Math.max(jpeg.width, jpeg.height);
  // Sample above the output resolution so the final canvas pass filters
  // fine lines. Never materialize a full camera-sized RGBA buffer.
  const scale = Math.min(1, Math.min(2048, Math.max(...sizes) * 4) / longest);
  const width = Math.max(1, Math.round(jpeg.width * scale));
  const height = Math.max(1, Math.round(jpeg.height * scale));
  const pixels = jpeg.getData({ width, height, forceRGBA: true });
  const sample = new OffscreenCanvas(width, height);
  const output = new OffscreenCanvas(1, 1);
  try {
    const raw = sample.getContext('2d');
    const ctx = output.getContext('2d');
    if (!raw || !ctx) throw Error('Image canvas unavailable');
    raw.putImageData(new ImageData(pixels, width, height), 0, 0);
    const results: Rendition[] = [];
    for (const size of sizes) {
      const ratio = Math.min(1, size / longest);
      const w = Math.max(1, Math.round(jpeg.width * ratio)),
        h = Math.max(1, Math.round(jpeg.height * ratio));
      output.width = w;
      output.height = h;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sample, 0, 0, w, h);
      results.push({ size, width: w, height: h, blob: await compress(output, true) });
    }
    return results;
  } finally {
    sample.width = sample.height = output.width = output.height = 0;
  }
}

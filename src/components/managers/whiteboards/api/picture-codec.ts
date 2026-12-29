export type PackedPicture = { buffer: ArrayBuffer; type: string; size: number };

export function pictureBlob(source: Blob | PackedPicture) {
  return 'buffer' in source ? new Blob([source.buffer], { type: source.type }) : source;
}

type Surface = HTMLCanvasElement | OffscreenCanvas;
export type Rendition = { size: number; width: number; height: number; blob: Blob };

function surface(width: number, height: number): Surface {
  const canvas =
    typeof document === 'undefined'
      ? new OffscreenCanvas(width, height)
      : document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function encode(canvas: Surface, type: string): Promise<Blob> {
  const quality = 0.88;
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Image encoding failed'))),
      type,
      quality,
    ),
  );
}

let webp: Promise<boolean> | undefined;
async function supportsWebp() {
  const test = surface(1, 1);
  try {
    return (await encode(test, 'image/webp')).type === 'image/webp';
  } catch {
    return false;
  } finally {
    test.width = test.height = 0;
  }
}

// Safari may return PNG when asked for WebP. Never discard alpha, even if
// only a single pixel is transparent. Read in strips to bound temporary memory.
function opaque(canvas: Surface) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  for (let y = 0; y < canvas.height; y += 64) {
    const { data } = ctx.getImageData(0, y, canvas.width, Math.min(64, canvas.height - y));
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  }
  return true;
}

export async function compress(canvas: Surface, jpeg = false) {
  if (await (webp ??= supportsWebp())) return encode(canvas, 'image/webp');
  return encode(canvas, jpeg || opaque(canvas) ? 'image/jpeg' : 'image/png');
}

// The decoder applies EXIF orientation. Request just one dimension to keep
// the aspect ratio even when it swaps the axes. Only downsample JPEGs
// whose shorter edge is already at least the requested width.
export function jpegCanShrink(header: DataView, width: number) {
  if (header.byteLength < 4 || header.getUint16(0) !== 0xffd8) return false;
  for (let i = 2; i + 4 <= header.byteLength; ) {
    if (header.getUint8(i++) !== 0xff) break;
    const marker = header.getUint8(i++);
    if (marker === 0xda || marker === 0xd9) break;
    const length = header.getUint16(i);
    if (length < 2 || i + length > header.byteLength) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 8) break;
      const w = header.getUint16(i + 5),
        h = header.getUint16(i + 3);
      return Math.min(w, h) >= width && Math.max(w, h) > width;
    }
    i += length;
  }
  return false;
}

async function decode(source: Blob, width: number) {
  if (source.type === 'image/jpeg' && width <= 1024 && source.size >= 256 * 1024) {
    const header = new DataView(await source.slice(0, 128 * 1024).arrayBuffer());
    if (jpegCanShrink(header, width)) {
      try {
        return {
          bitmap: await createImageBitmap(source, { resizeWidth: width, resizeQuality: 'high' }),
          resized: true,
        };
      } catch {
        // Older engines may support only the default decode.
      }
    }
  }
  return { bitmap: await createImageBitmap(source), resized: false };
}

// All requested sizes share the same decode. Imported photos use a 1600px
// master. Existing masters stay byte-for-byte unchanged in IndexedDB.
export async function renderPictures(source: Blob, sizes: number[]): Promise<Rendition[]> {
  const { bitmap, resized } = await decode(source, Math.max(...sizes));
  try {
    const out: Rendition[] = [];
    for (const size of sizes) {
      const ratio = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * ratio));
      const height = Math.max(1, Math.round(bitmap.height * ratio));
      if (
        !resized &&
        ratio === 1 &&
        !sizes.includes(1600) &&
        (source.type !== 'image/png' || source.size < 256 * 1024)
      ) {
        out.push({ size, width, height, blob: source });
        continue;
      }
      const canvas = surface(width, height);
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Image canvas unavailable');
        ctx.drawImage(bitmap, 0, 0, width, height);
        out.push({
          size,
          width,
          height,
          blob: await compress(canvas, source.type === 'image/jpeg'),
        });
      } finally {
        canvas.width = canvas.height = 0;
      }
    }
    return out;
  } finally {
    bitmap.close();
  }
}

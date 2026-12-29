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

async function compress(canvas: Surface, jpeg = false) {
  if (await (webp ??= supportsWebp())) return encode(canvas, 'image/webp');
  return encode(canvas, jpeg || opaque(canvas) ? 'image/jpeg' : 'image/png');
}

// All requested sizes share the same decode. Imported photos use a 1600px
// master. Existing masters stay byte-for-byte unchanged in IndexedDB.
export async function renderPictures(source: Blob, sizes: number[]): Promise<Rendition[]> {
  const bitmap = await createImageBitmap(source);
  try {
    const out: Rendition[] = [];
    for (const size of sizes) {
      const ratio = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * ratio));
      const height = Math.max(1, Math.round(bitmap.height * ratio));
      if (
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

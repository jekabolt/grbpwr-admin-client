/*
 * ═══ КОДЕК — ПО ТОМУ, ЧТО ДВИЖОК ЗАПИСАЛ, А НЕ ПО ТОМУ, ЧТО У НЕГО ПРОСИЛИ ════════════════════
 *
 * Safari не умеет писать WebP из канваса: `toDataURL('image/webp')` молча отдаёт PNG. Старый
 * снимок 4656×5820 (WebP в бакете) после поворота уезжал PNG'ом ~33 МБ при потолке загрузки
 * 28 МиБ — и поворот в Safari кончался отказом загрузки. Проверка веса смотрела на ЗАПРОШЕННЫЙ
 * формат («webp — значит уже сжато») и перевеса не видела.
 *
 * Здесь: вес считается у того, что реально записано; не влезло — сперва WebP (альфа остаётся;
 * только там, где движок его пишет), потом JPEG — и только для непрозрачной картинки, потому что
 * JPEG и есть то, что прозрачность убивает. Не влезло ничего — отдаётся первая запись как есть,
 * и отказ приходит с загрузки тем же словом, что и раньше.
 */

/** The MIME a `data:` url really carries. */
export function dataUrlFormat(dataUrl: string): string | undefined {
  return /^data:([a-z]+\/[a-z0-9.+-]+)[;,]/i.exec(dataUrl)?.[1]?.toLowerCase();
}

/** Bytes inside a base64 `data:` url (4 chars per 3 bytes). */
export function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.split('base64,')[1] ?? '';
  return Math.floor((base64.length * 3) / 4);
}

/* КАЧЕСТВО WEBP 0.92: на 16 Мпикс 1.0 даёт 22 МБ против 4 МБ у 0.92, а артефактов ещё не видно. */
export const WEBP_QUALITY = 0.92;
const JPEG_QUALITY = 0.92;

const qualityOf = (type: string) =>
  type === 'image/webp' ? WEBP_QUALITY : type === 'image/jpeg' ? JPEG_QUALITY : undefined;

/**
 * Encode with `encode` (a canvas `toDataURL`), staying under `limit` bytes where a codec allows.
 * `hasAlpha` is asked only when JPEG is the last resort.
 */
export function encodeWithinLimit(
  encode: (type: string, quality?: number) => string,
  wanted: string,
  hasAlpha: () => boolean,
  limit: number,
): string {
  const first = encode(wanted, wanted === 'image/jpeg' ? 0.95 : qualityOf(wanted));
  const wrote = dataUrlFormat(first);
  // Safari writes no webp: asked for it, it silently hands back a lossless PNG — a 3024² photo is
  // ~19 MB of base64 against ~5 MB as JPEG, and an upload that heavy dies at the DO edge with 408
  // (prod, rotate). Under the limit is not enough then: an opaque picture goes JPEG.
  if (wanted === 'image/webp' && wrote !== wanted && !hasAlpha()) {
    const jpeg = encode('image/jpeg', JPEG_QUALITY);
    if (dataUrlFormat(jpeg) === 'image/jpeg' && dataUrlBytes(jpeg) <= limit) return jpeg;
  }
  if (dataUrlBytes(first) <= limit) return first;

  const fits = (type: string) => {
    const out = encode(type, qualityOf(type));
    return dataUrlFormat(out) === type && dataUrlBytes(out) <= limit ? out : undefined;
  };
  // WebP keeps alpha; asked again only if neither the request nor the write already was WebP.
  const asWebp = wanted !== 'image/webp' && wrote !== 'image/webp' ? fits('image/webp') : undefined;
  if (asWebp) return asWebp;
  const asJpeg = wrote !== 'image/jpeg' && !hasAlpha() ? fits('image/jpeg') : undefined;
  return asJpeg ?? first;
}

/** Board previews are bounded. For large crop originals sample a small copy as before. */
export function canvasHasAlpha(canvas: HTMLCanvasElement): boolean {
  if (Math.max(canvas.width, canvas.height) <= 1600) {
    const ctx = canvas.getContext('2d');
    return !ctx || hasTransparentPixel(ctx, canvas.width, canvas.height);
  }
  const k = Math.min(1, 256 / Math.max(canvas.width, canvas.height));
  const probe = document.createElement('canvas');
  probe.width = Math.max(1, Math.round(canvas.width * k));
  probe.height = Math.max(1, Math.round(canvas.height * k));
  const ctx = probe.getContext('2d');
  if (!ctx) return true;
  ctx.drawImage(canvas, 0, 0, probe.width, probe.height);
  return hasTransparentPixel(ctx, probe.width, probe.height);
}

/** Use strips so even a one-pixel transparent line survives without a second full-size bitmap. */
function hasTransparentPixel(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const rows = 128;
  for (let y = 0; y < height; y += rows) {
    const { data } = ctx.getImageData(0, y, width, Math.min(rows, height - y));
    for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  }
  return false;
}

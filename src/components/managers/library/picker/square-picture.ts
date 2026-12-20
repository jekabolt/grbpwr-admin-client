import type { AccessLevel, LibraryItem, LibraryKind } from 'api/proto-http/admin';
import { isGoodLogo, LOGO_MAX_BYTES, type PickedLogo, toBase64 } from 'components/auth/logo';
import { SECTION } from 'constants/routes';
import type { HostKind } from 'lib/host';
import { FEATURE, type FeatureGate } from 'lib/workspace/features';
import type { UploadAs } from '../upload/route';

// A library picture on its way into a picture square (the team logo, an avatar). The server
// keeps its contract: PNG / JPEG of at most 1 MB (W-spec §4, `bad_logo`). A picture that already
// passes keeps its own bytes; anything else (webp, a big photo) is redrawn on a canvas — PNG,
// and JPEG on white when the PNG does not fit.

/**
 * Which way a new file of a picture square goes into the library; null — the plain file. The
 * library door needs a team address and the library's own right (the `library` nav item: files or
 * media, read) plus a right to upload into it; a person who may only look keeps the plain file.
 */
export function pictureDoorOf(
  hostKind: HostKind,
  on: (gate: FeatureGate) => boolean,
  can: (section: readonly string[] | string, level: AccessLevel) => boolean,
): UploadAs | null {
  if (hostKind !== 'team') return null;
  if (!on([FEATURE.files, FEATURE.media])) return null;
  if (!can([SECTION.files, SECTION.media], 'ACCESS_LEVEL_READ')) return null;
  // A picture square wants the public media doors, as every picture slot does; a person with the
  // files right only keeps the picture as a private file of the library.
  if (on(FEATURE.media) && can(SECTION.media, 'ACCESS_LEVEL_WRITE')) return 'auto';
  if (on(FEATURE.files) && can(SECTION.files, 'ACCESS_LEVEL_WRITE')) return 'document';
  return null;
}

/** The rows a square lists: raster pictures only (an svg, a pattern or a 3D model is no logo). */
export const SQUARE_PICTURE_KINDS: LibraryKind[] = ['LIBRARY_KIND_IMAGE'];

/** The longest side a redrawn picture keeps; smaller steps follow when 1 MB is not met. */
export const SQUARE_SIDES = [1024, 768, 512, 256] as const;

/** The bytes to read for a row: the full size first (paper prints the logo), then smaller. */
export function pictureUrlOf(item: LibraryItem | undefined): string {
  const m = item?.media?.media;
  if (m) return m.fullSize?.mediaUrl || m.compressed?.mediaUrl || m.thumbnail?.mediaUrl || '';
  const f = item?.file;
  return f?.url || f?.downloadUrl || '';
}

/** w × h fitted inside side × side, never upscaled, never below 1 px. */
export function fitInside(w: number, h: number, side: number): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: side, h: side };
  const k = Math.min(1, side / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

function sniffType(bytes: Uint8Array): string {
  return bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
}

function picked(bytes: Uint8Array): PickedLogo {
  return {
    base64: toBase64(bytes),
    preview: URL.createObjectURL(new Blob([bytes as BlobPart], { type: sniffType(bytes) })),
  };
}

type Decoded = { source: CanvasImageSource; w: number; h: number; done: () => void };

async function decode(blob: Blob): Promise<Decoded | null> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
  return {
    source: img,
    w: img.naturalWidth,
    h: img.naturalHeight,
    done: () => URL.revokeObjectURL(url),
  };
}

function draw(
  pic: Decoded,
  w: number,
  h: number,
  type: 'image/png' | 'image/jpeg',
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  if (type === 'image/jpeg') {
    // JPEG has no alpha: a transparent logo would turn black.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic.source, 0, 0, w, h);
  return new Promise((resolve) => canvas.toBlob(resolve, type, 0.9));
}

async function bytesOf(blob: Blob | null): Promise<Uint8Array | null> {
  if (!blob) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return isGoodLogo(bytes) ? bytes : null;
}

/** A picture's bytes as the square sends them; null when the browser cannot draw it in 1 MB. */
export async function toSquarePicture(blob: Blob): Promise<PickedLogo | null> {
  if (blob.size <= LOGO_MAX_BYTES) {
    const own = new Uint8Array(await blob.arrayBuffer());
    if (isGoodLogo(own)) return picked(own);
  }
  const pic = await decode(blob);
  if (!pic) return null;
  try {
    for (const side of SQUARE_SIDES) {
      const { w, h } = fitInside(pic.w, pic.h, side);
      const png = await bytesOf(await draw(pic, w, h, 'image/png'));
      if (png) return picked(png);
      const jpeg = await bytesOf(await draw(pic, w, h, 'image/jpeg'));
      if (jpeg) return picked(jpeg);
    }
    return null;
  } finally {
    pic.done();
  }
}

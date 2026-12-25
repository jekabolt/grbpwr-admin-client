import { useEffect, useState } from 'react';

import { fetchMediaBlob } from './media-blob';

// Opening a stored file in the browser (new tab, in-page viewer, download) without handing the
// browser its bare url: a private team file answers 403 to that (pattern urls are never signed,
// since seals and sidecars bind them). The bytes come through fetchMediaBlob (direct → proxy).

/** Kept alive long enough for a PDF viewer tab to finish reading it. */
const REVOKE_AFTER_MS = 5 * 60_000;

const OCTET_STREAM = 'application/octet-stream';
const SNIFF_BYTES = 512;

export type NavigableMediaType =
  | 'application/pdf'
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'
  | 'image/avif';

function hasBytes(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
  return (
    bytes.length >= offset + expected.length &&
    expected.every((byte, index) => bytes[offset + index] === byte)
  );
}

function hasAscii(bytes: Uint8Array, offset: number, expected: string): boolean {
  return hasBytes(
    bytes,
    offset,
    Array.from(expected, (character) => character.charCodeAt(0)),
  );
}

/** Passive document/image formats accepted for a navigable same-origin blob URL. */
export function navigableMediaType(bytes: Uint8Array): NavigableMediaType | null {
  if (hasAscii(bytes, 0, '%PDF-')) return 'application/pdf';
  if (hasBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (hasBytes(bytes, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (hasAscii(bytes, 0, 'RIFF') && hasAscii(bytes, 8, 'WEBP')) return 'image/webp';
  if (hasAscii(bytes, 0, 'GIF87a') || hasAscii(bytes, 0, 'GIF89a')) return 'image/gif';

  if (hasAscii(bytes, 4, 'ftyp')) {
    const declaredSize = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
    const boxEnd = Math.min(bytes.length, declaredSize >= 12 ? declaredSize : bytes.length);
    for (let offset = 8; offset + 4 <= boxEnd; offset += 4) {
      if (hasAscii(bytes, offset, 'avif') || hasAscii(bytes, offset, 'avis')) {
        return 'image/avif';
      }
    }
  }

  return null;
}

/** Ignores upstream MIME and assigns a type derived only from leading magic bytes. */
export async function typedMediaBlob(blob: Blob): Promise<Blob> {
  const header = new Uint8Array(await blob.slice(0, SNIFF_BYTES).arrayBuffer());
  const type = navigableMediaType(header) ?? OCTET_STREAM;
  return blob.type === type ? blob : new Blob([blob], { type });
}

export async function mediaObjectUrl(url: string, signal?: AbortSignal): Promise<string> {
  const blob = await typedMediaBlob(await fetchMediaBlob(url, signal));
  if (blob.type === OCTET_STREAM) throw new Error('media type is download-only');
  return URL.createObjectURL(blob);
}

async function downloadableObject(url: string, signal?: AbortSignal) {
  const blob = await typedMediaBlob(await fetchMediaBlob(url, signal));
  return { blob, href: URL.createObjectURL(blob) };
}

function fileNameOf(url: string): string {
  try {
    const name = new URL(url).pathname.split('/').filter(Boolean).pop();
    return name ? decodeURIComponent(name) : 'download';
  } catch {
    return 'download';
  }
}

function startDownload(href: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Opens the file in a new tab. The tab opens synchronously so the click still counts as a gesture. */
export async function openMediaInNewTab(url: string): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const { blob, href } = await downloadableObject(url);
    setTimeout(() => URL.revokeObjectURL(href), REVOKE_AFTER_MS);
    if (blob.type === OCTET_STREAM) {
      tab?.close();
      startDownload(href, fileNameOf(url));
      return;
    }
    if (tab) {
      tab.location.replace(href);
    } else {
      window.open(href, '_blank', 'noopener');
    }
  } catch (e) {
    tab?.close();
    throw e;
  }
}

/** Saves the file under `fileName`. */
export async function downloadMedia(url: string, fileName: string): Promise<void> {
  const { href } = await downloadableObject(url);
  startDownload(href, fileName);
  setTimeout(() => URL.revokeObjectURL(href), REVOKE_AFTER_MS);
}

/** A blob url of the file for an in-page viewer; null while loading, `failed` on an error. */
export function useMediaObjectUrl(url: string | null | undefined): {
  src: string | null;
  failed: boolean;
} {
  const [state, setState] = useState<{ src: string | null; failed: boolean }>({
    src: null,
    failed: false,
  });
  useEffect(() => {
    setState({ src: null, failed: false });
    if (!url) return;
    const controller = new AbortController();
    let made: string | null = null;
    mediaObjectUrl(url, controller.signal).then(
      (href) => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(href);
          return;
        }
        made = href;
        setState({ src: href, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setState({ src: null, failed: true });
      },
    );
    return () => {
      controller.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  return state;
}

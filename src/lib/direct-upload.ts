/**
 * Bytes straight to the bucket (DO Spaces), not through the API.
 *
 * Real Safari 26 stalls large POSTs to the API (the edge answers 408), so a large upload goes in
 * three steps: `presign` asks the API for a signed PUT address, `putToBucket` sends the bytes to
 * Spaces, `complete` tells the API the object is there and gets the same answer the old upload
 * gave. The PUT is idempotent (same key, same bytes), so it is the one step that is sent once
 * more when the network eats it. Presign and complete are small JSON calls and never repeated.
 *
 * When the API has no presign route yet, or the bucket refuses the browser (CORS), the caller
 * gets `DirectUnavailable` before anything was recorded and falls back to the old upload.
 */
import { blockedRequest, noteAuthStatus, requestHeaders } from 'api/session';

export type DirectKind = 'library' | 'content' | 'archive';

/** Above this a body takes the direct road; below it one small POST is fine everywhere. */
export const DIRECT_MIN_BYTES = 256 * 1024;

/** How long the PUT may go without moving a byte before it counts as dropped. */
const STALL_MS = 120_000;

export interface Ticket {
  url: string;
  headers: Record<string, string>;
  token: string;
}

/** The direct road is closed (no route, bucket refuses the origin): use the old upload. */
export class DirectUnavailable extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'DirectUnavailable';
  }
}

/** A refusal with the server's status; 0 = no answer came back. */
export class DirectError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'DirectError';
    this.status = status;
  }
}

function apiUrl(path: string): string {
  const base = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');
  return `${base}${path}`;
}

async function refusal(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text) as Record<string, unknown>;
      const msg = ['error', 'message', 'detail']
        .map((k) => json[k])
        .find((v) => typeof v === 'string');
      if (msg) return msg as string;
    } catch {
      /* not json */
    }
    if (text && text.length < 200) return text;
  } catch {
    /* no body */
  }
  return `upload failed (${res.status})`;
}

async function postJson<T>(path: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  const headers = requestHeaders();
  if (!headers) return blockedRequest;
  try {
    res = await fetch(apiUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new DirectError(0, 'connection dropped');
  }
  noteAuthStatus(res.status, headers['Grpc-Metadata-Authorization'] ?? '');
  if (!res.ok) throw new DirectError(res.status, await refusal(res));
  return (await res.json()) as T;
}

/** A signed PUT address for one object. 404/405/501/503: this API has no direct road (or it is not configured). */
export async function presign(
  kind: DirectKind,
  file: { name: string; type: string; size: number },
  signal?: AbortSignal,
): Promise<Ticket> {
  try {
    const t = await postJson<Partial<Ticket>>(
      '/api/uploads/presign',
      {
        kind,
        file_name: file.name,
        content_type: file.type || 'application/octet-stream',
        size: file.size,
      },
      signal,
    );
    if (!t.url || !t.token) throw new DirectUnavailable('presign gave no address');
    return { url: t.url, token: t.token, headers: t.headers ?? {} };
  } catch (e) {
    if (e instanceof DirectError && [404, 405, 501, 503].includes(e.status)) {
      throw new DirectUnavailable(`presign ${e.status}`);
    }
    throw e;
  }
}

type PutResult = { ok: true } | { ok: false; status: number; moved: boolean; aborted: boolean };

function putOnce(
  ticket: Ticket,
  body: Blob,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<PutResult> {
  if (!requestHeaders()) return blockedRequest;
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', ticket.url, true);
    Object.entries(ticket.headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    let moved = false;
    let stall: ReturnType<typeof setTimeout> | null = null;
    const disarm = () => {
      if (stall) clearTimeout(stall);
      stall = null;
    };
    const arm = () => {
      disarm();
      stall = setTimeout(() => xhr.abort(), STALL_MS);
    };
    xhr.upload.onprogress = (e) => {
      arm();
      if (e.loaded > 0) moved = true;
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.upload.onloadend = disarm;
    const lost = () => {
      disarm();
      resolve({ ok: false, status: 0, moved, aborted: !!signal?.aborted });
    };
    xhr.onload = () => {
      disarm();
      if (xhr.status >= 200 && xhr.status < 300) resolve({ ok: true });
      else resolve({ ok: false, status: xhr.status, moved, aborted: false });
    };
    xhr.onerror = lost;
    xhr.ontimeout = lost;
    xhr.onabort = lost;
    if (signal?.aborted) return lost();
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    arm();
    xhr.send(body);
  });
}

/**
 * The bytes to the bucket. Dropped with no answer → sent once more (a PUT of the same key is
 * idempotent). Dropped twice before a single byte moved → the bucket refuses this origin (CORS):
 * `DirectUnavailable`, so the caller takes the old road.
 */
export async function putToBucket(
  ticket: Ticket,
  body: Blob,
  {
    onProgress = () => {},
    signal,
  }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<void> {
  let movedEver = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const r = await putOnce(ticket, body, onProgress, signal);
    if (r.ok) return;
    if (r.aborted) throw new DirectError(0, 'aborted');
    if (r.status) throw new DirectError(r.status, `bucket refused (${r.status})`);
    movedEver ||= r.moved;
  }
  if (!movedEver) throw new DirectUnavailable('bucket unreachable');
  throw new DirectError(0, 'connection dropped');
}

/** Tells the API the object is in the bucket. Never repeated here. */
export function complete<T>(path: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  return postJson<T>(path, payload, signal);
}

/** A data: URL as a Blob (the content-image callers hold one). */
export function dataUrlBlob(dataUrl: string): Blob | null {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) return null;
  const type = m[1] || 'application/octet-stream';
  if (!m[2]) return new Blob([decodeURIComponent(m[3])], { type });
  const bin = atob(m[3]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** A Blob as base64 without the data: prefix. */
export async function blobBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) {
    bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

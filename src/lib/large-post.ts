/**
 * Large POST bodies (library upload, content image, archive import) and real Safari 26.
 *
 * After the page sits idle, Safari can put a big POST on a connection that is already dead (HTTP/3
 * or keep-alive): 0 bytes leave, the DO edge answers 408 after ~15 s, the console says «network
 * connection was lost». Safari retries a GET on its own, never a POST. So, for a large body:
 *   1. after an idle page, a cheap GET first, so the POST rides a live connection;
 *   2. when the attempt dies at the network level with no answer, one more attempt — never more,
 *      and never after the person cancelled.
 * A server answer (any status) is never retried here.
 */

/** Below this the body leaves in one packet burst; the stall is a large-body problem. */
export const LARGE_BODY_BYTES = 256 * 1024;
/** Quiet this long and the next large POST warms the connection first. */
export const IDLE_MS = 20_000;
/** The warm-up never holds the upload longer than this. */
export const WARM_TIMEOUT_MS = 3_000;

let lastTraffic = 0;

/** Any request to the API that got an answer: the connection is warm. */
export function noteTraffic(now: number = Date.now()): void {
  lastTraffic = now;
}

/** Test seam: forget the last traffic. */
export function resetTraffic(): void {
  lastTraffic = 0;
}

/** fetch rejects with a TypeError when no answer came back; a cancel is an AbortError instead. */
export function fetchLost(e: unknown): boolean {
  return e instanceof TypeError;
}

function apiBase(): string {
  return (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');
}

/** A cheap GET to the API host. Opaque (no-cors): only the connection matters, not the answer. */
export function warmApiConnection(): Promise<unknown> {
  return fetch(`${apiBase()}/statusz`, { mode: 'no-cors', cache: 'no-store' });
}

interface LargePostOptions {
  /** True when the error means «no answer came back» (not a server status, not a cancel). */
  isLost: (e: unknown) => boolean;
  signal?: AbortSignal;
  warm?: () => Promise<unknown>;
  now?: () => number;
}

/** One large POST: warm after idle, then the attempt, and once more if the network ate it. */
export async function sendLargePost<T>(
  size: number,
  attempt: () => Promise<T>,
  { isLost, signal, warm = warmApiConnection, now = Date.now }: LargePostOptions,
): Promise<T> {
  if (size >= LARGE_BODY_BYTES && now() - lastTraffic >= IDLE_MS) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        warm(),
        new Promise((resolve) => {
          timer = setTimeout(resolve, WARM_TIMEOUT_MS);
        }),
      ]);
    } catch {
      /* the warm-up is a courtesy: its failure says nothing about the upload */
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    const result = await attempt();
    noteTraffic(now());
    return result;
  } catch (e) {
    if (signal?.aborted || !isLost(e)) throw e;
  }
  const result = await attempt();
  noteTraffic(now());
  return result;
}

import { wsLocal, wsSession } from 'lib/workspace/storage';
import type { BoardObject } from '../model/objects';

// Avoid scanning other boards on every visit. Invalidate only when a file
// could have become unreachable, never for a plain text or camera edit.
const cleanKey = 'whiteboard-media-clean:v1';
export function scheduleSweep() {
  try {
    wsLocal.removeItem(cleanKey);
  } catch {
    // Cleanup is optional when storage is unavailable.
  }
}

const pinPrefix = 'whiteboard-media-draft:';
export const imageKey = /^wb-image:[0-9a-f-]{36}$/;

// Session storage is private to one tab. Publish just the image keys, never
// the draft text, so a different tab can protect a suspended draft too.
export function pinDraft(key: string, objects?: BoardObject[]) {
  const marker = 'media-pin:' + key;
  try {
    const pinned = wsSession.getItem(marker);
    if (pinned) scheduleSweep();
    const refs = objects?.flatMap((o) =>
      o.imageSrc && imageKey.test(o.imageSrc) ? [o.imageSrc] : [],
    );
    if (refs?.length) {
      const pin = pinned ?? crypto.randomUUID();
      wsSession.setItem(marker, pin);
      wsLocal.setItem(pinPrefix + pin, JSON.stringify([...new Set(refs)]));
    } else if (pinned) {
      wsLocal.removeItem(pinPrefix + pinned);
      wsSession.removeItem(marker);
    }
  } catch {
    // A full local store must never prevent the session copy from being written.
  }
}

function collect(db: IDBDatabase) {
  return new Promise<void>((resolve, reject) => {
    const live = new Set<string>();
    const retain = (raw: string | null) =>
      raw?.match(/wb-image:[0-9a-f-]{36}/g)?.forEach((key) => live.add(key));
    retain(wsLocal.getItem('whiteboards:v1'));
    for (const key of wsSession.keys('whiteboard-draft:')) retain(wsSession.getItem(key));
    for (const key of wsLocal.keys(pinPrefix)) retain(wsLocal.getItem(key));
    const tx = db.transaction(['media', 'objects'], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const media = tx.objectStore('media');
    const objects = tx.objectStore('objects');
    const keys = media.getAllKeys();
    // Scan metadata in bounded batches. Never read or decode image bytes.
    // References and deletes share one transaction, including archived boards.
    function scan(range?: IDBKeyRange) {
      const batch = 512;
      const ids = objects.getAllKeys(range, batch);
      const rows = objects.getAll(range, batch);
      rows.onsuccess = () => {
        for (const o of rows.result) if (o.imageSrc) live.add(o.imageSrc);
        if (ids.result.length === batch) {
          scan(IDBKeyRange.lowerBound(ids.result[batch - 1], true));
          return;
        }
        for (const key of keys.result) {
          const src = Array.isArray(key) ? key[0] : key;
          if (typeof src === 'string' && imageKey.test(src) && !live.has(src)) media.delete(key);
        }
      };
    }
    keys.onsuccess = () => {
      if (keys.result.length) scan();
    };
  });
}

// Undo, clipboard and pending imports can reference images outside the
// persisted document. Sweep only before the first live editor starts.
// Other tabs take shared locks without waiting for this tab to close.
export async function protectMedia(db: IDBDatabase) {
  if (typeof navigator === 'undefined' || !navigator.locks) return;
  const name = db.name + ':media';
  await navigator.locks
    .request(name, { ifAvailable: true }, async (lock) => {
      if (!lock || wsLocal.getItem(cleanKey)) return;
      await collect(db);
      wsLocal.setItem(cleanKey, '1');
    })
    .catch(() => {
      /* Cleanup is opportunistic. */
    });
  await new Promise<void>((ready) => {
    void navigator.locks
      .request(name, { mode: 'shared' }, () => {
        ready();
        // The browser releases the lock on document destruction, even on a crash.
        return new Promise<void>(() => {});
      })
      .catch(() => ready());
  });
}

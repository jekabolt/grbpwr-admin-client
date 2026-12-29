import { useEffect, useState } from 'react';
import { usePicturesVisible } from './use-picture-levels';
import { imageKey, loadPicture } from '../api/media';

type Listener = (url: string) => void;
type Entry = {
  key: string;
  size: number;
  hint: number;
  listeners: Set<Listener>;
  url?: string;
  controller: AbortController;
  failures: number;
};
const entries = new Map<string, Entry>();
const queue = new Set<Entry>();
let running = 0;
function pump() {
  while (!document.hidden && running < 3 && queue.size) {
    const job = queue.values().next().value!;
    queue.delete(job);
    running++;
    const signal = job.controller.signal;
    void loadPicture(job.key, job.size, signal, job.hint)
      .then((blob) => {
        if (!blob || signal.aborted) return;
        job.url = URL.createObjectURL(blob);
        job.listeners.forEach((show) => show(job.url!));
      })
      .catch(() => {
        if (signal.aborted) return;
        if (++job.failures <= 2) {
          // A transient transaction abort must not strand all subscribers
          // behind a blank thumbnail. Release this queue slot while waiting.
          window.setTimeout(() => {
            if (signal.aborted) return;
            queue.add(job);
            pump();
          }, 120 * job.failures);
        } else job.listeners.forEach((show) => show(''));
      })
      .finally(() => {
        running--;
        pump();
      });
  }
}

// Deduplicate copies and crop overlays. Releasing the last painted instance
// cancels work still in the queue and lets WebKit discard the decoded bitmap.
function subscribe(key: string, size: number, show: Listener, hint = size) {
  const id = key + '/' + size;
  let job = entries.get(id);
  if (!job) {
    job = { key, size, hint, failures: 0, controller: new AbortController(), listeners: new Set() };
    entries.set(id, job);
    queue.add(job);
  }
  const entry = job;
  entry.listeners.add(show);
  if (entry.url) show(entry.url);
  pump();
  return () => {
    entry.listeners.delete(show);
    if (entry.listeners.size) return;
    queue.delete(entry);
    entries.delete(id);
    entry.controller.abort();
    if (entry.url) URL.revokeObjectURL(entry.url);
  };
}

export function usePicture(source: string | undefined, level: number) {
  const src = usePicturesVisible() ? source : undefined;
  const [thumb, setThumb] = useState<{ src: string; url: string }>();
  const [detail, setDetail] = useState<{ src: string; level: number; url: string }>();
  const [initial] = useState(level);
  useEffect(() => {
    if (!src || !imageKey.test(src)) return;
    const stop = subscribe(src, 128, (url) => setThumb({ src, url }), initial);
    return () => {
      stop();
      setThumb(undefined);
    };
  }, [src, initial]);
  const ready = thumb?.src === src;
  useEffect(() => {
    if (!ready || !src || !imageKey.test(src) || level === 128) return;
    // Do not fetch a larger copy for every intermediate pinch level.
    let release: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      release = subscribe(src, level, (url) => setDetail({ src, level, url }));
    }, 100);
    return () => {
      clearTimeout(timer);
      release?.();
      setDetail(undefined);
    };
  }, [src, level, ready]);
  if (!src || !imageKey.test(src)) return src;
  if (detail?.src === src && detail.level === level && detail.url) return detail.url;
  return thumb?.src === src ? thumb.url : undefined;
}

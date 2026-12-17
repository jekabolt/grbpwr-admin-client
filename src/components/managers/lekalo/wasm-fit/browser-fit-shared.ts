// Layout of the shared control words between the page and the browser fitting worker.

/** Bytes the page has written into the ring, ever. */
export const BROWSER_FIT_WRITTEN = 0;
/** Bytes the worker has read from the ring, ever. */
export const BROWSER_FIT_READ = 1;
/** 1 once the page has ended the session's input. */
export const BROWSER_FIT_CLOSED = 2;
/** 1 while the initial fitting is paused. */
export const BROWSER_FIT_PAUSED = 3;
export const BROWSER_FIT_CONTROL_WORDS = 4;
export const BROWSER_FIT_RING_BYTES = 1 << 20;

export type BrowserFitStart = {
  wasmUrl: string;
  scene: string;
  control: SharedArrayBuffer;
  ring: SharedArrayBuffer;
};

export type BrowserFitWorkerMessage =
  | { type: 'line'; line: Uint8Array }
  | { type: 'exit'; exitCode: number; stderr: string };

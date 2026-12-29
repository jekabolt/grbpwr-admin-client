type Paint = (bitmap: ImageBitmap) => void;
type Reservation = { count: number; limit: number; bitmap?: ImageBitmap };
type Job = {
  controller: AbortController;
  targets: Set<Paint>;
  promise: Promise<void>;
};

// Share in-flight pixels across rows. A stack can also reserve a rendition
// for non-adjacent copies, but only until its ordered paint finishes.
export class BitmapQueue {
  private reserved = new Map<string, Reservation>();
  private jobs = new Map<string, Job>();
  private lanes: Promise<void>[];
  private lane = 0;

  constructor(
    parallelism: number,
    private retain?: (key: string, bitmap: ImageBitmap) => boolean,
  ) {
    this.lanes = Array.from({ length: parallelism }, () => Promise.resolve());
  }

  reserve(key: string, limit: number) {
    const entry: Reservation = this.reserved.get(key) ?? { count: 0, limit };
    entry.count++;
    this.reserved.set(key, entry);
    return () => {
      if (this.reserved.get(key) !== entry || --entry.count) return;
      this.reserved.delete(key);
      entry.bitmap?.close();
    };
  }

  get(key: string) {
    return this.reserved.get(key)?.bitmap;
  }

  paint(
    key: string,
    signal: AbortSignal,
    load: (signal: AbortSignal) => Promise<ImageBitmap | undefined>,
    draw: Paint,
  ) {
    if (signal.aborted) return Promise.resolve();
    const available = this.get(key);
    if (available) {
      draw(available);
      return Promise.resolve();
    }
    let job = this.jobs.get(key);
    if (!job) {
      const controller = new AbortController();
      const targets = new Set<Paint>();
      const index = this.lane++ % this.lanes.length;
      const run = async () => {
        if (controller.signal.aborted) return;
        const bitmap = await load(controller.signal);
        // Late subscribers must never join a job after its pixels were consumed.
        if (this.jobs.get(key)?.controller === controller) this.jobs.delete(key);
        if (!bitmap) {
          if (!controller.signal.aborted) throw Error('Photo unavailable');
          return;
        }
        let kept = false;
        try {
          if (controller.signal.aborted) return;
          for (const paint of targets) paint(bitmap);
          const reserved = this.reserved.get(key);
          if (reserved && Math.max(bitmap.width, bitmap.height) <= reserved.limit) {
            reserved.bitmap = bitmap;
            kept = true;
          } else kept = this.retain?.(key, bitmap) ?? false;
        } finally {
          if (!kept) bitmap.close();
        }
      };
      const promise = this.lanes[index].then(run).finally(() => {
        if (this.jobs.get(key)?.controller === controller) this.jobs.delete(key);
      });
      this.lanes[index] = promise.catch(() => {
        /* The affected layer uses SVG fallback. */
      });
      job = { controller, targets, promise };
      this.jobs.set(key, job);
    }
    const current = job;
    const target: Paint = (bitmap) => {
      if (!signal.aborted) draw(bitmap);
    };
    current.targets.add(target);
    const detach = () => {
      current.targets.delete(target);
      if (!current.targets.size && this.jobs.get(key) === current) {
        this.jobs.delete(key);
        current.controller.abort();
      }
    };
    signal.addEventListener('abort', detach, { once: true });
    return current.promise.finally(() => {
      signal.removeEventListener('abort', detach);
      current.targets.delete(target);
    });
  }

  clear() {
    for (const job of this.jobs.values()) job.controller.abort();
    this.jobs.clear();
    for (const entry of this.reserved.values()) entry.bitmap?.close();
    this.reserved.clear();
  }
}

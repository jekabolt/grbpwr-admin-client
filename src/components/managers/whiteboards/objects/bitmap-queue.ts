type Paint = (bitmap: ImageBitmap) => void;
type Job = {
  controller: AbortController;
  targets: Set<Paint>;
  promise: Promise<void>;
};

// Each editor shares work in flight, never a cache of decoded detail.
// Consume the bitmap synchronously, including copies on other canvas rows.
export class BitmapQueue {
  private jobs = new Map<string, Job>();
  private lanes: Promise<void>[];
  private lane = 0;

  constructor(
    parallelism: number,
    private retain?: (key: string, bitmap: ImageBitmap) => boolean,
  ) {
    this.lanes = Array.from({ length: parallelism }, () => Promise.resolve());
  }

  paint(
    key: string,
    signal: AbortSignal,
    load: (signal: AbortSignal) => Promise<ImageBitmap | undefined>,
    draw: Paint,
  ) {
    if (signal.aborted) return Promise.resolve();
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
          kept = this.retain?.(key, bitmap) ?? false;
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
  }
}

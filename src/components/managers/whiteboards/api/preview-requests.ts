// One resize can outlive the layer that asked for it. Let the next layer
// join the work, but skip a queued decode if no subscriber still wants it.
type Request = { listeners: Set<AbortSignal>; result: Promise<Blob | undefined> };
export class PreviewRequests {
  private generation = 0;
  private pending = new Map<string, Request>();
  private missing = new Map<string, number>();

  absent(id: string) {
    return (this.missing.get(id) ?? 0) > Date.now();
  }

  miss(id: string) {
    this.missing.delete(id);
    this.missing.set(id, Date.now() + 15000);
    if (this.missing.size > 1024) this.missing.delete(this.missing.keys().next().value!);
  }

  forget(id: string) {
    this.missing.delete(id);
  }

  async load(
    id: string,
    signal: AbortSignal,
    read: (wanted: () => boolean) => Promise<Blob | undefined>,
  ): Promise<Blob | undefined> {
    if (signal.aborted) return;
    const generation = this.generation;
    let job = this.pending.get(id);
    if (!job) {
      const listeners = new Set([signal]);
      const current = () => this.pending.get(id)?.listeners === listeners;
      const wanted = () => {
        if (!current()) return false;
        for (const listener of listeners) if (!listener.aborted) return true;
        // A subscriber arriving after the queue skipped this job must
        // start a fresh read rather than join an abandoned promise.
        this.pending.delete(id);
        return false;
      };
      const result = Promise.resolve()
        .then(() => (wanted() ? read(wanted) : undefined))
        .finally(() => {
          if (current()) this.pending.delete(id);
        });
      job = { listeners, result };
      this.pending.set(id, job);
    }
    job.listeners.add(signal);
    const blob = await job.result;
    if (generation !== this.generation) return;
    return signal.aborted ? undefined : blob;
  }

  clear() {
    this.generation++;
    this.pending.clear();
    this.missing.clear();
  }
}

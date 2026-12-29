// Encoded blobs only. Keep the LRU order and expiry order identical, with
// one timer for the oldest entry rather than one timer per thumbnail.
export class PictureCache {
  private entries = new Map<string, { blob: Blob; expires: number }>();
  private bytes = 0;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    private limit: number,
    private count = 256,
    private lifetime = 5000,
  ) {}
  get(id: string) {
    const value = this.entries.get(id);
    if (!value) return;
    if (value.expires <= Date.now()) {
      this.remove(id);
      return;
    }
    this.entries.delete(id);
    value.expires = Date.now() + this.lifetime;
    this.entries.set(id, value);
    return value.blob;
  }
  private remove(id: string) {
    this.bytes -= this.entries.get(id)!.blob.size;
    this.entries.delete(id);
  }
  private schedule() {
    if (this.timer !== undefined) return;
    for (const [id, value] of this.entries) {
      const delay = value.expires - Date.now();
      if (delay > 0) {
        this.timer = setTimeout(() => {
          this.timer = undefined;
          this.schedule();
        }, delay);
        return;
      }
      this.remove(id);
    }
  }
  put(id: string, value: Blob) {
    if (value.size > this.limit) return;
    if (this.entries.has(id)) this.remove(id);
    this.entries.set(id, { blob: value, expires: Date.now() + this.lifetime });
    this.bytes += value.size;
    while (this.bytes > this.limit || this.entries.size > this.count) {
      this.remove(this.entries.keys().next().value!);
    }
    this.schedule();
  }
  clear() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.entries.clear();
    this.bytes = 0;
  }
}

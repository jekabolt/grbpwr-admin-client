// Retain encoded bytes briefly across backtracking. Never retain object URLs,
// canvases or decoded bitmaps after the last consumer leaves.
export class PictureCache {
  private entries = new Map<string, Blob>();
  private bytes = 0;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private limit: number) {}
  get(id: string) {
    const value = this.entries.get(id);
    if (value) {
      this.entries.delete(id);
      this.entries.set(id, value);
    }
    return value;
  }
  put(id: string, value: Blob) {
    if (value.size > this.limit) return;
    const previous = this.entries.get(id);
    if (previous) {
      this.entries.delete(id);
      this.bytes -= previous.size;
    }
    this.entries.set(id, value);
    this.bytes += value.size;
    while (this.bytes > this.limit || this.entries.size > 256) {
      const oldest = this.entries.keys().next().value!;
      this.bytes -= this.entries.get(oldest)!.size;
      this.entries.delete(oldest);
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.clear(), 5000);
  }
  clear() {
    clearTimeout(this.timer);
    this.entries.clear();
    this.bytes = 0;
  }
}

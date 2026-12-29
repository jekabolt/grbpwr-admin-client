import { BitmapQueue } from './bitmap-queue';

// One editor owns these pixels. Keys refer to immutable media, never to
// positions on the board. Callers must draw a borrowed bitmap synchronously.
export class ThumbnailStore {
  readonly cold = new BitmapQueue(1, (key, bitmap) => this.retain(key, bitmap));
  readonly detail = new BitmapQueue(2);
  readonly small = new BitmapQueue(8, (key, bitmap) => this.retain(key, bitmap));
  private entries = new Map<string, ImageBitmap>();
  private pixels = 0;

  constructor(
    private budget = 8 * 1024 * 1024,
    private limit = 768,
  ) {}

  get(key: string) {
    const bitmap = this.entries.get(key);
    if (bitmap) {
      this.entries.delete(key);
      this.entries.set(key, bitmap);
    }
    return bitmap;
  }

  private remove(key: string) {
    const bitmap = this.entries.get(key)!;
    this.entries.delete(key);
    this.pixels -= bitmap.width * bitmap.height;
    bitmap.close();
  }

  // On success ownership moves to the store. A stale rendition or a large
  // fallback original must never displace the entire overview.
  retain(key: string, bitmap: ImageBitmap) {
    const size = bitmap.width * bitmap.height;
    if (
      this.limit < 1 ||
      !size ||
      size > this.budget ||
      Math.max(bitmap.width, bitmap.height) > 128 ||
      this.entries.has(key)
    )
      return false;
    while (this.pixels + size > this.budget || this.entries.size >= this.limit)
      this.remove(this.entries.keys().next().value!);
    this.entries.set(key, bitmap);
    this.pixels += size;
    return true;
  }

  prune(visible: ReadonlySet<string>) {
    for (const key of this.entries.keys()) if (!visible.has(key)) this.remove(key);
  }

  clear() {
    this.cold.clear();
    this.small.clear();
    this.detail.clear();
    for (const bitmap of this.entries.values()) bitmap.close();
    this.entries.clear();
    this.pixels = 0;
  }
}

// WebKit retains encoded JPEG data after createImageBitmap(Blob) in a worker,
// even after closing the bitmap and terminating the worker. Use the existing
// software decoder for bounded previews only. The page handles other JPEGs.
export function previewFrame(bytes: ArrayBuffer) {
  const view = new DataView(bytes, 0, Math.min(bytes.byteLength, 128 * 1024));
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return;
  let frame: { width: number; height: number } | undefined;
  for (let at = 2; at + 4 <= view.byteLength; ) {
    if (view.getUint8(at++) !== 0xff) return;
    const marker = view.getUint8(at++);
    const length = view.getUint16(at);
    const end = at + length;
    if (length < 2 || end > view.byteLength) return;
    if (marker === 0xda) return frame;
    // Leave ICC profiles, Adobe colour transforms and EXIF orientation to
    // the native decoder. A false positive only takes the native path.
    if (marker === 0xe2 || marker === 0xee) return;
    if (marker === 0xe1) {
      for (let i = at + 2; i + 1 < end; i++) {
        const tag = view.getUint16(i);
        if (tag === 0x0112 || tag === 0x1201) return;
      }
    }
    if (marker === 0xc0 || marker === 0xc2) {
      if (frame || length !== 17 || view.getUint8(at + 2) !== 8 || view.getUint8(at + 7) !== 3)
        return;
      const width = view.getUint16(at + 5),
        height = view.getUint16(at + 3);
      if (!width || !height || width * height > 16 * 1024 * 1024) return;
      // Only ordinary YCbCr sampling. Bound the decoder's coefficient planes.
      if (
        ![0x11, 0x21, 0x22].includes(view.getUint8(at + 9)) ||
        view.getUint8(at + 12) !== 0x11 ||
        view.getUint8(at + 15) !== 0x11
      )
        return;
      frame = { width, height };
    } else if (marker < 0xe0 && ![0xc4, 0xdb, 0xdd].includes(marker)) return;
    at = end;
  }
}

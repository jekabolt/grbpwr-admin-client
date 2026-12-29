import { renderPictures, pictureBlob, type PackedPicture } from './picture-codec';

self.onmessage = async (
  e: MessageEvent<{ source: Blob | PackedPicture; sizes: number[]; software?: boolean }>,
) => {
  try {
    const { source, sizes, software } = e.data;
    if (software && 'buffer' in source) {
      const { renderJpegPreviews } = await import('./jpeg-preview.worker');
      postMessage(await renderJpegPreviews(source.buffer, sizes));
    } else postMessage(await renderPictures(pictureBlob(source), sizes));
  } catch {
    postMessage(null);
  }
};

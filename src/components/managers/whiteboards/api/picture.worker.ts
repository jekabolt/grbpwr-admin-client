import { renderPictures, pictureBlob, type PackedPicture } from './picture-codec';

self.onmessage = async (e: MessageEvent<{ source: Blob | PackedPicture; sizes: number[] }>) => {
  try {
    postMessage(await renderPictures(pictureBlob(e.data.source), e.data.sizes));
  } catch {
    postMessage(null);
  }
};

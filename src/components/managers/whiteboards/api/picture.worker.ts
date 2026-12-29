import { renderPictures } from './picture-codec';

self.onmessage = async (e: MessageEvent<{ source: Blob; sizes: number[] }>) => {
  try {
    postMessage(await renderPictures(e.data.source, e.data.sizes));
  } catch {
    postMessage(null);
  }
};

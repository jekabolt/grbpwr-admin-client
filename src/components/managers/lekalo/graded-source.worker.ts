import { prepareGradedSource, type GradedInput } from './graded-source';

self.onmessageerror = () => self.postMessage(undefined);

self.onmessage = async ({ data }: MessageEvent<GradedInput>) => {
  try {
    const result = await prepareGradedSource(data);
    const transfer = [result.bytes];
    if (result.expanded) transfer.push(result.expanded);
    self.postMessage(result, { transfer });
  } catch {
    // Let the caller preserve typed parser errors and preview-only drawings.
    self.postMessage(undefined);
  }
};

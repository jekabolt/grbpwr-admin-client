import { verifyCardDxf, type CardDxfInput } from './export-pattern';
import { productionIssue } from './production-issue';

self.onmessage = async ({ data }: MessageEvent<CardDxfInput>) => {
  try {
    const output = await verifyCardDxf(data);
    self.postMessage({ output }, { transfer: [output.bytes] });
  } catch (error) {
    self.postMessage({ issue: productionIssue(error) });
  }
};

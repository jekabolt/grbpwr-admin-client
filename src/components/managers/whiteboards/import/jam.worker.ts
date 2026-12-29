import { JamError } from './jam-error';
import { readJam, type JamFile } from './read-jam';

export type JamReply = { file: JamFile } | { problem: string };

const reply = (message: JamReply) => postMessage(message);

self.onmessage = async (e: MessageEvent<Blob>) => {
  try {
    reply({ file: await readJam(e.data) });
  } catch (error) {
    reply({ problem: error instanceof JamError ? error.message : 'Could not read this file.' });
  }
};

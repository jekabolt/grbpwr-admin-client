import { scheduleSweep } from '../api/media-cleanup';
import { importPicture } from '../api/media';
import type { Whiteboard } from '../api/types';
import { whiteboardService } from '../api/whiteboardService';
import { fitText } from '../editor/text-fit';
import type { BoardObject } from '../model/objects';
import { JamError } from './jam-error';
import { mapJam, type PictureUse } from './map-jam';
import { openJam } from './open-jam';

export type ImportResult = {
  board: Whiteboard;
  /** Objects whose picture the file does not hold; they show an empty frame. */
  missingPictures: number;
  /** What the board cannot hold, by FigJam's type. */
  skipped: Record<string, number>;
};
export type ImportOptions = {
  author: string;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
};

const isFull = (error: unknown) =>
  error instanceof DOMException && error.name === 'QuotaExceededError';

/** Stores every picture once, however many objects show it. */
async function storePictures(
  uses: PictureUse[],
  files: Map<string, Blob>,
  { signal, onProgress }: ImportOptions,
) {
  const objectsOf = new Map<string, string[]>();
  for (const { id, hash, thumbnail } of uses) {
    const held = files.has(hash) ? hash : thumbnail;
    if (!held || !files.has(held)) continue;
    const ids = objectsOf.get(held);
    if (ids) ids.push(id);
    else objectsOf.set(held, [id]);
  }
  const sources = new Map<string, string>();
  let done = 0;
  for (const [hash, ids] of objectsOf) {
    signal?.throwIfAborted();
    onProgress?.(done++, objectsOf.size);
    try {
      const { imageSrc } = await importPicture(new File([files.get(hash)!], hash));
      for (const id of ids) sources.set(id, imageSrc);
    } catch (error) {
      if (isFull(error)) throw error;
      // One unreadable picture leaves an empty frame, not a failed import.
    }
  }
  onProgress?.(objectsOf.size, objectsOf.size);
  return sources;
}

/** Opens a `.jam` as a new board. The board appears last, so a failure leaves nothing behind. */
export async function importJam(file: File, options: ImportOptions): Promise<ImportResult> {
  const jam = await openJam(file, options.signal);
  const { objects, pictures, skipped } = mapJam(jam, options.author);
  if (!objects.length) throw new JamError('This board is empty.');
  try {
    const sources = await storePictures(pictures, jam.pictures, options);
    // Let the last progress step paint: measuring text blocks the page for a moment.
    await new Promise((painted) => setTimeout(painted));
    options.signal?.throwIfAborted();
    // Our font is wider than FigJam's, so text is measured again in it.
    const placed = objects.map((o): BoardObject => {
      const imageSrc = sources.get(o.id);
      return imageSrc ? { ...o, imageSrc } : fitText(o);
    });
    options.signal?.throwIfAborted();
    const title = jam.title || file.name.replace(/\.jam$/i, '');
    const board = await whiteboardService.AddWhiteboard({ title }, placed);
    return { board, skipped, missingPictures: pictures.length - sources.size };
  } catch (error) {
    // Pictures stored before the failure belong to no board.
    scheduleSweep();
    if (isFull(error))
      throw new JamError('Not enough browser storage for this board. Free up space and try again.');
    throw error;
  }
}

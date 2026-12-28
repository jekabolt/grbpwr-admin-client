import type { common_MediaFull } from 'api/proto-http/admin';
import { rememberMedia } from '../api/tasksService';

/**
 * Picked library media → the new id list. Remembers each picked item for the thumbnail cache,
 * drops ids already attached. Keep the order of the existing task attachments.
 */
export function mergePickedMedia(value: number[], picked: common_MediaFull[]): number[] {
  const media = picked
    .filter((m) => m.id != null)
    .map((m) => ({
      id: m.id as number,
      thumbnail: m.media?.thumbnail?.mediaUrl,
      fullSize: m.media?.fullSize?.mediaUrl || m.media?.compressed?.mediaUrl,
      pixelPreview: m.media?.pixelPreview,
      blurhash: m.media?.blurhash,
    }));
  rememberMedia(media);
  const next = media.map((m) => m.id).filter((id) => !value.includes(id));
  return next.length ? [...value, ...next] : value;
}

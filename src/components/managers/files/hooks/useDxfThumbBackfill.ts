import { useQueryClient } from '@tanstack/react-query';
import type { LibraryFile } from 'api/proto-http/admin';
import { isDxfFile } from 'components/managers/tech-card/patterns/dxf-quick-view-modal';
import { useEffect } from 'react';
import { uploadLibraryPreview } from '../api/filesService';
import { rebuildPreview } from '../utils/preview';
import { invalidateFileViews } from './useFiles';

// A .dxf that came into the library without a picture — mirrored from a tech card, uploaded
// before the DXF thumbnail existed, or by a path that never drew one — gets it here, the moment
// it is on screen: drawn in the browser exactly as an upload draws it, one file at a time.
// Tried once per file per page load: a file that does not draw is not retried in a loop.
const tried = new Set<number>();
let queue: Promise<void> = Promise.resolve();

export function useDxfThumbBackfill(files: (LibraryFile | undefined)[], enabled: boolean) {
  const qc = useQueryClient();
  const missing = files.filter(
    (f): f is LibraryFile =>
      !!f && !!f.id && !f.previewUrl && !!(f.downloadUrl || f.url) && isDxfFile(f),
  );
  const key = missing.map((f) => f.id).join(',');
  useEffect(() => {
    if (!enabled) return;
    let any = false;
    for (const f of missing) {
      const id = Number(f.id);
      if (tried.has(id)) continue;
      tried.add(id);
      any = true;
      queue = queue.then(async () => {
        try {
          const blob = await rebuildPreview({
            downloadUrl: f.downloadUrl || f.url || '',
            fileName: f.fileName ?? 'file.dxf',
            contentType: f.contentType ?? undefined,
          });
          await uploadLibraryPreview(id, blob);
        } catch {
          // No pieces to draw, or no right to write the picture: the tile keeps its plate.
        }
      });
    }
    if (any) void queue.then(() => invalidateFileViews(qc));
    // `missing` is keyed by its ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, qc]);
}

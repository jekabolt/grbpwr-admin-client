import { wsLocal } from 'lib/workspace/storage';
import { useQueryClient } from '@tanstack/react-query';
import type { LibraryFile } from 'api/proto-http/admin';
import { isDxfFile } from 'components/managers/tech-card/patterns/dxf-quick-view-modal';
import { useEffect } from 'react';
import { uploadLibraryPreview } from '../api/filesService';
import { dxfPreviewIsCurrent, rebuildPreview } from '../utils/preview';
import { invalidateFileViews } from './useFiles';

// A .dxf without a picture — mirrored from a tech card, uploaded before the DXF thumbnail existed,
// or by a path that never drew one — or with an old one (outlines only, before the pieces were
// filled like the tech card's sheet: `dxfPreviewIsCurrent`) gets it here, the moment it is on
// screen: drawn in the browser exactly as an upload draws it, one file at a time. Every screen
// that shows dxf tiles runs this, so the library redraws itself on beta and on prod alike.
// Tried once per file per page load; a file that does not draw (a drawing, not a pattern) is
// remembered in this browser, so it is not downloaded again on every visit.
const tried = new Set<number>();
let queue: Promise<void> = Promise.resolve();
const FAILED_KEY = 'dxf-thumb-failed';

function failedIds(): Set<number> {
  try {
    const raw = JSON.parse(wsLocal.getItem(FAILED_KEY) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.map(Number) : []);
  } catch {
    return new Set();
  }
}

function rememberFailed(id: number) {
  try {
    const ids = failedIds();
    ids.add(id);
    wsLocal.setItem(FAILED_KEY, JSON.stringify([...ids].slice(-500)));
  } catch {
    // Storage full or off: the file is simply tried again next visit.
  }
}

export function useDxfThumbBackfill(files: (LibraryFile | undefined)[], enabled: boolean) {
  const qc = useQueryClient();
  const missing = files.filter(
    (f): f is LibraryFile =>
      !!f &&
      !!f.id &&
      !dxfPreviewIsCurrent(f.previewUrl) &&
      !!(f.downloadUrl || f.url) &&
      isDxfFile(f),
  );
  const key = missing.map((f) => f.id).join(',');
  useEffect(() => {
    if (!enabled) return;
    let any = false;
    const failed = failedIds();
    for (const f of missing) {
      const id = Number(f.id);
      if (tried.has(id) || (f.previewUrl && failed.has(id))) continue;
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
          // No pieces to draw, or no right to write the picture: the tile keeps what it has.
          if (f.previewUrl) rememberFailed(id);
        }
      });
    }
    if (any) void queue.then(() => invalidateFileViews(qc));
    // `missing` is keyed by its ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, qc]);
}

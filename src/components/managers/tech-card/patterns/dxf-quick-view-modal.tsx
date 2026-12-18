import { notifyFailure } from 'components/shared/notify-failure';
import { fetchMediaBlob } from 'lib/features/media-blob';
import { downloadMedia } from 'lib/features/media-open';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { formatBytes } from 'utils/pattern';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { cn } from 'lib/utility';
import { Button, ConfirmationModal, Text } from 'ui';

// Quick view for a DXF выкройка (§3). The browser has no native DXF renderer (unlike the
// PDF <object>/<iframe> path), so this renders via the `dxf-viewer` WebGL package —
// dynamically imported inside the modal so three.js and the parser stay out of the main
// bundle until someone actually opens a DXF. Parse/render failures degrade to a
// human-readable message + download link; the file itself is always reachable by url.
/** The stored object's own name: the last path segment of its url. */
function fileNameOf(url: string): string {
  const last = url.split(/[?#]/)[0].split('/').pop() || '';
  try {
    return decodeURIComponent(last) || 'pattern.dxf';
  } catch {
    return last || 'pattern.dxf';
  }
}

/** A .dxf by its name, or by the type browsers and the server give it (`image/vnd.dxf`). */
export function isDxfFile(f: { fileName?: string | null; contentType?: string | null }): boolean {
  return (
    (f.fileName ?? '').toLowerCase().endsWith('.dxf') ||
    (f.contentType ?? '').toLowerCase().startsWith('image/vnd.dxf')
  );
}

/**
 * The drawing itself: the WebGL canvas with zoom and pan, its loading and failure states. The
 * modal below and the library picker's read view both show a DXF through this one core.
 */
export function DxfCanvas({ url, className }: { url: string | null; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!url) return;
    let disposed = false;
    // The instance type lives inside the dynamic chunk; the cleanup needs Destroy() and,
    // when the build exposes it, the renderer for an explicit context loss.
    let viewer: {
      Destroy: () => void;
      GetRenderer?: () => { forceContextLoss?: () => void } | null;
    } | null = null;
    setState('loading');

    let blobUrl: string | null = null;

    (async () => {
      try {
        // dxf-viewer fetches its url itself, and the Spaces CDN serves patterns without
        // CORS headers — fetch the bytes here (shared direct→proxy helper) and hand the
        // viewer a same-origin blob url.
        const [{ DxfViewer }, three, blob] = await Promise.all([
          import('dxf-viewer'),
          import('three'),
          fetchMediaBlob(url),
        ]);
        blobUrl = URL.createObjectURL(blob);
        const container = containerRef.current;
        if (!container || disposed) {
          // Cleanup already ran (or never will for this container) — it saw blobUrl=null,
          // so revoking here is the only thing keeping a 40 MB blob from living forever.
          URL.revokeObjectURL(blobUrl);
          blobUrl = null;
          return;
        }
        // Match the app surface: the canvas clears to the page's own bgColor token, and
        // colorCorrection flips white-on-black CAD linework to stay visible on it.
        const bg =
          getComputedStyle(document.documentElement).getPropertyValue('--color-bgColor').trim() ||
          '#fff';
        const v = new DxfViewer(container, {
          autoResize: true,
          clearColor: new three.Color(bg),
          colorCorrection: true,
        });
        viewer = v;
        await v.Load({ url: blobUrl });
        if (!disposed) setState('ready');
      } catch (e) {
        console.error('DXF quick view failed', e);
        if (!disposed) setState('error');
      }
    })();

    return () => {
      disposed = true;
      // Free the parsed scene AND the WebGL context: renderer.dispose() alone does not
      // lose the context (three keeps it until GC), and modals reopen often enough to trip
      // the browser's active-context cap.
      try {
        viewer?.GetRenderer?.()?.forceContextLoss?.();
        viewer?.Destroy();
      } catch (e) {
        console.error('DxfViewer.Destroy failed', e);
      }
      viewer = null;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [url]);

  return state === 'error' ? (
    <div
      className={cn(
        'flex w-full flex-col items-center justify-center gap-2 border border-borderColor bg-bgColor',
        className,
      )}
    >
      <Text size='micro' variant='label'>
        couldn't render the DXF — the file can be downloaded and opened in a CAD
      </Text>
    </div>
  ) : (
    <div className='relative'>
      {/* dxf-viewer owns this node: it appends its canvas and resizes with the box. */}
      <div
        ref={containerRef}
        className={cn('w-full border border-borderColor bg-bgColor', className)}
      />
      {state === 'loading' && (
        <div className='pointer-events-none absolute inset-0 flex items-center justify-center'>
          <Text size='micro' variant='label'>
            loading the DXF…
          </Text>
        </div>
      )}
    </div>
  );
}

// The pieces sheet of the tech card (sizes, names, grainlines, grid) — a lazy chunk: the parser
// and its worker load only when a DXF is opened.
const DxfSheetBody = lazy(() =>
  import('components/managers/tech-card/components/nesting/dxf-sheet-viewer').then((m) => ({
    default: m.DxfSheetBody,
  })),
);

/**
 * A DXF in every quick view (library tile, file card, picker, task attachments): the tech card's
 * pieces sheet; a file with no pieces in it (a drawing, not a pattern) falls back to the line
 * viewer above.
 */
export function DxfView({
  url,
  fileName,
  className,
}: {
  url: string | null;
  fileName?: string;
  className?: string;
}) {
  if (!url) return null;
  const canvas = <DxfCanvas url={url} className={className} />;
  return (
    <Suspense
      fallback={
        <Text size='micro' variant='label' component='p'>
          loading the DXF…
        </Text>
      }
    >
      <DxfSheetBody url={url} name={fileName || fileNameOf(url)} fallback={canvas} />
    </Suspense>
  );
}

export function DxfQuickViewModal({
  url,
  title,
  sizeBytes,
  fileName,
  onDetails,
  onClose,
}: {
  url: string | null; // null = closed
  title?: string;
  sizeBytes?: number;
  /** The download's name; without it, the last segment of the url. */
  fileName?: string;
  /** The library opens a .dxf here from its tile: «details» leads on to the file's card. */
  onDetails?: () => void;
  onClose: () => void;
}) {
  const phone = useMediaQuery(PHONE_QUERY);
  return (
    <ConfirmationModal
      open={url != null}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      onConfirm={onClose}
      title={title || 'pattern (DXF)'}
      width='lg'
      fullScreen={phone}
      hideActions
    >
      <div className='space-y-2'>
        <div className='flex flex-wrap items-center gap-2'>
          <Text size='micro' variant='label' component='span' className='min-w-0 flex-1 truncate'>
            {title}
            {sizeBytes ? ` · ${formatBytes(sizeBytes)}` : ''}
          </Text>
          <Button
            type='button'
            variant='secondary'
            size='xs'
            disabled={!url}
            onClick={() =>
              url &&
              downloadMedia(url, fileName || fileNameOf(url)).catch((e) =>
                notifyFailure('PATTERN', 'not downloaded', e),
              )
            }
          >
            download the file
          </Button>
          {onDetails && (
            <Button type='button' variant='secondary' size='xs' onClick={onDetails}>
              details
            </Button>
          )}
        </div>
        <DxfView
          url={url}
          fileName={fileName}
          className={phone ? 'h-[calc(100dvh-8rem)]' : 'h-[75vh]'}
        />
      </div>
    </ConfirmationModal>
  );
}

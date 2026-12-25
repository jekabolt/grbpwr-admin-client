import { notifyFailure } from 'components/shared/notify-failure';
import { fetchMediaBlob } from 'lib/features/media-blob';
import { downloadMedia } from 'lib/features/media-open';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { cn } from 'lib/utility';
import { Button, Close, ConfirmationModal, Text } from 'ui';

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

/**
 * A DXF that is not a library file (a fitting's pattern), and the library window's «open» in
 * full screen: the same frame as the file's window — the name and × on top, the drawing in the
 * middle, «download» at the bottom right.
 */
export function DxfQuickViewModal({
  url,
  title,
  fileName,
  fullScreen,
  onClose,
}: {
  url: string | null; // null = closed
  title?: string;
  /** The download's name; without it, the last segment of the url. */
  fileName?: string;
  fullScreen?: boolean;
  onClose: () => void;
}) {
  const phone = useMediaQuery(PHONE_QUERY);
  const full = phone || !!fullScreen;
  const name = title || fileName || (url ? fileNameOf(url) : 'pattern (DXF)');
  const touch = phone ? 'min-h-11' : '[@media(pointer:coarse)]:min-h-11';
  return (
    <ConfirmationModal
      open={url != null}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      onConfirm={onClose}
      title={name}
      width='lg'
      fullScreen={full}
      hideActions
      hideHeader
    >
      <div className={`${full ? 'h-full' : '-m-2.5 h-[90vh]'} flex min-h-0 flex-col bg-bgColor`}>
        <div
          className={`flex shrink-0 items-center gap-2 border-b border-borderColor px-3 ${
            phone ? 'pt-[env(safe-area-inset-top)]' : 'py-1.5'
          }`}
        >
          <Text
            component='span'
            title={name}
            className={`${phone ? 'min-h-11' : 'min-h-8'} flex min-w-0 flex-1 items-center font-bold`}
          >
            <span className='truncate'>{name}</span>
          </Text>
          <Close className={`${phone ? 'size-11 p-3.5' : ''} shrink-0`} onClick={onClose} />
        </div>
        <div className='flex min-h-0 flex-1 flex-col border-b border-borderColor'>
          <DxfView url={url} fileName={fileName || name} className='min-h-0 flex-1' />
        </div>
        <div
          className={`flex shrink-0 items-center gap-2 px-3 pt-2 ${
            phone ? 'pb-[max(0.5rem,env(safe-area-inset-bottom))]' : 'pb-2'
          }`}
        >
          <Button
            type='button'
            size='sm'
            variant='main'
            disabled={!url}
            className={`ml-auto !inline-flex items-center justify-center whitespace-nowrap ${touch}`}
            onClick={() =>
              url &&
              downloadMedia(url, fileName || fileNameOf(url)).catch((e) =>
                notifyFailure('PATTERN', 'not downloaded', e),
              )
            }
          >
            download
          </Button>
        </div>
      </div>
    </ConfirmationModal>
  );
}

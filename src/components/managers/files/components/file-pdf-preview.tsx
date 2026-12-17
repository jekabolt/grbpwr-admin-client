import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Text } from 'ui';
import { usePdfDocument } from '../hooks/usePdfDocument';
import { ReaderPage, type PageHit } from './reader-page';

const NO_HITS: PageHit[] = [];
const FRAME_INSET = 16;
/** Pages drawn at once; the next batch is drawn when the end of the list scrolls into view. */
const PAGE_BATCH = 3;

/**
 * A pdf in the frame of the file card: every page, fitted to the frame's width, scrolled inside
 * the frame. A click on a page opens the reader. Pages are drawn in batches as the frame scrolls,
 * so a long document does not render a hundred canvases on opening.
 */
export function FilePdfPreview({
  url,
  urlsExpireAt,
  fallback,
  className,
  onOpen,
}: {
  url: string;
  urlsExpireAt: string | null;
  fallback: React.ReactNode;
  className: string;
  onOpen: () => void;
}) {
  const { doc, status } = usePdfDocument(url, urlsExpireAt);
  const frameRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE_BATCH);
  const pages = doc?.numPages ?? 0;

  useLayoutEffect(() => {
    if (!doc) return;
    let cancelled = false;
    setShown(PAGE_BATCH);
    doc
      .getPage(1)
      .then((page) => {
        const frame = frameRef.current;
        if (cancelled || !frame) return;
        const { width, height } = page.getViewport({ scale: 1 });
        // A one-page pdf still fits whole; a longer one fits by width and scrolls.
        const byWidth = (frame.clientWidth - FRAME_INSET) / width;
        const fit =
          doc.numPages > 1
            ? byWidth
            : Math.min(byWidth, (frame.clientHeight - FRAME_INSET) / height);
        setZoom(Math.max(10, Math.floor(fit * 100)));
      })
      .catch(() => setZoom(null));
    return () => {
      cancelled = true;
    };
  }, [doc]);

  useEffect(() => {
    const end = endRef.current;
    const frame = frameRef.current;
    if (!end || !frame || shown >= pages) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown((n) => Math.min(pages, n + PAGE_BATCH));
        }
      },
      { root: frame, rootMargin: '400px 0px' },
    );
    io.observe(end);
    return () => io.disconnect();
  }, [pages, shown, zoom]);

  if (status === 'failed') return <>{fallback}</>;

  return (
    <div
      ref={frameRef}
      className={`${className} min-h-0 w-full shrink-0 overflow-y-auto overflow-x-hidden overscroll-contain border-b border-borderColor bg-pageBg`}
    >
      {doc && zoom ? (
        <div className='flex flex-col items-center gap-2 py-2'>
          {Array.from({ length: Math.min(shown, pages) }, (_, i) => i + 1).map((n) => (
            <Button
              key={n}
              type='button'
              variant='default'
              aria-label={`read pdf page ${n}`}
              onClick={onOpen}
              className='block cursor-zoom-in'
            >
              <span className='pointer-events-none block'>
                <ReaderPage doc={doc} pageNumber={n} zoom={zoom} hits={NO_HITS} />
              </span>
            </Button>
          ))}
          <div ref={endRef} aria-hidden className='h-px w-full' />
        </div>
      ) : (
        <div className='flex h-full items-center justify-center'>
          <Text size='micro' variant='label' component='span'>
            loading
          </Text>
        </div>
      )}
    </div>
  );
}

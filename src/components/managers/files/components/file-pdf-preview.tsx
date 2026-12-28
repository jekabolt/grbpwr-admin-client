import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Text } from 'ui';
import { usePdfDocument } from '../hooks/usePdfDocument';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ReaderPage, usePdfPageSize, type PageHit } from './reader-page';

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
  onOpen: (page: number) => void;
}) {
  const { doc, status } = usePdfDocument(url, urlsExpireAt);
  const frameRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number } | null>(null);
  const [shown, setShown] = useState(PAGE_BATCH);
  const pages = doc?.numPages ?? 0;

  useLayoutEffect(() => {
    if (!doc) return;
    const frame = frameRef.current;
    if (!frame) return;
    setShown(PAGE_BATCH);
    const refit = () =>
      setFrameSize({
        width: frame.clientWidth - FRAME_INSET,
        height: frame.clientHeight - FRAME_INSET,
      });
    refit();
    const observer = new ResizeObserver(refit);
    observer.observe(frame);
    return () => observer.disconnect();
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
  }, [pages, shown, frameSize]);

  if (status === 'failed') return <>{fallback}</>;

  return (
    <div
      ref={frameRef}
      className={`${className} min-h-0 w-full shrink-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-pageBg`}
    >
      {doc && frameSize ? (
        <div className='flex flex-col items-center gap-2 py-2'>
          {Array.from({ length: Math.min(shown, pages) }, (_, i) => i + 1).map((n) => (
            <PreviewPage
              key={n}
              number={n}
              doc={doc}
              frame={frameSize}
              root={frameRef}
              onOpen={onOpen}
            />
          ))}
          {shown < pages && <div ref={endRef} aria-hidden className='h-px w-full' />}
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

// Keep the paper's footprint when scrolling away, but release the raster and
// text layer. Growing the list should not keep every full-size canvas alive.
function PreviewPage({
  doc,
  number,
  frame,
  root,
  onOpen,
}: {
  doc: PDFDocumentProxy;
  number: number;
  frame: { width: number; height: number };
  root: React.RefObject<HTMLDivElement | null>;
  onOpen: (page: number) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const size = usePdfPageSize(doc, number);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: root.current,
      rootMargin: '400px 0px',
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [root]);
  const scale = size
    ? Math.min(frame.width / size.width, doc.numPages === 1 ? frame.height / size.height : Infinity)
    : 0;
  return (
    <Button
      ref={ref}
      type='button'
      variant='default'
      aria-label={`read pdf page ${number}`}
      onClick={() => onOpen(number)}
      className='block cursor-zoom-in bg-bgColor'
      style={
        size && scale > 0
          ? { width: Math.floor(size.width * scale), height: Math.floor(size.height * scale) }
          : { width: frame.width, height: frame.height }
      }
    >
      {near && scale > 0 && (
        <span className='pointer-events-none block'>
          <ReaderPage doc={doc} pageNumber={number} zoom={scale * 100} hits={NO_HITS} />
        </span>
      )}
    </Button>
  );
}

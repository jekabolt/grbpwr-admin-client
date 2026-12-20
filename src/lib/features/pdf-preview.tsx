import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { Text } from 'ui';
import { loadPdfjs } from './pdf-loader';

// Native PDF plugins cannot run inside a sandboxed frame. Render the pages as pixels
// with the existing reader worker. Never navigate a frame to an uploaded document.
export function PdfPreview({
  src,
  title,
  className,
  resolve,
}: {
  src: string;
  title: string;
  className: string;
  resolve?: (url: string) => Promise<string>;
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stopped = false;
    let task: PDFDocumentLoadingTask | undefined;
    setDoc(null);
    setFailed(false);
    void (async () => {
      const [pdfjs, url] = await Promise.all([loadPdfjs(), resolve ? resolve(src) : src]);
      if (stopped) return;
      task = pdfjs.getDocument({ url, isEvalSupported: false });
      const loaded = await task.promise;
      if (!stopped) setDoc(loaded);
    })().catch(() => {
      if (!stopped) setFailed(true);
    });
    return () => {
      stopped = true;
      void task?.destroy().catch(() => {});
    };
  }, [src, resolve]);
  if (failed)
    return (
      <Text size='micro' variant='label' component='p'>
        not opened
      </Text>
    );
  return (
    <div aria-label={title} className={className + ' overflow-auto'}>
      {doc &&
        Array.from({ length: doc.numPages }, (_, i) => (
          <PreviewPage key={i} doc={doc} number={i + 1} />
        ))}
    </div>
  );
}

// Keep canvas buffers only for the visible pages and their immediate neighbours.
function PreviewPage({ doc, number }: { doc: PDFDocumentProxy; number: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let generation = 0;
    let task: RenderTask | undefined;
    function release() {
      generation++;
      task?.cancel();
      task = undefined;
      if (canvas) canvas.width = 0;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        release();
        if (!entry.isIntersecting) return;
        const current = generation;
        void (async () => {
          const page = await doc.getPage(number);
          if (current !== generation) return;
          const { width, height } = page.getViewport({ scale: 1 });
          const scale = Math.min(
            ((canvas.clientWidth || 800) * Math.min(devicePixelRatio, 2)) / width,
            4096 / Math.max(width, height),
          );
          const viewport = page.getViewport({ scale });
          canvas.style.aspectRatio = String(width / height);
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const canvasContext = canvas.getContext('2d');
          if (!canvasContext) throw new Error('canvas unavailable');
          task = page.render({ canvasContext, viewport });
          await task.promise;
        })().catch(() => {
          if (current === generation) setFailed(true);
        });
      },
      { root: canvas.parentElement, rootMargin: '500px' },
    );
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      release();
    };
  }, [doc, number]);
  if (failed)
    return (
      <Text size='micro' variant='label' component='p'>
        not opened
      </Text>
    );
  return <canvas ref={ref} className='block w-full' style={{ aspectRatio: '1 / 1.414' }} />;
}

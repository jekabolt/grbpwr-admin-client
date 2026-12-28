import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Chip, ChipRow } from 'ui';

// Keep the layout of the printed sheet independent of the screen and preview scale.
// The controls and overflow container disappear in print media.
export function DocumentPreview({
  children,
  landscape = false,
}: {
  children: ReactNode;
  landscape?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [available, setAvailable] = useState(0);
  const [actual, setActual] = useState(false);
  // A4 at CSS's 96 dpi, matching the fixed sheets in techpack/sheet.tsx.
  const width = landscape ? 1123 : 794;
  useLayoutEffect(() => {
    const node = viewport.current;
    const paper = sheet.current;
    if (!node || !paper) return;
    const measure = () => {
      setAvailable(node.clientWidth);
      setHeight(paper.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(paper);
    return () => observer.disconnect();
  }, []);
  const compact = available > 0 && available < width;
  const scroll = compact && actual;
  // CSS zoom changes small text metrics in WebKit. Scale the already laid out sheet.
  const scale = compact && !actual ? available / width : 1;
  return (
    <div className='min-w-0 print:contents'>
      {compact && (
        <ChipRow className='mb-2 print:hidden [&>button]:flex-1'>
          <Chip pressed={!actual} selected={!actual} onClick={() => setActual(false)}>
            fit width
          </Chip>
          <Chip pressed={actual} selected={actual} onClick={() => setActual(true)}>
            100 %
          </Chip>
        </ChipRow>
      )}
      <div
        ref={viewport}
        data-document-preview=''
        className='w-full overflow-x-auto print:contents'
        tabIndex={scroll ? 0 : undefined}
      >
        <div
          className='mx-auto print:contents'
          style={scale < 1 ? { height: Math.ceil(height * scale), overflow: 'clip' } : { width }}
        >
          <div
            ref={sheet}
            className='origin-top-left print:contents print:transform-none!'
            style={{ width, transform: scale < 1 ? `scale(${scale})` : undefined }}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

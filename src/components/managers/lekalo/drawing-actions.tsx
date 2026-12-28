import { useCadKeyboardHints } from './use-cad-keyboard-hints';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Button } from 'ui';

export function useCanvasAnchor(surfaceRef: RefObject<HTMLDivElement | null>, anchorSelector: string) {
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    const box = boxRef.current;
    const svg = surface?.querySelector('svg[data-sheet-viewport]');
    const anchor = svg?.querySelector(anchorSelector);
    const toolbar = surface?.querySelector('[data-lekalo-canvas-tools]');
    if (!surface || !box || !svg || !anchor) return;
    let frame = 0;
    const position = () => {
      const area = surface.getBoundingClientRect();
      const bounds = anchor.getBoundingClientRect();
      const x = (bounds.left + bounds.right) / 2 - area.left;
      const y = (bounds.top + bounds.bottom) / 2 - area.top;
      const minY = Math.max(8, (toolbar?.getBoundingClientRect().bottom ?? area.top) - area.top + 8);
      const maxY = Math.max(minY, area.height - box.offsetHeight - 52);
      const left = Math.max(8, Math.min(area.width - box.offsetWidth - 8,
        x + box.offsetWidth + 26 < area.width ? x + 16 : x - box.offsetWidth - 16));
      const above = y - box.offsetHeight - 16;
      const top = above >= minY ? above : y + 16;
      box.style.transform = `translate(${left}px, ${Math.max(minY, Math.min(maxY, top))}px)`;
      box.style.visibility = 'visible';
    };
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    const resize = new ResizeObserver(refresh);
    resize.observe(surface);
    resize.observe(box);
    if (toolbar) resize.observe(toolbar);
    const mutations = new MutationObserver(refresh);
    mutations.observe(svg, { attributes: true, attributeFilter: ['viewBox'] });
    mutations.observe(anchor, { attributes: true, attributeFilter: ['cx', 'cy'] });
    position();
    return () => { resize.disconnect(); mutations.disconnect(); cancelAnimationFrame(frame); };
  });

  return boxRef;
}

export function DrawingActions({
  surfaceRef, ready, closed, remaining, blocked, hint, error, onFinish, onCancel, onUndo, onDimension,
}: {
  surfaceRef: RefObject<HTMLDivElement | null>;
  ready: boolean;
  closed: boolean;
  remaining: number;
  blocked?: boolean;
  hint?: string;
  error: string;
  onFinish: () => void;
  onUndo: () => void;
  onDimension?: () => void;
  onCancel: () => void;
}) {
  const keyboardHints = useCadKeyboardHints();
  const boxRef = useCanvasAnchor(surfaceRef, '[data-drawing-finish-anchor]');
  return <div ref={boxRef} data-drawing-actions='' style={{ visibility: 'hidden' }}
    className='absolute top-0 left-0 z-30 flex max-w-[calc(100%-1rem)] flex-col gap-1 border border-borderColor bg-bgColor p-1.5'>
    {error && <span className='max-w-56 text-micro text-error' role='alert'>{error}</span>}
    <div className='flex flex-wrap items-center gap-1'>
      {!keyboardHints && <>
        <Button type='button' variant='secondary' size='xs' aria-label='Undo point' onClick={onUndo}>
          Undo
        </Button>
        {onDimension && <Button type='button' size='xs' variant='secondary' onClick={onDimension}>
          Length
        </Button>}
      </>}
      {blocked ? <span className='max-w-40 px-1 text-micro text-error' role='status'>
          Add a point to avoid crossing the outline.
        </span> : ready
        ? <Button type='button' variant='main' size='xs' title={keyboardHints ? 'Enter' : undefined} onClick={onFinish}>
            {closed ? 'Close shape' : 'Finish line'}
          </Button>
        : <span className='px-1 text-micro' role='status'>
            {hint ?? <>Add {remaining} {remaining === 1 ? 'point' : 'points'}</>}
          </span>}
      <Button type='button' variant='underline' size='xs' onClick={onCancel}>Cancel</Button>
    </div>
  </div>;
}

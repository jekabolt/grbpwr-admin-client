import { useLayoutEffect, type RefObject } from 'react';
import { Button } from 'ui';

export const fitPaper = { x: 0, y: 0, zoom: 1 };
export type PaperView = typeof fitPaper;
type XY = Pick<PaperView, 'x' | 'y'>;
type Update = (edit: (current: PaperView) => PaperView) => void;

const limit = (n: number, bound: number) => Math.max(-bound, Math.min(n, bound));

// Coordinates are fractions of the shared millimetre frame. Translations on
// the cutting table never enter this camera, even for independently laid sizes.
export function movePaper(view: PaperView, factor: number, from: XY = fitPaper, to: XY = from) {
  if (!Number.isFinite(factor) || factor <= 0) return view;
  const zoom = Math.max(1, Math.min(12, view.zoom * factor));
  if (zoom === 1) return fitPaper;
  const axis = (key: keyof XY) =>
    limit(view[key] + from[key] / view.zoom - to[key] / zoom, (1 - 1 / zoom) / 2);
  return { zoom, x: axis('x'), y: axis('y') };
}

export function paperBox(frame: XY & { w: number; h: number }, view: PaperView) {
  const { w, h } = frame;
  return [
    frame.x + (view.x - 0.5 / view.zoom) * w,
    frame.y + (view.y - 0.5 / view.zoom) * h,
    w / view.zoom,
    h / view.zoom,
  ].join(' ');
}

export function PaperZoom({ view, update }: { view: PaperView; update: Update }) {
  return (
    <div role='group' aria-label='Pattern scale' className='flex items-center gap-1'>
      <Button
        type='button'
        size='sm'
        variant='surface'
        aria-label='Zoom out on pattern'
        disabled={view.zoom === 1}
        onClick={() => update((v) => movePaper(v, 1 / 1.5))}
      >
        −
      </Button>
      <Button
        type='button'
        size='sm'
        variant='surface'
        aria-label='Fit pattern'
        className='tabular-nums min-w-16'
        onClick={() => update(() => fitPaper)}
      >
        {Math.round(view.zoom * 100)}%
      </Button>
      <Button
        type='button'
        size='sm'
        variant='surface'
        aria-label='Zoom in on pattern'
        disabled={view.zoom === 12}
        onClick={() => update((v) => movePaper(v, 1.5))}
      >
        +
      </Button>
    </div>
  );
}

export function usePaperGestures(
  ref: RefObject<SVGSVGElement | null>,
  update: Update,
  enabled: boolean,
) {
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg || !enabled) return;
    const contacts = new Map<number, XY>();
    const clear = () => contacts.clear();
    const point = (e: PointerEvent | WheelEvent) => ({ x: e.clientX, y: e.clientY });
    function change(from: XY, to: XY, factor: number) {
      const matrix = svg!.getScreenCTM();
      const box = svg!.viewBox.baseVal;
      if (!matrix || !(matrix.a > 0 && matrix.d > 0 && box.width && box.height)) return;
      const normalize = (p: XY) => ({
        x: ((p.x - matrix.e) / matrix.a - box.x) / box.width - 0.5,
        y: ((p.y - matrix.f) / matrix.d - box.y) / box.height - 0.5,
      });
      const a = normalize(from),
        b = normalize(to);
      update((v) => movePaper(v, factor, a, b));
    }
    function wheel(e: WheelEvent) {
      if (contacts.size || !e.deltaY) return;
      e.preventDefault();
      e.stopPropagation();
      const at = point(e);
      change(at, at, Math.exp(-limit(e.deltaY * (e.deltaMode === 1 ? 16 : 1), 400) * 0.002));
    }
    function down(e: PointerEvent) {
      if (e.target instanceof Element && e.target.closest('[data-align-choice]')) return;
      if ((e.button !== 0 && e.button !== 1) || contacts.size >= 2) return;
      contacts.set(e.pointerId, point(e));
      svg!.setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent) {
      const prev = contacts.get(e.pointerId);
      if (!prev) return;
      const next = point(e);
      const other = [...contacts.values()].find((p) => p !== prev);
      contacts.set(e.pointerId, next);
      if (!other) {
        if (svg!.dataset.patternZoom !== '1') change(prev, next, 1);
        return;
      }
      const center = (p: XY) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
      const distance = (p: XY) => Math.max(4, Math.hypot(p.x - other.x, p.y - other.y));
      change(center(prev), center(next), distance(next) / distance(prev));
    }
    const end = (e: PointerEvent) => contacts.delete(e.pointerId);
    svg.addEventListener('wheel', wheel, { passive: false });
    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('lostpointercapture', end);
    window.addEventListener('blur', clear);
    window.addEventListener('resize', clear);
    return () => {
      svg.removeEventListener('wheel', wheel);
      svg.removeEventListener('pointerdown', down);
      svg.removeEventListener('pointermove', move);
      svg.removeEventListener('pointerup', end);
      svg.removeEventListener('pointercancel', end);
      svg.removeEventListener('lostpointercapture', end);
      window.removeEventListener('blur', clear);
      window.removeEventListener('resize', clear);
    };
  }, [ref, update, enabled]);
}

import { Button } from 'ui';
import { MAX_ZOOM, MIN_ZOOM } from '../model/camera';

const BUTTON =
  'h-8 min-w-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 rounded-(--fj-radius-small) px-2 text-(--fj-ink) hover:bg-(--fj-hover) press:bg-(--fj-line) press:text-(--fj-ink) disabled:opacity-40 disabled:hover:bg-transparent';

export function ZoomControl({
  zoom,
  onStep,
  onReset,
  onFit,
}: {
  zoom: number;
  onStep: (dir: 1 | -1) => void;
  onReset: () => void;
  onFit: () => void;
}) {
  return (
    <div
      role='group'
      aria-label='Zoom'
      className='absolute bottom-3 right-3 max-xl:bottom-auto max-xl:top-18 flex h-12 items-center gap-0.5 rounded-(--fj-radius) bg-(--fj-surface) px-2 shadow-(--fj-elevation-200)'
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Button
        className={BUTTON}
        aria-label='Zoom out'
        disabled={zoom <= MIN_ZOOM}
        onClick={() => onStep(-1)}
      >
        −
      </Button>
      <Button
        className={`${BUTTON} min-w-12 text-center`}
        title='Zoom to 100% (Shift+0)'
        onClick={onReset}
      >
        {Math.round(zoom * 100)}%
      </Button>
      <Button
        className={BUTTON}
        aria-label='Zoom in'
        disabled={zoom >= MAX_ZOOM}
        onClick={() => onStep(1)}
      >
        +
      </Button>
      <span aria-hidden className='mx-1 h-6 w-px bg-(--fj-line)' />
      <Button
        className={`${BUTTON} text-micro uppercase tracking-label`}
        title='Zoom to fit (Shift+1)'
        onClick={onFit}
      >
        fit
      </Button>
    </div>
  );
}

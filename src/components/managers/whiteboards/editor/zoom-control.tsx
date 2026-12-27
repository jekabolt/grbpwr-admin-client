import { Button, MinusIcon, PlusIcon } from 'ui';
import { MAX_ZOOM, MIN_ZOOM } from '../model/camera';

const BUTTON = 'min-w-8 px-1';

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
      className='absolute bottom-2 right-2 max-xl:bottom-auto max-xl:top-18 flex items-center gap-1 border border-borderColor bg-bgColor p-1'
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Button
        variant='secondary'
        size='sm'
        className={BUTTON}
        aria-label='Zoom out'
        disabled={zoom <= MIN_ZOOM}
        onClick={() => onStep(-1)}
      >
        <MinusIcon aria-hidden className='size-4' />
      </Button>
      <Button
        variant='secondary'
        size='sm'
        className={`${BUTTON} min-w-14 text-center`}
        title='Zoom to 100% (Shift+0)'
        onClick={onReset}
      >
        {Math.round(zoom * 100)}%
      </Button>
      <Button
        variant='secondary'
        size='sm'
        className={BUTTON}
        aria-label='Zoom in'
        disabled={zoom >= MAX_ZOOM}
        onClick={() => onStep(1)}
      >
        <PlusIcon aria-hidden className='size-4' />
      </Button>
      <span aria-hidden className='mx-1 h-6 w-px bg-borderColor' />
      <Button
        variant='secondary'
        size='sm'
        className={`${BUTTON} px-2`}
        title='Zoom to fit (Shift+1)'
        onClick={onFit}
      >
        fit
      </Button>
    </div>
  );
}

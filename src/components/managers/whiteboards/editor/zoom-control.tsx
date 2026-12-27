import { ZoomControls } from 'components/shared/zoom-controls';
import { Button } from 'ui';
import { MAX_ZOOM, MIN_ZOOM } from '../model/camera';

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
      <ZoomControls
        onZoomOut={() => onStep(-1)}
        onZoomIn={() => onStep(1)}
        canZoomOut={zoom > MIN_ZOOM}
        canZoomIn={zoom < MAX_ZOOM}
      >
        <Button
          variant='secondary'
          size='sm'
          className='min-w-14 px-1 text-center tabular-nums'
          title='Zoom to 100% (Shift+0)'
          onClick={onReset}
        >
          {Math.round(zoom * 100)}%
        </Button>
      </ZoomControls>
      <span aria-hidden className='mx-1 h-6 w-px bg-borderColor' />
      <Button
        variant='secondary'
        size='sm'
        className='min-w-8 px-2'
        title='Zoom to fit (Shift+1)'
        onClick={onFit}
      >
        fit
      </Button>
    </div>
  );
}

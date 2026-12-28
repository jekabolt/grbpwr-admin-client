import { ZoomControls } from 'components/shared/zoom-controls';
import { Button, ResetIcon } from 'ui';
import { MAX_ZOOM, MIN_ZOOM } from '../model/camera';

export function ZoomControl({
  history,
  zoom,
  onStep,
  onReset,
  onFit,
}: {
  history?: { canUndo: boolean; canRedo: boolean; undo: (redo: boolean) => void };
  zoom: number;
  onStep: (dir: 1 | -1) => void;
  onReset: () => void;
  onFit: () => void;
}) {
  return (
    <div
      role='group'
      aria-label='Zoom'
      className='ui-command-strip absolute bottom-2 right-2 max-xl:bottom-auto max-xl:top-18 flex items-center gap-1 border border-borderColor bg-bgColor p-1'
      onPointerDown={(e) => e.stopPropagation()}
    >
      {history && (
        <>
          <span role='group' aria-label='History' className='flex gap-1 self-stretch'>
            {(['Undo', 'Redo'] as const).map((action) => (
              <Button
                key={action}
                type='button'
                variant='secondary'
                size='sm'
                className='flex w-8 sm:w-11 items-center justify-center p-0'
                title={action}
                aria-label={action}
                disabled={action === 'Undo' ? !history.canUndo : !history.canRedo}
                onClick={() => history.undo(action === 'Redo')}
              >
                <ResetIcon
                  aria-hidden
                  className={action === 'Redo' ? 'size-4 -scale-x-100' : 'size-4'}
                />
              </Button>
            ))}
          </span>
          <span aria-hidden className='sm:mx-1 h-6 w-px bg-borderColor' />
        </>
      )}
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
      <span aria-hidden className='sm:mx-1 h-6 w-px bg-borderColor' />
      <Button
        variant='secondary'
        size='sm'
        className='min-w-8 px-1 sm:px-2'
        title='Zoom to fit (Shift+1)'
        onClick={onFit}
      >
        fit
      </Button>
    </div>
  );
}

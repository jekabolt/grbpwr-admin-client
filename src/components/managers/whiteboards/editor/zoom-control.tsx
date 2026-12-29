import { ZoomControls } from 'components/shared/zoom-controls';
import { cn } from 'lib/utility';
import { Button, ResetIcon } from 'ui';
import { MAX_ZOOM, MIN_ZOOM } from '../model/camera';

export function ZoomControl({
  inline = false,
  history,
  zoom,
  onStep,
  onReset,
  onFit,
}: {
  inline?: boolean;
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
      className={cn(
        'ui-command-strip flex shrink-0 items-center gap-1',
        inline
          ? 'ml-1 border-l border-borderColor pl-2 max-[23.75rem]:[&_.ui-menu-row]:w-9 max-[22.5rem]:ml-0 max-[22.5rem]:border-0 max-[22.5rem]:pl-0'
          : 'absolute bottom-2 right-2 border border-borderColor bg-bgColor p-1 max-xl:bottom-auto max-xl:top-18',
        // Touch history needs room beside the centered dock even when an edit temporarily hides it.
        !inline &&
          'max-[84rem]:[@media(pointer:coarse)]:bottom-auto max-[84rem]:[@media(pointer:coarse)]:top-18',
      )}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {history && (
        <>
          <span
            role='group'
            aria-label='History'
            className={cn(
              'flex gap-1 self-stretch',
              inline &&
                'max-[30rem]:absolute max-[30rem]:top-full max-[30rem]:-right-px max-[30rem]:mt-2 max-[30rem]:border max-[30rem]:border-borderColor max-[30rem]:bg-bgColor max-[30rem]:p-1',
            )}
          >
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
          <span aria-hidden className='sm:mx-1 h-6 w-px bg-borderColor max-[30rem]:hidden' />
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
          className='min-w-14 px-1 text-center tabular-nums max-sm:w-12 max-sm:px-0!'
          title='Zoom to 100% (Shift+0)'
          onClick={onReset}
        >
          {zoom < 0.01 ? '<1' : Math.round(zoom * 100)}%
        </Button>
      </ZoomControls>
      <span aria-hidden className='sm:mx-1 h-6 w-px bg-borderColor max-[22.5rem]:hidden' />
      <Button
        variant='secondary'
        size='sm'
        className='min-w-8 px-1 max-[23.75rem]:w-9 max-sm:px-0! sm:px-2'
        title='Zoom to fit (Shift+1)'
        onClick={onFit}
      >
        fit
      </Button>
    </div>
  );
}

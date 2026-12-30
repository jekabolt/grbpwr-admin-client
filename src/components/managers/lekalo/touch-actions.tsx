import { useState } from 'react';
import { Button, DotsHorizontalIcon, GenericPopover, HandIcon, buttonVariants } from 'ui';
import type { MeasurementSurfaceViewPreset } from './vendor/components/shared/measurement-watertight-surface-v1-stage';

const directions = [
  ['Left', '←', -1, 0],
  ['Up', '↑', 0, 1],
  ['Down', '↓', 0, -1],
  ['Right', '→', 1, 0],
] as const;

export function FineMove({
  move,
  large = 10,
  labelled = false,
}: {
  move: (x: number, y: number) => void;
  large?: number;
  labelled?: boolean;
}) {
  const [big, setBig] = useState(false);
  const step = big ? large : 1;
  if (labelled)
    return (
      <div role='group' aria-label='Move handle in millimetres' className='grid grid-cols-2'>
        <div className='col-span-2 flex items-center justify-between pl-2'>
          <span>Move handle</span>
          <div className='flex'>
            {[1, large].map((n) => (
              <Button
                type='button'
                size='xs'
                variant='secondary'
                key={n}
                aria-pressed={step === n}
                onClick={() => setBig(n === large)}
              >
                {n} mm
              </Button>
            ))}
          </div>
        </div>
        {directions.map(([label, icon, x, y]) => (
          <Button
            type='button'
            size='xs'
            variant='secondary'
            key={label}
            aria-label={'Move ' + label.toLowerCase() + ' ' + step + ' mm'}
            onClick={() => move(x * step, y * step)}
          >
            {icon} {label.toLowerCase()} {step} mm
          </Button>
        ))}
      </div>
    );
  return (
    <div role='group' aria-label='Move in millimetres' className='flex items-center gap-1'>
      <Button
        type='button'
        size='xs'
        variant='secondary'
        className='min-h-8 flex-1 whitespace-nowrap'
        aria-label={`Step ${step} mm`}
        onClick={() => setBig(!big)}
      >
        {step} mm
      </Button>
      {directions.map(([label, icon, x, y]) => (
        <Button
          type='button'
          size='xs'
          variant='secondary'
          className='size-8 p-0 text-control'
          key={label}
          aria-label={`Move ${label.toLowerCase()} ${step} mm`}
          onClick={() => move(x * step, y * step)}
        >
          {icon}
        </Button>
      ))}
    </div>
  );
}

export function SheetTouchActions({
  count,
  pan,
  multi,
  onMode,
  select,
  move,
  layer,
  copy,
  paste,
  zoom,
  cancel,
  busy,
}: {
  count: number;
  pan: boolean;
  multi: boolean;
  onMode: (mode: 'pan' | 'multi' | 'edit') => void;
  select: (all: boolean) => void;
  move?: (dx: number, dy: number) => void;
  layer?: (side: 'over' | 'under') => void;
  copy?: () => boolean;
  paste?: () => boolean;
  zoom: (direction: 'in' | 'out' | 'fit') => void;
  cancel: () => void;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  function close() {
    setOpen(false);
  }
  return (
    <GenericPopover
      noTail
      open={open}
      onOpenChange={(next) => {
        if (next) setNotice('');
        setOpen(next);
      }}
      className='w-60'
      triggerProps={{
        'aria-label': 'Canvas actions',
        className: buttonVariants({
          size: 'xs',
          variant: pan || multi ? 'main' : 'secondary',
          className: 'grid! size-9 shrink-0 place-items-center p-0',
        }),
      }}
      contentProps={{ 'aria-label': 'Canvas actions' }}
      openElement={pan ? <HandIcon /> : multi ? <span>+{count}</span> : <DotsHorizontalIcon />}
    >
      <div className='grid gap-2 text-micro [&_button]:min-h-8'>
        <div className='grid grid-cols-3 gap-1'>
          <Button size='xs' variant='secondary' onClick={() => zoom('out')} aria-label='Zoom out'>
            −
          </Button>
          <Button
            size='xs'
            variant='secondary'
            onClick={() => {
              zoom('fit');
              close();
            }}
          >
            Fit
          </Button>
          <Button size='xs' variant='secondary' onClick={() => zoom('in')} aria-label='Zoom in'>
            +
          </Button>
        </div>
        <div className='grid grid-cols-2 gap-1'>
          <Button
            size='xs'
            variant={pan ? 'main' : 'secondary'}
            aria-pressed={pan}
            onClick={() => {
              onMode(pan ? 'edit' : 'pan');
              close();
            }}
          >
            Pan
          </Button>
          <Button
            size='xs'
            variant={multi ? 'main' : 'secondary'}
            aria-pressed={multi}
            onClick={() => {
              onMode(multi ? 'edit' : 'multi');
              close();
            }}
          >
            Multi-select
          </Button>
          <Button size='xs' variant='secondary' onClick={() => select(true)}>
            Select all
          </Button>
          <Button size='xs' variant='secondary' disabled={!count} onClick={() => select(false)}>
            Clear
          </Button>
        </div>
        {count > 0 && (
          <div className='grid gap-1 border-t border-hairline pt-2'>
            <span role='status'>{notice || `${count} selected`}</span>
            {move && <FineMove move={move} />}
            {(copy || paste) && (
              <div className='grid grid-cols-2 gap-1'>
                <Button
                  size='xs'
                  variant='secondary'
                  disabled={!copy}
                  onClick={() => setNotice(copy?.() ? 'Style copied' : 'Choose one piece')}
                >
                  Copy style
                </Button>
                <Button
                  size='xs'
                  variant='secondary'
                  disabled={!paste}
                  onClick={() => {
                    if (paste?.()) close();
                  }}
                >
                  Paste style
                </Button>
              </div>
            )}
            {layer && (
              <div className='grid grid-cols-2 gap-1'>
                <Button
                  size='xs'
                  variant='secondary'
                  onClick={() => {
                    layer('over');
                    close();
                  }}
                >
                  Layer over
                </Button>
                <Button
                  size='xs'
                  variant='secondary'
                  onClick={() => {
                    layer('under');
                    close();
                  }}
                >
                  Layer under
                </Button>
              </div>
            )}
          </div>
        )}
        {busy && (
          <Button
            size='xs'
            variant='underline'
            onClick={() => {
              close();
              cancel();
            }}
          >
            Cancel tool
          </Button>
        )}
      </div>
    </GenericPopover>
  );
}

const views = [
  ['front', 'Front'],
  ['back', 'Back'],
  ['left', 'Left'],
  ['side', 'Right'],
  ['left-front', 'Front left'],
  ['right-front', 'Front right'],
  ['top', 'Top'],
  ['bottom', 'Bottom'],
] as const;

export function CameraActions({
  view,
  zoom,
  orbit,
  toggleOrbit,
  allowOrbit,
  allowMulti,
  multi,
  toggleMulti,
  close,
}: {
  view: (preset: MeasurementSurfaceViewPreset) => void;
  zoom: (factor: number) => void;
  orbit: boolean;
  toggleOrbit: () => void;
  allowOrbit: boolean;
  allowMulti: boolean;
  multi: boolean;
  toggleMulti: () => void;
  close: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className='col-span-2 grid gap-1 [&_button]:min-h-8'>
      <Button
        size='xs'
        variant={expanded ? 'main' : 'secondary'}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        Camera
      </Button>
      {expanded && (
        <div role='group' aria-label='Camera views' className='grid grid-cols-2 gap-1'>
          {views.map(([key, label]) => (
            <Button
              size='xs'
              key={key}
              variant='secondary'
              onClick={() => {
                view(key);
                close();
              }}
            >
              {label}
            </Button>
          ))}
          <Button size='xs' variant='secondary' onClick={() => zoom(1.15)}>
            Zoom out
          </Button>
          <Button size='xs' variant='secondary' onClick={() => zoom(1 / 1.15)}>
            Zoom in
          </Button>
          <Button
            size='xs'
            variant={orbit ? 'main' : 'secondary'}
            disabled={!allowOrbit}
            aria-pressed={orbit}
            onClick={() => {
              toggleOrbit();
              close();
            }}
          >
            Orbit only
          </Button>
          <Button
            size='xs'
            variant={multi ? 'main' : 'secondary'}
            disabled={!allowMulti}
            aria-pressed={multi}
            onClick={() => {
              toggleMulti();
              close();
            }}
          >
            Multi-select
          </Button>
        </div>
      )}
    </div>
  );
}

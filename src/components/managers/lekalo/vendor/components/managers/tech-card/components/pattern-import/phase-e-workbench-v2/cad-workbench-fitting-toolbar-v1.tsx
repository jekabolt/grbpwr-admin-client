import {
  useCallback,
  useId,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import {
  Button,
  ChevronDownIcon,
  CursorArrowIcon,
  DotsHorizontalIcon,
  GenericPopover,
  HandIcon,
  Input,
  LayersIcon,
  RotateCounterClockwiseIcon,
  RulerSquareIcon,
  Text,
} from 'ui';

import type { FittingTool } from './cad-workbench-fitting-placement-v1';

const TOOLS = [
  { value: 'select', icon: CursorArrowIcon, label: 'Select', hint: 'Select a piece' },
  { value: 'move', icon: HandIcon, label: 'Move', hint: 'Drag a piece across the view' },
  { value: 'depth', icon: LayersIcon, label: 'Depth', hint: 'Drag up or down to change depth' },
] as const;
const AXES = ['x', 'y', 'z'] as const;
type FittingAxis = (typeof AXES)[number];

type Props = Readonly<{
  tool: FittingTool;
  onToolChange: (tool: FittingTool) => void;
  axis: FittingAxis;
  onAxisChange: (axis: FittingAxis) => void;
  canTransform: boolean;
  hasUnsavedChanges?: boolean;
  precision?: {
    pieceLabel: string;
    values: readonly [number, number, number];
    onChange: (index: 0 | 1 | 2, value: number) => void;
  };
  status?: ReactNode;
  statusError?: boolean;
  children?: ReactNode;
  settings?: ReactNode | ((close: () => void) => ReactNode);
  settingsTriggerRef?: Ref<HTMLButtonElement>;
  options?: ReactNode;
  mannequin?: ReactNode;
  selectionActions?: ReactNode;
  clearBottomDock?: boolean;
}>;

export function CadWorkbenchFittingToolbarV1({
  tool,
  onToolChange,
  axis,
  onAxisChange,
  canTransform,
  hasUnsavedChanges,
  precision,
  status,
  statusError,
  children,
  settings,
  settingsTriggerRef,
  options,
  mannequin,
  selectionActions,
  clearBottomDock,
}: Props) {
  const id = useId();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [compact, setCompact] = useState(true);
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 600));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const unit = tool === 'rotate' ? '°' : 'mm';
  function commit(event: FocusEvent<HTMLInputElement>, index: 0 | 1 | 2, displayed: string) {
    const field = event.currentTarget;
    if (field.value === displayed) return;
    if (
      !field.validity.valid ||
      field.value.trim() === '' ||
      !Number.isFinite(field.valueAsNumber)
    ) {
      field.value = displayed;
      return;
    }
    precision?.onChange(index, field.valueAsNumber);
  }
  function finish(event: KeyboardEvent<HTMLInputElement>, displayed: string) {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') event.currentTarget.value = displayed;
    event.currentTarget.blur();
  }

  return (
    <div className='pointer-events-none absolute inset-0 z-10' data-cad-fitting-toolbar=''>
      {canTransform && (
        <div className='@container/arrange absolute inset-x-2 top-14 flex justify-center'>
          <div
            role='group'
            aria-label='3D piece tools'
            className='ui-command-strip pointer-events-auto flex max-w-full items-stretch gap-1 border border-borderColor bg-bgColor p-1 [&>button]:flex! [&>button]:items-center [&>button]:justify-center [&>button]:min-h-8 [&>button]:gap-1 [&>button]:text-control [&>button]:uppercase'
          >
            {TOOLS.map(({ value, label, icon: Icon, hint }) => (
              <Button
                key={value}
                type='button'
                size='xs'
                variant={tool === value ? 'main' : 'secondary'}
                aria-pressed={tool === value}
                title={hint}
                aria-label={label}
                className='@max-[26rem]/arrange:w-8 @max-[26rem]/arrange:px-0!'
                onClick={() => onToolChange(value)}
              >
                <Icon width={16} height={16} aria-hidden />
                <span className='@max-[26rem]/arrange:hidden'>{label}</span>
              </Button>
            ))}
            <GenericPopover
              noTail
              triggerProps={{ asChild: true }}
              contentProps={{ side: 'bottom', 'aria-label': 'Rotation controls' }}
              onOpenChange={(open) => {
                if (open) onToolChange('rotate');
              }}
              openElement={
                <Button
                  type='button'
                  size='xs'
                  variant={tool === 'rotate' ? 'main' : 'secondary'}
                  aria-pressed={tool === 'rotate'}
                  aria-label='Rotate'
                  title='Drag to rotate around the selected axis'
                >
                  <RotateCounterClockwiseIcon width={16} height={16} aria-hidden />
                  <span className='@max-[26rem]/arrange:hidden'>Rotate</span>
                  {axis.toUpperCase()}
                  <ChevronDownIcon width={12} height={12} aria-hidden />
                </Button>
              }
            >
              <div className='grid gap-2'>
                <Text component='span' size='micro'>
                  Rotation axis
                </Text>
                <div
                  role='group'
                  aria-label='Drag rotation axis'
                  className='grid grid-cols-3 gap-1'
                >
                  {AXES.map((value) => (
                    <Button
                      key={value}
                      type='button'
                      size='xs'
                      variant={axis === value ? 'main' : 'secondary'}
                      aria-pressed={axis === value}
                      aria-label={`Rotate around ${value.toUpperCase()}`}
                      className='min-h-8'
                      onClick={() => onAxisChange(value)}
                    >
                      {value.toUpperCase()}
                    </Button>
                  ))}
                </div>
                {precision ? (
                  <div className='grid grid-cols-2 gap-1'>
                    {[-15, 15].map((step) => (
                      <Button
                        key={step}
                        type='button'
                        size='xs'
                        variant='secondary'
                        className='min-h-8'
                        onClick={() => {
                          const index = AXES.indexOf(axis) as 0 | 1 | 2;
                          precision.onChange(index, precision.values[index] + step);
                        }}
                      >
                        {step > 0 ? '+' : '−'}15°
                      </Button>
                    ))}
                  </div>
                ) : (
                  <Text component='span' size='micro'>
                    Drag a piece to rotate it.
                  </Text>
                )}
              </div>
            </GenericPopover>
            <GenericPopover
              key={tool}
              noTail
              triggerProps={{ asChild: true }}
              contentProps={{ side: 'bottom', align: 'end', 'aria-label': 'Exact transform' }}
              openElement={
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  disabled={!precision}
                  className='w-8 px-0!'
                  aria-label='Exact values'
                  title={precision ? 'Exact values' : 'Select a piece and a transform first'}
                >
                  <RulerSquareIcon width={16} height={16} aria-hidden />
                </Button>
              }
            >
              {precision && (
                <div className='grid gap-2'>
                  <Text component='span' size='micro' className='break-words font-bold'>
                    {precision.pieceLabel} · {tool === 'rotate' ? 'Rotation' : 'Position'} ({unit})
                  </Text>
                  {AXES.map((value, i) => {
                    const index = i as 0 | 1 | 2;
                    const displayed = String(Number(precision.values[index].toFixed(3)));
                    const name = `${id}-${value}`;
                    return (
                      <label
                        key={value}
                        htmlFor={name}
                        className='flex items-center gap-2 text-control'
                      >
                        {value.toUpperCase()}
                        <Input
                          name={name}
                          key={`${precision.pieceLabel}:${displayed}`}
                          type='number'
                          step='any'
                          defaultValue={displayed}
                          aria-label={`${tool === 'rotate' ? 'Rotate' : 'Move'} ${value.toUpperCase()} (${unit})`}
                          className='min-h-8 tabular-nums'
                          onBlur={(event: FocusEvent<HTMLInputElement>) =>
                            commit(event, index, displayed)
                          }
                          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) =>
                            finish(event, displayed)
                          }
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </GenericPopover>
          </div>
        </div>
      )}
      <div
        ref={measure}
        className={`@container/playback pointer-events-none absolute right-2 left-2 flex flex-col items-center gap-1 [&>*]:pointer-events-auto ${clearBottomDock ? 'bottom-[var(--cad-dock,3rem)]' : 'bottom-2'}`}
      >
        {selectionActions}
        <div
          role='group'
          aria-label='Fitting playback'
          className='ui-command-strip flex max-w-full items-stretch justify-center gap-1 border border-borderColor bg-bgColor p-1 [&>button]:min-h-8 [&>button]:whitespace-nowrap [&>button:not([data-fitting-state])]:shrink-0'
        >
          {children}
          {!compact && options}
          {mannequin}
          {(settings || (compact && options)) && (
            <GenericPopover
              noTail
              triggerRef={settingsTriggerRef}
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              triggerProps={{ asChild: true }}
              contentProps={{ side: 'top', align: 'end', 'aria-label': 'Fitting settings' }}
              openElement={
                <Button
                  size='xs'
                  variant='secondary'
                  aria-label='Fitting settings'
                  className='grid size-8 place-items-center p-0'
                >
                  <DotsHorizontalIcon aria-hidden width={16} height={16} />
                </Button>
              }
            >
              <div className='grid w-full gap-1'>
                {compact && options && (
                  <div className='grid grid-cols-2 gap-1 [&>button]:min-h-8 [&>button:last-child:nth-child(odd)]:col-span-2'>
                    {options}
                  </div>
                )}
                <div className='grid grid-cols-2 gap-1 [&>button]:min-h-8'>
                  {typeof settings === 'function'
                    ? settings(() => setSettingsOpen(false))
                    : settings}
                </div>
              </div>
            </GenericPopover>
          )}
        </div>
        {(status || hasUnsavedChanges) && (
          <div className='flex flex-wrap gap-x-3 border border-borderColor bg-bgColor px-2 py-1'>
            {hasUnsavedChanges && (
              <Text component='span' size='micro' variant='label' role='status'>
                Unsaved placement
              </Text>
            )}
            {status && (
              <Text
                component='span'
                size='micro'
                variant={statusError ? 'errorLabel' : 'label'}
                role={statusError ? 'alert' : 'status'}
                className='break-words [overflow-wrap:anywhere]'
              >
                {status}
              </Text>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

import { useId, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Button, Chip, Input, Text } from 'ui';

const TOOLS = ['select', 'move', 'rotate'] as const;
const AXES = ['x', 'y', 'z'] as const;
const CAPTION = { select: 'Select', move: 'Move', rotate: 'Rotate' };
type FittingTool = (typeof TOOLS)[number];
type FittingAxis = (typeof AXES)[number];

type Props = Readonly<{
  tool: FittingTool;
  onToolChange: (tool: FittingTool) => void;
  axis: FittingAxis;
  onAxisChange: (axis: FittingAxis) => void;
  canTransform: boolean;
  placementHeader?: ReactNode;
  hasUnsavedChanges?: boolean;
  precision?: {
    pieceLabel: string;
    values: readonly [number, number, number];
    onChange: (index: 0 | 1 | 2, value: number) => void;
  };
  status?: ReactNode;
  statusError?: boolean;
  children?: ReactNode;
  settings?: ReactNode;
  selectionActions?: ReactNode;
  clearBottomDock?: boolean;
}>;

export function CadWorkbenchFittingToolbarV1({
  tool,
  onToolChange,
  axis,
  onAxisChange,
  canTransform,
  placementHeader,
  hasUnsavedChanges,
  precision,
  status,
  statusError,
  children,
  settings,
  selectionActions,
  clearBottomDock,
}: Props) {
  const id = useId();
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
      {(canTransform || placementHeader) && (
        <div
          className={`pointer-events-auto absolute left-3 max-w-[calc(100%-1.5rem)] space-y-1 ${placementHeader ? 'top-12' : 'top-3'}`}
        >
          {placementHeader}
          {canTransform && (
            <div className='flex flex-wrap items-center gap-x-2 gap-y-1 border border-borderColor bg-bgColor px-2 py-1'>
              {canTransform && (
                <div role='group' aria-label='3D piece tools' className='flex items-center gap-0.5'>
                  {TOOLS.map((value) => (
                    <Chip
                      key={value}
                      className='min-h-7 justify-center'
                      selected={tool === value}
                      pressed={tool === value}
                      title={
                        value === 'move'
                          ? 'Drag to move. Hold Shift to change depth.'
                          : value === 'rotate'
                            ? 'Drag around the selected axis. Hold Shift to roll.'
                            : undefined
                      }
                      onClick={() => onToolChange(value)}
                    >
                      {CAPTION[value]}
                    </Chip>
                  ))}
                </div>
              )}
              {tool === 'rotate' && canTransform && (
                <div
                  role='group'
                  aria-label='Drag rotation axis'
                  className='flex items-center gap-0.5'
                >
                  {AXES.map((value) => (
                    <Chip
                      key={value}
                      className='min-h-7 min-w-6 justify-center'
                      selected={axis === value}
                      pressed={axis === value}
                      aria-label={`Rotate around ${value.toUpperCase()}`}
                      onClick={() => onAxisChange(value)}
                    >
                      {value}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
          )}
          {canTransform && precision && tool !== 'select' && (
            <div
              role='group'
              aria-label={`Exact ${tool === 'rotate' ? 'rotation' : 'position'} for ${precision.pieceLabel}`}
              className='flex flex-wrap items-center gap-x-2 gap-y-1 border border-borderColor bg-bgColor px-2 py-1'
            >
              <Text component='span' size='micro' className='font-bold'>
                {precision.pieceLabel}
              </Text>
              {AXES.map((value, i) => {
                const index = i as 0 | 1 | 2;
                const displayed = String(Number(precision.values[index].toFixed(3)));
                const name = `${id}-${value}`;
                return (
                  <div key={value} className='flex items-center gap-1'>
                    <label htmlFor={name} className='text-micro font-bold uppercase'>
                      {value}
                    </label>
                    <Input
                      name={name}
                      key={`${precision.pieceLabel}:${tool}:${displayed}`}
                      type='number'
                      step='any'
                      defaultValue={displayed}
                      aria-label={`${CAPTION[tool]} ${value.toUpperCase()} (${unit})`}
                      className='w-16 tabular-nums'
                      onBlur={(event: FocusEvent<HTMLInputElement>) =>
                        commit(event, index, displayed)
                      }
                      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) =>
                        finish(event, displayed)
                      }
                    />
                  </div>
                );
              })}
              <Text component='span' size='micro' variant='label'>
                {unit}
              </Text>
            </div>
          )}
        </div>
      )}
      <div
        className={`pointer-events-none absolute right-2 left-2 flex flex-col items-end gap-1 [&>*]:pointer-events-auto ${clearBottomDock ? 'bottom-[var(--cad-dock,3rem)]' : 'bottom-2'}`}
      >
        {selectionActions}
        <div className='ui-command-strip flex max-w-full flex-wrap items-stretch justify-end gap-1 border border-borderColor bg-bgColor p-1 [&>button]:min-h-8 [@media(pointer:coarse)]:[&>button]:min-h-11 [@media(pointer:coarse)]:[&>button]:min-w-11'>
          {children}
          {settings}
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

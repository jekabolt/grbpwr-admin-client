import { useCallback, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  Button,
  DotsHorizontalIcon,
  GenericPopover,
  Input,
  Select,
  Text,
  Tooltip,
  TooltipProvider,
  TrashIcon,
} from 'ui';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { isPatternSlotKey, shirtPatternSlots, type PatternSlotKey } from './pattern-slots';
import { fuseWeights, type FuseWeight } from './reinforcement';

const stiffness = { Light: 'soft', Medium: 'medium', Heavy: 'firm' };

type Icon = 'eye' | 'hidden' | 'lock' | 'unlock' | 'fit' | 'mirror' | 'lining' | 'copy' | 'pencil';

export function InspectorIcon({ kind }: { kind: Icon }) {
  const paths: Record<Icon, string> = {
    eye: 'M1 9c4-7 12-7 16 0-4 7-12 7-16 0Zm10 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    hidden: 'm2 2 14 14M2 9a11 11 0 0 0 10 5m3-2 2-3a10 10 0 0 0-11-4',
    lock: 'M5 8h8v8H5zM6 8V5a3 3 0 0 1 6 0v3',
    unlock: 'M5 8h8v8H5zM6 8V5a3 3 0 0 1 6 0',
    fit: 'M2 6V2h4m6 0h4v4m0 6v4h-4m-6 0H2v-4',
    mirror: 'M9 2v14M2 13h4V5L2 13Zm14 0h-4V5l4 8Z',
    lining: 'm2 7 7-4 7 4-7 4-7-4Zm0 4 7 4 7-4',
    copy: 'M5 5h10v10H5zM2 12V2h10',
    pencil: 'm3 15 1-4 8-8 3 3-8 8-4 1Zm7-10 3 3',
  };
  return (
    <svg
      viewBox='0 0 18 18'
      width={16}
      height={16}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.45'
      strokeLinejoin='round'
      strokeLinecap='round'
      aria-hidden
    >
      <path d={paths[kind]} />
    </svg>
  );
}

export const pieceActionGrid =
  'grid min-h-8 w-full min-w-0 grid-cols-[1rem_minmax(0,1fr)_1rem] items-center gap-x-2 px-1!';
export const pieceActionRow =
  pieceActionGrid + ' text-left text-control! normal-case! hover:bg-pageBg';

function commitOnEnter(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key === 'Enter') event.currentTarget.blur();
  if (event.key === 'Escape') {
    event.currentTarget.value = event.currentTarget.defaultValue;
    event.currentTarget.blur();
  }
}

// Follow the sheet width, including when a split pane is resized without a window resize.
export function PieceToolbar({
  name,
  children,
  otherActions,
  focusActions,
  deleteButton,
}: {
  name: string;
  children: ReactNode;
  otherActions: ReactNode;
  focusActions: ReactNode;
  deleteButton: ReactNode;
}) {
  const [compact, setCompact] = useState(true);
  const [open, setOpen] = useState(false);
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 600));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={measure}
      className='pointer-events-none absolute inset-x-2 bottom-[var(--cad-dock,3rem)] z-10 flex justify-center'
    >
      <div
        role='toolbar'
        aria-label='Selected pattern piece'
        className='ui-command-strip pointer-events-auto flex max-w-full items-center gap-1 border border-borderColor bg-bgColor p-1'
      >
        <span
          role='status'
          title={name}
          className='min-w-0 max-w-36 truncate border-r border-hairline px-2 text-micro font-bold'
        >
          {name}
        </span>
        {children}
        {!compact && otherActions}
        {(compact || focusActions) && (
          <GenericPopover
            noTail
            open={open}
            onOpenChange={setOpen}
            triggerProps={{
              'aria-label': 'More piece actions',
              className: 'flex size-8 shrink-0 items-center justify-center hover:bg-pageBg',
            }}
            openElement={<DotsHorizontalIcon width={16} height={16} aria-hidden />}
            contentProps={{ side: 'top', align: 'end', 'aria-label': 'Piece actions' }}
          >
            <div
              className='grid [&_button]:text-left'
              onClick={(event) => {
                if ((event.target as Element).closest('button:enabled')) setOpen(false);
              }}
            >
              {compact && otherActions}
              {focusActions}
            </div>
          </GenericPopover>
        )}
        <div className='shrink-0 border-l border-hairline pl-1'>{deleteButton}</div>
      </div>
    </div>
  );
}

export function DeletePieceButton({
  disabled,
  deleteReason,
  onDelete,
}: {
  disabled?: boolean;
  deleteReason?: string;
  onDelete: () => void;
}) {
  return (
    <Tooltip
      trigger={
        <span
          className='ml-auto shrink-0'
          tabIndex={deleteReason ? 0 : undefined}
          aria-label={deleteReason || undefined}
        >
          <Button
            type='button'
            size='xs'
            variant='default'
            className='flex size-8 items-center justify-center p-0 text-error hover:bg-pageBg'
            aria-label='Delete piece'
            disabled={disabled || Boolean(deleteReason)}
            onClick={onDelete}
          >
            <TrashIcon width={16} height={16} aria-hidden />
          </Button>
        </span>
      }
    >
      {deleteReason || 'Delete piece'}
    </Tooltip>
  );
}

export function ShirtPieceInspector({
  name,
  canvasLabel,
  grain,
  quantity,
  slot,
  hidden,
  locked,
  disabled,
  deleteReason,
  canCreateLining,
  allowance,
  canEditAllowance,
  allowanceVisible,
  onToggleAllowance,
  fusing,
  order,
  onOrder,
  weightGsm,
  unresolvedSeams,
  attachmentNotice,
  fuseWeight,
  onFuseWeight,
  onName,
  onCanvasLabel,
  onGrain,
  onQuantity,
  onSlot,
  onToggleVisibility,
  onToggleLock,
  onFit,
  onDelete,
  onAllowance,
  mirror,
  onLining,
  onFacing,
  onDuplicate,
  onDetach,
}: {
  name: string;
  canvasLabel: string;
  grain?: number;
  quantity: number;
  slot?: PatternSlotKey;
  weightGsm?: number;
  unresolvedSeams?: number;
  attachmentNotice?: 'no joining seam' | 'unattached group';
  order?: number;
  fuseWeight?: FuseWeight;
  onFuseWeight?: (weight?: FuseWeight) => void;
  onOrder?: (value?: number) => void;
  hidden?: boolean;
  locked?: boolean;
  disabled: boolean;
  deleteReason?: string;
  canCreateLining: boolean;
  allowance?: number | string;
  canEditAllowance: boolean;
  allowanceVisible: boolean;
  onToggleAllowance: () => void;
  fusing?: ReactNode;
  onName: (name: string) => void;
  onCanvasLabel: (label: string) => void;
  onGrain: (angle: number) => void;
  onQuantity: (quantity: number) => void;
  onSlot: (slot: PatternSlotKey) => void;
  onToggleVisibility: () => void;
  onToggleLock: () => void;
  onFit: () => void;
  onDelete: () => void;
  onAllowance: (mm: number) => void;
  mirror?: ReactNode;
  onLining: () => void;
  onFacing?: (trigger: HTMLButtonElement) => void;
  onDuplicate: () => void;
  onDetach?: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const numberClass = 'h-8 w-20 text-right tabular-nums';
  const actionClass = 'flex h-8 w-8 shrink-0 items-center justify-center p-0';
  const actions = [
    {
      label: hidden ? 'Show in 3D' : 'Hide in 3D',
      icon: hidden ? 'hidden' : 'eye',
      pressed: Boolean(hidden),
      onClick: onToggleVisibility,
    },
    {
      label: locked ? 'Unlock movement' : 'Lock movement',
      icon: locked ? 'lock' : 'unlock',
      pressed: Boolean(locked),
      onClick: onToggleLock,
    },
    { label: 'Fit piece', icon: 'fit', pressed: undefined, onClick: onFit },
  ] as const;
  return (
    <TooltipProvider delayDuration={260}>
      <section aria-label='Selected pattern piece' className='space-y-3 pb-2'>
        <div className='flex min-h-8 items-center gap-1'>
          {renaming ? (
            <Input
              autoFocus
              aria-label='Piece name'
              defaultValue={name}
              maxLength={80}
              onKeyDown={commitOnEnter}
              onBlur={(event: FocusEvent<HTMLInputElement>) => {
                const next = event.currentTarget.value.trim();
                setRenaming(false);
                if (next && next !== name) onName(next);
              }}
            />
          ) : (
            <>
              <Text component='h3' size='control' className='min-w-0 break-words font-bold'>
                {name}
              </Text>
              <Tooltip
                trigger={
                  <Button
                    type='button'
                    size='xs'
                    variant='default'
                    aria-label='Rename piece'
                    disabled={disabled}
                    className={
                      actionClass + ' text-labelColor hover:bg-pageBg hover:text-textColor'
                    }
                    onClick={() => setRenaming(true)}
                  >
                    <InspectorIcon kind='pencil' />
                  </Button>
                }
              >
                Rename piece
              </Tooltip>
            </>
          )}
        </div>
        <label className='flex items-center justify-between gap-2 text-micro'>
          Canvas label
          <Input
            key={canvasLabel}
            defaultValue={canvasLabel}
            maxLength={80}
            className='h-7 w-32'
            disabled={disabled}
            onKeyDown={commitOnEnter}
            onBlur={(event: FocusEvent<HTMLInputElement>) => {
              const next = event.currentTarget.value.trim();
              if (next && next !== canvasLabel) onCanvasLabel(next);
              else event.currentTarget.value = canvasLabel;
            }}
          />
        </label>
        <div role='group' aria-label='Piece actions' className='flex items-center gap-1'>
          {actions.map(({ label, icon, pressed, onClick }) => (
            <Tooltip
              key={icon}
              trigger={
                <Button
                  type='button'
                  size='xs'
                  variant={pressed ? 'main' : 'default'}
                  className={actionClass + (pressed ? '' : ' hover:bg-pageBg')}
                  aria-label={label}
                  aria-pressed={pressed}
                  disabled={disabled}
                  onClick={onClick}
                >
                  <InspectorIcon kind={icon} />
                </Button>
              }
            >
              {label}
            </Tooltip>
          ))}
          <DeletePieceButton disabled={disabled} deleteReason={deleteReason} onDelete={onDelete} />
        </div>
        <div
          role='group'
          aria-label='Cutting and materials'
          className='grid gap-2 border-t border-hairline pt-3'
        >
          <Text component='h4' size='micro' className='font-bold'>
            Cutting &amp; materials
          </Text>
          <div className='flex items-center justify-between gap-2 text-control'>
            <label htmlFor='shirt-inspector-quantity'>Cut quantity</label>
            <div className='flex items-center gap-1'>
              <Button
                type='button'
                size='xs'
                variant='secondary'
                aria-label='Decrease cut quantity'
                className='min-h-8 min-w-8'
                disabled={disabled || quantity <= 1}
                onClick={() => onQuantity(quantity - 1)}
              >
                −
              </Button>
              <Input
                id='shirt-inspector-quantity'
                key={quantity}
                defaultValue={quantity}
                type='number'
                min={1}
                max={99}
                step={1}
                className='h-8 w-12 [appearance:textfield] text-center tabular-nums [&::-webkit-inner-spin-button]:appearance-none'
                disabled={disabled}
                onKeyDown={commitOnEnter}
                onBlur={(event: FocusEvent<HTMLInputElement>) => {
                  const value = event.currentTarget.valueAsNumber;
                  if (Number.isInteger(value) && value >= 1 && value <= 99) {
                    if (value !== quantity) onQuantity(value);
                  } else event.currentTarget.value = String(quantity);
                }}
              />
              <Button
                type='button'
                size='xs'
                variant='secondary'
                aria-label='Increase cut quantity'
                className='min-h-8 min-w-8'
                disabled={disabled || quantity >= 99}
                onClick={() => onQuantity(quantity + 1)}
              >
                +
              </Button>
            </div>
          </div>
          <label className='grid gap-1 text-control'>
            <span className='flex justify-between'>
              layer{weightGsm && <span>{weightGsm} g/m²</span>}
            </span>
            <Select
              name='pattern-slot'
              aria-label='layer'
              value={slot ?? PURPOSE.main}
              items={Object.values(shirtPatternSlots).map(({ scopeKey, label }) => ({
                value: scopeKey,
                label: <span className='normal-case'>{label}</span>,
              }))}
              onValueChange={(value) => {
                if (isPatternSlotKey(value)) onSlot(value);
              }}
              disabled={disabled}
            />
          </label>
          {(!!unresolvedSeams || attachmentNotice) && (
            <Text component='p' size='micro' className='m-0 text-labelColor'>
              {unresolvedSeams
                ? `${unresolvedSeams} unresolved ${unresolvedSeams === 1 ? 'seam' : 'seams'}`
                : attachmentNotice}
            </Text>
          )}
          {onOrder && slot !== PURPOSE.interfacing && (
            <label className='flex items-center justify-between gap-2 text-control'>
              layer order
              <Input
                key={order ?? 'auto'}
                defaultValue={order ?? ''}
                placeholder='—'
                type='number'
                step={1}
                className='h-8 w-20 tabular-nums'
                disabled={disabled}
                onKeyDown={commitOnEnter}
                onBlur={(event: FocusEvent<HTMLInputElement>) => {
                  const field = event.currentTarget;
                  if (field.value === '' && !field.validity.badInput) {
                    if (order !== undefined) onOrder(undefined);
                  } else if (Number.isSafeInteger(field.valueAsNumber)) {
                    if (order !== field.valueAsNumber) onOrder(field.valueAsNumber);
                  } else field.value = field.defaultValue;
                }}
              />
            </label>
          )}
          {onFuseWeight && (
            <label className='grid gap-1 text-control'>
              stiffness
              <Select
                name='fuse-weight'
                aria-label='stiffness'
                value={fuseWeight ?? 'unset'}
                items={['unset', ...fuseWeights].map((value) => ({
                  value,
                  label: (
                    <span className='normal-case'>
                      {value === 'unset' ? 'unset' : stiffness[value as FuseWeight]}
                    </span>
                  ),
                }))}
                onValueChange={(value) => onFuseWeight(fuseWeights.find((w) => w === value))}
                disabled={disabled}
              />
            </label>
          )}
          {fusing}
        </div>
        <div
          role='group'
          aria-label='Piece operations'
          className='grid border-t border-hairline pt-3'
        >
          <Text component='h4' size='micro' className='mb-1 font-bold'>
            Piece operations
          </Text>
          {mirror}
          {(
            [
              [
                'Create lining',
                'Create lining linked to this piece',
                'lining',
                onLining,
                !canCreateLining,
              ],
              ['Duplicate piece', 'Duplicate this piece', 'copy', onDuplicate, false],
            ] as const
          ).map(([label, hint, icon, onClick, blocked]) => (
            <Tooltip
              key={icon}
              trigger={
                <span className='block'>
                  <Button
                    type='button'
                    size='xs'
                    variant='default'
                    disabled={disabled || blocked}
                    className={pieceActionRow}
                    aria-label={hint}
                    onClick={onClick}
                  >
                    <InspectorIcon kind={icon} />
                    <span>{label}</span>
                  </Button>
                </span>
              }
            >
              {blocked ? 'This piece already has a linked lining or belongs to one' : hint}
            </Tooltip>
          ))}
          {onFacing && (
            <Button
              type='button'
              size='xs'
              variant='default'
              disabled={disabled}
              className={pieceActionRow}
              onClick={(event: React.MouseEvent<HTMLButtonElement>) =>
                onFacing(event.currentTarget)
              }
            >
              <InspectorIcon kind='copy' />
              <span>Create facing from edge</span>
            </Button>
          )}
          {onDetach && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              disabled={disabled}
              onClick={onDetach}
              className='min-h-8 justify-self-start normal-case!'
            >
              Unlink lining shape
            </Button>
          )}
        </div>
        <div role='group' aria-label='Shape' className='grid gap-2 border-t border-hairline pt-3'>
          <Text component='h4' size='micro' className='font-bold'>
            Shape
          </Text>
          <label className='flex items-center justify-between gap-2 text-micro'>
            Grain angle (°)
            <Input
              key={grain ?? 'auto'}
              defaultValue={grain === undefined ? '' : Number(grain.toFixed(2))}
              placeholder='—'
              type='number'
              step='any'
              className={numberClass}
              disabled={disabled}
              onKeyDown={commitOnEnter}
              onBlur={(event: FocusEvent<HTMLInputElement>) => {
                const value = event.currentTarget.valueAsNumber;
                if (Number.isFinite(value) && value !== grain) onGrain(value);
                else event.currentTarget.value = event.currentTarget.defaultValue;
              }}
            />
          </label>
          {(canEditAllowance || allowance !== undefined) && (
            <label className='flex items-center justify-between gap-2 text-micro'>
              Seam allowance
              {canEditAllowance ? (
                <Input
                  aria-label='Seam allowance (mm)'
                  key={allowance}
                  defaultValue={typeof allowance === 'number' ? allowance : 0}
                  type='number'
                  min={0}
                  max={100}
                  step='any'
                  className={numberClass}
                  disabled={disabled}
                  onKeyDown={commitOnEnter}
                  onBlur={(event: FocusEvent<HTMLInputElement>) => {
                    const value = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(value) && value >= 0 && value <= 100) onAllowance(value);
                    else event.currentTarget.value = event.currentTarget.defaultValue;
                  }}
                />
              ) : (
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  disabled={disabled}
                  aria-pressed={allowanceVisible}
                  aria-label={String(allowance)}
                  title='Toggle the imported cut contour'
                  className='normal-case!'
                  onClick={onToggleAllowance}
                >
                  {allowance}
                </Button>
              )}
            </label>
          )}
        </div>
      </section>
    </TooltipProvider>
  );
}

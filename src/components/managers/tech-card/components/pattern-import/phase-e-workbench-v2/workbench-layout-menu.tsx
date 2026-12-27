import { useState, type ComponentProps, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Button, ChevronDownIcon, GenericPopover, Text } from 'ui';
import type { PatternImportDxfPhaseEMeasurementUnitV1 as Unit } from './measurement-units-v1';
import type {
  PatternImportDxfPhaseECadWorkbenchViewModeV1 as View,
  PatternImportDxfPhaseECadWorkbenchOperationsModeV1 as Operations,
} from './cad-workbench-split-shell-v1';

type LayoutControlProps = ComponentProps<typeof Button> & {
  editingLocked: boolean;
  disabled?: boolean;
  onClick: () => void;
};

export function WorkbenchLayoutControl({
  editingLocked,
  disabled,
  onClick,
  children,
  ...appearance
}: LayoutControlProps) {
  if (!editingLocked)
    return (
      <Button {...appearance} type='button' disabled={disabled} onClick={onClick}>
        {children}
      </Button>
    );

  // The form fieldset locks native edit controls. Layout actions only change this view.
  const activate = disabled ? undefined : onClick;
  return (
    <Button {...appearance} asChild>
      <span
        role='button'
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : 0}
        onClick={activate}
        onKeyDown={(event: ReactKeyboardEvent<HTMLSpanElement>) => {
          if (!activate || event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          activate();
        }}
      >
        {children}
      </span>
    </Button>
  );
}

type LayoutMenuProps = {
  editingLocked: boolean;
  canSplit: boolean;
  view: View;
  setView: (mode: View) => void;
  operations: Operations | 'drawer';
  setOperations?: (mode: Operations) => void;
  openDrawer?: () => void;
  ruler?: { unit: Unit; setUnit: (unit: Unit) => void };
  align?: 'start' | 'end';
};

const views = [
  ['desktop-only', '2D table'],
  ['split', '2D table + mannequin'],
  ['mannequin-only', 'Mannequin'],
] as const;

export function WorkbenchLayoutMenu({
  editingLocked,
  canSplit,
  view,
  setView,
  operations,
  setOperations,
  openDrawer,
  ruler,
  align = 'end',
}: LayoutMenuProps) {
  const [open, setOpen] = useState(false);
  const title = ruler ? 'Options' : 'Layout';
  const face = (
    <>
      {title}
      <ChevronDownIcon aria-hidden className='size-3' />
    </>
  );
  const option = (label: string, active: boolean, choose: () => void, disabled = false) => (
    <Button
      key={label}
      type='button'
      size='sm'
      variant={active ? 'main' : 'secondary'}
      aria-pressed={active}
      disabled={disabled}
      onClick={() => {
        choose();
        setOpen(false);
      }}
    >
      {label}
    </Button>
  );
  return (
    <GenericPopover
      title={title}
      noTail
      open={open}
      onOpenChange={setOpen}
      triggerProps={{ asChild: true }}
      contentProps={{ align, sideOffset: 4, 'aria-label': title }}
      openElement={
        <Button
          type='button'
          data-cad-layout-menu=''
          asChild={editingLocked}
          variant={open ? 'main' : 'secondary'}
          size='sm'
          className='flex items-center justify-center gap-1'
        >
          {editingLocked ? (
            <span
              role='button'
              tabIndex={0}
              onKeyDown={(event: ReactKeyboardEvent<HTMLSpanElement>) => {
                if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
                event.preventDefault();
                event.currentTarget.click();
              }}
            >
              {face}
            </span>
          ) : (
            face
          )}
        </Button>
      }
    >
      {ruler ? (
        <>
          <Text component='p' size='micro' variant='label' className='mb-1 uppercase'>
            Ruler unit
          </Text>
          <div role='group' aria-label='Ruler unit' className='grid grid-cols-3 gap-1'>
            {(['mm', 'cm', 'in'] as const).map((unit) => (
              <Button
                type='button'
                size='sm'
                key={unit}
                variant={ruler.unit === unit ? 'main' : 'secondary'}
                aria-pressed={ruler.unit === unit}
                onClick={() => ruler.setUnit(unit)}
              >
                {unit}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <>
          <Text component='p' size='micro' variant='label' className='mb-1 uppercase'>
            Workspace
          </Text>
          <div role='group' aria-label='Workbench focus mode' className='grid gap-1'>
            {views.map(([mode, label]) =>
              option(label, view === mode, () => setView(mode), mode === 'split' && !canSplit),
            )}
          </div>
        </>
      )}
      {setOperations && (
        <>
          <Text component='p' size='micro' variant='label' className='mt-3 mb-1 uppercase'>
            Assembly Order panel
          </Text>
          <div role='group' aria-label='Assembly Order window mode' className='grid gap-1'>
            {openDrawer && option('Right panel', operations === 'drawer', openDrawer)}
            {option('Docked', operations === 'docked', () => setOperations('docked'))}
            {option('Floating', operations === 'floating', () => setOperations('floating'))}
            {option('Collapsed', operations === 'collapsed', () => setOperations('collapsed'))}
          </div>
        </>
      )}
    </GenericPopover>
  );
}

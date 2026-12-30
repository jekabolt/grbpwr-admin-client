import { type ReactNode, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from 'constants/routes';
import { GenericPopover, Button, buttonVariants, ChevronDownIcon, Glyph, Text } from 'ui';
import commands from './cad-commands.module.css';

type Action = Readonly<{ label: string; run: () => void; disabled?: boolean }>;

export function CadWorkbenchFittingActionsV1({
  file,
  undo,
  redo,
  children,
  part = 'all',
  fileAction,
  fileTitle: fileName,
  patternSize,
  desktop,
}: Readonly<{
  part?: 'file' | 'history' | 'all';
  fileAction?: ReactNode | ((leave: (next: () => void) => void) => ReactNode);
  fileTitle?: string;
  patternSize?: string;
  desktop?: boolean;
  file: readonly Action[];
  undo?: () => void;
  redo?: () => void;
  children?: ReactNode;
}>) {
  const [open, setOpen] = useState(false);
  const destination = useRef<() => void>(undefined);
  function leave(next: () => void) {
    destination.current = next;
    setOpen(false);
  }
  const fileTitle = fileName && patternSize ? fileName + ' · ' + patternSize : fileName;
  const Container = fileTitle ? 'h1' : 'div';
  return (
    <Container
      className={
        fileTitle ? 'min-w-0 max-w-56' : 'flex flex-wrap items-center gap-1 [&>button]:min-h-8'
      }
      aria-label={fileTitle || 'Workbench actions'}
      role={fileTitle ? undefined : 'group'}
    >
      {part !== 'history' && (
        <GenericPopover
          className={commands.fileMenu}
          open={open}
          onOpenChange={setOpen}
          contentProps={{
            onCloseAutoFocus: (event) => {
              const next = destination.current;
              if (!next) return;
              destination.current = undefined;
              event.preventDefault();
              next();
            },
          }}
          openElement={
            <>
              {fileTitle ? (
                <span className='flex min-w-0 items-center text-micro font-bold tracking-normal normal-case sm:text-control'>
                  <span className='truncate'>{fileName}</span>
                  {patternSize && (
                    <span
                      className='max-w-[65%] shrink-0 truncate whitespace-pre'
                      data-current-pattern-size={patternSize}
                    >
                      {' · ' + patternSize}
                    </span>
                  )}
                </span>
              ) : (
                'File'
              )}
              <ChevronDownIcon aria-hidden className='size-3 shrink-0' />
            </>
          }
          triggerProps={{
            className: buttonVariants({
              size: 'xs',
              variant: desktop ? 'simpleReverse' : open ? 'main' : 'secondary',
              className: fileTitle
                ? 'flex w-full min-w-0 items-center justify-between gap-1 text-left' +
                  (desktop ? ' hover:bg-pageBg aria-expanded:bg-pageBg' : '')
                : 'flex items-center justify-center gap-1',
            }),
            'aria-label': 'File actions',
            title: fileTitle,
          }}
          noTail
        >
          <div className='flex flex-col items-stretch gap-1'>
            {fileTitle && (
              <Text component='p' size='control' className='font-bold [overflow-wrap:anywhere]'>
                {fileTitle}
              </Text>
            )}
            {typeof fileAction === 'function' ? fileAction(leave) : fileAction}
            {file.map(({ label, run, disabled }) => (
              <Button
                key={label}
                size='xs'
                variant='underline'
                disabled={disabled}
                className='min-h-7 justify-start text-left'
                onClick={() => {
                  setOpen(false);
                  run();
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </GenericPopover>
      )}
      {part !== 'file' &&
        (['Undo', 'Redo'] as const).map((label) => {
          const action = label === 'Undo' ? undo : redo;
          return (
            <Button
              key={label}
              size='xs'
              variant={desktop ? 'simpleReverse' : 'secondary'}
              className={
                desktop
                  ? 'grid size-8 place-items-center p-0 enabled:hover:bg-pageBg disabled:opacity-40'
                  : undefined
              }
              disabled={!action}
              onClick={action}
              title={desktop ? label : label + ' placement edit'}
              aria-keyshortcuts={
                label === 'Undo' ? 'Control+Z Meta+Z' : 'Control+Shift+Z Meta+Shift+Z Control+Y'
              }
              aria-label={label}
            >
              {desktop ? <Glyph name={label === 'Undo' ? 'undo' : 'redo'} /> : label}
            </Button>
          );
        })}
      {children}
    </Container>
  );
}

export function CadWorkbenchFittingCardActionsV1({
  techCardId,
  save,
  undo,
  redo,
  hasDraft,
}: Readonly<{
  techCardId: number;
  save?: () => void;
  undo?: () => void;
  redo?: () => void;
  hasDraft: boolean;
}>) {
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();
  const goToTab = (tab: 'patterns' | 'bom' | 'colorways' | 'studio') =>
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('tab', tab);
      return next;
    });

  return (
    <CadWorkbenchFittingActionsV1
      file={[
        { label: 'Patterns and DXF', run: () => goToTab('patterns'), disabled: hasDraft },
        ...(save ? [{ label: 'Save placement', run: save }] : []),
      ]}
      undo={undo}
      redo={redo}
    >
      <GenericPopover
        openElement={
          <Text component='span' size='micro'>
            Library
          </Text>
        }
        triggerProps={{
          className: 'border border-borderColor bg-bgColor px-2 select-none',
          'aria-label': 'Card library',
          disabled: hasDraft,
        }}
        noTail
      >
        <div className='flex flex-col items-stretch gap-1'>
          <Button
            size='xs'
            variant='underline'
            className='min-h-7 justify-start text-left'
            onClick={() => goToTab('bom')}
          >
            Materials
          </Button>
          <Button
            size='xs'
            variant='underline'
            className='min-h-7 justify-start text-left'
            onClick={() => goToTab('colorways')}
          >
            Colorways
          </Button>
          <Button
            size='xs'
            variant='underline'
            className='min-h-7 justify-start text-left'
            onClick={() => goToTab('studio')}
          >
            Graphics and artwork
          </Button>
        </div>
      </GenericPopover>
      <Button
        size='xs'
        variant='underline'
        disabled={hasDraft}
        onClick={() => navigate(ROUTES.techCardPrint.replace(':id', String(techCardId)))}
      >
        Tech pack
      </Button>
    </CadWorkbenchFittingActionsV1>
  );
}

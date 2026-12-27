import { type ReactNode, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from 'constants/routes';
import { GenericPopover, Button, buttonVariants, ChevronDownIcon, Text } from 'ui';

type Action = Readonly<{ label: string; run: () => void; disabled?: boolean }>;

export function CadWorkbenchFittingActionsV1({
  file,
  undo,
  redo,
  children,
  part = 'all',
  fileAction,
  fileTitle,
}: Readonly<{
  part?: 'file' | 'history' | 'all';
  fileAction?: ReactNode;
  fileTitle?: string;
  file: readonly Action[];
  undo?: () => void;
  redo?: () => void;
  children?: ReactNode;
}>) {
  const [open, setOpen] = useState(false);
  const Container = fileTitle ? 'h1' : 'div';
  return (
    <Container
      className={
        fileTitle
          ? 'min-w-0 max-w-56'
          : 'flex flex-wrap items-center gap-1 [&>button]:min-h-8 [@media(pointer:coarse)]:[&>button]:min-h-11 [@media(pointer:coarse)]:[&>button]:min-w-11'
      }
      aria-label={fileTitle || 'Workbench actions'}
      role={fileTitle ? undefined : 'group'}
    >
      {part !== 'history' && (
        <GenericPopover
          open={open}
          onOpenChange={setOpen}
          openElement={
            <>
              {fileTitle ? (
                <span className='truncate text-micro font-bold tracking-normal normal-case sm:text-control'>
                  {fileTitle}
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
              variant: open ? 'main' : 'secondary',
              className: fileTitle
                ? 'flex w-full min-w-0 items-center justify-between gap-1 text-left'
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
            {fileAction}
            {file.map(({ label, run, disabled }) => (
              <Button
                key={label}
                size='xs'
                variant='underline'
                disabled={disabled}
                className='min-h-7 justify-start text-left [@media(pointer:coarse)]:min-h-11'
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
      {part !== 'file' && (
        <>
          <Button
            size='xs'
            variant='secondary'
            disabled={!undo}
            onClick={undo}
            title='Undo placement edit'
          >
            Undo
          </Button>
          <Button
            size='xs'
            variant='secondary'
            disabled={!redo}
            onClick={redo}
            title='Redo placement edit'
          >
            Redo
          </Button>
        </>
      )}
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
            className='min-h-7 justify-start text-left [@media(pointer:coarse)]:min-h-11'
            onClick={() => goToTab('bom')}
          >
            Materials
          </Button>
          <Button
            size='xs'
            variant='underline'
            className='min-h-7 justify-start text-left [@media(pointer:coarse)]:min-h-11'
            onClick={() => goToTab('colorways')}
          >
            Colorways
          </Button>
          <Button
            size='xs'
            variant='underline'
            className='min-h-7 justify-start text-left [@media(pointer:coarse)]:min-h-11'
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

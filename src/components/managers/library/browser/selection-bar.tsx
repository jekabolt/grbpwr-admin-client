import { useState } from 'react';
import { Button, Close, GenericPopover, Glyph, Text, Toolbar, ToolbarSpacer } from 'ui';
import { ItemMenu, type ItemMenuActions } from './folders';

const PHONE_ACTION = 'w-full px-1 py-1 text-left';
/** Keep secondary commands compact above the safe area. */
const PHONE_BAR_BUTTON = 'ui-menu-row min-h-11 flex-auto whitespace-nowrap px-1.5';

type PublishAction = {
  label: string;
  disabled: boolean;
  onClick: () => void;
};

export type SelectionBarProps = {
  phone: boolean;
  count: number;
  itemCount: number;
  labelableCount: number;
  busy: boolean;
  canMove: boolean;
  canDelete: boolean;
  canNewFolder: boolean;
  creatingFolder: boolean;
  labeling: boolean;
  menuActions: ItemMenuActions;
  publish?: PublishAction;
  onAll: () => void;
  onNone: () => void;
  onMove: () => void;
  onNewFolder: () => void;
  onDownload: () => void;
  onDelete: () => void;
  onClose: () => void;
};

/** Bulk actions for the current file/folder selection. */
export function SelectionBar({
  phone,
  count,
  itemCount,
  labelableCount,
  busy,
  canMove,
  canDelete,
  canNewFolder,
  creatingFolder,
  labeling,
  menuActions,
  publish,
  onAll,
  onNone,
  onMove,
  onNewFolder,
  onDownload,
  onDelete,
  onClose,
}: SelectionBarProps) {
  const [more, setMore] = useState(false);

  if (phone) {
    const run = (action: () => void) => {
      setMore(false);
      action();
    };
    return (
      <div className='fixed inset-x-0 bottom-0 z-10 flex items-center gap-1 overflow-x-auto border-t border-borderColor bg-bgColor px-2 py-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]'>
        <Close
          className='[@media(pointer:coarse)]:h-[var(--menu-row,2.75rem)] [@media(pointer:coarse)]:py-1'
          aria-label='clear selection'
          disabled={busy}
          onClick={onClose}
        />
        <Text size='control' component='span' className='shrink-0 px-1 tabular-nums'>
          {count}
        </Text>
        <Button
          variant='secondary'
          size='sm'
          className={PHONE_BAR_BUTTON}
          disabled={!count || !canNewFolder || creatingFolder || busy}
          onClick={onNewFolder}
        >
          new folder
        </Button>
        <ItemMenu
          bulk
          actions={menuActions}
          buttonClassName={PHONE_BAR_BUTTON}
          disabled={!labelableCount || busy || labeling}
          buttonLabel='labels'
          view='labels'
        />
        <GenericPopover
          open={more}
          onOpenChange={setMore}
          noTail
          contentProps={{ align: 'end', side: 'top' }}
          triggerProps={{ asChild: true }}
          openElement={
            <Button
              variant='secondary'
              size='sm'
              className='ui-menu-row flex w-11 shrink-0 items-center justify-center p-0'
              aria-label='more actions'
            >
              <Glyph name='more' aria-hidden width={16} height={16} />
            </Button>
          }
        >
          <div className='flex flex-col'>
            <Button variant='simpleReverse' className={PHONE_ACTION} onClick={() => run(onAll)}>
              all
            </Button>
            <Button variant='simpleReverse' className={PHONE_ACTION} onClick={() => run(onNone)}>
              none
            </Button>
            <Button
              variant='simpleReverse'
              className={PHONE_ACTION}
              disabled={!count || !canMove || busy}
              onClick={() => run(onMove)}
            >
              to folder
            </Button>
            <Button
              variant='simpleReverse'
              className={PHONE_ACTION}
              disabled={!itemCount || busy}
              onClick={() => run(onDownload)}
            >
              download
            </Button>
            {publish && (
              <Button
                variant='simpleReverse'
                className={PHONE_ACTION}
                disabled={publish.disabled}
                onClick={() => run(publish.onClick)}
              >
                {publish.label}
              </Button>
            )}
            <Button
              variant='simpleReverse'
              className={`${PHONE_ACTION} text-error`}
              disabled={!itemCount || !canDelete || busy}
              onClick={() => run(onDelete)}
            >
              delete
            </Button>
          </div>
        </GenericPopover>
      </div>
    );
  }

  return (
    <Toolbar>
      <Close aria-label='clear selection' disabled={busy} onClick={onClose} />
      <Text size='micro' component='span' className='uppercase tracking-label'>
        {count} selected
      </Text>
      <Button variant='underline' size='xs' onClick={onAll}>
        all
      </Button>
      <Button variant='underline' size='xs' onClick={onNone}>
        none
      </Button>
      <ToolbarSpacer />
      <Button variant='secondary' size='sm' disabled={!count || !canMove || busy} onClick={onMove}>
        to folder
      </Button>
      <Button
        variant='secondary'
        size='sm'
        disabled={!count || !canNewFolder || creatingFolder || busy}
        onClick={onNewFolder}
      >
        to new folder
      </Button>
      <ItemMenu bulk actions={menuActions} disabled={!labelableCount || busy || labeling} />
      <Button variant='secondary' size='sm' disabled={!itemCount || busy} onClick={onDownload}>
        download
      </Button>
      {publish && (
        <Button
          variant='secondary'
          size='sm'
          className='tabular-nums'
          disabled={publish.disabled}
          onClick={publish.onClick}
        >
          {publish.label}
        </Button>
      )}
      <Button
        variant='secondary'
        size='sm'
        className='border-error text-error'
        disabled={!itemCount || !canDelete || busy}
        onClick={onDelete}
      >
        delete
      </Button>
    </Toolbar>
  );
}

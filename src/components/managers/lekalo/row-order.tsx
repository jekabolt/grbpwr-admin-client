import { useState, type RefObject } from 'react';
import { Button, ChevronDownIcon, ChevronUpIcon, GenericPopover } from 'ui';
import { useCadKeyboardHints } from './use-cad-keyboard-hints';

export function RowOrder({
  id,
  label,
  index,
  count,
  dragged,
  move,
}: {
  id: string;
  label: string;
  index: number;
  count: number;
  dragged: RefObject<string | undefined>;
  move: (id: string, index: number) => void;
}) {
  const keyboardHints = useCadKeyboardHints();
  const [open, setOpen] = useState(false);
  if (count < 2) return null;

  function moveTo(next: number) {
    setOpen(false);
    move(id, next);
  }

  return (
    <GenericPopover
      noTail
      open={open}
      onOpenChange={setOpen}
      className='w-36'
      contentProps={{ 'aria-label': 'Row order' }}
      openElement={keyboardHints ? '⠿' : <span aria-hidden>↕</span>}
      triggerProps={{
        'aria-label': `Reorder ${label}`,
        'aria-keyshortcuts': 'ArrowUp ArrowDown',
        title: keyboardHints ? 'Drag to reorder or press Up / Down' : 'Reorder',
        className: 'grid size-8 shrink-0 cursor-grab place-items-center text-labelColor',
        draggable: true,
        onKeyDown: (event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.stopPropagation();
          event.preventDefault();
          moveTo(index + (event.key === 'ArrowUp' ? -1 : 1));
        },
        onDragStart: (event) => {
          dragged.current = id;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', label);
        },
        onDragEnd: () => {
          dragged.current = undefined;
        },
      }}
    >
      <div className='grid gap-1'>
        <Button
          size='xs'
          variant='surface'
          className='flex min-h-8 items-center gap-2'
          disabled={index === 0}
          onClick={() => moveTo(index - 1)}
        >
          <ChevronUpIcon aria-hidden /> Move up
        </Button>
        <Button
          size='xs'
          variant='surface'
          className='flex min-h-8 items-center gap-2'
          disabled={index === count - 1}
          onClick={() => moveTo(index + 1)}
        >
          <ChevronDownIcon aria-hidden /> Move down
        </Button>
      </div>
    </GenericPopover>
  );
}

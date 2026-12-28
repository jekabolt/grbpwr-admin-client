import { clearSubmittedDraft, useSingleSubmit } from '../hooks/useSingleSubmit';
import { cn } from 'lib/utility';
import { useRef, useState } from 'react';
import { AddDoor, Button, Close, Glyph, Input, Section, Text } from 'ui';
import { TaskChecklistItem } from '../api/types';
import {
  useAddChecklistItem,
  useDeleteChecklistItem,
  useSetChecklistItemDone,
} from '../hooks/useTasks';

// Subtask checklist for the task detail. Items are managed by dedicated RPCs
// (add / toggle / delete), so editing them never touches the task's content —
// per-item done state survives a content edit.
//
// «box» (owner 18.12, mockup UB73ZF7WQzfLBBivei7but): a square with a thin Glyph tick, «1 / 3» in
// the header and no progress rail; the WHOLE row is the tick target. Adding is the
// «slot» of every task page block (owner 18.12, mockup U9ZCgHZ3AiGPWu2Ke4GQK4): no header button, a
// dashed «+ item» row ends the list and turns into a plain Input in place; Enter adds and keeps it
// open for the next one, Esc or leaving it empty gives the row back.
// × shows on hover (always on a touch screen, which has no hover).
export function TaskChecklist({
  taskId,
  items,
  canWrite,
  className,
}: {
  taskId: number;
  items: TaskChecklistItem[];
  canWrite: boolean;
  className?: string;
}) {
  const add = useAddChecklistItem(taskId);
  const toggle = useSetChecklistItemDone(taskId);
  const remove = useDeleteChecklistItem(taskId);

  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);

  const total = items.length;
  const done = items.filter((i) => i.isDone).length;

  const submit = useSingleSubmit(async () => {
    const content = draft.trim();
    // Guard against a double-submit (two fast Enters).
    if (!content || add.isPending) return;
    try {
      await add.mutateAsync(content);
      setDraft(clearSubmittedDraft(draft));
    } catch {
      /* snackbar shown by the mutation */
    }
  });

  // Nothing to read and nothing to do: a reader sees no empty block.
  if (!canWrite && total === 0) return null;

  return (
    <Section
      title='checklist'
      collapsible={total > 10}
      className={className}
      action={
        total > 0 ? (
          <Text size='micro' variant='label' component='span' className='tabular-nums'>
            {done} / {total}
          </Text>
        ) : undefined
      }
    >
      <ul className='flex flex-col'>
        {items.map((item) => (
          <li
            key={item.id}
            className='group flex items-start gap-2 border-b border-hairline last:border-b-0'
          >
            <Button
              type='button'
              variant='default'
              role='checkbox'
              aria-checked={item.isDone}
              aria-label={
                item.isDone ? `mark "${item.content}" not done` : `mark "${item.content}" done`
              }
              disabled={!canWrite}
              onClick={() => toggle.mutate({ id: item.id, isDone: !item.isDone })}
              className='ui-menu-row flex min-h-11 min-w-0 flex-1 items-start gap-2.5 py-1.5 text-left text-textBaseSize disabled:cursor-default disabled:opacity-100 sm:[@media(pointer:fine)]:min-h-8'
            >
              <span
                aria-hidden
                className={cn(
                  'mt-0.5 flex size-3.5 shrink-0 items-center justify-center border',
                  item.isDone ? 'border-labelColor text-labelColor' : 'border-textColor',
                )}
              >
                {item.isDone && <Glyph name='check' className='size-3' />}
              </span>
              <Text
                component='span'
                className={cn(
                  'min-w-0 flex-1 break-words',
                  item.isDone && 'text-labelColor line-through',
                )}
              >
                {item.content}
              </Text>
            </Button>
            {canWrite && (
              <Close
                aria-label={`remove "${item.content}"`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(item.id)}
                className='[@media(pointer:coarse)]:h-[var(--menu-row,2.75rem)] [@media(pointer:coarse)]:py-1 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0'
              />
            )}
          </li>
        ))}
      </ul>
      {canWrite && !adding && (
        <AddDoor
          shape='tile'
          className={cn(
            'ui-menu-row min-h-11 w-full sm:[@media(pointer:fine)]:min-h-8',
            total > 0 && 'mt-1.5',
          )}
          onClick={() => setAdding(true)}
        >
          item
        </AddDoor>
      )}
      {canWrite && adding && (
        <div className={cn('flex items-center gap-2', total > 0 && 'mt-1.5')}>
          <Input
            ref={inputRef}
            autoFocus
            name='new-checklist-item'
            aria-label='new checklist item'
            placeholder='new item'
            value={draft}
            className='min-w-0 flex-1'
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
            onBlur={() => {
              if (!draft.trim()) setAdding(false);
            }}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setDraft('');
                setAdding(false);
              }
            }}
          />
          <Button
            variant='secondary'
            size='sm'
            loading={add.isPending}
            aria-label='add checklist item'
            disabled={!draft.trim()}
            onClick={() => {
              inputRef.current?.focus();
              void submit();
            }}
          >
            add
          </Button>
        </div>
      )}
    </Section>
  );
}

import { cn } from 'lib/utility';
import { useRef, useState } from 'react';
import { Button, Glyph, Input, Section, Text } from 'ui';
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
// the header and no progress rail; the WHOLE row is the tick target (44px on a phone). The «new
// item» line is always there: Enter adds and keeps the focus for the next one, no add/cancel.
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

  const total = items.length;
  const done = items.filter((i) => i.isDone).length;

  // Nothing to read and nothing to do: a reader sees no empty block.
  if (!canWrite && total === 0) return null;

  async function submit() {
    const content = draft.trim();
    // Guard against a double-submit (two fast Enters).
    if (!content || add.isPending) return;
    try {
      await add.mutateAsync(content);
      setDraft('');
      inputRef.current?.focus();
    } catch {
      /* snackbar shown by the mutation */
    }
  }

  return (
    <Section
      title='checklist'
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
              className='flex min-h-11 min-w-0 flex-1 items-start gap-2.5 py-1.5 text-left text-textBaseSize disabled:cursor-default disabled:opacity-100 sm:min-h-8'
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
              <Button
                type='button'
                variant='default'
                aria-label={`remove "${item.content}"`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(item.id)}
                className='flex min-h-11 w-11 shrink-0 items-center justify-center opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 sm:min-h-8 sm:w-8 [@media(hover:hover)]:opacity-0'
              >
                <Glyph name='close' className='size-4' />
              </Button>
            )}
          </li>
        ))}
        {canWrite && (
          <li className='flex items-center gap-2.5'>
            <span aria-hidden className='flex w-3.5 shrink-0 justify-center text-borderColor'>
              <Glyph name='plus' className='size-3' />
            </span>
            <Input
              ref={inputRef}
              name='new-checklist-item'
              aria-label='new checklist item'
              placeholder='new item'
              value={draft}
              className='min-h-11 min-w-0 flex-1 border-transparent px-0 focus:border-transparent sm:min-h-8'
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void submit();
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraft('');
                  e.currentTarget.blur();
                }
              }}
            />
          </li>
        )}
      </ul>
    </Section>
  );
}

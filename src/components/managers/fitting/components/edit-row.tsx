import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { useState } from 'react';
import { cn } from 'lib/utility';
import { Button, CheckboxCommon, Close, EmptyCell, Pin, Select, Textarea } from 'ui';
import { categoryOf, EditRow } from './edit-rows';

export const EDIT_CATEGORIES = ['', 'pattern', 'construction', 'material', 'grading', 'other'];

// The number cell: a pin when the edit has a mark, a dashed square when it is text only.
export function EditNumber({
  n,
  hasMark,
  hot,
  tone,
}: {
  n: React.ReactNode;
  hasMark: boolean;
  hot?: boolean;
  tone?: 'attention';
}) {
  if (hasMark)
    return (
      <span className='relative block size-4 flex-none'>
        <Pin x={50} y={50} label={n} highlighted={hot} />
      </span>
    );
  return (
    <span
      className={cn(
        'flex size-4 flex-none items-center justify-center border border-dashed text-nano tabular-nums leading-none',
        tone === 'attention' ? 'border-warning text-warning' : 'border-borderColor text-labelColor',
      )}
    >
      {n}
    </span>
  );
}

export function EditRowItem({
  row,
  hot,
  busy,
  readOnly,
  onOpen,
  onHover,
  onNote,
  onCategory,
  onResolved,
  onDelete,
}: {
  row: EditRow;
  hot: boolean;
  busy: boolean;
  readOnly: boolean;
  onOpen: () => void;
  onHover: (on: boolean) => void;
  onNote: (note: string) => Promise<boolean>;
  onCategory: (target: string) => void;
  onResolved: (resolved: boolean) => void;
  onDelete: () => void;
}) {
  const touch = useMediaQuery('(pointer: coarse)');
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const resolved = row.status === 'resolved';
  const cat = categoryOf(row.target);
  const hasMark = !!row.mediaId;
  const canSelect = hasMark || (!readOnly && !!row.callout);
  return (
    <li
      data-edit-row={row.number}
      className={cn(
        'group flex items-start gap-2.5 border-b border-hairline py-2.5 last:border-b-0',
        canSelect && 'cursor-pointer',
        hot && 'bg-pageBg',
      )}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button,textarea,[role=combobox]')) return;
        if (canSelect) onOpen();
      }}
      onMouseEnter={() => !touch && onHover(true)}
      onMouseLeave={() => !touch && onHover(false)}
    >
      <EditNumber n={row.number} hasMark={hasMark} hot={hot} />
      <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
        {draft !== null && !readOnly ? (
          <>
            <Textarea
              name={'edit-note-' + row.number}
              aria-label={'Edit note ' + row.number}
              value={draft}
              autoFocus
              rows={2}
              className='min-h-11 w-full min-w-0'
              disabled={saving}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(e.target.value)}
            />
            <div className='flex flex-wrap gap-2'>
              <Button
                type='button'
                size='xs'
                variant='main'
                className='[@media(pointer:coarse)]:min-h-11'
                disabled={busy || saving || !draft.trim()}
                onClick={async () => {
                  setSaving(true);
                  try {
                    if (await onNote(draft.trim())) setDraft(null);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Save
              </Button>
              <Button
                type='button'
                size='xs'
                variant='underline'
                disabled={saving}
                className='[@media(pointer:coarse)]:min-h-11'
                onClick={() => setDraft(null)}
              >
                Cancel
              </Button>
            </div>
          </>
        ) : (
          <>
            <span
              className={cn(
                'min-w-0 [overflow-wrap:anywhere] pt-px',
                resolved && 'text-labelColor line-through',
              )}
            >
              {row.note || <EmptyCell />}
            </span>
            {!readOnly && (
              <Button
                type='button'
                size='xs'
                variant='underline'
                disabled={busy}
                className='w-fit [@media(pointer:coarse)]:min-h-11'
                onClick={() => setDraft(row.note)}
              >
                Edit note
              </Button>
            )}
          </>
        )}
        <span onClick={(e) => e.stopPropagation()} className='w-fit'>
          <Select
            name={`edit-${row.number}-category`}
            placeholder='category'
            value={cat}
            items={EDIT_CATEGORIES.map((c) => ({ value: c, label: c || 'category' }))}
            readOnly={readOnly || busy}
            onValueChange={onCategory}
            className={cn(
              'min-h-0 w-fit [@media(pointer:coarse)]:min-h-11 justify-start gap-1 border-0 bg-transparent p-0 text-micro uppercase tracking-label focus:border-0',
              '[&>span:last-child]:hidden',
              cat ? 'text-labelColor' : 'text-borderColor group-hover:text-labelColor',
              'hover:text-textColor focus:text-labelColor',
            )}
          />
        </span>
      </div>
      <CheckboxCommon
        name={`edit-${row.number}-resolved`}
        aria-label='resolved'
        cell={touch}
        className={touch ? 'w-11 shrink-0' : 'mt-0.5'}
        checked={resolved}
        disabled={readOnly || busy}
        onChange={(v: boolean) => onResolved(v)}
      />
      {!readOnly && (
        <Close
          type='button'
          size={touch ? 'default' : 'sm'}
          aria-label='delete edit'
          className='text-labelColor hover:text-textColor [@media(pointer:fine)]:mt-0.5'
          disabled={busy}
          onClick={onDelete}
        />
      )}
    </li>
  );
}

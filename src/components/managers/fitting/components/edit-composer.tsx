import { kindDef } from 'components/managers/tech-card/annotation/kinds';
import { cn } from 'lib/utility';
import { useState } from 'react';
import { Button, Chip, ChipRow, Textarea } from 'ui';
import { useAddEdit } from './use-add-edit';
import { useFittingWorkspace } from './workspace';

export function EditComposer({
  nextNumber,
  className,
}: {
  nextNumber: number;
  className?: string;
}) {
  const { pendingMark, setPendingMark } = useFittingWorkspace();
  const addEdit = useAddEdit();
  const [text, setText] = useState('');

  const submit = () => {
    const note = text.trim();
    if (!note) return;
    const mark = pendingMark;
    setText('');
    setPendingMark(null);
    addEdit({ note, mark }).then(
      (n) =>
        requestAnimationFrame(() =>
          document.querySelector(`[data-edit-row="${n}"]`)?.scrollIntoView({ block: 'nearest' }),
        ),
      // A text-only edit lives only in this field until it is stored: give it back. A marked one
      // already sits on the photo with its note.
      () => {
        if (!mark) setText((cur) => cur || note);
      },
    );
  };

  return (
    <div className={cn('mt-2.5 grid gap-1.5 border-t border-textColor pt-2.5', className)}>
      {pendingMark && (
        <ChipRow>
          <Chip tone='attention' onRemove={() => setPendingMark(null)}>
            {nextNumber} · {kindDef(pendingMark.kind).label}
          </Chip>
        </ChipRow>
      )}
      <div className='flex items-end gap-1.5'>
        <Textarea
          name='fitting-composer'
          data-fitting-composer=''
          aria-label='what to fix'
          placeholder='what to fix'
          rows={1}
          spareLines={0}
          value={text}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape' && pendingMark) {
              e.preventDefault();
              setPendingMark(null);
            }
          }}
          className='max-h-30 flex-1'
        />
        <Button
          type='button'
          variant='main'
          size='sm'
          className='h-11 flex-none px-4 py-0'
          disabled={!text.trim()}
          onClick={submit}
        >
          Add
        </Button>
      </div>
    </div>
  );
}

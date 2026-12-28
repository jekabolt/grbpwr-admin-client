import { useEffect, useState } from 'react';
import { ConfirmationModal, Select, Text } from 'ui';
import type { TaskBoardEntry } from '../api/types';

/**
 * CUSTOM-BOARDS delete (owner OK 21.10, mockup «delete»): one question — where the tasks go.
 * Every task of the board moves (archived ones too), so the count is the board's full count.
 * An empty board deletes without the row. The caller never opens it for the last board.
 *
 * Owner 18.12 (mockup CwfwsBQ98E5B7c8xRUh31T «delete board» A): the quiet lowercase shell, a
 * sheet on the phone, and one line «69 tasks → board» with the select right after the count.
 */
export function DeleteBoardModal({
  board,
  boards,
  busy,
  onOpenChange,
  onConfirm,
}: {
  board: TaskBoardEntry | null;
  boards: TaskBoardEntry[];
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (moveToId: number) => void;
}) {
  const others = boards.filter((b) => b.id !== board?.id);
  const total = board ? board.taskCount + board.archivedTaskCount : 0;
  const [moveTo, setMoveTo] = useState(0);
  useEffect(() => {
    if (board) setMoveTo(others[0]?.id ?? 0);
    // Reset only when a different board is asked about, not on every count refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.id]);

  return (
    <ConfirmationModal
      open={board !== null}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      cancelDisabled={busy}
      confirmLoading={busy}
      title={`delete ${board?.name ?? ''}`}
      width='sm'
      lowercase
      sheet
      confirmLabel={total > 0 ? 'move and delete' : 'delete'}
      confirmDisabled={busy || (total > 0 && !moveTo)}
      closeOnConfirm={false}
      onConfirm={() => onConfirm(total > 0 ? moveTo : 0)}
    >
      <div className='flex min-h-11 items-center gap-2 sm:min-h-8'>
        <Text variant='label' component='span' className='shrink-0 tabular-nums'>
          {total} {total === 1 ? 'task' : 'tasks'}
          {total > 0 && ' →'}
        </Text>
        {total > 0 && (
          <Select
            name='delete-board-move-to'
            disabled={busy}
            placeholder='board'
            value={moveTo ? String(moveTo) : undefined}
            items={others.map((b) => ({ value: String(b.id), label: b.name }))}
            onValueChange={(v: string) => setMoveTo(Number(v))}
            className='min-w-0 flex-1'
          />
        )}
      </div>
    </ConfirmationModal>
  );
}

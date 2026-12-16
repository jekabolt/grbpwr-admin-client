import { ROUTES } from 'constants/routes';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmationModal, Input } from 'ui';
import { TaskFormValues } from '../api/types';
import { FINE_POINTER_QUERY, PHONE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { useCreateTask } from '../hooks/useTasks';
import { taskLinks } from '../utils/links';
import { LinkChip } from './link-chip';
import { BoardPick } from './task-form-fields';

/**
 * tskCreate v1 — заведение задачи: заголовок + доска, Enter → задача создана и открыта её
 * страница (вариант 3 макета, «ок» владельца 16.12).
 *
 * Всё остальное (описание, исполнители, сроки, файлы) правится уже на странице задачи — там же,
 * где правится любая задача; второй формы для тех же полей у заведения больше нет. Засев точки
 * входа (колонка доски, ссылка на техкарту / проект, «я» на главной) едет в `initial` молча, а
 * ссылки видны чипами — человек видит, к чему привязывает задачу.
 */
interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: TaskFormValues;
}

export function TaskCreateModal({ open, onOpenChange, initial }: Props) {
  const phone = useMediaQuery(PHONE_QUERY);
  const finePointer = useMediaQuery(FINE_POINTER_QUERY);
  const navigate = useNavigate();
  const createTask = useCreateTask();
  const [title, setTitle] = useState('');
  const [boardId, setBoardId] = useState(initial.boardId);
  const inputRef = useRef<HTMLInputElement>(null);

  // Каждое открытие — с чистого листа и с доской точки входа.
  useEffect(() => {
    if (!open) return;
    setTitle('');
    setBoardId(initial.boardId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Доски догружаются после первого рендера: пустой засев подхватывает пришедшую доску.
  useEffect(() => {
    if (!boardId && initial.boardId) setBoardId(initial.boardId);
  }, [boardId, initial.boardId]);

  const canSubmit = !createTask.isPending && !!title.trim() && !!boardId;

  const submit = async () => {
    if (!canSubmit) return;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- доска берётся из пикера
    const { boardId: _seedBoard, status, ...content } = initial;
    try {
      const { id } = await createTask.mutateAsync({
        content: { ...content, title: title.trim() },
        boardId,
        status,
      });
      onOpenChange(false);
      navigate(`${ROUTES.tasks}/${id}`);
    } catch {
      /* тост показывает мутация; окно остаётся открытым */
    }
  };

  const links = taskLinks(initial);

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={submit}
      title='new task'
      headerActions={<BoardPick phone={phone} value={boardId} onChange={setBoardId} />}
      confirmLabel='create'
      confirmDisabled={!canSubmit}
      footerHint={finePointer ? 'enter · create & open' : undefined}
      closeOnConfirm={false}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        inputRef.current?.focus();
      }}
      sheet
      width='sm'
    >
      <div className='flex min-w-0 flex-col gap-3'>
        <Input
          ref={inputRef}
          name='task-title'
          placeholder='what needs doing'
          aria-label='task title'
          autoComplete='off'
          className='min-h-11 text-lg'
          value={title}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            submit();
          }}
        />
        {links.length > 0 && (
          <div className='flex flex-wrap gap-2'>
            {links.map((l) => (
              <LinkChip key={`${l.kind}-${l.to}`} link={l} />
            ))}
          </div>
        )}
      </div>
    </ConfirmationModal>
  );
}

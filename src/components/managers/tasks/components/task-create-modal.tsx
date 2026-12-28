import { useSingleSubmit } from '../hooks/useSingleSubmit';
import { ROUTES } from 'constants/routes';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Close, ConfirmationModal, Input } from 'ui';
import { TaskFormValues } from '../api/types';
import { PHONE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { useCreateTask } from '../hooks/useTasks';
import { useCreateFromTemplate } from '../hooks/useTaskTemplates';
import type { TaskTemplate } from '../api/tasksService';
import { taskLinks } from '../utils/links';
import { LinkChip } from './link-chip';
import { BoardPick, DatePick } from './task-form-fields';
import { TemplatePick } from './task-template-pick';

/**
 * tskCreate v1 — заведение задачи: заголовок + доска, Enter → задача создана и открыта её
 * страница (вариант 3 макета, «ок» владельца 16.12). Окно — одна строка «доска | название |
 * create» без шапки и подвала (вариант 3 · bar, «ок» владельца 18.12,
 * https://claude.ai/artifact/WijnfkqjwGwznsg94TLQez); выход — Esc или клик мимо.
 *
 * Всё остальное (описание, исполнители, сроки, файлы) правится уже на странице задачи — там же,
 * где правится любая задача; второй формы для тех же полей у заведения больше нет. Засев точки
 * входа (колонка доски, ссылка на техкарту / проект, «я» на главной) едет в `initial` молча, а
 * ссылки видны чипами — человек видит, к чему привязывает задачу.
 *
 * Шаблон (вариант A, https://claude.ai/artifact/LuRCexYpaoahaXbYYxwatu) — серое слово рядом с
 * доской: с ним create копирует всё дерево шаблона, сроки — от дня «start» (по умолчанию сегодня),
 * пустое название берётся из шаблона.
 */
interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: TaskFormValues;
}

export function TaskCreateModal({ open, onOpenChange, initial }: Props) {
  const phone = useMediaQuery(PHONE_QUERY);
  const touch = useMediaQuery('(pointer: coarse)');
  const navigate = useNavigate();
  const createTask = useCreateTask({ awaitRefresh: false });
  const [title, setTitle] = useState('');
  const [boardId, setBoardId] = useState(initial.boardId);
  const [template, setTemplate] = useState<TaskTemplate | undefined>(undefined);
  const [startDay, setStartDay] = useState<string | undefined>(undefined);
  const fromTemplate = useCreateFromTemplate();
  const inputRef = useRef<HTMLInputElement>(null);

  // Каждое открытие — с чистого листа и с доской точки входа.
  useEffect(() => {
    if (!open) return;
    setTitle('');
    setBoardId(initial.boardId);
    setTemplate(undefined);
    setStartDay(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Доски догружаются после первого рендера: пустой засев подхватывает пришедшую доску.
  useEffect(() => {
    if (!boardId && initial.boardId) setBoardId(initial.boardId);
  }, [boardId, initial.boardId]);

  const busy = createTask.isPending || fromTemplate.isPending;
  const canSubmit = !busy && (!!title.trim() || !!template) && !!boardId;

  const submit = useSingleSubmit(async () => {
    if (!canSubmit) return;
    if (template) {
      try {
        const { id } = await fromTemplate.mutateAsync({
          templateId: template.id,
          boardId,
          status: initial.status,
          startDay: utcDay(startDay ? new Date(startDay) : new Date()),
          title: title.trim() || undefined,
        });
        onOpenChange(false);
        navigate(`${ROUTES.tasks}/${id}`);
      } catch {
        /* тост показывает мутация; окно остаётся открытым */
      }
      return;
    }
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
  });

  const links = taskLinks(initial);

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      onConfirm={submit}
      title='new task'
      preventOutsideDismiss={touch && (!!title.trim() || !!template)}
      hideHeader
      hideActions
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        inputRef.current?.focus();
      }}
      sheet
      width='md'
    >
      <div className='-m-2.5 flex min-w-0 flex-col lg:w-xl lg:max-w-[calc(100%+1.25rem)]'>
        <div
          inert={busy}
          className='grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-stretch lg:flex lg:min-h-11'
        >
          <div className='flex min-w-0 items-center border-hairline px-3 max-lg:border-b lg:max-w-32 lg:border-r'>
            <BoardPick phone={phone} value={boardId} onChange={setBoardId} quiet />
          </div>
          <Close
            type='button'
            aria-label='cancel new task'
            disabled={busy}
            className='hidden border-hairline max-lg:border-b lg:order-last [@media(pointer:coarse)]:inline-flex'
            onClick={() => onOpenChange(false)}
          />
          <TemplateCell
            phone={phone}
            template={template}
            onTemplate={setTemplate}
            startDay={startDay}
            onStartDay={setStartDay}
          />
          <div className='col-span-full flex min-w-0 flex-1 items-stretch'>
            <Input
              ref={inputRef}
              name='task-title'
              placeholder={template ? template.title || template.name : 'what needs doing'}
              aria-label='task title'
              autoComplete='off'
              className='min-w-0 flex-1 border-0 px-3'
              value={title}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                submit();
              }}
            />
            <Button
              type='button'
              variant='main'
              className='shrink-0 px-4 uppercase'
              loading={busy}
              disabled={!canSubmit}
              onClick={submit}
            >
              create
            </Button>
          </div>
        </div>
        {links.length > 0 && (
          <div className='flex flex-wrap gap-2 border-t border-hairline px-3 py-1.5'>
            {links.map((l) => (
              <LinkChip key={`${l.kind}-${l.to}`} link={l} />
            ))}
          </div>
        )}
      </div>
    </ConfirmationModal>
  );
}

/** Ячейка «template ▾ [start ▾]» строки новой задачи; без шаблонов в команде её нет. */
function TemplateCell({
  phone,
  template,
  onTemplate,
  startDay,
  onStartDay,
}: {
  phone: boolean;
  template: TaskTemplate | undefined;
  onTemplate: (t: TaskTemplate | undefined) => void;
  startDay: string | undefined;
  onStartDay: (d: string | undefined) => void;
}) {
  const pick = <TemplatePick phone={phone} value={template} onChange={onTemplate} />;
  return (
    <div className='col-span-full flex min-w-0 items-center gap-1 border-hairline px-3 empty:hidden max-lg:border-b lg:max-w-52 lg:border-r'>
      {pick}
      {template && (
        <DatePick
          phone={phone}
          value={startDay ?? new Date().toISOString()}
          onChange={onStartDay}
          name='start'
          emptyLabel='today'
          title='start'
          showName
          quiet
        />
      )}
    </div>
  );
}

/**
 * Выбранный календарный день — полднем UTC: бэк считает день 0 шаблона по UTC, а пикер отдаёт
 * местную полночь, которая к востоку от Гринвича — ещё вчера по UTC (сдвиг выходил на день меньше).
 */
function utcDay(d: Date): Date {
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12));
}

import { LoadError } from 'components/shared/load-error';
import { clearSubmittedDraft, useSingleSubmit } from '../hooks/useSingleSubmit';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { cn } from 'lib/utility';
import {
  AddDoor,
  Button,
  Close,
  Combobox,
  type ComboboxGroup,
  Glyph,
  Input,
  Loader,
  Section,
  Text,
  useListboxNavigation,
} from 'ui';
import type { Task, TaskRelation } from '../api/types';
import { emptyTaskInsert } from '../api/types';
import {
  useAddTaskRelation,
  useCreateTask,
  useDeleteTaskRelation,
  useSetTaskParent,
  useTask,
  useTasks,
} from '../hooks/useTasks';
import { openBlockers, RELATION_LABEL, relationsOfKind } from '../utils/relations';
import { taskPath } from '../utils/task-path';
import { TaskCardBody } from './task-card';
import { STATUS_LABEL } from '../utils/meta';

/**
 * САБТАСКИ, БЛОКЕРЫ И СВЯЗИ НА ДЕТАЛЬНОЙ СТРАНИЦЕ (владелец 18.12, макет DuLMLd8ECn8eY5Shq1Dj3Z
 * «cards»): сабтаски — сеткой карточек доски, блокеры — меткой под полями и своим блоком.
 *
 * ── ПОЧЕМУ ВСЁ ЗДЕСЬ ПИШЕТСЯ ОТДЕЛЬНЫМИ RPC ─────────────────────────────────────────────────
 *
 * Ни родитель, ни связи не едут внутри `TaskInsert`, и это не экономия вызовов, а единственная
 * форма, в которой они не теряются. Содержимое карточки сохраняется ПОЛНОЙ ЗАМЕНОЙ; связь при
 * этом принадлежит ДВУМ карточкам сразу. Полная замена «связей карточки A» при сохранении её
 * формы снесла бы связь, которую кто-то добавил с карточки B, пока форма A была открыта, — и
 * снесла бы молча, потому что для формы A эта связь просто не существовала.
 *
 * ── ВТОРОЙ КОНЕЦ УЖЕ РАЗРЕШЁН ───────────────────────────────────────────────────────────────
 *
 * Бейдж и заголовки связей используют данные `TaskRelation`. Подробности догружаются только
 * для плиток около видимой области. У родителя на проводе один номер, его читаем отдельно.
 *
 * ── ЧЕГО ЗДЕСЬ НЕТ ──────────────────────────────────────────────────────────────────────────
 *
 * Запрета перевести заблокированную карточку в `DONE` нет — ни на сервере, ни здесь. Доска —
 * drag-and-drop, и отказ посреди жеста хуже бейджа; заархивированный недоделанный блокер
 * замуровал бы карточку навсегда. Блокер — совет, а не замок.
 */

/** Пустой фильтр — ВСЕ задачи, для пикера второго конца. Литерал вынесен, чтобы ключ запроса не менялся на каждый рендер. */
const ALL_TASKS = {} as const;

/**
 * Одна строка «другой карточки» (родитель, «relates to»): заголовок · исполнитель ... ×.
 * Слева кластер, вправо уходит только ×. Решённая строка гаснет цветом, без зачёркивания.
 */
function TaskRow({
  id,
  to,
  title,
  assignees = [],
  done,
  onRemove,
  removeLabel,
  removing,
}: {
  id: number;
  /** Адрес по тикеру; пока второй конец не дочитан — по номеру записи. */
  to?: string;
  title: string;
  assignees?: string[];
  /** Решённая строка: заголовок в labelColor. */
  done?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  removing?: boolean;
}) {
  const who = assignees.filter((n) => !!n.trim()).join(', ');
  return (
    <div className='flex items-center gap-2 border-b border-hairline py-1 last:border-b-0'>
      <div className='flex min-w-0 flex-1 items-center gap-2'>
        <Link
          to={to ?? `/tasks/${id}`}
          className={cn(
            'inline-flex ui-hit min-w-0 items-center underline underline-offset-2 sm:truncate',
            done && 'text-labelColor',
          )}
          title={title}
        >
          <Text
            size='micro'
            component='span'
            className='min-w-0 [overflow-wrap:anywhere] sm:truncate'
          >
            {title || 'untitled'}
          </Text>
        </Link>
        {who && (
          <Text
            size='micro'
            variant='label'
            component='span'
            title={who}
            className='hidden max-w-[45%] truncate text-labelColor sm:inline'
          >
            {who}
          </Text>
        )}
      </div>
      {onRemove && (
        <Close
          className='[@media(pointer:coarse)]:h-[var(--menu-row,2.75rem)] [@media(pointer:coarse)]:py-1'
          aria-label={removeLabel}
          disabled={removing}
          onClick={onRemove}
        />
      )}
    </div>
  );
}

/**
 * ПИКЕР ВТОРОЙ КАРТОЧКИ. Поиск, а не список: карточек на доске сотни, и «какая из ЭТИХ» —
 * неотвечаемый вопрос. Фильтр живёт здесь, снаружи примитива, — так же, как у остальных
 * комбобоксов репозитория.
 */
function TaskCombobox({
  placeholder,
  exclude,
  onPick,
}: {
  placeholder: string;
  exclude: Set<number>;
  onPick: (id: number) => void;
}) {
  // The parent picker mounts only after the user opens “make subtask of”.
  const { data, isLoading, isError, refetch } = useTasks(ALL_TASKS);
  const tasks = data?.tasks ?? EMPTY_TASKS;

  const filter = useMemo(
    () =>
      (query: string): ComboboxGroup[] => {
        const q = query.trim().toLowerCase();
        const rows = tasks
          .filter((t) => !exclude.has(t.id))
          .filter((t) => !q || `${t.task.title} ${t.ticker}`.toLowerCase().includes(q))
          // Потолок строк — не украшение: комбобокс рисует всё, что ему дали, и тысяча
          // кнопок в поповере кладёт кадр на каждое нажатие клавиши.
          .slice(0, 50)
          .map((t) => ({
            value: String(t.id),
            label: [t.ticker, t.task.title || 'untitled'].filter(Boolean).join(' · '),
          }));
        return rows.length ? [{ key: 'tasks', label: 'tasks', options: rows }] : [];
      },
    [tasks, exclude],
  );

  if (isLoading) return <Loader label='loading tasks' />;
  if (isError && !data) return <LoadError subject='tasks' retry={refetch} />;
  return (
    <div className='min-w-0 flex-1 [&_[data-combobox-empty]]:[overflow-wrap:anywhere]'>
      <Combobox
        name='task-target'
        placeholder={placeholder}
        searchPlaceholder='search'
        filter={filter}
        onSelect={(v) => onPick(Number(v))}
      />
    </div>
  );
}

/** Дети карточки — фильтр того же списка (см. довод в `TaskRelations`). */
function useChildren(taskId: number) {
  const childFilter = useMemo(() => ({ parentTaskId: taskId }), [taskId]);
  return useTasks(childFilter);
}

const EMPTY_TASKS: Task[] = [];

/**
 * ПИКЕР РОДИТЕЛЯ — живёт в меню «⋯» страницы (detail v2): ставить родителя — редкое действие, и
 * всегда открытое поле «make this a subtask of…» в блоке связей было шумом на каждой карточке.
 * Тот же пикер и та же мутация, что стояли здесь; меняется только дверь к ним.
 */
export function ParentPicker({ task, onDone }: { task: Task; onDone: () => void }) {
  const setParent = useSetTaskParent();
  const childQuery = useChildren(task.id);
  const children = childQuery.data?.tasks ?? EMPTY_TASKS;

  // Нельзя предложить себя (петля) и собственных детей.
  const exclude = useMemo(() => {
    const s = new Set<number>([task.id]);
    for (const c of children) s.add(c.id);
    return s;
  }, [task.id, children]);

  return (
    <div className='flex flex-col items-stretch gap-2 sm:flex-row sm:items-center'>
      {setParent.isPending ? (
        <Loader label='saving parent' />
      ) : childQuery.isLoading ? (
        <Loader label='loading subtasks' />
      ) : childQuery.isError ? (
        <LoadError subject='subtasks' retry={childQuery.refetch} />
      ) : (
        <TaskCombobox
          placeholder='make this a subtask of…'
          exclude={exclude}
          onPick={(id) =>
            setParent.mutate({ id: task.id, parentTaskId: id }, { onSuccess: () => onDone() })
          }
        />
      )}
      <Button
        type='button'
        variant='underline'
        size='xs'
        disabled={setParent.isPending}
        onClick={onDone}
      >
        cancel
      </Button>
    </div>
  );
}

/** Подпись группы внутри блока — тот же микро-капс, что у соседних групп. */
function GroupWord({ children }: { children: React.ReactNode }) {
  return (
    <Text size='micro' variant='label' tracking='label' component='span' className='uppercase'>
      {children}
    </Text>
  );
}

/**
 * КАРТОЧКА ДОСКИ НА СТРАНИЦЕ ЗАДАЧИ — тот же `TaskCardBody`, облегчённый (`slim`). Щелчок ведёт
 * на задачу; × снимает связь и до карточки не доходит.
 */
function TaskLinkTile({
  tileRef,
  task,
  onRemove,
  removeLabel,
  struck,
}: {
  tileRef?: React.Ref<HTMLDivElement>;
  task: Task;
  onRemove?: () => void;
  removeLabel?: string;
  struck?: boolean;
}) {
  const navigate = useNavigate();
  const open = () => navigate(taskPath(task));
  return (
    <div
      ref={tileRef}
      role='link'
      tabIndex={0}
      aria-label={task.task.title || 'untitled'}
      onClick={open}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === 'Enter') open();
      }}
      className='min-w-0 cursor-pointer select-none [-webkit-touch-callout:none] focus-visible:underline'
    >
      <TaskCardBody task={task} slim={{ onRemove, removeLabel, struck }} />
    </div>
  );
}

/**
 * Связь приезжает с заголовком, статусом и людьми — карточка рисуется сразу. Тикер и срок
 * загружаются только около видимой части страницы, в том числе в длинных списках.
 */
function relationStub(r: TaskRelation): Task {
  return {
    id: r.taskId,
    task: { ...emptyTaskInsert(), title: r.title, assignees: r.assignees },
    boardId: r.boardId,
    ticker: '',
    status: r.status,
    statusSince: '',
    statusSinceApprox: false,
    position: 0,
    media: [],
    files: [],
    folders: [],
    statusHistory: [],
    checklist: [],
    createdBy: '',
    createdAt: '',
    updatedAt: '',
    startedAt: '',
    archivedAt: r.archived ? 'archived' : '',
    parentTaskId: 0,
    relations: [],
    subtaskTotal: 0,
    subtaskDone: 0,
  };
}

function RelationTile({ relation, onRemove }: { relation: TaskRelation; onRemove?: () => void }) {
  const tile = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!tile.current || near) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(tile.current);
    return () => observer.disconnect();
  }, [near]);
  const { data } = useTask(near ? relation.taskId : null);
  const task = data ?? relationStub(relation);
  const closed = relation.status === 'TASK_STATUS_DONE';
  return (
    <TaskLinkTile
      task={task}
      tileRef={tile}
      struck={closed}
      onRemove={onRemove}
      removeLabel={`remove ${relation.title || 'untitled'}`}
    />
  );
}

const GRID = 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3';

/**
 * Сводка ведёт к списку «blocked by» ниже. Обратная связь «blocks» показана только здесь.
 * Если все блокеры закрыты, замок пропадает. Синей полосы нет.
 */
export function BlockerMark({ task, canWrite }: { task: Task; canWrite: boolean }) {
  const deleteRelation = useDeleteTaskRelation();
  const groups = (['TASK_LINK_KIND_BLOCKED_BY', 'TASK_LINK_KIND_BLOCKS'] as const)
    .map((kind) => ({ kind, rows: relationsOfKind(task.relations, kind) }))
    .filter((g) => g.rows.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className='flex flex-col gap-3'>
      {groups.map(({ kind, rows }) => {
        if (kind === 'TASK_LINK_KIND_BLOCKED_BY') {
          const count = openBlockers(rows).length;
          return (
            <Button
              key={kind}
              size='sm'
              variant='underline'
              className='ui-menu-row flex w-fit items-center gap-1.5 [@media(pointer:coarse)]:min-h-11'
              onClick={() => {
                const section = document.getElementById('task-blockers');
                section?.querySelector<HTMLButtonElement>('[data-section-collapsed]')?.click();
                section?.scrollIntoView({ block: 'start' });
              }}
            >
              {count > 0 && <Glyph name='lock' aria-hidden className='size-3.5' />}
              {RELATION_LABEL[kind]} · {rows.length} ({count} open)
            </Button>
          );
        }
        return (
          <div key={kind} className='flex flex-col gap-1.5'>
            <Text
              size='micro'
              component='span'
              className='flex items-center gap-1.5 uppercase tracking-label text-labelColor'
            >
              {RELATION_LABEL[kind]}
            </Text>
            <div className='flex flex-col gap-2'>
              {rows.map((r) => (
                <RelationTile
                  key={r.taskId}
                  relation={r}
                  onRemove={
                    canWrite
                      ? () =>
                          deleteRelation.mutate({ taskId: task.id, otherTaskId: r.taskId, kind })
                      : undefined
                  }
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * ДОБАВЛЕНИЕ — ПУНКТИРНАЯ ЯЧЕЙКА ПОСЛЕДНЕЙ КАРТОЧКОЙ СЕТКИ (владелец 18.12, макет
 * U9ZCgHZ3AiGPWu2Ke4GQK4 «2 · slot»). В шапке блока кнопок нет. Клик превращает ячейку в поле на
 * всю ширину сетки: печатаешь название — Enter создаёт (если блок умеет создавать); лупа справа
 * переключает поле в поиск существующей задачи, список совпадений — прямо под полем. Блок, который
 * только выбирает (блокер), открывается сразу поиском. Enter оставляет поле для следующей;
 * Esc или уход фокуса из пустого поля возвращают ячейку.
 */
function TaskAddSlot({
  noun,
  boardId,
  exclude,
  onCreate,
  onPick,
}: {
  noun: string;
  /** Доска карточки: без запроса поиск показывает её задачи. */
  boardId: number;
  /** Кого нельзя выбрать: сама карточка и те, с кем связь уже есть. */
  exclude: Set<number>;
  onCreate?: (title: string) => Promise<void>;
  onPick: (task: Task) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(!onCreate);
  const [limit, setLimit] = useState(8);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Вся доска читается только в режиме поиска — тот же замок, что у TaskCombobox.
  const { data, isLoading, isError, refetch } = useTasks(ALL_TASKS, open && searching);

  const q = draft.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!searching) return [];
    return (data?.tasks ?? [])
      .filter((t) => !t.archivedAt && !exclude.has(t.id))
      .filter((t) =>
        q ? `${t.task.title} ${t.ticker}`.toLowerCase().includes(q) : t.boardId === boardId,
      )
      .sort(
        (a, b) => Number(a.status === 'TASK_STATUS_DONE') - Number(b.status === 'TASK_STATUS_DONE'),
      );
  }, [data, searching, exclude, q, boardId]);
  const found = matches.slice(0, limit);

  const navigation = useListboxNavigation(draft, found.length);
  const { active, setActive } = navigation;

  const close = () => {
    setOpen(false);
    setDraft('');
    setActive(-1);
    setSearching(!onCreate);
    setLimit(8);
  };

  const run = useSingleSubmit(async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setDraft(clearSubmittedDraft(draft));
      setActive(-1);
    } catch {
      /* snackbar shown by the mutation */
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  });

  const create = () => {
    const title = draft.trim();
    if (title && onCreate && !busy) void run(() => onCreate(title));
  };

  if (!open) {
    return (
      <AddDoor shape='tile' className='ui-menu-row min-h-11 w-full' onClick={() => setOpen(true)}>
        {noun}
      </AddDoor>
    );
  }

  return (
    <div
      ref={boxRef}
      onPointerMove={navigation.onPointerMove}
      onMouseDown={(e) => {
        // WebKit can blur an empty input before the clicked button receives its click.
        if ((e.target as Element).closest('button')) e.preventDefault();
      }}
      className='col-span-full'
      onBlur={(e) => {
        if (!draft.trim() && !boxRef.current?.contains(e.relatedTarget as Node)) close();
      }}
    >
      <div className='flex items-stretch border border-borderColor bg-bgColor focus-within:border-textColor'>
        <Input
          ref={inputRef}
          autoFocus
          name={`new-${noun}`}
          {...(searching && navigation.inputProps)}
          aria-label={searching ? `find ${noun}` : `new ${noun}`}
          placeholder={searching ? 'search tasks' : 'subtask title'}
          inputMode={searching ? 'search' : 'text'}
          value={draft}
          className='min-h-11 min-w-0 flex-1 border-0 focus:border-0 sm:[@media(pointer:fine)]:min-h-8'
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            setDraft(e.target.value);
            setLimit(8);
            navigation.search(e.target.value);
          }}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              close();
              return;
            }
            if (searching && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              navigation.move(e.key);
              return;
            }
            if (e.key !== 'Enter' || busy || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (searching) {
              const pick = active >= 0 ? found[active] : undefined;
              if (pick) void run(() => onPick(pick));
            } else create();
          }}
        />
        {onCreate && !searching && (
          <Button
            type='button'
            variant='secondary'
            size='sm'
            className='border-y-0 border-r-0'
            aria-label='add subtask'
            disabled={!draft.trim()}
            loading={busy}
            onClick={create}
          >
            add
          </Button>
        )}
        {onCreate && (
          <Button
            disabled={busy}
            type='button'
            variant='default'
            aria-label={`find existing ${noun}`}
            aria-pressed={searching}
            onClick={() => {
              setSearching((v) => !v);
              setActive(-1);
              inputRef.current?.focus();
            }}
            className={cn(
              'ui-menu-row flex min-h-11 w-11 shrink-0 items-center justify-center border-l border-borderColor sm:[@media(pointer:fine)]:min-h-8 sm:[@media(pointer:fine)]:w-9',
              searching ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg',
            )}
          >
            <Glyph name='search' className='size-4' />
          </Button>
        )}
      </div>
      {searching && (
        <>
          {isLoading ? (
            <Loader label='loading tasks' />
          ) : isError ? (
            <LoadError subject='tasks' retry={refetch} />
          ) : (
            <div
              {...navigation.listProps}
              role='listbox'
              className='-mt-px max-h-[45dvh] overflow-y-auto overscroll-contain border border-textColor bg-bgColor'
            >
              {found.length === 0 ? (
                <div className='px-2 py-1.5 [overflow-wrap:anywhere]'>
                  <Text size='micro' variant='label' component='span'>
                    {q ? `nothing matches “${draft.trim()}”` : 'nothing to pick'}
                  </Text>
                </div>
              ) : (
                found.map((t, i) => (
                  <Button
                    key={t.id}
                    type='button'
                    variant='default'
                    role='option'
                    aria-selected={i === active}
                    disabled={busy}
                    {...navigation.optionProps(i)}
                    onClick={() => void run(() => onPick(t))}
                    className={cn(
                      'ui-menu-row flex min-h-11 w-full items-center gap-3 px-2 text-left sm:[@media(pointer:fine)]:min-h-8',
                      i === active && 'bg-pageBg',
                    )}
                  >
                    <Text
                      size='micro'
                      variant='label'
                      component='span'
                      className='flex w-16 shrink-0 items-center'
                    >
                      {t.ticker}
                    </Text>
                    <Text
                      size='micro'
                      component='span'
                      className='min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere]'
                    >
                      {t.task.title || 'untitled'}
                    </Text>
                    <Text size='micro' variant='label' component='span' className='shrink-0'>
                      {STATUS_LABEL[t.status]}
                    </Text>
                  </Button>
                ))
              )}
            </div>
          )}
          {!isError && matches.length > found.length && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              className='min-h-11'
              onClick={() => setLimit((size) => size + 24)}
            >
              show more · {found.length} of {matches.length}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

export function TaskRelations({
  task,
  canWrite,
  className,
}: {
  task: Task;
  canWrite: boolean;
  className?: string;
}) {
  const setParent = useSetTaskParent();
  const addRelation = useAddTaskRelation();
  const deleteRelation = useDeleteTaskRelation();

  // РОДИТЕЛЬ. На проводе у него только номер; `useTask` сам не стреляет при нуле.
  const { data: parent } = useTask(task.parentTaskId > 0 ? task.parentTaskId : null);

  // ДЕТИ — ФИЛЬТР ТОГО ЖЕ СПИСКА, А НЕ НОВЫЙ RPC.
  const childQuery = useChildren(task.id);
  const children = childQuery.data?.tasks ?? EMPTY_TASKS;

  const createTask = useCreateTask();
  async function onCreate(title: string) {
    await createTask.mutateAsync({
      // Сабтаска рождается на доске родителя, в первой рабочей колонке.
      content: { ...emptyTaskInsert(), title },
      boardId: task.boardId,
      status: 'TASK_STATUS_TODO',
      parentTaskId: task.id,
    });
  }

  async function pickSubtask(picked: Task) {
    await setParent.mutateAsync({ id: picked.id, parentTaskId: task.id });
  }
  async function pickBlocker(picked: Task) {
    await addRelation.mutateAsync({
      taskId: task.id,
      otherTaskId: picked.id,
      kind: 'TASK_LINK_KIND_BLOCKED_BY',
    });
  }

  const hasParent = task.parentTaskId > 0;
  const blockedBy = relationsOfKind(task.relations, 'TASK_LINK_KIND_BLOCKED_BY');
  const relates = relationsOfKind(task.relations, 'TASK_LINK_KIND_RELATES');
  const done = children.filter((c) => c.status === 'TASK_STATUS_DONE').length;
  const openCount = openBlockers(blockedBy).length;

  // Себя, своих детей и родителя в сабтаски не предложить (петля); уже стоящих блокеров — тоже.
  const subtaskExclude = new Set<number>([
    task.id,
    task.parentTaskId,
    ...children.map((c) => c.id),
  ]);
  const blockerExclude = new Set<number>([task.id, ...blockedBy.map((r) => r.taskId)]);

  return (
    <>
      {(canWrite ||
        children.length > 0 ||
        hasParent ||
        childQuery.isError ||
        childQuery.isLoading) && (
        <Section
          title='subtasks'
          collapsible={children.length > 10}
          className={className}
          question={
            children.length > 0 && (
              <span className='inline-flex items-center gap-2 align-middle'>
                <span className='tabular-nums'>
                  {done}/{children.length}
                </span>
                <span className='h-0.5 w-10 bg-hairline' aria-hidden>
                  <span
                    className='block h-full bg-textColor'
                    style={{ width: `${Math.round((100 * done) / children.length)}%` }}
                  />
                </span>
              </span>
            )
          }
        >
          {hasParent && (
            <div className='flex flex-col gap-1'>
              <GroupWord>parent</GroupWord>
              <TaskRow
                id={task.parentTaskId}
                to={parent ? taskPath(parent) : undefined}
                title={parent?.task.title ?? ''}
                assignees={parent?.task.assignees}
                done={parent?.status === 'TASK_STATUS_DONE'}
                onRemove={
                  canWrite ? () => setParent.mutate({ id: task.id, parentTaskId: 0 }) : undefined
                }
                removeLabel='detach from parent'
                removing={setParent.isPending}
              />
            </div>
          )}
          {childQuery.isLoading && <Loader label='loading subtasks' />}
          {childQuery.isError && <LoadError subject='subtasks' retry={childQuery.refetch} />}
          {((canWrite && !childQuery.isLoading && !childQuery.isError) || children.length > 0) && (
            <div className={GRID}>
              {children.map((c) => (
                <TaskLinkTile
                  key={c.id}
                  task={c}
                  onRemove={
                    canWrite ? () => setParent.mutate({ id: c.id, parentTaskId: 0 }) : undefined
                  }
                  removeLabel={`detach subtask ${c.task.title || 'untitled'}`}
                />
              ))}
              {canWrite && !childQuery.isLoading && !childQuery.isError && (
                <TaskAddSlot
                  noun='subtask'
                  boardId={task.boardId}
                  exclude={subtaskExclude}
                  onCreate={onCreate}
                  onPick={pickSubtask}
                />
              )}
            </div>
          )}
        </Section>
      )}

      {(canWrite || blockedBy.length > 0) && (
        <Section
          id='task-blockers'
          title='blocked by'
          collapsible={blockedBy.length > 10}
          className={className}
          question={openCount > 0 ? `${openCount} open` : undefined}
        >
          {(canWrite || blockedBy.length > 0) && (
            <div className={GRID}>
              {blockedBy.map((r) => (
                <RelationTile
                  key={r.taskId}
                  relation={r}
                  onRemove={
                    canWrite
                      ? () =>
                          deleteRelation.mutate({
                            taskId: task.id,
                            otherTaskId: r.taskId,
                            kind: 'TASK_LINK_KIND_BLOCKED_BY',
                          })
                      : undefined
                  }
                />
              ))}
              {canWrite && (
                <TaskAddSlot
                  noun='blocker'
                  boardId={task.boardId}
                  exclude={blockerExclude}
                  onPick={pickBlocker}
                />
              )}
            </div>
          )}
        </Section>
      )}

      {relates.length > 0 && (
        <Section title='relates to' className={className}>
          <div className='flex flex-col'>
            {relates.map((r) => (
              <TaskRow
                key={r.taskId}
                id={r.taskId}
                title={r.title}
                assignees={r.assignees}
                done={r.status === 'TASK_STATUS_DONE'}
                onRemove={
                  canWrite
                    ? () =>
                        deleteRelation.mutate({
                          taskId: task.id,
                          otherTaskId: r.taskId,
                          kind: 'TASK_LINK_KIND_RELATES',
                        })
                    : undefined
                }
                removeLabel={`remove link to ${r.title || 'untitled'}`}
                removing={deleteRelation.isPending}
              />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

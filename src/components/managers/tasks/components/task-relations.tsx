import { useMemo, useState } from 'react';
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
  Section,
  Text,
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
import { TaskBoardPicker, type TaskPickMode } from './task-board-picker';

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
 * `TaskRelation` приезжает с заголовком, статусом, доской и признаком архива. Ни один ряд здесь
 * не ходит за вторым концом — ни бейдж «blocked», ни список связей не имеют права стоить N+1.
 * Единственное исключение — РОДИТЕЛЬ: у него на проводе один лишь номер, и заголовок для него
 * приходится прочитать (`useTask`) ровно один, отдельным чтением.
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
            'inline-flex min-h-11 min-w-0 items-center underline underline-offset-2 sm:min-h-0 sm:truncate',
            done && 'text-labelColor',
          )}
          title={title}
        >
          <Text size='micro' component='span' className='sm:truncate'>
            {title || 'untitled'}
          </Text>
        </Link>
        {who && (
          <Text
            size='micro'
            variant='label'
            component='span'
            className='hidden shrink-0 text-labelColor sm:inline'
          >
            {who}
          </Text>
        )}
      </div>
      {onRemove && (
        <Close size='sm' aria-label={removeLabel} disabled={removing} onClick={onRemove} />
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
  /** Кого нельзя выбрать: сама карточка и те, с кем связь уже есть. */
  exclude: Set<number>;
  onPick: (id: number) => void;
}) {
  /**
   * СПИСОК ЗАДАЧ БЕРЁТСЯ ТОЛЬКО КОГДА ПИКЕР ТРОНУЛИ. Это чтение ВСЕЙ доски (потолок 1000 строк),
   * и без этого замка оно уходило бы при каждом открытии карточки — ради поповера, который в
   * большинстве случаев так и не открывают. Взводится на `pointerdown` в фазе перехвата: он
   * приходит РАНЬШЕ, чем `click` откроет список, поэтому запрос успевает уйти к моменту, когда
   * человеку есть на что смотреть.
   */
  const [armed, setArmed] = useState(false);
  const { data } = useTasks(ALL_TASKS, armed);
  const tasks = data?.tasks ?? [];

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

  return (
    <div
      className='min-w-0 flex-1 [&_button]:min-h-11 sm:[&_button]:min-h-0'
      onPointerDownCapture={() => setArmed(true)}
    >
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
  const { data } = useTasks(childFilter);
  return data?.tasks ?? EMPTY_TASKS;
}

const EMPTY_TASKS: Task[] = [];

/**
 * ПИКЕР РОДИТЕЛЯ — живёт в меню «⋯» страницы (detail v2): ставить родителя — редкое действие, и
 * всегда открытое поле «make this a subtask of…» в блоке связей было шумом на каждой карточке.
 * Тот же пикер и та же мутация, что стояли здесь; меняется только дверь к ним.
 */
export function ParentPicker({ task, onDone }: { task: Task; onDone: () => void }) {
  const setParent = useSetTaskParent();
  const children = useChildren(task.id);

  // Нельзя предложить себя (петля) и собственных детей.
  const exclude = useMemo(() => {
    const s = new Set<number>([task.id]);
    for (const c of children) s.add(c.id);
    return s;
  }, [task.id, children]);

  return (
    <div className='flex flex-col items-stretch gap-2 sm:flex-row sm:items-center'>
      <TaskCombobox
        placeholder='make this a subtask of…'
        exclude={exclude}
        onPick={(id) =>
          setParent.mutate({ id: task.id, parentTaskId: id }, { onSuccess: () => onDone() })
        }
      />
      <Button
        type='button'
        variant='underline'
        size='xs'
        className='min-h-11 sm:min-h-0'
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
  task,
  onRemove,
  removeLabel,
  struck,
}: {
  task: Task;
  onRemove?: () => void;
  removeLabel?: string;
  struck?: boolean;
}) {
  const navigate = useNavigate();
  const open = () => navigate(taskPath(task));
  return (
    <div
      role='link'
      tabIndex={0}
      aria-label={task.task.title || 'untitled'}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter') open();
      }}
      className='min-w-0 cursor-pointer outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-textColor'
    >
      <TaskCardBody task={task} slim={{ onRemove, removeLabel, struck }} />
    </div>
  );
}

/**
 * Связь приезжает с заголовком, статусом и людьми — карточка рисуется сразу. Тикер, приоритет и
 * срок дочитывает та же `useTask`, что у строки родителя; блокеров у задачи единицы.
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
  const { data } = useTask(relation.taskId);
  const task = data ?? relationStub(relation);
  const closed = relation.status === 'TASK_STATUS_DONE';
  return (
    <TaskLinkTile
      task={task}
      struck={closed}
      onRemove={onRemove}
      removeLabel={`remove ${relation.title || 'untitled'}`}
    />
  );
}

const GRID = 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3';

/**
 * МЕТКА ПОД ПОЛЯМИ: замок + «blocked by» + карточка блокера; на самом блокере — «blocks».
 * Закрытый блокер — серый и зачёркнутый, замок пропадает. Синей полосы нет.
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
        const open = kind === 'TASK_LINK_KIND_BLOCKED_BY' && openBlockers(rows).length > 0;
        return (
          <div key={kind} className='flex flex-col gap-1.5'>
            <Text
              size='micro'
              component='span'
              className={cn(
                'flex items-center gap-1.5 uppercase tracking-label',
                !open && 'text-labelColor',
              )}
            >
              {open && <Glyph name='lock' aria-hidden className='size-3.5' />}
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

/** «+ subtask» — поле в блоке: Enter создаёт, «pick» выбирает существующую, Esc закрывает. */
function SubtaskInput({
  onCreate,
  onPick,
  onClose,
}: {
  onCreate: (title: string) => Promise<void>;
  onPick: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className='flex items-center gap-3'>
      <Input
        autoFocus
        name='new-subtask'
        aria-label='new subtask'
        placeholder='title'
        value={draft}
        disabled={busy}
        className='min-h-11 min-w-0 flex-1 sm:min-h-8'
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
        onKeyDown={async (e: React.KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
          if (e.key !== 'Enter' || !draft.trim() || busy) return;
          e.preventDefault();
          setBusy(true);
          try {
            await onCreate(draft.trim());
            setDraft('');
          } catch {
            /* snackbar shown by the mutation */
          } finally {
            setBusy(false);
          }
        }}
      />
      <Button
        type='button'
        variant='underline'
        size='xs'
        className='min-h-11 sm:min-h-0'
        onClick={onPick}
      >
        pick
      </Button>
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

  /** Какой пикер открыт; `null` — ни одного. */
  const [picker, setPicker] = useState<TaskPickMode | null>(null);
  // Последний режим живёт дольше открытия: закрывающаяся модалка не должна мигнуть чужим заголовком.
  const [lastMode, setLastMode] = useState<TaskPickMode>('blocker');
  if (picker && picker !== lastMode) setLastMode(picker);
  const [adding, setAdding] = useState(false);

  // РОДИТЕЛЬ. На проводе у него только номер; `useTask` сам не стреляет при нуле.
  const { data: parent } = useTask(task.parentTaskId > 0 ? task.parentTaskId : null);

  // ДЕТИ — ФИЛЬТР ТОГО ЖЕ СПИСКА, А НЕ НОВЫЙ RPC.
  const children = useChildren(task.id);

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

  async function onPick(picked: Task) {
    if (picker === 'subtask') {
      await setParent.mutateAsync({ id: picked.id, parentTaskId: task.id });
    } else {
      await addRelation.mutateAsync({
        taskId: task.id,
        otherTaskId: picked.id,
        kind: 'TASK_LINK_KIND_BLOCKED_BY',
      });
    }
    setPicker(null);
  }

  const hasParent = task.parentTaskId > 0;
  const blockedBy = relationsOfKind(task.relations, 'TASK_LINK_KIND_BLOCKED_BY');
  const relates = relationsOfKind(task.relations, 'TASK_LINK_KIND_RELATES');
  const done = children.filter((c) => c.status === 'TASK_STATUS_DONE').length;
  const openCount = openBlockers(blockedBy).length;

  const door = (label: string, onClick: () => void) =>
    canWrite && (
      <AddDoor shape='inline' className='min-h-11 sm:min-h-0' onClick={onClick}>
        {label}
      </AddDoor>
    );

  return (
    <>
      {(canWrite || children.length > 0 || hasParent) && (
        <Section
          title='subtasks'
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
          action={door('subtask', () => setAdding(true))}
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
          {canWrite && adding && (
            <SubtaskInput
              onCreate={onCreate}
              onPick={() => setPicker('subtask')}
              onClose={() => setAdding(false)}
            />
          )}
          {children.length > 0 && (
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
            </div>
          )}
        </Section>
      )}

      {(canWrite || blockedBy.length > 0) && (
        <Section
          title='blocked by'
          className={className}
          question={openCount > 0 ? `${openCount} open` : undefined}
          action={door('blocker', () => setPicker('blocker'))}
        >
          {blockedBy.length > 0 && (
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

      {canWrite && (
        <TaskBoardPicker
          open={picker !== null}
          mode={picker ?? lastMode}
          task={task}
          onClose={() => setPicker(null)}
          onPick={onPick}
          onCreate={(picker ?? lastMode) === 'subtask' ? onCreate : undefined}
        />
      )}
    </>
  );
}

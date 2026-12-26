import { useState } from 'react';
import { matchesPerson, personTag, usePeopleDirectory } from 'components/people/directory';
import { cn } from 'lib/utility';
import {
  Avatar,
  Button,
  CheckIcon,
  Chip,
  ChipRow,
  Close,
  GenericPopover,
  GroupLabel,
  Input,
  Text,
} from 'ui';
import { isPast } from 'components/home/model';
import { Task, TaskPriority } from '../api/types';
import { PRIORITIES, PRIORITY_LABEL } from '../utils/meta';
import { isBlocked } from '../utils/relations';

/**
 * tskFilters v2 — the filter row is CHIPS, not selects. Priority is a single-select
 * chip group (click the lit one to clear it), "my tasks" scopes to the signed-in
 * assignee, and — tskArchive v3 — archived is just another chip here rather than a
 * whole-board mode flip. The column/priority selects are gone: a board already IS its
 * columns, so a status filter only emptied them.
 *
 * SEARCH IS BACK (2026-10-19), at the right end of this row — but not as the old filter over
 * the six cards a column of the open board. It spans EVERY board and the archive, which no
 * board view can answer, and a non-empty query swaps the board for a results list
 * (`task-search.tsx`). The field is passed in as `search`; its state lives in the address.
 *
 * РЯД ЛИЦ (п.3 волны) — второй ярус того же ряда: «my tasks» отвечает только «по своим», а
 * доска обязана уметь и «по чужим». Сужение клиентское: вся доска и так прочитана целиком, а
 * серверный фильтр давал бы второй запрос на каждый клик и разъезжался бы со счётчиками,
 * посчитанными по уже загруженному.
 *
 * ПРОЕКТ — ЧИП ОСОБОГО РОДА: он живёт в АДРЕСЕ (`/tasks?project=N`), а не в сессионных
 * фильтрах, потому что приходят по нему ссылкой со страницы проекта. Поэтому он рисуется
 * здесь, но состояние его снаружи, и снимается он тем же жестом, что и приоритет, — щелчком
 * по зажжённому.
 */

/** Keep 44px targets on touch screens, including landscape tablets. */
export const TAP = 'min-h-11 shrink-0 sm:[@media(pointer:fine)]:min-h-0';
const filterTap = 'min-h-11 shrink-0 sm:[@media(pointer:fine)]:min-h-8';

export interface TaskFilters {
  priority: TaskPriority | '';
  mine: boolean;
  /**
   * СУЖЕНИЕ ПО ЧЕЛОВЕКУ. `undefined` = выключено, `''` = кучка «никто не взял».
   * Различать пустую строку и отсутствие обязательно: «неназначенные» — законный ответ на
   * вопрос «на чём кто стоит», и слить его с «фильтра нет» значило бы потерять целую кучку.
   */
  assignee?: string;
  /** Срок прошёл (раньше сегодняшнего дня), карточка не в done. */
  overdue: boolean;
  /** Есть открытый блокер (`isBlocked`). */
  blocked: boolean;
  /** Карточку завёл я (`createdBy`). */
  byMe: boolean;
}

export interface TaskProjectFilter {
  id: number;
  label: string;
  count?: number;
}

export const emptyFilters: TaskFilters = {
  priority: '',
  mine: false,
  assignee: undefined,
  overdue: false,
  blocked: false,
  byMe: false,
};

export function filtersActive(f: TaskFilters): boolean {
  return (
    f.priority !== '' || f.mine || f.assignee !== undefined || f.overdue || f.blocked || f.byMe
  );
}

/**
 * ФИЛЬТРЫ ЖИВУТ В АДРЕСЕ (п.8 волны): суженную доску отправляют ссылкой, и получатель видит то же.
 * Ключи короткие и читаемые глазами — их видно в чате, куда ссылку вставили:
 * `priority=high`, `mine=1`, `person=<имя>`, `unassigned=1`, `overdue=1`, `blocked=1`, `by=me`.
 * `archived=1` и `project=N` читает страница — они не в `TaskFilters`.
 */
export const FILTER_PARAM_KEYS = [
  'priority',
  'mine',
  'person',
  'unassigned',
  'overdue',
  'blocked',
  'by',
] as const;

const PRIORITY_BY_WORD = new Map(PRIORITIES.map((p) => [PRIORITY_LABEL[p], p]));

export function filtersFromParams(params: URLSearchParams): TaskFilters {
  const on = (k: string) => params.get(k) === '1';
  const person = params.get('person')?.trim();
  return setFilter(emptyFilters, {
    priority: PRIORITY_BY_WORD.get(params.get('priority') ?? '') ?? '',
    mine: on('mine'),
    // Лицо важнее «никто не взял»: два ключа сразу — ссылка, собранная руками.
    assignee: person ? person : on('unassigned') ? '' : undefined,
    overdue: on('overdue'),
    blocked: on('blocked'),
    byMe: params.get('by') === 'me',
  });
}

/** Новый адрес: прежние чужие ключи (`q`, `project`, `archived`…) остаются как были. */
export function filtersToParams(params: URLSearchParams, f: TaskFilters): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const k of FILTER_PARAM_KEYS) next.delete(k);
  if (f.priority) next.set('priority', PRIORITY_LABEL[f.priority]);
  if (f.mine) next.set('mine', '1');
  if (f.assignee === '') next.set('unassigned', '1');
  else if (f.assignee !== undefined) next.set('person', f.assignee);
  if (f.overdue) next.set('overdue', '1');
  if (f.blocked) next.set('blocked', '1');
  if (f.byMe) next.set('by', 'me');
  return next;
}

/** Number shown on the phone's compact filters door. `mine` has its own door beside it. */
export function taskFilterCount(
  filters: TaskFilters,
  showArchived: boolean,
  projectScoped: boolean,
): number {
  return (
    Number(filters.priority !== '') +
    Number(filters.assignee !== undefined) +
    Number(filters.overdue) +
    Number(filters.blocked) +
    Number(filters.byMe) +
    Number(showArchived) +
    Number(projectScoped)
  );
}

/**
 * ОДНО МЕСТО, ГДЕ «МОИ» И ЛИЦО ГАСЯТ ДРУГ ДРУГА.
 *
 * Зажечь одновременно «my tasks» и чужое лицо — значит спросить «задачи, которые у меня И у
 * него», а это на доске из нескольких человек почти всегда ПУСТО. Пустая доска после клика
 * читается как поломка, а не как честный ответ, поэтому второй выбор снимает первый.
 *
 * Правило живёт ЗДЕСЬ, а не в обработчиках чипов: обработчиков три (приоритет, «мои», лицо), и
 * три копии одного правила разошлись бы на первой же правке.
 */
export function setFilter(f: TaskFilters, patch: Partial<TaskFilters>): TaskFilters {
  const next = { ...f, ...patch };
  if (patch.mine) next.assignee = undefined;
  if (patch.assignee !== undefined) next.mine = false;
  return next;
}

export function applyFilters(
  tasks: Task[],
  f: TaskFilters,
  currentUser?: string,
  now: Date = new Date(),
): Task[] {
  return tasks.filter((t) => {
    if (f.overdue && (t.status === 'TASK_STATUS_DONE' || !isPast(t.task.dueDate, now)))
      return false;
    if (f.blocked && !isBlocked(t)) return false;
    if (f.byMe && !(!!currentUser && t.createdBy === currentUser)) return false;
    if (f.priority && t.task.priority !== f.priority) return false;
    // «МОЯ» = Я В СПИСКЕ, а не я первый. Кучка человека отвечает на вопрос «на чём он стоит»,
    // а не «чего он единственный владелец», поэтому задача на двоих считается обоим.
    if (f.mine && !(!!currentUser && t.task.assignees.includes(currentUser))) return false;
    if (f.assignee !== undefined) {
      if (f.assignee === '') {
        if (t.task.assignees.length > 0) return false;
      } else if (!t.task.assignees.includes(f.assignee)) return false;
    }
    return true;
  });
}

/**
 * КУЧКИ ПО ЛЮДЯМ ДЛЯ РЯДА ЛИЦ. Считаются по НЕсуженным задачам той доски, что открыта: ряд
 * отвечает на вопрос «кто сколько тянет на этой доске», и пересчитывать его по уже
 * отфильтрованному значило бы, что нажатие на лицо обнуляет соседние числа.
 *
 * Задача с двумя исполнителями считается ОБОИМ — кучка человека это «на чём он стоит», а не
 * «чего он единственный владелец». Поэтому сумма кучек законно больше числа карточек.
 *
 * Кучка `''` («никто не взял») стоит ПОСЛЕДНЕЙ, а не по величине: это не человек, и место
 * среди людей по счёту читалось бы как ещё один сотрудник.
 */
export function assigneePiles(
  tasks: Task[],
  /**
   * Зажжённое лицо, которое обязано остаться в ряду, даже если на этой доске у него ноль
   * карточек. Фильтр один на все доски, а кучки считаются по открытой: без этого при
   * переключении доски лицо ИСЧЕЗАЛО из ряда, сужение оставалось, и снять его щелчком было
   * нечем — только «clear». У чипа «my tasks» такой ловушки нет, он на месте всегда.
   */
  keep?: string,
): { name: string; count: number }[] {
  const piles = new Map<string, number>();
  let unassigned = 0;
  for (const t of tasks) {
    const names = t.task.assignees.filter((n) => !!n.trim());
    if (names.length === 0) {
      unassigned++;
      continue;
    }
    // Один и тот же человек, названный в карточке дважды, — это одна карточка у него.
    for (const name of new Set(names)) piles.set(name, (piles.get(name) ?? 0) + 1);
  }
  const people = [...piles.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const withUnassigned = unassigned > 0 ? [...people, { name: '', count: unassigned }] : people;
  if (keep === undefined || withUnassigned.some((p) => p.name === keep)) return withUnassigned;
  return [...withUnassigned, { name: keep, count: 0 }];
}

const filterChip = 'min-h-11 justify-center px-1 sm:[@media(pointer:fine)]:min-h-8';
const filterLabel = 'mb-2 border-0 pb-0';

function AssigneeFilter({
  people,
  selected,
  onSelect,
}: {
  people: { name: string; count: number }[];
  selected?: string;
  onSelect: (name?: string) => void;
}) {
  const { who } = usePeopleDirectory();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = people.filter(({ name }) => !needle || matchesPerson(who(name), needle));
  const choose = (name: string) => {
    onSelect(name === selected ? undefined : name);
    setQuery('');
  };
  return (
    <div role='group' aria-label='assignees' className='mt-2 flex min-w-0 flex-col'>
      <div className='relative mb-1'>
        <Input
          type='text'
          value={query}
          inputMode='search'
          placeholder='search assignees'
          aria-label='search assignees'
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && needle && shown.length === 1) {
              e.preventDefault();
              choose(shown[0].name);
            }
          }}
          className='h-11 pr-11 sm:[@media(pointer:fine)]:h-8 sm:[@media(pointer:fine)]:pr-8'
        />
        {query && (
          <Close
            type='button'
            aria-label='clear assignee search'
            onClick={() => setQuery('')}
            className='absolute top-0 right-0 size-11 sm:[@media(pointer:fine)]:size-8'
          />
        )}
      </div>
      {!shown.length && (
        <Text component='span' variant='label' role='status' className='px-2 py-2'>
          no matching assignees
        </Text>
      )}
      {shown.map(({ name, count }) => {
        const person = who(name);
        const tag = personTag(person);
        const active = name === selected;
        return (
          <Button
            key={name}
            type='button'
            aria-pressed={active}
            aria-label={`${tag} ${count}`}
            onClick={() => choose(name)}
            className={cn(
              'flex min-h-11 w-full min-w-0 items-center gap-2.5 px-2 py-1 text-left sm:[@media(pointer:fine)]:min-h-8',
              active ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg focus-visible:bg-pageBg',
            )}
          >
            <Avatar name={tag} identity={name} src={person.avatarUrl} size={24} title={tag} />
            <span className='min-w-0 flex-1 normal-case [overflow-wrap:anywhere]'>{tag}</span>
            {active && <CheckIcon aria-hidden className='size-4 shrink-0' />}
            <span className={cn('shrink-0 text-right tabular-nums', !active && 'text-labelColor')}>
              {count}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

/**
 * БОКС ФИЛЬТРОВ (п.8, выбор владельца C): приоритет, люди, состояние — внутри одного бокса.
 * Снаружи на компьютере только «my tasks» и дверь «+ filter» / «filters N»; телефон кладёт те же
 * группы под свою дверь. Один компонент на оба экрана, чтобы группы не разъехались.
 */
function FilterGroups({
  filters,
  onChange,
  showMine,
  people,
  showArchived,
  onToggleArchived,
}: {
  filters: TaskFilters;
  onChange: (f: TaskFilters) => void;
  showMine: boolean;
  people?: { name: string; count: number }[];
  showArchived: boolean;
  onToggleArchived: () => void;
}) {
  const set = (patch: Partial<TaskFilters>) => onChange(setFilter(filters, patch));
  const toggle = (key: 'overdue' | 'blocked' | 'byMe', label: string) => (
    <Chip
      selected={filters[key]}
      pressed={filters[key]}
      onClick={() => set({ [key]: !filters[key] })}
      className={filterChip}
    >
      {label}
    </Chip>
  );
  const named = people?.filter((p) => p.name !== '') ?? [];
  const unassigned = filters.assignee === '';

  return (
    <>
      <GroupLabel flush className={filterLabel}>
        priority
      </GroupLabel>
      <ChipRow className='grid grid-cols-4 gap-1.5'>
        {PRIORITIES.map((p) => {
          const on = filters.priority === p;
          return (
            <Chip
              key={p}
              selected={on}
              pressed={on}
              onClick={() => set({ priority: on ? '' : p })}
              className={filterChip}
            >
              {PRIORITY_LABEL[p]}
            </Chip>
          );
        })}
      </ChipRow>

      <GroupLabel className={cn(filterLabel, 'mt-4')}>people</GroupLabel>
      <ChipRow className={cn('grid gap-1.5', showMine && 'grid-cols-2')}>
        {showMine && toggle('byMe', 'created by me')}
        <Chip
          selected={unassigned}
          pressed={unassigned}
          onClick={() => set({ assignee: unassigned ? undefined : '' })}
          className={filterChip}
        >
          unassigned
        </Chip>
      </ChipRow>
      {named.length > 0 && (
        <AssigneeFilter
          people={named}
          selected={filters.assignee}
          onSelect={(name) => set({ assignee: name })}
        />
      )}

      <GroupLabel className={cn(filterLabel, 'mt-4')}>state</GroupLabel>
      <ChipRow className='grid grid-cols-3 gap-1.5'>
        {toggle('overdue', 'overdue')}
        {toggle('blocked', 'blocked')}
        <Chip
          selected={showArchived}
          pressed={showArchived}
          onClick={onToggleArchived}
          className={filterChip}
        >
          archived
        </Chip>
      </ChipRow>
    </>
  );
}

export function FiltersBar({
  filters,
  onChange,
  showMine,
  people,
  showArchived,
  onToggleArchived,
  onClear,
  projectLabel,
  onClearProject,
  search,
  mineChip = true,
}: {
  filters: TaskFilters;
  onChange: (f: TaskFilters) => void;
  showMine: boolean;
  /** «my tasks» outside the box; off on my work, which is mine already. */
  mineChip?: boolean;
  /** Кучки по людям (`assigneePiles`); пусто = в боксе только «unassigned». */
  people?: { name: string; count: number }[];
  showArchived: boolean;
  onToggleArchived: () => void;
  onClear: () => void;
  /** Имя проекта из адреса; пусто = доска не сужена проектом. */
  projectLabel?: string;
  onClearProject?: () => void;
  /** Search field (+ scope chips while searching), pinned to the right end of the row. */
  search?: React.ReactNode;
}) {
  const set = (patch: Partial<TaskFilters>) => onChange(setFilter(filters, patch));
  const inBox = taskFilterCount(filters, showArchived, false);
  const dirty = filtersActive(filters) || showArchived || !!projectLabel;

  return (
    <ChipRow className='w-full gap-1.5'>
      {/* Сужение проектом стоит ПЕРВЫМ: пришедший ссылкой видит, почему на доске не все карточки. */}
      {projectLabel && (
        <Chip
          selected
          pressed
          aria-label={`project: ${projectLabel}`}
          onClick={onClearProject}
          className={filterTap}
        >
          project: {projectLabel}
        </Chip>
      )}
      {showMine && mineChip && (
        <Chip
          selected={filters.mine}
          pressed={filters.mine}
          onClick={() => set({ mine: !filters.mine })}
          className={filterTap}
        >
          my tasks
        </Chip>
      )}

      <GenericPopover
        title='filters'
        className='w-84 max-w-[calc(100vw-1rem)] [&>div]:px-4 [&>div:last-child]:max-h-[calc(var(--radix-popper-available-height)-3rem)] [&>div:last-child]:py-4'
        triggerProps={{ 'aria-label': 'filters' }}
        openElement={
          <Chip selected={inBox > 0} dashed={inBox === 0} className={filterTap}>
            {inBox > 0 ? `filters ${inBox}` : '+ filter'}
          </Chip>
        }
      >
        <FilterGroups
          filters={filters}
          onChange={onChange}
          showMine={showMine}
          people={people}
          showArchived={showArchived}
          onToggleArchived={onToggleArchived}
        />
      </GenericPopover>

      {dirty && (
        <Button
          variant='underline'
          size='xs'
          onClick={onClear}
          className={`ml-1 items-center text-labelColor hover:text-textColor ${filterTap}`}
        >
          clear
        </Button>
      )}

      {search && (
        <div className='ml-auto flex min-w-0 max-w-full items-center gap-1.5'>{search}</div>
      )}
    </ChipRow>
  );
}

/** Phone-only expansion below the compact tasks header: project, then the same groups as the box. */
export function PhoneFilterGroups({
  filters,
  onChange,
  showMine,
  people,
  projects,
  projectId,
  onProjectChange,
  showArchived,
  onToggleArchived,
  onClear,
}: {
  filters: TaskFilters;
  onChange: (f: TaskFilters) => void;
  showMine: boolean;
  people?: { name: string; count: number }[];
  projects: TaskProjectFilter[];
  projectId: number;
  onProjectChange: (id: number) => void;
  showArchived: boolean;
  onToggleArchived: () => void;
  onClear: () => void;
}) {
  const dirty = filtersActive(filters) || showArchived || projectId > 0;

  return (
    <div className='border-t border-hairline pt-stack'>
      {projects.length > 0 && (
        <div className='mb-4'>
          <GroupLabel flush className={filterLabel}>
            project
          </GroupLabel>
          <ChipRow className='gap-1.5'>
            {projects.map((project) => {
              const selected = project.id === projectId;
              return (
                <Chip
                  key={project.id}
                  selected={selected}
                  pressed={selected}
                  onClick={() => onProjectChange(selected ? 0 : project.id)}
                  className='min-h-11'
                >
                  {project.label}
                  {project.count === undefined ? '' : ` ${project.count}`}
                </Chip>
              );
            })}
          </ChipRow>
        </div>
      )}
      <FilterGroups
        filters={filters}
        onChange={onChange}
        showMine={showMine}
        people={people}
        showArchived={showArchived}
        onToggleArchived={onToggleArchived}
      />

      <div className='mt-stack flex justify-end'>
        <Button
          variant='underline'
          size='xs'
          onClick={onClear}
          disabled={!dirty}
          className='min-h-9 items-center text-labelColor hover:text-textColor'
        >
          clear
        </Button>
      </div>
    </div>
  );
}

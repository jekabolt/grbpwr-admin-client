import { useQueryClient } from '@tanstack/react-query';
import { wsLocal, wsSession } from 'lib/workspace/storage';
import { useDockBottom } from 'hooks/useDockBottom';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ARCHIVED_WORD } from 'components/managers/files/components/topic-chips';
import { isProjectTopic, useFileTopics } from 'components/managers/files/hooks/useFiles';
import { SECTION } from 'constants/routes';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AddDoor,
  Arrow,
  Button,
  CalloutBox,
  Chip,
  ChipRow,
  Close,
  Section,
  SectionHeader,
  SideRail,
  SideRailItem,
  SideRailLayout,
  SkeletonLine,
  Text,
  Glyph,
  Toolbar,
} from 'ui';
import { cn } from 'lib/utility';
import { TASKS_PAGE_LIMIT } from './api/tasksService';
import { emptyFormValues, Task, TaskBoardEntry, TaskFormValues, TaskStatus } from './api/types';
import { Board } from './components/board';
import { BoardSearch, BOARD_SEARCH_MIN } from './components/board-search';
import { BoardNameField } from './components/board-name-field';
import { SortableBoardRow, SortableBoards } from './components/board-order';
import { BoardSkeleton } from './components/board-skeleton';
import { CalendarView } from './components/calendar-view';
import { ClosedSummary } from './components/closed-summary';
import {
  applyFilters,
  assigneePiles,
  filtersActive,
  FILTER_PARAM_KEYS,
  FiltersBar,
  filtersFromParams,
  filtersToParams,
  PhoneFilterGroups,
  setFilter,
  taskFilterCount,
  TaskFilters,
  TaskProjectFilter,
} from './components/filters-bar';
import { TAP } from './components/filters-bar';
import { DeleteBoardModal } from './components/delete-board-modal';
import { TaskCreateModal } from './components/task-create-modal';
import { BoardKeys } from './keys/board-keys';
import { OptionRow, PickerSheet } from './components/task-form-shell';
import { TaskSearchField, TaskSearchResults, TaskSearchScope } from './components/task-search';
import { useSearchQuery } from './hooks/useSearchQuery';
import { useMediaQuery } from './hooks/useMediaQuery';
import {
  tasksKeys,
  useAddTaskBoard,
  useDeleteTaskBoard,
  useRenameTaskBoard,
  useReorderTaskBoards,
  useTaskBoards,
  useTaskSearch,
  useTasks,
} from './hooks/useTasks';
import { useLiveBoard } from './hooks/useLiveBoard';
import { BoardTasksContext, nestedIds } from './components/subtask-nest';
import { searchTasks } from './utils/search';
import { taskPath } from './utils/task-path';

const ACTIVE_BOARD_KEY = 'grbpwr.kanban.activeBoard';
// Last filter set as a query string (`mine=1&overdue=1`), for the way back from a task page.
const FILTERS_KEY = 'grbpwr.kanban.filter-query';
const CLOSED_VIEW_KEY = 'grbpwr.kanban.closedView';
/** Rail entry that is not a board: the summary of cards closed in a period, every board. */
const CLOSED_VIEW = 'closed';
/** Rail entry after «closed»: due and start dates of every board (mockup Qx2yf5GHpQtjC2yKR463up B). */
const CALENDAR_VIEW = 'calendar';
type RailView = '' | typeof CLOSED_VIEW | typeof CALENDAR_VIEW;
// Boards block (owner 18.12, mockup CwfwsBQ98E5B7c8xRUh31T «boards block» A): no frame, one size
// and case, the current board filled ink.
const RAIL_ROW = 'ui-menu-row min-h-8 px-2 [@media(pointer:coarse)]:min-h-11';
const RAIL_ROW_ON = 'bg-textColor !text-bgColor [&_*]:!text-bgColor [&_span]:font-normal';
const SHEET_ROW_ON = 'bg-textColor text-bgColor [&_*]:!text-bgColor';
/** The phone select's last line opens the new-board field instead of choosing a board. */
const ADD_BOARD = 'add-board';
const RAIL_QUERY = '(min-width: 1024px)';
/**
 * «MY WORK» (п.3, выбор владельца C): мои задачи со всех досок одним канбаном. В адресе
 * `board=mine`, как любая доска — `board=<ключ доски>`: ссылку открывают в новой вкладке и видят то же.
 */
const MY_WORK = 'mine';
const MY_WORK_LABEL = 'my work';

/** A board's word in the address: its key, lowercase; a board without one falls back to its number. */
function boardKey(board: TaskBoardEntry): string {
  return (board.ticker || String(board.id)).toLowerCase();
}
const PHONE_SCREEN_QUERY = '(max-width: 639px)';

function readStoredBoard(): string {
  try {
    return wsLocal.getItem(ACTIVE_BOARD_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * The stored board is an id since custom boards; before, it was the enum string
 * (`TASK_BOARD_MARKETING`). An enum is translated through `legacyBoard`, an unknown or deleted id
 * falls back to the first board.
 */
function resolveBoard(stored: string, boards: TaskBoardEntry[]): number {
  if (!boards.length) return 0;
  const asId = Number(stored);
  const hit =
    (Number.isInteger(asId) && asId > 0 && boards.find((b) => b.id === asId)) ||
    (stored.startsWith('TASK_BOARD_') && boards.find((b) => b.legacyBoard === stored));
  return hit ? hit.id : boards[0].id;
}

export function Tasks() {
  const { account, canRead, canWrite, resolved } = usePermissions();
  const navigate = useNavigate();
  const canView = !resolved || canRead(SECTION.tasks);
  /**
   * СУЖЕНИЕ ПРОЕКТОМ ЖИВЁТ В АДРЕСЕ, а не в сессионных фильтрах: сюда приходят ссылкой со
   * страницы проекта («open board»), и такая ссылка обязана пережить перезагрузку и уехать
   * в чужой чат. Сессионный фильтр этого не умеет по построению.
   */
  const [params, setParams] = useSearchParams();
  /**
   * ВСЕ ЗАПИСИ АДРЕСА — ОТ ЖИВОГО АДРЕСА, а не от `params` этого рендера: функция `setParams`
   * получает адрес рендера, и две записи в одном такте (доска + фильтры при возврате со страницы
   * задачи) затирали бы друг друга. `replace` пишет историю синхронно, поэтому следующая запись
   * уже видит предыдущую.
   */
  const editParams = useCallback(
    (edit: (next: URLSearchParams) => void) =>
      setParams(
        () => {
          const next = new URLSearchParams(window.location.search);
          edit(next);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  /**
   * КЛАМП `> 0` — НЕ ПЕДАНТИЗМ. Сервер сужает `ListTasks` только по ПОЛОЖИТЕЛЬНОМУ id
   * (`if f.ProjectTopicId > 0`), поэтому `?project=-5` уехал бы на него и не сузил ничего, а
   * чип над доской утверждал бы сужение — экран говорил бы одно, а показывал другое. Дробное
   * режется тем же движением: id темы целый, и «2.5» на проводе значит ровно то, что клиент
   * не посмотрел на свой адрес.
   */
  const rawProject = Math.trunc(Number(params.get('project') ?? 0));
  const projectId = Number.isFinite(rawProject) && rawProject > 0 ? rawProject : 0;
  const setProject = (id: number) =>
    editParams((next) => {
      if (id > 0) next.set('project', String(id));
      else next.delete('project');
    });
  const dropProject = () => setProject(0);
  // Проекты — ИЗ СЛОВАРЯ С АРХИВОМ: телефон строит отсюда первый ряд фильтров, а выбранный
  // архивный проект обязан сохранить имя (хвост задач по законченной работе нормален).
  const projectTopicsQuery = useFileTopics(true, canView);
  const projectTopics = projectTopicsQuery.data?.topics ?? [];
  const projectTopic = projectTopics.find((t) => Number(t.id) === projectId);
  const projectLabel = projectId
    ? projectTopic?.name
      ? projectTopic.archived
        ? `${projectTopic.name} · ${ARCHIVED_WORD}`
        : projectTopic.name
      : 'project'
    : undefined;

  const writable = canWrite(SECTION.tasks);
  const saveBarRef = useRef<HTMLDivElement>(null);
  useDockBottom(saveBarRef, [writable]);

  // tskTabs v2 — the board is chosen from a left rail, persisted as before. Boards come from
  // ListTaskBoards; the stored value is migrated from the old enum to the id on first read.
  const qc = useQueryClient();
  const boardsQuery = useTaskBoards(canView);
  const boards = useMemo(() => boardsQuery.data ?? [], [boardsQuery.data]);
  const [storedBoard, setStoredBoard] = useState(readStoredBoard);
  const me = account?.username ?? '';
  // The address names the board; the stored one is only the fallback for a bare `/tasks`.
  const boardParam = (params.get('board') ?? '').trim().toLowerCase();
  const urlBoard = boards.find((b) => boardKey(b) === boardParam)?.id;
  const unknownBoard = !!boardParam && boardParam !== MY_WORK && !urlBoard;
  const activeBoard = useMemo(
    () => (unknownBoard ? 0 : urlBoard ?? resolveBoard(storedBoard, boards)),
    [unknownBoard, urlBoard, storedBoard, boards],
  );
  // «closed» sits in the rail after the boards; the last board stays chosen underneath it, and
  // choosing any board (rail, chip, select, a new board, a search hit) leaves the summary.
  // `closedView` = any rail view that is not a board (closed or calendar): both hide the board chrome.
  const [railView, setRailViewState] = useState<RailView>(() => {
    // A link that names a board opens that board, whatever view this browser was left on.
    if (params.has('board')) return '';
    try {
      const v = wsLocal.getItem(CLOSED_VIEW_KEY);
      return v === '1' ? CLOSED_VIEW : v === CALENDAR_VIEW ? CALENDAR_VIEW : '';
    } catch {
      return '';
    }
  });
  const closedView = railView !== '';
  const myWork = !closedView && boardParam === MY_WORK && !!me;
  /** A board is on screen: not a rail view, not my work. */
  const onBoard = !closedView && !myWork;
  const setRailView = (view: RailView) => {
    setRailViewState(view);
    if (view) editParams((next) => next.delete('board'));
  };
  const setClosedView = (on: boolean) => setRailView(on ? CLOSED_VIEW : '');
  useEffect(() => {
    try {
      wsLocal.setItem(CLOSED_VIEW_KEY, railView === CLOSED_VIEW ? '1' : railView || '0');
    } catch {
      /* storage blocked: the view just is not remembered */
    }
  }, [railView]);
  const setActiveBoard = (id: number, entry = boards.find((b) => b.id === id)) => {
    setRailViewState('');
    setStoredBoard(String(id));
    if (entry) editParams((next) => next.set('board', boardKey(entry)));
  };
  const openMyWork = () => {
    setRailViewState('');
    editParams((next) => next.set('board', MY_WORK));
  };
  useEffect(() => {
    if (!activeBoard) return;
    try {
      wsLocal.setItem(ACTIVE_BOARD_KEY, String(activeBoard));
    } catch {
      /* storage blocked: the board just is not remembered */
    }
  }, [activeBoard]);
  const activeEntry = boards.find((b) => b.id === activeBoard);
  const activeName = activeEntry?.name ?? '';
  // Only a bare URL may inherit the stored board. A stale link must never open another board.
  useEffect(() => {
    if (closedView || boardParam === MY_WORK || !activeEntry) return;
    const key = boardKey(activeEntry);
    if (boardParam !== key) editParams((next) => next.set('board', key));
  }, [closedView, boardParam, activeEntry, editParams]);

  // CUSTOM-BOARDS: add / rename in place, delete asks where the tasks go.
  const railShown = useMediaQuery(RAIL_QUERY);
  const phoneScreen = useMediaQuery(PHONE_SCREEN_QUERY);
  const [addingBoard, setAddingBoard] = useState(false);
  const [renamingBoard, setRenamingBoard] = useState(false);
  // Rename opened from the header name edits in the header, not in the rail.
  const [renameInHead, setRenameInHead] = useState(false);
  const [deletingBoard, setDeletingBoard] = useState<TaskBoardEntry | null>(null);
  const addBoard = useAddTaskBoard();
  const renameBoard = useRenameTaskBoard();
  const deleteBoard = useDeleteTaskBoard();
  const reorderBoards = useReorderTaskBoards();
  const boardIds = useMemo(() => boards.map((b) => b.id), [boards]);
  const canDeleteBoard = boards.length > 1;
  const stopEditingBoard = () => {
    setAddingBoard(false);
    setRenamingBoard(false);
  };
  // Keys of the boards other than the one being renamed: a key equal to one of them is «taken».
  const takenTickers = useMemo(
    () =>
      new Set(
        boards
          .filter((b) => !(renamingBoard && b.id === activeBoard))
          .map((b) => b.ticker.toUpperCase())
          .filter(Boolean),
      ),
    [boards, renamingBoard, activeBoard],
  );
  async function submitNewBoard(name: string, ticker: string) {
    try {
      const created = await addBoard.mutateAsync({ name, ticker });
      setAddingBoard(false);
      if (created.id) setActiveBoard(created.id, created);
    } catch {
      /* snackbar shown by the mutation; keep the field open */
    }
  }
  async function submitRename(name: string, ticker: string) {
    if (!activeBoard) return;
    try {
      const updated = await renameBoard.mutateAsync({ id: activeBoard, name, ticker });
      if (updated.id && boardParam && boardParam !== MY_WORK) setActiveBoard(updated.id, updated);
      setRenamingBoard(false);
    } catch {
      /* snackbar shown by the mutation; keep the field open */
    }
  }
  async function confirmDeleteBoard(moveToId: number) {
    if (!deletingBoard) return;
    try {
      await deleteBoard.mutateAsync({ id: deletingBoard.id, moveToId });
      setDeletingBoard(null);
      setRenamingBoard(false);
      const next = moveToId || boards.find((b) => b.id !== deletingBoard.id)?.id;
      if (next) setActiveBoard(next);
    } catch {
      /* snackbar shown by the mutation; keep the dialog open */
    }
  }
  const startAdding = () => {
    // The new-board field lives in the board header off the rail; the summary hides it.
    setClosedView(false);
    setRenamingBoard(false);
    setAddingBoard(true);
  };
  const startRenaming = (inHead = false) => {
    setAddingBoard(false);
    setRenameInHead(inHead);
    setRenamingBoard(true);
  };

  // Delete shows only while the name is open for editing (owner 18.12): red, outside the field's
  // frame, so it does not read as the field's own cancel ×.
  const deleteBoardButton = (phone: boolean) =>
    writable &&
    canDeleteBoard &&
    activeEntry && (
      <Close
        aria-label='delete board'
        title='delete board'
        onClick={() => setDeletingBoard(activeEntry)}
        className={cn('text-error', phone && 'size-11')}
      />
    );

  // tskArchive v3 — archived is a filter, not a mode. On = include_archived so the
  // board shows active + archived (the cards dim themselves); off = active only.
  const showArchived = params.get('archived') === '1';
  const setShowArchived = (on: boolean | ((current: boolean) => boolean)) => {
    const value = typeof on === 'function' ? on(showArchived) : on;
    editParams((next) => {
      if (value) next.set('archived', '1');
      else next.delete('archived');
    });
  };

  // My work reads every board narrowed to me on the server; a board reads itself.
  const filter = useMemo(
    () =>
      myWork
        ? { assignee: me, includeArchived: showArchived, projectTopicId: projectId }
        : { boardId: activeBoard, includeArchived: showArchived, projectTopicId: projectId },
    [myWork, me, activeBoard, showArchived, projectId],
  );
  // No board id yet = the board list is still loading; a read without it would span every board.
  const boardReady = myWork || activeBoard > 0;
  const tasksQuery = useTasks(filter, boardReady);
  useLiveBoard(boardReady);
  const { data } = tasksQuery;
  const isError = tasksQuery.isError || boardsQuery.isError;
  const error = tasksQuery.error ?? boardsQuery.error;
  const refetch = () => (boardsQuery.isError ? boardsQuery.refetch() : tasksQuery.refetch());
  const noBoards = onBoard && boardsQuery.isSuccess && !boards.length;
  const isLoading = boardsQuery.isPending || (boardReady && tasksQuery.isPending);
  // refetch() reuses an in-flight initial request. Reset only the stalled
  // query so Retry starts a fresh read and the previous signal is aborted.
  const retryLoading = () => {
    const queryKey = boardsQuery.isPending ? tasksKeys.boards() : tasksKeys.list(filter);
    void qc.resetQueries({ queryKey, exact: true });
  };
  const tasks = data?.tasks ?? [];

  // Per-board open-task counts for the rail — one all-boards, active-only read. Сужение
  // проектом входит и сюда: иначе число в рельсе противоречило бы колонкам под ним.
  const countsFilter = useMemo(
    () => ({ projectTopicId: projectId, includeArchived: false }),
    [projectId],
  );
  const { data: countsData } = useTasks(countsFilter);
  const projectCountsFilter = useMemo(
    () => ({ projectTopicId: 0, includeArchived: showArchived }),
    [showArchived],
  );
  const { data: projectCountsData } = useTasks(projectCountsFilter, canView);

  // ListTasks is a single page capped at TASKS_PAGE_LIMIT. Past that the board silently drops
  // cards and the rail counts undercount, which is indistinguishable from a deleted task — so
  // compare the server's `total` against what we actually got and say when it's short.
  const boardTruncated = (data?.total ?? 0) > tasks.length;
  const countsTruncated = (countsData?.total ?? 0) > (countsData?.tasks.length ?? 0);
  const counts = useMemo(() => {
    const m = new Map<number, number>();
    for (const t of countsData?.tasks ?? []) {
      if (t.archivedAt) continue;
      m.set(t.boardId, (m.get(t.boardId) ?? 0) + 1);
    }
    return m;
  }, [countsData]);
  const boardCount = (id: number) => (countsData ? counts.get(id) ?? 0 : undefined);
  const myCount = useMemo(
    () =>
      countsData?.tasks.filter((t) => !t.archivedAt && !!me && t.task.assignees.includes(me))
        .length,
    [countsData, me],
  );
  const projectCounts = useMemo(() => {
    const result = new Map<number, number>();
    for (const task of projectCountsData?.tasks ?? []) {
      if (task.task.projectTopicId <= 0) continue;
      result.set(task.task.projectTopicId, (result.get(task.task.projectTopicId) ?? 0) + 1);
    }
    return result;
  }, [projectCountsData]);
  const projectFilters = useMemo<TaskProjectFilter[]>(
    () =>
      projectTopics
        .filter(isProjectTopic)
        .filter((topic) => !topic.archived || Number(topic.id) === projectId)
        .map((topic) => ({
          id: Number(topic.id),
          label: topic.archived ? `${topic.name} · ${ARCHIVED_WORD}` : topic.name || '',
          count: projectCountsData ? projectCounts.get(Number(topic.id)) ?? 0 : undefined,
        }))
        .filter(
          (project) =>
            project.id > 0 &&
            !!project.label &&
            (project.id === projectId || project.count === undefined || project.count > 0),
        ),
    [projectCounts, projectCountsData, projectId, projectTopics],
  );
  // Phone: the board list is a sheet (it also carries the drag grips).
  // A popover anchored on the chip row leaves only one result in phone landscape.
  const shortScreen = useMediaQuery('(max-height: 480px)');
  const [boardSheetOpen, setBoardSheetOpen] = useState(false);
  useEffect(() => setBoardSheetOpen(false), [phoneScreen, railShown]);
  const phoneBoardLabel = closedView
    ? railView === CALENDAR_VIEW
      ? `${CALENDAR_VIEW} · all boards`
      : CLOSED_VIEW
    : myWork
      ? `${MY_WORK_LABEL} · ${myCount ?? '…'}`
      : activeEntry
        ? `${activeEntry.name} · ${boardCount(activeEntry.id) ?? '…'}`
        : 'board';
  const pickBoard = (
    value: number | typeof CLOSED_VIEW | typeof CALENDAR_VIEW | typeof ADD_BOARD | typeof MY_WORK,
  ) => {
    setBoardSheetOpen(false);
    if (value === ADD_BOARD) startAdding();
    else if (value === MY_WORK) openMyWork();
    else if (value === CLOSED_VIEW || value === CALENDAR_VIEW) setRailView(value);
    else setActiveBoard(value);
  };

  /**
   * ФИЛЬТРЫ — В АДРЕСЕ (п.8 волны): суженную доску отправляют ссылкой. Сессия хранит последний
   * набор только ради возврата со страницы задачи, куда уходят без параметров: пустой адрес
   * берёт его из сессии, непустой (пришли ссылкой) — главнее сессии.
   */
  const filters = useMemo(() => filtersFromParams(params), [params]);
  // Возврат без параметров: последний набор из сессии, один раз при входе.
  useEffect(() => {
    if ([...FILTER_PARAM_KEYS, 'archived'].some((k) => params.has(k))) return;
    try {
      const saved = new URLSearchParams(wsSession.getItem(FILTERS_KEY) ?? '');
      const keys = [...FILTER_PARAM_KEYS, 'archived'].filter((k) => saved.has(k));
      if (!keys.length) return;
      editParams((next) => {
        for (const k of keys) next.set(k, saved.get(k) ?? '');
      });
    } catch {
      /* storage blocked or an old entry: start clean */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при входе
  }, []);
  const setFilters = (next: TaskFilters | ((current: TaskFilters) => TaskFilters)) => {
    const value = typeof next === 'function' ? next(filters) : next;
    editParams((next) => {
      const set = filtersToParams(next, value);
      for (const k of FILTER_PARAM_KEYS) next.delete(k);
      set.forEach((v, k) => {
        if ((FILTER_PARAM_KEYS as readonly string[]).includes(k)) next.append(k, v);
      });
    });
  };
  useEffect(() => {
    try {
      const own = new URLSearchParams();
      for (const k of [...FILTER_PARAM_KEYS, 'archived'])
        for (const v of params.getAll(k)) own.append(k, v);
      wsSession.setItem(FILTERS_KEY, own.toString());
    } catch {
      /* storage blocked: the set is just not remembered */
    }
  }, [params]);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const active = filtersActive(filters);
  const phoneFilterCount = taskFilterCount(filters, showArchived, projectId > 0);
  // The include_archived flag already scopes the read; the chip cards dim themselves.
  const visible = useMemo(
    () => applyFilters(tasks, filters, account?.username),
    [tasks, filters, account?.username],
  );
  // Nest (owner pick 18.12): a subtask whose parent is shown lives inside the parent card.
  const boardCards = useMemo(() => {
    const nested = nestedIds(visible);
    return nested.size ? visible.filter((t) => !nested.has(t.id)) : visible;
  }, [visible]);
  const boardById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  // SEARCH — `?q=` in the address; a non-empty query swaps the board for the results list.
  const search = useSearchQuery();
  const searching = search.query.length > 0 && !closedView;
  const [allBoards, setAllBoards] = useState(true);
  const found = useTaskSearch(search.query);
  // The assignee list and counts follow the current search scope, before a person is selected.
  const searchTasksInScope = useMemo(() => {
    const results = found.data?.tasks ?? [];
    return allBoards ? results : results.filter((task) => task.boardId === activeBoard);
  }, [found.data, allBoards, activeBoard]);
  const people = useMemo(
    () => assigneePiles(searching ? searchTasksInScope : tasks, filters.assignee),
    [searching, searchTasksInScope, tasks, filters.assignee],
  );
  const hits = useMemo(
    () =>
      searchTasks(
        applyFilters(searchTasksInScope, filters, account?.username),
        search.query,
        found.data?.matches,
      ),
    [searchTasksInScope, filters, account?.username, search.query, found.data?.matches],
  );
  // A hit opens the way a card does: search cleared, its board selected, then the task.
  function openHit(task: Task) {
    search.clear();
    setActiveBoard(task.boardId);
    navigate(taskPath(task));
  }
  const phoneSearchField = (
    <TaskSearchField
      name='task-search-phone'
      value={search.draft}
      onChange={search.setDraft}
      onClear={search.clear}
    />
  );
  const searchScope = searching && (
    <TaskSearchScope
      allBoards={allBoards}
      onScope={setAllBoards}
      boardName={activeName}
      count={found.data ? hits.length : undefined}
    />
  );

  // The create modal; `null` = closed. Column seeds the new card's status.
  const [creating, setCreating] = useState<TaskStatus | null>(null);
  const openNew = useCallback(() => {
    if (boards.length) setCreating('TASK_STATUS_TODO');
  }, [boards.length]);

  // Заводя карточку на суженной проектом доске, человек заводит её ПО ЭТОМУ ПРОЕКТУ:
  // преселект ссылки — то же самое, что преселект колонки, из которой нажали «+».
  const initial: TaskFormValues = useMemo(
    () => ({
      ...emptyFormValues(activeBoard, creating ?? 'TASK_STATUS_TODO'),
      projectTopicId: projectId,
    }),
    [activeBoard, creating, projectId],
  );

  function clearFilters() {
    // «Clear» значит одно и то же для всех сужений экрана: оставить проект зажжённым после
    // него означало бы, что слово на кнопке врёт про часть ряда. Одна запись адреса, а не три:
    editParams((next) => {
      for (const k of [...FILTER_PARAM_KEYS, 'archived', 'project']) next.delete(k);
    });
  }

  if (!canView) {
    return (
      <div className='mx-auto flex max-w-md flex-col items-center gap-2 border border-borderColor bg-bgColor p-10 text-center'>
        <Text size='large'>tasks</Text>
        <Text size='micro' variant='label'>
          You don’t have access to this section. Ask a super admin to grant it.
        </Text>
      </div>
    );
  }

  if (unknownBoard && !closedView) {
    return (
      <Section title='tasks'>
        {boardsQuery.isPending ? (
          <BoardSkeleton compact onRetry={retryLoading} />
        ) : boardsQuery.isError ? (
          <Button variant='secondary' size='sm' onClick={() => void boardsQuery.refetch()}>
            couldn’t load boards. retry
          </Button>
        ) : (
          <div className='flex flex-wrap items-center gap-2'>
            <Text>This board is unavailable. It may have been renamed or removed.</Text>
            <Button
              variant='secondary'
              size='sm'
              className='[@media(pointer:coarse)]:min-h-11'
              onClick={() => editParams((next) => next.delete('board'))}
            >
              back to tasks
            </Button>
          </div>
        )}
      </Section>
    );
  }

  const boardSearchProps = {
    boards,
    activeId: onBoard ? activeBoard : undefined,
    boardCount,
    onPick: pickBoard,
  };
  const boardFinder = !phoneScreen && boards.length >= BOARD_SEARCH_MIN && (
    <PickerSheet
      phone={shortScreen}
      open={boardSheetOpen}
      onOpenChange={setBoardSheetOpen}
      title='boards'
      trigger={
        <Button
          type='button'
          variant={railShown ? 'default' : 'secondary'}
          aria-label='search boards'
          title='search boards'
          className='ui-menu-row flex size-8 shrink-0 items-center justify-center p-0 [@media(pointer:coarse)]:size-[var(--menu-row,2.75rem)]'
        >
          <Glyph name='search' className='size-4' />
        </Button>
      }
    >
      <BoardSearch {...boardSearchProps} />
    </PickerSheet>
  );

  const editingHeader =
    !phoneScreen &&
    ((renamingBoard && onBoard && activeEntry && (renameInHead || !railShown)) ||
      (addingBoard && !railShown));
  const taskCount = myWork ? myCount : onBoard && activeEntry ? boardCount(activeBoard) : undefined;
  const countLabel = taskCount !== undefined && (
    <span className='whitespace-nowrap tabular-nums'>
      {taskCount} {taskCount === 1 ? 'task' : 'tasks'}
    </span>
  );
  const headerTitle = editingHeader ? (
    <BoardNameField
      key={addingBoard ? 'new' : `rename-${activeBoard}`}
      name='task-board-name-header'
      initial={addingBoard ? '' : activeName}
      initialTicker={addingBoard ? '' : activeEntry?.ticker ?? ''}
      takenTickers={takenTickers}
      busy={addBoard.isPending || renameBoard.isPending}
      onSubmit={addingBoard ? submitNewBoard : submitRename}
      onCancel={stopEditingBoard}
      withKey={addingBoard}
      aside={
        renamingBoard && (
          <>
            <Text size='micro' variant='label' component='span'>
              {countLabel}
            </Text>
            {deleteBoardButton(false)}
          </>
        )
      }
      className='w-96 min-w-0 max-w-full'
    />
  ) : onBoard && activeEntry && writable ? (
    <Text component='h3' aria-label={activeName} className='min-w-0 font-bold'>
      <Button
        type='button'
        variant='default'
        aria-label='rename board'
        title={activeName}
        onClick={() => startRenaming(true)}
        className='ui-hit max-w-full cursor-text whitespace-normal text-left font-bold [overflow-wrap:anywhere] hover:underline'
      >
        {activeName}
      </Button>
    </Text>
  ) : myWork ? (
    MY_WORK_LABEL
  ) : (
    railView || activeName || 'tasks'
  );

  return (
    <div className='flex w-full flex-col gap-gutter pb-24 sm:pb-10'>
      <SectionHeader
        className='mb-0 flex-nowrap items-center max-sm:hidden [&_h3]:normal-case [&_h3]:tracking-normal [&>div:last-child]:shrink-0'
        title={headerTitle}
        question={!editingHeader && countLabel}
        action={
          writable && (
            <Button
              variant='main'
              size='sm'
              className='[@media(pointer:coarse)]:min-h-11'
              disabled={!boards.length}
              onClick={openNew}
            >
              + new task
            </Button>
          )
        }
      />

      <SideRailLayout
        rail={
          <SideRail className='hidden min-w-0 border-0 px-0 py-2 lg:block' width={170}>
            {!!me && (
              <SideRailItem
                label={MY_WORK_LABEL}
                count={myCount}
                selected={myWork}
                onClick={openMyWork}
                className={cn(RAIL_ROW, 'mb-stack', myWork && RAIL_ROW_ON)}
              />
            )}
            <div className={cn(RAIL_ROW, 'mb-stack flex items-center gap-1 pr-1')}>
              <Text variant='label' component='span' className='mr-auto'>
                boards
              </Text>
              {railShown && boardFinder}
              {writable && (
                <Button
                  type='button'
                  variant='default'
                  aria-label='new board'
                  onClick={startAdding}
                  className='ui-menu-row flex size-8 items-center justify-center text-labelColor [@media(pointer:coarse)]:size-[var(--menu-row,2.75rem)] hover:text-textColor'
                >
                  <Glyph name='plus' className='size-3.5' />
                </Button>
              )}
            </div>
            {writable && addingBoard && railShown && (
              <BoardNameField
                name='task-board-new'
                takenTickers={takenTickers}
                busy={addBoard.isPending}
                onSubmit={submitNewBoard}
                onCancel={stopEditingBoard}
                row
                className='min-h-8'
              />
            )}
            <SortableBoards ids={boardIds} onReorder={reorderBoards.mutate}>
              {boards.map((board) =>
                renamingBoard && railShown && !renameInHead && board.id === activeBoard ? (
                  <BoardNameField
                    key={board.id}
                    name='task-board-rename'
                    initial={board.name}
                    initialTicker={board.ticker}
                    takenTickers={takenTickers}
                    busy={renameBoard.isPending}
                    onSubmit={submitRename}
                    onCancel={stopEditingBoard}
                    row
                    className='min-h-8'
                  />
                ) : (
                  <SortableBoardRow
                    key={board.id}
                    id={board.id}
                    name={board.name}
                    handle={writable && boards.length > 1}
                    onDoubleClick={
                      writable
                        ? () => {
                            setClosedView(false);
                            setActiveBoard(board.id);
                            startRenaming(false);
                          }
                        : undefined
                    }
                  >
                    <SideRailItem
                      label={<span title={board.name}>{board.name}</span>}
                      count={boardCount(board.id)}
                      selected={onBoard && board.id === activeBoard}
                      onClick={() => setActiveBoard(board.id)}
                      className={cn(RAIL_ROW, onBoard && board.id === activeBoard && RAIL_ROW_ON)}
                    />
                  </SortableBoardRow>
                ),
              )}
            </SortableBoards>
            <SideRailItem
              label={CLOSED_VIEW}
              selected={railView === CLOSED_VIEW}
              onClick={() => setRailView(CLOSED_VIEW)}
              className={cn(RAIL_ROW, 'mt-stack', railView === CLOSED_VIEW && RAIL_ROW_ON)}
            />
            <SideRailItem
              label={CALENDAR_VIEW}
              selected={railView === CALENDAR_VIEW}
              onClick={() => setRailView(CALENDAR_VIEW)}
              className={cn(RAIL_ROW, railView === CALENDAR_VIEW && RAIL_ROW_ON)}
            />
          </SideRail>
        }
      >
        <div className='flex min-w-0 flex-col gap-2 sm:gap-3'>
          <Toolbar layout='page' className='sm:hidden'>
            <Text size='large' variant='uppercase'>
              tasks
            </Text>
            {!closedView && (
              <div className='flex items-center gap-1'>
                {!!me && !myWork && (
                  <Button
                    variant='underline'
                    size='xs'
                    aria-pressed={filters.mine}
                    onClick={() =>
                      setFilters((current) => setFilter(current, { mine: !current.mine }))
                    }
                    className='ui-menu-row min-h-9 px-1 aria-pressed:bg-textColor aria-pressed:text-bgColor aria-pressed:no-underline'
                  >
                    my tasks
                  </Button>
                )}
                <Button
                  variant='underline'
                  size='xs'
                  onClick={() => setFiltersOpen((open) => !open)}
                  aria-expanded={filtersOpen}
                  aria-controls='task-phone-filters'
                  className='ui-menu-row min-h-9'
                >
                  {phoneFilterCount > 0 ? `filters ${phoneFilterCount}` : 'filters'}
                </Button>
              </div>
            )}
          </Toolbar>
          <Section className='sm:hidden p-2'>
            {phoneScreen && (addingBoard || renamingBoard) ? (
              <div className='flex flex-col gap-2'>
                <BoardNameField
                  key={addingBoard ? 'new' : `rename-${activeBoard}`}
                  name='task-board-name-phone'
                  initial={addingBoard ? '' : activeName}
                  initialTicker={addingBoard ? '' : activeEntry?.ticker ?? ''}
                  takenTickers={takenTickers}
                  busy={addBoard.isPending || renameBoard.isPending}
                  onSubmit={addingBoard ? submitNewBoard : submitRename}
                  onCancel={stopEditingBoard}
                  row
                  className='min-h-11'
                  inputClassName='uppercase tracking-label'
                  aside={renamingBoard && deleteBoardButton(true)}
                />
              </div>
            ) : (
              <div className='flex items-center gap-2'>
                <PickerSheet
                  phone
                  open={phoneScreen && boardSheetOpen}
                  onOpenChange={setBoardSheetOpen}
                  title='boards'
                  action={
                    writable && (
                      <Button
                        type='button'
                        variant='default'
                        aria-label='new board'
                        onClick={() => pickBoard(ADD_BOARD)}
                        className='ui-menu-row flex size-8 items-center justify-center text-labelColor [@media(pointer:coarse)]:size-[var(--menu-row,2.75rem)]'
                      >
                        <Glyph name='plus' className='size-4' />
                      </Button>
                    )
                  }
                  trigger={
                    <Button
                      type='button'
                      aria-label='board'
                      className='ui-menu-row flex min-h-11 w-full min-w-0 items-center justify-between gap-2 border border-borderColor bg-bgColor px-2 text-left uppercase tracking-label'
                    >
                      <span className='min-w-0 truncate'>{phoneBoardLabel}</span>
                      <span aria-hidden className='shrink-0 rotate-180 text-textColor'>
                        <Arrow />
                      </span>
                    </Button>
                  }
                >
                  <BoardSearch {...boardSearchProps}>
                    {!!me && (
                      <OptionRow
                        selected={myWork}
                        onClick={() => pickBoard(MY_WORK)}
                        className={cn('mb-stack border-b-0', myWork && SHEET_ROW_ON)}
                      >
                        <span className='min-w-0 truncate'>{MY_WORK_LABEL}</span>
                        <Text
                          size='micro'
                          variant='label'
                          component='span'
                          className='ml-auto tabular-nums'
                        >
                          {myCount}
                        </Text>
                      </OptionRow>
                    )}
                    <SortableBoards ids={boardIds} onReorder={reorderBoards.mutate}>
                      {boards.map((board) => (
                        <SortableBoardRow
                          key={board.id}
                          id={board.id}
                          name={board.name}
                          handle={writable && boards.length > 1}
                          phone
                        >
                          <OptionRow
                            selected={onBoard && board.id === activeBoard}
                            onClick={() => pickBoard(board.id)}
                            className={cn(
                              writable && boards.length > 1 ? 'border-b-0 pl-1' : 'border-b-0',
                              onBoard && board.id === activeBoard && SHEET_ROW_ON,
                            )}
                          >
                            <span className='min-w-0 truncate'>{board.name}</span>
                            {boards.length >= BOARD_SEARCH_MIN && (
                              <span className='shrink-0 text-micro'>{board.ticker}</span>
                            )}
                            <Text
                              size='micro'
                              variant='label'
                              component='span'
                              className='ml-auto tabular-nums'
                            >
                              {boardCount(board.id)}
                            </Text>
                          </OptionRow>
                        </SortableBoardRow>
                      ))}
                    </SortableBoards>
                    <OptionRow
                      selected={railView === CLOSED_VIEW}
                      onClick={() => pickBoard(CLOSED_VIEW)}
                      className={cn(
                        'mt-stack border-b-0',
                        railView === CLOSED_VIEW && SHEET_ROW_ON,
                      )}
                    >
                      {CLOSED_VIEW}
                    </OptionRow>
                    <OptionRow
                      selected={railView === CALENDAR_VIEW}
                      onClick={() => pickBoard(CALENDAR_VIEW)}
                      className={cn('border-b-0', railView === CALENDAR_VIEW && SHEET_ROW_ON)}
                    >
                      {CALENDAR_VIEW}
                    </OptionRow>
                  </BoardSearch>
                </PickerSheet>
                {writable && onBoard && activeEntry && (
                  <Button
                    type='button'
                    variant='default'
                    aria-label='rename board'
                    onClick={() => startRenaming(true)}
                    className='ui-menu-row flex min-h-11 w-9 shrink-0 items-center justify-center text-labelColor'
                  >
                    <Glyph name='pen' className='size-4' />
                  </Button>
                )}
              </div>
            )}
            {!closedView && phoneSearchField}
            {searchScope}
            {!closedView && filtersOpen && (
              <div id='task-phone-filters'>
                <PhoneFilterGroups
                  filters={filters}
                  onChange={setFilters}
                  showMine={!!me}
                  people={people}
                  projects={projectFilters}
                  projectId={projectId}
                  onProjectChange={setProject}
                  showArchived={showArchived}
                  onToggleArchived={() => setShowArchived((value) => !value)}
                  onClear={clearFilters}
                />
              </div>
            )}
          </Section>

          {/* Между sm и lg рельса нет: доски остаются строкой чипов из v1. */}
          <div className='hidden min-w-0 items-center gap-1.5 sm:flex lg:hidden'>
            {!railShown && boardFinder}
            <ChipRow scroll className='gap-1.5'>
              {!!me && (
                <Chip selected={myWork} pressed={myWork} onClick={openMyWork} className={TAP}>
                  {MY_WORK_LABEL} {myCount}
                </Chip>
              )}
              {boards.map((board) => (
                <Chip
                  key={board.id}
                  selected={onBoard && board.id === activeBoard}
                  pressed={onBoard && board.id === activeBoard}
                  onClick={() => setActiveBoard(board.id)}
                  className={cn(TAP, 'max-w-full')}
                  title={board.name}
                >
                  <span className='truncate'>{board.name}</span> {boardCount(board.id)}
                </Chip>
              ))}
              {writable && !addingBoard && (
                <AddDoor onClick={startAdding} shape='inline' className={TAP}>
                  board
                </AddDoor>
              )}
              <Chip
                selected={railView === CLOSED_VIEW}
                pressed={railView === CLOSED_VIEW}
                onClick={() => setRailView(CLOSED_VIEW)}
                className={TAP}
              >
                {CLOSED_VIEW}
              </Chip>
              <Chip
                selected={railView === CALENDAR_VIEW}
                pressed={railView === CALENDAR_VIEW}
                onClick={() => setRailView(CALENDAR_VIEW)}
                className={TAP}
              >
                {CALENDAR_VIEW}
              </Chip>
            </ChipRow>
          </div>
          {!closedView && (
            <Toolbar className='hidden sm:flex'>
              <FiltersBar
                filters={filters}
                onChange={setFilters}
                showMine={!!me}
                mineChip={!myWork}
                people={people}
                showArchived={showArchived}
                onToggleArchived={() => setShowArchived((v) => !v)}
                onClear={clearFilters}
                projectLabel={projectLabel}
                onClearProject={dropProject}
                search={
                  <>
                    {/* Phone gets its own copy in the header block above. */}
                    <TaskSearchField
                      value={search.draft}
                      onChange={search.setDraft}
                      onClear={search.clear}
                      className='w-60 xl:w-90'
                    />
                  </>
                }
              />
              {searchScope}
            </Toolbar>
          )}

          {railView === CALENDAR_VIEW ? (
            <CalendarView
              boards={boards}
              currentUser={account?.username}
              writable={writable}
              onOpen={(task) => navigate(taskPath(task))}
            />
          ) : closedView ? (
            <ClosedSummary boards={boards} onOpen={(task) => navigate(taskPath(task))} />
          ) : searching ? (
            found.isError && !found.data ? (
              <div className='flex items-center gap-3'>
                <Text size='micro' variant='error' tracking='label' component='span'>
                  {found.error instanceof Error ? found.error.message : 'search failed'}
                </Text>
                <Button variant='underline' size='xs' onClick={() => found.refetch()}>
                  retry
                </Button>
              </div>
            ) : !found.data ? (
              <div
                aria-busy
                className='flex flex-col gap-3 border border-borderColor bg-bgColor p-block max-sm:border-x-0'
              >
                <SkeletonLine width='60%' />
                <SkeletonLine width='45%' />
                <SkeletonLine width='70%' />
              </div>
            ) : (
              <TaskSearchResults hits={hits} query={search.query} onOpen={openHit} />
            )
          ) : noBoards ? (
            <div role='status' className='flex flex-wrap items-center gap-2'>
              <Text size='micro' variant='label'>
                No boards yet.
              </Text>
              <Button
                type='button'
                variant='secondary'
                size='sm'
                className={TAP}
                disabled={boardsQuery.isFetching}
                onClick={() => void boardsQuery.refetch()}
              >
                retry
              </Button>
            </div>
          ) : isLoading && !isError ? (
            <BoardSkeleton
              key={boardsQuery.isPending ? 'boards' : activeBoard}
              onRetry={retryLoading}
            />
          ) : isError ? (
            <div className='flex items-center gap-3'>
              <Text size='micro' variant='error' tracking='label' component='span'>
                {error instanceof Error ? error.message : 'failed to load tasks'}
              </Text>
              <Button variant='underline' size='xs' onClick={() => refetch()}>
                retry
              </Button>
            </div>
          ) : (
            <>
              {(boardTruncated || countsTruncated) && (
                <CalloutBox tone='warning' className='flex flex-wrap items-baseline gap-1.5'>
                  <Text
                    size='micro'
                    component='span'
                    className='font-bold uppercase tracking-label'
                  >
                    not all tasks loaded
                  </Text>
                  <Text size='micro' component='span'>
                    {boardTruncated
                      ? `showing ${tasks.length} of ${data?.total} tasks on this board — cards are missing from the columns. `
                      : 'the per-board counts in the rail are short. '}
                    The server returns at most {TASKS_PAGE_LIMIT} tasks per read; archive finished
                    tasks to bring it back under the cap.
                  </Text>
                </CalloutBox>
              )}
              {active && visible.length === 0 && (
                <CalloutBox className='flex flex-wrap items-baseline gap-1.5'>
                  <Text
                    size='micro'
                    component='span'
                    className='font-bold uppercase tracking-label'
                  >
                    no tasks match
                  </Text>
                  <Button variant='underline' size='xs' onClick={clearFilters} className='ml-auto'>
                    clear filters
                  </Button>
                </CalloutBox>
              )}
              <BoardTasksContext.Provider value={boardById}>
                <Board
                  tasks={boardCards}
                  allTasks={tasks}
                  filter={filter}
                  filtered={active}
                  byDue={myWork}
                  canWrite={writable}
                  onOpen={(task) => navigate(taskPath(task))}
                  onAdd={(status) => setCreating(status)}
                />
              </BoardTasksContext.Provider>
            </>
          )}
        </div>
      </SideRailLayout>

      {writable && (
        <div
          ref={saveBarRef}
          className='fixed inset-x-0 bottom-0 z-[var(--z-dock)] border-t border-borderColor bg-pageBg px-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:hidden'
        >
          <Button
            variant='main'
            size='lg'
            className='min-h-11 w-full uppercase tracking-label'
            disabled={!boards.length}
            onClick={openNew}
          >
            + new task
          </Button>
        </div>
      )}

      <DeleteBoardModal
        board={deletingBoard}
        boards={boards}
        busy={deleteBoard.isPending}
        onOpenChange={(o) => !o && setDeletingBoard(null)}
        onConfirm={confirmDeleteBoard}
      />

      <BoardKeys tasks={tasks} canWrite={writable} onNew={openNew} />

      <TaskCreateModal
        open={creating !== null}
        onOpenChange={(o) => !o && setCreating(null)}
        initial={initial}
      />
    </div>
  );
}

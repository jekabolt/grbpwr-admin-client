import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { differenceInCalendarDays, format } from 'date-fns';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateLibrary } from 'components/managers/library/hooks/useLibraryMutations';
import {
  uploadDiskFolder,
  type DiskFolder,
} from 'components/managers/library/upload/folder-upload';
import { useSnackBarStore } from 'lib/stores/store';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { cn } from 'lib/utility';
import {
  AddDoor,
  BackLink,
  Button,
  CalloutBox,
  ConfirmationModal,
  DatePicker,
  EmptyCell,
  Arrow,
  GenericPopover,
  Pill,
  Section,
  SectionStack,
  Select,
  Text,
  Tooltip,
  TooltipProvider,
} from 'ui';
import { TaskMediaAnnotations, TaskPriority, TaskStatus, TaskStatusChange } from '../api/types';
import { personTag, usePeopleDirectory } from 'components/people/directory';
import { AvatarStack } from '../components/avatar-stack';
import { LinkChip } from '../components/link-chip';
import { TaskChecklist } from '../components/task-checklist';
import { TaskComments } from '../components/task-comments';
import { useReadTaskInbox } from '../inbox/inbox-data';
import { TaskHistory } from './task-history';
import { orderedMedia } from '../api/tasksService';
import { useTaskMediaViewer } from '../components/task-media-viewer';

import {
  useRememberTaskTicker,
  useTaskIdByTicker,
  useArchiveTask,
  useDeleteTask,
  useInlineTaskPatch,
  boardNameOf,
  useMoveTask,
  useTask,
  useTaskBoards,
  useUnarchiveTask,
  type InlinePatch,
  useSetTaskFolders,
  useTaskDescriptionVersions,
} from '../hooks/useTasks';
import { AttachmentTiles, type FolderUpload } from './attachment-tiles';
import { SheetEmbedsProvider } from './file-view/sheet-embeds';
import { FilePicker } from '../components/file-attachments';
import { mergePickedMedia } from '../components/media-attachments';
import {
  clearDescriptionBackup,
  DueField,
  InlineDescription,
  InlineTitle,
  readDescriptionBackup,
  SAVE_WORD,
  type SaveState,
} from './inline-fields';
import { AssigneesPicker } from '../components/assignees-picker';
import { SaveTemplateDialog } from '../components/save-template-dialog';
import { TaskDescriptionView } from '../components/task-description';
import { DescriptionHistory } from './description-history';
import { BlockerMark, ParentPicker, TaskRelations } from '../components/task-relations';
import { PHONE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { taskLinks } from '../utils/links';
import { isTaskTicker, taskPath, taskRefId } from '../utils/task-path';
import { useTaskAttachmentIntake } from '../hooks/useTaskAttachmentIntake';
import {
  dueMeta,
  PRIORITIES,
  PRIORITY_LABEL,
  STATUS_LABEL,
  STATUSES,
  toOptions,
} from '../utils/meta';

/**
 * tskDetail v3 («what to do first», owner OK 19.10). One order on phone and desktop:
 * back + «⋯» actions → title → status · priority · due → blocked → description → fields
 * (assignee / board / planned start; the rest under «more») → checklist → attachments →
 * subtasks & links → comments. From `lg` up the fields and comments keep the right rail.
 * Every field stays inline-editable through the same doors as before.
 */

const statusOptions = toOptions(STATUSES, STATUS_LABEL);
const priorityOptions = [
  { value: 'TASK_PRIORITY_UNKNOWN', label: 'no priority' },
  ...toOptions(PRIORITIES, PRIORITY_LABEL),
];

// Пока карточка грузится, вложений нет — но хук вызывается до всякого раннего возврата, и новый
// литерал на каждый рендер пересобирал бы его мемоизацию впустую.
const NO_ANNOTATIONS: TaskMediaAnnotations[] = [];

/** The «⋯» menu's rows: one footprint, a hairline between, the last one bare. */
const MENU_ITEM =
  'flex min-h-11 w-full items-center border-b border-hairline px-1 text-left text-control uppercase tracking-label hover:bg-bgSecondary sm:[@media(pointer:fine)]:min-h-8';
/** The chips under the title: every property, one size and one type (11px caps), Select or not. */
const CHIP =
  'min-h-11 w-auto gap-3 px-2.5 text-control uppercase leading-none tracking-label sm:[@media(pointer:fine)]:min-h-8';
/** A chip that is not a Select (assignee, more): the same box, drawn by hand. */
const CHIP_BOX =
  'flex min-h-11 items-center gap-2 border border-borderColor bg-bgColor px-2.5 text-control uppercase leading-none tracking-label sm:[@media(pointer:fine)]:min-h-8';
/** The assignees picker inside a chip: its trigger loses its own box; the list keeps a usable width. */
const ASSIGNEE_IN_CHIP =
  'min-w-0 sm:w-60 sm:[@media(pointer:fine)]:[&_[data-assignees-trigger]]:min-h-0 [&_[data-assignees-trigger]]:border-0 [&_[data-assignees-trigger]]:bg-transparent [&_[data-assignees-trigger]]:px-0 [&_[data-assignees-trigger]]:py-0 [&_[data-assignees-trigger]]:text-control [&_[data-assignees-trigger]]:uppercase sm:[&_[data-assignees-popup]]:min-w-60';

/** A select that is the value of a phone property row: no box, the row is the box. */
const ROW_SELECT =
  'min-h-11 w-auto gap-2 border-0 bg-transparent px-0 text-control uppercase leading-none tracking-label';

function statusChangeLabel(h: TaskStatusChange): string {
  const unknown = 'TASK_STATUS_UNKNOWN';
  // A legacy DONE backfill also has no from-status, but it is a closing, not the creation.
  if (h.approximate) return `≈ ${STATUS_LABEL[h.toStatus]}`;
  if (h.fromStatus === unknown) {
    return h.toStatus === unknown ? 'created' : `created · ${STATUS_LABEL[h.toStatus]}`;
  }
  return `${STATUS_LABEL[h.fromStatus]} → ${STATUS_LABEL[h.toStatus]}`;
}

/** Phone property row: label left, its control right; `danger` = overdue (word + red). */
function PropRow({
  label,
  danger,
  children,
}: {
  label: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex min-h-11 items-center justify-between gap-3 border-b border-hairline text-control uppercase leading-none tracking-label',
        danger && 'text-error',
      )}
    >
      <Text
        size='control'
        component='span'
        className={cn('shrink-0 uppercase tracking-label', !danger && 'text-labelColor')}
      >
        {label}
      </Text>
      <div className='flex min-w-0 items-center justify-end gap-3'>{children}</div>
    </div>
  );
}

// Centered chrome shared by the loading / not-found states.
function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className='mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-3 text-center'>
      {children}
    </div>
  );
}

export function TaskDetail() {
  // The address carries the ticker (/tasks/LEK-67); an old /tasks/123 link opens by record id.
  const { id: ref } = useParams<{ id: string }>();
  const refId = taskRefId(ref);
  const tickerRef = refId == null && ref && isTaskTicker(ref) ? ref : null;
  const byTicker = useTaskIdByTicker(tickerRef);
  const numId = refId ?? byTicker.data;

  const { who } = usePeopleDirectory();
  const { account, canWrite: canWriteSection } = usePermissions();
  const canWrite = canWriteSection(SECTION.tasks);

  const taskQuery = useTask(numId ?? null);
  const { data: task } = taskQuery;
  useReadTaskInbox(task?.id);
  const isLoading = taskQuery.isLoading || (byTicker.isLoading && numId == null);
  const isError =
    taskQuery.isError || (numId == null && (byTicker.isError || (refId == null && !tickerRef)));

  const inlinePatch = useInlineTaskPatch(numId ?? 0);
  const deleteTask = useDeleteTask();
  const archiveTask = useArchiveTask();
  const unarchiveTask = useUnarchiveTask();
  const move = useMoveTask(useMemo(() => ({ boardId: task?.boardId }), [task?.boardId]));
  const { data: boards } = useTaskBoards();
  const boardOptions = useMemo(
    () => (boards ?? []).map((b) => ({ value: String(b.id), label: b.name })),
    [boards],
  );

  const [deleting, setDeleting] = useState(false);
  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionSave, setDescriptionSave] = useState<SaveState>('idle');
  const [descriptionMode, setDescriptionMode] = useState<'text' | 'history'>('text');
  // Другая задача открывается в тексте, а не в истории предыдущей.
  useEffect(() => setDescriptionMode('text'), [numId]);
  // Esc из истории — обратно к тексту (если Esc не забрал открытый поверх диалог или поле).
  useEffect(() => {
    if (descriptionMode !== 'history') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      setDescriptionMode('text');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [descriptionMode]);
  const [restoredDraft, setRestoredDraft] = useState<string | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pickingParent, setPickingParent] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const phone = useMediaQuery(PHONE_QUERY);
  const [libraryOpen, setLibraryOpen] = useState(false);
  // The window hands files and media back in two calls; both go out as one write.
  const pickedFileIds = useRef<number[] | null>(null);
  const taskRef = useRef(task);
  const navigate = useNavigate();
  // Any other spelling of the address (record id, lower case, a board key from before a rename,
  // a task moved to another board) settles on the current ticker, so a copied address carries it.
  const location = useLocation();
  const rememberTicker = useRememberTaskTicker();
  useEffect(() => {
    if (task?.ticker && ref !== task.ticker) {
      rememberTicker(task.ticker, task.id);
      navigate(`${taskPath(task)}${location.search}${location.hash}`, { replace: true });
    }
  }, [task, ref, location.search, location.hash, navigate, rememberTicker]);

  useEffect(() => {
    taskRef.current = task;
  }, [task]);

  // Другая задача — редактор описания прошлой закрывается (свой черновик он уже дописал).
  useEffect(() => {
    setEditingDescription(false);
    setRestoredDraft(undefined);
  }, [numId]);

  // Черновик описания, не доехавший до сервера до перезагрузки, возвращается в редактор — но
  // только если описание на сервере всё то же, от которого он начинался.
  const restoreCheckedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!task || !canWrite || restoreCheckedFor.current === task.id) return;
    restoreCheckedFor.current = task.id;
    const backup = readDescriptionBackup(task.id);
    if (!backup) return;
    // Сравнение по обрезанной форме: сервер хранит описание без пробелов по краям.
    const server = (task.task.description ?? '').trim();
    if (backup.base.trim() === server && backup.draft.trim() !== server) {
      setRestoredDraft(backup.draft);
      setEditingDescription(true);
    } else {
      clearDescriptionBackup(task.id);
    }
  }, [task, canWrite]);

  // ПУСТОЕ ОПИСАНИЕ — СРАЗУ ПОЛЕ (владелец 17.12: «не должно быть стейта… как на втором скрине по
  // дефолту»): без «No description.» и «+ add», плейсхолдер на месте, бар — только при фокусе.
  const emptyDescriptionField =
    !!task && canWrite && !task.task.description && descriptionMode === 'text';
  // Стёртое описание всё равно можно вернуть: `history` стоит, пока у задачи есть хоть одна версия.
  const emptyVersions = useTaskDescriptionVersions(task?.id ?? 0, !!task && !task.task.description);
  const hasDescriptionHistory = !!emptyVersions.data?.length;

  /** Запись описания из автосохранения — строго в ту задачу, где его набирали. */
  async function saveDescription(
    taskId: number,
    description: string,
    seen: string,
    restore?: boolean,
  ) {
    if (taskRef.current?.id !== taskId) return false;
    return patchInline({ description }, { description: seen }, restore);
  }

  function editDescriptionOnClick(e: React.MouseEvent<HTMLDivElement>) {
    // ТОЛЬКО ИЗ СВОЕГО DOM. Просмотрщик вложений, открытый из описания, рисуется порталом, а
    // React ведёт всплытие по дереву КОМПОНЕНТОВ, а не по DOM: двойной щелчок по холсту
    // рисования или по счётчику кадров доходил бы сюда, открывал правку и размонтировал
    // просмотрщик вместе с ненарисованным.
    if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return;
    if (
      e.target.closest(
        'a, button, [role="button"], img, video, input, textarea, select, [data-sheet-embed]',
      )
    ) {
      return;
    }
    // Протянутое выделение — это чтение (копируют кусок), а не просьба править.
    if (window.getSelection()?.toString()) return;
    setEditingDescription(true);
  }

  /**
   * ОДНА ФУНКЦИЯ НА ВСЕ ИНЛАЙН-ПОЛЯ. `seen` — значения ПРАВЛЕНЫХ полей, какими человек их
   * видел, НАЧИНАЯ править; дальше решает хук: сверить, слить со свежим чтением и записать
   * (или отказать словами). Второй аргумент обязателен у всех вызовов — каждое место обязано
   * сказать, от чего оно отталкивалось, а не молча взять последнее, что приехало с сервера.
   * Отказ уже показан снекбаром внутри хука — здесь он только глушится, чтобы не всплыть
   * необработанным промисом.
   */
  async function patchInline(
    patch: InlinePatch,
    seen: InlinePatch,
    restore?: boolean,
  ): Promise<boolean> {
    if (!task) return false;
    try {
      // `seen` НАКЛАДЫВАЕТСЯ НА ЖИВУЮ КАРТОЧКУ, а не берётся из неё: конфликт-проверка читает
      // только ключи `patch`, и для них истина — то, что человек видел, начиная править.
      // Живой `task.task` подходит для мгновенных контролов рейки (там увиденное = нарисованное),
      // но НЕ для заголовка и описания: пока их правят, чужое значение доезжает в кэш незаметно,
      // и сверка с живым сравнивала бы чужую правку саму с собой.
      await inlinePatch.mutateAsync({ patch, base: { ...task.task, ...seen }, restore });
      return true;
    } catch {
      // Снекбар показан мутацией. ВОЗВРАЩАЕМ ОТКАЗ, а не глотаем его: редактор обязан остаться
      // открытым с набранным текстом — иначе конфликт стоил бы человеку его собственной правки
      // вдобавок к чужой.
      return false;
    }
  }

  // Через ref: таблицы в описании не должны перерисовываться с каждой перерисовкой страницы.
  const attachFileRef = useRef<(id: number) => Promise<boolean>>(async () => false);
  attachFileRef.current = async (id) => {
    const current = taskRef.current;
    if (!current) return false;
    if (current.task.fileIds.includes(id)) return true;
    const seen = current.task.fileIds;
    const next = [...seen, id];
    if (!(await patchInline({ fileIds: next }, { fileIds: seen }))) return false;
    taskRef.current = { ...current, task: { ...current.task, fileIds: next } };
    return true;
  };
  const attachFile = useCallback((id: number) => attachFileRef.current(id), []);

  // Folders ride their own call (SetTaskFolders), never the content write: a save of the card
  // cannot wipe them. The ref is the list as last written, so two uploads ending together append.
  const qc = useQueryClient();
  const { showMessage } = useSnackBarStore();
  const setTaskFolders = useSetTaskFolders();
  const folderIdsRef = useRef<number[]>([]);
  const taskFolders = task?.folders;
  useEffect(() => {
    folderIdsRef.current = (taskFolders ?? []).map((f) => f.id ?? 0).filter((id) => id > 0);
  }, [taskFolders]);
  const writeFolders = (next: number[]) => {
    if (!task) return Promise.resolve();
    const before = folderIdsRef.current;
    folderIdsRef.current = next;
    // A refusal is shown by the mutation; the list goes back to what the server still holds.
    return setTaskFolders.mutateAsync({ id: task.id, folderIds: next }).then(
      () => undefined,
      () => {
        folderIdsRef.current = before;
      },
    );
  };
  const [folderUploads, setFolderUploads] = useState<FolderUpload[]>([]);
  const folderSeq = useRef(0);
  const uploadFolders = (list: DiskFolder[]) => {
    if (!canWrite) return;
    for (const folder of list) {
      folderSeq.current += 1;
      const key = `folder-up-${folderSeq.current}`;
      const setProgress = (p: number) =>
        setFolderUploads((all) =>
          all.map((u) => (u.key === key ? { ...u, progress: Math.round(p * 100) } : u)),
        );
      setFolderUploads((all) => [...all, { key, name: folder.name, progress: 0 }]);
      void uploadDiskFolder(folder, 0, setProgress)
        .then(async ({ id, failed }) => {
          if (failed) showMessage(`${folder.name}: ${failed} not uploaded`, 'error');
          await invalidateLibrary(qc);
          await writeFolders([...folderIdsRef.current.filter((f) => f !== id), id]);
        })
        .catch(() => showMessage(`${folder.name}: not uploaded`, 'error'))
        .finally(() => setFolderUploads((all) => all.filter((u) => u.key !== key)));
    }
  };

  const attachmentIntake = useTaskAttachmentIntake({
    enabled: canWrite,
    onMedia: async (id) => {
      const current = taskRef.current;
      if (!current || current.task.mediaIds.includes(id)) return;
      const seen = current.task.mediaIds;
      const next = [...seen, id];
      if (!(await patchInline({ mediaIds: next }, { mediaIds: seen }))) {
        throw new Error('not attached');
      }
      taskRef.current = { ...current, task: { ...current.task, mediaIds: next } };
    },
    onFile: async (id) => {
      if (!taskRef.current) return;
      if (!(await attachFileRef.current(id))) throw new Error('not attached');
    },
    onFolders: uploadFolders,
    keepFailed: true,
  });
  const uploadsLive = attachmentIntake.items.filter((item) => !item.failed).length;

  /**
   * ИНЛАЙН-ЗАПИСЬ С ЭТОЙ СТРАНИЦЫ РАЗРЕШЕНА РОВНО ЧЕРЕЗ `useInlineTaskPatch` — И БОЛЬШЕ НИКАК.
   *
   * Прежний довод («страница не перечитывает карточку по своей воле, поэтому писать отсюда
   * нельзя») перестал быть правдой в двух местах сразу: чтение получило `refetchOnWindowFocus`,
   * а каждая инлайн-запись делает СВОЁ свежее чтение перед записью и сверяет правленое поле с
   * тем значением, которое человек видел, начиная правку. Прямой вызов `updateTask` с
   * `{...task.task, поле}` из пропсов остаётся ЗАПРЕЩЁННЫМ: `UpdateTask` заменяет содержимое
   * целиком, и такая запись молча откатила бы чужую правку описания, сделанную после того, как
   * эту страницу открыли. Ошибка не падает и ничем себя не выдаёт — поэтому дверь одна.
   *
   * ЧТО ОСТАЁТСЯ ТОЛЬКО В МОДАЛКЕ: вложения, ссылки, метки и УКАЗАНИЯ, нарисованные на снимках.
   * Указания — по-прежнему по явному решению: их правят жестом по холсту, у которого нет
   * «одного изменённого поля», и явная кнопка сохранения — часть этого жеста.
   *
   * Инлайновые селекты доски и колонки сравнением не годятся и здесь: они идут через `MoveTask`,
   * которая содержимого не касается вовсе.
   */
  const annotations = task?.task.mediaAnnotations ?? NO_ANNOTATIONS;

  /**
   * ОДИН ИСТОЧНИК НУМЕРАЦИИ НА ОБА ЭКРАНА — список вложений САМОЙ КАРТОЧКИ (`mediaIds`), а не
   * `task.media`, который сервер отдаёт уже разрешённым.
   *
   * Номер в чипе `▣ 3` называет позицию вложения в карточке, и форма правки нумерует именно по
   * `mediaIds`. Если сервер не вернул медиа по какому-то id (удалено из бакета, не отдалось),
   * `task.media` короче — и то же самое описание читалось бы на двух экранах с разными номерами,
   * а живая ссылка рисовалась бы мёртвой. Той же функцией, что и форма: `orderedMedia` берёт
   * миниатюры из кэша, который наполняет каждое серверное чтение.
   */
  const media = useMemo(() => orderedMedia(task?.task.mediaIds ?? []), [task?.task.mediaIds]);

  // Единственная дверь к вложению на этом экране: ею открывают и плитку в галерее, и ссылку
  // посреди описания, и ссылку из комментария.
  const attachments = useTaskMediaViewer({ media, files: task?.files });

  function confirmDelete() {
    if (!task) return;
    deleteTask.mutate(task.id, { onSuccess: () => navigate(ROUTES.tasks) });
    setDeleting(false);
  }

  if (isLoading) {
    return (
      <Centered>
        <Text variant='inactive' className='animate-pulse uppercase'>
          loading task…
        </Text>
      </Centered>
    );
  }

  if (isError || !task) {
    return (
      <Centered>
        <Text variant='uppercase' size='large'>
          task not found
        </Text>
        <Text size='micro' variant='label'>
          It may have been deleted, or the link is wrong.
        </Text>
        <BackLink
          className='inline-flex min-h-11 items-center sm:[@media(pointer:fine)]:min-h-0'
          to={ROUTES.tasks}
        >
          board
        </BackLink>
      </Centered>
    );
  }

  const t = task.task;
  const createdAt = task.createdAt ? new Date(task.createdAt) : undefined;
  const createdDays = createdAt ? differenceInCalendarDays(new Date(), createdAt) : 0;
  const createdAgo =
    createdDays <= 0 ? 'today' : createdDays === 1 ? '1 day ago' : `${createdDays} days ago`;
  const due = dueMeta(t.dueDate, task.status === 'TASK_STATUS_DONE' || !!task.archivedAt);
  const links = taskLinks(t);
  // «Моя» — если я В СПИСКЕ, а не первый: витрина не решает, чья это работа.
  const isMine = !!account?.username && t.assignees.includes(account.username);
  const isArchived = !!task.archivedAt;
  const hasHistory = task.statusHistory.length > 0;
  const archiveBusy = archiveTask.isPending || unarchiveTask.isPending;
  const attachmentCount = media.length + task.files.length + task.folders.length;

  /** Пока летит инлайн-запись, «+ file» ждёт: `isPending` из кэша записей. */
  const editLocked = inlinePatch.isPending;

  const moveTo = (boardId: number, status: TaskStatus) =>
    canWrite &&
    boardId > 0 &&
    (boardId !== task.boardId || status !== task.status) &&
    move.mutate({ id: task.id, boardId, status, position: 0 });

  const openLibrary = () => {
    if (!editLocked) setLibraryOpen(true);
  };

  const overdue = due.state === 'overdue';

  // ОДНИ И ТЕ ЖЕ КОНТРОЛЫ на столе (чипы) и на телефоне (строки) — меняется только рамка.
  /* Колонка — через `MoveTask`, которая содержимого не касается вовсе. */
  const statusSelect = (className: string) => (
    <Select
      name='detail-status'
      placeholder='status'
      items={statusOptions}
      value={task.status}
      onValueChange={(v: string) => moveTo(task.boardId, v as TaskStatus)}
      readOnly={!canWrite}
      className={className}
    />
  );
  const prioritySelect = (className: string) => (
    <Select
      name='detail-priority'
      placeholder='priority'
      items={priorityOptions}
      value={t.priority}
      onValueChange={(v: string) =>
        canWrite &&
        v !== t.priority &&
        patchInline({ priority: v as TaskPriority }, { priority: t.priority })
      }
      readOnly={!canWrite}
      disabled={inlinePatch.isPending}
      className={className}
    />
  );
  /* Доска — через `MoveTask`, как и колонка. */
  const boardSelect = (className: string, labelled = false) => (
    <Select
      name='detail-board'
      placeholder='board'
      items={boardOptions}
      value={String(task.boardId)}
      onValueChange={(v: string) => moveTo(Number(v), task.status)}
      readOnly={!canWrite}
      className={className}
      renderValue={
        labelled
          ? (_: unknown, item: { label: React.ReactNode } | undefined) => (
              <span className='flex items-center gap-2'>
                <span className='text-labelColor'>board</span>
                {item?.label}
              </span>
            )
          : undefined
      }
    />
  );
  const dateControl = (value: string | undefined, onChange: (next?: string) => void) =>
    canWrite ? (
      <DatePicker
        compact
        value={value ? new Date(value) : undefined}
        disabled={inlinePatch.isPending}
        placeholder='none'
        onChange={(d) => onChange(d ? d.toISOString() : undefined)}
      />
    ) : (
      <Text
        size='control'
        component='span'
        className={cn('uppercase', !value && 'text-labelColor')}
      >
        {value ? format(new Date(value), 'd MMM yyyy') : 'none'}
      </Text>
    );
  /* ИСПОЛНИТЕЛЕЙ НЕСКОЛЬКО (п.2 волны). `seen` приходит ОТ ПИКЕРА, а не берётся из живого
     `t.assignees`: пока пикер открыт, чужая правка доезжает в кэш незаметно. */
  const assigneeControl = canWrite ? (
    <div className={ASSIGNEE_IN_CHIP}>
      <AssigneesPicker
        value={t.assignees}
        disabled={inlinePatch.isPending}
        onChange={(next, seen) => patchInline({ assignees: next }, { assignees: seen })}
      />
    </div>
  ) : (
    <span className='flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]'>
      <AvatarStack names={t.assignees} />
      <Text
        size='control'
        component='span'
        className={cn(t.assignees.length ? 'normal-case' : 'uppercase text-labelColor')}
      >
        {t.assignees.map((n) => personTag(who(n))).join(', ') || 'unassigned'}
      </Text>
    </span>
  );
  /* Себе в один тап — без открытия пикера. */
  /* Desktop: the same chip box as «more»; phone: a word inside the assignee row. */
  const assignMeButton = (chip: boolean) =>
    canWrite &&
    account?.username &&
    !isMine && (
      <Button
        type='button'
        variant={chip ? 'default' : 'underline'}
        size={chip ? undefined : 'xs'}
        aria-label='assign to me'
        disabled={inlinePatch.isPending}
        onClick={() =>
          patchInline(
            { assignees: [...t.assignees, account.username!] },
            { assignees: t.assignees },
          )
        }
        className={
          chip
            ? cn(CHIP_BOX, 'shrink-0 text-labelColor hover:text-textColor')
            : 'min-h-11 shrink-0 self-center text-labelColor hover:text-textColor sm:[@media(pointer:fine)]:min-h-0'
        }
      >
        + me
      </Button>
    );
  const moreButton = (className: string) => (
    <Button
      type='button'
      variant='default'
      aria-expanded={moreOpen}
      onClick={() => setMoreOpen((v) => !v)}
      className={cn(className, 'text-control uppercase tracking-label text-labelColor')}
    >
      {moreOpen ? 'less' : 'more'}
      <span
        aria-hidden
        className={cn(
          'shrink-0 text-textColor transition-transform duration-150 ease-out motion-reduce:transition-none',
          !moreOpen && 'rotate-180',
        )}
      >
        <Arrow />
      </span>
    </Button>
  );

  const page = (
    <div className='relative isolate mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-5 overflow-x-clip pb-10'>
      {/* ── 1. Верхняя полоса: дорога назад и меню действий ─────────────────────────────── */}
      <div className='flex items-center justify-between gap-3 border-b border-borderColor'>
        <span className='flex min-w-0 items-center gap-3'>
          <BackLink
            className='inline-flex min-h-11 items-center sm:[@media(pointer:fine)]:min-h-8'
            to={ROUTES.tasks}
          >
            {boardNameOf(boards, task.boardId) || 'tasks'}
          </BackLink>
          {task.ticker && (
            <Text
              size='micro'
              variant='label'
              component='span'
              className='shrink-0 select-all uppercase tabular-nums tracking-label'
            >
              {task.ticker}
            </Text>
          )}
        </span>
        {(canWrite || hasHistory) && (
          <GenericPopover
            open={menuOpen}
            onOpenChange={setMenuOpen}
            noTail
            className='w-56'
            contentProps={{ align: 'end' }}
            triggerProps={{
              'aria-label': 'task actions',
              className:
                'flex min-h-11 min-w-11 items-center justify-center text-stat font-bold sm:[@media(pointer:fine)]:min-h-8 sm:[@media(pointer:fine)]:min-w-8',
            }}
            openElement={<span aria-hidden>⋯</span>}
          >
            <div role='menu' className='flex flex-col'>
              {hasHistory && (
                <Button
                  type='button'
                  role='menuitem'
                  className={cn(MENU_ITEM, !canWrite && 'border-b-0')}
                  onClick={() => {
                    setMenuOpen(false);
                    setHistoryOpen(true);
                  }}
                >
                  history
                </Button>
              )}
              {canWrite && (
                <>
                  <Button
                    type='button'
                    role='menuitem'
                    className={MENU_ITEM}
                    onClick={() => {
                      setMenuOpen(false);
                      setPickingParent(true);
                    }}
                  >
                    make subtask of…
                  </Button>
                  <Button
                    type='button'
                    role='menuitem'
                    className={MENU_ITEM}
                    onClick={() => {
                      setMenuOpen(false);
                      setSavingTemplate(true);
                    }}
                  >
                    save as template…
                  </Button>
                  <Button
                    type='button'
                    role='menuitem'
                    className={cn(MENU_ITEM, 'border-b-textColor')}
                    loading={archiveBusy}
                    onClick={() => {
                      setMenuOpen(false);
                      if (isArchived) unarchiveTask.mutate(task.id);
                      else archiveTask.mutate(task.id);
                    }}
                  >
                    {isArchived ? 'restore' : 'archive'}
                  </Button>
                  <Button
                    type='button'
                    role='menuitem'
                    className={cn(MENU_ITEM, 'border-b-0 text-error')}
                    onClick={() => {
                      setMenuOpen(false);
                      setDeleting(true);
                    }}
                  >
                    delete
                  </Button>
                </>
              )}
            </div>
          </GenericPopover>
        )}
      </div>

      {/* ── 2–3. Заголовок, ряд «статус · приоритет · срок», блокер, архив ─────────────── */}
      <div className='flex flex-col gap-3'>
        <InlineTitle
          value={t.title}
          canWrite={canWrite}
          saving={inlinePatch.isPending}
          onSave={(title, seenTitle) => patchInline({ title }, { title: seenTitle })}
        />

        {phone ? (
          /* ТЕЛЕФОН (владелец 19.10: «блок перегружен»): статус и приоритет — двумя чипами в ряд,
             остальное — строками одного белого блока; редкие start и board — под «more». */
          <div className='flex flex-col gap-1.5'>
            <div className='grid grid-cols-2 gap-1.5'>
              {statusSelect(cn(CHIP, 'w-full justify-between border-textColor'))}
              {prioritySelect(cn(CHIP, 'w-full justify-between'))}
            </div>
            <div className='flex flex-col border border-borderColor bg-bgColor px-3'>
              <PropRow label={overdue ? 'overdue' : 'due'} danger={overdue}>
                {dateControl(t.dueDate, (dueDate) =>
                  patchInline({ dueDate }, { dueDate: t.dueDate }),
                )}
              </PropRow>
              <PropRow label='assignee'>
                {assignMeButton(false)}
                {assigneeControl}
              </PropRow>
              <PropRow label='created'>
                <Text size='control' variant='label' component='span' className='uppercase'>
                  {createdAt ? `${format(createdAt, 'PP')} · ${createdAgo}` : <EmptyCell />}
                </Text>
              </PropRow>
              {moreButton('flex min-h-11 w-full items-center justify-between')}
              {moreOpen && (
                <>
                  <PropRow label='start'>
                    {dateControl(t.startDate, (startDate) =>
                      patchInline({ startDate }, { startDate: t.startDate }),
                    )}
                  </PropRow>
                  <PropRow label='board'>{boardSelect(ROW_SELECT)}</PropRow>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className='flex flex-wrap items-stretch gap-2'>
              {statusSelect(cn(CHIP, 'border-textColor'))}
              {prioritySelect(CHIP)}
              <DueField
                label='due'
                value={t.dueDate}
                overdue={overdue}
                canWrite={canWrite}
                disabled={inlinePatch.isPending}
                onChange={(dueDate) => patchInline({ dueDate }, { dueDate: t.dueDate })}
              />
              <DueField
                label='start'
                value={t.startDate}
                canWrite={canWrite}
                disabled={inlinePatch.isPending}
                onChange={(startDate) => patchInline({ startDate }, { startDate: t.startDate })}
              />
              {/* Подпись внутри чипа: «production» рядом со статусом без неё читалось бы как ещё
                  один статус. */}
              {boardSelect(CHIP, true)}
              <div className={cn(CHIP_BOX, 'max-w-full')}>
                <Text
                  size='control'
                  component='span'
                  className='shrink-0 uppercase text-labelColor'
                >
                  assignee
                </Text>
                {assigneeControl}
              </div>
              {assignMeButton(true)}
              {createdAt && (
                <TooltipProvider delayDuration={200}>
                  <Tooltip
                    trigger={
                      <span tabIndex={0} className={cn(CHIP_BOX, 'cursor-default')}>
                        <Text size='control' component='span' className='uppercase text-labelColor'>
                          created
                        </Text>
                        <Text size='control' component='span' className='uppercase'>
                          {format(createdAt, 'PP')}
                        </Text>
                      </span>
                    }
                  >
                    {task.createdBy ? `${createdAgo} · ${task.createdBy}` : createdAgo}
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
            {(task.startedAt || t.labels.length > 0) && (
              <div className='flex flex-wrap items-center gap-x-4 gap-y-1'>
                {task.startedAt && (
                  <Text
                    size='micro'
                    variant='label'
                    component='span'
                    className='uppercase tracking-label'
                  >
                    started {format(new Date(task.startedAt), 'PP')}
                  </Text>
                )}
                {t.labels.map((l) => (
                  <Pill key={l} tone='mut'>
                    {l}
                  </Pill>
                ))}
              </div>
            )}
          </>
        )}

        {canWrite && pickingParent && (
          <ParentPicker task={task} onDone={() => setPickingParent(false)} />
        )}

        {/* Ссылка на единственный список блокеров. На блокере остаётся «blocks»
            (макет DuLMLd8ECn8eY5Shq1Dj3Z). */}
        <BlockerMark task={task} canWrite={canWrite} />

        {isArchived && (
          <CalloutBox tone='note' className='flex flex-wrap items-center justify-between gap-2'>
            <Text size='micro' component='span' className='uppercase tracking-label'>
              archived{task.archivedAt ? ` · ${format(new Date(task.archivedAt), 'PP')}` : ''}
            </Text>
            <Text size='micro' variant='label' component='span'>
              Hidden from the board. Restore to make it active again.
            </Text>
          </CalloutBox>
        )}
      </div>

      {/* Body — ОДНА КОЛОНКА (выбор владельца 19.10): рейки справа нет, свойства живут чипами
          под заголовком, поэтому сбоку не остаётся пустого места ни при каком содержимом.
          Порядок: описание → чеклист → вложения → связи → комментарии. */}
      <SectionStack className='min-w-0'>
        {/* ── 4. Описание ─────────────────────────────────────────────────────────────── */}
        <Section
          title='description'
          className='min-w-0'
          action={
            <span className='flex items-center gap-3'>
              {/* `saved` — в строке заголовка справа, перед `history`, как в заметках (владелец 18.12). */}
              {descriptionSave !== 'idle' && (
                <Text
                  size='micro'
                  variant={descriptionSave === 'failed' ? 'error' : 'label'}
                  component='span'
                  aria-live='polite'
                >
                  {SAVE_WORD[descriptionSave]}
                </Text>
              )}
              {!editingDescription && (
                <>
                  {/* ИСТОРИЯ — ПЕРЕКЛЮЧАТЕЛЬ (владелец 17.12: «убрать кнопку текст»): первый щелчок
                    открывает историю и подсвечивает `history`, второй или Esc — обратно к тексту. */}
                  {t.description || hasDescriptionHistory || descriptionMode === 'history' ? (
                    <Button
                      type='button'
                      variant='underline'
                      size='xs'
                      // Одного вида с `edit`; открытая история — то же слово без подчёркивания
                      // (макет Ho49tU5755WwipWZRtJBwm, вариант 1).
                      // Шрифт, кегль и регистр одни во всех состояниях (владелец 18.12): вариант `default`
                      // приносил свой кегль и раздувал слово — открытая история снимает только черту.
                      className={cn(
                        'min-h-11 sm:[@media(pointer:fine)]:min-h-0',
                        descriptionMode === 'history' && 'no-underline!',
                      )}
                      aria-pressed={descriptionMode === 'history'}
                      onClick={() =>
                        setDescriptionMode((m) => (m === 'history' ? 'text' : 'history'))
                      }
                    >
                      history
                    </Button>
                  ) : null}
                  {/* Пустое описание — само поле; `+ add` нет ни в одном состоянии (владелец 18.12). */}
                  {canWrite && !!t.description && (
                    <Button
                      type='button'
                      variant='underline'
                      size='xs'
                      className='min-h-11 sm:[@media(pointer:fine)]:min-h-0'
                      aria-label='edit description'
                      onClick={() => {
                        setDescriptionMode('text');
                        setEditingDescription(true);
                      }}
                    >
                      edit
                    </Button>
                  )}
                </>
              )}
            </span>
          }
        >
          {editingDescription || emptyDescriptionField ? (
            /* БЕЗ `key` ПО СЕРВЕРНОМУ ЗНАЧЕНИЮ. Он здесь стоял и размонтировал редактор на
                 каждом фоновом перечитывании описания — то есть молча заменял набранное чужим
                 текстом. Черновик редактор засеивает сам, один раз при открытии. */
            /* Фокус в пустом поле = правка: дальше поле живёт, даже когда первая запись сделает
                 описание непустым, и закрывается как обычно. */
            <div onFocus={() => setEditingDescription(true)}>
              <InlineDescription
                key={task.id}
                taskId={task.id}
                value={t.description}
                initialDraft={restoredDraft}
                onSave={saveDescription}
                isBusy={inlinePatch.isBusy}
                autoFocus={editingDescription}
                onStateChange={setDescriptionSave}
                onClose={() => {
                  setRestoredDraft(undefined);
                  setEditingDescription(false);
                }}
              />
            </div>
          ) : descriptionMode === 'history' ? (
            <DescriptionHistory
              taskId={task.id}
              canWrite={canWrite}
              onRestore={async (text) => {
                // Restore — отдельная строка истории, не склеивается с правками рядом (владелец 17.12).
                const ok = await saveDescription(task.id, text, t.description ?? '', true);
                if (ok) setDescriptionMode('text');
                return !!ok;
              }}
            />
          ) : (
            /* ЩЕЛЧОК ОТКРЫВАЕТ ПРАВКУ, наведение подчёркивает — по слову владельца. Щелчок
                 ПО живому элементу (ссылка, чип вложения, снимок) правку не открывает: он уже
                 сделал своё дело. Протянутое выделение — тоже нет. */
            <div
              onClick={canWrite ? editDescriptionOnClick : undefined}
              className={cn(canWrite && 'cursor-text')}
            >
              {t.description ? (
                /* МАРКДАУН, А НЕ СЫРОЙ ТЕКСТ (п.6 волны) — тем же разметчиком, что у заметок
                     библиотеки. Ссылки на вложения карточки при этом остаются чипами: шов между
                     двумя языками одной строки описан в `task-description.tsx`. */
                <TaskDescriptionView
                  text={t.description}
                  media={media}
                  onOpen={attachments.openMedia}
                />
              ) : (
                <Text size='micro' variant='label' component='span'>
                  No description.
                </Text>
              )}
            </div>
          )}
        </Section>

        {/* ── 6. Чеклист ──────────────────────────────────────────────────────────────── */}
        <TaskChecklist
          taskId={task.id}
          items={task.checklist}
          canWrite={canWrite}
          className='min-w-0'
        />

        {/* ── 7. Вложения ─────────────────────────────────────────────────────────────── */}
        {(attachmentCount > 0 || canWrite) && (
          /* Одна секция на оба источника: для читающего карточку «вложение» — это
               вложение, независимо от того, в каком бакете лежат байты.

               ШОВ ДВУХ ВЕТОК, разрешённый в пользу ОБЕИХ. Плитки заменили список документов
                (`task.v2`), а указания на снимках пришли отдельной веткой и уже стоят на бете —
                поэтому плитки унесли с собой всё, что несла галерея: отметку числа указаний и
                открытие ЧЕРЕЗ ОБЩИЙ просмотрщик страницы. Своего просмотрщика у плиток больше
                нет: к вложению ведут три двери (плитка, ссылка в описании, ссылка из
                комментария), и вторая дверь в другой зал означала бы, что выделенное ссылкой
                указание видно не всегда.

                Счёт по `media`, а не по `task.media`: нумерация вложений идёт от `mediaIds`
                самой карточки, и если сервер не разрешил какой-то id, два экрана назвали бы одно
                вложение разными номерами.

                Пусто — секция всё равно стоит (с правом записи): одна дверь «+ add file»,
                чтобы было видно, что к задаче можно добавить вложение. */
          <Section
            title={`attachments · ${attachmentCount}${uploadsLive ? ` +${uploadsLive}` : ''}`}
            action={
              canWrite && attachmentCount > 0 ? (
                <AddDoor
                  shape='inline'
                  lowercase
                  className='min-h-8 [@media(pointer:coarse)]:min-h-11'
                  disabled={editLocked}
                  onClick={openLibrary}
                >
                  library
                </AddDoor>
              ) : undefined
            }
            collapsible={attachmentCount > 10}
            className='min-w-0'
          >
            <AttachmentTiles
              taskId={task.id}
              media={media}
              files={task.files}
              folders={task.folders}
              uploadingFolders={folderUploads}
              uploads={attachmentIntake.items}
              onCancelUpload={attachmentIntake.cancel}
              onRetryUpload={attachmentIntake.retry}
              annotations={annotations}
              onOpenMedia={attachments.openIndex}
              onOpenViewerFile={attachments.openFile}
              onAddMedia={canWrite && attachmentCount === 0 ? openLibrary : undefined}
              addDisabled={editLocked}
              onRemoveMedia={
                canWrite
                  ? (index) => {
                      const seen = t.mediaIds ?? [];
                      patchInline(
                        { mediaIds: seen.filter((_, i) => i !== index) },
                        { mediaIds: seen },
                      );
                    }
                  : undefined
              }
              onRemoveFile={
                canWrite
                  ? (id) =>
                      patchInline(
                        { fileIds: t.fileIds.filter((f) => f !== id) },
                        { fileIds: t.fileIds },
                      )
                  : undefined
              }
              onRemoveFolder={
                canWrite
                  ? (id) => void writeFolders(folderIdsRef.current.filter((f) => f !== id))
                  : undefined
              }
            />
          </Section>
        )}

        {/* ── 8. Сабтаски, блокеры, связи. Пусто — один ряд дверей «+ …». */}
        <TaskRelations task={task} canWrite={canWrite} className='min-w-0' />

        {links.length > 0 && (
          <Section title='links' className='min-w-0'>
            <div className='flex flex-wrap gap-2'>
              {links.map((l) => (
                <LinkChip key={`${l.kind}-${l.to}`} link={l} />
              ))}
            </div>
          </Section>
        )}

        {/* ── 9. Комментарии — последними, под чтением задачи (и на телефоне, и на столе). */}
        <TaskComments
          taskId={task.id}
          media={media}
          onOpenMedia={attachments.openMedia}
          className='min-w-0'
        />

        {/* ── 10. История правок — свой блок под комментариями; пусто — блока нет. */}
        <TaskHistory taskId={task.id} className='min-w-0' />
      </SectionStack>

      {attachments.node}

      {canWrite && libraryOpen && (
        <FilePicker
          selected={t.fileIds}
          fileName={(id) =>
            task.files.find((file) => Number(file.id) === id)?.fileName || undefined
          }
          mediaName={(id) =>
            media
              .find((item) => item.id === id)
              ?.fullSize?.split('?')[0]
              .split('/')
              .pop()
          }
          mediaIds={t.mediaIds ?? []}
          folderIds={folderIdsRef.current}
          onDoneFolders={(ids) => void writeFolders(ids)}
          onDiskFolders={uploadFolders}
          onClose={() => setLibraryOpen(false)}
          onDone={(ids) => {
            pickedFileIds.current = ids;
          }}
          onDoneMedia={(ids, picked) => {
            const seenMedia = t.mediaIds ?? [];
            const seenFiles = t.fileIds;
            const nextFiles = pickedFileIds.current ?? seenFiles;
            pickedFileIds.current = null;
            const nextMedia = mergePickedMedia(
              seenMedia.filter((id) => ids.includes(id)),
              picked.filter((m) => m.id != null && ids.includes(m.id)),
            );
            const patch: InlinePatch = {};
            const seen: InlinePatch = {};
            if (nextFiles.join() !== seenFiles.join()) {
              patch.fileIds = nextFiles;
              seen.fileIds = seenFiles;
            }
            if (nextMedia.join() !== seenMedia.join()) {
              patch.mediaIds = nextMedia;
              seen.mediaIds = seenMedia;
            }
            if (Object.keys(patch).length) patchInline(patch, seen);
          }}
        />
      )}

      <SaveTemplateDialog
        open={savingTemplate}
        onOpenChange={setSavingTemplate}
        taskId={task.id}
        defaultName={t.title}
      />

      {/* История статусов — из меню «⋯», модалкой: новые сверху; строка без from — создание. */}
      <ConfirmationModal
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onConfirm={() => setHistoryOpen(false)}
        title={`history · ${task.statusHistory.length}`}
        width='md'
        hideActions
      >
        <div className='flex min-w-0 flex-col'>
          {task.statusHistory.map((h, i) => (
            <div
              key={`${h.changedAt}-${i}`}
              className='flex min-h-11 items-center justify-between gap-3 border-b border-hairline'
            >
              <Text size='control' component='span' className='uppercase tracking-label'>
                {statusChangeLabel(h)}
              </Text>
              <Text
                size='control'
                variant='label'
                component='span'
                className='shrink-0 uppercase tracking-label'
              >
                {h.changedBy ? `${h.changedBy} · ` : ''}
                {h.changedAt ? format(new Date(h.changedAt), 'PP, HH:mm') : <EmptyCell />}
              </Text>
            </div>
          ))}
        </div>
      </ConfirmationModal>

      <ConfirmationModal
        open={deleting}
        onOpenChange={setDeleting}
        onConfirm={confirmDelete}
        title='delete task'
        confirmLabel='delete'
        width='sm'
      >
        <Text size='micro' component='span'>
          Delete “<span className='[overflow-wrap:anywhere]'>{t.title}</span>”? This can’t be
          undone.
        </Text>
      </ConfirmationModal>
    </div>
  );

  return (
    <SheetEmbedsProvider taskId={task.id} files={task.files} attachFile={attachFile}>
      {page}
    </SheetEmbedsProvider>
  );
}

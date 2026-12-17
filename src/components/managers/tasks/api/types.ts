import type { AnnotationValue } from 'components/managers/tech-card/annotation/canvas';

// UI-facing view model for the kanban. Mirrors the generated client
// (api/proto-http/admin: common_Task / common_TaskInsert @ proto 26a19e8) but
// with required, defaulted fields (the generated types are all-optional) so
// components stay clean. The adapter in tasksService.ts maps between the two.
//
// Contract shape "split placement from content": TaskInsert is CONTENT only;
// placement (board / status / position) lives on Task and is set at AddTask /
// changed only via MoveTask.

import type { LibraryFile, LibraryFolder } from 'api/proto-http/admin';

export type TaskBoard =
  | 'TASK_BOARD_UNKNOWN'
  | 'TASK_BOARD_DEVELOPMENT'
  | 'TASK_BOARD_DESIGN'
  | 'TASK_BOARD_MARKETING'
  | 'TASK_BOARD_PRODUCTION'
  | 'TASK_BOARD_SOURCING'
  | 'TASK_BOARD_CONTENT';

// A board as the rail draws it (common.TaskBoardEntry). Boards are rows now, addressed by id;
// `legacyBoard` maps one of the six seeded boards back to the old enum (UNKNOWN for a new one).
export interface TaskBoardEntry {
  id: number;
  name: string;
  legacyBoard: TaskBoard;
  position: number;
  taskCount: number;
  archivedTaskCount: number;
  /** Task key prefix: tasks show as `<ticker>-<number>` (LEK-67). */
  ticker: string;
}

export type TaskStatus =
  | 'TASK_STATUS_UNKNOWN'
  | 'TASK_STATUS_BACKLOG'
  | 'TASK_STATUS_TODO'
  | 'TASK_STATUS_IN_PROGRESS'
  | 'TASK_STATUS_REVIEW'
  | 'TASK_STATUS_DONE';

export type TaskPriority =
  | 'TASK_PRIORITY_UNKNOWN'
  | 'TASK_PRIORITY_LOW'
  | 'TASK_PRIORITY_MEDIUM'
  | 'TASK_PRIORITY_HIGH'
  | 'TASK_PRIORITY_URGENT';

// УКАЗАНИЯ, НАРИСОВАННЫЕ НА ОДНОМ ВЛОЖЕНИИ. Тип значения — общий примитив указания
// (`ui/components/annotation/canvas`): и снимок шага тех-карты, и вложение задачи хранят одно и то
// же, потому что рисует их одна поверхность одним жестом.
//
// `pieceLineKey`/`pieceLineKeys` у задачи всегда пусты и СЕРВЕРОМ ОЧИЩАЮТСЯ: деталей кроя у
// карточки нет, выбрать их здесь нечем, а ссылка на деталь чужой тех-карты — это висящий ключ.
// Поле остаётся в типе только потому, что тип общий.
export interface TaskMediaAnnotations {
  mediaId: number;
  annotations: AnnotationValue[];
}

// Resolved attachment (mapped from common_MediaFull) for card/drawer display.
export interface TaskMedia {
  id: number;
  thumbnail?: string;
  fullSize?: string;
  pixelPreview?: string;
  blurhash?: string;
}

// One checklist row (mapped from common_TaskChecklistItem). Managed by dedicated
// add/toggle/delete RPCs — never part of the content replace-on-update, so a
// content edit never wipes per-item done state.
export interface TaskChecklistItem {
  id: number;
  content: string;
  isDone: boolean;
  position: number;
}

// Writable CONTENT (matches common_TaskInsert field-for-field, so a TaskInsert
// passes straight through to the generated request type). due_date is an RFC3339
// string to match the generated client's wellKnownTimestamp representation.
export interface TaskInsert {
  title: string;
  description: string;
  /**
   * ИСПОЛНИТЕЛИ — СПИСОК, И ОН ИСТОЧНИК ИСТИНЫ. Порядок = порядок отображения (первый лишь
   * витринный, «главного» исполнителя нет). Пустой список = никто не взял.
   *
   * Пока на проводе одиночное поле, список читается из него (`mapInsert`) и в него же СВОДИТСЯ
   * на записи (`taskInsertToWire`). Форма поэтому физически не даёт выбрать двоих — терять
   * второго молча нечем.
   */
  assignees: string[];
  /**
   * @deprecated — ВЫВОДИТСЯ из `assignees[0]`, удалить после волны.
   *
   * Живёт только ради `tech-card/tech-card-tasks-panel.tsx` вне домена задач: он печатает одно
   * имя и переживает переход на список без правки. На ПУТИ ЗАПИСИ поле игнорируется — адаптер выводит его заново,
   * поэтому рассинхрон двух полей невыразим (урок «ложное расщепление словарей»: два члена =
   * один смысл, и второй обязан быть выводимым).
   */
  assignee: string; // AdminAccount.username; '' = unassigned
  priority: TaskPriority;
  dueDate: string | undefined; // RFC3339; undefined = no deadline (key always present, mirrors common_TaskInsert)
  // Planned start (когда работа ДОЛЖНА начаться) — the manual counterpart of
  // dueDate. Distinct from the server-stamped actual start (Task.startedAt).
  startDate: string | undefined; // RFC3339; undefined = no planned start
  labels: string[];
  mediaIds: number[];
  // Files from the private library. Kept separate from mediaIds because the two live
  // in buckets with opposite privacy (media is public on the CDN); the UI merges them
  // into one attachments list so nobody has to hold that distinction in their head.
  fileIds: number[];
  // Optional typed links (0 / '' = none) — mirrors common.TaskInsert.
  techCardId: number;
  productId: number;
  orderUuid: string;
  archiveId: number;
  fittingId: number; // примерка / try-on session (GetFitting)
  productionRunId: number; // производственная партия / production run (GetProductionRun); 0 = none
  sampleId: number; // образец / sample (GetSample); 0 = none (new-flow NF link)
  // ПРОЕКТ БИБЛИОТЕКИ ФАЙЛОВ — восьмая типизированная ссылка (0322). Съёмка, лукбук, дроп:
  // контекст, В КОТОРОМ делается работа. Колонка, а не связь многие-ко-многим — задача это
  // единица работы, и работа происходит в ОДНОМ контексте.
  //
  // Ссылка ПЕРЕЖИВАЕТ судьбу проекта: понижение проекта в обычную тему и удаление темы
  // обнуляют её (SET NULL), а сама карточка остаётся — она про работу, а не про съёмку.
  projectTopicId: number; // тема kind='project' (ListFileTopics); 0 = none
  // УКАЗАНИЯ НА ВЛОЖЕНИЯХ — ЧАСТЬ СОДЕРЖИМОГО, а не отдельный ресурс: сервер заменяет их ЦЕЛИКОМ
  // вместе с карточкой, ровно как mediaIds. Присутствия у repeated-поля нет, поэтому клиент обязан
  // слать то, что прочитал, — иначе первое же сохранение карточки стёрло бы всё нарисованное.
  mediaAnnotations: TaskMediaAnnotations[];
}

/*
 * Здесь стоял урезанный `TaskFile` (id / имя / размер / три ссылки) — «ровно чтобы показать
 * строкой и открыть». Вложения стали плитками, а плитка файла у раздела «файлы» уже есть, и
 * она берёт `LibraryFile` целиком: тему, загрузившего, тип содержимого. Урезанный вид пришлось
 * бы разворачивать обратно фальшивым `LibraryFile` на месте отрисовки — либо заводить вторую
 * плитку для того же самого файла. Поэтому вложение хранится ровно тем, чем его прислал сервер
 * (`GetTaskResponse.files` — это `LibraryFile`), а вид приводится к чему нужно на месте.
 */

/**
 * ВИД СВЯЗИ ДВУХ КАРТОЧЕК — С ТОЧКИ ЗРЕНИЯ ТОЙ, ЧЕЙ ЭТО СПИСОК, а не строки в хранилище.
 * `BLOCKED_BY` — это `BLOCKS`, прочитанный с другого конца; в хранилище на один факт приходится
 * одна строка, поэтому пара не может полусуществовать.
 *
 * ИМЯ `TaskRelation`, А НЕ `TaskLink`: `utils/links.ts` уже занял `TaskLink` под ГЛУБОКИЕ ССЫЛКИ
 * карточки на чужие сущности (тех-карта, заказ, съёмка). Это разные вещи — там «про что задача»,
 * здесь «в каком порядке две работы», — и одно имя на двоих стоило бы первой же путаницы на
 * экране, где обе живут рядом.
 */
export type TaskRelationKind =
  | 'TASK_LINK_KIND_UNKNOWN'
  | 'TASK_LINK_KIND_BLOCKS'
  | 'TASK_LINK_KIND_BLOCKED_BY'
  | 'TASK_LINK_KIND_RELATES';

/**
 * СТРОКА СВЯЗИ, КАК ЕЁ РИСУЕТ КАРТОЧКА: второй конец УЖЕ разрешён сервером в заголовок, статус,
 * доску и признак архива. За ним не ходят вторым запросом — ни бейдж «заблокирована», ни список
 * связей не имеют права стоить N+1.
 */
export interface TaskRelation {
  taskId: number; // ВТОРОЙ конец, не эта карточка
  kind: TaskRelationKind;
  title: string;
  status: TaskStatus;
  boardId: number;
  archived: boolean;
  /** Исполнители второго конца; пусто, пока сервер не прислал поле. */
  assignees: string[];
}

// One status move; fromStatus UNKNOWN = creation (toStatus UNKNOWN too when it predates history),
// except an `approximate` row: a legacy DONE backfill dated by the card's last edit, not a creation.
export interface TaskStatusChange {
  fromStatus: TaskStatus;
  toStatus: TaskStatus;
  changedBy: string;
  changedAt: string;
  approximate: boolean;
}

// Closing fact of a card that is DONE now (ListTasks with a closed_from/closed_to window).
// `approximate` = closed before status history existed; `closedAt` is then its last edit.
export interface TaskClosed {
  taskId: number;
  closedAt: string;
  closedBy: string;
  approximate: boolean;
}

// Where a ListTasks query hit a card (common.TaskMatch). `snippet` is empty for title / id.
export interface TaskMatch {
  taskId: number;
  field: string;
  snippet: string;
}

// Stored card (common.Task): id + content + placement + resolved media + identity.
export interface Task {
  id: number;
  task: TaskInsert;
  boardId: number;
  /** "<board key>-<number>" (LEK-67); empty until the server numbers the task. */
  ticker: string;
  status: TaskStatus;
  // List-only age of the current status. Empty on detail reads or when timing is unavailable.
  statusSince: string;
  statusSinceApprox: boolean;
  position: number;
  media: TaskMedia[];
  // List-only: the board cover when the task has no media — its first attached library picture
  // (a picture pasted in the attach window lands in the library, not in media). Presigned, short-lived.
  coverUrl?: string;
  // Resolved library attachments, present only on GetTask (the list response carries
  // ids alone). They hold presigned urls with a short life, so they are never cached
  // beyond the response that minted them.
  files: LibraryFile[];
  // Library folders attached as live links, present only on GetTask. Written by SetTaskFolders
  // alone, never inside TaskInsert: a content save must not wipe them.
  folders: LibraryFolder[];
  // Status moves, newest first; present only on GetTask (lists carry []).
  statusHistory: TaskStatusChange[];
  checklist: TaskChecklistItem[];
  createdBy: string; // AdminAccount.username
  createdAt: string;
  updatedAt: string;
  // Actual start: server-stamped the FIRST time the card enters IN_PROGRESS
  // (never client-supplied). '' = not started yet. Distinct from the planned
  // TaskInsert.startDate.
  startedAt: string;
  // Soft-archive stamp. '' = active; set (RFC3339) = archived (hidden from the
  // board's default view, restorable via UnarchiveTask). Orthogonal to placement.
  archivedAt: string;
  /**
   * РОДИТЕЛЬ-САБТАСКА; 0 = верхний уровень.
   *
   * ЧИТАЕТСЯ ЗДЕСЬ, НО В `TaskInsert` ЕГО НЕТ НАМЕРЕННО. Содержимое сохраняется полной заменой,
   * и поле, попавшее в `TaskInsert`, стиралось бы каждым сохранением формы, которая о нём не
   * знает. Меняется только `SetTaskParent`; единственное исключение — `AddTask(parentTaskId)`,
   * чтобы «создать сабтаску» было ОДНИМ вызовом, а не создать-и-потом-привязать.
   */
  parentTaskId: number;
  /**
   * ВСЕ СВЯЗИ КАРТОЧКИ — и `blocks`/`blocked_by` в обе стороны, и `relates`.
   *
   * ТОЛЬКО ЧТЕНИЕ. Пишутся связи отдельными идемпотентными RPC, а НЕ полной заменой внутри
   * `TaskInsert`: связь принадлежит ДВУМ карточкам сразу, и полная замена «связей карточки A»
   * при сохранении формы A снесла бы связь, добавленную с карточки B, пока форма A была открыта.
   */
  relations: TaskRelation[];
  /** Свёртка сабтасок для карточки на доске: сколько АКТИВНЫХ детей и сколько из них в DONE. */
  subtaskTotal: number;
  subtaskDone: number;
}

/** Один заход правки описания (сервер склеивает правки одного автора в пределах 10 минут). */
export interface TaskDescriptionVersion {
  id: number;
  author: string;
  description: string;
  at: string;
}

export interface TaskComment {
  id: number;
  taskId: number;
  author: string; // AdminAccount.username
  /**
   * ЖИВАЯ ССЫЛКА НА АККАУНТ АВТОРА; 0 = аккаунта больше нет (строка `author` при этом остаётся).
   *
   * ПАРА, А НЕ ОДНО ИМЯ — и это то же условие, которое проверяет сервер: совпадение имени ПРИ
   * живой ссылке. `UNIQUE` на `admins.username` освобождает имя при удалении аккаунта, поэтому
   * новый однофамилец совпал бы по строке со всей перепиской прежнего, и кнопка удаления
   * появилась бы у него на чужих словах. Ноль здесь значит «спросить некого» — реплика
   * неудаляемая, и это правильный исход, а не пробел.
   */
  authorId: number;
  body: string;
  createdAt: string;
}

// Filters for ListTasks (all optional; empty/0 = no filter).
export interface ListTasksFilter {
  boardId?: number;
  status?: TaskStatus;
  assignee?: string;
  techCardId?: number;
  productId?: number;
  // Reverse-link filters — one per typed task attachment. The backend now filters
  // ListTasks server-side by each of these, so an embed on any host entity can ask
  // for exactly its own tasks (see related-tasks.tsx / entity-configs.ts).
  orderUuid?: string;
  archiveId?: number;
  fittingId?: number;
  productionRunId?: number;
  sampleId?: number;
  // «Какие задачи у этого проекта» — тот же фильтр, что у семи соседей, а не отдельный RPC:
  // список тот же, просто суженный, и ходит он под тем же rd(tasks), что и доска.
  // Несуществующий проект отдаёт пустой список, а не отличимый отказ.
  projectTopicId?: number;
  /**
   * САБТАСКИ ЭТОЙ ЗАДАЧИ — фильтр ТОГО ЖЕ списка, а не отдельный RPC (та же доктрина, что у семи
   * обратных фильтров выше): дети обязаны ходить под тем же `rd(tasks)`, что и доска.
   * 0/undefined = не сужать.
   */
  parentTaskId?: number;
  includeArchived?: boolean; // false/undefined = active only; true = include archived
  /**
   * Free-text search across title, description, comments and checklist (backend T2). Empty =
   * no search. With no `boardId` it spans every board.
   */
  query?: string;
}

// Form values = content + its (initial or edited) placement. The modal edits
// board/column inline; on submit the page splits this back into content +
// placement (AddTask sets both; edits go through UpdateTask + MoveTask).
export type TaskFormValues = TaskInsert & { boardId: number; status: TaskStatus };

// A blank writable payload (content only).
export function emptyTaskInsert(): TaskInsert {
  return {
    title: '',
    description: '',
    assignees: [],
    assignee: '',
    priority: 'TASK_PRIORITY_UNKNOWN',
    dueDate: undefined,
    startDate: undefined,
    labels: [],
    mediaIds: [],
    fileIds: [],
    techCardId: 0,
    productId: 0,
    orderUuid: '',
    archiveId: 0,
    fittingId: 0,
    productionRunId: 0,
    sampleId: 0,
    projectTopicId: 0,
    mediaAnnotations: [],
  };
}

// A blank form seeded with the create target's placement.
export function emptyFormValues(boardId: number, status: TaskStatus): TaskFormValues {
  return { ...emptyTaskInsert(), boardId, status };
}

import { differenceInCalendarDays, format, isToday } from 'date-fns';
import { TaskPriority, TaskStatus } from '../api/types';

// Display order + labels for statuses and priorities. Boards are rows now (ListTaskBoards).

export const STATUSES: TaskStatus[] = [
  'TASK_STATUS_BACKLOG',
  'TASK_STATUS_TODO',
  'TASK_STATUS_IN_PROGRESS',
  'TASK_STATUS_REVIEW',
  'TASK_STATUS_DONE',
];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  TASK_STATUS_UNKNOWN: 'unknown',
  TASK_STATUS_BACKLOG: 'backlog',
  TASK_STATUS_TODO: 'to do',
  TASK_STATUS_IN_PROGRESS: 'in progress',
  TASK_STATUS_REVIEW: 'review',
  TASK_STATUS_DONE: 'done',
};

export const STATUS_TONE: Record<TaskStatus, 'ok' | 'attention' | 'mut'> = {
  TASK_STATUS_UNKNOWN: 'mut',
  TASK_STATUS_BACKLOG: 'mut',
  TASK_STATUS_TODO: 'mut',
  TASK_STATUS_IN_PROGRESS: 'attention',
  TASK_STATUS_REVIEW: 'attention',
  TASK_STATUS_DONE: 'ok',
};

export const PRIORITIES: TaskPriority[] = [
  'TASK_PRIORITY_LOW',
  'TASK_PRIORITY_MEDIUM',
  'TASK_PRIORITY_HIGH',
  'TASK_PRIORITY_URGENT',
];

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  TASK_PRIORITY_UNKNOWN: 'none',
  TASK_PRIORITY_LOW: 'low',
  TASK_PRIORITY_MEDIUM: 'medium',
  TASK_PRIORITY_HIGH: 'high',
  TASK_PRIORITY_URGENT: 'urgent',
};

export const PRIORITY_RANK: Record<TaskPriority, number> = {
  TASK_PRIORITY_UNKNOWN: 0,
  TASK_PRIORITY_LOW: 1,
  TASK_PRIORITY_MEDIUM: 2,
  TASK_PRIORITY_HIGH: 3,
  TASK_PRIORITY_URGENT: 4,
};

export function toOptions<T extends string>(values: T[], labels: Record<T, string>) {
  return values.map((v) => ({ value: v as string, label: labels[v] }));
}

export type DueState = 'none' | 'today' | 'overdue' | 'soon' | 'later';

/**
 * Human due-date summary + a semantic state for colour. "soon" = within 2 days.
 *
 * ВТОРОЙ АРГУМЕНТ ОБЯЗАТЕЛЕН, И ЭТО НЕ ПЕДАНТИЗМ. Решённая карточка (done или архив) не бывает
 * просроченной: работа сделана, и красное «3d overdue» на ней — не предупреждение, а ложь,
 * которую видно на каждой done-колонке. Необязательный параметр позволил бы новому месту вызова
 * молча воспроизвести этот же дефект; обязательный делает неправильное состояние невыразимым —
 * забытый аргумент не компилируется, и все места вызова находит компилятор, а не глаз.
 *
 * ЗЕЛЁНОГО «сделано вовремя» здесь НЕТ и быть не может: `completed_at` в модели нет, сравнить
 * срок не с чем. Поэтому решённая дата ровно нейтральна — серая `MMM d`, то есть исчезает ложное
 * красное, а не появляется новое утверждение.
 */
/**
 * Срок на карточке доски — относительный (владелец 16.12, макет «relative»): «in 7d», «tomorrow»,
 * «today», «2d late». Решённая карточка (done / архив) — просто дата, без подсветки.
 * `date` — полная дата для подсказки при наведении.
 */
export function dueRelative(
  dueDate: string | undefined,
  settled: boolean,
): { label: string; state: DueState; date: string } {
  if (!dueDate) return { label: '', state: 'none', date: '' };
  const d = new Date(dueDate);
  if (Number.isNaN(d.getTime())) return { label: '', state: 'none', date: '' };
  const date = format(d, 'MMM d');
  if (settled) return { label: date, state: 'later', date };
  const days = differenceInCalendarDays(d, new Date());
  if (days === 0) return { label: 'today', state: 'today', date };
  if (days < 0) return { label: `${-days}d late`, state: 'overdue', date };
  if (days === 1) return { label: 'tomorrow', state: 'soon', date };
  return { label: `in ${days}d`, state: days <= 2 ? 'soon' : 'later', date };
}

export function dueMeta(
  dueDate: string | undefined,
  /** done или архив — карточка решена: `status === 'TASK_STATUS_DONE' || !!archivedAt`. */
  settled: boolean,
): { label: string; state: DueState } {
  if (!dueDate) return { label: '', state: 'none' };
  const date = new Date(dueDate);
  if (Number.isNaN(date.getTime())) return { label: '', state: 'none' };
  // Ранний возврат ДО «today»/«overdue»/«soon»: у решённой карточки срок — просто дата.
  if (settled) return { label: format(date, 'MMM d'), state: 'later' };
  const days = differenceInCalendarDays(date, new Date());
  if (isToday(date)) return { label: 'today', state: 'today' };
  if (days < 0) return { label: `${Math.abs(days)}d overdue`, state: 'overdue' };
  if (days <= 2) return { label: format(date, 'MMM d'), state: 'soon' };
  return { label: format(date, 'MMM d'), state: 'later' };
}

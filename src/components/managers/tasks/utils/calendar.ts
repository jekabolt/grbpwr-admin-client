import {
  addDays,
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import type { Task } from '../api/types';

/**
 * Calendar of task dates (owner 18.12, mockup Qx2yf5GHpQtjC2yKR463up, variant B): every board in
 * one place, the week first, overdue in a column of its own before monday.
 */
export const WEEK = { weekStartsOn: 1 } as const;
export type CalendarMode = 'week' | 'month';

export interface CalendarEntry {
  task: Task;
  /** `due` sits on the due day; `start` marks the planned start, drawn dashed. */
  kind: 'due' | 'start';
  overdue: boolean;
  settled: boolean;
}

export const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');

function parse(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** Done or archived: its date is history, never late. */
export const isSettled = (t: Task) => t.status === 'TASK_STATUS_DONE' || !!t.archivedAt;

export function isOverdue(t: Task, now: Date): boolean {
  const due = parse(t.task.dueDate);
  return !!due && !isSettled(t) && differenceInCalendarDays(due, now) < 0;
}

export function daysLate(t: Task, now: Date): number {
  const due = parse(t.task.dueDate);
  return due ? Math.max(0, differenceInCalendarDays(now, due)) : 0;
}

const RANK = (e: CalendarEntry) => (e.overdue ? 0 : e.settled ? 3 : e.kind === 'due' ? 1 : 2);

/**
 * Entries per local day. A task with both dates shows twice: on its due day and, dashed, on its
 * start day (once if both fall on one day). Inside a day: overdue, open due, starts, then settled.
 */
export function bucketByDay(tasks: Task[], now: Date): Map<string, CalendarEntry[]> {
  const days = new Map<string, CalendarEntry[]>();
  const push = (d: Date, e: CalendarEntry) => {
    const k = dayKey(d);
    days.set(k, [...(days.get(k) ?? []), e]);
  };
  for (const task of tasks) {
    const due = parse(task.task.dueDate);
    const start = parse(task.task.startDate);
    const settled = isSettled(task);
    if (due) push(due, { task, kind: 'due', overdue: isOverdue(task, now), settled });
    if (start && (!due || dayKey(start) !== dayKey(due)))
      push(start, { task, kind: 'start', overdue: false, settled });
  }
  for (const list of days.values())
    list.sort(
      (a, b) => RANK(a) - RANK(b) || (a.task.task.title || '').localeCompare(b.task.task.title),
    );
  return days;
}

/** Open tasks whose due day is behind today, the oldest first. */
export function overdueTasks(tasks: Task[], now: Date): Task[] {
  return tasks
    .filter((t) => isOverdue(t, now))
    .sort((a, b) => (a.task.dueDate ?? '').localeCompare(b.task.dueDate ?? ''));
}

/** The days on screen: one week, or whole weeks covering the month. */
export function visibleDays(mode: CalendarMode, anchor: Date): Date[] {
  const from =
    mode === 'week' ? startOfWeek(anchor, WEEK) : startOfWeek(startOfMonth(anchor), WEEK);
  const to = mode === 'week' ? endOfWeek(anchor, WEEK) : endOfWeek(endOfMonth(anchor), WEEK);
  const days: Date[] = [];
  for (let d = startOfDay(from); d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

export function shiftAnchor(mode: CalendarMode, anchor: Date, step: number): Date {
  return mode === 'week' ? addWeeks(anchor, step) : addMonths(anchor, step);
}

export function periodLabel(mode: CalendarMode, anchor: Date): string {
  if (mode === 'month') return format(anchor, 'MMMM yyyy').toLowerCase();
  const from = startOfWeek(anchor, WEEK);
  const to = endOfWeek(anchor, WEEK);
  const sameMonth = from.getMonth() === to.getMonth();
  return (
    sameMonth
      ? `${format(from, 'd')} – ${format(to, 'd MMM yyyy')}`
      : `${format(from, 'd MMM')} – ${format(to, 'd MMM yyyy')}`
  ).toLowerCase();
}

/**
 * The new due date when a card is dropped on `day`: the day changes, the time of day stays (a due
 * picked in the date picker is local midnight, and stays midnight).
 */
export function movedDue(current: string | undefined, day: Date): string {
  const prev = parse(current);
  const next = startOfDay(day);
  if (prev) next.setHours(prev.getHours(), prev.getMinutes(), prev.getSeconds(), 0);
  return next.toISOString();
}

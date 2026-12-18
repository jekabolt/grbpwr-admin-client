import { describe, expect, it } from 'vitest';
import type { Task } from '../api/types';
import { bucketByDay, dayKey, movedDue, overdueTasks, periodLabel, visibleDays } from './calendar';

const NOW = new Date(2026, 11, 18, 12);

function task(id: number, due?: Date, start?: Date, status = 'TASK_STATUS_TODO'): Task {
  return {
    id,
    status,
    archivedAt: '',
    task: { title: `t${id}`, dueDate: due?.toISOString(), startDate: start?.toISOString() },
  } as unknown as Task;
}

describe('calendar', () => {
  it('puts due and start on their days, overdue first', () => {
    const late = task(1, new Date(2026, 11, 18, 0), undefined);
    const yesterday = task(2, new Date(2026, 11, 17));
    const span = task(3, new Date(2026, 11, 18), new Date(2026, 11, 14));
    const days = bucketByDay([late, yesterday, span], NOW);
    expect(days.get('2026-12-17')?.map((e) => [e.task.id, e.overdue])).toEqual([[2, true]]);
    expect(days.get('2026-12-14')?.map((e) => [e.task.id, e.kind])).toEqual([[3, 'start']]);
    expect(days.get('2026-12-18')?.map((e) => e.task.id)).toEqual([1, 3]);
  });

  it('a done task is never late', () => {
    const done = task(4, new Date(2026, 11, 1), undefined, 'TASK_STATUS_DONE');
    expect(overdueTasks([done], NOW)).toEqual([]);
    expect(bucketByDay([done], NOW).get('2026-12-01')?.[0].settled).toBe(true);
  });

  it('week starts monday, month covers whole weeks', () => {
    const week = visibleDays('week', NOW);
    expect(week.map(dayKey)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    const month = visibleDays('month', NOW);
    expect(dayKey(month[0])).toBe('2026-11-30');
    expect(dayKey(month[month.length - 1])).toBe('2027-01-03');
    expect(periodLabel('week', NOW)).toBe('14 – 20 dec 2026');
  });

  it('moving keeps the time of day', () => {
    const due = new Date(2026, 11, 10, 15, 30).toISOString();
    const moved = new Date(movedDue(due, new Date(2026, 11, 22)));
    expect([moved.getDate(), moved.getHours(), moved.getMinutes()]).toEqual([22, 15, 30]);
    expect(new Date(movedDue(undefined, new Date(2026, 11, 22, 9))).getHours()).toBe(0);
  });
});

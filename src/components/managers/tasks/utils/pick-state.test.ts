import { describe, expect, it } from 'vitest';
import { excludedTaskIds } from './pick-state';
import type { TaskRelationKind } from '../api/types';

const row = (id: number, parentTaskId = 0, links: [TaskRelationKind, number][] = []) => ({
  id,
  parentTaskId,
  relations: links.map(([kind, taskId]) => ({ kind, taskId })),
});

describe('Task relationship search', () => {
  it('hides the entire parent chain and existing children without excluding siblings', () => {
    const tasks = [row(3, 2), row(2, 1), row(1), row(5, 4), row(6, 3)];
    expect(excludedTaskIds('subtask', row(4, 3), tasks, [row(7, 4)])).toEqual(
      new Set([1, 2, 3, 4, 5, 7]),
    );
  });
  it('walks descendants even when a direct child was fetched separately', () => {
    const tasks = [row(1), row(4, 3), row(5, 4), row(6, 1), row(7, 2)];
    expect(excludedTaskIds('parent', row(2, 1), tasks, [row(3, 2)])).toEqual(
      new Set([2, 3, 4, 5, 7]),
    );
  });
  it('stops at a broken chain or a cycle', () => {
    expect(excludedTaskIds('subtask', row(1, 2), [row(2, 3), row(3, 2)])).toEqual(
      new Set([1, 2, 3]),
    );
    expect(excludedTaskIds('parent', row(1), [row(2, 1), row(1, 2)])).toEqual(new Set([1, 2]));
    expect(excludedTaskIds('subtask', row(1, 2), [])).toEqual(new Set([1, 2]));
  });
  it('skips duplicate and reverse blockers from either end but keeps longer chains and unrelated links', () => {
    const task = row(1, 0, [
      ['TASK_LINK_KIND_BLOCKED_BY', 2],
      ['TASK_LINK_KIND_BLOCKS', 3],
    ]);
    const tasks = [
      row(4, 0, [['TASK_LINK_KIND_BLOCKED_BY', 1]]),
      row(5, 0, [['TASK_LINK_KIND_BLOCKS', 1]]),
      row(6, 0, [['TASK_LINK_KIND_RELATES', 1]]),
      row(7, 0, [['TASK_LINK_KIND_BLOCKED_BY', 3]]),
    ];
    expect(excludedTaskIds('blocker', task, tasks)).toEqual(new Set([1, 2, 3, 4, 5]));
  });
});

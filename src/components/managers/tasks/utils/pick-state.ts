import type { Task, TaskRelation } from '../api/types';

type Candidate = Pick<Task, 'id' | 'parentTaskId'> & {
  relations: Pick<TaskRelation, 'kind' | 'taskId'>[];
};

/** Compute once per loaded task list, before filtering by board or search text. */
export function excludedTaskIds(
  mode: 'parent' | 'subtask' | 'blocker',
  task: Candidate,
  tasks: readonly Candidate[],
  subtasks: readonly Pick<Task, 'id'>[] = [],
): Set<number> {
  const excluded = new Set([task.id]);
  if (mode === 'blocker') {
    // The server rejects the reverse pair. Longer blocker chains are allowed.
    const blocks = (r: Pick<TaskRelation, 'kind'>) =>
      r.kind === 'TASK_LINK_KIND_BLOCKS' || r.kind === 'TASK_LINK_KIND_BLOCKED_BY';
    for (const r of task.relations) if (blocks(r)) excluded.add(r.taskId);
    for (const row of tasks) {
      if (row.relations.some((r) => r.taskId === task.id && blocks(r))) excluded.add(row.id);
    }
    return excluded;
  }

  for (const child of subtasks) excluded.add(child.id);
  if (mode === 'subtask') {
    const parents = new Map<number, number>();
    for (const row of tasks) {
      parents.set(row.id, row.parentTaskId);
      if (row.parentTaskId === task.id) excluded.add(row.id);
    }
    let id = task.parentTaskId;
    while (id > 0 && !excluded.has(id)) {
      excluded.add(id);
      id = parents.get(id) ?? 0;
    }
    return excluded;
  }

  // A direct child may only be present in the separately loaded subtask list.
  const children = new Map<number, number[]>();
  for (const row of tasks) {
    if (!row.parentTaskId) continue;
    const siblings = children.get(row.parentTaskId) ?? [];
    siblings.push(row.id);
    children.set(row.parentTaskId, siblings);
  }
  const pending = [...excluded];
  while (pending.length) {
    for (const id of children.get(pending.pop()!) ?? []) {
      if (excluded.has(id)) continue;
      excluded.add(id);
      pending.push(id);
    }
  }
  return excluded;
}

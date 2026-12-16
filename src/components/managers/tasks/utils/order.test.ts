import { describe, expect, it } from 'vitest';

import type { Task, TaskStatus } from '../api/types';
import { dropPosition } from '../components/board-drag';
import { applyMove } from './order';

const TODO: TaskStatus = 'TASK_STATUS_TODO';
const DOING: TaskStatus = 'TASK_STATUS_IN_PROGRESS';

function card(id: number, status: TaskStatus, position: number, archivedAt = ''): Task {
  return { id, status, position, archivedAt, boardId: 1 } as Task;
}

/** The board's view of a column: ids in position order. */
function column(tasks: Task[], status: TaskStatus) {
  return tasks
    .filter((t) => t.status === status && !t.archivedAt)
    .sort((a, b) => a.position - b.position || a.id - b.id);
}

/** What the server does with MoveTask's index on the FULL column. */
function serverMove(tasks: Task[], id: number, status: TaskStatus, at: number) {
  const moving = tasks.find((t) => t.id === id)!;
  const out = tasks.map((t) => ({ ...t }));
  const src = column(out, moving.status).filter((t) => t.id !== id);
  src.forEach((t, i) => (t.position = i));
  const dst = column(out, status).filter((t) => t.id !== id);
  const self = out.find((t) => t.id === id)!;
  self.status = status;
  dst.splice(Math.max(0, Math.min(at, dst.length)), 0, self);
  dst.forEach((t, i) => (t.position = i));
  return out;
}

const ids = (tasks: Task[], status: TaskStatus) => column(tasks, status).map((t) => t.id);

describe('a drop lands where it was dropped', () => {
  // Full server column todo: 1 2 3 4 5 6; doing: 7 8 9. A project filter loads only 2, 4, 6, 8.
  const full = [
    ...[1, 2, 3, 4, 5, 6].map((id, i) => card(id, TODO, i)),
    ...[7, 8, 9].map((id, i) => card(id, DOING, i)),
  ];
  const loaded = full.filter((t) => [2, 4, 6, 8].includes(t.id));

  const cases: [string, number, TaskStatus, number | null, number[], TaskStatus][] = [
    ['across, above a loaded card', 8, TODO, 4, [1, 2, 3, 8, 4, 5, 6], TODO],
    ['across, to the end', 8, TODO, null, [1, 2, 3, 4, 5, 6, 8], TODO],
    ['same column, down', 2, TODO, 6, [1, 3, 4, 5, 2, 6], TODO],
    ['same column, up', 6, TODO, 2, [1, 6, 2, 3, 4, 5], TODO],
    ['same column, to the end', 2, TODO, null, [1, 3, 4, 5, 6, 2], TODO],
    ['out to another column, end', 4, DOING, null, [7, 8, 4, 9], DOING],
  ];

  for (const [name, id, status, before, want, check] of cases) {
    it(name, () => {
      const position = dropPosition(column(loaded, status), id, before);
      const server = serverMove(full, id, status, position);
      expect(ids(server, check)).toEqual(want);
      // The optimistic patch on the loaded subset agrees with the server's positions.
      const patched = applyMove(loaded, id, status, position);
      for (const t of patched) {
        expect(t.position).toBe(server.find((s) => s.id === t.id)!.position);
      }
    });
  }
});

describe('dropPosition', () => {
  const col = [card(1, TODO, 0), card(2, TODO, 1), card(3, TODO, 5, 'x'), card(4, TODO, 2)];

  it('skips an archived card under the slot', () => {
    expect(dropPosition(col, 9, 3)).toBe(2);
  });

  it('is the held card own position when nothing else is active', () => {
    expect(dropPosition([card(5, TODO, 3)], 5, null)).toBe(3);
    expect(dropPosition([], 5, null)).toBe(0);
  });
});

describe('applyMove', () => {
  it('leaves archived cards alone and clamps to the end', () => {
    const tasks = [card(1, TODO, 0), card(2, TODO, 1), card(3, TODO, 1, 'x'), card(4, DOING, 0)];
    const out = applyMove(tasks, 4, TODO, 2_147_483_647);
    expect(out.find((t) => t.id === 4)).toMatchObject({ status: TODO, position: 2 });
    expect(out.find((t) => t.id === 3)!.position).toBe(1);
  });
});

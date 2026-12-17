import { Task, TaskStatus } from '../api/types';

// The optimistic cache patch in useMoveTask: the same arithmetic MoveTask runs on the server, so
// the board reorders at once and the refetch changes nothing. It works on POSITIONS, never on
// indexes of the cached list — the cache may hold only part of a column (a project filter is
// applied server-side), and positions are the one thing both sides agree on. The source column
// closes the card's gap, the target opens one at `targetPosition` (clamped to the end), and the
// card takes it. Archived cards sit outside the sequence and are never renumbered.
export function applyMove(
  tasks: Task[],
  id: number,
  targetStatus: TaskStatus,
  targetPosition: number,
): Task[] {
  const moving = tasks.find((t) => t.id === id);
  if (!moving) return tasks;

  const inColumn = (t: Task, status: TaskStatus) =>
    t.id !== id && t.boardId === moving.boardId && t.status === status && !t.archivedAt;

  const compacted = tasks.map((t) =>
    inColumn(t, moving.status) && t.position > moving.position
      ? { ...t, position: t.position - 1 }
      : t,
  );
  const end = compacted.filter((t) => inColumn(t, targetStatus)).length
    ? Math.max(...compacted.filter((t) => inColumn(t, targetStatus)).map((t) => t.position)) + 1
    : 0;
  const position = Math.max(0, Math.min(targetPosition, end));

  return compacted.map((t) => {
    if (t.id === id) return { ...t, status: targetStatus, position };
    return inColumn(t, targetStatus) && t.position >= position
      ? { ...t, position: t.position + 1 }
      : t;
  });
}

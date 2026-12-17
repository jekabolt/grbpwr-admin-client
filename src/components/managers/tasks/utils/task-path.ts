import { ROUTES } from 'constants/routes';

/** A task's address carries its ticker (/tasks/LEK-67); the record id until the task is numbered. */
export function taskPath(task: { id: number; ticker?: string }): string {
  return `${ROUTES.tasks}/${task.ticker || task.id}`;
}

/** The route param is a ticker unless it is all digits (an old /tasks/123 link). */
export function taskRefId(ref: string | undefined): number | undefined {
  return ref && /^\d+$/.test(ref) ? parseInt(ref, 10) : undefined;
}

/** A ticker as a link carries it (LEK-67, any case); anything else names no task. */
export function isTaskTicker(ref: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]{0,7}-\d{1,9}$/.test(ref);
}

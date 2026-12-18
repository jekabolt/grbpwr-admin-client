// Inbox (owner's pick 18.12: inbox b — a page, alerts c — on the cards). One query feeds the top-bar
// count, the /inbox page, the cards' blue dot and the main page's «since yesterday»; it polls every
// minute and on window focus, so all four move together.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService } from 'api/api';
import type { TaskInboxItem } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SECTION } from 'constants/routes';
import { FEATURE } from 'lib/workspace/features';
import { useEffect, useMemo, useRef } from 'react';
import { taskPath } from '../utils/task-path';

export const INBOX_KEY = ['task-inbox'] as const;
const INBOX_LIMIT = 100;

/** The person may see tasks at all: the team has the feature and the account reads the section. */
export function useInboxAllowed(): boolean {
  const { canSee } = usePermissions();
  return canSee({ section: SECTION.tasks, feature: FEATURE.tasks });
}

export function useInbox() {
  const allowed = useInboxAllowed();
  return useQuery({
    queryKey: INBOX_KEY,
    queryFn: () => adminService.ListMyInbox({ limit: INBOX_LIMIT }),
    enabled: allowed,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

export type ReadInboxArgs = { items?: TaskInboxItem[]; taskId?: number; all?: boolean };

/** Mention lines carry the mention's id, the rest their event id: the server reads them apart. */
export function useReadInbox() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ items = [], taskId, all }: ReadInboxArgs) => {
      const isMention = (i: TaskInboxItem) => i.kind === 'TASK_INBOX_KIND_MENTION';
      const ids = (pick: TaskInboxItem[]) => pick.map((i) => i.id ?? 0).filter((id) => id > 0);
      return adminService.ReadMyInbox({
        eventIds: ids(items.filter((i) => !isMention(i))),
        mentionIds: ids(items.filter(isMention)),
        taskId: taskId ?? 0,
        all: !!all,
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: INBOX_KEY }),
  });
}

/** What happened, after the actor's name: `assigned you`, `closed blocker DEV-12`. */
export function inboxWhat(item: TaskInboxItem): string {
  switch (item.kind) {
    case 'TASK_INBOX_KIND_ASSIGNED':
      return 'assigned you';
    case 'TASK_INBOX_KIND_COMMENT':
      return 'commented';
    case 'TASK_INBOX_KIND_MENTION':
      return 'mentioned you';
    case 'TASK_INBOX_KIND_BLOCKER_DONE':
      return item.ref?.ticker ? `closed blocker ${item.ref.ticker}` : 'closed blocker';
    default:
      return 'changed';
  }
}

/** The task's address; a comment or mention line lands on its comment. */
export function inboxHref(item: TaskInboxItem): string {
  const path = taskPath({ id: item.taskId ?? 0, ticker: item.taskTicker });
  const commented =
    item.kind === 'TASK_INBOX_KIND_COMMENT' || item.kind === 'TASK_INBOX_KIND_MENTION';
  if (!commented) return path;
  return `${path}${item.commentId ? `#comment-${item.commentId}` : '#description'}`;
}

/** taskId → the newest unread line about it (the list comes newest first). */
export function useInboxByTask(): Map<number, TaskInboxItem> {
  const { data } = useInbox();
  return useMemo(() => {
    const map = new Map<number, TaskInboxItem>();
    for (const item of data?.items ?? []) {
      if (item.read || !item.taskId || map.has(item.taskId)) continue;
      map.set(item.taskId, item);
    }
    return map;
  }, [data]);
}

/**
 * Opening a task reads its inbox lines — once per task, and only when the cached inbox holds an
 * unread line about it (no write on every open).
 */
export function useReadTaskInbox(taskId: number | undefined) {
  const { data } = useInbox();
  const read = useReadInbox();
  const done = useRef<number | null>(null);
  const hasUnread = !!taskId && (data?.items ?? []).some((i) => !i.read && i.taskId === taskId);
  const { mutate } = read;
  useEffect(() => {
    if (!taskId || !hasUnread || done.current === taskId) return;
    done.current = taskId;
    mutate({ taskId });
  }, [taskId, hasUnread, mutate]);
}

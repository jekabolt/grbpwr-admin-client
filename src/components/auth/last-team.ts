import type { TeamRef } from 'api/proto-http/auth';
import { isWorkspaceAddress } from 'constants/workspace-slug';
import { safeNext } from 'lib/host';

const LAST = 'lekalo.last-workspace';
export function rememberLastTeam(slug: string): void {
  if (!isWorkspaceAddress(slug)) return;
  try {
    localStorage.setItem(LAST, slug);
  } catch {
    /* optional preference */
  }
}
export function lastTeam(): string {
  try {
    const slug = localStorage.getItem(LAST) || '';
    return isWorkspaceAddress(slug) ? slug : '';
  } catch {
    return '';
  }
}

export function destination(teams: TeamRef[], created: string, last: string): string {
  const ready = teams.filter(
    (t) => t.ready && !t.awaitingApproval && t.slug && isWorkspaceAddress(t.slug),
  );
  // A just-created workspace can be waiting for approval. Keep its status
  // visible instead of sending the creator back to an older workspace.
  const preferred = created || (ready.length === 1 ? ready[0].slug : last);
  return ready.find((t) => t.slug === preferred)?.slug ?? '';
}

export function newWorkspacePath(): string {
  const { pathname, search, hash } = window.location;
  const from = safeNext(pathname + search + hash);
  return from ? '/new?' + new URLSearchParams({ from }) : '/new';
}
export function cancelPath(search: string): string {
  const from = safeNext(new URLSearchParams(search).get('from'));
  return from && isWorkspaceAddress(from.split(/[/?#]/)[1] || '') ? from : '/';
}

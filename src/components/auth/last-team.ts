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
  const preferred = created || (teams.length === 1 ? teams[0]?.slug : last);
  if (!preferred || !isWorkspaceAddress(preferred)) return '';
  const team = teams.find((t) => t.slug === preferred);
  return team?.ready && !team.awaitingApproval ? preferred : '';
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

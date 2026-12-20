import { authService } from 'api/api';
import type { InvitedTeam, ListMyTeamsResponse } from 'api/proto-http/auth';

import { errStatus } from './api-error';
import { isFullSignIn } from './bridge';
import { handoffTarget, requireHandshake } from './handshake';

// The site's `/invite/<team>` (a team header's `join`): what the page shows before any click, and
// what the click does. Opening the page never accepts: only the click on `join` does.

/** Before the click: wait, the card, the site's log in first, or the list. */
export type InviteStep =
  | { kind: 'wait' }
  | { kind: 'card'; invite: InvitedTeam }
  | { kind: 'login' }
  | { kind: 'list' };

export function inviteStep(
  slug: string,
  limited: boolean,
  list: { data?: ListMyTeamsResponse; error?: unknown },
): InviteStep {
  if (!slug) return { kind: 'list' };
  if (limited) return { kind: 'login' };
  if (list.error) return errStatus(list.error) === 401 ? { kind: 'login' } : { kind: 'list' };
  if (!list.data) return { kind: 'wait' };
  // no invite to this team (none, gone, a server without invites): the list
  const invite = list.data.invites?.find((i) => i.slug === slug);
  return invite ? { kind: 'card', invite } : { kind: 'list' };
}

/** What the click did: into the team (the hand-off address), the site's log in first, or the list. */
export type JoinOutcome = { kind: 'go'; url: string } | { kind: 'login' } | { kind: 'list' };

type AcceptApi = Pick<typeof authService, 'AcceptMyInvite'>;

export async function acceptInvite(
  slug: string,
  api: AcceptApi = authService,
  handshake: typeof requireHandshake = requireHandshake,
): Promise<JoinOutcome> {
  try {
    const hs = await handshake();
    const r = await api.AcceptMyInvite({ teamSlug: slug, challenge: hs.challenge });
    return { kind: 'go', url: handoffTarget(slug, r, hs) };
  } catch (e) {
    if (isFullSignIn(e) || errStatus(e) === 401) return { kind: 'login' };
    // a member already (the list opens it), the invite gone, the team closed: the list
    return { kind: 'list' };
  }
}

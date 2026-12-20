import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService } from 'api/api';
import type {
  AdminPermission,
  ListTeamMembersResponse,
  TeamInvite,
  TeamJoinRequest,
  TeamMember,
} from 'api/proto-http/admin';
import { useSnackBarStore } from 'lib/stores/store';
import { type Access, isOwnerOnly, memberRefusal, normalEmail } from './model';
import { restoreZone, type Zone, zoneGrants, zonePermissions } from './zones';

export const peopleKeys = {
  list: () => ['people', 'list'] as const,
  joinLink: () => ['people', 'join-link'] as const,
};

/** Access writes run one at a time, in the order they were picked. */
export const ACCESS_SCOPE = { id: 'people-access' } as const;
export const ACCESS_KEY = ['people', 'access'] as const;

/** Only the answer to a person's last queued pick touches their row: an older one would undo newer picks. */
export const lastAccessWrite = (qc: QueryClient, username: string) =>
  qc.isMutating({
    mutationKey: ACCESS_KEY,
    predicate: (m) =>
      (m.state.variables as { username?: string } | undefined)?.username === username,
  }) <= 1;

export function usePeople() {
  return useQuery({
    queryKey: peopleKeys.list(),
    queryFn: () => adminService.ListTeamMembers({}),
    staleTime: 30_000,
  });
}

export function useTeamJoinLink() {
  return useQuery({
    queryKey: peopleKeys.joinLink(),
    queryFn: () => adminService.GetTeamJoinLink({}),
    staleTime: Infinity,
  });
}

export function usePeopleActions() {
  const qc = useQueryClient();
  const { showMessage } = useSnackBarStore();
  const key = peopleKeys.list();

  const patch = (fn: (d: ListTeamMembersResponse) => ListTeamMembersResponse) =>
    qc.setQueryData<ListTeamMembersResponse>(key, (d) => (d ? fn(d) : d));
  const patchMembers = (fn: (m: TeamMember[]) => TeamMember[]) =>
    patch((d) => ({ ...d, members: fn(d.members ?? []) }));
  const patchInvites = (fn: (i: TeamInvite[]) => TeamInvite[]) =>
    patch((d) => ({ ...d, invites: fn(d.invites ?? []) }));
  const patchJoinRequests = (fn: (r: TeamJoinRequest[]) => TeamJoinRequest[]) =>
    patch((d) => ({ ...d, joinRequests: fn(d.joinRequests ?? []) }));
  const reload = () => qc.invalidateQueries({ queryKey: key });
  const hold = () => qc.cancelQueries({ queryKey: key });
  // any refused write: the list may be stale (someone else moved first), so read it again;
  // owner_only: the screen thought the caller was an owner, no toast
  const refused = (e: unknown, fallback?: string) => {
    void reload();
    if (!isOwnerOnly(e)) showMessage(memberRefusal(e, fallback), 'error');
  };

  const setRole = useMutation({
    // quiet: the menu switch shows its own `not saved`, no toast
    mutationFn: (v: { username: string; role: string; was: string; quiet?: boolean }) =>
      adminService.SetTeamMemberRole({ username: v.username, role: v.role }),
    onMutate: async (v) => {
      await hold();
      patchMembers((ms) => ms.map((m) => (m.username === v.username ? { ...m, role: v.role } : m)));
    },
    onError: (e, v) => {
      patchMembers((ms) => ms.map((m) => (m.username === v.username ? { ...m, role: v.was } : m)));
      if (v.quiet && !isOwnerOnly(e)) return void reload();
      refused(e);
    },
    // a demoted admin gets back the zones the server kept for them
    onSuccess: () => void reload(),
  });

  /**
   * One zone toggle = one SetTeamMemberAccess, built from the list as it is at the click (so a
   * second click on the other zone carries the first). A refusal puts back only this zone; the
   * quiet word beside the toggle is the caller's (no toast).
   */
  const setZone = useMutation({
    // the grid's key and queue: one person's writes reach the server in click order
    mutationKey: ACCESS_KEY,
    scope: ACCESS_SCOPE,
    mutationFn: (v: {
      username: string;
      zone: Zone;
      on: boolean;
      permissions: AdminPermission[];
    }) => adminService.SetTeamMemberAccess({ username: v.username, permissions: v.permissions }),
    onSuccess: (r, v) => {
      // the answer carries no name or picture: only the sections are taken from it
      const fresh = r.member?.permissions;
      if (fresh && lastAccessWrite(qc, v.username))
        patchMembers((ms) =>
          ms.map((m) => (m.username === v.username ? { ...m, permissions: fresh } : m)),
        );
    },
    // a newer pick is queued with the whole set: it answers for this one, the list waits for it
    onError: (_e, v) => lastAccessWrite(qc, v.username) && void reload(),
  });

  /** Flip a zone now; the promise answers whether the server kept it. */
  const toggleZone = async (username: string, zone: Zone, on: boolean) => {
    await hold();
    const d = qc.getQueryData<ListTeamMembersResponse>(key);
    const m = d?.members?.find((x) => x.username === username);
    if (!m) return false;
    const was = zoneGrants(m, zone);
    const permissions = zonePermissions(m, zone, on, d?.sections ?? []);
    patchMembers((ms) => ms.map((x) => (x.username === username ? { ...x, permissions } : x)));
    try {
      await setZone.mutateAsync({ username, zone, on, permissions });
      return true;
    } catch {
      // a newer write of this person is queued with this click in it: it saves it, or answers for it
      if (
        qc.isMutating({
          mutationKey: ACCESS_KEY,
          predicate: (x) =>
            (x.state.variables as { username?: string } | undefined)?.username === username,
        }) > 0
      )
        return true;
      patchMembers((ms) =>
        ms.map((x) =>
          x.username === username ? { ...x, permissions: restoreZone(x, zone, was) } : x,
        ),
      );
      return false;
    }
  };

  /** The menu's `admin` switch: writes the role now; the promise answers whether it stayed. */
  const toggleAdmin = async (username: string, on: boolean) => {
    const m = qc
      .getQueryData<ListTeamMembersResponse>(key)
      ?.members?.find((x) => x.username === username);
    if (!m) return false;
    try {
      await setRole.mutateAsync({
        username,
        role: on ? 'owner' : 'member',
        was: m.role ?? '',
        quiet: true,
      });
      return true;
    } catch {
      return false;
    }
  };

  const remove = useMutation({
    mutationFn: (username: string) => adminService.RemoveTeamMember({ username }),
    onSuccess: (_r, username) => patchMembers((ms) => ms.filter((m) => m.username !== username)),
    onError: (e) => refused(e, 'not removed'),
  });

  // passwords (server #168): the caller shows the outcome in the row or the window
  const resetPassword = useMutation({
    // a refusal is final (no email, letter cap): no second letter on retry
    retry: false,
    mutationFn: (username: string) => adminService.SendTeamMemberPasswordReset({ username }),
    onError: () => void reload(),
  });

  const setPassword = useMutation({
    retry: false,
    mutationFn: (v: { username: string; newPassword: string }) =>
      adminService.SetTeamMemberPassword(v),
    onError: () => void reload(),
  });

  /** A new invite, or a changed role of an open one (the server re-sends it). */
  const invite = useMutation({
    mutationFn: (v: { email: string; role: string; permissions?: AdminPermission[] }) =>
      adminService.InviteTeamMember({
        email: normalEmail(v.email),
        role: v.role,
        permissions: v.permissions,
        name: undefined,
      }),
    // the same address again: the server re-sends the open invite and returns the same ref
    onSuccess: (r) => {
      const fresh = r.invite;
      if (!fresh) return void reload();
      const same = (i: TeamInvite) =>
        (!!fresh.inviteRef && i.inviteRef === fresh.inviteRef) || i.email === fresh.email;
      patchInvites((is) => (is.some(same) ? is.map((i) => (same(i) ? fresh : i)) : [fresh, ...is]));
    },
    // the inline word is the page's; owner_only only reloads
    onError: () => void reload(),
  });

  /** The full set of a member's sections (one left out = none); the strip moves at once. */
  const setAccess = useMutation({
    // quick picks reach the server one after another: the last pick is the one that stays
    mutationKey: ACCESS_KEY,
    scope: ACCESS_SCOPE,
    mutationFn: (v: { username: string; permissions: AdminPermission[] }) =>
      adminService.SetTeamMemberAccess(v),
    onMutate: async (v) => {
      await hold();
      const was = qc
        .getQueryData<ListTeamMembersResponse>(key)
        ?.members?.find((m) => m.username === v.username)?.permissions;
      patchMembers((ms) =>
        ms.map((m) => (m.username === v.username ? { ...m, permissions: v.permissions } : m)),
      );
      return { was };
    },
    onSuccess: (r, v) => {
      const fresh = r.member?.permissions;
      if (!fresh || !lastAccessWrite(qc, v.username)) return;
      // the answer carries no name or picture: only the sections are taken from it
      patchMembers((ms) =>
        ms.map((m) => (m.username === v.username ? { ...m, permissions: fresh } : m)),
      );
    },
    onError: (e, v, ctx) => {
      // a newer pick is queued with the whole set: it saves this change too, or answers for it
      if (!lastAccessWrite(qc, v.username)) return;
      patchMembers((ms) =>
        ms.map((m) => (m.username === v.username ? { ...m, permissions: ctx?.was } : m)),
      );
      void reload();
      refused(e);
    },
  });

  /** The letter again: a new link (the old one dies) and a new expiry. The row's word is the page's. */
  const resend = useMutation({
    mutationFn: (inviteRef: string) => adminService.ResendTeamInvite({ inviteRef }),
    onSuccess: (_r, ref) => {
      const at = new Date().toISOString();
      patchInvites((is) =>
        is.map((i) =>
          i.inviteRef === ref ? { ...i, status: 'pending', sentAt: at, expiresAt: undefined } : i,
        ),
      );
      void reload();
    },
    onError: () => void reload(),
  });

  /** Gone at once, no undo: the row comes back only if the server refuses. */
  const revoke = useMutation({
    mutationFn: (inviteRef: string) => adminService.RevokeTeamInvite({ inviteRef }),
    onMutate: async (ref) => {
      await hold();
      const was = qc
        .getQueryData<ListTeamMembersResponse>(key)
        ?.invites?.find((i) => i.inviteRef === ref);
      patchInvites((is) => is.filter((i) => i.inviteRef !== ref));
      return { was };
    },
    onError: (e, ref, ctx) => {
      // already accepted or revoked elsewhere: the list is stale, not the revoke
      if ((e instanceof Error ? e.message : '').includes('invite_not_found')) return void reload();
      // only this row comes back: a snapshot of the whole list would undo the neighbours' edits
      const was = ctx?.was;
      if (was) patchInvites((is) => (is.some((i) => i.inviteRef === ref) ? is : [was, ...is]));
      refused(e, 'not revoked');
    },
  });

  const rotateJoinLink = useMutation({
    mutationFn: () => adminService.RotateTeamJoinLink({}),
    onSuccess: (response) => qc.setQueryData(peopleKeys.joinLink(), response),
    onError: () => void reload(),
  });

  // the link on or off; off empties it, on issues a new link (the old one never works again)
  const setJoinLinkEnabled = useMutation({
    retry: false,
    mutationFn: (enabled: boolean) => adminService.SetTeamJoinLinkEnabled({ enabled }),
    onSuccess: (response) => qc.setQueryData(peopleKeys.joinLink(), response),
    onError: () => void reload(),
  });

  const approveJoinRequest = useMutation({
    mutationFn: (request: { requestRef: string; role: string }) =>
      adminService.ApproveTeamJoinRequest(request),
    onSuccess: (_response, request) => {
      patchJoinRequests((requests) =>
        requests.filter((item) => item.requestRef !== request.requestRef),
      );
      void reload();
    },
    // The inline word is the row's; owner_only only reloads.
    onError: () => void reload(),
  });

  const declineJoinRequest = useMutation({
    mutationFn: (requestRef: string) => adminService.DeclineTeamJoinRequest({ requestRef }),
    onSuccess: (_response, requestRef) => {
      patchJoinRequests((requests) => requests.filter((item) => item.requestRef !== requestRef));
      void reload();
    },
    // The inline word is the row's; owner_only only reloads.
    onError: () => void reload(),
  });

  // an invite's access, written on the click with no letter; clicks reach the server in order
  const setInviteAccess = useMutation({
    scope: { id: 'invite-access' },
    retry: false,
    mutationFn: (v: { inviteRef: string; role: string; permissions: AdminPermission[] }) =>
      adminService.SetTeamInviteAccess(v),
    onSuccess: (r) => {
      const fresh = r.invite;
      if (fresh) patchInvites((is) => is.map((i) => (i.inviteRef === fresh.inviteRef ? fresh : i)));
    },
    onError: () => void reload(),
  });

  /** One switch of an invite's menu: the list moves at once, a refusal puts it back. */
  const toggleInvite = async (inviteRef: string, next: (i: TeamInvite) => Access) => {
    const was = qc
      .getQueryData<ListTeamMembersResponse>(key)
      ?.invites?.find((i) => i.inviteRef === inviteRef);
    if (!was) return false;
    const to = next(was);
    const permissions = to.role === 'owner' ? [] : to.permissions ?? [];
    patchInvites((is) =>
      is.map((i) => (i.inviteRef === inviteRef ? { ...i, role: to.role, permissions } : i)),
    );
    try {
      await setInviteAccess.mutateAsync({ inviteRef, role: to.role ?? 'member', permissions });
      return true;
    } catch {
      patchInvites((is) => is.map((i) => (i.inviteRef === inviteRef ? was : i)));
      return false;
    }
  };

  const toggleInviteZone = (inviteRef: string, zone: Zone, on: boolean) =>
    toggleInvite(inviteRef, (i) => ({
      role: i.role,
      permissions: zonePermissions(
        i,
        zone,
        on,
        qc.getQueryData<ListTeamMembersResponse>(key)?.sections ?? [],
      ),
    }));

  const toggleInviteAdmin = (inviteRef: string, on: boolean) =>
    toggleInvite(inviteRef, (i) => ({
      role: on ? 'owner' : 'member',
      permissions: on ? [] : i.permissions,
    }));

  return {
    setRole,
    toggleInviteZone,
    toggleInviteAdmin,
    setAccess,
    setZone,
    toggleZone,
    toggleAdmin,
    remove,
    resetPassword,
    setPassword,
    invite,
    resend,
    revoke,
    rotateJoinLink,
    setJoinLinkEnabled,
    approveJoinRequest,
    declineJoinRequest,
  };
}

export type PeopleActions = ReturnType<typeof usePeopleActions>;

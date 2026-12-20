import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import { clearAuthToken } from 'api/auth-headers';
import type { TeamInvite, TeamMember } from 'api/proto-http/admin';
import { goToUrl, rootUrl } from 'lib/host';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Avatar,
  Button,
  ConfirmationModal,
  GroupLabel,
  Input,
  Loader,
  PersonName,
  Placeholder,
  Section,
  Text,
} from 'ui';
import {
  avatarName,
  inviteErrorWord,
  inviteStatus,
  isOwnerOnly,
  lineCan,
  normalEmail,
  openInvites,
  passwordErrorWord,
  personWord,
  roleWord,
  resendErrorWord,
  validEmail,
} from './model';
import { JoinRequests } from './join-requests';
import { PEOPLE_LINE, PersonLine } from './person-line';
import { SetPasswordSheet, setPasswordRefusal } from './set-password-sheet';
import { DotsMenu, type MenuToggle } from './person-parts';
import { useJoinLinkTools } from './team-join-link-tools';
import { usePeople, usePeopleActions } from './use-people';
import { teamZones, type Zone, zoneOn, zonePermissions, zoneReads, zoneWord } from './zones';

// The people block of `/workspace` (mockup v7.4): every line is who · one quiet phrase · three
// dots. Behind a person's dots: their email, the `admin` / `workshop` / `shop` switches that
// write at once, then `remove`; behind an invite's: `resend`, `revoke`. The invite line is
// email · `invite` · the link square; `new link` lives behind the dots of the block head. Every
// team write is the editor's (an owner of a team that is not paused); a reader sees the people.

const NOT_SAVED = { text: 'not saved', bad: true };
const READ = { text: 'read', bad: false };

export function WorkspacePeople({
  editor,
  paused,
  teamName,
}: {
  editor: boolean;
  paused: boolean;
  teamName: string;
}) {
  const people = usePeople();
  const act = usePeopleActions();
  const link = useJoinLinkTools(act.rotateJoinLink, act.setJoinLinkEnabled);

  const qc = useQueryClient();
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const [leaving, setLeaving] = useState<TeamMember | null>(null);
  const [settingPassword, setSettingPassword] = useState<TeamMember | null>(null);
  // per person: green `sent` / `saved` after a password write, or the word of a refused one
  const [saidOf, setSaidOf] = useState<Record<string, { word: string; bad: boolean }>>({});
  // per invited row: `sent` after a resend, or the word of a refused one
  const [rowWord, setRowWord] = useState<Record<string, { word: string; bad: boolean }>>({});
  // per person and switch: a write in flight, a refused write
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');

  const members = people.data?.members ?? [];
  const sections = people.data?.sections ?? [];
  const joinRequests = people.data?.joinRequests ?? [];
  const invites = openInvites(people.data?.invites);
  const zones = teamZones(sections);

  const word = (ref: string, w?: { word: string; bad: boolean }) =>
    setRowWord((cur) => {
      const next = { ...cur };
      if (w) next[ref] = w;
      else delete next[ref];
      return next;
    });

  const mark = (set: typeof setBusy, id: string, on: boolean) =>
    set((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  /** One switch click: write now; a refusal turns the switch back and leaves `not saved`. */
  const flip = (id: string, write: () => Promise<boolean>) => {
    mark(setFailed, id, false);
    mark(setBusy, id, true);
    void write().then((kept) => {
      mark(setBusy, id, false);
      if (!kept) mark(setFailed, id, true);
    });
  };

  const said = (user: string, w?: { word: string; bad: boolean }) =>
    setSaidOf((cur) => {
      const next = { ...cur };
      if (w) next[user] = w;
      else delete next[user];
      return next;
    });

  const resetPassword = (user: string) => {
    said(user);
    act.resetPassword.mutate(user, {
      onSuccess: () => said(user, { word: 'sent', bad: false }),
      onError: (x) =>
        !isOwnerOnly(x) && said(user, { word: passwordErrorWord(x, 'not sent'), bad: true }),
    });
  };

  const setPasswordOf = (user: string) => (newPassword: string) =>
    act.setPassword.mutateAsync({ username: user, newPassword }).then(
      () => {
        said(user, { word: 'saved', bad: false });
        return '';
      },
      (x) => setPasswordRefusal(x),
    );

  const resend = (ref: string) => {
    word(ref);
    act.resend.mutate(ref, {
      onSuccess: () => word(ref, { word: 'sent', bad: false }),
      onError: (x) => !isOwnerOnly(x) && word(ref, { word: resendErrorWord(x), bad: true }),
    });
  };

  const togglesOf = (m: TeamMember): MenuToggle[] => {
    const user = m.username ?? '';
    const admin = m.role === 'owner';
    const id = (k: string) => `${user}:${k}`;
    const sw = (k: string) => ({
      busy: busy.has(id(k)),
      word: failed.has(id(k)) ? NOT_SAVED : undefined,
    });
    return [
      {
        label: roleWord('owner'),
        on: admin,
        ...sw('admin'),
        onChange: (on) => flip(id('admin'), () => act.toggleAdmin(user, on)),
      },
      ...zones.map(
        (z: Zone): MenuToggle => ({
          label: z,
          on: zoneOn(m, z, sections),
          locked: admin,
          ...sw(z),
          // `admin` holds the zone: no word on a locked switch
          word: admin
            ? undefined
            : failed.has(id(z))
              ? NOT_SAVED
              : zoneReads(m, z, sections)
                ? READ
                : undefined,
          onChange: (on) => flip(id(z), () => act.toggleZone(user, z, on)),
        }),
      ),
    ];
  };

  /** What an invite gives on joining: `admin` and the zones, written on the click. */
  const inviteTogglesOf = (i: TeamInvite): MenuToggle[] => {
    const ref = i.inviteRef ?? '';
    const admin = i.role === 'owner';
    const id = (k: string) => `invite:${ref}:${k}`;
    return [
      {
        label: roleWord('owner'),
        on: admin,
        busy: busy.has(id('admin')),
        word: failed.has(id('admin')) ? NOT_SAVED : undefined,
        onChange: (on) => flip(id('admin'), () => act.toggleInviteAdmin(ref, on)),
      },
      ...zones.map(
        (z: Zone): MenuToggle => ({
          label: z,
          on: zoneOn(i, z, sections),
          locked: admin,
          busy: busy.has(id(z)),
          word: !admin && failed.has(id(z)) ? NOT_SAVED : undefined,
          onChange: (on) => flip(id(z), () => act.toggleInviteZone(ref, z, on)),
        }),
      ),
    ];
  };

  const menuOf = (m: TeamMember) => {
    if (!editor) return undefined;
    // your own line: `leave` alone, and the last admin has no way out
    if (m.you)
      return lineCan(m, members, editor, paused).exit ? (
        <DotsMenu
          title={personWord(m)}
          plainTitle
          head={m.email || personWord(m)}
          items={[{ label: 'leave', onSelect: () => setLeaving(m) }]}
        />
      ) : undefined;
    // the team's creator as another admin sees them: nothing behind the dots, so no dots
    if (m.guarded) return undefined;
    return (
      <DotsMenu
        title={personWord(m)}
        plainTitle
        head={m.email || personWord(m)}
        toggles={togglesOf(m)}
        items={[
          // no email, no letter: the line is not there at all (mockup v7.5)
          ...(m.email
            ? [
                {
                  label: 'reset password',
                  onSelect: () => resetPassword(m.username ?? ''),
                  disabled: !m.canResetPassword,
                },
              ]
            : []),
          {
            label: 'set password',
            onSelect: () => setSettingPassword(m),
            disabled: !m.canSetPassword,
          },
          { label: 'remove', onSelect: () => setRemoving(m) },
        ]}
      />
    );
  };

  const leave = (m: TeamMember) =>
    act.remove.mutate(m.username ?? '', {
      onSuccess: () => {
        // no team left behind this token: sign out to the root host
        authService.SignOut({ device: undefined }).catch(() => undefined);
        clearAuthToken();
        qc.clear();
        goToUrl(rootUrl('/'));
      },
    });

  const submitInvite = (e: FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    if (!validEmail(email)) return setErr('invalid email');
    const addr = normalEmail(email);
    if (members.some((m) => m.email?.toLowerCase() === addr)) return setErr('already in team');
    if (invites.some((i) => i.email?.toLowerCase() === addr)) return setErr('already invited');
    setErr('');
    const known = new Set(invites.map((i) => i.inviteRef ?? ''));
    act.invite.mutate(
      // a new person is `team` with the workshop; changed later behind the row's dots
      {
        email,
        role: 'member',
        permissions: zones.includes('workshop')
          ? zonePermissions({ role: 'member', permissions: [] }, 'workshop', true, sections)
          : [],
      },
      {
        onSuccess: (r) => {
          setEmail('');
          // a list older than the server's: the same invite came back, re-sent
          const ref = r.invite?.inviteRef ?? '';
          if (ref && known.has(ref)) word(ref, { word: 'sent', bad: false });
        },
        onError: (x) => !isOwnerOnly(x) && setErr(inviteErrorWord(x)),
      },
    );
  };

  return (
    <Section
      title='people'
      headerClassName='[&_h3]:normal-case'
      action={editor && !people.isLoading && !people.isError ? link.head : undefined}
    >
      {people.isLoading ? (
        <Loader />
      ) : people.isError ? (
        <Placeholder label='not loaded' tone='error' />
      ) : (
        <>
          <div>
            {members.map((m) => (
              <PersonLine
                key={m.username || m.email || ''}
                member={m}
                phrase={zoneWord(m, sections)}
                after={saidOf[m.username ?? '']}
                menu={menuOf(m)}
              />
            ))}
          </div>

          {editor && <JoinRequests requests={joinRequests} actions={act} />}

          {editor && invites.length > 0 && (
            <>
              <GroupLabel className='[&>span]:normal-case'>invited</GroupLabel>
              <div className='flex flex-col'>
                {invites.map((i) => (
                  <InvitedRow
                    key={i.inviteRef}
                    invite={i}
                    phrase={zoneWord(i, sections)}
                    toggles={editor ? inviteTogglesOf(i) : undefined}
                    after={rowWord[i.inviteRef ?? '']}
                    resending={act.resend.isPending && act.resend.variables === i.inviteRef}
                    onResend={() => resend(i.inviteRef ?? '')}
                    onRevoke={() => act.revoke.mutate(i.inviteRef ?? '')}
                  />
                ))}
              </div>
            </>
          )}

          {editor && (
            <form
              className='flex flex-wrap items-center gap-2 pt-1.5'
              noValidate
              onSubmit={submitInvite}
            >
              <div className='min-w-0 flex-1'>
                <Input
                  name='invite-email'
                  type='email'
                  placeholder='email'
                  autoComplete='off'
                  spellCheck={false}
                  aria-label='invite email'
                  aria-invalid={err ? true : undefined}
                  className='h-[1.625rem] max-md:h-10'
                  value={email}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    setEmail(e.target.value);
                    if (err) setErr('');
                  }}
                />
              </div>
              <Button
                variant='main'
                type='submit'
                className='h-[1.625rem] whitespace-nowrap px-3 max-md:h-10'
                disabled={act.invite.isPending}
              >
                invite
              </Button>
              {link.square}
              {err && (
                <Text
                  component='span'
                  variant='errorLabel'
                  size='micro'
                  role='alert'
                  className='basis-full'
                >
                  {err}
                </Text>
              )}
            </form>
          )}
        </>
      )}

      <ConfirmationModal
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        onCancel={() => setRemoving(null)}
        title={`remove ${removing ? personWord(removing) : ''}`}
        confirmLabel='remove'
        cancelLabel='cancel'
        width='sm'
        lowercase
        sheet
        onConfirm={() => removing && act.remove.mutate(removing.username ?? '')}
      >
        {removing && (
          <span className='flex min-w-0 items-center gap-2 py-1'>
            <Avatar
              name={removing.name?.trim() || avatarName(removing)}
              src={removing.avatarUrl || undefined}
              size={20}
            />
            <PersonName
              name={removing.name}
              username={removing.publicUsername}
              fallback={removing.email}
              short
            />
            <Text component='span' variant='label'>
              {zoneWord(removing, sections)}
            </Text>
          </span>
        )}
      </ConfirmationModal>

      {settingPassword && (
        <SetPasswordSheet
          member={settingPassword}
          onSet={setPasswordOf(settingPassword.username ?? '')}
          onClose={() => setSettingPassword(null)}
        />
      )}

      <ConfirmationModal
        open={!!leaving}
        onOpenChange={(o) => !o && setLeaving(null)}
        onCancel={() => setLeaving(null)}
        title={`leave ${teamName}`}
        confirmLabel='leave'
        cancelLabel='cancel'
        width='sm'
        lowercase
        sheet
        onConfirm={() => leaving && leave(leaving)}
      >
        {/* as the profile mockup: the team's mark · its name · the role the caller gives up */}
        {leaving && (
          <span className='flex min-w-0 items-center gap-2 py-1'>
            <Avatar name={teamName} size={20} />
            <Text component='span' className='min-w-0 truncate'>
              {teamName}
            </Text>
            <Text component='span' variant='label'>
              {zoneWord(leaving, sections)}
            </Text>
          </span>
        )}
      </ConfirmationModal>
    </Section>
  );
}

/**
 * One open invite, the form of a person line: email · one quiet phrase (`team · sent 2h`; on a
 * phone the state alone; red `expired` / `not delivered`; green `sent` after a resend) · dots
 * with `resend` and `revoke`. A refused resend leaves its reason in the phrase.
 */
function InvitedRow({
  invite,
  phrase,
  toggles,
  after,
  resending,
  onResend,
  onRevoke,
}: {
  invite: TeamInvite;
  /** `admin`, the zones it gives, or `team` */
  phrase: string;
  toggles?: MenuToggle[];
  after?: { word: string; bad: boolean };
  resending: boolean;
  onResend: () => void;
  onRevoke: () => void;
}) {
  const status = after ?? inviteStatus(invite);
  return (
    <div className={PEOPLE_LINE}>
      <span className='min-w-0 truncate'>{invite.email}</span>
      <Text component='span' variant='label' className='whitespace-nowrap text-right'>
        <span className='max-md:hidden'>{phrase} · </span>
        <span
          className={status.bad ? 'text-error' : after ? 'text-success' : undefined}
          role={after ? (after.bad ? 'alert' : 'status') : undefined}
        >
          {status.word}
        </span>
      </Text>
      <DotsMenu
        title={invite.email ?? ''}
        plainTitle
        toggles={toggles}
        items={[
          { label: 'resend', onSelect: onResend, disabled: resending },
          { label: 'revoke', onSelect: onRevoke },
        ]}
      />
    </div>
  );
}

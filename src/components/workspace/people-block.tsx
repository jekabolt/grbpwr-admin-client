import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import { clearAuthToken } from 'api/auth-headers';
import type { TeamInvite, TeamMember } from 'api/proto-http/admin';
import { goToUrl, rootUrl } from 'lib/host';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { useCallback, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Avatar,
  Button,
  Close,
  ConfirmationModal,
  GroupLabel,
  Input,
  Loader,
  PersonName,
  Placeholder,
  Row,
  Section,
  Select,
  Text,
} from 'ui';
import {
  avatarName,
  inviteErrorWord,
  inviteStatus,
  isOwnerOnly,
  type Level,
  lineCan,
  normalEmail,
  openInvites,
  permissionsOf,
  personWord,
  roleWord,
  resendErrorWord,
  validEmail,
} from './model';
import { JoinRequests } from './join-requests';
import { PersonLine } from './person-line';
import { type PersonMenuItem, ROLE_ITEMS, ROLE_SELECT_CASE } from './person-parts';
import { TeamJoinLinkTools } from './team-join-link-tools';
import { usePeople, usePeopleActions } from './use-people';

// The people block of `/workspace` (fix mockup v4 `inline`, then «пароль за тремя точками»): members
// as lines with the role in the line and the rest behind three dots, open invites with `resend`
// and a cross that revokes at once, the invite form with the join link in words. Every team write
// is the editor's (an owner of a team that is not paused); your own specialties are yours unless
// the team is paused.

type Confirm = { kind: 'remove' | 'leave' | 'owner'; member: TeamMember };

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
  // specialties live on the panel-wide people list (allowlisted for any account)
  const admins = useAdmins();
  const specialtiesOf = useMemo(() => {
    const byName = new Map<string, string[]>();
    for (const a of admins.data?.admins ?? []) byName.set(a.username ?? '', a.specialties ?? []);
    return byName;
  }, [admins.data]);
  const act = usePeopleActions();
  const qc = useQueryClient();

  const [open, setOpen] = useState('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  // per invited row: `sent` after a resend, or the word of a refused one
  const [rowWord, setRowWord] = useState<Record<string, { word: string; bad: boolean }>>({});
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string>('member');
  const [err, setErr] = useState('');

  const members = people.data?.members ?? [];
  const sections = people.data?.sections ?? [];
  const joinRequests = people.data?.joinRequests ?? [];
  const invites = openInvites(people.data?.invites);

  const word = (ref: string, w?: { word: string; bad: boolean }) =>
    setRowWord((cur) => {
      const next = { ...cur };
      if (w) next[ref] = w;
      else delete next[ref];
      return next;
    });

  const resend = (ref: string) => {
    word(ref);
    act.resend.mutate(ref, {
      onSuccess: () => word(ref, { word: 'sent', bad: false }),
      onError: (x) => !isOwnerOnly(x) && word(ref, { word: resendErrorWord(x), bad: true }),
    });
  };

  const menuOf = (m: TeamMember): PersonMenuItem[] => {
    if (!lineCan(m, members, editor, paused).exit) return [];
    const ask = (kind: Confirm['kind']) => () => setConfirm({ kind, member: m });
    if (m.you) return [{ label: 'leave', onSelect: ask('leave') }];
    // the password RPCs are not on the server yet: the two items wait greyed
    return [
      { label: 'reset password', onSelect: () => undefined, disabled: true },
      { label: 'set password', onSelect: () => undefined, disabled: true },
      { label: 'remove', onSelect: ask('remove') },
    ];
  };

  const setAccess = act.setAccess.mutate;
  const onAccess = useCallback(
    (m: TeamMember, levels: Record<string, Level>) =>
      setAccess({ username: m.username ?? '', permissions: permissionsOf(levels) }),
    [setAccess],
  );

  const applyRole = (m: TeamMember, role: string) =>
    act.setRole.mutate({ username: m.username ?? '', role, was: m.role ?? '' });

  // promotion asks first (`make <name> owner`); demotion applies at once
  const onRole = (m: TeamMember, role: string) =>
    role === 'owner' && m.role !== 'owner'
      ? setConfirm({ kind: 'owner', member: m })
      : applyRole(m, role);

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
      { email, role },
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
    <Section title='people' headerClassName='[&_h3]:normal-case'>
      {people.isLoading ? (
        <Loader />
      ) : people.isError ? (
        <Placeholder label='not loaded' tone='error' />
      ) : (
        <>
          <div>
            {members.map((m) => {
              const id = m.username || m.email || '';
              return (
                <PersonLine
                  key={id}
                  member={m}
                  members={members}
                  sections={sections}
                  specialties={specialtiesOf.get(m.username ?? '')}
                  editor={editor}
                  paused={paused}
                  open={open === id}
                  onToggle={() => setOpen((cur) => (cur === id ? '' : id))}
                  onRole={onRole}
                  menu={menuOf(m)}
                  onAccess={onAccess}
                />
              );
            })}
          </div>

          <JoinRequests requests={joinRequests} editor={editor} actions={act} />

          {invites.length > 0 && (
            <>
              <GroupLabel className='[&>span]:normal-case'>invited</GroupLabel>
              <div className='flex flex-col'>
                {invites.map((i) => (
                  <InvitedRow
                    key={i.inviteRef}
                    invite={i}
                    editor={editor}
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
              <div className='max-md:basis-full md:max-w-[22.5rem] md:flex-[1_1_13.75rem]'>
                <Input
                  name='invite-email'
                  type='email'
                  placeholder='email'
                  autoComplete='off'
                  spellCheck={false}
                  aria-label='invite email'
                  aria-invalid={err ? true : undefined}
                  className='h-[1.625rem]'
                  value={email}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    setEmail(e.target.value);
                    if (err) setErr('');
                  }}
                />
              </div>
              <div className='max-md:flex-1 md:w-23'>
                <Select
                  name='invite-role'
                  size='sm'
                  aria-label='invite role'
                  items={ROLE_ITEMS}
                  value={role}
                  onValueChange={setRole}
                  {...ROLE_SELECT_CASE}
                />
              </div>
              <Button
                variant='main'
                type='submit'
                className='h-[1.625rem] whitespace-nowrap px-3 max-md:flex-1'
                disabled={act.invite.isPending}
              >
                invite
              </Button>
              {err && (
                <Text component='span' variant='errorLabel' size='micro' role='alert'>
                  {err}
                </Text>
              )}
              <TeamJoinLinkTools rotate={act.rotateJoinLink} />
            </form>
          )}
        </>
      )}

      <ConfirmationModal
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        onCancel={() => setConfirm(null)}
        title={
          confirm?.kind === 'leave'
            ? `leave ${teamName}`
            : confirm?.kind === 'owner'
              ? `make ${personWord(confirm.member)} ${roleWord('owner')}`
              : `remove ${confirm ? personWord(confirm.member) : ''}`
        }
        confirmLabel={
          confirm?.kind === 'leave'
            ? 'leave'
            : confirm?.kind === 'owner'
              ? `make ${roleWord('owner')}`
              : 'remove'
        }
        cancelLabel='cancel'
        width='sm'
        lowercase
        sheet
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === 'owner') applyRole(confirm.member, 'owner');
          else if (confirm.kind === 'leave') leave(confirm.member);
          else act.remove.mutate(confirm.member.username ?? '');
          if (confirm.kind !== 'owner') setOpen('');
        }}
      >
        {confirm?.kind === 'leave' ? (
          <>
            <Row label='you' value={confirm.member.email} />
            <Row label='access' value='none' tone='error' />
          </>
        ) : confirm?.kind === 'owner' ? (
          <>
            <Row label='email' value={confirm.member.email} />
            <Row label='access' value='full' />
          </>
        ) : confirm ? (
          <span className='flex min-w-0 items-center gap-2 py-1'>
            <Avatar
              name={confirm.member.name?.trim() || avatarName(confirm.member)}
              src={confirm.member.avatarUrl || undefined}
              size={20}
            />
            <PersonName
              name={confirm.member.name}
              username={confirm.member.publicUsername}
              fallback={confirm.member.email}
              short
            />
            <Text component='span' variant='label'>
              {roleWord(confirm.member.role)}
            </Text>
          </span>
        ) : null}
      </ConfirmationModal>
    </Section>
  );
}

/**
 * One open invite: email · status (`not delivered` / `expired` in red, else when it was sent) ·
 * `resend` (or `sent` after it) · the cross, which revokes at once. A refused resend leaves its
 * reason in the status cell.
 */
function InvitedRow({
  invite,
  editor,
  after,
  resending,
  onResend,
  onRevoke,
}: {
  invite: TeamInvite;
  editor: boolean;
  after?: { word: string; bad: boolean };
  resending: boolean;
  onResend: () => void;
  onRevoke: () => void;
}) {
  const sentNow = after && !after.bad;
  const status = after?.bad ? after : inviteStatus(invite);
  return (
    <div
      className={
        editor
          ? 'grid min-h-9 min-w-0 grid-cols-[minmax(0,1fr)_auto_4.75rem_1rem] items-center gap-3 border-hairline py-1 max-md:grid-cols-[minmax(0,1fr)_4.75rem_1rem] max-md:gap-x-2 max-md:gap-y-1 max-md:py-2 [&+&]:border-t'
          : 'grid min-h-9 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-hairline py-1 [&+&]:border-t'
      }
    >
      <span className={`flex min-w-0 items-center gap-2 ${editor ? 'max-md:col-span-3' : ''}`}>
        <span aria-hidden='true' className='w-5 flex-none max-md:hidden' />
        <span className='min-w-0 truncate'>{invite.email}</span>
      </span>
      <Text
        component='span'
        size='micro'
        variant={status.bad ? 'errorLabel' : 'label'}
        className='whitespace-nowrap'
        role={after?.bad ? 'alert' : undefined}
      >
        {status.word}
      </Text>
      {editor && (
        <>
          {sentNow ? (
            <Text
              component='span'
              size='micro'
              className='whitespace-nowrap text-center text-success'
              role='status'
            >
              sent
            </Text>
          ) : (
            <Button
              variant='secondary'
              type='button'
              className='h-[1.625rem] whitespace-nowrap px-3'
              disabled={resending}
              onClick={onResend}
            >
              resend
            </Button>
          )}
          <Close aria-label='revoke' onClick={onRevoke} />
        </>
      )}
    </div>
  );
}

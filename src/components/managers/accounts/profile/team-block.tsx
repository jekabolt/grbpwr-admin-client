import { adminService } from 'api/api';
import type { TeamRef } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { isLastOwner, me, roleWord } from 'components/workspace/model';
import { LeaveTeamLine } from 'components/workspace/leave-team-line';
import { DotsMenu } from 'components/workspace/person-parts';
import { usePeople } from 'components/workspace/use-people';
import { zoneWord } from 'components/workspace/zones';
import { TeamMark } from 'components/auth/logo-step';
import { goToUrl, rootUrl, teamUrl } from 'lib/host';
import { cn } from 'lib/utility';
import { useState } from 'react';
import { Button, ConfirmationModal, FoldCaret, Section } from 'ui';
import { SpecialtiesField } from '../components/specialties-field';
import { serverWord } from './model';
import { ActLine, Note } from './parts';

// The `teams` tab of variant C: every team of the person, one row each — mark, name, role, access.
// This address's team opens in place (specialties; ⋯ → `leave`); another team's row opens its
// own address, where its specialties and its `leave` are. On the main address every row is that.

// the kit's team square at the 20px of a row (as the header's switcher draws it)
const MARK =
  'flex size-5 flex-none [&>span]:size-full [&>span:has(img)]:p-0.75 [&_text]:text-[5px]';
const ROW = 'flex min-h-11 min-w-0 items-center gap-2 py-2 md:gap-3';
const WORD = 'min-w-16 flex-none text-labelColor';
const ACCESS = 'min-w-20 flex-none text-labelColor max-md:hidden';
// the row's end: ⋯ on this team, `open` on another; one width, so role and access line up
const END = 'flex w-10 flex-none justify-end';

function Mark({ team }: { team: TeamRef }) {
  return (
    <span className={MARK}>
      <TeamMark src={team.logoUrl || undefined} letter={team.name || team.slug} />
    </span>
  );
}

function CurrentTeam({
  team,
  handle,
  readOnly,
  lastAdmin,
}: {
  team: TeamRef;
  handle: string;
  readOnly: boolean;
  // The profile's own word (sole_owner_teams has this team): the same answer the delete dialog uses.
  lastAdmin: boolean;
}) {
  const people = usePeople();
  const { data: admins } = useAdmins();
  const [open, setOpen] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState('');

  const name = team.name || team.slug || '';
  const members = people.data?.members ?? [];
  const self = me(members);
  const last = lastAdmin || (!!self && isLastOwner(self, members));
  const owner = (self?.role ?? team.role) === 'owner';
  const access = self && !owner ? zoneWord(self, people.data?.sections ?? []) : '';
  const specialties = admins?.admins?.find((a) => a.username === handle)?.specialties;

  const leave = async () => {
    if (busy || last) return;
    setBusy(true);
    setRefused('');
    try {
      await adminService.LeaveTeam({});
      goToUrl(rootUrl('/'));
    } catch (e) {
      setRefused(serverWord(errMessage(e)));
      setBusy(false);
    }
  };

  const close = () => {
    setLeaving(false);
    setRefused('');
  };

  return (
    <div className='[&+&]:border-t [&+&]:border-hairline'>
      <div className={ROW}>
        <Button
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='group min-w-0 flex-1 text-left'
        >
          <span className='flex min-w-0 items-center gap-2'>
            <Mark team={team} />
            <span
              className={cn(
                'min-w-0 truncate underline-offset-2 group-hover:underline',
                open && 'underline',
              )}
            >
              {name}
            </span>
            <FoldCaret open={open} className='text-labelColor group-hover:text-textColor' />
          </span>
        </Button>
        <span className={WORD}>
          {roleWord(self?.role ?? team.role)}
          {last && ' · last admin'}
        </span>
        <span className={ACCESS}>{access}</span>
        <span className={END}>
          {open && (
            <DotsMenu
              title={name}
              plainTitle
              items={[
                { label: 'leave', disabled: last || !self, onSelect: () => setLeaving(true) },
              ]}
            />
          )}
        </span>
      </div>
      {open && (
        <div className='pb-2.5 pl-7 max-md:pl-0'>
          <ActLine
            label='specialties'
            kind='top'
            value={
              <SpecialtiesField
                line
                username={handle}
                specialties={specialties}
                editable={!!handle && !readOnly}
              />
            }
          />
        </div>
      )}
      <ConfirmationModal
        open={leaving}
        onOpenChange={(o) => (o ? setLeaving(true) : close())}
        onCancel={close}
        onConfirm={() => void leave()}
        title={`leave ${name}`}
        confirmLabel='leave'
        confirmDisabled={busy || last}
        closeOnConfirm={false}
        width='sm'
        lowercase
        sheet
        footerHint={refused ? <Note bad>{refused}</Note> : undefined}
      >
        {self && <LeaveTeamLine teamName={name} word={access || roleWord(self.role)} />}
      </ConfirmationModal>
    </div>
  );
}

function OtherTeam({ team }: { team: TeamRef }) {
  return (
    <div className={cn(ROW, '[&+&]:border-t [&+&]:border-hairline')}>
      <span className='flex min-w-0 flex-1 items-center gap-2'>
        <Mark team={team} />
        <span className='min-w-0 truncate'>{team.name || team.slug}</span>
      </span>
      <span className={WORD}>{roleWord(team.role)}</span>
      <span className={ACCESS} />
      <span className={END}>
        <Button variant='underline' onClick={() => goToUrl(teamUrl(team.slug ?? ''))}>
          open
        </Button>
      </span>
    </div>
  );
}

export function ProfileTeams({
  teams,
  current,
  currentName,
  handle,
  readOnly,
  lastAdmin,
}: {
  teams: TeamRef[];
  /** this address's team; empty on the main address */
  current: string;
  currentName: string;
  handle: string;
  readOnly: boolean;
  lastAdmin: boolean;
}) {
  const listed = teams.filter((t) => t.slug);
  const rows =
    current && !listed.some((t) => t.slug === current)
      ? [{ slug: current, name: currentName } as TeamRef, ...listed]
      : listed;
  return (
    <Section>
      <div className='flex flex-col'>
        {rows.map((t) =>
          t.slug === current ? (
            <CurrentTeam
              key={t.slug}
              team={{ ...t, name: currentName || t.name }}
              handle={handle}
              readOnly={readOnly}
              lastAdmin={lastAdmin}
            />
          ) : (
            <OtherTeam key={t.slug} team={t} />
          ),
        )}
      </div>
    </Section>
  );
}

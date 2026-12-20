import { adminService } from 'api/api';
import type { TeamRef } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { isLastOwner, me, roleWord } from 'components/workspace/model';
import { LeaveTeamLine } from 'components/workspace/leave-team-line';
import { DotsMenu } from 'components/workspace/person-parts';
import { usePeople } from 'components/workspace/use-people';
import { zoneWord } from 'components/workspace/zones';
import { goToUrl, rootUrl, teamUrl } from 'lib/host';
import { useState } from 'react';
import { Button, ConfirmationModal, Section } from 'ui';
import { SpecialtiesField } from '../components/specialties-field';
import { serverWord } from './model';
import { ActLine, Note, Quiet } from './parts';

// The team half of variant A: this team's block (role, access, specialties; ⋯ → `leave`) and
// `other teams`, quiet lines that open their own address (the header's switcher stays the switch).

export function ProfileTeam({
  name,
  handle,
  readOnly,
  lastAdmin,
}: {
  name: string;
  handle: string;
  readOnly: boolean;
  // The profile's own word (sole_owner_teams has this team): the same answer the delete dialog uses.
  lastAdmin: boolean;
}) {
  const people = usePeople();
  const { data: admins } = useAdmins();
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState('');

  const members = people.data?.members ?? [];
  const self = me(members);
  const last = lastAdmin || (!!self && isLastOwner(self, members));
  const owner = self?.role === 'owner';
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
    <Section
      title={name}
      headerClassName='[&_h3]:normal-case'
      action={
        <DotsMenu
          title={name}
          plainTitle
          items={[{ label: 'leave', disabled: last || !self, onSelect: () => setLeaving(true) }]}
        />
      }
    >
      <div className='flex flex-col'>
        <ActLine
          label='role'
          value={
            <span>
              {roleWord(self?.role)}
              {last && <Quiet> · last admin</Quiet>}
            </span>
          }
        />
        {self && !owner && (
          <ActLine
            label='access'
            value={<Quiet>{zoneWord(self, people.data?.sections ?? [])}</Quiet>}
          />
        )}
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
        {self && (
          <LeaveTeamLine teamName={name} word={zoneWord(self, people.data?.sections ?? [])} />
        )}
      </ConfirmationModal>
    </Section>
  );
}

export function OtherTeams({ teams, current }: { teams: TeamRef[]; current: string }) {
  const others = teams.filter((t) => t.slug && t.slug !== current);
  if (!others.length) return null;
  return (
    <Section title='other teams' headerClassName='[&_h3]:normal-case'>
      <div className='flex flex-col'>
        {others.map((t) => (
          <ActLine
            key={t.slug}
            kind='device'
            label={t.name || t.slug}
            value={<Quiet>{roleWord(t.role)}</Quiet>}
            actions={
              <Button variant='underline' onClick={() => goToUrl(teamUrl(t.slug ?? ''))}>
                open
              </Button>
            }
          />
        ))}
      </div>
    </Section>
  );
}

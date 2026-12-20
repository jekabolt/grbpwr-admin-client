import { useQueryClient } from '@tanstack/react-query';
import { clearAuthToken } from 'api/auth-headers';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { ROUTES } from 'constants/routes';
import { currentHost } from 'lib/host';
import { useWorkspace } from 'lib/workspace/use-workspace';
import type { MyProfile as MyProfileData } from 'api/proto-http/auth';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GroupLabel, Loader, Section, SectionStack, Text } from 'ui';
import { SpecialtiesField } from './components/specialties-field';
import { ProfileDelete } from './profile/delete-block';
import { ProfileIdentity } from './profile/identity-block';
import { useMyProfile } from './profile/parts';
import { ProfileSessions } from './profile/sessions-block';
import { ProfileSignIn } from './profile/sign-in-block';
import { OtherTeams, ProfileTeam } from './profile/team-block';
import { accountsKeys } from './utils/hooks';
import { usePermissions } from './utils/permissions';

/**
 * «My profile», variant A (accounts-flow P, mockup CcJEhgKN1DoB8YUxurdUiw): two parts from 1100px
 * — the account (profile, sign in, devices; the same on every team) and this team (role, access,
 * specialties, ⋯ leave; other teams). On the main address it is the account part alone. A quiet
 * `delete account` under both. It reads and writes only the person's own account.
 *
 * With teams mode off (grbpwr today) GetMyProfile is Unimplemented: the screen keeps the old
 * profile, specialties only.
 */
/** The account part and the quiet `delete account`, the same on a team host and on the root. */
function AccountPart({
  profile: p,
  handle,
  host,
  team,
  onOut,
}: {
  profile: MyProfileData;
  handle: string;
  host: string;
  team?: ReactNode;
  onOut: () => void;
}) {
  const [mailOpen, setMailOpen] = useState(false);
  const account = (
    <div className='flex min-w-0 flex-col gap-6'>
      <ProfileIdentity profile={p} handle={handle} mailOpen={mailOpen} onMailOpen={setMailOpen} />
      <ProfileSignIn profile={p} />
      <ProfileSessions onSignedOut={onOut} />
    </div>
  );
  return (
    <SectionStack className='pb-16'>
      <div className='flex flex-wrap items-baseline gap-x-3 gap-y-1'>
        <Text component='h1' size='large'>
          my profile
        </Text>
        <Text component='span' variant='label'>
          {host}
        </Text>
      </div>
      <div className='@container'>
        {team ? (
          <div className='flex flex-col gap-6 @[68.75rem]:grid @[68.75rem]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @[68.75rem]:items-start'>
            {account}
            <div className='flex min-w-0 flex-col gap-6'>{team}</div>
          </div>
        ) : (
          <div className='max-w-[42.5rem]'>{account}</div>
        )}
      </div>
      <ProfileDelete
        profile={{ ...p, publicUsername: p.publicUsername || handle }}
        onDeleted={onOut}
        onAddEmail={() => {
          setMailOpen(true);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    </SectionStack>
  );
}

/** The profile on the main address (`/me`): the account part alone; no team call is made here. */
export function RootProfile({ onOut }: { onOut: () => void }) {
  const profile = useMyProfile();
  if (profile.isLoading) return <Loader />;
  const p = profile.data?.profile;
  if (!p) return null;
  return (
    <AccountPart
      profile={p}
      handle={p.publicUsername ?? ''}
      host={currentHost().base}
      onOut={onOut}
    />
  );
}

export function MyProfile() {
  const { account, isLoading } = usePermissions();
  const { data: adminsData } = useAdmins();
  const { readOnly, slug, name: teamName } = useWorkspace();
  const profile = useMyProfile();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const handle = account?.username ?? '';

  const leave = () => {
    clearAuthToken();
    qc.removeQueries({ queryKey: accountsKeys.all });
    qc.removeQueries({ queryKey: ['myProfile'] });
    qc.removeQueries({ queryKey: ['mySessions'] });
    navigate(ROUTES.login, { replace: true });
  };

  if (isLoading || profile.isLoading) return <Loader />;

  const p = profile.data?.profile;
  if (!p) {
    const mySpecialties = handle
      ? adminsData?.admins?.find((a) => a.username === handle)?.specialties
      : undefined;
    return (
      <SectionStack className='pb-16'>
        <Section title={`my profile · ${handle || '—'}`}>
          <GroupLabel flush>specialties</GroupLabel>
          <SpecialtiesField username={handle} specialties={mySpecialties} editable={!!handle} />
        </Section>
      </SectionStack>
    );
  }

  const host = slug ? `${slug}.${currentHost().base}` : currentHost().base;
  return (
    <AccountPart
      profile={p}
      handle={handle}
      host={host}
      onOut={leave}
      team={
        slug ? (
          <>
            <ProfileTeam
              name={teamName || slug}
              handle={handle}
              readOnly={readOnly}
              lastAdmin={(p.soleOwnerTeams ?? []).some((t) => t.slug === slug)}
            />
            <OtherTeams teams={p.teams ?? []} current={slug} />
          </>
        ) : undefined
      }
    />
  );
}

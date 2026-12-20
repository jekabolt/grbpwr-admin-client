import { useQueryClient } from '@tanstack/react-query';
import { clearAuthToken } from 'api/auth-headers';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { ROUTES } from 'constants/routes';
import { currentHost } from 'lib/host';
import { cn } from 'lib/utility';
import { useWorkspace } from 'lib/workspace/use-workspace';
import type { MyProfile as MyProfileData } from 'api/proto-http/auth';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  GroupLabel,
  Loader,
  Section,
  SectionStack,
  Text,
  ViewSwitch,
  type ViewSwitchOption,
} from 'ui';
import { SpecialtiesField } from './components/specialties-field';
import { ProfileDelete } from './profile/delete-block';
import { ProfileIdentity } from './profile/identity-block';
import { useMyProfile } from './profile/parts';
import { ProfileSessions } from './profile/sessions-block';
import { ProfileSignIn } from './profile/sign-in-block';
import { ProfileTeams } from './profile/team-block';
import { accountsKeys } from './utils/hooks';
import { usePermissions } from './utils/permissions';

type Tab = 'profile' | 'sign in' | 'devices' | 'teams';
const TABS: ViewSwitchOption<Tab>[] = (['profile', 'sign in', 'devices', 'teams'] as const).map(
  (t) => ({ value: t, label: t }),
);

// The mockup's tab strip: a white band the width of the column, the tabs sized to their words on
// a screen and sharing it equally on a phone; words in body size, lowercase.
const TAB_STRIP = cn(
  'flex w-full',
  '[&>[role=radio]]:h-[1.875rem] [&>[role=radio]]:justify-center [&>[role=radio]]:px-3',
  '[&>[role=radio]]:text-textBaseSize [&>[role=radio]]:normal-case [&>[role=radio]]:tracking-normal',
  "after:-ml-px after:flex-1 after:border after:border-borderColor after:bg-bgColor after:content-['']",
  'max-md:after:hidden max-md:[&>[role=radio]]:h-10 max-md:[&>[role=radio]]:flex-1',
);

/**
 * «My profile», variant C (accounts-flow P, mockup CcJEhgKN1DoB8YUxurdUiw): four tabs over one
 * column — profile (with the quiet `delete account` under it), sign in, devices, teams (every team
 * of the person; this address's team opens in place). The same on a team host and on the main
 * address, where no team opens in place. It reads and writes only the person's own account.
 *
 * With teams mode off (grbpwr today) GetMyProfile is Unimplemented: the screen keeps the old
 * profile, specialties only.
 */
function ProfileTabs({
  profile: p,
  handle,
  host,
  team,
  onOut,
}: {
  profile: MyProfileData;
  handle: string;
  host: string;
  team?: { slug: string; name: string; readOnly: boolean };
  onOut: () => void;
}) {
  const [tab, setTab] = useState<Tab>('profile');
  const [mailOpen, setMailOpen] = useState(false);
  return (
    <SectionStack className='pb-16'>
      <div className='flex flex-wrap items-baseline gap-x-3 gap-y-1.5 border-b border-borderColor pb-3'>
        <Text component='h1' size='large'>
          my profile
        </Text>
        <Text component='span' variant='label' className='ml-auto break-all'>
          {team ? (
            <>
              <span className='text-textColor'>{team.slug}</span>
              {host.slice(team.slug.length)}
            </>
          ) : (
            host
          )}
        </Text>
      </div>
      <div className='mx-auto flex w-full max-w-[51.25rem] flex-col gap-3'>
        <ViewSwitch
          label='profile tabs'
          value={tab}
          options={TABS}
          onChange={setTab}
          className={TAB_STRIP}
        />
        {/* kept mounted on the other tabs: a write refused while away is under its field on return */}
        <div className={cn('flex flex-col gap-3', tab !== 'profile' && 'hidden')}>
          <>
            <ProfileIdentity
              profile={p}
              handle={handle}
              mailOpen={mailOpen}
              onMailOpen={setMailOpen}
            />
            <ProfileDelete
              profile={{ ...p, publicUsername: p.publicUsername || handle }}
              onDeleted={onOut}
              onAddEmail={() => {
                setMailOpen(true);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </>
        </div>
        {tab === 'sign in' && <ProfileSignIn profile={p} />}
        {tab === 'devices' && <ProfileSessions onSignedOut={onOut} />}
        {tab === 'teams' && (
          <ProfileTeams
            teams={p.teams ?? []}
            current={team?.slug ?? ''}
            currentName={team?.name ?? ''}
            handle={handle}
            readOnly={team?.readOnly ?? true}
            lastAdmin={!!team && (p.soleOwnerTeams ?? []).some((t) => t.slug === team.slug)}
          />
        )}
      </div>
    </SectionStack>
  );
}

/** The profile on the main address (`/me`): no team opens in place; no team call is made here. */
export function RootProfile({ onOut }: { onOut: () => void }) {
  const profile = useMyProfile();
  if (profile.isLoading) return <Loader />;
  const p = profile.data?.profile;
  if (!p) return null;
  return (
    <ProfileTabs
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
    <ProfileTabs
      profile={p}
      handle={handle}
      host={host}
      onOut={leave}
      team={slug ? { slug, name: teamName || slug, readOnly } : undefined}
    />
  );
}

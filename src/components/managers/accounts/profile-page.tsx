import { forgetDevice } from 'api/auth-headers';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { cn } from 'lib/utility';
import { useWorkspace } from 'lib/workspace/use-workspace';
import type { MyProfile as MyProfileData } from 'api/proto-http/auth';
import { useState } from 'react';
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
import { usePermissions } from './utils/permissions';

type Tab = 'profile' | 'devices' | 'teams';
const TABS: ViewSwitchOption<Tab>[] = (['profile', 'devices', 'teams'] as const).map((t) => ({
  value: t,
  label: t,
}));

/**
 * Profile includes identity and sign-in settings on both team and root addresses.
 * Devices and teams have their own tabs.
 *
 * With teams mode off (grbpwr today) GetMyProfile is Unimplemented: the screen keeps the old
 * profile, specialties only.
 */
function ProfileTabs({
  profile: p,
  handle,
  team,
  onOut,
}: {
  profile: MyProfileData;
  handle: string;
  team?: { slug: string; name: string; readOnly: boolean };
  onOut: () => void;
}) {
  const [tab, setTab] = useState<Tab>('profile');
  const [mailOpen, setMailOpen] = useState(false);
  return (
    <div className='mx-auto flex w-full max-w-[51.25rem] flex-col gap-3 pb-16'>
      <header className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
        <Text component='h1' className={cn('font-bold', team && 'max-lg:sr-only')}>
          my profile
        </Text>
        <ViewSwitch
          label='profile tabs'
          value={tab}
          options={TABS}
          columns={3}
          onChange={setTab}
          className={cn(
            'w-full [&>[role=radio]]:h-11 [&>[role=radio]]:justify-center',
            '[&>[role=radio]]:text-textBaseSize [&>[role=radio]]:normal-case [&>[role=radio]]:tracking-normal',
            'lg:w-72 lg:[&>[role=radio]]:h-8',
            !team && 'sm:w-72',
          )}
        />
      </header>
      {/* kept mounted on the other tabs: a write refused while away is under its field on return */}
      <div className={cn('flex flex-col gap-3', tab !== 'profile' && 'hidden')}>
        <ProfileIdentity profile={p} handle={handle} mailOpen={mailOpen} onMailOpen={setMailOpen}>
          {/* Leave no password draft behind when switching tabs. */}
          {tab === 'profile' && <ProfileSignIn profile={p} />}
        </ProfileIdentity>
        <ProfileDelete
          profile={{ ...p, publicUsername: p.publicUsername || handle }}
          onDeleted={onOut}
          onAddEmail={() => {
            setMailOpen(true);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      </div>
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
  );
}

/** The profile on the main address (`/me`): no team opens in place; no team call is made here. */
export function RootProfile({ onOut }: { onOut: () => void }) {
  const profile = useMyProfile();
  if (profile.isLoading) return <Loader />;
  const p = profile.data?.profile;
  if (!p) return null;
  return <ProfileTabs profile={p} handle={p.publicUsername ?? ''} onOut={onOut} />;
}

export function MyProfile() {
  const { account, isLoading } = usePermissions();
  const { data: adminsData } = useAdmins();
  const { readOnly, slug, name: teamName } = useWorkspace();
  const profile = useMyProfile();

  const handle = account?.username ?? '';

  const leave = () => {
    forgetDevice();
    window.location.replace('/login');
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

  return (
    <ProfileTabs
      profile={p}
      handle={handle}
      onOut={leave}
      team={slug ? { slug, name: teamName || slug, readOnly } : undefined}
    />
  );
}

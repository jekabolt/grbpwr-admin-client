import { forgetDevice } from 'api/auth-headers';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { cn } from 'lib/utility';
import { useWorkspace } from 'lib/workspace/use-workspace';
import type { MyProfile as MyProfileData } from 'api/proto-http/auth';
import { type MouseEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button, GroupLabel, Loader, Section, SectionStack, Text } from 'ui';
import { SpecialtiesField } from './components/specialties-field';
import { ProfileDelete } from './profile/delete-block';
import { ProfileFold } from './profile/fold';
import { ProfileIdentity } from './profile/identity-block';
import { useMyProfile } from './profile/parts';
import { ProfileSessions } from './profile/sessions-block';
import { ProfileSignIn } from './profile/sign-in-block';
import { ProfileTeams } from './profile/team-block';
import { usePermissions } from './utils/permissions';

const SECTIONS = ['profile', 'devices', 'teams'] as const;
type ProfileSection = (typeof SECTIONS)[number];

function ProfileSections({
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
  const [active, setActive] = useState<ProfileSection | null>('profile');
  const [mailOpen, setMailOpen] = useState(false);
  const id = useId();
  const clicked = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    // Closing a long form above the tapped heading can move it behind the floating bar.
    const button = clicked.current;
    clicked.current = null;
    if (!button || window.scrollY <= 0) return;
    const reveal = () => {
      if (button.getBoundingClientRect().top < 72) {
        button.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    };
    reveal();
    const sheet = button.closest('[role=group]')!;
    const observer = new ResizeObserver(reveal);
    observer.observe(sheet);
    const closing = Array.from(sheet.querySelectorAll('.profile-fold[inert]')).flatMap((fold) =>
      fold.getAnimations().map((transition) => transition.finished),
    );
    void Promise.allSettled(closing).then(() => observer.disconnect());
    return () => observer.disconnect();
  }, [active]);

  return (
    <div className='profile-sections mx-auto flex w-full max-w-[51.25rem] flex-col pb-16'>
      <Text component='h1' className='sr-only'>
        my profile
      </Text>
      <div
        role='group'
        aria-label='profile sections'
        className='divide-y divide-borderColor border border-borderColor bg-bgColor'
      >
        {SECTIONS.map((section) => {
          const open = active === section;
          const panel = id + '-' + section;
          return (
            <section key={section}>
              <h2>
                <Button
                  type='button'
                  id={panel + '-heading'}
                  aria-controls={panel}
                  aria-expanded={open}
                  className={cn(
                    'ui-menu-row flex min-h-13 py-2 w-full scroll-mt-20 cursor-pointer items-center justify-between px-5 hover:bg-pageBg max-[22rem]:px-4 sm:px-6',
                    'press:!translate-y-0 press:!bg-pageBg press:!text-textColor motion-safe:transition-colors motion-safe:duration-150 [-webkit-tap-highlight-color:transparent]',
                    open && 'font-bold',
                  )}
                  onClick={(event: MouseEvent<HTMLButtonElement>) => {
                    clicked.current = event.currentTarget;
                    setActive(open ? null : section);
                  }}
                >
                  <span className='uppercase'>{section}</span>
                  <span
                    aria-hidden
                    className='profile-fold-mark -mr-3 grid w-11 place-items-center text-reading leading-none md:mr-0 md:w-[1.625rem]'
                  />
                </Button>
              </h2>
              <ProfileFold
                id={panel}
                open={open}
                keepMounted={section === 'profile'}
                bodyClassName={section === 'profile' ? 'pb-5 sm:pb-6' : 'pb-2'}
              >
                {/* Preserve autosave errors and the avatar selection, but clear password drafts. */}
                {section === 'profile' && (
                  <ProfileIdentity
                    active={open}
                    profile={p}
                    handle={handle}
                    mailOpen={mailOpen}
                    onMailOpen={setMailOpen}
                  >
                    {open && <ProfileSignIn profile={p} />}
                  </ProfileIdentity>
                )}
                {section === 'devices' && <ProfileSessions onSignedOut={onOut} />}
                {section === 'teams' && (
                  <ProfileTeams
                    teams={p.teams ?? []}
                    current={team?.slug ?? ''}
                    currentName={team?.name ?? ''}
                    handle={handle}
                    readOnly={team?.readOnly ?? true}
                    lastAdmin={!!team && (p.soleOwnerTeams ?? []).some((t) => t.slug === team.slug)}
                  />
                )}
              </ProfileFold>
            </section>
          );
        })}
      </div>
      <ProfileFold open={active === 'profile'} bodyClassName='pt-3'>
        <ProfileDelete
          profile={{ ...p, publicUsername: p.publicUsername || handle }}
          onDeleted={onOut}
          onAddEmail={() => {
            setMailOpen(true);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      </ProfileFold>
    </div>
  );
}

/** The profile on the main address (`/me`): no team opens in place; no team call is made here. */
export function RootProfile({ onOut }: { onOut: () => void }) {
  const profile = useMyProfile();
  if (profile.isLoading) return <Loader />;
  const p = profile.data?.profile;
  if (!p) return null;
  return <ProfileSections profile={p} handle={p.publicUsername ?? ''} onOut={onOut} />;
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
    <ProfileSections
      profile={p}
      handle={handle}
      onOut={leave}
      team={slug ? { slug, name: teamName || slug, readOnly } : undefined}
    />
  );
}

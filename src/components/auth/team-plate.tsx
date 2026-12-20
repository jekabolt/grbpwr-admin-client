import { authService } from 'api/api';
import { currentHost, rootUrl } from 'lib/host';
import { type ReactNode, useEffect, useState } from 'react';
import { Section, Text } from 'ui';

import { TeamMark, useTeamLogo } from './logo-step';
import { AuthSheet } from './sheet';

// The team's sheets (mockup «same sheet», 19.12): the invite, the join link and the log-in on the
// team's address share one plate — the team's square (its logo, or its first letter) and its name.
// The phone: one line above the form.

/**
 * Google on the team log-in and on the join link: off until the server takes it (lane S4 — sign-in
 * from a team's address, the `join_link` target). Both buttons are in place; flip this to turn them on.
 */
export const TEAM_GOOGLE = false as boolean;

/**
 * The team plate: the square and the name, centred in the plate beside the form. `name` — the
 * team's name; empty: its address (the server gives no name); `undefined`: not known yet (loading).
 */
export function TeamPlate({ name, slug: of }: { name?: string; slug?: string }) {
  const slug = of ?? currentHost().slug;
  const logo = useTeamLogo(slug);
  const word = name === undefined ? '' : name || currentHost().base + '/' + slug;
  return (
    <Section className='flex min-w-0 items-center gap-3 space-y-0 px-block py-3 sm:flex-col sm:justify-center sm:py-block sm:text-center'>
      <TeamMark
        src={logo ?? undefined}
        letter={logo === null && word ? word : undefined}
        size='sheet'
      />
      <Text component='span' className='min-w-0 break-words font-bold'>
        {word || '\u00a0'}
      </Text>
    </Section>
  );
}

/**
 * The team's name from its public card (the logo's rule: no sign-in). `undefined` while it loads,
 * `''` when the server gives none (an older server, a refusal): the plate shows the address then.
 */
export function useTeamName(slug: string): string | undefined {
  const [name, setName] = useState<{ slug: string; name: string }>();
  useEffect(() => {
    if (!slug) return;
    let live = true;
    authService
      .GetTeamCard({ slug })
      .then((r) => live && setName({ slug, name: r.name ?? '' }))
      .catch(() => live && setName({ slug, name: '' }));
    return () => {
      live = false;
    };
  }, [slug]);
  if (!slug) return '';
  return name?.slug === slug ? name.name : undefined;
}

/**
 * The plate beside one form. The form keeps its own height (a short form beside a tall plate);
 * the phone stacks the foot: the action first, the link or the consent under it.
 */
export function TeamSheet({
  name,
  slug,
  children,
}: {
  name?: string;
  /** the team's address: by default this host's (the site's own page names the team it shows) */
  slug?: string;
  children: ReactNode;
}) {
  return (
    <AuthSheet side={<TeamPlate name={name} slug={slug} />}>
      <div className='min-w-0 max-sm:[&_.lk-sheet-foot]:flex-col-reverse max-sm:[&_.lk-sheet-foot]:items-stretch'>
        {children}
      </div>
    </AuthSheet>
  );
}

/** `forgot password` on a team's address: the reset lives on the root and comes back here. */
export function teamResetUrl(slug: string, login: string): string {
  const email = login.includes('@') ? `&email=${encodeURIComponent(login)}` : '';
  return rootUrl(`/reset#team=${encodeURIComponent(slug)}${email}`);
}

/**
 * Another host's page in a new tab, so a page read once (an invite, a join link) stays open.
 * A dev build that pretends to be a host keeps its own origin (as `goToUrl`).
 */
export function openTab(url: string): void {
  const u = new URL(url);
  const here = import.meta.env.DEV && import.meta.env.VITE_DEV_HOST;
  window.open(here ? `${window.location.origin}${u.pathname}${u.hash}` : u.href, '_blank');
}

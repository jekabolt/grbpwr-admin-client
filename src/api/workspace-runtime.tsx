import { useEffect, useState } from 'react';
import { currentRouting, safeNext } from 'lib/host';
import { isWorkspaceAddress } from 'constants/workspace-slug';
import { Loader, Placeholder, Section } from 'ui';
import { rememberRootNext } from 'components/auth/root-next';
import { authService } from './api';
import {
  deviceGeneration,
  pageRootToken,
  pageMatchesStorage,
  readToken,
  writeWorkspaceToken,
} from './auth-headers';
import { checkSession, endAccount, leave, pageLeaving } from './session';

type Outcome = 'loading' | 'no access' | 'awaiting approval' | 'preparing' | 'try again';

let pending: Promise<Outcome> | undefined;
export function enterWorkspace(): Promise<Outcome> {
  if (!pending)
    pending = enter().finally(() => {
      pending = undefined;
    });
  return pending;
}

async function enter(): Promise<Outcome> {
  const { host, pathname } = currentRouting();
  if (host.kind !== 'team') return 'no access';
  if (!pageMatchesStorage() || pageLeaving.aborted) {
    leave();
    return 'loading';
  }
  const { search, hash } = window.location;
  if (!pageRootToken()) {
    rememberRootNext(safeNext(window.location.pathname + search + hash));
    window.location.replace('/login');
    return 'loading';
  }
  const started = deviceGeneration();
  const previous = readToken({ team: host.slug });
  try {
    const response = await authService.EnterWorkspace({ teamSlug: host.slug });
    const slug = response.team?.slug;
    if (!slug || !isWorkspaceAddress(slug) || !response.token) return 'try again';
    if (pageLeaving.aborted || !pageMatchesStorage()) {
      leave();
      return 'loading';
    }
    const canonical = slug !== host.slug;
    if (!canonical || !readToken({ team: slug })) {
      if (!writeWorkspaceToken(slug, response.token, started, canonical ? null : previous)) {
        if (!pageMatchesStorage()) leave();
        return 'try again';
      }
    }
    if (canonical) window.location.replace('/' + slug + pathname + search + hash);
    else if (previous) leave();
    else checkSession();
    return 'loading';
  } catch (error) {
    const { status, message } = error as { status?: number; message?: string };
    if (status === 401) {
      endAccount();
      return 'loading';
    }
    if (status === 403) return 'no access';
    if (message === 'team_awaiting_approval') return 'awaiting approval';
    if (status === 503) return 'preparing';
    return 'try again';
  }
}

export function WorkspaceEntry() {
  const [outcome, setOutcome] = useState<Outcome>('loading');
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      const result = await enterWorkspace();
      if (!active || pageLeaving.aborted) return;
      setOutcome(result);
      if (result === 'preparing') timer = setTimeout(run, 5000);
    };
    void run();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  if (outcome === 'loading') return <Loader />;
  return (
    <Section>
      <Placeholder label={outcome} className='h-80' />
    </Section>
  );
}

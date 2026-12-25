import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authService, signOutDevice } from 'api/api';
import { deviceGeneration, readAuthToken, writeAuthToken } from 'api/auth-headers';
import type { ListMyTeamsResponse } from 'api/proto-http/auth';
import { isTokenExpired } from 'components/login/protectedRoute';
import { EntryPage } from 'components/public-site/entry-page';
import { goToUrl, teamUrl } from 'lib/host';
import { type ChangeEvent, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Button, Loader, Section } from 'ui';

import { AddressField, useSlugCheck } from './address';
import { clearHash, errMessage, errStatus } from './api-error';
import { takeProviderStart } from './handshake';
import { keptRoot } from './verify';
import { cancelPath, lastTeam, destination } from './last-team';
import { isBadLogo, type PickedLogo } from './logo';
import { LogoStep } from './logo-step';
import { useGuest, WorkspaceMascot } from './password-mascot';
import { invitePath } from './root-next';
import { WORKSPACE_PRESS, WorkspaceRows } from './workspace-rows';
import { oauthErrorWord, parseOAuthFragment } from './oauth';
import {
  AgreeRow,
  AuthSheet,
  RootSide,
  SheetFoot,
  SheetForm,
  SheetInput,
  SheetLink,
  SheetRow,
  SheetSubmit,
} from './sheet';
import { createError } from './signup';
import { slugify } from './slug';
import { useBrandDraft } from './use-brand-draft';

export const MY_TEAMS_KEY = ['auth', 'my-teams'] as const;

/** What a signed-in root page does when its token is gone: `log in` again. */
export interface RootSession {
  /** Sign out locally (token cleared); `to` is where to land. */
  out: (to: '/' | '/login') => void;
}

/** A 401 from any root call ends the session. */
function useRootErrors(session: RootSession) {
  return (e: unknown): boolean => {
    if (errStatus(e) !== 401) return false;
    session.out('/login');
    return true;
  };
}

function useMyTeams(session: RootSession, watch = false) {
  const ended = useRootErrors(session);
  const q = useQuery({
    queryKey: MY_TEAMS_KEY,
    queryFn: () => authService.ListMyTeams({}),
    retry: false,
    staleTime: 0,
    // Refresh approval and provisioning states while the chooser is open.
    refetchInterval: (query) =>
      watch && query.state.data?.teams?.some((t) => t.awaitingApproval || !t.ready)
        ? 15_000
        : false,
  });
  useEffect(() => {
    if (q.error) ended(q.error);
  }, [q.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return q;
}

function useLogOut(session: RootSession) {
  return async () => {
    await signOutDevice();
    session.out('/');
  };
}

const choiceRow = 'flex min-h-11 w-full min-w-0 items-center gap-3 px-2 py-1 text-left';

export function MyTeams({ session }: { session: RootSession }) {
  const navigate = useNavigate();
  const logOut = useLogOut(session);
  const { data, isPending, isFetchedAfterMount, isError, refetch } = useMyTeams(session, true);
  const [opening, setOpening] = useState('');
  const created = useLocation().state?.created || '';
  const teams = data?.teams ?? [];
  const invites = data?.invites ?? [];
  // A return from a profile or invite can have a cached, outdated membership list.
  const loading = isPending || !isFetchedAfterMount;
  const straight = loading || isError ? '' : destination(teams, created, lastTeam());
  const waiting = teams.length === 1 && (teams[0].awaitingApproval || !teams[0].ready);
  useEffect(() => {
    document.title = 'workspaces | Lekalo Studio';
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    if (straight) goToUrl(teamUrl(straight), { replace: true });
  }, [straight]);

  if (straight || loading)
    return (
      <main className='min-h-dvh bg-pageBg'>
        <Loader />
      </main>
    );
  if (!isError && data?.canCreateTeam !== false && !teams.length && !invites.length)
    return <Navigate to='/new' replace />;

  return (
    <main className='grid min-h-dvh place-items-center bg-pageBg px-3 py-6'>
      <Section
        className='w-full min-w-0 max-w-sm'
        title='workspaces'
        headerClassName='[&_*]:normal-case'
      >
        <div aria-busy={!!opening} aria-live='polite'>
          {isError ? (
            <div className={choiceRow}>
              <span className='flex-1'>couldn’t load workspaces</span>
              <Button variant='underline' onClick={() => void refetch()}>
                retry
              </Button>
            </div>
          ) : (
            <>
              <WorkspaceRows
                teams={teams}
                invites={invites}
                className={choiceRow}
                details
                opening={opening}
                onOpen={(slug) => {
                  setOpening(slug);
                  goToUrl(teamUrl(slug), { replace: true });
                }}
                onInvite={(slug) => navigate(invitePath(slug))}
              />
              {waiting && (
                <p className='px-2 pb-2 text-labelColor'>
                  This workspace will open automatically when it’s ready.
                </p>
              )}
              {!teams.length && !invites.length && <p className={choiceRow}>no workspaces yet</p>}
              {data?.canCreateTeam !== false && (
                <Link to='/new' className={`${choiceRow} ${WORKSPACE_PRESS}`}>
                  <span aria-hidden className='w-5 text-center'>
                    +
                  </span>
                  new workspace
                </Link>
              )}
            </>
          )}
        </div>
        <div className='flex items-center justify-between gap-2 border-t border-hairline pt-2'>
          <Link
            to='/me'
            className={`flex min-h-11 min-w-0 flex-col justify-center px-2 ${WORKSPACE_PRESS}`}
          >
            <span>my profile</span>
            {data?.email && (
              <span className='truncate text-micro text-labelColor'>{data.email}</span>
            )}
          </Link>
          <Button
            variant='simpleReverse'
            className={`min-h-11 shrink-0 px-2 ${WORKSPACE_PRESS}`}
            onClick={() => void logOut()}
          >
            log out
          </Button>
        </div>
      </Section>
    </main>
  );
}

interface NewDraft {
  team: string;
  address: string;
  edited: boolean;
  agreed: boolean;
}

/**
 * `new team`: name + address (+ terms while the server needs them) → the logo step with the brand
 * fields → one CreateTeam.
 */
export function NewTeam({ session }: { session: RootSession }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const ended = useRootErrors(session);
  const logOut = useLogOut(session);
  const { data } = useMyTeams(session);
  const guest = useGuest();
  const [step, setStep] = useState<'form' | 'logo'>('form');
  const [draft, setDraft] = useState<NewDraft>({
    team: '',
    address: '',
    edited: false,
    agreed: false,
  });
  const [logo, setLogo] = useState<PickedLogo | null>(null);
  const [bad, setBad] = useState(false);
  const brand = useBrandDraft(draft.team);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const termsNeeded = !!data?.termsNeeded;
  const first = !!data && !data.teams?.length && !data.invites?.length;
  const accountAction = first ? (
    <SheetLink onClick={() => void logOut()}>log out</SheetLink>
  ) : undefined;
  const slug = draft.edited ? draft.address : slugify(draft.team);
  const check = useSlugCheck(slug, draft.team.trim());
  const set = (patch: Partial<NewDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const ready =
    check.status === 'free' && !!draft.team.trim() && (!termsNeeded || draft.agreed) && !!data;

  const search = useLocation().search;
  const send = async () => {
    if (busy) return;
    setError('');
    if (!brand.check()) {
      setError('check brand name');
      return;
    }
    setBusy(true);
    try {
      const r = await authService.CreateTeam({
        teamName: draft.team.trim(),
        teamSlug: slug,
        termsAccepted: termsNeeded ? draft.agreed : undefined,
        logo: logo?.base64,
        brand: brand.payload(),
      });
      const team = r.team;
      if (team) {
        queryClient.setQueryData<ListMyTeamsResponse>(MY_TEAMS_KEY, (prev) =>
          prev
            ? {
                ...prev,
                termsNeeded: false,
                teams: [...(prev.teams ?? []).filter((t) => t.slug !== team.slug), team],
              }
            : prev,
        );
      }
      void queryClient.invalidateQueries({ queryKey: MY_TEAMS_KEY });
      navigate('/', { replace: true, state: { created: team?.slug || slug } });
    } catch (e) {
      setBusy(false);
      if (ended(e)) return;
      const msg = errMessage(e);
      if (isBadLogo(msg)) setBad(true);
      else setError(brand.refused(msg) ? 'check brand name' : createError(e));
    }
  };

  if (step === 'logo')
    return (
      <EntryPage
        mode='new'
        title='workspace profile'
        mascot={<WorkspaceMascot guest={guest} />}
        onBack={() => {
          setError('');
          setStep('form');
        }}
      >
        <LogoStep
          logo={logo}
          onLogo={setLogo}
          bad={bad}
          onBad={setBad}
          brandName={brand.name}
          onBrandName={brand.set}
          invalid={brand.invalid}
          busy={busy}
          note={error}
          onSend={() => void send()}
        />
      </EntryPage>
    );

  return (
    <EntryPage mode='new' firstWorkspace={first} accountAction={accountAction}>
      <SheetForm
        note={error}
        onSubmit={() => {
          if (!ready) return;
          setError('');
          setStep('logo');
        }}
      >
        <SheetRow label='name' htmlFor='team'>
          <SheetInput
            name='team'
            value={draft.team}
            placeholder='ostra'
            autoComplete='organization'
            autoFocus
            invalid={!draft.edited && check.status === 'bad'}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ team: e.target.value })}
          />
        </SheetRow>
        <SheetRow label='address' htmlFor='address'>
          <AddressField check={check} onChange={(v) => set({ address: v, edited: true })} />
        </SheetRow>
        <SheetFoot
          left={
            termsNeeded ? (
              <AgreeRow checked={draft.agreed} onChange={(v) => set({ agreed: v })} />
            ) : (
              <SheetLink
                onClick={() => window.location.replace(first ? '/overview' : cancelPath(search))}
              >
                cancel
              </SheetLink>
            )
          }
        >
          <SheetSubmit disabled={!ready}>continue</SheetSubmit>
        </SheetFoot>
      </SheetForm>
    </EntryPage>
  );
}

type Exchanged =
  | { kind: 'list' }
  | { kind: 'enter'; url: string }
  | { kind: 'error'; note: string };

/** The code is single use: one exchange per page load, whatever React re-runs. */
let exchange: Promise<Exchanged> | null = null;

async function exchangeOnce(back: ReturnType<typeof parseOAuthFragment>): Promise<Exchanged> {
  const verifier = takeProviderStart();
  if (!back) return { kind: 'error', note: 'link expired' };
  if (!('code' in back)) return { kind: 'error', note: oauthErrorWord(back.error) };
  const stored = readAuthToken();
  if (!verifier)
    return isTokenExpired(stored) ? { kind: 'error', note: 'link expired' } : { kind: 'list' };
  try {
    const gen = deviceGeneration();
    const r = await authService.ExchangeSignInCode({ code: back.code, verifier });
    if (!r.token) return { kind: 'error', note: 'link expired' };
    const kept = keptRoot(stored, r.token);
    if (kept === 'other') return { kind: 'list' };
    if (kept === 'fresh') {
      // the device logged out while the code was on its way: no log in, the person signs in again
      if (!writeAuthToken(r.token, gen)) return { kind: 'list' };
    }
    const enter = r.enterTeamSlug;
    if (!enter) return { kind: 'list' };
    return { kind: 'enter', url: teamUrl(enter) };
  } catch {
    return { kind: 'error', note: 'link expired' };
  }
}

export function OAuthReturn({ onSignedIn }: { onSignedIn: () => void }) {
  const navigate = useNavigate();

  useEffect(() => {
    if (!exchange) {
      const back = parseOAuthFragment(window.location.hash);
      clearHash();
      exchange = exchangeOnce(back);
    }
    let live = true;
    void exchange.then((r) => {
      if (!live) return;
      exchange = null;
      if (r.kind === 'enter') goToUrl(r.url);
      else if (r.kind === 'list') onSignedIn();
      else navigate('/login', { replace: true, state: { note: r.note } });
    });
    return () => {
      live = false;
    };
  }, [navigate, onSignedIn]);

  return <RootWaiting />;
}

/** The root's `log in` sheet while a sign-in is landing or the tab is about to leave for a team. */
export function RootWaiting() {
  return (
    <AuthSheet side={<RootSide mode='login' />}>
      <SheetForm title='log in'>
        <div className='flex justify-center py-6'>
          <Loader />
        </div>
      </SheetForm>
    </AuthSheet>
  );
}

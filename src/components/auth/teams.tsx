import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authService, signOutDevice } from 'api/api';
import { deviceGeneration, readAuthToken, writeAuthToken } from 'api/auth-headers';
import type { ListMyTeamsResponse, TeamRef } from 'api/proto-http/auth';
import { isTokenExpired } from 'components/login/protectedRoute';
import { EntryPage } from 'components/public-site/entry-page';
import { goToUrl, teamUrl } from 'lib/host';
import { type ChangeEvent, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AddDoor, Loader, Text, Tile, Tiles } from 'ui';

import { AddressField, useSlugCheck } from './address';
import { clearHash, errMessage, errStatus, hashParamFrom } from './api-error';
import {
  bridgeNext,
  isFullSignIn,
  keptRoot,
  markLimitedRoot,
  rememberRootBack,
  rememberRootNext,
  rootBack,
} from './bridge';
import {
  COOKIES_REQUIRED,
  handoffTarget,
  isNoCookies,
  requireHandshake,
  takeHandshake,
  takeProviderStart,
} from './handshake';
import { lastTeam, markFreshSignIn, openableTeam, takeFreshSignIn } from './last-team';
import { isBadLogo, type PickedLogo } from './logo';
import { LogoStep, TeamMark } from './logo-step';
import { oauthErrorWord, parseOAuthFragment } from './oauth';
import {
  AccountSide,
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

// The signed-in root (fix mockup `teams · tiles`, `no team yet · list`, `new team · fixed`): the
// person's teams as tiles, each opened through the hand-off; the `new team` door; `log out` in
// the side. The root token stays (30 days, spec O §5).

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

function useMyTeams(session: RootSession, waiting = false) {
  const ended = useRootErrors(session);
  const q = useQuery({
    queryKey: MY_TEAMS_KEY,
    queryFn: () => authService.ListMyTeams({}),
    retry: false,
    staleTime: 0,
    // a team still being prepared turns openable on its own (sooner for the one just created)
    refetchInterval: (query) =>
      query.state.data?.teams?.some((t) => !t.awaitingApproval && !t.ready)
        ? waiting
          ? 5_000
          : 15_000
        : false,
  });
  useEffect(() => {
    if (q.error) ended(q.error);
  }, [q.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return q;
}

function useLogOut(session: RootSession) {
  const queryClient = useQueryClient();
  // `log out` is this device's, the same as a team's (api.ts signOutDevice)
  return async () => {
    await signOutDevice();
    queryClient.removeQueries({ queryKey: MY_TEAMS_KEY });
    session.out('/');
  };
}

/**
 * One team: its square, name, and role — or `awaiting approval` / `preparing` (its database is not
 * ready yet), greyed and not openable.
 */
function TeamTile({ team, busy, onOpen }: { team: TeamRef; busy: boolean; onOpen: () => void }) {
  const name = team.name || team.slug || '';
  const media = <TeamMark src={team.logoUrl || undefined} size='tile' />;
  if (team.awaitingApproval || !team.ready)
    return (
      <Tile
        lowercase
        media={media}
        name={
          <Text variant='label' component='span' className='block truncate'>
            {name}
          </Text>
        }
        sub={team.awaitingApproval ? 'awaiting approval' : 'preparing'}
        title={name}
      />
    );
  return (
    <Tile
      lowercase
      media={media}
      name={name}
      sub={team.role || undefined}
      title={name}
      onClick={busy ? undefined : onOpen}
    />
  );
}

export function MyTeams({ session }: { session: RootSession }) {
  const navigate = useNavigate();
  const ended = useRootErrors(session);
  const logOut = useLogOut(session);
  // the team created a moment ago (NewTeam): opened as soon as it is ready
  const location = useLocation();
  const [created, setCreated] = useState(() => {
    const s = location.state as { created?: unknown } | null;
    return typeof s?.created === 'string' ? s.created : '';
  });
  const { data, isPending } = useMyTeams(session, !!created);
  const [opening, setOpening] = useState('');
  const [note, setNote] = useState('');
  // a sign-in a moment ago goes straight to the last team (last-team.ts)
  const [auto, setAuto] = useState(takeFreshSignIn);
  const teams = data?.teams ?? [];
  const straight = auto && data ? openableTeam(teams, lastTeam()) : '';

  const open = async (slug: string) => {
    if (opening) return;
    setOpening(slug);
    setNote('');
    try {
      const hs = await requireHandshake();
      const r = await authService.IssueHandoff({ teamSlug: slug, challenge: hs.challenge });
      goToUrl(handoffTarget(slug, r, hs));
    } catch (e) {
      setOpening('');
      setAuto(false);
      if (isNoCookies(e)) setNote(COOKIES_REQUIRED);
      else if (!ended(e)) setNote('try again');
    }
  };
  useEffect(() => {
    if (straight) void open(straight);
  }, [straight]); // eslint-disable-line react-hooks/exhaustive-deps
  const awaited = created ? teams.find((t) => t.slug === created) : undefined;
  const createdNow = awaited
    ? awaited.awaitingApproval
      ? '!approval'
      : openableTeam(teams, created)
    : '';
  useEffect(() => {
    if (!createdNow || straight) return;
    // once: Back or a reload of the list does not open it again
    setCreated('');
    navigate('/', { replace: true, state: null });
    // awaiting approval: no wait, it stays a tile
    if (createdNow !== '!approval') void open(createdNow);
  }, [createdNow]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AuthSheet
      side={
        <AccountSide title='workspaces' email={data?.email ?? ''} onLogOut={() => void logOut()} />
      }
    >
      <SheetForm title='workspaces' note={note}>
        {isPending || straight ? (
          <div className='flex justify-center py-6'>
            <Loader />
          </div>
        ) : teams.length === 0 ? (
          <SheetFoot>
            <SheetSubmit onClick={() => navigate('/new')}>new workspace</SheetSubmit>
          </SheetFoot>
        ) : (
          <Tiles min={100} className='auto-rows-fr'>
            {teams.map((t) => (
              <TeamTile
                key={t.slug}
                team={t}
                busy={!!opening}
                onOpen={() => void open(t.slug ?? '')}
              />
            ))}
            <AddDoor shape='tile' lowercase className='h-full' onClick={() => navigate('/new')}>
              new workspace
            </AddDoor>
          </Tiles>
        )}
      </SheetForm>
    </AuthSheet>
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
  const [step, setStep] = useState<'form' | 'logo'>('form');
  const [draft, setDraft] = useState<NewDraft>({
    team: '',
    address: '',
    edited: false,
    agreed: false,
  });
  const [logo, setLogo] = useState<PickedLogo | null>(null);
  const [bad, setBad] = useState(false);
  const brand = useBrandDraft();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const termsNeeded = !!data?.termsNeeded;
  const first = !!data && (data.teams ?? []).length === 0;
  const slug = draft.edited ? draft.address : slugify(draft.team);
  const check = useSlugCheck(slug, draft.team.trim());
  // from a team header's `new workspace`: back to that team, else the list
  const cancel = () => {
    const back = rootBack();
    if (back) goToUrl(teamUrl(back));
    else navigate('/');
  };
  const set = (patch: Partial<NewDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const ready =
    check.status === 'free' && !!draft.team.trim() && (!termsNeeded || draft.agreed) && !!data;

  // a server that still refuses a bridged root the creation: the site's own log in, then back here
  const fullSignIn = () => {
    rememberRootNext('/new');
    session.out('/login');
  };

  const send = async () => {
    if (busy) return;
    setError('');
    if (!brand.check()) {
      setError('check fields');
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
      rememberRootBack('');
      // the list, the new team `preparing` there; it opens on its own once ready (MyTeams)
      navigate('/', { replace: true, state: team?.slug ? { created: team.slug } : null });
    } catch (e) {
      setBusy(false);
      if (ended(e)) return;
      if (isFullSignIn(e)) return fullSignIn();
      const msg = errMessage(e);
      if (isBadLogo(msg)) setBad(true);
      else setError(brand.refused(msg) ? 'check fields' : createError(e));
    }
  };

  if (step === 'logo')
    return (
      <EntryPage
        mode='new'
        title='workspace profile'
        accountAction={
          first ? <SheetLink onClick={() => void logOut()}>log out</SheetLink> : undefined
        }
      >
        <LogoStep
          logo={logo}
          onLogo={setLogo}
          bad={bad}
          onBad={setBad}
          brand={brand.brand}
          onBrand={brand.set}
          invalid={brand.invalid}
          busy={busy}
          note={error}
          onBack={() => {
            setError('');
            setStep('form');
          }}
          onSend={() => void send()}
        />
      </EntryPage>
    );

  return (
    <EntryPage mode='new'>
      <SheetForm
        note={error}
        onSubmit={() => {
          if (!ready) return;
          setError('');
          brand.prefill(draft.team.trim());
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
              <SheetLink onClick={cancel}>cancel</SheetLink>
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
  | { kind: 'list'; next?: string; from?: string }
  | { kind: 'enter'; url: string }
  | { kind: 'error'; note: string };

/** The code is single use: one exchange per page load, whatever React re-runs. */
let exchange: Promise<Exchanged> | null = null;

/**
 * `hs`: the hand-shake named next to a code from a team host (handshake.ts): spent only with this
 * browser's cookie. No `hs`: a provider's return, spent only with the verifier of the provider
 * start this browser made (takeProviderStart; the server bound the code to its challenge), and
 * never over another person's live session (bridge.ts keptRoot). Any return ends the provider
 * attempt (success, error, cancel). Without a verifier nothing is spent and a live session stays.
 */
async function exchangeOnce(
  back: ReturnType<typeof parseOAuthFragment>,
  hs: string,
  then = '',
  from = '',
): Promise<Exchanged> {
  const verifier = hs ? takeHandshake(hs) : takeProviderStart();
  if (!back) return { kind: 'error', note: 'link expired' };
  if (!('code' in back)) return { kind: 'error', note: oauthErrorWord(back.error) };
  const stored = readAuthToken();
  if (!verifier)
    return isTokenExpired(stored) ? { kind: 'error', note: 'link expired' } : { kind: 'list' };
  try {
    const gen = deviceGeneration();
    const r = await authService.ExchangeSignInCode({ code: back.code, verifier });
    if (!r.token) return { kind: 'error', note: 'link expired' };
    const kept = keptRoot(stored, r.token, !!hs);
    if (kept === 'other') return { kind: 'list' };
    if (kept === 'fresh') {
      // the device logged out while the code was on its way: no log in, the person signs in again
      if (!writeAuthToken(r.token, gen)) return { kind: 'list' };
      if (hs) markLimitedRoot(r.token);
      else markFreshSignIn();
    }
    const enter = r.enterTeamSlug;
    // a team header's `new workspace` / `join`: that root page, this person's session (not another's)
    if (!enter) return hs && then ? { kind: 'list', next: then, from } : { kind: 'list' };
    // an invite accepted with a provider: straight into that team
    const next = await requireHandshake();
    const h = await authService.IssueHandoff({ teamSlug: enter, challenge: next.challenge });
    return {
      kind: 'enter',
      url: handoffTarget(enter, h, next),
    };
  } catch (e) {
    return { kind: 'error', note: isNoCookies(e) ? COOKIES_REQUIRED : 'link expired' };
  }
}

/**
 * `/auth/oauth#code=…` or `#error=<key>`: the one page every provider sign-in returns to, and the
 * one `teams` of a team host opens (`&hs=`). The fragment is read once and wiped at once.
 */
export function OAuthReturn({ onSignedIn }: { onSignedIn: () => void }) {
  const navigate = useNavigate();

  useEffect(() => {
    if (!exchange) {
      const back = parseOAuthFragment(window.location.hash);
      const hs = hashParamFrom(window.location.hash, 'hs');
      const next = bridgeNext(hashParamFrom(window.location.hash, 'next'));
      const from = hashParamFrom(window.location.hash, 'from');
      clearHash();
      exchange = exchangeOnce(back, hs, next, from);
    }
    let live = true;
    void exchange.then((r) => {
      if (!live) return;
      exchange = null;
      if (r.kind === 'enter') goToUrl(r.url);
      else if (r.kind === 'list') {
        if (r.next) {
          rememberRootNext(r.next);
          rememberRootBack(r.from ?? '');
        }
        onSignedIn();
      } else navigate('/login', { replace: true, state: { note: r.note } });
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

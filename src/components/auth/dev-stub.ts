// DEV ONLY (`VITE_AUTH_STUB=1 yarn dev`): canned answers for the auth and workspace calls, so every
// sign-up / log-in screen can be driven and screenshotted before the backend implements them.
// api.ts loads this file only under `import.meta.env.DEV`; a production build drops it.

import { currentHost } from 'lib/host';

import { validChallenge, validVerifier } from './handshake';
import { STUB_LOGOS } from './stub-logos';

const TOKEN = 'eyJhbGciOiJub25lIn0.eyJleHAiOjQxMDI0NDQ4MDB9.stub';
const TAKEN = new Set(['atelier-nord', 'studio', 'console', 'www', 'api', 'admin']);
const TEAMS = [
  { slug: 'ostra', name: 'ostra', role: 'owner', readOnly: false, ready: true },
  { slug: 'atelier-nord', name: 'atelier nord', role: 'member', readOnly: false, ready: true },
  { slug: 'vela', name: 'vela', role: 'member', readOnly: true, ready: true },
];
const DEFAULT_FEATURES = [
  'tasks',
  'files',
  'media',
  'models',
  'fittings',
  'materials',
  'production',
  'tech_cards',
];

const WAITING = { slug: 'linea', name: 'linea', awaitingApproval: true };

// `your teams` (mockup): own team with a logo, member teams with and without one, one waiting.
const INVITED = { slug: 'north-atelier', name: 'north atelier', logoUrl: '' };
const MY_TEAMS = [
  { slug: 'ostra', name: 'ostra', role: 'owner', ready: true, logoUrl: STUB_LOGOS.ostra },
  {
    slug: 'atelier-nord',
    name: 'atelier nord',
    role: 'member',
    ready: true,
    logoUrl: STUB_LOGOS['atelier-nord'],
  },
  { slug: 'vela', name: 'vela', role: 'member', ready: true, logoUrl: '' },
  {
    slug: 'linea',
    name: 'linea',
    role: 'owner',
    awaitingApproval: true,
    logoUrl: STUB_LOGOS.linea,
  },
];
const madeTeams: Record<string, unknown>[] = [];
/** The teams created here, a `preparing` one ready once its time came (stub.create=prepare). */
const created = {
  push: (t: Record<string, unknown>) => madeTeams.push(t),
  get length() {
    return madeTeams.length;
  },
  [Symbol.iterator]: () =>
    madeTeams
      .map(({ readyAt, ...t }) =>
        typeof readyAt === 'number' ? { ...t, ready: Date.now() >= readyAt } : t,
      )
      [Symbol.iterator](),
};
// a sign-up of this page load: after the code its person sees only this team, awaiting approval
let signedUp: { email: string; team: Record<string, unknown> } | null = null;
let joinEmail = '';

/**
 * localStorage knobs: stub.teams=empty (first time), stub.signin=google|none (default: both),
 * stub.rootToken=0 (the code answers as the old server: no token; 111111 → awaiting, else the
 * team host). Brand: a website starting with `refuse` → the server's `bad_website`.
 * stub.secondStep=code|setup → the console log-in asks the app code / sets the app up.
 * stub.bridge=refuse → IssueRootSignInCode refuses (a team's list shows `workspaces`).
 * stub.join=pending|joined|already_member → the public join link's result.
 * stub.entry=1 → the first entry (`/welcome`); username `taken` → `username_taken`.
 * stub.zones=workshop|shop|none → a plain member with those zones (no-access state, D2).
 * Invite tokens: `expired`, `has` (an account), `other` (another address than the signed-in
 * profile's), `net` (no answer). Password `toomany` → 429 on the log-in and the invite.
 */
function knob(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

/**
 * `stub.zones` (set: the person is a plain `team` member, not super): `workshop`, `shop`,
 * `workshop,shop`, or `none` — the zones on. Unset: a super account, as before.
 */
function zonesKnob(): string[] | null {
  const v = knob('stub.zones');
  if (!v) return null;
  return v === 'none' ? [] : v.split(',').map((z) => z.trim());
}

const ZONE_GRANTS: Record<string, string[]> = {
  workshop: ['models', 'fittings', 'tech_cards', 'inventory', 'production', 'costing'],
  shop: ['products', 'promo', 'hero', 'archive', 'orders', 'fulfillment', 'settings'],
};
const WORKSHOP_READ = /Model|Fitting|TechCard|ProductionRun|Material/;

function zoneGrants(zones: string[]) {
  const keys = [
    'tasks',
    'files',
    'media',
    'content',
    ...zones.flatMap((z) => ZONE_GRANTS[z] ?? []),
  ];
  return keys.map((section) => ({ section, access: 'ACCESS_LEVEL_WRITE' }));
}

function terms(body: string | null): boolean {
  return !!body && (JSON.parse(body) as { termsAccepted?: boolean }).termsAccepted === true;
}

function refuse(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

// the server's rule: every hand-off is issued to the browser that asked and spent only with its
// verifier (platformauth: IssueHandoff, VerifyEmail, AcceptInvite, EnterTeam, IssueRootSignInCode)
function needChallenge(req: Record<string, unknown>): void {
  if (!validChallenge(req.challenge)) refuse(400, 'bad_challenge');
}

function needVerifier(req: Record<string, unknown>): void {
  if (!validVerifier(req.verifier)) refuse(400, 'invalid code');
}

function refuseBrand(body: string | null): void {
  const brand = body ? (JSON.parse(body) as { brand?: { website?: string } }).brand : undefined;
  if (brand?.website?.startsWith('refuse')) refuse(400, 'bad_website');
}

function logoUrlOf(logo: string | undefined): string {
  return logo ? `data:${logo.startsWith('/9j/') ? 'image/jpeg' : 'image/png'};base64,${logo}` : '';
}

// first entry (stub.entry=1): `/welcome` until FinishTeamEntry; the profile lives for the page load
let entryDone = false;
const myProfile = {
  firstName: 'mira',
  lastName: '',
  publicUsername: '',
  email: 'mira@ostra.studio',
  avatarUrl: '',
  passwordSet: true,
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let slowOnce = true;

export async function stubAnswer(method: string, body: string | null, path = ''): Promise<unknown> {
  const req = (body ? JSON.parse(body) : {}) as Record<string, string>;
  // the calls asked, in order, for a probe to read (window.__stubCalls)
  const calls = ((globalThis as { __stubCalls?: string[] }).__stubCalls ??= []);
  calls.push(method);
  await wait(250);
  const zones = zonesKnob();
  // a workshop read without the workshop zone: the server's rbac refusal (section guard, D2)
  if (zones && !zones.includes('workshop') && WORKSHOP_READ.test(method)) {
    // the stub answers before api.ts reads the refusal, so it raises the signal api.ts would
    const msg = `insufficient permissions for /admin.AdminService/${method}`;
    const { emitWorkspaceSignal, signalOf } = await import('lib/workspace/events');
    const signal = signalOf(msg, 403);
    if (signal) emitWorkspaceSignal(signal);
    refuse(403, msg);
  }
  switch (method) {
    case 'CheckTeamSlug':
      return { available: !TAKEN.has(req.slug), suggestion: '' };
    case 'SignUp':
      if (TAKEN.has(req.teamSlug)) refuse(409, 'slug taken');
      if (!terms(body)) refuse(400, 'terms not accepted');
      if (req.joinLink) {
        if (req.joinLink === 'expired') refuse(404, 'link_invalid');
        joinEmail = req.email;
        return {};
      }
      refuseBrand(body);
      signedUp = {
        email: req.email,
        team: {
          slug: req.teamSlug,
          name: req.teamName,
          role: 'owner',
          awaitingApproval: true,
          logoUrl: logoUrlOf(req.logo),
        },
      };
      return {};
    case 'ResendVerification':
    case 'RequestPasswordReset':
    case 'SignOut':
      return {};
    case 'VerifyEmail':
      needChallenge(req);
      if (req.code === '000000' || req.token === 'expired') refuse(400, 'invalid or expired code');
      if (knob('stub.rootToken') !== '0') {
        // the new server: signed in at once, the team waits for the operator
        if (!signedUp)
          signedUp = {
            email: req.email || 'mira@fold.studio',
            team: { slug: 'fold', name: 'fold', role: 'owner', awaitingApproval: true },
          };
        return { teamSlug: signedUp.team.slug, awaitingApproval: true, rootToken: TOKEN };
      }
      // 111111 → the team waits for the operator
      if (req.code === '111111') return { teamSlug: 'linea', awaitingApproval: true };
      return { teamSlug: 'ostra', handoffCode: 'stub-code' };
    case 'SignIn':
      if (req.password === 'linen2025') refuse(401, 'wrong password');
      if (req.password === 'toomany') refuse(429, 'too many attempts');
      // the right password, not a member of this team (stub.card=old → the older server's refusal)
      if (req.password === 'notmember' && req.target === 'SIGN_IN_TARGET_TEAM') {
        if (knob('stub.card') === 'old') refuse(401, 'not authenticated');
        refuse(403, 'not_member');
      }
      // stub.secondStep=code|setup → the console answers a ticket (switch on); unset = a token
      if (req.target === 'SIGN_IN_TARGET_CONSOLE' && knob('stub.secondStep'))
        return {
          ticket: 'stub-ticket',
          secondStep:
            knob('stub.secondStep') === 'setup'
              ? 'OPERATOR_SECOND_STEP_SETUP'
              : 'OPERATOR_SECOND_STEP_CODE',
          setupLetterSent: true,
        };
      return {
        token: TOKEN,
        teams:
          req.target === 'SIGN_IN_TARGET_ROOT'
            ? req.login.includes('wait')
              ? [WAITING]
              : req.login.includes('one@')
                ? TEAMS.slice(0, 1)
                : [...TEAMS, WAITING]
            : [],
      };
    // second step: 000000 = wrong, 999999 = locked, 111111 = the sign-in is gone
    case 'OperatorVerify':
    case 'OperatorSetupMail':
    case 'OperatorSetupConfirm':
      if (req.code === '000000') refuse(400, 'invalid code');
      if (req.code === '999999') refuse(429, 'locked');
      if (req.code === '111111') refuse(400, 'sign_in_again');
      if (method === 'OperatorSetupMail')
        return {
          secret: 'JBSWY3DPEHPK3PXPK4ZQ7MNA',
          otpauthUrl:
            'otpauth://totp/lekalo:operator?secret=JBSWY3DPEHPK3PXPK4ZQ7MNA&issuer=lekalo',
        };
      if (method === 'OperatorSetupConfirm')
        return {
          token: TOKEN,
          recoveryCodes: Array.from({ length: 10 }, (_, i) => `stub-${String(i).padStart(4, '0')}`),
        };
      return { token: TOKEN, recoveryCodesLeft: 10 };
    case 'GetSignInOptions': {
      const s = knob('stub.signin');
      return { google: s !== 'none', apple: s === '' || s === 'all' };
    }
    case 'IssueRootSignInCode':
      needChallenge(req);
      // stub.bridge=refuse: the bridge says no, the team's list shows only `workspaces`
      if (knob('stub.bridge') === 'refuse') refuse(403, 'full_sign_in');
      return { code: 'stub' };
    case 'ExchangeSignInCode':
      // a provider's code has no verifier; any other is the server's shape or refused
      if (req.verifier !== undefined) needVerifier(req);
      if (req.code === 'bad') refuse(400, 'invalid code');
      // the server answers the trade with the person's teams, as ListMyTeams would
      return {
        token: TOKEN,
        teams: signedUp
          ? [signedUp.team, ...created]
          : [...(knob('stub.teams') === 'empty' ? [] : MY_TEAMS), ...created],
        enterTeamSlug: '',
      };
    case 'ListMyTeams': {
      if (signedUp)
        return {
          email: signedUp.email,
          teams: [signedUp.team, ...created],
          canCreateTeam: true,
          termsNeeded: false,
        };
      const first = knob('stub.teams') === 'empty';
      return {
        email: 'mira@ostra.studio',
        teams: [...(first ? [] : MY_TEAMS), ...created],
        canCreateTeam: true,
        termsNeeded: first && created.length === 0,
        // stub.invites=one: a team the person is invited to (the header's `join`); =bridged: the
        // same, and a server that refuses the bridged root the join
        invites: ['one', 'bridged'].includes(knob('stub.invites')) ? [INVITED] : [],
      };
    }
    case 'AcceptMyInvite':
      needChallenge(req);
      // stub.invites=bridged: a server before C10, the site's own log in first
      if (knob('stub.invites') === 'bridged') refuse(400, 'full_sign_in');
      if (req.teamSlug !== INVITED.slug) refuse(403, 'no access');
      return { url: '', code: 'stub-code', team: { ...INVITED, role: 'member', ready: true } };
    case 'CreateTeam': {
      if (TAKEN.has(req.teamSlug) || MY_TEAMS.some((t) => t.slug === req.teamSlug))
        refuse(409, 'slug taken');
      if (req.teamSlug === 'badlogo' && req.logo) refuse(400, 'bad_logo');
      refuseBrand(body);
      const team = {
        slug: req.teamSlug,
        name: req.teamName,
        role: 'owner',
        // stub.create=prepare: no approval, `preparing` for three seconds, then ready
        ...(knob('stub.create') === 'prepare'
          ? { ready: false, readyAt: Date.now() + 3000 }
          : { awaitingApproval: true }),
        logoUrl: logoUrlOf(req.logo),
      };
      created.push(team);
      return { team };
    }
    case 'IssueHandoff':
      needChallenge(req);
      return { url: '', code: 'stub-code' };
    case 'ExchangeHandoff':
      needVerifier(req);
      if (req.code === 'slow' && slowOnce) {
        slowOnce = false;
        refuse(503, 'team not ready');
      }
      if (req.code === 'bad') refuse(400, 'invalid code');
      return { token: TOKEN };
    case 'ResetPassword':
      if (req.code === '000000' || req.token === 'expired') refuse(400, 'invalid or expired code');
      return {};
    case 'GetTeamCard': {
      // stub.card=old → an older server without the card: the plate shows the address
      if (knob('stub.card') === 'old') refuse(404, 'Not Found');
      const team = TEAMS.find((t) => t.slug === req.slug);
      return { name: team?.name ?? req.slug.replace(/-/g, ' '), logoUrl: '' };
    }
    case 'GetInvite':
      if (req.token === 'expired') refuse(404, 'invite not found');
      if (req.token === 'net') refuse(503, 'unavailable');
      return {
        teamName: 'ostra',
        email: req.token === 'other' ? 'kai@ostra.studio' : 'mira@ostra.studio',
        accountExists: req.token === 'has',
      };
    case 'JoinLinkInfo':
      if (req.link === 'expired') refuse(404, 'link_invalid');
      return { teamName: 'studio kova' };
    case 'JoinTeam':
      if (req.link === 'expired') refuse(404, 'link_invalid');
      return { state: knob('stub.join') || 'pending' };
    case 'ConfirmJoinCode':
      if (req.code === '000000' || (joinEmail && req.email !== joinEmail)) refuse(400, 'bad_code');
      return { state: knob('stub.join') || 'pending' };
    case 'AcceptInvite':
      if (!terms(body)) refuse(400, 'terms not accepted');
      needChallenge(req);
      if (req.password === 'toomany') refuse(429, 'too many attempts');
      return { teamSlug: currentHost().slug || 'ostra', handoffCode: 'stub-code' };
    case 'GetCurrentAccount': {
      const h = currentHost();
      let readOnly = false;
      try {
        readOnly = localStorage.getItem('stub.readOnly') === '1';
      } catch {
        /* none */
      }
      if (h.kind !== 'team')
        return { account: { username: 'mira', isSuper: true, permissions: [] } };
      // the workspace screen's team (brand, logo, role): stub.ws picks the scenario
      const { stubWorkspace } = await import('components/workspace/dev-stub');
      const ws = stubWorkspace(DEFAULT_FEATURES);
      return {
        account: zones
          ? { username: ws.you, isSuper: false, permissions: zoneGrants(zones) }
          : { username: ws.you, isSuper: true, permissions: [] },
        workspace: {
          ...ws.workspace,
          slug: h.slug,
          readOnly: readOnly || ws.workspace.readOnly,
          entryNeeded: knob('stub.entry') === '1' && !entryDone,
        },
      };
    }
    case 'GetMyProfile': {
      const { profileExtras } = await import('components/managers/accounts/profile/dev-stub');
      const extra = profileExtras(myProfile);
      return { profile: { ...myProfile, ...extra } };
    }
    case 'UpdateMyProfile': {
      const u = req.publicUsername ?? '';
      if (u === 'taken') refuse(409, 'username_taken');
      if (u && !/^[a-z0-9][a-z0-9._-]{1,29}$/.test(u)) refuse(400, 'bad_username');
      Object.assign(myProfile, {
        firstName: req.firstName ?? '',
        lastName: req.lastName ?? '',
        publicUsername: u,
      });
      const { profileExtras } = await import('components/managers/accounts/profile/dev-stub');
      const extra = profileExtras(myProfile);
      return { profile: { ...myProfile, ...extra } };
    }
    case 'SetMyAvatar':
      myProfile.avatarUrl = logoUrlOf(req.avatar);
      return { avatarUrl: myProfile.avatarUrl };
    case 'FinishTeamEntry':
      entryDone = true;
      return {};
    default: {
      // team home lists (GETs: id and filters ride in the path), then workspace calls
      // (brand, people, access), then console calls (lane C2)
      const { profileStubAnswer } = await import('components/managers/accounts/profile/dev-stub');
      const profile = profileStubAnswer(method, body);
      if (profile !== undefined) return profile;
      const { homeStubAnswer } = await import('components/home/dev-stub');
      const home = homeStubAnswer(method, body, path);
      if (home !== undefined) return home;
      const { shopStubAnswer } = await import('components/shop/dev-stub');
      const shop = shopStubAnswer(method, body);
      if (shop !== undefined) return shop;
      const { workspaceStubAnswer } = await import('components/workspace/dev-stub');
      const ws = workspaceStubAnswer(method, body);
      if (ws !== undefined) return ws;
      const { consoleStubAnswer } = await import('components/console/dev-stub');
      return consoleStubAnswer(method, body) ?? {};
    }
  }
}

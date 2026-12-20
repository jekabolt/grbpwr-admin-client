import { wsLocal } from 'lib/workspace/storage';
// DEV ONLY: canned answers for `/workspace` (brand, people, access), reached through
// `components/auth/dev-stub` under `VITE_AUTH_STUB=1`. A production build never imports it.
//
// localStorage `stub.ws` picks the scenario (the fix mockup's screens):
//   owner (default) · new (an empty team of one owner) · member · readonly · solo (one owner)
// `stub.fail = '1'` refuses every write. Writes live in memory until reload.
// `stub.mail` plays the letter states of the people block (mockup «пароль за тремя точками»):
//   bounce (the first invite's letter did not reach) · cap (three letters an hour to one address)
//   · tcap (the team's hourly letters) · off (the team is paused or not approved)

import type {
  AdminSectionInfo,
  TeamBrand,
  TeamInvite,
  TeamJoinRequest,
  TeamMember,
} from 'api/proto-http/admin';

import { STUB_LOGOS } from 'components/auth/stub-logos';
import { inviteExpired } from './model';
import { zonePermissions } from './zones';

/** What a fresh invite gives: the workshop. */
const WORKSHOP = () =>
  zonePermissions({ role: 'member', permissions: [] }, 'workshop', true, SECTIONS);

type Scenario = 'owner' | 'new' | 'member' | 'readonly' | 'solo';

function knob(key: string): string {
  try {
    return wsLocal.getItem(key) ?? '';
  } catch {
    return '';
  }
}

const scenario = (): Scenario => {
  const v = knob('stub.ws');
  return v === 'new' || v === 'member' || v === 'readonly' || v === 'solo' ? v : 'owner';
};

function refuse(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

/** A letter the server would refuse under `stub.mail`. */
function letterWrite() {
  const m = knob('stub.mail');
  if (m === 'cap') refuse(429, 'letter_cap');
  if (m === 'tcap') refuse(429, 'team_letter_cap');
  if (m === 'off') refuse(400, 'wrong_status');
}

const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const SECTIONS: AdminSectionInfo[] = [
  ['tasks', 'tasks'],
  ['files', 'files'],
  ['media', 'media'],
  ['models', 'models'],
  ['fittings', 'fittings'],
  ['tech_cards', 'tech cards'],
  ['materials', 'materials'],
  ['production', 'production'],
  ['costing', 'costing'],
  ['dictionaries', 'dictionaries'],
].map(([key, title]) => ({ key, title, description: '' }));

const W = 'ACCESS_LEVEL_WRITE' as const;
const R = 'ACCESS_LEVEL_READ' as const;
const grants = (levels: (typeof W | typeof R | null)[]) =>
  levels.flatMap((access, i) => (access ? [{ section: SECTIONS[i].key, access }] : []));

// what each person says they do (fix mockup v4); the vocabulary is the panel-wide one
const VOCAB = [
  'pattern maker',
  'designer',
  'technologist',
  'sourcing',
  'cutter',
  'sewing',
  'production',
  'quality',
  'photographer',
];
const SEED_SPECIALTIES: Record<string, string[]> = {
  'mira.kolesnikova': ['pattern maker', 'technologist'],
  teo: ['designer'],
  'lena.ruiz': ['cutter', 'sewing', 'production', 'quality', 'sourcing', 'technologist'],
  sam: ['photographer'],
};

// who they are (P0 profile): name, @username, photo — a stub photo is an inline grey head
const PHOTO = (bg: string, fg: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="${bg}"/><path d="M12 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm-8 19c0-5 3.6-8 8-8s8 3 8 8Z" fill="${fg}"/></svg>`,
  )}`;
const WHO: Record<string, { name: string; publicUsername: string; avatarUrl: string }> = {
  'mira.kolesnikova': {
    name: 'mira kolesnikova',
    publicUsername: 'mira.k',
    avatarUrl: PHOTO('#d8d2c8', '#8a7f72'),
  },
  teo: { name: 'teo vance', publicUsername: 'teo', avatarUrl: '' },
  'lena.ruiz': {
    name: 'lena ruiz',
    publicUsername: 'lena',
    avatarUrl: PHOTO('#c9d1d6', '#5d6a73'),
  },
  sam: { name: '', publicUsername: 'sam', avatarUrl: '' },
  ada: { name: 'ada brook', publicUsername: 'ada.b', avatarUrl: '' },
  nika: { name: '', publicUsername: 'nika', avatarUrl: '' },
};

const member = (
  username: string,
  email: string,
  role: string,
  permissions: TeamMember['permissions'] = [],
  you = false,
): TeamMember => ({
  username,
  email,
  role,
  lastSeenAt: ago(DAY),
  you,
  permissions,
  name: WHO[username]?.name,
  publicUsername: WHO[username]?.publicUsername ?? username,
  avatarUrl: WHO[username]?.avatarUrl,
  // passwords (server #168): a letter needs an email; ada is in another team, so no direct set
  canResetPassword: !!email && !you,
  canSetPassword: username !== 'ada' && !you,
  creator: false,
  guarded: false,
});

function seed(s: Scenario) {
  if (s === 'new')
    return {
      slug: 'mono',
      brand: blankBrand(),
      logo: '',
      members: [member('nika', 'nika@mono.example', 'owner', [], true)],
      invites: [] as TeamInvite[],
      joinRequests: [] as TeamJoinRequest[],
      link: 1,
      linkOn: false,
      specialties: {} as Record<string, string[]>,
    };
  const you = s === 'member' ? 'sam' : 'mira.kolesnikova';
  const team = [
    member('mira.kolesnikova', 'mira.kolesnikova@ostra-studio.example', 'owner'),
    member('teo', 'teo@ostra.example', 'owner'),
    member(
      'lena.ruiz',
      'lena@ostra.example',
      'member',
      grants([W, W, R, W, W, W, R, null, null, R]),
    ),
    member(
      'sam',
      // no email on the account, as every person of the beta team: the menu heads with @sam
      '',
      'member',
      grants([W, R, R, R, null, null, null, null, null, null]),
    ),
    member('ada', 'ada@ostra.example', 'member', grants([W, W, W, W, W, W, W, W, R, R])),
  ].map((m) => ({
    ...m,
    you: m.username === you,
    canResetPassword: !!m.email && m.username !== you,
    canSetPassword: m.username !== 'ada' && m.username !== you,
    // teo created the team: other admins see the line without dots
    creator: m.username === 'teo',
    guarded: m.username === 'teo',
  }));
  return {
    slug: 'ostra',
    brand: {
      brandName: 'ostra',
      legalEntity: 'OSTRA STUDIO LTD',
      legalAddress: ['14 KILN YARD, UNIT 3', 'LONDON, E2 8QT', 'UNITED KINGDOM'],
      contactEmail: 'studio@ostra.example',
      website: 'https://ostra.example',
      firstTeam: false,
      unavailable: false,
    } as TeamBrand,
    logo: STUB_LOGOS.ostra,
    specialties: { ...SEED_SPECIALTIES },
    members: s === 'solo' ? team.slice(0, 1).map((m) => ({ ...m, you: true })) : team,
    link: 1,
    linkOn: knob('stub.link') === 'on',
    joinRequests:
      s === 'owner'
        ? ([
            {
              requestRef: 'req-pm',
              email: 'pattern.maker@studio.example',
              name: 'noor haddad',
              createdAt: ago(DAY),
            },
            { requestRef: 'req-cut', email: 'cutter@studio.example', createdAt: ago(2 * DAY) },
          ] as TeamJoinRequest[])
        : [],
    invites:
      s === 'solo'
        ? []
        : ([
            ...(knob('stub.mail') === 'bounce'
              ? [
                  {
                    inviteRef: 'ref-rossi',
                    email: 'm.rossi@studoi.example',
                    role: 'member',
                    sentAt: ago(3 * 3_600_000),
                    expiresAt: new Date(Date.now() + 6 * DAY).toISOString(),
                    status: 'bounced',
                    permissions: WORKSHOP(),
                  },
                ]
              : []),
            {
              inviteRef: 'ref-kai',
              email: 'kai@ostra.example',
              role: 'member',
              sentAt: ago(2 * DAY),
              expiresAt: new Date(Date.now() + 5 * DAY).toISOString(),
              status: 'pending',
              permissions: WORKSHOP(),
            },
            {
              inviteRef: 'ref-rue',
              email: 'rue@atelier.example',
              role: 'member',
              sentAt: ago(9 * DAY),
              expiresAt: ago(2 * DAY),
              status: 'expired',
              permissions: [],
            },
          ] as TeamInvite[]),
  };
}

const linkOf = (s: { slug: string; link: number }) =>
  `https://${s.slug}.lekalo.example/join#link=${s.link}`;

function blankBrand(): TeamBrand {
  return {
    brandName: '',
    legalEntity: '',
    legalAddress: [],
    contactEmail: '',
    website: '',
    firstTeam: false,
    unavailable: false,
  };
}

let state: (ReturnType<typeof seed> & { s: Scenario; mail: string }) | null = null;
const st = () => {
  const s = scenario();
  const mail = knob('stub.mail');
  if (!state || state.s !== s || state.mail !== mail) state = { ...seed(s), s, mail };
  return state;
};

const owners = () => st().members.filter((m) => m.role === 'owner').length;

function ownerWrite() {
  if (knob('stub.fail') === '1') refuse(500, 'stub refused');
  if (scenario() === 'readonly') refuse(403, 'team_read_only');
  if (st().members.find((m) => m.you)?.role !== 'owner') refuse(403, 'owner_only');
}

/** The workspace part of GetCurrentAccount on a team host, and the caller's username. */
export function stubWorkspace(features: string[]) {
  const s = st();
  const me = s.members.find((m) => m.you);
  return {
    you: me?.username ?? 'mira',
    workspace: {
      slug: s.slug,
      name: s.slug,
      role: me?.role ?? 'member',
      features,
      readOnly: s.s === 'readonly',
      logoUrl: s.logo,
      brand: s.brand,
    },
  };
}

/** The answer for a workspace method, or `undefined` when this stub does not know it. */
export function workspaceStubAnswer(method: string, body: string | null): unknown {
  const req = (body ? JSON.parse(body) : {}) as Record<string, unknown>;
  const s = st();
  switch (method) {
    case 'ListAdmins':
      return {
        admins: s.members.map((m, i) => ({
          id: i + 1,
          username: m.username,
          specialties: s.specialties[m.username ?? ''] ?? [],
          isSuper: false,
          name: m.name,
          publicUsername: m.publicUsername,
          avatarUrl: m.avatarUrl,
        })),
        specialties: [
          ...new Set(
            [...VOCAB, ...Object.values(s.specialties).flat()].map((x) => x.toLowerCase()),
          ),
        ],
      };
    case 'SetAccountSpecialties': {
      if (knob('stub.fail') === '1') refuse(500, 'stub refused');
      if (scenario() === 'readonly') refuse(403, 'team_read_only');
      const who = String(req.username ?? '');
      const next = ((req.newSpecialties as string[]) ?? []).map((x) => x.trim()).filter(Boolean);
      s.specialties = { ...s.specialties, [who]: next };
      return { specialties: next };
    }
    case 'ListTeamMembers':
      return {
        members: s.members,
        invites: s.invites,
        joinRequests: s.joinRequests,
        sections: SECTIONS,
      };
    case 'GetTeamJoinLink':
      return { enabled: s.linkOn, link: s.linkOn ? linkOf(s) : '' };
    case 'SetTeamJoinLinkEnabled':
      ownerWrite();
      if (req.enabled && knob('stub.mail') === 'cap') refuse(429, 'rotate_cap');
      // turning on issues a new link, as the server does
      if (req.enabled && !s.linkOn) s.link += 1;
      s.linkOn = !!req.enabled;
      return { enabled: s.linkOn, link: s.linkOn ? linkOf(s) : '' };
    case 'RotateTeamJoinLink':
      ownerWrite();
      if (!s.linkOn) refuse(400, 'join_link_off');
      if (knob('stub.mail') === 'cap') refuse(429, 'rotate_cap');
      s.link += 1;
      s.joinRequests = [];
      return { link: linkOf(s) };
    case 'ApproveTeamJoinRequest':
    case 'DeclineTeamJoinRequest':
      ownerWrite();
      s.joinRequests = s.joinRequests.filter((r) => r.requestRef !== req.requestRef);
      return {};
    case 'ResendTeamInvite': {
      ownerWrite();
      const i = s.invites.find((x) => x.inviteRef === req.inviteRef);
      if (!i) refuse(404, 'invite_not_found');
      letterWrite();
      s.invites = s.invites.map((x) =>
        x === i
          ? {
              ...x,
              status: 'pending',
              sentAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 7 * DAY).toISOString(),
            }
          : x,
      );
      return {};
    }
    case 'SetTeamBrand': {
      ownerWrite();
      const email = String(req.contactEmail ?? '');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) refuse(400, 'bad_email');
      s.brand = {
        ...s.brand,
        brandName: String(req.brandName ?? ''),
        legalEntity: String(req.legalEntity ?? ''),
        legalAddress: ((req.legalAddress as string[]) ?? []).filter(Boolean),
        contactEmail: email,
        website: String(req.website ?? ''),
      };
      return { brand: s.brand };
    }
    case 'SetTeamLogo': {
      ownerWrite();
      const logo = String(req.logo ?? '');
      s.logo = logo
        ? `data:${logo.startsWith('/9j/') ? 'image/jpeg' : 'image/png'};base64,${logo}`
        : '';
      return { logoUrl: s.logo };
    }
    case 'SetTeamMemberAccess': {
      ownerWrite();
      const m = s.members.find((x) => x.username === req.username);
      if (!m) refuse(404, 'not_member');
      if (m.role === 'owner') refuse(400, 'owner_full');
      s.members = s.members.map((x) =>
        x === m ? { ...x, permissions: req.permissions as TeamMember['permissions'] } : x,
      );
      return { member: s.members.find((x) => x.username === req.username) };
    }
    case 'SetTeamMemberRole': {
      ownerWrite();
      const m = s.members.find((x) => x.username === req.username);
      if (!m) refuse(404, 'not_member');
      if (m.role === 'owner' && req.role !== 'owner' && owners() === 1) refuse(400, 'last_owner');
      s.members = s.members.map((x) => (x === m ? { ...x, role: String(req.role) } : x));
      return {};
    }
    case 'SendTeamMemberPasswordReset': {
      ownerWrite();
      const m = s.members.find((x) => x.username === req.username);
      if (!m) refuse(404, 'not_member');
      if (!m.email) refuse(400, 'no_email');
      if (knob('stub.mail') === 'cap') refuse(429, 'rate_limited');
      return {};
    }
    case 'SetTeamMemberPassword': {
      ownerWrite();
      const m = s.members.find((x) => x.username === req.username);
      if (!m) refuse(404, 'not_member');
      if (!m.canSetPassword) refuse(400, 'other_team');
      const pw = String(req.newPassword ?? '');
      if (pw.length < 8 || pw.length > 256) refuse(400, 'bad_password');
      return {};
    }
    case 'RemoveTeamMember': {
      ownerWrite();
      const m = s.members.find((x) => x.username === req.username);
      if (!m) refuse(404, 'not_member');
      if (m.role === 'owner' && owners() === 1) refuse(400, 'last_owner');
      s.members = s.members.filter((x) => x !== m);
      return {};
    }
    case 'InviteTeamMember': {
      ownerWrite();
      const email = String(req.email ?? '')
        .trim()
        .toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) refuse(400, 'invalid email');
      if (s.members.some((m) => m.email === email)) refuse(409, 'already_member');
      letterWrite();
      const fresh: TeamInvite = {
        inviteRef: `ref-${email}`,
        email,
        role: String(req.role ?? 'member'),
        sentAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 7 * DAY).toISOString(),
        status: 'pending',
        name: undefined,
        permissions: (req.permissions as TeamInvite['permissions']) ?? [],
      };
      // an open invite to the address is re-sent under its own ref, as the server does
      const open = s.invites.find((i) => i.email === email);
      const out = open ? { ...fresh, inviteRef: open.inviteRef } : fresh;
      s.invites = [out, ...s.invites.filter((i) => i.email !== email)];
      return { invite: out };
    }
    case 'SetTeamInviteAccess': {
      ownerWrite();
      const i = s.invites.find((x) => x.inviteRef === req.inviteRef);
      if (!i) refuse(404, 'invite_not_found');
      if (inviteExpired(i)) refuse(400, 'invite_expired');
      const role = String(req.role || 'member');
      const next: TeamInvite = {
        ...i,
        role,
        permissions: role === 'owner' ? [] : (req.permissions as TeamInvite['permissions']) ?? [],
      };
      s.invites = s.invites.map((x) => (x === i ? next : x));
      return { invite: next };
    }
    case 'RevokeTeamInvite':
      ownerWrite();
      s.invites = s.invites.filter((i) => i.inviteRef !== req.inviteRef);
      return {};
    default:
      return undefined;
  }
}

// Team feature switches (design §8). Pure: no React, no api — the nav, the route guard and the
// permission hook read them through `useWorkspace()`.
import type { TeamBrand } from 'api/proto-http/admin';

export const FEATURE = {
  core: 'core', // not a switch: accounts, profile, people
  tasks: 'tasks',
  files: 'files',
  media: 'media',
  models: 'models',
  fittings: 'fittings',
  materials: 'materials',
  production: 'production',
  techCards: 'tech_cards',
  products: 'products',
  orders: 'orders',
  fulfillment: 'fulfillment',
  promo: 'promo',
  hero: 'hero',
  archive: 'archive',
  emailCampaigns: 'email_campaigns',
  membership: 'membership',
  support: 'support',
  analytics: 'analytics',
  accounting: 'accounting',
  settings: 'settings',
  // paid ai (EnhanceText, fitting drafts): off for a new team until the operator turns it on
  ai: 'ai',
  aiProviders: 'ai_providers',
  localAccounts: 'local_accounts',
} as const;

export type FeatureKey = (typeof FEATURE)[keyof typeof FEATURE];

export interface WorkspaceInfo {
  slug: string;
  name: string;
  role: string;
  features: string[];
  readOnly: boolean;
  /** The team's paper brand; absent = teams OFF (a backend before teams). */
  brand?: TeamBrand | null;
  logoUrl?: string;
  /** First entry not done yet: the person goes to `/welcome` before anything else. */
  entryNeeded?: boolean;
}

/** Is this feature on? No workspace (a backend before teams) means everything is on, as today. */
/** A key or a list of keys; a list is on when any of its keys is (an empty list is on). */
export type FeatureGate = string | readonly string[];

export function featureOn(ws: WorkspaceInfo | null | undefined, key?: FeatureGate): boolean {
  if (typeof key !== 'string') return !key?.length || key.some((k) => featureOn(ws, k));
  if (!key || key === FEATURE.core) return true;
  if (!ws) return true;
  return ws.features.includes(key);
}

export type WorkspaceGate = 'loading' | 'open' | 'gated' | 'missing';

/**
 * How the shell treats navigation on this host.
 *  open     no workspace on a legacy host: today's app, nothing hidden
 *  gated    a workspace: features and fail-closed sections apply
 *  missing  a lekalo team host whose account came back without a workspace: no nav, an error
 *  loading  nothing known yet
 */
export function workspaceGate(
  hostKind: 'root' | 'console' | 'team' | 'legacy',
  ws: WorkspaceInfo | null | undefined,
  loaded: boolean,
): WorkspaceGate {
  if (ws) return 'gated';
  if (!loaded) return 'loading';
  return hostKind === 'legacy' ? 'open' : 'missing';
}

/**
 * Client section keys that differ from the backend's RBAC catalog. While the catalog is fail-open
 * (legacy) the old keys stay as they are; once gating is closed (a workspace), a wrong key would
 * hide a screen the account may open, so the backend key is asked instead.
 */
export const BACKEND_SECTION: Record<string, string> = {
  media: 'content',
  marketing: 'email_campaigns',
  members: 'membership',
  shipping: 'settings',
};

const EXTRA_PATHS: [string, FeatureKey][] = [
  ['/add-product', FEATURE.products],
  ['/add-hero', FEATURE.hero],
  ['/get-hero', FEATURE.hero],
  ['/get-promo', FEATURE.promo],
  ['/email-segments', FEATURE.emailCampaigns],
  ['/add-archive', FEATURE.archive],
  ['/timeline', FEATURE.archive],
  ['/custom-orders', FEATURE.orders],
  ['/add-model', FEATURE.models],
  ['/add-fitting', FEATURE.fittings],
  ['/add-tech-card', FEATURE.techCards],
  ['/production-runs', FEATURE.production],
  ['/inbox', FEATURE.tasks],
  ['/me', FEATURE.core],
  ['/people', FEATURE.core],
];

function under(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

/** The feature a path belongs to ('' when none: always reachable). */
export function featureForPath(
  pathname: string,
  items: { route: string; feature?: FeatureGate }[],
): FeatureGate {
  // the longest route wins: /tech-cards before /t…, /accounting/bank before /accounting
  const all: [string, FeatureGate][] = [
    ...items
      .filter((i) => i.feature && i.feature.length)
      .map((i) => [i.route, i.feature as FeatureGate] as [string, FeatureGate]),
    ...EXTRA_PATHS,
  ].sort((a, b) => b[0].length - a[0].length);
  const hit = all.find(([route]) => route !== '/' && under(pathname, route));
  return hit ? hit[1] : '';
}

/** What a path needs to open: the nav item's section and super-only rule. */
export interface PathAccess {
  section?: string | readonly string[];
  superOnly?: boolean;
}

/**
 * The access a path belongs to (null when no nav item owns it: always reachable). The longest
 * route wins, as in `featureForPath`; a screen with no nav item of its own (`/add-model`,
 * `/timeline`) takes the item that shares its feature.
 */
export function accessForPath(
  pathname: string,
  items: (PathAccess & { route: string; feature?: FeatureGate })[],
): PathAccess | null {
  const owns = (i: PathAccess) => !!(i.section?.length || i.superOnly);
  // `core` (`/me`, `/people`) belongs to everyone: never borrowed from a core item's section
  const byFeature = (f: FeatureKey) =>
    f === FEATURE.core ? undefined : items.find((i) => owns(i) && i.feature === f);
  // every item takes part, so a longer route without a section is not shadowed by a shorter one
  const all: [string, PathAccess][] = [
    ...items.map((i) => [i.route, i] as [string, PathAccess]),
    ...EXTRA_PATHS.flatMap(([route, f]) => {
      const item = byFeature(f);
      return item ? [[route, item] as [string, PathAccess]] : [];
    }),
  ].sort((a, b) => b[0].length - a[0].length);
  const hit = all.find(([route]) => route !== '/' && under(pathname, route));
  if (!hit || !owns(hit[1])) return null;
  return { section: hit[1].section, superOnly: hit[1].superOnly };
}

import { classifyPathname, isWorkspaceSlug } from 'constants/routes';

// Which product this tab is, read from its address. Path-based workspaces exist only on the root
// of a configured base. Any other address is legacy: admin[.beta].grbpwr.com, localhost, preview
// aliases, and every host when no base is configured. A legacy tab keeps the admin at `/` for the
// default team and behaves exactly as it did before path-based workspaces existed.

export type HostKind = 'root' | 'console' | 'team' | 'legacy';

export interface HostInfo {
  kind: HostKind;
  /** The route workspace slug; `VITE_DEFAULT_TEAM` on a legacy host; '' otherwise. */
  slug: string;
  /** The lekalo base domain ('' when the build has none). */
  base: string;
}

export type RouteTree = 'admin' | 'console' | 'global';

export interface HostRouting {
  host: HostInfo;
  routeTree: RouteTree;
  /** BrowserRouter basename. Absent for global, console, and legacy routes. */
  basename?: string;
  /** Path seen by route-local boot logic after the optional workspace basename. */
  pathname: string;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

function normalize(name: string): string {
  return name.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

export function resolveHost(hostname: string, base: string, defaultTeam: string): HostInfo {
  const host = normalize(hostname);
  const b = normalize(base);
  const legacy: HostInfo = { kind: 'legacy', slug: normalize(defaultTeam), base: b };
  if (!b) return legacy;
  if (host === b) return { kind: 'root', slug: '', base: b };
  const suffix = `.${b}`;
  if (!host.endsWith(suffix)) return legacy;
  const label = host.slice(0, -suffix.length);
  if (!LABEL.test(label)) return legacy;
  if (label === 'console') return { kind: 'console', slug: '', base: b };
  return legacy;
}

/** The single host/path decision: only a configured base root reads a workspace from the path. */
export function routingForHost(host: HostInfo, pathname: string): HostRouting {
  const pagePathname = pathname || '/';
  if (host.kind === 'console') {
    return { host, routeTree: 'console', pathname: pagePathname };
  }
  if (host.kind !== 'root') {
    return { host, routeTree: 'admin', pathname: pagePathname };
  }

  const route = classifyPathname(pagePathname);
  if (route.kind === 'global') {
    return { host, routeTree: 'global', pathname: pagePathname };
  }
  return {
    host: { kind: 'team', slug: route.slug, base: host.base },
    routeTree: 'admin',
    basename: `/${route.slug}`,
    pathname: route.pathname,
  };
}

/** Applies the shared host/path routing decision and returns its host identity. */
export function hostForPath(host: HostInfo, pathname: string): HostInfo {
  return routingForHost(host, pathname).host;
}

// The product's own base domains, longest first: `beta.lekalo.studio` is the beta root, never the
// team "beta" of the prod base (that address is reserved on the server).
const KNOWN_BASES = ['beta.lekalo.studio', 'lekalo.studio'];

/** The known base this hostname sits on ('' when none). */
export function knownBase(hostname: string): string {
  const host = normalize(hostname);
  return KNOWN_BASES.find((b) => host === b || host.endsWith(`.${b}`)) ?? '';
}

function currentHostname(): string {
  const dev = import.meta.env.DEV ? import.meta.env.VITE_DEV_HOST : undefined;
  if (dev) return String(dev);
  return typeof window === 'undefined' ? '' : String(window.location.hostname ?? '');
}

let cached: HostRouting | null = null;

/** The host, route tree, and optional workspace basename of this tab. */
export function currentRouting(): HostRouting {
  if (!cached) {
    const hostname = currentHostname();
    cached = routingForHost(
      resolveHost(
        hostname,
        String(import.meta.env.VITE_BASE_DOMAIN || knownBase(hostname)),
        String(import.meta.env.VITE_DEFAULT_TEAM ?? ''),
      ),
      typeof window === 'undefined' ? '/' : String(window.location.pathname ?? '/'),
    );
  }
  return cached;
}

/** The host and route workspace of this tab. A workspace switch performs a page navigation. */
export function currentHost(): HostInfo {
  return currentRouting().host;
}

export function useHost(): HostInfo {
  return currentHost();
}

/** True on any lekalo host (root, console, team); false on a legacy one. */
export function isLekaloHost(h: HostInfo = currentHost()): boolean {
  return h.kind !== 'legacy';
}

/** Browser chrome follows the product host even when deployment-time title config is absent. */
export function titleForHost(h: HostInfo, fallback: string): string {
  return isLekaloHost(h) ? 'lekalo' : fallback;
}

function protocol(): string {
  return typeof window === 'undefined' ? 'https:' : window.location.protocol;
}

function origin(h: HostInfo): string {
  if (typeof window !== 'undefined') return window.location.origin;
  return h.base ? `${protocol()}//${h.base}` : '';
}

/** A router-bypassing workspace path on the current origin. Legacy routes stay at the root. */
export function workspacePath(
  path = '/',
  slug = currentHost().slug,
  h: HostInfo = currentHost(),
): string {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  if (h.kind === 'legacy' && slug === h.slug) return suffix;
  return slug ? `/${slug}${suffix}` : suffix;
}

/** A team's path on this same origin. */
export function teamUrl(slug: string, path = '/', h: HostInfo = currentHost()): string {
  return `${origin(h)}${workspacePath(path, slug, h)}`;
}

/** A workspace slug accepted by the server. */
export function isTeamSlug(slug: string): boolean {
  return isWorkspaceSlug(slug);
}

/**
 * `url` when it is an https address on this contour's one root origin, with no port or credentials;
 * '' otherwise. A server's fallback address is followed only through this.
 */
export function contourUrl(url: string | null | undefined, h: HostInfo = currentHost()): string {
  if (!url || !h.base) return '';
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return '';
  }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return '';
  const host = normalize(u.hostname);
  const base = normalize(h.base);
  return host === base ? u.href : '';
}

/**
 * A page of this product to reopen after a hand-off, or '' when `path` is not one: it must stay on
 * the origin it is opened on (`/…`, never `//host` or `/\host`), carry no control character or
 * backslash, and not be the hand-off page itself (`/auth…`, which would spend a second code).
 */
export function safeNext(path: string | null | undefined): string {
  if (!path || path.length > 2048) return '';
  if (!path.startsWith('/') || path.startsWith('//')) return '';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return '';
  if (/^\/auth(?:[/?#]|$)/.test(path)) return '';
  return path;
}

/** A root page on this same origin. */
export function rootUrl(path = '/', h: HostInfo = currentHost()): string {
  return `${origin(h)}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Leave for another host (hand-off). A dev build that only pretends to be a host keeps the path and
 * fragment on its own origin, so the flow can be walked on localhost. `replace`: this page leaves
 * the history (Back skips it), as a page that only passes the tab on wants.
 */
export function goToUrl(url: string, opts?: { replace?: boolean }): void {
  const go = (to: string) =>
    opts?.replace ? window.location.replace(to) : window.location.assign(to);
  if (import.meta.env.DEV && import.meta.env.VITE_DEV_HOST) {
    try {
      const u = new URL(url);
      if (u.host !== window.location.host) {
        go(`${window.location.origin}${u.pathname}${u.search}${u.hash}`);
        return;
      }
    } catch {
      /* not a URL: fall through */
    }
  }
  go(url);
}

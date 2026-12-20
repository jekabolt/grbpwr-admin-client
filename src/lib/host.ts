// Which product this tab is, read from its address. One build serves every host:
//   <base>            root — the sign-up sheet and log in (beta.lekalo.studio)
//   console.<base>    the operator's console
//   <slug>.<base>     one team's workspace (one label only)
//   anything else     legacy: admin[.beta].grbpwr.com, localhost, preview aliases — team #1
// `VITE_BASE_DOMAIN` names the base. A build without it falls back to the product's own domains
// (KNOWN_BASES), so on any other host every tab is legacy and the app behaves exactly as before
// teams existed. `VITE_DEV_HOST` (dev builds only) pretends to be
// another host so one `yarn dev` can show the root, a team or the console.

export type HostKind = 'root' | 'console' | 'team' | 'legacy';

export interface HostInfo {
  kind: HostKind;
  /** The team slug on a team host; `VITE_DEFAULT_TEAM` on a legacy host; '' otherwise. */
  slug: string;
  /** The lekalo base domain ('' when the build has none). */
  base: string;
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
  return { kind: 'team', slug: label, base: b };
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
  return typeof window === 'undefined' ? '' : window.location.hostname;
}

let cached: HostInfo | null = null;

/** The host of this tab. It cannot change without a page load, so it is read once. */
export function currentHost(): HostInfo {
  if (!cached) {
    const hostname = currentHostname();
    cached = resolveHost(
      hostname,
      String(import.meta.env.VITE_BASE_DOMAIN || knownBase(hostname)),
      String(import.meta.env.VITE_DEFAULT_TEAM ?? ''),
    );
  }
  return cached;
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

/** `https://<slug>.<base><path>` — a team's own address. */
export function teamUrl(slug: string, path = '/', h: HostInfo = currentHost()): string {
  return `${protocol()}//${slug}.${h.base}${path}`;
}

/** A team address: exactly one DNS label (what `<slug>.<base>` can carry). */
export function isTeamSlug(slug: string): boolean {
  return slug.length <= 63 && LABEL.test(slug) && slug === slug.toLowerCase();
}

/**
 * `url` when it is an https address of this contour: the base itself or one team label on it, no
 * port, no credentials, and not a neighbouring contour (the beta base seen from the prod base, a
 * longer KNOWN_BASES entry); '' otherwise. A server's fallback address is followed only through this.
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
  if (host === base) return u.href;
  if (!host.endsWith(`.${base}`)) return '';
  const label = host.slice(0, -base.length - 1);
  if (!isTeamSlug(label) || KNOWN_BASES.includes(host)) return '';
  return u.href;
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

/** `https://<base><path>` — the root (sign-up sheet). */
export function rootUrl(path = '/', h: HostInfo = currentHost()): string {
  return `${protocol()}//${h.base}${path}`;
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

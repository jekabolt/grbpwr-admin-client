import { isWorkspaceAddress } from './constants/workspace-slug';

export interface LegacyLocationLike {
  hostname: string;
  pathname: string;
  search: string;
  hash: string;
}

// Keep bootstrap independent of the app bundle. Test the longer beta base first.
const KNOWN_BASES = ['beta.lekalo.studio', 'lekalo.studio'] as const;

const PUBLIC_SHARE_PATH = /^\/(?:p|r|f|fd)\/[^/]+\/?$/;
const DEAD_HANDOFF_PATH = /^\/auth(?:\/enter)?\/?$/;

function normalizedHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

function legacyMemberHost(hostname: string): { base: string; slug: string } | null {
  const host = normalizedHostname(hostname);

  for (const base of KNOWN_BASES) {
    if (host === base) return null;

    const suffix = `.${base}`;
    if (!host.endsWith(suffix)) continue;

    const slug = host.slice(0, -suffix.length);
    if (!isWorkspaceAddress(slug)) return null;

    return { base, slug };
  }

  return null;
}

/** Return the canonical one-origin address for an old member host, or null to stay put. */
export function legacyRedirectTarget(location: LegacyLocationLike): string | null {
  const member = legacyMemberHost(location.hostname);
  if (!member || !location.pathname.startsWith('/')) return null;

  const origin = `https://${member.base}`;
  if (DEAD_HANDOFF_PATH.test(location.pathname)) {
    return `${origin}/${member.slug}/${location.search}`;
  }
  if (PUBLIC_SHARE_PATH.test(location.pathname)) {
    return `${origin}${location.pathname}${location.search}${location.hash}`;
  }
  return `${origin}/${member.slug}${location.pathname}${location.search}${location.hash}`;
}

// This is the only HTML entry. The application chunk is requested only after the redirect check,
// so an old member host cannot render or begin application API work before navigation starts.
if (typeof window !== 'undefined') {
  const target = legacyRedirectTarget(window.location);
  if (target) window.location.replace(target);
  else void import('./index');
}

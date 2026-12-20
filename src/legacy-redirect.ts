export interface LegacyLocationLike {
  hostname: string;
  pathname: string;
  search: string;
  hash: string;
}

const SLUG_LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

// Copied, rather than imported, because this bootstrap must stay independent of the routing work:
// src/lib/host.ts lines 21-25 define label/host normalization, lines 41-48 define the only fixed
// bases (no local or preview base), and lines 1-5 and 37 identify `console` as the operator host.
const KNOWN_BASES = ['beta.lekalo.studio', 'lekalo.studio'] as const;

// The infrastructure/global labels are the reserved list in lanes/00-COMMON.md. `grbpwr` is the
// one grandfathered member host and is intentionally allowed below.
const NON_MEMBER_LABELS = new Set(
  `about account accounts admin api app assets auth backend beta billing blog bounce careers cdn
  changelog confirm console contact dev docs download enterprise features files grbpwr help home imap
  integrations invite join legal lekalo login logout mail media-proxy new oauth our-story overview
  partners press pricing privacy profile public register resend reset restore robots rsend security
  send settings shop signin signout signup sitemap smtp src sso staging static status support team
  teams terms ui-kit unsubscribe verify vpn welcome well-known workspace workspaces www zoho`.split(
    /\s+/,
  ),
);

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
    if (
      slug.length > 63 ||
      slug.startsWith('xn--') ||
      !SLUG_LABEL.test(slug) ||
      (slug !== 'grbpwr' && NON_MEMBER_LABELS.has(slug))
    ) {
      return null;
    }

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

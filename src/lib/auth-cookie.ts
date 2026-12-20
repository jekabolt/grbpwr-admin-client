import { currentHost, type HostInfo } from 'lib/host';

// The cookies the product's hosts share for sign-in (components/auth/handshake.ts, api/api.ts): all
// on the base domain, so every host of one contour reads them. Beta's base sits under prod's
// (`beta.lekalo.studio` under `lekalo.studio`), so prod's cookies reach beta as well: a mark a
// contour must not take from the other carries the contour in its name (envName).

/** `document.cookie` in the browser; a fake in tests. */
export interface CookieJar {
  read(): string;
  write(cookie: string): void;
}

export const browserJar: CookieJar = {
  read: () => (typeof document === 'undefined' ? '' : document.cookie),
  write: (cookie) => {
    if (typeof document !== 'undefined') document.cookie = cookie;
  },
};

/** The cookie's domain: the base when this tab sits on it, '' for one origin (dev, a bare name). */
export function cookieDomain(h: HostInfo, hostname: string, devHost: boolean): string {
  if (devHost || !h.base.includes('.')) return '';
  const host = hostname.toLowerCase();
  return host === h.base || host.endsWith(`.${h.base}`) ? h.base : '';
}

export function cookieAttributes(maxAge: number): string {
  const loc = typeof window === 'undefined' ? null : window.location;
  const devHost = !!(import.meta.env.DEV && import.meta.env.VITE_DEV_HOST);
  const domain = loc ? cookieDomain(currentHost(), loc.hostname, devHost) : '';
  return [
    'Path=/',
    `Max-Age=${maxAge}`,
    'SameSite=Lax',
    ...(domain ? [`Domain=${domain}`] : []),
    ...(loc?.protocol === 'https:' ? ['Secure'] : []),
  ].join('; ');
}

export function readCookie(jar: CookieJar, name: string): string {
  for (const part of jar.read().split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return '';
}

/** `name` for this contour: `lk_su` → `lk_su_beta_lekalo_studio` on beta, `…_lekalo_studio` on prod. */
export function envName(name: string, base = currentHost().base): string {
  return `${name}_${base.toLowerCase().replace(/[^a-z0-9]/g, '_') || 'local'}`;
}

import { safeNext } from 'lib/host';
const NEXT_KEY = 'lekalo.root.next';
const NEXT_TTL_MS = 10 * 60_000;
export const invitePath = (slug: string) => '/invite/' + encodeURIComponent(slug);

/** The root page to reopen after the next log in (this tab, ten minutes). */
export function rememberRootNext(path: string, now = Date.now()): void {
  try {
    sessionStorage.setItem(NEXT_KEY, JSON.stringify({ path, at: now }));
  } catch {
    /* lands on the list */
  }
}

/** The page rememberRootNext kept, once; '' when none or stale. */
export function takeRootNext(now = Date.now()): string {
  try {
    const raw = sessionStorage.getItem(NEXT_KEY);
    sessionStorage.removeItem(NEXT_KEY);
    const v = raw ? (JSON.parse(raw) as { path?: unknown; at?: unknown }) : null;
    if (!v || typeof v.path !== 'string' || typeof v.at !== 'number') return '';
    if (now - v.at > NEXT_TTL_MS || now < v.at) return '';
    return safeNext(v.path);
  } catch {
    return '';
  }
}

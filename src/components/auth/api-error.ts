// What a failed backend call says, read from the error api.ts throws.

export function errStatus(e: unknown): number {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === 'number' ? s : 0;
}

export function errMessage(e: unknown): string {
  return e instanceof Error ? e.message.toLowerCase() : '';
}

/** A refusal the person can fix (bad code, wrong password) — not the server being down. */
export function isRefusal(e: unknown): boolean {
  const s = errStatus(e);
  return s >= 400 && s < 500;
}

/**
 * The right password on a team's address of an account that is not a member there (removed,
 * declined, never joined). An older server answers a plain refusal instead: `wrong password`.
 */
export function isNotMember(e: unknown): boolean {
  return errStatus(e) === 403 && errMessage(e).includes('not_member');
}

/** `#token=…` / `#code=…` from the address fragment. */
export function hashParamFrom(hash: string, name: string): string {
  return new URLSearchParams(hash.replace(/^#/, '')).get(name) ?? '';
}

export function hashParam(name: string): string {
  return typeof window === 'undefined' ? '' : hashParamFrom(window.location.hash, name);
}

/** Drop the fragment so a one-time token never sits in history or a shared screenshot. */
export function clearHash(): void {
  if (typeof window === 'undefined' || !window.location.hash) return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

const EMAIL_KEY = 'lekalo.email';

export function rememberEmail(email: string): void {
  try {
    sessionStorage.setItem(EMAIL_KEY, email);
  } catch {
    /* private window */
  }
}

export function rememberedEmail(): string {
  try {
    return sessionStorage.getItem(EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

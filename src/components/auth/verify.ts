import type { VerifyEmailResponse } from 'api/proto-http/auth';
/** The person and the expiry (unix seconds) of a platform token; null when it carries neither. */
export function tokenClaims(token: string | null): { uid: string; exp: number } | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const c = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))) as {
      uid?: unknown;
      exp?: unknown;
    };
    const uid = typeof c.uid === 'number' || typeof c.uid === 'string' ? String(c.uid) : '';
    const exp = typeof c.exp === 'number' && Number.isFinite(c.exp) ? c.exp : 0;
    return uid && exp ? { uid, exp } : null;
  } catch {
    return null;
  }
}

export function keptRoot(
  stored: string | null,
  fresh: string,
  nowMs = Date.now(),
): 'same' | 'other' | 'fresh' {
  const s = tokenClaims(stored);
  if (!s) return 'fresh';
  const f = tokenClaims(fresh);
  if (!f || s.uid !== f.uid) return 'other';
  if (s.exp * 1000 <= nowMs + 60_000) return 'fresh';
  return s.exp >= f.exp ? 'same' : 'fresh';
}

export type AfterVerify =
  | { kind: 'signed-in'; token: string }
  | { kind: 'awaiting'; slug: string }
  | { kind: 'login' };

/**
 * A confirmed email: with a root token the person is signed in and lands on their teams (the new
 * team there as `awaiting approval`). A server without the token answers as before — the team
 * waits for the operator (its address) or the person leaves for the team host.
 */
export function afterVerify(r: VerifyEmailResponse, fallbackSlug: string): AfterVerify {
  if (r.rootToken) return { kind: 'signed-in', token: r.rootToken };
  if (r.awaitingApproval) return { kind: 'awaiting', slug: r.teamSlug || fallbackSlug };
  return { kind: 'login' };
}

/**
 * Whether a confirmation signs the person in in this browser: only where it started (`local`) and
 * never over another person's log in (`stored`). `keep`: the same person's token is already the
 * better one. An old server's answer has no token (`fresh` empty): any stored log in blocks it.
 */
export function signInHere(
  stored: string | null,
  fresh: string,
  local: boolean,
  nowMs = Date.now(),
): 'write' | 'keep' | 'no' {
  if (!local) return 'no';
  if (!stored) return 'write';
  if (!fresh) return 'no';
  const kept = keptRoot(stored, fresh, nowMs);
  if (kept === 'other') return 'no';
  return kept === 'same' ? 'keep' : 'write';
}

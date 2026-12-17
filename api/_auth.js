import { createHash } from 'node:crypto';

// The door of the Vercel functions that spend our money (the OpenRouter key, the proxy's
// bandwidth): only a signed-in admin passes. The token is the one the API calls carry
// (`Grpc-Metadata-Authorization: Bearer …`); the backend's "who am I" decides whether it is alive.
// A yes is remembered for a minute per token, a no is never remembered. Anything but a clear
// answer from the backend (down, slow, not configured) shuts the door: nothing is spent on a guess.

export const AUTH_CACHE_TTL_MS = 60_000;
export const AUTH_CHECK_TIMEOUT_MS = 5_000;
const AUTH_CACHE_MAX = 500;
const WHOAMI_PATH = '/api/admin/accounts/me';

const accepted = new Map(); // sha256(token) → expiry (ms)

/** Test hook: forget every remembered yes. */
export function resetAuthCache() {
  accepted.clear();
}

function header(req, name) {
  const v = req?.headers?.[name];
  return Array.isArray(v) ? v[0] : typeof v === 'string' ? v : '';
}

/** The bearer token the request carries, or '' (the gateway header first, plain Authorization second). */
export function bearerToken(req) {
  const raw = header(req, 'grpc-metadata-authorization') || header(req, 'authorization');
  const m = /^Bearer\s+(\S+)\s*$/i.exec(raw.trim());
  return m ? m[1] : '';
}

/** The backend base the token is checked against; '' when the deploy has none. */
export function authBackend(env = process.env) {
  return String(env.ADMIN_AUTH_URL || env.VITE_SERVER_URL || '')
    .trim()
    .replace(/\/+$/, '');
}

/** Workspace slugs whose admins may spend the Vercel functions' keys (env ADMIN_AUTH_WORKSPACES, default grbpwr). */
export function allowedWorkspaces(env = process.env) {
  const raw = String(env.ADMIN_AUTH_WORKSPACES || 'grbpwr');
  return new Set(
    raw
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * 'ok' | 'unauthorized' | 'unavailable'. `fetchImpl` and `now` are test seams.
 */
export async function checkAdminToken(
  token,
  { env = process.env, fetchImpl = fetch, now = Date.now } = {},
) {
  if (!token) return 'unauthorized';
  const key = createHash('sha256').update(token).digest('hex');
  const until = accepted.get(key);
  if (until && until > now()) return 'ok';
  if (until) accepted.delete(key);

  const base = authBackend(env);
  if (!base) return 'unavailable';

  let resp;
  try {
    resp = await fetchImpl(`${base}${WHOAMI_PATH}`, {
      method: 'GET',
      headers: { 'Grpc-Metadata-Authorization': `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(AUTH_CHECK_TIMEOUT_MS),
    });
  } catch {
    return 'unavailable';
  }
  if (resp.status === 401 || resp.status === 403) return 'unauthorized';
  if (!resp.ok) return 'unavailable';

  // A live token is not enough: the OpenRouter key is grbpwr's, so only grbpwr's workspace (or the
  // single-tenant backend, which reports no workspace) may spend it. Another team's token, or a
  // read-only workspace, is refused; their AI goes through the backend router and its monthly cap.
  let body;
  try {
    body = await resp.json();
  } catch {
    return 'unavailable';
  }
  const ws = body && typeof body === 'object' ? body.workspace : undefined;
  if (ws) {
    const slug = String(ws.slug || '').trim().toLowerCase();
    if (!allowedWorkspaces(env).has(slug) || ws.readOnly === true || ws.read_only === true) {
      return 'unauthorized';
    }
  }

  if (accepted.size >= AUTH_CACHE_MAX) accepted.clear();
  accepted.set(key, now() + AUTH_CACHE_TTL_MS);
  return 'ok';
}

/**
 * Answers 401/503 itself and returns false when the caller must stop; true when an admin is signed in.
 */
export async function requireAdmin(req, res, deps) {
  const verdict = await checkAdminToken(bearerToken(req), deps);
  if (verdict === 'ok') return true;
  const status = verdict === 'unauthorized' ? 401 : 503;
  const message = verdict === 'unauthorized' ? 'Sign in required' : 'Sign-in check unavailable';
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error: message }));
  return false;
}

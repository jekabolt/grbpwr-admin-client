import {
  complete,
  dataUrlBlob,
  DIRECT_MIN_BYTES,
  DirectError,
  DirectUnavailable,
  presign,
  putToBucket,
} from 'lib/direct-upload';
import { reportApiError } from 'lib/observability';
import { emitWorkspaceSignal, signalOf } from 'lib/workspace/events';
import {
  forgetDevice,
  onRefusedSignIn,
  pageMatchesStorage,
  memberPage,
  pageScope,
  pageRootToken,
  teamHeader,
} from './auth-headers';
import { createAdminServiceClient } from './proto-http/admin';
import { createAuthServiceClient } from './proto-http/auth';
import { createFrontendServiceClient } from './proto-http/frontend';
import {
  blockedRequest,
  leave,
  endAccount,
  pageLeaving,
  noteAuthOk,
  noteAuthStatus,
  onRefreshSession,
  requestHeaders,
  sessionSignal,
} from './session';
import { requestScope } from './request-scope';

interface RequestHandlerParams {
  path: string;
  method: string;
  body: string | null;
}

interface ProtoMetaParams {
  service: string;
  method: string;
}

// A seam row outlives the page that accepted it (L16): the browser finishes a keepalive request after
// the tab is gone, up to 64 KiB across the page. The whole-card body is over that, and stays ordinary.
// A log out too: the page leaves at once (signOutDevice). And a profile name written as its page goes
// (my profile's autosave).
const OUTLIVES_THE_PAGE = new Set([
  'ChangeTechCardSeams',
  'UpsertTechCardSeams',
  'DeleteTechCardSeams',
  'SignOut',
  'UpdateMyProfile',
]);
const KEEPALIVE_MAX_CHARS = 20_000;
// A 401 from these ends the session. Not `api/auth/` (a wrong password is a 401 there too) and not
// `api/frontend/` (the shop's customer session, not this one).
const SESSION_GUARDED = /^\/?api\/(admin|platform)\//;

const outlivesThePage = (meta: ProtoMetaParams | undefined, body: string | null): boolean =>
  !!meta && OUTLIVES_THE_PAGE.has(meta.method) && (body?.length ?? 0) <= KEEPALIVE_MAX_CHARS;

/**
 * A large picture (UploadContentImage carries it as a data: URL) goes straight to the bucket and
 * is then recorded by `/api/content/image-complete`, with the same answer as the RPC: Safari
 * stalls large POSTs to the API (lib/direct-upload). `undefined` = the direct road is closed and
 * nothing was recorded: the caller sends the RPC as before.
 */
async function directContentImage(body: string | null, signal?: AbortSignal): Promise<unknown> {
  if (!body || body.length < DIRECT_MIN_BYTES) return undefined;
  let req: { rawB64Image?: string; preserveOriginal?: boolean; fileName?: string };
  try {
    req = JSON.parse(body);
  } catch {
    return undefined;
  }
  const blob = req.rawB64Image ? dataUrlBlob(req.rawB64Image) : null;
  if (!blob) return undefined;
  try {
    const ticket = await presign(
      'content',
      { name: req.fileName || 'image', type: blob.type, size: blob.size },
      signal,
    );
    await putToBucket(ticket, blob, { signal });
    return await complete(
      '/api/content/image-complete',
      {
        token: ticket.token,
        file_name: req.fileName ?? '',
        preserve_original: req.preserveOriginal === true,
      },
      signal,
    );
  } catch (e) {
    if (e instanceof DirectUnavailable) return undefined;
    if (e instanceof DirectError) {
      const err = new Error(e.message) as Error & { status?: number };
      err.status = e.status;
      reportApiError(err, { route: 'direct.UploadContentImage', status: e.status, method: 'POST' });
      throw err;
    }
    throw e;
  }
}

const send = async (
  { path, method, body }: RequestHandlerParams,
  signal?: AbortSignal,
  meta?: ProtoMetaParams,
  extra?: Record<string, string>,
) => {
  const scope = requestScope(meta);
  const ending = meta?.method === 'SignOut' && extra;
  if (import.meta.env.DEV && import.meta.env.VITE_AUTH_STUB && meta) {
    if (!ending && !requestHeaders(scope)) return blockedRequest;
    const { stubAnswer } = await import('components/auth/dev-stub');
    return stubAnswer(meta.method, body, path);
  }

  if (meta?.method === 'UploadContentImage') {
    const session = sessionSignal();
    const direct = await directContentImage(
      body,
      signal ? AbortSignal.any([signal, session]) : session,
    );
    if (direct !== undefined) return direct;
    if (session.aborted) return blockedRequest;
  }

  // Take the RPC headers only after the direct upload has yielded.
  const sessionHeaders = ending ? {} : requestHeaders(scope);
  if (!sessionHeaders) return blockedRequest;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...sessionHeaders,
    ...extra,
  };

  try {
    const baseUrl = (import.meta.env.VITE_SERVER_URL || '').replace(/\/$/, '');
    const url = `${baseUrl}/${path}`;
    const response = await fetch(url, {
      method,
      headers,
      body,
      signal,
      keepalive: outlivesThePage(meta, body),
    });

    console.log('[BE] response: ', response.status, response.statusText);

    if (!ending && memberPage && (pageLeaving.aborted || !pageMatchesStorage())) {
      leave();
      return blockedRequest;
    }
    if (
      memberPage &&
      scope === 'root' &&
      response.status === 401 &&
      pageRootToken() &&
      headers['Grpc-Metadata-Authorization'] === 'Bearer ' + pageRootToken()
    ) {
      endAccount();
      return blockedRequest;
    }
    if (
      SESSION_GUARDED.test(path) ||
      (meta?.service === 'AuthService' &&
        (scope === 'workspace' || (scope === 'profileReturn' && typeof pageScope === 'object')) &&
        meta.method !== 'RefreshTeamSession')
    ) {
      const sent = headers['Grpc-Metadata-Authorization'] ?? '';
      noteAuthStatus(response.status, sent);
      if (response.ok && sent) noteAuthOk();
    }

    if (!response.ok) {
      let msg = `Error: ${response.status} - ${response.statusText}`;
      // google.rpc.Status details (grpc-gateway) carry BadRequest.fieldViolations — keep them so
      // forms can pin server validation errors on the exact field (see utils/field-errors.ts).
      let details: unknown[] | undefined;
      try {
        const text = await response.text();
        if (text) {
          if (response.headers.get('content-type')?.includes('application/json')) {
            const json = JSON.parse(text) as Record<string, unknown>;
            const s = ['message', 'error', 'detail']
              .map((k) => json[k])
              .find((v) => typeof v === 'string');
            if (s) msg = s as string;
            if (Array.isArray(json.details)) details = json.details;
          } else {
            msg = text;
          }
        }
      } catch {
        /* keep default */
      }
      const err = new Error(msg) as Error & { status?: number; details?: unknown[] };
      err.status = response.status;
      err.details = details;
      const signal = signalOf(msg, response.status);
      if (signal) emitWorkspaceSignal(signal);
      reportApiError(err, {
        route: meta ? `${meta.service}.${meta.method}` : path.split('?')[0],
        status: response.status,
        method,
      });
      throw err;
    }

    const answer = await response.json();
    if (!ending && memberPage && (pageLeaving.aborted || !pageMatchesStorage())) {
      leave();
      return blockedRequest;
    }
    return answer;
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error(`Request failed: ${error}`);
  }
};

export const requestHandler = (params: RequestHandlerParams, meta?: ProtoMetaParams) =>
  send(params, undefined, meta);

/**
 * The admin client whose calls `signal` cancels: the generated client takes no `AbortSignal` of its
 * own, so a caller with a deadline (`SuggestPrompts`) builds one of these per call and aborts it —
 * the connection is closed, not merely ignored.
 */
export const abortableAdminService = (signal: AbortSignal) =>
  createAdminServiceClient((params, meta) => send(params, signal, meta));

export const frontendService = createFrontendServiceClient(requestHandler);
export const adminService = createAdminServiceClient(requestHandler);
export const authService = createAuthServiceClient(requestHandler);

/** Capture the account headers before invalidating every workspace on this device. */
export async function signOutDevice(waitMs = 2000): Promise<void> {
  const headers = requestHeaders('device');
  if (!headers) return blockedRequest;
  try {
    forgetDevice();
  } catch {
    // Still ask the server to end the device.
  }
  if (!headers['Grpc-Metadata-Authorization']) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    endSession(headers),
    new Promise<void>((done) => (timer = setTimeout(done, waitMs))),
  ]);
  clearTimeout(timer);
}

/** SignOut device with the headers taken before the token was erased; never throws. */
function endSession(headers: Record<string, string>): Promise<void> {
  return createAuthServiceClient((params, meta) => send(params, undefined, meta, headers))
    .SignOut({ device: true })
    .then(
      () => undefined,
      () => undefined,
    );
}

export function followDeviceSignOut(): void {
  if (memberPage && !pageMatchesStorage()) leave();
}

onRefusedSignIn((token) => {
  void endSession({ 'Grpc-Metadata-Authorization': `Bearer ${token}` });
});

// a 401 to a token a change of rights ended: the server swaps it once for one with the current rights
// (session.ts). Sent with the token the refused request carried; `api/auth/` is not session-guarded,
// so this answer never loops back into noteAuthStatus.
onRefreshSession(async (sentBearer, signal) => {
  const team = teamHeader();
  const headers: Record<string, string> = {
    'Grpc-Metadata-Authorization': sentBearer,
    ...(team ? { 'Grpc-Metadata-X-Team': team } : {}),
  };
  try {
    const r = await createAuthServiceClient((params, meta) =>
      send(params, signal, meta, headers),
    ).RefreshTeamSession({});
    return r.token || null;
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status === 503) throw e;
    if (status !== 401 || typeof pageScope !== 'object' || !pageRootToken()) return null;
    // The workspace session expired independently of a still-live account.
    try {
      const slug = pageScope.team;
      const r = await createAuthServiceClient((params, meta) =>
        send(params, signal, meta),
      ).EnterWorkspace({ teamSlug: slug });
      if (r.team?.slug !== slug) return null;
      return r.token || null;
    } catch (entryError) {
      if ((entryError as { status?: number }).status === 401) endAccount();
      return null;
    }
  }
});

/** Only a proof for SignUp or a newly issued confirmation session for verification/cleanup. */
export const authServiceWith = (headers: Record<string, string>) => {
  const session = sessionSignal();
  return createAuthServiceClient((params, meta) =>
    session.aborted ||
    !meta ||
    (meta.method === 'SignUp'
      ? Object.keys(headers).some((key) => key !== 'Grpc-Metadata-X-Signup-Proof')
      : !['ListMyTeams', 'SignOut'].includes(meta.method) ||
        Object.keys(headers).some((key) => key !== 'Grpc-Metadata-Authorization'))
      ? blockedRequest
      : send(params, undefined, meta, headers),
  );
};

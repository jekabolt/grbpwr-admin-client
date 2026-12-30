import { blockedRequest, requestHeaders } from 'api/session';
import { mediaProxyBase, mediaProxyHeaders, mediaProxyUrl } from './media-proxy';

// Fetch a media object's bytes: direct first, media proxy on a CORS failure — the same
// dance the image cropper does (getCropped.ts). The Spaces CDN serves pattern files
// without CORS headers, so any JS consumer (DXF viewer, nesting) needs this.
// A private team file read by its bare url answers 403 (only signed links open it): that goes
// round through the proxy too, which reads it with the team's own rights.
// `proxyHeaders`: a Web Worker has no localStorage, so its caller hands it the auth headers.

// A pattern token link (`<api>/api/p/<token>`, a tech card pattern mirrored into the library)
// answers with a redirect to a signed bucket url. A fetch cannot follow it (the bucket sends no
// CORS headers, and the proxy refuses an API url), so the JSON hop asks for that url first.
const PATTERN_TOKEN_PATH = /^\/api\/p\/[^/]+\/?$/;

export function isPatternTokenUrl(url: string): boolean {
  try {
    return PATTERN_TOKEN_PATH.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

async function signedUrlOf(url: string, signal?: AbortSignal): Promise<string> {
  const u = new URL(url);
  u.searchParams.set('mode', 'json');
  if (!requestHeaders()) return blockedRequest;
  const res = await fetch(u.toString(), { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`media fetch failed: ${res.status}`);
  const data = (await res.json()) as { url?: string };
  if (!data.url) throw new Error('media fetch failed: no signed url');
  return data.url;
}

export async function fetchMediaBlob(
  rawUrl: string,
  signal?: AbortSignal,
  proxyHeaders?: Record<string, string>,
): Promise<Blob> {
  return (await fetchMediaResponse(rawUrl, signal, proxyHeaders)).blob();
}

// Reading response.blob().arrayBuffer() in a WebKit worker can fail with
// NotReadableError even after a successful download. Use the response bytes
// directly, keeping the same session, token, abort and proxy checks.
export async function fetchMediaBytes(
  rawUrl: string,
  signal?: AbortSignal,
  proxyHeaders?: Record<string, string>,
): Promise<ArrayBuffer> {
  return (await fetchMediaResponse(rawUrl, signal, proxyHeaders)).arrayBuffer();
}

async function fetchMediaResponse(
  rawUrl: string,
  signal?: AbortSignal,
  proxyHeaders?: Record<string, string>,
): Promise<Response> {
  const url = isPatternTokenUrl(rawUrl) ? await signedUrlOf(rawUrl, signal) : rawUrl;
  const viaProxy = () => {
    const current = mediaProxyHeaders();
    if (!current) return blockedRequest;
    const headers = proxyHeaders ?? current;
    return fetch(
      mediaProxyUrl(url),
      Object.keys(headers).length > 0 ? { signal, headers } : { signal },
    );
  };
  let res: Response;
  try {
    if (!requestHeaders()) return blockedRequest;
    res = await fetch(url, { signal });
  } catch (e) {
    // An abort is the caller's deadline, not a CORS wall: it does not go round through the proxy.
    if (signal?.aborted) throw e;
    // TypeError = network/CORS wall.
    res = await viaProxy();
  }
  // 403 on the bare url = a private object; a proxy url that answers 403 is not retried.
  if (res.status === 403 && !url.startsWith(`${mediaProxyBase()}?`)) res = await viaProxy();
  if (!res.ok) throw new Error(`media fetch failed: ${res.status}`);
  return res;
}

// Reuse the proxy's exact storage-host policy. This module imports only pure URL helpers: it does
// not fetch, attach auth, or invoke the serverless handler.
// @ts-expect-error - plain JS helper shared with the Vercel serverless function and Vite.
import { mediaProxyAllowedHosts, validateMediaUrl } from '../../../api/media-proxy.js';

function configuredApiHost(): string {
  const raw = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim();

  try {
    const url = new URL(raw ?? '', globalThis.location?.origin);
    if (
      url.protocol !== 'https:' ||
      url.username !== '' ||
      url.password !== '' ||
      url.port !== ''
    ) {
      return '';
    }
    return url.hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** An embeddable file URL: HTTPS on the configured API or canonical storage hosts. */
export function isTrustedFileUrl(rawUrl?: string): boolean {
  const allowedHosts = new Set(mediaProxyAllowedHosts() as Set<string>);
  const apiHost = configuredApiHost();
  if (apiHost) allowedHosts.add(apiHost);
  return validateMediaUrl((rawUrl ?? '').trim(), allowedHosts) !== null;
}

import { isWorkspaceAddress } from '../src/constants/workspace-slug';
import type { IncomingHttpHeaders } from 'node:http';

/** Mirror the configured beta team for same-origin requests from the local Vite tab only. */
export function localTeamOrigin(
  target: string,
  devHost: string | undefined,
  team: string | undefined,
  { headers, socket }: { headers: IncomingHttpHeaders; socket: { remoteAddress?: string } },
): string | undefined {
  // Team subdomains are redirect-only. The API checks the root origin and the
  // request's workspace header separately. Both must be configured locally.
  if (target !== 'https://api.beta.lekalo.studio' || devHost !== 'beta.lekalo.studio') return;
  if (!team || !isWorkspaceAddress(team) || headers['grpc-metadata-x-team'] !== team) return;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress ?? '')) return;
  if (!headers.host || !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(headers.host)) return;
  if (headers.origin !== 'http://' + headers.host || headers['sec-fetch-site'] !== 'same-origin')
    return;
  return 'https://' + devHost;
}

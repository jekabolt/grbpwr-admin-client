import type { IncomingHttpHeaders } from 'node:http';

/** Mirror the configured beta team for same-origin requests from the local Vite tab only. */
export function localTeamOrigin(
  target: string,
  devHost: string | undefined,
  { headers, socket }: { headers: IncomingHttpHeaders; socket: { remoteAddress?: string } },
): string | undefined {
  if (target !== 'https://api.beta.lekalo.studio' || !devHost) return;
  const team = /^([a-z0-9][a-z0-9-]*)\.beta\.lekalo\.studio$/.exec(devHost)?.[1];
  if (!team || team === 'console' || headers['grpc-metadata-x-team'] !== team) return;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress ?? '')) return;
  if (!headers.host || !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(headers.host)) return;
  if (headers.origin !== 'http://' + headers.host || headers['sec-fetch-site'] !== 'same-origin')
    return;
  return 'https://' + devHost;
}

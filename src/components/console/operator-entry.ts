import { authService } from 'api/api';
import { deviceGeneration, writeOperatorToken } from 'api/auth-headers';
import { takeHandshake } from 'components/auth/handshake';
import { isWorkspaceAddress } from 'constants/workspace-slug';
import { currentHost } from 'lib/host';

export function operatorUrl(slug: string, code: string, host = currentHost()): string {
  if (host.kind !== 'console' || !host.base || !isWorkspaceAddress(slug) || !code)
    throw new Error('no access');
  return 'https://' + host.base + '/' + slug + '/_operator#' + new URLSearchParams({ code });
}

export async function exchangeOperator(hash: string): Promise<boolean> {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const code = params.get('code');
  const verifier = takeHandshake(params.get('hs') ?? '');
  if (!code || !verifier || currentHost().kind !== 'team') return false;
  const gen = deviceGeneration();
  const result = await authService.ExchangeOperatorEntry({ code, verifier });
  return !!result.token && writeOperatorToken(result.token, gen);
}

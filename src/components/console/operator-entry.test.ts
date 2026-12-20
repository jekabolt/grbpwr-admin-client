import { describe, expect, it, vi } from 'vitest';
import { operatorUrl, exchangeOperator } from './operator-entry';
import { resolveHost } from 'lib/host';
import { authService } from 'api/api';
import { writeOperatorToken } from 'api/auth-headers';
vi.mock('api/api', () => ({
  authService: { ExchangeOperatorEntry: vi.fn(async () => ({ token: 'issued' })) },
}));
vi.mock('api/auth-headers', () => ({
  deviceGeneration: () => '1',
  writeOperatorToken: vi.fn(() => true),
}));
vi.mock('components/auth/handshake', () => ({
  takeHandshake: (id: string) => (id === 'ours' ? 'verifier' : ''),
}));

describe('console entry', () => {
  it('goes to the base origin and carries only the one-use code', () => {
    const host = resolveHost('console.beta.lekalo.studio', 'beta.lekalo.studio', '');
    expect(operatorUrl('studio-a', 'one+two', host)).toBe(
      'https://beta.lekalo.studio/studio-a/_operator#code=one%2Btwo',
    );
    expect(() => operatorUrl('../login', 'code', host)).toThrow();
  });
  it('requires the handshake before exchange', async () => {
    vi.stubEnv('VITE_BASE_DOMAIN', 'beta.lekalo.studio');
    vi.stubEnv('VITE_DEV_HOST', '');
    vi.stubGlobal('window', {
      location: { hostname: 'beta.lekalo.studio', pathname: '/studio-a/_operator' },
    });
    try {
      expect(await exchangeOperator('#code=x&hs=other')).toBe(false);
      expect(authService.ExchangeOperatorEntry).not.toHaveBeenCalled();
      expect(await exchangeOperator('#code=x&hs=ours')).toBe(true);
      expect(authService.ExchangeOperatorEntry).toHaveBeenCalledWith({
        code: 'x',
        verifier: 'verifier',
      });
      expect(writeOperatorToken).toHaveBeenCalledWith('issued', '1');
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });
});

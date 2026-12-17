import { matchRoutes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { LEGACY_PROTECTED_REDIRECTS, ROUTES } from './routes';

describe('protected legacy routes', () => {
  it('matches /library inside the protected route tree and redirects to files', () => {
    const children = LEGACY_PROTECTED_REDIRECTS.map(({ from }) => ({ path: from }));
    expect(matchRoutes([{ path: '/', children }], '/library')).not.toBeNull();
    expect(LEGACY_PROTECTED_REDIRECTS).toContainEqual({
      from: ROUTES.library,
      to: ROUTES.files,
    });
  });
});

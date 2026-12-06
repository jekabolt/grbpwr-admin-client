import { describe, expect, it } from 'vitest';

import { joinTarget } from './join';

describe('join address target', () => {
  it('reads each link from the current fragment instead of retaining the first refusal', () => {
    expect(joinTarget('#link=expired')).toEqual({ kind: 'link', value: 'expired' });
    expect(joinTarget('#link=fresh')).toEqual({ kind: 'link', value: 'fresh' });
  });

  it('falls back to the invite token', () => {
    expect(joinTarget('#token=invite-2')).toEqual({ kind: 'invite', value: 'invite-2' });
  });
});

import { describe, expect, it } from 'vitest';
import { deletedLoginOf } from './deleted-login';

describe('a deleted account at log in', () => {
  it('keeps the login that was sent, whatever the field holds after', () => {
    let field = 'mira@ostra.example';
    const sent = field.trim();
    field = 'someone@else.example';
    const d = deletedLoginOf(sent, { accountDeletedUntil: '2027-01-18T00:00:00Z' });
    expect(d).toEqual({ login: 'mira@ostra.example', until: '2027-01-18T00:00:00Z' });
    expect(d?.login).not.toBe(field);
  });

  it('a token is a log in, not a deleted account', () => {
    expect(deletedLoginOf('a@b.c', { token: 't', accountDeletedUntil: 'x' })).toBeNull();
    expect(deletedLoginOf('a@b.c', {})).toBeNull();
  });
});

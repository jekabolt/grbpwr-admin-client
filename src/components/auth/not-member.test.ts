import { describe, expect, it } from 'vitest';

import { isNotMember, isRefusal } from './api-error';

const err = (status: number, message: string) => Object.assign(new Error(message), { status });

describe('team log in refusals', () => {
  it('reads the new server answer as not a member', () => {
    expect(isNotMember(err(403, 'not_member'))).toBe(true);
  });
  it('keeps every other refusal as before', () => {
    expect(isNotMember(err(401, 'not authenticated'))).toBe(false); // older server, wrong password
    expect(isNotMember(err(403, 'no access'))).toBe(false);
    expect(isNotMember(err(429, 'too many attempts'))).toBe(false);
    expect(isNotMember(new Error('network'))).toBe(false);
    expect(isRefusal(err(401, 'not authenticated'))).toBe(true);
  });
});

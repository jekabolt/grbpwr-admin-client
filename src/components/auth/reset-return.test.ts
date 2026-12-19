import { describe, expect, it } from 'vitest';

import { resetReturn } from './reset-return';

describe('resetReturn', () => {
  it('keeps a team address', () => {
    expect(resetReturn('acme')).toBe('acme');
    expect(resetReturn('golden-a')).toBe('golden-a');
    expect(resetReturn('grbpwr')).toBe('grbpwr');
  });

  it('drops anything that is not a team address', () => {
    for (const bad of [
      '',
      null,
      undefined,
      'ac--me',
      'acme&x=1',
      'Acme',
      '-acme',
      'acme-',
      'ab',
      'evil.com',
      'a/b',
      'https://evil.com',
      'x'.repeat(31),
    ])
      expect(resetReturn(bad)).toBe('');
  });
});

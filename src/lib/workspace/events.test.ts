import { describe, expect, it } from 'vitest';
import { signalOf } from './events';

describe('signalOf', () => {
  it('reads a section refusal as denied', () => {
    expect(signalOf('insufficient permissions for /admin.AdminService/ListModels', 403)).toBe(
      'denied',
    );
  });
  it('leaves other 403s and other refusals alone', () => {
    expect(signalOf('the files:write right is needed', 403)).toBeNull();
    expect(signalOf('insufficient permissions for x', 500)).toBeNull();
    expect(signalOf('team_read_only', 403)).toBe('read_only');
    expect(signalOf('feature_off', 403)).toBe('feature_off');
  });
});

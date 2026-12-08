import { describe, expect, it } from 'vitest';

import { fittingDraftFailure } from './draft-api';

describe('fitting draft failure', () => {
  it('names missing AI credentials as not connected', () => {
    expect(
      fittingDraftFailure({
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
            reason: 'AI_NOT_CONFIGURED',
          },
        ],
      }),
    ).toBe('not connected');
  });

  it('keeps the generic draft failure for other errors', () => {
    expect(fittingDraftFailure(new Error('offline'))).toBe('not drafted');
  });
});

import type { GetDesignBandResponse } from 'api/proto-http/admin';
import { describe, expect, it } from 'vitest';

import { hasFlatPreviewInput } from './flat-input-pictures';

describe('flat preview input gate', () => {
  it('does not ask the server for an empty new card', () => {
    expect(hasFlatPreviewInput([], { bench: [] } as unknown as GetDesignBandResponse)).toBe(false);
  });

  it('opens for a board image or an occupied flat slot', () => {
    expect(
      hasFlatPreviewInput([{ mediaId: 7 }], { bench: [] } as unknown as GetDesignBandResponse),
    ).toBe(true);
    expect(
      hasFlatPreviewInput([], {
        bench: [
          {
            kind: 'flat',
            colorwayId: 0,
            pictureId: 9,
            picture: { id: 9 },
          },
        ],
      } as unknown as GetDesignBandResponse),
    ).toBe(true);
  });
});

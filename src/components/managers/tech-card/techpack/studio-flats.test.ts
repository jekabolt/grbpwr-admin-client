import type { GetDesignBandResponse, common_TechCard } from 'api/proto-http/admin';
import { describe, expect, it } from 'vitest';

import { deriveCover } from './derive-cover';
import { withStudioFlats } from './studio-flats';

const media = (id: number, url: string) => ({
  id,
  media: { fullSize: { mediaUrl: url, width: 800, height: 1000 } },
});

describe('studio flats in the tech pack', () => {
  it('uses the front plate marked on the studio bench', () => {
    const card = {
      techCard: {},
      resolvedTechnicalMedia: [
        {
          kind: 'TECH_CARD_MEDIA_KIND_FRONT',
          media: media(1, 'https://assets.example/old-front.png'),
        },
      ],
    } as unknown as common_TechCard;
    const band = {
      bench: [
        {
          kind: 'flat',
          colorwayId: 0,
          viewKey: 'front',
          pictureId: 8,
          picture: { id: 8, media: media(8, 'https://assets.example/studio-front.png') },
        },
      ],
    } as unknown as GetDesignBandResponse;

    expect(deriveCover(withStudioFlats(card, band)).front?.url).toBe(
      'https://assets.example/studio-front.png',
    );
  });

  it('preserves the card flat when the studio bench is empty', () => {
    const card = {
      techCard: {},
      resolvedTechnicalMedia: [
        {
          kind: 'TECH_CARD_MEDIA_KIND_FRONT',
          media: media(1, 'https://assets.example/card-front.png'),
        },
      ],
    } as unknown as common_TechCard;

    expect(
      deriveCover(withStudioFlats(card, { bench: [] } as unknown as GetDesignBandResponse)).front
        ?.url,
    ).toBe('https://assets.example/card-front.png');
  });
});

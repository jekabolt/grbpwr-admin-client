import type {
  GetDesignBandResponse,
  common_TechCard,
  common_TechCardMediaFull,
  common_TechCardMediaKind,
} from 'api/proto-http/admin';

import { readBench } from '../components/design/bench-slot';

const VIEW_KIND: Record<string, common_TechCardMediaKind> = {
  front: 'TECH_CARD_MEDIA_KIND_FRONT',
  back: 'TECH_CARD_MEDIA_KIND_BACK',
  side_l: 'TECH_CARD_MEDIA_KIND_SIDE_L',
  side_r: 'TECH_CARD_MEDIA_KIND_SIDE_R',
};

const hasImage = (item: common_TechCardMediaFull): boolean => {
  const media = item.media?.media;
  return !!(media?.fullSize?.mediaUrl || media?.compressed?.mediaUrl || media?.thumbnail?.mediaUrl);
};

/** Live tech packs read the marked studio flats before the card's older technical-media list. */
export function withStudioFlats(
  card: common_TechCard,
  band: GetDesignBandResponse,
): common_TechCard {
  const replacements = new Map<common_TechCardMediaKind, common_TechCardMediaFull>();
  for (const { view, slot } of readBench(band, 'flat').sides) {
    const kind = VIEW_KIND[view];
    if (!kind || !slot?.picture?.media) continue;
    const item: common_TechCardMediaFull = {
      media: slot.picture.media,
      kind,
      caption: slot.detailName,
      role: undefined,
    };
    if (hasImage(item)) replacements.set(kind, item);
  }
  if (!replacements.size) return card;

  const resolved = (card.resolvedTechnicalMedia ?? []).map(
    (item) => replacements.get(item.kind ?? 'TECH_CARD_MEDIA_KIND_UNKNOWN') ?? item,
  );
  const present = new Set(resolved.map((item) => item.kind));
  for (const [kind, item] of replacements) if (!present.has(kind)) resolved.push(item);
  return { ...card, resolvedTechnicalMedia: resolved };
}

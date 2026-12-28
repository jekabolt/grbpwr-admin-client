import { common_HeroType } from 'api/proto-http/admin';
import { heroTypes } from 'constants/constants';
import { BlockTypePicker, type BlockPickerProps } from 'components/shared/block-type-picker';
import React, { FC } from 'react';
import { v4 as uuidv4 } from 'uuid';

interface SelectHeroTypeProps extends BlockPickerProps {
  append: (value: any) => void;
  entityRefs: React.MutableRefObject<{ [uid: string]: HTMLDivElement | null }>;
  /** Called with the new block's uid after it is added (open its editor / close the menu). */
  onAdded?: (uid: string) => void;
}

const HERO_TYPE_DESCRIPTIONS: Record<string, string> = {
  HERO_TYPE_MAIN: 'Full-width hero — landscape + portrait media, headline & description',
  HERO_TYPE_SINGLE: 'Single media block with headline and explore link',
  HERO_TYPE_DOUBLE: 'Two square media blocks side by side',
  HERO_TYPE_FEATURED_PRODUCTS: 'Hand-picked products with a headline',
  HERO_TYPE_FEATURED_PRODUCTS_TAG: 'Products auto-filled by a tag',
  HERO_TYPE_MARQUEE: 'Thin scrolling announcement bar — one line of text + optional link',
  HERO_TYPE_VIDEO: 'Full-screen video — muted autoplay loop + poster + CTA',
  HERO_TYPE_STATEMENT: 'Manifesto — large statement text, optionally over subtle media',
  HERO_TYPE_NEWSLETTER: 'Email capture — optional media + headline, button & success copy',
  HERO_TYPE_EMBED: 'Iframe embed (Spline / 3D / campaign) with fallback media + CTA',
  HERO_TYPE_DROP: 'Countdown to a drop — media bg + release timer, then explore link',
  HERO_TYPE_LAST_CHANCE: 'Low-stock products — auto-filled by stock threshold (no manual picks)',
  HERO_TYPE_NEW_ARRIVALS: 'Newest products — auto-filled by created date (no manual picks)',
  HERO_TYPE_SLIDESHOW: 'Carousel of media slides with autoplay interval',
  HERO_TYPE_MOSAIC: 'Grid of media tiles (double / triple as special cases)',
  HERO_TYPE_LOOKBOOK: 'Story of full-bleed frames, each with a caption',
  HERO_TYPE_SPLIT: 'Editorial media beside products from the shoot',
  HERO_TYPE_PRODUCT_SPOTLIGHT: 'One product — large media + name / price + quick-add',
};

// Semantic buckets so the palette reads as a handful of groups instead of a flat
// wall of 18 options. Every hero type appears in exactly one group.
const HERO_TYPE_GROUPS: { label: string; types: common_HeroType[] }[] = [
  { label: 'media ads', types: ['HERO_TYPE_MAIN', 'HERO_TYPE_SINGLE', 'HERO_TYPE_DOUBLE'] },
  {
    label: 'products',
    types: [
      'HERO_TYPE_FEATURED_PRODUCTS',
      'HERO_TYPE_FEATURED_PRODUCTS_TAG',
      'HERO_TYPE_PRODUCT_SPOTLIGHT',
      'HERO_TYPE_SPLIT',
      'HERO_TYPE_LAST_CHANCE',
      'HERO_TYPE_NEW_ARRIVALS',
    ],
  },
  {
    label: 'editorial',
    types: ['HERO_TYPE_STATEMENT', 'HERO_TYPE_VIDEO', 'HERO_TYPE_LOOKBOOK'],
  },
  { label: 'galleries', types: ['HERO_TYPE_SLIDESHOW', 'HERO_TYPE_MOSAIC'] },
  { label: 'signup & announce', types: ['HERO_TYPE_NEWSLETTER', 'HERO_TYPE_MARQUEE'] },
  { label: 'interactive', types: ['HERO_TYPE_DROP', 'HERO_TYPE_EMBED'] },
];

const options = heroTypes.map((type) => ({
  ...type,
  description: HERO_TYPE_DESCRIPTIONS[type.value],
}));

export const SelectHeroType: FC<SelectHeroTypeProps> = ({
  append,
  entityRefs,
  onAdded,
  ...dialog
}) => {
  const addEntity = (type: common_HeroType) => {
    const uid = uuidv4();
    append({ type, _uid: uid });
    onAdded?.(uid);
    requestAnimationFrame(() => entityRefs.current[uid]?.scrollIntoView({ block: 'nearest' }));
  };
  return (
    <BlockTypePicker {...dialog} groups={HERO_TYPE_GROUPS} options={options} onAdd={addEntity} />
  );
};

import { BlockRail as EditorBlocks, type BlockRailProps } from 'components/shared/block-rail';
import { heroTypes } from 'constants/constants';
import { useFormContext, useWatch } from 'react-hook-form';
import { HeroSchema } from './schema';

// Primary headline (default language, id 1) for a block's copy, if any.
function translationHeadline(translations: any[] | undefined): string | undefined {
  if (!Array.isArray(translations)) return undefined;
  const t = translations.find((x) => x?.languageId === 1) || translations[0];
  return (t?.headline || t?.caption || t?.tag || '').trim() || undefined;
}

// A tiny thumbnail url + one-line summary per block so rows are distinguishable
// at a glance instead of showing only the type label. Reads the form's flat
// media urls (thumbnails) and copy; both are already in the watched entity.
function blockPreview(entity: any): { thumb?: string; summary?: string } {
  const e = entity;
  const firstMedia = (s: any) => s?.mediaLandscapeUrl || s?.mediaPortraitUrl || undefined;
  switch (e?.type) {
    case 'HERO_TYPE_MAIN':
      return { thumb: firstMedia(e.main), summary: translationHeadline(e.main?.translations) };
    case 'HERO_TYPE_SINGLE':
      return { thumb: firstMedia(e.single), summary: translationHeadline(e.single?.translations) };
    case 'HERO_TYPE_DOUBLE':
      return {
        thumb: firstMedia(e.double?.left) || firstMedia(e.double?.right),
        summary: translationHeadline(e.double?.left?.translations),
      };
    case 'HERO_TYPE_STATEMENT':
      return {
        thumb: firstMedia(e.statement),
        summary: translationHeadline(e.statement?.translations),
      };
    case 'HERO_TYPE_NEWSLETTER':
      return {
        thumb: firstMedia(e.newsletter),
        summary: translationHeadline(e.newsletter?.translations),
      };
    case 'HERO_TYPE_EMBED':
      return { thumb: firstMedia(e.embed), summary: translationHeadline(e.embed?.translations) };
    case 'HERO_TYPE_DROP':
      return { thumb: firstMedia(e.drop), summary: translationHeadline(e.drop?.translations) };
    case 'HERO_TYPE_SPLIT':
      return {
        thumb: firstMedia(e.split?.media),
        summary: translationHeadline(e.split?.media?.translations),
      };
    case 'HERO_TYPE_PRODUCT_SPOTLIGHT':
      return {
        thumb: firstMedia(e.productSpotlight),
        summary: translationHeadline(e.productSpotlight?.translations),
      };
    case 'HERO_TYPE_VIDEO':
      return {
        thumb: e.video?.posterUrl || e.video?.mediaUrl || undefined,
        summary: translationHeadline(e.video?.translations),
      };
    case 'HERO_TYPE_SLIDESHOW':
      return {
        thumb: firstMedia(e.slideshow?.slides?.[0]),
        summary: e.slideshow?.slides?.length ? `${e.slideshow.slides.length} slides` : undefined,
      };
    case 'HERO_TYPE_MOSAIC':
      return {
        thumb: firstMedia(e.mosaic?.tiles?.[0]),
        summary: e.mosaic?.tiles?.length ? `${e.mosaic.tiles.length} tiles` : undefined,
      };
    case 'HERO_TYPE_LOOKBOOK':
      return {
        thumb: firstMedia(e.lookbook?.frames?.[0]),
        summary: e.lookbook?.frames?.length
          ? `${e.lookbook.frames.length} frames`
          : translationHeadline(e.lookbook?.translations),
      };
    case 'HERO_TYPE_MARQUEE':
      return { summary: translationHeadline(e.marquee?.translations) };
    case 'HERO_TYPE_FEATURED_PRODUCTS':
      return { summary: translationHeadline(e.featuredProducts?.translations) };
    case 'HERO_TYPE_FEATURED_PRODUCTS_TAG':
      return {
        summary: e.featuredProductsTag?.tag
          ? `#${e.featuredProductsTag.tag}`
          : translationHeadline(e.featuredProductsTag?.translations),
      };
    case 'HERO_TYPE_LAST_CHANCE':
      return { summary: translationHeadline(e.lastChance?.translations) };
    case 'HERO_TYPE_NEW_ARRIVALS':
      return { summary: translationHeadline(e.newArrivals?.translations) };
    default:
      return {};
  }
}

// Short badge for the TARGETING modifier; empty for "everyone" (ALL/unset).
const audienceBadge = (entity: HeroSchema['entities'][number]): string => {
  switch (entity?.audience) {
    case 'HERO_AUDIENCE_GUESTS':
      return 'guests';
    case 'HERO_AUDIENCE_MEMBERS':
      return 'members';
    case 'HERO_AUDIENCE_TIER':
      return entity?.minTierId ? `tier ${entity.minTierId}+` : 'tier';
    default:
      return '';
  }
};

export function BlockRail(props: BlockRailProps) {
  const {
    control,
    formState: { errors },
  } = useFormContext<HeroSchema>();
  const blocks = useWatch({ control, name: 'entities' }) ?? [];
  const issues = errors.entities as Record<number, unknown> | undefined;
  const rows = blocks.map((row, index) => ({
    uid: row._uid as string,
    incomplete: !!issues?.[index],
    label: heroTypes.find((t) => t.value === row.type)?.label ?? row.type,
    ...blockPreview(row),
    audience: audienceBadge(row),
  }));
  return <EditorBlocks {...props} rows={rows} />;
}

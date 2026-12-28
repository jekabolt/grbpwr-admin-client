import { BlockRail as EditorBlocks, type BlockRailProps } from 'components/shared/block-rail';
import { emailBlockTypes } from 'constants/email-campaign';
import { useFormContext, useWatch } from 'react-hook-form';
import { CampaignSchema } from './schema';

// Default-language (id 1) translation for a block, if any.
function firstTranslation(translations: any[] | undefined): any {
  if (!Array.isArray(translations)) return undefined;
  return translations.find((t) => t?.languageId === 1) || translations[0];
}

function stripHtml(html: string | undefined): string {
  if (!html) return '';
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// One-line summary per block so rows are distinguishable at a glance. Email blocks
// carry no flat media URL in the form (media is addressed by id), so there is no
// thumbnail — the summary does the work.
function blockSummary(block: any): string | undefined {
  const t = firstTranslation(block?.translations);
  switch (block?.type) {
    case 'EMAIL_BLOCK_TYPE_HEADER':
      return (t?.heading || t?.preheader || '').trim() || undefined;
    case 'EMAIL_BLOCK_TYPE_IMAGE_LINK':
      return (t?.caption || block.imageLink?.url || '').trim() || undefined;
    case 'EMAIL_BLOCK_TYPE_RICH_TEXT':
      return stripHtml(t?.body) || undefined;
    case 'EMAIL_BLOCK_TYPE_PRODUCT_CARD':
      return block.productCard?.productId ? `product #${block.productCard.productId}` : undefined;
    case 'EMAIL_BLOCK_TYPE_PRODUCT_GRID':
      return block.productGrid?.productIds?.length
        ? `${block.productGrid.productIds.length} products`
        : (t?.heading || '').trim() || undefined;
    case 'EMAIL_BLOCK_TYPE_CTA_BUTTON':
      return (t?.ctaLabel || '').trim() || undefined;
    case 'EMAIL_BLOCK_TYPE_DIVIDER':
      return 'divider';
    case 'EMAIL_BLOCK_TYPE_SPACER':
      return block.spacer?.height ? `${block.spacer.height}px gap` : 'spacer';
    case 'EMAIL_BLOCK_TYPE_TWO_COLUMN':
      return `${block.twoColumn?.left?.length ?? 0} / ${block.twoColumn?.right?.length ?? 0} blocks`;
    case 'EMAIL_BLOCK_TYPE_SOCIAL_LINKS':
      return block.socialLinks?.links?.length
        ? `${block.socialLinks.links.length} links`
        : undefined;
    case 'EMAIL_BLOCK_TYPE_COUNTDOWN':
      return (t?.heading || '').trim() || undefined;
    case 'EMAIL_BLOCK_TYPE_VIDEO_THUMB':
      return (t?.caption || block.videoThumb?.videoUrl || '').trim() || undefined;
    default:
      return undefined;
  }
}

export function BlockRail(props: BlockRailProps) {
  const {
    control,
    formState: { errors },
  } = useFormContext<CampaignSchema>();
  const blocks = useWatch({ control, name: 'body' }) ?? [];
  const issues = errors.body as Record<number, unknown> | undefined;
  const rows = blocks.map((row, index) => ({
    uid: row._uid as string,
    incomplete: !!issues?.[index],
    label: emailBlockTypes.find((t) => t.value === row.type)?.label ?? row.type,
    summary: blockSummary(row),
  }));
  return <EditorBlocks {...props} rows={rows} />;
}

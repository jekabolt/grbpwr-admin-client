import { BlockRail as EditorBlocks, type BlockRailProps } from 'components/shared/block-rail';
import { common_Colorway } from 'api/proto-http/admin';
import { useFormContext, useWatch } from 'react-hook-form';
import { ARCHIVE_ITEM_TYPE_LABEL } from './item-types';
import { ArchiveFormData } from './schema';

import { Placeholder, Section } from 'ui';

// Default-language (id 1) copy string for a block, if any.
function defaultCopy(translations: any[] | undefined, key: 'caption' | 'text'): string | undefined {
  if (!Array.isArray(translations)) return undefined;
  const t = translations.find((x) => x?.languageId === 1) || translations[0];
  return (t?.[key] || '').trim() || undefined;
}

// A tiny thumbnail url + one-line summary per block, so rows are distinguishable
// at a glance instead of only showing the type label.
// A9: PRODUCT/PRODUCTS_MANUAL now resolve a real thumbnail from the resolved
// product cache (keyed by block uid, same cache the picker/preview use) instead of
// always falling through to the generic dashed placeholder. PRODUCTS_TAG isn't
// resolved here (that would mean a live lookup per rail row for every tag block);
// its live match preview lives in the block editor itself (A4).
function itemPreview(
  item: any,
  products: Record<string, common_Colorway[]>,
): { thumb?: string; summary?: string } {
  switch (item?.type) {
    case 'ARCHIVE_ITEM_TYPE_MAIN_MEDIA':
      return { thumb: item.mediaUrl || undefined, summary: 'main media' };
    case 'ARCHIVE_ITEM_TYPE_MEDIA_LINE': {
      const n = item.mediaIds?.length || 0;
      return { thumb: item.mediaUrls?.[0] || undefined, summary: `${n} media` };
    }
    case 'ARCHIVE_ITEM_TYPE_MEDIA_WITH_CAPTION':
      return {
        thumb: item.mediaUrl || undefined,
        summary: defaultCopy(item.translations, 'caption') || 'media + caption',
      };
    case 'ARCHIVE_ITEM_TYPE_TEXT':
      return { summary: defaultCopy(item.translations, 'text') };
    case 'ARCHIVE_ITEM_TYPE_EMBED':
      return { summary: item.embedUrl || defaultCopy(item.translations, 'caption') };
    case 'ARCHIVE_ITEM_TYPE_PRODUCT':
      return {
        thumb: products[item._uid]?.[0]?.display?.thumbnail?.media?.thumbnail?.mediaUrl,
        summary: defaultCopy(item.translations, 'caption') || 'product',
      };
    case 'ARCHIVE_ITEM_TYPE_PRODUCTS_TAG':
      return {
        summary: item.tag ? `#${item.tag}` : defaultCopy(item.translations, 'caption'),
      };
    case 'ARCHIVE_ITEM_TYPE_PRODUCTS_MANUAL':
      return {
        thumb: products[item._uid]?.[0]?.display?.thumbnail?.media?.thumbnail?.mediaUrl,
        summary: item.productIds?.length
          ? `${item.productIds.length} product${item.productIds.length === 1 ? '' : 's'}`
          : defaultCopy(item.translations, 'caption'),
      };
    default:
      return {};
  }
}

export function BlockRail({
  products = {},
  ...props
}: BlockRailProps & { products?: Record<string, common_Colorway[]> }) {
  const {
    control,
    formState: { errors },
  } = useFormContext<ArchiveFormData>();
  const blocks = useWatch({ control, name: 'items' }) ?? [];
  const issues = errors.items as Record<number, unknown> | undefined;
  const rows = blocks.map((row, index) => ({
    uid: row._uid as string,
    incomplete: !!issues?.[index],
    label: ARCHIVE_ITEM_TYPE_LABEL[row.type] ?? row.type,
    ...itemPreview(row, products),
  }));
  return (
    <Section title='blocks' question='drag to reorder'>
      <EditorBlocks
        {...props}
        rows={rows}
        empty={
          <Placeholder dashed className='px-3 py-6 text-center'>
            no blocks yet. add media, text, or products below to build the entry.
          </Placeholder>
        }
      />
    </Section>
  );
}

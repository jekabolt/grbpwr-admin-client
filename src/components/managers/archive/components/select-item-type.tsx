import { Glyph } from 'ui';
import { cn } from 'lib/utility';
import { BlockTypePicker, type BlockPickerProps } from 'components/shared/block-type-picker';
import { ARCHIVE_ITEM_TYPES, ArchiveItemValue } from './item-types';

interface SelectItemTypeProps extends BlockPickerProps {
  /** Add a block of this type (parent appends it, assigns a uid, and opens its editor). */
  onAdd: (type: ArchiveItemValue) => void;
}

// Semantic buckets so the palette reads as a few labelled groups instead of a
// flat list — mirrors the hero add-block palette. Every type appears once.
const ARCHIVE_ITEM_GROUPS: { label: string; types: ArchiveItemValue[] }[] = [
  {
    label: 'media',
    types: [
      'ARCHIVE_ITEM_TYPE_MAIN_MEDIA',
      'ARCHIVE_ITEM_TYPE_MEDIA_LINE',
      'ARCHIVE_ITEM_TYPE_MEDIA_WITH_CAPTION',
    ],
  },
  { label: 'text & embed', types: ['ARCHIVE_ITEM_TYPE_TEXT', 'ARCHIVE_ITEM_TYPE_EMBED'] },
  {
    label: 'products',
    types: [
      'ARCHIVE_ITEM_TYPE_PRODUCT',
      'ARCHIVE_ITEM_TYPE_PRODUCTS_TAG',
      'ARCHIVE_ITEM_TYPE_PRODUCTS_MANUAL',
    ],
  },
];

// Frame + parts for the per-type schematic. Drawn from divs (not font glyphs) so
// they render identically everywhere, and they invert with the card on hover.
const FRAME = 'flex h-10 w-14 shrink-0 border border-borderColor p-1.5 group-hover:border-bgColor';
const FILL = 'bg-textColor group-hover:bg-bgColor';
const OUTLINE = 'border border-borderColor group-hover:border-bgColor';

/** A tiny monochrome schematic of what each block renders on the storefront. */
function TypeGlyph({ value }: { value: ArchiveItemValue }) {
  switch (value) {
    case 'ARCHIVE_ITEM_TYPE_MAIN_MEDIA': // one hero-scale filled frame
      return (
        <div className={cn(FRAME, 'items-center justify-center')} aria-hidden>
          <div className={cn('h-full w-full', FILL)} />
        </div>
      );
    case 'ARCHIVE_ITEM_TYPE_MEDIA_LINE': // a row of tiles
      return (
        <div className={cn(FRAME, 'items-center justify-center gap-1')} aria-hidden>
          <div className={cn('h-6 w-2', FILL)} />
          <div className={cn('h-6 w-2', FILL)} />
          <div className={cn('h-6 w-2', FILL)} />
        </div>
      );
    case 'ARCHIVE_ITEM_TYPE_MEDIA_WITH_CAPTION': // media over a caption line
      return (
        <div className={cn(FRAME, 'flex-col items-start justify-center gap-1')} aria-hidden>
          <div className={cn('h-5 w-full', FILL)} />
          <div className={cn('h-0.75 w-2/3', FILL)} />
        </div>
      );
    case 'ARCHIVE_ITEM_TYPE_TEXT': // stacked lines of copy
      return (
        <div className={cn(FRAME, 'flex-col items-start justify-center gap-1')} aria-hidden>
          <div className={cn('h-0.75 w-full', FILL)} />
          <div className={cn('h-0.75 w-full', FILL)} />
          <div className={cn('h-0.75 w-2/3', FILL)} />
        </div>
      );
    case 'ARCHIVE_ITEM_TYPE_EMBED': // an embedded frame
      return (
        <div className={cn(FRAME, 'items-center justify-center')} aria-hidden>
          <div className={cn('flex h-full w-full items-center justify-center', OUTLINE)}>
            <Glyph name='code' className='size-4' />
          </div>
        </div>
      );
    case 'ARCHIVE_ITEM_TYPE_PRODUCT': // a single product tile
      return (
        <div className={cn(FRAME, 'items-center justify-center')} aria-hidden>
          <div className={cn('h-4 w-4', FILL)} />
        </div>
      );
    case 'ARCHIVE_ITEM_TYPE_PRODUCTS_TAG': // a tag-driven set (variable count)
      return (
        <div className={cn(FRAME, 'items-center justify-center gap-1')} aria-hidden>
          <div className={cn('h-4 w-2.5', FILL)} />
          <div className={cn('h-4 w-2.5', FILL)} />
          <div className={cn('h-4 w-2.5', OUTLINE)} />
        </div>
      );
    case 'ARCHIVE_ITEM_TYPE_PRODUCTS_MANUAL': // a hand-picked set
      return (
        <div className={cn(FRAME, 'items-center justify-center gap-1')} aria-hidden>
          <div className={cn('h-4 w-2.5', FILL)} />
          <div className={cn('h-4 w-2.5', FILL)} />
          <div className={cn('h-4 w-2.5', FILL)} />
        </div>
      );
    default:
      return null;
  }
}

export function SelectItemType({ onAdd, ...dialog }: SelectItemTypeProps) {
  return (
    <BlockTypePicker
      {...dialog}
      groups={ARCHIVE_ITEM_GROUPS}
      options={ARCHIVE_ITEM_TYPES}
      illustration={(value) => <TypeGlyph value={value} />}
      onAdd={onAdd}
    />
  );
}

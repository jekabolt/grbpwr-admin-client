import { emailBlockTypes } from 'constants/email-campaign';
import { useState } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { Button, AddDoor, ConfirmationModal, Text, Close } from 'ui';
import { ProductSelectionApi } from '../../hero/components/useProductSelection';
import { BlockEditor } from './block-editor';
import { CampaignSchema } from './schema';
import { SelectEmailType } from './selectEmailType';

interface BlockListFieldProps {
  /** Path to the TWO_COLUMN payload, e.g. `body.3.twoColumn`. */
  prefix: string;
  side: 'left' | 'right';
  featuredProducts: ProductSelectionApi;
}

/**
 * Nested reorderable EmailBlock[] editor for a TWO_COLUMN column. Each child is
 * edited inline via <BlockEditor> at `${prefix}.${side}.${i}`; the add-block
 * picker excludes TWO_COLUMN so the tree can't recurse infinitely. Adapts hero's
 * slide-list-field.tsx.
 */
export function BlockListField({ prefix, side, featuredProducts }: BlockListFieldProps) {
  const { control } = useFormContext<CampaignSchema>();
  const name = `${prefix}.${side}`;
  const fa = useFieldArray({ control, name: name as any });
  const items = (useWatch({ control, name: name as any }) || []) as any[];
  const [addOpen, setAddOpen] = useState(false);

  const typeLabel = (t: string) => emailBlockTypes.find((x) => x.value === t)?.label ?? t;

  return (
    <div className='space-y-3 border border-borderColor p-3'>
      <Text variant='uppercase' size='small'>
        {side} column
      </Text>

      {items.length === 0 && (
        <Text variant='label' size='small'>
          no blocks in this column yet
        </Text>
      )}

      {fa.fields.map((f, i) => {
        const child = items[i];
        return (
          <div key={f.id} className='border border-borderColor'>
            <div className='flex items-center justify-between gap-2 border-b border-borderColor px-2 py-1'>
              <Text variant='uppercase' size='small' className='truncate'>
                #{i + 1} {typeLabel(child?.type)}
              </Text>
              <div className='flex items-center gap-1'>
                <Button
                  variant='surface'
                  aria-label='move up'
                  disabled={i === 0}
                  onClick={() => fa.move(i, i - 1)}
                  className='px-1.5 leading-none text-borderColor hover:text-textColor disabled:opacity-30'
                >
                  ↑
                </Button>
                <Button
                  variant='surface'
                  aria-label='move down'
                  disabled={i === items.length - 1}
                  onClick={() => fa.move(i, i + 1)}
                  className='px-1.5 leading-none text-borderColor hover:text-textColor disabled:opacity-30'
                >
                  ↓
                </Button>
                <Close size='sm' aria-label='delete block' onClick={() => fa.remove(i)} />
              </div>
            </div>
            <div className='p-2'>
              {child && (
                <BlockEditor
                  prefix={`${name}.${i}`}
                  block={child}
                  featuredProducts={featuredProducts}
                />
              )}
            </div>
          </div>
        );
      })}

      <AddDoor onClick={() => setAddOpen(true)}>{side}</AddDoor>

      <ConfirmationModal
        open={addOpen}
        onOpenChange={setAddOpen}
        title={'add to ' + side + ' column'}
        description='Choose a block for this column. Nested columns are unavailable.'
        onConfirm={() => setAddOpen(false)}
        width='lg'
        hideActions
      >
        <SelectEmailType
          append={fa.append}
          excludeTypes={['EMAIL_BLOCK_TYPE_TWO_COLUMN']}
          onAdded={() => setAddOpen(false)}
        />
      </ConfirmationModal>
    </div>
  );
}

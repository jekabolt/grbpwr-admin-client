import { BlockListActions } from 'components/shared/block-list-actions';
import { emailBlockTypes } from 'constants/email-campaign';
import { useState } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { AddDoor, Text } from 'ui';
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
            <div className='@container flex flex-wrap items-center justify-between gap-1 border-b border-borderColor bg-bgColor p-1'>
              <Text
                variant='uppercase'
                size='small'
                className='min-w-0 flex-1 px-1 wrap-anywhere @max-3xs:basis-full'
              >
                #{i + 1} {typeLabel(child?.type)}
              </Text>
              <BlockListActions
                index={i}
                count={fa.fields.length}
                move={fa.move}
                remove={fa.remove}
              />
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

      <SelectEmailType
        open={addOpen}
        onOpenChange={setAddOpen}
        title={'add to ' + side + ' column'}
        description='Choose a block for this column. Nested columns are unavailable.'
        append={fa.append}
        excludeTypes={['EMAIL_BLOCK_TYPE_TWO_COLUMN']}
        onAdded={() => setAddOpen(false)}
      />
    </div>
  );
}

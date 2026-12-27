import { CheckboxCommon, Text } from 'ui';
import useFilter from '../../../../lib/useFilter';
import StatusFilter from './status-filter';

export default function PreorderSaleHidden() {
  const { defaultValue: preorder, handleFilterChange: handlePreorderChange } =
    useFilter('preorder');
  const { defaultValue: sale, handleFilterChange: handleSaleChange } = useFilter('sale');

  return (
    <div className='space-y-stack'>
      {/* Explicit lifecycle filter replaces the old "show drafts & hidden" + "archived only" checkboxes,
          which overlapped and hid the state model. */}
      <StatusFilter />

      <div className='flex flex-wrap gap-2'>
        <label className='flex min-h-8 cursor-pointer select-none items-center gap-2'>
          <CheckboxCommon
            name='preorder'
            aria-label='preorder'
            checked={preorder === 'true'}
            onChange={(checked) => handlePreorderChange(checked ? 'true' : undefined)}
          />
          <Text component='span' variant='uppercase'>
            preorder
          </Text>
        </label>

        <label className='flex min-h-8 cursor-pointer select-none items-center gap-2'>
          <CheckboxCommon
            name='sale'
            aria-label='sale'
            checked={sale === 'true'}
            onChange={(checked) => handleSaleChange(checked ? 'true' : undefined)}
          />
          <Text component='span' variant='uppercase'>
            sale
          </Text>
        </label>
      </div>
    </div>
  );
}

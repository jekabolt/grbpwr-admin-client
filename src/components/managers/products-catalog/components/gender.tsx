import { genderOptions } from 'constants/filter';
import { Select, Text } from 'ui';
import useFilter from '../../../../lib/useFilter';

export default function Gender() {
  const { defaultValue, handleFilterChange } = useFilter('gender');

  return (
    <div className='space-y-2'>
      <Text variant='uppercase'>gender</Text>
      <Select
        name='gender'
        aria-label='gender'
        items={[{ value: 'all', label: 'All' }, ...genderOptions]}
        value={defaultValue || 'all'}
        onValueChange={(value) => handleFilterChange(value === 'all' ? undefined : value)}
      />
    </div>
  );
}

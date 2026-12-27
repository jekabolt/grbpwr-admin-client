import { currencySymbols, SELLING_CURRENCIES } from 'constants/constants';
import useFilter from 'lib/useFilter';
import { Input, Select } from 'ui';

// Catalog price filter runs against colourway SELLING prices, so it offers only selling currencies
// (no USDT — products are never priced in it).
const CURRENCY_ITEMS = SELLING_CURRENCIES.map((c) => ({
  value: c.value,
  label: `${c.value} ${currencySymbols[c.value] ?? ''}`,
}));

export default function FromTo() {
  const { defaultValue: from, handleFilterChange: handleFromChange } = useFilter('from');
  const { defaultValue: to, handleFilterChange: handleToChange } = useFilter('to');
  const { defaultValue: currency, handleFilterChange: handleCurrencyChange } =
    useFilter('currency');

  return (
    <div className='grid min-w-0 gap-2'>
      <Select
        name='currency'
        placeholder='currency'
        items={CURRENCY_ITEMS}
        value={currency || ''}
        onValueChange={(value: string) => handleCurrencyChange(value)}
      />
      <div className='grid grid-cols-2 gap-2'>
        <Input
          type='number'
          aria-label='price from'
          placeholder='price from'
          name='from'
          value={from || ''}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleFromChange(e.target.value)}
        />
        <Input
          type='number'
          aria-label='price to'
          placeholder='price to'
          name='to'
          value={to || ''}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleToChange(e.target.value)}
        />
      </div>
    </div>
  );
}

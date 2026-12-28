import { Button, Input, Select, Text } from 'ui';
import { MembersFilters } from '../../utils/hooks';
import { MEMBER_STATUS_OPTIONS, TIER_KEY_BY_CODE, TIER_OPTIONS } from '../../utils/tier-utils';

interface MembersFilterProps {
  filters: MembersFilters;
  isLoading: boolean;
  onFiltersChange: (partial: MembersFilters) => void;
  onReset: () => void;
}

const tierOptions = [
  { value: 'all', label: 'All' },
  ...TIER_OPTIONS.map((t) => ({ value: TIER_KEY_BY_CODE[t.value], label: t.label })),
];

const statusOptions = [{ value: 'all', label: 'All' }, ...MEMBER_STATUS_OPTIONS];

export function MembersFilter({
  filters,
  isLoading,
  onFiltersChange,
  onReset,
}: MembersFilterProps) {
  const numberOrUndefined = (v: string) => (v === '' ? undefined : Number(v));

  return (
    <div className='grid grid-cols-2 items-end gap-2 sm:grid-cols-4 md:flex md:flex-wrap md:gap-3'>
      <div className='flex min-w-0 flex-col gap-1'>
        <Text variant='label'>tier</Text>
        <Select
          className='max-md:w-full'
          name='Tier'
          items={tierOptions}
          value={filters.tier ?? 'all'}
          onValueChange={(v: string) => onFiltersChange({ tier: v === 'all' ? undefined : v })}
          disabled={isLoading}
        />
      </div>

      <div className='flex min-w-0 flex-col gap-1'>
        <Text variant='label'>status</Text>
        <Select
          className='max-md:w-full'
          name='Status'
          items={statusOptions}
          value={filters.status ?? 'all'}
          onValueChange={(v: string) => onFiltersChange({ status: v === 'all' ? undefined : v })}
          disabled={isLoading}
        />
      </div>

      <div className='flex min-w-0 flex-col gap-1'>
        <Text variant='label'>email</Text>
        <Input
          name='email'
          type='text'
          value={filters.email ?? ''}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onFiltersChange({ email: e.target.value })
          }
          disabled={isLoading}
          className='w-full md:w-48'
          placeholder='email'
          aria-label='email'
          title='email'
        />
      </div>

      <div className='flex min-w-0 flex-col gap-1'>
        <Text variant='label'>spend min (€)</Text>
        <Input
          name='spendMin'
          aria-label='spend min (€)'
          type='number'
          placeholder='0'
          value={filters.spendMinEur ?? ''}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onFiltersChange({ spendMinEur: numberOrUndefined(e.target.value) })
          }
          disabled={isLoading}
          className='w-full md:w-24'
        />
      </div>

      <div className='flex min-w-0 flex-col gap-1'>
        <Text variant='label'>spend max (€)</Text>
        <Input
          name='spendMax'
          aria-label='spend max (€)'
          type='number'
          placeholder='∞'
          value={filters.spendMaxEur ?? ''}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onFiltersChange({ spendMaxEur: numberOrUndefined(e.target.value) })
          }
          disabled={isLoading}
          className='w-full md:w-24'
        />
      </div>

      <div className='flex min-w-0 flex-col gap-1'>
        <Text variant='label'>days until review ≤</Text>
        <Input
          name='daysUntilReview'
          aria-label='days until review ≤'
          type='number'
          placeholder='any'
          value={filters.daysUntilReviewMax ?? ''}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onFiltersChange({ daysUntilReviewMax: numberOrUndefined(e.target.value) })
          }
          disabled={isLoading}
          className='w-full md:w-24'
        />
      </div>

      {(['registeredFrom', 'registeredTo'] as const).map((key) => {
        const label = key === 'registeredFrom' ? 'registered from' : 'registered to';
        const value = filters[key]?.slice(0, 10) ?? '';
        return (
          <div key={key} className='flex min-w-0 flex-col gap-1'>
            <Text variant='label'>{label}</Text>
            <div className='relative'>
              <Input
                type='date'
                name={key}
                aria-label={label}
                value={value}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  onFiltersChange({
                    [key]: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                  })
                }
                disabled={isLoading}
                className='peer w-full md:w-36'
              />
              {/* WebKit displays today's date even when the native input has no value. */}
              {!value && (
                <span
                  aria-hidden
                  className='pointer-events-none absolute inset-px flex items-center bg-bgColor px-2 text-labelColor peer-focus:hidden'
                >
                  any
                </span>
              )}
            </div>
          </div>
        );
      })}
      <Button
        variant='underline'
        onClick={onReset}
        disabled={isLoading}
        className='max-md:col-span-full md:pb-1'
      >
        <Text variant='label'>reset</Text>
      </Button>
    </div>
  );
}

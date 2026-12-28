import { common_SupportTicketPriority, common_SupportTicketStatus } from 'api/proto-http/admin';
import { Input, Select, Text } from 'ui';
import { PRIORITY_OPTIONS, STATUS_OPTIONS, TicketFilters } from './utils';

interface FilterProps {
  filters: TicketFilters;
  isLoading: boolean;
  onFiltersChange: (filters: TicketFilters) => void;
}

export function Filter({ filters, onFiltersChange, isLoading }: FilterProps) {
  const statusOptions = [{ value: 'all', label: 'All' }, ...STATUS_OPTIONS];
  const priorityOptions = [{ value: 'all', label: 'All' }, ...PRIORITY_OPTIONS];

  return (
    <div className='grid grid-cols-2 gap-2 items-end md:flex md:flex-wrap md:gap-3'>
      <div className='flex flex-col gap-1'>
        <Text variant='inactive'>status</Text>
        <Select
          name='Status'
          items={statusOptions}
          value={filters.status ?? 'all'}
          onValueChange={(v: string) =>
            onFiltersChange({
              status: v === 'all' ? undefined : (v as common_SupportTicketStatus),
            })
          }
          disabled={isLoading}
        />
      </div>
      <div className='flex flex-col gap-1'>
        <Text variant='inactive'>priority</Text>
        <Select
          name='Priority'
          items={priorityOptions}
          value={filters.priority ?? 'all'}
          onValueChange={(v: string) =>
            onFiltersChange({
              priority: v === 'all' ? undefined : (v as common_SupportTicketPriority),
            })
          }
          disabled={isLoading}
        />
      </div>
      <div className='flex flex-col gap-1'>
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
      <div className='flex flex-col gap-1'>
        <Input
          name='orderRef'
          type='text'
          value={filters.orderReference ?? ''}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onFiltersChange({ orderReference: e.target.value })
          }
          disabled={isLoading}
          className='w-full md:w-36'
          placeholder='order reference'
          aria-label='order reference'
          title='order reference'
        />
      </div>
    </div>
  );
}

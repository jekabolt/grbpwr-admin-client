import { TierHistoryEntry } from 'api/proto-http/admin';
import { Text } from 'ui';
import { formatDateShort } from '../../../orders-catalog/components/utility';
import { formatEur } from '../../utils/tier-utils';

const COLUMNS: {
  key: string;
  label: string;
  accessor: (e: TierHistoryEntry) => React.ReactNode;
}[] = [
  { key: 'created', label: 'Date', accessor: (e) => formatDateShort(e.createdAt, true) || '-' },
  { key: 'old', label: 'From', accessor: (e) => e.oldTier || '-' },
  { key: 'new', label: 'To', accessor: (e) => e.newTier || '-' },
  { key: 'trigger', label: 'Trigger', accessor: (e) => e.triggerType || '-' },
  { key: 'actor', label: 'Actor', accessor: (e) => e.actor || '-' },
  { key: 'spend', label: 'Spend @ change', accessor: (e) => formatEur(e.spendEurAtChange) },
  { key: 'reason', label: 'Reason', accessor: (e) => e.reason || '-' },
];

export function TierHistoryTable({ entries }: { entries: TierHistoryEntry[] }) {
  return (
    <>
      {entries.length > 0 && (
        <div className='divide-y divide-borderColor border border-borderColor bg-bgColor lg:hidden'>
          {entries.map((entry) => (
            <dl key={entry.id} className='grid grid-cols-2 gap-2 p-3'>
              {COLUMNS.map((col) => (
                <div
                  key={col.key}
                  className={
                    col.key === 'created' || col.key === 'reason' || col.key === 'spend'
                      ? 'col-span-2 wrap-anywhere'
                      : 'min-w-0 wrap-anywhere'
                  }
                >
                  <dt>
                    <Text variant='label' size='micro' className='uppercase'>
                      {col.label}
                    </Text>
                  </dt>
                  <dd>
                    <Text size='small'>{col.accessor(entry)}</Text>
                  </dd>
                </div>
              ))}
            </dl>
          ))}
        </div>
      )}
      <div
        className={
          entries.length ? 'hidden w-full overflow-x-auto lg:block' : 'w-full overflow-x-auto'
        }
      >
        <table className='w-full border-collapse border border-borderColor min-w-max'>
          <thead className={entries.length ? 'bg-borderColor h-9' : 'hidden'}>
            <tr className='border-b border-borderColor'>
              {COLUMNS.map((col) => (
                <th
                  key={col.key}
                  className='text-center h-9 min-w-20 border border-borderColor px-2'
                >
                  <Text variant='uppercase' size='small'>
                    {col.label}
                  </Text>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className='text-center py-6'>
                  <Text variant='label'>no tier history</Text>
                </td>
              </tr>
            ) : (
              entries.map((e) => (
                <tr key={e.id} className='border-b border-borderColor last:border-b-0 h-9'>
                  {COLUMNS.map((col) => (
                    <td key={col.key} className='border border-borderColor text-center px-2'>
                      <Text size='small'>{col.accessor(e)}</Text>
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

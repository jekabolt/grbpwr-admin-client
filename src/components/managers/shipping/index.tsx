import { common_ShipmentCarrier } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SELLING_CURRENCIES } from 'constants/constants';
import { SECTION } from 'constants/routes';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { cn } from 'lib/utility';
import { useMemo, useState } from 'react';
import { Toolbar, Button, CopyToClipboard, Section, Select, Text } from 'ui';
import { UpsertShipping } from './components/upsert-shipping';

const currencyOptions = SELLING_CURRENCIES.map((c) => ({ value: c.value, label: c.label }));

const formatRegion = (region: string) =>
  region.replace(/^SHIPPING_REGION_/i, '').replace(/_/g, ' ');

export function Shipping() {
  const { dictionary, loading, error } = useDictionary();
  const [currency, setCurrency] = useState(currencyOptions[0]?.value ?? '');
  const [upsertOpen, setUpsertOpen] = useState(false);
  const [editingCarrierId, setEditingCarrierId] = useState<number | undefined>();
  const { canWrite } = usePermissions();

  const COLUMNS: {
    label: string;
    accessor: (c: common_ShipmentCarrier) => React.ReactNode;
    width?: string;
    scroll?: boolean;
  }[] = useMemo(
    () => [
      {
        label: 'Allow',
        accessor: (c) => (c.shipmentCarrier?.allowed ? 'allowed' : 'not allowed'),
        width: 'w-28',
      },
      { label: 'Carrier', accessor: (c) => c.shipmentCarrier?.carrier, width: 'w-28' },
      {
        label: 'Allowed Regions',
        accessor: (c) => c.allowedRegions?.map(formatRegion).join(', ') ?? '—',
        width: 'w-40 min-w-40 max-w-40',
        scroll: true,
      },
      {
        label: 'Prices',
        accessor: (c) => {
          const price = c.prices?.find((p) => p.currency === currency)?.price?.value;
          return price != null ? `${price} ${currency}` : '—';
        },
        width: 'lg:w-24 w-auto',
      },
      {
        label: 'Description',
        accessor: (c) => c.shipmentCarrier?.description ?? '—',
        width: 'w-48',
      },
      {
        label: 'Tracking URL',
        accessor: (c) => <CopyToClipboard text={c.shipmentCarrier?.trackingUrl ?? '—'} cutText />,
        width: 'w-52',
      },
      {
        label: 'Delivery Time',
        accessor: (c) => c.shipmentCarrier?.expectedDeliveryTime,
        width: 'w-28',
      },
    ],
    [currency],
  );

  const handleCreateCarrier = () => {
    setEditingCarrierId(undefined);
    setUpsertOpen(true);
  };

  const handleRowClick = (carrier: common_ShipmentCarrier) => {
    if (!carrier.id) return;
    setEditingCarrierId(carrier.id);
    setUpsertOpen(true);
  };

  return (
    <div className='w-full flex flex-col gap-5'>
      <Toolbar layout='page'>
        <Text variant='uppercase' size='large'>
          shipment carriers
        </Text>
        {canWrite(SECTION.shipping) && (
          <Button type='button' size='lg' variant='main' onClick={handleCreateCarrier}>
            add
          </Button>
        )}
      </Toolbar>
      {/* One filled block (Section), not a bordered table with no fill — the grey page ground
          used to show straight through every cell. The cell rules stay as internal grid lines,
          matching the StatGrid table convention. */}
      <Section className='w-full overflow-x-auto'>
        {!dictionary?.shipmentCarriers?.length ? (
          <Text variant='label' className='py-6 text-center'>
            {loading
              ? 'loading…'
              : error
                ? 'could not load shipment carriers'
                : 'no shipment carriers yet'}
          </Text>
        ) : (
          <table className='w-full min-w-max border-collapse'>
            <thead className='h-10'>
              <tr className='border-b border-borderColor'>
                {COLUMNS.map((col) => (
                  <th
                    key={col.label}
                    className={cn(
                      'h-10 border border-r border-borderColor bg-pageBg px-2 text-center',
                      col.width ?? 'min-w-26',
                    )}
                  >
                    {col.label === 'Prices' ? (
                      <div className='flex items-center justify-center gap-3'>
                        <Text variant='uppercase'>{col.label}</Text>
                        <Select
                          name='currency'
                          items={currencyOptions}
                          value={currency}
                          onValueChange={setCurrency}
                        />
                      </div>
                    ) : (
                      <Text variant='uppercase'>{col.label}</Text>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dictionary?.shipmentCarriers?.map((carrier) => {
                const isAllowed = carrier.shipmentCarrier?.allowed ?? false;
                return (
                  <tr
                    key={carrier.id}
                    className={cn(
                      'h-10 border-b border-borderColor last:border-b-0',
                      isAllowed
                        ? 'cursor-pointer hover:bg-borderColor/20'
                        : 'cursor-default bg-borderColor/60',
                    )}
                    onClick={() => handleRowClick(carrier)}
                  >
                    {COLUMNS.map((col) => (
                      <td
                        key={col.label}
                        className={cn(
                          'border border-borderColor px-2 align-middle',
                          col.width ?? 'min-w-26',
                          col.scroll && 'overflow-hidden p-0',
                        )}
                      >
                        {col.scroll ? (
                          <div className='overflow-x-auto max-w-64 w-full h-full py-1 scrollbar-thin'>
                            <Text className='text-center whitespace-nowrap'>
                              {col.accessor(carrier)}
                            </Text>
                          </div>
                        ) : (
                          <Text
                            className={cn('text-center', {
                              'line-clamp-2': col.label === 'Description',
                              'flex justify-center items-center': col.label === 'Tracking URL',
                            })}
                          >
                            {col.accessor(carrier)}
                          </Text>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Section>
      <UpsertShipping id={editingCarrierId} open={upsertOpen} onOpenChange={setUpsertOpen} />
    </div>
  );
}

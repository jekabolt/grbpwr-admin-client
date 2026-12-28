import { zodResolver } from '@hookform/resolvers/zod';
import { common_PromoCodeInsert } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { formatDateShort } from 'components/managers/orders-catalog/components/utility';
import { SECTION } from 'constants/routes';
import { cn } from 'lib/utility';
import { Fragment, useRef } from 'react';
import { useForm } from 'react-hook-form';
import {
  Button,
  CalloutBox,
  CheckboxCommon,
  ConfirmationModal,
  Section,
  Toolbar,
  Text,
  EmptyCell,
} from 'ui';
import { PromoCreateRow } from './promo-create-row';
import { PromoEditRow } from './promo-edit-row';
import { emptyPromoDraft, promoDraftSchema, type PromoDraftSchema } from './schema';
import { usePromo } from './usePromo';
import { useInfinitePromo } from './usePromoQuery';

type Promo = NonNullable<
  ReturnType<typeof useInfinitePromo>['data']
>['pages'][number]['promoCodes'][number];

// ISO timestamp -> the YYYY-MM-DD an <input type="date"> expects, on the same UTC
// basis usePromo's toPromoInsert uses to build it back up.
function toDateInputValue(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function isExpired(iso: string | undefined): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t < Date.now();
}

export function PromoTable({ promos }: { promos: Promo[] }) {
  const {
    handleDisablePromo,
    handleEnablePromo,
    handleDeletePromo,
    confirm,
    isCreating,
    startCreate,
    cancelCreate,
    submitCreate,
    editingCode,
    startEdit,
    cancelEdit,
    submitEdit,
    draftError,
  } = usePromo();

  const { canWrite } = usePermissions();
  const canEdit = canWrite(SECTION.promo);

  const form = useForm<PromoDraftSchema>({
    resolver: zodResolver(promoDraftSchema),
    defaultValues: emptyPromoDraft,
  });

  const editForm = useForm<PromoDraftSchema>({
    resolver: zodResolver(promoDraftSchema),
    defaultValues: emptyPromoDraft,
  });

  const handleStartEdit = (insert: common_PromoCodeInsert | undefined) => {
    if (!insert?.code) return;
    editForm.reset({
      code: insert.code,
      start: toDateInputValue(insert.start),
      expiration: toDateInputValue(insert.expiration),
      discount: insert.discount?.value || '0',
      freeShipping: !!insert.freeShipping,
      voucher: !!insert.voucher,
      allowed: !!insert.allowed,
    });
    cancelCreate();
    startEdit(insert.code);
  };

  const listRef = useRef<HTMLDivElement>(null);
  const handleStartCreate = () => {
    listRef.current?.scrollIntoView({ block: 'start' });
    cancelEdit();
    startCreate();
    form.reset(emptyPromoDraft);
  };

  const COLUMNS: { label: string; accessor: (p: Promo) => React.ReactNode }[] = [
    {
      label: 'Allowed',
      accessor: (p) => {
        const isAllowed = p.promoCodeInsert?.allowed;
        return (
          <div className='w-full h-full flex items-center justify-center'>
            <CheckboxCommon
              name='allowed'
              checked={isAllowed}
              disabled={!canEdit}
              onChange={() => {
                // H2: this used to unconditionally call disable, even on an
                // already-disabled code — there was no way back. Now it's a real
                // two-way toggle (re-enable calls the atomic UpdatePromoCode RPC,
                // see useUpdatePromo).
                const insert = p.promoCodeInsert;
                if (!insert) return;
                isAllowed ? handleDisablePromo(insert.code || '') : handleEnablePromo(insert);
              }}
            />
          </div>
        );
      },
    },
    { label: 'Code', accessor: (p) => p.promoCodeInsert?.code },
    {
      label: 'Start',
      accessor: (p) => (p.promoCodeInsert?.start ? formatDateShort(p.promoCodeInsert?.start) : '-'),
    },
    {
      label: 'Expiration',
      accessor: (p) => {
        const exp = p.promoCodeInsert?.expiration;
        if (!exp) return '-';
        const expired = isExpired(exp);
        return (
          <span className={expired ? 'text-error' : undefined}>
            {formatDateShort(exp)}
            {expired ? ' (expired)' : ''}
          </span>
        );
      },
    },
    { label: 'Discount', accessor: (p) => `${p.promoCodeInsert?.discount?.value ?? 0}%` },
    {
      label: 'Free Shipping',
      accessor: (p) => (p.promoCodeInsert?.freeShipping ? 'free' : 'paid'),
    },
    { label: 'Voucher', accessor: (p) => (p.promoCodeInsert?.voucher ? 'yes' : 'no') },
    {
      label: 'Edit',
      accessor: (p) => (
        <div className='w-full h-full flex items-center justify-center'>
          <Button
            size='lg'
            variant='main'
            className='uppercase max-md:w-full'
            onClick={() => handleStartEdit(p.promoCodeInsert)}
          >
            edit
          </Button>
        </div>
      ),
    },
    {
      label: 'Delete',
      accessor: (p) => (
        <div className='flex h-full w-full items-center justify-center md:bg-error'>
          <Button
            variant='secondary'
            size='lg'
            aria-label={`delete promo ${p.promoCodeInsert?.code || ''}`}
            className='w-full border-error text-error hover:bg-error hover:text-bgColor md:border-0 md:bg-error md:text-bgColor'
            onClick={() => handleDeletePromo(p.promoCodeInsert?.code || '')}
          >
            DELETE
          </Button>
        </div>
      ),
    },
  ];
  const visibleColumns = COLUMNS.filter(
    (c) => (c.label !== 'Delete' && c.label !== 'Edit') || canEdit,
  );
  return (
    <div
      ref={listRef}
      className='scroll-mt-16 w-full min-w-0 flex flex-col gap-gutter max-md:pb-[calc(4rem+env(safe-area-inset-bottom))]'
    >
      <ConfirmationModal
        open={confirm.open}
        onOpenChange={confirm.onOpenChange}
        onConfirm={confirm.onConfirm}
      >
        {confirm.message}
      </ConfirmationModal>
      <Toolbar layout='page'>
        <Text variant='uppercase' size='large'>
          promo
        </Text>
        {canEdit && !isCreating && !editingCode && (
          <Toolbar layout='actions'>
            <Button variant='main' size='lg' onClick={handleStartCreate}>
              + CREATE
            </Button>
          </Toolbar>
        )}
      </Toolbar>
      {!promos.length && !isCreating ? (
        <Text variant='label' className='py-8 text-center'>
          no promo codes yet
        </Text>
      ) : (
        <Section className='w-full min-w-0 overflow-x-auto p-0'>
          <table className='w-full min-w-max border-collapse max-md:block max-md:min-w-0'>
            <thead className='h-8 max-md:sr-only'>
              <tr className='border-b border-borderColor'>
                {visibleColumns.map((col) => (
                  <th
                    key={col.label}
                    className='whitespace-nowrap border border-borderColor bg-pageBg px-3 py-1 text-center'
                  >
                    <Text variant='uppercase'>{col.label}</Text>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className='max-md:block max-md:divide-y max-md:divide-borderColor'>
              {isCreating && (
                <PromoCreateRow form={form} onSubmit={submitCreate} onCancel={cancelCreate} />
              )}
              {draftError && isCreating && (
                <tr>
                  <td className='max-md:block' colSpan={visibleColumns.length}>
                    <CalloutBox tone='error'>
                      <Text size='micro' component='span' role='alert'>
                        <b>not saved</b> · {draftError}
                      </Text>
                    </CalloutBox>
                  </td>
                </tr>
              )}
              {promos.map((p) => {
                const code = p.promoCodeInsert?.code || '';
                if (editingCode && editingCode === code) {
                  return (
                    <Fragment key={code}>
                      <PromoEditRow
                        form={editForm}
                        allowed={!!p.promoCodeInsert?.allowed}
                        onSubmit={submitEdit}
                        onCancel={cancelEdit}
                      />
                      {draftError && (
                        <tr>
                          <td className='max-md:block' colSpan={visibleColumns.length}>
                            <CalloutBox tone='error'>
                              <Text size='micro' component='span' role='alert'>
                                <b>not saved</b> · {draftError}
                              </Text>
                            </CalloutBox>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                }
                const allowed = !!p.promoCodeInsert?.allowed;
                const expired = isExpired(p.promoCodeInsert?.expiration);
                return (
                  <tr
                    key={code}
                    className={cn(
                      'max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:p-3',
                      !allowed && 'bg-pageBg',
                      allowed && expired && 'text-labelColor',
                    )}
                  >
                    {visibleColumns.map((col) => (
                      <td
                        key={col.label}
                        className={cn(
                          'border border-r border-borderColor text-center px-2 max-md:min-w-0 max-md:border-0 max-md:px-0 max-md:text-left max-md:[overflow-wrap:anywhere]',
                          {
                            'px-0': col.label === 'Delete' || col.label === 'Edit',
                            'max-md:order-first max-md:col-span-2 max-md:font-bold':
                              col.label === 'Code',
                            'max-md:flex max-md:items-center max-md:justify-between max-md:[&>div]:h-auto max-md:[&>div]:w-auto':
                              col.label === 'Allowed',
                          },
                        )}
                      >
                        {!['Edit', 'Delete'].includes(col.label) && (
                          <Text variant='label' size='micro' className='uppercase md:hidden'>
                            {col.label}
                          </Text>
                        )}
                        {col.accessor(p) ?? <EmptyCell />}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Section>
      )}
    </div>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { VatRate } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SECTION } from 'constants/routes';
import { failureClassOfError } from 'components/managers/tech-card/components/useTechCardAutosave';
import { notify } from 'lib/stores/store';
import { useEffect, useState } from 'react';
import { Input, AddDoor, CalloutBox, ConfirmationModal, Text, Close } from 'ui';

type Row = { countryCode: string; ratePct: string; validFrom: string };

// Destination-country VAT rates used to compute net-of-VAT revenue. Get + Upsert.
export function VatRatesModal({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Saved and closed: the opener flashes its receipt. */
  onSaved?: () => void;
}) {
  const { canWrite } = usePermissions();
  const canEdit = canWrite(SECTION.analytics);
  // A refusal stands in the dialog until the next attempt.
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const [rows, setRows] = useState<Row[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ['vatRates'],
    queryFn: () => adminService.GetVatRates({}),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRows(
      (data?.rates ?? []).map((r) => ({
        countryCode: r.countryCode ?? '',
        ratePct: r.ratePct?.value ?? '',
        validFrom: r.validFrom ? r.validFrom.slice(0, 10) : '',
      })),
    );
  }, [data, open]);

  const save = useMutation({
    mutationFn: (rates: VatRate[]) => adminService.UpsertVatRates({ rates }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vatRates'] });
      onOpenChange(false);
      onSaved?.();
    },
    onError: (e, vars) => {
      const msg = e instanceof Error ? e.message : 'Failed to save VAT rates';
      if (failureClassOfError(e) === 'refused') return setError(msg);
      notify({
        sev: 'error',
        subject: 'VAT RATES',
        text: 'not saved',
        detail: msg,
        action:
          failureClassOfError(e) === 'transient'
            ? { label: 'retry', onClick: () => save.mutate(vars) }
            : undefined,
      });
    },
  });

  const upd = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const handleSave = () => {
    setError(null);
    save.mutate(
      rows
        .filter((r) => r.countryCode.trim() && r.ratePct.trim())
        .map((r) => ({
          countryCode: r.countryCode.trim().toUpperCase(),
          ratePct: { value: r.ratePct.trim() },
          validFrom: r.validFrom ? new Date(r.validFrom).toISOString() : undefined,
        })),
    );
  };

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={handleSave}
      title='VAT rates by country'
      confirmLabel={save.isPending ? 'saving…' : 'save'}
      confirmDisabled={!canEdit || save.isPending}
      closeOnConfirm={false}
    >
      <div className='@container flex w-full min-w-0 flex-col gap-2'>
        <Text variant='inactive' size='small'>
          Standard VAT % per destination country (ISO-2). Headline revenue is reported net of VAT.
        </Text>
        {isLoading ? (
          <Text size='small'>loading…</Text>
        ) : (
          <div className='flex min-w-0 flex-col gap-2'>
            {rows.length > 0 && (
              <div aria-hidden className='hidden grid-cols-[5rem_1fr_10rem_2.75rem] gap-2 @sm:grid'>
                <Text variant='inactive' size='small'>
                  country
                </Text>
                <Text variant='inactive' size='small'>
                  rate %
                </Text>
                <Text variant='inactive' size='small'>
                  valid from
                </Text>
              </div>
            )}
            {rows.map((r, i) => (
              <div
                key={i}
                className='grid min-w-0 grid-cols-[1fr_1fr_2.75rem] items-end gap-2 @sm:grid-cols-[5rem_1fr_10rem_2.75rem] @sm:items-center'
              >
                <label className='flex min-w-0 flex-col gap-1'>
                  <Text component='span' variant='inactive' size='small' className='@sm:sr-only'>
                    country
                  </Text>
                  <Input
                    className='min-w-0 w-full uppercase'
                    maxLength={2}
                    placeholder='DE'
                    disabled={!canEdit}
                    value={r.countryCode}
                    onChange={(e) => upd(i, { countryCode: e.target.value })}
                  />
                </label>
                <label className='flex min-w-0 flex-col gap-1'>
                  <Text component='span' variant='inactive' size='small' className='@sm:sr-only'>
                    rate %
                  </Text>
                  <Input
                    className='min-w-0 w-full'
                    type='number'
                    step='0.01'
                    min='0'
                    max='100'
                    placeholder='21'
                    disabled={!canEdit}
                    value={r.ratePct}
                    onChange={(e) => upd(i, { ratePct: e.target.value })}
                  />
                </label>
                <label className='flex min-w-0 flex-col gap-1 col-span-2 @sm:col-span-1'>
                  <Text component='span' variant='inactive' size='small' className='@sm:sr-only'>
                    valid from
                  </Text>
                  <Input
                    className='min-w-0 w-full'
                    type='date'
                    disabled={!canEdit}
                    value={r.validFrom}
                    onChange={(e) => upd(i, { validFrom: e.target.value })}
                  />
                </label>
                <Close
                  className='col-start-3 row-start-1 @sm:col-auto @sm:row-auto'
                  disabled={!canEdit}
                  aria-label={`remove ${r.countryCode || 'country'}`}
                  onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}
                />
              </div>
            ))}
            {canEdit && (
              <AddDoor
                onClick={() =>
                  setRows((rs) => [...rs, { countryCode: '', ratePct: '', validFrom: '' }])
                }
              >
                country
              </AddDoor>
            )}
          </div>
        )}
      </div>
      {error && (
        <CalloutBox tone='error' className='mt-3'>
          <Text size='micro' component='span' role='alert'>
            <b>not saved</b> · {error}
          </Text>
        </CalloutBox>
      )}
    </ConfirmationModal>
  );
}

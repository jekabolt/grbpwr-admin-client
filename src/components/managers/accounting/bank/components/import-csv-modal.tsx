import { notify } from 'lib/stores/store';
import { useState } from 'react';
import { CalloutBox, ConfirmationModal, Select, Textarea, Text } from 'ui';
import { errorText, isRefused, isTransient, reasonOf } from '../../utils/feedback';
import { useImportBankCsv } from '../../utils/hooks';

// Parsers the backend accepts (PostBankTxnRequest.source; empty = revolut). Revolut is the only one
// live today; kept as a select so a second bank slots in without a layout change.
const SOURCES = [{ value: 'revolut', label: 'Revolut' }];

// Import bank statement (4.1): paste a raw Revolut CSV export, the backend parses it into inbox
// lines and dedupes against already-imported ones. The response counts (parsed / imported /
// skipped) are surfaced verbatim so an operator sees exactly what landed.
export function ImportCsvModal({ onClose }: { onClose: () => void }) {
  const importCsv = useImportBankCsv();
  const [source, setSource] = useState('revolut');
  const [csvText, setCsvText] = useState('');
  // An empty paste or the parser's refusal stands in the dialog until the next edit or attempt.
  const [refusal, setRefusal] = useState<string | null>(null);

  const submit = () => {
    if (!csvText.trim()) {
      setRefusal('paste the CSV export');
      return;
    }
    setRefusal(null);
    importCsv.mutate(
      { source, csvText },
      {
        onSuccess: (res) => {
          const parsed = res.parsed ?? 0;
          const imported = res.imported ?? 0;
          const skipped = res.skipped ?? 0;
          // The counts live nowhere else once the dialog closes: one result toast.
          const failed = Math.max(0, parsed - imported - skipped);
          notify({
            sev: failed > 0 ? 'warn' : 'ok',
            subject: 'BANK CSV',
            text: `imported ${imported} of ${parsed}`,
            bad: failed > 0 ? `${failed} failed` : undefined,
            detail: skipped > 0 ? `${skipped} duplicates skipped` : undefined,
          });
          onClose();
        },
        onError: (e) => {
          const said = errorText(e, 'failed to import CSV') ?? '';
          if (isRefused(e)) {
            setRefusal(said);
            return;
          }
          // Re-importing the same export is safe: duplicates are skipped.
          notify({
            sev: 'error',
            subject: 'BANK CSV',
            text: 'not imported',
            bad: reasonOf(e),
            detail: said,
            action: isTransient(e) ? { label: 'retry', onClick: submit } : undefined,
          });
        },
      },
    );
  };

  return (
    <ConfirmationModal
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      description='Paste a bank CSV export to import statement lines into the inbox'
      title='import bank statement'
      confirmLoading={importCsv.isPending}
      onConfirm={submit}
      confirmLabel='import'
      preventOutsideDismiss={!!csvText.trim()}
      closeOnConfirm={false}
    >
      <div className='flex flex-col gap-2.5 min-w-0'>
        <label className='flex flex-col gap-1'>
          <Text variant='inactive' size='small'>
            source
          </Text>
          <Select
            name='source'
            placeholder='source'
            itemClassName='min-h-8 [@media(pointer:coarse)]:min-h-11'
            items={SOURCES}
            value={source}
            onValueChange={setSource}
            fullWidth
          />
        </label>

        <div className='flex flex-col gap-1'>
          <Textarea
            name='csv-export'
            autoGrow={false}
            className='min-h-[220px] font-mono'
            value={csvText}
            aria-invalid={(refusal !== null && !csvText.trim()) || undefined}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
              setRefusal(null);
              setCsvText(e.target.value);
            }}
            autoFocus
            placeholder='csv export'
            aria-label='csv export'
            title='csv export'
          />
        </div>

        <Text variant='inactive' size='small'>
          Already-imported lines are skipped automatically — re-importing the same export is safe.
        </Text>

        {refusal && <CalloutBox tone='error'>{refusal}</CalloutBox>}
      </div>
    </ConfirmationModal>
  );
}

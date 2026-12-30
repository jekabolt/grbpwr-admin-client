import { useMemo, useState } from 'react';
import { Button, Select } from 'ui';
import { importPomCsv, inspectPomCsv, type PomCsvUnit } from './pom-csv';
import type { ShirtPom } from './points-of-measure';

export type CsvDraft = {
  text: string;
  filename: string;
  rows: readonly ShirtPom[];
  sizes: readonly string[];
  labels: readonly string[];
  unit: PomCsvUnit;
};

const reason = (e: unknown) => (e instanceof Error ? e.message : 'Check the file.');
const display = (n?: number) => (n === undefined ? '—' : String(Number(n.toFixed(4))));

export function PomCsvReview({
  draft,
  stale,
  onCancel,
  onApply,
}: {
  draft: CsvDraft;
  stale: boolean;
  onCancel: () => void;
  onApply: (result: ReturnType<typeof importPomCsv>) => void;
}) {
  const { text, filename, rows, sizes, labels } = draft;
  const [unit, setUnit] = useState(draft.unit);
  const [mapping, setMapping] = useState(new Map<number, string>());
  const [failed, setFailed] = useState('');
  const analysis = useMemo(() => {
    try {
      return { data: inspectPomCsv(text, sizes, labels) };
    } catch (e) {
      return { error: reason(e) };
    }
  }, [text, sizes, labels]);
  const result = useMemo(() => {
    if (!analysis.data) return;
    try {
      return {
        data: importPomCsv(text, rows, sizes, unit, () => 'pom-' + crypto.randomUUID(), {
          labels,
          mapping,
        }),
      };
    } catch (e) {
      return { error: reason(e) };
    }
  }, [analysis, text, rows, sizes, unit, labels, mapping]);
  const imported = result?.data;
  const missing =
    imported && sizes.flatMap((s, i) => (imported.sizes.includes(s) ? [] : [labels[i]]));
  const blanks = imported?.changes.reduce(
    (total, row) => total + row.values.filter((v) => v.to === undefined).length,
    0,
  );
  const error = stale
    ? 'The measurements or sizes changed. Reopen the file to review the current table.'
    : analysis.error || result?.error || failed;
  const source = analysis.data;
  const label = (size: string) => labels[sizes.indexOf(size)] ?? size;
  return (
    <section
      aria-label='Review measurement import'
      className='grid min-w-0 gap-2 border-b border-hairline py-2 text-control [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_select]:min-h-11'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <b className='break-all'>{filename}</b>
        {source && (
          <label className='flex items-center gap-2'>
            Unmarked values
            <Select
              native
              className='w-auto'
              value={unit}
              aria-label='Default import unit'
              onChange={(e) => {
                setFailed('');
                setUnit(e.target.value as PomCsvUnit);
              }}
            >
              {(['mm', 'cm', 'in'] as const).map((u) => (
                <option key={u}>{u}</option>
              ))}
            </Select>
          </label>
        )}
      </div>
      {source && (
        <>
          <p className='text-labelColor'>
            Column units take priority over row units. Preview in mm.
          </p>
          <div className='grid max-h-[28dvh] gap-1 overflow-y-auto overscroll-contain'>
            {source.columns.map((c) => {
              const custom = mapping.get(c.index) ?? c.known;
              const from =
                c.unit ?? [...new Set(source.rowUnits.map((u) => u ?? unit))].join(' / ');
              return (
                <label className='flex flex-wrap items-center justify-between gap-1' key={c.index}>
                  <span className='break-all'>
                    {c.label} · {from}
                    {!c.known && custom === undefined && ' · UNMATCHED'}
                  </span>
                  <Select
                    native
                    className='max-w-48'
                    aria-label={'Map ' + c.header}
                    value={custom ?? '?'}
                    onChange={(e) => {
                      setFailed('');
                      setMapping(new Map(mapping).set(c.index, e.target.value));
                    }}
                  >
                    <option value='?' disabled>
                      Choose size
                    </option>
                    {sizes.map((s, i) => (
                      <option key={s} value={s}>
                        {labels[i]}
                      </option>
                    ))}
                    {c.proposed && <option value={c.proposed}>Add {c.proposed}</option>}
                    <option value=''>Skip</option>
                  </Select>
                </label>
              );
            })}
          </div>
        </>
      )}
      {imported && (
        <>
          <b>
            {imported.added} new · {imported.updated} matched · {blanks} blank
          </b>
          {!!missing?.length && <span>Missing sizes · {missing.join(', ')}</span>}
          <span className='text-labelColor'>
            Blank lengths keep prior values. New rows have no linked pattern path.
          </span>
          <div
            className='max-h-[28dvh] overflow-auto overscroll-contain'
            tabIndex={0}
            role='region'
            aria-label='Measurement changes in mm'
          >
            {imported.changes.map((row) => (
              <div key={row.code} className='border-t border-hairline py-1'>
                <b>
                  {row.added ? '+ ' : ''}
                  {row.code} · {row.name}
                </b>
                <div className='flex flex-wrap gap-x-3 gap-y-1 tabular-nums'>
                  {row.values.map((v) => (
                    <span key={v.size}>
                      {label(v.size)} ·{' '}
                      {v.to === undefined ? 'blank' : display(v.from) + ' → ' + display(v.to)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {error && (
        <span role='alert' className='break-words'>
          {error}
        </span>
      )}
      <div className='flex gap-2'>
        <Button
          size='xs'
          type='button'
          variant='main'
          disabled={stale || !imported}
          onClick={() => {
            if (!imported || stale) return;
            try {
              onApply(imported);
            } catch (e) {
              setFailed(reason(e));
            }
          }}
        >
          Apply import
        </Button>
        <Button size='xs' type='button' variant='underline' onClick={onCancel}>
          Cancel import
        </Button>
      </div>
    </section>
  );
}

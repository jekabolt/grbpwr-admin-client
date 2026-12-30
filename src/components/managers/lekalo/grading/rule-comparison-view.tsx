import { useState } from 'react';
import { Accordion, Button, ChevronDownIcon, DataTable, ViewSwitch } from 'ui';
import type { AssignmentAudit, RuleDifference, CheckedPoint } from './rule-comparison';

function Differences({ rows, supplier = false }: { rows: RuleDifference[]; supplier?: boolean }) {
  const [xy, setXY] = useState(false);
  return (
    <DataTable stickyHeader className='table-fixed [overflow-wrap:anywhere] [&_td]:py-2'>
      <caption className='sr-only'>Rule changes</caption>
      <thead>
        <tr>
          <th data-align='left'>
            {rows.some((r) => r.moves) ? (
              <Button
                size='xs'
                variant={xy ? 'main' : 'secondary'}
                aria-pressed={xy}
                onClick={() => setXY(!xy)}
              >
                X/Y mm
              </Button>
            ) : (
              'Change'
            )}
          </th>
          <th data-align='left'>{supplier ? 'Original RUL' : 'Project'}</th>
          <th data-align='left'>{supplier ? 'Supplier RUL' : 'DXF + RUL'}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, before, after, moves }, i) => (
          <tr key={i} className='whitespace-pre-line'>
            <td data-align='left' className='font-semibold'>
              {label}
            </td>
            {moves && !xy ? (
              <td data-align='left' colSpan={2}>
                {moves.map(({ size, mm }) => (
                  <span className='block' key={size}>
                    {size} · moved {mm < 0.01 ? '<0.01' : Number(mm.toFixed(2))} mm
                  </span>
                ))}
              </td>
            ) : (
              <>
                <td data-align='left'>{before}</td>
                <td data-align='left' className='text-highlightColor'>
                  {after}
                </td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export function SupplierRuleChanges({
  changes,
  open,
}: {
  changes: RuleDifference[];
  open: boolean;
}) {
  if (!changes.length) return null;
  return (
    <Accordion key={String(open)} title='RUL changes' meta={changes.length} defaultOpen={open}>
      <div className='max-h-[28dvh] overflow-auto'>
        <Differences rows={changes} supplier />
        <p className='p-2 text-labelColor'>
          Compared with the original RUL. Only selected cuts can be updated.
        </p>
      </div>
    </Accordion>
  );
}

export function RuleAuditView({
  audit,
  details,
  openPoint,
  back,
}: {
  audit: AssignmentAudit;
  details: string[];
  openPoint?: (point: CheckedPoint) => void;
  back: () => void;
}) {
  const [view, setView] = useState<'changes' | 'points'>(
    audit.changes.length ? 'changes' : 'points',
  );
  return (
    <section
      aria-label='Rule assignments'
      className='flex flex-col gap-2 p-2 text-micro [@media(pointer:coarse)]:[&_button]:min-h-11'
    >
      <div className='flex flex-wrap gap-2 items-center justify-between'>
        <Button variant='secondary' size='sm' onClick={back} autoFocus>
          ‹ Back to export
        </Button>
        <ViewSwitch
          label='Rule comparison'
          value={view}
          onChange={setView}
          options={[
            { value: 'changes', label: 'Changes · ' + audit.changes.length },
            { value: 'points', label: 'Points · ' + (audit.checked + audit.uncertain) },
          ]}
        />
      </div>
      {!!audit.uncertain && (
        <p role='alert' className='text-error'>
          {audit.uncertain} project points could not be verified in every size.
        </p>
      )}
      <div className='max-h-[50dvh] overflow-y-auto border-y border-borderColor'>
        {view === 'changes' ? (
          audit.changes.length ? (
            <Differences rows={audit.changes} />
          ) : (
            <p className='p-2'>No differences found in the compared rules.</p>
          )
        ) : (
          <ul className='divide-y divide-borderColor [overflow-wrap:anywhere]'>
            {audit.points.map((p) => (
              <li
                key={JSON.stringify([p.piece, p.id])}
                className='flex items-center justify-between gap-2 px-2 py-1'
              >
                <span className='flex flex-wrap gap-2 items-center'>
                  <strong>{p.before}</strong>
                  {p.after && <span>→ {p.after}</span>}
                  <span
                    className={p.status === 'positions verified' ? 'text-labelColor' : 'text-error'}
                  >
                    {p.status}
                  </span>
                </span>
                {openPoint && (
                  <Button
                    variant='secondary'
                    size='sm'
                    className='flex shrink-0 items-center gap-1 whitespace-nowrap'
                    aria-label={'Open ' + p.piece + ' ' + p.id + ' ' + p.size}
                    onClick={() => openPoint(p)}
                  >
                    {p.size} · Open <ChevronDownIcon aria-hidden className='size-3 -rotate-90' />
                  </Button>
                )}
              </li>
            ))}
            {details.map((label, i) => (
              <li className='px-2 py-2' key={i}>
                {label}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className='text-labelColor'>
        Save the shirt project to keep rule names, links and local exceptions.
      </p>
    </section>
  );
}

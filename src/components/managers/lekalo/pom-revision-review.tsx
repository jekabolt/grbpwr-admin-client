import { Button, EmptyCell } from 'ui';
import { compareMeasurementRevision, type MeasurementRevision } from './pom-revision';
import type { ShirtPom } from './points-of-measure';

export function PomRevisionReview({
  revision,
  rows,
  sizes,
  labels,
  onClose,
}: {
  revision: MeasurementRevision;
  rows: readonly ShirtPom[];
  sizes: readonly string[];
  labels: readonly string[];
  onClose: () => void;
}) {
  let diff, error;
  try {
    diff = compareMeasurementRevision(revision, { rows, sizes, labels });
  } catch (e) {
    error = e instanceof Error ? e.message : 'Review the measurement sizes.';
  }
  return (
    <section
      aria-label='Compare project measurements'
      className='grid min-w-0 gap-2 border-b border-hairline py-2 text-control'
    >
      <div className='flex justify-between gap-2 items-center'>
        <b className='break-all'>
          {revision.file} · {revision.version}
        </b>
        <Button
          type='button'
          variant='secondary'
          size='xs'
          className='[@media(pointer:coarse)]:min-h-11'
          onClick={onClose}
        >
          Close comparison
        </Button>
      </div>
      <span className='break-all text-labelColor'>
        {revision.source} · Sample {revision.sample}
      </span>
      <span>Saved specs → current · mm · matched by code</span>
      {error && <span role='alert'>{error}</span>}
      {diff && (
        <b>{diff.length ? diff.length + ' measurements with changes' : 'No saved spec changes'}</b>
      )}
      <div className='max-h-[42dvh] overflow-auto overscroll-contain'>
        {diff?.map((row, i) => (
          <details key={row.code} open={i === 0} className='border-t border-hairline py-1'>
            <summary className='cursor-pointer content-center [@media(pointer:coarse)]:min-h-11'>
              {row.status} · {row.code} · {row.name}
            </summary>
            {row.details.map((d) => (
              <p className='text-labelColor' key={d}>
                {d}
              </p>
            ))}
            {row.changes.map(({ size, from, to }) => {
              const delta =
                from === undefined || to === undefined ? undefined : Number((to - from).toFixed(5));
              return (
                <div key={size} className='flex flex-wrap justify-between gap-2 tabular-nums'>
                  <b>{size}</b>
                  <span>
                    {from ?? <EmptyCell />} → {to ?? <EmptyCell />}
                    {delta !== undefined && ' (' + (delta > 0 ? '+' : '') + delta + ' mm)'}
                  </span>
                </div>
              );
            })}
          </details>
        ))}
      </div>
    </section>
  );
}

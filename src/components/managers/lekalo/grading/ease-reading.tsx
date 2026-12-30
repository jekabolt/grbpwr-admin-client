import { sewingDifferenceOutsideTolerance, type SeamLengthUnit } from '../seam-length-check';
import { millimetres } from './seam-board';

// Always name the piece whose length is being checked. If its partner
// is shorter, this piece can still be short of its own planned length.
export function easeReading(
  name: string,
  measured: number | undefined,
  residual: number | undefined,
  unit: SeamLengthUnit,
  limit?: number,
) {
  if (measured === undefined || residual === undefined || !Number.isFinite(residual)) return;
  const target = measured - residual;
  if (!(target > 0) || !Number.isFinite(target)) return;
  const difference = { differenceMm: residual, differencePercent: (100 * residual) / target };
  const amount = Math.abs(unit === 'mm' ? residual : difference.differencePercent);
  const outside =
    limit !== undefined && limit >= 0 && Number.isFinite(limit)
      ? sewingDifferenceOutsideTolerance(difference, unit, limit)
      : undefined;
  const value = amount > 0 && amount < 0.005 ? '<0.01' : Number(amount.toFixed(2));
  const exact = amount < 1e-8;
  const result = exact
    ? 'On target'
    : value + ' ' + unit + (residual > 0 ? ' above target' : ' below target');
  const short = exact ? 'On target' : value + ' ' + unit + (residual > 0 ? ' over' : ' short');
  const verdict =
    outside === undefined
      ? 'Not checked'
      : (outside ? 'Outside' : 'Within') + ' ±' + limit + ' ' + unit;
  return { name, target, result, short, verdict, outside };
}

export function EaseReading({
  reading,
  compact,
}: {
  reading: ReturnType<typeof easeReading>;
  compact?: boolean;
}) {
  if (!reading) return null;
  if (compact)
    return (
      <div data-ease-reading='' className='grid gap-1 border-t border-hairline pt-1 tabular-nums'>
        <div className='flex flex-wrap justify-between gap-x-1'>
          <span>{reading.name} target</span>
          <strong>{millimetres(reading.target)}</strong>
        </div>
        <div className='flex flex-wrap justify-between gap-x-1'>
          <strong className={reading.outside ? 'text-error' : ''}>{reading.short}</strong>
          <span>{reading.verdict}</span>
        </div>
      </div>
    );
  return (
    <div data-ease-reading='' className='flex flex-wrap gap-x-3 gap-y-1 tabular-nums'>
      <strong className={reading.outside ? 'text-error' : ''}>
        {reading.name} · {reading.result}
      </strong>
      <span>
        Target {millimetres(reading.target)} · {reading.verdict}
      </span>
    </div>
  );
}

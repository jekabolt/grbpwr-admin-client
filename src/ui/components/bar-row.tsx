/** Ranked horizontal bar: name, track, value. */
export function BarRow({
  name,
  pct,
  value,
  tone = 'ink',
}: {
  name: React.ReactNode;
  /** 0–100. */
  pct: number;
  value: React.ReactNode;
  tone?: 'ink' | 'up' | 'down';
}) {
  const fill = tone === 'up' ? 'bg-success' : tone === 'down' ? 'bg-error/60' : 'bg-textColor';
  const valueTone = tone === 'up' ? 'text-success' : tone === 'down' ? 'text-error' : '';
  return (
    <div className='grid grid-cols-2 items-center gap-2 py-0.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]'>
      <span className='truncate font-bold'>{name}</span>
      <span className='block h-3 bg-pageBg max-sm:col-span-2 max-sm:row-start-2'>
        <span
          className={`block h-3 ${fill}`}
          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
        />
      </span>
      <span
        className={`min-w-0 text-right font-bold tabular-nums [overflow-wrap:anywhere] ${valueTone}`}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * Waterfall step: bars are positioned, not just sized, so a running total reads as a
 * descent from revenue to margin.
 */
export function WaterfallRow({
  name,
  left,
  width,
  value,
  kind = 'pos',
  emphasis,
}: {
  name: React.ReactNode;
  /** 0–100, left edge of the bar. */
  left: number;
  /** 0–100, bar width. */
  width: number;
  value: React.ReactNode;
  kind?: 'pos' | 'neg' | 'final';
  emphasis?: boolean;
}) {
  const start = Number.isFinite(left) ? Math.max(0, Math.min(100, left)) : 0;
  const length = Number.isFinite(width) ? Math.max(0, Math.min(100 - start, width)) : 0;
  const fill = kind === 'neg' ? 'bg-error/55' : kind === 'final' ? 'bg-success' : 'bg-textColor';
  const valueTone = kind === 'neg' ? 'text-error' : kind === 'final' ? 'text-success' : '';
  return (
    <div className='grid grid-cols-2 items-center gap-2 py-0.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]'>
      <span className={`truncate ${emphasis ? 'font-bold' : 'text-labelColor'}`}>{name}</span>
      <span className='relative block h-[13px] bg-pageBg max-sm:col-span-2 max-sm:row-start-2'>
        <span
          className={`absolute top-0 h-[13px] ${fill}`}
          style={{ left: `${start}%`, width: `${length}%` }}
        />
      </span>
      <span
        className={`min-w-0 text-right font-bold tabular-nums [overflow-wrap:anywhere] ${valueTone}`}
      >
        {value}
      </span>
    </div>
  );
}

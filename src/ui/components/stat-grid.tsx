import Text from './text';

/**
 * The reference's `.stats` block: an auto-fitting grid of bordered cells, each a
 * label / value / sub triple. Used for KPI strips, run totals, cost summaries.
 *
 * A cell with no data must render `—`, never `0` — an empty strip that reads as
 * zero cost is worse than one that admits it has nothing.
 */
export function StatGrid({
  children,
  min = 110,
  className,
}: {
  children: React.ReactNode;
  /** Minimum cell width in px before the grid wraps. */
  min?: number;
  className?: string;
}) {
  return (
    // bg-bgColor: the strip is a white card. Without a fill the bordered cells are transparent and
    // the gray page ground shows through every KPI — data must read on white.
    <div
      className={`grid overflow-hidden border border-borderColor bg-bgColor ${className ?? ''}`}
      style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}
    >
      {children}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
  big,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: 'default' | 'up' | 'down';
  big?: boolean;
}) {
  const toneClass = tone === 'up' ? 'text-success' : tone === 'down' ? 'text-error' : undefined;
  return (
    // Each cell rules its right and bottom edge; -1px pushes the last column's and last row's rule
    // under the grid's own outline (clipped), so the edge is one line, not two.
    <div className='-mr-px -mb-px min-w-0 [overflow-wrap:anywhere] border-r border-b border-borderColor px-2.5 py-2'>
      <Text size='micro' variant='label' tracking='label' className='uppercase'>
        {label}
      </Text>
      <Text size={big ? 'statBig' : 'stat'} className={toneClass}>
        {value}
      </Text>
      {sub && (
        <Text size='micro' variant='label' className='uppercase'>
          {sub}
        </Text>
      )}
    </div>
  );
}

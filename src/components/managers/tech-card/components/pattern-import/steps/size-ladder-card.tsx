// «Sizes of this piece» on screen (b9, 7 Dec; mockup pieces-size-ladder-mockup.html): the list of
// the piece's sizes with their state and a bar of the cut's area, the warnings said at once, and
// for a size with no line «Build size N — pick where its line comes from». The sources are the
// existing edits (pieces.tsx builds them); this file only lays them out.
import type { ReactNode } from 'react';
import { Button, GroupLabel, Pill, Text } from 'ui';
import type { LadderRow, SizeState } from './size-ladder';

export type LadderSource = {
  label: string;
  note: string;
  testid: string;
  /** Why it does not apply here: the source is shown greyed with this, not hidden. */
  off?: string;
  pressed?: boolean;
  onClick: () => void;
};

/** The bar's colour is the line's colour on the sheet; the state is also said in words. */
const BAR: Record<SizeState, string> = {
  read: 'bg-textColor',
  unchecked: 'bg-textColor',
  held: 'bg-textColor',
  derived: 'bg-textColor',
  built: 'bg-warning',
  'as-drawn': 'border border-dashed border-error',
  absent: '',
  none: 'border border-dashed border-error',
};

function StateWords({ r }: { r: LadderRow }) {
  if (r.state === 'none') return <Pill tone='warn'>no line</Pill>;
  if (r.state === 'held') return <Pill tone='attention'>{r.how}</Pill>;
  if (r.state === 'as-drawn') return <Pill tone='mut'>{r.how}</Pill>;
  if (r.state === 'absent') return <Pill tone='gap'>{r.how}</Pill>;
  return (
    <span
      className={r.state === 'built' ? 'text-warning' : r.state === 'read' ? '' : 'text-labelColor'}
    >
      {r.how}
    </span>
  );
}

export function SizeLadder({
  rows,
  cur,
  label,
  same,
  shrinks,
  onPick,
  detail,
  batch,
  quiet,
  busy,
}: {
  rows: readonly LadderRow[];
  cur: number | null;
  label: (rank: number) => string;
  same: readonly [number, number][];
  shrinks: readonly [number, number][];
  onPick: (r: LadderRow) => void;
  /** What stands under the list for the selected size (the sources, or what it is). */
  detail: ReactNode;
  /** «Build the N missing sizes by grading»: shown when no size with no line is selected. */
  batch?: ReactNode;
  quiet?: ReactNode;
  busy: boolean;
}) {
  const missing = rows.filter((r) => r.state === 'none').length;
  const maxArea = Math.max(1, ...rows.map((r) => r.areaMm2 ?? 0));
  return (
    <span className='flex flex-col gap-2' data-testid='size-ladder'>
      <span className='flex flex-col gap-0.5'>
        <GroupLabel>
          {`sizes of this piece · ${missing ? `${missing} of ${rows.length} have no line` : `all ${rows.length} have a line`}`}
        </GroupLabel>
        <Text size='micro' variant='label' component='p'>
          The bar is the area of the cut. It must grow down the list.
        </Text>
      </span>
      <span className='flex flex-col divide-y divide-hairline'>
        {rows.map((r) => (
          <Button
            key={r.rank}
            variant={r.rank === cur ? 'main' : 'simpleReverse'}
            size='sm'
            aria-pressed={r.rank === cur}
            disabled={busy}
            data-testid={`ladder-${label(r.rank)}`}
            className='grid h-auto w-full grid-cols-[3rem_5rem_1fr] items-center gap-2 whitespace-normal px-1 py-1 text-left normal-case'
            onClick={() => onPick(r)}
          >
            <span className='font-bold'>{label(r.rank)}</span>
            <span className='block h-2 bg-pageBg'>
              {r.state !== 'absent' && (
                <span
                  className={`block h-2 ${BAR[r.state]}`}
                  style={{
                    width: `${r.areaMm2 != null ? Math.max(4, (100 * r.areaMm2) / maxArea) : 100}%`,
                  }}
                />
              )}
            </span>
            <span className='text-micro'>
              <StateWords r={r} />
            </span>
          </Button>
        ))}
      </span>
      {same.length > 0 && (
        <Text size='micro' component='p' className='text-error' data-testid='ladder-same'>
          {`${same.length} ${same.length === 1 ? 'size is' : 'sizes are'} cut exactly as another size (${same
            .map(([a, b]) => `${label(a)} = ${label(b)}`)
            .join(
              ', ',
            )}). The cut does not grow there. If the piece is not one line for these sizes, undo it.`}
        </Text>
      )}
      {shrinks.length > 0 && (
        <Text size='micro' component='p' className='text-error' data-testid='ladder-shrinks'>
          {shrinks
            .map(([a, b]) => `Size ${label(a)} is smaller than size ${label(b)} before it.`)
            .join(' ')}
        </Text>
      )}
      {batch}
      {detail}
      {quiet}
    </span>
  );
}

/** «Build size N — pick where its line comes from»: the sources in their fixed order. */
export function LadderSources({
  size,
  sources,
  busy,
}: {
  size: string;
  sources: readonly LadderSource[];
  busy: boolean;
}) {
  return (
    <span className='flex flex-col gap-1.5' data-testid='ladder-sources'>
      <GroupLabel>{`build size ${size} — pick where its line comes from`}</GroupLabel>
      {sources.map((s) => (
        <span key={s.testid} className='flex flex-col gap-0.5'>
          <Button
            variant='secondary'
            size='sm'
            className='w-full !text-left'
            aria-pressed={s.pressed}
            disabled={busy || !!s.off}
            data-testid={s.testid}
            onClick={s.onClick}
          >
            {s.label}
          </Button>
          <Text size='micro' variant='label' component='p'>
            {s.off ?? s.note}
          </Text>
        </span>
      ))}
    </span>
  );
}

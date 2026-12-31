import { Select } from 'ui';
import { pathOf, pointAt } from 'lib/grade-map/geom';
import type { SeamLengthDiagnostic as Row } from './seam-length-check';
import { AtDrawing } from './canvas-input';
import { orderedSpans, type SpanSelection, type SpanAddress } from './desk-chain';
import { coords, mm, signed } from './contour-review';

const chains = [0, 1] as const;
type Props = { row: Row; selected: SpanSelection; focus: string };
export function ChainInk({ row, selected, focus, id, unit }: Props & { id: string; unit: number }) {
  return (
    <g pointerEvents='none'>
      {chains.flatMap((side) =>
        orderedSpans(row, side).map(({ span, index, reverse, ordinal }) => {
          if (span.pieceId !== id) return null;
          const path = pathOf(span.samples, false);
          if (!path) return null;
          const chosen = selected[side] === index;
          const mid = pointAt(path, path.total / 2);
          const ahead = pointAt(
            path,
            path.total / 2 + (reverse ? -1 : 1) * Math.min(3 * unit, path.total / 3),
          );
          const angle = (Math.atan2(mid.y - ahead.y, ahead.x - mid.x) * 180) / Math.PI;
          const color = chosen ? 'var(--color-highlightColor)' : 'var(--color-textColor)';
          return (
            <g
              key={side + '-' + index}
              data-chain-span={ordinal + 1}
              data-selected={chosen || undefined}
              stroke={color}
              fill='none'
            >
              <polyline
                points={coords(span.samples)}
                strokeWidth={(chosen ? 2 : 1.5) * unit}
                strokeDasharray={chosen ? undefined : 4 * unit + ' ' + 3 * unit}
              />
              <g
                transform={
                  'translate(' +
                  mid.x +
                  ' ' +
                  -mid.y +
                  ') scale(' +
                  unit +
                  ') rotate(' +
                  angle +
                  ')'
                }
              >
                <path
                  data-chain-anchor={chosen && id === focus ? '' : undefined}
                  d='M-4 -5L2 0L-4 5'
                  strokeWidth='1.75'
                />
              </g>
              {chosen &&
                [span.samples[0]!, span.samples.at(-1)!].map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={-p.y}
                    r={3 * unit}
                    strokeWidth={1.5 * unit}
                    fill='var(--color-bgColor)'
                  />
                ))}
            </g>
          );
        }),
      )}
    </g>
  );
}

export function ChainControls({
  row,
  selected,
  focus,
  name,
  pick,
  summary,
}: Props & {
  name: (id: string) => string;
  summary: string;
  pick: (v: SpanAddress) => void;
}) {
  return (
    <AtDrawing
      kind='chain'
      target='[data-chain-anchor]'
      avoid='[data-fit-controls],[data-paper-actions],[data-fit-options],[data-chain-span],[data-chain-link]'
    >
      <div data-chain-controls='' className='min-w-0 flex-1 px-1 text-control tabular-nums'>
        <div className='flex items-center justify-between gap-2 px-1 py-1 text-labelColor'>
          <span className='text-textColor'>{summary}</span>
          <span className='shrink-0'>Ease {signed(row.expectedB - row.a)}</span>
        </div>
        {chains.map((side) => {
          const spans = orderedSpans(row, side);
          const index = selected[side];
          const v = spans.find((p) => p.index === index);
          if (!v) return null;
          const total = side === 0 ? row.a : row.b;
          const label = name(v.span.pieceId);
          return (
            <div key={side} className='flex min-w-0 items-center justify-between gap-2'>
              {spans.length > 1 ? (
                <Select
                  native
                  className='min-w-0 flex-1 border-0 text-control'
                  aria-label={
                    'Choose section of ' + spans.map((p) => name(p.span.pieceId)).join(' and ')
                  }
                  value={index}
                  onChange={(e) => pick({ side, index: Number(e.target.value) })}
                >
                  {spans.map((p) => (
                    <option key={p.index} value={p.index}>
                      {p.ordinal + 1}/{spans.length} · {name(p.span.pieceId)} ·{' '}
                      {mm(p.span.lengthMm)}
                    </option>
                  ))}
                </Select>
              ) : (
                <span className='min-w-0 truncate px-1'>{label}</span>
              )}
              <span
                className={
                  'shrink-0 pr-1 ' + (v.span.pieceId === focus ? 'text-highlightColor' : '')
                }
              >
                {spans.length > 1 ? 'Total ' : ''}
                {mm(total)}
              </span>
            </div>
          );
        })}
      </div>
    </AtDrawing>
  );
}

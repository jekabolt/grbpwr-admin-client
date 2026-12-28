import { useEffect, useRef } from 'react';
import { Select, Button, Close } from 'ui';
import { pathOf, pointAt } from 'lib/grade-map/geom';
import type { ShirtPoint } from './fixture';
import { FitPatternIcon } from './finishing-review';
import {
  CanvasBottomPanel,
  canvasPanelBodyClass,
  canvasPanelHeaderClass,
} from './canvas-bottom-panel';
import type { GradedLengthEdge, GradedLengthRow } from './grade-lengths';

const length = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const delta = new Intl.NumberFormat('en', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});
export type GradeLengthDisplay = 'length' | 'difference';

function readout(mm: number, baseMm: number, display: GradeLengthDisplay, projected?: boolean) {
  const change = mm - baseMm;
  const formatted =
    display === 'length' ? length.format(mm) : delta.format(Math.abs(change) < 0.005 ? 0 : change);
  return (projected ? '≈' : '') + formatted;
}

export function GradeLengthCanvasValue({
  points,
  center,
  unit,
  size,
  mm,
  baseMm,
  display,
  projected,
  color,
}: {
  points: readonly ShirtPoint[];
  center: ShirtPoint;
  unit: number;
  size: string;
  mm: number;
  baseMm: number;
  display: GradeLengthDisplay;
  projected?: boolean;
  color: string;
}) {
  const path = pathOf(points, false);
  if (!path) return null;
  const middle = path.total / 2;
  const at = pointAt(path, middle);
  const step = Math.min(middle, 4 * unit);
  const before = pointAt(path, middle - step);
  const after = pointAt(path, middle + step);
  const dx = after.x - before.x;
  const dy = after.y - before.y;
  const span = Math.hypot(dx, dy);
  const normal = span ? { x: -dy / span, y: dx / span } : { x: 0, y: 1 };
  const inward = normal.x * (center.x - at.x) + normal.y * (center.y - at.y) < 0 ? -1 : 1;
  const x = normal.x * inward;
  const y = normal.y * inward;
  return (
    <text
      data-graded-length-canvas-value=''
      x={at.x + x * 14 * unit}
      y={-at.y - y * 14 * unit + 4 * unit}
      fontSize={12 * unit}
      fontFamily='var(--font-family-mono)'
      fontWeight={600}
      fill={color}
      stroke='var(--color-bgColor)'
      strokeWidth={4}
      vectorEffect='non-scaling-stroke'
      paintOrder='stroke'
      strokeLinejoin='round'
      textAnchor={x < -0.5 ? 'end' : x > 0.5 ? 'start' : 'middle'}
      aria-hidden
      pointerEvents='none'
    >
      {size} {readout(mm, baseMm, display, projected)} mm
    </text>
  );
}

export function GradeLengthIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.5}
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden
    >
      <path d='M3 5h14m-14-2v4m14-4v4M3 10h10m-10-2v4m10-4v4M3 15h6m-6-2v4m6-4v4' />
    </svg>
  );
}

const selectClass = 'text-control';
const valueClass =
  'flex min-h-9 [@media(pointer:coarse)]:min-h-11 w-full items-center justify-center whitespace-nowrap px-2 tabular-nums';

export function ShirtGradeLengthPanel({
  baseSize,
  pieces,
  pieceId,
  role,
  edges,
  edge,
  rows,
  preview,
  pending,
  color,
  height,
  display,
  onHeight,
  onPiece,
  onEdge,
  onPreview,
  onDisplay,
  onFit,
  onClose,
}: {
  baseSize: string;
  pieces: readonly { id: string; label: string }[];
  pieceId?: string;
  role?: 'cut' | 'sewing';
  edges: readonly GradedLengthEdge[];
  edge?: GradedLengthEdge;
  rows: readonly GradedLengthRow[];
  preview?: string;
  pending?: boolean;
  color: (size: string) => string;
  height: number;
  display: GradeLengthDisplay;
  onHeight: (height: number) => void;
  onPiece: (id: string) => void;
  onEdge: (id: string) => void;
  onPreview: (size: string | undefined) => void;
  onDisplay: (display: GradeLengthDisplay) => void;
  onFit: () => void;
  onClose: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  const baseMm = rows.find(({ size }) => size === baseSize)?.mm ?? edge?.mm ?? 0;
  const piece = pieces.find(({ id }) => id === pieceId);
  const fitLabel = piece ? 'Fit piece' : 'Fit patterns';
  const outlineLabel = role === 'sewing' ? 'Stitch line' : 'Cut outline';
  const canPreview = rows.some(({ size, mm }) => size !== baseSize && mm !== undefined);
  const compared = rows.find(({ size, mm }) => size === preview && mm !== undefined);
  return (
    <CanvasBottomPanel
      id='lekalo-grade-lengths'
      label='Graded lengths'
      resizeLabel='Graded lengths panel height'
      height={height}
      onHeight={onHeight}
      onClose={onClose}
      className='@container/graded'
    >
      <header className={canvasPanelHeaderClass}>
        <h2 tabIndex={-1} ref={title} className='text-small font-semibold focus:outline-none'>
          Graded lengths
        </h2>
        <div className='flex items-center gap-2'>
          {piece && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              onClick={() => onPiece('')}
              className='min-h-7'
            >
              All pieces
            </Button>
          )}
          <Button
            type='button'
            size='xs'
            variant='secondary'
            onClick={onFit}
            aria-label={fitLabel}
            title={fitLabel}
            className='grid! size-7 shrink-0 place-items-center p-0!'
          >
            <FitPatternIcon />
          </Button>
          <Close type='button' className='cad-panel-close' aria-label='Close graded lengths' onClick={onClose} />
        </div>
      </header>

      <div className={canvasPanelBodyClass + ' space-y-3 text-micro'}>
        {edge ? (
          <section aria-label='Lengths by size' className='space-y-2'>
            <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
              <div>
                <h3 className='break-words font-semibold'>
                  {piece?.label} · {edge.label}
                </h3>
                <p className='text-labelColor'>
                  {edge.kind === 'outline' ? outlineLabel : 'Internal line'}
                </p>
              </div>
              <div
                role='group'
                aria-label='Display graded measurements'
                className='flex items-stretch gap-px border border-borderColor bg-borderColor'
              >
                {(
                  [
                    ['length', 'Length (mm)'],
                    ['difference', 'Δ vs ' + baseSize],
                  ] as const
                ).map(([key, label]) => (
                  <Button
                    key={key}
                    type='button'
                    size='xs'
                    variant='simpleReverse'
                    aria-pressed={display === key}
                    className='min-h-6 aria-pressed:bg-textColor! aria-pressed:text-bgColor!'
                    onClick={() => onDisplay(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            {pending ? (
              <p role='status'>Finding graded lines…</p>
            ) : (
              <>
                <div className='overflow-x-auto'>
                  <table
                    aria-label='Graded measurements in millimetres'
                    className='w-full border-collapse text-center'
                  >
                    <thead className='border-y border-hairline bg-pageBg text-labelColor'>
                      <tr>
                        {rows.map(({ size }) => (
                          <th
                            key={size}
                            scope='col'
                            className='min-w-16 whitespace-nowrap px-2 py-1.5 font-normal'
                          >
                            {size}
                            {size === baseSize && (
                              <>
                                {' '}
                                <span className='text-labelColor'>Base</span>
                              </>
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className='border-b border-hairline'>
                        {rows.map((row) => {
                          const { mm, size, projected, unavailable } = row;
                          const base = size === baseSize;
                          const active = size === preview;
                          const formatted =
                            mm === undefined ? undefined : readout(mm, baseMm, display, projected);
                          return (
                            <td key={size} className={base ? 'bg-pageBg font-semibold' : undefined}>
                              {base || formatted === undefined ? (
                                <span className={valueClass + (base ? '' : ' text-labelColor')}>
                                  {formatted ?? unavailable}
                                </span>
                              ) : (
                                <Button
                                  variant='surface'
                                  aria-pressed={active}
                                  aria-label={'Preview ' + size + ' on pattern'}
                                  className={
                                    valueClass +
                                    ' gap-1.5 hover:bg-pageBg ' +
                                    (active
                                      ? 'bg-pageBg font-semibold underline underline-offset-4'
                                      : '')
                                  }
                                  onClick={() => onPreview(active ? undefined : size)}
                                >
                                  <span
                                    className='size-1.5 shrink-0'
                                    style={{ backgroundColor: color(size) }}
                                    aria-hidden
                                  />
                                  {formatted}
                                </Button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
                {canPreview && (
                  <p role='status' className='text-labelColor'>
                    {compared
                      ? compared.size + ' on pattern. Click its value again to hide it.'
                      : 'Click a value to show that size on the pattern.'}
                  </p>
                )}
                {rows.some(({ projected }) => projected) && (
                  <p className='text-labelColor'>≈ Estimated from graded geometry.</p>
                )}
                {rows.length < 2 && (
                  <p className='text-labelColor'>
                    Add another size in the piece’s Grading settings.
                  </p>
                )}
              </>
            )}
          </section>
        ) : (
          <p className='text-control font-semibold'>
            Click a line on the pattern to compare sizes.
          </p>
        )}

        <details className='border-t border-hairline pt-2'>
          <summary className='cursor-pointer content-center uppercase text-labelColor'>Choose a line from the list</summary>
          <div className='mt-2 grid gap-2 @min-[21rem]/graded:grid-cols-2'>
            <label className='grid min-w-0 gap-1'>
              Pattern piece
              <Select
                native
                className={selectClass}
                value={pieceId ?? ''}
                onChange={(event) => onPiece(event.currentTarget.value)}
              >
                <option value=''>Choose a piece</option>
                {pieces.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label className='grid min-w-0 gap-1'>
              Line to compare
              <Select
                native
                className={selectClass}
                disabled={!edges.length}
                value={edge?.key ?? ''}
                onChange={(event) => onEdge(event.currentTarget.value)}
              >
                <option value=''>
                  {piece && !edges.length ? 'No measurable lines' : 'Choose a line'}
                </option>
                {[
                  ['outline', outlineLabel],
                  ['internal', 'Internal lines'],
                ].map(([kind, label]) => {
                  const matches = edges.filter(
                    (line) => (line.kind === 'outline') === (kind === 'outline'),
                  );
                  return (
                    matches.length > 0 && (
                      <optgroup key={kind} label={label}>
                        {matches.map(({ key, label: name, mm }) => (
                          <option key={key} value={key}>
                            {name} · {length.format(key === edge?.key ? baseMm : mm)} mm
                          </option>
                        ))}
                      </optgroup>
                    )
                  );
                })}
              </Select>
            </label>
          </div>
        </details>
      </div>
    </CanvasBottomPanel>
  );
}

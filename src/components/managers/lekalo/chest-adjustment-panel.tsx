import { useEffect, useRef, useState } from 'react';
import { Input, Button, Close, EmptyCell } from 'ui';
import type { ShirtPoint } from './fixture';
import {
  CanvasBottomPanel,
  canvasPanelBodyClass,
  canvasPanelHeaderClass,
} from './canvas-bottom-panel';
import { chestDropMm, type readShirtChest } from './chest-adjustment';
import type { PrecisionPreview } from './precision-pattern-preview';

type Chest = ReturnType<typeof readShirtChest>;
export type ChestAdjustmentPreview = { after: Chest; impact: PrecisionPreview };
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const mm = (value: number) => number.format(value) + ' mm';
const points = (line: readonly ShirtPoint[]) => line.map(({ x, y }) => x + ',' + -y).join(' ');
const field = 'tabular-nums';
const small = 'min-h-8 normal-case!';

export function ChestAdjustmentPanel({
  before,
  startingTarget,
  size,
  pieces,
  activePiece,
  preview,
  error,
  onFocusPiece,
  onPreview,
  onClear,
  onApply,
  onClose,
  onSizeRange,
}: {
  before: Chest;
  startingTarget: number;
  size: string;
  pieces: readonly { id: string; label: string }[];
  activePiece?: string;
  onFocusPiece: (id: string | undefined) => void;
  preview?: ChestAdjustmentPreview;
  error?: string;
  onPreview: (target: number, share: number) => void;
  onClear: () => void;
  onApply: () => void;
  onClose: () => void;
  onSizeRange?: (delta: number, share: number) => void;
}) {
  const [target, setTarget] = useState(String(Number(startingTarget.toFixed(2))));
  const [share, setShare] = useState('50');
  const [showSeams, setShowSeams] = useState(false);
  const [height, setHeight] = useState(() => (matchMedia('(max-width: 420px)').matches ? 70 : 56));
  const targetField = useRef<HTMLInputElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => targetField.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (preview) applyButton.current?.focus({ preventScroll: true });
  }, [preview]);
  const actual = before.front + before.back;
  const forecast = preview ? preview.after.front + preview.after.back : undefined;
  const requested = Number(target);
  const proportion = Number(share);
  const valid =
    target.trim() && share.trim() && requested > 0 && proportion >= 0 && proportion <= 100;
  const delta = Number.isFinite(requested) && requested > 0 ? requested - actual : 0;
  const displayedDelta = (value: number) => {
    const rounded = Number(value.toFixed(2));
    return (rounded > 0 ? '+' : '') + mm(rounded);
  };
  return (
    <CanvasBottomPanel
      id='lekalo-chest-adjustment'
      label='Adjust half chest'
      resizeLabel='Chest adjustment panel height'
      height={height}
      onHeight={setHeight}
      onClose={onClose}
      className='@container/chest'
    >
      <form
        className='flex min-h-0 flex-1 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !preview) onPreview(requested, proportion);
        }}
      >
        <header className={canvasPanelHeaderClass}>
          <div className='flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5'>
            <h2 className='text-small font-semibold'>Adjust half chest</h2>
            <span className='text-micro text-labelColor'>Size {size}</span>
          </div>
          <div className='flex shrink-0 items-center gap-1'>
            {preview && (
              <Button
                type='button'
                size='xs'
                variant='secondary'
                className='min-h-7 px-1.5 normal-case! @min-[38rem]/chest:hidden!'
                aria-expanded={showSeams}
                onClick={() => setShowSeams(!showSeams)}
              >
                {showSeams ? 'Edit target' : 'Seams (' + preview.impact.seams.length + ')'}
              </Button>
            )}
            <Close type='button' aria-label='Close chest adjustment' onClick={onClose} />
          </div>
        </header>
        <div
          role='group'
          aria-label='Focus chest panel'
          className='flex shrink-0 flex-wrap gap-1 border-b border-hairline px-3 py-1'
        >
          {[{ id: undefined, label: 'All' }, ...pieces].map(({ id, label }) => (
            <Button
              key={id ?? 'all'}
              type='button'
              size='xs'
              aria-pressed={id === activePiece}
              variant={id === activePiece ? 'main' : 'secondary'}
              className='min-h-7 px-1.5 normal-case!'
              onClick={() => onFocusPiece(id)}
            >
              {label}
            </Button>
          ))}
        </div>
        {preview && (
          <div
            aria-label='Contour legend'
            className='flex shrink-0 flex-wrap gap-x-3 border-b border-hairline px-3 py-1 text-micro text-labelColor'
          >
            <span className='inline-flex items-center gap-1.5'>
              <i aria-hidden className='w-4 border-t border-textColor' />
              Current cut
            </span>
            <span className='inline-flex items-center gap-1.5'>
              <i aria-hidden className='w-4 border-t border-highlightColor' />
              Preview cut
            </span>
          </div>
        )}
        <div
          className={
            canvasPanelBodyClass +
            ' grid content-start gap-3 px-3 py-2 text-micro @min-[38rem]/chest:grid-cols-[minmax(0,1fr)_minmax(15rem,1fr)]'
          }
        >
          <div
            className={
              (showSeams && preview ? 'hidden ' : 'grid ') +
              'min-w-0 content-start gap-2 @min-[38rem]/chest:grid'
            }
          >
            <dl className='grid grid-cols-2 gap-2 border-b border-hairline pb-2 tabular-nums'>
              <div>
                <dt className='text-labelColor'>Current</dt>
                <dd className='font-semibold'>{mm(actual)}</dd>
              </div>
              <div>
                <dt className='text-labelColor'>Projected</dt>
                <dd aria-live='polite' className='font-semibold'>
                  {forecast === undefined ? <EmptyCell /> : mm(forecast)}
                </dd>
              </div>
            </dl>
            <div className='grid grid-cols-2 gap-2'>
              <label className='grid min-w-0 gap-1'>
                Target (mm)
                <Input
                  ref={targetField}
                  className={field}
                  type='number'
                  min='1'
                  step='any'
                  required
                  value={target}
                  onChange={(event) => {
                    setTarget(event.currentTarget.value);
                    onClear();
                  }}
                />
              </label>
              <label className='grid min-w-0 gap-1'>
                Front share (%)
                <Input
                  className={field}
                  type='number'
                  min='0'
                  max='100'
                  step='any'
                  required
                  value={share}
                  onChange={(event) => {
                    setShare(event.currentTarget.value);
                    onClear();
                  }}
                />
              </label>
            </div>
            {valid && (
              <dl
                className='grid grid-cols-2 gap-2 tabular-nums'
                aria-label='Width change by panel'
              >
                <div>
                  <dt className='text-labelColor'>Front change</dt>
                  <dd>{displayedDelta((delta * proportion) / 100)}</dd>
                </div>
                <div>
                  <dt className='text-labelColor'>Back change</dt>
                  <dd>{displayedDelta(delta * (1 - proportion / 100))}</dd>
                </div>
              </dl>
            )}
            <p className='text-labelColor'>
              {chestDropMm} mm below the armhole along the stitch line.
            </p>
            <p className='text-labelColor'>Fixed shoulders, neckline and center placket.</p>
            {error && (
              <p role='alert' className='text-error'>
                {error}
              </p>
            )}
          </div>
          {preview && (
            <section
              aria-label='Affected seam lengths'
              className={(showSeams ? '' : 'hidden ') + 'min-w-0 @min-[38rem]/chest:block'}
            >
              <h3 className='mb-1 font-semibold'>Affected seam lengths</h3>
              {preview.impact.seams.length ? (
                <ul className='divide-y divide-hairline border-y border-hairline'>
                  {preview.impact.seams.map(({ id, name, before: old, after, sideNames }) => (
                    <li className='grid gap-1 py-1.5 tabular-nums' key={id}>
                      <div className='flex flex-wrap justify-between gap-x-1'>
                        <span>{name}</span>
                        {after && (
                          <span className='text-labelColor'>
                            Mismatch {mm(Math.abs(after[0] - after[1]))}
                          </span>
                        )}
                      </div>
                      {sideNames.map((label, index) => (
                        <div
                          key={index}
                          className='flex flex-wrap justify-between gap-x-1 text-labelColor'
                        >
                          <span>{label}</span>
                          <span>
                            {old?.[index] === undefined || after?.[index] === undefined
                              ? 'Unavailable'
                              : mm(old[index]) + ' \u2192 ' + mm(after[index])}
                          </span>
                        </div>
                      ))}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className='text-labelColor'>The checked seam lengths stay within 0.02 mm.</p>
              )}
            </section>
          )}
        </div>
        <footer className='flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-hairline px-3 py-1.5'>
          <Button type='button' size='xs' variant='secondary' className={small} onClick={onClose}>
            Cancel
          </Button>
          {preview && onSizeRange && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              className={small}
              onClick={() => onSizeRange(delta, proportion)}
            >
              Across sizes
            </Button>
          )}
          {preview ? (
            <Button
              ref={applyButton}
              type='button'
              size='xs'
              variant='main'
              className={small}
              onClick={onApply}
            >
              Apply to pattern
            </Button>
          ) : (
            <Button
              type='submit'
              size='xs'
              variant='main'
              className={small}
              disabled={!valid || Math.abs(delta) < 0.02}
            >
              Preview changes
            </Button>
          )}
        </footer>
      </form>
    </CanvasBottomPanel>
  );
}

export function ChestAdjustmentOverlay({
  pieceId,
  before,
  preview,
  unit,
}: {
  pieceId: string;
  before: Chest;
  preview?: ChestAdjustmentPreview;
  unit: number;
}) {
  const frame = before.frames.find((value) => value.pieceId === pieceId);
  if (!frame) return null;
  const next = preview?.after.frames.find((value) => value.pieceId === pieceId);
  const contours = preview?.impact.pieces.get(pieceId) ?? [];
  const visible = next ?? frame;
  return (
    <g aria-hidden pointerEvents='none' data-chest-panel={pieceId}>
      {contours.map((line, index) => (
        <polygon
          key={index}
          points={points(line.after)}
          data-chest-preview-outline=''
          fill='none'
          stroke='var(--color-highlightColor)'
          strokeDasharray={index > 0 ? '3 3' : undefined}
          strokeWidth={index > 0 ? 1.15 : 2}
          vectorEffect='non-scaling-stroke'
        />
      ))}
      {next && (
        <polyline
          points={points(frame.ends)}
          fill='none'
          stroke='var(--color-labelColor)'
          strokeWidth={1.4}
          strokeDasharray='3 3'
          vectorEffect='non-scaling-stroke'
        />
      )}
      <polyline
        points={points(visible.ends)}
        fill='none'
        stroke='var(--color-highlightColor)'
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
        data-chest-measure-line=''
      />
      {visible.ends.map(({ x, y }, index) => (
        <circle
          key={index}
          cx={x}
          cy={-y}
          r={unit * 3.5}
          fill='var(--color-bgColor)'
          stroke='var(--color-highlightColor)'
          strokeWidth={1.5}
          vectorEffect='non-scaling-stroke'
        />
      ))}
    </g>
  );
}

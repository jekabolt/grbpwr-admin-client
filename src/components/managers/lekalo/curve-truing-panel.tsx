import type { ChangeEvent } from 'react';
import { Button, Input } from 'ui';
import {
  trueCurveAngleTolerance,
  type TrueCurveSide,
  type TrueSeamEnd,
  type TrueTangentMode,
} from './curve-truing';
import type { ShirtPoint } from './fixture';
import type { PrecisionSeamChange } from './precision-pattern-preview';

export type TrueCurveDraft = {
  seamId: string;
  end: TrueSeamEnd;
  tangent: TrueTangentMode;
  reach: string;
  applied?: { before: number; after: number };
};

export type TrueCurveResult = {
  gapDegrees: number;
  afterDegrees: number;
  sides: readonly TrueCurveSide[];
  relatedSeams?: readonly PrecisionSeamChange[];
};

const line = (points: readonly ShirtPoint[]) => points.map(({ x, y }) => x + ',' + -y).join(' ');
const degrees = (value: number) => value.toLocaleString('en', { maximumFractionDigits: 2 }) + '°';
const mm = (value: number) => value.toLocaleString('en', { maximumFractionDigits: 1 }) + ' mm';

function JoinedCurves({
  sides,
  labels,
  applied,
  onFocus,
}: {
  sides: readonly TrueCurveSide[];
  labels: readonly string[];
  applied: boolean;
  onFocus: (side: number) => void;
}) {
  const acrossSeam = (points: readonly ShirtPoint[]) => points.map(({ x, y }) => ({ x: y, y: x }));
  const all = acrossSeam(
    sides.flatMap(({ alignedBefore, alignedAfter }) => [...alignedBefore, ...alignedAfter]),
  );
  const padding = 6;
  const xs = all.map(({ x }) => x);
  const ys = all.map(({ y }) => -y);
  const minX = Math.min(...xs, 0) - padding;
  const minY = Math.min(...ys, -7) - padding;
  const maxX = Math.max(...xs, 0) + padding;
  const maxY = Math.max(...ys, 0) + padding;
  const viewBox = [minX, minY, maxX - minX, maxY - minY].join(' ');
  const drawings = applied ? (['Applied'] as const) : (['Original', 'Preview'] as const);
  return (
    <figure className='grid gap-1 border-y border-hairline py-1.5'>
      <div className={applied ? 'grid' : 'grid grid-cols-2 gap-1.5'}>
        {drawings.map((label) => {
          const original = label === 'Original';
          const color = original ? 'var(--color-textColor)' : '#185596';
          return (
            <div key={label} className='min-w-0'>
              <div className='font-semibold'>{label}</div>
              <svg
                role='img'
                aria-label={label + ' curves and tangent guides aligned at the stitch line'}
                viewBox={viewBox}
                className='h-22 w-full bg-pageBg'
                fill='none'
              >
                <line
                  y2={-8}
                  stroke='var(--color-labelColor)'
                  strokeDasharray='2 2'
                  vectorEffect='non-scaling-stroke'
                />
                {sides.map(
                  ({
                    pieceId,
                    alignedBefore,
                    alignedAfter,
                    alignedTangentBefore,
                    alignedTangentAfter,
                  }) => {
                    const points = acrossSeam(original ? alignedBefore : alignedAfter);
                    const tangent = original ? alignedTangentBefore : alignedTangentAfter;
                    const end = { x: tangent.y * 10, y: -tangent.x * 10 };
                    return (
                      <g key={pieceId}>
                        <polyline
                          points={line(points)}
                          stroke={color}
                          strokeWidth={1.8}
                          vectorEffect='non-scaling-stroke'
                        />
                        <line
                          data-true-tangent=''
                          x2={end.x}
                          y2={end.y}
                          stroke='var(--color-bgColor)'
                          strokeWidth={3.5}
                          vectorEffect='non-scaling-stroke'
                        />
                        <line
                          x2={end.x}
                          y2={end.y}
                          stroke={color}
                          strokeDasharray='3 2'
                          strokeWidth={1.2}
                          vectorEffect='non-scaling-stroke'
                        />
                      </g>
                    );
                  },
                )}
                <circle
                  r={Math.min(maxY - minY, maxX - minX) / 42}
                  fill='var(--color-bgColor)'
                  stroke={color}
                  vectorEffect='non-scaling-stroke'
                />
              </svg>
            </div>
          );
        })}
      </div>
      <figcaption className='flex flex-wrap justify-between gap-1'>
        {labels.map((label, index) => (
          <Button
            key={index}
            type='button'
            size='xs'
            variant='underline'
            className='min-h-7 normal-case!'
            aria-label={'Focus ' + label + ' on pattern'}
            onClick={() => onFocus(index)}
          >
            {index === 0 ? 'A' : 'B'} · {label}
          </Button>
        ))}
      </figcaption>
    </figure>
  );
}

export function TrueCurvePanel({
  draft,
  seamOptions,
  endLabels,
  labels,
  preview,
  error,
  onChange,
  onFocus,
  onApply,
  onCancel,
}: {
  draft: TrueCurveDraft;
  seamOptions: readonly { id: string; label: string }[];
  endLabels?: Record<TrueSeamEnd, string>;
  labels: readonly string[];
  preview?: TrueCurveResult;
  error?: string;
  onChange: (changes: Partial<TrueCurveDraft>) => void;
  onFocus: (side: number) => void;
  onApply: () => void;
  onCancel: () => void;
}) {
  const select = 'min-h-8 max-w-full border border-borderColor bg-bgColor px-1';
  const smooth = preview && preview.gapDegrees < trueCurveAngleTolerance;
  return (
    <form
      aria-label='True at seam'
      className='pointer-events-auto grid w-80 max-w-full gap-1.5 border border-borderColor bg-bgColor px-2 py-1.5 text-micro'
      onSubmit={(event) => {
        event.preventDefault();
        if (preview && !smooth && !draft.applied) onApply();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <strong>True at seam</strong>
      <label className='grid gap-0.5'>
        Stitching seam
        <select
          className={select}
          value={draft.seamId}
          onChange={(event) => onChange({ seamId: event.currentTarget.value })}
        >
          {seamOptions.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className='grid grid-cols-2 gap-1.5'>
        <label className='grid gap-0.5'>
          Seam end
          <select
            className={select}
            value={draft.end}
            onChange={(event) => onChange({ end: event.currentTarget.value as TrueSeamEnd })}
          >
            <option value='start'>{endLabels?.start ?? 'Start of seam'}</option>
            <option value='end'>{endLabels?.end ?? 'End of seam'}</option>
          </select>
        </label>
        <label className='grid gap-0.5'>
          Blend length (mm)
          <Input
            type='number'
            min='2'
            max='100'
            step='any'
            className='min-h-8 focus-visible:[outline:2px_solid_var(--color-highlightColor)]! focus-visible:outline-offset-1!'
            value={draft.reach}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              onChange({ reach: event.currentTarget.value })
            }
          />
        </label>
      </div>
      <label className='grid gap-0.5'>
        Tangent
        <select
          className={select}
          value={draft.tangent}
          onChange={(event) => onChange({ tangent: event.currentTarget.value as TrueTangentMode })}
        >
          <option value='blend'>Blend both sides</option>
          <option value='keep-a'>Keep side A</option>
          <option value='keep-b'>Keep side B</option>
        </select>
      </label>
      {preview && (
        <JoinedCurves
          sides={preview.sides}
          labels={labels}
          applied={Boolean(draft.applied)}
          onFocus={onFocus}
        />
      )}
      {preview && !draft.applied && (
        <div className='grid gap-0.5'>
          <p>Dashed guides show tangent directions.</p>
          <p className='font-semibold tabular-nums'>
            Tangent mismatch {degrees(preview.gapDegrees)} → {degrees(preview.afterDegrees)}
          </p>
          <p className='tabular-nums'>
            Blend length A {mm(preview.sides[0]!.reachMm)} · B {mm(preview.sides[1]!.reachMm)}
          </p>
          {!!preview.relatedSeams?.length && (
            <details>
              <summary className='min-h-6 cursor-pointer py-1'>
                {preview.relatedSeams.length} related{' '}
                {preview.relatedSeams.length === 1 ? 'seam' : 'seams'}
              </summary>
              <ul className='grid max-h-24 gap-1 overflow-y-auto overscroll-contain'>
                {preview.relatedSeams.map(({ id, name, before, after }) => (
                  <li key={id} className='border-t border-hairline py-1'>
                    <span className='font-semibold'>{name}</span>
                    {['A', 'B'].map((side, index) => (
                      <div key={side} className='tabular-nums'>
                        {side} {before ? mm(before[index]!) : 'Unavailable'} →{' '}
                        {after ? mm(after[index]!) : 'Unavailable'}
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {preview.sides.some(({ role }) => role === 'sewing-boundary') && (
            <p>Check the adjacent seam allowance.</p>
          )}
        </div>
      )}
      {draft.applied ? (
        <p role='status' className='font-semibold tabular-nums'>
          Applied · {degrees(draft.applied.before)} →{' '}
          {degrees(preview?.afterDegrees ?? draft.applied.after)}
        </p>
      ) : error ? (
        <p role='alert'>{error}</p>
      ) : smooth ? (
        <p role='status'>The curves already share a tangent.</p>
      ) : null}
      <div className='sticky bottom-0 flex justify-end gap-2 border-t border-hairline bg-bgColor pt-1.5'>
        <Button
          type='button'
          size='xs'
          variant='secondary'
          className='min-h-8 normal-case!'
          onClick={onCancel}
        >
          {draft.applied ? 'Done' : 'Cancel'}
        </Button>
        {!draft.applied && (
          <Button
            type='submit'
            size='xs'
            variant='main'
            className='min-h-8 normal-case!'
            disabled={!preview || Boolean(smooth)}
          >
            Apply blend
          </Button>
        )}
      </div>
    </form>
  );
}

export function TrueCurveOverlay({ side, unit }: { side: TrueCurveSide; unit: number }) {
  const { anchor, tangent, before, after } = side;
  return (
    <g pointerEvents='none' aria-hidden fill='none' data-true-curve={side.pieceId}>
      <polyline
        data-true-original=''
        points={line(before)}
        stroke='var(--color-textColor)'
        strokeDasharray='4 3'
        strokeWidth={1.6}
        vectorEffect='non-scaling-stroke'
      />
      <polyline
        data-true-preview=''
        points={line(after)}
        stroke='#185596'
        strokeWidth={2.2}
        vectorEffect='non-scaling-stroke'
      />
      <line
        stroke='#185596'
        strokeDasharray='2 3'
        vectorEffect='non-scaling-stroke'
        x1={anchor.x - tangent.x * 12 * unit}
        y1={-anchor.y + tangent.y * 12 * unit}
        x2={anchor.x + tangent.x * 12 * unit}
        y2={-anchor.y - tangent.y * 12 * unit}
      />
      <circle
        cx={anchor.x}
        cy={-anchor.y}
        r={3 * unit}
        fill='var(--color-bgColor)'
        stroke='#185596'
        vectorEffect='non-scaling-stroke'
      />
    </g>
  );
}

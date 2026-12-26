import { useEffect, useMemo, useRef, useState } from 'react';
import { Select, Button, Close, EmptyCell } from 'ui';
import type { ShirtPoint } from './fixture';
import {
  cornerFoldToleranceMm as thresholdMm,
  inspectCornerFold,
  type CornerFoldFirst,
} from './corner-fold-check';
import type { allowanceLayout, AllowanceProfile } from './seam-allowance';
import {
  CanvasBottomPanel,
  canvasPanelBodyClass,
  canvasPanelHeaderClass,
} from './canvas-bottom-panel';

type Layout = ReturnType<typeof allowanceLayout>;
type Fold = ReturnType<typeof inspectCornerFold>;
const steps = ['Flat', 'First fold', 'Both folds'] as const;
const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const mm = (value: number) => decimal.format(value) + ' mm';
const points = (line: readonly ShirtPoint[]) => line.map(({ x, y }) => x + ',' + -y).join(' ');
const small = 'min-h-8 normal-case!';

export function CornerFoldReview({
  layout,
  corner,
  index,
  profile,
  cut,
  error,
  dirty,
  rebuildingImportedCut,
  canApply,
  evaluateMatch,
  onMatch,
  onApply,
  onBack,
  onClose,
}: {
  layout: Layout;
  corner: Layout['corners'][number];
  index: number;
  profile: AllowanceProfile;
  cut?: readonly ShirtPoint[];
  error?: string;
  dirty?: boolean;
  rebuildingImportedCut: boolean;
  canApply: boolean;
  evaluateMatch?: (
    first: CornerFoldFirst,
  ) => { profile: AllowanceProfile; cut: readonly ShirtPoint[] } | undefined;
  onMatch: (profile: AllowanceProfile) => void;
  onApply: () => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const [first, setFirst] = useState<CornerFoldFirst>('before');
  const [stage, setStage] = useState<0 | 1 | 2>(1);
  const [height, setHeight] = useState(() => (matchMedia('(max-width: 420px)').matches ? 70 : 62));
  const firstBack = useRef<HTMLButtonElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => firstBack.current?.focus({ preventScroll: true }), []);
  const observed = useMemo(() => {
    if (!cut) return;
    try {
      return { result: inspectCornerFold(layout, corner, profile, cut, first) };
    } catch (reason) {
      return { warning: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [layout, corner, profile, cut, first]);
  const result = observed?.result;
  const warning = error || observed?.warning;
  const gap = result?.gap?.mm ?? 0;
  const overhang = result?.overhang?.mm ?? 0;
  const secondOverhang = result?.secondOverhang?.mm ?? 0;
  const fits = Boolean(result && !result.limited && Math.max(gap, overhang) <= thresholdMm);
  const match = useMemo(() => {
    if (!result || fits || !evaluateMatch) return;
    try {
      const proposed = evaluateMatch(first);
      if (!proposed) return;
      const next = inspectCornerFold(layout, corner, proposed.profile, proposed.cut, first);
      if (next.limited) return;
      const maximum = Math.max(next.gap?.mm ?? 0, next.overhang?.mm ?? 0);
      if (
        maximum < Math.max(gap, overhang) - thresholdMm ||
        (result.limited && maximum <= thresholdMm)
      )
        return { profile: proposed.profile, fits: maximum <= thresholdMm };
    } catch {
      return;
    }
  }, [result, fits, evaluateMatch, first, layout, corner, gap, overhang]);
  const nextEdge = first === 'before' ? corner.after.index + 1 : corner.before.index + 1;

  return (
    <CanvasBottomPanel
      id='lekalo-seam-allowance'
      label='Corner fold check'
      resizeLabel='Fold check panel height'
      className='@container/foldcheck'
      height={height}
      onHeight={setHeight}
      onClose={onBack}
    >
      <header className={canvasPanelHeaderClass}>
        <div className='flex items-center gap-2'>
          <Button
            ref={firstBack}
            type='button'
            size='xs'
            variant='underline'
            className={small + ' px-0!'}
            aria-label='Back to corner shape'
            onClick={onBack}
          >
            <span aria-hidden>{'\u2190'}</span> Back
          </Button>
          <h2 tabIndex={-1} data-corner-fold-heading='' className='text-small font-semibold'>
            Corner {index} fold check
          </h2>
        </div>
        <Close type='button' aria-label='Close seam allowance' onClick={onClose} />
      </header>
      <div
        className={
          canvasPanelBodyClass +
          ' grid content-start gap-2 px-2 py-1.5 text-micro @min-[18rem]/foldcheck:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]'
        }
      >
        <div className='grid min-w-0 content-start gap-1.5'>
          <div role='group' aria-label='Fold stage' className='grid grid-cols-3 gap-1'>
            {steps.map((label, i) => (
              <Button
                key={label}
                type='button'
                size='xs'
                className={small + ' px-1!'}
                aria-pressed={i === stage}
                variant={i === stage ? 'main' : 'secondary'}
                onClick={() => setStage(i as 0 | 1 | 2)}
              >
                {label}
              </Button>
            ))}
          </div>
          {result && (
            <>
              <FoldDiagram result={result} stage={stage} />
              <div
                className='flex flex-wrap gap-x-2 gap-y-1 text-labelColor'
                aria-label='Fold diagram legend'
              >
                <span className='inline-flex items-center gap-1'>
                  <i aria-hidden className='w-3 border-t border-textColor' />
                  Cut
                </span>
                <span className='inline-flex items-center gap-1'>
                  <i aria-hidden className='w-3 border-t border-dashed border-current' />
                  Fold
                </span>
                {stage > 0 && (
                  <span className='inline-flex items-center gap-1'>
                    <i aria-hidden className='w-3 border-t border-highlightColor' />
                    Folded cut
                  </span>
                )}
              </div>
            </>
          )}
        </div>
        <section
          aria-label='Stitch and cut comparison'
          className='grid min-w-0 content-start gap-1.5'
        >
          <div className='flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5'>
            <label className='flex min-h-8 items-center gap-1'>
              <span className='whitespace-nowrap'>
                First<span className='hidden @min-[23rem]/foldcheck:inline'> edge</span>
              </span>
              <Select
                native
                aria-label='First edge'
                value={first}
                onChange={(event) => setFirst(event.currentTarget.value as CornerFoldFirst)}
              >
                <option value='before'>Edge {corner.before.index + 1}</option>
                <option value='after'>Edge {corner.after.index + 1}</option>
              </Select>
            </label>
            <span className='text-labelColor'>Then edge {nextEdge}</span>
          </div>
          {warning && (
            <p role='alert' className='text-error'>
              {warning}
            </p>
          )}
          {result && (
            <>
              <dl
                aria-label='After the first fold'
                className='grid grid-cols-2 gap-1.5 border-y border-hairline py-1.5 tabular-nums'
              >
                <div>
                  <dt className='text-labelColor'>Overhang</dt>
                  <dd data-fold-overhang={overhang} className='font-semibold'>
                    {result.checkedDepth > 0 ? mm(overhang) : <EmptyCell />}
                  </dd>
                </div>
                <div>
                  <dt className='text-labelColor'>Gap</dt>
                  <dd data-fold-gap={gap} className='font-semibold'>
                    {result.checkedDepth > 0 ? mm(gap) : <EmptyCell />}
                  </dd>
                </div>
              </dl>
              <p
                role='status'
                data-corner-fit={result.limited ? 'limited' : fits ? 'matches' : 'review'}
              >
                {result.limited ? (
                  result.checkedDepth > 0 ? (
                    'Checked ' + mm(result.checkedDepth) + ' of the ' + mm(result.width) + ' fold.'
                  ) : (
                    'No comparable cut at the first fold.'
                  )
                ) : fits ? (
                  <span title={'Within ' + mm(thresholdMm)}>First cuts match.</span>
                ) : (
                  'First cuts differ.'
                )}
              </p>
              {result.tangentApproximation && (
                <p
                  className='text-labelColor'
                  title='Straight fold along the tangent of a curved stitch line'
                >
                  Tangent fold preview
                </p>
              )}
              {stage === 2 && (
                <p
                  role='status'
                  data-second-fold-overhang={secondOverhang}
                  className='border-l-2 border-borderColor pl-1.5'
                >
                  {secondOverhang > thresholdMm
                    ? 'Both folds: ' + mm(secondOverhang) + ' past first crease.'
                    : 'Both folds: no material past first crease.'}
                </p>
              )}
            </>
          )}
        </section>
      </div>
      {(match || dirty) && (
        <footer className='flex shrink-0 flex-wrap items-center justify-end gap-1 border-t border-hairline px-2 py-1.5'>
          {dirty && rebuildingImportedCut && (
            <p className='mr-auto text-micro text-labelColor'>
              Preview rebuilds the full cut from the measured widths.
            </p>
          )}
          {match && (
            <Button
              type='button'
              size='xs'
              variant='secondary'
              className={small}
              onClick={() => {
                onMatch(match.profile);
                requestAnimationFrame(() => applyButton.current?.focus({ preventScroll: true }));
              }}
            >
              {match.fits ? 'Preview first-fold match' : 'Preview foldback'}
            </Button>
          )}
          {dirty && (
            <>
              <Button
                type='button'
                size='xs'
                variant='secondary'
                className={small}
                onClick={onClose}
              >
                Cancel changes
              </Button>
              <Button
                ref={applyButton}
                type='button'
                size='xs'
                variant='main'
                disabled={!canApply}
                className={small}
                onClick={() => {
                  onApply();
                  requestAnimationFrame(() => firstBack.current?.focus({ preventScroll: true }));
                }}
              >
                Apply allowance
              </Button>
            </>
          )}
        </footer>
      )}
    </CanvasBottomPanel>
  );
}

function FoldDiagram({ result, stage }: { result: Fold; stage: 0 | 1 | 2 }) {
  const { body, firstCrease, nextCrease, layers, gap, overhang, secondOverhang, reach } = result;
  const differences = stage === 1 ? [gap, overhang] : stage === 2 ? [secondOverhang] : [];
  const marker = differences.filter((value) => value && value.mm > thresholdMm);
  const visible = layers[stage];
  const envelope = [...layers[0], ...layers[1], ...layers[2]].flatMap(({ polygon }) => polygon);
  const markerPoints = [gap, overhang, secondOverhang].flatMap((difference) =>
    difference ? [difference.moving, difference.reference] : [],
  );
  envelope.push(...markerPoints);
  const xs = envelope.map(({ x }) => x);
  const ys = envelope.map(({ y }) => -y);
  const padding = reach * 0.1;
  const box = [
    Math.min(...xs) - padding,
    Math.min(...ys) - padding,
    Math.max(...xs) - Math.min(...xs) + 2 * padding,
    Math.max(...ys) - Math.min(...ys) + 2 * padding,
  ];
  return (
    <svg
      viewBox={box.join(' ')}
      className='h-28 w-full bg-pageBg @min-[24rem]/foldcheck:h-35 @min-[37rem]/foldcheck:h-40'
      role='img'
      aria-label={steps[stage] + ' on the selected seam allowance corner'}
      data-corner-fold-stage={stage}
    >
      <polygon points={points(body)} fill='var(--color-bgColor)' />
      {visible.map(({ kind, polygon }, i) => (
        <polygon
          key={kind + ':' + i}
          points={points(polygon)}
          fill={kind === 'body' ? 'var(--color-bgColor)' : 'var(--color-highlightColor)'}
          fillOpacity={kind === 'body' ? 0.55 : kind === 'both' ? 0.22 : 0.13}
          stroke={kind === 'body' ? 'var(--color-textColor)' : 'var(--color-highlightColor)'}
          strokeWidth={kind === 'body' ? 1 : 1.5}
          strokeDasharray={kind === 'second' ? '4 2' : undefined}
          vectorEffect='non-scaling-stroke'
          data-fold-layer={kind}
        />
      ))}
      {[firstCrease, nextCrease].map((line, i) => (
        <polyline
          key={i}
          points={points(line)}
          fill='none'
          stroke='var(--color-labelColor)'
          strokeDasharray='3 3'
          strokeWidth={1.2}
          vectorEffect='non-scaling-stroke'
        />
      ))}
      {marker.map(
        (difference, i) =>
          difference && (
            <g key={i} stroke='var(--color-error)' fill='var(--color-bgColor)'>
              <polyline
                points={points([difference.moving, difference.reference])}
                fill='none'
                strokeWidth={2}
                vectorEffect='non-scaling-stroke'
                data-fold-difference=''
              />
              {[difference.moving, difference.reference].map(({ x, y }, j) => (
                <circle
                  key={j}
                  cx={x}
                  cy={-y}
                  r={reach / 42}
                  strokeWidth={1}
                  vectorEffect='non-scaling-stroke'
                />
              ))}
            </g>
          ),
      )}
    </svg>
  );
}

import { useEffect, useRef, type FocusEvent, type PointerEvent } from 'react';
import { Button, Close, Input } from 'ui';
import {
  cadTablePieceRigidTransformV1,
  type PatternImportDxfPhaseECadTablePieceLayoutV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtSeam } from './fixture';
import { seamChains } from './seam-chain';
import {
  seamWalkContact,
  seamWalkPosition,
  seamWalkSliderPosition,
  type SeamWalkPlan,
  type planSeamWalk,
} from './seam-walk';
import { walkAlignment } from './walk-pattern-geometry';

const length = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const delta = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const mm = (value: number) => length.format(value) + ' mm';
const signedMm = (value: number) => delta.format(Math.abs(value) < 0.005 ? 0 : value) + ' mm';
const stopName = (index: number, last: number) => index === 0 ? 'Start' : index === last ? 'End' : 'Notch ' + index;
const notchJumpLabel = (index: number, last: number) =>
  'Jump to ' + (index === 0 || index === last ? stopName(index, last).toLowerCase() + ' notch' : stopName(index, last));

const notchNumber = (stop: number, last: number) => stop === 0 ? 'S' : stop === last ? 'E' : stop;

export type SeamWalkHighlightSource = 'hoveredStop' | 'focusedStop';

type SeamWalkMarkerHighlight = {
  highlightedStop?: number;
  onHighlight: (source: SeamWalkHighlightSource, stop?: number) => void;
};

function markHighlightEvents(stop: number, onHighlight: SeamWalkMarkerHighlight['onHighlight']) {
  return {
    onPointerEnter(event: PointerEvent) {
      if (event.pointerType !== 'touch') onHighlight('hoveredStop', stop);
    },
    onPointerLeave(event: PointerEvent) {
      if (event.pointerType !== 'touch') onHighlight('hoveredStop');
    },
    onFocus(event: FocusEvent) {
      if (event.currentTarget.matches(':focus-visible')) onHighlight('focusedStop', stop);
    },
    onBlur: () => onHighlight('focusedStop'),
  };
}

function SeamWalkSlider({ plan, position, onStep, highlightedStop, onHighlight }: {
  plan: SeamWalkPlan;
  position: number;
  onStep: (position: number) => void;
} & SeamWalkMarkerHighlight) {
  const count = plan.sections.length;
  const { index, fraction } = seamWalkPosition(plan, position);
  const from = plan.stops[index]!.progress;
  const to = plan.stops[index + 1]!.progress;
  const progress = from + (to - from) * fraction;
  const marked = plan.stops.some(({ notch }) => notch);
  return (
    <div className='seam-walk-slider' data-has-notches={marked || undefined}>
      <Input type='range' min={0} max={1} step='any' value={progress} aria-label='Walk position'
        aria-valuetext={Number.isInteger(position) ? stopName(position, count) : 'Between ' + stopName(index, count) + ' and ' + stopName(index + 1, count)}
        onChange={(event) => onStep(seamWalkSliderPosition(plan, event.currentTarget.valueAsNumber))} />
      {marked && <div className='seam-walk-ticks'>
        {plan.stops.map(({ progress, notch }, stop) => {
          if (!notch) return null;
          const name = notchJumpLabel(stop, count);
          return (
            <Button variant='surface' fixedGeometry key={stop} type='button' className='seam-walk-mark seam-walk-tick'
              style={{ left: (progress * 100) + '%' }} data-seam-walk-tick={stop}
              aria-label={name} title={name} aria-current={position === stop || undefined}
              data-walk-highlighted={highlightedStop === stop || undefined}
              {...markHighlightEvents(stop, onHighlight)} onClick={() => onStep(stop)}>
              <span aria-hidden='true'>{notchNumber(stop, count)}</span>
            </Button>
          );
        })}
      </div>}
    </div>
  );
}

export function SeamWalkPanel({
  plan, seam, position, labels, onStep, onClose, highlightedStop, onHighlight, onEase, onClearStaleEase,
}: {
  plan: ReturnType<typeof planSeamWalk>;
  seam: ShirtSeam;
  position: number;
  labels: ReadonlyMap<string, string>;
  onStep: (position: number) => void;
  onClose: () => void;
  onEase?: (key: string, value: number | undefined) => void;
  onClearStaleEase?: () => void;
} & SeamWalkMarkerHighlight) {
  const heading = useRef<HTMLHeadingElement>(null);
  const easeInput = useRef<HTMLInputElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const stations = plan.status === 'ready' ? plan.sections.length : 0;
  const sample = plan.status === 'ready' ? seamWalkPosition(plan, position) : undefined;
  const savedEase = sample?.section.easeMm;
  const sectionKey = sample?.section.key;
  useEffect(() => {
    if (easeInput.current) easeInput.current.value = savedEase === undefined ? '' : String(savedEase);
  }, [savedEase, sectionKey]);
  const staleEase = plan.status === 'ready' ? plan.staleEase : Boolean(seam.sectionEase?.length);
  const reviewEase = staleEase && (
    <div className='mt-1 flex flex-wrap items-center gap-x-2 gap-y-1'>
      <p role='alert'>Review targets with changed notch pairs or invalid lengths.</p>
      {onClearStaleEase && <Button type='button' size='xs' variant='underline' className='min-h-7 normal-case!'
        onClick={onClearStaleEase}>Clear invalid targets</Button>}
    </div>
  );
  const label = (side: number) => [...new Set(seamChains(seam)[side]!.map(({ pieceId }) => labels.get(pieceId) ?? pieceId))].join(' + ');
  return (
    <div role='region' aria-label='Walk seam' data-canvas-seam-actions='' data-seam-walk-panel=''
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className='mx-auto w-[min(calc(100%-1rem),38rem)] border border-borderColor bg-bgColor text-micro'>
      <header className='flex min-h-9 items-center justify-between gap-2 px-3 py-1.5'>
        <h3 ref={heading} tabIndex={-1} className='min-w-0 break-words font-semibold focus:outline-none'>
          Walk seam <span className='font-normal text-labelColor'>· {seam.name}</span>
        </h3>
        <Close type='button' size='sm' title='Back to selected seam' aria-label='Close Walk seam' onClick={onClose} />
      </header>
      {plan.status === 'ready' && sample ? (
        <>
          <div className='border-t border-hairline bg-pageBg px-3 py-2'>
            <p className='mb-1.5 font-semibold' role='status'>
              {stopName(sample.index, stations)} → {stopName(sample.index + 1, stations)}
              <span className='sr-only'>, difference {signedMm(sample.section.deltaMm)}</span>
            </p>
            <dl className='grid grid-cols-3 gap-x-2 tabular-nums'>
              <div className='min-w-0'>
                <dt className='break-words text-labelColor'>A · {label(0)}</dt>
                <dd className='m-0'>{mm(sample.section.aMm)}</dd>
              </div>
              <div className='min-w-0'>
                <dt className='break-words text-labelColor'>B · {label(1)}</dt>
                <dd className='m-0'>{mm(sample.section.bMm)}</dd>
              </div>
              <div>
                <dt className='text-labelColor'>Difference (B − A)</dt>
                <dd className='m-0 font-semibold'>{signedMm(sample.section.deltaMm)}</dd>
              </div>
            </dl>
            {reviewEase}
            {onEase && stations > 1 && !seam.zipper && (
              <form key={sample.section.key} aria-label='Section ease'
                className='mt-2 flex flex-wrap items-end gap-1.5'
                onSubmit={(event) => {
                  event.preventDefault();
                  const raw = String(new FormData(event.currentTarget).get('sectionEase') ?? '').trim();
                  if (raw) onEase(sample.section.key, Number(raw));
                }}>
                <label className='grid gap-1'>Planned ease B − A (mm)
                  <Input ref={easeInput} type='number' name='sectionEase' className='w-24' step='any'
                    min={Math.max(-500, 0.01 - sample.section.aMm)} max='500'
                    defaultValue={sample.section.easeMm ?? ''} required />
                </label>
                <Button type='submit' size='xs' variant='secondary' className='min-h-7 normal-case!'>Set ease</Button>
                {sample.section.easeMm === undefined && (
                  <Button type='button' size='xs' variant='underline' className='min-h-7 normal-case!'
                    disabled={Math.abs(sample.section.deltaMm) > 500}
                    onClick={() => {
                      onEase(sample.section.key, Number(sample.section.deltaMm.toFixed(2)));
                      easeInput.current?.focus({ preventScroll: true });
                    }}>Use measured</Button>
                )}
                {sample.section.easeMm !== undefined && (
                  <Button type='button' size='xs' variant='underline' className='min-h-7 normal-case!'
                    onClick={() => {
                      onEase(sample.section.key, undefined);
                      easeInput.current?.focus({ preventScroll: true });
                    }}>Clear</Button>
                )}
              </form>
            )}
            {onEase && stations > 1 && !seam.zipper && (
              <p className='mt-1 text-labelColor'>Positive plans extra length on B. Negative plans it on A.</p>
            )}
            {(sample.section.easeMm !== undefined || plan.ratio !== 1) &&
              <p className='mt-1 text-labelColor'>Difference from planned ease {signedMm(sample.section.residualMm)}</p>}
          </div>
          <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-hairline px-3 py-2'>
            <Button type='button' size='xs' variant='secondary' className='min-h-7 normal-case!'
              disabled={position <= 0} onClick={() => onStep(Math.ceil(position) - 1)}>Previous stop</Button>
            <SeamWalkSlider plan={plan} position={position} onStep={onStep}
              highlightedStop={highlightedStop} onHighlight={onHighlight} />
            <Button type='button' size='xs' variant='secondary' className='min-h-7 normal-case!'
              disabled={position >= stations} onClick={() => onStep(Math.floor(position) + 1)}>Next stop</Button>
          </div>
        </>
      ) : plan.status === 'blocked' && (
        <div className='border-t border-hairline px-3 py-2'>
          <p role='alert'>{plan.message}</p>
          {reviewEase}
        </div>
      )}
    </div>
  );
}

export function SeamWalkOverlay({
  plan, position, layout, labels, unit, onStep, highlightedStop, onHighlight,
}: {
  plan: SeamWalkPlan;
  position: number;
  layout: readonly PatternImportDxfPhaseECadTablePieceLayoutV1[];
  labels: ReadonlyMap<string, string>;
  unit: number;
  onStep: (position: number) => void;
} & SeamWalkMarkerHighlight) {
  const { section, fraction } = seamWalkPosition(plan, position);
  const a = seamWalkContact(section.a, fraction);
  const b = seamWalkContact(section.b, fraction);
  const pieces = new Map(layout.map((piece) => [
    piece.identity.pieceId, { ...cadTablePieceRigidTransformV1(piece), bounds: piece.sourceBounds },
  ]));
  const aTransform = a && pieces.get(a.run.pieceId);
  const bTransform = b && pieces.get(b.run.pieceId);
  if (!a || !b || !aTransform || !bTransform) return null;
  const aPoint = aTransform.toDisplay(a.at);
  const bPoint = bTransform.toDisplay(b.at);
  const forward = aTransform.toDisplay({ x: a.at.x + a.tangent.x, y: a.at.y + a.tangent.y });
  const ghost = walkAlignment(b.at, b.tangent, aPoint, { x: forward.x - aPoint.x, y: forward.y - aPoint.y }, false);
  const colors = { a: 'var(--color-highlightColor)', b: 'var(--color-textColor)' };
  return (
    <>
      <g pointerEvents='none' fill='none' aria-hidden data-seam-walk-preview=''>
        {(['a', 'b'] as const).flatMap((side) => section[side].map(({ pieceId, stations }, index) => {
          const transform = pieces.get(pieceId);
          return transform && <polyline key={side + index} data-seam-walk-side={side}
            points={ptsAttr(stations.map(({ pointMm }) => transform.toDisplay(pointMm)))}
            stroke={colors[side]} strokeWidth={3} strokeLinecap='round' strokeLinejoin='round'
            vectorEffect='non-scaling-stroke' />;
        }))}
        <polyline data-seam-walk-ghost='' points={ptsAttr(b.run.stations.map(({ pointMm }) => ghost.movePoint(pointMm)))}
          stroke={colors.b} strokeWidth={1.6} strokeDasharray='5 4' vectorEffect='non-scaling-stroke' />
        {([aPoint, bPoint] as const).map(({ x, y }, i) => (
          <circle key={i} data-seam-walk-contact={i === 0 ? 'a' : 'b'} cx={x} cy={-y} r={4.5 * unit}
            fill='var(--color-bgColor)' stroke={i === 0 ? colors.a : colors.b}
            strokeWidth={2} vectorEffect='non-scaling-stroke' />
        ))}
      </g>
      <g fill='none' role='group' aria-label='Paired notches on the pattern'>
        {plan.stops.flatMap(({ notch }, stop) => notch ? (['a', 'b'] as const).map((side) => {
          const { pieceId, point } = notch[side];
          const piece = pieces.get(pieceId);
          if (!piece) return null;
          const at = piece.toDisplay(point);
          const { minX, maxX, minY, maxY } = piece.bounds;
          const center = piece.toDisplay({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
          const dx = at.x - center.x, dy = center.y - at.y;
          const magnitude = Math.hypot(dx, dy);
          // Keep the number just outside the seam so the actual notch and stitch line stay visible.
          const labelX = magnitude ? (dx / magnitude) * 17 * unit : 0;
          const labelY = magnitude ? (dy / magnitude) * 17 * unit : -17 * unit;
          const name = notchJumpLabel(stop, plan.sections.length) + ' on ' + (labels.get(pieceId) ?? pieceId);
          return (
            <g key={stop + side} role='button' tabIndex={0} aria-label={name}
              aria-current={position === stop || undefined}
              data-seam-walk-notch={stop} data-side={side}
              className='seam-walk-mark seam-walk-notch'
              data-walk-highlighted={highlightedStop === stop || undefined}
              transform={'translate(' + at.x + ' ' + -at.y + ')'}
              {...markHighlightEvents(stop, onHighlight)}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onStep(stop);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                event.stopPropagation();
                onStep(stop);
              }}>
              <title>{name}</title>
              <line x2={labelX} y2={labelY} stroke='transparent' strokeWidth={11}
                strokeLinecap='round' vectorEffect='non-scaling-stroke' />
              <line x2={labelX} y2={labelY} className='seam-walk-notch-leader'
                pointerEvents='none' vectorEffect='non-scaling-stroke' />
              <circle r={3 * unit} className='seam-walk-notch-anchor' vectorEffect='non-scaling-stroke' />
              <circle cx={labelX} cy={labelY} r={9 * unit} className='seam-walk-notch-number'
                vectorEffect='non-scaling-stroke' />
              <text x={labelX} y={labelY} textAnchor='middle' dominantBaseline='central'
                fontSize={10 * unit} className='seam-walk-notch-label' pointerEvents='none' aria-hidden='true'>
                {notchNumber(stop, plan.sections.length)}
              </text>
            </g>
          );
        }) : [])}
      </g>
    </>
  );
}

import { useEffect, useMemo, useState, type PointerEvent, type ReactNode } from 'react';
import { Button, Close, DotsHorizontalIcon, Select } from 'ui';
import GenericPopover from 'components/managers/lekalo/vendor/ui/components/popover';
import {
  cadTablePieceRigidTransformV1,
  type PatternImportDxfPhaseECadTablePieceLayoutV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { canvasLength, type CanvasUnits } from './canvas-display';
import { operationColor } from './finishing-review';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { shirtSeamDisplaySides } from './sewing';
import { allowancePressSchema, type AllowancePress } from './seam-pressing';
import { planSeamWalk } from './seam-walk';
import { foldedStitchEdges } from './sheet-fold-plies';

type SeamSides = ReturnType<typeof shirtSeamDisplaySides>;

function seamReview(fixture: ShirtFixture, seam: ShirtSeam, sides: SeamSides, skipped: boolean) {
  const lengths = sides.map((parts) => parts.reduce((sum, part) => sum + part.lengthMm, 0));
  const [a = 0, b = 0] = lengths;
  const targetRatio = seam.plannedRatio ?? 1;
  const sectionPlan = seam.sectionEase?.length ? planSeamWalk(fixture, seam) : undefined;
  const readyPlan = sectionPlan?.status === 'ready' ? sectionPlan : undefined;
  return {
    seam,
    sides,
    skipped,
    lengths,
    ease: b - a,
    planned: readyPlan
      ? readyPlan.sections.reduce((sum, section) => sum + section.deltaMm - section.residualMm, 0)
      : a * (targetRatio - 1),
    matches: sectionPlan
      ? Boolean(
          readyPlan &&
            !readyPlan.staleEase &&
            readyPlan.sections.every(({ residualMm }) => Math.abs(residualMm) < 1),
        )
      : Math.abs(b - a * targetRatio) < 1,
  };
}

type SeamReview = ReturnType<typeof seamReview>;
export type CanvasSeamHit = { id: string; pieceId: string; x: number; y: number };
type CanvasSeamSpan = {
  seam: ShirtSeam;
  part: ShirtSide;
  side: 'A' | 'B';
  showNumber: boolean;
  skipped: boolean;
};

const hitRadiusPx = 7;
const overlapTolerancePx = 2;

export const finishingSeamDetailZoom = 1.65;

function seamNumber(seam: ShirtSeam) {
  return String(seam.operationNumber);
}
type SeamPointer = Pick<
  PointerEvent<HTMLDivElement>,
  'target' | 'currentTarget' | 'clientX' | 'clientY'
>;

export function useCanvasSeamReview(
  fixture: ShirtFixture,
  enabled: boolean,
  selected: ShirtSeam | undefined,
  checkedSides?: ReadonlyMap<string, SeamSides>,
  skippedSeams?: ReadonlySet<string>,
  checkedFit?: Pick<ShirtFixture, 'seams'>,
) {
  const [hover, setHover] = useState<CanvasSeamHit>();
  const [choice, setChoice] = useState<readonly CanvasSeamHit[]>();
  useEffect(() => {
    setChoice(undefined);
    setHover(undefined);
  }, [enabled, fixture, checkedSides]);
  const entries = useMemo(() => {
    const byId = new Map<string, SeamReview>();
    const byPiece = new Map<string, CanvasSeamSpan[]>();
    const folded = checkedSides && checkedFit && foldedStitchEdges(checkedFit);
    for (const seam of fixture.seams) {
      if (seam.id.startsWith('layer:')) continue;
      const sides = checkedSides ? checkedSides.get(seam.id) : shirtSeamDisplaySides(fixture, seam);
      if (!sides) continue;
      const skipped = skippedSeams?.has(seam.id) ?? false;
      const review = seamReview(fixture, seam, sides, skipped);
      byId.set(seam.id, review);
      review.sides.forEach((sideParts, index) => {
        const labelSpan = sideParts.reduce<ShirtSide | undefined>(
          (best, part) => (!best || part.lengthMm > best.lengthMm ? part : best),
          undefined,
        );
        for (const part of sideParts) {
          const parts = byPiece.get(part.pieceId) ?? [];
          parts.push({
            seam,
            part,
            side: index === 0 ? 'A' : 'B',
            showNumber: part === labelSpan,
            skipped,
          });
          byPiece.set(part.pieceId, parts);
        }
      });
      const edge = folded?.get(seam.id);
      if (edge && !skipped) {
        const { part, side } = edge;
        byPiece.get(part.pieceId)?.push({ seam, part, side, showNumber: false, skipped });
      }
    }
    return { byId, byPiece };
  }, [fixture, checkedSides, skippedSeams, checkedFit]);

  function locateAll(event: SeamPointer, throughInternalLine = false): CanvasSeamHit[] {
    if (
      !enabled ||
      !(event.target instanceof Element) ||
      !event.target.closest('svg[data-sheet-viewport]')
    )
      return [];
    if (
      !throughInternalLine &&
      event.target.closest(
        '[data-shirt-internal-line-editor],[data-cad-pattern-mark],[data-contour-point]',
      )
    )
      return [];
    const radius = throughInternalLine ? 2.5 : hitRadiusPx;
    const frame = event.currentTarget.getBoundingClientRect();
    const bySeam = new Map<string, { hit: CanvasSeamHit; gap: number }>();
    for (const group of Array.from(
      event.currentTarget.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]'),
    )) {
      const pieceId = group.dataset.cadZeroConnectPiece ?? '';
      const spans = entries.byPiece.get(pieceId);
      if (!spans) continue;
      const rect = group.getBoundingClientRect();
      if (
        event.clientX < rect.left - radius ||
        event.clientX > rect.right + radius ||
        event.clientY < rect.top - radius ||
        event.clientY > rect.bottom + radius
      )
        continue;
      const matrix = group.getScreenCTM();
      if (!matrix) continue;
      for (const { seam, part } of spans) {
        let gap = bySeam.get(seam.id)?.gap ?? radius;
        const initialGap = gap;
        let previous: DOMPoint | undefined;
        for (const { x, y } of part.samples) {
          const b = new DOMPoint(x, -y).matrixTransform(matrix);
          const a = previous;
          previous = b;
          if (!a) continue;
          const dx = b.x - a.x,
            dy = b.y - a.y;
          const squared = dx * dx + dy * dy;
          if (!squared) continue;
          const t = Math.max(
            0,
            Math.min(1, ((event.clientX - a.x) * dx + (event.clientY - a.y) * dy) / squared),
          );
          gap = Math.min(
            gap,
            Math.hypot(event.clientX - a.x - t * dx, event.clientY - a.y - t * dy),
          );
        }
        if (gap < initialGap) {
          bySeam.set(seam.id, {
            gap,
            hit: {
              id: seam.id,
              pieceId,
              x: event.clientX - frame.left,
              y: event.clientY - frame.top,
            },
          });
        }
      }
    }
    const ranked = [...bySeam.values()].sort((a, b) => a.gap - b.gap);
    const nearest = ranked[0];
    return nearest
      ? ranked
          .filter(
            ({ hit, gap }) =>
              hit.pieceId === nearest.hit.pieceId && gap <= nearest.gap + overlapTolerancePx,
          )
          .map(({ hit }) => hit)
      : [];
  }

  const choices = enabled
    ? choice?.flatMap((hit) => {
        const review = entries.byId.get(hit.id);
        return review ? [{ hit, seam: review.seam }] : [];
      })
    : undefined;
  return {
    locateAll,
    spans: entries.byPiece,
    choices,
    offerChoices(hits: readonly CanvasSeamHit[]) {
      setHover(undefined);
      setChoice(hits);
    },
    dismissChoices: () => setChoice(undefined),
    move(event: PointerEvent<HTMLDivElement>) {
      // Internal marks can cover the sewing curve at fit zoom with their wider hit areas.
      const overLine =
        event.target instanceof Element &&
        Boolean(
          event.target.closest(
            '[data-shirt-internal-line-editor],[data-cad-pattern-mark]:not([data-cad-pattern-notch])',
          ),
        );
      const next = event.buttons || choice ? undefined : locateAll(event, overLine)[0];
      setHover((prior) =>
        prior?.id === next?.id && prior?.pieceId === next?.pieceId ? prior : next,
      );
    },
    clear: () => setHover(undefined),
    hovered: enabled && hover ? entries.byId.get(hover.id) : undefined,
    anchor: hover,
    selected: enabled && selected ? entries.byId.get(selected.id) : undefined,
  };
}

export function CanvasSeamPicker({
  choices,
  pick,
  dismiss,
}: {
  choices: readonly { hit: CanvasSeamHit; seam: ShirtSeam }[];
  pick: (hit: CanvasSeamHit) => void;
  dismiss: () => void;
}) {
  const anchor = choices[0]?.hit;
  if (!anchor) return null;
  return (
    <GenericPopover
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
      openElement={
        <span className='pointer-events-none absolute' style={{ left: anchor.x, top: anchor.y }} />
      }
      triggerProps={{ asChild: true, tabIndex: -1, 'aria-hidden': true }}
      contentProps={{ 'aria-label': 'Choose seam' }}
      title='Choose seam'
      noTail
    >
      <div className='grid gap-1'>
        {[...choices]
          .sort((a, b) => a.seam.operationNumber - b.seam.operationNumber)
          .map(({ hit, seam }) => (
            <Button
              key={hit.id}
              type='button'
              size='xs'
              variant='secondary'
              className='w-full justify-start text-left'
              onClick={() => pick(hit)}
            >
              <span
                className='w-4 shrink-0 border-t-2'
                style={{ borderColor: operationColor(seam.operationNumber) }}
              />
              {seamNumber(seam)} {seam.name}
            </Button>
          ))}
      </div>
    </GenericPopover>
  );
}

function seamMidpoint(points: readonly ShirtPoint[]) {
  const lengths = points.slice(1).map((b, i) => Math.hypot(b.x - points[i]!.x, b.y - points[i]!.y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (length > 0 && remaining <= length) {
      const a = points[i]!,
        b = points[i + 1]!;
      const t = remaining / length;
      return {
        at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        tangent: { x: (b.x - a.x) / length, y: (b.y - a.y) / length },
      };
    }
    remaining -= length;
  }
}

export function CanvasSeamLayer({
  spans,
  center,
  unit,
  zoom,
  selectedId,
  hoveredId,
  showColors,
  showNumbers,
  onlySelected,
  warningIds,
  warningsOnly,
}: {
  spans: readonly CanvasSeamSpan[];
  center: ShirtPoint;
  unit: number;
  zoom: number;
  selectedId?: string;
  hoveredId?: string;
  showColors: boolean;
  showNumbers: boolean;
  onlySelected?: boolean;
  warningIds?: ReadonlySet<string>;
  warningsOnly?: boolean;
}) {
  const ordered = [...spans].sort(
    (a, b) => Number(a.seam.id === selectedId) - Number(b.seam.id === selectedId),
  );
  const visible = ordered.filter(
    ({ seam }) =>
      seam.id === selectedId ||
      (!onlySelected &&
        (warningsOnly
          ? warningIds?.has(seam.id) || seam.id === hoveredId
          : showColors || seam.id === hoveredId)),
  );
  const labels: { span: CanvasSeamSpan; at: ShirtPoint }[] = [];
  if (showNumbers || onlySelected || (warningsOnly && selectedId)) {
    for (const span of [...visible].reverse()) {
      if (!span.showNumber || (warningsOnly && span.seam.id !== selectedId)) continue;
      const midpoint = seamMidpoint(span.part.samples);
      if (!midpoint) continue;
      const { at, tangent } = midpoint;
      const sign = (center.x - at.x) * -tangent.y + (center.y - at.y) * tangent.x >= 0 ? 1 : -1;
      const normal = { x: -sign * tangent.y, y: sign * tangent.x };
      const candidates = [9, -9, 20].flatMap((inset) =>
        [0, 15, -15].map((offset) => ({
          x: at.x + unit * (inset * normal.x + offset * tangent.x),
          y: at.y + unit * (inset * normal.y + offset * tangent.y),
        })),
      );
      const point = candidates.find((candidate) =>
        labels.every(
          ({ at: other }) =>
            Math.abs(candidate.x - other.x) > 16 * unit ||
            Math.abs(candidate.y - other.y) > 11 * unit,
        ),
      );
      labels.push({ span, at: point ?? candidates[0]! });
    }
  }
  return (
    <g data-canvas-seam-layer='' fill='none' pointerEvents='none' aria-hidden>
      {visible.map(({ seam, part, side, skipped }, index) => {
        const selected = seam.id === selectedId;
        const active = selected || seam.id === hoveredId;
        const warning = Boolean(warningIds?.has(seam.id));
        const color = selected
          ? 'var(--color-highlightColor)'
          : warning
            ? 'var(--color-error)'
            : operationColor(seam.operationNumber);
        return (
          <g key={`${seam.id}:${side}:${index}`} stroke={color}>
            <polyline
              points={ptsAttr(part.samples)}
              stroke='var(--color-bgColor)'
              strokeWidth={4.5}
              strokeLinecap='round'
              strokeLinejoin='round'
              vectorEffect='non-scaling-stroke'
            />
            <polyline
              data-canvas-seam-path={seam.id}
              data-seam-side={side}
              data-seam-finish={seam.finish?.kind}
              data-seam-skipped={skipped || undefined}
              strokeDasharray={skipped ? '5 4' : undefined}
              data-seam-length-warning={warning ? '' : undefined}
              data-seam-length-selected={warningsOnly && selected ? '' : undefined}
              points={ptsAttr(part.samples)}
              strokeWidth={warning ? (selected ? 4 : 3.2) : active ? 2.8 : 2.4}
              strokeLinecap='round'
              strokeLinejoin='round'
              vectorEffect='non-scaling-stroke'
            />
            {(selected || (!warningsOnly && zoom >= finishingSeamDetailZoom)) &&
              [part.samples[0], part.samples.at(-1)].map(
                (point, end) =>
                  point && (
                    <rect
                      key={end}
                      data-canvas-seam-end={seam.id}
                      x={point.x - 2 * unit}
                      y={-point.y - 2 * unit}
                      width={4 * unit}
                      height={4 * unit}
                      fill='var(--color-bgColor)'
                      strokeWidth={1.1}
                      vectorEffect='non-scaling-stroke'
                    />
                  ),
              )}
          </g>
        );
      })}
      {labels.map(({ span, at }) => (
        <text
          key={`${span.seam.id}:${span.side}`}
          data-canvas-seam-number={span.seam.id}
          data-seam-side={span.side}
          x={at.x}
          y={-at.y}
          textAnchor='middle'
          dominantBaseline='central'
          fontSize={10 * unit}
          fontWeight={700}
          fill={
            span.seam.id === selectedId
              ? 'var(--color-highlightColor)'
              : operationColor(span.seam.operationNumber)
          }
          stroke='var(--color-bgColor)'
          strokeWidth={3 * unit}
          strokeLinejoin='round'
          paintOrder='stroke'
        >
          {warningsOnly ? span.side : seamNumber(span.seam)}
        </text>
      ))}
    </g>
  );
}

function SeamMatch({ review, compact = false }: { review: SeamReview; compact?: boolean }) {
  if (review.skipped)
    return <span className='whitespace-nowrap text-labelColor'>Skipped in fitting</span>;
  return (
    <span
      data-seam-match={review.matches ? 'matched' : 'unmatched'}
      className={
        'whitespace-nowrap ' +
        (compact ? '' : 'border border-current px-1.5 py-0.5 ') +
        (review.matches ? 'text-[#136a37]' : 'text-[#854a10]')
      }
    >
      {review.matches ? 'Matches' : 'Check ease'}
    </span>
  );
}

export function CanvasSeamHint({
  fixture,
  review,
  anchor,
  unit,
}: {
  fixture: ShirtFixture;
  review: SeamReview;
  anchor: CanvasSeamHit;
  unit: CanvasUnits;
}) {
  const rows = review.sides.map((parts, index) => {
    const names = [
      ...new Set(parts.map(({ pieceId }) => fixture.pieceDisplayNames.get(pieceId) ?? pieceId)),
    ];
    return { name: names.join(' + '), value: canvasLength(review.lengths[index]!, unit, 2) };
  });
  rows.push({ name: 'Ease now', value: canvasLength(review.ease, unit, 2) });
  rows.push({ name: 'Ease planned', value: canvasLength(review.planned, unit, 2) });
  return (
    <div
      data-canvas-seam-hint=''
      className='pointer-events-none absolute z-10 w-56 border border-borderColor bg-bgColor p-2 text-micro shadow-sm'
      style={{
        left: `clamp(8px, ${anchor.x + 14}px, calc(100% - 14.5rem))`,
        top: `clamp(48px, ${anchor.y + 14}px, calc(100% - 11.5rem))`,
      }}
    >
      <div className='flex items-start justify-between gap-2'>
        <strong>{review.seam.name}</strong>
        <SeamMatch review={review} />
      </div>
      <dl className='mt-2 grid gap-1 border-t border-hairline pt-2'>
        {rows.map(({ name, value }, i) => (
          <div key={i} className='flex justify-between gap-2'>
            <dt className='text-labelColor'>{name}</dt>
            <dd className='shrink-0 tabular-nums'>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function AllowancePressControl({
  value,
  sides,
  available,
  disabled,
  conflicts,
  onChange,
}: {
  value?: AllowancePress;
  sides: readonly [string, string];
  available: boolean;
  disabled?: boolean;
  conflicts?: ReadonlyMap<AllowancePress, number>;
  onChange: (value?: AllowancePress) => void;
}) {
  if (!available && !value) return null;
  const choices: { value: 'default' | AllowancePress; label: string }[] = [
    { value: 'default', label: 'Default' },
    { value: 'open', label: 'Press open' },
    { value: 'toward-a', label: 'Toward A · ' + sides[0] },
    { value: 'toward-b', label: 'Toward B · ' + sides[1] },
  ];
  const items = choices
    .filter((item) => available || item.value === 'default' || item.value === value)
    .map((item) => {
      const conflict = item.value === 'default' ? undefined : conflicts?.get(item.value);
      return conflict === undefined
        ? item
        : {
            ...item,
            disabled: true,
            label: item.label + ' · conflicts with #' + conflict,
          };
    });
  return (
    <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
      <span className='text-labelColor'>Allowance press</span>
      <Select
        name='allowance-press'
        aria-label='Allowance press'
        size='sm'
        className='h-7! min-w-36 max-w-full [&_p]:normal-case!'
        value={value ?? 'default'}
        items={items}
        disabled={disabled}
        onValueChange={(next) => {
          if (next === 'default') onChange();
          else if (available) onChange(allowancePressSchema.parse(next));
        }}
      />
      {value && available && <AllowancePressSection value={value} />}
      {!available && <span className='text-labelColor'>check stitch lines</span>}
    </div>
  );
}

function AllowancePressSection({ value }: { value: AllowancePress }) {
  const turns = [
    { towardLeft: value !== 'toward-b', className: 'w-5', degree: 13 },
    { towardLeft: value === 'toward-a', className: 'w-4', degree: 29 },
  ];
  return (
    <span
      aria-hidden
      className='relative block h-7 w-20 shrink-0 text-[9px] leading-none text-labelColor'
    >
      <span className='absolute top-0 left-1'>A</span>
      <span className='absolute top-0 right-1'>B</span>
      <span className='absolute inset-x-1 top-3 border-t border-current' />
      {turns.map(({ towardLeft, className, degree }) => (
        <span
          key={degree}
          className={
            'absolute top-3 border-t-2 border-current ' +
            className +
            (towardLeft ? ' right-1/2 origin-right' : ' left-1/2 origin-left')
          }
          style={{ rotate: (towardLeft ? -degree : degree) + 'deg' }}
        />
      ))}
      <span className='absolute top-3 left-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current' />
    </span>
  );
}

export function CanvasSeamActions({
  review,
  changeRatio,
  toggleLock,
  reverse,
  edit,
  walk,
  trueCurves,
  mirror,
  unlink,
  remove,
  measurements,
  allowancePress,
  dismiss,
}: {
  review: SeamReview;
  allowancePress?: ReactNode;
  measurements?: { fixture: ShirtFixture; unit: CanvasUnits };
  dismiss?: () => void;
  changeRatio: (ratio: number) => void;
  toggleLock?: () => void;
  reverse?: () => void;
  edit: () => void;
  walk?: () => void;
  trueCurves?: () => void;
  mirror?: { number: number; select: () => void };
  unlink?: { run: () => void; reason?: string };
  remove?: { label: string; run: () => void };
}) {
  const ratio = review.seam.plannedRatio ?? 1;
  const [moreOpen, setMoreOpen] = useState(false);
  const secondaryActions = [
    ...(toggleLock
      ? [
          {
            label: review.seam.equalLength ? 'Unlock equal length' : 'Lock equal length',
            run: toggleLock,
          },
        ]
      : []),
    ...(reverse ? [{ label: 'Reverse seam', run: reverse }] : []),
    ...(mirror ? [{ label: 'Go to mirrored seam ' + mirror.number, run: mirror.select }] : []),
    ...(unlink ? [{ label: 'Unlink M:N', run: unlink.run, reason: unlink.reason }] : []),
    ...(remove ? [remove] : []),
  ];
  const actionClass = 'min-h-7 normal-case!';

  return (
    <div
      role='region'
      aria-label='Selected seam'
      data-canvas-seam-actions=''
      tabIndex={-1}
      className='absolute inset-x-0 bottom-14 z-20 mx-auto w-[min(calc(100%-1rem),38rem)] border border-borderColor bg-bgColor text-micro'
    >
      <header className='flex min-h-9 items-center justify-between gap-3 px-3 py-1.5'>
        <div className='flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1'>
          <h3 className='min-w-0 break-words font-semibold'>
            <span className='mr-1.5 text-labelColor'>{seamNumber(review.seam)}</span>{' '}
            {review.seam.name}
          </h3>
          <SeamMatch review={review} compact />
        </div>
        {dismiss && (
          <Close
            type='button'
            size='sm'
            title='Clear seam focus'
            aria-label='Clear focus'
            onClick={dismiss}
          />
        )}
      </header>
      {measurements && <CanvasSeamLengths review={review} {...measurements} />}
      {allowancePress && <div className='border-t border-hairline px-3 py-2'>{allowancePress}</div>}
      <div
        role='group'
        aria-label='Selected seam actions'
        className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline px-3 py-2'
      >
        <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5'>
          <span className='text-labelColor'>Whole seam ease</span>
          <Select
            name='canvas-seam-ease'
            aria-label='Seam ease plan'
            size='sm'
            className='h-7! w-36 [&_p]:normal-case!'
            value={ratio === 1 ? 'same' : 'planned'}
            items={[
              { value: 'same', label: <span className='normal-case'>Same length</span> },
              ...(ratio === 1
                ? []
                : [
                    {
                      value: 'planned',
                      label: <span className='normal-case'>Ratio {ratio.toFixed(3)}</span>,
                    },
                  ]),
              { value: 'current', label: <span className='normal-case'>Use current ease</span> },
            ]}
            onValueChange={(value) => {
              if (value === 'same') changeRatio(1);
              if (value === 'current' && review.lengths[0]! > 0)
                changeRatio(review.lengths[1]! / review.lengths[0]!);
            }}
          />
          {review.seam.equalLength && <span className='text-labelColor'>Length locked</span>}
          {!!review.seam.sectionEase?.length && (
            <span className='text-labelColor'>
              {review.seam.sectionEase.length} section{' '}
              {review.seam.sectionEase.length === 1 ? 'target' : 'targets'}
            </span>
          )}
        </div>
        <div className='ml-auto flex flex-wrap items-center justify-end gap-1.5'>
          {walk && (
            <Button
              size='xs'
              type='button'
              variant='secondary'
              className={actionClass}
              data-walk-selected-seam=''
              onClick={walk}
            >
              Walk seam
            </Button>
          )}
          {trueCurves && (
            <Button
              size='xs'
              type='button'
              variant='secondary'
              className={actionClass}
              data-true-selected-seam=''
              onClick={trueCurves}
            >
              True at seam
            </Button>
          )}
          <Button
            size='xs'
            type='button'
            variant='secondary'
            className={actionClass}
            onClick={edit}
          >
            Edit seam
          </Button>
          {secondaryActions.length > 0 && (
            <GenericPopover
              open={moreOpen}
              onOpenChange={setMoreOpen}
              noTail
              contentProps={{
                side: 'top',
                align: 'end',
                sideOffset: 4,
                'aria-label': 'More seam actions',
              }}
              triggerProps={{ asChild: true }}
              openElement={
                <Button
                  size='xs'
                  type='button'
                  variant='secondary'
                  className='grid! size-7 place-items-center p-0!'
                  title='More seam actions'
                  aria-label='More seam actions'
                >
                  <DotsHorizontalIcon width={16} height={16} />
                </Button>
              }
            >
              <ul className='grid gap-0.5'>
                {secondaryActions.map((action) => {
                  const reason = 'reason' in action ? action.reason : undefined;
                  return (
                    <li key={action.label}>
                      <Button
                        type='button'
                        size='xs'
                        variant='default'
                        disabled={Boolean(reason)}
                        className='min-h-7 w-full px-2 text-left normal-case! hover:bg-pageBg'
                        onClick={() => {
                          setMoreOpen(false);
                          action.run();
                        }}
                      >
                        {action.label}
                      </Button>
                      {reason && <p className='px-2 text-micro text-labelColor'>{reason}</p>}
                    </li>
                  );
                })}
              </ul>
            </GenericPopover>
          )}
        </div>
      </div>
    </div>
  );
}

function CanvasSeamLengths({
  fixture,
  review,
  unit,
}: {
  fixture: ShirtFixture;
  review: SeamReview;
  unit: CanvasUnits;
}) {
  const rows = review.sides.map((parts, index) => ({
    name: [
      ...new Set(parts.map(({ pieceId }) => fixture.pieceDisplayNames.get(pieceId) ?? pieceId)),
    ].join(' + '),
    length: review.lengths[index]!,
    side: index === 0 ? 'A' : 'B',
  }));
  const delta = Math.abs(review.ease);
  return (
    <dl
      aria-label='Selected seam lengths'
      className='grid grid-cols-3 gap-x-3 gap-y-1 border-t border-hairline bg-pageBg px-3 py-2'
    >
      {rows.map(({ name, length, side }) => (
        <div key={side}>
          <dt className='min-w-0 break-words text-labelColor'>
            {side} · {name}
          </dt>
          <dd className='m-0 tabular-nums' data-canvas-seam-length={side}>
            {canvasLength(length, unit, 2)}
          </dd>
        </div>
      ))}
      <div>
        <dt className='text-labelColor'>Difference</dt>
        <dd className='m-0 font-semibold tabular-nums' data-canvas-seam-delta=''>
          {canvasLength(delta, unit, 2)}
        </dd>
      </div>
    </dl>
  );
}

function chainEnd(parts: readonly ShirtSide[], end: boolean, reverse = false) {
  const last = end !== reverse;
  const part = last ? parts.at(-1) : parts[0];
  const point = last !== Boolean(part?.walkBackward) ? part?.samples.at(-1) : part?.samples[0];
  if (part && point) return { pieceId: part.pieceId, point };
}

export function CanvasSeamConnections({
  review,
  layout,
}: {
  review: SeamReview;
  layout: readonly PatternImportDxfPhaseECadTablePieceLayoutV1[];
}) {
  const [a, b] = review.sides;
  if (!a || !b) return null;
  const resolve = (end: { pieceId: string; point: ShirtPoint } | undefined) => {
    const piece = layout.find(({ identity }) => identity.pieceId === end?.pieceId);
    return piece && end
      ? {
          key: piece.identity.key,
          point: cadTablePieceRigidTransformV1(piece).toDisplay(end.point),
        }
      : undefined;
  };
  return (
    <g
      pointerEvents='none'
      fill='none'
      stroke='var(--color-highlightColor)'
      data-canvas-seam-connections=''
    >
      {[false, true].map((atEnd) => {
        const from = resolve(chainEnd(a, atEnd));
        const to = resolve(chainEnd(b, atEnd, review.seam.direction === 'reversed'));
        return from && to ? (
          <polyline
            key={String(atEnd)}
            data-seam-connection-from={from.key}
            data-seam-connection-to={to.key}
            points={ptsAttr([from.point, to.point])}
            strokeWidth={1}
            strokeOpacity={0.75}
            strokeDasharray='5 4'
            vectorEffect='non-scaling-stroke'
          />
        ) : null;
      })}
    </g>
  );
}

export function previewCanvasSeamConnections(svg: SVGSVGElement, pieceKeys: ReadonlySet<string>) {
  const traces = Array.from(
    svg.querySelectorAll<SVGPolylineElement>('polyline[data-seam-connection-from]'),
  ).flatMap((line) => {
    const fromMoves = pieceKeys.has(line.dataset.seamConnectionFrom ?? '');
    const toMoves = pieceKeys.has(line.dataset.seamConnectionTo ?? '');
    if ((!fromMoves && !toMoves) || line.points.length !== 2) return [];
    const from = line.points.getItem(0);
    const to = line.points.getItem(1);
    return [
      {
        line,
        points: [
          { x: from.x, y: from.y },
          { x: to.x, y: to.y },
        ],
        moves: [fromMoves, toMoves],
        original: line.getAttribute('points')!,
      },
    ];
  });
  if (!traces.length) return;
  return (delta: ShirtPoint | null) => {
    for (const { line, points, moves, original } of traces) {
      const current = delta
        ? points
            .map(({ x, y }, index) =>
              moves[index] ? `${x + delta.x},${y - delta.y}` : `${x},${y}`,
            )
            .join(' ')
        : original;
      line.setAttribute('points', current);
    }
  };
}

export function CanvasSeamTrace({
  review,
  pieceId,
  unit,
}: {
  review: SeamReview;
  pieceId: string;
  unit: number;
}) {
  return (
    <g fill='none' pointerEvents='none' data-canvas-seam-trace={review.seam.id}>
      {review.sides.flatMap((parts, side) =>
        parts.map(
          (part, index) =>
            part.pieceId === pieceId && (
              <g key={side + ':' + index} stroke='var(--color-highlightColor)'>
                <polyline
                  points={ptsAttr(part.samples)}
                  strokeWidth={7}
                  strokeOpacity={0.18}
                  vectorEffect='non-scaling-stroke'
                />
                <polyline
                  data-canvas-seam-side={side === 0 ? 'a' : 'b'}
                  strokeDasharray={review.skipped ? '5 4' : undefined}
                  points={ptsAttr(part.samples)}
                  strokeWidth={2.25}
                  vectorEffect='non-scaling-stroke'
                />
                {[part.samples[0], part.samples.at(-1)].map(
                  (point, i) =>
                    point && (
                      <circle
                        key={i}
                        cx={point.x}
                        cy={-point.y}
                        r={2.5 * unit}
                        fill='var(--color-bgColor)'
                        strokeWidth={1.2}
                        vectorEffect='non-scaling-stroke'
                      />
                    ),
                )}
              </g>
            ),
        ),
      )}
    </g>
  );
}

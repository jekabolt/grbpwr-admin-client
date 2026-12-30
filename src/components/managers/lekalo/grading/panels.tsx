import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button, ChevronDownIcon, EmptyCell, Input, Select, ViewSwitch } from 'ui';
import { useGradeUnit } from './scale';
import { GradeIcon, SizeSwatch } from './symbols';
import { GradeDisplayContext, GradeOverlay } from './drawing';
import { HardwareDrawing, line } from './artwork';
import { notchLabel, notchLensOrigin, previousStrokes } from './notch-glyphs';
import { seriesIntervals, type SeriesMethod } from './series';
import { gradeReference, gradeValue, stepBreaks, type GradeAxis, type GradeMode } from './rules';
import { gradeRun, gridLabel, heightSizes } from './height-grid';
import { HeightAxis, HeightSetup, HeightCells, type HeightActions } from './height-editor';
import { stackPoint, stackSvg, straightSpan, type GradeStack } from './stack';
import type { ShirtPoint } from '../fixture';
import {
  gradeSpan,
  pointMovement,
  type gradeReadings,
  type GradePreset,
  type GradeSpan,
} from './view';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';

type Readings = ReturnType<typeof gradeReadings>;
export const signed = (n: number) => (n >= 0.005 ? '+' : '') + String(Math.round(n * 100) / 100);
export const strip =
  'flex min-w-0 items-center gap-1 overflow-x-auto overscroll-contain px-2 py-1 whitespace-nowrap [&>*]:shrink-0';

export function gradeShift(from: { x: number; y: number }, to: { x: number; y: number }) {
  const x = to.x - from.x,
    y = to.y - from.y;
  if (Math.hypot(x, y) <= 1e-6) return '—';
  const amount = (n: number) =>
    Math.abs(n) < 0.005 ? '<0.005' : signed(Math.abs(n)).replace(/^\+/, '');
  return (
    [
      Math.abs(x) > 5e-7 && (x > 0 ? 'RIGHT ' : 'LEFT ') + amount(x),
      Math.abs(y) > 5e-7 && (y > 0 ? 'UP ' : 'DOWN ') + amount(y),
    ]
      .filter(Boolean)
      .join(' · ') + ' mm'
  );
}

export function GradeLens({
  focusPoint,
  contactSide,
  walkReading,
  hit,
  coordinates,
  readings,
  zoom,
  onZoom,
}: {
  hit?: { kind: 'sizes' | 'points'; focus: string; at: ShirtPoint };
  walkReading?: ReactNode;
  focusPoint?: boolean;
  contactSide?: 'a' | 'b';
  coordinates: boolean;
  readings: Readings;
  zoom: number;
  onZoom: (zoom: number) => void;
}) {
  const view = useContext(GradeDisplayContext)!;
  const { active, scene } = view;
  const stackAnchor = !view.walking && view.stackOrigin;
  const selected = stackAnchor || view.selected;
  const row = scene.rows.get(view.bind ?? active);
  const value = readings.values.get(active);
  const motion = pointMovement(row?.source.anchors.get(selected), row?.ring.anchors.get(selected));
  const vertex = view.revisionVertex;
  const placement = view.allowanceFocus?.placement;
  const revised = vertex === undefined ? undefined : row?.ring.outline[vertex];
  const notchReview = view.allowancePick?.question;
  const allowanceEdge = !notchReview && view.allowancePick?.edges[view.allowancePick.index];
  const allowancePath = allowanceEdge && pathOf(allowanceEdge.points, false);
  const seam = view.pairFocus && view.pairPaths?.[0] && pathOf(view.pairPaths[0], false);
  const contacts = view.walking?.contacts.filter((q) => q.pieceId === scene.sheet.pieceId);
  const contact = contacts?.find((q) => q.id === contactSide?.toUpperCase()) ?? contacts?.[0];
  const pos =
    view.walkInsertAt ??
    notchReview?.before ??
    (allowancePath ? pointAt(allowancePath, allowancePath.total / 2) : undefined) ??
    (vertex === undefined ? undefined : row?.source.outline[vertex]) ??
    (!focusPoint ? contact?.at : undefined) ??
    view.markPosition ??
    view.ruler?.points[0] ??
    (seam ? pointAt(seam, seam.total / 2) : undefined) ??
    view.pick?.at ??
    (view.candidates.length
      ? row?.source.outline[view.candidates[0]]
      : row?.source.anchors.get(selected));
  const fastener = view.hardwareSide && view.hardware?.[view.hardwareSide];
  const center =
    hit?.at ?? (fastener ? fastener.glyph.at : pos && row?.frame && stackPoint(row.frame, pos));
  const candidate = hit && scene.rows.get(hit.kind === 'sizes' ? hit.focus : active);
  const mark = hit?.kind === 'points' && candidate?.ring.anchors.get(hit.focus);
  const unit = useGradeUnit(view.scale) / zoom;
  const rulerSvg = useRef<SVGSVGElement>(null);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const hasCenter = !!center;
  useLayoutEffect(() => {
    const svg = rulerSvg.current;
    if (!svg) return;
    const measure = () => setBounds({ width: svg.clientWidth, height: svg.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    measure();
    return () => observer.disconnect();
  }, [hasCenter]);
  const available = Math.min(120, bounds.width - 64);
  const ruler = [1, 2, 5, 10, 20, 50, 100].filter((n) => n / unit < available).at(-1);
  const focus = view.allowanceFocus;
  const frame = row?.frame;
  const origin =
    focus?.kind === 'notches' && center && frame && view.allowanceBefore && !hit
      ? notchLensOrigin(
          center,
          previousStrokes(focus.strokes, focus.at, unit)
            .flat()
            .map((p) => stackPoint(frame, p)),
          unit,
          bounds.width,
          bounds.height,
        )
      : { x: '50%', y: '50%' };
  return (
    <div className='grade-lens flex min-h-0 min-w-0 flex-col overflow-hidden bg-bgColor'>
      <div className={strip + ' grade-lens-title'}>
        <b>LENS</b>
        <span className='mr-auto min-w-0 truncate text-labelColor'>
          {view.walkInsertAt
            ? 'NEW POINT'
            : notchReview
              ? 'NOTCH'
              : allowanceEdge
                ? 'STITCHING'
                : hit
                  ? (hit.kind === 'sizes' ? 'SIZE' : 'POINT') +
                    ' · ' +
                    (hit.kind === 'sizes' ? gridLabel(scene.sheet, hit.focus) : hit.focus)
                  : vertex !== undefined
                    ? row && row.source.bindings.get(selected) === row.source.vertices[vertex]
                      ? selected
                      : 'V' + (vertex + 1)
                    : view.walking && !focusPoint
                      ? 'WALK'
                      : fastener
                        ? fastener.glyph.side === 'a'
                          ? 'BUTTON'
                          : 'HOLE'
                        : view.allowanceFocus
                          ? view.allowanceFocus.kind === 'notches'
                            ? notchLabel(view.allowanceFocus.shape).toUpperCase()
                            : view.allowanceFocus.kind === 'drills'
                              ? 'DRILL'
                              : 'INTERNAL LINE'
                          : view.markPosition || view.ruler
                            ? view.locating
                              ? view.ruler?.internal !== undefined
                                ? 'INTERNAL LINE'
                                : view.ruler?.stitching
                                  ? 'STITCHING'
                                  : 'ALONG CUT'
                              : view.editingGraphic
                                ? 'GRAPHIC'
                                : view.focusedDrawing ?? 'MARK'
                            : view.bind
                              ? view.pick
                                ? 'INSERT'
                                : 'MATCH'
                              : seam
                                ? 'SEAM'
                                : view.walkCutPoint === selected
                                  ? 'CUT'
                                  : selected}
          {!hit &&
            ' / ' + (fastener?.glyph.station.size ?? gridLabel(scene.sheet, view.bind ?? active))}
        </span>
        <Select
          native
          className='w-auto'
          aria-label='Lens magnification'
          value={zoom}
          onChange={(e) => onZoom(Number(e.target.value))}
        >
          {[2, 4, 8].map((x) => (
            <option value={x} key={x}>
              {x}×
            </option>
          ))}
        </Select>
      </div>
      {center ? (
        <svg
          ref={rulerSvg}
          data-grade-lens-viewport=''
          aria-label='Grading lens'
          className='min-h-0 w-full flex-1 touch-none border-y border-hairline'
          width='100%'
          height='100%'
        >
          <g>
            <g strokeDasharray='3 4'>
              <line
                x1='0'
                x2='100%'
                y1={origin.y}
                y2={origin.y}
                stroke='var(--color-borderColor)'
              />
              <line
                x1={origin.x}
                x2={origin.x}
                y1='0'
                y2='100%'
                stroke='var(--color-borderColor)'
              />
            </g>
            <svg x={origin.x} y={origin.y} overflow='visible'>
              <g
                transform={'scale(' + 1 / unit + ') translate(' + -center.x + ' ' + center.y + ')'}
              >
                {fastener ? (
                  <g data-grade-overlay='lens'>
                    <polygon
                      points={line(fastener.cut)}
                      stroke='currentColor'
                      fill='none'
                      vectorEffect='non-scaling-stroke'
                    />
                    <HardwareDrawing
                      glyph={fastener.glyph}
                      color='var(--color-highlightColor)'
                      unit={unit}
                    />
                  </g>
                ) : (
                  <GradeOverlay lens unit={unit} />
                )}
                {hit && candidate?.frame && (
                  <g
                    data-lens-choice={hit.focus}
                    transform={stackSvg(candidate.frame)}
                    pointerEvents='none'
                    stroke='var(--color-highlightColor)'
                    fill='none'
                  >
                    {mark ? (
                      <circle cx={mark.x} cy={-mark.y} r={11 * unit} strokeWidth={2 * unit} />
                    ) : (
                      <polygon
                        points={line(candidate.ring.outline)}
                        strokeWidth={2.5}
                        vectorEffect='non-scaling-stroke'
                      />
                    )}
                  </g>
                )}
              </g>
            </svg>
            {ruler && (
              <svg y='100%' overflow='visible' data-grade-ruler=''>
                <path d={'M12 -18v5h' + ruler / unit + 'v-5'} stroke='currentColor' fill='none' />
                <text x={18 + ruler / unit} y={-10} fill='currentColor'>
                  {ruler} mm
                </text>
              </svg>
            )}
          </g>
        </svg>
      ) : (
        <div className='flex-1 px-2 text-labelColor'>Choose a matched point.</div>
      )}
      {hit ? null : walkReading ? (
        walkReading
      ) : stackAnchor ? (
        <div className='grade-readout' data-grade-lens-anchor={stackAnchor}>
          <span>Stack anchor</span>
          <strong>{stackAnchor}</strong>
        </div>
      ) : notchReview ? (
        <div className='grade-readout tabular-nums'>
          <span>Notch shift</span>
          <strong>
            {Math.hypot(
              notchReview.before.x - notchReview.after.x,
              notchReview.before.y - notchReview.after.y,
            ).toFixed(2)}{' '}
            mm
          </strong>
        </div>
      ) : allowanceEdge ? (
        <div className='grade-readout tabular-nums' data-allowance-measure=''>
          <span>Edge length</span>
          <strong>{allowanceEdge.length.toFixed(2)} mm</strong>
        </div>
      ) : view.allowanceFocus?.kind === 'notches' ? (
        <div className='grade-readout tabular-nums' data-allowance-measure=''>
          <span>Notch shift</span>
          <strong>
            {Math.hypot(
              view.allowanceFocus.at.x - view.allowanceFocus.after.x,
              view.allowanceFocus.at.y - view.allowanceFocus.after.y,
            ).toFixed(2)}{' '}
            mm
          </strong>
        </div>
      ) : placement ? (
        <div className='grade-readout tabular-nums' data-allowance-measure=''>
          <span>
            {placement.measure === 'end'
              ? 'From end'
              : placement.measure === 'start'
                ? 'From start'
                : 'Along cut'}
          </span>
          <b>
            {Number(
              (placement.measure === 'fraction' ? placement.value * 100 : placement.value).toFixed(
                2,
              ),
            )}
            {placement.measure === 'fraction' ? '%' : ' mm'}
          </b>
        </div>
      ) : revised ? (
        <div className='px-2 py-1 tabular-nums'>
          X {revised.x.toFixed(2)} Y {revised.y.toFixed(2)} mm
        </div>
      ) : (
        value &&
        !view.bind &&
        !view.markPosition &&
        !fastener &&
        !view.walking &&
        !seam &&
        (!coordinates ? (
          <div className='grade-readout tabular-nums'>
            <span>{motion?.direction ?? 'FROM ' + gridLabel(scene.sheet, scene.sheet.base)}</span>
            <b>
              {motion && motion.mm < 0.005
                ? '<0.005'
                : Number((motion?.mm ?? Math.hypot(value.x, value.y)).toFixed(2))}{' '}
              mm
            </b>
          </div>
        ) : (
          <div className='grade-readout tabular-nums'>
            <span>
              X <b>{signed(value.x)}</b>
            </span>
            <span>
              Y <b>{signed(value.y)}</b>
            </span>
            <span>FROM {gridLabel(scene.sheet, scene.sheet.base)}</span>
          </div>
        ))
      )}
    </div>
  );
}

export function GradeMatrix({
  resetAnchor,
  onLibrary,
  ruleName,
  onFacing,
  onAllowance,
  allowanceMode,
  selectionTools,
  beforeBatch,
  selecting,
  mode,
  expanded,
  onExpand,
  lengths,
  onLengths,
  onPairs,
  onMode,
  readings,
  field,
  onHover,
  disabled,
  pin,
  onPin,
  onInspect,
}: {
  resetAnchor?: () => void;
  selectionTools?: ReactNode;
  beforeBatch?: Readings['values'];
  onLibrary: () => void;
  ruleName?: string;
  onFacing: () => void;
  onAllowance: () => void;
  allowanceMode: boolean;
  selecting?: boolean;
  mode: GradeMode;
  expanded: boolean;
  onExpand: (value: boolean) => void;
  lengths: boolean;
  onLengths: (show: boolean) => void;
  onPairs: () => void;
  onMode: (mode: GradeMode) => void;
  readings: Readings;
  field: (size: string, axis: GradeAxis, mode: GradeMode) => ReactNode;
  onHover: (s?: string) => void;
  disabled: boolean;
  pin?: GradeSpan;
  onPin: (v?: GradeSpan) => void;
  onInspect: (v?: GradeSpan) => void;
}) {
  const view = useContext(GradeDisplayContext)!;
  const { scene, active, onSize, selected } = view;
  const { base, locked, anchors } = scene.sheet;
  const lane = gradeRun(scene.series, active),
    sizes = lane.keys;
  const links = anchors.find((a) => a.id === selected)?.links;
  const currentLink = links?.find((l) => l.size === active);
  const [reading, inspect] = useState<{ label: string; before: string; after: string }>();
  useLayoutEffect(() => {
    if (!beforeBatch) inspect(undefined);
  }, [beforeBatch]);
  const revision = scene.sheet.rows.find((row) => row.size === active)?.revision;
  const supplierRule = revision?.reassignments?.find((a) => a.point === selected);
  const inherited = new Map(
    scene.dependencies
      ?.filter((d) => d.follow.pieceId === scene.sheet.pieceId && d.follow.point === selected)
      .map((d) => [
        d.follow.size,
        (d.local ? 'LOCAL · ' : '↳ ') +
          (scene.fixture.pieceDisplayNames.get(d.lead.pieceId) ?? d.lead.pieceId) +
          ' / ' +
          d.lead.point +
          ' / ' +
          d.lead.size +
          ' · ' +
          d.transform.toUpperCase(),
      ]),
  );
  const baseArcs = readings.lengths.get(base);
  const detailed = expanded && !lengths;
  const wideNames = lane.labels.some((name) => name.length > 7);
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const table = scroll.current;
    if (!table) return;
    function reveal() {
      const current = table?.querySelector<HTMLElement>('[data-grade-current]');
      const heading = table?.firstElementChild;
      if (!table || !current || !heading) return;
      const box = table.getBoundingClientRect();
      const axis = heading.getBoundingClientRect();
      const horizontal = getComputedStyle(table).display === 'flex';
      if (horizontal && wideNames) {
        // A cropped neighbour can look like a different size. Fit a whole
        // number of columns between the sticky axis and the far edge.
        const space = table.clientWidth - axis.width;
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const count = Math.max(1, Math.floor(space / (rem * 9.5)));
        table.style.setProperty('--grade-column-fit', Math.max(0, space / count) + 'px');
      }
      const row = current.getBoundingClientRect();
      // Only scroll the matrix, never the outer workbench or the canvas.
      if (horizontal) {
        if (row.left < axis.right) table.scrollLeft += row.left - axis.right;
        else if (row.right > box.right) table.scrollLeft += row.right - box.right;
      } else if (row.top < axis.bottom) table.scrollTop += row.top - axis.bottom;
      else if (row.bottom > box.bottom) table.scrollTop += row.bottom - box.bottom;
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(table);
    return () => {
      observer.disconnect();
      table.style.removeProperty('--grade-column-fit');
    };
  }, [
    active,
    detailed,
    lengths,
    scene.facing,
    selected,
    allowanceMode,
    scene.series.gridAxis,
    wideNames,
  ]);
  if ((scene.facing || allowanceMode) && !selected) {
    const sample = scene.facing;
    const physical = scene.sheet.projectSize ?? base;
    const rows = new Map(scene.sheet.rows.map((r) => [r.size, r.facing]));
    const sampleLength = sample
      ? (pathOf(sample.path, false)?.total ?? 0) - sample.trimStartMm - sample.trimEndMm
      : undefined;
    const chosen = rows.get(active);
    const values = chosen ?? sample;
    const open = sample ? onFacing : onAllowance;
    const rule = scene.sheet.rows.find((r) => r.size === active)?.allowance;
    return (
      <div className='grade-matrix grade-measurements flex min-h-0 min-w-0 flex-col overflow-hidden bg-bgColor'>
        <div className={strip}>
          <Button type='button' size='xs' variant='secondary' disabled={disabled} onClick={open}>
            {sample ? 'FACING' : 'ALLOWANCE RULES'}
          </Button>
          <Button type='button' size='xs' variant='secondary' disabled={disabled} onClick={onPairs}>
            SEAM PAIRS
          </Button>
          <span className='ml-auto text-labelColor'>mm</span>
        </div>
        <div
          ref={scroll}
          className='grade-scroll min-h-0 overflow-auto overscroll-contain tabular-nums'
        >
          <div className='grade-cells grade-axis bg-pageBg text-labelColor'>
            <span>SIZE</span>
            <span>{sample ? 'JOIN' : 'CUT'}</span>
            <span>{sample ? 'WIDTH' : 'SEWN'}</span>
          </div>
          {sizes.filter(Boolean).map((size) => {
            const item = rows.get(size);
            const cut = scene.rows.get(size)?.ring.outline;
            const seam = view.artwork.get(size)?.sewing;
            const measurements = sample
              ? [
                  item?.length ?? (size === physical ? sampleLength : undefined),
                  item?.widthMm ?? (size === physical ? sample.widthMm : undefined),
                ]
              : [cut && pathOf(cut, true)?.total, seam && pathOf(seam, true)?.total];
            const labels = sample
              ? ['facing length', 'facing width (mm)']
              : ['cut perimeter', 'sewing perimeter'];
            return (
              <div
                key={size}
                data-grade-current={size === active ? size : undefined}
                data-grade-facing-size={sample ? size : undefined}
                className={'grade-cells ' + (size === active ? 'bg-pageBg' : '')}
              >
                <Button
                  type='button'
                  size='xs'
                  variant='surface'
                  disabled={disabled || !scene.rows.has(size)}
                  aria-pressed={size === active}
                  onClick={() => onSize(size)}
                >
                  <span style={{ color: view.color(size) }}>━</span> {size}
                  {size === base
                    ? ' •'
                    : locked.includes(size)
                      ? ' / L'
                      : item?.state === 'follow'
                        ? ' ↳'
                        : item
                          ? ' *'
                          : ''}
                </Button>
                {measurements.map((value, i) =>
                  value === undefined ? (
                    <EmptyCell key={labels[i]} />
                  ) : (
                    <Button
                      key={labels[i]}
                      type='button'
                      size='xs'
                      variant='surface'
                      aria-label={size + ' ' + labels[i]}
                      disabled={disabled || size === physical}
                      onClick={() => {
                        onSize(size);
                        open();
                      }}
                    >
                      {value.toFixed(2)}
                    </Button>
                  ),
                )}
              </div>
            );
          })}
        </div>
        <div className='px-2 py-1 text-labelColor'>
          {!sample || !values
            ? 'PERIMETERS · ' +
              (rule?.master.toUpperCase() ??
                (view.artwork.get(active)?.sewing ? 'INDEPENDENT' : 'CUT ONLY')) +
              (rule?.master === 'cut'
                ? ' · INSET ' + rule.mm + ' mm'
                : rule?.master === 'sewing'
                  ? ' · ' +
                    rule.profile.defaultMm +
                    ' mm · ' +
                    rule.profile.edges.length +
                    ' EDGES · ' +
                    rule.profile.corners.length +
                    ' CORNERS'
                  : '')
            : !chosen && active !== physical
              ? 'Independent cut'
              : (chosen?.state.toUpperCase() ?? 'SAMPLE') +
                ' · ' +
                (sample.reference.role === 'cut-boundary' ? 'CUT' : 'SEWING') +
                ' · ' +
                values.allowanceMm +
                ' mm SA · TRIM ' +
                values.trimStartMm +
                ' / ' +
                values.trimEndMm}
        </div>
      </div>
    );
  }
  const columns: GradeMode[] = detailed ? ['base', 'step'] : [mode];
  function cell(size: string, label: string, axis: GradeAxis, column: GradeMode) {
    if (!beforeBatch) return field(size, axis, column);
    // Compare the displayed step, including changes to its reference size.
    const old = gradeValue(scene.series, beforeBatch, size, column)?.[axis];
    const next = gradeValue(scene.series, readings.values, size, column)?.[axis];
    if (old === undefined || next === undefined || Math.abs(next - old) < 1e-8)
      return field(size, axis, column);
    const name = label + ' · ' + axis.toUpperCase();
    // Keep fine adjustments distinguishable if both round to the same hundredth.
    const format = signed(old) === signed(next) ? (n: number) => String(+n.toFixed(8)) : signed;
    const before = format(old),
      after = format(next);
    const show = () => inspect({ label: name, before, after });
    return (
      <Input
        data-grade-axis={axis}
        data-grade-changed=''
        aria-label={[selected, size, axis.toUpperCase(), column, 'mm'].join(' ')}
        aria-description={'Before ' + before + ' mm. After ' + after + ' mm.'}
        readOnly
        inputMode='none'
        value={after}
        onFocus={show}
        onBlur={() => inspect(undefined)}
        onPointerEnter={(e: React.PointerEvent<HTMLInputElement>) => {
          if (e.pointerType !== 'touch') show();
        }}
        onPointerLeave={(e: React.PointerEvent<HTMLInputElement>) => {
          if (e.pointerType === 'mouse' && document.activeElement !== e.currentTarget)
            inspect(undefined);
        }}
        onClick={show}
      />
    );
  }
  function measure(span: GradeSpan) {
    const reading = gradeSpan(scene, readings, span);
    if (!reading) return <EmptyCell key={span.side} />;
    const pinned = pin?.size === span.size && pin.side === span.side;
    return (
      <Button
        key={span.side}
        type='button'
        variant={pinned ? 'main' : 'surface'}
        size='xs'
        disabled={disabled}
        aria-pressed={pinned}
        aria-label={[span.size, span.side, reading.id, 'length'].join(' ')}
        onMouseEnter={() => onInspect(span)}
        onMouseLeave={() => onInspect()}
        onFocus={() => onInspect(span)}
        onBlur={() => onInspect()}
        onClick={() => {
          onInspect();
          onSize(span.size);
          onPin(pinned ? undefined : span);
        }}
      >
        <span>
          {Math.round(reading.mm * 10) / 10}
          <span className='block text-micro'>
            {reading.delta === undefined ? 'TO ' + reading.id : 'Δ ' + signed(reading.delta)}
          </span>
        </span>
      </Button>
    );
  }
  return (
    <div className='grade-matrix flex min-h-0 min-w-0 flex-col overflow-hidden bg-bgColor'>
      {scene.sheet.heightGrid && <HeightAxis view={view} disabled={disabled || selecting} />}
      <div className={strip + ' grade-caption'} data-both={detailed || undefined}>
        {!lengths &&
          !selecting &&
          (selected ? (
            <b className='min-w-0'>
              <Button
                size='xs'
                type='button'
                variant='surface'
                aria-label='Rule library'
                title={ruleName ?? 'Rule library'}
                className='max-w-full'
                disabled={disabled}
                onClick={onLibrary}
              >
                <span className='truncate'>{ruleName ?? 'RULES · ' + selected} ▾</span>
              </Button>
            </b>
          ) : (
            !detailed && <b>RULES</b>
          ))}
        {beforeBatch && reading ? (
          <span
            data-grade-reading=''
            className='flex min-w-0 flex-1 items-center justify-center gap-4 tabular-nums'
          >
            <strong className='truncate'>{reading.label}</strong>
            <span className='grid text-labelColor'>
              Before<span className='text-textColor'>{reading.before} mm</span>
            </span>
            <span className='grid text-labelColor'>
              After<strong className='text-highlightColor'>{reading.after} mm</strong>
            </span>
          </span>
        ) : (
          selectionTools
        )}
        {lengths && (
          <Button size='xs' type='button' variant='secondary' disabled={disabled} onClick={onPairs}>
            SEAM PAIRS
          </Button>
        )}
        {!selecting && !detailed && !lengths && (
          <ViewSwitch<GradeMode>
            label='Grade values'
            value={mode}
            disabled={disabled || lengths}
            onChange={onMode}
            options={[
              { value: 'base', label: 'FROM ' + gridLabel(scene.sheet, base) },
              { value: 'step', label: 'STEP' },
            ]}
          />
        )}
        {!selecting && detailed && !lengths && (
          <Button
            size='xs'
            type='button'
            variant={expanded ? 'main' : 'secondary'}
            aria-pressed={expanded}
            disabled={disabled}
            onClick={() => onExpand(!expanded)}
          >
            {expanded ? 'COMPACT' : 'BOTH'}
          </Button>
        )}
        {!selecting && (lengths || detailed) && (
          <Button
            type='button'
            size='xs'
            variant={lengths ? 'main' : 'secondary'}
            disabled={disabled}
            aria-pressed={lengths}
            onClick={() => {
              onLengths(!lengths);
              onInspect();
            }}
          >
            {lengths ? 'VALUES' : 'LENGTHS'}
          </Button>
        )}
        {resetAnchor ? (
          <Button
            type='button'
            variant='secondary'
            size='xs'
            className='justify-self-end'
            onClick={resetAnchor}
            aria-label='Release Stack anchor'
          >
            Reset Stack
          </Button>
        ) : (
          !(beforeBatch && reading) && <span className='grade-unit text-labelColor'>mm</span>
        )}
      </div>
      <div
        ref={scroll}
        data-wide-names={wideNames || undefined}
        className='grade-scroll min-h-0 overflow-auto overscroll-contain tabular-nums'
      >
        <div className='grade-cells grade-axis bg-pageBg text-labelColor'>
          <span>{scene.series.gridAxis === 'height' ? 'CM' : 'SIZE'}</span>
          <span>
            {lengths ? (
              '← ' + (baseArcs?.before.id ?? '')
            ) : detailed ? (
              base + ' · X'
            ) : (
              <>
                X<span className='grade-units'> → mm</span>
              </>
            )}
          </span>
          <span>
            {lengths ? (
              '→ ' + (baseArcs?.after.id ?? '')
            ) : detailed ? (
              base + ' · Y'
            ) : (
              <>
                Y<span className='grade-units'> ↑ mm</span>
              </>
            )}
          </span>
          {detailed && (
            <>
              <span>STEP X</span>
              <span>STEP Y</span>
              <span>SOURCE</span>
            </>
          )}
        </div>
        {sizes.map((size, i) => {
          if (!size)
            return (
              <div
                key={'missing:' + i}
                data-grade-gap={lane.labels[i]}
                className='grade-cells text-labelColor'
              >
                <span>{lane.labels[i]}</span>
                {Array.from({ length: detailed ? 5 : 2 }, (_, n) => (
                  <span key={n}>
                    <EmptyCell />
                  </span>
                ))}
              </div>
            );
          const link = links?.find((l) => l.size === size);
          const ref = gradeReference(scene.series, size, 'step');
          const from =
            !lengths && ref && size !== base && (mode === 'step' || detailed)
              ? lane.labels[sizes.indexOf(ref)]
              : undefined;
          const target = lane.labels[i];
          const label = from ? from + '→' + target : target;
          const stacked = from && label.length > 7;
          return (
            <div
              key={size}
              data-grade-current={size === active ? size : undefined}
              data-grade-break={
                stepBreaks(scene.series)?.includes(size) && sizes[0] !== size ? 'true' : undefined
              }
              className={'grade-cells ' + (size === active ? 'bg-pageBg' : '')}
              onMouseEnter={() => onHover(size)}
              onMouseLeave={() => onHover()}
            >
              <Button
                type='button'
                variant='surface'
                size='xs'
                disabled={disabled || !scene.rows.has(size)}
                aria-label={stacked ? label : undefined}
                aria-pressed={size === active}
                onClick={() => onSize(size)}
                title={
                  (label.length > 7 ? label + ' · ' : '') +
                  (stepBreaks(scene.series)?.includes(size) && sizes[0] !== size
                    ? 'Step break · '
                    : '') +
                  (inherited.get(size) ?? link?.source ?? 'No correspondence')
                }
                className='truncate grade-row-label'
              >
                <SizeSwatch color={view.color(size)} />
                <span className='grade-size-label'>
                  {stacked && <span className='text-micro text-labelColor'>from {from}</span>}
                  <span>{stacked ? target : label}</span>
                </span>
                {size === base ? (
                  <GradeIcon name='lock' size={13} />
                ) : locked.includes(size) ? (
                  <GradeIcon name='lock' size={13} />
                ) : inherited.has(size) ? (
                  inherited.get(size)?.startsWith('LOCAL') ? (
                    ' *'
                  ) : (
                    ' ↳'
                  )
                ) : link?.exception && link.ruleId ? (
                  ' *'
                ) : (
                  ''
                )}
              </Button>
              {lengths
                ? (['before', 'after'] as const).map((side) => measure({ size, side }))
                : columns.flatMap((column) =>
                    (['x', 'y'] as const).map((axis) => (
                      <div key={column + axis}>{cell(size, label, axis, column)}</div>
                    )),
                  )}
              {detailed && (
                <span
                  className='truncate text-labelColor'
                  title={inherited.get(size) ?? link?.source}
                >
                  {inherited.get(size) ??
                    (link?.ruleId
                      ? '#' + link.ruleId + (link.exception ? ' · local' : '')
                      : link?.source ?? (scene.rows.has(size) ? 'unmatched' : 'missing'))}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div
        className={
          resetAnchor || lengths || detailed || revision || currentLink?.ruleId || !selected
            ? 'px-2 py-1 text-labelColor'
            : 'sr-only'
        }
      >
        {resetAnchor && <strong className='text-textColor'>{selected} fixed by Stack · </strong>}
        {lengths
          ? 'Outline · Δ from ' + base
          : selected
            ? inherited.get(active) ?? currentLink?.source ?? 'Unmatched'
            : 'Select a point'}
        {!lengths &&
          currentLink?.ruleId &&
          (supplierRule ? ' · Original #' : ' · #') +
            currentLink.ruleId +
            (currentLink.exception ? ' · local' : '')}
        {!lengths && revision && (
          <span className='block truncate' title={revision.file + ' · ' + revision.digest}>
            Updated · {revision.file}
            {supplierRule && ' · File #' + supplierRule.incoming}
            {revision.fit ? ' · fit ' + revision.fit.mm.toFixed(4) + ' mm' : ''}
          </span>
        )}
        {!lengths &&
        selected &&
        gradeValue(scene.series, readings.values, active, 'step') &&
        active !== base
          ? ' · ' +
            gridLabel(scene.sheet, gradeReference(scene.series, active, 'step')) +
            ' → ' +
            gridLabel(scene.sheet, active)
          : ''}
      </div>
    </div>
  );
}

export function StackMenu({
  selected,
  second,
  onPoint,
  onGuide: setSecond,
  onStack,
  onPick,
}: {
  selected: string;
  second: string;
  onPoint: (id: string) => void;
  onGuide: (second: string) => void;
  onStack: (stack?: GradeStack) => void;
  onPick: (mode: 'anchor' | 'segment' | 'direction') => void;
}) {
  const { scene, stack, layers, active, cutLabels } = useContext(GradeDisplayContext)!;
  const ring = scene.rows.get(active)?.ring;
  const from = ring?.anchors.get(selected),
    to = ring?.anchors.get(second);
  const straight = !!(ring && from && to && straightSpan(ring, selected, second));
  const edgeName =
    straight && from && to
      ? cutLabels?.(active)?.segment([from, to]) ?? 'Straight edge'
      : 'Between points';
  return (
    <div className='grade-stack flex flex-wrap items-center gap-1 p-2'>
      <span>ANCHOR</span>
      {scene.points.length > 8 ? (
        <>
          <Select
            native
            className='max-w-32'
            value={selected}
            aria-label='Stack anchor'
            onChange={(e) => onPoint(e.target.value)}
          >
            {scene.points.map((id) => (
              <option key={id}>{id}</option>
            ))}
          </Select>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            aria-label='Pick anchor on canvas'
            disabled={layers.points !== 'pick'}
            onClick={() => onPick('anchor')}
          >
            Pick on canvas
          </Button>
        </>
      ) : (
        <div className='grade-options'>
          {scene.points.map((id) => (
            <Button
              type='button'
              key={id}
              size='xs'
              variant={id === selected ? 'main' : 'secondary'}
              onClick={() => onPoint(id)}
            >
              {id}
            </Button>
          ))}
        </div>
      )}
      <span>ALIGN TO {scene.sheet.base}</span>
      <div className='grade-options'>
        {(['x', 'y', 'xy'] as const).map((kind) => (
          <Button
            key={kind}
            type='button'
            size='xs'
            variant={stack?.kind === kind ? 'main' : 'secondary'}
            disabled={!selected}
            onClick={() => onStack({ kind, anchor: selected })}
          >
            <span aria-hidden>{kind === 'x' ? '↕' : kind === 'y' ? '↔' : ''}</span>{' '}
            {kind.toUpperCase()}
          </Button>
        ))}
        <Button
          type='button'
          size='xs'
          variant='secondary'
          aria-label={second ? 'ALIGN' : 'TWO POINTS'}
          disabled={!selected || (!second && layers.points !== 'pick') || second === selected}
          onClick={() =>
            second ? onStack({ kind: 'direction', anchor: selected, second }) : onPick('direction')
          }
        >
          {second ? 'ALIGN' : <span aria-label='TWO POINTS'>2 PTS</span>}
        </Button>
      </div>
      <span className='flex flex-wrap justify-between gap-x-2'>
        {from && to ? edgeName : 'DIRECTION · ' + selected + ' → …'}
        {from && to && (
          <span
            data-grade-stack-distance=''
            className='tabular-nums'
            title='Straight distance between points'
          >
            {dist(from, to).toFixed(2)} mm
          </span>
        )}
      </span>
      {scene.points.length > 8 ? (
        <Select
          native
          className='max-w-32'
          aria-label='Second point'
          value={second}
          onChange={(e) => setSecond(e.target.value)}
        >
          <option value=''>2ND POINT</option>
          {scene.points
            .filter((id) => id !== selected)
            .map((id) => (
              <option key={id}>{id}</option>
            ))}
        </Select>
      ) : (
        <div className='grade-options'>
          {scene.points.map((id) => (
            <Button
              type='button'
              size='xs'
              key={id}
              disabled={selected === id}
              variant={id === second ? 'main' : 'secondary'}
              aria-label={'Direction ' + id}
              onClick={() => setSecond(second === id ? '' : id)}
            >
              {id}
            </Button>
          ))}
        </div>
      )}
      <Button
        type='button'
        size='xs'
        variant='secondary'
        disabled={!selected || layers.points !== 'pick'}
        onClick={() => onPick('direction')}
      >
        PICK ON CANVAS
      </Button>
      <Button
        type='button'
        size='xs'
        variant='secondary'
        aria-pressed={
          stack?.kind === 'segment' && stack.anchor === selected && stack.second === second
        }
        disabled={
          !selected ||
          (!second
            ? layers.points !== 'pick'
            : !straight || !straightSpan(scene.base, selected, second))
        }
        onClick={() =>
          second ? onStack({ kind: 'segment', anchor: selected, second }) : onPick('segment')
        }
      >
        SEGMENT
      </Button>
      <span>PIECE</span>
      <div className='grade-options grade-stack-piece'>
        {(['left', 'center', 'right', 'top', 'bottom'] as const).map((kind) => (
          <Button
            type='button'
            size='xs'
            key={kind}
            variant={stack?.kind === kind ? 'main' : 'secondary'}
            onClick={() => onStack({ kind })}
          >
            {kind.toUpperCase()}
          </Button>
        ))}
      </div>
      <Button
        type='button'
        className='w-full'
        variant='secondary'
        size='xs'
        onClick={() => onStack()}
      >
        RESET STACK
      </Button>
    </div>
  );
}

export function SizeMenu({
  heights,
  onContours,
  onRevision,
  groupEditor,
  memberCount,
  memberIds,
  onBreak,
  onSeries,
  onSizeChange,
  onRebase,
  paired,
  onLock,
  onShow,
  onPreset,
  onStyle,
  canRestore,
  canEdit,
}: {
  onSeries: (order: string[], method: SeriesMethod, fill?: string) => void;
  heights: HeightActions;
  groupEditor: ReactNode;
  onRevision?: () => void;
  onContours: () => void;
  memberCount: number;
  memberIds: ReadonlySet<string>;
  onSizeChange: (size: string, replacement?: string) => void;
  onRebase: (size: string) => void;
  onBreak: (right: string) => void;
  paired: boolean;
  onLock: (size: string) => void;
  onShow: (size: string, show: boolean) => void;
  onPreset: (p?: GradePreset) => void;
  onStyle: (size: string, patch: { color?: string; opacity?: number }) => void;
  canRestore: boolean;
  canEdit: boolean;
}) {
  const view = useContext(GradeDisplayContext)!;
  const { scene, visible, active } = view;
  const { sizes, base, locked } = scene.sheet;
  const lane = gradeRun(scene.series, active);
  const primary = heightSizes(scene.sheet);
  const [order, setOrder] = useState(primary.join(' '));
  const [method, setMethod] = useState<SeriesMethod>('copy');
  const missing = primary.filter((s) => !scene.rows.has(s));
  const [target, setTarget] = useState('');
  const [operation, setOperation] = useState(
    scene.sheet.constant ? 'group' : heights.suggested ? 'heights' : 'series',
  );
  const adjacent = lane.keys.filter((s, i) => s && i && lane.keys[i - 1]);
  const [chosen, setBoundary] = useState('');
  const boundary = adjacent.includes(chosen) ? chosen : adjacent[0] ?? '';
  const [row, setRow] = useState(active !== base ? active : sizes.find((s) => s !== base) ?? '');
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  const removedLinks =
    scene.dependencies?.filter((d) =>
      [d.lead, d.follow].some((e) => e.size === row && memberIds.has(e.pieceId)),
    ) ?? [];
  const removedFacings =
    scene.facings?.filter((f) => memberIds.has(f.sourceId) && f.sourceSize === row).length ?? 0;
  const fill = missing.includes(target) ? target : '';
  const known = primary.filter((s) => s !== fill);
  const tokens = fill ? primary : order.trim().split(/[ ,]+/);
  const additions = tokens.filter((s) => s && !known.includes(s));
  function summary() {
    if (method === 'copy') return 'New sizes copy ' + base + '.';
    if (method === 'gap')
      return 'Leave blank · ' + (additions.join(', ') || 'add a size to the order');
    try {
      return seriesIntervals(tokens, known, method)
        .map(
          ({ left, right, size, fraction }) =>
            size +
            ' = ' +
            left +
            ' + ' +
            Number(fraction.toFixed(4)) +
            ' × (' +
            right +
            ' − ' +
            left +
            ')',
        )
        .join(' · ');
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }
  return (
    <div className='flex flex-col'>
      {scene.sheet.heightGrid && (
        <HeightCells
          key={scene.series.gridAxis + ':' + active}
          view={view}
          actions={heights}
          count={memberCount}
          edit={canEdit && !scene.sheet.constant}
        />
      )}
      {(!canEdit || operation !== 'group' || scene.sheet.constant) && (
        <>
          <span className='px-3 pt-3 text-labelColor'>VISIBLE SIZES</span>
          <div className='grade-presets grade-sizes'>
            {(['all', 'base + active', 'near', 'ends', 'solo'] as const).map((p) => (
              <Button
                type='button'
                size='xs'
                variant='secondary'
                key={p}
                aria-label={p.toUpperCase()}
                onClick={() => onPreset(p)}
              >
                {p === 'base + active' ? 'BASE + ACTIVE' : p.toUpperCase()}
              </Button>
            ))}
          </div>
          {lane.keys.filter(Boolean).map((s) => {
            const show = visible.includes(s);
            const has = scene.rows.has(s);
            return (
              <div key={s} className={strip + ' grade-size-option'} data-current={active === s}>
                <Button
                  type='button'
                  size='xs'
                  className='order-1 grow min-w-0'
                  aria-label={s}
                  variant='surface'
                  disabled={!has}
                  onClick={() => view.onSize(s)}
                >
                  <SizeSwatch color={view.color(s)} />
                  {gridLabel(scene.sheet, s)}
                  {s === base ? ' · BASE' : s === active ? ' · ACTIVE' : ''}
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant='surface'
                  disabled={!has || s === active}
                  aria-label={(show ? 'Hide ' : 'Show ') + s}
                  aria-pressed={show}
                  onClick={() => onShow(s, !show)}
                >
                  {!has ? <EmptyCell /> : <GradeIcon name={show ? 'eye' : 'hide'} />}
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant='surface'
                  className='order-2'
                  disabled={!canEdit || !has || s === base || !!scene.sheet.constant}
                  aria-label={
                    s === base ? 'Base ' + s : (locked.includes(s) ? 'Unlock ' : 'Lock ') + s
                  }
                  aria-pressed={locked.includes(s)}
                  onClick={() => onLock(s)}
                >
                  <GradeIcon name={s === base || locked.includes(s) ? 'lock' : 'open'} />
                </Button>
              </div>
            );
          })}
          <div className={strip}>
            {' '}
            <Button
              type='button'
              size='xs'
              variant='secondary'
              disabled={!canRestore}
              onClick={() => onPreset()}
            >
              RESTORE
            </Button>
          </div>
          <details className='group px-3 pb-2'>
            <summary className='flex min-h-11 cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden'>
              COLOR & OPACITY{' '}
              <ChevronDownIcon aria-hidden className='size-3 group-open:rotate-180' />
            </summary>
            {sizes.map((s) => (
              <div key={s} className={strip}>
                {gridLabel(scene.sheet, s)}{' '}
                <Input
                  type='color'
                  className='size-8'
                  aria-label={'Color ' + s}
                  value={
                    view.color(s).startsWith('var(')
                      ? getComputedStyle(document.documentElement)
                          .getPropertyValue('--color-highlightColor')
                          .trim()
                      : view.color(s)
                  }
                  onChange={(e) => onStyle(s, { color: e.target.value })}
                />
                <Input
                  type='range'
                  className='w-24'
                  aria-label={'Opacity ' + s}
                  min={10}
                  max={100}
                  value={Math.round(100 * view.opacity(s))}
                  onChange={(e) => onStyle(s, { opacity: Number(e.target.value) / 100 })}
                />
              </div>
            ))}
          </details>
        </>
      )}
      {canEdit && (
        <form
          className={
            'flex flex-wrap items-center gap-2 px-2 py-2 border-b border-hairline' +
            (heights.suggested && !scene.sheet.heightGrid ? ' order-first' : '')
          }
          onSubmit={(e) => {
            e.preventDefault();
            if (operation === 'group' || operation === 'heights') return;
            if (operation === 'series')
              onSeries(
                fill ? sizes : [...tokens, ...sizes.filter((s) => !primary.includes(s))],
                method,
                fill,
              );
            else if (operation === 'break') onBreak(boundary);
            else if (operation === 'base') onRebase(row);
            else if (operation === 'rename') onSizeChange(row, name.trim());
            else if (confirm) onSizeChange(row);
            else setConfirm(true);
          }}
        >
          {scene.sheet.group && (
            <span>
              {scene.sheet.group} · {memberCount} PCS {scene.sheet.constant ? '· FIXED' : ''}
            </span>
          )}
          {heights.suggested && !scene.sheet.heightGrid && (
            <b>
              {heights.suggested.size}/{heights.suggested.height}
            </b>
          )}
          <Select
            native
            aria-label='Series action'
            disabled={!!scene.sheet.constant}
            className='max-w-40'
            value={operation}
            onChange={(e) => {
              if (e.target.value === 'revision') return onRevision?.();
              if (e.target.value === 'contours') return onContours();
              setOperation(e.target.value);
              setName('');
              setConfirm(false);
            }}
          >
            <option value='series'>SIZE ORDER</option>
            <option value='heights'>SIZE × HEIGHT</option>
            <option value='contours'>IMPORT DXF SIZES</option>
            {onRevision && <option value='revision'>UPDATE FROM RUL</option>}
            <option value='group'>SIZE GROUP</option>
            <option value='break' disabled={!adjacent.length}>
              STEP BREAKS
            </option>
            <option value='base' disabled={sizes.length < 2}>
              CHANGE BASE
            </option>
            <option value='rename' disabled={sizes.length < 2}>
              RENAME
            </option>
            <option value='remove' disabled={sizes.length < 2}>
              REMOVE
            </option>
          </Select>
          {operation === 'heights' ? (
            <HeightSetup view={view} actions={heights} />
          ) : operation === 'group' ? (
            groupEditor
          ) : operation === 'break' ? (
            <>
              <Select
                native
                aria-label='Step boundary'
                value={boundary}
                onChange={(e) => setBoundary(e.target.value)}
              >
                {adjacent.map((s) => (
                  <option key={s} value={s}>
                    {gridLabel(scene.sheet, lane.keys[lane.keys.indexOf(s) - 1])} /{' '}
                    {gridLabel(scene.sheet, s)}
                    {stepBreaks(scene.series)?.includes(s) ? ' · BREAK' : ''}
                  </option>
                ))}
              </Select>
              <Button type='submit' size='xs' disabled={!boundary}>
                {stepBreaks(scene.series)?.includes(boundary) ? 'REMOVE BREAK' : 'ADD BREAK'}
              </Button>
              <span className='text-labelColor'>
                Stops OUTWARD and REPEAT here{paired ? ' on both linked pieces' : ''}. Explicit
                selections may cross.
              </span>
            </>
          ) : operation !== 'series' ? (
            <>
              <Select
                native
                aria-label='Size to change'
                className='max-w-40'
                value={row}
                onChange={(e) => {
                  setRow(e.target.value);
                  setConfirm(false);
                }}
              >
                {sizes
                  .filter((s) => s !== base)
                  .map((s) => (
                    <option key={s} value={s}>
                      {gridLabel(scene.sheet, s)}
                    </option>
                  ))}
              </Select>
              {operation === 'rename' && (
                <Input
                  aria-label='New size name'
                  placeholder='New size name'
                  className='max-w-40'
                  maxLength={16}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
              <span className='text-labelColor'>
                {scene.sheet.group ? 'WHOLE GROUP' : paired ? 'BOTH LINKED PIECES' : 'THIS PIECE'}
              </span>
              {confirm && (
                <span role='alert'>
                  Remove {row} and its point values?
                  {removedLinks.length > 0 &&
                    ' Remove ' + removedLinks.length + ' links. Other sizes keep their cuts.'}
                  {removedFacings > 0 &&
                    ' Detach ' + removedFacings + ' facing grades and keep their outlines.'}
                </span>
              )}
              {operation === 'base' && (
                <span className='text-labelColor'>
                  Zero {gridLabel(scene.sheet, base)} → {gridLabel(scene.sheet, row)}. Keep all
                  outlines.
                </span>
              )}
              <Button
                size='xs'
                type='submit'
                disabled={
                  !sizes.includes(row) ||
                  (operation === 'base' ? !scene.rows.has(row) : row === scene.sheet.projectSize) ||
                  locked.includes(row) ||
                  (operation === 'rename' && !name.trim())
                }
              >
                {locked.includes(row)
                  ? 'LOCKED'
                  : operation === 'base'
                    ? 'SET BASE'
                    : operation === 'rename'
                      ? 'RENAME'
                      : confirm
                        ? 'CONFIRM REMOVE'
                        : 'REMOVE'}
              </Button>
              {confirm && (
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  onClick={() => setConfirm(false)}
                >
                  CANCEL
                </Button>
              )}
            </>
          ) : (
            <>
              {missing.length > 0 && (
                <Select
                  native
                  aria-label='Size to fill'
                  value={fill}
                  className='max-w-40'
                  onChange={(e) => {
                    setTarget(e.target.value);
                    if (method === 'gap') setMethod('copy');
                  }}
                >
                  <option value=''>NEW SIZE</option>
                  {missing.map((s) => (
                    <option key={s} value={s}>
                      FILL {s}
                    </option>
                  ))}
                </Select>
              )}
              <Input
                aria-label='Size order including base'
                className='max-w-60'
                disabled={!!fill}
                value={fill ? primary.join(' ') : order}
                onChange={(e) => setOrder(e.target.value)}
              />
              <Select
                native
                value={method}
                aria-label='New size method'
                className='max-w-40'
                onChange={(e) => setMethod(e.target.value as SeriesMethod)}
              >
                <option value='copy'>COPY BASE</option>
                <option value='between'>BETWEEN</option>
                <option value='extend'>EXTEND STEP</option>
                {!fill && <option value='gap'>LEAVE BLANK</option>}
              </Select>
              <Button size='xs' type='submit'>
                {method === 'copy' ? 'SET SERIES' : 'APPLY SERIES'}
              </Button>
              <span className='text-labelColor' aria-live='polite'>
                {summary()}
              </span>
            </>
          )}
        </form>
      )}
    </div>
  );
}

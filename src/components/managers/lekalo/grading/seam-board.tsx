import { seamLayout, seamCamera } from './seam-layout';
import { useSeamCamera, type CameraMemory } from './seam-camera';
import { paperBox } from './fit-paper';
import { LineHints, linePress } from './line-hints';
import { offsetReadings, drawingCandidates, type DrawingReading } from './offset-readings';
import { BindingOverlay } from '../point-binding-tool';
import { memo, useMemo, useRef, type PointerEvent, type ReactNode } from 'react';
import { Button } from 'ui';
import { bboxOf, pathOf, project, pointAt, type Path } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSeam } from '../fixture';
import { line } from './artwork';
import { piecePreview, PiecePreview } from './piece-preview';
import './seam-board.css';

export { edgeTitle } from './fit-readings';
export const pieceTitle = (f: ShirtFixture, id: string) =>
  f.pieceDisplayNames.get(id) ?? f.panelLayout?.labels?.[id] ?? id;
export const seamTitle = (seam: ShirtSeam) =>
  seam.name.replace(/^R /, 'Right ').replace(/^L /, 'Left ');
export const millimetres = (n: number) => Number(n.toFixed(2)) + ' mm';
export function lengthResult(names: string[], a?: number, b?: number) {
  if (a === undefined || b === undefined) return 'Length unavailable';
  const difference = b - a;
  if (Math.abs(difference) < 0.005) return 'Both lengths match';
  return names[difference > 0 ? 1 : 0] + ' is longer by ' + millimetres(Math.abs(difference));
}
// A non-scaling dashed stroke travels a different distance as the SVG is
// resized. Clip in millimetres so that the ink always ends at the marker.
function walkedLine(samples: readonly ShirtPoint[], path: Path | null, fraction?: number) {
  if (fraction === undefined || fraction >= 1) return line(samples);
  if (!path || !(fraction > 0)) return '';
  const end = path.total * fraction;
  const n = path.cum.findIndex((s) => s >= end);
  return line([...path.pts.slice(0, n), pointAt(path, end)]);
}

export type EdgeRun = {
  pieceId: string;
  samples: readonly ShirtPoint[];
  fraction?: number;
  walk?: { label: string; selected?: number; mm: number };
};
export type BoardPin = {
  pieceId: string;
  point: ShirtPoint;
  label: string;
  hollow?: boolean;
  match?: boolean;
};
export type BoardSide = {
  runs: readonly EdgeRun[];
  length?: number;
  note?: ReactNode;
  controls?: ReactNode;
  pins?: BoardPin[];
  intakes?: { pieceId: string; samples: readonly ShirtPoint[]; mm: number }[];
  pick?: () => void;
  selected?: boolean;
  original?: readonly ShirtPoint[];
  compareDrawing?: ShirtFixture;
  notches?: { pieceId: string; point: ShirtPoint }[];
};
export type BoardMeasure = {
  lines?: ReadonlyMap<string, DrawingReading[]>;
  selected?: DrawingReading;
  highlight?: DrawingReading;
  choose?: (hits: DrawingReading[], x: number, y: number, gap: number) => void;
  inspect?: (id: string) => void;
  control: ReactNode;
  active: boolean;
  segments?: readonly { pieceId: string; points: readonly ShirtPoint[] }[];
  first?: { pieceId: string; point: ShirtPoint };
  pick?: (side: number, point: ShirtPoint, unit: number) => void;
};
type Props = {
  camera?: CameraMemory;
  inspection?: readonly EdgeRun[];
  measure?: BoardMeasure;
  edgeNames?: readonly string[];
  fixture: ShirtFixture;
  sides: BoardSide[];
  zoom: boolean;
  title: string;
  legend?: string;
  onPoint?: (
    side: number,
    run: EdgeRun,
    fraction: number,
    radius: number,
    phase: 'start' | 'drag' | 'end' | 'cancel',
  ) => void;
};
const Pattern = memo(PiecePreview);
export function sideTitle(f: ShirtFixture, runs: readonly Pick<EdgeRun, 'pieceId'>[]) {
  return [...new Set(runs.map((r) => pieceTitle(f, r.pieceId)))].join(' + ');
}
function SeamPiece({
  drawing,
  unit,
  place,
  stacked,
  inspection,
  measure,
  edgeNames,
  fixture,
  id,
  side,
  index,
  title,
  onPoint,
}: Omit<Props, 'sides' | 'legend' | 'zoom'> & {
  drawing: NonNullable<ReturnType<typeof piecePreview>>;
  unit: number;
  stacked: boolean;
  place: { x: number; y: number };
  id: string;
  side: BoardSide;
  index: number;
}) {
  const readings = useMemo(
    () =>
      measure?.lines?.get(id) ??
      (side.compareDrawing ? offsetReadings(side.compareDrawing, fixture, id) : []),
    [side.compareDrawing, fixture, id, measure?.lines],
  );
  const hover = measure?.highlight;
  const tracked = !hover && measure?.selected?.piece === id ? measure.selected : undefined;
  const edges = side.runs.filter((r) => r.pieceId === id);
  const inspected = inspection?.filter((run) => run.pieceId === id);
  const paths = edges.map((r) => pathOf(r.samples, false));
  const name = edgeNames?.[index] ?? pieceTitle(fixture, id);
  const drag = useRef<
    { id: number; pending?: ReturnType<typeof linePress>; offset?: ShirtPoint } | undefined
  >(undefined);
  const bound = bboxOf(drawing.cut);
  const w = bound.maxX - bound.minX,
    h = bound.maxY - bound.minY;
  function move(e: PointerEvent<SVGGElement>, phase: 'start' | 'drag' | 'end' | 'cancel') {
    if (
      !onPoint ||
      !e.isPrimary ||
      (phase === 'start' ? e.button !== 0 : drag.current?.id !== e.pointerId)
    )
      return;
    if (phase === 'start' && !(e.target as Element).closest('[data-seam-drag],[data-match-handle]'))
      return;
    const svg = e.currentTarget,
      matrix = svg.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    // A numbered handle may sit beside the seam. Keep its original grab
    // offset even if the handle moves back onto the line during the drag.
    let offset = drag.current?.offset;
    if (phase === 'start') {
      const handle = (e.target as Element).closest('[data-match-handle]');
      const pin = handle && pins?.[Number(handle.getAttribute('data-match-handle'))];
      offset = pin ? { x: p.x - pin.point.x, y: p.y + pin.point.y } : undefined;
    }
    if (offset) {
      p.x -= offset.x;
      p.y -= offset.y;
    }
    const scale = Math.hypot(matrix.a, matrix.b);
    const nearest = paths
      .flatMap((path, i) => {
        if (!path) return [];
        const { s, d } = project(path, { x: p.x, y: -p.y });
        return [{ i, d, fraction: s / path.total }];
      })
      .sort((a, b) => a.d - b.d)[0];
    if (!nearest || !scale) return;
    if (phase === 'start') {
      if (nearest.d * scale > 24) return;
      drag.current = { id: e.pointerId, pending: linePress(e), offset };
      svg.setPointerCapture(e.pointerId);
    }
    const pending = drag.current?.pending;
    if (phase === 'end' || phase === 'cancel') drag.current = undefined;
    if (pending) {
      if (!pending.intent || phase === 'cancel') return;
      if (drag.current) drag.current.pending = undefined;
      phase = 'start';
    }
    onPoint(index, edges[nearest.i], nearest.fraction, 10 / scale, phase);
  }
  const pins = side.pins?.filter((p) => p.pieceId === id);
  const intakes = side.intakes?.filter((p) => p.pieceId === id) ?? [];
  const walking = side.runs.some((run) => run.walk);
  const interval = walking
    ? side.runs.filter((run) => run.walk?.selected !== undefined)
    : side.runs;
  const first = interval[0],
    last = interval.at(-1);
  const start = first?.pieceId === id ? first.samples[0] : undefined;
  const end = last?.pieceId === id ? last.samples.at(-1) : undefined;
  return (
    <g
      transform={'translate(' + place.x + ' ' + place.y + ')'}
      role='img'
      aria-label={name + ' · ' + title}
      data-seam-piece={id}
      data-seam-frame={index}
      data-selected={side.selected}
      data-frame-key={index + ':' + id}
      className={measure?.pick ? 'cursor-crosshair' : side.pick ? 'cursor-pointer' : undefined}
      onClick={(event) => {
        if (measure?.pick) {
          const m = event.currentTarget.getScreenCTM();
          if (!m) return;
          const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(m.inverse());
          measure.pick(index, { x: p.x, y: -p.y }, 1 / Math.hypot(m.a, m.b));
          return;
        }
        if (!side.pick) return;
        const matrix = event.currentTarget.getScreenCTM();
        // The first tap on the opposite piece still chooses the moving side.
        if (side.selected && measure?.inspect && matrix && event.detail && readings.length) {
          const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
          const point = { x: p.x, y: -p.y };
          const scale = Math.hypot(matrix.a, matrix.b);
          const hits = drawingCandidates(
            readings,
            point,
            1 / scale,
            window.matchMedia('(pointer:coarse)').matches ? 14 : 6,
          );
          if (hits.length && !paths.some((path) => path && project(path, point).d * scale < 2)) {
            if (hits.length > 1) {
              const { clientX: x, clientY: y } = event;
              const sign = x > window.innerWidth / 2 ? -1 : 1;
              // Keep the entire highlighted edge visible whenever possible.
              let gap = 12;
              for (const mark of hits) {
                for (const q of mark.points) {
                  const sx = q.x * matrix.a - q.y * matrix.c + matrix.e;
                  gap = Math.max(gap, (sx - x) * sign);
                }
              }
              return measure.choose?.(
                hits,
                x,
                y,
                Math.min(gap + 12, Math.max(x, window.innerWidth - x) - 252),
              );
            }
            return measure.inspect(hits[0].id);
          }
        }

        side.pick();
      }}
      onPointerDown={(e) => move(e, 'start')}
      onPointerMove={(e) => move(e, 'drag')}
      onPointerUp={(e) => move(e, 'end')}
      onPointerCancel={(e) => move(e, 'cancel')}
    >
      <rect
        x={bound.minX - 9 * unit}
        y={-bound.maxY - 9 * unit}
        width={w + 18 * unit}
        height={h + 18 * unit}
        fill='transparent'
      />
      <Pattern drawing={drawing} />
      {!hover && (
        <LineHints
          owner={name + ' · ' + fixture.projection.sizeToken}
          lines={[
            ...readings,
            ...intakes.map((r) => ({
              label: 'Pleat intake',
              points: r.samples,
              lengthMm: r.mm,
              priority: 5,
            })),
            ...edges.map((r) => ({
              label: r.walk?.label ?? title,
              points: r.samples,
              lengthMm: r.walk?.mm,
              priority: 3,
            })),
            ...(side.original ? [{ label: 'Before', points: side.original, priority: 1 }] : []),
            ...(measure?.segments ?? [])
              .filter((s) => s.pieceId === id)
              .map((s) => ({ label: 'Measurement', points: s.points, priority: 4 })),
          ]}
        />
      )}
      {side.original && (
        <polyline
          data-original-edge=''
          points={line(side.original)}
          className='stroke-textColor'
          fill='none'
          strokeDasharray='4 3'
          vectorEffect='non-scaling-stroke'
        />
      )}
      {edges.map(({ samples, fraction, walk }, i) => (
        <g key={i}>
          <polyline
            points={line(samples)}
            fill='none'
            data-walk-section-line={walk?.selected}
            strokeWidth={!walk ? 10 : walk.selected !== undefined ? 3 : 1.5}
            strokeLinecap='round'
            className='stroke-highlightColor'
            opacity={!walk ? 0.14 : walk.selected !== undefined ? 0.65 : 0.18}
            vectorEffect='non-scaling-stroke'
          />
          <polyline
            data-sewn-run=''
            points={walkedLine(samples, paths[i], fraction)}
            fill='none'
            strokeWidth={!walk ? 3 : walk.selected !== undefined ? 4 : 1.5}
            opacity={walk && walk.selected === undefined ? 0.3 : 1}
            strokeLinecap='round'
            strokeLinejoin='round'
            className='stroke-highlightColor'
            vectorEffect='non-scaling-stroke'
          />
          {onPoint && (
            <polyline
              points={line(samples)}
              fill='none'
              stroke='transparent'
              data-seam-drag=''
              strokeWidth={44}
              strokeLinecap='round'
              vectorEffect='non-scaling-stroke'
              className='cursor-crosshair touch-none'
            />
          )}
        </g>
      ))}
      {intakes.map((intake, i) => (
        <polyline
          key={i}
          data-pleat-intake=''
          points={line(intake.samples)}
          className='stroke-textColor'
          fill='none'
          strokeWidth={3}
          strokeDasharray='3 2'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      ))}
      {inspected?.map((run, i) => (
        <polyline
          key={i}
          data-review-edge=''
          points={line(run.samples)}
          fill='none'
          strokeWidth={4}
          strokeLinecap='round'
          strokeLinejoin='round'
          vectorEffect='non-scaling-stroke'
          className='stroke-highlightColor'
          pointerEvents='none'
        />
      ))}
      {[start, end].map(
        (p, i) =>
          p && (
            <circle
              pointerEvents='none'
              key={i}
              data-walk-endpoint={walking ? i : undefined}
              cx={p.x}
              cy={-p.y}
              r={unit * 3.5}
              strokeWidth={1.5}
              className={
                i
                  ? 'stroke-highlightColor fill-bgColor'
                  : 'stroke-highlightColor fill-highlightColor'
              }
              vectorEffect='non-scaling-stroke'
            />
          ),
      )}
      {side.notches?.map(
        (mark, i) =>
          mark.pieceId === id && (
            <circle
              key={i}
              data-seam-notch=''
              cx={mark.point.x}
              cy={-mark.point.y}
              r={unit * 5}
              className='fill-error stroke-bgColor'
              strokeWidth={1}
              vectorEffect='non-scaling-stroke'
            />
          ),
      )}
      {measure?.segments?.map(
        (part, i) =>
          part.pieceId === id &&
          part.points.length > 1 && (
            <g key={i} pointerEvents='none' data-live-line={id}>
              <polyline
                points={line(part.points)}
                fill='none'
                strokeWidth={4}
                className='stroke-bgColor'
                vectorEffect='non-scaling-stroke'
              />
              <polyline
                points={line(part.points)}
                fill='none'
                strokeWidth={1.75}
                className='stroke-textColor'
                vectorEffect='non-scaling-stroke'
              />
              {[part.points[0], part.points.at(-1)!].map((point, k) => (
                <circle
                  key={k}
                  cx={point.x}
                  cy={-point.y}
                  r={unit * 3.5}
                  className='fill-textColor stroke-bgColor'
                  strokeWidth={1.25}
                  vectorEffect='non-scaling-stroke'
                />
              ))}
            </g>
          ),
      )}
      {measure?.first?.pieceId === id && (
        <circle
          data-measure-start=''
          cx={measure.first.point.x}
          cy={-measure.first.point.y}
          r={unit * 5}
          className='fill-textColor stroke-bgColor'
          strokeWidth={2}
          vectorEffect='non-scaling-stroke'
        />
      )}
      {pins?.map((pin, i) => {
        const r = unit * 11;
        // The marker used to cover both ends of a short walked interval.
        if (walking && pin.label === '•')
          return (
            <g
              key={i}
              transform={'translate(' + pin.point.x + ' ' + -pin.point.y + ')'}
              pointerEvents='none'
              data-seam-pin={pin.label}
              fill='none'
            >
              <circle
                r={r}
                className='stroke-bgColor'
                strokeWidth={5}
                vectorEffect='non-scaling-stroke'
              />
              <circle
                r={r}
                className='stroke-highlightColor'
                strokeWidth={2}
                vectorEffect='non-scaling-stroke'
              />
              <circle r={unit * 2} className='fill-highlightColor' />
            </g>
          );
        const close =
          pin.match &&
          [start, end].find(
            (q) => q && Math.hypot(pin.point.x - q.x, pin.point.y - q.y) < unit * 19,
          );
        // Pull the number in towards the drawing, leaving the endpoint and
        // the actual station visible even a few millimetres apart.
        const nx = close ? pin.point.y - close.y : 0;
        const ny = close ? pin.point.x - close.x : 0;
        const toward =
          nx * (bound.minX + w / 2 - pin.point.x) + ny * (pin.point.y - bound.minY - h / 2);
        const factor = ((toward < 0 ? -1 : 1) * 25 * unit) / (Math.hypot(nx, ny) || 1);
        const dx = nx * factor;
        const dy = ny * factor;
        return (
          <g
            key={i}
            transform={'translate(' + pin.point.x + ' ' + -pin.point.y + ')'}
            pointerEvents='none'
            data-seam-pin={pin.label}
          >
            {close && (
              <g className='stroke-highlightColor'>
                <line x2={dx} y2={dy} strokeWidth={1.5} vectorEffect='non-scaling-stroke' />
                <circle
                  r={unit * 2.5}
                  className='fill-bgColor'
                  strokeWidth={1.5}
                  vectorEffect='non-scaling-stroke'
                />
              </g>
            )}
            <g
              transform={'translate(' + dx + ' ' + dy + ')'}
              data-match-offset={close ? '' : undefined}
            >
              {close && onPoint && (
                <circle
                  r={r * 2}
                  fill='transparent'
                  pointerEvents='all'
                  className='cursor-grab touch-none'
                  data-match-handle={i}
                />
              )}
              <circle
                r={r}
                className='stroke-bgColor'
                strokeWidth={5}
                vectorEffect='non-scaling-stroke'
              />
              <circle
                r={r}
                className={
                  pin.hollow
                    ? 'fill-bgColor stroke-highlightColor'
                    : 'fill-highlightColor stroke-highlightColor'
                }
                strokeWidth={1.5}
                vectorEffect='non-scaling-stroke'
              />
              <text
                y={r * 0.37}
                textAnchor='middle'
                fontWeight='bold'
                fontSize={r * 1.1}
                className={pin.hollow ? 'fill-highlightColor' : 'fill-bgColor'}
              >
                {pin.label}
              </text>
            </g>
          </g>
        );
      })}
      {hover?.piece === id && (
        <polyline
          data-drawing-candidate={hover.id}
          points={line(hover.ring ? [...hover.points, hover.points[0]] : hover.points)}
          className='stroke-highlightColor'
          fill='none'
          strokeWidth={3}
          strokeLinejoin='round'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
      {tracked && (
        <g data-tracked-mark={tracked.id} pointerEvents='none' fill='none'>
          {tracked.change !== undefined && tracked.change !== 'Unchanged' && (
            <polyline
              data-mark-before=''
              points={line(tracked.previous)}
              stroke='var(--color-textColor)'
              strokeDasharray='4 3'
              vectorEffect='non-scaling-stroke'
            />
          )}
          <polyline
            points={line(tracked.ring ? [...tracked.points, tracked.points[0]] : tracked.points)}
            stroke='var(--color-highlightColor)'
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
          />
          {tracked.links.length === 1 && <AnchorDistance reading={tracked} unit={unit} />}
          {tracked.links.map(
            ({ geometry, binding }) =>
              geometry && (
                <BindingOverlay
                  key={binding.index}
                  markId={tracked.id}
                  geometry={geometry}
                  unit={unit}
                  measureFromEnd={
                    tracked.links.length === 1 && !geometry.level ? !!binding.fromEnd : undefined
                  }
                  center={fixture.pieces.find((p) => p.pieceId === id)?.sourceCenterMm}
                />
              ),
          )}
        </g>
      )}
      {stacked && (
        <text
          pointerEvents='none'
          textAnchor='middle'
          x={bound.minX + w / 2}
          y={-bound.minY + 17 * unit}
          fontSize={unit * 12}
          fill='currentColor'
        >
          {name}
        </text>
      )}
    </g>
  );
}

function SeamReading({
  side,
  id,
  name,
  order,
  shift,
  measuring,
}: {
  side: BoardSide;
  id: string;
  name: string;
  order: number;
  shift?: number;
  measuring: boolean;
}) {
  const walking = side.runs.some((run) => run.walk);
  const local = side.runs.filter((run) => run.pieceId === id && run.walk?.selected !== undefined);
  const caption = walking
    ? local.length
      ? local.reduce((sum, run) => sum + run.walk!.mm, 0).toFixed(2) + ' mm'
      : undefined
    : side.length !== undefined
      ? millimetres(side.length)
      : undefined;
  return (
    <figure
      className='seam-panel relative'
      data-seam-reading={id}
      data-selected={side.selected}
      style={{ order, left: shift }}
    >
      <figcaption>
        {side.pick && !measuring ? (
          <Button
            type='button'
            variant='surface'
            size='sm'
            aria-pressed={side.selected}
            aria-label={'Move ' + name}
            onClick={side.pick}
          >
            <strong>{name}</strong>
          </Button>
        ) : (
          <strong>{name}</strong>
        )}
        {caption && <b className='text-highlightColor'>{caption}</b>}
        {side.note && <small>{side.note}</small>}
        {side.controls}
      </figcaption>
    </figure>
  );
}

function AnchorDistance({ reading, unit }: { reading: DrawingReading; unit: number }) {
  const link = reading.links[0];
  if (!link?.geometry || link.geometry.level || link.binding.direction) return null;
  const { base, target } = link.geometry;
  const dx = target.x - base.x,
    dy = target.y - base.y;
  const label = millimetres(Math.abs(link.binding.offsetMm));
  const horizontal = Math.abs(dx) > Math.abs(dy);
  if (Math.abs(horizontal ? dx : dy) < (horizontal ? label.length * 7 + 4 : 26) * unit) return null;
  return (
    <text
      data-anchor-distance=''
      x={(base.x + target.x) / 2 + (horizontal ? 0 : 10 * unit)}
      y={-(base.y + target.y) / 2 - (horizontal ? 9 * unit : 0)}
      fill='var(--color-highlightColor)'
      stroke='var(--color-bgColor)'
      strokeWidth={4 * unit}
      textAnchor={horizontal ? 'middle' : 'start'}
      fontSize={12 * unit}
      paintOrder='stroke'
    >
      {label}
    </text>
  );
}

export function SeamPaper({
  camera,
  parts,
  zoom = false,
  marked = false,
  title,
  identity,
  children,
  readings,
}: {
  parts: Parameters<typeof seamLayout>[0];
  camera?: CameraMemory;
  zoom?: boolean;
  marked?: boolean;
  title: string;
  identity: string;
  children: (layout: ReturnType<typeof seamLayout>, unit: number) => ReactNode;
  readings?: (index: number, order: number, shift?: number) => ReactNode;
}) {
  const { ref, size, view, reset } = useSeamCamera(JSON.stringify([identity, title, zoom]), camera);
  const layout = seamLayout(parts, size.height > size.width, { ...size, marked });
  const { frame, unit } = seamCamera(layout, size.width, size.height, zoom, marked);
  const aligned = layout.placed.length === 2 && !layout.vertical;
  return (
    <>
      <div className='relative min-h-24 flex-1'>
        <svg
          ref={ref}
          className={
            'absolute inset-0 w-full h-full overflow-hidden ' +
            (view.zoom > 1 ? 'touch-none' : 'touch-pan-y')
          }
          viewBox={paperBox(frame, view)}
          data-seam-paper=''
          data-pattern-zoom={view.zoom}
          aria-label={title}
        >
          {children(layout, unit / view.zoom)}
        </svg>
        {view.zoom > 1 && (
          <Button
            type='button'
            size='sm'
            variant='surface'
            className='absolute right-2 bottom-2 bg-bgColor'
            aria-label='Fit seam view'
            onClick={reset}
          >
            {Math.round(view.zoom * 100)}%
          </Button>
        )}
      </div>
      {readings && (
        <div className='seam-readings' data-aligned={aligned ? '' : undefined}>
          {layout.placed.map(({ index, order, x }) => {
            const { outline } = parts[index];
            const midpoint = x + (outline.minX + outline.maxX) / 2;
            const shift = (midpoint - frame.x) / unit + size.width * (order ? -0.25 : 0.25);
            const limit = Math.max(0, size.width / 4 - 136);
            return readings(
              index,
              order,
              aligned && !zoom ? Math.max(-limit, Math.min(limit, shift)) : undefined,
            );
          })}
        </div>
      )}
    </>
  );
}

export function SeamBoard({ sides, legend = 'Selected seam', zoom, ...props }: Props) {
  const { fixture, edgeNames, measure } = props;
  const ids = sides.map((side) => [...new Set(side.runs.map((r) => r.pieceId))]);
  const key = JSON.stringify(ids);
  const drawings = useMemo(() => {
    const groups = JSON.parse(key) as string[][];
    return new Map(groups.flat().map((id) => [id, piecePreview(fixture, id)]));
  }, [fixture, key]);
  const parts = sides.flatMap((source, index) =>
    ids[index].map((id, part) => {
      const drawing = drawings.get(id);
      const side = source.runs[0]?.walk
        ? {
            ...source,
            note: source.pins?.some((pin) => pin.pieceId === id) ? source.note : undefined,
          }
        : part
          ? { ...source, length: undefined, note: undefined }
          : source;
      const name = edgeNames?.[index] ?? pieceTitle(fixture, id);
      const samples = side.runs.filter((r) => r.pieceId === id).flatMap((r) => r.samples);
      const outline = bboxOf(drawing?.cut ?? samples);
      const seam = samples.length ? bboxOf(samples) : outline;
      return { drawing, name, side, id, index, outline, seam };
    }),
  );
  if (!parts.length || parts.some((part) => !part.drawing))
    return <div role='status'>{parts.find((p) => !p.drawing)?.name} · Outline unavailable</div>;
  return (
    <div className='seam-board'>
      <div className='seam-plots'>
        <SeamPaper
          camera={props.camera}
          parts={parts}
          title={props.title}
          identity={key}
          zoom={zoom}
          marked={!!measure?.lines?.size}
          readings={(i, order, shift) => {
            const { id, name, side, index } = parts[i];
            return (
              <SeamReading
                key={index + ':' + id}
                id={id}
                name={name}
                side={side}
                measuring={!!measure?.pick}
                order={order}
                shift={shift}
              />
            );
          }}
        >
          {(layout, unit) =>
            parts.map(({ drawing, id, side, index }, i) => (
              <SeamPiece
                {...props}
                key={index + ':' + id}
                id={id}
                side={side}
                index={index}
                drawing={drawing!}
                place={layout.placed[i]}
                stacked={layout.vertical}
                unit={unit}
              />
            ))
          }
        </SeamPaper>
      </div>
      <div className='seam-key'>
        {props.measure?.control}
        {!props.measure?.active && (
          <>
            <span>
              <i className='border-highlightColor border-t-2' />
              {legend}
            </span>
            {sides.some((s) => s.intakes?.length) && (
              <span>
                <i className='border-t-2 border-dashed border-textColor' />
                Pleat intake
              </span>
            )}
            {sides.some((s) => s.original) && (
              <span>
                <i className='border-t border-dashed border-textColor' />
                Before
              </span>
            )}
            <span>
              <i className='border-textColor border-t' />
              Cut
            </span>
            <span>
              <i className='border-t border-dashed' />
              Stitching
            </span>
            <span>
              <i className='border-t-2 border-error rotate-60' />
              Notch
            </span>
          </>
        )}
      </div>
    </div>
  );
}
export function ZoomSeam({ zoom, toggle }: { zoom: boolean; toggle: () => void }) {
  return (
    <Button
      type='button'
      variant='surface'
      size='sm'
      aria-pressed={zoom}
      onClick={toggle}
      className='inline-flex gap-1 items-center'
    >
      <svg
        width={16}
        height={16}
        viewBox='0 0 20 20'
        aria-hidden
        fill='none'
        stroke='currentColor'
        strokeWidth='1.5'
      >
        <circle cx='8' cy='8' r='6' />
        <path d='M12 12L18 18M5 8H11' />
        {!zoom && <path d='M8 5V11' />}
      </svg>
      {zoom ? 'Whole pieces' : 'Zoom seam'}
    </Button>
  );
}

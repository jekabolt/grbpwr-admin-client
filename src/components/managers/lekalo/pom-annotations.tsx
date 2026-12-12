import { useEffect, useRef } from 'react';
import { isCalloutKey } from './callouts';
import { MeasurementPointHandle } from './measurement-point-handle';
import type { PomSurfaceReading } from './pom-surface';
import type { ShirtSurfacePoint } from './surface-measurements';
import type { ShirtPoint } from './fixture';
import type { ShirtPom } from './points-of-measure';

const ink = 'var(--color-textColor)';
const paper = 'var(--color-bgColor)';
const accent = 'var(--color-highlightColor)';
const markerWidth = (code: string) => Math.max(28, code.length * 8 + 14);

function patternMarkerAnchor(points: readonly ShirtPoint[]): ShirtPoint {
  const a = points[Math.floor((points.length - 1) / 2)];
  const b = points[Math.floor(points.length / 2)];
  return { x: (a.x + b.x) / 2, y: -(a.y + b.y) / 2 };
}

export function layoutPatternPomMarks<T extends { pom: ShirtPom; points: readonly ShirtPoint[] }>(
  entries: readonly T[],
  unit: number,
  selected?: string,
) {
  const occupied: { x: number; y: number; halfWidth: number }[] = [];
  return [...entries].sort((a, b) => Number(b.pom.id === selected) - Number(a.pom.id === selected))
    .map((entry) => {
      const base = patternMarkerAnchor(entry.points);
      const halfWidth = markerWidth(entry.pom.code) / 2 + 3;
      const step = halfWidth + 18;
      const origin = isCalloutKey(entry.pom.id) ? { x: 23, y: -19 } : { x: 0, y: 0 };
      const candidates = [
        origin, { x: step, y: 0 }, { x: 0, y: 35 }, { x: -step, y: 0 }, { x: 0, y: -35 },
        { x: step, y: 35 }, { x: -step, y: 35 }, { x: step, y: -35 }, { x: -step, y: -35 },
      ];
      const offset = candidates.find(({ x, y }) => occupied.every((prior) =>
        Math.abs(prior.x - (base.x / unit + x)) >= prior.halfWidth + halfWidth + 2 ||
        Math.abs(prior.y - (base.y / unit + y)) >= 34,
      )) ?? origin;
      occupied.push({ x: base.x / unit + offset.x, y: base.y / unit + offset.y, halfWidth });
      return { ...entry, offset };
    }).reverse();
}

export function PatternPomMark({
  pom,
  points,
  unit,
  offset,
  layer,
  selected,
  quiet,
  value,
  onSelect,
  onMove,
  onMoveEndpoint,
}: {
  pom: ShirtPom;
  points: readonly ShirtPoint[];
  unit: number;
  offset: ShirtPoint;
  layer: 'paths' | 'labels';
  selected: boolean;
  quiet?: boolean;
  value?: string;
  onSelect: () => void;
  onMove?: (delta: ShirtPoint | undefined, commit: boolean) => void;
  onMoveEndpoint?: (end: 'a' | 'b', point: ShirtPoint | undefined, commit: boolean) => void;
}) {
  const drag = useRef<{ id: number; inverse: DOMMatrix; start: DOMPoint; moved: boolean }>(undefined);
  const suppressClick = useRef(false);
  const callout = isCalloutKey(pom.id);
  const anchor = patternMarkerAnchor(points);
  const path = points.map(({ x, y }) => `${x},${-y}`).join(' ');
  const halfWidth = markerWidth(pom.code) / 2;
  const note = callout ? undefined : value;
  return (
    <g
      data-pom-on-piece={layer === 'labels' ? pom.id : undefined}
      data-pom-path-on-piece={layer === 'paths' ? pom.id : undefined}
      data-annotation-kind={layer === 'labels' ? (callout ? 'callout' : 'measurement') : undefined}
      fill='none'
      className={selected && onMove ? 'touch-none cursor-grab active:cursor-grabbing' : 'touch-none cursor-pointer'}
      onPointerDown={(event) => {
        event.stopPropagation();
        suppressClick.current = false;
        if (!selected || !onMove || event.button !== 0 || !event.isPrimary) return;
        const matrix = event.currentTarget.getScreenCTM();
        if (!matrix) return;
        const inverse = matrix.inverse();
        drag.current = { id: event.pointerId, inverse, start: new DOMPoint(event.clientX, event.clientY), moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const gesture = drag.current;
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx = event.clientX - gesture.start.x, dy = event.clientY - gesture.start.y;
        if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
        gesture.moved = true;
        const start = gesture.start.matrixTransform(gesture.inverse);
        const end = new DOMPoint(event.clientX, event.clientY).matrixTransform(gesture.inverse);
        onMove?.({ x: end.x - start.x, y: start.y - end.y }, false);
      }}
      onPointerUp={(event) => {
        const gesture = drag.current;
        if (!gesture || gesture.id !== event.pointerId) return;
        drag.current = undefined;
        if (!gesture.moved) return;
        suppressClick.current = true;
        const start = gesture.start.matrixTransform(gesture.inverse);
        const end = new DOMPoint(event.clientX, event.clientY).matrixTransform(gesture.inverse);
        onMove?.({ x: end.x - start.x, y: start.y - end.y }, true);
      }}
      onLostPointerCapture={() => {
        if (drag.current?.moved) onMove?.(undefined, false);
        drag.current = undefined;
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (!suppressClick.current) onSelect();
      }}
    >
      {layer === 'paths' && points.length > 1 && (
        <>
          <polyline
            points={path}
            stroke={paper}
            strokeWidth={selected ? 6 : 4.5}
            strokeLinecap='round'
            strokeLinejoin='round'
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
          <polyline
            points={path}
            stroke={accent}
            strokeOpacity={quiet ? 0.5 : 1}
            strokeWidth={selected ? 3.2 : 1.8}
            strokeLinecap='round'
            strokeLinejoin='round'
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
          <polyline data-pom-route-hit='' points={path} stroke='transparent' strokeWidth={12}
            vectorEffect='non-scaling-stroke' pointerEvents='stroke' />
        </>
      )}
      {layer === 'paths' && (points.length > 1 ? [points[0], points.at(-1)!] : points).map((point, index) => (
        onMoveEndpoint ? (
          <MeasurementPointHandle
            key={index}
            point={point}
            unit={unit}
            label={`${pom.name} · ${index ? 'End' : 'Start'} point`}
            onMove={(target, commit) => onMoveEndpoint(index ? 'b' : 'a', target, commit)}
          />
        ) : (
          <circle
            key={index}
            cx={point.x}
            cy={-point.y}
            r={(selected ? 3.6 : 2.7) * unit}
            stroke='white'
            strokeWidth={selected ? 2.3 : 1.6}
            fill={accent}
            vectorEffect='non-scaling-stroke'
            pointerEvents='all'
          />
        )
      ))}
      {layer === 'labels' && <g transform={`translate(${anchor.x} ${anchor.y}) scale(${unit})`}>
        {(offset.x || offset.y) ? (
          <path
            d={`M0 0 L${offset.x} ${offset.y}`}
            stroke={accent}
            strokeWidth={selected ? 2.6 : 1.7}
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        ) : null}
        <g
          transform={`translate(${offset.x} ${offset.y})`}
          aria-label={`${pom.code} · ${pom.name}`}
          aria-pressed={selected}
          role='button'
          className={`touch-none outline-none focus-visible:[&>rect]:stroke-[3] ${selected && onMove ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
          tabIndex={0}
          onKeyDown={(event) => {
            const arrows: Record<string, ShirtPoint> = {
              ArrowUp: { x: 0, y: 1 }, ArrowDown: { x: 0, y: -1 },
              ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
            };
            const direction = selected && onMove && arrows[event.key];
            if (direction) {
              event.stopPropagation();
              event.preventDefault();
              const step = event.shiftKey ? 10 : 2;
              onMove({ x: direction.x * step, y: direction.y * step }, true);
              return;
            }
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.stopPropagation();
            event.preventDefault();
            onSelect();
          }}
        >
          <title>{selected && onMove ? `${pom.name} · Drag or use arrow keys to move` : pom.name}</title>
          <rect x={-halfWidth - 2} y={-16} width={2 * halfWidth + 4} height={32}
            rx={callout ? 4 : 16} fill={selected ? accent : 'white'} />
          <rect x={-halfWidth} y={-14} width={2 * halfWidth} height={28}
            rx={callout ? 3 : 14} fill={selected ? accent : 'white'}
            stroke={selected ? 'white' : accent} strokeWidth={2}
            vectorEffect='non-scaling-stroke' />
          <text
            aria-hidden='true'
            y={0.5}
            textAnchor='middle'
            dominantBaseline='central'
            fontSize={12}
            fill={selected ? 'white' : accent}
            className='font-bold'
            pointerEvents='none'
          >
            {pom.code}
          </text>
        </g>
        {selected && note && (
          <g
            aria-hidden='true'
            pointerEvents='none'
            transform={`translate(${offset.x} ${offset.y - 29})`}
          >
            <rect
              x={-note.length * 3.25 - 6}
              y={-10}
              width={note.length * 6.5 + 12}
              height={20}
              rx={3}
              fill={ink}
              stroke={paper}
              vectorEffect='non-scaling-stroke'
            />
            <text y={0.5} textAnchor='middle' dominantBaseline='central' fontSize={11} fill={paper}>
              {note}
            </text>
          </g>
        )}
      </g>}
    </g>
  );
}

export type ProjectPom = (point: ShirtSurfacePoint) => readonly [number, number] | undefined;
export type PomSurfaceMark = {
  pom: Pick<ShirtPom, 'id' | 'name' | 'code'>;
  reading: PomSurfaceReading;
};

type PointOnScreen = readonly [number, number];
export type PomSurfaceEndpoint = Readonly<{
  id: string;
  label: string;
  world: ShirtSurfacePoint;
}>;
type ProjectedMark = { d: string; leader: string; ends: string; at?: PointOnScreen; hiddenSide?: boolean };

export function positionSurfaceMarks(
  overlay: HTMLDivElement | null,
  marks: ReadonlyMap<string, PomSurfaceMark>,
  project: ProjectPom,
  viewport: DOMRect,
  selected?: string,
  isOccluded?: (point: ShirtSurfacePoint) => boolean,
  preview?: readonly ShirtSurfacePoint[],
  endpoints: readonly PomSurfaceEndpoint[] = [],
) {
  const parent = overlay?.parentElement?.getBoundingClientRect();
  if (!overlay || !parent) return;
  const { width, height } = viewport;
  overlay.style.left = `${viewport.left - parent.left}px`;
  overlay.style.top = `${viewport.top - parent.top}px`;
  overlay.style.width = `${width}px`;
  overlay.style.height = `${height}px`;
  if (width <= 0 || height <= 0) return;

  if (preview) {
    const points = preview.map(project);
    const path = points.every((point) => point)
      ? points.map((point, index) => (index ? 'L' : 'M') + point!.join(' ')).join('')
      : '';
    for (const guide of Array.from(overlay.querySelectorAll('[data-pom-torso-preview]'))) guide.setAttribute('d', path);
  }

  const endpointPositions = new Map(endpoints.flatMap(({ id, world }) => {
    const point = project(world);
    return point?.every((value) => value >= 0 && value <= 100) && !isOccluded?.(world)
      ? [[id, point] as const]
      : [];
  }));
  for (const handle of Array.from(overlay.querySelectorAll<HTMLButtonElement>('[data-pom-surface-endpoint]'))) {
    const point = endpointPositions.get(handle.dataset.pomSurfaceEndpoint!);
    handle.style.visibility = point ? 'visible' : 'hidden';
    if (point) {
      handle.style.left = `${point[0]}%`;
      handle.style.top = `${point[1]}%`;
    }
  }

  const projected = new Map<string, ProjectedMark>();
  const occupied: { x: number; y: number; halfWidth: number }[] = [];
  const visible = Array.from(overlay.querySelectorAll<HTMLElement>('[data-pom-projected]'));
  visible.sort((a, b) => Number(b.dataset.pomProjected === selected) - Number(a.dataset.pomProjected === selected));
  for (const element of visible) {
    const id = element.dataset.pomProjected!;
    const mark = marks.get(id);
    const source = mark?.reading.paths[0];
    const center = source?.[Math.floor((source.length - 1) / 2)];
    const other = source?.[Math.floor(source.length / 2)];
    const world: ShirtSurfacePoint | undefined = center && other && [
      (center[0] + other[0]) / 2, (center[1] + other[1]) / 2, (center[2] + other[2]) / 2,
    ];
    const anchor = world && project(world);
    const onScreen = anchor?.every((n) => n >= 0 && n <= 100);
    const hiddenSide = onScreen && world && isOccluded?.(world);
    if (!mark || !anchor || !onScreen || (hiddenSide && id !== selected)) {
      element.style.visibility = 'hidden';
      continue;
    }

    const callout = isCalloutKey(id);
    const ax = anchor[0] * width / 100;
    const ay = anchor[1] * height / 100;
    const halfWidth = markerWidth(mark.pom.code) / 2 + 3;
    const side = ax + halfWidth + 32 > width ? -1 : 1;
    const up = ay < 48 ? 1 : -1;
    const dx = halfWidth + 22;
    const offsets = [
      callout ? [side * dx, up * 23] : [0, 0],
      [side * dx, 0], [0, up * 35], [-side * dx, 0], [0, -up * 35],
      [side * dx, -up * 35], [-side * dx, up * 35], [-side * dx, -up * 35],
      [0, up * 66], [side * dx, up * 66], [-side * dx, up * 66],
    ];
    const candidates = offsets.map(([x, y]) => ({
      x: Math.max(halfWidth, Math.min(width - halfWidth, ax + x)),
      y: Math.max(17, Math.min(height - 17, ay + y)),
      halfWidth,
    }));
    const at = candidates.find(({ x, y }) =>
      occupied.every((other) =>
        Math.abs(other.x - x) >= other.halfWidth + halfWidth + 4 || Math.abs(other.y - y) >= 32,
      ) && Array.from(endpointPositions.values()).every(([px, py]) =>
        Math.abs(px * width / 100 - x) >= halfWidth + 12 || Math.abs(py * height / 100 - y) >= 26,
      ),
    ) ?? candidates[0];
    occupied.push(at);
    const point: PointOnScreen = [at.x * 100 / width, at.y * 100 / height];
    const leader = Math.hypot(at.x - ax, at.y - ay) > 9
      ? `M${anchor.join(' ')}L${point.join(' ')}` : '';
    const ends = mark.reading.paths.flatMap((path) => path.length < 2
      ? path : [path[0], path.at(-1)!]).flatMap((worldEnd) => {
        const end = project(worldEnd);
        return end ? [`M${end.join(' ')}l0.0001 0`] : [];
      }).join('');
    const d = mark.reading.paths.map((path) => {
      let drawing = false;
      return path.map((sample) => {
        const samplePoint = project(sample);
        if (!samplePoint) {
          drawing = false;
          return '';
        }
        const command = drawing ? 'L' : 'M';
        drawing = true;
        return command + samplePoint.join(' ');
      }).join('');
    }).join('');
    projected.set(id, { d, leader, ends, at: point, hiddenSide });

    element.toggleAttribute('data-pom-hidden-side', Boolean(hiddenSide));
    element.style.visibility = 'visible';
    element.style.left = `${point[0]}%`;
    element.style.top = `${point[1]}%`;
    const captionHalfWidth = callout ? 66 : 42;
    const captionX = Math.max(captionHalfWidth, Math.min(width - captionHalfWidth, at.x));
    element.style.setProperty('--pom-caption-offset', `${captionX - at.x}px`);
    element.toggleAttribute('data-pom-caption-below', at.y < 76);
  }

  for (const path of Array.from(overlay.querySelectorAll<SVGPathElement>('[data-pom-path-id]'))) {
    const mark = projected.get(path.dataset.pomPathId!);
    const kind = path.dataset.pomPathKind as 'd' | 'leader' | 'ends';
    path.setAttribute('d', mark?.[kind] ?? '');
    path.toggleAttribute('data-pom-hidden-side', Boolean(mark?.hiddenSide));
  }
}

function SurfaceEndpointHandle({ endpoint, onMove }: {
  endpoint: PomSurfaceEndpoint;
  onMove: (pointer: PointOnScreen | undefined, commit: boolean) => void;
}) {
  const pointer = useRef<{ id: number; start: PointOnScreen; at: PointOnScreen; moved: boolean }>(undefined);
  const frame = useRef(0);

  function stopPreview() {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return (
    <button
      type='button'
      data-pom-surface-endpoint={endpoint.id}
      aria-label={endpoint.label}
      aria-keyshortcuts='ArrowUp ArrowDown ArrowLeft ArrowRight'
      title={`${endpoint.label} · Drag or use arrow keys`}
      style={{ visibility: 'hidden' }}
      className='group/endpoint pointer-events-auto absolute z-20 grid size-6 -translate-1/2 touch-none cursor-grab place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-highlightColor active:cursor-grabbing'
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.stopPropagation();
        const at: PointOnScreen = [event.clientX, event.clientY];
        pointer.current = { id: event.pointerId, start: at, at, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const drag = pointer.current;
        if (drag?.id !== event.pointerId) return;
        drag.at = [event.clientX, event.clientY];
        if (!drag.moved && Math.hypot(drag.at[0] - drag.start[0], drag.at[1] - drag.start[1]) < 4) return;
        drag.moved = true;
        if (!frame.current) frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          if (pointer.current === drag) onMove(drag.at, false);
        });
      }}
      onPointerUp={(event) => {
        const drag = pointer.current;
        if (drag?.id !== event.pointerId) return;
        stopPreview();
        pointer.current = undefined;
        if (drag.moved || Math.hypot(event.clientX - drag.start[0], event.clientY - drag.start[1]) >= 4)
          onMove([event.clientX, event.clientY], true);
      }}
      onLostPointerCapture={() => {
        const drag = pointer.current;
        stopPreview();
        pointer.current = undefined;
        if (drag?.moved) onMove(undefined, false);
      }}
      onKeyDown={(event) => {
        const arrows: Record<string, PointOnScreen> = {
          ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
        };
        const delta = arrows[event.key];
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
        const step = event.shiftKey ? 10 : 3;
        onMove([left + width / 2 + delta[0] * step, top + height / 2 + delta[1] * step], true);
      }}
    >
      <span className='pointer-events-none size-3 rounded-full border-2 border-highlightColor bg-white ring-1 ring-white group-hover/endpoint:bg-highlightColor group-active/endpoint:bg-highlightColor' />
    </button>
  );
}

export function SurfacePomMarks<T extends PomSurfaceEndpoint>({
  overlayRef,
  marks,
  selected,
  onSelect,
  onMove,
  endpoints,
  onMoveEndpoint,
  preview,
  display,
}: {
  overlayRef: React.RefObject<HTMLDivElement | null>;
  marks: ReadonlyMap<string, PomSurfaceMark>;
  selected?: string;
  onSelect: (id: string) => void;
  onMove?: (id: string) => void;
  endpoints: readonly T[];
  onMoveEndpoint: (endpoint: T, pointer: PointOnScreen | undefined, commit: boolean) => void;
  preview?: boolean;
  display: (value: number) => string;
}) {
  return (
    <div ref={overlayRef} className='pointer-events-none absolute top-0 left-0 z-10 overflow-hidden'>
      <svg viewBox='0 0 100 100' preserveAspectRatio='none' aria-hidden='true'
        className='absolute inset-0 size-full [&_[data-pom-hidden-side]]:opacity-55'>
        {preview && <g fill='none' strokeLinecap='round' strokeLinejoin='round'>
          <path data-pom-torso-preview='' stroke='white' strokeWidth={6} vectorEffect='non-scaling-stroke' />
          <path data-pom-torso-preview='' stroke={accent} strokeWidth={3} strokeDasharray='5 3'
            vectorEffect='non-scaling-stroke' />
        </g>}
        {Array.from(marks, ([id]) => {
          const active = selected === id;
          const weight = active ? 3.2 : 1.8;
          return (
            <g key={id} fill='none' strokeLinecap='round' strokeLinejoin='round'>
              {(['d', 'leader'] as const).map((kind) => (
                <g key={kind} opacity={active || !selected ? 1 : 0.6}>
                  <path data-pom-path-id={id} data-pom-path-kind={kind}
                    stroke='white' strokeWidth={weight + 2.5} vectorEffect='non-scaling-stroke' />
                  <path data-pom-path-id={id} data-pom-path-kind={kind}
                    stroke={accent} strokeWidth={kind === 'leader' ? 1.6 : weight}
                    vectorEffect='non-scaling-stroke' />
                </g>
              ))}
              <path data-pom-path-id={id} data-pom-path-kind='ends'
                stroke='white' strokeWidth={active ? 9 : 6} vectorEffect='non-scaling-stroke' />
              <path data-pom-path-id={id} data-pom-path-kind='ends'
                stroke={accent} strokeWidth={active ? 5 : 3.5} vectorEffect='non-scaling-stroke' />
            </g>
          );
        })}
      </svg>
      {endpoints.map((endpoint) => <SurfaceEndpointHandle key={endpoint.id} endpoint={endpoint}
        onMove={(pointer, commit) => onMoveEndpoint(endpoint, pointer, commit)} />)}
      {Array.from(marks, ([id, { pom, reading }]) => {
        const active = selected === id;
        const callout = isCalloutKey(id);
        const value = !callout && reading.mm !== undefined ? display(reading.mm) : undefined;
        return (
          <div key={id} data-pom-projected={id} style={{ visibility: 'hidden' }}
            className={`group absolute -translate-x-1/2 -translate-y-1/2 ${active ? 'z-10' : ''}`}>
            <button type='button' data-pom-in-3d={id}
              aria-label={`3D · ${pom.code} · ${pom.name}`} aria-pressed={active} title={pom.name}
              className={
                'pointer-events-auto grid h-7 min-w-7 place-items-center whitespace-nowrap border-2 px-1 text-[12px] leading-none font-bold outline-offset-2 focus-visible:outline-2 ' +
                (callout ? 'rounded-[3px] ' : 'rounded-full ') +
                (active ? 'border-white bg-highlightColor text-white ring-2 ring-highlightColor ' :
                  'border-highlightColor bg-white text-highlightColor ring-1 ring-white ') +
                'group-data-[pom-hidden-side]:border-dashed group-data-[pom-hidden-side]:bg-white group-data-[pom-hidden-side]:text-highlightColor'
              }
              onClick={() => onSelect(id)}>
              {pom.code}
            </button>
            {active && (
              <span className='absolute bottom-full left-1/2 mb-1.5 flex w-max max-w-32 -translate-x-1/2 flex-col items-center rounded-sm border border-white bg-textColor px-1.5 py-0.5 text-center text-micro text-bgColor [margin-left:var(--pom-caption-offset,0px)] group-data-[pom-caption-below]:top-full group-data-[pom-caption-below]:bottom-auto group-data-[pom-caption-below]:mt-1.5 group-data-[pom-caption-below]:mb-0'>
                {value && <span>{value}</span>}
                <span className='hidden group-data-[pom-hidden-side]:inline'>Reverse side</span>
                {callout && <span className='line-clamp-2 group-data-[pom-hidden-side]:hidden'>{pom.name}</span>}
                {onMove && <button type='button'
                  className='pointer-events-auto min-h-6 w-full border-t border-bgColor/40 px-1 text-center underline focus-visible:outline-2'
                  aria-label={callout ? `Move callout ${pom.code}` : `Move measurement ${pom.code}`}
                  onClick={() => onMove(id)}>Move</button>}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

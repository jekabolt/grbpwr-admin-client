import type { ViewBox } from 'components/managers/tech-card/components/pattern-import/sheet-viewport';
import { Button } from 'ui';
import { useEffect, useRef } from 'react';
import { isCalloutKey } from './callouts';
import { handleInsets, targetSize } from './measurement-target';
import { MeasurementPointHandle } from './measurement-point-handle';
import type { PomSurfaceReading } from './pom-surface';
import type { ShirtSurfacePoint } from './surface-measurements';
import type { ShirtPoint } from './fixture';
import type { ShirtPom } from './points-of-measure';

const ink = 'var(--color-textColor)';
const paper = 'var(--color-bgColor)';
const accent = 'var(--color-highlightColor)';
const markerWidth = (code: string, size: number) => Math.max(size, code.length * 8 + 14);

// Label ink stays compact. Layout and hit testing still use the full pointer target.
const badgeSize = 20;
const badgeWidth = (code: string) => Math.max(badgeSize, code.length * 8 + 8);

type MarkBox = { x: number; y: number; halfWidth: number; halfHeight: number };
function fits(box: MarkBox, occupied: MarkBox[]) {
  return occupied.every((other) =>
    Math.abs(other.x - box.x) >= other.halfWidth + box.halfWidth + 4 ||
    Math.abs(other.y - box.y) >= other.halfHeight + box.halfHeight + 4,
  );
}

// Search outwards from the projected position. Clamping a fixed set of offsets
// at a corner used to put several different commands at exactly the same point.
function* offsets(step: number, row: number, side = 1, up = -1) {
  yield { x: 0, y: 0 };
  for (let ring = 1; ring <= 5; ring++) {
    for (let i = 0; i <= ring; i++) {
      for (const sign of [1, -1]) {
        const x = step * side * sign;
        const y = row * up * sign;
        yield { x: x * ring, y: y * i };
        if (i !== ring) yield { x: x * i, y: y * ring };
        if (i > 0) {
          yield { x: x * ring, y: -y * i };
          if (i !== ring) yield { x: x * i, y: -y * ring };
        }
      }
    }
  }
}

function patternMarkerAnchor(points: readonly ShirtPoint[]): ShirtPoint {
  const a = points[Math.floor((points.length - 1) / 2)];
  const b = points[Math.floor(points.length / 2)];
  return { x: (a.x + b.x) / 2, y: -(a.y + b.y) / 2 };
}

export function layoutPatternPomMarks<T extends { pom: ShirtPom; points: readonly ShirtPoint[] }>(
  entries: readonly T[],
  unit: number,
  selected?: string,
  bounds?: ViewBox,
  text: MarkBox[] = [],
) {
  const size = targetSize();
  const occupied: MarkBox[] = [];
  for (const { pom, points } of entries) {
    if (pom.id !== selected || !points.length) continue;
    for (const end of [points[0], points[points.length - 1]]) {
      occupied.push({ x: end.x / unit, y: -end.y / unit, halfWidth: size / 2, halfHeight: size / 2 });
    }
  }
  return [...entries].sort((a, b) => Number(b.pom.id === selected) - Number(a.pom.id === selected))
    .map((entry) => {
      const base = patternMarkerAnchor(entry.points);
      const halfWidth = markerWidth(entry.pom.code, size) / 2;
      const halfHeight = size / 2;
      const box = { x: base.x / unit, y: base.y / unit, halfWidth, halfHeight };
      const callout = isCalloutKey(entry.pom.id);
      const ink = { halfWidth: badgeWidth(entry.pom.code) / 2, halfHeight: badgeSize / 2 };
      let fallback: ShirtPoint | undefined;
      let offset: ShirtPoint | undefined;
      // The final label in a dense view can fit between rows even if all
      // whole-row offsets land outside the visible part of the sheet.
      for (const step of bounds ? [1, 0.5] : [1]) {
        for (const candidate of offsets((halfWidth * 2 + 4) * step, (size + 4) * step)) {
          if (callout && !candidate.x && !candidate.y) continue;
          const at = { ...box, x: box.x + candidate.x, y: box.y + candidate.y };
          if (!fits(at, occupied)) continue;
          fallback ??= candidate;
          if (bounds && (
            (at.x - halfWidth) * unit < bounds.x || (at.x + halfWidth) * unit > bounds.x + bounds.w ||
            (at.y - halfHeight) * unit < bounds.y || (at.y + halfHeight) * unit > bounds.y + bounds.h
          )) continue;
          if (!fits({ ...at, ...ink }, text)) continue;
          offset = candidate;
          break;
        }
        if (offset) break;
      }
      offset ??= fallback ?? { x: 0, y: 0 };
      occupied.push({ ...box, x: box.x + offset.x, y: box.y + offset.y });
      return { ...entry, offset };
    }).reverse();
}

type PieceMarks<T> = {
  pieceId: string;
  transform: { toDisplay: (point: ShirtPoint) => ShirtPoint; toSource: (point: ShirtPoint) => ShirtPoint };
  entries: readonly T[];
  text?: (unit: number) => { at: ShirtPoint; label: string }[];
  rotationDegrees?: number;
};

// Labels on neighbouring pieces can occupy the same pixels. Lay them out on
// the whole sheet, then express each displacement in its piece's local axes.
// Both SVG layers share the result for this render and viewport scale.
export function createSheetPomLayout<T extends { pom: ShirtPom; points: readonly ShirtPoint[] }>(
  pieces: readonly PieceMarks<T>[],
  selected?: string,
) {
  let scale: number | undefined;
  let lastBounds: ViewBox | undefined;
  const byPiece = new Map<string, (T & { offset: ShirtPoint })[]>();
  return (pieceId: string, unit: number, bounds?: ViewBox) => {
    if (scale !== unit || lastBounds !== bounds) {
      lastBounds = bounds;
      scale = unit;
      byPiece.clear();
      const labels = pieces.flatMap(({ pieceId, transform, entries }) =>
        entries.map((entry) => ({
          pieceId, transform, entry, pom: entry.pom, points: entry.points.map(transform.toDisplay),
        })),
      );
      if (!labels.length) return [];
      // Reserve visible text in sheet coordinates. Only the badge ink needs to
      // clear it, while neighbouring interactive marks keep their full targets.
      const text = pieces.flatMap(({ transform, text, rotationDegrees = 0 }) => {
        const angle = rotationDegrees * Math.PI / 180;
        const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
        return (text?.(unit) ?? []).map(({ at, label }) => {
          const point = transform.toDisplay(at);
          const w = label.length * 3.75;
          return {
            x: point.x / unit, y: -point.y / unit,
            halfWidth: w * c + 8 * s, halfHeight: w * s + 8 * c,
          };
        });
      });
      for (const { pieceId, transform, entry, offset } of layoutPatternPomMarks(labels, unit, selected, bounds, text)) {
        const origin = transform.toSource({ x: 0, y: 0 });
        const moved = transform.toSource({ x: offset.x, y: -offset.y });
        const group = byPiece.get(pieceId) ?? [];
        group.push({ ...entry, offset: { x: moved.x - origin.x, y: origin.y - moved.y } });
        byPiece.set(pieceId, group);
      }
    }
    return byPiece.get(pieceId) ?? [];
  };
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
  const size = targetSize();
  const halfWidth = markerWidth(pom.code, size) / 2;
  const width = badgeWidth(pom.code);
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
            neighbours={[points[0], points.at(-1)!]}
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
          className={`touch-none outline-none focus-visible:[&>rect:last-of-type]:stroke-[3] ${selected && onMove ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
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
          <rect x={-halfWidth} y={-size / 2} width={2 * halfWidth} height={size}
            fill='transparent' pointerEvents='all' />
          <rect x={-width / 2 + 0.5} y={-badgeSize / 2 + 0.5} width={width - 1} height={badgeSize - 1}
            fill={selected ? accent : paper} stroke={accent} strokeWidth={1}
            vectorEffect='non-scaling-stroke' />
          <text
            aria-hidden='true'
            y={0.5}
            textAnchor='middle'
            dominantBaseline='central'
            fontSize={12}
            fill={selected ? paper : accent}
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
            transform={`translate(${offset.x} ${offset.y - badgeSize / 2 - 14})`}
          >
            <rect
              x={-note.length * 3.25 - 6}
              y={-10}
              width={note.length * 6.5 + 12}
              height={20}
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
  const size = targetSize();
  const halfHeight = size / 2;
  const occupied: MarkBox[] = [];
  const clamp = (center: number, half: number, extent: number) =>
    Math.max(half, Math.min(extent - half, center));
  // Read once, before writing projection styles. The selected label may wrap
  // or have a Move command and must not hide another label or an endpoint.
  const caption = overlay.querySelector<HTMLElement>('[data-pom-caption]');
  const captionW = caption ? caption.offsetWidth / 2 : 0;
  const captionH = caption ? caption.offsetHeight / 2 : 0;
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
  const endpointPixels = [...endpointPositions.values()].map(([x, y]) => ({
    x: x * width / 100, y: y * height / 100,
  }));
  for (const handle of Array.from(overlay.querySelectorAll<HTMLButtonElement>('[data-pom-surface-endpoint]'))) {
    const point = endpointPositions.get(handle.dataset.pomSurfaceEndpoint!);
    handle.style.visibility = point ? 'visible' : 'hidden';
    if (point) {
      const px = point[0] * width / 100, py = point[1] * height / 100;
      const x = clamp(px, halfHeight, width), y = clamp(py, halfHeight, height);
      const inset = handleInsets(size, { x: px, y: py }, endpointPixels, { x, y });
      handle.style.clipPath = inset.some(Boolean) ? 'inset(' + inset.join('px ') + 'px)' : '';
      occupied.push({ x, y, halfWidth: halfHeight, halfHeight });
      handle.style.left = `${x}px`;
      handle.style.top = `${y}px`;
      handle.style.setProperty('--endpoint-x', `${px - x}px`);
      handle.style.setProperty('--endpoint-y', `${py - y}px`);
    }
  }

  const projected = new Map<string, ProjectedMark>();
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
    const halfWidth = markerWidth(mark.pom.code, size) / 2;
    const side = ax > width / 2 ? -1 : 1;
    const up = ay > height / 2 ? -1 : 1;
    let at = { x: clamp(ax, halfWidth, width), y: clamp(ay, halfHeight, height), halfWidth, halfHeight };
    let label: MarkBox | undefined;
    let fallback: MarkBox | undefined;
    for (const offset of offsets(halfWidth * 2 + 4, size + 4, side, up)) {
      if (callout && !offset.x && !offset.y) continue;
      const candidate = {
        x: clamp(at.x + offset.x, halfWidth, width),
        y: clamp(at.y + offset.y, halfHeight, height),
        halfWidth, halfHeight,
      };
      if (!fits(candidate, occupied)) continue;
      fallback ??= candidate;
      if (selected === id && captionH) {
        const x = clamp(candidate.x, captionW, width);
        for (const direction of [-1, 1]) {
          const y = candidate.y + direction * (halfHeight + 6 + captionH);
          const box = { x, y, halfWidth: captionW, halfHeight: captionH };
          if (y - captionH >= 0 && y + captionH <= height && fits(box, occupied)) {
            label = box;
            break;
          }
        }
        if (!label) continue;
      }
      at = candidate;
      break;
    }
    if (!label && fallback) at = fallback;
    occupied.push(at);
    if (label) occupied.push(label);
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
    const captionX = label?.x ?? clamp(at.x, captionW, width);
    element.style.setProperty('--pom-caption-offset', `${captionX - at.x}px`);
    element.toggleAttribute('data-pom-caption-below', label ? label.y > at.y : at.y < height / 2);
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
  const pointer = useRef<{ id: number; start: PointOnScreen; offset: PointOnScreen; at: PointOnScreen; moved: boolean }>(undefined);
  const frame = useRef(0);

  function cancelDrag(id: number) {
    const drag = pointer.current;
    if (drag?.id !== id) return;
    stopPreview();
    pointer.current = undefined;
    if (drag.moved) onMove(undefined, false);
  }

  function stopPreview() {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return (
    <Button variant='surface'
      data-pom-surface-endpoint={endpoint.id}
      aria-label={endpoint.label}
      aria-keyshortcuts='ArrowUp ArrowDown ArrowLeft ArrowRight'
      title={`${endpoint.label} · Drag or use arrow keys`}
      style={{ visibility: 'hidden' }}
      className='group/endpoint pointer-events-auto absolute z-20 grid size-8 -translate-1/2 touch-none cursor-grab place-items-center active:cursor-grabbing'
      onPointerDown={(event) => {
        if (pointer.current || event.button !== 0 || !event.isPrimary) return;
        event.stopPropagation();
        const at: PointOnScreen = [event.clientX, event.clientY];
        const dot = event.currentTarget.firstElementChild!.getBoundingClientRect();
        const offset: PointOnScreen = [dot.left + dot.width / 2 - at[0], dot.top + dot.height / 2 - at[1]];
        pointer.current = { id: event.pointerId, start: at, offset, at, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const drag = pointer.current;
        if (drag?.id !== event.pointerId) return;
        if (!drag.moved && Math.hypot(event.clientX - drag.start[0], event.clientY - drag.start[1]) < 4) return;
        drag.at = [event.clientX + drag.offset[0], event.clientY + drag.offset[1]];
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
          onMove([event.clientX + drag.offset[0], event.clientY + drag.offset[1]], true);
      }}
      onLostPointerCapture={(e) => cancelDrag(e.pointerId)}
      onPointerCancel={(e) => cancelDrag(e.pointerId)}
      onKeyDown={(event) => {
        const arrows: Record<string, PointOnScreen> = {
          ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
        };
        const delta = arrows[event.key];
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        const { left, top, width, height } = event.currentTarget.firstElementChild!.getBoundingClientRect();
        const step = event.shiftKey ? 10 : 3;
        onMove([left + width / 2 + delta[0] * step, top + height / 2 + delta[1] * step], true);
      }}
    >
      <span className='pointer-events-none size-3 translate-x-[var(--endpoint-x)] translate-y-[var(--endpoint-y)] border-2 border-highlightColor bg-bgColor ring-1 ring-bgColor group-hover/endpoint:bg-highlightColor group-active/endpoint:bg-highlightColor' />
    </Button>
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
            <Button variant='surface' data-pom-in-3d={id}
              style={{ width: markerWidth(pom.code, targetSize()), height: targetSize() }}
              aria-label={`3D · ${pom.code} · ${pom.name}`} aria-pressed={active} title={pom.name}
              className='pointer-events-auto grid place-items-center outline-offset-2'
              onClick={() => onSelect(id)}>
              <span
                style={{ width: badgeWidth(pom.code), height: badgeSize }}
                className={
                  'pointer-events-none grid place-items-center whitespace-nowrap border border-highlightColor text-textBaseSize leading-none font-bold ' +
                  (active ? 'bg-highlightColor text-bgColor ' : 'bg-bgColor text-highlightColor ') +
                  'group-data-[pom-hidden-side]:border-dashed group-data-[pom-hidden-side]:bg-bgColor group-data-[pom-hidden-side]:text-highlightColor'
                }
              >
                {pom.code}
              </span>
            </Button>
            {active && (
              <span data-pom-caption='' className='absolute bottom-full left-1/2 mb-1.5 flex w-max max-w-32 -translate-x-1/2 flex-col items-center  border border-bgColor bg-textColor px-1.5 py-0.5 text-center text-micro text-bgColor [margin-left:var(--pom-caption-offset,0)] group-data-[pom-caption-below]:top-full group-data-[pom-caption-below]:bottom-auto group-data-[pom-caption-below]:mt-1.5 group-data-[pom-caption-below]:mb-0'>
                {value && <span>{value}</span>}
                <span className='hidden group-data-[pom-hidden-side]:inline'>Reverse side</span>
                {callout && <span className='line-clamp-2 [overflow-wrap:anywhere] group-data-[pom-hidden-side]:hidden'>{pom.name}</span>}
                {onMove && <Button variant='underline'
                  className='pointer-events-auto min-h-8 min-w-8 w-full border-t border-bgColor/40 px-1 text-center'
                  aria-label={callout ? `Move callout ${pom.code}` : `Move measurement ${pom.code}`}
                  onClick={() => onMove(id)}>Move</Button>}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

import type { Point } from '../model/camera';
import {
  absolute,
  along,
  bendHandle,
  endCap,
  ports,
  worldPoints,
  type Anchor,
  type Cap,
} from '../model/connectors';
import { centre, type BoardObject } from '../model/objects';
import { shapePaths } from './shape';
import type { ViewProps } from './frame';

function towards(p: Point, q: Point, r: number) {
  const dx = q.x - p.x,
    dy = q.y - p.y;
  const scale = Math.min(0.45, r / (Math.hypot(dx, dy) || 1));
  return { x: p.x + dx * scale, y: p.y + dy * scale };
}
const xy = (p: Point) => p.x + ' ' + p.y;
function path(points: Point[], curve: boolean) {
  if (curve && points.length === 4)
    return 'M' + xy(points[0]) + 'C' + points.slice(1).map(xy).join(' ');
  return points
    .map((p, i) => {
      if (!i) return 'M' + xy(p);
      if (i === points.length - 1) return 'L' + xy(p);
      return (
        'L' +
        xy(towards(p, points[i - 1], 10)) +
        'Q' +
        xy(p) +
        ' ' +
        xy(towards(p, points[i + 1], 10))
      );
    })
    .join('');
}
export function CapIcon({ cap }: { cap: Cap }) {
  if (cap === 'None') return null;
  if (cap === 'Circle') return <circle cx={-4} r={4} />;
  if (cap === 'Diamond') return <path d='M0 0L-6 -5L-12 0L-6 5Z' />;
  if (cap === 'Triangle') return <path d='M0 0L-10 -5V5Z' />;
  return <path d='M-9 -5L0 0L-9 5' fill='none' strokeWidth={2} />;
}
function tip(cap: Cap, p: Point, from: Point, size: number) {
  const angle = (Math.atan2(p.y - from.y, p.x - from.x) * 180) / Math.PI;
  return (
    <g transform={`translate(${xy(p)}) rotate(${angle}) scale(${size})`}>
      <CapIcon cap={cap} />
    </g>
  );
}
export function ConnectorView({
  item,
  selected,
  editing,
  color,
  weight,
}: ViewProps & { color: string; weight: number }) {
  const pts = worldPoints(item);
  if (pts.length < 2) return null;
  const a = pts[0],
    b = pts[pts.length - 1];
  const start = item.startCap ?? 'None',
    end = endCap(item);
  const size = 0.75 + weight / 5;
  const trim = (cap: Cap) => (cap === 'None' ? 0 : cap === 'Arrow' ? 0.75 * weight : 5 * size);
  const curve = item.drawing === 'curve';
  const d = path(pts, curve);
  const first = pts[1],
    last = pts[pts.length - 2];
  pts[0] = towards(a, first, trim(start));
  pts[pts.length - 1] = towards(b, last, trim(end));
  const dash =
    item.strokeStyle === 'Dashed'
      ? `${4 * weight} ${3 * weight}`
      : item.strokeStyle === 'Dotted'
        ? `0.1 ${3 * weight}`
        : undefined;
  const label = item.text && !editing ? along(item).point : null;
  return (
    <g data-object={item.id} aria-label={item.drawing} strokeLinecap='round' strokeLinejoin='round'>
      <path
        d={d}
        fill='none'
        stroke='transparent'
        strokeWidth={18}
        className='[@media(pointer:coarse)]:[stroke-width:30]'
        vectorEffect='non-scaling-stroke'
        pointerEvents='stroke'
      />
      <g pointerEvents='none' fill={color} stroke={color}>
        {selected && (
          <path
            d={d}
            fill='none'
            className='stroke-highlightColor opacity-20'
            strokeWidth={8}
            vectorEffect='non-scaling-stroke'
          />
        )}
        <path
          data-connector-path=''
          d={path(pts, curve)}
          strokeWidth={weight}
          strokeDasharray={dash}
          fill='none'
        />
        {tip(start, a, first, size)}
        {tip(end, b, last, size)}
      </g>
      {label && (
        <foreignObject
          x={label.x - 100}
          y={label.y - 20}
          width={200}
          height={40}
          pointerEvents='none'
        >
          <div className='flex h-full items-center justify-center'>
            <span
              data-connector-label=''
              className='pointer-events-auto cursor-text truncate bg-bgColor px-1 text-reading text-textColor'
            >
              {item.text}
            </span>
          </div>
        </foreignObject>
      )}
    </g>
  );
}
export function ConnectorHandles({
  item,
  zoom,
  touch,
}: {
  item: BoardObject;
  zoom: number;
  touch: boolean;
}) {
  const pts = worldPoints(item);
  if (pts.length < 2) return null;
  const knob = (p: Point, handle: string, filled = false) => (
    <g
      transform={`translate(${xy(p)}) scale(${1 / zoom})`}
      data-object={item.id}
      data-connector-handle={handle}
      className='cursor-grab'
    >
      <circle r={touch ? 19 : 10} fill='transparent' pointerEvents='all' />
      <circle
        r={touch ? 6 : 4.5}
        className={
          filled ? 'fill-highlightColor stroke-bgColor' : 'fill-bgColor stroke-highlightColor'
        }
        strokeWidth={2}
        pointerEvents='none'
      />
    </g>
  );
  const bend = bendHandle(item);
  const label = item.text && along(item).point;
  const offset =
    bend &&
    label &&
    Math.abs(label.x - bend.point.x) < 110 &&
    Math.abs(label.y - bend.point.y) < 16 + 16 / zoom
      ? { x: bend.point.x, y: label.y + 14 + (touch ? 23 : 14) / zoom }
      : undefined;
  return (
    <>
      {bend && offset && (
        <path
          d={'M' + xy({ ...bend.point, y: offset.y - (touch ? 23 : 14) / zoom }) + 'L' + xy(offset)}
          className='stroke-highlightColor'
          vectorEffect='non-scaling-stroke'
          strokeDasharray='2 3'
          pointerEvents='none'
        />
      )}
      {bend && knob(offset ?? bend.point, 'bend', true)}
      {knob(pts[0], 'start', !!item.startAnchor)}
      {knob(pts[pts.length - 1], 'end', !!item.endAnchor)}
    </>
  );
}
export function Magnet({
  item,
  snap,
  zoom,
  preview,
}: {
  item: BoardObject;
  snap: Anchor;
  zoom: number;
  preview: BoardObject | null;
}) {
  const c = centre(item);
  const pts = preview ? worldPoints(preview) : [];
  const p =
    snap.magnet === 'auto'
      ? preview?.startAnchor?.id === item.id
        ? pts[0]
        : pts.at(-1)
      : absolute(item, snap);
  return (
    <g
      data-magnet={item.id}
      pointerEvents='none'
      className='stroke-highlightColor'
      strokeWidth={2 / zoom}
    >
      <g transform={`rotate(${item.rotation ?? 0} ${xy(c)})`} className='fill-highlightColor/5'>
        {item.kind === 'shape' ? (
          <path
            transform={`translate(${xy(item)}) scale(${item.width / 100} ${item.height / 100})`}
            d={shapePaths[item.shape]}
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
          />
        ) : (
          <rect x={item.x} y={item.y} width={item.width} height={item.height} />
        )}
      </g>
      {ports(item).map((port) => {
        const at = absolute(item, port);
        return <circle key={xy(port)} cx={at.x} cy={at.y} r={4 / zoom} className='fill-bgColor' />;
      })}
      {p && (
        <circle cx={p.x} cy={p.y} r={6 / zoom} className='fill-highlightColor stroke-bgColor' />
      )}
    </g>
  );
}

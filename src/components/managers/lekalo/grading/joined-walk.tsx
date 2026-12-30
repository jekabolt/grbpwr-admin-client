import { LineHints } from './line-hints';
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { bboxOf } from 'lib/grade-map/geom';
import type { ShirtFixture } from '../fixture';
import type { SeamWalkPlan } from '../seam-walk';
import { line } from './artwork';
import { PiecePreview, piecePreview } from './piece-preview';
import { pieceTitle, millimetres } from './seam-board';
import { joinAt, nearestWalkStation, type WalkAxis } from './walk-join';

const Pattern = memo(PiecePreview);
const axes = ['a', 'b'] as const;
type Capture = {
  pointer: number;
  axis: WalkAxis;
  id: string;
  inverse: DOMMatrix;
  start: number;
  frame: string;
};

export function JoinedWalk({
  edgeNames,
  fixture,
  plan,
  index,
  fraction,
  progress,
  zoom,
  notes,
  interval,
  next,
  go,
}: {
  edgeNames?: readonly string[];
  fixture: ShirtFixture;
  plan: SeamWalkPlan;
  index: number;
  fraction: number;
  progress: number;
  zoom: boolean;
  notes: ReactNode[];
  interval: (index: number) => string;
  next: string;
  go: (progress: number, axis?: 'a' | 'b') => void;
}) {
  const pair = joinAt(plan.sections[index], fraction);
  const a = pair?.a.run.pieceId,
    b = pair?.b.run.pieceId;
  const fixed = useMemo(() => a && piecePreview(fixture, a), [fixture, a]);
  const moving = useMemo(() => b && piecePreview(fixture, b), [fixture, b]);
  const gesture = useRef<Capture | undefined>(undefined);
  const [held, setHeld] = useState<string>();
  if (!pair || !fixed || !moving)
    return (
      <p role='status' className='m-auto'>
        Cannot align this section. Choose separate pieces to inspect it.
      </p>
    );
  const { at } = pair.a;
  const extent = bboxOf([...fixed.cut, ...moving.cut.map(pair.pose.movePoint)]);
  const w = extent.maxX - extent.minX,
    h = extent.maxY - extent.minY;
  const padding = Math.max(1, w, h) * 0.06;
  const frame =
    held ??
    (zoom
      ? [at.x - 65, -at.y - 65, 130, 130]
      : [extent.minX - padding, -extent.maxY - padding, w + 2 * padding, h + 2 * padding]
    ).join(' ');
  const drawings = [fixed, moving];
  const names = edgeNames ?? drawings.map((d) => pieceTitle(fixture, d.id));

  // Freeze the pointer frame of the picked piece until release. Re-projecting
  // into the rotating mate on every move would make the contact chase the hand.
  const drag = (e: PointerEvent<SVGSVGElement>, phase: 'start' | 'drag' | 'end' | 'cancel') => {
    const svg = e.currentTarget;
    if (
      !e.isPrimary ||
      (phase === 'start'
        ? e.button !== 0 || gesture.current
        : e.pointerId !== gesture.current?.pointer)
    )
      return;
    if (phase === 'cancel') {
      const initial = gesture.current!.start;
      gesture.current = undefined;
      setHeld(undefined);
      go(initial);
      return;
    }
    const hit = (pick: Capture) => {
      const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(pick.inverse);
      const station = nearestWalkStation(plan, pick.axis, pick.id, { x: q.x, y: -q.y }, progress);
      if (!station) return;
      return {
        pick,
        progress: station.progress,
        pixels: station.distance / Math.hypot(pick.inverse.a, pick.inverse.b),
      };
    };
    if (phase === 'start') {
      const candidates = axes.flatMap((axis, i) => {
        const transform = svg
          .querySelector<SVGGElement>('[data-walk-piece="' + axis + '"]')
          ?.getScreenCTM();
        if (!transform) return [];
        const point = hit({
          axis,
          id: drawings[i].id,
          inverse: transform.inverse(),
          pointer: e.pointerId,
          start: progress,
          frame,
        });
        return point && point.pixels <= 22 ? [point] : [];
      });
      const closest = candidates.sort((x, y) => x.pixels - y.pixels)[0];
      if (!closest) return;
      svg.setPointerCapture(e.pointerId);
      gesture.current = closest.pick;
      setHeld(closest.pick.frame);
      go(closest.progress, closest.pick.axis);
      return;
    }
    const point = hit(gesture.current!);
    if (phase === 'end') {
      gesture.current = undefined;
      setHeld(undefined);
    }
    if (point) go(point.progress, point.pick.axis);
  };
  return (
    <figure className='seam-board m-0' data-joined-walk=''>
      <div className='relative flex-1 min-h-24'>
        <svg
          className='absolute inset-0 w-full h-full overflow-hidden'
          role='img'
          aria-label={names.join(' / ') + ' · Aligned stitching'}
          viewBox={frame}
          onPointerDown={(e) => drag(e, 'start')}
          onPointerMove={(e) => drag(e, 'drag')}
          onPointerUp={(e) => drag(e, 'end')}
          onPointerCancel={(e) => drag(e, 'cancel')}
        >
          <g pointerEvents='none'>
            <Pattern drawing={fixed} />
            <g transform={pair.pose.svg}>
              <Pattern drawing={moving} active />
            </g>
          </g>
          {axes.map((axis, i) => (
            <g
              key={axis}
              data-walk-piece={axis}
              transform={i ? pair.pose.svg : undefined}
              fill='none'
              stroke='currentColor'
              className={i ? 'text-highlightColor' : 'text-textColor'}
            >
              <LineHints
                owner={names[i]}
                lines={plan.sections.flatMap((section, k) =>
                  section[axis]
                    .filter((r) => r.pieceId === drawings[i].id)
                    .map((r) => ({
                      label: interval(k),
                      lengthMm: r.stations.at(-1)!.arcMm - r.stations[0].arcMm,
                      points: r.stations.map((s) => s.pointMm),
                      priority: 3,
                    })),
                )}
              />
              {plan.sections.flatMap((section, k) =>
                section[axis].map((r, j) => {
                  if (r.pieceId !== drawings[i].id) return null;
                  const points = line(r.stations.map((s) => s.pointMm));
                  return (
                    <g key={k + '-' + j}>
                      <polyline
                        points={points}
                        data-joined-section={k}
                        strokeWidth={index === k ? (i ? 2.5 : 4.5) : 1.75}
                        opacity={index === k ? 1 : 0.5}
                        strokeLinecap='round'
                        strokeLinejoin='round'
                        vectorEffect='non-scaling-stroke'
                      />
                      <polyline
                        points={points}
                        stroke='transparent'
                        strokeWidth={44}
                        strokeLinecap='round'
                        vectorEffect='non-scaling-stroke'
                        className='cursor-crosshair touch-none'
                      />
                    </g>
                  );
                }),
              )}
            </g>
          ))}
          <g
            pointerEvents='none'
            data-walk-contact=''
            transform={'translate(' + at.x + ' ' + -at.y + ')'}
          >
            <ContactMarker frame={frame} />
          </g>
        </svg>
      </div>
      <figcaption className='grid grid-cols-2 gap-2 bg-bgColor px-3 py-2'>
        {axes.map((axis, i) => {
          const length = plan.sections[index][axis === 'a' ? 'aMm' : 'bMm'];
          const remain = length * (1 - fraction);
          return (
            <div key={axis} className='flex flex-wrap gap-x-3 items-center justify-center'>
              <strong className={'flex gap-2 items-center ' + (i ? 'text-highlightColor' : '')}>
                <i className='w-5 border-t-2' />
                {names[i]}
                {plan.sections[index][axis].every((r) => r.pieceId === drawings[i].id) && (
                  <b className='whitespace-nowrap'>{length.toFixed(2)} mm</b>
                )}
              </strong>
              {notes[i]}
              <span className='text-labelColor'>
                {millimetres(remain)} to {next}
              </span>
            </div>
          );
        })}
      </figcaption>
    </figure>
  );
}

// Keep one contact visible at both the whole-pattern and detail scales.
function ContactMarker({ frame }: { frame: string }) {
  const ref = useRef<SVGGElement>(null);
  const [unit, setUnit] = useState(1);
  useLayoutEffect(() => {
    const svg = ref.current?.ownerSVGElement;
    if (!svg) return;
    const update = () => {
      const matrix = svg.getScreenCTM();
      const scale = matrix && Math.hypot(matrix.a, matrix.b);
      if (scale) setUnit(1 / scale);
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(svg);
    return () => resize.disconnect();
  }, [frame]);
  return (
    <g ref={ref} transform={'scale(' + unit + ')'}>
      <circle r={9} className='fill-highlightColor stroke-bgColor' strokeWidth={2} />
      <circle r={2.5} className='fill-bgColor' />
    </g>
  );
}

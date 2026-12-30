import { useEffect, useRef, type PointerEvent } from 'react';
import { projectReach, type InfluenceGuide, type ReachSide } from './influence';
import type { ShirtPoint } from '../fixture';

const paper = 'var(--color-bgColor)';
const accent = 'var(--color-highlightColor)';

type Gesture = {
  id: number;
  pen: boolean;
  side: ReachSide;
  node: SVGGElement;
  inverse: DOMMatrix;
  start: DOMPoint;
  at: ShirtPoint;
  mm: number;
  change: (side: ReachSide, mm: number) => void;
};

export function InfluenceHandles({
  guide,
  unit,
  onChange,
}: {
  guide: InfluenceGuide;
  unit: number;
  onChange: Gesture['change'];
}) {
  const drag = useRef<Gesture | undefined>(undefined);
  function abort() {
    const d = drag.current;
    if (!d) return;
    drag.current = undefined;
    if (d.node.hasPointerCapture(d.id)) d.node.releasePointerCapture(d.id);
    d.change(d.side, d.mm);
  }
  useEffect(() => {
    function another(e: globalThis.PointerEvent) {
      const d = drag.current;
      if (!d || e.pointerId === d.id) return;
      if (d.pen && e.pointerType === 'touch') {
        e.preventDefault();
        e.stopPropagation();
      } else abort();
    }
    window.addEventListener('pointerdown', another, true);
    window.addEventListener('blur', abort);
    window.addEventListener('resize', abort);
    document.addEventListener('visibilitychange', abort);
    return () => {
      drag.current = undefined;
      window.removeEventListener('pointerdown', another, true);
      window.removeEventListener('blur', abort);
      window.removeEventListener('resize', abort);
      document.removeEventListener('visibilitychange', abort);
    };
  }, []);
  function sample(e: PointerEvent<SVGGElement>, finish: boolean) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    e.stopPropagation();
    if (finish) drag.current = undefined;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(d.inverse);
    const arc = guide[d.side === 'before' ? 0 : 1];
    // Use the grab offset so a touch on the label doesn't jump to the finger.
    const point = { x: d.at.x + p.x - d.start.x, y: d.at.y - p.y + d.start.y };
    const mm = projectReach(arc.stations, point, d.mm);
    d.change(d.side, mm);
  }
  return (
    <g>
      {guide.map(({ side, handle, mm, error }, i) => {
        const other = guide[1 - i].handle;
        const sign = handle.x < other.x || (handle.x === other.x && i === 0) ? -1 : 1;
        const x = handle.x,
          y = -handle.y;
        const label = (i ? 'B' : 'A') + ' ' + Number(mm.toFixed(1));
        const width = Math.max(44, label.length * 7 + 10);
        const cx = x + sign * (width / 2 + 11) * unit;
        const cy = y - 16 * unit;
        const color = error ? 'var(--color-error)' : accent;
        return (
          <g
            key={side}
            data-grade-reach={side}
            className='touch-none cursor-grab active:cursor-grabbing'
            pointerEvents='all'
            onPointerDown={(e) => {
              if (e.button !== 0 || !e.isPrimary || drag.current) return;
              e.preventDefault();
              e.stopPropagation();
              const node = e.currentTarget;
              const inverse = node.getScreenCTM()?.inverse();
              if (!inverse) return;
              drag.current = {
                id: e.pointerId,
                node,
                side,
                inverse,
                mm,
                at: handle,
                change: onChange,
                start: new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse),
                pen: e.pointerType === 'pen',
              };
              node.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => sample(e, false)}
            onPointerUp={(e) => sample(e, true)}
            onPointerCancel={abort}
            onLostPointerCapture={abort}
          >
            <line x1={x} y1={y} x2={cx} y2={cy} stroke={color} strokeWidth={unit} />
            <rect
              data-grade-grip={side}
              x={x - 4 * unit}
              y={y - 4 * unit}
              width={8 * unit}
              height={8 * unit}
              fill={paper}
              stroke={color}
              strokeWidth={1.5 * unit}
            />
            <rect
              x={cx - (width * unit) / 2}
              y={cy - 9 * unit}
              width={width * unit}
              height={18 * unit}
              fill={color}
            />
            <text x={cx} y={cy + 4 * unit} textAnchor='middle' fill={paper} fontSize={11 * unit}>
              {label}
            </text>
            <rect
              data-grade-grab={side}
              x={cx - (width * unit) / 2}
              y={cy - 22 * unit}
              width={width * unit}
              height={44 * unit}
              fill='transparent'
            />
            <circle cx={x} cy={y} r={10 * unit} fill='transparent' />
          </g>
        );
      })}
    </g>
  );
}

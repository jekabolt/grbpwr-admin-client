import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import type { allowanceRuns } from './allowance-runs';
import { line } from './artwork';
import { tapOrInspect } from './line-hints';

export type AllowancePick = {
  size: string;
  question?: import('./allowance-stations').NotchQuestion;
  proposed?: readonly import('../fixture').ShirtPoint[];
  edges: ReturnType<typeof allowanceRuns>['edges'];
  index: number;
  select: (index: number) => void;
};

// Transparent hit areas can overlap at narrow corners. Resolve against
// the actual stitching in piece space instead of the SVG paint order.
export function AllowanceEdgePick({ pick, unit }: { pick: AllowancePick; unit: number }) {
  const { edges, index, select } = pick;
  if (pick.question && pick.proposed) {
    const { station, after, tip, index } = pick.question;
    return (
      <g
        data-notch-review-target={index}
        fill='none'
        stroke='var(--color-highlightColor)'
        pointerEvents='none'
      >
        <polygon points={line(pick.proposed)} strokeWidth={1.5} vectorEffect='non-scaling-stroke' />
        <polyline
          points={line([station, after])}
          strokeDasharray='2 3'
          vectorEffect='non-scaling-stroke'
        />
        <polyline points={line([after, tip])} strokeWidth={3} vectorEffect='non-scaling-stroke' />
        <circle cx={after.x} cy={-after.y} r={8 * unit} strokeWidth={2 * unit} />
        <circle
          cx={station.x}
          cy={-station.y}
          r={3.5 * unit}
          stroke='var(--color-bgColor)'
          strokeWidth={unit}
          fill='var(--color-highlightColor)'
        />
      </g>
    );
  }
  const selected = edges[index];
  if (!selected) return null;
  return (
    <g
      data-allowance-edges=''
      fill='none'
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        const ctm = e.currentTarget.getScreenCTM();
        if (!ctm) return;
        const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
        const hits = edges
          .map((edge) => ({
            index: edge.index,
            d: closestOnPolyline({ x, y: -y }, edge.points, false).d,
          }))
          .sort((a, b) => a.d - b.d);
        if (hits[1] && Math.abs(hits[0].d - hits[1].d) < 1e-6) return;
        tapOrInspect(e, () => select(hits[0].index));
      }}
    >
      <polyline
        data-allowance-selected={index}
        points={line(selected.points)}
        stroke='var(--color-highlightColor)'
        strokeWidth={3}
        pointerEvents='none'
        vectorEffect='non-scaling-stroke'
      />
      <circle
        cx={selected.points[0].x}
        cy={-selected.points[0].y}
        r={4 * unit}
        stroke='var(--color-bgColor)'
        strokeWidth={unit}
        fill='var(--color-highlightColor)'
        pointerEvents='none'
      />
      {edges.map((edge) => (
        <polyline
          key={edge.from}
          points={line(edge.points)}
          data-allowance-edge={edge.index}
          fill='none'
          stroke='transparent'
          strokeWidth={22}
          vectorEffect='non-scaling-stroke'
          className='cursor-pointer'
          pointerEvents='stroke'
        />
      ))}
    </g>
  );
}

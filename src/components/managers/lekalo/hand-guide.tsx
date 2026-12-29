import type { Guide, Knot } from './hand-geometry';
import { plus, minus } from './hand-geometry';

export function HandGuide({ guide, knot, unit }: { guide?: Guide; knot?: Knot; unit: number }) {
  const ink = 'var(--color-highlightColor)',
    paper = 'var(--color-bgColor)';
  const a = knot?.tangent && minus(knot, knot.incoming ?? knot.tangent),
    b = knot?.tangent && plus(knot, knot.tangent);
  return (
    <g pointerEvents='none' stroke={ink} fill={paper} strokeWidth={1.4 * unit}>
      {guide && (
        <g data-hand-snap={guide.label}>
          {guide.origin && (
            <line
              x1={guide.origin.x}
              y1={-guide.origin.y}
              x2={guide.at.x}
              y2={-guide.at.y}
              strokeDasharray={4 * unit}
            />
          )}
          <circle cx={guide.at.x} cy={-guide.at.y} r={4 * unit} />
          <text
            x={guide.at.x + 8 * unit}
            y={-guide.at.y - 14 * unit}
            fontSize={12 * unit}
            fill={ink}
            stroke={paper}
            strokeWidth={4 * unit}
            paintOrder='stroke'
          >
            {guide.label}
          </text>
        </g>
      )}
      {a && b && (
        <g data-hand-tangent=''>
          <polyline
            fill='none'
            points={[
              [a.x, -a.y],
              [knot!.x, -knot!.y],
              [b.x, -b.y],
            ].join(' ')}
          />
          {[a, b, knot!].map((p, i) => (
            <circle key={i} cx={p.x} cy={-p.y} r={unit * (i === 2 ? 4 : 3)} />
          ))}
        </g>
      )}
    </g>
  );
}

import type { ShirtPoint } from './fixture';

const caption = (n: number) => Number(Math.abs(n).toFixed(2)) + ' mm';

// Keep both editors in the same piece coordinate system. The drawing flips
// Y; the annotation sits on the shoulder side of the pocket's top edge.
export function GuideDimensions({
  base,
  target,
  shoulder,
  unit,
}: {
  base: ShirtPoint;
  target: ShirtPoint;
  shoulder: ShirtPoint;
  unit: number;
}) {
  const height = shoulder.y - target.y;
  const width = base.x - target.x;
  const inset = width > 0 ? -8 : 8;
  const across = caption(width);
  return (
    <g fontSize={12 * unit} paintOrder='stroke' pointerEvents='none'>
      {Math.abs(height) > 40 * unit && (
        <text
          data-guide-height=''
          x={target.x + inset * unit}
          y={-(target.y + shoulder.y) / 2}
          textAnchor={width > 0 ? 'end' : 'start'}
        >
          {caption(height)}
        </text>
      )}
      {Math.abs(width) > (across.length * 7.5 + 22) * unit && (
        <text
          data-guide-across=''
          textAnchor='middle'
          x={(base.x + target.x) / 2}
          y={-target.y + (height >= 0 ? -10 : 18) * unit}
        >
          {across}
        </text>
      )}
    </g>
  );
}

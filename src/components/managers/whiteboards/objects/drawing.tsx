import type { ViewProps } from './frame';
export const drawingDefaults = () => ({ width: 240, height: 48 });
export function DrawingView(props: ViewProps) {
  const { item, selected, editing } = props;
  const { width, height } = item;
  const points = (item.points ?? []).map((p) => p.x * width + ',' + p.y * height).join(' ');
  return (
    <g transform={`translate(${item.x} ${item.y})`} data-object={item.id} aria-label={item.drawing}>
      <polyline
        points={points}
        fill='none'
        stroke='transparent'
        strokeWidth={18}
        pointerEvents='stroke'
      />
      <polyline
        points={points}
        fill='none'
        className={selected ? 'stroke-highlightColor' : 'stroke-textColor'}
        strokeWidth={item.drawing === 'highlighter' ? 16 : item.drawing === 'tape' ? 10 : 2}
        opacity={item.drawing === 'highlighter' ? 0.28 : 1}
        strokeDasharray={item.drawing === 'tape' ? '6 2' : undefined}
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      {item.text && !editing && (
        <text
          x={width / 2}
          y={height / 2}
          textAnchor='middle'
          className='fill-textColor text-small'
        >
          {item.text}
        </text>
      )}
    </g>
  );
}

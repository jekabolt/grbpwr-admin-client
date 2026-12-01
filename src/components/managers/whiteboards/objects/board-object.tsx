import { memo } from 'react';
import { BoardObject, colors, Shape } from '../model/objects';

const paths: Record<Shape, string> = {
  Rectangle: 'M1 1H99V99H1Z',
  'Rounded rectangle': 'M10 1H90Q99 1 99 10V90Q99 99 90 99H10Q1 99 1 90V10Q1 1 10 1Z',
  Ellipse: 'M50 1a49 49 0 1 1 0 98a49 49 0 1 1 0 -98',
  Diamond: 'M50 1L99 50 50 99 1 50Z',
  Triangle: 'M50 1L99 99H1Z',
  Hexagon: 'M25 1H75L99 50 75 99H25L1 50Z',
  Pentagon: 'M50 1L99 38 80 99H20L1 38Z',
  Octagon: 'M30 1H70L99 30V70L70 99H30L1 70V30Z',
  Parallelogram: 'M25 1H99L75 99H1Z',
  Trapezoid: 'M20 1H80L99 99H1Z',
  Star: 'M50 1L64 34 99 38 72 61 80 99 50 80 20 99 28 61 1 38 36 34Z',
  Arrow: 'M1 32H60V1L99 50 60 99V68H1Z',
  Cylinder: 'M1 15C1 -3 99 -3 99 15V85C99 103 1 103 1 85ZM1 15C1 33 99 33 99 15',
  Document: 'M1 1H99V85Q75 72 50 87T1 92Z',
};
export const ObjectView = memo(function ObjectView({
  item,
  selected,
  editing,
}: {
  item: BoardObject;
  selected: boolean;
  editing: boolean;
}) {
  const { kind, width, height } = item;
  const inset = kind === 'shape' ? width * 0.2 : 8;
  return (
    <g transform={`translate(${item.x} ${item.y})`} data-object={item.id} aria-label={kind}>
      <rect
        width={width}
        height={height}
        fill={kind === 'sticky' ? colors[item.color] : 'transparent'}
      />
      {kind === 'shape' && (
        <svg width={width} height={height} viewBox='0 0 100 100' preserveAspectRatio='none'>
          <path
            d={paths[item.shape]}
            className='fill-bgColor stroke-textColor'
            vectorEffect='non-scaling-stroke'
          />
        </svg>
      )}
      {!editing && (
        <foreignObject
          x={inset}
          width={Math.max(1, width - 2 * inset)}
          height={height}
          pointerEvents='none'
        >
          <div
            className={`flex h-full flex-col overflow-hidden whitespace-pre-wrap break-words py-2 text-reading ${kind === 'shape' ? 'justify-center text-center' : ''}`}
          >
            {item.text}
            {kind === 'sticky' && <small className='mt-auto pt-2 text-micro'>{item.author}</small>}
          </div>
        </foreignObject>
      )}
      {selected && (
        <rect
          width={width}
          height={height}
          fill='none'
          className='stroke-highlightColor'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
    </g>
  );
});

import type { ReactNode } from 'react';
import { boardPaints, type BoardObject } from '../model/objects';
import { RichText } from './rich-text';

export type ViewProps = { item: BoardObject; selected: boolean; editing: boolean };

export function Frame({
  item,
  selected,
  children,
  fill = 'transparent',
  outlined = false,
}: ViewProps & { children?: ReactNode; fill?: string; outlined?: boolean }) {
  return (
    <g transform={`translate(${item.x} ${item.y})`} data-object={item.id} aria-label={item.kind}>
      <rect
        width={item.width}
        height={item.height}
        className={outlined ? 'stroke-borderColor fill-bgColor' : undefined}
        style={{ fill: outlined && fill === 'transparent' ? undefined : fill }}
      />
      {children}
      {selected && (
        <rect
          width={item.width}
          height={item.height}
          fill='none'
          className='stroke-(--fj-select)'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
    </g>
  );
}
export function Caption({
  item,
  editing,
  inset = 8,
  className = '',
  footer,
}: ViewProps & { inset?: number; className?: string; footer?: ReactNode }) {
  if (editing) return null;
  return (
    <foreignObject
      x={inset}
      width={Math.max(1, item.width - 2 * inset)}
      height={item.height}
      pointerEvents='none'
    >
      <div
        style={{ textAlign: item.alignment, color: item.textColor ?? boardPaints.Black }}
        className={`flex h-full flex-col overflow-hidden whitespace-pre-wrap break-words py-2 text-reading ${className}`}
      >
        <span>
          <RichText text={item.text} marks={item.marks} />
        </span>
        {footer}
      </div>
    </foreignObject>
  );
}

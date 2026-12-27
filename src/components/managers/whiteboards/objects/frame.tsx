import type { ReactNode } from 'react';
import { boardPaints, type BoardObject } from '../model/objects';
import { RichText } from './rich-text';
import { textStyle } from '../model/text';

export type ViewProps = { item: BoardObject; selected: boolean; editing: boolean };

export function Frame({
  item,
  selected,
  children,
  fill = 'transparent',
  outlined = false,
  raised = false,
}: ViewProps & { children?: ReactNode; fill?: string; outlined?: boolean; raised?: boolean }) {
  return (
    <g transform={`translate(${item.x} ${item.y})`} data-object={item.id} aria-label={item.kind}>
      <rect
        width={item.width}
        height={item.height}
        className={outlined ? 'stroke-borderColor fill-bgColor' : undefined}
        style={{
          fill: outlined && fill === 'transparent' ? undefined : fill,
          // FigJam lifts a sticky off the board with a soft two-layer shadow.
          filter: raised
            ? 'drop-shadow(0 1px 3px rgb(0 0 0 / 0.1)) drop-shadow(0 3px 8px rgb(0 0 0 / 0.1))'
            : undefined,
        }}
      />
      {children}
      {selected && (
        <rect
          width={item.width}
          height={item.height}
          fill='none'
          className='stroke-highlightColor'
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
        style={{
          ...textStyle(item),
          textAlign: item.alignment,
          color: item.textColor ?? boardPaints.Black,
        }}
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

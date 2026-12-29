import type { ReactNode } from 'react';
import { boardPaints, type BoardObject } from '../model/objects';
import type { shapeTextBox } from './shape';
import { RichText } from './rich-text';
import { stickyPlaceholder, stickyStrip, textStyle } from '../model/text';

export type ViewProps = {
  item: BoardObject;
  selected: boolean;
  editing: boolean;
  preview?: boolean;
  imageLevel?: number;
};

export function Frame({
  item,
  selected,
  children,
  background,
  preview,
  outlined = false,
}: ViewProps & { children?: ReactNode; background?: ReactNode; outlined?: boolean }) {
  return (
    <g
      transform={`translate(${item.x} ${item.y})`}
      data-object={preview ? undefined : item.id}
      aria-label={item.kind}
    >
      {background ?? (
        <rect
          width={item.width}
          height={item.height}
          className={outlined ? 'stroke-borderColor fill-bgColor' : 'fill-transparent'}
        />
      )}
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
  preview,
  textBox,
  className = '',
  footer,
}: ViewProps & {
  textBox?: ReturnType<typeof shapeTextBox>;
  className?: string;
  footer?: ReactNode;
}) {
  if (editing && !footer) return null;
  const hint = item.kind === 'sticky' && !preview && !item.text;
  return (
    <foreignObject
      x={textBox?.x ?? 8}
      width={textBox?.width ?? Math.max(1, item.width - 16)}
      height={item.height}
      pointerEvents='none'
    >
      <div
        style={{
          ...textStyle(item),
          paddingTop: item.kind === 'sticky' ? stickyStrip(item) + 8 : textBox?.top,
          paddingBottom: textBox?.bottom,
          whiteSpace: item.autoWidth ? 'pre' : undefined,
          textAlign: item.alignment ?? (item.kind === 'shape' ? 'left' : undefined),
          color: item.textColor ?? boardPaints.Black,
        }}
        className={`flex h-full flex-col overflow-hidden whitespace-pre-wrap break-words py-2 text-reading ${className}`}
      >
        {!editing &&
          (hint ? (
            <span aria-hidden className='min-h-0 overflow-hidden text-textColor/40'>
              {stickyPlaceholder}
            </span>
          ) : (
            <span
              className={textBox && 'overflow-hidden'}
              style={
                textBox && {
                  ...textBox.style,
                  display: '-webkit-box',
                  WebkitBoxOrient: 'vertical',
                  WebkitLineClamp: textBox.lines,
                }
              }
            >
              <RichText text={item.text} marks={item.marks} />
            </span>
          ))}
        {footer}
      </div>
    </foreignObject>
  );
}

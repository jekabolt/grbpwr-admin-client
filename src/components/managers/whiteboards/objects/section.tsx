import { createContext, useContext, type ReactNode } from 'react';
import { boardPaints, colors, sectionPaints, type BoardObject } from '../model/objects';
import type { ViewProps } from './frame';

export const sectionDefaults = () => ({ width: 640, height: 400, text: 'Section' });

/** The camera zoom, for the parts of a section FigJam keeps at a fixed screen size. */
export const BoardZoom = createContext(1);

/** A swatch gives the pale fill and the border; a border picked on its own overrides the latter. */
export function sectionColors(item: BoardObject) {
  const pair = item.fill ? sectionPaints[item.fill.toLowerCase()] : undefined;
  return {
    fill: pair?.fill ?? item.fill ?? boardPaints.White,
    stroke: item.stroke ?? pair?.stroke ?? colors.Gray,
  };
}

// The title tag takes the border's colour; on a dark border its text turns white.
export function tagText(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4 ? boardPaints.White : boardPaints.Black;
}

export const TAG =
  'inline-flex h-6 max-w-full items-center truncate border border-borderColor px-1.5 text-small leading-6 font-semibold';

/**
 * World-placed, screen-sized. As in FigJam, a top-level section wears its tag above its top edge
 * (8 px gap, flush left); zoomed out past a third, and in a nested section, it moves 8 px inside.
 */
export function Screen({ item, children }: { item: BoardObject; children: ReactNode }) {
  const zoom = useContext(BoardZoom);
  const above = !item.sectionId && zoom >= 1 / 3;
  return (
    <foreignObject
      x={item.x}
      y={above ? item.y - 32 / zoom : item.y}
      width={item.width}
      height={(above ? 32 : 40) / zoom}
    >
      <div
        className={above ? 'pb-2' : 'p-2'}
        style={{
          width: item.width * zoom,
          transform: `scale(${1 / zoom})`,
          transformOrigin: '0 0',
        }}
      >
        {children}
      </div>
    </foreignObject>
  );
}

export function SectionView({ item, selected, editing, preview }: ViewProps) {
  const zoom = useContext(BoardZoom);
  const { fill, stroke } = sectionColors(item);
  const hidden = !!item.contentsHidden;
  const hatch = `section-hatch-${item.id}`;
  return (
    <g data-object={preview ? undefined : item.id} aria-label='section'>
      {hidden && (
        <defs>
          <pattern
            id={hatch}
            width={10 / zoom}
            height={10 / zoom}
            patternUnits='userSpaceOnUse'
            patternTransform='rotate(45)'
          >
            <rect width={10 / zoom} height={10 / zoom} className='fill-pageBg' />
            <line y2={10 / zoom} className='stroke-hairline' strokeWidth={3 / zoom} />
          </pattern>
        </defs>
      )}
      <rect
        x={item.x}
        y={item.y}
        width={item.width}
        height={item.height}
        fill={hidden ? `url(#${hatch})` : fill}
        stroke={item.strokeStyle === 'None' ? 'none' : hidden ? colors.Gray : stroke}
        strokeWidth={2}
        strokeDasharray={item.strokeStyle === 'Dashed' ? '16 10' : undefined}
      />
      {hidden && (
        // FigJam's closed eye, centred, at a fixed screen size.
        <path
          transform={`translate(${item.x + item.width / 2} ${item.y + item.height / 2}) scale(${1 / zoom})`}
          d='M-28 -8q28 22 56 0M-22 -3l-6 5M-9 3l-2 7M9 3l2 7M22 -3l6 5'
          fill='none'
          className='stroke-labelColor'
          strokeWidth={3}
          strokeLinecap='round'
          pointerEvents='none'
        />
      )}
      {!editing && (zoom >= 0.1 || item.width * zoom >= 48) && (
        <Screen item={item}>
          <span
            className={TAG}
            style={
              hidden
                ? { background: 'var(--color-pageBg)', color: 'var(--color-labelColor)' }
                : { background: stroke, color: tagText(stroke) }
            }
          >
            {item.text || 'Section'}
          </span>
        </Screen>
      )}
      {selected && (
        <rect
          x={item.x}
          y={item.y}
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

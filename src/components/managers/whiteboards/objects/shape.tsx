import { useContext } from 'react';
import { BoardZoom } from './section';
import { Frame, Caption, type ViewProps } from './frame';
import { boardPaints, type BoardObject, type Shape } from '../model/objects';
import { textStyle } from '../model/text';

export const shapePaths: Record<Shape, string> = {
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
  'Downward triangle': 'M1 1H99L50 99Z',
  Plus: 'M35 1H65V35H99V65H65V99H35V65H1V35H35Z',
  'Left arrow': 'M99 32H40V1L1 50 40 99V68H99Z',
  Chevron: 'M1 1H75L99 50 75 99H1L25 50Z',
  'Speech bubble': 'M1 1H99V75H40L20 99V75H1Z',
  'Left parallelogram': 'M1 1H75L99 99H25Z',
  'Horizontal cylinder': 'M15 1H85C103 1 103 99 85 99H15C-3 99 -3 1 15 1ZM85 1C67 1 67 99 85 99',
  File: 'M1 1H70L99 30V99H1ZM70 1V30H99',
  Folder: 'M1 1H40L50 12H99V99H1Z',
  'Multiple documents': 'M13 1H99V78H13ZM7 6H93V88H7ZM1 12H87V99H1Z',
  'Predefined process': 'M1 1H99V99H1ZM12 1V99M88 1V99',
  Shield: 'M1 1H99V60L50 99 1 60Z',
  'Manual input': 'M1 20L99 1V99H1Z',
  'Internal storage': 'M1 1H99V99H1ZM1 20H99M20 1V99',
  Or: 'M50 1a49 49 0 1 1 0 98a49 49 0 1 1 0 -98M50 1V99M1 50H99',
  'Summing junction': 'M50 1a49 49 0 1 1 0 98a49 49 0 1 1 0 -98M15 15L85 85M85 15L15 85',
};
/** FigJam's names where ours differ (stored documents keep the old ones). */
export const shapeNames: Partial<Record<Shape, string>> = {
  Rectangle: 'Square',
  Arrow: 'Right arrow',
  Parallelogram: 'Right-leaning parallelogram',
  'Left parallelogram': 'Left-leaning parallelogram',
  'Downward triangle': 'Downward-pointing triangle',
};

// Keep explicit outlines and legacy unfilled shapes visible.
export const shapeLineStyle = (item: BoardObject) =>
  item.strokeStyle ?? (item.stroke || item.fillOpacity === 0 ? 'Solid' : 'None');

// The SVG label and the text editor must use the same area inside each silhouette.
export function shapeTextBox(item: BoardObject) {
  const { shape, width, height } = item;
  const requested = textStyle(item);
  const box = (x: number, top: number, bottom = top, right = x) => {
    const room = Math.max(1, Math.floor(height - top - bottom));
    const innerWidth = Math.max(1, width - x - right);
    // Keep at least one glyph visible in a compressed shape. Resizing it back
    // restores the chosen size because the stored font size never changes.
    const leading = requested.lineHeight ?? 1.5;
    const fontSize = Math.min(requested.fontSize, innerWidth, room / leading);
    const line = Math.max(1, Math.round(fontSize * leading));
    const lines = Math.max(1, Math.floor(room / line));
    return {
      x,
      width: innerWidth,
      top,
      bottom,
      lines,
      style: { fontSize, lineHeight: `${line}px`, maxHeight: lines * line },
    };
  };
  switch (shape) {
    case 'Rectangle':
    case 'Rounded rectangle':
      return box(8, 8);
    case 'Speech bubble':
      return box(8, 8, height * 0.25 + 8);
    case 'Triangle':
      return box(width * 0.28, height * 0.48, 8);
    case 'Diamond':
      return box(width * 0.26, height * 0.26);
    case 'Arrow':
    case 'Left arrow': {
      // At y=34 and y=66 the sloped tip starts about 14% in from the edge.
      const tip = Math.max(8, width * 0.17);
      const side = height * 0.34;
      return shape === 'Arrow' ? box(8, side, side, tip) : box(tip, side, side, 8);
    }
    default:
      return box(width * 0.2, height * 0.15);
  }
}
export const shapeDefaults = () => ({ width: 176, height: 176 });
export function ShapeView(props: ViewProps) {
  const { item } = props;
  return (
    <Frame {...props}>
      <ShapeGeometry item={item} />
      {item.text && (
        <Caption
          {...props}
          textBox={shapeTextBox(item)}
          className={
            item.verticalAlignment === 'bottom'
              ? 'justify-end'
              : item.verticalAlignment === 'middle'
                ? 'justify-center'
                : 'justify-start'
          }
        />
      )}
    </Frame>
  );
}

// Only shape outlines need the zoom correction. Inheriting it from the SVG
// root invalidates styles on every sticker, text run and table cell on pinch.
function ShapeGeometry({ item }: Pick<ViewProps, 'item'>) {
  const { width, height } = item;
  const zoom = useContext(BoardZoom);
  return (
    <svg width={width} height={height} viewBox='0 0 100 100' preserveAspectRatio='none'>
      <path
        d={shapePaths[item.shape]}
        style={{
          fill: item.fill ?? boardPaints.White,
          fillOpacity: item.fillOpacity,
          stroke:
            shapeLineStyle(item) === 'None' ? 'none' : item.stroke ?? boardPaints['Dark gray'],
          // A non-scaling stroke is drawn in screen pixels; the canvas zoom brings it back to
          // the 4 board units FigJam uses, so the outline thickens with the shape on zoom.
          strokeWidth: 4 * zoom,
          strokeDasharray:
            item.strokeStyle === 'Dashed'
              ? '6 4'
              : item.strokeStyle === 'Dotted'
                ? '1 3'
                : undefined,
        }}
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}

export function ShapeIcon({ shape, size = 16 }: { shape: Shape; size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox='-4 -4 108 108' fill='none'>
      <path
        d={shapePaths[shape]}
        stroke='currentColor'
        strokeWidth='1.5'
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}

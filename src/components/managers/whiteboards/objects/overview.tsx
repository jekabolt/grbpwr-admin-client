import { memo, useEffect, useState } from 'react';
import { boardPaints, colors, type BoardObject } from '../model/objects';
import { textSize, stickyStrip } from '../model/text';
import { turn } from './board-object';
import { shapeLineStyle } from './shape';
import { monsterStamp } from '../model/stamps';
import { MonsterStampArt } from './monster-stamp';

// Downgrade immediately when zooming out, but keep the same SVG subtree
// through a pinch that moves back and forth across a detail threshold.
export function useOverviewDetail(count: number, zoom: number) {
  const target = count < 128 || zoom >= 0.55 ? 1 : 2 ** (Math.ceil(4 * Math.log2(zoom)) / 4);
  const [settled, setSettled] = useState(target);
  useEffect(() => {
    if (target === settled) return;
    if (target < settled || count < 128) {
      setSettled(target);
      return;
    }
    const timer = window.setTimeout(() => setSettled(target), 160);
    return () => window.clearTimeout(timer);
  }, [target, settled, zoom, count]);
  return count < 128 ? 1 : Math.min(target, settled);
}

/** Under two screen pixels: at the far zooms a large board needs, thousands of these add up. */
export const speck = (item: Pick<BoardObject, 'width' | 'height'>, zoom: number) =>
  zoom < 0.1 && Math.max(item.width, item.height) * zoom < 2;

export function overview(item: BoardObject, zoom: number) {
  if (zoom >= 0.55) return false;
  if (item.kind === 'stamp') return item.width * zoom <= 24 && !!monsterStamp(item.monsterStamp);
  if (
    item.kind === 'shape' &&
    (item.shape !== 'Rectangle' || ['Dashed', 'Dotted'].includes(shapeLineStyle(item)))
  )
    return false;
  return (
    (item.kind === 'text' || item.kind === 'sticky' || item.kind === 'shape') &&
    (!item.text || textSize(item) * zoom < 5)
  );
}

// Preserve the actual hit box and paint order. Below a legible font size
// a few ink strokes show the amount of text without laying out HTML.
export const OverviewObject = memo(function OverviewObject({
  item,
  symbol,
}: {
  item: BoardObject;
  symbol?: string;
}) {
  const { x, y, width: w, height: h, kind } = item;
  const transform = item.rotation ? turn(item) : undefined;
  const note = kind === 'sticky';
  const shape = kind === 'shape';
  const fold = note ? stickyStrip(item) : 0;
  const pad = Math.min(8, w / 6, h / 6);
  const line = Math.min(textSize(item), h / 2);
  const room = Math.max(0, w - 2 * pad);
  const chars = Math.max(1, Math.floor(room / Math.max(1, line * 0.6)));
  const rows = Math.min(
    4,
    Math.ceil(item.text.length / chars),
    Math.floor((h - fold) / Math.max(1, line)),
  );
  return (
    <g transform={transform} data-object={item.id} aria-label={kind} data-overview=''>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        fill={note ? colors[item.color] : shape ? item.fill ?? boardPaints.White : 'transparent'}
        fillOpacity={shape ? item.fillOpacity : undefined}
        stroke={
          shape && shapeLineStyle(item) !== 'None'
            ? item.stroke ?? boardPaints['Dark gray']
            : 'none'
        }
        strokeWidth={4}
      />
      {symbol ? (
        <g data-stamp-art={w} pointerEvents='none'>
          <use href={'#' + symbol} x={x} y={y} width={w} height={h} />
        </g>
      ) : (
        rows > 0 && (
          <path
            pointerEvents='none'
            stroke={item.textColor ?? boardPaints.Black}
            strokeOpacity={0.45}
            strokeWidth={line * 0.22}
            d={Array.from(
              { length: rows },
              (_, i) =>
                'M' +
                (x + pad) +
                ' ' +
                (y + fold + line * (i + 0.58)) +
                'h' +
                Math.min(room, (item.text.length - i * chars) * line * 0.6),
            ).join('')}
          />
        )
      )}
    </g>
  );
});

export function StampSymbol({ id, item }: { id: string; item: BoardObject }) {
  const stamp = monsterStamp(item.monsterStamp);
  return stamp ? (
    <symbol id={id} viewBox='0 0 100 100' overflow='visible'>
      <MonsterStampArt
        stamp={stamp}
        text={item.text}
        look={item.stampLook}
        size={100}
        outline
        still
      />
    </symbol>
  ) : null;
}

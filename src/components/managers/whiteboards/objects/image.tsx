import { useId } from 'react';
import type { Rect } from '../model/camera';
import { fullImage } from '../model/image';
import type { BoardObject } from '../model/objects';
import type { ViewProps } from './frame';

export const imageDefaults = () => ({ width: 240, height: 48 });

/** The whole oriented picture laid out at `full`: quarter turns about its centre, then mirrors. */
export function Picture({
  item,
  full,
  opacity,
}: {
  item: BoardObject;
  full: Rect;
  opacity?: number;
}) {
  const turn = item.imageTurn ?? 0;
  const cx = full.x + full.width / 2;
  const cy = full.y + full.height / 2;
  const width = turn % 2 ? full.height : full.width;
  const height = turn % 2 ? full.width : full.height;
  return (
    <image
      x={cx - width / 2}
      y={cy - height / 2}
      width={width}
      height={height}
      href={item.imageSrc}
      opacity={opacity}
      preserveAspectRatio='none'
      transform={`translate(${cx} ${cy}) scale(${item.flipX ? -1 : 1} ${item.flipY ? -1 : 1}) rotate(${turn * 90}) translate(${-cx} ${-cy})`}
    />
  );
}

export function Window({ item, box }: { item: BoardObject; box: Rect }) {
  return item.imageShape === 'circle' ? (
    <ellipse
      cx={box.x + box.width / 2}
      cy={box.y + box.height / 2}
      rx={box.width / 2}
      ry={box.height / 2}
    />
  ) : (
    <rect x={box.x} y={box.y} width={box.width} height={box.height} />
  );
}

export function ImageView({ item, editing, selected }: ViewProps) {
  const clip = useId();
  // The crop editor draws the picture itself while it is open.
  if (editing) return null;
  const pad = 8;
  return (
    <g data-object={item.id} role='img' aria-label={item.alt || 'Image'}>
      {item.imageBorder && (
        <rect
          x={item.x - pad}
          y={item.y - pad}
          width={item.width + pad * 2}
          height={item.height + pad * 2}
          rx={4}
          className='fill-(--fj-surface) stroke-(--fj-line)'
          strokeWidth={1}
          vectorEffect='non-scaling-stroke'
          style={{ filter: 'drop-shadow(0 1px 3px rgb(0 0 0 / 0.1))' }}
        />
      )}
      <clipPath id={clip}>
        <Window item={item} box={item} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <Picture item={item} full={fullImage(item)} />
      </g>
      {selected && (
        <rect
          x={item.x}
          y={item.y}
          width={item.width}
          height={item.height}
          className='pointer-events-none fill-none stroke-(--fj-select)'
          vectorEffect='non-scaling-stroke'
        />
      )}
    </g>
  );
}

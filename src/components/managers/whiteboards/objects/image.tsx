import { useContext, useId } from 'react';
import { BoardZoom } from './section';
import { imageLevel } from '../api/media';
import { usePicture } from './use-picture';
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
  level = 0,
}: {
  item: BoardObject;
  full: Rect;
  opacity?: number;
  level?: number;
}) {
  const url = usePicture(item.imageSrc, level);
  if (!url) return <rect {...full} className='fill-borderColor' opacity={0.35} />;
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
      href={url}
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
  const zoom = useContext(BoardZoom);
  const full = fullImage(item);
  const level = imageLevel(
    Math.max(full.width, full.height) * zoom * (globalThis.devicePixelRatio || 1),
  );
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
          className='fill-bgColor stroke-borderColor'
          strokeWidth={1}
          vectorEffect='non-scaling-stroke'
        />
      )}
      <clipPath id={clip}>
        <Window item={item} box={item} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <Picture item={item} full={full} level={level} />
      </g>
      {selected && (
        <rect
          x={item.x}
          y={item.y}
          width={item.width}
          height={item.height}
          className='pointer-events-none fill-none stroke-highlightColor'
          vectorEffect='non-scaling-stroke'
        />
      )}
    </g>
  );
}

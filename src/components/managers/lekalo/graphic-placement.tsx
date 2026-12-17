import { useId, useRef, useState, type PointerEvent } from 'react';
import type { ShirtArtworkImage, ShirtArtworkPiece } from './artwork';
import type { ShirtPrintPlacement } from './print-placement';

export function ShirtGraphicPlacement({
  piece,
  image,
  placement,
  active,
  onActivate,
  onCommit,
}: {
  piece: ShirtArtworkPiece;
  image: ShirtArtworkImage;
  placement: ShirtPrintPlacement;
  active: boolean;
  onActivate: () => void;
  onCommit: (placement: ShirtPrintPlacement) => void;
}) {
  const id = useId();
  const [offset, setOffset] = useState<{ x: number; y: number }>();
  const drag = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
  const { minX, minY, maxX, maxY } = piece.boundsMm;
  const x = (minX + maxX) / 2 + placement.xMm + (offset?.x ?? 0);
  const y = -(minY + maxY) / 2 - placement.yMm + (offset?.y ?? 0);
  const transform = `translate(${x} ${y}) rotate(${-placement.rotationDeg}) scale(${placement.flipX ? -1 : 1} ${placement.flipY ? -1 : 1})`;
  const width = placement.widthMm,
    height = placement.heightMm;
  const coordinates = (event: PointerEvent<SVGGElement>) => {
    const matrix = event.currentTarget.getScreenCTM();
    return matrix && new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  };
  return (
    <g
      data-graphic-placement={piece.pieceId}
      className='cursor-move touch-none'
      onPointerDown={(event) => {
        if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return;
        const point = coordinates(event);
        if (!point) return;
        event.stopPropagation();
        onActivate();
        drag.current = { id: event.pointerId, x: point.x, y: point.y };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current,
          point = coordinates(event);
        if (start?.id !== event.pointerId || !point) return;
        event.stopPropagation();
        setOffset({ x: point.x - start.x, y: point.y - start.y });
      }}
      onPointerUp={(event) => {
        const start = drag.current,
          point = coordinates(event);
        if (start?.id !== event.pointerId) return;
        event.stopPropagation();
        drag.current = undefined;
        setOffset(undefined);
        if (point && Math.hypot(point.x - start.x, point.y - start.y) > 0.1)
          onCommit({
            ...placement,
            xMm: placement.xMm + point.x - start.x,
            yMm: placement.yMm - point.y + start.y,
          });
      }}
      onLostPointerCapture={() => {
        drag.current = undefined;
        setOffset(undefined);
      }}
      onPointerCancel={() => {
        drag.current = undefined;
        setOffset(undefined);
      }}
    >
      <defs>
        <clipPath id={`${id}-piece`}>
          <path d={piece.cutPath} clipRule='evenodd' />
        </clipPath>
        {placement.repeat && (
          <pattern
            id={`${id}-repeat`}
            x={-width / 2}
            y={-height / 2}
            width={width}
            height={height}
            patternUnits='userSpaceOnUse'
            patternTransform={transform}
          >
            <image href={image.imageUrl} width={width} height={height} />
          </pattern>
        )}
      </defs>
      <g clipPath={`url(#${id}-piece)`}>
        {placement.repeat ? (
          <rect
            x={minX}
            y={-maxY}
            width={maxX - minX}
            height={maxY - minY}
            fill={`url(#${id}-repeat)`}
          />
        ) : (
          <image
            href={image.imageUrl}
            x={-width / 2}
            y={-height / 2}
            width={width}
            height={height}
            transform={transform}
          />
        )}
        {!placement.repeat && (
          <rect
            data-graphic-hit=''
            x={-width / 2}
            y={-height / 2}
            width={width}
            height={height}
            transform={transform}
            fill='transparent'
            pointerEvents='all'
          />
        )}
      </g>
      {active && !placement.repeat && (
        <rect
          x={-width / 2}
          y={-height / 2}
          width={width}
          height={height}
          transform={transform}
          fill='none'
          stroke='var(--color-highlightColor)'
          strokeDasharray='4 3'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
    </g>
  );
}

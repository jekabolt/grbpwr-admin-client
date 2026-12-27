import { useId, useRef, useState, type PointerEvent } from 'react';
import { handleTarget, type Rect } from '../model/camera';
import { cropTo, fullImage, panImage, resizeCrop, type Handle } from '../model/image';
import type { BoardObject } from '../model/objects';
import { Picture, Window } from '../objects/image';

// FigJam's crop mode: the whole picture shows faded behind the window; the window's edges and
// corners crop, dragging anywhere else slides the picture. One undo step per drag.

const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CURSORS: Record<Handle, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
};

export function ImageCrop({
  item,
  zoom,
  commit,
}: {
  item: BoardObject;
  zoom: number;
  commit: (patch: Partial<BoardObject>) => void;
}) {
  const clip = useId();
  const start = useRef<{
    pointerId: number;
    x: number;
    y: number;
    box: Rect;
    full: Rect;
    handle?: Handle;
  } | null>(null);
  const [draft, setDraft] = useState<{ box: Rect; full: Rect } | null>(null);
  const box = draft?.box ?? item;
  const full = draft?.full ?? fullImage(item);
  const u = 1 / zoom;

  const down = (handle?: Handle) => (e: PointerEvent<SVGElement>) => {
    e.stopPropagation();
    if (e.button !== 0 || !e.isPrimary || start.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, box, full, handle };
  };
  const position = (e: PointerEvent<SVGElement>) => {
    const from = start.current;
    if (!from || e.pointerId !== from.pointerId) return;
    const dx = (e.clientX - from.x) * u;
    const dy = (e.clientY - from.y) * u;
    return from.handle
      ? { box: resizeCrop(from.box, from.full, from.handle, dx, dy), full: from.full }
      : { box: from.box, full: panImage(from.box, from.full, dx, dy) };
  };
  const move = (e: PointerEvent<SVGElement>) => {
    const next = position(e);
    if (next) setDraft(next);
  };
  const cancel = (e: PointerEvent<SVGElement>) => {
    if (start.current?.pointerId !== e.pointerId) return;
    start.current = null;
    setDraft(null);
  };
  const up = (e: PointerEvent<SVGElement>) => {
    const next = position(e);
    const from = start.current;
    if (!next || !from) return;
    cancel(e);
    if (
      next.box.x !== from.box.x ||
      next.box.y !== from.box.y ||
      next.box.width !== from.box.width ||
      next.box.height !== from.box.height ||
      next.full.x !== from.full.x ||
      next.full.y !== from.full.y
    )
      commit(cropTo(next.box, next.full));
  };
  const events = {
    onPointerMove: move,
    onPointerUp: up,
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
  };

  const at = (handle: Handle) => ({
    x: box.x + (handle.includes('w') ? 0 : handle.includes('e') ? box.width : box.width / 2),
    y: box.y + (handle.includes('n') ? 0 : handle.includes('s') ? box.height : box.height / 2),
  });

  return (
    <g aria-label='Crop image'>
      <g className='cursor-move' onPointerDown={down()} {...events}>
        <Picture item={item} full={full} opacity={0.35} />
        <clipPath id={clip}>
          <Window item={item} box={box} />
        </clipPath>
        <g clipPath={`url(#${clip})`}>
          <Picture item={item} full={full} />
        </g>
      </g>
      <rect
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        className='fill-none stroke-highlightColor'
        vectorEffect='non-scaling-stroke'
        pointerEvents='none'
      />
      {HANDLES.map((handle) => {
        const p = at(handle);
        const corner = handle.length === 2;
        const unit = Math.min(u, box.width / 48, box.height / 48);
        const sx = handle.includes('w') ? 1 : -1;
        const sy = handle.includes('n') ? 1 : -1;
        const d = corner
          ? `M${p.x} ${p.y + sy * 12 * unit}V${p.y}H${p.x + sx * 12 * unit}`
          : handle === 'n' || handle === 's'
            ? `M${p.x - 8 * unit} ${p.y}h${16 * unit}`
            : `M${p.x} ${p.y - 8 * unit}v${16 * unit}`;
        return (
          <g
            key={handle}
            role='button'
            aria-label={`Crop ${handle}`}
            style={{ cursor: CURSORS[handle] }}
            onPointerDown={down(handle)}
            {...events}
          >
            <rect {...handleTarget(box, handle, zoom)} className='fill-transparent' />
            <path
              d={d}
              className='fill-none stroke-highlightColor'
              pointerEvents='none'
              strokeWidth={4 * unit}
              strokeLinecap='square'
            />
          </g>
        );
      })}
    </g>
  );
}

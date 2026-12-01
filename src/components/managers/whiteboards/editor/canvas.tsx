import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from 'lib/utility';
import { Button, Select, Text, Textarea } from 'ui';
import { gridStep, screenToWorld, visibleWorld, Point } from '../model/camera';
import { ToolDock } from './tool-dock';
import { typing, useCamera } from './use-camera';
import { ZoomControl } from './zoom-control';

import type { Whiteboard } from '../api/types';
import {
  bounds,
  BoardObject,
  colors,
  createObject,
  intersects,
  ObjectKind,
  reorder,
  Shape,
  shapes,
} from '../model/objects';
import { ObjectView } from '../objects/board-object';
import { useObjectDocument } from './use-object-document';
import { useObjectGestures } from './use-object-gestures';

/**
 * The infinite canvas: a dot grid that moves with the camera, one SVG world layer under a single
 * transform, with the readout, tools and zoom controls above it.
 */
export function Canvas({
  board,
  author,
  writable,
}: {
  board: Whiteboard;
  author: string;
  writable: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const doc = useObjectDocument(board, writable);
  const [selected, select] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const textGroup = useRef(Symbol());
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const selection = useMemo(
    () => doc.objects.filter((o) => selectedIds.has(o.id)),
    [doc.objects, selectedIds],
  );
  const allBounds = useMemo(() => bounds(doc.objects), [doc.objects]);
  const frame = useMemo(() => bounds(selection), [selection]);
  const movableFrame = useMemo(() => bounds(selection.filter((o) => !o.locked)), [selection]);
  const cam = useCamera(viewport, allBounds, frame, writable);
  const gesture = useObjectGestures(doc, selected, select, author);
  const active = writable ? doc.objects.find((o) => o.id === editing && !o.locked) : undefined;
  const single = selection.length === 1 ? selection[0] : undefined;
  const startEditing = (id: string) => {
    textGroup.current = Symbol();
    setEditing(id);
  };
  function place(kind: ObjectKind, point: Point) {
    const item = createObject(kind, point, author);
    if (doc.commit([...doc.current.current, item])) {
      select([item.id]);
      cam.setTool('select');
      startEditing(item.id);
    }
  }
  function changeSelected(change: Partial<BoardObject>, includeLocked = false) {
    doc.commit(
      doc.current.current.map((o) =>
        selected.includes(o.id) && (!o.locked || includeLocked) ? { ...o, ...change } : o,
      ),
    );
  }
  const point = (e: { clientX: number; clientY: number }) => {
    const rect = viewport.current!.getBoundingClientRect();
    return screenToWorld(cam.camera, { x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        typing(e.target) ||
        gesture.active.current ||
        (e.target instanceof Element && e.target.closest('[role="listbox"],[role="option"]'))
      )
        return;
      const mod = e.metaKey || e.ctrlKey;
      const ids = new Set(selected);
      const items = doc.current.current;
      const selectedMovable = items.filter((o) => ids.has(o.id) && !o.locked);
      if (e.key === 'Escape') {
        select([]);
        cam.setTool('select');
        return;
      }
      if (!writable) return;
      if (mod && e.code === 'KeyZ') {
        e.preventDefault();
        doc.undo(e.shiftKey);
        return;
      }
      if (!selectedMovable.length) return;
      if (mod && e.code === 'KeyD') {
        e.preventDefault();
        const copies = selectedMovable.map((o) => ({
          ...o,
          id: crypto.randomUUID(),
          author,
          x: o.x + 24,
          y: o.y + 24,
        }));
        if (doc.commit([...items, ...copies])) select(copies.map((o) => o.id));
      } else if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
        e.preventDefault();
        doc.commit(reorder(items, ids, e.code === 'BracketRight', mod));
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (doc.commit(items.filter((o) => !ids.has(o.id) || o.locked))) select([]);
      } else if (e.key === 'Enter' && single && !single.locked) {
        e.preventDefault();
        startEditing(single.id);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const visibleObjects = useMemo(() => {
    const visible = visibleWorld(cam.camera, cam.size);
    return doc.objects.filter((o) => intersects(o, visible) || o.id === editing);
  }, [cam.camera, cam.size, doc.objects, editing]);

  // useId's characters (colons, guillemets) vary by React version; url(#…) wants a plain name.
  const gridId = `wb-grid-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { camera } = cam;

  // The grid is one SVG pattern tile, not a dot per cell: thousands of dots for the price of one,
  // and nothing to re-lay out. Its offset is the world origin's screen position, wrapped into a cell.
  const step = gridStep(camera.zoom);
  const ox = (((-camera.x * camera.zoom) % step) + step) % step;
  const oy = (((-camera.y * camera.zoom) % step) + step) % step;

  // The readout follows the cursor; with the cursor off the canvas it shows the view's centre.
  const at = screenToWorld(camera, cam.cursor ?? { x: cam.size.width / 2, y: cam.size.height / 2 });

  return (
    <div
      ref={viewport}
      data-testid='whiteboard-canvas'
      className={cn(
        'relative flex-1 touch-none select-none overflow-hidden bg-pageBg',
        cam.dragging ? 'cursor-grabbing' : cam.panning ? 'cursor-grab' : 'cursor-default',
      )}
      {...cam.handlers}
    >
      <svg
        className='absolute inset-0 h-full w-full'
        aria-label='Whiteboard objects'
        onPointerDown={(e) => {
          if (cam.panning || e.button !== 0 || !e.isPrimary || typing(e.target)) return;
          setEditing(null);
          if (cam.tool === 'sticky' || cam.tool === 'shape' || cam.tool === 'text') {
            if (writable) {
              e.preventDefault();
              place(cam.tool, point(e));
            }
          } else gesture.begin(e, point(e), writable);
        }}
        onPointerMove={(e) => gesture.move(e, point(e))}
        onPointerUp={(e) => gesture.end(e, point(e))}
        onPointerCancel={(e) => gesture.end(e, point(e), true)}
        onLostPointerCapture={(e) => gesture.end(e, point(e), true)}
        onDoubleClick={(e) => {
          const id = document
            .elementFromPoint(e.clientX, e.clientY)
            ?.closest('[data-object]')
            ?.getAttribute('data-object');
          if (writable && !cam.panning && id && doc.objects.some((o) => o.id === id && !o.locked))
            startEditing(id);
        }}
      >
        <defs>
          <pattern
            id={gridId}
            width={step}
            height={step}
            x={ox - step / 2}
            y={oy - step / 2}
            patternUnits='userSpaceOnUse'
          >
            <circle cx={step / 2} cy={step / 2} r={1} className='fill-borderColor' />
          </pattern>
        </defs>
        <rect width='100%' height='100%' fill={`url(#${gridId})`} />
        <g
          transform={`scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`}
          data-testid='whiteboard-world'
        >
          {visibleObjects.map((item) => (
            <ObjectView
              key={item.id}
              item={item}
              editing={item.id === active?.id}
              selected={selectedIds.has(item.id)}
            />
          ))}
          {gesture.box && (
            <rect
              {...gesture.box}
              className='fill-none stroke-highlightColor'
              strokeDasharray='4 3'
              vectorEffect='non-scaling-stroke'
            />
          )}
          {movableFrame && writable && !active && (
            <rect
              data-resize='true'
              aria-label='Resize selection'
              x={movableFrame.x + movableFrame.width - 5 / camera.zoom}
              y={movableFrame.y + movableFrame.height - 5 / camera.zoom}
              width={10 / camera.zoom}
              height={10 / camera.zoom}
              className='cursor-nwse-resize fill-bgColor stroke-highlightColor'
              vectorEffect='non-scaling-stroke'
            />
          )}
          {active && (
            <foreignObject
              key={active.id}
              x={active.x + (active.kind === 'shape' ? active.width * 0.2 : 8)}
              y={active.y + 6}
              width={
                active.width * (active.kind === 'shape' ? 0.6 : 1) -
                (active.kind === 'shape' ? 0 : 16)
              }
              height={Math.max(28, active.height - 10)}
            >
              <Textarea
                autoFocus
                autoGrow={false}
                name='object-text'
                aria-label='Object text'
                value={active.text}
                className='h-full min-h-0 resize-none border-0 bg-transparent p-0 text-reading'
                onBlur={() => setEditing(null)}
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
                  const text = e.target.value;
                  const field = e.currentTarget;
                  field.style.height = '0px';
                  const height =
                    active.kind === 'sticky'
                      ? Math.max(active.height, field.scrollHeight + 36)
                      : active.height;
                  field.style.height = '';
                  doc.commit(
                    doc.current.current.map((o) =>
                      o.id === active.id ? { ...o, text, height } : o,
                    ),
                    textGroup.current,
                  );
                }}
                onKeyDown={(e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    e.currentTarget.blur();
                    if (active.kind === 'sticky')
                      place('sticky', { x: active.x + active.width + 24, y: active.y });
                  }
                }}
              />
            </foreignObject>
          )}
        </g>
      </svg>

      {!doc.objects.length && (
        <div className='pointer-events-none absolute left-1/2 top-[42%] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5 text-center'>
          <Text size='micro' variant='label' tracking='label' className='uppercase'>
            empty whiteboard
          </Text>
          <Text size='micro' variant='label'>
            Space + drag to pan · ⌘ + wheel to zoom · Shift+1 to fit
          </Text>
        </div>
      )}

      <div
        data-testid='whiteboard-readout'
        className='pointer-events-none absolute left-4 top-4 border border-borderColor bg-bgColor px-1.5 py-0.5 text-nano text-labelColor'
      >
        x {Math.round(at.x)} · y {Math.round(at.y)}
      </div>

      {writable && selection.length > 0 && (
        <div
          role='toolbar'
          aria-label='Object properties'
          className='absolute right-4 top-4 flex items-center gap-2 border border-borderColor bg-bgColor px-2 py-1'
          onPointerDown={(e) => e.stopPropagation()}
        >
          {single?.kind === 'shape' && !single.locked && (
            <Select
              name='shape-type'
              placeholder='Shape type'
              value={single.shape}
              items={shapes.map((value) => ({ value, label: value }))}
              onValueChange={(shape) => changeSelected({ shape: shape as Shape })}
            />
          )}
          {single?.kind === 'sticky' && !single.locked && (
            <Select
              name='sticky-color'
              placeholder='Sticky color'
              value={single.color}
              items={Object.keys(colors).map((value) => ({ value, label: value }))}
              onValueChange={(color) => changeSelected({ color: color as keyof typeof colors })}
            />
          )}
          {selection.length > 1 && frame && (
            <Button variant='simpleReverse' onClick={() => changeSelected({ x: frame.x })}>
              Align left
            </Button>
          )}
          <Button
            variant='simpleReverse'
            onClick={() => changeSelected({ locked: !selection.every((o) => o.locked) }, true)}
          >
            {selection.every((o) => o.locked) ? 'Unlock' : 'Lock'}
          </Button>
        </div>
      )}
      <ToolDock writable={writable} tool={cam.tool} onTool={cam.setTool} />
      <ZoomControl
        zoom={camera.zoom}
        onStep={cam.zoomStep}
        onReset={() => cam.zoomTo(1)}
        onFit={cam.fit}
      />
    </div>
  );
}

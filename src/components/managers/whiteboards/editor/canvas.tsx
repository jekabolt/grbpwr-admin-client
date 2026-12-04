import { Appearance, ArrangeMenu } from './appearance';
import { arrange, layoutUnits } from '../model/arrange';
import { StackMenu } from './stack-menu';
import { ObjectTextEditor } from './object-text-editor';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { notifyFailure } from 'components/shared/notify-failure';
import { cn } from 'lib/utility';
import { Button, Select, Text } from 'ui';
import { gridStep, screenToWorld, visibleWorld, Point } from '../model/camera';
import { ToolDock } from './tool-dock';
import { typing, useCamera } from './use-camera';
import { ZoomControl } from './zoom-control';

import type { Whiteboard } from '../api/types';
import {
  bounds,
  assignSections,
  anchorAt,
  duplicateItems,
  withChildren,
  BoardObject,
  colors,
  createObject,
  intersects,
  ObjectKind,
  reorder,
  Shape,
  shapes,
} from '../model/objects';
import { BoardFind } from './find';
import { BoardActions } from './actions';
import { BoardTimer } from '../objects/timer';
import { TableGrid, emptyTable } from '../objects/table';
import { ObjectView } from '../objects/board-object';
import { toggleMark } from '../model/text';
import { readBoardImage } from './image';
import { useBoardClipboard } from './use-clipboard';
import { useDrawing } from './use-drawing';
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
  const imagePicker = useRef<HTMLInputElement>(null);
  const doc = useObjectDocument(board, writable);
  const [selected, select] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const selection = useMemo(
    () => doc.objects.filter((o) => selectedIds.has(o.id)),
    [doc.objects, selectedIds],
  );
  const layoutCount = useMemo(() => layoutUnits(selection).length, [selection]);
  const allBounds = useMemo(() => bounds(doc.objects), [doc.objects]);
  const frame = useMemo(() => bounds(selection), [selection]);
  const movableFrame = useMemo(() => bounds(selection.filter((o) => !o.locked)), [selection]);
  const cam = useCamera(viewport, allBounds, frame, writable);
  useBoardClipboard(
    doc.objects,
    selected,
    author,
    writable,
    doc.commit,
    select,
    (image) => {
      if (imagePicker.current) insert(image);
    },
    () => screenToWorld(cam.camera, { x: cam.size.width / 2, y: cam.size.height / 2 }),
  );
  const gesture = useObjectGestures(doc, selected, select, author);
  const active = writable ? doc.objects.find((o) => o.id === editing && !o.locked) : undefined;
  const single = selection.length === 1 ? selection[0] : undefined;
  const startEditing = (id: string) => {
    if (doc.current.current.find((o) => o.id === id)?.kind === 'image') return;
    setEditing(id);
  };
  const sectionStart = useRef<Point | null>(null);
  const [sectionRect, setSectionRect] = useState<BoardObject | null>(null);
  const drawing = useDrawing(doc.objects, author, (item) => {
    const rows = doc.current.current;
    doc.commit(assignSections([...rows, item], new Set([item.id])));
  });
  function insert(item: BoardObject, additions: BoardObject[] = []) {
    const items = doc.current.current;
    const affected =
      item.kind === 'section'
        ? new Set(items.filter((o) => !o.sectionId).map((o) => o.id))
        : new Set([item.id]);
    if (doc.commit(assignSections([...items, ...additions, item], affected))) {
      select([item.id]);
      cam.setTool('select');
      if (item.kind !== 'stamp' && item.kind !== 'image') startEditing(item.id);
    }
  }
  const [finding, setFinding] = useState(false);
  const [recentActions, setRecentActions] = useState<string[]>([]);
  const [actions, setActions] = useState(false);
  const [shapeChoice, setShapeChoice] = useState<Shape>('Rectangle');
  const [keyboardPoint, setKeyboardPoint] = useState<Point | null>(null);
  const [lineStart, setLineStart] = useState<Point | null>(null);
  const [stickerLibrary, setStickerLibrary] = useState(false);
  const [stackMenu, setStackMenu] = useState<Point | null>(null);
  const [stickyColor, setStickyColor] = useState<keyof typeof colors>('Yellow');
  const [stamp, setStamp] = useState('👍');
  function place(kind: ObjectKind, point: Point, shape = shapeChoice, centered = false) {
    const item = createObject(kind, point, author);
    if (kind === 'timer') {
      const existing = doc.current.current.find((object) => object.kind === 'timer');
      if (existing) {
        select([existing.id]);
        startEditing(existing.id);
        cam.setTool('select');
        return;
      }
      item.timer = { seconds: 300 };
      item.width = 250;
      item.height = 60;
    }
    if (kind === 'sticky') item.color = stickyColor;
    if (kind === 'shape') item.shape = shape;
    if (kind === 'table') {
      item.table = emptyTable();
      item.width = 300;
      item.height = 120;
    }
    if (kind === 'stamp') {
      item.text = stamp;
      item.width = 52;
      item.height = 52;
    }
    if (cam.tool === 'ellipse') item.shape = 'Ellipse';
    if (centered) {
      item.x -= item.width / 2;
      item.y -= item.height / 2;
    }
    insert(item);
  }
  function quickCreate(item: BoardObject, sibling = false) {
    if (item.kind === 'mindmap') {
      const parentNode = sibling ? item.parentNode : item.id;
      const peers = doc.current.current.filter(
        (o) => o.kind === 'mindmap' && o.parentNode === parentNode,
      );
      const y = peers.length ? Math.max(...peers.map((o) => o.y + o.height)) + 24 : item.y;
      insert({
        ...item,
        id: crypto.randomUUID(),
        groupId: undefined,
        text: '',
        marks: undefined,
        author,
        parentNode,
        x: sibling ? item.x : item.x + item.width + 80,
        y,
      });
      return;
    }
    const next = {
      ...item,
      id: crypto.randomUUID(),
      groupId: undefined,
      text: '',
      marks: undefined,
      author,
      x: item.x + item.width + 24,
    };
    if (item.kind === 'shape') {
      const start = { x: item.x + item.width, y: item.y + item.height / 2 };
      insert(next, [
        {
          ...createObject('drawing', start, author),
          drawing: 'line',
          width: 24,
          height: 1,
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
          ],
          sectionId: item.sectionId,
          startAnchor: { id: item.id, x: 1, y: 0.5 },
          endAnchor: { id: next.id, x: 0, y: 0.5 },
        },
      ]);
    } else insert(next);
  }
  const [gridOrder, setGridOrder] = useState<string[]>([]);
  const [gridSelection, setGridSelection] = useState<string[]>([]);
  const gridDrag = useRef<{ id: string; ids: string[]; swap: boolean } | null>(null);
  function arrangeGrid(order: string[]) {
    const rows = doc.current.current;
    const entries = order
      .map((id) => rows.find((o) => o.id === id))
      .filter((o): o is BoardObject => !!o && !o.locked);
    const frame = bounds(entries);
    if (!frame || entries.length < 3) return;
    const columns = Math.ceil(Math.sqrt(entries.length));
    const gap = 24;
    const w = Math.max(...entries.map((o) => o.width)) + gap;
    const h = Math.max(...entries.map((o) => o.height)) + gap;
    const positions = new Map(
      entries.map((o, i) => [
        o.id,
        { x: frame.x + (i % columns) * w, y: frame.y + Math.floor(i / columns) * h },
      ]),
    );
    const moved = new Set(positions.keys());
    if (
      doc.commit(
        assignSections(
          rows.map((o) => (positions.has(o.id) ? { ...o, ...positions.get(o.id) } : o)),
          moved,
        ),
      )
    ) {
      setGridOrder(entries.map((o) => o.id));
      select(entries.map((o) => o.id));
    }
  }
  function finishGridDrag(x: number, y: number) {
    const drag = gridDrag.current;
    gridDrag.current = null;
    if (!drag) return;
    const target = document.elementFromPoint(x, y)?.closest('[data-grid-item],[data-object]');
    const id = target?.getAttribute('data-grid-item') ?? target?.getAttribute('data-object');
    if (!id || !gridOrder.includes(id) || drag.ids.includes(id)) return;
    if (drag.swap) {
      arrangeGrid(gridOrder.map((key) => (key === drag.id ? id : key === id ? drag.id : key)));
    } else {
      const moving = gridOrder.filter((key) => drag.ids.includes(key));
      const rest = gridOrder.filter((key) => !drag.ids.includes(key));
      rest.splice(rest.indexOf(id), 0, ...moving);
      arrangeGrid(rest);
    }
  }
  function changeSelected(change: Partial<BoardObject>, includeLocked = false) {
    doc.commit(
      doc.current.current.map((o) =>
        selected.includes(o.id) && (!o.locked || includeLocked) ? { ...o, ...change } : o,
      ),
    );
  }
  const erasing = useRef<{ pointer: number; group: symbol } | null>(null);
  function eraseAt(x: number, y: number) {
    const stroke = erasing.current;
    if (!stroke) return;
    const id = document
      .elementFromPoint(x, y)
      ?.closest('[data-object]')
      ?.getAttribute('data-object');
    const items = doc.current.current;
    if (items.some((o) => o.id === id && o.kind === 'drawing' && !o.locked))
      doc.commit(
        items.filter((o) => o.id !== id),
        stroke.group,
      );
  }
  const [burst, setBurst] = useState<{ point: Point; emoji: string } | null>(null);
  useEffect(() => {
    if (!burst) return;
    const id = window.setTimeout(() => setBurst(null), 1200);
    return () => clearTimeout(id);
  }, [burst]);
  const point = (e: { clientX: number; clientY: number }) => {
    const rect = viewport.current!.getBoundingClientRect();
    return screenToWorld(cam.camera, { x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.code === 'F6' && viewport.current) {
        const stops = [
          document.querySelector<HTMLElement>('header a'),
          viewport.current,
          viewport.current.querySelector<HTMLElement>(
            '[aria-label="Object properties"] button,[aria-label="Tools"] button',
          ),
          viewport.current.querySelector<HTMLElement>('[aria-label="Zoom"] button'),
        ].filter((el): el is HTMLElement => !!el);
        const here = stops.findIndex((el) => el === document.activeElement);
        e.preventDefault();
        stops[(here + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        return;
      }
      if (
        typing(e.target) ||
        gesture.active.current ||
        (e.target instanceof Element && e.target.closest('[role=dialog]')) ||
        (e.target instanceof Element && e.target.closest('[role="listbox"],[role="option"]'))
      )
        return;
      const mod = e.metaKey || e.ctrlKey;
      const ids = new Set(selected);
      const items = doc.current.current;
      if (e.key === 'Tab' && document.activeElement === viewport.current && items.length) {
        e.preventDefault();
        const current = items.find((o) => o.id === selected.at(-1));
        const siblings = items.filter((o) => o.sectionId === current?.sectionId);
        if (!siblings.length) return;
        const index = siblings.findIndex((o) => o.id === current?.id);
        const target =
          siblings[
            index < 0
              ? e.shiftKey
                ? siblings.length - 1
                : 0
              : (index + (e.shiftKey ? -1 : 1) + siblings.length) % siblings.length
          ];
        select([target.id]);
        if (!intersects(visibleWorld(cam.camera, cam.size), target)) cam.reveal(target);
        return;
      }
      if (!mod && e.key === 'Enter') {
        const parent = selection[0]?.sectionId;
        if (e.shiftKey && parent) {
          e.preventDefault();
          select([parent]);
          return;
        }
        if (!e.shiftKey && single?.kind === 'section') {
          const children = items.filter((o) => o.sectionId === single.id);
          if (children.length) {
            e.preventDefault();
            select(children.map((o) => o.id));
            return;
          }
        }
      }
      if (writable && cam.tool === 'stamp' && mod && e.key === 'Enter' && single) {
        e.preventDefault();
        place(
          'stamp',
          { x: single.x + single.width / 2, y: single.y + single.height / 2 },
          shapeChoice,
          true,
        );
        return;
      }
      const selectedMovable = items.filter((o) => ids.has(o.id) && !o.locked);
      const keyPlaces = cam.tool === 'line' || cam.tool === 'elbow' || cam.tool === 'stamp';
      if (writable && keyPlaces && !mod && !e.altKey) {
        const p =
          keyboardPoint ??
          screenToWorld(cam.camera, { x: cam.size.width / 2, y: cam.size.height / 2 });
        const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
          dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
        if (dx || dy) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          setKeyboardPoint({ x: p.x + dx * step, y: p.y + dy * step });
          return;
        }
        if (e.key === 'Enter' || (lineStart && e.key === 'Escape')) {
          e.preventDefault();
          if (cam.tool === 'stamp') place('stamp', p);
          else if (!lineStart) setLineStart(p);
          else {
            const a = lineStart,
              b = p,
              x = Math.min(a.x, b.x),
              y = Math.min(a.y, b.y),
              width = Math.max(1, Math.abs(b.x - a.x)),
              height = Math.max(1, Math.abs(b.y - a.y));
            const item: BoardObject = {
              ...createObject('drawing', { x, y }, author),
              width,
              height,
              drawing: cam.tool === 'elbow' ? 'elbow' : 'line',
              startAnchor: anchorAt(items, a),
              endAnchor: anchorAt(items, b),
              points: (cam.tool === 'elbow' ? [a, { x: b.x, y: a.y }, b] : [a, b]).map((v) => ({
                x: (v.x - x) / width,
                y: (v.y - y) / height,
              })),
            };
            doc.commit([...items, item]);
            select([item.id]);
            setLineStart(null);
            cam.setTool('select');
          }
          return;
        }
      }
      if (e.key === 'Escape') {
        drawing.cancel();
        setLineStart(null);
        setKeyboardPoint(null);
        setStickerLibrary(false);
        sectionStart.current = null;
        setSectionRect(null);
        select([]);
        cam.setTool('select');
        return;
      }
      if (mod && e.code === 'KeyA') {
        e.preventDefault();
        select(items.filter((o) => !o.locked).map((o) => o.id));
        return;
      }
      if (mod && !e.shiftKey && e.code === 'KeyF') {
        e.preventDefault();
        setFinding(true);
        return;
      }
      if (!writable) return;
      if (mod && e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        imagePicker.current?.click();
        return;
      }
      if (e.altKey && !mod && e.code === 'Digit2') {
        e.preventDefault();
        setStickerLibrary(true);
        return;
      }
      if (mod && e.altKey && ['KeyL', 'KeyT', 'KeyR'].includes(e.code)) {
        e.preventDefault();
        changeSelected({
          alignment: e.code === 'KeyL' ? 'left' : e.code === 'KeyR' ? 'right' : 'center',
        });
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && ['Slash', 'KeyP', 'KeyK'].includes(e.code)) {
        e.preventDefault();
        setActions(true);
        return;
      }
      if (e.code === 'KeyR' && !mod && !e.altKey) setShapeChoice('Rectangle');
      if (mod && e.altKey && e.code === 'Space' && single?.kind === 'table' && !single.locked) {
        e.preventDefault();
        startEditing(single.id);
        return;
      }
      if (mod && selection.length && (e.code === 'KeyB' || (e.shiftKey && e.code === 'KeyX'))) {
        e.preventDefault();
        doc.commit(
          items.map((o) =>
            ids.has(o.id) && !o.locked
              ? {
                  ...o,
                  marks: toggleMark(o.marks ?? [], {
                    kind: e.code === 'KeyB' ? 'bold' : 'strike',
                    from: 0,
                    to: o.text.length,
                  }),
                }
              : o,
          ),
        );
        return;
      }
      if (mod && e.shiftKey && e.code === 'KeyL' && selection.length) {
        e.preventDefault();
        changeSelected({ locked: !selection.every((o) => o.locked) }, true);
        return;
      }
      if (
        mod &&
        ((e.shiftKey && e.code === 'KeyG') || e.key === 'Backspace' || e.key === 'Delete')
      ) {
        e.preventDefault();
        if (!e.shiftKey && single?.kind === 'section' && !single.locked) {
          doc.commit(
            items
              .filter((o) => o.id !== single.id)
              .map((o) => (o.sectionId === single.id ? { ...o, sectionId: undefined } : o)),
          );
          select([]);
          return;
        }
        const groups = new Set(selection.map((o) => o.groupId).filter(Boolean));
        if (groups.size)
          doc.commit(
            items.map((o) =>
              o.groupId && groups.has(o.groupId) ? { ...o, groupId: undefined } : o,
            ),
          );
        return;
      }
      if (mod && e.code === 'KeyG' && selectedMovable.length > 1) {
        e.preventDefault();
        changeSelected({ groupId: crypto.randomUUID() });
        return;
      }
      if (
        mod &&
        e.key === 'Enter' &&
        single &&
        !single.locked &&
        (single.kind === 'sticky' ||
          single.kind === 'shape' ||
          single.kind === 'code' ||
          single.kind === 'mindmap')
      ) {
        e.preventDefault();
        quickCreate(single, e.shiftKey);
        return;
      }
      if (mod && e.code === 'KeyZ') {
        e.preventDefault();
        doc.undo(e.shiftKey);
        return;
      }
      if (mod && e.code === 'KeyD' && selection.length) {
        e.preventDefault();
        const copies = duplicateItems(items, ids, author, 24);
        if (doc.commit([...items, ...copies])) select(copies.map((o) => o.id));
        return;
      }
      if (!selectedMovable.length) return;
      if (e.shiftKey && !mod && (e.key === 'Backspace' || e.key === 'Delete')) return;
      const members = withChildren(items, new Set(selectedMovable.map((o) => o.id)));
      const step = e.shiftKey ? 10 : 1;
      if (
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) &&
        !mod &&
        !e.altKey
      ) {
        e.preventDefault();
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        doc.commit(
          assignSections(
            items.map((o) => (members.has(o.id) ? { ...o, x: o.x + dx, y: o.y + dy } : o)),
            members,
          ),
        );
      } else if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
        e.preventDefault();
        doc.commit(reorder(items, ids, e.code === 'BracketRight', !mod));
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (doc.commit(items.filter((o) => !members.has(o.id)))) select([]);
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
    return doc.objects
      .filter((o) => intersects(o, visible) || o.id === editing)
      .sort((a, b) => Number(b.kind === 'section') - Number(a.kind === 'section'));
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
      tabIndex={0}
      aria-label='Whiteboard canvas'
      ref={viewport}
      data-testid='whiteboard-canvas'
      className={cn(
        'relative flex-1 touch-none select-none overflow-hidden bg-pageBg',
        cam.dragging ? 'cursor-grabbing' : cam.panning ? 'cursor-grab' : 'cursor-default',
      )}
      {...cam.handlers}
    >
      {writable && (
        <input
          type='file'
          ref={imagePicker}
          hidden
          accept='image/*'
          aria-label='Place image'
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            try {
              const center = screenToWorld(cam.camera, {
                x: cam.size.width / 2,
                y: cam.size.height / 2,
              });
              const image = await readBoardImage(file, center, author);
              if (imagePicker.current) insert(image);
            } catch (error) {
              notifyFailure('WHITEBOARD', 'Image could not be opened.', error);
            }
          }}
        />
      )}
      <svg
        className='absolute inset-0 h-full w-full'
        aria-label='Whiteboard objects'
        onContextMenu={(e) => {
          if (!writable || typing(e.target)) return;
          const id = (e.target as Element).closest('[data-object]')?.getAttribute('data-object');
          const hit = doc.current.current.find((o) => o.id === id);
          if (!hit || hit.locked) return;
          e.preventDefault();
          setEditing(null);
          if (!selectedIds.has(hit.id)) {
            select(
              hit.groupId
                ? doc.current.current.filter((o) => o.groupId === hit.groupId).map((o) => o.id)
                : [hit.id],
            );
          }
          setStackMenu({ x: e.clientX, y: e.clientY });
        }}
        onPointerDown={(e) => {
          if (cam.panning || e.button !== 0 || !e.isPrimary || typing(e.target)) return;
          setEditing(null);
          if (writable && drawing.begin(e, point(e), cam.tool)) return;
          if (writable && cam.tool === 'stamp' && e.shiftKey) {
            setBurst({ point: point(e), emoji: stamp });
            return;
          }
          if (writable && cam.tool === 'eraser') {
            erasing.current = { pointer: e.pointerId, group: Symbol() };
            e.currentTarget.setPointerCapture(e.pointerId);
            eraseAt(e.clientX, e.clientY);
            return;
          }
          if (writable && cam.tool === 'section') {
            e.preventDefault();
            sectionStart.current = point(e);
            setSectionRect(createObject('section', point(e), author));
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
          if (
            cam.tool === 'timer' ||
            cam.tool === 'mindmap' ||
            cam.tool === 'stamp' ||
            cam.tool === 'comment' ||
            cam.tool === 'table' ||
            cam.tool === 'code' ||
            cam.tool === 'ellipse' ||
            cam.tool === 'sticky' ||
            cam.tool === 'shape' ||
            cam.tool === 'text'
          ) {
            if (writable) {
              e.preventDefault();
              place(cam.tool === 'ellipse' ? 'shape' : cam.tool, point(e));
            }
          } else gesture.begin(e, point(e), writable);
        }}
        onPointerMove={(e) => {
          if (erasing.current?.pointer === e.pointerId) {
            eraseAt(e.clientX, e.clientY);
            return;
          }
          if (drawing.update(e, point(e), false)) return;
          const start = sectionStart.current;
          if (!start) return gesture.move(e, point(e));
          const end = point(e);
          setSectionRect(
            (rect) =>
              rect && {
                ...rect,
                x: Math.min(start.x, end.x),
                y: Math.min(start.y, end.y),
                width: Math.max(32, Math.abs(end.x - start.x)),
                height: Math.max(32, Math.abs(end.y - start.y)),
              },
          );
        }}
        onPointerUp={(e) => {
          if (erasing.current?.pointer === e.pointerId) {
            erasing.current = null;
            return;
          }
          if (drawing.update(e, point(e), true)) return;
          if (sectionStart.current && sectionRect) {
            const start = sectionStart.current;
            const end = point(e);
            insert(
              Math.hypot(end.x - start.x, end.y - start.y) < 4
                ? createObject('section', start, author)
                : sectionRect,
            );
            sectionStart.current = null;
            setSectionRect(null);
            return;
          }
          gesture.end(e, point(e));
        }}
        onPointerCancel={(e) => {
          drawing.cancel();
          sectionStart.current = null;
          setSectionRect(null);
          gesture.end(e, point(e), true);
        }}
        onLostPointerCapture={(e) => {
          erasing.current = null;
          gesture.end(e, point(e), true);
        }}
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
          {doc.objects
            .filter((o) => o.parentNode)
            .map((node) => {
              const parent = doc.objects.find((o) => o.id === node.parentNode);
              return (
                parent && (
                  <line
                    key={node.id}
                    x1={parent.x + parent.width}
                    y1={parent.y + parent.height / 2}
                    x2={node.x}
                    y2={node.y + node.height / 2}
                    className='stroke-textColor'
                    pointerEvents='none'
                  />
                )
              );
            })}
          {visibleObjects.map((item) => (
            <ObjectView
              key={item.id}
              item={item}
              editing={item.id === active?.id}
              selected={selectedIds.has(item.id)}
            />
          ))}
          {keyboardPoint && ['line', 'elbow', 'stamp'].includes(cam.tool) && (
            <circle
              cx={keyboardPoint.x}
              cy={keyboardPoint.y}
              r={5 / camera.zoom}
              className='fill-none stroke-highlightColor'
              pointerEvents='none'
            />
          )}
          {burst && (
            <text
              x={burst.point.x}
              y={burst.point.y}
              className='pointer-events-none animate-bounce text-statBig'
            >
              {burst.emoji}
            </text>
          )}
          {writable &&
            gridOrder.length >= 3 &&
            gridOrder.every((id) => selectedIds.has(id)) &&
            selection
              .filter((o) => gridOrder.includes(o.id) && !o.locked)
              .map((o) => (
                <circle
                  key={o.id}
                  cx={o.x + o.width / 2}
                  cy={o.y + o.height / 2}
                  r={6 / camera.zoom}
                  data-grid-item={o.id}
                  aria-label='Grid position'
                  className={
                    gridSelection.includes(o.id) ? 'fill-textColor' : 'fill-highlightColor'
                  }
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (e.shiftKey) {
                      setGridSelection((ids) =>
                        ids.includes(o.id) ? ids.filter((id) => id !== o.id) : [...ids, o.id],
                      );
                      return;
                    }
                    const ids = gridSelection.includes(o.id) ? gridSelection : [o.id];
                    setGridSelection(ids);
                    gridDrag.current = { id: o.id, ids, swap: e.metaKey || e.ctrlKey };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    finishGridDrag(e.clientX, e.clientY);
                  }}
                  onPointerCancel={() => {
                    gridDrag.current = null;
                  }}
                />
              ))}
          {drawing.preview && (
            <ObjectView item={drawing.preview} selected={false} editing={false} />
          )}
          {sectionRect && (
            <rect
              x={sectionRect.x}
              y={sectionRect.y}
              width={sectionRect.width}
              height={sectionRect.height}
              className='fill-none stroke-highlightColor'
            />
          )}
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
          {active?.kind === 'timer' && active.timer && (
            <foreignObject x={active.x} y={active.y} width={active.width} height={active.height}>
              <BoardTimer
                close={() => setEditing(null)}
                data={active.timer}
                save={(timer) => changeSelected({ timer })}
              />
            </foreignObject>
          )}
          {active?.kind === 'table' && active.table && (
            <foreignObject x={active.x} y={active.y} width={active.width} height={active.height}>
              <TableGrid
                key={active.id}
                item={active}
                edit
                close={() => setEditing(null)}
                save={(table) => {
                  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
                  doc.commit(
                    doc.current.current.map((o) =>
                      o.id === active.id && o.table
                        ? {
                            ...o,
                            table,
                            width: (o.width * sum(table.widths)) / sum(o.table.widths),
                            height: (o.height * sum(table.heights)) / sum(o.table.heights),
                          }
                        : o,
                    ),
                  );
                }}
              />
            </foreignObject>
          )}
          {active && active.kind !== 'table' && active.kind !== 'timer' && (
            <ObjectTextEditor
              next={(backward) => {
                const siblings = doc.current.current.filter(
                  (o) =>
                    o.sectionId === active.sectionId &&
                    !o.locked &&
                    !['timer', 'drawing', 'image', 'table', 'stamp'].includes(o.kind),
                );
                if (!siblings.length) return;
                const index = siblings.findIndex((o) => o.id === active.id);
                const next =
                  siblings[(index + (backward ? -1 : 1) + siblings.length) % siblings.length];
                select([next.id]);
                startEditing(next.id);
                cam.reveal(next);
              }}
              key={active.id}
              active={active}
              doc={doc}
              quickCreate={quickCreate}
              changeSelected={changeSelected}
              close={() => setEditing(null)}
            />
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

      {writable && stackMenu && (
        <StackMenu
          at={stackMenu}
          close={() => {
            setStackMenu(null);
            viewport.current?.focus();
          }}
          run={(forward, end) =>
            doc.commit(reorder(doc.current.current, selectedIds, forward, end))
          }
        />
      )}
      {writable && selection.length > 0 && (
        <div
          role='toolbar'
          aria-label='Object properties'
          className='absolute right-4 top-4 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 border border-borderColor bg-bgColor px-2 py-1'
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
          <Appearance
            items={selection.filter((o) => !o.locked)}
            change={(kinds, patch) =>
              doc.commit(
                doc.current.current.map((o) =>
                  selectedIds.has(o.id) && !o.locked && kinds.includes(o.kind)
                    ? { ...o, ...patch }
                    : o,
                ),
              )
            }
            sticky={(color) => {
              if (
                doc.commit(
                  doc.current.current.map((o) =>
                    selectedIds.has(o.id) && !o.locked && o.kind === 'sticky' ? { ...o, color } : o,
                  ),
                )
              )
                setStickyColor(color);
            }}
          />
          {selection.length >= 3 &&
            selection.every((o) => !o.locked && o.kind !== 'drawing' && o.kind !== 'section') && (
              <Button
                variant='simpleReverse'
                onClick={() => {
                  setGridSelection([]);
                  arrangeGrid(
                    selection
                      .slice()
                      .sort((a, b) => a.y - b.y || a.x - b.x)
                      .map((o) => o.id),
                  );
                }}
              >
                Tidy up
              </Button>
            )}
          {layoutCount > 1 && (
            <ArrangeMenu
              count={layoutCount}
              run={(action, gap) =>
                doc.commit(arrange(doc.current.current, selectedIds, action, gap))
              }
            />
          )}
          <Button
            variant='simpleReverse'
            onClick={() => changeSelected({ locked: !selection.every((o) => o.locked) }, true)}
          >
            {selection.every((o) => o.locked) ? 'Unlock' : 'Lock'}
          </Button>
        </div>
      )}
      {cam.tool === 'stamp' && writable && (
        <div
          role='toolbar'
          aria-label='Stamps'
          className='absolute left-4 top-12 flex border border-borderColor bg-bgColor'
        >
          {['👍', '❤️', '⭐', '✅', '❓'].map((icon) => (
            <Button
              key={icon}
              variant='simpleReverse'
              aria-pressed={icon === stamp}
              onClick={() => {
                setStamp(icon);
                viewport.current?.focus();
              }}
            >
              {icon}
            </Button>
          ))}
        </div>
      )}
      {finding && (
        <BoardFind
          items={doc.objects}
          writable={writable}
          commit={doc.commit}
          close={() => setFinding(false)}
          reveal={(o) => {
            select([o.id]);
            cam.reveal(o);
          }}
        />
      )}
      {stickerLibrary && writable && (
        <div
          role='dialog'
          aria-label='Sticker library'
          className='absolute left-4 top-12 grid grid-cols-4 border border-borderColor bg-bgColor p-2'
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') setStickerLibrary(false);
          }}
        >
          {['👍', '❤️', '⭐', '✅', '❓', '🎯', '💡', '🎉', '🔍', '🚩', '📌', '💬'].map(
            (emoji, i) => (
              <Button
                autoFocus={i === 0}
                variant='simpleReverse'
                key={emoji}
                onClick={() => {
                  setStamp(emoji);
                  cam.setTool('stamp');
                  setStickerLibrary(false);
                }}
              >
                {emoji}
              </Button>
            ),
          )}
        </div>
      )}
      {actions && writable && (
        <BoardActions
          close={() => setActions(false)}
          recent={recentActions}
          choose={(tool, shape, create, name) => {
            setRecentActions((names) => [name, ...names.filter((n) => n !== name)].slice(0, 3));
            if (
              create &&
              (tool === 'sticky' ||
                tool === 'text' ||
                tool === 'section' ||
                tool === 'table' ||
                tool === 'code' ||
                tool === 'stamp' ||
                tool === 'comment' ||
                tool === 'mindmap' ||
                tool === 'timer' ||
                tool === 'shape')
            ) {
              const center =
                single && (single.kind === 'section' || tool === 'comment')
                  ? { x: single.x + single.width / 2, y: single.y + single.height / 2 }
                  : screenToWorld(cam.camera, { x: cam.size.width / 2, y: cam.size.height / 2 });
              place(tool, center, shape, true);
              return;
            }
            viewport.current?.focus();
            cam.setTool(tool);
            if (shape) setShapeChoice(shape);
          }}
        />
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

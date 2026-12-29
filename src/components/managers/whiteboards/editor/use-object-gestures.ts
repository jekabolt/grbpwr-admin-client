import type { PointerEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { resizeFrame, scaleDrawing, type Handle, type Point, type Rect } from '../model/camera';
import { marqueeHits } from 'components/managers/tech-card/components/canvas-view';
import {
  BoardObject,
  assignSections,
  bounds,
  centre,
  duplicateItems,
  hiddenContents,
  isFreehand,
  outline,
  resolveConnections,
  resizeMode,
  turnPoint,
  turns,
  withChildren,
} from '../model/objects';
import { textSize } from '../model/text';
import { reactToStamp } from '../objects/stamp-motion';
import {
  fittedHeight,
  minimumStickyWidth,
  resizeStickySide,
  stickyRatio,
  withFontSize,
} from './text-fit';
import type { useObjectDocument } from './use-object-document';

type Gesture = {
  pointer: number;
  turnTap?: Point;
  hold?: { timer: number; x: number; y: number };
  stampTap?: Point & { id: string };
  mode: 'box' | 'move' | 'resize' | 'rotate' | 'hold';
  start: Point;
  lastMove?: BoardObject[];
  base: BoardObject[];
  ids: Set<string>;
  original: string[];
  additive: boolean;
  frame: Rect | null;
  candidates: { id: string; key: string; x: number; y: number; w: number; h: number }[];
  duplicate: boolean;
  corner: Handle;
  /** Shift during a resize keeps the proportions, read on every move like FigJam. */
  uniform: boolean;
};

/** FigJam turns in 5° steps, 15° with Shift (read 23 Dec 2026). */
const snap = (degrees: number, coarse: boolean) => {
  const step = coarse ? 15 : 5;
  const turned = Math.round(degrees / step) * step;
  return norm(turned);
};
const norm = (degrees: number) => (((degrees % 360) + 540) % 360) - 180;
const angle = (p: Point, c: Point) => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;

// A horizontal or vertical stroke can be just one board unit high or wide.
// The minimum for cards would stretch it when dragging along the other axis.
const minimumSize = (o: BoardObject) => (o.kind === 'drawing' ? 1 : 32);

/** Scaling the paper also scales its type. */
const scaleType = (o: BoardObject, next: BoardObject) =>
  withFontSize(
    next,
    Math.round(textSize(o) * (next.width / o.width) * 10) / 10,
    o.kind === 'sticky' ? stickyRatio(o) : undefined,
  );

/**
 * One object resized from a handle in its own, possibly turned, frame. FigJam's per-kind rules:
 * text sides set the wrap width, a sticky scales with its text,
 * sticky sides toggle formats, corners scale the note; the rest follow the handle.
 */
function resizeOne(o: BoardObject, corner: Handle, dx: number, dy: number, shift: boolean) {
  const turned = o.rotation ?? 0;
  const local = turnPoint({ x: dx, y: dy }, { x: 0, y: 0 }, -turned);
  const side = corner.length === 1;
  const mode = resizeMode(o);
  if (
    mode === 'fixed' ||
    (mode === 'width' && corner !== 'w' && corner !== 'e') ||
    (mode === 'scale' && side)
  )
    return o;
  const uniform = mode === 'scale' || (shift && mode === 'free');
  let next: BoardObject;
  if (o.kind === 'sticky') {
    if (side) return corner === 'w' || corner === 'e' ? resizeStickySide(o, corner === 'w', dx) : o;
    // Scale along the diagonal. Reflow can change the final height, so pin
    // the opposite corner after measuring the text.
    const scaled = scaleDrawing(o, corner, dx, dy);
    const width = Math.max(minimumStickyWidth(o), scaled.width);
    const note = scaleType(o, { ...o, width });
    return {
      ...note,
      x: corner.includes('w') ? o.x + o.width - note.width : o.x,
      y: corner.includes('n') ? o.y + o.height - note.height : o.y,
    };
  }
  if (isFreehand(o)) {
    next = { ...o, ...scaleDrawing(o, corner, local.x, local.y) };
  } else {
    next = { ...o, ...resizeFrame(o, corner, local.x, local.y, uniform, minimumSize(o)) };
    if (resizeMode(o) === 'width')
      next = { ...next, autoWidth: false, height: fittedHeight({ ...next, autoWidth: false }) };
  }
  // The handle's opposite stays put on the board: move the centre along the turned frame.
  const moved = turnPoint(
    { x: centre(next).x - centre(o).x, y: centre(next).y - centre(o).y },
    { x: 0, y: 0 },
    turned,
  );
  const c = { x: centre(o).x + moved.x, y: centre(o).y + moved.y };
  return { ...next, x: c.x - next.width / 2, y: c.y - next.height / 2 };
}

export function useObjectGestures(
  doc: ReturnType<typeof useObjectDocument>,
  selected: string[],
  select: (ids: string[]) => void,
  author: string,
) {
  const active = useRef<Gesture | null>(null);
  const [box, setBox] = useState<Rect | null>(null);
  const [actionsFor, setActionsFor] = useState<string[] | null>(null);
  useEffect(() => () => clearTimeout(active.current?.hold?.timer), []);
  function begin(e: PointerEvent<Element>, point: Point, writable: boolean) {
    const target = e.target as Element;
    const corner = target.closest('[data-resize]')?.getAttribute('data-resize') as Handle | null;
    const rotate = !!target.closest('[data-rotate]');
    const resize = !!corner || rotate;
    const object = target.closest('[data-object]');
    const id = object?.getAttribute('data-object');
    const base = doc.current.current;
    const movingFrame = !!target.closest('[data-move-selection]');
    let ids = resize || movingFrame ? selected : [];
    if (id) {
      ids = selected.includes(id) ? selected : e.shiftKey ? [...selected, id] : [id];
      if (e.shiftKey && selected.includes(id)) ids = selected.filter((key) => key !== id);
    }
    const hit = base.find((o) => o.id === id);
    if (hit?.groupId && !e.metaKey && !e.ctrlKey) {
      const peers = base.filter((o) => o.groupId === hit.groupId).map((o) => o.id);
      ids = ids.includes(hit.id)
        ? [...new Set([...ids, ...peers])]
        : ids.filter((key) => !peers.includes(key));
    }
    // Objects in a section with hidden contents are out of the marquee's reach.
    const hidden = hiddenContents(base);
    ids = ids.filter((key) => !hidden.has(key));
    const roots = new Set(ids.filter((key) => e.altKey || !base.find((o) => o.id === key)?.locked));
    const members = resize ? roots : withChildren(base, roots);
    const movable = base.filter((o) => members.has(o.id));
    const mode = rotate ? 'rotate' : resize ? 'resize' : id || movingFrame ? 'move' : 'box';
    // Anchored lines move only by their handles. A hold on the line itself
    // must still offer Delete, without dragging or detaching either endpoint.
    const anchored =
      !e.altKey && mode === 'move' && movable.length === 1 && (hit?.startAnchor || hit?.endAnchor);
    const canHold =
      e.pointerType === 'touch' &&
      mode === 'move' &&
      !e.shiftKey &&
      !e.altKey &&
      (movingFrame || (hit && !hit.locked && selected.includes(hit.id))) &&
      ids.length === selected.length &&
      ids.every((key) => selected.includes(key));
    // Keep the existing selection on a hold. The canvas derives a filtered
    // array from picked IDs, so a newly passed array is never the visible one.
    if (!canHold) select(!id && !resize && e.shiftKey ? selected : ids);
    if (mode !== 'box' && (!writable || !movable.length)) return;
    if (anchored && !canHold) return;
    const art =
      hit?.kind === 'stamp' && mode === 'move' && !e.shiftKey && !e.altKey
        ? object?.querySelector<SVGGElement>('[data-stamp-art]')
        : null;
    e.currentTarget.setPointerCapture(e.pointerId);
    active.current = {
      pointer: e.pointerId,
      turnTap:
        rotate && target.closest('[data-touch-actions]')
          ? { x: e.clientX, y: e.clientY }
          : undefined,
      stampTap: art && id ? { id, x: e.clientX, y: e.clientY } : undefined,
      mode: anchored ? 'hold' : mode,
      start: point,
      base,
      ids: new Set(movable.map((o) => o.id)),
      original: selected,
      additive: e.shiftKey,
      frame: bounds(movable),
      candidates:
        mode === 'box'
          ? base
              .filter((o) => !o.locked && !hidden.has(o.id))
              .map((o) => {
                const { x, y, width: w, height: h } = outline(o);
                // Test the members separately so empty space between them stays empty.
                const key = o.groupId && !e.metaKey && !e.ctrlKey ? o.groupId : o.id;
                return { id: o.id, key, x, y, w, h };
              })
          : [],
      duplicate: e.altKey && mode === 'move',
      corner: corner ?? 'se',
      uniform: false,
    };
    if (canHold) {
      const drag = active.current;
      drag.hold = {
        x: e.clientX,
        y: e.clientY,
        timer: window.setTimeout(() => {
          if (active.current !== drag) return;
          // A hold reveals actions but the same finger can still start moving.
          drag.stampTap = undefined;
          setActionsFor(selected);
        }, 500),
      };
    }
  }
  function update(point: Point, quarterTurn = false) {
    const g = active.current;
    if (!g || g.mode === 'hold') return;
    const dx = point.x - g.start.x,
      dy = point.y - g.start.y;
    if (g.mode === 'box') {
      const rect = {
        x: Math.min(point.x, g.start.x),
        y: Math.min(point.y, g.start.y),
        width: Math.abs(dx),
        height: Math.abs(dy),
      };
      setBox(rect);
      const hits = new Set(
        marqueeHits({ x: rect.x, y: rect.y, w: rect.width, h: rect.height }, g.candidates),
      );
      select([
        ...new Set([
          ...(g.additive ? g.original : []),
          ...g.candidates.filter((o) => hits.has(o.key)).map((o) => o.id),
        ]),
      ]);
      return;
    }
    if (!quarterTurn && !dx && !dy && g.base === doc.current.current) return g.base;
    if (g.duplicate) {
      const copies = duplicateItems(g.base, g.ids, author, 0);
      g.base = [...g.base, ...copies];
      g.ids = new Set(copies.map((o) => o.id));
      g.duplicate = false;
      select([...g.ids]);
    }
    const f = g.frame;
    const resized = g.base.filter((o) => g.ids.has(o.id));
    if (g.mode === 'rotate' && f) {
      // A lone object turns about its own centre and snaps its own angle; a set turns about the
      // middle of its box by a snapped amount.
      const c = resized.length === 1 ? centre(resized[0]) : centre(f);
      const raw = angle(point, c) - angle(g.start, c);
      const by = quarterTurn
        ? -90
        : resized.length === 1
          ? snap((resized[0].rotation ?? 0) + raw, g.uniform) - (resized[0].rotation ?? 0)
          : snap(raw, g.uniform);
      return g.base.map((o) => {
        if (!g.ids.has(o.id)) return o;
        const at = turnPoint(centre(o), c, by);
        // FigJam carries a sticky in a turned set round the middle but keeps it square.
        const rotation = turns(o) ? norm((o.rotation ?? 0) + by) || undefined : o.rotation;
        return { ...o, x: at.x - o.width / 2, y: at.y - o.height / 2, rotation };
      });
    }
    if (g.mode === 'resize' && resized.length === 1) {
      const item = resized[0];
      const next = resizeOne(item, g.corner, dx, dy, g.uniform);
      return next === item ? g.base : g.base.map((o) => (o === item ? next : o));
    }
    // A set scales as one box; it keeps its proportions when any member must.
    const side = g.corner.length === 1;
    const uniform = g.uniform || resized.some((o) => ['paper', 'scale'].includes(resizeMode(o)));
    if (g.mode === 'move' || !f)
      return g.base.map((o) => (g.ids.has(o.id) ? { ...o, x: o.x + dx, y: o.y + dy } : o));
    const ink = resized.every(isFreehand);
    // Stop the entire group at the first note's minimum. Clamping individual
    // widths while still moving their centres would push adjacent notes together.
    const minScale = resized.reduce(
      (min, o) => (o.kind === 'sticky' ? Math.max(min, minimumStickyWidth(o) / o.width) : min),
      0,
    );
    const axis = !side
      ? Math.min(f.width, f.height)
      : g.corner === 'e' || g.corner === 'w'
        ? f.width
        : f.height;
    const r = ink
      ? scaleDrawing(f, g.corner, dx, dy)
      : resizeFrame(f, g.corner, dx, dy, uniform, Math.max(32, axis * Math.min(1, minScale)));
    const sx = r.width / f.width,
      sy = r.height / f.height;
    const next = g.base.map((o) => {
      if (!g.ids.has(o.id)) return o;
      // Scale about the centre, so a turned member keeps its place inside the box.
      const c = centre(o);
      const min = isFreehand(o) ? 0 : minimumSize(o);
      const mode = resizeMode(o);
      const width = mode === 'fixed' ? o.width : Math.max(min, o.width * sx);
      const note = o.kind === 'sticky' ? scaleType(o, { ...o, width }) : null;
      const height =
        mode === 'fixed'
          ? o.height
          : mode === 'width'
            ? fittedHeight({ ...o, width, autoWidth: false })
            : note?.height ??
              (mode === 'scale' ? (o.height * width) / o.width : Math.max(min, o.height * sy));
      return {
        ...(note ?? o),
        ...(o.kind === 'text' ? { autoWidth: false } : {}),
        x: r.x + (c.x - f.x) * sx - width / 2,
        y: r.y + (c.y - f.y) * sy - height / 2,
        width,
        height,
      };
    });
    return next;
  }
  function move(e: PointerEvent<Element>, point: Point) {
    if (active.current?.pointer !== e.pointerId) return;
    const drag = active.current;
    if (drag.hold) {
      // Ignore finger jitter without introducing an extra undo step.
      if (Math.hypot(e.clientX - drag.hold.x, e.clientY - drag.hold.y) < 8) return;
      clearTimeout(drag.hold.timer);
      drag.hold = undefined;
      setActionsFor(null);
    }
    if (drag.turnTap) {
      if (isTap(drag.turnTap, e)) return;
      drag.turnTap = undefined;
    }
    if (drag.stampTap) {
      if (isTap(drag.stampTap, e)) return;
      drag.stampTap = undefined;
    }
    drag.uniform = e.shiftKey;
    if (e.altKey && drag.mode === 'move' && drag.base === doc.current.current)
      drag.duplicate = true;
    const next = update(point);
    if (drag.mode === 'move') drag.lastMove = next;
    if (next) doc.preview(resolveConnections(next, doc.current.current));
  }
  function cancelGesture() {
    const g = active.current;
    if (!g) return;
    clearTimeout(g.hold?.timer);
    setActionsFor(null);
    doc.preview(doc.current.current);
    select(g.original);
    active.current = null;
    setBox(null);
  }
  function finish(g: Gesture, next?: BoardObject[]) {
    clearTimeout(g.hold?.timer);
    active.current = null;
    setBox(null);
    if (!next) return;
    if (next === doc.current.current) doc.preview(next);
    else doc.commit(assignSections(next, g.ids));
  }
  function lostCapture(e: PointerEvent<Element>) {
    const g = active.current;
    if (!g || g.pointer !== e.pointerId || e.target !== e.currentTarget) return;
    // Capture can be lost before pointerup on a fast drop. WebKit reports
    // (0, 0) here. Keep the last preview, never the lost-capture coordinates.
    // An explicit pointercancel or pinch has already cleared the gesture.
    if (g.lastMove) finish(g, g.lastMove);
    else cancelGesture();
  }
  function end(e: PointerEvent<Element>, point: Point, cancel = false) {
    const g = active.current;
    if (g?.pointer !== e.pointerId) return;
    if (cancel) return cancelGesture();
    if (g.hold) {
      if (Math.hypot(e.clientX - g.hold.x, e.clientY - g.hold.y) < 8) point = g.start;
      else setActionsFor(null);
    }
    if (g.stampTap && isTap(g.stampTap, e)) {
      // Selecting a tiny sticker replaces its overview symbol before pointerup.
      const art = e.currentTarget.querySelector<SVGGElement>(
        `[data-object="${CSS.escape(g.stampTap.id)}"] [data-stamp-art]`,
      );
      if (art) reactToStamp(art);
    } else if (g.mode !== 'box' || point.x !== g.start.x || point.y !== g.start.y) {
      return finish(g, update(point, !!g.turnTap && isTap(g.turnTap, e)));
    }
    finish(g);
  }
  return {
    active,
    box,
    begin,
    move,
    end,
    lostCapture,
    cancelGesture,
    showActions:
      !!actionsFor &&
      actionsFor.length === selected.length &&
      actionsFor.every((id) => selected.includes(id)),
    dismissActions: () => setActionsFor(null),
  };
}

// Ignore tiny finger movements in screen pixels, independent of board zoom.
function isTap(start: Point, e: PointerEvent<Element>) {
  return Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4;
}

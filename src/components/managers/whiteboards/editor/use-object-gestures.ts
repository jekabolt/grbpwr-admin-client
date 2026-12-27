import type { PointerEvent } from 'react';
import { useRef, useState } from 'react';
import { resizeFrame, type Handle, type Point, type Rect } from '../model/camera';
import { cropTo, fullImage, resizeCrop } from '../model/image';
import { marqueeHits } from 'components/managers/tech-card/components/canvas-view';
import {
  BoardObject,
  assignSections,
  bounds,
  centre,
  duplicateItems,
  hiddenContents,
  outline,
  turnPoint,
  turns,
  withChildren,
} from '../model/objects';
import { textSize } from '../model/text';
import { reactToStamp } from '../objects/stamp-motion';
import { fittedHeight, withFontSize } from './text-fit';
import type { useObjectDocument } from './use-object-document';

type Gesture = {
  pointer: number;
  stampTap?: { art: SVGGElement; x: number; y: number };
  mode: 'box' | 'move' | 'resize' | 'rotate';
  start: Point;
  base: BoardObject[];
  ids: Set<string>;
  original: string[];
  additive: boolean;
  frame: Rect | null;
  candidates: { key: string; x: number; y: number; w: number; h: number }[];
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

/** The type grows with the box, as a FigJam sticky's and text's do from a corner. */
const scaleType = (o: BoardObject, next: BoardObject) =>
  withFontSize(next, Math.round(textSize(o) * (next.width / o.width) * 10) / 10);

/**
 * One object resized from a handle in its own, possibly turned, frame. FigJam's per-kind rules:
 * text sides set the wrap width and corners scale the type, a sticky scales with its text,
 * stickies, stamps and images keep their proportions from any handle; the rest follow the handle.
 */
function resizeOne(o: BoardObject, corner: Handle, dx: number, dy: number, shift: boolean) {
  const turned = o.rotation ?? 0;
  const local = turnPoint({ x: dx, y: dy }, { x: 0, y: 0 }, -turned);
  const side = corner.length === 1;
  if (o.kind === 'text' && side && (corner === 'n' || corner === 's')) return o;
  const uniform =
    shift ||
    o.kind === 'sticky' ||
    o.kind === 'stamp' ||
    (o.kind === 'text' && !side) ||
    (o.kind === 'image' && !side);
  let next: BoardObject;
  if (o.kind === 'image' && side) {
    // A lone picture's side crops it; the picture itself stays put.
    next = { ...o, ...cropTo(resizeCrop(o, fullImage(o), corner, local.x, local.y), fullImage(o)) };
  } else {
    next = { ...o, ...resizeFrame(o, corner, local.x, local.y, uniform) };
    if ((o.kind === 'text' && !side) || o.kind === 'sticky') next = scaleType(o, next);
    else if (o.kind === 'text') next = { ...next, height: fittedHeight(next) };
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
  function begin(e: PointerEvent<SVGSVGElement>, point: Point, writable: boolean) {
    const target = e.target as Element;
    const corner = target.closest('[data-resize]')?.getAttribute('data-resize') as Handle | null;
    const rotate = !!target.closest('[data-rotate]');
    const resize = !!corner || rotate;
    const object = target.closest('[data-object]');
    const id = object?.getAttribute('data-object');
    const base = doc.current.current;
    let ids = resize ? selected : [];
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
    const roots = new Set(ids.filter((key) => e.altKey || !base.find((o) => o.id === key)?.locked));
    const members = resize ? roots : withChildren(base, roots);
    const movable = base.filter((o) => members.has(o.id));
    select(!id && !resize && e.shiftKey ? selected : ids);
    const mode = rotate ? 'rotate' : resize ? 'resize' : id ? 'move' : 'box';
    if (mode !== 'box' && (!writable || !movable.length)) return;
    const art =
      hit?.kind === 'stamp' && mode === 'move' && !e.shiftKey && !e.altKey
        ? object?.querySelector<SVGGElement>('[data-stamp-art]')
        : null;
    e.currentTarget.setPointerCapture(e.pointerId);
    active.current = {
      pointer: e.pointerId,
      stampTap: art ? { art, x: e.clientX, y: e.clientY } : undefined,
      mode,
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
                return { key: o.id, x, y, w, h };
              })
          : [],
      duplicate: e.altKey && mode === 'move',
      corner: corner ?? 'se',
      uniform: false,
    };
  }
  function update(point: Point) {
    const g = active.current;
    if (!g) return;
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
      select([
        ...new Set([
          ...(g.additive ? g.original : []),
          ...marqueeHits({ x: rect.x, y: rect.y, w: rect.width, h: rect.height }, g.candidates),
        ]),
      ]);
      return;
    }
    if (!dx && !dy && g.base === doc.current.current) return g.base;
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
      const by =
        resized.length === 1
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
    if (g.mode === 'resize' && resized.length === 1)
      return g.base.map((o) => (g.ids.has(o.id) ? resizeOne(o, g.corner, dx, dy, g.uniform) : o));
    // A set scales as one box; it keeps its proportions when any member must.
    const side = g.corner.length === 1;
    const uniform =
      g.uniform ||
      resized.some(
        (o) => o.kind === 'sticky' || o.kind === 'stamp' || (o.kind === 'image' && !side),
      );
    const next = g.base.map((o) => {
      if (!g.ids.has(o.id)) return o;
      if (g.mode === 'move' || !f) return { ...o, x: o.x + dx, y: o.y + dy };
      const r = resizeFrame(f, g.corner, dx, dy, uniform);
      const sx = r.width / f.width,
        sy = r.height / f.height;
      // Scale about the centre, so a turned member keeps its place inside the box.
      const c = centre(o);
      const width = Math.max(32, o.width * sx),
        height = Math.max(32, o.height * sy);
      const scaled = {
        ...o,
        x: r.x + (c.x - f.x) * sx - width / 2,
        y: r.y + (c.y - f.y) * sy - height / 2,
        width,
        height,
      };
      return o.kind === 'sticky' ? scaleType(o, scaled) : scaled;
    });
    return next;
  }
  function move(e: PointerEvent<SVGSVGElement>, point: Point) {
    if (active.current?.pointer !== e.pointerId) return;
    const drag = active.current;
    if (drag.stampTap) {
      if (isStampTap(drag.stampTap, e)) return;
      drag.stampTap = undefined;
    }
    drag.uniform = e.shiftKey;
    if (e.altKey && drag.mode === 'move' && drag.base === doc.current.current)
      drag.duplicate = true;
    const next = update(point);
    if (next) doc.preview(next);
  }
  function cancelGesture() {
    const g = active.current;
    if (!g) return;
    doc.preview(doc.current.current);
    select(g.original);
    active.current = null;
    setBox(null);
  }
  function end(e: PointerEvent<SVGSVGElement>, point: Point, cancel = false) {
    const g = active.current;
    if (g?.pointer !== e.pointerId) return;
    if (cancel) return cancelGesture();
    if (g.stampTap && isStampTap(g.stampTap, e)) {
      reactToStamp(g.stampTap.art);
    } else if (g.mode !== 'box' || point.x !== g.start.x || point.y !== g.start.y) {
      const next = update(point);
      if (next) {
        doc.preview(doc.current.current);
        doc.commit(next === doc.current.current ? next : assignSections(next, g.ids));
      }
    }
    active.current = null;
    setBox(null);
  }
  return { active, box, begin, move, end, cancelGesture };
}

// Ignore tiny finger movements in screen pixels, independent of board zoom.
function isStampTap(start: Point, e: PointerEvent<SVGSVGElement>) {
  return Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4;
}

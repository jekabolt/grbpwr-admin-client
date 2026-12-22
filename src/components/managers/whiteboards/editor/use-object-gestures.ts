import type { PointerEvent } from 'react';
import { useRef, useState } from 'react';
import { resizeFrame, type Handle, type Point, type Rect } from '../model/camera';
import { cropTo, fullImage, resizeCrop } from '../model/image';
import { marqueeHits } from 'components/managers/tech-card/components/canvas-view';
import {
  BoardObject,
  assignSections,
  bounds,
  duplicateItems,
  hiddenContents,
  withChildren,
} from '../model/objects';
import type { useObjectDocument } from './use-object-document';

type Gesture = {
  pointer: number;
  mode: 'box' | 'move' | 'resize';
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
    const resize = !!corner;
    const id = target.closest('[data-object]')?.getAttribute('data-object');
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
    const mode = resize ? 'resize' : id ? 'move' : 'box';
    if (mode !== 'box' && (!writable || !movable.length)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    active.current = {
      pointer: e.pointerId,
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
              .map(({ id: key, x, y, width: w, height: h }) => ({ key, x, y, w, h }))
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
    // FigJam's per-kind rules: a lone image's side crops it (the picture stays put), stickies
    // and images keep their proportions from any handle, everything else follows the handle.
    const side = g.corner.length === 1;
    const crop = side && resized.length === 1 && resized[0].kind === 'image';
    const uniform =
      g.uniform || resized.some((o) => o.kind === 'sticky' || (o.kind === 'image' && !side));
    const next = g.base.map((o) => {
      if (!g.ids.has(o.id)) return o;
      if (g.mode === 'move' || !f) return { ...o, x: o.x + dx, y: o.y + dy };
      if (crop)
        return { ...o, ...cropTo(resizeCrop(o, fullImage(o), g.corner, dx, dy), fullImage(o)) };
      const r = resizeFrame(f, g.corner, dx, dy, uniform);
      const sx = r.width / f.width,
        sy = r.height / f.height;
      return {
        ...o,
        x: r.x + (o.x - f.x) * sx,
        y: r.y + (o.y - f.y) * sy,
        width: Math.max(32, o.width * sx),
        height: Math.max(32, o.height * sy),
      };
    });
    return next;
  }
  function move(e: PointerEvent<SVGSVGElement>, point: Point) {
    if (active.current?.pointer !== e.pointerId) return;
    const drag = active.current;
    drag.uniform = e.shiftKey;
    if (e.altKey && drag.mode === 'move' && drag.base === doc.current.current)
      drag.duplicate = true;
    const next = update(point);
    if (next) doc.preview(next);
  }
  function end(e: PointerEvent<SVGSVGElement>, point: Point, cancel = false) {
    const g = active.current;
    if (g?.pointer !== e.pointerId) return;
    if (cancel) {
      doc.preview(doc.current.current);
      select(g.original);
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
  return { active, box, begin, move, end };
}

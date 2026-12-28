import { sampleInk } from '../model/ink';
import { along, dragBend, route, snapAt, worldPoints, type Anchor } from '../model/connectors';
import { useRef, useState, type PointerEvent } from 'react';
import { simplifyPath } from 'components/managers/tech-card/annotation/geometry';
import type { Point } from '../model/camera';
import { createObject, isConnector, type BoardObject, type DrawingTool } from '../model/objects';
import type { Tool } from './use-camera';

export function useDrawing(
  items: BoardObject[],
  author: string,
  zoom: number,
  commit: (item: BoardObject) => void,
  selectStroke: (item: BoardObject) => void,
) {
  const [snap, setSnap] = useState<Anchor>();
  const stroke = useRef<{
    pointer: number;
    item: BoardObject;
    points: Point[];
    handle?: string;
    tap?: { hit: BoardObject; x: number; y: number; threshold: number };
  } | null>(null);
  const [preview, setPreview] = useState<BoardObject | null>(null);
  function magnet(e: PointerEvent, p: Point, exclude?: string) {
    const target = snapAt(
      items,
      p,
      (e.pointerType === 'touch' ? 24 : 15) / zoom,
      e.metaKey || e.ctrlKey,
      exclude,
    );
    setSnap(target);
    return target;
  }
  function reshape(e: PointerEvent<SVGSVGElement>, item: BoardObject, p: Point, handle: string) {
    stroke.current = { pointer: e.pointerId, item, points: [p], handle };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  /** `style` is the tray's choice for this tool: colour, width, tape. */
  function begin(
    e: PointerEvent<SVGSVGElement | HTMLButtonElement>,
    p: Point,
    tool: Tool,
    style: Pick<BoardObject, 'stroke' | 'strokeWidth' | 'strokeStyle' | 'tape'> = {},
  ) {
    if (!['marker', 'highlighter', 'tape'].includes(tool) && !isConnector(tool)) return false;
    const item = { ...createObject('drawing', p, author), ...style };
    item.drawing = tool as DrawingTool;
    if (isConnector(tool)) item.startAnchor = magnet(e, p);
    // A tap on existing ink picks it. Only a drag starts a new stroke across it.
    const id = (e.target as Element).closest('[data-object]')?.getAttribute('data-object');
    const hit = id ? items.find((o) => o.id === id) : undefined;
    const tap =
      hit?.kind === 'drawing' && !hit.locked && isConnector(hit.drawing) === isConnector(tool)
        ? { hit, x: e.clientX, y: e.clientY, threshold: e.pointerType === 'touch' ? 8 : 4 }
        : undefined;
    stroke.current = { pointer: e.pointerId, item, points: [p], tap };
    e.currentTarget.setPointerCapture(e.pointerId);
    return true;
  }
  function update(e: PointerEvent<SVGSVGElement | HTMLButtonElement>, point: Point, done: boolean) {
    const s = stroke.current;
    if (!s || s.pointer !== e.pointerId) return false;
    if (s.tap) {
      const { hit, x, y, threshold } = s.tap;
      if (Math.hypot(e.clientX - x, e.clientY - y) < threshold) {
        if (done) {
          cancel();
          selectStroke(hit);
        }
        return true;
      }
      s.tap = undefined;
    }
    const first = s.points[0];
    if (isConnector(s.item.drawing)) {
      const handle = s.handle ?? 'end';
      if (Math.hypot(first.x - point.x, first.y - point.y) * zoom < 3) {
        if (done) cancel();
        return true;
      }
      const pts = worldPoints(s.item);
      let a = pts[0] ?? first,
        b = pts.at(-1) ?? point;
      const item = { ...s.item };
      if (handle === 'bend') item.bend = dragBend(item, point, first);
      else if (handle === 'label')
        item.labelPosition = Math.max(0.08, Math.min(0.92, along(item, 0, point).fraction));
      else {
        const start = handle === 'start';
        const fixed = start ? item.endAnchor : item.startAnchor;
        const anchor = magnet(e, point, fixed?.id);
        const other = start ? b : a;
        if (!anchor && e.shiftKey) {
          const angle =
            (Math.round((Math.atan2(point.y - other.y, point.x - other.x) * 4) / Math.PI) *
              Math.PI) /
            4;
          const distance = Math.hypot(point.x - other.x, point.y - other.y);
          point = {
            x: other.x + Math.cos(angle) * distance,
            y: other.y + Math.sin(angle) * distance,
          };
        }
        if (start) {
          a = point;
          item.startAnchor = anchor;
        } else {
          b = point;
          item.endAnchor = anchor;
        }
      }
      const next = route(item, items, a, b);
      if (done) {
        const points = worldPoints(next),
          last = points[points.length - 1];
        if (Math.hypot(points[0].x - last.x, points[0].y - last.y) * zoom > 4) commit(next);
        cancel();
      } else setPreview(next);
      return true;
    }
    if (e.shiftKey) s.points = [first, point];
    else if (s.item.drawing === 'tape') s.points.push(point);
    else {
      // Browsers batch high-frequency pen samples into one pointer move.
      for (const sample of e.nativeEvent.getCoalescedEvents?.() ?? []) {
        sampleInk(
          s.points,
          {
            x: point.x + (sample.clientX - e.clientX) / zoom,
            y: point.y + (sample.clientY - e.clientY) / zoom,
          },
          zoom,
        );
      }
      sampleInk(s.points, point, zoom);
    }
    const points = done && s.item.drawing === 'tape' ? simplifyPath(s.points, 0.5) : s.points;
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    const width = Math.max(1, Math.max(...xs) - x),
      height = Math.max(1, Math.max(...ys) - y);
    const item = {
      ...s.item,
      x,
      y,
      width,
      height,
      points: points.map((p) => ({ x: (p.x - x) / width, y: (p.y - y) / height })),
    };
    if (done) {
      commit(item);
      cancel();
    } else setPreview(item);
    return true;
  }
  function cancel() {
    setSnap(undefined);
    stroke.current = null;
    setPreview(null);
  }
  return {
    begin,
    update,
    cancel,
    preview,
    reshape,
    magnet,
    snap,
    clearSnap: () => setSnap(undefined),
  };
}

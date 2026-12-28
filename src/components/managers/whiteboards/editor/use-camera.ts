import type { PointerEvent, RefObject } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Camera,
  Point,
  Size,
  Rect,
  fitBounds,
  panBy,
  pinchCamera,
  wheelZoomFactor,
  zoomAt,
  zoomStop,
} from '../model/camera';

import { revealInsertion } from './board-layout';
import type { DrawingTool } from '../model/objects';

export type Tool =
  | 'select'
  | 'hand'
  | 'sticky'
  | 'shape'
  | 'ellipse'
  | 'text'
  | 'section'
  | 'code'
  | DrawingTool
  | 'eraser'
  | 'table'
  | 'stamp'
  | 'comment'
  | 'mindmap'
  | 'timer';

/** True while the key goes to a text field: shortcuts must not eat the title's letters. */
export function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

export function useCamera(
  viewport: RefObject<HTMLDivElement | null>,
  content: Rect | null,
  selection: Rect | null,
  writable: boolean,
) {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [tool, setTool] = useState<Tool>('select');
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [cursor, setCursor] = useState<Point | null>(null);
  const placed = useRef(false);
  const initialBounds = useRef(content);
  const drag = useRef<{ id: number; last: Point } | null>(null);

  // Canvas mounts with the saved document. Fit once, then preserve user pan/zoom.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      setSize(next);
      if (!placed.current && next.width > 0 && next.height > 0) {
        placed.current = true;
        setCamera(fitBounds(initialBounds.current, next));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewport]);

  const local = useCallback(
    (clientX: number, clientY: number): Point => {
      const r = viewport.current?.getBoundingClientRect();
      return { x: clientX - (r?.left ?? 0), y: clientY - (r?.top ?? 0) };
    },
    [viewport],
  );

  // A permissions change can leave a drawing tool active without its dock.
  useEffect(() => {
    if (!writable) setTool((current) => (current === 'hand' ? current : 'select'));
  }, [writable]);

  // Wheel: React's onWheel is passive, and a passive listener cannot stop the page from
  // zooming on pinch — hence the native listener. ⌘/Ctrl + wheel (and trackpad pinch, which the
  // browser reports as ctrl + wheel) zooms under the cursor; a plain wheel or two-finger swipe pans.
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Let overlaid lists and text fields scroll independently of the drawing.
      if (
        e.defaultPrevented ||
        typing(e.target) ||
        (e.target instanceof Element &&
          e.target.closest('[role="toolbar"],[role="dialog"],[role="listbox"]'))
      )
        return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const anchor = local(e.clientX, e.clientY);
        const factor = wheelZoomFactor(e.deltaY, e.deltaMode);
        setCamera((c) => zoomAt(c, anchor, c.zoom * factor));
        return;
      }
      const k = e.deltaMode === 1 ? 16 : 1;
      // Shift + wheel on a mouse means «sideways», as everywhere else on the web.
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      setCamera((c) => panBy(c, -dx * k, -dy * k));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [viewport, local]);

  const center = useCallback((): Point => ({ x: size.width / 2, y: size.height / 2 }), [size]);
  const zoomStep = useCallback(
    (dir: 1 | -1) => setCamera((c) => zoomAt(c, center(), zoomStop(c.zoom, dir))),
    [center],
  );
  const zoomTo = useCallback(
    (zoom: number) => setCamera((c) => zoomAt(c, center(), zoom)),
    [center],
  );
  const fit = useCallback(() => setCamera(fitBounds(content, size)), [content, size]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        typing(e.target) ||
        (e.target instanceof Element &&
          e.target.closest('[role=listbox],[role=option],[role=dialog],[role=grid]'))
      )
        return;
      if (e.code === 'Space' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        // Without this the page scrolls and a focused button presses itself.
        e.preventDefault();
        if (!e.repeat) setSpaceHeld(true);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.shiftKey && e.code === 'Digit2' && selection)
        return void (e.preventDefault(), setCamera(fitBounds(selection, size)));
      if (e.shiftKey && e.code === 'Digit1') return void (e.preventDefault(), fit());
      if (e.shiftKey && e.code === 'Digit0') return void (e.preventDefault(), zoomTo(1));
      if (writable && e.code === 'KeyM') {
        setTool(e.shiftKey ? 'highlighter' : 'marker');
        return;
      }
      if (writable && e.code === 'KeyL') {
        setTool(e.shiftKey ? 'elbow' : 'line');
        return;
      }
      if (writable && e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete')) {
        e.preventDefault();
        setTool('eraser');
        return;
      }
      if (writable && e.shiftKey && e.code === 'KeyT') {
        setTool('table');
        return;
      }
      if (writable && e.shiftKey && e.code === 'KeyS') {
        e.preventDefault();
        setTool('section');
        return;
      }
      if (!e.altKey && (e.code === 'Equal' || e.code === 'Minus')) {
        e.preventDefault();
        zoomStep(e.code === 'Equal' ? 1 : -1);
        return;
      }
      if (e.shiftKey) return;
      if (writable && e.code === 'KeyE')
        setTool((current) => (current === 'stamp' ? 'select' : 'stamp'));
      if (writable && e.code === 'KeyC') setTool('comment');
      if (writable && e.code === 'KeyW') setTool('tape');
      if (writable && e.code === 'KeyX') setTool('elbow');
      if (writable && e.code === 'Backquote') setTool('code');
      if (writable && e.code === 'KeyO') setTool('ellipse');
      if (writable && e.code === 'KeyS') setTool('sticky');
      if (writable && e.code === 'KeyT') setTool('text');
      if (writable && e.code === 'KeyR') setTool('shape');
      if (e.code === 'KeyV') setTool('select');
      if (e.code === 'KeyH') setTool('hand');
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    // A held Space must not outlive the window losing focus (⌘Tab mid-pan).
    const blur = () => setSpaceHeld(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [fit, zoomTo, zoomStep, writable, selection, size]);

  const panning = tool === 'hand' || spaceHeld;

  // A second finger owns the gesture until both fingers lift, with every tool.
  const fingers = useRef(new Map<number, Point>());
  const pinching = useRef(false);
  const startTouch = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch' || typing(e.target)) return false;
    const points = fingers.current;
    points.set(e.pointerId, local(e.clientX, e.clientY));
    if (points.size < 2 && !pinching.current) return false;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pinching.current = true;
    drag.current = null;
    setDragging(false);
    return true;
  };
  const moveTouch = (e: PointerEvent<HTMLDivElement>) => {
    const points = fingers.current;
    if (!points.has(e.pointerId)) return;
    const previous = points.get(e.pointerId)!;
    const next = local(e.clientX, e.clientY);
    points.set(e.pointerId, next);
    if (!pinching.current) return;
    e.stopPropagation();
    if (points.size !== 2) return;
    const other = [...points.values()].find((p) => p !== next)!;
    setCamera((c) => pinchCamera(c, [previous, other], [next, other]));
  };
  const endTouch = (e: PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.delete(e.pointerId) || !pinching.current) return;
    // Do not turn the remaining finger into a selection or drag.
    e.stopPropagation();
    if (!fingers.current.size) pinching.current = false;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    // Keep toolbar presses out of pan mode while still letting popovers see outside presses.
    const target = e.target as Element;
    if (
      !e.currentTarget.contains(target) ||
      target.closest('[role="toolbar"],[data-dismiss-tools]')
    )
      return;
    // The middle button pans with any tool, as in every canvas editor.
    if (!(panning && e.button === 0) && e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, last: { x: e.clientX, y: e.clientY } };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') setCursor(local(e.clientX, e.clientY));
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.last.x;
    const dy = e.clientY - d.last.y;
    d.last = { x: e.clientX, y: e.clientY };
    setCamera((c) => panBy(c, dx, dy));
  };
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
  };

  const pan = useCallback((dx: number, dy: number) => setCamera((c) => panBy(c, dx, dy)), []);
  return {
    pan,
    revealInsertion: useCallback(
      (item: Rect, area: Rect) => setCamera((c) => revealInsertion(c, item, area)),
      [],
    ),
    size,
    camera,
    tool,
    setTool,
    panning,
    dragging,
    cursor,
    zoomStep,
    zoomTo,
    reveal: (rect: Rect) => setCamera(fitBounds(rect, size)),
    fit,
    startTouch,
    handlers: {
      onPointerMoveCapture: moveTouch,
      onPointerUpCapture: endTouch,
      onPointerCancelCapture: endTouch,
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onPointerLeave: () => setCursor(null),
    },
  };
}

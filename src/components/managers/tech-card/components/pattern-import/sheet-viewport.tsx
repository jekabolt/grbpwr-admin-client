// The wizard's drawing surface: an SVG over the sheet in mm, with the SAME gesture grammar as the
// piece-match sheet (nesting/piece-sheet.tsx) — wheel zooms at the cursor, drag pans, a click
// under the drag slop is a pick, double click returns to the whole sheet. PieceSheet itself is
// bound to PieceDTO (parsed DXF pieces); the wizard draws IR polylines, seeds and lassos, so the
// gesture code is repeated here rather than bent into that component.
//
// Y is flipped in the numbers (`vy`), not by a group transform, for the reason PieceSheet gives:
// a transform would mirror every label too.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { BoxMm, PtMm } from 'lib/pattern-import/types';
import { cn } from 'lib/utility';

export type ViewBox = { x: number; y: number; w: number; h: number };

// The rendered viewBox includes temporary space for the current aspect ratio.
// Saving that padding during a tool switch compounds it after each resize.
export function sheetCameraBounds(
  svg: Pick<SVGSVGElement, 'dataset'> | null | undefined,
): BoxMm | undefined {
  const raw = svg?.dataset.sheetCamera;
  if (!raw) return;
  const [x, y, w, h] = raw.split(' ').map(Number);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return;
  return { minX: x, maxX: x + w, minY: -y - h, maxY: -y };
}

export type SheetKeyboardView = Readonly<{
  action: 'focus' | 'in' | 'out';
  bounds?: BoxMm;
  paddingRatio?: number;
  sequence: number;
}>;

export type ViewTool = 'pan' | 'point' | 'lasso' | 'box' | 'marquee' | 'move' | 'direct';
export type ViewModifiers = Readonly<{ shiftKey: boolean; toggle?: boolean }>;

export function hasSheetSelectionModifier(event: {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}) {
  return event.shiftKey || event.ctrlKey || event.metaKey;
}

export const vy = (y: number) => -y;
export const ptsAttr = (pts: readonly PtMm[]) => pts.map((p) => `${p.x},${vy(p.y)}`).join(' ');
export function f32Attr(a: Float32Array) {
  let s = '';
  for (let i = 0; i < a.length; i += 2) s += `${a[i]},${-a[i + 1]} `;
  return s;
}

// Ink ramp of the sheet — the same greys the piece-match sheet and the marker editor use; red is
// kept for "broken", blue for "needs a human" (DESIGN.md colour semantics).
export const SHEET_INK = {
  source: '#b8b8b8',
  ink: '#111111',
  mut: '#8a8a8a',
  fill: '#f2f2f2',
  pick: '#e0e0e0',
  red: '#c22222',
  blue: '#2323ff',
  green: '#0f7a34',
} as const;

const DRAG_SLOP = 4;
const MAX_ZOOM_OUT_FACTOR = 8;
const MAX_ZOOM_IN_FACTOR = 400;
const FALLBACK_VIEWPORT_WIDTH_PX = 700;

export function clampSheetViewportWidth(nextWidth: number, fitWidth: number): number {
  const safeFit = Number.isFinite(fitWidth) && fitWidth > 0 ? fitWidth : 1;
  const safeNext = Number.isFinite(nextWidth) && nextWidth > 0 ? nextWidth : safeFit;
  return Math.min(safeFit * MAX_ZOOM_OUT_FACTOR, Math.max(safeFit / MAX_ZOOM_IN_FACTOR, safeNext));
}

/**
 * Expands (never crops or distorts) a CAD viewBox to the live canvas aspect ratio. Keeping the
 * SVG and viewBox ratios equal removes the inert letterbox bands which otherwise look like part
 * of the work surface but cannot be converted to millimetres.
 */
export function fitSheetViewportBoxToAspect(
  box: ViewBox,
  viewportWidthPx: number,
  viewportHeightPx: number,
): ViewBox {
  if (
    !Number.isFinite(viewportWidthPx) ||
    !Number.isFinite(viewportHeightPx) ||
    viewportWidthPx <= 0 ||
    viewportHeightPx <= 0
  )
    return box;
  const viewportAspect = viewportWidthPx / viewportHeightPx;
  const boxAspect = box.w / box.h;
  if (Math.abs(viewportAspect - boxAspect) < 1e-9) return box;
  if (viewportAspect > boxAspect) {
    const width = box.h * viewportAspect;
    return { ...box, x: box.x - (width - box.w) / 2, w: width };
  }
  const height = box.w / viewportAspect;
  return { ...box, y: box.y - (height - box.h) / 2, h: height };
}

// Fit the drawing within the exposed area, then extend the SVG viewBox to
// include the overlaid controls. The full surface remains available for pan.
// A tool opening must not move a piece under the user's finger.
export function fitSheetWithClearance(
  box: ViewBox,
  width: number,
  height: number,
  top: number,
  bottom: number,
): ViewBox {
  if (!width || !height || (!top && !bottom)) return fitSheetViewportBoxToAspect(box, width, height);
  const scale = Math.min(1, (height * 0.4) / (top + bottom));
  const usable = height - (top + bottom) * scale;
  const inner = fitSheetViewportBoxToAspect(box, width, usable);
  const unit = inner.h / usable;
  return { ...inner, y: inner.y - top * scale * unit, h: height * unit };
}

export function resolveSheetViewportUnit(boxWidthMm: number, viewportWidthPx: number): number {
  const safeBoxWidth = Number.isFinite(boxWidthMm) && boxWidthMm > 0 ? boxWidthMm : 1;
  const safeViewportWidth =
    Number.isFinite(viewportWidthPx) && viewportWidthPx > 0
      ? viewportWidthPx
      : FALLBACK_VIEWPORT_WIDTH_PX;
  return safeBoxWidth / safeViewportWidth;
}

export function canvasHandleRadius(unit: number, preferredMm: number): number {
  return Math.min(3 * unit, Math.max(1.6 * unit, preferredMm));
}

export function spacedCanvasPoints(
  points: readonly PtMm[],
  indices: readonly number[],
  minimumMm: number,
): ReadonlySet<number> {
  const accepted = new Set<number>();
  for (const index of indices) {
    const point = points[index];
    if (!point) continue;
    if (
      [...accepted].some(
        (other) => Math.hypot(point.x - points[other]!.x, point.y - points[other]!.y) < minimumMm,
      )
    )
      continue;
    accepted.add(index);
  }
  return accepted;
}

export function SheetViewport({
  bbox,
  tool = 'pan',
  onPick,
  onPoint,
  onLasso,
  onBox,
  onMove,
  onDirectDragStart,
  className,
  children,
  focus,
  reveal,
  fitRequest = 0,
  fitClearance,
  keyboardView,
}: {
  bbox: BoxMm;
  keyboardView?: SheetKeyboardView;
  tool?: ViewTool;
  /** Pointer released without dragging. Lasso clicks include the existing sheet-space point. */
  onPick?: (
    key: string,
    modifiers: ViewModifiers & Readonly<{ pointMm?: PtMm }>,
    event?: PointerEvent<SVGSVGElement>,
    pressedTarget?: EventTarget,
  ) => void;
  /** 'point' tool: a click on the sheet, in mm. */
  onPoint?: (pt: PtMm) => void;
  /** 'lasso' and 'marquee' tools report a closed selection polygon in mm. */
  onLasso?: (pts: PtMm[], modifiers: ViewModifiers) => void;
  /** 'box' reports normalized bounds during the drag, then once with done on release. */
  onBox?: (b: BoxMm, done: boolean) => void;
  /** 'move' tool: incremental, finite millimetre delta for the keyed SVG element being dragged. */
  onMove?: (key: string, deltaMm: PtMm, modifiers: ViewModifiers) => void;
  /** A direct drag paints a temporary SVG transform and commits its total delta on release. */
  onDirectDragStart?: (key: string, svg: SVGSVGElement) => (deltaMm: PtMm | null) => void;
  className?: string;
  /** Zoom to this box when it changes (e.g. the selected piece). null = leave the view alone. */
  focus?: BoxMm | null;
  /**
   * Bring this box into view without zooming (a hovered tile's outline): the view pans only when
   * the box is off-screen, and fits it when it is larger than the view. null = leave it alone.
   */
  reveal?: BoxMm | null;
  /** Reset to the complete fitted sheet whenever this caller-owned request changes. */
  fitRequest?: number;
  fitClearance?: (svg: SVGSVGElement) => { top: number; bottom: number; labelBottom?: number };
  children: (v: { box: ViewBox; unit: number; zoom: number; labelBox?: ViewBox }) => ReactNode;
}) {
  const rawFit = boxOf(bbox, 0.03);
  const [view, setView] = useState<ViewBox | null>(null);
  const [viewportSize, setViewportSize] = useState<Readonly<{
    width: number;
    height: number;
    top: number;
    bottom: number;
    labelBottom: number;
  }> | null>(null);
  const fit = fitSheetWithClearance(
    rawFit,
    viewportSize?.width ?? 0,
    viewportSize?.height ?? 0,
    viewportSize?.top ?? 0,
    viewportSize?.bottom ?? 0,
  );
  const box = fitSheetViewportBoxToAspect(
    view ?? fit,
    viewportSize?.width ?? 0,
    viewportSize?.height ?? 0,
  );
  const svgRef = useRef<SVGSVGElement | null>(null);
  const gesture = useRef<{
    pointerId: number;
    px: number;
    py: number;
    box: ViewBox;
    key: string;
    pressedTarget: EventTarget;
    directPiece: boolean;
    stopTracking?: () => void;
    moved: boolean;
    modifiers: ViewModifiers;
    region: boolean;
    drawRegion: PtMm[];
    origin?: PtMm;
    preview?: ReturnType<NonNullable<typeof onDirectDragStart>>;
    scale?: number;
    lastPx: number;
    lastPy: number;
  } | null>(null);
  type Gesture = NonNullable<typeof gesture.current>;
  const moveCallback = useRef(onMove);
  moveCallback.current = onMove;
  useEffect(() => () => gesture.current?.stopTracking?.(), []);

  const [panning, setPanning] = useState(false);
  const selectionPolygon = useRef<SVGPolygonElement>(null);

  function paintSelection(points: PtMm[]) {
    const polygon = selectionPolygon.current;
    polygon?.setAttribute('points', ptsAttr(points));
    polygon?.setAttribute('visibility', points.length > 1 ? 'visible' : 'hidden');
  }

  function boxSelection(a: PtMm, b: PtMm): PtMm[] {
    return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  }

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) return;
      const { top = 0, bottom = 0, labelBottom = bottom } = fitClearance?.(svg) ?? {};
      setViewportSize((current) =>
        current?.width === rect.width && current.height === rect.height &&
        current.top === top && current.bottom === bottom && current.labelBottom === labelBottom
          ? current
          : Object.freeze({ width: rect.width, height: rect.height, top, bottom, labelBottom }),
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [fitClearance]);

  const focusKey = focus ? `${focus.minX}|${focus.minY}|${focus.maxX}|${focus.maxY}` : '';
  useEffect(() => {
    if (focus) setView(boxOf(focus, 0.25));
    // focusKey stands for `focus`: a new object with the same numbers must not re-zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  const revealKey = reveal ? `${reveal.minX}|${reveal.minY}|${reveal.maxX}|${reveal.maxY}` : '';
  useEffect(() => {
    if (!reveal) return;
    setView((v) => {
      const b = v ?? fit;
      const r = boxOf(reveal, 0);
      if (r.x >= b.x && r.y >= b.y && r.x + r.w <= b.x + b.w && r.y + r.h <= b.y + b.h) return v;
      if (r.w > b.w || r.h > b.h) return boxOf(reveal, 0.25);
      return { ...b, x: r.x + r.w / 2 - b.w / 2, y: r.y + r.h / 2 - b.h / 2 };
    });
    // revealKey stands for `reveal` (same numbers, no pan)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealKey]);

  useEffect(() => {
    if (fitRequest > 0) setView(null);
  }, [fitRequest]);

  useEffect(() => {
    if (!keyboardView) return;
    if (keyboardView.action === 'focus') {
      setView(
        keyboardView.bounds ? boxOf(keyboardView.bounds, keyboardView.paddingRatio ?? 0.25) : null,
      );
      return;
    }
    const factor = keyboardView.action === 'in' ? 1 / 1.15 : 1.15;
    setView((view) => {
      const current = view ?? fit;
      const w = clampSheetViewportWidth(current.w * factor, fit.w);
      const h = (current.h * w) / current.w;
      return {
        x: current.x + (current.w - w) / 2,
        y: current.y + (current.h - h) / 2,
        w,
        h,
      };
    });
    // The effect runs once per keyboard command. Resizing must not replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboardView]);

  const metricsOf = (b: ViewBox) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const scale = Math.min(r.width / b.w, r.height / b.h);
    return {
      scale,
      padX: (r.width - b.w * scale) / 2,
      padY: (r.height - b.h * scale) / 2,
      rect: r,
    };
  };
  const toMm = (clientX: number, clientY: number, b: ViewBox): PtMm | null => {
    const m = metricsOf(b);
    if (!m) return null;
    const x = b.x + (clientX - m.rect.left - m.padX) / m.scale;
    const ysvg = b.y + (clientY - m.rect.top - m.padY) / m.scale;
    return { x, y: -ysvg };
  };

  // Non-passive wheel (React's root listener is passive and cannot preventDefault).
  const boxRef = useRef(box);
  boxRef.current = box;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      const b = boxRef.current;
      const m = metricsOf(b);
      if (!m) return;
      const at = {
        x: b.x + (e.clientX - m.rect.left - m.padX) / m.scale,
        y: b.y + (e.clientY - m.rect.top - m.padY) / m.scale,
      };
      const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15;
      const w = clampSheetViewportWidth(b.w * factor, fit.w);
      const k = w / b.w;
      setView({ x: at.x - (at.x - b.x) * k, y: at.y - (at.y - b.y) * k, w, h: b.h * k });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
    // fit changes only with bbox
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit.w]);

  const end = () => {
    const previous = gesture.current;
    gesture.current = null;
    previous?.stopTracking?.();
    previous?.preview?.(null);
    paintSelection([]);
    setPanning(false);
  };

  // A second finger takes ownership before a drawing tool in an ancestor can
  // consume the pointer. Neither release should pick a piece or finish an edit.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const doc = svg.ownerDocument;
    type Contact = globalThis.PointerEvent;
    const fingers = new Map<number, Contact>();
    let pinching = false;
    let canceling: Contact | undefined;
    const pair = () => {
      const [a, b] = fingers.values();
      return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      };
    };
    let start: { point: ReturnType<typeof pair>; box: ViewBox; rect: DOMRect } | undefined;
    const resetPair = () => {
      start = fingers.size === 2
        ? { point: pair(), box: boxRef.current, rect: svg.getBoundingClientRect() }
        : undefined;
    };
    const stop = (e: Contact) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
    };
    const down = (e: Contact) => {
      if (e.pointerType !== 'touch' || !e.composedPath().includes(svg)) return;
      fingers.set(e.pointerId, e);
      if (fingers.size < 2) return;
      stop(e);
      if (!pinching) {
        pinching = true;
        const [first] = fingers.values();
        // Cancel a captured handle or a tool preview just as a system interruption would.
        canceling = new PointerEvent('pointercancel', {
          bubbles: true, pointerId: first.pointerId, pointerType: 'touch',
          clientX: first.clientX, clientY: first.clientY, isPrimary: first.isPrimary,
        });
        first.target?.dispatchEvent(canceling);
        canceling = undefined;
        end();
      }
      resetPair();
    };
    const move = (e: Contact) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, e);
      if (!pinching) return;
      stop(e);
      if (!start) return;
      const { point, rect, box: initial } = start;
      if (!rect.width || !rect.height) return;
      const next = pair();
      const w = clampSheetViewportWidth(initial.w * point.distance / next.distance, fit.w);
      const h = initial.h * (w / initial.w);
      // Keep the sheet point under the moving midpoint, including at the zoom limits.
      setView({
        x: initial.x + ((point.x - rect.left) * initial.w - (next.x - rect.left) * w) / rect.width,
        y: initial.y + ((point.y - rect.top) * initial.h - (next.y - rect.top) * h) / rect.height,
        w, h,
      });
    };
    const up = (e: Contact) => {
      if (e === canceling || !fingers.delete(e.pointerId) || !pinching) return;
      stop(e);
      resetPair();
      if (!fingers.size) pinching = false;
    };
    const clear = () => {
      fingers.clear();
      pinching = false;
      start = undefined;
    };
    doc.addEventListener('pointerdown', down, true);
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('pointerup', up, true);
    doc.addEventListener('pointercancel', up, true);
    doc.defaultView?.addEventListener('blur', clear);
    return () => {
      doc.removeEventListener('pointerdown', down, true);
      doc.removeEventListener('pointermove', move, true);
      doc.removeEventListener('pointerup', up, true);
      doc.removeEventListener('pointercancel', up, true);
      doc.defaultView?.removeEventListener('blur', clear);
    };
  }, [fit.w]);

  function reportBox(a: PtMm, b: PtMm, done: boolean) {
    onBox?.(
      {
        minX: Math.min(a.x, b.x),
        minY: Math.min(a.y, b.y),
        maxX: Math.max(a.x, b.x),
        maxY: Math.max(a.y, b.y),
      },
      done,
    );
  }

  function pastSlop(st: Gesture, x: number, y: number) {
    return Math.abs(x - st.px) + Math.abs(y - st.py) >= DRAG_SLOP;
  }

  function movePiece(st: Gesture, x: number, y: number, svg: SVGSVGElement) {
    if (!st.key || !st.scale) return;
    if (!st.moved && st.directPiece) st.preview = onDirectDragStart?.(st.key, svg);
    st.moved = true;
    if (st.preview) {
      st.preview({ x: (x - st.px) / st.scale, y: (st.py - y) / st.scale });
    } else {
      moveCallback.current?.(
        st.key,
        { x: (x - st.lastPx) / st.scale, y: (st.lastPy - y) / st.scale },
        st.modifiers,
      );
    }
    st.lastPx = x;
    st.lastPy = y;
  }

  function finishPiece(st: Gesture, x: number, y: number) {
    end();
    if (!st.scale || (!st.moved && !pastSlop(st, x, y))) return;
    // The release can arrive past the last delivered move, even before the first move.
    const fromX = st.preview ? st.px : st.lastPx;
    const fromY = st.preview ? st.py : st.lastPy;
    const delta = { x: (x - fromX) / st.scale, y: (fromY - y) / st.scale };
    if (delta.x || delta.y) moveCallback.current?.(st.key, delta, st.modifiers);
  }

  function trackPieceOutsideViewport(st: Gesture, svg: SVGSVGElement) {
    const doc = svg.ownerDocument;
    const matches = (event: globalThis.PointerEvent) =>
      gesture.current === st && event.pointerId === st.pointerId;
    const outside = (event: globalThis.PointerEvent) => !event.composedPath().includes(svg);
    const move = (event: globalThis.PointerEvent) => {
      if (!matches(event) || !outside(event)) return;
      if (!(event.buttons & 1)) finishPiece(st, st.lastPx, st.lastPy);
      else if (st.moved || pastSlop(st, event.clientX, event.clientY))
        movePiece(st, event.clientX, event.clientY, svg);
    };
    const up = (event: globalThis.PointerEvent) => {
      if (matches(event) && outside(event)) finishPiece(st, event.clientX, event.clientY);
    };
    const cancel = (event: globalThis.PointerEvent) => {
      if (matches(event) && outside(event)) end();
    };
    const blur = () => {
      if (gesture.current === st) finishPiece(st, st.lastPx, st.lastPy);
    };
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('pointerup', up, true);
    doc.addEventListener('pointercancel', cancel, true);
    doc.defaultView?.addEventListener('blur', blur);
    return () => {
      doc.removeEventListener('pointermove', move, true);
      doc.removeEventListener('pointerup', up, true);
      doc.removeEventListener('pointercancel', cancel, true);
      doc.defaultView?.removeEventListener('blur', blur);
    };
  }

  const unit = resolveSheetViewportUnit(box.w, viewportSize?.width ?? FALLBACK_VIEWPORT_WIDTH_PX);
  // Keep the fitted overview clear of fixed controls. During zoom and pan
  // annotations must travel with their pieces, even beyond the viewport.
  const labelBox = !view && viewportSize && fitClearance ? {
    x: box.x,
    y: box.y + viewportSize.top * unit,
    w: box.w,
    h: box.h - (viewportSize.top + viewportSize.labelBottom) * unit,
  } : undefined;
  const selectsRegion = tool === 'lasso' || tool === 'marquee';
  const cursor =
    selectsRegion || tool === 'box'
      ? 'cursor-crosshair'
      : tool === 'point'
        ? 'cursor-cell'
        : tool === 'move'
          ? 'cursor-move'
          : panning
            ? 'cursor-grabbing'
            : 'cursor-grab';

  return (
    <svg
      ref={svgRef}
      xmlns='http://www.w3.org/2000/svg'
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      preserveAspectRatio='xMidYMid meet'
      data-sheet-viewport=''
      data-sheet-camera={view ? `${view.x} ${view.y} ${view.w} ${view.h}` : undefined}
      data-sheet-viewport-unit={unit}
      className={cn('block h-full w-full touch-none select-none bg-bgColor', cursor, className)}
      onContextMenu={(event) => {
        if (tool !== 'direct' || !event.ctrlKey) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || gesture.current) return;
        const key = (e.target as Element).closest?.('[data-key]')?.getAttribute('data-key') ?? '';
        const direct = tool === 'direct';
        const modified = direct && hasSheetSelectionModifier(e);
        const region = selectsRegion || (modified && !key);
        const origin =
          region || tool === 'box' ? toMm(e.clientX, e.clientY, box) ?? undefined : undefined;
        // A pointer selection is painted on the pattern, without focusing its SVG bounding box.
        if (direct && key) {
          e.preventDefault();
          const focused = e.currentTarget.ownerDocument.activeElement;
          if (focused instanceof HTMLElement || focused instanceof SVGElement) focused.blur();
        }
        const st: Gesture = {
          pointerId: e.pointerId,
          px: e.clientX,
          py: e.clientY,
          box,
          key,
          pressedTarget: e.target,
          directPiece: direct && !!key && !region,
          moved: false,
          modifiers: { shiftKey: e.shiftKey, toggle: modified },
          region,
          origin,
          drawRegion: origin ? [origin] : [],
          lastPx: e.clientX,
          lastPy: e.clientY,
          scale: metricsOf(box)?.scale,
        };
        gesture.current = st;
        if (st.directPiece) st.stopTracking = trackPieceOutsideViewport(st, e.currentTarget);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const st = gesture.current;
        if (st?.pointerId !== e.pointerId) return;
        const dx = e.clientX - st.px;
        const dy = e.clientY - st.py;
        if (tool === 'box') {
          const point = toMm(e.clientX, e.clientY, st.box);
          if (st.origin && point && (st.moved || dx || dy)) {
            st.moved = true;
            reportBox(st.origin, point, false);
          }
          return;
        }
        if (st.directPiece && !(e.buttons & 1)) {
          finishPiece(st, st.lastPx, st.lastPy);
          return;
        }
        if (!st.moved && !pastSlop(st, e.clientX, e.clientY)) return;
        if (st.region) {
          const p = toMm(e.clientX, e.clientY, st.box);
          if (!p) return;
          if (tool !== 'lasso' && st.origin) st.drawRegion = boxSelection(st.origin, p);
          else st.drawRegion.push(p);
          paintSelection(st.drawRegion);
          st.moved = true;
          return;
        }
        if (tool === 'move' || st.directPiece) {
          movePiece(st, e.clientX, e.clientY, e.currentTarget);
          return;
        }
        if (!st.moved) {
          st.moved = true;
          st.key = '';
          setPanning(true);
        }
        if (st.scale)
          setView({ ...st.box, x: st.box.x - dx / st.scale, y: st.box.y - dy / st.scale });
      }}
      onPointerUp={(e) => {
        const st = gesture.current;
        if (st?.pointerId !== e.pointerId) return;
        const endPoint = toMm(e.clientX, e.clientY, st.box) ?? undefined;
        const releasePastSlop = pastSlop(st, e.clientX, e.clientY);
        if (tool === 'box') {
          end();
          if (st.origin && endPoint && (st.moved || releasePastSlop))
            reportBox(st.origin, endPoint, true);
          return;
        }
        if (
          !st.region &&
          st.key &&
          (st.directPiece || tool === 'move') &&
          st.scale &&
          (st.moved || releasePastSlop)
        ) {
          finishPiece(st, e.clientX, e.clientY);
          return;
        }
        end();
        if (st.region && (st.moved || (tool !== 'lasso' && releasePastSlop))) {
          const points =
            tool !== 'lasso' && st.origin && endPoint
              ? boxSelection(st.origin, endPoint)
              : st.drawRegion;
          if (points.length >= 3) onLasso?.(points, st.modifiers);
        } else if (!st.moved) {
          if (!st.key && tool === 'point') {
            if (endPoint) onPoint?.(endPoint);
          } else onPick?.(st.key, { ...st.modifiers, pointMm: endPoint }, e, st.pressedTarget);
        }
      }}
      onPointerCancel={(e) => {
        if (gesture.current?.pointerId === e.pointerId) end();
      }}
      onLostPointerCapture={(e) => {
        const st = gesture.current;
        if (e.target !== e.currentTarget || st?.pointerId !== e.pointerId) return;
        // A piece keeps tracking through the document until release or cancellation.
        if (!st.directPiece) end();
      }}
      onDoubleClick={tool === 'direct' ? undefined : () => setView(null)}
    >
      <rect
        data-sheet-viewport-hit-surface=''
        x={box.x}
        y={box.y}
        width={box.w}
        height={box.h}
        fill='var(--color-bgColor)'
      />
      {children({ box, unit, labelBox, zoom: fit.w / box.w })}
      {(selectsRegion || tool === 'direct') && (
        <polygon
          ref={selectionPolygon}
          data-sheet-selection-preview=''
          visibility='hidden'
          fill={SHEET_INK.blue}
          fillOpacity={0.06}
          stroke={SHEET_INK.blue}
          strokeWidth={1.2}
          strokeDasharray='6 4'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
    </svg>
  );
}

function boxOf(b: BoxMm, padRatio: number): ViewBox {
  const w = Math.max(b.maxX - b.minX, 1);
  const h = Math.max(b.maxY - b.minY, 1);
  const pad = Math.max(w, h) * padRatio;
  return { x: b.minX - pad, y: vy(b.maxY) - pad, w: w + 2 * pad, h: h + 2 * pad };
}

/** Point-in-polygon (even-odd), mm. */
export function inside(p: PtMm, poly: readonly PtMm[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      hit = !hit;
  }
  return hit;
}

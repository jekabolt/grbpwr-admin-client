import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { connectedInk, vectorInk } from './pdf-stroke-highlight';
import type { PdfPick } from 'lib/pattern-import/pieces/ink-contour/pdf-trace';
import { Button } from 'ui';
import { containingPage, useOutlinePage, type RenderOutlinePage } from './outline-page';
import { poseBox } from 'lib/pattern-import/assemble/holes';
import { bboxOf, segNearest } from 'lib/pattern-import/pieces/geom';
import {
  deformCornerPath,
  type ElasticGesture,
} from 'lib/pattern-import/pieces/ink-contour/elastic-path';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import type { BoxMm, ImportSession, PagePose, PtMm, StageIO } from 'lib/pattern-import/types';
import { f32Attr, ptsAttr, SHEET_INK } from '../sheet-viewport';

type InkRow = { label: string; path: string; fills?: string };
type SizeLayers = { target: InkRow; smaller?: InkRow; larger?: InkRow };

export function outlineSizeLayers(
  session: ImportSession,
  seed: number,
  rank: number,
  /** 5a: the PDF's own print only (`printedInk`), never the size's class lines in its place. */
  printedOnly = false,
): SizeLayers | undefined {
  const chains = session.chains;
  const family = session.pieces?.families.find((f) => f.seed === seed);
  const sizes = session.sizes?.run.sizes;
  if (!chains || !family || !sizes) return;
  const declared = new Set(family.candidates.map((c) => c.rank));
  const order = sizes.filter((s) => declared.has(s.rank)).sort((a, b) => a.rank - b.rank);
  const i = order.findIndex((s) => s.rank === rank);
  if (i < 0) return;
  const layer = (s: (typeof order)[number] | undefined) => {
    if (
      !s ||
      s.classId == null ||
      sizes.some((other) => other !== s && other.classId === s.classId)
    )
      return;
    let path: string | undefined = chains.printedInk?.[s.classId];
    if (!path && !printedOnly) {
      const row = chains.classes.find((c) => c.id === s.classId && c.role === 'size');
      path = row?.chains
        .flatMap((id) => {
          const points = chains.chainPreview[id];
          return points?.length >= 4 ? ['M' + f32Attr(points)] : [];
        })
        .join('');
    }
    const glyphs = chains.printedGlyphs?.[s.classId];
    return path ? { label: s.label, path: glyphs?.axes ?? path, fills: glyphs?.fills } : undefined;
  };
  const target = layer(order[i]);
  return target && { target, smaller: layer(order[i - 1]), larger: layer(order[i + 1]) };
}

type Props = {
  sheet?: StageIO['assemble']['out'] | null;
  context?: BoxMm;
  startWithSource?: boolean;
  referenceLabel?: string;
  printedFragments?: PtMm[][];
  issue?: PtMm | null;
  issueLabel?: string;
  sizeLayers?: SizeLayers;
  strokeSegments?: [PtMm, PtMm][];
  savedPatches?: PtMm[][];
  before?: PtMm[];
  beforeClosed?: boolean;
  /** Open replacement span with fixed ends, in sheet millimetres. */
  after?: PtMm[];
  afterClosed?: boolean;
  own?: PtMm[];
  handles?: PtMm[];
  /**
   * b9, 7 Dec (A4): what a refused preview fails on — the moved section (a line) or the chosen
   * points — marked over the picture in red, with the reason beside the drawing.
   */
  refused?: { points: PtMm[]; kind: 'section' | 'points'; reason: string };
  vertex?: PtMm | null;
  pin?: PtMm | null;
  renderPage?: RenderOutlinePage;
  onPick?: (pt: PtMm) => void;
  onDrawPoint?: (pt: PtMm) => void;
  drawnPoints?: readonly PtMm[];
  targetPrint?: StageIO['target-print']['out'];
  pdfStart?: PdfPick;
  onPickPdf?: (pick: PdfPick) => void;
  /** b9, 7 Dec (A7): a click near no mark of `own` — the caller says why nothing was picked. */
  onMiss?: (pt: PtMm) => void;
  /** A7: draw `own` as the marks a click may choose (route through points), in every layer. */
  marksShown?: boolean;
  onDrag?: (from: PtMm, to: PtMm, radiusMm: number) => void;
  /**
   * 5a place window: `before` is what goes into the file — a solid black line, not the red review
   * dash — and the point is a blue «measured here» ring without a label.
   */
  fileInk?: boolean;
  /** The first view's width around `issue`, mm (52 when not given). */
  issueWidthMm?: number;
  /**
   * The place window's own legend names the colours (b9 B): the caption only says which sizes are
   * drawn, without a second set of colour words.
   */
  legendOutside?: boolean;
  /**
   * The simplified place window (owner OK, place-window-simple-mockup.html, 8 Dec): no view panel —
   * the wheel zooms, a drag moves, one «whole piece» link; the cut red dashed, this size's print
   * green, the other sizes grey, all at once; no caption under the picture.
   */
  simple?: boolean;
  /** Simple mode: said at the right of the «wheel zooms» line, at the foot of the picture. */
  footer?: React.ReactNode;
};

type Camera = PtMm & { width: number };
type Layer = 'source' | 'before' | 'after' | 'overlay';
type Gesture = {
  id: number;
  cx: number;
  cy: number;
  camera: Camera;
  unit: number;
  moved: boolean;
  from?: PtMm;
  path?: PtMm[];
};
const EMPTY: PtMm[] = [];
const RATIO = 2;
const RADIUS_MM = 6;
const dist = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
function fit(b: BoxMm, ratio = RATIO): Camera {
  return {
    x: (b.minX + b.maxX) / 2,
    y: (b.minY + b.maxY) / 2,
    width: Math.max(12, b.maxX - b.minX, (b.maxY - b.minY) * ratio) * 1.18,
  };
}
function nearPoint(p: PtMm, marks: PtMm[], limit: number) {
  let nearest: PtMm | undefined;
  let distance = limit;
  let ambiguous = false;
  for (const mark of marks) {
    const d = dist(p, mark);
    if (d < distance - 1e-6) {
      nearest = mark;
      distance = d;
      ambiguous = false;
    } else if (nearest && Math.abs(d - distance) <= 1e-6 && dist(mark, nearest) > 1e-6)
      ambiguous = true;
  }
  return ambiguous ? undefined : nearest;
}

const sourcePaths = new WeakMap<Float32Array[], string>();
export function sheetInk(paths: Float32Array[] | undefined) {
  if (!paths) return '';
  const cached = sourcePaths.get(paths);
  if (cached !== undefined) return cached;
  const drawing = paths
    .filter((a) => a.length >= 4)
    .map((a) => 'M' + f32Attr(a))
    .join('');
  sourcePaths.set(paths, drawing);
  return drawing;
}

export function sourceTransform(pose: PagePose) {
  // The raster starts top-left, page and sheet millimetres start bottom-left.
  const { a, b, c, d, e, f } = pose.toSheet;
  return `matrix(${a} ${-b} ${-c} ${d} ${c * pose.heightMm + e} ${-d * pose.heightMm - f})`;
}

export function OutlineCanvas(props: Props) {
  const { issue, context } = props;
  // Changing the selected issue cancels any in-flight pointer capture and resets the camera.
  const key = [issue?.x, issue?.y, context?.minX, context?.minY, context?.maxX, context?.maxY].join(
    '/',
  );
  return <Drawing key={key} {...props} />;
}

function Drawing({
  sheet,
  context,
  issue,
  issueLabel = 'Review point',
  startWithSource = false,
  referenceLabel,
  printedFragments,
  sizeLayers,
  savedPatches,
  strokeSegments,
  before = EMPTY,
  beforeClosed = true,
  after = EMPTY,
  afterClosed = false,
  own = EMPTY,
  handles = EMPTY,
  refused,
  vertex,
  pin,
  renderPage,
  onPick,
  onPickPdf,
  onDrawPoint,
  drawnPoints,
  pdfStart,
  targetPrint,
  onMiss,
  marksShown,
  onDrag,
  fileInk = false,
  issueWidthMm = 52,
  legendOutside,
  simple = false,
  footer,
}: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [pixels, setPixels] = useState(650);
  // simple mode fills the block's height: the picture's sides are the element's own
  const [tall, setTall] = useState(0);
  const ratio = simple && tall > 0 ? pixels / tall : RATIO;
  useEffect(() => {
    const node = svg.current;
    if (!node) return;
    const measure = () => {
      const width = node.getBoundingClientRect().width;
      if (width > 0) setPixels(width);
      if (simple) setTall(node.getBoundingClientRect().height);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [simple]);
  const [camera, setCamera] = useState<Camera | null>(null);
  const [layer, setLayer] = useState<Layer>(startWithSource ? 'source' : 'overlay');
  const [neighbors, setNeighbors] = useState(true);
  const [showReference, setShowReference] = useState(true);
  const fragments = useMemo(
    () =>
      printedFragments
        ?.filter((line) => line.length > 0)
        .map((line) => 'M' + ptsAttr(line) + (line.length === 1 ? 'h0' : ''))
        .join(''),
    [printedFragments],
  );
  const isolated = !!sizeLayers && layer !== 'source';
  const editingWithoutLayer = !sizeLayers && layer !== 'source' && (!!onPick || !!onDrag);
  const showOriginal = !!onPickPdf || (!isolated && !editingWithoutLayer);
  const [drag, setDrag] = useState<{ points: PtMm[]; snapped: boolean; to: PtMm } | null>(null);
  const [moving, setMoving] = useState(false);
  const bounds = useMemo(
    () => context ?? (before.length ? bboxOf(before) : after.length ? bboxOf(after) : undefined),
    [context, before, after],
  );
  const seedOnly = bounds && bounds.minX === bounds.maxX && bounds.minY === bounds.maxY;
  const seedPage = useMemo(
    () =>
      seedOnly && bounds
        ? containingPage(sheet?.sheet.poses, { x: bounds.minX, y: bounds.minY })
        : undefined,
    [seedOnly, bounds, sheet?.sheet.poses],
  );
  const whole = seedPage ? poseBox(seedPage) : bounds ?? sheet?.sheet.bbox;
  const initial = issue
    ? { ...issue, width: issueWidthMm }
    : seedOnly && bounds
      ? { x: bounds.minX, y: bounds.minY, width: seedPage?.widthMm ?? 100 }
      : whole
        ? fit(whole, ratio)
        : { x: 0, y: 0, width: 52 };
  const view = camera ?? initial;
  const height = view.width / ratio;
  const x = view.x - view.width / 2,
    y = -view.y - height / 2;
  const showBefore = layer === 'before' || layer === 'overlay';
  const showAfter = layer === 'after' || layer === 'overlay';
  const source = sheetInk(sheet?.previewPaths);
  const targetPaths = useMemo(
    () =>
      targetPrint &&
      [targetPrint.assigned, targetPrint.continuation].map((segments) =>
        segments.map((seg) => 'M' + ptsAttr(seg)).join(''),
      ),
    [targetPrint],
  );
  const savedStroke = useMemo(() => {
    if (!savedPatches?.length) return '';
    const edge = (a: PtMm, b: PtMm) => [a.x, a.y, b.x, b.y].join(',');
    const saved = new Set(savedPatches.flatMap((p) => p.slice(1).map((b, i) => edge(p[i], b))));
    return before
      .map((a, i) => {
        const b = before[(i + 1) % before.length];
        return saved.has(edge(a, b)) || saved.has(edge(b, a)) ? 'M' + ptsAttr([a, b]) : '';
      })
      .join('');
  }, [before, savedPatches]);
  const red = useMemo(() => ptsAttr(before), [before]);
  const blue = useMemo(() => ptsAttr(drag?.points ?? after), [drag?.points, after]);
  const { pose, loaded } = useOutlinePage(svg, sheet?.sheet.poses, view, renderPage);
  const sourcePage = loaded?.url ? { pose: loaded.pose, url: loaded.url } : undefined;

  type Highlight = { path: string; transform?: string; pick: PdfPick };
  const [hover, setHover] = useState<Highlight>();
  const [locked, setLocked] = useState<Highlight>();
  const bitmap = useRef<CanvasRenderingContext2D | null>(null);
  const imageNode = useRef<SVGImageElement>(null);
  const pickingPdf = !!onPickPdf;
  useEffect(() => {
    if (!pickingPdf || !loaded?.url) return;
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx?.drawImage(image, 0, 0);
      bitmap.current = ctx;
    };
    image.src = loaded.url;
    return () => {
      image.onload = null;
      bitmap.current = null;
    };
  }, [pickingPdf, loaded]);
  const highlightAt = (cx: number, cy: number, radius: number): Highlight | undefined => {
    const at = point(cx, cy);
    if (!at) return;
    const ctx = bitmap.current,
      matrix = imageNode.current?.getScreenCTM();
    if (ctx && matrix && sourcePage) {
      const { pose } = sourcePage;
      const local = new DOMPoint(cx, cy).matrixTransform(matrix.inverse());
      const sx = ctx.canvas.width / pose.widthMm,
        sy = ctx.canvas.height / pose.heightMm;
      const px = local.x * sx,
        py = local.y * sy;
      const reach = Math.min(10, Math.max(1, radius * sx)),
        half = Math.min(45, Math.max(10, Math.ceil(6 * reach)));
      const x = Math.max(0, Math.floor(px) - half),
        y = Math.max(0, Math.floor(py) - half);
      const width = Math.min(ctx.canvas.width - x, Math.floor(px) + half + 1 - x),
        height = Math.min(ctx.canvas.height - y, Math.floor(py) + half + 1 - y);
      if (width <= 0 || height <= 0) return;
      const ink = connectedInk(
        ctx.getImageData(x, y, width, height),
        Math.floor(px) - x,
        Math.floor(py) - y,
        Math.min(reach, 1),
      );
      if (!ink) return;
      const hit = new DOMPoint((x + ink.x + 0.5) / sx, (y + ink.y + 0.5) / sy).matrixTransform(
        matrix,
      );
      const snapped =
        x + ink.x === Math.floor(px) && y + ink.y === Math.floor(py) ? at : point(hit.x, hit.y);
      if (!snapped) return;
      return {
        path: ink.path,
        transform: `${sourceTransform(pose)} scale(${1 / sx} ${1 / sy}) translate(${x} ${y})`,
        pick: { at: snapped, radius, printedPage: { file: pose.file, page: pose.page } },
      };
    }
    const ink = vectorInk(sheet?.previewPaths ?? [], at, Math.min(radius, unit * 2));
    if (ink) return { path: ink.path, pick: { at: ink.at, radius } };
  };
  const point = (cx: number, cy: number) => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return;
    const q = new DOMPoint(cx, cy).matrixTransform(matrix.inverse());
    return { x: q.x, y: -q.y };
  };
  const zoom = useCallback(
    (factor: number, anchor?: PtMm) => {
      if (gesture.current) return;
      setCamera((current) => {
        const c = current ?? initial;
        const at = anchor ?? c;
        const width = Math.min(
          Math.max(100, whole ? fit(whole, ratio).width * 2 : 400, c.width),
          Math.max(1, c.width * factor),
        );
        const k = width / c.width;
        return { x: at.x + (c.x - at.x) * k, y: at.y + (c.y - at.y) * k, width };
      });
    },
    [initial.x, initial.y, initial.width, whole],
  );
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault();
      zoom(event.deltaY > 0 ? 1.2 : 1 / 1.2, point(event.clientX, event.clientY));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoom]);
  const stop = () => {
    gesture.current = null;
    setDrag(null);
    setMoving(false);
  };
  function change(cx: number, cy: number, st: Gesture) {
    const target = point(cx, cy);
    if (!target || !st.from || !st.path || st.path !== after) return;
    const snapped = nearPoint(target, own, Math.min(1.5, st.unit * 9));
    const input: ElasticGesture = { from: st.from, to: snapped ?? target, radiusMm: RADIUS_MM };
    const points = deformCornerPath(after, [input]);
    return points && { points, snapped: !!snapped, to: input.to };
  }
  const dot = (p: PtMm, r: number, color: string) => (
    <circle cx={p.x} cy={-p.y} r={r} fill={color} />
  );
  const unit = view.width / pixels;
  const BeforeStroke = beforeClosed ? 'polygon' : 'polyline';
  const AfterStroke = afterClosed ? 'polygon' : 'polyline';
  const draggable = !!onDrag && !afterClosed && showAfter && after.length >= 2;
  return (
    <div
      className={simple ? 'relative flex min-h-0 flex-1 flex-col gap-2' : 'grid gap-2'}
      data-testid='outline-canvas'
    >
      <div className={simple ? 'hidden' : 'flex flex-wrap items-center gap-1'}>
        {sizeLayers && (
          <Button
            variant={isolated ? 'main' : 'secondary'}
            size='xs'
            aria-pressed={isolated}
            onClick={() => {
              setLayer(isolated ? 'source' : 'overlay');
            }}
          >
            Isolate size {sizeLayers.target.label}
          </Button>
        )}
        {isolated && (sizeLayers.smaller || sizeLayers.larger) && (
          <Button
            size='xs'
            variant={neighbors ? 'main' : 'secondary'}
            aria-pressed={neighbors}
            onClick={() => setNeighbors(!neighbors)}
          >
            Adjacent sizes
          </Button>
        )}
        {fragments && (
          <Button
            size='xs'
            variant={layer === 'source' ? 'main' : 'secondary'}
            aria-pressed={layer === 'source'}
            onClick={() => setLayer(layer === 'source' ? 'overlay' : 'source')}
          >
            Source only
          </Button>
        )}
        {fragments && referenceLabel && (
          <Button
            size='xs'
            variant={showReference && layer !== 'source' ? 'main' : 'secondary'}
            aria-pressed={showReference && layer !== 'source'}
            onClick={() => {
              setShowReference((shown) => layer === 'source' || !shown);
              setLayer('overlay');
            }}
          >
            {referenceLabel}
          </Button>
        )}
        {!fragments &&
          !!(before.length || after.length) &&
          (['source', 'before', 'after', 'overlay'] as const)
            .filter(
              (l) =>
                l === 'source' ||
                (l === 'before' && before.length) ||
                (l === 'after' && after.length) ||
                (l === 'overlay' && before.length && after.length),
            )
            .map((l) => (
              <Button
                variant='secondary'
                size='xs'
                key={l}
                aria-pressed={
                  l === layer ||
                  (layer === 'overlay' &&
                    ((l === 'before' && !after.length) || (l === 'after' && !before.length)))
                }
                onClick={() => {
                  setLayer(l);
                }}
              >
                {
                  {
                    source: 'Source only',
                    before: 'Before',
                    after: referenceLabel ?? 'After',
                    overlay: 'Overlay',
                  }[l]
                }
              </Button>
            ))}
        <Button variant='secondary' size='xs' aria-label='Zoom in' onClick={() => zoom(1 / 1.5)}>
          +
        </Button>
        <Button variant='secondary' size='xs' aria-label='Zoom out' onClick={() => zoom(1.5)}>
          −
        </Button>
        <Button variant='secondary' size='xs' onClick={() => setCamera(null)}>
          Reset view
        </Button>
        {whole && (issue || seedPage) && (
          <Button variant='secondary' size='xs' onClick={() => setCamera(fit(whole, ratio))}>
            {seedPage ? 'Whole page' : bounds ? 'Whole piece' : 'Whole sheet'}
          </Button>
        )}
      </div>
      <svg
        ref={svg}
        role='group'
        aria-label='Outline in sheet coordinates'
        tabIndex={0}
        viewBox={`${x} ${y} ${view.width} ${height}`}
        className={`block ${simple ? 'min-h-0 flex-1' : 'aspect-[2/1] max-h-[50vh]'} w-full touch-none select-none bg-bgColor ${moving ? 'cursor-grabbing' : onPickPdf || onDrawPoint ? 'cursor-crosshair' : 'cursor-grab'}`}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            stop();
            return;
          }
          if (e.key === '+' || e.key === '=') zoom(1 / 1.5);
          else if (e.key === '-') zoom(1.5);
          else if (e.key === 'Home') setCamera(null);
          else if (e.key.startsWith('Arrow'))
            setCamera({
              ...view,
              x:
                view.x +
                (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * view.width * 0.1,
              y: view.y + (e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0) * height * 0.1,
            });
          else return;
          e.preventDefault();
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || gesture.current) return;
          const p = point(e.clientX, e.clientY),
            matrix = svg.current?.getScreenCTM();
          if (!p || !matrix) return;
          const unit = 1 / Math.hypot(matrix.a, matrix.b);
          const nearest = draggable ? closestOnPolyline(p, after, false) : undefined;
          const from = nearest && nearest.d <= 8 * unit ? nearest.q : undefined;
          gesture.current = {
            id: e.pointerId,
            cx: e.clientX,
            cy: e.clientY,
            camera: view,
            unit,
            moved: false,
            from,
            path: after,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const st = gesture.current;
          if (!st && pickingPdf) {
            setHover(highlightAt(e.clientX, e.clientY, Math.min(2, unit * 10)));
            return;
          }
          if (!st || st.id !== e.pointerId) return;
          setHover(undefined);
          const dx = e.clientX - st.cx,
            dy = e.clientY - st.cy;
          if (!st.moved && Math.hypot(dx, dy) < 3) return;
          st.moved = true;
          setMoving(true);
          if (st.from) setDrag(change(e.clientX, e.clientY, st) ?? null);
          else
            setCamera({
              ...st.camera,
              x: st.camera.x - dx * st.unit,
              y: st.camera.y + dy * st.unit,
            });
        }}
        onPointerUp={(e) => {
          const st = gesture.current;
          if (!st || st.id !== e.pointerId) return;
          if (st.moved && st.from) {
            const result = change(e.clientX, e.clientY, st);
            if (result) onDrag?.(st.from, result.to, RADIUS_MM);
          } else if (!st.moved && onDrawPoint && layer !== 'source') {
            const q = point(e.clientX, e.clientY);
            if (q) {
              const reach = Math.min(0.3, st.unit * 6);
              // Snap to the axis of a continuous printed stroke. In gaps and ambiguous
              // crossings the operator's click stays exactly where it was placed.
              const axes = strokeSegments?.flatMap(([a, b]) => {
                const near = segNearest(q, a, b);
                return near.d <= reach ? [near.q] : [];
              });
              onDrawPoint(nearPoint(q, axes?.length ? axes : own, reach) ?? q);
            }
          } else if (!st.moved && onPickPdf && layer !== 'source') {
            const hit = highlightAt(e.clientX, e.clientY, Math.min(2, st.unit * 10));
            if (hit) {
              if (!pdfStart) setLocked(hit);
              onPickPdf(hit.pick);
            } else {
              const q = point(e.clientX, e.clientY);
              if (q) onPickPdf({ at: q, radius: 0, free: true });
            }
          } else if (!st.moved && onPick && layer !== 'source') {
            const q = point(e.clientX, e.clientY);
            const mark = q && nearPoint(q, own, Math.min(2, st.unit * 10));
            if (mark) onPick(mark);
            else if (q) onMiss?.(q);
          }
          stop();
        }}
        onPointerLeave={() => setHover(undefined)}
        onPointerCancel={(e) => {
          if (gesture.current?.id === e.pointerId) stop();
        }}
        onLostPointerCapture={(e) => {
          if (gesture.current?.id === e.pointerId) stop();
        }}
        onDoubleClick={() => setCamera(null)}
      >
        {showOriginal && source && (
          <path
            d={source}
            fill='none'
            stroke={SHEET_INK.source}
            strokeWidth={Math.max(0.14, unit * 0.7)}
          />
        )}
        {showOriginal && sourcePage && (
          <image
            ref={imageNode}
            href={sourcePage.url}
            transform={sourceTransform(sourcePage.pose)}
            width={sourcePage.pose.widthMm}
            height={sourcePage.pose.heightMm}
            preserveAspectRatio='none'
          />
        )}
        {targetPaths?.map(
          (d, i) =>
            d && (
              <path
                key={i}
                data-target-print={i ? 'continuation' : 'assigned'}
                d={d}
                fill='none'
                pointerEvents='none'
                stroke={SHEET_INK.green}
                strokeOpacity={i ? 0.5 : 0.72}
                strokeWidth={7}
                vectorEffect='non-scaling-stroke'
                strokeLinecap='round'
              />
            ),
        )}
        {pickingPdf &&
          [locked?.pick === pdfStart ? locked : undefined, hover].map(
            (mark, i) =>
              mark && (
                <path
                  key={i}
                  data-pdf-stroke={i ? 'hover' : 'selected'}
                  d={mark.path}
                  transform={mark.transform}
                  pointerEvents='none'
                  fill={mark.transform ? SHEET_INK.mut : 'none'}
                  stroke={SHEET_INK.mut}
                  strokeWidth={i ? 4 : 6}
                  vectorEffect='non-scaling-stroke'
                  opacity={i ? 0.53 : 0.72}
                  strokeLinejoin='round'
                  strokeLinecap='round'
                />
              ),
          )}
        {!marksShown &&
          (editingWithoutLayer || (!isolated && !sourcePage)) &&
          own
            .filter(
              (p) =>
                Math.abs(p.x - view.x) <= view.width / 2 && Math.abs(p.y - view.y) <= height / 2,
            )
            .map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={-p.y}
                r={Math.max(0.14, unit * 1.35)}
                fill={SHEET_INK.ink}
              />
            ))}
        {isolated && (
          <g fill='none' strokeLinecap='round' pointerEvents='none'>
            {(
              [
                ['smaller', neighbors && sizeLayers.smaller, SHEET_INK.mut],
                ['larger', neighbors && sizeLayers.larger, SHEET_INK.source],
                ['target', sizeLayers.target, SHEET_INK.green],
              ] as const
            ).map(
              ([role, row, color]) =>
                row && (
                  <g key={role} data-outline-ink={role}>
                    {row.path && (
                      <path
                        d={row.path}
                        stroke={color}
                        strokeWidth={role === 'target' ? 0.34 : 0.19}
                      />
                    )}
                    {row.fills && <path d={row.fills} fill={color} />}
                  </g>
                ),
            )}
          </g>
        )}
        {showBefore && before.length >= 2 && (
          <BeforeStroke
            points={red}
            fill='none'
            stroke={fileInk && !simple ? SHEET_INK.ink : SHEET_INK.red}
            strokeWidth={fileInk && !simple ? 1.6 : 1.4}
            vectorEffect='non-scaling-stroke'
            strokeDasharray={fileInk && !simple ? undefined : '5 4'}
          />
        )}
        {showBefore && savedStroke && (
          <path
            aria-label='Saved section'
            d={savedStroke}
            fill='none'
            stroke={SHEET_INK.ink}
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
          />
        )}
        {showAfter && after.length >= 2 && (!referenceLabel || showReference) && (
          <>
            <AfterStroke
              points={blue}
              aria-label={referenceLabel}
              strokeDasharray={referenceLabel ? '6 4' : undefined}
              fill='none'
              stroke={SHEET_INK.blue}
              strokeWidth={2}
              vectorEffect='non-scaling-stroke'
            />
            {draggable &&
              [after[0], after[after.length - 1]].map((p, i) => (
                <rect
                  key={i}
                  x={p.x - 2.5 * unit}
                  y={-p.y - 2.5 * unit}
                  width={5 * unit}
                  height={5 * unit}
                  fill={SHEET_INK.blue}
                />
              ))}
          </>
        )}
        {fragments && layer !== 'source' && (
          <path
            aria-label='Size strokes on this piece'
            d={fragments}
            strokeLinecap='round'
            fill='none'
            stroke={SHEET_INK.blue}
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
          />
        )}
        {issue && fileInk && !simple && (
          <circle
            data-outline-place=''
            pointerEvents='none'
            cx={issue.x}
            cy={-issue.y}
            r={7 * unit}
            fill='none'
            stroke={SHEET_INK.blue}
            strokeWidth='2'
            vectorEffect='non-scaling-stroke'
          />
        )}
        {issue && (!fileInk || simple) && (
          <g pointerEvents='none' stroke={SHEET_INK.red} fill='none'>
            <circle
              cx={issue.x}
              cy={-issue.y}
              r={7 * unit}
              strokeWidth='1.5'
              vectorEffect='non-scaling-stroke'
            />
            {!simple && (
              <text
                x={issue.x + 9 * unit}
                y={-issue.y - 8 * unit}
                fontSize={12 * unit}
                fill={SHEET_INK.red}
                stroke='white'
                strokeWidth={3 * unit}
                paintOrder='stroke'
              >
                {issueLabel}
              </text>
            )}
          </g>
        )}
        {layer !== 'source' && pin && dot(pin, 2 * unit, SHEET_INK.blue)}
        {showAfter && vertex && (
          <rect
            x={vertex.x - 2.5 * unit}
            y={-vertex.y - 2.5 * unit}
            width={5 * unit}
            height={5 * unit}
            transform={`rotate(45 ${vertex.x} ${-vertex.y})`}
            fill={SHEET_INK.blue}
          />
        )}
        {layer !== 'source' &&
          handles.map((p, i) => (
            <text
              key={i}
              x={p.x + 4 * unit}
              y={-p.y - 3 * unit}
              fontSize={12 * unit}
              fill={SHEET_INK.blue}
              stroke='white'
              strokeWidth={3 * unit}
              paintOrder='stroke'
            >
              {i + 1}
            </text>
          ))}
        {drag && dot(drag.to, 3 * unit, SHEET_INK.blue)}
        {/* A7: the marks a route may use, over every printed layer so none hides them */}
        {marksShown &&
          own
            .filter(
              (p) =>
                Math.abs(p.x - view.x) <= view.width / 2 && Math.abs(p.y - view.y) <= height / 2,
            )
            .map((p, i) => (
              <circle
                key={`m${i}`}
                data-route-mark=''
                pointerEvents='none'
                cx={p.x}
                cy={-p.y}
                r={unit * 4}
                fill='white'
                stroke={SHEET_INK.blue}
                strokeWidth={2}
                vectorEffect='non-scaling-stroke'
              />
            ))}
        {layer !== 'source' && refused && refused.points.length > 0 && (
          <g pointerEvents='none' data-testid='preview-refused-mark'>
            {refused.kind === 'section' && refused.points.length > 1 ? (
              <polyline
                points={refused.points.map((p) => `${p.x},${-p.y}`).join(' ')}
                fill='none'
                stroke={SHEET_INK.red}
                strokeOpacity={0.45}
                strokeWidth={9}
                strokeLinecap='round'
                vectorEffect='non-scaling-stroke'
              />
            ) : (
              refused.points.map((p, i) => (
                <circle
                  key={i}
                  cx={p.x}
                  cy={-p.y}
                  r={4 * unit}
                  fill='none'
                  stroke={SHEET_INK.red}
                  strokeWidth={2}
                  vectorEffect='non-scaling-stroke'
                />
              ))
            )}
            <title>{refused.reason}</title>
          </g>
        )}
        {drawnPoints && (
          <g pointerEvents='none' data-testid='drawn-points'>
            <polyline
              points={drawnPoints.map((p) => `${p.x},${-p.y}`).join(' ')}
              fill='none'
              stroke={SHEET_INK.blue}
              strokeWidth={2}
              vectorEffect='non-scaling-stroke'
            />
            {drawnPoints.map((p, i) => (
              <g key={i}>
                <circle
                  cx={p.x}
                  cy={-p.y}
                  r={5 * unit}
                  fill={SHEET_INK.blue}
                  stroke='white'
                  strokeWidth={unit}
                />
                <text
                  x={p.x + 7 * unit}
                  y={-p.y - 6 * unit}
                  fontSize={12 * unit}
                  fill={SHEET_INK.blue}
                  stroke='white'
                  strokeWidth={3 * unit}
                  paintOrder='stroke'
                >
                  {i + 1}
                </text>
              </g>
            ))}
          </g>
        )}
      </svg>
      {refused && simple && (
        <p
          role='alert'
          className='pointer-events-none absolute start-2 top-1 max-w-[90%] bg-bgColor px-1 text-small text-error'
          data-testid='trace-refusal-reason'
        >
          {refused.reason}
        </p>
      )}
      {simple && (
        <div className='flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-labelColor'>
          <span className='flex items-center gap-1'>
            {'wheel zooms · drag moves'}
            {whole && (
              <>
                {' · '}
                <Button
                  variant='underline'
                  size='xs'
                  data-testid='place-whole-piece'
                  onClick={() => setCamera(fit(whole, ratio))}
                >
                  {seedPage ? 'whole page' : bounds ? 'whole piece' : 'whole sheet'}
                </Button>
              </>
            )}
          </span>
          {footer}
        </div>
      )}
      <p className={simple ? 'hidden' : 'text-small text-labelColor'} role='status'>
        {isolated
          ? legendOutside
            ? [
                `This size ${sizeLayers.target.label}`,
                neighbors &&
                  (sizeLayers.smaller || sizeLayers.larger) &&
                  `other sizes drawn: ${[sizeLayers.smaller?.label, sizeLayers.larger?.label].filter(Boolean).join(', ')}`,
              ]
                .filter(Boolean)
                .join(' · ')
            : [
                `Target ${sizeLayers.target.label} (green)`,
                neighbors &&
                  sizeLayers.smaller &&
                  `Smaller ${sizeLayers.smaller.label} (dark gray)`,
                neighbors && sizeLayers.larger && `Larger ${sizeLayers.larger.label} (light gray)`,
              ]
                .filter(Boolean)
                .join(' · ')
          : editingWithoutLayer && !onPickPdf
            ? 'Size marks only'
            : sourcePage
              ? `Source PDF · page ${sourcePage.pose.page + 1}`
              : loaded && pose
                ? `Source PDF unavailable · page ${pose.page + 1}${source ? ' · Sheet preview' : ''}`
                : renderPage && pose
                  ? `Loading source page ${pose.page + 1}…${source ? ' · Sheet preview' : ''}`
                  : source
                    ? `Sheet preview${pose ? ' · page ' + (pose.page + 1) : ''}`
                    : 'Source preview unavailable'}
        {fragments && layer !== 'source' && ' · Possible size strokes in this region (solid blue)'}
        {drag
          ? drag.snapped
            ? ' · Snapped to size mark'
            : ' · Free preview'
          : draggable
            ? ' · Drag the blue route between its fixed ends'
            : ''}
      </p>
    </div>
  );
}

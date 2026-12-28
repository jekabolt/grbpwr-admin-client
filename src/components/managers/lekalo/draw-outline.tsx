import { v4 as uuidv4 } from 'uuid';
import { useRef, useState, type PointerEvent } from 'react';
import { Button, Input } from 'ui';
import { signedArea } from 'lib/pattern-import/write/geom';
import type { FindDrawingSnap } from './drawing-snap';
import type { ShirtPoint } from './fixture';
import { assertPatternOutline, sampleWorkspaceCubic, type WorkspacePatternPiece } from './workspace-pieces';

type Anchor = ShirtPoint & { tangent?: ShirtPoint };

function sampledOutline(anchors: readonly Anchor[], closed: boolean) {
  const outline: ShirtPoint[] = anchors[0] ? [anchors[0]] : [];
  const curves: Array<{ start: number; end: number; startControl: ShirtPoint; endControl: ShirtPoint }> = [];
  for (let i = 0; i < anchors.length - (closed ? 0 : 1); i++) {
    const a = anchors[i]!;
    const b = anchors[(i + 1) % anchors.length]!;
    const closing = closed && i + 1 === anchors.length;
    if (a.tangent || b.tangent) {
      const startControl = { x: a.x + (a.tangent?.x ?? 0), y: a.y + (a.tangent?.y ?? 0) };
      const endControl = { x: b.x - (b.tangent?.x ?? 0), y: b.y - (b.tangent?.y ?? 0) };
      const distance = (p: ShirtPoint, q: ShirtPoint) => Math.hypot(p.x - q.x, p.y - q.y);
      const n = Math.min(32, Math.max(4,
        Math.ceil((distance(a, startControl) + distance(startControl, endControl) + distance(endControl, b)) / 6),
      ));
      const start = outline.length - 1;
      for (let j = 1; j < n; j++) outline.push(sampleWorkspaceCubic(a, startControl, endControl, b, j / n));
      curves.push({ start, end: closing ? 0 : outline.length, startControl, endControl });
    }
    if (!closing) outline.push(b);
  }
  return { outline, curves };
}

function sheetSvg(event: PointerEvent<HTMLDivElement>) {
  return event.target instanceof Element
    ? event.target.closest<SVGSVGElement>('svg[data-sheet-viewport]')
    : null;
}

function screenToOutline(point: DOMPoint) {
  return { x: Math.round(point.x * 10) / 10, y: Math.round(-point.y * 10) / 10 };
}

export function useDrawPatternOutline(onSave: (piece: WorkspacePatternPiece) => void, findSnap: FindDrawingSnap) {
  const [mode, setMode] = useState(false);
  const [points, setPoints] = useState<readonly Anchor[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [dimension, setDimension] = useState<{ left: number; top: number; angle: number; digit: string }>();
  const [snapped, setSnapped] = useState(false);
  const hover = useRef<{ left: number; top: number; point: ShirtPoint } | undefined>(undefined);
  const preview = useRef<SVGLineElement>(null);
  const closingPreview = useRef<SVGLineElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; anchor: Anchor } | undefined>(undefined);

  function begin(active = false) {
    drag.current = undefined;
    clearHover();
    setDimension(undefined);
    setMode(active);
    setPoints([]);
    setName('');
    setError('');
  }

  function add(point: ShirtPoint) {
    if (![point.x, point.y].every((value) => Number.isFinite(value) && Math.abs(value) <= 100000)) {
      setError('Pick a point on the visible canvas.');
      return false;
    }
    if (points.length >= 256) {
      setError('Finish this outline before adding more points.');
      return false;
    }
    const previous = points.at(-1);
    if (previous && Math.hypot(previous.x - point.x, previous.y - point.y) < 0.1) return false;
    setPoints([...points, point]);
    setError('');
    return true;
  }

  function clearHover() {
    hover.current = undefined;
    setSnapped(false);
    for (const segment of [preview.current, closingPreview.current]) {
      if (!segment) continue;
      segment.setAttribute('x2', segment.getAttribute('x1')!);
      segment.setAttribute('y2', segment.getAttribute('y1')!);
    }
  }

  function snapToStart(event: PointerEvent<HTMLDivElement>, matrix: DOMMatrix) {
    if (points.length < 3) return;
    const first = points[0]!;
    const start = new DOMPoint(first.x, -first.y).matrixTransform(matrix);
    if (Math.hypot(start.x - event.clientX, start.y - event.clientY) <= 12) return first;
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey)
      return false;
    const svg = sheetSvg(event);
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return false;
    event.preventDefault();
    event.stopPropagation();
    setDimension(undefined);
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (snapToStart(event, matrix)) {
      complete();
    } else {
      const anchor = findSnap(event)?.world ?? screenToOutline(point);
      if (add(anchor)) {
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, anchor };
        svg.setPointerCapture(event.pointerId);
      }
    }
    return true;
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const line = preview.current;
    const matrix = line && sheetSvg(event)?.getScreenCTM();
    if (!line || !matrix || drag.current) return;
    const start = snapToStart(event, matrix);
    setSnapped(Boolean(start));
    const snap = start ?? findSnap(event)?.world;
    const point = snap
      ? new DOMPoint(snap.x, -snap.y)
      : new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const area = event.currentTarget.getBoundingClientRect();
    hover.current = { left: event.clientX - area.left, top: event.clientY - area.top, point: screenToOutline(point) };
    for (const segment of [line, closingPreview.current]) {
      segment?.setAttribute('x2', String(point.x));
      segment?.setAttribute('y2', String(point.y));
    }
  }

  function exactSegment() {
    if (!points.length) return;
    clearHover();
    setDimension({ left: 0, top: 0, digit: '', angle: 0 });
  }

  function beginDimension(digit: string) {
    const last = points.at(-1);
    const target = hover.current;
    if (!last || !target) return false;
    const angle = Math.atan2(target.point.y - last.y, target.point.x - last.x) * 180 / Math.PI;
    setDimension({ left: target.left, top: target.top, angle: Math.round(angle * 10) / 10, digit });
    return true;
  }

  function finishTangent(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    drag.current = undefined;
    if (cancelled) {
      setPoints((current) => current.at(-1) === start.anchor ? current.slice(0, -1) : current);
      return;
    }
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5) return;
    const matrix = sheetSvg(event)?.getScreenCTM();
    if (!matrix) return;
    const end = screenToOutline(
      new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()),
    );
    const tangent = { x: end.x - start.anchor.x, y: end.y - start.anchor.y };
    setPoints((current) =>
      current.at(-1) === start.anchor
        ? [...current.slice(0, -1), { ...start.anchor, tangent }]
        : current,
    );
  }

  function removeLast() {
    clearHover();
    setPoints(points.slice(0, -1));
    setError('');
  }

  function complete() {
    try {
      if (points.length < 3) throw new Error('Pick at least three points.');
      const { outline, curves } = sampledOutline(points, true);
      assertPatternOutline(outline);
      const id = 'piece-' + uuidv4();
      const reverse = signedArea(outline) < 0;
      const ids = outline.map((_, i) => `${id}:cut:${i}`);
      onSave({
        id,
        name: name.trim() || 'Pattern piece',
        outline: reverse ? [...outline].reverse() : outline,
        outlineVertexIds: curves.length ? (reverse ? [...ids].reverse() : ids) : undefined,
        outlineCurves: curves.length ? curves.map(({ start, end, startControl, endControl }) => ({
          startId: ids[reverse ? end : start]!, endId: ids[reverse ? start : end]!,
          startControl: reverse ? endControl : startControl,
          endControl: reverse ? startControl : endControl,
        })) : undefined,
      });
      setDimension(undefined);
      clearHover();
      setPoints([]);
      setName('');
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return {
    mode,
    points,
    previewPoints: sampledOutline(points, false).outline,
    name,
    setName,
    error,
    preview,
    closingPreview,
    snapped,
    clearHover,
    closingSegment: snapped ? sampledOutline([points.at(-1)!, points[0]!], false).outline : undefined,
    beginDimension,
    exactSegment,
    dimensionPanel: dimension && (
      <form aria-label='Pen segment dimensions' data-shirt-inline-edit=''
        className='absolute z-30 grid w-64 max-w-[calc(100%-1rem)] grid-cols-2 items-end gap-1 border border-borderColor bg-bgColor p-2 text-micro'
        style={{ left: `clamp(8px, ${dimension.left + 12}px, max(8px, calc(100% - 280px)))`,
          top: dimension.digit ? `clamp(8px, ${dimension.top + 16}px, max(8px, calc(100% - 112px)))` : '4rem' }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          setDimension(undefined);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const length = Number(fields.get('length')) * 10;
          const angle = Number(fields.get('angle')) * Math.PI / 180;
          const last = points.at(-1);
          if (last && add({ x: last.x + length * Math.cos(angle), y: last.y + length * Math.sin(angle) }))
            setDimension(undefined);
        }}>
        <label>Length (cm)
          <Input name='length' autoFocus defaultValue={dimension.digit} type='number' inputMode='decimal' required step='any' min={0.01} className='w-full min-w-0' />
        </label>
        <label>Angle (°)
          <Input name='angle' defaultValue={dimension.angle} type='number' required step='any' className='w-full min-w-0' />
        </label>
        <Button type='button' size='xs' variant='secondary' onClick={() => setDimension(undefined)}>Cancel</Button>
        <Button type='submit' size='xs' variant='main'>Add point</Button>
      </form>
    ),
    begin,
    pick,
    move,
    finishTangent,
    removeLast,
    complete,
  };
}

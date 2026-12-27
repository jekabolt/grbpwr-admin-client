import { useRef, useState, type PointerEvent } from 'react';
import { Button, Text } from 'ui';
import { hitTestAddPoint, localAddPoint, pointOnAddPointSpan, type AddedPointHit, type CanvasBoundary } from './add-point-tool';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { PatternMark } from './pattern-marks';
import { sampleWorkspaceCubic } from './workspace-pieces';

export type CurveMode = 'curve' | 'french';
export type CurveEnd = 'smooth' | 'square' | 'free';
export type DraftCubic = { a: ShirtPoint; b: ShirtPoint; c: ShirtPoint; d: ShirtPoint };
export type CurveReplacement = {
  start: AddedPointHit;
  end: AddedPointHit;
  curves: readonly DraftCubic[];
  bend?: { ratio: number; to?: ShirtPoint };
};

const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function normalized(x: number, y: number) {
  const size = Math.hypot(x, y) || 1;
  return { x: x / size, y: y / size };
}
function cubicPath(curves: readonly DraftCubic[]) {
  if (!curves.length) return '';
  const first = curves[0]!.a;
  return `M${first.x},${-first.y}` + curves.map(({ b, c, d }) => ` C${b.x},${-b.y} ${c.x},${-c.y} ${d.x},${-d.y}`).join('');
}
function cubicSamples(curves: readonly DraftCubic[], n = 20) {
  return curves.flatMap(({ a, b, c, d }, index) => Array.from(
    { length: index === 0 ? n + 1 : n },
    (_, i) => sampleWorkspaceCubic(a, b, c, d, (i + (index ? 1 : 0)) / n),
  ));
}
function length(points: readonly ShirtPoint[]) {
  return points.reduce((sum, point, index) => index ? sum + distance(point, points[index - 1]!) : sum, 0);
}
function defaultBow(hit: AddedPointHit) {
  const center = pointOnAddPointSpan(hit, 0.5);
  const x = hit.b.x - hit.a.x;
  const y = hit.b.y - hit.a.y;
  if (!hit.mark) return { x: center.x + y * 0.1, y: center.y - x * 0.1 };
  const side = hit.side || 1;
  return { x: center.x - y * side * 0.1, y: center.y + x * side * 0.1 };
}
function bow(hit: AddedPointHit, point: ShirtPoint, dragged: boolean): DraftCubic {
  const { a, b: d } = hit;
  const t = dragged ? Math.max(0.08, Math.min(0.92, hit.ratio)) : 0.5;
  const mid = pointOnAddPointSpan(hit, t);
  const weight = 3 * t * (1 - t);
  const dx = (point.x - mid.x) / weight;
  const dy = (point.y - mid.y) / weight;
  return {
    a,
    b: { x: a.x + (d.x - a.x) / 3 + dx, y: a.y + (d.y - a.y) / 3 + dy },
    c: { x: d.x - (d.x - a.x) / 3 + dx, y: d.y - (d.y - a.y) / 3 + dy },
    d,
  };
}
function boundaryPoints(hit: AddedPointHit) {
  return hit.boundary?.points ?? hit.piece.contours[0].vertices.map(({ pointMm }) => pointMm);
}

function span(a: AddedPointHit, b: AddedPointHit) {
  const ring = boundaryPoints(a);
  const from = a.index + a.ratio;
  const to = b.index + b.ratio;
  const stop = to > from ? to : to + ring.length;
  return [pointOnAddPointSpan(a),
    ...Array.from({ length: Math.max(0, Math.ceil(stop) - Math.floor(from) - 1) },
      (_, i) => ring[(Math.floor(from) + 1 + i) % ring.length]!),
    pointOnAddPointSpan(b)];
}
function endDirection(hit: AddedPointHit, toward: ShirtPoint, mode: CurveEnd) {
  const start = pointOnAddPointSpan(hit);
  if (mode === 'free') return normalized(toward.x - start.x, toward.y - start.y);
  const x = hit.b.x - hit.a.x;
  const y = hit.b.y - hit.a.y;
  const axis = mode === 'square' ? normalized(-y, x) : normalized(x, y);
  const sign = axis.x * (toward.x - start.x) + axis.y * (toward.y - start.y) >= 0 ? 1 : -1;
  return { x: sign * axis.x, y: sign * axis.y };
}
type FrenchGuide = { point: ShirtPoint; direction: ShirtPoint };

function french(
  start: AddedPointHit, end: AddedPointHit, marks: readonly ShirtPoint[], guides: readonly FrenchGuide[],
  startMode: CurveEnd, endMode: CurveEnd,
): DraftCubic[] {
  const points = [pointOnAddPointSpan(start), ...marks, pointOnAddPointSpan(end)];
  const directions = points.map((point, index) => {
    const prev = points[index - 1];
    const next = points[index + 1];
    if (!prev) return endDirection(start, next!, startMode);
    if (!next) {
      const dir = endDirection(end, prev, endMode);
      return { x: -dir.x, y: -dir.y };
    }
    const guide = guides.find(({ point: at }) => at === point);
    if (!guide) return normalized(next.x - prev.x, next.y - prev.y);
    const { x, y } = guide.direction;
    const sign = x * (next.x - prev.x) + y * (next.y - prev.y) >= 0 ? 1 : -1;
    return { x: x * sign, y: y * sign };
  });
  return points.slice(0, -1).map((a, index) => {
    const d = points[index + 1]!;
    const size = distance(a, d) / 3;
    const u = directions[index]!;
    const v = directions[index + 1]!;
    return { a, b: { x: a.x + size * u.x, y: a.y + size * u.y }, c: { x: d.x - size * v.x, y: d.y - size * v.y }, d };
  });
}
function comb(points: readonly ShirtPoint[]) {
  return points.slice(1, -1).filter((_, i) => i % 2 === 0).map((point, index) => {
    const prev = points[index * 2]!;
    const next = points[index * 2 + 2]!;
    const u = normalized(point.x - prev.x, point.y - prev.y);
    const v = normalized(next.x - point.x, next.y - point.y);
    const middle = normalized(next.x - prev.x, next.y - prev.y);
    const degree = Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y);
    const size = Math.min(40, Math.max(-40, 1000 * degree / Math.max(distance(prev, next), 1)));
    return `M${point.x},${-point.y} l${-middle.y * size},${-middle.x * size}`;
  }).join(' ');
}

export function useCanvasCurves(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  onReplace: (replacement: CurveReplacement) => void,
  contours: (target: SVGGElement) => readonly CanvasBoundary[],
) {
  const [mode, setMode] = useState<CurveMode>();
  const [start, setStart] = useState<AddedPointHit>();
  const [end, setEnd] = useState<AddedPointHit>();
  const [waypoints, setWaypoints] = useState<readonly ShirtPoint[]>([]);
  const [guides, setGuides] = useState<readonly FrenchGuide[]>([]);
  const [pointer, setPointer] = useState<ShirtPoint>();
  const [hover, setHover] = useState<AddedPointHit>();
  const [dragPoint, setDragPoint] = useState<ShirtPoint>();
  const [startMode, setStartMode] = useState<CurveEnd>('smooth');
  const [endMode, setEndMode] = useState<CurveEnd>('smooth');
  const [guideNext, setGuideNext] = useState(false);
  const [reverse, setReverse] = useState(false);
  const [showComb, setShowComb] = useState(false);
  const [error, setError] = useState('');
  const drag = useRef<{ id: number; hit: AddedPointHit; group: SVGGElement; x: number; y: number } | undefined>(undefined);

  function cancelDrag() {
    const prior = drag.current;
    drag.current = undefined;
    if (prior?.group.hasPointerCapture(prior.id)) prior.group.releasePointerCapture(prior.id);
    setDragPoint(undefined);
  }
  function begin(next?: CurveMode) {
    cancelDrag();
    setMode(next);
    setStart(undefined);
    setEnd(undefined);
    setWaypoints([]);
    setGuides([]);
    setHover(undefined);
    setPointer(undefined);
    setReverse(false);
    setGuideNext(false);
    setError('');
  }
  function frenchPoint(event: PointerEvent<HTMLDivElement>, edge: AddedPointHit) {
    const group = Array.from(event.currentTarget.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]'))
      .find((element) => element.dataset.cadZeroConnectPiece === edge.piece.pieceId);
    return group && localAddPoint(group, event.clientX, event.clientY);
  }

  function editableContours(target: SVGGElement) {
    return contours(target).filter(({ id, readOnly }) => !readOnly && (!start?.boundary || start.boundary.id === id));
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!mode) return false;
    const active = drag.current;
    if (active) {
      if (Math.hypot(event.clientX - active.x, event.clientY - active.y) > 4)
        setDragPoint(localAddPoint(active.group, event.clientX, event.clientY));
      return true;
    }
    if (mode === 'french' && start && end) {
      if (!(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]')) return false;
      setPointer(frenchPoint(event, start));
    } else {
      const candidate = hitTestAddPoint(event, fixture, mode === 'curve' ? marks : [], { contours: editableContours, pieceId: start?.piece.pieceId });
      setHover(candidate?.hit);
    }
    return false;
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey ||
        !(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]') ||
        event.target.closest('[data-draft-curve-handle]')) return false;
    if (mode === 'french' && start && end) {
      const target = hitTestAddPoint(event, fixture, marks.filter((mark) => mark.guideline));
      const guide = target?.hit.mark?.guideline ? target.hit : undefined;
      const point = guide ? pointOnAddPointSpan(guide) : frenchPoint(event, start);
      if (point && ![pointOnAddPointSpan(start), ...waypoints, pointOnAddPointSpan(end)].some((p) => distance(p, point) < 1)) {
        setWaypoints([...waypoints, point]);
        if (guide || event.shiftKey || guideNext) {
          setGuideNext(false);
          const a = guide?.a ?? pointOnAddPointSpan(start);
          const b = guide?.b ?? pointOnAddPointSpan(end);
          setGuides([...guides, { point, direction: normalized(b.x - a.x, b.y - a.y) }]);
        }
      }
    } else {
      const candidate = hitTestAddPoint(event, fixture, mode === 'curve' ? marks : [], { contours: editableContours, pieceId: start?.piece.pieceId });
      if (!candidate) return false;
      if (mode === 'curve') {
        drag.current = { id: event.pointerId, hit: candidate.hit, group: candidate.target, x: event.clientX, y: event.clientY };
        candidate.target.setPointerCapture(event.pointerId);
        setHover(candidate.hit);
      } else {
        const { hit } = candidate;
        if (!start) setStart(hit);
        else if (start.piece.pieceId === hit.piece.pieceId &&
          distance(pointOnAddPointSpan(start), pointOnAddPointSpan(hit)) > 1) setEnd(hit);
        else {
          setError('Pick a different end on the same pattern piece.');
          event.preventDefault();
          event.stopPropagation();
          return true;
        }
      }
    }
    event.preventDefault();
    event.stopPropagation();
    setError('');
    return true;
  }
  function apply(replacement: CurveReplacement) {
    try {
      onReplace(replacement);
      begin(mode);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return false;
    const dragged = Math.hypot(event.clientX - active.x, event.clientY - active.y) > 4;
    const point = dragged ? localAddPoint(active.group, event.clientX, event.clientY) : defaultBow(active.hit);
    cancelDrag();
    if (!cancelled && point) apply({
      start: { ...active.hit, ratio: 0 }, end: { ...active.hit, ratio: 1 }, curves: [bow(active.hit, point, dragged)],
      bend: { ratio: active.hit.ratio, to: dragged ? point : undefined },
    });
    return true;
  }
  const spanMm = start && end ? length(span(start, end)) : 0;
  const total = start ? length([...boundaryPoints(start), boundaryPoints(start)[0]!]) : 0;
  const swap = !!start && (spanMm > total / 2) !== reverse;
  const normal = start && end ? (swap ? { a: end, d: start } : { a: start, d: end }) : undefined;
  const previewMarks = pointer && (!waypoints.length || distance(pointer, waypoints.at(-1)!) > 0.5) &&
    normal && distance(pointer, pointOnAddPointSpan(normal.a)) > 1 && distance(pointer, pointOnAddPointSpan(normal.d)) > 1
    ? [...waypoints, pointer] : waypoints;
  const frenchCurves = (points: readonly ShirtPoint[]) => normal ? french(
    normal.a, normal.d, swap ? [...points].reverse() : points, guides, swap ? endMode : startMode, swap ? startMode : endMode,
  ) : [];
  function complete() {
    if (normal) apply({ start: normal.a, end: normal.d, curves: frenchCurves(waypoints) });
  }
  function back() {
    setGuideNext(false);
    if (waypoints.length) {
      setGuides(guides.filter(({ point }) => point !== waypoints.at(-1)));
      setWaypoints(waypoints.slice(0, -1));
    } else if (end) setEnd(undefined);
    else setStart(undefined);
    setError('');
  }
  function overlay(pieceId: string, unit: number) {
    if (!mode || (start ?? hover)?.piece.pieceId !== pieceId) return null;
    const curves = mode === 'french' ? frenchCurves(previewMarks)
      : hover ? [bow(hover, dragPoint ?? defaultBow(hover), !!dragPoint)] : [];
    const originalSpan = normal ? span(normal.a, normal.d) : [];
    const pointerOnEdge = hover && hover !== start && !end ? [pointOnAddPointSpan(hover)] : [];
    return (
      <g data-canvas-curve-preview={mode} pointerEvents='none' fill='none' stroke='var(--color-highlightColor)'>
        {originalSpan.length > 1 && <polyline points={originalSpan.map(({ x, y }) => `${x},${-y}`).join(' ')}
          strokeWidth={2} strokeOpacity={0.45} vectorEffect='non-scaling-stroke' />}
        {guides.map(({ point, direction }, i) => <line key={i}
          x1={point.x - 20 * direction.x} y1={-point.y + 20 * direction.y}
          x2={point.x + 20 * direction.x} y2={-point.y - 20 * direction.y}
          strokeDasharray='2 3' vectorEffect='non-scaling-stroke'/>)}
        <path d={cubicPath(curves)} strokeDasharray='5 3' strokeWidth={2} vectorEffect='non-scaling-stroke'/>
        {showComb && mode === 'french' && <path d={comb(cubicSamples(curves))} strokeWidth={1} vectorEffect='non-scaling-stroke'/>}
        {[...(start ? [pointOnAddPointSpan(start)] : []), ...(end ? [pointOnAddPointSpan(end)] : []), ...waypoints, ...pointerOnEdge].map((p, index) => (
          <circle key={index} cx={p.x} cy={-p.y} r={3.5 * unit} fill='var(--color-bgColor)' vectorEffect='non-scaling-stroke'/>
        ))}
      </g>
    );
  }
  const controls = mode && <div className='pointer-events-auto flex max-w-full flex-wrap items-center gap-2 border border-borderColor bg-bgColor px-2 py-1 text-micro'>
    <Text component='span' size='micro' role={error ? 'alert' : 'status'}>{error ||
      (mode === 'curve' ? 'Click an edge to bow it, or drag to bend it.'
        : !start ? 'Pick the start of the curve on an edge.'
          : !end ? 'Pick the end on the same piece.'
            : `Curve ${(length(cubicSamples(frenchCurves(previewMarks))) / 10).toFixed(1)} cm · Replaces ${((swap ? total - spanMm : spanMm) / 10).toFixed(1)} cm`)}</Text>
    {normal && <>
      <Button size='sm' variant={guideNext ? 'main' : 'secondary'} aria-pressed={guideNext}
        onClick={() => setGuideNext((value) => !value)}>Tangent guide</Button>
      <Button size='sm' variant={reverse ? 'main' : 'secondary'} aria-pressed={reverse}
        onClick={() => setReverse((value) => !value)}>Reverse span</Button>
      <Button size='sm' variant='main' onClick={complete}>Apply curve</Button>
    </>}
    {mode === 'french' && start && <Button size='sm' variant='underline' onClick={back}>Undo point</Button>}
    {guideNext && <Text component='span' size='micro'>Pick the next point for the tangent guide.</Text>}
  </div>;
  return { mode, begin, move, pick, finish, complete, back, overlay, controls,
    hasEnds: !!normal, startMode, setStartMode, endMode, setEndMode, showComb, setShowComb, setReverse };
}

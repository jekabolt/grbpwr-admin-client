import { ToolHelp } from './finish-tool-picker';
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { Button, Text } from 'ui';
import { splitDraftCutPathV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/draft-cad-cut-geometry-executor-v1';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { localAddPoint, pointOnAddPointSpan, type AddedPointHit } from './add-point-tool';
import { useCanvasAnchor } from './drawing-actions';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { cutPathForGuide, sameCutPoint, type CutGuide } from './cut-seams';
import { hitTestNotchOutline, type NotchDisplayOutline } from './notch-sections';

export type CutMode = 'cut' | 'cut-only' | 'shoulder' | 'armhole';
type CutPoint = { at: ShirtPoint; tangent?: ShirtPoint };
type Target = { pieceId: string; point: CutPoint; edge?: AddedPointHit };
type CutError = { text: string; at: ShirtPoint; path?: readonly ShirtPoint[] };
type Drag = { id: number; group: SVGGElement; target: Target };
const modes = {
  cut: 'Cut & sew',
  'cut-only': 'Cut only',
  shoulder: 'Princess from shoulder',
  armhole: 'Princess from armhole',
} as const;

const scissors = '<circle cx="6" cy="5.5" r="3"/><circle cx="6" cy="16.5" r="3"/><path d="M8.2 7.6 19 18.5M8.2 14.4 19 3.5"/>';
const cursorSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g transform="translate(9 9)" fill="none" stroke="white" stroke-width="4" stroke-linecap="round">' + scissors + '</g><g transform="translate(9 9)" fill="none" stroke="#181818" stroke-width="1.8" stroke-linecap="round">' + scissors + '</g><path d="M8 3v10M3 8h10" stroke="white" stroke-width="3"/><path d="M8 3v10M3 8h10" stroke="#181818" stroke-width="1.35"/></svg>';
export const cutCursor = 'url("data:image/svg+xml,' + encodeURIComponent(cursorSvg) + '") 8 8, crosshair';

export function CutIcon({ mode = 'cut' }: { mode?: CutMode }) {
  return <svg viewBox='0 0 22 22' width={18} height={18} stroke='currentColor' strokeWidth='1.7' fill='none' strokeLinecap='round' strokeLinejoin='round' aria-hidden>
    {mode === 'cut' || mode === 'cut-only' ? <><circle cx={6} cy={5.5} r={3} /><circle cx={6} cy={16.5} r={3} /><path d='M8.2 7.6 19 18.5M8.2 14.4 19 3.5' /></> :
      mode === 'shoulder' ? <path d='M11 3v11m-4-4 4 4 4-4M3 19h16' /> :
        <path d='M15 20v-3c0-6-6-5-6-10V3M5 7l4-4 4 4' />}
  </svg>;
}

export function CutMenu({ active, onMode }: { active?: CutMode; onMode: (mode: CutMode) => void }) {
  const [help, setHelp] = useState(false);
  return <div role='group' aria-label='Cut options' className='space-y-1'>
    {(['cut', 'cut-only', 'shoulder', 'armhole'] as const).map((mode) => (
      <div key={mode} className='flex items-center gap-1'>
        <Button type='button' size='xs' variant={active === mode ? 'main' : 'secondary'} className='min-h-8 flex-1 text-left!'
          aria-pressed={active === mode} onClick={() => onMode(mode)}>
          <span className='flex items-center gap-2 whitespace-nowrap'><CutIcon mode={mode} />{modes[mode]}</span>
        </Button>
        {mode === 'cut' && <ToolHelp label='Cut' expanded={help} onToggle={() => setHelp((open) => !open)} />}
      </div>
    ))}
    {help && <Text component='p' size='micro' className='px-1 pt-1'>Pick an internal line or start at an edge. Tap to bend, drag to curve. End on an edge.</Text>}
  </div>;
}

const length = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const coordinates = (points: readonly ShirtPoint[]) => points.map(({ x, y }) => `${x},${-y}`).join(' ');

function cutPath(points: readonly CutPoint[]) {
  return points.flatMap(({ at: a, tangent: from }, i) => {
    const next = points[i + 1];
    if (!next || (!from && !next.tangent)) return [a];
    const { at: b, tangent: to } = next;
    const steps = Math.min(28, Math.max(6, Math.ceil(length(a, b) / 8)));
    const sample = (p: number, q: number, controlA: number, controlB: number, t: number) => {
      const u = 1 - t;
      return u ** 3 * p + 3 * u ** 2 * t * (p + controlA) + 3 * u * t ** 2 * (q - controlB) + t ** 3 * q;
    };
    return Array.from({ length: steps }, (_, j) => {
      const t = j / steps;
      return { x: sample(a.x, b.x, from?.x ?? 0, to?.x ?? 0, t), y: sample(a.y, b.y, from?.y ?? 0, to?.y ?? 0, t) };
    });
  });
}

export function EdgeAlignment({ hit, showPoint = true }: { hit: AddedPointHit; showPoint?: boolean }) {
  if (hit.length < 0.1) return null;
  const { x, y } = pointOnAddPointSpan(hit);
  const xUnit = (hit.b.x - hit.a.x) / hit.length;
  const yUnit = (hit.b.y - hit.a.y) / hit.length;
  return <g pointerEvents='none' stroke='var(--color-highlightColor)' data-edge-alignment='true'>
    <line x1={x - xUnit * 10000} y1={-y + yUnit * 10000} x2={x + xUnit * 10000} y2={-y - yUnit * 10000}
      strokeDasharray='5 4' strokeWidth={1} strokeOpacity={0.75} vectorEffect='non-scaling-stroke' />
    {showPoint && <circle cx={x} cy={-y} r={4} fill='var(--color-bgColor)' strokeWidth={1.5} vectorEffect='non-scaling-stroke' />}
  </g>;
}

export function CutErrorNotice({ surfaceRef, text }: { surfaceRef: RefObject<HTMLDivElement | null>; text: string }) {
  const box = useCanvasAnchor(surfaceRef, '[data-cut-error-anchor]');
  return <div ref={box} role='alert' data-cut-error='' style={{ visibility: 'hidden' }}
    className='pointer-events-none absolute top-0 left-0 z-30 w-max max-w-[min(16rem,calc(100%-1rem))] border border-error bg-bgColor px-2 py-1.5 text-micro text-textColor'>
    <div className='mb-0.5 font-semibold'>Cut blocked</div>
    {text}
  </div>;
}

export function useCutTool(
  fixture: ShirtFixture,
  onCut: (pieceId: string, path: readonly ShirtPoint[], mode: CutMode, guide?: CutGuide) =>
    { name: string; transferred: number; manualPlacement: boolean },
  blocked: (pieceId: string, guide?: CutGuide) => string | undefined,
  guidesFor: (pieceId: string) => readonly CutGuide[],
  visibleOutline: NotchDisplayOutline,
) {
  const [mode, setMode] = useState<CutMode>();
  const [last, setLast] = useState<CutMode>('cut');
  const [pieceId, setPieceId] = useState<string>();
  const [anchors, setAnchors] = useState<CutPoint[]>([]);
  const [hover, setHover] = useState<Target>();
  const [error, setError] = useState<CutError>();
  const [pickedGuide, setPickedGuide] = useState<{ guide: CutGuide; path: readonly ShirtPoint[] }>();
  const [guideError, setGuideError] = useState('');
  const [notice, setNotice] = useState<{ sourceId: string; message: string }>();
  const dragging = useRef<Drag | undefined>(undefined);
  const savedGuide = pickedGuide?.guide;
  const activeGuide = savedGuide && guidesFor(savedGuide.pieceId).some((candidate) =>
    candidate.markId === savedGuide.markId && candidate.internalIndex === savedGuide.internalIndex &&
    candidate.points.length === savedGuide.points.length &&
    candidate.points.every((point, index) => sameCutPoint(point, savedGuide.points[index]!)))
    ? pickedGuide : undefined;
  useEffect(() => {
    if (pickedGuide && !activeGuide) {
      setPickedGuide(undefined);
      setPieceId(undefined);
      setGuideError('');
    }
  }, [activeGuide, pickedGuide]);

  function release() {
    const gesture = dragging.current;
    dragging.current = undefined;
    if (gesture?.group.hasPointerCapture(gesture.id)) gesture.group.releasePointerCapture(gesture.id);
  }
  function reset() {
    release();
    setPieceId(undefined); setAnchors([]); setHover(undefined); setError(undefined);
    setPickedGuide(undefined); setGuideError(''); setNotice(undefined);
  }
  function useGuide(guide: CutGuide, fail: (text: string) => void = setGuideError) {
        try {
          const reason = blocked(guide.pieceId, guide);
          if (reason) throw new Error(reason);
          const ring = fixture.pieces.find(({ pieceId }) => pieceId === guide.pieceId)!.contours[0].vertices.map(({ pointMm }) => pointMm);
          const path = cutPathForGuide(guide.points, ring);
          const result = splitDraftCutPathV1(ring, path);
          if (!result.ok) throw new Error(result.detail);
          reset();
          setPieceId(guide.pieceId);
          setPickedGuide({ guide, path });
        } catch (reason) { fail(reason instanceof Error ? reason.message : String(reason)); }
  }
  function begin(next?: CutMode) {
    reset();
    setMode(next);
    if (next) setLast(next);
  }
  function back() {
    if (anchors.length <= 1) reset();
    else { setAnchors(anchors.slice(0, -1)); setError(undefined); }
  }
  function escape() {
    if (!anchors.length && !error && !pickedGuide) return false;
    reset(); return true;
  }
  function locate(event: PointerEvent<HTMLDivElement>): Target | undefined {
    const edge = hitTestNotchOutline(event, fixture, visibleOutline, true);
    if (edge && (!pieceId || edge.hit.piece.pieceId === pieceId)) {
      const { hit } = edge;
      return { pieceId: hit.piece.pieceId, point: { at: pointOnAddPointSpan(hit) }, edge: hit };
    }
    const group = event.target instanceof Element
      ? event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]') : null;
    const found = group?.dataset.cadZeroConnectPiece;
    if (!found || !group || found !== pieceId) return;
    const at = localAddPoint(group, event.clientX, event.clientY);
    const ring = fixture.pieces.find((piece) => piece.pieceId === found)?.contours[0].vertices;
    if (at && ring && inside(at, ring.map((vertex) => vertex.pointMm))) return { pieceId: found, point: { at } };
  }
  function moved(event: PointerEvent<HTMLDivElement>, drag: Drag) {
    const p = localAddPoint(drag.group, event.clientX, event.clientY);
    if (!p) return drag.target;
    const { at } = drag.target.point;
    const dx = p.x - at.x;
    const dy = p.y - at.y;
    return { ...drag.target, point: { at, tangent: Math.hypot(dx, dy) >= 3 ? { x: dx, y: dy } : undefined } };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!mode) return false;
    if (activeGuide) return true;
    setHover(dragging.current ? moved(event, dragging.current) : locate(event));
    return true;
  }
  function pathTo(target: Target) {
    let waypoints = anchors;
    if ((mode === 'shoulder' || mode === 'armhole') && anchors.length === 1 && target.edge) {
      const a = anchors[0]!.at;
      const b = target.point.at;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const factor = mode === 'armhole' ? 0.26 : 0.15;
      const curvePoint = { x: a.x + dx * 0.46 - dy * factor, y: a.y + dy * 0.46 + dx * factor };
      waypoints = [...anchors, { at: curvePoint, tangent: { x: dx * 0.15, y: dy * 0.15 } }];
    }
    return cutPath([...waypoints, target.point]);
  }
  function apply(id: string, path: readonly ShirtPoint[], guide?: CutGuide) {
    if (!mode) return;
    const { name, transferred, manualPlacement } = onCut(id, path, mode, guide);
    reset();
    setNotice({ sourceId: id,
      message: `${name} split into two panels${mode === 'cut-only' ? '.' : ' and sewn along the cut.'}${transferred
        ? ` ${transferred} existing ${transferred === 1 ? 'seam kept' : 'seams kept'}.` : ''}${manualPlacement
        ? ' The panels kept their 3D positions in manual placement.' : ''}` });
  }
  function enter() {
    if (!activeGuide || error) return false;
    try { apply(activeGuide.guide.pieceId, activeGuide.path, activeGuide.guide); }
    catch (reason) { setGuideError(reason instanceof Error ? reason.message : String(reason)); }
    return true;
  }
  function hitGuide(event: PointerEvent<HTMLDivElement>, compareEdge: boolean) {
    const group = event.target instanceof Element ? event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]') : null;
    const id = group?.dataset.cadZeroConnectPiece;
    const transform = group?.getScreenCTM();
    const at = group && localAddPoint(group, event.clientX, event.clientY);
    if (!id || !at || !transform) return;
    const tolerance = 8 / Math.hypot(transform.a, transform.b);
    const outline = compareEdge ? visibleOutline(id) ?? fixture.pieces.find(({ pieceId }) => pieceId === id)
      ?.contours[0].vertices.map(({ pointMm }) => pointMm) : undefined;
    const edgeGap = outline ? closestOnPolyline(at, outline, true).d : Infinity;
    return guidesFor(id).map((guide) => ({ guide, gap: closestOnPolyline(at, guide.points, false).d }))
      .filter(({ gap }) => gap <= tolerance && gap < edgeGap - 1e-5).sort((a, b) => a.gap - b.gap)[0]?.guide;
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || event.ctrlKey || event.metaKey || !(event.target instanceof Element)) return false;
    const svg = event.target.closest<SVGSVGElement>('svg[data-sheet-viewport]');
    if (!svg) return false;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    const fail = (text: string, path?: readonly ShirtPoint[]) => {
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const pixel = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      event.currentTarget.focus({ preventScroll: true });
      setError({ text, at: { x: pixel.x, y: -pixel.y }, path });
      setHover(undefined);
      if (pickedGuide) {
        setPickedGuide(undefined);
        setPieceId(undefined);
        setGuideError('');
      }
    };
    const target = locate(event);
    if (!anchors.length && (mode === 'cut' || mode === 'cut-only')) {
      const guide = hitGuide(event, Boolean(target?.edge));
      if (guide) {
        useGuide(guide, fail);
        return true;
      }
    }
    if (!target || (!anchors.length && !target.edge)) {
      if (activeGuide) {
        reset();
        return true;
      }
      fail(anchors.length ? 'Keep the cut on the same piece.' : 'Pick the starting edge.');
      return true;
    }
    const reason = blocked(target.pieceId);
    if (reason) { fail(reason); return true; }
    setError(undefined);
    if (!anchors.length) {
      setPickedGuide(undefined); setGuideError(''); setNotice(undefined);
      setPieceId(target.pieceId); setAnchors([target.point]); setHover(undefined);
    } else if (target.edge) {
      const path = pathTo(target);
      try { apply(target.pieceId, path); }
      catch (reason) { fail(reason instanceof Error ? reason.message : String(reason), path); }
    } else {
      const group = event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]');
      if (group) {
        dragging.current = { id: event.pointerId, group, target };
        group.setPointerCapture(event.pointerId);
      }
    }
    return true;
  }
  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const gesture = dragging.current;
    if (!gesture || gesture.id !== event.pointerId) return false;
    if (!cancelled) setAnchors((previous) => [...previous, moved(event, gesture).point]);
    release(); setHover(undefined); return true;
  }
  const points = error?.path ?? activeGuide?.path ?? (!error && hover && hover.pieceId === pieceId && anchors.length ? pathTo(hover) : cutPath(anchors));
  const ring = fixture.pieces.find((piece) => piece.pieceId === pieceId)?.contours[0].vertices.map(({ pointMm }) => pointMm);
  const proposed = !error && (activeGuide || hover?.edge) && ring && points.length >= 2 ? splitDraftCutPathV1(ring, points) : undefined;
  const mm = points.slice(1).reduce((sum, point, i) => sum + length(point, points[i]!), 0);
  const resultNotice = notice && !fixture.pieces.some(({ pieceId }) => pieceId === notice.sourceId) ? notice.message : undefined;

  function overlay(id: string) {
    if (!mode || (id !== pieceId && id !== hover?.pieceId)) return null;
    return <g pointerEvents='none' data-cut-preview='true'>
      {id === pieceId && proposed?.ok && proposed.polygons.map((part, i) =>
        <polygon key={i} data-cut-side={i} points={coordinates(part)} fill={i ? '#296adb' : '#dc7b28'}
          fillOpacity={0.24} stroke={i ? '#296adb' : '#b66420'} strokeWidth={1.5} vectorEffect='non-scaling-stroke' />)}
      {!error && hover?.edge && id === hover.pieceId && <EdgeAlignment hit={hover.edge} />}
      {id === pieceId && points.length >= 2 && <polyline points={coordinates(points)} fill='none'
        stroke={error?.path || proposed && !proposed.ok ? 'var(--color-error)' : 'var(--color-highlightColor)'} strokeWidth={2}
        strokeDasharray='5 3' vectorEffect='non-scaling-stroke' />}
      {id === pieceId && anchors.map(({ at }, i) => <circle key={i} cx={at.x} cy={-at.y} r={4.5}
        fill='var(--color-bgColor)' stroke='var(--color-highlightColor)' strokeWidth={1.5} vectorEffect='non-scaling-stroke' />)}
    </g>;
  }
  const controls = mode && !error && <div className='pointer-events-auto flex flex-wrap items-center gap-2 border border-borderColor bg-bgColor px-2 py-1 text-micro'>
    {!activeGuide && !resultNotice && <span className='font-semibold'>{modes[mode]}</span>}
    <span role={guideError ? 'alert' : 'status'}>{guideError || resultNotice || (proposed && !proposed.ok ? proposed.detail : undefined) ||
      (proposed?.ok ? `Cut length ${Number((mm / 10).toFixed(2))} cm` :
      anchors.length ? 'Pick the end edge. Tap or drag inside to shape the cut.' :
        mode === 'cut' || mode === 'cut-only' ? 'Pick a line or edge on a single-size piece.' :
          `Pick the ${mode}, then the waist edge. Add a point at the bust to shape the princess seam.`)}</span>
    {anchors.length > 0 && !activeGuide && <>
      <Button type='button' size='xs' variant='secondary' onClick={back}>Undo point</Button>
      <Button type='button' size='xs' variant='underline' onClick={reset}>Cancel cut</Button>
    </>}
    {activeGuide && <>
      <Button type='button' size='xs' variant='main' aria-keyshortcuts='Enter' onClick={enter}>
        {mode === 'cut-only' ? 'Cut only' : 'Cut & sew'}
      </Button>
      <Button type='button' size='xs' variant='underline' onClick={reset}>Cancel cut</Button>
    </>}
  </div>;
  return { mode, last, begin, useGuide, back, escape, overlay, controls, error, edgeHint: error ? undefined : hover?.edge,
    enter, pick, move, finish, clearHover: () => setHover(undefined) };
}

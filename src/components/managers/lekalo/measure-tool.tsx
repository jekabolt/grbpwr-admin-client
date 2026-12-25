import { formatPatternImportDxfPhaseEMeasurementValueV1 as formatLength, type PatternImportDxfPhaseEMeasurementUnitV1 as MeasurementUnit } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Button, Input, Text } from 'ui';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { edgeSnapLabel, hitTestAddPoint, pointOnAddPointSpan, type CanvasBoundary } from './add-point-tool';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { MeasurementPointHandle } from './measurement-point-handle';
import type { CanvasUnits } from './canvas-display';
import { pathOf, pointAt } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { markPath } from './pattern-marks';
import {
  evaluateShirtPom, evaluateShirtPomPin, makePomParts, repositionPomAnchor, pomInsideAnchor, pomInternalAnchor, pomOutlineAnchor, pomOutlinePoints, pomModeLabels, pointOnPomFabric,
  type PomAnchor, type PomMode, type ShirtPom,
} from './points-of-measure';

export function MeasureIcon() {
  return <svg viewBox='0 0 20 20' width={18} height={18} fill='none'
    stroke='currentColor' strokeWidth='1.5' strokeLinecap='round' strokeLinejoin='round' aria-hidden>
    <path d='M2 3v4m16-4v4M2 5h16M2 11h16v6H2zM6 11v3m4-3v2m4-2v3' />
  </svg>;
}

type At = {
  world: DOMPoint;
  tip: readonly [number, number];
  snap?: string;
  boundary?: CanvasBoundary & { pieceId: string; position: number };
  transform?: DOMMatrix;
  anchor?: PomAnchor;
};

type MeasurePointer = Pick<PointerEvent<HTMLDivElement>,
  'target' | 'currentTarget' | 'clientX' | 'clientY' | 'button' | 'ctrlKey' | 'metaKey' | 'shiftKey' |
  'preventDefault' | 'stopPropagation'
>;

function paintDraftLinks(svg: SVGSVGElement) {
  const layer = svg.querySelector<SVGGElement>('[data-pom-jumps]');
  const inverse = layer?.getScreenCTM()?.inverse();
  if (!layer || !inverse) return;
  const points = new Map(Array.from(svg.querySelectorAll<SVGGElement>('[data-measure-draft-index]'))
    .flatMap((point) => {
      const matrix = point.getScreenCTM();
      const index = point.dataset.measureDraftIndex;
      return matrix && index !== undefined
        ? [[index, new DOMPoint().matrixTransform(inverse.multiply(matrix))] as const]
        : [];
    }));
  for (const link of Array.from(layer.querySelectorAll<SVGPolylineElement>('polyline[data-pom-jump]'))) {
    const from = points.get(link.dataset.pomJumpFrom ?? '');
    const to = points.get(link.dataset.pomJumpTo ?? '');
    link.setAttribute('points', from && to ? plot([from, to]) : '');
  }
}

const distance = (a: DOMPoint, b: DOMPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const plot = (points: readonly DOMPoint[]) => points.map(({ x, y }) => `${x},${y}`).join(' ');

function rulerBoundaries(target: SVGGElement): CanvasBoundary[] {
  return Array.from(target.querySelectorAll<SVGPolylineElement>('polyline[data-cad-zero-connect-contour]'))
    .flatMap((line) => {
      const id = line.dataset.cadZeroConnectContour;
      const points = Array.from(line.points, ({ x, y }) => ({ x, y: -y }));
      const first = points[0];
      const last = points.at(-1);
      const closed = first?.x === last?.x && first?.y === last?.y;
      if (closed) points.pop();
      if (!id || points.length < 3 || (!closed && line.tagName.toLowerCase() !== 'polygon')) return [];
      return [{ id, points }];
    });
}

function forward(a: At, b: At, complete = false) {
  const { points: vertices, position } = a.boundary!;
  const end = b.boundary!.position;
  const count = vertices.length;
  const limit = complete || end < position ? end + count : end;
  const path = [a.world];
  for (let i = Math.floor(position) + 1; i < limit; i++) {
    const { x, y } = vertices[i % count]!;
    path.push(new DOMPoint(x, -y).matrixTransform(a.transform!));
  }
  path.push(b.world);
  return { path, length: path.slice(1).reduce((total, point, index) => total + distance(path[index]!, point), 0) };
}

function segment(a: At, b: At, reverse: boolean) {
  const straight = distance(a.world, b.world);
  if (!a.boundary || !b.boundary || a.boundary.pieceId !== b.boundary.pieceId || a.boundary.id !== b.boundary.id)
    return { path: [a.world, b.world], straight, along: undefined };
  if (a.boundary.position === b.boundary.position) {
    if (!reverse) return { path: [a.world, b.world], straight, along: 0 };
    const loop = forward(b, a, true);
    return { path: loop.path.reverse(), straight, along: loop.length };
  }
  const cw = forward(a, b);
  const ccw = forward(b, a);
  const useForward = (cw.length <= ccw.length) !== reverse;
  return { path: useForward ? cw.path : ccw.path.reverse(), straight, along: useForward ? cw.length : ccw.length };
}

export function useCanvasMeasure(
  fixture: ShirtFixture, unit: CanvasUnits, setUnit: (unit: CanvasUnits) => void,
  savePom: (value: Pick<ShirtPom, 'name' | 'parts' | 'fullRound' | 'pin'>) => void,
  pomBoundaries: (pieceId: string) => readonly CanvasBoundary[],
  surface: () => HTMLDivElement | null,
  pomUnit: MeasurementUnit,
) {
  const [active, setActive] = useState(false);
  const [points, setPoints] = useState<At[]>([]);
  const [pointPreview, setPointPreview] = useState<{ index: number; point: At }>();
  const shownPoints = pointPreview
    ? points.map((point, index) => index === pointPreview.index ? pointPreview.point : point)
    : points;
  const [hover, setHover] = useState<{ point: At; extendsPath: boolean }>();
  const [reverse, setReverse] = useState(false);
  const [copyState, setCopyState] = useState('');
  const [pomMode, setPomMode] = useState<PomMode | 'pin'>();
  const [acrossPieces, setAcrossPieces] = useState(false);
  const [name, setName] = useState('');
  const [fullRound, setFullRound] = useState(false);
  const [pomError, setPomError] = useState('');
  const [freePoint, setFreePoint] = useState(false);
  const [appendNext, setAppendNext] = useState(false);
  const [entryPiece, setEntryPiece] = useState('');
  const [entryLine, setEntryLine] = useState('cut');
  const [stationInput, setStationInput] = useState('50');

  const pomName = useRef<HTMLInputElement>(null);
  const pomMethod = useRef<HTMLSelectElement>(null);
  const authoringPom = Boolean(pomMode);
  useEffect(() => { if (authoringPom) pomMethod.current?.focus({ preventScroll: true }); }, [authoringPom]);
  useLayoutEffect(() => {
    if (!authoringPom || acrossPieces || points.length < 2) return;
    const svg = surface()?.querySelector<SVGSVGElement>('svg[data-sheet-viewport]');
    if (svg) paintDraftLinks(svg);
  });
  const pin = pomMode === 'pin' ? points[0]?.anchor : undefined;
  const namingPom = Boolean(pin || (pomMode && pomMode !== 'pin' && points.length >= (acrossPieces ? 4 : 2)));
  const sectionCount = Math.floor(points.length / 2);
  const sectionOpen = acrossPieces && points.length % 2 === 1;
  const readyForSave = !acrossPieces || (sectionCount > 1 && !sectionOpen);
  useEffect(() => {
    if (namingPom) pomName.current?.focus({ preventScroll: true });
  }, [namingPom]);
  const format = (mm: number) => Number((mm / (unit === 'cm' ? 10 : 25.4)).toFixed(2)) + ' ' + unit;

  function reset() {
    setFreePoint(false);
    setPoints([]); setPointPreview(undefined); setHover(undefined); setReverse(false); setCopyState(''); setPomError(''); setAppendNext(false);
  }
  function begin(next = false, pom?: PomMode | 'pin', across = false) {
    setActive(next);
    setPomMode(pom);
    setAcrossPieces(across);
    setName('');
    setFullRound(false);
    setEntryPiece('');
    setEntryLine('cut');
    setStationInput('50');
    reset();
  }
  function clear() {
    if (!points.length && !hover) return false;
    reset(); return true;
  }
  function locate(event: MeasurePointer): At | undefined {
    if (!(event.target instanceof Element)) return;
    const svg = event.target.closest<SVGSVGElement>('svg[data-sheet-viewport]');
    const matrix = svg?.getScreenCTM();
    if (!matrix) return;
    const root = matrix.inverse();
    const frame = event.currentTarget.getBoundingClientRect();
    const tip = [event.clientX - frame.left, event.clientY - frame.top] as const;
    const group = event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]');
    const groupMatrix = group?.getScreenCTM();
    const groupId = group?.dataset.cadZeroConnectPiece;
    const owner = groupId && fixture.pieces.find(({ pieceId }) => pieceId === groupId);
    const fromClient = groupMatrix && new DOMPoint(event.clientX, event.clientY).matrixTransform(groupMatrix.inverse());
    const local = fromClient && { x: fromClient.x, y: -fromClient.y };
    const markId = event.target.closest('[data-cad-pattern-mark]')?.getAttribute('data-cad-pattern-mark');
    if (pomMode && !event.metaKey && !event.ctrlKey && owner && markId && local && groupMatrix) {
      const anchor = pomInternalAnchor(fixture, owner.pieceId, markId, local);
      if (anchor) return { world: new DOMPoint(event.clientX, event.clientY).matrixTransform(root),
        tip, snap: 'Internal line', transform: root.multiply(groupMatrix), anchor };
    }
    const extending = acrossPieces ? sectionOpen : points.length === 1 || (points.length > 1 && (event.shiftKey || appendNext));
    const contours = (group: SVGGElement) => pomMode
      ? pomBoundaries(group.dataset.cadZeroConnectPiece ?? '') : rulerBoundaries(group);
    const previous = extending ? points.at(-1)?.boundary : undefined;
    let found = freePoint || event.metaKey || event.ctrlKey ? undefined
      : hitTestAddPoint(event, fixture, [], { corners: true, contours });
    if ((!pomMode || pomMode === 'along') && found && previous?.pieceId === found.hit.piece.pieceId && previous.id !== found.hit.boundary?.id) {
      // The cut and sewing lines are often only a few pixels apart. Keep walking the
      // outline chosen by the first endpoint when both boundaries are within reach.
      found = hitTestAddPoint(event, fixture, [], {
        corners: true,
        tolerance: 18,
        contours: (target) => target.dataset.cadZeroConnectPiece === previous.pieceId
          ? contours(target).filter(({ id }) => id === previous.id)
          : [],
      }) ?? found;
    }
    const piece = found?.target.getScreenCTM();
    if (found?.hit.boundary && piece) {
      const transform = root.multiply(piece);
      const { hit } = found;
      const key = patternImportDxfPhaseECadTablePieceKeyV1(hit.piece.pieceId, hit.piece.pieceLineKey);
      const at = pointOnAddPointSpan(hit);
      const notch = fixture.pieceFeatures.get(key)?.notches.find(({ at }) => {
        const p = new DOMPoint(at.x, -at.y).matrixTransform(piece);
        return Math.hypot(p.x - event.clientX, p.y - event.clientY) <= 7;
      });
      const edgeX = hit.b.x - hit.a.x, edgeY = hit.b.y - hit.a.y;
      const ratio = notch ? Math.max(0, Math.min(1,
        ((notch.at.x - hit.a.x) * edgeX + (notch.at.y - hit.a.y) * edgeY) / (hit.length * hit.length))) : hit.ratio;
      const { x, y } = notch ? pointOnAddPointSpan(hit, ratio) : at;
      const boundary = found.hit.boundary;
      const physical = pomBoundaries(hit.piece.pieceId).map((candidate) => ({
        ...candidate, ...closestOnPolyline({ x, y }, candidate.points, true),
      })).sort((a, b) => a.d - b.d)[0];
      const anchor = physical && physical.d < 0.1
        ? pomOutlineAnchor(fixture, hit.piece, physical.id === 'pom:sewing' ? 'sewing' : 'cut', physical.q) : undefined;
      return {
        world: new DOMPoint(x, -y).matrixTransform(transform),
        boundary: { ...boundary, pieceId: hit.piece.pieceId, position: (hit.index + ratio) % boundary.points.length },
        transform, tip, snap: notch ? 'Notch' : edgeSnapLabel(hit),
        anchor,
      };
    }
    const anchor = local && owner && pointOnPomFabric(fixture, owner, local)
      ? pomInsideAnchor(owner, local) : undefined;
    return { world: new DOMPoint(event.clientX, event.clientY).matrixTransform(root), tip,
      anchor, transform: groupMatrix ? root.multiply(groupMatrix) : undefined };
  }
  function pick(event: MeasurePointer) {
    if (!active || event.button !== 0) return false;
    const point = locate(event);
    if (!point) return false;
    event.preventDefault(); event.stopPropagation();
    if (pomMode && !point.anchor) { setPomError('Click an outline, an internal line or the fabric of a piece.'); return true; }
    if (pomMode && points.length >= 64 && (acrossPieces || event.shiftKey || appendNext)) { setPomError('Use up to 64 points per measure.'); return true; }
    setPomError('');
    setFreePoint(false);
    append(point, event.shiftKey);
    return true;
  }
  function append(point: At, extend: boolean) {
    if (acrossPieces) {
      if (sectionOpen && point.anchor?.pieceId !== points.at(-1)?.anchor?.pieceId) {
        setPomError('Click the end on the same piece.');
        return;
      }
      if (!sectionOpen && points.length > 0 && !appendNext && !extend) {
        setPomError('Use Next piece to add another section.');
        return;
      }
      setPoints([...points, point]);
      if (sectionOpen) setAppendNext(false);
    } else if (pomMode === 'pin') setPoints([point]);
    else if (points.length < 2 || extend || appendNext) setPoints([...points, point]);
    else { setPoints([point]); setReverse(false); }
    setCopyState('');
    setHover(undefined);
    setPomError('');
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!active) return false;
    if (authoringPom && event.buttons) {
      if (hover) setHover(undefined);
      return true;
    }
    const point = locate(event);
    setHover(point && { point, extendsPath: acrossPieces ? sectionOpen
      : points.length === 1 || (points.length > 1 && (event.shiftKey || appendNext)) });
    return true;
  }
  function reverseOutline() {
    if (pomMode !== 'along' && !spans.some(({ along }) => along !== undefined) && ghost?.along === undefined && points.length !== 1) return false;
    setReverse((value) => !value);
    setCopyState('');
    return true;
  }

  const spans = points.slice(1).map((b, i) => segment(points[i]!, b, reverse));
  const ghost = hover?.extendsPath && points.length ? segment(points.at(-1)!, hover.point, reverse) : undefined;
  const reading = ghost ?? spans.at(-1);
  const total = spans.reduce((sum, { straight, along }) => sum + (along ?? straight), 0);
  const straightTotal = spans.reduce((sum, { straight }) => sum + straight, 0);
  const label = hover?.point.snap;
  const cue = hover?.point;
  const last = points.at(-1);
  const card = ghost || label ? cue : last;
  async function copy() {
    const distanceLines = spans.flatMap(({ straight, along }, index) => {
      const prefix = spans.length > 1 ? `${index + 1}. ` : '';
      return [...(along === undefined ? [] : [prefix + 'Along the edge: ' + format(along)]),
        prefix + 'Straight: ' + format(straight)];
    });
    if (spans.length > 1) distanceLines.push('Total: ' + format(total), 'Total straight: ' + format(straightTotal));
    try { await navigator.clipboard.writeText(distanceLines.join('\n')); setCopyState('Copied'); }
    catch { setCopyState('Clipboard unavailable'); }
  }

  const chosenPiece = fixture.pieces.find(({ pieceId }) => pieceId === entryPiece) ?? fixture.pieces[0];
  const chosenMarks = chosenPiece ? (fixture.authoredPatternMarks ?? []).filter(({ pieceId, mode }) =>
    pieceId === chosenPiece.pieceId && ['line', 'curve', 'polygon', 'rectangle', 'ellipse'].includes(mode)) : [];
  function enterPoint() {
    if (!chosenPiece) return;
    if (points.length >= 64) { setPomError('Use up to 64 points per measure.'); return; }
    const percent = Number(stationInput);
    if (!stationInput.trim() || !Number.isFinite(percent) || percent < 0 || percent > 100) {
      setPomError('Enter a line position from 0 to 100%.');
      return;
    }
    const id = chosenPiece.pieceId;
    const mark = chosenMarks.find(({ id }) => id === entryLine);
    const role = entryLine === 'sewing' ? 'sewing' : 'cut';
    const ring = mark ? markPath(fixture, mark) : pomOutlinePoints(fixture, chosenPiece, role);
    const closed = !mark || ['polygon', 'rectangle', 'ellipse'].includes(mark.mode);
    const path = ring && pathOf(ring, closed);
    const svg = surface()?.querySelector<SVGSVGElement>('svg[data-sheet-viewport]');
    const group = Array.from(svg?.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]') ?? [])
      .find((element) => element.dataset.cadZeroConnectPiece === id);
    const matrix = group?.getScreenCTM();
    const screen = svg?.getScreenCTM();
    if (!path || !matrix || !screen) {
      setPomError('Choose a displayed pattern and a measurable line.');
      return;
    }
    const at = pointAt(path, path.total * percent / 100);
    const anchor = mark ? pomInternalAnchor(fixture, id, mark.id, at) : pomOutlineAnchor(fixture, chosenPiece, role, at);
    if (!anchor) return;
    const transform = screen.inverse().multiply(matrix);
    append({ world: new DOMPoint(at.x, -at.y).matrixTransform(transform), tip: [0, 0], transform, anchor }, true);
  }

  let pomParts: ShirtPom['parts'] | undefined;
  let invalidPom: string | undefined;
  if (pomMode && pomMode !== 'pin' && points.length >= 2) {
    try {
      if (points.some(({ anchor }) => !anchor))
        throw new Error('Every saved point needs a piece. Click to start a new measurement.');
      const anchors = shownPoints.map(({ anchor }) => anchor!);
      pomParts = acrossPieces
        ? anchors.slice(0, sectionCount * 2).flatMap((anchor, index) => index % 2
          ? [] : makePomParts(fixture, [anchor, anchors[index + 1]], pomMode, reverse))
        : makePomParts(fixture, anchors, pomMode, reverse);
    } catch (reason) { invalidPom = reason instanceof Error ? reason.message : String(reason); }
  }
  const pomPreview = pomParts && evaluateShirtPom(fixture, { parts: pomParts, fullRound: fullRound ? true : undefined },
    fixture.projection.sizeToken);
  function commitPom() {
    if (!readyForSave || (!pin && !(pomParts && pomPreview)) || !name.trim()) return;
    try {
      savePom({ name: name.trim(), parts: pomParts ?? [], pin, fullRound: !pin && fullRound ? true : undefined });
      begin();
    } catch (reason) { setPomError(reason instanceof Error ? reason.message : String(reason)); }
  }
  function moveDraftPoint(index: number, target: ShirtPoint | undefined, commit: boolean) {
    const prior = points[index];
    const anchor = target && prior?.anchor && repositionPomAnchor(fixture, prior.anchor, target, pomMode === 'along');
    const local = anchor && evaluateShirtPomPin(fixture, anchor, fixture.projection.sizeToken);
    if (!anchor || !local || !prior?.transform) {
      setPointPreview(undefined);
      if (commit) setPomError('Move the point within the pattern piece.');
      return;
    }
    const point = { ...prior, anchor, boundary: undefined, world: new DOMPoint(local.x, -local.y).matrixTransform(prior.transform) };
    setHover(undefined);
    setPomError('');
    if (commit) {
      setPoints(points.map((previous, i) => i === index ? point : previous));
      setPointPreview(undefined);
    } else {
      setPointPreview({ index, point });
    }
  }

  function pieceOverlay(pieceId: string, unit: number) {
    const segments = pomPreview?.segments.filter((path) => path.pieceId === pieceId);
    const handles = shownPoints.flatMap((point, index) => {
      if (point.anchor?.pieceId !== pieceId || !point.transform) return [];
      const local = point.world.matrixTransform(point.transform.inverse());
      return [<MeasurementPointHandle key={index} point={{ x: local.x, y: -local.y }} unit={unit}
        label={`Move measurement point ${index + 1}`} draftIndex={index}
        onMove={(target, commit) => moveDraftPoint(index, target, commit)} />];
    });
    if (!segments?.length && !handles.length) return null;
    return (
      <g fill='none' stroke='#9d3e12' data-canvas-measure-piece=''>
        {segments?.map(({ points: line }, index) => (
          <polyline key={index} data-pom-preview='' points={line.map(({ x, y }) => `${x},${-y}`).join(' ')}
            strokeWidth={2.25} strokeLinejoin='round' strokeLinecap='round'
            pointerEvents='none' vectorEffect='non-scaling-stroke' />
        ))}
        {handles}
      </g>
    );
  }

  const jumps = acrossPieces ? [] : points.slice(1).flatMap((point, index) =>
    points[index]?.anchor?.pieceId !== point.anchor?.pieceId ? [index] : []);
  const overlay = ({ unit }: { unit: number }) => active && (
    <g fill='none' stroke='#9d3e12' data-canvas-measure pointerEvents='none' strokeLinejoin='round' strokeLinecap='round'>
      {pomMode ? (
        <g data-pom-jumps=''>
          {jumps.map((index) => <polyline key={index} data-pom-jump='' data-pom-jump-from={index} data-pom-jump-to={index + 1}
            stroke='var(--color-textColor)' strokeOpacity={0.45} strokeWidth={1.5} strokeDasharray='4 4'
            vectorEffect='non-scaling-stroke' />)}
        </g>
      ) : [...spans, ...(ghost ? [ghost] : [])].map(({ path, along }, i) => {
        const preview = i === spans.length;
        const attrs = preview ? { 'data-measure-preview': along === undefined ? 'straight' : 'edge' } :
          { 'data-measure-segment': along === undefined ? 'straight' : 'edge' };
        const points = plot(path);
        return <g key={i}>
          <polyline points={points} stroke='var(--color-bgColor)' strokeWidth={5.5} vectorEffect='non-scaling-stroke' />
          <polyline {...attrs} points={points} strokeWidth={2.25}
            strokeDasharray={preview ? '5 4' : undefined} vectorEffect='non-scaling-stroke' />
        </g>;
      })}
      {[...(pomMode ? [] : points), ...(cue ? [cue] : [])].map(({ world: { x, y } }, i) =>
        <circle key={i} cx={x} cy={y} r={3.5 * unit} fill='var(--color-bgColor)'
          strokeWidth={1.5} vectorEffect='non-scaling-stroke' />)}
    </g>
  );
  const popup = active && !pomMode && card && (reading || label) && (
    <div className='pointer-events-none absolute z-10 rounded-none border border-borderColor bg-bgColor px-2 py-1 text-micro shadow-sm [translate:-50%_0]'
      style={{ left: `clamp(4.5rem, ${card.tip[0]}px, calc(100% - 4.5rem))`, top: card.tip[1] + 14 }}
      aria-hidden>
      {label && <div data-measure-snap>{label}</div>}
      {reading?.along !== undefined && <div>Along the edge {format(reading.along)}</div>}
      {reading && <div>Straight {format(reading.straight)}</div>}
    </div>
  );
  function cancelPom() {
    begin();
    requestAnimationFrame(() => surface()?.focus({ preventScroll: true }));
  }
  const controls = active && (pomMode ? <form noValidate aria-label='Point of Measure settings'
    className='pointer-events-auto flex max-w-full flex-wrap items-center gap-2 border border-borderColor bg-bgColor px-2 py-1 text-micro'
    onSubmit={(event) => { event.preventDefault(); commitPom(); }}
    onKeyDown={(event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancelPom();
    }}>
    {acrossPieces ? <div className='basis-full space-y-0.5'>
      <Text component='p' className='font-bold'>Across pattern pieces</Text>
      <Text component='p' role='status' size='control'>
        {sectionOpen ? 'Click the end on the same piece.' : !sectionCount ? 'Click the start on the first piece.'
          : appendNext ? 'Click the start on the next piece.'
            : `${sectionCount} ${sectionCount === 1 ? 'section' : 'sections'} · ${pomPreview ? formatLength(pomPreview.mm, pomUnit).formatted : '—'} total`}
      </Text>
      {!points.length && <Text component='p' size='micro' variant='label'>
        For a torso measurement, mark the same height on each panel. Use sewing edges.
      </Text>}
    </div> : <Text component='span' role='status' size='micro'>{pomPreview ? formatLength(pomPreview.mm, pomUnit).formatted :
      pomMode === 'pin' ? (pin ? 'Point placed' : 'Click a point on a piece.') :
      points.length === 0 ? 'Click the start on a piece.' : points.length === 1 ? 'Click the end on the same piece.' : 'Drag a point to adjust the line.'}</Text>}
    <label className='flex items-center gap-1'>Method
      <select ref={pomMethod} className='min-h-6 border border-borderColor bg-bgColor text-textColor'
        value={pomMode} onChange={(event) => {
          const method = event.currentTarget.value as PomMode | 'pin';
          if (method === 'pin' || pomMode === 'pin') reset();
          setPomMode(method);
          setPomError('');
        }}>
        {!acrossPieces && <option value='pin'>Point marker</option>}
        {Object.entries(pomModeLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select>
    </label>
    {acrossPieces && sectionCount > 0 && !sectionOpen && (
      <Button type='button' size='xs' variant={readyForSave ? 'secondary' : 'main'} aria-pressed={appendNext}
        disabled={appendNext} onClick={() => {
          setAppendNext(true);
          setPomError('');
          surface()?.focus({ preventScroll: true });
        }}>Next piece</Button>
    )}
    {namingPom && <>
      <label className='flex items-center gap-1'>Name
        <Input ref={pomName} required maxLength={90} aria-label='Name of measure'
          value={name} onChange={(event: ChangeEvent<HTMLInputElement>) => setName(event.currentTarget.value)} className='w-36' />
      </label>
      {pomMode !== 'pin' && <>{!acrossPieces && <label className='flex items-center gap-1'><input type='checkbox' checked={fullRound}
        onChange={(event) => setFullRound(event.currentTarget.checked)} />Full round ×2</label>}
      {pomMode === 'along' && pomParts?.some(({ a }) => a.kind === 'outline' ||
        (a.kind === 'internal' && fixture.authoredPatternMarks?.some(({ id, mode }) => id === a.markId &&
          ['polygon', 'rectangle', 'ellipse'].includes(mode)))) && <Button type='button' size='xs' variant='secondary' onClick={reverseOutline}>Other way round</Button>}
      {!acrossPieces && <>
        <Button type='button' size='xs' variant='secondary' aria-pressed={appendNext}
          onClick={() => setAppendNext((prior) => !prior)}>Extend line</Button>
        {appendNext && <span className='basis-full'>Click the next point to extend the measure.</span>}
      </>}</>}
      <Button type='submit' size='xs' variant='main' disabled={!readyForSave || !name.trim() || !(pin || pomPreview)}>Save POM</Button>
    </>}
    <details className='basis-full'>
      <summary className='cursor-pointer'>Enter points by position</summary>
      <div className='flex flex-wrap items-end gap-2 pt-1'>
        <label className='grid gap-1'>Piece
          <select className='min-h-6 border border-borderColor bg-bgColor text-textColor' value={chosenPiece?.pieceId ?? ''}
            onChange={(event) => { setEntryPiece(event.currentTarget.value); setEntryLine('cut'); }}>
            {fixture.pieces.map(({ pieceId }) => <option key={pieceId} value={pieceId}>{fixture.pieceDisplayNames.get(pieceId) ?? pieceId}</option>)}
          </select>
        </label>
        <label className='grid gap-1'>Line
          <select className='min-h-6 border border-borderColor bg-bgColor text-textColor' value={entryLine}
            onChange={(event) => setEntryLine(event.currentTarget.value)}>
            <option value='cut'>Cut outline</option>
            {chosenPiece && pomOutlinePoints(fixture, chosenPiece, 'sewing') && <option value='sewing'>Sewing outline</option>}
            {chosenMarks.map(({ id }, index) => <option key={id} value={id}>Internal line {index + 1}</option>)}
          </select>
        </label>
        <label className='grid gap-1'>Position (%)
          <Input type='number' className='w-20' min={0} max={100} step='any' value={stationInput}
            onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') { event.preventDefault(); enterPoint(); }
            }}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setStationInput(event.currentTarget.value)} />
        </label>
        <Button type='button' size='xs' variant='secondary' onClick={enterPoint}>Add point to measure</Button>
      </div>
    </details>
    <Button type='button' size='xs' variant='underline' onClick={cancelPom}>Cancel</Button>
    {(pomError || invalidPom || (pomParts && !pomPreview)) && <span role='alert'>
      {pomError || invalidPom || 'Choose a destination that gives a measurable length.'}
    </span>}
  </form> : <div className='pointer-events-auto flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 border border-borderColor bg-bgColor px-2 py-1 text-micro'>
    <Text component='span' size='micro' role='status'>
      {freePoint ? 'Place a point without snapping.' : !points.length ? 'Pick the start point.' : points.length === 1
        ? 'Pick the end point.' : appendNext ? 'Pick the next point to extend the line.' : 'Pick a new start or extend the line.'}
    </Text>
    <Button type='button' size='xs' variant={freePoint ? 'main' : 'secondary'} aria-pressed={freePoint}
      onClick={() => setFreePoint((prior) => !prior)}>Free point</Button>
    {points.length >= 2 && <Button type='button' size='xs' variant={appendNext ? 'main' : 'secondary'}
      aria-pressed={appendNext} onClick={() => setAppendNext((prior) => !prior)}>Extend line</Button>}
    {reading?.along !== undefined && <span data-measure-along>Along the edge {format(reading.along)}</span>}
    {reading && <span data-measure-straight>Straight {format(reading.straight)}</span>}
    {spans.length > 1 && <span data-measure-total>Total {format(total)} · Straight {format(straightTotal)}</span>}
    {(ghost?.along !== undefined || spans.some(({ along }) => along !== undefined)) &&
      <Button type='button' size='xs' variant='underline' onClick={reverseOutline}>Other way round</Button>}
    {!!spans.length && <Button type='button' size='xs' variant='underline' onClick={() => void copy()}>Copy</Button>}
    <Button type='button' size='xs' variant='secondary'
      onClick={() => { setFreePoint(false); setAppendNext(false); setPomMode(spans.some(({ along }) => along !== undefined) ? 'along' : points.length ? 'straight' : 'along'); }}>
      {points.length >= 2 ? 'Save as POM' : 'Point of Measure'}
    </Button>
    {!!points.length && <Button type='button' size='xs' variant='underline' onClick={clear}>Clear</Button>}
    <div role='group' aria-label='Measure units' className='flex gap-1'>
      {(['cm', 'in'] as const).map((value) => (
        <Button key={value} type='button' size='xs' variant={unit === value ? 'main' : 'secondary'}
          aria-pressed={unit === value} onClick={() => { setUnit(value); setCopyState(''); }}>
          {value}
        </Button>
      ))}
    </div>
    {copyState && <span role='status'>{copyState}</span>}
    {spans.length > 1 && (
      <ol aria-label='Measured stretches' className='m-0 flex basis-full list-none flex-wrap gap-2 border-t border-hairline pt-1'>
        {spans.map(({ along, straight }, index) => (
          <li key={index} data-measure-stretch=''>
            {index + 1}. {along === undefined ? 'Straight ' + format(straight) :
              'Edge ' + format(along) + ' · Straight ' + format(straight)}
          </li>
        ))}
      </ol>
    )}
  </div>);
  return { active, authoringPom, begin, clear, pick, move, overlay, pieceOverlay, paintDraftLinks, popup, controls, reverse: reverseOutline,
    clearHover: () => setHover(undefined) };
}

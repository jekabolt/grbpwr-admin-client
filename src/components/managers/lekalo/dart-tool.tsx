import { useEffect, useRef, useState, type PointerEvent, type ChangeEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Button, CheckIcon, Close, DotsHorizontalIcon, InfoCircledIcon, Input, Text, TrashIcon } from 'ui';
import GenericPopover from 'components/managers/lekalo/vendor/ui/components/popover';
import { hitTestAddPoint, localAddPoint, pointOnAddPointSpan } from './add-point-tool';
import { dartEdge, dartEdgePath, dartMix, dartPaths, projectDart, type DartStyle, type ProjectedDart, type ShirtDart } from './darts';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { projectOnRing } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { distanceToPolyline, pathOf, pointAt, pointInRing, project } from 'lib/grade-map/geom';
import { seamEdgeStops } from './seam-span';
import { shirtGeneratedCut, shirtStitchingContour } from './sewing';
import { toPieceFraction } from './pattern-marks';
import { foldDartOutline } from './dart-fold';
import type { FindDartSnap } from './drawing-snap';
import { equalDartTip, type DartRotationSettings, type rotateDartGeometry } from './rotate-dart';

type Piece = ShirtFixture['pieces'][number];
export type DartKind = ShirtDart['kind'];
type Edge = ReturnType<typeof dartEdge>;
type EdgeDart = Extract<ShirtDart, { kind: 'edge' }>;
type DartRotation = {
  sourceId: string;
  operationId: string;
  destination?: ShirtPoint | string;
  amount: string;
  length: string;
  fixed: DartRotationSettings['fixed'];
};
type RotationPreview = { result: ReturnType<typeof rotateDartGeometry>; outline: readonly ShirtPoint[]; id: string; darts: ProjectedDart[] };
type Start = { pieceId: string; at: ShirtPoint; edge?: Edge; snapLabel?: string };
type DartErrorArea = 'width' | 'shape' | 'fold';
type Handle = 'mouth' | 'tip' | 'width' | 'width-left' | 'top' | 'bottom' | 'waist';
type Gesture = {
  id: number;
  group: SVGGElement;
  at: ShirtPoint;
  x: number;
  y: number;
  dartAt?: ShirtPoint;
  edit?: { dart: ShirtDart; handle: Handle };
};

const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function segmentProjection(p: ShirtPoint, a: ShirtPoint, b: ShirtPoint) {
  const x = b.x - a.x;
  const y = b.y - a.y;
  return ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y);
}
const fmt = (mm: number) => Number(mm.toFixed(1));
const path = (points: readonly ShirtPoint[]) => points.map(({ x, y }) => `${x},${-y}`).join(' ');

export function DartIcon({ kind = 'edge' }: { kind?: DartKind }) {
  return (
    <svg viewBox='0 0 20 20' width={18} height={18} fill='none' stroke='currentColor' strokeWidth='1.5' strokeLinejoin='round' aria-hidden>
      {kind === 'edge' ? <path d='M9 3.8a1.2 1.2 0 0 1 2 0l6.5 10.4a1.2 1.2 0 0 1-1 1.8h-13a1.2 1.2 0 0 1-1-1.8Z' /> :
        <path d='M10 2.5c-4.9 5-4.9 10 0 15 4.9-5 4.9-10 0-15Zm0 0v15' />}
    </svg>
  );
}

function DartStyleIcon({ style }: { style: DartStyle }) {
  return (
    <svg viewBox='0 0 18 18' width={16} height={16} fill='none' stroke='currentColor' strokeWidth='1.3' strokeLinecap='round' aria-hidden>
      {style === 'take-in' ? <path d='M2 9h5m-2.5-2.5L7 9l-2.5 2.5M16 9h-5m2.5-2.5L11 9l2.5 2.5M8 3.5a1 1 0 0 1 2 0m-2 11a1 1 0 0 0 2 0' /> :
        <path d='M2.5 6V3.5H5m8 0h2.5V6m0 6v2.5H13m-8 0H2.5V12' />}
    </svg>
  );
}

type FishEyeProfile = NonNullable<Extract<ShirtDart, { kind: 'fish-eye' }>['profile']>;

export function DartMenu({ mode, style, width, profile, onMode, onStyle, onWidth, onProfile }: {
  mode: DartKind | undefined;
  style: DartStyle;
  width: number;
  onMode: (mode: DartKind) => void;
  onStyle: (style: DartStyle) => void;
  onWidth: (width: number) => void;
  profile: FishEyeProfile;
  onProfile: (value: FishEyeProfile) => void;
}) {
  const [help, setHelp] = useState<DartKind>();
  return (
    <div className='space-y-2' aria-label='Dart tools'>
      {([
        ['edge', 'Dart', 'D', 'Click the opening on an edge, then the point inside the piece. Drag the second click sideways to set the width.'],
        ['fish-eye', 'Fish-eye dart', 'Y', 'Click the top point and the bottom point inside the piece. Drag sideways from the second point to set the width.'],
      ] as const).map(([kind, label, key, instructions]) => (
        <div key={kind}>
          <div className='grid grid-cols-[minmax(0,1fr)_1.75rem_1.25rem] items-center gap-1'>
            <Button type='button' size='xs' variant={mode === kind ? 'main' : 'secondary'}
              className='min-h-8 normal-case! text-left!' aria-label={label} aria-keyshortcuts={key} onClick={() => onMode(kind)}>
              <span className='flex items-center gap-2 whitespace-nowrap'><DartIcon kind={kind} />{label}</span>
            </Button>
            <Button type='button' size='xs' variant='default' aria-label={`Help for ${label}`}
              aria-expanded={help === kind} className='grid! size-7 place-items-center p-0'
              onClick={() => setHelp(help === kind ? undefined : kind)}>
              <InfoCircledIcon width={15} height={15} aria-hidden />
            </Button>
            <kbd className='justify-self-center border border-borderColor px-1 text-micro' aria-hidden>{key}</kbd>
          </div>
          {help === kind && <p className='px-1.5 py-1.5 text-micro'>{instructions}</p>}
        </div>
      ))}
      {mode === 'fish-eye' && <div role='group' aria-label='Fish-eye shape' className='flex gap-1 border-t border-borderColor pt-2'>
        {(['straight', 'rounded'] as const).map((value) => <Button key={value} type='button' size='xs'
          variant={profile === value ? 'main' : 'secondary'} aria-pressed={profile === value}
          onClick={() => onProfile(value)}>{value === 'straight' ? 'Straight' : 'Rounded'}</Button>)}
      </div>}
      <div role='group' aria-label='Dart settings' className='space-y-1 border-t border-borderColor pt-2'>
        <Text component='p' size='micro'>Dart</Text>
        {([['take-in', 'Take in (fixed outline)'], ['keep-edge', 'Keep edge size (spread)']] as const).map(([value, label]) => (
          <Button key={value} type='button' size='xs' variant={style === value ? 'main' : 'secondary'}
            aria-pressed={style === value} onClick={() => onStyle(value)} className='min-h-7 w-full normal-case! text-left!'>
            <span className='flex items-center gap-2'>
              <DartStyleIcon style={value} /><span className='grow'>{label}</span>
              {style === value && <CheckIcon width={14} height={14} aria-hidden />}
            </span>
          </Button>
        ))}
        <label className='flex items-center gap-2 text-micro'>
          Width
          <Input name='dart-width' aria-label='Width of next dart (mm)' type='number' min={2} step='any'
            className='w-20' key={width} defaultValue={width}
            onBlur={(event: FocusEvent<HTMLInputElement>) => {
              const value = Number(event.currentTarget.value);
              if (Number.isFinite(value) && value >= 2) onWidth(value);
              else event.currentTarget.value = String(width);
            }}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
          mm
        </label>
      </div>
    </div>
  );
}

function findGroup(target: EventTarget | null) {
  return target instanceof Element ? target.closest<SVGGElement>('[data-cad-zero-connect-piece]') : null;
}

function groupFor(surface: HTMLDivElement, pieceId: string) {
  return Array.from(surface.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]'))
    .find((group) => group.dataset.cadZeroConnectPiece === pieceId);
}

function edgeAxis(piece: Piece, edge: Edge) {
  const ring = piece.contours[0].vertices;
  const a = ring.find(({ vertexId }) => vertexId === edge.startId)?.pointMm;
  const b = ring.find(({ vertexId }) => vertexId === edge.endId)?.pointMm;
  if (!a || !b) throw new Error('The edge of this dart has changed.');
  return { a, b };
}

export function useDartTool(
  base: ShirtFixture,
  fixture: ShirtFixture,
  stored: readonly ShirtDart[],
  onChange: (darts: readonly ShirtDart[]) => void,
  visibleOutline: (pieceId: string) => readonly ShirtPoint[],
  onRotate: (source: EdgeDart, destination: ShirtPoint | string, settings: DartRotationSettings,
    operationId: string, save?: boolean) => RotationPreview,
  focusCanvas: () => void,
  pieceLabels: ReadonlyMap<string, string>,
  findSnap: FindDartSnap,
) {
  const [mode, setMode] = useState<DartKind>();
  const [last, setLast] = useState<DartKind>('edge');
  const [style, setStyle] = useState<DartStyle>('take-in');
  const [edgeWidth, setEdgeWidth] = useState(25);
  const [fishWidth, setFishWidth] = useState(20);
  const [profile, setProfile] = useState<FishEyeProfile>('straight');
  const [start, setStart] = useState<Start>();
  const [hover, setHover] = useState<Start>();
  const [preview, setPreview] = useState<ShirtDart>();
  const [selectedId, setSelectedId] = useState<string>();
  const [closedId, setClosedId] = useState<string>();
  const [error, setError] = useState('');
  const [errorArea, setErrorArea] = useState<DartErrorArea>();
  const [rotation, setRotation] = useState<DartRotation>();
  const [rotationAim, setRotationAim] = useState<ShirtPoint>();
  const rotationPicker = useRef<HTMLSelectElement>(null);
  const transferField = useRef<HTMLInputElement>(null);
  const rotateButton = useRef<HTMLButtonElement>(null);
  const [rotationNotice, setRotationNotice] = useState('');
  const drag = useRef<Gesture | undefined>(undefined);
  const selected = fixture.authoredDarts?.find(({ dart }) => dart.id === selectedId);
  const activeClosedId = selected?.dart.id === closedId ? closedId : undefined;

  const rotating = rotation && selected?.dart.id === rotation.sourceId && selected.dart.kind === 'edge'
    ? { ...rotation, source: selected.dart } : undefined;
  const rotationActive = Boolean(rotating);
  useEffect(() => {
    if (rotationActive) rotationPicker.current?.focus({ preventScroll: true });
  }, [rotationActive]);
  const sourcePiece = rotating && base.pieces.find(({ pieceId }) => pieceId === rotating.source.pieceId);
  const targetEdges = sourcePiece ? (() => {
    const ring = sourcePiece.contours[0].vertices;
    const stops = seamEdgeStops(sourcePiece);
    return stops.flatMap((first, index) => {
      const last = stops[(index + 1) % stops.length]!;
      const end = last > first ? last : last + ring.length;
      const points = Array.from({ length: end - first + 1 }, (_, step) => ring[(first + step) % ring.length]!.pointMm);
      const run = pathOf(points, false);
      return run ? [{ index, run }] : [];
    });
  })() : [];
  const targetDarts = rotating ? (fixture.authoredDarts ?? []).filter(({ dart }) => dart.kind === 'edge' &&
    dart.pieceId === rotating.source.pieceId && dart.id !== rotating.sourceId) : [];
  const pickedEdge = rotating?.destination && typeof rotating.destination !== 'string'
    ? targetEdges.map((edge) => ({ ...edge, ...project(edge.run, rotating.destination as ShirtPoint) }))
      .reduce<(typeof targetEdges[number] & { s: number; d: number }) | undefined>(
        (nearest, edge) => !nearest || edge.d < nearest.d ? edge : nearest, undefined)
    : undefined;
  let rotationPreview: RotationPreview | undefined;
  let rotationError: string | undefined;
  function rotationSettings(draft: DartRotation): DartRotationSettings {
    return { fraction: Number(draft.amount) / 100, fixed: draft.fixed,
      lengthMm: draft.length ? Number(draft.length) : undefined };
  }
  if (rotating?.destination !== undefined) {
    try {
      rotationPreview = onRotate(rotating.source, rotating.destination, rotationSettings(rotating), rotating.operationId);
    } catch (reason) { rotationError = reason instanceof Error ? reason.message : String(reason); }
  }
  function finishRotation() {
    if (!rotating || rotating.destination === undefined || !rotationPreview) return;
    try {
      const completed = onRotate(rotating.source, rotating.destination, rotationSettings(rotating), rotating.operationId, true);
      setSelectedId(completed.id);
      setRotation(undefined);
      setRotationAim(undefined);
      setError('');
      setRotationNotice(completed.result.retained ? 'Dart split' : 'Dart rotated');
      focusCanvas();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  function beginRotation(source: EdgeDart) {
    if (selected && unequalDartLegs(selected)) {
      setError('Use Equalize legs before rotating this dart.');
      return;
    }
    setClosedId(undefined);
    setError('');
    setRotationNotice('');
    setRotationAim(undefined);
    setRotation({ sourceId: source.id, operationId: 'dart-' + crypto.randomUUID(), amount: '100', length: '', fixed: 'before' });
  }
  function clearRotationDraft() {
    if (rotation) {
      setRotation(undefined);
      setRotationAim(undefined);
      setError('');
    }
    if (rotationNotice) setRotationNotice('');
  }
  function cancelRotation() {
    clearRotationDraft();
    requestAnimationFrame(() => {
      if (rotateButton.current) rotateButton.current.focus({ preventScroll: true });
      else focusCanvas();
    });
  }
  function updateRotation(patch: Partial<DartRotation>) {
    if (!rotating) return;
    setError('');
    setRotationAim(undefined);
    setHover(undefined);
    const { source: _source, ...draft } = rotating;
    setRotation({ ...draft, ...patch });
  }
  function rotationEdge(event: PointerEvent<HTMLDivElement>, pieceId: string) {
    const hit = hitTestAddPoint(event, base, [], {
      contours: (group) => group.dataset.cadZeroConnectPiece === pieceId ? [{ id: 'visible', points: visibleOutline(pieceId) }] : [],
    })?.hit;
    if (hit?.piece.pieceId !== pieceId) return;
    const ring = hit.piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    const snap = !event.altKey && findSnap(event, pieceId, 'cut');
    return { at: closestOnPolyline(snap ? snap.local : pointOnAddPointSpan(hit), ring, true).q,
      snapLabel: snap ? snap.label : undefined };
  }

  function equalizeLegs(item: ProjectedDart) {
    if (item.dart.kind !== 'edge') return;
    const piece = base.pieces.find(({ pieceId }) => pieceId === item.dart.pieceId)!;
    const at = equalDartTip(item.left[0]!, item.right[0]!, item.guide[0]!);
    commit({ ...item.dart, tip: toPieceFraction(piece, at) }, false, 'shape');
    requestAnimationFrame(() => rotateButton.current?.focus({ preventScroll: true }));
  }

  function cancelDrag() {
    const current = drag.current;
    drag.current = undefined;
    if (current?.group.hasPointerCapture(current.id)) current.group.releasePointerCapture(current.id);
    setPreview(undefined);
  }
  function begin(next?: DartKind) {
    cancelDrag();
    setMode(next);
    if (next) setLast(next);
    setStart(undefined);
    setHover(undefined);
    setSelectedId(undefined);
    setClosedId(undefined);
    setRotation(undefined);
    setRotationAim(undefined);
    setRotationNotice('');
    setError('');
  }
  function escape() {
    if (rotating) { cancelRotation(); return true; }
    if (drag.current) cancelDrag();
    else if (start) { setStart(undefined); setPreview(undefined); }
    else if (activeClosedId) setClosedId(undefined);
    else if (selectedId) setSelectedId(undefined);
    else return false;
    setError('');
    return true;
  }
  function commit(dart: ShirtDart, remember = false, area?: DartErrorArea) {
    setErrorArea(area);
    try {
      onChange(stored.some(({ id }) => id === dart.id)
        ? stored.map((item) => item.id === dart.id ? dart : item)
        : [...stored, dart]);
      setSelectedId(dart.id);
      setPreview(undefined);
      setStart(undefined);
      setHover(undefined);
      setError('');
      if (remember) {
        if (dart.kind === 'edge') setEdgeWidth(dart.widthMm);
        else setFishWidth(dart.widthMm);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  function remove() {
    if (rotating) { cancelRotation(); return true; }
    if (activeClosedId) {
      setClosedId(undefined);
      return true;
    }
    if (!selectedId) return false;
    try {
      onChange(stored.filter(({ id }) => id !== selectedId));
      setSelectedId(undefined);
      setClosedId(undefined);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
    return true;
  }
  function create(piece: Piece, start: Start, end: ShirtPoint, width: number): ShirtDart {
    const id = 'dart-' + crypto.randomUUID();
    if (start.edge) return { id, pieceId: piece.pieceId, kind: 'edge', widthMm: width,
      style, ...start.edge, tip: toPieceFraction(piece, end) };
    const bottom = { x: start.at.x, y: end.y };
    if (bottom.y >= start.at.y) throw new Error('Place the bottom point below the top point.');
    return { id, pieceId: piece.pieceId, kind: 'fish-eye', widthMm: width,
      top: toPieceFraction(piece, start.at), bottom: toPieceFraction(piece, bottom), widest: 0.5, profile };
  }
  function adjust(dart: ShirtDart, handle: Handle, target: ShirtPoint): ShirtDart {
    const piece = base.pieces.find(({ pieceId }) => pieceId === dart.pieceId)!;
    if (dart.kind === 'edge') {
      const { a, b } = edgeAxis(piece, dart);
      if (handle === 'tip') return { ...dart, tip: toPieceFraction(piece, target) };
      if (handle === 'mouth') {
        const run = dartEdgePath(piece, dart);
        return run ? { ...dart, mouth: project(run, target).s / run.total } : dart;
      }
      const distanceFromMouth = Math.abs(segmentProjection(target, a, b) - dart.mouth) * distance(a, b);
      return { ...dart, widthMm: 2 * distanceFromMouth };
    }
    if (handle === 'top') return { ...dart, top: toPieceFraction(piece, target) };
    if (handle === 'bottom') return { ...dart, bottom: toPieceFraction(piece, target) };
    const chart = fixture.authoredDarts?.find(({ dart: item }) => item.id === dart.id);
    if (!chart) return dart;
    const [top, , bottom] = chart.guide;
    const fraction = Math.min(1, Math.max(0, segmentProjection(target, top!, bottom!)));
    return handle === 'waist' ? { ...dart, widest: Math.min(0.9, Math.max(0.1, fraction)) } :
      { ...dart, widthMm: 2 * distance(target, dartMix(top!, bottom!, fraction)) };
  }
  function fitDraggedWidth(dart: ShirtDart, priorWidth: number) {
    const target = { ...dart, widthMm: Math.max(2, dart.widthMm) };
    const source = { ...base, authoredDarts: fixture.authoredDarts };
    const fits = (value: ShirtDart) => {
      try { projectDart(source, value); return true; }
      catch { return false; }
    };
    if (fits(target)) return target;
    let valid = priorWidth;
    if (target.widthMm <= valid || !fits({ ...dart, widthMm: valid })) return target;
    let limit = target.widthMm;
    for (let step = 0; step < 18 && limit - valid > 0.1; step++) {
      const widthMm = (valid + limit) / 2;
      if (fits({ ...dart, widthMm })) valid = widthMm;
      else limit = widthMm;
    }
    return { ...dart, widthMm: valid };
  }

  function adjustDrag(edit: NonNullable<Gesture['edit']>, anchor: ShirtPoint, at: ShirtPoint) {
    if (edit.handle !== 'width' && edit.handle !== 'width-left') return adjust(edit.dart, edit.handle, at);
    const before = adjust(edit.dart, edit.handle, anchor).widthMm;
    const after = adjust(edit.dart, edit.handle, at).widthMm;
    return fitDraggedWidth({ ...edit.dart, widthMm: edit.dart.widthMm + after - before }, edit.dart.widthMm);
  }

  function pointerWidth(start: Start, piece: Piece, fixed: ShirtPoint, using: ShirtPoint) {
    if (start.edge) {
      const { a, b } = edgeAxis(piece, start.edge);
      return 2 * Math.abs(segmentProjection(using, a, b) - segmentProjection(fixed, a, b)) * distance(a, b);
    }
    return 2 * Math.abs(using.x - fixed.x);
  }
  function materialOutline(piece: Piece) {
    return shirtGeneratedCut(base, piece.pieceId) ?? piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  }

  function locateEdge(event: PointerEvent<HTMLDivElement>) {
    const takeIn = style === 'take-in';
    const candidate = hitTestAddPoint(event, base, [], {
      midpoints: false,
      contours: (group) => {
        const piece = base.pieces.find(({ pieceId }) => pieceId === group.dataset.cadZeroConnectPiece);
        if (!piece) return [];
        const sewing = takeIn ? shirtStitchingContour(base, piece.pieceId) : undefined;
        return [{ id: 'cut', points: materialOutline(piece) }, ...(sewing ? [{ id: 'sewing', points: sewing }] : [])];
      },
    });
    if (!candidate) return;
    const { hit } = candidate;
    const piece = hit.piece;
    const at = pointOnAddPointSpan(hit);
    const sewing = takeIn ? shirtStitchingContour(base, piece.pieceId) : undefined;
    const snap = !event.altKey && findSnap(event, piece.pieceId, sewing ? 'stitch' : 'cut');
    const onEdge = snap ? snap.local : sewing ? projectOnRing(at, sewing).p : at;
    const native = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    const projected = closestOnPolyline(onEdge, native, true);
    return {
      piece,
      index: projected.seg,
      picked: projected.q,
      at: onEdge,
      snapLabel: snap ? snap.label : event.altKey ? undefined : sewing ? 'Stitch line' : 'Cut edge',
    };
  }

  function placementPoint(
    event: PointerEvent<HTMLDivElement>, pieceId: string, raw: ShirtPoint, edit = drag.current?.edit,
  ): Pick<Start, 'at' | 'snapLabel'> {
    if (event.altKey || edit?.handle === 'width' || edit?.handle === 'width-left') return { at: raw };
    const piece = base.pieces.find((piece) => piece.pieceId === pieceId);
    if (!piece) return { at: raw };
    if (edit?.dart.kind === 'edge' && edit.handle === 'mouth') {
      const sewing = edit.dart.style === 'take-in' && shirtStitchingContour(base, pieceId);
      const run = dartEdgePath(piece, edit.dart);
      const snap = run && findSnap(event, pieceId, sewing ? 'stitch' : 'cut', (point) => {
        const { s } = project(run, point);
        const half = edit.dart.widthMm / 2 + 0.1;
        return s > half && s < run.total - half;
      });
      return snap ? { at: snap.local, snapLabel: snap.label } : { at: raw };
    }
    const cut = materialOutline(piece);
    const fishEye = edit ? edit.dart.kind === 'fish-eye' : mode === 'fish-eye';
    const fixedX = fishEye && !edit ? start?.at.x : undefined;
    const snap = findSnap(event, pieceId, 'interior', (point) =>
      (fixedX === undefined || Math.abs(point.x - fixedX) < 0.1) &&
      pointInRing(point, cut) &&
      distanceToPolyline(point, cut, true) >= (fishEye ? 10 : 0.02));
    return snap ? { at: snap.local, snapLabel: snap.label } : { at: raw };
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey ||
        !(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]')) return false;
    const target = event.target;
    const handle = target.closest('[data-dart-handle]')?.getAttribute('data-dart-handle') as Handle | null;
    const existing = target.closest('[data-shirt-dart]')?.getAttribute('data-shirt-dart');
    const dart = existing && stored.find(({ id }) => id === existing);
    const group = start ? groupFor(event.currentTarget, start.pieceId) : findGroup(target);
    const at = group && localAddPoint(group, event.clientX, event.clientY);
    event.preventDefault();
    event.stopPropagation();
    if (activeClosedId) return true;
    setError('');
    setErrorArea(undefined);
    setRotationNotice('');
    if (rotating) {
      if (dart && dart.id !== rotating.sourceId && dart.pieceId === rotating.source.pieceId && dart.kind === 'edge') {
        updateRotation({ destination: dart.id });
      } else {
        const target = rotationEdge(event, rotating.source.pieceId);
        if (target) updateRotation({ destination: target.at });
        else setError('Click an edge or another dart on this piece.');
      }
      return true;
    }
    if (dart && !start) {
      setClosedId(undefined);
      setSelectedId(dart.id);
      if (handle && group && at) {
        drag.current = { id: event.pointerId, group, at, x: event.clientX, y: event.clientY,
          edit: { dart, handle } };
        group.setPointerCapture(event.pointerId);
      }
      return true;
    }
    if (start && group && at) {
      const target = placementPoint(event, start.pieceId, at);
      drag.current = { id: event.pointerId, group, at, dartAt: target.at, x: event.clientX, y: event.clientY };
      setHover({ pieceId: start.pieceId, ...target });
      group.setPointerCapture(event.pointerId);
      return true;
    }
    setSelectedId(undefined);
    if (mode === 'edge') {
      const hit = locateEdge(event);
      if (!hit) { setError('Click an edge where the dart opens.'); return true; }
      try {
        setStart({ pieceId: hit.piece.pieceId, at: hit.at, snapLabel: hit.snapLabel, edge: dartEdge(hit.piece, hit.index, hit.picked, style === 'take-in') });
      } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    } else if (group && at && group.dataset.cadZeroConnectPiece) {
      setStart({ pieceId: group.dataset.cadZeroConnectPiece, ...placementPoint(event, group.dataset.cadZeroConnectPiece, at) });
    } else setError('Click inside a pattern piece to place the top point.');
    return true;
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!mode) return false;
    if (activeClosedId) return true;
    if (rotating) {
      if (rotating.destination === undefined) {
        const pieceId = rotating.source.pieceId;
        const target = rotationEdge(event, pieceId);
        setRotationAim(target?.at);
        setHover(target && { pieceId, ...target });
      }
      return true;
    }
    const capture = drag.current;
    const group = capture?.group ?? (start ? groupFor(event.currentTarget, start.pieceId) : findGroup(event.target));
    const at = group && localAddPoint(group, event.clientX, event.clientY);
    try {
      if (capture?.edit && at) {
        if (Math.hypot(event.clientX - capture.x, event.clientY - capture.y) > 4) {
          const pieceId = capture.edit.dart.pieceId;
          const destination = placementPoint(event, pieceId, at, capture.edit);
          setHover({ pieceId, ...destination });
          setPreview(adjustDrag(capture.edit, capture.at, destination.at));
        }
      } else if (start && at) {
        const piece = base.pieces.find(({ pieceId }) => pieceId === start.pieceId)!;
        const savedWidth = mode === 'edge' ? edgeWidth : fishWidth;
        const width = capture && Math.hypot(event.clientX - capture.x, event.clientY - capture.y) > 4
          ? pointerWidth(start, piece, capture.at, at) : savedWidth;
        const target = capture?.dartAt ? undefined : placementPoint(event, start.pieceId, at);
        if (target) setHover({ pieceId: start.pieceId, ...target });
        const proposed = create(piece, start, capture?.dartAt ?? target?.at ?? at, width);
        setPreview(capture ? fitDraggedWidth(proposed, 2) : proposed);
      } else if (mode === 'edge') {
        const candidate = locateEdge(event);
        setHover(candidate ? { pieceId: candidate.piece.pieceId, at: candidate.at, snapLabel: candidate.snapLabel } : undefined);
      } else {
        const pieceId = group?.dataset.cadZeroConnectPiece;
        setHover(at && pieceId ? { pieceId, ...placementPoint(event, pieceId, at) } : undefined);
      }
    } catch { setPreview(undefined); }
    return true;
  }
  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const capture = drag.current;
    if (!capture || capture.id !== event.pointerId) return false;
    const dragged = Math.hypot(event.clientX - capture.x, event.clientY - capture.y) > 4;
    const at = localAddPoint(capture.group, event.clientX, event.clientY);
    cancelDrag();
    if (cancelled || !at) return true;
    try {
      if (capture.edit && dragged) {
        const target = placementPoint(event, capture.edit.dart.pieceId, at, capture.edit);
        commit(adjustDrag(capture.edit, capture.at, target.at));
      }
      else if (!capture.edit && start) {
        const piece = base.pieces.find(({ pieceId }) => pieceId === start.pieceId)!;
        const width = dragged ? pointerWidth(start, piece, capture.at, at) : mode === 'edge' ? edgeWidth : fishWidth;
        const proposed = create(piece, start, capture.dartAt ?? capture.at, width);
        commit(dragged ? fitDraggedWidth(proposed, 2) : proposed, true);
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    return true;
  }
  const rejected = fixture.rejectedDarts?.[0];
  let sample: ProjectedDart | undefined;
  let placementHint: string | undefined;
  try {
    if (preview) sample = projectDart({ ...base, authoredDarts: fixture.authoredDarts }, preview);
  } catch (reason) {
    placementHint = reason instanceof Error ? reason.message : String(reason);
  }

  function overlay(pieceId: string, unit: number, closed?: ReadonlySet<string>) {
    if (activeClosedId && closed?.has(activeClosedId)) return null;
    const rotate = rotating?.source.pieceId === pieceId ? rotating : undefined;
    const shapes = (fixture.authoredDarts ?? []).filter(({ dart }) =>
      dart.pieceId === pieceId && dart.id !== sample?.dart.id && !closed?.has(dart.id));
    const transient = sample?.dart.pieceId === pieceId ? sample : undefined;
    if (!shapes.length && !transient && (start ?? hover)?.pieceId !== pieceId) return null;
    return (
      <g fill='none' stroke='var(--color-highlightColor)' pointerEvents='none'>
        {shapes.map((item) => <DartOverlay key={item.dart.id} item={item} unit={unit}
          active={!!mode && !rotate && !activeClosedId && item.dart.id === selectedId}
          editable={!!mode && !activeClosedId && (!rotating || Boolean(rotate && item.dart.kind === 'edge' && item.dart.id !== rotate.sourceId))}
          chooseDestination={Boolean(rotate)}
          onSelect={() => {
            if (rotating) {
              if (item.dart.kind === 'edge' && item.dart.id !== rotating.sourceId &&
                  item.dart.pieceId === rotating.source.pieceId) updateRotation({ destination: item.dart.id });
              return;
            }
            setSelectedId(item.dart.id); setClosedId(undefined); setError('');
          }} />)}
        {rotate && selected && (() => {
          const result = rotationPreview?.result;
          const pivot = result?.pivot ?? selected.guide[0]!;
          const targetDart = typeof rotate.destination === 'string'
            ? targetDarts.find(({ dart }) => dart.id === rotate.destination) : undefined;
          const destination = targetDart ? dartMix(targetDart.left[0]!, targetDart.right[0]!, 0.5) :
            typeof rotate.destination === 'object' ? rotate.destination : undefined;
          const aim = destination ?? rotationAim;
          return <g data-dart-rotation-preview=''>
            {targetEdges.length <= 12 && targetEdges.map(({ index, run }) => {
              const point = pointAt(run, run.total / 2);
              return <text key={index} x={point.x} y={-point.y - 7 * unit} fontSize={10 * unit}
                textAnchor='middle' fill='var(--color-textColor)' stroke='var(--color-bgColor)' strokeWidth={3 * unit}
                paintOrder='stroke' fontWeight={600}>{index + 1}</text>;
            })}
            {aim && <polyline points={path([pivot, aim])} strokeDasharray='4 4' vectorEffect='non-scaling-stroke' />}
            {result && <>
              <polygon points={path(result.movingPanel)} stroke='none' fill='var(--color-highlightColor)' fillOpacity={0.10} />
              <polygon points={path(rotationPreview!.outline)} strokeWidth={2} strokeDasharray='6 3'
                vectorEffect='non-scaling-stroke' fill='none' />
              {rotationPreview?.darts.map((item) => <DartOverlay key={item.dart.id} item={item} unit={unit}
                active={false} editable={false} preview />)}
            </>}
            <circle cx={pivot.x} cy={-pivot.y} r={4 * unit} fill='var(--color-bgColor)' strokeWidth={2}
              vectorEffect='non-scaling-stroke' />
          </g>;
        })()}
        {mode === 'fish-eye' && start?.pieceId === pieceId && hover?.pieceId === pieceId && <>
          <line x1={start.at.x} y1={-start.at.y} x2={start.at.x} y2={-hover.at.y}
            data-fish-eye-axis='true' strokeDasharray='5 4' vectorEffect='non-scaling-stroke' />
          <circle cx={start.at.x} cy={-start.at.y} r={3 * unit} vectorEffect='non-scaling-stroke' />
        </>}
        {transient && <DartOverlay item={transient} unit={unit} active={false} editable={false} preview />}
        {mode && hover?.pieceId === pieceId && hover.snapLabel && (
          <g data-dart-snap={hover.snapLabel} aria-hidden>
            <circle cx={hover.at.x} cy={-hover.at.y} r={5 * unit}
              strokeWidth={1.5} fill='var(--color-bgColor)' vectorEffect='non-scaling-stroke' />
            <text x={hover.at.x + 8 * unit} y={-hover.at.y - 8 * unit} fontSize={11 * unit}
              fontWeight={600} fill='var(--color-highlightColor)' stroke='var(--color-bgColor)'
              strokeWidth={3 * unit} paintOrder='stroke' strokeLinejoin='round'>{hover.snapLabel}</text>
          </g>
        )}
        {mode && !hover?.snapLabel && (start ?? hover)?.pieceId === pieceId && !transient && (() => {
          const point = (start ?? hover)!.at;
          return <circle cx={point.x} cy={-point.y} r={3.5 * unit} vectorEffect='non-scaling-stroke' />;
        })()}
      </g>
    );
  }
  function toggleClosed(item: ProjectedDart) {
    if (activeClosedId) {
      setClosedId(undefined);
      setError('');
      return;
    }
    const { dart, guide, left, right } = item;
    if (dart.kind !== 'edge') return;
    const outline = visibleOutline(dart.pieceId);
    if (!foldDartOutline(outline, guide[0]!, [left[0]!, right[0]!], dart.foldToward ?? 'start')) {
      setErrorArea('fold');
      setError('This opening cannot close cleanly. Move it away from the corner or reduce its width.');
      return;
    }
    setClosedId(dart.id);
    setError('');
  }
  function dismissSelection() {
    setSelectedId(undefined);
    setClosedId(undefined);
    setError('');
    setRotationNotice('');
    focusCanvas();
  }
  const pieceId = selected?.dart.pieceId;
  const pieceLabel = pieceId && (pieceLabels.get(pieceId) ?? pieceId);
  const inspector = mode && (rotating ? <form aria-label='Rotate dart settings' data-dart-inspector=''
    className={dartPanelClass}
    onSubmit={(event) => { event.preventDefault(); finishRotation(); }}
    onKeyDown={(event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancelRotation();
    }}>
    <DartPanelHeader title='Rotate dart' pieceLabel={pieceLabel} kind='edge'
      closeLabel='Cancel rotation' onClose={cancelRotation} />
    <div className='space-y-2 px-3 py-2'>
      <div className='grid grid-cols-2 gap-2 @min-[34rem]/dart:grid-cols-4'>
        <label className='grid min-w-0 content-start gap-1 text-labelColor'>Destination
          <select ref={rotationPicker} className='h-8 min-w-0 w-full border border-borderColor bg-bgColor px-1.5 text-control text-textColor'
            value={typeof rotating.destination === 'string' ? rotating.destination : pickedEdge ? String(pickedEdge.index) : ''}
            onChange={(event) => {
              const value = event.currentTarget.value;
              const edge = targetEdges.find(({ index }) => String(index) === value);
              updateRotation({ destination: edge ? pointAt(edge.run, edge.run.total / 2) : value || undefined });
            }}>
            <option value=''>Choose destination</option>
            {targetEdges.map(({ index }) => <option key={index} value={index}>Edge {index + 1}</option>)}
            {targetDarts.map(({ dart }, index) => <option key={dart.id} value={dart.id}>Dart {index + 1} · {fmt(dart.widthMm)} mm</option>)}
          </select>
        </label>
        {pickedEdge && <label className='grid min-w-0 content-start gap-1 text-labelColor'>Along edge (%)
          <Input type='number' min={0} max={100} step='any' required aria-label='Along edge (%)'
            key={`${pickedEdge.index}:${pickedEdge.s}:${rotating.operationId}`}
            defaultValue={Number((pickedEdge.s / pickedEdge.run.total * 100).toFixed(2))}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (event.currentTarget.reportValidity()) transferField.current?.focus({ preventScroll: true });
              }
            }}
            onBlur={(event: FocusEvent<HTMLInputElement>) => {
              const n = event.currentTarget.valueAsNumber;
              if (Number.isFinite(n) && n >= 0 && n <= 100 && n !== Number((pickedEdge.s / pickedEdge.run.total * 100).toFixed(2)))
                updateRotation({ destination: pointAt(pickedEdge.run, pickedEdge.run.total * n / 100) });
            }} className={dartInputClass} />
        </label>}
        {rotating.destination !== undefined && <>
          <label className='grid min-w-0 content-start gap-1 text-labelColor'>Transfer (%)
            <Input ref={transferField} type='number' min={0.01} max={100} step='any' required aria-label='Transfer (%)'
              value={rotating.amount} onChange={(event: ChangeEvent<HTMLInputElement>) => updateRotation({ amount: event.currentTarget.value })}
              className={dartInputClass} />
          </label>
          <label className='grid min-w-0 content-start gap-1 text-labelColor'>New length (mm)
            <Input type='number' min={10} step='any' aria-label='New dart length (mm)'
              value={rotating.length} placeholder={rotationPreview ? String(fmt(rotationPreview.result.naturalLength)) : undefined}
              onChange={(event: ChangeEvent<HTMLInputElement>) => updateRotation({ length: event.currentTarget.value })}
              className={dartInputClass} />
          </label>
        </>}
      </div>
      {(error || rotationError) ? <p role='alert' className='text-error'>{error || rotationError}</p> :
        <p role='status' className='text-labelColor'>
          {rotationPreview ? `Opening ${fmt(rotationPreview.darts.find(({ dart }) => dart.id === rotationPreview.id)!.dart.widthMm)} mm · ${fmt(Math.abs(rotationPreview.result.angle) * 180 / Math.PI)}° transferred` :
            rotating.destination === undefined ? 'Click an edge or another dart on this piece.' : 'Set the transfer and review the outline.'}
        </p>}
    </div>
    <footer className='flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-3 py-2'>
      <Button type='button' size='xs' variant='underline' className={dartActionClass} onClick={cancelRotation}>Back to dart</Button>
      <div className='flex flex-wrap items-center gap-2'>
        {rotating.destination !== undefined && <Button type='button' size='xs' variant='secondary' className={dartActionClass}
          onClick={() => updateRotation({ fixed: rotating.fixed === 'before' ? 'after' : 'before' })}>Flip fixed side</Button>}
        <Button type='submit' size='xs' variant='main' className={dartActionClass} disabled={!rotationPreview}>Apply rotation</Button>
      </div>
    </footer>
  </form> : selected && !start ? <DartFields key={selected.dart.id}
    selected={selected} pieceLabel={pieceLabel} error={error} errorArea={errorArea} notice={rotationNotice}
    onWidth={(widthMm) => commit({ ...selected.dart, widthMm }, false, 'width')}
    onWidthDraft={() => { if (errorArea === 'width') setError(''); }}
    closed={activeClosedId === selected.dart.id} toggleFold={() => toggleClosed(selected)}
    onEdgeChange={(dart) => commit(dart, false, 'fold')} onRotate={beginRotation} rotateButton={rotateButton}
    onEqualize={() => equalizeLegs(selected)} onDismiss={dismissSelection}
    onRemove={() => { remove(); focusCanvas(); }} /> : null);

  const controls = mode && (!inspector || sample) &&
    <div role={!sample && (error || rejected) ? 'alert' : 'status'}
      className='pointer-events-auto max-w-full border border-borderColor bg-bgColor px-2 py-1 text-micro'>
      {sample ? `${fmt(sample.dart.widthMm)} mm wide · ${fmt(sample.lengthMm)} mm long` :
        error || placementHint || rejected?.reason || (start ? start.edge ? 'Click the point inside the piece. Drag sideways to set the width.'
          : 'Click straight below the top point. Drag sideways to set the width.'
          : mode === 'edge' ? 'Choose a dart to edit or click an edge to start one.' : 'Click the top point inside the piece.')}
    </div>;
  return { mode, last, style, setStyle, profile, setProfile, edgeWidth, setEdgeWidth,
    closedId: activeClosedId, rotationActive, begin, escape, clearRotationDraft, remove, pick, move, finish, overlay, controls, inspector,
    clearHover: () => { if (!drag.current) setHover(undefined); },
  };

}

function DartOverlay({ item, unit, active, editable, preview, chooseDestination, onSelect }: {
  item: ProjectedDart;
  unit: number;
  active: boolean;
  editable: boolean;
  preview?: boolean;
  chooseDestination?: boolean;
  onSelect?: () => void;
}) {
  const left = item.left[0]!, right = item.right[0]!;
  const center = item.dart.kind === 'edge' ? dartMix(left, right, 0.5) : item.guide[1]!;
  const handles: Array<[Handle, ShirtPoint]> = item.dart.kind === 'edge'
    ? item.dart.fixedMouth ? [['tip', item.guide[0]!]] :
      [['mouth', center], ['width', right], ['tip', item.guide[0]!],
        ...(item.dart.style === 'take-in' ? [['width-left', left] as [Handle, ShirtPoint]] : [])]
    : [['top', item.guide[0]!], ['bottom', item.guide[2]!], ['waist', center],
        ['width', item.right.reduce((best,p) => distance(p, center) > distance(best, center) ? best : p,
          item.right[0]!) ]];
  if (item.dart.kind === 'fish-eye') {
    const { widest } = item.dart;
    const stations = Array.from({ length: 25 }, (_, i) => i / 24).concat(widest);
    const index = [...new Set(stations)].sort((a,b) => a-b).indexOf(widest);
    handles[3] = ['width', item.right[index]!];
  }
  const outline = dartPaths(item);
  const ink = active || preview ? 'var(--color-highlightColor)' : 'var(--color-textColor)';
  return (
    <g data-shirt-dart={preview ? undefined : item.dart.id} data-dart-preview={preview || undefined}
      role={editable ? 'button' : undefined} tabIndex={editable ? 0 : undefined}
      aria-pressed={editable ? active : undefined}
      aria-label={editable ? `${chooseDestination ? 'Choose destination dart' : item.dart.kind === 'edge' ? 'Edit dart' : 'Edit fish-eye dart'}, ${fmt(item.dart.widthMm)} mm wide, ${fmt(item.lengthMm)} mm long` : undefined}
      onKeyDown={editable ? (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        onSelect?.();
      } : undefined}>
      {item.dart.kind === 'edge' && item.dart.style === 'take-in' && <>
        <polygon points={path(outline)} fill='var(--color-highlightColor)' fillOpacity={active || preview ? 0.10 : 0.055}
          stroke='none' pointerEvents='none' />
        <polyline points={path([left, right])} stroke={ink} strokeWidth={0.9} strokeDasharray='3 3'
          vectorEffect='non-scaling-stroke' pointerEvents='none' />
        {preview && item.cap && <polyline points={path(item.cap)} fill='none' stroke={ink}
          strokeWidth={1.3} vectorEffect='non-scaling-stroke' pointerEvents='none' />}
      </>}
      <polyline points={path(item.dart.kind === 'fish-eye' ? [...outline, outline[0]!] : outline)} stroke={ink}
        strokeWidth={active ? 2 : 1.4} vectorEffect='non-scaling-stroke' strokeDasharray={preview ? '5 3' : undefined} />
      {editable && <polyline points={path([...outline, ...(item.dart.kind === 'fish-eye' ? [outline[0]!] : [])])}
        stroke='transparent' strokeWidth={10} vectorEffect='non-scaling-stroke' pointerEvents='stroke' />}
      {active && handles.map(([name, p]) => (name === 'width' || name === 'width-left' || name === 'mouth')
        ? <rect key={name + ':point'} x={p.x - 3 * unit} y={-p.y - 3 * unit}
            width={6 * unit} height={6 * unit} fill='var(--color-bgColor)' stroke={ink}
            transform={name === 'mouth' ? `rotate(45 ${p.x} ${-p.y})` : undefined}
            vectorEffect='non-scaling-stroke' />
        : <circle key={name + ':point'} cx={p.x} cy={-p.y} r={3.5 * unit}
            stroke={ink} fill='var(--color-bgColor)' vectorEffect='non-scaling-stroke' />)}
      {active && handles.map(([name, p]) => <circle key={name}
        data-dart-handle={name} cx={p.x} cy={-p.y} r={7 * unit} fill='transparent' stroke='none'
        pointerEvents='all' className='cursor-move' />)}
      {active && item.dart.kind === 'edge' && (() => {
        const toward = item.dart.foldToward === 'end' ? right : left;
        const away = item.dart.foldToward === 'end' ? left : right;
        const at = dartMix(toward, item.guide[0]!, 0.26);
        const from = dartMix(away, item.guide[0]!, 0.26);
        const scale = distance(from, at);
        if (scale < 3 * unit) return null;
        const ux = (at.x - from.x) / scale;
        const uy = (at.y - from.y) / scale;
        const head = Math.min(4 * unit, scale / 3);
        return <polyline data-dart-fold-direction={item.dart.foldToward ?? 'start'}
          points={path([from, at, { x: at.x - (ux + uy * 0.6) * head, y: at.y - (uy - ux * 0.6) * head }])}
          stroke={ink} strokeWidth={1.2} vectorEffect='non-scaling-stroke' pointerEvents='none' />;
      })()}
    </g>
  );
}

function unequalDartLegs(item: ProjectedDart) {
  const tip = item.guide[0]!;
  return Math.abs(distance(item.left[0]!, tip) - distance(item.right[0]!, tip)) > 0.1;
}

const dartPanelClass = '@container/dart pointer-events-auto w-[min(calc(100%-1rem),42rem)] min-w-0 overflow-y-auto overscroll-contain border border-borderColor bg-bgColor text-micro';
const dartActionClass = 'min-h-8 whitespace-nowrap normal-case!';
const dartInputClass = 'h-8 min-w-0 tabular-nums';

function DartPanelHeader({ title, pieceLabel, kind, closeLabel, onClose, actions, folded }: {
  title: string;
  pieceLabel?: string;
  kind: DartKind;
  closeLabel: string;
  onClose: () => void;
  actions?: ReactNode;
  folded?: boolean;
}) {
  return (
    <header className='flex min-h-10 items-center justify-between gap-2 border-b border-hairline px-3 py-1'>
      <div className='flex min-w-0 items-center gap-2'>
        <span className='shrink-0'><DartIcon kind={kind} /></span>
        <div className='flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5'>
          <h2 className='text-small font-semibold'>{title}</h2>
          {pieceLabel && <span className='min-w-0 break-words text-labelColor'>{pieceLabel}</span>}
        </div>
      </div>
      <div className='flex shrink-0 items-center gap-1.5'>
        {folded && <span className='text-labelColor' role='status'>Folded preview</span>}
        {actions}
        <Close type='button' size='sm' title={closeLabel} aria-label={closeLabel} onClick={onClose} />
      </div>
    </header>
  );
}

function DartFields({
  selected, pieceLabel, closed, error, errorArea, notice, onWidth, onWidthDraft, onRemove, onDismiss,
  toggleFold, onEdgeChange, onRotate, onEqualize, rotateButton,
}: {
  selected: ProjectedDart;
  pieceLabel?: string;
  closed: boolean;
  error: string;
  errorArea?: DartErrorArea;
  notice: string;
  onWidth: (width: number) => void;
  onWidthDraft: () => void;
  onRemove: () => void;
  onDismiss: () => void;
  toggleFold: () => void;
  onEdgeChange: (dart: EdgeDart) => void;
  onRotate: (dart: EdgeDart) => void;
  onEqualize: () => void;
  rotateButton: React.Ref<HTMLButtonElement>;
}) {
  const { dart } = selected;
  const fixedMouth = dart.kind === 'edge' && dart.fixedMouth;
  const canEditWidth = !closed && !fixedMouth;
  const committedWidth = fmt(dart.widthMm);
  const [width, setWidth] = useState(String(committedWidth));
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => setWidth(String(fmt(dart.widthMm))), [dart.widthMm]);
  const nextWidth = Number(width);
  const widthDirty = canEditWidth && width !== String(committedWidth);
  const widthChanged = widthDirty && nextWidth >= 2 && Number.isFinite(nextWidth) &&
    nextWidth !== committedWidth && nextWidth !== dart.widthMm;
  const unequal = dart.kind === 'edge' && unequalDartLegs(selected);
  const removeLabel = fixedMouth ? 'Remove dart stitching' : 'Delete dart';
  const measurements = [
    { label: 'Dart length', value: selected.lengthMm },
    ...(selected.sewnEdgeMm === undefined ? [] : [{ label: 'Sewn edge', value: selected.sewnEdgeMm }]),
    ...(dart.kind === 'fish-eye' ? [
      { label: 'Upper length', value: selected.lengthMm * dart.widest },
      { label: 'Lower length', value: selected.lengthMm * (1 - dart.widest) },
    ] : []),
  ];

  return (
    <form aria-label='Selected dart' data-dart-inspector='' className={dartPanelClass}
      onSubmit={(event) => {
        event.preventDefault();
        if (widthChanged) onWidth(nextWidth);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !widthDirty || event.target !== event.currentTarget.elements.namedItem('width')) return;
        event.preventDefault();
        event.stopPropagation();
        setWidth(String(committedWidth));
        onWidthDraft();
      }}>
      <DartPanelHeader title={dart.kind === 'fish-eye' ? 'Fish-eye dart' : 'Edge dart'}
        pieceLabel={pieceLabel} kind={dart.kind} folded={closed} closeLabel='Dismiss dart panel' onClose={onDismiss}
        actions={!closed && <GenericPopover open={moreOpen} onOpenChange={setMoreOpen} noTail
          contentProps={{ side: 'top', align: 'end', sideOffset: 4, 'aria-label': 'More dart actions' }}
          triggerProps={{ asChild: true }}
          openElement={<Button type='button' size='xs' variant='default'
            className='grid! size-7 place-items-center p-0! hover:bg-pageBg' title='More dart actions' aria-label='More dart actions'>
            <DotsHorizontalIcon width={16} height={16} />
          </Button>}>
          <Button type='button' size='xs' variant='default'
            className='flex min-h-8 items-center gap-2 px-2 normal-case! hover:bg-pageBg'
            onClick={() => { setMoreOpen(false); onRemove(); }}>
            <TrashIcon width={14} height={14} aria-hidden />{removeLabel}
          </Button>
        </GenericPopover>} />
      <div aria-label='Dart dimensions'
        className='grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-x-4 gap-y-2 px-3 py-2.5'>
        {!fixedMouth ? <div className='grid min-w-0 content-start gap-1'>
          <label htmlFor='width' className='text-control text-labelColor'>Width</label>
          <div className='flex h-8 min-w-0 items-center border border-borderColor bg-bgColor focus-within:border-textColor'>
            <Input name='width' aria-label='Width (mm)' type='number' min={2} step='any' required
              disabled={closed} aria-invalid={Boolean(error && errorArea === 'width') || undefined}
              aria-describedby={error && errorArea === 'width' ? 'dart-width-error' : undefined}
              value={closed ? committedWidth : width}
              onChange={(event: ChangeEvent<HTMLInputElement>) => { setWidth(event.currentTarget.value); onWidthDraft(); }}
              className='h-full min-w-0 border-0! text-control tabular-nums' />
            {widthDirty ? <Button type='submit' size='xs' variant='main'
              className='grid! size-7 shrink-0 place-items-center p-0!' disabled={!widthChanged}
              aria-label='Apply width' title='Apply width (Enter)'><CheckIcon width={14} height={14} /></Button>
              : <span aria-hidden='true' className='px-2 text-labelColor'>mm</span>}
          </div>
        </div> : <dl className='grid content-start gap-1 tabular-nums'>
          <dt className='text-control text-labelColor'>Width</dt>
          <dd className='flex h-8 items-center text-control font-semibold'>{committedWidth} mm</dd>
        </dl>}
        {measurements.map(({ label, value }) => <dl key={label} className='grid content-start gap-1 tabular-nums'>
          <dt className='text-control text-labelColor'>{label}</dt>
          <dd className='flex h-8 items-center text-control font-semibold'>{fmt(value)} mm</dd>
        </dl>)}
        {error && (!errorArea || errorArea === 'width') && <DartIssue id={errorArea === 'width' ? 'dart-width-error' : undefined}
          className='col-span-full' message={error} />}
        {!error && notice && <p role='status' className='col-span-full text-labelColor'>{notice}</p>}
      </div>
      {dart.kind === 'edge' && <div className='flex flex-wrap items-start justify-between gap-2 border-t border-hairline bg-pageBg px-3 py-2'>
        <div role='group' aria-label='Shape' className='flex flex-wrap items-center gap-1'>
          {unequal && <Button type='button' size='xs' variant='default' className={dartActionClass + ' hover:bg-bgColor'}
            disabled={closed} onClick={onEqualize}>Equalize legs</Button>}
          <Button ref={rotateButton} type='button' size='xs' variant='default' className={dartActionClass + ' hover:bg-bgColor'}
            disabled={closed || unequal}
            title={closed ? 'Show the open dart before rotating' : unequal ? 'Equalize legs before rotating' : undefined}
            onClick={() => onRotate(dart)}>Rotate dart</Button>
        </div>
        <div role='group' aria-label='Fold and cut edge' className='flex flex-wrap items-center gap-1'>
          <Button type='button' size='xs' variant='default' className={dartActionClass + ' hover:bg-bgColor'}
            onClick={() => onEdgeChange({ ...dart, foldToward: dart.foldToward === 'end' ? 'start' : 'end' })}>Flip fold</Button>
          <Button type='button' size='xs' variant={dart.blend ? 'secondary' : 'default'}
            className={dartActionClass + ' hover:bg-bgColor'}
            aria-pressed={Boolean(dart.blend)} title='Blend the cut edge around the folded dart'
            onClick={() => onEdgeChange({ ...dart, blend: dart.blend ? undefined : true })}>
            <span className='inline-flex items-center gap-1'>
              {dart.blend && <CheckIcon width={12} height={12} aria-hidden />}Smooth cut edge
            </span>
          </Button>
          <Button type='button' size='xs' variant='main' className={dartActionClass + ' min-w-28'}
            onClick={toggleFold}>{closed ? 'Show open dart' : 'Preview fold'}</Button>
        </div>
        {error && (errorArea === 'shape' || errorArea === 'fold') && <DartIssue className='basis-full' message={error} />}
      </div>}
    </form>
  );
}


function DartIssue({ id, className, message }: { id?: string; className?: string; message: string }) {
  const hint = message === 'Keep the dart and its point on the fabric.'
    ? 'Move the dart point inside the piece or reduce the opening width.'
    : message;
  return <p id={id} role='alert' className={'flex items-start gap-1.5 text-control ' + (className ?? '')}>
    <InfoCircledIcon width={13} height={13} className='mt-px shrink-0 text-error' aria-hidden />
    <span>{hint}</span>
  </p>;
}

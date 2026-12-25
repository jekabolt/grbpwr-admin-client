import { useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type PointerEvent } from 'react';
import { Button, CheckIcon, InfoCircledIcon, Input, Text } from 'ui';
import { hitTestAddPoint, localAddPoint, pointOnAddPointSpan, type AddedPointHit, type CanvasBoundary } from './add-point-tool';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { mapCutSpanToSewing } from './authored-yoke';
import { seamEdgeStops } from './seam-span';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import { hitTestNotchOutline, type NotchDisplayOutline } from './notch-sections';
import { areaOf } from 'lib/pattern-import/write/geom';
import { evenlySpacedSlashes, fullnessLength, openSlashes, slashesFromEdge, type Opening, type Slash } from './fullness';
import type { ShirtFixture, ShirtPoint } from './fixture';

export type FullnessMode = 'spread' | 'gather' | 'pleat';
type SlashMode = 'even' | 'draw';
type PleatStyle = 'knife-right' | 'knife-left' | 'box' | 'inverted';
type Selection = {
  first: AddedPointHit;
  slashes?: Slash[];
  edge?: readonly ShirtPoint[];
  even?: readonly [readonly ShirtPoint[], readonly ShirtPoint[]];
};
type SpreadDrag = {
  id: number;
  target: HTMLDivElement;
  group: SVGGElement;
  at: ShirtPoint;
  direction: ShirtPoint;
  width: number;
};
export type FullnessResult = ReturnType<typeof openSlashes>;
export type FullnessSpec = { kind: FullnessMode; style: Opening; cutWidthMm: number; count: number; pleatStyle: PleatStyle };

const commands = [
  ['spread', 'Slash & spread', 'S', 'Pick the point or edge that stays, then the one that opens. Choose Add another slash before the end point to continue.'],
  ['gather', 'Gather', 'J', 'Double-click an edge or click the start and double-click the end of a section. Set the gather ratio.'],
  ['pleat', 'Pleat', 'I', 'Double-click an edge or choose a section. Set the pleat count, depth and fold type.'],
] as const;
const iconPaths = {
  spread: 'M2 11h18M6 7l-4 4 4 4m10-8 4 4-4 4',
  gather: 'M2 11c3 0 2 7 5 7 4 0 1-14 5-14 3 0 3 9 8 9',
  pleat: 'M11 2v6m-3-3 3 3 3-3m-3 15v-6m-3 3 3-3 3 3m-9-6h1m11 0h1',
  even: 'M4 8h14M4 14h14',
  draw: 'm4 15 11-11 3 3L7 18H4zM13 6l3 3',
  fan: 'm11 3 8 15H3z',
  parallel: 'M3 4h16v14H3zM11 4v14',
} as const;
export function FullnessIcon({ kind }: { kind: keyof typeof iconPaths }) {
  return <svg viewBox='0 0 22 22' width={18} height={18} fill='none' stroke='currentColor' strokeWidth='1.5'
    strokeLinecap='round' strokeLinejoin='round' aria-hidden><path d={iconPaths[kind]} /></svg>;
}

export function FullnessMenu({ active, slashes, opening, shortcuts, onMode, onSlashes, onOpening, onBackWidth }: {
  active: FullnessMode;
  slashes: SlashMode;
  opening: Opening;
  shortcuts: boolean;
  onMode: (mode: FullnessMode) => void;
  onSlashes: (mode: SlashMode) => void;
  onOpening: (mode: Opening) => void;
  onBackWidth?: () => void;
}) {
  const [help, setHelp] = useState<FullnessMode>();
  function option(kind: 'even' | 'draw' | Opening, title: string) {
    const active = kind === slashes || kind === opening;
    return <Button type='button' key={kind} aria-pressed={active} size='xs' variant={active ? 'main' : 'secondary'}
      className='min-h-7 w-full normal-case! text-left!' onClick={() => kind === 'even' || kind === 'draw' ? onSlashes(kind) : onOpening(kind)}>
      <span className='flex items-center gap-2'><FullnessIcon kind={kind} /><span className='grow'>{title}</span>
        {active && <CheckIcon width={14} height={14} aria-hidden />}</span>
    </Button>;
  }
  return <div role='group' aria-label='Fullness tools' className='space-y-2'>
    {commands.map(([mode, label, key, text]) => <div key={mode}>
      <div className='flex items-center gap-1'>
        <Button type='button' size='xs' data-finish-tool-option='' aria-keyshortcuts={shortcuts ? key : undefined} aria-pressed={active === mode} variant={active === mode ? 'main' : 'secondary'}
          className='min-h-8 flex-1 normal-case! text-left!' onClick={() => onMode(mode)}>
          <span className='flex items-center gap-2'><FullnessIcon kind={mode} />{label}</span>
        </Button>
        <Button type='button' size='xs' variant='default' aria-label={`Help for ${label}`} aria-expanded={help === mode}
          className='grid! size-7 place-items-center p-0' onClick={() => setHelp(help === mode ? undefined : mode)}>
          <InfoCircledIcon width={15} height={15} aria-hidden />
        </Button>
        {shortcuts && <kbd className='border border-borderColor px-1 text-micro'>{key}</kbd>}
      </div>
      {help === mode && <Text component='p' size='micro' className='px-1 pt-1'>{text}</Text>}
    </div>)}
    {onBackWidth && <Button type='button' size='xs' variant='secondary' data-finish-tool-option=''
      className='min-h-8 w-full normal-case! text-left!' onClick={onBackWidth}>
      <span className='flex items-center gap-2'><FullnessIcon kind='spread' />Local back width</span>
    </Button>}
    <div role='group' aria-label='Slash placement' className='space-y-1 border-t border-borderColor pt-2'>
      <Text component='p' size='micro'>Spread</Text>
      {option('even', 'Even slashes')}{option('draw', 'Draw slashes')}
    </div>
    <div role='group' aria-label='Opening type' className='space-y-1'>
      <Text component='p' size='micro'>How it opens</Text>
      {option('fan', 'Fan')}{option('parallel', 'Parallel')}
    </div>
  </div>;
}

const span = (hit: AddedPointHit): Slash => [hit.a, hit.b];
const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const list = (points: readonly ShirtPoint[]) => points.map(({ x, y }) => `${x},${-y}`).join(' ');

function cutHit(hit: AddedPointHit): AddedPointHit {
  if (!hit.boundary) return hit;
  const cut = hit.piece.contours[0].vertices;
  const { seg, t } = closestOnPolyline(pointOnAddPointSpan(hit), cut.map(({ pointMm }) => pointMm), true);
  const a = cut[seg]!.pointMm;
  const b = cut[(seg + 1) % cut.length]!.pointMm;
  return { ...hit, boundary: undefined, index: seg, ratio: t, a, b, length: distance(a, b) };
}

function section(first: AddedPointHit, last?: AddedPointHit) {
  const { piece } = first;
  const ring = piece.contours[0].vertices;
  const n = ring.length;
  const i = first.index + first.ratio;
  const j = last && last.index + last.ratio;
  const slice = (a: number, b: number, start: ShirtPoint, end: ShirtPoint) => {
    if (b < a) b += n;
    return [
      start, ...Array.from({ length: Math.max(0, Math.ceil(b) - Math.floor(a) - 1) },
        (_, k) => ring[(Math.floor(a) + 1 + k) % n]!.pointMm),
      end,
    ];
  };
  if (last && j !== undefined) {
    const a = pointOnAddPointSpan(first), b = pointOnAddPointSpan(last);
    const forward = slice(i, j, a, b);
    const backward = slice(j, i, b, a);
    return fullnessLength(forward) <= fullnessLength(backward) ? forward : backward;
  }
  const stops = seamEdgeStops(piece);
  const start = stops.findLast((stop) => stop <= first.index) ?? stops.at(-1)!;
  const end = stops.find((stop) => stop > first.index) ?? stops[0]!;
  return slice(start, end, ring[start]!.pointMm, ring[end]!.pointMm);
}

export function useFullness(
  fixture: ShirtFixture,
  onChange: (pieceId: string, result: FullnessResult, spec: FullnessSpec) => void,
  contours: (target: SVGGElement) => readonly CanvasBoundary[],
  visibleOutline: NotchDisplayOutline,
  validate: (pieceId: string, mode: FullnessMode, slashes: readonly Slash[]) => void,
  focusCanvas: () => void,
) {
  const [mode, setMode] = useState<FullnessMode>();
  const [last, setLast] = useState<FullnessMode>('spread');
  const [placement, setPlacement] = useState<SlashMode>('draw');
  const [opening, setOpening] = useState<Opening>('fan');
  const [anotherSlash, setAnotherSlash] = useState(false);
  const [first, setFirst] = useState<AddedPointHit>();
  const [hover, setHover] = useState<AddedPointHit>();
  const [selection, setSelection] = useState<Selection>();
  const [staged, setStaged] = useState<readonly Slash[]>([]);
  const [stagedPieceId, setStagedPieceId] = useState<string>();
  const [hold, setHold] = useState<ShirtPoint>();
  const [pickHold, setPickHold] = useState(false);
  const [notice, setNotice] = useState<{ pieceId: string; outline: readonly ShirtPoint[]; text: string }>();
  const [error, setError] = useState('');
  const [openingInput, setOpeningInput] = useState<{ kind: 'each' | 'total'; value: string }>({ kind: 'each', value: '20' });
  const [ratio, setRatio] = useState(1.5);
  const [count, setCount] = useState(4);
  const [spreadEvenCount, setSpreadEvenCount] = useState('4');
  const [depth, setDepth] = useState(15);
  const [pleatStyle, setPleatStyle] = useState<PleatStyle>('knife-right');
  const spreadField = useRef<HTMLInputElement>(null);
  const spreadDrag = useRef<SpreadDrag | undefined>(undefined);
  const editingSpread = mode === 'spread' && Boolean(selection);
  useEffect(() => {
    if (editingSpread) spreadField.current?.focus({ preventScroll: true });
  }, [editingSpread]);
  function release() {
    const drag = spreadDrag.current;
    spreadDrag.current = undefined;
    if (drag?.target.hasPointerCapture(drag.id)) drag.target.releasePointerCapture(drag.id);
  }
  function clear() {
    release();
    setAnotherSlash(false);
    setFirst(undefined); setSelection(undefined); setStaged([]); setStagedPieceId(undefined);
    setHold(undefined); setPickHold(false); setError('');
  }
  function begin(next?: FullnessMode) {
    clear(); setMode(next); setHover(undefined); setNotice(undefined);
    if (next) setLast(next);
  }
  function changePlacement(next: SlashMode) {
    if (placement !== next) {
      clear();
      setHover(undefined);
      setPlacement(next);
    }
  }
  function escape() {
    if (pickHold) { setPickHold(false); return true; }
    if (!first && !selection && !staged.length) return false;
    clear(); return true;
  }
  function back() {
    if (selection || pickHold) return escape();
    if (first) { setFirst(undefined); setError(''); return true; }
    if (!staged.length) return false;
    setStaged(staged.slice(0, -1));
    if (staged.length === 1) setStagedPieceId(undefined);
    setError('');
    return true;
  }
  function locate(event: PointerEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>) {
    return mode === 'spread' ? hitTestNotchOutline(event, fixture, visibleOutline, true)?.hit :
      hitTestAddPoint(event, fixture, [], { contours })?.hit;
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!mode) return false;
    const drag = spreadDrag.current;
    if (drag?.id === event.pointerId) {
      const current = localAddPoint(drag.group, event.clientX, event.clientY);
      if (current) {
        const shift = (current.x - drag.at.x) * drag.direction.x + (current.y - drag.at.y) * drag.direction.y;
        const mm = Math.min(250, Math.max(1, drag.width + shift));
        setOpeningInput({ kind: 'each', value: String(Number(mm.toFixed(1))) });
      }
      return true;
    }
    if (!selection) setHover(locate(event));
    return true;
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || event.ctrlKey || event.metaKey ||
        !(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]')) return false;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    if (selection) {
      const group = event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]');
      const at = group && localAddPoint(group, event.clientX, event.clientY);
      if (mode === 'spread' && group && at && group.dataset.cadZeroConnectPiece === selection.first.piece.pieceId) {
        if (pickHold) {
          setHold(at); setPickHold(false); setError('');
        } else if (result && spec && event.target.closest('[data-spread-handle]')) {
          const opening = result.additions[0]!;
          const gap = distance(opening.to, opening.returnTo);
          if (gap > 0) {
            spreadDrag.current = { id: event.pointerId, target: event.currentTarget, group, at, width: spec.cutWidthMm,
              direction: { x: (opening.returnTo.x - opening.to.x) / gap, y: (opening.returnTo.y - opening.to.y) / gap } };
            event.currentTarget.setPointerCapture(event.pointerId);
          }
        }
      }
      return true;
    }
    const hit = locate(event);
    if (!hit) { setError('Click an edge of the pattern.'); return true; }
    setNotice(undefined);
    setError('');
    if (mode === 'spread') {
      if (stagedPieceId && stagedPieceId !== hit.piece.pieceId) {
        setError('Draw every slash on the same pattern piece.');
        return true;
      }
      if (!first) {
        try {
          validate(hit.piece.pieceId, mode, []);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason));
          return true;
        }
        setFirst(hit);
        return true;
      }
      if (first.piece.pieceId !== hit.piece.pieceId) { setError('Pick a second edge on the same piece.'); return true; }
      const slash: Slash = [pointOnAddPointSpan(first), pointOnAddPointSpan(hit)];
      if (placement === 'draw' && (event.shiftKey || anotherSlash)) {
        if (staged.length >= 15) { setError('Use up to 16 slashes. Click to finish the last one.'); return true; }
        setAnotherSlash(false);
        setStaged([...staged, slash]); setStagedPieceId(first.piece.pieceId); setFirst(undefined);
      } else {
        setSelection(placement === 'draw'
          ? { first, slashes: [...staged, slash] }
          : { first, even: [section(first), section(hit)] });
      }
    } else if (!first) setFirst(hit);
    else if (first.piece.pieceId !== hit.piece.pieceId) {
      setError('Pick the end on the same pattern piece.');
    } else if (distance(pointOnAddPointSpan(first), pointOnAddPointSpan(hit)) > 1) {
      setSelection({ first, edge: section(cutHit(first), cutHit(hit)) });
    }
    return true;
  }
  function doubleClick(event: MouseEvent<HTMLDivElement>) {
    if (mode !== 'gather' && mode !== 'pleat') return false;
    const hit = locate(event);
    if (!hit) return false;
    event.preventDefault(); event.stopPropagation();
    if (selection || (first && first.piece.pieceId !== hit.piece.pieceId)) return true;
    const a = cutHit(first ?? hit);
    const b = cutHit(hit);
    const partial = first && distance(pointOnAddPointSpan(first), pointOnAddPointSpan(hit)) > 1;
    setSelection({ first: first ?? hit, edge: partial ? section(a, b) : section(b) });
    return true;
  }
  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    if (spreadDrag.current?.id !== event.pointerId) return false;
    if (cancelled) setOpeningInput({ kind: 'each', value: String(spreadDrag.current.width) });
    release();
    return true;
  }
  const spreadCount = selection?.slashes?.length ?? Number(spreadEvenCount);
  const openingAmount = Number(openingInput.value);
  const eachWidth = openingInput.kind === 'each' ? openingAmount : openingAmount / spreadCount;
  const fold = selection && shirtConstructionFeatures(fixture, selection.first.piece.pieceId)?.fold;
  const { result, spec, invalid, slashPreview, measured, area } = useMemo((): {
    result?: FullnessResult; spec?: FullnessSpec; invalid?: string; slashPreview?: Slash[]; measured?: number; area?: number;
  } => {
    if (!mode || !selection) return {};
    try {
      const current = fixture.pieces.find(({ pieceId }) => pieceId === selection.first.piece.pieceId)?.contours[0].vertices;
      const picked = selection.first.piece.contours[0].vertices;
      if (!current || current.length !== picked.length || current.some((vertex, i) =>
        vertex.vertexId !== picked[i]!.vertexId || distance(vertex.pointMm, picked[i]!.pointMm) > 1e-5))
        throw new Error('The contour changed. Start the spread again.');
      const ring = current.map(({ pointMm }) => pointMm);
      const sewing = shirtStitchingContour(fixture, selection.first.piece.pieceId);
      const separate = sewing && (sewing.length !== ring.length ||
        sewing.some((point, index) => distance(point, ring[index]!) > 1e-5)) ? sewing : undefined;
      const edge = selection.edge ?? span(selection.first);
      const edgeLength = selection.edge && separate
        ? mapCutSpanToSewing({ cutStations: edge, sewingContour: separate }).lengthMm : fullnessLength(edge);
      if (mode === 'spread' && (!Number.isInteger(spreadCount) || spreadCount < 1 || spreadCount > 16))
        throw new Error('Enter 1 to 16 slashes.');
      const n = mode === 'gather' ? Math.min(12, Math.max(2, Math.round(edgeLength / 50))) : mode === 'spread' ? spreadCount : count;
      const folds = pleatStyle === 'box' || pleatStyle === 'inverted' ? 4 : 2;
      if (mode === 'pleat' && depth * folds * n > edgeLength)
        throw new Error('Reduce the number or depth of the pleats.');
      const slashPreview = selection.slashes ?? (selection.even
        ? evenlySpacedSlashes(selection.even[0], selection.even[1], n) : slashesFromEdge(ring, edge, n));
      try {
        validate(selection.first.piece.pieceId, mode, slashPreview);
      } catch (reason) {
        return { invalid: reason instanceof Error ? reason.message : String(reason), slashPreview };
      }
      const open = mode === 'spread' ? opening : 'parallel';
      const amount = mode === 'gather' ? edgeLength * (ratio - 1) / slashPreview.length :
        mode === 'pleat' ? depth * folds : eachWidth;
      if (mode === 'spread' && (!Number.isFinite(amount) || amount < 1 || amount > 250))
        return { invalid: 'Enter 1 to 250 mm for each slash.', slashPreview, measured: edgeLength };
      const spec = { kind: mode, style: open, count: slashPreview.length, cutWidthMm: amount, pleatStyle };
      const result = openSlashes(ring, slashPreview, amount, open, separate,
        mode === 'spread' ? { stationary: hold, fold: fold ? [fold.a, fold.b] : undefined } : undefined);
      return { result, spec, slashPreview, measured: edgeLength, area: (areaOf(result.outline) - areaOf(ring)) / 100 };
    } catch (reason) {
      return { invalid: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [fixture, mode, selection, count, spreadCount, depth, eachWidth, ratio, opening, pleatStyle, fold, hold, validate]);
  function apply() {
    if (!selection || !spec || !result || pickHold) return;
    try {
      const pieceId = selection.first.piece.pieceId;
      onChange(pieceId, result, spec);
      clear();
      focusCanvas();
      if (mode === 'spread') setNotice({ pieceId, outline: result.outline,
        text: `Opened ${spec.count} ${spec.count === 1 ? 'slash' : 'slashes'} by ${fmt(spec.cutWidthMm * spec.count)} mm in total.` });
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  function enter() {
    if (!selection) return false;
    apply();
    return true;
  }
  function overlay(pieceId: string, unit: number) {
    const current = selection?.first ?? first ?? hover;
    if (!mode || (current?.piece.pieceId !== pieceId && stagedPieceId !== pieceId)) return null;
    const hint = hover?.piece.pieceId === pieceId ? hover : undefined;
    const edge = selection?.edge ?? (mode !== 'spread' && hint ?
      first && first.piece.pieceId === hint.piece.pieceId &&
        distance(pointOnAddPointSpan(first), pointOnAddPointSpan(hint)) > 1
        ? section(cutHit(first), cutHit(hint)) : section(cutHit(hint)) : undefined);
    const inner = edge && shirtStitchingContour(fixture, pieceId);
    let highlighted = edge;
    if (edge && inner) {
      try { highlighted = mapCutSpanToSewing({ cutStations: edge, sewingContour: inner }).sewingPath; }
      catch { /* The unambiguous cut path remains available as a visual guide. */ }
    }
    const lines = slashPreview?.length ? slashPreview : [
      ...(stagedPieceId === pieceId ? staged : []),
      ...(mode === 'spread' && first && hint && hint !== first ? [[pointOnAddPointSpan(first), pointOnAddPointSpan(hint)] as const] : []),
    ];
    return <g fill='none' stroke='var(--color-highlightColor)' pointerEvents='none' data-fullness-preview>
      {result && <polygon data-opened-outline points={list(result.outline)} strokeDasharray='5 4'
        strokeWidth={2} fill='var(--color-highlightColor)' fillOpacity={0.10} vectorEffect='non-scaling-stroke' />}
      {mode === 'spread' && result?.additions.map(({ from, to, returnTo, returnFrom }, index) =>
        <polygon key={index} data-spread-added='' points={list([from, to, returnTo, returnFrom])}
          fill='var(--color-highlightColor)' fillOpacity={0.22} stroke='none' />)}
      {highlighted && <polyline data-fullness-edge='' points={list(highlighted)} strokeWidth={2}
        vectorEffect='non-scaling-stroke' />}
      {mode === 'spread' && hint && !selection && <polyline points={list(placement === 'even' ? section(hint) : span(hint))} strokeWidth={2} vectorEffect='non-scaling-stroke' />}
      {first && <circle data-fullness-start='' cx={pointOnAddPointSpan(first).x} cy={-pointOnAddPointSpan(first).y}
        r={4 * unit} fill='var(--color-bgColor)' strokeWidth={1.5} vectorEffect='non-scaling-stroke' />}
      {lines.map((slash, i) => <polyline key={i} data-fullness-slash='' points={list(slash)} strokeDasharray='5 4' vectorEffect='non-scaling-stroke' />)}
      {hold && <circle data-spread-stationary='' cx={hold.x} cy={-hold.y} r={4 * unit}
        fill='var(--color-bgColor)' strokeWidth={2} vectorEffect='non-scaling-stroke' />}
      {mode === 'spread' && result?.additions[0] && !pickHold && (() => {
        const { to, returnTo } = result.additions[0];
        return <>
          <line x1={to.x} y1={-to.y} x2={returnTo.x} y2={-returnTo.y} strokeWidth={2} vectorEffect='non-scaling-stroke' />
          <circle data-spread-handle='' cx={returnTo.x} cy={-returnTo.y} r={5 * unit}
            fill='var(--color-bgColor)' strokeWidth={2} vectorEffect='non-scaling-stroke' pointerEvents='all' className='cursor-grab'>
            <title>Drag to change the opening</title>
          </circle>
        </>;
      })()}
    </g>;
  }
  const input = (event: ChangeEvent<HTMLInputElement>, setter: (value: number) => void, min: number, max: number) => {
    const value = event.currentTarget.valueAsNumber;
    if (value >= min && value <= max) setter(value);
  };
  const currentOutline = notice && fixture.pieces.find(({ pieceId }) => pieceId === notice.pieceId)?.contours[0].vertices;
  const noticeStart = notice && currentOutline?.findIndex(({ pointMm }) => distance(pointMm, notice.outline[0]!) < 1e-5);
  const savedNotice = currentOutline && notice && noticeStart !== undefined && noticeStart >= 0 &&
    currentOutline.length === notice.outline.length && notice.outline.every((point, index) =>
      distance(point, currentOutline[(noticeStart + index) % currentOutline.length]!.pointMm) < 1e-5) ? notice.text : undefined;
  const fmt = (mm: number) => Number(mm.toFixed(2));
  const controls = mode && <div className='pointer-events-auto max-w-full border border-borderColor bg-bgColor px-2 py-1 text-micro'>
    {selection ? <form aria-label={`${commands.find(([id]) => id === mode)![1]} settings`} className='flex flex-wrap items-center gap-2'
      onSubmit={(event) => { event.preventDefault(); apply(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        const choosingSide = pickHold;
        if (escape() && !choosingSide) focusCanvas();
      }}>
      {mode === 'spread' && <>
        <label className='flex items-center gap-1'>Per slash (mm)
          <Input ref={spreadField} type='number' min={1} max={250} step='any' required
            value={openingInput.kind === 'each' ? openingInput.value : Number.isFinite(eachWidth) ? fmt(eachWidth) : ''}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setError('');
              setOpeningInput({ kind: 'each', value: event.currentTarget.value });
            }} className='w-20' />
        </label>
        {spreadCount > 1 && spreadCount <= 16 && <label className='flex items-center gap-1'>Total (mm)
          <Input type='number' min={spreadCount} max={250 * spreadCount} step='any' required
            value={openingInput.kind === 'total' ? openingInput.value : fmt(eachWidth * spreadCount)}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setError('');
              setOpeningInput({ kind: 'total', value: event.currentTarget.value });
            }} className='w-20' />
        </label>}
        {selection.even && <label className='flex items-center gap-1'>Slashes
          <Input type='number' min={1} max={16} required value={spreadEvenCount} className='w-14'
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setError('');
              setSpreadEvenCount(event.currentTarget.value);
            }} />
        </label>}
        <span>{opening === 'fan' ? 'Fan' : 'Parallel'}</span>
        {fold ? <span>Fold side stays</span> : <Button type='button' size='xs' variant='secondary' aria-pressed={pickHold}
          onClick={() => setPickHold((prior) => !prior)}>Choose fixed side</Button>}
      </>}
      {mode === 'gather' && <label className='flex items-center gap-1'>Ratio<Input type='number' min={1.01} max={4} step='any'
        required defaultValue={ratio} onChange={(event: ChangeEvent<HTMLInputElement>) => input(event, setRatio, 1.01, 4)} className='w-16' /></label>}
      {mode === 'pleat' && <>
        <label className='flex items-center gap-1'>Pleats<Input type='number' min={1} max={16} required defaultValue={count}
          onChange={(event: ChangeEvent<HTMLInputElement>) => input(event, setCount, 1, 16)} className='w-14' /></label>
        <label className='flex items-center gap-1'>Depth (mm)<Input type='number' min={5} max={150} step='any' required defaultValue={depth}
          onChange={(event: ChangeEvent<HTMLInputElement>) => input(event, setDepth, 5, 150)} className='w-16' /></label>
        <label className='flex items-center gap-1'>Type
          <select className='border border-borderColor bg-bgColor px-1' value={pleatStyle} onChange={(event) => setPleatStyle(event.currentTarget.value as PleatStyle)}>
            <option value='knife-right'>Knife right</option><option value='knife-left'>Knife left</option>
            <option value='box'>Box</option><option value='inverted'>Inverted</option>
          </select>
        </label>
      </>}
      {pickHold ? <span role='status'>Click the panel that stays in place.</span> : spec && <span role='status'>{mode === 'spread'
        ? `Fabric added ${fmt(area!)} cm²`
        : `${((measured! + spec.cutWidthMm * spec.count) / 10).toFixed(1)} cm open · ${(measured! / 10).toFixed(1)} cm ${mode === 'gather' ? 'gathered' : 'folded'}`}
      </span>}
      <Button type='submit' size='xs' variant='main' disabled={!result || pickHold}>{mode === 'spread' ? 'Spread' : 'Apply'}</Button>
      <Button type='button' size='xs' variant='underline' onClick={() => { const choosingSide = pickHold; if (escape() && !choosingSide) focusCanvas(); }}>Cancel</Button>
    </form> : mode === 'spread'
      ? <><span role='status'>{savedNotice ?? (first
        ? (placement === 'even' ? 'Click the edge that opens.' : anotherSlash ? 'Pick the opening point, then start the next slash.' : 'Pick the opening point to finish.')
        : (placement === 'even' ? 'Click the edge that stays.' : 'Pick the fixed point on a single-size piece before grading or editing the contour.'))}</span>
        {first && placement === 'draw' && staged.length < 15 &&
          <Button type='button' size='xs' className='ml-2' variant={anotherSlash ? 'main' : 'secondary'}
            aria-pressed={anotherSlash} onClick={() => setAnotherSlash((prior) => !prior)}>Add another slash</Button>}</>
      : first ? 'Start set. Click the end of the section, or double-click the start for the whole edge.'
        : 'Double-click the whole edge, or click where the section starts.'}
    {(error || invalid) && <p role='alert'>{error || invalid}</p>}
  </div>;
  return { mode, last, opening, placement, begin, back, enter, escape, setPlacement: changePlacement, setOpening: (next: Opening) => { setError(''); setOpening(next); }, move, pick, finish, doubleClick, controls, overlay,
    edgeHint: hover, clearHover: () => setHover(undefined) };
}

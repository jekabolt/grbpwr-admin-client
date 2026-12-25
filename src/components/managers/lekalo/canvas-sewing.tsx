import { useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Button, CheckIcon, InfoCircledIcon, Text } from 'ui';
import { hitTestAddPoint, type AddedPointHit } from './add-point-tool';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  previewShirtSeamSpan, previewShirtStitchingSide, resolveSide, seamSpansOverlap, type ShirtCustomSeam, type ShirtSeamSpan,
} from './sewing';
import { seamChains } from './seam-chain';
import { seamEdgeStops, seamMix, seamSpanBetweenPositions as walk } from './seam-span';
import { maxSpansPerSewingSide, proportionalSewingPlan, resolveProportionalSeam } from './multi-edge-sewing';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { hitTestNotchOutline, sectionAround, sewingSectionStops, validateNotchSection, type NotchDisplayOutline } from './notch-sections';

const options = [
  ['whole', 'Whole edge', 'Click near the start of each edge to sew them corner to corner. Use Extend to add adjacent edges.'],
  ['notches', 'Notch sections', 'Click one section on each side. Notches and corners set the section ends.'],
  ['free', 'Free', 'Click a start and end on each outline. Use Other way round for the longer path.'],
  ['ratio', 'Multi-edge (M:N)', 'Pick edges in sewing order on each side. Drag to select part of an edge. The two sides are matched in proportion to their lengths.'],
] as const;
export type CanvasSewMode = (typeof options)[number][0];
type Piece = ShirtFixture['pieces'][number];
export type Anchor = { piece: Piece; position: number };
type Chains = [ShirtSeamSpan[], ShirtSeamSpan[]];
const EPS = 1e-8;

export function SewIcon({ mode = 'whole' }: { mode?: CanvasSewMode }) {
  return <svg viewBox='0 0 20 20' width={18} height={18} fill='none' stroke='currentColor' strokeWidth='1.45' strokeLinecap='round' strokeLinejoin='round' aria-hidden>
    {mode === 'whole' ? <>
      <path d='M3.3 16.9 14.6 4.5a1.8 1.8 0 0 1 2.7 2.4L4.1 17.8c-.8.6-1.6-.1-.8-.9Z' />
      <path d='m14.1 7 1.4-1.5M2 9c3.4 6 6.7 5.3 9 2.5 2-2.5-2.9-2.1-1.2-5.3 1-1.8 3.4.3 5.5 1.4' />
    </> : mode === 'notches' ? <>
      <path d='M2 5h16M2 15h16M6 3v4m8-4v4M6 13v4m8-4v4M6 7l8 6M14 7l-8 6' />
    </> : mode === 'free' ? <>
      <path d='M13.5 4H7a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6.5' />
      <circle cx={16} cy={4} r={1.5} /><circle cx={4} cy={16} r={1.5} />
    </> : <path d='M2 10h16M6 6l-4 4 4 4m8-8 4 4-4 4' />}
  </svg>;
}

export function SewMenu({ mode, onMode, children }: { mode: CanvasSewMode; onMode: (mode: CanvasSewMode) => void; children?: ReactNode }) {
  const [help, setHelp] = useState(false);
  return <div className='space-y-2'>
    <div role='group' aria-label='Sew modes' className='space-y-1'>
      <div className='flex items-center gap-1 px-1'>
        <Text component='span' size='micro'>Sew</Text>
        <Button type='button' size='xs' variant='default' aria-label='Help for Sew' aria-expanded={help}
          className='grid! size-6 place-items-center p-0' onClick={() => setHelp((open) => !open)}>
          <InfoCircledIcon width={14} height={14} aria-hidden />
        </Button>
        <kbd className='ml-auto border border-borderColor px-1 text-micro'>W</kbd>
      </div>
      {options.map(([kind, label]) => (
        <Button key={kind} type='button' size='xs' variant={mode === kind ? 'main' : 'secondary'} aria-pressed={mode === kind}
          className='min-h-8 w-full normal-case! text-left!' onClick={() => onMode(kind)}>
          <span className='flex items-center gap-2'>
            <SewIcon mode={kind} /><span className='grow'>{label}</span>
            {mode === kind && <CheckIcon width={14} height={14} aria-hidden />}
          </span>
        </Button>
      ))}
      {help && <Text component='p' size='micro' className='px-1 pt-1'>{options.find(([kind]) => kind === mode)![2]}</Text>}
    </div>
    {children}
  </div>;
}

export function anchor(hit: AddedPointHit): Anchor {
  return { piece: hit.piece, position: (hit.index + hit.ratio) % hit.piece.contours[0].vertices.length };
}
function arc({ piece, position }: Anchor) {
  const vertices = piece.contours[0].vertices;
  const index = Math.floor(position);
  const a = vertices[index]!.normalizedArc;
  const b = vertices[index + 1]?.normalizedArc ?? 1;
  return a + (b - a) * (position - index);
}
function atArc(piece: Piece, fraction: number): Anchor {
  const normalized = ((fraction % 1) + 1) % 1;
  const vertices = piece.contours[0].vertices;
  const index = vertices.findLastIndex(({ normalizedArc }) => normalizedArc <= normalized);
  const from = vertices[index]!.normalizedArc;
  const to = vertices[index + 1]?.normalizedArc ?? 1;
  const raw = index + (normalized - from) / (to - from);
  return { piece, position: (Math.abs(raw - Math.round(raw)) < EPS ? Math.round(raw) : raw) % vertices.length };
}
function direction(from: Anchor, to: Anchor, longWay: boolean) {
  const forward = ((arc(to) - arc(from)) % 1 + 1) % 1;
  return (forward <= 0.5) !== longWay;
}
export function walkBetween(from: Anchor, to: Anchor, longWay = false) {
  if (from.piece.pieceId !== to.piece.pieceId || Math.abs(from.position - to.position) < EPS) return;
  const count = from.piece.contours[0].vertices.length;
  const forward = direction(from, to, longWay);
  const target = to.position + (forward ? (to.position < from.position ? count : 0) : (to.position > from.position ? -count : 0));
  return walk(from.piece, from.position, target);
}
function wholeEdge(hit: AddedPointHit) {
  const { piece } = hit;
  const vertices = piece.contours[0].vertices;
  const stops = seamEdgeStops(piece);
  const first = stops.findLast((i) => i <= hit.index) ?? stops.at(-1)!;
  const next = stops.find((i) => i > hit.index) ?? stops[0]!;
  const end = next < first ? next + vertices.length : next;
  const clicked = arc(anchor(hit)) + (hit.index < first ? 1 : 0);
  const middle = (vertices[first]!.normalizedArc + vertices[next]!.normalizedArc + (end >= vertices.length ? 1 : 0)) / 2;
  return clicked <= middle ? walk(piece, first, end)! : walk(piece, end, first)!;
}
function directedSamples(fixture: ShirtFixture, span: ShirtSeamSpan, proportional?: true) {
  const resolved = resolveSide(fixture, span);
  const projected = previewShirtStitchingSide(fixture, resolved, 'sewing', proportional) ?? resolved;
  return span.walkBackward ? [...projected.samples].reverse() : projected.samples;
}
function length(fixture: ShirtFixture, spans: readonly ShirtSeamSpan[]) {
  return spans.reduce((mm, span) => mm + (previewShirtSeamSpan(fixture, span, 'sewing')?.lengthMm ?? resolveSide(fixture, span).lengthMm), 0);
}
function swapped(span: ShirtSeamSpan): ShirtSeamSpan {
  return { ...span, walkBackward: span.walkBackward ? undefined : true };
}
const plot = (points: readonly ShirtPoint[]) => points.map(({ x, y }) => `${x},${-y}`).join(' ');
function arrow(samples: readonly ShirtPoint[], unit = 1) {
  const segments = samples.slice(1).map((b, i) => ({ a: samples[i]!, b,
    length: Math.hypot(b.x - samples[i]!.x, b.y - samples[i]!.y) }));
  let station = segments.reduce((sum, segment) => sum + segment.length, 0) * 0.6;
  for (const { a, b, length } of segments) {
    if (station > length || length < EPS) { station -= length; continue; }
    const tip = seamMix(a, b, station / length);
    const size = 8 * unit;
    const dx = (b.x - a.x) * size / length, dy = (b.y - a.y) * size / length;
    return [
      { x: tip.x - dx - dy * 0.5, y: tip.y - dy + dx * 0.5 },
      tip,
      { x: tip.x - dx + dy * 0.5, y: tip.y - dy - dx * 0.5 },
    ];
  }
  return [];
}
const near = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y) <= 0.1;
const mm = (value: number) => `${Number(value.toFixed(1))} mm`;

export function useCanvasSewing(
  fixture: ShirtFixture,
  onSave: (seam: ShirtCustomSeam) => void,
  notchOutline: NotchDisplayOutline,
  onReview: (seamId: string) => void,
) {
  const [mode, setMode] = useState<CanvasSewMode>();
  const notchStops = useMemo(() => new Map(mode === 'notches'
    ? fixture.pieces.map((piece) => [piece.pieceId, sewingSectionStops(fixture, piece)]) : []), [fixture, mode]);
  const [last, setLast] = useState<CanvasSewMode>('whole');
  const [extend, setExtend] = useState(false);
  const [chains, setChains] = useState<Chains>([[], []]);
  const [side, setSide] = useState<0 | 1>(0);
  const [start, setStart] = useState<Anchor>();
  const [hover, setHover] = useState<ShirtSeamSpan>();
  const [reversed, setReversed] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ id: string; label: string }>();
  const [previous, setPrevious] = useState<{ seam: ShirtCustomSeam; runs: Chains }>();
  const dragging = useRef<{ id: number; x: number; y: number; edge: AddedPointHit; root: HTMLDivElement } | undefined>(undefined);

  function release() {
    const drag = dragging.current;
    dragging.current = undefined;
    if (drag?.root.hasPointerCapture(drag.id)) drag.root.releasePointerCapture(drag.id);
  }
  function reset() {
    release();
    setExtend(false);
    setChains([[], []]); setSide(0); setStart(undefined); setHover(undefined); setError(''); setNotice(undefined); setReversed(false);
  }
  function begin(next?: CanvasSewMode) {
    reset(); setPrevious(undefined); setMode(next);
    if (next) setLast(next);
  }
  function escape() {
    if (!start && !chains[0].length && !chains[1].length && !dragging.current) return false;
    reset(); return true;
  }
  function back() {
    setError(''); setHover(undefined);
    if (start) { setStart(undefined); return; }
    if (side === 1 && !chains[1].length) { setSide(0); return; }
    setChains(side ? [chains[0], chains[1].slice(0, -1)] : [chains[0].slice(0, -1), chains[1]]);
  }
  function locate(event: PointerEvent<HTMLDivElement>, captured = false) {
    const pointer = {
      target: captured ? (document.elementFromPoint(event.clientX, event.clientY) ?? event.target) : event.target,
      currentTarget: event.currentTarget, clientX: event.clientX, clientY: event.clientY,
    };
    if (mode === 'ratio' || mode === 'notches') return hitTestNotchOutline(pointer, fixture, notchOutline, mode === 'ratio');
    return hitTestAddPoint(pointer, fixture, [], { corners: true });
  }
  function edgeAt(hit: AddedPointHit) {
    if (mode !== 'notches') return wholeEdge(hit);
    const section = sectionAround(notchStops.get(hit.piece.pieceId) ?? [], arc(anchor(hit)));
    if (!section) throw new Error('Choose a section with two separate ends.');
    const { before, after, wraps, forward } = section;
    const end = after.position + (wraps ? hit.piece.contours[0].vertices.length : 0);
    const span = forward ? walk(hit.piece, before.position, end) : walk(hit.piece, end, before.position);
    if (!span) throw new Error('Choose a notch section shorter than the whole outline.');
    validateNotchSection(fixture, span);
    return span;
  }
  function appendNeighbor(run: readonly ShirtSeamSpan[], span: ShirtSeamSpan) {
    if (!run.length) return [span];
    const resolved = resolveSide(fixture, span);
    if (run.some((entry) => seamSpansOverlap(resolveSide(fixture, entry), resolved)))
      throw new Error('This side already includes that span.');
    const first = directedSamples(fixture, run[0]!)[0]!;
    const last = directedSamples(fixture, run.at(-1)!).at(-1)!;
    const points = directedSamples(fixture, span);
    if (span.pieceId === run.at(-1)!.pieceId) {
      if (near(last, points[0]!)) return [...run, span];
      if (near(last, points.at(-1)!)) return [...run, swapped(span)];
    }
    if (span.pieceId === run[0]!.pieceId) {
      if (near(first, points.at(-1)!)) return [span, ...run];
      if (near(first, points[0]!)) return [swapped(span), ...run];
    }
    throw new Error('Pick an adjacent edge on the same piece.');
  }
  function save(runs: Chains, existing?: ShirtCustomSeam) {
    const [[a, ...aTail], [b, ...bTail]] = runs;
    if (!a || !b) throw new Error('Choose both sides of the seam.');
    const resolved = runs.map((run) => run.map((span) => resolveSide(fixture, span)));
    for (const seam of fixture.seams) {
      if (seam.id === existing?.id) continue;
      const saved = seamChains(seam);
      const overlaps = (other: number, own: number) => saved[other]!.some((closed) =>
        resolved[own]!.some((open) => seamSpansOverlap(open, closed)));
      if ((overlaps(0, 0) && overlaps(1, 1)) || (overlaps(0, 1) && overlaps(1, 0)))
        throw new Error('Those edges are already sewn together.');
    }
    const direction = existing?.direction ?? (reversed ? 'reversed' : 'same');
    const proportional = mode === 'ratio' ? true : undefined;
    const plan = proportional && proportionalSewingPlan(fixture, resolveProportionalSeam(fixture, runs, direction));
    const seam: ShirtCustomSeam = {
      id: existing?.id ?? crypto.randomUUID(),
      name: existing?.name ?? `Seam ${fixture.seams.length + 1}`,
      direction,
      stitchOn: 'sewing',
      notchSections: mode === 'notches' || existing?.notchSections ? true : undefined,
      proportional, plannedRatio: plan ? plan.ratio : undefined,
      a, b, aTail: aTail.length ? aTail : undefined, bTail: bTail.length ? bTail : undefined,
    };
    onSave(seam);
    reset();
    if (plan) setNotice({ id: seam.id, label: `Sewn ${runs[0].length} to ${runs[1].length}. Pick the next side A.` });
    if (mode === 'whole' || mode === 'notches') setPrevious({ seam, runs });
  }

  function freeEndpoint(target: Anchor, first: Anchor, longWay: boolean, hitScale: number) {
    if (side !== 1 || first.piece.pieceId !== target.piece.pieceId) return target;
    const desired = length(fixture, chains[0]);
    const forward = direction(first, target, longWay);
    const turn = forward ? 1 : -1;
    const delta = ((turn * (arc(target) - arc(first))) % 1 + 1) % 1;
    const band = 7 / Math.max(hitScale, 0.001) / first.piece.total;
    function measure(fraction: number) {
      const endpoint = atArc(first.piece, arc(first) + turn * fraction);
      if (direction(first, endpoint, longWay) !== forward) return;
      const span = walkBetween(first, endpoint, longWay);
      const measured = span && previewShirtSeamSpan(fixture, span, 'sewing');
      return measured && { endpoint, mm: measured.lengthMm };
    }
    const current = measure(delta);
    if (!current || Math.abs(current.mm - desired) > band * first.piece.total * 1.5) return target;
    let low = Math.max(0.0001, delta - band), high = Math.min(0.9999, delta + band);
    const before = measure(low), after = measure(high);
    if (!before || !after || desired < before.mm || desired > after.mm) return target;
    for (let i = 0; i < 17; i++) {
      const middle = (low + high) / 2;
      const snap = measure(middle);
      if (!snap) return target;
      if (Math.abs(snap.mm - desired) < 0.0001) return snap.endpoint;
      if (snap.mm < desired) low = middle;
      else high = middle;
    }
    return measure((low + high) / 2)?.endpoint ?? target;
  }
  function complete(hit: AddedPointHit, shift: boolean, scale: number) {
    try {
      if (mode === 'whole' || mode === 'notches') {
        const span = edgeAt(hit);
        if (!chains[0].length && shift && previous) {
          save([previous.runs[0], appendNeighbor(previous.runs[1], span)], previous.seam);
        } else if (!chains[0].length || shift) {
          setPrevious(undefined);
          setChains([appendNeighbor(chains[0], span), []]);
          setSide(1);
        } else {
          save([chains[0], [span]]);
        }
      } else if (mode === 'free') {
        if (!start) { setStart(anchor(hit)); setHover(undefined); return; }
        const target = freeEndpoint(anchor(hit), start, shift, scale);
        const span = walkBetween(start, target, shift);
        if (!span) throw new Error('Finish this side at a different point on the same piece.');
        resolveSide(fixture, span);
        if (side) save([chains[0], [span]]);
        else { setChains([[span], []]); setSide(1); setStart(undefined); }
      } else {
        extendRatio(wholeEdge(hit));
      }
      setError('');
      setHover(undefined);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  function extendRatio(span: ShirtSeamSpan) {
    const run = chains[side];
    if (run.length >= maxSpansPerSewingSide) throw new Error('Choose up to 16 edges per side.');
    const resolved = resolveSide(fixture, span);
    if (!previewShirtStitchingSide(fixture, resolved, 'sewing', true))
      throw new Error('This edge cannot be mapped to the sewing line.');
    if (chains.flat().some((entry) => seamSpansOverlap(resolveSide(fixture, entry), resolved)))
      throw new Error('This seam already includes that section.');
    setNotice(undefined);
    setHover(undefined);
    setChains(side ? [chains[0], [...run, span]] : [[...run, span], chains[1]]);
  }
  function reverseLastSpan() {
    const run = chains[side];
    if (!run.length) return;
    const next = [...run.slice(0, -1), swapped(run.at(-1)!)];
    setChains(side ? [chains[0], next] : [next, chains[1]]);
    setError('');
  }
  function enter() {
    if (mode !== 'ratio') return false;
    if (!chains[side].length) { setError('Pick a section first.'); return true; }
    try {
      if (side === 0) { setSide(1); setHover(undefined); }
      else save(chains);
      setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    return true;
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || event.metaKey || event.ctrlKey ||
        !(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]')) return false;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    const found = locate(event);
    if (!found) { setError('Click an edge of the pattern.'); return true; }
    if (mode === 'ratio') {
      dragging.current = { id: event.pointerId, x: event.clientX, y: event.clientY, edge: found.hit, root: event.currentTarget };
      event.currentTarget.setPointerCapture(event.pointerId);
    } else {
      const matrix = found.target.getScreenCTM();
      setExtend(false);
      complete(found.hit, event.shiftKey || extend, matrix ? Math.hypot(matrix.a, matrix.b) : 1);
    }
    return true;
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!mode) return false;
    const drag = dragging.current;
    const found = locate(event, Boolean(drag));
    try {
      if (!found || (mode === 'free' && !start)) setHover(undefined);
      else if (drag && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4)
        setHover(walkBetween(anchor(drag.edge), anchor(found.hit), event.shiftKey));
      else if (start) {
        const matrix = found.target.getScreenCTM();
        const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
        setHover(walkBetween(start, freeEndpoint(anchor(found.hit), start, event.shiftKey || extend, scale), event.shiftKey || extend));
      } else setHover(edgeAt(found.hit));
    } catch { setHover(undefined); }
    return true;
  }
  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const drag = dragging.current;
    if (!drag || drag.id !== event.pointerId) return false;
    const found = locate(event, true);
    release();
    if (cancelled) return true;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <= 4) {
      complete(drag.edge, false, 1); return true;
    }
    try {
      const span = found && walkBetween(anchor(drag.edge), anchor(found.hit), event.shiftKey);
      if (!span) throw new Error('Drag between two points on the same outline.');
      extendRatio(span); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    return true;
  }
  const { proportionalPlan, planError, totals } = useMemo(() => {
    if (mode !== 'ratio') return {};
    try {
      if (chains[0].length && chains[1].length) return {
        proportionalPlan: proportionalSewingPlan(fixture, resolveProportionalSeam(fixture, chains, reversed ? 'reversed' : 'same')),
      };
      return { totals: chains.map((run) => run.reduce((sum, span) => sum +
        (previewShirtStitchingSide(fixture, resolveSide(fixture, span), 'sewing', true)?.lengthMm ?? 0), 0)) };
    } catch (reason) { return { planError: reason instanceof Error ? reason.message : String(reason) }; }
  }, [chains, fixture, mode, reversed]);
  function overlay(pieceId: string, unit: number) {
    if (!mode) return null;
    const tail = mode === 'ratio' && reversed ? [...chains[1]].reverse() : chains[1];
    const lines = [
      ...chains[0].map((span, i) => ({ span, index: 0, order: i + 1 })),
      ...tail.map((span, i) => ({ span, index: 1, order: i + 1 })),
      ...(hover ? [{ span: hover, index: side, order: 0 }] : []),
    ].filter(({ span }) => span.pieceId === pieceId);
    const origin = start?.piece.pieceId === pieceId ? (() => {
      const vertices = start.piece.contours[0].vertices;
      const i = Math.floor(start.position);
      return seamMix(vertices[i]!.pointMm, vertices[(i + 1) % vertices.length]!.pointMm, start.position - i);
    })() : undefined;
    if (!lines.length && !origin) return null;
    return <g fill='none' pointerEvents='none' data-canvas-sew-preview={pieceId}>
      {lines.map(({ span, index, order }, i) => {
        let samples: readonly ShirtPoint[];
        try { samples = directedSamples(fixture, index === 1 && reversed ? swapped(span) : span, mode === 'ratio' ? true : undefined); }
        catch { return null; }
        const ink = index ? '#a84a1e' : 'var(--color-highlightColor)';
        const tag = index ? 'B' : 'A';
        const path = mode === 'ratio' && order ? pathOf(samples, false) : undefined;
        const label = path && pointAt(path, path.total * 0.26);
        return <g key={i} stroke={ink} data-sew-side={tag}>
          <polyline points={plot(samples)} strokeWidth={span === hover ? 2 : 3}
            vectorEffect='non-scaling-stroke' strokeDasharray={span === hover ? '5 3' : undefined} />
          <polyline points={plot(arrow(samples, mode === 'ratio' ? unit : 1))} strokeWidth={1.5} vectorEffect='non-scaling-stroke' />
          <circle cx={samples[0]!.x} cy={-samples[0]!.y} r={mode === 'ratio' ? 3.5 * unit : 4}
            fill='var(--color-bgColor)' vectorEffect='non-scaling-stroke' />
          {label && <text x={label.x} y={-label.y - unit * 7}
            textAnchor='middle' fill={ink} stroke='var(--color-bgColor)' strokeWidth={unit * 3}
            paintOrder='stroke' fontSize={unit * 10} fontWeight={600} data-sew-segment={tag + order}>{tag}{order}</text>}
          {mode === 'notches' && <circle data-sew-notch-end='' cx={samples.at(-1)!.x} cy={-samples.at(-1)!.y}
            r={4} fill='var(--color-bgColor)' vectorEffect='non-scaling-stroke' />}
        </g>;
      })}
      {proportionalPlan?.sections.slice(0, -1).flatMap(({ a, b }, index) => [a, b].map(([_, end], group) => {
        const next = proportionalPlan.sections[index + 1]![group ? 'b' : 'a'][0];
        const ticks = [end, ...(next.pieceId === end.pieceId && dist(end.pointMm, next.pointMm) <= 0.1 ? [] : [next])];
        return ticks.filter((station) => station.pieceId === pieceId).map(({ pointMm }, mark) =>
          <circle key={`${index}:${group}:${mark}`} data-sew-split=''
            cx={pointMm.x} cy={-pointMm.y} r={4 * unit} fill={group ? '#a84a1e' : 'var(--color-highlightColor)'}
            stroke='var(--color-bgColor)' strokeWidth={1.5} vectorEffect='non-scaling-stroke' />);
      }))}
      {origin && <circle cx={origin.x} cy={-origin.y} r={4} stroke='var(--color-highlightColor)' fill='var(--color-bgColor)' vectorEffect='non-scaling-stroke' />}
    </g>;
  }
  let a = 0, b = 0;
  try {
    if (mode === 'ratio') {
      [a, b] = proportionalPlan?.lengthsMm ?? [totals?.[0] ?? 0, totals?.[1] ?? 0];
    } else {
      a = length(fixture, chains[0]); b = length(fixture, chains[1]);
    }
    if (mode !== 'ratio' && hover && !chains[side].includes(hover)) {
      if (side) b += length(fixture, [hover]);
      else a += length(fixture, [hover]);
    }
  } catch { /* Invalid hover spans do not enter the length display. */ }
  const lastPicked = `${side ? 'B' : 'A'}${side && reversed ? 1 : chains[side].length}`;
  const savedNotice = notice && fixture.seams.some(({ id }) => id === notice.id) ? notice : undefined;
  const status = mode && <div className='pointer-events-auto flex max-w-full flex-wrap gap-2 border border-borderColor bg-bgColor px-2 py-1 text-micro'>
    {((mode === 'free' && start) || ((mode === 'whole' || mode === 'notches') && (chains[0].length || previous))) ?
      <Button type='button' size='xs' variant={extend ? 'main' : 'secondary'} aria-pressed={extend}
        onClick={() => setExtend((prior) => !prior)}>
        {mode === 'free' ? 'Other way round' : previous ? 'Extend last seam' : 'Extend side A'}
      </Button> : null}
    <span role={error || planError ? 'alert' : 'status'}>{error || planError || savedNotice?.label || (mode === 'ratio'
      ? `Pick side ${side ? 'B' : 'A'} in sewing order.`
      : mode === 'free' ? `Click the ${start ? 'end' : 'start'} of side ${side ? 'B' : 'A'}.`
        : mode === 'notches' ? `Click section ${side ? 'B' : 'A'} between notches or corners.`
          : `Click near the start of the ${side ? 'second' : 'first'} edge.`)}</span>
    {a > 0 && <span data-sew-length='A'>A {mm(a)}</span>}
    {b > 0 && <span data-sew-length='B'>B {mm(b)} · Difference {mm(Math.abs(b - a))}</span>}
    {proportionalPlan && <span data-sew-section-count>{proportionalPlan.sections.length} {proportionalPlan.sections.length === 1 ? 'section' : 'sections'}</span>}
    {mode === 'ratio' && chains[side].length > 0 &&
      <Button variant='underline' size='xs' onClick={reverseLastSpan}>Flip {lastPicked}</Button>}
    {mode === 'ratio' && (chains[side].length > 0 || side === 1) &&
      <Button variant='underline' size='xs' onClick={back}>{chains[side].length ? `Remove ${lastPicked}` : 'Back to side A'}</Button>}
    {side === 1 && (mode !== 'ratio' || chains[1].length > 0) &&
      <Button variant={reversed ? 'main' : 'secondary'} size='xs' aria-pressed={reversed}
        onClick={() => setReversed((value) => !value)}>Reverse B</Button>}
    {mode === 'ratio' && chains[side].length > 0 && <Button variant='main' size='xs' disabled={!!planError}
      aria-keyshortcuts='Enter' onClick={enter}>{side ? `Sew ${chains[0].length} to ${chains[1].length}` : 'Finish side A'}</Button>}
    {savedNotice && <Button variant='secondary' size='xs' onClick={() => { begin(); onReview(savedNotice.id); }}>Review seam</Button>}
  </div>;
  return { mode, last, begin, escape, back, enter, pick, move, finish, overlay, status,
    reverse: () => setReversed((value) => !value), clearHover: () => setHover(undefined) };
}

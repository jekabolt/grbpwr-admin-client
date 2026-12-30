import { pairedNotch } from './hand-pair';
import {
  exactMm,
  useTableWalk,
  WalkBar,
  WalkOverlay,
  walkContacts,
  type WalkState,
} from './contour-walk';
import './contour-walk.css';
import { DraftShape, DraftReview } from './contour-draft';
import { seamWithinTolerance, type Repair } from './contour-seams';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { bboxOf, dist, pathOf, pointAt } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSide } from './fixture';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { sewingPathStops } from './pair-sewing-paths';
import { CadTablePieceFeatureMarks } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import { ZoomControls } from 'components/shared/zoom-controls';
import { seamForNotchReview, shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import { signed } from './contour-review';
import type { EdgeLengthAnchor } from './edge-length';
import {
  fitPair,
  cutFor,
  type Change,
  type Adjustment,
  type Context,
  type Snapshot,
} from './contour-fit';
import { Fields } from './contour-controls';
import {
  Button,
  BackLink,
  ViewSwitch,
  Toolbar,
  Close,
  SectionHeader,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronDownIcon,
  EnterFullScreenIcon,
  ArrowRightIcon,
} from 'ui';

type Props = {
  fixture: ShirtFixture;
  change: Change;
  active: string;
  selected?: string;
  previous?: ShirtFixture;
  pin?: EdgeLengthAnchor;
  pinAt?: (anchor: EdgeLengthAnchor) => void;
  notchIndex?: number;
  focus?: boolean;
  walk?: WalkState;
  viewport?: { width: number; height: number };
};
const purple = 'var(--color-highlightColor)',
  ink = 'var(--color-textColor)',
  paper = 'var(--color-bgColor)';
const amount = (n: number) => Number(Math.abs(n).toFixed(2)) + ' mm';
const points = (line: readonly ShirtPoint[]) => line.map((p) => p.x + ',' + -p.y).join(' ');

export function seamLabel(name: string) {
  return name.replace(
    /^([LR]) (armhole|sleeve|shoulder|side)\b/i,
    (_, side: string, part: string) => (side.toUpperCase() === 'L' ? 'Left ' : 'Right ') + part,
  );
}
export function namedSeam(change: Change, name: (id: string) => string): Change {
  return {
    ...change,
    sideNames: change.sides.map((chain) =>
      [...new Set(chain.map((side) => name(side.pieceId)))].join(' + '),
    ),
  };
}

export function seamHeadline({ row, sideNames, check, restored }: Change) {
  if (restored) return 'Notch back in position';
  if (!row) return 'Check the stitch line';
  if (check.kind === 'pair') return 'Check notch pairing in Walk';
  if (check.kind === 'notch')
    return 'Notch ' + (check.index! + 1) + ' moved ' + amount(check.delta);
  if (check.kind === 'section') {
    const i = check.index!;
    const parts = !row.passes && row.notches?.sections;
    const label =
      parts && parts[i]
        ? (i === 0 ? 'Start' : 'Notch ' + i) +
          ' → ' +
          (i === parts.length - 1 ? 'end' : 'notch ' + (i + 1))
        : 'Section ' + (i + 1);
    const part = (row.notches?.sections ?? row.referenceSections)?.[i];
    if (!part) return label + ' changed by ' + amount(check.delta);
    const gap = part.differenceMm;
    return (
      label +
      ' · ' +
      sideNames[1] +
      ' ' +
      amount(gap) +
      (gap > 0 ? ' over target' : ' short of target')
    );
  }
  if (check.kind === 'ok') return 'Within tolerance';
  const gap = row.differenceMm;
  const ease = Math.abs(row.expectedB - row.a) > 0.01;
  const prefix = check.kind === 'prior' ? 'Existing · ' : '';
  if (check.kind === 'prior' && Math.abs(gap) < 0.005) return 'Lengths match · check sections';
  if (ease)
    return (
      prefix +
      (sideNames[1] ?? 'Second side') +
      ' is ' +
      amount(gap) +
      (gap > 0 ? ' over target' : ' short of target')
    );
  return prefix + (sideNames[gap > 0 ? 1 : 0] ?? 'One side') + ' is ' + amount(gap) + ' longer';
}

export function seamBrief(change: Change) {
  const { row, sideNames, check } = change;
  if (!row || check.kind === 'pair') return 'Check seam';
  if (check.kind === 'notch')
    return 'Notch ' + (check.index! + 1) + ' moved ' + amount(check.delta);
  if (check.kind === 'section') {
    const gap = (row.notches?.sections ?? row.referenceSections)?.[check.index!]?.differenceMm;
    return gap === undefined
      ? 'Check section ' + (check.index! + 1)
      : 'Section ' + (check.index! + 1) + ' · ' + amount(gap) + ' off target';
  }
  const gap = row.differenceMm;
  if (Math.abs(gap) < 0.005) return 'On target';
  if (Math.abs(row.expectedB - row.a) > 0.01)
    return sideNames[1] + ' ' + amount(gap) + (gap > 0 ? ' over' : ' short');
  return sideNames[gap > 0 ? 1 : 0] + ' ' + amount(gap) + ' longer';
}

function arrange({ fixture, change, focus, viewport }: Props) {
  const sides = change.row?.sides ?? change.sides;
  const items = sides.flatMap((chain, k) =>
    [...new Set(chain.map((s) => s.pieceId))].flatMap((id) => {
      const piece = fixture.pieces.find((p) => p.pieceId === id);
      if (!piece) return [];
      const material = piece.contours
        .filter((c) => c.role === 'cut-boundary' || c.role === 'hole')
        .map((c) => c.vertices.map((v) => v.pointMm));
      const outline = material[0] ?? piece.contours[0].vertices.map((v) => v.pointMm);
      const runs = chain.filter((s) => s.pieceId === id);
      const box = bboxOf([...(focus ? [] : outline), ...runs.flatMap((s) => s.samples)]);
      return [
        { id, k, outline, material, runs, box, w: box.maxX - box.minX, h: box.maxY - box.minY },
      ];
    }),
  );
  const width = Math.max(1, ...items.map((s) => s.w));
  const height = Math.max(1, ...items.map((s) => s.h));
  const count = Math.max(1, ...sides.map((_, k) => items.filter((s) => s.k === k).length));
  const unit = viewport
    ? Math.max(
        width / Math.max(60, viewport.width / 2 - 92),
        height / Math.max(60, viewport.height / count - 66),
      )
    : Math.max((width * 2.44) / 310, (height * 1.12 * count) / 132);
  const column = viewport ? (viewport.width * unit) / 2 : width * 1.22;
  const row = viewport ? (viewport.height * unit) / count : height * 1.12;
  const placed = items.map((s, i) => ({
    ...s,
    x:
      (s.k + 0.5) * column -
      s.box.minX -
      s.w / 2 +
      (focus && viewport ? (s.k ? -1 : 1) * Math.max(0, (column - s.w) / 2 - 56 * unit) : 0),
    y:
      (items.slice(0, i).filter((t) => t.k === s.k).length + 0.5) * row +
      s.box.maxY -
      s.h / 2 +
      ((count - items.filter((t) => t.k === s.k).length) * row) / 2,
  }));
  return { items: placed, unit, width: 2 * column, height: count * row };
}
function direction(run: ShirtSide, reverse: boolean) {
  const path = pathOf(run.samples, false);
  if (!path) return;
  const backward = !!run.walkBackward !== reverse;
  const p = pointAt(path, path.total * (backward ? 0.72 : 0.28));
  const next = pointAt(path, path.total * (backward ? 0.71 : 0.29));
  if (dist(p, next) < 1e-6) return;
  return { p, angle: (Math.atan2(p.y - next.y, next.x - p.x) * 180) / Math.PI };
}
// Mark the unmatched tail when the seam is walked from its recorded start.
// In multi-span assemblies there may be several end points, so skip the
// inferred landing there. A planned ease is already included in expectedB.
function tailOf(change: Change, k: number, run: ShirtSide) {
  const { row, check } = change;
  if (
    !row ||
    row.passes ||
    check.kind !== 'length' ||
    row.sides.some((chain) => chain.length !== 1)
  )
    return;
  const delta = row.differenceMm;
  if ((delta > 0 ? 1 : 0) !== k) return;
  const path = pathOf(run.samples, false);
  if (!path) return;
  const gap =
    Math.abs(delta) /
    (k === 0 && Math.abs(row.expectedB - row.a * row.ratio) < 0.001 ? row.ratio : 1);
  if (gap > path.total) return;
  const reverse = !!run.walkBackward !== (k === 1 && row.seam.direction === 'reversed');
  const at = reverse ? gap : path.total - gap;
  const q = pointAt(path, at);
  const end = pointAt(path, reverse ? 0 : path.total);
  const tail = path.pts.filter((_, i) => (reverse ? path.cum[i]! < at : path.cum[i]! > at));
  return { end, tail: reverse ? [...tail, q] : [q, ...tail] };
}
// Walk the measured interval between matching marks on each side.
function changedSpan({ row, check }: Change, k: number, run: ShirtSide) {
  if (
    !row ||
    row.passes ||
    check.kind !== 'section' ||
    check.index === undefined ||
    row.sides[k]?.length !== 1
  )
    return;
  const parts = row.notches?.sections ?? row.referenceSections;
  const part = parts?.[check.index];
  if (!parts || !part) return;
  const key = k === 0 ? 'a' : 'b';
  const path = pathOf(run.samples, false);
  if (!path || Math.abs(path.total - row[key]) > 0.1) return;
  const start = parts.slice(0, check.index).reduce((sum, p) => sum + p[key], 0);
  const end = start + part[key];
  const reverse = !!run.walkBackward !== (k === 1 && row.seam.direction === 'reversed');
  const [a, b] = reverse ? [path.total - end, path.total - start] : [start, end];
  return [
    pointAt(path, a),
    ...path.pts.filter((_, i) => path.cum[i]! > a && path.cum[i]! < b),
    pointAt(path, b),
  ];
}
function pairedMarks({ fixture, change, notchIndex }: Props) {
  const row = change.row;
  if (
    !row ||
    notchIndex === undefined ||
    row.passes ||
    row.sides.some((chain) => chain.length !== 1)
  )
    return;
  const plan = pairShirtPatternSeam(fixture, seamForNotchReview(row.seam), Math.max(row.a, row.b));
  if (plan.status !== 'matched') return;
  const stop = plan.pairs[sewingPathStops(plan.pairs)[notchIndex + 1]!];
  if (stop?.notch) return [stop.a, stop.b];
}
function pinPoint(run: ShirtSide, reverse: boolean, anchor: EdgeLengthAnchor) {
  const path = pathOf(run.samples, false);
  if (!path) return;
  const fromEnd = !!run.walkBackward !== reverse;
  return pointAt(
    path,
    anchor === 'center' ? path.total / 2 : (anchor === 'start') !== fromEnd ? 0 : path.total,
  );
}
function PairShapes(props: Props & { large?: boolean }) {
  const { active, large, change } = props;
  const { items, width, height, unit } = arrange(props);
  const marks = props.walk?.plan ? undefined : pairedMarks(props);
  const contacts = props.walk?.plan
    ? walkContacts(props.walk.plan, props.walk.progress).map((mark, k) => {
        const place = mark && items.find((item) => item.k === k && item.id === mark.run.pieceId);
        return place && mark ? { x: mark.at.x + place.x, y: place.y - mark.at.y } : undefined;
      })
    : [];
  const highlighted = props.selected ?? active;
  const { check } = change;
  return (
    <svg
      data-pair-shapes=''
      className={large ? 'h-full w-full' : 'h-36 w-full'}
      viewBox={
        props.viewport
          ? [0, 0, width, height].join(' ')
          : [-unit * 6, -unit * 6, width + unit * 12, height + unit * 12].join(' ')
      }
      role='img'
      aria-label={change.sideNames.join(' and ') + ', highlighted sewing edges'}
    >
      {items.map(({ id, k, outline, material, runs, x, y, box }) => {
        const previous = props.previous?.pieces.find((p) => p.pieceId === id)?.contours[0].vertices;
        const features = shirtConstructionFeatures(props.fixture, id);
        const stitch = shirtStitchingContour(props.fixture, id);
        const color = props.walk && props.walk.accent !== k ? ink : purple;
        const mark = props.walk?.plan
          ? undefined
          : marks?.[k]?.pointMm ?? (id === active ? check.at : check.peer);
        const inward = mark && mark.x > (box.minX + box.maxX) / 2;
        return (
          <svg
            key={k + id}
            x={(k * width) / 2}
            width={width / 2}
            height={height}
            viewBox={[(k * width) / 2, 0, width / 2, height].join(' ')}
            overflow={props.focus ? 'hidden' : 'visible'}
          >
            <g transform={'translate(' + x + ' ' + y + ')'}>
              {previous && (
                <polygon
                  points={points(previous.map((v) => v.pointMm))}
                  stroke={ink}
                  strokeDasharray='4 4'
                  strokeOpacity={0.65}
                  fill='none'
                  vectorEffect='non-scaling-stroke'
                />
              )}
              <path
                data-pair-outline={id}
                fillRule='evenodd'
                d={(material.length ? material : [outline])
                  .map((ring) => 'M ' + points(ring) + ' Z')
                  .join(' ')}
                fill={
                  large
                    ? 'var(--color-pageBg)'
                    : id === highlighted
                      ? 'var(--color-highlightColor)'
                      : 'var(--color-labelColor)'
                }
                fillOpacity={large ? 0.78 : id === highlighted ? 0.08 : 0.06}
                stroke={large ? color : 'var(--color-labelColor)'}
                strokeWidth={large ? 1 : 1.1}
                vectorEffect='non-scaling-stroke'
              />
              {features && (
                <g data-pair-features={id}>
                  <CadTablePieceFeatureMarks
                    features={features}
                    materialRings={material}
                    unit={large ? unit : unit * 0.55}
                    hiddenLayers={new Set(['pieceLabel', 'materialLabel'])}
                    // The transparent edge owns the tap target on this read-only layer.
                    notchDisplay={{ showAllowance: true, resolveId: () => '', onSelect: () => {} }}
                  />
                </g>
              )}
              {stitch && (
                <polygon
                  points={points(stitch)}
                  fill='none'
                  stroke='var(--color-labelColor)'
                  strokeOpacity={0.6}
                  strokeDasharray='4 3'
                  vectorEffect='non-scaling-stroke'
                />
              )}
              {runs.map((run, i) => {
                const gap = tailOf(change, k, run);
                const span = changedSpan(change, k, run);
                const reverse = k === 1 && change.row?.seam.direction === 'reversed';
                const arrow = direction(run, reverse);
                const pin =
                  props.pin && id === props.selected
                    ? pinPoint(run, reverse, props.pin)
                    : undefined;
                return (
                  <g key={i}>
                    <polyline
                      data-pair-edge={id}
                      points={points(run.samples)}
                      stroke={color}
                      strokeWidth={large ? 1.75 : 2}
                      strokeLinecap='round'
                      strokeLinejoin='round'
                      vectorEffect='non-scaling-stroke'
                      fill='none'
                    />
                    {span && (
                      <polyline
                        data-pair-section=''
                        points={points(span)}
                        stroke={large ? color : ink}
                        strokeWidth={large ? 2.25 : 3}
                        strokeLinecap='round'
                        strokeLinejoin='round'
                        fill='none'
                        vectorEffect='non-scaling-stroke'
                      />
                    )}
                    {gap && (
                      <g data-pair-excess=''>
                        <circle
                          cx={gap.end.x}
                          cy={-gap.end.y}
                          r={unit * (large ? 12 : 7)}
                          fill={paper}
                          fillOpacity={0.65}
                          stroke={ink}
                          strokeWidth={1.4}
                          vectorEffect='non-scaling-stroke'
                        />
                        <polyline
                          points={points(gap.tail)}
                          stroke={ink}
                          strokeWidth={large ? 2.5 : 3}
                          strokeLinecap='round'
                          fill='none'
                          vectorEffect='non-scaling-stroke'
                        />
                      </g>
                    )}
                    {pin && (
                      <g data-pair-pin='' transform={'translate(' + pin.x + ' ' + -pin.y + ')'}>
                        <circle r={unit * 10} fill={paper} stroke={ink} strokeWidth={unit * 1.5} />
                        <path
                          d='M-5 0H5M0 -5V5'
                          stroke={ink}
                          strokeWidth={1.6}
                          transform={'scale(' + unit + ')'}
                        />
                      </g>
                    )}
                    {arrow && (
                      <path
                        d='M-4 -4L2 0L-4 4'
                        transform={
                          'translate(' +
                          arrow.p.x +
                          ' ' +
                          -arrow.p.y +
                          ') rotate(' +
                          arrow.angle +
                          ') scale(' +
                          unit +
                          ')'
                        }
                        fill='none'
                        stroke={color}
                        strokeWidth={1.35}
                        vectorEffect='non-scaling-stroke'
                      />
                    )}
                  </g>
                );
              })}
              {props.walk?.plan && (
                <WalkOverlay
                  plan={props.walk.plan}
                  progress={props.walk.progress}
                  side={k}
                  id={id}
                  unit={unit}
                  color={color}
                />
              )}
              {mark && (
                <g data-pair-mark=''>
                  <circle
                    cx={mark.x}
                    cy={-mark.y}
                    r={unit * 5}
                    fill={ink}
                    stroke={paper}
                    strokeWidth={unit * 1.5}
                  />
                  <text
                    x={mark.x + (inward ? -1 : 1) * unit * 9}
                    textAnchor={inward ? 'end' : 'start'}
                    y={-mark.y - unit * 6}
                    fontSize={unit * 12}
                    stroke={paper}
                    strokeWidth={unit * 4}
                    paintOrder='stroke'
                    fill={ink}
                  >
                    Notch {(props.notchIndex ?? check.index!) + 1}
                    {large && marks?.[k] ? ' · ' + amount(marks[k]!.arcMm) : ''}
                  </text>
                </g>
              )}
              {large &&
                runs.map((run, i) => (
                  <polyline
                    key={'hit' + i}
                    data-select-piece={id}
                    points={points(run.samples)}
                    stroke='transparent'
                    strokeWidth={44}
                    vectorEffect='non-scaling-stroke'
                    fill='none'
                    className='pointer-events-auto cursor-pointer'
                  />
                ))}
              {large &&
                props.pin &&
                props.selected === id &&
                runs.length === 1 &&
                (['start', 'end'] as const).map((end) => {
                  const reverse = k === 1 && change.row?.seam.direction === 'reversed';
                  const p = pinPoint(runs[0]!, reverse, end);
                  if (!p) return null;
                  return (
                    <circle
                      key={end}
                      data-pin-end={end}
                      data-pin-piece={id}
                      cx={p.x}
                      cy={-p.y}
                      r={22 * unit}
                      fill='transparent'
                      className='pointer-events-auto cursor-pointer'
                    />
                  );
                })}
              {id === active && check.target && (
                <circle
                  cx={check.target.x}
                  cy={-check.target.y}
                  r={unit * 4}
                  fill={paper}
                  stroke={purple}
                  strokeWidth={unit * 1.5}
                />
              )}
            </g>
          </svg>
        );
      })}
      {contacts[0] && contacts[1] && (
        <line
          data-walk-pair=''
          x1={contacts[0].x}
          y1={contacts[0].y}
          x2={contacts[1].x}
          y2={contacts[1].y}
          stroke='var(--color-labelColor)'
          strokeDasharray='3 5'
          strokeOpacity={0.65}
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
    </svg>
  );
}

function Labels({ change, active }: Props) {
  return (
    <div className='grid w-full grid-cols-2 text-center'>
      {change.sideNames.map((name, i) => (
        <div key={i} className='min-w-0 px-1'>
          <span
            className={
              'block truncate ' +
              (change.sides[i]?.some((s) => s.pieceId === active) ? 'text-highlightColor' : '')
            }
          >
            {name}
          </span>
          {change.after && (
            <span className='text-control tabular-nums text-labelColor'>
              {amount(change.after[i]!)}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function PairPreview(props: Props & { expand: () => void }) {
  return (
    <div data-seam-comparison='' className='px-1'>
      <div className='pb-1 text-center text-small'>{seamHeadline(props.change)}</div>
      <Button
        variant='surface'
        type='button'
        className='block w-full border-y border-borderColor bg-bgColor py-2 hover:bg-pageBg'
        aria-label='Compare on table'
        onClick={props.expand}
      >
        <PairShapes {...props} />
        <Labels {...props} />
        <span className='mt-2 flex min-h-11 items-center justify-center gap-2 text-highlightColor'>
          <EnterFullScreenIcon />
          compare on table
        </span>
      </Button>
    </div>
  );
}

const fit = { x: 0, y: 0, zoom: 1 };
function PairCanvas(props: Props & { select: (id: string) => void }) {
  const tap = useRef<{ id: string; x: number; y: number; pin?: EdgeLengthAnchor } | undefined>(
    undefined,
  );
  const area = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(fit);
  const [viewport, setViewport] = useState<Props['viewport']>();
  const contacts = useRef(new Map<number, ShirtPoint>());
  useLayoutEffect(() => {
    let previous: Props['viewport'];
    function interrupt() {
      contacts.current.clear();
      tap.current = undefined;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (!entry?.contentRect.width || !entry.contentRect.height) return;
      const { width, height } = entry.contentRect;
      const prior = previous;
      if (prior && (width !== prior.width || height !== prior.height)) {
        interrupt();
        setView((v) => ({
          ...v,
          x: (v.x * width) / prior.width,
          y: (v.y * height) / prior.height,
        }));
      }
      previous = { width, height };
      setViewport(previous);
    });
    observer.observe(area.current!);
    window.addEventListener('blur', interrupt);
    return () => {
      observer.disconnect();
      window.removeEventListener('blur', interrupt);
    };
  }, []);
  function update(factor: number, p: ShirtPoint, dx = 0, dy = 0) {
    const box = area.current!.getBoundingClientRect();
    setView((last) => {
      const zoom = Math.max(1, Math.min(14, last.zoom * factor));
      const scale = zoom / last.zoom;
      const clamp = (n: number, size: number) =>
        Math.min((size * (zoom - 1)) / 2, Math.max((-size * (zoom - 1)) / 2, n));
      return {
        zoom,
        x: clamp((last.x + dx) * scale + (p.x - box.x - box.width / 2) * (1 - scale), box.width),
        y: clamp((last.y + dy) * scale + (p.y - box.y - box.height / 2) * (1 - scale), box.height),
      };
    });
  }
  function move(e: PointerEvent) {
    const old = contacts.current.get(e.pointerId);
    if (!old) return;
    const p = { x: e.clientX, y: e.clientY };
    contacts.current.set(e.pointerId, p);
    // A pan can finish exactly on the same edge on which it began.
    if (tap.current && dist(tap.current, p) >= 6) tap.current = undefined;
    if (contacts.current.size > 2) return;
    const peer = [...contacts.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
    if (peer) update(dist(peer, p) / (dist(peer, old) || 1), peer);
    else update(1, p, p.x - old.x, p.y - old.y);
  }
  useEffect(() => {
    const el = area.current!;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      e.stopPropagation();
      update(Math.exp(-e.deltaY * 0.002), { x: e.clientX, y: e.clientY });
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  return (
    <div className='relative min-h-0 flex-1'>
      <div
        ref={area}
        className='pair-drawing absolute inset-0 cursor-grab touch-none overflow-hidden active:cursor-grabbing'
        onPointerDown={(e) => {
          const target = e.target as Element;
          const id =
            target.getAttribute('data-select-piece') || target.getAttribute('data-pin-piece');
          const end = target.getAttribute('data-pin-end');
          const pin = end === 'start' || end === 'end' ? end : undefined;
          tap.current =
            contacts.current.size === 0 && id ? { id, pin, x: e.clientX, y: e.clientY } : undefined;
          e.currentTarget.setPointerCapture(e.pointerId);
          contacts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={move}
        onPointerUp={(e) => {
          if (!contacts.current.delete(e.pointerId)) return;
          const start = tap.current;
          tap.current = undefined;
          if (start && Math.hypot(start.x - e.clientX, start.y - e.clientY) < 6) {
            if (start.pin) props.pinAt?.(start.pin);
            else props.select(start.id);
          }
        }}
        onPointerCancel={(e) => {
          contacts.current.delete(e.pointerId);
          tap.current = undefined;
        }}
        onLostPointerCapture={(e) => {
          if (contacts.current.delete(e.pointerId)) tap.current = undefined;
        }}
      >
        <div
          className='pointer-events-none h-full w-full'
          style={{
            transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.zoom + ')',
          }}
        >
          <PairShapes {...props} viewport={viewport} large />
        </div>
      </div>
      <div className='pair-zoom absolute bottom-2 left-2 flex bg-bgColor'>
        <ZoomControls
          canZoomOut={view.zoom > 1}
          canZoomIn={view.zoom < 14}
          onZoomOut={() =>
            setView((v) =>
              v.zoom <= 1.5 ? fit : { x: v.x / 1.5, y: v.y / 1.5, zoom: v.zoom / 1.5 },
            )
          }
          onZoomIn={() => setView((v) => ({ ...v, zoom: Math.min(14, v.zoom * 1.5) }))}
        >
          <Button
            variant='secondary'
            size='sm'
            aria-label='Fit both pieces'
            onClick={() => setView(fit)}
          >
            {Math.round(view.zoom * 100)}%
          </Button>
        </ZoomControls>
      </div>
    </div>
  );
}

export function PairTable(
  props: Props &
    Context & {
      close: () => void;
      edit: (id: string, save: boolean) => void;
      pieces: { id: string; label: string }[];
      projectName: string;
      originalChange: string;
      editedPoint?: string;
      originalRepair?: Repair;
      initial: Snapshot;
      touch: boolean;
      save: (changes: Adjustment[]) => void;
      together?: (
        changes: Adjustment[],
        change: Change,
        pair?: import('./contour-session').HandPair,
      ) => void;
      inDesk?: boolean;
      escape: { current: (() => void) | undefined };
    },
) {
  const { active, initial, touch } = props;
  const [progress, setProgress] = useState<number>();
  const [chosenFocus, setFocus] = useState<boolean>();
  const [sheetView, setSheetView] = useState<'draft' | 'links'>();
  const review = !!sheetView;
  const links = sheetView === 'links';
  const sheet = useRef<HTMLDivElement>(null);
  const keypadHost = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!review) return;
    const opener = document.activeElement;
    sheet.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [review]);
  const [history, setHistory] = useState<Adjustment[]>([]);
  const [seam, setSeam] = useState(props.change.id);
  const [selected, setSelected] = useState<string>();
  const [previousSeam, setPreviousSeam] = useState<string>();
  const [switchTo, setSwitchTo] = useState<string>();
  const [acceptGap, setAcceptGap] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [mode, setMode] = useState<'manual' | 'auto'>();
  const [distance, setDistance] = useState('');
  const [anchor, setAnchor] = useState<EdgeLengthAnchor>('start');
  const [right, setRight] = useState(false);
  const [pad, setPad] = useState<number>();
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const last = history.at(-1);
  const snapshot = last ?? initial;
  const fixture = snapshot.plan.candidate;
  const seams = snapshot.review.seams;
  const change = seams.find((s) => s.id === seam) ?? seams[0]!;
  const index = seams.indexOf(change);
  const all = [...new Set(change.sides.flat().map((s) => s.pieceId))].filter((id) =>
    props.pieces.some((p) => p.id === id),
  );
  const peers = all.filter((id) => id !== active);
  const name = (id: string) =>
    props.pieces.find((p) => p.id === id)?.label ??
    fixture.pieceDisplayNames.get(id) ??
    change.sideNames[change.sides.findIndex((chain) => chain.some((s) => s.pieceId === id))] ??
    id;
  const piece = selected && all.includes(selected) ? selected : peers[0] ?? all[0];
  const notch = change.check.kind === 'notch';
  const row = change.row;
  const canAdjust =
    !!piece &&
    !!row &&
    !row.passes &&
    !row.notches?.message &&
    (notch || !!cutFor(fixture, change, piece));
  const auto =
    canAdjust &&
    (notch ||
      (!!row &&
        Math.abs(row.differenceMm) >= 0.02 &&
        !row.seam.sideATail?.length &&
        !row.seam.sideBTail?.length));
  const affected = seams
    .filter((s) => s.id !== change.id)
    .sort(
      (a, b) =>
        Number(b.id === previousSeam) - Number(a.id === previousSeam) ||
        Number(seamWithinTolerance(a, snapshot.review.tolerance)) -
          Number(seamWithinTolerance(b, snapshot.review.tolerance)),
    );
  const issues = seams.filter((s) => !seamWithinTolerance(s, snapshot.review.tolerance));
  const unresolved = issues[0];
  const risk =
    !!unresolved ||
    snapshot.review.notices.some((n) => n.status === 'Not measured' || n.status === 'Removed');
  useLayoutEffect(() => {
    setAcceptGap(false);
  }, [sheetView, snapshot.plan]);

  const amountMm = Number(distance.replace(',', '.'));
  // Only previewed adjustments belong to the snapshot saved by Apply all.
  const pendingAdjustment = !!mode && distance.trim() !== '' && amountMm !== 0;
  const pendingHint = 'Preview or cancel the adjustment on ' + (piece ? name(piece) : 'this piece');
  function keepAdjustment() {
    if (!pendingAdjustment) return false;
    setSheetView(undefined);
    setPad(undefined);
    setError(pendingHint);
    return true;
  }
  function reset() {
    setSheetView(undefined);
    setMode(undefined);
    setError('');
    setDistance('');
    setPad(undefined);
    setSwitchTo(undefined);
    setLeaving(false);
  }
  function back(cancelManual = false) {
    if (working) return;
    if (review) {
      if (acceptGap) {
        setAcceptGap(false);
        return;
      }
      setSheetView(undefined);
      return;
    }
    if (pad !== undefined) {
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
      setPad(undefined);
      return;
    }
    if (!cancelManual && keepAdjustment()) return;
    if (mode || switchTo || leaving || error) {
      reset();
      return;
    }
    if (last) setLeaving(true);
    else props.close();
  }
  function undo() {
    if (working || !last) return;
    reset();
    setProgress(undefined);
    setSeam(last.seamId);
    setSelected(last.step.pieceId);
    setHistory(history.slice(0, -1));
  }
  useLayoutEffect(() => {
    props.escape.current = () => back(true);
    return () => {
      props.escape.current = undefined;
    };
  });
  function select(id: string) {
    if (!all.includes(id) || working || leaving || switchTo) return;
    if (mode && piece === id) return;
    if (keepAdjustment()) return;
    reset();
    setSelected(id);
    setMode('manual');
  }
  function navigate(id: string, pieceId?: string) {
    if (working || keepAdjustment()) return;
    reset();
    setProgress(undefined);
    if (id !== change.id) setPreviousSeam(change.id);
    setSeam(id);
    setSelected(pieceId);
    setAnchor('start');
  }
  function preview(automatic: boolean) {
    if (!piece || working) return;
    setWorking(true);
    setPad(undefined);
    setError('');
    window.setTimeout(() => {
      try {
        const result = fitPair(
          props,
          snapshot,
          change,
          piece,
          anchor,
          automatic ? undefined : amountMm,
        );
        setProgress(undefined);
        setHistory([...history, result]);
        reset();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setWorking(false);
      }
    }, 0);
  }
  const notchFix = history
    .slice()
    .reverse()
    .find((s) => s.seamId === change.id && 'repair' in s.step);
  const matched = notchFix && 'repair' in notchFix.step ? notchFix.step.repair.index : undefined;
  const accent = Math.max(
    0,
    change.sides.findIndex((chain) => chain.some((s) => s.pieceId === (piece ?? active))),
  );
  const targetLength = row ? (accent ? row.b : row.a) + amountMm : undefined;
  const invalidLength = !notch && targetLength !== undefined && targetLength <= 0;
  const walk: WalkState = { ...useTableWalk(fixture, change, progress), step: setProgress, accent };
  const names = change.sides.map(
    (chain, i) =>
      [...new Set(chain.map((s) => name(s.pieceId)))].join(' + ') ||
      change.sideNames[i] ||
      'Side ' + (i + 1),
  );
  const focus =
    chosenFocus ??
    change.sides.some((chain) =>
      chain.some((run) => {
        const cut = fixture.pieces.find((p) => p.pieceId === run.pieceId)?.contours[0];
        if (!cut || !run.samples.length) return false;
        const edge = bboxOf(run.samples),
          pieceBox = bboxOf(cut.vertices.map((v) => v.pointMm));
        return (
          Math.max(edge.maxX - edge.minX, edge.maxY - edge.minY) <
          0.7 * Math.max(pieceBox.maxX - pieceBox.minX, pieceBox.maxY - pieceBox.minY)
        );
      }),
    );
  const display = {
    change,
    active,
    fixture,
    walk,
    focus,
    notchIndex: notch ? change.check.index : matched,
  };
  const changedIds = snapshot.review.changedIds;
  const here = last?.seamId === change.id ? last : undefined;
  const shift = row ? (accent === 0 ? row.differenceMm / row.ratio : -row.differenceMm) : 0;
  const operation = notch ? 'notch' : shift < 0 ? 'trim' : 'extension';
  const section = /^([LR]) armhole (\d+)$/i.exec(change.name);
  const front = section && names.some((n) => /^(left |right )?front$/i.test(n));
  const roles = names.map((n) =>
    !section
      ? ''
      : /^(left |right )?sleeve$/i.test(n)
        ? 'Sleeve cap'
        : /^(left |right )?(front|back)$/i.test(n)
          ? 'Armhole'
          : '',
  );
  const targets = names.map((n, i) => roles[i] || n);
  function reviewReading(s: Change) {
    if (s.row && s.check.kind === 'ok' && !s.restored) {
      if (!seamWithinTolerance(s, snapshot.review.tolerance)) return 'Check individual passes';
      if (s.row.passes) return 'Passes within tolerance';
      const gap = Math.abs(s.row.differenceMm);
      return gap < 0.005 ? 'On target' : seamBrief(namedSeam(s, name));
    }
    return seamHeadline(namedSeam(s, name));
  }
  const renderSeam = (s: Change) => (
    <Button
      variant='surface'
      type='button'
      className='pair-line'
      data-open-seam={s.id}
      key={s.id}
      onClick={() => navigate(s.id)}
    >
      {links && (
        <span className='hidden shrink-0 gap-1 sm:flex' data-peer-outline=''>
          {s.sides.map((chain, i) => {
            const id = chain[0]?.pieceId;
            return id ? (
              <DraftShape
                key={i}
                id={id}
                original={fixture}
                fixture={fixture}
                edits={[]}
                focus={chain.filter((side) => side.pieceId === id).map((side) => side.samples)}
              />
            ) : null;
          })}
        </span>
      )}
      <span className='flex min-w-0 flex-col items-start'>
        <span className='flex items-center gap-1'>
          {links && previousSeam === s.id && 'Back to '}
          {seamLabel(s.name)} <ChevronRightIcon />
        </span>
        <span className='text-labelColor text-control'>
          {namedSeam(s, name).sideNames.join(' / ')}
        </span>
      </span>
      <span>
        {links && s.row && s.check.kind !== 'pair' && (
          <span className='block text-labelColor'>
            {s.check.kind === 'notch' ? 'Notch shift ' : 'Difference changed by '}
            {signed(s.check.delta)}
          </span>
        )}
        {reviewReading(s)}
      </span>
    </Button>
  );
  function applyAll() {
    if (keepAdjustment()) return;
    try {
      props.save(history);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSheetView(undefined);
    }
  }
  const addPair =
    props.together && walk.plan && !mode && !working && !pendingAdjustment
      ? () => {
          try {
            props.together!(history, change, pairedNotch(walk.plan!, walk.progress, change.id));
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }
      : undefined;
  return (
    <section
      data-pair-table=''
      aria-label='Compare sewing edges'
      aria-busy={working}
      className='pointer-events-auto absolute inset-0 z-10 flex flex-col bg-bgColor'
    >
      <div>
        <Toolbar layout='page' className='flex-nowrap min-h-0 px-2 py-1'>
          <BackLink disabled={working} aria-label='Back to contour' onClick={() => back()}>
            <span className='hidden sm:inline'>edit </span>contour
          </BackLink>
          <span className='pair-title truncate'>{props.projectName}</span>
          <span className='pair-crumb text-control uppercase'>Seam check</span>
          <div className='ml-auto flex items-center gap-1'>
            {seams.length > 1 && (
              <>
                <Button
                  size='sm'
                  aria-label='Previous seam'
                  className='grid min-w-8 place-items-center px-1'
                  disabled={working}
                  onClick={() => navigate(seams[(index + seams.length - 1) % seams.length]!.id)}
                >
                  <ChevronLeftIcon />
                </Button>
                <span className='whitespace-nowrap'>
                  {index + 1}/{seams.length}
                </span>
                <Button
                  size='sm'
                  aria-label='Next seam'
                  className='grid min-w-8 place-items-center px-1'
                  disabled={working}
                  onClick={() => navigate(seams[(index + 1) % seams.length]!.id)}
                >
                  <ChevronRightIcon />
                </Button>
              </>
            )}
            <Button
              size='sm'
              variant='surface'
              disabled={working}
              aria-label='Review draft'
              className='flex shrink-0 items-center gap-2 whitespace-nowrap'
              onClick={() => setSheetView('draft')}
            >
              <span>
                Draft · {changedIds.size}
                <span className='hidden sm:inline'>
                  {changedIds.size === 1 ? ' piece' : ' pieces'}
                </span>
              </span>
              <ChevronDownIcon />
            </Button>
          </div>
        </Toolbar>
      </div>
      <div className='pair-work'>
        <div className='pair-input' ref={keypadHost} />
        <div className='pair-board'>
          <div className='pair-strip'>
            <div>
              <small>
                {section
                  ? (section[1]?.toUpperCase() === 'L' ? 'Left' : 'Right') + ' armhole'
                  : row?.seam.stitchOn === 'cut'
                    ? 'Cut edge'
                    : 'Stitch line'}
              </small>
              <span data-pair-name=''>
                {front ? 'Front section' : section ? 'Section ' + section[2] : change.name}
              </span>
            </div>
            {addPair && (
              <Button
                type='button'
                variant='surface'
                size='xs'
                className='pair-landscape-notch text-highlightColor underline'
                aria-label='Notch both here'
                onClick={addPair}
              >
                notch both
              </Button>
            )}
            {affected.length > 0 && (
              <Button
                size='sm'
                variant='surface'
                className='ml-auto flex items-center gap-1 whitespace-nowrap'
                aria-label='Review affected seams'
                onClick={() => setSheetView('links')}
              >
                Linked seams · {affected.length} <ChevronDownIcon />
              </Button>
            )}
            <ViewSwitch
              quiet
              label='Drawing view'
              value={focus ? 'seam' : 'pieces'}
              options={[
                { value: 'pieces', label: 'Pieces' },
                { value: 'seam', label: 'Seam' },
              ]}
              onChange={(value) => setFocus(value === 'seam')}
              className='pair-views shrink-0 gap-1'
            />
          </div>
          <div className='pair-paper'>
            <div className='pair-captions'>
              {names.map((label, i) => (
                <div key={i}>
                  <span className={accent === i ? 'text-highlightColor' : ''}>
                    <i />
                    {label}
                  </span>
                  {roles[i] && <span className='text-labelColor'>{roles[i]}</span>}
                  {row && !row.passes ? (
                    <span>{exactMm(i === 0 ? row.a : row.b)}</span>
                  ) : (
                    change.after && <span>{exactMm(change.after[i]!)}</span>
                  )}
                </div>
              ))}
            </div>
            <PairCanvas
              key={change.id + String(focus)}
              {...display}
              select={select}
              selected={mode ? piece : undefined}
              pin={mode && !notch ? anchor : undefined}
              pinAt={(pin) => {
                if (!working) {
                  setAnchor(pin);
                  setError('');
                }
              }}
              previous={last ? (history.at(-2) ?? initial).plan.candidate : undefined}
            />
          </div>
          <WalkBar
            {...walk}
            onPair={addPair}
            change={change}
            tolerance={snapshot.review.tolerance}
            names={targets}
          />
        </div>
      </div>
      {review ? (
        <div className='pair-dock'>
          <div
            className='pair-review'
            data-draft-review={links ? undefined : changedIds.size}
            role='region'
            aria-label={links ? 'Linked seams' : 'Review draft'}
            tabIndex={-1}
            ref={sheet}
          >
            <SectionHeader
              className='items-center'
              title={
                <span className='uppercase text-control'>
                  {links
                    ? 'Linked seams · ' + affected.length
                    : 'Draft · ' +
                      changedIds.size +
                      (changedIds.size === 1 ? ' piece' : ' pieces') +
                      (issues.length
                        ? ' · Check ' + issues.length + ' seam' + (issues.length === 1 ? '' : 's')
                        : '')}
                </span>
              }
              action={
                <Close
                  className='text-textBaseSize'
                  aria-label={links ? 'Close linked seams' : 'Close draft'}
                  onClick={() => setSheetView(undefined)}
                />
              }
            />
            <div className='pair-sheet-body'>
              {links ? (
                <>
                  <div className='border-b border-borderColor py-stack text-labelColor'>
                    Linked to {seamLabel(change.name)}
                  </div>
                  {affected.map(renderSeam)}
                </>
              ) : (
                <DraftReview
                  original={props.original}
                  active={active}
                  originalChange={props.originalChange}
                  editedPoint={props.editedPoint}
                  originalRepair={props.originalRepair}
                  initialSeam={props.change}
                  history={history}
                  snapshot={snapshot}
                  name={name}
                  navigate={navigate}
                  renderSeam={renderSeam}
                />
              )}
            </div>
            {!links && pendingAdjustment && (
              <div role='status' className='py-1 text-labelColor'>
                {pendingHint}
              </div>
            )}
            {!links && !pendingAdjustment && risk && (acceptGap || !unresolved) && (
              <div className='px-1 py-stack' role='status'>
                {acceptGap
                  ? 'Apply despite the outstanding seam checks?'
                  : 'Some seams could not be checked.'}
              </div>
            )}
            <div className='pair-sheet-actions'>
              {!links && !acceptGap && props.together && all.length > 1 && (
                <Button
                  variant='secondary'
                  size='sm'
                  disabled={pendingAdjustment}
                  onClick={() => {
                    try {
                      props.together?.(history, change);
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >
                  Edit together
                </Button>
              )}
              {acceptGap ? (
                <Button variant='secondary' size='sm' onClick={() => setAcceptGap(false)}>
                  cancel
                </Button>
              ) : (
                <Button variant='secondary' size='sm' onClick={() => setSheetView(undefined)}>
                  back to seam
                </Button>
              )}
              {!links && (
                <Button
                  size='sm'
                  variant={risk && !props.inDesk ? 'secondary' : 'main'}
                  disabled={pendingAdjustment}
                  onClick={() =>
                    risk && !props.inDesk && !acceptGap ? setAcceptGap(true) : applyAll()
                  }
                >
                  {props.inDesk
                    ? 'keep in draft'
                    : risk
                      ? acceptGap
                        ? 'apply anyway'
                        : 'apply with warnings'
                      : 'apply all'}
                </Button>
              )}
              {!links && unresolved && !acceptGap && !pendingAdjustment && (
                <Button size='sm' variant='main' onClick={() => navigate(unresolved.id)}>
                  check seam
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {mode && piece && canAdjust && !error && (
            <div className='text-center py-1 text-labelColor'>
              {mode === 'manual'
                ? notch
                  ? (distance.startsWith('-')
                      ? 'Move notch toward start'
                      : 'Move notch toward end') +
                    ' · ' +
                    name(piece)
                  : (distance.startsWith('-') ? 'Shorten ' : 'Extend ') +
                    name(piece) +
                    (row && Number.isFinite(amountMm) && amountMm !== 0
                      ? invalidLength
                        ? ' · length must be above 0 mm'
                        : ' to ' + amount(targetLength!)
                      : ' · stitch length')
                : notch
                  ? 'Match notch ' + (change.check.index! + 1) + ' on ' + name(piece)
                  : 'Fit ' + name(piece) + ' to the planned seam length'}
            </div>
          )}
          {error && (
            <div role='alert' className='px-3 py-1 text-center text-error'>
              {error}
            </div>
          )}
        </>
      )}
      <div
        inert={review}
        className='pair-actions relative flex shrink-0 flex-wrap items-center justify-center gap-1 border-t border-borderColor px-2 py-2'
      >
        {leaving ? (
          <>
            <span>Discard {history.length} adjustments? The original edit stays open.</span>
            <Button variant='secondary' size='sm' onClick={reset}>
              stay
            </Button>
            <Button variant='secondary' size='sm' onClick={props.close}>
              discard adjustments
            </Button>
          </>
        ) : switchTo ? (
          <>
            <span className='max-w-60'>
              Edit {name(switchTo)}? Choose what to do with the change to {name(active)}.
            </span>
            <Button variant='secondary' size='sm' onClick={reset}>
              stay
            </Button>
            <Button variant='secondary' size='sm' onClick={() => props.edit(switchTo, false)}>
              discard &amp; switch
            </Button>
            <Button size='sm' variant='main' onClick={() => props.edit(switchTo, true)}>
              {props.inDesk ? 'Keep & switch' : 'apply & switch'}
            </Button>
          </>
        ) : mode && piece ? (
          <>
            <Button
              variant='secondary'
              size='sm'
              aria-label='Cancel adjustment'
              disabled={working}
              onClick={reset}
            >
              cancel
            </Button>
            {all.map((id) => (
              <Button
                key={id}
                variant={id === piece ? 'main' : 'secondary'}
                size='sm'
                aria-pressed={id === piece}
                disabled={working}
                onClick={() => {
                  if (id === piece || keepAdjustment()) return;
                  setSelected(id);
                  setError('');
                  setDistance('');
                  setPad(undefined);
                }}
              >
                <span className='max-w-36 truncate normal-case'>{name(id)}</span>
              </Button>
            ))}
            {!notch && (
              <Button
                variant='secondary'
                size='sm'
                aria-label='Change fixed end'
                disabled={working}
                onClick={() => {
                  setAnchor(anchor === 'start' ? 'end' : anchor === 'end' ? 'center' : 'start');
                  setError('');
                }}
              >
                pin {anchor}
              </Button>
            )}
            {auto && (
              <Button
                variant={mode === 'auto' ? 'main' : 'secondary'}
                size='sm'
                aria-pressed={mode === 'auto'}
                disabled={working}
                onClick={() => {
                  setMode(mode === 'manual' ? 'auto' : 'manual');
                  setPad(undefined);
                  setError('');
                }}
              >
                auto fit
              </Button>
            )}
            {mode === 'manual' && (
              <Fields
                keypadHost={keypadHost.current}
                touch={touch}
                items={[
                  {
                    label: 'mm',
                    description: notch ? 'Notch movement' : 'Change in stitch length',
                    value: distance,
                    invalid: invalidLength,
                    update: (t) => {
                      setDistance(t);
                      setError('');
                    },
                    disabled: working,
                  },
                ]}
                pad={pad}
                onPad={setPad}
                right={right}
                flip={() => setRight(!right)}
              />
            )}
            {mode === 'manual' && (
              <Button
                variant='secondary'
                size='sm'
                disabled={working}
                aria-label='Reverse adjustment'
                onClick={() =>
                  setDistance(distance.startsWith('-') ? distance.slice(1) : '-' + distance)
                }
              >
                {distance.startsWith('-')
                  ? notch
                    ? 'toward end'
                    : 'extend'
                  : notch
                    ? 'toward start'
                    : 'shorten'}
              </Button>
            )}
            <Button
              size='sm'
              variant='main'
              disabled={
                working ||
                (mode === 'manual'
                  ? invalidLength ||
                    !canAdjust ||
                    !Number.isFinite(amountMm) ||
                    Math.abs(amountMm) < 0.005
                  : !auto)
              }
              onClick={() => preview(mode === 'auto')}
            >
              {working ? 'checking' : 'preview'}
            </Button>
            {!canAdjust && <span>Check this edge in Walk</span>}
          </>
        ) : (
          <>
            <div className='pair-decision' data-pair-result=''>
              <small>
                {here
                  ? 'Preview · ' + name(here.step.pieceId)
                  : auto
                    ? change.check.kind === 'ok'
                      ? 'Optional adjustment'
                      : 'Suggested adjustment'
                    : 'Seam check'}
              </small>
              <span>
                {here
                  ? 'repair' in here.step
                    ? 'Notch ' + (here.step.repair.index + 1) + ' moved ' + signed(here.delta)
                    : (roles[accent] || 'Stitch line') +
                      ' ' +
                      (here.delta < 0 ? 'shortened' : 'extended') +
                      ' by ' +
                      exactMm(here.delta)
                  : auto && piece
                    ? notch
                      ? 'Match notch ' + (change.check.index! + 1) + ' on ' + name(piece)
                      : (shift < 0 ? 'Shorten ' : 'Extend ') +
                        (roles[accent]?.toLowerCase() || name(piece)) +
                        ' by ' +
                        exactMm(shift)
                    : seamHeadline(namedSeam(change, name))}
              </span>
            </div>
            {!last &&
              peers.map((id) => (
                <Button
                  variant='secondary'
                  size='sm'
                  key={id}
                  className='flex items-center gap-1'
                  disabled={working}
                  onClick={() => setSwitchTo(id)}
                >
                  edit <span className='max-w-36 truncate normal-case'>{name(id)}</span>
                  <ArrowRightIcon />
                </Button>
              ))}
            {piece && (
              <Button
                variant='secondary'
                size='sm'
                disabled={working}
                onClick={() => select(piece)}
              >
                adjust
              </Button>
            )}
            {last && (
              <Button
                variant='secondary'
                size='sm'
                aria-label='Undo adjustment'
                disabled={working}
                onClick={undo}
              >
                undo{' '}
                {here
                  ? 'repair' in here.step
                    ? 'notch'
                    : here.delta < 0
                      ? 'trim'
                      : 'extension'
                  : 'fix'}
              </Button>
            )}
            {auto && piece && (
              <Button
                variant={risk && !here ? 'main' : 'secondary'}
                size='sm'
                disabled={working}
                aria-label={'Preview ' + operation + ' on ' + name(piece)}
                onClick={() => preview(true)}
              >
                preview {operation}
              </Button>
            )}
            <Button
              size='sm'
              variant={auto && !here && risk ? 'secondary' : 'main'}
              disabled={working}
              onClick={() => setSheetView('draft')}
            >
              {here ? 'review preview' : auto ? 'review as is' : 'review changes'}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

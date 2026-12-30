import { Select } from 'ui';
import { pairStations, unlinkGroup } from './internal-pairs';
import {
  useImperativeHandle,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { pointAt, dist, project, pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { Action, Field, fmt } from './internal-fields';
import {
  applySpacing,
  evenSpacing,
  measuredTrack,
  moveStation,
  rowError,
  type Measured,
  type Track,
} from './internal-spacing';
import { markPath, type PatternMark } from './pattern-marks';
import { unbind } from './internal-geometry';
import { shirtStitchingContour } from './sewing';
import { shownPrecisionCut } from './precision-pattern-preview';

const blue = 'var(--color-highlightColor)',
  ink = 'var(--color-textColor)',
  paper = 'var(--color-bgColor)',
  muted = 'var(--color-labelColor)';
const mm = (v: number) => String(Number(v.toFixed(1)));
const read = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : NaN);
const pitch = (xs: number[]) => (xs.at(-1)! - xs[0]!) / (xs.length - 1);
const uniform = (xs: number[]) => xs.every((v, i) => Math.abs(v - xs[0]! - pitch(xs) * i) < 0.02);
type Props = {
  picked?: string;
  travel: Ref<(redo: boolean) => boolean>;
  historyChanged: (n: number) => void;
  f: ShirtFixture;
  track: Track;
  mate?: Track;
  alternatives: (Omit<Track, 'reverse'> & { name: string })[];
  label: (s: string) => string;
  save: (build: () => PatternMark[]) => void;
  go: (line: PatternMark) => void;
  close: () => void;
  error: string;
  clearError: () => void;
};
type Plan = { positions: number[]; start: string; step: string; count: string };
function plan(positions: number[]): Plan {
  return {
    positions,
    start: fmt(positions[0]!),
    step: uniform(positions) ? fmt(pitch(positions)) : '',
    count: String(positions.length),
  };
}
function layout(f: ShirtFixture, t: Measured, axis: number, top: number, k: number, left: boolean) {
  const piece = f.pieces.find((v) => v.pieceId === t.line.pieceId)!;
  const cut = shownPrecisionCut(f, piece);
  const from = t.path.pts[0]!,
    last = t.path.pts.at(-1)!;
  const to = dist(from, last) < 0.01 ? pointAt(t.path, t.path.total / 2) : last;
  const n = dist(from, to) || 1,
    dx = (to.x - from.x) / n,
    dy = (to.y - from.y) / n;
  const across = (q: Point) => (q.x - from.x) * dy - (q.y - from.y) * dx;
  const flip = cut.reduce((s, q) => s + across(q), 0) > 0 === left ? -1 : 1;
  const screen = (q: Point) => ({
    x: axis + flip * k * across(q),
    y: top + k * ((q.x - from.x) * dx + (q.y - from.y) * dy),
  });
  return { screen, outline: cut.map(screen), rail: t.path.pts.map(screen) };
}
function Side({
  track,
  f,
  axis,
  top,
  k,
  left,
  values,
  selected,
  onGrab,
  role,
}: {
  track: Measured;
  f: ShirtFixture;
  axis: number;
  top: number;
  k: number;
  left: boolean;
  values: number[];
  selected: number;
  role: string;
  onGrab?: (e: PointerEvent, index: number) => void;
}) {
  const piece = f.pieces.find((v) => v.pieceId === track.line.pieceId)!;
  const cut = shownPrecisionCut(f, piece);
  const stitch = shirtStitchingContour(f, piece.pieceId);
  const { screen } = layout(f, track, axis, top, k, left);
  const path = (p: readonly Point[]) =>
    p
      .map(screen)
      .map((q) => q.x + ',' + q.y)
      .join(' ');
  const color = onGrab ? blue : ink;
  return (
    <g>
      <polygon points={path(cut)} fill='var(--color-pageBg)' stroke={ink} />
      {stitch && <polygon points={path(stitch)} fill='none' stroke={muted} strokeDasharray='4 4' />}
      <polyline points={path(track.path.pts)} fill='none' stroke={color} />
      {track.row.map((r, i) => {
        const q = screen(markPath(f, r.mark)[0]!);
        return (
          <circle
            key={i}
            cx={q.x}
            cy={q.y}
            r={4}
            stroke={muted}
            fill='none'
            strokeDasharray='2 2'
          />
        );
      })}
      {values.map((s, i) => {
        const at = screen(pointAt(track.path, s));
        const hot = selected === i;
        return (
          <g
            key={i}
            transform={'translate(' + at.x + ' ' + at.y + ')'}
            data-row-station={onGrab ? i : undefined}
            onPointerDown={onGrab ? (e) => onGrab(e, i) : undefined}
            style={{ cursor: onGrab ? 'grab' : 'default' }}
          >
            {hot && <circle r={12} fill={paper} stroke={color} />}
            {role === 'Buttonholes' ? (
              <rect
                x={-8}
                y={-2}
                width={16}
                height={4}
                rx={2}
                fill={paper}
                stroke={color}
                strokeWidth={2}
              />
            ) : (
              <circle
                r={role === 'Buttons' ? 6 : 4.5}
                stroke={color}
                fill={hot ? color : paper}
                strokeWidth={1.7}
              />
            )}
            <circle
              r={Math.max(
                7,
                Math.min(
                  22,
                  (k *
                    Math.min(s - (values[i - 1] ?? -Infinity), (values[i + 1] ?? Infinity) - s)) /
                    2,
                ),
              )}
              fill='transparent'
            />
          </g>
        );
      })}
    </g>
  );
}
export function RowStudio({
  picked,
  travel,
  historyChanged,
  f,
  track,
  mate: detected,
  alternatives,
  label,
  save,
  go,
  close,
  error,
  clearError,
}: Props) {
  const [partner, setPartner] = useState('');
  const [reversed, setReversed] = useState(false);
  const choice = alternatives.find((t) => t.line.id === partner);
  const mate = detected ?? (choice ? { ...choice, reverse: reversed } : undefined);
  const a = measuredTrack(f, track),
    b = mate && measuredTrack(f, mate);
  const existing = a.row.length >= 2;
  const [draft, setDraft] = useState(() =>
    plan(existing ? a.stations : evenSpacing(a.path.total * 0.1, a.path.total * 0.9, 2)),
  );
  const group = a.row.find((r) => r.mark.stationPair?.kind === 'placket')?.mark.stationPair?.group;
  const [both, setBoth] = useState(!!group);
  const [permanent, setPermanent] = useState(true);
  const [selected, setSelected] = useState(() =>
    Math.max(
      0,
      a.row.findIndex((r) => r.mark.id === picked),
    ),
  );
  const [single, setSingle] = useState(!uniform(a.stations));
  const [size, setSize] = useState({ w: 390, h: 440 });
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: number; i: number; before: Plan; y: number; x: number } | undefined>(
    undefined,
  );
  useLayoutEffect(() => {
    const el = svg.current!;
    const ob = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ob.observe(el);
    return () => ob.disconnect();
  }, []);
  const { w, h } = size;
  const view = layout(f, a, 0, 0, 1, true);
  const bounds = b ? [...view.outline, ...layout(f, b, 0, 0, 1, false).outline] : view.rail;
  const ys = bounds.map((p) => p.y),
    xx = bounds.map((p) => Math.abs(p.x));
  const minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const k = Math.max(
    0.01,
    Math.min((h - 52) / Math.max(1, maxY - minY), b ? Infinity : (w * 0.42) / Math.max(1, ...xx)),
  );
  const top = (h - k * (maxY - minY)) / 2 - minY * k;
  const left = w / 2 - Math.min(104, w * 0.2),
    right = w - left;
  const axis = b ? left : w / 2 - 32;
  const frame = layout(f, a, axis, top, k, true);
  const visiblePath = pathOf(frame.rail, false);
  const stationPos = (s: number) => frame.screen(pointAt(a.path, s));
  const xs = draft.positions;
  const problem =
    rowError(xs, a.path.total) ?? (both && b ? rowError(xs, b.path.total) : undefined);
  const display = xs.length && xs.every(Number.isFinite) ? xs : a.stations;
  const second = b ? (both ? display : b.stations) : [];
  const diffs = second.map((s, i) => s - display[i]!);
  const largest = Math.max(0, ...diffs.map(Math.abs));
  const role = (t: Measured) =>
    !mate || !t.line.internalSource || !f.panelLayout?.buttonRow
      ? 'Marks'
      : f.panelLayout?.buttonRow?.button === t.line.pieceId
        ? 'Buttons'
        : 'Buttonholes';
  const snapshot = { draft, both, single, selected, permanent };
  const past = useRef<(typeof snapshot)[]>([]),
    future = useRef<(typeof snapshot)[]>([]);
  const report = () =>
    historyChanged((past.current.length ? 1 : 0) + (future.current.length ? 2 : 0));
  useLayoutEffect(() => {
    historyChanged(0);
  }, [historyChanged]);
  const remember = (before = snapshot) => {
    past.current.push(before);
    future.current = [];
    report();
  };
  useImperativeHandle(travel, () => (redo) => {
    if (drag.current) {
      setDraft(drag.current.before);
      drag.current = undefined;
      return true;
    }
    const next = (redo ? future : past).current.pop();
    if (!next) return !!(redo ? past : future).current.length;
    (redo ? past : future).current.push(snapshot);
    report();
    setDraft(next.draft);
    setBoth(next.both);
    setPermanent(next.permanent);
    setSingle(next.single);
    setSelected(next.selected);
    setGapText(undefined);
    clearError();
    return true;
  });
  const update = (p: Plan) => {
    clearError();
    setDraft(p);
  };
  function edit(change: Partial<Plan>) {
    remember();
    const next = { ...draft, ...change };
    const count = read(next.count),
      start = read(next.start),
      step = read(next.step);
    if (
      change.start !== undefined &&
      xs.length &&
      xs.every(Number.isFinite) &&
      Number.isFinite(start)
    ) {
      next.positions = xs.map((s) => s - xs[0]! + start);
    } else if (change.count !== undefined && xs.length > 1 && xs.every(Number.isFinite)) {
      next.positions = evenSpacing(xs[0]!, xs.at(-1)!, count);
      next.step = next.positions.length ? fmt(pitch(next.positions)) : draft.step;
    } else next.positions = evenSpacing(start, start + (count - 1) * step, count);
    setGapText(undefined);
    update(next);
  }
  function grab(e: PointerEvent, i: number) {
    if (drag.current || e.button !== 0) return;
    setGapText(undefined);
    setEndGap(false);
    setSelected(i);
    svg.current!.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, i, before: draft, y: e.clientY, x: e.clientX };
  }
  function slide(e: PointerEvent) {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    if (e.clientY === g.y && e.clientX === g.x) {
      setDraft(g.before);
      return;
    }
    const source = g.before.positions,
      i = g.i;
    if (!Number.isFinite(source[i])) return;
    const individual = single || (i > 0 && i < source.length - 1);
    const min =
      i === 0 ? 0 : individual ? source[i - 1]! + 0.1 : source[0]! + (source.length - 1) * 0.1;
    const max =
      i === source.length - 1
        ? a.path.total
        : individual
          ? source[i + 1]! - 0.1
          : source.at(-1)! - (source.length - 1) * 0.1;
    if (!visiblePath) return;
    const origin = stationPos(source[i]!);
    const pos =
      project(visiblePath, { x: origin.x + e.clientX - g.x, y: origin.y + e.clientY - g.y }).s / k;
    const peer = b?.stations[i];
    const snap =
      peer !== undefined && Math.abs(peer - pos) * k < 5 && !e.altKey
        ? peer
        : Math.round(pos * 10) / 10;
    const next = Math.max(min, Math.min(max, snap));
    update(
      plan(individual ? source.map((s, j) => (i === j ? next : s)) : moveStation(source, i, next)),
    );
  }
  const ordered = [0, ...display, a.path.total];
  const focus = Math.min(selected, display.length - 1);
  const chosen = display[focus];
  const [gapText, setGapText] = useState<string>();
  const [endGap, setEndGap] = useState(false);
  const fromEnd = endGap && single && focus === display.length - 1;
  const focusGap = useRef(false);
  const fieldLabel =
    '#' + (focus + 1) + (fromEnd ? ' · to end mm' : focus ? ' · gap above mm' : ' · from start mm');
  useLayoutEffect(() => {
    if (!focusGap.current) return;
    focusGap.current = false;
    svg.current
      ?.closest('section')
      ?.querySelector<HTMLInputElement>('input[aria-label="' + fieldLabel + '"]')
      ?.focus();
  });
  function gapLabel(i: number, x: number, y: number, distance: number) {
    const select = () => {
      focusGap.current = true;
      setEndGap(i === display.length);
      setSelected(Math.min(i, display.length - 1));
      setSingle(true);
      setGapText(fmt(distance));
      if (
        single &&
        focus === Math.min(i, display.length - 1) &&
        fromEnd === (i === display.length)
      ) {
        svg.current
          ?.closest('section')
          ?.querySelector<HTMLInputElement>('input[aria-label="' + fieldLabel + '"]')
          ?.focus();
        focusGap.current = false;
      }
    };
    const height = Math.min(44, distance * k - 2);
    return (
      <g
        key={i}
        role='button'
        tabIndex={0}
        aria-label={'Edit interval ' + (i + 1)}
        data-interval={i}
        pointerEvents='all'
        className='cursor-pointer'
        transform={'translate(' + x + ' ' + y + ')'}
        onClick={select}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            select();
          }
        }}
      >
        <rect x={-20} y={-height / 2} width={40} height={height} fill='transparent' />
        <text y={4} fill={blue} stroke={paper} strokeWidth={5} paintOrder='stroke'>
          {mm(distance)}
        </text>
      </g>
    );
  }
  const adjustOne = (v: number) => {
    remember();
    update(plan(display.map((s, i) => (i === focus ? v : s))));
    setSingle(true);
  };
  const match = !!b && !both && focus >= 0 && Math.abs(diffs[focus]!) > 0.05;
  const dirty =
    (both && !group) ||
    !existing ||
    xs.length !== a.stations.length ||
    xs.some((v, i) => v !== a.stations[i]);
  return (
    <section data-row-studio='' className='flex min-h-0 flex-1 flex-col'>
      <div className='flex min-h-11 items-center justify-between gap-1 border-b border-borderColor px-2'>
        <Action label='Close panel' run={close}>
          Cancel
        </Action>
        <span>{existing ? display.length + ' marks' : 'New row'} · mm</span>
        {b && (
          <Action label={'Go to ' + label(b.line.pieceId)} disabled={dirty} run={() => go(b.line)}>
            {label(b.line.pieceId)} →
          </Action>
        )}
      </div>
      <div className='row-body flex min-h-0 flex-1'>
        <div className='internal-grid flex min-h-0 min-w-0 flex-1 flex-col'>
          <div className='flex justify-around border-b border-borderColor bg-bgColor py-2'>
            <span className='text-highlightColor'>
              {label(track.line.pieceId)} · {role(a)}
            </span>
            {b && (
              <span>
                {label(b.line.pieceId)} · {role(b)}
              </span>
            )}
          </div>
          <svg
            ref={svg}
            className='min-h-0 w-full flex-1 touch-none select-none'
            onPointerDownCapture={(e) => {
              if (drag.current && drag.current.id !== e.pointerId) {
                setDraft(drag.current.before);
                drag.current = undefined;
                e.stopPropagation();
              }
            }}
            onPointerMove={slide}
            onPointerUp={(e) => {
              if (drag.current?.id === e.pointerId) {
                const g = drag.current;
                if (Math.hypot(e.clientX - g.x, e.clientY - g.y) >= 3) {
                  remember({ ...snapshot, draft: g.before });
                  slide(e);
                } else setDraft(g.before);
                drag.current = undefined;
              }
            }}
            onLostPointerCapture={(e) => {
              if (drag.current?.id === e.pointerId) {
                update(drag.current.before);
                drag.current = undefined;
              }
            }}
            onPointerCancel={() => {
              if (drag.current) update(drag.current.before);
              drag.current = undefined;
            }}
          >
            <Side
              f={f}
              track={a}
              role={role(a)}
              axis={axis}
              top={top}
              k={k}
              left
              values={display}
              selected={selected}
              onGrab={grab}
            />
            {b && (
              <Side
                f={f}
                track={b}
                role={role(b)}
                axis={right}
                top={top}
                k={k}
                left={false}
                values={second}
                selected={selected}
              />
            )}
            <g pointerEvents='none' fontSize={12} textAnchor='middle' fill={ink}>
              {ordered.slice(1).map((s, i) => {
                const prev = ordered[i]!,
                  y = top + ((prev + s) * k) / 2,
                  x = axis + (w > 550 ? 56 : 36);
                if (!b) {
                  const mid = stationPos((prev + s) / 2);
                  return (s - prev) * k > 22 ? gapLabel(i, mid.x + 36, mid.y, s - prev) : null;
                }
                return (
                  <g key={i}>
                    <path
                      d={
                        'M' +
                        (x - 4) +
                        ' ' +
                        (top + prev * k) +
                        'h8m-4 0V' +
                        (top + s * k) +
                        'm-4 0h8'
                      }
                      stroke={muted}
                      fill='none'
                    />
                    {(s - prev) * k > 16 && gapLabel(i, x, y, s - prev)}
                  </g>
                );
              })}
              {display.map((s, i) => {
                const at = stationPos(s);
                const y = at.y,
                  dy = diffs[i] ?? 0,
                  bad = Math.abs(dy) > 0.05;
                if (i !== selected && i > 0 && k * (s - display[i - 1]!) < 17) return null;
                return (
                  <g key={i} fill={bad ? 'var(--color-error)' : ink}>
                    {b && (
                      <line
                        x1={axis + 10}
                        y1={y}
                        x2={right - 10}
                        y2={y + dy * k}
                        stroke={bad ? 'var(--color-error)' : muted}
                        strokeDasharray='3 4'
                      />
                    )}
                    <text
                      x={b ? (axis + right) / 2 + 9 : at.x - 30}
                      y={y + (b ? (dy * k) / 2 : 0) + 4}
                      stroke={paper}
                      strokeWidth={5}
                      paintOrder='stroke'
                    >
                      {bad ? (dy > 0 ? '+' : '') + mm(dy) : '#' + (i + 1)}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
        <div className='row-settings grid content-start gap-2 overflow-auto overscroll-contain border-borderColor p-2'>
          {!!alternatives.length && (
            <div className='flex min-w-0 items-center gap-1'>
              <Select
                native
                className='min-w-0 flex-1'
                aria-label='Pair with row'
                value={partner}
                disabled={both}
                onChange={(e) => {
                  setPartner(e.target.value);
                  setReversed(false);
                  clearError();
                }}
              >
                <option value=''>Pair with another row…</option>
                {alternatives.map((t) => (
                  <option key={t.line.id} value={t.line.id}>
                    {label(t.line.pieceId)} · {t.name}
                  </option>
                ))}
              </Select>
              {choice && (
                <Action active={reversed} run={() => setReversed(!reversed)}>
                  Reverse
                </Action>
              )}
            </div>
          )}
          <div data-row-result='' role='status' className={problem || error ? 'text-error' : ''}>
            {error ||
              (group && !b ? 'Paired row changed. Disconnect before editing.' : '') ||
              problem ||
              (b
                ? largest <= 0.05
                  ? 'All ' + display.length + ' pairs aligned from the top'
                  : 'Largest gap ' +
                    mm(largest) +
                    ' mm · pair ' +
                    (diffs.findIndex((d) => Math.abs(d) === largest) + 1)
                : 'Drag first or last to space the row')}
          </div>
          <div className='flex items-end gap-1'>
            {!existing && (
              <Field name='Count' value={draft.count} update={(count) => edit({ count })} />
            )}
            <Field name='Start mm' value={draft.start} update={(start) => edit({ start })} />
            <Field name='Pitch mm' value={draft.step} update={(step) => edit({ step })} />
            <Action
              label={existing ? (both ? 'Link both' : 'Link row') : 'Create marks'}
              main
              disabled={!!problem || (!!group && !b)}
              run={() =>
                save(() => {
                  const first = applySpacing(f, a, xs);
                  if (!both || !b) return first;
                  const other = applySpacing(f, b, xs);
                  return permanent && !group
                    ? [a.line, b.line, ...pairStations(first.slice(1), other.slice(1), 'placket')]
                    : [...first, ...other];
                })
              }
            >
              {existing ? (both ? 'Set both' : 'Set row') : 'Create marks'}
            </Action>
          </div>
          <div className='flex flex-wrap gap-1'>
            {group && (
              <Action
                disabled={dirty}
                run={() => save(() => unlinkGroup(f.authoredPatternMarks ?? [], group))}
              >
                Disconnect rows
              </Action>
            )}
            {b && !group && (
              <Action
                label={'Same start and pitch on ' + label(b.line.pieceId)}
                active={both}
                run={() => {
                  setGapText(undefined);
                  remember();
                  setBoth(!both);
                  clearError();
                }}
              >
                Match both
              </Action>
            )}
            {b && both && !group && (
              <Action
                active={permanent}
                run={() => {
                  remember();
                  setPermanent(!permanent);
                }}
              >
                Keep in sync
              </Action>
            )}
            <Action
              active={!single && uniform(xs)}
              disabled={xs.length < 2}
              run={() => {
                remember();
                update(plan(evenSpacing(xs[0]!, xs.at(-1)!, xs.length)));
                setGapText(undefined);
                setSingle(false);
              }}
            >
              Space evenly
            </Action>
            <Action
              active={single}
              run={() => {
                setGapText(undefined);
                setEndGap(false);
                setSingle(!single);
              }}
            >
              One mark
            </Action>
          </div>
          {(single || match) && chosen !== undefined && (
            <div className='flex items-end gap-1'>
              <Field
                name={fieldLabel}
                value={
                  gapText ??
                  fmt(fromEnd ? a.path.total - chosen : chosen - (display[focus - 1] ?? 0))
                }
                update={(v) => {
                  setGapText(v);
                  adjustOne(fromEnd ? a.path.total - read(v) : (display[focus - 1] ?? 0) + read(v));
                }}
              />
              {b && !both && (
                <Action
                  disabled={!match}
                  run={() => {
                    setGapText(undefined);
                    adjustOne(b.stations[focus]!);
                  }}
                >
                  Align #{focus + 1}
                </Action>
              )}
            </div>
          )}
          <p>
            {single
              ? 'Drag a mark or set its distance.'
              : 'Drag either end to set spacing. Drag a middle mark to adjust it.'}
          </p>
          {b && (
            <p>
              {group
                ? 'Synced · edit either row to update both.'
                : both
                  ? permanent
                    ? 'Changes on either side will update both rows.'
                    : 'Copy once. Later edits stay separate.'
                  : 'Match both copies the blue row.'}{' '}
              Distances start at the top of each axis.
            </p>
          )}
          {!group && a.row.some((r) => r.linked) && (
            <Action
              run={() => save(() => a.row.filter((r) => r.linked).map((r) => unbind(f, r.mark)))}
            >
              Release row
            </Action>
          )}
        </div>
      </div>
    </section>
  );
}

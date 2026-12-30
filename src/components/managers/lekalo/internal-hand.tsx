import { useRef, useState } from 'react';
import { dist, pointAt, project } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import type { PatternMark } from './pattern-marks';
import { dot, guideAt, midpointSnap, minus, normalAt, sectionOf, type Knot } from './hand-geometry';
import {
  edgeRange,
  pathModel,
  pinPositions,
  rangeAtPoint,
  reshape,
  type Model,
  type Span,
  type Trial,
} from './internal-reshape';
import { snapAt, type SnapScene } from './internal-snap';
import { Action, fmt } from './internal-fields';
import { Fields } from './contour-controls';
import { dependants, put, validateInternal, type Marks } from './internal-model';
import type { Target } from './internal-geometry';

type Mode = Trial['kind'];
type State = {
  model: Model;
  span: Span;
  mode: Mode;
  lock: boolean;
  smooth: boolean;
  trial?: Trial;
  field?: string;
  raw?: Point[];
  warning?: string;
};
type Contact = {
  state: State;
  from: Point;
  unit: number;
  radius: number;
  pin?: 'lo' | 'hi';
  reverse?: boolean;
  stroke?: Point[];
  knot?: Point;
  at: number;
  guide?: string;
};
export type HandCanvas = {
  start: (p: Point, r: number, u: number, snap: boolean) => boolean;
  move: (p: Point, snap: boolean, done: boolean) => void;
  abort: () => void;
  pins: readonly Point[];
  path: readonly Point[];
  knots: Point[];
  raw?: Point[];
  text: string;
  offset?: number;
  measure: () => void;
};
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export function useInternalHand(
  f: ShirtFixture,
  marks: Marks,
  scene: SnapScene,
  save: (next: Marks) => void,
) {
  const [state, set] = useState<State>();
  const g = useRef<Contact | undefined>(undefined);
  const [pad, setPad] = useState<number>();
  const [right, flip] = useState(false);
  const [notice, report] = useState('');
  const [exact, toggle] = useState(false);
  const [ranges, limits] = useState(false);
  function close() {
    g.current = undefined;
    set(undefined);
    report('');
    setPad(undefined);
    toggle(false);
    limits(false);
  }
  function open(mark: PatternMark, target: Target, mode: Mode = 'bend') {
    const model = pathModel(f, mark);
    if (model.path.total < 0.5) throw Error('Choose a longer path.');
    let span =
      target.kind === 'edge' ? edgeRange(model, target.index) : { lo: 0, hi: model.path.total };
    if (mark.mode === 'polygon' || mark.mode === 'rectangle' || mark.mode === 'ellipse') {
      if (target.kind !== 'edge') {
        const sizes = model.stations.slice(1).map((s, i) => s - model.stations[i]!);
        span = edgeRange(model, sizes.indexOf(Math.max(...sizes)));
      }
    }
    if (span.hi - span.lo < 0.5) throw Error('Choose a longer section.');
    close();
    set({ model, span, mode, lock: false, smooth: false });
  }
  function abort() {
    if (g.current) {
      set(g.current.state);
      g.current = undefined;
      report('');
    }
  }
  function back() {
    if (g.current) return abort();
    if (pad !== undefined) return setPad(undefined);
    if (exact) {
      toggle(false);
      return;
    }
    if (state?.trial || state?.raw || state?.warning) {
      set({ ...state!, raw: undefined, trial: undefined, warning: undefined, field: undefined });
      report('');
      return;
    }
    close();
  }
  function undo() {
    if (!state) return;
    if (g.current) return abort();
    const t = state.trial;
    if (t?.kind === 'pen' && t.knots.length > 1)
      set({ ...state, trial: { ...t, knots: t.knots.slice(0, -1) } });
    else {
      set({ ...state, trial: undefined, field: undefined, warning: undefined, raw: undefined });
      toggle(false);
      setPad(undefined);
    }
    report('');
  }
  if (!state) return { open, close, back, undo };
  const { model, span, mode, trial, lock, smooth } = state;
  const { lo, hi } = span;
  const pins = pinPositions(model, span);
  const arc = sectionOf(model.path, lo, hi);
  const omit = new Set([model.mark.id, ...dependants(marks, model.mark.id).map((m) => m.id)]);
  let error = state.warning ?? '',
    next: Marks | undefined,
    result: ReturnType<typeof reshape> | undefined;
  if (trial && !state.raw)
    try {
      result = reshape(f, model, span, trial);
      next = validateInternal(f, marks, put(marks, result.mark));
    } catch (e) {
      error = msg(e);
    }
  function start(p: Point, r: number, u: number, snap: boolean) {
    setPad(undefined);
    report('');
    const proj = project(model.path, p);
    const pin =
      dist(p, pins[0]) <= r && dist(p, pins[0]) <= dist(p, pins[1])
        ? 'lo'
        : dist(p, pins[1]) <= r
          ? 'hi'
          : undefined;
    const c: Contact = {
      state: state!,
      from: p,
      at: project(arc, p).s / arc.total,
      radius: r,
      unit: u,
    };
    if (mode === 'trace' && pin && !ranges) {
      c.reverse = pin === 'hi';
      c.stroke = [pins[c.reverse ? 1 : 0]];
      set({ ...state!, trial: undefined, warning: undefined, raw: c.stroke });
    } else if (pin && !trial) {
      c.pin = pin;
    } else if (mode === 'pen') {
      const prev = trial?.kind === 'pen' ? trial.knots.at(-1) : undefined;
      const origin = prev ?? pins[0];
      const hit = snap ? snapAt(scene, p, Math.min(14, r), origin, omit) : undefined;
      const guide = snap
        ? guideAt(p, u, undefined, pins.slice(), origin, prev?.tangent)
        : undefined;
      c.knot = hit?.at ?? guide?.at ?? p;
      if (Math.min(dist(origin, c.knot), dist(pins[1], c.knot)) < 0.1) {
        report('Choose a new point between the pins.');
        return false;
      }
      report(hit?.label ?? guide?.label ?? '');
    } else if (mode === 'trace') {
      report(ranges ? 'Turn off Range to draw.' : 'Draw from one pin to the other.');
      return false;
    } else if (proj.d <= r && (proj.s < lo || proj.s > hi) && !trial) {
      const newRange = rangeAtPoint(model, p);
      if (newRange.hi - newRange.lo >= 0.5) set({ ...state!, span: newRange });
      return true;
    } else if (project(arc, p).d > r) {
      if (trial?.kind !== 'bend' || !result || project(result.section, p).d > r) return false;
      c.at = trial.at;
    }
    if (!c.pin) {
      limits(false);
      toggle(false);
    }
    g.current = c;
    return true;
  }
  function move(p: Point, snap: boolean, done: boolean) {
    const c = g.current;
    if (!c) return;
    const s = c.state;
    const delta = minus(p, c.from);
    const radius = c.radius;
    if (c.pin) {
      const station = project(model.path, p).s;
      const raw =
        c.pin === 'hi' && station === 0 && dist(model.path.pts[0]!, model.path.pts.at(-1)!) < 1e-5
          ? model.path.total
          : station;
      const mid = snap ? midpointSnap(raw, model.path.total, c.unit, c.guide === 'mid') : raw;
      const close = snap
        ? model.stations.find((v) => Math.abs(v - raw) < Math.min(6, c.unit * 4))
        : undefined;
      const value = close ?? mid;
      c.guide = mid !== raw ? 'mid' : undefined;
      const mm =
        c.pin === 'lo'
          ? Math.max(0, Math.min(s.span.hi - 0.5, value))
          : Math.min(model.path.total, Math.max(s.span.lo + 0.5, value));
      set({ ...s, span: { ...s.span, [c.pin]: mm }, field: undefined, warning: undefined });
      report((close !== undefined ? 'Point · ' : c.guide ? 'Midpoint · ' : '') + fmt(mm) + ' mm');
    } else if (c.stroke) {
      const end = pins[c.reverse ? 0 : 1];
      if (dist(p, c.stroke.at(-1)!) > Math.max(0.15, c.unit * 1.1)) c.stroke.push(p);
      if (!done) set({ ...s, trial: undefined, raw: c.stroke.slice() });
      else if (dist(p, end) > radius * 1.6 || c.stroke.length < 3)
        set({ ...s, warning: 'Finish the stroke at the other pin.' });
      else {
        const raw = [...c.stroke.slice(0, -1), end];
        set({
          ...s,
          warning: undefined,
          trial: {
            kind: 'trace',
            stroke: c.reverse ? raw.reverse() : raw,
            tolerance: Math.min(1.25, Math.max(0.15, c.unit * 1.25)),
          },
        });
      }
    } else if (c.knot) {
      const v = dist(p, c.from) > c.unit * 3 ? delta : undefined;
      const knot: Knot = { ...c.knot, tangent: v };
      const prev = s.trial?.kind === 'pen' ? s.trial.knots : [];
      set({
        ...s,
        warning: undefined,
        trial: { kind: 'pen', knots: [...prev, knot], smooth: s.smooth },
      });
    } else if (dist(p, c.from) > 0.001) {
      const n = normalAt(arc, c.at * arc.total);
      const start =
        s.trial?.kind === 'bend' && project(arc, c.from).d > radius ? s.trial.offset : 0;
      let value = start + dot(delta, n);
      const origin = pointAt(arc, c.at * arc.total);
      const pos = { x: origin.x + n.x * value, y: origin.y + n.y * value };
      const guide = snap ? guideAt(pos, c.unit, c.guide, pins.slice()) : undefined;
      if (guide) {
        const along = dot(minus(guide.at, origin), n);
        if (Math.abs(along) > 0.05 && Math.abs(along - value) < c.unit * 6) {
          value = along;
          c.guide = guide.key;
          report(guide.label);
        }
      } else {
        c.guide = undefined;
        report('');
      }
      set({
        ...s,
        field: undefined,
        warning: undefined,
        trial: { kind: 'bend', at: c.at, offset: value, lock: s.lock },
      });
    }
    if (done) {
      g.current = undefined;
      report('');
    }
  }
  const amount = trial?.kind === 'bend' ? trial.offset : undefined;
  const note = result
    ? fmt(result.section.total) +
      ' mm · ' +
      (result.change >= 0 ? '+' : '') +
      fmt(result.change) +
      ' mm' +
      (result.deviation === undefined ? '' : ' · max ' + fmt(result.deviation) + ' mm')
    : mode === 'trace' && !ranges
      ? 'Draw between pins'
      : mode === 'pen'
        ? 'Tap or drag to set a tangent'
        : ranges
          ? 'Slide the pins along the line'
          : 'Drag across the line';
  function measure() {
    toggle(true);
    setPad(undefined);
  }
  const canvas: HandCanvas = {
    start,
    move,
    abort,
    pins,
    path: arc.pts,
    knots: trial?.kind === 'pen' ? trial.knots : [],
    raw: state.raw,
    text: notice || note,
    offset: amount,
    measure,
  };
  const touch = window.matchMedia('(any-pointer: coarse)').matches;
  const rangeFields = (['lo', 'hi'] as const).map((side, i) => ({
    label: i ? 'B' : 'A',
    value: state.field?.startsWith(side) ? state.field.slice(2) : fmt(span[side]),
    update: (v: string) => {
      const mm = Number(v.replace(',', '.'));
      const ok =
        v.trim() &&
        Number.isFinite(mm) &&
        mm >= 0 &&
        mm <= model.path.total + 0.0005 &&
        (i ? mm - lo >= 0.5 : hi - mm >= 0.5);
      set({
        ...state,
        field: side + v,
        span: ok ? { ...span, [side]: Math.min(mm, model.path.total) } : span,
        warning: ok ? undefined : 'Keep both pins on the path and A before B.',
      });
    },
  }));
  const field = {
    label: 'Offset',
    value: state.field ?? fmt(amount ?? 0),
    update: (v: string) => {
      set({
        ...state,
        field: v,
        warning: undefined,
        trial: {
          kind: 'bend',
          at: trial?.kind === 'bend' ? trial.at : 0.5,
          offset: Number(v.replace(',', '.')),
          lock,
        },
      });
    },
  };
  const bar = (
    <footer
      className='internal-hand relative shrink-0 border-t border-borderColor bg-bgColor px-2 py-1'
      data-internal-hand={mode}
    >
      <div
        className='flex items-center justify-between gap-1 pb-1 text-labelColor'
        aria-live='polite'
      >
        <span role={error ? 'alert' : undefined} className={error ? 'text-error' : ''}>
          {error || notice || note}
        </span>
        {!error && (
          <span className='shrink-0'>
            {fmt(arc.total)} mm{omit.size > 1 ? ' · ' + (omit.size - 1) + ' linked' : ''}
          </span>
        )}
      </div>
      <div className='flex flex-wrap items-center gap-1'>
        {exact ? (
          <>
            <Fields
              items={ranges ? rangeFields : [field]}
              touch={touch}
              pad={pad}
              onPad={setPad}
              right={right}
              flip={() => flip(!right)}
            />
            <Action
              run={() => {
                setPad(undefined);
                toggle(false);
              }}
            >
              Done
            </Action>
          </>
        ) : (
          <>
            {(['bend', 'pen', 'trace'] as const).map((k) => (
              <Action
                key={k}
                active={mode === k}
                disabled={!!trial || !!state.raw}
                run={() => {
                  set({ ...state, mode: k, warning: undefined, field: undefined });
                  limits(false);
                  report('');
                }}
              >
                {k === 'trace' ? 'Freehand' : k}
              </Action>
            ))}
            {!trial && (
              <Action
                active={ranges}
                run={() => {
                  limits(!ranges);
                  set({ ...state, field: undefined, warning: undefined });
                }}
              >
                Range
              </Action>
            )}
            {mode === 'bend' && !ranges && !trial && (
              <Action active={lock} run={() => set({ ...state, lock: !lock })}>
                Keep length
              </Action>
            )}
            {mode === 'pen' && (
              <Action
                active={smooth}
                run={() =>
                  set({
                    ...state,
                    smooth: !smooth,
                    trial: trial?.kind === 'pen' ? { ...trial, smooth: !smooth } : trial,
                  })
                }
              >
                Smooth
              </Action>
            )}
            {(mode === 'bend' || ranges) && <Action run={measure}>mm</Action>}
            {mode === 'trace' && trial?.kind === 'trace' && (
              <Action
                run={() =>
                  set({
                    ...state,
                    trial: {
                      ...trial,
                      tolerance: trial.tolerance >= 2 ? 0.2 : trial.tolerance + 0.5,
                    },
                  })
                }
              >
                Smooth {fmt(trial.tolerance)}
              </Action>
            )}
          </>
        )}
        <div className='ml-auto flex gap-1'>
          <Action run={close}>Cancel</Action>
          <Action
            main
            disabled={!next || !!error || !!g.current}
            run={() => {
              if (next) {
                save(next);
                close();
              }
            }}
          >
            Keep
          </Action>
        </div>
      </div>
    </footer>
  );
  return { canvas, bar, next, open, back, close, undo, hasTrial: !!trial || !!state.raw };
}

import { cascade } from './studio-solve';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dartPaths } from './darts';
import { closedDartPreview } from './canvas-display';
import { shownPrecisionCut } from './precision-pattern-preview';
import { EmptyCell, Select } from 'ui';
import { dist } from 'lib/grade-map/geom';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import type { ShirtPoint as Point } from './fixture';
import { Command, Fields } from './contour-controls';
import { mm, coords, signed } from './contour-review';
import type { PaneProps } from './contour-desk';
import type { DeskState } from './contour-session';
import { seamLabel, seamHeadline, namedSeam } from './contour-pair';
import { seamWithinTolerance, type Tolerance } from './contour-seams';
import { prepareWalk, alignSeam, initialAlignment, checkEnd } from './desk-align';
import { describeTrueCurveEnds, type TrueSeamEnd, type TrueTangentMode } from './curve-truing';
import {
  matchFold,
  rankCorrections,
  tasks,
  material,
  landmarks,
  basis,
  construct,
  trueEnd,
  balance,
  consequences,
  seeSeam,
  waistLevel,
  type Distribution,
  type Task,
  type Trial,
  type Basis,
  type Choice,
} from './desk-fit';
export type FitMode = 'Shape' | 'Balance' | 'Join';
export type FitProps = {
  cancelFitting: { current: (() => boolean) | undefined };
  state: DeskState;
  active: string;
  selected?: string;
  initial: FitMode;
  name: (id: string) => string;
  skipped: ReadonlySet<string>;
  tolerance: Tolerance;
  message: string;
  close: () => void;
  keep: (next: DeskState, id: string, seam?: string) => void;
  canvas: (props: PaneProps) => ReactNode;
};
const ink = 'var(--color-highlightColor)',
  paper = 'var(--color-bgColor)';
const value = (n: number, deg: boolean) => (deg ? Number(n.toFixed(2)) + '°' : mm(n));
const problem = (e: unknown) => (e instanceof Error ? e.message : String(e));
const choices: Choice[] = ['first', 'second', 'both'];
function safe<T>(fn: () => T) {
  try {
    return fn();
  } catch {
    return undefined;
  }
}
const modes = { Shape: 'Fit', Balance: 'Balance', Join: 'True seam' };
export function FitBoard({
  cancelFitting,
  state,
  active,
  selected,
  initial,
  name,
  skipped,
  tolerance,
  keep,
  close,
  canvas,
  message,
}: FitProps) {
  const original = state.plan.candidate;
  const wide = useMediaQuery('(min-width: 52rem)');
  const touch = useMediaQuery('(any-pointer: coarse)');
  const [mode, switchMode] = useState(initial);
  const shape = mode === 'Shape',
    join = mode === 'Join';
  const seams = useMemo(
    () =>
      original.seams
        .filter(
          (s) =>
            !skipped.has(s.id) &&
            s.sideA.pieceId !== s.sideB.pieceId &&
            [s.sideA, s.sideB].every((p) => original.pieces.some((v) => v.pieceId === p.pieceId)),
        )
        .sort(
          (a, b) =>
            Number([b.sideA, b.sideB].some((v) => v.pieceId === active)) -
            Number([a.sideA, a.sideB].some((v) => v.pieceId === active)),
        ),
    [original, active, skipped],
  );
  const [key, chooseSeam] = useState(selected);
  const seam = seams.find((s) => s.id === key) ?? seams[0];
  const ids = seam ? [seam.sideA.pieceId, seam.sideB.pieceId] : [];
  const [task, chooseTask] = useState<Task>(
    () =>
      (['armhole', 'sleeve', 'shoulder', 'hem'] as Task[]).find((t) =>
        safe(() => landmarks(original, active, t).length),
      ) ?? 'depth',
  );
  const [end, pivot] = useState<TrueSeamEnd>('start');
  const [tangent, fix] = useState<TrueTangentMode>('blend');
  const [reach, length] = useState('25');
  const [blend, influence] = useState('65');
  const [absolute, setAbsolute] = useState(false);
  const [amount, enter] = useState('');
  const [share, distribute] = useState<Distribution>('both');
  const [side, flip] = useState(false);
  const [pad, setPad] = useState<number>();
  const [extra, advanced] = useState(false);
  const [who, view] = useState(active);
  const [readout, index] = useState(0);
  const [level, setLevel] = useState(() => waistLevel(original, active));
  const [manual, pick] = useState<string[]>();
  const [preset, choose] = useState(0);
  const [error, warn] = useState('');
  const [result, show] = useState<Trial>();
  const [chain, restore] = useState<{ prior: Trial; labels: string[] }>();
  const [comb, setComb] = useState(false);
  const [folded, setFolded] = useState(false);
  const [compare, originalOnly] = useState(false);
  const [fit, reset] = useState(0);
  const [cameras] = useState<PaneProps['cameras']>(() => new Map());
  const [drag, ghost] = useState<Point>();
  const grip = useRef<{ id: number; start: Point; at: Point } | undefined>(undefined);
  const keypad = useRef<HTMLDivElement>(null);
  const [choice, select] = useState<Choice>();
  const [comparing, setComparing] = useState(false);
  const [options, setOptions] = useState<Partial<Record<Choice, Trial | string>>>({});
  const deg = task === 'shoulder';
  const split = ['sleeve', 'waist', 'chest'].includes(task);
  const auto = useMemo(
    () => safe(() => landmarks(original, active, task)) ?? [],
    [original, active, task],
  );
  const refs = manual
    ? manual.length === 2
      ? { from: manual[0]!, to: manual[1]! }
      : undefined
    : auto[preset];
  const base = shape ? safe(() => basis(original, active, task, refs, level)) : undefined;
  const { ring, sewing } = useMemo(() => material(original, active), [original, active]);
  const see = useMemo(
    () =>
      !shape && seam
        ? safe(() => seeSeam(state, active, seam.id, skipped, tolerance).change)
        : undefined,
    [state, mode, seam, skipped, tolerance, active],
  );
  const first = ids.includes(active) ? active : ids[0] ?? active;
  const focus = shape
    ? task === 'chest'
      ? base?.spans.find((p) => p.pieceId === who)?.pieceId ?? base?.spans[0]?.pieceId ?? active
      : active
    : ids.includes(who)
      ? who
      : first;
  const candidate = result && !compare ? result.next.plan.candidate : original;
  const current =
    shape && result && !compare ? { ...base!, value: result.after, spans: result.spans } : base;
  const reverseGrip = share === 'first' && (task === 'sleeve' || task === 'waist');
  function orient(s: Basis['spans'][number]) {
    return reverseGrip ? { ...s, a: s.b, b: s.a } : s;
  }
  const measuredSpan = current?.spans.find((s) => s.pieceId === focus);
  const span = measuredSpan && orient(measuredSpan);
  const info = useMemo(
    () =>
      result ? consequences(state.plan, result.next.plan, active, skipped, tolerance) : undefined,
    [result, state, active, skipped, tolerance],
  );
  const impacts = (info?.seams ?? []).filter((v) => v.id !== result?.seam);
  const hints = [
    ...impacts.map((v) => seamLabel(v.label)),
    ...(info?.checks ?? []),
    ...(info?.measures ?? []),
  ];
  const joining = useMemo(
    () =>
      join && seam
        ? safe(() => {
            const walk = prepareWalk(candidate, seam.id);
            if (walk.status !== 'ready') return;
            return alignSeam(candidate, seam.id, walk, focus, { ...initialAlignment, stop: end });
          })
        : undefined,
    [join, seam, focus, candidate, end],
  );
  const joint = useMemo(
    () => (join && seam ? checkEnd(original, seam.id, end) : undefined),
    [join, seam, original, end],
  );
  const ends = useMemo(
    () => (join && seam ? safe(() => describeTrueCurveEnds(original, seam)) : undefined),
    [join, original, seam],
  );
  const shown = useMemo(
    () =>
      result && seam && !shape && !compare
        ? safe(() => seeSeam(result.next, focus, seam.id, skipped, tolerance).change)
        : see,
    [result, seam, shape, compare, see, focus, skipped, tolerance],
  );
  function clear() {
    restore(undefined);
    show(undefined);
    warn('');
    index(0);
    originalOnly(false);
    select(undefined);
  }
  function chooseFix(c: Choice) {
    const item = options[c];
    setComparing(false);
    clear();
    select(c);
    if (typeof item === 'object') {
      show(item);
      view(ids[choices.indexOf(c)] ?? first);
      resetView();
    } else if (item) warn(item);
  }
  function resetTouch() {
    grip.current = undefined;
    ghost(undefined);
  }
  function resetView() {
    resetTouch();
    reset((v) => v + 1);
    cameras.clear();
  }
  function changeMode(m: FitMode) {
    resetView();
    clear();
    setPad(undefined);
    setOptions({});
    switchMode(m);
    view(active);
    advanced(false);
  }
  function preview(text = amount) {
    clear();
    setPad(undefined);
    try {
      const n = Number(text.replace(',', '.')) - (shape && absolute && base ? base.value : 0);
      const r = shape
        ? construct(state, active, task, n, refs, level, share, Number(blend.replace(',', '.')))
        : trueEnd(state, seam!.id, end, tangent, Number(reach.replace(',', '.')));
      show(r);
    } catch (e) {
      warn(problem(e));
    }
  }
  useEffect(() => {
    setOptions({});
    setComparing(false);
    if (mode !== 'Balance' || !seam || !see?.row) return;
    let cancelled = false;
    let timer: number;
    let i = 0;
    function next() {
      const c = choices[i++];
      if (!c || cancelled) return;
      let result: Trial | string;
      try {
        result = balance(state, active, seam!.id, c, skipped, tolerance);
      } catch (e) {
        result = problem(e);
      }
      if (cancelled) return;
      setOptions((prev) => ({ ...prev, [c]: result }));
      timer = window.setTimeout(next, 16);
    }
    timer = window.setTimeout(next, 50);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    state.plan,
    mode,
    seam?.id,
    JSON.stringify([...skipped]),
    tolerance.unit,
    tolerance.limit,
    active,
  ]);
  useLayoutEffect(() => {
    const cancel = () => resetTouch();
    window.addEventListener('blur', cancel);
    window.addEventListener('resize', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      window.removeEventListener('resize', cancel);
    };
  }, []);
  useLayoutEffect(() => {
    cancelFitting.current = () => {
      if (grip.current) resetTouch();
      else if (pad !== undefined) setPad(undefined);
      else if (compare) originalOnly(false);
      else if (result || error) clear();
      else return false;
      return true;
    };
    return () => {
      cancelFitting.current = undefined;
    };
  });
  const allowDirect = shape && task !== 'chest' && task !== 'waist';
  function tap(p: Point, unit: number) {
    if (!shape || task === 'chest' || grip.current) return;
    if (task === 'waist') {
      clear();
      setLevel(p.y);
      return;
    }
    if (!manual && auto.length) return;
    const closest = ring.reduce((a, b) => (dist(p, a.pointMm) < dist(p, b.pointMm) ? a : b));
    if (dist(p, closest.pointMm) > 24 * unit) return;
    clear();
    pick(manual?.length === 1 ? [manual[0]!, closest.vertexId] : [closest.vertexId]);
  }
  const reading = base ? value(base.value, deg) : '';
  const tip =
    task === 'waist'
      ? 'Tap the waist level · drag to change width'
      : task === 'chest'
        ? 'Full chest · front and back'
        : !refs
          ? manual?.length === 1
            ? 'Tap the point to move'
            : 'Tap the fixed reference on the outline'
          : task === 'armhole' && active === 'BP_1'
            ? 'Back below yoke · drag the underarm'
            : task === 'sleeveLength'
              ? 'Cap to cuff · drag the cuff'
              : task === 'shoulderLength'
                ? 'Neck to tip · slope stays fixed'
                : task === 'hem'
                  ? 'Drag the hem point'
                  : 'Drag the solid point or enter a change';
  const firstTap =
    manual?.length === 1 ? ring.find((v) => v.vertexId === manual[0])?.pointMm : undefined;
  const points =
    shape && task === 'chest' ? base?.spans.map((s) => s.pieceId) ?? [] : shape ? [] : ids;
  const axis = base?.axis;
  function offset(point: Point) {
    if (!base || !span) return 0;
    const { a, b } = orient(base.spans[0]!);
    if (axis === 'distance')
      return ((point.x - b.x) * (b.x - a.x) + (point.y - b.y) * (b.y - a.y)) / base.value;
    if (axis === 'angle')
      return (Math.atan2(a.y - point.y, Math.abs(point.x - a.x)) * 180) / Math.PI - base.value;
    const dir = axis === 'x' ? 'x' : 'y';
    const sign = Math.sign(b[dir] - a[dir]) || (dir === 'x' ? 1 : -1);
    return (
      (point[dir] - b[dir]) *
      sign *
      ((task === 'sleeve' || task === 'waist') && share === 'both' ? 2 : 1)
    );
  }
  const instruction = shape
    ? task === 'waist' && !base
      ? 'Tap a clear level crossing the two sides. Check dart legs.'
      : task === 'chest' && !base
        ? 'Choose a shirt with a verified placket and side seams.'
        : tip
    : !seam
      ? 'No linked seam on this pattern.'
      : join
        ? joint
          ? 'Join angle ' + value(joining?.joint?.gapDegrees ?? joint.gapDegrees, true)
          : 'Check both stitch lines before blending.'
        : see
          ? seamHeadline(namedSeam(shown ?? see, name))
          : 'This seam has no verified length.';
  const link = seam && ids.length === 2;
  const peer = mode === 'Balance' && wide && link ? ids[1] : undefined;
  const darts =
    shape &&
    candidate.authoredDarts?.filter((v) => v.dart.pieceId === focus && v.dart.kind === 'edge');
  const flat = useMemo(
    () =>
      folded && shape
        ? safe(() =>
            closedDartPreview(
              candidate,
              focus,
              shownPrecisionCut(candidate, candidate.pieces.find((v) => v.pieceId === focus)!),
            ),
          )
        : undefined,
    [folded, shape, candidate, focus],
  );
  const foldOk =
    darts && darts.length > 0 && flat?.outline && darts.every((v) => flat.closed.has(v.dart.id));
  const preferred =
    choices.every((k) => options[k]) && see && !seamWithinTolerance(see, tolerance)
      ? rankCorrections(options)[0]
      : undefined;
  const modeHelp =
    instruction === 'Within tolerance'
      ? ''
      : mode === 'Balance' && shown && seamWithinTolerance(shown, tolerance)
        ? 'Within tolerance · '
        : '';
  return (
    <section
      data-fit-board={mode}
      aria-label='Fit pattern'
      className='flex min-h-0 flex-1 flex-col bg-bgColor text-small'
    >
      <header className='flex shrink-0 items-center border-b border-borderColor'>
        <Command label='Back to contour' onClick={close}>
          ← Edit
        </Command>
        {(Object.keys(modes) as FitMode[]).map((k) => (
          <Command
            key={k}
            pressed={mode === k}
            onClick={() => {
              if (k !== mode) changeMode(k);
            }}
          >
            {modes[k]}
          </Command>
        ))}
        <div className='ml-auto'>
          <Command label='Fit drawing' onClick={resetView}>
            ⛶
          </Command>
        </div>
      </header>
      <div data-fit-work='' className='flex min-h-0 flex-1'>
        <div className='flex min-w-0 flex-1 flex-col'>
          <div className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-borderColor px-1'>
            {shape ? (
              <Select
                native
                className='min-w-0 flex-1 text-small'
                aria-label='Fitting operation'
                value={task}
                onChange={(e) => {
                  clear();
                  resetView();
                  chooseTask(e.target.value as Task);
                  choose(0);
                  pick(undefined);
                  enter('');
                  setAbsolute(false);
                  setPad(undefined);
                  distribute('both');
                  view(active);
                  advanced(false);
                }}
              >
                {(Object.keys(tasks) as Task[]).map((k) => (
                  <option key={k} value={k}>
                    {tasks[k]}
                  </option>
                ))}
              </Select>
            ) : (
              <Select
                native
                aria-label='Sewing seam'
                className='min-w-0 flex-1 text-small'
                value={seam?.id ?? ''}
                onChange={(e) => {
                  clear();
                  resetView();
                  if (e.target.value !== seam?.id) setOptions({});
                  chooseSeam(e.target.value);
                  pivot('start');
                  view(active);
                  fix('blend');
                  setPad(undefined);
                }}
              >
                {seams.map((s) => (
                  <option value={s.id} key={s.id}>
                    {seamLabel(s.name)}
                  </option>
                ))}
              </Select>
            )}
            {shape && auto.length > 1 && (
              <Command
                onClick={() => {
                  clear();
                  choose((preset + 1) % auto.length);
                  pick(undefined);
                }}
              >
                Side {preset + 1}/{auto.length}
              </Command>
            )}
            {allowDirect && (
              <Command
                label='Choose reference points'
                pressed={!!manual}
                onClick={() => {
                  clear();
                  pick(manual && auto.length ? undefined : []);
                  setPad(undefined);
                }}
              >
                Points
              </Command>
            )}
            {join && (
              <Command
                label='Switch seam end'
                onClick={() => {
                  clear();
                  pivot(end === 'start' ? 'end' : 'start');
                  resetView();
                }}
              >
                {ends?.[end] ?? end} ⇄
              </Command>
            )}
            {result && (
              <Command
                label='Compare original'
                pressed={compare}
                onClick={() => originalOnly(!compare)}
              >
                {compare ? 'After' : 'Before'}
              </Command>
            )}
          </div>
          <div className='flex min-h-0 flex-1' data-fit-paper=''>
            {canvas({
              id: peer ? ids[0]! : focus,
              source: original,
              fixture: candidate,
              fit,
              cameras,
              active: true,
              activate: () => {},
              interrupt: resetTouch,
              inspect: [],
              aligned: joining,
              change: shown,
              pick: tap,
              handles: (unit) => (
                <g>
                  {shape && (
                    <polyline
                      pointerEvents='none'
                      points={coords(
                        material(candidate, focus)
                          .ring.map((v) => v.pointMm)
                          .concat([material(candidate, focus).ring[0]!.pointMm]),
                      )}
                      stroke={ink}
                      strokeWidth={unit * 1.35}
                      fill='none'
                    />
                  )}
                  {shape &&
                    task === 'waist' &&
                    candidate.authoredDarts
                      ?.filter((d) => d.dart.pieceId === focus)
                      .map((d) => (
                        <polyline
                          key={d.dart.id}
                          fill='none'
                          pointerEvents='none'
                          stroke='var(--color-textColor)'
                          strokeWidth={unit}
                          points={coords(dartPaths(d))}
                        />
                      ))}
                  {foldOk && (
                    <polygon
                      data-folded-cut=''
                      fill='none'
                      stroke='var(--color-textColor)'
                      strokeDasharray={unit * 5}
                      strokeWidth={unit * 1.5}
                      points={coords(flat!.outline!)}
                      pointerEvents='none'
                    />
                  )}
                  {join &&
                    comb &&
                    joining?.joint?.sides.map((s) => (
                      <path
                        data-curve-comb=''
                        key={s.pieceId}
                        pointerEvents='none'
                        d={combPath(s.before)}
                        transform={
                          s.pieceId === joining.fixed.id ? undefined : joining.transform.svg
                        }
                        fill='none'
                        stroke={s.pieceId === joining.fixed.id ? 'var(--color-textColor)' : ink}
                        strokeWidth={unit}
                      />
                    ))}
                  {shape && firstTap && (
                    <circle
                      pointerEvents='none'
                      cx={firstTap.x}
                      cy={-firstTap.y}
                      r={unit * 5}
                      fill={ink}
                    />
                  )}
                  {shape && span && current && (
                    <Dimension
                      unit={unit}
                      measure={current}
                      a={span.a}
                      b={drag ?? span.b}
                      text={
                        drag
                          ? value(base!.value + offset(drag), deg)
                          : value(
                              current.spans.length > 1 ? dist(span.a, span.b) : current.value,
                              deg,
                            )
                      }
                    />
                  )}
                  {shape && span && (allowDirect || task === 'waist') && !compare && (
                    <circle
                      data-fit-grip=''
                      cx={(drag ?? span.b).x}
                      cy={-(drag ?? span.b).y}
                      r={unit * 19}
                      fill='transparent'
                      style={{ cursor: 'grab' }}
                      onPointerDown={(e) => {
                        if (e.button !== 0 || !e.isPrimary || grip.current) return;
                        const matrix = e.currentTarget.ownerSVGElement?.getScreenCTM();
                        if (!matrix) return;
                        const start = new DOMPoint(e.clientX, e.clientY).matrixTransform(
                          matrix.inverse(),
                        );
                        grip.current = {
                          id: e.pointerId,
                          start: { x: start.x, y: -start.y },
                          at: span.b,
                        };
                        e.currentTarget.setPointerCapture(e.pointerId);
                        e.stopPropagation();
                      }}
                      onPointerMove={(e) => {
                        const grab = grip.current,
                          matrix = e.currentTarget.ownerSVGElement?.getScreenCTM();
                        if (!grab || e.pointerId !== grab.id || !matrix) return;
                        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
                          matrix.inverse(),
                        );
                        ghost({
                          x: grab.at.x + (axis === 'y' ? 0 : p.x - grab.start.x),
                          y: grab.at.y + (axis === 'x' ? 0 : -p.y - grab.start.y),
                        });
                      }}
                      onPointerUp={(e) => {
                        if (e.pointerId !== grip.current?.id) return;
                        if (drag && dist(grip.current.at, drag) > unit * 2) {
                          const next = String(
                            Number((offset(drag) + (absolute ? base!.value : 0)).toFixed(2)),
                          );
                          enter(next);
                          preview(next);
                        }
                        resetTouch();
                      }}
                      onPointerCancel={resetTouch}
                      onLostPointerCapture={resetTouch}
                    />
                  )}
                </g>
              ),
            })}
            {peer &&
              canvas({
                id: peer,
                source: original,
                fixture: candidate,
                fit,
                cameras,
                active: true,
                activate: () => {},
                interrupt: resetTouch,
                inspect: [],
                change: shown,
                handles: () => null,
              })}
          </div>
          <div
            data-fit-pair={peer ? 'both' : undefined}
            className='flex shrink-0 items-center overflow-x-auto border-t border-borderColor'
          >
            {points.length ? (
              points.map((id) => (
                <Command
                  key={id}
                  pressed={focus === id}
                  label={'View ' + name(id)}
                  onClick={() => {
                    view(id);
                    resetView();
                  }}
                >
                  <span className='normal-case'>
                    {name(id)}
                    {mode === 'Balance' && shown?.row
                      ? ' · ' + mm(id === ids[0] ? shown.row.a : shown.row.b)
                      : ''}
                  </span>
                </Command>
              ))
            ) : (
              <span className='px-2 py-1'>
                {name(focus)} · {sewing ? 'Stitch line' : 'Cut line'}
              </span>
            )}
            {shape && base && (
              <span className='ml-auto whitespace-nowrap px-2 tabular-nums'>
                {reading}
                {result ? ' → ' + value(result.after, deg) : ''}
              </span>
            )}
            {darts && darts.length > 0 && (
              <Command pressed={folded} onClick={() => setFolded(!folded)}>
                Fold darts
              </Command>
            )}
            {join && result && (
              <span className='ml-auto whitespace-nowrap px-2'>
                {value(result.before, !!result.unit)} → {value(result.after, !!result.unit)}
              </span>
            )}
          </div>
        </div>
        <div data-fit-pad='' ref={keypad} />
        <div data-fit-controls='' className='flex shrink-0 flex-col'>
          <div className='px-2 py-1' role='status'>
            {modeHelp}
            {instruction}
          </div>
          {shape &&
            task === 'waist' &&
            span &&
            current &&
            dist(span.a, span.b) - current.value > 0.01 && (
              <div className='px-2 py-1'>
                Dart intake {mm(dist(span.a, span.b) - current.value)} deducted at this level
              </div>
            )}
          {folded && darts && darts.length > 0 && (
            <div className='px-2 py-1'>
              {foldOk ? 'Dashed cut · darts closed' : 'Cannot fold all darts here.'}
            </div>
          )}
          {mode === 'Balance' && link && (
            <>
              {(!comparing || !see?.row) && (
                <div data-fit-options=''>
                  {choices.map((c, i) => {
                    const item = options[c],
                      ok = typeof item === 'object';
                    return (
                      <Command
                        key={c}
                        disabled={!item}
                        pressed={choice === c}
                        label={'Adjust ' + (ids[i] ? name(ids[i]!) : 'both sides')}
                        onClick={() => chooseFix(c)}
                      >
                        <span className='flex flex-col normal-case'>
                          <span>{ids[i] ? name(ids[i]!) : 'Share'}</span>
                          <span className='text-labelColor'>
                            {!see?.row
                              ? 'Check join'
                              : !item
                                ? '…'
                                : ok
                                  ? item.correction?.notch
                                    ? 'Notch ' + signed(item.correction.changes[0]!)
                                    : i === 2
                                      ? item.correction?.changes
                                          .map((n) => signed(n).replace(' mm', ''))
                                          .join(' / ') + ' mm'
                                      : signed(item.correction!.changes[i]!)
                                  : 'Unavailable'}
                          </span>
                        </span>
                      </Command>
                    );
                  })}
                </div>
              )}
              <div
                data-compare-actions=''
                className='flex items-center justify-between border-t border-borderColor'
              >
                <Command
                  label='Compare corrections'
                  pressed={comparing}
                  disabled={!see?.row}
                  onClick={() => setComparing(!comparing)}
                >
                  {comparing ? 'Hide comparison' : 'Compare fixes'}
                </Command>
                <span className='px-2 text-labelColor'>{original.projection.sizeToken} only</span>
              </div>
              {comparing && see?.row && (
                <CorrectionComparison
                  options={options}
                  labels={[name(ids[0]!), name(ids[1]!), 'Share']}
                  choice={choice}
                  pick={chooseFix}
                />
              )}
              {preferred &&
                !choice &&
                !preferred.risk &&
                !preferred.unverifiedEnds &&
                !comparing && (
                  <div className='px-2 py-1 text-labelColor'>
                    {preferred.newGaps
                      ? 'Check adjacent seams'
                      : 'Least impact · ' +
                        (preferred.choice === 'both'
                          ? 'Share'
                          : name(ids[choices.indexOf(preferred.choice)]!))}
                  </div>
                )}
              {result?.correction?.allowanceWarnings.map((label, i) => (
                <div key={i} className='px-2 py-1 text-error'>
                  {label}
                </div>
              ))}
              {!!result?.correction?.unverifiedEnds && (
                <div className='px-2 py-1'>Join angle unavailable · check True seam</div>
              )}
              {result?.correction && result.correction.angleIncrease > 0.25 && (
                <div className='px-2 py-1 text-error'>
                  Join angle +{value(result.correction.angleIncrease, true)} · check True seam
                </div>
              )}
              {result?.correction &&
                (result.correction.newGaps > 0 || result.correction.risk > 0) && (
                  <div className='px-2 py-1 text-error'>
                    Review {result.correction.newGaps + result.correction.risk} linked changes
                  </div>
                )}
            </>
          )}
          {join && link && (
            <div className='flex overflow-x-auto'>
              {(['blend', 'keep-a', 'keep-b'] as const).map((v, i) => (
                <Command
                  key={v}
                  pressed={tangent === v}
                  onClick={() => {
                    clear();
                    fix(v);
                  }}
                >
                  {i === 0 ? 'Blend both' : 'Fix ' + name(ids[i - 1]!)}
                </Command>
              ))}
            </div>
          )}
          {join && joining?.joint && seam && (
            <div className='flex items-center overflow-x-auto'>
              <Command pressed={comb} onClick={() => setComb(!comb)}>
                Curvature
              </Command>
              <Command
                label='Check folded allowance'
                onClick={() => {
                  clear();
                  setPad(undefined);
                  try {
                    show(matchFold(state, seam.id, end, focus));
                  } catch (e) {
                    warn(problem(e));
                  }
                }}
              >
                Fold corner
              </Command>
            </div>
          )}
          {shape && split && (
            <div className='flex overflow-x-auto'>
              {(['both', 'first', 'second'] as const).map((key, i) => (
                <Command
                  key={key}
                  pressed={key === share}
                  onClick={() => {
                    clear();
                    distribute(key);
                  }}
                >
                  {i === 0
                    ? 'Both'
                    : task === 'chest'
                      ? i === 1
                        ? 'Front'
                        : 'Back'
                      : task === 'sleeve'
                        ? i === 1
                          ? 'First'
                          : 'Second'
                        : i === 1
                          ? 'Left'
                          : 'Right'}
                </Command>
              ))}
            </div>
          )}
          {(shape || join) && (
            <div data-fit-input='' className='flex items-center gap-1 px-1'>
              {shape && !extra && (
                <Command
                  label='Switch change and target'
                  pressed={absolute}
                  onClick={() => {
                    clear();
                    enter('');
                    setAbsolute(!absolute);
                    setPad(undefined);
                  }}
                >
                  {absolute ? 'Target' : 'Change'}
                </Command>
              )}
              <Fields
                touch={touch}
                items={[
                  {
                    label: shape && !extra ? (deg ? '°' : 'mm') : 'mm',
                    unit: shape && !extra && deg ? '°' : 'mm',
                    description:
                      shape && !extra ? (absolute ? 'Target' : 'Change') : 'Blend distance',
                    value: join ? reach : extra ? blend : amount,
                    update: (t) => {
                      clear();
                      (join ? length : extra ? influence : enter)(t);
                    },
                  },
                ]}
                pad={pad}
                onPad={setPad}
                right={side}
                flip={() => flip(!side)}
                keypadHost={keypad.current}
              />
              {shape && task !== 'chest' && task !== 'sleeve' && (
                <Command
                  label='Switch change and reach'
                  pressed={extra}
                  onClick={() => {
                    advanced(!extra);
                    setPad(undefined);
                  }}
                >
                  {extra ? (absolute ? 'Target ' : 'Change ') + (amount || '—') : 'Reach ' + blend}
                </Command>
              )}
              {join && <span className='text-labelColor'>Blend length</span>}
              <div className='ml-auto'>
                <Command
                  label='Preview fitting'
                  disabled={shape ? !base || !amount : !joint || !joining}
                  onClick={() => preview()}
                >
                  Preview
                </Command>
              </div>
            </div>
          )}
          {(error || message) && (
            <div className='px-2 py-1 text-error' role='alert'>
              {error || message}
            </div>
          )}
          {result && (
            <div
              className='flex items-center justify-between border-t border-borderColor'
              data-fit-result=''
            >
              <span className='px-2 py-1 text-highlightColor'>
                {compare ? 'Original · ' : ''}
                {result.description} {value(result.before, !!result.unit)} →{' '}
                {value(result.after, !!result.unit)}
              </span>
              {!wide && hints.length > 1 && (
                <Command
                  label='Next consequence'
                  onClick={() => index((readout + 1) % hints.length)}
                >
                  {readout + 1}/{hints.length} →
                </Command>
              )}
            </div>
          )}
          {result && !compare && (chain || impacts.some((i) => i.worsened)) && (
            <div className='flex items-center overflow-x-auto border-t border-borderColor'>
              <Command
                label='Preview linked fixes'
                onClick={() => {
                  warn('');
                  index(0);
                  if (chain) {
                    show(chain.prior);
                    restore(undefined);
                    return;
                  }
                  try {
                    const group = cascade(
                      state,
                      result.next,
                      focus,
                      skipped,
                      tolerance,
                      result.seam,
                    );
                    restore({ prior: result, labels: group.changes });
                    show({ ...result, next: group.next });
                  } catch (e) {
                    warn(problem(e));
                  }
                }}
              >
                {chain ? 'Undo linked fixes' : 'Preview linked fixes'}
              </Command>
              {chain && <span className='whitespace-nowrap'>{chain.labels.join(' · ')}</span>}
            </div>
          )}
          {result &&
            hints.map((hint, i) => {
              if (!wide && i !== readout) return null;
              const related = impacts[i];
              const follow = related && seams.find((s) => s.id === related.id);
              return (
                <div
                  key={i}
                  className='flex items-center justify-between border-t border-borderColor px-2 py-1'
                >
                  <span className={related?.warning ? 'text-error' : undefined}>{hint}</span>
                  {follow && !compare && follow.id !== result.seam && (
                    <Command
                      label={wide ? 'Keep & check ' + seamLabel(follow.name) : undefined}
                      onClick={() =>
                        keep(
                          result.next,
                          [follow.sideA, follow.sideB].find((s) => s.pieceId === focus)?.pieceId ??
                            follow.sideA.pieceId,
                          follow.id,
                        )
                      }
                    >
                      Keep &amp; check
                    </Command>
                  )}
                </div>
              );
            })}
        </div>
      </div>
      <footer className='flex shrink-0 items-center border-t border-borderColor'>
        <Command onClick={close}>{mode === 'Balance' ? 'Leave as is' : 'Cancel'}</Command>
        {!shape && seam && !result && (
          <Command onClick={() => keep(state, focus, seam.id)}>Edit together</Command>
        )}
        <div className='ml-auto'>
          <Command
            label='Keep fitting'
            main
            disabled={!result || compare}
            onClick={() => result && keep(result.next, focus, result.seam)}
          >
            Keep
          </Command>
        </div>
      </footer>
    </section>
  );
}
// The curvature vector is independent of traversal direction. The same
// physical gain and sampling interval are used on both panels of the join.
function combPath(points: readonly Point[]) {
  let d = '';
  for (let i = 4; i < points.length - 4; i += 5) {
    const a = points[i - 4]!,
      p = points[i]!,
      b = points[i + 4]!;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = dist(a, b),
      l = dist(a, p),
      r = dist(p, b);
    if (Math.min(len, l, r) < 0.001) continue;
    const k = (2 * ((p.x - a.x) * dy - (p.y - a.y) * dx)) / (l * r * len);
    const gain = Math.max(-20, Math.min(20, k * 500)) / len;
    d += 'M' + p.x + ',' + -p.y + 'l' + -gain * dy + ',' + -gain * dx;
  }
  return d;
}
function Dimension({
  unit,
  measure,
  a,
  b,
  text,
}: {
  unit: number;
  measure: Basis;
  a: Point;
  b: Point;
  text: string;
}) {
  const c =
    measure.axis === 'angle' || measure.axis === 'distance'
      ? a
      : measure.axis === 'x'
        ? { x: a.x, y: b.y }
        : { x: b.x, y: a.y };
  return (
    <g pointerEvents='none' data-fit-dimension='' fill='none' stroke={ink} strokeWidth={1.5 * unit}>
      <polyline points={coords([a, c, b])} strokeDasharray={unit * 4} />
      <circle cx={a.x} cy={-a.y} r={5 * unit} fill={paper} />
      <circle cx={b.x} cy={-b.y} r={6 * unit} fill={ink} stroke={paper} />
      <text
        x={(c.x + b.x) / 2}
        y={-(c.y + b.y) / 2 - 10 * unit}
        stroke={paper}
        strokeWidth={unit * 4}
        paintOrder='stroke'
        fill={ink}
        fontSize={unit * 12}
        textAnchor='middle'
      >
        {text}
      </text>
    </g>
  );
}

function CorrectionComparison({
  options,
  labels,
  choice,
  pick,
}: {
  options: Partial<Record<Choice, Trial | string>>;
  labels: string[];
  choice?: Choice;
  pick: (choice: Choice) => void;
}) {
  type Impact = NonNullable<Trial['correction']>;
  const any = (predicate: (item: Impact) => boolean) =>
    Object.values(options).some(
      (item) => typeof item === 'object' && item.correction && predicate(item.correction),
    );
  const metric = (title: string, read: (v: Impact) => ReactNode) => (
    <tr>
      <th scope='row'>{title}</th>
      {choices.map((c) => {
        const item = options[c];
        return (
          <td key={c} data-current={choice === c || undefined}>
            {!item ? (
              '…'
            ) : typeof item === 'string' || !item.correction ? (
              <EmptyCell />
            ) : (
              read(item.correction)
            )}
          </td>
        );
      })}
    </tr>
  );
  const number = (n: number) => String(Number(n.toFixed(2)));
  return (
    <table data-correction-comparison='' aria-label='Correction outcomes in millimetres'>
      <thead>
        <tr>
          <th scope='col'>Preview · mm</th>
          {choices.map((key, i) => (
            <th scope='col' key={key} data-choice={key} data-current={choice === key || undefined}>
              <Command
                label={'Preview correction ' + labels[i]}
                disabled={!options[key]}
                pressed={choice === key}
                onClick={() => pick(key)}
              >
                <span className='whitespace-normal normal-case'>{labels[i]}</span>
              </Command>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {metric('Planned ease', (v) => number(v.ease))}
        {metric('Off plan', (v) => number(v.residual))}
        {any((v) => v.worstSection != null) &&
          metric('Worst interval', (v) =>
            v.worstSection == null ? <EmptyCell /> : number(v.worstSection),
          )}
        {metric('Adjacent · worse', (v) => String(v.newGaps))}
        {any((v) => !!v.existingGaps) && metric('Existing gaps', (v) => String(v.existingGaps))}
        {metric('Angle increase', (v) =>
          v.unverifiedEnds || v.notch ? <EmptyCell /> : number(v.angleIncrease) + '°',
        )}
        {any((v) => v.measures > 0) && metric('Measure Δ sum', (v) => number(v.measures))}
        {any((v) => v.risk > 0) && metric('Other warnings', (v) => String(v.risk))}
      </tbody>
    </table>
  );
}

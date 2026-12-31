import { useGesturePreview } from './use-gesture-preview';
import { previewCopy } from './desk-copy-curve';
import { protections, type Protection } from './desk-protect';
import { easeWalk } from './desk-ease';
import { EaseBar } from './desk-ease-view';
import { ChainInk, ChainControls } from './desk-chain-view';
import {
  lengthsByPiece,
  compound,
  chooseSpans,
  type SpanSelection,
  type SpanAddress,
} from './desk-chain';
import { seamChains } from './seam-chain';
import { AtDrawing, AlignIcon } from './canvas-input';
import { resolveLandmark, waistAnchor, type Landmark } from './desk-landmarks';
import { cascade } from './studio-solve';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dartPaths } from './darts';
import { closedDartPreview } from './canvas-display';
import { shownPrecisionCut } from './precision-pattern-preview';
import { EmptyCell, Select, EnterFullScreenIcon } from 'ui';
import { dist } from 'lib/grade-map/geom';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import type { ShirtPoint as Point } from './fixture';
import { Command, Fields } from './contour-controls';
import { mm, coords, signed } from './contour-review';
import type { BoardDrawing } from './contour-desk';
import type { DeskState } from './contour-session';
import { seamLabel, seamHeadline, seamBrief, namedSeam } from './contour-pair';
import { seamWithinTolerance, type Tolerance } from './contour-seams';
import { prepareWalk, alignSeam, initialAlignment, checkEnd } from './desk-align';
import {
  inspectTrueCurve,
  describeTrueCurveEnds,
  type TrueSeamEnd,
  type TrueTangentMode,
} from './curve-truing';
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
  check?: (
    seam: string | undefined,
    back: () => void,
    balance: (seam: string) => void,
    preview?: DeskState,
  ) => ReactNode;
  name: (id: string) => string;
  skipped: ReadonlySet<string>;
  tolerance: Tolerance;
  message: string;
  close: () => void;
  keep: (next: DeskState, id: string, seam?: string, route?: string[]) => void;
  canvas: (props: BoardDrawing) => ReactNode;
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
  remember,
  cancelFitting,
  state,
  active,
  selected,
  initial,
  check,
  name,
  skipped,
  tolerance,
  keep,
  close,
  canvas,
  message,
}: FitProps & { remember: (task: Task, landmark: Landmark | null) => void }) {
  const original = state.plan.candidate;
  const phone = useMediaQuery(
    '(max-width: 37.49rem), (max-height: 31.25rem) and (max-width: 60rem) and (any-pointer: coarse)',
  );
  const wide = useMediaQuery('(min-width: 52rem), (min-width: 42rem) and (max-height: 31.25rem)');
  const touch = useMediaQuery('(any-pointer: coarse)');
  const [copy, setCopy] = useState(false),
    [mirror, reflect] = useState(false);
  const [editingEase, setEditingEase] = useState(false);
  const [checking, showCheck] = useState(false);
  const [overview, setOverview] = useState(false);
  const [linked, showLinked] = useState<string>();
  const [mode, switchMode] = useState(initial);
  const shape = mode === 'Shape',
    join = mode === 'Join';
  const seams = useMemo(
    () =>
      original.seams
        .filter(
          (s) =>
            !skipped.has(s.id) &&
            (s.sideA.pieceId !== s.sideB.pieceId || compound(s)) &&
            seamChains(s)
              .flat()
              .every((p) => original.pieces.some((v) => v.pieceId === p.pieceId)),
        )
        .sort(
          (a, b) =>
            Number(
              seamChains(b)
                .flat()
                .some((v) => v.pieceId === active),
            ) -
            Number(
              seamChains(a)
                .flat()
                .some((v) => v.pieceId === active),
            ),
        ),
    [original, active, skipped],
  );
  const [key, chooseSeam] = useState(selected);
  const seam = seams.find((s) => s.id === key) ?? seams[0];
  const [easeIndex, pickEase] = useState(0);
  const easeParts = useMemo(
    () => (editingEase && seam ? safe(() => easeWalk(original, seam).sections) : undefined),
    [editingEase, original, seam],
  );
  const [picked, setPicked] = useState<{ seam: string; indices: SpanSelection }>();
  const spans =
    seam && mode === 'Balance' && compound(seam)
      ? picked?.seam === seam.id
        ? picked.indices
        : chooseSpans(seam, active)
      : undefined;
  const ids = seam
    ? seamChains(seam).map((parts, i) => (parts[spans?.[i] ?? 0] ?? parts[0]!).pieceId)
    : [];
  const anchors = state.plan.geometry?.fitLandmarks?.filter((a) => a.pieceId === active);
  const waist = anchors?.find((v) => v.task === 'waist');
  const waistY = waist && resolveLandmark(original, waist)?.level;
  const [task, chooseTask] = useState<Task>(
    () =>
      anchors?.at(-1)?.task ??
      (['armhole', 'sleeve', 'shoulder', 'hem'] as Task[]).find((t) =>
        safe(() => landmarks(original, active, t).length),
      ) ??
      'depth',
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
  const [level, setLevel] = useState(() => (waist ? waistY ?? NaN : waistLevel(original, active)));
  const [manual, pick] = useState<string[]>();
  const [preset, choose] = useState(0);
  const [error, warn] = useState('');
  const [result, show] = useState<Trial>();
  const [chain, restore] = useState<{ prior: Trial; labels: string[] }>();
  const [comb, setComb] = useState(false);
  const [folded, setFolded] = useState(false);
  const [compare, originalOnly] = useState(false);
  const [fit, reset] = useState(0);
  const [drag, ghost] = useGesturePreview<Point>();
  const grip = useRef<{ id: number; start: Point; at: Point; inverse: DOMMatrix } | undefined>(
    undefined,
  );

  const [choice, select] = useState<Choice>();
  const [protect, protectWith] = useState<Protection>('free');
  const [comparing, setComparing] = useState(false);
  const [options, setOptions] = useState<Partial<Record<Choice, Trial | string>>>({});
  const deg = task === 'shoulder';
  const split = ['sleeve', 'waist', 'chest'].includes(task);
  const saved = anchors?.find((a) => a.task === task);
  const resolved = useMemo(() => saved && resolveLandmark(original, saved), [original, saved]);
  const auto = useMemo(() => {
    if (saved && !resolved) return [];
    const proposed = safe(() => landmarks(original, active, task)) ?? [];
    if (!resolved || task === 'waist') return proposed;
    return [resolved, ...proposed.filter((v) => v.from !== resolved.from || v.to !== resolved.to)];
  }, [original, active, task, saved, resolved]);
  const suggested =
    !original.canonicalShirt &&
    !original.gradedShirt &&
    !manual &&
    !!auto[preset] &&
    (!resolved || preset !== 0);
  const refs = manual
    ? manual.length === 2
      ? { from: manual[0]!, to: manual[1]! }
      : undefined
    : auto[preset];
  const base = useMemo(
    () => (shape ? safe(() => basis(original, active, task, refs, level)) : undefined),
    [shape, original, active, task, refs?.from, refs?.to, level],
  );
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
  const relatedSeam = result && seams.find((s) => s.id === linked);
  const relatedChange = useMemo(
    () =>
      relatedSeam && result
        ? safe(
            () =>
              seeSeam(
                compare ? state : result.next,
                relatedSeam.sideA.pieceId,
                relatedSeam.id,
                skipped,
                tolerance,
              ).change,
          )
        : undefined,
    [relatedSeam, result, compare, state, skipped, tolerance],
  );
  const hints = [
    ...impacts.map((v) => {
      const s = seams.find((s) => s.id === v.id);
      if (!s || !v.change.row || !v.warning) return seamLabel(v.label);
      return seamLabel(s.name) + ' · ' + seamHeadline(namedSeam(v.change, name));
    }),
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
    setEditingEase(false);
    pickEase(0);
    setCopy(false);
    restore(undefined);
    show(undefined);
    warn('');
    index(0);
    showLinked(undefined);
    originalOnly(false);
    select(undefined);
  }
  function selectSpan({ side, index }: SpanAddress) {
    if (!seam || !spans) return;
    const target = seamChains(seam)[side][index];
    if (!target) return;
    view(target.pieceId);
    if (spans[side] === index) return;
    clear();
    resetTouch();
    setOptions({});
    previews.current.delete('Balance');
    setPicked({ seam: seam.id, indices: side === 0 ? [index, spans[1]] : [spans[0], index] });
  }
  function selectMember(id: string) {
    if (!seam || !spans || ids.includes(id)) return view(id);
    for (const side of [0, 1] as const) {
      const index = seamChains(seam)[side].findIndex((s) => s.pieceId === id);
      if (index !== -1) return selectSpan({ side, index });
    }
  }
  function chooseFix(c: Choice) {
    const item = options[c];
    setComparing(false);
    clear();
    select(c);
    if (typeof item === 'object') {
      show(item);
      view(ids[choices.indexOf(c)] ?? first);
      resetTouch();
    } else if (item) warn(item);
  }
  function resetTouch() {
    grip.current = undefined;
    ghost(undefined);
  }
  function sample(e: { pointerId: number; clientX: number; clientY: number }) {
    const grab = grip.current;
    if (!grab || e.pointerId !== grab.id) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(grab.inverse);
    return {
      x: grab.at.x + (axis === 'y' ? 0 : p.x - grab.start.x),
      y: grab.at.y + (axis === 'x' ? 0 : -p.y - grab.start.y),
    };
  }
  function resetView() {
    resetTouch();
    reset((v) => v + 1);
  }
  const previews = useRef(
    new Map<
      FitMode,
      {
        result: typeof result;
        chain: typeof chain;
        choice: typeof choice;
        who: string;
        seam?: string;
      }
    >(),
  );
  function changeMode(m: FitMode) {
    previews.current.set(mode, { result, chain, choice, who, seam: seam?.id });
    resetTouch();
    clear();
    setPad(undefined);
    setOptions({});
    switchMode(m);
    const previous = previews.current.get(m);
    if (
      previous &&
      previous.result?.description !== 'Stitch length' &&
      (m === 'Shape' || previous.seam === seam?.id)
    ) {
      show(previous.result);
      restore(previous.chain);
      select(previous.choice);
      view(previous.who);
    } else view(active);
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
  // The three corrections can be expensive on graded pieces. Keep just
  // the current pair while inspecting its joint, preview or findings.
  const trials = useMemo<Partial<Record<Choice, Trial | string>>>(
    () => ({}),
    [
      state.plan,
      protect,
      spans?.[0],
      spans?.[1],
      seam?.id,
      active,
      JSON.stringify([...skipped]),
      tolerance.unit,
      tolerance.limit,
    ],
  );
  // The unedited pair determines whether a correction is needed. A successful
  // preview must not hide its own alternatives or lose the current choice.
  const optional = !!see?.row && seamWithinTolerance(see, tolerance);
  const showFixes = !optional || comparing || !!choice || !!result;
  useEffect(() => setComparing(false), [seam?.id, mode, state.plan]);
  useEffect(() => {
    setOptions({});
    if (!showFixes || editingEase || copy || checking || mode !== 'Balance' || !seam || !see?.row)
      return;
    setOptions({ ...trials });
    const pending = choices.filter((c) => !trials[c]);
    let timer: number;
    function next() {
      const c = pending.shift();
      if (!c) return;
      try {
        trials[c] = balance(state, active, seam!.id, c, skipped, tolerance, protect, spans);
      } catch (e) {
        trials[c] = problem(e);
      }
      setOptions({ ...trials });
      if (pending.length) timer = window.setTimeout(next, 32);
    }
    if (pending.length) timer = window.setTimeout(next, 100);
    return () => clearTimeout(timer);
  }, [editingEase, copy, checking, mode, trials, !!see?.row, showFixes]);
  useLayoutEffect(() => {
    const cancel = () => resetTouch();
    window.addEventListener('blur', cancel);
    window.addEventListener('resize', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      window.removeEventListener('resize', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, []);
  useLayoutEffect(() => {
    cancelFitting.current = () => {
      if (checking) showCheck(false);
      else if (editingEase || copy) clear();
      else if (grip.current) resetTouch();
      else if (pad !== undefined) setPad(undefined);
      else if (comparing) setComparing(false);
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
  const prominent = useMemo(() => {
    const keys = new Set(auto.flatMap((v) => [v.from, v.to]));
    return ring.filter((v, i) => {
      if (keys.has(v.vertexId)) return true;
      const a = ring[(i + ring.length - 1) % ring.length]!.pointMm,
        b = ring[(i + 1) % ring.length]!.pointMm,
        p = v.pointMm;
      const size = dist(a, p) * dist(b, p);
      return size > 0 && ((p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)) / size < 0.9;
    });
  }, [auto, ring]);
  function tap(p: Point, unit: number) {
    if (!shape || task === 'chest' || grip.current) return;
    if (task === 'waist') {
      clear();
      setLevel(p.y);
      return;
    }
    if (!manual && auto.length) return;
    const visible = prominent.filter((v) => dist(v.pointMm, p) < (touch ? 9 : 4) * unit);
    const closest = (visible.length ? visible : ring).reduce((a, b) =>
      dist(p, a.pointMm) < dist(p, b.pointMm) ? a : b,
    );
    if (dist(p, closest.pointMm) > 24 * unit) return;
    clear();
    if (manual?.length === 1 && manual[0] === closest.vertexId) {
      warn('Choose a different point to move.');
      return;
    }
    pick(manual?.length === 1 ? [manual[0]!, closest.vertexId] : [closest.vertexId]);
  }

  function setReference(remove = false) {
    try {
      const anchor = remove
        ? null
        : task === 'waist'
          ? waistAnchor(original, active, level)
          : refs
            ? { pieceId: active, task, sewing, from: refs.from, to: refs.to }
            : undefined;
      if (anchor === undefined) return;
      clear();
      previews.current.clear();
      remember(task, anchor);
      choose(0);
      pick(undefined);
      if (remove && task === 'waist') setLevel(waistLevel(original, active));
    } catch (e) {
      warn(problem(e));
    }
  }
  const selecting = allowDirect && !refs;
  const tip =
    task === 'waist'
      ? 'Tap the waist level · drag to change width'
      : task === 'chest'
        ? 'Full chest · front and back'
        : !refs
          ? manual?.length === 1
            ? 'Tap the point to move'
            : saved && !resolved
              ? 'Reference missing. Tap the fixed point again.'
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
      ? !Number.isFinite(level)
        ? 'Waist reference lost. Tap the waist level again.'
        : 'Tap a clear level crossing the two sides. Check dart legs.'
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
  const jointSides = useMemo(() => {
    const currentSeam = candidate.seams.find((v) => v.id === seam?.id);
    if (!joining?.joint || !currentSeam) return;
    return safe(() =>
      inspectTrueCurve(candidate, currentSeam, end, Number(reach.replace(',', '.'))),
    )?.sides;
  }, [joining, candidate, seam, end, reach]);
  const endpoints = useMemo(
    () =>
      join && seam
        ? (['start', 'end'] as const).map((key) => {
            const point = checkEnd(candidate, seam.id, key)?.sides.find(
              (side) => side.pieceId === focus,
            )?.anchor;
            const label = ends?.[key]?.split(' · ')[0];
            return { key, point, label };
          })
        : [],
    [join, seam, candidate, focus, ends],
  );
  function pickEnd(key: TrueSeamEnd) {
    if (key !== end) {
      clear();
      pivot(key);
    }
    setPad(undefined);
    setOverview(false);
    showLinked(undefined);
    resetView();
  }
  const endName = (key: TrueSeamEnd) => {
    const endpoint = endpoints.find((v) => v.key === key);
    const other = endpoints.find((v) => v.key !== key);
    if (endpoint?.label && endpoint.label !== other?.label && !endpoint.label.endsWith('of seam'))
      return endpoint.label;
    if (endpoint?.point && other?.point) {
      const dx = endpoint.point.x - other.point.x,
        dy = endpoint.point.y - other.point.y;
      return Math.abs(dx) > Math.abs(dy)
        ? dx < 0
          ? 'Left end'
          : 'Right end'
        : dy < 0
          ? 'Lower end'
          : 'Upper end';
    }
    return key === 'start' ? 'First end' : 'Other end';
  };
  const blends = ['blend', 'keep-a', 'keep-b'] as const;
  const blendTitle = (i: number) => (i === 0 ? 'Blend both' : 'Fix ' + name(ids[i - 1]!));
  function setBlend(v: TrueTangentMode) {
    clear();
    fix(v);
  }
  const follow = impacts[readout] && seams.find((s) => s.id === impacts[readout]?.id);
  const alignmentButton = join && joining && (
    <Command
      pressed={!overview && !relatedSeam}
      label={overview || relatedSeam ? 'Align seam' : 'Show whole pieces'}
      onClick={() => {
        if (relatedSeam) showLinked(undefined);
        setOverview(!overview && !relatedSeam);
      }}
    >
      <AlignIcon />
      {overview || relatedSeam ? 'Align' : 'Pieces'}
    </Command>
  );
  const summary = result && (
    <span data-fit-result='' className='tabular-nums'>
      {compare ? 'Original · ' : ''}
      {result.description} {value(result.before, !!result.unit)} →{' '}
      {value(result.after, !!result.unit)}
    </span>
  );
  const metric = join ? result?.description ?? 'Join angle' : tasks[task];
  const reading = result?.before ?? (join ? joint?.gapDegrees : base?.value);
  const angleUnit = result ? !!result.unit : join || deg;
  const entryMode = absolute ? 'Target' : 'Change';
  const unitLabel = shape && !extra && deg ? '°' : 'mm';
  const smoothing = phone ? 'Smooth' : 'Smooth over';
  const smoothHint =
    task === 'hem' || task === 'sleeveLength'
      ? 'The shift fades out above the hem.'
      : task === 'waist'
        ? 'Shift fades above and below the waist.'
        : 'Shift fades out on both sides of the point.';
  const showTrial = join ? 'Show blend' : 'Show change';
  const optionBar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = optionBar.current;
    const paper = row?.closest('[data-fit-work]')?.querySelector('svg[data-desk-piece]');
    if (!row || !paper) return;
    function sort() {
      const centers = ids.map(
        (id) =>
          paper
            ?.querySelector('[data-layout-name="' + CSS.escape(id) + '"]')
            ?.getBoundingClientRect().x,
      );
      if (centers[0] !== undefined && centers[1] !== undefined && row)
        row.dataset.reversed = String(centers[0] > centers[1]);
    }
    sort();
    const observer = new MutationObserver(sort);
    observer.observe(paper, {
      attributes: true,
      subtree: true,
      childList: true,
      attributeFilter: ['transform', 'viewBox'],
    });
    return () => observer.disconnect();
  }, [
    mode,
    seam,
    comparing,
    checking,
    linked,
    showFixes,
    editingEase,
    copy,
    spans?.[0],
    spans?.[1],
  ]);
  const adjustments =
    mode === 'Balance' && link && showFixes && see?.row ? (
      <div data-fit-options='' ref={optionBar}>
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
    ) : null;
  if (checking && check)
    return check(
      shape ? selected : seam?.id,
      () => showCheck(false),
      (id) => {
        showCheck(false);
        if (mode !== 'Balance') changeMode('Balance');
        if (id !== seam?.id) {
          clear();
          chooseSeam(id);
          view(active);
          setOptions({});
        }
      },
      compare ? undefined : result?.next,
    );
  return (
    <section
      data-fit-inline=''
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
        {check && (
          <Command label='Check pattern' onClick={() => showCheck(true)}>
            Check
          </Command>
        )}

        <div data-fit-select=''>
          {shape ? (
            <Select
              native
              className='min-w-0 flex-1 text-small'
              aria-label='Fitting operation'
              value={task}
              onChange={(e) => {
                clear();
                resetTouch();
                chooseTask(e.target.value as Task);
                if (e.target.value === 'waist')
                  setLevel(waist ? waistY ?? NaN : waistLevel(original, active));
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
                resetTouch();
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
          {mode === 'Balance' && link && !spans && (
            <Command
              label='Copy seam curve'
              pressed={copy}
              onClick={() => {
                clear();
                setComparing(false);
                setCopy(!copy);
                reflect(false);
              }}
            >
              Curve
            </Command>
          )}
          {mode === 'Balance' && seam && state.plan.ease && (
            <Command
              label='Plan seam ease'
              pressed={editingEase}
              onClick={() => {
                clear();
                setComparing(false);
                setEditingEase(!editingEase);
              }}
            >
              Ease
            </Command>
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
          {mode === 'Balance' && result && (
            <Command
              label='Compare original'
              pressed={compare}
              onClick={() => originalOnly(!compare)}
            >
              {compare ? 'After' : 'Before'}
            </Command>
          )}
        </div>
      </header>
      <div
        data-fit-work=''
        data-dragging={drag ? '' : undefined}
        className='relative flex min-h-0 flex-1'
      >
        <div className='flex min-h-0 flex-1' data-fit-paper=''>
          {canvas({
            id: focus,
            companions: relatedSeam
              ? [
                  ...points,
                  relatedSeam.sideA.pieceId,
                  relatedSeam.sideB.pieceId,
                  ...(relatedSeam.sideATail ?? []).map((v) => v.pieceId),
                  ...(relatedSeam.sideBTail ?? []).map((v) => v.pieceId),
                ]
              : points,
            seamId: shape ? undefined : seam?.id,
            annotate: easeParts
              ? (part, unit) => (
                  <g pointerEvents='none' data-ease-section={easeIndex}>
                    {easeParts
                      .filter((_, i) => easeIndex === i || easeIndex === easeParts.length)
                      .flatMap((s) => [...s.a, ...s.b])
                      .filter((r) => r.pieceId === part)
                      .map(({ stations }, i) => {
                        const path = stations.map((s) => s.pointMm);
                        return (
                          <g key={i}>
                            <polyline
                              stroke={ink}
                              strokeWidth={3 * unit}
                              fill='none'
                              points={coords(path)}
                            />
                            {[path[0]!, path.at(-1)!].map((p, j) => (
                              <circle
                                key={j}
                                cx={p.x}
                                cy={-p.y}
                                r={5 * unit}
                                fill={paper}
                                stroke={ink}
                                strokeWidth={2 * unit}
                              />
                            ))}
                          </g>
                        );
                      })}
                  </g>
                )
              : spans && shown?.row && !shown.row.passes
                ? (id, unit) => (
                    <ChainInk row={shown.row!} id={id} unit={unit} focus={focus} selected={spans} />
                  )
                : undefined,
            choosePiece: copy ? undefined : selectMember,
            canEdit:
              !result &&
              !editingEase &&
              !copy &&
              (mode === 'Balance' ||
                (join && overview) ||
                (shape && (task === 'chest' || (allowDirect && !manual && !!auto.length)))),
            relatedChange,
            lengths:
              spans && shown?.row
                ? lengthsByPiece(shown.row, mm)
                : !shape && shown?.row
                  ? new Map([
                      [ids[0]!, mm(shown.row.a)],
                      [ids[1]!, mm(shown.row.b)],
                    ])
                  : undefined,
            source: original,
            fixture: candidate,
            fit,
            active: true,
            activate: () => {},
            interrupt: resetTouch,
            inspect: [],
            aligned: overview || relatedSeam ? undefined : joining,
            change: editingEase ? undefined : shown,
            hideSeamLabel: !!spans || (copy && phone),
            pick: tap,
            handles: (unit) => (
              <g>
                {join &&
                  !overview &&
                  !relatedSeam &&
                  joining &&
                  jointSides?.map((side, i) => (
                    <g
                      key={side.pieceId}
                      pointerEvents='none'
                      transform={
                        side.pieceId === joining.fixed.id ? undefined : joining.transform.svg
                      }
                    >
                      {tangent !== (i === 0 ? 'keep-a' : 'keep-b') && (
                        <>
                          <polyline
                            data-blend-reach=''
                            points={coords(side.before)}
                            fill='none'
                            stroke={ink}
                            strokeOpacity={0.18}
                            strokeWidth={unit * 10}
                          />
                          <circle
                            cx={side.before.at(-1)?.x}
                            cy={-(side.before.at(-1)?.y ?? 0)}
                            r={unit * 4}
                            stroke={ink}
                            strokeWidth={unit}
                            fill={paper}
                          />
                        </>
                      )}
                    </g>
                  ))}
                {join &&
                  (overview || relatedSeam) &&
                  endpoints.map(
                    ({ key, point }) =>
                      point && (
                        <g
                          key={key}
                          data-endpoint={key}
                          role='button'
                          tabIndex={0}
                          aria-label={'Align at ' + endName(key)}
                          aria-pressed={end === key}
                          className='cursor-pointer'
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              pickEnd(key);
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            pickEnd(key);
                          }}
                        >
                          <circle cx={point.x} cy={-point.y} r={22 * unit} fill='transparent' />
                          <circle
                            cx={point.x}
                            cy={-point.y}
                            r={7 * unit}
                            stroke={ink}
                            strokeWidth={unit * 2}
                            fill={end === key ? ink : paper}
                          />
                        </g>
                      ),
                  )}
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
                  joining &&
                  jointSides?.map((s) => (
                    <path
                      data-curve-comb=''
                      key={s.pieceId}
                      pointerEvents='none'
                      d={combPath(s.before)}
                      transform={s.pieceId === joining.fixed.id ? undefined : joining.transform.svg}
                      fill='none'
                      stroke={s.pieceId === joining.fixed.id ? 'var(--color-textColor)' : ink}
                      strokeWidth={unit}
                    />
                  ))}
                {selecting &&
                  prominent.map((v) => (
                    <circle
                      data-fit-station={v.vertexId}
                      key={v.vertexId}
                      pointerEvents='none'
                      cx={v.pointMm.x}
                      cy={-v.pointMm.y}
                      r={unit * 2.5}
                      fill={paper}
                      stroke={ink}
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
                      const matrix = e.currentTarget.getScreenCTM();
                      if (!matrix) return;
                      const start = new DOMPoint(e.clientX, e.clientY).matrixTransform(
                        matrix.inverse(),
                      );
                      grip.current = {
                        id: e.pointerId,
                        inverse: matrix.inverse(),
                        start: { x: start.x, y: -start.y },
                        at: span.b,
                      };
                      e.currentTarget.setPointerCapture(e.pointerId);
                      e.stopPropagation();
                    }}
                    onPointerMove={(e) => {
                      const p = sample(e);
                      if (p) ghost(p);
                    }}
                    onPointerUp={(e) => {
                      if (e.pointerId !== grip.current?.id) return;
                      const drag = sample(e);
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
        </div>

        {spans && shown?.row && !shown.row.passes && !editingEase && !copy && !comparing && (
          <ChainControls
            summary={seamBrief(namedSeam(shown, name))}
            row={shown.row}
            name={name}
            focus={focus}
            selected={spans}
            pick={selectSpan}
          />
        )}
        {mode !== 'Balance' && (
          <div data-fit-actions=''>
            {phone && points.length ? (
              <Select
                native
                className='text-small'
                aria-label='View piece'
                value={focus}
                onChange={(e) => {
                  view(e.target.value);
                  resetTouch();
                }}
              >
                {points.map((id) => (
                  <option value={id} key={id}>
                    {name(id)}
                  </option>
                ))}
              </Select>
            ) : points.length ? (
              points.map((id) => (
                <Command
                  key={id}
                  pressed={focus === id}
                  label={'View ' + name(id)}
                  onClick={() => {
                    view(id);
                    resetTouch();
                  }}
                >
                  <span className='normal-case'>{name(id)}</span>
                </Command>
              ))
            ) : (
              <span className='px-2 py-1 text-labelColor'>
                {name(focus)} · {sewing ? 'Stitch line' : 'Cut line'}
              </span>
            )}
            {darts && darts.length > 0 && (
              <Command pressed={folded} onClick={() => setFolded(!folded)}>
                Fold darts
              </Command>
            )}
            {join &&
              link &&
              (phone ? (
                <Select
                  native
                  className='text-small'
                  aria-label='Adjust join'
                  value={tangent}
                  onChange={(e) => setBlend(e.target.value as TrueTangentMode)}
                >
                  {blends.map((v, i) => (
                    <option value={v} key={v}>
                      {blendTitle(i)}
                    </option>
                  ))}
                </Select>
              ) : (
                <div className='flex overflow-x-auto' data-blend-options=''>
                  {blends.map((v, i) => (
                    <Command key={v} pressed={tangent === v} onClick={() => setBlend(v)}>
                      {blendTitle(i)}
                    </Command>
                  ))}
                </div>
              ))}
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
          </div>
        )}
        {mode === 'Balance' && !comparing && !editingEase && !copy && adjustments}
        {((shape && !selecting) || join) && (
          <AtDrawing
            kind={join ? 'joint' : 'fit'}
            target={
              join
                ? overview || relatedSeam
                  ? '[data-endpoint][aria-pressed=true]'
                  : '[data-joint-guide] circle'
                : '[data-fit-dimension] circle:last-of-type'
            }
            avoid='[data-paper-actions],[data-fit-controls]'
          >
            <div data-measure-control=''>
              <div
                data-measure-heading=''
                data-fit-result={result ? '' : undefined}
                aria-live='polite'
              >
                <span>{metric}</span>
                <span className='tabular-nums'>
                  {compare && 'Original · '}
                  {reading === undefined ? <EmptyCell /> : value(reading, angleUnit)}
                  {result && !compare && (
                    <span className='text-highlightColor'> → {value(result.after, angleUnit)}</span>
                  )}
                </span>
              </div>
              <div data-fit-input=''>
                {shape && !extra && (
                  <Command
                    label='Switch change and target'
                    onClick={() => {
                      clear();
                      enter('');
                      setAbsolute(!absolute);
                      setPad(undefined);
                    }}
                  >
                    {entryMode}
                  </Command>
                )}
                {join && <span>Blend length</span>}
                {shape && extra && <span>{smoothing}</span>}
                <Fields
                  touch={touch}
                  items={[
                    {
                      label: unitLabel,
                      unit: unitLabel,
                      description: join ? 'Blend length' : extra ? 'Smoothing length' : entryMode,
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
                  floating
                />
                {shape && task !== 'chest' && task !== 'sleeve' && (
                  <Command
                    label={extra ? 'Edit ' + entryMode.toLowerCase() : 'Edit smoothing length'}
                    onClick={() => {
                      advanced(!extra);
                      setPad(undefined);
                    }}
                  >
                    {extra ? entryMode : smoothing}
                    {extra
                      ? amount && ' ' + amount + (deg ? '°' : ' mm')
                      : blend && ' ' + blend + ' mm'}
                  </Command>
                )}

                {result ? (
                  <Command onClick={() => originalOnly(!compare)}>
                    {compare ? showTrial : phone ? 'Original' : 'Show original'}
                  </Command>
                ) : (
                  <Command
                    disabled={shape ? !base || !amount : !joint || !joining}
                    onClick={() => preview()}
                  >
                    {showTrial}
                  </Command>
                )}
              </div>
              {shape && extra && <span data-smoothing-hint=''>{smoothHint}</span>}
              {shape &&
                !result &&
                !extra &&
                base &&
                task !== 'chest' &&
                state.plan.geometry &&
                (manual ||
                  suggested ||
                  (task === 'waist' && level !== waistY) ||
                  (saved && resolved && preset === 0)) && (
                  <div
                    data-fit-reference=''
                    className='flex items-center justify-between border-t border-borderColor'
                  >
                    {manual || suggested || (task === 'waist' && level !== waistY) ? (
                      <>
                        <span>
                          {suggested
                            ? 'Suggested points'
                            : task === 'waist'
                              ? 'Waist level'
                              : 'Selected points'}
                        </span>
                        <Command label='Save fit reference' onClick={() => setReference()}>
                          {suggested ? 'Confirm points' : 'Remember'}
                        </Command>
                      </>
                    ) : saved && resolved && preset === 0 ? (
                      <>
                        <span>Saved reference</span>
                        <Command label='Remove fit reference' onClick={() => setReference(true)}>
                          Forget
                        </Command>
                      </>
                    ) : null}
                  </div>
                )}
            </div>
          </AtDrawing>
        )}
        <div data-paper-tools=''>
          <div data-paper-actions=''>
            <Command label='Fit drawing' onClick={resetView}>
              <EnterFullScreenIcon />
            </Command>
            {alignmentButton}
            {join &&
              endpoints.map(({ key }) => (
                <Command
                  key={key}
                  label={'Join at ' + endName(key)}
                  pressed={key === end}
                  onClick={() => pickEnd(key)}
                >
                  <span aria-hidden='true'>{key === end ? '●' : '○'}</span>
                  {endName(key)}
                </Command>
              ))}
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
          </div>
          <div data-fit-controls=''>
            {((!seam && !shape) ||
              (shape && !base) ||
              (join && !joint) ||
              (mode === 'Balance' && !see?.row)) && (
              <div className='px-2 py-1' role='status'>
                {instruction}
              </div>
            )}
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
            {mode === 'Balance' && copy && seam && (
              <div
                data-curve-copy=''
                className='flex flex-wrap items-center gap-1 border-t border-borderColor px-1 py-1'
              >
                <span>Copy from</span>
                <Select
                  native
                  className='min-w-0 text-small'
                  aria-label='Copy curve from'
                  value={focus}
                  onChange={(e) => {
                    view(e.target.value);
                    clear();
                    setCopy(true);
                  }}
                >
                  {ids.map((id) => (
                    <option key={id} value={id}>
                      {name(id)}
                    </option>
                  ))}
                </Select>
                <span>→ {name(ids.find((id) => id !== focus)!)}</span>
                <Command
                  pressed={mirror}
                  onClick={() => {
                    clear();
                    setCopy(true);
                    reflect(!mirror);
                  }}
                >
                  Mirror
                </Command>
                <Command
                  label='Preview curve transfer'
                  onClick={() => {
                    clear();
                    setCopy(true);
                    try {
                      show(previewCopy(state, seam.id, focus, mirror, protect));
                    } catch (e) {
                      warn(problem(e));
                    }
                  }}
                >
                  Preview
                </Command>
                {protect !== 'free' && <span>Keep {protections[protect]}</span>}
                {phone && shown && (
                  <span className={seamWithinTolerance(shown, tolerance) ? '' : 'text-error'}>
                    {seamHeadline(namedSeam(shown, name))}
                  </span>
                )}
                {result && (
                  <span>
                    Stitch length · {mm(result.before)} → {mm(result.after)}
                  </span>
                )}
              </div>
            )}
            {mode === 'Balance' && !editingEase && !copy && link && (
              <>
                <div
                  data-compare-actions={optional ? 'optional' : 'review'}
                  className='flex items-center justify-between border-t border-borderColor'
                >
                  <Command
                    label='Compare corrections'
                    pressed={comparing}
                    disabled={!see?.row}
                    onClick={() => setComparing(!comparing)}
                  >
                    {comparing ? 'Close comparison' : 'Compare fixes'}
                  </Command>
                  {shown?.row && (
                    <span role='status' className='order-first pl-2 text-labelColor'>
                      {original.projection.sizeToken} ·{' '}
                      {seamWithinTolerance(shown, tolerance) ? 'Within' : 'Outside'} ±
                      {tolerance.limit} {tolerance.unit}
                    </span>
                  )}
                </div>
                {(comparing || protect !== 'free') && (
                  <div className='flex items-center gap-2 overflow-x-auto px-2' data-fix-guard=''>
                    <span className='shrink-0 text-labelColor'>Preserve</span>
                    <Select
                      native
                      className='min-w-0 flex-1 text-small'
                      aria-label='Keep during correction'
                      value={protect}
                      onChange={(e) => {
                        clear();
                        setOptions({});
                        protectWith(e.target.value as Protection);
                        previews.current.delete('Balance');
                      }}
                    >
                      {Object.entries(protections).map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </Select>
                    {protect !== 'free' && <span className='shrink-0'>±0.01 mm</span>}
                  </div>
                )}
                {comparing && see?.row && (
                  <CorrectionComparison
                    key={seam?.id}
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
                  <div className='px-2 py-1'>
                    {spans
                      ? 'Length only · check the joins between pieces'
                      : 'Join angle unavailable · check True seam'}
                  </div>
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
            {(error || message) && (
              <div className='px-2 py-1 text-error' role='alert'>
                {error || message}
              </div>
            )}
          </div>
          {(result || chain) && (
            <div data-fit-consequences=''>
              {mode === 'Balance' && !editingEase && !copy && summary}
              {result &&
                hints.map((hint, i) => {
                  if (i !== readout) return null;
                  const related = impacts[i];
                  const follow = related && seams.find((s) => s.id === related.id);
                  return (
                    <div
                      key={i}
                      data-fit-impact=''
                      className='flex items-center justify-between border-t border-borderColor px-1'
                    >
                      {follow && !compare ? (
                        <Command
                          label={'Show linked seam ' + seamLabel(follow.name)}
                          pressed={linked === follow.id}
                          onClick={() => showLinked(linked === follow.id ? undefined : follow.id)}
                        >
                          <span className={related?.warning ? 'text-error' : undefined}>
                            {linked === follow.id ? '− ' : '+ '}
                            {hint}
                          </span>
                        </Command>
                      ) : (
                        <span className={related?.warning ? 'text-error' : undefined}>{hint}</span>
                      )}
                    </div>
                  );
                })}
              {hints.length > 1 && (
                <Command
                  label='Next consequence'
                  onClick={() => {
                    showLinked(undefined);
                    index((readout + 1) % hints.length);
                  }}
                >
                  {readout + 1}/{hints.length} →
                </Command>
              )}
              {result && !compare && (chain || impacts.some((i) => i.worsened)) && (
                <div
                  data-fit-linked=''
                  className='flex items-center overflow-x-auto border-t border-borderColor'
                >
                  <Command
                    label='Preview linked fixes'
                    onClick={() => {
                      warn('');
                      index(0);
                      showLinked(undefined);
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
                          mode === 'Balance' ? protect : 'free',
                        );
                        restore({ prior: result, labels: group.changes });
                        show({ ...result, next: group.next });
                      } catch (e) {
                        warn(problem(e));
                      }
                    }}
                  >
                    {chain ? 'Undo linked fixes' : phone ? 'Fix preview' : 'Preview linked fixes'}
                  </Command>
                  {chain && <span className='whitespace-nowrap'>{chain.labels.join(' · ')}</span>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {editingEase && mode === 'Balance' && seam ? (
        <EaseBar
          name={name}
          index={easeIndex}
          select={pickEase}
          key={seam.id}
          state={state}
          seam={seam}
          touch={touch}
          close={() => setEditingEase(false)}
          keep={(s) => keep(s, focus, seam.id)}
        />
      ) : (
        <footer className='flex shrink-0 items-center border-t border-borderColor'>
          <Command onClick={close}>{mode === 'Balance' ? 'Leave as is' : 'Cancel'}</Command>
          {!shape && seam && !result && (
            <Command onClick={() => keep(state, focus, seam.id)}>Edit together</Command>
          )}
          <div className='ml-auto flex items-center gap-1'>
            {' '}
            {result && follow && !compare && follow.id !== result.seam && (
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
                keep &amp; check
              </Command>
            )}
            {!(mode === 'Balance' && !showFixes && !copy && !editingEase) && (
              <Command
                label='Keep fitting'
                main
                disabled={!result || compare}
                onClick={() => result && keep(result.next, focus, result.seam)}
              >
                {wide ? 'Keep in draft' : 'Keep'}
              </Command>
            )}
          </div>
        </footer>
      )}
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
  const [details, setDetails] = useState(false);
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
  const move = (item: Impact, i: number) => {
    const shift = (n: number) => (n >= 0.005 ? '+' : '') + number(n);
    if (item.notch) return 'Notch ' + shift(item.changes[0]!);
    return i === 2 ? item.changes.map(shift).join(' / ') : shift(item.changes[i]!);
  };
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
                <span className='flex flex-col gap-1 whitespace-normal normal-case'>
                  <span>{labels[i]}</span>
                  <span className='text-labelColor'>
                    {typeof options[key] === 'string'
                      ? 'Unavailable'
                      : options[key]?.correction
                        ? move(options[key].correction, i)
                        : '…'}
                  </span>
                </span>
              </Command>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {metric('Planned ease', (v) => number(v.ease))}
        {metric('Off plan', (v) => (v.residual < 0.005 ? 'On target' : number(v.residual)))}
        {any((v) => v.worstSection != null) &&
          metric('Worst interval', (v) =>
            v.worstSection == null ? <EmptyCell /> : number(v.worstSection),
          )}
        {metric('Adjacent seams', (v) =>
          v.newGaps ? <span className='text-error'>{v.newGaps} worse</span> : 'No worse',
        )}
        {any((v) => !!v.existingGaps) && metric('Existing gaps', (v) => String(v.existingGaps))}
        {any((v) => v.risk > 0) && metric('Other warnings', (v) => String(v.risk))}
        {details && (
          <>
            {metric('Angle increase', (v) =>
              v.unverifiedEnds || v.notch ? <EmptyCell /> : number(v.angleIncrease) + '°',
            )}
            {any((v) => v.measures > 0) &&
              metric('Total measure change', (v) => number(v.measures))}
          </>
        )}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={4}>
            <Command pressed={details} onClick={() => setDetails(!details)}>
              {details ? 'Hide details' : 'Angles & measurements'}
            </Command>
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

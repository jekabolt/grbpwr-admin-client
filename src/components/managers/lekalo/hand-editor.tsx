import { v4 as uuidv4 } from 'uuid';
import { ToolRail, CurveComb, type RailState, type EditTool, type HandTool } from './contour-rail';
import { node, recoverPath, sampleNodes, splitNodes, type PathNode } from './desk-path';
import { ConstructionInk } from './desk-constraints';
import { RulerContext, useDeskRuler } from './desk-ruler';
import { readWatch, previewRing } from './desk-measures';
import { DeskState } from './desk-surface';
import { lineCrossings } from './drawing-snap';
import { DraftShape } from './contour-draft';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type Touch,
} from 'react';
import { createPortal } from 'react-dom';
import { dist, pointAt, project, type Path } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { shirtConstructionFeatures } from './sewing';
import { edgeLengthSpan } from './edge-length';
import type { Station } from './contour-geometry';
import { coords, mm, signed, reviewContour, type ContourPlan } from './contour-review';
import type { Tolerance } from './contour-seams';
import { runDeskCommand, type DeskCommand } from './contour-session';
import type { DeskBinding } from './contour-desk';
import { Command, Fields, DetailView } from './contour-controls';
import { HandGuide } from './hand-guide';
import { pairedRun, pairedBend } from './hand-pair';
import {
  internalReplacement,
  cutForNotch,
  guideAt,
  minus,
  plus,
  scale,
  dot,
  normalAt,
  bendPath,
  bendCubic,
  linePath,
  freehand,
  throughKnots,
  penPath,
  sectionOf,
  continueNodes,
  handlePair,
  divisionSnap,
  continueStroke,
  guideExtensions,
  holdLength,
  type ShapeEdit,
  type Knot,
  type Guide,
} from './hand-geometry';
import { shownPrecisionCut } from './precision-pattern-preview';

type Tool = HandTool;
type Ends = { startId: string; endId: string };
type Trial = {
  line?: Point[];
  at?: number;
  knots?: Knot[];
  edited?: PathNode[];
  tolerance?: number;
  deviation?: number;
  offset?: number;
  grip?: number;
  nativeBend?: boolean;
  raw?: Point[];
};
type State = { path: Path; ends: Ends; lo: number; hi: number; trial?: Trial };
type Gesture = {
  id: number;
  tool: Tool | 'lo' | 'hi';
  matrix: DOMMatrix;
  from: Point;
  prior?: State;
  base: State;
  arc: Path;
  center: number;
  raw: Point[];
  knot?: Point;
  edit?: { index: number; part: string };
  grip?: { index: number; side: 'incoming' | 'outgoing' | 'anchor'; nodes: PathNode[] };
  guide?: Guide;
  reverse?: boolean;
  moved?: boolean;
};
const hl = 'var(--color-highlightColor)',
  ink = 'var(--color-textColor)',
  paper = 'var(--color-bgColor)';

const value = (n: number) => String(Number(n.toFixed(2)));
function eventPoint(e: { clientX: number; clientY: number }, matrix: DOMMatrix) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix);
  return { x: p.x, y: -p.y };
}
function limits(s: State) {
  return sectionOf(s.path, s.lo, s.hi);
}
function basis(path: Path, ends: Ends): State {
  return { path, ends, lo: 0, hi: path.total };
}
function label(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
// Only toolbar toggles and direct footer actions. Leave keypad and tool-rail gestures alone.
function handCommand(target: EventTarget) {
  return target instanceof Element
    ? target.closest<HTMLButtonElement>('header button[aria-pressed], footer > button')
    : null;
}

type Props = {
  rail: RailState;
  firstTool: HandTool;
  changeTool: (tool: EditTool, ends?: Ends) => void;
  plan: ContourPlan;
  fixture: ShirtFixture;
  id: string;
  name: string;
  vertices: readonly Station[];
  sewing: boolean;
  unit: number;
  touch: boolean;
  canvas: HTMLDivElement;
  desk?: DeskBinding;
  initial?: Ends;

  authored?: readonly Ends[];
  runs: ReadonlyMap<number, Ends>;
  stage: DeskBinding['stage'];
  close: () => void;
  skipped: ReadonlySet<string>;
  tolerance: Tolerance;
  reference?: readonly Point[];
  undo?: () => void;
  redo?: () => void;
};
export function HandEditor({
  rail,
  firstTool,
  changeTool,
  plan,
  fixture,
  id,
  name,
  vertices,
  sewing,
  unit,
  touch,
  canvas,
  desk,
  initial,
  authored,
  runs,
  stage,
  close,
  skipped,
  tolerance,
  reference,
  undo,
  redo,
}: Props) {
  const ring = useMemo(() => vertices.map((v) => v.pointMm), [vertices]);
  const border = useMemo(() => linePath([...ring, ring[0]!]), [ring]);
  const link = useMemo(() => {
    if (!desk?.seamId) return;
    try {
      return pairedRun(fixture, desk.seamId, id);
    } catch {
      return;
    }
  }, [fixture, desk?.seamId, id]);
  function span(ends: Ends) {
    const stations = edgeLengthSpan(vertices, ends.startId, ends.endId);
    if (!stations) return;
    return basis(linePath(stations.map((v) => v.pointMm)), ends);
  }
  const stored = useMemo(
    () =>
      (plan.geometry?.editablePaths ?? [])
        .filter((p) => p.pieceId === id && p.sewing === sewing)
        .flatMap((p) => recoverPath(p, vertices) ?? []),
    [plan.geometry, id, sewing, vertices],
  );
  function reopen(ends: Ends) {
    const exact = stored.find(
      (s) => s.ends.startId === ends.startId && s.ends.endId === ends.endId,
    );
    if (exact) return exact;
    const slice = span(ends);
    if (!slice) return;
    const at = pointAt(slice.path, slice.path.total / 2);
    return (
      stored.find((p) => {
        const hit = project(p.path, at);
        return hit.d < 0.1 && hit.s >= p.lo - 0.1 && hit.s <= p.hi + 0.1;
      }) ?? slice
    );
  }
  const [state, set] = useState<State | undefined>(() =>
    initial
      ? firstTool === 'pen'
        ? reopen(initial)
        : span(initial)
      : link && link.a.sewing === sewing
        ? span({ startId: link.a.start, endId: link.a.end })
        : undefined,
  );
  const [tool, choose] = useState<Tool>(firstTool);
  const { snapping, snap } = useContext(DeskState)!;
  const [strength, setStrength] = useState(1);
  const [smooth, setSmooth] = useState(false),
    [reverse, flip] = useState(false),
    [lock, lockLength] = useState(false),
    [both, pair] = useState(false);
  const [knotIndex, selectKnot] = useState(0),
    [handles, mode] = useState<'linked' | 'free' | 'aligned'>('linked'),
    [savedHandles, setSavedHandles] = useState<'linked' | 'free' | 'aligned'>('free');
  const [continueEnds, joinEnds] = useState(false);
  const [precision, limit] = useState<number>();
  const [guide, setGuide] = useState<Guide>(),
    [problem, fail] = useState(''),
    [field, edit] = useState<string>(),
    [pad, setPad] = useState<number>(),
    [right, setRight] = useState(false);
  const [cursor, show] = useState<Point>(),
    [down, pressed] = useState(false);
  const gesture = useRef<Gesture | undefined>(undefined),
    layer = useRef<SVGGElement>(null);
  const commandTouch = useRef<Touch | null>(null);
  const [verified, check] = useState<{
    state: State;
    step?: DeskCommand;
    error?: string;
    cut?: readonly Point[];
    note?: string;
    peer?: Point[];
    notchSegment?: readonly Point[];
    candidate?: ShirtFixture;
    review?: ReturnType<typeof reviewContour>;
  }>();
  function nativeRun(s: State) {
    return (
      !!authored?.some((c) => c.startId === s.ends.startId && c.endId === s.ends.endId) &&
      s.path.pts.length >= 4
    );
  }
  const trial = state?.trial,
    arc = state && limits(state);
  const [picked, pick] = useState<number>();
  const restored =
    state && tool === 'pen' && !trial
      ? stored.find(
          (p) =>
            p.ends.startId === state.ends.startId &&
            p.ends.endId === state.ends.endId &&
            Math.abs(state.lo - p.lo) < 0.001 &&
            Math.abs(state.hi - p.hi) < 0.001,
        )
      : undefined;
  const nodes =
    trial?.edited ??
    (trial?.knots && arc
      ? trial.raw
        ? throughKnots(trial.knots).map(node)
        : continueNodes(arc, trial.knots, smooth, continueEnds, border)
      : restored?.nodes);
  function editNodes(base: State, next: PathNode[]) {
    set({ ...base, trial: { edited: next, line: sampleNodes(next) } });
  }
  const canPair = !!(
    link &&
    state &&
    link.a.sewing === sewing &&
    state.ends.startId === link.a.start &&
    state.ends.endId === link.a.end
  );
  const scope = useContext(RulerContext);
  const guides = useMemo(
    () =>
      scope?.pins.flatMap(
        (pin) =>
          readWatch(fixture, pin, scope.poms)
            ?.segments.filter((s) => s.pieceId === id && s.points.length === 2)
            .map((s) => s.points) ?? [],
      ) ?? [],
    [scope?.pins, scope?.poms, fixture, id],
  );
  const monitor = !!scope?.pins[0]?.pom || !!desk?.aligned || !!desk?.shared;
  const sampled = verified?.state === state ? verified : undefined;
  const preview = !down ? sampled : undefined;
  const peerPreview = desk?.peerPreview,
    report = desk?.preview;
  useLayoutEffect(() => {
    peerPreview?.(sampled?.candidate);
    report?.(preview?.review);
    return () => {
      peerPreview?.();
      report?.(undefined);
    };
  }, [peerPreview, report, preview, sampled]);
  const features = useMemo(() => shirtConstructionFeatures(fixture, id), [fixture, id]);
  const anchors = useMemo(
    () =>
      Array.from(new Set([...runs.values()].flatMap((r) => [r.startId, r.endId])))
        .map((key) => vertices.find((v) => v.vertexId === key)?.pointMm)
        .filter((p): p is Point => !!p),
    [vertices, runs],
  );
  const sourceLines = useMemo(
    () => [
      ...guides.map((points) => ({ points, closed: false })),
      ...(features?.internal ?? []).map((line) => ({ points: line.pts, closed: line.closed })),
      ...(features?.fold ? [{ points: [features.fold.a, features.fold.b], closed: false }] : []),
    ],
    [features, guides],
  );
  const chosenPath = state?.path;
  const reusable = useMemo(
    () =>
      chosenPath
        ? (features?.internal ?? []).flatMap((f) => {
            if (f.closed || f.label?.startsWith('Topstitch')) return [];
            const line = internalReplacement(chosenPath, f.pts);
            return line ? [line] : [];
          })
        : [],
    [features, chosenPath],
  );
  const useLine = tool === 'pen' && !trial && !!state && reusable.length > 0;
  const targets = useMemo(
    () => [
      ...lineCrossings([...sourceLines, { points: ring, closed: true }]).map((at, i) => ({
        at,
        key: 'cross' + i,
        label: 'Intersection',
      })),
      ...(features?.fold
        ? [features.fold.a, features.fold.b].map((at, i) => ({
            at,
            key: 'fold' + i,
            label: 'Fold line',
          }))
        : []),
      ...(features?.notches ?? []).map((n, i) => ({
        at: n.seamSourceAt ?? n.at,
        key: 'n' + i,
        label: 'Notch',
      })),
      ...(features?.internal ?? []).flatMap((f, i) =>
        f.pts.length
          ? [
              { at: f.pts[0]!, key: 'i' + i, label: 'Internal line' },
              { at: f.pts.at(-1)!, key: 'j' + i, label: 'Internal line' },
            ]
          : [],
      ),
    ],
    [features, sourceLines, ring],
  );
  const resetField = () => {
    edit(undefined);
    setPad(undefined);
    fail('');
  };
  const pin = (s: State, side: 'lo' | 'hi', mm: number) => ({
    ...s,
    [side]:
      side === 'lo'
        ? Math.max(0, Math.min(s.hi - 1, mm))
        : Math.min(s.path.total, Math.max(s.lo + 1, mm)),
    trial: undefined,
  });
  function abandon() {
    commandTouch.current = null;
    const g = gesture.current;
    if (!g) return;
    gesture.current = undefined;
    if (layer.current?.hasPointerCapture(g.id)) layer.current.releasePointerCapture(g.id);
    set(g.prior);
    pressed(false);
    show(undefined);
    setGuide(undefined);
    resetField();
  }
  function cancel() {
    if (gesture.current) return abandon();
    resetField();
    setGuide(undefined);
    if (state?.trial) {
      set({ ...state, trial: undefined });
      return;
    }
    if (state) {
      set(undefined);
      pair(false);
      flip(false);
      return;
    }
    close();
  }
  function previous() {
    if (gesture.current) return abandon();
    if (tool === 'pen' && trial?.knots && trial.knots.length > 1 && state && arc) {
      const knots = trial.knots.slice(0, -1);
      set({
        ...state,
        trial: { knots, line: continueStroke(arc, knots, smooth, continueEnds, border) },
      });
      resetField();
    } else if (trial) cancel();
    else {
      close();
      undo?.();
    }
  }
  function keep() {
    if (!preview?.step || problem || gesture.current) return;
    try {
      stage([preview.step]);
      close();
    } catch (e) {
      fail(label(e));
    }
  }
  useLayoutEffect(() => {
    if (!desk) return;
    desk.interrupt.current = abandon;
    desk.pending.current = () => {
      if (gesture.current || trial || field !== undefined)
        throw new Error('Keep or cancel the hand edit first.');
      return undefined;
    };
    return () => {
      desk.interrupt.current = undefined;
      desk.pending.current = undefined;
    };
  });
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      const input = e.target instanceof HTMLInputElement;
      if (e.key === 'Escape') {
        if (ruler.active) ruler.exit();
        else if (field !== undefined) resetField();
        else cancel();
      } else if (!input && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          if (!trial && redo) {
            close();
            redo();
          }
        } else previous();
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        if (input) {
          if (!problem) resetField();
        } else keep();
      } else if (
        !input &&
        !down &&
        (tool === 'notch' || tool === 'bend') &&
        state &&
        /^[0-9-]$/.test(e.key)
      )
        number(e.key);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    function second(e: globalThis.PointerEvent) {
      if (!e.isPrimary) commandTouch.current = null;
      if (gesture.current && e.pointerId !== gesture.current.id) abandon();
    }
    window.addEventListener('keydown', handle, true);
    window.addEventListener('pointerdown', second, true);
    window.addEventListener('blur', abandon);
    window.addEventListener('resize', abandon);
    return () => {
      window.removeEventListener('keydown', handle, true);
      window.removeEventListener('pointerdown', second, true);
      window.removeEventListener('blur', abandon);
      window.removeEventListener('resize', abandon);
    };
  });
  useEffect(() => {
    check(undefined);
    if (!state || !trial || (down && (!monitor || !trial.line))) return;
    const timer = setTimeout(
      () => {
        try {
          let step: DeskCommand;
          let peer: Point[] | undefined;
          if (trial.at !== undefined) {
            const station = trial.at;
            const cut = fixture.pieces.find((piece) => piece.pieceId === id)!.contours[0].vertices;
            const p = sewing
              ? cutForNotch(
                  state.path,
                  station,
                  cut.map((v) => v.pointMm),
                )
              : pointAt(state.path, station);
            if (Math.min(trial.at, state.path.total - trial.at) < 0.1)
              throw new Error('Place the notch inside this edge.');
            if (
              features?.notches.some(
                (n) =>
                  Math.abs(project(state.path, n.seamSourceAt ?? n.at).s - station) < 1 &&
                  project(state.path, n.seamSourceAt ?? n.at).d < 20,
              )
            )
              throw new Error('A notch is already here.');
            step = { pieceId: id, operation: { kind: 'notch', at: p, id: uuidv4() } };
          } else {
            if (!trial.line) throw new Error('Draw the replacement first.');
            const op: ShapeEdit = {
              kind: 'reshape',
              start: state.ends.startId,
              end: state.ends.endId,
              lo: state.lo,
              hi: state.hi,
              points: trial.line,
              nodes,
              sewing,
              seed: uuidv4(),
              keepLength: lock && tool === 'bend',
              nativeBend: trial.nativeBend,
            };
            if (both && link && canPair) {
              const paired = pairedBend(link, op);
              const second = paired.pair[1].operation;
              if (second.kind === 'reshape') peer = second.points;
              step = paired;
            } else step = { pieceId: id, operation: op };
          }
          const next = runDeskCommand(plan, step);
          const review = reviewContour(fixture, next.candidate, id, skipped, tolerance);
          if (!review.changedIds.has(id)) throw new Error('Move the line to change its shape.');
          const piece = next.candidate.pieces.find((p) => p.pieceId === id)!;
          let notchSegment: readonly Point[] | undefined;
          if ('operation' in step && step.operation.kind === 'notch' && trial.at !== undefined) {
            const key = step.operation.id;
            const mark = shirtConstructionFeatures(next.candidate, id)?.notches.find(
              (n) => n.markId === key,
            );
            if (
              !mark ||
              Math.abs(project(state.path, mark.seamSourceAt ?? mark.at).s - trial.at) > 0.1
            )
              throw new Error('Notch position changed on the cut. Choose a clearer position.');
            notchSegment = mark.seg;
          }
          const warnings = review.seams.filter((s) => s.check.priority >= 3);
          check({
            state,
            step,
            peer,
            notchSegment,
            candidate: next.candidate,
            review,
            cut: sewing ? shownPrecisionCut(next.candidate, piece) : undefined,
            note:
              trial.line && !nodes && !trial.nativeBend && nativeRun(state)
                ? 'Replace Bézier with sampled line'
                : warnings.length
                  ? warnings.length + ' seam check' + (warnings.length === 1 ? '' : 's')
                  : undefined,
          });
        } catch (e) {
          check({ state, error: label(e) });
        }
      },
      down ? 150 : 60,
    );
    return () => clearTimeout(timer);
  }, [state, down, both, lock, plan, link, monitor]);
  function begin(e: PointerEvent<SVGGElement>) {
    if (gesture.current || e.button !== 0 || (!e.isPrimary && e.pointerType === 'touch')) return;
    e.preventDefault();
    e.stopPropagation();
    const matrix = e.currentTarget.getScreenCTM()?.inverse();
    if (!matrix) return;
    resetField();
    const p = eventPoint(e, matrix);
    const candidate = (e.target as SVGElement).dataset.handSource;
    if (useLine && candidate !== undefined && state) {
      const picked = reusable[Number(candidate)];
      if (!picked) return;
      const { lo, hi, line } = picked;
      set({ ...state, lo, hi, trial: { line } });
      return;
    }
    const data = (e.target as SVGElement).dataset;
    const side = data.handPin;
    if (data.pathGrip && nodes && state) {
      const index = Number(data.node);
      const side = data.pathGrip as 'anchor' | 'incoming' | 'outgoing';
      pick(index);
      gesture.current = {
        id: e.pointerId,
        from: p,
        base: state,
        arc: limits(state),
        matrix,
        prior: state,
        tool,
        center: 0,
        raw: [],
        grip: { index, side, nodes },
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      pressed(true);
      return;
    }
    if (tool === 'pen' && !trial && !side && !restored) {
      const found = stored.find((s) => {
        const hit = project(s.path, p);
        return hit.d < unit * (touch ? 16 : 8) && hit.s >= s.lo && hit.s <= s.hi;
      });
      if (found) {
        set(found);
        pick(undefined);
        return;
      }
    }
    if (nodes && (restored || trial?.edited) && state && !side) {
      let nearest: { index: number; t: number; d: number } | undefined;
      for (let i = 1; i < nodes.length; i++) {
        const samples = sampleNodes([nodes[i - 1]!, nodes[i]!]);
        const path = linePath(samples),
          hit = project(path, p);
        const j = path.cum.findIndex((s) => s >= hit.s);
        if (j > 0 && hit.d < unit * (touch ? 15 : 9) && (!nearest || nearest.d > hit.d)) {
          const t =
            (j - 1 + (hit.s - path.cum[j - 1]!) / (path.cum[j]! - path.cum[j - 1]!)) /
            (samples.length - 1);
          if (t > 0.005 && t < 0.995) nearest = { index: i - 1, t, d: hit.d };
        }
      }
      if (nearest) {
        editNodes(state, splitNodes(nodes, nearest.index, nearest.t));
        pick(nearest.index + 1);
      } else fail('Drag a node or tap the curve to insert one.');
      return;
    }
    let base = state;
    const edgeDist = base && project(base.path, p).d;
    if (
      !side &&
      !trial &&
      (!base || (tool !== 'pen' && tool !== 'trace' && edgeDist! > unit * 22))
    ) {
      const hit = project(border, p);
      if (hit.d > unit * (touch ? 28 : 14)) {
        fail('Start on an edge.');
        return;
      }
      let i = border.cum.findIndex((s) => s > hit.s) - 1;
      if (i < 0) i = ring.length - 1;
      const ends = runs.get(i) ?? {
        startId: vertices[i]!.vertexId,
        endId: vertices[(i + 1) % vertices.length]!.vertexId,
      };
      base = span(ends);
      if (!base) return;
      pair(false);
      flip(false);
      set(base);
      if (tool === 'pen' || tool === 'trace') return;
    }
    if (!base || base.path.total < 1) {
      fail('Select a longer edge.');
      return;
    }
    const a = limits(base),
      hit = project(a, p);
    const active = side === 'lo' || side === 'hi' ? side : tool;
    if (active === 'bend' && hit.d > unit * (touch ? 30 : 14)) {
      fail('Pull between the pins.');
      return;
    }
    if (active === 'trace' && Math.min(dist(p, a.pts[0]!), dist(p, a.pts.at(-1)!)) > unit * 32) {
      fail('Start at either pin.');
      return;
    }
    const rev = dist(p, a.pts[0]!) > dist(p, a.pts.at(-1)!);
    const g: Gesture = {
      id: e.pointerId,
      from: p,
      base,
      arc: a,
      matrix,
      prior: state,
      tool: active,
      center: base.trial?.grip ?? Math.min(a.total * 0.95, Math.max(a.total * 0.05, hit.s)),
      raw: [rev ? a.pts.at(-1)! : a.pts[0]!],
      reverse: rev,
    };
    if (active === 'pen' && trial && !trial.knots) {
      fail('Keep or cancel the selected internal line.');
      return;
    }
    const target = (e.target as SVGElement).dataset;
    if (
      active === 'pen' &&
      target.penKnot !== undefined &&
      trial?.knots?.[Number(target.penKnot)]
    ) {
      const index = Number(target.penKnot);
      selectKnot(index);
      g.edit = { index, part: target.penPart ?? 'anchor' };
    } else if (active === 'pen') {
      const last = trial?.knots?.at(-1) ?? a.pts[0]!;
      const guide = snapping
        ? guideAt(
            p,
            unit,
            undefined,
            [...anchors, last],
            last,
            'tangent' in last ? (last.tangent as Point) : undefined,
            [...targets, ...guideExtensions(p, guides)],
          )
        : undefined;
      g.knot = guide?.at ?? p;
      g.guide = guide;
      if (Math.min(dist(last, g.knot), dist(a.pts.at(-1)!, g.knot)) < 0.3) {
        fail('Add a point between the pins.');
        return;
      }
    }
    gesture.current = g;
    e.currentTarget.setPointerCapture(e.pointerId);
    pressed(true);
    setRight(e.clientX < window.innerWidth / 2);
    if (active === 'notch' || active === 'pen') sample(e);
  }
  function bent(base: State, a: Path, center: number, offset: number) {
    if (!Number.isFinite(offset) || Math.abs(offset) > 2000)
      throw new Error('Use an offset under 2,000 mm.');
    if (!lock && base.lo === 0 && base.hi === base.path.total && nativeRun(base)) {
      return {
        ...base,
        trial: { grip: center, offset, nativeBend: true, line: bendCubic(a, center, offset) },
      };
    }
    const line = bendPath(a, center, offset);
    return {
      ...base,
      trial: { grip: center, offset, line: lock ? holdLength(line, a, center) : line },
    };
  }
  function sample(e: PointerEvent<SVGGElement>, finish = false) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const p = eventPoint(e, g.matrix),
      { arc: a, base } = g;
    if (dist(p, g.from) > unit * (e.pointerType === 'touch' ? 4 : 2)) g.moved = true;
    try {
      fail('');
      if (g.grip) {
        if (!g.moved) return;
        const { index, side, nodes } = g.grip;
        const next = nodes.slice(),
          q = nodes[index]!;
        const delta = minus(p, g.from);
        if (side === 'anchor') {
          const at = plus(q, delta);
          g.guide =
            snapping && !e.altKey
              ? guideAt(
                  at,
                  unit,
                  g.guide?.key,
                  [...anchors, ...nodes.filter((n) => n !== q)],
                  undefined,
                  undefined,
                  targets,
                )
              : undefined;
          next[index] = { ...q, ...(g.guide?.at ?? at) };
        } else {
          const vector = plus(q[side]!, scale(delta, side === 'incoming' ? -1 : 1));
          if (e.altKey || savedHandles === 'free') next[index] = { ...q, [side]: vector };
          else
            next[index] = node(
              handlePair(
                { x: q.x, y: q.y, tangent: q.outgoing, incoming: q.incoming },
                side === 'incoming' ? 'in' : 'out',
                vector,
                savedHandles,
              ),
            );
        }
        editNodes(base, next);
        show(p);
      } else if (g.tool === 'lo' || g.tool === 'hi') {
        if (!g.moved) return;
        const handle = pointAt(base.path, base[g.tool]);
        const s = project(base.path, plus(handle, minus(p, g.from))).s;
        const snap = snapping ? divisionSnap(s, base.path.total, unit, g.guide?.key) : undefined,
          d = snap?.d ?? s;
        g.guide = snap
          ? { key: snap.label, label: snap.label, at: pointAt(base.path, d) }
          : undefined;
        set(pin(base, g.tool, d));
        show(pointAt(base.path, d));
      } else if (g.tool === 'notch') {
        const s = project(base.path, p).s,
          snap = snapping ? divisionSnap(s, base.path.total, unit, g.guide?.key) : undefined,
          d = snap?.d ?? s;
        const at = pointAt(base.path, d);
        g.guide = snap ? { key: snap.label, label: snap.label, at } : undefined;
        set({ ...base, trial: { at: d } });
        show(at);
      } else if (g.tool === 'bend') {
        if (!g.moved) return;
        const n = normalAt(a, g.center),
          center = pointAt(a, g.center);
        let offset = (base.trial?.offset ?? 0) + dot(minus(p, g.from), n);
        const at = plus(center, scale(n, offset));
        const align = snapping
          ? guideAt(at, unit, g.guide?.key, [a.pts[0]!, a.pts.at(-1)!])
          : undefined;
        g.guide = undefined;
        if (align?.origin) {
          const axis = align.key.startsWith('x') ? 'x' : 'y';
          if (Math.abs(n[axis]) > 0.35) {
            const projected = (align.origin[axis] - center[axis]) / n[axis];
            if (Math.abs(projected - offset) < unit * (guide ? 14 : 7)) {
              offset = projected;
              g.guide = { ...align, at: plus(center, scale(n, offset)) };
            }
          }
        }
        set(bent(base, a, g.center, offset));
        show(plus(center, scale(n, offset)));
      } else if (g.tool === 'pen') {
        const knots = [...(base.trial?.knots ?? [])];
        if (g.edit) {
          if (!g.moved) return;
          const { index, part } = g.edit;
          const q = knots[index]!,
            delta = minus(p, g.from);
          const outgoing = q.tangent ?? { x: 0, y: 0 };
          const incoming = q.incoming ?? outgoing;

          if (part === 'anchor') knots[index] = { ...q, ...plus(q, delta) };
          else {
            const v = part === 'in' ? minus(incoming, delta) : plus(outgoing, delta);
            knots[index] = handlePair(q, part, v, e.altKey ? 'free' : handles);
          }
        } else {
          selectKnot(knots.length);
          knots.push({ ...g.knot!, tangent: g.moved ? minus(p, g.from) : undefined });
        }
        set({
          ...base,
          trial: { knots, line: continueStroke(a, knots, smooth, continueEnds, border) },
        });
        show(p);
      } else {
        const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const sample of [...events, e.nativeEvent]) {
          const q = eventPoint(sample, g.matrix);
          if (dist(g.raw.at(-1)!, q) > unit * 1.25 && g.raw.length < 4096) g.raw.push(q);
        }
        if (!g.moved) return;
        const end = g.reverse ? a.pts[0]! : a.pts.at(-1)!;
        if (finish && dist(end, p) > unit * 32)
          throw new Error('Finish the stroke at the other pin.');
        const raw = [...g.raw];
        if (finish) raw[raw.length - 1] = end;
        if (g.reverse) raw.reverse();
        const tolerance = precision ?? Math.max(0.15, Math.min(1.25, unit * 1.25)) * strength;
        const trial = finish ? { ...freehand(raw, tolerance), raw, tolerance } : { line: raw };
        set({ ...base, trial });
        show(p);
      }
      setGuide(g.guide);
    } catch (e) {
      fail(label(e));
      set(g.prior);
    }
  }
  function end(e: PointerEvent<SVGGElement>) {
    if (gesture.current?.id !== e.pointerId) return;
    sample(e, true);
    gesture.current = undefined;
    show(undefined);
    setGuide(undefined);
    pressed(false);
  }
  useEffect(() => {
    if (field === undefined || touch) return;
    const input = canvas.querySelector<HTMLInputElement>('[data-hand-tools] input');
    input?.focus({ preventScroll: true });
  }, [field !== undefined, touch, canvas]);
  function number(text: string) {
    if (!state || !arc) return;
    edit(text);
    const n = text.trim() ? Number(text.replace(',', '.')) : NaN;
    try {
      if (!Number.isFinite(n)) throw new Error('Enter millimetres.');
      if (tool === 'notch') {
        if (n <= 0 || n >= state.path.total) throw new Error('Enter a distance inside the edge.');
        set({ ...state, trial: { at: reverse ? state.path.total - n : n } });
      } else set(bent(state, arc, trial?.grip ?? arc.total / 2, n));
      fail('');
    } catch (e) {
      fail(label(e));
    }
  }

  const trace = trial?.line;
  const ruler = useDeskRuler({
    hand: true,
    id,
    sewing,
    vertices,
    unit,
    fixture,
    candidate: sampled?.candidate,
    busy: !!trial,
    hidden: field !== undefined,
    moving:
      state && trace && down
        ? previewRing(vertices, state.ends.startId, state.ends.endId, state.lo, state.hi, trace)
        : undefined,
  });
  const notch = state && trial?.at !== undefined ? pointAt(state.path, trial.at) : undefined;
  const distance =
    state && trial?.at !== undefined
      ? reverse
        ? state.path.total - trial.at
        : trial.at
      : undefined;
  const original = state?.path.total;
  const change = trace && arc ? pathOfLength(trace) - arc.total : undefined;
  const result = problem || preview?.error;
  const status =
    restored || trial?.edited
      ? 'Drag nodes or handles · tap curve to insert'
      : !state
        ? 'Select an edge'
        : tool === 'pen'
          ? useLine
            ? 'Draw or tap a dashed internal line'
            : 'Tap for a corner · drag for a curve'
          : tool === 'trace'
            ? 'Draw from one pin to the other'
            : tool === 'notch'
              ? 'Slide along the edge'
              : 'Pull the line · drag pins to limit';
  const readout =
    distance !== undefined
      ? 'From ' + (reverse ? 'end ' : 'start ') + mm(distance)
      : change !== undefined && original !== undefined
        ? mm(original + change) +
          ' (' +
          signed(change) +
          ')' +
          (trial?.deviation !== undefined ? ' · max ' + mm(trial.deviation) : '')
        : arc
          ? mm(arc.total)
          : '';
  const protectedEnds =
    tool === 'pen' && continueEnds && trial?.knots && nodes
      ? Number(!nodes[0]?.outgoing) + Number(!nodes.at(-1)?.incoming)
      : 0;
  const currentKnot = Math.min(knotIndex, (trial?.knots?.length ?? 0) - 1);
  const trialPoint = trial?.knots?.[currentKnot];
  const info = cursor && canvas.getBoundingClientRect();
  return (
    <>
      <g
        data-shirt-inline-edit=''
        data-hand-tool={tool}
        data-contour-detail=''
        ref={layer}
        className='touch-none select-none cursor-crosshair [-webkit-touch-callout:none]'
        onPointerDown={begin}
        onPointerMove={(e) => sample(e)}
        onPointerUp={end}
        onPointerCancel={(e) => {
          if (gesture.current?.id === e.pointerId) abandon();
        }}
        onLostPointerCapture={(e) => {
          if (gesture.current?.id === e.pointerId) abandon();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <rect x={-100000} y={-100000} width={200000} height={200000} fill='transparent' />
        {useLine &&
          reusable.map(({ line }, i) => (
            <g key={i} fill='none'>
              <polyline
                points={coords(line)}
                stroke={hl}
                strokeWidth={unit * 2}
                strokeDasharray={unit * 5}
              />
              <polyline
                data-hand-source={i}
                points={coords(line)}
                stroke='transparent'
                strokeWidth={unit * (touch ? 32 : 12)}
              />
            </g>
          ))}
        <g pointerEvents='none' fill='none'>
          <polygon data-hand-ring='' points={coords(ring)} stroke={ink} strokeWidth={unit} />
          {(preview?.cut ?? reference) && (
            <polygon
              points={coords((preview?.cut ?? reference)!)}
              stroke='var(--color-labelColor)'
              strokeDasharray={unit * 4}
              strokeWidth={unit}
            />
          )}
          {sourceLines.map((line, i) => (
            <polyline
              key={i}
              points={coords(line.points)}
              stroke='var(--color-labelColor)'
              strokeWidth={unit * 0.8}
              strokeDasharray={unit * 3}
            />
          ))}
          {features?.notches.map((n, i) => (
            <polyline
              key={i}
              points={coords(n.seg)}
              stroke='var(--color-error)'
              strokeWidth={unit * 1.6}
            />
          ))}
          {state && arc && (
            <>
              <polyline
                data-hand-span=''
                points={coords(arc.pts)}
                stroke={trace ? ink : hl}
                strokeWidth={(trace ? 1.2 : 2.4) * unit}
                strokeDasharray={trace ? unit * 4 : undefined}
              />
              {trace && (
                <polyline
                  data-hand-preview=''
                  points={coords(trace)}
                  stroke={hl}
                  strokeWidth={2.25 * unit}
                />
              )}
              {trial?.raw && (
                <polyline
                  points={coords(trial.raw)}
                  stroke={ink}
                  strokeWidth={unit * 0.8}
                  strokeOpacity={0.5}
                />
              )}
              {tool === 'notch' && snapping && (
                <circle
                  cx={pointAt(state.path, state.path.total / 2).x}
                  cy={-pointAt(state.path, state.path.total / 2).y}
                  r={unit * 3.5}
                  fill={paper}
                  stroke={hl}
                  strokeWidth={unit * 1.4}
                />
              )}
              {preview?.notchSegment && (
                <polyline
                  data-hand-mark=''
                  points={coords(preview.notchSegment)}
                  stroke='var(--color-error)'
                  strokeWidth={2 * unit}
                />
              )}
              {notch && (
                <g
                  data-hand-notch=''
                  transform={'translate(' + notch.x + ' ' + -notch.y + ') scale(' + unit + ')'}
                >
                  <circle r='5' stroke='var(--color-error)' strokeWidth='2' fill={paper} />
                  <text
                    x='10'
                    y='-10'
                    fontSize='12'
                    fill={ink}
                    stroke={paper}
                    strokeWidth={4}
                    paintOrder='stroke'
                  >
                    {mm(distance!)}
                  </text>
                </g>
              )}
              <HandGuide guide={guide} knot={tool === 'pen' ? trialPoint : undefined} unit={unit} />
              {tool === 'pen' && (
                <g fill='transparent' pointerEvents='all' className='cursor-grab'>
                  {trial?.knots?.map((q, i) => (
                    <circle
                      key={i}
                      data-pen-knot={i}
                      data-pen-part='anchor'
                      cx={q.x}
                      cy={-q.y}
                      r={(touch ? 17 : 8) * unit}
                    />
                  ))}
                  {trialPoint?.tangent &&
                    [
                      minus(trialPoint, trialPoint.incoming ?? trialPoint.tangent),
                      plus(trialPoint, trialPoint.tangent),
                    ].map((q, i) => (
                      <circle
                        key={i}
                        data-pen-knot={currentKnot}
                        data-pen-part={i ? 'out' : 'in'}
                        cx={q.x}
                        cy={-q.y}
                        r={Math.min((touch ? 18 : 8) * unit, dist(q, trialPoint) * 0.48)}
                      />
                    ))}
                </g>
              )}
            </>
          )}
        </g>
        {arc &&
          [arc.pts[0]!, arc.pts.at(-1)!].map((q, i) => (
            <g key={i} transform={'translate(' + q.x + ' ' + -q.y + ') scale(' + unit + ')'}>
              <circle r={5} stroke={ink} fill={paper} strokeWidth={1.5} />
              <circle r={2.25} fill={ink} />
              {tool === 'notch' && !!i === reverse && (
                <text
                  x='8'
                  y='-8'
                  fill={ink}
                  fontSize={12}
                  stroke={paper}
                  strokeWidth={4}
                  paintOrder='stroke'
                >
                  From
                </text>
              )}
              {!trial && tool !== 'notch' && tool !== 'trace' && (
                <circle
                  data-hand-pin={i ? 'hi' : 'lo'}
                  r={touch ? 17 : 8}
                  fill='transparent'
                  className='cursor-move'
                />
              )}
            </g>
          ))}
        {rail.comb && <CurveComb points={trace ?? arc?.pts ?? ring} unit={unit} closed={!arc} />}
        {(!trial?.knots || trial.raw) &&
          nodes?.map((q, i) =>
            i === 0 || i === nodes.length - 1 ? null : (
              <g key={i}>
                {(nodes.length <= 9 || picked === i || (!picked && i === nodes.length - 2)) &&
                  (['incoming', 'outgoing'] as const).map((side) => {
                    const v = q[side];
                    if (!v) return null;
                    const h = plus(q, scale(v, side === 'incoming' ? -1 : 1));
                    return (
                      <g key={side}>
                        <line
                          x1={q.x}
                          y1={-q.y}
                          x2={h.x}
                          y2={-h.y}
                          stroke={hl}
                          strokeWidth={unit}
                        />
                        <circle
                          cx={h.x}
                          cy={-h.y}
                          r={unit * 3.5}
                          fill={paper}
                          stroke={hl}
                          strokeWidth={unit * 1.5}
                        />
                        <circle
                          data-path-grip={side}
                          data-node={i}
                          cx={h.x}
                          cy={-h.y}
                          r={unit * (touch ? 12 : 6)}
                          fill='transparent'
                          className='cursor-move'
                        />
                      </g>
                    );
                  })}
                <circle
                  cx={q.x}
                  cy={-q.y}
                  r={unit * 4}
                  stroke={hl}
                  fill={picked === i ? hl : paper}
                  strokeWidth={unit * 1.5}
                />
                <circle
                  data-path-grip='anchor'
                  data-node={i}
                  cx={q.x}
                  cy={-q.y}
                  r={unit * (touch ? 10 : 5)}
                  fill='transparent'
                  className='cursor-move'
                />
              </g>
            ),
          )}
        <ConstructionInk id={id} unit={unit} fixture={fixture} />
        {ruler.inkLayer}
      </g>
      {createPortal(
        <div
          data-contour-tools=''
          data-hand-tools=''
          className='pointer-events-none absolute inset-0 z-30 select-none text-small'
          onTouchStart={(e) => {
            const button = handCommand(e.target);
            commandTouch.current =
              button && !button.disabled && e.touches.length === 1 ? e.touches[0]! : null;
          }}
          onTouchMove={(e) => {
            const start = commandTouch.current;
            const p = e.touches[0];
            if (
              start &&
              (!p || Math.hypot(p.clientX - start.clientX, p.clientY - start.clientY) > 10)
            )
              commandTouch.current = null;
          }}
          onTouchCancel={() => {
            commandTouch.current = null;
          }}
          onTouchEnd={(e) => {
            // Chromium may omit the compatibility click after a drag or a freehand stroke.
            // Handle a single stationary tap once. Mouse and keyboard still use native clicks.
            const start = commandTouch.current;
            commandTouch.current = null;
            const button = handCommand(e.target);
            if (!button || !e.cancelable || e.defaultPrevented) return;
            e.preventDefault();
            const end = e.changedTouches[0];
            if (
              start &&
              end &&
              start.identifier === end.identifier &&
              !e.touches.length &&
              Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) <= 10 &&
              button.contains(document.elementFromPoint(end.clientX, end.clientY))
            )
              button.click();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <ToolRail
            settings={{ ...rail, snap, snapping }}
            tool={tool}
            measuring={ruler.active}
            measure={ruler.display}
            busy={!!trial || down || field !== undefined}
            select={(k) => {
              if (trial || down || field !== undefined) return;
              ruler.exit();
              if (k === 'nodes' || k === 'multi') {
                changeTool(k, state?.ends);
                return;
              }
              if (k === tool) return;
              choose(k);
              pair(false);
              flip(false);
              resetField();
              if (k === 'notch' && state) set(basis(state.path, state.ends));
            }}
          />
          <header>
            <Command
              label='Back to contour'
              disabled={!!trial || down}
              onClick={() => changeTool('nodes', state?.ends)}
            >
              ← edit
            </Command>
            <span className='hidden truncate md:inline'>
              {name} · {sewing ? 'Stitch line' : 'Contour'}
            </span>
            <div className='ml-auto' />
            {tool === 'trace' && (
              <Command
                label='Stroke smoothing'
                disabled={down}
                onClick={() => {
                  const next = strength === 1 ? 2 : strength === 2 ? 0.35 : 1;
                  try {
                    if (trial?.raw && state) {
                      const filtered = freehand(
                        trial.raw,
                        Math.max(0.15, Math.min(1.25, unit * 1.25)) * next,
                      );
                      set({ ...state, trial: { ...filtered, raw: trial.raw } });
                    }
                    limit(undefined);
                    setStrength(next);
                    fail('');
                  } catch (e) {
                    fail(label(e));
                  }
                }}
              >
                Smooth · {strength === 1 ? 'Medium' : strength === 2 ? 'High' : 'Low'}
              </Command>
            )}
            {tool === 'bend' && (
              <Command
                disabled={!!trial || both}
                label='Keep edge length'
                pressed={lock}
                onClick={() => lockLength(!lock)}
              >
                keep length
              </Command>
            )}
            {tool === 'pen' && trialPoint?.tangent && (
              <Command
                disabled={down}
                label='Independent handles'
                pressed={handles === 'free'}
                onClick={() => mode(handles === 'free' ? 'linked' : 'free')}
              >
                {handles === 'free' ? 'Free' : handles === 'aligned' ? 'Aligned' : 'Linked'}
              </Command>
            )}
            {tool === 'pen' && trialPoint?.tangent && (
              <Command
                disabled={down}
                label='Collinear handles'
                pressed={handles === 'aligned'}
                onClick={() => mode(handles === 'aligned' ? 'linked' : 'aligned')}
              >
                Align
              </Command>
            )}
            {nodes && (!trial?.knots || trial.raw) && (
              <Command
                label='Saved curve handles'
                disabled={down}
                onClick={() =>
                  setSavedHandles(
                    savedHandles === 'free'
                      ? 'linked'
                      : savedHandles === 'linked'
                        ? 'aligned'
                        : 'free',
                  )
                }
              >
                {savedHandles === 'free'
                  ? 'Free'
                  : savedHandles === 'linked'
                    ? 'Linked'
                    : 'Aligned'}
              </Command>
            )}
            {tool === 'pen' && (
              <Command
                label='Continue adjacent tangents'
                disabled={down || (!!trial && !trial.knots)}
                pressed={continueEnds}
                onClick={() => {
                  joinEnds(!continueEnds);
                  if (trial?.knots && arc && state)
                    set({
                      ...state,
                      trial: {
                        ...trial,
                        line: continueStroke(arc, trial.knots, smooth, !continueEnds, border),
                      },
                    });
                }}
              >
                Continue
              </Command>
            )}
            {tool === 'trace' && (
              <Command
                label='Simplify stroke in millimetres'
                disabled={down}
                onClick={() => {
                  const next =
                    precision === undefined
                      ? 0.25
                      : precision === 0.25
                        ? 0.5
                        : precision === 0.5
                          ? 1
                          : precision === 1
                            ? 2
                            : precision === 2
                              ? 3
                              : undefined;
                  try {
                    if (trial?.raw && state)
                      set({
                        ...state,
                        trial: {
                          ...freehand(
                            trial.raw,
                            next ?? Math.max(0.15, Math.min(1.25, unit * 1.25)) * strength,
                          ),
                          raw: trial.raw,
                        },
                      });
                    limit(next);
                    fail('');
                  } catch (e) {
                    fail(label(e));
                  }
                }}
              >
                {precision ? precision + ' mm' : 'Auto'}
              </Command>
            )}
            {state && nodes && picked !== undefined && picked > 0 && picked < nodes.length - 1 ? (
              <Command
                onClick={() => {
                  const next = nodes.slice(),
                    q = next[picked]!;
                  next[picked] =
                    q.incoming || q.outgoing
                      ? { x: q.x, y: q.y }
                      : node(throughKnots(nodes)[picked]!);
                  editNodes(state, next);
                }}
              >
                {nodes[picked]!.incoming || nodes[picked]!.outgoing ? 'Corner' : 'Smooth'}
              </Command>
            ) : (
              tool === 'pen' && (
                <Command
                  disabled={!!trial && !trial.knots}
                  pressed={smooth}
                  onClick={() => {
                    setSmooth(!smooth);
                    if (trial?.knots && arc && state)
                      set({
                        ...state,
                        trial: {
                          ...trial,
                          line: continueStroke(arc, trial.knots, !smooth, continueEnds, border),
                        },
                      });
                  }}
                >
                  smooth
                </Command>
              )
            )}
            {tool === 'notch' && (
              <Command
                onClick={() => {
                  flip(!reverse);
                  resetField();
                }}
              >
                reverse
              </Command>
            )}
            <Command label='Undo hand edit' disabled={!trial && !undo} onClick={previous}>
              ↶
            </Command>
            <Command
              label='Redo hand edit'
              disabled={!!trial || !redo}
              onClick={() => {
                close();
                redo?.();
              }}
            >
              ↷
            </Command>
          </header>
          {ruler.bar}
          {cursor && info && touch && info.height > 510 && (
            <div
              data-hand-lens=''
              className='absolute w-40 border border-borderColor bg-bgColor p-1'
              style={{
                top: Math.max(
                  70,
                  Math.min(
                    info.height - 315,
                    new DOMPoint(cursor.x, -cursor.y).matrixTransform(
                      layer.current!.getScreenCTM()!,
                    ).y -
                      info.top -
                      175,
                  ),
                ),
                [right ? 'right' : 'left']: 8,
              }}
            >
              <DetailView
                openPath
                points={trace ?? arc?.pts ?? ring}
                center={cursor}
                scale={2 / unit}
                marks={[{ p: cursor, name: '' }]}
                focus={0}
              />
            </div>
          )}
          {preview?.peer && link && preview.candidate && !desk?.aligned && (
            <div
              className={
                'absolute top-32 w-24 border border-borderColor bg-bgColor p-1 sm:hidden ' +
                (link.a.path.pts[0]!.x > 0 ? 'left-2' : 'right-2')
              }
            >
              <DraftShape
                original={fixture}
                fixture={preview.candidate}
                id={link.b.pieceId}
                edits={[]}
                focus={[preview.peer]}
              />
              <div className='truncate'>
                {fixture.pieceDisplayNames.get(link.b.pieceId) ?? link.b.pieceId}
              </div>
            </div>
          )}
          <footer>
            <div className='flex min-w-0 items-center gap-1'>
              {field !== undefined ? (
                <>
                  <Fields
                    items={[
                      {
                        label: tool === 'bend' ? 'Offset' : 'Along',
                        value: field,
                        update: number,
                        invalid: !!problem,
                      },
                    ]}
                    touch={touch}
                    pad={pad}
                    onPad={setPad}
                    right={right}
                    flip={() => setRight(!right)}
                  />
                  <Command disabled={!!problem} onClick={resetField}>
                    close input
                  </Command>
                </>
              ) : null}
              {state && !down && field === undefined && (tool === 'bend' || tool === 'notch') && (
                <Command
                  label='Exact hand input'
                  onClick={() => {
                    edit(value(distance ?? trial?.offset ?? 0));
                    if (touch) setPad(0);
                  }}
                >
                  mm
                </Command>
              )}
            </div>
            <div
              data-hand-status=''
              role='status'
              className={
                'min-w-0 flex-1 px-1 tabular-nums ' + (result ? 'text-error' : 'text-labelColor')
              }
            >
              {result || (
                <>
                  {readout && <span className='text-highlightColor'>{readout} </span>}
                  {guide?.label ??
                    (trial && !down ? preview?.note ?? (preview ? '' : 'Checking…') : status)}
                  {!down &&
                    preview &&
                    protectedEnds > 0 &&
                    (protectedEnds === 2 ? ' · Both corners kept' : ' · One corner kept')}
                </>
              )}
            </div>
            {canPair && tool === 'bend' && !lock && (
              <Command
                label='Shape both edges'
                pressed={both}
                onClick={() => {
                  pair(!both);
                  check(undefined);
                }}
              >
                both
              </Command>
            )}
            <Command onClick={cancel}>cancel</Command>
            <Command main disabled={!preview?.step || !!result || down} onClick={keep}>
              keep
            </Command>
          </footer>
        </div>,
        canvas,
      )}
    </>
  );
}
function pathOfLength(points: readonly Point[]) {
  return points.slice(1).reduce((sum, p, i) => sum + dist(points[i]!, p), 0);
}

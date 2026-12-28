import { FineMove } from './touch-actions';
import { useCadKeyboardHints } from './use-cad-keyboard-hints';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Input,
  CheckboxCommon,
  ArrowRightIcon,
  CheckIcon,
  ResetIcon,
  EnterFullScreenIcon,
  BorderDashedIcon,
  DotsHorizontalIcon,
} from 'ui';
import {
  Command,
  Fields,
  DetailView,
  useContourSurface,
  type NumberField,
} from './contour-controls';
import { dist } from 'lib/grade-map/geom';
import { footOnSegment } from 'lib/pattern-import/semantics/geom';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import {
  canvasHandleRadius,
  spacedCanvasPoints,
} from './vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { edgeLengthSpan, type EdgeLengthAnchor } from './edge-length';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { WorkspaceOutlineCurve } from './workspace-pieces';
import { type ShirtPieceEdit, mapShirtPiece } from './piece-edits';
import { displayedOutlineCurves, gripsAtStation } from './imported-outline-curves';
import {
  contourRuns,
  alongOutline,
  moveStations,
  normalDelta,
  outwardNormal,
  zoneLimit,
  ringDistances,
  constrainHandle,
  oppositeHandle,
  handleMove,
  type Handle,
  type Reach,
} from './contour-geometry';
import {
  ContourReport,
  coords,
  mm,
  signed,
  useContourReview,
  type PrepareContour,
  type Proposal,
} from './contour-review';

type Piece = ShirtFixture['pieces'][number];
type Point = ShirtPoint;
type Edge = { index: number; ratio: number; startId: string; endId: string };
type Selection = { ids: string[]; edge?: Edge; chain?: [string, string] };
type CurveGrip = { curve: WorkspaceOutlineCurve; handle: Handle; anchor: Point; vertexId: string };
type Hit =
  | { kind: 'point'; id: string }
  | { kind: 'edge'; edge: Edge }
  | { kind: 'handle'; grip: CurveGrip }
  | { kind: 'zone'; side: keyof Reach }
  | { kind: 'box' };
type Gesture = {
  hit: Hit;
  started: number;
  pointerId: number;
  client: Point;
  from: Point;
  matrix: DOMMatrix;
  selection: Selection;
  additive: boolean;
  touch: boolean;
  old: Selection;
  initialReach: Reach;
  resume?: {
    draft: Draft;
    tab: Tab;
    absolute: boolean;
    polar?: { length: string; angle: string };
    direction?: Point;
    error: string;
  };
  moved?: boolean;
  held?: boolean;
  timer?: number;
};
type Tab = 'move' | 'zone' | 'length' | 'curve';
type Panel =
  | 'actions'
  | 'pick'
  | 'select'
  | 'pieces'
  | 'motion'
  | 'range'
  | 'handle'
  | 'mode'
  | 'anchor'
  | 'seams';
type Draft = {
  proposal: Proposal;
  delta: Point;
  cursor?: Point;
  grips?: { grip: CurveGrip; to: Point }[];
};
type Props = {
  pieces: { id: string; label: string }[];
  onPiece: (id: string) => void;
  onFit: () => void;
  onExit: () => void;
  undo?: () => void;
  redo?: () => void;
  original: Piece;
  displayed: Piece;
  edit: ShirtPieceEdit;
  unit: number;
  canvas: HTMLDivElement | null;
  fixture: ShirtFixture;
  skipped: ReadonlySet<string>;
  prepare: PrepareContour;
  authored?: readonly WorkspaceOutlineCurve[];
  imported: readonly WorkspaceOutlineCurve[];
  onInsert: (index: number, ratio: number) => string;
  canDelete: (key: string) => boolean;
  onDelete?: (id: string) => void;
  onNotch: (at: Point) => void;
  onRound: (id: string) => void;
};
const empty: Selection = { ids: [] };
const zero = { x: 0, y: 0 };
const axes: Record<string, Point> = {
  ArrowDown: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
const val = (x: number) => String(Number(x.toFixed(3)));
const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : NaN);
const plus = (p: Point, d: Point) => ({ x: p.x + d.x, y: p.y + d.y });
function local(client: Point, matrix: DOMMatrix) {
  const pt = new DOMPoint(client.x, client.y).matrixTransform(matrix);
  return { x: pt.x, y: -pt.y };
}
export function ShirtPieceHandles({
  pieces,
  onPiece,
  onFit,
  onExit,
  undo,
  redo,
  original,
  displayed,
  edit,
  unit,
  canvas,
  fixture,
  skipped,
  prepare,
  authored,
  imported,
  onInsert,
  onDelete,
  canDelete,
  onNotch,
  onRound,
}: Props) {
  useContourSurface(canvas);
  const keyboardHints = useCadKeyboardHints();
  const touch = useMediaQuery('(any-pointer: coarse)');
  const vertices = displayed.contours[0].vertices;
  const count = vertices.length;
  const id = displayed.pieceId;
  const indexById = useMemo(() => new Map(vertices.map((v, i) => [v.vertexId, i])), [vertices]);
  const indexOf = (key: string) => indexById.get(key) ?? -1;
  const curves = useMemo(
    () => (authored?.length ? displayedOutlineCurves(original, displayed, authored) : imported),
    [original, displayed, authored, imported],
  );
  const runs = useMemo(() => contourRuns(vertices, curves), [vertices, curves]);
  const [selection, setSelection] = useState<Selection>(empty);
  const [multi, setMulti] = useState(false);
  const [absolute, setAbsolute] = useState(false);
  const [normal, setNormal] = useState(false);
  const [raw, setRaw] = useState(false);
  const [single, setSingle] = useState(false);
  const [smooth, setSmooth] = useState<ReadonlySet<string>>(new Set());
  const [locked, setLocked] = useState(false);
  const [hover, setHover] = useState<Edge>();
  const [tab, setTab] = useState<Tab>('move');
  const [panel, setPanel] = useState<Panel>();
  const [pad, setPad] = useState<number>();
  const [right, setRight] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [addPick, setAddPick] = useState(false);
  const [linked, setLinked] = useState(false);
  const [beyond, setBeyond] = useState(false);
  const [rangeText, setRangeText] = useState<Partial<Record<keyof Reach, string>>>({});
  const [handleIndex, setHandleIndex] = useState(0);
  const [polar, setPolar] = useState<{ length: string; angle: string }>();
  const [baseline, setBaseline] = useState<{
    reach: Reach;
    single: boolean;
    linked: boolean;
    beyond: boolean;
  }>();
  const [draft, setDraft] = useState<Draft>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [distance, setDistance] = useState('');
  const [typed, setTyped] = useState({ x: '', y: '' });
  const [length, setLength] = useState<string>();
  const [anchor, setAnchor] = useState<EdgeLengthAnchor>('start');
  const [keep, setKeep] = useState(false);
  const [box, setBox] = useState<Point[]>();
  const [choices, setChoices] = useState<Hit[]>([]);
  const [reach, setReach] = useState<Reach>({ before: 0, after: 0 });
  const group = useRef<SVGGElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef<{ at: number; client: Point; edge: Edge } | undefined>(undefined);
  const arrow = useRef<{ key: string; draft: Draft } | undefined>(undefined);
  const typedDirection = useRef<Point | undefined>(undefined);
  const focusField = useRef<string | undefined>(undefined);
  const first = indexOf(selection.ids[0] ?? '');
  const last = indexOf(selection.ids.at(-1) ?? '');
  const selected = new Set(selection.ids);
  const only = selection.ids.length === 1 ? vertices[first] : undefined;
  const ordered = !!(only || selection.chain || selection.edge);
  const limit = ordered && first >= 0 && last >= 0 ? zoneLimit(vertices, first, last) : 0;
  const cornerIds = useMemo(
    () => new Set([...runs.values()].flatMap((r) => [r.startId, r.endId])),
    [runs],
  );
  const cap = initialReach(selection, limit);
  const limits = beyond ? { before: limit, after: limit } : cap;
  const activeReach = {
    before: Math.min(reach.before, limits.before),
    after: Math.min(reach.after, limits.after),
  };
  const lengthPoints =
    selection.edge && edgeLengthSpan(vertices, selection.edge.startId, selection.edge.endId);
  const measured = lengthPoints ? polylineLength(lengthPoints.map((v) => v.pointMm)) : 0;
  const normalAxis = useMemo(
    () =>
      first < 0
        ? undefined
        : outwardNormal(vertices, selection.edge?.index ?? first, !!selection.edge),
    [vertices, first, selection.edge],
  );
  const normalAmount = (d: Point) => (normalAxis ? normalAxis.x * d.x + normalAxis.y * d.y : 0);
  // Pointer and key samples already have a local preview. Only validate the settled draft.
  const result = useContourReview(
    fixture,
    id,
    draft?.cursor || arrow.current ? undefined : draft?.proposal,
    prepare,
    skipped,
  );
  const exact = result?.proposal === draft?.proposal ? result : undefined;
  const offsets = new Map(draft?.proposal.move.offsets?.map((o) => [o.vertexId, o]));
  const lengthMap = draft?.proposal.target
    ? mapShirtPiece(original, { ...edit, moves: [...edit.moves, draft.proposal.move] })
    : undefined;
  const positions = vertices.map(({ vertexId, pointMm }, i) => {
    const o = offsets.get(vertexId);
    return (
      exact?.points?.[i] ??
      (o
        ? { x: pointMm.x + o.dx, y: pointMm.y + o.dy }
        : lengthMap
          ? lengthMap(original.contours[0].vertices[i]!.pointMm)
          : pointMm)
    );
  });
  const controlCurves = useMemo(
    () =>
      only && !authored?.length
        ? gripsAtStation(original, displayed, curves, only.vertexId)
        : curves,
    [original, displayed, curves, only, authored],
  );
  const grips: CurveGrip[] = [];
  const allGrips: CurveGrip[] = [];
  for (const curve of controlCurves) {
    const a = indexOf(curve.startId),
      b = indexOf(curve.endId);
    if (a < 0 || b < 0) continue;
    const inside = first >= 0 && (first - a + count) % count < (b - a + count) % count;
    for (const handle of ['startControl', 'endControl'] as const) {
      const key = handle === 'startControl' ? curve.startId : curve.endId;
      const grip = { curve, handle, anchor: vertices[indexOf(key)]!.pointMm, vertexId: key };
      allGrips.push(grip);
      if (
        (only && (key === only.vertexId || (inside && first !== a))) ||
        (selection.edge && inside)
      )
        grips.push(grip);
    }
  }
  const markers = useMemo(() => {
    if (raw || count <= 64) return new Set(vertices.map((_, i) => i));
    const priorities = vertices.flatMap(({ vertexId }, i) =>
      cornerIds.has(vertexId) ||
      vertexId.includes(':point:') ||
      (vertexId.includes(':cut:') && vertexId.split(':').at(-1)!.length > 12)
        ? [i]
        : [],
    );
    for (let i = 0; i < 32; i++) {
      const index = vertices.findIndex((v) => v.normalizedArc >= i / 32);
      if (index >= 0) priorities.push(index);
    }
    return spacedCanvasPoints(
      vertices.map((v) => v.pointMm),
      priorities,
      (touch ? 16 : 7) * unit,
    );
  }, [vertices, unit, touch, raw, cornerIds, count]);
  const [roving, setRoving] = useState('');
  const visible = (i: number) =>
    markers.has(i) ||
    (selection.edge || selection.chain
      ? i === first || i === last
      : selected.has(vertices[i]!.vertexId));
  const fallbackIndex = first >= 0 ? first : markers.values().next().value ?? 0;
  const [focusType, focusIndex] = roving.split(':');
  const focusValid =
    focusType === 'point'
      ? !!vertices[Number(focusIndex)] && visible(Number(focusIndex))
      : focusType === 'edge' &&
        !!vertices[Number(focusIndex)] &&
        runs.get(Number(focusIndex))?.startId === vertices[Number(focusIndex)]!.vertexId;
  const tabStop = focusValid ? roving : 'point:' + fallbackIndex;
  function range(a: string, b: string) {
    return edgeLengthSpan(vertices, a, b)?.map((v) => v.vertexId) ?? [];
  }
  function initialReach(s: Selection, ceiling?: number): Reach {
    const a = indexOf(s.ids[0] ?? ''),
      b = indexOf(s.ids.at(-1) ?? '');
    if (a < 0 || b < 0 || (s.ids.length > 1 && !s.edge && !s.chain)) return { before: 0, after: 0 };
    const max =
      ceiling ??
      Math.min(zoneLimit(vertices, a, b), Math.max(12, Math.min(edit.widthMm, edit.heightMm) / 3));
    function stop(i: number, dir: number) {
      let d = 0;
      for (let n = 0; n < count && d < max; n++) {
        const next = (i + dir + count) % count;
        d += dist(vertices[i]!.pointMm, vertices[next]!.pointMm);
        i = next;
        if (cornerIds.has(vertices[i]!.vertexId)) break;
      }
      return Math.min(d, max);
    }
    return { before: stop(a, -1), after: stop(b, 1) };
  }
  function clearDraft() {
    setPanel(undefined);
    setPad(undefined);
    setPolar(undefined);
    setRangeText({});
    setBaseline(undefined);
    setDraft(undefined);
    setPending(false);
    setError('');
    setDistance('');
    setAbsolute(false);
    setTyped({ x: '', y: '' });
    setLength(undefined);
    typedDirection.current = undefined;
    arrow.current = undefined;
  }
  function choose(s: Selection, view: Tab = 'move') {
    setLinked(false);
    clearDraft();
    setSelection(s);
    setHandleIndex(0);
    setTab(view);
    if (view === 'move' && s.ids.length === 1 && !normal) {
      const p = vertices[indexOf(s.ids[0]!)]?.pointMm;
      if (p) {
        setAbsolute(true);
        setTyped({ x: val(p.x), y: val(p.y) });
      }
    }
    setReach(initialReach(s));
  }
  function chooseHit(hit: Hit, additive = false, menu = false) {
    let s = selection;
    if (hit.kind === 'point') {
      const ids = additive
        ? selected.has(hit.id)
          ? selection.ids.filter((k) => k !== hit.id)
          : [...selection.ids, hit.id]
        : [hit.id];
      s = { ids };
      choose(s);
      if (menu) setPanel('actions');
    } else if (hit.kind === 'edge') {
      const { edge } = hit;
      const ids = range(edge.startId, edge.endId);
      s = additive ? { ids: [...new Set([...selection.ids, ...ids])] } : { ids, edge };
      choose(s, additive ? 'move' : 'length');
      if (menu) setPanel('actions');
    }
    return s;
  }
  function asChain(reverse = false) {
    const ends = selection.chain ?? [selection.ids[0]!, selection.ids.at(-1)!];
    const a = ends[reverse ? 1 : 0]!,
      b = ends[reverse ? 0 : 1]!;
    choose({ ids: range(a, b), chain: [a, b] });
  }
  function guard(fn: () => void) {
    try {
      setError('');
      fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function apply(next = draft) {
    if (!next || (next === draft && (error || exact?.error))) return;
    release();
    guard(() => {
      // Only reuse a validated plan while both its input and parent snapshot match.
      const plan =
        exact?.proposal === next.proposal && exact.prepare === prepare ? exact.plan : undefined;
      (plan ?? prepare(next.proposal)).apply();
      if (dock.current?.contains(document.activeElement)) canvas?.focus({ preventScroll: true });
      clearDraft();
    });
  }
  function deltaDraft(
    s: Selection,
    delta: Point,
    perpendicular = false,
    limitsOverride?: Reach,
  ): Draft {
    const i = s.edge?.index ?? indexOf(s.ids[0]!);
    if (perpendicular && i >= 0) {
      const a = s.edge ? i : (i + count - 1) % count,
        b = (i + 1) % count;
      delta = normalDelta(vertices[a]!.pointMm, vertices[b]!.pointMm, delta);
    }
    if (
      !Number.isFinite(delta.x) ||
      !Number.isFinite(delta.y) ||
      Math.hypot(delta.x, delta.y) > 2000
    )
      throw new Error('Enter a displacement up to 2,000 mm.');
    const move = moveStations(
      vertices,
      s.ids,
      delta,
      limitsOverride ??
        (single
          ? { before: 0, after: 0 }
          : s.ids === selection.ids
            ? activeReach
            : initialReach(s)),
    );
    return { proposal: { move }, delta };
  }
  function curveDraft(grip: CurveGrip, to: Point, lock = locked, independent = false): Draft {
    const { curve, handle, anchor, vertexId } = grip;
    const control = curve[handle];
    if (lock) to = constrainHandle(anchor, control, to);
    const moves: { grip: CurveGrip; to: Point }[] = [];
    if (!independent && smooth.has(vertexId)) {
      const peer = allGrips.find((g) => g.curve !== curve && g.vertexId === vertexId);
      if (peer) moves.push({ grip: peer, to: oppositeHandle(anchor, to, peer.curve[peer.handle]) });
      else to = constrainHandle(anchor, control, to);
    }
    moves.push({ grip, to });
    return {
      proposal: {
        move: handleMove(
          original.contours[0].vertices,
          moves.map(({ grip, to }) => ({ ...grip, to })),
          !!authored?.length,
        ),
      },
      delta: { x: to.x - control.x, y: to.y - control.y },
      grips: moves,
    };
  }
  function smoothPoint(key: string) {
    const connected = allGrips.filter((g) => g.vertexId === key);
    const [one, two] = connected;
    if (!one) {
      onRound(key);
      choose(empty);
      return;
    }
    const i = indexOf(key);
    const other =
      two?.curve[two.handle] ??
      vertices[(i + (one.handle === 'startControl' ? -1 : 1) + count) % count]!.pointMm;
    const to = oppositeHandle(one.anchor, other, one.curve[one.handle]);
    if (dist(to, one.curve[one.handle]) > 0.001) {
      setDraft(curveDraft(one, to, false, true));
      setPending(true);
      setHandleIndex(
        Math.max(
          0,
          grips.findIndex((g) => g.curve === one.curve && g.handle === one.handle),
        ),
      );
      setTab('curve');
    }
    setSmooth(new Set(smooth).add(key));
  }
  function edgeAt(index: number, point?: Point): Edge {
    const a = vertices[index]!,
      b = vertices[(index + 1) % count]!;
    const ratio = point ? footOnSegment(point, a.pointMm, b.pointMm).t : 0.5;
    const run = runs.get(index);
    return { index, ratio, startId: run?.startId ?? a.vertexId, endId: run?.endId ?? b.vertexId };
  }
  function split(edge: Edge) {
    guard(() => {
      const key = onInsert(edge.index, edge.ratio > 0.001 && edge.ratio < 0.999 ? edge.ratio : 0.5);
      choose({ ids: [key] });
      setChoices([]);
    });
  }
  function atEdge(edge: Edge) {
    const a = vertices[edge.index]!.pointMm,
      b = vertices[(edge.index + 1) % count]!.pointMm;
    return { x: a.x + (b.x - a.x) * edge.ratio, y: a.y + (b.y - a.y) * edge.ratio };
  }
  function changeReach(next: Reach, off = false) {
    setSingle(off);
    setReach(next);
    setError('');
    setRangeText({});
    if (draft && !draft.grips && !draft.proposal.target)
      guard(() =>
        setDraft(deltaDraft(selection, draft.delta, false, off ? { before: 0, after: 0 } : next)),
      );
  }
  function changeSide(side: keyof Reach, text: string, link = linked) {
    const value = num(text);
    const max = link ? Math.min(limits.before, limits.after) : limits[side];
    if (!Number.isFinite(value) || value < 0 || value > max + 0.0005) {
      if (value > max)
        changeReach(link ? { before: max, after: max } : { ...activeReach, [side]: max });
      setError('Range ' + (side === 'before' ? 'A' : 'B') + ' · 0 – ' + val(max) + ' mm');
    } else {
      const n = Math.min(value, max);
      changeReach(link ? { before: n, after: n } : { ...activeReach, [side]: n });
    }
    setRangeText({ [side]: text });
  }
  function setVector(next: { x: string; y: string }) {
    setTyped(next);
    setDistance('');
    typedDirection.current = undefined;
    setDraft(undefined);
    setError('');
    setPending(true);
    const origin = absolute && only ? only.pointMm : zero;
    const x = next.x ? num(next.x) - origin.x : 0,
      y = next.y ? num(next.y) - origin.y : 0;
    if (!Number.isFinite(x) || !Number.isFinite(y) || (!x && !y)) return;
    guard(() => {
      setDraft(deltaDraft(selection, { x, y }, normal));
      setPending(true);
    });
  }
  function setNormalTravel(text: string) {
    setDistance(text);
    setPending(true);
    setError('');
    setDraft(undefined);
    const d = num(text);
    if (!normalAxis || !Number.isFinite(d) || !d) return;
    guard(() => setDraft(deltaDraft(selection, { x: normalAxis.x * d, y: normalAxis.y * d })));
  }
  function setTravel(text: string) {
    setDistance(text);
    setPending(true);
    setDraft(undefined);
    setError('');
    const d = num(text),
      axis = typedDirection.current;
    if (!axis || !Number.isFinite(d) || !d) {
      setDraft(undefined);
      return;
    }
    guard(() => {
      setDraft(deltaDraft(selection, { x: axis.x * d, y: axis.y * d }));
      setPending(true);
    });
  }
  function previewLength(text: string, fix = anchor, neighbors = keep) {
    setLength(text);
    setPending(!!text);
    setAnchor(fix);
    setKeep(neighbors);
    setDraft(undefined);
    setError('');
    if (!selection.edge || !measured || !text) return;
    const target = num(text);
    if (!(target >= 1 && target <= 2000)) {
      setError('Enter a length from 1 to 2,000 mm.');
      return;
    }
    if (Math.abs(target - measured) < 0.005) return;
    const { startId, endId } = selection.edge;
    const radius = Math.min(
      2000,
      Math.max(12, Math.min(70, measured / 3), Math.abs(target - measured) * 2),
    );
    setDraft({
      delta: zero,
      proposal: {
        move: {
          vertexId: startId,
          endVertexId: endId,
          edgeLength: {
            scale: target / measured,
            anchor: fix,
            lockNeighbors: neighbors ? true : undefined,
          },
          dx: 0,
          dy: 0,
          radius,
        },
        target: { start: startId, end: endId, lengthMm: target },
      },
    });
    setPending(true);
  }
  function findHits(point: Point, target: Element, isTouch: boolean): Hit[] {
    const side = target.getAttribute('data-contour-limit');
    if (side === 'before' || side === 'after') return [{ kind: 'zone', side }];
    const handle = target.getAttribute('data-grip');
    const tolerance = (isTouch ? 22 : 5) * unit;
    if (handle !== null && grips[+handle]) {
      // Overlapping finger targets must not make the selected anchor
      // unreachable. Resolve this small cluster in material coordinates.
      const nearest = grips.reduce((a, b) =>
        dist(gripTo(a), point) <= dist(gripTo(b), point) ? a : b,
      );
      if (!only || dist(gripTo(nearest), point) < dist(only.pointMm, point))
        return [{ kind: 'handle', grip: nearest }];
    }
    const points = vertices
      .flatMap((v, i) => {
        const d = dist(v.pointMm, point);
        if (d > tolerance) return [];
        if (visible(i)) return [v];
        // Still expose unresolved pairs when ordinary DXF samples are hidden.
        if (d > unit * (isTouch ? 7 : 3)) return [];
        const close = [(i + count - 1) % count, (i + 1) % count].some(
          (j) => dist(v.pointMm, vertices[j]!.pointMm) < Math.min(0.35, unit * 2),
        );
        return close || d <= Math.min(1.5 * unit, 0.35) ? [v] : [];
      })
      .sort((a, b) => dist(a.pointMm, point) - dist(b.pointMm, point));
    const edges = vertices
      .map((v, i) => ({
        i,
        d: footOnSegment(point, v.pointMm, vertices[(i + 1) % count]!.pointMm).d,
      }))
      .filter((e) => e.d <= tolerance)
      .sort((a, b) => a.d - b.d);
    const hits: Hit[] = points.map((v) => ({ kind: 'point', id: v.vertexId }));
    const runsSeen = new Set<string>();
    for (const { i } of edges) {
      const edge = edgeAt(i, point);
      if (!runsSeen.has(edge.startId)) hits.push({ kind: 'edge', edge });
      runsSeen.add(edge.startId);
    }
    if (!hits.length) return [{ kind: 'box' }];
    if (points.length > 2 && hits.length > points.length)
      hits.splice(2, 0, ...hits.splice(points.length, 1));
    // Preserve a direct hit on an edge even beside a generous touch target.
    if (
      points.length &&
      edges.length &&
      dist(points[0]!.pointMm, point) > (isTouch ? 10 : 4.5) * unit &&
      edges[0]!.d < 4 * unit
    )
      hits.unshift(...hits.splice(Math.min(points.length, 2), 1));
    return hits;
  }
  function showMenu(hit: Hit) {
    if (hit.kind === 'point' || hit.kind === 'edge') chooseHit(hit, false, true);
    else if (hit.kind === 'handle') {
      setHandleIndex(grips.indexOf(hit.grip));
      setTab('curve');
      setPanel('mode');
    }
  }
  function down(e: PointerEvent<SVGGElement>) {
    if (e.button !== 0 || gesture.current || !(e.target instanceof SVGElement)) return;
    e.stopPropagation();
    e.preventDefault();
    setPanel(undefined);
    setPad(undefined);
    const zone = e.target.hasAttribute('data-contour-limit');
    if (!zone && !draft && (pending || error)) clearDraft();
    const matrix = e.currentTarget.getScreenCTM()?.inverse();
    if (!matrix) return;
    const client = { x: e.clientX, y: e.clientY },
      from = local(client, matrix);
    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    // A second drag refines the same proposal, in the coordinates of the preview.
    if (!zone && pending && draft) {
      const tolerance = (isTouch ? 22 : 6) * unit;
      let hit: Hit | undefined;
      if (draft.grips && activeGrip && dist(gripTo(activeGrip), from) <= tolerance) {
        hit = { kind: 'handle', grip: activeGrip };
      } else if (!draft.grips && !draft.proposal.target) {
        if (selection.edge || selection.chain) {
          const index = Number(e.target.getAttribute('data-contour-index') ?? -1);
          if (
            index >= 0 &&
            selected.has(vertices[index]!.vertexId) &&
            selected.has(vertices[(index + 1) % count]!.vertexId)
          )
            hit = { kind: 'edge', edge: selection.edge ?? edgeAt(index) };
        }
        if (!hit) {
          const index = positions.findIndex(
            (p, i) => selected.has(vertices[i]!.vertexId) && dist(p, from) <= tolerance,
          );
          if (index >= 0) hit = { kind: 'point', id: vertices[index]!.vertexId };
        }
      }
      canvas?.focus({ preventScroll: true });
      if (!hit) return;
      gesture.current = {
        hit,
        started: e.timeStamp,
        pointerId: e.pointerId,
        client,
        from,
        matrix,
        selection,
        old: selection,
        additive: false,
        touch: isTouch,
        initialReach: reach,
        resume: { draft, tab, absolute, polar, direction: typedDirection.current, error },
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    const hits = findHits(from, e.target, isTouch);
    let hit = hits[0]!;
    const additive = e.shiftKey || multi;
    const area = canvas?.getBoundingClientRect();
    if (area) setRight(client.x < area.left + area.width / 2);
    if (hit.kind === 'point' && hits[1]?.kind === 'point') {
      const chosen = hits.find((h) => h.kind === 'point' && h.id === only?.vertexId);
      const near = dist(vertices[indexOf(hit.id)]!.pointMm, from);
      if (!additive && chosen && only && dist(only.pointMm, from) <= near + unit) hit = chosen;
      else if (
        dist(vertices[indexOf(hits[1].id)]!.pointMm, from) <=
        near + unit * (isTouch ? 6 : 2)
      ) {
        setChoices(hits);
        setAddPick(additive);
        setHighlight(0);
        setPanel('pick');
        canvas?.focus({ preventScroll: true });
        return;
      }
    }
    if (hit.kind === 'handle') {
      setHandleIndex(grips.indexOf(hit.grip));
      setTab('curve');
    }
    if (hit.kind === 'point' && tab === 'curve') setTab('move');
    if (hit.kind === 'handle') setPolar(undefined);
    setChoices(hits);
    setHover(undefined);
    let s = selection;
    if (hit.kind === 'point' && !additive && (!selected.has(hit.id) || !!selection.edge))
      s = chooseHit(hit);
    if (
      hit.kind === 'edge' &&
      !additive &&
      !(
        selection.chain &&
        selected.has(vertices[hit.edge.index]!.vertexId) &&
        selected.has(vertices[(hit.edge.index + 1) % count]!.vertexId)
      )
    ) {
      if (selection.edge?.startId === hit.edge.startId && selection.edge.endId === hit.edge.endId) {
        s = { ...selection, edge: hit.edge };
        setSelection(s);
        setTab('length');
      } else s = chooseHit(hit);
    }
    if (hit.kind === 'point') {
      const point = Array.from(
        e.currentTarget.querySelectorAll<SVGElement>('[data-contour-point]'),
      ).find((el) => el.dataset.contourPoint === hit.id);
      point?.focus({ preventScroll: true });
    } else if (hit.kind === 'edge') {
      e.currentTarget
        .querySelector<SVGElement>('[data-contour-index="' + hit.edge.index + '"]')
        ?.focus({ preventScroll: true });
    } else if (hit.kind === 'handle') e.target.focus({ preventScroll: true });
    else canvas?.focus({ preventScroll: true });
    const g: Gesture = {
      hit,
      started: e.timeStamp,
      client,
      from,
      pointerId: e.pointerId,
      matrix,
      selection: s,
      old: selection,
      additive,
      touch: isTouch,
      initialReach: reach,
    };
    gesture.current = g;
    if (isTouch && (hit.kind === 'edge' || hit.kind === 'point' || hit.kind === 'handle')) {
      g.timer = window.setTimeout(() => {
        if (gesture.current !== g || g.moved) return;
        g.held = true;
        lastTap.current = undefined;
        showMenu(hit);
      }, 510);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function release() {
    const g = gesture.current;
    gesture.current = null;
    if (g) {
      window.clearTimeout(g.timer);
      if (group.current?.hasPointerCapture(g.pointerId))
        group.current.releasePointerCapture(g.pointerId);
    }
    setBox(undefined);
    return g;
  }
  function cancel() {
    const g = release();
    if (g?.resume) {
      const previous = g.resume;
      setDraft(previous.draft);
      setTab(previous.tab);
      setAbsolute(previous.absolute);
      setPolar(previous.polar);
      typedDirection.current = previous.direction;
      setError(previous.error);
      return;
    }
    if (g) {
      setReach(g.initialReach);
      setSelection(g.old);
    }
    clearDraft();
    if (baseline) {
      setReach(baseline.reach);
      setSingle(baseline.single);
      setLinked(baseline.linked);
      setBeyond(baseline.beyond);
    }
    setTab(selection.edge ? 'length' : 'move');
    setHover(undefined);
    lastTap.current = undefined;
  }
  function moveBox(g: Gesture, client: Point) {
    return [g.client, { x: client.x, y: g.client.y }, client, { x: g.client.x, y: client.y }].map(
      (p) => local(p, g.matrix),
    );
  }
  function moveLimit(side: keyof Reach, at: Point) {
    const limit = linked ? Math.min(limits.before, limits.after) : limits[side];
    const distances = ringDistances(vertices),
      total = distances[count]!;
    const boundary = alongOutline(
      vertices,
      side === 'before' ? first : last,
      side === 'before' ? -1 : 1,
      limit,
    );
    let best = dist(boundary, at),
      mm = limit;
    for (let i = 0; i < count; i++) {
      const foot = footOnSegment(at, vertices[i]!.pointMm, vertices[(i + 1) % count]!.pointMm);
      const arc = distances[i]! + foot.t * (distances[i + 1]! - distances[i]!);
      const d =
        (total + (side === 'before' ? distances[first]! - arc : arc - distances[last]!)) % total;
      if (d <= limit + 1e-6 && foot.d < best) {
        best = foot.d;
        mm = d;
      }
    }
    if (Number.isFinite(best)) changeSide(side, val(Math.min(limit, mm)));
  }
  function sample(g: Gesture, client: Point, alt: boolean, ctrl: boolean): Draft | undefined {
    if (g.held || (!g.resume && typedDirection.current && g.hit.kind !== 'zone')) return;
    if (!g.moved && dist(client, g.client) < (g.touch ? 5 : 3)) return;
    g.moved = true;
    window.clearTimeout(g.timer);
    const point = local(client, g.matrix);
    if (g.resume) {
      typedDirection.current = undefined;
      setPolar(undefined);
    }
    const delta = plus(g.resume?.draft.delta ?? zero, {
      x: point.x - g.from.x,
      y: point.y - g.from.y,
    });
    const hit = g.hit;
    if (hit.kind === 'box') {
      setBox(moveBox(g, client));
      return;
    }
    if (hit.kind === 'zone') {
      moveLimit(hit.side, point);
      return;
    }
    if (
      g.additive &&
      ((hit.kind === 'point' && !g.selection.ids.includes(hit.id)) || hit.kind === 'edge')
    )
      return;
    const change =
      hit.kind === 'handle'
        ? curveDraft(hit.grip, plus(hit.grip.curve[hit.grip.handle], delta), locked || ctrl, alt)
        : deltaDraft(g.selection, delta, alt || normal);
    return { ...change, cursor: client };
  }
  function move(e: PointerEvent<SVGGElement>) {
    const g = gesture.current;
    if (!g) {
      if (e.pointerType === 'mouse' && !e.buttons && e.target instanceof Element) {
        const index = e.target.getAttribute('data-contour-index');
        if (index !== null && hover?.index !== +index) setHover(edgeAt(+index));
        if (index === null && hover) setHover(undefined);
      }
      return;
    }
    if (e.pointerId !== g.pointerId) return;
    e.stopPropagation();
    guard(() => {
      const change = sample(g, { x: e.clientX, y: e.clientY }, e.altKey, e.ctrlKey || e.metaKey);
      if (change) {
        setDraft(change);
        setTab(change.grips ? 'curve' : tab === 'zone' ? 'zone' : 'move');
        setAbsolute(false);
      }
    });
  }
  function finish(e: PointerEvent<SVGGElement>) {
    if (e.pointerId !== gesture.current?.pointerId) return;
    e.stopPropagation();
    const g = gesture.current;
    const { hit } = g;
    const client = { x: e.clientX, y: e.clientY };
    let change: Draft | undefined;
    guard(() => {
      change = sample(g, client, e.altKey, e.ctrlKey || e.metaKey);
    });
    release();
    if (g.held || typedDirection.current || (g.resume && !g.moved)) return;
    if (hit.kind === 'box') {
      if (!g.moved) {
        choose(empty);
        return;
      }
      const ids = vertices.flatMap(({ pointMm, vertexId }, i) => {
        if (!visible(i)) return [];
        const p = new DOMPoint(pointMm.x, -pointMm.y).matrixTransform(g.matrix.inverse());
        return (p.x - g.client.x) * (p.x - client.x) <= 0 &&
          (p.y - g.client.y) * (p.y - client.y) <= 0
          ? [vertexId]
          : [];
      });
      if (ids.length) choose({ ids: [...new Set([...(g.additive ? selection.ids : []), ...ids])] });
      return;
    }
    if (hit.kind === 'zone') return;
    if (g.moved) {
      lastTap.current = undefined;
      if (!change || Math.hypot(change.delta.x, change.delta.y) < 0.005) {
        if (g.resume && !change) setDraft(g.resume.draft);
        else clearDraft();
        return;
      }
      setDraft({ ...change, cursor: undefined });
      setPending(true);
      setTab(change.grips ? 'curve' : tab === 'zone' ? 'zone' : 'move');
      setAbsolute(false);
      setTyped({ x: val(change.delta.x), y: val(change.delta.y) });
      if (normal) setDistance(val(normalAmount(change.delta)));
      return;
    }
    if (g.additive) {
      chooseHit(hit, true);
      return;
    }
    if (hit.kind === 'point' && g.selection.ids.length > 1) chooseHit(hit);
    else if (hit.kind === 'point' && only && tab === 'move' && !normal && !absolute)
      motion('absolute');
    if (hit.kind === 'edge' && !g.selection.chain) {
      const tap = lastTap.current;
      if (
        tap &&
        // Measure the pause between contacts, excluding rendering latency
        // and the time the second finger stays down.
        g.started >= tap.at &&
        g.started - tap.at < 420 &&
        dist(client, tap.client) < (g.touch ? 16 : 6) &&
        tap.edge.startId === hit.edge.startId
      ) {
        lastTap.current = undefined;
        split(hit.edge);
        return;
      }
      lastTap.current = { client, at: e.timeStamp, edge: hit.edge };
    } else lastTap.current = undefined;
  }
  function key(e: KeyboardEvent<SVGElement>, hit: Hit) {
    if (e.metaKey || e.ctrlKey || pending || gesture.current) return;
    const k = e.key.toLowerCase();
    if (
      ['PageUp', 'PageDown', 'Home', 'End'].includes(e.key) ||
      e.code === 'BracketLeft' ||
      e.code === 'BracketRight'
    ) {
      e.preventDefault();
      e.stopPropagation();
      const items = Array.from(
        group.current?.querySelectorAll<SVGElement>('[data-contour-nav]') ?? [],
      );
      const at = items.indexOf(e.currentTarget);
      const step = e.key === 'PageUp' || e.code === 'BracketLeft' ? -1 : 1;
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : (at + step + items.length) % items.length;
      items[next]?.focus({ preventScroll: true });
      return;
    }
    if (e.key === 'F10' && e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      showMenu(hit);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (hit.kind === 'edge') focusField.current = 'length';
      if (hit.kind === 'handle') {
        setTab('curve');
        setHandleIndex(grips.indexOf(hit.grip));
      } else chooseHit(hit, e.shiftKey);
      return;
    }
    if (hit.kind === 'point' && ['x', 'delete', 'backspace'].includes(k)) {
      e.preventDefault();
      e.stopPropagation();
      if (k === 'x') split(edgeAt(indexOf(hit.id)));
      else if (onDelete && canDelete(hit.id))
        guard(() => {
          onDelete(hit.id);
          choose(empty);
        });
      return;
    }
    const axis = axes[e.key];
    if (!axis || hit.kind === 'edge') return;
    e.preventDefault();
    e.stopPropagation();
    guard(() => {
      let s = selection;
      if (hit.kind === 'point' && (!selected.has(hit.id) || selection.edge)) s = chooseHit(hit);
      const prior = arrow.current?.draft.delta ?? zero;
      const step = e.shiftKey ? 5 : 1;
      const delta = { x: prior.x + axis.x * step, y: prior.y + axis.y * step };
      const next =
        hit.kind === 'handle'
          ? curveDraft(hit.grip, plus(hit.grip.curve[hit.grip.handle], delta))
          : { ...deltaDraft(s, delta, false) };
      arrow.current = { key: e.key, draft: next };
      setDraft(next);
    });
  }
  useEffect(() => {
    function escape(e: globalThis.KeyboardEvent) {
      if (e.isComposing) return;
      if (panel === 'pick' && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Enter') pick(highlight);
        else
          setHighlight(
            (i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length,
          );
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (panel) {
          setPanel(undefined);
          return;
        }
        if (pad !== undefined) {
          setPad(undefined);
          (document.activeElement as HTMLElement)?.blur();
          return;
        }
        if (gesture.current || draft || pending || error) {
          cancel();
          return;
        }
        if (tab === 'zone' || tab === 'curve') {
          setTab('move');
          return;
        }
        if (selection.ids.length || multi || normal) {
          choose(empty);
          setMulti(false);
          setNormal(false);
          return;
        }
        onExit();
        return;
      }
      if (
        tab === 'zone' &&
        !panel &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        ['KeyA', 'KeyB'].includes(e.code)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const field =
          dock.current?.querySelectorAll<HTMLInputElement>('footer input')[
            e.code === 'KeyA' ? 0 : 1
          ];
        field?.focus({ preventScroll: true });
        field?.select();
        return;
      }
      if (e.target instanceof HTMLInputElement && !gesture.current && e.key !== 'Enter') return;
      if ((e.metaKey || e.ctrlKey) && ['KeyZ', 'KeyY'].includes(e.code)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (pending || draft || gesture.current) cancel();
        else (e.shiftKey || e.code === 'KeyY' ? redo : undo)?.();
        return;
      }
      if (e.key === 'Enter' && draft && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        apply();
        return;
      }
      if (
        gesture.current?.moved &&
        draft &&
        !draft.grips &&
        !typedDirection.current &&
        /^[0-9.,-]$/.test(e.key)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const d = Math.hypot(draft.delta.x, draft.delta.y);
        if (!d) return;
        typedDirection.current = { x: draft.delta.x / d, y: draft.delta.y / d };
        focusField.current = 'distance';
        setTab('move');
        setPending(true);
        setTravel(e.key);
      }
    }
    function keyup(e: globalThis.KeyboardEvent) {
      if (e.key !== arrow.current?.key) return;
      const next = arrow.current.draft;
      arrow.current = undefined;
      setDraft(undefined);
      apply(next);
    }
    function blur() {
      if (gesture.current || arrow.current) cancel();
    }
    window.addEventListener('keydown', escape, true);
    window.addEventListener('keyup', keyup, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('keyup', keyup, true);
      window.removeEventListener('blur', blur);
    };
  });
  useEffect(
    () => () => {
      window.clearTimeout(gesture.current?.timer);
    },
    [],
  );
  useEffect(() => {
    if (!focusField.current) return;
    const field = dock.current?.querySelector<HTMLInputElement>('input');
    if (field) {
      field.focus({ preventScroll: true });
      if (focusField.current === 'distance')
        field.setSelectionRange(field.value.length, field.value.length);
      focusField.current = undefined;
    }
  });
  useEffect(() => {
    setChoices([]);
    if (selection.ids.some((k) => !indexById.has(k))) choose(empty);
    else if (pending || gesture.current) cancel();
  }, [indexById]);

  // A fitted piece can leave less room than a dimension label at either edge.
  // Read the settled labels together, then move them in their own SVG coordinates.
  useLayoutEffect(() => {
    const layer = group.current;
    if (!layer || draft?.cursor || !selection.ids.length) return;
    const labels = Array.from(layer.querySelectorAll('text'));
    if (!labels.length || !layer.ownerSVGElement) return;
    const bounds = layer.ownerSVGElement.getBoundingClientRect();
    const occupied: DOMRect[] = [];
    for (const label of labels) label.removeAttribute('transform');
    const offsets = labels.map((label) => {
      const box = label.getBoundingClientRect();
      const matrix = label.getScreenCTM();
      if (
        !matrix ||
        !box.width ||
        box.right < bounds.left ||
        box.left > bounds.right ||
        box.bottom < bounds.top ||
        box.top > bounds.bottom
      )
        return;
      const left = Math.max(bounds.left + 5, Math.min(box.left, bounds.right - box.width - 5));
      const minY = bounds.top + 5,
        maxY = bounds.bottom - box.height - 5;
      const y = Math.max(minY, Math.min(box.top, maxY));
      const step = box.height + 4;
      const top =
        [y, y - step, y + step, y - 2 * step, y + 2 * step].find(
          (t) =>
            t >= minY &&
            t <= maxY &&
            occupied.every(
              (b) =>
                left > b.right + 3 ||
                left + box.width < b.left - 3 ||
                t > b.bottom + 2 ||
                t + box.height < b.top - 2,
            ),
        ) ?? y;
      occupied.push(new DOMRect(left, top, box.width, box.height));
      return new DOMPoint(left - box.left, top - box.top, 0, 0).matrixTransform(matrix.inverse());
    });
    offsets.forEach((offset, i) => {
      if (offset && (offset.x || offset.y))
        labels[i]!.setAttribute('transform', 'translate(' + offset.x + ' ' + offset.y + ')');
    });
  });
  const sourcePoints = vertices.map((v) => v.pointMm);
  const pts = (keys: string[]) =>
    coords(keys.map((k) => positions[indexOf(k)]).filter((p): p is Point => !!p));
  const edge = selection.edge ?? (first >= 0 ? edgeAt(first) : undefined);
  const edits = selection.ids.length > 0 && first >= 0 && last >= 0;
  const nextLength = measured
    ? polylineLength(selection.ids.map((k) => positions[indexOf(k)]!).filter(Boolean))
    : 0;
  const stroke = 'var(--color-highlightColor)',
    ink = 'var(--color-textColor)',
    paper = 'var(--color-bgColor)';
  const radius = canvasHandleRadius(unit, 3);
  const activeGrip = grips[handleIndex] ?? grips[0];
  const gripTo = (grip: CurveGrip) =>
    draft?.grips?.find((g) => g.grip.curve === grip.curve && g.grip.handle === grip.handle)?.to ??
    grip.curve[grip.handle];
  const handleName = (grip: CurveGrip) => (grip.handle === 'startControl' ? 'Out' : 'In');
  function handleValues(g: CurveGrip) {
    const p = gripTo(g);
    return {
      length: val(dist(p, g.anchor)),
      angle: val((Math.atan2(g.anchor.y - p.y, p.x - g.anchor.x) * 180) / Math.PI),
    };
  }
  function changeHandle(next: { length: string; angle: string }) {
    if (!activeGrip) return;
    setPolar(next);
    setPending(true);
    setDraft(undefined);
    const length = num(next.length),
      angle = (num(next.angle) * Math.PI) / 180;
    if (!(length >= 0.1 && length <= 2000) || !Number.isFinite(angle)) {
      setError('Enter an angle and a length from 0.1 to 2,000 mm.');
      return;
    }
    const p = plus(activeGrip.anchor, {
      x: length * Math.cos(angle),
      y: -length * Math.sin(angle),
    });
    guard(() => setDraft(curveDraft(activeGrip, p)));
  }
  const dirty = !!(draft || pending);
  const warning = error || exact?.error;
  const hud = draft?.cursor && canvas?.getBoundingClientRect();
  const review = exact?.review;
  const changes = review?.seams
    .map(({ before, after, name }) => ({
      name,
      delta: before && after ? after[1] - after[0] - (before[1] - before[0]) : undefined,
    }))
    .sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0));
  const worst = changes?.[0];
  const title = only
    ? 'P' + (first + 1)
    : selection.edge
      ? 'Edge'
      : selection.chain
        ? 'Chain'
        : selection.ids.length + ' points';
  const position = (hit: Hit) =>
    hit.kind === 'point'
      ? vertices[indexOf(hit.id)]?.pointMm
      : hit.kind === 'edge'
        ? atEdge(hit.edge)
        : undefined;
  const pickCenter = position(choices[highlight] ?? { kind: 'box' }) ?? zero;
  // At normal zoom a single finger can cover dozens of DXF samples. Frame
  // only the two closest to the highlighted candidate, keeping all rows.
  const pickMarks =
    panel === 'pick'
      ? choices
          .flatMap((h, i) =>
            h.kind === 'point' && indexOf(h.id) >= 0
              ? [{ p: position(h)!, name: 'P' + (indexOf(h.id) + 1), i }]
              : [],
          )
          .sort((a, b) => dist(a.p, pickCenter) - dist(b.p, pickCenter))
          .slice(0, 2)
          .sort((a, b) => a.i - b.i)
      : [];
  const p1 = pickMarks[0]?.p ?? pickCenter;
  const p2 = pickMarks[1]?.p ?? p1;
  const detailCenter = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const detailScale =
    pickMarks.length === 2
      ? Math.min(
          180 / Math.max(0.001, Math.abs(p1.x - p2.x)),
          70 / Math.max(0.001, Math.abs(p1.y - p2.y)),
        )
      : 4 / unit;
  useEffect(() => {
    if (panel === 'pick')
      dock.current
        ?.querySelector('[data-contour-picker] button[aria-pressed=true]')
        ?.scrollIntoView({ block: 'nearest' });
  }, [highlight, panel]);
  function pick(i: number) {
    const hit = choices[i];
    if (!hit) return;
    chooseHit(hit, addPick);
    if (hit.kind === 'point')
      requestAnimationFrame(() =>
        group.current
          ?.querySelector<SVGElement>('[data-contour-point="' + CSS.escape(hit.id) + '"]')
          ?.focus({ preventScroll: true }),
      );
  }
  function open(next?: Panel) {
    setPad(undefined);
    setPanel(next === panel ? undefined : next);
  }
  function view(next: Tab) {
    open();
    if (next === 'zone' && !baseline) setBaseline({ reach, single, linked, beyond });
    setTab(next);
  }
  function motion(mode: 'normal' | 'move' | 'absolute' | 'distance') {
    view('move');
    const d = draft?.delta ?? zero;
    const abs = mode === 'absolute';
    setAbsolute(abs);
    setNormal(mode === 'normal');
    setError('');
    typedDirection.current = undefined;
    if (mode === 'distance') {
      const length = Math.hypot(d.x, d.y);
      if (!length) return;
      typedDirection.current = { x: d.x / length, y: d.y / length };
      setDistance(val(length));
      return;
    }
    const p = abs && only ? plus(only.pointMm, d) : d;
    setTyped({ x: val(p.x), y: val(p.y) });
    if (mode === 'normal') {
      setDistance(val(normalAmount(d)));
      if (draft)
        guard(() =>
          setDraft(Math.abs(normalAmount(d)) > 1e-6 ? deltaDraft(selection, d, true) : undefined),
        );
    }
  }
  function fields(): NumberField[] {
    if (!edits) return [];
    if (tab === 'curve' && activeGrip) {
      const pair = polar ?? handleValues(activeGrip);
      return [
        { label: 'Len', value: pair.length, update: (length) => changeHandle({ ...pair, length }) },
        {
          label: '°',
          value: pair.angle,
          unit: '°',
          disabled:
            locked ||
            (smooth.has(activeGrip.vertexId) &&
              !allGrips.some(
                (g) => g.curve !== activeGrip.curve && g.vertexId === activeGrip.vertexId,
              )),
          update: (angle) => changeHandle({ ...pair, angle }),
        },
      ];
    }
    if (tab === 'zone')
      return (['before', 'after'] as const).map((side, i) => ({
        label: i ? 'B' : 'A',
        value: rangeText[side] ?? val(single ? 0 : activeReach[side]),
        invalid: !!error && rangeText[side] !== undefined,
        update: (text) => changeSide(side, text),
      }));
    if (tab === 'length' && selection.edge)
      return [
        { label: 'Length', value: length ?? val(measured), update: (text) => previewLength(text) },
      ];
    if (typedDirection.current) return [{ label: 'Distance', value: distance, update: setTravel }];
    if (normal)
      return [
        {
          label: 'Offset',
          value: draft?.cursor ? val(normalAmount(draft.delta)) : distance,
          update: setNormalTravel,
          disabled: !normalAxis,
        },
      ];
    return (['x', 'y'] as const).map((axis) => ({
      label: (absolute ? '' : 'Δ') + axis.toUpperCase(),
      value: draft?.cursor ? val(draft.delta[axis]) : typed[axis],
      update: (text) => setVector({ ...typed, [axis]: text }),
    }));
  }
  const fieldItems = fields();
  const loupe =
    draft?.cursor && gesture.current
      ? draft.grips?.at(-1)?.to ??
        (only ? positions[first] : local(draft.cursor, gesture.current.matrix))
      : undefined;
  const modeName =
    tab === 'curve' && activeGrip
      ? handleName(activeGrip)
      : tab === 'length'
        ? 'Length'
        : tab === 'zone'
          ? 'Range'
          : absolute
            ? 'Position'
            : typedDirection.current
              ? 'Distance'
              : normal
                ? 'Normal'
                : 'Move';
  const sideName = right ? 'right-3' : 'left-3';
  const curveKey = tab === 'curve' ? activeGrip?.vertexId : only?.vertexId;
  const menu = () => {
    switch (panel) {
      case 'pieces':
        return pieces.map((p) => (
          <Command
            key={p.id}
            pressed={p.id === id}
            onClick={() => {
              open();
              if (p.id !== id) onPiece(p.id);
            }}
          >
            <span className='normal-case'>{p.label}</span>
          </Command>
        ));
      case 'select':
        return (
          <>
            <Command
              pressed={multi}
              onClick={() => {
                setMulti(!multi);
                open();
              }}
            >
              Multi
            </Command>
            <Command
              pressed={raw}
              onClick={() => {
                setRaw(!raw);
                open();
              }}
            >
              All points
            </Command>
            <Command disabled={!edits || dirty} onClick={() => choose(empty)}>
              Clear selection
            </Command>
          </>
        );
      case 'motion':
        return (
          <>
            {!keyboardHints && !dirty && !!selection.ids.length && (
              <FineMove
                large={5}
                move={(x, y) => guard(() => apply(deltaDraft(selection, { x, y })))}
              />
            )}
            <Command onClick={() => motion('move')}>Move</Command>
            {only && (
              <Command label='Absolute coordinates' onClick={() => motion('absolute')}>
                Position · X / Y
              </Command>
            )}
            <Command disabled={!normalAxis} onClick={() => motion('normal')}>
              Normal
            </Command>
            {draft && <Command onClick={() => motion('distance')}>Distance</Command>}
            {ordered && <Command onClick={() => view('zone')}>Range</Command>}
            {selection.edge && !dirty && (
              <Command onClick={() => view('length')}>Set length</Command>
            )}
            {!!grips.length && !dirty && (
              <Command onClick={() => view('curve')}>Curve handles</Command>
            )}
          </>
        );
      case 'anchor':
        return (
          <>
            {(
              [
                ['start', 'fix A'],
                ['end', 'fix B'],
                ['center', 'move both'],
              ] as const
            ).map(([k, label]) => (
              <Command
                key={k}
                pressed={anchor === k}
                onClick={() => {
                  previewLength(length ?? '', k);
                  open();
                }}
              >
                <span className='normal-case'>{label}</span>
              </Command>
            ))}
            <label className='flex min-h-11 items-center gap-2 px-2'>
              <CheckboxCommon
                checked={keep}
                onChange={(v) => previewLength(length ?? '', anchor, v)}
              />
              Keep neighbouring outline points
            </label>
          </>
        );
      case 'handle':
        return (
          <>
            {!keyboardHints && !dirty && activeGrip && (
              <FineMove
                large={5}
                move={(x, y) =>
                  guard(() =>
                    apply(
                      curveDraft(activeGrip, plus(activeGrip.curve[activeGrip.handle], { x, y })),
                    ),
                  )
                }
              />
            )}
            {grips.map((g, i) => (
              <Command
                key={i}
                disabled={dirty && g !== activeGrip}
                pressed={g === activeGrip}
                onClick={() => {
                  setHandleIndex(i);
                  open();
                }}
              >
                {handleName(g)} · <span className='normal-case'>P{indexOf(g.vertexId) + 1}</span>
              </Command>
            ))}
            <Command disabled={dirty} onClick={() => motion('move')}>
              Move
            </Command>
          </>
        );
      case 'range':
        return (
          <>
            <Command
              pressed={single}
              onClick={() => {
                changeReach(activeReach, !single);
                open();
              }}
            >
              {only ? 'Point only' : 'Selection only'}
            </Command>
            <Command
              onClick={() => {
                setLinked(false);
                changeReach(cap);
                open();
              }}
            >
              To corners
            </Command>
            <Command
              pressed={beyond}
              onClick={() => {
                setBeyond(!beyond);
                setLinked(false);
                changeReach(
                  beyond
                    ? {
                        before: Math.min(cap.before, reach.before),
                        after: Math.min(cap.after, reach.after),
                      }
                    : reach,
                  single,
                );
                open();
              }}
            >
              Allow past corners
            </Command>
            {(['before', 'after'] as const).map((side, i) => (
              <label key={side} className='block p-2'>
                {i ? 'B' : 'A'} · {mm(activeReach[side])} / {mm(limits[side])}
                <Input
                  type='range'
                  min={0}
                  max={linked ? Math.min(limits.before, limits.after) : limits[side]}
                  step='any'
                  aria-label={i ? 'Range B' : 'Range A'}
                  value={single ? 0 : activeReach[side]}
                  onChange={(e) => changeSide(side, e.currentTarget.value)}
                />
              </label>
            ))}
          </>
        );
      case 'mode':
      case 'actions':
        return (
          <>
            {selection.edge && panel === 'actions' && (
              <Command
                onClick={() => {
                  open();
                  guard(() => {
                    const at = atEdge(selection.edge!);
                    smoothPoint(
                      dist(at, vertices[first]!.pointMm) <= dist(at, vertices[last]!.pointMm)
                        ? selection.edge!.startId
                        : selection.edge!.endId,
                    );
                  });
                }}
              >
                Smooth nearest end
              </Command>
            )}
            {curveKey && (
              <>
                <Command
                  disabled={dirty}
                  pressed={smooth.has(curveKey)}
                  onClick={() => {
                    open();
                    guard(() => smoothPoint(curveKey));
                  }}
                >
                  Smooth
                </Command>
                <Command
                  disabled={dirty}
                  pressed={!smooth.has(curveKey)}
                  onClick={() => {
                    const s = new Set(smooth);
                    s.delete(curveKey);
                    setSmooth(s);
                    open();
                  }}
                >
                  Corner
                </Command>
              </>
            )}
            {!!grips.length && (
              <>
                {panel === 'actions' && (
                  <Command onClick={() => view('curve')}>Curve handles</Command>
                )}
                <Command
                  pressed={locked}
                  disabled={dirty}
                  onClick={() => {
                    setLocked(!locked);
                    open();
                  }}
                >
                  Lock tangent
                </Command>
              </>
            )}
            {panel === 'actions' && edge && (
              <>
                <Command onClick={() => chooseHit({ kind: 'edge', edge })}>Set length</Command>
                <span className='block border-t border-borderColor px-2 py-1 text-control text-labelColor'>
                  Applies immediately · Undo available
                </span>
                <Command
                  onClick={() => {
                    open();
                    split(edge);
                  }}
                >
                  Split
                </Command>
                <Command
                  onClick={() => {
                    open();
                    guard(() => onNotch(only?.pointMm ?? atEdge(edge)));
                  }}
                >
                  Notch
                </Command>
                {only && onDelete && canDelete(only.vertexId) && (
                  <Command
                    onClick={() =>
                      guard(() => {
                        onDelete(only.vertexId);
                        choose(empty);
                      })
                    }
                  >
                    Delete point
                  </Command>
                )}
              </>
            )}
          </>
        );
      case 'pick':
        return (
          <div data-contour-picker='' className='w-72'>
            <div className='flex items-center justify-between pl-2'>
              <strong>Pick</strong>
              {pickMarks.length > 1 && (
                <span className='text-micro'>
                  {val(dist(pickMarks[0]!.p, pickMarks[1]!.p))} mm apart
                </span>
              )}
              <Command onClick={() => open()}>Close</Command>
            </div>
            <DetailView
              points={sourcePoints}
              center={detailCenter}
              scale={detailScale}
              marks={pickMarks}
              focus={pickMarks.findIndex((m) => m.i === highlight)}
            />
            <div className='max-h-52 overflow-auto'>
              {choices.map((hit, i) => {
                const p = position(hit);
                if (!p) return null;
                return (
                  <div key={i} onMouseEnter={() => setHighlight(i)} className='[&>button]:w-full'>
                    <Command pressed={i === highlight} onClick={() => pick(i)}>
                      {hit.kind === 'point' ? (
                        <span className='normal-case'>P{indexOf(hit.id) + 1}</span>
                      ) : (
                        'Edge'
                      )}
                      <span className='ml-auto tabular-nums normal-case'>
                        X {val(p.x)} · Y {val(p.y)}
                      </span>
                    </Command>
                  </div>
                );
              })}
            </div>
          </div>
        );
      case 'seams':
        return review && canvas ? <ContourReport review={review} canvas={canvas} id={id} /> : null;
    }
  };
  return (
    <>
      <g
        data-shirt-inline-edit=''
        aria-label='Inline contour editing'
        data-contour-detail={tab === 'zone' || tab === 'curve' || draft ? '' : undefined}
        ref={group}
        onFocusCapture={(event) => {
          const nav = event.target.getAttribute('data-contour-nav');
          if (nav && !nav.startsWith('grip:')) setRoving(nav);
        }}
        aria-description={
          keyboardHints
            ? 'Page Up and Page Down navigate. Enter selects. Arrows move. Shift F10 opens actions.'
            : undefined
        }
        className='touch-none select-none [-webkit-touch-callout:none]'
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerLeave={() => setHover(undefined)}
        onLostPointerCapture={(e) => {
          if (gesture.current?.pointerId === e.pointerId) cancel();
        }}
        onPointerCancel={(e) => {
          if (gesture.current?.pointerId === e.pointerId) cancel();
        }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!(e.target instanceof Element) || gesture.current?.held || (pending && draft)) return;
          const area = canvas?.getBoundingClientRect();
          if (area) setRight(e.clientX < area.left + area.width / 2);
          const matrix = e.currentTarget.getScreenCTM()?.inverse();
          if (!matrix) return;
          const hits = findHits(local({ x: e.clientX, y: e.clientY }, matrix), e.target, false);
          setChoices(hits);
          showMenu(hits[0]!);
        }}
      >
        <polygon
          data-contour-box-surface=''
          points={coords(sourcePoints)}
          fill='transparent'
          className='cursor-crosshair'
        />
        {draft && (
          <path
            d={'M' + coords(sourcePoints) + 'Z M' + coords(positions) + 'Z'}
            pointerEvents='none'
            fillRule='evenodd'
            fill={stroke}
            fillOpacity={0.14}
          />
        )}
        {draft && (
          <polygon
            data-contour-original=''
            points={coords(sourcePoints)}
            stroke={ink}
            strokeDasharray='4 3'
            fill='none'
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        )}
        <polygon
          data-shirt-edit-contour=''
          points={coords(positions)}
          fill='none'
          stroke={exact?.error ? 'var(--color-error)' : stroke}
          strokeWidth={2}
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
        {hover && !draft && (
          <polyline
            data-contour-hover=''
            points={pts(range(hover.startId, hover.endId))}
            stroke={stroke}
            strokeOpacity={0.35}
            strokeWidth={7}
            vectorEffect='non-scaling-stroke'
            fill='none'
            pointerEvents='none'
          />
        )}
        {(selection.edge || selection.chain) && (
          <polyline
            data-selected-contour-edge=''
            points={pts(selection.ids)}
            stroke={ink}
            strokeWidth={2.5}
            vectorEffect='non-scaling-stroke'
            fill='none'
            pointerEvents='none'
          />
        )}
        {panel === 'pick' && (
          <circle
            cx={pickCenter.x}
            cy={-pickCenter.y}
            r={12 * unit}
            stroke={stroke}
            fill='none'
            strokeWidth={2 * unit}
            pointerEvents='none'
          />
        )}
        {tab === 'zone' &&
          ordered &&
          !single &&
          edits &&
          (['before', 'after'] as const).map((side, i) => {
            const length = activeReach[side],
              n = Math.min(64, Math.ceil(length / (unit * 8)));
            const samples = Array.from({ length: n + 1 }, (_, j) =>
              alongOutline(vertices, i ? last : first, i ? 1 : -1, (length * j) / (n || 1)),
            );
            return (
              <g key={side} pointerEvents='none' stroke={stroke} fill='none'>
                <polyline points={coords(samples)} strokeWidth={6 * unit} opacity={0.2} />
                {samples.map((p, j) => (
                  <path
                    key={j}
                    strokeWidth={unit}
                    d={
                      'M' +
                      (p.x - 2 * unit) +
                      ' ' +
                      (-p.y + 3 * unit) +
                      'l' +
                      4 * unit +
                      ' ' +
                      -6 * unit
                    }
                  />
                ))}
              </g>
            );
          })}
        {vertices.map(({ vertexId }, i) => {
          const b = vertices[(i + 1) % count]!;
          const p = positions[i]!,
            q = positions[(i + 1) % count]!;
          const keyboard = runs.get(i)?.startId === vertexId;
          return (
            <line
              key={vertexId}
              x1={p.x}
              y1={-p.y}
              x2={q.x}
              y2={-q.y}
              data-edit-edge-start={vertexId}
              data-edit-edge-end={b.vertexId}
              data-contour-index={i}
              stroke='transparent'
              strokeWidth={touch ? 44 : 10}
              vectorEffect='non-scaling-stroke'
              pointerEvents='stroke'
              className='cursor-move focus:outline-none focus-visible:stroke-highlightColor'
              data-contour-nav={keyboard ? 'edge:' + i : undefined}
              tabIndex={keyboard && tabStop === 'edge:' + i ? 0 : -1}
              role={keyboard ? 'button' : undefined}
              aria-label={keyboard ? 'Select outline edge at point ' + (i + 1) : undefined}
              onKeyDown={(e) => key(e, { kind: 'edge', edge: edgeAt(i) })}
            />
          );
        })}
        {vertices.map(({ vertexId }, i) => {
          if (!visible(i)) return null;
          const { x, y } = positions[i]!;
          const r = (touch ? 22 : 5) * unit;
          const active = selected.has(vertexId) && (!selection.edge || i === first || i === last);
          return (
            <g key={vertexId}>
              <rect
                data-contour-point={vertexId}
                role='button'
                aria-label={'Contour point ' + (i + 1)}
                data-contour-nav={'point:' + i}
                tabIndex={tabStop === 'point:' + i ? 0 : -1}
                aria-pressed={active}
                x={x - r}
                y={-y - r}
                width={2 * r}
                height={2 * r}
                fill='transparent'
                className='peer cursor-move outline-none focus:outline-none'
                onKeyDown={(e) => key(e, { kind: 'point', id: vertexId })}
              />
              <circle
                data-contour-point-mark=''
                cx={x}
                cy={-y}
                r={active ? 4 * unit : radius}
                stroke={active ? paper : stroke}
                strokeWidth={1.2}
                fill={active ? ink : paper}
                pointerEvents='none'
                vectorEffect='non-scaling-stroke'
                className='peer-focus-visible:stroke-textColor peer-focus-visible:[stroke-width:2]'
              />
              {active && selection.edge && (
                <text
                  data-selected-edge-end={i === first ? 'A' : 'B'}
                  x={x + 6 * unit}
                  y={-y - 6 * unit}
                  fontSize={11 * unit}
                  fill={ink}
                  stroke={paper}
                  strokeWidth={3 * unit}
                  paintOrder='stroke'
                  pointerEvents='none'
                >
                  {i === first ? 'A' : 'B'}
                </text>
              )}
            </g>
          );
        })}
        {edits && only && panel !== 'pick' && (
          <g pointerEvents='none'>
            <circle
              cx={positions[first]!.x}
              cy={-positions[first]!.y}
              r={8 * unit}
              stroke={stroke}
              fill={paper}
              strokeWidth={unit}
            />
            <circle cx={positions[first]!.x} cy={-positions[first]!.y} r={4 * unit} fill={stroke} />
            <text
              x={positions[first]!.x + 10 * unit}
              y={-positions[first]!.y - 12 * unit}
              fontSize={12 * unit}
              fill={stroke}
              stroke={paper}
              strokeWidth={3 * unit}
              paintOrder='stroke'
              pointerEvents='none'
            >
              {title}
            </text>
          </g>
        )}
        {grips.map((grip, i) => {
          const { curve, handle, anchor } = grip;
          const to = gripTo(grip);
          const active = tab === 'curve' && grip === activeGrip;
          if (
            panel === 'pick' ||
            dist(anchor, to) < 0.1 ||
            (draft && !draft.grips) ||
            tab === 'zone'
          )
            return null;
          return (
            <g key={curve.startId + handle}>
              <line
                x1={anchor.x}
                x2={to.x}
                y1={-anchor.y}
                y2={-to.y}
                stroke={stroke}
                strokeDasharray='3 2'
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
              />
              <circle
                data-draft-curve-handle={handle}
                data-grip={i}
                cx={to.x}
                cy={-to.y}
                r={(touch ? 22 : 6) * unit}
                fill='transparent'
                className='peer cursor-move outline-none focus:outline-none'
                role='button'
                aria-label={
                  'Curve ' +
                  (controlCurves.indexOf(curve) + 1) +
                  (handle === 'startControl' ? ' start' : ' end') +
                  ' handle'
                }
                data-contour-nav={'grip:' + i}
                tabIndex={-1}
                onKeyDown={(e) => key(e, { kind: 'handle', grip })}
              />
              {tab === 'curve' && !draft?.cursor && (
                <g
                  pointerEvents='none'
                  fill={stroke}
                  stroke={paper}
                  strokeWidth={3 * unit}
                  paintOrder='stroke'
                  fontSize={12 * unit}
                >
                  <text
                    x={to.x}
                    y={-to.y + (to.y > anchor.y ? -12 : 22) * unit}
                    textAnchor='middle'
                  >
                    {handleName(grip)}
                    {active ? ' · ' + mm(dist(anchor, to)) : ''}
                  </text>
                  {active && (
                    <g
                      transform={
                        'translate(' + anchor.x + ' ' + -anchor.y + ') scale(' + unit + ')'
                      }
                    >
                      <path d='M0 0H90' stroke={ink} strokeWidth={1} strokeDasharray='3 3' />
                      <path
                        d={
                          'M38 0 A38 38 0 0 ' +
                          (to.y <= anchor.y ? 1 : 0) +
                          ' ' +
                          (38 * (to.x - anchor.x)) / dist(to, anchor) +
                          ' ' +
                          (38 * (anchor.y - to.y)) / dist(to, anchor)
                        }
                        fill='none'
                        strokeWidth={1.5}
                        stroke={stroke}
                      />
                      <text x={46} y={to.y <= anchor.y ? 16 : -8} fontSize={12} strokeWidth={3}>
                        {Number(handleValues(grip).angle).toFixed(1)}°
                      </text>
                    </g>
                  )}
                </g>
              )}
              <rect
                data-draft-curve-handle-mark={handle}
                x={to.x - 4 * unit}
                y={-to.y - 4 * unit}
                width={8 * unit}
                height={8 * unit}
                fill={active ? stroke : paper}
                stroke={stroke}
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
                className='peer-focus-visible:stroke-textColor'
              />
            </g>
          );
        })}
        {ordered &&
          edits &&
          !single &&
          !draft?.grips &&
          tab === 'zone' &&
          (['before', 'after'] as const).map((side, i) => {
            const p = alongOutline(vertices, i ? last : first, i ? 1 : -1, activeReach[side]);
            return (
              <g key={side} transform={'translate(' + p.x + ' ' + -p.y + ') scale(' + unit + ')'}>
                <rect
                  x={-3.5}
                  y={-3.5}
                  width={7}
                  height={7}
                  fill={paper}
                  stroke={ink}
                  pointerEvents='none'
                />
                <text
                  x={6}
                  y={-6}
                  fontSize={11}
                  fill={ink}
                  stroke={paper}
                  strokeWidth={3}
                  paintOrder='stroke'
                  pointerEvents='none'
                >
                  {(i ? 'B' : 'A') + ' · ' + mm(activeReach[side])}
                </text>
                {tab === 'zone' && (
                  <circle
                    data-contour-limit={side}
                    r={touch ? 22 : 7}
                    fill='transparent'
                    className='cursor-move'
                  />
                )}
              </g>
            );
          })}
        {box && (
          <polygon
            data-contour-box=''
            points={coords(box)}
            fill={stroke}
            fillOpacity={0.08}
            stroke={stroke}
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        )}
      </g>
      {canvas &&
        createPortal(
          <div
            ref={dock}
            data-contour-tools=''
            className='pointer-events-none absolute inset-0 z-30 select-none text-small'
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <header>
              <Command label='Back to pattern' disabled={dirty} onClick={onExit}>
                <ArrowRightIcon className='rotate-180' />
                <span className='hidden lg:inline'>Pattern</span>
              </Command>
              <strong className='hidden border-l border-borderColor px-3 sm:block'>
                Edit contour
              </strong>
              <Command menu disabled={dirty} label='Locked piece' onClick={() => open('pieces')}>
                <svg
                  width='15'
                  height='15'
                  viewBox='0 0 16 16'
                  fill='none'
                  stroke='currentColor'
                  strokeWidth='1.5'
                  aria-hidden='true'
                >
                  <path d='M3 7h10v8H3ZM5 7V5a3 3 0 0 1 6 0v2M8 10v2' />
                </svg>
                <span className='max-w-36 truncate normal-case'>
                  {pieces.find((p) => p.id === id)?.label ?? id}
                </span>
              </Command>
              <div className='ml-auto' />
              <Command
                menu
                label={multi ? 'Multi' : 'Select'}
                pressed={multi || raw}
                onClick={() => open('select')}
              >
                <BorderDashedIcon />
                <span className='max-[30rem]:hidden'>{multi ? 'Multi' : 'Select'}</span>
              </Command>
              <div className='mx-1 h-6 border-l border-borderColor' />
              <Command label='Undo' disabled={!undo || dirty} onClick={() => undo?.()}>
                <ResetIcon />
              </Command>
              <Command label='Redo' disabled={!redo || dirty} onClick={() => redo?.()}>
                <ResetIcon className='-scale-x-100' />
              </Command>
              <Command label='Fit piece' onClick={onFit}>
                <EnterFullScreenIcon />
              </Command>
            </header>
            {draft?.cursor && hud && (
              <div
                data-contour-delta=''
                className='absolute border border-borderColor bg-bgColor p-2 text-micro tabular-nums'
                style={{
                  left: Math.max(
                    4,
                    Math.min(hud.width - 235, draft.cursor.x - hud.left + (touch ? -112 : 14)),
                  ),
                  top: Math.max(
                    70,
                    Math.min(
                      hud.height - (touch ? 205 : 110),
                      draft.cursor.y -
                        hud.top +
                        (touch ? (draft.cursor.y - hud.top < 235 ? 42 : -166) : -45),
                    ),
                  ),
                }}
              >
                {touch && loupe && (
                  <div data-contour-lens='' className='mb-1 w-52'>
                    <DetailView
                      points={positions}
                      center={loupe}
                      scale={2.5 / unit}
                      marks={[{ p: loupe, name: '' }]}
                      guide={draft.grips?.at(-1)?.grip.anchor}
                      focus={0}
                    />
                  </div>
                )}
                {draft.grips && activeGrip ? (
                  <>
                    {mm(Number(handleValues(activeGrip).length))} · {handleValues(activeGrip).angle}
                    °
                  </>
                ) : (
                  <>
                    ΔX {signed(draft.delta.x)} · ΔY {signed(draft.delta.y)}
                  </>
                )}
                {!!measured && (
                  <div>
                    Cut {mm(nextLength)} ({signed(nextLength - measured)})
                  </div>
                )}
              </div>
            )}
            {panel && (
              <div
                data-contour-panel={panel}
                data-top={panel === 'pieces' || panel === 'select' ? '' : undefined}
                className={
                  panel === 'pieces'
                    ? 'left-12 min-w-48'
                    : panel === 'select'
                      ? 'right-32 min-w-40'
                      : panel === 'seams'
                        ? 'right-3 w-96'
                        : panel === 'pick'
                          ? sideName
                          : 'left-3 min-w-48'
                }
              >
                {menu()}
              </div>
            )}
            {warning && (
              <div
                role='alert'
                className={
                  'pointer-events-auto absolute top-20 max-w-xs border border-borderColor bg-bgColor px-3 py-2 text-error ' +
                  (right ? 'left-3' : 'right-3')
                }
              >
                {warning}
                {tab === 'zone' && error && Object.keys(rangeText).length > 0 && (
                  <Command
                    onClick={() => {
                      const side = rangeText.before !== undefined ? 'before' : 'after';
                      changeSide(
                        side,
                        val(linked ? Math.min(limits.before, limits.after) : limits[side]),
                      );
                    }}
                  >
                    Max
                  </Command>
                )}
              </div>
            )}
            <footer data-editing={edits && panel !== 'pick' ? '' : undefined}>
              <div
                className='flex min-w-0 flex-1 items-center gap-1 overflow-x-auto'
                data-shirt-edge-length={tab === 'length' ? '' : undefined}
              >
                {panel === 'pick' ? (
                  <span className='px-2 text-labelColor'>
                    {keyboardHints ? '↑ ↓  Preview · Enter to select' : 'Select a row'}
                  </span>
                ) : !edits ? (
                  <span className='px-2 text-labelColor'>
                    {multi ? 'Select points to add or remove' : 'Select a point or edge'}
                    <span className='hidden md:inline'>
                      {keyboardHints &&
                        '  ·  Shift to add  ·  Right-click for actions  ·  PgUp / PgDn to browse'}
                      {!keyboardHints && touch && '  ·  Hold for actions  ·  Pinch to zoom'}
                    </span>
                  </span>
                ) : (
                  <>
                    {tab !== 'curve' &&
                      tab !== 'zone' &&
                      (choices.length > 1 && !dirty ? (
                        <Command
                          menu
                          label='Nearby targets'
                          onClick={() => {
                            setAddPick(multi);
                            setHighlight(0);
                            open('pick');
                          }}
                        >
                          <span className='normal-case'>{title}</span>
                        </Command>
                      ) : (
                        <span className='shrink-0 px-1 text-labelColor'>{title}</span>
                      ))}
                    <Command
                      menu
                      label={modeName}
                      disabled={(tab === 'length' && dirty) || (tab === 'zone' && !!error)}
                      onClick={() =>
                        open(tab === 'curve' ? 'handle' : tab === 'zone' ? 'range' : 'motion')
                      }
                    >
                      {modeName}
                    </Command>
                    <Fields
                      items={fieldItems}
                      touch={touch}
                      pad={pad}
                      onPad={(i) => {
                        setPanel(undefined);
                        setPad(i);
                      }}
                      right={right}
                      flip={() => setRight(!right)}
                    />
                    {modeName === 'Normal' ? (
                      <span
                        data-normal-vector=''
                        className='shrink-0 px-1 text-control tabular-nums'
                        aria-live='polite'
                      >
                        {draft ? (
                          <>
                            ΔX {signed(draft.delta.x)}
                            <br />
                            ΔY {signed(draft.delta.y)}
                          </>
                        ) : (
                          <>
                            + outside
                            <br />− inside
                          </>
                        )}
                      </span>
                    ) : (
                      tab !== 'curve' && (
                        <span className='hidden px-1 text-micro text-labelColor lg:block'>mm</span>
                      )
                    )}
                    {tab === 'curve' && activeGrip ? (
                      <Command
                        menu
                        pressed={locked || smooth.has(activeGrip.vertexId)}
                        onClick={() => open('mode')}
                      >
                        {locked ? 'Locked' : smooth.has(activeGrip.vertexId) ? 'Smooth' : 'Corner'}
                      </Command>
                    ) : tab === 'zone' ? (
                      <>
                        <Command
                          pressed={linked}
                          onClick={() => {
                            setLinked(!linked);
                            if (!linked)
                              changeSide(
                                'before',
                                val(Math.min(activeReach.before, limits.after)),
                                true,
                              );
                          }}
                        >
                          <span className='normal-case'>A = B</span>
                        </Command>
                        <Command disabled={!!error} onClick={() => motion('move')}>
                          Move
                        </Command>
                      </>
                    ) : tab === 'length' ? (
                      <Command menu onClick={() => open('anchor')}>
                        <span className='normal-case'>
                          {anchor === 'center'
                            ? 'move both'
                            : anchor === 'start'
                              ? 'fix A'
                              : 'fix B'}
                        </span>
                      </Command>
                    ) : (
                      <>
                        {ordered && <Command onClick={() => view('zone')}>Range</Command>}
                        {!dirty &&
                          selection.ids.length === 2 &&
                          !selection.edge &&
                          !selection.chain && <Command onClick={() => asChain()}>Chain</Command>}
                        {!dirty && selection.chain && (
                          <Command onClick={() => asChain(true)}>Reverse</Command>
                        )}
                      </>
                    )}
                    {!dirty && (only || selection.edge) && tab !== 'curve' && tab !== 'zone' && (
                      <Command label='Actions' onClick={() => open('actions')}>
                        <DotsHorizontalIcon />
                      </Command>
                    )}
                  </>
                )}
              </div>
              {!worst && <div className='ml-auto' />}
              {worst && (
                <Command label='Seam changes' menu onClick={() => open('seams')}>
                  <span className='hidden max-w-40 truncate normal-case xl:inline'>
                    {worst.name}
                  </span>
                  <span className='tabular-nums normal-case'>
                    {worst.delta === undefined ? 'check seam' : 'Δ ' + signed(worst.delta)}
                  </span>
                </Command>
              )}
              <Command
                label='Cancel'
                disabled={!edits && !dirty && !warning && !panel}
                onClick={() => {
                  if (dirty || gesture.current || error) cancel();
                  else if (panel) open();
                  else choose(empty);
                }}
              >
                <span aria-hidden='true' className='hidden max-[30rem]:inline'>
                  ×
                </span>
                <span className='max-[30rem]:hidden'>Cancel</span>
              </Command>
              <Command main label='Apply' disabled={!draft || !!warning} onClick={() => apply()}>
                <CheckIcon />
                <span className='max-[30rem]:hidden'>Apply</span>
              </Command>
            </footer>
          </div>,
          canvas,
        )}
    </>
  );
}

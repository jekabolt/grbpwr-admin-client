import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Button, Input, CheckboxCommon } from 'ui';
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
import { displayedOutlineCurves } from './imported-outline-curves';
import {
  contourRuns,
  alongOutline,
  moveStations,
  normalDelta,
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
  pointerId: number;
  client: Point;
  from: Point;
  matrix: DOMMatrix;
  selection: Selection;
  additive: boolean;
  touch: boolean;
  old: Selection;
  initialReach: Reach;
  moved?: boolean;
  held?: boolean;
  timer?: number;
};
type Tab = 'move' | 'zone' | 'length' | 'actions' | 'pick';
type Draft = {
  proposal: Proposal;
  delta: Point;
  cursor?: Point;
  grips?: { grip: CurveGrip; to: Point }[];
};
type Props = {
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
function Command({
  children,
  pressed,
  onClick,
  disabled,
  label,
}: {
  children: ReactNode;
  pressed?: boolean;
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <Button
      type='button'
      className='shrink-0 min-h-8 whitespace-nowrap uppercase [@media(any-pointer:coarse)]:min-h-11 [@media(any-pointer:coarse)]:min-w-11'
      size='xs'
      variant={pressed ? 'main' : 'secondary'}
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
function Field({
  label,
  value,
  update,
  sign = false,
}: {
  label: string;
  value: string;
  update: (x: string) => void;
  sign?: boolean;
}) {
  return (
    <div className='flex items-end'>
      <label className='text-micro'>
        {label}
        <Input
          type='text'
          inputMode='decimal'
          className='w-20 min-h-8 [@media(any-pointer:coarse)]:min-h-11'
          value={value}
          onFocus={(e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select()}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => update(e.currentTarget.value)}
        />
      </label>
      {sign && (
        <span className='hidden [@media(any-pointer:coarse)]:block'>
          <Command
            label={'Reverse ' + label}
            onClick={() => update(value.startsWith('-') ? value.slice(1) : '-' + value)}
          >
            ±
          </Command>
        </span>
      )}
    </div>
  );
}

export function ShirtPieceHandles({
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
  onNotch,
  onRound,
}: Props) {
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
  const [top, setTop] = useState(false);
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
  const activeReach = {
    before: Math.min(reach.before, limit),
    after: Math.min(reach.after, limit),
  };
  const lengthPoints =
    selection.edge && edgeLengthSpan(vertices, selection.edge.startId, selection.edge.endId);
  const measured = lengthPoints ? polylineLength(lengthPoints.map((v) => v.pointMm)) : 0;
  const result = useContourReview(fixture, id, draft?.proposal, prepare, skipped);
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
  const grips: CurveGrip[] = [];
  const allGrips: CurveGrip[] = [];
  for (const curve of curves) {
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
  const cornerIds = useMemo(
    () => new Set([...runs.values()].flatMap((r) => [r.startId, r.endId])),
    [runs],
  );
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
  const visible = (i: number) =>
    markers.has(i) ||
    (selection.edge || selection.chain
      ? i === first || i === last
      : selected.has(vertices[i]!.vertexId));
  function range(a: string, b: string) {
    return edgeLengthSpan(vertices, a, b)?.map((v) => v.vertexId) ?? [];
  }
  function initialReach(s: Selection): Reach {
    const a = indexOf(s.ids[0] ?? ''),
      b = indexOf(s.ids.at(-1) ?? '');
    if (a < 0 || b < 0 || (s.ids.length > 1 && !s.edge && !s.chain)) return { before: 0, after: 0 };
    const max = Math.min(
      zoneLimit(vertices, a, b),
      Math.max(12, Math.min(edit.widthMm, edit.heightMm) / 3),
    );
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
    clearDraft();
    setSelection(s);
    setTab(view);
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
      choose(s, menu ? 'actions' : 'move');
    } else if (hit.kind === 'edge') {
      const { edge } = hit;
      const ids = range(edge.startId, edge.endId);
      s = additive ? { ids: [...new Set([...selection.ids, ...ids])] } : { ids, edge };
      choose(s, menu ? 'actions' : additive ? 'move' : 'length');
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
    if (!next) return;
    release();
    guard(() => {
      prepare(next.proposal).apply();
      if (dock.current?.contains(document.activeElement)) canvas?.focus({ preventScroll: true });
      clearDraft();
    });
  }
  function deltaDraft(s: Selection, delta: Point, perpendicular = false): Draft {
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
      single ? { before: 0, after: 0 } : s.ids === selection.ids ? activeReach : initialReach(s),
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
    if (dist(to, one.curve[one.handle]) > 0.001)
      prepare(curveDraft(one, to, false, true).proposal).apply();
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
  function setVector(next: { x: string; y: string }) {
    setTyped(next);
    setDistance('');
    typedDirection.current = undefined;
    setDraft(undefined);
    setError('');
    const origin = absolute && only ? only.pointMm : zero;
    const x = next.x ? num(next.x) - origin.x : 0,
      y = next.y ? num(next.y) - origin.y : 0;
    if (!Number.isFinite(x) || !Number.isFinite(y) || (!x && !y)) return;
    guard(() => {
      setDraft(deltaDraft(selection, { x, y }, normal));
      setPending(true);
    });
  }
  function setTravel(text: string) {
    setDistance(text);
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
    if (handle !== null && grips[+handle]) return [{ kind: 'handle', grip: grips[+handle]! }];
    const tolerance = (isTouch ? 22 : 5) * unit;
    const points = vertices
      .flatMap((v, i) => (visible(i) && dist(v.pointMm, point) <= tolerance ? [v] : []))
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
    // Preserve a direct hit on an edge even beside a generous touch target.
    if (
      points.length &&
      edges.length &&
      dist(points[0]!.pointMm, point) > (isTouch ? 10 : 4.5) * unit &&
      edges[0]!.d < 4 * unit
    )
      hits.unshift(...hits.splice(points.length, 1));
    return hits;
  }
  function showMenu(hit: Hit) {
    if (hit.kind === 'point' || hit.kind === 'edge') chooseHit(hit, false, true);
    else if (hit.kind === 'handle') setTab('actions');
  }
  function down(e: PointerEvent<SVGGElement>) {
    if (e.button !== 0 || gesture.current || !(e.target instanceof SVGElement)) return;
    e.stopPropagation();
    e.preventDefault();
    if (pending && draft) {
      setError('Apply or cancel the current preview first.');
      return;
    }
    if (pending || absolute || error) clearDraft();
    const matrix = e.currentTarget.getScreenCTM()?.inverse();
    if (!matrix) return;
    const client = { x: e.clientX, y: e.clientY },
      from = local(client, matrix);
    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const hits = findHits(from, e.target, isTouch),
      hit = hits[0]!;
    const additive = e.shiftKey || multi;
    const area = canvas?.getBoundingClientRect();
    if (area) setTop(client.y > area.top + area.height / 2);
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
    if (g) {
      setReach(g.initialReach);
      setSelection(g.old);
    }
    clearDraft();
    setHover(undefined);
    lastTap.current = undefined;
  }
  function moveBox(g: Gesture, client: Point) {
    return [g.client, { x: client.x, y: g.client.y }, client, { x: g.client.x, y: client.y }].map(
      (p) => local(p, g.matrix),
    );
  }
  function moveLimit(side: keyof Reach, at: Point) {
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
    if (Number.isFinite(best)) setReach((r) => ({ ...r, [side]: Math.min(limit, mm) }));
  }
  function sample(g: Gesture, client: Point, alt: boolean, ctrl: boolean): Draft | undefined {
    if (g.held || typedDirection.current) return;
    if (!g.moved && dist(client, g.client) < (g.touch ? 5 : 3)) return;
    g.moved = true;
    window.clearTimeout(g.timer);
    const point = local(client, g.matrix);
    const delta = { x: point.x - g.from.x, y: point.y - g.from.y };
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
        setTab('move');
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
    if (g.held || typedDirection.current) return;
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
        setDraft(undefined);
        return;
      }
      if (g.touch) {
        setDraft({ ...change, cursor: undefined });
        setPending(true);
        setTab('move');
        setTyped({ x: val(change.delta.x), y: val(change.delta.y) });
      } else {
        setDraft(undefined);
        apply(change);
      }
      return;
    }
    if (g.additive) {
      chooseHit(hit, true);
      return;
    }
    if (hit.kind === 'point' && g.selection.ids.length > 1) chooseHit(hit);
    if (hit.kind === 'edge' && !g.selection.chain) {
      const tap = lastTap.current;
      if (
        tap &&
        performance.now() - tap.at < 420 &&
        dist(client, tap.client) < (g.touch ? 16 : 6) &&
        tap.edge.startId === hit.edge.startId
      ) {
        lastTap.current = undefined;
        split(hit.edge);
        return;
      }
      lastTap.current = { client, at: performance.now(), edge: hit.edge };
    } else lastTap.current = undefined;
  }
  function key(e: KeyboardEvent<SVGElement>, hit: Hit) {
    if (e.metaKey || e.ctrlKey || pending || gesture.current) return;
    const k = e.key.toLowerCase();
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (hit.kind === 'edge') focusField.current = 'length';
      chooseHit(hit, e.shiftKey);
      return;
    }
    if (hit.kind === 'point' && ['x', 'delete', 'backspace'].includes(k)) {
      e.preventDefault();
      e.stopPropagation();
      if (k === 'x') split(edgeAt(indexOf(hit.id)));
      else if (onDelete)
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
      if (
        e.key === 'Escape' &&
        (gesture.current || draft || selection.ids.length || error || multi || normal)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (gesture.current || draft || pending || error) cancel();
        else if (tab === 'actions' || tab === 'pick' || tab === 'zone') setTab('move');
        else {
          choose(empty);
          setMulti(false);
          setNormal(false);
        }
      } else if (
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
    if (selection.ids.some((k) => !indexById.has(k))) choose(empty);
    else if (pending || gesture.current) cancel();
  }, [indexById]);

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
  const controls = (tabName: Tab) => {
    if (pending && draft) {
      if (tabName !== tab) setError('Apply or cancel the current preview first.');
      return;
    }
    clearDraft();
    setTab(tabName);
  };
  const errorText = error ?? '';
  const warning = errorText || exact?.error;
  const hud = draft?.cursor && canvas?.getBoundingClientRect();
  const actionKeys = edits && (
    <>
      <Command pressed={tab === 'move'} onClick={() => controls('move')}>
        Move
      </Command>
      {ordered && (
        <Command pressed={tab === 'zone'} onClick={() => controls('zone')}>
          Range
        </Command>
      )}
      {selection.edge && (
        <Command pressed={tab === 'length'} onClick={() => controls('length')}>
          Length
        </Command>
      )}
      <Command pressed={tab === 'actions'} onClick={() => controls('actions')}>
        Actions
      </Command>
      {choices.length > 1 && (
        <Command pressed={tab === 'pick'} onClick={() => controls('pick')}>
          Pick ({choices.length})
        </Command>
      )}
    </>
  );
  const cancelButton = (
    <Command
      onClick={() => {
        if (draft || pending || gesture.current || error) cancel();
        else choose(empty);
      }}
    >
      Cancel
    </Command>
  );
  return (
    <>
      <g
        data-shirt-inline-edit=''
        aria-label='Inline contour editing'
        ref={group}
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
          if (area) setTop(e.clientY > area.top + area.height / 2);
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
        {vertices.map(({ vertexId, pointMm: a }, i) => {
          const b = vertices[(i + 1) % count]!;
          const keyboard = runs.get(i)?.startId === vertexId;
          return (
            <line
              key={vertexId}
              x1={a.x}
              y1={-a.y}
              x2={b.pointMm.x}
              y2={-b.pointMm.y}
              data-edit-edge-start={vertexId}
              data-edit-edge-end={b.vertexId}
              data-contour-index={i}
              stroke='transparent'
              strokeWidth={touch ? 44 : 10}
              vectorEffect='non-scaling-stroke'
              pointerEvents='stroke'
              className='cursor-move focus-visible:stroke-highlightColor'
              tabIndex={keyboard ? 0 : -1}
              role={keyboard ? 'button' : undefined}
              aria-label={keyboard ? 'Select outline edge at point ' + (i + 1) : undefined}
              onKeyDown={(e) => key(e, { kind: 'edge', edge: edgeAt(i) })}
            />
          );
        })}
        {vertices.map(({ vertexId }, i) => {
          if (!visible(i)) return null;
          const { x, y } = positions[i]!;
          const r = (touch ? 11 : 5) * unit;
          const active = selected.has(vertexId) && (!selection.edge || i === first || i === last);
          return (
            <g key={vertexId}>
              <rect
                data-contour-point={vertexId}
                role='button'
                aria-label={'Contour point ' + (i + 1)}
                tabIndex={0}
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
        {grips.map((grip, i) => {
          const { curve, handle, anchor } = grip;
          const to =
            draft?.grips?.find((g) => g.grip.curve === curve && g.grip.handle === handle)?.to ??
            curve[handle];
          if (dist(anchor, to) < 0.1 || (draft && !draft.grips) || tab === 'zone') return null;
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
                r={(touch ? 14 : 6) * unit}
                fill='transparent'
                className='peer cursor-move outline-none focus:outline-none'
                role='button'
                aria-label={
                  'Curve ' +
                  (curves.indexOf(curve) + 1) +
                  (handle === 'startControl' ? ' start' : ' end') +
                  ' handle'
                }
                tabIndex={0}
                onKeyDown={(e) => key(e, { kind: 'handle', grip })}
              />
              <circle
                data-draft-curve-handle-mark={handle}
                cx={to.x}
                cy={-to.y}
                r={3.5 * unit}
                fill={paper}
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
          tab !== 'length' &&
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
                  {i ? 'B' : 'A'}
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
          <>
            {draft?.cursor && hud && (
              <div
                data-contour-delta=''
                className='pointer-events-none absolute z-30 border border-borderColor bg-bgColor px-2 py-1 text-micro tabular-nums'
                style={{
                  left: Math.max(4, Math.min(hud.width - 160, draft.cursor.x - hud.left + 14)),
                  top: Math.max(
                    4,
                    Math.min(hud.height - 52, draft.cursor.y - hud.top - (touch ? 78 : 45)),
                  ),
                }}
              >
                ΔX {signed(draft.delta.x)} · ΔY {signed(draft.delta.y)}
                {!!measured && (
                  <div>
                    Cut {mm(nextLength)} ({signed(nextLength - measured)})
                  </div>
                )}
              </div>
            )}
            <div
              ref={dock}
              data-contour-tools=''
              className={
                'pointer-events-none absolute inset-x-2 z-20 flex max-h-[42%] justify-center ' +
                (top ? 'top-[4.25rem]' : 'bottom-[calc(var(--cad-dock,3rem)+3.25rem)]')
              }
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                const historyKey =
                  (e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.code === 'KeyY');
                if (e.key !== 'Escape' && !historyKey) e.stopPropagation();
              }}
            >
              <div className='pointer-events-auto flex max-w-full flex-col gap-1 overflow-y-auto overscroll-contain border border-borderColor bg-bgColor p-1 text-micro'>
                <div className='flex shrink-0 items-center gap-1 overflow-x-auto'>
                  {(edits || pending || warning) && cancelButton}
                  <Command pressed={multi} onClick={() => setMulti(!multi)}>
                    Multi
                  </Command>
                  <Command
                    pressed={normal}
                    disabled={pending && !!draft}
                    onClick={() => {
                      setNormal(!normal);
                      setAbsolute(false);
                      setTyped({ x: '', y: '' });
                    }}
                  >
                    Normal
                  </Command>
                  {actionKeys}
                  <Command pressed={raw} onClick={() => setRaw(!raw)}>
                    All points
                  </Command>
                </div>
                {edits && tab === 'move' && (
                  <form
                    className='flex shrink-0 flex-wrap items-end gap-1'
                    onSubmit={(e) => {
                      e.preventDefault();
                      apply();
                    }}
                  >
                    <div className='self-center px-1 tabular-nums'>
                      {only ? (
                        <>
                          <Command
                            label='Absolute coordinates'
                            pressed={absolute}
                            onClick={() => {
                              const p = positions[first]!;
                              setNormal(false);
                              setAbsolute(!absolute);
                              typedDirection.current = undefined;
                              setTyped(
                                absolute
                                  ? {
                                      x: draft ? val(draft.delta.x) : '',
                                      y: draft ? val(draft.delta.y) : '',
                                    }
                                  : { x: val(p.x), y: val(p.y) },
                              );
                            }}
                          >
                            <span className='text-left tabular-nums'>
                              X {mm(positions[first]!.x)}
                              <br />Y {mm(positions[first]!.y)}
                            </span>
                          </Command>
                        </>
                      ) : selection.edge ? (
                        'Cut ' + mm(measured)
                      ) : (
                        selection.ids.length + ' points'
                      )}
                    </div>
                    {typedDirection.current ? (
                      <Field label='Distance (mm)' value={distance} update={setTravel} sign />
                    ) : (
                      !draft?.grips && (
                        <>
                          <Field
                            label={absolute ? 'X (mm)' : 'ΔX (mm)'}
                            value={typed.x}
                            update={(x) => setVector({ ...typed, x })}
                            sign
                          />
                          <Field
                            label={absolute ? 'Y (mm)' : 'ΔY (mm)'}
                            value={typed.y}
                            update={(y) => setVector({ ...typed, y })}
                            sign
                          />
                        </>
                      )
                    )}
                    <Button
                      type='submit'
                      variant='main'
                      size='xs'
                      className='min-h-8 [@media(any-pointer:coarse)]:min-h-11'
                      disabled={!draft || !!exact?.error}
                    >
                      APPLY
                    </Button>
                    {pending && draft && !draft.grips && !typedDirection.current && (
                      <Command
                        onClick={() => {
                          const d = Math.hypot(draft.delta.x, draft.delta.y);
                          if (!d) return;
                          typedDirection.current = { x: draft.delta.x / d, y: draft.delta.y / d };
                          setDistance(val(d));
                          setAbsolute(false);
                        }}
                      >
                        Distance
                      </Command>
                    )}
                    {selection.ids.length === 2 && !selection.edge && !selection.chain && (
                      <Command onClick={() => asChain()}>Chain</Command>
                    )}
                    {selection.chain && <Command onClick={() => asChain(true)}>Reverse</Command>}
                    {grips.length > 0 && (
                      <Command pressed={locked} onClick={() => setLocked(!locked)}>
                        Lock tangent
                      </Command>
                    )}
                  </form>
                )}
                {edits && tab === 'zone' && (
                  <div className='flex shrink-0 flex-wrap items-center gap-1'>
                    <Command pressed={single} onClick={() => setSingle(!single)}>
                      {only ? 'Point only' : 'Selection only'}
                    </Command>
                    {!single &&
                      (['before', 'after'] as const).map((side, i) => (
                        <label className='flex items-center gap-1 tabular-nums' key={side}>
                          {i ? 'B' : 'A'} · {mm(activeReach[side])}
                          <Input
                            type='range'
                            min={0}
                            max={limit}
                            step='any'
                            value={activeReach[side]}
                            className='w-24 min-h-8 [@media(any-pointer:coarse)]:min-h-11'
                            aria-label={i ? 'Range B' : 'Range A'}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                              setReach({ ...reach, [side]: Number(e.currentTarget.value) })
                            }
                          />
                        </label>
                      ))}
                  </div>
                )}
                {edits && tab === 'actions' && edge && (
                  <div className='flex shrink-0 flex-wrap items-center gap-1'>
                    {selection.edge && (
                      <Command
                        onClick={() =>
                          guard(() => {
                            const a = selection.edge!.startId,
                              b = selection.edge!.endId;
                            const p = atEdge(selection.edge!);
                            smoothPoint(
                              dist(p, vertices[first]!.pointMm) <= dist(p, vertices[last]!.pointMm)
                                ? a
                                : b,
                            );
                          })
                        }
                      >
                        Smooth nearest end
                      </Command>
                    )}
                    {only && (
                      <>
                        <Command
                          pressed={!smooth.has(only.vertexId)}
                          onClick={() => {
                            const s = new Set(smooth);
                            s.delete(only.vertexId);
                            setSmooth(s);
                          }}
                        >
                          Corner
                        </Command>
                        <Command
                          pressed={smooth.has(only.vertexId)}
                          onClick={() => guard(() => smoothPoint(only.vertexId))}
                        >
                          Smooth
                        </Command>
                      </>
                    )}
                    {grips.length > 0 && (
                      <Command pressed={locked} onClick={() => setLocked(!locked)}>
                        Lock tangent
                      </Command>
                    )}
                    <Command onClick={() => split(edge)}>Split</Command>
                    <Command onClick={() => guard(() => onNotch(only?.pointMm ?? atEdge(edge)))}>
                      Notch
                    </Command>
                    <Command onClick={() => chooseHit({ kind: 'edge', edge })}>Set length</Command>
                    {only && onDelete && (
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
                  </div>
                )}
                {tab === 'pick' && (
                  <div className='flex shrink-0 flex-wrap gap-1'>
                    {choices.map((hit, i) => (
                      <Command key={i} onClick={() => chooseHit(hit, multi)}>
                        {hit.kind === 'point'
                          ? 'Point ' + (indexOf(hit.id) + 1)
                          : hit.kind === 'edge'
                            ? 'Edge ' + (indexOf(hit.edge.startId) + 1)
                            : hit.kind}
                      </Command>
                    ))}
                  </div>
                )}
                {tab === 'length' && selection.edge && !!measured && (
                  <form
                    data-shirt-edge-length=''
                    className='flex shrink-0 flex-wrap items-end gap-1'
                    aria-label='Change length'
                    onSubmit={(e) => {
                      e.preventDefault();
                      apply();
                    }}
                  >
                    <Field
                      label='Length (mm)'
                      value={length ?? val(measured)}
                      update={(v) => previewLength(v)}
                    />
                    <div role='group' aria-label='Length direction' className='flex gap-1'>
                      {(
                        [
                          ['start', 'Fix A'],
                          ['end', 'Fix B'],
                          ['center', 'Move both'],
                        ] as const
                      ).map(([k, label]) => (
                        <Command
                          key={k}
                          pressed={anchor === k}
                          onClick={() => previewLength(length ?? '', k)}
                        >
                          {label}
                        </Command>
                      ))}
                    </div>
                    <Button
                      type='submit'
                      variant='main'
                      size='xs'
                      className='min-h-8 [@media(any-pointer:coarse)]:min-h-11'
                      disabled={!draft || !!exact?.error}
                    >
                      SET LENGTH
                    </Button>
                    <label className='flex min-h-8 items-center gap-2 [@media(any-pointer:coarse)]:min-h-11'>
                      <CheckboxCommon
                        checked={keep}
                        onChange={(v) => previewLength(length ?? '', anchor, v)}
                      />
                      Keep neighbouring outline points
                    </label>
                  </form>
                )}
                {warning && (
                  <div className='shrink-0 text-error' role='alert'>
                    {warning}
                  </div>
                )}
                {exact?.review && <ContourReport review={exact.review} canvas={canvas} id={id} />}
              </div>
            </div>
          </>,
          canvas,
        )}
    </>
  );
}

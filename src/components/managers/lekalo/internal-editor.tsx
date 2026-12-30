import { seamTransfer } from './desk-transfer';
import { unfoldPath, type ExtractOperation } from './desk-extract';
import { breakPath, joinPaths, meetGuide, divideEdge, fillet } from './desk-operations';
import {
  translateSelection,
  duplicateSelection,
  expandSelection,
  movable,
  arrangeSelection,
  selectionPivot,
  transformSelection,
} from './desk-selection';
import { DeskState, DeskHeader, DeskNavigation, useSurface } from './desk-surface';
import { DeskTools, type DeskTool } from './desk-tools';
import { node, reverseNodes } from './desk-path';
import { freehand, throughKnots, plus } from './hand-geometry';
import { useInternalHand } from './internal-hand';
import { splitNear } from './internal-reshape';
import { InternalTools, dartGuides } from './internal-tools';
import type { ShirtDart } from './darts';
import { syncStations, unlinkGroup } from './internal-pairs';
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { v4 as uuid } from 'uuid';
import { Button, Input, Select } from 'ui';
import { dist, pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import {
  markPath,
  canReferencePatternLine,
  canLinkPatternMark,
  patternBindingReference,
  patternMarkControls,
  type PatternMark,
} from './pattern-marks';

import type { PointLineReference } from './point-line-binding';
import { InternalCanvas, attr } from './internal-canvas';
import { Action, AnchorFields, PairFields, Field, fmt, numberOf } from './internal-fields';
import {
  pairedRow,
  dependants,
  inventory,
  internalFrame,
  newLine,
  put,
  rowAlong,
  sources,
  validateInternal,
  type Marks,
  type Item,
} from './internal-model';
import {
  closed,
  tangents,
  vector,
  editablePath,
  lineControls,
  removeNode,
  setCorner,
  setPathLength,
  shift,
  splitEdge,
  sub,
  times,
  transformLine,
  unbind,
  type Target,
} from './internal-geometry';
import { snapScene, insetPath, type Rail } from './internal-snap';
import { shirtStitchingContour } from './sewing';
import { shownPrecisionCut } from './precision-pattern-preview';
import { penVectors, type PenGrip } from './internal-pen';
import { RowStudio } from './internal-row';
import { rowsOnPiece } from './internal-spacing';
import './internal-editor.css';

type Props = {
  source: ShirtFixture;
  canvas: HTMLDivElement;
  original: Marks;
  first: string;
  labels: ReadonlyMap<string, string>;
  close: () => void;
  darts: ShirtDart[];
  apply: () => void;
  desk: {
    past: import('./contour-session').DeskCommand[];
    future: import('./contour-session').DeskCommand[];
    markId?: string;
    startTool?: DeskTool | 'row' | 'links';
    ids: Map<string, string>;
    edgeStart?: import('./point-line-binding').BoundaryReference;
    construction?: (request: import('./contour-review').ConstructionRequest) => void;
    extract: (operation: ExtractOperation) => void;
    changePiece: (piece: string, focus?: string, panel?: 'row' | 'links') => void;
    unsaved: boolean;
    stage: (snap: Snap, beforeId?: string, replace?: boolean) => void;
    travel: (redo: boolean) => void;
    switchTo: (
      piece: string,
      mark?: string,
      review?: boolean,
      at?: Point,
      measure?: boolean,
    ) => void;
    keep: () => void;
  };
};
type Panel =
  | 'length'
  | 'recipe'
  | 'tools'
  | 'more'
  | 'distance'
  | 'parallel'
  | 'objects'
  | 'trace'
  | 'pick'
  | 'extract'
  | 'transfer'
  | 'geometry'
  | 'nodes'
  | 'arrange'
  | 'move'
  | 'shape'
  | 'anchor'
  | 'row'
  | 'copy'
  | 'draw'
  | 'discard'
  | 'restore'
  | 'delete'
  | 'links';
type Snap = { darts: ShirtDart[]; marks: Marks; pieceId: string; id?: string };
type Draw = {
  mode: PatternMark['mode'];
  points: Point[];
  pen?: PenGrip[];
  extend?: { mark: PatternMark; reverse: boolean };
  raw?: Point[];
  tolerance?: number;
  sketch?: boolean;
};
const whole: Target = { kind: 'whole' };
const modes = ['line', 'curve', 'polygon', 'rectangle', 'ellipse', 'drill'] as const;
const shapeModes = ['line', 'polygon', 'curve'];
const title = (t: Target) =>
  t.kind === 'whole'
    ? 'Object'
    : (t.kind === 'edge' ? 'Edge ' : t.kind === 'point' ? 'Point ' : 'Handle ') + (t.index + 1);
const len = (f: ShirtFixture, m: PatternMark) => pathOf(markPath(f, m), false)?.total;
function samplePath(f: ShirtFixture, m: PatternMark) {
  const path = markPath(f, m);
  if (!path.length) return;
  const xs = path.map((p) => p.x),
    ys = path.map((p) => -p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  const unit = Math.max(w / 40, h / 24, 0.1);
  return (
    <svg
      viewBox={[x - 3 * unit, y - 3 * unit, w + 6 * unit, h + 6 * unit].join(' ')}
      className='h-7 w-12 shrink-0'
      fill='none'
      stroke='currentColor'
    >
      {path.length > 1 ? (
        <polyline points={attr(path)} vectorEffect='non-scaling-stroke' strokeWidth={1.5} />
      ) : (
        <circle cx={x} cy={y} r={unit} strokeWidth={unit * 0.25} />
      )}
    </svg>
  );
}

export function InternalEditor({
  canvas,
  source,
  darts,
  original,
  first,
  labels,
  close,
  apply,
  desk,
}: Props) {
  const zoomSelection = useRef<() => void>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const catalog = useMemo(() => sources(source, desk.ids), [source, desk.ids]);
  const [selection, setSelection] = useState<{ pieceId: string; id?: string }>({
    pieceId: first,
    id: desk.markId,
  });
  const snap: Snap = { ...selection, marks: original, darts };
  const setSnap = ({ pieceId, id }: Snap, next?: 'row' | 'links') => {
    if (pieceId !== first) desk.changePiece(pieceId, id, next);
    else setSelection({ pieceId, id });
  };
  const { past, future } = desk;

  const [target, setTarget] = useState<Target>(whole);
  const [edgeStart, setEdgeStart] = useState(desk.edgeStart);
  const [panel, setPanel] = useState<Panel | undefined>(
    desk.startTool === 'row' || desk.startTool === 'links'
      ? desk.startTool
      : desk.startTool === 'offset'
        ? 'parallel'
        : desk.startTool === 'construct' || edgeStart
          ? 'tools'
          : undefined,
  );
  const [filter, setFilter] = useState('all');
  const [nodeKeys, setNodeKeys] = useState<string[]>([]);
  const [extras, setGroup] = useState<string[]>([]);
  const [lasso, setLasso] = useState(false);
  const [pivot, setPivot] = useState<Point>();
  const [pickingPivot, setPickingPivot] = useState(false);
  const [multi, setMulti] = useState(desk.startTool === 'multi');
  const { points: direct, setPoints: setDirect, snapping } = useContext(DeskState)!;
  const [isolated, setIsolated] = useState(false);
  const [picks, setPicks] = useState<string[]>([]);
  const [copiesCount, setCopiesCount] = useState('1');
  const [rail, setRail] = useState<Rail>();
  const [partName, setPartName] = useState('');
  const [gap, setGap] = useState('10');
  const [moved, setMoved] = useState<{
    before: Marks;
    ids: string[];
    direction: Point;
    mm: number;
    t: Target;
  }>();
  const [flip, setFlip] = useState(false);
  const chooseOnCanvas = useRef<(r: PointLineReference) => void>(null);
  const [normal, setNormal] = useState(false);
  const [linked, setLinked] = useState(true);
  const [drawing, setDrawing] = useState<Draw | undefined>(() =>
    desk.startTool === 'pen'
      ? { mode: 'line', points: [], pen: [] }
      : desk.startTool === 'trace'
        ? { mode: 'line', points: [], sketch: true }
        : undefined,
  );
  const [refining, refine] = useState(false);
  const [preview, setPreview] = useState<Marks>();
  const [error, setError] = useState('');
  const [ref, setRef] = useState<PointLineReference>();
  const [gestureKey, setGestureKey] = useState(0);
  const { marks, pieceId, id } = snap;
  const piece = source.pieces.find((p) => p.pieceId === pieceId)!;
  const f = useMemo(() => internalFrame(source, marks), [source, marks]);

  const items = useMemo(() => inventory(catalog, marks, pieceId), [catalog, marks, pieceId]);
  const scene = useMemo(
    () =>
      snapScene(f, pieceId, items, shownPrecisionCut(f, piece), shirtStitchingContour(f, pieceId)),
    [f, piece, pieceId, items],
  );
  useLayoutEffect(() => {
    if (desk.startTool === 'offset' && edgeStart) {
      const path = patternBindingReference(f, first, edgeStart);
      if (path) setRail({ ...path, label: 'Selected edge', reference: edgeStart });
    }
  }, [desk.startTool, edgeStart, first, f]);
  const proposal =
    panel === 'parallel' && rail ? insetPath(rail, Number(gap.replace(',', '.')), flip) : undefined;
  const hand = useInternalHand(f, marks, scene, (next) => commit(next, id, whole));
  const shaping = !!hand.canvas;
  const draft = hand.next ?? preview;
  const shown = draft ? internalFrame(source, draft) : f;
  const live = draft ? inventory(catalog, draft, pieceId) : items;
  const active = items.find((i) => i.mark.id === id);
  const mark = active?.mark;
  const nodes = mark ? lineControls(f, mark) : [];
  const index = target.kind === 'whole' ? 0 : target.index;
  const isPoint = target.kind === 'point';
  const edge = target.kind === 'edge';
  const isPath = !!mark && shapeModes.includes(mark.mode);
  const group = id ? expandSelection(items, [id, ...extras]).filter((k) => k !== id) : [];
  const selected = items.filter((o) => o.mark.id === id || group.includes(o.mark.id));
  const grouped =
    !!mark?.selectionGroup && selected.every((o) => o.mark.selectionGroup === mark.selectionGroup);
  const center =
    panel === 'arrange' && selected.length
      ? pivot ??
        selectionPivot(
          f,
          selected.map((o) => o.mark),
        )
      : undefined;
  const row = mark && canReferencePatternLine(mark) ? rowAlong(f, mark, items) : [];
  const tracks = useMemo(() => rowsOnPiece(f, items), [f, items]);
  const placket = useMemo(
    () => tracks.find((t) => pairedRow(f, catalog, t.line, t.row)),
    [f, catalog, tracks],
  );
  const owner =
    mark?.mode === 'drill'
      ? tracks.find((t) => t.row.some((r) => r.mark.id === mark.id))
      : undefined;
  const tools = panel === 'tools' || panel === 'recipe';
  const studio = panel === 'row' && mark && canReferencePatternLine(mark) ? mark : undefined;
  const mate = studio ? pairedRow(f, catalog, studio, row) : undefined;
  const axisPath = studio ? markPath(f, studio) : [];
  const connected = row.find((r) => r.mark.stationPair?.kind === 'placket');
  const reverse = connected
    ? !!connected.mark.pointBindings?.[0]?.fromEnd
    : !!mate && axisPath[0]!.y < axisPath.at(-1)!.y;
  const alternatives = useMemo(() => {
    if (!studio || mate || row.length < 2 || connected) return [];
    return source.pieces
      .filter((p) => p.pieceId !== pieceId)
      .flatMap((p) => {
        const list = inventory(catalog, marks, p.pieceId);
        return rowsOnPiece(f, list)
          .filter((t) => t.row.length === row.length && !t.row.some((r) => r.mark.stationPair))
          .map((t) => ({ ...t, name: list.find((i) => i.mark.id === t.line.id)!.name }));
      });
  }, [studio, !!mate, row.length, !!connected, source, pieceId, catalog, marks, f]);
  const [pickedDrill, setPickedDrill] = useState<string>();
  const rowTravel = useRef<((redo: boolean) => boolean) | null>(null);
  const [rowHistory, setRowHistory] = useState(0);
  const openRow = (line: PatternMark, drill?: string) => {
    clear();
    setPickedDrill(drill);
    setSnap({ ...snap, marks, id: line.id, pieceId: line.pieceId }, 'row');
    choosePanel('row');
  };
  const children = mark ? dependants(marks, mark.id) : [];
  const anchors = mark?.pointBindings ?? [];
  const ready = !!mark && !active?.lock;
  const label = (key: string) => labels.get(key) ?? key;
  const unresolved = (m: PatternMark) =>
    m.pointBindings?.length && patternMarkControls(f, m).results.some((r) => !r.geometry);
  const choosePanel = (next?: Panel) => {
    setEdgeStart(undefined);
    setPanel(next);
    setNodeKeys([]);
    setPivot(undefined);
    setPickingPivot(false);
    if (next !== 'shape') setNormal(false);
    if (next !== 'row') setPickedDrill(undefined);
    if (next === 'trace') setPicks([]);
    setRail(undefined);
    setFlip(false);
    setCopiesCount(next === 'row' ? '2' : '1');
    setRef(undefined);
    setError('');
  };
  const restoreFocus = () => dialog.current?.focus({ preventScroll: true });
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.focus({ preventScroll: true });
  }, []);
  const { resize } = useSurface();
  const sync = useCallback(() => {
    const grid = dialog.current?.querySelector<HTMLElement>('.internal-grid');
    if (!grid) return;
    const bottom =
      Math.max(0, canvas.getBoundingClientRect().bottom - grid.getBoundingClientRect().bottom) +
      'px';
    if (canvas.style.getPropertyValue('--drawing-bottom') !== bottom) {
      canvas.style.setProperty('--drawing-bottom', bottom);
      resize();
    }
  }, [canvas, resize]);
  useLayoutEffect(() => {
    const grid = dialog.current?.querySelector<HTMLElement>('.internal-grid');
    if (!grid) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    });
    observer.observe(grid);
    sync();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.style.removeProperty('--drawing-bottom');
    };
  }, [canvas, panel, shaping, !!drawing, !!studio, sync]);
  function guard(fn: () => void) {
    try {
      setError('');
      fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function clear() {
    setDirect(false);
    refine(false);
    setMoved(undefined);
    choosePanel();
    setTarget(whole);
    setGroup([]);
    setIsolated(false);
    setMulti(false);
    setDrawing(undefined);
    setPreview(undefined);
  }
  function leave() {
    if (shaping) {
      hand.close();
      return;
    }
    if (studio || tools) {
      choosePanel();
      return;
    }
    if (past.length || future.length || drawing?.points.length) choosePanel('discard');
    else close();
  }
  function travel(redo: boolean) {
    if (shaping) {
      if (!redo) hand.undo();
      return;
    }
    if (tools) return;
    if (studio && rowTravel.current?.(redo)) return;
    if (drawing) {
      setError('');
      refine(false);
      if (drawing.extend && drawing.points.length <= drawing.extend.mark.points.length) return;
      if (drawing.raw) {
        setDrawing({ mode: 'line', points: [], sketch: true });
        return;
      }
      if (!redo)
        setDrawing({
          ...drawing,
          points: drawing.points.slice(0, -1),
          pen: drawing.pen?.slice(0, -1),
        });
      return;
    }
    const next = (redo ? future : past).at(-1);
    if (!next) return;
    guard(() => {
      desk.travel(redo);
      clear();
      setSelection({
        pieceId: next.pieceId,
        id: 'internal' in next ? (redo ? next.internal.id : next.internal.beforeId) : undefined,
      });
    });
  }
  function commit(next: Marks, selectedId = id, after: Target = whole, nextDarts = snap.darts) {
    const updated = { marks: next, pieceId, id: selectedId || undefined, darts: nextDarts };
    desk.stage(updated, id);
    setMoved(undefined);
    setSnap(updated);
    refine(false);
    setTarget(after);
    setDrawing(undefined);
    setPreview(undefined);
    choosePanel();
    restoreFocus();
  }
  function keep(build: () => PatternMark[], after: Target = whole) {
    guard(() => commit(put(marks, ...build()), id, after));
  }
  function select(next?: string, t: Target = whole, add = false) {
    setMoved(undefined);
    if (next && (add || multi)) {
      const current = id ? [id, ...group] : [];
      const batch = expandSelection(items, [next]);
      const updated = current.includes(next)
        ? current.filter((k) => !batch.includes(k))
        : [...current, ...batch];
      setSnap({ ...snap, id: updated[0] });
      setGroup(updated.slice(1));
      setTarget(whole);
    } else {
      if (next !== id) {
        setIsolated(false);
        setGroup([]);
      }
      setSnap({ ...snap, id: next });
      setTarget(t);
      if (!multi) setGroup([]);
    }
    choosePanel(next === id && panel === 'shape' ? 'shape' : undefined);
    restoreFocus();
  }
  function pick(ids: string[], t: Target, add: boolean) {
    if (panel === 'trace') {
      const paths = items.filter(
        (o) => ids.includes(o.mark.id) && !o.lock && canReferencePatternLine(o.mark),
      );
      if (paths.length === 1) traceObject(paths[0]!);
      else {
        setPicks(paths.map((o) => o.mark.id));
        setError(
          paths.length
            ? 'Overlapping lines. Choose one below.'
            : 'Tap an internal line to trace it.',
        );
      }
      return;
    }
    if (!panel && !add && !multi && ids.length >= 2) {
      const onRow = tracks.filter(
        (t) => ids.includes(t.line.id) && t.row.some((r) => ids.includes(r.mark.id)),
      );
      if (
        onRow.length === 1 &&
        ids.every((k) => k === onRow[0]!.line.id || onRow[0]!.row.some((r) => r.mark.id === k))
      ) {
        openRow(
          onRow[0]!.line,
          ids.find((k) => k !== onRow[0]!.line.id),
        );
        return;
      }
    }
    if (ids.length > 1) {
      if (add) setMulti(true);
      setPicks(ids);
      choosePanel('pick');
      return;
    }
    select(ids[0], t, add);
  }
  function shifted(t: Target, d: Point) {
    if (!mark || active?.lock) throw Error('Choose an editable object.');
    if (panel === 'nodes') {
      if (!nodeKeys.length) throw Error('Pick points first.');
      return movable(selected).map((m) => {
        if (m.internalRecipe || m.stationPair || m.mode === 'ellipse' || m.mode === 'rectangle')
          throw Error('Select free paths to move their points together.');
        return m.points.reduce(
          (line, _, i) =>
            nodeKeys.includes(m.id + ':' + i)
              ? shift(f, line, { kind: 'point', index: i }, d)
              : line,
          m,
        );
      });
    }
    if (selected.length > 1) return translateSelection(f, movable(selected), d);
    return [shift(f, mark, t, d, linked)];
  }
  function makeCopies(d: Point, done: boolean) {
    const count = numberOf(copiesCount);
    if (!Number.isInteger(count) || count < 1 || count > 256)
      throw Error('Choose 1 to 256 copies per operation.');
    const copies = Array.from({ length: count }, (_, step) =>
      duplicateSelection(f, movable(selected), times(d, step + 1)),
    ).flat();
    const next = put(marks, ...copies);
    if (!done) {
      setPreview(next);
      return;
    }
    commit(next, copies[0]!.id);
    setMulti(false);
    setGroup(
      copies
        .slice(1)
        .filter((m) => m.internalRecipe?.kind !== 'topstitch')
        .map((m) => m.id),
    );
    setIsolated(false);
  }
  function move(t: Target, d: Point, done: boolean, grab?: string) {
    if (done) setPreview(undefined);
    const remember = (ids: string[]) => {
      if (ids.some((key) => marks.find((m) => m.id === key)?.stationPair)) return;
      const mm = Math.hypot(d.x, d.y);
      if (mm > 0.0001 && t.kind !== 'in' && t.kind !== 'out')
        setMoved({
          before: marks,
          ids,
          direction: times(d, 1 / mm),
          mm,
          t: ids.length > 1 ? whole : t,
        });
    };
    guard(() => {
      if (panel === 'copy') {
        makeCopies(d, done);
        return;
      }
      const grabbed = grab && items.find((o) => o.mark.id === grab);
      if (grabbed && !grabbed.lock) {
        const keys = expandSelection(items, [grabbed.mark.id]);
        const batch = movable(items.filter((o) => keys.includes(o.mark.id)));
        const moved = put(
          marks,
          ...(batch.length > 1
            ? translateSelection(f, batch, d)
            : [shift(f, grabbed.mark, whole, d)]),
        );
        if (done) {
          commit(moved, grabbed.mark.id);
          remember(keys);
          setGroup([]);
        } else setPreview(moved);
        return;
      }
      const next = put(marks, ...shifted(t, d));
      if (done) {
        commit(next, id, t);
        if (panel !== 'nodes') remember(selected.map((o) => o.mark.id));
      } else setPreview(syncStations(marks, next));
    });
  }
  function draw(at: Point, finish = false, tangent?: Point, close = false) {
    if (!drawing) return;
    const { mode, points, pen } = drawing;
    if (pen && !finish && points.length && dist(points.at(-1)!, at) < 1e-6) {
      const last = pen.at(-1)!;
      if (last.outgoing || tangent) {
        setDrawing({ ...drawing, pen: [...pen.slice(0, -1), { ...last, outgoing: tangent }] });
      } else if (points.length >= 2) draw(at, true);
      return;
    }
    if (!finish && points.length && dist(points.at(-1)!, at) < 1e-7) {
      setError('Same point. Zoom in to separate close points or use Trace.');
      return;
    }
    setError('');
    const pts = finish ? points : [...points, at];
    if (
      finish ||
      mode === 'drill' ||
      (['rectangle', 'ellipse'].includes(mode) && pts.length === 2)
    ) {
      guard(() => {
        if (drawing.extend && pen) {
          const { mark, reverse } = drawing.extend;
          const all = pts.map((q, i) => ({ ...q, ...pen[i] }));
          const nodes = reverse ? reverseNodes(all) : all;
          const drawn = {
            ...mark,
            points: newLine(piece, nodes, 'line').points,
            ...penVectors(piece, nodes),
            mode: close ? ('polygon' as const) : ('line' as const),
          };
          commit(put(marks, drawn), drawn.id);
          return;
        }
        const drawn = {
          ...newLine(piece, pts, close ? 'polygon' : mode),
          ...(pen ? penVectors(piece, pen) : {}),
        };
        commit(put(marks, drawn), drawn.id);
      });
    } else
      setDrawing({
        ...drawing,
        mode,
        points: pts,
        pen: pen
          ? [...pen, { incoming: points.length ? tangent : undefined, outgoing: tangent }]
          : undefined,
      });
  }
  function start(mode: PatternMark['mode'], pen = false) {
    clear();
    setSnap({ ...snap, id: undefined });
    setDrawing({ mode, points: [], pen: pen ? [] : undefined });
  }
  function sketch(raw: Point[], tolerance: number) {
    guard(() => {
      if (raw.length < 3) throw Error('Drag to draw a line.');
      const knots = throughKnots(freehand(raw, tolerance).knots).map(node);
      setDrawing({
        mode: 'line',
        points: knots.map(({ x, y }) => ({ x, y })),
        pen: knots,
        raw,
        tolerance,
      });
    });
  }
  function tool(k: DeskTool) {
    if (preview) return;
    guard(() => {
      if (k === 'multi') {
        setMulti(!multi);
        setGroup([]);
        setTarget(whole);
        setDirect(false);
        setMoved(undefined);
        return;
      }
      if (k === 'measure') {
        desk.switchTo(pieceId, id, false, undefined, true);
        return;
      }
      if (k === 'construct') {
        choosePanel('tools');
        return;
      }
      if (k === 'offset') {
        choosePanel('parallel');
        if (mark && selected.length === 1)
          setRail(scene.rails.find((r) => r.id === mark.id && r.reference));
        return;
      }
      if (k === 'direct' || k === 'select') {
        setDirect(k === 'direct');
        setMulti(false);
        setGroup([]);
        setTarget(whole);
        return;
      }
      if (
        k === 'pen' &&
        ready &&
        mark &&
        isPoint &&
        isPath &&
        !closed(mark) &&
        (index === 0 || index === nodes.length - 1) &&
        !mark.pointBindings?.length &&
        !mark.internalRecipe
      ) {
        const m = editablePath(f, mark),
          { incoming, outgoing } = tangents(m);
        const arm = (v?: Point | null) => (v ? vector(piece, v, true) : undefined);
        const path = nodes.map((q, i) => ({
          ...q,
          incoming: arm(incoming[i]),
          outgoing: arm(outgoing[i]),
        }));
        const reverse = index === 0;
        const oriented = reverse ? reverseNodes(path) : path;
        clear();
        setDrawing({
          mode: 'line',
          points: oriented.map(({ x, y }) => ({ x, y })),
          pen: oriented,
          extend: { mark: m, reverse },
        });
        return;
      }
      if (k === 'pen' && (!ready || !mark || !isPath || target.kind === 'whole')) {
        start('line', true);
        return;
      }
      if (k === 'trace' && (!ready || !mark || mark.mode === 'drill')) {
        clear();
        select();
        setDrawing({ mode: 'line', points: [], sketch: true });
        return;
      }
      if (!mark || !ready || selected.length !== 1) throw Error('Select one editable line first.');
      setMoved(undefined);
      setMulti(false);
      hand.open(mark, target, k);
    });
  }
  function resetGesture() {
    setGestureKey((v) => v + 1);
    setPreview(undefined);
  }
  function esc() {
    if (shaping) {
      hand.back();
      return;
    }
    if (preview) resetGesture();
    else if (panel) choosePanel();
    else if (drawing) {
      refine(false);
      setDrawing(undefined);
      setError('');
    } else if (multi || group.length) {
      setMulti(false);
      setGroup([]);
      select();
    } else if (mark) select();
    else leave();
  }
  // A tapped toolbar control may unmount before the next hardware key.
  // Some touch browsers then dispatch Escape to the document body.
  useLayoutEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.key === 'Escape' && dialog.current && !dialog.current.contains(e.target as Node)) {
        e.preventDefault();
        e.stopPropagation();
        esc();
      }
    }
    document.addEventListener('keydown', handle, true);
    return () => document.removeEventListener('keydown', handle, true);
  });
  const current = live.find((o) => o.mark.id === id);
  const reference =
    ref?.kind === 'mark' ? live.find((o) => o.mark.id === ref.markId)?.mark : undefined;
  const highlight =
    ref?.kind === 'boundary'
      ? patternBindingReference(shown, pieceId, ref)?.points
      : reference
        ? markPath(shown, reference)
        : undefined;
  const location = mark && nodes[index];
  const next = nodes[(index + 1) % nodes.length];
  const segment = location && next ? dist(location, next) : 0;
  const omit = new Set([...selected.map((o) => o.mark.id), ...children.map((o) => o.id)]);
  if (isolated) for (const o of items) omit.add(o.mark.id);
  function chooseRail(line?: Rail) {
    if (!line?.reference) {
      setError('Pick a visible seam, edge or internal line.');
      return;
    }
    setError('');
    if (panel === 'anchor') chooseOnCanvas.current?.(line.reference);
    else {
      setRail(line);
      setFlip(false);
    }
  }
  const trace = mark && draft ? markPath(f, mark) : undefined;
  function traceObject(item: Item) {
    guard(() => {
      const m = unbind(f, item.mark);
      const drawing: PatternMark = {
        id: uuid(),
        pieceId,
        points: m.points,
        mode: m.mode,
        beginsOnEdge: m.beginsOnEdge,
        tangentFractions: m.tangentFractions,
        incomingTangentFractions: m.incomingTangentFractions,
      };
      commit(put(marks, drawing), drawing.id);
      setIsolated(true);
      setMulti(false);
      setGroup([]);
    });
  }
  const objects = (list: Item[]) => (
    <div className='internal-list grid gap-1'>
      {list.map((o) => {
        const l = len(f, o.mark);
        return (
          <Button
            key={o.mark.id}
            aria-label={'Select ' + o.name}
            data-internal-item={o.name}
            type='button'
            variant='surface'
            className={
              'flex min-h-11 w-full items-center gap-2 border-b border-borderColor p-1 text-left hover:bg-pageBg ' +
              (selected.includes(o) ? 'text-highlightColor' : '')
            }
            onClick={() => (panel === 'trace' ? traceObject(o) : select(o.mark.id))}
          >
            {samplePath(f, o.mark)}
            <span className='min-w-0 flex-1 truncate'>
              <span className='block truncate'>{o.name}</span>
              <span className='text-labelColor'>
                {unresolved(o.mark)
                  ? 'Check anchor'
                  : o.lock
                    ? o.mark.internalSource && !o.source
                      ? 'Missing source'
                      : 'Protected'
                    : o.mark.pointBindings?.length
                      ? 'Anchored'
                      : o.source === o.mark
                        ? 'Source'
                        : o.source
                          ? 'Edited'
                          : 'Drawn'}
              </span>
            </span>
            {l !== undefined && <span>{fmt(l)} mm</span>}
          </Button>
        );
      })}
      {!list.length && <p>No objects in this view.</p>}
    </div>
  );
  function menu() {
    if (panel === 'objects')
      return (
        <>
          <Select
            native
            value={filter}
            aria-label='Filter objects'
            onChange={(e) => setFilter(e.target.value)}
          >
            {[
              'all',
              'imported',
              'drawn',
              'lines',
              'shapes',
              'drills',
              'guides',
              'stitching',
              'anchored',
              'unresolved',
              'protected',
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </Select>
          {objects(
            items.filter((o) => {
              switch (filter) {
                case 'imported':
                  return !!o.source;
                case 'drawn':
                  return !o.source;
                case 'drills':
                  return o.mark.mode === 'drill';
                case 'lines':
                  return ['line', 'curve'].includes(o.mark.mode);
                case 'shapes':
                  return closed(o.mark);
                case 'guides':
                  return !!o.mark.guideline;
                case 'stitching':
                  return !!o.mark.stitchMm || o.mark.mode === 'topstitch-edge';
                case 'unresolved':
                  return !!unresolved(o.mark) || !!(o.mark.internalSource && !o.source);
                case 'anchored':
                  return !!o.mark.pointBindings?.length;
                case 'protected':
                  return !!o.lock;
                default:
                  return true;
              }
            }),
          )}
        </>
      );
    if (panel === 'pick')
      return <>{objects(picks.flatMap((key) => items.filter((i) => i.mark.id === key)))}</>;
    if (panel === 'discard')
      return (
        <>
          <p>Discard all changes on every piece?</p>
          <Action run={() => choosePanel()}>Continue editing</Action>
          {!!(past.length || future.length) && (
            <Action disabled={desk.unsaved} run={() => guard(desk.keep)}>
              Keep &amp; exit
            </Action>
          )}
          <Action main run={() => guard(close)}>
            Discard
          </Action>
        </>
      );
    if (panel === 'trace')
      return (
        <>
          <p>Tap a line on the piece to trace it. You can move the copy separately.</p>
          {objects(
            items.filter(
              (o) =>
                (!picks.length || picks.includes(o.mark.id)) &&
                !o.lock &&
                canReferencePatternLine(o.mark),
            ),
          )}
          {picks.length > 0 && (
            <Action
              run={() => {
                setPicks([]);
                setError('');
              }}
            >
              Show all
            </Action>
          )}
        </>
      );
    if (panel === 'parallel')
      return (
        <>
          <div className='flex items-end gap-1'>
            <Field name='Distance from line (mm)' value={gap} update={setGap} />
            <Action active={flip} disabled={!rail} run={() => setFlip(!flip)}>
              Flip
            </Action>
            <Action
              main
              disabled={!proposal}
              run={() =>
                guard(() => {
                  if (!proposal) return;
                  const line = newLine(piece, [...proposal], 'line');
                  commit(put(marks, line), line.id);
                  setGroup([]);
                  setIsolated(false);
                  setMulti(false);
                })
              }
            >
              Create parallel
            </Action>
          </div>
        </>
      );
    if (panel === 'draw')
      return (
        <div className='grid grid-cols-2 gap-1'>
          <Action label='Trace' run={() => choosePanel('trace')}>
            Trace a line
          </Action>
          <Action label='Parallel' run={() => choosePanel('parallel')}>
            From edge
          </Action>
          {modes.map((m) => (
            <Action key={m} label={m} run={() => start(m)}>
              {m === 'drill' ? 'Drill mark' : m === 'polygon' ? 'Closed shape' : m}
            </Action>
          ))}
        </div>
      );
    if (!mark || !active) return;
    switch (panel) {
      case 'length':
        return (
          <>
            <span>
              {closed(mark) ? 'Scale about the first point' : 'Scale from ' + (flip ? 'B' : 'A')}
            </span>
            {!closed(mark) && (
              <Action active={flip} run={() => setFlip(!flip)}>
                Fix {flip ? 'A' : 'B'}
              </Action>
            )}
            <PairFields
              key={mark.id}
              labels={[closed(mark) ? 'Perimeter mm' : 'Length mm']}
              values={[pathOf(markPath(f, mark), false)?.total ?? 0]}
              action='Set size'
              run={(value) => keep(() => [setPathLength(f, mark, numberOf(value), flip)])}
            />
            <Action
              run={() =>
                guard(() => {
                  hand.open(mark, target);
                  choosePanel();
                })
              }
            >
              Reshape
            </Action>
          </>
        );
      case 'distance':
        if (!moved) return;
        return (
          <>
            <PairFields
              labels={['Distance (mm)']}
              values={[moved.mm]}
              action='Set distance'
              run={(v) =>
                guard(() => {
                  const mm = numberOf(v);
                  if (mm <= 0) throw Error('Enter a positive distance.');
                  const before = internalFrame(source, moved.before);
                  const from = inventory(catalog, moved.before, pieceId);
                  const replacements =
                    moved.ids.length > 1
                      ? translateSelection(
                          before,
                          movable(from.filter((o) => moved.ids.includes(o.mark.id))),
                          times(moved.direction, mm),
                        )
                      : moved.ids.map((key) =>
                          shift(
                            before,
                            from.find((o) => o.mark.id === key)!.mark,
                            moved.t,
                            times(moved.direction, mm),
                          ),
                        );
                  const next = validateInternal(
                    source,
                    moved.before,
                    put(moved.before, ...replacements),
                  );
                  desk.stage({ ...snap, marks: next }, id, true);
                  setMoved({ ...moved, mm });
                  choosePanel();
                  restoreFocus();
                })
              }
            />
          </>
        );
      case 'extract': {
        const ring = markPath(f, mark).slice(0, -1);
        const create = (v: string, unfold = false) =>
          guard(() => {
            desk.extract({
              kind: 'extract',
              id: uuid(),
              name: partName.trim(),
              sewing: unfold ? unfoldPath(ring, index) : ring,
              allowance: numberOf(v),
            });
            choosePanel();
          });
        return (
          <>
            <p>
              New independent piece · this outline becomes the stitch line. The original stays in
              place.
            </p>
            <Input
              aria-label='Piece name'
              value={partName}
              maxLength={100}
              onChange={(e) => setPartName(e.target.value)}
            />
            <PairFields
              labels={['Allowance mm']}
              values={[10]}
              action='Extract'
              run={(v) => create(v)}
            />
            {edge && ring.length === nodes.length && (
              <PairFields
                labels={['Fold allowance mm']}
                values={[10]}
                action='Unfold at edge'
                run={(v) => create(v, true)}
              />
            )}
          </>
        );
      }
      case 'transfer': {
        const choices = f.seams
          .flatMap((seam) => {
            try {
              const transfer = seamTransfer(f, mark, seam.id, index);
              return [{ ...transfer, seam }];
            } catch {
              return [];
            }
          })
          .sort((a, b) => a.gap - b.gap);
        return (
          <>
            <p>
              Copy from point {index + 1} to the matching panel. Placement follows the notch
              interval. The copy is independent.
            </p>
            {!choices.length && (
              <p>No matched seam available. Check the seam and planned ease in Walk.</p>
            )}
            {choices.map(({ copy, gap, seam }) => (
              <Action
                key={seam.id}
                run={() =>
                  guard(() => {
                    const next = validateInternal(source, marks, put(marks, copy));
                    desk.stage({ ...snap, marks: next, id: copy.id, pieceId: copy.pieceId });
                    clear();
                    setSelection({ pieceId: copy.pieceId, id: copy.id });
                  })
                }
              >
                {seam.name} → {labels.get(copy.pieceId) ?? copy.pieceId} · {fmt(gap)} mm
              </Action>
            ))}
          </>
        );
      }
      case 'geometry': {
        const batch = selected.filter((o) => o.mark.id !== mark.id);
        return (
          <>
            {selected.length === 2 ? (
              <>
                <p>Trim or extend the nearest straight end. Join connects the closest ends.</p>
                {[active, ...batch].map((o) => {
                  const other = selected.find((i) => i.mark.id !== o.mark.id)!;
                  return (
                    <div key={o.mark.id}>
                      <p>
                        {o.name} → {other.name}
                      </p>
                      <div className='flex flex-wrap gap-1'>
                        {!closed(o.mark) && (
                          <>
                            <Action
                              run={() => keep(() => [meetGuide(f, o.mark, other.mark, false)])}
                            >
                              Trim
                            </Action>
                            <Action
                              run={() => keep(() => [meetGuide(f, o.mark, other.mark, true)])}
                            >
                              Extend
                            </Action>
                            {!closed(other.mark) && (
                              <Action
                                run={() =>
                                  guard(() => {
                                    const next = joinPaths(
                                      f,
                                      put(marks, ...movable(selected)),
                                      o.mark,
                                      other.mark,
                                    );
                                    commit(next, o.mark.id);
                                    setMulti(false);
                                    setGroup([]);
                                  })
                                }
                              >
                                Join
                              </Action>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </>
            ) : (
              <>
                {edge && (
                  <PairFields
                    labels={['Equal parts']}
                    values={[2]}
                    action='Divide'
                    run={(v) => keep(() => [divideEdge(f, mark, index, numberOf(v))])}
                  />
                )}
                {isPoint && (
                  <>
                    <PairFields
                      labels={['Radius mm']}
                      values={[10]}
                      action='Fillet'
                      run={(v) => keep(() => [fillet(f, mark, index, numberOf(v))])}
                    />
                    {!closed(mark) && index > 0 && index < nodes.length - 1 && (
                      <Action run={() => guard(() => commit(breakPath(f, marks, mark, index)))}>
                        Split at point
                      </Action>
                    )}
                  </>
                )}
              </>
            )}
          </>
        );
      }
      case 'nodes':
        return (
          <>
            <p>
              Tap points on the selected lines. Drag a filled point to move all {nodeKeys.length}.
            </p>
            <Action run={() => setNodeKeys([])}>Clear points</Action>
            <Action run={() => choosePanel()}>Done</Action>
          </>
        );
      case 'arrange': {
        if (!center) return null;
        const batch = () => movable(selected);
        const affected = new Set(
          selected
            .flatMap((o) => dependants(marks, o.mark.id).map((m) => m.id))
            .filter((k) => !selected.some((o) => o.mark.id === k)),
        );
        return (
          <>
            <p>
              {selected.length} selected
              {affected.size ? ' · ' + affected.size + ' linked will follow' : ''}
            </p>
            <Action active={pickingPivot} run={() => setPickingPivot(!pickingPivot)}>
              {pickingPivot ? 'Tap a pivot on the pattern' : 'Set pivot'}
            </Action>
            {pivot && <Action run={() => setPivot(undefined)}>Center pivot</Action>}
            <PairFields
              labels={['Angle °']}
              values={[0]}
              action='Rotate'
              run={(v) => keep(() => transformSelection(f, batch(), center, numberOf(v), 1))}
            />
            <PairFields
              labels={['Scale %']}
              values={[100]}
              action='Scale'
              run={(v) => keep(() => transformSelection(f, batch(), center, 0, numberOf(v) / 100))}
            />
            <Action run={() => keep(() => transformSelection(f, batch(), center, 0, 1, true))}>
              Mirror left / right
            </Action>
            <Action run={() => keep(() => transformSelection(f, batch(), center, 180, 1, true))}>
              Mirror up / down
            </Action>
            {selected.length === 2 &&
              selected.every((o) => canReferencePatternLine(o.mark)) &&
              selected.map(({ mark: axis, name }) => {
                if (markPath(f, axis).length !== 2) return null;
                const original = selected.find((o) => o.mark.id !== axis.id)!;
                return (
                  <Action
                    key={axis.id}
                    run={() =>
                      guard(() => {
                        const line = original.mark;
                        const shape = closed(line);
                        const mirror = {
                          ...newLine(
                            piece,
                            markPath(f, line).slice(0, shape ? 3 : 2),
                            shape ? 'polygon' : 'line',
                          ),
                          linkedMirror: { sourceId: line.id, axisId: axis.id },
                        };
                        commit(put(marks, ...movable(selected), mirror), mirror.id);
                        setGroup([]);
                        setMulti(false);
                      })
                    }
                  >
                    Mirror {original.name} across {name} · linked
                  </Action>
                );
              })}
            {selected.length > 1 &&
              (['x', 'y'] as const).map((axis) => (
                <div key={axis} className='flex flex-wrap gap-1'>
                  {(['min', 'middle', 'max', 'space'] as const).map((how, i) =>
                    how === 'space' && selected.length < 3 ? null : (
                      <Action
                        key={how}
                        run={() => keep(() => arrangeSelection(f, batch(), axis, how))}
                      >
                        {
                          (axis === 'x'
                            ? ['Left', 'Center X', 'Right', 'Space across']
                            : ['Bottom', 'Center Y', 'Top', 'Space down'])[i]
                        }
                      </Action>
                    ),
                  )}
                </div>
              ))}
          </>
        );
      }
      case 'more':
        return (
          <div className='grid grid-cols-2 gap-1'>
            {ready && selected.length === 1 && row.length < 2 && canReferencePatternLine(mark) && (
              <Action run={() => choosePanel('row')}>Add row</Action>
            )}
            {mark.internalSource && !active.source && (
              <Action run={() => keep(() => [{ ...mark, internalSource: undefined }])}>
                Keep as drawing
              </Action>
            )}
            <Action
              active={isolated}
              run={() => {
                setIsolated(!isolated);
                choosePanel();
              }}
            >
              Isolate
            </Action>
            {ready && (
              <Action
                run={() => {
                  setIsolated(false);
                  setTarget(whole);
                  choosePanel('copy');
                }}
              >
                Copy
              </Action>
            )}
            {ready && selected.length === 1 && mark.mode === 'drill' && (
              <Action
                disabled={active.source === mark}
                run={() => choosePanel(active.source ? 'restore' : 'delete')}
              >
                {active.source ? 'Restore' : 'Delete'}
              </Action>
            )}
            <Action
              active={multi}
              run={() => {
                setMulti(!multi);
                setGroup([]);
                choosePanel();
              }}
            >
              Multi
            </Action>
            {ready && mark.mode !== 'drill' && (
              <Action
                run={() => {
                  choosePanel('parallel');
                  setRail(scene.rails.find((r) => r.id === mark.id && r.reference));
                }}
              >
                Parallel
              </Action>
            )}
            {ready && selected.length === 1 && isPath && !mark.stationPair && (
              <Action run={() => choosePanel('transfer')}>Copy across seam</Action>
            )}
            {ready && <Action run={() => choosePanel('move')}>Precision</Action>}
            <Action run={() => start('line', true)}>New pen line</Action>
            <Action run={() => select()}>Deselect</Action>
            <Action run={() => choosePanel('draw')}>Shapes</Action>
          </div>
        );
      case 'move':
        return (
          <>
            <details>
              <summary className='flex min-h-11 cursor-pointer items-center underline'>
                Coordinates
              </summary>
              <PairFields
                labels={['ΔX mm', 'ΔY mm']}
                values={[0, 0]}
                action='Move'
                run={(x, y) =>
                  keep(() => shifted(target, { x: numberOf(x), y: numberOf(y) }), target)
                }
              />
            </details>
            {selected.length === 1 && edge && location && next && (
              <>
                <PairFields
                  labels={['Normal mm']}
                  values={[0]}
                  action='Offset'
                  run={(v) =>
                    keep(() => {
                      if (!segment) throw Error('Choose a nonzero segment.');
                      const d = sub(next, location);
                      return shifted(target, times({ x: -d.y, y: d.x }, numberOf(v) / segment));
                    }, target)
                  }
                />
                <PairFields
                  labels={['Chord mm']}
                  values={[segment]}
                  action='Set length'
                  run={(x) =>
                    keep(() => {
                      const length = numberOf(x);
                      if (length <= 0 || !segment) throw Error('Enter a positive length.');
                      return [
                        shift(
                          f,
                          mark,
                          { kind: 'point', index: (index + 1) % nodes.length },
                          times(sub(next, location), length / segment - 1),
                        ),
                      ];
                    }, target)
                  }
                />
              </>
            )}
            {target.kind === 'whole' && selected.length === 1 && nodes.length > 1 && (
              <details>
                <summary className='flex min-h-11 cursor-pointer items-center underline'>
                  Rotate or mirror
                </summary>
                <PairFields
                  labels={['Angle °']}
                  values={[0]}
                  action='Rotate'
                  run={(v) => keep(() => [transformLine(f, mark, numberOf(v))])}
                />
                <Action run={() => keep(() => [transformLine(f, mark, 0, true)])}>
                  Mirror left / right
                </Action>
              </details>
            )}
          </>
        );
      case 'anchor':
        return (
          <AnchorFields
            chooseOnCanvas={chooseOnCanvas}
            key={mark.id + ':' + index}
            fixture={f}
            items={items}
            mark={mark}
            index={index}
            keep={keep}
            preview={setRef}
          />
        );
      case 'links':
        return (
          <>
            {mark.stationPair && (
              <>
                <span>Synced · pair #{mark.stationPair.slot + 1}</span>
                {marks
                  .filter(
                    (m) =>
                      m.id !== id &&
                      m.stationPair?.group === mark.stationPair!.group &&
                      m.stationPair?.slot === mark.stationPair!.slot,
                  )
                  .map((peer) => (
                    <Action
                      key={peer.id}
                      run={() => {
                        clear();
                        setSnap({ ...snap, id: peer.id, pieceId: peer.pieceId }, 'links');
                        choosePanel('links');
                      }}
                    >
                      Go to {label(peer.pieceId)}
                    </Action>
                  ))}
                <Action run={() => keep(() => unlinkGroup(marks, mark.stationPair!.group))}>
                  Disconnect pair{mark.stationPair.kind === 'placket' ? 's' : ''}
                </Action>
              </>
            )}

            {!!anchors.length && (
              <>
                <span>Anchors</span>
                {anchors.map((b) => {
                  const r = b.reference;
                  return (
                    <Action
                      key={b.index}
                      run={() => {
                        setTarget({ kind: 'point', index: b.index });
                        choosePanel('anchor');
                        setRef(r);
                      }}
                    >
                      P{b.index + 1} ·{' '}
                      {r.kind === 'mark'
                        ? items.find((o) => o.mark.id === r.markId)?.name ?? 'missing'
                        : r.kind === 'internal'
                          ? 'Internal line'
                          : r.role}{' '}
                      · {fmt(b.station.value * (b.station.unit === 'ratio' ? 100 : 1))}
                      {b.station.unit === 'ratio' ? '%' : ' mm'} {b.fromEnd ? 'from B' : 'from A'}
                    </Action>
                  );
                })}
                {!mark.stationPair && (
                  <Action run={() => keep(() => [unbind(f, mark)])}>Release all</Action>
                )}
              </>
            )}
            {!!children.length && (
              <>
                <span>Follows this object · {children.length}</span>
                {objects(items.filter((i) => children.includes(i.mark)))}
              </>
            )}
          </>
        );
      case 'copy':
        return (
          <>
            <p>Drag the selected line to place a copy. Multiple copies repeat the same spacing.</p>
            <Field name='Copies' value={copiesCount} update={setCopiesCount} />
            <details>
              <summary className='flex min-h-11 cursor-pointer items-center underline'>
                Exact spacing
              </summary>
              <PairFields
                labels={['ΔX mm', 'ΔY mm']}
                values={[5, 0]}
                action='Copy'
                run={(x, y) => guard(() => makeCopies({ x: numberOf(x), y: numberOf(y) }, true))}
              />
            </details>
          </>
        );
      case 'restore':
      case 'delete':
        return (
          <>
            <p>{panel === 'restore' ? 'Restore the original geometry?' : 'Remove this drawing?'}</p>
            {!!children.length && (
              <p>{children.length} dependent objects. Release or replace their anchors first.</p>
            )}
            <Action
              main
              disabled={!!children.length}
              run={() =>
                guard(() => {
                  commit(
                    marks.filter((m) => m.id !== id),
                    active.source?.id ?? '',
                  );
                  setIsolated(false);
                })
              }
            >
              {panel === 'restore' ? 'Restore source' : 'Delete drawing'}
            </Action>
          </>
        );
      case 'shape':
        return (
          <>
            <Select
              native
              aria-label='Edit target'
              value={target.kind === 'whole' ? 'whole' : (edge ? 'edge' : 'point') + '-' + index}
              onChange={(e) => {
                const [kind, i] = e.target.value.split('-');
                setTarget(
                  kind === 'whole'
                    ? whole
                    : { kind: kind === 'point' ? 'point' : 'edge', index: Number(i) },
                );
              }}
            >
              <option value='whole'>Whole object</option>
              {nodes.flatMap((_, i) => [
                <option key={'p' + i} value={'point-' + i}>
                  Point {i + 1}
                </option>,
                ...(isPath && (i < nodes.length - 1 || closed(mark))
                  ? [
                      <option key={'e' + i} value={'edge-' + i}>
                        Edge {i + 1}
                      </option>,
                    ]
                  : []),
              ])}
            </Select>
            <Action run={() => zoomSelection.current?.()}>Zoom to {title(target)}</Action>
            {isPath && (
              <Action active={normal} run={() => setNormal(!normal)}>
                Move normal
              </Action>
            )}
            {!isPath && (
              <Action run={() => keep(() => [editablePath(f, mark)])}>Convert to path</Action>
            )}
            {isPath && (
              <>
                {edge && (
                  <PairFields
                    labels={['Split %']}
                    values={[50]}
                    action='Split'
                    run={(v) =>
                      keep(() => [splitEdge(f, mark, index, numberOf(v) / 100)], {
                        kind: 'point',
                        index: index + 1,
                      })
                    }
                  />
                )}
                {(isPoint || target.kind === 'in' || target.kind === 'out') && (
                  <>
                    <div className='grid grid-cols-2 gap-1'>
                      <Action run={() => keep(() => [setCorner(f, mark, index, true)], target)}>
                        Smooth
                      </Action>
                      <Action
                        run={() =>
                          keep(() => [setCorner(f, mark, index, false)], { kind: 'point', index })
                        }
                      >
                        Corner
                      </Action>
                      <Action active={linked} run={() => setLinked(!linked)}>
                        Link handles
                      </Action>
                      <Action run={() => keep(() => [removeNode(mark, index)])}>
                        Delete point
                      </Action>
                    </div>
                  </>
                )}
                {target.kind === 'whole' && (
                  <Action
                    disabled={nodes.length < 3 || !!mark.guideline || !!children.length}
                    run={() =>
                      keep(() => {
                        const m = editablePath(f, mark);
                        return [
                          { ...m, mode: closed(m) ? 'line' : 'polygon', beginsOnEdge: undefined },
                        ];
                      })
                    }
                  >
                    {closed(mark) ? 'Open path' : 'Close path'}
                  </Action>
                )}
              </>
            )}
            <Action run={() => choosePanel('move')}>Precision</Action>
            {active.source ? (
              <Action disabled={active.source === mark} run={() => choosePanel('restore')}>
                Restore source
              </Action>
            ) : (
              <Action run={() => choosePanel('delete')}>Delete drawing</Action>
            )}
          </>
        );
    }
  }
  const inline = panel === 'parallel' || panel === 'distance';
  const caption =
    panel === 'pick'
      ? 'Choose object · ' + picks.length
      : panel === 'objects'
        ? 'Objects · ' + items.length
        : panel === 'move'
          ? 'Precision'
          : panel === 'shape'
            ? 'Edit points'
            : panel === 'anchor'
              ? 'Attach to a line'
              : panel === 'draw'
                ? 'Draw'
                : panel;
  return createPortal(
    <div
      data-internal-editor=''
      data-studio={studio ? '' : undefined}
      data-drawing-mode={
        tools ? 'construct' : shaping ? 'shape' : drawing ? 'draw' : panel ?? 'idle'
      }
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      ref={dialog}
      tabIndex={-1}
      role='group'
      aria-label='Pattern tools'
      className='absolute inset-0 z-30 m-0 flex flex-col overflow-hidden text-small text-textColor'
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          esc();
          return;
        }
        if (shaping && e.key === 'Enter') {
          e.preventDefault();
          return;
        }
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
        if ((e.metaKey || e.ctrlKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
          e.preventDefault();
          travel(e.shiftKey || e.key.toLowerCase() === 'y');
          return;
        }
        if (
          !panel &&
          !shaping &&
          !drawing &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          e.key.toLowerCase() === 'p'
        ) {
          e.preventDefault();
          start('line', true);
          return;
        }
        if (drawing && ['Delete', 'Backspace'].includes(e.key)) {
          e.preventDefault();
          travel(false);
          return;
        }
        if (drawing && e.key === 'Enter') {
          e.preventDefault();
          draw({ x: 0, y: 0 }, true);
          return;
        }
        if (
          !ready ||
          shaping ||
          panel ||
          !['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)
        )
          return;
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1;
        move(
          target,
          {
            x: e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0,
            y: e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0,
          },
          true,
        );
      }}
    >
      <DeskHeader
        lines
        leave={leave}
        busy={!!(preview || shaping || drawing || studio || tools || panel)}
        piece={
          <Select
            native
            className='min-w-0 max-w-48 flex-1'
            aria-label='Active piece'
            disabled={shaping || !!drawing || !!studio || tools}
            value={pieceId}
            onChange={(e) => {
              clear();
              setSnap({ darts: snap.darts, marks, pieceId: e.target.value });
              setFilter('all');
            }}
          >
            {source.pieces.map((p) => (
              <option key={p.pieceId} value={p.pieceId}>
                {label(p.pieceId)}
              </option>
            ))}
          </Select>
        }
        undo={
          (
            shaping
              ? hand.hasTrial
              : !tools &&
                (drawing
                  ? !!drawing.points.length
                  : past.length > 0 || !!(studio && rowHistory & 1))
          )
            ? () => travel(false)
            : undefined
        }
        redo={
          !shaping &&
          !drawing &&
          !tools &&
          (future.length > 0 || !!(studio && rowHistory & 2)) &&
          !(studio && rowHistory === 1)
            ? () => travel(true)
            : undefined
        }
        canApply={
          !!past.length &&
          !shaping &&
          !drawing &&
          !preview &&
          !studio &&
          !tools &&
          panel !== 'discard'
        }
        apply={() => guard(apply)}
      />
      {tools ? (
        <InternalTools
          launch={desk.construction}
          changed={!!past.length}
          resize={sync}
          edgeStart={edgeStart}
          inspectRecipe={panel === 'recipe'}
          f={f}
          catalog={catalog}
          marks={marks}
          pieceId={pieceId}
          darts={snap.darts}
          initial={mark}
          label={label}
          error={error}
          clear={() => setError('')}
          close={() => choosePanel()}
          save={(next, ds, pickId) =>
            guard(() => {
              commit(next, pickId ?? '', whole, ds);
              setGroup([]);
              setIsolated(false);
              setMulti(false);
            })
          }
          placket={
            row.length > 1 && mark
              ? () => openRow(mark)
              : placket
                ? () => openRow(placket.line)
                : undefined
          }
        />
      ) : studio ? (
        <RowStudio
          key={studio.id}
          picked={pickedDrill}
          alternatives={alternatives}
          travel={rowTravel}
          historyChanged={setRowHistory}
          f={f}
          track={{ line: studio, row, reverse }}
          mate={mate ? { ...mate, reverse: mate.reverse !== reverse } : undefined}
          label={label}
          save={(build) => keep(build)}
          go={openRow}
          close={() => choosePanel()}
          clearError={() => setError('')}
          error={error}
        />
      ) : (
        <>
          <div className='internal-stage relative flex min-h-0 flex-1'>
            <div className='internal-grid relative min-h-0 min-w-0 flex-1'>
              {((panel && panel !== 'parallel') || shaping) && <DeskNavigation />}
              {desk.unsaved && (
                <div role='alert' className='absolute left-2 top-16 bg-bgColor p-2'>
                  Draft in memory only. Keep this tab open.
                </div>
              )}
              <InternalCanvas
                sketch={
                  drawing?.sketch
                    ? (raw, u) => sketch(raw, Math.min(1.25, Math.max(0.15, u * 1.25)))
                    : undefined
                }
                refine={
                  drawing?.pen &&
                  !drawing.raw &&
                  drawing.points.length > (drawing.extend?.mark.points.length ?? 1)
                    ? () => refine(true)
                    : undefined
                }
                nodeSet={
                  panel === 'nodes'
                    ? {
                        keys: nodeKeys,
                        toggle: (key) =>
                          setNodeKeys((a) =>
                            a.includes(key) ? a.filter((k) => k !== key) : [...a, key],
                          ),
                      }
                    : undefined
                }
                lasso={lasso}
                pivot={center}
                pickPivot={
                  pickingPivot && center
                    ? (p) => {
                        setPivot(p);
                        setPickingPivot(false);
                      }
                    : undefined
                }
                boxSelect={
                  multi && !panel && !shaping && !drawing
                    ? (keys) => {
                        const all = keys.length
                          ? [...new Set([...selected.map((o) => o.mark.id), ...keys])]
                          : [];
                        setSnap({ ...snap, id: all[0] });
                        setGroup(all.slice(1));
                        setTarget(whole);
                        setMoved(undefined);
                        setError('');
                      }
                    : undefined
                }
                outer={
                  !panel && !multi && !shaping && !drawing && !preview && !isolated
                    ? (at) => guard(() => desk.switchTo(pieceId, id, false, at))
                    : undefined
                }
                hand={hand.canvas}
                normal={normal && selected.length === 1}
                related={children.map((o) => o.id)}
                splitAt={
                  !shaping && !multi && selected.length <= 1 && (!panel || panel === 'shape')
                    ? (m, pt) =>
                        guard(() => {
                          const split = splitNear(f, m, pt);
                          commit(put(marks, split.mark), split.mark.id, {
                            kind: 'point',
                            index: split.index,
                          });
                          setGroup([]);
                        })
                    : undefined
                }
                editDimension={
                  mark && !panel && !multi && selected.length === 1
                    ? (kind) =>
                        guard(() => {
                          if (kind === 'recipe') choosePanel('recipe');
                          else if (kind === 'anchor') {
                            choosePanel('anchor');
                            setTarget({ kind: 'point', index: anchors[0]!.index });
                            setRef(anchors[0]!.reference);
                          } else if (kind === 'length') choosePanel('length');
                          else choosePanel('move');
                        })
                    : undefined
                }
                overlays={dartGuides(f, snap.darts, pieceId)}
                allowGrab={!panel && !multi && !group.length && !isolated}
                sweep={
                  panel === 'parallel'
                    ? (r, d, other) => {
                        setRail(r);
                        setGap(fmt(d));
                        setFlip(other);
                        setError('');
                      }
                    : undefined
                }
                scene={scene}
                tracks={tracks}
                placket={placket?.line.id}
                inspectPlacket={
                  !shaping && !panel && placket ? () => openRow(placket.line) : undefined
                }
                snapping={snapping}
                pointMode={direct || panel === 'shape' || target.kind !== 'whole'}
                chooseRail={panel === 'anchor' || panel === 'parallel' ? chooseRail : undefined}
                omit={omit}
                proposed={proposal}
                zoomSelection={zoomSelection}
                key={[pieceId, gestureKey].join('/')}
                fixture={shown}
                piece={piece}
                items={live}
                active={current}
                group={group}
                target={target}
                isolated={isolated}
                copying={panel === 'copy'}
                pick={pick}
                pen={drawing?.pen}
                drawing={drawing?.points}
                draw={draw}
                move={move}
                trace={trace}
                reference={
                  panel === 'length' && mark
                    ? markPath(shown, mark)
                    : panel === 'parallel'
                      ? rail?.points
                      : panel === 'row' && mark
                        ? markPath(shown, mark)
                        : highlight
                }
                cancel={() => setPreview(undefined)}
              />
            </div>
            {panel && !inline && (
              <aside
                key={panel}
                data-internal-panel={panel}
                className='overflow-auto overscroll-contain border-borderColor bg-bgColor'
              >
                <div className='sticky top-0 flex items-center justify-between border-b border-borderColor bg-bgColor px-2 py-1'>
                  <span className='uppercase'>{caption}</span>
                  <Action label='Close panel' run={() => choosePanel()}>
                    ×
                  </Action>
                </div>
                <div className='internal-options min-w-0 gap-2 p-2'>{menu()}</div>
              </aside>
            )}
          </div>
          {error && (
            <div
              role='alert'
              className={
                drawing
                  ? 'absolute inset-x-0 top-14 pointer-events-none bg-bgColor px-2 py-1 text-error'
                  : 'shrink-0 border-t border-borderColor px-2 py-1 text-error'
              }
            >
              {error}
            </div>
          )}
          {!shaping && (!panel || panel === 'parallel') && (
            <DeskTools
              internal
              locked={!!drawing?.points.length || refining}
              run={(next) => {
                if (drawing) setDrawing(undefined);
                if (panel === 'parallel') choosePanel();
                tool(next);
              }}
              count={multi ? selected.length : 0}
              active={
                panel === 'parallel'
                  ? 'offset'
                  : drawing?.raw || drawing?.sketch
                    ? 'trace'
                    : drawing?.pen
                      ? 'pen'
                      : multi
                        ? 'multi'
                        : direct
                          ? 'direct'
                          : 'select'
              }
            />
          )}
          {hand.bar ?? (
            <footer className='shrink-0 border-t border-borderColor bg-bgColor'>
              <div
                aria-live='polite'
                className='flex items-center justify-between gap-2 px-2 py-1 text-labelColor'
              >
                <span className='min-w-0 truncate'>
                  {multi && !panel
                    ? (lasso ? 'Lasso · cross to add · ' : '→ Inside · ← Crossing · ') +
                      selected.length
                    : drawing?.sketch
                      ? 'Drag to draw · lift to preview'
                      : drawing?.raw
                        ? 'Freehand · ' + drawing.points.length + ' nodes'
                        : drawing?.extend
                          ? 'Continue from endpoint'
                          : panel === 'parallel'
                            ? rail
                              ? proposal
                                ? rail.label + ' · offset in mm'
                                : 'Try a smaller offset in mm'
                              : 'Drag from an edge · offset in mm'
                            : panel === 'distance'
                              ? 'Move along drag direction · mm'
                              : drawing
                                ? drawing.pen
                                  ? drawing.points.length >= 3
                                    ? 'Tap start to close or Finish for an open line'
                                    : 'Pen · tap for a corner, drag for a curve'
                                  : drawing.mode +
                                    ' · ' +
                                    (drawing.points.length
                                      ? 'place next point'
                                      : 'touch and slide to place') +
                                    ' · ' +
                                    drawing.points.length
                                : active && mark
                                  ? (isolated ? 'Isolated · ' : multi ? 'Multi · ' : '') +
                                    (active.source
                                      ? mark.mode === 'drill'
                                        ? 'Drill'
                                        : closed(mark)
                                          ? 'Shape'
                                          : 'Internal line'
                                      : active.mark.mode === 'drill'
                                        ? 'Mark'
                                        : closed(active.mark)
                                          ? 'Closed shape'
                                          : active.mark.mode === 'curve'
                                            ? 'Curve'
                                            : 'Line') +
                                    ' · ' +
                                    (mark.stationPair
                                      ? 'Synced · ' +
                                        fmt(
                                          (current?.mark ?? mark).pointBindings![0]!.station.value,
                                        ) +
                                        ' mm'
                                      : active.lock ??
                                        (selected.length > 1
                                          ? selected.length + ' objects'
                                          : (target.kind === 'whole'
                                              ? ready
                                                ? 'Drag to move'
                                                : ''
                                              : title(target)) +
                                            (len(shown, current?.mark ?? mark)
                                              ? ' · ' +
                                                fmt(len(shown, current?.mark ?? mark)!) +
                                                ' mm'
                                              : '')))
                                  : panel === 'trace'
                                    ? 'Tap the line to copy'
                                    : 'Drag a line or start drawing'}
                </span>
                <span className='shrink-0'>
                  {past.length
                    ? past.length + (past.length === 1 ? ' edit' : ' edits')
                    : items.length + ' objects'}
                </span>
              </div>
              <div className='internal-commands flex flex-wrap items-center gap-1 px-2 pb-1'>
                {inline ? (
                  <div
                    className='internal-inline flex w-full max-w-md items-center gap-1'
                    key={panel}
                  >
                    <Action label='Close panel' run={() => choosePanel()}>
                      Cancel
                    </Action>
                    {menu()}
                  </div>
                ) : drawing && refining ? (
                  <>
                    <Action run={() => refine(false)}>Cancel</Action>
                    <PairFields
                      labels={['Segment mm']}
                      values={[dist(drawing.points.at(-1)!, drawing.points.at(-2)!)]}
                      action='Set distance'
                      run={(value) =>
                        guard(() => {
                          const mm = numberOf(value);
                          if (!(mm > 0)) throw Error('Enter a positive distance.');
                          const points = drawing.points.slice(),
                            a = points.at(-2)!,
                            b = points.at(-1)!;
                          points[points.length - 1] = plus(a, times(sub(b, a), mm / dist(a, b)));
                          setDrawing({ ...drawing, points });
                          refine(false);
                        })
                      }
                    />
                  </>
                ) : drawing ? (
                  <>
                    <Action
                      run={() => {
                        setDrawing(undefined);
                        setError('');
                      }}
                    >
                      Cancel
                    </Action>
                    {drawing.raw && (
                      <Action
                        run={() =>
                          sketch(
                            drawing.raw!,
                            drawing.tolerance! >= 3 ? 0.25 : Math.min(3, drawing.tolerance! * 2),
                          )
                        }
                      >
                        Smooth {fmt(drawing.tolerance!)} mm
                      </Action>
                    )}
                    {drawing.extend && <Action run={() => start('line', true)}>New line</Action>}
                    {drawing.pen && drawing.pen.at(-1)?.outgoing && (
                      <Action
                        run={() =>
                          setDrawing({
                            ...drawing,
                            pen: [
                              ...drawing.pen!.slice(0, -1),
                              { incoming: drawing.pen!.at(-1)?.incoming },
                            ],
                          })
                        }
                      >
                        Corner
                      </Action>
                    )}
                    {drawing.pen && drawing.points.length >= 3 && (
                      <Action run={() => draw(drawing.points[0]!, true, undefined, true)}>
                        Close shape
                      </Action>
                    )}
                    <Action
                      main
                      disabled={
                        drawing.points.length <
                        (drawing.extend
                          ? drawing.extend.mark.points.length + 1
                          : drawing.mode === 'polygon'
                            ? 3
                            : 2)
                      }
                      run={() => draw({ x: 0, y: 0 }, true)}
                    >
                      Finish
                    </Action>
                  </>
                ) : (
                  <>
                    {multi && (
                      <Action active={lasso} run={() => setLasso(!lasso)}>
                        Lasso
                      </Action>
                    )}
                    {mark?.linkedMirror && (
                      <>
                        <Action run={() => select(mark.linkedMirror!.sourceId)}>Edit source</Action>
                        <Action
                          run={() =>
                            keep(() => {
                              const points = lineControls(f, mark);
                              if (points.length > 256)
                                throw Error('Too many points to release this path.');
                              return [{ ...newLine(piece, points, mark.mode), id: mark.id }];
                            })
                          }
                        >
                          Release mirror
                        </Action>
                      </>
                    )}
                    {ready && selected.length === 1 && closed(mark) && (
                      <Action
                        run={() => {
                          setPartName(
                            (mark.internalRecipe?.kind === 'pocket' ? 'Pocket' : active.name) +
                              ' · ' +
                              (labels.get(pieceId) ?? pieceId),
                          );
                          choosePanel('extract');
                        }}
                      >
                        Extract piece
                      </Action>
                    )}
                    {ready &&
                      selected.every(
                        (o) =>
                          !o.lock &&
                          !o.mark.internalRecipe &&
                          !o.mark.stationPair &&
                          canReferencePatternLine(o.mark),
                      ) &&
                      ((selected.length === 2 && selected.some((o) => !closed(o.mark))) ||
                        (selected.length === 1 && (isPoint || edge))) && (
                        <Action active={panel === 'geometry'} run={() => choosePanel('geometry')}>
                          {selected.length === 2
                            ? 'Trim / Join'
                            : edge
                              ? 'Divide edge'
                              : 'Corner / Split'}
                        </Action>
                      )}
                    {ready && selected.length > 0 && (
                      <>
                        {(selected.length > 1 || grouped) && (
                          <Action
                            run={() =>
                              guard(() => {
                                const selectionGroup = grouped ? undefined : uuid();
                                const batch = movable(selected).map((m) => ({
                                  ...m,
                                  selectionGroup,
                                }));
                                commit(put(marks, ...batch));
                                setGroup([]);
                                setMulti(false);
                              })
                            }
                          >
                            {grouped ? 'Ungroup' : 'Group'}
                          </Action>
                        )}
                        {(selected.length > 1 || target.kind === 'whole') && (
                          <Action
                            active={panel === 'arrange'}
                            run={() => choosePanel(panel === 'arrange' ? undefined : 'arrange')}
                          >
                            Transform
                          </Action>
                        )}
                        {selected.length > 1 &&
                          selected.every(
                            (o) =>
                              !o.lock &&
                              !o.mark.internalRecipe &&
                              !o.mark.stationPair &&
                              !['ellipse', 'rectangle'].includes(o.mark.mode),
                          ) && <Action run={() => choosePanel('nodes')}>Move points</Action>}
                        {selected.length > 1 && (
                          <Action run={() => choosePanel('copy')}>Copy</Action>
                        )}
                      </>
                    )}
                    <Action
                      active={panel === 'objects'}
                      run={() => choosePanel(panel === 'objects' ? undefined : 'objects')}
                    >
                      Objects
                    </Action>
                    {!active && (
                      <>
                        <Action
                          label='Trace'
                          active={panel === 'trace'}
                          run={() => choosePanel('trace')}
                        >
                          Copy path
                        </Action>
                        <Action
                          active={panel === 'draw'}
                          label='Draw'
                          run={() => choosePanel('draw')}
                        >
                          Shapes
                        </Action>
                      </>
                    )}
                    {active && mark && (
                      <>
                        {moved && (
                          <Action label='Refine distance' run={() => choosePanel('distance')}>
                            {fmt(moved.mm)} mm
                          </Action>
                        )}
                        {ready && selected.length === 1 && mark.mode !== 'drill' && (
                          <Action
                            active={panel === 'shape'}
                            label='Shape'
                            run={() => choosePanel('shape')}
                          >
                            Edit points
                          </Action>
                        )}
                        {owner && (
                          <Action run={() => openRow(owner.line, mark.id)}>
                            Row ({owner.row.length})
                          </Action>
                        )}
                        {ready && selected.length === 1 && row.length > 1 && (
                          <Action run={() => openRow(mark)}>
                            {row.length > 1 ? 'Row (' + row.length + ')' : 'Add row'}
                          </Action>
                        )}
                        {ready && selected.length === 1 && canLinkPatternMark(mark) && (
                          <Action
                            active={panel === 'anchor'}
                            run={() => {
                              choosePanel('anchor');
                              setRef(anchors.find((b) => b.index === index)?.reference);
                            }}
                          >
                            Anchor
                          </Action>
                        )}
                        {!!(children.length || anchors.length) && (
                          <Action run={() => choosePanel('links')}>
                            Links ({children.length + anchors.length})
                          </Action>
                        )}
                        <Action
                          active={panel === 'more'}
                          run={() => choosePanel(panel === 'more' ? undefined : 'more')}
                        >
                          More
                        </Action>
                      </>
                    )}
                  </>
                )}
              </div>
            </footer>
          )}
        </>
      )}
    </div>,
    canvas,
  );
}

import { inSelection } from './desk-selection';
import { createPortal } from 'react-dom';
import { claimContact, useSurface } from './desk-surface';
import { normalDelta } from './contour-geometry';
import type { HandCanvas } from './internal-hand';
import { DetailView } from './contour-controls';
import {
  useImperativeHandle,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { bboxOf, dist, distanceToPolyline, pathOf, pointAt, project } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { markPath, internalCurveSamplesPerSegment, type PatternMark } from './pattern-marks';
import { CadTablePieceFeatureMarks } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import { shownPrecisionCut } from './precision-pattern-preview';
import { closed, handles, lineControls, sub, type Piece, type Target } from './internal-geometry';
import {
  nearestRail,
  snapAt,
  alignKnots,
  draggedOffset,
  insetPath,
  snapMove,
  type SnapScene,
  type Rail,
  type Snap,
} from './internal-snap';
import type { rowsOnPiece } from './internal-spacing';
import { penStroke, type PenGrip } from './internal-pen';
import { dependants, type Item } from './internal-model';

export const attr = (points: readonly Point[]) => points.map((p) => p.x + ',' + -p.y).join(' ');
const ink = 'var(--color-textColor)',
  blue = 'var(--color-highlightColor)',
  grey = 'var(--color-labelColor)';
const position = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
type Camera = { x: number; y: number; k: number };
export type Overlay = {
  edit?: () => void;
  points: readonly Point[];
  label?: string;
  muted?: boolean;
};
type Props = {
  nodeSet?: { keys: string[]; toggle: (key: string) => void };
  lasso?: boolean;
  pivot?: Point;
  pickPivot?: (p: Point) => void;
  boxSelect?: (ids: string[]) => void;
  outer?: (point: Point) => void;
  sketch?: (points: Point[], unit: number) => void;
  refine?: () => void;
  hand?: HandCanvas;
  splitAt?: (m: PatternMark, pt: Point) => void;
  normal?: boolean;
  related?: string[];
  editDimension?: (kind: 'recipe' | 'anchor' | 'length' | 'move') => void;
  overlays?: Overlay[];
  scene: SnapScene;
  tracks: ReturnType<typeof rowsOnPiece>;
  placket?: string;
  inspectPlacket?: () => void;
  snapping: boolean;
  pointMode: boolean;
  sweep?: (line: Rail, mm: number, other: boolean) => void;
  allowGrab: boolean;
  copying: boolean;
  chooseRail?: (r?: Rail) => void;
  proposed?: readonly Point[];
  omit: Set<string>;
  zoomSelection: Ref<() => void>;
  fixture: ShirtFixture;
  piece: Piece;
  items: Item[];
  active?: Item;
  target: Target;
  isolated: boolean;
  group: string[];
  drawing?: Point[];
  pen?: PenGrip[];
  trace?: readonly Point[];
  reference?: readonly Point[];
  measureOrigin?: boolean;
  pick: (ids: string[], target: Target, add: boolean) => void;
  draw: (at: Point, finish?: boolean, tangent?: Point, close?: boolean) => void;
  move: (target: Target, delta: Point, done: boolean, grab?: string) => void;
  cancel: () => void;
};
type Gesture = {
  nodeKey?: string;
  box?: boolean;
  lasso?: Point[];
  stroke?: Point[];
  hand?: boolean;
  axis?: [Point, Point];
  start: Point;
  penAt?: Point;
  close?: boolean;
  rail?: Rail;
  grab?: string;
  excluded?: Set<string>;
  anchors: Point[];
  target?: Target;
  ids: string[];
  pan: boolean;
  add: boolean;
  moved: boolean;
};
const whole: Target = { kind: 'whole' };
function pointTarget(m: PatternMark, i: number): Target {
  return m.mode === 'drill' ? whole : { kind: 'point', index: i };
}
export function InternalCanvas({
  nodeSet,
  lasso,
  pivot,
  pickPivot,
  boxSelect,
  outer,
  sketch,
  refine,
  hand,
  normal,
  related = [],
  splitAt,
  editDimension,
  overlays,
  scene,
  tracks,
  placket,
  inspectPlacket,
  snapping,
  pointMode,
  sweep,
  allowGrab,
  copying,
  chooseRail,
  proposed,
  omit,
  zoomSelection,
  fixture,
  piece,
  items,
  active,
  target,
  isolated,
  group,
  drawing,
  pen,
  trace,
  reference,
  measureOrigin,
  pick,
  draw,
  move,
  cancel,
}: Props) {
  const svg = useRef<SVGGElement>(null);
  const touches = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | undefined>(undefined);
  const surface = useSurface();
  const {
    layer,
    center,
    w,
    h,
    base: scale,
    pan: zoom,
    setView,
    cancel: interrupt,
    inspect: inspectCut,
  } = surface;
  const cam = { x: center.x, y: -center.y, k: center.zoom };
  const setCamera = (p: Camera) => setView({ x: p.x, y: -p.y, zoom: p.k });
  const [lens, setLens] = useState<Point>();
  const lastTap = useRef<{ id: string; time: number; at: Point } | undefined>(undefined);
  const [penDrag, setPenDrag] = useState<Point>();
  const [hint, setHint] = useState<{ at: Point; snap?: Snap; text: string }>();
  const [boxRange, setBoxRange] = useState<Point[]>();
  const [stroke, setStroke] = useState<Point[]>();
  const [swept, setSwept] = useState<ReturnType<typeof draggedOffset>>();
  if (swept) proposed = insetPath(swept.rail, swept.mm, swept.other);
  const [hover, setHover] = useState<string>();
  const cut = shownPrecisionCut(fixture, piece);
  const features = shirtConstructionFeatures(fixture, piece.pieceId);
  const stitch = shirtStitchingContour(fixture, piece.pieceId);
  const holes =
    fixture.tableProjection.pieces
      .find((p) => p.pieceId === piece.pieceId)
      ?.contours.filter((c) => c.role === 'hole')
      .map((c) => c.vertices.map((v) => v.pointMm)) ?? [];
  useLayoutEffect(() => {
    // A matched construction may temporarily show the opposite piece.
    if (layer.ownerSVGElement?.dataset.deskPiece === piece.pieceId) return;
    inspectCut(cut);
    return () => inspectCut();
  }, [piece.pieceId, layer, inspectCut]);
  const u = scale / cam.k;
  const objects = items
    .filter((i) => !isolated || i === active || group.includes(i.mark.id))
    .map((i) => ({ ...i, path: markPath(fixture, i.mark) }))
    .filter((o) => o.path.length);
  const mark = active?.mark;
  const handlesByLine = nodeSet
    ? objects.flatMap((o) =>
        !o.lock && (o.mark.id === mark?.id || group.includes(o.mark.id))
          ? lineControls(fixture, o.mark).map((at, index) => ({ at, key: o.mark.id + ':' + index }))
          : [],
      )
    : [];
  const nodes = mark ? lineControls(fixture, mark) : [];
  const editable = mark && !hand && !active?.lock && !drawing && !chooseRail;
  const idx = target.kind === 'whole' ? -1 : target.index;
  const grips =
    editable &&
    idx >= 0 &&
    ['point', 'in', 'out'].includes(target.kind) &&
    ['polygon', 'curve', 'line'].includes(mark.mode)
      ? handles(fixture, mark, idx)
      : [];
  const point = (p: Point) => {
    const screen = svg.current!.getScreenCTM();
    if (screen) {
      const q = new DOMPoint(p.x, p.y).matrixTransform(screen.inverse());
      return { x: q.x, y: -q.y };
    }
    return { x: cam.x, y: cam.y };
  };
  function stop() {
    hand?.abort();
    setLens(undefined);
    lastTap.current = undefined;
    setHint(undefined);
    setSwept(undefined);
    setBoxRange(undefined);
    setStroke(undefined);
    setPenDrag(undefined);
    setHover(undefined);
    touches.current.clear();
    gesture.current = undefined;
    cancel();
  }
  const reset = useRef(stop);
  reset.current = stop;
  useLayoutEffect(() => {
    const clear = () => reset.current();
    interrupt.current = clear;
    window.addEventListener('blur', clear);
    return () => {
      interrupt.current = undefined;
      window.removeEventListener('blur', clear);
    };
  }, [interrupt]);
  useLayoutEffect(() => {
    if (touches.current.size) reset.current();
  }, [w, h]);
  function hit(q: Point, r: number) {
    if (editable) {
      const grip = grips.find((g) => dist(g.end, q) <= r && dist(g.end, q) < dist(q, g.at));
      if (grip) return { kind: grip.kind, index: grip.index } as Target;
      let closest = -1,
        d = r;
      nodes.forEach((v, i) => {
        if (!visible.has(i) || (!pointMode && nodes.length > 1 && dist(q, v) > Math.min(r, 10 * u)))
          return;
        const a = dist(q, v);
        if (a < d) {
          d = a;
          closest = i;
        }
      });
      if (closest >= 0) return pointTarget(mark, closest);
      if (pointMode && ['line', 'curve', 'polygon'].includes(mark.mode)) {
        const path = markPath(fixture, mark);
        let start = 0;
        for (let i = 0; i < nodes.length - (closed(mark) ? 0 : 1); i++) {
          const end =
            start +
            (mark.mode === 'curve' ||
            mark.tangentFractions?.[i] ||
            (mark.incomingTangentFractions ?? mark.tangentFractions)?.[(i + 1) % nodes.length]
              ? internalCurveSamplesPerSegment
              : 1);
          const a = distanceToPolyline(q, path.slice(start, end + 1), false);
          if (a < d) {
            d = a;
            closest = i;
          }
          start = end;
        }
        if (closest >= 0) return { kind: 'edge', index: closest } as Target;
      }
    }
    return whole;
  }
  const snapRadius = (e: PointerEvent) => Math.min((e.pointerType === 'touch' ? 14 : 8) * u, 15);
  function direction(e: PointerEvent, v: Point) {
    if (!e.shiftKey) return v;
    const angle = (Math.round((Math.atan2(v.y, v.x) * 4) / Math.PI) * Math.PI) / 4;
    return { x: Math.cos(angle) * Math.hypot(v.x, v.y), y: Math.sin(angle) * Math.hypot(v.x, v.y) };
  }
  function placement(e: PointerEvent, at: Point) {
    const from = drawing?.at(-1);
    if (pen && drawing && from && !e.altKey) {
      const first = drawing[0]!;
      const near = (e.pointerType === 'touch' ? 15 : 9) * u;
      if (drawing.length >= 3 && dist(first, at) < Math.min(near, dist(from, at)))
        return { at: first, text: 'Close shape', snap: undefined };
      if (dist(from, at) < near)
        return {
          at: from,
          text: pen.at(-1)?.outgoing ? 'Corner' : drawing.length >= 2 ? 'Finish' : 'Drag to curve',
          snap: undefined,
        };
      if (e.shiftKey) {
        const v = direction(e, sub(at, from));
        return {
          at: { x: from.x + v.x, y: from.y + v.y },
          text: Math.hypot(v.x, v.y).toFixed(1) + ' mm',
          snap: undefined,
        };
      }
    }
    const radius = snapRadius(e);
    const snap =
      snapping && !e.altKey
        ? alignKnots(drawing ?? [], at, radius, snapAt(scene, at, radius, from))
        : undefined;
    const q = snap?.at ?? at;
    return {
      at: q,
      snap,
      text: [snap?.label, from ? dist(from, q).toFixed(1) + ' mm' : undefined]
        .filter(Boolean)
        .join(' · '),
    };
  }
  function offset(e: PointerEvent, g: Gesture, done: boolean) {
    const q = point(position(e));
    let raw = sub(q, point(g.start));
    if (g.axis) raw = normalDelta(g.axis[0], g.axis[1], raw);
    const { delta, snap } =
      !g.axis && snapping && !e.altKey
        ? snapMove(scene, g.anchors, raw, snapRadius(e), g.excluded ?? omit)
        : { delta: raw, snap: undefined };
    if (!done)
      setHint({
        at: snap?.at ?? q,
        snap,
        text: [g.axis ? 'Normal' : snap?.label, Math.hypot(delta.x, delta.y).toFixed(1) + ' mm']
          .filter(Boolean)
          .join(' · '),
      });
    move(g.target!, delta, done, g.grab);
  }
  function inspect(q: Point, r: number) {
    const nearest = nearestRail(
      scene.rails.filter((l) => !l.id || !isolated || l.id === mark?.id),
      q,
      r,
    );
    const spot = scene.spots.find(
      (s) => s.id && s.label === 'Mark' && dist(s.at, q) < r && (!isolated || s.id === mark?.id),
    );
    const track = tracks.find(
      (t) => t.row.some((m) => m.mark.id === spot?.id) || t.line.id === nearest?.id,
    );
    setHover(spot?.id ?? nearest?.id);
    if (track) {
      const holes = fixture.panelLayout?.buttonRow?.hole === piece.pieceId;
      const title = placket === track.line.id ? (holes ? 'Buttonhole' : 'Button') : 'Mark';
      const pts = markPath(fixture, track.line),
        reverse = pts[0]!.y < pts.at(-1)!.y;
      const row = reverse ? [...track.row].reverse() : track.row;
      const i = row.findIndex((m) => m.mark.id === spot?.id);
      const gap = (j: number) => Math.abs(row[j + 1]!.mm - row[j]!.mm).toFixed(1);
      const step = gap(0);
      const uniform = row.slice(1).every((_, j) => gap(j) === step);
      const text =
        i >= 0
          ? title +
            ' ' +
            (i + 1) +
            '/' +
            row.length +
            ' · ' +
            (i === 0 ? gap(0) : gap(i - 1)) +
            ' mm ' +
            (i === 0 ? 'to next' : 'from prev')
          : row.length +
            ' ' +
            title.toLowerCase() +
            's · ' +
            (uniform ? step + ' mm pitch' : 'mixed spacing');
      setHint({ at: spot?.at ?? q, text, snap: { at: q, distance: 0, guide: pts, label: title } });
      return;
    }
    const p = nearest && pathOf(nearest.points, !!nearest.loop);
    if (spot) {
      setHint({ at: spot.at, text: 'Drill mark' });
      return;
    }
    if (!nearest || !p) {
      setHint(undefined);
      return;
    }
    const at = pointAt(p, project(p, q).s);
    setHint({
      at,
      text:
        (items.find((o) => o.mark.id === nearest.id)?.mark.internalRecipe?.kind ?? nearest.label) +
        ' · ' +
        project(p, q).s.toFixed(1) +
        ' / ' +
        p.total.toFixed(1) +
        ' mm',
      snap: { at, label: nearest.label, guide: nearest.points, distance: 0 },
    });
  }
  useLayoutEffect(() => {
    if (!mark || !editable) return;
    const contact = claimContact(surface, svg.current);
    if (!contact) return;
    const { client, event } = contact;
    const q = point(client);
    const t = pointMode ? hit(q, (event.pointerType === 'touch' ? 17 : 9) * u) : whole;
    touches.current.set(event.pointerId, client);
    gesture.current = {
      start: client,
      ids: [mark.id],
      anchors: t.kind === 'point' ? [nodes[t.index]!] : [q],
      target: t,
      pan: false,
      add: false,
      moved: false,
    };
  }, [layer]);
  function down(e: PointerEvent<SVGGElement>) {
    if (e.button !== 0 && e.button !== 1) return;
    const fingers = touches.current,
      p = position(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, p);
    const q = point(p),
      r = (e.pointerType === 'touch' ? 17 : 9) * u;
    if (hand) {
      const captured = e.button === 0 && hand.start(q, r, u, snapping && !e.altKey);
      setHint(undefined);
      gesture.current = {
        start: p,
        hand: captured,
        pan: !captured,
        anchors: [],
        ids: [],
        add: false,
        moved: false,
      };
      return;
    }
    if (nodeSet) {
      const closest = handlesByLine
        .map((o) => ({ ...o, d: dist(o.at, q) }))
        .filter((o) => o.d <= r)
        .sort((a, b) => a.d - b.d)[0];
      const move = !!closest && nodeSet.keys.includes(closest.key) && e.button === 0;
      gesture.current = {
        start: p,
        nodeKey: closest?.key,
        anchors: closest ? [closest.at] : [],
        ids: [],
        pan: !move,
        target: move ? whole : undefined,
        moved: false,
        add: false,
      };
      return;
    }
    const hits = objects
      .map((o) => ({
        id: o.mark.id,
        d: o.path.length === 1 ? dist(q, o.path[0]!) : distanceToPolyline(q, o.path, false),
      }))
      .filter((i) => i.d <= r)
      .sort((a, b) => a.d - b.d)
      // Keep coincident paths individually accessible without returning every
      // feature inside the finger radius on a zoomed-out small piece.
      .filter((hit, _, hits) => hit.d <= hits[0]!.d + 4 * u);
    const ids = hits.map((i) => i.id);
    const placed = drawing && e.button === 0 ? placement(e, q) : undefined;
    if (placed) setHint(placed);
    else if (!chooseRail && !drawing) inspect(q, r);
    const t = copying || boxSelect || group.length ? whole : hit(q, r);
    if (outer && !e.shiftKey && e.button === 0 && t.kind === 'whole') {
      const d = Math.min(
        distanceToPolyline(q, cut, true),
        stitch ? distanceToPolyline(q, stitch, true) : Infinity,
      );
      if (d <= u * (e.pointerType === 'touch' ? 14 : 8) && d + u < (hits[0]?.d ?? Infinity)) {
        surface.contact.current = e.nativeEvent;
        outer(q);
        return;
      }
    }
    const groupHit = ids.find((key) => group.includes(key));
    const box =
      !!boxSelect && !groupHit && (!mark || !ids.includes(mark.id)) && e.button === 0 && !drawing;

    const selected =
      !!editable &&
      (groupHit ||
        ids.includes(mark.id) ||
        t.kind === 'in' ||
        t.kind === 'out' ||
        (!ids.length && t.kind !== 'whole'));
    const rail =
      sweep && e.button === 0
        ? nearestRail(
            scene.rails.filter((r) => r.reference && (!isolated || r.id === mark?.id)),
            q,
            1.5 * snapRadius(e),
          )
        : undefined;
    const grab =
      allowGrab && !drawing && !selected && !e.shiftKey && ids.length === 1
        ? objects.find((o) => o.mark.id === ids[0] && !o.lock && !o.mark.pointBindings?.length)
        : undefined;
    gesture.current = {
      start: p,
      box,
      lasso: box && lasso ? [q] : undefined,
      stroke: sketch && e.button === 0 ? [placed?.at ?? q] : undefined,
      penAt: pen ? placed?.at : undefined,
      close: !!(pen && drawing && drawing.length >= 3 && placed?.at === drawing[0]),
      rail,
      grab: grab?.mark.id,
      excluded: grab
        ? new Set([
            grab.mark.id,
            ...dependants(fixture.authoredPatternMarks ?? [], grab.mark.id).map((d) => d.id),
          ])
        : undefined,
      anchors: groupHit
        ? [q]
        : grab
          ? [grab.path[0]!, grab.path.at(-1)!]
          : t.kind === 'point'
            ? [nodes[t.index]!]
            : t.kind === 'edge'
              ? [nodes[t.index]!, nodes[(t.index + 1) % nodes.length]!]
              : t.kind === 'whole' && nodes.length
                ? [nodes[0]!, ...(nodes.length > 1 ? [nodes.at(-1)!] : [])]
                : [],
      ids,
      target: selected ? t : grab ? whole : undefined,
      axis:
        selected && normal && (t.kind === 'edge' || t.kind === 'point') && nodes.length > 1
          ? [
              nodes[
                t.kind === 'edge'
                  ? t.index
                  : t.index > 0
                    ? t.index - 1
                    : closed(mark)
                      ? nodes.length - 1
                      : 0
              ]!,
              nodes[t.index + 1] ?? (closed(mark) ? nodes[0]! : nodes.at(-1)!),
            ]
          : undefined,
      pan: e.button === 1 || (!box && !selected && !grab && !drawing && !rail),
      add: e.shiftKey,
      moved: false,
    };
  }
  function drag(e: PointerEvent<SVGGElement>) {
    const fingers = touches.current,
      old = fingers.get(e.pointerId);
    if (!old) {
      if (!fingers.size && e.pointerType !== 'touch') {
        const q = point(position(e));
        if (hand) {
          const arc = pathOf(hand.path, false);
          const near = arc && project(arc, q);
          const index = hand.pins.findIndex((p) => dist(p, q) < 10 * u);
          setHint(
            index >= 0
              ? { at: hand.pins[index]!, text: (index ? 'B' : 'A') + ' · ' + hand.text }
              : arc && near && near.d < 10 * u
                ? { at: pointAt(arc, near.s), text: hand.text }
                : undefined,
          );
        } else if (drawing) setHint(placement(e, q));
        else if (chooseRail) {
          const rail = nearestRail(
            scene.rails.filter((r) => r.reference && !omit.has(r.id ?? '')),
            q,
            10 * u,
          );
          setHint(
            rail
              ? {
                  at: q,
                  text: rail.label,
                  snap: { at: q, label: rail.label, distance: 0, guide: rail.points },
                }
              : undefined,
          );
        } else inspect(q, 9 * u);
      }
      return;
    }
    const p = position(e);
    fingers.set(e.pointerId, p);
    const g = gesture.current;
    if (!g || fingers.size !== 1) return;
    if (!g.moved && dist(p, g.start) < (e.pointerType === 'touch' ? 5 : 3)) return;
    g.moved = true;
    lastTap.current = undefined;
    if (g.box) {
      if (g.lasso) {
        const at = point(p);
        if (dist(at, g.lasso.at(-1)!) >= 2 * u) g.lasso.push(at);
        setBoxRange([...g.lasso, at]);
      } else setBoxRange([point(g.start), point(p)]);
      return;
    }
    if (g.stroke) {
      for (const sample of [...(e.nativeEvent.getCoalescedEvents?.() ?? []), e.nativeEvent]) {
        const at = point({ x: sample.clientX, y: sample.clientY });
        if (dist(at, g.stroke.at(-1)!) > u && g.stroke.length < 4096) g.stroke.push(at);
      }
      setStroke(g.stroke.slice());
      setHint(placement(e, point(p)));
      return;
    }
    if (!g.pan && e.pointerType !== 'mouse') setLens(point(p));
    if (g.hand) {
      hand?.move(point(p), snapping && !e.altKey, false);
      return;
    }
    if (g.rail && sweep) {
      const at = point(p),
        draft = draggedOffset(g.rail, at, snapping && !e.altKey);
      setSwept(draft);
      setHint({
        at,
        text: draft.mm + ' mm',
        snap: { at, label: 'Offset', distance: 0, guide: [draft.base, at] },
      });
    } else if (g.pan) {
      setHint(undefined);
      setHover(undefined);
      zoom(old, p, 1);
    } else if (g.penAt) {
      if (!g.close) {
        const v = direction(e, sub(point(p), point(g.start)));
        setPenDrag(v);
        setHint({ at: g.penAt, text: 'Handle · ' + Math.hypot(v.x, v.y).toFixed(1) + ' mm' });
      }
    } else if (drawing) setHint(placement(e, point(p)));
    else if (g.target) offset(e, g, false);
  }
  function end(e: PointerEvent<SVGGElement>) {
    if (!touches.current.delete(e.pointerId)) return;
    const g = gesture.current;
    gesture.current = undefined;
    if (!g) return;
    setHover(undefined);
    setHint(undefined);
    setSwept(undefined);
    setBoxRange(undefined);
    setStroke(undefined);
    setPenDrag(undefined);
    setLens(undefined);
    if (hand) {
      if (g.hand) hand.move(point(position(e)), snapping && !e.altKey, true);
      return;
    }
    if (nodeSet) {
      if (g.moved && g.target) offset(e, g, true);
      else if (!g.moved && g.nodeKey) nodeSet.toggle(g.nodeKey);
      return;
    }
    if (pickPivot && !g.moved) {
      const q = point(position(e));
      pickPivot(placement(e, q).at);
      return;
    }
    if (g.box && boxSelect) {
      if (!g.moved && g.ids.length) {
        pick(g.ids, whole, true);
        return;
      }
      const a = point(g.start),
        b = point(position(e));
      const stroke = [...(g.lasso ?? [a]), b];
      boxSelect(
        g.moved
          ? objects
              .filter((o) => !o.lock && inSelection(o.path, stroke, !!g.lasso))
              .map((o) => o.mark.id)
          : [],
      );
      return;
    }
    if (g.stroke && sketch) {
      if (g.moved) sketch([...g.stroke.slice(0, -1), placement(e, point(position(e))).at], u);
      return;
    }
    const prior = lastTap.current;
    lastTap.current = undefined;
    if (
      !g.moved &&
      !drawing &&
      !chooseRail &&
      !g.add &&
      !copying &&
      splitAt &&
      g.ids.length === 1 &&
      g.target?.kind !== 'in' &&
      g.target?.kind !== 'out'
    ) {
      const obj = objects.find((o) => o.mark.id === g.ids[0]);
      if (obj && !obj.lock && ['line', 'polygon', 'curve'].includes(obj.mark.mode)) {
        const at = point(g.start),
          time = performance.now();
        if (
          prior?.id === obj.mark.id &&
          time - prior.time < 420 &&
          dist(prior.at, at) < (e.pointerType === 'touch' ? 16 : 9) * u &&
          !lineControls(fixture, obj.mark).some((v) => dist(v, at) < 4 * u)
        ) {
          splitAt(obj.mark, at);
          return;
        }
        lastTap.current = { id: obj.mark.id, at, time };
      }
    }
    if (pen && g.penAt && !g.pan)
      draw(
        g.penAt,
        g.close,
        g.moved ? direction(e, sub(point(position(e)), point(g.start))) : undefined,
        g.close,
      );
    else if (drawing && !g.pan) draw(placement(e, point(g.moved ? position(e) : g.start)).at);
    else if (g.moved) {
      if (g.rail && sweep) {
        const { mm, other } = draggedOffset(g.rail, point(position(e)), snapping && !e.altKey);
        sweep(g.rail, mm, other);
      } else if (!g.pan && g.target) offset(e, g, true);
    } else if (copying) return;
    else if (chooseRail) {
      chooseRail(
        g.rail ??
          nearestRail(
            scene.rails.filter((r) => r.reference && !omit.has(r.id ?? '')),
            point(g.start),
            snapRadius(e) * 1.5,
          ),
      );
    } else if (boxSelect || g.add) pick(g.ids, whole, true);
    else if (
      g.target &&
      !g.grab &&
      !g.add &&
      (g.ids.length <= 1 || g.target.kind === 'in' || g.target.kind === 'out')
    )
      pick([mark!.id], g.target, false);
    else pick(g.ids, whole, g.add);
  }
  const knot = drawing?.at(-1);
  const closing = !!(drawing && drawing.length >= 3 && hint?.at === drawing[0]);
  const append = hint && !closing && hint.at !== knot;
  const control = penDrag ?? pen?.at(-1)?.outgoing;
  const origin = penDrag ? hint?.at : knot;
  useImperativeHandle(zoomSelection, () => () => {
    if (!mark || !nodes.length) return;
    const center = nodes[idx];
    if (center && target.kind !== 'edge') {
      const nearest = nodes.reduce(
        (d, q, i) => (i === idx ? d : Math.min(d, dist(q, center))),
        Infinity,
      );
      setCamera({
        ...center,
        k: Math.min(150, Math.max(3, (scale * 42) / Math.max(nearest, 0.001))),
      });
    } else {
      const path =
        target.kind === 'edge' && center
          ? [center, nodes[(idx + 1) % nodes.length]!]
          : markPath(fixture, mark);
      const b = bboxOf(path);
      const dx = (b.maxX - b.minX) / Math.max(w - 88, 1),
        dy = (b.maxY - b.minY) / Math.max(h - 88, 1);
      setCamera({
        x: (b.minX + b.maxX) / 2,
        y: (b.minY + b.maxY) / 2,
        k: Math.max(0.5, Math.min(150, scale / Math.max(dx, dy, 0.0001))),
      });
    }
  });
  // Only thin the displayed handles. Keep every sample available for hit
  // testing and numeric selection, even when several share a screen pixel.
  const visible = new Set<number>();
  if (editable) {
    if (idx >= 0) visible.add(idx);
    for (const i of [0, nodes.length - 1, ...nodes.keys()]) {
      if (!nodes[i] || visible.has(i)) continue;
      if (!pointMode && nodes.length > 6 && (closed(mark) || (i !== 0 && i !== nodes.length - 1)))
        continue;
      if (nodes.length < 10 || [...visible].every((j) => dist(nodes[i]!, nodes[j]!) > 11 * u))
        visible.add(i);
    }
  }
  const radius = (i: number) => u * (i === idx ? 5 : 3);
  const selectedPath = objects.find((o) => o.mark === mark)?.path ?? [];
  const measure = pathOf(selectedPath, false);
  const binding = mark?.pointBindings?.[0],
    recipe = mark?.internalRecipe;
  const readout = binding?.level
    ? '→ ' +
      Number(binding.offsetMm.toFixed(2)) +
      ' · ↓ ' +
      Number(binding.level.dropMm.toFixed(2)) +
      ' mm'
    : binding?.direction
      ? binding.direction + ' · ' + (measure?.total.toFixed(1) ?? '–') + ' mm'
      : recipe?.kind === 'pocket'
        ? recipe.width + ' × ' + recipe.height + ' mm'
        : recipe?.kind === 'pleat'
          ? 'Depth ' + recipe.depth + ' mm'
          : recipe?.kind === 'topstitch'
            ? 'Offset ' + recipe.distance + ' mm'
            : binding
              ? (binding.fromEnd ? 'B' : 'A') +
                ' + ' +
                Number(
                  (binding.station.value * (binding.station.unit === 'mm' ? 1 : 100)).toFixed(2),
                ) +
                (binding.station.unit === 'mm' ? ' mm' : '%')
              : measure
                ? measure.total.toFixed(1) + ' mm'
                : '';
  function dimension(at: Point, text: string, run: () => void) {
    const width = text.length * 7.5 + 32;
    const x = Math.max(4, Math.min(w - width - 4, (at.x - cam.x) / u + w / 2 - width / 2));
    const y = (cam.y - at.y) / u + h / 2;
    if (y < 0 || y > h || Math.abs(at.x - cam.x) > (w * u) / 2) return null;
    // Leave room for touch hit testing including the invisible part of the button.
    const occupied = [
      ...selectedPath,
      ...grips.map((g) => g.end),
      ...(hand?.pins ?? []),
      ...(drawing ?? []),
    ];
    const offsets = [-48, 48, -76, 76, -106, 106];
    if (drawing?.length) {
      // Prefer the outside of the open path. The next corner and the closing
      // tap often sit directly across from the last segment, inside the path.
      let above = -48,
        below = 48;
      for (const q of drawing) {
        const dy = (at.y - q.y) / u;
        above = Math.min(above, dy - 48);
        below = Math.max(below, dy + 48);
      }
      offsets.unshift(...(below < -above ? [below, above] : [above, below]));
    }
    const labelY = offsets
      .map((d) => y + d)
      .find(
        (candidate) =>
          candidate > 23 &&
          candidate < h - 23 &&
          occupied.every((q) => {
            const left = (q.x - cam.x) / u + w / 2;
            return (
              left < x - 22 ||
              left > x + width + 22 ||
              Math.abs((cam.y - q.y) / u + h / 2 - candidate) > 43
            );
          }),
      );
    if (labelY === undefined) return null;
    return (
      <g
        role='button'
        tabIndex={0}
        aria-label={'Edit ' + text}
        data-internal-dimension=''
        className='cursor-pointer'
        transform={
          'translate(' +
          (cam.x + (x - w / 2) * u) +
          ' ' +
          (-cam.y + (labelY - h / 2) * u) +
          ') scale(' +
          u +
          ')'
        }
        onPointerDown={(e) => e.stopPropagation()}
        onPointerMove={(e) => e.stopPropagation()}
        onClick={run}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            run();
          }
        }}
      >
        <rect width={width} height={44} y={-22} fill='transparent' />
        <rect
          width={width}
          height={24}
          y={-12}
          fill='var(--color-bgColor)'
          stroke={blue}
          strokeWidth={1}
        />
        <text x={width / 2} y={4} fontSize={12} textAnchor='middle' fill={blue} stroke='none'>
          {text} ↗
        </text>
      </g>
    );
  }
  return (
    <>
      {createPortal(
        <g
          ref={svg}
          data-internal-canvas={piece.pieceId}
          className='touch-none select-none'
          style={{
            cursor:
              drawing || chooseRail
                ? 'crosshair'
                : hover
                  ? hover === mark?.id
                    ? 'move'
                    : 'pointer'
                  : 'grab',
          }}
          onPointerLeave={() => {
            if (!touches.current.size) {
              setHover(undefined);
              setHint(undefined);
              setSwept(undefined);
              setBoxRange(undefined);
              setStroke(undefined);
              setPenDrag(undefined);
            }
          }}
          onPointerDown={down}
          onPointerMove={drag}
          onPointerUp={end}
          onPointerCancel={stop}
          onLostPointerCapture={(e) => {
            if (touches.current.has(e.pointerId)) stop();
          }}
        >
          <rect
            x={cam.x - (w * u) / 2}
            y={-cam.y - (h * u) / 2}
            width={w * u}
            height={h * u}
            fill='transparent'
          />
          <g fill='none' strokeWidth={u}>
            <path
              d={[cut, ...holes].map((a) => 'M' + attr(a) + 'Z').join(' ')}
              fillRule='evenodd'
              fill='var(--color-pageBg)'
              stroke={ink}
            />
            {features && !isolated && (
              <g pointerEvents='none'>
                <CadTablePieceFeatureMarks
                  features={features}
                  materialRings={[cut, ...holes]}
                  unit={u}
                  hiddenLayers={
                    new Set([
                      'internal',
                      'seamAllowance',
                      'pieceLabel',
                      'textMarks',
                      'materialLabel',
                      'pointMarks',
                      'drills',
                    ])
                  }
                  notchDisplay={{ showAllowance: false, resolveId: () => '', onSelect: () => {} }}
                />
              </g>
            )}
            {stitch && <polygon points={attr(stitch)} stroke={grey} strokeDasharray={4 * u} />}
            {!drawing &&
              !isolated &&
              placket &&
              tracks
                .filter((t) => t.line.id === placket)
                .map((t) => {
                  const pts = markPath(fixture, t.line);
                  const path = pathOf(pts, false);
                  if (!path) return null;
                  const q = pointAt(path, (t.row[0]!.mm + t.row[1]!.mm) / 2);
                  const step = Math.abs(t.row[1]!.mm - t.row[0]!.mm);
                  const regular = t.row
                    .slice(1)
                    .every((s, i) => Math.abs(s.mm - t.row[i]!.mm - step) < 0.05);
                  const right = q.x < cam.x,
                    sign = right ? 1 : -1;
                  const show = !hint && (!mark || mark.id === placket) && inspectPlacket;
                  if (!show || trace || chooseRail) return null;
                  return (
                    <g
                      key={placket}
                      role='button'
                      tabIndex={0}
                      aria-label='Placket'
                      className='cursor-pointer'
                      onClick={inspectPlacket}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          inspectPlacket?.();
                        }
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerMove={(e) => e.stopPropagation()}
                      data-placket-dimension=''
                      fill={blue}
                    >
                      <rect
                        fill='transparent'
                        x={right ? q.x + 17 * u : q.x - 185 * u}
                        y={-q.y - 20 * u}
                        width={168 * u}
                        height={40 * u}
                      />
                      <line x1={q.x} y1={-q.y} x2={q.x + sign * 17 * u} y2={-q.y} stroke={grey} />
                      <text
                        x={q.x + sign * 21 * u}
                        y={-q.y + 4 * u}
                        textAnchor={right ? 'start' : 'end'}
                        fontSize={12 * u}
                        stroke='var(--color-bgColor)'
                        strokeWidth={4 * u}
                        paintOrder='stroke'
                      >
                        {t.row.length}{' '}
                        {fixture.panelLayout?.buttonRow?.hole === piece.pieceId
                          ? 'holes'
                          : 'buttons'}{' '}
                        · {regular ? Number(step.toFixed(1)) + ' mm' : 'mixed'} ↗
                      </text>
                    </g>
                  );
                })}
            {objects
              .sort((a, b) => Number(a.mark === mark) - Number(b.mark === mark))
              .map((o) => {
                const selected =
                  o.mark === mark ||
                  group.includes(o.mark.id) ||
                  (gesture.current?.grab === o.mark.id && gesture.current.moved);
                return (
                  <g
                    key={o.mark.id}
                    data-internal-id={o.mark.id}
                    data-source={o.mark.internalSource}
                    data-selected={selected || undefined}
                    data-dependent={related.includes(o.mark.id) || undefined}
                    stroke={
                      selected || o.mark.id === hover || related.includes(o.mark.id)
                        ? blue
                        : o.lock
                          ? grey
                          : ink
                    }
                    strokeWidth={(selected ? 2 : 1.15) * u}
                  >
                    {o.path.length === 1 ? (
                      <circle
                        cx={o.path[0]!.x}
                        cy={-o.path[0]!.y}
                        r={Math.max(3 * u, (o.mark.drillDiameterMm ?? 0) / 2)}
                      />
                    ) : (
                      <polyline
                        points={attr(o.path)}
                        strokeDasharray={o.mark.guideline ? 4 * u : undefined}
                      />
                    )}
                  </g>
                );
              })}
            {proposed && (
              <polyline
                data-parallel-preview=''
                points={attr(proposed)}
                stroke={blue}
                strokeWidth={2 * u}
                strokeDasharray={5 * u}
              />
            )}
            {reference && (
              <polyline points={attr(reference)} stroke={blue} strokeWidth={3 * u} opacity='.42' />
            )}
            {reference &&
              !measureOrigin &&
              reference.length >= 2 &&
              [reference[0]!, reference.at(-1)!].map((p, i) => (
                <text
                  key={i}
                  x={p.x + 7 * u}
                  y={-p.y + (i ? 12 : -4) * u}
                  fontSize={12 * u}
                  fill={blue}
                  stroke='var(--color-bgColor)'
                  strokeWidth={3 * u}
                  paintOrder='stroke'
                >
                  {i ? 'B' : 'A'}
                </text>
              ))}
            {trace && <polyline points={attr(trace)} stroke={grey} strokeDasharray={4 * u} />}
            {nodeSet &&
              handlesByLine.map(({ key, at }) => (
                <circle
                  key={key}
                  data-batch-node={key}
                  cx={at.x}
                  cy={-at.y}
                  r={(nodeSet.keys.includes(key) ? 5 : 3.5) * u}
                  stroke={blue}
                  strokeWidth={1.5 * u}
                  fill={nodeSet.keys.includes(key) ? blue : 'var(--color-bgColor)'}
                />
              ))}
            {editable &&
              !nodeSet &&
              nodes.map(
                (q, i) =>
                  visible.has(i) && (
                    <circle
                      key={i}
                      data-internal-node={i}
                      cx={q.x}
                      cy={-q.y}
                      r={radius(i)}
                      fill={i === idx ? blue : 'var(--color-bgColor)'}
                      stroke={blue}
                      strokeWidth={1.4 * u}
                    />
                  ),
              )}
            {grips.map((g) => (
              <g key={g.kind} stroke={blue}>
                <polyline points={attr([g.at, g.end])} />
                <circle data-handle={g.kind} cx={g.end.x} cy={-g.end.y} r={4 * u} fill='white' />
              </g>
            ))}
            {pivot && (
              <g
                data-pivot=''
                stroke={blue}
                strokeWidth={u * 1.5}
                pointerEvents='none'
                transform={'translate(' + pivot.x + ' ' + -pivot.y + ')'}
              >
                <circle r={7 * u} fill='white' />
                <path d={'M ' + -11 * u + ' 0 H ' + 11 * u + ' M 0 ' + -11 * u + ' V ' + 11 * u} />
              </g>
            )}
            {boxRange && lasso && (
              <polygon
                data-lasso=''
                points={attr(boxRange)}
                stroke={blue}
                strokeWidth={u}
                fill={blue}
                fillOpacity={0.07}
                pointerEvents='none'
              />
            )}
            {boxRange && !lasso && (
              <rect
                data-selection-box=''
                x={Math.min(boxRange[0]!.x, boxRange[1]!.x)}
                y={-Math.max(boxRange[0]!.y, boxRange[1]!.y)}
                width={Math.abs(boxRange[1]!.x - boxRange[0]!.x)}
                height={Math.abs(boxRange[1]!.y - boxRange[0]!.y)}
                fill={blue}
                fillOpacity={0.07}
                stroke={blue}
                strokeWidth={u}
                strokeDasharray={boxRange[1]!.x < boxRange[0]!.x ? u * 4 : undefined}
                pointerEvents='none'
              />
            )}
            {stroke && (
              <polyline
                data-freehand=''
                points={attr(stroke)}
                fill='none'
                stroke={blue}
                strokeWidth={2 * u}
              />
            )}
            {drawing && (
              <g stroke={blue} strokeWidth={1.5 * u}>
                {pen ? (
                  <>
                    <path
                      data-pen-preview=''
                      d={penStroke(
                        append ? [...drawing, hint.at] : drawing,
                        append ? [...pen, { incoming: penDrag }] : pen,
                        closing,
                      )}
                    />
                    {control && origin && (
                      <g strokeWidth={u}>
                        <line
                          x1={origin.x - control.x}
                          y1={-origin.y + control.y}
                          x2={origin.x + control.x}
                          y2={-origin.y - control.y}
                        />
                        {[-1, 1].map((side) => (
                          <circle
                            key={side}
                            cx={origin.x + control.x * side}
                            cy={-origin.y - control.y * side}
                            r={3.5 * u}
                            fill='white'
                          />
                        ))}
                      </g>
                    )}
                    {drawing.length >= 3 && (
                      <circle cx={drawing[0]!.x} cy={-drawing[0]!.y} r={(closing ? 10 : 7) * u} />
                    )}
                  </>
                ) : (
                  <polyline points={attr(drawing)} />
                )}
                {drawing.map((q, i) => (
                  <circle key={i} cx={q.x} cy={-q.y} r={4 * u} fill='white' />
                ))}
              </g>
            )}
            {overlays?.map(({ points, label, muted, edit }, i) => {
              const at = points[0];
              if (!at) return null;
              return (
                <g
                  key={i}
                  pointerEvents='none'
                  data-overlay={label ?? i}
                  stroke={muted ? grey : blue}
                  strokeWidth={1.6 * u}
                >
                  <polyline points={attr(points)} strokeDasharray={muted ? 4 * u : undefined} />
                  {(!muted || points.length === 1) && (
                    <circle
                      cx={at.x}
                      cy={-at.y}
                      r={(points.length === 1 ? 5 : 3) * u}
                      fill='var(--color-bgColor)'
                    />
                  )}
                  {label &&
                    (edit ? (
                      <g
                        pointerEvents='all'
                        role='button'
                        className='cursor-pointer'
                        aria-label={'Edit ' + label}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            edit();
                          }
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerMove={(e) => e.stopPropagation()}
                        onClick={edit}
                        transform={
                          'translate(' +
                          (at.x + (muted ? -1 : 1) * 12 * u) +
                          ' ' +
                          (-at.y + (muted ? 20 : -20) * u) +
                          ') scale(' +
                          u +
                          ')'
                        }
                      >
                        <rect
                          x={muted ? -label.length * 7.5 - 15 : 0}
                          y={-20}
                          height={40}
                          width={label.length * 7.5 + 15}
                          stroke='none'
                          fill='transparent'
                        />
                        <text
                          textAnchor={muted ? 'end' : 'start'}
                          y={4}
                          fontSize={12}
                          fill={blue}
                          stroke='var(--color-bgColor)'
                          strokeWidth={4}
                          paintOrder='stroke'
                        >
                          {label} ↗
                        </text>
                      </g>
                    ) : (
                      <text
                        x={at.x + (muted ? -7 : 7) * u}
                        textAnchor={muted ? 'end' : 'start'}
                        y={-at.y + (muted ? 14 : -6) * u}
                        fontSize={12 * u}
                        fill={blue}
                        stroke='var(--color-bgColor)'
                        strokeWidth={3 * u}
                        paintOrder='stroke'
                      >
                        {label}
                      </text>
                    ))}
                </g>
              );
            })}
            {hand && (
              <g pointerEvents='none' stroke={blue} strokeWidth={1.6 * u}>
                <polyline points={attr(hand.path)} strokeDasharray={4 * u} />
                {hand.raw && <polyline points={attr(hand.raw)} />}
                {hand.knots.map((p, i) => (
                  <circle key={i} cx={p.x} cy={-p.y} r={4 * u} fill={blue} />
                ))}
                {hand.pins.map((p, i) => (
                  <g key={i} data-range-pin={i ? 'B' : 'A'}>
                    <circle cx={p.x} cy={-p.y} r={6 * u} fill='var(--color-bgColor)' />
                    <text
                      x={p.x}
                      y={-p.y - 11 * u}
                      textAnchor='middle'
                      fontSize={12 * u}
                      fill={blue}
                      stroke='var(--color-bgColor)'
                      strokeWidth={3 * u}
                      paintOrder='stroke'
                    >
                      {i ? 'B' : 'A'}
                    </text>
                  </g>
                ))}
              </g>
            )}
            {drawing &&
              drawing.length > 1 &&
              refine &&
              !lens &&
              !penDrag &&
              dimension(
                middle(drawing.at(-1)!, drawing.at(-2)!),
                dist(drawing.at(-1)!, drawing.at(-2)!).toFixed(2) + ' mm',
                refine,
              )}
            {!hint &&
              !lens &&
              hand?.offset !== undefined &&
              measure &&
              dimension(
                pointAt(measure, measure.total / 2),
                hand.offset.toFixed(2) + ' mm',
                hand.measure,
              )}
            {!hint &&
              !lens &&
              !hand &&
              !drawing &&
              editDimension &&
              mark &&
              readout &&
              mark.id !== placket &&
              (!active?.lock || recipe) &&
              selectedPath.length > 0 &&
              dimension(
                binding && nodes[binding.index]
                  ? nodes[binding.index]!
                  : measure
                    ? pointAt(measure, measure.total / 2)
                    : selectedPath[0]!,
                readout,
                () =>
                  editDimension(
                    binding?.level
                      ? 'anchor'
                      : recipe
                        ? 'recipe'
                        : binding
                          ? 'anchor'
                          : measure
                            ? 'length'
                            : 'move',
                  ),
              )}
            {hint && (
              <g pointerEvents='none' data-snap-label={hint.snap?.label}>
                {hint.snap?.guide && (
                  <polyline
                    points={attr(hint.snap.guide)}
                    stroke={blue}
                    strokeWidth={2 * u}
                    opacity='.48'
                  />
                )}
                {!pen && drawing?.length ? (
                  <polyline
                    points={attr([drawing.at(-1)!, hint.at])}
                    stroke={blue}
                    strokeDasharray={4 * u}
                  />
                ) : null}
                <circle
                  cx={hint.at.x}
                  cy={-hint.at.y}
                  r={(hint.snap ? 7 : 4) * u}
                  strokeWidth={1.5 * u}
                  stroke={blue}
                />
                <circle cx={hint.at.x} cy={-hint.at.y} r={2 * u} fill={blue} />
                {hint.text && (
                  <g
                    transform={
                      'translate(' +
                      Math.max(
                        cam.x - (w / 2 - 5) * u,
                        Math.min(
                          cam.x + (w / 2 - 8 - hint.text.length * 7.5) * u,
                          hint.at.x + 14 * u,
                        ),
                      ) +
                      ' ' +
                      (-hint.at.y + ((cam.y - hint.at.y) / u < 40 - h / 2 ? 44 : -44) * u) +
                      ') scale(' +
                      u +
                      ')'
                    }
                  >
                    <rect width={hint.text.length * 7.5 + 10} y={-13} height={23} fill={ink} />
                    <text x={5} y={3} fontSize={12} fill='var(--color-bgColor)'>
                      {hint.text}
                    </text>
                  </g>
                )}
              </g>
            )}
          </g>
        </g>,
        layer,
      )}
      {lens && (
        <div
          data-internal-lens=''
          className={
            'pointer-events-none absolute top-2 w-40 border border-borderColor ' +
            (lens.x < cam.x ? 'right-2' : 'left-2')
          }
        >
          <DetailView
            openPath
            points={[
              ...(hand?.raw ??
                (drawing
                  ? [...drawing, hint?.at ?? lens]
                  : selectedPath.length
                    ? selectedPath
                    : hint?.snap?.guide ?? cut)),
            ]}
            center={hint?.at ?? lens}
            scale={4 / u}
            marks={[{ p: hint?.at ?? lens, name: '' }]}
          />
        </div>
      )}
    </>
  );
}

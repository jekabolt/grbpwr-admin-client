import { useRef, useState, type PointerEvent } from 'react';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { grainlineArrow } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import { distanceToPolyline } from 'lib/grade-map/geom';
import {
  fromPieceFraction,
  markPath,
  pinBox,
  toPieceFraction,
  type ConstructionMarkMode,
  type PatternMark,
} from './pattern-marks';
import type { ShirtFixture, ShirtPoint } from './fixture';

export type CanvasSpecMode = Extract<
  PatternMark['mode'],
  | 'measure-point'
  | 'measure-line'
  | 'measure-edge'
  | 'callout'
  | 'pin'
  | 'topstitch-edge'
  | ConstructionMarkMode
>;

export function useCanvasSpecs(fixture: ShirtFixture, save: (mark: PatternMark) => void) {
  const [mode, setMode] = useState<CanvasSpecMode>();
  const [pinScope, setPinScope] = useState<PatternMark['pinScope']>();
  const [areaPieceId, setAreaPieceId] = useState<string>();
  const [snapGrainline, setSnapGrainline] = useState(false);
  const grainlinePreview = useRef<SVGPathElement>(null);
  const pinPreview = useRef<SVGPolylineElement>(null);
  const gesture = useRef<{
    pointerId: number;
    group: SVGGElement;
    piece: ShirtFixture['pieces'][number];
    scope: 'box' | 'lasso';
    points: ShirtPoint[];
    last: readonly [number, number];
  }>(undefined);
  const [first, setFirst] = useState<{
    pieceId: string;
    markPoint: ShirtPoint;
    vertexId?: string;
  }>();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  function begin(next?: CanvasSpecMode, scope?: PatternMark['pinScope']) {
    gesture.current = undefined;
    setAreaPieceId(undefined);
    setSnapGrainline(false);
    setMode(next);
    setPinScope(scope);
    setFirst(undefined);
    setText('');
    setError('');
  }
  function updatePinArea(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return false;
    event.stopPropagation();
    const matrix = active.group.getScreenCTM();
    if (!matrix) return true;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const point = { x: local.x, y: -local.y };
    if (active.scope === 'box') active.points[1] = point;
    else if (
      active.points.length < 255 &&
      Math.hypot(event.clientX - active.last[0], event.clientY - active.last[1]) >= 3
    ) {
      active.points.push(point);
      active.last = [event.clientX, event.clientY];
    }
    const ring =
      active.scope === 'box'
        ? pinBox(active.points[0]!, active.points[1]!)
        : [...active.points, active.points[0]!];
    pinPreview.current?.setAttribute('points', ring.map(({ x, y }) => `${x},${-y}`).join(' '));
    return true;
  }
  function finishPinArea(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return false;
    updatePinArea(event);
    gesture.current = undefined;
    setAreaPieceId(undefined);
    if (cancelled) return true;
    const { points, scope, piece } = active;
    const box = scope === 'box';
    if (
      (box &&
        (!points[1] ||
          Math.abs(points[1].x - points[0]!.x) < 3 ||
          Math.abs(points[1].y - points[0]!.y) < 3)) ||
      (!box && points.length < 3)
    ) {
      setError('Drag across an area of the pattern.');
      return true;
    }
    try {
      save({
        id: crypto.randomUUID(),
        mode: 'pin',
        pieceId: piece.pieceId,
        pinScope: scope,
        points: points.map((point) => toPieceFraction(piece, point)),
      });
      begin();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
    return true;
  }
  function grainlineEnd(
    piece: ShirtFixture['pieces'][number],
    point: ShirtPoint,
    constrainDirection: boolean,
  ) {
    if (!(constrainDirection || snapGrainline) || first?.pieceId !== piece.pieceId) return point;
    const start = fromPieceFraction(piece, first.markPoint);
    const dx = point.x - start.x;
    const dy = point.y - start.y;
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    const length = dx * Math.cos(angle) + dy * Math.sin(angle);
    return { x: start.x + length * Math.cos(angle), y: start.y + length * Math.sin(angle) };
  }
  function insidePiece(piece: ShirtFixture['pieces'][number], point: ShirtPoint) {
    const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    return inside(point, ring) && distanceToPolyline(point, ring, true) >= 0.3;
  }
  function clearGrainlinePreview() {
    grainlinePreview.current?.setAttribute('visibility', 'hidden');
  }
  function moveGrainline(event: PointerEvent<HTMLDivElement>) {
    if (mode !== 'grainline' || !first) return false;
    const preview = grainlinePreview.current;
    const group =
      event.target instanceof Element
        ? event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]')
        : null;
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === first.pieceId);
    const matrix = group?.getScreenCTM();
    if (!preview || !matrix || !piece || group?.dataset.cadZeroConnectPiece !== first.pieceId) {
      clearGrainlinePreview();
      return true;
    }
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const point = grainlineEnd(piece, { x: local.x, y: -local.y }, event.shiftKey);
    const from = fromPieceFraction(piece, first.markPoint);
    const unit = 1 / Math.hypot(matrix.a, matrix.b);
    const arrow = grainlineArrow(from, point, unit);
    preview.setAttribute(
      'd',
      `M ${from.x},${-from.y} L ${point.x},${-point.y}${arrow ? ' M ' + arrow : ''}`,
    );
    const valid = insidePiece(piece, point);
    preview.setAttribute('visibility', valid ? 'visible' : 'hidden');
    if (valid && error) setError('');
    return true;
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || !(event.target instanceof Element)) return;
    const element = event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]');
    if (!element) return;
    const piece = fixture.pieces.find(
      ({ pieceId }) => pieceId === element.dataset.cadZeroConnectPiece,
    );
    const matrix = element.getScreenCTM();
    if (!matrix || !piece) return;
    event.preventDefault();
    event.stopPropagation();
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const at = { x: local.x, y: -local.y };
    const point = mode === 'grainline' ? grainlineEnd(piece, at, event.shiftKey) : at;
    const vertices = piece.contours[0].vertices;
    if (mode === 'pin' && pinScope) {
      if (pinScope === 'piece') {
        save({
          id: crypto.randomUUID(),
          mode: 'pin',
          pieceId: piece.pieceId,
          pinScope,
          points: [],
        });
        begin();
      } else {
        gesture.current = {
          pointerId: event.pointerId,
          group: element,
          piece,
          scope: pinScope,
          points: [point],
          last: [event.clientX, event.clientY],
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        setAreaPieceId(piece.pieceId);
        setError('');
      }
      return;
    }
    if (mode === 'pin' || mode === 'drill' || mode === 'grainline') {
      if (!insidePiece(piece, point)) {
        setError('Place the mark inside the piece, away from the cut edge.');
        return;
      }
    }
    if (mode === 'notch' || mode === 'cut-fold' || mode === 'topstitch-edge') {
      const candidate = vertices
        .map((start, index) => {
          const end = vertices[(index + 1) % vertices.length]!;
          const a = start.pointMm,
            b = end.pointMm;
          const dx = b.x - a.x,
            dy = b.y - a.y;
          const t = Math.max(
            0,
            Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)),
          );
          const use = { x: a.x + t * dx, y: a.y + t * dy };
          return { start, end, t, use, distance: Math.hypot(use.x - point.x, use.y - point.y) };
        })
        .reduce((best, current) => (current.distance < best.distance ? current : best));
      if (candidate.distance * Math.hypot(matrix.a, matrix.b) > 12) {
        setError('Choose a point on the edge.');
        return;
      }
      const mark: PatternMark = {
        id: crypto.randomUUID(),
        mode,
        pieceId: piece.pieceId,
        points: [toPieceFraction(piece, candidate.use)],
        edges: [candidate.start.vertexId, candidate.end.vertexId],
        edgeFraction: candidate.t,
        stitchMm: mode === 'topstitch-edge' ? 3 : undefined,
      };
      try {
        save(mark);
        begin();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
      return;
    }
    const nearest =
      mode === 'measure-edge'
        ? vertices.reduce((best, candidate) => {
            const distance = (v: typeof best) =>
              Math.hypot(v.pointMm.x - point.x, v.pointMm.y - point.y);
            return distance(candidate) < distance(best) ? candidate : best;
          })
        : undefined;
    const markPoint = toPieceFraction(piece, nearest?.pointMm ?? point);
    const { pieceId } = piece;
    const multi = mode === 'measure-line' || mode === 'measure-edge' || mode === 'grainline';
    if (mode === 'grainline' && first && first.pieceId !== pieceId) {
      setError('Pick the end on the same piece.');
      return;
    }
    if (multi && first?.pieceId !== pieceId) {
      setFirst({ pieceId, markPoint, vertexId: nearest?.vertexId });
      setError('');
      return;
    }
    if (mode === 'callout' && !text.trim()) {
      setError('Enter the callout text first.');
      return;
    }
    const mark: PatternMark = {
      id: crypto.randomUUID(),
      mode,
      pieceId,
      points: multi && first ? [first.markPoint, markPoint] : [markPoint],
      ...(mode === 'callout' ? { text: text.trim() } : {}),
      ...(first?.vertexId && nearest ? { edges: [first.vertexId, nearest.vertexId] } : {}),
    };
    if (
      (first?.vertexId && first.vertexId === nearest?.vertexId) ||
      (mode === 'grainline' &&
        first &&
        Math.hypot(first.markPoint.x - markPoint.x, first.markPoint.y - markPoint.y) < 0.001) ||
      !markPath(fixture, mark).length
    ) {
      setError(
        mode === 'grainline'
          ? 'Choose a different end point.'
          : 'Choose a different point on this edge.',
      );
      return;
    }
    try {
      save(mark);
      begin();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  return {
    mode,
    first,
    text,
    setText,
    error,
    begin,
    pick,
    pinScope,
    areaPieceId,
    pinPreview,
    updatePinArea,
    finishPinArea,
    grainlinePreview,
    snapGrainline,
    setSnapGrainline,
    clearGrainlinePreview,
    moveGrainline,
  };
}

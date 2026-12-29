import { v4 as uuidv4 } from 'uuid';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  inside,
  ptsAttr,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { openPathSelfIntersects, ringSelfIntersects, SPLINE_MAX_POINTS } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { distanceToPolyline } from 'lib/grade-map/geom';
import type { FindDrawingSnap } from './drawing-snap';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  fromPieceFraction,
  markPath,
  toPieceFraction,
  type InternalMarkMode,
  type PatternMark,
} from './pattern-marks';

type Piece = ShirtFixture['pieces'][number];

function materialRings(piece: Piece) {
  return piece.contours
    .filter(({ role, closed }) => closed && (role === 'cut-boundary' || role === 'hole'))
    .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm));
}

function contains(rings: readonly (readonly ShirtPoint[])[], point: ShirtPoint) {
  return rings.reduce((hit, ring) => hit !== inside(point, ring), false);
}

function onBoundary(rings: readonly (readonly ShirtPoint[])[], point: ShirtPoint) {
  return rings.some((ring) => distanceToPolyline(point, ring, true) < 0.05);
}

function segmentInside(rings: readonly (readonly ShirtPoint[])[], from: ShirtPoint, to: ShirtPoint, allowBoundary = false) {
  const samples = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 2);
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    if (!contains(rings, point) && !(allowBoundary && onBoundary(rings, point))) return false;
  }
  return true;
}

function preciseSegmentInside(rings: readonly (readonly ShirtPoint[])[], from: ShirtPoint, to: ShirtPoint) {
  const x = to.x - from.x, y = to.y - from.y;
  const length = x * x + y * y;
  if (length <= 1e-14) return true;
  const breaks = [0, 1];
  for (const ring of rings) {
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length]!;
      const ax = a.x - from.x, ay = a.y - from.y;
      const bx = b.x - a.x, by = b.y - a.y;
      const cross = x * by - y * bx;
      if (Math.abs(cross) <= 1e-8) {
        if (Math.abs(ax * y - ay * x) > 1e-8) continue;
        for (const t of [(ax * x + ay * y) / length, ((ax + bx) * x + (ay + by) * y) / length]) {
          if (t > 0 && t < 1) breaks.push(t);
        }
        continue;
      }
      const t = (ax * by - ay * bx) / cross;
      const station = (ax * y - ay * x) / cross;
      if (t > 0 && t < 1 && station >= -1e-7 && station <= 1 + 1e-7) breaks.push(t);
    }
  }
  breaks.sort((a, b) => a - b);
  return breaks.slice(1).every((end, i) => {
    const start = breaks[i]!;
    if (end - start < 1e-9) return true;
    const t = (start + end) / 2;
    return contains(rings, { x: from.x + x * t, y: from.y + y * t });
  });
}

export function assertInternalGeometry(
  fixture: ShirtFixture,
  mark: PatternMark,
  precisePath?: readonly ShirtPoint[],
) {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
  if (!piece) throw new Error('The pattern piece is unavailable.');
  const rings = materialRings(piece);
  const path = precisePath ?? markPath(fixture, mark);
  if (
    !path.length ||
    !path.every((point, index) => {
      const endpoint = (index === 0 || index === path.length - 1) && mark.beginsOnEdge;
      if (!contains(rings, point) && !(endpoint && rings.some((ring) => distanceToPolyline(point, ring, true) < 0.05)))
        return false;
      const prior = path[index - 1];
      return !prior || (precisePath ? preciseSegmentInside : segmentInside)(rings, prior, point);
    })
  )
    throw new Error('Keep the entire line inside the pattern piece.');
}

function localPoint(event: PointerEvent, element: SVGGraphicsElement) {
  const matrix = element.getScreenCTM();
  if (!matrix) return undefined;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: -point.y };
}

type DrawingBounds = { pieceId: string; rings: readonly (readonly ShirtPoint[])[] };

export function useInternalDrawing(
  fixture: ShirtFixture, onSave: (mark: PatternMark) => void, dragCurves = false,
  findSnap?: FindDrawingSnap, bounds?: DrawingBounds,
) {
  const [mode, setMode] = useState<InternalMarkMode>();
  const [draft, setDraft] = useState<PatternMark>();
  const [error, setError] = useState('');
  const preview = useRef<SVGPolylineElement>(null);
  const drag = useRef<{
    id: number; previous?: PatternMark; canvas: HTMLDivElement; on: SVGGElement; origin: readonly [number, number]; draft: PatternMark;
  } | undefined>(undefined);

  function interrupt() {
    const active = drag.current;
    if (!active) return;
    drag.current = undefined;
    setDraft(active.previous);
    setError('');
    if (active.canvas.hasPointerCapture(active.id)) active.canvas.releasePointerCapture(active.id);
  }

  useEffect(() => {
    if (!mode) return;
    function second(e: globalThis.PointerEvent) {
      if (drag.current && e.pointerId !== drag.current.id) interrupt();
    }
    function lost(e: globalThis.PointerEvent) {
      if (e.pointerId === drag.current?.id) interrupt();
    }
    function key(e: KeyboardEvent) {
      if (drag.current && e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        interrupt();
      }
    }
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', second, true);
    window.addEventListener('lostpointercapture', lost, true);
    window.addEventListener('blur', interrupt);
    window.addEventListener('resize', interrupt);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', second, true);
      window.removeEventListener('lostpointercapture', lost, true);
      window.removeEventListener('blur', interrupt);
      window.removeEventListener('resize', interrupt);
    };
  }, [mode]);

  const closureBlocked = Boolean(bounds && draft && draft.points.length >= 3 && ringSelfIntersects(draft.points));

  function begin(next?: InternalMarkMode) {
    drag.current = undefined;
    setMode(next);
    setDraft(undefined);
    setError('');
  }

  function complete(mark = draft) {
    if (!mark || mark.points.length < (mark.mode === 'polygon' ? 3 : 2)) {
      setError(
        mark?.mode === 'polygon' ? 'Pick at least three points.' : 'Pick at least two points.',
      );
      return;
    }
    if (mark.mode === 'rectangle' || mark.mode === 'ellipse') {
      const [a, b] = mark.points;
      if (!a || !b || Math.abs(a.x - b.x) < 0.00001 || Math.abs(a.y - b.y) < 0.00001) {
        setError('Pick the opposite corner to give the shape width and height.');
        return;
      }
    }
    try {
      if (bounds) {
        if (ringSelfIntersects(mark.points)) throw new Error('The closing edge crosses the outline. Add another point.');
        const path = markPath(fixture, mark);
        if (!path.length || path.some((point, index) =>
          !contains(bounds.rings, point) && !onBoundary(bounds.rings, point) ||
          index > 0 && !segmentInside(bounds.rings, path[index - 1]!, point, true)))
          throw new Error('Keep the whole zone inside the highlighted area.');
      } else assertInternalGeometry(fixture, mark);
      onSave(mark);
      // Keep the tool active so several lines can be added in sequence.
      setDraft(undefined);
      setError('');
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(bounds && message.includes('outer rings overlap')
        ? 'Leave a gap between this outline and the existing fusing part.' : message);
    }
  }

  function removeLast() {
    setDraft((current) =>
      current && current.points.length > 1
        ? { ...current, points: current.points.slice(0, -1) }
        : undefined,
    );
    setError('');
  }

  function pointOnCanvas(event: PointerEvent<HTMLDivElement>, pieceId?: string, captured?: SVGGElement) {
    const snap = findSnap?.(event, pieceId);
    const target = snap?.group ?? captured ?? (event.target instanceof Element
      ? event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]') : null);
    if (!target || (pieceId && target.dataset.cadZeroConnectPiece !== pieceId)) return;
    const piece = fixture.pieces.find(
      ({ pieceId }) => pieceId === target.dataset.cadZeroConnectPiece,
    );
    const point = piece && (snap?.local ?? localPoint(event, target));
    if (!piece || !point) return;
    const rings = bounds?.pieceId === piece.pieceId ? bounds.rings : materialRings(piece);
    const onEdge = Boolean(snap && onBoundary(rings, point));
    if (!onEdge && !contains(rings, point)) return;
    return { point, piece, onEdge, group: target };
  }

  function closeTarget(event: PointerEvent<HTMLDivElement>, piece: Piece, group: SVGGElement) {
    if ((mode !== 'line' && mode !== 'polygon') || !draft || draft.points.length < 3) return;
    const matrix = group.getScreenCTM();
    if (!matrix) return;
    const first = draft.points[0]!;
    const point = fromPieceFraction(piece, first);
    const screen = new DOMPoint(point.x, -point.y).matrixTransform(matrix);
    if (Math.hypot(event.clientX - screen.x, event.clientY - screen.y) <= 8) return first;
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (drag.current) return true;
    if (!mode || (event.pointerType === 'touch' && !event.isPrimary) || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey)
      return false;
    const target = event.target instanceof Element && event.target.closest('[data-sheet-viewport]');
    if (!target) return false;
    const hit = pointOnCanvas(event, draft?.pieceId ?? bounds?.pieceId);
    if (!hit && !draft && !bounds) return false;
    event.preventDefault();
    event.stopPropagation();
    if (!hit) {
      setError(bounds ? 'Pick a point inside the highlighted area.' : 'Pick a point inside the same pattern piece.');
      return true;
    }
    if (draft && closeTarget(event, hit.piece, hit.group)) {
      complete({ ...draft, mode: 'polygon', beginsOnEdge: undefined });
      return true;
    }
    if ((draft?.points.length ?? 0) >= (bounds ? SPLINE_MAX_POINTS : 256)) {
      setError('Finish the outline before adding more points.');
      return true;
    }
    const last = draft?.points.at(-1);
    if ((bounds || dragCurves && mode === 'line') && last && !segmentInside(
      bounds?.rings ?? materialRings(hit.piece), fromPieceFraction(hit.piece, last), hit.point, Boolean(bounds),
    )) {
      setError('This segment leaves the piece. Add a point before the edge.');
      return true;
    }
    const nextPoint = toPieceFraction(hit.piece, hit.point);
    const previous = draft?.points.at(-1);
    if (previous && Math.hypot(previous.x - nextPoint.x, previous.y - nextPoint.y) < 0.00001)
      return true;
    const next = {
      id: draft?.id ?? uuidv4(),
      pieceId: hit.piece.pieceId,
      mode,
      beginsOnEdge: mode === 'line' && (hit.onEdge || draft?.beginsOnEdge) ? true : undefined,
      points: [...(draft?.points ?? []), nextPoint],
      tangentFractions: draft?.tangentFractions ? [...draft.tangentFractions, null] : undefined,
    };
    if (bounds && openPathSelfIntersects(next.points)) {
      setError('That edge crosses the outline. Pick another point.');
      return true;
    }
    setError('');
    if ((mode === 'rectangle' || mode === 'ellipse') && next.points.length === 2) complete(next);
    else {
      setDraft(next);
      if ((dragCurves && mode === 'line') || mode === 'rectangle' || mode === 'ellipse') {
        drag.current = {
          previous: draft, canvas: event.currentTarget,
          id: event.pointerId, on: hit.group, origin: [event.clientX, event.clientY], draft: next,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    }
    return true;
  }

  function editTangent(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId || active.draft.mode !== 'line') return false;
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === active.draft.pieceId);
    const point = localPoint(event, active.on);
    const last = active.draft.points.at(-1)!;
    if (piece && point && Math.hypot(event.clientX - active.origin[0], event.clientY - active.origin[1]) >= 3) {
      const end = toPieceFraction(piece, point);
      const values = active.draft.points.map((_, index) => active.draft.tangentFractions?.[index] ?? null);
      values[values.length - 1] = { x: end.x - last.x, y: end.y - last.y };
      setDraft({ ...active.draft, tangentFractions: values });
    }
    return true;
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, cancel = false) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return false;
    if (active.draft.mode === 'line') {
      if (cancel) setDraft(active.previous);
      else editTangent(event);
      drag.current = undefined;
      return true;
    }
    drag.current = undefined;
    if (cancel) {
      setDraft(active.previous);
      setError('');
      return true;
    }
    // A tap keeps the first corner for the two-tap workflow. Use the same
    // movement threshold as the outer shape tool.
    const distance = Math.hypot(event.clientX - active.origin[0], event.clientY - active.origin[1]);
    if (distance < 4) return true;
    const hit = pointOnCanvas(event, active.draft.pieceId, active.on);
    if (!hit) {
      setError('Pick the opposite corner inside the same pattern piece.');
      return true;
    }
    complete({ ...active.draft, points: [active.draft.points[0]!, toPieceFraction(hit.piece, hit.point)] });
    return true;
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (editTangent(event) || !draft || !preview.current) return;
    const hit = pointOnCanvas(event, draft.pieceId, drag.current?.on);
    if (!hit) {
      preview.current.removeAttribute('points');
      return;
    }
    const closure = closeTarget(event, hit.piece, hit.group);
    const cursor = closure ?? toPieceFraction(hit.piece, hit.point);
    const points =
      draft.mode === 'curve'
        ? [...draft.points.slice(-2), cursor]
        : draft.mode === 'polygon' && !bounds
          ? [draft.points[0]!, draft.points.at(-1)!, cursor]
          : [...draft.points.slice(-1), cursor];
    const tangentFractions = draft.tangentFractions
      ? [draft.tangentFractions.at(-1) ?? null, closure ? draft.tangentFractions[0] ?? null : null]
      : undefined;
    const path = markPath(fixture, { ...draft, points, tangentFractions });
    const rings = bounds?.rings ?? materialRings(hit.piece);
    const crossing = Boolean(bounds && (closure ? closureBlocked
      : openPathSelfIntersects([...draft.points, cursor])));
    const invalid = crossing || (bounds || dragCurves && draft.mode === 'line') && path.some((point, index) =>
      (!contains(rings, point) && !(bounds && onBoundary(rings, point)) &&
        !(hit.onEdge && index === path.length - 1) && !(draft.beginsOnEdge && index === 0)) ||
      index > 0 && !segmentInside(rings, path[index - 1]!, point, Boolean(bounds)));
    preview.current.setAttribute('stroke', invalid ? '#ad302b' : 'var(--color-highlightColor)');
    preview.current.setAttribute('points', ptsAttr(path));
  }

  return { mode, draft, error, preview, closureBlocked, begin, complete, removeLast, pick, move, finishDrag };
}

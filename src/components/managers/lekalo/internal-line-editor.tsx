import { useRef, useState, type PointerEvent } from 'react';
import {
  canvasHandleRadius,
  hasSheetSelectionModifier,
  ptsAttr,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  fromPieceFraction,
  internalCurveSamplesPerSegment,
  markPath,
  toPieceFraction,
  type PatternMark,
} from './pattern-marks';

type Piece = ShirtFixture['pieces'][number];

export function ShirtInternalLineEditor({
  fixture,
  piece,
  mark,
  unit,
  onChange,
}: {
  fixture: ShirtFixture;
  piece: Piece;
  mark: PatternMark;
  unit: number;
  onChange: (marks: readonly PatternMark[]) => void;
}) {
  const [preview, setPreview] = useState<PatternMark>();
  const drag = useRef<{ pointerId: number; index: number }>(null);
  const closed = mark.mode === 'polygon';
  const display = preview ?? mark;
  const nodes = display.points.map((point) => fromPieceFraction(piece, point));
  const path = markPath(fixture, display);
  const edges = Array.from({ length: nodes.length - (closed ? 0 : 1) }, (_, index) =>
    mark.mode === 'curve'
      ? path.slice(
          index * internalCurveSamplesPerSegment,
          (index + 1) * internalCurveSamplesPerSegment + 1,
        )
      : [nodes[index]!, nodes[(index + 1) % nodes.length]!],
  );

  function moveNode(index: number, position: ShirtPoint) {
    return {
      ...mark,
      points: mark.points.map((point, i) =>
        index === i ? toPieceFraction(piece, position) : point,
      ),
    };
  }

  function insertPoint(index: number) {
    const edge = edges[index];
    if (!edge || mark.points.length >= 256) return;
    const start = edge[0]!;
    const end = edge.at(-1)!;
    const mid =
      edge.length > 2
        ? edge[Math.floor(edge.length / 2)]!
        : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const points = [...mark.points];
    points.splice(index + 1, 0, toPieceFraction(piece, mid));
    onChange([{ ...mark, points }]);
  }

  function deleteNode(index: number) {
    const points = mark.points.filter((_, i) => i !== index);
    if (points.length < 2) onChange([]);
    else onChange([{ ...mark, points, mode: closed && points.length === 2 ? 'line' : mark.mode }]);
  }

  function deleteEdge(index: number) {
    const before = mark.points.slice(0, index + 1);
    const after = mark.points.slice(index + 1);
    if (closed) {
      onChange([{ ...mark, points: [...after, ...before], mode: 'line' }]);
      return;
    }
    const parts = [before, after].filter((points) => points.length >= 2);
    onChange(
      parts.map((points, i) => ({ ...mark, points, id: i === 0 ? mark.id : crypto.randomUUID() })),
    );
  }

  function movedMark(event: PointerEvent<SVGGElement>) {
    const gesture = drag.current;
    const matrix = event.currentTarget.getScreenCTM();
    if (gesture?.pointerId !== event.pointerId || !matrix) return undefined;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return moveNode(gesture.index, { x: p.x, y: -p.y });
  }

  function finish(event: PointerEvent<SVGGElement>, commit: boolean) {
    if (drag.current?.pointerId !== event.pointerId) return;
    const edited = commit ? movedMark(event) : undefined;
    drag.current = null;
    setPreview(undefined);
    if (edited) onChange([edited]);
    event.stopPropagation();
  }

  return (
    <g
      data-shirt-internal-line-editor={mark.id}
      onPointerMove={(event) => {
        if (drag.current?.pointerId !== event.pointerId) return;
        event.stopPropagation();
        setPreview(movedMark(event));
      }}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onLostPointerCapture={(event) => finish(event, false)}
    >
      <polyline
        points={ptsAttr(path)}
        fill='none'
        stroke='var(--color-highlightColor)'
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
        pointerEvents='none'
      />
      {edges.map((points, index) => (
        <polyline
          key={index}
          points={ptsAttr(points)}
          fill='none'
          stroke='transparent'
          strokeWidth={12}
          vectorEffect='non-scaling-stroke'
          pointerEvents='stroke'
          tabIndex={0}
          role='button'
          aria-label={`Internal segment ${index + 1}`}
          className='cursor-pointer outline-none focus:outline-none focus:stroke-highlightColor/30'
          onPointerDown={(event) => {
            if (event.button !== 0 || hasSheetSelectionModifier(event)) return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.focus({ preventScroll: true });
          }}
          onKeyDown={(event) => {
            if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
            if (event.code === 'KeyX') insertPoint(index);
            else if (['Delete', 'Backspace'].includes(event.key)) deleteEdge(index);
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
        />
      ))}
      {nodes.map(({ x, y }, index) => (
        <g key={index}>
        <circle
          cx={x}
          cy={-y}
          r={4.5 * unit}
          fill='transparent'
          pointerEvents='all'
          role='button'
          tabIndex={0}
          aria-label={`Internal point ${index + 1}`}
          className='peer cursor-move outline-none focus:outline-none'
          onPointerDown={(event) => {
            if (event.button !== 0 || hasSheetSelectionModifier(event)) return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.focus({ preventScroll: true });
            const parent = event.currentTarget.parentElement;
            if (!(parent instanceof SVGGElement)) return;
            drag.current = { pointerId: event.pointerId, index };
            parent.setPointerCapture(event.pointerId);
          }}
          onKeyDown={(event) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const step = event.shiftKey ? 5 : 1;
            const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
            const dy = event.key === 'ArrowDown' ? -step : event.key === 'ArrowUp' ? step : 0;
            if (dx || dy) onChange([moveNode(index, { x: x + dx, y: y + dy })]);
            else if (!event.repeat && ['Delete', 'Backspace'].includes(event.key))
              deleteNode(index);
            else if (!event.repeat && event.code === 'KeyX')
              insertPoint(Math.min(index, edges.length - 1));
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
        />
        <circle data-internal-point-mark='' cx={x} cy={-y} r={canvasHandleRadius(unit, 2.7)}
          fill='var(--color-bgColor)' stroke='var(--color-highlightColor)' strokeWidth={1.1}
          vectorEffect='non-scaling-stroke' pointerEvents='none' className='peer-focus-visible:fill-highlightColor' />
        </g>
      ))}
    </g>
  );
}

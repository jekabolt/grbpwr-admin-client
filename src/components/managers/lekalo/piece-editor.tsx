import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { CheckboxCommon, Button, Input, Text } from 'ui';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { edgeLengthGeometry, edgeLengthRuns, edgeLengthSpan, type EdgeLengthAnchor } from './edge-length';
import { canvasHandleRadius, spacedCanvasPoints } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { WorkspaceOutlineCurve } from './workspace-pieces';
import { importedCurvePreview, type CurveControl } from './imported-outline-curves';
import { mapShirtPiece, shirtPieceDimensions, type ShirtPieceEdit } from './piece-edits';

type Piece = ShirtFixture['pieces'][number];
type Move = ShirtPieceEdit['moves'][number];
type ContourVertex = Piece['contours'][number]['vertices'][number];
type Edge = { a: ContourVertex; b: ContourVertex };

function edgeLength({ a, b }: Edge) {
  return Math.hypot(b.pointMm.x - a.pointMm.x, b.pointMm.y - a.pointMm.y);
}

export function defaultPieceEdit(piece: Piece, name: string): ShirtPieceEdit {
  return { name, ...shirtPieceDimensions(piece), moves: [] };
}

export function ShirtPieceFields({
  edit,
  canSetAllowance = false,
  disabled,
  onApply,
  onRestore,
}: {
  edit: ShirtPieceEdit;
  canSetAllowance?: boolean;
  disabled: boolean;
  onApply: (edit: ShirtPieceEdit) => void;
  onRestore?: () => void;
}) {
  const id = useId();
  const [error, setError] = useState('');
  function commit(field: 'name' | 'allowanceMm', input: HTMLInputElement) {
    const value = input.value.trim();
    const next = field === 'name' ? value : Number(value);
    if ((edit[field] ?? 0) === next) return;
    const valid =
      field === 'name'
        ? !!value
        : Number(value) >= 0 && Number(value) <= 100;
    if (!valid) {
      input.value = input.defaultValue;
      setError(
        field === 'allowanceMm'
          ? 'Enter an allowance from 0 to 100 mm.'
          : 'Enter a piece name.',
      );
      return;
    }
    try {
      onApply({ ...edit, [field]: next });
      setError('');
    } catch (reason) {
      input.value = input.defaultValue;
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <div aria-label='Piece geometry' className='space-y-2'>
      <label className='block text-micro' htmlFor={`${id}-name`}>
        Name
        <Input
          key={edit.name}
          name={`${id}-name`}
          defaultValue={edit.name}
          maxLength={80}
          disabled={disabled}
          onBlur={(event: React.FocusEvent<HTMLInputElement>) =>
            commit('name', event.currentTarget)
          }
          onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              event.currentTarget.value = event.currentTarget.defaultValue;
              event.currentTarget.blur();
            }
          }}
        />
      </label>
      {canSetAllowance && (
        <label className='block text-micro' htmlFor={`${id}-allowance`}>
          Seam allowance (mm)
          <Input
            name={`${id}-allowance`}
            key={edit.allowanceMm ?? 0}
            type='number'
            min={0}
            max={100}
            step='any'
            defaultValue={edit.allowanceMm ?? 0}
            disabled={disabled}
            onBlur={(event: React.FocusEvent<HTMLInputElement>) =>
              commit('allowanceMm', event.currentTarget)
            }
            onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                event.currentTarget.value = event.currentTarget.defaultValue;
                event.currentTarget.blur();
              }
            }}
          />
        </label>
      )}
      {onRestore && (
        <Button type='button' size='xs' variant='underline' disabled={disabled} onClick={onRestore}>
          Restore original piece
        </Button>
      )}
      {error && (
        <Text component='p' role='alert' variant='errorLabel'>
          {error}
        </Text>
      )}
    </div>
  );
}

export function ShirtPieceHandles({
  original,
  displayed,
  edit,
  unit,
  onMove,
  onChangeLength,
  onEditPoint,
  canvas,
  active,
  onActivate,
  curves,
  lengthCurves,
  curvesInDisplaySpace,
  onAdjustCurve,
}: {
  original: Piece;
  displayed: Piece;
  edit: ShirtPieceEdit;
  unit: number;
  onMove: (move: Move) => void;
  onChangeLength: (move: Move, targetMm: number) => void;
  canvas: HTMLDivElement | null;
  active: boolean;
  onActivate: () => void;
  curves?: readonly WorkspaceOutlineCurve[];
  lengthCurves?: readonly WorkspaceOutlineCurve[];
  curvesInDisplaySpace?: boolean;
  onAdjustCurve: (index: number, handle: CurveControl, point: ShirtPoint) => void;
  onEditPoint?: (id: string, operation: 'split' | 'delete') => void;
}) {
  const [drag, setDrag] = useState<Move>();
  const [curveError, setCurveError] = useState<string>();
  const [selection, setSelection] = useState<{
    vertexId: string;
    endVertexId?: string;
    lengthEdge?: { startId: string; endId: string };
    left: number;
    top: number;
  }>();
  const [lengthInput, setLengthInput] = useState<string>();
  const [lengthAnchor, setLengthAnchor] = useState<EdgeLengthAnchor>('start');
  const [lockNeighbors, setLockNeighbors] = useState(false);
  const [lengthError, setLengthError] = useState<string>();
  const lengthFormRef = useRef<HTMLFormElement>(null);
  const lengthFieldRef = useRef<HTMLInputElement>(null);
  const lengthKeyboardEdge = useRef<SVGLineElement>(null);
  const focusLengthField = useRef(false);
  const selectedLengthEdgeRef = useRef<SVGGElement>(null);
  const pointer = useRef<{
    id: number; x: number; y: number; clientX: number; clientY: number;
    vertexId: string; edge?: Edge; radius: number; target: SVGGElement;
  }>(null);
  const vertices = displayed.contours[0].vertices;
  const lengthRuns = useMemo(() => edgeLengthRuns(vertices, lengthCurves), [vertices, lengthCurves]);
  const gripRadius = canvasHandleRadius(unit, 2.8);
  const hitRadius = 4.5 * unit;
  const canMove = edit.moves.length < 100;
  const map = drag ? mapShirtPiece(original, { ...edit, moves: [...edit.moves, drag] }) : undefined;
  const positions = map
    ? original.contours[0].vertices.map(({ vertexId, pointMm, normalizedArc }) => ({
        vertexId,
        pointMm: map(pointMm),
        normalizedArc,
      }))
    : vertices;
  const visible = new Set<number>();
  for (let i = 0; i < 32; i++) {
    const near = vertices.findIndex(({ normalizedArc }) => normalizedArc >= i / 32);
    if (near >= 0) visible.add(near);
  }
  for (const [i, { pointMm: point }] of vertices.entries()) {
    const previous = vertices[(i - 1 + vertices.length) % vertices.length]!.pointMm;
    const next = vertices[(i + 1) % vertices.length]!.pointMm;
    const a = { x: point.x - previous.x, y: point.y - previous.y };
    const b = { x: next.x - point.x, y: next.y - point.y };
    const cosine = (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y));
    if (cosine < 0.8) visible.add(i);
  }

  const selectedIndex = vertices.findIndex((vertex) => vertex.vertexId === selection?.vertexId);
  const selectedEndIndex = vertices.findIndex((vertex) => vertex.vertexId === selection?.endVertexId);
  const markerCandidates = onEditPoint && positions.length <= 64
    ? positions.map((_, index) => index)
    : [...visible];
  const curveAnchors = curves?.flatMap(({ startId, endId }) =>
    [startId, endId].map((id) => vertices.findIndex(({ vertexId }) => vertexId === id)),
  ) ?? [];
  const shownMarkers = spacedCanvasPoints(
    positions.map(({ pointMm }) => pointMm),
    [selectedIndex, selectedEndIndex, ...curveAnchors, ...markerCandidates],
    6 * unit,
  );
  const selectedStart = vertices[selectedIndex];
  const selectedEnd = vertices.find((vertex) => vertex.vertexId === selection?.endVertexId);
  const selectedEdge = selectedStart && selectedEnd && { a: selectedStart, b: selectedEnd };
  const lengthEdge = selection?.lengthEdge;
  const lengthVertices = lengthEdge && edgeLengthSpan(vertices, lengthEdge.startId, lengthEdge.endId);
  const lengthPoints = lengthVertices?.map(({ pointMm }) => pointMm);
  const measure = lengthPoints && polylineLength(lengthPoints);
  const inputValue = lengthInput ?? (measure ? String(Number(measure.toFixed(2))) : '');
  const targetMm = Number(inputValue);
  const validLength = Number.isFinite(targetMm) && targetMm >= 1 && targetMm <= 2000;
  const resize = validLength && measure && Math.abs(targetMm - measure) > 0.005
    ? { scale: targetMm / measure, anchor: lengthAnchor, lockNeighbors: lockNeighbors ? true as const : undefined }
    : undefined;
  const previewGeometry = resize && lengthPoints ? edgeLengthGeometry(lengthPoints, resize) : undefined;
  const previewPoints = previewGeometry && lengthPoints?.map((point) => previewGeometry.resize(point));

  useLayoutEffect(() => {
    const form = lengthFormRef.current;
    const edge = selectedLengthEdgeRef.current;
    if (!canvas || !form || !edge || !selection) return;
    const table = canvas.getBoundingClientRect();
    const outline = edge.getBoundingClientRect();
    const { width, height } = form.getBoundingClientRect();
    const toolbar = canvas.querySelector('[data-lekalo-canvas-tools]')?.getBoundingClientRect();
    const views = canvas.closest('main')?.querySelector('[aria-label="Workspace view"]')?.getBoundingClientRect();
    const viewBottom = views && views.height ? Math.min(table.bottom, views.top - 8) : table.bottom;
    const usableTop = toolbar && toolbar.height ? Math.max(8, toolbar.bottom - table.top + 8) : 8;
    const usableBottom = Math.max(8, viewBottom - table.top - height - 8);
    const clampX = (value: number) => Math.max(8, Math.min(table.width - width - 8, value));
    const clampY = (value: number) => Math.min(usableBottom, Math.max(Math.min(usableTop, usableBottom), value));
    const left = outline.left - table.left - 10;
    const right = outline.right - table.left + 10;
    const top = outline.top - table.top - 10;
    const bottom = outline.bottom - table.top + 10;
    const centeredX = clampX(selection.left - width / 2);
    const centeredY = clampY(selection.top - height / 2);
    const candidates = [
      { x: clampX(right), y: centeredY },
      { x: clampX(left - width), y: centeredY },
      { x: centeredX, y: clampY(bottom) },
      { x: centeredX, y: clampY(top - height) },
    ];
    const overlap = ({ x, y }: (typeof candidates)[number]) =>
      Math.max(0, Math.min(x + width, right) - Math.max(x, left)) *
      Math.max(0, Math.min(y + height, bottom) - Math.max(y, top));
    const at = candidates.reduce((best, candidate) => overlap(candidate) < overlap(best) ? candidate : best);
    form.style.left = `${at.x}px`;
    form.style.top = `${at.y}px`;
    if (focusLengthField.current) {
      focusLengthField.current = false;
      lengthFieldRef.current?.focus({ preventScroll: true });
    }
  });

  function selectOutlineEdge(vertexId: string, endVertexId: string | undefined, x: number, y: number) {
    const area = canvas?.getBoundingClientRect();
    const index = vertices.findIndex((vertex) => vertex.vertexId === vertexId);
    onActivate();
    setCurveError(undefined);
    setLengthError(undefined);
    setLengthInput(undefined);
    setSelection({ vertexId, endVertexId,
      lengthEdge: endVertexId ? lengthRuns.get(index) ?? { startId: vertexId, endId: endVertexId } : undefined,
      left: x - (area?.left ?? 0), top: y - (area?.top ?? 0) });
  }

  useEffect(() => {
    if (!active && !selection) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || (!pointer.current && !selection)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const active = pointer.current;
      pointer.current = null;
      if (active?.target.hasPointerCapture(active.id)) active.target.releasePointerCapture(active.id);
      setDrag(undefined);
      if (!active) {
        setSelection(undefined);
        if (lengthKeyboardEdge.current?.isConnected) {
          lengthKeyboardEdge.current.focus({ preventScroll: true });
        } else if (lengthFormRef.current?.contains(document.activeElement)) {
          canvas?.focus({ preventScroll: true });
        }
        lengthKeyboardEdge.current = null;
      }
    }
    function clearOutside(event: globalThis.PointerEvent) {
      if (!(event.target instanceof Element) ||
        event.target.closest('[data-shirt-edge-length],[data-shirt-inline-edit]')) return;
      setSelection(undefined);
      setCurveError(undefined);
    }
    window.addEventListener('keydown', escape, true);
    window.addEventListener('pointerdown', clearOutside, true);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('pointerdown', clearOutside, true);
    };
  }, [selection, active, canvas]);

  function pointerPoint(event: PointerEvent<SVGGElement>) {
    const matrix = event.currentTarget.getScreenCTM();
    return matrix && new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }
  function moveAt(event: PointerEvent<SVGGElement>) {
    const start = pointer.current;
    const position = pointerPoint(event);
    if (!start || start.id !== event.pointerId || !position ||
        Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 3) return;
    let dx = position.x - start.x;
    let dy = start.y - position.y;
    if (start.edge && event.altKey) {
      const length = edgeLength(start.edge);
      const nx = (start.edge.a.pointMm.y - start.edge.b.pointMm.y) / length;
      const ny = (start.edge.b.pointMm.x - start.edge.a.pointMm.x) / length;
      const normal = dx * nx + dy * ny;
      dx = normal * nx;
      dy = normal * ny;
    }
    const factor = Math.min(1, start.radius / (2 * Math.hypot(dx, dy)));
    return {
      vertexId: start.vertexId, endVertexId: start.edge?.b.vertexId,
      dx: dx * factor, dy: dy * factor, radius: start.radius,
    };
  }
  function finish(event: PointerEvent<SVGGElement>, commit: boolean) {
    if (pointer.current?.id !== event.pointerId) return;
    event.stopPropagation();
    const move = commit ? moveAt(event) : undefined;
    pointer.current = null;
    setDrag(undefined);
    if (move && Math.hypot(move.dx, move.dy) > 0.05) onMove(move);
  }

  return (
    <g
      data-shirt-inline-edit=''
      aria-label='Inline contour editing'
      onPointerDown={(event) => {
        if (
          event.button !== 0 ||
          event.shiftKey ||
          event.ctrlKey ||
          event.metaKey ||
          !canMove ||
          !(event.target instanceof Element)
        )
          return;
        const edgeStart = event.target.getAttribute('data-edit-edge-start');
        const edgeEnd = event.target.getAttribute('data-edit-edge-end');
        const vertexId = event.target.getAttribute('data-contour-point') ?? edgeStart;
        const point = pointerPoint(event);
        if (!vertexId || !point) return;
        const a = edgeStart && vertices.find((vertex) => vertex.vertexId === edgeStart);
        const b = edgeEnd && vertices.find((vertex) => vertex.vertexId === edgeEnd);
        const edge = a && b ? { a, b } : undefined;
        const vertex = a || vertices.find((item) => item.vertexId === vertexId);
        if (!vertex) return;
        lengthKeyboardEdge.current = null;
        selectOutlineEdge(vertex.vertexId, edge?.b.vertexId, event.clientX, event.clientY);
        event.preventDefault();
        event.stopPropagation();
        pointer.current = {
          id: event.pointerId,
          x: point.x,
          y: point.y,
          clientX: event.clientX,
          clientY: event.clientY,
          vertexId,
          edge,
          target: event.currentTarget,
          radius: Math.max(12, Math.min(edit.widthMm, edit.heightMm) / 3),
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onClick={(event) => {
        if ((event.target as Element).closest('[data-edit-edge-start],[data-contour-point]') &&
          !event.shiftKey && !event.ctrlKey && !event.metaKey) event.stopPropagation();
      }}
      onPointerMove={(event) => {
        if (pointer.current?.id !== event.pointerId) return;
        event.stopPropagation();
        setDrag(moveAt(event));
      }}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onLostPointerCapture={(event) => finish(event, false)}
    >
      {(active || drag) && <polygon
        data-shirt-edit-contour=''
        points={positions.map(({ pointMm: { x, y } }) => `${x},${-y}`).join(' ')}
        fill='none'
        stroke='var(--color-highlightColor)'
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
        pointerEvents='none'
      />}
      {canMove && positions.map((a, i) => {
        const b = positions[(i + 1) % positions.length]!;
        const keyboardEdge = active && lengthRuns.get(i)?.startId === a.vertexId;
        return (
          <line key={a.vertexId} x1={a.pointMm.x} y1={-a.pointMm.y} x2={b.pointMm.x} y2={-b.pointMm.y}
            data-edit-edge-start={a.vertexId} data-edit-edge-end={b.vertexId}
            role={keyboardEdge ? 'button' : undefined} tabIndex={keyboardEdge ? 0 : undefined}
            aria-label={keyboardEdge ? `Select outline edge at point ${i + 1}` : undefined}
            onKeyDown={keyboardEdge ? (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              const bounds = event.currentTarget.getBoundingClientRect();
              lengthKeyboardEdge.current = event.currentTarget;
              focusLengthField.current = true;
              selectOutlineEdge(a.vertexId, b.vertexId, bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
            } : undefined}
            stroke='transparent' strokeWidth={9} vectorEffect='non-scaling-stroke' pointerEvents='stroke'
            className='cursor-move touch-none focus-visible:stroke-highlightColor' />
        );
      })}
      {lengthPoints && !drag && (
        <g ref={selectedLengthEdgeRef} pointerEvents='none'>
          <polyline data-selected-contour-edge='' points={lengthPoints.map(({ x, y }) => `${x},${-y}`).join(' ')}
            fill='none' stroke='var(--color-textColor)' strokeWidth={2}
            strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
          {previewPoints && (
            <polyline data-edge-length-preview='' points={previewPoints.map(({ x, y }) => `${x},${-y}`).join(' ')}
              fill='none' stroke='var(--color-highlightColor)' strokeWidth={2.5} strokeDasharray='5 3'
              strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
          )}
          {[lengthPoints[0]!, lengthPoints.at(-1)!].map(({ x, y }, index) => (
            <g key={index} data-selected-edge-end={index === 0 ? 'A' : 'B'}>
              <circle cx={x} cy={-y} r={3.5 * unit} fill='var(--color-textColor)'
                stroke='var(--color-bgColor)' strokeWidth={1.3} vectorEffect='non-scaling-stroke' />
              <text x={x + 6 * unit} y={-y - 5 * unit} fontSize={10 * unit}
                fill='var(--color-textColor)' stroke='var(--color-bgColor)' strokeWidth={3 * unit}
                paintOrder='stroke' fontWeight={700}>{index === 0 ? 'A' : 'B'}</text>
            </g>
          ))}
        </g>
      )}
      {active && selection && curves?.map((curve, index) => {
        const start = vertices.findIndex((vertex) => vertex.vertexId === curve.startId);
        const end = vertices.findIndex((vertex) => vertex.vertexId === curve.endId);
        if (start < 0 || end < 0 || selectedIndex < 0) return null;
        const count = vertices.length;
        const span = (end - start + count) % count;
        const offset = (selectedIndex - start + count) % count;
        if (offset > span || (selectedEdge && offset === span)) return null;
        const map = curvesInDisplaySpace ? undefined : mapShirtPiece(original, edit);
        const a = vertices[start]!.pointMm;
        const b = vertices[end]!.pointMm;
        return <ContourCurveHandles key={curve.startId} a={a} b={b}
          controlA={map ? map(curve.startControl) : curve.startControl}
          controlB={map ? map(curve.endControl) : curve.endControl}
          previewPath={curvesInDisplaySpace ? (handle, point) => importedCurvePreview(original, displayed, curve, handle, point) : undefined}
          unit={unit} index={index}
          showStart={Boolean(selectedEdge) || offset < span}
          showEnd={Boolean(selectedEdge) || offset > 0}
          onCommit={(curveIndex, handle, point) => {
            try {
              onAdjustCurve(curveIndex, handle, point);
              setCurveError(undefined);
            } catch (reason) {
              setCurveError(reason instanceof Error ? reason.message : String(reason));
            }
          }} />;
      })}
      {canvas && selection && curveError && createPortal(
        <Text component='p' role='alert' variant='errorLabel'
          className='pointer-events-none absolute z-30 max-w-60 border border-borderColor bg-bgColor px-2 py-1'
          style={{ left: `clamp(8px, ${selection.left + 12}px, calc(100% - 248px))`,
            top: `clamp(8px, ${selection.top - 36}px, calc(100% - 60px))` }}>
          {curveError}
        </Text>, canvas,
      )}
      {canvas && lengthEdge && measure && selection && !drag && createPortal(
        <form ref={lengthFormRef} data-shirt-edge-length='' aria-label='Change length' noValidate
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          className='absolute z-20 grid w-60 max-w-[calc(100%-var(--spacing)*4)] gap-2 border border-borderColor bg-bgColor p-2 text-micro'
          onSubmit={(event) => {
            event.preventDefault();
            if (!validLength) { setLengthError('Enter a length from 1 to 2,000 mm.'); return; }
            if (!resize) return;
            try {
              const radius = Math.min(2000, Math.max(12, Math.min(70, measure / 3), Math.abs(targetMm - measure) * 2));
              onChangeLength({ vertexId: lengthEdge.startId, endVertexId: lengthEdge.endId,
                edgeLength: resize, dx: 0, dy: 0, radius }, targetMm);
              setLengthInput(undefined);
              setLengthError(undefined);
            } catch (reason) {
              setLengthError(reason instanceof Error ? reason.message : String(reason));
            }
          }}>
          <div className='flex items-end gap-2'>
            <label className='grow'>Length (mm)
              <Input ref={lengthFieldRef} type='number' value={inputValue} min={1} max={2000} step='any' required
                aria-invalid={Boolean(lengthError) || undefined}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                  setLengthInput(event.currentTarget.value);
                  setLengthError(undefined);
                }} />
            </label>
            <Button type='submit' size='xs' variant='main' className='min-h-6'>Set length</Button>
          </div>
          <div className='flex flex-wrap gap-1' role='group' aria-label='Length direction'>
            {([['start', 'Fix A'], ['end', 'Fix B'], ['center', 'Move both']] as const).map(([anchor, label]) => (
              <Button key={anchor} type='button' size='xs'
                variant={lengthAnchor === anchor ? 'main' : 'secondary'} aria-pressed={lengthAnchor === anchor}
                className='min-h-6 normal-case!'
                onClick={() => { setLengthAnchor(anchor); setLengthError(undefined); }}>{label}</Button>
            ))}
          </div>
          <label className='flex items-center gap-2'>
            <CheckboxCommon checked={lockNeighbors} onChange={(nextChecked) => {
              setLockNeighbors(nextChecked);
              setLengthError(undefined);
            }} />
            Keep neighbouring outline points
          </label>
          {lengthError && <Text component='p' role='alert' size='micro'>{lengthError}</Text>}
        </form>, canvas,
      )}
      {onEditPoint &&
        positions.map(({ vertexId, pointMm: a }, i) => {
          const b = positions[(i + 1) % positions.length]!.pointMm;
          if (positions.length > 64 || Math.hypot(b.x - a.x, b.y - a.y) < gripRadius * 5)
            return null;
          return (
            <circle
              key={vertexId}
              data-contour-segment={vertexId}
              aria-label={`Insert point on segment ${i + 1}`}
              role='button'
              tabIndex={0}
              cx={(a.x + b.x) / 2}
              cy={-(a.y + b.y) / 2}
              r={gripRadius * 0.8}
              fill='var(--color-bgColor)'
              stroke='var(--color-highlightColor)'
              vectorEffect='non-scaling-stroke'
              className='cursor-copy outline-none focus:outline-none focus-visible:stroke-textColor'
              onPointerDown={(event) => {
                if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
                event.stopPropagation();
              }}
              onClick={(event) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey) return;
                event.stopPropagation();
                onEditPoint(vertexId, 'split');
              }}
              onKeyDown={(event) => {
                if (!['x', 'enter', ' '].includes(event.key.toLowerCase())) return;
                event.preventDefault();
                event.stopPropagation();
                onEditPoint(vertexId, 'split');
              }}
            >
              <title>Insert point</title>
            </circle>
          );
        })}
      {(canMove || onEditPoint) &&
        positions.map(
          ({ vertexId, pointMm: { x, y } }, i) =>
            shownMarkers.has(i) && (
              <g key={vertexId} className='group/contour-point'>
              <rect
                data-contour-point={vertexId}
                aria-label={`Contour point ${i + 1}`}
                role='button'
                tabIndex={active ? 0 : -1}
                aria-hidden={!active || undefined}
                x={x - hitRadius}
                y={-y - hitRadius}
                width={hitRadius * 2}
                height={hitRadius * 2}
                fill='transparent'
                pointerEvents='all'
                className='peer cursor-move touch-none outline-none focus:outline-none'
                onKeyDown={(event) => {
                  if (
                    onEditPoint &&
                    ['x', 'delete', 'backspace'].includes(event.key.toLowerCase()) &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.altKey
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    onEditPoint(vertexId, event.key.toLowerCase() === 'x' ? 'split' : 'delete');
                    return;
                  }
                  if (!canMove) return;
                  const step = event.shiftKey ? 5 : 1;
                  const dx =
                    event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
                  const dy = event.key === 'ArrowDown' ? -step : event.key === 'ArrowUp' ? step : 0;
                  if (!dx && !dy) return;
                  event.preventDefault();
                  event.stopPropagation();
                  onMove({
                    vertexId,
                    dx,
                    dy,
                    radius: Math.max(12, Math.min(edit.widthMm, edit.heightMm) / 3),
                  });
                }}
              />
              {(!selectedEdge || (vertexId !== selectedStart?.vertexId && vertexId !== selectedEnd?.vertexId)) && (
                <circle data-contour-point-mark='' cx={x} cy={-y} r={gripRadius}
                  fill={selection?.vertexId === vertexId ? 'var(--color-highlightColor)' : 'var(--color-bgColor)'}
                  stroke='var(--color-highlightColor)' strokeWidth={1.1}
                  vectorEffect='non-scaling-stroke' pointerEvents='none'
                  className={active
                    ? 'peer-focus-visible:stroke-textColor peer-focus-visible:[stroke-width:2]'
                    : 'opacity-0 peer-hover:opacity-100'} />
              )}
              </g>
            ),
        )}
    </g>
  );
}

function ContourCurveHandles({ a, b, controlA, controlB, unit, index, showStart, showEnd, onCommit, previewPath }: {
  a: ShirtPoint; b: ShirtPoint; controlA: ShirtPoint; controlB: ShirtPoint; unit: number; index: number;
  showStart: boolean; showEnd: boolean;
  previewPath?: (handle: CurveControl, point: ShirtPoint) => string | undefined;
  onCommit: (index: number, handle: CurveControl, point: ShirtPoint) => void;
}) {
  const pointer = useRef<{
    id: number; handle: CurveControl; anchor: ShirtPoint; target: SVGCircleElement;
    clientX: number; clientY: number; transform: DOMMatrix;
  } | undefined>(undefined);
  const [preview, setPreview] = useState<{ handle: CurveControl; point: ShirtPoint }>();
  useEffect(() => {
    function cancel(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !pointer.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const { id, target } = pointer.current;
      pointer.current = undefined;
      if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
      setPreview(undefined);
    }
    window.addEventListener('keydown', cancel, true);
    return () => window.removeEventListener('keydown', cancel, true);
  }, []);
  const c1 = preview?.handle === 'startControl' ? preview.point : controlA;
  const c2 = preview?.handle === 'endControl' ? preview.point : controlB;
  return (
    <g>
      {preview && <path
        data-imported-curve-preview={previewPath ? '' : undefined}
        d={previewPath?.(preview.handle, preview.point) ?? `M${a.x},${-a.y} C${c1.x},${-c1.y} ${c2.x},${-c2.y} ${b.x},${-b.y}`}
        fill='none' stroke='var(--color-highlightColor)' strokeWidth={2} vectorEffect='non-scaling-stroke' pointerEvents='none'
      />}
      {([
        { anchor: a, control: c1, handle: 'startControl', show: showStart },
        { anchor: b, control: c2, handle: 'endControl', show: showEnd },
      ] as const).map(({ anchor, control, handle, show }) => {
        if (!show || (Math.hypot(anchor.x - control.x, anchor.y - control.y) < 0.1 && preview?.handle !== handle)) return null;
        function position(event: PointerEvent<SVGCircleElement>) {
          const state = pointer.current;
          if (!state || Math.hypot(event.clientX - state.clientX, event.clientY - state.clientY) < 3) return;
          const start = new DOMPoint(state.clientX, state.clientY).matrixTransform(state.transform);
          const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(state.transform);
          return { x: state.anchor.x + point.x - start.x, y: state.anchor.y + start.y - point.y };
        }
        return (
          <g key={handle}>
            <line x1={anchor.x} x2={control.x} y1={-anchor.y} y2={-control.y}
              stroke='var(--color-highlightColor)' strokeDasharray='3 2' vectorEffect='non-scaling-stroke' pointerEvents='none' />
            <circle
              data-draft-curve-handle={handle} role='button' tabIndex={0} aria-label={`Curve ${index + 1} ${handle === 'startControl' ? 'start' : 'end'} handle`}
              cx={control.x} cy={-control.y} r={5 * unit}
              fill='transparent' className='peer cursor-move touch-none outline-none focus:outline-none'
              onPointerDown={(event) => {
                if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return;
                event.preventDefault();
                event.stopPropagation();
                const transform = event.currentTarget.getScreenCTM()?.inverse();
                if (!transform) return;
                const { pointerId, clientX, clientY } = event;
                pointer.current = { id: pointerId, handle, anchor: control, target: event.currentTarget, clientX, clientY, transform };
                setPreview(undefined);
                event.currentTarget.setPointerCapture(pointerId);
              }}
              onPointerMove={(event) => {
                if (pointer.current?.id !== event.pointerId) return;
                event.stopPropagation();
                const point = position(event);
                if (point) setPreview({ handle, point });
              }}
              onPointerUp={(event) => {
                const state = pointer.current;
                if (!state || state.id !== event.pointerId) return;
                event.stopPropagation();
                const point = position(event);
                pointer.current = undefined;
                setPreview(undefined);
                if (point && Math.hypot(point.x - state.anchor.x, point.y - state.anchor.y) > 0.1)
                  onCommit(index, handle, point);
              }}
              onLostPointerCapture={() => { pointer.current = undefined; setPreview(undefined); }}
              onClick={(event) => { if (!event.shiftKey && !event.ctrlKey && !event.metaKey) event.stopPropagation(); }}
              onKeyDown={(event) => {
                const delta = ({ ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,1], ArrowDown: [0,-1] } as Record<string, [number, number]>)[event.key];
                if (!delta) return;
                event.preventDefault();
                event.stopPropagation();
                const step = event.shiftKey ? 5 : 1;
                onCommit(index, handle, { x: control.x + delta[0]*step, y: control.y + delta[1]*step });
              }}
            />
            <circle data-draft-curve-handle-mark={handle} cx={control.x} cy={-control.y}
              r={canvasHandleRadius(unit, 3.2)} stroke='var(--color-highlightColor)' fill='var(--color-bgColor)'
              vectorEffect='non-scaling-stroke' pointerEvents='none' className='peer-focus-visible:stroke-textColor' />
          </g>
        );
      })}
    </g>
  );
}

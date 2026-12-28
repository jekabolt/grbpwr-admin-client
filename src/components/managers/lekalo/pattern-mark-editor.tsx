import { v4 as uuidv4 } from 'uuid';
import { useId, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Button, Input, Select, Text } from 'ui';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { reinforcementLabel, reinforcementShape } from './reinforcement';
import { LabelGlyph } from './garment-label-panel';
import { HardwareGlyph } from './hardware-panel';
import { casingFace } from './waistband';
import {
  constructionMarkModes,
  fromPieceFraction,
  markLabel,
  markPath,
  patternMarkControls,
  toPieceFraction,
  type PatternMark,
  type PatternMarkMode,
} from './pattern-marks';

function pointsAttr(points: readonly ShirtPoint[]) {
  return points.map(({ x, y }) => `${x},${-y}`).join(' ');
}

export function ShirtMarkOverlay({
  fixture,
  mark,
  radius,
  selected,
  allowPieceDrag = false,
  onSelect,
  onBeginLabelTurn,
  showText = true,
  unit,
}: {
  fixture: ShirtFixture;
  mark: PatternMark;
  radius: number;
  unit?: number;
  selected?: boolean;
  allowPieceDrag?: boolean;
  onSelect?: () => void;
  onBeginLabelTurn?: (event: PointerEvent<SVGCircleElement>) => void;
  showText?: boolean;
}) {
  const points = markPath(fixture, mark);
  const a = points[0];
  if (!a) return null;
  const landmark = mark.placementKind === 'landmark' && unit;
  if (landmark) {
    const name = mark.text || 'Landmark';
    const linked = Boolean(mark.pointBindings?.length);
    const relation = linked ? patternMarkControls(fixture, mark).results[0]?.geometry : undefined;
    const dx = relation ? relation.target.x - relation.base.x : 0;
    const dy = relation ? relation.target.y - relation.base.y : 0;
    const labelOnLeft = dx < 0 && Math.abs(dx) >= Math.abs(dy);
    const labelBelow = dy < 0 && Math.abs(dy) > Math.abs(dx);
    return <g data-cad-pattern-mark={mark.id} data-workbench-landmark=''
      role={onSelect || selected ? 'button' : undefined}
      aria-label={onSelect || selected ? 'Select ' + name : undefined}
      aria-pressed={onSelect || selected ? Boolean(selected) : undefined}
      tabIndex={onSelect || selected ? 0 : undefined}
      className='group/landmark outline-none'
      onClick={onSelect ? (event) => { event.stopPropagation(); onSelect(); } : undefined}
      onKeyDown={onSelect ? (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault(); event.stopPropagation(); onSelect();
      } : undefined}>
      <circle data-landmark-target='' cx={a.x} cy={-a.y} r={11 * unit}
        fill='transparent' pointerEvents={onSelect || selected ? 'all' : 'none'}
        className={linked ? 'cursor-pointer' : 'cursor-move'} />
      <circle data-landmark-dot='' cx={a.x} cy={-a.y} r={3 * unit}
        fill={selected ? 'var(--color-highlightColor)' : 'var(--color-bgColor)'}
        stroke='var(--color-highlightColor)' strokeWidth={1.4} vectorEffect='non-scaling-stroke'
        className='group-focus-visible/landmark:fill-highlightColor' pointerEvents='none' />
      {(showText || selected) && <text
        x={a.x + (labelOnLeft ? -7 : 7) * unit} y={-a.y + (labelBelow ? 13 : -5) * unit}
        textAnchor={labelOnLeft ? 'end' : 'start'} fontSize={10 * unit} strokeWidth={2 * unit} paintOrder='stroke'
        stroke='var(--color-bgColor)' fill='var(--color-textColor)' pointerEvents='none'>{name}</text>}
    </g>;
  }
  const casing = casingFace(fixture, mark);
  const label = mark.waistband?.kind ?? mark.garmentLabel?.kind ?? mark.hardware?.kind ?? (mark.reinforcement && reinforcementLabel(mark.reinforcement)) ?? markLabel(mark, points);
  let region: readonly ShirtPoint[] = [];
  if (mark.reinforcement && points.length > 1) {
    try { region = reinforcementShape(fixture, mark.pieceId, mark.reinforcement, points); } catch { /* Invalid after contour edit. */ }
  }
  const construction = constructionMarkModes.some((mode) => mark.mode === mode);
  const selectable = onSelect !== undefined || selected;
  const displayLabel = showText && !mark.garmentLabel && !casing && (selected || (!mark.stitchMm && !construction));
  return (
    <g
      pointerEvents={onSelect || (selected && (mark.hardware || mark.garmentLabel || mark.mode === 'drill')) ? 'visiblePainted' : 'none'}
      data-cad-pattern-mark={mark.id}
      data-pattern-mark-piece-drag={allowPieceDrag && onSelect ? '' : undefined}
      data-construction-guideline={mark.guideline || undefined}
      role={selectable ? 'button' : undefined}
      tabIndex={selectable ? 0 : undefined}
      aria-label={selectable ? `Select ${label || 'pattern mark'}` : undefined}
      aria-pressed={selectable ? Boolean(selected) : undefined}
      className={selectable ? 'group/pattern-mark outline-none focus:outline-none' : undefined}
      style={onSelect ? { cursor: 'pointer' } : undefined}
      onPointerDown={
        onSelect && !allowPieceDrag
          ? (event) => {
              if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return;
              event.preventDefault();
              event.stopPropagation();
            }
          : undefined
      }
      onClick={
        onSelect
          ? (event) => {
              if (event.shiftKey || event.ctrlKey || event.metaKey) return;
              event.stopPropagation();
              onSelect();
            }
          : undefined
      }
      onKeyDown={
        onSelect
          ? (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              onSelect();
            }
          : undefined
      }
    >
      {casing && <polygon
        data-waistband-casing=''
        points={pointsAttr(casing.outline)}
        fill={casing.waistband.fabricColor ?? 'var(--color-highlightColor)'}
        fillOpacity={casing.waistband.fabricColor ? 0.4 : 0.07}
        stroke={selected ? 'var(--color-highlightColor)' : 'none'}
        strokeWidth={2} vectorEffect='non-scaling-stroke' />}
      {mark.garmentLabel && <LabelGlyph value={mark.garmentLabel} point={a} selected={selected} onBeginTurn={onBeginLabelTurn} />}
      {mark.hardware && <HardwareGlyph value={mark.hardware} point={a} selected={selected} />}
      {mark.reinforcement && region.length > 2 && <polygon
        data-finishing-reinforcement={mark.reinforcement.kind}
        points={pointsAttr(region)} fill={mark.reinforcement.color} fillOpacity={0.29}
        stroke={selected ? 'var(--color-highlightColor)' : mark.reinforcement.color}
        strokeWidth={selected ? 2 : 1} vectorEffect='non-scaling-stroke' />}
      {!mark.reinforcement && points.length > 1 && (
        <polyline
          points={pointsAttr(points)}
          fill='none'
          className='group-focus-visible/pattern-mark:stroke-highlightColor'
          stroke={
            selected || (label && displayLabel)
              ? 'var(--color-highlightColor)'
              : mark.guideline
                ? 'var(--color-highlightColor)'
                : mark.stitchMm
                ? mark.stitchFinish?.color ?? 'var(--color-textColor)'
                : 'transparent'
          }
          strokeWidth={selected ? 3 : mark.guideline || label ? 2 : 10}
          strokeDasharray={mark.guideline ? '5 4' : mark.stitchMm ? '3 2' : undefined}
          vectorEffect='non-scaling-stroke'
        />
      )}
      <circle
        cx={a.x}
        cy={-a.y}
        r={radius / 3}
        className='group-focus-visible/pattern-mark:fill-highlightColor'
        fill={displayLabel && (selected || label) ? 'var(--color-highlightColor)' : 'transparent'}
      />
      {mark.placementKind === 'button' && (
        <circle cx={a.x} cy={-a.y} r={(mark.placementSizeMm ?? 15) / 2}
          fill='none' stroke='currentColor' vectorEffect='non-scaling-stroke' />
      )}
      {mark.placementKind === 'buttonhole' && (
        <path d={'M ' + (a.x - (mark.placementSizeMm ?? 18) / 2) + ' ' + -a.y +
          ' h ' + (mark.placementSizeMm ?? 18)}
          stroke='currentColor' strokeWidth={2} vectorEffect='non-scaling-stroke' />
      )}
      {displayLabel && label && (!mark.hardware && !mark.reinforcement || selected) && (
        <text
          x={a.x + radius}
          y={-a.y - radius}
          fontSize={radius}
          fill='var(--color-textColor)'
          stroke='var(--color-bgColor)'
          strokeWidth={radius / 4}
          paintOrder='stroke'
        >
          {label}
        </text>
      )}
    </g>
  );
}

export function ShirtPatternMarkEditor({
  mode,
  fixture,
  selectedPieceId,
  onSave,
  onClose,
  submitLabel = 'Save mark',
}: {
  mode: PatternMarkMode;
  fixture: ShirtFixture;
  selectedPieceId?: string;
  onSave: (mark: PatternMark) => void;
  onClose: () => void;
  submitLabel?: string;
}) {
  const id = useId();
  const [pieceId, setPieceId] = useState(selectedPieceId ?? fixture.pieces[0]!.pieceId);
  const [points, setPoints] = useState<readonly ShirtPoint[]>([]);
  const [edges, setEdges] = useState<readonly string[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const piece = fixture.pieces.find((value) => value.pieceId === pieceId)!;
  const box = piece.cameraMm;
  const vertices = piece.contours[0].vertices;
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const radius = span / 45;
  const padding = span * 0.1;
  const required = mode === 'measure-point' || mode === 'callout' ? 1 : 2;
  const draft: PatternMark = {
    id,
    pieceId,
    mode,
    points,
    text: text.trim(),
    edges: edges.length === 2 ? [edges[0]!, edges[1]!] : undefined,
  };
  function pick(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const location = { x: p.x, y: -p.y };
    if (mode === 'measure-edge') {
      const closest = vertices.reduce((best, vertex) =>
        Math.hypot(location.x - vertex.pointMm.x, location.y - vertex.pointMm.y) <
        Math.hypot(location.x - best.pointMm.x, location.y - best.pointMm.y)
          ? vertex
          : best,
      );
      if (
        Math.hypot(location.x - closest.pointMm.x, location.y - closest.pointMm.y) *
          Math.hypot(matrix.a, matrix.b) >
        12
      )
        return;
      setEdges((current) =>
        current.length < 2 ? [...current, closest.vertexId] : [closest.vertexId],
      );
    } else {
      const point = toPieceFraction(piece, location);
      setPoints((current) => (current.length < required ? [...current, point] : [point]));
    }
    setError('');
  }
  const drawable = markPath(fixture, draft);
  const hasSelection = mode === 'measure-edge' ? drawable.length > 1 : points.length === required;

  return (
    <form
      aria-label='Pattern tools'
      className='flex h-full min-h-0 flex-col bg-bgColor pb-12'
      onSubmit={(event) => {
        event.preventDefault();
        if (!hasSelection) {
          setError(
            mode === 'measure-edge'
              ? 'Choose two different points on the contour.'
              : `Choose ${required === 1 ? 'a point' : 'two points'} on the canvas.`,
          );
          return;
        }
        try {
          onSave({ ...draft, id: uuidv4() });
          onClose();
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className='flex flex-wrap items-end gap-2 border-b border-hairline p-2'>
        <Select
          name={`${id}-piece`}
          placeholder='Pattern piece'
          value={pieceId}
          items={fixture.pieces.map(({ pieceId: value }) => ({
            value,
            label: fixture.pieceDisplayNames.get(value) ?? value,
          }))}
          onValueChange={(value) => {
            setPieceId(value);
            setPoints([]);
            setEdges([]);
          }}
        />
        {mode === 'callout' && (
          <label className='flex-1 text-micro' htmlFor={`${id}-text`}>
            Callout
            <Input
              name={`${id}-text`}
              required
              maxLength={140}
              value={text}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setText(event.target.value)}
            />
          </label>
        )}
      </div>
      <svg
        role='img'
        aria-label='Mark pattern'
        className='min-h-0 flex-1 cursor-crosshair bg-pageBg'
        viewBox={`${box.minX - padding} ${-box.maxY - padding} ${box.maxX - box.minX + 2 * padding} ${box.maxY - box.minY + 2 * padding}`}
        onPointerDown={pick}
      >
        <polygon
          fill='var(--color-bgColor)'
          stroke='var(--color-textColor)'
          vectorEffect='non-scaling-stroke'
          points={pointsAttr(vertices.map(({ pointMm }) => pointMm))}
        />
        {points.map((fraction, index) => {
          const point = fromPieceFraction(piece, fraction);
          return (
            <circle
              key={index}
              cx={point.x}
              cy={-point.y}
              r={radius / 4}
              fill='var(--color-highlightColor)'
            />
          );
        })}
        {hasSelection && <ShirtMarkOverlay fixture={fixture} mark={draft} radius={radius} />}
      </svg>
      {error && (
        <Text component='p' role='alert' variant='errorLabel' className='px-2'>
          {error}
        </Text>
      )}
      <div className='flex justify-end gap-2 border-t border-hairline p-2'>
        <Button type='button' size='xs' variant='secondary' onClick={onClose}>
          Cancel
        </Button>
        <Button type='submit' size='xs' variant='main'>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

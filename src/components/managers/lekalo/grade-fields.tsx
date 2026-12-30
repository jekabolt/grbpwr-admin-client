import { useId, useRef, useState, type PointerEvent } from 'react';
import { Button, Input, Select, Text } from 'ui';
import { canvasHandleRadius, spacedCanvasPoints } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { ringSelfIntersects } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import type { ShirtPoint } from './fixture';

export type Grades = Readonly<Record<string, readonly ShirtPoint[]>>;
export type GradeTarget = { size: string; index?: number };

export function moveGradePoint(points: readonly ShirtPoint[], index: number, dx: number, dy: number, validate = true) {
  const point = points[index];
  if (!point || !Number.isFinite(dx) || !Number.isFinite(dy)) throw new Error('Choose a point on the graded outline.');
  const radius = Math.max(30, 2.5 * Math.hypot(dx, dy));
  const result = points.map(({ x, y }) => {
    const t = Math.max(0, 1 - Math.hypot(x - point.x, y - point.y) / radius);
    const weight = t * t * (3 - 2 * t);
    return { x: x + weight * dx, y: y + weight * dy };
  });
  if (validate && ringSelfIntersects(result)) throw new Error('Use a smaller move to keep the graded outline from crossing.');
  return result;
}

export function ShirtGradeFields({
  baseSize, outline, grades, target, onChange, onFocus,
}: {
  baseSize: string;
  outline: readonly ShirtPoint[];
  grades: Grades;
  target?: GradeTarget;
  onChange: (grades: Grades) => void;
  onFocus: (target?: GradeTarget) => void;
}) {
  const id = useId();
  const [picked, setPicked] = useState(Object.keys(grades)[0] ?? '');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const size = target?.size ?? picked;
  function commit(value: Grades) {
    try {
      onChange(value); setError(''); return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }
  return (
    <details className='border-t border-hairline pt-2' onToggle={(event) => {
      if (!event.currentTarget.open) onFocus();
    }}>
      <summary className='cursor-pointer text-micro'>FREE GRADE EDIT</summary>
      <div className='space-y-2 pt-2' aria-label='Grade contour controls'>
        {Object.keys(grades).length > 0 && <>
          <div className='flex items-end gap-2'>
            <label className='min-w-0 flex-1 text-micro'>
              Size to edit
              <Select name={id + '-size'} aria-label='Grade size' value={size || undefined} placeholder='Pick a size'
                items={Object.keys(grades).map((value) => ({ value, label: value }))}
                onValueChange={(value) => { setPicked(value); if (target) onFocus({ size: value }); }} />
            </label>
            <Button type='button' variant={target ? 'main' : 'secondary'} size='xs'
              aria-pressed={Boolean(target)} disabled={!size}
              onClick={() => onFocus(target ? undefined : { size })}>
              {target ? 'Done' : 'Edit on canvas'}
            </Button>
          </div>
          {target && <Text component='p' size='micro'>Drag points on the {size} outline.</Text>}
        </>}
        <form className='flex items-end gap-2' onSubmit={(event) => {
          event.preventDefault();
          const token = name.trim().toUpperCase();
          if (!/^[A-Z0-9_-]{1,16}$/.test(token) || token === baseSize.toUpperCase() || grades[token]) {
            setError('Enter an unused size name.');
            return;
          }
          if (!commit({ ...grades, [token]: outline })) return;
          setName(''); setPicked(token); onFocus({ size: token });
        }}>
          <label className='min-w-0 flex-1 text-micro'>New size
            <Input name={id + '-new'} aria-label='New grade size' placeholder='e.g. XL' maxLength={16}
              required value={name} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)} />
          </label>
          <Button type='submit' size='xs' variant='secondary'>Add size</Button>
        </form>
        {error && <Text component='p' role='alert' variant='errorLabel'>{error}</Text>}
      </div>
    </details>
  );
}

export function GradeCanvasHandles({ points, unit, selected, color, onPick, onMove, onError }: {
  points: readonly ShirtPoint[];
  unit: number;
  selected?: number;
  color: string;
  onPick: (index: number) => void;
  onMove: (points: readonly ShirtPoint[]) => void;
  onError: (message: string) => void;
}) {
  const drag = useRef<{ id: number; index: number; start: DOMPoint; matrix: DOMMatrix; clientX: number; clientY: number } | null>(null);
  const [preview, setPreview] = useState<readonly ShirtPoint[]>();
  const indices = points.map((_, index) => index);
  const visible = spacedCanvasPoints(points, selected === undefined ? indices : [selected, ...indices], 8 * unit);
  function next(event: PointerEvent<SVGCircleElement>, validate: boolean) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId ||
        Math.hypot(event.clientX - current.clientX, event.clientY - current.clientY) < 3) return;
    const target = new DOMPoint(event.clientX, event.clientY).matrixTransform(current.matrix);
    return moveGradePoint(points, current.index, target.x - current.start.x, current.start.y - target.y, validate);
  }
  return <g stroke={color} data-grade-handles='true'>
    {preview && <polygon points={preview.map(({ x, y }) => `${x},${-y}`).join(' ')}
      fill='none' strokeDasharray='5 4' vectorEffect='non-scaling-stroke' pointerEvents='none' />}
    {(preview ?? points).map(({ x, y }, i) => visible.has(i) && <g key={i}>
    <circle data-grade-handle={i}
      cx={x} cy={-y} r={4.5 * unit} fill='transparent' stroke='none' className='cursor-grab touch-none'
      onPointerDown={(event) => {
        if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey) return;
        const matrix = event.currentTarget.getScreenCTM()?.inverse();
        if (!matrix) return;
        event.preventDefault(); event.stopPropagation();
        const { clientX, clientY, pointerId: id } = event;
        drag.current = { id, index: i, matrix, clientX, clientY,
          start: new DOMPoint(clientX, clientY).matrixTransform(matrix) };
        onPick(i);
        event.currentTarget.setPointerCapture(id);
      }}
      onPointerMove={(event) => {
        try { const moved = next(event, false); if (moved) setPreview(moved); }
        catch { setPreview(undefined); }
      }}
      onPointerUp={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        event.stopPropagation();
        try { const moved = next(event, true); if (moved) onMove(moved); }
        catch (reason) { onError(reason instanceof Error ? reason.message : String(reason)); }
        drag.current = null; setPreview(undefined);
      }}
      onPointerCancel={() => { drag.current = null; setPreview(undefined); }}
      onLostPointerCapture={() => { drag.current = null; setPreview(undefined); }}
    />
    <circle data-grade-handle-mark={i} cx={x} cy={-y}
      r={selected === i ? 3.2 * unit : canvasHandleRadius(unit, 2.6)}
      fill={selected === i ? color : 'var(--color-bgColor)'} strokeWidth={1.1}
      vectorEffect='non-scaling-stroke' pointerEvents='none' />
    </g>)}
  </g>;
}

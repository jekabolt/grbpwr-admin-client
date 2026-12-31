import { useGesturePreview } from './use-gesture-preview';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import type { GradeRow } from './desk-grading';
import { Command, Fields } from './contour-controls';
import { coords, mm } from './contour-review';
import type { SizeMove } from './size-move';

type Shape = GradeRow['shapes'][number];
type Props = {
  shape: Shape;
  selected: number;
  select: (index: number) => void;
  commit: (m: SizeMove) => void;
  busy: boolean;
};
function move(shape: Shape, index: number, dx: number, dy: number): SizeMove {
  const { x, y } = (shape.material ?? shape.before)[index]!;
  return { piece: shape.id, vertex: shape.vertices![index]!, sewing: shape.sewing, x, y, dx, dy };
}
type Drag = { pointer: number; index: number; x: number; y: number; unit: number };
export function SizeHandles({
  shape,
  unit,
  selected,
  select,
  commit,
  busy,
}: Props & { unit: number }) {
  const drag = useRef<Drag | undefined>(undefined);
  const [ghost, preview] = useGesturePreview<SizeMove>();
  function cancel() {
    drag.current = undefined;
    preview(undefined);
  }
  useEffect(() => {
    window.addEventListener('blur', cancel);
    window.addEventListener('resize', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      window.removeEventListener('resize', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, []);
  function offset(e: PointerEvent) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId || busy || Math.hypot(d.x - e.clientX, d.y - e.clientY) < 4)
      return;
    return move(shape, d.index, (e.clientX - d.x) * d.unit, (d.y - e.clientY) * d.unit);
  }
  const points = shape.overlay;
  const handles = useMemo(() => {
    // Dense CAD curves still expose every station for picking. Decimate only
    // the visible markers in screen space, independent of the current selection.
    let last = -1;
    return points.map((p, i) => {
      const previous = points[last];
      const visible = !previous || Math.hypot(p.x - previous.x, p.y - previous.y) >= 9 * unit;
      if (visible) last = i;
      return (
        <g key={i}>
          {(visible || i === selected) && (
            <circle
              cx={p.x}
              cy={-p.y}
              r={(i === selected ? 6 : 3) * unit}
              fill={i === selected ? 'var(--color-highlightColor)' : undefined}
            />
          )}
          <circle
            data-size-point={i}
            cx={p.x}
            cy={-p.y}
            r={19 * unit}
            stroke='none'
            fill='transparent'
          />
        </g>
      );
    });
  }, [points, selected, unit]);
  return (
    <g
      data-size-handles=''
      data-size-selected={selected}
      stroke='var(--color-highlightColor)'
      strokeWidth={unit * 1.5}
      fill='var(--color-bgColor)'
      pointerEvents={busy ? 'none' : 'all'}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary || drag.current || busy) return;
        const matrix = e.currentTarget.getScreenCTM();
        if (!matrix) return;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
        const distance = (i: number) => Math.hypot(points[i]!.x - p.x, points[i]!.y + p.y);
        const index = points.reduce((best, _, i) => (distance(i) < distance(best) ? i : best), 0);
        e.currentTarget.setPointerCapture(e.pointerId);
        select(index);
        drag.current = { index, x: e.clientX, y: e.clientY, pointer: e.pointerId, unit };
      }}
      onPointerMove={(e) => {
        if (drag.current) preview(offset(e));
      }}
      onLostPointerCapture={cancel}
      onPointerCancel={cancel}
      onPointerUp={(e) => {
        if (e.pointerId !== drag.current?.pointer) return;
        const step = offset(e);
        cancel();
        if (step) commit(step);
      }}
    >
      {handles}
      {ghost && (
        <polygon
          pointerEvents='none'
          fill='none'
          points={coords(
            points.map((p, i) => (i === selected ? { x: p.x + ghost.dx, y: p.y + ghost.dy } : p)),
          )}
        />
      )}
    </g>
  );
}
const directions = [
  ['down', 0, -1],
  ['up', 0, 1],
  ['left', -1, 0],
  ['right', 1, 0],
] as const;
export function SizeToolbar({
  row,
  shape,
  selected,
  select,
  commit,
  undo,
  finish,
  busy,
}: Props & { row: GradeRow; undo: () => void; finish: () => void }) {
  const [widthMode, toggleWidth] = useState(false);
  const [amount, change] = useState(''),
    [dir, pick] = useState(0),
    [pad, keypad] = useState<number>(),
    [right, flip] = useState(true);
  const touch = useMediaQuery('(any-pointer: coarse)');
  const value = Number(amount.replace(',', '.'));
  const last = row.moves?.at(-1);
  const moved =
    last &&
    last.piece === shape.id &&
    last.vertex === shape.vertices?.[selected] &&
    last.allowanceMm === undefined;
  const [, x, y] = directions[dir]!;
  return (
    <div data-size-toolbar='' className='shrink-0 border-t border-borderColor px-2 py-1'>
      <div className='flex items-center gap-1 overflow-x-auto whitespace-nowrap'>
        <span className='shrink-0'>
          <span className={shape.width === undefined ? undefined : 'hidden md:inline'}>
            {shape.name} ·{' '}
          </span>
          {row.size} only
          {moved && (
            <span className={shape.width === undefined ? undefined : 'hidden md:inline'}>
              {' · ' + mm(Math.hypot(last.dx, last.dy))}
            </span>
          )}
        </span>
        {shape.width !== undefined && (
          <Command
            label='Edit this size allowance'
            pressed={widthMode}
            disabled={busy}
            onClick={() => {
              keypad(undefined);
              change(widthMode ? '' : String(shape.width));
              toggleWidth(!widthMode);
            }}
          >
            allowance · {mm(shape.width)}
          </Command>
        )}
        {selected < 0 && <span>Drag or pick a point</span>}
        <div data-size-spacer='' className='ml-auto' />
        <Command disabled={busy || !last} onClick={undo}>
          {last?.allowanceMm !== undefined ? 'undo width' : 'Undo move'}
        </Command>
        <Command disabled={busy} onClick={finish}>
          Done
        </Command>
      </div>
      {widthMode && shape.width !== undefined ? (
        <div className='flex items-center gap-1'>
          <span className='min-w-0'>Default width</span>
          <Fields
            floating
            items={[{ value: amount, update: change, label: 'mm', description: 'Size allowance' }]}
            pad={pad}
            onPad={keypad}
            touch={touch}
            right={right}
            flip={() => flip(!right)}
          />
          <Command
            main
            disabled={
              busy ||
              !amount.trim() ||
              !Number.isFinite(value) ||
              value < 0 ||
              value > 100 ||
              value === shape.width
            }
            label='Update size allowance'
            onClick={() => {
              keypad(undefined);
              commit({ ...move(shape, Math.max(0, selected), 0, 0), allowanceMm: value });
              change('');
              toggleWidth(false);
            }}
          >
            set width
          </Command>
        </div>
      ) : (
        selected >= 0 && (
          <>
            <div className='flex items-center gap-1 overflow-x-auto'>
              <Command
                label='Previous size point'
                onClick={() => select((selected + shape.overlay.length - 1) % shape.overlay.length)}
              >
                ‹
              </Command>
              {directions.map(([name], i) => (
                <Command key={name} onClick={() => pick(i)} pressed={dir === i}>
                  {name}
                </Command>
              ))}
              <Command
                label='Next size point'
                onClick={() => select((selected + 1) % shape.overlay.length)}
              >
                ›
              </Command>
            </div>
            <div className='flex items-center gap-1'>
              <Fields
                floating
                items={[
                  { value: amount, update: change, label: 'mm', description: 'Size adjustment' },
                ]}
                pad={pad}
                onPad={keypad}
                touch={touch}
                right={right}
                flip={() => flip(!right)}
              />
              <Command
                main
                disabled={busy || !Number.isFinite(value) || value <= 0}
                label='Move size point'
                onClick={() => {
                  keypad(undefined);
                  commit(move(shape, selected, x * value, y * value));
                }}
              >
                Move
              </Command>
            </div>
          </>
        )
      )}
    </div>
  );
}

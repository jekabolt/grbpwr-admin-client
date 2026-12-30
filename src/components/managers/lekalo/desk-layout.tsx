import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent } from 'react';
import { Select } from 'ui';
import { bboxOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { coords } from './contour-review';
import { shownPrecisionCut } from './precision-pattern-preview';
import { Command } from './contour-controls';
import { prepareWalk } from './desk-align';
import { seamWalkContact } from './seam-walk';

type Pose = Point & { angle: number; origin: Point; width: number; height: number };
type Layout = Map<string, Pose>;
export function place(p: Pose, v: Point) {
  const a = (p.angle * Math.PI) / 180,
    x = v.x - p.origin.x,
    y = p.origin.y - v.y;
  return { x: p.x + x * Math.cos(a) - y * Math.sin(a), y: p.y + x * Math.sin(a) + y * Math.cos(a) };
}
export function arrange(f: ShirtFixture, ids: string[], saved: Layout) {
  const layout: Layout = new Map();
  // The active piece can come first even if another piece has already
  // been positioned. Reserve the entire rotated footprint before packing.
  const occupied = new Map([...saved].filter(([id]) => ids.includes(id)));
  let edge = Math.max(0, ...bounds(occupied).map((v) => v.x + 48));
  for (const id of ids) {
    const old = saved.get(id);
    if (old) {
      layout.set(id, old);
      continue;
    }
    const piece = f.pieces.find((p) => p.pieceId === id);
    if (!piece) continue;
    const b = bboxOf(shownPrecisionCut(f, piece));
    const width = b.maxX - b.minX,
      height = b.maxY - b.minY;
    layout.set(id, {
      x: edge + width / 2,
      y: 0,
      width,
      height,
      angle: 0,
      origin: { x: b.minX + width / 2, y: b.minY + height / 2 },
    });
    edge += width + Math.max(45, width * 0.25);
  }
  return layout;
}
function bounds(layout: Layout) {
  return [...layout.values()].flatMap((p) =>
    [-1, 1].flatMap((a) =>
      [-1, 1].map((b) =>
        place(p, { x: p.origin.x + (a * p.width) / 2, y: p.origin.y + (b * p.height) / 2 }),
      ),
    ),
  );
}
export function useLayoutTable(
  source: ShirtFixture,
  ids: string[],
  active: string,
  refit: () => void,
) {
  const [saved, save] = useState<Layout>(() => new Map());
  const [moving, move] = useState(false);
  const [revision, reset] = useState(0);
  const layout = arrange(source, ids, saved);
  const frame = useMemo(() => bounds(layout), [source, ids.join('\0'), revision]);
  const drag = useRef<
    { id: string; pointer: number; start: Point; original: Pose; previous: Layout } | undefined
  >(undefined);
  const tap = useRef<{ id: string; pointer: number; start: Point } | undefined>(undefined);
  function update(id: string, pose: Pose) {
    save((previous) => new Map([...previous, ...layout]).set(id, pose));
  }
  function abort() {
    const d = drag.current;
    tap.current = undefined;
    drag.current = undefined;
    if (d) save(d.previous);
  }
  useEffect(() => {
    function interrupted() {
      const current = drag.current;
      tap.current = undefined;
      drag.current = undefined;
      if (current) save(current.previous);
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && drag.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        interrupted();
      }
    }
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', interrupted);
    window.addEventListener('resize', interrupted);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', interrupted);
      window.removeEventListener('resize', interrupted);
    };
  }, []);
  function fit() {
    reset((r) => r + 1);
    refit();
  }
  function clear() {
    drag.current = undefined;
    save(new Map());
    move(false);
    fit();
  }
  function rotate(degrees: number) {
    const p = layout.get(active);
    if (p) update(active, { ...p, angle: (p.angle + degrees) % 360 });
  }
  function grab(e: PointerEvent<SVGGElement>, id: string) {
    if (e.button !== 0) return;
    tap.current = { id, pointer: e.pointerId, start: { x: e.clientX, y: e.clientY } };
    if (!moving) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id,
      pointer: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      original: layout.get(id)!,
      previous: saved,
    };
  }
  function shift(e: PointerEvent, unit: number) {
    const t = tap.current;
    if (t?.pointer === e.pointerId && Math.hypot(e.clientX - t.start.x, e.clientY - t.start.y) > 5)
      tap.current = undefined;
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId || tap.current) return;
    update(d.id, {
      ...d.original,
      x: d.original.x + (e.clientX - d.start.x) * unit,
      y: d.original.y + (e.clientY - d.start.y) * unit,
    });
  }
  return {
    layout,
    frame,
    moving,
    move,
    rotate,
    clear,
    abort,
    fit,
    grab,
    shift,
    release: (event: PointerEvent, id: string) => {
      const t = tap.current;
      tap.current = undefined;
      if (drag.current?.pointer === event.pointerId) drag.current = undefined;
      return (
        t?.pointer === event.pointerId &&
        id === t.id &&
        Math.hypot(event.clientX - t.start.x, event.clientY - t.start.y) <= 5
      );
    },
  };
}
type Table = ReturnType<typeof useLayoutTable>;
export function LayoutBar({
  table,
  active,
  labels,
  add,
  remove,
  exit,
  seams,
  selected,
  join,
}: {
  seams: { id: string; name: string }[];
  selected?: string;
  join: (id: string) => void;
  table: Table;
  active: string;
  labels: { id: string; label: string }[];
  add: (id: string) => void;
  remove: () => void;
  exit: () => void;
}) {
  const options = labels.filter((l) => !table.layout.has(l.id));
  return (
    <div
      data-layout-bar=''
      className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-borderColor px-1'
    >
      <Command label='Exit shared table' onClick={exit}>
        ← Table
      </Command>
      <Command
        label='Arrange pieces'
        pressed={table.moving}
        onClick={() => {
          table.abort();
          table.move(!table.moving);
        }}
      >
        {table.moving ? 'Done' : 'Arrange'}
      </Command>
      {table.moving && (
        <>
          <Command label='Rotate left' onClick={() => table.rotate(-15)}>
            −15°
          </Command>
          <Command label='Rotate right' onClick={() => table.rotate(15)}>
            +15°
          </Command>
          <Command label='Reset layout' onClick={table.clear}>
            Reset
          </Command>
        </>
      )}
      {options.length > 0 && (
        <Select
          native
          aria-label='Add piece to table'
          value=''
          className='w-32 shrink-0 text-small'
          onChange={(e) => add(e.target.value)}
        >
          <option disabled value=''>
            + Piece
          </option>
          {options.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </Select>
      )}
      {seams.length > 0 && (
        <Select
          native
          aria-label='Join seam on table'
          className='w-32 shrink-0 text-small'
          value={selected ?? ''}
          onChange={(e) => join(e.target.value)}
        >
          <option value=''>+ Seam</option>
          {seams.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      )}
      <Command onClick={table.fit}>Fit all</Command>
      {table.layout.size > 1 && (
        <Command label='Hide active piece from table' onClick={remove}>
          Hide
        </Command>
      )}
      {table.moving && (
        <span className='shrink-0 text-labelColor'>
          Drag pieces · layout only · {table.layout.get(active)?.angle}°
        </span>
      )}
    </div>
  );
}
export function TableInk({
  source,
  table,
  active,
  name,
  unit,
  select,
  seam,
  brief,
  render,
}: {
  source: ShirtFixture;
  table: Table;
  active: string;
  name: (id: string) => string;
  unit: number;
  select: (id: string) => void;
  seam?: string;
  brief?: string;
  render: (id: string) => ReactNode;
}) {
  const walk = useMemo(() => (seam ? prepareWalk(source, seam) : undefined), [source, seam]);
  const guides =
    walk?.status === 'ready'
      ? walk.stops.flatMap(({ notch }, index) => {
          if (!notch) return [];
          const a = table.layout.get(notch.a.pieceId),
            b = table.layout.get(notch.b.pieceId);
          if (!a || !b) return [];
          return [{ a: place(a, notch.a.point), b: place(b, notch.b.point), index }];
        })
      : [];
  const section = walk?.status === 'ready' ? walk.sections[0] : undefined;
  const left = section && seamWalkContact(section.a, 0.5),
    right = section && seamWalkContact(section.b, 0.5);
  const contact = (side: typeof left) => {
    const pose = side && table.layout.get(side.run.pieceId);
    return pose && side ? place(pose, side.at) : undefined;
  };
  const a = contact(left),
    b = contact(right);

  return (
    <>
      {[...table.layout]
        .sort(([x], [y]) => Number(x === active) - Number(y === active))
        .map(([id, p]) => {
          const cut = shownPrecisionCut(source, source.pieces.find((s) => s.pieceId === id)!);
          return (
            <g
              key={id}
              data-layout-piece={id}
              transform={
                'translate(' +
                p.x +
                ' ' +
                p.y +
                ') rotate(' +
                p.angle +
                ') translate(' +
                -p.origin.x +
                ' ' +
                p.origin.y +
                ')'
              }
            >
              {render(id)}
              {(id !== active || table.moving) && (
                <polygon
                  points={coords(cut)}
                  fill='transparent'
                  style={{ cursor: table.moving ? 'grab' : 'pointer' }}
                  onPointerDown={(e) => table.grab(e, id)}
                  onPointerMove={(e) => table.shift(e, unit)}
                  onPointerUp={(e) => {
                    if (table.release(e, id) && id !== active) select(id);
                  }}
                  onPointerCancel={table.abort}
                  onLostPointerCapture={table.abort}
                  onClick={(e) => e.stopPropagation()}
                />
              )}
              <text
                x={p.origin.x}
                y={-p.origin.y - p.height / 2 - 9 * unit}
                pointerEvents='none'
                fontSize={12 * unit}
                fill={id === active ? 'var(--color-highlightColor)' : 'var(--color-labelColor)'}
                textAnchor='middle'
              >
                {name(id)}
              </text>
            </g>
          );
        })}
      <g pointerEvents='none' fill='var(--color-highlightColor)'>
        {guides.map(({ a, b, index }) => (
          <g key={index} data-layout-notch={index}>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke='currentColor'
              strokeDasharray='3 4'
              vectorEffect='non-scaling-stroke'
            />
            {[a, b].map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={3 * unit} />
            ))}
          </g>
        ))}
        {a && b && brief && (
          <g>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke='var(--color-highlightColor)'
              strokeDasharray='5 4'
              vectorEffect='non-scaling-stroke'
            />
            <text
              data-layout-delta=''
              x={(a.x + b.x) / 2}
              y={Math.max(...bounds(table.layout).map((p) => p.y)) + 19 * unit}
              stroke='var(--color-bgColor)'
              strokeWidth={4 * unit}
              paintOrder='stroke'
              fontSize={12 * unit}
              textAnchor='middle'
            >
              {brief}
            </text>
          </g>
        )}
      </g>
    </>
  );
}

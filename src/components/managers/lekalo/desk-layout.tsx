import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent } from 'react';
import { EyeNoneIcon, Select } from 'ui';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { bboxOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { coords } from './contour-review';
import { shownPrecisionCut } from './precision-pattern-preview';
import { Command } from './contour-controls';
import { useSurface } from './desk-surface';
import { shirtStitchingContour } from './sewing';
import { prepareWalk } from './desk-align';
import { chainContacts, compound } from './desk-chain';
import { seamWalkContact } from './seam-walk';

type Pose = Point & { angle: number; origin: Point; width: number; height: number };
type Layout = Map<string, Pose>;
export function place(p: Pose, v: Point) {
  const a = (p.angle * Math.PI) / 180,
    x = v.x - p.origin.x,
    y = p.origin.y - v.y;
  return { x: p.x + x * Math.cos(a) - y * Math.sin(a), y: p.y + x * Math.sin(a) + y * Math.cos(a) };
}
// Only display transforms change. Neither grain nor the source coordinates
// are written back when turning the stitch lines towards one another.
function faceSeam(f: ShirtFixture, seam: string, layout: Layout) {
  const walk = prepareWalk(f, seam);
  if (walk.status !== 'ready' || !walk.sections.length) return;
  const pair = (['a', 'b'] as const).map((side) => {
    const first = seamWalkContact(walk.sections[0]![side], 0);
    const last = seamWalkContact(walk.sections.at(-1)![side], 1);
    if (!first || !last || first.run.pieceId !== last.run.pieceId) return;
    const id = first.run.pieceId,
      pose = layout.get(id);
    if (!pose) return;
    const dx = last.at.x - first.at.x,
      dy = first.at.y - last.at.y;
    if (Math.hypot(dx, dy) < 0.01) return;
    const angle = 90 - (Math.atan2(dy, dx) * 180) / Math.PI;
    const mid = { x: (first.at.x + last.at.x) / 2, y: (first.at.y + last.at.y) / 2 };
    const turned = { ...pose, angle: ((angle + 270) % 180) - 90, x: 0, y: 0 };
    return { id, turned, mid };
  });
  const [a, b] = pair;
  if (!a || !b || a.id === b.id) return;
  if (place(a.turned, a.mid).x < 0) pair.reverse();
  let edge = 0;
  for (const [index, entry] of pair.entries()) {
    const { id, turned, mid } = entry!;
    const edgeOnLeft = place(turned, mid).x < 0;
    if (edgeOnLeft !== (index === 1)) turned.angle += 180;
    const xs = bounds(new Map([[id, turned]])).map((p) => p.x);
    turned.x = edge - Math.min(...xs);
    turned.y = -place(turned, mid).y;
    edge =
      turned.x + Math.max(...xs) + Math.max(58, Math.min(a.turned.width, b.turned.width) * 0.32);
    layout.set(id, turned);
  }
  return new Map([
    [a.id, a.turned],
    [b.id, b.turned],
  ]);
}
export function arrange(f: ShirtFixture, ids: string[], saved: Layout, seam?: string): Layout {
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
  if (seam && !occupied.size && layout.size > 1) {
    const pair = faceSeam(f, seam, layout);
    if (pair && layout.size > 2) return arrange(f, ids, pair);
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
export function useLayoutMemory() {
  return useState<Layout>(() => new Map());
}
export function useLayoutTable(
  source: ShirtFixture,
  ids: string[],
  active: string,
  refit: () => void,
  [saved, save]: ReturnType<typeof useLayoutMemory>,
  seam?: string,
) {
  const [moving, move] = useState(false);
  const [revision, reset] = useState(0);
  const key = JSON.stringify([seam, ...ids.slice().sort()]);
  const layout = useMemo(() => arrange(source, ids, saved, seam), [source, key, saved]);
  const frame = useMemo(() => bounds(layout), [source, key, revision]);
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
    if (!e.isPrimary || e.button !== 0) return;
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
    key,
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
  const compact = useMediaQuery('(max-width: 39.99rem)');
  const options = labels.filter((l) => !table.layout.has(l.id));
  return (
    <div
      data-layout-bar=''
      data-arranging={table.moving ? '' : undefined}
      className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-borderColor px-1'
    >
      <Command label='Exit shared table' onClick={exit}>
        <span className='sm:hidden' aria-hidden='true'>
          ←
        </span>
        <span className='hidden sm:inline'>exit table</span>
      </Command>
      <Command
        label='Arrange pieces'
        pressed={table.moving}
        onClick={() => {
          table.abort();
          table.move(!table.moving);
        }}
      >
        <span className='sm:hidden' aria-hidden='true'>
          {table.moving ? (
            '✓'
          ) : (
            <svg
              width='18'
              height='18'
              viewBox='0 0 20 20'
              fill='none'
              stroke='currentColor'
              strokeWidth='1.5'
            >
              <path d='M10 1v18M1 10h18M7 4l3-3 3 3M7 16l3 3 3-3M4 7l-3 3 3 3M16 7l3 3-3 3' />
            </svg>
          )}
        </span>
        <span className='hidden sm:inline'>{table.moving ? 'Done' : 'Arrange'}</span>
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
          className='w-auto shrink-0 text-small'
          onChange={(e) => add(e.target.value)}
        >
          <option disabled value=''>
            {compact ? '+' : '+ piece'}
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
          className='w-auto shrink-0 text-small'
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

      {table.layout.size > 1 && (
        <Command label='Hide active piece from table' onClick={remove}>
          <span className='sm:hidden'>
            <EyeNoneIcon />
          </span>
          <span className='hidden sm:inline'>
            hide {labels.find((l) => l.id === active)?.label ?? active}
          </span>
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
export function GrabContour({
  source,
  id,
  unit,
  edit,
}: {
  source: ShirtFixture;
  id: string;
  unit: number;
  edit: (id: string, at: Point, event?: globalThis.PointerEvent) => void;
}) {
  const { deferGrab } = useSurface();
  const piece = source.pieces.find((v) => v.pieceId === id);
  if (!piece) return null;
  const cut = shownPrecisionCut(source, piece);
  const stitch = shirtStitchingContour(source, id);
  return (
    <path
      data-grab-contour={id}
      d={'M' + coords(cut) + 'Z' + (stitch ? 'M' + coords(stitch) + 'Z' : '')}
      fill='none'
      stroke='transparent'
      strokeWidth={22 * unit}
      pointerEvents='stroke'
      style={{ cursor: 'crosshair' }}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        const matrix = e.currentTarget.getScreenCTM();
        if (!matrix) return;
        const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
        e.stopPropagation();
        const at = { x: point.x, y: -point.y };
        if (e.pointerType === 'touch') deferGrab(e.nativeEvent, (event) => edit(id, at, event));
        else edit(id, at, e.nativeEvent);
      }}
    />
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
  edit,
  change,
  editActive,
  lengths,
  related,
}: {
  change?: import('./contour-fit').Change;
  editActive?: boolean;
  lengths?: Map<string, string>;
  related?: import('./contour-fit').Change;
  edit?: (id: string, at: Point, event?: globalThis.PointerEvent) => void;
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
  const surface = useSurface();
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
  const sectionIndex = change?.check.index;
  const notch = change?.check.kind === 'notch' ? guides[sectionIndex ?? 0] : undefined;
  const section =
    walk?.status === 'ready' ? walk.sections[sectionIndex ?? 0] ?? walk.sections[0] : undefined;
  const left = section && seamWalkContact(section.a, 0.5),
    right = section && seamWalkContact(section.b, 0.5);
  const contact = (side: typeof left) => {
    const pose = side && table.layout.get(side.run.pieceId);
    return pose && side ? place(pose, side.at) : undefined;
  };
  const multiple = change?.row && !change.row.passes && compound(change.row.seam);
  const links = useMemo(
    () => (multiple && walk?.status === 'ready' ? chainContacts(walk) : []),
    [multiple, walk],
  );
  function fallback(k: number, entry = change) {
    const part = (entry?.row?.sides ?? entry?.sides)?.[k]?.[0];
    const pose = part && table.layout.get(part.pieceId);
    const mid = part?.samples[Math.floor(part.samples.length / 2)];
    return pose && mid ? place(pose, mid) : undefined;
  }
  const a = notch?.a ?? contact(left) ?? fallback(0),
    b = notch?.b ?? contact(right) ?? fallback(1);
  const from = related && fallback(0, related),
    to = related && fallback(1, related);
  const gap = related?.row?.differenceMm;
  const labels = [...table.layout].map(([id, p]) => {
    const top = Math.max(...bounds(new Map([[id, p]])).map((v) => v.y - p.y));
    const length = lengths?.get(id);
    return {
      id,
      x: p.x,
      y: Math.max(
        p.y - top - 9 * unit,
        surface.center.y -
          (surface.h / 2 - (length ? (multiple && surface.w > 700 ? 74 : 31) : 16)) * unit,
      ),
      half: 4 * unit * Math.max(name(id).length, length?.length ?? 0),
      height: unit * (length ? 30 : 16),
    };
  });
  // Labels stay horizontal. Try the free side of the connector first when
  // a third piece puts its name under a dimension on narrow screens.
  function dimension(start: Point, end: Point, caption: string) {
    const x = (start.x + end.x) / 2,
      y = (start.y + end.y) / 2;
    const half = 4 * unit * caption.length;
    const offset =
      [-8, 17, -26, 35, -44].find((n) => {
        const baseline = y + n * unit;
        return labels.every(
          (label) =>
            Math.abs(label.x - x) > label.half + half + 4 * unit ||
            baseline < label.y - label.height ||
            baseline > label.y + 16 * unit,
        );
      }) ?? -8;
    const point = { x, y: y + offset * unit };
    labels.push({ ...point, id: '', half, height: 16 * unit });
    return point;
  }
  const mainLabel = a && b && brief ? dimension(a, b, brief) : undefined;
  const gapText = gap === undefined ? '' : Number(Math.abs(gap).toFixed(2)) + ' mm';
  const relatedLabel = from && to && gapText ? dimension(from, to, gapText) : undefined;

  return (
    <>
      {[...table.layout]
        .sort(([x], [y]) => Number(x === active) - Number(y === active))
        .map(([id, p]) => {
          const piece = source.pieces.find((s) => s.pieceId === id);
          if (!piece) return null;
          const cut = shownPrecisionCut(source, piece);
          const grab = edit && (editActive || id !== active) && !table.moving && (
            <GrabContour source={source} id={id} unit={unit} edit={edit} />
          );
          const labelY = labels.find((label) => label.id === id)!.y - p.y;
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
              {id === active && grab}
              {render(id)}
              {(related?.row?.sides ?? related?.sides)
                ?.flat()
                .filter((p) => p.pieceId === id)
                .map((part, k) => (
                  <polyline
                    key={k}
                    data-linked-edge=''
                    points={coords(part.samples)}
                    pointerEvents='none'
                    fill='none'
                    stroke='var(--color-textColor)'
                    strokeWidth={2}
                    strokeDasharray='5 3'
                    vectorEffect='non-scaling-stroke'
                  />
                ))}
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
              {id !== active && grab}
              <text
                data-layout-name={id}
                transform={'rotate(' + -p.angle + ' ' + p.origin.x + ' ' + -p.origin.y + ')'}
                x={p.origin.x}
                y={-p.origin.y + labelY}
                stroke='var(--color-bgColor)'
                strokeWidth={4 * unit}
                paintOrder='stroke'
                pointerEvents='none'
                fontSize={12 * unit}
                fill={id === active ? 'var(--color-highlightColor)' : 'var(--color-labelColor)'}
                textAnchor='middle'
              >
                {name(id)}
                {lengths?.has(id) && (
                  <tspan x={p.origin.x} dy={-14 * unit}>
                    {lengths.get(id)}
                  </tspan>
                )}
              </text>
            </g>
          );
        })}
      <g pointerEvents='none' fill='var(--color-labelColor)'>
        {from && to && (
          <g data-related-span='' fill='var(--color-textColor)'>
            <line
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke='var(--color-labelColor)'
              strokeDasharray='2 4'
              vectorEffect='non-scaling-stroke'
            />
            {[from, to].map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={3 * unit} />
            ))}
            {relatedLabel && (
              <text
                x={relatedLabel.x}
                y={relatedLabel.y}
                stroke='var(--color-bgColor)'
                strokeWidth={4 * unit}
                paintOrder='stroke'
                fontSize={12 * unit}
                textAnchor='middle'
              >
                {gapText}
              </text>
            )}
          </g>
        )}
        {links.map(({ a: left, b: right }, i) => {
          const start = contact(left),
            end = contact(right);
          if (!start || !end) return null;
          return (
            <line
              key={i}
              data-chain-link={left.run.pieceId + ' ' + right.run.pieceId}
              x1={start.x}
              y1={start.y}
              x2={end.x}
              y2={end.y}
              stroke='var(--color-labelColor)'
              strokeDasharray='3 4'
              vectorEffect='non-scaling-stroke'
            />
          );
        })}
        {guides.map(({ a, b, index }) => (
          <g key={index} data-layout-notch={index}>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke='var(--color-labelColor)'
              strokeDasharray='3 4'
              vectorEffect='non-scaling-stroke'
            />
            {[a, b].map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={3 * unit} />
            ))}
          </g>
        ))}
        {a && b && mainLabel && (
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
              fill={
                change && change.check.priority >= 3
                  ? 'var(--color-error)'
                  : 'var(--color-textColor)'
              }
              x={mainLabel.x}
              y={mainLabel.y}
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

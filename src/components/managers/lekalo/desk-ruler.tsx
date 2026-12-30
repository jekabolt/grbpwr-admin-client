import { v4 as uuidv4 } from 'uuid';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { chestPomId } from './chest-adjustment';
import { Input } from 'ui';
import { snapAt, type SnapScene } from './internal-snap';
import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import type { ShirtPom } from './points-of-measure';
import type { Station, ContourMove } from './contour-geometry';
import { motionPoints } from './contour-stitch';
import { coords, mm, signed } from './contour-review';
import { Command } from './contour-controls';
import {
  anchorPoint,
  locateMeasure,
  measurePart,
  readWatch,
  stationAnchor,
  type MeasureAnchor,
  type MeasurePart,
  type Watch,
  type MeasureValue,
} from './desk-measures';

type Scope = {
  source: ShirtFixture;
  poms: readonly ShirtPom[];
  pins: Watch[];
  update: (pins: Watch[]) => void;
  session: boolean;
  sizes?: () => void;
  table?: () => void;
  fitting?: (mode: import('./desk-fit-view').FitMode | 'Construct' | 'Check') => void;
  fullscreen?: boolean;
  rules?: import('./desk-rule-schema').Rule[];
  overlay?: import('./desk-grading').GradeRow;
  inspection?: MeasureValue;
  hide: boolean;
  label: (id: string) => string;
};
export const RulerContext = createContext<Scope | null>(null);
const titles = {
  distance: 'Distance',
  along: 'Along edge',
  depth: 'Depth',
  horizontal: 'Horizontal',
  width: 'Width at level',
};
const ink = 'var(--color-highlightColor)',
  paper = 'var(--color-bgColor)';
export function watchName(w: Watch, scope: Scope) {
  if (w.pom) return scope.poms.find((p) => p.id === w.pom)?.name ?? 'Missing measure';
  const first = w.parts[0];
  return !first
    ? 'Missing anchors'
    : w.parts.length > 1
      ? 'Total · ' + w.parts.length + ' spans'
      : scope.label(first.pieceId) +
        ' · ' +
        titles[first.mode] +
        (first.mode === 'width' ? ' +' + mm(first.level ?? 0) : '');
}

export function MeasureInk({
  reading,
  id,
  unit,
}: {
  reading?: MeasureValue;
  id: string;
  unit: number;
}) {
  return (
    <g pointerEvents='none' fill='none' stroke={ink} data-ruler-lines=''>
      {reading?.segments.map((s, i) =>
        s.pieceId !== id ? null : (
          <g key={i}>
            {s.guides?.map((guide, j) => (
              <polyline
                key={j}
                points={coords(guide)}
                strokeWidth={unit}
                strokeDasharray={unit * 3}
              />
            ))}
            <polyline
              data-ruler-line={id}
              points={coords(s.points)}
              stroke={paper}
              strokeWidth={unit * 4}
            />
            <polyline
              points={coords(s.points)}
              strokeWidth={unit * 1.7}
              strokeDasharray={unit * 6 + ' ' + unit * 2}
            />
            {[s.points[0]!, s.points.at(-1)!].map(
              (p, j) =>
                p && (
                  <circle
                    key={j}
                    cx={p.x}
                    cy={-p.y}
                    r={unit * 4.5}
                    strokeWidth={unit * 1.5}
                    fill={paper}
                  />
                ),
            )}
            {s.points.length > 1 && (
              <text
                x={(s.points[0]!.x + s.points.at(-1)!.x) / 2}
                y={-(s.points[0]!.y + s.points.at(-1)!.y) / 2 - unit * 9}
                strokeWidth={unit * 4}
                stroke={paper}
                paintOrder='stroke'
                fontSize={unit * 12}
                textAnchor='middle'
                fill={ink}
              >
                {mm(s.mm)}
              </text>
            )}
          </g>
        ),
      )}
    </g>
  );
}

type Params = {
  scene?: SnapScene;
  snapping?: boolean;
  id: string;
  sewing: boolean;
  vertices: readonly Station[];
  unit: number;
  fixture: ShirtFixture;
  candidate?: ShirtFixture;
  moving?: readonly Station[];
  busy?: boolean;
  hidden?: boolean;
  corners?: ReadonlySet<string>;
  edge?: { startId: string; endId: string };
  hand?: boolean;
  compact?: boolean;
  beforeOpen?: () => void;
};
type Pick = { mode: MeasurePart['mode']; add: boolean; first?: MeasureAnchor };
export function useDeskRuler({
  scene,
  snapping,
  id,
  sewing,
  vertices,
  unit,
  fixture,
  candidate,
  moving,
  busy,
  hidden,
  corners,
  edge,
  hand,
  compact,
  beforeOpen,
}: Params) {
  const scope = useContext(RulerContext)!;
  const { pins, poms, source, update } = scope;
  const pin = pins[0];
  const [menu, open] = useState(false),
    [pick, start] = useState<Pick>(),
    [error, fail] = useState(''),
    [height, setHeight] = useState(''),
    [goal, input] = useState('');
  const contact = useRef<{ id: number } | undefined>(undefined);
  const [hover, show] = useState<Point>();
  const [gap, setGap] = useState<Point[]>();
  const active = !!(menu || pick || gap);
  const base = useMemo(() => pin && readWatch(source, pin, poms), [pin, source, poms]);
  const actual =
    pin &&
    readWatch(
      candidate ?? fixture,
      pin,
      poms,
      !candidate && moving ? { pieceId: id, sewing, vertices: moving } : undefined,
    );
  const pending =
    busy &&
    !candidate &&
    (pin?.pom || !moving || pin?.parts.some((p) => p.pieceId === id && p.sewing !== sewing));
  const exit = () => {
    open(false);
    setGap(undefined);
    start(undefined);
    fail('');
    contact.current = undefined;
    show(undefined);
  };
  useLayoutEffect(() => {
    if (!active) return;
    function interrupt() {
      contact.current = undefined;
      show(undefined);
    }
    function other(e: globalThis.PointerEvent) {
      if (
        menu &&
        e.target instanceof Element &&
        !e.target.closest('[data-ruler-ui],[data-ruler-launch]')
      )
        exit();
      if (contact.current && contact.current.id !== e.pointerId) interrupt();
    }
    window.addEventListener('pointerdown', other, true);
    window.addEventListener('resize', interrupt);
    window.addEventListener('blur', interrupt);
    return () => {
      window.removeEventListener('pointerdown', other, true);
      window.removeEventListener('resize', interrupt);
      window.removeEventListener('blur', interrupt);
    };
  }, [active, menu]);
  useLayoutEffect(() => {
    if (scope.hide || hidden || busy) exit();
  }, [scope.hide, hidden, busy, id, sewing]);
  function display() {
    if (active) {
      exit();
      return;
    }
    beforeOpen?.();
    setHeight(String(Number((pin?.parts.at(-1)?.level ?? 0).toFixed(2))));
    input(pin?.goal?.toString() ?? '');
    open(true);
  }
  function keep(w: Watch) {
    update([w, ...pins.filter((v) => v.id !== w.id)]);
    exit();
  }
  function add(part: MeasurePart, more = false) {
    const seg = measurePart(vertices, part);
    if (!seg || seg.mm < 0.01) {
      fail('Choose two distinct points or a level crossing two edges.');
      return;
    }
    if (more && pin && !pin.pom) keep({ ...pin, goal: undefined, parts: [...pin.parts, part] });
    else keep({ id: uuidv4(), parts: [part] });
  }
  function take(p: Point) {
    if (gap) {
      setGap(gap.length === 2 ? [p] : [...gap, p]);
      return;
    }
    if (!pick) return;
    fail('');
    if (pick.mode === 'width') {
      const level = p.y - Math.min(...vertices.map((v) => v.pointMm.y));
      add(levelPart(level), pick.add);
      return;
    }
    const b = locateMeasure(vertices, p, unit, corners ?? new Set());
    if (!b) {
      fail('Tap on the highlighted contour.');
      return;
    }
    const a = pick.first;
    if (!a) {
      start({ ...pick, first: b });
      return;
    }
    const part: MeasurePart = { pieceId: id, sewing, mode: pick.mode, a, b };
    if (part.mode === 'along') {
      const f = measurePart(vertices, part),
        r = measurePart(vertices, { ...part, reverse: true });
      if (r && f && r.mm < f.mm) part.reverse = true;
    }
    add(part, pick.add);
  }
  const first = gap?.[0] ?? (pick?.first && anchorPoint(vertices, pick.first));
  const end = gap?.[1] ?? hover;
  function local(e: PointerEvent<SVGRectElement>) {
    const m = e.currentTarget.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const q = { x: p.x, y: -p.y };
    if (gap && snapping && scene && !e.altKey)
      return (
        snapAt(
          scene,
          q,
          (e.pointerType === 'touch' ? 12 : 6) * unit,
          gap.length === 1 ? first : undefined,
        )?.at ?? q
      );
    return q;
  }
  const selectMode = (mode: Pick['mode'], add = false) => {
    fail('');
    open(false);
    start({ mode, add });
  };
  const last = pin?.parts.at(-1);
  const project = pin?.pom ? poms.find((p) => p.id === pin.pom) : undefined;
  const levelPart = (level: number): MeasurePart => {
    const a = stationAnchor(vertices[0]!.vertexId);
    return { pieceId: id, sewing, mode: 'width', level, a, b: a };
  };
  const sketch =
    hover && pick?.mode === 'width'
      ? measurePart(vertices, levelPart(hover.y - Math.min(...vertices.map((v) => v.pointMm.y))))
      : undefined;
  const available = menu
    ? poms.map((pom) => {
        const w = { id: 'pom:' + pom.id, pom: pom.id, parts: [] };
        const value = readWatch(fixture, w, poms);
        return { pom, w, value };
      })
    : [];
  const top = scope.session ? 'session' : 'single';
  const button = !hand && (
    <span data-ruler-launch=''>
      <Command
        label='Live measurements'
        pressed={active || !!pin}
        disabled={busy}
        onClick={display}
      >
        <svg
          width='18'
          height='18'
          viewBox='0 0 20 20'
          fill='none'
          stroke='currentColor'
          strokeWidth='1.5'
          aria-hidden='true'
        >
          <path d='M1 6h18v8H1zM5 6v4M10 6v3M15 6v4' />
        </svg>
        <span className='hidden lg:inline'>Measure</span>
      </Command>
    </span>
  );
  const bar =
    scope.hide || hidden ? null : menu ? (
      <div
        data-contour-panel='ruler'
        data-ruler-ui={top}
        role='region'
        aria-label='Live measurements'
        className='text-small'
      >
        <div className='flex items-center justify-between border-b border-borderColor pl-2'>
          Measure · {sewing ? 'Stitch line' : 'Contour'}
          <Command onClick={exit}>Close</Command>
        </div>
        {error && (
          <div role='alert' className='p-2 text-error'>
            {error}
          </div>
        )}
        {pin && (
          <div className='border-b border-borderColor p-1'>
            <div className='p-1'>
              {watchName(pin, scope)} · {actual ? mm(actual.mm) : 'Anchor unavailable'}
            </div>
            {project?.instructions && (
              <div className='p-1 text-labelColor'>{project.instructions}</div>
            )}
            {actual && actual.segments.length > 1 && (
              <div className='p-1'>
                {actual.segments.map((seg, i) => (
                  <div key={i} className='flex justify-between'>
                    <span>{scope.label(seg.pieceId)}</span>
                    <span>{mm(seg.mm)}</span>
                  </div>
                ))}
                {pin.pom === chestPomId && !project?.fullRound
                  ? 'Half of total'
                  : project?.fullRound && pin.pom !== chestPomId
                    ? 'Twice the total'
                    : null}
              </div>
            )}
            {last?.mode === 'width' && last.pieceId === id && last.sewing === sewing && (
              <div className='flex items-center gap-1'>
                <Input
                  aria-label='Height above bottom in mm'
                  className='min-w-0 flex-1'
                  inputMode='decimal'
                  value={height}
                  onChange={(e) => setHeight(e.target.value)}
                />
                <Command
                  onClick={() => {
                    const level = Number(height.replace(',', '.'));
                    if (
                      !height.trim() ||
                      !Number.isFinite(level) ||
                      level < 0 ||
                      !measurePart(vertices, levelPart(level))
                    )
                      return fail('Choose a height in mm where two edges cross.');
                    keep({ ...pin, parts: [...pin.parts.slice(0, -1), levelPart(level)] });
                  }}
                >
                  mm from bottom
                </Command>
              </div>
            )}
            <div className='flex flex-wrap'>
              {last?.mode === 'along' && (
                <Command
                  onClick={() =>
                    keep({
                      ...pin,
                      parts: [...pin.parts.slice(0, -1), { ...last, reverse: !last.reverse }],
                    })
                  }
                >
                  Other arc
                </Command>
              )}
              {last && <Command onClick={() => selectMode(last.mode, true)}>Add span</Command>}
              {pin.parts.length > 1 && (
                <Command
                  onClick={() => keep({ ...pin, goal: undefined, parts: pin.parts.slice(0, -1) })}
                >
                  Remove last
                </Command>
              )}
              <Command
                onClick={() => {
                  update(pins.slice(1));
                  exit();
                }}
              >
                Unpin
              </Command>
            </div>
            {pin.goal && (
              <div className='p-1 text-labelColor'>
                Target {mm(pin.goal)} · {pin.pom ? 'Check only' : 'Drag a point or edge to snap'}
              </div>
            )}
            <div className='flex items-center gap-1'>
              <Input
                aria-label='Measurement goal in mm'
                className='min-w-0 flex-1'
                inputMode='decimal'
                placeholder='Target (mm)'
                value={goal}
                onChange={(e) => input(e.target.value)}
              />
              <Command
                onClick={() => {
                  const n = Number(goal.replace(',', '.'));
                  if (!Number.isFinite(n) || n <= 0) return fail('Enter a positive length in mm.');
                  keep({ ...pin, goal: n });
                }}
              >
                Set target
              </Command>
              {pin.goal && (
                <Command onClick={() => keep({ ...pin, goal: undefined })}>Clear</Command>
              )}
            </div>
          </div>
        )}
        {pins.slice(1).map((w) => (
          <Command key={w.id} onClick={() => keep(w)}>
            <span className='normal-case'>{watchName(w, scope)}</span>
          </Command>
        ))}
        {edge && (
          <Command
            onClick={() =>
              add({
                pieceId: id,
                sewing,
                mode: 'along',
                a: stationAnchor(edge.startId),
                b: stationAnchor(edge.endId),
              })
            }
          >
            Pin selected edge
          </Command>
        )}
        <div className='flex flex-wrap gap-1 border-b border-borderColor py-1'>
          {scene && (
            <Command
              onClick={() => {
                open(false);
                setGap([]);
              }}
            >
              Between lines
            </Command>
          )}
          {Object.entries(titles).map(([k, title]) => (
            <Command key={k} onClick={() => selectMode(k as Pick['mode'])}>
              {title}
            </Command>
          ))}
        </div>
        {available.length > 0 && (
          <div className='px-2 pt-2 text-labelColor'>Project measurements</div>
        )}
        {available.map(({ pom, w, value }) => (
          <Command
            key={pom.id}
            disabled={!value}
            pressed={pin?.pom === pom.id}
            onClick={() => keep(pins.find((p) => p.id === w.id) ?? w)}
          >
            <span className='flex w-full items-center justify-between gap-2 whitespace-normal text-left normal-case'>
              <span>{pom.name}</span>
              <span>
                {value
                  ? mm(value.mm)
                  : pom.spatial || pom.torsoSection
                    ? 'Saved 3D'
                    : pom.manual
                      ? 'Manual'
                      : 'Unavailable'}
              </span>
            </span>
          </Command>
        ))}
      </div>
    ) : gap ? (
      <div data-ruler-ui={top} data-pick-measure='' className='flex items-center gap-1 px-2'>
        <span data-gap-reading=''>
          {first && end
            ? mm(dist(first, end)) +
              ' · ΔX ' +
              signed(end.x - first.x) +
              ' · ΔY ' +
              signed(end.y - first.y)
            : first
              ? 'Tap the second point'
              : 'Tap the first point'}
        </span>
        <Command onClick={exit}>{gap.length === 2 ? 'Done' : 'Cancel'}</Command>
      </div>
    ) : pick ? (
      <div data-ruler-ui={top} data-pick-measure='' className='flex items-center gap-1 px-2'>
        <span>
          {error ||
            (pick.mode === 'width'
              ? 'Tap the level across the piece'
              : titles[pick.mode] + (first ? ' · tap the second point' : ' · tap the first point'))}
        </span>
        <Command onClick={exit}>Cancel</Command>
      </div>
    ) : pin ? (
      <div data-ruler-ui={top} data-live-measure='' className='tabular-nums'>
        <Command disabled={hand || busy} onClick={display} label='Pinned measurement'>
          <span className='normal-case'>
            <span className='block truncate text-left'>{watchName(pin, scope)}</span>
            <span data-measure-value='' className='block text-left text-highlightColor'>
              {pending ? (
                'Checking…'
              ) : actual ? (
                <>
                  {!compact && base && Math.abs(base.mm - actual.mm) > 0.004
                    ? mm(base.mm) + ' → '
                    : ''}
                  {mm(actual.mm)}
                  {pin.goal
                    ? ' · ' + signed(actual.mm - pin.goal) + ' vs target'
                    : base && Math.abs(base.mm - actual.mm) > 0.004
                      ? ' (' + signed(actual.mm - base.mm) + ')'
                      : ''}
                </>
              ) : (
                'Anchor unavailable'
              )}
            </span>
          </span>
        </Command>
      </div>
    ) : null;
  const inkLayer = scope.inspection ? (
    <MeasureInk reading={scope.inspection} id={id} unit={unit} />
  ) : scope.hide || hidden ? null : (
    <>
      {!pick && !gap && <MeasureInk reading={pending ? undefined : actual} id={id} unit={unit} />}
      {(pick || gap) && (
        <g data-ruler-pick={pick?.mode ?? 'gap'}>
          <polygon
            points={coords(vertices.map((v) => v.pointMm))}
            stroke={ink}
            strokeWidth={unit * 1.6}
            fill='none'
            pointerEvents='none'
          />
          {sketch && (
            <MeasureInk reading={{ segments: [sketch], mm: sketch.mm }} id={id} unit={unit} />
          )}
          {first && end && (
            <line
              x1={first.x}
              y1={-first.y}
              x2={end.x}
              y2={-end.y}
              stroke={ink}
              strokeWidth={unit}
              strokeDasharray={unit * 3}
            />
          )}
          {first && <circle cx={first.x} cy={-first.y} r={6 * unit} fill={ink} />}
          {gap && first && end && (
            <text
              x={(first.x + end.x) / 2}
              y={-(first.y + end.y) / 2 - unit * 12}
              textAnchor='middle'
              fill={ink}
              stroke={paper}
              strokeWidth={4 * unit}
              paintOrder='stroke'
              fontSize={12 * unit}
            >
              {mm(dist(first, end))}
            </text>
          )}
          {end && (
            <circle
              cx={end.x}
              cy={-end.y}
              r={4 * unit}
              fill={paper}
              stroke={ink}
              strokeWidth={unit * 1.5}
            />
          )}
          <rect
            x={-100000}
            y={-100000}
            width={200000}
            height={200000}
            fill='transparent'
            className='cursor-crosshair'
            onPointerDown={(e) => {
              e.stopPropagation();
              if (e.button || !e.isPrimary) return;
              const p = local(e);
              if (!p) return;
              contact.current = { id: e.pointerId };
              e.currentTarget.setPointerCapture(e.pointerId);
              show(p);
            }}
            onPointerMove={(e) => {
              e.stopPropagation();
              if (
                contact.current?.id === e.pointerId ||
                (gap && gap.length < 2 && e.pointerType === 'mouse')
              )
                show(local(e));
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              if (contact.current?.id !== e.pointerId) return;
              contact.current = undefined;
              show(undefined);
              const p = local(e);
              if (p) take(p);
            }}
            onLostPointerCapture={() => {
              contact.current = undefined;
              show(undefined);
            }}
            onPointerCancel={() => {
              contact.current = undefined;
              show(undefined);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          />
        </g>
      )}
    </>
  );
  // Pulling toward a target keeps the user's drag direction. Solve against
  // the same station weights as the drag and refuse an ill-conditioned snap.
  function magnet(delta: Point, move: (d: Point) => ContourMove) {
    if (!pin?.goal || pin.pom || !pin.parts.some((p) => p.pieceId === id && p.sewing === sewing))
      return delta;
    const len = dist(delta, { x: 0, y: 0 });
    if (len < unit) return delta;
    const offset = (d: number) => ({ x: delta.x * (1 + d / len), y: delta.y * (1 + d / len) });
    const difference = (d: number) => {
      const points = motionPoints(vertices, move(offset(d)));
      const val = readWatch(fixture, pin, poms, {
        pieceId: id,
        sewing,
        vertices: vertices.map((v, i) => ({ ...v, pointMm: points[i]! })),
      });
      return val ? val.mm - pin.goal! : NaN;
    };
    try {
      const first = difference(0);
      if (Math.abs(first) > unit * 6) return delta;
      const slope = (difference(0.1) - first) / 0.1;
      if (Math.abs(slope) < 0.05) return delta;
      const d = -first / slope;
      if (Math.abs(d) < Math.min(6 * unit, len * 0.9) && Math.abs(difference(d)) < 0.02)
        return offset(d);
    } catch {
      /* A geometric constraint can reject this direction. Keep the free gesture. */
    }
    return delta;
  }
  return { button, bar, inkLayer, exit, active, picking: !!(pick || gap), display, magnet };
}

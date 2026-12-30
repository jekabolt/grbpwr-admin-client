import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Select } from 'ui';
import { resolvePointLineBinding } from './point-line-binding';
import { pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { projectDart, applyShirtDarts, shirtDartsSchema, type ShirtDart } from './darts';
import { markPath, patternBindingReference, type PatternMark } from './pattern-marks';
import { useContext } from 'react';
import { DeskNavigation, DeskState } from './desk-surface';
import { snapScene, nearestRail } from './internal-snap';
import { InternalCanvas, attr, type Overlay } from './internal-canvas';
import { Action, Field, fmt, numberOf } from './internal-fields';
import {
  materialize,
  balancePair,
  pinPocket,
  pocketShape,
  knifePleat,
  makeDart,
  stitchRows,
  type PickedLine,
} from './internal-construction';
import {
  inventory,
  internalFrame,
  put,
  validateInternal,
  type Catalog,
  type Marks,
} from './internal-model';
import { nearestStation } from './internal-geometry';
import { shirtStitchingContour } from './sewing';
import { shownPrecisionCut } from './precision-pattern-preview';

const titles = {
  pocket: 'Pocket',
  topstitch: 'Topstitch',
  pleat: 'Pleat',
  dart: 'Dart',
  balance: 'Match marks',
};
type Mode = keyof typeof titles;
type Props = {
  launch?: (request: import('./contour-review').ConstructionRequest) => void;
  changed?: boolean;
  inspectRecipe?: boolean;
  edgeStart?: import('./point-line-binding').BoundaryReference;
  f: ShirtFixture;
  catalog: Catalog;
  marks: Marks;
  pieceId: string;
  darts: ShirtDart[];
  initial?: PatternMark;
  label: (s: string) => string;
  error: string;
  clear: () => void;
  close: () => void;
  resize: () => void;
  save: (m: Marks, d: ShirtDart[], id?: string) => void;
  placket?: () => void;
};
export function dartGuides(
  f: ShirtFixture,
  darts: ShirtDart[],
  id: string,
  muted = true,
): Overlay[] {
  return darts
    .filter((d) => d.pieceId === id)
    .flatMap((d) => {
      try {
        const p = projectDart(f, d);
        return [
          { points: p.left, muted },
          { points: p.right, muted },
        ];
      } catch {
        return [];
      }
    });
}
const order = (m: PatternMark) =>
  m.internalRecipe && 'order' in m.internalRecipe ? m.internalRecipe.order : 0;
const noop = () => {};
const defaults = {
  mm: '50',
  offset: '25',
  width: '100',
  height: '115',
  corner: '15',
  angle: '0',
  depth: '15',
  gap: '5',
  pitch: '3',
  rows: '1',
  spacing: '5',
  intake: '15',
  waist: '50',
};
export function InternalTools({
  launch,
  changed,
  resize,
  inspectRecipe,
  edgeStart,
  f,
  catalog,
  marks,
  pieceId,
  darts,
  initial,
  label,
  error,
  clear,
  close,
  save,
  placket,
}: Props) {
  const zoom = useRef<() => void>(null);
  const [mode, setMode] = useState<Mode>();
  useLayoutEffect(resize, [mode, resize]);
  const [values, setValues] = useState(defaults);
  const [axis, setAxis] = useState<Point[]>([]);
  const [first, setFirst] = useState<PickedLine>();
  const [second, setSecond] = useState<PickedLine>();
  const [match, setMatch] = useState('');
  const [flip, setFlip] = useState(false);
  const [edge, setEdge] = useState(false);
  const [rounded, setRounded] = useState(false);
  const [pin, setPin] = useState(false);
  const [edit, setEdit] = useState<ShirtDart>();
  const [notice, setNotice] = useState('');
  const { snapping: snap } = useContext(DeskState)!;
  const [replace, setReplace] = useState<PatternMark[]>([]);
  const activeId = match || pieceId;
  const piece = f.pieces.find((p) => p.pieceId === activeId)!;
  const items = useMemo(() => inventory(catalog, marks, activeId), [catalog, marks, activeId]);
  const scene = useMemo(
    () =>
      snapScene(
        f,
        activeId,
        items,
        shownPrecisionCut(f, piece),
        shirtStitchingContour(f, activeId),
      ),
    [f, piece, items, activeId],
  );
  const current = match ? second : first;
  const ref =
    current &&
    patternBindingReference(
      internalFrame(f, materialize(marks, current)),
      activeId,
      current.reference,
    )?.points;
  const anchor = initial?.pointBindings?.[0];
  function reset() {
    clear();
    setNotice('');
  }
  function start(next?: Mode, dart?: ShirtDart, existing?: PatternMark) {
    reset();
    setMode(next);
    setAxis([]);
    setFirst(undefined);
    setSecond(undefined);
    setMatch('');
    setFlip(false);
    setPin(false);
    setEdit(dart);
    setEdge(dart?.kind === 'edge');
    setRounded(dart?.kind === 'fish-eye' && dart.profile === 'rounded');
    setReplace([]);
    const v = { ...defaults };
    if (dart) {
      v.intake = fmt(dart.widthMm);
      if (dart.kind === 'fish-eye') v.waist = fmt(dart.widest * 100);
    }
    const r = existing?.internalRecipe;
    if (r && 'group' in r) {
      const members = marks
        .filter(
          (m) =>
            m.internalRecipe && 'group' in m.internalRecipe && m.internalRecipe.group === r.group,
        )
        .sort((a, b) => order(a) - order(b));
      setReplace(members);
      if (r.kind === 'pleat') {
        setAxis([...markPath(f, members[0]!)]);
        setFlip(r.side < 0);
        v.depth = fmt(r.depth);
      } else {
        const distances = members.map((m) =>
          m.internalRecipe?.kind === 'topstitch' ? m.internalRecipe.distance : 0,
        );
        setFirst({ pieceId, reference: r.reference });
        v.gap = fmt(Math.abs(distances[0]!));
        setFlip(distances[0]! < 0);
        v.pitch = fmt(members[0]!.stitchMm ?? 3);
        v.rows = String(members.length);
        if (distances.length > 1) v.spacing = fmt(Math.abs(distances[1]! - distances[0]!));
      }
    } else if (existing && r?.kind === 'pocket') {
      setReplace([existing]);
      for (const k of ['width', 'height', 'corner', 'angle'] as const) v[k] = fmt(r[k]);
      if (anchor?.station.unit === 'mm') {
        setFirst({ pieceId, reference: anchor.reference, fromEnd: anchor.fromEnd });
        v.mm = fmt(anchor.station.value);
        v.offset = fmt(anchor.offsetMm);
      }
    } else if (
      next === 'topstitch' &&
      initial &&
      scene.rails.some((l) => l.id === initial.id && l.reference)
    ) {
      setFirst({ pieceId, reference: { kind: 'mark', markId: initial.id }, source: initial });
    }
    setValues(v);
  }
  const options = useRef<HTMLElement>(null);
  const started = useRef(false);
  useLayoutEffect(() => {
    if (!started.current && edgeStart) {
      started.current = true;
      start('topstitch');
      setFirst({ pieceId, reference: edgeStart });
      setFlip(patternBindingReference(f, pieceId, edgeStart)?.insideSign === -1);
    }
    if (!started.current && inspectRecipe && initial?.internalRecipe) {
      started.current = true;
      start(initial.internalRecipe.kind, undefined, initial);
    }
  });
  const focus = (name: string) => () =>
    options.current?.querySelector<HTMLInputElement>('input[aria-label="' + name + '"]')?.focus();
  function tap(q: Point) {
    reset();
    if (mode === 'dart' || mode === 'pleat') {
      setAxis(axis.length === 1 ? [axis[0]!, q] : [q]);
      return;
    }
    if (mode === 'pocket' && first && ref) {
      const near = nearestStation(ref, q);
      setValues({
        ...values,
        mm: fmt(first.fromEnd ? pathOf(ref, false)!.total - near.mm : near.mm),
        offset: fmt(near.offset),
      });
      return;
    }
    const rail = nearestRail(
      scene.rails.filter(
        (r) =>
          r.reference &&
          !replace.some((m) => m.id === r.id) &&
          !(pin && initial && r.id === initial.id),
      ),
      q,
      16,
    );
    if (!rail?.reference) {
      setNotice('Tap closer to a seam, cut edge or internal line.');
      return;
    }
    const picked = {
      pieceId: activeId,
      reference: rail.reference,
      source: items.find((o) => o.mark.id === rail.id)?.mark,
    };
    if (match) {
      setSecond(picked);
      return;
    }
    setFirst(picked);
    const mm = nearestStation(rail.points, q).mm;
    setValues({ ...values, mm: fmt(Math.floor(mm * 1000) / 1000) });
    if (mode === 'topstitch') setFlip((rail.insideSign ?? 1) < 0);
  }
  const n = (k: keyof typeof defaults) => numberOf(values[k]);
  function build() {
    const base = materialize(
      marks.filter((m) => !replace.includes(m)),
      ...[first, second].filter((r): r is PickedLine => !!r),
    );
    const frame = internalFrame(f, base);
    let updates: PatternMark[] = [];
    if (mode === 'dart') {
      if (axis.length !== 2 && !(!axis.length && edit)) return;
      const dart: ShirtDart =
        axis.length === 2
          ? makeDart(
              f,
              piece,
              axis[0]!,
              axis[1]!,
              n('intake'),
              edge,
              rounded,
              n('waist') / 100,
              edit,
            )
          : edit!.kind === 'edge'
            ? { ...edit!, widthMm: n('intake') }
            : {
                ...edit!,
                widthMm: n('intake'),
                profile: rounded ? 'rounded' : 'straight',
                widest: n('waist') / 100,
              };
      const ds = edit ? darts.map((d) => (d === edit ? dart : d)) : [...darts, dart];
      if (!shirtDartsSchema.safeParse(ds).success)
        throw Error('Use at least 2 mm intake and position the widest point at 10–90%.');
      applyShirtDarts(f, ds, true);
      return { next: marks, ds, updates, dart };
    }
    if (mode === 'pleat' && axis.length === 2)
      updates = knifePleat(f, piece, axis[0]!, axis[1]!, n('depth'), flip ? -1 : 1);
    if (mode === 'balance' && first && second) updates = balancePair(frame, first, second, n('mm'));
    if (mode === 'pocket' && first)
      updates = [
        pin && initial
          ? pinPocket(frame, initial, first, n('mm'), n('offset'))
          : pocketShape(
              frame,
              first,
              n('mm'),
              n('offset'),
              n('width'),
              n('height'),
              n('corner'),
              n('angle'),
            ),
      ];
    if (mode === 'topstitch' && first) {
      if (n('gap') < 0) throw Error('Use Flip side to change direction.');
      updates = stitchRows(
        frame,
        first,
        n('gap') * (flip ? -1 : 1),
        n('pitch'),
        n('rows'),
        n('spacing'),
      );
    }
    if (!updates.length) return;
    updates = updates.map((m, i) => (replace[i] ? { ...m, id: replace[i]!.id } : m));
    const next = put(base, ...updates);
    validateInternal(f, marks, next);
    return { next, ds: darts, updates, dart: undefined };
  }
  let preview: ReturnType<typeof build>,
    issue = '';
  try {
    preview = build();
  } catch (e) {
    issue = e instanceof Error ? e.message : String(e);
  }
  const overlays: Overlay[] = dartGuides(
    f,
    darts.filter((d) => d !== edit),
    activeId,
  );
  if (preview?.dart) {
    const guides = dartGuides(f, [preview.dart], activeId, false);
    if (guides[0]) {
      guides[0].label = values.intake + ' mm intake';
      guides[0].edit = focus('Intake');
    }
    overlays.push(...guides);
  }
  if (preview)
    for (const m of preview.updates.filter((m) => m.pieceId === activeId)) {
      if (mode === 'balance') continue;
      const points = markPath(internalFrame(f, preview.next), m);
      const label =
        mode === 'pocket' && !pin
          ? values.width + ' × ' + values.height
          : mode === 'pleat' && order(m) === 2
            ? values.depth + ' mm fold'
            : mode === 'topstitch' && order(m) === 0
              ? values.rows + ' × ' + values.pitch + ' mm stitch'
              : undefined;
      overlays.push({
        points,
        label,
        edit: label
          ? focus(mode === 'pocket' ? 'Width' : mode === 'pleat' ? 'Depth' : 'Stitch length')
          : undefined,
      });
    }
  if (axis.length && !preview) overlays.push({ points: axis });
  if (ref && current && mode !== 'topstitch') {
    overlays.push({ points: [current.fromEnd ? ref.at(-1)! : ref[0]!], label: '0' });
    const pos = resolvePointLineBinding(
      { points: ref },
      {
        station: { unit: 'mm', value: Number(values.mm.replace(',', '.')) },
        offsetMm: mode === 'pocket' ? Number(values.offset.replace(',', '.')) : 0,
        fromEnd: current.fromEnd ? true : undefined,
      },
    );
    if (pos && mode === 'balance')
      overlays.push({ points: [pos.target], edit: focus('Along'), label: values.mm + ' mm' });
    if (pos && mode === 'pocket' && preview)
      overlays.push({
        points: [pos.base, pos.target],
        muted: true,
        edit: focus('Offset'),
        label: String(Number(Number(values.offset.replace(',', '.')).toFixed(1))) + ' mm',
      });
  }
  const peer = match ? first : second;
  const peerShape =
    peer && mode === 'balance' && preview
      ? (() => {
          const piece = f.pieces.find((p) => p.pieceId === peer.pieceId)!;
          const frame = internalFrame(f, preview.next);
          const line = patternBindingReference(frame, peer.pieceId, peer.reference)?.points;
          const point = markPath(
            frame,
            preview.updates.find((m) => m.pieceId === peer.pieceId)!,
          )[0];
          const contour = shownPrecisionCut(frame, piece);
          if (!line || !point || !contour.length) return;
          const xs = contour.map((p) => p.x),
            ys = contour.map((p) => -p.y);
          const x = Math.min(...xs),
            y = Math.min(...ys);
          const width = Math.max(...xs) - x,
            height = Math.max(...ys) - y;
          const u = Math.max(width / 84, height / 108);
          return (
            <Button
              variant='secondary'
              size='xs'
              type='button'
              aria-label='View matched piece'
              className='absolute bottom-2 left-2 flex h-auto flex-col items-center border border-borderColor bg-bgColor p-1'
              onClick={() => {
                reset();
                setMatch(peer.pieceId === pieceId ? '' : peer.pieceId);
              }}
            >
              <svg
                width={92}
                height={116}
                viewBox={[x - 5 * u, y - 5 * u, width + 10 * u, height + 10 * u].join(' ')}
                fill='none'
              >
                <polygon points={attr(contour)} stroke='currentColor' strokeWidth={u} />
                <polyline
                  points={attr(line)}
                  stroke='var(--color-highlightColor)'
                  strokeWidth={1.5 * u}
                />
                <circle cx={point.x} cy={-point.y} r={4 * u} fill='var(--color-highlightColor)' />
              </svg>
              <span className='max-w-24 truncate'>{label(peer.pieceId)} →</span>
            </Button>
          );
        })()
      : undefined;
  const field = (k: keyof typeof defaults, name: string) => (
    <Field
      name={name}
      value={values[k]}
      update={(v) => {
        reset();
        setValues({ ...values, [k]: v });
      }}
    />
  );
  const canPin =
    initial &&
    !initial.internalRecipe &&
    items.some((o) => o.mark.id === initial.id && !o.lock) &&
    ['polygon', 'rectangle', 'ellipse', 'line', 'curve'].includes(initial.mode);
  const tip =
    preview?.dart || (mode === 'pleat' && preview)
      ? 'Tap to redraw the axis'
      : mode === 'pocket' && first
        ? pin
          ? 'Tap to place the first point'
          : 'Tap to place the top left corner'
        : mode === 'balance' && first && !match
          ? 'Choose the matching piece'
          : mode === 'balance' && second && match
            ? 'Check direction from 0'
            : mode === 'topstitch' && first
              ? 'Tap another edge to change the path'
              : mode === 'pleat'
                ? axis.length === 1
                  ? 'Place the end of the fold'
                  : 'Tap the start of the fold'
                : mode === 'dart'
                  ? axis.length === 1
                    ? 'Place the dart tip'
                    : edge
                      ? 'Tap the mouth on a cut edge'
                      : 'Tap the first dart tip'
                  : 'Tap a stitch line, cut edge or internal line';
  const flipSide = (
    <Action
      run={() => {
        reset();
        setFlip(!flip);
      }}
    >
      Flip side
    </Action>
  );
  return (
    <>
      <div className='internal-stage relative flex min-h-0 flex-1'>
        <div className='internal-grid relative min-h-0 min-w-0 flex-1'>
          <InternalCanvas
            key={activeId}
            scene={scene}
            tracks={[]}
            snapping={snap}
            pointMode={false}
            copying={false}
            allowGrab={false}
            omit={new Set()}
            zoomSelection={zoom}
            fixture={f}
            piece={piece}
            items={items.filter((o) => !replace.includes(o.mark))}
            target={{ kind: 'whole' }}
            isolated={false}
            group={[]}
            drawing={mode ? (axis.length === 1 ? axis : []) : undefined}
            reference={ref}
            measureOrigin
            overlays={overlays}
            pick={noop}
            move={noop}
            draw={tap}
            cancel={noop}
          />
          {peerShape}
          <DeskNavigation />
        </div>
        <aside
          ref={options}
          data-internal-panel='tools'
          className='flex shrink-0 flex-col gap-3 overflow-auto border-borderColor p-3'
        >
          <div className='flex items-center justify-between'>
            {mode ? titles[mode] + ' · mm' : 'Construct'}
            <span className='text-labelColor'>{label(activeId)}</span>
          </div>
          {!mode ? (
            <>
              {initial?.internalRecipe && (
                <Action main run={() => start(initial.internalRecipe!.kind, undefined, initial)}>
                  Edit {titles[initial.internalRecipe.kind]}
                </Action>
              )}
              <div className='construction-menu'>
                <Action disabled={!placket} run={() => placket?.()}>
                  Placket
                </Action>
                {(Object.keys(titles) as Mode[]).map((k) => (
                  <Action key={k} run={() => start(k)}>
                    {titles[k]}
                  </Action>
                ))}
              </div>
              {launch && (
                <details>
                  <summary className='flex min-h-11 cursor-pointer items-center underline'>
                    Piece operations
                  </summary>
                  <div className='flex flex-wrap gap-1'>
                    <Action run={() => launch({ kind: 'spread', pieceId })}>
                      Slash &amp; spread
                    </Action>
                    <Action run={() => launch({ kind: 'pivot', pieceId })}>Pivot</Action>
                    {darts
                      .filter((d) => d.pieceId === pieceId && d.kind === 'edge' && !d.fixedMouth)
                      .map((dart, i) => (
                        <Action
                          key={dart.id}
                          run={() => launch({ kind: 'transfer', pieceId, dartId: dart.id })}
                        >
                          Transfer dart {i + 1}
                        </Action>
                      ))}
                  </div>
                  <p>
                    {changed
                      ? 'Facing and cutting apply the current draft first.'
                      : 'Open the facing or cutting tool on this piece.'}
                  </p>
                  <div className='flex flex-wrap gap-1'>
                    <Action run={() => launch({ kind: 'facing', pieceId })}>
                      {changed ? 'Apply & open ' : ''}Facing
                    </Action>
                    {initial &&
                    ['curve', 'line'].includes(initial.mode) &&
                    !initial.stitchMm &&
                    marks.some((m) => m.id === initial.id) ? (
                      <Action run={() => launch({ kind: 'cut', pieceId, markId: initial.id })}>
                        {changed ? 'Apply & ' : ''}Preview cut on selected line
                      </Action>
                    ) : (
                      <Action run={() => launch({ kind: 'cut', pieceId })}>
                        {changed ? 'Apply & open ' : ''}Cut by line
                      </Action>
                    )}
                  </div>
                </details>
              )}
              {!placket && (
                <span className='text-labelColor'>
                  Select a row to pair it with the same number of marks on another piece.
                </span>
              )}
              {darts
                .filter((d) => d.pieceId === pieceId && !(d.kind === 'edge' && d.fixedMouth))
                .map((dart, i) => (
                  <Action key={dart.id} run={() => start('dart', dart)}>
                    Edit dart {i + 1} · {fmt(dart.widthMm)} mm
                  </Action>
                ))}
            </>
          ) : (
            <>
              <div aria-live='polite'>{tip}</div>
              {mode === 'balance' && first && (
                <Select
                  native
                  aria-label='Matching piece'
                  value={match}
                  onChange={(e) => {
                    reset();
                    if (e.target.value && e.target.value !== second?.pieceId) setSecond(undefined);
                    setMatch(e.target.value);
                  }}
                >
                  <option value=''>{label(pieceId)} · start</option>
                  {f.pieces
                    .filter((p) => p.pieceId !== pieceId)
                    .map((p) => (
                      <option key={p.pieceId} value={p.pieceId}>
                        {label(p.pieceId)}
                      </option>
                    ))}
                </Select>
              )}
              {current && ref && (
                <>
                  <span className='text-labelColor'>
                    {current.reference.kind !== 'boundary'
                      ? 'Internal line'
                      : current.reference.role === 'sewing-boundary'
                        ? 'Stitch line'
                        : 'Cut edge'}{' '}
                    · {fmt(pathOf(ref, false)?.total ?? 0)} mm
                  </span>
                  {mode !== 'topstitch' && (
                    <div className='flex flex-wrap gap-1'>
                      <Action
                        active={!!current.fromEnd}
                        run={() => {
                          reset();
                          (match ? setSecond : setFirst)({ ...current, fromEnd: !current.fromEnd });
                        }}
                      >
                        Reverse start
                      </Action>
                      {mode === 'pocket' && (
                        <Action
                          run={() => {
                            reset();
                            setFirst(undefined);
                          }}
                        >
                          Change line
                        </Action>
                      )}
                    </div>
                  )}
                </>
              )}
              <div className='construction-fields gap-2'>
                {(mode === 'pocket' || mode === 'balance') && field('mm', 'Along')}
                {mode === 'pocket' && (
                  <>
                    {field('offset', 'Offset')}
                    {!pin && (
                      <>
                        {field('width', 'Width')}
                        {field('height', 'Height')}
                        {field('corner', 'Corner')}
                        {field('angle', 'Angle °')}
                      </>
                    )}
                  </>
                )}
                {mode === 'topstitch' && (
                  <>
                    {field('gap', 'From line')}
                    {field('pitch', 'Stitch length')}
                    {field('rows', 'Rows')}
                    {field('spacing', 'Row spacing')}
                  </>
                )}
                {mode === 'pleat' && field('depth', 'Depth')}
                {mode === 'dart' && (
                  <>
                    {field('intake', 'Intake')}
                    {!edge && field('waist', 'Widest %')}
                  </>
                )}
              </div>
              {mode === 'pocket' && canPin && (
                <Action
                  active={pin}
                  run={() => {
                    reset();
                    setPin(!pin);
                    setFirst(undefined);
                  }}
                >
                  Use selected shape
                </Action>
              )}
              {(mode === 'pleat' || mode === 'topstitch') && flipSide}
              {mode === 'dart' && (
                <div className='flex flex-wrap gap-1'>
                  {!edit && (
                    <Action
                      active={edge}
                      run={() => {
                        reset();
                        setEdge(!edge);
                        setAxis([]);
                      }}
                    >
                      Edge dart
                    </Action>
                  )}
                  {!edge && (
                    <Action
                      active={rounded}
                      run={() => {
                        reset();
                        setRounded(!rounded);
                      }}
                    >
                      Rounded
                    </Action>
                  )}
                </div>
              )}
              {!!axis.length && (
                <Action
                  run={() => {
                    reset();
                    setAxis(axis.slice(0, -1));
                  }}
                >
                  Undo point
                </Action>
              )}
              {edit && (
                <Action
                  run={() =>
                    save(
                      marks,
                      darts.filter((d) => d !== edit),
                    )
                  }
                >
                  Remove dart
                </Action>
              )}
              {!!replace.length && (
                <Action
                  run={() =>
                    save(
                      marks.filter((m) => !replace.includes(m)),
                      darts,
                    )
                  }
                >
                  Remove construction
                </Action>
              )}
            </>
          )}
        </aside>
      </div>
      {(error || notice || issue) && (
        <div role='alert' className='border-t border-borderColor px-2 py-1 text-error'>
          {error || notice || issue}
        </div>
      )}
      <footer className='flex shrink-0 justify-end gap-1 border-t border-borderColor p-2'>
        <Action run={close}>Cancel</Action>
        {mode && (
          <>
            <Action run={() => start()}>Tools</Action>
            <Action
              main
              disabled={!preview || !!notice}
              run={() => {
                if (preview) save(preview.next, preview.ds, preview.updates[0]?.id);
              }}
            >
              {edit || replace.length ? 'Update' : 'Add'} {titles[mode]}
            </Action>
          </>
        )}
      </footer>
    </>
  );
}

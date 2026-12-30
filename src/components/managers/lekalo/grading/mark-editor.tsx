import { Button, Input, Select } from 'ui';
import { dist, signedArea } from 'lib/grade-map/geom';
import type { GradeArtwork, ShirtFixture } from '../fixture';
import type { PieceGrading } from './operations';
import type { MarkRule } from './document';
import { markPreview, markProtection, type MarkSelection } from './marks';
import { frontGuideRule, inheritedGuides, type MarkGuides } from './mark-guides';
import { gridLabel } from './height-grid';
import type { GradeScene } from './view';
import { gradeNumber } from './rules';
import { lineBounds, linePivot, rigidLine } from './internal';
import { dartDefaults, drillDart, sourceDart } from './dart';
import { pleatGroup, pleatFrame } from './pleat';
import { firstStroke } from './notches';

type Artwork = ReadonlyMap<string, GradeArtwork>;
const kinds = ['notches', 'drills', 'internal'] as const;
const captions = { notches: 'NOTCH', drills: 'DRILL', internal: 'LINE' };
type Item = NonNullable<GradeArtwork['features']>[MarkRule['kind']][number];
const isDart = (label?: string) => label === 'draft-cad:dart' || label === 'draft-cad:fish-eye';
function caption(m: Item) {
  if (m.kind === 'notch' && m.authoredGroup) return m.authoredGroup.shape.toUpperCase();
  if (m.kind === 'notch' && m.seamSourceAt) return 'CUT + SEAM';
  if (m.kind !== 'internal') return m.at.x.toFixed(1) + ', ' + m.at.y.toFixed(1);
  if (m.pts.length < 2) return 'INCOMPLETE';
  if (m.authoredTurnAllowance)
    return m.authoredTurnAllowance.variant === 'single-turn-hem' ? 'HEM' : 'FACING';
  if (m.label?.startsWith('pleat:')) return m.label.slice(6).replace('-', ' ').toUpperCase();
  const { width, height } = lineBounds(m.pts);
  if (m.label?.startsWith('draft-cad:')) return width.toFixed(1) + ' × ' + height.toFixed(1);
  return (
    (m.label ?? (m.closed ? 'CLOSED' : 'OPEN')) +
    ' · ' +
    width.toFixed(1) +
    ' × ' +
    height.toFixed(1)
  );
}
type MarkMode = 'point' | 'xy' | 'fraction' | 'start' | 'end' | 'guides';
export type MarkEntry = MarkSelection & {
  model: PieceGrading;
  mode: MarkMode;
  start: string;
  end: string;
  clockwise: boolean;
  value: string;
  x: string;
  y: string;
  replace: string;
  existing: boolean;
  edited?: boolean;
  shapeOpen: boolean;
  sizesOpen?: boolean;
  additional?: string[];
  guides?: MarkGuides;
  across?: string;
  down?: string;
  pivot: NonNullable<MarkRule['shape']>['pivot'];
  angle: string;
  width?: string;
  height?: string;
  dart?: NonNullable<MarkRule['dart']>;
  fixedMouth?: boolean;
  intake?: string;
  length?: string;
  waist?: string;
  closed?: boolean;
  span?: string;
  turn?: boolean;
  extend?: boolean;
};
export function openMark(
  model: PieceGrading,
  scene: GradeScene,
  selection: MarkSelection,
  selected: string,
  artwork: Artwork,
  fixture: ShirtFixture = scene.fixture,
): MarkEntry {
  const { sheet } = model;
  if (
    selection.kind === 'drills' &&
    !sheet.marks?.some(
      (m) => m.size === selection.size && m.kind === 'drills' && m.from.index === selection.index,
    )
  ) {
    const owner = drillDart(artwork.get(sheet.projectSize ?? sheet.base), selection.index);
    if (owner !== undefined) selection = { ...selection, kind: 'internal', index: owner };
  }
  const group =
    selection.kind === 'internal'
      ? pleatGroup(
          artwork.get(sheet.projectSize ?? sheet.base)?.features?.internal ?? [],
          selection.index,
        )
      : undefined;
  if (group) selection = { ...selection, index: group[0].index };
  if (selection.kind === 'notches')
    selection = {
      ...selection,
      index: firstStroke(
        artwork.get(sheet.projectSize ?? sheet.base)?.features?.notches ?? [],
        selection.index,
      ),
    };
  const previous = sheet.marks?.find(
    (m) =>
      m.size === selection.size && m.kind === selection.kind && m.from.index === selection.index,
  );
  const physical = sheet.projectSize ?? sheet.base;
  const line =
    selection.kind === 'internal' && artwork.get(physical)?.features?.internal[selection.index];
  const inherited =
    !previous &&
    line &&
    'authoredMarkId' in line &&
    typeof line.authoredMarkId === 'string' &&
    line.pts[0]
      ? inheritedGuides(scene, fixture, line.authoredMarkId, line.pts[0])
      : undefined;
  const p = previous?.placement ?? inherited;
  const source =
    selection.kind === 'internal' ? sourceDart(artwork.get(physical), selection.index) : undefined;
  const dart = previous?.dart ?? (source ? dartDefaults(source) : undefined);
  const edge = source?.dart.kind === 'edge' ? source.dart : undefined;
  const ring = scene.rows.get(physical)?.ring;
  const ref = (vertex: string) => ring && [...ring.bindings].find(([, id]) => id === vertex)?.[0];
  const shape = previous?.shape ?? rigidLine;
  const bounds = previous?.from.line && lineBounds(previous.from.line.points);
  const allowance =
    selection.kind === 'internal'
      ? artwork.get(physical)?.features?.internal[selection.index]?.authoredTurnAllowance
      : undefined;
  const ends = allowance?.cut.map((q) => {
    const matches = ring && [...ring.anchors].filter(([, v]) => dist(v, q) < 1e-6);
    return matches?.length === 1 ? matches[0][0] : '';
  });
  const start =
    p && p.mode !== 'xy' ? p.start : ends?.[0] ?? (edge && ref(edge.startId)) ?? selected;
  return {
    ...selection,
    model,
    existing: !!previous,
    guides: p?.mode === 'guides' ? p : undefined,
    across: p?.mode === 'guides' ? String(Math.abs(p.across)) : undefined,
    down: p?.mode === 'guides' ? String(Math.abs(p.down)) : undefined,
    turn: !!allowance,
    span: previous?.pleat
      ? String(previous.pleat.span)
      : group
        ? String(pleatFrame(group).span)
        : undefined,
    extend: previous?.pleat?.extend ?? false,
    shapeOpen: false,
    pivot: inherited ? 'first' : shape.pivot,
    dart,
    fixedMouth: edge?.fixedMouth,
    intake: dart && String(dart.width),
    length: dart && String(dart.length),
    waist: dart && String(dart.widest * 100),
    angle: String(
      dart && !previous
        ? Number(dart.angle.toFixed(7))
        : dart?.angle ?? previous?.pleat?.angle ?? shape.angle,
    ),
    width: bounds && shape.x !== 1 ? String(bounds.width * shape.x) : undefined,
    height: bounds && shape.y !== 1 ? String(bounds.height * shape.y) : undefined,
    start,
    end:
      p?.mode === 'path'
        ? p.end
        : ends?.[1] ?? (edge && ref(edge.endId)) ?? scene.points.find((id) => id !== start) ?? '',
    mode:
      p?.mode === 'path'
        ? p.measure
        : p?.mode ??
          (allowance || dart?.kind === 'edge'
            ? 'fraction'
            : selection.kind !== 'notches' || !start
              ? 'xy'
              : 'point'),
    clockwise:
      p?.mode === 'path' ? p.clockwise : signedArea(ring?.outline ?? scene.base.outline) < 0,
    x: String(p && 'offset' in p ? p.offset.x : 0),
    y: String(p && 'offset' in p ? p.offset.y : 0),
    value:
      p?.mode === 'path'
        ? String(p.measure === 'fraction' ? p.value * 100 : p.value)
        : String(100 * (edge?.fixedMouth ? 0.5 : edge?.mouth ?? 0.5)),
    replace: previous?.replace ? String(previous.replace.index) : previous ? 'add' : '',
  };
}
function number(s: string) {
  const n = gradeNumber(s);
  if (n === undefined) throw new Error('Enter a number.');
  return n;
}
export function markDraft(entry: MarkEntry, scene: GradeScene, artwork: Artwork) {
  const { mode, start, end, clockwise, kind, size, replace, model } = entry;
  if (artwork.get(size)?.features?.[kind].length && replace === '')
    throw new Error('Match an existing mark or select Add.');
  let p: MarkRule['placement'];
  if (mode === 'guides') {
    const ref = entry.guides;
    if (!ref) throw Error('Choose the front edge and shoulder.');
    const across = number(entry.across ?? ''),
      down = number(entry.down ?? '');
    if (across < 0 || down < 0 || across > 1000 || down > 10000)
      throw Error('Check the guide distances in mm.');
    p = { ...ref, across: ref.across < 0 ? -across : across, down: ref.down < 0 ? -down : down };
  } else if (mode === 'xy' || mode === 'point') {
    if (mode === 'point' && !start) throw new Error('Choose a grade point.');
    p = { mode, start, offset: { x: number(entry.x), y: number(entry.y) } };
  } else {
    const value = number(entry.value);
    if (value < 0 || (mode === 'fraction' && value > 100))
      throw new Error('Review the cut distance or percentage.');
    p = {
      mode: 'path',
      start,
      end,
      clockwise,
      measure: mode,
      value: mode === 'fraction' ? value / 100 : value,
    };
  }
  let shape: MarkRule['shape'];
  const dart = entry.dart && {
    ...entry.dart,
    width: number(entry.intake ?? ''),
    length: number(entry.length ?? ''),
    angle: number(entry.angle),
    widest: number(entry.waist ?? '') / 100,
  };
  const pleat =
    entry.span !== undefined
      ? { span: number(entry.span), angle: number(entry.angle), extend: !!entry.extend }
      : undefined;
  if (kind === 'internal' && !dart && !pleat && !entry.turn) {
    const source = artwork.get(model.sheet.projectSize ?? model.sheet.base)?.features?.internal[
      entry.index
    ];
    if (!source) throw new Error('Missing internal line. Remove the old rule.');
    const bounds = lineBounds(source.pts);
    const factor = (axis: 'width' | 'height') => {
      if (entry[axis] === undefined) return 1;
      const length = number(entry[axis]);
      if (length <= 0 || bounds[axis] <= 1e-8) throw new Error('Check the ' + axis + ' in mm.');
      return length / bounds[axis];
    };
    shape = {
      pivot: entry.pivot,
      angle: number(entry.angle),
      x: factor('width'),
      y: factor('height'),
    };
  }
  return markPreview(
    model,
    scene,
    artwork,
    entry,
    p,
    replace && replace !== 'add' ? Number(replace) : undefined,
    shape,
    dart,
    pleat,
    entry.additional,
  );
}

export function MarkEditor({
  lens,
  toggleLens,
  entry: e,
  scene,
  artwork,
  fixture,
  preview,
  selected,
  onEdit,
  onCancel,
  onApply,
  onRemove,
}: {
  entry: MarkEntry;
  scene: GradeScene;
  lens: boolean;
  toggleLens: () => void;
  artwork: Artwork;
  fixture: ShirtFixture;
  preview?: ReturnType<typeof markDraft>;
  selected: string;
  onEdit: (e: MarkEntry) => void;
  onCancel: () => void;
  onApply: () => void;
  onRemove: () => void;
}) {
  const { sheet, points } = scene;
  const physical = sheet.projectSize ?? sheet.base;
  const f = artwork.get(physical)?.features;
  const missing = sheet.marks?.filter((m) => m.size === e.size && !f?.[m.kind][m.from.index]);
  const target = artwork.get(e.size)?.features?.[e.kind];
  const line = e.kind === 'internal' ? f?.internal[e.index] : undefined;
  const drawing = line && 'authoredMarkId' in line;
  const dims = line && line.pts.length > 1 ? lineBounds(line.pts) : undefined;
  const patch = (v: Partial<MarkEntry>) => onEdit({ ...e, ...v, edited: true });
  const reset = (kind: MarkRule['kind'], index: number) =>
    onEdit(openMark(e.model, scene, { kind, index, size: e.size }, selected, artwork, fixture));
  const path = e.mode !== 'xy' && e.mode !== 'point' && e.mode !== 'guides';
  const readGuides = (origin: MarkGuides['origin']) => {
    if (!line || !dims || e.dart || e.turn || e.span !== undefined) return;
    const pivot = linePivot(
      { points: [...line.pts], closed: line.closed },
      { ...rigidLine, pivot: e.pivot },
    );
    try {
      return frontGuideRule(scene, pivot, origin);
    } catch {
      return;
    }
  };
  const defaults = readGuides('neck');
  const guide = e.mode === 'guides' ? e.guides : undefined;
  const useGuides = (ref?: MarkGuides) => {
    if (!ref) return;
    patch({
      mode: 'guides',
      guides: ref,
      across: String(Math.abs(Number(ref.across.toFixed(4)))),
      down: String(Math.abs(Number(ref.down.toFixed(4)))),
    });
  };
  const additional = e.additional ?? [];
  const offerSizes = e.replace === 'add' || !target?.length;
  const opts = points.map((id) => (
    <option key={id} value={id}>
      {id}
    </option>
  ));
  const pos = preview?.position;
  const turn =
    e.turn &&
    preview?.artwork.get(e.size)?.features?.internal.find((m) => m.authoredTurnAllowance)
      ?.authoredTurnAllowance;
  const normal = turn && turn.cut[0].x === turn.cut[1].x ? 'x' : 'y';
  const targets = sheet.sizes
    .filter((size) => size === e.size || additional.includes(size))
    .map((size) => gridLabel(sheet, size))
    .join(' + ');
  return (
    <div
      data-grade-mark-editor=''
      className='grade-reach flex min-w-0 items-end gap-2 px-2 py-2 max-lg:flex-col max-lg:items-stretch'
    >
      <div className='flex min-w-0 flex-1 flex-wrap items-center gap-2 max-h-64 overflow-y-auto overscroll-contain max-lg:flex-auto'>
        <span className='font-bold'>{gridLabel(sheet, e.size)}</span>
        <Select
          native
          className='w-auto max-w-36'
          aria-label='Source mark'
          value={e.kind + ':' + e.index}
          onChange={(ev) => {
            const [key, index] = ev.target.value.split(':');
            const kind = kinds.find((k) => k === key);
            if (kind) reset(kind, Number(index));
          }}
        >
          {missing?.map((m) => (
            <option key={m.kind + m.from.index} value={m.kind + ':' + m.from.index}>
              MISSING {captions[m.kind]} {m.from.index + 1} · {m.from.at.x.toFixed(1)},{' '}
              {m.from.at.y.toFixed(1)}
            </option>
          ))}
          {kinds.flatMap(
            (kind) =>
              f?.[kind].map((m, index) =>
                (artwork.get(physical)?.fastenerMarks?.has(m) &&
                  !(e.existing && e.kind === kind && e.index === index)) ||
                (m.kind === 'drill' &&
                  drillDart(artwork.get(physical), index) !== undefined &&
                  !(e.kind === 'drills' && e.index === index)) ||
                (m.kind === 'notch' && firstStroke(f.notches, index) !== index) ||
                (m.kind === 'internal' &&
                  (pleatGroup(f.internal, index)?.[0].index ?? index) !== index) ? null : (
                  <option key={kind + index} value={kind + ':' + index}>
                    {m.kind === 'internal' && m.label && 'authoredMarkId' in m ? (
                      m.label
                    ) : (
                      <>
                        {m.kind === 'internal' && m.label?.startsWith('pleat:')
                          ? 'PLEAT'
                          : m.kind === 'internal' && m.authoredTurnAllowance
                            ? 'TURN'
                            : m.kind === 'internal' && isDart(m.label)
                              ? 'DART'
                              : captions[kind]}{' '}
                        {index + 1} · {caption(m)}
                      </>
                    )}
                  </option>
                ),
              ) ?? [],
          )}
        </Select>
        {!!target?.length && (
          <Select
            native
            className='w-auto max-w-36'
            aria-label='Match target mark'
            value={e.replace}
            onChange={(ev) => patch({ replace: ev.target.value, additional: [], sizesOpen: false })}
          >
            <option value=''>MATCH…</option>
            <option value='add'>{drawing && e.existing ? 'Separate line' : 'Add new'}</option>
            {!e.dart &&
              target.map((m, i) =>
                (m.kind === 'drill' && drillDart(artwork.get(e.size), i) !== undefined) ||
                (m.kind === 'notch' &&
                  (m.authoredGroup?.index ||
                    m.authoredGroup?.shape !== f?.notches[e.index]?.authoredGroup?.shape)) ||
                (m.kind === 'internal' &&
                  (m.authoredTurnAllowance?.variant !== line?.authoredTurnAllowance?.variant ||
                    (e.span !== undefined
                      ? m.label !== line?.label ||
                        pleatGroup(artwork.get(e.size)!.features!.internal, i)?.[0].index !== i
                      : m.label?.startsWith('pleat:') || isDart(m.label)))) ? null : (
                  <option key={i} value={i}>
                    REPLACE {i + 1} · {caption(m)}
                  </option>
                ),
              )}
          </Select>
        )}
        {e.fixedMouth ? (
          <span>FIXED MOUTH</span>
        ) : e.turn ? (
          <span>TURN EDGE</span>
        ) : (
          <Select
            native
            aria-label='Mark position'
            className='w-auto max-w-48'
            value={e.mode}
            onChange={(ev) =>
              ev.target.value === 'guides'
                ? useGuides(e.guides ?? defaults)
                : patch({ mode: ev.target.value as MarkMode })
            }
          >
            {(defaults || e.guides) && <option value='guides'>Front + shoulder</option>}
            {e.dart?.kind !== 'edge' && <option value='point'>POINT + XY</option>}
            {e.dart?.kind !== 'fish-eye' && e.span === undefined && (
              <>
                <option value='fraction'>CUT %</option>
                <option value='start'>FROM START</option>
                <option value='end'>FROM END</option>
              </>
            )}
            {e.dart?.kind !== 'edge' && <option value='xy'>FROM {physical} · XY</option>}
          </Select>
        )}
        {e.mode !== 'xy' && !guide && (
          <Select
            native
            className='w-auto max-w-28'
            aria-label='Mark start'
            value={e.start}
            onChange={(ev) => patch({ start: ev.target.value })}
          >
            {e.turn && !e.start && <option value=''>START…</option>}
            {opts}
          </Select>
        )}
        {guide ? (
          <div className='order-1 flex w-full min-w-0 flex-wrap items-center gap-x-6 gap-y-2'>
            <div className='flex flex-wrap items-center gap-2'>
              <label className='flex items-center gap-2'>
                From front cut
                <Input
                  className='w-20'
                  inputMode='decimal'
                  aria-label='Distance from front cut'
                  value={e.across ?? ''}
                  onChange={(ev) => patch({ across: ev.target.value })}
                />
                mm
              </label>
              <Select
                native
                className='w-auto'
                aria-label='Direction from front cut'
                value={guide.across < 0 ? 'left' : 'right'}
                onChange={(ev) =>
                  patch({ guides: { ...guide, across: ev.target.value === 'left' ? -1 : 1 } })
                }
              >
                <option value='left'>Left</option>
                <option value='right'>Right</option>
              </Select>
            </div>
            <div className='flex flex-wrap items-center gap-2'>
              <span>Shoulder</span>
              <Select
                native
                className='w-auto'
                aria-label='Shoulder origin'
                value={guide.origin}
                onChange={(ev) => {
                  const ref = readGuides(ev.target.value as MarkGuides['origin']);
                  if (ref)
                    patch({ guides: { ...guide, origin: ref.origin, shoulder: ref.shoulder } });
                }}
              >
                <option value='neck' disabled={!defaults}>
                  At neckline
                </option>
                <option value='tip' disabled={!readGuides('tip')}>
                  At armhole
                </option>
              </Select>
              <label className='flex items-center gap-2'>
                {guide.down < 0 ? 'Up' : 'Down'}
                <Input
                  className='w-20'
                  inputMode='decimal'
                  aria-label='Distance from shoulder'
                  value={e.down ?? ''}
                  onChange={(ev) => patch({ down: ev.target.value })}
                />
                mm
              </label>
            </div>
          </div>
        ) : path ? (
          <>
            <span>→</span>
            <Select
              native
              className='w-auto max-w-28'
              aria-label='Mark end'
              value={e.end}
              onChange={(ev) => patch({ end: ev.target.value })}
            >
              {e.turn && !e.end && <option value=''>END…</option>}
              {opts}
            </Select>
            <Button
              size='xs'
              type='button'
              variant='secondary'
              aria-label='Reverse cut path'
              disabled={e.fixedMouth}
              onClick={() => patch({ clockwise: !e.clockwise })}
            >
              {e.clockwise ? 'CW' : 'CCW'}
            </Button>
            {!e.turn && !e.fixedMouth && (
              <>
                <Input
                  className='w-20'
                  inputMode='decimal'
                  aria-label='Mark distance'
                  value={e.value}
                  onChange={(ev) => patch({ value: ev.target.value })}
                />
                <span>{e.mode === 'fraction' ? '%' : 'mm'}</span>
              </>
            )}
            {turn && (
              <span data-grade-turn-depth=''>
                DEPTH {Math.abs(turn.cut[0][normal] - turn.sewing[0][normal]).toFixed(2)} mm
              </span>
            )}
          </>
        ) : (
          (['x', 'y'] as const).map((axis) => (
            <label key={axis} className='flex items-center gap-1'>
              {axis.toUpperCase()}
              <Input
                className='w-20'
                inputMode='decimal'
                aria-label={'Mark ' + axis.toUpperCase()}
                value={e[axis]}
                onChange={(ev) => patch({ [axis]: ev.target.value })}
              />
            </label>
          ))
        )}
        {e.dart && (
          <>
            {(['intake', 'length', 'angle', 'waist'] as const).map((field) =>
              field === 'intake' && e.fixedMouth ? (
                <span key={field} data-grade-fixed-intake=''>
                  INTAKE {pos?.dart?.projected.dart.widthMm.toFixed(2) ?? 'CHECK'} mm
                </span>
              ) : field === 'waist' && e.dart?.kind !== 'fish-eye' ? null : (
                <label key={field} className='flex items-center gap-1'>
                  {field === 'waist' ? 'WAIST %' : field === 'angle' ? '°' : field.toUpperCase()}
                  <Input
                    className='w-20'
                    inputMode='decimal'
                    aria-label={'Dart ' + field}
                    value={e[field] ?? ''}
                    onFocus={(ev) => ev.currentTarget.select()}
                    onChange={(ev) => patch({ [field]: ev.target.value })}
                  />
                </label>
              ),
            )}
            {e.dart.kind === 'edge' ? (
              <>
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  aria-label='Fold toward'
                  onClick={() =>
                    patch({
                      dart: { ...e.dart!, toward: e.dart?.toward === 'start' ? 'end' : 'start' },
                    })
                  }
                >
                  FOLD TO {e.dart.toward.toUpperCase()}
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant={e.closed ? 'main' : 'secondary'}
                  aria-pressed={!!e.closed}
                  disabled={!pos?.dart?.closed}
                  onClick={() => patch({ closed: !e.closed })}
                >
                  CLOSED VIEW
                </Button>
                {pos?.dart && (
                  <span className='tabular-nums'>
                    LEGS {pos.dart.legs.map((v) => v.toFixed(2)).join(' / ')} mm
                  </span>
                )}
              </>
            ) : (
              <Select
                native
                className='w-auto max-w-36'
                aria-label='Dart profile'
                value={e.dart.profile}
                onChange={(ev) =>
                  patch({
                    dart: {
                      ...e.dart!,
                      profile: ev.target.value === 'rounded' ? 'rounded' : 'straight',
                    },
                  })
                }
              >
                <option value='rounded'>ROUNDED</option>
                <option value='straight'>STRAIGHT</option>
              </Select>
            )}
          </>
        )}
        {e.span !== undefined && (
          <>
            <label className='flex items-center gap-1'>
              SPAN
              <Input
                className='w-20'
                inputMode='decimal'
                aria-label='Pleat span'
                value={e.span}
                onChange={(ev) => patch({ span: ev.target.value })}
              />
              mm
            </label>
            <label className='flex items-center gap-1'>
              °
              <Input
                className='w-20'
                inputMode='decimal'
                aria-label='Pleat angle'
                value={e.angle}
                onChange={(ev) => patch({ angle: ev.target.value })}
              />
            </label>
            <Button
              type='button'
              size='xs'
              variant={e.extend ? 'main' : 'secondary'}
              aria-pressed={!!e.extend}
              onClick={() => patch({ extend: !e.extend })}
            >
              TO CUT
            </Button>
            <Button
              type='button'
              size='xs'
              variant={e.closed ? 'main' : 'secondary'}
              aria-pressed={!!e.closed}
              disabled={!pos?.pleat}
              onClick={() => patch({ closed: !e.closed })}
            >
              FOLDED VIEW
            </Button>
          </>
        )}
        {dims && !e.dart && !e.turn && e.span === undefined && (
          <>
            <Button
              type='button'
              size='xs'
              variant={e.shapeOpen ? 'main' : 'secondary'}
              aria-expanded={e.shapeOpen}
              aria-label='Line dimensions'
              onClick={() => onEdit({ ...e, shapeOpen: !e.shapeOpen })}
            >
              {guide
                ? 'Shape'
                : (e.width ?? dims.width.toFixed(1)) +
                  ' × ' +
                  (e.height ?? dims.height.toFixed(1)) +
                  ' mm · ' +
                  e.angle +
                  '°'}
            </Button>
            {e.shapeOpen && (
              <>
                <Select
                  native
                  className='w-auto max-w-36'
                  aria-label='Line pivot'
                  value={e.pivot}
                  onChange={(ev) => patch({ pivot: ev.target.value as MarkEntry['pivot'] })}
                >
                  <option value='center'>CENTER</option>
                  <option value='first'>FIRST POINT</option>
                  <option value='last'>LAST POINT</option>
                </Select>
                {(['width', 'height', 'angle'] as const).map((key) => (
                  <label key={key} className='flex items-center gap-1'>
                    {key === 'width' ? 'W' : key === 'height' ? 'H' : '°'}
                    <Input
                      className='w-20'
                      inputMode='decimal'
                      aria-label={'Line ' + key}
                      disabled={key !== 'angle' && dims[key] <= 1e-8}
                      value={e[key] ?? (key === 'angle' ? '0' : dims[key].toFixed(2))}
                      onFocus={(ev) => ev.currentTarget.select()}
                      onChange={(ev) => patch({ [key]: ev.target.value })}
                    />
                  </label>
                ))}
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  onClick={() => patch({ width: undefined, height: undefined, angle: '0' })}
                >
                  ORIGINAL SIZE
                </Button>
              </>
            )}
          </>
        )}
        {pos && !pos.dart && !e.turn && !guide && (
          <span className='tabular-nums' data-grade-mark-position=''>
            {pos.path && pos.path.mm.toFixed(2) + ' / ' + pos.path.total.toFixed(2) + ' mm · '}
            {pos.at.x.toFixed(2)}, {pos.at.y.toFixed(2)} mm
          </span>
        )}
        <Button
          type='button'
          size='xs'
          variant={lens ? 'main' : 'secondary'}
          aria-pressed={lens}
          onClick={toggleLens}
        >
          LENS
        </Button>
        {offerSizes && sheet.sizes.length > 2 && (
          <Button
            type='button'
            size='xs'
            variant={e.sizesOpen ? 'main' : 'secondary'}
            aria-expanded={!!e.sizesOpen}
            aria-label='Add to other sizes'
            onClick={() => onEdit({ ...e, sizesOpen: !e.sizesOpen })}
          >
            {additional.length ? 'Sizes · ' + (additional.length + 1) : 'More sizes'}
          </Button>
        )}
        {e.existing && !additional.length && (
          <Button size='xs' type='button' variant='secondary' onClick={onRemove}>
            REMOVE RULE
          </Button>
        )}
        {offerSizes && e.sizesOpen && (
          <div
            role='group'
            aria-label='Add a new mark in'
            className='order-2 flex w-full flex-wrap gap-2 items-center'
          >
            <span>Add to</span>
            {sheet.sizes.map((size) => {
              const active = size === e.size;
              const reason = active ? undefined : markProtection(e.model, e, size);
              const checked = active || additional.includes(size);
              if (active) return null;
              if (reason)
                return (
                  <Button key={size} type='button' size='xs' variant='secondary' disabled>
                    {gridLabel(sheet, size)} · {reason}
                  </Button>
                );
              return (
                <Button
                  key={size}
                  type='button'
                  size='xs'
                  aria-pressed={checked}
                  variant={checked ? 'main' : 'secondary'}
                  onClick={() =>
                    onEdit({
                      ...e,
                      additional: checked
                        ? additional.filter((s) => s !== size)
                        : [...additional, size],
                    })
                  }
                >
                  {gridLabel(sheet, size)}
                </Button>
              );
            })}
          </div>
        )}
      </div>
      <div className='flex shrink-0 justify-end gap-2'>
        <Button size='xs' type='button' variant='secondary' onClick={onCancel}>
          CANCEL
        </Button>
        <Button
          size='xs'
          type='button'
          variant='main'
          disabled={!preview}
          onClick={onApply}
          title={targets}
        >
          {additional.length || drawing
            ? targets.length <= 18
              ? 'APPLY TO ' + targets
              : additional.length
                ? 'APPLY TO ' + (additional.length + 1) + ' SIZES'
                : 'APPLY'
            : 'SET MARK'}
        </Button>
      </div>
    </div>
  );
}

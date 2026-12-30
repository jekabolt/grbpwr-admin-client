import { v4 as uuidv4 } from 'uuid';
import { useId, useMemo, useState, type ChangeEvent, type PointerEvent } from 'react';
import { CheckboxCommon, Button, Input, Select, Text } from 'ui';
import {
  inside,
  SHEET_INK,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { localAddPoint, edgeSnapLabel } from './add-point-tool';
import { distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  markPath,
  notchCutSpan,
  notchStitchSpan,
  notchDistanceSchema,
  toPieceFraction,
  type NotchDistance,
  type PatternMark,
} from './pattern-marks';
import { seamChains } from './seam-chain';
import { edgeLengthRuns, edgeLengthSpan } from './edge-length';
import { hitTestNotchOutline, type NotchDisplayOutline } from './notch-sections';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';

export type NotchMarkMode = 'notch' | 'mark';
type MarkKind = NonNullable<PatternMark['placementKind']>;
type Piece = ShirtFixture['pieces'][number];
type Vertex = Piece['contours'][number]['vertices'][number];
type DistanceDraft = {
  key: string;
  from?: NotchDistance['from'];
  value?: string;
  fixed?: boolean;
};

const kinds = [
  { value: 'drill', label: 'Drill hole' },
  { value: 'landmark', label: 'Landmark' },
  { value: 'button', label: 'Button' },
  { value: 'buttonhole', label: 'Buttonhole' },
] as const;
const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function mix(a: ShirtPoint, b: ShirtPoint, t: number): ShirtPoint {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
function project(a: ShirtPoint, b: ShirtPoint, p: ShirtPoint) {
  const size = distance(a, b);
  const fraction = size
    ? Math.max(
        0,
        Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (size * size)),
      )
    : 0;
  const point = mix(a, b, fraction);
  return { fraction, size, point, gap: distance(point, p) };
}
function closest(path: readonly ShirtPoint[], p: ShirtPoint) {
  let total = 0;
  let best: (ReturnType<typeof project> & { index: number; offset: number }) | undefined;
  for (let i = 1; i < path.length; i++) {
    const current = project(path[i - 1]!, path[i]!, p);
    if (!best || current.gap < best.gap)
      best = { ...current, index: i - 1, offset: total + current.fraction * current.size };
    total += current.size;
  }
  return best && { ...best, total };
}
function pointAt(path: readonly ShirtPoint[], offset: number) {
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1]!,
      to = path[i]!;
    const size = distance(from, to);
    if (size > 0 && offset <= size) return mix(from, to, Math.max(0, offset / size));
    offset -= size;
  }
  return path.at(-1)!;
}

function notch(
  piece: Piece,
  from: Vertex,
  to: Vertex,
  fraction: number,
  id: string = uuidv4(),
): PatternMark {
  return {
    id,
    mode: 'notch',
    pieceId: piece.pieceId,
    edges: [from.vertexId, to.vertexId],
    edgeFraction: fraction,
    points: [toPieceFraction(piece, mix(from.pointMm, to.pointMm, fraction))],
  };
}
export function notchNear(piece: Piece, point: ShirtPoint, within?: readonly [string, string]) {
  const vertices = piece.contours[0].vertices;
  let path = [...vertices, vertices[0]!];
  if (within) {
    const start = vertices.findIndex(({ vertexId }) => vertexId === within[0]);
    const end = vertices.findIndex(({ vertexId }) => vertexId === within[1]);
    if (start < 0 || end < 0 || start === end) return;
    path =
      start < end
        ? vertices.slice(start, end + 1)
        : [...vertices.slice(start), ...vertices.slice(0, end + 1)];
  }
  const near = closest(
    path.map(({ pointMm }) => pointMm),
    point,
  );
  return near && notch(piece, path[near.index]!, path[near.index + 1]!, near.fraction);
}
function matchingNotch(fixture: ShirtFixture, source: PatternMark, point: ShirtPoint) {
  for (const seam of fixture.seams) {
    if (seam.id.startsWith('layer:')) continue;
    const chains = seamChains(seam).map((parts, side) => {
      const reverse = side === 1 && seam.direction === 'reversed';
      return (reverse ? [...parts].reverse() : parts).map((part) => ({
        ...part,
        path: reverse !== Boolean(part.walkBackward) ? [...part.samples].reverse() : part.samples,
      }));
    });
    for (const side of [0, 1]) {
      const chain = chains[side]!,
        opposite = chains[1 - side]!;
      const total = chain.reduce((sum, part) => sum + part.lengthMm, 0);
      let offset = 0;
      for (const part of chain) {
        const near = part.pieceId === source.pieceId ? closest(part.path, point) : undefined;
        if (near && near.gap < 1 && near.total > 0 && total > 0) {
          const fraction = (offset + (near.offset / near.total) * part.lengthMm) / total;
          let oppositeOffset = fraction * opposite.reduce((sum, side) => sum + side.lengthMm, 0);
          for (const match of opposite) {
            if (oppositeOffset <= match.lengthMm && match.lengthMm > 0) {
              const length = closest(match.path, match.path[0]!)?.total;
              const piece = fixture.pieces.find(({ pieceId }) => pieceId === match.pieceId);
              if (length && piece) {
                const paired = pointAt(match.path, (oppositeOffset / match.lengthMm) * length);
                if (piece.pieceId !== source.pieceId || distance(paired, point) > 1)
                  return notchNear(piece, paired);
              }
            }
            oppositeOffset -= match.lengthMm;
          }
        }
        offset += part.lengthMm;
      }
    }
  }
}

export function NotchMarkIcon({ mode }: { mode: NotchMarkMode }) {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden
    >
      {mode === 'notch' ? (
        <path d='M2 5h6l2 5 2-5h6v10H2z' />
      ) : (
        <path d='M6 3H3v3m11-3h3v3M3 14v3h3m8 0h3v-3m-7-8v8m-4-4h8' />
      )}
    </svg>
  );
}

export function useNotchMarkTool(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  onChange: (marks: readonly PatternMark[], selected?: PatternMark) => void,
  onSelect: (mark: PatternMark) => void,
  notchOutline: NotchDisplayOutline,
  onCloseNotch: () => void,
  onSwitchToMark: () => void,
) {
  const [mode, setMode] = useState<NotchMarkMode>();
  const [dockAtTop, setDockAtTop] = useState(true);
  const [last, setLast] = useState<NotchMarkMode>('notch');
  const [kind, setKind] = useState<MarkKind>('drill');
  const [name, setName] = useState('Bust point');
  const [inset, setInset] = useState(13);
  const [size, setSize] = useState('15');
  const [selectedId, setSelectedId] = useState<string>();
  const [hover, setHover] = useState<{ mark: PatternMark; text: string }>();
  const [error, setError] = useState('');
  const [distanceDraft, setDistanceDraft] = useState<DistanceDraft>();
  const distanceWarningId = useId();

  function begin(next?: NotchMarkMode, markId?: string) {
    setMode(next);
    setHover(undefined);
    setSelectedId(markId);
    setDistanceDraft(undefined);
    setError('');
    if (next) setLast(next);
  }
  function locate(event: PointerEvent<HTMLDivElement>) {
    if (mode === 'notch') {
      const found = hitTestNotchOutline(
        event,
        fixture,
        notchOutline,
        true,
        event.pointerType === 'touch' ? 16 : undefined,
      );
      if (!found) return;
      const { hit } = found;
      const vertices = hit.piece.contours[0].vertices;
      const from = vertices[hit.index]!,
        to = vertices[(hit.index + 1) % vertices.length]!;
      return {
        mark: notch(hit.piece, from, to, hit.ratio),
        text: edgeSnapLabel(hit),
        target: found.target,
      };
    }
    const target =
      event.target instanceof Element
        ? event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]')
        : null;
    const piece =
      target &&
      fixture.pieces.find(({ pieceId }) => pieceId === target.dataset.cadZeroConnectPiece);
    if (!target || !piece) return;
    let point = localAddPoint(target, event.clientX, event.clientY);
    if (!point) return;
    if (kind === 'drill') {
      const matrix = target.getScreenCTM();
      const projected =
        piece &&
        fixture.authoredDarts?.find(({ dart, left, right }) => {
          if (dart.pieceId !== piece.pieceId || dart.kind !== 'edge' || !matrix) return false;
          const tip = left.at(-1)!;
          return distance(tip, point!) * Math.hypot(matrix.a, matrix.b) < 8 && right.length > 1;
        });
      if (projected) {
        const tip = projected.left.at(-1)!;
        const mouth = mix(projected.left[0]!, projected.right[0]!, 0.5);
        point = mix(tip, mouth, Math.min(0.9, inset / distance(tip, mouth)));
      }
    }
    const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    if (!inside(point, ring) || distanceToPolyline(point, ring, true) < 0.3) return;
    const label = kinds.find((entry) => entry.value === kind)!.label;
    const width = Number(size);
    const mark: PatternMark = {
      id: uuidv4(),
      mode: 'drill',
      placementKind: kind,
      pieceId: piece.pieceId,
      points: [toPieceFraction(piece, point)],
      text: kind === 'landmark' ? name.trim() || 'Landmark' : undefined,
      placementSizeMm: kind === 'button' || kind === 'buttonhole' ? width : undefined,
    };
    return { mark, text: kind === 'landmark' ? mark.text! : label, target };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!mode) return false;
    if (event.target instanceof Element && event.target.closest('svg[data-sheet-viewport]')) {
      if (mode === 'notch' && distanceDraft) return true;
      const found = locate(event);
      if (mode !== 'notch' || found) setHover(found);
    }
    return true;
  }
  function add(mark: PatternMark) {
    if (
      mark.placementSizeMm !== undefined &&
      (!Number.isFinite(mark.placementSizeMm) ||
        mark.placementSizeMm < 1 ||
        mark.placementSizeMm > 100)
    ) {
      setError('Use a size from 1 to 100 mm.');
      return;
    }
    const p = markPath(fixture, mark)[0];
    if (!p) return;
    const pair = mode === 'notch' ? matchingNotch(fixture, mark, p) : undefined;
    onChange([...marks, mark, ...(pair ? [pair] : [])], mark);
    setSelectedId(mark.id);
    setDistanceDraft(undefined);
    setError(pair ? 'Matching notch added.' : '');
  }
  function select(mark: PatternMark) {
    setSelectedId(mark.id);
    setDistanceDraft(undefined);
    onSelect(mark);
    setError('');
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !mode ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      !(event.target instanceof Element) ||
      !event.target.closest('svg[data-sheet-viewport]')
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    const id = event.target
      .closest('[data-workbench-landmark]')
      ?.getAttribute('data-cad-pattern-mark');
    const target = mode === 'mark' && marks.find((mark) => mark.id === id);
    if (target) {
      select(target);
      return true;
    }
    const found = locate(event);
    if (!found) {
      setError(mode === 'notch' ? 'Pick a pattern edge.' : 'Pick a spot inside a piece.');
      return true;
    }
    const matrix = found.target.getScreenCTM();
    const p = markPath(fixture, found.mark)[0];
    const existing =
      matrix &&
      p &&
      marks.find((mark) => {
        if (mark.pieceId !== found.mark.pieceId || mark.mode !== found.mark.mode) return false;
        const at = markPath(fixture, mark)[0];
        return at && distance(p, at) * Math.hypot(matrix.a, matrix.b) < 6;
      });
    if (existing) select(existing);
    else add(found.mark);
    return true;
  }
  function remove() {
    if (!selectedId) return false;
    onChange(marks.filter(({ id }) => id !== selectedId));
    setSelectedId(undefined);
    setError('');
    return true;
  }
  const selected = marks.find(({ id }) => id === selectedId);
  const distanceMark =
    selected?.mode === 'notch' ? selected : mode === 'notch' ? hover?.mark : undefined;
  const edge = distanceMark?.edges;
  const piece =
    distanceMark && fixture.pieces.find(({ pieceId }) => pieceId === distanceMark.pieceId);
  const vertices = piece?.contours[0].vertices;
  const segment = vertices?.findIndex(({ vertexId }) => vertexId === edge?.[0]) ?? -1;
  const runs = useMemo(() => (vertices ? edgeLengthRuns(vertices) : undefined), [vertices]);
  const run = runs?.get(segment);
  const savedDistance = distanceMark?.notchDistance;
  const span =
    vertices &&
    edge &&
    edgeLengthSpan(
      vertices,
      savedDistance ? edge[0] : run?.startId ?? edge[0],
      savedDistance ? edge[1] : run?.endId ?? edge[1],
    );
  const reference = span && ([span[0]!.vertexId, span.at(-1)!.vertexId] as const);
  const key =
    selected?.id ??
    (distanceMark && reference ? [distanceMark.pieceId, ...reference].join(':') : '');
  const activeDraft = distanceDraft?.key === key ? distanceDraft : undefined;
  const anchor = activeDraft?.from ?? savedDistance?.from ?? 'start';
  const keepDistance = activeDraft?.fixed ?? Boolean(savedDistance);
  const sourcePoints = span?.map(({ pointMm }) => pointMm) ?? [];
  const stitching = savedDistance?.stitching;
  const points =
    (keepDistance || savedDistance) && piece && reference
      ? (stitching ? notchStitchSpan : notchCutSpan)(fixture, piece, reference) ?? []
      : sourcePoints;
  const markPoint = distanceMark && markPath(fixture, distanceMark)[0];
  const position = markPoint && closest(points, markPoint);
  const length = position?.total ?? (points[0] ? closest(points, points[0])?.total ?? 0 : 0);
  const existingDistance = savedDistance
    ? savedDistance.from === anchor
      ? savedDistance.mm
      : length - savedDistance.mm
    : position
      ? anchor === 'end'
        ? length - position.offset
        : position.offset
      : undefined;
  const max = Math.min(10000, length);
  const value =
    activeDraft?.value ??
    (existingDistance === undefined
      ? ''
      : savedDistance?.from === anchor
        ? String(existingDistance)
        : String(Math.min(max, Number(existingDistance.toFixed(8)))));
  const valid =
    value.trim() !== '' &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0 &&
    Number(value) <= max;
  const station = anchor === 'end' ? Math.max(0, length - Number(value)) : Number(value);
  const projected =
    stitching && distanceMark && valid
      ? markPath(fixture, {
          ...distanceMark,
          notchDistance: { from: anchor, mm: Number(value), stitching },
        })[0]
      : undefined;
  const missed = stitching && valid && !projected;
  const unresolved =
    mode === 'notch'
      ? marks.filter((item) => item.notchDistance && !markPath(fixture, item).length)
      : [];

  function changeDistance(values: Partial<Omit<DistanceDraft, 'key'>>) {
    setDistanceDraft({ ...activeDraft, ...values, key });
    setError('');
  }

  function saveDistance() {
    if (!piece || !span || !reference || !distanceMark || !valid || !points.length) return;
    if (missed) return;
    const target = closest(sourcePoints, projected ?? pointAt(points, station));
    if (!target) return;
    const placement = notch(
      piece,
      span[target.index]!,
      span[target.index + 1]!,
      target.fraction,
      distanceMark.id,
    );
    const replacement: PatternMark = keepDistance
      ? {
          ...placement,
          edges: reference,
          edgeFraction: station / length,
          notchDistance: notchDistanceSchema.parse({ from: anchor, mm: Number(value), stitching }),
        }
      : placement;
    setDistanceDraft(undefined);
    if (selected) {
      onChange(
        marks.map((mark) => (mark.id === selected.id ? replacement : mark)),
        replacement,
      );
      setError('');
    } else {
      add(replacement);
    }
  }

  function overlay(pieceId: string, unit: number) {
    const candidate = mode === 'notch' ? distanceMark : hover?.mark;
    const mark = candidate?.pieceId === pieceId ? candidate : undefined;
    if (!mode || !mark) return;
    const shown = mark.mode === 'notch' ? notchOutline(pieceId) : undefined;
    const show = (point: ShirtPoint) => (shown ? closestOnPolyline(point, shown, true).q : point);
    const base =
      mode === 'notch' && valid && points.length
        ? stitching
          ? projected
          : pointAt(points, station)
        : markPath(fixture, mark)[0];
    const point = base && show(base);
    const ends = mode === 'notch' && points.length ? [points[0]!, points.at(-1)!] : [];
    return (
      <g pointerEvents='none' data-notch-mark-preview=''>
        {ends.map((at, index) => {
          const end = stitching ? at : show(at);
          const active = (anchor === 'start') === (index === 0);
          const label = index ? 'B' : 'A';
          return (
            <g
              key={label}
              data-notch-reference={label}
              data-notch-active-reference={active || undefined}
            >
              <circle
                cx={end.x}
                cy={-end.y}
                r={(active ? 3.2 : 2.4) * unit}
                fill={active ? 'var(--color-highlightColor)' : 'var(--color-bgColor)'}
                stroke='var(--color-highlightColor)'
                strokeWidth={1}
                vectorEffect='non-scaling-stroke'
              />
              <text
                x={end.x + 5 * unit}
                y={-end.y - 5 * unit}
                fontSize={10 * unit}
                fill='var(--color-textColor)'
                stroke='var(--color-bgColor)'
                strokeWidth={3 * unit}
                paintOrder='stroke'
                fontWeight={700}
              >
                {label}
              </text>
            </g>
          );
        })}
        {point && (
          <circle
            cx={point.x}
            cy={-point.y}
            r={(mark.mode === 'notch' ? 2.6 : 1.8) * unit}
            fill={mark.mode === 'notch' ? SHEET_INK.red : 'var(--color-highlightColor)'}
            stroke='var(--color-bgColor)'
            strokeWidth={1}
            vectorEffect='non-scaling-stroke'
          />
        )}
      </g>
    );
  }

  const fixedStatus = missed
    ? 'Cannot transfer this distance to the cut. Try a nearby position.'
    : selected?.notchDistance &&
      (length <= 0
        ? 'The reference edge is unavailable on the current cut. Remove this notch and place it on an existing edge.'
        : !markPoint
          ? 'Check the saved distance on this line.'
          : 'Fixed at ' +
            selected.notchDistance.mm +
            ' mm from ' +
            (selected.notchDistance.from === 'start' ? 'A' : 'B') +
            '.');
  const controls = mode && (
    <div
      aria-label={mode === 'notch' ? 'Notch placement' : 'Mark placement'}
      className='pointer-events-auto flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 border border-borderColor bg-bgColor px-2 py-1 text-micro'
    >
      <Text component='span' size='micro' role='status'>
        {error ||
          fixedStatus ||
          (mode === 'notch'
            ? selected
              ? 'Notch on cut edge'
              : hover?.text ?? 'Pick a pattern edge.'
            : hover?.text ?? 'Pick a spot inside a piece.')}
      </Text>
      {mode === 'notch' && distanceMark && length > 0 && value !== '' && !valid && (
        <span id={distanceWarningId} role='alert' className='basis-full text-error'>
          Enter a distance from 0 to {Number(max.toFixed(2))} mm.
        </span>
      )}
      {mode === 'notch' && distanceMark && length > 0 && (
        <form
          className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'
          aria-label='Notch distance'
          onSubmit={(event) => {
            event.preventDefault();
            saveDistance();
          }}
        >
          <label className='flex items-center gap-1'>
            From
            <Select
              native
              value={anchor}
              onChange={(event) =>
                changeDistance({
                  from: event.currentTarget.value === 'end' ? 'end' : 'start',
                  value: undefined,
                })
              }
            >
              <option value='start'>A</option>
              <option value='end'>B</option>
            </Select>
          </label>
          <label className='flex items-center gap-1'>
            {stitching ? 'Stitching distance (mm)' : 'Cut distance (mm)'}
            <Input
              name='distance'
              type='number'
              min={0}
              max={max}
              step='any'
              required
              aria-invalid={value !== '' && !valid}
              aria-describedby={value !== '' && !valid ? distanceWarningId : undefined}
              className='min-h-8 w-24'
              value={value}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                changeDistance({ value: event.target.value })
              }
            />
          </label>
          <label className='flex min-h-8 items-center gap-1 whitespace-nowrap [@media(pointer:coarse)]:min-h-11'>
            <CheckboxCommon
              checked={keepDistance}
              onChange={(nextChecked) => changeDistance({ fixed: nextChecked })}
            />
            Keep this distance
          </label>
          <Button
            type='submit'
            size='xs'
            variant='secondary'
            className='min-h-8'
            disabled={!valid || missed}
          >
            {selected ? 'Save notch' : 'Add notch'}
          </Button>
        </form>
      )}
      <div className='ml-auto flex flex-wrap items-center justify-between gap-2'>
        {selected && (
          <Button type='button' size='xs' variant='underline' className='min-h-8' onClick={remove}>
            Remove {mode === 'notch' ? 'notch' : 'mark'}
          </Button>
        )}
        {mode === 'notch' && !selected && (
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className='min-h-8'
            onClick={onSwitchToMark}
          >
            Mark
          </Button>
        )}
        {mode === 'notch' && (
          <Button
            type='button'
            size='xs'
            variant='underline'
            className='min-h-8'
            onClick={() => setDockAtTop((top) => !top)}
          >
            {dockAtTop ? 'Move panel down' : 'Move panel up'}
          </Button>
        )}
        {mode === 'notch' && (
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className='min-h-8'
            onClick={onCloseNotch}
          >
            Done
          </Button>
        )}
      </div>
      {unresolved
        .filter(({ id }) => id !== selectedId)
        .map((mark) => (
          <Button
            key={mark.id}
            type='button'
            size='xs'
            variant='underline'
            className='min-h-8'
            onClick={() => select(mark)}
          >
            Review notch · {fixture.pieceDisplayNames.get(mark.pieceId) ?? mark.pieceId}
          </Button>
        ))}
    </div>
  );
  const settings = (
    <div className='grid gap-2 border-t border-hairline pt-2'>
      <Select
        name='mark-type'
        aria-label='Mark type'
        placeholder='Mark type'
        items={[...kinds]}
        value={kind}
        onValueChange={(value) => {
          setKind(value as MarkKind);
          setSize(value === 'buttonhole' ? '18' : '15');
        }}
      />
      {kind === 'landmark' && (
        <label className='text-micro'>
          Landmark name
          <Input
            value={name}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
          />
        </label>
      )}
      {kind === 'drill' && (
        <label className='text-micro'>
          Inside dart point (mm)
          <Input
            type='number'
            min={0}
            max={100}
            value={inset}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setInset(Math.max(0, Number(event.target.value)))
            }
          />
        </label>
      )}
      {(kind === 'button' || kind === 'buttonhole') && (
        <label className='text-micro'>
          {kind === 'button' ? 'Button diameter (mm)' : 'Buttonhole length (mm)'}
          <Input
            type='number'
            min={1}
            max={100}
            step='any'
            value={size}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setSize(event.target.value)}
          />
        </label>
      )}
    </div>
  );
  return {
    mode,
    last,
    dockAtTop,
    selectedId,
    begin,
    move,
    pick,
    select,
    remove,
    overlay,
    controls,
    settings,
    clearHover: () => {
      if (mode !== 'notch') setHover(undefined);
    },
  };
}

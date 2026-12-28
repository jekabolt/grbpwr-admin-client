import { useRef, useState, type PointerEvent } from 'react';
import { Button, Close, Input, Text } from 'ui';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { markPath, type PatternMark } from './pattern-marks';

type Piece = ShirtFixture['pieces'][number];
export type CanvasBoundary = {
  id: string;
  points: readonly ShirtPoint[];
  role?: 'cut-boundary' | 'sewing-boundary';
  sourceRole?: 'cut-boundary' | 'sewing-boundary';
  readOnly?: boolean;
};
export type AddedPointHit = {
  piece: Piece;
  mark?: PatternMark;
  boundary?: CanvasBoundary;
  index: number;
  a: ShirtPoint;
  b: ShirtPoint;
  length: number;
  ratio: number;
  snap?: 'midpoint' | 'corner';
  side: number;
  reflected?: true;
  left: number;
  top: number;
};

type PointerStart = {
  hit: AddedPointHit;
  id: number;
  x: number;
  y: number;
  target: SVGGElement;
};

const distanceCm = (mm: number) => `${Number((mm / 10).toFixed(2))} cm`;

export function pointOnAddPointSpan(hit: AddedPointHit, ratio = hit.ratio) {
  return { x: hit.a.x + (hit.b.x - hit.a.x) * ratio, y: hit.a.y + (hit.b.y - hit.a.y) * ratio };
}

export function localAddPoint(group: SVGGElement, x: number, y: number) {
  const matrix = group.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(x, y).matrixTransform(matrix.inverse());
  return { x: point.x, y: -point.y };
}

export function edgeSnapLabel(hit: AddedPointHit) {
  return hit.snap === 'midpoint' ? 'Middle of edge' : hit.snap === 'corner' ? 'Corner' : 'In line with edge';
}

export function hitTestAddPoint(
  event: Pick<PointerEvent<HTMLDivElement>, 'target' | 'currentTarget' | 'clientX' | 'clientY'>,
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  { corners = false, pointsOnly = false, midpoints = true, reflected = false, contours, markPoints, allowMark = (mark) => mark.mode === 'line' && !mark.stitchMm, tolerance = 8, pieceId }: {
    corners?: boolean;
    pointsOnly?: boolean;
    markPoints?: (mark: PatternMark, piece: Piece) => readonly ShirtPoint[];
    allowMark?: (mark: PatternMark) => boolean;
    midpoints?: boolean;
    reflected?: boolean;
    contours?: (target: SVGGElement) => readonly CanvasBoundary[];
    tolerance?: number;
    pieceId?: string;
  } = {},
) {
  if (!(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]')) return;
  const groups = event.currentTarget.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]');
  const frame = event.currentTarget.getBoundingClientRect();
  let nearest: { hit: AddedPointHit; target: SVGGElement } | undefined;
  let best = tolerance;
  const views = Array.from(groups).flatMap((target) => {
    const mirror = reflected && target.querySelector<SVGGElement>('[data-cut-on-fold-mirror]');
    return mirror ? [{ target, view: target }, { target, view: mirror }] : [{ target, view: target }];
  });
  for (const { target, view } of views) {
    if (pieceId && target.dataset.cadZeroConnectPiece !== pieceId) continue;
    const rect = view.getBoundingClientRect();
    if (event.clientX < rect.left - best || event.clientX > rect.right + best ||
      event.clientY < rect.top - best || event.clientY > rect.bottom + best) continue;
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === target.dataset.cadZeroConnectPiece);
    const matrix = view.getScreenCTM();
    if (!piece || !matrix) continue;
    const inspect = (a: ShirtPoint, b: ShirtPoint, index: number, mark?: PatternMark, boundary?: CanvasBoundary) => {
      const first = new DOMPoint(a.x, -a.y).matrixTransform(matrix);
      const last = new DOMPoint(b.x, -b.y).matrixTransform(matrix);
      const dx = last.x - first.x;
      const dy = last.y - first.y;
      const squared = dx * dx + dy * dy;
      if (!squared) return;
      const along = ((event.clientX - first.x) * dx + (event.clientY - first.y) * dy) / squared;
      const projected = Math.max(0, Math.min(1, along));
      const pixelLength = Math.sqrt(squared);
      const fromStart = Math.hypot(event.clientX - first.x, event.clientY - first.y);
      const fromEnd = Math.hypot(event.clientX - last.x, event.clientY - last.y);
      const distance = pointsOnly ? Math.min(fromStart, fromEnd)
        : Math.hypot(event.clientX - first.x - dx * projected, event.clientY - first.y - dy * projected);
      const corner = pointsOnly ? (fromStart <= fromEnd ? 0 : 1)
        : corners && pixelLength >= 12
          ? (projected * pixelLength <= 5 ? 0 : (1 - projected) * pixelLength <= 5 ? 1 : undefined)
          : undefined;
      const middle = midpoints && pixelLength >= 22 && Math.abs(projected - 0.5) * pixelLength <= 7;
      const ratio = corner ?? (middle ? 0.5 : projected);
      if (distance > best) return;
      best = distance;
      nearest = {
        hit: { piece, mark, boundary, index, a, b, ratio, snap: corner !== undefined ? 'corner' : middle ? 'midpoint' : undefined,
          side: Math.sign(dy * (event.clientX - first.x) - dx * (event.clientY - first.y)),
          length: Math.hypot(b.x - a.x, b.y - a.y),
          reflected: target !== view ? true : undefined,
          left: event.clientX - frame.left, top: event.clientY - frame.top },
        target,
      };
    };
    if (contours) {
      for (const boundary of contours(view)) {
        const { points } = boundary;
        points.forEach((point, index) => inspect(point, points[(index + 1) % points.length]!, index, undefined, boundary));
      }
    } else {
      const vertices = piece.contours[0].vertices;
      vertices.forEach(({ pointMm }, index) => inspect(pointMm, vertices[(index + 1) % vertices.length]!.pointMm, index));
    }
    marks.filter((mark) => mark.pieceId === piece.pieceId && allowMark(mark))
      .forEach((mark) => {
        const points = markPoints?.(mark, piece) ?? markPath(fixture, mark);
        for (let i = 0; i + 1 < points.length; i++) inspect(points[i]!, points[i + 1]!, i, mark);
      });
  }
  return nearest;
}

export function useAddPointTool(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  onAdd: (hit: AddedPointHit, ratio: number) => void,
  onLine: (hit: AddedPointHit, end: ShirtPoint, kind: 'guide' | 'pattern') => void,
  contours: (target: SVGGElement) => readonly CanvasBoundary[],
) {
  const [active, setActive] = useState(false);
  const [kind, setKind] = useState<'guide' | 'pattern'>('guide');
  const [byDistance, setByDistance] = useState(false);
  const [reverse, setReverse] = useState(false);
  const [hover, setHover] = useState<AddedPointHit>();
  const [selected, setSelected] = useState<{ hit: AddedPointHit; ratio: number }>();
  const [preview, setPreview] = useState<ShirtPoint>();
  const [entry, setEntry] = useState<{ hit: AddedPointHit; firstDigit: string }>();
  const [error, setError] = useState('');
  const drag = useRef<PointerStart | undefined>(undefined);

  function cancelDrag() {
    const start = drag.current;
    drag.current = undefined;
    if (start?.target.hasPointerCapture(start.id)) start.target.releasePointerCapture(start.id);
    setPreview(undefined);
  }

  function begin(next = false) {
    cancelDrag();
    setActive(next);
    setByDistance(false);
    setHover(undefined);
    setSelected(undefined);
    setEntry(undefined);
    setError('');
  }

  function lineEnd(start: PointerStart, event: PointerEvent<HTMLDivElement>) {
    const target = hitTestAddPoint(event, fixture, marks, {
      contours, pieceId: start.hit.piece.pieceId, tolerance: 5, corners: true,
    });
    return target ? pointOnAddPointSpan(target.hit) : localAddPoint(start.target, event.clientX, event.clientY);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!active || entry) return false;
    const start = drag.current;
    if (start?.id === event.pointerId) {
      if (byDistance) return true;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4)
        setPreview(lineEnd(start, event));
      return true;
    }
    const candidate = hitTestAddPoint(event, fixture, marks, { contours });
    setHover(candidate?.hit);
    return Boolean(candidate);
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!active || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return false;
    const candidate = hitTestAddPoint(event, fixture, marks, { contours });
    if (!candidate) return false;
    event.preventDefault();
    event.stopPropagation();
    if (entry) setByDistance(true);
    setEntry(undefined);
    setHover(candidate.hit);
    setError('');
    drag.current = { ...candidate, id: event.pointerId, x: event.clientX, y: event.clientY };
    candidate.target.setPointerCapture(event.pointerId);
    return true;
  }

  function commit(hit: AddedPointHit, ratio: number) {
    try {
      const minimum = Math.min(0.06, hit.length * 0.05);
      if (ratio * hit.length < minimum || (1 - ratio) * hit.length < minimum)
        throw new Error('Choose a distance between the ends of the edge.');
      onAdd(hit, ratio);
      setSelected({ hit, ratio });
      setError('');
      setEntry(undefined);
      setHover(undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return false;
    cancelDrag();
    if (cancelled) return true;
    if (byDistance) {
      setByDistance(false);
      setEntry({ hit: start.hit, firstDigit: '' });
      return true;
    }
    const end = lineEnd(start, event);
    try {
      if (end && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) {
        onLine(start.hit, end, kind);
        setError('');
        setHover(undefined);
      } else commit(start.hit, start.hit.ratio);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
    return true;
  }

  function enterDistance(firstDigit: string) {
    if (!hover || drag.current) return false;
    setByDistance(false);
    setError('');
    setEntry({ hit: hover, firstDigit });
    return true;
  }

  function cueFor(pieceId: string, unit: number) {
    const target = entry?.hit ?? hover ?? selected?.hit;
    if (!target || target.piece.pieceId !== pieceId) return null;
    const ratio = entry || hover ? target.ratio : selected?.ratio;
    const at = pointOnAddPointSpan(target, ratio);
    const hint = preview && drag.current &&
      pointOnAddPointSpan(drag.current.hit);
    return (
      <g data-add-point-cue={target.boundary?.role ?? 'line'} pointerEvents='none' stroke='var(--color-highlightColor)' vectorEffect='non-scaling-stroke'>
        {!target.mark && <line
          x1={at.x - (target.b.x - target.a.x) / target.length * 10000}
          y1={-at.y + (target.b.y - target.a.y) / target.length * 10000}
          x2={at.x + (target.b.x - target.a.x) / target.length * 10000}
          y2={-at.y - (target.b.y - target.a.y) / target.length * 10000}
          strokeDasharray='5 4' strokeOpacity={0.75} vectorEffect='non-scaling-stroke' />}
        <line x1={target.a.x} y1={-target.a.y} x2={target.b.x} y2={-target.b.y} strokeWidth={2} vectorEffect='non-scaling-stroke' />
        <circle cx={at.x} cy={-at.y} r={3.5 * unit} fill='var(--color-bgColor)' vectorEffect='non-scaling-stroke' />
        <circle cx={reverse ? target.b.x : target.a.x} cy={-(reverse ? target.b.y : target.a.y)} r={2 * unit} fill='var(--color-highlightColor)' vectorEffect='non-scaling-stroke' />
        {preview && hint && <line x1={hint.x} y1={-hint.y} x2={preview.x} y2={-preview.y} strokeDasharray={kind === 'guide' ? '4 3' : undefined} vectorEffect='non-scaling-stroke' />}
      </g>
    );
  }

  function cancelEntry() {
    setEntry(undefined);
    setHover(undefined);
    setError('');
  }

  const hint = entry || byDistance ? undefined : hover;
  const controls = active && <>
    {byDistance && <div className='absolute bottom-12 left-2 z-20 flex items-center gap-2 border border-borderColor bg-bgColor pl-2 text-micro'>
      <span role='status'>Pick a line or edge.</span>
      <Close type='button' aria-label='Cancel distance' onClick={() => setByDistance(false)} />
    </div>}
    {!byDistance && !entry && !hint && !selected && !error && <div role='status'
      className='pointer-events-none absolute bottom-12 left-2 z-10 max-w-[calc(100%-1rem)] border border-borderColor bg-bgColor px-2 py-1 text-micro'>
      Tap to add a point. Drag for a {kind === 'guide' ? 'guideline' : 'pattern line'}.
    </div>}
    {hint && <div
      className='pointer-events-none absolute z-10 border border-borderColor bg-bgColor px-2 py-1 text-micro'
      style={{ left: `clamp(8px, ${hint.left + 14}px, max(8px, calc(100% - 180px)))`,
        top: `clamp(8px, ${hint.top + 16}px, max(8px, calc(100% - 100px)))` }}
    >
      {`${hint.snap ? edgeSnapLabel(hint) + ' · ' : ''}From ${reverse ? 'other end' : 'start'} · ${distanceCm((reverse ? 1 - hint.ratio : hint.ratio) * hint.length)}`}
    </div>}
    {entry && <form aria-label='Distance along edge' data-shirt-inline-edit=''
      className='absolute z-20 grid w-56 max-w-[calc(100%-1rem)] grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1 border border-borderColor bg-bgColor p-2 text-micro'
      style={{ left: `clamp(8px, ${entry.hit.left + 14}px, max(8px, calc(100% - 14rem - 8px)))`,
        top: `clamp(8px, ${entry.hit.top + 34}px, max(8px, calc(100% - 84px)))` }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelEntry(); }
        if (event.key.toLowerCase() === 'o') { event.preventDefault(); setReverse((current) => !current); }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const value = Number(new FormData(event.currentTarget).get('distance')) * 10 / entry.hit.length;
        commit(entry.hit, reverse ? 1 - value : value);
      }}
    >
      <label className='contents'>
        <span className='col-span-full'>{reverse ? 'Distance from end' : 'Distance'} (cm)</span>
        <Input autoFocus name='distance' type='number' inputMode='decimal' defaultValue={entry.firstDigit} className='min-w-0 w-full' min={Math.min(0.06, entry.hit.length * 0.05) / 10} max={(entry.hit.length - Math.min(0.06, entry.hit.length * 0.05)) / 10} step='any' required />
      </label>
      <Button type='submit' size='xs' variant='main'>Add point</Button>
      <Close type='button' aria-label='Cancel distance' onClick={cancelEntry} />
    </form>}
    {error && <Text component='p' role='alert' className='pointer-events-none absolute bottom-12 left-9 z-20 bg-bgColor px-2 py-1'>{error}</Text>}
    {selected && !error && !entry && !byDistance && <div data-add-point-result='' role='status'
      className='pointer-events-none absolute bottom-12 left-2 z-10 grid max-w-[calc(100%-1rem)] grid-cols-2 gap-x-3 border border-borderColor bg-bgColor px-2 py-1 text-micro tabular-nums'>
      <span>Before {distanceCm(selected.hit.length * selected.ratio)}</span>
      <span>After {distanceCm(selected.hit.length * (1 - selected.ratio))}</span>
      <span>X {distanceCm(pointOnAddPointSpan(selected.hit, selected.ratio).x)}</span>
      <span>Y {distanceCm(pointOnAddPointSpan(selected.hit, selected.ratio).y)}</span>
    </div>}
  </>;

  return { active, begin, kind, setKind, reverse, setReverse, byDistance, setByDistance, pick, move, finish, enterDistance, controls, cueFor };
}

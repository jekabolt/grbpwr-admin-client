import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button, Text } from 'ui';
import { inside, ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { distanceToPolyline } from 'lib/grade-map/geom';
import { hitTestAddPoint, type AddedPointHit } from './add-point-tool';
import { seamChains } from './seam-chain';
import { seamEdgeStops } from './seam-span';
import { shirtSeamDisplaySides } from './sewing';
import { edgeFinishLabels } from './edge-finishing';
import type { ShirtFixture, ShirtPoint, ShirtSeam } from './fixture';

export type FinishEdge = {
  pieceId: string;
  segments: readonly string[];
  end: string;
  arc: number;
  path: readonly ShirtPoint[];
  seamIds: readonly string[];
  hasJoins: boolean;
  anchor?: { left: number; top: number };
  reflected?: true;
};
const total = (path: readonly ShirtPoint[]) => path.slice(1).reduce((sum, b, i) => {
  const a = path[i]!;
  return sum + Math.hypot(b.x - a.x, b.y - a.y);
}, 0);

export function finishEdgeFromHit(
  fixture: ShirtFixture,
  hit: Pick<AddedPointHit, 'piece' | 'index' | 'ratio'>,
): FinishEdge {
  const { piece, index, ratio } = hit;
  const stops = seamEdgeStops(piece);
  const vertices = piece.contours[0].vertices;
  const start = stops.findLast((stop) => stop <= index) ?? stops.at(-1)!;
  const end = stops.find((stop) => stop > index) ?? stops[0]!;
  const count = (end - start + vertices.length) % vertices.length;
  const run = Array.from({ length: count + 1 }, (_, step) => vertices[(start + step) % vertices.length]!);
  const a = vertices[index]!.normalizedArc;
  const b = vertices[index + 1]?.normalizedArc ?? 1;
  const arc = a + (b - a) * ratio;
  const seams = fixture.seams.filter(({ id }) => !id.startsWith('layer:'));
  const low = vertices[start]!.normalizedArc;
  const high = vertices[end]!.normalizedArc + (end <= start ? 1 : 0);
  const hasJoins = seams.some((seam) => seamChains(seam).flat().some(({ pieceId, range: [min, max] }) =>
    pieceId === piece.pieceId && [-1, 0, 1].some((shift) =>
      Math.min(max + shift, high) - Math.max(min + shift, low) > 1e-8)));
  const seamIds = seams.filter((seam) =>
    seamChains(seam).flat().some(({ pieceId, range: [min, max] }) =>
      pieceId === piece.pieceId &&
      [arc, arc + 1].some((point) => point >= min - 1e-8 && point <= max + 1e-8),
    )).map(({ id }) => id);
  return { pieceId: piece.pieceId, segments: run.slice(0, -1).map(({ vertexId }) => vertexId),
    path: run.map(({ pointMm }) => pointMm), end: run.at(-1)!.vertexId, arc, seamIds, hasJoins };
}

function keyboardEdges(fixture: ShirtFixture, piece: PatternPiece, kind: 'free' | 'sewn') {
  if (kind === 'free') return seamEdgeStops(piece)
    .map((index) => finishEdgeFromHit(fixture, { piece, index, ratio: 0.5 }))
    .filter(({ hasJoins }) => !hasJoins);
  const vertices = piece.contours[0].vertices;
  return fixture.seams.flatMap((seam) => {
    if (seam.id.startsWith('layer:')) return [];
    const side = seamChains(seam).flat().find(({ pieceId }) => pieceId === piece.pieceId);
    if (!side) return [];
    const arc = ((side.range[0] + side.range[1]) / 2) % 1;
    const index = Math.max(0, vertices.findLastIndex(({ normalizedArc }) => normalizedArc <= arc));
    const a = vertices[index]!.normalizedArc;
    const b = vertices[index + 1]?.normalizedArc ?? 1;
    const edge = finishEdgeFromHit(fixture, { piece, index, ratio: b > a ? (arc - a) / (b - a) : 0 });
    return [{ ...edge, seamIds: [seam.id] }];
  });
}

export function useFinishingPick(fixture: ShirtFixture, enabled: boolean, onSelect: (
  pieceId?: string, seamId?: string, edge?: FinishEdge,
) => void, mirrorSeam?: (seam: ShirtSeam) => boolean, preferSewnEdge = false) {
  const [picked, setPicked] = useState<FinishEdge>();
  const [hover, setHover] = useState<FinishEdge>();
  const [keyboard, setKeyboard] = useState<{
    edge: FinishEdge;
    index: number;
    count: number;
    kind: 'free' | 'sewn';
  }>();

  type EdgePointer = Pick<PointerEvent<HTMLDivElement>,
    'target' | 'currentTarget' | 'clientX' | 'clientY' | 'button' |
    'ctrlKey' | 'metaKey' | 'shiftKey' | 'preventDefault' | 'stopPropagation'>;

  function locate(event: EdgePointer): FinishEdge | undefined {
    const found = hitTestAddPoint(event, fixture, [], { corners: true, reflected: Boolean(mirrorSeam) });
    if (!found) return;
    const { left, top, reflected } = found.hit;
    const edge = finishEdgeFromHit(fixture, found.hit);
    const seamIds = reflected
      ? edge.seamIds.filter((id) => fixture.seams.some((seam) => seam.id === id && mirrorSeam?.(seam)))
      : edge.seamIds;
    if (reflected && !seamIds.length) return;
    return { ...edge, seamIds, reflected, anchor: { left, top } };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!enabled) return false;
    if (keyboard) setKeyboard(undefined);
    const current = locate(event);
    setHover((previous) => previous?.pieceId === current?.pieceId &&
      previous?.segments[0] === current?.segments[0] && previous?.end === current?.end &&
      previous?.reflected === current?.reflected && previous?.path[0] === current?.path[0] && previous?.seamIds[0] === current?.seamIds[0]
      ? previous : current);
    return true;
  }
  function pick(event: EdgePointer, requireEdge = false) {
    if (!enabled || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey ||
        !(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]')) return false;
    const edge = locate(event);
    if (requireEdge && !edge) return false;
    const mark = event.target.closest('[data-cad-pattern-mark],[role="button"][aria-label^="Select button"]');
    if (mark && !(preferSewnEdge && edge?.seamIds.length)) {
      setPicked(undefined);
      return false;
    }
    setPicked(edge);
    setKeyboard(undefined);
    const piece = edge?.pieceId ?? event.target.closest('[data-cad-zero-connect-piece]')?.getAttribute('data-cad-zero-connect-piece') ?? undefined;
    onSelect(piece, edge?.seamIds[0], edge);
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function pickByKey(event: KeyboardEvent<HTMLDivElement>, kind: 'free' | 'sewn') {
    if (!enabled || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      !(event.target instanceof Element) || !['ArrowLeft', 'ArrowRight', 'Enter'].includes(event.key)) return;
    const pieceId = event.target.getAttribute('data-cad-zero-connect-piece');
    if (!pieceId || (event.key === 'Enter' && keyboard?.edge.pieceId !== pieceId)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Enter') acceptEdge(kind);
    else cycleEdge(pieceId, kind, event.key === 'ArrowLeft' ? -1 : 1);
  }

  function acceptEdge(kind: 'free' | 'sewn') {
    if (!enabled || !keyboard || keyboard.kind !== kind) return;
    const {edge} = keyboard;
    setPicked(edge);
    setKeyboard(undefined);
    setHover(undefined);
    onSelect(edge.pieceId, edge.seamIds[0], edge);
  }

  function cycleEdge(pieceId: string, kind: 'free' | 'sewn', direction: number) {
    const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId);
    if (!enabled || !piece) return;
    const active = keyboard?.edge.pieceId === pieceId && keyboard.kind === kind ? keyboard : undefined;
    const edges = keyboardEdges(fixture, piece, kind);
    if (!edges.length) return;
    const index = active
      ? (active.index + edges.length + direction) % edges.length
      : direction < 0 ? edges.length - 1 : 0;
    const edge = edges[index]!;
    setHover(edge);
    setKeyboard({ edge, index, count: edges.length, kind });
  }

  function clear() { setPicked(undefined); setHover(undefined); setKeyboard(undefined); }
  function overlay(pieceId: string) {
    if (!enabled) return;
    const paths = [picked, hover].filter((edge, i) => edge?.pieceId === pieceId && (
      i === 0 || edge.segments[0] !== picked?.segments[0] || edge.pieceId !== picked?.pieceId
    ));
    const seam = !hover?.seamIds[0] ? undefined : fixture.seams.find(({ id }) => id === hover.seamIds[0]);
    return <g pointerEvents='none' fill='none' stroke='var(--color-highlightColor)' data-finishing-pick-overlay=''>
      {seam && shirtSeamDisplaySides(fixture, seam).flat().filter((side) => side.pieceId === pieceId)
        .map((side, i) => <polyline key={i} points={ptsAttr(side.samples)}
          strokeDasharray='5 4' strokeWidth={2} vectorEffect='non-scaling-stroke' />)}
      {paths.map((edge) => edge && <polyline key={edge.segments[0]} points={ptsAttr(edge.path)}
        data-finishing-edge={edge === picked ? 'selected' : 'hover'}
        strokeWidth={edge === picked ? 3 : 2} vectorEffect='non-scaling-stroke' />)}
    </g>;
  }
  return { picked, hover, keyboard, move, pick, pickByKey, cycleEdge, acceptEdge, clear, clearHover: () => setHover(undefined), overlay };
}

export function FinishSelection({ fixture, edge, onSeam, onEdge, onRemoveEdge }: {
  fixture: ShirtFixture;
  edge: FinishEdge;
  onSeam: (id: string) => void;
  onEdge: () => void;
  onRemoveEdge: () => void;
}) {
  const finishes = fixture.authoredFinishes?.get(edge.pieceId) ?? [];
  const treatments = [...new Set(finishes.filter(({ from }) => edge.segments.includes(from))
    .map(({ kind, widthMm }) => edgeFinishLabels[kind] + ' · ' + widthMm + ' mm'))];
  return (
    <section aria-label='Selected edge' className='space-y-2 border-b border-hairline pb-2' data-finish-selection=''>
      <div className='flex justify-between gap-2'>
        <Text component='span' size='micro'>{edge.seamIds.length ? 'Sewn edge' : 'Free edge'}</Text>
        <Text component='span' size='micro'>{(total(edge.path) / 10).toFixed(2)} cm</Text>
      </div>
      {edge.seamIds.map((id) => {
        const seam = fixture.seams.find((item) => item.id === id);
        return seam && <Button key={id} type='button' size='xs' variant='underline'
          onClick={() => onSeam(id)}>{seam.name}</Button>;
      })}
      {!edge.hasJoins && (
        <div className='flex flex-wrap gap-2'>
          <Button type='button' size='xs' variant='underline' onClick={onEdge}>
            {treatments.length ? 'Edit edge finish' : 'Set edge finish'}
          </Button>
          {treatments.length > 0 && <Button type='button' size='xs' variant='underline' onClick={onRemoveEdge}>Remove finish</Button>}
        </div>
      )}
      {(treatments.length > 0 || edge.seamIds.length === 0) && (
        <Text component='p' size='micro'>{treatments.join(', ') || 'No edge finish'}</Text>
      )}
    </section>
  );
}

type PatternPiece = ShirtFixture['pieces'][number];
type PointDrag = {
  id: number;
  start: DOMPoint;
  client: readonly [number, number];
  matrix: DOMMatrix;
  original: ShirtPoint;
  ring: readonly ShirtPoint[];
  change: (point: ShirtPoint) => void;
  constrain?: (point: ShirtPoint) => ShirtPoint;
};

export function usePatternPointDrag(onError: (message: string) => void) {
  const active = useRef<PointDrag | undefined>(undefined);
  const [preview, setPreview] = useState<{ key: string; point: ShirtPoint }>();
  const key = useRef<string | undefined>(undefined);

  function start(event: PointerEvent<HTMLDivElement>, piece: PatternPiece, point: ShirtPoint, id: string,
    change: (point: ShirtPoint) => void, constrain?: PointDrag['constrain']) {
    if (active.current || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey ||
        !(event.target instanceof Element)) return false;
    const group = event.target.closest<SVGGElement>('[data-fastener-piece],[data-cad-zero-connect-piece]');
    const matrix = group?.getScreenCTM()?.inverse();
    if (!matrix) return false;
    const { pointerId, clientX, clientY } = event;
    active.current = {
      id: pointerId, start: new DOMPoint(clientX, clientY).matrixTransform(matrix),
      client: [clientX, clientY], matrix, original: point,
      ring: piece.contours[0].vertices.map(({ pointMm }) => pointMm), change, constrain,
    };
    key.current = id;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(pointerId);
    return true;
  }
  function position(event: PointerEvent<HTMLDivElement>, drag: PointDrag) {
    if (Math.hypot(event.clientX - drag.client[0], event.clientY - drag.client[1]) < 3) return;
    const next = new DOMPoint(event.clientX, event.clientY).matrixTransform(drag.matrix);
    const point = { x: drag.original.x + next.x - drag.start.x, y: drag.original.y + drag.start.y - next.y };
    if (!drag.constrain) return point;
    const constrained = drag.constrain(point);
    return Math.hypot(constrained.x - drag.original.x, constrained.y - drag.original.y) > 0.001
      ? constrained : undefined;
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const drag = active.current;
    if (!drag || drag.id !== event.pointerId) return false;
    const point = position(event, drag);
    setPreview(point && key.current ? { key: key.current, point } : undefined);
    event.stopPropagation();
    return true;
  }
  function finish(event: PointerEvent<HTMLDivElement>, cancel = false) {
    const drag = active.current;
    if (!drag || drag.id !== event.pointerId) return false;
    active.current = undefined;
    setPreview(undefined);
    event.stopPropagation();
    const point = !cancel && position(event, drag);
    if (!point) return true;
    try {
      if (!inside(point, drag.ring) || distanceToPolyline(point, drag.ring, true) < 0.3)
        throw new Error('Keep the mark inside the pattern.');
      drag.change(point);
    } catch (reason) { onError(reason instanceof Error ? reason.message : String(reason)); }
    return true;
  }
  return { start, move, finish, preview };
}

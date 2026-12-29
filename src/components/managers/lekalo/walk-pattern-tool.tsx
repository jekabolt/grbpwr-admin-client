import { useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { GenericPopover, Button, Text } from 'ui';
import {
  ptsAttr,
  type ViewBox,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import {
  cadTablePieceRigidTransformV1,
  type PatternImportDxfPhaseECadTablePieceLayoutV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { signedArea } from 'lib/pattern-import/write/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { localAddPoint } from './add-point-tool';
import { canvasLength, type CanvasUnits } from './canvas-display';
import { notchNear } from './notch-mark-tool';
import { markPath, type PatternMark } from './pattern-marks';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import {
  pointOnWalkPath,
  projectWalkPoint,
  walkAlignment,
  walkDistance,
  walkGuide,
  walkPath,
  walkTangent,
} from './walk-pattern-geometry';

const hitRadiusPx = 15;
type Pointer = Pick<
  PointerEvent<HTMLDivElement>,
  'currentTarget' | 'target' | 'clientX' | 'clientY'
>;
type Piece = ShirtFixture['pieces'][number];
type Layout = PatternImportDxfPhaseECadTablePieceLayoutV1;
type Alignment = ReturnType<typeof walkAlignment>;
type WalkNotchTarget = 'moving' | 'fixed' | 'both';

type Boundary = Readonly<{
  piece: Piece;
  cutPoints: readonly ShirtPoint[];
  cut: NonNullable<ReturnType<typeof walkPath>>;
  stitch: NonNullable<ReturnType<typeof walkPath>>;
  sewPoints: readonly ShirtPoint[];
}>;
type Anchor = Readonly<{ id: string; offset: number }>;
type Hit = Anchor & Readonly<{ local: ShirtPoint; gapPx: number }>;

function outlines(
  fixture: ShirtFixture,
  cuttingOutlines: ReadonlyMap<string, readonly ShirtPoint[]>,
) {
  const shape = new Map<string, Boundary>();
  for (const piece of fixture.pieces) {
    const points = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    const cutPoints = cuttingOutlines.get(piece.pieceId) ?? points;
    const cut = walkPath(cutPoints);
    const sewPoints = shirtStitchingContour(fixture, piece.pieceId) ?? points;
    const stitch = walkPath(sewPoints);
    if (!cut || !stitch) continue;
    shape.set(piece.pieceId, { piece, cut, stitch, sewPoints, cutPoints });
  }
  return shape;
}

function onSheet(event: Pointer) {
  return (
    event.target instanceof Element && Boolean(event.target.closest('svg[data-sheet-viewport]'))
  );
}

function selectPoint(event: Pointer, boundary: Boundary, group: SVGGElement): Hit | undefined {
  const matrix = group.getScreenCTM();
  const local = localAddPoint(group, event.clientX, event.clientY);
  if (!matrix || !local) return;
  const cut = projectWalkPoint(boundary.cut, local);
  const seam = projectWalkPoint(boundary.stitch, local);
  const gapPx = Math.min(cut.gap, seam.gap) * Math.hypot(matrix.a, matrix.b);
  if (gapPx > hitRadiusPx) return;
  const closest = seam.gap <= cut.gap ? seam : projectWalkPoint(boundary.stitch, cut.point);
  return { id: boundary.piece.pieceId, offset: closest.offset, local: closest.point, gapPx };
}

export function WalkPatternIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      aria-hidden
    >
      <path d='M2 14c4.5-6 10-6 16-2M2 18c4.5-6 10-6 16-2' />
      <path d='M7 6h9m-3-3 3 3-3 3' strokeLinecap='round' strokeLinejoin='round' />
    </svg>
  );
}

export function useWalkPatternTool({
  fixture,
  cuttingOutlines,
  marks,
  layout,
  unit,
  onMarks,
  onPlace,
}: {
  fixture: ShirtFixture;
  cuttingOutlines: ReadonlyMap<string, readonly ShirtPoint[]>;
  marks: readonly PatternMark[];
  layout: readonly Layout[] | undefined;
  unit: CanvasUnits;
  onMarks: (marks: readonly PatternMark[]) => void;
  onPlace: (id: string, alignment: Alignment) => void;
}) {
  const [active, setActive] = useState(false);
  const boundaries = useMemo(
    () => (active ? outlines(fixture, cuttingOutlines) : new Map<string, Boundary>()),
    [active, fixture, cuttingOutlines],
  );
  const [movingAnchor, setMovingAnchor] = useState<Anchor>();
  const [fixedAnchor, setFixedAnchor] = useState<Anchor>();
  const [hover, setHover] = useState<Hit>();
  const [walk, setWalk] = useState(0);
  const walkRef = useRef(0);
  const [mirrored, setMirrored] = useState(false);
  const [reverse, setReverse] = useState(false);
  const [message, setMessage] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const moving = movingAnchor && boundaries.get(movingAnchor.id);
  const fixed = fixedAnchor && boundaries.get(fixedAnchor.id);
  const fixedLayout =
    fixedAnchor && layout?.find(({ identity }) => identity.pieceId === fixedAnchor.id);
  const direction =
    moving && fixed && signedArea(moving.sewPoints) >= 0 === signedArea(fixed.sewPoints) >= 0
      ? -1
      : 1;
  const movingDirection = (reverse !== mirrored ? -direction : direction) as 1 | -1;
  const limit = moving && fixed ? Math.min(moving.stitch.length, fixed.stitch.length) - 0.01 : 0;
  const placed =
    moving && movingAnchor && fixed && fixedAnchor && fixedLayout
      ? (() => {
          const fixedTransform = cadTablePieceRigidTransformV1(fixedLayout);
          const movingOffset = movingAnchor.offset + movingDirection * walk;
          const fixedOffset = fixedAnchor.offset + walk;
          const movingPoint = pointOnWalkPath(moving.stitch, movingOffset);
          const fixedPoint = pointOnWalkPath(fixed.stitch, fixedOffset);
          const onTable = fixedTransform.toDisplay(fixedPoint);
          const facing = walkTangent(fixed.stitch, fixedOffset);
          const ahead = fixedTransform.toDisplay({
            x: fixedPoint.x + facing.x,
            y: fixedPoint.y + facing.y,
          });
          const alignment = walkAlignment(
            movingPoint,
            walkTangent(moving.stitch, movingOffset, movingDirection),
            onTable,
            { x: ahead.x - onTable.x, y: ahead.y - onTable.y },
            mirrored,
          );
          return { onTable, alignment, movingPoint, fixedPoint, fixedTransform };
        })()
      : undefined;

  function begin(next = false) {
    setActive(next);
    setMovingAnchor(undefined);
    setFixedAnchor(undefined);
    setHover(undefined);
    walkRef.current = 0;
    setWalk(0);
    setMirrored(false);
    setReverse(false);
    setMenu(undefined);
    setMessage('');
  }

  function edgeAt(event: Pointer) {
    const candidates = Array.from(
      event.currentTarget.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]'),
    );
    let nearest: Hit | undefined;
    for (const group of candidates) {
      const id = group.dataset.cadZeroConnectPiece ?? '';
      if (id === movingAnchor?.id || (fixedAnchor && id !== fixedAnchor.id)) continue;
      const boundary = boundaries.get(id);
      if (!boundary) continue;
      const hit = selectPoint(event, boundary, group);
      if (hit && (!nearest || hit.gapPx < nearest.gapPx)) nearest = hit;
    }
    return nearest;
  }

  function step(next: number) {
    const clamped = Math.max(-limit, Math.min(limit, next));
    walkRef.current = clamped;
    setWalk(clamped);
  }

  function follow(event: Pointer) {
    const hit = edgeAt(event);
    if (!fixedAnchor || !fixed) {
      setHover(hit);
      return;
    }
    if (!hit) return;
    step(walkDistance(fixed.stitch, fixedAnchor.offset, hit.offset, walkRef.current));
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!active || !onSheet(event)) return false;
    if (!menu && !event.buttons) follow(event);
    return true;
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !active ||
      !onSheet(event) ||
      event.button !== 0 ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    if (menu) {
      setMenu(undefined);
      return true;
    }
    if (fixedAnchor) {
      follow(event);
      return true;
    }
    const hit = edgeAt(event);
    if (!hit) return true;
    setMessage('');
    setHover(undefined);
    if (!movingAnchor) setMovingAnchor({ id: hit.id, offset: hit.offset });
    else setFixedAnchor({ id: hit.id, offset: hit.offset });
    return true;
  }

  function context(event: MouseEvent<HTMLDivElement>) {
    if (!active || !onSheet(event)) return false;
    event.preventDefault();
    event.stopPropagation();
    if (placed) {
      follow(event);
      const rect = event.currentTarget.getBoundingClientRect();
      setMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    }
    return true;
  }

  function addNotches(target: WalkNotchTarget) {
    if (!placed || !moving || !fixed) return;
    const chosen = [
      ...(target !== 'fixed' ? [{ boundary: moving, point: placed.movingPoint }] : []),
      ...(target !== 'moving' ? [{ boundary: fixed, point: placed.fixedPoint }] : []),
    ];
    const appended = chosen.flatMap(({ boundary, point }) => {
      const mark = notchNear(boundary.piece, point);
      const anchor = mark && markPath(fixture, mark)[0];
      if (!mark || !anchor) return [];
      const occupied = shirtConstructionFeatures(fixture, mark.pieceId)?.notches.some(
        ({ at }) => Math.hypot(at.x - anchor.x, at.y - anchor.y) <= 0.5,
      );
      return occupied ? [] : [mark];
    });
    if (appended.length) onMarks([...marks, ...appended]);
    setMessage(
      appended.length === 2
        ? 'Matching notches added.'
        : appended.length
          ? 'Notch added.'
          : 'Notches already exist here.',
    );
    setMenu(undefined);
  }

  function place() {
    if (placed && movingAnchor && !mirrored) {
      onPlace(movingAnchor.id, placed.alignment);
      begin();
    }
  }

  const actionItems = placed ? (
    <>
      <Button type='button' size='xs' variant='main' onClick={() => addNotches('both')}>
        Notch both
      </Button>
      <Button type='button' size='xs' variant='secondary' onClick={() => addNotches('moving')}>
        Notch walked
      </Button>
      <Button type='button' size='xs' variant='secondary' onClick={() => addNotches('fixed')}>
        Notch stationary
      </Button>
      <Button
        type='button'
        size='xs'
        variant='secondary'
        aria-pressed={mirrored}
        onClick={() => {
          setMirrored(!mirrored);
          setMenu(undefined);
        }}
      >
        Flip horizontally
      </Button>
      <Button type='button' size='xs' variant='secondary' disabled={mirrored} onClick={place}>
        Move to intersection
      </Button>
    </>
  ) : null;

  const controls = active ? (
    <div
      data-walk-pattern-controls=''
      role='region'
      aria-label='Walk Pattern'
      className='pointer-events-auto grid max-w-full gap-1 border border-borderColor bg-bgColor px-2 py-1 text-micro'
    >
      <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
        <Text component='span' size='micro' className='font-semibold'>
          WALK PATTERN
        </Text>
        <span role='status'>
          {message ||
            (!moving
              ? 'Pick the point on the moving piece.'
              : !placed
                ? 'Pick the matching point on the stationary piece.'
                : `Walk ${canvasLength(Math.abs(walk), unit, 2)} from the start`)}
        </span>
        <Button type='button' size='xs' variant='underline' onClick={() => begin()}>
          Done
        </Button>
      </div>
      {placed && (
        <div className='flex flex-wrap items-center gap-1'>
          {[-10, -1, 1, 10].map((delta) => (
            <Button
              key={delta}
              type='button'
              size='xs'
              variant='secondary'
              aria-label={`Walk ${delta} mm`}
              onClick={() => step(walk + delta)}
            >
              {delta > 0 ? '+' : ''}
              {delta} mm
            </Button>
          ))}
          {actionItems}
          <Button
            type='button'
            size='xs'
            variant='secondary'
            aria-pressed={reverse}
            onClick={() => setReverse(!reverse)}
          >
            Reverse direction
          </Button>
        </div>
      )}
    </div>
  ) : null;

  const popup =
    menu && placed ? (
      <GenericPopover
        open
        noTail
        title='Walk Pattern'
        onOpenChange={(open) => {
          if (!open) setMenu(undefined);
        }}
        openElement={
          <span className='pointer-events-none absolute' style={{ left: menu.x, top: menu.y }} />
        }
        triggerProps={{ asChild: true, 'aria-hidden': true, tabIndex: -1 }}
        contentProps={{ 'aria-label': 'Walk Pattern actions' }}
      >
        <div className='grid gap-1'>{actionItems}</div>
      </GenericPopover>
    ) : null;

  function overlay({ unit: pixels }: { box: ViewBox; unit: number }) {
    if (!active) return;
    const anchorMark = (point: ShirtPoint, key: string, active = false) => (
      <circle
        key={key}
        cx={point.x}
        cy={-point.y}
        r={(active ? 4 : 3) * pixels}
        fill={active ? 'var(--color-highlightColor)' : 'var(--color-bgColor)'}
        stroke={active ? 'var(--color-bgColor)' : 'var(--color-highlightColor)'}
        strokeWidth={1.3}
        vectorEffect='non-scaling-stroke'
      />
    );
    const previewTick = (boundary: Boundary, point: ShirtPoint) => {
      const cut = projectWalkPoint(boundary.cut, point).point;
      if (Math.hypot(cut.x - point.x, cut.y - point.y) < 0.1) return anchorMark(cut, 'cut-contact');
      return (
        <polyline
          points={ptsAttr([cut, point])}
          fill='none'
          stroke='#c22222'
          strokeWidth={1.6}
          strokeDasharray='2 2'
          vectorEffect='non-scaling-stroke'
        />
      );
    };
    const startMark = (anchor: Anchor | undefined) => {
      const drawing = anchor && boundaries.get(anchor.id);
      const position = anchor && layout?.find(({ identity }) => identity.pieceId === anchor.id);
      return (
        drawing &&
        anchor &&
        position &&
        anchorMark(
          cadTablePieceRigidTransformV1(position).toDisplay(
            pointOnWalkPath(drawing.stitch, anchor.offset),
          ),
          anchor.id,
        )
      );
    };
    if (!placed || !moving || !fixed)
      return (
        <g pointerEvents='none' data-walk-pattern-picking=''>
          {startMark(movingAnchor)}
          {startMark(hover)}
        </g>
      );
    const points = walkGuide(fixed.stitch, fixedAnchor!.offset, walk).map(
      placed.fixedTransform.toDisplay,
    );
    return (
      <g data-walk-pattern-preview='' pointerEvents='none'>
        <g transform={placed.alignment.svg} data-walk-pattern-ghost=''>
          <path
            d={`M ${ptsAttr(moving.cutPoints)} Z`}
            fill='var(--color-highlightColor)'
            fillOpacity={0.07}
            stroke='var(--color-highlightColor)'
            strokeWidth={1.1}
            strokeDasharray='4 3'
            vectorEffect='non-scaling-stroke'
          />
          <polygon
            points={ptsAttr(moving.sewPoints)}
            fill='none'
            stroke='var(--color-highlightColor)'
            strokeOpacity={0.55}
            strokeWidth={1}
            strokeDasharray='2 3'
            vectorEffect='non-scaling-stroke'
          />
          {previewTick(moving, placed.movingPoint)}
        </g>
        <polyline
          data-walk-pattern-guide=''
          points={ptsAttr(points)}
          fill='none'
          stroke='var(--color-highlightColor)'
          strokeWidth={2.2}
          strokeLinecap='round'
          strokeLinejoin='round'
          vectorEffect='non-scaling-stroke'
        />
        <g transform={placed.fixedTransform.svgTransform('inverted')}>
          {previewTick(fixed, placed.fixedPoint)}
        </g>
        {startMark(fixedAnchor)}
        {anchorMark(placed.onTable, 'contact', true)}
      </g>
    );
  }

  return {
    active,
    controls,
    popup,
    overlay,
    begin,
    move,
    pick,
    context,
    step,
    walk,
    ghostId: placed && movingAnchor?.id,
  };
}

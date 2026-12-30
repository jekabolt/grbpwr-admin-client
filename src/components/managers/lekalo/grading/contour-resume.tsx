import { bboxOf, pathOf, project } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import type { GradeOrigin, DeskState } from '../contour-session';
import { piecePreview, PiecePreview } from './piece-preview';
import { gradeScene } from './view';
import { gradeFrontLabels } from './front-landmarks';
import { frontRulerOrigins } from './front-ruler';
import { draftRuler } from './draft-ruler';
import { readPieceGrading } from './operations';
import { rulerAtNotch, stitchCorner } from './contour-ruler';
import { stitchStations } from '../contour-stitch';
import { shirtConstructionFeatures, shirtStitchingContour } from '../sewing';
import { line } from './artwork';

export function gradeLocation(
  state: Pick<DeskState, 'root' | 'source'>,
  origin: GradeOrigin,
  notch?: ShirtPoint,
) {
  const { base, geometry } = state.root;
  if (!base || !geometry) return;
  try {
    const model = readPieceGrading(base, geometry, origin.pieceId);
    if (
      model.stale.has(origin.projectSize) ||
      model.rings.get(origin.projectSize)?.bindings.get(origin.point) !== origin.vertex
    )
      return;
    const scene = gradeScene(model);
    const labels = gradeFrontLabels(scene, origin.projectSize);
    const origins = frontRulerOrigins(
      scene,
      origin.projectSize,
      labels,
      shirtStitchingContour(state.source, origin.pieceId),
    );
    if (notch) {
      const measurement =
        origin.view.ruler &&
        rulerAtNotch(model, state.source, origins, origin.point, origin.view.ruler, notch);
      if (measurement) return { name: measurement.name, measurement };
      const matches = [...(labels?.names ?? [])].filter(([cut]) => {
        const path = pathOf(cut, false);
        return path && project(path, notch).d < 0.001;
      });
      return matches.length === 1 ? { name: matches[0][1] } : undefined;
    }
    return { name: origins.find((item) => item.id === origin.point)?.name };
  } catch {
    // The full binding check still runs before applying a recovered draft.
    return;
  }
}

export function GradeDraftPreview({
  origin,
  state,
  name,
}: {
  origin: GradeOrigin;
  state: DeskState;
  name: string;
}) {
  const { pieceId, vertex, projectSize } = origin;
  const candidate = state.plan.candidate;
  const drawing = piecePreview(candidate, pieceId);
  const position = (f: typeof candidate) =>
    f.pieces
      .find((p) => p.pieceId === pieceId)
      ?.contours[0].vertices.find((v) => v.vertexId === vertex)?.pointMm;
  const before = position(state.source),
    after = position(candidate);
  const title = name + ' · ' + projectSize;
  const widths = state.past.flatMap((step) =>
    step.pieceId === pieceId && 'operation' in step && step.operation.kind === 'edge-allowance'
      ? [step.operation]
      : [],
  );
  const last = state.past.findLast(
    (step) => 'operation' in step && step.operation.kind !== 'edge-allowance',
  );
  const action =
    last?.pieceId === pieceId &&
    'operation' in last &&
    (last.operation.kind === 'notch' || last.operation.kind === 'revise-notch')
      ? last.operation
      : undefined;
  const notch =
    action &&
    shirtConstructionFeatures(candidate, pieceId)?.notches.find((n) => n.markId === action.id)?.at;
  const location = gradeLocation(state, origin, notch && action?.at);
  const ruler = origin.view.ruler && draftRuler(state, origin);
  const measurement = action?.reference
    ? ruler?.id === action.id
      ? ruler.measurement
      : undefined
    : location?.measurement;
  const place = measurement?.name ?? location?.name ?? (notch ? 'Cut edge' : origin.point);
  if (!drawing || !after || !before) return <strong>{title}</strong>;
  const piece = candidate.pieces.find((p) => p.pieceId === pieceId);
  const original = state.source.pieces.find((p) => p.pieceId === pieceId);
  const paired =
    ruler &&
    piece &&
    stitchCorner(
      ruler.line,
      vertex,
      stitchStations(candidate, piece) ?? [],
      piece.contours[0].vertices,
    );
  const old =
    paired &&
    original &&
    stitchStations(state.source, original)?.find((s) => s.vertexId === paired.vertexId);
  const sewn =
    old &&
    paired &&
    Math.hypot(paired.pointMm.x - old.pointMm.x, paired.pointMm.y - old.pointMm.y) >= 0.005;
  const focus = notch ?? (sewn ? paired.pointMm : after);
  const b = bboxOf([...drawing.cut, focus]);
  const w = b.maxX - b.minX,
    h = b.maxY - b.minY;
  const unit = Math.max(w / 290, h / 130, 0.01);
  const detail = measurement && bboxOf([...measurement.trace, focus]);
  const span = detail && Math.max(detail.maxX - detail.minX, detail.maxY - detail.minY, 20);
  const zoom =
    detail && span && span < Math.max(w, h) * 0.45
      ? {
          size: span * 1.65,
          x: (detail.minX + detail.maxX) / 2,
          y: (detail.minY + detail.maxY) / 2,
        }
      : undefined;
  const dx = sewn ? paired.pointMm.x - old.pointMm.x : after.x - before.x,
    dy = sewn ? paired.pointMm.y - old.pointMm.y : after.y - before.y;
  const change = (n: number, positive: string, negative: string) =>
    Math.abs(n) >= 0.005
      ? Number(Math.abs(n).toFixed(2)) + ' mm ' + (n > 0 ? positive : negative)
      : undefined;
  const motion = [change(dx, 'right', 'left'), change(dy, 'up', 'down')]
    .filter(Boolean)
    .join(' · ');
  const allowance = widths.length
    ? change(
        widths.reduce((sum, w) => sum + w.delta, 0),
        'wider',
        'narrower',
      )
    : undefined;
  return (
    <div data-grade-resume='' className='p-2'>
      <div className='flex items-baseline justify-between gap-2'>
        <strong>{title}</strong>
        <span className='text-labelColor'>Grading draft</span>
      </div>
      <div className='my-2 flex h-[clamp(7rem,22dvh,11rem)]'>
        <svg
          role='img'
          aria-label={title + ' · ' + place}
          className='h-full min-w-0 flex-1'
          viewBox={[b.minX - unit * 14, -b.maxY - unit * 14, w + 28 * unit, h + 28 * unit].join(
            ' ',
          )}
        >
          <PiecePreview drawing={drawing} owner={title} />
          {measurement && !zoom && (
            <polyline
              data-notch-measurement=''
              points={line(measurement.trace)}
              className='stroke-highlightColor'
              fill='none'
              strokeWidth={2.5}
              vectorEffect='non-scaling-stroke'
            />
          )}
          <circle
            data-notch-position={notch ? '' : undefined}
            cx={focus.x}
            cy={-focus.y}
            r={unit * 5}
            className='fill-highlightColor stroke-bgColor'
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
          />
        </svg>
        {zoom && measurement && (
          <svg
            aria-label={place + ' · Detail'}
            role='img'
            data-notch-detail=''
            className='h-full min-w-0 flex-1 border-l border-borderColor'
            viewBox={[zoom.x - zoom.size / 2, -zoom.y - zoom.size / 2, zoom.size, zoom.size].join(
              ' ',
            )}
          >
            <PiecePreview drawing={drawing} owner={title} />
            <g className='stroke-highlightColor' fill='none'>
              <polyline
                data-notch-measurement=''
                points={line(measurement.trace)}
                strokeWidth={3}
                vectorEffect='non-scaling-stroke'
              />
              {measurement.reading.stitching && (
                <polyline
                  points={line([measurement.trace.at(-1)!, focus])}
                  strokeWidth={1.5}
                  vectorEffect='non-scaling-stroke'
                />
              )}
              <circle
                cx={measurement.trace[0].x}
                cy={-measurement.trace[0].y}
                r={zoom.size / 40}
                strokeWidth={2}
                vectorEffect='non-scaling-stroke'
                className='fill-bgColor'
              />
              <circle
                cx={focus.x}
                cy={-focus.y}
                r={zoom.size / 31}
                strokeWidth={1.5}
                vectorEffect='non-scaling-stroke'
                className='fill-highlightColor stroke-bgColor'
              />
            </g>
          </svg>
        )}
      </div>
      <div className='flex items-center justify-between gap-2 border-t border-borderColor pt-2'>
        <span className='text-highlightColor' title={notch ? undefined : origin.point}>
          {place}
        </span>
        <strong>
          {notch
            ? 'New notch'
            : motion
              ? (sewn ? 'Stitching ' : '') + motion
              : 'No shift at this point'}
        </strong>
      </div>
      {allowance && (
        <div className='pt-1 normal-case'>
          {ruler?.line.name} allowance · {allowance}
        </div>
      )}
      {measurement && (
        <div className='pt-1 normal-case'>
          {measurement.reading.mm} mm from {measurement.start.toLowerCase()} ·{' '}
          {measurement.reading.stitching ? 'Stitching' : 'Cut'}
        </div>
      )}
      {measurement && motion && (
        <div className='pt-1 normal-case'>
          {measurement.start} · {sewn ? 'Stitching' : 'Cut'} {motion}
        </div>
      )}
    </div>
  );
}

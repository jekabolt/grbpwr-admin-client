import { useState, type ReactNode } from 'react';
import { Button, CheckIcon, ChevronDownIcon } from 'ui';
import { bboxOf, dist, distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import { CadTablePieceFeatureMarks } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import { stitchStations } from './contour-stitch';
import { shownPrecisionCut } from './precision-pattern-preview';
import { coords, mm, ReviewNotes } from './contour-review';
import type { Adjustment, Change, Snapshot } from './contour-fit';
import { seamWithinTolerance, type Repair } from './contour-seams';

type Edit = { seam?: Change; label: string; value: string; repair?: Repair };
type Props = {
  original: ShirtFixture;
  active: string;
  originalChange: string;
  editedPoint?: string;
  originalRepair?: Repair;
  initialSeam: Change;
  history: Adjustment[];
  snapshot: Snapshot;
  name: (id: string) => string;
  navigate: (id: string, pieceId?: string) => void;
  renderSeam: (seam: Change) => ReactNode;
};

// Compare in pattern coordinates, before fitting the two outlines into one viewBox.
// Include both edges incident to a moved point, including the closing edge.
export function changedEdges(line: readonly ShirtPoint[], reference: readonly ShirtPoint[]) {
  const resampled = line.length !== reference.length;
  const moved = line.map(
    (p, i) => (resampled ? distanceToPolyline(p, reference, true) : dist(p, reference[i]!)) > 0.001,
  );
  // Keep the dash pattern continuous across densely sampled curves.
  const paths: ShirtPoint[][] = [];
  let run: ShirtPoint[] | undefined;
  line.forEach((p, i) => {
    const j = (i + 1) % line.length;
    const q = line[j]!;
    // A new straight segment may replace an arc without moving either endpoint.
    if (
      !moved[i] &&
      !moved[j] &&
      (!resampled ||
        distanceToPolyline({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, reference, true) <= 0.001)
    ) {
      run = undefined;
      return;
    }
    if (!run) {
      run = [p];
      paths.push(run);
    }
    run.push(q);
  });
  return paths.map((path) => 'M' + coords(path)).join('');
}

export function DraftShape({
  original,
  fixture,
  id,
  edits,
  focus,
  editedPoint,
  detail = false,
  compare = false,
}: {
  original: ShirtFixture;
  fixture: ShirtFixture;
  id: string;
  edits: Edit[];
  detail?: boolean;
  compare?: boolean;
  focus?: readonly (readonly ShirtPoint[])[];
  editedPoint?: string;
}) {
  const piece = fixture.pieces.find((p) => p.pieceId === id);
  const old = original.pieces.find((p) => p.pieceId === id);
  if (!piece || !old) return <span>Outline unavailable</span>;
  const cut = shownPrecisionCut(fixture, piece);
  const before = shownPrecisionCut(original, old);
  const material = [
    cut,
    ...(fixture.tableProjection.pieces
      .find(({ pieceId }) => pieceId === id)
      ?.contours.filter(({ role }) => role === 'hole')
      .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm)) ?? []),
  ];
  const features = shirtConstructionFeatures(fixture, id);
  const shownFeatures = compare ? shirtConstructionFeatures(original, id) : features;
  const sewing = shirtStitchingContour(fixture, id);
  const box = bboxOf([...before, ...cut, ...(focus?.flat() ?? [])]);
  const w = box.maxX - box.minX,
    h = box.maxY - box.minY;
  const unit = Math.max(1, w, h) / (detail ? 650 : 260);
  const pad = 14 * unit;
  const oldStitch = shirtStitchingContour(original, id);
  const stitchChange = sewing && oldStitch && changedEdges(sewing, oldStitch);
  const previous =
    stitchChange && oldStitch && sewing
      ? changedEdges(oldStitch, sewing)
      : changedEdges(before, cut);
  const changed = stitchChange || changedEdges(cut, before);
  const landmarks = new Map<string, ShirtPoint>();
  const point =
    editedPoint &&
    (stitchStations(fixture, piece)?.find((v) => v.vertexId === editedPoint) ??
      piece.contours[0].vertices.find((v) => v.vertexId === editedPoint));
  if (point) landmarks.set('edit', point.pointMm);
  for (const { repair } of edits) {
    if (repair)
      landmarks.set(
        'notch:' + repair.id,
        features?.notches.find((n) => n.markId === repair.id)?.seg[0] ?? repair.at,
      );
  }
  const previousMarks = new Map<string, ShirtPoint>();
  if (editedPoint && landmarks.has('edit')) {
    const prior = (
      stitchStations(original, old)?.find((v) => v.vertexId === editedPoint) ??
      old.contours[0].vertices.find((v) => v.vertexId === editedPoint)
    )?.pointMm;
    if (prior) previousMarks.set('edit', prior);
  }
  for (const { repair } of edits) {
    if (!repair) continue;
    const mark = shirtConstructionFeatures(original, id)?.notches.find(
      (n) => n.markId === repair.id,
    );
    if (mark) previousMarks.set('notch:' + repair.id, mark.seg[0]!);
  }
  // Use the same centre and scale while comparing. For an edge edit
  // without a selected vertex, focus the largest displacement.
  let center = landmarks.values().next().value;
  if (detail && !center) {
    const current = stitchChange && sewing ? sewing : cut;
    const source = stitchChange && oldStitch ? oldStitch : before;
    let max = 0;
    current.forEach((v, i) => {
      const d =
        current.length === source.length
          ? dist(v, source[i]!)
          : distanceToPolyline(v, source, true);
      if (d > max) {
        max = d;
        center = v;
      }
    });
  }
  const span = Math.max(
    Math.max(w, h, 1) / 4,
    ...[...previousMarks.values()].map((v) => (center ? dist(v, center) * 2.5 : 0)),
  );
  const frame =
    detail && center
      ? [center.x - span / 2, -center.y - span / 2, span, span]
      : [box.minX - pad, -box.maxY - pad, w + 2 * pad, h + 2 * pad];
  return (
    <svg
      data-draft-shape={id}
      aria-hidden='true'
      className='pointer-events-none w-full'
      viewBox={frame.join(' ')}
      data-detail={detail && center ? 'true' : undefined}
      data-original={compare ? 'true' : undefined}
      fill='none'
    >
      <path
        data-draft-cut={id}
        d={(compare ? [before, ...material.slice(1)] : material)
          .map((r) => 'M' + coords(r) + 'Z')
          .join(' ')}
        fillRule='evenodd'
        fill='var(--color-pageBg)'
        stroke='var(--color-textColor)'
        vectorEffect='non-scaling-stroke'
      />
      {shownFeatures && !focus && (
        <CadTablePieceFeatureMarks
          features={shownFeatures}
          materialRings={material}
          unit={unit * 0.74}
          hiddenLayers={new Set(['pieceLabel', 'materialLabel', 'textMarks'])}
          notchDisplay={{ showAllowance: true, resolveId: () => '', onSelect: () => {} }}
        />
      )}
      {(compare ? oldStitch : sewing) && (
        <polygon
          points={coords((compare ? oldStitch : sewing)!)}
          stroke='var(--color-labelColor)'
          strokeOpacity={0.65}
          strokeDasharray='2 3'
          vectorEffect='non-scaling-stroke'
        />
      )}
      {!compare && !focus && previous && (
        <path
          data-draft-before=''
          d={previous}
          stroke='var(--color-textColor)'
          strokeDasharray='4 3'
          vectorEffect='non-scaling-stroke'
        />
      )}
      {!compare && !focus && changed && (
        <path
          data-draft-after={stitchChange ? 'sewing' : 'cut'}
          d={changed}
          stroke='var(--color-highlightColor)'
          strokeWidth={2}
          vectorEffect='non-scaling-stroke'
        />
      )}
      {focus?.map(
        (path, i) =>
          path.length > 0 && (
            <g key={i} data-draft-path={id} stroke='var(--color-highlightColor)' strokeWidth={2}>
              {path.length > 1 && (
                <>
                  <polyline
                    vectorEffect='non-scaling-stroke'
                    points={coords(path)}
                    stroke='var(--color-bgColor)'
                    strokeWidth={4}
                  />
                  <polyline vectorEffect='non-scaling-stroke' points={coords(path)} />
                </>
              )}
              {(path.length === 1
                ? [path[0]!]
                : dist(path[0]!, path.at(-1)!) < 0.001
                  ? []
                  : [path[0]!, path.at(-1)!]
              ).map((p, j) => (
                <circle
                  key={j}
                  vectorEffect='non-scaling-stroke'
                  cx={p.x}
                  cy={-p.y}
                  r={(path.length === 1 ? 5 : 3.5) * unit}
                  fill='var(--color-bgColor)'
                />
              ))}
            </g>
          ),
      )}
      {!compare &&
        [...previousMarks].map(([key, p]) => {
          const to = landmarks.get(key);
          if (!to || dist(p, to) < unit) return null;
          return (
            <g key={key} data-draft-shift={key} stroke='var(--color-textColor)'>
              <path
                d={'M' + coords([p, to])}
                vectorEffect='non-scaling-stroke'
                strokeDasharray='2 2'
              />
              <circle
                cx={p.x}
                cy={-p.y}
                r={2.2 * unit}
                fill='var(--color-bgColor)'
                vectorEffect='non-scaling-stroke'
              />
            </g>
          );
        })}
      {!compare &&
        [...landmarks].map(([key, p]) => (
          <circle
            key={key}
            data-draft-mark={key}
            cx={p.x}
            cy={-p.y}
            r={3.5 * unit}
            stroke='var(--color-bgColor)'
            fill='var(--color-highlightColor)'
            vectorEffect='non-scaling-stroke'
          />
        ))}
    </svg>
  );
}

export function DraftReview(props: Props) {
  const {
    active,
    original,
    originalChange,
    originalRepair,
    initialSeam,
    history,
    snapshot,
    name,
    navigate,
    renderSeam,
  } = props;
  const [detail, zoom] = useState(false);
  const [compare, showOriginal] = useState(false);
  const { seams, tolerance } = snapshot.review;
  const fixture = snapshot.plan.candidate;
  const ok = seams.filter((s) => seamWithinTolerance(s, tolerance));
  const issues = seams.filter((s) => !ok.includes(s));
  const first =
    seams.find((s) => s.id === (originalRepair?.seamId ?? initialSeam.id)) ??
    seams.find((s) => s.sides.some((chain) => chain.some((run) => run.pieceId === active))) ??
    seams[0]!;
  const groups = new Map<string, Edit[]>([
    [
      active,
      [{ seam: first, label: props.editedPoint ? 'Point' : 'Contour', value: originalChange }],
    ],
  ]);
  if (originalRepair)
    groups.get(active)!.push({
      seam: first,
      label: 'Notch ' + (originalRepair.index + 1),
      value:
        'Moved ' +
        mm(Math.abs(originalRepair.delta)) +
        (originalRepair.delta < 0 ? ' toward start' : ' toward end'),
      repair: originalRepair,
    });
  for (const { step, delta, seamId } of history) {
    const seam = seams.find((s) => s.id === seamId);
    if (!seam) continue;
    const id = step.pieceId;
    const repair = 'repair' in step ? step.repair : undefined;
    const label = repair
      ? seam.name + ' · Notch ' + (repair.index + 1)
      : /^[LR] armhole \d+$/i.test(seam.name) && /sleeve$/i.test(name(id))
        ? 'Sleeve cap'
        : seam.name;
    const entries = groups.get(id) ?? [];
    const value = repair
      ? 'Moved ' + mm(Math.abs(delta)) + (delta < 0 ? ' toward start' : ' toward end')
      : (delta < 0 ? 'Shortened ' : 'Extended ') + mm(Math.abs(delta));
    entries.push({ seam, label, value, repair });
    groups.set(id, entries);
  }
  for (const id of groups.keys()) if (!snapshot.review.changedIds.has(id)) groups.delete(id);
  for (const id of snapshot.review.changedIds) {
    if (!groups.has(id))
      groups.set(id, [
        {
          seam: seams.find((s) => s.sides.flat().some((p) => p.pieceId === id)),
          label: snapshot.review.marked.has(id) ? 'Mark changed' : 'Linked contour',
          value: 'Updated',
        },
      ]);
  }
  return (
    <>
      <div className='draft-view-tools'>
        <Button
          type='button'
          variant='surface'
          aria-pressed={compare}
          onClick={() => showOriginal(true)}
        >
          Before
        </Button>
        <Button
          type='button'
          variant='surface'
          aria-pressed={!compare}
          onClick={() => showOriginal(false)}
        >
          Draft
        </Button>
        <Button
          type='button'
          variant='surface'
          aria-label='Zoom to changes'
          aria-pressed={detail}
          onClick={() => zoom(!detail)}
        >
          {detail ? 'Fit pieces' : 'Zoom to edit'}
        </Button>
      </div>
      <div className='draft-pieces' data-piece-count={groups.size}>
        {[...groups].map(([id, edits]) => {
          const title = name(id);
          return (
            <div key={id} data-draft-piece={id}>
              {edits.map(({ seam, label, value }, i) => (
                <Button
                  variant='surface'
                  key={i}
                  type='button'
                  aria-label={
                    title + ' · ' + label + ' · ' + value + (seam ? ' · ' + seam.name : '')
                  }
                  disabled={!seam}
                  onClick={() => seam && navigate(seam.id, id)}
                >
                  {i === 0 && (
                    <>
                      <span>{title}</span>
                      <DraftShape
                        original={original}
                        fixture={fixture}
                        id={id}
                        edits={edits}
                        compare={compare}
                        detail={detail}
                        editedPoint={id === active ? props.editedPoint : undefined}
                      />
                    </>
                  )}
                  <span className='text-labelColor'>{label}</span>
                  <span className={compare ? 'text-labelColor' : 'text-highlightColor'}>
                    {compare ? 'Before edit' : value}
                  </span>
                </Button>
              ))}
            </div>
          );
        })}
      </div>
      <div className='draft-seams'>
        <ReviewNotes review={snapshot.review} />
        {issues.length > 0 && (
          <div className='flex items-center justify-between border-t border-borderColor px-1 py-stack'>
            <span>
              Check {issues.length} {issues.length === 1 ? 'seam' : 'seams'}
            </span>
            <span className='text-labelColor'>
              Tolerance ±{tolerance.limit} {tolerance.unit}
            </span>
          </div>
        )}
        {issues.map(renderSeam)}
        {ok.length > 0 && (
          <details
            onToggle={({ currentTarget }) => {
              if (currentTarget.open) currentTarget.scrollIntoView({ block: 'nearest' });
            }}
          >
            <summary className='pair-line draft-check cursor-pointer'>
              <span className='flex items-center gap-2 text-success'>
                <CheckIcon /> {ok.length} of {seams.length} {seams.length === 1 ? 'seam' : 'seams'}{' '}
                within tolerance
              </span>
              <span className='flex items-center gap-2 whitespace-nowrap text-labelColor'>
                ±{tolerance.limit} {tolerance.unit} <ChevronDownIcon />
              </span>
            </summary>
            {ok.map(renderSeam)}
          </details>
        )}
      </div>
    </>
  );
}

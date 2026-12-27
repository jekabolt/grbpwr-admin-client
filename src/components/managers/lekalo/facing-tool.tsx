import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Select, Button, Input } from 'ui';
import { bboxOf, pathOf, project } from 'lib/grade-map/geom';
import { hitTestAddPoint, pointOnAddPointSpan, type CanvasBoundary } from './add-point-tool';
import {
  facingSourceEdges,
  planFacingGeometry,
  type FacingDraftGeometry,
  type FacingGeometry,
} from './facing-geometry';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { boundaryReferencePath, referenceKey } from './point-line-binding';
import { shirtStitchingContour } from './sewing';

type Draft = {
  pieceId: string;
  edgeKey: string;
  width: string;
  allowance: string;
  trimStart: string;
  trimEnd: string;
  side: FacingDraftGeometry['side'];
};

type FacingSide = { pieceId: string; points: readonly ShirtPoint[] };

type CreatedFacing = {
  pieceId: string;
  facingId: string;
  source: readonly ShirtPoint[];
  sourceLength: number;
};

const mm = (value: number) => value.toLocaleString('en', { maximumFractionDigits: 2 }) + ' mm';
const svgPoints = (points: readonly ShirtPoint[]) =>
  points.map(({ x, y }) => x + ',' + -y).join(' ');
const fieldClass = 'max-w-full focus-visible:[outline:2px_solid_var(--color-highlightColor)]!';

function FacingEdgeOverlay({ points, unit }: { points: readonly ShirtPoint[]; unit: number }) {
  return (
    <g pointerEvents='none' aria-hidden data-facing-matching-edge=''>
      <polyline
        points={svgPoints(points)}
        fill='none'
        stroke='var(--color-highlightColor)'
        strokeWidth={2.5}
        vectorEffect='non-scaling-stroke'
      />
      {[points[0], points.at(-1)].map(
        (point, index) =>
          point && (
            <circle
              key={index}
              cx={point.x}
              cy={-point.y}
              r={3 * unit}
              fill='var(--color-bgColor)'
              stroke='var(--color-highlightColor)'
              strokeWidth={1.5}
              vectorEffect='non-scaling-stroke'
            />
          ),
      )}
    </g>
  );
}

export function useFacingTool({
  fixture,
  pieceLabels,
  boundaries,
  onFocusPiece,
  onFocusPair,
  onCreate,
  onClose,
}: {
  fixture: ShirtFixture;
  pieceLabels: ReadonlyMap<string, string>;
  boundaries: (element: SVGGElement) => readonly CanvasBoundary[];
  onFocusPiece: (id: string) => void;
  onFocusPair: (sides: readonly [FacingSide, FacingSide]) => boolean;
  onCreate: (source: string, geometry: FacingGeometry) => string;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [created, setCreated] = useState<CreatedFacing>();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const pieceControl = useRef<HTMLSelectElement>(null);
  const edgeControl = useRef<HTMLSelectElement>(null);
  const compareControl = useRef<HTMLButtonElement>(null);
  const focusedResult = useRef<string>(null);
  const pieceId = draft?.pieceId;
  const edges = useMemo(
    () => (pieceId ? facingSourceEdges(fixture, pieceId) : []),
    [fixture, pieceId],
  );
  const edge = edges.find(({ reference }) => referenceKey(reference) === draft?.edgeKey);

  const proposal = useMemo(() => {
    if (
      !draft ||
      !edge ||
      [draft.width, draft.allowance, draft.trimStart, draft.trimEnd].some((value) => !value.trim())
    )
      return;
    try {
      return {
        geometry: planFacingGeometry(fixture, {
          pieceId: draft.pieceId,
          reference: edge.reference,
          widthMm: Number(draft.width),
          allowanceMm: Number(draft.allowance),
          trimStartMm: Number(draft.trimStart),
          trimEndMm: Number(draft.trimEnd),
          side: draft.side,
        }),
      };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [fixture, draft, edge]);

  const createdEdge =
    created && shirtStitchingContour(fixture, created.facingId)?.slice(0, created.source.length);
  const createdLength = createdEdge && pathOf(createdEdge, false)?.total;
  const comparison =
    created && createdEdge
      ? ([
          { pieceId: created.pieceId, points: created.source },
          { pieceId: created.facingId, points: createdEdge },
        ] as const)
      : undefined;
  const canCompare = createdLength !== undefined && comparison !== undefined;
  useEffect(() => {
    if (!created || !comparison || !canCompare || focusedResult.current === created.facingId)
      return;
    if (!onFocusPair(comparison)) return;
    focusedResult.current = created.facingId;
    compareControl.current?.focus({ preventScroll: true });
  }, [created, comparison, canCompare, onFocusPair]);

  function begin(id?: string) {
    const source = id ?? fixture.pieces[0]?.pieceId;
    if (!source) return;
    setError('');
    setCreated(undefined);
    setPicking(false);
    setDraft({
      pieceId: source,
      edgeKey: '',
      width: '30',
      allowance: '8',
      trimStart: '0',
      trimEnd: '0',
      side: 'inside',
    });
  }

  function cancel() {
    setDraft(undefined);
    setCreated(undefined);
    setError('');
    setPicking(false);
  }

  function close() {
    cancel();
    onClose();
  }

  function change(values: Partial<Draft>) {
    setError('');
    setDraft((current) => current && { ...current, ...values });
  }

  function chooseEdge(key: string) {
    change({ edgeKey: key, trimStart: '0', trimEnd: '0' });
    setPicking(false);
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !draft ||
      !picking ||
      event.button !== 0 ||
      event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      !(event.target instanceof Element) ||
      !event.target.closest('svg[data-sheet-viewport]')
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    const role = edges[0]?.reference.role;
    const candidate = hitTestAddPoint(event, fixture, [], {
      pieceId: draft.pieceId,
      midpoints: false,
      contours: (target) =>
        boundaries(target).filter((boundary) => (boundary.sourceRole ?? boundary.role) === role),
    })?.hit;
    if (!candidate) {
      setError('Click an edge on the sewing line or choose it from the list.');
      return true;
    }
    const point = pointOnAddPointSpan(candidate);
    let bestKey = '';
    let closest = Infinity;
    for (const { reference } of edges) {
      const row = boundaryReferencePath(fixture, draft.pieceId, reference);
      const path = row && pathOf(row.points, false);
      if (!path) continue;
      const gap = project(path, point).d;
      if (gap >= closest) continue;
      closest = gap;
      bestKey = referenceKey(reference);
    }
    if (closest <= 0.1) chooseEdge(bestKey);
    else setError('Choose this piece’s sewing edge from the list.');
    return true;
  }

  function apply() {
    if (!draft || !proposal?.geometry) return;
    try {
      const facingId = onCreate(draft.pieceId, proposal.geometry);
      setCreated({
        pieceId: draft.pieceId,
        facingId,
        source: proposal.geometry.source,
        sourceLength: proposal.geometry.sourceLengthMm,
      });
      setDraft(undefined);
      setPicking(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const onEscape = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  function measure(
    source: number,
    facing: number,
    sourcePoints: readonly ShirtPoint[],
    facingPoints: readonly ShirtPoint[],
  ) {
    const { minX, minY, maxX, maxY } = bboxOf([...sourcePoints, ...facingPoints]);
    const padding = Math.max(maxX - minX, maxY - minY) * 0.06;
    const viewBox = [
      minX - padding,
      -maxY - padding,
      maxX - minX + padding * 2,
      maxY - minY + padding * 2,
    ].join(' ');
    return (
      <p
        className='flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums'
        data-facing-lengths=''
        data-source-mm={source}
        data-facing-mm={facing}
      >
        {(
          [
            { label: 'Source', length: source, points: sourcePoints },
            { label: 'Facing', length: facing, points: facingPoints },
          ] as const
        ).map(({ label, length, points }) => (
          <span key={label} className='inline-flex items-center gap-1 whitespace-nowrap'>
            <svg
              aria-hidden='true'
              className='h-4 w-10 shrink-0 text-highlightColor'
              viewBox={viewBox}
              data-facing-match-sample={label.toLowerCase()}
            >
              <polyline
                points={svgPoints(points)}
                fill='none'
                stroke='currentColor'
                strokeWidth={1.5}
                strokeDasharray={label === 'Facing' ? '3 2' : undefined}
                vectorEffect='non-scaling-stroke'
              />
            </svg>
            {label} {mm(length)}
          </span>
        ))}
        <span>Difference {mm(Math.abs(source - facing))}</span>
      </p>
    );
  }
  const proposalError = error || proposal?.error;
  const controls = draft ? (
    <form
      aria-label='Facing from edge'
      className='ui-command-strip mx-auto flex min-h-0 w-full max-w-[48rem] min-w-0 flex-col text-control'
      onKeyDown={onEscape}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      <div className='grid min-h-0 gap-2 overflow-y-auto overscroll-contain p-2'>
        <div className='flex items-center justify-between gap-2'>
          <strong className='text-control'>Facing from edge</strong>
          {edge && <span className='text-labelColor'>{mm(edge.lengthMm)}</span>}
        </div>
        <div
          className={
            edge
              ? 'grid grid-cols-2 items-end gap-2 @min-[40rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_7rem_7rem]'
              : 'grid grid-cols-2 items-end gap-2'
          }
        >
          <label className='grid min-w-0 gap-1'>
            Pattern piece
            <Select
              native
              ref={pieceControl}
              className={fieldClass}
              value={draft.pieceId}
              onChange={(event) => {
                const id = event.currentTarget.value;
                change({ pieceId: id, edgeKey: '', trimStart: '0', trimEnd: '0' });
                setPicking(false);
                onFocusPiece(id);
              }}
            >
              {fixture.pieces.map(({ pieceId }) => (
                <option key={pieceId} value={pieceId}>
                  {pieceLabels.get(pieceId) ?? pieceId}
                </option>
              ))}
            </Select>
          </label>
          {edges.length ? (
            <label className='grid min-w-0 gap-1'>
              Source edge
              <Select
                native
                ref={edgeControl}
                className={fieldClass}
                value={draft.edgeKey}
                onChange={(event) => chooseEdge(event.currentTarget.value)}
              >
                <option value=''>Choose an edge</option>
                {edges.map(({ reference, order, axis, lengthMm, curved, seamName }) => {
                  const edgeName =
                    (reference.role === 'sewing-boundary' ? 'Sewing edge ' : 'Edge ') + order;
                  const description = seamName
                    ? [seamName, edgeName, mm(lengthMm)]
                    : [edgeName, curved ? 'Curved' : axis, mm(lengthMm)];
                  return (
                    <option key={referenceKey(reference)} value={referenceKey(reference)}>
                      {description.join(' · ')}
                    </option>
                  );
                })}
              </Select>
            </label>
          ) : (
            <p role='alert' className='self-center text-control'>
              Verify this piece’s sewing contour or choose another piece.
            </p>
          )}
          {edge && (
            <>
              <label className='grid min-w-0 gap-1'>
                Width (mm)
                <Input
                  className={fieldClass}
                  type='number'
                  min='1'
                  max='200'
                  step='any'
                  value={draft.width}
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    change({ width: event.currentTarget.value })
                  }
                />
              </label>
              <label className='grid min-w-0 gap-1'>
                Allowance (mm)
                <Input
                  className={fieldClass}
                  type='number'
                  min='0'
                  max='50'
                  step='any'
                  value={draft.allowance}
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    change({ allowance: event.currentTarget.value })
                  }
                />
              </label>
            </>
          )}
        </div>
        {edges.length > 0 && (
          <div className='flex flex-wrap items-start gap-1'>
            <Button
              type='button'
              size='xs'
              variant={picking ? 'main' : 'secondary'}
              className='min-h-8'
              aria-pressed={picking}
              onClick={() => {
                setError('');
                setPicking((active) => !active);
              }}
            >
              {picking ? 'Pick on canvas…' : 'Pick on canvas'}
            </Button>
            {edge && (
              <>
                <Button
                  type='button'
                  size='xs'
                  variant={draft.side === 'outside' ? 'main' : 'secondary'}
                  className='min-h-8'
                  aria-pressed={draft.side === 'outside'}
                  onClick={() => change({ side: draft.side === 'inside' ? 'outside' : 'inside' })}
                >
                  Flip side
                </Button>
                <details className='min-w-0'>
                  <summary className='cursor-pointer py-1 text-control uppercase'>
                    Trim ends
                  </summary>
                  <div className='grid grid-cols-2 gap-1.5 pb-1'>
                    <label className='grid min-w-0 gap-1'>
                      From start (mm)
                      <Input
                        className={fieldClass}
                        type='number'
                        min='0'
                        step='any'
                        value={draft.trimStart}
                        onChange={(event: ChangeEvent<HTMLInputElement>) =>
                          change({ trimStart: event.currentTarget.value })
                        }
                      />
                    </label>
                    <label className='grid min-w-0 gap-1'>
                      From end (mm)
                      <Input
                        className={fieldClass}
                        type='number'
                        min='0'
                        step='any'
                        value={draft.trimEnd}
                        onChange={(event: ChangeEvent<HTMLInputElement>) =>
                          change({ trimEnd: event.currentTarget.value })
                        }
                      />
                    </label>
                  </div>
                </details>
              </>
            )}
          </div>
        )}
        {proposalError && (
          <p role='alert' className='text-error'>
            {proposalError}
          </p>
        )}
      </div>
      <div className='flex shrink-0 flex-wrap items-center gap-1 border-t border-hairline px-2 py-1'>
        {proposal?.geometry &&
          measure(
            proposal.geometry.sourceLengthMm,
            proposal.geometry.matchingLengthMm,
            proposal.geometry.source,
            proposal.geometry.sewing.slice(0, proposal.geometry.source.length),
          )}
        <div className='ml-auto flex gap-1'>
          <Button type='button' size='xs' variant='secondary' className='min-h-8' onClick={close}>
            Cancel
          </Button>
          <Button
            type='submit'
            size='xs'
            variant='main'
            className='min-h-8'
            disabled={!proposal?.geometry}
          >
            Create facing
          </Button>
        </div>
      </div>
    </form>
  ) : created && createdEdge && canCompare ? (
    <section
      aria-label='Facing seam match'
      className='flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5 text-micro'
      onKeyDown={onEscape}
    >
      <strong>Facing created</strong>
      {measure(created.sourceLength, createdLength!, created.source, createdEdge)}
      <div className='ml-auto flex flex-wrap gap-1.5'>
        <Button
          ref={compareControl}
          size='xs'
          variant='secondary'
          className='min-h-8 normal-case!'
          onClick={() => comparison && onFocusPair(comparison)}
        >
          Focus both edges
        </Button>
        <Button size='xs' variant='main' className='min-h-8 normal-case!' onClick={close}>
          Done
        </Button>
      </div>
    </section>
  ) : null;

  return {
    active: Boolean(draft || (created && canCompare)),
    drafting: Boolean(draft),
    picking,
    begin,
    cancel,
    close,
    pick,
    controls,
    focus: () => (edgeControl.current ?? pieceControl.current)?.focus({ preventScroll: true }),
    overlay: (id: string, unit: number) => {
      if (created && createdEdge && (id === created.pieceId || id === created.facingId))
        return (
          <FacingEdgeOverlay
            points={id === created.pieceId ? created.source : createdEdge}
            unit={unit}
          />
        );
      const geometry = proposal?.geometry;
      if (!draft || draft.pieceId !== id || !edge) return null;
      if (!geometry) {
        const points = boundaryReferencePath(fixture, id, edge.reference)?.points;
        return points ? <FacingEdgeOverlay points={points} unit={unit} /> : null;
      }
      return (
        <g pointerEvents='none' aria-hidden data-facing-preview=''>
          <polygon
            data-facing-cut=''
            points={svgPoints(geometry.cut)}
            fill='var(--color-highlightColor)'
            fillOpacity={0.06}
            stroke='var(--color-highlightColor)'
            strokeWidth={1.5}
            vectorEffect='non-scaling-stroke'
          />
          <polygon
            data-facing-sewing=''
            points={svgPoints(geometry.sewing)}
            fill='none'
            stroke='var(--color-textColor)'
            strokeWidth={1.2}
            strokeDasharray='5 4'
            vectorEffect='non-scaling-stroke'
          />
          <FacingEdgeOverlay points={geometry.source} unit={unit} />
        </g>
      );
    },
  };
}

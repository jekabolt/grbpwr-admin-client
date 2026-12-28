import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Select, Button, Input, ChevronDownIcon } from 'ui';
import { canvasPanelFooterClass } from './canvas-bottom-panel';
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
  const trimFields = useRef<HTMLDivElement>(null);
  const [trimOpen, setTrimOpen] = useState(false);
  useEffect(() => {
    if (trimOpen) trimFields.current?.scrollIntoView({ block: 'nearest' });
  }, [trimOpen]);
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
    setTrimOpen(false);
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
    setTrimOpen(false);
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
    compact = false,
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
        className='grid w-full min-w-0 grid-cols-2 grid-rows-[auto_auto] gap-x-2 py-2 tabular-nums'
        data-facing-lengths=''
        data-source-mm={source}
        data-facing-mm={facing}
      >
        {[
          { label: 'Source', length: source, points: sourcePoints },
          { label: 'Facing', length: facing, points: facingPoints },
        ].map(({ label, length, points }) => (
          <span
            key={label}
            className={
              compact
                ? 'row-span-2 flex min-w-0 flex-wrap items-center justify-center gap-x-2 [overflow-wrap:anywhere]'
                : 'row-span-2 grid min-w-0 grid-flow-col grid-rows-subgrid items-center justify-center gap-x-2 [overflow-wrap:anywhere]'
            }
          >
            <svg
              aria-hidden='true'
              className='row-span-2 h-6 w-5 text-highlightColor'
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
            <span className='text-labelColor'>{label}</span>
            <strong className='whitespace-nowrap font-semibold'>{mm(length)}</strong>
          </span>
        ))}
      </p>
    );
  }
  const geometry = proposal?.geometry;
  const difference = geometry && Math.abs(geometry.sourceLengthMm - geometry.matchingLengthMm);
  const proposalError = error || proposal?.error;
  const controls = draft ? (
    <form
      aria-label='Facing from edge'
      className='flex min-h-0 min-w-0 flex-col text-control'
      onKeyDown={onEscape}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      <div className='grid min-h-0 content-start gap-2 overflow-y-auto overscroll-contain px-2 py-1.5 md:px-3'>
        <div className='flex flex-wrap items-baseline justify-between gap-x-2 tabular-nums'>
          <strong>Facing from edge</strong>
          {difference !== undefined ? (
            <span>
              Difference <strong>{mm(difference)}</strong>
            </span>
          ) : (
            edge && <span className='text-labelColor'>{mm(edge.lengthMm)}</span>
          )}
        </div>
        {geometry &&
          measure(
            geometry.sourceLengthMm,
            geometry.matchingLengthMm,
            geometry.source,
            geometry.sewing.slice(0, geometry.source.length),
            true,
          )}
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
                setTrimOpen(false);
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
        {edge && trimOpen && (
          <div className='grid grid-cols-2 items-end gap-2 @min-[40rem]:max-w-sm' ref={trimFields}>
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
        )}
        {proposalError && (
          <p role='alert' className='text-error'>
            {proposalError}
          </p>
        )}
      </div>
      <footer className={canvasPanelFooterClass}>
        {edges.length > 0 && (
          <div className='flex w-full flex-wrap items-center gap-1.5 @min-[36rem]:w-auto @min-[36rem]:flex-[3] [&>button]:flex-1 @max-[36rem]:[&>button]:whitespace-nowrap @max-[36rem]:[&>button]:px-1'>
            <Button
              type='button'
              size='xs'
              variant={picking ? 'main' : 'secondary'}
              className='min-h-8'
              aria-label='Pick on canvas'
              aria-pressed={picking}
              onClick={() => {
                setError('');
                setPicking((active) => !active);
              }}
            >
              <span className='@min-[24rem]:hidden'>Pick edge</span>
              <span className='@max-[24rem]:hidden'>Pick on canvas</span>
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
                <Button
                  type='button'
                  size='xs'
                  variant={trimOpen ? 'main' : 'secondary'}
                  className='flex! min-h-8 items-center justify-center gap-1'
                  aria-expanded={trimOpen}
                  onClick={() => setTrimOpen(!trimOpen)}
                >
                  Trim ends
                  <ChevronDownIcon className={trimOpen ? 'size-3 rotate-180' : 'size-3'} />
                </Button>
              </>
            )}
          </div>
        )}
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
      </footer>
    </form>
  ) : created && createdEdge && canCompare ? (
    <section
      aria-label='Facing seam match'
      className='mx-auto flex w-full max-w-[48rem] flex-wrap items-center gap-2 p-2 text-control'
      onKeyDown={onEscape}
    >
      <div
        role='status'
        className='flex w-full flex-wrap items-baseline gap-x-1 gap-y-0.5 tabular-nums'
      >
        <strong>Facing created</strong>
        <span>
          <span aria-hidden className='text-labelColor'>
            /{' '}
          </span>
          Difference <strong>{mm(Math.abs(created.sourceLength - createdLength!))}</strong>
        </span>
      </div>
      {measure(created.sourceLength, createdLength!, created.source, createdEdge)}
      <div className='cad-panel-actions flex w-full flex-wrap gap-2'>
        <Button
          ref={compareControl}
          size='xs'
          variant='secondary'
          className='min-h-8'
          onClick={() => comparison && onFocusPair(comparison)}
        >
          Focus both edges
        </Button>
        <Button size='xs' variant='main' className='min-h-8' onClick={close}>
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

import { v4 as uuidv4 } from 'uuid';
import { canvasPanelFooterClass } from './canvas-bottom-panel';
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent,
} from 'react';
import { Select, Button, Input } from 'ui';
import { pathOf, project } from 'lib/grade-map/geom';
import { assertInternalGeometry } from './internal-drawing';
import { hitTestAddPoint, pointOnAddPointSpan, type CanvasBoundary } from './add-point-tool';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  canLinkPatternMark,
  canReferencePatternLine,
  markLabel,
  markPath,
  patternBindingDependsOn,
  patternBindingReference,
  patternMarkControls,
  toPieceFraction,
  type PatternMark,
} from './pattern-marks';
import {
  boundaryReferenceOptions,
  pointLineBindingSchema,
  referenceKey,
  resolvePointLineBinding,
  type PointLineReference,
  type ResolvedBinding,
} from './point-line-binding';

type Draft = {
  pieceId: string;
  markId?: string;
  index: number;
  reference?: PointLineReference;
  stationUnit: 'ratio' | 'mm';
  station: string;
  offset: string;
  side: number;
  translate: boolean;
  fromEnd?: true;
};

type ReferenceOption = {
  key: string;
  label: string;
  reference: PointLineReference;
};

const mm = (value: number) => value.toLocaleString('en', { maximumFractionDigits: 2 }) + ' mm';

function createDraft(
  pieceId: string,
  mark?: PatternMark,
  index = mark?.pointBindings?.[0]?.index ?? 0,
): Draft {
  const binding = mark?.pointBindings?.find(({ index: vertex }) => vertex === index);
  return {
    pieceId,
    markId: mark?.id,
    index,
    reference: binding?.reference,
    stationUnit: binding?.station.unit ?? 'ratio',
    station: binding
      ? String(binding.station.value * (binding.station.unit === 'ratio' ? 100 : 1))
      : '50',
    offset: binding ? String(Math.abs(binding.offsetMm)) : '25',
    side: binding && binding.offsetMm < 0 ? -1 : 1,
    translate: Boolean(binding?.translate),
    fromEnd: binding?.fromEnd,
  };
}

function labelForMark(mark: PatternMark, index: number) {
  const name = mark.text || markLabel(mark, []);
  const kind = mark.guideline
    ? 'Guideline'
    : mark.mode === 'drill'
      ? 'Point'
      : mark.mode[0]!.toUpperCase() + mark.mode.slice(1);
  return name ? name + ' · ' + (index + 1) : kind + ' ' + (index + 1);
}

export function BindingOverlay({
  geometry,
  unit,
  preview,
  markId,
}: {
  geometry: ResolvedBinding;
  unit: number;
  preview?: boolean;
  markId?: string;
}) {
  const { base, target, source } = geometry;
  return (
    <g
      pointerEvents='none'
      aria-hidden
      data-point-binding={markId ?? 'preview'}
      data-binding-station-mm={geometry.stationMm}
    >
      <polyline
        data-binding-source=''
        points={source.map(({ x, y }) => x + ',' + -y).join(' ')}
        fill='none'
        stroke='#185596'
        strokeOpacity={preview ? 0.6 : 0.35}
        strokeWidth={3}
        vectorEffect='non-scaling-stroke'
      />
      <line
        data-binding-offset=''
        x1={base.x}
        y1={-base.y}
        x2={target.x}
        y2={-target.y}
        stroke='#185596'
        strokeWidth={1.6}
        strokeDasharray='4 3'
        vectorEffect='non-scaling-stroke'
      />
      <circle
        cx={base.x}
        cy={-base.y}
        r={2.8 * unit}
        stroke='#185596'
        fill='var(--color-bgColor)'
        vectorEffect='non-scaling-stroke'
      />
      <circle
        cx={target.x}
        cy={-target.y}
        r={3.8 * unit}
        stroke='#185596'
        fill={preview ? 'var(--color-bgColor)' : '#185596'}
        vectorEffect='non-scaling-stroke'
      />
    </g>
  );
}

export function usePointBindingTool({
  fixture,
  marks,
  pieceLabels,
  boundaries,
  onFocusPiece,
  onCommit,
  onClose,
}: {
  fixture: ShirtFixture;
  marks: readonly PatternMark[];
  pieceLabels: ReadonlyMap<string, string>;
  boundaries: (element: SVGGElement) => readonly CanvasBoundary[];
  onFocusPiece: (id: string) => void;
  onCommit: (mark: PatternMark) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState('');
  const [pickOnCanvas, setPickOnCanvas] = useState(false);
  const pieceInput = useRef<HTMLSelectElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  const piece = draft && fixture.pieces.find(({ pieceId }) => pieceId === draft.pieceId);
  const targets = useMemo(
    () =>
      piece
        ? marks
            .filter((mark) => mark.pieceId === piece.pieceId && canLinkPatternMark(mark))
            .filter(({ points }) => points.length)
        : [],
    [piece, marks],
  );
  const mark = targets.find(({ id }) => id === draft?.markId);
  const edges = useMemo(
    () => (piece ? boundaryReferenceOptions(fixture, piece.pieceId) : []),
    [fixture, piece],
  );
  const referenceOptions: ReferenceOption[] = edges.map(({ reference, order, axis, lengthMm }) => ({
    reference,
    key: referenceKey(reference),
    label:
      (reference.role === 'cut-boundary' ? 'Cut edge ' : 'Sewing edge ') +
      order +
      ' · ' +
      axis +
      ' · ' +
      mm(lengthMm),
  }));
  for (const [index, line] of targets.entries()) {
    if (
      !canReferencePatternLine(line) ||
      (mark && patternBindingDependsOn(marks, line.id, mark.id))
    )
      continue;
    const reference = { kind: 'mark' as const, markId: line.id };
    referenceOptions.push({
      reference,
      key: referenceKey(reference),
      label: labelForMark(line, index),
    });
  }
  const knownReference = draft?.reference && referenceKey(draft.reference);
  const missingFromList =
    knownReference && !referenceOptions.some(({ key }) => key === knownReference);
  const source =
    draft?.reference && piece && patternBindingReference(fixture, piece.pieceId, draft.reference);
  const binding =
    draft?.reference && draft.station.trim() && draft.offset.trim()
      ? pointLineBindingSchema.safeParse({
          index: draft.index,
          reference: draft.reference,
          station: {
            unit: draft.stationUnit,
            value: Number(draft.station) / (draft.stationUnit === 'ratio' ? 100 : 1),
          },
          offsetMm: Number(draft.offset) * draft.side,
          translate: draft.translate ? true : undefined,
          fromEnd: draft.fromEnd,
        })
      : undefined;
  const geometry = binding?.success ? resolvePointLineBinding(source, binding.data) : undefined;
  const prior = mark?.pointBindings?.find(({ index }) => index === draft?.index);
  let candidate: PatternMark | undefined;
  let candidatePath: readonly ShirtPoint[] = [];
  let validationError = '';
  if (draft && piece && geometry && binding?.success) {
    const rule = binding.data;
    const retained = !rule.translate
      ? mark?.pointBindings?.filter(({ index, translate }) => index !== rule.index && !translate) ??
        []
      : [];
    candidate = mark
      ? {
          ...mark,
          points: patternMarkControls(fixture, mark).points.map((point) =>
            toPieceFraction(piece, point),
          ),
          pointBindings: [...retained, rule],
        }
      : {
          id: '',
          pieceId: piece.pieceId,
          mode: 'drill',
          placementKind: 'landmark',
          points: [toPieceFraction(piece, geometry.target)],
          pointBindings: [rule],
        };
    try {
      if (
        rule.reference.kind === 'mark' &&
        mark &&
        patternBindingDependsOn(marks, rule.reference.markId, mark.id)
      )
        throw new Error('Choose a reference line that does not depend on this point.');
      candidatePath = markPath(fixture, candidate);
      assertInternalGeometry(
        fixture,
        candidate.mode === 'drill' ? { ...candidate, beginsOnEdge: true } : candidate,
        candidatePath,
      );
    } catch (reason) {
      validationError =
        reason instanceof Error && !reason.message.includes('inside the pattern piece')
          ? reason.message
          : candidate.mode === 'drill'
            ? 'Keep the linked point inside the pattern piece.'
            : 'Keep the linked shape inside the pattern piece.';
    }
  }
  const note =
    draft?.reference &&
    (!source
      ? 'The reference line is unavailable. Choose a new line or unlink this point.'
      : !binding?.success
        ? 'Enter a valid station and an offset from 0 to 1,000 mm.'
        : !geometry
          ? 'The station is beyond the reference line. Choose a shorter distance.'
          : validationError);

  const feedback = error || note;
  const hasPreview = Boolean(geometry);
  useLayoutEffect(() => {
    const panel = fields.current;
    const active = document.activeElement;
    if (!panel || !(active instanceof HTMLElement) || !panel.contains(active)) return;
    const visible = panel.getBoundingClientRect();
    const focused = active.getBoundingClientRect();
    const focusClearance = 6;
    if (focused.bottom > visible.bottom - focusClearance)
      panel.scrollTop += focused.bottom - visible.bottom + focusClearance;
    else if (focused.top < visible.top + focusClearance)
      panel.scrollTop -= visible.top + focusClearance - focused.top;
  }, [feedback, hasPreview]);

  function begin(pieceId?: string, selected?: PatternMark) {
    const next = pieceId ?? fixture.pieces[0]?.pieceId;
    setError('');
    setPickOnCanvas(false);
    setDraft(
      next
        ? createDraft(next, selected && canLinkPatternMark(selected) ? selected : undefined)
        : undefined,
    );
  }

  function cancel() {
    setDraft(undefined);
    setError('');
    setPickOnCanvas(false);
  }

  function change(values: Partial<Draft>) {
    setError('');
    setDraft((current) => current && { ...current, ...values });
  }

  function chooseReference(reference?: PointLineReference, ratio?: number) {
    const row =
      reference && piece ? patternBindingReference(fixture, piece.pieceId, reference) : undefined;
    change({
      reference,
      side: row?.insideSign ?? 1,
      ...(ratio === undefined
        ? {}
        : {
            stationUnit: 'ratio',
            station: ((draft?.fromEnd ? 1 - ratio : ratio) * 100).toFixed(2),
          }),
    });
    setPickOnCanvas(false);
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !draft ||
      !pickOnCanvas ||
      event.button !== 0 ||
      !piece ||
      event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey
    )
      return false;
    if (!(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]'))
      return false;
    event.preventDefault();
    event.stopPropagation();
    const allowedMarks = targets.filter(
      (line) =>
        canReferencePatternLine(line) &&
        (!mark || !patternBindingDependsOn(marks, line.id, mark.id)),
    );
    const hit = hitTestAddPoint(event, fixture, allowedMarks, {
      contours: boundaries,
      pieceId: piece.pieceId,
      allowMark: canReferencePatternLine,
      midpoints: false,
    })?.hit;
    if (!hit) {
      setError('Pick an edge or line on this piece.');
      return true;
    }
    const at = pointOnAddPointSpan(hit);
    const candidates = hit.mark
      ? [{ kind: 'mark' as const, markId: hit.mark.id }]
      : edges
          .filter(
            ({ reference }) => reference.role === (hit.boundary?.sourceRole ?? hit.boundary?.role),
          )
          .map(({ reference }) => reference);
    let best: { reference: PointLineReference; gap: number; ratio: number } | undefined;
    for (const reference of candidates) {
      const row = patternBindingReference(fixture, piece.pieceId, reference);
      const path = row && pathOf(row.points, false);
      if (!path) continue;
      const station = project(path, at);
      if (!best || station.d < best.gap)
        best = { reference, gap: station.d, ratio: station.s / path.total };
    }
    if (!best || best.gap > 0.2)
      setError('Choose an editable reference line or select one from the list.');
    else chooseReference(best.reference, best.ratio);
    return true;
  }

  function save() {
    if (!candidate || validationError) return;
    try {
      onCommit(candidate.id ? candidate : { ...candidate, id: uuidv4() });
      cancel();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function unlink() {
    if (!mark || !piece || !prior) return;
    try {
      const points = patternMarkControls(fixture, mark).points.map((point) =>
        toPieceFraction(piece, point),
      );
      const pointBindings = mark.pointBindings?.filter(({ index }) => index !== prior.index);
      onCommit({
        ...mark,
        points,
        pointBindings: pointBindings?.length ? pointBindings : undefined,
      });
      cancel();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const field = 'max-w-full';
  const originalPoint = mark && patternMarkControls(fixture, mark).points[draft?.index ?? 0];
  const controls = draft && (
    <form
      aria-label='Link point'
      className='pointer-events-auto flex min-h-0 w-full min-w-0 flex-col bg-bgColor text-control'
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        cancel();
        onClose();
      }}
    >
      <div
        ref={fields}
        className='grid min-h-0 items-end gap-x-3 gap-y-2 overflow-y-auto overscroll-contain p-2 md:px-3 @min-[36rem]:grid-cols-2'
      >
        <strong className='col-span-full'>Link point</strong>
        <div className='grid grid-cols-2 items-end gap-2'>
          <label className='grid min-w-0 gap-1'>
            Pattern piece
            <Select
              native
              ref={pieceInput}
              className={field}
              value={draft.pieceId}
              onChange={(event) => {
                const id = event.currentTarget.value;
                begin(id);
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
          <label className='grid min-w-0 gap-1'>
            Target
            <Select
              native
              className={field}
              value={draft.markId ?? ''}
              onChange={(event) =>
                begin(
                  draft.pieceId,
                  targets.find(({ id }) => id === event.currentTarget.value),
                )
              }
            >
              <option value=''>New landmark</option>
              {targets.map((target, index) => (
                <option key={target.id} value={target.id}>
                  {labelForMark(target, index)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        {mark && mark.points.length > 1 && (
          <div className='grid grid-cols-2 items-end gap-2'>
            <label className='grid min-w-0 gap-1'>
              Control point
              <Select
                native
                className={field}
                value={draft.index}
                onChange={(event) => {
                  const index = Number(event.currentTarget.value);
                  const next = createDraft(draft.pieceId, mark, index);
                  change({
                    ...next,
                    reference: next.reference ?? draft.reference,
                    side: next.reference ? next.side : draft.side,
                  });
                }}
              >
                {mark.points.map((_, index) => (
                  <option key={index} value={index}>
                    Point {index + 1}
                  </option>
                ))}
              </Select>
            </label>
            <label className='grid min-w-0 gap-1'>
              Move
              <Select
                native
                className={field}
                value={draft.translate ? 'shape' : 'point'}
                onChange={(event) => change({ translate: event.currentTarget.value === 'shape' })}
              >
                <option value='point'>This point</option>
                <option value='shape'>Whole shape</option>
              </Select>
            </label>
          </div>
        )}
        <div className='grid gap-1'>
          <label className='grid min-w-0 gap-1'>
            Reference line
            <Select
              native
              className={field}
              value={knownReference ?? ''}
              onChange={(event) =>
                chooseReference(
                  referenceOptions.find(({ key }) => key === event.currentTarget.value)?.reference,
                )
              }
            >
              <option value=''>Choose a contour or line</option>
              {missingFromList && (
                <option value={knownReference}>
                  {source ? 'Saved reference span' : 'Unavailable reference'}
                </option>
              )}
              {referenceOptions.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
          <Button
            type='button'
            size='xs'
            variant={pickOnCanvas ? 'main' : 'underline'}
            className='min-h-7 justify-self-start'
            aria-pressed={pickOnCanvas}
            onClick={() => {
              setError('');
              setPickOnCanvas((active) => !active);
            }}
          >
            {pickOnCanvas ? 'Pick a reference line' : 'Pick line on pattern'}
          </Button>
        </div>
        <div className='grid grid-cols-2 items-end gap-2'>
          <label className='grid min-w-0 gap-1'>
            Along reference
            <Select
              native
              className={field}
              value={draft.stationUnit}
              onChange={(event) => {
                const unit = event.currentTarget.value as Draft['stationUnit'];
                const length = source && pathOf(source.points, false)?.total;
                const value = Number(draft.station);
                change({
                  stationUnit: unit,
                  station: String(
                    length && Number.isFinite(value)
                      ? Number(
                          (unit === 'mm' ? (value * length) / 100 : (value * 100) / length).toFixed(
                            4,
                          ),
                        )
                      : unit === 'mm'
                        ? 25
                        : 50,
                  ),
                });
              }}
            >
              <option value='ratio'>{draft.fromEnd ? 'From end (%)' : 'Along line (%)'}</option>
              <option value='mm'>{draft.fromEnd ? 'From end (mm)' : 'From start (mm)'}</option>
            </Select>
          </label>
          <label className='grid min-w-0 gap-1'>
            {draft.stationUnit === 'ratio' ? 'Position (%)' : 'Distance (mm)'}
            <Input
              className={field}
              type='number'
              min='0'
              max={draft.stationUnit === 'ratio' ? 100 : 10000}
              step='any'
              value={draft.station}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                change({ station: event.currentTarget.value })
              }
            />
          </label>
        </div>
        <div className='flex flex-wrap items-end gap-1.5'>
          <label className='grid min-w-0 gap-1'>
            Offset (mm)
            <Input
              className={field + ' w-20'}
              type='number'
              min='0'
              max='1000'
              step='any'
              value={draft.offset}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                change({ offset: event.currentTarget.value })
              }
            />
          </label>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className='min-h-8'
            disabled={!draft.reference}
            onClick={() => change({ side: -draft.side })}
          >
            Flip side
          </Button>
        </div>
        {draft.translate && mark?.pointBindings?.some(({ index }) => index !== draft.index) && (
          <p className='col-span-full'>Moving the whole shape replaces its other point links.</p>
        )}
        <div className='col-span-full'>
          {feedback && (
            <p className='pb-1' role='alert'>
              {feedback}
            </p>
          )}
          {geometry && (
            <p className='tabular-nums @min-[36rem]:mr-auto'>
              At {mm(geometry.stationMm)} of {mm(geometry.lengthMm)} · Offset{' '}
              {mm(Math.abs(Number(draft.offset)))}
            </p>
          )}
        </div>
      </div>
      <footer className={canvasPanelFooterClass}>
        {prior && (
          <Button
            type='button'
            size='xs'
            variant='underline'
            className='min-h-8 mr-auto'
            onClick={unlink}
          >
            Unlink
          </Button>
        )}
        <Button
          type='button'
          size='xs'
          variant='secondary'
          className='min-h-8'
          onClick={() => {
            cancel();
            onClose();
          }}
        >
          Cancel
        </Button>
        <Button
          type='submit'
          size='xs'
          variant='main'
          className='min-h-8'
          disabled={!candidate || Boolean(validationError)}
        >
          Apply link
        </Button>
      </footer>
    </form>
  );
  return {
    active: Boolean(draft),
    pickOnCanvas,
    begin,
    cancel,
    pick,
    controls,
    focus: () => pieceInput.current?.focus({ preventScroll: true }),
    overlay: (pieceId: string, unit: number) =>
      draft?.pieceId === pieceId && (geometry || originalPoint) ? (
        <>
          {candidatePath.length > 1 && (
            <polyline
              data-linked-shape-preview=''
              pointerEvents='none'
              points={candidatePath.map(({ x, y }) => x + ',' + -y).join(' ')}
              fill='none'
              stroke='#185596'
              strokeWidth={2}
              vectorEffect='non-scaling-stroke'
            />
          )}
          {originalPoint && (
            <circle
              data-binding-original-point=''
              pointerEvents='none'
              cx={originalPoint.x}
              cy={-originalPoint.y}
              r={4.5 * unit}
              fill='var(--color-bgColor)'
              stroke='var(--color-textColor)'
              strokeDasharray='2 2'
              vectorEffect='non-scaling-stroke'
            />
          )}
          {geometry && <BindingOverlay geometry={geometry} unit={unit} preview />}
        </>
      ) : null,
  };
}

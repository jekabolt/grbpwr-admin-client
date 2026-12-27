import { useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { Select, Button, Input } from 'ui';
import { dist, lerp, pathOf, signedArea } from 'lib/grade-map/geom';
import { hitTestAddPoint, type AddedPointHit, type CanvasBoundary } from './add-point-tool';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  fromPieceFraction,
  markPath,
  maximumPatternMarkPoints,
  type PatternMark,
} from './pattern-marks';
import { samplePrecisionMark, type CurveInterval } from './precision-pattern-curves';
import type { PrecisionPreview } from './precision-pattern-preview';
import { seamCornerIndices } from './seam-span';
import { simplify } from 'lib/pattern-import/write/geom';
import {
  alignedPatternPoints,
  equalPatternDivision,
  parallelPatternPath,
  type AlignmentAxis,
  type PatternDivision,
  type PatternSide,
} from './precision-pattern-geometry';

export const precisionTools = [
  ['parallel', 'Offset line'],
  ['divide', 'Divide equally'],
  ['align', 'Align points'],
] as const;
export type PrecisionMode = (typeof precisionTools)[number][0];

type PrecisionLine = Readonly<{
  hit: AddedPointHit;
  points: readonly ShirtPoint[];
  segments: readonly number[];
  intervals?: readonly CurveInterval[];
  label: string;
}>;

type PrecisionPoint = Readonly<{ hit: AddedPointHit; index: number; at: ShirtPoint }>;
type PrecisionSource = Readonly<{
  id: string;
  label: string;
  points: readonly ShirtPoint[];
  boundary?: CanvasBoundary;
  mark?: PatternMark;
}>;

type PrecisionKeyboard = Readonly<{
  boundaries: (pieceId: string) => readonly CanvasBoundary[];
  pieceLabels: ReadonlyMap<string, string>;
  selectedPieceId?: string;
  focusPiece: (id: string) => void;
  restoreFocus: () => void;
}>;

function sourceHit(
  piece: AddedPointHit['piece'],
  source: PrecisionSource,
  index: number,
  corner: boolean,
): AddedPointHit {
  const count = source.points.length;
  const last = !source.boundary && index === count - 1;
  const segment = last ? index - 1 : index;
  const a = source.points[segment]!;
  const b = source.points[(segment + 1) % count]!;
  return {
    piece,
    mark: source.mark,
    boundary: source.boundary,
    index: segment,
    a,
    b,
    length: dist(a, b),
    ratio: corner ? Number(last) : 0.5,
    snap: corner ? 'corner' : undefined,
    left: 0,
    top: 0,
    side: 0,
  };
}

export type PrecisionEdit =
  | { kind: 'parallel'; line: PrecisionLine; points: readonly ShirtPoint[] }
  | { kind: 'divide'; line: PrecisionLine; divisions: readonly PatternDivision[] }
  | { kind: 'align'; selection: readonly PrecisionPoint[]; positions: readonly ShirtPoint[] };

const sourceKey = ({ piece, mark, boundary }: AddedPointHit) =>
  piece.pieceId + ':' + (mark?.id ?? boundary?.id ?? 'cut');
const millimeters = (value: number) =>
  value.toLocaleString('en', { maximumFractionDigits: 2 }) + ' mm';
const pathLabel = ({ mark, boundary }: AddedPointHit) =>
  mark
    ? mark.guideline
      ? 'Guideline'
      : 'Internal line'
    : boundary?.role === 'sewing-boundary'
      ? 'Sewing line'
      : 'Cut edge';

export function authoredPrecisionDivision(line: PrecisionLine, division: PatternDivision) {
  const interval = line.intervals?.[division.segment];
  return interval
    ? {
        segment: interval.segment,
        ratio: interval.from + (interval.to - interval.from) * division.ratio,
      }
    : { segment: line.segments[division.segment]!, ratio: division.ratio };
}

function isNewDivision(line: PrecisionLine, point: PatternDivision) {
  const { ratio } = authoredPrecisionDivision(line, point);
  return ratio > 1e-7 && ratio < 1 - 1e-7;
}

function PrecisionChangeSummary({ preview }: { preview: PrecisionPreview }) {
  const change = (a?: number, b?: number) =>
    (a === undefined ? 'Unavailable' : millimeters(a)) +
    ' → ' +
    (b === undefined ? 'Unavailable' : millimeters(b));
  return (
    <section aria-label='Before and after' className='grid gap-1 border-t border-hairline pt-1.5'>
      <div className='flex flex-wrap gap-x-3 gap-y-1'>
        <span className='inline-flex items-center gap-1.5'>
          <span aria-hidden className='w-4 border-t-2 border-dashed border-textColor' />
          Original
        </span>
        <span className='inline-flex items-center gap-1.5'>
          <span aria-hidden className='w-4 border-t-2 border-[#185596]' />
          Preview
        </span>
      </div>
      <dl className='grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5'>
        {preview.pointShiftMm !== undefined && (
          <>
            <dt>Largest point move</dt>
            <dd className='tabular-nums'>{millimeters(preview.pointShiftMm)}</dd>
          </>
        )}
        {preview.dimensions.map(({ label, before, after }) => (
          <div key={label} className='contents'>
            <dt>{label}</dt>
            <dd className='tabular-nums'>{change(before, after)}</dd>
          </div>
        ))}
      </dl>
      {preview.seams.length ? (
        <details>
          <summary className='min-h-6 cursor-pointer py-1'>
            {preview.seams.length} {preview.seams.length === 1 ? 'affected seam' : 'affected seams'}
            <span
              aria-hidden
              className='ml-2 inline-block w-4 align-middle border-t-2 border-dotted border-[#9a3928]'
            />
          </summary>
          <ul className='grid max-h-28 gap-1 overflow-y-auto overscroll-contain'>
            {preview.seams.map(({ id, name, before, after, sideNames }) => (
              <li key={id} className='border-t border-hairline py-1'>
                <span className='font-semibold'>{name}</span>
                <div className='tabular-nums'>
                  A {sideNames[0] && sideNames[0] + ' · '}
                  {change(before?.[0], after?.[0])}
                </div>
                <div className='tabular-nums'>
                  B {sideNames[1] && sideNames[1] + ' · '}
                  {change(before?.[1], after?.[1])}
                </div>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className='text-labelColor'>Sewing paths unchanged</p>
      )}
    </section>
  );
}

export function usePrecisionPatternTool<Plan extends { preview: PrecisionPreview }>(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  contours: (target: SVGGElement) => readonly CanvasBoundary[],
  prepare: (edit: PrecisionEdit) => Plan,
  applyEdit: (plan: Plan) => void,
  keyboard: PrecisionKeyboard,
) {
  const [mode, setMode] = useState<PrecisionMode>();
  const [line, setLine] = useState<PrecisionLine>();
  const [selection, setSelection] = useState<PrecisionPoint[]>([]);
  const [hoverLine, setHoverLine] = useState<PrecisionLine>();
  const [hoverPoint, setHoverPoint] = useState<PrecisionPoint>();
  const [side, setSide] = useState<PatternSide>('left');
  const [axis, setAxis] = useState<AlignmentAxis>('horizontal');
  const [offset, setOffset] = useState('10');
  const [parts, setParts] = useState('4');
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [pickRange, setPickRange] = useState(false);
  const [rangeStart, setRangeStart] = useState<PrecisionPoint>();
  const [otherRange, setOtherRange] = useState<PrecisionLine>();
  const picker = useRef<HTMLElement>(null);
  const [listedPiece, setListedPiece] = useState('');
  const [listedSource, setListedSource] = useState('');
  const [listedChoice, setListedChoice] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const curves = useMemo(
    () =>
      new Map(
        mode !== 'parallel' && mode !== 'divide'
          ? []
          : marks.flatMap((mark) => {
              if (
                mark.mode !== 'line' ||
                !(
                  mark.tangentFractions?.some(Boolean) ||
                  mark.incomingTangentFractions?.some(Boolean)
                )
              )
                return [];
              const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
              return piece ? [[mark.id, samplePrecisionMark(piece, mark)] as const] : [];
            }),
      ),
    [fixture.pieces, marks, mode],
  );

  function begin(next?: PrecisionMode) {
    setMode(next);
    setListedPiece(keyboard.selectedPieceId ?? '');
    setListedSource('');
    setListedChoice('');
    setListOpen(false);
    clearTargets();
  }

  function clearTargets(retainMode = false) {
    setLine(undefined);
    setSelection([]);
    setHoverLine(undefined);
    setHoverPoint(undefined);
    setRangeStart(undefined);
    setPickRange(retainMode && pickingRange);
    setOtherRange(undefined);
    setError('');
    setResult('');
  }

  function pointOn(hit: AddedPointHit): PrecisionPoint | undefined {
    if (hit.snap !== 'corner') return;
    const count = hit.mark?.points.length ?? hit.boundary?.points.length;
    const index = hit.index + hit.ratio;
    return {
      hit,
      index: !hit.mark && count ? index % count : index,
      at: hit.ratio === 0 ? hit.a : hit.b,
    };
  }

  function lineOn(hit: AddedPointHit): PrecisionLine {
    if (hit.mark) {
      const curve = curves.get(hit.mark.id);
      const points = curve?.points ?? markPath(fixture, hit.mark);
      return {
        hit,
        points,
        intervals: curve?.intervals,
        segments: points.slice(1).map((_, index) => index),
        label: pathLabel(hit),
      };
    }
    const ring = hit.boundary?.points;
    if (!ring?.length)
      return { hit, points: [hit.a, hit.b], segments: [hit.index], label: pathLabel(hit) };

    // Treat consecutive collinear stations as one edge, including stations just added
    // by a division. Curved ranges can instead be chosen by their two endpoints.
    const dx = (hit.b.x - hit.a.x) / hit.length;
    const dy = (hit.b.y - hit.a.y) / hit.length;
    const isContinuation = (index: number) => {
      const a = ring[index]!,
        b = ring[(index + 1) % ring.length]!;
      const length = dist(a, b);
      const projection = (b.x - a.x) * dx + (b.y - a.y) * dy;
      const gap = Math.abs((b.x - hit.a.x) * dy - (b.y - hit.a.y) * dx);
      return projection > 0 && length - projection <= 1e-5 && gap <= 0.02;
    };
    let first = hit.index,
      last = hit.index,
      count = 1;
    while (count < ring.length - 1) {
      const before = (first + ring.length - 1) % ring.length;
      if (!isContinuation(before)) break;
      first = before;
      count++;
    }
    while (count < ring.length - 1) {
      const after = (last + 1) % ring.length;
      if (!isContinuation(after)) break;
      last = after;
      count++;
    }
    const segments = Array.from({ length: count }, (_, i) => (first + i) % ring.length);
    return {
      hit,
      points: [...segments, (last + 1) % ring.length].map((index) => ring[index]!),
      segments,
      label: pathLabel(hit),
    };
  }

  function outlineRange(hit: AddedPointHit, from: number, to: number): PrecisionLine {
    const ring = hit.boundary!.points;
    const count = (to - from + ring.length) % ring.length;
    const segments = Array.from({ length: count }, (_, i) => (from + i) % ring.length);
    return {
      hit,
      segments,
      label: pathLabel(hit),
      points: [...segments, to].map((index) => ring[index]!),
    };
  }

  function rangeLines(first: PrecisionPoint, last: PrecisionPoint) {
    if (
      !first.hit.boundary ||
      sourceKey(first.hit) !== sourceKey(last.hit) ||
      first.index === last.index
    )
      return;
    const forward = outlineRange(first.hit, first.index, last.index);
    const reverse = outlineRange(first.hit, last.index, first.index);
    const length = (line: PrecisionLine) => pathOf(line.points, false)?.total ?? Infinity;
    return length(forward) <= length(reverse) ? [forward, reverse] : [reverse, forward];
  }

  function locate(event: PointerEvent<HTMLDivElement>, corners = false) {
    return hitTestAddPoint(event, fixture, marks, {
      pointsOnly: corners,
      markPoints: corners
        ? (mark, piece) => mark.points.map((point) => fromPieceFraction(piece, point))
        : undefined,
      midpoints: false,
      contours,
      tolerance: corners ? 10 : 8,
    })?.hit;
  }

  function activate(target: PrecisionLine) {
    setLine(target);
    setPickRange(false);
    setRangeStart(undefined);
    const { piece, a, b, boundary } = target.hit;
    if (boundary) {
      setSide(signedArea(boundary.points) >= 0 ? 'left' : 'right');
      return;
    }
    const middle = lerp(a, b, 0.5);
    const center = piece.sourceCenterMm;
    const cross = (b.x - a.x) * (center.y - middle.y) - (b.y - a.y) * (center.x - middle.x);
    setSide(cross >= 0 ? 'left' : 'right');
  }

  function togglePoint(point: PrecisionPoint) {
    if (point.hit.boundary?.readOnly) {
      setError('Choose a point on the source pattern or an internal line.');
    } else if (selection.length && sourceKey(selection[0]!.hit) !== sourceKey(point.hit)) {
      setError('Choose points on the same outline or internal line.');
    } else {
      setSelection((prior) =>
        prior.some(({ index }) => index === point.index)
          ? prior.filter(({ index }) => index !== point.index)
          : [...prior, point],
      );
    }
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !mode ||
      event.button !== 0 ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      !(event.target instanceof Element) ||
      !event.target.closest('svg[data-sheet-viewport]')
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    setError('');
    setResult('');
    const corners = pickingPoints || event.shiftKey;
    const hit = locate(event, corners);
    if (!hit) {
      setError(corners ? 'Choose a visible point.' : 'Choose a visible line.');
      return true;
    }
    if (corners) {
      pickPoint(pointOn(hit));
    } else {
      activate(lineOn(hit));
      setOtherRange(undefined);
    }
    return true;
  }

  const pickingRange = pickRange || !!rangeStart;
  const pickingPoints = mode === 'align' || pickingRange;

  function pickPoint(point?: PrecisionPoint) {
    if (!point) {
      setError('Choose a visible point.');
    } else if (mode === 'align') {
      togglePoint(point);
    } else if (rangeStart) {
      const [picked, alternate] = rangeLines(rangeStart, point) ?? [];
      if (!picked) setError('Choose a different point on the same outline.');
      else {
        activate(picked);
        setOtherRange(alternate);
        setListedChoice('');
      }
    } else if (!point.hit.mark) {
      setLine(undefined);
      setOtherRange(undefined);
      setListedChoice('');
      setRangeStart(point);
    } else {
      activate(lineOn(point.hit));
    }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.buttons) return false;
    const usePoints = pickingPoints || event.shiftKey;
    const hit = locate(event, usePoints);
    const point = hit && usePoints ? pointOn(hit) : undefined;
    setHoverPoint(point);
    setHoverLine(
      point && rangeStart
        ? rangeLines(rangeStart, point)?.[0]
        : hit && !usePoints
          ? lineOn(hit)
          : undefined,
    );
    return true;
  }

  const { division, parallel, aligned, newDivisions, edit } = useMemo(() => {
    const division =
      mode === 'divide' && line ? equalPatternDivision(line.points, Number(parts)) : undefined;
    const parallel =
      mode === 'parallel' && line
        ? parallelPatternPath(line.points, Number(offset), side)
        : undefined;
    const aligned =
      mode === 'align'
        ? alignedPatternPoints(
            selection.map(({ at }) => at),
            axis,
          )
        : undefined;
    const newDivisions =
      division && line ? division.divisions.filter((point) => isNewDivision(line, point)) : [];
    const edit: PrecisionEdit | undefined =
      parallel && line
        ? {
            kind: 'parallel',
            line,
            points:
              parallel.length > maximumPatternMarkPoints
                ? simplify(parallel, false, 0.01)
                : parallel,
          }
        : division && line && newDivisions.length
          ? { kind: 'divide', line, divisions: newDivisions }
          : aligned && aligned.some((at, i) => dist(at, selection[i]!.at) > 1e-7)
            ? { kind: 'align', selection, positions: aligned }
            : undefined;
    return { division, parallel, aligned, newDivisions, edit };
  }, [axis, line, mode, offset, parts, selection, side]);
  const proposal = useMemo<{ plan?: Plan; error?: string }>(() => {
    if (!edit) return {};
    try {
      return { plan: prepare(edit) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [edit, prepare]);
  const plan = proposal.plan;
  const preview = plan?.preview;
  let invalid = proposal.error ?? '';
  if (!edit) {
    if (mode === 'parallel' && line) invalid = 'Enter a positive offset that fits this line.';
    else if (mode === 'divide' && line && !division)
      invalid = 'Enter 2–100 parts that fit this line.';
    else if (mode === 'align' && aligned)
      invalid = 'The selected points already share this coordinate.';
    else if (mode === 'divide' && division && !newDivisions.length)
      invalid = 'The division points already exist.';
  }

  function cancel() {
    begin();
    keyboard.restoreFocus();
  }

  function apply() {
    if (!edit || !plan || invalid) return;
    try {
      applyEdit(plan);
      setResult(
        edit.kind === 'parallel'
          ? 'Offset line added'
          : edit.kind === 'divide'
            ? `${parts} equal parts applied`
            : `${selection.length} points aligned`,
      );
      setLine(undefined);
      setOtherRange(undefined);
      setSelection([]);
      setHoverLine(undefined);
      setHoverPoint(undefined);
      setError('');
      setListedChoice('');
      picker.current?.focus({ preventScroll: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const pieceInList = listOpen
    ? fixture.pieces.find(({ pieceId }) => pieceId === listedPiece)
    : undefined;
  const sources: PrecisionSource[] = pieceInList
    ? [
        ...keyboard
          .boundaries(pieceInList.pieceId)
          .filter(({ points, readOnly }) => points.length > 1 && (mode === 'parallel' || !readOnly))
          .map((boundary) => ({
            id: boundary.role + ':' + boundary.id,
            label: boundary.role === 'sewing-boundary' ? 'Sewing line' : 'Cut edge',
            points: boundary.points,
            boundary,
          })),
        ...marks
          .filter(
            (mark) =>
              mark.pieceId === pieceInList.pieceId && mark.mode === 'line' && !mark.stitchMm,
          )
          .map((mark, index) => ({
            id: mark.id,
            label: (mark.guideline ? 'Guideline ' : 'Internal line ') + (index + 1),
            points: mark.points.map((point) => fromPieceFraction(pieceInList, point)),
            mark,
          }))
          .filter(({ points }) => points.length > 1),
      ]
    : [];
  const listedGeometry = sources.find(({ id }) => id === listedSource);
  const corners = listedGeometry?.boundary ? seamCornerIndices(listedGeometry.points) : [];
  const cornerSet = new Set(corners);
  const listedEdges =
    pieceInList && listedGeometry && !pickingPoints
      ? listedGeometry.boundary && corners.length >= 2
        ? corners.map((index, i) =>
            outlineRange(
              sourceHit(pieceInList, listedGeometry, index, false),
              index,
              corners[(i + 1) % corners.length]!,
            ),
          )
        : listedGeometry.boundary
          ? listedGeometry.points
              .map((_, index) => lineOn(sourceHit(pieceInList, listedGeometry, index, false)))
              .filter((edge) => edge.segments.length && edge.hit.index === edge.segments[0])
          : [lineOn(sourceHit(pieceInList, listedGeometry, 0, false))]
      : [];
  const selectedIndex = listedChoice === '' ? -1 : Number(listedChoice);
  const listedPoint =
    pieceInList && listedGeometry && pickingPoints && listedGeometry.points[selectedIndex]
      ? pointOn(sourceHit(pieceInList, listedGeometry, selectedIndex, true))
      : undefined;
  const pointPicked =
    listedPoint &&
    selection.some(
      (point) =>
        point.index === listedPoint.index && sourceKey(point.hit) === sourceKey(listedPoint.hit),
    );
  const selectClass = 'max-w-full';
  const pointOption = (point: ShirtPoint, index: number) => {
    const bounds = pieceInList!.cameraMm;
    const x = point.x - bounds.minX;
    const y = bounds.maxY - point.y;
    return (
      <option key={index} value={index}>
        {'Point ' + (index + 1) + ' · X ' + millimeters(x) + ', Y ' + millimeters(y)}
      </option>
    );
  };
  const geometryList = mode && (
    <details open={listOpen} onToggle={(event) => setListOpen(event.currentTarget.open)}>
      <summary
        ref={picker}
        className='min-h-8 cursor-pointer select-none py-1 underline [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:py-3'
      >
        Pick from list
      </summary>
      <div className='grid gap-1.5 border-l border-hairline pl-2'>
        <label className='grid gap-0.5'>
          Pattern piece
          <Select
            native
            className={selectClass}
            value={listedPiece}
            onChange={(event) => {
              const id = event.currentTarget.value;
              setListedPiece(id);
              setListedSource('');
              setListedChoice('');
              clearTargets(true);
              if (id) keyboard.focusPiece(id);
            }}
          >
            <option value=''>Choose a piece</option>
            {fixture.pieces.map(({ pieceId }) => (
              <option key={pieceId} value={pieceId}>
                {keyboard.pieceLabels.get(pieceId) ?? pieceId}
              </option>
            ))}
          </Select>
        </label>
        {pieceInList && (
          <label className='grid gap-0.5'>
            Geometry
            <Select
              native
              className={selectClass}
              value={listedSource}
              onChange={(event) => {
                setListedSource(event.currentTarget.value);
                setListedChoice('');
                clearTargets(true);
              }}
            >
              <option value=''>Choose a contour or line</option>
              {sources.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
        )}
        {listedGeometry && (
          <div className='flex flex-wrap items-end gap-1.5'>
            <label className='grid min-w-0 flex-1 gap-0.5'>
              {pickingPoints ? 'Point' : 'Edge'}
              <Select
                native
                className={selectClass}
                value={listedChoice}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setListedChoice(value);
                  const index = value === '' ? -1 : Number(value);
                  if (pickingPoints) {
                    const hit =
                      index < 0 ? undefined : sourceHit(pieceInList!, listedGeometry, index, true);
                    setHoverPoint(hit && pointOn(hit));
                  } else {
                    setHoverLine(listedEdges[index]);
                  }
                }}
              >
                <option value=''>{pickingPoints ? 'Choose a point' : 'Choose an edge'}</option>
                {pickingPoints ? (
                  <>
                    {corners.length > 0 && (
                      <optgroup label='Corners'>
                        {corners.map((index) => pointOption(listedGeometry.points[index]!, index))}
                      </optgroup>
                    )}
                    <optgroup label={corners.length ? 'Other points' : 'Points'}>
                      {listedGeometry.points.map((point, index) =>
                        cornerSet.has(index) ? null : pointOption(point, index),
                      )}
                    </optgroup>
                  </>
                ) : (
                  listedEdges.map((edge, index) => (
                    <option key={index} value={index}>
                      {'Edge ' +
                        (index + 1) +
                        ' · ' +
                        millimeters(pathOf(edge.points, false)?.total ?? 0)}
                    </option>
                  ))
                )}
              </Select>
            </label>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              className='min-h-8 normal-case!'
              disabled={pickingPoints ? !listedPoint : !listedEdges[selectedIndex]}
              onClick={() => {
                setError('');
                setResult('');
                if (listedPoint) pickPoint(listedPoint);
                else if (listedEdges[selectedIndex]) {
                  activate(listedEdges[selectedIndex]!);
                  setOtherRange(undefined);
                }
              }}
            >
              {pickingRange
                ? rangeStart
                  ? 'Use end'
                  : 'Use start'
                : mode === 'align'
                  ? pointPicked
                    ? 'Remove point'
                    : 'Add point'
                  : 'Use edge'}
            </Button>
          </div>
        )}
      </div>
    </details>
  );

  const heading = precisionTools.find(([id]) => id === mode)?.[1];
  const length = line && pathOf(line.points, false)?.total;
  const controls = mode && (
    <form
      aria-label={heading}
      className='pointer-events-auto grid w-max max-w-full gap-1.5 border border-borderColor bg-bgColor px-2 py-1.5 text-micro'
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <strong>{heading}</strong>
        {mode !== 'align' && (
          <Button
            size='sm'
            variant={pickingRange ? 'main' : 'secondary'}
            aria-pressed={pickingRange}
            onClick={() => {
              clearTargets();
              setListedChoice('');
              setPickRange(!pickingRange);
            }}
          >
            Two points
          </Button>
        )}
        <Button
          type='button'
          size='xs'
          variant='underline'
          className='min-h-8 normal-case!'
          onClick={cancel}
        >
          Cancel
        </Button>
      </div>
      {mode === 'align' ? (
        <p>
          {selection.length
            ? `${selection.length} selected · First point is the anchor`
            : 'Click the anchor, then the points to align.'}
        </p>
      ) : (
        <p>
          {line && length !== undefined
            ? `${line.label} · ${millimeters(length)}`
            : rangeStart
              ? 'Choose the other endpoint on the same outline.'
              : pickRange
                ? 'Choose the first point on the outline.'
                : 'Pick a line or use Two points for a curve.'}
        </p>
      )}
      {geometryList}
      <div className='flex flex-wrap items-end gap-1.5'>
        {line && otherRange && (
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className='min-h-7 normal-case!'
            onClick={() => {
              activate(otherRange);
              setOtherRange(line);
              setError('');
            }}
          >
            Other way
          </Button>
        )}
        {mode === 'parallel' && (
          <>
            <label className='grid gap-1'>
              Offset (mm)
              <Input
                className='w-20'
                type='number'
                value={offset}
                min='0.01'
                step='any'
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  setOffset(event.currentTarget.value);
                  setError('');
                }}
              />
            </label>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              className='min-h-7 normal-case!'
              onClick={() => {
                setSide((prior) => (prior === 'left' ? 'right' : 'left'));
                setError('');
              }}
            >
              Flip side
            </Button>
          </>
        )}
        {mode === 'divide' && (
          <label className='grid gap-1'>
            Parts
            <Input
              className='w-16'
              type='number'
              value={parts}
              min='2'
              max='100'
              step='1'
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                setParts(event.currentTarget.value);
                setError('');
              }}
            />
          </label>
        )}
        {mode === 'align' && (
          <label className='grid gap-1'>
            Piece axis
            <Select
              native
              value={axis}
              onChange={(event) => {
                setAxis(event.currentTarget.value as AlignmentAxis);
                setError('');
              }}
            >
              <option value='horizontal'>Same height (Y)</option>
              <option value='vertical'>Same X</option>
            </Select>
          </label>
        )}
        <Button
          type='submit'
          size='xs'
          variant='main'
          className='min-h-7 normal-case!'
          disabled={!plan || Boolean(invalid)}
        >
          Apply
        </Button>
      </div>
      {division && (
        <p>
          {parts} parts · {newDivisions.length} new {newDivisions.length === 1 ? 'point' : 'points'}{' '}
          · {millimeters(division.lengthMm)} each
        </p>
      )}
      {preview && <PrecisionChangeSummary preview={preview} />}
      {(error || invalid) && (
        <p role='alert' className='max-w-80'>
          {error || invalid}
        </p>
      )}
      {result && <p role='status'>{result}</p>}
    </form>
  );

  function cueFor(pieceId: string, unit: number) {
    if (!mode) return;
    const paths = preview?.pieces.get(pieceId);
    const seamParts = preview?.seams.flatMap(({ id, sides }) =>
      sides
        .flat()
        .flatMap((side, index) => (side.pieceId === pieceId ? [{ id, side, index }] : [])),
    );
    const target = line ?? hoverLine;
    if (
      !paths?.length &&
      !seamParts?.length &&
      target?.hit.piece.pieceId !== pieceId &&
      selection[0]?.hit.piece.pieceId !== pieceId &&
      hoverPoint?.hit.piece.pieceId !== pieceId &&
      rangeStart?.hit.piece.pieceId !== pieceId
    )
      return;
    const source = target?.hit.piece.pieceId === pieceId ? target.points : undefined;
    let offsetArrow: ShirtPoint[] | undefined;
    if (source && parallel && line?.hit.piece.pieceId === pieceId) {
      const segment = Math.max(0, line.segments.indexOf(line.hit.index));
      const from = lerp(source[segment]!, source[segment + 1]!, 0.5);
      const to = lerp(parallel[segment]!, parallel[segment + 1]!, 0.5);
      const length = dist(from, to);
      const head = Math.min(4, length / 3);
      if (length > 0) {
        const dx = (to.x - from.x) / length,
          dy = (to.y - from.y) / length;
        const tip = { x: to.x - dx * head, y: to.y - dy * head };
        offsetArrow = [
          from,
          to,
          { x: tip.x - dy * head * 0.6, y: tip.y + dx * head * 0.6 },
          to,
          { x: tip.x + dy * head * 0.6, y: tip.y - dx * head * 0.6 },
        ];
      }
    }
    const curve = (points: readonly ShirtPoint[]) =>
      points.map(({ x, y }) => x + ',' + -y).join(' ');
    const dot = ({ x, y }: ShirtPoint, filled: boolean, key = x + '/' + y) => (
      <circle
        key={key}
        cx={x}
        cy={-y}
        r={3 * unit}
        fill={filled ? '#185596' : 'white'}
        stroke='#185596'
        strokeWidth={1.3}
        vectorEffect='non-scaling-stroke'
      />
    );
    return (
      <g pointerEvents='none' aria-hidden>
        {paths?.map(({ before, after, closed }, index) => {
          const Path = closed ? 'polygon' : 'polyline';
          return (
            <g key={index} data-precision-comparison=''>
              <Path
                data-precision-before=''
                points={curve(before)}
                fill='none'
                stroke='var(--color-textColor)'
                strokeOpacity={0.75}
                strokeWidth={2}
                strokeDasharray='5 4'
                vectorEffect='non-scaling-stroke'
              />
              <Path
                data-precision-after=''
                points={curve(after)}
                fill='none'
                stroke='#185596'
                strokeWidth={1.8}
                vectorEffect='non-scaling-stroke'
              />
            </g>
          );
        })}
        {seamParts?.map(({ id, side, index }) => (
          <polyline
            key={id + ':' + index}
            data-precision-seam={id}
            points={curve(side.samples)}
            fill='none'
            stroke='#9a3928'
            strokeWidth={1.6}
            strokeDasharray='1 4'
            strokeLinecap='round'
            vectorEffect='non-scaling-stroke'
          />
        ))}
        {source && !paths?.length && (
          <polyline
            points={curve(source)}
            fill='none'
            stroke='#185596'
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
          />
        )}
        {offsetArrow && (
          <polyline
            points={curve(offsetArrow)}
            fill='none'
            stroke={invalid ? '#9a3928' : '#185596'}
            strokeWidth={1.25}
            vectorEffect='non-scaling-stroke'
          />
        )}
        {line?.hit.piece.pieceId === pieceId &&
          division?.divisions.map((point) => dot(point.at, isNewDivision(line, point)))}
        {selection[0]?.hit.piece.pieceId === pieceId && (
          <g>
            {aligned?.map(
              (at, i) =>
                i > 0 && (
                  <line
                    key={selection[i]!.index}
                    x1={selection[i]!.at.x}
                    y1={-selection[i]!.at.y}
                    x2={at.x}
                    y2={-at.y}
                    stroke={invalid ? '#9a3928' : '#185596'}
                    strokeWidth={1.4}
                    strokeDasharray='4 3'
                    vectorEffect='non-scaling-stroke'
                  />
                ),
            )}
            {selection.map(({ at }, i) => dot(at, i === 0))}
            {preview &&
              aligned
                ?.slice(1)
                .map((at, i) =>
                  dist(at, selection[i + 1]!.at) > 1e-7 ? dot(at, true, 'preview:' + i) : null,
                )}
          </g>
        )}
        {rangeStart?.hit.piece.pieceId === pieceId && dot(rangeStart.at, true)}
        {hoverPoint?.hit.piece.pieceId === pieceId && dot(hoverPoint.at, false)}
      </g>
    );
  }

  return {
    mode,
    begin,
    focusPicker: () => picker.current?.focus({ preventScroll: true }),
    pick,
    move,
    clearHover: () => {
      setHoverLine(undefined);
      setHoverPoint(undefined);
    },
    controls,
    cueFor,
  };
}

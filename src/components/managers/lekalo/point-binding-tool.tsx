import { GuideDimensions } from './guide-dimensions';
import { canvasPanelFooterClass, touchPanel } from './canvas-bottom-panel';
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent,
} from 'react';
import { Select, Button, Input } from 'ui';
import { dist, pathOf, pointAt, project } from 'lib/grade-map/geom';
import { frontLandmarks, labelledEdge, stationOrigin } from './grading/front-landmarks';
import { shirtConstructionFeatures } from './sewing';
import { assertInternalGeometry } from './internal-drawing';
import { linkedDrawingPreview, prepareDrawingEdit } from './linked-drawing';
import type { PairOrigins } from './internal-pairs';
import { hitTestAddPoint, pointOnAddPointSpan, type CanvasBoundary } from './add-point-tool';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  canPositionMark,
  canOrientLine,
  canReferencePatternLine,
  internalReference,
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
  boundaryReferencePath,
  bindingReferences,
  pointLineBindingSchema,
  referenceKey,
  resolvePointLineBinding,
  type PointLineBinding,
  type PointLineReference,
  type ResolvedBinding,
} from './point-line-binding';

type Draft = {
  pairOrigins?: PairOrigins;
  pieceId: string;
  markId?: string;
  index: number;
  reference?: PointLineReference;
  stationUnit: 'ratio' | 'mm';
  fromEnd?: true;
  station: string;
  offset: string;
  side: number;
  translate: boolean;
  direction?: PointLineBinding['direction'];
  reverseDirection?: true;
  two: boolean;
  height?: PointLineReference;
  end: boolean;
  drop: string;
  down: boolean;
};

type ReferenceOption = {
  key: string;
  label: string;
  reference: PointLineReference;
  name?: string;
  shoulder?: ShirtPoint;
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
    fromEnd: binding?.fromEnd,
    station: binding
      ? String(binding.station.value * (binding.station.unit === 'ratio' ? 100 : 1))
      : '50',
    offset: binding ? String(Math.abs(binding.offsetMm)) : '25',
    side: binding && binding.offsetMm < 0 ? -1 : 1,
    translate: Boolean(binding?.translate || (!binding && mark?.internalRecipe?.kind === 'pocket')),
    direction: binding?.direction,
    reverseDirection: binding?.reverseDirection,
    two: !!binding?.level,
    height: binding?.level?.reference,
    end: !!binding?.level?.end,
    drop: String(Math.abs(binding?.level?.dropMm ?? 0)),
    down: (binding?.level?.dropMm ?? 0) >= 0,
  };
}

function labelForMark(mark: PatternMark, index: number) {
  if (mark.stationPair)
    return (
      (mark.stationPair.kind === 'balance' ? 'Balance mark' : 'Placket mark') +
      ' ' +
      (mark.stationPair.slot + 1)
    );
  if (mark.internalRecipe?.kind === 'pocket')
    return mark.text?.trim() || 'Pocket · ' + mm(mark.internalRecipe.width);
  const name = mark.text || markLabel(mark, []);
  const kind = mark.guideline
    ? 'Guideline'
    : mark.mode === 'drill'
      ? 'Point'
      : mark.mode[0]!.toUpperCase() + mark.mode.slice(1);
  return name ? name + ' · ' + (index + 1) : kind + ' ' + (index + 1);
}

function MatchedDistance({
  geometry,
  center,
  unit,
  fromEnd,
}: {
  geometry: ResolvedBinding;
  center?: ShirtPoint;
  unit: number;
  fromEnd: boolean;
}) {
  const { base, source, stationMm, lengthMm } = geometry;
  const path = pathOf(fromEnd ? [...source].reverse() : source, false);
  if (!path) return null;
  const length = fromEnd ? lengthMm - stationMm : stationMm;
  const start = path.pts[0]!;
  const at = pointAt(path, length / 2);
  const a = pointAt(path, length / 2 - unit);
  const b = pointAt(path, length / 2 + unit);
  const upright = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
  const left = center && at.x < center.x;
  const above = !center || at.y >= center.y;
  const points = [...path.pts.filter((_, i) => path.cum[i]! < length), base];
  return (
    <g data-matched-distance='' fill='var(--color-highlightColor)'>
      <polyline
        points={points.map(({ x, y }) => x + ',' + -y).join(' ')}
        fill='none'
        stroke='var(--color-highlightColor)'
        strokeWidth={3}
        vectorEffect='non-scaling-stroke'
      />
      <rect x={start.x - 3 * unit} y={-start.y - 3 * unit} width={6 * unit} height={6 * unit} />
      <text
        x={at.x + (upright ? (left ? -11 : 11) : 0) * unit}
        y={-at.y + (upright ? 0 : above ? -16 : 16) * unit}
        textAnchor={upright ? (left ? 'end' : 'start') : 'middle'}
        dominantBaseline='central'
        fontSize={12 * unit}
        strokeWidth={5 * unit}
        stroke='var(--color-bgColor)'
        strokeLinejoin='round'
        paintOrder='stroke'
      >
        {mm(length)}
      </text>
    </g>
  );
}

export function BindingOverlay({
  geometry,
  center,
  measureFromEnd,
  unit,
  preview,
  markId,
}: {
  geometry: ResolvedBinding;
  center?: ShirtPoint;
  measureFromEnd?: boolean;
  unit: number;
  preview?: boolean;
  markId?: string;
}) {
  const { base, target, source, level } = geometry;
  return (
    <g
      pointerEvents='none'
      aria-hidden
      data-point-binding={markId ?? 'preview'}
      data-binding-station-mm={geometry.stationMm}
    >
      {level && (
        <g data-binding-height='' stroke='var(--color-highlightColor)' fill='none'>
          <polyline
            points={level.source.map(({ x, y }) => x + ',' + -y).join(' ')}
            strokeOpacity={0.65}
            strokeWidth={3}
            vectorEffect='non-scaling-stroke'
          />
          <polyline
            points={[
              [level.at.x, -level.at.y],
              [target.x, -level.at.y],
              [target.x, -target.y],
            ].join(' ')}
            strokeWidth={1.6}
            strokeDasharray='4 3'
            vectorEffect='non-scaling-stroke'
          />
          <circle
            cx={level.at.x}
            cy={-level.at.y}
            r={4 * unit}
            fill='var(--color-bgColor)'
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
          />
          <g
            fill='var(--color-textColor)'
            stroke='var(--color-bgColor)'
            strokeWidth={3 * unit}
            paintOrder='stroke'
            fontSize={12 * unit}
          >
            <GuideDimensions base={base} target={target} shoulder={level.at} unit={unit} />
          </g>
        </g>
      )}
      <polyline
        data-binding-source=''
        points={source.map(({ x, y }) => x + ',' + -y).join(' ')}
        fill='none'
        stroke='#185596'
        strokeOpacity={measureFromEnd !== undefined ? 0.18 : preview ? 0.6 : 0.35}
        strokeWidth={3}
        vectorEffect='non-scaling-stroke'
      />
      {measureFromEnd !== undefined && (
        <MatchedDistance geometry={geometry} center={center} unit={unit} fromEnd={measureFromEnd} />
      )}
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
  onCommit: (mark: PatternMark, disconnectGroup?: string, origins?: PairOrigins) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [chooseTarget, setChooseTarget] = useState(false);
  const [focusedSide, setFocusedSide] = useState<string>();
  const [error, setError] = useState('');
  const [pickOnCanvas, setPickOnCanvas] = useState(false);
  const [pickHeight, setPickHeight] = useState(false);
  const pieceInput = useRef<HTMLSelectElement>(null);
  const alternate = useRef<Draft | undefined>(undefined);
  const fields = useRef<HTMLDivElement>(null);
  const piece = draft && fixture.pieces.find(({ pieceId }) => pieceId === draft.pieceId);
  const targets = useMemo(
    () =>
      piece
        ? marks
            .filter((mark) => mark.pieceId === piece.pieceId && canPositionMark(mark))
            .filter(({ points }) => points.length)
        : [],
    [piece, marks],
  );
  const mark = targets.find(({ id }) => id === draft?.markId);
  const pair = mark?.stationPair;
  const mate =
    pair &&
    marks.find(
      (m) =>
        m.stationPair?.group === pair.group &&
        m.stationPair.slot === pair.slot &&
        m.id !== mark?.id,
    );
  let pairedGeometry: ResolvedBinding | undefined;
  const rowPreview: { id: string; pieceId: string; at: ShirtPoint }[] = [];
  const sides = useMemo(() => {
    if (!pair || !mate || !mark) return [];
    return marks
      .filter((m) => m === mark || m === mate)
      .map((m) => {
        const link = m.pointBindings![0]!;
        const options = [false, true].map(
          (end) =>
            stationOrigin(fixture, m.pieceId, {
              ...link,
              fromEnd: end ? true : undefined,
            })?.from,
        );
        return {
          id: m.pieceId,
          name: pieceLabels.get(m.pieceId) ?? m.pieceId,
          end: !!link.fromEnd,
          options:
            options[0] && options[1] && options[0] !== options[1]
              ? (options as string[])
              : ['Start', 'End'],
        };
      });
  }, [fixture, mark, mate, marks, pair, pieceLabels]);
  const rowCount = pair ? marks.filter((m) => m.stationPair?.group === pair.group).length / 2 : 0;
  const pairedEnd = (side: PatternMark) =>
    draft?.pairOrigins?.ends.get(side.pieceId) ?? !!side.pointBindings?.[0]?.fromEnd;
  const orientable = mark && canOrientLine(mark) && !draft?.two;
  const direction = orientable ? draft?.direction : undefined;
  const edges = useMemo(
    () => (piece ? boundaryReferenceOptions(fixture, piece.pieceId) : []),
    [fixture, piece],
  );
  const named = useMemo(
    () =>
      piece
        ? fixture.tableProjection.pieces
            .find((p) => p.pieceId === piece.pieceId)
            ?.contours.map((c) => ({
              role: c.role,
              landmarks:
                c.closed && (c.role === 'cut-boundary' || c.role === 'sewing-boundary')
                  ? frontLandmarks(
                      fixture,
                      piece.pieceId,
                      c.vertices.map((v) => v.pointMm),
                      c.role === 'sewing-boundary',
                    )
                  : undefined,
            }))
        : undefined,
    [fixture, piece],
  );
  const referenceOptions: ReferenceOption[] = edges.map(({ reference, order, axis, lengthMm }) => {
    const landmarks = named?.find((c) => c.role === reference.role)?.landmarks;
    const path = piece && landmarks && boundaryReferencePath(fixture, piece.pieceId, reference);
    const name = path && labelledEdge(landmarks?.edges, path.points);
    return {
      reference,
      name,
      shoulder: name === 'Shoulder' ? landmarks?.shoulder : undefined,
      key: referenceKey(reference),
      label: name
        ? name + (reference.role === 'cut-boundary' ? ' · cut' : ' · stitching')
        : (reference.role === 'cut-boundary' ? 'Cut edge ' : 'Sewing edge ') +
          order +
          ' · ' +
          axis +
          ' · ' +
          mm(lengthMm),
    };
  });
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
  if (piece) {
    for (const [i, line] of (
      shirtConstructionFeatures(fixture, piece.pieceId)?.internal ?? []
    ).entries()) {
      const ref = internalReference(fixture, line);
      if (ref?.kind !== 'internal') continue;
      const key = referenceKey(ref);
      if (
        referenceOptions.some((o) => o.key === key) ||
        !patternBindingReference(fixture, piece.pieceId, ref)
      )
        continue;
      referenceOptions.push({
        reference: ref,
        key,
        label:
          'DXF · ' +
          (line.label || 'Line ' + (i + 1)) +
          ' · ' +
          mm(pathOf(line.pts, false)?.total ?? 0),
      });
    }
  }
  const heightKey = draft?.height && referenceKey(draft.height);
  const heightOption = referenceOptions.find((o) => o.key === heightKey);
  const height =
    draft?.height && piece && patternBindingReference(fixture, piece.pieceId, draft.height);
  const start = height?.points[0],
    finish = height?.points.at(-1);
  const endName = (p: ShirtPoint, other: ShirtPoint) =>
    heightOption?.shoulder
      ? dist(p, heightOption.shoulder) < 0.05
        ? 'Armhole'
        : 'Neckline'
      : Math.abs(other.x - p.x) > Math.abs(other.y - p.y)
        ? p.x < other.x
          ? 'Left end'
          : 'Right end'
        : p.y > other.y
          ? 'Top end'
          : 'Bottom end';
  const knownReference = draft?.reference && referenceKey(draft.reference);
  const missingFromList =
    knownReference && !referenceOptions.some(({ key }) => key === knownReference);
  const source =
    draft?.reference && piece && patternBindingReference(fixture, piece.pieceId, draft.reference);
  const binding =
    draft?.reference &&
    (draft.two
      ? draft.height && draft.drop.trim() && Number(draft.drop) >= 0
      : draft.station.trim()) &&
    (direction === 'tangent' || (draft.offset.trim() && Number(draft.offset) >= 0))
      ? pointLineBindingSchema.safeParse({
          index: draft.index,
          reference: draft.reference,
          level: draft.two
            ? {
                reference: draft.height,
                dropMm: Number(draft.drop) * (draft.down ? 1 : -1),
                end: draft.end || undefined,
              }
            : undefined,
          station: draft.two
            ? { unit: 'mm', value: 0 }
            : {
                unit: draft.stationUnit,
                value: Number(draft.station) / (draft.stationUnit === 'ratio' ? 100 : 1),
              },
          offsetMm: direction === 'tangent' ? 0 : Number(draft.offset) * draft.side,
          direction,
          reverseDirection: direction && draft.reverseDirection,
          fromEnd: draft.two
            ? undefined
            : mark && pair
              ? pairedEnd(mark) || undefined
              : draft.fromEnd,
          translate: direction || draft.translate ? true : undefined,
        })
      : undefined;
  const geometry = binding?.success
    ? resolvePointLineBinding(source, binding.data, height)
    : undefined;
  const prior = mark?.pointBindings?.find(({ index }) => index === draft?.index);
  let candidate: PatternMark | undefined;
  let candidatePath: readonly ShirtPoint[] = [];
  let validationError = '';
  let followers: ReturnType<typeof linkedDrawingPreview> = [];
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
        mark &&
        bindingReferences(rule).some(
          (ref) => ref.kind === 'mark' && patternBindingDependsOn(marks, ref.markId, mark.id),
        )
      )
        throw new Error('Choose a reference line that does not depend on this point.');
      candidatePath = markPath(fixture, candidate);
      assertInternalGeometry(
        fixture,
        candidate.mode === 'drill' ? { ...candidate, beginsOnEdge: true } : candidate,
        candidatePath,
      );
    } catch {
      validationError =
        candidate.mode === 'drill'
          ? 'Keep the linked point inside the pattern piece.'
          : 'Keep the linked shape inside the pattern piece.';
    }
    if (!validationError && mark && canReferencePatternLine(mark)) {
      try {
        followers = linkedDrawingPreview(fixture, marks, candidate);
      } catch (reason) {
        validationError = reason instanceof Error ? reason.message : 'Review the linked drawing.';
      }
    }
    if (!validationError && mate && candidate) {
      try {
        const proposed = candidate;
        const next = prepareDrawingEdit(
          fixture,
          marks,
          marks.map((m) => (m.id === proposed.id ? proposed : m)),
          draft.pairOrigins,
        );
        if (rowCount > 1 && draft.pairOrigins) {
          for (const other of next) {
            if (
              other.stationPair?.group !== pair?.group ||
              other.stationPair?.slot === pair?.slot ||
              !draft.pairOrigins.ends.has(other.pieceId)
            )
              continue;
            const at = markPath({ ...fixture, authoredPatternMarks: next }, other)[0];
            if (at) rowPreview.push({ id: other.id, pieceId: other.pieceId, at });
          }
        }
        const other = next.find((m) => m.id === mate.id)!;
        pairedGeometry = patternMarkControls({ ...fixture, authoredPatternMarks: next }, other)
          .results[0]?.geometry;
        if (!pairedGeometry)
          validationError =
            'Check the matching line on ' + (pieceLabels.get(mate.pieceId) ?? mate.pieceId) + '.';
      } catch (reason) {
        validationError = reason instanceof Error ? reason.message : 'Check both marks.';
      }
    }
  }
  const note =
    draft?.reference &&
    (!source
      ? 'The reference line is unavailable. Choose a new line or unlink this point.'
      : draft.two && (!height || heightKey === knownReference)
        ? 'Choose a different line for the height.'
        : draft.two && !binding?.success
          ? 'Enter distances in mm. Up to 1,000 across and 10,000 vertically.'
          : draft.two && !geometry
            ? 'This height must cross the first line once. Adjust the height or choose another edge.'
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

  const [gradeSize, setGradeSize] = useState<string>();
  function begin(pieceId?: string, selected?: PatternMark, size?: string) {
    setChooseTarget(false);
    setFocusedSide(undefined);
    alternate.current = undefined;
    setGradeSize(size);
    const next = pieceId ?? fixture.pieces[0]?.pieceId;
    setError('');
    setPickOnCanvas(false);
    setDraft(
      next
        ? createDraft(next, selected && canPositionMark(selected) ? selected : undefined)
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
    if (draft?.two) {
      change({ reference });
      setPickOnCanvas(false);
      return;
    }
    change({
      reference,
      side: row?.insideSign ?? 1,
      fromEnd: undefined,
      ...(ratio === undefined ? {} : { stationUnit: 'ratio', station: (ratio * 100).toFixed(2) }),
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
      setError('Click an edge or internal line on this piece.');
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
    else if (draft.two && pickHeight) {
      const line = patternBindingReference(fixture, piece.pieceId, best.reference)?.points;
      change({
        height: best.reference,
        end: line?.length ? dist(at, line.at(-1)!) < dist(at, line[0]) : best.ratio > 0.5,
      });
      setPickOnCanvas(false);
    } else chooseReference(best.reference, best.ratio);
    return true;
  }

  function save() {
    if (!candidate || validationError) return;
    try {
      onCommit(
        candidate.id ? candidate : { ...candidate, id: crypto.randomUUID() },
        undefined,
        draft?.pairOrigins,
      );
      cancel();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function unlink() {
    if (!mark || !piece || !prior) return;
    try {
      if (pair) {
        onCommit(mark, pair.group);
        cancel();
        onClose();
        return;
      }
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

  const field = 'max-w-full focus-visible:[outline:2px_solid_var(--color-highlightColor)]!';
  const originalPoints = mark && patternMarkControls(fixture, mark).points;
  const originalPoint = originalPoints?.[draft?.index ?? 0];
  const corners = originalPoints?.map((p, _, points) => {
    const horizontal = points.filter((q) => q.x < p.x).length;
    const vertical = points.filter((q) => q.y > p.y).length;
    return (vertical < 2 ? 'Top' : 'Bottom') + (horizontal < 2 ? ' left' : ' right');
  });
  const namedCorners =
    mark?.mode === 'polygon' && corners?.length === 4 && new Set(corners).size === 4
      ? corners
      : undefined;
  function switchMode(two: boolean) {
    if (!draft || !piece || draft.two === two) return;
    setPickOnCanvas(false);
    const previous = alternate.current;
    alternate.current = draft;
    if (previous && previous.index === draft.index && previous.two === two) {
      change(previous);
      return;
    }
    if (!two) {
      change({
        two: false,
        stationUnit: 'mm',
        station: String(geometry?.stationMm ?? 0),
        fromEnd: undefined,
        side: source?.insideSign ?? 1,
      });
      return;
    }
    const front = referenceOptions.find(
      (o) =>
        o.name === 'Front edge' &&
        o.reference.kind === 'boundary' &&
        o.reference.role === 'cut-boundary',
    );
    const reference = draft.reference ?? front?.reference;
    const shoulder = referenceOptions.find(
      (o) =>
        o.name === 'Shoulder' &&
        o.reference.kind === 'boundary' &&
        o.reference.role === 'cut-boundary' &&
        o.key !== knownReference,
    );
    const guide = draft.height ?? shoulder?.reference;
    const rail = reference && patternBindingReference(fixture, piece.pieceId, reference);
    const high = guide && patternBindingReference(fixture, piece.pieceId, guide);
    const end = draft.height
      ? draft.end
      : !!(high && shoulder?.shoulder && dist(high.points[0], shoulder.shoulder) < 0.05);
    const at = end ? high?.points.at(-1) : high?.points[0];
    const target = geometry?.target ?? originalPoint;
    const drop = target && at ? at.y - target.y : 120;
    const foot =
      guide &&
      resolvePointLineBinding(
        rail,
        {
          station: { unit: 'mm', value: 0 },
          offsetMm: 0,
          level: { reference: guide, dropMm: drop, end: end || undefined },
        },
        high,
      );
    const across =
      target && foot
        ? target.x - foot.base.x
        : foot && piece.cameraMm.minX + piece.cameraMm.maxX < 2 * foot.base.x
          ? -60
          : 60;
    change({
      two: true,
      direction: undefined,
      reverseDirection: undefined,
      reference,
      height: guide,
      end,
      drop: String(Number(Math.abs(drop).toFixed(4))),
      down: drop >= 0,
      side: across < 0 ? -1 : 1,
      offset: String(Number(Math.abs(across).toFixed(4))),
      translate:
        draft.translate || !!(mark && mark.points.length > 1 && !mark.pointBindings?.length),
    });
  }
  const guideRow = (vertical: boolean) => {
    if (!draft) return null;
    const picking = pickOnCanvas && pickHeight === vertical;
    const key = vertical ? heightKey : knownReference;
    const label = vertical ? 'Height from' : 'Across from';
    const amount = vertical ? 'Vertical distance (mm)' : 'Horizontal distance (mm)';
    return (
      <div className='col-span-full grid min-w-0 items-center gap-2 grid-cols-3 @min-[36rem]:grid-cols-[minmax(0,1fr)_auto_8rem_6rem_7rem]'>
        <label className='col-span-2 @min-[36rem]:col-span-1 flex min-w-0 items-center gap-2'>
          <span className='hidden w-22 shrink-0 @min-[45rem]:inline'>{label}</span>
          <Select
            native
            className={field + ' min-w-0 flex-1'}
            aria-label={label}
            value={key ?? ''}
            onChange={(event) => {
              const ref = referenceOptions.find(
                (o) => o.key === event.currentTarget.value,
              )?.reference;
              setPickOnCanvas(false);
              if (vertical) change({ height: ref, end: false });
              else chooseReference(ref);
            }}
          >
            <option value=''>Choose line</option>
            {key && !referenceOptions.some((o) => o.key === key) && (
              <option value={key}>
                {(vertical ? height : source) ? 'Saved span' : 'Missing line'}
              </option>
            )}
            {referenceOptions.map((o) => (
              <option
                key={o.key}
                value={o.key}
                disabled={o.key === (vertical ? knownReference : heightKey)}
              >
                {o.label}
              </option>
            ))}
          </Select>
        </label>
        <Button
          type='button'
          size='xs'
          variant={picking ? 'main' : 'secondary'}
          aria-label={vertical ? 'Pick height on pattern' : 'Pick across on pattern'}
          aria-pressed={picking}
          onClick={() => {
            setPickHeight(vertical);
            setPickOnCanvas(!picking);
            setError('');
          }}
        >
          {picking ? 'Picking…' : 'Pick'}
        </Button>
        {vertical ? (
          <Select
            native
            className={field}
            disabled={!start || !finish}
            aria-label='Measure height from'
            value={draft.end ? 'end' : 'start'}
            onChange={(e) => change({ end: e.currentTarget.value === 'end' })}
          >
            <option value='start'>{start && finish ? endName(start, finish) : 'Choose end'}</option>
            <option value='end'>{start && finish ? endName(finish, start) : 'Other end'}</option>
          </Select>
        ) : (
          <span />
        )}
        <Select
          native
          className={field}
          aria-label={vertical ? 'Vertical direction' : 'Horizontal direction'}
          value={(vertical ? draft.down : draft.side > 0) ? 'plus' : 'minus'}
          onChange={(e) =>
            change(
              vertical
                ? { down: e.currentTarget.value === 'plus' }
                : { side: e.currentTarget.value === 'plus' ? 1 : -1 },
            )
          }
        >
          <option value='plus'>{vertical ? 'Down' : 'Right'}</option>
          <option value='minus'>{vertical ? 'Up' : 'Left'}</option>
        </Select>
        <label className='flex items-center gap-1 min-w-0'>
          <Input
            aria-label={amount}
            className={field + ' min-w-0 text-right'}
            inputMode='decimal'
            value={vertical ? draft.drop : draft.offset}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              const value = event.currentTarget.value.replace(',', '.');
              if (/^\d*\.?\d*$/.test(value)) change(vertical ? { drop: value } : { offset: value });
            }}
          />
          mm
        </label>
      </div>
    );
  };
  const pendingPair =
    !!mate && (Number(draft?.station) !== prior?.station.value || !!draft?.pairOrigins);
  const controls = draft && (
    <form
      aria-label='Link point'
      className={
        'pointer-events-auto @container flex min-h-0 w-full min-w-0 flex-col bg-bgColor text-control' +
        touchPanel
      }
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
        <div className='col-span-full flex flex-wrap items-center gap-2'>
          <strong className='mr-auto'>
            {pair && mark
              ? labelForMark(mark, 0) + ' · ' + (gradeSize ?? fixture.projection.sizeToken)
              : gradeSize
                ? (pieceLabels.get(draft.pieceId) ?? 'Position') + ' · ' + gradeSize
                : 'Link point'}
          </strong>
          {mate && !gradeSize && (
            <Button
              type='button'
              variant='underline'
              size='xs'
              disabled={pendingPair}
              aria-expanded={chooseTarget && !pendingPair}
              onClick={() => setChooseTarget(!chooseTarget)}
            >
              Choose mark
            </Button>
          )}
          {!pair &&
            ['Along line', 'Two guides'].map((name, i) => (
              <Button
                key={name}
                type='button'
                size='xs'
                variant={draft.two === !!i ? 'main' : 'secondary'}
                aria-pressed={draft.two === !!i}
                onClick={() => switchMode(!!i)}
              >
                {name}
              </Button>
            ))}
        </div>
        {mate && (gradeSize || !chooseTarget || pendingPair) ? null : gradeSize ? (
          <strong data-position-target='' className='self-center truncate'>
            {mark?.text?.trim() ||
              (mark?.mode === 'drill'
                ? 'Landmark'
                : mark?.mode === 'line'
                  ? 'Internal line'
                  : 'Internal shape')}
          </strong>
        ) : (
          <div className='grid grid-cols-2 items-end gap-2'>
            <label className='grid min-w-0 gap-1'>
              Pattern piece
              <Select
                native
                ref={pieceInput}
                aria-label='Pattern piece'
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
                aria-label='Target'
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
        )}
        {mark && mark.points.length > 1 && mark.internalRecipe?.kind !== 'pocket' && (
          <div className='grid grid-cols-2 items-end gap-2'>
            <label className='grid min-w-0 gap-1'>
              {namedCorners ? 'Anchor corner' : orientable ? 'Anchor end' : 'Control point'}
              <Select
                native
                aria-label={orientable ? 'Anchor end' : undefined}
                className={field}
                value={draft.index}
                onChange={(event) => {
                  const index = Number(event.currentTarget.value);
                  const next = createDraft(draft.pieceId, mark, index);
                  alternate.current = undefined;
                  if (direction || (draft.two && !next.reference)) {
                    change({ index });
                    return;
                  }
                  change({
                    ...next,
                    reference: next.reference ?? draft.reference,
                    side: next.reference ? next.side : draft.side,
                  });
                }}
              >
                {mark.points.map((_, index) => (
                  <option key={index} value={index}>
                    {namedCorners?.[index] ??
                      (orientable ? (index ? 'End' : 'Start') : 'Point ' + (index + 1))}
                  </option>
                ))}
              </Select>
            </label>
            <label className='grid min-w-0 gap-1'>
              {orientable ? 'Line alignment' : 'Move'}
              <Select
                native
                aria-label={orientable ? 'Line alignment' : undefined}
                className={field}
                value={direction ?? (draft.translate ? 'shape' : 'point')}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  const next =
                    value === 'parallel' || value === 'perpendicular' || value === 'tangent'
                      ? value
                      : undefined;
                  change({
                    translate: value !== 'point',
                    direction: next,
                    reverseDirection: next && draft.reverseDirection,
                  });
                }}
              >
                <option value='point'>This point</option>
                <option value='shape'>{orientable ? 'Keep angle' : 'Whole shape'}</option>
                {orientable && (
                  <>
                    <option value='parallel'>Parallel</option>
                    <option value='perpendicular'>Perpendicular</option>
                    <option value='tangent'>Tangent</option>
                  </>
                )}
              </Select>
            </label>
          </div>
        )}
        {mate && pair ? (
          <div
            data-match-controls=''
            className='col-span-full grid min-w-0 grid-cols-2 items-end gap-x-3 gap-y-1 @min-[30rem]:grid-cols-[1fr_1fr_minmax(7rem,0.65fr)]'
          >
            {sides.map((side) => {
              const fromEnd = draft.pairOrigins?.ends.get(side.id) ?? side.end;
              return (
                <div key={side.id} className='grid min-w-0 gap-1'>
                  <Button
                    type='button'
                    size='xs'
                    variant='underline'
                    aria-pressed={focusedSide === side.id}
                    aria-label={'Show ' + side.name}
                    className='min-w-0 justify-self-start truncate'
                    onClick={() => setFocusedSide(focusedSide === side.id ? undefined : side.id)}
                  >
                    {side.name}
                  </Button>
                  <Select
                    native
                    className={field}
                    aria-label={'Measure ' + side.name + ' from'}
                    value={fromEnd ? 'end' : 'start'}
                    onChange={(event) => {
                      const end = event.currentTarget.value === 'end';
                      const ends = new Map(draft.pairOrigins?.ends);
                      if (end === side.end) ends.delete(side.id);
                      else ends.set(side.id, end);
                      change({ pairOrigins: ends.size ? { group: pair.group, ends } : undefined });
                      if (focusedSide && focusedSide !== side.id) {
                        setFocusedSide(undefined);
                      }
                    }}
                  >
                    <option value='start'>From {side.options[0].toLowerCase()}</option>
                    <option value='end'>From {side.options[1].toLowerCase()}</option>
                  </Select>
                </div>
              );
            })}
            <label className='col-span-full grid min-w-0 gap-1 @min-[30rem]:col-span-1'>
              <span className='flex min-h-8 items-center [@media(pointer:coarse)]:min-h-11'>
                Distance (mm)
              </span>
              <Input
                aria-label='Distance on both pieces (mm)'
                className={field}
                inputMode='decimal'
                value={draft.station}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const station = e.currentTarget.value.replace(',', '.');
                  if (/^\d*\.?\d*$/.test(station)) change({ station });
                }}
              />
            </label>
            {draft.pairOrigins && rowCount > 1 && (
              <span className='col-span-full' role='status'>
                {sides
                  .filter((s) => draft.pairOrigins?.ends.has(s.id))
                  .map((s) => s.name)
                  .join(' · ')}{' '}
                · Reversing all {rowCount} marks
              </span>
            )}
          </div>
        ) : draft.two ? (
          <>
            {guideRow(false)}
            {guideRow(true)}
          </>
        ) : (
          <>
            <div className='grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2'>
              <label className='grid min-w-0 gap-1'>
                Reference line
                <Select
                  native
                  className={field}
                  value={knownReference ?? ''}
                  onChange={(event) =>
                    chooseReference(
                      referenceOptions.find(({ key }) => key === event.currentTarget.value)
                        ?.reference,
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
                variant={pickOnCanvas ? 'main' : 'secondary'}
                className='min-h-8'
                aria-label={pickOnCanvas ? 'Cancel picking line' : 'Pick line on pattern'}
                aria-pressed={pickOnCanvas}
                onClick={() => {
                  setError('');
                  setPickOnCanvas((active) => !active);
                }}
              >
                {pickOnCanvas ? 'Picking' : 'Pick'}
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
                              (unit === 'mm'
                                ? (value * length) / 100
                                : (value * 100) / length
                              ).toFixed(4),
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
                  aria-label={draft.stationUnit === 'ratio' ? 'Position (%)' : 'Distance (mm)'}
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
              {direction !== 'tangent' && (
                <>
                  <label className='grid min-w-0 gap-1'>
                    Offset (mm)
                    <Input
                      aria-label='Offset (mm)'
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
                </>
              )}
              {direction && (
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  aria-pressed={!!draft.reverseDirection}
                  onClick={() =>
                    change({ reverseDirection: draft.reverseDirection ? undefined : true })
                  }
                >
                  Reverse line
                </Button>
              )}
            </div>
          </>
        )}
        {draft.translate && mark?.pointBindings?.some(({ index }) => index !== draft.index) && (
          <p className='col-span-full'>Moving the whole shape replaces its other point links.</p>
        )}
        {geometry && !draft.two && !mate && (
          <p className='col-span-full tabular-nums @min-[36rem]:col-span-1 @min-[36rem]:self-center'>
            {draft.fromEnd
              ? mm(geometry.lengthMm - geometry.stationMm) + ' from end'
              : 'At ' + mm(geometry.stationMm)}{' '}
            of {mm(geometry.lengthMm)}
            {direction && candidatePath.length === 2
              ? ' · Line length ' + mm(dist(candidatePath[0]!, candidatePath[1]!))
              : ' · Offset ' + mm(Math.abs(Number(draft.offset)))}
          </p>
        )}
      </div>
      {feedback && (
        <p className='shrink-0 px-2 py-1 md:px-3' role='alert'>
          {feedback}
        </p>
      )}
      <footer className={canvasPanelFooterClass}>
        {prior && (
          <Button
            type='button'
            size='xs'
            variant='underline'
            className='min-h-8 mr-auto'
            disabled={pendingPair}
            onClick={unlink}
          >
            {pair
              ? marks.filter((m) => m.stationPair?.group === pair.group).length > 2
                ? 'UNPAIR ROWS'
                : 'UNPAIR'
              : 'Unlink'}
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
          disabled={!candidate || Boolean(validationError) || (!!pair && !pendingPair)}
        >
          {pair
            ? draft.pairOrigins && rowCount > 1
              ? 'APPLY TO ROWS'
              : 'MOVE BOTH'
            : 'Apply link'}
        </Button>
      </footer>
    </form>
  );
  const otherRows = (pieceId: string, unit: number) =>
    rowPreview
      .filter((r) => r.pieceId === pieceId)
      .map(({ id, at }) => (
        <circle
          key={id}
          pointerEvents='none'
          data-pair-row={id}
          cx={at.x}
          cy={-at.y}
          r={4 * unit}
          fill='var(--color-highlightColor)'
        />
      ));
  const savedDot = (
    point: ShirtPoint | undefined,
    next: ResolvedBinding | undefined,
    unit: number,
  ) =>
    point &&
    (!mate || !next || dist(point, next.target) > 10 * unit) && (
      <circle
        data-binding-original-point=''
        pointerEvents='none'
        cx={point.x}
        cy={-point.y}
        r={4.5 * unit}
        fill='var(--color-bgColor)'
        stroke='var(--color-textColor)'
        strokeDasharray='2 2'
        vectorEffect='non-scaling-stroke'
      />
    );
  return {
    active: Boolean(draft),
    previewedPair:
      mark && mate && pairedGeometry && geometry && !validationError
        ? new Set([mark.id, mate.id, ...rowPreview.map((r) => r.id)])
        : undefined,
    pairPieceIds: sides.map((s) => s.id),
    focusedSide,
    pickOnCanvas,
    begin,
    cancel,
    pick,
    controls,
    focus: () =>
      (!pieceInput.current
        ? fields.current?.querySelector<HTMLElement>(
            mate && window.matchMedia('(pointer: coarse)').matches
              ? '[data-match-controls] button'
              : '[data-match-controls] input,button[aria-pressed=true]',
          )
        : pieceInput.current
      )?.focus({ preventScroll: true }),
    overlay: (pieceId: string, unit: number) =>
      mate?.pieceId === pieceId && pairedGeometry ? (
        <>
          {otherRows(pieceId, unit)}
          {savedDot(patternMarkControls(fixture, mate).points[0], pairedGeometry, unit)}
          <BindingOverlay
            geometry={pairedGeometry}
            unit={unit}
            preview
            markId={mate.id}
            measureFromEnd={pairedEnd(mate)}
            center={fixture.pieces.find((p) => p.pieceId === mate.pieceId)?.sourceCenterMm}
          />
        </>
      ) : draft?.pieceId === pieceId &&
        (geometry || originalPoint || (draft.two && (source || height))) ? (
        <>
          {otherRows(pieceId, unit)}
          {draft.two && !geometry && (
            <g
              pointerEvents='none'
              fill='none'
              stroke='var(--color-highlightColor)'
              strokeWidth={2}
            >
              {[source, height].map(
                (path, i) =>
                  path && (
                    <polyline
                      key={i}
                      points={path.points.map(({ x, y }) => x + ',' + -y).join(' ')}
                      vectorEffect='non-scaling-stroke'
                    />
                  ),
              )}
              {start && finish && (
                <circle
                  cx={(draft.end ? finish : start).x}
                  cy={-(draft.end ? finish : start).y}
                  r={4 * unit}
                  fill='var(--color-bgColor)'
                  vectorEffect='non-scaling-stroke'
                />
              )}
            </g>
          )}
          {followers.map(({ id, path }) =>
            path.length === 1 ? (
              <circle
                key={id}
                pointerEvents='none'
                cx={path[0].x}
                cy={-path[0].y}
                r={3 * unit}
                fill='var(--color-highlightColor)'
              />
            ) : (
              <polyline
                key={id}
                pointerEvents='none'
                points={path.map(({ x, y }) => x + ',' + -y).join(' ')}
                fill='none'
                stroke='var(--color-highlightColor)'
                strokeWidth={2}
                vectorEffect='non-scaling-stroke'
              />
            ),
          )}
          {direction && candidatePath.length === 2 && (
            <polyline
              pointerEvents='none'
              points={candidatePath.map(({ x, y }) => x + ',' + -y).join(' ')}
              fill='none'
              stroke='var(--color-bgColor)'
              strokeWidth={5}
              strokeLinecap='round'
              vectorEffect='non-scaling-stroke'
            />
          )}
          {candidatePath.length > 1 && (
            <polyline
              data-linked-shape-preview=''
              pointerEvents='none'
              points={candidatePath.map(({ x, y }) => x + ',' + -y).join(' ')}
              fill='none'
              stroke={direction ? 'var(--color-highlightColor)' : '#185596'}
              strokeWidth={direction ? 2.5 : 2}
              strokeLinecap='round'
              vectorEffect='non-scaling-stroke'
            />
          )}
          {savedDot(originalPoint, geometry, unit)}
          {geometry && (
            <BindingOverlay
              geometry={geometry}
              unit={unit}
              preview
              measureFromEnd={mate && mark ? pairedEnd(mark) : undefined}
              center={piece?.sourceCenterMm}
            />
          )}
        </>
      ) : null,
  };
}

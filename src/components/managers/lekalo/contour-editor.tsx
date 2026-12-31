import { stitchCorner } from './grading/contour-ruler';
import { prepareWalk } from './desk-align';
import { seamWalkContact } from './seam-walk';
import { AtDrawing } from './canvas-input';
import { v4 as uuidv4 } from 'uuid';
import { CurveComb, useRail, type EditTool, type HandTool } from './contour-rail';

import { removalDeviation } from './contour-cubic';
import { claimContact, DeskState, DeskHeader, DeskNavigation, Surface } from './desk-surface';
import { snapScene, snapMove, type Snap } from './internal-snap';
import { DeskTools, type DeskTool } from './desk-tools';
import { inventory, sources, internalFrame } from './internal-model';
import { boundaryReferencePath, type BoundaryReference } from './point-line-binding';
import { FineMove } from './touch-actions';
import { useCadKeyboardHints } from './use-cad-keyboard-hints';
import { ConstructionInk, Constraints } from './desk-constraints';
import { assertRules } from './desk-rules';
import { RulerContext, useDeskRuler } from './desk-ruler';
import { HandEditor } from './hand-editor';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Input,
  CheckboxCommon,
  Close,
  CheckIcon,
  EnterFullScreenIcon,
  BorderDashedIcon,
  DotsHorizontalIcon,
} from 'ui';
import { Command, Fields, DetailView, type NumberField } from './contour-controls';
import {
  directions,
  offsetRun,
  locateOnRun,
  stitchingRun,
  type Direction,
} from './contour-relative';
import { CadTablePieceFeatureMarks } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import { notchCutSpan, markPath } from './pattern-marks';
import { pathOf } from 'lib/grade-map/geom';
import { dist } from 'lib/grade-map/geom';
import { footOnSegment } from 'lib/pattern-import/semantics/geom';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { DraftShape } from './contour-draft';
import { ContourAllowance } from './contour-allowance';
import { EdgeAllowance, type EdgePreview } from './grading/edge-allowance';
import type { ContourOperation } from './contour-session';
import type { ContourRuler, RulerReading } from './grading/contour-ruler';
import { moveMeasuredNotch } from './grading/measured-notch';
import { rulerNotchIssue, rulerReference } from './grading/ruler-notch';
import { gradeLocation } from './grading/contour-resume';
import { ContourDesk, type Entry, type DeskBinding } from './contour-desk';
import { seamLabel, namedSeam, seamBrief, PairPreview, PairTable } from './contour-pair';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import {
  canvasHandleRadius,
  spacedCanvasPoints,
} from './vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { edgeLengthSpan, type EdgeLengthAnchor } from './edge-length';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { WorkspaceOutlineCurve } from './workspace-pieces';
import { type ShirtPieceEdit, mapShirtPiece } from './piece-edits';
import { stitchPiece, motionPoints, bindCut } from './contour-stitch';
import { shownPrecisionCut } from './precision-pattern-preview';
import {
  importedOutlineCurves,
  displayedOutlineCurves,
  gripsAtStation,
} from './imported-outline-curves';
import {
  contourRuns,
  alongOutline,
  moveStations,
  normalDelta,
  outwardNormal,
  contourCrossing,
  zoneLimit,
  ringDistances,
  constrainHandle,
  oppositeHandle,
  handleMove,
  type Handle,
  type Reach,
} from './contour-geometry';
import {
  measured as seamMeasurements,
  ContourReport,
  ReviewNotes,
  type ContourPlan,
  coords,
  mm,
  signed,
  useContourReview,
  type PrepareContour,
  type Proposal,
} from './contour-review';

type Piece = ShirtFixture['pieces'][number];
type Point = ShirtPoint;
type Edge = { index: number; ratio: number; startId: string; endId: string };
export type ContourSelection = { selection: Selection; at?: string; next?: string };
type Selection = { ids: string[]; edge?: Edge; chain?: [string, string] };
type CurveGrip = { curve: WorkspaceOutlineCurve; handle: Handle; anchor: Point; vertexId: string };
type Hit =
  | { kind: 'point'; id: string }
  | { kind: 'edge'; edge: Edge }
  | { kind: 'handle'; grip: CurveGrip }
  | { kind: 'zone'; side: keyof Reach }
  | { kind: 'box' };
type Gesture = {
  hit: Hit;
  started: number;
  pointerId: number;
  client: Point;
  from: Point;
  matrix: DOMMatrix;
  selection: Selection;
  additive: boolean;
  touch: boolean;
  old: Selection;
  initialReach: Reach;
  restoreRange?: () => void;
  resume?: {
    draft: Draft;
    tab: Tab;
    absolute: boolean;
    polar?: { length: string; angle: string };
    direction?: Point;
    error: string;
  };
  moved?: boolean;
  held?: boolean;
  timer?: number;
};
type Tab = 'move' | 'zone' | 'length' | 'curve' | 'along';
type Panel =
  | 'delete'
  | 'actions'
  | 'boundary'
  | 'edge-allowance'
  | 'allowance'
  | 'linked'
  | 'pick'
  | 'constraints'
  | 'select'
  | 'pieces'
  | 'motion'
  | 'range'
  | 'handle'
  | 'mode'
  | 'anchor'
  | 'origin'
  | 'table'
  | 'seams';
type Draft = {
  proposal: Proposal;
  delta: Point;
  cursor?: Point;
  grips?: { grip: CurveGrip; to: Point }[];
};
type Props = {
  dxfSource?: import('./export-project').ShirtDxfSource;
  initialInternal?: boolean;
  initialDetail?: Point;
  poms: readonly import('./points-of-measure').ShirtPom[];
  grades?: import('./hand-grades').GradeReader;
  projectName: string;
  pieces: { id: string; label: string }[];
  onPiece: (id: string) => void;
  initialVertex?: string;
  initialLine?: ContourRuler;
  pairedLine?: ContourRuler;
  origin?: import('./contour-session').GradeOrigin;
  originName?: string;
  onGradeRuler?: (origin: import('./contour-session').GradeOrigin) => void;
  resumeGrade?: (link: import('./contour-session').GradeOrigin, raw: string) => void;
  gradeSize?: string;
  gradeLabels?: ReadonlyMap<string, string>;
  onGradePoint?: (vertex: string, reading?: RulerReading) => void;
  onFit: () => void;
  onExit: () => void;
  undo?: () => void;
  redo?: () => void;
  original: Piece;
  displayed: Piece;
  edit: ShirtPieceEdit;
  unit: number;
  canvas: HTMLDivElement | null;
  fixture: ShirtFixture;
  skipped: ReadonlySet<string>;
  begin: () => ContourPlan;
  resolve: (
    id: string,
    plan: ContourPlan,
  ) => Pick<Props, 'original' | 'displayed' | 'authored' | 'imported' | 'edit'>;
  tolerance: import('./contour-seams').Tolerance;
  authored?: readonly WorkspaceOutlineCurve[];
  imported: readonly WorkspaceOutlineCurve[];
};
type EditingProps = Props & {
  plan: ContourPlan;
  prepare: PrepareContour;
  operate: (op: ContourOperation) => void;
  previewDelete: (key: string) => ReturnType<Props['begin']>;
  canDelete: (key: string) => boolean;
  stage: DeskBinding['stage'];
};
const empty: Selection = { ids: [] };
const zero = { x: 0, y: 0 };
const axes: Record<string, Point> = {
  ArrowDown: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
const val = (x: number) => String(Number(x.toFixed(3)));
const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : NaN);
const plus = (p: Point, d: Point) => ({ x: p.x + d.x, y: p.y + d.y });
function local(client: Point, matrix: DOMMatrix) {
  const pt = new DOMPoint(client.x, client.y).matrixTransform(matrix);
  return { x: pt.x, y: -pt.y };
}
export function ShirtPieceHandles(props: Props) {
  const root = useMemo(() => props.begin(), [props.fixture]);
  const originName = useMemo(
    () =>
      props.origin?.view.ruler
        ? gradeLocation({ root, source: props.fixture }, props.origin)?.name
        : undefined,
    [props.origin, props.fixture, root],
  );
  if (!props.canvas) return null;
  return (
    <ContourDesk
      dxfSource={props.dxfSource}
      initialInternal={props.initialInternal}
      initialDetail={props.initialDetail}
      grades={props.grades}
      poms={props.poms}
      first={props.displayed.pieceId}
      origin={props.origin}
      returnToPiece={props.onPiece}
      resumeGrade={props.resumeGrade}
      root={root}
      canvas={props.canvas}
      unit={props.unit}
      current={props.fixture}
      skipped={props.skipped}
      tolerance={props.tolerance}
      labels={props.pieces}
      exit={props.onExit}
      editor={(binding, unit) => {
        const { plan, active, session } = binding;
        const geometry = plan.geometry!;
        const authored = geometry.pieces.find((p) => p.id === active);
        return (
          <ContourEditor
            key={JSON.stringify([active, props.initialVertex])}
            {...props}
            originName={originName}
            pairedLine={binding.ruler?.line}
            {...(session ? props.resolve(active, plan) : {})}
            initialVertex={props.origin?.pieceId === active ? props.origin.vertex : undefined}
            initialLine={
              !session && props.origin?.pieceId === active ? props.initialLine : undefined
            }
            gradeLabels={
              active === (props.origin?.pieceId ?? props.displayed.pieceId)
                ? props.gradeLabels
                : undefined
            }
            desk={session ? binding : undefined}
            openDesk={binding.join}
            openLines={binding.openLines}
            nativeIds={binding.nativeIds}
            selections={binding.selections}
            enterEdge={binding.enterEdge}
            covered={binding.covered}
            stage={binding.stage}
            unit={unit}
            fixture={session ? plan.candidate : props.fixture}
            onPiece={session ? binding.select : props.onPiece}
            onExit={binding.leave}
            onFit={session && binding.linked ? binding.fit : props.onFit}
            undo={session ? binding.undo : props.undo}
            redo={session ? binding.redo : props.redo}
            plan={plan}
            prepare={(proposal) => {
              const result = plan.propose!(active, proposal);
              assertRules(result.candidate, plan.rules, plan.poms);
              return result;
            }}
            operate={(operation) => binding.stage([{ pieceId: active, operation }])}
            previewDelete={(key) => plan.operate!(active, { kind: 'delete', key })}
            canDelete={(key) =>
              (authored && !authored.sewing) ||
              (key.startsWith(active + ':point:') &&
                !!(
                  geometry.boundaryEdits?.some(
                    (b) =>
                      b.pieceId === active &&
                      b.role === 'sewing-boundary' &&
                      b.vertexIds.includes(key),
                  ) || geometry.outlineInsertions?.some((p) => p.pieceId === active && p.id === key)
                ))
            }
          />
        );
      }}
    />
  );
}
function endpointNames(a: Point, b: Point) {
  const horizontal = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
  if (dist(a, b) < 0.001) return ['start', 'end'];
  return horizontal
    ? a.x < b.x
      ? ['left', 'right']
      : ['right', 'left']
    : a.y > b.y
      ? ['top', 'bottom']
      : ['bottom', 'top'];
}
const editObstacles =
  '[data-point-caption],[data-draft-curve-handle],[data-edge-dimension],[data-selected-edge-end],[data-contour-tools] > [role=alert]';

function outlineDirection(p: Point, q: Point) {
  const i = (Math.round(Math.atan2(q.y - p.y, q.x - p.x) / (Math.PI / 4)) + 8) % 8;
  return ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'][i]!;
}
function MoveDirections({
  direction,
  select,
  nudge,
  close,
  title,
}: {
  direction?: Direction;
  select: (name: Direction) => void;
  nudge?: (delta: Point) => void;
  close?: () => void;
  title: string;
}) {
  // A fresh menu always starts in manual entry, including after a one-tap move.
  const [step, setStep] = useState<1 | 5>();
  const amount = nudge && step;
  return (
    <>
      {(nudge || close) && (
        <div className='flex items-center justify-between'>
          {nudge ? (
            <div role='group' aria-label='Move distance' className='flex flex-1'>
              <Command pressed={!step} onClick={() => setStep(undefined)}>
                Enter distance
              </Command>
              {([1, 5] as const).map((mm) => (
                <Command key={mm} pressed={step === mm} onClick={() => setStep(mm)}>
                  {mm} mm
                </Command>
              ))}
            </div>
          ) : (
            <span className='pl-2'>{title}</span>
          )}
          {close && <Close aria-label='Close movement options' onClick={close} />}
        </div>
      )}
      <div data-move-directions='' className='grid grid-cols-2 border-y border-borderColor'>
        {(['Down', 'Up', 'Left', 'Right'] as const).map((name, i) => (
          <Command
            key={name}
            label={amount ? 'Move ' + name.toLowerCase() + ' ' + amount + ' mm' : name}
            pressed={amount ? undefined : direction === name}
            onClick={() => {
              if (!amount || !nudge) return select(name);
              const axis = directions[name];
              nudge({ x: axis.x * amount, y: axis.y * amount });
            }}
          >
            {['↓', '↑', '←', '→'][i]} {name}
            {amount && ' ' + amount + ' mm'}
          </Command>
        ))}
      </div>
    </>
  );
}

function ContourEditor({
  desk,
  openDesk,
  openLines,
  nativeIds,
  selections,
  enterEdge,
  covered,
  projectName,
  pieces,
  onPiece,
  initialVertex,
  pairedLine,
  initialLine,
  origin: gradeOrigin,
  originName,
  onGradeRuler,
  gradeSize,
  gradeLabels,
  onGradePoint,
  onFit,
  onExit,
  undo,
  redo,
  original: cutOriginal,
  displayed: cutDisplayed,
  edit,
  unit,
  canvas,
  fixture,
  skipped,
  tolerance,
  plan,
  prepare,
  authored: cutAuthored,
  imported: cutImported,
  operate,
  stage,
  canDelete,
  previewDelete,
}: EditingProps & {
  desk?: DeskBinding;
  openLines: (reference?: BoundaryReference, focus?: string, tool?: DeskTool) => void;
  nativeIds: Map<string, string>;
  selections: Map<string, ContourSelection>;
  enterEdge?: Point & { inverse?: DOMMatrix };
  covered: boolean;
  openDesk?: (entry: Entry) => void;
}) {
  const keyboardHints = useCadKeyboardHints();
  const touch = useMediaQuery('(any-pointer: coarse)');
  const [projected, setProjected] = useState<{
    cut: readonly Point[];
    section?: Point[];
    caption: string;
  }>();
  const rail = useRail();
  const [hand, setHand] = useState<HandTool>();
  const [preserve, setPreserve] = useState(true);
  const [limitText, setLimitText] = useState('0.25');

  const [edgePreview, setEdgePreview] = useState<EdgePreview>();
  const [cutId, setCutId] = useState<string | undefined>(
    initialVertex ? cutDisplayed.pieceId : undefined,
  );

  const net =
    fixture.authoredAllowances?.has(cutDisplayed.pieceId) ||
    fixture.authoredFinishes?.has(cutDisplayed.pieceId);
  const cutMode = !net && cutId === cutDisplayed.pieceId;
  const inner = useMemo(() => stitchPiece(fixture, cutDisplayed), [fixture, cutDisplayed]);
  const stitch = cutMode ? undefined : inner;
  const displayed = stitch ?? cutDisplayed,
    original = stitch ?? cutOriginal;
  const authored = stitch ? undefined : cutAuthored;
  const imported = useMemo(
    () => (stitch ? importedOutlineCurves(stitch, stitch) : cutImported),
    [stitch, cutImported],
  );
  function onInsert(i: number, ratio: number) {
    const seed = uuidv4();
    operate({ kind: 'split', start: vertices[i]!.vertexId, ratio, sewing: !!stitch, seed });
    return id + ':point:' + seed;
  }
  const onRound = (start: string) =>
    operate({ kind: 'smooth', start, sewing: !!stitch, seed: uuidv4() });
  const onDelete = (key: string) => operate({ kind: 'delete', key });
  const onNotch = (at: Point) => operate({ kind: 'notch', at, id: uuidv4() });
  const vertices = displayed.contours[0].vertices;
  const count = vertices.length;
  const id = displayed.pieceId;
  const indexById = useMemo(() => new Map(vertices.map((v, i) => [v.vertexId, i])), [vertices]);
  const indexOf = (key: string) => indexById.get(key) ?? -1;
  const curves = useMemo(
    () => (authored?.length ? displayedOutlineCurves(original, displayed, authored) : imported),
    [original, displayed, authored, imported],
  );
  const runs = useMemo(() => contourRuns(vertices, curves), [vertices, curves]);
  const deskState = useContext(DeskState)!;
  const surface = useContext(Surface);
  const [selection, setSelection] = useState<Selection>(() => {
    if (!enterEdge && initialLine && !stitch)
      return {
        ids: initialLine.ids,
        edge: {
          startId: initialLine.start.vertex,
          endId: initialLine.end.vertex,
          index: indexOf(initialLine.start.vertex),
          ratio: 0,
        },
      };
    if (!enterEdge && !stitch && initialVertex && indexOf(initialVertex) >= 0)
      return { ids: [initialVertex] };
    if (!enterEdge) {
      const saved = selections.get(id);
      if (!saved || saved.selection.ids.some((key) => indexOf(key) < 0)) return empty;
      const { selection: old, at, next } = saved;
      if (!old.edge) return old;
      const index = at ? indexOf(at) : -1;
      if (index < 0 || vertices[(index + 1) % count]?.vertexId !== next) return empty;
      return { ...old, edge: { ...old.edge, index } };
    }
    let best = Infinity,
      at = 0;
    for (let i = 0; i < vertices.length; i++) {
      const d = footOnSegment(
        enterEdge,
        vertices[i]!.pointMm,
        vertices[(i + 1) % count]!.pointMm,
      ).d;
      if (d < best) {
        best = d;
        at = i;
      }
    }
    if (deskState.points) {
      const closest = vertices.reduce((a, b) =>
        dist(a.pointMm, enterEdge) < dist(b.pointMm, enterEdge) ? a : b,
      );
      if (dist(closest.pointMm, enterEdge) <= unit * 10) return { ids: [closest.vertexId] };
    }
    const edge = edgeAt(at, enterEdge);
    return { edge, ids: range(edge.startId, edge.endId) };
  });
  useLayoutEffect(() => {
    const i = selection.edge?.index;
    selections.set(id, {
      selection,
      at: i === undefined ? undefined : vertices[i]?.vertexId,
      next: i === undefined ? undefined : vertices[(i + 1) % count]?.vertexId,
    });
  }, [id, selection, selections, vertices, count]);
  const innerPaths = useMemo(() => {
    if (!plan.internal) return [];
    const { source, marks } = plan.internal;
    const frame = internalFrame(source, marks);
    return inventory(sources(source, nativeIds), marks, id).flatMap(({ mark }) => {
      const path = markPath(frame, mark);
      return path.length ? [{ id: mark.id, path }] : [];
    });
  }, [plan.internal, id, nativeIds]);
  const scene = useMemo(() => {
    if (!plan.internal) return;
    const { source, marks } = plan.internal;
    const frame = internalFrame(source, marks);
    return snapScene(
      frame,
      id,
      inventory(sources(source, nativeIds), marks, id),
      vertices.map((v) => v.pointMm),
    );
  }, [plan.internal, id, nativeIds, vertices]);
  const magnets = useMemo(() => {
    if (!scene) return;
    // The moving seam and its derived cut edge must never attract themselves.
    return {
      spots: scene.spots.filter((s) => s.id || s.label === 'Notch'),
      rails: scene.rails.filter((r) => r.id || r.label === 'Fold'),
    };
  }, [scene]);
  const [magnet, highlightSnap] = useState<Snap>();
  const [multi, setMulti] = useState(false);
  const [absolute, setAbsolute] = useState(false);
  const [normal, setNormal] = useState(false);
  const [direction, setDirection] = useState<Direction | undefined>(() =>
    selection.ids.length ? (selection.edge || selection.chain ? 'Outside' : 'Down') : undefined,
  );
  const [fromEnd, setFromEnd] = useState(initialLine?.fromEnd ?? false);
  const [sewing, setSewing] = useState(initialLine?.reading.stitching ?? false);
  const [arcText, setArcText] = useState(initialLine ? String(initialLine.reading.mm) : '');
  const [lengthDelta, setLengthDelta] = useState(false);
  const [raw, setRaw] = useState(false);
  const [single, setSingle] = useState(false);
  const smoothPreview = useRef<string | undefined>(undefined);
  const [smooth, setSmooth] = useState<ReadonlySet<string>>(new Set());
  const [locked, setLocked] = useState(false);
  const [hover, setHover] = useState<Edge>();
  const [tab, setTab] = useState<Tab>(initialLine ? 'along' : 'move');
  const draftLine = desk?.ruler?.line;
  const namedLine = pairedLine ?? initialLine;
  const pairedCorner = useMemo(
    () =>
      !net && inner && namedLine && initialVertex && gradeOrigin?.view.ruler
        ? stitchCorner(
            namedLine,
            initialVertex,
            inner.contours[0].vertices,
            cutDisplayed.contours[0].vertices,
          )
        : undefined,
    [net, inner, namedLine, initialVertex, gradeOrigin, cutDisplayed],
  );
  const measuredLine =
    tab !== 'along'
      ? undefined
      : initialLine?.ids === selection.ids
        ? initialLine
        : draftLine?.ids === selection.ids
          ? draftLine
          : undefined;
  const revising = measuredLine && measuredLine === draftLine ? desk?.ruler?.id : undefined;
  const corner = measuredLine && (fromEnd ? measuredLine.end : measuredLine.start);
  const [reviewKey, setReviewKey] = useState<string>();
  const tableExit = useRef<(() => void) | undefined>(undefined);
  const [panel, setPanel] = useState<Panel>();
  const bottomControls = useMediaQuery(
    '(max-width: 37.49rem), (max-height: 31.25rem) and (max-width: 60rem) and (any-pointer: coarse)',
  );
  const inlineMotion = panel === 'motion' && !bottomControls;
  const allowancePanel = panel === 'allowance' || panel === 'edge-allowance';
  const atSelection =
    !bottomControls &&
    panel &&
    (allowancePanel || ['pick', 'handle', 'range', 'mode', 'actions'].includes(panel));
  const [pad, setPad] = useState<number>();
  const [right, setRight] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [addPick, setAddPick] = useState(false);
  const [linked, setLinked] = useState(false);
  const [beyond, setBeyond] = useState(false);
  const [rangeText, setRangeText] = useState<Partial<Record<keyof Reach, string>>>({});
  const [handleIndex, setHandleIndex] = useState(0);
  const [polar, setPolar] = useState<{ length: string; angle: string }>();
  const [baseline, setBaseline] = useState<{
    reach: Reach;
    single: boolean;
    linked: boolean;
    beyond: boolean;
  }>();
  const [draft, setDraft] = useState<Draft>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [distance, setDistance] = useState('');
  const [typed, setTyped] = useState({ x: '', y: '' });
  const [length, setLength] = useState<string>();
  const [anchor, setAnchor] = useState<EdgeLengthAnchor>('start');
  const [keep, setKeep] = useState(false);
  const [box, setBox] = useState<Point[]>();
  const [choices, setChoices] = useState<Hit[]>([]);
  const [reach, setReach] = useState<Reach>({ before: 0, after: 0 });
  const group = useRef<SVGGElement>(null);
  const [edgeDock, setEdgeDock] = useState({ right: false, top: false });
  // Place the numeric keypad opposite the real edge, also on a rotated iPad.
  useLayoutEffect(() => {
    if (panel !== 'edge-allowance' || !namedLine || !canvas) return;
    const place = () => {
      const m = group.current?.getScreenCTM();
      const points = namedLine.stitch?.pts;
      if (!m || !points?.length) return;
      const box = canvas.getBoundingClientRect();
      const mapped = points.map((p) => new DOMPoint(p.x, -p.y).matrixTransform(m));
      const xs = mapped.map((p) => p.x),
        ys = mapped.map((p) => p.y);
      const right = Math.min(...xs) + Math.max(...xs) < box.left + box.right;
      const top = Math.min(...ys) + Math.max(...ys) > box.top + box.bottom;
      setEdgeDock((old) => (old.right === right && old.top === top ? old : { right, top }));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [panel, namedLine, canvas, unit]);
  const dock = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const pressedLine = useRef<SVGPolylineElement | null>(null);
  const lastTap = useRef<{ at: number; client: Point; edge: Edge } | undefined>(undefined);
  const arrow = useRef<{ key: string; draft: Draft } | undefined>(undefined);
  const typedDirection = useRef<Point | undefined>(undefined);
  const focusField = useRef<string | undefined>(undefined);
  const first = indexOf(selection.ids[0] ?? '');
  const last = indexOf(selection.ids.at(-1) ?? '');
  const handoff: BoundaryReference | undefined = selection.edge && {
    kind: 'boundary',
    role: stitch ? 'sewing-boundary' : 'cut-boundary',
    from: selection.edge.startId,
    to: selection.edge.endId,
  };
  const selected = new Set(selection.ids);
  const only = selection.ids.length === 1 ? vertices[first] : undefined;
  const namedVertex = stitch ? pairedCorner?.vertexId : initialVertex;
  const boundaryChoice =
    only && tab === 'move' && pairedCorner && initialVertex && only.vertexId === namedVertex;
  const deletion = useMemo(() => {
    if (panel !== 'delete' || !only) return;
    try {
      const plan = previewDelete(only.vertexId);
      const piece = plan.candidate.pieces.find((p) => p.pieceId === id);
      const path = stitch
        ? shirtStitchingContour(plan.candidate, id)
        : piece && shownPrecisionCut(plan.candidate, piece);
      if (!path?.length) throw new Error('Cannot preview this change.');
      const deviation = removalDeviation(
        vertices.map((v) => v.pointMm),
        first,
      );
      return {
        path,
        deviation,
        effects: plan.effects?.filter((e) => e.pieceId === id && !e.measurement),
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Cannot remove this point.' };
    }
  }, [panel, only?.vertexId, fixture, id]);
  const toleranceMm = Number(limitText.replace(',', '.'));
  const canRemove =
    !!deletion?.path &&
    (!preserve ||
      (!!limitText.trim() &&
        Number.isFinite(toleranceMm) &&
        toleranceMm >= 0 &&
        deletion.deviation <= toleranceMm + 1e-6));
  const ordered = !!(only || selection.chain || selection.edge);
  const limit = ordered && first >= 0 && last >= 0 ? zoneLimit(vertices, first, last) : 0;
  const cornerIds = useMemo(
    () => new Set([...runs.values()].flatMap((r) => [r.startId, r.endId])),
    [runs],
  );
  const cap = initialReach(selection, limit);
  const limits = beyond ? { before: limit, after: limit } : cap;
  const activeReach = {
    before: Math.min(reach.before, limits.before),
    after: Math.min(reach.after, limits.after),
  };
  const lengthPoints =
    selection.edge && edgeLengthSpan(vertices, selection.edge.startId, selection.edge.endId);
  const measured = lengthPoints ? polylineLength(lengthPoints.map((v) => v.pointMm)) : 0;
  const along = useMemo(() => {
    if (tab !== 'along' || first < 0 || last < 0 || first === last) return;
    const ends = [vertices[first]!.vertexId, vertices[last]!.vertexId] as const;
    const stations = edgeLengthSpan(vertices, ...ends);
    if (!stations) return;
    if (stitch) {
      return {
        stations,
        stitch:
          pathOf(
            stations.map((v) => v.pointMm),
            false,
          ) ?? undefined,
        cut: stitchingRun(stations, shownPrecisionCut(fixture, cutDisplayed)),
      };
    }
    const cut = pathOf(
      notchCutSpan(fixture, displayed, ends) ?? stations.map((v) => v.pointMm),
      false,
    );
    return {
      stations,
      cut,
      stitch: measuredLine
        ? measuredLine.stitch
        : stitchingRun(stations, shirtStitchingContour(fixture, id)),
    };
  }, [tab, first, last, vertices, fixture, displayed, id, stitch, cutDisplayed, measuredLine]);
  const arc = sewing ? along?.stitch : along?.cut;
  const location =
    along && arc ? locateOnRun(vertices, along.stations, arc, fromEnd, num(arcText)) : undefined;
  const previewNotch = () => {
    if (!measuredLine || !corner || !gradeOrigin || !location?.precise) return;
    const line = {
      ...measuredLine,
      notchAt: location.cut,
      notchMiss: location.miss,
      fromEnd,
      reading: { side: corner.side, mm: num(arcText), stitching: sewing },
    };
    if (!revising) return { issue: rulerNotchIssue(fixture, id, line) };
    if (num(arcText) <= 0) return { issue: 'Enter a positive distance.' };
    const mark = fixture.authoredPatternMarks?.find((m) => m.id === revising);
    if (!mark) return { issue: 'Select the notch again.' };
    try {
      return { stroke: moveMeasuredNotch(fixture, id, mark, line).stroke };
    } catch (reason) {
      return { issue: reason instanceof Error ? reason.message : 'Review the measured position.' };
    }
  };
  const draftNotch = previewNotch();
  const notchIssue = draftNotch?.issue;
  // Use the physical ends, independent of digitising order.
  const ends = arc?.pts ?? lengthPoints?.map((v) => v.pointMm);
  const endNames =
    ends && ends.length > 1 ? endpointNames(ends[0]!, ends.at(-1)!) : ['start', 'end'];
  const sideNames = (['before', 'after'] as const).map((side, i) => {
    const start = i ? last : first;
    if (tab !== 'zone' || start < 0 || !vertices[start]) return i ? 'After' : 'Before';
    const p = vertices[start]!.pointMm;
    const q = alongOutline(vertices, start, i ? 1 : -1, Math.min(10, limits[side]));
    return outlineDirection(p, q);
  });
  const reachLabel = (index: number) =>
    sideNames[0] === sideNames[1] ? (index ? 'After' : 'Before') : sideNames[index]!;
  const normalAxis = useMemo(
    () =>
      first < 0
        ? undefined
        : outwardNormal(vertices, selection.edge?.index ?? first, !!selection.edge),
    [vertices, first, selection.edge],
  );
  const normalAmount = (d: Point) => (normalAxis ? normalAxis.x * d.x + normalAxis.y * d.y : 0);
  const scope = useContext(RulerContext);
  const livePom = scope?.pins[0]?.pom;
  const result = useContourReview(
    fixture,
    id,
    (draft?.cursor || arrow.current) && !livePom && !desk?.aligned ? undefined : draft?.proposal,
    prepare,
    skipped,
    tolerance,
  );
  const exact = result?.proposal === draft?.proposal ? result : undefined;
  const offsets = new Map(draft?.proposal.move.offsets?.map((o) => [o.vertexId, o]));
  const exactPiece = exact?.plan?.candidate.pieces.find((p) => p.pieceId === id);
  const exactPoints = stitch
    ? exact?.plan && shirtStitchingContour(exact.plan.candidate, id)
    : exact?.points;
  const stitchLength =
    stitch && draft?.proposal.target ? motionPoints(vertices, draft.proposal.move) : undefined;
  const lengthMap =
    !stitch && draft?.proposal.target
      ? mapShirtPiece(original, { ...edit, moves: [...edit.moves, draft.proposal.move] })
      : undefined;
  const positions = vertices.map(({ vertexId, pointMm }, i) => {
    const o = offsets.get(vertexId);
    return (
      exactPoints?.[i] ??
      stitchLength?.[i] ??
      (o
        ? { x: pointMm.x + o.dx, y: pointMm.y + o.dy }
        : lengthMap
          ? lengthMap(original.contours[0].vertices[i]!.pointMm)
          : pointMm)
    );
  });
  const outline = useMemo(() => shownPrecisionCut(fixture, cutDisplayed), [fixture, cutDisplayed]);
  const recut = useMemo(
    () =>
      stitch && !net
        ? bindCut(
            outline,
            vertices.map((v) => v.pointMm),
          )
        : undefined,
    [stitch, net, outline, vertices],
  );
  function companion() {
    if (inner && !stitch) return inner.contours[0].vertices.map((v) => v.pointMm);
    if (!stitch && !net) return;
    if (exactPiece && exact?.plan) return shownPrecisionCut(exact.plan.candidate, exactPiece);
    if (draft && recut) {
      try {
        return recut(positions);
      } catch {
        return outline;
      }
    }
    return outline;
  }
  const reference = projected?.cut ?? companion();
  const crossing = exact?.error ? contourCrossing(positions) : undefined;
  const previewMarks = shirtConstructionFeatures(exact?.plan?.candidate ?? fixture, id);
  const controlCurves = useMemo(
    () =>
      only && !authored?.length
        ? gripsAtStation(original, displayed, curves, only.vertexId)
        : curves,
    [original, displayed, curves, only, authored],
  );
  const grips: CurveGrip[] = [];
  const allGrips: CurveGrip[] = [];
  for (const curve of controlCurves) {
    const a = indexOf(curve.startId),
      b = indexOf(curve.endId);
    if (a < 0 || b < 0) continue;
    const inside = first >= 0 && (first - a + count) % count < (b - a + count) % count;
    for (const handle of ['startControl', 'endControl'] as const) {
      const key = handle === 'startControl' ? curve.startId : curve.endId;
      const grip = { curve, handle, anchor: vertices[indexOf(key)]!.pointMm, vertexId: key };
      allGrips.push(grip);
      if (
        (only && (key === only.vertexId || (inside && first !== a))) ||
        (selection.edge && inside)
      )
        grips.push(grip);
    }
  }
  const markers = useMemo(() => {
    if (raw || count <= 64) return new Set(vertices.map((_, i) => i));
    const priorities = vertices.flatMap(({ vertexId }, i) =>
      cornerIds.has(vertexId) ||
      vertexId.includes(':point:') ||
      (vertexId.includes(':cut:') && vertexId.split(':').at(-1)!.length > 12)
        ? [i]
        : [],
    );
    for (let i = 0; i < 32; i++) {
      const index = vertices.findIndex((v) => v.normalizedArc >= i / 32);
      if (index >= 0) priorities.push(index);
    }
    return spacedCanvasPoints(
      vertices.map((v) => v.pointMm),
      priorities,
      (touch ? 16 : 7) * unit,
    );
  }, [vertices, unit, touch, raw, cornerIds, count]);
  const [roving, setRoving] = useState('');
  const visible = (i: number) =>
    markers.has(i) ||
    (selection.edge || selection.chain
      ? i === first || i === last
      : selected.has(vertices[i]!.vertexId));
  const fallbackIndex = first >= 0 ? first : markers.values().next().value ?? 0;
  const [focusType, focusIndex] = roving.split(':');
  const focusValid =
    focusType === 'point'
      ? !!vertices[Number(focusIndex)] && visible(Number(focusIndex))
      : focusType === 'edge' &&
        !!vertices[Number(focusIndex)] &&
        runs.get(Number(focusIndex))?.startId === vertices[Number(focusIndex)]!.vertexId;
  const tabStop = focusValid ? roving : 'point:' + fallbackIndex;
  function range(a: string, b: string) {
    return edgeLengthSpan(vertices, a, b)?.map((v) => v.vertexId) ?? [];
  }
  function initialReach(s: Selection, ceiling?: number): Reach {
    const a = indexOf(s.ids[0] ?? ''),
      b = indexOf(s.ids.at(-1) ?? '');
    if (a < 0 || b < 0 || (s.ids.length > 1 && !s.edge && !s.chain)) return { before: 0, after: 0 };
    const max =
      ceiling ??
      Math.min(zoneLimit(vertices, a, b), Math.max(12, Math.min(edit.widthMm, edit.heightMm) / 3));
    function stop(i: number, dir: number) {
      let d = 0;
      for (let n = 0; n < count && d < max; n++) {
        const next = (i + dir + count) % count;
        d += dist(vertices[i]!.pointMm, vertices[next]!.pointMm);
        i = next;
        if (cornerIds.has(vertices[i]!.vertexId)) break;
      }
      return Math.min(d, max);
    }
    return { before: stop(a, -1), after: stop(b, 1) };
  }
  function clearDraft() {
    smoothPreview.current = undefined;
    setPanel(undefined);
    setPad(undefined);
    setPolar(undefined);
    setRangeText({});
    setBaseline(undefined);
    setDraft(undefined);
    setPending(false);
    setError('');
    setDistance('');
    setAbsolute(false);
    setTyped({ x: '', y: '' });
    setLength(undefined);
    setLengthDelta(false);
    setDirection(undefined);
    setArcText('');
    typedDirection.current = undefined;
    arrow.current = undefined;
  }
  function choose(s: Selection, view: Tab = 'move') {
    setLinked(false);
    clearDraft();
    setSelection(s);
    setHandleIndex(0);
    setTab(view);
    setNormal(false);
    if (view === 'move' && s.ids.length) setDirection(s.edge || s.chain ? 'Outside' : 'Down');

    setReach(initialReach(s));
  }
  function chooseHit(hit: Hit, additive = false, menu = false) {
    let s = selection;
    if (hit.kind === 'point') {
      const ids = additive
        ? selected.has(hit.id)
          ? selection.ids.filter((k) => k !== hit.id)
          : [...selection.ids, hit.id]
        : [hit.id];
      s = { ids };
      choose(s);
      if (menu) setPanel('actions');
    } else if (hit.kind === 'edge') {
      const { edge } = hit;
      const ids = range(edge.startId, edge.endId);
      s = additive ? { ids: [...new Set([...selection.ids, ...ids])] } : { ids, edge };
      choose(s);
      if (menu) setPanel('actions');
    }
    return s;
  }
  function asChain(reverse = false) {
    const ends = selection.chain ?? [selection.ids[0]!, selection.ids.at(-1)!];
    const a = ends[reverse ? 1 : 0]!,
      b = ends[reverse ? 0 : 1]!;
    choose({ ids: range(a, b), chain: [a, b] });
  }
  function guard(fn: () => void) {
    try {
      setError('');
      fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function apply(next = draft, switchTo?: string, keep = false) {
    if (!next || (next === draft && (error || exact?.error))) return;
    release();
    guard(() => {
      // Only reuse a validated plan while both its input and parent snapshot match.
      const plan =
        exact?.proposal === next.proposal && exact.prepare === prepare ? exact.plan : undefined;
      if (next.proposal.repair && !exact?.review) throw new Error('Wait for notch verification.');
      if (desk || keep) stage([{ pieceId: id, proposal: next.proposal }], switchTo);
      else {
        (plan ?? prepare(next.proposal)).apply(initialVertex ? { draft: null } : undefined);
        if (switchTo) onPiece(switchTo);
      }
      if (dock.current?.contains(document.activeElement)) canvas?.focus({ preventScroll: true });
      const key = smoothPreview.current;
      if (key && next === draft) setSmooth((prev) => new Set(prev).add(key));
      clearDraft();
      if (tab === 'move' && !normal)
        setDirection(selection.edge || selection.chain ? 'Outside' : 'Down');
    });
  }
  function describeEdit({ proposal, delta, grips, cursor }: Draft) {
    if (proposal.target) return 'Length to ' + mm(proposal.target.lengthMm);
    if (grips) return 'Curve handle · ' + mm(Math.hypot(delta.x, delta.y));
    if ((direction === 'Outside' || direction === 'Inside') && !cursor && num(distance) > 0)
      return direction + ' ' + mm(num(distance));
    return (
      [
        Math.abs(delta.x) >= 0.005
          ? (delta.x > 0 ? 'Right ' : 'Left ') + mm(Math.abs(delta.x))
          : '',
        Math.abs(delta.y) >= 0.005 ? (delta.y > 0 ? 'Up ' : 'Down ') + mm(Math.abs(delta.y)) : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Contour edit'
    );
  }
  function deltaDraft(
    s: Selection,
    delta: Point,
    perpendicular = false,
    limitsOverride?: Reach,
  ): Draft {
    const i = s.edge?.index ?? indexOf(s.ids[0]!);
    if (perpendicular && i >= 0) {
      const a = s.edge ? i : (i + count - 1) % count,
        b = (i + 1) % count;
      delta = normalDelta(vertices[a]!.pointMm, vertices[b]!.pointMm, delta);
    }
    if (
      !Number.isFinite(delta.x) ||
      !Number.isFinite(delta.y) ||
      Math.hypot(delta.x, delta.y) > 2000
    )
      throw new Error('Enter a displacement up to 2,000 mm.');
    const move = moveStations(
      vertices,
      s.ids,
      delta,
      limitsOverride ??
        (single
          ? { before: 0, after: 0 }
          : s.ids === selection.ids
            ? activeReach
            : initialReach(s)),
    );
    return { proposal: { move }, delta };
  }
  function curveDraft(grip: CurveGrip, to: Point, lock = locked, independent = false): Draft {
    const { curve, handle, anchor, vertexId } = grip;
    const control = curve[handle];
    if (lock) to = constrainHandle(anchor, control, to);
    const moves: { grip: CurveGrip; to: Point }[] = [];
    if (!independent && smooth.has(vertexId)) {
      const peer = allGrips.find((g) => g.curve !== curve && g.vertexId === vertexId);
      if (peer) moves.push({ grip: peer, to: oppositeHandle(anchor, to, peer.curve[peer.handle]) });
      else to = constrainHandle(anchor, control, to);
    }
    moves.push({ grip, to });
    return {
      proposal: {
        move: handleMove(
          original.contours[0].vertices,
          moves.map(({ grip, to }) => ({ ...grip, to })),
          !!authored?.length,
        ),
      },
      delta: { x: to.x - control.x, y: to.y - control.y },
      grips: moves,
    };
  }
  function smoothPoint(key: string) {
    const connected = allGrips.filter((g) => g.vertexId === key);
    const [one, two] = connected;
    if (!one) {
      onRound(key);
      choose(empty);
      return;
    }
    const i = indexOf(key);
    const other =
      two?.curve[two.handle] ??
      vertices[(i + (one.handle === 'startControl' ? -1 : 1) + count) % count]!.pointMm;
    const to = oppositeHandle(one.anchor, other, one.curve[one.handle]);
    if (dist(to, one.curve[one.handle]) > 0.001) {
      setDraft(curveDraft(one, to, false, true));
      setPending(true);
      setHandleIndex(
        Math.max(
          0,
          grips.findIndex((g) => g.curve === one.curve && g.handle === one.handle),
        ),
      );
      setTab('curve');
      smoothPreview.current = key;
    } else setSmooth(new Set(smooth).add(key));
  }
  function edgeAt(index: number, point?: Point): Edge {
    const a = vertices[index]!,
      b = vertices[(index + 1) % count]!;
    const ratio = point ? footOnSegment(point, a.pointMm, b.pointMm).t : 0.5;
    const run = runs.get(index);
    return { index, ratio, startId: run?.startId ?? a.vertexId, endId: run?.endId ?? b.vertexId };
  }
  function split(edge: Edge) {
    guard(() => {
      const key = onInsert(edge.index, edge.ratio > 0.001 && edge.ratio < 0.999 ? edge.ratio : 0.5);
      choose({ ids: [key] });
      setChoices([]);
    });
  }
  function atEdge(edge: Edge) {
    const a = vertices[edge.index]!.pointMm,
      b = vertices[(edge.index + 1) % count]!.pointMm;
    return { x: a.x + (b.x - a.x) * edge.ratio, y: a.y + (b.y - a.y) * edge.ratio };
  }
  function changeReach(next: Reach, off = false) {
    setSingle(off);
    setReach(next);
    setError('');
    setRangeText({});
    if (draft && !draft.grips && !draft.proposal.target && direction && !typedDirection.current) {
      setRelative(distance, direction, off ? { before: 0, after: 0 } : next);
      return;
    }
    if (draft && !draft.grips && !draft.proposal.target)
      guard(() =>
        setDraft(deltaDraft(selection, draft.delta, false, off ? { before: 0, after: 0 } : next)),
      );
  }
  function changeSide(side: keyof Reach, text: string, link = linked) {
    const value = num(text);
    const max = link ? Math.min(limits.before, limits.after) : limits[side];
    if (!Number.isFinite(value) || value < 0 || value > max + 0.0005) {
      if (value > max)
        changeReach(link ? { before: max, after: max } : { ...activeReach, [side]: max });
      setError(
        'Influence ' + reachLabel(side === 'after' ? 1 : 0) + ' · enter 0 to ' + val(max) + ' mm.',
      );
    } else {
      const n = Math.min(value, max);
      changeReach(link ? { before: n, after: n } : { ...activeReach, [side]: n });
    }
    setRangeText({ [side]: text });
  }
  function setVector(next: { x: string; y: string }) {
    setTyped(next);
    setDistance('');
    typedDirection.current = undefined;
    setDraft(undefined);
    setError('');
    setPending(true);
    const origin = absolute && only ? only.pointMm : zero;
    const x = next.x ? num(next.x) - origin.x : 0,
      y = next.y ? num(next.y) - origin.y : 0;
    if (!Number.isFinite(x) || !Number.isFinite(y) || (!x && !y)) return;
    guard(() => {
      setDraft(deltaDraft(selection, { x, y }, normal));
      setPending(true);
    });
  }
  function setNormalTravel(text: string) {
    setDistance(text);
    setPending(true);
    setError('');
    setDraft(undefined);
    const d = num(text);
    if (!normalAxis || !Number.isFinite(d) || !d) return;
    guard(() => setDraft(deltaDraft(selection, { x: normalAxis.x * d, y: normalAxis.y * d })));
  }
  function setRelative(text: string, mode: Direction, reachOverride?: Reach) {
    setDistance(text);
    setPending(!!text);
    setDraft(undefined);
    setError('');
    const amount = num(text);
    if (!text || amount === 0) return;
    if (!(amount > 0 && amount <= 2000)) {
      setError('Enter a positive distance up to 2,000 mm or change direction.');
      return;
    }
    guard(() => {
      if (mode === 'Outside' || mode === 'Inside') {
        const d = mode === 'Outside' ? amount : -amount;
        const move = offsetRun(
          vertices,
          selection.ids,
          d,
          reachOverride ?? (single ? { before: 0, after: 0 } : activeReach),
        );
        const firstOffset = move.offsets!.find((o) => o.vertexId === selection.ids[0])!;
        setDraft({ proposal: { move }, delta: { x: firstOffset.dx, y: firstOffset.dy } });
      } else {
        const axis = directions[mode];
        setDraft(
          deltaDraft(selection, { x: axis.x * amount, y: axis.y * amount }, false, reachOverride),
        );
      }
    });
  }
  function relative(mode: Direction) {
    const amount = draft ? val(Math.hypot(draft.delta.x, draft.delta.y)) : distance;
    view('move');
    setNormal(false);
    setAbsolute(false);
    typedDirection.current = undefined;
    setDirection(mode);
    setRelative(amount, mode);
  }
  function startAlong() {
    clearDraft();
    setNormal(false);
    setFromEnd(false);
    const span = edgeLengthSpan(vertices, selection.ids[0]!, selection.ids.at(-1)!);
    setSewing(!!stitch || (!!span && !!stitchingRun(span, shirtStitchingContour(fixture, id))));
    setTab('along');
  }
  function resumeRuler() {
    if (!draftLine || dirty || (stitch && !pairedCorner)) return;
    if (stitch) setCutId(id);
    choose(
      {
        ids: draftLine.ids,
        edge: {
          startId: draftLine.start.vertex,
          endId: draftLine.end.vertex,
          index: cutDisplayed.contours[0].vertices.findIndex(
            (v) => v.vertexId === draftLine.start.vertex,
          ),
          ratio: 0,
        },
      },
      'along',
    );
    setFromEnd(draftLine.fromEnd);
    setSewing(draftLine.reading.stitching);
    setArcText(String(draftLine.reading.mm));
    setChoices([]);
  }
  function placeAlong(notch: boolean) {
    if (revising && (!notch || num(arcText) === measuredLine?.reading.mm)) return;
    if (!location || !location.precise || (notch && notchIssue)) return;
    const { index, ratio, cut } = location;
    guard(() => {
      if (notch) {
        const mm = num(arcText);
        if (corner && measuredLine && gradeOrigin && onGradeRuler && mm > 0) {
          // Keep the ruler as view state, not as a second edit. The first
          // backup is written synchronously, before React updates the origin.
          const point = gradeLabels?.get(corner.vertex);
          if (!point || gradeOrigin.pieceId !== id || gradeOrigin.size !== gradeOrigin.projectSize)
            throw Error('Check the starting corner before adding a notch.');
          const returnTo = {
            ...gradeOrigin,
            point,
            vertex: corner.vertex,
            view: { ...gradeOrigin.view, ruler: { side: corner.side, stitching: sewing, mm } },
          };
          const reference = rulerReference({
            ids: measuredLine.ids,
            fromEnd,
            reading: returnTo.view.ruler,
          });
          stage(
            [
              {
                pieceId: id,
                operation: revising
                  ? {
                      kind: 'revise-notch',
                      at: cut,
                      id: revising,
                      previous: measuredLine.reading.mm,
                      reference,
                    }
                  : {
                      kind: 'notch',
                      at: cut,
                      id: crypto.randomUUID(),
                      reference,
                    },
              },
            ],
            undefined,
            returnTo,
          );
          onGradeRuler(returnTo);
        } else onNotch(cut);
        choose(empty);
        return;
      }
      const existing =
        ratio <= 1e-6
          ? vertices[index]
          : ratio >= 1 - 1e-6
            ? vertices[(index + 1) % count]
            : undefined;
      const key = existing?.vertexId ?? onInsert(index, ratio);
      choose({ ids: [key] });
      setChoices([]);
    });
  }
  function setTravel(text: string) {
    setDistance(text);
    setPending(true);
    setDraft(undefined);
    setError('');
    const d = num(text),
      axis = typedDirection.current;
    if (!axis || !Number.isFinite(d) || !d) {
      setDraft(undefined);
      return;
    }
    guard(() => {
      setDraft(deltaDraft(selection, { x: axis.x * d, y: axis.y * d }));
      setPending(true);
    });
  }
  function previewLength(text: string, fix = anchor, neighbors = keep) {
    setLength(text);
    setPending(!!text);
    setAnchor(fix);
    setKeep(neighbors);
    setDraft(undefined);
    setError('');
    if (!selection.edge || !measured || !text) return;
    const target = (lengthDelta ? measured : 0) + num(text);
    if (!(target >= 1 && target <= 2000)) {
      setError('Enter a length from 1 to 2,000 mm.');
      return;
    }
    if (Math.abs(target - measured) < 0.005) return;
    const { startId, endId } = selection.edge;
    const radius = Math.min(
      2000,
      Math.max(12, Math.min(70, measured / 3), Math.abs(target - measured) * 2),
    );
    setDraft({
      delta: zero,
      proposal: {
        move: {
          vertexId: startId,
          endVertexId: endId,
          edgeLength: {
            scale: target / measured,
            anchor: fix,
            lockNeighbors: neighbors ? true : undefined,
          },
          dx: 0,
          dy: 0,
          radius,
        },
        target: { start: startId, end: endId, lengthMm: target },
      },
    });
    setPending(true);
  }
  function findHits(point: Point, target: Element, isTouch: boolean): Hit[] {
    const side = target.getAttribute('data-contour-limit');
    if (side === 'before' || side === 'after') return [{ kind: 'zone', side }];
    const handle = target.getAttribute('data-grip');
    const tolerance = (isTouch ? 22 : 5) * unit;
    if (handle !== null && grips[+handle]) {
      // Overlapping finger targets must not make the selected anchor
      // unreachable. Resolve this small cluster in material coordinates.
      const nearest = grips.reduce((a, b) =>
        dist(gripTo(a), point) <= dist(gripTo(b), point) ? a : b,
      );
      if (!only || dist(gripTo(nearest), point) < dist(only.pointMm, point))
        return [{ kind: 'handle', grip: nearest }];
    }
    const nearbySamples: (typeof vertices)[number][] = [];
    const points = vertices.flatMap((v, i) => {
      const d = dist(v.pointMm, point);
      if (d > tolerance) return [];
      if (visible(i)) return [v];
      // Still expose unresolved pairs when ordinary DXF samples are hidden.
      if (d > unit * (isTouch ? 7 : 3)) return [];
      const close = [(i + count - 1) % count, (i + 1) % count].some(
        (j) => dist(v.pointMm, vertices[j]!.pointMm) < Math.min(0.35, unit * 2),
      );
      if (close || d <= Math.min(1.5 * unit, 0.35)) return [v];
      // WebKit can round both touch coordinates to integer CSS pixels.
      // Include subpixel alternatives only in an already ambiguous cluster.
      if (isTouch && d <= 1.5 * unit) nearbySamples.push(v);
      return [];
    });
    if (points.length > 1) points.push(...nearbySamples);
    points.sort((a, b) => dist(a.pointMm, point) - dist(b.pointMm, point));
    const edges = vertices
      .map((v, i) => ({
        i,
        d: footOnSegment(point, v.pointMm, vertices[(i + 1) % count]!.pointMm).d,
      }))
      .filter((e) => e.d <= tolerance)
      .sort((a, b) => a.d - b.d);
    const hits: Hit[] = points.map((v) => ({ kind: 'point', id: v.vertexId }));
    const runsSeen = new Set<string>();
    for (const { i } of edges) {
      const edge = edgeAt(i, point);
      if (!runsSeen.has(edge.startId)) hits.push({ kind: 'edge', edge });
      runsSeen.add(edge.startId);
    }
    if (!hits.length) return [{ kind: 'box' }];
    if (points.length > 2 && hits.length > points.length)
      hits.splice(2, 0, ...hits.splice(points.length, 1));
    // Preserve a direct hit on an edge even beside a generous touch target.
    if (
      points.length &&
      edges.length &&
      dist(points[0]!.pointMm, point) > (isTouch ? 10 : 4.5) * unit &&
      edges[0]!.d < 4 * unit
    )
      hits.unshift(...hits.splice(Math.min(points.length, 2), 1));
    return hits;
  }
  function showMenu(hit: Hit) {
    if (hit.kind === 'point' || hit.kind === 'edge') chooseHit(hit, false, true);
    else if (hit.kind === 'handle') {
      setHandleIndex(grips.indexOf(hit.grip));
      setTab('curve');
      setPanel('mode');
    }
  }
  useLayoutEffect(() => {
    setChoices([]);
    if (selection.ids.some((k) => !indexById.has(k))) choose(empty);
    else if (pending || gesture.current) cancel();
  }, [indexById]);

  useLayoutEffect(() => {
    const layer = group.current;
    if (!enterEdge || !layer) return;
    const contact = claimContact(surface, layer);
    const matrix = enterEdge.inverse ?? layer.getScreenCTM()?.inverse();
    if (!contact || !matrix || (!selection.edge && !only)) return;
    const { client, event } = contact;
    gesture.current = {
      hit: selection.edge
        ? { kind: 'edge', edge: selection.edge }
        : { kind: 'point', id: only!.vertexId },
      started: event.timeStamp,
      client,
      from: local(client, matrix),
      pointerId: event.pointerId,
      matrix,
      selection,
      old: empty,
      additive: false,
      touch: event.pointerType !== 'mouse',
      initialReach: reach,
    };
  }, [enterEdge]);
  function down(e: PointerEvent<SVGGElement>) {
    if (e.button !== 0 || gesture.current || !(e.target instanceof SVGElement)) return;
    e.stopPropagation();
    e.preventDefault();
    setPanel(undefined);
    setPad(undefined);
    const zone = e.target.hasAttribute('data-contour-limit');
    if (!zone && tab === 'along') {
      setTab('move');
      setArcText('');
    }
    if (!zone && !draft && (pending || error)) clearDraft();
    const matrix = e.currentTarget.getScreenCTM()?.inverse();
    if (!matrix) return;
    const client = { x: e.clientX, y: e.clientY },
      from = local(client, matrix);
    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    // A second drag refines the same proposal, in the coordinates of the preview.
    if (!zone && pending && draft) {
      const tolerance = (isTouch ? 22 : 6) * unit;
      let hit: Hit | undefined;
      if (draft.grips && activeGrip && dist(gripTo(activeGrip), from) <= tolerance) {
        hit = { kind: 'handle', grip: activeGrip };
      } else if (!draft.grips && !draft.proposal.target) {
        if (selection.edge || selection.chain) {
          const index = Number(e.target.getAttribute('data-contour-index') ?? -1);
          if (
            index >= 0 &&
            selected.has(vertices[index]!.vertexId) &&
            selected.has(vertices[(index + 1) % count]!.vertexId)
          )
            hit = { kind: 'edge', edge: selection.edge ?? edgeAt(index) };
        }
        if (!hit) {
          const index = positions.findIndex(
            (p, i) => selected.has(vertices[i]!.vertexId) && dist(p, from) <= tolerance,
          );
          if (index >= 0) hit = { kind: 'point', id: vertices[index]!.vertexId };
        }
      }
      canvas?.focus({ preventScroll: true });
      if (!hit) return;
      gesture.current = {
        hit,
        started: e.timeStamp,
        pointerId: e.pointerId,
        client,
        from,
        matrix,
        selection,
        old: selection,
        additive: false,
        touch: isTouch,
        initialReach: reach,
        resume: { draft, tab, absolute, polar, direction: typedDirection.current, error },
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    const hits = findHits(from, e.target, isTouch);
    let hit = hits[0]!;
    const additive = e.shiftKey || multi;
    const area = canvas?.getBoundingClientRect();
    if (area) setRight(client.x < area.left + area.width / 2);
    if (hit.kind === 'point' && hits[1]?.kind === 'point') {
      const chosen = hits.find((h) => h.kind === 'point' && h.id === only?.vertexId);
      const near = dist(vertices[indexOf(hit.id)]!.pointMm, from);
      if (!additive && chosen && only && dist(only.pointMm, from) <= near + unit) hit = chosen;
      else if (
        dist(vertices[indexOf(hits[1].id)]!.pointMm, from) <=
        near + unit * (isTouch ? 6 : 2)
      ) {
        setChoices(hits);
        setAddPick(additive);
        setHighlight(0);
        setPanel('pick');
        canvas?.focus({ preventScroll: true });
        return;
      }
    }
    if (hit.kind === 'handle') {
      setHandleIndex(grips.indexOf(hit.grip));
      setTab('curve');
    }
    if (hit.kind === 'point' && tab === 'curve') setTab('move');
    if (hit.kind === 'handle') setPolar(undefined);
    setChoices(hits);
    setHover(undefined);
    let s = selection;
    if (hit.kind === 'point' && !additive && (!selected.has(hit.id) || !!selection.edge))
      s = chooseHit(hit);
    if (
      hit.kind === 'edge' &&
      !additive &&
      !(
        selection.chain &&
        selected.has(vertices[hit.edge.index]!.vertexId) &&
        selected.has(vertices[(hit.edge.index + 1) % count]!.vertexId)
      )
    ) {
      if (selection.edge?.startId === hit.edge.startId && selection.edge.endId === hit.edge.endId) {
        s = { ...selection, edge: hit.edge };
        setSelection(s);
        setTab('move');
      } else s = chooseHit(hit);
    }
    if (hit.kind === 'point') {
      const point = Array.from(
        e.currentTarget.querySelectorAll<SVGElement>('[data-contour-point]'),
      ).find((el) => el.dataset.contourPoint === hit.id);
      point?.focus({ preventScroll: true });
    } else if (hit.kind === 'edge') {
      e.currentTarget
        .querySelector<SVGElement>('[data-contour-index="' + hit.edge.index + '"]')
        ?.focus({ preventScroll: true });
    } else if (hit.kind === 'handle') e.target.focus({ preventScroll: true });
    else canvas?.focus({ preventScroll: true });
    const g: Gesture = {
      hit,
      started: e.timeStamp,
      client,
      from,
      pointerId: e.pointerId,
      matrix,
      selection: s,
      old: selection,
      additive,
      touch: isTouch,
      initialReach: reach,
      // Interrupting a range handle must not discard the edit underneath it.
      restoreRange: zone
        ? () => {
            setReach(reach);
            setSingle(single);
            setRangeText(rangeText);
            setError(error);
            setPending(pending);
            setDraft(draft);
          }
        : undefined,
    };
    gesture.current = g;
    if (isTouch && (hit.kind === 'edge' || hit.kind === 'point' || hit.kind === 'handle')) {
      g.timer = window.setTimeout(() => {
        if (gesture.current !== g || g.moved) return;
        g.held = true;
        lastTap.current = undefined;
        showMenu(hit);
      }, 510);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function release() {
    const g = gesture.current;
    gesture.current = null;
    highlightSnap(undefined);
    if (g) {
      window.clearTimeout(g.timer);
      if (group.current?.hasPointerCapture(g.pointerId))
        group.current.releasePointerCapture(g.pointerId);
    }
    setBox(undefined);
    return g;
  }
  function cancel() {
    const g = release();
    if (g?.restoreRange) {
      g.restoreRange();
      return;
    }
    if (g?.resume) {
      const previous = g.resume;
      setDraft(previous.draft);
      setTab(previous.tab);
      setAbsolute(previous.absolute);
      setPolar(previous.polar);
      typedDirection.current = previous.direction;
      setError(previous.error);
      return;
    }
    if (g) {
      setReach(g.initialReach);
      setSelection(g.old);
    }
    clearDraft();
    if (baseline) {
      setReach(baseline.reach);
      setSingle(baseline.single);
      setLinked(baseline.linked);
      setBeyond(baseline.beyond);
    }
    setTab('move');
    setNormal(false);
    setDirection(selection.edge || selection.chain ? 'Outside' : 'Down');
    setHover(undefined);
    lastTap.current = undefined;
  }
  function moveBox(g: Gesture, client: Point) {
    return [g.client, { x: client.x, y: g.client.y }, client, { x: g.client.x, y: client.y }].map(
      (p) => local(p, g.matrix),
    );
  }
  function moveLimit(side: keyof Reach, at: Point) {
    const limit = linked ? Math.min(limits.before, limits.after) : limits[side];
    const distances = ringDistances(vertices),
      total = distances[count]!;
    const boundary = alongOutline(
      vertices,
      side === 'before' ? first : last,
      side === 'before' ? -1 : 1,
      limit,
    );
    let best = dist(boundary, at),
      mm = limit;
    for (let i = 0; i < count; i++) {
      const foot = footOnSegment(at, vertices[i]!.pointMm, vertices[(i + 1) % count]!.pointMm);
      const arc = distances[i]! + foot.t * (distances[i + 1]! - distances[i]!);
      const d =
        (total + (side === 'before' ? distances[first]! - arc : arc - distances[last]!)) % total;
      if (d <= limit + 1e-6 && foot.d < best) {
        best = foot.d;
        mm = d;
      }
    }
    if (Number.isFinite(best)) changeSide(side, val(Math.min(limit, mm)));
  }
  function sample(g: Gesture, client: Point, alt: boolean, ctrl: boolean): Draft | undefined {
    if (g.held || (!g.resume && typedDirection.current && g.hit.kind !== 'zone')) return;
    if (!g.moved && dist(client, g.client) < (g.touch ? 5 : 3)) return;
    g.moved = true;
    window.clearTimeout(g.timer);
    const point = local(client, g.matrix);
    if (g.resume) {
      typedDirection.current = undefined;
      setPolar(undefined);
    }
    const delta = plus(g.resume?.draft.delta ?? zero, {
      x: point.x - g.from.x,
      y: point.y - g.from.y,
    });
    const hit = g.hit;
    if (hit.kind === 'box') {
      setBox(moveBox(g, client));
      return;
    }
    if (hit.kind === 'zone') {
      moveLimit(hit.side, point);
      return;
    }
    if (
      g.additive &&
      ((hit.kind === 'point' && !g.selection.ids.includes(hit.id)) || hit.kind === 'edge')
    )
      return;
    const snapped =
      deskState.snapping &&
      magnets &&
      !alt &&
      !normal &&
      hit.kind !== 'handle' &&
      g.selection.ids.length <= 2
        ? snapMove(
            magnets,
            g.selection.ids.map((key) => vertices[indexOf(key)]!.pointMm),
            delta,
            (g.touch ? 7 : 4) * unit,
            new Set(),
          )
        : undefined;
    highlightSnap(snapped?.snap);
    const change =
      hit.kind === 'handle'
        ? curveDraft(hit.grip, plus(hit.grip.curve[hit.grip.handle], delta), locked || ctrl, alt)
        : deltaDraft(
            g.selection,
            deskState.snapping
              ? ruler.magnet(
                  snapped?.delta ?? delta,
                  (d) => deltaDraft(g.selection, d, alt || normal).proposal.move,
                )
              : delta,
            alt || normal,
          );
    return { ...change, cursor: client };
  }
  function move(e: PointerEvent<SVGGElement>) {
    const g = gesture.current;
    if (!g) {
      if (e.pointerType === 'mouse' && !e.buttons && e.target instanceof Element) {
        const index = e.target.getAttribute('data-contour-index');
        if (index !== null && hover?.index !== +index) setHover(edgeAt(+index));
        if (index === null && hover) setHover(undefined);
      }
      return;
    }
    if (e.pointerId !== g.pointerId) return;
    e.stopPropagation();
    guard(() => {
      const change = sample(g, { x: e.clientX, y: e.clientY }, e.altKey, e.ctrlKey || e.metaKey);
      if (change) {
        setDraft(change);
        setTab(change.grips ? 'curve' : tab === 'zone' ? 'zone' : 'move');
        setAbsolute(false);
      }
    });
  }
  function finish(e: PointerEvent<SVGGElement>) {
    if (e.pointerId !== gesture.current?.pointerId) return;
    e.stopPropagation();
    const g = gesture.current;
    const { hit } = g;
    const client = { x: e.clientX, y: e.clientY };
    let change: Draft | undefined;
    guard(() => {
      change = sample(g, client, e.altKey, e.ctrlKey || e.metaKey);
    });
    release();
    if (g.held || typedDirection.current || (g.resume && !g.moved)) return;
    if (hit.kind === 'box') {
      if (!g.moved) {
        choose(empty);
        return;
      }
      const ids = vertices.flatMap(({ pointMm, vertexId }, i) => {
        if (!visible(i)) return [];
        const p = new DOMPoint(pointMm.x, -pointMm.y).matrixTransform(g.matrix.inverse());
        return (p.x - g.client.x) * (p.x - client.x) <= 0 &&
          (p.y - g.client.y) * (p.y - client.y) <= 0
          ? [vertexId]
          : [];
      });
      if (ids.length) choose({ ids: [...new Set([...(g.additive ? selection.ids : []), ...ids])] });
      return;
    }
    if (hit.kind === 'zone') return;
    if (g.moved) {
      lastTap.current = undefined;
      if (!change || Math.hypot(change.delta.x, change.delta.y) < 0.005) {
        if (g.resume && !change) setDraft(g.resume.draft);
        else clearDraft();
        return;
      }
      setDraft({ ...change, cursor: undefined });
      setPending(true);
      setTab(change.grips ? 'curve' : tab === 'zone' ? 'zone' : 'move');
      setAbsolute(false);
      setTyped({ x: val(change.delta.x), y: val(change.delta.y) });
      setDirection(undefined);
      if (normal) setDistance(val(normalAmount(change.delta)));
      else if (!change.grips && tab !== 'zone') {
        const amount = Math.hypot(change.delta.x, change.delta.y);
        typedDirection.current = { x: change.delta.x / amount, y: change.delta.y / amount };
        setDistance(val(amount));
      }
      return;
    }
    if (g.additive) {
      chooseHit(hit, true);
      return;
    }
    if (hit.kind === 'point' && g.selection.ids.length > 1) chooseHit(hit);

    if (hit.kind === 'edge' && !g.selection.chain) {
      const tap = lastTap.current;
      if (
        tap &&
        // Measure the pause between contacts, excluding rendering latency
        // and the time the second finger stays down.
        g.started >= tap.at &&
        g.started - tap.at < 420 &&
        dist(client, tap.client) < (g.touch ? 16 : 6) &&
        tap.edge.startId === hit.edge.startId
      ) {
        lastTap.current = undefined;
        split(hit.edge);
        return;
      }
      lastTap.current = { client, at: e.timeStamp, edge: hit.edge };
    } else lastTap.current = undefined;
  }
  function key(e: KeyboardEvent<SVGElement>, hit: Hit) {
    if (e.metaKey || e.ctrlKey || pending || gesture.current) return;
    const k = e.key.toLowerCase();
    if (
      ['PageUp', 'PageDown', 'Home', 'End'].includes(e.key) ||
      e.code === 'BracketLeft' ||
      e.code === 'BracketRight'
    ) {
      e.preventDefault();
      e.stopPropagation();
      const items = Array.from(
        group.current?.querySelectorAll<SVGElement>('[data-contour-nav]') ?? [],
      );
      const at = items.indexOf(e.currentTarget);
      const step = e.key === 'PageUp' || e.code === 'BracketLeft' ? -1 : 1;
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : (at + step + items.length) % items.length;
      items[next]?.focus({ preventScroll: true });
      return;
    }
    if (e.key === 'F10' && e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      showMenu(hit);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (hit.kind === 'edge') focusField.current = 'length';
      if (hit.kind === 'handle') {
        setTab('curve');
        setHandleIndex(grips.indexOf(hit.grip));
      } else chooseHit(hit, e.shiftKey);
      return;
    }
    if (hit.kind === 'point' && ['x', 'delete', 'backspace'].includes(k)) {
      e.preventDefault();
      e.stopPropagation();
      if (k === 'x') split(edgeAt(indexOf(hit.id)));
      else if (canDelete(hit.id)) {
        choose({ ids: [hit.id] });
        setPanel('delete');
      }
      return;
    }
    const axis = axes[e.key];
    if (!axis || hit.kind === 'edge') return;
    e.preventDefault();
    e.stopPropagation();
    guard(() => {
      let s = selection;
      if (hit.kind === 'point' && (!selected.has(hit.id) || selection.edge)) s = chooseHit(hit);
      const prior = arrow.current?.draft.delta ?? zero;
      const step = e.shiftKey ? 5 : 1;
      const delta = { x: prior.x + axis.x * step, y: prior.y + axis.y * step };
      const next =
        hit.kind === 'handle'
          ? curveDraft(hit.grip, plus(hit.grip.curve[hit.grip.handle], delta))
          : { ...deltaDraft(s, delta, false) };
      arrow.current = { key: e.key, draft: next };
      setDraft(next);
    });
  }
  useEffect(() => {
    function escape(e: globalThis.KeyboardEvent) {
      if (hand || scope?.fullscreen || e.isComposing) return;
      if (ruler.active) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          ruler.exit();
        }
        return;
      }
      if (panel === 'table') {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          tableExit.current?.();
        } else if (
          (e.metaKey || e.ctrlKey) &&
          ['KeyZ', 'KeyY'].includes(e.code) &&
          !(e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.code === 'KeyZ' && !e.shiftKey)
            dock.current
              ?.querySelector<HTMLButtonElement>('[aria-label="Undo adjustment"]')
              ?.click();
        }
        return;
      }
      if (panel === 'pick' && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Enter') pick(highlight);
        else
          setHighlight(
            (i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length,
          );
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (panel) {
          setPanel(undefined);
          return;
        }
        if (pad !== undefined) {
          setPad(undefined);
          (document.activeElement as HTMLElement)?.blur();
          return;
        }
        if (gesture.current || draft || pending || error) {
          cancel();
          return;
        }
        if (tab === 'along') {
          cancel();
          return;
        }
        if (tab === 'zone' || tab === 'curve') {
          setTab('move');
          return;
        }
        if (selection.ids.length || multi || normal) {
          choose(empty);
          setMulti(false);
          setNormal(false);
          return;
        }
        onExit();
        return;
      }
      if (
        tab === 'zone' &&
        !panel &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        ['KeyA', 'KeyB'].includes(e.code)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const field =
          dock.current?.querySelectorAll<HTMLInputElement>('footer input')[
            e.code === 'KeyA' ? 0 : 1
          ];
        field?.focus({ preventScroll: true });
        field?.select();
        return;
      }
      if (e.target instanceof HTMLInputElement && !gesture.current && e.key !== 'Enter') return;
      if ((e.metaKey || e.ctrlKey) && ['KeyZ', 'KeyY'].includes(e.code)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (pending || draft || gesture.current) cancel();
        else (e.shiftKey || e.code === 'KeyY' ? redo : undo)?.();
        return;
      }
      if (e.key === 'Enter' && tab === 'along' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        placeAlong(!!revising);
        return;
      }
      if (e.key === 'Enter' && draft && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        apply(draft, undefined, true);
        return;
      }
      if (
        gesture.current?.moved &&
        draft &&
        !draft.grips &&
        !typedDirection.current &&
        /^[0-9.,-]$/.test(e.key)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const d = Math.hypot(draft.delta.x, draft.delta.y);
        if (!d) return;
        typedDirection.current = { x: draft.delta.x / d, y: draft.delta.y / d };
        focusField.current = 'distance';
        setTab('move');
        setPending(true);
        setTravel(e.key);
      }
    }
    function keyup(e: globalThis.KeyboardEvent) {
      if (e.key !== arrow.current?.key) return;
      const next = arrow.current.draft;
      arrow.current = undefined;
      setDraft(undefined);
      apply(next, undefined, true);
    }
    function interrupt() {
      lastTap.current = undefined;
      if (gesture.current || arrow.current) cancel();
    }
    window.addEventListener('keydown', escape, true);
    window.addEventListener('keyup', keyup, true);
    window.addEventListener('blur', interrupt);
    window.addEventListener('resize', interrupt);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('keyup', keyup, true);
      window.removeEventListener('blur', interrupt);
      window.removeEventListener('resize', interrupt);
    };
  });
  useEffect(
    () => () => {
      window.clearTimeout(gesture.current?.timer);
    },
    [],
  );
  useEffect(() => {
    if (!focusField.current) return;
    const field = dock.current?.querySelector<HTMLInputElement>('input');
    if (field) {
      field.focus({ preventScroll: true });
      if (focusField.current === 'distance')
        field.setSelectionRange(field.value.length, field.value.length);
      focusField.current = undefined;
    }
  });
  // A fitted piece can leave less room than a dimension label at either edge.
  // Read the settled labels together, then move them in their own SVG coordinates.
  useLayoutEffect(() => {
    const layer = group.current;
    if (!layer?.ownerSVGElement || draft?.cursor) return;
    const lengths = Array.from(
      layer.ownerSVGElement.querySelectorAll<SVGTextElement>('text[data-canvas-length]'),
    );
    const labels = Array.from(layer.querySelectorAll('text')).concat(lengths);
    if (!labels.length) return;
    const svg = layer.ownerSVGElement.getBoundingClientRect();
    const bounds = {
      left: Math.max(0, svg.left),
      right: Math.min(window.innerWidth, svg.right),
      top: Math.max(0, svg.top),
      bottom: Math.min(window.innerHeight, svg.bottom),
    };
    const occupied = Array.from(
      layer.ownerSVGElement.querySelectorAll('[data-layout-delta],[data-layout-name]'),
      (node) => node.getBoundingClientRect(),
    );
    for (const label of labels) label.removeAttribute('transform');
    const offsets = labels.map((label) => {
      const box = label.getBoundingClientRect();
      const matrix = label.getScreenCTM();
      if (
        !matrix ||
        !box.width ||
        box.right < bounds.left ||
        box.left > bounds.right ||
        box.bottom < bounds.top ||
        box.top > bounds.bottom
      )
        return;
      const left = Math.max(bounds.left + 5, Math.min(box.left, bounds.right - box.width - 5));
      const minY = bounds.top + 5,
        maxY = bounds.bottom - box.height - 5;
      const y = Math.max(minY, Math.min(box.top, maxY));
      const step = box.height + 4;
      const top =
        [y, y - step, y + step, y - 2 * step, y + 2 * step].find(
          (t) =>
            t >= minY &&
            t <= maxY &&
            occupied.every(
              (b) =>
                left > b.right + 3 ||
                left + box.width < b.left - 3 ||
                t > b.bottom + 2 ||
                t + box.height < b.top - 2,
            ),
        ) ?? y;
      occupied.push(new DOMRect(left, top, box.width, box.height));
      return new DOMPoint(left - box.left, top - box.top, 0, 0).matrixTransform(matrix.inverse());
    });
    offsets.forEach((offset, i) => {
      if (offset && (offset.x || offset.y))
        labels[i]!.setAttribute('transform', 'translate(' + offset.x + ' ' + offset.y + ')');
    });
    return () => {
      for (const label of lengths) label.removeAttribute('transform');
    };
  });
  const sourcePoints = vertices.map((v) => v.pointMm);
  const pts = (keys: string[]) =>
    coords(keys.map((k) => positions[indexOf(k)]).filter((p): p is Point => !!p));
  const edge = selection.edge ?? (first >= 0 ? edgeAt(first) : undefined);
  const edits = selection.ids.length > 0 && first >= 0 && last >= 0;
  const nextLength = measured
    ? polylineLength(selection.ids.map((k) => positions[indexOf(k)]!).filter(Boolean))
    : 0;
  const stroke = 'var(--color-highlightColor)',
    ink = 'var(--color-textColor)',
    paper = 'var(--color-bgColor)';
  const radius = canvasHandleRadius(unit, 3);
  const activeGrip = grips[handleIndex] ?? grips[0];
  const gripTo = (grip: CurveGrip) =>
    draft?.grips?.find((g) => g.grip.curve === grip.curve && g.grip.handle === grip.handle)?.to ??
    grip.curve[grip.handle];
  const handleName = (grip: CurveGrip) =>
    grip.handle === 'startControl' ? 'Outgoing' : 'Incoming';
  function handleValues(g: CurveGrip) {
    const p = gripTo(g);
    return {
      length: val(dist(p, g.anchor)),
      angle: val((Math.atan2(g.anchor.y - p.y, p.x - g.anchor.x) * 180) / Math.PI),
    };
  }
  function changeHandle(next: { length: string; angle: string }) {
    if (!activeGrip) return;
    setPolar(next);
    setPending(true);
    setDraft(undefined);
    const length = num(next.length),
      angle = (num(next.angle) * Math.PI) / 180;
    if (!(length >= 0.1 && length <= 2000) || !Number.isFinite(angle)) {
      setError('Enter an angle and a length from 0.1 to 2,000 mm.');
      return;
    }
    const p = plus(activeGrip.anchor, {
      x: length * Math.cos(angle),
      y: -length * Math.sin(angle),
    });
    guard(() => setDraft(curveDraft(activeGrip, p)));
  }
  const dirty = !!(draft || pending || panel === 'allowance' || panel === 'edge-allowance');
  const gradeVertex = stitch
    ? boundaryChoice && initialVertex
    : corner?.vertex ?? only?.vertexId ?? (gradeOrigin?.view.ruler && initialVertex);
  const gradePoint = !desk &&
    !dirty &&
    gradeVertex &&
    gradeLabels?.has(gradeVertex) &&
    onGradePoint && (
      <Command
        label={initialVertex ? 'Return to grading' : 'Grade selected point'}
        onClick={() => {
          open();
          guard(() =>
            onGradePoint(
              gradeVertex,
              corner && location && num(arcText) > 0
                ? {
                    side: corner.side,
                    mm: num(arcText),
                    stitching: sewing,
                  }
                : undefined,
            ),
          );
        }}
      >
        <span className='normal-case'>Grading · {gradeSize}</span>
      </Command>
    );

  const ruler = useDeskRuler({
    scene,
    snapping: deskState.snapping,
    id,
    sewing: !!stitch,
    fixture,
    vertices,
    unit,
    corners: cornerIds,
    candidate: exact?.plan?.candidate,
    compact: pad !== undefined,
    moving: draft ? vertices.map((v, i) => ({ ...v, pointMm: positions[i]! })) : undefined,
    edge:
      selection.edge ??
      (selection.chain ? { startId: selection.ids[0]!, endId: selection.ids.at(-1)! } : undefined),
    busy: dirty,
    hidden: !!hand || !!panel,
    beforeOpen: () => {
      open();
      lastTap.current = undefined;
    },
  });
  useLayoutEffect(() => {
    if (deskState.measuring) ruler.display();
  }, [deskState.measuring]);
  useLayoutEffect(() => {
    if (!surface) return;
    surface.cancel.current = () => {
      if (gesture.current) cancel();
    };
    return () => {
      surface.cancel.current = undefined;
    };
  });
  const warning =
    notchIssue ||
    error ||
    exact?.error ||
    (tab === 'along' &&
      (!arc
        ? 'This line is unavailable. Choose another line.'
        : arcText && !location
          ? 'Enter 0 to ' + mm(arc.total) + '.'
          : location && !location.precise
            ? 'No precise contour projection here. Select another position.'
            : undefined));
  const conflict =
    warning && typeof warning === 'string' && warning.startsWith('Lock ')
      ? plan.rules?.[Number(warning.split(' ')[1]) - 1]
      : undefined;
  useLayoutEffect(() => {
    if (!desk || hand) return;
    desk.accept.current = clearDraft;
    desk.pending.current = () => {
      if (panel === 'allowance' || (tab === 'along' && arcText))
        throw new Error('Finish or cancel the current input.');
      if (gesture.current || arrow.current) throw new Error('Finish the gesture first.');
      if (!dirty) return;
      if (warning) return false;
      if (!draft) throw new Error('Finish or cancel the current input.');
      if (!exact?.review) throw new Error('Wait for the seam check.');
      return draft.proposal;
    };
    desk.interrupt.current = () => {
      if (gesture.current) cancel();
    };
    return () => {
      desk.accept.current = undefined;
      desk.pending.current = undefined;
      desk.interrupt.current = undefined;
    };
  });
  const hud = draft?.cursor && canvas?.getBoundingClientRect();
  const review = exact?.review;
  const preview = desk?.preview;
  const peerPreview = desk?.peerPreview;
  useLayoutEffect(() => {
    if (hand) return;
    peerPreview?.(exact?.plan?.candidate);
    return () => peerPreview?.();
  }, [hand, peerPreview, exact?.plan]);
  useLayoutEffect(() => {
    if (hand) return;
    preview?.(review);
    return () => preview?.(undefined);
  }, [preview, review]);
  const currentSeams = review?.seams ?? [];
  const reviewIndex =
    panel === 'seams' || panel === 'table'
      ? Math.max(
          0,
          currentSeams.findIndex((s) => s.id === reviewKey),
        )
      : 0;
  const currentSeam = currentSeams[reviewIndex];
  const worst =
    currentSeam && namedSeam(currentSeam, (key) => pieces.find((p) => p.id === key)?.label ?? key);
  const candidate = exact?.plan?.candidate;
  const shift = worst?.check;
  const affected = useMemo(() => {
    if (!candidate || !worst) return;
    const plan = prepareWalk(candidate, worst.id);
    if (plan.status !== 'ready') return;
    if (shift?.kind === 'notch') {
      const notch = plan.stops.filter((s) => s.notch)[shift.index ?? 0]?.notch;
      const at = [notch?.a, notch?.b].find((s) => s?.pieceId === id)?.point;
      if (at) return { at };
    }
    const section = plan.sections[shift?.index ?? 0];
    if (!section) return;
    const runs = [section.a, section.b]
      .find((side) => side.some((r) => r.pieceId === id))
      ?.filter((r) => r.pieceId === id);
    if (!runs?.length) return;
    const at = seamWalkContact(runs, 0.5)?.at;
    if (at) return { at, runs: shift?.kind === 'section' ? runs : undefined };
  }, [candidate, worst?.id, shift?.kind, shift?.index, id]);
  const repair = draft?.proposal.repair;
  const hasNotes = !!review?.notices.length || !!review?.otherSizes.size;
  function together() {
    if (!openDesk || !worst || !draft || !exact?.review || warning) return;
    guard(() =>
      openDesk({
        first: id,
        change: worst,
        steps: [{ pieceId: id, proposal: draft.proposal }],
      }),
    );
  }
  const canJoin =
    !!openDesk &&
    !!worst?.sides
      .flat()
      .some((p) => p.pieceId !== id && pieces.some((item) => item.id === p.pieceId));
  const status = repair
    ? 'Notch ' + (repair.index + 1) + (exact?.review ? ' restored' : ' · review')
    : !shift
      ? review?.notices.length
        ? 'Check'
        : review?.size ?? ''
      : seamBrief(worst!);
  function stageRepair(next?: Proposal['repair']) {
    if (!draft) return;
    setError('');
    setDraft({ ...draft, proposal: { ...draft.proposal, repair: next } });
    open();
  }
  const title = only
    ? cornerIds.has(only.vertexId)
      ? 'Corner'
      : 'Point'
    : selection.edge
      ? 'Edge'
      : selection.chain
        ? 'Chain'
        : selection.ids.length + ' points';
  const position = (hit: Hit) =>
    hit.kind === 'point'
      ? vertices[indexOf(hit.id)]?.pointMm
      : hit.kind === 'edge'
        ? atEdge(hit.edge)
        : undefined;
  const pickCenter = position(choices[highlight] ?? { kind: 'box' }) ?? zero;
  // At normal zoom a single finger can cover dozens of DXF samples. Frame
  // only the two closest to the highlighted candidate, keeping all rows.
  const pickMarks =
    panel === 'pick'
      ? choices
          .flatMap((h, i) =>
            h.kind === 'point' && indexOf(h.id) >= 0
              ? [{ p: position(h)!, name: String(i + 1), i }]
              : [],
          )
          .sort((a, b) => dist(a.p, pickCenter) - dist(b.p, pickCenter))
          .slice(0, 2)
          .sort((a, b) => a.i - b.i)
      : [];
  const p1 = pickMarks[0]?.p ?? pickCenter;
  const p2 = pickMarks[1]?.p ?? p1;
  const detailCenter = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const detailScale =
    pickMarks.length === 2
      ? Math.min(
          180 / Math.max(0.001, Math.abs(p1.x - p2.x)),
          70 / Math.max(0.001, Math.abs(p1.y - p2.y)),
        )
      : 4 / unit;
  useEffect(() => {
    if (panel === 'pick')
      dock.current
        ?.querySelector('[data-contour-picker] button[aria-pressed=true]')
        ?.scrollIntoView({ block: 'nearest' });
  }, [highlight, panel]);
  function pick(i: number) {
    const hit = choices[i];
    if (!hit) return;
    chooseHit(hit, addPick);
    if (hit.kind === 'point')
      requestAnimationFrame(() =>
        group.current
          ?.querySelector<SVGElement>('[data-contour-point="' + CSS.escape(hit.id) + '"]')
          ?.focus({ preventScroll: true }),
      );
  }
  function open(next?: Panel) {
    if (next === 'seams') setReviewKey(undefined);
    setPad(undefined);
    setPanel(next === panel ? undefined : next);
  }
  function view(next: Tab) {
    open();
    if (next === 'zone' && !baseline) setBaseline({ reach, single, linked, beyond });
    setTab(next);
  }
  function motion(mode: 'normal' | 'move' | 'absolute' | 'distance') {
    view('move');
    const d = draft?.delta ?? zero;
    const abs = mode === 'absolute';
    setDirection(undefined);
    setAbsolute(abs);
    setNormal(mode === 'normal');
    setError('');
    typedDirection.current = undefined;
    if (mode === 'distance') {
      const length = Math.hypot(d.x, d.y);
      if (!length) return;
      typedDirection.current = { x: d.x / length, y: d.y / length };
      setDistance(val(length));
      return;
    }
    const p = abs && only ? plus(only.pointMm, d) : d;
    setTyped({ x: val(p.x), y: val(p.y) });
    if (mode === 'normal') {
      setDistance(val(normalAmount(d)));
      if (draft)
        guard(() =>
          setDraft(Math.abs(normalAmount(d)) > 1e-6 ? deltaDraft(selection, d, true) : undefined),
        );
    }
  }
  function fields(): NumberField[] {
    if (!edits) return [];
    if (tab === 'curve' && activeGrip) {
      const pair = polar ?? handleValues(activeGrip);
      return [
        { label: 'Len', value: pair.length, update: (length) => changeHandle({ ...pair, length }) },
        {
          label: '°',
          value: pair.angle,
          unit: '°',
          disabled:
            locked ||
            (smooth.has(activeGrip.vertexId) &&
              !allGrips.some(
                (g) => g.curve !== activeGrip.curve && g.vertexId === activeGrip.vertexId,
              )),
          update: (angle) => changeHandle({ ...pair, angle }),
        },
      ];
    }
    if (tab === 'zone')
      return (['before', 'after'] as const).map((side, i) => ({
        label: reachLabel(i),
        description: 'Influence ' + reachLabel(i),
        value: rangeText[side] ?? val(single ? 0 : activeReach[side]),
        invalid: !!error && rangeText[side] !== undefined,
        update: (text) => changeSide(side, text),
      }));
    if (tab === 'along')
      return [
        { label: 'Along', value: arcText, update: setArcText, invalid: !!arcText && !location },
      ];
    if (tab === 'length' && selection.edge)
      return [
        {
          label: lengthDelta ? 'ΔLen' : 'Length',
          value: length ?? (lengthDelta ? '' : val(measured)),
          invalid: !!warning,
          update: (text) => previewLength(text),
        },
      ];
    if (typedDirection.current)
      return [{ label: 'Distance', caption: 'mm', value: distance, update: setTravel }];
    if (direction)
      return [
        {
          label: 'mm',
          value: draft?.cursor ? val(Math.hypot(draft.delta.x, draft.delta.y)) : distance,
          update: (t) => setRelative(t, direction),
        },
      ];
    if (normal)
      return [
        {
          label: 'Offset',
          value: draft?.cursor ? val(normalAmount(draft.delta)) : distance,
          update: setNormalTravel,
          disabled: !normalAxis,
        },
      ];
    return (['x', 'y'] as const).map((axis) => ({
      label: (absolute ? '' : 'Δ') + axis.toUpperCase(),
      caption: absolute ? axis.toUpperCase() : axis === 'x' ? '↔' : '↕',
      value: draft?.cursor ? val(draft.delta[axis]) : typed[axis],
      update: (text) => setVector({ ...typed, [axis]: text }),
    }));
  }
  const fieldItems = fields();
  const fieldAnchor = edits
    ? tab === 'curve' && activeGrip
      ? gripTo(activeGrip)
      : selection.edge
        ? positions[selection.edge.index] && {
            x:
              positions[selection.edge.index]!.x * (1 - selection.edge.ratio) +
              positions[(selection.edge.index + 1) % count]!.x * selection.edge.ratio,
            y:
              positions[selection.edge.index]!.y * (1 - selection.edge.ratio) +
              positions[(selection.edge.index + 1) % count]!.y * selection.edge.ratio,
          }
        : positions[first]
    : undefined;
  const displacement = (d: Point, separator = ' · ') =>
    [
      d.x && Math.abs(d.x) >= 0.005 ? (d.x < 0 ? '← ' : '→ ') + mm(Math.abs(d.x)) : '',
      d.y && Math.abs(d.y) >= 0.005 ? (d.y < 0 ? '↓ ' : '↑ ') + mm(Math.abs(d.y)) : '',
    ]
      .filter(Boolean)
      .join(separator) || '0 mm';
  const loupe =
    draft?.cursor && gesture.current
      ? draft.grips?.at(-1)?.to ??
        (only ? positions[first] : local(draft.cursor, gesture.current.matrix))
      : undefined;
  const modeName =
    tab === 'curve' && activeGrip
      ? handleName(activeGrip)
      : tab === 'length'
        ? lengthDelta
          ? 'Change length'
          : 'Length'
        : tab === 'along'
          ? 'Along'
          : tab === 'zone'
            ? 'Range'
            : absolute
              ? 'Position'
              : typedDirection.current
                ? 'Distance'
                : normal
                  ? 'Normal'
                  : direction ?? 'Move';
  const sideName = right ? 'right-3' : 'left-3';
  const curveKey = tab === 'curve' ? activeGrip?.vertexId : only?.vertexId;
  const menu = () => {
    switch (panel) {
      case 'edge-allowance':
        return (
          namedLine &&
          initialVertex && (
            <EdgeAllowance
              fixture={fixture}
              id={id}
              line={namedLine}
              right={edgeDock.right}
              flip={() => setEdgeDock((d) => ({ ...d, right: !d.right }))}
              touch={touch}
              preview={setEdgePreview}
              close={() => open()}
              keep={(delta) =>
                guard(() => {
                  operate({
                    kind: 'edge-allowance',
                    start: namedLine.start.vertex,
                    end: namedLine.end.vertex,
                    delta,
                  });
                  choose({ ids: [namedVertex ?? initialVertex] });
                })
              }
            />
          )
        );
      case 'allowance':
        return (
          <ContourAllowance
            fixture={fixture}
            id={id}
            index={edge?.index ?? first}
            corner={!!only}
            touch={touch}
            preview={setProjected}
            close={() => open()}
            keep={(profile) =>
              guard(() => {
                operate({ kind: 'allowance', profile });
                choose(empty);
              })
            }
          />
        );
      case 'linked': {
        const rows = seamMeasurements(fixture, skipped).rows;
        const links = fixture.seams.flatMap((seam) => {
          if (skipped.has(seam.id) || seam.id.startsWith('layer:')) return [];
          const ids = new Set(
            [seam.sideA, seam.sideB, ...(seam.sideATail ?? []), ...(seam.sideBTail ?? [])].map(
              (p) => p.pieceId,
            ),
          );
          const peers = pieces.filter((p) => p.id !== id && ids.has(p.id));
          return ids.has(id) && peers.length ? [{ seam, peers }] : [];
        });
        return (
          <>
            <div className='flex items-center justify-between pl-2'>
              Linked seams<Command onClick={() => open()}>Close</Command>
            </div>
            {links.length === 0 && (
              <div className='p-2 text-labelColor'>No active seams on this piece.</div>
            )}
            {links.map(({ seam, peers }) => (
              <Command
                key={seam.id}
                onClick={() =>
                  guard(() => {
                    open();
                    openDesk?.({ first: id, change: seam, steps: [] });
                  })
                }
              >
                <span data-peer-outline='' className='flex shrink-0 gap-1'>
                  {[id, peers[0]!.id].map((peer) => (
                    <DraftShape
                      key={peer}
                      fixture={fixture}
                      original={fixture}
                      id={peer}
                      edits={[]}
                      focus={
                        rows
                          .get(seam.id)
                          ?.sides?.flat()
                          .filter((s) => s.pieceId === peer)
                          .map((s) => s.samples) ?? []
                      }
                    />
                  ))}
                </span>
                <span className='flex min-w-0 flex-col items-start whitespace-normal text-left normal-case'>
                  {seamLabel(seam.name)}
                  <span className='text-labelColor'>{peers.map((p) => p.label).join(', ')}</span>
                </span>
              </Command>
            ))}
          </>
        );
      }
      case 'pieces':
        return pieces.map((p) => (
          <Command
            key={p.id}
            pressed={p.id === id}
            onClick={() => {
              open();
              if (p.id !== id) {
                setCutId(undefined);
                onPiece(p.id);
              }
            }}
          >
            <span data-peer-outline=''>
              <DraftShape original={fixture} fixture={fixture} id={p.id} focus={[]} edits={[]} />
            </span>
            <span className='whitespace-normal text-left normal-case'>{p.label}</span>
          </Command>
        ));
      case 'constraints':
        return (
          <Constraints
            id={id}
            plan={plan}
            sewing={!!stitch}
            at={only?.vertexId}
            seam={desk?.seamId}
            edge={
              selection.edge ??
              (selection.chain
                ? { startId: selection.ids[0]!, endId: selection.ids.at(-1)! }
                : undefined)
            }
            update={(rules) =>
              guard(() => {
                stage([{ pieceId: id, rules }]);
                open();
              })
            }
            close={() => open()}
          />
        );
      case 'select':
        return (
          <>
            <div className='border-b border-borderColor p-2 text-labelColor'>
              {pieces.find((p) => p.id === id)?.label ?? id} · {selection.ids.length} selected
            </div>
            {scope?.fitting && (
              <Command
                disabled={dirty}
                onClick={() => {
                  open();
                  scope.fitting?.('Construct');
                }}
              >
                Reshape piece
              </Command>
            )}
            {scope?.fitting && (
              <Command
                disabled={dirty}
                onClick={() => {
                  open();
                  scope.fitting?.('Check');
                }}
              >
                Check pattern
              </Command>
            )}
            {scope?.table && (
              <Command
                disabled={dirty}
                onClick={() => {
                  open();
                  scope.table?.();
                }}
              >
                Shared table
              </Command>
            )}
            {scope?.fitting && (
              <Command
                disabled={dirty}
                onClick={() => {
                  open();
                  scope.fitting?.('Shape');
                }}
              >
                Fit pattern
              </Command>
            )}
            <Command disabled={dirty} onClick={() => open('linked')}>
              Linked seams
            </Command>
            <Command label='Measure on piece' disabled={dirty} onClick={ruler.display}>
              Live measurements
            </Command>
            <Command disabled={dirty} onClick={() => open('constraints')}>
              Constraints{plan.rules?.length ? ' · ' + plan.rules.length : ''}
            </Command>
            {scope?.fitting && (
              <Command
                disabled={dirty}
                onClick={() => {
                  open();
                  scope.fitting?.('Join');
                }}
              >
                True seam
              </Command>
            )}
            {scope?.fitting && (
              <Command
                disabled={dirty}
                onClick={() => {
                  open();
                  scope.fitting?.('Balance');
                }}
              >
                Balance seam
              </Command>
            )}
            {scope?.sizes && (
              <Command
                disabled={dirty}
                onClick={() => {
                  open();
                  scope.sizes?.();
                }}
              >
                Size range
              </Command>
            )}
            {inner && !net && (
              <Command
                disabled={dirty}
                onClick={() => {
                  choose(empty);
                  setCutId(cutMode ? undefined : id);
                  open();
                }}
              >
                {cutMode ? 'Edit stitch line' : 'Edit cut only'}
              </Command>
            )}
            <Command
              pressed={multi}
              onClick={() => {
                setMulti(!multi);
                open();
              }}
            >
              Select multiple
            </Command>
            <Command
              pressed={raw}
              onClick={() => {
                setRaw(!raw);
                open();
              }}
            >
              Show all points
            </Command>
            <Command disabled={!edits || dirty} onClick={() => choose(empty)}>
              Clear selection
            </Command>
          </>
        );
      case 'origin':
        return (
          <>
            <Command
              pressed={!fromEnd}
              onClick={() => {
                setFromEnd(false);
                open();
              }}
            >
              From {endNames[0]}
            </Command>
            <Command
              pressed={fromEnd}
              onClick={() => {
                setFromEnd(true);
                open();
              }}
            >
              From {endNames[1]}
            </Command>
            <Command
              pressed={sewing}
              disabled={!along?.stitch}
              onClick={() => {
                setSewing(true);
                open();
              }}
            >
              Stitch line
            </Command>
            <Command
              pressed={!sewing}
              disabled={!along?.cut}
              onClick={() => {
                setSewing(false);
                open();
              }}
            >
              Cut line
            </Command>
          </>
        );
      case 'motion':
        return (
          <>
            <MoveDirections
              title={title}
              direction={direction}
              select={relative}
              close={inlineMotion ? () => open() : undefined}
              nudge={
                !keyboardHints && !dirty && selection.ids.length
                  ? (delta) => guard(() => apply(deltaDraft(selection, delta)))
                  : undefined
              }
            />
            {!!(selection.edge || selection.chain) && (
              <>
                <Command onClick={() => relative('Outside')}>Outside</Command>
                <Command onClick={() => relative('Inside')}>Inside</Command>
              </>
            )}
            <Command label='Move' onClick={() => motion('move')}>
              Move · X/Y
            </Command>
            {only && (
              <Command label='Absolute coordinates' onClick={() => motion('absolute')}>
                Position · X / Y
              </Command>
            )}
            <Command disabled={!normalAxis} onClick={() => motion('normal')}>
              Normal
            </Command>
            {draft && <Command onClick={() => motion('distance')}>Distance</Command>}
            {ordered && <Command onClick={() => view('zone')}>Range</Command>}
            {(selection.edge || selection.chain) && !dirty && (
              <Command onClick={startAlong}>Along line</Command>
            )}
            {selection.edge && !dirty && (
              <>
                <Command
                  onClick={() => {
                    setLengthDelta(false);
                    setLength(undefined);
                    view('length');
                  }}
                >
                  Set length
                </Command>
                <Command
                  onClick={() => {
                    setLengthDelta(true);
                    setLength(undefined);
                    view('length');
                  }}
                >
                  Change length
                </Command>
              </>
            )}
            {!!grips.length && !dirty && (
              <Command onClick={() => view('curve')}>Curve handles</Command>
            )}
          </>
        );
      case 'anchor':
        return (
          <>
            {(
              [
                ['start', 'pin ' + endNames[0]],
                ['end', 'pin ' + endNames[1]],
                ['center', 'move both ends'],
              ] as const
            ).map(([k, label]) => (
              <Command
                key={k}
                pressed={anchor === k}
                onClick={() => {
                  previewLength(length ?? '', k);
                  open();
                }}
              >
                <span className='normal-case'>{label}</span>
              </Command>
            ))}
            <label className='flex min-h-11 items-center gap-2 px-2'>
              <CheckboxCommon
                checked={keep}
                onChange={(v) => previewLength(length ?? '', anchor, v)}
              />
              Keep neighbouring outline points
            </label>
          </>
        );
      case 'handle':
        return (
          <>
            {!keyboardHints && !dirty && activeGrip && (
              <FineMove
                labelled
                large={5}
                move={(x, y) =>
                  guard(() =>
                    apply(
                      curveDraft(activeGrip, plus(activeGrip.curve[activeGrip.handle], { x, y })),
                    ),
                  )
                }
              />
            )}
            {grips.map((g, i) => (
              <Command
                key={i}
                disabled={dirty && g !== activeGrip}
                pressed={g === activeGrip}
                onClick={() => {
                  setHandleIndex(i);
                  open();
                }}
              >
                {handleName(g)} · {outlineDirection(g.anchor, gripTo(g))}{' '}
                {mm(dist(g.anchor, gripTo(g)))}
              </Command>
            ))}
            <Command disabled={dirty} onClick={() => motion('move')}>
              Move
            </Command>
          </>
        );
      case 'range':
        return (
          <>
            {!atSelection && (
              <div className='border-b border-borderColor p-2'>Influence along the contour</div>
            )}
            <Command
              pressed={single}
              onClick={() => {
                changeReach(activeReach, !single);
                open();
              }}
            >
              {only ? 'Point only' : 'Selection only'}
            </Command>
            <Command
              onClick={() => {
                setLinked(false);
                changeReach(cap);
                open();
              }}
            >
              To corners
            </Command>
            <Command
              pressed={beyond}
              onClick={() => {
                setBeyond(!beyond);
                setLinked(false);
                changeReach(
                  beyond
                    ? {
                        before: Math.min(cap.before, reach.before),
                        after: Math.min(cap.after, reach.after),
                      }
                    : reach,
                  single,
                );
                open();
              }}
            >
              Allow past corners
            </Command>
            {(['before', 'after'] as const).map((side, i) => (
              <label key={side} className='block p-2'>
                {reachLabel(i)} · {mm(single ? 0 : activeReach[side])} of {mm(limits[side])}
                <Input
                  type='range'
                  min={0}
                  max={linked ? Math.min(limits.before, limits.after) : limits[side]}
                  step='any'
                  aria-label={'Influence ' + reachLabel(i)}
                  value={single ? 0 : activeReach[side]}
                  onChange={(e) => changeSide(side, e.currentTarget.value)}
                />
              </label>
            ))}
          </>
        );
      case 'mode':
      case 'actions':
        return (
          <>
            {!atSelection && (
              <div className='border-b border-borderColor p-2 text-labelColor'>
                {tab === 'curve'
                  ? 'Curve continuity'
                  : title + ' · ' + (stitch ? 'stitch line' : 'cut line')}
              </div>
            )}
            {selection.edge && panel === 'actions' && (
              <Command
                onClick={() => {
                  open();
                  guard(() => {
                    const at = atEdge(selection.edge!);
                    smoothPoint(
                      dist(at, vertices[first]!.pointMm) <= dist(at, vertices[last]!.pointMm)
                        ? selection.edge!.startId
                        : selection.edge!.endId,
                    );
                  });
                }}
              >
                Smooth nearest end
              </Command>
            )}
            {curveKey && (
              <>
                <Command
                  disabled={dirty}
                  pressed={smooth.has(curveKey)}
                  onClick={() => {
                    open();
                    guard(() => smoothPoint(curveKey));
                  }}
                >
                  Smooth
                </Command>
                <Command
                  disabled={dirty}
                  pressed={!smooth.has(curveKey)}
                  onClick={() => {
                    const s = new Set(smooth);
                    s.delete(curveKey);
                    setSmooth(s);
                    open();
                  }}
                >
                  Corner
                </Command>
              </>
            )}
            {!!grips.length && (
              <>
                {panel === 'actions' && (
                  <Command onClick={() => view('curve')}>Curve handles</Command>
                )}
                <Command
                  pressed={locked}
                  disabled={dirty}
                  onClick={() => {
                    setLocked(!locked);
                    open();
                  }}
                >
                  Lock tangent
                </Command>
              </>
            )}
            {panel === 'actions' && edge && (
              <>
                <Command
                  onClick={() => {
                    chooseHit({ kind: 'edge', edge });
                    setTab('length');
                  }}
                >
                  Set length
                </Command>
                {handoff && boundaryReferencePath(fixture, id, handoff) && (
                  <Command disabled={dirty} onClick={() => openLines(handoff)}>
                    Topstitch this edge
                  </Command>
                )}
                <span className='block border-t border-borderColor px-2 py-1 text-control text-labelColor'>
                  Draft actions · Undo available
                </span>
                <Command
                  disabled={dirty}
                  onClick={() => {
                    open();
                    split(edge);
                  }}
                >
                  Split
                </Command>
                <Command
                  disabled={dirty}
                  onClick={() => {
                    open();
                    guard(() => onNotch(only?.pointMm ?? atEdge(edge)));
                  }}
                >
                  Notch
                </Command>
                {!cutMode && (
                  <Command disabled={dirty} onClick={() => open('allowance')}>
                    Seam allowance
                  </Command>
                )}
                {previewMarks?.notches.map((n, i) => {
                  const at = only?.pointMm ?? atEdge(edge);
                  const markId =
                    'markId' in n && typeof n.markId === 'string' ? n.markId : undefined;
                  if (!markId || !fixture.authoredPatternMarks?.some((m) => m.id === markId))
                    return null;
                  const anchor =
                    'seamSourceAt' in n && n.seamSourceAt ? (n.seamSourceAt as Point) : n.at;
                  return dist(at, stitch ? anchor : n.at) < Math.max(3, unit * 14) ? (
                    <Command
                      key={markId}
                      disabled={dirty}
                      onClick={() =>
                        guard(() => {
                          operate({ kind: 'remove-notch', id: markId });
                          choose(empty);
                        })
                      }
                    >
                      Remove notch {i + 1}
                    </Command>
                  ) : null;
                })}
                {only && canDelete(only.vertexId) && (
                  <Command onClick={() => open('delete')}>Delete point</Command>
                )}
              </>
            )}
          </>
        );
      case 'delete':
        return (
          <div className='w-64 max-w-full p-1'>
            <div>Remove this point?</div>
            {deletion?.error ? (
              <div role='alert' className='py-stack text-error'>
                {deletion.error}
              </div>
            ) : (
              <>
                <div className='py-stack text-labelColor'>
                  The dashed line shows the previous contour.
                </div>
                <Command pressed={preserve} onClick={() => setPreserve(!preserve)}>
                  Protect shape {preserve ? 'on' : 'off'}
                </Command>
                <div className='flex items-center gap-2'>
                  Max {mm(deletion?.deviation ?? 0)}
                  {preserve && (
                    <Input
                      className='w-20'
                      aria-label='Removal tolerance in mm'
                      inputMode='decimal'
                      value={limitText}
                      onChange={(e) => setLimitText(e.currentTarget.value)}
                    />
                  )}
                </div>
                {preserve && !canRemove && (
                  <div className='text-error'>
                    Outside tolerance. Keep the point or allow a shape change.
                  </div>
                )}
                {deletion?.effects?.map((e, i) => <div key={i}>{e.label}</div>)}
              </>
            )}
            <div className='flex justify-between'>
              <Command onClick={() => open()}>Keep point</Command>
              <Command
                disabled={!canRemove}
                onClick={() =>
                  guard(() => {
                    if (only) onDelete(only.vertexId);
                    choose(empty);
                  })
                }
              >
                Confirm removal
              </Command>
            </div>
          </div>
        );
      case 'pick':
        return (
          <div data-contour-picker='' className='w-72'>
            <div className='flex items-center justify-between pl-2'>
              <span>Choose a point or edge</span>
              {pickMarks.length > 1 && (
                <span className='text-control'>{mm(dist(pickMarks[0]!.p, pickMarks[1]!.p))}</span>
              )}
              <Command onClick={() => open()}>Close</Command>
            </div>
            <DetailView
              points={sourcePoints}
              center={detailCenter}
              scale={detailScale}
              marks={pickMarks}
              focus={pickMarks.findIndex((m) => m.i === highlight)}
              selectMark={(i) => pick(pickMarks[i]!.i)}
            />
            <details className='px-2 text-labelColor'>
              <summary className='cursor-pointer py-2'>Exact position</summary>X {mm(pickCenter.x)}{' '}
              · Y {mm(pickCenter.y)}
              {choices[highlight]?.kind === 'point'
                ? ' · Point ' + (indexOf(choices[highlight].id) + 1)
                : ''}
            </details>
            <div className='max-h-52 overflow-auto'>
              {choices.map((hit, i) => {
                const p = position(hit);
                if (!p) return null;
                return (
                  <div
                    key={i}
                    data-picker-vertex={hit.kind === 'point' ? indexOf(hit.id) + 1 : undefined}
                    onMouseEnter={() => setHighlight(i)}
                    className='[&>button]:w-full'
                  >
                    <Command pressed={i === highlight} onClick={() => pick(i)}>
                      <span className='w-5 text-left'>{i + 1}</span>
                      <span>
                        {hit.kind === 'point'
                          ? cornerIds.has(hit.id)
                            ? 'Corner'
                            : 'Point'
                          : 'Edge'}
                      </span>
                      <span className='ml-auto normal-case tabular-nums text-control'>
                        {i === highlight
                          ? 'In view'
                          : dist(p, pickCenter) > 0.001
                            ? outlineDirection(pickCenter, p) + ' ' + mm(dist(p, pickCenter))
                            : 'Same position'}
                      </span>
                    </Command>
                  </div>
                );
              })}
            </div>
          </div>
        );
      case 'table':
        return null;
      case 'seams':
        return (
          <>
            <div className='flex items-center gap-1 pl-2'>
              {currentSeams.length > 1 && (
                <>
                  <Command
                    label='Previous seam'
                    onClick={() =>
                      setReviewKey(
                        currentSeams[(reviewIndex + currentSeams.length - 1) % currentSeams.length]!
                          .id,
                      )
                    }
                  >
                    ←
                  </Command>
                  <span>
                    {reviewIndex + 1}/{currentSeams.length}
                  </span>
                  <Command
                    label='Next seam'
                    onClick={() =>
                      setReviewKey(currentSeams[(reviewIndex + 1) % currentSeams.length]!.id)
                    }
                  >
                    →
                  </Command>
                </>
              )}
              <span className='mr-auto truncate text-labelColor'>
                {worst && seamLabel(worst.name)}
              </span>
              <Command label='Close' onClick={() => open()}>
                ×
              </Command>
            </div>
            {canJoin && (
              <Command pressed disabled={!!warning} onClick={together}>
                Edit together
              </Command>
            )}
            {worst && candidate && (
              <PairPreview
                fixture={candidate}
                change={worst}
                active={id}
                expand={() => open('table')}
              />
            )}
            {review && <ReviewNotes review={review} />}
            {repair ? (
              <Command onClick={() => stageRepair()}>Undo notch shift</Command>
            ) : shift?.repair ? (
              <Command pressed onClick={() => stageRepair(shift.repair)}>
                Return Notch {shift.index! + 1} · {signed(shift.repair.delta)}
              </Command>
            ) : (
              shift &&
              shift.priority >= 3 && <Command onClick={cancel}>Revert contour change</Command>
            )}
            {review && canvas && worst && (
              <ContourReport
                key={worst.id}
                review={{ ...review, seams: [worst] }}
                canvas={canvas}
                id={id}
              />
            )}
          </>
        );
    }
  };
  function switchTool(next: EditTool, ends?: { startId: string; endId: string }) {
    if (dirty || gesture.current) return;
    ruler.exit();
    open();
    release();
    lastTap.current = undefined;
    setMulti(next === 'multi');
    if (next === 'multi' || next === 'nodes') {
      setHand(undefined);
      if (
        ends &&
        indexOf(ends.startId) >= 0 &&
        indexOf(ends.endId) >= 0 &&
        (ends.startId !== selection.ids[0] || ends.endId !== selection.ids.at(-1))
      ) {
        choose({
          ids: range(ends.startId, ends.endId),
          edge: { ...ends, index: indexOf(ends.startId), ratio: 0.5 },
        });
      }
      if (next === 'nodes' && selection.ids.length > 1 && !ordered && !ends) choose(empty);
      return;
    }
    setHand(next);
  }
  function startHand(mode: HandTool = 'bend') {
    clearDraft();
    setMulti(false);
    setHand(mode);
  }
  const available =
    !covered && !panel && !dirty && pad === undefined && !ruler.active && tab === 'move';
  function useTool(k: DeskTool) {
    if (k === 'multi') {
      setMulti(!multi);
      return;
    }
    if (k === 'measure') {
      ruler.display();
      return;
    }
    if (k === 'offset' || k === 'construct') {
      if (!plan.internal) {
        setError('Construction is unavailable for this source.');
        return;
      }
      openLines(k === 'offset' ? handoff : undefined, undefined, k);
      return;
    }
    if (k === 'direct' || k === 'select') {
      deskState.setPoints(k === 'direct');
      setMulti(false);
      choose(empty);
      if (k === 'select' && plan.internal) openLines(undefined, undefined, k);
      return;
    }
    if (
      (k === 'pen' || k === 'trace') &&
      !selection.edge &&
      !selection.chain &&
      !selection.ids.length &&
      plan.internal
    ) {
      openLines(undefined, undefined, k);
      return;
    }
    startHand(k);
  }
  function handSpan() {
    if (selection.edge) return selection.edge;
    if (selection.chain) return { startId: selection.ids[0]!, endId: selection.ids.at(-1)! };
    if (selection.ids.length === 2) {
      const [a, b] = selection.ids as [string, string];
      const length = (x: string, y: string) =>
        polylineLength((edgeLengthSpan(vertices, x, y) ?? []).map((v) => v.pointMm));
      return length(a, b) <= length(b, a) ? { startId: a, endId: b } : { startId: b, endId: a };
    }
    if (hand === 'pen' && selection.ids.length === 1) {
      const key = selection.ids[0]!;
      const record = plan.geometry?.editablePaths?.find(
        (p) =>
          p.pieceId === id &&
          p.sewing === !!stitch &&
          edgeLengthSpan(vertices, p.start, p.end)?.some((v) => v.vertexId === key),
      );
      if (record) return { startId: record.start, endId: record.end };
    }
  }
  if (hand && canvas)
    return (
      <HandEditor
        rail={rail}
        firstTool={hand}
        changeTool={switchTool}
        plan={plan}
        fixture={fixture}
        vertices={vertices}
        runs={runs}
        authored={authored}
        id={id}
        name={pieces.find((p) => p.id === id)?.label ?? id}
        sewing={!!stitch}
        unit={unit}
        touch={touch}
        initial={handSpan()}
        canvas={canvas}
        desk={desk}
        stage={stage}
        reference={reference}
        skipped={skipped}
        tolerance={tolerance}
        undo={undo}
        redo={redo}
        close={() => setHand(undefined)}
      />
    );
  return (
    <>
      <g
        data-shirt-inline-edit=''
        aria-label='Inline contour editing'
        data-contour-detail={
          tab === 'zone' || tab === 'curve' || tab === 'along' || tab === 'length' || draft || panel
            ? ''
            : undefined
        }
        ref={group}
        onFocusCapture={(event) => {
          const nav = event.target.getAttribute('data-contour-nav');
          if (nav && !nav.startsWith('grip:')) setRoving(nav);
        }}
        aria-description={
          keyboardHints
            ? 'Page Up and Page Down navigate. Enter selects. Arrows move. Shift F10 opens actions.'
            : undefined
        }
        className='touch-none select-none [-webkit-touch-callout:none]'
        onPointerDownCapture={() => {
          pressedLine.current = null;
        }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerLeave={() => setHover(undefined)}
        onLostPointerCapture={(e) => {
          if (gesture.current?.pointerId === e.pointerId) cancel();
        }}
        onPointerCancel={(e) => {
          if (gesture.current?.pointerId === e.pointerId) cancel();
        }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!(e.target instanceof Element) || gesture.current?.held || (pending && draft)) return;
          const area = canvas?.getBoundingClientRect();
          if (area) setRight(e.clientX < area.left + area.width / 2);
          const matrix = e.currentTarget.getScreenCTM()?.inverse();
          if (!matrix) return;
          const hits = findHits(local({ x: e.clientX, y: e.clientY }, matrix), e.target, false);
          setChoices(hits);
          showMenu(hits[0]!);
        }}
      >
        <polygon
          data-contour-box-surface=''
          points={coords(sourcePoints)}
          fill='transparent'
          className='cursor-crosshair'
        />
        {available &&
          innerPaths.map((line) => (
            <polyline
              key={line.id}
              data-desk-line={line.id}
              points={coords(
                line.path.length === 1
                  ? [line.path[0]!, { x: line.path[0]!.x + 0.01, y: line.path[0]!.y }]
                  : line.path,
              )}
              stroke='transparent'
              strokeWidth={(touch ? 18 : 9) * unit}
              fill='none'
              strokeLinecap='round'
              pointerEvents='stroke'
              className='cursor-pointer hover:stroke-highlightColor hover:stroke-opacity-25'
              onPointerDown={(e) => {
                e.stopPropagation();
                if (e.button !== 0 || !e.isPrimary) return;
                if (!surface || multi || e.shiftKey) {
                  pressedLine.current = e.currentTarget;
                  return;
                }
                surface.contact.current = e.nativeEvent;
                openLines(undefined, line.id, deskState.points ? 'direct' : 'select');
              }}
              onPointerUp={(e) => e.stopPropagation()}
              onPointerCancel={() => {
                pressedLine.current = null;
              }}
              onClick={(e) => {
                e.stopPropagation();
                // Finishing a measurement removes its hit layer before touch click.
                // Only open a line when the press actually started on it.
                if (e.detail && pressedLine.current !== e.currentTarget) return;
                pressedLine.current = null;
                openLines(
                  undefined,
                  line.id,
                  multi || e.shiftKey ? 'multi' : deskState.points ? 'direct' : 'select',
                );
              }}
            />
          ))}
        {draft && (
          <path
            d={'M' + coords(sourcePoints) + 'Z M' + coords(positions) + 'Z'}
            pointerEvents='none'
            fillRule='evenodd'
            fill={stroke}
            fillOpacity={0.14}
          />
        )}
        {draft && (
          <polygon
            data-contour-original=''
            points={coords(sourcePoints)}
            stroke={ink}
            strokeDasharray='4 3'
            fill='none'
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        )}
        {deletion?.path && (
          <polygon
            data-delete-preview=''
            points={coords(sourcePoints)}
            fill='none'
            stroke={ink}
            strokeDasharray='4 3'
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        )}
        {reference && (
          <polygon
            data-contour-reference={stitch || !inner ? 'cut' : 'sewing'}
            points={coords(reference)}
            stroke={ink}
            strokeDasharray='5 3'
            fill='none'
            strokeOpacity={0.75}
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        )}
        {fieldAnchor && (
          <circle
            data-input-anchor=''
            r={unit}
            fill='none'
            pointerEvents='none'
            cx={fieldAnchor.x}
            cy={-fieldAnchor.y}
          />
        )}
        {edgePreview && (
          <g pointerEvents='none' data-allowance-preview=''>
            <polygon
              points={coords([...edgePreview.before, ...[...edgePreview.after].reverse()])}
              fill={stroke}
              fillOpacity={0.22}
            />
            <polyline
              points={coords(edgePreview.after)}
              stroke={stroke}
              strokeWidth={3}
              fill='none'
              vectorEffect='non-scaling-stroke'
            />
          </g>
        )}
        <polygon
          data-contour-basis={stitch || (!inner && net) ? 'sewing' : 'cut'}
          data-shirt-edit-contour=''
          points={coords(deletion?.path ?? positions)}
          fill='none'
          stroke={exact?.error ? 'var(--color-error)' : stroke}
          strokeWidth={2}
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
        {crossing && (
          <g data-crossing='' pointerEvents='none' stroke='var(--color-error)' fill='none'>
            {crossing.lines.map((line, i) => (
              <polyline key={i} points={coords(line)} strokeWidth={3 * unit} />
            ))}
            <circle cx={crossing.at.x} cy={-crossing.at.y} r={11 * unit} strokeWidth={1.5 * unit} />
          </g>
        )}
        {previewMarks && previewMarks.notches.length > 0 && (
          <g data-contour-preview-notches={exact?.plan ? 'preview' : 'saved'} pointerEvents='none'>
            <CadTablePieceFeatureMarks
              features={previewMarks}
              unit={unit}
              materialRings={[stitch && reference ? reference : positions]}
              hiddenLayers={
                new Set([
                  'pieceLabel',
                  'materialLabel',
                  'textMarks',
                  'pointMarks',
                  'drills',
                  'fold',
                  'internal',
                  'grain',
                  'seamAllowance',
                ])
              }
              notchDisplay={{
                showAllowance: cutMode,
                resolveId: () => '',
                onSelect: () => {},
              }}
            />
          </g>
        )}
        {hover && !draft && (
          <polyline
            data-contour-hover=''
            points={pts(range(hover.startId, hover.endId))}
            stroke={stroke}
            strokeOpacity={0.35}
            strokeWidth={7}
            vectorEffect='non-scaling-stroke'
            fill='none'
            pointerEvents='none'
          />
        )}
        {(selection.edge || selection.chain) && (
          <polyline
            data-selected-contour-edge=''
            points={pts(selection.ids)}
            stroke={ink}
            strokeWidth={2.5}
            vectorEffect='non-scaling-stroke'
            fill='none'
            pointerEvents='none'
          />
        )}
        {projected?.section && (
          <polyline
            points={coords(projected.section)}
            stroke={ink}
            strokeWidth={2.5}
            vectorEffect='non-scaling-stroke'
            fill='none'
            pointerEvents='none'
          />
        )}
        {edits &&
          (projected?.section ||
            (selection.edge && draft && !draft.cursor && (tab === 'move' || tab === 'length'))) &&
          (() => {
            const line =
              projected?.section ??
              selection.ids.map((k) => positions[indexOf(k)]!).filter(Boolean);
            if (!line.length) return null;
            const p = line[Math.floor((line.length - 1) / 2)]!,
              q = line[Math.ceil((line.length - 1) / 2)]!;
            return (
              <text
                data-edge-dimension=''
                x={(p.x + q.x) / 2}
                y={-(p.y + q.y) / 2 - 12 * unit}
                textAnchor='middle'
                fontSize={12 * unit}
                fill={ink}
                stroke={paper}
                strokeWidth={3 * unit}
                paintOrder='stroke'
                pointerEvents='none'
              >
                {projected?.caption || (tab === 'length' ? mm(nextLength) : describeEdit(draft!))}
              </text>
            );
          })()}
        {panel === 'pick' && (
          <circle
            data-pick-anchor=''
            cx={pickCenter.x}
            cy={-pickCenter.y}
            r={12 * unit}
            stroke={stroke}
            fill='none'
            strokeWidth={2 * unit}
            pointerEvents='none'
          />
        )}
        {tab === 'zone' &&
          ordered &&
          !single &&
          edits &&
          (['before', 'after'] as const).map((side, i) => {
            const length = activeReach[side],
              n = Math.min(64, Math.ceil(length / (unit * 8)));
            const samples = Array.from({ length: n + 1 }, (_, j) =>
              alongOutline(vertices, i ? last : first, i ? 1 : -1, (length * j) / (n || 1)),
            );
            return (
              <g
                key={side}
                data-influence-side={side}
                pointerEvents='none'
                stroke={stroke}
                fill='none'
              >
                <polyline points={coords(samples)} strokeWidth={6 * unit} opacity={0.2} />
                <polyline
                  points={coords(samples)}
                  strokeWidth={1.5}
                  strokeDasharray={i ? '5 3' : undefined}
                  vectorEffect='non-scaling-stroke'
                />
                {samples.map((p, j) => (
                  <path
                    key={j}
                    strokeWidth={unit}
                    d={
                      'M' +
                      (p.x - 2 * unit) +
                      ' ' +
                      (-p.y + 3 * unit) +
                      'l' +
                      4 * unit +
                      ' ' +
                      -6 * unit
                    }
                  />
                ))}
              </g>
            );
          })}
        {vertices.map(({ vertexId }, i) => {
          const b = vertices[(i + 1) % count]!;
          const p = positions[i]!,
            q = positions[(i + 1) % count]!;
          const keyboard = runs.get(i)?.startId === vertexId;
          return (
            <line
              key={vertexId}
              x1={p.x}
              y1={-p.y}
              x2={q.x}
              y2={-q.y}
              data-edit-edge-start={vertexId}
              data-edit-edge-end={b.vertexId}
              data-contour-index={i}
              stroke='transparent'
              strokeWidth={touch ? 44 : 10}
              vectorEffect='non-scaling-stroke'
              pointerEvents='stroke'
              className='cursor-move focus:outline-none focus-visible:stroke-highlightColor'
              data-contour-nav={keyboard ? 'edge:' + i : undefined}
              tabIndex={keyboard && tabStop === 'edge:' + i ? 0 : -1}
              role={keyboard ? 'button' : undefined}
              aria-label={keyboard ? 'Select outline edge at point ' + (i + 1) : undefined}
              onKeyDown={(e) => key(e, { kind: 'edge', edge: edgeAt(i) })}
            />
          );
        })}
        {vertices.map(({ vertexId }, i) => {
          if (!visible(i)) return null;
          const { x, y } = positions[i]!;
          const r = (touch ? 22 : 5) * unit;
          const active = selected.has(vertexId) && (!selection.edge || i === first || i === last);
          const pinned =
            active &&
            selection.edge &&
            tab === 'length' &&
            anchor === (i === first ? 'start' : 'end');
          return (
            <g key={vertexId}>
              <rect
                data-contour-point={vertexId}
                role='button'
                aria-label={'Contour point ' + (i + 1)}
                data-contour-nav={'point:' + i}
                tabIndex={tabStop === 'point:' + i ? 0 : -1}
                aria-pressed={active}
                x={x - r}
                y={-y - r}
                width={2 * r}
                height={2 * r}
                fill='transparent'
                className='peer cursor-move outline-none focus:outline-none'
                onKeyDown={(e) => key(e, { kind: 'point', id: vertexId })}
              />
              <circle
                data-contour-point-mark=''
                cx={x}
                cy={-y}
                r={active ? 4 * unit : radius}
                stroke={active ? paper : stroke}
                strokeWidth={1.2}
                fill={active ? ink : paper}
                pointerEvents='none'
                vectorEffect='non-scaling-stroke'
                className='peer-focus-visible:stroke-textColor peer-focus-visible:[stroke-width:2]'
              />
              {pinned && (
                <g
                  data-contour-pinned=''
                  pointerEvents='none'
                  transform={'translate(' + x + ' ' + -y + ') scale(' + unit + ')'}
                >
                  <circle r={9} stroke={ink} fill={paper} />
                  <path
                    d='M-4 -1H4V5H-4Z M-2.5 -1V-3A2.5 2.5 0 0 1 2.5 -3V-1'
                    stroke={ink}
                    strokeWidth={1.4}
                    fill='none'
                  />
                </g>
              )}
              {active && selection.edge && tab !== 'along' && (
                <text
                  data-selected-edge-end={i === first ? 'A' : 'B'}
                  x={x + 6 * unit}
                  y={-y - (pinned ? 12 : 6) * unit}
                  fontSize={11 * unit}
                  fill={ink}
                  stroke={paper}
                  strokeWidth={3 * unit}
                  paintOrder='stroke'
                  pointerEvents='none'
                >
                  {endNames[i === first ? 0 : 1]}
                </text>
              )}
            </g>
          );
        })}
        {edits && only && panel !== 'pick' && (
          <g pointerEvents='none'>
            <circle
              cx={positions[first]!.x}
              cy={-positions[first]!.y}
              r={8 * unit}
              stroke={stroke}
              fill={paper}
              strokeWidth={unit}
            />
            <circle cx={positions[first]!.x} cy={-positions[first]!.y} r={4 * unit} fill={stroke} />
            <text
              data-point-caption=''
              x={positions[first]!.x + 10 * unit}
              y={-positions[first]!.y - 12 * unit}
              fontSize={12 * unit}
              fill={stroke}
              stroke={paper}
              strokeWidth={3 * unit}
              paintOrder='stroke'
              pointerEvents='none'
            >
              {draft && !draft.grips && !draft.cursor
                ? outlineDirection(only.pointMm, positions[first]!) +
                  ' ' +
                  mm(dist(only.pointMm, positions[first]!))
                : title}
            </text>
          </g>
        )}
        {grips.map((grip, i) => {
          const { curve, handle, anchor } = grip;
          const to = gripTo(grip);
          const active = tab === 'curve' && grip === activeGrip;
          if (
            panel === 'pick' ||
            dist(anchor, to) < 0.1 ||
            (draft && !draft.grips) ||
            tab === 'zone'
          )
            return null;
          return (
            <g key={curve.startId + handle}>
              <line
                x1={anchor.x}
                x2={to.x}
                y1={-anchor.y}
                y2={-to.y}
                stroke={stroke}
                strokeDasharray='3 2'
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
              />
              <circle
                data-draft-curve-handle={handle}
                data-grip={i}
                cx={to.x}
                cy={-to.y}
                r={(touch ? 22 : 6) * unit}
                fill='transparent'
                className='peer cursor-move outline-none focus:outline-none'
                role='button'
                aria-label={
                  'Curve ' +
                  (controlCurves.indexOf(curve) + 1) +
                  (handle === 'startControl' ? ' start' : ' end') +
                  ' handle'
                }
                data-contour-nav={'grip:' + i}
                tabIndex={-1}
                onKeyDown={(e) => key(e, { kind: 'handle', grip })}
              />
              {tab === 'curve' && active && !draft?.cursor && dist(anchor, to) > 0 && (
                <line
                  pointerEvents='none'
                  x1={anchor.x}
                  y1={-anchor.y}
                  x2={anchor.x + ((anchor.x - to.x) * 36 * unit) / dist(anchor, to)}
                  y2={-anchor.y + ((to.y - anchor.y) * 36 * unit) / dist(anchor, to)}
                  stroke={stroke}
                  strokeDasharray='4 3'
                  vectorEffect='non-scaling-stroke'
                />
              )}
              {tab === 'curve' && !draft?.cursor && dist(anchor, to) > 0 && (
                <g
                  pointerEvents='none'
                  fill={stroke}
                  stroke={paper}
                  strokeWidth={3 * unit}
                  paintOrder='stroke'
                  fontSize={12 * unit}
                >
                  <text
                    x={to.x}
                    y={-to.y + (to.y > anchor.y ? -12 : 22) * unit}
                    textAnchor='middle'
                  >
                    {handleName(grip)}
                    {active ? ' · ' + mm(dist(anchor, to)) : ''}
                  </text>
                  {active && (
                    <g
                      transform={
                        'translate(' + anchor.x + ' ' + -anchor.y + ') scale(' + unit + ')'
                      }
                    >
                      <path d='M0 0H90' stroke={ink} strokeWidth={1} strokeDasharray='3 3' />
                      <path
                        d={
                          'M38 0 A38 38 0 0 ' +
                          (to.y <= anchor.y ? 1 : 0) +
                          ' ' +
                          (38 * (to.x - anchor.x)) / dist(to, anchor) +
                          ' ' +
                          (38 * (anchor.y - to.y)) / dist(to, anchor)
                        }
                        fill='none'
                        strokeWidth={1.5}
                        stroke={stroke}
                      />
                      <text x={46} y={to.y <= anchor.y ? 16 : -8} fontSize={12} strokeWidth={3}>
                        {Number(handleValues(grip).angle).toFixed(1)}°
                      </text>
                    </g>
                  )}
                </g>
              )}
              <rect
                data-draft-curve-handle-mark={handle}
                x={to.x - 4 * unit}
                y={-to.y - 4 * unit}
                width={8 * unit}
                height={8 * unit}
                fill={active ? stroke : paper}
                stroke={stroke}
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
                className='peer-focus-visible:stroke-textColor'
              />
            </g>
          );
        })}
        {ordered &&
          edits &&
          !single &&
          !draft?.grips &&
          tab === 'zone' &&
          (['before', 'after'] as const).map((side, i) => {
            const p = alongOutline(vertices, i ? last : first, i ? 1 : -1, activeReach[side]);
            const inward =
              p.x > vertices.reduce((sum, v) => sum + v.pointMm.x, 0) / vertices.length;
            return (
              <g key={side} transform={'translate(' + p.x + ' ' + -p.y + ') scale(' + unit + ')'}>
                <rect
                  x={-3.5}
                  y={-3.5}
                  width={7}
                  height={7}
                  fill={paper}
                  stroke={ink}
                  pointerEvents='none'
                />
                <text
                  data-influence-dimension=''
                  textAnchor={inward ? 'end' : 'start'}
                  x={inward ? -6 : 6}
                  y={-6}
                  fontSize={11}
                  fill={ink}
                  stroke={paper}
                  strokeWidth={3}
                  paintOrder='stroke'
                  pointerEvents='none'
                >
                  {reachLabel(i) + ' ' + mm(activeReach[side])}
                </text>
                {tab === 'zone' && (
                  <circle
                    data-contour-limit={side}
                    r={touch ? 22 : 7}
                    fill='transparent'
                    className='cursor-move'
                  />
                )}
              </g>
            );
          })}
        {affected && (
          <g pointerEvents='none'>
            <circle
              data-seam-anchor=''
              cx={affected.at.x}
              cy={-affected.at.y}
              r={unit * 3}
              fill={shift && shift.priority >= 3 ? 'var(--color-error)' : ink}
            />
            {affected.runs?.map((run, i) => (
              <polyline
                key={i}
                points={coords(run.stations.map((s) => s.pointMm))}
                fill='none'
                stroke='var(--color-error)'
                strokeDasharray='5 3'
                strokeWidth={2}
                vectorEffect='non-scaling-stroke'
              />
            ))}
          </g>
        )}
        {worst && panel === 'seams' && (
          <g
            data-contour-seam-trace=''
            pointerEvents={canJoin ? 'stroke' : 'none'}
            className={canJoin ? 'cursor-pointer' : undefined}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              together();
            }}
          >
            {(worst.row?.sides ?? worst.sides)
              .flat()
              .filter((side) => side.pieceId === id)
              .map((side, i) => (
                <polyline
                  key={i}
                  points={coords(side.samples)}
                  fill='none'
                  stroke={stroke}
                  strokeWidth={5}
                  strokeOpacity={0.55}
                  vectorEffect='non-scaling-stroke'
                />
              ))}
          </g>
        )}
        {shift?.at && (
          <g data-contour-notch-shift='' pointerEvents='none'>
            <circle
              cx={shift.at.x}
              cy={-shift.at.y}
              r={unit * 10}
              stroke={ink}
              strokeWidth={unit * 2}
              fill='none'
            />
            <text
              x={shift.at.x + unit * 12}
              y={-shift.at.y - unit * 12}
              fontSize={unit * 12}
              fill={ink}
              stroke={paper}
              strokeWidth={unit * 4}
              paintOrder='stroke'
            >
              Notch {shift.index! + 1}
            </text>
            {panel === 'seams' && shift.target && (
              <>
                <line
                  x1={shift.at.x}
                  y1={-shift.at.y}
                  x2={shift.target.x}
                  y2={-shift.target.y}
                  stroke={ink}
                  strokeDasharray='3 2'
                  vectorEffect='non-scaling-stroke'
                />
                <circle
                  cx={shift.target.x}
                  cy={-shift.target.y}
                  r={unit * 5}
                  stroke={stroke}
                  strokeWidth={unit * 2}
                  fill={paper}
                />
              </>
            )}
          </g>
        )}
        {tab === 'along' && arc && (
          <g data-contour-along='' pointerEvents='none'>
            <polyline
              points={coords(arc.pts)}
              fill='none'
              stroke={ink}
              strokeDasharray='4 3'
              vectorEffect='non-scaling-stroke'
            />
            {[arc.pts[0]!, arc.pts.at(-1)!].map((p, i) => (
              <text
                key={i}
                x={p.x + unit * 7}
                y={-p.y - unit * 10}
                fontSize={unit * 13}
                stroke={paper}
                strokeWidth={unit * 4}
                paintOrder='stroke'
                fill={ink}
              >
                {(!!i === fromEnd ? 'From ' : '') + endNames[i]}
              </text>
            ))}
            {location && (
              <>
                <polyline
                  points={coords(location.trace)}
                  stroke={stroke}
                  strokeWidth={4}
                  vectorEffect='non-scaling-stroke'
                  fill='none'
                />
                <circle
                  cx={location.point.x}
                  cy={-location.point.y}
                  r={unit * 5}
                  fill={stroke}
                  stroke={paper}
                  strokeWidth={unit * 2}
                />
                <text
                  x={location.point.x + unit * 10}
                  y={-location.point.y + unit * 17}
                  fontSize={unit * 12}
                  fill={ink}
                  stroke={paper}
                  strokeWidth={unit * 4}
                  paintOrder='stroke'
                >
                  {mm(num(arcText))}
                </text>
              </>
            )}
          </g>
        )}
        {ends &&
          (tab === 'along' || tab === 'length') &&
          [ends[0]!, ends.at(-1)!].map((p, i) => {
            const pinned = tab === 'along' ? !!i === fromEnd : anchor === (i ? 'end' : 'start');
            const q = tab === 'length' ? positions[i ? last : first] ?? p : p;
            const chooseEnd = () => {
              setPanel(undefined);
              if (tab === 'along') setFromEnd(!!i);
              else previewLength(length ?? '', i ? 'end' : 'start');
            };
            return (
              <g
                key={i}
                data-contour-end={i}
                role='button'
                aria-pressed={pinned}
                aria-label={(tab === 'along' ? 'Measure from ' : 'Pin ') + endNames[i] + ' end'}
                tabIndex={0}
                className='cursor-pointer'
                transform={'translate(' + q.x + ' ' + -q.y + ') scale(' + unit + ')'}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  chooseEnd();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    chooseEnd();
                  }
                }}
              >
                <circle
                  r={Math.min(touch ? 22 : 9, dist(ends[0]!, ends.at(-1)!) / unit / 2)}
                  fill='transparent'
                />
                <circle r={5} stroke={ink} fill={pinned ? ink : paper} strokeWidth={1.5} />
                {pinned && <circle r={2} fill={paper} />}
              </g>
            );
          })}
        {box && (
          <polygon
            data-contour-box=''
            points={coords(box)}
            fill={stroke}
            fillOpacity={0.08}
            stroke={stroke}
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        )}
        {rail.comb && <CurveComb points={positions} unit={unit} closed />}

        <ConstructionInk id={id} unit={unit} fixture={fixture} />
        {available &&
          selection.edge &&
          measured > 0 &&
          (() => {
            const at = atEdge(selection.edge!);
            const caption = mm(measured),
              w = caption.length * 8 + 16;
            return (
              <g
                transform={'translate(' + at.x + ' ' + -at.y + ') scale(' + unit + ')'}
                data-desk-length=''
                className='cursor-pointer'
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setLengthDelta(false);
                  setLength(undefined);
                  view('length');
                }}
              >
                <rect x={-w / 2} y={-45} width={w} height={32} fill='transparent' />
                <text
                  textAnchor='middle'
                  y={-24}
                  fontSize={12}
                  fill={stroke}
                  stroke='var(--color-bgColor)'
                  strokeWidth={4}
                  paintOrder='stroke'
                >
                  {caption}
                </text>
              </g>
            );
          })()}
        {magnet && (
          <g data-desk-guide='' pointerEvents='none' stroke={stroke} strokeWidth={unit} fill='none'>
            {magnet.guide && (
              <polyline points={coords([...magnet.guide])} strokeDasharray={unit * 4} />
            )}
            <circle cx={magnet.at.x} cy={-magnet.at.y} r={unit * 6} />
            <text
              x={magnet.at.x + unit * 10}
              y={-magnet.at.y - unit * 10}
              stroke='var(--color-bgColor)'
              strokeWidth={unit * 3}
              paintOrder='stroke'
              fill={stroke}
              fontSize={unit * 12}
            >
              {magnet.label}
            </text>
          </g>
        )}
        {ruler.inkLayer}
      </g>
      {canvas &&
        createPortal(
          <div
            ref={dock}
            data-contour-tools=''
            data-tool-space={
              (!panel || inlineMotion) && (tab === 'move' || tab === 'curve') ? '' : undefined
            }
            className='pointer-events-none absolute inset-0 z-30 select-none text-small'
            onPointerDown={(e) => {
              // An intervening tool action ends an edge double-tap sequence.
              lastTap.current = undefined;
              e.stopPropagation();
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {(available || (ruler.picking && !covered && !panel)) && (
              <DeskTools
                contour={{
                  notch: () => switchTool('notch'),
                  comb: rail.comb,
                  toggle: () => rail.show(!rail.comb),
                }}
                run={(next) => {
                  if (ruler.picking) ruler.exit();
                  useTool(next);
                }}
                active={
                  ruler.picking
                    ? 'measure'
                    : multi
                      ? 'multi'
                      : deskState.points
                        ? 'direct'
                        : 'select'
                }
                count={multi ? selection.ids.length : 0}
              />
            )}
            {!available &&
              !covered &&
              !panel &&
              pad === undefined &&
              !ruler.picking &&
              !ruler.active &&
              !draft?.cursor && <DeskNavigation />}
            <DeskHeader
              leave={dirty ? undefined : onExit}
              undo={dirty ? undefined : undo}
              redo={dirty ? undefined : redo}
              busy={!!(covered || pad !== undefined || (!desk && dirty))}
              canApply={
                !!(desk && deskState.hasChanges && !dirty && !covered) ||
                !!(!desk && draft && !warning && !draft.cursor && exact?.review)
              }
              apply={desk ? undefined : () => apply()}
              piece={
                <Command menu disabled={dirty} label='Locked piece' onClick={() => open('pieces')}>
                  <span className='truncate normal-case'>
                    {pieces.find((p) => p.id === id)?.label ?? id}
                  </span>
                </Command>
              }
            >
              {gradePoint}
              {draftLine && !measuredLine && !dirty && (
                <Command onClick={resumeRuler}>Edit distance</Command>
              )}
              {namedLine && initialVertex && !dirty && (
                <Command onClick={() => open('edge-allowance')}>{namedLine.name} allowance</Command>
              )}
              {(!surface || (pad !== undefined && !panel && !covered)) && (
                <Command label='Fit piece' onClick={surface ? () => surface.setView() : onFit}>
                  <EnterFullScreenIcon />
                </Command>
              )}
              {!desk && draft && !draft.cursor && (
                <Command
                  label='Keep in draft'
                  disabled={!!warning}
                  onClick={() => apply(draft, undefined, true)}
                >
                  Keep
                </Command>
              )}
            </DeskHeader>
            {ruler.bar}
            {draft?.cursor && hud && (
              <div
                data-contour-delta=''
                className='absolute border border-borderColor bg-bgColor p-2 text-micro tabular-nums'
                style={{
                  left: Math.max(
                    4,
                    Math.min(hud.width - 235, draft.cursor.x - hud.left + (touch ? -112 : 14)),
                  ),
                  top: Math.max(
                    70,
                    Math.min(
                      hud.height - (touch ? 205 : 110),
                      draft.cursor.y -
                        hud.top +
                        (touch ? (draft.cursor.y - hud.top < 235 ? 42 : -166) : -45),
                    ),
                  ),
                }}
              >
                {touch && loupe && (
                  <div data-contour-lens='' className='mb-1 w-52'>
                    <DetailView
                      points={positions}
                      center={loupe}
                      scale={2.5 / unit}
                      marks={[{ p: loupe, name: '' }]}
                      guide={draft.grips?.at(-1)?.grip.anchor}
                      focus={0}
                    />
                  </div>
                )}
                {draft.grips && activeGrip ? (
                  <>
                    {mm(Number(handleValues(activeGrip).length))} · {handleValues(activeGrip).angle}
                    °
                  </>
                ) : (
                  <>{displacement(draft.delta, '\n')}</>
                )}
                {!!measured && (
                  <div>
                    {stitch ? 'Stitch' : 'Cut'} {mm(nextLength)} ({signed(nextLength - measured)})
                  </div>
                )}
              </div>
            )}
            {panel === 'table' && worst && candidate && review && exact?.plan && draft && (
              <PairTable
                change={worst}
                fixture={candidate}
                active={id}
                pieces={pieces}
                projectName={projectName}
                originalChange={describeEdit(draft)}
                editedPoint={!draft.grips && !draft.proposal.target ? only?.vertexId : undefined}
                originalRepair={draft.proposal.repair}
                escape={tableExit}
                touch={touch}
                original={fixture}
                skipped={skipped}
                initial={{ plan: exact.plan, review }}
                inDesk={!!desk}
                together={
                  openDesk
                    ? (history, change, pair) => {
                        openDesk({
                          first: id,
                          change,
                          steps: [
                            { pieceId: id, proposal: draft.proposal },
                            ...history.map((a) => a.step),
                            ...(pair ? [pair] : []),
                          ],
                        });
                        clearDraft();
                      }
                    : undefined
                }
                save={(history) => {
                  if (desk) {
                    desk.stage([
                      { pieceId: id, proposal: draft.proposal },
                      ...history.map((a) => a.step),
                    ]);
                    clearDraft();
                    setPanel(undefined);
                    return;
                  }
                  let final = prepare(draft.proposal);
                  for (const adjustment of history) final = final.adjust(adjustment.step);
                  final.apply(initialVertex ? {} : undefined);
                  clearDraft();
                }}
                close={() => setPanel('seams')}
                edit={(peer, save) => {
                  setPanel(undefined);
                  if (save) apply(draft, peer);
                  else {
                    cancel();
                    onPiece(peer);
                  }
                }}
              />
            )}
            {inlineMotion && (
              <AtDrawing target='[data-input-anchor]' kind='motion' avoid={editObstacles}>
                <div data-motion-menu='' role='group' aria-label='Movement options'>
                  {menu()}
                </div>
              </AtDrawing>
            )}
            {atSelection && (
              <AtDrawing
                target={panel === 'pick' ? '[data-pick-anchor]' : '[data-input-anchor]'}
                kind='selection'
                avoid={editObstacles}
              >
                <div
                  data-contour-panel={panel}
                  data-selection-menu=''
                  role='group'
                  aria-label={allowancePanel ? 'Seam allowance' : 'Selection controls'}
                >
                  {panel !== 'pick' && !allowancePanel && (
                    <div className='flex items-center justify-between pl-2'>
                      <span>
                        {panel === 'range'
                          ? 'Influence along the contour'
                          : panel === 'handle'
                            ? 'Curve handles'
                            : title}
                      </span>
                      <Command label='Close selection controls' onClick={() => open()}>
                        ×
                      </Command>
                    </div>
                  )}
                  {menu()}
                </div>
              </AtDrawing>
            )}
            {panel && panel !== 'table' && !inlineMotion && !atSelection && (
              <div
                data-contour-panel={panel}
                data-top={
                  panel === 'constraints' ||
                  panel === 'pieces' ||
                  panel === 'select' ||
                  panel === 'linked'
                    ? ''
                    : undefined
                }
                className={
                  panel === 'linked' || panel === 'constraints'
                    ? 'right-3 w-72'
                    : panel === 'pieces'
                      ? 'left-12 min-w-48'
                      : panel === 'select'
                        ? 'right-32 min-w-40'
                        : panel === 'seams'
                          ? right
                            ? 'right-3 w-96'
                            : 'left-3 w-96'
                          : panel === 'pick'
                            ? sideName
                            : sideName + ' min-w-48'
                }
              >
                {menu()}
              </div>
            )}
            {warning && (
              <div
                role='alert'
                data-desk-warning={desk ? '' : undefined}
                className={
                  'pointer-events-auto absolute top-20 max-w-xs border border-borderColor bg-bgColor px-3 py-2 text-error ' +
                  (right ? 'left-3' : 'right-3')
                }
              >
                {crossing
                  ? 'The outline crosses at the marked point. Reduce the move or cancel.'
                  : conflict && typeof warning === 'string'
                    ? warning.split('. Cancel the move')[0]
                    : warning}
                {conflict && (
                  <Command
                    label={'Release ' + conflict.label}
                    onClick={() =>
                      guard(() => {
                        stage([
                          { pieceId: id, rules: plan.rules!.filter((r) => r.id !== conflict.id) },
                        ]);
                        // Releasing a saved lock enters the desk and resolves new vertex objects.
                        // Keep the already parsed proposal through that refresh.
                        setError('');
                        setPad(undefined);
                        if (draft) setPending(false);
                        setDraft(
                          (previous) =>
                            previous && { ...previous, proposal: { ...previous.proposal } },
                        );
                      })
                    }
                  >
                    Release
                  </Command>
                )}
                {tab === 'zone' && error && Object.keys(rangeText).length > 0 && (
                  <Command
                    onClick={() => {
                      const side = rangeText.before !== undefined ? 'before' : 'after';
                      changeSide(
                        side,
                        val(linked ? Math.min(limits.before, limits.after) : limits[side]),
                      );
                    }}
                  >
                    Use maximum
                  </Command>
                )}
              </div>
            )}
            <footer data-editing={edits && panel !== 'pick' ? '' : undefined}>
              <div
                className='flex min-w-0 flex-1 items-center gap-1 overflow-x-auto'
                data-shirt-edge-length={tab === 'length' ? '' : undefined}
              >
                {!dirty && (
                  <Command
                    label='Selection options'
                    menu
                    pressed={multi || raw}
                    onClick={() => open('select')}
                  >
                    <BorderDashedIcon />
                    {!edits && <span className='normal-case sm:hidden'>Tools</span>}
                    <span className='hidden sm:inline normal-case'>
                      {!edits && 'Tools · '}
                      {cutMode || (!inner && !stitch && !net) ? 'Cut edge' : 'Stitch line'}
                    </span>
                  </Command>
                )}
                {panel === 'pick' ? (
                  <span className='px-2 text-labelColor'>
                    {keyboardHints ? '↑ ↓  Preview · Enter to select' : 'Select a row'}
                  </span>
                ) : !edits ? (
                  <>
                    <span className='px-2 text-labelColor'>
                      {multi ? 'Select points to add or remove' : 'Select a point or edge'}
                    </span>
                  </>
                ) : (
                  <>
                    {tab !== 'curve' &&
                      tab !== 'along' &&
                      tab !== 'zone' &&
                      (choices.length > 1 && !dirty ? (
                        <Command
                          menu
                          label='Nearby targets'
                          onClick={() => {
                            setAddPick(multi);
                            setHighlight(0);
                            open('pick');
                          }}
                        >
                          <span className='normal-case'>{title}</span>
                        </Command>
                      ) : (
                        <span className='shrink-0 px-1 text-labelColor'>{title}</span>
                      ))}
                    <AtDrawing target='[data-input-anchor]' kind='edit' avoid={editObstacles}>
                      <Command
                        menu
                        label={modeName === 'Move' ? 'X / Y' : modeName}
                        disabled={(tab === 'length' && dirty) || (tab === 'zone' && !!error)}
                        onClick={() =>
                          open(tab === 'curve' ? 'handle' : tab === 'zone' ? 'range' : 'motion')
                        }
                      >
                        {direction &&
                          tab === 'move' &&
                          !typedDirection.current &&
                          direction in directions && (
                            <span aria-hidden='true'>
                              {
                                {
                                  Down: '↓',
                                  Up: '↑',
                                  Left: '←',
                                  Right: '→',
                                  Inside: '',
                                  Outside: '',
                                }[direction]
                              }
                            </span>
                          )}
                        {modeName === 'Move' ? 'X / Y' : modeName}
                      </Command>
                      <Fields
                        floating
                        items={fieldItems}
                        touch={touch}
                        pad={pad}
                        onPad={(i) => {
                          setPanel(undefined);
                          setPad(i);
                        }}
                        right={right}
                        flip={() => setRight(!right)}
                      />
                    </AtDrawing>
                    {tab === 'along' ? (
                      <>
                        <Command menu onClick={() => open('origin')}>
                          <span className='normal-case'>
                            From {endNames[fromEnd ? 1 : 0]} · {sewing ? 'stitch' : 'cut'}
                          </span>
                        </Command>
                        <span className='hidden lg:inline'>{arc && mm(arc.total)}</span>
                      </>
                    ) : modeName === 'Normal' ? (
                      <span
                        data-normal-vector=''
                        className='shrink-0 px-1 text-control tabular-nums'
                        aria-live='polite'
                      >
                        {draft ? (
                          <>{displacement(draft.delta, '\n')}</>
                        ) : (
                          <>
                            + outside
                            <br />− inside
                          </>
                        )}
                      </span>
                    ) : null}
                    {tab === 'along' ? null : tab === 'curve' && activeGrip ? (
                      <Command
                        menu
                        pressed={locked || smooth.has(activeGrip.vertexId)}
                        onClick={() => open('mode')}
                      >
                        {locked ? 'Locked' : smooth.has(activeGrip.vertexId) ? 'Smooth' : 'Corner'}
                      </Command>
                    ) : tab === 'zone' ? (
                      <>
                        <Command
                          pressed={linked}
                          onClick={() => {
                            setLinked(!linked);
                            if (!linked)
                              changeSide(
                                'before',
                                val(Math.min(activeReach.before, limits.after)),
                                true,
                              );
                          }}
                        >
                          Equal
                        </Command>
                        <Command disabled={!!error} onClick={() => motion('move')}>
                          Move
                        </Command>
                      </>
                    ) : tab === 'length' ? (
                      <Command menu onClick={() => open('anchor')}>
                        <span className='normal-case'>
                          {anchor === 'center'
                            ? 'move both'
                            : 'pin ' + endNames[anchor === 'start' ? 0 : 1]}
                        </span>
                      </Command>
                    ) : (
                      <>
                        {ordered && panel !== 'motion' && (
                          <Command onClick={() => view('zone')}>Range</Command>
                        )}
                        {!dirty &&
                          selection.ids.length === 2 &&
                          !selection.edge &&
                          !selection.chain && <Command onClick={() => asChain()}>Chain</Command>}
                        {!dirty && selection.chain && (
                          <Command onClick={() => asChain(true)}>Reverse</Command>
                        )}
                      </>
                    )}
                    {!dirty && !!(selection.edge || selection.chain) && tab === 'move' && (
                      <Command onClick={startAlong}>Along</Command>
                    )}
                    {!dirty &&
                      tab !== 'along' &&
                      (only || selection.edge) &&
                      tab !== 'curve' &&
                      tab !== 'zone' && (
                        <Command label='Actions' onClick={() => open('actions')}>
                          <DotsHorizontalIcon />
                        </Command>
                      )}
                  </>
                )}
              </div>
              <div className='ml-auto' />
              {(worst || repair || hasNotes) && (
                <AtDrawing
                  target={affected ? '[data-seam-anchor]' : '[data-layout-delta]'}
                  kind='seam'
                  avoid='[data-at-drawing=edit]'
                >
                  <Command label='Seam changes' menu onClick={() => open('seams')}>
                    <span className='normal-case'>{worst ? seamLabel(worst.name) : 'Review'}</span>
                    <span
                      role='status'
                      className={
                        'text-left tabular-nums normal-case ' +
                        (shift && shift.priority >= 3 ? 'text-highlightColor' : '')
                      }
                    >
                      {status}
                    </span>
                  </Command>
                </AtDrawing>
              )}
              <Command
                label='Cancel'
                disabled={!edits && !dirty && !warning && !panel}
                onClick={() => {
                  if (dirty || gesture.current || error || tab === 'along') cancel();
                  else if (panel) open();
                  else choose(empty);
                }}
              >
                <span aria-hidden='true' className='hidden max-[30rem]:inline'>
                  ×
                </span>
                <span className='max-[30rem]:hidden'>Cancel</span>
              </Command>
              {tab === 'along' ? (
                <>
                  <Command disabled={!location?.precise} onClick={() => placeAlong(true)}>
                    Notch
                  </Command>
                  <Command main disabled={!location?.precise} onClick={() => placeAlong(false)}>
                    Point
                  </Command>
                </>
              ) : (
                <Command
                  main
                  disabled={!draft || !!warning || (!!repair && !exact?.review)}
                  onClick={() => apply()}
                >
                  <CheckIcon />
                  {desk ? 'Keep' : 'Apply'}
                </Command>
              )}
            </footer>
          </div>,
          canvas,
        )}
    </>
  );
}

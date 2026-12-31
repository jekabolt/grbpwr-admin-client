import {
  useState,
  useCallback,
  useMemo,
  useRef,
  useEffect,
  useLayoutEffect,
  type ReactNode,
  type ClipboardEvent,
  type PointerEvent,
  type MouseEvent,
} from 'react';
import { Button, Input, Select, ViewSwitch } from 'ui';
import { pairTitle, type GradePair } from '../production-issue';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import type { ShirtPom, ShirtMeasurementSpec } from '../points-of-measure';
import {
  measureCut,
  measurementChecks,
  measurementChoices,
  measurementTarget,
} from './measurement';
import { EdgeRules } from './edge-rules';
import { MeasurementRange } from './measurement-range';
import { chestPomId } from '../chest-adjustment';
import {
  fittingChoices,
  fittingRoute,
  type FitVisit,
  type CompareGrading,
  type LoadGradeSize,
} from './comparison';
import { edgeTitle, millimetres, pieceTitle, seamTitle } from './seam-board';
import { gradeFrontLabels } from './front-landmarks';
import { MatchDialog } from './match-dialog';
import { matchEdit, type MatchEdit } from './match-edit';
import { MeasurementReview, MeasurementResult } from './measurement-review';
import { previewMeasurement, type MeasurementPreview } from './fit-measurement';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { gradeSheetFor, saveGradeSheet } from './document';
import {
  changeSizeGroup,
  assignSizeGroup,
  detachSizeGroup,
  groupMembers,
  linkedIds,
} from './groups';
import { GroupEditor } from './group-editor';
import {
  insertGradePoint,
  prepareGradePoint,
  bindGradePoint,
  bindingRepairs,
  checkGradeCuts,
  commitGradeEdit,
  pointValues,
  previewGradeEdit,
  readPieceGrading,
} from './operations';
import {
  gradeNumber,
  gradeTargets,
  gradeReference,
  gradeValue,
  type GradeAxis,
  type GradeMode,
  type GradeScope,
} from './rules';
import { GradeKeypad } from './keypad';
import {
  AdjustMenu,
  DirectionEditor,
  ReferenceEditor,
  offsetInput,
  type DirectionEntry,
} from './direction-editor';
import { localDirection, previewDirection } from './direction';
import {
  changeReach,
  influenceGuide,
  openInfluence,
  reachLimit,
  setInfluence,
  type InfluenceEntry,
} from './influence';
import { InfluenceEditor, InfluenceKeypad } from './influence-editor';
import { previewSmooth } from './smooth';
import { MarkEditor, markDraft, openMark, type MarkEntry } from './mark-editor';
import { markOverlay, markPreview } from './marks';
import { drawingId, followDrawing } from './mark-guides';
import { patternReferences } from '../pattern-marks';
import { HardwareEditor, HardwareReview } from './hardware-editor';
import { GraphicEditor, GraphicReview } from './graphic-editor';
import {
  type GraphicEntry,
  type GraphicSource,
  projectGraphics,
  openGraphic,
  saveGraphic,
} from './graphics';
import {
  type HardwareEntry,
  type Side,
  openHardware,
  hardwareDraft,
  removeHardware,
  gradeHardware,
  pieceFasteners,
  withHardware,
  belongs,
} from './hardware';
import { previewBatch } from './batch';
import { nearbyStations } from './nearby';
import {
  BatchCommands,
  BatchCell,
  pickBatchPoints,
  startSelection,
  GradeChanges,
  type Selection,
} from './batch-panel';
import { GradeSeamReview, useGradePairs, initialReview, type ReviewScroll } from './pair-panel';
import { previewPointCommand } from './point-command';
import { resumeWalk } from './walk-anchor';
import { inspectWalkPoint, contactAlternative, type walkPoint } from './walk-point';
import { inspectInsertion, type WalkInsertion } from './walk-insert';
import { makeGradeWalk, walkSample, WalkCutPreview, WalkReading } from './walk';
import { gradeFrame, stackPoint, stackProtects, stackSpanAt, type GradeStack } from './stack';
import type { GradeContourView } from './contour-jump';
import { contourRuler, type ContourRuler } from './contour-ruler';
import { rulerNotchIssue } from './ruler-notch';
import {
  moveMeasuredNotch,
  notchAtReading,
  openMeasuredNotch,
  type MeasuredSelection,
} from './measured-notch';
import {
  adjacentPoint,
  changeVisible,
  gradePreset,
  gradeScene,
  gradeReadings,
  pointMovement,
  gradeSpan,
  type GradeSpan,
  nextPointId,
  type GradePreview,
  type GradeVisibility,
  studioGrades,
  type GradeSelection,
  type GradeStyle,
} from './view';
import { GradeDisplayContext, type GradeDisplay } from './drawing';
import { GradeDivider } from './resize';
import { GradeFitReadout, createGradeScale } from './scale';
import { SHEET_INK } from '../vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { GradeIcon, SizeSwatch } from './symbols';
import { GradeLens, GradeMatrix, StackMenu, SizeMenu, strip, signed } from './panels';
import './studio.css';
import { pointAlongCut, releaseGradePoint, type SegmentPick } from './stations';
import { frontRulerOrigins, alongRun } from './front-ruler';
import { internalRulers, internalRoute } from './internal-ruler';
import { internalLandmark, landmarkLines, landmarkReview } from './internal-landmark';
import { LayerMenu } from './layer-menu';
import { PieceLinks } from './piece-links';
import { gradeFusing } from './fusing';
import { FusingEditor } from './fusing-editor';
import { AllowanceSummary } from './allowance-summary';
import { AllowanceEditor } from './allowance-editor';
import { previewAllowanceArtwork } from './allowance';
import { previewDependencies } from './inheritance';
import { applyRevision } from './revision';
import { gradeRun, gridLabel, gridPosition, samePosition, type GridAxis } from './height-grid';
import { configureHeights, addHeightCell } from './height-series';
import { RuleLibrary, type RuleReview } from './rule-library-panel';
import { applyRule, assignmentOf } from './rule-library';
import {
  RevisionActions,
  SupplierRuleReview,
  revisionDetails,
  type RevisionSession,
} from './revision-panel';
import {
  gradingLayers,
  otherHalf,
  gradeArtwork,
  priorOutlines,
  type PriorOutlines,
  type Layers,
  type Isolation,
} from './layers';

type Props = {
  sourceFixture: ShirtFixture;
  measurements: readonly ShirtPom[];
  measurementSpec: ShirtMeasurementSpec;
  onChest?: (size: string) => void;
  onCompareFit?: CompareGrading;
  beginOffset?: import('./seam-offset').BeginOffset;
  loadGradeSize?: LoadGradeSize;
  children: ReactNode;
  className: string;
  canUndo: boolean;
  canRedo: boolean;
  onHistory: (direction: -1 | 1) => void;
  onRecover?: () => void;
  backupStatus?: 'idle' | 'saving' | 'failed';
  historyError?: string;
  pieceId?: string;
  initialSize?: string;
  initialPoint?: string;
  productionPair?: GradePair;
  productionChanged?: boolean;
  fromProduction?: boolean;
  initialView?: GradeContourView;
  onLandmark?: (mark: ReturnType<typeof internalLandmark>) => void;
  onRelink?: (mark: import('../pattern-marks').PatternMark) => void;
  onPosition?: (id: string, size: string, point: string, view: GradeContourView) => void;
  onPreviewNotch?: (
    size: string,
    point: string,
    line: ContourRuler,
    original?: import('../pattern-marks').PatternMark,
  ) => NonNullable<DirectionEntry['notch']>;
  reviewDrawing?: (
    state: WorkspacePatternGeometry,
  ) => ReturnType<typeof import('./internal-frame').reviewGradeDrawing>;
  onContourPoint?: (
    size: string,
    point: string,
    view: GradeContourView,
    line?: ContourRuler,
  ) => void;
  shown: GradeSelection;
  setShown: (selection: GradeSelection) => void;
  styles: ReadonlyMap<string, GradeStyle>;
  setStyles: (styles: Map<string, GradeStyle>) => void;
  fixture: ShirtFixture;
  artworkFixture: ShirtFixture;
  graphic?: GraphicSource;
  loadingGraphic?: boolean;
  inProgress: { current: (() => void) | null };
  opening?: boolean;
  workspace: WorkspacePatternGeometry;
  bounds?: { width: number; height: number };
  onZoom: (action: 'in' | 'out') => void;
  color: (size: string, index: number) => string;
  onChange: (state: WorkspacePatternGeometry) => void;
  onPiece: (id: string) => void;
  onClose: () => void;
  onFit: (pieces?: readonly string[], preview?: readonly ShirtPoint[]) => void;
  captureView?: () => () => void;
  onFacingPartner?: (id?: string) => void;
  busy: boolean;
  pan: boolean;
};
type Entry = { size: string; axis: GradeAxis; mode: GradeMode; text: string; touch?: boolean };
type CellStep = -1 | 0 | 1;

function ruleCells(node: Element) {
  return Array.from(
    node
      .closest('.grade-matrix, .grade-footer')
      ?.querySelectorAll<HTMLInputElement>('input[data-grade-axis]:enabled') ?? [],
  );
}

function ruleInput(label: string) {
  return document.querySelector<HTMLInputElement>(
    '#lekalo-grade-studio input[data-grade-axis][aria-label="' + CSS.escape(label) + '"]',
  );
}
type Menu =
  | 'measurements'
  | 'point'
  | 'tools'
  | 'sizes'
  | 'stack'
  | 'layers'
  | 'move'
  | 'pieces'
  | 'fusing'
  | 'allowance';
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function GradeStudioIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.5}
      aria-hidden
    >
      <path d='M2 18V7Q7 7 7 2H18V18ZM2 10Q10 10 10 5H15V18M2 13Q12 13 12 8V18' />
    </svg>
  );
}

export function GradeStudio({
  sourceFixture,
  measurements,
  measurementSpec,
  onCompareFit,
  onChest,
  beginOffset,
  loadGradeSize,
  children,
  bounds,
  onZoom,
  canUndo,
  canRedo,
  onHistory,
  onRecover,
  backupStatus,
  historyError,
  className,
  pieceId,
  initialSize,
  initialPoint,
  productionPair,
  productionChanged,
  fromProduction,
  initialView,
  onLandmark,
  onRelink,
  onPosition,
  onPreviewNotch,
  reviewDrawing,
  onContourPoint,
  shown,
  setShown,
  styles,
  setStyles,
  fixture,
  artworkFixture,
  graphic,
  loadingGraphic,
  inProgress,
  opening,
  workspace,
  color,
  onChange,
  onPiece,
  onClose,
  onFit,
  captureView,
  onFacingPartner,
  busy,
  pan,
}: Props) {
  const [sharePrompt, askShare] = useState<string>();
  const [dimension, setDimension] = useState<GridAxis>(initialView?.dimension ?? 'size');
  const resolved = useMemo(() => {
    if (!pieceId) return {};
    try {
      const model = readPieceGrading(fixture, workspace, pieceId);
      if (model.sheet.heightGrid) model.gridAxis = dimension;
      return { model };
    } catch (e) {
      return { error: reason(e) };
    }
  }, [fixture, workspace, pieceId, dimension]);
  const { model } = resolved;
  const [lastPiece, setLastPiece] = useState(pieceId);
  const touchField = useRef<HTMLInputElement | null>(null);
  const [size, setSize] = useState(initialSize ?? '');
  const [point, setPoint] = useState(initialPoint ?? '');
  const [copyFrom, setCopyFrom] = useState('');
  const [hover, setHover] = useState<string>();
  const [inspect, setInspect] = useState<GradeSpan>();
  const [pinned, setPinned] = useState<GradeSpan>();
  const [edit, setEdit] = useState(initialView?.edit ?? false);
  const [menu, setMenu] = useState<Menu>();
  const [measureKey, setMeasureKey] = useState('');
  const [measureRange, setMeasureRange] = useState(false);
  const [revision, setRevision] = useState<RevisionSession>();
  const [library, setLibrary] = useState<typeof model>();
  const [ruleReview, setRuleReview] = useState<RuleReview>();
  const comparison = useMemo(
    () => (revision && revision.model === model ? revisionDetails(revision) : undefined),
    [model, revision],
  );
  const [showLens, setLens] = useState(initialView?.lens ?? true);
  const [scale] = useState(createGradeScale);
  const [zoom, setZoom] = useState(initialView?.zoom ?? 4);
  const [showRules, setRules] = useState(initialView?.rules ?? !!initialPoint);
  const [quickXY, setQuickXY] = useState(false);
  const rules = showRules || !!revision;
  const [compare, setCompare] = useState(false);
  const [edgeSide, setEdgeSide] = useState<'before' | 'after'>();
  const [offsetOpen, setOffsetOpen] = useState(false);
  const [review, setReview] = useState(initialReview);
  const [insertion, setInsertion] = useState<{
    plan: WalkInsertion;
    contact: NonNullable<ReturnType<typeof walkPoint>>;
  }>();
  // A seam opened from a fitting can belong to a different sheet. Keep the
  // drawing mounted and its selection intact until an explicit jump to Lens.
  const [inspection, setInspection] = useState<{ piece: string; size: string }>();
  const visit = useRef<FitVisit | undefined>(undefined);
  type HeightSuggestion = import('./height-editor').HeightSuggestion;
  type SeamReturn = {
    piece: string;
    size: string;
    title: string;
    sizeLabel: string;
    dimension: GridAxis;
    review: typeof review;
    position?: ReviewScroll;
    point: string;
    stack?: GradeStack;
    shown: GradeSelection;
  };
  const [backToSeam, setBackToSeam] = useState<SeamReturn>();
  const [suggested, setSuggested] = useState<HeightSuggestion>();
  const transfer = useRef<
    | {
        piece: string;
        size: string;
        lens?: typeof review;
        heights?: HeightSuggestion;
        origin?: SeamReturn;
        resume?: SeamReturn;
      }
    | undefined
  >(undefined);
  const reviewPosition = useRef<ReviewScroll | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);
  const cell = useRef<HTMLInputElement | null>(null);
  // Rules and Quick X/Y render the same edit in different parts of the desk.
  // Move focus with it before paint, including an uncommitted decimal or selection.
  const movingCell = useRef<{
    label: string;
    start: number | null;
    end: number | null;
    direction: HTMLInputElement['selectionDirection'];
  } | null>(null);
  useLayoutEffect(() => {
    const saved = movingCell.current;
    if (!saved) return;
    movingCell.current = null;
    const next = ruleInput(saved.label);
    next?.focus({ preventScroll: true });
    next?.setSelectionRange(saved.start, saved.end, saved.direction ?? undefined);
  }, [rules]);
  const [stack, setStack] = useState<GradeStack | undefined>(initialView?.stack);
  const [stackOrigin, setStackOrigin] = useState('');
  const [stackGuide, setStackGuide] = useState('');
  const [align, setAlign] = useState<'anchor' | 'direction' | 'segment'>();
  const [hits, setHits] = useState<{
    kind: 'sizes' | 'points';
    ids: string[];
    at: ShirtPoint;
    focus: string;
  }>();
  const rulePreview = ruleReview?.plan.preview;
  const [batch, setBatch] = useState<Selection>();
  const picker = batch?.picker;
  const targetPiece = picker?.piece;
  const pickSize = model?.rings.has(size) ? size : model?.sheet.base;
  const pickTarget = useMemo(() => {
    if (!targetPiece || !model || !pickSize) return;
    try {
      const target =
        targetPiece === pieceId
          ? model
          : readPieceGrading(model.fixture, model.workspace, targetPiece);
      if (target.sheet.constant) return { reason: 'Fixed size' };
      const row = target.rings.get(pickSize);
      if (!row || target.stale.has(pickSize) || !samePosition(model.sheet, target.sheet, pickSize))
        return { target, reason: 'No matched cut for ' + gridLabel(model.sheet, pickSize) };
      if (target === model) return { target, row };
      const raw = gradeArtwork(
        artworkFixture,
        targetPiece,
        target.sheet.projectSize ?? target.sheet.base,
      );
      const marks = target.sheet.marks?.length ? markOverlay(gradeScene(target), raw).artwork : raw;
      const hardware = gradeHardware(
        target,
        artworkFixture,
        pieceFasteners(artworkFixture, targetPiece),
      );
      return {
        target,
        row,
        artwork: withHardware(marks, hardware.glyphs, undefined, targetPiece),
      };
    } catch (e) {
      return { reason: reason(e) };
    }
  }, [model, pieceId, targetPiece, artworkFixture, pickSize]);
  const pickingOther = !!pickTarget?.artwork;
  const stations = useMemo(
    () =>
      pickTarget?.row && picker?.nearby ? nearbyStations(pickTarget.row, picker.nearby) : undefined,
    [pickTarget, picker?.nearby],
  );
  // Both panels describe the source point, not the candidates in the close-up.
  const pickingAway = pickingOther || !!picker?.nearby;
  const showMatrix = rules && !pickingAway;
  const awayFromSource = (rulePreview && rulePreview.model !== model) || pickingAway;
  const lens =
    !awayFromSource && (showLens || !!comparison?.item || !!comparison?.assignment || !!hits);
  const [bind, setBind] = useState<string>();
  const [repair, setRepair] = useState<string>();
  const [onEdge, setOnEdge] = useState(false);
  const [choice, setChoice] = useState<{
    model: typeof model;
    indices: number[];
    at?: ShirtPoint;
    showXY?: boolean;
    pick?: SegmentPick;
  }>();
  const candidates = choice?.model === model ? choice?.indices ?? [] : [];
  const pick = choice?.model === model ? choice?.pick : undefined;
  const [release, setRelease] = useState<'all' | 'match'>();
  function endBinding() {
    setBind(undefined);
    setRepair(undefined);
    setChoice(undefined);
    setOnEdge(false);
    setError('');
  }
  const [scope, setScope] = useState<GradeScope>('only');
  const [mode, setMode] = useState<GradeMode>(initialView?.mode ?? 'base');
  const [axisLock, setAxisLock] = useState<'xy' | GradeAxis>('xy');
  const [step, setStep] = useState(1);
  const savedDisplay = initialView?.display;
  const [restore, setRestore] = useState<GradeVisibility | undefined>(savedDisplay?.restore);
  const [layers, setLayers] = useState<Layers>(savedDisplay?.layers ?? gradingLayers);
  const [restoreLayers, setRestoreLayers] = useState<Layers | undefined>(
    savedDisplay?.restoreLayers,
  );
  const [isolation, setIsolation] = useState<Isolation>(savedDisplay?.isolation ?? 'piece');
  const [grid, setGrid] = useState(savedDisplay?.grid ?? true);
  const [pickedMark, setPickedMark] = useState<string | { id: string }>(
    initialView?.drawingId ? { id: initialView.drawingId } : '',
  );
  const pair = pieceId ? otherHalf(workspace.symmetryLinks, pieceId) : undefined;
  const [partner, setPartner] = useState<string | undefined>(savedDisplay?.partner);
  const focusPartner =
    partner && fixture.pieces.some((p) => p.pieceId === partner) ? partner : undefined;
  const isolated = isolation === 'pair' && !pair && !focusPartner ? 'piece' : isolation;
  const facingPartner =
    isolated === 'pair' &&
    focusPartner &&
    focusPartner !== pieceId &&
    model?.rings.size === 1 &&
    workspace.pieces.some((p) => p.id === pieceId && p.facingOf)
      ? focusPartner
      : undefined;
  useLayoutEffect(() => {
    if (!facingPartner || !onFacingPartner) return;
    onFacingPartner(facingPartner);
    return () => onFacingPartner(undefined);
  }, [facingPartner, onFacingPartner]);
  const [draft, setRawDraft] = useState<GradePreview>();
  // The active piece may already match the rule. In that case the first
  // preview belongs to another piece and never becomes the active draft.
  const ruleEdits = rulePreview ? [rulePreview, ...(rulePreview.others ?? [])] : [];
  const otherRules = ruleEdits.filter((e) => e.model.sheet.pieceId !== pieceId);
  const [showBefore, setShowBefore] = useState(true);
  const [allowancePick, setAllowancePick] = useState<GradeDisplay['allowancePick']>();
  const [allowanceFocus, setAllowanceFocus] = useState<import('./marks').AllowanceMarkTrace>();
  const rawArtwork = useMemo<ReturnType<typeof gradeArtwork>>(
    () =>
      model
        ? previewAllowanceArtwork(
            draft,
            gradeArtwork(
              draft?.allowancePreview && draft.layer
                ? { ...artworkFixture, gradeArtwork: draft.layer.fixture.gradeArtwork }
                : draft?.facingNote && draft.layer
                  ? draft.layer.fixture
                  : artworkFixture,
              model.sheet.pieceId,
              model.sheet.projectSize ?? model.sheet.base,
            ),
          )
        : new Map(),
    [model, artworkFixture, draft],
  );
  const [prior, setPrior] = useState<{ model: typeof model; outlines?: PriorOutlines }>({ model });
  if (prior.model !== model)
    setPrior({ model, outlines: priorOutlines(prior.model, model, prior.outlines) });
  function setDraft(next?: GradePreview) {
    setRawDraft(next && previewDependencies(next));
  }
  const arrows = useRef<
    | {
        model: typeof model;
        selected: string;
        active: string;
        held: Set<string>;
        x: number;
        y: number;
      }
    | undefined
  >(undefined);
  const [pending, setPending] = useState(false);
  const [fitting, setFitting] = useState<MeasurementPreview>();
  const previewPieces = otherRules.length
    ? ruleEdits.map((e) => e.model.sheet.pieceId)
    : batch && draft?.others?.length
      ? [...draft.pieces, ...draft.others.flatMap((e) => e.pieces)]
      : targetPiece && pickingAway
        ? [targetPiece]
        : batch?.inspect && batch.across?.size
          ? [batch.model.sheet.pieceId, ...batch.across.keys()]
          : undefined;
  // Save the unpadded camera once per visit. A decision in the library can
  // change the set of affected pieces without ending the visit.
  const beforePreview = useRef<
    { piece: typeof pieceId; key: string; restore: () => void } | undefined
  >(undefined);
  useLayoutEffect(() => {
    const previous = beforePreview.current;
    if (!previewPieces || (previous && previous.piece !== pieceId)) {
      beforePreview.current = undefined;
      if (previous?.piece === pieceId) previous?.restore();
      return;
    }
    const key = JSON.stringify([previewPieces, picker?.nearby]);
    if (previous?.key === key) return;
    beforePreview.current = {
      piece: pieceId,
      key,
      restore: previous?.restore ?? captureView?.() ?? (() => onFit()),
    };
    const closeUp = picker?.nearby;
    const row = pickTarget?.row;
    if (closeUp && row && model) {
      // The focused zone is local to this piece. The table applies its
      // placement afterwards. Stack transforms only the primary piece.
      const frame = !pickingOther && gradeFrame(stack, model.rings.get(model.sheet.base)!, row);
      const positions = closeUp.flatMap((id) => {
        const p = row.anchors.get(id);
        return p ? [frame ? stackPoint(frame, p) : p] : [];
      });
      if (stations) positions.push(frame ? stackPoint(frame, stations.corner) : stations.corner);
      if (positions.length > 1) return onFit(previewPieces, positions);
    }
    onFit(previewPieces);
  });
  const resumeMeasure = (): DirectionEntry | undefined => {
    const ruler = initialView?.ruler;
    if (
      !ruler ||
      !model ||
      !initialPoint ||
      initialSize !== (model.sheet.projectSize ?? model.sheet.base)
    )
      return;
    return {
      model,
      side: ruler.side,
      stitching: ruler.stitching,
      origin: initialPoint,
      kind: 'tangent',
      locate: true,
      live: true,
      text: String(ruler.mm),
    };
  };
  const [direction, setDirection] = useState<DirectionEntry | undefined>(resumeMeasure);
  const [curve, setCurve] = useState<InfluenceEntry>();
  const [mark, setMark] = useState<MarkEntry>();
  const [hardware, setHardware] = useState<HardwareEntry>();
  const [matching, setMatching] = useState<MatchEdit>();
  const [print, setPrint] = useState<GraphicEntry>();
  const fasteners = useMemo(
    () => (pieceId ? pieceFasteners(artworkFixture, pieceId) : []),
    [pieceId, artworkFixture],
  );
  const assigned = useMemo(
    () => model && gradeHardware(model, artworkFixture, fasteners),
    [model, artworkFixture, fasteners],
  );
  const proposed = useMemo(() => {
    if (!hardware || hardware.model !== model) return;
    try {
      return { data: hardwareDraft(hardware, artworkFixture, fasteners) };
    } catch (e) {
      return { error: reason(e) };
    }
  }, [hardware, model, artworkFixture, fasteners]);
  const otherModels = useMemo(() => {
    const targets = new Map<string, ReturnType<typeof readPieceGrading>>();
    if (model && batch?.model === model)
      for (const id of batch.across?.keys() ?? []) {
        targets.set(id, readPieceGrading(model.fixture, model.workspace, id));
      }
    return targets;
  }, [batch?.across, model]);
  const [entry, setEntry] = useState<Entry>();
  // A review disables the cells, and the touch keypad unmounts them. Resolve
  // the destination against the enabled cells only after the edit has settled.
  const keyboardMove = useRef<{
    label: string;
    step: CellStep;
    accepted: boolean;
    piece: typeof pieceId;
  } | null>(null);
  const pointConfirmation = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const move = keyboardMove.current;
    if (!move) return;
    if (pending) {
      pointConfirmation.current?.focus({ preventScroll: true });
      return;
    }
    if (busy) return;
    keyboardMove.current = null;
    if (entry || pieceId !== move.piece) return;
    const from = ruleInput(move.label);
    if (!from || from.disabled) return;
    const inputs = ruleCells(from);
    const to = move.accepted && inputs[inputs.indexOf(from) + move.step];
    (to || from).focus({ preventScroll: true });
  }, [entry, pending, busy, pieceId]);
  const [error, setError] = useState('');
  const incomplete = !!entry && !entry.touch && (gradeNumber(entry.text) === undefined || !!error);
  const protect =
    offsetOpen ||
    !!matching ||
    !!library ||
    !!revision ||
    pending ||
    !!batch ||
    !!direction ||
    !!curve ||
    !!mark ||
    !!hardware ||
    !!print ||
    incomplete ||
    !!entry?.touch;
  const unsaved =
    offsetOpen ||
    !!matching ||
    !!library ||
    !!revision ||
    !!entry ||
    !!draft ||
    pending ||
    !!batch ||
    !!direction ||
    !!curve ||
    !!mark ||
    !!hardware ||
    !!print;
  useEffect(() => {
    if (!unsaved) return;
    function unloading(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    // Keep an incomplete value or multi-size decision attached to its
    // original document. The rest of the desk can replace the editor.
    function outside(e: Event) {
      if (!protect || !(e.target instanceof Element) || e.target.closest('#lekalo-grade-studio'))
        return;
      // The line chooser belongs to the active seam draft. Its UI-kit
      // popover is portalled to the body, outside the studio element.
      if (offsetOpen && e.target.closest('[data-grade-drawing-picker]')) return;
      // Saving the applied version in a separate ZIP is safe during an edit.
      // Only allow this particular portal, including its download link.
      if (e.target.closest('[role="dialog"][data-grade-review="recovery"]')) return;
      e.preventDefault();
      e.stopPropagation();
      setError(
        incomplete
          ? 'Complete the number or cancel this entry.'
          : 'Apply or cancel the current grade first.',
      );
    }
    window.addEventListener('beforeunload', unloading);
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('click', outside, true);
    return () => {
      window.removeEventListener('beforeunload', unloading);
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('click', outside, true);
    };
  }, [unsaved, protect, incomplete, offsetOpen]);
  const otherEdit = !!(
    model &&
    (offsetOpen ||
      matching ||
      library ||
      revision ||
      draft ||
      entry ||
      pending ||
      batch ||
      curve ||
      mark ||
      hardware ||
      print ||
      release ||
      bind ||
      align ||
      hits)
  );
  const editing = otherEdit || !!(model && direction);
  const [fileBlocked, setFileBlocked] = useState(false);
  useLayoutEffect(() => {
    inProgress.current = editing ? () => setFileBlocked(true) : null;
    if (!editing) setFileBlocked(false);
    return () => {
      inProgress.current = null;
    };
  }, [editing, inProgress]);
  const cancel = useCallback(() => {
    setInsertion(undefined);
    setMatching(undefined);
    setFitting(undefined);
    setMenu((current) => (current === 'measurements' ? undefined : current));
    setLibrary(undefined);
    setRuleReview(undefined);
    setRevision(undefined);
    setHardware(undefined);
    setPrint(undefined);
    setMark(undefined);
    setCurve(undefined);
    setDirection(undefined);
    setBatch(undefined);
    arrows.current = undefined;
    setRawDraft(undefined);
    setEntry(undefined);
    setPending(false);
    setError('');
  }, []);
  if (suggested && menu !== 'sizes') setSuggested(undefined);
  if (pieceId !== lastPiece) {
    if (savedDisplay) {
      setLayers(savedDisplay.layers);
      setRestoreLayers(savedDisplay.restoreLayers);
      setGrid(savedDisplay.grid);
      setIsolation(savedDisplay.isolation);
      setPartner(savedDisplay.partner);
    } else if (partner) {
      setPartner(undefined);
      setIsolation('piece');
    }
    setLastPiece(pieceId);
    setMeasureKey('');
    setMeasureRange(false);
    setDimension(initialView?.dimension ?? 'size');
    setSize(initialSize ?? '');
    setPoint(initialPoint ?? '');
    if (initialPoint || initialView) {
      setRules(initialView?.rules ?? true);
      setLens(initialView?.lens ?? true);
      setMode(initialView?.mode ?? 'base');
      if (initialView) setZoom(initialView.zoom);
    }
    setQuickXY(false);
    setPickedMark(initialView?.drawingId ? { id: initialView.drawingId } : '');
    setCopyFrom('');
    setScope('only');
    setAxisLock('xy');
    setEdit(initialView?.edit ?? false);
    setEdgeSide(undefined);
    setHover(undefined);
    setInspect(undefined);
    setCompare(false);
    const dest = transfer.current?.piece === pieceId ? transfer.current : undefined;
    transfer.current = undefined;
    setBackToSeam(dest?.origin);
    setSuggested(dest?.heights);
    visit.current = undefined;
    setInspection(undefined);
    setReview(dest?.resume?.review ?? dest?.lens ?? initialReview);
    if (dest) {
      setSize(dest.size);
      if (dest.lens) setLens(true);
    }
    reviewPosition.current = dest?.resume?.position;
    setPinned(undefined);
    if (dest?.resume) {
      setPoint(dest.resume.point);
      setDimension(dest.resume.dimension);
      setEdit(true);
      setMenu(undefined);
    } else if (dest?.heights) {
      setEdit(true);
      setDimension('height');
      setMenu('sizes');
    } else {
      setMenu(dest && !dest.lens ? 'measurements' : undefined);
      if (dest && !dest.lens) setMeasureRange(true);
    }
    endBinding();
    setRelease(undefined);
    setStack(dest?.resume?.stack ?? initialView?.stack);
    setAlign(undefined);
    setHits(undefined);
    setRestore(savedDisplay?.restore);
    cancel();
    if (initialView?.ruler && !dest) setDirection(resumeMeasure());
  }
  if (
    (library && library !== model) ||
    (revision && revision.model !== model) ||
    (draft && draft.model !== model) ||
    (batch && batch.model !== model) ||
    (direction && direction.model !== model) ||
    (curve && curve.model !== model) ||
    (mark && mark.model !== model) ||
    (hardware && hardware.model !== model) ||
    (print && print.model !== model)
  ) {
    cancel();
    setError('Project changed. Review the point again.');
  }
  const scene = useMemo(
    () =>
      model &&
      gradeScene(
        comparison?.preview?.model ?? draft?.layer ?? model,
        revision || bind ? undefined : stack,
        comparison?.preview ?? draft,
      ),
    [model, stack, draft, bind, comparison, revision],
  );
  const repairs = useMemo(() => (model ? bindingRepairs(model, stack) : []), [model, stack]);
  const savedMarks = useMemo(
    () => (scene && scene.sheet.marks?.length ? markOverlay(scene, rawArtwork) : undefined),
    [scene, rawArtwork],
  );
  const trial = useMemo(() => {
    if (!mark || !scene || mark.model !== model) return;
    try {
      return { data: markDraft(mark, scene, rawArtwork) };
    } catch (e) {
      return { error: reason(e) };
    }
  }, [scene, mark, model, rawArtwork]);
  const artwork = useMemo(
    () =>
      withHardware(
        trial?.data?.artwork ?? savedMarks?.artwork ?? rawArtwork,
        assigned?.glyphs ?? [],
        proposed?.data,
        pieceId,
      ),
    [trial, savedMarks, rawArtwork, assigned, proposed, pieceId],
  );
  const fusing = useMemo(
    () =>
      scene && layers.fusing !== 'off' ? gradeFusing(artworkFixture, scene, artwork) : undefined,
    [scene, layers.fusing, artworkFixture, artwork],
  );
  const graphics = useMemo(
    () =>
      !loadingGraphic && scene && model && (graphic || scene.sheet.prints?.length || print)
        ? projectGraphics(scene, model, graphic, print)
        : undefined,
    [scene, model, graphic, print, loadingGraphic],
  );
  const markError =
    proposed?.error ??
    trial?.error ??
    (print ? graphics?.errors.get(print.size) : undefined) ??
    (trial?.data ?? savedMarks)?.errors.values().next().value ??
    assigned?.errors[0] ??
    graphics?.errors.values().next().value;
  const selected =
    comparison?.anchor ??
    (draft?.allowancePreview && draft.pointId
      ? draft.pointId
      : scene?.points.includes(point)
        ? point
        : scene?.points[0] ?? '');
  if (scene && stack && 'anchor' in stack && !scene.rows.get(scene.sheet.base)?.frame) {
    setStack(undefined);
    setError('Stack reset. Check the original anchors.');
  }
  const sourceLinks = scene?.sheet.anchors.find((a) => a.id === selected)?.links;
  const sourceRule = (affected: readonly string[]) =>
    sourceLinks?.find((l) => l.ruleId && !l.exception && affected.includes(l.size))?.ruleId;
  const readings = useMemo(() => scene && gradeReadings(scene, selected), [scene, selected]);
  // Inspecting a temporary alignment must not change the point being edited.
  const stackAnchor = scene?.points.includes(stackOrigin) ? stackOrigin : selected;
  const chooseAnchor = (id: string) => {
    setStackOrigin(id);
    setStackGuide('');
  };
  const active =
    (comparison?.assignment ? model?.sheet.projectSize ?? model?.sheet.base : undefined) ??
    comparison?.row?.size ??
    ((draft?.facingNote || draft?.fusingNote || draft?.allowancePreview) && draft.targets.length
      ? draft.targets[0]
      : scene?.rows.has(size)
        ? size
        : scene?.sheet.base ?? '');
  const [openingFit, setOpeningFit] = useState(false);
  const cutLabels = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof gradeFrontLabels>>();
    return (size: string) => {
      if (!scene || model?.stale.has(size)) return;
      if (!cache.has(size)) cache.set(size, gradeFrontLabels(scene, size));
      return cache.get(size);
    };
  }, [scene, model]);
  const fittingRequest = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setOpeningFit(false);
    return () => fittingRequest.current?.abort();
  }, [scene, active, selected, review.open, review.seam]);
  const inspecting = review.open ? inspection : undefined;
  const inspectId = inspecting?.piece;
  const context = useMemo(() => {
    if (!inspectId || inspectId === pieceId) return { model, scene };
    try {
      const other = readPieceGrading(fixture, workspace, inspectId);
      return { model: other, scene: gradeScene(other) };
    } catch {
      return {};
    }
  }, [inspectId, pieceId, model, scene, fixture, workspace]);
  const checkSize = inspecting?.size ?? active;
  const checks = useGradePairs(
    artworkFixture,
    context.model,
    context.scene,
    draft,
    review,
    loadGradeSize,
    context.model?.sheet.heightGrid?.cells.some((c) => c.key === checkSize) ? checkSize : undefined,
  );
  function closeInspection() {
    setInspection(undefined);
    setReview({
      ...review,
      seam: inspecting && inspecting.piece !== pieceId ? '' : review.seam,
      localStitching: '',
      open: false,
      follow: '',
      walk: '',
      location: undefined,
    });
  }
  const measurement = useMemo(() => {
    if (menu !== 'measurements' || !scene || !readings || !model) return;
    const choices = measurementChoices(
      measurements,
      scene.sheet.pieceId,
      selected,
      readings.lengths.get(active),
    );
    for (const arc of choices) {
      if (!arc.side) continue;
      const span = gradeSpan(scene, readings, { side: arc.side, size: active });
      const ring = scene.rows.get(active)?.ring;
      arc.label =
        (span &&
          ring &&
          (cutLabels(active)?.segment(span.points) ?? edgeTitle(span.points, ring.outline))) ||
        (arc.side === 'before' ? 'Previous edge' : 'Next edge');
    }
    const choice = choices.find((c) => c.key === measureKey) ?? choices[0];
    const openChest =
      onChest &&
      choice?.pom?.id === chestPomId &&
      active !== scene.sheet.base &&
      active !== sourceFixture.projection.sizeToken &&
      sourceFixture.sizeOptions.includes(active)
        ? () => onChest(chestSize)
        : undefined;
    if (!choice) return { choices };
    try {
      const locks = new Set<string>();
      if (
        choice.side &&
        stackProtects(stack, selected) &&
        stackProtects(stack, readings.lengths.get(active)?.[choice.side].id ?? '')
      )
        locks.add(scene.sheet.pieceId);
      const pieces = new Set(
        choice.pom?.parts.flatMap((p) => [p.a.pieceId, p.b.pieceId]) ?? [scene.sheet.pieceId],
      );
      for (const id of pieces) {
        const sheet =
          id === scene.sheet.pieceId ? scene.sheet : gradeSheetFor(fixture, workspace, id);
        if (!samePosition(scene.sheet, sheet, active))
          throw Error('Check the height on ' + id + '.');
        if (sheet.constant || sheet.locked.includes(active) || active === sheet.base) locks.add(id);
      }
      const reading = measureCut(artworkFixture, scene, readings, choice, active);
      const target =
        choice.pom &&
        measurementTarget(artworkFixture, measurementSpec, choice.pom, scene.series, active);
      return {
        choices,
        choice,
        reading,
        target,
        locks,
        openChest,
        context: {
          source: sourceFixture,
          tolerance: { unit: review.unit, limit: checks.limit },
          model,
          fixture: artworkFixture,
          choice,
          selected,
          size: active,
          stack,
          lock: axisLock,
        },
      };
    } catch (e) {
      return { choices, choice, error: reason(e) };
    }
  }, [
    menu,
    scene,
    readings,
    model,
    measurements,
    cutLabels,
    selected,
    active,
    measureKey,
    onChest,
    review.unit,
    checks.limit,
    stack,
    axisLock,
    sourceFixture,
    fixture,
    workspace,
    artworkFixture,
    measurementSpec,
  ]);
  const sizeChecks = useMemo(
    () =>
      measureRange && measurement?.choice && model && scene && readings
        ? measurementChecks(
            model,
            artworkFixture,
            measurementSpec,
            scene,
            readings,
            measurement.choice,
            active,
          )
        : undefined,
    [measureRange, measurement, model, artworkFixture, measurementSpec, scene, readings, active],
  );
  const edgeRules = useMemo(() => {
    if (
      !rules ||
      !edgeSide ||
      compare ||
      review.open ||
      edit ||
      editing ||
      !scene ||
      !model ||
      !readings ||
      scene.sheet.heightGrid ||
      !selected
    )
      return;
    const arc = measurementChoices(
      [],
      scene.sheet.pieceId,
      selected,
      readings.lengths.get(active),
    ).find((c) => c.side === edgeSide);
    if (!arc) return;
    return measurementChecks(model, artworkFixture, measurementSpec, scene, readings, arc, active);
  }, [
    rules,
    edgeSide,
    compare,
    review.open,
    edit,
    editing,
    scene,
    model,
    readings,
    selected,
    active,
    artworkFixture,
    measurementSpec,
  ]);
  const checking = checks.rows?.find((r) => r.size === checkSize);
  const matchReview = useMemo(() => {
    if (
      !context.model ||
      !checking ||
      checking.localStitching ||
      !review.open ||
      draft ||
      entry ||
      busy
    )
      return;
    try {
      return matchEdit(context.model, checking);
    } catch {
      return;
    }
  }, [context.model, checking, review.open, draft, entry, busy]);
  const registration = matchReview?.edit;
  useLayoutEffect(() => {
    if (matching && matching !== registration) setMatching(undefined);
  }, [matching, registration]);
  const walk = useMemo(
    () =>
      (review.open || review.follow === active) && review.walk === checkSize && checking
        ? makeGradeWalk(checking)
        : undefined,
    [review.open, review.follow, review.walk, active, checkSize, checking],
  );
  const walkProgress = useMemo(() => {
    if (!walk || !review.location) return review.progress;
    return resumeWalk(review.location, walk);
  }, [walk, review.location, review.progress]);
  const walking = walk && walkProgress !== undefined ? walkSample(walk, walkProgress) : undefined;
  const contactResult = useMemo(
    () =>
      model &&
      walk &&
      walkProgress !== undefined &&
      review.follow === active &&
      !review.open &&
      lens &&
      !editing &&
      layers.points === 'pick'
        ? inspectWalkPoint(
            walk,
            walkProgress,
            model,
            stack,
            review.location?.axis,
            review.lensFocus?.id,
          )
        : undefined,
    [
      model,
      walk,
      walkProgress,
      review.follow,
      active,
      review.open,
      lens,
      editing,
      layers.points,
      stack,
      review.location,
      review.lensFocus?.id,
    ],
  );
  const nearContact = contactResult === 'held' ? undefined : contactResult;
  const alternate = useMemo(
    () =>
      nearContact && model && walk && walkProgress !== undefined && review.lensFocus
        ? contactAlternative(
            nearContact,
            review.lensFocus,
            walk,
            walkProgress,
            model,
            stack,
            review.location?.axis,
          )
        : undefined,
    [nearContact, model, walk, walkProgress, review.lensFocus, stack, review.location?.axis],
  );
  const watched = checks.rows?.find((r) => r.size === review.follow);
  const lane = scene && gradeRun(scene.series, active);
  const visible = scene
    ? studioGrades(
        (comparison?.row || comparison?.assignment
          ? scene.sheet.sizes
          : shown?.includes(scene.sheet.base) && !lane!.keys.includes(scene.sheet.base)
            ? [scene.sheet.base, ...lane!.keys]
            : lane!.keys
        ).filter((s) => s && scene.rows.has(s)),
        active,
        comparison?.row || comparison?.assignment
          ? [scene.sheet.base, active]
          : draft?.layer && !draft.fusingNote && !draft.allowancePreview
            ? null
            : shown,
      )
    : [];
  const valid = scene?.rows.get(active)?.frame;
  const folded =
    mark?.closed && (trial?.data?.position?.dart?.closed ?? trial?.data?.position?.pleat?.closed);
  const fitPreview = () => {
    const row = scene?.rows.get(active);
    if (!scene || !valid || !folded || !row) return;
    onFit(
      [scene.sheet.pieceId],
      [...row.ring.outline, ...folded].map((p) => stackPoint(valid, p)),
    );
  };
  const foldKey =
    folded && valid
      ? JSON.stringify([pieceId, active, mark?.index, mark?.dart?.toward])
      : undefined;
  const lastFold = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    // Fit on entry and side changes. Allow manual zoom during numeric edits.
    if (foldKey && foldKey !== lastFold.current) fitPreview();
    lastFold.current = foldKey;
  });
  const fixedNotches = useMemo(
    () =>
      model && active === (model.sheet.projectSize ?? model.sheet.base)
        ? artworkFixture.authoredPatternMarks?.filter(
            (m) => m.pieceId === model.sheet.pieceId && m.mode === 'notch' && m.notchDistance,
          )
        : undefined,
    [model, active, artworkFixture],
  );
  const rulerOrigins = useMemo(
    () =>
      (direction?.locate || fixedNotches?.length) && scene
        ? frontRulerOrigins(scene, active, cutLabels(active), artwork.get(active)?.sewing)
        : undefined,
    [direction?.locate, fixedNotches, scene, active, cutLabels, artwork],
  );
  const savedNotches = useMemo(() => {
    if (!model || !rulerOrigins || !fixedNotches?.length || draft) return;
    const saved = new Map<string, MeasuredSelection>();
    for (const mark of fixedNotches) {
      const data = openMeasuredNotch(model, artworkFixture, rulerOrigins, mark.id);
      if (data) saved.set(mark.id, data);
    }
    return saved;
  }, [model, artworkFixture, rulerOrigins, fixedNotches, draft]);
  const rulerOrigin = rulerOrigins?.find((o) => o.id === direction?.origin);
  const inspectInternal =
    !edit && !editing && !menu && !review.open && !comparison && layers.internal === 'pick';
  const lineOptions = useMemo(
    () =>
      (direction?.locate || layers.internal !== 'off' || (edit && !editing && !rules)) &&
      valid &&
      artwork.get(active)?.features?.internal.length
        ? internalRulers(artwork.get(active), valid, cutLabels(active))
        : [],
    [direction?.locate, layers.internal, edit, editing, rules, valid, artwork, active, cutLabels],
  );
  const internalLines = direction?.locate ? lineOptions : [];
  const linkedPoint = direction?.linkedPoint;
  const references = useMemo(
    () => (linkedPoint ? landmarkLines(artworkFixture, lineOptions) : []),
    [linkedPoint, artworkFixture, lineOptions],
  );
  const referenceReview = useMemo(() => {
    if (
      !linkedPoint ||
      !model ||
      !valid ||
      active !== (model.sheet.projectSize ?? model.sheet.base)
    )
      return;
    try {
      return {
        data: landmarkReview(
          artworkFixture,
          model.sheet.pieceId,
          references,
          valid,
          linkedPoint.id,
          linkedPoint.reference,
        ),
      };
    } catch (e) {
      return { error: reason(e) };
    }
  }, [linkedPoint, model, valid, active, artworkFixture, references]);
  const reference = referenceReview?.data;
  const inside = internalLines.find((l) => l.index === direction?.internal?.index);
  const route = direction && rulerOrigin?.[direction.side];
  const rulerPath = linkedPoint
    ? reference?.route
    : direction?.internal
      ? inside && internalRoute(inside, direction.side, direction.internal.start)
      : direction?.stitching
        ? route?.sewing
        : route?.cut;
  const location = useMemo(() => {
    if (
      !direction?.locate ||
      direction.linkedPoint ||
      !model ||
      !scene ||
      direction.model !== model
    )
      return;
    if ((direction.origin || direction.stitching || direction.internal) && !rulerPath)
      return { note: 'Choose an available line' };
    const text = direction.pad ?? direction.text;
    const mm = gradeNumber(text);
    if (mm === undefined) return { note: text ? 'Enter a distance' : undefined };
    try {
      const measured = rulerPath && alongRun(rulerPath, mm);
      if (
        edit &&
        inside &&
        measured &&
        rulerPath &&
        onLandmark &&
        active === (model.sheet.projectSize ?? model.sheet.base) &&
        !busy &&
        !otherEdit &&
        !model.sheet.locked.includes(active) &&
        !model.stale.has(active)
      ) {
        const match = { ...measured, segment: undefined, vertex: undefined, existing: undefined };
        try {
          const landmark = internalLandmark(
            artworkFixture,
            model.sheet.pieceId,
            inside,
            rulerPath,
            mm,
            measured.at,
          );
          return { match, landmark, action: 'LINK POINT · ' + active };
        } catch (e) {
          return { match, note: reason(e) };
        }
      }
      if ((!edit || direction.stitching || direction.internal) && measured)
        return {
          match: { ...measured, segment: undefined, vertex: undefined, existing: undefined },
          note: 'Measure only',
        };
      const match = pointAlongCut(model, active, direction.origin ?? selected, direction.side, mm);
      if (!edit) return { match, note: 'Measure only' };
      if (measured && Math.hypot(measured.at.x - match.at.x, measured.at.y - match.at.y) > 1e-5)
        return { note: 'Check the direction of this cut' };
      if (match.existing) return { match, action: 'SELECT ' + match.existing };
      if (!match.segment && match.vertex === undefined)
        return {
          match,
          note: 'Measured only · add on ' + gridLabel(model.sheet, model.sheet.base),
        };
      if (
        stack ||
        busy ||
        layers.cut !== 'pick' ||
        layers.points !== 'pick' ||
        model.sheet.locked.includes(active)
      )
        return { match, note: 'Measured only · check locks, layers and Stack' };
      try {
        const plan = prepareGradePoint(model, nextPointId(scene), match);
        const labels = plan.sizes.map((s) => gridLabel(model.sheet, s));
        const sizes = labels.length === 1 ? labels[0] + ' only' : labels.join(', ');
        return {
          match,
          plan,
          action: 'ADD POINT',
          note: sizes + (plan.mirror ? ' · also ' + pieceTitle(artworkFixture, plan.mirror) : ''),
        };
      } catch (e) {
        return { match, note: reason(e) };
      }
    } catch (e) {
      return { note: reason(e) };
    }
  }, [
    direction,
    edit,
    model,
    active,
    selected,
    stack,
    busy,
    layers,
    rulerPath,
    inside,
    otherEdit,
    onLandmark,
    scene,
    artworkFixture,
  ]);
  const measuredLine = useMemo(() => {
    if (
      !model ||
      !direction?.locate ||
      direction.internal ||
      (direction.pad !== undefined && !direction.movingNotch) ||
      !edit ||
      busy ||
      otherEdit ||
      !rulerOrigins ||
      !rulerOrigin ||
      !location?.match ||
      active !== (model.sheet.projectSize ?? model.sheet.base) ||
      model.sheet.locked.includes(active)
    )
      return;
    try {
      const reading = {
        side: direction.side,
        mm: gradeNumber(direction.pad ?? direction.text)!,
        stitching: !!direction.stitching,
      };
      const line = contourRuler(
        model,
        artworkFixture,
        active,
        rulerOrigins,
        rulerOrigin,
        reading,
        location.match.at,
      );
      const move = direction.movingNotch;
      if (move) {
        const { stroke } = moveMeasuredNotch(artworkFixture, model.sheet.pieceId, move.mark, line);
        return { point: rulerOrigin.id, line, stroke };
      }
      const notchId = notchAtReading(artworkFixture, model.sheet.pieceId, line);
      return {
        point: rulerOrigin.id,
        line,
        saved: notchId ? savedNotches?.get(notchId) : undefined,
        issue: rulerNotchIssue(artworkFixture, model.sheet.pieceId, line),
      };
    } catch (e) {
      return { issue: reason(e) };
    }
  }, [
    model,
    direction,
    edit,
    busy,
    otherEdit,
    rulerOrigins,
    savedNotches,
    rulerOrigin,
    location,
    active,
    artworkFixture,
  ]);
  const guide = useMemo(() => {
    if (!direction || direction.locate || !model || model !== direction.model) return;
    try {
      const reverse = /^[-−]/.test((direction.pad ?? direction.text).trim());
      return { data: localDirection(model, selected, active, direction, artwork, reverse) };
    } catch (e) {
      return { error: reason(e) };
    }
  }, [direction, model, selected, active, artwork]);
  const reach = useMemo(() => {
    if (!curve || curve.model !== model) return;
    try {
      const data = influenceGuide(curve);
      return { data, error: data.find((a) => a.error)?.error };
    } catch (e) {
      return { error: reason(e) };
    }
  }, [curve, model]);
  const focus = useMemo(() => {
    if (
      typeof pickedMark === 'string' ||
      !scene ||
      !model ||
      !valid ||
      !edit ||
      rules ||
      menu === 'stack' ||
      editing ||
      review.open ||
      comparison ||
      layers.internal === 'off' ||
      model.stale.has(active) ||
      model.stale.has(scene.sheet.projectSize ?? scene.sheet.base)
    )
      return;
    return followDrawing(
      scene,
      artworkFixture,
      rawArtwork,
      savedMarks?.review,
      active,
      pickedMark.id,
    );
  }, [
    pickedMark,
    scene,
    model,
    valid,
    edit,
    rules,
    menu,
    editing,
    review.open,
    comparison,
    layers.internal,
    active,
    artworkFixture,
    rawArtwork,
    savedMarks,
  ]);
  const canEditPoint = !!(
    model &&
    scene &&
    !focus &&
    !busy &&
    !pan &&
    !library &&
    !revision &&
    !incomplete &&
    !pending &&
    !batch &&
    !direction &&
    !curve &&
    !mark &&
    !hardware &&
    !print &&
    !entry?.touch &&
    !bind &&
    !release &&
    !align &&
    !hits &&
    layers.points === 'pick' &&
    valid &&
    active !== scene.sheet.base &&
    !scene.sheet.locked.includes(active)
  );
  const editable = !!(
    canEditPoint &&
    edit &&
    readings?.values.has(active) &&
    !stackProtects(stack, selected)
  );
  // The seam contact has its own verified point. An unrelated selection on
  // entry to Lens must not decide whether the preview is available.
  const canInsert = canEditPoint && !editing && !menu && layers.cut === 'pick';
  const insertResult = useMemo(
    () => (canInsert && model && nearContact ? inspectInsertion(model, nearContact) : undefined),
    [canInsert, model, nearContact],
  );
  const createPoint = typeof insertResult === 'function' ? insertResult : undefined;
  const previewPoint =
    createPoint && insertion?.contact === nearContact ? insertion?.plan : undefined;
  useLayoutEffect(() => {
    if (insertion && !previewPoint) setInsertion(undefined);
  }, [insertion, previewPoint]);
  function run(action: () => void) {
    try {
      setError('');
      action();
    } catch (e) {
      setError(reason(e));
    }
  }
  function apply(preview: GradePreview) {
    const next = commitGradeEdit(workspace, preview);
    if (next !== workspace) onChange(next);
    if (keyboardMove.current) keyboardMove.current.accepted = true;
    if (preview.facingNote || preview.fusingNote || preview.allowancePreview)
      setSize(preview.targets[0]);
    if (preview.allowancePreview && preview.pointId) setPoint(preview.pointId);
    cancel();
  }
  function affectsDrawing(preview: GradePreview) {
    if (!reviewDrawing) return false;
    return [preview, ...(preview.others ?? [])].some((edit) => {
      const sheet = edit.model.sheet;
      const size = sheet.projectSize ?? sheet.base;
      return (
        (edit.changes.has(size) || (edit.layer && edit.targets.includes(size))) &&
        artworkFixture.authoredPatternMarks?.some(
          (m) => edit.pieces.includes(m.pieceId) && patternReferences(m).length,
        )
      );
    });
  }
  const drawingReview = useMemo(() => {
    if (!pending || !draft || !reviewDrawing || !affectsDrawing(draft)) return;
    try {
      return reviewDrawing(commitGradeEdit(workspace, draft));
    } catch (e) {
      return { changes: [], error: reason(e) };
    }
  }, [pending, draft, reviewDrawing, workspace, artworkFixture]);
  function needsReview(preview: GradePreview) {
    return !!(
      affectsDrawing(preview) ||
      preview.dependencies?.locals.length ||
      preview.others?.length ||
      preview.targets.length > 1 ||
      preview.pieces.length > 1 ||
      sourceRule(preview.targets)
    );
  }
  function stage(preview: GradePreview, finish: boolean) {
    setRawDraft(undefined);
    preview = previewDependencies(preview);
    setRawDraft(preview);
    if (!finish) return;
    if (!preview.changes.size) {
      if (keyboardMove.current) keyboardMove.current.accepted = true;
      cancel();
      return;
    }
    if (menu === 'move' && review.walk === active && review.follow === active && lens)
      setMenu(undefined);
    if (needsReview(preview)) {
      // Keep the cell or touch keypad available when the move cannot be applied.
      checkGradeCuts(preview);
      setEntry(undefined);
      setPending(true);
      return;
    }
    apply(preview);
  }
  function move(delta: ShirtPoint, finish: boolean) {
    if (!model || !editable) return;
    run(() => {
      const pos = pointValues(model, selected).get(active)!;
      const value = {
        x: pos.x + (axisLock === 'y' ? 0 : delta.x),
        y: pos.y + (axisLock === 'x' ? 0 : delta.y),
      };
      stage(
        previewGradeEdit(model, selected, { size: active, value, scope, mode: 'base' }, stack),
        finish,
      );
    });
  }
  useLayoutEffect(() => {
    if (!pieceId) return;
    function interrupt() {
      if (arrows.current) cancel();
    }
    function releaseArrow(e: KeyboardEvent) {
      const repeat = arrows.current;
      if (!repeat?.held.delete(e.key)) return;
      e.stopPropagation();
      e.preventDefault();
      if (repeat.held.size) return;
      arrows.current = undefined;
      if (
        !editable ||
        repeat.model !== model ||
        repeat.selected !== selected ||
        repeat.active !== active
      ) {
        cancel();
        return;
      }
      move({ x: repeat.x * step, y: repeat.y * step }, true);
    }
    function keys(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof Element &&
        e.target.closest('.grade-divider-handle,dialog[open],[role="dialog"][data-grade-review]')
      )
        return;
      if (
        e.key === 'Escape' &&
        !e.isComposing &&
        (print || hardware || mark || (pending && batch)) &&
        e.target instanceof HTMLInputElement &&
        e.target.closest('#lekalo-grade-studio')
      ) {
        e.stopPropagation();
        e.preventDefault();
        cancel();
        return;
      }
      if (
        e.target instanceof Element &&
        e.target.closest('input,textarea,select,[contenteditable=true],[role=radiogroup]')
      )
        return;
      if (offsetOpen) return;
      if (previewPoint) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setInsertion(undefined);
        }
        return;
      }
      if (review.open && !menu && e.key !== 'Escape') return;
      if (e.shiftKey && e.code === 'KeyY' && scene && !editing) {
        setShown(visible.some((s) => s !== active) ? [active] : null);
      } else if (e.key === 'Escape') {
        if (batch?.picker) {
          setBatch({
            ...batch,
            picker: batch.picker.nearby ? { piece: batch.picker.piece } : undefined,
          });
        } else if (direction?.notch) {
          setDirection({ ...direction, notch: undefined });
          setError('');
        } else if (direction?.returnRuler && direction.pad === undefined) {
          setDirection(direction.returnRuler);
          setError('');
        } else if (
          arrows.current ||
          library ||
          revision ||
          draft ||
          pending ||
          entry ||
          batch ||
          direction ||
          curve ||
          mark ||
          hardware ||
          print ||
          error
        )
          cancel();
        else if (bind) endBinding();
        else if (release) setRelease(undefined);
        else if (hits) setHits(undefined);
        else if (align) setAlign(undefined);
        else if (menu) setMenu(undefined);
        else if (walk) setReview({ ...review, walk: '', location: undefined });
        else if (review.open) closeInspection();
        else if (focus) setPickedMark('');
        else onClose();
      } else {
        if (!editable || !e.key.startsWith('Arrow') || (draft && !arrows.current)) return;
        // A held key previews against one immutable starting contour. Commit
        // on the last keyup so that a single undo restores the entire nudge.
        if (e.repeat && !arrows.current) return;
        const repeat = (arrows.current ??= {
          model,
          selected,
          active,
          held: new Set<string>(),
          x: 0,
          y: 0,
        });
        repeat.held.add(e.key);
        const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
        const y = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown');
        repeat.x += x;
        repeat.y += y;
        move({ x: repeat.x * step, y: repeat.y * step }, false);
      }
      e.stopPropagation();
      e.preventDefault();
    }
    window.addEventListener('keydown', keys, true);
    window.addEventListener('keyup', releaseArrow, true);
    window.addEventListener('blur', interrupt);
    window.addEventListener('pointerdown', interrupt, true);
    document.addEventListener('visibilitychange', interrupt);
    return () => {
      window.removeEventListener('keydown', keys, true);
      window.removeEventListener('keyup', releaseArrow, true);
      window.removeEventListener('blur', interrupt);
      window.removeEventListener('pointerdown', interrupt, true);
      document.removeEventListener('visibilitychange', interrupt);
    };
  });
  if (!model || !scene || !readings)
    return (
      <GradeDisplayContext.Provider value={null}>
        <div className={className}>
          {children}
          {resolved.error && (
            <div role='alert'>
              {resolved.error}
              <Button size='xs' type='button' onClick={onClose}>
                CLOSE
              </Button>
            </div>
          )}
        </div>
      </GradeDisplayContext.Provider>
    );
  const { sheet, series } = scene;
  // The number in the cell is relative to the grade base (or previous size).
  // The confirmation describes the movement from the current pattern instead.
  const singleTarget =
    draft &&
    !batch &&
    !direction &&
    !fitting &&
    !draft.layer &&
    !draft.affected &&
    !draft.smoothing &&
    !draft.others?.length &&
    !draft.dependencies?.note &&
    !draft.dependencies?.locals.length &&
    !draft.facingNote &&
    !draft.fusingNote &&
    !draft.allowancePreview &&
    draft.targets.length === 1 &&
    draft.pieces.length === 1 &&
    draft.pointId === selected &&
    visible.includes(draft.targets[0])
      ? draft.targets[0]
      : undefined;
  const moved = singleTarget ? scene.rows.get(singleTarget) : undefined;
  const start = moved?.source.anchors.get(selected);
  const finish = moved?.ring.anchors.get(selected);
  const walkMove =
    review.follow === active && review.walk === active && singleTarget === active
      ? pointMovement(start, finish)
      : undefined;
  const pointReview =
    pending && singleTarget && start && finish && sourceRule([singleTarget]) ? (
      <span className='flex flex-wrap items-baseline gap-x-4 gap-y-1' data-grade-point-review=''>
        <strong>
          {pieceTitle(artworkFixture, sheet.pieceId)} · {gridLabel(sheet, singleTarget)} only
        </strong>
        <span title={selected}>
          Move point {millimetres(Math.hypot(finish.x - start.x, finish.y - start.y))}
        </span>
        <span className='text-labelColor'>Exception to rule {sourceRule([singleTarget])}</span>
      </span>
    ) : null;
  const { base, sizes, locked } = sheet;
  const physical = sheet.projectSize ?? base;
  const marksFrom = rawArtwork.get(physical)?.features;
  const canMoveNotch =
    active === physical &&
    edit &&
    onPreviewNotch &&
    !busy &&
    !otherEdit &&
    !stack &&
    !locked.includes(active) &&
    !model.stale.has(active);
  const canPickNotch =
    (canMoveNotch || (!edit && !stack && !busy)) &&
    !editing &&
    !review.open &&
    !comparison &&
    !menu &&
    layers.notches === 'pick';
  const openNotch = (saved: MeasuredSelection) => {
    setPickedMark('');
    changeDirection({
      model,
      kind: 'tangent',
      locate: true,
      origin: saved.origin,
      side: saved.side,
      stitching: saved.stitching,
      text: String(saved.mm),
      movingNotch: saved,
      returnRuler: direction?.locate ? direction : undefined,
    });
  };
  const canRelink =
    edit &&
    !!onRelink &&
    active === physical &&
    !!valid &&
    !busy &&
    !otherEdit &&
    !locked.includes(active) &&
    !model.stale.has(active);
  const positionFeature = inside?.feature;
  const positionId =
    positionFeature &&
    'authoredMarkId' in positionFeature &&
    typeof positionFeature.authoredMarkId === 'string'
      ? positionFeature.authoredMarkId
      : undefined;
  // Only the editable, visible shapes get a hit area. A construction line
  // behind the contour must not intercept grade point drags.
  const positionLines =
    canRelink &&
    onPosition &&
    !pan &&
    !menu &&
    !editing &&
    !review.open &&
    !comparison &&
    layers.internal === 'pick'
      ? lineOptions.filter(({ feature, path }) => {
          const id = drawingId(feature);
          return (
            id &&
            (path.closed ||
              (path.pts.length === 2 &&
                artworkFixture.authoredPatternMarks?.some(
                  (m) =>
                    m.id === id && m.pieceId === sheet.pieceId && m.pointBindings?.[0]?.direction,
                )))
          );
        })
      : [];
  const selectReference = (key: string) => {
    if (!direction || !linkedPoint || !canRelink) return;
    changeDirection({ ...direction, linkedPoint: { id: linkedPoint.id, reference: key } });
  };
  const selectablePoints =
    active === physical &&
    valid &&
    !busy &&
    !pan &&
    !menu &&
    !review.open &&
    !comparison &&
    !editing &&
    layers.internal === 'pick'
      ? marksFrom?.pointMarks?.flatMap((point) => {
          if (!('authoredMarkId' in point)) return [];
          const m = artworkFixture.authoredPatternMarks?.find((m) => m.id === point.authoredMarkId);
          const binding = m?.pointBindings?.[0];
          return m?.placementKind === 'landmark' &&
            binding?.station.unit === 'mm' &&
            ((binding.level && canRelink && !!onPosition) ||
              (!binding.level && binding.reference.kind !== 'boundary'))
            ? [{ id: m.id, at: point.at }]
            : [];
        })
      : undefined;
  const existingMark = focus
    ? { kind: 'internal' as const, from: { index: focus.index } }
    : sheet.marks?.find((m) => m.size === active);
  const managed = rawArtwork.get(physical)?.fastenerMarks;
  const firstFree = (['notches', 'internal', 'drills'] as const).flatMap((kind) => {
    const index = marksFrom?.[kind].findIndex((m) => !managed?.has(m)) ?? -1;
    return index < 0 ? [] : [{ kind, index }];
  })[0];
  const hardwareIds = [
    ...new Set([
      ...(workspace.grading?.fasteners ?? [])
        .filter((f) => belongs(f.a, sheet.pieceId, active) || belongs(f.b, sheet.pieceId, active))
        .map((f) => f.id),
      ...fasteners.map((f) => f.id),
    ]),
  ];
  const allowMarks =
    edit &&
    active !== physical &&
    active !== base &&
    !locked.includes(active) &&
    !!valid &&
    !busy &&
    !entry;
  function startGraphic() {
    if (!model || !allowMarks) return;
    run(() => {
      if (!model) return;
      setPrint(openGraphic(model, active, graphic));
      setMenu(undefined);
    });
  }
  function startHardware(id: string, side?: Side) {
    if (!model || !allowMarks) return;
    run(() => {
      if (!model) return;
      const next = openHardware(
        model,
        active,
        fasteners.find((p) => p.id === id),
        id,
      );
      setMenu(undefined);
      setHardware(side ? { ...next, side } : next);
    });
  }
  function startMark(kind: 'notches' | 'drills' | 'internal', index: number, add = false) {
    if (!model || !scene || !allowMarks) return;
    setError('');
    setMenu(undefined);
    const next = openMark(
      model,
      scene,
      { kind, index, size: active },
      selected,
      rawArtwork,
      artworkFixture,
    );
    setMark(add && !next.existing ? { ...next, replace: 'add' } : next);
  }
  function activateSize(s: string) {
    if (s !== active && !review.open) visit.current = undefined;
    setSize(s);
    if (!visible.includes(s)) setShown(changeVisible({ active, visible }, s, true));
    setError('');
  }
  function chooseSize(s: string) {
    if (protect || bind || align || !scene?.rows.has(s)) return;
    if (!focus) setPickedMark('');
    activateSize(s);
  }
  // Only the size strip can follow a saved drawing through an open editor.
  // A new rule, a partial input or a range selection still owns its size.
  const browsingId =
    mark?.existing &&
    mark.kind === 'internal' &&
    !mark.edited &&
    !mark.additional?.length &&
    trial?.data &&
    mark.size === active &&
    !busy &&
    edit &&
    !rules &&
    !review.open &&
    !comparison &&
    !bind &&
    !release &&
    !align &&
    !hits &&
    layers.internal !== 'off'
      ? drawingId(marksFrom?.internal[mark.index])
      : undefined;
  function drawingSwitch(s: string) {
    if (
      !browsingId ||
      !mark ||
      !model ||
      !scene ||
      s === active ||
      !scene.rows.get(s)?.frame ||
      model.stale.has(s)
    )
      return;
    const target = followDrawing(
      scene,
      artworkFixture,
      rawArtwork,
      savedMarks?.review,
      s,
      browsingId,
    );
    if (!target || target.index !== mark.index) return;
    return () => {
      // Reopen the destination's own rule. Never carry a replacement index,
      // a shoulder reference or an offset across sizes.
      const next =
        target.status === 'graded' && s !== base && !locked.includes(s)
          ? openMark(
              model,
              scene,
              { kind: 'internal', index: target.index, size: s },
              selected,
              rawArtwork,
              artworkFixture,
            )
          : undefined;
      setMark(next && { ...next, shapeOpen: mark.shapeOpen });
      setPickedMark({ id: target.id });
      activateSize(s);
    };
  }
  function input(e: Entry, finish: boolean) {
    if (!model) return;
    setEntry(e);
    const n = gradeNumber(e.text);
    if (n === undefined) {
      setError(!finish && /^[+-]?(?:\d+[.,]?)?$/.test(e.text) ? '' : 'Enter a number in mm.');
      return;
    }
    run(() =>
      stage(
        previewGradeEdit(
          model,
          selected,
          { size: e.size, value: { [e.axis]: n }, scope, mode: e.mode },
          stack,
        ),
        finish,
      ),
    );
  }
  function finishCell(value: Entry, step: CellStep) {
    if (gradeNumber(value.text) === undefined || incomplete) {
      if (!error) setError('Enter a number in mm.');
      return;
    }
    const label = [selected, value.size, value.axis.toUpperCase(), value.mode, 'mm'].join(' ');
    keyboardMove.current = { label, step, accepted: false, piece: pieceId };
    input({ ...value }, true);
  }
  function updateBatch(next: Selection) {
    setMenu(undefined);
    setError('');
    setBatch(next);
  }
  function field(s: string, axis: GradeAxis, m: GradeMode) {
    const value = gradeValue(series, readings!.values, s, m)?.[axis];
    const current =
      entry?.size === s && entry.axis === axis && entry.mode === m ? entry : undefined;
    const disabled =
      !edit ||
      !!direction ||
      !!curve ||
      !!mark ||
      !!hardware ||
      !!print ||
      (incomplete && !current) ||
      busy ||
      pending ||
      !!release ||
      !!align ||
      !!hits ||
      !!bind ||
      layers.points !== 'pick' ||
      s === base ||
      locked.includes(s) ||
      !scene?.rows.get(s)?.frame ||
      stackProtects(stack, selected) ||
      value === undefined ||
      (axisLock !== 'xy' && axisLock !== axis);
    if (batch && !pending)
      return (
        <BatchCell
          cell={{ size: s, axis }}
          value={value}
          selection={batch}
          disabled={disabled}
          onChange={updateBatch}
        />
      );
    return (
      <Input
        data-grade-axis={axis}
        onPaste={(e: ClipboardEvent<HTMLInputElement>) => {
          const text = e.clipboardData.getData('text/plain');
          if (!/[\t\r\n]/.test(text)) return;
          e.preventDefault();
          if (entry || disabled || !model) return;
          setMode(m);
          updateBatch(startSelection(model, selected, m, { size: s, axis }, text));
        }}
        aria-label={[selected, s, axis.toUpperCase(), m, 'mm'].join(' ')}
        className='text-right tabular-nums'
        disabled={disabled}
        onPointerDown={(e: PointerEvent<HTMLInputElement>) => {
          touchField.current = e.pointerType === 'mouse' ? null : e.currentTarget;
          if (!touchField.current) return;
          e.stopPropagation();
        }}
        onPointerCancel={() => {
          touchField.current = null;
        }}
        onClick={(e: MouseEvent<HTMLInputElement>) => {
          // Keep the original target through click. Replacing the table at
          // pointerdown lets the opening tap type into the new keypad.
          if (disabled || value === undefined || touchField.current !== e.currentTarget) return;
          touchField.current = null;
          e.preventDefault();
          chooseSize(s);
          setMenu(undefined);
          setEntry({ size: s, axis, mode: m, text: String(value), touch: true });
        }}
        inputMode='none'
        placeholder='—'
        value={current?.text ?? (value === undefined ? '' : signed(value))}
        onFocus={(e) => {
          cell.current = e.currentTarget;
          if (expanded && rules) setMode(m);
          chooseSize(s);
          e.target.select();
        }}
        onChange={(e) => input({ size: s, axis, mode: m, text: e.target.value }, false)}
        onBlur={() => {
          if (current && !current.touch && !pending && !movingCell.current) input(current, true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
            const inputs = ruleCells(e.currentTarget);
            const step = e.shiftKey ? -1 : 1;
            const next = inputs[inputs.indexOf(e.currentTarget) + step];
            if (next || incomplete) {
              e.preventDefault();
              e.stopPropagation();
              if (current) finishCell(current, step);
              else next?.focus({ preventScroll: true });
            }
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (current) finishCell(current, 0);
          }
        }}
      />
    );
  }
  function restoreCell(target: GradeMode = mode) {
    const prior = cell.current;
    if (!prior || window.matchMedia('(any-pointer: coarse)').matches) return;
    const axis = prior.dataset.gradeAxis?.toUpperCase();
    const priorLabel = prior.getAttribute('aria-label');
    if (
      !(['base', 'step'] as const).some(
        (m) => priorLabel === [selected, active, axis, m, 'mm'].join(' '),
      )
    )
      return;
    const label = [selected, active, axis, target, 'mm'].join(' ');
    requestAnimationFrame(() => ruleInput(label)?.focus({ preventScroll: true }));
  }
  const span = inspect ?? (edgeRules && edgeSide ? { size: active, side: edgeSide } : pinned);
  const highlight = span && gradeSpan(scene, readings, span);
  const applyStack = (next?: GradeStack) =>
    run(() => {
      if (next && 'second' in next) {
        if (next.anchor === next.second) throw new Error('Choose a different second point.');
        if (!gradeFrame(next, scene.base, scene.base))
          throw new Error('Choose the other end of a straight segment.');
        if (!gradeFrame(next, scene.base, scene.rows.get(active)!.source))
          throw new Error('Check the matching points on ' + active + '.');
      }
      setAlign(undefined);
      setStack(next);
      setMenu(undefined);
    });
  const allowanceMode = menu === 'allowance' || scene.sheet.rows.some((r) => r.allowance);
  const pickingEdge =
    menu === 'allowance' && allowancePick?.size === active ? allowancePick : undefined;
  const dragAxis = guide?.data?.axis;
  const ruleNames = ruleEdits
    .map((e) => pieceTitle(artworkFixture, e.model.sheet.pieceId))
    .join(' + ');
  const fitSelection = previewPieces || batch?.across?.size || draft?.others?.length;
  const groupedReview = !!batch && !!draft?.others?.length;
  const pickerModel = pickTarget?.target;
  const pickRow = pickTarget?.row;
  const display: GradeDisplay = {
    batchPick:
      batch && picker && pickRow && !pending
        ? {
            piece: picker.piece,
            artwork: pickTarget?.artwork,
            anchors: pickRow.anchors,
            outline: pickRow.outline,
            focus: picker.focus,
            nearby: picker.nearby,
            corner: stations?.corner,
            choose:
              !pan && !busy && layers.points === 'pick'
                ? (ids) => updateBatch(pickBatchPoints(batch, ids))
                : undefined,
          }
        : undefined,
    focusedDrawing: focus?.name,
    focusedPath: focus?.path,
    drawingChanges: drawingReview?.changes.filter((change) => change.pieceId === sheet.pieceId),
    pieceName: pieceTitle(artworkFixture, sheet.pieceId),
    cutLabels,
    allowancePick: pickingEdge,
    allowanceLine: draft?.allowancePreview?.line,
    previousMarks: draft?.allowancePreview?.shifted,
    allowanceFocus: draft?.allowancePreview && allowanceFocus,
    allowanceBefore: showBefore ? draft?.allowancePreview?.before : undefined,
    pickingPoint: hits?.kind === 'points' ? hits.focus : undefined,
    scale,
    revisionVertex: comparison?.item?.change.index,
    checkedTurn:
      productionPair?.at &&
      !productionChanged &&
      !draft &&
      !comparison &&
      active === productionPair.size
        ? { size: productionPair.size, at: productionPair.at }
        : undefined,
    influence: reach?.data,
    onReach:
      curve && reach?.data && !curve.keypad
        ? (side, mm) => {
            setError('');
            setCurve(
              changeReach(
                curve,
                reach.data,
                side,
                Math.min(mm, reachLimit(reach.data, side, curve.linked)),
              ),
            );
          }
        : undefined,
    guide: guide?.data,
    batchPoints:
      batch?.points ?? (guide?.data?.partner ? [selected, guide.data.partner] : undefined),
    otherSelections: batch?.across,
    otherModels,
    otherEdits: rulePreview
      ? otherRules.filter((e) => e.targets.some((s) => visible.includes(s)))
      : comparison?.preview?.others ?? draft?.others,
    canShowFusing: artworkFixture.authoredInterfacings?.has(sheet.pieceId),
    fusing,
    focusPartner,
    previewPieces,
    walking,
    walkInsertAt: previewPoint?.projection.at,
    walkCutPoint:
      review.follow === active && (walking || walkMove) ? review.lensFocus?.id : undefined,
    walkDestinations:
      isolated === 'all' ? 'all' : isolated === 'pair' ? [focusPartner ?? pair ?? ''] : [],
    pairPaths: !walking && (review.open || review.follow === active) ? checking?.paths : undefined,
    pairFocus: review.open,
    measured: fitting?.after.segments ?? measurement?.reading?.segments,
    highlight:
      !rulerPath && !measurement && span && highlight
        ? { size: span.size, points: highlight.points }
        : undefined,
    scene,
    visible:
      rulerPath ||
      internalLines.length ||
      pickingEdge ||
      draft?.allowancePreview?.line ||
      (focus && !focus.at)
        ? [active]
        : mark?.additional?.length
          ? [physical, active, ...mark.additional]
          : visible,
    active,
    selected,
    stack: revision || bind ? undefined : stack,
    stackOrigin: menu === 'stack' || !!align ? stackAnchor : undefined,
    onStackEdge:
      align === 'segment' &&
      !busy &&
      !pan &&
      !hits &&
      layers.cut === 'pick' &&
      layers.points === 'pick'
        ? (edge) => {
            const target = scene.rows.get(active);
            const next = target?.frame && stackSpanAt(target.ring, edge, stackAnchor);
            if (!next) return setError('Choose a straight edge between two grade points.');
            applyStack(next);
          }
        : undefined,
    stackGuide: menu === 'stack' && stackAnchor !== stackGuide ? stackGuide : undefined,
    aligning: !!align || menu === 'stack',
    hover,
    onHover: setHover,
    bind,
    editable,
    frozen: protect || pan || busy || !!release || !!hits || !!previewPoint,
    layers: rulerPath
      ? {
          ...layers,
          ...(internalLines.length ? { internal: 'background' as const } : {}),
          points: 'off',
          previous: 'off',
          original: 'off',
          ...(direction?.stitching ? { sewing: 'pick' as const } : {}),
          ...(direction?.notch || direction?.movingNotch
            ? { cut: 'pick' as const, notches: 'pick' as const }
            : {}),
        }
      : pickingEdge
        ? { ...layers, cut: 'pick', sewing: 'pick', points: 'off', notches: 'background' }
        : revision
          ? { ...layers, cut: 'pick', points: 'background' }
          : draft?.allowancePreview?.line
            ? {
                ...layers,
                cut: 'pick',
                sewing: 'pick',
                previous: 'off',
                original: 'off',
                notches: 'pick',
                internal: draft.allowancePreview.internal ? 'pick' : layers.internal,
                drills: draft.allowancePreview.drills ? 'pick' : layers.drills,
              }
            : draft?.allowancePreview || draft?.facingNote
              ? {
                  ...layers,
                  cut: layers.cut === 'off' ? 'background' : layers.cut,
                  sewing: layers.sewing === 'off' ? 'background' : layers.sewing,
                }
              : print
                ? { ...layers, graphics: 'pick' }
                : hardware
                  ? { ...layers, fasteners: 'pick' }
                  : mark
                    ? { ...layers, [mark.kind]: 'pick' }
                    : direction?.locate && internalLines.length
                      ? { ...layers, internal: 'background' }
                      : layers,
    hardware: proposed?.data,
    hardwareSide: hardware?.side,
    onFastener: (s, id, side) => {
      if (allowMarks && (s === physical || s === active)) startHardware(id, side);
      else chooseSize(s);
    },
    graphics: graphics?.rows,
    editingGraphic: !!print,
    onGraphic: (s) => {
      if (allowMarks && (s === physical || s === active)) startGraphic();
      else chooseSize(s);
    },
    locating: !!direction?.locate,
    notchPreview: direction?.notch?.stroke ?? measuredLine?.stroke,
    measuredNotches: savedNotches,
    pickMeasured: !!canPickNotch,
    movingNotch: measuredLine?.stroke ? direction?.movingNotch?.mark.id : undefined,
    ruler: rulerPath && {
      points: rulerPath,
      stitching: !!direction?.stitching,
      internal: reference?.line.index ?? inside?.index,
    },
    landmarkPick: selectablePoints?.length
      ? {
          points: selectablePoints,
          select: (id) => {
            if (
              artworkFixture.authoredPatternMarks?.find((m) => m.id === id)?.pointBindings?.[0]
                ?.level
            ) {
              if (canRelink && onPosition)
                run(() => onPosition(id, active, selected, contourView()));
              return;
            }
            changeDirection({
              model,
              locate: true,
              kind: 'tangent',
              side: 'before',
              text: '',
              linkedPoint: { id },
            });
          },
        }
      : undefined,
    referenceFoot:
      trial?.data?.guides?.base ??
      focus?.guides?.base ??
      (reference && reference.offsetMm >= 0.005 ? reference.geometry.base : undefined),
    heightFoot: trial?.data?.guides?.shoulder ?? focus?.guides?.shoulder,
    internalLines: positionLines.length ? positionLines : lineOptions,
    pickInternal:
      positionLines.length && onPosition
        ? (pick) => {
            const feature = positionLines.find((l) => l.index === pick.index)?.feature;
            if (
              feature &&
              'authoredMarkId' in feature &&
              typeof feature.authoredMarkId === 'string'
            ) {
              const id = feature.authoredMarkId;
              run(() => onPosition(id, active, selected, { ...contourView(), drawingId: id }));
            }
          }
        : linkedPoint
          ? canRelink && !pan
            ? (pick) => {
                const line = references.find((r) => r.line.index === pick.index);
                if (line) selectReference(line.key);
                else setError('Choose an open internal line.');
              }
            : undefined
          : inspectInternal && !pan && !busy
            ? (pick) =>
                changeDirection({
                  model,
                  locate: true,
                  kind: 'tangent',
                  side: 'before',
                  text: '',
                  internal: pick,
                })
            : direction?.locate &&
                !direction.notch &&
                !direction.movingNotch &&
                direction.pad === undefined &&
                !pan &&
                !busy
              ? (pick) =>
                  changeDirection({
                    ...direction,
                    internal: pick,
                    origin: undefined,
                    stitching: false,
                    side: inside?.index === pick.index ? direction.side : 'before',
                  })
              : undefined,
    distance:
      location?.match && direction ? gradeNumber(direction.pad ?? direction.text) : undefined,
    markPosition:
      reference?.geometry.target ??
      (draft?.allowancePreview && allowanceFocus?.after) ??
      location?.match?.at ??
      (print ? graphics?.rows.get(active)?.at : trial?.data?.position?.at ?? focus?.at),
    markPath:
      reference?.segment ??
      (draft?.allowancePreview && allowanceFocus?.measured) ??
      location?.match?.points ??
      trial?.data?.position?.path?.points ??
      (direction?.kind === 'parallel' && guide?.data?.partner
        ? gradeSpan(scene, readings, { side: direction.side, size: active })?.points
        : undefined),
    dartClosed: mark?.closed ? trial?.data?.position?.dart?.closed : undefined,
    foldedPleat: mark?.closed ? trial?.data?.position?.pleat?.closed : undefined,
    creases: mark?.closed
      ? trial?.data?.position?.pleat?.creases ?? trial?.data?.position?.dart?.creases
      : undefined,
    artwork,
    previous: draft
      ? new Map([...draft.changes.keys()].map((s) => [s, model.rings.get(s)!.outline]))
      : prior.outlines,
    onMark: (s, label, pick) => {
      if (s === physical && pick?.kind === 'notches' && canPickNotch) {
        const id = marksFrom?.notches[pick.index]?.markId;
        const saved = id && savedNotches?.get(id);
        if (saved) return openNotch(saved);
      }
      if (pick && s === physical && allowMarks) {
        startMark(pick.kind, pick.index);
        return;
      }
      chooseSize(s);
      if (edit && pick?.kind === 'internal' && !protect && !rules) {
        const id = drawingId(artwork.get(s)?.features?.internal[pick.index]);
        const hit =
          id && followDrawing(scene, artworkFixture, rawArtwork, savedMarks?.review, s, id);
        if (hit && hit.at) {
          setPickedMark({ id: hit.id });
          return;
        }
      }
      setPickedMark(s + ' · ' + label);
    },
    spans: (['before', 'after'] as const).flatMap((side) => {
      const arc = gradeSpan(scene, readings, { side, size: active });
      return arc ? [{ ...arc, side }] : [];
    }),
    onSpan: (side) => {
      setReview({ ...review, open: false, follow: '' });
      setPinned(
        pinned?.size === active && pinned.side === side ? undefined : { size: active, side },
      );
      setRules(true);
      setCompare(true);
    },
    color: (s) =>
      styles.get(s)?.color ??
      (s === base
        ? SHEET_INK.ink
        : s === active
          ? 'var(--color-highlightColor)'
          : color(s, sizes.indexOf(s))),
    opacity: (s) =>
      (revision || draft?.allowancePreview) && s === active
        ? 1
        : styles.get(s)?.opacity ?? (s === active ? 1 : 0.75),
    onSize: chooseSize,
    onGridAxis: (axis) => {
      if (frozen || entry) return;
      setDimension(axis);
      setScope('only');
      setPinned(undefined);
      setInspect(undefined);
      setError('');
      setRestore(undefined);
    },
    onCandidates: (kind, ids, at) => {
      if (menu === 'stack' && kind === 'points') setAlign('anchor');
      setHits({ kind, ids, at, focus: ids[0] });
      setMenu(undefined);
    },
    onPoint: (id) => {
      if (align === 'anchor' || menu === 'stack') {
        chooseAnchor(id);
        setAlign(undefined);
        setMenu('stack');
        return;
      }
      if (align) {
        applyStack({ kind: align, anchor: stackAnchor, second: id });
        return;
      }
      setPoint(id);
      setPickedMark('');
    },
    cancel,
    onDrag: move,
    // The overlay captures this callback once on pointer down. Project the
    // entire gesture on that initial axis, including its original sign.
    adjustDistance:
      direction?.live &&
      direction.pad === undefined &&
      direction.kind !== 'rotate' &&
      dragAxis &&
      !pending &&
      !pan &&
      !busy &&
      !hits &&
      !entry &&
      !stackProtects(stack, selected) &&
      layers.cut === 'pick' &&
      layers.points === 'pick'
        ? (delta) => {
            const amount = gradeNumber(direction.text) ?? 0;
            const sign = /^[-−]/.test(direction.text.trim()) ? -1 : 1;
            const mm = amount + sign * (dragAxis.x * delta.x + dragAxis.y * delta.y);
            changeDirection({
              ...direction,
              text: delta.x || delta.y ? String(Number(mm.toFixed(2))) : direction.text,
            });
          }
        : undefined,
    candidates,
    pick,
    onEdge:
      onEdge && bind === base
        ? (pick) => {
            setChoice({ model, indices: [], pick });
            setError('');
          }
        : undefined,
    onBind: (indices, at) =>
      run(() => {
        if (!bind || busy || !edit) return;
        if (!indices.length) throw new Error('Pick a vertex or zoom in.');
        if (indices.length > 1) {
          setChoice({ model, indices, at });
          return;
        }
        const index = indices[0];
        const adding = bind === base && !repair;
        const id = repair ?? (adding ? nextPointId(scene) : selected);
        const existing = sheet.anchors.find((a) =>
          a.links.some((l) => l.size === bind && l.index === index),
        );
        if (existing && !adding && existing.id !== id)
          throw new Error('Point already matched to ' + existing.id);
        if (
          !existing ||
          (!adding && existing.id === id && !model.rings.get(bind)?.bindings.has(id))
        )
          onChange(saveGradeSheet(workspace, bindGradePoint(model, bind, index, id)));
        setPoint(existing?.id ?? id);
        endBinding();
      }),
  };
  const skipped = visible.filter((s) => !scene.rows.get(s)?.frame);
  const lengths = readings.lengths.get(active);
  const contourView = (): GradeContourView => ({
    // Keep the user's layers, without temporary highlights from the ruler.
    display: {
      layers,
      restoreLayers,
      grid,
      isolation: isolated,
      partner: focusPartner,
      shown,
      restore,
    },
    dimension,
    mode,
    stack,
    lens: showLens,
    zoom,
    rules: showRules,
    edit,
  });
  const editMeasuredLine =
    measuredLine && onContourPoint
      ? () =>
          run(() => {
            const { point, line } = measuredLine;
            if (!line) throw Error(measuredLine.issue);
            onContourPoint(active, point, { ...contourView(), ruler: line.reading }, line);
          })
      : undefined;
  const previewNotch =
    measuredLine && onPreviewNotch && direction && !stack
      ? () =>
          run(() => {
            if (direction.notch) {
              direction.notch.apply();
              if (layers.notches === 'off') setLayers({ ...layers, notches: 'background' });
              cancel();
              return;
            }
            const { point, line } = measuredLine;
            if (!line || measuredLine.issue) throw Error(measuredLine.issue);
            if (direction.movingNotch) {
              if (
                !canMoveNotch ||
                !measuredLine.stroke ||
                direction.pad !== undefined ||
                direction.movingNotch.mm === line.reading.mm
              )
                return;
              const next = onPreviewNotch(active, point, line, direction.movingNotch.mark);
              next.apply();
              cancel();
              return;
            }
            const notch = onPreviewNotch(active, point, line);
            setDirection({ ...direction, notch });
          })
      : undefined;
  const changeDirection = (next: DirectionEntry) => {
    setDirection(next);
    setError('');
    if (!next.live || next.locate) return;
    setRawDraft(undefined);
    const n = gradeNumber(next.pad ?? next.text);
    if (!n) return;
    run(() =>
      setDraft(previewDirection(model, selected, active, next, n, scope, artwork, stack, axisLock)),
    );
  };
  const pointAction = (transform: 'copy' | 'invert' | 'repeat') =>
    run(() => {
      if (!editable) return;
      const preview = previewPointCommand(
        model,
        selected,
        {
          transform,
          source: copyFrom,
          axes: axisLock,
          mode: rules ? mode : 'base',
          scope,
          size: active,
        },
        stack,
      );
      if (!preview.changes.size) throw new Error('Values already match.');
      setMenu(undefined);
      setDraft(preview);
      setPending(true);
    });
  const toggle = (m: Menu) => setMenu(menu === m ? undefined : m);
  const frozen = protect || !!bind || !!release || !!align || !!hits;
  const pointFocus =
    !!walkMove ||
    (review.follow === active && review.lensFocus?.id === selected && nearContact
      ? !review.lensFocus.contact
      : editable && !editing);
  const compareSizes: CompareGrading | undefined =
    busy || !onCompareFit
      ? undefined
      : (from, to, focus, signal) => {
          const options = fittingChoices(scene, active, sourceFixture.sizeOptions);
          const range = loadGradeSize ? { options, load: loadGradeSize } : undefined;
          const sheets = new Map([[model.sheet.pieceId, model]]);
          const reviewLink =
            !frozen && !editing
              ? {
                  resolve(size: string, seam: ShirtFixture['seams'][number], preferred: string) {
                    const ids = fittingRoute(artworkFixture, seam, preferred);
                    for (const id of ids) {
                      try {
                        const part = sheets.get(id) ?? readPieceGrading(fixture, workspace, id);
                        sheets.set(id, part);
                        const sheet = part.sheet;
                        if (
                          !part.rings.has(size) ||
                          sheet.omitted?.includes(size) ||
                          sheet.heightGrid?.cells.some((c) => c.key === size) ||
                          sheet.rows.some(
                            (r) => r.size === size && r.sourceSize && r.sourceSize !== size,
                          )
                        )
                          continue;
                        return {
                          open: () => {
                            setInspection({ piece: id, size });
                            setMeasureRange(false);
                            setMenu(undefined);
                            reviewPosition.current = undefined;
                            setReview({
                              ...review,
                              open: true,
                              follow: '',
                              walk: '',
                              location: undefined,
                              progress: 0,
                              seam: seam.id,
                            });
                          },
                        };
                      } catch {
                        /* Try the opposite side before falling back to inspection only. */
                      }
                    }
                    return {
                      issue: ids.length
                        ? 'No matching graded piece in ' + size
                        : 'Seam no longer matches the pattern',
                    };
                  },
                }
              : undefined;
          return onCompareFit(
            from,
            to,
            {
              ...focus,
              range,
              review: reviewLink,
              remember: (state) => {
                visit.current = state;
              },
            },
            signal,
          );
        };
  const chestSize = review.open ? checkSize : active;
  const showChest =
    onChest &&
    !editing &&
    chestSize !== (context.model?.sheet ?? scene.sheet).base &&
    chestSize !== sourceFixture.projection.sizeToken &&
    sourceFixture.sizeOptions.includes(chestSize);
  const edgeLabel = (side: 'before' | 'after') => {
    if (review.follow === active && review.lensFocus?.id === selected && lengths) {
      const neighbor = lengths[side].id;
      const toward =
        nearContact?.id === selected
          ? nearContact.directions.get(neighbor)
          : walkMove &&
            review.lensFocus.anchors === model.rings.get(active)?.anchors &&
            review.lensFocus.directions.get(neighbor);
      if (toward) return toward;
    }
    const points = display.spans.find((s) => s.side === side)?.points;
    const ring = scene.rows.get(active)?.ring;
    return (
      (points && ring && (cutLabels(active)?.segment(points) ?? edgeTitle(points, ring.outline))) ||
      (side === 'before' ? 'Previous edge' : 'Next edge')
    );
  };
  const measuresFit = async () => {
    if (!compareSizes || openingFit) return;
    const options = fittingChoices(scene, active, sourceFixture.sizeOptions);
    const prior = visit.current;
    const saved =
      prior && prior.pair.every((size) => options.some((o) => o.source === size))
        ? prior
        : undefined;
    const from = options.find((o) => (saved ? o.source === saved.pair[0] : o.key === active));
    const other = options.filter((o) => o.source !== from?.source);
    const to =
      other.find((o) => (saved ? o.source === saved.pair[1] : o.key === sheet.base)) ?? other[0];
    if (!from || !to) {
      setMenu('measurements');
      setMeasureRange(true);
      return;
    }
    const controller = new AbortController();
    fittingRequest.current = controller;
    setOpeningFit(true);
    setError('');
    try {
      const choices = measurementChoices([], sheet.pieceId, selected, lengths);
      const arc = review.open
        ? undefined
        : choices.find((c) => c.side === pinned?.side) ?? choices[0];
      const measurements =
        arc &&
        measurementChecks(model, artworkFixture, measurementSpec, scene, readings, arc, active);
      await compareSizes(
        from.source,
        to.source,
        {
          piece: sheet.pieceId,
          visit: saved && {
            ...saved,
            ...(inspection && review.open
              ? { piece: inspection.piece, seam: review.seam, review: checkSize }
              : {}),
          },
          cut:
            arc?.side && measurements
              ? {
                  label: edgeLabel(arc.side),
                  sizes: new Map(
                    options.map(
                      (o) => [o.source, measurements.find((m) => m.key === o.key)?.cut] as const,
                    ),
                  ),
                }
              : undefined,
        },
        controller.signal,
      );
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(reason(e));
        setMenu('measurements');
        setMeasureRange(true);
      }
    } finally {
      if (!controller.signal.aborted) setOpeningFit(false);
    }
  };
  const openSeams = () => {
    setMenu(undefined);
    setReview({ ...review, open: true, follow: '', walk: '', location: undefined });
  };
  const returnToSeam = backToSeam && !review.open && (
    <Button
      type='button'
      size='xs'
      variant={menu === 'sizes' ? 'surface' : 'secondary'}
      className='min-w-0 max-w-full'
      disabled={editing || busy}
      aria-label={'Return to ' + backToSeam.title + ' · ' + backToSeam.sizeLabel}
      onClick={() =>
        run(() => {
          const { piece, size, review, sizeLabel } = backToSeam;
          const origin = readPieceGrading(fixture, workspace, piece);
          const seam = artworkFixture.seams.find((s) => s.id === review.seam);
          if (!seam || !origin.rings.has(size) || sizeLabel !== gridLabel(origin.sheet, size))
            throw Error('This seam or height has changed. Choose the seam again.');
          transfer.current = { piece, size, resume: backToSeam };
          setShown(backToSeam.shown);
          onPiece(piece);
        })
      }
    >
      <GradeIcon name='left' />
      <strong className='shrink-0'>{backToSeam.sizeLabel}</strong>
      <span className='truncate'>{backToSeam.title.toUpperCase()}</span>
    </Button>
  );
  const deskTabs = (
    <nav className='flex items-center gap-2' aria-label='Grading views'>
      {review.open && (
        <Button
          size='sm'
          type='button'
          variant='surface'
          disabled={frozen}
          onClick={() => {
            closeInspection();
          }}
        >
          GRADING
        </Button>
      )}
      <Button
        size='sm'
        type='button'
        variant='surface'
        aria-current={review.open ? 'page' : undefined}
        disabled={frozen}
        onClick={openSeams}
      >
        SEAMS
      </Button>
      {showChest && (
        <Button
          size='sm'
          type='button'
          variant='surface'
          disabled={frozen}
          onClick={() => onChest(active)}
        >
          HALF CHEST
        </Button>
      )}
      {onCompareFit && (
        <Button
          size='sm'
          type='button'
          variant='surface'
          disabled={frozen || openingFit || busy || editing}
          onClick={measuresFit}
        >
          {openingFit ? 'LOADING…' : 'FITTING'}
        </Button>
      )}
    </nav>
  );
  const footerMode = entry?.mode ?? 'base';
  const canAdjustLength =
    editable && !rules && !quickXY && !entry && !frozen && layers.cut === 'pick';
  const openLength = (side?: 'before' | 'after') => {
    const arcs = measurementChoices([], sheet.pieceId, selected, lengths);
    const arc = arcs.find((a) => a.side === side) ?? arcs[0];
    if (!arc) throw Error('Match both ends of a cut first.');
    setMeasureKey(arc.key);
    setMeasureRange(false);
    setQuickXY(false);
    setInspect(undefined);
    setMenu('measurements');
  };
  const inspectLength = (side: 'before' | 'after') => {
    if (canAdjustLength) return run(() => openLength(side));
    if (!edit && !sheet.heightGrid && !editing) {
      setRules(true);
      setCompare(false);
      setEdgeSide(side);
      setPinned({ size: active, side });
    } else display.onSpan(side);
    setMenu(undefined);
  };
  const lengthInfo = (side: 'before' | 'after') => ({
    title:
      (canAdjustLength ? 'Change length' : 'Compare lengths') +
      ' · ' +
      edgeLabel(side) +
      ' · ' +
      gridLabel(sheet, active),
    onFocus: (event: React.FocusEvent<HTMLButtonElement>) => {
      if (event.currentTarget.matches(':focus-visible')) setInspect({ side, size: active });
    },
    onBlur: () => setInspect(undefined),
    onMouseEnter: () => setInspect({ side, size: active }),
    onMouseLeave: () => setInspect(undefined),
  });
  const adjacent = !focus && lengths && (
    <div className='grade-edge-summary border-t border-hairline bg-bgColor'>
      <div className='flex justify-between text-labelColor'>
        <span>ADJACENT · {gridLabel(sheet, active)}</span>mm
      </div>
      <div className='grid grid-cols-2 gap-1'>
        {(['before', 'after'] as const).map((side) => (
          <Button
            key={side}
            type='button'
            size='xs'
            variant='secondary'
            disabled={frozen}
            {...lengthInfo(side)}
            onClick={() => inspectLength(side)}
          >
            <span className='block text-labelColor'>{edgeLabel(side)}</span>
            <b>{lengths[side].mm.toFixed(1)}</b>
          </Button>
        ))}
      </div>
      <Button
        type='button'
        size='xs'
        variant='secondary'
        disabled={frozen}
        onClick={() => {
          setCompare(true);
          setRules(true);
          setMenu(undefined);
        }}
      >
        ALL LENGTHS ›
      </Button>
    </div>
  );
  // Keep the new size empty until the operator explicitly starts a draft.
  // Only the magnifier may show the labelled source as a read-only reference.
  const referenceLens: GradeDisplay | undefined =
    focus && !focus.at && scene.rows.get(physical)?.frame
      ? {
          ...display,
          active: physical,
          visible: [physical],
          markPosition: focus.sourceAt,
          focusedPath: focus.sourcePath,
          frozen: true,
          pickInternal: undefined,
          landmarkPick: undefined,
          pickMeasured: false,
        }
      : undefined;
  const keypadOpen = !!entry?.touch || !!curve?.keypad || direction?.pad !== undefined;
  const directedPad =
    direction?.pad !== undefined
      ? offsetInput(direction, direction.pad, (pad) => changeDirection({ ...direction, pad }))
      : undefined;
  // A DXF can have nested outlines but no RUL. Moving a single bound
  // vertex would move the entire piece. Use the existing binding tool to
  // establish both the moving point and the point that limits its reach.
  const bindings = model.rings.get(active)?.bindings;
  const needsPoints =
    productionPair &&
    (active === productionPair.size || active === productionPair.peer) &&
    active !== base &&
    !sheet.constant &&
    !sheet.locked.includes(active) &&
    !model.stale.has(active) &&
    !model.stale.has(base) &&
    bindings &&
    bindings.size < 2;
  // Reuse a point already placed for a previous size before asking for
  // another vertex on the base. Keep the current selection on cancel.
  const toMatch = needsPoints
    ? selected && !bindings.has(selected)
      ? selected
      : scene.points.find((id) => !bindings.has(id))
    : undefined;
  const assignedRule = assignmentOf(model, selected);
  const libraryWrite = edit && !busy && !pan && layers.points === 'pick' && layers.cut === 'pick';
  const expandedRail =
    !!library ||
    (!batch &&
      expanded &&
      rules &&
      !compare &&
      !keypadOpen &&
      ((!scene.facing && !allowanceMode) || !!selected));
  const stackLabel = stack
    ? [stack.kind, 'anchor' in stack ? stack.anchor : '', 'second' in stack ? stack.second : '']
        .join(' ')
        .trim()
        .toUpperCase()
    : '';
  return (
    <GradeDisplayContext.Provider value={display}>
      <div
        id='lekalo-grade-studio'
        inert={opening}
        aria-busy={opening || undefined}
        onPointerDownCapture={(e) => {
          if (
            menu &&
            e.target instanceof Element &&
            e.target.closest('[data-sheet-viewport]') &&
            !e.target.closest('[data-allowance-edges]')
          ) {
            setMenu(undefined);
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          // SVG hits prevent the browser's default focus transfer. Leaving
          // focus on the last numeric field would send Undo to its text.
          const field = document.activeElement;
          if (
            e.button !== 0 ||
            !(e.target instanceof Element) ||
            !e.target.closest('[data-grade-overlay]') ||
            !(field instanceof HTMLInputElement) ||
            !field.hasAttribute('data-grade-axis')
          )
            return;
          field.blur();
          if (entry) {
            // Finish the old edit first. A group can now be awaiting approval.
            e.stopPropagation();
            e.preventDefault();
          }
        }}
        className='grade-studio min-h-0 min-w-0 w-full text-control'
        data-allowance-open={(menu === 'allowance' && !frozen && !fitting) || undefined}
        data-grid={grid}
        data-isolate={previewPieces ? 'pair' : fitting?.draft.others?.length ? 'all' : isolated}
        data-lens={lens}
        data-rules={showMatrix || !!keypadOpen}
        data-expanded={expandedRail}
      >
        {children}
        {(lens || showMatrix || keypadOpen) && <GradeDivider expanded={expandedRail} />}
        {showMatrix && !keypadOpen && <GradeDivider horizontal expanded={expandedRail} />}
        <div className='grade-header min-w-0 border-b border-hairline bg-bgColor'>
          {productionPair && (
            <div
              role='status'
              data-grade-check={active}
              data-grade-compare={visible.join(' ')}
              className='flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-pageBg px-2 py-1 [@media(any-pointer:coarse)]:[--menu-row:calc(var(--spacing)*11)] [@media(any-pointer:coarse)]:[&_button]:min-h-11'
            >
              <span className='min-w-0 break-words'>
                {productionChanged ? 'Recheck in DXF' : pairTitle(productionPair)} ·{' '}
                {productionPair.peer} ↔ {productionPair.size}
              </span>
              <span className='shrink-0'>
                {active}
                {sheet.locked.includes(active)
                  ? ' · locked'
                  : active === base
                    ? ' · base'
                    : scope === 'only'
                      ? ' only'
                      : ''}
              </span>
              {!productionChanged && productionPair.share?.reason && (
                <span className='text-labelColor'>{productionPair.share.reason}</span>
              )}
              {needsPoints && (toMatch || !locked.includes(base)) && (
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  data-grade-bind-next={toMatch ? active : base}
                  disabled={frozen || !canEditPoint || editing || !!stack || layers.cut !== 'pick'}
                  onClick={() => {
                    setMenu(undefined);
                    setEdit(true);
                    setScope('only');
                    setRepair(toMatch);
                    setBind(toMatch ? active : base);
                  }}
                >
                  {toMatch
                    ? 'match ' + toMatch + ' on ' + active
                    : (bindings.size ? 'set limit on ' : 'pick point on ') + base}
                </Button>
              )}
              {!productionChanged &&
                productionPair.share?.proof &&
                active === productionPair.size && (
                  <Button
                    size='xs'
                    type='button'
                    variant='secondary'
                    disabled={
                      frozen ||
                      busy ||
                      editing ||
                      sheet.locked.includes(active) ||
                      sheet.locked.includes(productionPair.peer)
                    }
                    onClick={() =>
                      run(() => {
                        const proof = productionPair.share?.proof;
                        if (!proof) return;
                        if (sharePrompt !== proof) {
                          askShare(proof);
                          return;
                        }
                        const { peer, size } = productionPair;
                        const other =
                          sheet.sharedCuts?.filter((c) => c.peer !== peer || c.size !== size) ?? [];
                        onChange(
                          saveGradeSheet(workspace, {
                            ...sheet,
                            sharedCuts: [...other, { peer, size, proof }],
                          }),
                        );
                        askShare(undefined);
                      })
                    }
                  >
                    {sharePrompt === productionPair.share.proof
                      ? 'confirm shared cut'
                      : 'share cut'}
                  </Button>
                )}
            </div>
          )}
          {fromProduction && !productionPair && (
            <div role='status' className='border-b border-hairline bg-pageBg px-2 py-1'>
              Return to DXF to check the current size range
            </div>
          )}
          {(fileBlocked || historyError) && (
            <div className='px-2 py-1 text-error' role='alert'>
              {fileBlocked
                ? 'File not opened. Finish or cancel the current edit first.'
                : historyError}
            </div>
          )}
          {previewPieces ? (
            <div className='flex items-center gap-2 px-2 py-1' data-grade-overview=''>
              <div className='grade-title min-w-0 flex-1'>
                <span>
                  {previewPieces.map((id) => pieceTitle(artworkFixture, id)).join(' + ')}
                  {picker && ' · ' + gridLabel(sheet, active)}
                </span>
              </div>
              <Button
                type='button'
                size='xs'
                variant='secondary'
                className='inline-flex shrink-0 items-center gap-2'
                onClick={() => onFit(previewPieces)}
              >
                <GradeIcon name='fit' />
                FIT SELECTION
              </Button>
            </div>
          ) : (
            <div className={strip + ' grade-top'}>
              <div className='grade-title'>
                <span>{pieceTitle(artworkFixture, sheet.pieceId)}</span>
                <Select
                  native
                  className='max-w-40'
                  value={pieceId}
                  aria-label='Graded piece'
                  disabled={frozen}
                  onChange={(e) => onPiece(e.target.value)}
                >
                  {fixture.pieces.map((p) => (
                    <option key={p.pieceId} value={p.pieceId}>
                      {pieceTitle(artworkFixture, p.pieceId)}
                    </option>
                  ))}
                </Select>
              </div>
              <span className='grade-divider'>/</span>
              <Button
                type='button'
                size='xs'
                variant='surface'
                disabled={protect}
                onClick={onClose}
                aria-label={fromProduction ? 'Return to DXF check' : '‹ GRADING'}
                title={fromProduction ? 'Return to DXF check' : 'Return to pattern'}
              >
                <span className='grade-back-icon'>
                  <GradeIcon name='left' />
                </span>
                <b>{fromProduction ? 'DXF' : 'GRADING'}</b>
              </Button>
              {([-1, 1] as const).map((d) => (
                <Button
                  key={d}
                  type='button'
                  size='xs'
                  variant='surface'
                  aria-label={d < 0 ? 'Undo grading' : 'Redo grading'}
                  disabled={frozen || !(d < 0 ? canUndo : canRedo)}
                  onClick={() => onHistory(d)}
                >
                  <GradeIcon name={d < 0 ? 'undo' : 'redo'} />
                </Button>
              ))}
              <div className='grade-desk-tabs'>{deskTabs}</div>
              <div className='grade-desk-picker'>
                <Select
                  native
                  value='grade'
                  aria-label='Grading views'
                  className='min-h-11 w-full'
                  disabled={frozen}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === 'seams') openSeams();
                    if (value === 'chest') onChest?.(chestSize);
                    if (value === 'fit') void measuresFit();
                  }}
                >
                  <option value='grade'>GRADING</option>
                  <option value='seams'>SEAMS</option>
                  {showChest && <option value='chest'>HALF CHEST</option>}
                  {onCompareFit && (
                    <option value='fit' disabled={openingFit || busy || editing}>
                      FITTING
                    </option>
                  )}
                </Select>
              </div>
              <Button
                className='ml-auto'
                type='button'
                size='xs'
                variant='surface'
                aria-expanded={menu === 'sizes'}
                disabled={frozen}
                aria-label={'SIZES · ' + gridLabel(sheet, active)}
                onClick={() => toggle('sizes')}
              >
                <SizeSwatch color={display.color(active)} />
                {gridLabel(sheet, active)} ▾
              </Button>
              <Button
                type='button'
                size='xs'
                variant='surface'
                aria-label={('STACK ' + stackLabel).trim()}
                title={stackLabel || 'Stack'}
                aria-pressed={!!stack}
                aria-expanded={menu === 'stack'}
                disabled={frozen}
                onClick={() => {
                  if (menu !== 'stack') {
                    setStackOrigin(stack && 'anchor' in stack ? stack.anchor : selected);
                    setStackGuide(stack && 'second' in stack ? stack.second : '');
                  }
                  toggle('stack');
                }}
              >
                <GradeIcon name='stack' />
                <span>
                  STACK{stackLabel && <span className='grade-stack-label'> {stackLabel}</span>}
                </span>
              </Button>
              {stack && (
                <Button
                  type='button'
                  size='xs'
                  variant='surface'
                  aria-label='RESET'
                  title='Reset Stack'
                  disabled={frozen}
                  onClick={() => setStack(undefined)}
                >
                  <GradeIcon name='close' />
                </Button>
              )}
              <Button
                type='button'
                size='xs'
                variant='surface'
                aria-label='LAYERS'
                aria-expanded={!!menu && ['layers', 'pieces', 'fusing', 'allowance'].includes(menu)}
                disabled={frozen}
                onClick={() =>
                  menu === 'pieces' || menu === 'fusing' || menu === 'allowance'
                    ? setMenu(undefined)
                    : toggle('layers')
                }
              >
                <GradeIcon name='layers' />
                <span>LAYERS</span>
              </Button>
              <Button
                type='button'
                size='xs'
                variant='surface'
                aria-label='More tools'
                aria-expanded={menu === 'tools'}
                disabled={frozen}
                onClick={() => toggle('tools')}
              >
                <GradeIcon name='more' />
              </Button>
            </div>
          )}
          {menu && (!frozen || fitting) && (
            <div
              hidden={!!fitting}
              className='grade-menu bg-bgColor overflow-auto overscroll-contain'
              data-grade-menu={menu}
            >
              <div className='grade-menu-title flex items-center justify-between bg-bgColor border-b border-hairline'>
                <b>
                  {menu === 'point'
                    ? 'POINT · ' + (selected || active)
                    : menu === 'move'
                      ? 'EDIT · ' + active + ' / ' + selected
                      : menu.toUpperCase()}
                </b>
                {menu === 'sizes' && returnToSeam}
                {menu === 'measurements' && (
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    aria-expanded={measureRange}
                    onClick={() => setMeasureRange(!measureRange)}
                  >
                    {measureRange ? '‹ MEASURE' : 'SIZES & FIT'}
                  </Button>
                )}
                <Button
                  type='button'
                  variant='surface'
                  size='xs'
                  aria-label='Close grading menu'
                  onClick={() => setMenu(undefined)}
                >
                  <GradeIcon name='close' />
                </Button>
              </div>
              {menu === 'measurements' && measurement && (
                <MeasurementReview
                  key={JSON.stringify([sheet.pieceId, active, measurement.choice?.key])}
                  {...measurement}
                  overview={
                    measureRange ? (
                      <MeasurementRange
                        scene={scene}
                        active={active}
                        choice={measurement.choice}
                        checks={sizeChecks}
                        onSize={(key) => {
                          chooseSize(key);
                          setMeasureRange(false);
                        }}
                        sourceSizes={sourceFixture.sizeOptions}
                        onCompare={compareSizes}
                      />
                    ) : undefined
                  }
                  scene={scene}
                  active={active}
                  onMeasure={setMeasureKey}
                  onSize={chooseSize}
                  locked={(id) => !!measurement.locks?.has(id)}
                  canEdit={
                    edit && !busy && !entry && layers.points === 'pick' && layers.cut === 'pick'
                  }
                  onPreview={(goal, moves) => {
                    if (!measurement.context || busy || !edit) return;
                    const plan = previewMeasurement(measurement.context, goal, moves, measurements);
                    setError('');
                    setRawDraft(plan.draft);
                    setFitting(plan);
                    setPending(true);
                  }}
                />
              )}
              {menu === 'tools' && (
                <div className='grade-actions'>
                  {backupStatus === 'saving' && <span role='status'>Saving local backup…</span>}
                  {backupStatus === 'failed' && (
                    <span role='alert'>Backup failed. Export the project ZIP before closing.</span>
                  )}
                  {onRecover && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      onClick={() => {
                        setMenu(undefined);
                        onRecover();
                      }}
                    >
                      Save this tab’s grading
                    </Button>
                  )}
                  <Button type='button' size='xs' variant='secondary' onClick={onClose}>
                    {fromProduction ? 'DXF' : 'PATTERN'} · {sheet.projectSize ?? base}
                  </Button>
                  {onContourPoint && selected && (
                    <Button
                      type='button'
                      size='xs'
                      variant='surface'
                      disabled={editing}
                      onClick={() =>
                        run(() => {
                          setMenu(undefined);
                          onContourPoint(active, selected, contourView());
                        })
                      }
                    >
                      Edit contour · {sheet.projectSize ?? base}
                    </Button>
                  )}
                  <span>EDIT</span>
                  <Button
                    type='button'
                    size='xs'
                    variant='surface'
                    onClick={() => setMenu('point')}
                  >
                    <GradeIcon name='point' /> POINT & COPY
                  </Button>
                  <Button type='button' size='xs' variant='surface' onClick={() => setMenu('move')}>
                    SCOPE & NUDGE
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='surface'
                    onClick={() => {
                      setCompare(false);
                      setRules(true);
                      setMenu(undefined);
                    }}
                  >
                    <GradeIcon name='table' /> RULE TABLE
                  </Button>
                  {edit && !compare && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={
                        frozen ||
                        busy ||
                        !!entry ||
                        !selected ||
                        layers.points !== 'pick' ||
                        stackProtects(stack, selected)
                      }
                      onClick={() => {
                        setRules(true);
                        setMenu(undefined);
                        updateBatch(startSelection(model, selected, mode));
                      }}
                    >
                      SELECT
                    </Button>
                  )}
                  <Button
                    type='button'
                    size='xs'
                    variant='surface'
                    onClick={() => {
                      setCompare(true);
                      setRules(true);
                      setMenu(undefined);
                    }}
                  >
                    LENGTHS
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='surface'
                    onClick={() => {
                      setMeasureRange(false);
                      setMenu('measurements');
                    }}
                  >
                    MEASUREMENTS
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='surface'
                    aria-pressed={expanded}
                    onClick={() => {
                      setRules(true);
                      setCompare(false);
                      setExpanded(!expanded);
                      setMenu(undefined);
                    }}
                  >
                    {expanded ? 'COMPACT' : 'BOTH'}
                  </Button>
                  <span>VIEW</span>
                  <div className='grade-options'>
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      aria-label='Zoom out'
                      onClick={() => onZoom('out')}
                    >
                      −
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      onClick={() => {
                        onFit();
                        setMenu(undefined);
                      }}
                    >
                      FIT PIECE
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      aria-label='Zoom in'
                      onClick={() => onZoom('in')}
                    >
                      +
                    </Button>
                  </div>
                  <Button
                    type='button'
                    size='xs'
                    variant='surface'
                    onClick={() => setMenu('sizes')}
                  >
                    SIZES & LOCKS
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='surface'
                    onClick={() =>
                      setLayers({
                        ...layers,
                        original: layers.original === 'off' ? 'background' : 'off',
                      })
                    }
                  >
                    ORIGINAL · {layers.original === 'off' ? 'OFF' : 'ON'}
                  </Button>
                </div>
              )}
              {menu === 'point' && (
                <>
                  <div className={strip + ' grade-point-list'}>
                    {scene.points.map((id) => (
                      <Button
                        type='button'
                        size='xs'
                        key={id}
                        variant={id === selected ? 'main' : 'secondary'}
                        onClick={() => {
                          display.onPoint(id);
                          setMenu(undefined);
                        }}
                      >
                        {id}
                      </Button>
                    ))}
                    {edit && (
                      <Button
                        type='button'
                        size='xs'
                        variant='secondary'
                        disabled={
                          incomplete ||
                          !!stack ||
                          busy ||
                          layers.points !== 'pick' ||
                          layers.cut !== 'pick'
                        }
                        onClick={() => {
                          setMenu(undefined);
                          setBind(base);
                        }}
                      >
                        + POINT
                      </Button>
                    )}
                  </div>
                  {adjacent}
                  <div className={strip}>
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      onClick={() => setMenu('move')}
                    >
                      SCOPE & NUDGE
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={!selected}
                      onClick={() => applyStack({ kind: 'xy', anchor: selected })}
                    >
                      STACK HERE
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      onClick={() => {
                        setCompare(true);
                        setRules(true);
                        setMenu(undefined);
                      }}
                    >
                      LENGTHS
                    </Button>
                  </div>
                </>
              )}
              {menu === 'sizes' && (
                <SizeMenu
                  heights={{
                    suggested,
                    configure: (primary, heights) =>
                      run(() => {
                        onChange(configureHeights(model, primary, heights));
                        setDimension('height');
                        setScope('only');
                        setRestore(undefined);
                      }),
                    create: (size, height, from, code) =>
                      run(() => {
                        const result = addHeightCell(model, size, height, from, code);
                        onChange(result.state);
                        setMenu(undefined);
                        setSize(result.key);
                        setScope('only');
                        setRestore(undefined);
                        if (shown) setShown([...new Set([...shown, result.key])]);
                      }),
                  }}
                  onContours={() => {
                    setMenu(undefined);
                    setError('');
                    setRevision({
                      dxf: true,
                      model,
                      selected: 0,
                      version: 'incoming',
                      choices: new Map(),
                    });
                  }}
                  onRevision={
                    fixture.importedGrading?.has(model.sheet.pieceId)
                      ? () => {
                          setMenu(undefined);
                          setError('');
                          setRevision({
                            model,
                            selected: 0,
                            version: 'incoming',
                            choices: new Map(),
                          });
                        }
                      : undefined
                  }
                  memberCount={groupMembers(model).length}
                  memberIds={
                    new Set(groupMembers(model).flatMap((m) => linkedIds(workspace, m.pieceId)))
                  }
                  groupEditor={
                    <GroupEditor
                      model={model}
                      onAssign={(name, ids) =>
                        run(() => {
                          onChange(assignSizeGroup(model, name, ids));
                          setMenu(undefined);
                        })
                      }
                      onDetach={() =>
                        run(() => {
                          onChange(detachSizeGroup(model));
                          setMenu(undefined);
                          setShown(null);
                          setRestore(undefined);
                        })
                      }
                    />
                  }
                  onBreak={(right) =>
                    run(() => onChange(changeSizeGroup(model, { action: 'break', size: right })))
                  }
                  key={JSON.stringify([
                    base,
                    sizes,
                    sheet.group,
                    !!sheet.constant,
                    sheet.heightGrid?.heights,
                  ])}
                  onRebase={(size) =>
                    run(() => {
                      const next = changeSizeGroup(model, { action: 'base', size });
                      onChange(next);
                      setMenu(undefined);
                      setStack(undefined);
                      setRestore(undefined);
                      setSize(size);
                      setPinned(undefined);
                      setInspect(undefined);
                      setScope('only');
                    })
                  }
                  paired={!!pair}
                  onSizeChange={(s, replacement) =>
                    run(() => {
                      const next = changeSizeGroup(model, {
                        action: replacement ? 'rename' : 'remove',
                        size: s,
                        next: replacement,
                      });
                      onChange(next);
                      setMenu(undefined);
                      setRestore(undefined);
                      if (active === s) setSize(replacement ?? base);
                      if (replacement && styles.has(s))
                        setStyles(new Map(styles).set(replacement, styles.get(s)!));
                      if (replacement && shown?.includes(s))
                        setShown([...new Set([...shown, replacement])]);
                    })
                  }
                  canEdit={edit && !busy}
                  canRestore={!!restore}
                  onPreset={(preset) => {
                    if (preset) {
                      if (!restore) setRestore({ active, visible });
                      setShown(gradePreset(series, active, preset));
                    } else if (restore) {
                      setSize(restore.active);
                      setShown(restore.visible);
                      setRestore(undefined);
                    }
                  }}
                  onStyle={(s, patch) =>
                    setStyles(new Map(styles).set(s, { ...styles.get(s), ...patch }))
                  }
                  onShow={(s, v) => run(() => setShown(changeVisible({ active, visible }, s, v)))}
                  onLock={(s) =>
                    run(() =>
                      onChange(
                        saveGradeSheet(workspace, {
                          ...sheet,
                          locked: locked.includes(s)
                            ? locked.filter((x) => x !== s)
                            : [...locked, s],
                        }),
                      ),
                    )
                  }
                  onSeries={(order, method, fill) =>
                    run(() => {
                      const next = changeSizeGroup(model, {
                        action: 'order',
                        sizes: order,
                        method,
                        fill,
                      });
                      onChange(next);
                      setMenu(undefined);
                      setShown(null);
                      setSize(
                        method === 'gap'
                          ? active
                          : fill || order.find((s) => !sizes.includes(s)) || active,
                      );
                    })
                  }
                />
              )}
              {menu === 'stack' && (
                <StackMenu
                  selected={stackAnchor}
                  second={stackGuide}
                  onPoint={chooseAnchor}
                  onGuide={setStackGuide}
                  onStack={applyStack}
                  onPick={(mode) => {
                    setAlign(mode);
                    setMenu(undefined);
                    setError('');
                  }}
                />
              )}
              {menu === 'pieces' && (
                <PieceLinks
                  key={sheet.pieceId}
                  model={model}
                  display={artworkFixture}
                  point={selected}
                  size={active}
                  enabled={edit && !busy && !stack && layers.points === 'pick' && !pan}
                  onBack={() => setMenu('layers')}
                  onPiece={onPiece}
                  onPair={(id, closeMenu) => {
                    setPartner(id);
                    setIsolation('pair');
                    if (closeMenu) {
                      setMenu(undefined);
                      if (!selected) setLens(false);
                    }
                    if (closeMenu && onFacingPartner) {
                      if (facingPartner === id) onFit();
                    } else onFit([sheet.pieceId, id]);
                  }}
                  onPreview={(preview) => {
                    setDraft(preview);
                    setMenu(undefined);
                    setPending(true);
                    setError('');
                  }}
                />
              )}
              {menu === 'allowance' && (
                <AllowanceEditor
                  onPick={setAllowancePick}
                  key={active}
                  artwork={artwork}
                  model={model}
                  physicalArtwork={rawArtwork.get(sheet.projectSize ?? sheet.base)}
                  onSize={chooseSize}
                  active={active}
                  enabled={edit && !busy && !pan && !stack}
                  onBack={() => setMenu('layers')}
                  onPreview={(preview) => {
                    setAllowanceFocus(undefined);
                    setShowBefore(true);
                    setDraft(preview);
                    setMenu(undefined);
                    setPending(true);
                    setError('');
                  }}
                />
              )}
              {menu === 'fusing' && (
                <FusingEditor
                  key={active}
                  model={model}
                  fixture={artworkFixture}
                  scene={scene}
                  artwork={artwork}
                  active={active}
                  enabled={edit && !busy && !pan}
                  onBack={() => setMenu('layers')}
                  onPreview={(preview) => {
                    setDraft(preview);
                    setMenu(undefined);
                    setPending(true);
                    setError('');
                  }}
                />
              )}
              {menu === 'layers' && (
                <LayerMenu
                  onAllowance={() => setMenu('allowance')}
                  onFusing={() => setMenu('fusing')}
                  onPieces={() => setMenu('pieces')}
                  pair={focusPartner ?? pair}
                  isolation={isolated}
                  onIsolate={(next) => {
                    if (facingPartner && next !== 'pair') onFit([sheet.pieceId]);
                    setIsolation(next);
                  }}
                  grid={grid}
                  onGrid={setGrid}
                  onChange={(next) => {
                    setLayers(next);
                    setPickedMark('');
                  }}
                  onPreset={(next) => {
                    setRestoreLayers(restoreLayers ?? layers);
                    setLayers(next);
                    setPickedMark('');
                  }}
                  restore={
                    restoreLayers
                      ? () => {
                          setLayers(restoreLayers);
                          setRestoreLayers(undefined);
                          setPickedMark('');
                        }
                      : undefined
                  }
                />
              )}
              {menu === 'move' && (
                <div className={strip}>
                  <ViewSwitch
                    label='Grading mode'
                    value={edit ? 'edit' : 'view'}
                    disabled={frozen || busy}
                    options={[
                      { value: 'view', label: 'VIEW' },
                      { value: 'edit', label: 'EDIT' },
                    ]}
                    onChange={(v) => {
                      cancel();
                      setEdit(v === 'edit');
                      setMenu(undefined);
                    }}
                  />
                </div>
              )}
              {menu === 'move' && (
                <div className={strip + ' grade-scope-controls'}>
                  <span>APPLY TO</span>
                  <ViewSwitch<GradeScope>
                    label='Apply to'
                    value={scope}
                    onChange={setScope}
                    options={[
                      { value: 'only', label: 'ONLY ' + active },
                      { value: 'outward', label: 'OUTWARD' },
                    ]}
                  />
                  <span>
                    {active === base
                      ? gridLabel(sheet, base)
                      : gradeTargets(series, active, scope)
                          .map((k) => gridLabel(sheet, k))
                          .join(' → ')}
                  </span>
                  <span>LOCAL AXES</span>
                  <ViewSwitch<'xy' | GradeAxis>
                    label='Movement axes'
                    value={axisLock}
                    onChange={setAxisLock}
                    options={(['xy', 'x', 'y'] as const).map((value) => ({
                      value,
                      label: value.toUpperCase(),
                    }))}
                  />
                  <span>NUDGE · mm</span>
                  <ViewSwitch
                    label='Arrow key step'
                    value={String(step)}
                    options={[0.1, 0.5, 1, 5].map((x) => ({ value: String(x), label: String(x) }))}
                    onChange={(v) => setStep(Number(v))}
                  />
                  <div className='grade-options'>
                    {(['left', 'up', 'down', 'right'] as const).map((d) => (
                      <Button
                        type='button'
                        size='xs'
                        key={d}
                        variant='secondary'
                        aria-label={'Move ' + d}
                        disabled={
                          !editable ||
                          (axisLock === 'x' && (d === 'up' || d === 'down')) ||
                          (axisLock === 'y' && (d === 'left' || d === 'right'))
                        }
                        onClick={() =>
                          move(
                            {
                              x: d === 'left' ? -step : d === 'right' ? step : 0,
                              y: d === 'up' ? step : d === 'down' ? -step : 0,
                            },
                            true,
                          )
                        }
                      >
                        <GradeIcon name={d} />
                      </Button>
                    ))}
                  </div>
                  <Button
                    type='button'
                    className='w-full'
                    size='xs'
                    variant='secondary'
                    onClick={() => setMenu('sizes')}
                  >
                    SIZES & LOCKS
                  </Button>
                  <span>SHAPE & MARKS</span>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={!editable || !!entry}
                    onClick={() => {
                      setMenu(undefined);
                      setError('');
                      setDirection({ model, side: 'after', kind: 'tangent', text: '' });
                    }}
                  >
                    DIRECTION
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={!editable || !!entry}
                    onClick={() =>
                      run(() => {
                        setCurve(openInfluence(model, selected, active));
                        setMenu(undefined);
                      })
                    }
                  >
                    CURVE
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={!editable || !!entry || axisLock !== 'xy'}
                    onClick={() =>
                      run(() => {
                        const preview = previewSmooth(model, selected, active, scope, stack);
                        setDraft(preview);
                        setPending(true);
                        setMenu(undefined);
                      })
                    }
                  >
                    SMOOTH JOIN
                  </Button>
                  {(graphic?.placement || sheet.prints?.some((p) => p.size === active)) && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={!allowMarks}
                      onClick={startGraphic}
                    >
                      GRAPHIC
                    </Button>
                  )}
                  {!!hardwareIds.length && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={!allowMarks}
                      onClick={() => startHardware(hardwareIds[0])}
                    >
                      FASTENERS
                    </Button>
                  )}
                  {!!(existingMark || firstFree) && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={!allowMarks}
                      onClick={() =>
                        existingMark
                          ? startMark(existingMark.kind, existingMark.from.index)
                          : firstFree && startMark(firstFree.kind, firstFree.index)
                      }
                    >
                      MARKS
                    </Button>
                  )}
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    onClick={() => setMenu('point')}
                  >
                    POINT & COPY
                  </Button>
                </div>
              )}
              {menu === 'point' && (
                <div className={strip + ' grade-point-controls'}>
                  <span>
                    RULE · {active} / {selected}
                  </span>
                  <ViewSwitch<'xy' | GradeAxis>
                    label='Rule axes'
                    value={axisLock}
                    options={(['xy', 'x', 'y'] as const).map((value) => ({
                      value,
                      label: value.toUpperCase(),
                    }))}
                    onChange={setAxisLock}
                  />
                  <Select
                    native
                    className='max-w-32'
                    value={copyFrom === selected ? '' : copyFrom}
                    aria-label='Copy rule from point'
                    onChange={(e) => setCopyFrom(e.target.value)}
                  >
                    <option value=''>FROM POINT</option>
                    {scene.points
                      .filter((id) => id !== selected)
                      .map((id) => (
                        <option key={id}>{id}</option>
                      ))}
                  </Select>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={!editable || !copyFrom || copyFrom === selected}
                    onClick={() => pointAction('copy')}
                  >
                    COPY {axisLock.toUpperCase()}
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={!editable}
                    onClick={() => pointAction('invert')}
                  >
                    INVERT {axisLock.toUpperCase()}
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={
                      !editable ||
                      scope !== 'outward' ||
                      gradeTargets(series, active, scope).length < 2
                    }
                    onClick={() => pointAction('repeat')}
                  >
                    REPEAT STEP
                  </Button>
                  <span>POINT BINDINGS</span>
                  {selected && active !== base && sourceLinks?.some((l) => l.size === active) && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={
                        !!stack || busy || locked.includes(active) || layers.points !== 'pick'
                      }
                      onClick={() => {
                        setMenu(undefined);
                        setRelease('match');
                      }}
                    >
                      UNMATCH {active}
                    </Button>
                  )}
                  {selected && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={!!stack || busy || layers.points !== 'pick'}
                      onClick={() => {
                        setMenu(undefined);
                        setRelease('all');
                      }}
                    >
                      REMOVE POINT
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        {!previewPieces && (
          <div className='grade-corners'>
            {!rules && !keypadOpen && sizes.length > 1 && (
              <div className={strip + ' grade-sizebar bg-bgColor border border-hairline'}>
                {lane!.keys.filter(Boolean).map((s) => {
                  const follow = drawingSwitch(s);
                  return (
                    <Button
                      type='button'
                      size='xs'
                      key={s}
                      disabled={
                        (frozen && !follow && !(browsingId && s === active)) || !scene.rows.has(s)
                      }
                      variant='surface'
                      aria-pressed={s === active}
                      onClick={follow ?? (() => chooseSize(s))}
                    >
                      <SizeSwatch color={display.color(s)} />
                      {gridLabel(sheet, s)}
                      {s === base ? ' •' : ''}
                    </Button>
                  );
                })}
              </div>
            )}
            <div className='grade-zoom'>
              <Button
                type='button'
                size='xs'
                variant='secondary'
                aria-label={
                  proposed?.data || walking ? 'FIT PAIR' : fitSelection ? 'FIT SELECTION' : 'FIT'
                }
                onClick={() => {
                  if (proposed?.data) {
                    setIsolation('all');
                    onFit([proposed.data.rule.a.pieceId, proposed.data.rule.b.pieceId]);
                  } else if (walking) {
                    const pieces = [...new Set(walking.runs.map((r) => r.pieceId))];
                    const other = pieces.find((id) => id !== sheet.pieceId);
                    if (pieces.includes(sheet.pieceId) && pieces.length === 2 && other) {
                      setPartner(other);
                      setIsolation('pair');
                    } else {
                      // A composite section can run entirely on other pieces.
                      setIsolation(other ? 'all' : 'piece');
                    }
                    onFit(pieces);
                  } else if (folded) fitPreview();
                  else if (draft?.others?.length) {
                    setIsolation('all');
                    onFit([...draft.pieces, ...draft.others.flatMap((o) => o.pieces)]);
                  } else if (batch?.across?.size) {
                    setBatch({ ...batch, inspect: true });
                  } else onFit();
                }}
              >
                <GradeIcon name='fit' />
                {proposed?.data || walking ? (
                  <span className='grade-fit-pair-label'>FIT PAIR</span>
                ) : fitSelection ? (
                  'FIT SELECTION'
                ) : (
                  <GradeFitReadout scale={scale} bounds={bounds} />
                )}
              </Button>
            </div>
            <div className='grade-check max-w-[calc(100%-7rem)]'>
              {review.follow ? (
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  aria-label='Return to seam pair'
                  className='max-w-full'
                  disabled={frozen}
                  onClick={() => {
                    chooseSize(review.follow);
                    setLens(review.returnLens);
                    setReview({ ...review, open: true, follow: '' });
                    setCompare(true);
                    setRules(true);
                    setMenu(undefined);
                  }}
                >
                  <GradeIcon name='left' />
                  <strong>{gridLabel(sheet, review.follow)}</strong>
                  <span className='truncate'>
                    {walking && checks.seam
                      ? seamTitle(checks.seam)
                      : watched
                        ? checks.caption(watched)
                        : checks.seam
                          ? 'RECALCULATING…'
                          : 'NOT CHECKED'}
                  </span>
                </Button>
              ) : !menu && returnToSeam ? (
                returnToSeam
              ) : (
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  disabled={frozen}
                  onClick={() => {
                    setRules(true);
                    setCompare(true);
                    setMenu(undefined);
                    setReview({ ...review, open: true, follow: '', walk: '', location: undefined });
                  }}
                >
                  △ {checking ? checks.caption(checking) : 'SEAM PAIRS'}
                </Button>
              )}
            </div>
          </div>
        )}
        {lens && referenceLens ? (
          <GradeDisplayContext.Provider value={referenceLens}>
            <GradeLens
              coordinates={false}
              readings={readings}
              zoom={zoom}
              onZoom={setZoom}
              walkReading={
                <div className='grade-readout' data-grade-reference-drawing={physical}>
                  <strong>Source · {physical}</strong>
                  <span>
                    {focus?.status === 'invalid' ? 'Check rule' : 'No rule'} · {active}
                  </span>
                </div>
              }
            />
          </GradeDisplayContext.Provider>
        ) : (
          lens && (
            <GradeLens
              focusPoint={pointFocus}
              contactSide={review.location?.axis}
              walkReading={
                walkMove && !walking ? (
                  <WalkCutPreview
                    movement={walkMove}
                    edges={display.spans.map(({ side, mm }) => ({ label: edgeLabel(side), mm }))}
                  />
                ) : walking && walk && review.follow && !review.open ? (
                  <WalkReading
                    alternate={
                      alternate && nearContact && !frozen && !busy && !menu && !pan
                        ? {
                            back: alternate.back,
                            mm: alternate.distance,
                            visit: () => {
                              display.onPoint(alternate.point.id);
                              setReview({
                                ...review,
                                lensFocus: {
                                  ...alternate.point,
                                  contact: false,
                                  previous: alternate.back ? undefined : nearContact.id,
                                },
                              });
                            },
                          }
                        : undefined
                    }
                    resetStack={
                      canInsert && !frozen && (contactResult === 'held' || insertResult === 'held')
                        ? () => setStack(undefined)
                        : undefined
                    }
                    reason={typeof insertResult === 'string' ? insertResult : undefined}
                    insert={
                      createPoint && nearContact && !frozen
                        ? {
                            start: () =>
                              run(() =>
                                setInsertion({
                                  contact: nearContact,
                                  plan: createPoint(nextPointId(scene)),
                                }),
                              ),
                            preview: previewPoint && {
                              ...previewPoint.projection,
                              sizes: previewPoint.sizes.map((s) => gridLabel(sheet, s)),
                              mirror:
                                previewPoint.mirror &&
                                pieceTitle(artworkFixture, previewPoint.mirror),
                            },
                            cancel: () => setInsertion(undefined),
                            apply: () =>
                              run(() => {
                                if (!previewPoint) return;
                                onChange(previewPoint.next);
                                setPoint(previewPoint.id);
                                setPickedMark('');
                                setEdit(true);
                                setReview({
                                  ...review,
                                  lensFocus: {
                                    ...nearContact,
                                    id: previewPoint.id,
                                    contact: false,
                                  },
                                });
                                setInsertion(undefined);
                              }),
                          }
                        : undefined
                    }
                    unit={review.unit}
                    limit={checks.limit}
                    walk={walk}
                    sample={walking}
                    cutPoint={
                      nearContact && valid && !frozen && !busy && !menu && !pan
                        ? {
                            ...nearContact,
                            focused: pointFocus && nearContact.id === selected,
                            focus: (contact) => {
                              if (!contact) display.onPoint(nearContact.id);
                              setReview({
                                ...review,
                                lensFocus: {
                                  ...nearContact,
                                  contact,
                                  previous: alternate?.back
                                    ? review.lensFocus?.previous
                                    : undefined,
                                },
                              });
                            },
                          }
                        : undefined
                    }
                  />
                ) : undefined
              }
              hit={hits}
              coordinates={
                !pickingEdge &&
                !edgeRules &&
                !library &&
                !direction?.live &&
                !measurement &&
                (rules || quickXY)
              }
              readings={readings}
              zoom={zoom}
              onZoom={setZoom}
            />
          )
        )}
        {lens !== rules &&
          !keypadOpen &&
          !compare &&
          !frozen &&
          !review.open &&
          !(lens && walking) &&
          adjacent}
        {entry?.touch && (
          <GradeKeypad
            text={entry.text}
            label={[
              selected,
              gridLabel(sheet, gradeReference(series, entry.size, entry.mode)) +
                ' → ' +
                gridLabel(sheet, entry.size),
              entry.axis.toUpperCase(),
              scope.toUpperCase(),
            ].join(' · ')}
            group={
              !!draft?.others?.length ||
              !!draft?.dependencies?.locals.length ||
              gradeTargets(series, entry.size, scope).length > 1 ||
              !!sourceRule(gradeTargets(series, entry.size, scope)) ||
              !!workspace.symmetryLinks?.some((p) => p.a === pieceId || p.b === pieceId)
            }
            onEdit={(text) => input({ ...entry, text }, false)}
            onApply={() => input(entry, true)}
            onNavigate={(step) => finishCell(entry, step)}
            onCancel={cancel}
          />
        )}
        {direction?.pad !== undefined && directedPad && (
          <GradeKeypad
            label={
              (inside?.name ?? rulerOrigin?.name ?? selected) +
              ' · ' +
              active +
              ' · ' +
              (direction.locate
                ? inside
                  ? inside.sides[direction.side === 'before' ? 0 : 1]
                  : direction.stitching
                    ? 'STITCHING'
                    : 'ALONG CUT'
                : direction.kind === 'parallel'
                  ? 'MOVE EDGE'
                  : direction.kind.toUpperCase())
            }
            text={directedPad.value}
            tools={direction.locate && !location?.match && location?.note}
            signControl={directedPad.control}
            confirm='DONE'
            unit={direction.kind === 'rotate' ? '°' : 'mm'}
            group={false}
            disabled={!gradeNumber(direction.pad) || (direction.locate && !location?.match)}
            onEdit={directedPad.change}
            onCancel={() => changeDirection({ ...direction, pad: undefined })}
            onApply={() =>
              changeDirection({ ...direction, text: direction.pad ?? '', pad: undefined })
            }
          />
        )}
        {curve?.keypad && <InfluenceKeypad entry={curve} guide={reach?.data} onEdit={setCurve} />}
        {rules && hardware && <HardwareReview entry={hardware} preview={proposed?.data} />}
        {rules && print && <GraphicReview entry={print} rows={graphics?.rows} />}
        {revision && (
          <div
            className='grade-matrix flex min-h-0 min-w-0 flex-col overflow-y-auto overscroll-contain bg-bgColor text-control'
            data-grade-revision=''
          >
            <SupplierRuleReview session={revision} update={setRevision} />
          </div>
        )}
        {matching && matching === registration && (
          <MatchDialog edit={matching} close={() => setMatching(undefined)} onSave={onChange} />
        )}
        {!revision && !hardware && !print && review.open && !menu && !keypadOpen && (
          <GradeSeamReview
            artwork={checks.piece === pieceId ? artwork : undefined}
            openHeights={
              edit && !busy && !editing && checks.piece === pieceId && sheet.heightGrid
                ? (target) => {
                    const grid = sheet.heightGrid;
                    const seam = checks.seam;
                    if (!grid || !seam) return;
                    const cell = gridPosition(grid, checkSize);
                    transfer.current = {
                      ...target,
                      origin: {
                        piece: sheet.pieceId,
                        size: checkSize,
                        title: seamTitle(seam),
                        sizeLabel: gridLabel(sheet, checkSize),
                        dimension,
                        point: selected,
                        stack,
                        shown,
                        review: { ...review, seam: seam.id },
                        position: reviewPosition.current,
                      },
                      heights: {
                        primary: grid.primary,
                        heights: grid.heights,
                        size: cell.size,
                        height: cell.height,
                        code: cell.key,
                      },
                    };
                    onPiece(target.piece);
                  }
                : undefined
            }
            book={{
              owner: artworkFixture,
              poms: measurements,
              spec: measurementSpec,
              series: scene.series,
            }}
            beginOffset={
              draft || entry || busy || checking?.localStitching ? undefined : beginOffset
            }
            onOffset={setOffsetOpen}
            navigation={
              <div className='seam-nav'>
                <div className='flex items-center gap-1'>
                  <strong>{pieceTitle(artworkFixture, checks.piece || sheet.pieceId)}</strong>
                  {([-1, 1] as const).map((d) => (
                    <Button
                      key={d}
                      type='button'
                      size='sm'
                      variant='surface'
                      aria-label={d < 0 ? 'Undo grading' : 'Redo grading'}
                      disabled={frozen || !(d < 0 ? canUndo : canRedo)}
                      onClick={() => onHistory(d)}
                    >
                      <GradeIcon name={d < 0 ? 'undo' : 'redo'} />
                    </Button>
                  ))}
                </div>
                {deskTabs}
                {walk ? (
                  <b>Size {gridLabel(context.model?.sheet ?? sheet, checkSize)}</b>
                ) : (
                  <span className='text-labelColor'>Seam check</span>
                )}
              </div>
            }
            pathMismatch={matchReview?.issue}
            match={
              registration && { saved: !!registration.saved, open: () => setMatching(registration) }
            }
            walk={review.open ? walk : undefined}
            walkProgress={walkProgress}
            data={checks}
            state={review}
            active={checkSize}
            disabled={frozen}
            position={reviewPosition}
            onChange={setReview}
            onSelect={inspecting ? (size) => setInspection({ ...inspecting, size }) : chooseSize}
            onBack={closeInspection}
            onMeasurements={() => {
              if (inspecting && inspecting.piece !== pieceId) {
                transfer.current = inspecting;
                onPiece(inspecting.piece);
                return;
              }
              if (inspecting) chooseSize(checkSize);
              setMeasureRange(true);
              setMenu('measurements');
            }}
            onLens={() => {
              const next = {
                ...review,
                open: false,
                follow: checkSize,
                lensFocus: undefined,
                seam: checks.seam?.id ?? '',
                returnLens: lens,
              };
              if (inspecting && inspecting.piece !== pieceId) {
                transfer.current = { ...inspecting, lens: next };
                onPiece(inspecting.piece);
                return;
              }
              if (inspecting) chooseSize(checkSize);
              setInspection(undefined);
              setReview(next);
              setCompare(false);
              setLens(true);
              setMenu(undefined);
            }}
          />
        )}
        {library && (
          <RuleLibrary
            model={model}
            point={selected}
            edit={libraryWrite}
            visible={visible}
            stack={stack}
            run={run}
            review={ruleReview}
            onReview={(next) => {
              const preview = next?.plan.preview;
              setRawDraft(
                preview?.model === model
                  ? preview
                  : preview?.others?.find((e) => e.model === model),
              );
              setRuleReview(next);
            }}
            save={(next) => {
              onChange(next);
              cancel();
              restoreCell();
            }}
          />
        )}
        {showMatrix &&
          !library &&
          !revision &&
          !hardware &&
          !print &&
          !review.open &&
          !keypadOpen &&
          (edgeRules && edgeSide ? (
            <EdgeRules
              rows={edgeRules}
              active={active}
              base={gridLabel(sheet, base)}
              side={edgeSide}
              labels={{ before: edgeLabel('before'), after: edgeLabel('after') }}
              mode={mode}
              disabled={frozen || busy}
              onSide={(s) => {
                setEdgeSide(s);
                setPinned({ side: s, size: active });
              }}
              onMode={setMode}
              onSize={chooseSize}
              onPoints={() => {
                setEdgeSide(undefined);
                setPinned(undefined);
              }}
              edit={
                active !== base &&
                !locked.includes(active) &&
                !sheet.constant &&
                !pan &&
                layers.points === 'pick' &&
                layers.cut === 'pick' &&
                edgeRules.some((r) => r.key === active && r.cut && !r.issue)
                  ? () =>
                      run(() => {
                        setEdit(true);
                        setRules(false);
                        setScope('only');
                        openLength(edgeSide);
                      })
                  : undefined
              }
            />
          ) : (
            <GradeMatrix
              resetAnchor={
                edit &&
                stackProtects(stack, selected) &&
                !busy &&
                !entry &&
                !frozen &&
                !batch &&
                !compare
                  ? () => applyStack()
                  : undefined
              }
              ruleName={
                assignedRule &&
                assignedRule.rule.name +
                  ' v' +
                  assignedRule.target.version +
                  (assignedRule.target.mode === 'copy'
                    ? ' · COPY'
                    : assignedRule.rule.versions.length > assignedRule.target.version
                      ? ' ↑'
                      : '')
              }
              onLibrary={() => {
                if (!entry && !frozen) {
                  setMenu(undefined);
                  setError('');
                  setLibrary(model);
                }
              }}
              allowanceMode={allowanceMode}
              onAllowance={() => setMenu('allowance')}
              onFacing={() => setMenu('pieces')}
              selecting={!!batch}
              beforeBatch={pending && batch ? pointValues(model, selected) : undefined}
              selectionTools={
                batch ? (
                  <>
                    <span>{batch.mode === 'base' ? 'FROM ' + base : 'STEP'}</span>
                    {!pending && batch.operation !== 'paste' && (
                      <ViewSwitch
                        label='Cell selection'
                        value={batch.pick}
                        options={[
                          { value: 'range', label: 'RANGE' },
                          { value: 'add', label: 'ADD' },
                        ]}
                        onChange={(pick) =>
                          updateBatch({ ...batch, pick, extend: false, handle: undefined })
                        }
                      />
                    )}
                    {batch.operation === 'paste' && 'PASTE'}
                    {!pending &&
                      batch.pick === 'range' &&
                      batch.operation !== 'paste' &&
                      batch.cells.length > 0 &&
                      (['first', 'last'] as const).map((handle) => (
                        <Button
                          type='button'
                          key={handle}
                          size='xs'
                          variant={batch.handle === handle ? 'main' : 'secondary'}
                          aria-pressed={batch.handle === handle}
                          aria-label={'Adjust ' + handle + ' cell'}
                          onClick={() =>
                            updateBatch({
                              ...batch,
                              handle: batch.handle === handle ? undefined : handle,
                            })
                          }
                        >
                          {handle.toUpperCase()}
                        </Button>
                      ))}
                  </>
                ) : null
              }
              onPairs={() => {
                setReview({ ...review, open: true, follow: '', walk: '', location: undefined });
                setMenu(undefined);
              }}
              mode={mode}
              expanded={expanded && !batch}
              onExpand={setExpanded}
              lengths={compare}
              onLengths={(show) => {
                setCompare(show);
                if (!show) restoreCell();
              }}
              onMode={setMode}
              readings={readings}
              field={field}
              onHover={setHover}
              pin={pinned}
              onPin={setPinned}
              onInspect={setInspect}
              disabled={frozen}
            />
          ))}
        <div className='grade-footer min-w-0 border-t border-hairline bg-bgColor'>
          {edit && !frozen && repairs.length > 0 && (
            <div className={strip}>
              {repairs.map(({ size: s, id }) => (
                <Button
                  type='button'
                  key={JSON.stringify([s, id])}
                  size='xs'
                  variant='secondary'
                  disabled={
                    busy || locked.includes(s) || layers.cut !== 'pick' || layers.points !== 'pick'
                  }
                  onClick={() => {
                    chooseSize(s);
                    setMenu(undefined);
                    setRepair(id);
                    setBind(s);
                  }}
                >
                  MATCH {id} · {s}
                </Button>
              ))}
            </div>
          )}
          {fusing?.errors.has(active) && (
            <div className='px-2 text-error' role='alert'>
              Fusing · {active} · {fusing.errors.get(active)}
            </div>
          )}
          {(error ||
            drawingReview?.error ||
            reach?.error ||
            markError ||
            skipped.length > 0 ||
            model.stale.size > 0) && (
            <div className='px-2 text-error' role='alert'>
              {error ||
                drawingReview?.error ||
                reach?.error ||
                markError ||
                (skipped.length
                  ? 'Outside Stack: ' + skipped.join(', ')
                  : 'Review bindings: ' + [...model.stale].join(', '))}
            </div>
          )}
          {library ? (
            <div className={strip}>
              <span className='min-w-0 flex-1 truncate'>
                {rulePreview
                  ? ruleNames
                  : pieceTitle(artworkFixture, sheet.pieceId) + ' · ' + selected}
                {!libraryWrite ? ' · VIEW' : ruleReview ? ' · PREVIEW' : ''}
              </span>
              <Button
                size='xs'
                type='button'
                variant='secondary'
                onClick={() => {
                  cancel();
                  restoreCell();
                }}
              >
                {ruleReview ? 'CANCEL' : 'CLOSE'}
              </Button>
              {ruleReview && (
                <Button
                  size='xs'
                  type='button'
                  disabled={!libraryWrite}
                  onClick={() =>
                    run(() => {
                      onChange(applyRule(workspace, ruleReview.plan));
                      cancel();
                      restoreCell();
                    })
                  }
                >
                  APPLY RULE
                </Button>
              )}
            </div>
          ) : revision ? (
            <RevisionActions
              session={revision}
              update={setRevision}
              run={run}
              cancel={cancel}
              busy={busy}
              apply={() => {
                if (!revision.review || !revision.confirm) return;
                onChange(applyRevision(workspace, revision.review, revision.choices));
                cancel();
              }}
            />
          ) : keypadOpen ? null : pending && draft ? (
            <div
              ref={pointConfirmation}
              tabIndex={-1}
              className='flex items-center gap-1 px-2 py-1'
              data-fitting={!!fitting}
            >
              <span
                className={
                  'min-w-0 flex-1 overflow-auto break-words ' +
                  (fitting ? 'max-h-[32dvh]' : 'max-h-20')
                }
              >
                {fitting && <MeasurementResult plan={fitting} />}
                {draft.facingNote && (
                  <span className='block' data-grade-facing-note=''>
                    {draft.facingNote}
                  </span>
                )}
                {draft.dependencies?.note && (
                  <span className='block'>{draft.dependencies.note}</span>
                )}
                {draft.dependencies?.locals.map((d) => (
                  <span className='block' key={JSON.stringify(d)}>
                    LOCAL EXCEPTION · {d.pieceId} / {d.point} / {d.size}
                  </span>
                ))}
                {draft.fusingNote && (
                  <span className='block' data-grade-fusing-note=''>
                    {draft.fusingNote}
                  </span>
                )}
                {draft.allowancePreview && (
                  <AllowanceSummary
                    change={draft.allowancePreview}
                    sizeLabel={gridLabel(sheet, draft.allowancePreview.size)}
                    showBefore={showBefore}
                    inspect={setAllowanceFocus}
                    toggle={() => setShowBefore((value) => !value)}
                  />
                )}
                {pointReview}
                {!!drawingReview?.changes.length && !drawingReview.error && (
                  <span
                    data-grade-linked-review=''
                    className='flex flex-wrap gap-x-4 text-highlightColor'
                  >
                    {Array.from(new Set(drawingReview.changes.map((c) => c.pieceId))).map((id) => {
                      const changes = drawingReview.changes.filter((c) => c.pieceId === id);
                      const single = changes.length === 1 && changes[0].after.length === 1;
                      return (
                        <span key={id}>
                          {id !== sheet.pieceId && pieceTitle(artworkFixture, id) + ' · '}
                          {single
                            ? 'Linked point moves ' + millimetres(changes[0].distance)
                            : changes.length === 1
                              ? 'Linked line moves'
                              : changes.length + ' linked marks move'}
                        </span>
                      );
                    })}
                  </span>
                )}
                {!groupedReview &&
                  !pointReview &&
                  !fitting &&
                  !draft.allowancePreview &&
                  !draft.facingNote &&
                  !draft.fusingNote &&
                  (display.batchPoints?.join(' + ') ?? selected) + ' · '}
                {draft.smoothing &&
                  'SMOOTH JOIN · ' +
                    [...draft.smoothing]
                      .map(
                        ([key, v]) =>
                          key +
                          ' ' +
                          v.degrees.toFixed(2) +
                          '° → 0° · max ' +
                          v.max.toFixed(3) +
                          ' mm',
                      )
                      .join(' / ') +
                    ' · '}
                {direction &&
                  direction.kind.toUpperCase() +
                    ' ' +
                    (direction.live &&
                    (direction.kind === 'parallel' || direction.kind === 'normal')
                      ? direction.text.replace(/^[+−-]/, '')
                      : direction.text) +
                    (direction.kind === 'rotate' ? '°' : ' mm') +
                    ' · ' +
                    guide?.data?.source +
                    ' · '}
                {batch?.operation === 'copy point' &&
                  'FROM ' +
                    pieceTitle(artworkFixture, batch.sourcePiece ?? sheet.pieceId) +
                    ' / ' +
                    batch.source +
                    (batch.reflect ? ' ACROSS ' + batch.reflect.toUpperCase() : '') +
                    ' · '}
                {groupedReview ? (
                  <GradeChanges
                    edit={draft}
                    names={draft.pieces.map((id) => pieceTitle(artworkFixture, id)).join(' + ')}
                    hidden={false}
                    visible={visible}
                    grouped
                  />
                ) : (
                  !pointReview &&
                  !fitting &&
                  !draft.allowancePreview &&
                  !draft.facingNote &&
                  !draft.fusingNote && (
                    <>
                      {draft.targets
                        .map((s) => gridLabel(sheet, s) + (visible.includes(s) ? '' : ' (hidden)'))
                        .join(', ')}{' '}
                      · {draft.pieces.map((id) => pieceTitle(artworkFixture, id)).join(' + ')}
                      {batch || direction
                        ? sheet.anchors
                            .filter((a) => (display.batchPoints ?? [selected]).includes(a.id))
                            .flatMap((a) => {
                              const ids = [
                                ...new Set(
                                  a.links
                                    .filter(
                                      (l) =>
                                        draft.affected?.get(l.size)?.includes(a.id) &&
                                        l.ruleId &&
                                        !l.exception,
                                    )
                                    .map((l) => l.ruleId),
                                ),
                              ];
                              if (!ids.length) return [];
                              const point =
                                display.batchPoints && display.batchPoints.length > 1
                                  ? a.id + ' · '
                                  : '';
                              return (
                                ' · ' +
                                point +
                                (ids.length > 1 ? 'Exceptions to rules ' : 'Exception to rule ') +
                                ids.join(', ')
                              );
                            })
                        : sourceRule(draft.targets) &&
                          ' · LOCAL OVERRIDE OF RULE ' + sourceRule(draft.targets)}
                    </>
                  )
                )}
                {draft.others?.map((edit) => (
                  <GradeChanges
                    key={edit.model.sheet.pieceId}
                    edit={edit}
                    names={edit.pieces.map((id) => pieceTitle(artworkFixture, id)).join(' + ')}
                    hidden={
                      !previewPieces &&
                      !fitting &&
                      isolated !== 'all' &&
                      !(isolated === 'pair' && (focusPartner ?? pair) === edit.model.sheet.pieceId)
                    }
                    visible={visible}
                    grouped={!!batch}
                  />
                ))}
              </span>
              {(batch || direction || fitting) && (
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  onClick={() => {
                    if (!direction?.live) setDraft(undefined);
                    setFitting(undefined);
                    setPending(false);
                    setError('');
                  }}
                >
                  BACK
                </Button>
              )}
              <Button type='button' size='xs' variant='secondary' onClick={cancel}>
                CANCEL
              </Button>
              <Button
                type='button'
                size='xs'
                disabled={busy || !!drawingReview?.error}
                onClick={() => run(() => apply(draft))}
              >
                APPLY
              </Button>
            </div>
          ) : print ? (
            <GraphicEditor
              entry={print}
              name={graphic?.fileName}
              preview={graphics?.draft ? graphics.rows.get(print.size) : undefined}
              lens={lens}
              toggle={() => setLens(!lens)}
              onEdit={(next) => {
                setPrint(next);
                setError('');
              }}
              cancel={cancel}
              apply={() =>
                run(() => {
                  if (!graphics?.draft) return;
                  onChange(saveGraphic(print, graphics.draft));
                  if (layers.graphics === 'off') setLayers({ ...layers, graphics: 'background' });
                  cancel();
                })
              }
              remove={() =>
                run(() => {
                  onChange(saveGraphic(print));
                  cancel();
                })
              }
            />
          ) : hardware ? (
            <HardwareEditor
              entry={hardware}
              fixture={artworkFixture}
              ids={hardwareIds}
              pairs={fasteners}
              preview={proposed?.data}
              lens={lens}
              toggle={() => setLens(!lens)}
              onPick={(id) => startHardware(id)}
              onEdit={(next) => {
                setError('');
                setHardware(next);
              }}
              apply={() =>
                run(() => {
                  if (!proposed?.data) return;
                  onChange(proposed.data.state);
                  if (layers.fasteners === 'off') setLayers({ ...layers, fasteners: 'background' });
                  cancel();
                })
              }
              cancel={cancel}
              remove={() =>
                run(() => {
                  onChange(removeHardware(hardware));
                  cancel();
                })
              }
            />
          ) : mark ? (
            <MarkEditor
              entry={mark}
              lens={lens}
              toggleLens={() => setLens(!lens)}
              scene={scene}
              artwork={rawArtwork}
              fixture={artworkFixture}
              selected={selected}
              preview={trial?.data}
              onEdit={(next) => {
                setError('');
                setMark(next);
              }}
              onCancel={cancel}
              onApply={() =>
                run(() => {
                  if (trial?.data) {
                    onChange(trial.data.state);
                    const id =
                      mark.kind === 'internal' && drawingId(marksFrom?.internal[mark.index]);
                    setPickedMark(id ? { id } : '');
                    if (layers[mark.kind] === 'off')
                      setLayers({ ...layers, [mark.kind]: 'background' });
                    cancel();
                  }
                })
              }
              onRemove={() =>
                run(() => {
                  onChange(markPreview(model, scene, rawArtwork, mark).state);
                  cancel();
                })
              }
            />
          ) : curve ? (
            <InfluenceEditor
              entry={curve}
              guide={reach?.data}
              onEdit={(next) => {
                setError('');
                setCurve(next);
              }}
              onCancel={cancel}
              onApply={() =>
                run(() => {
                  onChange(setInfluence(curve));
                  cancel();
                })
              }
            />
          ) : linkedPoint ? (
            <ReferenceEditor
              review={reference}
              lines={references}
              size={gridLabel(sheet, active)}
              issue={referenceReview?.error}
              onChoose={canRelink ? selectReference : undefined}
              onClose={cancel}
              onApply={
                canRelink && reference?.update
                  ? () =>
                      run(() => {
                        if (!reference.update) return;
                        onRelink(reference.update);
                        cancel();
                      })
                  : undefined
              }
            />
          ) : direction ? (
            <DirectionEditor
              entry={direction}
              inspectNotch={!!direction.movingNotch && !edit}
              onContour={editMeasuredLine}
              onPosition={
                canRelink && positionId && onPosition
                  ? () =>
                      run(() =>
                        onPosition(positionId, active, selected, {
                          ...contourView(),
                          drawingId: positionId,
                        }),
                      )
                  : undefined
              }
              onNotch={previewNotch}
              onEditNotch={
                canMoveNotch && measuredLine?.saved
                  ? () => openNotch(measuredLine.saved!)
                  : undefined
              }
              notchIssue={previewNotch ? measuredLine?.issue : undefined}
              origins={rulerOrigins}
              lines={internalLines}
              ready={!!draft}
              review={draft && needsReview(draft)}
              location={location}
              neighbors={lengths}
              points={scene.points}
              selected={selected}
              size={gridLabel(sheet, active)}
              scope={scope}
              source={guide?.data?.source ?? guide?.error}
              onEdit={changeDirection}
              onCancel={
                direction.returnRuler ? () => changeDirection(direction.returnRuler!) : cancel
              }
              onPreview={() =>
                run(() => {
                  if (direction.locate) {
                    const match = location?.match;
                    if (!location?.action || !match) return;
                    if (location.landmark && onLandmark) {
                      onLandmark(location.landmark);
                      if (layers.internal === 'off') setLayers({ ...layers, internal: 'pick' });
                      cancel();
                      return;
                    }
                    const id = match.existing ?? location.plan?.id;
                    if (!id) return;
                    if (location.plan) onChange(location.plan.next);
                    setPoint(id);
                    cancel();
                    return;
                  }
                  if (direction.live) {
                    if (!draft) return;
                    if (needsReview(draft)) setPending(true);
                    else apply(draft);
                    return;
                  }
                  const n = gradeNumber(direction.text);
                  if (n === undefined) throw new Error('Enter a signed distance or angle.');
                  setDraft(
                    previewDirection(
                      model,
                      selected,
                      active,
                      direction,
                      n,
                      scope,
                      artwork,
                      stack,
                      axisLock,
                    ),
                  );
                  setPending(true);
                })
              }
            />
          ) : batch ? (
            <BatchCommands
              selection={batch}
              target={pickerModel}
              distances={stations?.distances}
              reason={pickTarget?.reason}
              points={scene.points}
              onChange={updateBatch}
              onCancel={cancel}
              onPreview={() =>
                run(() => {
                  const preview = previewBatch(model, batch, stack, axisLock);
                  if (batch.inspect || batch.picker)
                    setBatch({ ...batch, inspect: false, picker: undefined });
                  setDraft(preview);
                  setPending(true);
                })
              }
            />
          ) : hits ? (
            <div className={strip}>
              <Button
                size='xs'
                type='button'
                variant='secondary'
                onClick={() => setHits(undefined)}
              >
                CANCEL
              </Button>
              <span>{hits.kind === 'sizes' ? 'Choose size' : 'Choose point'}</span>
              {hits.ids.map((id) => (
                <Button
                  size='xs'
                  key={id}
                  type='button'
                  onFocus={() => setHits({ ...hits, focus: id })}
                  onPointerEnter={() => setHits({ ...hits, focus: id })}
                  onPointerDown={() => setHits({ ...hits, focus: id })}
                  variant={id === hits.focus ? 'main' : 'secondary'}
                  onClick={() => {
                    setHits(undefined);
                    if (hits.kind === 'sizes') chooseSize(id);
                    else display.onPoint(id);
                  }}
                >
                  {hits.kind === 'sizes' ? gridLabel(sheet, id) : id}
                </Button>
              ))}
            </div>
          ) : align ? (
            <div className={strip}>
              <Button
                size='xs'
                type='button'
                variant='secondary'
                onClick={() => {
                  setAlign(undefined);
                  setError('');
                }}
              >
                CANCEL
              </Button>
              {align === 'anchor' ? (
                <span>Pick an anchor on the cut</span>
              ) : (
                <span>
                  From {stackAnchor} ·{' '}
                  {align === 'segment'
                    ? layers.cut === 'pick'
                      ? 'Pick a straight edge or its other end'
                      : 'Pick the other end of a straight segment'
                    : 'Pick a second point'}
                </span>
              )}
              {scene.points.length > 8 ? (
                <Select
                  native
                  className='w-28'
                  value=''
                  aria-label='Choose Stack point'
                  onChange={(e) => display.onPoint(e.target.value)}
                >
                  <option value='' disabled>
                    Point
                  </option>
                  {scene.points
                    .filter((id) => align === 'anchor' || id !== stackAnchor)
                    .map((id) => (
                      <option key={id}>{id}</option>
                    ))}
                </Select>
              ) : (
                scene.points
                  .filter((id) => id !== stackAnchor)
                  .map((id) => (
                    <Button
                      size='xs'
                      type='button'
                      key={id}
                      variant='secondary'
                      onClick={() => display.onPoint(id)}
                    >
                      {id}
                    </Button>
                  ))
              )}
            </div>
          ) : release ? (
            <div className={strip}>
              <span>
                {release === 'match'
                  ? 'Unmatch ' + selected + ' on ' + active
                  : 'Remove ' + selected + ' from all sizes'}{' '}
                · keep outlines
              </span>
              <Button
                size='xs'
                type='button'
                variant='secondary'
                onClick={() => {
                  setRelease(undefined);
                  setError('');
                }}
              >
                CANCEL
              </Button>
              <Button
                size='xs'
                type='button'
                disabled={busy}
                onClick={() =>
                  run(() => {
                    onChange(
                      saveGradeSheet(
                        workspace,
                        releaseGradePoint(
                          model,
                          selected,
                          release === 'match' ? active : undefined,
                        ),
                      ),
                    );
                    setRelease(undefined);
                    setPinned(undefined);
                  })
                }
              >
                CONFIRM
              </Button>
            </div>
          ) : bind ? (
            <div className={strip}>
              {bind === base && !repair && (
                <ViewSwitch
                  label='Point source'
                  value={onEdge ? 'edge' : 'vertex'}
                  options={[
                    { value: 'vertex', label: 'VERTEX' },
                    { value: 'edge', label: 'ON EDGE' },
                  ]}
                  onChange={(v) => {
                    setChoice(undefined);
                    setOnEdge(v === 'edge');
                    setError('');
                  }}
                />
              )}
              <Button type='button' size='xs' variant='secondary' onClick={endBinding}>
                CANCEL
              </Button>
              {onEdge ? (
                pick ? (
                  <>
                    <Button
                      type='button'
                      size='xs'
                      disabled={busy}
                      onClick={() =>
                        run(() => {
                          const id = nextPointId(scene);
                          onChange(insertGradePoint(model, id, pick.index, pick.t));
                          setPoint(id);
                          endBinding();
                        })
                      }
                    >
                      INSERT
                    </Button>
                    <span>
                      {base} · V{pick.index + 1} · {Math.round(pick.t * 1000) / 10}%
                    </span>
                  </>
                ) : (
                  'Pick a position on ' + base
                )
              ) : candidates.length ? (
                <>
                  {choice?.showXY ? 'X/Y' : 'From tap'} · {bind}
                  {candidates.map((i) => {
                    const p = scene.rows.get(bind)?.ring.outline[i];
                    return (
                      p && (
                        <Button
                          key={i}
                          type='button'
                          size='xs'
                          variant='secondary'
                          onClick={() => display.onBind([i])}
                        >
                          V{i + 1} ·{' '}
                          {choice?.showXY || !choice?.at
                            ? signed(p.x) + ', ' + signed(p.y)
                            : Math.hypot(p.x - choice.at.x, p.y - choice.at.y).toFixed(1) + ' mm'}
                        </Button>
                      )
                    );
                  })}
                  {choice?.at && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      aria-pressed={!!choice.showXY}
                      onClick={() => setChoice({ ...choice, showXY: !choice.showXY })}
                    >
                      X/Y
                    </Button>
                  )}
                </>
              ) : (
                <>
                  Pick a vertex on {bind}{' '}
                  {bind === base && !repair ? 'to add a point' : 'for ' + (repair ?? selected)}.
                  {stack ? ' Stack paused.' : ''}
                </>
              )}
            </div>
          ) : previewPoint ? (
            <div className={strip + ' gap-3'} role='status'>
              <strong>{pieceTitle(artworkFixture, sheet.pieceId)}</strong>
              <span className='text-labelColor'>Shape unchanged</span>
            </div>
          ) : sheet.constant ? (
            <div className={strip}>{sheet.group} · FIXED · ONE CUT FOR ALL SIZES</div>
          ) : (
            <div className={strip + ' grade-quick'}>
              {focus ? (
                <div className='flex items-center gap-2' data-grade-drawing-focus={focus.status}>
                  <Button
                    type='button'
                    size='xs'
                    variant='surface'
                    aria-label='Back to grade points'
                    onClick={() => setPickedMark('')}
                  >
                    <GradeIcon name='left' /> POINTS
                  </Button>
                  <strong className='max-w-[22vw] truncate' title={focus.name}>
                    {focus.name}
                  </strong>
                  {locked.includes(active) ? (
                    <span>Locked · {active}</span>
                  ) : focus.status === 'invalid' ? (
                    <span>Check rule · {active}</span>
                  ) : focus.status === 'source' && canRelink && onPosition ? (
                    <Button
                      type='button'
                      size='xs'
                      variant='surface'
                      className='grade-focus'
                      onClick={() =>
                        run(() =>
                          onPosition(focus.id, active, selected, {
                            ...contourView(),
                            drawingId: focus.id,
                          }),
                        )
                      }
                    >
                      POSITION · {active}
                    </Button>
                  ) : allowMarks ? (
                    <Button
                      type='button'
                      size='xs'
                      variant='surface'
                      className='grade-focus'
                      onClick={() => startMark('internal', focus.index, focus.status === 'missing')}
                    >
                      {focus.status === 'missing' ? 'ADD TO ' : 'EDIT · '}
                      {active}
                    </Button>
                  ) : (
                    <span>{active}</span>
                  )}
                </div>
              ) : (
                <>
                  <Button
                    type='button'
                    size='xs'
                    aria-label='Previous point'
                    variant='secondary'
                    disabled={!selected || incomplete}
                    onClick={() => setPoint(adjacentPoint(scene.points, selected, -1))}
                  >
                    <GradeIcon name='left' />
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    className='grade-focus'
                    aria-label={'Point ' + (selected || 'menu')}
                    variant='secondary'
                    disabled={incomplete}
                    onClick={() => toggle('point')}
                  >
                    <GradeIcon name='point' />
                    {(typeof pickedMark === 'string' && pickedMark) ||
                      (selected && display.walkCutPoint === selected ? 'Cut' : selected) ||
                      'POINTS'}{' '}
                    ▾
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    aria-label='Next point'
                    variant='secondary'
                    disabled={!selected || incomplete}
                    onClick={() => setPoint(adjacentPoint(scene.points, selected, 1))}
                  >
                    <GradeIcon name='right' />
                  </Button>
                  {incomplete && (
                    <Button type='button' size='xs' variant='secondary' onClick={cancel}>
                      CANCEL
                    </Button>
                  )}
                  {edit && active !== base && selected && !readings.values.has(active) && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={
                        !!stack ||
                        busy ||
                        locked.includes(active) ||
                        layers.points !== 'pick' ||
                        layers.cut !== 'pick'
                      }
                      onClick={() => setBind(active)}
                    >
                      MATCH {active}
                    </Button>
                  )}
                  {!rules && edit && !selected && !!lineOptions.length && !incomplete && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      onClick={() =>
                        changeDirection({
                          model,
                          locate: true,
                          kind: 'tangent',
                          side: 'before',
                          text: '',
                          internal: { index: lineOptions[0].index },
                        })
                      }
                    >
                      MEASURE LINE
                    </Button>
                  )}
                  {!rules && edit && selected && !incomplete && (
                    <AdjustMenu
                      movable={editable}
                      internal={!!lineOptions.length}
                      matched={!!valid && readings.values.has(active)}
                      quick={quickXY}
                      onChoose={(choice) =>
                        run(() => {
                          setMenu(undefined);
                          if (choice === 'quick') {
                            setQuickXY(!quickXY);
                            return;
                          }
                          if (choice === 'length') {
                            openLength(pinned?.size === active ? pinned.side : undefined);
                            return;
                          }
                          if (choice === 'curve') {
                            setCurve(openInfluence(model, selected, active));
                            return;
                          }
                          let side: 'before' | 'after' = 'after';
                          if (choice === 'parallel') {
                            try {
                              localDirection(
                                model,
                                selected,
                                active,
                                { kind: 'parallel', side },
                                artwork,
                              );
                            } catch {
                              side = 'before';
                            }
                          }
                          const line =
                            choice === 'along' && !readings.values.has(active)
                              ? lineOptions[0]
                              : undefined;
                          setDirection({
                            model,
                            side: line ? 'before' : side,
                            internal: line && { index: line.index },
                            kind:
                              choice === 'along' ? 'tangent' : (choice as DirectionEntry['kind']),
                            locate: choice === 'along',
                            live: true,
                            text: '',
                          });
                        })
                      }
                    />
                  )}
                  {!rules &&
                    selected &&
                    edit &&
                    quickXY &&
                    (['x', 'y'] as const).map((a) => (
                      <label key={a} className='flex w-24 items-center gap-1'>
                        {footerMode === 'step' ? 'Δ' : ''}
                        {a.toUpperCase()}
                        {field(active, a, footerMode)}
                      </label>
                    ))}
                  {(rules || !quickXY) && lengths && (
                    <div className='grade-adjacent flex items-center gap-1'>
                      {(['before', 'after'] as const).map((side) => (
                        <Button
                          type='button'
                          size='xs'
                          variant='secondary'
                          key={side}
                          aria-pressed={pinned?.side === side && pinned.size === active}
                          {...lengthInfo(side)}
                          onClick={() => inspectLength(side)}
                        >
                          <span className='text-labelColor'>{edgeLabel(side)}</span>{' '}
                          <b>{lengths[side].mm.toFixed(1)}</b>
                        </Button>
                      ))}
                      <span className='grade-mm'>mm</span>
                    </div>
                  )}
                </>
              )}
              <Button
                type='button'
                size='xs'
                className='ml-auto grade-scope'
                variant='surface'
                aria-label={
                  edit
                    ? (scope === 'only' ? 'ONLY ' + active : 'OUTWARD') +
                      ' · ' +
                      axisLock.toUpperCase()
                    : 'Grading mode'
                }
                disabled={incomplete}
                onClick={() => {
                  if (!edit && !rules) {
                    setEdit(true);
                    setMenu(undefined);
                  } else toggle('move');
                }}
              >
                {!edit
                  ? rules
                    ? 'VIEW'
                    : 'EDIT'
                  : scope === 'only'
                    ? gridLabel(sheet, active) + ' ONLY'
                    : 'OUTWARD'}
                {edit && axisLock !== 'xy' ? ' · ' + axisLock.toUpperCase() : ''}
                {edit || rules ? ' ▾' : ''}
              </Button>
              <div
                className='grade-toggles'
                onMouseDown={(event) => {
                  if (event.button === 0 && cell.current === document.activeElement)
                    event.preventDefault();
                }}
              >
                <Button
                  type='button'
                  size='xs'
                  variant='surface'
                  aria-pressed={lens}
                  onClick={() => setLens(!lens)}
                >
                  <GradeIcon name='lens' />
                  LENS
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant='surface'
                  aria-pressed={rules}
                  onClick={() => {
                    const input = cell.current;
                    const label = input?.getAttribute('aria-label');
                    if (entry && input && label && input === document.activeElement) {
                      movingCell.current = {
                        label,
                        start: input.selectionStart,
                        end: input.selectionEnd,
                        direction: input.selectionDirection,
                      };
                    }
                    setQuickXY(rules && !!entry);
                    if (!rules && !edit && !compare && !editing)
                      setEdgeSide(pinned?.side ?? 'before');
                    setRules(!rules);
                    if (!rules && entry) setMode(entry.mode);
                    if (!movingCell.current) restoreCell(rules ? footerMode : entry?.mode ?? mode);
                  }}
                >
                  <GradeIcon name='table' />
                  RULES
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </GradeDisplayContext.Provider>
  );
}

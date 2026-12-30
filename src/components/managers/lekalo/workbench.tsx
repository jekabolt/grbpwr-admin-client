import { FlatDrawingIssue } from './loose-pattern';
import { FlatPreview } from './flat-preview';
import { NativeReview } from './native-review';
import { archiveOutlineChanges } from './archive-outlines';
import { openingWarning, checkChangedPieces } from './studio-check';
import { downloadFile } from 'lib/pattern-export/download';
import { ArchiveOutlines, previewOnly, type ArchivePreview } from './archive-preview';
import { reuseSeams } from './reuse-seams';
import { importReview } from './import-review';
import { ZodError } from 'zod';
import { reverseGrade } from './contour-storage';
import { v4 as uuidv4 } from 'uuid';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { wsLocal } from 'lib/workspace/storage';
import { useSnackBarStore } from 'lib/stores/store';
import {
  FinishNumberSetting,
  FinishSettingsDialog,
  useFinishFieldValidation,
} from './finish-number-setting';
import { CameraActions, SheetTouchActions } from './touch-actions';
import { useCadKeyboardHints } from './use-cad-keyboard-hints';
import { ToolHelp, FinishToolPicker, FinishToolMenuAction, FinishToolHint } from './finish-tool-picker';
import { finishMaterialLabel, type FinishMaterial } from './finish-material';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ElementType,
  type ReactNode,
} from 'react';
import {
  GenericPopover,
  ConfirmationModal,
  Button,
  buttonVariants,
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
  CursorArrowIcon,
  DimensionsIcon,
  DotsHorizontalIcon,
  EnterFullScreenIcon,
  ResetIcon,
  Input,
  Pencil1Icon,
  Row,
  RulerSquareIcon,
  Select,
  Text,
  ToggleSwitch,
  Tooltip,
  TooltipProvider,
  TrashIcon,
} from 'ui';
import { BezierCurveIcon } from 'components/managers/lekalo/vendor/ui/icons/bezier-curve';

import type {
  common_BodyMeasurementName,
  common_Model,
  PatternProject,
} from 'api/proto-http/admin';
import { adminService } from 'api/api';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { ROUTES } from 'constants/routes';
import { fetchMediaBlob } from 'lib/features/media-blob';
import type { ModelDisplayedTriangleBodyOwnedInputV1 } from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import {
  SAVED_GENERIC_OBSERVED_SOURCE_GEOMETRY_CONVENTION_V1,
  SAVED_GENERIC_OBSERVED_SOURCE_GEOMETRY_V1,
  type SavedGenericObservedSourceGeometryV1,
} from 'components/managers/lekalo/vendor/components/cloth-simulation-spike/saved-generic-observed-source-geometry-v1';
import {
  PATTERN_IMPORT_DXF_PHASE_E_CAD_OPERATION_NAVIGATION_V1,
  type PatternImportDxfPhaseECadOperationNavigationV1,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-operation-navigation-v1';
import { PatternImportDxfPhaseECadTableDraftOperationsPanelV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-draft-operations-panel-v1';
import {
  activatePatternImportDxfPhaseECadTableZeroCanvasPieceV1,
  movePatternImportDxfPhaseECadTableZeroCanvasSessionV1,
  patternImportDxfPhaseECadTableZeroKeyboardMoveDeltaV1,
  PatternImportDxfPhaseECadTableZeroConnectCanvasV1,
  useCadTableZeroCanvasOwner,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-zero-connect-canvas-v1';
import { CadWorkbenchFittingActionsV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-fitting-actions-v1';
import {
  fittingPlacementRotationDegreesV1,
  useCadWorkbenchFittingDraftV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-fitting-placement-v1';
import { CadWorkbenchFittingToolbarV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-fitting-toolbar-v1';
import {
  PatternImportDxfPhaseECadMannequinModelPickerViewV1,
  usePatternImportDxfPhaseECadMannequinPoseSessionV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-mannequin-model-picker-v1';
import { CAD_WORKBENCH_SEAM_SIDE_COLORS } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-seam-colors-v1';
import { WorkbenchRulerUnits } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/workbench-layout-menu';
import type { PatternImportDxfPhaseECadWorkbenchViewModeV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-split-shell-v1';
import { CadWorkbenchStudioRailsV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-studio-rails-v1';
import type {
  MeasurementSurfaceAcceptedClothPointV1,
  MeasurementSurfaceAnnotationProjectionV1,
  MeasurementSurfaceKeyboardCameraV1,
  MeasurementSurfaceViewPreset,
  MeasurementSurfacePatternPieceOverlayV1,
  MeasurementSurfaceWorkbenchCaptureV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import {
  encodeModelMannequinPoseDocumentV2,
  parseModelMannequinPoseDocumentV2,
  type ModelMannequinPoseDocumentV2,
} from 'lib/cloth/body/model-mannequin-pose-document-v2';
import {
  authoredQuadraticGrid,
  sampleAuthoredQuadratic,
} from 'components/managers/lekalo/vendor/lib/pattern-import/manifest/authored-internal';
import { VISUAL_UNCALIBRATED_CLOTH_PRESETS } from 'lib/cloth/material/presets';
import { assertDxfGarmentExplicitRigidPlacementV1 } from 'lib/cloth/domain/dxf-garment-physical-initialization-v1';
import {
  PATTERN_IMPORT_DXF_PRODUCT_PHASE_E_AUTHORING_CATALOG_V1,
  type PatternImportDxfProductPhaseEAuthoringCatalogV1,
} from 'lib/cloth/domain/pattern-import-dxf-product-phase-e-authoring-catalog-v1';

import {
  attachShirtArtworkToCloth,
  attachShirtArtworkToFitting,
  type ShirtArtworkCutUv,
  type ShirtArtworkImage,
} from './artwork';
import { createBodyBuild } from './body-build';
import { BodyBuildView } from './body-build-view';
import { ShirtArtworkCutPrint, ShirtArtworkPanel } from './artwork-panel';
import { restoreShirtArtwork, useShirtArtwork } from './artwork-storage';
import { ShirtExportMenu } from './export-menu';
import type { ShirtExportTarget } from './export-readiness';
import {
  captureSizeRange,
  installArchiveEntries,
  activeSizeEntries,
  placementKey as storageKey,
  placementModel,
  colorwaysStorageKey,
} from './grading/size-archive';
import { makeShirtCardPatternDxf, shirtPatternWriteJob } from './export-pattern';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
  type ShirtDxfSource,
  type ShirtProjectState,
} from './export-project';
import {
  displayPatternProjectTitle,
  getPatternProjectArchive,
  listPatternProjects,
  patternProjectKeys,
  PatternProjectConflictError,
  savePatternProjectArchive,
  techCardPatternProjectTitle,
} from './project-store';
import { ModelBar, modelSizesState, ModelTiles } from './model-tiles';
import { savePatternProjectMannequin } from './project-mannequin';
import {
  lekaloDoneFileName,
  lekaloEntryScope,
  readLekaloTechCardEntry,
  stageLekaloDone,
  takeLekaloImport,
} from './entry-handoff';
import {
  FITTING_MANNEQUIN_CHANGED,
  playLocalShirtFitting,
  SHIRT_NATIVE_FITTING_AVAILABLE,
  SHIRT_FITTING_ENGINES,
  type ShirtFittingEngine,
} from './fashioncraft-fitting';
import { requestedFittingEngine, resolveFittingEngine } from './fitting-engine';
import {
  SHIRT_SCOPE,
  shirtWorkspaceIdentity,
  type ShirtFixture,
  type ShirtPoint,
  type ShirtSeam,
} from './fixture';
import {
  applyShirtPieceEdits,
  withEdgeFinishes,
  grainAtAngle,
  mapShirtPiece,
  mapShirtPieceFeatures,
  readShirtPieceEdits,
  restoredPieceOrders,
  shirtPieceDimensions,
  shirtPieceStorageKey,
  type ShirtPieceEdit,
} from './piece-edits';
import { defaultPieceEdit } from './piece-editor';
import { ShirtPieceHandles } from './contour-editor';
import type { ContourPlan, Proposal } from './contour-review';
import type { Repair } from './contour-seams';
import { materialMotion, motionPoints, stitchPiece, stitchStations } from './contour-stitch';
import { appendContourMove, contourMove } from './contour-geometry';
import { allowanceProfileSchema } from './seam-allowance';
import { contourDependencies } from './contour-dependencies';
import { assertRules } from './desk-rules';
import { contourWriter, type RangeChange } from './contour-storage';
import { insertContourStations, removeContourInsertion } from './contour-insert';
import {
  authoredPrecisionDivision,
  precisionTools,
  usePrecisionPatternTool,
  type PrecisionEdit,
  type PrecisionMode,
} from './precision-pattern-tool';
import { BindingOverlay, usePointBindingTool } from './point-binding-tool';
import { facingPatternPiece } from './facing-geometry';
import { useFacingTool } from './facing-tool';
import { sourcePatternPoint } from './precision-pattern-geometry';
import {
  canTrueShirtSeam,
  describeTrueCurveEnds,
  inspectTrueCurve,
  planTrueCurve,
  trueCurveAngleTolerance,
} from './curve-truing';
import { TrueCurveOverlay, TrueCurvePanel, type TrueCurveDraft } from './curve-truing-panel';
import { comparePrecisionEdit, type PrecisionComparison } from './precision-pattern-preview';
import {
  balanceShoulderMoves,
  readShoulderBalance,
  type ShoulderBalance,
} from './shoulder-balance';
import { useShoulderBalanceTool, type ShoulderBalanceDraft } from './shoulder-balance-tool';
import { chestPomId, planChestWidth, readShirtChest } from './chest-adjustment';
import { ChestAdjustmentOverlay, ChestAdjustmentPanel } from './chest-adjustment-panel';
import {
  collarLeafId,
  collarSources,
  collarStandId,
  collarUnitIds,
  collarBackNotch,
  collarCenterNotchId,
  linkCollarGeometry,
  lowerFrontNeckline,
  readCollarNeckline,
} from './collar-unit';
import { collarPlacements } from './collar-unit-ids';
import { CollarUnitPanel } from './collar-unit-panel';
import { useLocalBackWidth } from './local-back-width-tool';
import {
  backWidthArea,
  backWidthSection,
  planLocalBackWidth,
  readBackWidthFrame,
  sampleWidthStations,
  type backWidthZone,
} from './local-back-width';
import { allowancePressSchema, updateSectionEase, type AllowancePress } from './seam-pressing';
import { dividePrecisionMark, samplePrecisionMark } from './precision-pattern-curves';
import { assertEdgeLengthHoles, edgeLengthSpan } from './edge-length';
import { ShirtPieceInspector } from './piece-inspector';
import { ShirtSymmetryPanel } from './symmetry-panel';
import { linkedPartner, syncSymmetryEdits, syncSymmetrySeams } from './symmetry';
import { shirtPatternSlots } from './pattern-slots';
import {
  hasMixedSheetFabrics,
  supportOnly,
  unresolvedSheetSeams,
  sheetAttachment,
} from './sheet-layers';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { ShirtGraphicEditor } from './graphic-editor';
import { ShirtGraphicPlacement } from './graphic-placement';
import { useCanvasSpecs, type CanvasSpecMode } from './canvas-specs';
import {
  fitPatternImportDxfPhaseECadTablePieceBoundsV1,
  patternImportDxfPhaseECadTablePieceKeyV1,
  selectPatternImportDxfPhaseECadTablePiecesV1,
  cadTablePieceRigidTransformV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import {
  hasSheetSelectionModifier,
  inside,
  ptsAttr,
  type SheetKeyboardView,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { ShirtSewingEditor, type SewingMode } from './sewing-editor';
import { equalizeShirtLockedSeams } from './seam-length-locks';
import {
  ColourKeyIcon,
  FinishCheckIcon,
  FinishColourKey,
  FinishReview,
  FitPatternIcon,
  finishingIssues,
  matchingSeamGroups,
  type FinishIssue,
} from './finishing-review';
import {
  SeamLengthCheckIcon,
  SeamLengthCheckPanel,
  type SeamRepairPreview,
  type SeamSpanRepair,
} from './seam-length-check-panel';
import {
  stitchLineBoundaryEdit,
  stitchLineChoices,
  suggestDraftArmholeMarkRepairs,
  suggestDraftNecklineRepair,
  suggestSleeveCapRepairs,
} from './seam-length-repairs';
import { FitMapIcon, ShirtFitMapPanel } from './fit-map-panel';
import type { MeasurementSurfaceFitMapKindV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-fit-map-scale-v1';
import {
  defaultSeamLengthLimits,
  hasNotchWarning,
  seamLengthDiagnostics,
  seamLengthOutsideTolerance,
  type SeamLengthUnit,
} from './seam-length-check';
import {
  FinishingLibrary,
  FinishingLibraryIcon,
  type FinishingLibraryCategory,
  type FinishingLibraryPresets,
} from './finishing-library';
import {
  doubledWaistband,
  casingSegments,
  exposedWaistband,
  knitWaistbandLength,
  traceWaistband,
  waistbandElastic,
  waistbandLines,
  waistbandMaterial,
  type Waistband,
  type WaistbandKind,
} from './waistband';
import { WaistbandFields } from './waistband-fields';
import { logoWaistbands, paintWaistbandLogo } from './waistband-logo';
import { paintFittedCasings } from './display-casing';
import { fittedHemChart } from './display-hems';
import { separateStock } from './display-fabric';
import { makeWaistbandStock } from './waistband-stock';
import { GarmentLabelIcon, LabelGlyph, LabelLibrary } from './garment-label-panel';
import { fitsLabel, garmentLabelKindName, labelPreset, type GarmentLabel } from './garment-label';
import {
  initialReinforcement,
  ReinforcementIcon,
  ReinforcementMenu,
  reinforcementWidthRange,
} from './reinforcement-panel';
import {
  fuseArticles,
  reinforcementArc,
  reinforcementLabel,
  reinforcementShape,
  type Reinforcement,
} from './reinforcement';
import { HardwareGlyph, HardwareIcon, HardwareLibrary, LacingFields } from './hardware-panel';
import {
  defaultHardware,
  defaultLacing,
  lacingRoutes,
  lacingRungs,
  lacingRowMeasurements,
  seatHardware,
  type Hardware,
  type Lacing,
  type LacingEdge,
} from './hardware';
import { ZipperIcon, ZipperLibrary, ZipperPositionFields, ZipperTracks } from './zipper-panel';
import { matchedShirtNotches, notchCanvasId, shirtCanvasNotches } from './notch-links';
import {
  defaultZipper,
  setZipperOnRoute,
  zipStamp,
  zipperRenderPoints,
  zipPointAt,
  isZipField,
  zipperChange,
  zipperCompatible,
  zipperHandlePosition,
  zipperFieldLabel,
  zipperInstalledLengthMm,
  zipperOperationLength,
  zipperStockLengthMm,
  type Zipper,
  type ZipperField,
  type ZipperSettings,
} from './zipper';
import {
  ButtonFinishIcon,
  ButtonFinishFields,
  ButtonStandFields,
  ShirtButtonHead,
} from './button-finishing-panel';
import {
  buttonCatalog,
  fastenerStation,
  initialButtonSettings,
  neighboringButtonhole,
  projectButtonStand,
  type ButtonSettings,
} from './button-finishing';
import { visibleButton } from './fashioncraft-buttons';
import { edgeThreadColors, visibleStitches } from './display-stitches';
import {
  edgeChoiceLabel,
  EdgeFinishIcon,
  EdgeFinishLibrary,
  isBandFinish,
  type EdgeFinishChoice,
} from './edge-finish-library';
import { edgeFinishCatalog, edgeFinishLabels, type ShirtEdgeFinish } from './edge-finishing';
import {
  EDGE_FINISH_STITCH_COLOR,
  EDGE_FINISH_STITCH_PREFIX,
  isThreadedEdge,
} from './edge-treatment-geometry';
import { SeamFinishIcon, SeamFinishLibrary } from './seam-finish-panel';
import { finishingCutOutlines, seamFinishPresets, type SeamFinish } from './seam-finish';
import { zipperFoldConstruction } from './zipper-fold';
import { CanvasPleat, canvasPleats } from './canvas-back-pleat';
import { previewMesh, previewTurns } from './pre-fold-preview';
import { previewSheetBands } from './sheet-band-preview';
import { FreezeIcon, MeshIcon, SkipPieceIcon, StiffenIcon, usePieceTools } from './mesh-tool';
import { useScreenFileDrop } from 'lib/file-drop';
import { IronIcon, useIron } from './iron-tool';
import { PreFoldIcon, usePreFold } from './pre-fold-tool';
import { ClothFoldIcon, useClothFoldTool } from './cloth-fold-tool';
import {
  FinishStitchMenu,
  StitchFinishIcon,
  StitchLengthNotice,
  StitchSettingsFields,
  finishStitchModes,
  type FinishStitchMode,
} from './stitch-finish-panel';
import {
  edgeStitchRuns,
  initialStitchSettings,
  minStitchOffsetMm,
  newStitchLine,
  quiltPaths,
  resizeEdgeStitchRows,
  safeBartack,
  stitchRowOffset,
  stitchRowSettings,
  stitchRowsTooWide,
  stitchRowsWidthError,
  type StitchSettings,
} from './stitch-finish';
import {
  finishEdgeFromHit,
  FinishSelection,
  useFinishingPick,
  usePatternPointDrag,
  type FinishEdge,
} from './finishing-pick';
import {
  CanvasAnnotationSwitches,
  CanvasDisplayIcon,
  CanvasDisplayMenu,
  FinishViewMenu,
  canvasLength,
  CanvasLabel,
  closedDartPreview,
  ClosedDartLines,
  patternEdgeLabels,
  seamDifferences,
  useCanvasViewOptions,
} from './canvas-display';
import { labelAnchor } from 'lib/nesting/render/label-fit';
import { notchNear, NotchMarkIcon, useNotchMarkTool, type NotchMarkMode } from './notch-mark-tool';
import { draftMWorkspaceSha256 } from './shirt-m-notch-data';
import { useWalkPatternTool, WalkPatternIcon } from './walk-pattern-tool';
import { MeasureIcon, useCanvasMeasure } from './measure-tool';
import {
  calloutId,
  calloutKey,
  demoCallouts,
  isCalloutKey,
  patternCallouts,
  readShirtCallouts,
  shirtCalloutsKey,
  shirtCalloutsSchema,
  type ShirtCallout,
} from './callouts';
import { fittingCacheKey, readShirtFitting, storeShirtFitting } from './fitting-cache';
import { initialFittingMesh, selectFittingMesh, type ShirtFittingMesh } from './fitting-mesh';
import {
  PatternPomMark,
  SurfacePomMarks,
  createSheetPomLayout,
  positionSurfaceMarks,
  type PomSurfaceEndpoint,
  type PomSurfaceMark,
} from './pom-annotations';
import { assemblyInspections, inspectAssembly } from './assembly-inspection';
import { AssemblyInspectionPanel } from './assembly-inspection-panel';
import { FoldSeamControl } from './sheet-seam-turn-control';
import {
  bindPomPath,
  indexPomSurface,
  patternPointAtClothHit,
  readPomSurface,
} from './pom-surface';
import { capturePomTorsoSection } from './pom-torso-section';
import { formatPatternImportDxfPhaseEMeasurementValueV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';
import {
  evaluateShirtPom,
  evaluateShirtPomPin,
  moveShirtPom,
  moveShirtPomEndpoint,
  nextPomCode,
  pointOnPomFabric,
  pomInsideAnchor,
  readShirtMeasurementSpec,
  shirtMeasurementSpecKey,
  shirtMeasurementSpecSchema,
  type ShirtMeasurementSpec,
  pomOutlinePoints,
  pomSizes,
  readShirtPoms,
  shirtChestPom,
  shirtPomsKey,
  shirtPomsSchema,
  type PomMode,
  type PomSpatialPoint,
  type ShirtPom,
} from './points-of-measure';
import { SewIcon, SewMenu, useCanvasSewing, type CanvasSewMode } from './canvas-sewing';
import { ShirtLayerGuideEditor } from './layer-guide-editor';
import { validateLayerGuides, type ShirtLayerGuide } from './layer-guides';
import { importedOutlineCurves } from './imported-outline-curves';
import { seamChains } from './seam-chain';
import { nameUnlinkedSeams, planUnlinkedSeams } from './multi-edge-sewing';
import {
  AllowancePressControl,
  CanvasSeamActions,
  CanvasSeamConnections,
  CanvasSeamHint,
  CanvasSeamLayer,
  CanvasSeamPicker,
  CanvasSeamTrace,
  patternDetailZoom,
  previewCanvasSeamConnections,
  useCanvasSeamReview,
  type CanvasSeamHit,
} from './canvas-seam-review';
import {
  allowancePressConflict,
  canPressSeamAllowances,
  pairShirtPatternSeam,
} from './fashioncraft-pattern-seams';
import { planSeamWalk } from './seam-walk';
import { SleeveCapOverlay, SleeveCapPanel } from './sleeve-cap-panel';
import {
  capReviewSelection,
  sleeveCapReviews,
  sleeveCapSide,
  type CapReviewSelection,
} from './sleeve-cap-review';
import { SeamWalkOverlay, SeamWalkPanel, type SeamWalkHighlightSource } from './seam-walk-preview';
import { readShirtConstructionEdits, sampleProject } from './shirt-construction-edits';
import {
  effectiveSkippedSeams,
  fittingAssembly,
  fittingOperationGroup,
  readSkippedSeamIds,
  skippedSeamIdsKey,
} from './fitting-operations';
import { DrawingActions } from './drawing-actions';
import { AssemblyChecklist } from './assembly-checklist';
import {
  toAssemblyError,
  type AssemblyContext,
  type AssemblyError,
  type FixId,
} from './assembly-error';
import {
  loosePiecePreflight,
  placementPreflight,
  seamPreflight,
  unlistedPlayFailure,
} from './assembly-preflight';
import {
  dartDrawingSnapTargets,
  drawingSnapTargets,
  nearestDrawingSnap,
  type DrawingSnap,
  type FindDartSnap,
  type SnapPointer,
} from './drawing-snap';
import { ShirtMarkOverlay, ShirtPatternMarkEditor } from './pattern-mark-editor';
import {
  applyShirtDrawnMarks,
  canLinkPatternMark,
  constructionMarkModes,
  internalMarkModes,
  maximumPatternMarkPoints,
  fromPieceFraction,
  markLabel,
  markPath,
  patternMarkControls,
  patternMarksKey,
  toPieceFraction,
  type PatternMark,
  type PatternMarkMode,
  type InternalMarkMode,
} from './pattern-marks';
import { rebaseSpreadSeams, assertSpreadSewing } from './fullness-seams';
import {
  applyShirtCustomSeams,
  shirtConstructionFeatures,
  shirtGeneratedCut,
  shirtSeamDisplaySides,
  shirtSeamDisplayLengths,
  shirtSeamCheckGeometry,
  shirtStitchingContour,
  shirtHasUnverifiedStitchContour,
  seamSpanFromSide,
  shirtSeamStorageKey,
  type ShirtCustomSeam,
} from './sewing';
import {
  loadTechCardSeams,
  prepareTechCardSeams,
  type TechCardSeamContext,
} from './tech-card-seams';
import {
  loadTechCardFolds,
  prepareTechCardFolds,
  type TechCardFoldContext,
} from './tech-card-folds';
import {
  readSurfaceMeasurements,
  shirtSurfaceDistanceMm,
  surfaceMeasurementsKey,
  worldShirtSurfacePoint,
  type ShirtSurfaceMeasurement,
} from './surface-measurements';
import type { CalloutPlacement } from './callout-table';
import { ShirtTechPackSheet, type ShirtTechPackTab } from './tech-pack-sheet';
import { ShirtTextArtwork } from './text-artwork';
import {
  activeColorway,
  ShirtColorwayMenu,
  shirtColorwaysSchema,
  type ShirtColorways,
  type ShirtDesign,
} from './colorways';
import {
  continuesPatternProject,
  readActivePatternSource,
  readDraftProjects,
  writeActivePatternSource,
  type ActivePatternSource,
} from './source-storage';
import {
  isShirtDraftProject,
  readShirtDraftProject,
  type ShirtDraftProject,
} from './draft-project';
import {shapeStations} from './hand-geometry';
import {HandGuide} from './hand-guide';
import { useDrawPatternOutline } from './draw-outline';
import {
  assertCutSewingPreserved,
  preparePanelCut,
  sameCutPoint,
  spanAlongCut,
  transferCutSeams,
  type CutGuide,
} from './cut-seams';
import { cutOnFoldMirrorsSeam, cutOnFoldZipperGroups, shirtCutOnFold } from './cut-on-fold';
import {
  CutIcon,
  CutMenu,
  EdgeAlignment,
  cutCursor,
  useCutTool,
  CutErrorNotice,
  type CutMode,
} from './cut-tool';
import { CollarFallIcon, useCollarFall } from './collar-fall-tool';
import {
  FullnessIcon,
  FullnessMenu,
  useFullness,
  type FullnessMode,
  type FullnessResult,
  type FullnessSpec,
} from './fullness-tool';
import { spreadCrossesPath } from './fullness';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { ElasticIcon, ElasticMenu, useElasticTool, type ElasticMode } from './elastic-tool';
import {
  applyShirtElastic,
  elasticKey,
  elasticSchema,
  projectElastic,
  readElastic,
  type Elastic,
} from './elastic';
import { DartIcon, DartMenu, useDartTool, type DartKind } from './dart-tool';
import {
  intersectDartAxes,
  rotateDartGeometry,
  type DartRotationSettings,
  type Opening as RotatedDartOpening,
} from './rotate-dart';
import {
  applyShirtDarts,
  authoredDartMouth,
  dartEdge,
  dartMix,
  projectDart,
  readShirtDarts,
  shirtDartsKey,
  shirtDartsSchema,
  type ShirtDart,
} from './darts';
import { DraftPointIcon, DraftPointMenu, useDraftPoint } from './draft-point-tool';
import { draftSheetsKey, readDraftSheets, traceDraftLoops, type DraftSheet } from './draft-sheets';
import { ShirtEdgeFinishFields } from './edge-finish-fields';
import {
  fusingPath,
  ShirtInterfacingFields,
  type ShirtFusingZoneCanvas,
  type ShirtFusingPreview,
} from './interfacing-fields';
import { FuseZoneEditor } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/nesting/fuse-zone-editor';
import {
  isSplineZone,
  splineZone,
  zonePoints,
} from 'components/managers/tech-card/components/nesting/fuse-zone';
import { SPLINE_MAX_POINTS } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import {
  fusingZoneRings,
  projectShirtInterfacing,
  shirtFuseZone,
  type InterfacingSource,
  type ShirtInterfacing,
} from './interfacing';
import { edgeRunsOf, polylineLength } from 'lib/fusing-dxf/edge-runs';
import { ShirtFastenerProperties } from './fastener-properties';
import { evenlySpacePlacket, fastenerCheck, placketButtonRow } from './button-row-layout';
import { ButtonPairPanel, ButtonRowPreview } from './button-row-panel';
import {
  readShirtReference,
  shirtReferenceKey,
  shirtReferenceRoles,
  shirtReferenceSchema,
  type ShirtReference,
  type ShirtReferenceRole,
} from './shirt-reference';
import { useFastenerTool } from './fastener-tool';
import {
  applyShirtFasteners,
  buttonholePoints,
  canonicalPlacketMarks,
  isPlacketFastener,
  replacesCanonicalPlacket,
  canonicalPlacketFasteners,
  checkFastenerFit,
  effectiveShirtFasteners,
  fastenerPoint,
  fastenersKey,
  isFastenerClosed,
  readShirtFasteners,
  type ShirtFastener,
} from './fasteners';
import { neighboringButtonSpacing, prepareFastenerSlide } from './fastener-slide';
import { readShirtPatternSource, type PatternSourceFiles } from './pattern-source';
import { ShirtMannequinSilhouette } from './mannequin-silhouette';
import { assertInternalGeometry, useInternalDrawing } from './internal-drawing';
import { validateInternal } from './internal-model';
import { extractPiece } from './desk-extract';
import { replayInternal, rebaseInternal } from './internal-desk';
import { ShirtInternalLineEditor } from './internal-line-editor';
import {
  readTableLayout,
  readTablePlacements,
  inheritCutTablePlacements,
  storedTablePlacements,
  tableLayoutStorageKey,
  type ShirtTablePlacement,
} from './table-layout-storage';
import { Model } from 'components/managers/model/page';
import { useAllModels } from 'components/managers/models/components/useModelQuery';
import { ShirtCatalogPicker, estimateFabricPreset } from './catalog-picker';
import {
  chosenMannequin,
  mannequinChoice,
  mannequinKey,
  readMannequin,
  resizeMannequin,
  resizesMannequin,
  saveMannequin,
  type MannequinChoice,
  type MannequinSizes,
} from './mannequin-sizes';
import {
  defaultStageSettings,
  ShirtMannequinSettingsMenu,
  MannequinPoseToolbar,
  ShirtStageSettingsMenu,
  shirtStageAppearance,
} from './stage-settings';
import { patternShapeCursor, useCanvasShapes, type CanvasShape } from './canvas-shapes';
import {
  edgeSnapLabel,
  hitTestAddPoint,
  localAddPoint,
  pointOnAddPointSpan,
  useAddPointTool,
  type AddedPointHit,
  type CanvasBoundary,
} from './add-point-tool';
import {
  useCanvasCurves,
  type CurveMode,
  type CurveReplacement,
  type CurveEnd,
} from './canvas-curves';
import { GradeCanvasHandles, ShirtGradeFields, type GradeTarget } from './grade-fields';
import {
  GradeLengthCanvasValue,
  GradeLengthIcon,
  ShirtGradeLengthPanel,
  type GradeLengthDisplay,
} from './grade-length-panel';
import { SizeRangePanel, type SizeRangeChange, type SizeRangeRow } from './size-range-panel';
import { SizeRangeCompare } from './size-range-compare';
import {
  checkShirtSize,
  projectShirtSizeChest,
  readShirtSizeState,
  readSizeRangeEdits,
  sizeRangeKey,
  withGradeSizeGeometry,
  type ShirtSizeRangeEdits,
} from './size-range';
import { gradedLengthEdges, gradedLengthRows } from './grade-lengths';
import { recoverGradedLengthSources } from './grade-length-source';
import {
  allowanceLayout,
  allowanceStations,
  initialAllowanceProfile,
  projectAllowance,
  type AllowanceProfile,
} from './seam-allowance';
import { canvasCommandClass, CanvasSelectionBar, canvasToolPanelClass, defaultCanvasPanelHeight, touchPanel } from './canvas-bottom-panel';
import { AllowanceCanvasTargets } from './allowance-canvas-targets';
import {
  AllowanceIcon,
  ShirtSeamAllowancePanel,
  type AllowancePick,
  type AllowanceScope,
} from './seam-allowance-panel';
import { ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { useShirtDesignHistory, useValueHistory } from './design-history';
import {
  applyWorkspacePattern,
  assertPatternOutline,
  copyWorkspacePatternPiece,
  copyWorkspacePatternLayer,
  editWorkspaceOutline,
  editWorkspaceCurve,
  readWorkspacePattern,
  replaceWorkspaceArc,
  sampleWorkspaceCubic,
  workspaceCutPiece,
  fitWorkspaceGrain,
  workspacePatternKey,
  withWorkspaceBoundary,
  saveWorkspaceBoundaries,
  type WorkspaceBoundaryEdit,
  type WorkspacePatternGeometry,
  type WorkspacePatternPiece,
  syncSymmetryContours,
  symmetryCompatible,
  symmetryContourChanged,
} from './workspace-pieces';
import {
  initialShirtPlacements,
  sameShirtPlacement,
  shirtFabric,
  type ShirtClothFrame,
  type ShirtPlacement,
} from './simulation';
import { tableStitches } from './sheet-stitch-preview';
import { checkedSeamBounds, useCheckLengthTable } from './seam-check-focus';
import '../../../global.css';
import './canvas-seam-style.css';

const measurements = (
  [
    ['BODY_MEASUREMENT_NAME_HEIGHT', 1720],
    ['BODY_MEASUREMENT_NAME_ACROSS_SHOULDER', 422],
    ['BODY_MEASUREMENT_NAME_CHEST', 936],
    ['BODY_MEASUREMENT_NAME_WAIST', 778],
    ['BODY_MEASUREMENT_NAME_HIP', 958],
    ['BODY_MEASUREMENT_NAME_SLEEVE_LENGTH', 595],
    ['BODY_MEASUREMENT_NAME_INSEAM', 786],
  ] satisfies readonly (readonly [common_BodyMeasurementName, number])[]
).map(([name, valueMm]) => ({ name, valueMm, metadata: undefined }));

const model: common_Model = {
  ...placementModel,
  createdAt: placementModel.updatedAt,
  thumbnail: undefined,
  media: [],
  model: {
    name: 'Lekalo · M',
    comment: 'Local measurement profile',
    gender: 'GENDER_ENUM_MALE',
    bodyMeasurementSchemaVersion: 1,
    measurements,
    defaultSizeIds: [],
    thumbnailId: undefined,
    mediaIds: [],
  },
};

const unsized: MannequinSizes = {};

function shirtSeamTrace(ties: Float32Array) {
  const traces = new Float32Array(ties.length + Math.max(0, ties.length / 6 - 1) * 12);
  traces.set(ties);
  let cursor = ties.length;
  for (let i = 6; i < ties.length; i += 6) {
    for (const side of [0, 3]) {
      traces.set(ties.subarray(i - 6 + side, i - 3 + side), cursor);
      traces.set(ties.subarray(i + side, i + side + 3), cursor + 3);
      cursor += 6;
    }
  }
  return traces;
}

function catalogFor(fixture: ShirtFixture): PatternImportDxfProductPhaseEAuthoringCatalogV1 {
  const { tableProjection: projection, sha256 } = fixture;
  return {
    schemaVersion: PATTERN_IMPORT_DXF_PRODUCT_PHASE_E_AUTHORING_CATALOG_V1,
    techCardId: 920050,
    scopeKey: SHIRT_SCOPE,
    sizeToken: projection.sizeToken,
    sourceFileId: projection.sourceFileId,
    sizeSelectionCanonicalSha256: sha256,
    canonicalSha256: sha256,
    pieces: projection.pieces.map(({ pieceId, pieceLineKey, contours }) => ({
      pieceId,
      pieceLineKey,
      contours: contours.map(({ contourId, role, closed, vertices }) => ({
        contourId,
        role,
        geometry: { kind: role === 'sewing-boundary' ? 'seam' : 'cut' },
        closed,
        boundaryVertices: vertices.map(({ ordinal, vertexId, normalizedArc }) => ({
          ordinal,
          vertexId,
          normalizedArc,
        })),
      })),
    })),
    requiredExplicitFields: [
      'documentId-and-revision',
      'physical-surface',
      'two-seam-sides-and-anchor-ranges',
      'side-directions',
      'mapping-and-length-ratio',
      'operation-stage-and-order',
      'immutable-material-revisions',
      'tolerances',
    ],
    geometryCoordinatesExposed: false,
    rawDxfExposed: false,
    assemblyInferred: false,
    productionReady: false,
  };
}

function fittingGeometry(pieces: ShirtFixture['pieces']): SavedGenericObservedSourceGeometryV1 {
  let globalVertexIndex = 0;
  return {
    schemaVersion: SAVED_GENERIC_OBSERVED_SOURCE_GEOMETRY_V1,
    convention: SAVED_GENERIC_OBSERVED_SOURCE_GEOMETRY_CONVENTION_V1,
    pieces: pieces.map(({ pieceId, pieceLineKey, contours }) => ({
      pieceId,
      pieceLineKey,
      contours: contours.map(({ contourId, role, vertices }) => ({
        contourId,
        role,
        vertices: vertices.map(({ vertexId, pointMm: { x, y } }) => ({
          vertexId,
          positionMm: [x, y],
          positionM: [x * 0.001, y * 0.001, 0],
          globalVertexIndex: globalVertexIndex++,
        })),
      })),
    })),
    claims: {
      exactNativeCornerIdentityJoined: true,
      compiledPositionsCopied: true,
      defaultPivotSelected: false,
      sourceAuthority: false,
      durableAuthority: false,
      runtimeAuthority: false,
    },
  };
}

function restore(fixture: ShirtFixture): readonly ShirtPlacement[] {
  const initial = initialShirtPlacements(fixture);
  try {
    const saved: unknown = JSON.parse(wsLocal.getItem(storageKey(fixture)) ?? 'null');
    if (!Array.isArray(saved) || saved.length !== initial.length) return initial;
    saved.forEach(assertDxfGarmentExplicitRigidPlacementV1);
    const valid = initial.every((source, i) => {
      const current = saved[i] as ShirtPlacement;
      return (
        current.pieceId === source.pieceId &&
        current.sourceOriginM.every((value, axis) => value === source.sourceOriginM[axis])
      );
    });
    return valid ? (saved as ShirtPlacement[]) : initial;
  } catch {
    return initial;
  }
}

type SeamFitUpdate = 'refit' | 'live';

const colors = [
  { value: '#e7d9c8', label: 'Natural', swatchCss: '#e7d9c8' },
  { value: '#eceae4', label: 'Chalk', swatchCss: '#eceae4' },
  { value: '#577c9f', label: 'Blue', swatchCss: '#577c9f' },
  { value: '#343837', label: 'Charcoal', swatchCss: '#343837' },
] as const;
const fittingEngineItems = Object.entries(SHIRT_FITTING_ENGINES).map(([value, { label }]) => ({
  value,
  label,
  disabled: value === 'seamstress',
}));
const poseKey = (modelId: number) => `lekalo:shirt-mannequin-pose:${modelId}`;
function restoreMannequinPose(modelId: number) {
  try {
    const saved = wsLocal.getItem(poseKey(modelId));
    return saved ? parseModelMannequinPoseDocumentV2(saved) : undefined;
  } catch {
    return undefined;
  }
}
const fittingCameraPresets = new Map<string, MeasurementSurfaceViewPreset>([
  ['2', 'front'],
  ['3', 'left-front'],
  ['8', 'back'],
  ['6', 'left'],
  ['4', 'side'],
  ['1', 'right-front'],
  ['5', 'top'],
  ['0', 'bottom'],
]);
// Native horizontal gestures and shift-wheel stay native. A mouse wheel should
// scroll the tool strip without zooming the pattern underneath it.
function bindToolWheel(node: HTMLDivElement | null) {
  if (!node) return;
  const wheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.deltaX || !event.deltaY ||
      node.scrollWidth <= node.clientWidth) return;
    event.preventDefault();
    event.stopPropagation();
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientWidth : 1;
    node.scrollLeft += event.deltaY * scale;
  };
  node.addEventListener('wheel', wheel, { passive: false });
  return () => node.removeEventListener('wheel', wheel);
}

const canvasToolClass = 'flex size-9 shrink-0 items-center justify-center p-0 max-sm:size-7 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11';

function ShirtCanvasTool({
  label,
  icon: Icon,
  active,
  disabled,
  help,
  panelId,
  triggerRef,
  onClick,
}: {
  label: string;
  icon: ElementType;
  panelId?: string;
  triggerRef?: React.Ref<HTMLButtonElement>;
  active: boolean;
  disabled?: boolean;
  help?: ReactNode;
  onClick: () => void;
}) {
  return (
    <Tooltip
      trigger={
        <Button
          type='button'
          size='xs'
          variant={active ? 'main' : 'secondary'}
          ref={triggerRef}
          className={canvasToolClass}
          aria-label={label}
          aria-pressed={panelId ? undefined : active}
          aria-expanded={panelId ? active : undefined}
          aria-controls={active ? panelId : undefined}
          title={disabled ? label : undefined}
          disabled={disabled}
          onClick={onClick}
        >
          <Icon width={18} height={18} aria-hidden />
        </Button>
      }
    >
      {help ?? label}
    </Tooltip>
  );
}
function ShirtCanvasToolMenu({
  label,
  keys,
  icon,
  active,
  disabled,
  open,
  onOpenChange,
  onActivate,
  width,
  children,
  triggerRef,
}: {
  label: string;
  keys?: string;
  icon: ReactNode;
  active: boolean;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onActivate?: () => void;
  width: string;
  children: ReactNode;
  triggerRef?: React.Ref<HTMLButtonElement>;
}) {
  const changeOpen = (next: boolean) => {
    if (next && !active) onActivate?.();
    onOpenChange(next);
  };
  return (
    <GenericPopover
      open={open}
      onOpenChange={changeOpen}
      noTail
      className={width + ' max-w-[calc(100vw-1rem)]'}
      triggerTooltip={label}
      triggerRef={triggerRef}
      contentProps={{
        'aria-label': label,
        onOpenAutoFocus: (event) => {
          const selected = (event.target as HTMLElement | null)?.querySelector<HTMLButtonElement>(
            '[data-finish-tool-option][aria-pressed=true]',
          );
          if (!selected) return;
          event.preventDefault();
          selected.focus({ preventScroll: true });
        },
        onKeyDown: (event) => {
          if (
            event.ctrlKey ||
            event.altKey ||
            event.metaKey ||
            event.defaultPrevented ||
            (event.target instanceof Element &&
              event.target.closest(
                'input, textarea, select, [contenteditable=true], [role=combobox]',
              ))
          )
            return;
          const options = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-finish-tool-option]'),
          );
          const current = options.indexOf(event.target as HTMLButtonElement);
          const columns =
            (event.target as Element | null)
              ?.closest?.('[data-tool-picker-columns]')
              ?.getAttribute('data-tool-picker-columns') === '2'
              ? 2
              : 1;
          const movement =
            event.key === 'ArrowDown'
              ? columns
              : event.key === 'ArrowUp'
                ? -columns
                : columns === 2
                  ? event.key === 'ArrowRight'
                    ? 1
                    : event.key === 'ArrowLeft'
                      ? -1
                      : 0
                  : 0;
          if (current >= 0 && movement) {
            event.preventDefault();
            options[(current + movement + options.length) % options.length]?.focus();
            return;
          }
          const option = options.find(
            (button) =>
              button.getAttribute('aria-keyshortcuts')?.toLowerCase() === event.key.toLowerCase(),
          );
          if (!option) return;
          event.preventDefault();
          event.stopPropagation();
          option.click();
          option.focus({ preventScroll: true });
        },
      }}
      openElement={
        <>
          {icon}
          <span
            data-canvas-tool-menu-caret=''
            className='absolute right-0 bottom-0 flex size-3.5 items-end justify-end p-0.5'
            aria-hidden
          >
            <ChevronDownIcon width={8} height={8} />
          </span>
        </>
      }
      triggerProps={{
        'aria-label': label,
        'aria-pressed': active,
        'aria-keyshortcuts': keys?.replaceAll(' / ', ' '),
        disabled,
        className: buttonVariants({
          size: 'xs',
          variant: active || open ? 'main' : 'secondary',
          className: canvasToolClass + ' relative',
        }),
        onKeyDown: (event) => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          changeOpen(true);
        },
      }}
    >
      {children}
    </GenericPopover>
  );
}

function LineToolIcon({ tool }: { tool: 'line' | CurveMode }) {
  if (tool === 'curve') return <BezierCurveIcon width={18} height={18} aria-hidden />;
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      aria-hidden
    >
      <path d={tool === 'line' ? 'M4 14 14 4' : 'M3 14c0-6 5-10 11-10'} />
      <circle cx={tool === 'line' ? 4 : 3} cy={14} r={1.6} fill='var(--color-bgColor)' />
      <circle cx={14} cy={4} r={1.6} fill='var(--color-bgColor)' />
    </svg>
  );
}

function ShapeToolIcon({ shape }: { shape: CanvasShape | 'pen' }) {
  if (shape === 'pen')
    return (
      <svg
        viewBox='0 0 18 18'
        width={18}
        height={18}
        fill='none'
        stroke='currentColor'
        strokeWidth='1.4'
        aria-hidden
      >
        <path d='m3 15 1.5-4.5L12 3a1.5 1.5 0 0 1 2.1 0L16 4.9a1.5 1.5 0 0 1 0 2.1l-7.5 7.5zM10.8 4.2l3 3M5 10.5l3 3' />
      </svg>
    );
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      aria-hidden
    >
      {shape === 'rectangle' ? (
        <rect x={2} y={3} width={14} height={12} />
      ) : shape === 'circle' ? (
        <circle cx={9} cy={9} r={6.5} />
      ) : (
        <ellipse cx={9} cy={9} rx={7} ry={5} />
      )}
    </svg>
  );
}

const designStorageKey = (fixture: ShirtFixture) => `lekalo:shirt-design:1:${fixture.sha256}`;
const drapeFabrics = new Map([
  ['visual-light-woven', { id: 'cotton', label: 'Light woven cotton' }],
  ['visual-medium-woven', { id: 'linen', label: 'Linen' }],
  ['visual-heavy-woven', { id: 'denim', label: 'Denim' }],
]);

function restoreDesign(fixture: ShirtFixture): ShirtDesign {
  const defaults = {
    material: VISUAL_UNCALIBRATED_CLOTH_PRESETS[0]!.id,
    color: colors[0].value as string,
    buttoned: true,
    pieceColors: {},
  };
  try {
    const saved = JSON.parse(wsLocal.getItem(designStorageKey(fixture)) ?? 'null');
    return {
      material: VISUAL_UNCALIBRATED_CLOTH_PRESETS.some(({ id }) => id === saved?.material)
        ? String(saved.material)
        : defaults.material,
      color: colors.some(({ value }) => value === saved?.color)
        ? String(saved.color)
        : defaults.color,
      buttoned: typeof saved?.buttoned === 'boolean' ? saved.buttoned : defaults.buttoned,
      pieceColors: {},
    };
  } catch {
    return defaults;
  }
}

function restoreColorways(fixture: ShirtFixture): ShirtColorways {
  try {
    const saved = shirtColorwaysSchema.safeParse(
      JSON.parse(wsLocal.getItem(colorwaysStorageKey(fixture)) ?? 'null'),
    );
    if (saved.success) return saved.data;
  } catch {
    // Older projects have only the default material and color.
  }
  return {
    current: 'default',
    choices: [{ id: 'default', name: 'Default colorway', design: restoreDesign(fixture) }],
  };
}

function withFinishingCuts(fixture: ShirtFixture): ShirtFixture {
  if (!fixture.seams.some(({ finish }) => finish?.allowances === 'preset')) return fixture;
  try {
    return { ...fixture, finishingCuts: finishingCutOutlines(fixture) };
  } catch {
    return fixture;
  }
}

/**
 * The view's live channel answers with the view itself, its geometry swapped for the running
 * fitting's newest frame, so the stage can draw that frame in place without a React render.
 */
type LiveDetails = Pick<ShirtClothFrame, 'nativeInternalLines' | 'buttons' | 'labels' | 'zippers'>;
function liveDetails({ nativeInternalLines, buttons, labels, zippers }: LiveDetails): LiveDetails {
  return { nativeInternalLines, buttons, labels, zippers };
}

type LiveClothView = LiveDetails &
  Pick<
    ShirtClothFrame,
    'live' | 'frameNumber' | 'positionsM' | 'normals' | 'seamDistancesM' | 'grab'
  >;
function withLiveCloth<T extends LiveClothView>(
  view: T,
  details: (frame: ShirtClothFrame) => LiveDetails = liveDetails,
): T {
  const live = view.live;
  if (!live) return view;
  let frame: ShirtClothFrame | undefined;
  let shown: T | undefined;
  return {
    ...view,
    live: {
      subscribe: live.subscribe,
      latest: () => {
        const next = live.latest() as ShirtClothFrame | undefined;
        if (!next || next.frameNumber <= view.frameNumber) return undefined;
        if (next !== frame) {
          frame = next;
          shown = {
            ...view,
            live: undefined,
            frameNumber: next.frameNumber,
            positionsM: next.positionsM,
            normals: next.normals,
            seamDistancesM: next.seamDistancesM,
            ...details(next),
            grab: next.grab === view.grab ? view.grab : undefined,
            fitMap: undefined,
          } as T;
        }
        return shown;
      },
    },
  } as T;
}

function ShirtWorkbench({
  fixture: initialFixture,
  source: initialSource,
  document: initialDocument,
  construction: initialConstruction,
  returnedModel,
  covered,
}: {
  fixture: ShirtFixture;
  source: ShirtDxfSource;
  document: ActivePatternSource;
  construction: ReturnType<typeof readShirtConstructionEdits>;
  /** The model just created or edited on its own page. */
  returnedModel?: { id: number };
  /** The model page stands over the editor and has the keyboard. */
  covered: boolean;
}) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const queryClient = useQueryClient();
  const entryParams = useRef(new URLSearchParams(window.location.search));
  const techCardEntry = useRef(readLekaloTechCardEntry(entryParams.current)).current;
  const [sourceFixture, setSourceFixture] = useState(initialFixture);
  const designHistory = useShirtDesignHistory();
  const [workspacePattern, setWorkspacePattern] = useState(() =>
    readWorkspacePattern(initialFixture),
  );
  const [elasticOperations, setElasticOperations] = useState(() =>
    readElastic(shirtWorkspaceIdentity(initialFixture), initialFixture),
  );
  const [darts, setDarts] = useState(() => readShirtDarts(shirtWorkspaceIdentity(initialFixture)));
  const [draftSheets, setDraftSheets] = useState(() =>
    readDraftSheets(shirtWorkspaceIdentity(initialFixture)),
  );
  const baseFixture = useMemo(
    () => applyWorkspacePattern(sourceFixture, workspacePattern),
    [sourceFixture, workspacePattern],
  );
  const [pieceEdits, setPieceEdits] = useState(() => readShirtPieceEdits(baseFixture));
  const lockedPieceIds = useMemo(
    () => new Set(Object.keys(pieceEdits).filter((id) => pieceEdits[id]?.lockMovement)),
    [pieceEdits],
  );
  const hiddenPieceIds = useMemo(
    () => new Set(Object.keys(pieceEdits).filter((id) => pieceEdits[id]?.hiddenIn3d)),
    [pieceEdits],
  );
  const [customSeams, setCustomSeams] = useState(initialConstruction.seams);
  const [techCardSeamContext, setTechCardSeamContext] = useState<TechCardSeamContext>();
  const [techCardFoldContext, setTechCardFoldContext] = useState<TechCardFoldContext>();
  const [requestedSkips, setRequestedSkips] = useState(() => readSkippedSeamIds(initialFixture));
  const [symmetryFeedback, setSymmetryFeedback] = useState<{
    pieceId: string;
    text: string;
    error?: true;
  }>();
  const symmetrySummary = useRef<HTMLElement>(null);
  const [patternMarks, setPatternMarks] = useState(initialConstruction.marks);
  const [selectedFastenerId, setSelectedFastenerId] = useState<string>();
  const [placketCountDraft, setPlacketCountDraft] = useState<string>();
  const [fastenerPairDocked, setFastenerPairDocked] = useState(false);
  const [selectedFastenerHandle, setSelectedFastenerHandle] = useState<{
    id: string;
    side: 'a' | 'b';
  }>();
  const [fasteners, setFasteners] = useState(() => readShirtFasteners(baseFixture));
  const [surfaceMeasurements, setSurfaceMeasurements] = useState(() =>
    readSurfaceMeasurements(initialFixture),
  );
  const casingColors = useMemo(
    () =>
      new Map(
        patternMarks.flatMap(({ waistband }) =>
          waistband?.fabricColor && waistband.construction
            ? [[waistband.id, waistband.fabricColor] as const]
            : [],
        ),
      ),
    [patternMarks],
  );
  const bandColors = useMemo(
    () =>
      new Map(
        patternMarks.flatMap(({ pieceId, waistband }) =>
          waistband?.fabricColor && !waistband.construction
            ? [[pieceId, waistband.fabricColor] as const]
            : [],
        ),
      ),
    [patternMarks],
  );
  const [techPackOpen, setTechPackOpen] = useState(false);
  const [techPackExpanded, setTechPackExpanded] = useState(false);
  const [flatStitches, setFlatStitches] = useState(true);
  const [techPackTab, setTechPackTab] = useState<ShirtTechPackTab>('overview');
  const [measurementSpec, setMeasurementSpec] = useState(() =>
    readShirtMeasurementSpec(initialFixture),
  );
  const [pomTableFocus, setPomTableFocus] = useState<string>();
  const [collarUnitOpen, setCollarUnitOpen] = useState(false);
  const [collarUnitError, setCollarUnitError] = useState<string>();
  const [collarUnitPreview, setCollarUnitPreview] =
    useState<ReturnType<typeof prepareCollarUnit>>();
  const collarUnitOpenedFromPiece = useRef(false);
  const collarUnitPieceButton = useRef<HTMLButtonElement>(null);
  const collarUnitPriorView = useRef<PatternImportDxfPhaseECadWorkbenchViewModeV1 | undefined>(
    undefined,
  );
  const [chestActive, setChestActive] = useState(false);
  const [chestFocus, setChestFocus] = useState<string>();
  const [chestError, setChestError] = useState<string>();
  const [chestPreview, setChestPreview] = useState<ReturnType<typeof prepareChestChange>>();
  const chestPreviousView = useRef<PatternImportDxfPhaseECadWorkbenchViewModeV1 | undefined>(
    undefined,
  );
  const [sizeRangeOpen, setSizeRangeOpen] = useState(false);
  const [sizeRangeSources, setSizeRangeSources] = useState(() => new Map<string, ShirtFixture>());
  const [sizeRangeInitial, setSizeRangeInitial] = useState<{ delta: number; frontShare: number }>();
  const [sizeRangeEdits, setSizeRangeEdits] = useState<ShirtSizeRangeEdits>(() =>
    readSizeRangeEdits(initialFixture),
  );
  const [sizeRangePanelRevision, setSizeRangePanelRevision] = useState(0);
  const [sizeRangeDetail, setSizeRangeDetail] = useState<string>();
  const [sizeRangePreview, setSizeRangePreview] = useState<{
    source: ShirtFixture;
    base?: ReturnType<typeof prepareChestChange>;
    rows: readonly { size: string; fixture: ShirtFixture }[];
    updates: readonly (readonly [string, unknown])[];
    saved: ShirtSizeRangeEdits;
    poms: readonly ShirtPom[];
  }>();
  const [sizeRangeError, setSizeRangeError] = useState<string>();
  const [sizeRangeFits, setSizeRangeFits] =
    useState<readonly { size: string; fixture: ShirtFixture }[]>();
  const sizeRangeButton = useRef<HTMLButtonElement>(null);
  const sizeRangePreviousView = useRef<PatternImportDxfPhaseECadWorkbenchViewModeV1 | undefined>(
    undefined,
  );
  const sizeRangeLoad = useRef(0);
  const sizeRangeSeam = useRef<{ size: string; seamId: string } | undefined>(undefined);
  const [sizeRangeInspectedSeam, setSizeRangeInspectedSeam] = useState<{
    id: string;
    notchIssue?: string;
  }>();
  const sizeRangeReturnToBase = useRef(false);
  const sizeRangeDocuments = useMemo(
    () =>
      new Map([...sizeRangeSources].map(([size, raw]) => [size, readShirtSizeState(raw)] as const)),
    [sizeRangeSources, sizeRangeEdits],
  );
  const gradeSizeViews = useMemo(
    () => new Map([...sizeRangeDocuments].map(([size, state]) => [size, state.fixture] as const)),
    [sizeRangeDocuments],
  );

  const [authoredCallouts, setAuthoredCallouts] = useState(() => readShirtCallouts(initialFixture));
  const [activeCallout, setActiveCallout] = useState<string>();
  const [focusCallout, setFocusCallout] = useState<string>();
  const [calloutPlacement, setCalloutPlacement] = useState<CalloutPlacement>();
  const [pointsOfMeasure, setPointsOfMeasure] = useState(() => readShirtPoms(initialFixture));
  const [activePomId, setActivePomId] = useState<string>();
  const [annotationPreview, setAnnotationPreview] = useState<ShirtPom>();
  const [moveError, setMoveError] = useState('');
  const [movingPom, setMovingPom] = useState<{
    id: string;
    pieceId: string;
    from: ShirtPoint;
    view: '2d' | '3d';
    point: boolean;
    torso?: true;
  }>();
  const [finishing, setFinishing] = useState(
    () => new URLSearchParams(window.location.search).get('workspace') === 'finishing',
  );
  useEffect(() => {
    const url = new URL(window.location.href);
    if (finishing) url.searchParams.set('workspace', 'finishing');
    else url.searchParams.delete('workspace');
    if (url.href !== window.location.href)
      window.history.replaceState(window.history.state, '', url);
  }, [finishing]);
  const [finishTool, setFinishTool] = useState<
    | 'seam'
    | 'edge'
    | 'buttons'
    | 'button-stand'
    | 'zip'
    | 'hardware'
    | 'lacing'
    | 'interfacing'
    | 'tape'
    | 'boning'
    | 'label'
    | 'waistband'
    | FinishStitchMode
  >();
  const [finishLibrary, setFinishLibrary] = useState<FinishingLibraryCategory>();
  const finishLibraryTrigger = useRef<HTMLButtonElement | null>(null);
  const stitchToolTrigger = useRef<HTMLButtonElement>(null);
  const reinforcementToolTrigger = useRef<HTMLButtonElement>(null);
  const hardwareToolTrigger = useRef<HTMLButtonElement>(null);

  function openFinishLibraryFromTool(
    category: FinishingLibraryCategory,
    trigger: HTMLButtonElement | null,
  ) {
    finishLibraryTrigger.current = trigger;
    setFinishLibrary(category);
  }

  function closeFinishLibrary() {
    setFinishLibrary(undefined);
    finishLibraryTrigger.current = null;
  }
  const [bandKind, setBandKind] = useState<WaistbandKind>();
  const [bandArticle, setBandArticle] = useState<FinishMaterial>();
  const [bandDraft, setBandDraft] = useState<{
    route: ReturnType<typeof traceWaistband>;
    value: Waistband;
  }>();
  const [labelPresetValue, setLabelPresetValue] = useState(() => labelPreset('Main label'));
  const [labelLibrary, setLabelLibrary] = useState<{ value: GarmentLabel; id: string }>();
  const [labelGhost, setLabelGhost] = useState<{ pieceId: string; at: ShirtPoint }>();
  const [labelTurn, setLabelTurn] = useState<{ id: string; turn: number }>();
  const turnLabel = useRef<
    | { id: number; mark: PatternMark; center: ShirtPoint; angle: number; target: SVGGElement }
    | undefined
  >(undefined);
  const [reinforcementMode, setReinforcementMode] = useState<'interfacing' | 'tape' | 'boning'>(
    'interfacing',
  );
  const [reinforcementMenuOpen, setReinforcementMenuOpen] = useState(false);
  const [invalidReinforcementMenu, setInvalidReinforcementMenu] = useState(false);
  const [reinforcement, setReinforcement] = useState(initialReinforcement);
  const [reinforcementPreview, setReinforcementPreview] = useState<PatternMark>();
  const reinforcementDrag = useRef<
    | { id: number; start: AddedPointHit | undefined; pieceId?: string; x: number; y: number }
    | undefined
  >(undefined);
  const [hardwareMode, setHardwareMode] = useState<'hardware' | 'lacing'>('hardware');
  const [hardwareMenuOpen, setHardwareMenuOpen] = useState(false);
  const [hardwareLibrary, setHardwareLibrary] = useState<{ value: Hardware; id: string }>();
  const [hardwarePreset, setHardwarePreset] = useState(defaultHardware);
  const [hardwareGhost, setHardwareGhost] = useState<{ pieceId: string; at: ShirtPoint }>();
  const [laceFirst, setLaceFirst] = useState<LacingEdge>();
  const [laceDraft, setLaceDraft] = useState<{ id?: string; value: Lacing }>();
  const [zipLibrary, setZipLibrary] = useState<{ seamId: string; value: ZipperSettings }>();
  const [zipPreset, setZipPreset] = useState(defaultZipper);
  const [zipGroup, setZipGroup] = useState<string>();
  const [zipSelection, setZipSelection] = useState<{
    group: string;
    field: ZipperField;
    reflected: boolean;
  }>();
  const [zipPreview, setZipPreview] = useState<{ group: string; change: Partial<Zipper> }>();
  const [pendingZipOpening, setPendingZipOpening] = useState<typeof zipPreview>();
  const zipTravel = zipPreview ?? pendingZipOpening;
  const zipGesture = useRef<
    | {
        pointerId: number;
        seamId: string;
        field: ZipperField;
        pieceId: string;
        reflected: boolean;
        x: number;
        y: number;
      }
    | undefined
  >(undefined);
  const [buttonEdit, setButtonEdit] = useState<ShirtFastener>();
  const [buttonEditDraft, setButtonEditDraft] = useState<ButtonSettings>();
  const [buttonEditError, setButtonEditError] = useState('');
  const [standSettings, setStandSettings] = useState<ButtonSettings>();
  const [stitchDialogDraft, setStitchDialogDraft] = useState<StitchSettings>();
  const [buttonSettings, setButtonSettings] = useState(initialButtonSettings);
  const [buttonStand, setButtonStand] = useState<FinishEdge>();
  const [buttonGhost, setButtonGhost] = useState<ShirtFastener>();
  const [fitAfterClosure, setFitAfterClosure] = useState(false);
  const [edgePreset, setEdgePreset] = useState<EdgeFinishChoice>({
    kind: 'double-hem',
    widthMm: 10,
    foldIn3d: true,
  });
  const [edgeLibrary, setEdgeLibrary] = useState<{ edge: FinishEdge; value: EdgeFinishChoice }>();
  const [lastStitchMode, setLastStitchMode] = useState<FinishStitchMode>('topstitch');
  const [stitchMenuOpen, setStitchMenuOpen] = useState(false);
  const stitchMenuValidation = useFinishFieldValidation();
  const [stitchLibraryOpen, setStitchLibraryOpen] = useState(false);
  const [stitchSettings, setStitchSettings] = useState(initialStitchSettings);
  const [stitchNotice, setStitchNotice] = useState<{
    limit: number;
    reach: number;
    marks: PatternMark[];
  }>();
  const [quiltPieceId, setQuiltPieceId] = useState<string>();
  const [hoverQuiltPiece, setHoverQuiltPiece] = useState<string>();
  const [hoverBartack, setHoverBartack] = useState<{
    pieceId: string;
    points: readonly ShirtPoint[];
  }>();
  const [editStitchGroup, setEditStitchGroup] = useState<string>();
  const [seamLibrary, setSeamLibrary] = useState<{ seamId: string; value: SeamFinish }>();
  const [finishPreset, setFinishPreset] = useState<SeamFinish>({
    kind: 'plain-open',
    allowances: 'preset',
  });
  const [finishMessage, setFinishMessage] = useState('');
  const [finishError, setFinishError] = useState(false);
  const [gradeSelection, setGradeSelection] = useState<readonly string[] | null>([]);
  const allowanceButton = useRef<HTMLButtonElement>(null);
  const [allowanceTool, setAllowanceTool] = useState<{
    pieceId?: string;
    scope: AllowanceScope;
    pick?: AllowancePick;
  }>();
  const [allowancePanelHeight, setAllowancePanelHeight] = useState(defaultCanvasPanelHeight);
  const [allowanceDraft, setAllowanceDraft] = useState<AllowanceProfile>();
  const [allowanceMessage, setAllowanceMessage] = useState<string>();
  const [gradeLengthsOpen, setGradeLengthsOpen] = useState(false);
  const [gradeLengthPanelHeight, setGradeLengthPanelHeight] = useState(defaultCanvasPanelHeight);
  const [gradeLengthChoice, setGradeLengthChoice] = useState<{
    pieceId: string;
    edgeKey?: string;
  }>();
  const [gradeLengthPreview, setGradeLengthPreview] = useState<string>();
  const [gradeLengthDisplay, setGradeLengthDisplay] = useState<GradeLengthDisplay>('length');
  const gradeLengthButton = useRef<HTMLButtonElement>(null);
  const [gradeLengthReference, setGradeLengthReference] = useState<{
    size: string;
    fixture?: ShirtFixture;
  }>();

  function closeGradeLengths() {
    setGradeLengthsOpen(false);
    setGradeLengthChoice(undefined);
    setGradeLengthPreview(undefined);
    requestAnimationFrame(() => gradeLengthButton.current?.focus({ preventScroll: true }));
  }
  function selectGradeLength(pieceId: string, edgeKey?: string) {
    if (pieceId !== gradeLengthChoice?.pieceId) {
      focusPattern(!pieceId, pieceId || undefined, true);
    }
    setGradeLengthChoice(pieceId ? { pieceId, edgeKey } : undefined);
    setGradeLengthPreview(undefined);
  }
  const [focusedGrade, setFocusedGrade] = useState<GradeTarget & { pieceId: string }>();
  const [measuringSurface, setMeasuringSurface] = useState(false);
  const [fitMapKind, setFitMapKind] = useState<MeasurementSurfaceFitMapKindV1>();
  const [fitMapLimits, setFitMapLimits] = useState({ strain: 20, pressure: 5 });
  const [fitMapPoint, setFitMapPoint] = useState<MeasurementSurfaceAcceptedClothPointV1>();
  const clearFitMapPoint = useCallback(() => setFitMapPoint(undefined), []);
  const fittingSettingsButton = useRef<HTMLButtonElement>(null);

  function closeFitMap() {
    setFitMapKind(undefined);
    setFitMapPoint(undefined);
    fittingSettingsButton.current?.focus({ preventScroll: true });
  }
  const [surfaceName, setSurfaceName] = useState('');
  const [surfaceError, setSurfaceError] = useState('');
  const [surfaceMethod, setSurfaceMethod] = useState<'distance' | 'line' | 'torso'>('distance');
  const [torsoDraft, setTorsoDraft] = useState<ReturnType<typeof capturePomTorsoSection>>();
  const [firstSurfacePoint, setFirstSurfacePoint] = useState<PomSpatialPoint>();
  const [surfaceAnchors, setSurfaceAnchors] =
    useState<readonly [PomSpatialPoint, PomSpatialPoint]>();
  const pomSurfaceOverlay = useRef<HTMLDivElement>(null);
  const surfacePick = useRef<Parameters<MeasurementSurfaceAnnotationProjectionV1>[4]>(undefined);
  const [surfaceEndpointError, setSurfaceEndpointError] = useState('');
  const [surfaceDraftPointPreview, setSurfaceDraftPointPreview] = useState<{
    index: 0 | 1;
    point: PomSpatialPoint;
  }>();
  const dartBaseFixture = useMemo(
    () =>
      applyShirtFasteners(
        applyShirtDrawnMarks(
          applyShirtCustomSeams(applyShirtPieceEdits(baseFixture, pieceEdits), customSeams),
          patternMarks,
        ),
        fasteners,
      ),
    [baseFixture, pieceEdits, customSeams, patternMarks, fasteners],
  );
  const dartFixture = useMemo(
    () => applyShirtDarts(dartBaseFixture, darts),
    [dartBaseFixture, darts],
  );
  const plainFixture = useMemo(
    () => applyShirtElastic(dartFixture, patternMarks, elasticOperations),
    [dartFixture, patternMarks, elasticOperations],
  );
  const fixture = useMemo((): ShirtFixture => {
    const ordinary = {
      ...withFinishingCuts(plainFixture),
      chestGradeSource: sourceFixture.canonicalShirt ? sourceFixture : undefined,
    };
    return (sourceFixture.canonicalShirt || sourceFixture.gradedShirt) &&
      sourceFixture.sizeOptions.length > 1
      ? withGradeSizeGeometry(ordinary, gradeSizeViews)
      : ordinary;
  }, [plainFixture, sourceFixture, gradeSizeViews]);
  const canvasFasteners = useMemo(
    () => (finishing ? effectiveShirtFasteners(fixture) : fixture.authoredFasteners),
    [finishing, fixture],
  );
  const placketRow = useMemo(() => placketButtonRow(fixture), [fixture]);
  const zipperConstruction = useMemo(
    () =>
      new Map(
        fixture.pieces.flatMap((piece) => {
          if (!fixture.seams.some(({ zipper }) => zipper)) return [];
          const outline =
            fixture.authoredDartCuts?.get(piece.pieceId) ??
            fixture.finishingCuts?.get(piece.pieceId) ??
            shirtConstructionFeatures(fixture, piece.pieceId)?.seamAllowance?.cut ??
            piece.contours[0].vertices.map(({ pointMm }) => pointMm);
          const construction = zipperFoldConstruction(fixture, piece.pieceId, outline);
          return construction.folds.length ? [[piece.pieceId, construction] as const] : [];
        }),
      ),
    [fixture],
  );
  const allowanceOpen = Boolean(allowanceTool);
  const allowanceLayouts = useMemo(
    () =>
      new Map(
        allowanceOpen
          ? fixture.pieces.flatMap((piece) => {
              const id = piece.pieceId;
              const source = baseFixture.pieces.find(({ pieceId }) => pieceId === id);
              if (!source) return [];
              const table = baseFixture.tableProjection.pieces.find(
                ({ pieceId }) => pieceId === id,
              );
              const edit = pieceEdits[id];
              const map = edit && mapShirtPiece(source, edit);
              const sourceFeatures = shirtConstructionFeatures(baseFixture, id);
              const sewing = sourceFeatures?.seamAllowance?.sewing.map((p) => (map ? map(p) : p));
              const stations = allowanceStations(table, piece.contours[0].vertices, sewing, map);
              const fold = shirtConstructionFeatures(fixture, id)?.fold ?? undefined;
              if (stations.length < 3) return [];
              const layout = allowanceLayout(stations, fold);
              const importedCut =
                sourceFeatures?.seamAllowance ||
                table?.contours.some(({ role }) => role === 'sewing-boundary')
                  ? shirtConstructionFeatures(fixture, id)?.seamAllowance?.cut ??
                    piece.contours[0].vertices.map(({ pointMm }) => pointMm)
                  : undefined;
              return [[id, { stations, layout, fold, importedCut }] as const];
            })
          : [],
      ),
    [allowanceOpen, baseFixture, fixture, pieceEdits],
  );
  const allowancePieceId = allowanceTool?.pieceId;
  const allowancePiece = allowancePieceId ? allowanceLayouts.get(allowancePieceId) : undefined;
  const savedAllowance = allowancePieceId
    ? pieceEdits[allowancePieceId]?.allowanceProfile
    : undefined;
  const currentAllowance =
    allowanceDraft ??
    savedAllowance ??
    (allowancePiece &&
      initialAllowanceProfile(
        allowancePiece.layout,
        allowancePieceId ? pieceEdits[allowancePieceId]?.allowanceMm : undefined,
        allowancePiece.importedCut,
      ));
  const allowanceBlocker = !allowancePieceId
    ? undefined
    : !allowancePiece
      ? 'This piece has no closed outline to add an allowance to.'
      : fixture.authoredFinishes?.has(allowancePieceId)
        ? 'Remove the edge finish to edit this allowance.'
        : fixture.authoredDartCuts?.has(allowancePieceId)
          ? 'Turn off dart blending or remove the Keep edge dart to edit this allowance.'
          : undefined;
  const allowanceProjection = useMemo(() => {
    if (!allowancePiece || !allowanceDraft || allowanceBlocker) return;
    try {
      return {
        cut: projectAllowance(allowancePiece.stations, allowanceDraft, allowancePiece.fold).cut,
      };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [allowancePiece, allowanceDraft, allowanceBlocker]);

  function closeAllowanceTool() {
    setAllowanceTool(undefined);
    setAllowanceDraft(undefined);
    setAllowanceMessage(undefined);
    requestAnimationFrame(() => allowanceButton.current?.focus({ preventScroll: true }));
  }
  function chooseAllowanceTarget(pieceId?: string, pick?: AllowancePick) {
    if (allowanceDraft && pieceId !== allowancePieceId) return;
    setAllowanceTool({
      pieceId: pieceId || undefined,
      scope: pick?.kind ?? allowanceTool?.scope ?? 'piece',
      pick,
    });
    if (pieceId && pieceId !== allowancePieceId) focusPattern(false, pieceId, true);
    setAllowanceMessage(undefined);
  }
  function editAllowanceDraft(profile: AllowanceProfile) {
    setAllowanceDraft(profile);
    setAllowanceMessage(undefined);
  }
  function saveAllowanceProfile(profile?: AllowanceProfile) {
    if (
      !allowancePieceId ||
      !allowancePiece ||
      (profile && (allowanceBlocker || !allowanceProjection?.cut))
    )
      return;
    const source = baseFixture.pieces.find(({ pieceId }) => pieceId === allowancePieceId);
    if (!source) return;
    const edit =
      pieceEdits[allowancePieceId] ??
      defaultPieceEdit(
        source,
        patternToolLabels.get(allowancePieceId) ??
          fixture.pieceDisplayNames.get(allowancePieceId) ??
          allowancePieceId,
      );
    const foldEdges = allowancePiece.layout.foldEdges.slice();
    for (const edge of profile?.foldEdges ?? []) {
      if (!foldEdges.some(({ from, to }) => from === edge.from && to === edge.to))
        foldEdges.push(edge);
    }
    try {
      savePieceEdit(allowancePieceId, {
        ...edit,
        allowanceProfile: profile && {
          ...profile,
          foldEdges: foldEdges.length ? foldEdges : undefined,
        },
      });
      setAllowanceDraft(undefined);
      setAllowanceMessage(undefined);
    } catch (reason) {
      setAllowanceMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const cuttingOutlines = useMemo(
    () =>
      new Map(
        fixture.pieces.flatMap(({ pieceId }) => {
          const outline =
            zipperConstruction.get(pieceId)?.outline ??
            fixture.authoredDartCuts?.get(pieceId) ??
            fixture.finishingCuts?.get(pieceId) ??
            shirtGeneratedCut(fixture, pieceId);
          return outline ? [[pieceId, outline] as const] : [];
        }),
      ),
    [fixture, zipperConstruction],
  );
  const laceReadings = useMemo(() => {
    if (!laceDraft) return;
    try {
      return { rows: lacingRowMeasurements(fixture, laceDraft.value, cuttingOutlines) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [fixture, laceDraft, cuttingOutlines]);
  const preFold = usePreFold(fixture, patternMarks, writePatternMarks);
  const pieceMesh = usePieceTools(fixture, patternMarks, writePatternMarks);
  const iron = useIron(fixture, patternMarks, writePatternMarks);
  const foldTool = useClothFoldTool(fixture, patternMarks, cuttingOutlines, writePatternMarks);
  const collarFall = useCollarFall(fixture, patternMarks, writePatternMarks);
  const displayedSeamSides = useMemo(
    () => new Map(fixture.seams.map((seam) => [seam.id, shirtSeamDisplaySides(fixture, seam)])),
    [fixture],
  );
  const elastic = useElasticTool(fixture, patternMarks, elasticOperations, writeElastic);
  const [elasticMenuOpen, setElasticMenuOpen] = useState(false);
  const canvasSew = useCanvasSewing(fixture, applySewing, notchOutline, (seamId) => {
    const index = fixture.seams.findIndex(({ id }) => id === seamId);
    if (index < 0) return;
    selectSeam(index);
    requestAnimationFrame(() =>
      canvasSurface.current?.querySelector<HTMLElement>('[data-canvas-seam-actions]')?.focus(),
    );
  });
  const {
    display,
    finishView,
    unit: canvasUnits,
    setDisplay,
    setFinishView,
    setUnit: setCanvasUnits,
  } = useCanvasViewOptions();
  const pomLength = (mm: number) =>
    formatPatternImportDxfPhaseEMeasurementValueV1(mm, canvasUnits).formatted;
  const [cutVisibility, setCutVisibility] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const defaultCutVisible = display.allowance && (!finishing || finishView.allowances);
  const cutVisible = (id: string) =>
    (!finishing ? cutVisibility.get(id) : undefined) ?? defaultCutVisible;
  function notchOutline(pieceId: string) {
    return cutVisible(pieceId)
      ? cuttingOutlines.get(pieceId)
      : shirtStitchingContour(fixture, pieceId);
  }
  const changeCanvasDisplay = (next: typeof display) => {
    if (next.allowance !== display.allowance) setCutVisibility(new Map());
    setDisplay(next);
  };
  const measure = useCanvasMeasure(
    fixture,
    canvasUnits,
    setCanvasUnits,
    saveCanvasPom,
    (id) => {
      const piece = fixture.pieces.find(({ pieceId }) => pieceId === id);
      if (!piece) return [];
      const sewing = shirtStitchingContour(fixture, id);
      const cut = cuttingOutlines.get(id) ?? pomOutlinePoints(fixture, piece, 'cut');
      return [
        ...(cut && (cutVisible(id) || !sewing) ? [{ id: 'pom:cut', points: cut }] : []),
        ...(sewing ? [{ id: 'pom:sewing', points: sewing }] : []),
      ];
    },
    () => canvasSurface.current,
    canvasUnits,
  );
  const activePom = pointsOfMeasure.find(({ id }) => id === activePomId);
  const showPomSheet = techPackOpen && techPackTab === 'measurements';
  const showCalloutSheet = techPackOpen && techPackTab === 'callouts';
  const dockedTechPack = showPomSheet || showCalloutSheet;
  const callouts = useMemo(() => {
    if (authoredCallouts) return authoredCallouts;
    const legacy = patternCallouts(patternMarks);
    return legacy.length ? legacy : demoCallouts(fixture);
  }, [authoredCallouts, patternMarks, fixture]);
  const annotations = useMemo(() => {
    const notes = callouts.flatMap((note, index): ShirtPom[] =>
      note.anchor && (showCalloutSheet || !techPackOpen)
        ? [
            {
              id: calloutKey(note.id),
              code: String(index + 1),
              name: note.text,
              parts: [],
              pin: note.anchor,
            },
          ]
        : [],
    );
    const rows = [...pointsOfMeasure, ...notes];
    return annotationPreview
      ? rows.map((row) => (row.id === annotationPreview.id ? annotationPreview : row))
      : rows;
  }, [callouts, showCalloutSheet, techPackOpen, pointsOfMeasure, annotationPreview]);
  const showsAnnotation = useCallback(
    (id: string) => (isCalloutKey(id) ? display.callouts : display.measurements),
    [display.callouts, display.measurements],
  );
  const showsAnnotationIn3D = useCallback(
    (id: string) => (isCalloutKey(id) ? display.callouts3D : display.measurements3D),
    [display.callouts3D, display.measurements3D],
  );
  const activeAnnotation =
    activeCallout && (showCalloutSheet || !techPackOpen) ? calloutKey(activeCallout) : activePomId;

  const pomPatternReadings = useMemo(() => {
    const readings = new Map<string, NonNullable<ReturnType<typeof evaluateShirtPom>>>();
    for (const pom of annotations) {
      const reading = evaluateShirtPom(fixture, pom, fixture.projection.sizeToken);
      if (reading) readings.set(pom.id, reading);
    }
    return readings;
  }, [annotations, fixture]);
  const activePomReading = activePomId ? pomPatternReadings.get(activePomId) : undefined;
  const visiblePomPaths = useMemo(() => {
    const byPiece = new Map<
      string,
      { pom: ShirtPom; points: readonly ShirtPoint[]; partIndex?: number }[]
    >();
    for (const pom of annotations) {
      if (!isCalloutKey(pom.id) && techPackOpen && !showPomSheet) continue;
      const pin = pom.pin && evaluateShirtPomPin(fixture, pom.pin, fixture.projection.sizeToken);
      const spatial = pom.spatial?.size === fixture.projection.sizeToken ? pom.spatial : undefined;
      const segments: { pieceId: string; points: readonly ShirtPoint[]; partIndex?: number }[] = [
        ...(pomPatternReadings.get(pom.id)?.segments.map((segment, partIndex) => ({
          ...segment,
          partIndex: pom.torsoSection ? undefined : partIndex,
        })) ?? []),
        ...(pin && pom.pin ? [{ pieceId: pom.pin.pieceId, points: [pin] }] : []),
        ...(spatial
          ? [spatial.from, spatial.to].map(({ pieceId, at }) => ({ pieceId, points: [at] }))
          : []),
      ];
      for (const { pieceId, points, partIndex } of segments) {
        const paths = byPiece.get(pieceId) ?? [];
        paths.push({ pom, points, partIndex });
        byPiece.set(pieceId, paths);
      }
    }
    return byPiece;
  }, [annotations, pomPatternReadings, showPomSheet, techPackOpen, fixture]);
  const markTool = useNotchMarkTool(
    fixture,
    patternMarks,
    (marks, selected) => {
      writePatternMarks(marks);
      setSelectedMarkId(selected?.id);
      if (selected) selectPiece(selected.pieceId);
    },
    (mark) => selectWorkbenchMark(mark.pieceId, mark.id),
    notchOutline,
    closeNotchTool,
    () => beginMarkTool('mark'),
  );
  function selectCanvasNotch(id: string) {
    const notch = canvasNotches.get(id);
    if (!notch) return;
    setEditingGraphicId(undefined);
    setSelectedFastenerId(undefined);
    setSelectedBackPleatId(undefined);
    setZipGroup(undefined);
    setZipSelection(undefined);
    setNotchLinkId(undefined);
    if (seamMode === 'single') clearSeamFocus();
    finishingPick.clear();
    const mark = markTool.mode === 'notch' && patternMarks.find((entry) => entry.id === id);
    if (mark) markTool.select(mark);
    else {
      selectPiece(notch.pieceId);
      setSelectedMarkId(id);
    }
  }
  const [markToolMenuOpen, setMarkToolMenuOpen] = useState(false);
  const notchToolTrigger = useRef<HTMLButtonElement>(null);
  const notchDock = useRef<HTMLDivElement>(null);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [finishCheckOpen, setFinishCheckOpen] = useState(false);
  const [seamLengthCheckOpen, setSeamLengthCheckOpen] = useState(false);
  const seamLengthCheckButton = useRef<HTMLButtonElement>(null);
  const sleeveCapEntry = useRef<HTMLButtonElement>(null);
  const sleeveCapFromSeam = useRef<string>(undefined);
  const [capSelection, setCapSelection] = useState<CapReviewSelection>();
  const [capLink, setCapLink] = useState<{
    seamId: string;
    selection: CapReviewSelection;
    trace: boolean;
  }>();
  const [capPanelHeight, setCapPanelHeight] = useState(defaultCanvasPanelHeight);
  const [seamRepairPreview, setSeamRepairPreview] = useState<SeamRepairPreview>();
  const [seamRepairNotice, setSeamRepairNotice] = useState<{ message: string; error?: true }>();

  function closeSeamLengthCheck() {
    setSizeRangeInspectedSeam(undefined);
    setCapSelection(undefined);
    setCapLink(undefined);
    sleeveCapFromSeam.current = undefined;
    setSeamLengthCheckOpen(false);
    setSeamRepairPreview(undefined);
    setSeamRepairNotice(undefined);
    requestAnimationFrame(() => seamLengthCheckButton.current?.focus({ preventScroll: true }));
  }
  const [seamLengthPanelHeight, setSeamLengthPanelHeight] = useState(defaultCanvasPanelHeight);
  const [seamLengthUnit, setSeamLengthUnit] = useState<SeamLengthUnit>('mm');
  const [seamLengthLimits, setSeamLengthLimits] = useState(defaultSeamLengthLimits);
  const seamLengthValue = seamLengthLimits[seamLengthUnit];
  const seamLengthLimit = Number(seamLengthValue);
  const validSeamLengthLimit =
    seamLengthValue.trim() !== '' && Number.isFinite(seamLengthLimit) && seamLengthLimit >= 0;
  const skippedSeams = useMemo(
    () => effectiveSkippedSeams(fixture.seams, requestedSkips),
    [fixture.seams, requestedSkips],
  );
  const fitAssembly = useMemo(
    () => fittingAssembly(fixture, skippedSeams),
    [fixture, skippedSeams],
  );
  const {
    measured: seamLengths,
    unavailable: unavailableSeamLengths,
    unverifiedPieces: unverifiedStitchPieces,
    unverifiedPieceIds: unverifiedStitchIds,
  } = useMemo(
    () =>
      seamLengthCheckOpen
        ? seamLengthDiagnostics(fixture, fitAssembly)
        : { measured: [], unavailable: [], unverifiedPieces: [], unverifiedPieceIds: [] },
    [fixture, fitAssembly, seamLengthCheckOpen],
  );
  const capOpen = Boolean(seamLengthCheckOpen && capSelection);
  const capCanvasSelection = seamLengthCheckOpen ? capSelection ?? capLink?.selection : undefined;
  const capTrace = capOpen || Boolean(capLink?.trace);
  const capCanvasActive = Boolean(capCanvasSelection);
  const capReviews = useMemo(
    () => (capCanvasActive ? sleeveCapReviews(fixture, seamLengths) : []),
    [capCanvasActive, fixture, seamLengths],
  );
  const capSectors =
    capTrace && capCanvasSelection ? capReviewSelection(capReviews, capCanvasSelection) : undefined;
  const capPieces =
    capSectors && new Set(capSectors.flatMap(({ runs }) => runs.map(({ pieceId }) => pieceId)));
  const seamLengthWarnings = useMemo(
    () =>
      validSeamLengthLimit
        ? seamLengthOutsideTolerance(seamLengths, seamLengthUnit, seamLengthLimit)
        : [],
    [seamLengths, seamLengthUnit, seamLengthLimit, validSeamLengthLimit],
  );
  const notchChecks = useMemo(() => seamLengths.filter(({ notches }) => notches), [seamLengths]);
  const checkedSeamSides = useMemo(
    () =>
      seamLengthCheckOpen
        ? new Map(seamLengths.map(({ seam, sides }) => [seam.id, sides]))
        : undefined,
    [seamLengthCheckOpen, seamLengths],
  );
  const seamLengthWarningIds = useMemo(
    () =>
      new Set(
        [
          ...seamLengthWarnings,
          ...notchChecks.filter(
            (entry) =>
              validSeamLengthLimit && hasNotchWarning(entry, seamLengthUnit, seamLengthLimit),
          ),
        ].map(({ seam }) => seam.id),
      ),
    [seamLengthWarnings, notchChecks, validSeamLengthLimit, seamLengthUnit, seamLengthLimit],
  );
  const spanRepairs = useMemo((): SeamSpanRepair[] => {
    if (!seamLengthCheckOpen) return [];
    const neck = suggestDraftNecklineRepair(fixture, seamLengths);
    return [
      ...suggestSleeveCapRepairs(fixture, seamLengths).map((cap) => ({
        ...cap,
        kind: 'cap' as const,
      })),
      ...(neck ? [{ ...neck, kind: 'neckline' as const }] : []),
      ...suggestDraftArmholeMarkRepairs(fixture, seamLengths).map((repair) => ({
        ...repair,
        kind: 'armhole-marks' as const,
      })),
    ].map((repair) => ({
      ...repair,
      label: fixture.pieceDisplayNames.get(repair.pieceId) ?? repair.pieceId,
    }));
  }, [fixture, seamLengths, seamLengthCheckOpen]);
  const stitchRepairs = useMemo(
    () =>
      unverifiedStitchIds.map((pieceId) => ({
        pieceId,
        label: fixture.pieceDisplayNames.get(pieceId) ?? pieceId,
        choices: stitchLineChoices(baseFixture, pieceId),
      })),
    [fixture, baseFixture, unverifiedStitchIds],
  );
  const previewSpan =
    seamRepairPreview &&
    seamRepairPreview.kind !== 'stitch' &&
    spanRepairs.find(
      ({ pieceId, kind }) =>
        pieceId === seamRepairPreview.pieceId && kind === seamRepairPreview.kind,
    );
  const previewStitch =
    seamRepairPreview?.kind === 'stitch' &&
    stitchRepairs.find(({ pieceId }) => pieceId === seamRepairPreview.pieceId)?.choices[
      seamRepairPreview.option
    ];
  const stitchDraft = useMemo(() => {
    if (!previewStitch || seamRepairPreview?.kind !== 'stitch') return;
    const { pieceId } = seamRepairPreview;
    try {
      const geometry = withWorkspaceBoundary(
        workspacePattern,
        baseFixture,
        stitchLineBoundaryEdit(pieceId, previewStitch),
      );
      const projected = applyShirtPieceEdits(
        applyWorkspacePattern(sourceFixture, geometry),
        pieceEdits,
      );
      const outline = shirtStitchingContour(projected, pieceId);
      if (!outline) throw new Error('The stitch line could not be projected onto this piece.');
      return { geometry, outline };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [baseFixture, pieceEdits, previewStitch, seamRepairPreview, sourceFixture, workspacePattern]);
  const previewSpanSides = useMemo(
    () =>
      previewSpan
        ? previewSpan.seams.flatMap((entry) => shirtSeamDisplaySides(fixture, entry).flat())
        : [],
    [fixture, previewSpan],
  );
  const [finishKeyOpen, setFinishKeyOpen] = useState(false);
  const issues = useMemo(
    () => (finishing ? finishingIssues(fixture, canvasUnits) : []),
    [fixture, finishing, canvasUnits],
  );
  const matchingGroups = useMemo(
    () => (finishCheckOpen ? matchingSeamGroups(fixture) : []),
    [finishCheckOpen, fixture],
  );
  const differenceLabels = useMemo(
    () => seamDifferences(fixture, display.seams, canvasUnits),
    [display.seams, fixture, canvasUnits],
  );
  const mixedFabrics = useMemo(() => hasMixedSheetFabrics(fitAssembly), [fitAssembly]);
  const hasSewing =
    fixture.seams.length > 0 ||
    patternMarks.some(({ lacing }) => lacing) ||
    Boolean(fixture.authoredDarts?.length || fixture.authoredElastic?.length);
  const dartCanvasOutline = (pieceId: string) =>
    notchOutline(pieceId) ??
    fixture.authoredDartCuts?.get(pieceId) ??
    fixture.pieces
      .find((piece) => piece.pieceId === pieceId)
      ?.contours[0].vertices.map(({ pointMm }) => pointMm) ??
    [];
  const artwork = useShirtArtwork(fixture);
  const patternToolLabels = useMemo(
    () => new Map(artwork.pieces.map(({ pieceId, label }) => [pieceId, label])),
    [artwork.pieces],
  );
  const dartTool = useDartTool(
    dartBaseFixture,
    fixture,
    darts,
    writeDarts,
    dartCanvasOutline,
    prepareDartRotation,
    () => requestAnimationFrame(() => canvasSurface.current?.focus({ preventScroll: true })),
    patternToolLabels,
    findDartSnap,
  );
  const closedDartDisplay = display.closedDarts && !dartTool.mode;
  const closedDartId = dartTool.closedId;
  const dartPreviews = useMemo(() => {
    const previews = new Map<string, NonNullable<ReturnType<typeof closedDartPreview>>>();
    if (!closedDartDisplay && !closedDartId) return previews;
    const pieceIds = new Set(
      fixture.authoredDarts?.flatMap(({ dart }) =>
        closedDartId && dart.id !== closedDartId ? [] : [dart.pieceId],
      ),
    );
    for (const pieceId of pieceIds) {
      const shown = (!finishing ? cutVisibility.get(pieceId) : undefined) ?? defaultCutVisible;
      const outline =
        (shown ? cuttingOutlines.get(pieceId) : shirtStitchingContour(fixture, pieceId)) ??
        fixture.authoredDartCuts?.get(pieceId) ??
        fixture.pieces
          .find((piece) => piece.pieceId === pieceId)
          ?.contours[0].vertices.map(({ pointMm }) => pointMm);
      if (!outline) continue;
      const preview = closedDartPreview(fixture, pieceId, outline, closedDartId);
      if (preview) previews.set(pieceId, preview);
    }
    return previews;
  }, [
    closedDartDisplay,
    closedDartId,
    cutVisibility,
    cuttingOutlines,
    defaultCutVisible,
    finishing,
    fixture,
  ]);
  const displayedPieceFeatures = useMemo(() => {
    const hideDart = closedDartDisplay || Boolean(dartTool.closedId);
    const cleanup = new Map<string, { at: ShirtPoint; text: string; landmark: boolean }[]>();
    for (const mark of patternMarks) {
      const landmark = mark.placementKind === 'landmark';
      if (!mark.garmentLabel && !mark.hardware && !landmark) continue;
      const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
      const at = piece && markPath(fixture, mark)[0];
      if (!piece || !at) continue;
      const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
      const text = mark.garmentLabel
        ? mark.garmentLabel.words || mark.garmentLabel.kind
        : landmark
          ? mark.text || 'Landmark'
          : mark.hardware!.kind + ' ' + mark.hardware!.sizeMm + ' mm';
      const entries = cleanup.get(key) ?? [];
      entries.push({ at, text, landmark });
      cleanup.set(key, entries);
    }
    const row = fixture.panelLayout?.buttonRow;
    const placketDrills =
      finishing && row && canonicalPlacketFasteners(fixture).length
        ? new Set([row.button, row.hole].flatMap((id) => canonicalPlacketMarks(fixture, id)))
        : undefined;
    const fastenerMarks = finishing ? fixture.projectedFastenerMarks : undefined;
    if (
      !hideDart &&
      !cleanup.size &&
      !fixture.authoredEdgeStitches?.size &&
      !placketDrills &&
      !fastenerMarks &&
      (!finishing || finishView.stitches) &&
      !collarFall.stitchKey
    )
      return fixture.pieceFeatures;
    return new Map(
      [...fixture.pieceFeatures].map(([key, features]) => [
        key,
        {
          ...features,
          drills:
            placketDrills || fastenerMarks
              ? features.drills.filter(
                  (mark) => !placketDrills?.has(mark) && !fastenerMarks?.has(mark),
                )
              : features.drills,
          pointMarks: features.pointMarks?.filter(
            ({ at, kind }) =>
              kind !== 'point-only' ||
              !cleanup
                .get(key)
                ?.some(
                  (entry) =>
                    entry.landmark && Math.hypot(entry.at.x - at.x, entry.at.y - at.y) < 1e-5,
                ),
          ),
          textMarks: features.textMarks?.filter(
            ({ at, text }) =>
              !cleanup
                .get(key)
                ?.some(
                  (entry) =>
                    entry.text === text && Math.hypot(entry.at.x - at.x, entry.at.y - at.y) < 1e-5,
                ),
          ),
          internal: features.internal.filter(
            (mark) =>
              (key !== collarFall.stitchKey || !collarFall.onStitch(mark)) &&
              !fastenerMarks?.has(mark) &&
              !mark.label?.startsWith(EDGE_FINISH_STITCH_PREFIX) &&
              (!hideDart ||
                (mark.label !== 'draft-cad:dart' && mark.label !== 'draft-cad:fish-eye')) &&
              (!finishing || finishView.stitches || !mark.label?.startsWith('Topstitch')),
          ),
        },
      ]),
    );
  }, [
    closedDartDisplay,
    collarFall.onStitch,
    collarFall.stitchKey,
    dartTool.closedId,
    fixture,
    finishView.stitches,
    finishing,
    patternMarks,
  ]);
  const [dartMenuOpen, setDartMenuOpen] = useState(false);
  const cutTool = useCutTool(fixture, cutPiece, cutBlocker, cutGuidesFor, notchOutline);
  const [cutMenuOpen, setCutMenuOpen] = useState(false);
  const fullness = useFullness(
    fixture,
    applyFullness,
    editableCanvasBoundaries,
    notchOutline,
    validateFullness,
    () => requestAnimationFrame(() => canvasSurface.current?.focus({ preventScroll: true })),
  );
  const [fullnessMenuOpen, setFullnessMenuOpen] = useState(false);
  const fullnessButton = useRef<HTMLButtonElement>(null);
  const edgeHint = cutTool.edgeHint ?? fullness.edgeHint ?? elastic.edgeHint;
  const gradeSizes = useMemo(
    () =>
      Array.from(
        new Set(Array.from(fixture.gradeContours.values()).flatMap((sizes) => [...sizes.keys()])),
      ),
    [fixture.gradeContours],
  );
  const gradeOptions = gradeSizes.filter((size) => size !== fixture.projection.sizeToken);
  const gradeLengthPieces = useMemo(
    () =>
      new Map(
        gradeLengthsOpen
          ? fixture.pieces.map((piece) => [piece.pieceId, gradedLengthEdges(fixture, piece)])
          : [],
      ),
    [fixture, gradeLengthsOpen],
  );
  const gradeLengthPiece = gradeLengthChoice && gradeLengthPieces.get(gradeLengthChoice.pieceId);
  const gradeLengthEdge = gradeLengthPiece?.edges.find(
    ({ key }) => key === gradeLengthChoice?.edgeKey,
  );
  const gradeLengthBaseSize = fixture.projection.sizeToken;
  const needsGradeLengthReference =
    gradeLengthsOpen && gradeOptions.length > 0 && !fixture.gradedFusingSources.size;
  const gradeLengthReferencePending =
    needsGradeLengthReference && gradeLengthReference?.size !== gradeLengthBaseSize;
  useEffect(() => {
    if (!gradeLengthReferencePending) return;
    const controller = new AbortController();
    void loadShirtSampleFiles(controller.signal)
      .then((source) => readShirtPatternSource(source, gradeLengthBaseSize))
      .then(({ fixture }) => {
        if (!controller.signal.aborted)
          setGradeLengthReference({ size: gradeLengthBaseSize, fixture });
      })
      .catch(() => {
        if (!controller.signal.aborted) setGradeLengthReference({ size: gradeLengthBaseSize });
      });
    return () => controller.abort();
  }, [gradeLengthReferencePending, gradeLengthBaseSize]);
  const gradeLengthFixture = useMemo(
    () =>
      needsGradeLengthReference &&
      gradeLengthReference?.fixture &&
      gradeLengthReference.size === gradeLengthBaseSize
        ? recoverGradedLengthSources(fixture, gradeLengthReference.fixture)
        : fixture,
    [fixture, gradeLengthBaseSize, gradeLengthReference, needsGradeLengthReference],
  );
  const gradeLengths = useMemo(
    () =>
      gradeLengthEdge && !gradeLengthReferencePending
        ? gradedLengthRows(gradeLengthFixture, gradeLengthEdge, pomSizes(fixture))
        : [],
    [fixture, gradeLengthFixture, gradeLengthReferencePending, gradeLengthEdge],
  );
  const selectedBaseGradeLength = gradeLengths.find(({ size }) => size === gradeLengthBaseSize);
  const previewGradeLength = gradeLengths.find(
    (row) => row.size === gradeLengthPreview && row.mm !== undefined,
  );
  const visibleGrades = gradeOptions.filter(
    (size) => gradeSelection === null || gradeSelection.includes(size),
  );
  function toggleGrades() {
    setGradeSelection(visibleGrades.length ? [] : null);
  }
  function showGrade(size: string) {
    setGradeSelection((prior) =>
      prior === null || prior.includes(size) ? prior : [...prior, size],
    );
  }
  const gradeColors = ['#7150a2', '#137195', '#202020', '#a34028', '#34744a'];
  const gradeColor = (size: string) => gradeColors[gradeSizes.indexOf(size) % gradeColors.length];
  const fastenerTool = useFastenerTool(fixture, (fastener) =>
    updateFasteners([...fasteners, fastener]),
  );
  const canvasSpecs = useCanvasSpecs(fixture, (mark) => {
    if (mark.mode === 'callout' && calloutPlacement?.view === '2d') {
      const at = mark.points[0];
      if (!at) throw new Error('Pick a point on a pattern piece.');
      saveCalloutPlacement(calloutPlacement.id, { kind: 'inside', pieceId: mark.pieceId, at });
      return;
    }

    if (mark.mode === 'cut-fold' && fixture.allowanceProfiles?.has(mark.pieceId))
      throw new Error('Restore the original seam allowance before changing the cut-on-fold edge.');
    if (mark.stitchMm) assertInternalGeometry(fixture, mark);
    const prior =
      mark.mode === 'grainline'
        ? patternMarks.filter((item) => item.pieceId !== mark.pieceId || item.mode !== 'grainline')
        : patternMarks;
    writePatternMarks([...prior, mark]);
    if (mark.stitchMm) setSelectedMarkId(mark.id);
  });
  const [drawingTopstitch, setDrawingTopstitch] = useState(false);
  const [sewingContourPiece, setSewingContourPiece] = useState<string>();
  const [fusingZone, setFusingZone] = useState<{
    pieceId: string;
    settings: ShirtInterfacing;
    rings: readonly (readonly ShirtPoint[])[];
  }>();
  const [fusingPanelPieceId, setFusingPanelPieceId] = useState<string>();
  const [fusingZoneCanvas, setFusingZoneCanvas] = useState<ShirtFusingZoneCanvas>();
  const [fusingEdges, setFusingEdges] = useState<{ pieceId: string; edges: readonly number[] }>();
  const [fusingPreview, setFusingPreview] = useState<ShirtFusingPreview>();
  const [drawingSnap, setDrawingSnap] = useState<DrawingSnap>();
  const snapTargets = useMemo(
    () =>
      drawingSnapTargets(
        fixture,
        patternMarks,
        (id) => (!finishing ? cutVisibility.get(id) : undefined) ?? defaultCutVisible,
        cuttingOutlines,
      ),
    [fixture, patternMarks, cutVisibility, finishing, defaultCutVisible, cuttingOutlines],
  );
  const dartSnapTargets = useMemo(
    () => dartDrawingSnapTargets(dartBaseFixture, snapTargets),
    [dartBaseFixture, snapTargets],
  );
  function findDartSnap(...[event, pieceId, scope, accepts]: Parameters<FindDartSnap>) {
    return nearestDrawingSnap(event, dartSnapTargets[scope], pieceId, undefined, accepts);
  }
  function findDrawingSnap(event: SnapPointer, pieceId?: string) {
    if (fusingZone)
      return nearestDrawingSnap(event, snapTargets, fusingZone.pieceId, fusingZone.rings);
    return nearestDrawingSnap(event, snapTargets, pieceId);
  }
  const internalDrawing = useInternalDrawing(
    fixture,
    (mark) => {
      if (fusingZone) {
        const current = fixture.pieces.find(({ pieceId }) => pieceId === fusingZone.pieceId);
        if (!current || !fusingZoneCanvas || mark.pieceId !== fusingZone.pieceId || !focusedCut)
          throw new Error('Draw the fusing zone inside the selected piece.');
        const points = mark.points.map((point) => ({
          ...fromPieceFraction(current, point),
          corner: true,
        }));
        if (points.length > SPLINE_MAX_POINTS)
          throw new Error('Use up to ' + SPLINE_MAX_POINTS + ' points for a fusing zone.');
        const currentZone = shirtFuseZone(fusingZone.settings.shape);
        const previous =
          currentZone &&
          (isSplineZone(currentZone) ? currentZone : splineZone(zonePoints(currentZone)));
        const zone = previous
          ? { ...previous, islands: [...previous.islands, { points }] }
          : { spline: { points }, holes: [], islands: [] };
        const interfacing: ShirtInterfacing = {
          ...fusingZone.settings,
          shape: { mode: 'zone', zone },
        };
        projectShirtInterfacing(interfacing, focusedCut, 1, focusedFusingSource);
        fusingZoneCanvas.bus.commit(
          mark.pieceId,
          currentZone,
          undefined,
          previous ? `island:${previous.islands.length}` : 'main',
        );
        fusingZoneCanvas.onChange(zone);
        setFusingZone(undefined);
        internalDrawing.begin();
        return;
      }
      if (sewingContourPiece) {
        const draftPiece = workspacePattern.pieces.find(({ id }) => id === sewingContourPiece);
        const base = baseFixture.pieces.find(({ pieceId }) => pieceId === sewingContourPiece);
        if (!draftPiece || !base || mark.pieceId !== sewingContourPiece)
          throw new Error('Draw the sewing contour on the selected pattern.');
        const sewing = mark.points.map((point) => fromPieceFraction(base, point));
        if (!ringStrictlyInside(sewing, draftPiece.outline))
          throw new Error('Keep the sewing contour inside the cut edge.');
        updateWorkspacePattern({
          ...workspacePattern,
          pieces: workspacePattern.pieces.map((entry) =>
            entry === draftPiece ? { ...entry, sewing } : entry,
          ),
        });
        setSewingContourPiece(undefined);
        internalDrawing.begin();
        return;
      }
      if (finishTool === 'boning') {
        commitReinforcement({
          ...mark,
          reinforcement: {
            kind: 'Boning',
            article: reinforcement.articles?.boning,
            widthMm: reinforcement.channelMm,
            color: '#645c55',
          },
        });
        internalDrawing.begin('line');
        return;
      }
      const finished =
        finishTool === 'stitch-line'
          ? {
              ...mark,
              stitchMm: stitchSettings.stitchMm,
              stitchFinish: { ...stitchSettings.finish, technique: 'Stitch line' as const },
            }
          : drawingTopstitch
            ? { ...mark, stitchMm: 3 }
            : mark;
      writePatternMarks([...patternMarks, finished]);
      setSelectedMarkId(mark.id);
    },
    !finishing || finishTool === 'stitch-line' || finishTool === 'boning',
    findDrawingSnap,
    fusingZone,
  );
  const outlineDrawing = useDrawPatternOutline(addCanvasPiece, findDrawingSnap);
  function addCanvasPiece(piece: WorkspacePatternPiece) {
    appendCanvasPieces([piece]);
  }
  function appendCanvasPieces(pieces: readonly WorkspacePatternPiece[]) {
    const taken = new Set(fixture.pieceDisplayNames.values());
    const additions = pieces.map((piece) => {
      let name = piece.name;
      for (let suffix = 2; taken.has(name); suffix++) name = `${piece.name} ${suffix}`;
      taken.add(name);
      return { ...piece, name };
    });
    updateWorkspacePattern({
      ...workspacePattern,
      pieces: [...workspacePattern.pieces, ...additions],
    });
  }
  const workspaceIdentity = shirtWorkspaceIdentity(fixture);
  const [markMode, setMarkMode] = useState<PatternMarkMode>();
  const shapes = useCanvasShapes(addCanvasPiece, findDrawingSnap);
  function editableCanvasBoundaries(target: SVGGElement): readonly CanvasBoundary[] {
    return visiblePatternBoundaries(target.dataset.cadZeroConnectPiece);
  }
  function visiblePatternBoundaries(id?: string): readonly CanvasBoundary[] {
    const piece = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === id);
    if (!piece) return [];
    const cut = piece.contours.find(({ role }) => role === 'cut-boundary')!;
    const sewn = piece.contours.find(({ role }) => role === 'sewing-boundary');
    const showCut = cutVisible(piece.pieceId);
    const cutPath = cuttingOutlines.get(piece.pieceId);
    const stitchPath = shirtStitchingContour(fixture, piece.pieceId);
    const sewing = sewn && {
      id: sewn.contourId,
      role: 'sewing-boundary' as const,
      points: sewn.vertices.map(({ pointMm }) => pointMm),
    };
    const cutPoints = cut.vertices.map(({ pointMm }) => pointMm);
    const matches = (a: readonly ShirtPoint[], b: readonly ShirtPoint[]) =>
      a.length === b.length && a.every((point, index) => sameCutPoint(point, b[index]!));
    const stitchIsCutSource = stitchPath && matches(stitchPath, cutPoints);
    const displayedSewing =
      stitchPath && (cutPath || !showCut)
        ? {
            id: stitchIsCutSource ? cut.contourId : sewing?.id ?? cut.contourId,
            role: 'sewing-boundary' as const,
            points: stitchPath,
            sourceRole: stitchIsCutSource ? ('cut-boundary' as const) : undefined,
            readOnly: !stitchIsCutSource && (!sewing || !matches(stitchPath, sewing.points)),
          }
        : sewing;
    return [
      ...(showCut || !displayedSewing
        ? [
            {
              id: cut.contourId,
              role: 'cut-boundary' as const,
              points: cutPath ?? cutPoints,
              readOnly: Boolean(cutPath),
            },
          ]
        : []),
      ...(displayedSewing ? [displayedSewing] : []),
    ];
  }
  const addPoint = useAddPointTool(
    fixture,
    patternMarks,
    insertCanvasPoint,
    addLineFromPoint,
    editableCanvasBoundaries,
  );
  const [pointMenuOpen, setPointMenuOpen] = useState(false);
  const [precisionMenuOpen, setPrecisionMenuOpen] = useState(false);
  const precisionButton = useRef<HTMLButtonElement>(null);
  const enteringPointBinding = useRef(false);
  const enteringShoulderBalance = useRef(false);
  const enteringBackWidth = useRef(false);
  const backWidthPriorView = useRef<PatternImportDxfPhaseECadWorkbenchViewModeV1 | undefined>(
    undefined,
  );
  const backWidthEntry = useRef<'precision' | 'fullness'>('precision');
  const shoulderBalanceContext = useRef<
    { view: PatternImportDxfPhaseECadWorkbenchViewModeV1; checkedSeamId?: string } | undefined
  >(undefined);
  const shoulderBalanceCheckEntry = useRef<HTMLButtonElement>(null);
  const editPointBindingButton = useRef<HTMLButtonElement>(null);
  const pointBindingEntry = useRef<'precision' | 'mark'>('precision');
  const addPointButton = useRef<HTMLButtonElement>(null);
  const precisionEntry = useRef<{ source: 'precision' | 'point'; focusPending: boolean }>({
    source: 'precision',
    focusPending: false,
  });
  const keyboardHints = useCadKeyboardHints();
  const compactCommands = useMediaQuery('(width < 60rem), (height < 30rem)');
  const [narrowViewport, setNarrowViewport] = useState(
    () => matchMedia('(max-width: 639px)').matches,
  );
  const [compactTruing, setCompactTruing] = useState(
    () => matchMedia('(max-width: 1279px)').matches,
  );
  useEffect(() => {
    const precisionScreen = matchMedia('(max-width: 639px)');
    const truingScreen = matchMedia('(max-width: 1279px)');
    const updatePrecision = () => setNarrowViewport(precisionScreen.matches);
    const updateTruing = () => setCompactTruing(truingScreen.matches);
    precisionScreen.addEventListener('change', updatePrecision);
    truingScreen.addEventListener('change', updateTruing);
    return () => {
      precisionScreen.removeEventListener('change', updatePrecision);
      truingScreen.removeEventListener('change', updateTruing);
    };
  }, []);
  const draftPoint = useDraftPoint(
    draftSheets,
    writeDraftSheets,
    traceDraftSheet,
    draftMeasurements,
  );
  const [draftPointMenuOpen, setDraftPointMenuOpen] = useState(false);
  const curvesTool = useCanvasCurves(
    fixture,
    patternMarks,
    replaceCanvasCurve,
    editableCanvasBoundaries,
  );
  const [curveMenuOpen, setCurveMenuOpen] = useState(false);
  const curveButton = useRef<HTMLButtonElement>(null);
  const trueCurvePanelSlot = useRef<HTMLDivElement>(null);
  const enteringTrueCurve = useRef(false);
  const trueCurveFocusedSide = useRef<number>(undefined);
  const previousTruingContext = useRef<{
    view: PatternImportDxfPhaseECadWorkbenchViewModeV1;
    seamId?: string;
    finishing: boolean;
  }>(undefined);
  const [trueCurveDraft, setTrueCurveDraft] = useState<TrueCurveDraft>();
  const [trueCurveError, setTrueCurveError] = useState('');
  const [lastLineTool, setLastLineTool] = useState<'line' | CurveMode>('line');
  const [curveHelp, setCurveHelp] = useState<'line' | CurveMode>();
  const [pointHelp, setPointHelp] = useState(false);
  const [lastDrawingTool, setLastDrawingTool] = useState<
    InternalMarkMode | 'grainline' | 'cut-fold' | 'notch' | 'drill'
  >('line');
  const [lastShape, setLastShape] = useState<CanvasShape | 'pen'>('pen');
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [shapeHelp, setShapeHelp] = useState<CanvasShape | 'pen'>();
  const [curvePieceId, setCurvePieceId] = useState<string>();
  const beforeContour = useRef<SheetKeyboardView['bounds']>(undefined);
  const canvasSurface = useRef<HTMLDivElement>(null);
  const fittingPlayButton = useRef<HTMLButtonElement>(null);
  const fittingViewport = useRef<HTMLDivElement>(null);
  const [exportFittingFocus, setExportFittingFocus] = useState(false);
  const [exportLibraryRequest, setExportLibraryRequest] = useState<{
    elementId: string;
    sequence: number;
  }>();
  const closingCanvasMenu = useRef(false);
  const lastViewport = useRef<'pattern' | 'fitting'>('pattern');
  const [startInternal, setStartInternal] = useState(false);
  const [selectedMarkId, setSelectedMarkId] = useState<string>();
  const [constructionRequest, requestConstruction] = useState<import('./contour-review').ConstructionRequest>();
  const [notchLinkId, setNotchLinkId] = useState<string>();
  const canvasNotches = useMemo(() => shirtCanvasNotches(fixture), [fixture]);
  const selectedNotch = selectedMarkId ? canvasNotches.get(selectedMarkId) : undefined;
  const notchMatches = useMemo(
    () => matchedShirtNotches(fixture, canvasNotches, selectedMarkId),
    [fixture, canvasNotches, selectedMarkId],
  );
  const selectedLine = patternMarks.find(
    (mark) =>
      mark.id === selectedMarkId &&
      (mark.mode === 'topstitch-edge' || internalMarkModes.some((mode) => mode === mark.mode)),
  );
  const [canvasPan, setCanvasPan] = useState(false);
  const [keyboardView, setKeyboardView] = useState<SheetKeyboardView>();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [multiPick, setMultiPick] = useState(false);
  const [orbitOnly, setOrbitOnly] = useState(false);
  const togglePick = !keyboardHints && multiPick;
  const cameraOnly = !keyboardHints && orbitOnly;
  const [copiedAppearance, setCopiedAppearance] = useState<{
    color: string;
    print?: Pick<ShirtArtworkImage, 'bytes' | 'fileName' | 'placement'>;
  }>();
  const [drawingMenuOpen, setDrawingMenuOpen] = useState(false);
  const drawingButton = useRef<HTMLButtonElement>(null);
  const facingEntryButton = useRef<HTMLButtonElement>(null);
  const facingQuickButton = useRef<HTMLButtonElement>(null);
  const enteringFacing = useRef(false);
  const [sewingMode, setSewingMode] = useState<SewingMode>();
  const [layerGuideOpen, setLayerGuideOpen] = useState(false);
  const [sewingEditId, setSewingEditId] = useState<string>();
  const [sewingMenuOpen, setSewingMenuOpen] = useState(false);
  const [piecePendingDelete, setPiecePendingDelete] = useState<string>();
  const [editingGraphicId, setEditingGraphicId] = useState<string>();
  const [arranging, setArranging] = useState(false);
  const requestedFitting = useRef(new URLSearchParams(window.location.search).get('fit') === '1');
  const [pickedMannequin, setPickedMannequin] = useState(() =>
    readMannequin(mannequinKey(initialFixture)),
  );
  const [viewMode, setViewMode] = useState<PatternImportDxfPhaseECadWorkbenchViewModeV1>(() =>
    requestedFitting.current
      ? 'mannequin-only'
      : pickedMannequin &&
          (initialSource.draft || (finishing && window.matchMedia('(max-width: 608px)').matches))
        ? 'desktop-only'
        : window.matchMedia('(max-width: 608px)').matches
          ? 'mannequin-only'
          : 'split',
  );

  useEffect(() => {
    if (!exportFittingFocus || viewMode === 'desktop-only') return;
    const play = fittingPlayButton.current;
    const destination = play && !play.disabled ? play : fittingViewport.current;
    destination?.focus({ preventScroll: true });
    setExportFittingFocus(false);
  }, [exportFittingFocus, viewMode]);

  const [source, setSource] = useState(initialSource);
  const [activeDocument, setActiveDocument] = useState(initialDocument);
  const draftProject = isShirtDraftProject(activeDocument) ? activeDocument : undefined;
  const sourceFiles = 'file' in activeDocument ? activeDocument : undefined;
  const [newProjectFields, setNewProjectFields] = useState<{ name: string; size: string }>();
  const [projectChoices, setProjectChoices] = useState<ShirtDraftProject[]>();
  const [projectChoice, setProjectChoice] = useState('');
  const [serverProjectChoices, setServerProjectChoices] = useState<PatternProject[]>();
  const [serverProjectChoice, setServerProjectChoice] = useState('');
  const [saveAsTitle, setSaveAsTitle] = useState<string>();
  const [remoteProject, setRemoteProject] = useState<PatternProject | undefined>(
    techCardEntry?.project,
  );
  // Saves run one after another, each on the revision the one before it left.
  const latestProject = useRef(remoteProject);
  const serverWrites = useRef<Promise<unknown>>(Promise.resolve());
  // An older card project can wait behind a newer pattern; only a save puts the document in it.
  const documentOnServer = useRef(false);
  const [serverState, setServerState] = useState<'idle' | 'saving' | 'saved' | 'conflict'>('idle');
  // What the project goes back to once a save that only carries the model is over.
  const settledServerState = useRef(serverState);
  useEffect(() => {
    if (serverState !== 'saving') settledServerState.current = serverState;
  }, [serverState]);
  const entryOpened = useRef(false);
  const rulInputRef = useRef<HTMLInputElement>(null);
  const archiveInputRef = useRef<HTMLInputElement>(null);
  const [colorways, setColorways] = useState(() => restoreColorways(fixture));
  const currentColorway = activeColorway(colorways);
  const { design } = currentColorway;
  const [engine, setEngine] = useState<ShirtFittingEngine>(() =>
    requestedFittingEngine(window.location.search),
  );
  const [checkingGpu, setCheckingGpu] = useState(engine === 'gpu');
  useEffect(() => {
    if (engine !== 'gpu') return;
    let current = true;
    void resolveFittingEngine(engine).then((resolved) => {
      if (!current) return;
      setEngine(resolved);
      setCheckingGpu(false);
    });
    return () => {
      current = false;
    };
  }, [engine]);
  const [fittingMesh, setFittingMesh] = useState<ShirtFittingMesh>(initialFittingMesh);
  const compareRunners = new URLSearchParams(window.location.search).get('compare') === '1';
  const bandLogos = useMemo(() => {
    const bands = logoWaistbands(patternMarks);
    return new Map(
      artwork.pieces.flatMap(({ pieceId, boundsMm }) => {
        const band = bands.get(pieceId);
        if (!band || artwork.images.has(pieceId)) return [];
        const cloth = design.pieceColors[pieceId] ?? bandColors.get(pieceId) ?? design.color;
        const logo = paintWaistbandLogo(boundsMm, band, cloth);
        return logo ? [[pieceId, logo] as const] : [];
      }),
    );
  }, [artwork.images, artwork.pieces, bandColors, design.color, design.pieceColors, patternMarks]);
  useEffect(() => () => bandLogos.forEach(({ texture }) => texture.dispose()), [bandLogos]);
  const fittedPrints = useMemo(() => {
    const prints = new Map<string, Pick<ShirtArtworkImage, 'texture'>>(artwork.images);
    for (const [pieceId, logo] of bandLogos) prints.set(pieceId, logo);
    return prints;
  }, [artwork.images, bandLogos]);
  const editingGraphic = editingGraphicId ? artwork.images.get(editingGraphicId) : undefined;
  const [artworkChart, setArtworkChart] = useState<ShirtArtworkCutUv>();
  const casingPrints = useMemo(
    () =>
      paintFittedCasings(
        fixture,
        fittedPrints,
        (id) => design.pieceColors[id] ?? bandColors.get(id) ?? design.color,
      ),
    [fixture, fittedPrints, design.pieceColors, bandColors, design.color],
  );
  useEffect(() => () => casingPrints.forEach(({ texture }) => texture.dispose()), [casingPrints]);
  const clothPrints = useMemo(
    () => (casingPrints.size ? new Map([...fittedPrints, ...casingPrints]) : fittedPrints),
    [fittedPrints, casingPrints],
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  // A drop anywhere in the window opens the pattern, like the open buttons: dxf (+ rul), or a zip.
  // Other files fall through to the targets under it (pom csv, artwork png) — lib/file-drop.
  useScreenFileDrop({
    enabled: !importing && !covered,
    label: 'dxf · rul · zip',
    accepts: (f) => /\.(dxf|rul|zip)$/i.test(f.name),
    onFiles: (files) => {
      const zip = files.find(({ name }) => /\.zip$/i.test(name));
      if (zip) {
        void openArchive(zip);
        return;
      }
      const [file, ...sheets] = files.filter(({ name }) => /\.dxf$/i.test(name));
      const rul = files.find(({ name }) => /\.rul$/i.test(name));
      if (file) void openDocument({ file, sheets: sheets.length ? sheets : undefined, rul });
      else if (rul && sourceFiles) void openDocument({ ...sourceFiles, rul, size: undefined });
    },
  });
  const modelCatalog = useAllModels();
  const catalogModels = useMemo(
    () => (modelCatalog.data ?? []).filter((entry) => entry.id && entry.id !== model.id),
    [modelCatalog.data],
  );
  const mannequin = useMemo(
    () => pickedMannequin && chosenMannequin(pickedMannequin, catalogModels, model),
    [pickedMannequin, catalogModels],
  );
  // No model, no mannequin: the stage then offers the models.
  const modelId = mannequin?.profile.id ?? 0;
  const mannequinSizes = mannequin?.sizes ?? unsized;
  const selectedModel = useMemo(
    () => resizeMannequin(mannequin?.profile ?? model, mannequinSizes),
    [mannequin, mannequinSizes],
  );
  const [bodyBuild] = useState(() => createBodyBuild());
  const bodyNumbers = useMemo(() => {
    const cm = (name: string) => {
      const valueMm = selectedModel.model?.measurements?.find(
        (one) => one.name === 'BODY_MEASUREMENT_NAME_' + name,
      )?.valueMm;
      return valueMm ? Math.round(valueMm) / 10 : undefined;
    };
    return {
      waist: cm('WAIST'),
      hips: cm('HIP'),
      chest: cm('CHEST'),
      thigh: cm('THIGH'),
      arm: cm('BICEP'),
    };
  }, [selectedModel]);
  // The stage draws a body for any model; the sizes it lacks or refuses are stand-ins there.
  const standInSizes = useMemo(
    () => Boolean(mannequin) && modelSizesState(selectedModel) !== 'complete',
    [mannequin, selectedModel],
  );
  const [changingModel, setChangingModel] = useState(false);
  const choosingModel = !mannequin || changingModel;
  // The built-in profile is a body for projects that already stand on it, never an offer.
  const models =
    !mannequin || catalogModels.some(({ id }) => id === modelId)
      ? catalogModels.map((entry) => (entry.id === modelId ? selectedModel : entry))
      : [selectedModel, ...catalogModels];
  const standardMannequin = modelId === model.id && !resizesMannequin(mannequinSizes);
  const modelChoices = models.map(({ id, model: profile }) => ({
    value: String(id),
    label: profile?.name ?? 'Model ' + id,
  }));

  const [showBody, setShowBody] = useState(true);
  const [showStage, setShowStage] = useState(true);
  const [insideAssembly, setInsideAssembly] = useState<{
    targetId: string;
    solo?: string;
    outside?: boolean;
    previousMode?: PatternImportDxfPhaseECadWorkbenchViewModeV1;
  }>();
  const [stageSettings, setStageSettings] = useState(defaultStageSettings);
  const [cameraReset, setCameraReset] = useState(0);
  const [keyboardCamera, setKeyboardCamera] = useState<MeasurementSurfaceKeyboardCameraV1>();
  const captureRef = useRef<MeasurementSurfaceWorkbenchCaptureV1 | null>(null);
  const savedPose = useMemo(() => restoreMannequinPose(modelId), [modelId]);
  const pose = usePatternImportDxfPhaseECadMannequinPoseSessionV1(modelId, savedPose);
  const [priorPose, setPriorPose] = useState<ModelMannequinPoseDocumentV2>();
  const poseEditing = Boolean(priorPose);
  const [placement, setPlacement] = useState(() => restore(fixture));
  const [referencePose, setReferencePose] = useState(() => readShirtReference(fixture));
  const [selectedBackPleatId, setSelectedBackPleatId] = useState<string>();
  const pleats = useMemo(() => (finishing ? canvasPleats(fixture) : []), [finishing, fixture]);
  const backPleatSelected = pleats.some(({ id }) => id === selectedBackPleatId);
  const [referenceFields, setReferenceFields] =
    useState<Partial<Record<ShirtReferenceRole, string>>>();
  const referenceSelection =
    referenceFields &&
    shirtReferenceSchema.safeParse(
      shirtReferenceRoles.map(({ role }) => ({
        role,
        pieceId: referenceFields[role],
      })),
    );
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [seamMode, setSeamMode] = useState<'none' | 'all' | 'single'>('none');
  const [seamWalk, setSeamWalk] = useState<{
    seamId: string;
    position: number;
    hoveredStop?: number;
    focusedStop?: number;
  }>();
  const showAllSeams = seamMode === 'all';
  const [body, setBody] = useState<ModelDisplayedTriangleBodyOwnedInputV1 | null>(null);
  const [acceptedCloth, setAcceptedCloth] = useState<ShirtClothFrame>();
  const currentCloth = useRef(acceptedCloth);
  currentCloth.current = acceptedCloth;
  const restoreGeneration = useRef(0);
  const [cachedFit, setCachedFit] = useState(false);
  const fittingKey = useRef<{
    body: ModelDisplayedTriangleBodyOwnedInputV1;
    context: string;
    key: string;
  }>(undefined);
  const restoring = useRef<Promise<Awaited<ReturnType<typeof readShirtFitting>>>>(undefined);
  const awaitingRestore = useRef<number | undefined>(undefined);
  const [playback, setPlayback] = useState<{ setPaused: (paused: boolean) => Promise<void> }>();
  const [playbackPaused, setPlaybackPaused] = useState(false);
  const [playbackPending, setPlaybackPending] = useState(false);
  const [freezePending, setFreezePending] = useState(false);
  const [freezeError, setFreezeError] = useState<string>();
  const [settlingCloth, setSettlingCloth] = useState(false);
  const [draggingCloth, setDraggingCloth] = useState(false);

  const liveZipPending = useRef(false);
  // Preserve seam measurements when an edited garment needs another fitting.
  const lastFittedSeamHeights = useRef<ShirtClothFrame['fittedSeamHeights']>(undefined);
  const [running, setRunning] = useState(false);
  const fitted = Boolean(acceptedCloth && !running);
  const appearance = useMemo(
    () => shirtStageAppearance(stageSettings, fitted, settlingCloth),
    [stageSettings, fitted, settlingCloth],
  );
  const { buttoned } = design;
  const [message, setMessage] = useState('');
  useEffect(() => {
    const notify = (event: Event) => setMessage((event as CustomEvent<string>).detail);
    window.addEventListener('cloth-iron-warning', notify);
    return () => window.removeEventListener('cloth-iron-warning', notify);
  }, []);
  const [error, setError] = useState(false);
  const [fileIssue, setFileIssue] = useState('');
  const [flatIssue, setFlatIssue] = useState<FlatDrawingIssue>();
  const [previewArchive, setPreviewArchive] = useState<ArchivePreview>();
  const run = useRef<AbortController | null>(null);
  const closeFitting = useCallback(() => {
    const active = run.current;
    run.current = null;
    active?.abort();
  }, []);
  useEffect(() => closeFitting, [closeFitting]);
  const catalog = useMemo(() => catalogFor(fixture), [fixture]);
  const cutOnFoldPlans = useMemo(() => shirtCutOnFold(fixture), [fixture]);
  const mirroredZipperGroups = useMemo(
    () => cutOnFoldZipperGroups(fixture.seams, cutOnFoldPlans),
    [fixture, cutOnFoldPlans],
  );
  const geometry = useMemo(
    () =>
      fittingGeometry(
        fixture.pieces.map((piece) => cutOnFoldPlans.get(piece.pieceId)?.piece ?? piece),
      ),
    [fixture, cutOnFoldPlans],
  );
  const tableLayoutKey = tableLayoutStorageKey(fixture);
  const table = useCadTableZeroCanvasOwner(fixture.tableProjection, {
    preserveLayout: true,
    restoreLayout: (session, previous) =>
      draftProject && !session.layout.pieces.length
        ? { ...session, viewportBounds: { minX: -750, minY: -750, maxX: 750, maxY: 750 } }
        : readTableLayout(
            tableLayoutKey,
            session,
            previous,
            fixture.sheetLayers ? fixture : undefined,
          ),
  });
  // Keep only the moved keys. Undo must follow the current table after a
  // geometry edit and leave the user's current selection and viewport alone.
  const recordTableMove = useValueHistory<readonly ShirtTablePlacement[]>(
    designHistory.record,
    (key, changes) => {
      const byKey = new Map(changes.map((row) => [row.key, row]));
      if (key !== tableLayoutKey) {
        const saved = storedTablePlacements(key);
        wsLocal.setItem(key, JSON.stringify(saved.map((row) => byKey.get(row.key) ?? row)));
        return;
      }
      table?.update((session) => ({
        ...session,
        layout: {
          ...session.layout,
          pieces: session.layout.pieces.map((piece) => {
            const row = byKey.get(piece.identity.key);
            return row ? { ...piece, offsetMm: { x: row.x, y: row.y } } : piece;
          }),
        },
      }));
    },
  );

  function moveTablePiece(key: string, delta: { x: number; y: number }) {
    if (!table) return;
    const { session } = table;
    const next = movePatternImportDxfPhaseECadTableZeroCanvasSessionV1(
      session,
      key,
      delta,
      tableMovementLocks,
    );
    const before = session.layout.pieces;
    const after = next.layout.pieces;
    const moved = after.filter((piece, i) =>
      piece.offsetMm.x !== before[i].offsetMm.x || piece.offsetMm.y !== before[i].offsetMm.y,
    );
    if (!moved.length) return;
    if (!session.layout.selectedPieceKeys.includes(key)) {
      table.update((current) =>
        activatePatternImportDxfPhaseECadTableZeroCanvasPieceV1(current, key, false),
      );
    }
    const keys = new Set(moved.map(({ identity }) => identity.key));
    recordTableMove(
      tableLayoutKey,
      readTablePlacements(before.filter(({ identity }) => keys.has(identity.key))),
      readTablePlacements(moved),
    );
  }

  const tablePieces = table?.session.layout.pieces;
  const canvasTable = useCheckLengthTable(
    table,
    canvasSurface,
    Boolean(table && seamLengthCheckOpen && fixture.sheetLayers && viewMode !== 'mannequin-only'),
  );
  const walkPattern = useWalkPatternTool({
    fixture,
    cuttingOutlines,
    marks: patternMarks,
    layout: tablePieces,
    unit: canvasUnits,
    onMarks: writePatternMarks,
    onPlace: (id, alignment) => {
      if (lockedPieceIds.has(id)) {
        setError(true);
        setMessage('Unlock movement on the walking piece to place it.');
        return;
      }
      const previous = table?.session.layout.pieces.find(({ identity }) => identity.pieceId === id);
      if (!table || !previous) return;
      const bounds = previous.sourceBounds;
      const pivot = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
      const moved = alignment.movePoint(pivot);
      recordChange(
        { offsetMm: previous.offsetMm, rotationDegrees: previous.rotationDegrees },
        {
          offsetMm: { x: moved.x - pivot.x, y: moved.y - pivot.y },
          rotationDegrees: alignment.degrees,
        },
        (placement) =>
          table.update((session) => ({
            ...session,
            layout: {
              ...session.layout,
              pieces: session.layout.pieces.map((piece) =>
                piece.identity.key === previous.identity.key ? { ...piece, ...placement } : piece,
              ),
            },
          })),
      );
    },
  });
  const tablePlacements = useMemo(
    () => tablePieces && readTablePlacements(tablePieces),
    [tablePieces],
  );
  const persistentLayout = tablePlacements && JSON.stringify(tablePlacements);
  useEffect(() => {
    if (!persistentLayout) return;
    try {
      if (wsLocal.getItem(tableLayoutKey) !== persistentLayout)
        wsLocal.setItem(tableLayoutKey, persistentLayout);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }, [persistentLayout, tableLayoutKey]);
  const pieceRows = table?.session.layout.pieces ?? [];
  const selectedKeys = table?.session.layout.selectedPieceKeys ?? [];
  const selectPiece = (pieceId: string, toggle = false) => {
    const key = pieceRows.find(({ identity }) => identity.pieceId === pieceId)?.identity.key;
    if (!key) return;
    if (selectedNotch && selectedNotch.pieceId !== pieceId) setSelectedMarkId(undefined);
    if (zipSelection && !selectedKeys.includes(key)) setZipSelection(undefined);
    table?.update((session) =>
      activatePatternImportDxfPhaseECadTableZeroCanvasPieceV1(session, key, toggle),
    );
  };
  const placementSource = useMemo(
    () => ({
      key: workspaceIdentity,
      scopeKey: SHIRT_SCOPE,
      geometry,
      placements: placement,
    }),
    [workspaceIdentity, geometry, placement],
  );
  const draft = useCadWorkbenchFittingDraftV1(
    placementSource,
    Boolean(modelId && !running && !acceptedCloth),
  );
  const defaultPlacements = useMemo(() => initialShirtPlacements(fixture), [fixture]);
  const canResetPlacement = (draft.placements ?? placement).some(
    (piece, index) => !sameShirtPlacement(piece, defaultPlacements[index]),
  );
  // Assembly checklist: every problem the 3D build would stop on, checked while the rail shows it.
  const [assemblyShown, setAssemblyShown] = useState(false);
  const [assemblyFailure, setAssemblyFailure] = useState<AssemblyError>();
  const checkedAssembly = useDeferredValue(fitAssembly);
  const fitPositions = draft.placements ?? placement;
  const seamProblems = useMemo(
    () => (assemblyShown && hasSewing ? seamPreflight(checkedAssembly) : undefined),
    [assemblyShown, hasSewing, checkedAssembly],
  );
  const placementProblems = useMemo(
    () => (assemblyShown && hasSewing ? placementPreflight(fitAssembly, fitPositions) : undefined),
    [assemblyShown, hasSewing, fitAssembly, fitPositions],
  );
  const looseProblems = useMemo(
    () => (assemblyShown && hasSewing ? loosePiecePreflight(checkedAssembly) : undefined),
    [assemblyShown, hasSewing, checkedAssembly],
  );
  // A Play failure stays listed while its message is the screen's current error.
  const playFailure =
    assemblyFailure && error && message === assemblyFailure.message ? assemblyFailure : undefined;
  const assemblyProblems = useMemo(() => {
    if (!seamProblems || !placementProblems || !looseProblems) return playFailure && [playFailure];
    const problems = [...seamProblems, ...placementProblems, ...looseProblems];
    const failure =
      playFailure &&
      unlistedPlayFailure(
        problems,
        playFailure,
        (pieceId) => checkedAssembly.pieceDisplayNames.get(pieceId) ?? pieceId,
      );
    if (failure) problems.push(failure);
    return problems;
  }, [seamProblems, placementProblems, looseProblems, playFailure, checkedAssembly]);
  const assemblyName = (pieceId: string) =>
    patternToolLabels.get(pieceId) ?? fixture.pieceDisplayNames.get(pieceId);
  const seam = fixture.seams[selectedIndex];
  const notchMatchKey = ({ seamId, peer }: (typeof notchMatches)[number]) =>
    JSON.stringify([seamId, peer.id]);
  const uniqueNotchPeers = new Set(notchMatches.map(({ peer }) => peer.id)).size;
  const activeNotchMatch =
    notchMatches.find((match) => notchMatchKey(match) === notchLinkId) ??
    (uniqueNotchPeers === 1 ? notchMatches[0] : undefined);
  const seamSkipped = Boolean(seam && skippedSeams.has(seam.id));
  const allowancePressAvailable = useMemo(() => {
    if (!seam) return false;
    try {
      return canPressSeamAllowances(fixture, seam);
    } catch {
      return false;
    }
  }, [fixture, seam]);
  const allowancePressConflicts = useMemo(() => {
    const conflicts = new Map<AllowancePress, number>();
    if (!seam || !allowancePressAvailable) return conflicts;
    for (const choice of allowancePressSchema.options) {
      const conflict = allowancePressConflict(fixture, seam, choice);
      if (conflict) conflicts.set(choice, conflict.operationNumber);
    }
    return conflicts;
  }, [fixture, seam, allowancePressAvailable]);
  const allowancePressSides =
    seam &&
    seamChains(seam).map((spans) =>
      [...new Set(spans.map(({ pieceId }) => patternToolLabels.get(pieceId) ?? pieceId))].join(
        ' + ',
      ),
    );
  const walkSeam = seamWalk ? fixture.seams.find(({ id }) => id === seamWalk.seamId) : undefined;
  const highlightedWalkStop = seamWalk?.hoveredStop ?? seamWalk?.focusedStop;
  const walkSeamPlan = useMemo(
    () => (walkSeam ? planSeamWalk(fixture, walkSeam) : undefined),
    [fixture, walkSeam],
  );
  const selectedSeamEdit = customSeams.find(({ id }) => id === seam?.id);
  const mirrorSeamIndex = selectedSeamEdit?.symmetryPeer
    ? fixture.seams.findIndex(({ id }) => id === selectedSeamEdit.symmetryPeer)
    : -1;
  const mirrorSeam = fixture.seams[mirrorSeamIndex];
  const bothSeamsRemovable = Boolean(
    mirrorSeam &&
      !selectedSeamEdit?.preserveBaseGeometry &&
      !customSeams.find(({ id }) => id === mirrorSeam.id)?.preserveBaseGeometry,
  );

  const unlinkMultiEdge = useMemo(() => {
    if (
      !seam?.proportional ||
      !selectedSeamEdit ||
      selectedSeamEdit.preserveBaseGeometry ||
      !(seam.sideATail?.length || seam.sideBTail?.length)
    )
      return;
    try {
      return { sections: planUnlinkedSeams(fixture, seam) };
    } catch (reason) {
      return { reason: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [fixture, seam, selectedSeamEdit]);
  const removeSeamLabel =
    (bothSeamsRemovable
      ? 'Remove both linked seams'
      : selectedSeamEdit?.preserveBaseGeometry || selectedSeamEdit?.replaceBaseSpans
        ? 'Reset seam edits'
        : 'Remove seam') + (seam?.zipper ? ' and remove zipper' : '');
  const seamBeingEdited = fixture.seams.find(({ id }) => id === sewingEditId);
  const stitchPairs = useMemo(() => {
    const bySeam = new Map<string, ReturnType<typeof tableStitches>>();
    for (const pair of tableStitches(fixture, fitAssembly)) {
      const pairs = bySeam.get(pair.seamId);
      if (pairs) pairs.push(pair);
      else bySeam.set(pair.seamId, [pair]);
    }
    return bySeam;
  }, [fixture, fitAssembly]);
  function selectSeam(index: number) {
    setZipSelection(undefined);
    setSelectedFastenerId(undefined);
    if (selectedNotch) setSelectedMarkId(undefined);
    setNotchLinkId(undefined);
    setSeamWalk(undefined);
    setSelectedIndex(index);
    setSeamMode('single');
  }
  const canPickFinish =
    !seamLengthCheckOpen &&
    (finishing || finishTool === 'button-stand' || finishTool === 'waistband') &&
    !running &&
    !importing &&
    !canvasPan &&
    !measure.active &&
    !canvasSew.mode &&
    !markTool.mode &&
    !arranging &&
    (finishTool === undefined ||
      finishTool === 'seam' ||
      finishTool === 'topstitch' ||
      finishTool === 'edge' ||
      finishTool === 'button-stand' ||
      finishTool === 'zip' ||
      finishTool === 'lacing' ||
      finishTool === 'tape' ||
      finishTool === 'waistband');
  const finishingPick = useFinishingPick(
    fixture,
    canPickFinish,
    (pieceId, seamId, edge) => {
      setSelectedMarkId(undefined);
      setSelectedFastenerId(undefined);
      setZipSelection(undefined);
      if (pieceId) selectPiece(pieceId);
      else
        table?.update((session) =>
          activatePatternImportDxfPhaseECadTableZeroCanvasPieceV1(session, '', false),
        );
      const index = fixture.seams.findIndex(({ id }) => id === seamId);
      if (index >= 0) {
        selectSeam(index);
        if (finishTool === 'seam' && seamId) writeSeamFinish(seamId, finishPreset);
        const zipper = fixture.seams[index]?.zipper;
        if (zipper) setZipGroup(zipper.group);
        else if (finishTool === 'zip' && seamId)
          writeZipper(seamId, zipPreset, Boolean(edge?.reflected));
      } else {
        setSeamMode('none');
        setZipGroup(undefined);
        if ((finishTool === 'seam' || finishTool === 'zip') && pieceId) {
          setFinishError(true);
          setFinishMessage('This is a free edge. Choose a sewn edge.');
        }
      }
      if (finishTool === 'lacing') pickLaceEdge(edge);
      if (finishTool === 'waistband' && edge && bandKind)
        openWaistband(edge, bandKind, bandArticle);
      if (finishTool === 'topstitch' && edge) saveStitchRows(edge);
      if (finishTool === 'edge' && edge) writeEdgeFinish(edge, edgePreset);
      if (finishTool === 'button-stand' && edge) {
        if (edge.hasJoins) {
          setFinishError(true);
          setFinishMessage('Choose a free edge for the button stand.');
        } else {
          setFinishError(false);
          setFinishMessage('');
          setStandSettings(buttonSettings);
          setButtonStand(edge);
        }
      }
    },
    finishTool === 'zip' ? (seam) => cutOnFoldMirrorsSeam(seam, cutOnFoldPlans) : undefined,
    finishTool === 'zip',
  );
  const editingPatternMeasure =
    measure.authoringPom || Boolean(movingPom?.view === '2d' && !isCalloutKey(movingPom.id));
  const inspectSeams =
    !togglePick &&
    !capOpen &&
    !foldTool.active &&
    !preFold.active &&
    !iron.active &&
    !pieceMesh.active &&
    !walkSeam &&
    !allowanceOpen &&
    !gradeLengthsOpen &&
    !fusingEdges &&
    !walkPattern.active &&
    !running &&
    !importing &&
    !canvasPan &&
    !arranging &&
    !finishTool &&
    (!measure.active || measure.authoringPom) &&
    !canvasSew.mode &&
    !markTool.mode &&
    !shapes.mode &&
    !draftPoint.active &&
    !outlineDrawing.mode &&
    !internalDrawing.mode &&
    !addPoint.active &&
    !curvesTool.mode &&
    !dartTool.mode &&
    !cutTool.mode &&
    !elastic.mode &&
    !fullness.mode &&
    !canvasSpecs.mode;
  const seamReview = useCanvasSeamReview(
    fixture,
    inspectSeams,
    seamMode === 'single' ? fixture.seams[selectedIndex] : undefined,
    checkedSeamSides,
    skippedSeams,
    seamLengthCheckOpen ? fitAssembly : undefined,
  );
  const reviewTrace = seamReview.hovered ?? seamReview.selected;
  const connectionTrace =
    finishing && !editingPatternMeasure ? seamReview.selected ?? seamReview.hovered : reviewTrace;
  const checkedSeam =
    seamLengthCheckOpen && seamReview.selected && checkedSeamSides?.has(seamReview.selected.seam.id)
      ? seamReview.selected
      : undefined;
  const focusedSeam = seamLengthCheckOpen
    ? checkedSeam
    : finishing && !editingPatternMeasure && seamReview.selected;
  const focusedSeamPieces = capPieces?.size
    ? capPieces
    : walkSeam
      ? new Set(
          seamChains(walkSeam)
            .flat()
            .map(({ pieceId }) => pieceId),
        )
      : focusedSeam && new Set(focusedSeam.sides.flat().map(({ pieceId }) => pieceId));
  const seamActionsOpen =
    !trueCurveDraft &&
    !seamLengthCheckOpen &&
    Boolean(
      walkSeam ||
        (seamReview.selected && seam && (!zipSelection || zipSelection.group !== zipGroup)),
    );

  function stepSeamWalk(position: number) {
    setSeamWalk((active) => active && { ...active, position });
  }

  function highlightSeamWalkStop(source: SeamWalkHighlightSource, stop?: number) {
    setSeamWalk((active) =>
      active && active[source] !== stop ? { ...active, [source]: stop } : active,
    );
  }

  function closeSeamWalk() {
    setSeamWalk(undefined);
    requestAnimationFrame(() =>
      canvasSurface.current
        ?.querySelector<HTMLButtonElement>('[data-walk-selected-seam]')
        ?.focus({ preventScroll: true }),
    );
  }

  function beginSeamWalk(target: ShirtSeam) {
    selectCanvasTool();
    setSeamWalk({ seamId: target.id, position: 0 });
    setTechPackOpen(false);
    focusPatternPieces(
      new Set(
        seamChains(target)
          .flat()
          .map(({ pieceId }) => pieceId),
      ),
      0.12,
    );
  }

  function clearSeamFocus() {
    setZipSelection(undefined);
    setSeamWalk(undefined);
    setSeamMode('none');
    seamReview.clear();
  }

  function toggleBackPleat(id: string) {
    clearSeamFocus();
    finishingPick.clear();
    setSelectedMarkId(undefined);
    setSelectedBackPleatId(selectedBackPleatId === id ? undefined : id);
  }

  function openFusingFromCanvas(pieceId: string) {
    setEditingGraphicId(undefined);
    setSelectedMarkId(undefined);
    setSelectedFastenerId(undefined);
    clearSeamFocus();
    finishingPick.clear();
    selectPiece(pieceId);
    setFusingPanelPieceId(pieceId);
  }

  function selectWorkbenchMark(pieceId: string, markId: string) {
    setEditingGraphicId(undefined);
    selectPiece(pieceId);
    setSelectedMarkId(markId);
  }

  function selectSeamFromCanvas(hit: CanvasSeamHit) {
    if (capLink) setCapLink(undefined);
    const index = fixture.seams.findIndex(({ id }) => id === hit.id);
    if (index < 0) return false;
    setSelectedMarkId(undefined);
    setSelectedFastenerId(undefined);
    selectPiece(hit.pieceId);
    focusSeam(index);
    setZipGroup(fixture.seams[index]?.zipper?.group);
    seamReview.clear();
    seamReview.dismissChoices();
    return true;
  }

  function pickCanvasSeams(hits: readonly CanvasSeamHit[]) {
    if (finishing && hits.length > 1) {
      seamReview.offerChoices(hits);
      return true;
    }
    const hit = hits[0];
    return hit ? selectSeamFromCanvas(hit) : false;
  }

  const zipHover =
    canPickFinish && finishTool === 'zip' && finishingPick.hover?.seamIds[0]
      ? fixture.seams.find(({ id }) => id === finishingPick.hover!.seamIds[0])
      : undefined;
  const fittedSeamHeights = lastFittedSeamHeights.current;
  const zipRoutePreview = useMemo(() => {
    if (!zipHover || zipHover.zipper) return;
    try {
      const entries = new Map(setZipperOnRoute(fixture, zipHover, zipPreset, fittedSeamHeights));
      const route = fixture.seams.flatMap((seam) => {
        const zipper = entries.get(seam.id);
        return zipper ? [{ seam, zipper }] : [];
      });
      const available = route.reduce(
        (length, { seam }) => length + zipperOperationLength(fixture, seam),
        0,
      );
      const mirrored = cutOnFoldZipperGroups(
        route.map(({ seam, zipper }) => ({ ...seam, zipper })),
        cutOnFoldPlans,
      );
      if (finishingPick.hover?.reflected && !mirrored.size)
        return { error: 'Choose the sewn edge on the original half.' };
      return { entries, mirrored, available, installed: zipperInstalledLengthMm(fixture, route) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [
    fixture,
    zipHover,
    zipPreset,
    fittedSeamHeights,
    cutOnFoldPlans,
    finishingPick.hover?.reflected,
  ]);
  const zipHintAnchor = finishTool === 'zip' ? finishingPick.hover?.anchor : undefined;
  const zipHint =
    zipRoutePreview &&
    ('error' in zipRoutePreview
      ? zipRoutePreview.error
      : 'Installed zipper ' +
        canvasLength(zipRoutePreview.installed, canvasUnits) +
        (zipRoutePreview.available - zipRoutePreview.installed > 0.05
          ? ' · ' + canvasLength(zipRoutePreview.available, canvasUnits) + ' available'
          : ''));
  const zipErrorAtPointer = Boolean(
    zipHintAnchor && zipHint && finishError && zipHint === finishMessage,
  );
  const waistPreview = useMemo(() => {
    if (finishTool !== 'waistband' || !finishingPick.hover) return;
    try {
      return traceWaistband(fixture, finishingPick.hover);
    } catch {
      return;
    }
  }, [fixture, finishTool, finishingPick.hover]);
  const activeZip = zipGroup
    ? fixture.seams.find(({ zipper }) => zipper?.group === zipGroup)
    : undefined;
  const topstitchPreview =
    finishTool === 'topstitch' && finishingPick.hover ? buildStitchRows(finishingPick.hover) : [];
  const pointDrag = usePatternPointDrag((message) => {
    setError(true);
    setMessage(message);
  });
  const buttonSlide = useRef<{ id: string; slide: ReturnType<typeof prepareFastenerSlide> }>(
    undefined,
  );
  const canSlideButton =
    finishing && inspectSeams && !editingPatternMeasure && !fastenerTool.active;
  const fastenerPreview =
    pointDrag.preview && buttonSlide.current?.id === pointDrag.preview.key
      ? buttonSlide.current.slide.move(pointDrag.preview.point)
      : undefined;

  function selectFastenerOnCanvas(id: string, pieceId: string, side: 'a' | 'b') {
    clearSeamFocus();
    finishingPick.clear();
    setSelectedBackPleatId(undefined);
    setSelectedMarkId(undefined);
    selectPiece(pieceId);
    setSelectedFastenerHandle({ id, side });
    setSelectedFastenerId(id);
    setPlacketCountDraft(undefined);
  }

  function slideFastener(item: ShirtFastener, side: 'a' | 'b', mm: number) {
    try {
      const moved = prepareFastenerSlide(fixture, item, side).nudge(mm);
      if (moved) saveFastenerPosition(moved);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function saveFastenerPosition(moved: ShirtFastener) {
    const next = fasteners.some(({ id }) => id === moved.id)
      ? fasteners.map((entry) => (entry.id === moved.id ? moved : entry))
      : [...fasteners, moved];
    updateFasteners(next);
  }

  const spacingPair =
    canSlideButton && canvasFasteners?.find(({ id }) => id === selectedFastenerId);
  const fastenerSpacing =
    spacingPair &&
    canvasFasteners &&
    neighboringButtonSpacing(
      fixture,
      fastenerPreview?.id === spacingPair.id ? fastenerPreview : spacingPair,
      canvasFasteners,
    );

  const activeFastener =
    finishing && !finishTool && !insideAssembly && !arranging && !fastenerTool.active
      ? canvasFasteners?.find(({ id }) => id === selectedFastenerId)
      : undefined;
  const activeFastenerCheck = useMemo(
    () =>
      activeFastener
        ? fastenerCheck(
            fixture,
            fastenerPreview?.id === activeFastener.id ? fastenerPreview : activeFastener,
            cuttingOutlines,
          )
        : undefined,
    [fixture, activeFastener, fastenerPreview, cuttingOutlines],
  );
  const activePlacketIndex = activeFastener
    ? placketRow.findIndex(({ id }) => id === activeFastener.id)
    : -1;
  useEffect(() => {
    if (!activeFastener) {
      setPlacketCountDraft(undefined);
      setFastenerPairDocked(false);
    }
  }, [activeFastener]);
  const placketDraft = useMemo(() => {
    if (placketCountDraft === undefined || !activeFastener || activePlacketIndex < 0) return;
    if (
      !/^\d+$/.test(placketCountDraft) ||
      Number(placketCountDraft) < 2 ||
      Number(placketCountDraft) > 30
    )
      return { error: 'Enter 2 to 30 pairs.' };
    let next = 0;
    try {
      return {
        layout: evenlySpacePlacket(
          fixture,
          placketRow,
          Number(placketCountDraft),
          activeFastener,
          () => 'preview-button-' + ++next,
          cuttingOutlines,
        ),
      };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [fixture, placketRow, placketCountDraft, activeFastener, activePlacketIndex, cuttingOutlines]);

  function closePlacketSpacing() {
    setPlacketCountDraft(undefined);
    requestAnimationFrame(() =>
      canvasSurface.current
        ?.querySelector<HTMLButtonElement>('[data-edit-placket-row]')
        ?.focus({ preventScroll: true }),
    );
  }

  function applyPlacketSpacing() {
    if (!activeFastener || !placketDraft?.layout || running || importing) return;
    try {
      const updated = evenlySpacePlacket(
        fixture,
        placketRow,
        placketDraft.layout.pairs.length,
        activeFastener,
        () => uuidv4(),
        cuttingOutlines,
      );
      updateFasteners([
        ...fasteners.filter((pair) => !isPlacketFastener(fixture, pair)),
        ...updated.pairs,
      ]);
      const retained =
        updated.pairs.find(({ id }) => id === activeFastener.id) ??
        updated.pairs[Math.min(activePlacketIndex, updated.pairs.length - 1)]!;
      setSelectedFastenerId(retained.id);
      setSelectedFastenerHandle((handle) => ({ id: retained.id, side: handle?.side ?? 'a' }));
      closePlacketSpacing();
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function canvasButtonMarks(pieceId: string, unit: number) {
    const handles = canvasFasteners?.flatMap((fastener) => {
      const shown = fastenerPreview?.id === fastener.id ? fastenerPreview : fastener;
      return (['a', 'b'] as const).flatMap((side) =>
        shown[side].pieceId === pieceId
          ? [{ fastener, side, point: fastenerPoint(fixture, shown[side]) }]
          : [],
      );
    });
    if (!handles?.length) return;
    const selectable =
      !fastenerTool.active &&
      !canvasPan &&
      !arranging &&
      (!finishing || canSlideButton || finishTool === 'buttons');
    return handles.map((handle) => {
      const { fastener, side, point } = handle;
      const selected =
        fastener.id === selectedFastenerId && (finishing || focusedPiece?.pieceId === pieceId);
      const closed = isFastenerClosed(buttoned, design.unfastened, fastener);
      const stroke = selected ? 'var(--color-highlightColor)' : 'var(--color-textColor)';
      const neighbors = handles
        .filter((other) => other !== handle)
        .map(({ point: other }) => Math.hypot(point.x - other.x, point.y - other.y) * 0.48);
      const hitRadius = Math.max(
        unit,
        Math.min(Math.max(fastener.diameterMm / 2, 8 * unit), ...neighbors),
      );
      const part = side === 'a' ? 'button' : 'buttonhole';
      const placketIndex = isPlacketFastener(fixture, fastener)
        ? placketRow.findIndex(({ id }) => id === fastener.id)
        : -1;
      const label =
        placketIndex >= 0
          ? 'Select placket ' + part + ' ' + (placketIndex + 1)
          : 'Select ' + part + ' ' + fastener.name;
      const labelSide =
        selectedFastenerHandle?.id === fastener.id ? selectedFastenerHandle.side : 'a';
      const gaps = selected && side === labelSide && fastenerSpacing;
      const labelBounds =
        gaps && fixture.pieces.find((piece) => piece.pieceId === pieceId)?.cameraMm;
      const labelRight = !labelBounds || point.x <= (labelBounds.minX + labelBounds.maxX) / 2;
      return (
        <g
          key={fastener.id + side}
          role={selectable ? 'button' : undefined}
          data-fastener-piece={pieceId}
          data-finishing-fastener={fastener.id}
          data-finishing-fastener-side={side}
          tabIndex={selectable ? 0 : undefined}
          aria-label={selectable ? label : undefined}
          aria-pressed={selectable ? selected : undefined}
          aria-keyshortcuts={selected && canSlideButton ? 'ArrowUp ArrowDown' : undefined}
          opacity={placketDraft?.layout && placketIndex >= 0 ? 0.3 : undefined}
          pointerEvents={selectable ? undefined : 'none'}
          className={
            selectable
              ? (canSlideButton ? 'cursor-grab' : 'cursor-pointer') +
                ' outline-none focus-visible:opacity-70'
              : undefined
          }
          onKeyDown={(event) => {
            if (!selectable) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              event.stopPropagation();
              selectFastenerOnCanvas(fastener.id, pieceId, side);
            } else if (
              selected &&
              canSlideButton &&
              !pointDrag.preview &&
              !event.shiftKey &&
              !event.altKey &&
              !event.metaKey &&
              !event.ctrlKey &&
              (event.key === 'ArrowUp' || event.key === 'ArrowDown')
            ) {
              event.preventDefault();
              event.stopPropagation();
              slideFastener(fastener, side, event.key === 'ArrowUp' ? 1 : -1);
            }
          }}
        >
          {gaps && (
            <g
              data-fastener-spacing=''
              fill='var(--color-highlightColor)'
              stroke='var(--color-bgColor)'
              paintOrder='stroke'
              strokeLinejoin='round'
              strokeWidth={4 * unit}
              fontSize={11 * unit}
              dominantBaseline='central'
              pointerEvents='none'
              textAnchor={labelRight ? 'start' : 'end'}
            >
              {gaps.above !== undefined && (
                <text
                  data-fastener-gap='above'
                  x={point.x + (labelRight ? 14 : -14) * unit}
                  y={-point.y - (gaps.below === undefined ? 0 : 7 * unit)}
                >
                  {'↑ ' + Math.round(gaps.above) + ' mm'}
                </text>
              )}
              {gaps.below !== undefined && (
                <text
                  data-fastener-gap='below'
                  x={point.x + (labelRight ? 14 : -14) * unit}
                  y={-point.y + (gaps.above === undefined ? 0 : 7 * unit)}
                >
                  {'↓ ' + Math.round(gaps.below) + ' mm'}
                </text>
              )}
            </g>
          )}
          {selectable && (finishing || side === 'b') && (
            <circle
              data-fastener-hit=''
              cx={point.x}
              cy={-point.y}
              r={finishing ? hitRadius : Math.max(9, fastener.diameterMm / 2)}
              fill='transparent'
            />
          )}
          <g pointerEvents={finishing ? 'none' : undefined}>
            {finishing && selected && (
              <circle
                cx={point.x}
                cy={-point.y}
                r={Math.max(fastener.diameterMm / 2 + 2 * unit, 6 * unit)}
                fill='none'
                stroke={stroke}
                strokeWidth={1.4}
                vectorEffect='non-scaling-stroke'
              />
            )}
            {side === 'b' ? (
              <polyline
                points={ptsAttr(buttonholePoints(fastener, point))}
                data-authored-buttonhole=''
                stroke={stroke}
                strokeWidth={selected ? 3 : 2}
                vectorEffect='non-scaling-stroke'
                fill='none'
              />
            ) : fastener.finish ? (
              <g
                transform={`translate(${point.x} ${-point.y})`}
                data-button-material={fastener.finish.material}
                data-underbutton={fastener.finish.underbutton ? '' : undefined}
              >
                {fastener.finish.underbutton && (
                  <title>{'Underbutton · ' + fastener.finish.underbutton.diameterMm + ' mm'}</title>
                )}
                <ShirtButtonHead
                  finish={fastener.finish}
                  color={
                    fastener.finish.material === 'cloth'
                      ? design.pieceColors[pieceId] ?? bandColors.get(pieceId) ?? design.color
                      : fastener.finish.color
                  }
                  radius={fastener.diameterMm / 2}
                  stroke={stroke}
                  weight={selected ? 2 : 1}
                />
              </g>
            ) : (
              <circle
                r={fastener.diameterMm / 2}
                cx={point.x}
                cy={-point.y}
                fill={closed ? 'var(--color-bgColor)' : 'var(--color-highlightColor)'}
                stroke={stroke}
                strokeWidth={selected ? 2 : 1}
                vectorEffect='non-scaling-stroke'
              />
            )}
          </g>
        </g>
      );
    });
  }

  function beginFinishingAttachmentDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (
      running ||
      importing ||
      canvasPan ||
      arranging ||
      fastenerTool.active ||
      !(event.target instanceof Element)
    )
      return false;
    if (
      markTool.mode &&
      !(markTool.mode === 'mark' && event.target.closest('[data-workbench-landmark]'))
    )
      return false;
    const group = event.target.closest('[data-finishing-fastener]');
    if (group && canSlideButton) {
      const id = group.getAttribute('data-finishing-fastener');
      const side = group.getAttribute('data-finishing-fastener-side') === 'b' ? 'b' : 'a';
      const item = canvasFasteners?.find(({ id: candidate }) => candidate === id);
      const piece = item && fixture.pieces.find(({ pieceId }) => pieceId === item[side].pieceId);
      if (item && piece) {
        const slide = prepareFastenerSlide(fixture, item, side);
        if (
          pointDrag.start(
            event,
            piece,
            slide.origin,
            item.id,
            (point) => saveFastenerPosition(slide.move(point)),
            slide.constrain,
          )
        ) {
          buttonSlide.current = { id: item.id, slide };
          selectFastenerOnCanvas(item.id, piece.pieceId, side);
          if (group instanceof SVGElement) group.focus({ preventScroll: true });
          return true;
        }
      }
    }
    const key = event.target
      .closest('[data-cad-pattern-mark]')
      ?.getAttribute('data-cad-pattern-mark');
    const mark = patternMarks.find(
      (entry) =>
        entry.id === key &&
        (entry.mode === 'drill' || entry.mode === 'hardware' || entry.mode === 'label'),
    );
    const piece = mark && fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
    const point = mark && markPath(fixture, mark)[0];
    if (
      !mark ||
      !piece ||
      !point ||
      mark.pointBindings?.length ||
      internalDrawing.mode ||
      canvasSpecs.mode ||
      measure.active ||
      canvasSew.mode ||
      shapes.mode ||
      draftPoint.active ||
      addPoint.active ||
      curvesTool.mode ||
      dartTool.mode ||
      cutTool.mode ||
      elastic.mode ||
      fullness.mode
    )
      return false;
    if (
      !pointDrag.start(event, piece, point, mark.id, (next) =>
        writePatternMarks(
          patternMarks.map((entry) => {
            if (entry.id !== mark.id) return entry;
            const placed = entry.hardware
              ? seatHardware(fixture, piece.pieceId, next, entry.hardware)
              : next;
            if (!placed) throw new Error('This hardware needs more room on the cloth.');
            if (
              entry.garmentLabel &&
              !fitsLabel(fixture, piece.pieceId, entry.garmentLabel, placed)
            )
              throw new Error('Keep the label inside the piece.');
            return { ...entry, points: [toPieceFraction(piece, placed)] };
          }),
        ),
      )
    )
      return false;
    if (markTool.mode === 'mark') markTool.select(mark);
    else selectWorkbenchMark(piece.pieceId, mark.id);
    return true;
  }
  const tableLayout = table?.session.layout;
  const selectedPatternPieceIds = useMemo(
    () =>
      new Set(
        tableLayout?.pieces
          .filter(({ identity }) => tableLayout.selectedPieceKeys.includes(identity.key))
          .map(({ identity }) => identity.pieceId),
      ),
    [tableLayout],
  );
  const selectedPieceId = selectedPatternPieceIds.values().next().value;
  const selectedFasteners = fasteners.filter(
    ({ a, b }) =>
      selectedPieceId && (a.pieceId === selectedPieceId || b.pieceId === selectedPieceId),
  );
  const selectedPlacement =
    selectedKeys.length === 1
      ? draft.placements?.find(({ pieceId }) => pieceId === selectedPieceId)
      : undefined;
  const focusedPiece =
    selectedKeys.length === 1
      ? fixture.pieces.find(({ pieceId }) => pieceId === selectedPieceId)
      : undefined;
  const focusedPieceId = focusedPiece?.pieceId;
  useEffect(() => {
    setFusingPanelPieceId((current) => (current === focusedPieceId ? current : undefined));
  }, [focusedPieceId]);
  const importedCurves = useMemo(() => {
    if (!focusedPiece || workspacePattern.pieces.some(({ id, outlineCurves }) => id === focusedPiece.pieceId && outlineCurves?.length))
      return [];
    const original = baseFixture.pieces.find(({ pieceId }) => pieceId === focusedPiece.pieceId);
    return original ? importedOutlineCurves(original, focusedPiece) : [];
  }, [baseFixture.pieces, focusedPiece, workspacePattern.pieces]);
  const selectedPatternMark = patternMarks.find(({ id }) => id === selectedMarkId);
  const selectedTrim =
    selectedPatternMark &&
    (selectedPatternMark.garmentLabel
      ? 'label'
      : selectedPatternMark.hardware
        ? 'hardware'
        : selectedPatternMark.lacing
          ? 'lacing'
          : undefined);
  function editTrim(mark: PatternMark) {
    setFinishError(false);
    if (mark.garmentLabel) setLabelLibrary({ id: mark.id, value: mark.garmentLabel });
    if (mark.hardware) setHardwareLibrary({ id: mark.id, value: mark.hardware });
    if (mark.lacing) setLaceDraft({ id: mark.id, value: mark.lacing });
  }
  const markedWaistband =
    selectedPatternMark?.waistband ??
    patternMarks.find(
      ({ waistband }) =>
        waistband &&
        selectedPatternMark?.stitchFinish?.groupId === 'waistband:' + waistband.id + ':stitch',
    )?.waistband;
  const selectedWaistband =
    markedWaistband ??
    patternMarks.find(({ pieceId, waistband }) => waistband && pieceId === focusedPiece?.pieceId)
      ?.waistband;
  const editingCurve = Boolean(focusedPiece && curvePieceId === focusedPiece.pieceId);
  // Keep the edited piece in place for both the drag preview and the committed
  // layout without changing the user's persistent movement lock.
  const tableMovementLocks = useMemo(
    () => (editingCurve && curvePieceId ? new Set(lockedPieceIds).add(curvePieceId) : lockedPieceIds),
    [editingCurve, curvePieceId, lockedPieceIds],
  );
  useEffect(() => {
    if (editingCurve)
      canvasSurface.current
        ?.querySelector<SVGElement>('[data-contour-point]')
        ?.focus({ preventScroll: true });
  }, [editingCurve]);
  const selectedPieceLabel =
    artwork.pieces.find(({ pieceId }) => pieceId === selectedPieceId)?.label ?? selectedPieceId;

  const originalFocusedPiece = baseFixture.pieces.find(
    ({ pieceId }) => pieceId === focusedPiece?.pieceId,
  );
  const focusedDraftGrade = workspacePattern.pieces.find(({ id }) => id === focusedPiece?.pieceId);
  const focusedEdit =
    originalFocusedPiece &&
    (pieceEdits[originalFocusedPiece.pieceId] ??
      defaultPieceEdit(originalFocusedPiece, selectedPieceLabel ?? originalFocusedPiece.pieceId));
  const focusedFeatures = focusedPiece && shirtConstructionFeatures(fixture, focusedPiece.pieceId);
  const review = useMemo(() => focusedPiece && !fixture.canonicalShirt && !fixture.gradedShirt && !source.draft
      ? importReview(fixture, focusedPiece.pieceId, workspacePattern.symmetryLinks)
      : undefined, [fixture, focusedPiece, source.draft, workspacePattern.symmetryLinks]);
  const focusedCut = useMemo(
    () =>
      focusedPiece &&
      (cuttingOutlines.get(focusedPiece.pieceId) ??
        focusedFeatures?.seamAllowance?.cut ??
        focusedPiece.contours[0].vertices.map(({ pointMm }) => pointMm)),
    [cuttingOutlines, focusedFeatures, focusedPiece],
  );
  const focusedCutQuantity = focusedFeatures?.quantity ?? 1;
  const focusedSewing = useMemo(
    () => focusedPiece && shirtStitchingContour(fixture, focusedPiece.pieceId),
    [fixture, focusedPiece],
  );
  const focusedFusingSource = useMemo<InterfacingSource>(
    () => ({
      importedShape:
        focusedPiece &&
        fixture.authoredInterfacings?.get(focusedPiece.pieceId)?.source.importedShape,
      sewing: focusedSewing,
      holes: fixture.tableProjection.pieces
        .find(({ pieceId }) => pieceId === focusedPiece?.pieceId)
        ?.contours.filter(({ role }) => role === 'hole')
        .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm)),
      grain: focusedFeatures?.grain,
      allowanceMm: focusedEdit?.allowanceMm,
      internals: focusedFeatures?.internal.map((line) => ({
        layer: line.label || 'Internal',
        closed: line.closed,
        points: [...line.pts],
      })),
    }),
    [
      focusedEdit?.allowanceMm,
      focusedFeatures,
      focusedPiece,
      focusedSewing,
      fixture.tableProjection,
      fixture.authoredInterfacings,
    ],
  );
  const focusedFusing = focusedPiece && focusedEdit && focusedCut && (
    <ShirtInterfacingFields
      key={'fusing:' + focusedPiece.pieceId}
      pieceId={focusedPiece.pieceId}
      surfaceRef={canvasSurface}
      canvasVisible={viewMode !== 'mannequin-only'}
      onPreview={setFusingPreview}
      value={focusedEdit.interfacing}
      outline={focusedCut}
      source={focusedFusingSource}
      disabled={running || importing}
      open={fusingPanelPieceId === focusedPiece.pieceId}
      onOpenChange={(open) => setFusingPanelPieceId(open ? focusedPiece.pieceId : undefined)}
      onZoneCanvas={setFusingZoneCanvas}
      onFitPiece={() => focusPattern(false)}
      onOpenCanvas={() => {
        if (viewMode === 'mannequin-only') setViewMode('desktop-only');
        const surface = canvasSurface.current;
        const bounds = surface?.getBoundingClientRect();
        const piece = surface
          ?.querySelector(
            '[data-cad-zero-connect-piece="' +
              CSS.escape(focusedPiece.pieceId) +
              '"] [data-cad-zero-connect-material]',
          )
          ?.getBoundingClientRect();
        if (
          !bounds ||
          !piece ||
          piece.right < bounds.left ||
          piece.left > bounds.right ||
          piece.bottom < bounds.top ||
          piece.top > bounds.bottom
        )
          focusPattern(false);
      }}
      drawingOutline={fusingZone?.pieceId === focusedPiece.pieceId}
      baseSize={fixture.projection.sizeToken}
      gradeContours={fixture.gradeContours.get(focusedPiece.pieceId)}
      gradeSources={fixture.gradedFusingSources?.get(focusedPiece.pieceId)}
      stripSelection={
        fusingEdges?.pieceId === focusedPiece.pieceId ? fusingEdges?.edges : undefined
      }
      onChange={(interfacing) => {
        savePieceEdit(focusedPiece.pieceId, { ...focusedEdit, interfacing });
        setFusingEdges(undefined);
      }}
      onDrawZone={(settings) => {
        if (!settings) {
          if (fusingZone?.pieceId === focusedPiece.pieceId) {
            internalDrawing.begin();
            setFusingZone(undefined);
          }
          return;
        }
        const rings = fusingZoneRings(settings, focusedCut, focusedFusingSource);
        beginInternalDrawing('polygon');
        setFusingZone({ pieceId: focusedPiece.pieceId, settings, rings });
      }}
      onPickEdges={(edges) => {
        if (!edges || fusingEdges?.pieceId === focusedPiece.pieceId) {
          setFusingEdges(undefined);
          return;
        }
        selectCanvasTool();
        if (viewMode === 'mannequin-only') setViewMode('desktop-only');
        setFusingEdges({ pieceId: focusedPiece.pieceId, edges });
      }}
    />
  );
  const liningSourceId = fixture.authoredLayers?.find(
    ({ pieceId }) => pieceId === focusedPiece?.pieceId,
  )?.sourceId;
  const hasLinkedLining = fixture.authoredLayers?.some(
    ({ sourceId, side }) => sourceId === focusedPiece?.pieceId && side === 'under',
  );
  const canEditFocusedAllowance = Boolean(
    focusedDraftGrade && !focusedDraftGrade.sewing && !focusedEdit?.allowanceProfile,
  );
  const cutSlotLabels = useMemo(
    () =>
      new Map(
        [...(fixture.patternSlots ?? [])].flatMap(([id, slot]) =>
          slot === PURPOSE.main ? [] : [[id, shirtPatternSlots[slot].label] as const],
        ),
      ),
    [fixture.patternSlots],
  );
  const visibleSeams = useMemo(
    () =>
      canvasSew.mode || seamMode === 'all'
        ? fixture.seams
        : seamMode === 'single' && seam
          ? [seam]
          : [],
    [canvasSew.mode, fixture.seams, seam, seamMode],
  );
  const fabric = useMemo(() => shirtFabric(design.material), [design.material]);
  const surfaceChart = acceptedCloth?.patternPositionsMm;
  const surfaceRanges = acceptedCloth?.ranges;
  const locatePomSurface = useMemo(
    () =>
      surfaceChart && surfaceRanges ? indexPomSurface(surfaceChart, surfaceRanges) : undefined,
    [surfaceChart, surfaceRanges],
  );
  const pomBindings = useMemo(() => {
    const bindings = new Map<string, NonNullable<ReturnType<typeof bindPomPath>>[]>();
    if (!locatePomSurface) return bindings;
    const paths = new Map<
      string,
      { pieceId: string; points: readonly ShirtPoint[]; partIndex?: number }[]
    >();
    for (const [pieceId, entries] of visiblePomPaths) {
      if (hiddenPieceIds.has(pieceId)) continue;
      for (const { pom, points, partIndex } of entries) {
        const previous = paths.get(pom.id) ?? [];
        previous.push({ pieceId, points, partIndex });
        paths.set(pom.id, previous);
      }
    }
    for (const pom of annotations) {
      const row = paths.get(pom.id);
      if (!row?.length) continue;
      if (pom.torsoSection) {
        const { size, paths } = pom.torsoSection;
        if (
          size !== fixture.projection.sizeToken ||
          paths.some(({ pieceId }) => hiddenPieceIds.has(pieceId))
        )
          continue;
        const samples = paths.map(({ pieceId, points }) =>
          points.map((at) => locatePomSurface({ pieceId, at })),
        );
        if (samples.every((path) => path.every((point) => point !== undefined)))
          bindings.set(pom.id, samples);
      } else if (pom.spatial) {
        const { from, to } = pom.spatial;
        if (hiddenPieceIds.has(from.pieceId) || hiddenPieceIds.has(to.pieceId)) continue;
        const a = locatePomSurface(from),
          b = locatePomSurface(to);
        if (a && b) bindings.set(pom.id, [[a, b]]);
      } else {
        const sampled = row
          .sort((a, b) => (a.partIndex ?? 0) - (b.partIndex ?? 0))
          .map((path) => bindPomPath(path, locatePomSurface));
        const count = pom.pin ? 1 : pomPatternReadings.get(pom.id)?.segments.length;
        if (sampled.length === count && sampled.every((path) => path !== undefined))
          bindings.set(pom.id, sampled);
      }
    }
    return bindings;
  }, [
    locatePomSurface,
    visiblePomPaths,
    hiddenPieceIds,
    annotations,
    pomPatternReadings,
    fixture.projection.sizeToken,
  ]);
  const surfacePomMarks = useMemo(() => {
    const marks = new Map<string, PomSurfaceMark>();
    if (!acceptedCloth?.isCurrent() || running || measuringSurface || calloutPlacement)
      return marks;
    for (const pom of annotations) {
      const bindings = pomBindings.get(pom.id);
      const reading =
        bindings &&
        readPomSurface(acceptedCloth, bindings, pom.fullRound, Boolean(pom.torsoSection));
      if (reading) marks.set(pom.id, { pom, reading });
    }
    return marks;
  }, [acceptedCloth, measuringSurface, calloutPlacement, annotations, pomBindings, running]);
  const measuredPomMm = useMemo(
    () =>
      new Map(
        Array.from(surfacePomMarks).flatMap(([id, { reading }]) =>
          reading.mm === undefined ? [] : [[id, reading.mm] as const],
        ),
      ),
    [surfacePomMarks],
  );
  const measureClothPoint = useCallback(
    (hit: MeasurementSurfaceAcceptedClothPointV1) => {
      if (!acceptedCloth?.isCurrent()) return;
      if (surfaceMethod === 'torso') {
        const section = fittedTorsoSection(hit);
        setTorsoDraft(section);
        setSurfaceError(
          section
            ? ''
            : 'No closed section here. Pick a spot between armhole and hem.',
        );
        return;
      }
      const anchor = patternPointAtClothHit(acceptedCloth, hit);
      if (!anchor) return;
      setSurfaceError('');
      if (
        !firstSurfacePoint ||
        (surfaceMethod === 'line' && firstSurfacePoint.pieceId !== anchor.pieceId)
      ) {
        if (firstSurfacePoint)
          setSurfaceError('The line must stay on one piece. A new start point was set.');
        setFirstSurfacePoint(anchor);
        setSurfaceAnchors(undefined);
        return;
      }
      if (
        firstSurfacePoint.pieceId === anchor.pieceId &&
        Math.hypot(firstSurfacePoint.at.x - anchor.at.x, firstSurfacePoint.at.y - anchor.at.y) < 0.1
      ) {
        setSurfaceError('Pick a distinct second point.');
        return;
      }
      setSurfaceAnchors([firstSurfacePoint, anchor]);
      setFirstSurfacePoint(undefined);
    },
    [acceptedCloth, firstSurfacePoint, surfaceMethod, fixture, body, hiddenPieceIds],
  );
  const shownSurfaceAnchors = useMemo(() => {
    if (!surfaceDraftPointPreview || !surfaceAnchors) return surfaceAnchors;
    const { index, point } = surfaceDraftPointPreview;
    return index === 0
      ? ([point, surfaceAnchors[1]] as const)
      : ([surfaceAnchors[0], point] as const);
  }, [surfaceDraftPointPreview, surfaceAnchors]);
  const surfaceDraft = useMemo(() => {
    if (!acceptedCloth?.isCurrent() || !shownSurfaceAnchors || !locatePomSurface) return;
    const [from, to] = shownSurfaceAnchors;
    if (surfaceMethod === 'distance') {
      const a = locatePomSurface(from),
        b = locatePomSurface(to);
      const reading = a && b ? readPomSurface(acceptedCloth, [[a, b]]) : undefined;
      return reading?.mm !== undefined ? { reading } : undefined;
    }
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === from.pieceId);
    if (
      !piece ||
      !pointOnPomFabric(fixture, piece, from.at) ||
      !pointOnPomFabric(fixture, piece, to.at)
    )
      return;
    const part = {
      a: pomInsideAnchor(piece, from.at),
      b: pomInsideAnchor(piece, to.at),
      mode: 'straight' as const,
    };
    const flat = evaluateShirtPom(fixture, { parts: [part] }, fixture.projection.sizeToken);
    if (!flat) return;
    const binding = bindPomPath(flat.segments[0], locatePomSurface);
    const reading = binding ? readPomSurface(acceptedCloth, [binding]) : undefined;
    return { part, flat, reading };
  }, [acceptedCloth, shownSurfaceAnchors, locatePomSurface, surfaceMethod, fixture]);

  type EditableSurfaceEndpoint = PomSurfaceEndpoint &
    (
      | { kind: 'draft'; index: 0 | 1 }
      | { kind: 'distance'; pomId: string; end: 'from' | 'to' }
      | { kind: 'pattern'; pomId: string; part: number; end: 'a' | 'b' }
    );
  const surfaceEndpoints = useMemo<EditableSurfaceEndpoint[]>(() => {
    if (
      !acceptedCloth?.isCurrent() ||
      !locatePomSurface ||
      running ||
      poseEditing ||
      calloutPlacement
    )
      return [];
    if (measuringSurface && surfaceMethod !== 'torso') {
      const start = surfaceDraftPointPreview?.point ?? firstSurfacePoint;
      const points = shownSurfaceAnchors ?? (start ? ([start] as const) : []);
      return points.flatMap((point, index) => {
        const hit = locatePomSurface(point);
        const world = hit && worldShirtSurfacePoint(acceptedCloth, hit);
        if (!world) return [];
        return [
          {
            kind: 'draft',
            index: index === 0 ? 0 : 1,
            id: `draft:${index}`,
            world,
            label: index === 0 ? '3D measurement · Start point' : '3D measurement · End point',
          },
        ];
      });
    }
    const selected =
      activeAnnotation && showsAnnotationIn3D(activeAnnotation)
        ? annotations.find(({ id }) => id === activeAnnotation)
        : undefined;
    const reading = selected && surfacePomMarks.get(selected.id)?.reading;
    if (!selected || !reading || selected.torsoSection || selected.pin) return [];
    if (selected.spatial) {
      const path = reading.paths[0];
      if (!path || path.length < 2) return [];
      return [
        {
          kind: 'distance',
          pomId: selected.id,
          end: 'from',
          id: selected.id + ':from',
          world: path[0],
          label: `3D · ${selected.name} · Start point`,
        },
        {
          kind: 'distance',
          pomId: selected.id,
          end: 'to',
          id: selected.id + ':to',
          world: path.at(-1)!,
          label: `3D · ${selected.name} · End point`,
        },
      ];
    }
    return selected.parts.flatMap((segment, part) => {
      const path = reading.paths[part];
      if (!path || path.length < 2) return [];
      const label = `3D · ${selected.name}${selected.parts.length > 1 ? ` · Section ${part + 1}` : ''}`;
      const joined =
        part > 0 && JSON.stringify(selected.parts[part - 1].b) === JSON.stringify(segment.a);
      return [
        ...(!joined
          ? [
              {
                kind: 'pattern' as const,
                pomId: selected.id,
                part,
                end: 'a' as const,
                id: `${selected.id}:${part}:a`,
                world: path[0],
                label: label + ' · Start point',
              },
            ]
          : []),
        ...(segment.direction !== 'around'
          ? [
              {
                kind: 'pattern' as const,
                pomId: selected.id,
                part,
                end: 'b' as const,
                id: `${selected.id}:${part}:b`,
                world: path.at(-1)!,
                label: label + ' · End point',
              },
            ]
          : []),
      ];
    });
  }, [
    acceptedCloth,
    activeAnnotation,
    annotations,
    calloutPlacement,
    firstSurfacePoint,
    locatePomSurface,
    measuringSurface,
    poseEditing,
    running,
    showsAnnotationIn3D,
    shownSurfaceAnchors,
    surfaceDraftPointPreview,
    surfaceMethod,
    surfacePomMarks,
  ]);

  const projectPomMarks = useCallback<MeasurementSurfaceAnnotationProjectionV1>(
    (project, viewport, isOccluded, _patternPointWorld, pickClothPoint) => {
      surfacePick.current = pickClothPoint;
      positionSurfaceMarks(
        pomSurfaceOverlay.current,
        surfacePomMarks,
        project,
        viewport,
        activeAnnotation,
        isOccluded,
        torsoDraft?.points,
        surfaceEndpoints,
      );
    },
    [surfacePomMarks, activeAnnotation, torsoDraft, surfaceEndpoints],
  );

  function explainPlacementMiss(hint: string) {
    setCalloutPlacement((current) =>
      current && current === calloutPlacement ? { ...current, hint } : current,
    );
  }

  function placeCalloutOnCloth(hit: MeasurementSurfaceAcceptedClothPointV1) {
    if (!calloutPlacement) return;
    if (!acceptedCloth?.isCurrent()) {
      explainPlacementMiss('The fit has changed. Run the fitting again or place the note in 2D.');
      return;
    }
    const picked = patternPointAtClothHit(acceptedCloth, hit);
    const piece = picked && fixture.pieces.find(({ pieceId }) => pieceId === picked.pieceId);
    if (!picked || !piece || !pointOnPomFabric(fixture, piece, picked.at)) {
      explainPlacementMiss('Cannot match this point to a piece. Try the middle of a panel or pin in 2D.');
      return;
    }
    try {
      saveCalloutPlacement(calloutPlacement.id, pomInsideAnchor(piece, picked.at));
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }
  const fitMapValues =
    fitMapKind === 'pressure'
      ? acceptedCloth?.fitMapValues?.pressurePa
      : fitMapKind === 'strain'
        ? acceptedCloth?.fitMapValues?.strain
        : undefined;
  const fitMap = useMemo(() => {
    if (!fitMapKind || !fitMapValues || !acceptedCloth?.isCurrent()) return undefined;
    return {
      kind: fitMapKind,
      frameNumber: acceptedCloth.frameNumber,
      positionsM: acceptedCloth.positionsM,
      valuesInDrawOrder: fitMapValues,
      maximum: fitMapLimits[fitMapKind] * (fitMapKind === 'strain' ? 0.01 : 1000),
      selectedPoint: fitMapPoint,
      onMiss: clearFitMapPoint,
    };
  }, [acceptedCloth, clearFitMapPoint, fitMapKind, fitMapLimits, fitMapPoint, fitMapValues]);
  const fitMapTriangle = fitMap?.selectedPoint?.triangleIndex;
  const fitMapReading = fitMapTriangle === undefined ? undefined : fitMapValues?.[fitMapTriangle];
  const fitMapRange =
    fitMapTriangle === undefined
      ? undefined
      : acceptedCloth?.ranges.find(
          ({ triangleOffset, triangleCount }) =>
            fitMapTriangle >= triangleOffset && fitMapTriangle < triangleOffset + triangleCount,
        );
  const fitMapPieceId = fitMapRange?.sourcePiece?.pieceId ?? fitMapRange?.patternPieceId;
  const insideTargets = useMemo(() => {
    const pieces = new Set(
      acceptedCloth?.ranges.map(
        ({ sourcePiece, patternPieceId }) => sourcePiece?.pieceId ?? patternPieceId,
      ),
    );
    return assemblyInspections(
      fixture,
      seamMode === 'single' ? seam : undefined,
      selectedFastenerId,
      referencePose,
    ).filter(({ layers }) => layers.every(({ pieceId }) => pieces.has(pieceId)));
  }, [fixture, referencePose, seamMode, seam, selectedFastenerId, acceptedCloth?.ranges]);
  const insideTarget =
    insideAssembly && insideTargets.find(({ id }) => id === insideAssembly.targetId);
  const insideGeometry = useMemo(
    () =>
      insideTarget && acceptedCloth?.isCurrent()
        ? inspectAssembly(insideTarget, fixture, acceptedCloth, undefined, locatePomSurface)
        : undefined,
    [insideTarget, acceptedCloth, fixture, locatePomSurface],
  );
  const inspectionCamera = useMemo(() => {
    const camera = insideGeometry?.camera;
    if (!camera || !insideAssembly?.outside) return camera;
    const [x, y, z] = camera.direction;
    return { ...camera, direction: [-x, -y, -z] as const };
  }, [insideGeometry, insideAssembly?.outside]);
  const inspectionAppearance = useMemo(
    () => (insideGeometry ? { ...appearance, visibleDesign: true } : appearance),
    [appearance, Boolean(insideGeometry)],
  );
  const canInspectAssembly = Boolean(
    insideTargets.length &&
      acceptedCloth?.isCurrent() &&
      !running &&
      !settlingCloth &&
      !importing &&
      !poseEditing,
  );
  function openInsideAssembly(id?: string) {
    if (!canInspectAssembly) return;
    const fastenerTarget = selectedFastenerId
      ? insideTargets.find((target) => target.focusFastener === selectedFastenerId)
      : undefined;
    const targetId = id ?? fastenerTarget?.id ?? insideTargets[0]?.id;
    if (!targetId) return;
    setInsideAssembly((current) => ({
      targetId,
      previousMode: current?.previousMode ?? (viewMode === 'desktop-only' ? viewMode : undefined),
    }));
    if (viewMode === 'desktop-only') setViewMode('mannequin-only');
  }
  function closeInsideAssembly() {
    if (insideAssembly?.previousMode) setViewMode(insideAssembly.previousMode);
    setInsideAssembly(undefined);
  }
  useEffect(() => {
    if (insideAssembly && (!finishing || !insideGeometry || !canInspectAssembly))
      closeInsideAssembly();
  }, [insideAssembly, insideGeometry, canInspectAssembly, finishing]);

  const inspectionCloth = useMemo<ShirtClothFrame | undefined>(() => {
    if (!acceptedCloth || !insideTarget || !insideGeometry || !inspectionCamera) return;
    const { frameNumber, positionsM } = acceptedCloth;
    const shown = new Map(
      insideTarget.layers
        .filter(({ pieceId }) => !insideAssembly?.solo || pieceId === insideAssembly.solo)
        .map(({ pieceId, color }) => [pieceId, color]),
    );
    const lines = insideGeometry.lines.filter(({ pieceId }) => shown.has(pieceId));
    const lift = (point: readonly [number, number, number]) =>
      point.map((value, i) => value + inspectionCamera.direction[i]! * 0.0007);
    const points = lines.flatMap(({ a, b }) => [...lift(a), ...lift(b)]);
    const colors = lines.flatMap(({ color }) => [color, color]);
    const marker = insideGeometry.depths;
    if (marker && !marker.coincident && !insideAssembly?.solo && !insideAssembly?.outside) {
      const [x, y, z] = lift(marker.point);
      points.push(x - 0.003, y, z, x + 0.003, y, z, x, y - 0.003, z, x, y + 0.003, z);
      colors.push(0xffffff, 0xffffff, 0xffffff, 0xffffff);
    }
    const visibleButtons = new Set(
      insideTarget.fasteners
        .filter(({ a }) => shown.has(a.pieceId))
        .flatMap(({ id }) => [id, id + ':underbutton']),
    );
    return {
      ...acceptedCloth,
      live: undefined,
      fitMap: undefined,
      showBackside: true,
      grab: undefined,
      onSelectPiece: undefined,
      onActivateButton: undefined,
      onSlideButton: undefined,
      onMeasurePoint: undefined,
      onProjectAnnotations: undefined,
      artwork: undefined,
      labels: undefined,
      buttons: acceptedCloth.buttons?.filter(
        (button) =>
          (button.id !== undefined && visibleButtons.has(button.id)) ||
          Boolean(button.look?.clothPieceId && shown.has(button.look.clothPieceId)),
      ),
      zippers: acceptedCloth.zippers?.filter(
        ({ clothPieceId }) => clothPieceId && shown.has(clothPieceId),
      ),
      ranges: acceptedCloth.ranges.map((range) => {
        const pieceId = range.sourcePiece?.pieceId ?? range.patternPieceId ?? '';
        const color = shown.get(pieceId);
        return { ...range, visible: color !== undefined, color: color ?? range.color };
      }),
      nativeInternalLines: {
        frameNumber,
        positionsM,
        segmentsM: Float32Array.from(points),
        threadStart: 0,
        threadColors: Uint32Array.from(colors),
      },
    };
  }, [
    acceptedCloth,
    insideTarget,
    insideGeometry,
    inspectionCamera,
    insideAssembly?.solo,
    insideAssembly?.outside,
  ]);
  const showHemThread = !finishing || finishView.stitches;
  const hemChart = useMemo(
    () =>
      surfaceChart && surfaceRanges
        ? fittedHemChart(fixture, surfaceChart, surfaceRanges, cutOnFoldPlans, showHemThread)
        : undefined,
    [fixture, surfaceChart, surfaceRanges, cutOnFoldPlans, showHemThread],
  );
  const fittedGarmentView = useMemo(() => {
    if (!acceptedCloth) return undefined;
    const tintButtons = (frame: ShirtClothFrame): ShirtClothFrame['buttons'] =>
      frame.buttons?.flatMap((marker) => {
        const button = visibleButton(marker, frame, hiddenPieceIds);
        if (!button) return [];
        const pieceId = button.look?.clothPieceId ?? button.shadePieceId;
        if (!pieceId) return [button];
        if (hiddenPieceIds.has(pieceId)) return [];
        const dye = design.pieceColors[pieceId] ?? bandColors.get(pieceId) ?? design.color;
        const color = Number.parseInt(dye.slice(1), 16);
        if (!button.shadePieceId) return [{ ...button, color }];
        const shade = (shift: number) => Math.round(((color >> shift) & 255) * 0.7) << shift;
        const { button: style, sewing } = initialButtonSettings.finish;
        // A plain mark has no authored finish. Use the existing matte preset
        // so the light cannot wash out its color at a particular angle.
        return [
          {
            ...button,
            style,
            look: { material: 'matt-resin' as const, sewing },
            color: shade(16) | shade(8) | shade(0),
          },
        ];
      });
    const threadDye = (id: string) =>
      Number.parseInt((design.pieceColors[id] ?? bandColors.get(id) ?? design.color).slice(1), 16);
    const dyedThreads = edgeThreadColors(acceptedCloth, threadDye);
    const projectDetails = (frame: ShirtClothFrame): LiveDetails => {
      const { frameNumber, positionsM } = frame;
      const segmentsM = measuringSurface
        ? new Float32Array(
            surfaceDraft?.reading?.paths.flatMap((points) =>
              points.slice(1).flatMap((point, index) => [...points[index], ...point]),
            ) ?? [],
          )
        : showAllSeams
          ? Float32Array.from(
              fixture.seams.flatMap(({ operationNumber }) => {
                const all = frame.seamPairsForOperation(operationNumber);
                const middle = Math.floor(all.length / 12) * 6;
                return Array.from(all.subarray(middle, middle + 6));
              }),
            )
          : seamMode === 'single' && seam
            ? shirtSeamTrace(frame.seamPairsForOperation(seam.operationNumber))
            : new Float32Array();
      const stitchVertices = frame.stitchVertexCount ?? 0;
      const stitches =
        finishing && !finishView.stitches
          ? undefined
          : visibleStitches(
              frame,
              hiddenPieceIds,
              frame.threadColors === acceptedCloth.threadColors
                ? dyedThreads
                : edgeThreadColors(frame, threadDye),
            );
      const thread = frame.threadSegmentsM?.subarray(stitchVertices * 3);
      const visibleLines = thread?.length
        ? new Float32Array(segmentsM.length + thread.length)
        : segmentsM;
      if (thread?.length) {
        visibleLines.set(segmentsM);
        visibleLines.set(thread, segmentsM.length);
      }
      return {
        buttons: tintButtons(frame),
        labels: frame.labels,
        zippers: frame.zippers?.flatMap((surface) => {
          if (
            finishing &&
            !finishView.stitches &&
            (surface.part === 'topstitch' || surface.part === 'bartack')
          )
            return [];
          if (!surface.clothPieceId) return [surface];
          const id = surface.clothPieceId;
          if (hiddenPieceIds.has(id)) return [];
          const color = design.pieceColors[id] ?? bandColors.get(id) ?? design.color;
          return [{ ...surface, color: Number.parseInt(color.slice(1), 16) }];
        }),
        nativeInternalLines: {
          positionsM,
          frameNumber,
          segmentsM: visibleLines,
          threadStart: thread?.length ? segmentsM.length / 3 : undefined,
          threadColors: frame.threadColors?.subarray(stitchVertices),
          stitches,
        },
      };
    };
    const view: ShirtClothFrame = {
      ...acceptedCloth,
      ...projectDetails(acceptedCloth),
      hemChart: fitMap ? undefined : hemChart,
      fitMap,
      grab:
        measuringSurface || fitMapKind || playbackPaused || movingPom || calloutPlacement?.view === '3d'
          ? undefined
          : acceptedCloth.grab,
      onSlideButton:
        finishing && !measuringSurface && !calloutPlacement && !movingPom && !fitMapKind
          ? (id: string, fraction: number) => {
              const [, group, field, copy] = id.split(':');
              const zip = fixture.seams.find(({ zipper }) => zipper?.group === group)?.zipper;
              if (!zip || !group || !isZipField(field)) return;
              applyZipPosition(group, zipperChange(zip, field, fraction));
              pickFittedZipper(group, field, copy === 'fold-copy', fraction);
            }
          : undefined,
      onActivateButton:
        finishing && !measuringSurface && !calloutPlacement && !movingPom && !fitMapKind
          ? (id: string) => {
              if (id.startsWith('zip:')) {
                const [, group, field, copy] = id.split(':');
                if (group && isZipField(field))
                  pickFittedZipper(group, field, copy === 'fold-copy');
                return;
              }
              if (id.startsWith('eyelet:') || id.endsWith(':underbutton')) return;
              if (id.startsWith('hardware:')) {
                const mark = patternMarks.find((entry) => id === 'hardware:' + entry.id);
                if (mark) {
                  setSelectedMarkId(mark.id);
                  selectPiece(mark.pieceId);
                }
                return;
              }
              const pair = effectiveShirtFasteners(fixture).find(
                (candidate) => candidate.id === id,
              );
              if (!pair) return;
              selectFastenerOnCanvas(id, pair.a.pieceId, 'a');
              toggleClosure(id);
              setFitAfterClosure(true);
            }
          : undefined,
      onMeasureMiss:
        calloutPlacement?.view === '3d'
          ? () => explainPlacementMiss('No fabric here. Rotate the garment and try another point.')
          : undefined,
      onMeasurePoint:
        calloutPlacement?.view === '3d'
          ? placeCalloutOnCloth
          : movingPom?.view === '3d'
            ? placeMovedPomOnCloth
            : fitMap
              ? setFitMapPoint
              : measuringSurface
                ? measureClothPoint
                : undefined,
      onProjectAnnotations:
        surfacePomMarks.size || torsoDraft || surfaceEndpoints.length ? projectPomMarks : undefined,
      ranges: acceptedCloth.ranges.map((range) => {
        const pieceId = range.sourcePiece?.pieceId ?? range.patternPieceId ?? '';
        const color =
          (range.waistbandId && !casingPrints.has(pieceId)
            ? casingColors.get(range.waistbandId)
            : undefined) ??
          design.pieceColors[pieceId] ??
          bandColors.get(pieceId) ??
          design.color;
        return {
          ...range,
          visible: !hiddenPieceIds.has(pieceId),
          color: Number.parseInt(color.slice(1), 16),
          // A catalogue weight class drives drape but supplies no weave.
          // Make this choice on the view so a cached fit can serve either selection.
          fabricPreset: design.catalogFabric && range.inheritsFabric ? null : range.fabricPreset,
          roughness:
            !separateStock(fixture, pieceId) &&
            (!range.fabricPreset || range.fabricPreset === drapeFabrics.get(design.material)?.id)
              ? design.catalogFabric?.roughness
              : undefined,
        };
      }),
    };
    return withLiveCloth(
      fitMap ? view : attachShirtArtworkToCloth(view, artworkChart, clothPrints),
      projectDetails,
    );
  }, [
    acceptedCloth,
    surfaceDraft,
    fitMap,
    fitMapKind,
    finishing,
    finishView.stitches,
    colorways,
    customSeams,
    selectedIndex,
    clothPrints,
    casingPrints,
    artworkChart,
    hemChart,
    design.color,
    design.material,
    design.catalogFabric?.roughness,
    design.pieceColors,
    bandColors,
    casingColors,
    fixture.seams,
    hiddenPieceIds,
    measureClothPoint,
    projectPomMarks,
    playbackPaused,
    calloutPlacement,
    callouts,
    movingPom,
    pointsOfMeasure,
    locatePomSurface,
    fixture,
    surfacePomMarks,
    torsoDraft,
    surfaceEndpoints,
    measuringSurface,
    patternMarks,
    seam,
    seamMode,
    showAllSeams,
  ]);
  const frozenPieces = acceptedCloth?.frozenPieces;
  const canFreezePieces = Boolean(
    acceptedCloth?.freezePiece && acceptedCloth.isCurrent() && !running,
  );
  const fittingPieceIds = useMemo(
    () =>
      new Set(
        acceptedCloth?.ranges.flatMap(({ sourcePiece, patternPieceId }) => {
          const id = sourcePiece?.pieceId ?? patternPieceId;
          return id ? [id] : [];
        }) ?? [],
      ),
    [acceptedCloth?.ranges],
  );
  const freezeSelection =
    selectedPieceId && fittingPieceIds.has(selectedPieceId) ? selectedPieceId : '';
  const selectionFrozen = Boolean(freezeSelection && frozenPieces?.has(freezeSelection));

  async function togglePieceFreeze(pieceId: string) {
    if (!acceptedCloth?.freezePiece || !canFreezePieces || freezePending || !pieceId) return;
    const owner = run.current;
    setFreezeError(undefined);
    setFreezePending(true);
    try {
      await acceptedCloth.freezePiece(pieceId, !frozenPieces?.has(pieceId));
    } catch (reason) {
      if (run.current === owner)
        setFreezeError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (run.current === owner) setFreezePending(false);
    }
  }

  // Framing the pattern uses the table bounds, even while the mannequin is loading.
  const patternNavigationAvailable = Boolean(
    !running &&
      !importing &&
      !poseEditing &&
      !insideGeometry &&
      !fitMapKind &&
      !measuringSurface &&
      !calloutPlacement &&
      !movingPom &&
      !techPackOpen &&
      (!acceptedCloth || acceptedCloth.isCurrent()),
  );
  const pieceNavigationAvailable = patternNavigationAvailable && Boolean(body);
  const visible3DSelection = [...selectedPatternPieceIds].filter(
    (id) =>
      appearance.visibleDesign &&
      !hiddenPieceIds.has(id) &&
      (!acceptedCloth || fittingPieceIds.has(id)),
  );
  const clothView = useMemo(() => {
    if (inspectionCloth) return inspectionCloth;
    if (!fittedGarmentView) return undefined;
    const canPickPiece = pieceNavigationAvailable && appearance.visibleDesign;
    return withLiveCloth({
      ...fittedGarmentView,
      grab:
        !togglePick &&
        appearance.visibleDesign &&
        fittedGarmentView.ranges.some(({ visible }) => visible !== false)
          ? fittedGarmentView.grab
          : undefined,
      onSelectPatternPiece: canPickPiece
        ? (id: string) => {
            if (fittingPieceIds.has(id)) selectPiece(id, togglePick);
          }
        : undefined,
      highlightedPatternPieceIds:
        canPickPiece && selectedPatternPieceIds.size ? selectedPatternPieceIds : undefined,
      ranges:
        !frozenPieces?.size || fitMap
          ? fittedGarmentView.ranges
          : fittedGarmentView.ranges.map((range) => {
              const id = range.sourcePiece?.pieceId ?? range.patternPieceId;
              return id && frozenPieces.has(id) ? { ...range, color: 0x7d9bac } : range;
            }),
    });
  }, [
    inspectionCloth,
    fittedGarmentView,
    pieceNavigationAvailable,
    appearance.visibleDesign,
    fittingPieceIds,
    togglePick,
    selectPiece,
    selectedPatternPieceIds,
    frozenPieces,
    fitMap,
  ]);
  const project = useMemo<ShirtProjectState>(
    () => ({
      placements: draft.placements ?? placement,
      mannequin: pickedMannequin && {
        ...mannequinChoice(selectedModel),
        modelId: pickedMannequin.modelId,
        edited: Object.keys(mannequinSizes),
        pose: pose.binding?.document,
      },
      fabric,
      color: design.color,
      colorways,
      artwork: artwork.images,
      patternMarks,
      draftSheets,
      darts,
      elastic: elasticOperations,
      tablePlacements,
      shirtReference: referencePose,
      surfaceMeasurements,
      pointsOfMeasure,
      measurementSpec,
      callouts,
      editable: {
        draftName: draftProject?.name,
        geometry: workspacePattern,
        edits: pieceEdits,
        seams: customSeams,
      },
      gradingRules: sourceFiles?.rul,
      skippedSeamIds: skippedSeams.size ? [...skippedSeams] : undefined,
    }),
    [
      draft.placements,
      placement,
      pickedMannequin,
      selectedModel,
      mannequinSizes,
      pose.binding?.document,
      fabric,
      design.color,
      colorways,
      artwork.images,
      patternMarks,
      draftSheets,
      darts,
      elasticOperations,
      tablePlacements,
      referencePose,
      surfaceMeasurements,
      pointsOfMeasure,
      measurementSpec,
      callouts,
      draftProject?.name,
      workspacePattern,
      pieceEdits,
      customSeams,
      sourceFiles?.rul,
      skippedSeams,
    ],
  );
  // Keep the receipt attached to the document that actually made it to the
  // server. A later contour edit (including one made during the request) is local.
  const [savedSnapshot, setSavedSnapshot] = useState<ShirtProjectState>();
  const fittingAdvancing = !playbackPaused && (running || settlingCloth);
  const canDrag = Boolean(!running && !settlingCloth && !playbackPaused && clothView?.grab);
  const pointTool = Boolean(fitMapKind || measuringSurface || movingPom || calloutPlacement);
  const orbitActive = cameraOnly && !pointTool;
  const showClothModes = !keyboardHints && !pointTool && !togglePick && (canDrag || draggingCloth);
  const restartCloth = Boolean(
    !keyboardHints && !running && !settlingCloth && !playbackPaused && acceptedCloth?.grab,
  );
  const browserUnavailable = engine === 'browser' && error &&
    /invalid input json|cross-origin isolated|SharedArrayBuffer/i.test(message);
  // A finite batch of settling steps can end with the same live session still open.
  // Resume it in place. A solver step limit requires a fresh fit instead.
  const resumeSettling = Boolean(playback && message === 'Cloth settling paused');
  const fittingLabel = playbackPaused || resumeSettling
    ? 'resume'
    : running
      ? 'assembling'
      : settlingCloth
        ? draggingCloth
          ? 'dragging'
          : 'settling'
        : canDrag
          ? 'drag ready'
          : message === 'Cloth step limit' || message === 'Cloth settling paused'
            ? 'retry'
            : 'play';
  const playbackAction = playback && (fittingAdvancing || playbackPaused || resumeSettling);
  const fittingStarting = running && !playback;
  const designName =
    draftProject?.name ??
    (fixture.exactShirtSource ? 'Shirt' : source.fileName.replace(/\.dxf$/i, ''));

  function setProjectAddress(saved: PatternProject) {
    const params = new URLSearchParams(window.location.search);
    params.set('project', saved.id ?? '');
    params.set('projectLock', String(saved.lockVersion ?? 0));
    params.set('projectTitle', saved.title ?? '');
    [
      'entry',
      'new',
      'import',
      'openSource',
      'source',
      'sourceName',
      'sourceVersion',
      'sourceAt',
    ].forEach((key) => params.delete(key));
    navigate(`${ROUTES.lekalo}?${params.toString()}`, {
      replace: true,
      state: window.history.state?.usr,
    });
  }

  function acceptServerProject(saved: PatternProject) {
    latestProject.current = saved;
    setRemoteProject(saved);
    setProjectAddress(saved);
  }

  /** The next save makes a project of its own instead of a new revision of the one open before. */
  function leaveServerProject() {
    latestProject.current = undefined;
    documentOnServer.current = false;
    setRemoteProject(undefined);
    setFileIssue('');
    setServerState('idle');
    const params = new URLSearchParams(window.location.search);
    if (!params.has('project') || params.get('project') === sampleProject) return;
    ['project', 'projectLock', 'projectTitle'].forEach((key) => params.delete(key));
    navigate({ search: params.toString() }, { replace: true, state: window.history.state?.usr });
  }

  function queueServerWrite<T>(write: () => Promise<T>) {
    const turn = serverWrites.current.then(write);
    serverWrites.current = turn.catch(() => undefined);
    return turn;
  }

  const saveServerProject = (
    asNew = false,
    title?: string,
    snapshot: ShirtProjectState = project,
  ) => queueServerWrite(() => writeServerProject(asNew, title, snapshot));

  async function writeServerProject(
    asNew: boolean,
    title: string | undefined,
    snapshot: ShirtProjectState,
  ) {
    const remoteProject = latestProject.current;
    setServerState('saving');
    setFileIssue('');
    setError(false);
    setMessage('');
    try {
      const sizeSnapshot = snapshot.sizeSnapshot ?? await captureSizeRange(fixture, source, snapshot.gradingRules);
      const archive = await makeShirtProjectDownload(fixture, source, { ...snapshot, sizeSnapshot });
      const saved = await savePatternProjectArchive(adminService, {
        archive: archive.blob,
        title: techCardEntry
          ? techCardPatternProjectTitle(
              techCardEntry.cardName,
              techCardEntry.slotLabel,
              techCardEntry.scopeKey,
              {
                patternId: techCardEntry.targetRowId,
                version: techCardEntry.sourceVersion,
                url: techCardEntry.sourceUrl,
              },
            )
          : title?.trim() ||
            (remoteProject ? displayPatternProjectTitle(remoteProject.title) : designName),
        project: asNew ? undefined : remoteProject,
        techCardId: asNew ? 0 : remoteProject?.techCardId,
      });
      acceptServerProject(saved);
      documentOnServer.current = true;
      // The write succeeded, so retain its lock even if a different tab edited
      // the range in the meantime. Never stage a stale DXF on the card.
      sizeSnapshot?.assertCurrent();
      setSavedSnapshot(project);
      setServerState('saved');
      await queryClient.invalidateQueries({ queryKey: patternProjectKeys.all });
      return saved;
    } catch (reason) {
      if (reason instanceof PatternProjectConflictError) {
        setServerState('conflict');
        setError(true);
        setMessage('project changed');
        setFileIssue('project changed');
      } else {
        setServerState('idle');
        setError(true);
        const failure = reason instanceof Error && /^(Project exceeds|Size data changed|Review outdated|Missing saved pattern)/.test(reason.message)
          ? reason.message : 'save failed';
        setMessage(failure);
        setFileIssue(failure);
      }
      return undefined;
    }
  }

  /** The picked model goes into the saved project at once; other unsaved work waits for `save`. */
  function saveServerMannequin(choice: MannequinChoice) {
    if (!documentOnServer.current || !latestProject.current?.id) return;
    void queueServerWrite(async () => {
      const opened = latestProject.current;
      if (!documentOnServer.current || !opened?.id) return;
      setServerState('saving');
      setError(false);
      setMessage('');
      try {
        const written = await savePatternProjectMannequin(adminService, opened.id, choice);
        if (latestProject.current !== opened) return;
        if (written.before.lockVersion === opened.lockVersion) {
          acceptServerProject(written.saved);
          setServerState(settledServerState.current);
        } else {
          // Somebody saved this project since it was opened here: the next full save must not hide it.
          setServerState('conflict');
          setError(true);
          setMessage('project changed');
        }
        await queryClient.invalidateQueries({ queryKey: patternProjectKeys.all });
      } catch {
        if (latestProject.current !== opened) return;
        setServerState(settledServerState.current);
        setError(true);
        setMessage('save failed');
        useSnackBarStore.getState().showMessage('model not saved', 'error');
      }
    });
  }

  async function openRemoteProject(id: string) {
    setImporting(true);
    setError(false);
    setMessage('');
    try {
      await serverWrites.current;
      setFileIssue('');
      const stored = await getPatternProjectArchive(adminService, id);
      const archive = await readShirtProjectArchive(stored.archive);
      if (!(await openDocument(archive.document, archive, true, stored.archive))) return false;
      acceptServerProject(stored.project);
      documentOnServer.current = true;
      setServerState('idle');
      return true;
    } catch (reason) {
      const message = projectOpenMessage(reason);
      setError(true);
      setMessage(message);
      setFileIssue(message);
      return false;
    } finally {
      setImporting(false);
    }
  }

  async function showServerProjects() {
    try {
      const choices = await listPatternProjects(adminService, { limit: 100 });
      setServerProjectChoices(choices);
      setServerProjectChoice(choices.find(({ id }) => id !== remoteProject?.id)?.id ?? '');
    } catch {
      setError(true);
      setMessage('open failed');
    }
  }

  async function finishTechCardPattern() {
    if (!techCardEntry) return;
    setFileIssue('');
    if (!techCardSeamContext || techCardSeamContext.techCardId !== techCardEntry.techCardId) {
      setError(true);
      setMessage('seams unavailable');
      setFileIssue('seams unavailable');
      return;
    }
    if (!techCardFoldContext || techCardFoldContext.techCardId !== techCardEntry.techCardId) {
      setError(true);
      setMessage('folds unavailable');
      setFileIssue('folds unavailable');
      return;
    }
    const prepared = prepareTechCardSeams(fixture, source, customSeams, techCardSeamContext);
    if (prepared.issues.length) {
      console.error('Lekalo seams not mapped', prepared.issues);
      setError(true);
      setMessage('seams not mapped');
      setFileIssue([fixture.projection.sizeToken, 'Check seam bindings', ...prepared.issues.map((v) => v.detail)].join(' · '));
      return;
    }
    const preparedFolds = prepareTechCardFolds(fixture, source, patternMarks, techCardFoldContext);
    if (preparedFolds.issues.length) {
      console.error('Lekalo folds not mapped', preparedFolds.issues);
      setError(true);
      setMessage('folds not mapped');
      setFileIssue([fixture.projection.sizeToken, 'Check folds', ...preparedFolds.issues.map((v) => v.detail)].join(' · '));
      return;
    }
    if (!project.editable) {
      setError(true);
      setMessage('project unavailable');
      setFileIssue('project unavailable');
      return;
    }
    const nextProject: ShirtProjectState = {
      ...project,
      patternMarks: preparedFolds.marks,
      editable: { ...project.editable, seams: prepared.seams },
    };
    let sizeSnapshot: ShirtProjectState['sizeSnapshot'];
    let exported: NonNullable<Awaited<ReturnType<typeof makeShirtCardPatternDxf>>>;
    try {
      sizeSnapshot = await captureSizeRange(fixture, source, sourceFiles?.rul);
      const candidate = await makeShirtCardPatternDxf(fixture, source, {
        sizeSnapshot,
        techCardId: techCardEntry.techCardId,
        scope: lekaloEntryScope(techCardEntry),
        explainIncomplete: true,
        fileName: lekaloDoneFileName(techCardEntry),
      });
      if (!candidate) {
        setError(true);
        const issue = fixture.projection.sizeToken + ' · Check missing pieces and size mappings before export.';
        setMessage(issue);
        setFileIssue(issue);
        return;
      }
      exported = candidate;
    } catch (reason) {
      setError(true);
      const detail = reason instanceof Error ? reason.message : '';
      const failure = detail ? 'export failed · ' + detail : 'export failed';
      setMessage(failure);
      setFileIssue(failure);
      return;
    }
    setCustomSeams(prepared.seams);
    setPatternMarks(preparedFolds.marks);
    const saved = await saveServerProject(false, undefined, { ...nextProject, sizeSnapshot });
    if (!saved) return;
    try {
      const file = new File([exported.blob], exported.fileName, { type: 'application/dxf' });
      const done = stageLekaloDone({
        techCardId: techCardEntry.techCardId,
        scopeKey: techCardEntry.scopeKey,
        targetRowId: techCardEntry.targetRowId,
        sourceUrl: techCardEntry.sourceUrl,
        sourceVersion: techCardEntry.sourceVersion,
        file,
        project: saved,
        seamSync: prepared.sync,
        foldSync: preparedFolds.sync,
      });
      const params = new URLSearchParams({ tab: 'patterns', lekaloDone: done });
      navigate(
        `${ROUTES.singleTechCard.replace(':id', String(techCardEntry.techCardId))}?${params}`,
      );
    } catch {
      setError(true);
      setMessage('export failed');
      setFileIssue('export failed');
    }
  }

  useEffect(() => {
    if (entryOpened.current) return;
    entryOpened.current = true;
    const params = entryParams.current;
    const staged = params.get('entry');
    const projectId = params.get('project');
    void (async () => {
      if (staged) {
        const file = takeLekaloImport(staged);
        if (file) await openDocument({ file });
        return;
      }
      if (techCardEntry?.openSource && techCardEntry.sourceUrl) {
        try {
          const blob = await fetchMediaBlob(techCardEntry.sourceUrl);
          const file = new File([blob], techCardEntry.sourceName || 'pattern.dxf', {
            type: 'application/dxf',
          });
          await openDocument({ file });
        } catch {
          setError(true);
          setMessage('open failed');
        }
        return;
      }
      if (projectId && projectId !== sampleProject) {
        await openRemoteProject(projectId);
        return;
      }
      if (params.get('import') === '1') requestAnimationFrame(() => inputRef.current?.click());
    })();
  }, []);

  const fittingContext = useMemo(
    () =>
      JSON.stringify({
        workspace: shirtWorkspaceIdentity(fixture),
        placements: draft.placements ?? placement,
        foldSimulationVersion:
          patternMarks.some(({ clothFold }) => clothFold) ||
          Object.values(pieceEdits).some(({ edgeFinishes }) =>
            edgeFinishes?.some(({ kind, foldIn3d }) => kind === 'double-hem' && foldIn3d),
          )
            ? 2
            : undefined,
        workspacePattern,
        pieceEdits,
        customSeams,
        patternMarks,
        fasteners,
        darts,
        elasticOperations,
        skippedSeamIds: skippedSeams.size ? [...skippedSeams] : undefined,
        engine,
        fabric,
        referencePose,
        buttoned,
        unfastened: design.unfastened,
        modelId,
        ...(resizesMannequin(mannequinSizes) && { mannequinSizes }),
        mesh: fittingMesh,
        defaultTorso: fixture.canonicalShirt && pose.binding?.dirty === false,
      }),
    [
      fixture.sha256,
      fixture.archiveId,
      fixture.projection.sizeToken,
      fixture.canonicalShirt,
      draft.placements,
      placement,
      workspacePattern,
      pieceEdits,
      customSeams,
      patternMarks,
      fasteners,
      darts,
      elasticOperations,
      skippedSeams,
      engine,
      fittingMesh,
      fabric,
      referencePose,
      buttoned,
      design.unfastened,
      modelId,
      mannequinSizes,
      pose.binding?.dirty,
    ],
  );

  const currentFittingInput = useRef({ body, context: fittingContext });
  currentFittingInput.current = { body, context: fittingContext };

  useEffect(() => {
    let present = true;
    if (!body || !hasSewing) return;
    const generation = restoreGeneration.current;
    const canRestore = () =>
      present &&
      generation === restoreGeneration.current &&
      !run.current &&
      !currentCloth.current?.isCurrent();
    // Play pressed while the kept fitting is still being read waits for it (simulate)
    // Keep computing the key for the next save even when the lookup misses.
    const pendingKey = fittingCacheKey(body, fittingContext)
      .then((key) => {
        if (key && present) fittingKey.current = { body, context: fittingContext, key };
        return key;
      })
      .catch(() => undefined);
    restoring.current = (async () => {
      if (!canRestore() || arranging || poseEditing) return;
      const snapshot = await readShirtFitting(pendingKey, body);
      if (!snapshot || !canRestore()) return;
      if (snapshot.form) {
        const { seedSavedFit } = await import('./gpu-fit/gpu-fit');
        if (!canRestore()) return;
        seedSavedFit(snapshot.form);
      }
      setAcceptedCloth(snapshot.frame);
      setArtworkChart(snapshot.chart);
      setCachedFit(true);
      return snapshot;
    })().catch(() => undefined);
    return () => {
      present = false;
    };
  }, [body, fittingContext, hasSewing]);

  // Remounting the stage invalidates its old body even if the new one is
  // identical. Only a verified restore can retire that particular warning.
  useEffect(() => {
    if (cachedFit && error && message === FITTING_MANNEQUIN_CHANGED && acceptedCloth?.isCurrent()) {
      setError(false);
      setMessage('');
    }
  }, [cachedFit, error, message, acceptedCloth]);

  function discardFitting() {
    restoreGeneration.current++;
    restoring.current = undefined;
    // a kept rest seeds only the Play of the fitting it was restored with
    void import('./gpu-fit/gpu-fit').then(({ seedSavedFit }) => seedSavedFit(undefined));
    cancelAnnotationMove();
    finishSurfaceMeasure();
    setFitMapPoint(undefined);
    closeFitting();
    setPlayback(undefined);
    setPlaybackPaused(false);
    setPlaybackPending(false);
    setFreezePending(false);
    setFreezeError(undefined);
    setSettlingCloth(false);
    setDraggingCloth(false);
    setCachedFit(false);
    lastFittedSeamHeights.current = undefined;
    setRunning(false);
    setAcceptedCloth(undefined);
    setArtworkChart(undefined);
  }

  function selectFittingEngine(value: string) {
    if (!(value in SHIRT_FITTING_ENGINES) || value === 'seamstress' || value === engine) return;
    const url = new URL(window.location.href);
    url.searchParams.set('solver', value);
    window.history.replaceState(window.history.state, '', url);
    discardFitting();
    setCheckingGpu(value === 'gpu');
    setEngine(value as ShirtFittingEngine);
    setMessage('');
    setError(false);
  }

  function switchFittingMesh(mesh: ShirtFittingMesh) {
    if (mesh === fittingMesh) return;
    selectFittingMesh(mesh);
    discardFitting();
    setFittingMesh(mesh);
    setMessage('');
    setError(false);
  }

  function updateColorways(next: ShirtColorways, status = '') {
    const active = activeColorway(next).design;
    const requiresFit =
      active.material !== design.material ||
      active.buttoned !== design.buttoned ||
      active.catalogFabric?.id !== design.catalogFabric?.id ||
      (active.unfastened ?? []).join(',') !== (design.unfastened ?? []).join(',');
    try {
      recordChange(colorways, next, (value) => {
        wsLocal.setItem(colorwaysStorageKey(fixture), JSON.stringify(value));
        setColorways(value);
        setError(false);
        if (requiresFit) {
          discardFitting();
          setMessage(status);
        }
      });
    } catch {
      setError(true);
      setMessage('Design changes could not be saved in this browser.');
    }
  }

  function recordChange<T>(previous: T, next: T, write: (value: T) => void) {
    write(next);
    designHistory.record(
      () => write(previous),
      () => write(next),
    );
  }

  const planPrecision = useCallback(
    (edit: PrecisionEdit) => preparePrecision(edit),
    [
      fixture,
      sourceFixture,
      baseFixture,
      workspacePattern,
      pieceEdits,
      customSeams,
      patternMarks,
      fasteners,
      patternToolLabels,
      darts,
      elasticOperations,
      running,
      importing,
    ],
  );
  const precision = usePrecisionPatternTool(
    fixture,
    patternMarks,
    editableCanvasBoundaries,
    planPrecision,
    applyPrecision,
    {
      boundaries: visiblePatternBoundaries,
      pieceLabels: patternToolLabels,
      selectedPieceId,
      focusPiece: (id) => {
        selectPiece(id);
        focusPattern(false, id, true);
      },
      restoreFocus: () => {
        const trigger =
          precisionEntry.current.source === 'point' ? addPointButton : precisionButton;
        trigger.current?.focus({ preventScroll: true });
      },
    },
  );

  const bindingTool = usePointBindingTool({
    fixture,
    marks: patternMarks,
    pieceLabels: patternToolLabels,
    boundaries: editableCanvasBoundaries,
    onFocusPiece: (id) => {
      selectPiece(id);
      focusPattern(false, id, true);
    },
    onCommit: commitPointBinding,
    onClose: restorePointBindingFocus,
  });
  const selectedBindings =
    !bindingTool.active && selectedPatternMark?.pointBindings?.length
      ? patternMarkControls(fixture, selectedPatternMark).results
      : undefined;

  const facingTool = useFacingTool({
    fixture,
    pieceLabels: patternToolLabels,
    boundaries: editableCanvasBoundaries,
    onFocusPiece: (id) => {
      selectPiece(id);
      focusPattern(false, id, true);
    },
    onFocusPair: (sides) => {
      const shown = sides.map(({ pieceId, points }) =>
        points
          .map((point) => pointOnTable({ pieceId, point }))
          .filter((point) => point !== undefined),
      );
      if (shown.some((points) => !points.length)) return false;
      selectPiece(sides[1].pieceId);
      focusConnection(shown.flat());
      return true;
    },
    onCreate: (source, geometry) => {
      const id = 'piece-' + uuidv4();
      const name = (patternToolLabels.get(source) ?? source) + ' facing';
      addCanvasPiece(facingPatternPiece(fixture, source, geometry, id, name));
      return id;
    },
    onClose: () =>
      requestAnimationFrame(() => {
        const entry = facingEntryButton.current;
        const contextual = entry?.isConnected ? entry : entry && facingQuickButton.current;
        (contextual ?? drawingButton.current)?.focus({ preventScroll: true });
      }),
  });

  const planShoulderBalance = useCallback(prepareShoulderBalance, [
    fixture,
    sourceFixture,
    baseFixture,
    workspacePattern,
    pieceEdits,
    patternMarks,
    patternToolLabels,
    customSeams,
    fasteners,
    darts,
    elasticOperations,
    running,
    importing,
  ]);
  const shoulderBalance = useShoulderBalanceTool(fixture, {
    plan: planShoulderBalance,
    apply: (plan) => commitWorkspacePattern(plan),
    focusPieces: ({ sideA, sideB }) =>
      focusPatternPieces(new Set([sideA.pieceId, sideB.pieceId]), 0.12),
    restoreFocus: restoreShoulderBalanceContext,
  });

  const planBackWidth = useCallback(prepareBackWidth, [
    fixture,
    sourceFixture,
    baseFixture,
    workspacePattern,
    pieceEdits,
    patternMarks,
    patternToolLabels,
    customSeams,
    fasteners,
    darts,
    elasticOperations,
    running,
    importing,
  ]);
  const backWidth = useLocalBackWidth(fixture, {
    plan: planBackWidth,
    apply: ({ plan, marks, nextFasteners }) => commitWorkspacePattern(plan, marks, nextFasteners),
    focusPiece: (id) => focusPatternPieces(new Set([id]), 0.1),
    restoreFocus: () => {
      if (backWidthPriorView.current) setViewMode(backWidthPriorView.current);
      backWidthPriorView.current = undefined;
      const trigger = backWidthEntry.current === 'fullness' ? fullnessButton : precisionButton;
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    },
  });

  const chestMeasure = useMemo(() => {
    if (!chestActive && !techPackOpen) return;
    try {
      return readShirtChest(fixture);
    } catch {
      return;
    }
  }, [chestActive, techPackOpen, fixture]);

  function beginChestAdjustment() {
    if (!chestMeasure || running || importing) return;
    if (allowanceOpen) closeAllowanceTool();
    if (backWidth.active) backWidth.close();
    if (shoulderBalance.active) shoulderBalance.close();
    if (gradeLengthsOpen) closeGradeLengths();
    cancelAnnotationMove();
    chestPreviousView.current = viewMode;
    setChestError(undefined);
    setChestPreview(undefined);
    setChestActive(true);
    setChestFocus(undefined);
    setActivePomId(undefined);
    setTechPackOpen(false);
    setViewMode('desktop-only');
    focusChestPiece();
  }

  function focusChestPiece(id?: string) {
    if (!chestMeasure) return;
    setChestFocus(id);
    focusPatternPieces(new Set(id ? [id] : chestMeasure.frames.map(({ pieceId }) => pieceId)), 0.1);
  }

  function closeChestAdjustment(applied = false) {
    setChestActive(false);
    setChestPreview(undefined);
    setChestError(undefined);
    if (chestPreviousView.current) setViewMode(chestPreviousView.current);
    chestPreviousView.current = undefined;
    const hasChest = applied || pointsOfMeasure.some(({ id }) => id === chestPomId);
    setActivePomId(hasChest ? chestPomId : undefined);
    setPomTableFocus(chestPomId);
    setTechPackTab('measurements');
    setTechPackOpen(true);
  }

  function previewChestAdjustment(target: number, share: number) {
    setChestError(undefined);
    try {
      setChestPreview(prepareChestChange(target, share));
    } catch (reason) {
      setChestPreview(undefined);
      setChestError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function applyChestAdjustment() {
    if (!chestPreview) return;
    if (chestPreview.source !== fixture) {
      setChestPreview(undefined);
      setChestError('The pattern changed. Preview the chest adjustment again.');
      return;
    }
    try {
      commitWorkspacePattern(
        chestPreview.plan,
        chestPreview.marks,
        chestPreview.nextFasteners,
        undefined,
        undefined,
        undefined,
        chestPreview.poms,
      );
      closeChestAdjustment(true);
    } catch (reason) {
      setChestError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const sizeRangeAvailable = Boolean(
    sourceFiles?.rul &&
      (sourceFixture.canonicalShirt || sourceFixture.gradedShirt) &&
      sourceFixture.sizeOptions.length > 1,
  );
  function loadSizeRangeSources(files: PatternSourceFiles, current: ShirtFixture) {
    return Promise.all(
      current.sizeOptions
        .filter((size) => size !== current.projection.sizeToken)
        .map(async (size) => {
          const { fixture: grade } = await readShirtPatternSource(files, size);
          if (!grade.gradedShirt && !grade.canonicalShirt)
            throw new Error('Size ' + size + ' has no verified assembly from the source RUL.');
          readShirtSizeState(grade);
          return [size, grade] as const;
        }),
    );
  }

  useEffect(() => {
    if (
      !sourceFiles ||
      !sizeRangeAvailable ||
      !techPackOpen ||
      techPackTab !== 'measurements' ||
      sizeRangeSources.size === sourceFixture.sizeOptions.length - 1
    )
      return;
    let cancelled = false;
    void loadSizeRangeSources(sourceFiles, sourceFixture)
      .then((entries) => {
        if (!cancelled) setSizeRangeSources(new Map(entries));
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(true);
          setMessage(reason instanceof Error ? reason.message : String(reason));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    sourceFiles,
    sourceFixture,
    sizeRangeAvailable,
    sizeRangeSources.size,
    techPackOpen,
    techPackTab,
  ]);
  const sizeRangeRows = useMemo((): SizeRangeRow[] => {
    if (!sizeRangeOpen || (!sizeRangeDocuments.size && !sizeRangeError)) return [];
    return sourceFixture.sizeOptions.flatMap((size) => {
      const current =
        size === fixture.projection.sizeToken ? fixture : sizeRangeDocuments.get(size)?.fixture;
      if (!current) return [];
      const change = sizeRangePreview?.rows.find((row) => row.size === size);
      const before = readShirtChest(current);
      const after = change && readShirtChest(change.fixture);
      return [
        {
          size,
          chestMm: before.front + before.back,
          projectedMm: after && after.front + after.back,
          checks: checkShirtSize(
            change?.fixture ?? current,
            seamLengthUnit,
            validSeamLengthLimit
              ? seamLengthLimit
              : Number(defaultSeamLengthLimits[seamLengthUnit]),
          ),
        },
      ];
    });
  }, [
    sizeRangeOpen,
    sizeRangeDocuments,
    sizeRangeError,
    sizeRangePreview,
    fixture,
    sourceFixture,
    seamLengthUnit,
    seamLengthLimit,
    validSeamLengthLimit,
  ]);

  function beginSizeRange(initial?: { delta: number; frontShare: number }) {
    if (!sizeRangeAvailable || !sourceFiles || running || importing) return;
    const files = sourceFiles;
    if (sourceFixture.gradedShirt) {
      sizeRangeReturnToBase.current = true;
      void openDocument({ ...files, size: 'M' });
      return;
    }
    const base = sourceFixture;
    const request = ++sizeRangeLoad.current;
    sizeRangePreviousView.current = chestPreviousView.current ?? viewMode;
    chestPreviousView.current = undefined;
    setChestActive(false);
    setChestPreview(undefined);
    setChestError(undefined);
    selectCanvasTool();
    setTechPackOpen(false);
    setViewMode('desktop-only');
    setSizeRangeInitial(initial);
    setSizeRangeDetail(undefined);
    setSizeRangeEdits(readSizeRangeEdits(base));
    setSizeRangePreview(undefined);
    setSizeRangeError(undefined);
    setSizeRangeOpen(true);
    if (sizeRangeSources.size === base.sizeOptions.length - 1) return;
    void loadSizeRangeSources(files, base)
      .then((rows) => {
        if (request === sizeRangeLoad.current) setSizeRangeSources(new Map(rows));
      })
      .catch((reason) => {
        if (request === sizeRangeLoad.current)
          setSizeRangeError(reason instanceof Error ? reason.message : String(reason));
      });
  }

  function closeSizeRange(restoreView = true) {
    sizeRangeLoad.current++;
    setSizeRangeOpen(false);
    setSizeRangePreview(undefined);
    setSizeRangeError(undefined);
    if (restoreView && sizeRangePreviousView.current) setViewMode(sizeRangePreviousView.current);
    sizeRangePreviousView.current = undefined;
    if (restoreView)
      requestAnimationFrame(() => sizeRangeButton.current?.focus({ preventScroll: true }));
  }

  function previewSizeRange(entries: readonly SizeRangeChange[], frontShare: number) {
    setSizeRangeError(undefined);
    const changes = entries.filter(({ delta }) => Math.abs(delta) >= 0.02);
    try {
      if (!changes.length) throw new Error('Enter a change for at least one size.');
      const current = changes.find(({ size }) => size === fixture.projection.sizeToken);
      const base =
        current &&
        (() => {
          const before = readShirtChest(fixture);
          return prepareChestChange(before.front + before.back + current.delta, frontShare);
        })();
      const updates: Array<readonly [string, unknown]> = [];
      const saved = { ...sizeRangeEdits };
      const rows = changes.map(({ size, delta, independent }) => {
        if (independent) saved[size] = { independent: true };
        else delete saved[size];
        if (base && size === fixture.projection.sizeToken) return { size, fixture: base.candidate };
        const state = sizeRangeDocuments.get(size);
        if (!state) throw new Error('Size ' + size + ' is unavailable.');
        try {
          const next = projectShirtSizeChest(state, delta, frontShare);
          updates.push(
            [workspacePatternKey(state.raw), next.geometry],
            [shirtPieceStorageKey(state.fixture), next.edits],
            [shirtPomsKey(state.fixture), next.poms],
          );
          return { size, fixture: next.fixture };
        } catch (reason) {
          throw new Error(
            'Size ' + size + '. ' + (reason instanceof Error ? reason.message : String(reason)),
          );
        }
      });
      const originalPoms = base?.poms ?? pointsOfMeasure;
      const previousPom = originalPoms.find(({ id }) => id === chestPomId);
      const chest = previousPom ?? shirtChestPom(fixture, originalPoms);
      if (!chest)
        throw new Error('The chest measurement could not stay attached to the size range.');
      const specs = Object.fromEntries(
        rows.map(({ size, fixture }) => {
          const after = readShirtChest(fixture);
          return [size, (after.front + after.back) * (chest.fullRound ? 2 : 1)];
        }),
      );
      const updatedPom = { ...chest, specMm: { ...chest.specMm, ...specs } };
      const poms = shirtPomsSchema.parse(
        previousPom
          ? originalPoms.map((pom) => (pom === previousPom ? updatedPom : pom))
          : [...originalPoms, updatedPom],
      );
      setSizeRangePreview({ source: fixture, base, rows, updates, saved, poms });
    } catch (reason) {
      setSizeRangePreview(undefined);
      setSizeRangeError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function applySizeRange() {
    if (!sizeRangePreview || sizeRangePreview.source !== fixture) {
      setSizeRangePreview(undefined);
      setSizeRangeError('The pattern changed. Preview the size range again.');
      return;
    }
    const { base, updates, saved, poms } = sizeRangePreview;
    try {
      const plan =
        base?.plan ??
        prepareWorkspaceGeometry(workspacePattern, customSeams, fasteners, pieceEdits);
      commitWorkspacePattern(
        plan,
        base?.marks,
        base?.nextFasteners,
        undefined,
        undefined,
        undefined,
        poms,
        undefined,
        { saved, updates },
      );
      setSizeRangePreview(undefined);
    } catch (reason) {
      setSizeRangeError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function beginSizeRangeFit() {
    const first = sourceFixture.sizeOptions[0];
    const last = sourceFixture.sizeOptions.at(-1);
    if (!first || !last || first === last) return;
    const extremes = [first, last].flatMap((size) => {
      const current =
        size === fixture.projection.sizeToken ? fixture : sizeRangeDocuments.get(size)?.fixture;
      return current ? [{ size, fixture: current }] : [];
    });
    if (extremes.length !== 2) return;
    setViewMode('split');
    setSizeRangeFits(extremes);
  }

  function closeSizeRangeFit() {
    setSizeRangeFits(undefined);
    setViewMode('desktop-only');
  }

  function openSizeRangeSeam(size: string, seamId: string) {
    const pending = { size, seamId };
    if (size === fixture.projection.sizeToken) {
      closeSizeRange(false);
      showSizeRangeSeam(pending);
    } else if (sourceFiles) {
      sizeRangeSeam.current = pending;
      closeSizeRange(false);
      void openDocument({ ...sourceFiles, size });
    }
  }

  function showSizeRangeSeam({ seamId }: { seamId: string }) {
    const index = fixture.seams.findIndex(({ id }) => id === seamId);
    if (index < 0) return;
    setViewMode('desktop-only');
    const entry = checkShirtSize(
      fixture,
      seamLengthUnit,
      validSeamLengthLimit ? seamLengthLimit : Number(defaultSeamLengthLimits[seamLengthUnit]),
    ).find(({ seam }) => seam.id === seamId);
    setSizeRangeInspectedSeam({ id: seamId, notchIssue: entry?.notchIssue });
    focusSeam(index);
    setSeamLengthCheckOpen(true);
    requestAnimationFrame(() => focusSeam(index));
  }

  useEffect(() => {
    const pending = sizeRangeSeam.current;
    if (!pending || pending.size !== fixture.projection.sizeToken || importing || !table) return;
    sizeRangeSeam.current = undefined;
    showSizeRangeSeam(pending);
  }, [fixture, importing, table]);

  useEffect(() => {
    if (!sizeRangeReturnToBase.current || importing || !sourceFixture.canonicalShirt) return;
    sizeRangeReturnToBase.current = false;
    beginSizeRange();
  }, [sourceFixture, importing]);

  const collarSourceIds = collarSources(sourceFixture.panelLayout);
  const collarPlacementSources = useMemo(
    () => collarPlacements(sourceFixture.panelLayout),
    [sourceFixture.panelLayout],
  );
  const collarUnitLinked = collarUnitIds.every((id) =>
    fixture.pieces.some(({ pieceId }) => pieceId === id),
  );
  const collarUnitNeckline = useMemo(() => {
    if (!collarUnitOpen) return;
    try {
      return readCollarNeckline(fixture);
    } catch {
      return;
    }
  }, [collarUnitOpen, fixture]);

  function beginCollarUnit(fromPiece = false) {
    if (!sourceFixture.panelLayout?.stage?.unit || running || importing) return;
    let sections: ReturnType<typeof readCollarNeckline>;
    try {
      sections = readCollarNeckline(fixture);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
      return;
    }
    setPrecisionMenuOpen(false);
    setCollarUnitError(undefined);
    setCollarUnitPreview(undefined);
    collarUnitOpenedFromPiece.current = fromPiece;
    collarUnitPriorView.current = viewMode;
    setTechPackOpen(false);
    setViewMode('desktop-only');
    setCollarUnitOpen(true);
    focusPatternPieces(
      new Set([
        ...sections.map((section) => section.side.pieceId),
        ...(collarUnitLinked ? [collarStandId, collarLeafId] : collarSourceIds),
      ]),
      0.1,
    );
  }

  function closeCollarUnit() {
    setCollarUnitOpen(false);
    setCollarUnitPreview(undefined);
    setCollarUnitError(undefined);
    if (collarUnitPriorView.current) setViewMode(collarUnitPriorView.current);
    collarUnitPriorView.current = undefined;
    const fromPiece = collarUnitOpenedFromPiece.current;
    collarUnitOpenedFromPiece.current = false;
    requestAnimationFrame(() => {
      const opener = fromPiece ? collarUnitPieceButton.current : null;
      (opener ?? precisionButton.current)?.focus({ preventScroll: true });
    });
  }

  function previewCollarUnit(drop: number) {
    setCollarUnitError(undefined);
    try {
      setCollarUnitPreview(prepareCollarUnit(drop));
    } catch (reason) {
      setCollarUnitPreview(undefined);
      setCollarUnitError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function applyCollarUnit() {
    if (!collarUnitPreview) return;
    if (collarRebuildBlocker([...collarUnitIds, ...collarSourceIds])) {
      setCollarUnitPreview(undefined);
      return;
    }
    if (collarUnitPreview.source !== fixture) {
      setCollarUnitPreview(undefined);
      setCollarUnitError('The neckline changed. Preview the collar unit again.');
      return;
    }
    try {
      commitWorkspacePattern(
        collarUnitPreview.plan,
        collarUnitPreview.marks,
        collarUnitPreview.fasteners,
        undefined,
        undefined,
        undefined,
        undefined,
        collarUnitPreview.placementSources,
      );
      closeCollarUnit();
    } catch (reason) {
      setCollarUnitError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const truingSeams = useMemo(() => fixture.seams.filter(canTrueShirtSeam), [fixture.seams]);
  const truingSeam = trueCurveDraft && truingSeams.find(({ id }) => id === trueCurveDraft.seamId);
  const truingEnds = useMemo(
    () => truingSeam && describeTrueCurveEnds(fixture, truingSeam),
    [fixture, truingSeam],
  );
  const trueCurveProposal = useMemo(() => {
    if (!trueCurveDraft || !truingSeam) return;
    try {
      return { value: prepareCurveTruing(truingSeam, trueCurveDraft) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [
    truingSeam,
    trueCurveDraft,
    fixture,
    sourceFixture,
    baseFixture,
    workspacePattern,
    pieceEdits,
    patternMarks,
    customSeams,
    fasteners,
    darts,
    elasticOperations,
    running,
    importing,
  ]);
  useEffect(() => {
    const index = trueCurveFocusedSide.current;
    if (trueCurveDraft && index !== undefined) focusCurveTruingSide(index);
  }, [trueCurveDraft?.end, trueCurveDraft?.seamId]);
  const curveTruingPanel = trueCurveDraft && (
    <TrueCurvePanel
      draft={trueCurveDraft}
      seamOptions={truingSeams.map(({ id, name }) => ({ id, label: name }))}
      endLabels={truingEnds}
      labels={
        truingSeam
          ? [truingSeam.sideA.pieceId, truingSeam.sideB.pieceId].map(
              (id) => patternToolLabels.get(id) ?? id,
            )
          : []
      }
      preview={trueCurveProposal?.value?.preview}
      error={trueCurveError || trueCurveProposal?.error}
      onChange={changeCurveTruing}
      onFocus={focusCurveTruingSide}
      onApply={applyCurveTruing}
      onCancel={closeCurveTruing}
    />
  );

  function canStep(direction: -1 | 1) {
    return (
      !running &&
      !importing &&
      (direction === -1
        ? draft.canUndo || designHistory.canUndo
        : draft.canRedo || designHistory.canRedo)
    );
  }

  function stepHistory(direction: -1 | 1) {
    dartTool.clearRotationDraft();
    setSymmetryFeedback(undefined);
    if (!canStep(direction)) return;
    const placementAvailable = direction === -1 ? draft.canUndo : draft.canRedo;
    const designAvailable = direction === -1 ? designHistory.canUndo : designHistory.canRedo;
    try {
      if (placementAvailable && (arranging || !designAvailable)) draft.step(direction);
      else designHistory.step(direction);
      if (precision.mode) precision.begin(precision.mode);
      if (bindingTool.active) {
        bindingTool.cancel();
        restorePointBindingFocus();
      }
      if (facingTool.active) facingTool.close();
      if (shoulderBalance.active) shoulderBalance.close();
      if (backWidth.active) backWidth.close();
      if (trueCurveDraft?.applied) setTrueCurveDraft({ ...trueCurveDraft, applied: undefined });
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function updateDesign(change: Partial<ShirtDesign>, status = '') {
    updateColorways(
      {
        ...colorways,
        choices: colorways.choices.map((choice) =>
          choice.id === currentColorway.id
            ? { ...choice, design: { ...design, ...change } }
            : choice,
        ),
      },
      status,
    );
  }

  const navigation: PatternImportDxfPhaseECadOperationNavigationV1 = {
    schemaVersion: PATTERN_IMPORT_DXF_PHASE_E_CAD_OPERATION_NAVIGATION_V1,
    selectedIndex: seamMode === 'single' ? selectedIndex : -1,
    items: fixture.seams.map((operation, index) => ({
      index,
      operationNumber: operation.operationNumber,
      title:
        operation.name +
        (patternMarks.some((m) => m.foldAtSeam?.seamId === operation.id) ? ' · Fold inside' : '') +
        (skippedSeams.has(operation.id) ? ' · Skipped' : ''),
      work: 'Sew',
      typeLabel: operation.finish
        ? seamFinishPresets[operation.finish.kind].label
        : 'Machine operation',
      status: { missing: false, broken: false, problem: false, draft: false, review: false },
      context: {
        inputs: [
          ...new Set(
            seamChains(operation)
              .flat()
              .map(({ pieceId }) => pieceId),
          ),
        ].map((key) => ({ key, label: key })),
        seamKeys: [operation.id],
        output: null,
        bomRefs: [],
        warnings: [],
      },
    })),
  };
  const guides: NonNullable<MeasurementSurfacePatternPieceOverlayV1['guides']> =
    visibleSeams.flatMap((displayedSeam) => {
      const pairs = stitchPairs.get(displayedSeam.id) ?? [];
      const middle = Math.floor(pairs.length / 2);
      const displayedPairs = showAllSeams ? pairs.slice(middle, middle + 1) : pairs;
      return displayedPairs.flatMap(({ sourcePairIndex, sideA, sideB }) => {
        const a = draft.overlay?.pieces.find(({ pieceId }) => pieceId === sideA.pieceId);
        const b = draft.overlay?.pieces.find(({ pieceId }) => pieceId === sideB.pieceId);
        if (!a || !b) return [];
        return [
          {
            guideId: `${displayedSeam.id}:${sourcePairIndex}`,
            kind: 'correspondence',
            seamId: displayedSeam.id,
            from: {
              pieceKey: a.pieceKey,
              contourId: seamChains(displayedSeam)[0].find(
                ({ pieceId }) => pieceId === sideA.pieceId,
              )!.contourId,
              pointMm: { x: sideA.positionMm[0], y: sideA.positionMm[1] },
            },
            to: {
              pieceKey: b.pieceKey,
              contourId: seamChains(displayedSeam)[1].find(
                ({ pieceId }) => pieceId === sideB.pieceId,
              )!.contourId,
              pointMm: { x: sideB.positionMm[0], y: sideB.positionMm[1] },
            },
            thread: null,
          },
        ];
      });
    });
  const fittingSewingOutlines = useMemo(() => {
    if (
      fixture.sha256 !== draftMWorkspaceSha256 ||
      fixture.authoredHems?.size ||
      fixture.authoredFinishes?.size ||
      fixture.authoredAllowances?.size ||
      fixture.seams.some(({ stitchOn, zipper }) => stitchOn === 'cut' || zipper)
    )
      return;
    const outlines = new Map(
      fixture.pieces.map(({ pieceId }) => [pieceId, shirtStitchingContour(fixture, pieceId)]),
    );
    return [...outlines.values()].every((ring) => ring && ring.length >= 3) ? outlines : undefined;
  }, [fixture]);
  const arrangedPomMarks = useMemo(() => {
    const marks = new Map<
      string,
      PomSurfaceMark & {
        pathsOnPattern: { pieceId: string; points: readonly ShirtPoint[] }[];
      }
    >();
    if (acceptedCloth || running || measuringSurface || calloutPlacement) return marks;
    for (const [pieceId, entries] of visiblePomPaths) {
      if (hiddenPieceIds.has(pieceId)) continue;
      for (const { pom, points } of entries) {
        if (pom.spatial || pom.torsoSection) continue;
        const mark = marks.get(pom.id);
        if (mark) mark.pathsOnPattern.push({ pieceId, points });
        else
          marks.set(pom.id, { pom, reading: { paths: [] }, pathsOnPattern: [{ pieceId, points }] });
      }
    }
    return marks;
  }, [acceptedCloth, running, measuringSurface, calloutPlacement, visiblePomPaths, hiddenPieceIds]);
  const projectArrangedPomMarks = useCallback<MeasurementSurfaceAnnotationProjectionV1>(
    (project, viewport, _isOccluded, patternPointWorld) => {
      const marks = new Map<string, PomSurfaceMark>();
      if (patternPointWorld) {
        for (const [id, { pom, pathsOnPattern }] of arrangedPomMarks) {
          const paths = pathsOnPattern.flatMap(({ pieceId, points }) => {
            const path = points.map((point) => patternPointWorld(pieceId, point));
            return path.every((point) => point !== undefined) ? [path] : [];
          });
          if (paths.length) marks.set(id, { pom, reading: { paths } });
        }
      }
      positionSurfaceMarks(pomSurfaceOverlay.current, marks, project, viewport, activeAnnotation);
    },
    [arrangedPomMarks, activeAnnotation, showsAnnotationIn3D],
  );
  const displayedSurfaceMarks = acceptedCloth ? surfacePomMarks : arrangedPomMarks;
  const drawnSurfaceMarks = useMemo(
    () => new Map(Array.from(displayedSurfaceMarks).filter(([id]) => showsAnnotationIn3D(id))),
    [displayedSurfaceMarks, showsAnnotationIn3D],
  );
  const garmentPieceIds = useMemo(
    () => fixture.pieces.map(({ pieceId }) => pieceId),
    [fixture.pieces],
  );
  const focusFittingPieces = useCallback((pieceIds: readonly string[]) => {
    setKeyboardCamera((previous) => ({
      action: 'focus',
      pieceIds,
      sequence: (previous?.sequence ?? 0) + 1,
    }));
  }, []);
  const focusGarment = useCallback(
    () => focusFittingPieces(garmentPieceIds),
    [focusFittingPieces, garmentPieceIds],
  );

  function focusSelectionIn3D() {
    if (viewMode === 'desktop-only')
      setViewMode(window.innerWidth < 720 ? 'mannequin-only' : 'split');
    focusFittingPieces(visible3DSelection);
  }

  function focusSelectionIn2D() {
    if (viewMode === 'mannequin-only')
      setViewMode(window.innerWidth < 720 ? 'desktop-only' : 'split');
    focusPatternPieces(selectedPatternPieceIds, 0.12);
  }
  const focusFittedGarment =
    dockedTechPack &&
    viewMode !== 'desktop-only' &&
    Boolean(acceptedCloth?.isCurrent()) &&
    !running;
  useEffect(() => {
    if (focusFittedGarment) focusGarment();
  }, [focusFittedGarment, focusGarment]);

  const placedMeshes = useMemo(() => {
    const meshes = new Map<string, ReturnType<typeof previewMesh>>();
    if (acceptedCloth) return meshes;
    const poses = draft.placements ?? placement;
    const turns = previewTurns(fixture, patternMarks, poses);
    previewSheetBands(fitAssembly, poses, body, meshes);
    if (!turns.size) return meshes;
    // Play changes the overlay's editing tools. Use the same physical contours
    // and metre-to-mm conversion as the overlay without retriangulating on Play.
    for (const piece of geometry.pieces) {
      const paths = turns.get(piece.pieceId);
      if (!paths || !poses.some((pose) => pose.pieceId === piece.pieceId)) continue;
      const sewing = fittingSewingOutlines?.get(piece.pieceId);
      const contours = piece.contours.map(({ role, vertices }) => ({
        vertices:
          role !== 'hole' && sewing && sewing.length >= 3
            ? sewing.map((pointMm) => ({ pointMm }))
            : vertices.map(({ positionM: [x, y] }) => ({ pointMm: { x: x * 1000, y: y * 1000 } })),
      }));
      meshes.set(piece.pieceId, previewMesh(contours, paths));
    }
    return meshes;
  }, [
    fixture,
    fitAssembly,
    body,
    patternMarks,
    draft.placements,
    placement,
    geometry,
    fittingSewingOutlines,
    acceptedCloth,
  ]);
  const overlay = attachShirtArtworkToFitting(
    (draft.overlay &&
      !acceptedCloth && {
        ...draft.overlay,
        onProjectAnnotations: arrangedPomMarks.size ? projectArrangedPomMarks : undefined,
        guides,
        onSelectPiece: ({ pieceId }, options) => selectPiece(pieceId, togglePick || options?.toggle),
        pieces: draft.overlay.pieces
          .filter(({ pieceId }) => !hiddenPieceIds.has(pieceId))
          .map((piece) => {
            const sewing = fittingSewingOutlines?.get(piece.pieceId);
            const outer = piece.contours.filter(({ role }) => role !== 'hole');
            const displayContours =
              sewing && sewing.length >= 3 && outer.length === 1
                ? piece.contours.map((contour) =>
                    contour === outer[0]
                      ? {
                          ...contour,
                          role: 'sewing-boundary' as const,
                          vertices: sewing.map((pointMm, index) => ({
                            vertexId: `${contour.contourId}:display-sewing:${index}`,
                            pointMm,
                          })),
                        }
                      : contour,
                  )
                : undefined;
            const placedMesh = placedMeshes.get(piece.pieceId);
            const mate = placedMesh?.anchor;
            const base =
              mate &&
              draft.overlay?.pieces.find((p) => p.pieceId === mate.pieceId)?.physicalPlacement;
            const physicalPlacement =
              base && mate
                ? {
                    ...base,
                    sourceOriginM: [
                      base.sourceOriginM[0] + mate.dx,
                      base.sourceOriginM[1] + mate.dy,
                      base.sourceOriginM[2],
                    ] as const,
                  }
                : piece.physicalPlacement;
            return {
              ...piece,
              physicalPlacement,
              displayContours,
              placedMesh,
              selected: pieceRows.some(
                ({ identity }) =>
                  identity.pieceId === piece.pieceId && selectedKeys.includes(identity.key),
              ),
              swatchCss:
                design.pieceColors[piece.pieceId] ?? bandColors.get(piece.pieceId) ?? design.color,
              seams: (seamMode === 'single' && seam
                ? displayedSeamSides.get(seam.id)!
                : []
              ).flatMap((parts, index) => {
                const name = index === 0 ? ('A' as const) : ('B' as const);
                return parts
                  .filter(({ pieceId }) => pieceId === piece.pieceId)
                  .map((side) => ({
                    seamId: seam!.id,
                    side: name,
                    contourId: side.contourId,
                    colorCss: CAD_WORKBENCH_SEAM_SIDE_COLORS[name],
                    orderedVertexIds: side.vertexIds,
                    orderedDisplayPointsMm: displayContours ? side.samples : undefined,
                    thread: null,
                    pins: [],
                  }));
              }),
            };
          }),
      }) ||
      undefined,
    artwork.pieces,
    fittedPrints,
  );

  function symmetryEditRequest(requested: typeof pieceEdits, changedId?: string, previous = pieceEdits) {
    return syncSymmetryEdits(
      baseFixture,
      workspacePattern.symmetryLinks ?? [],
      previous,
      requested,
      changedId,
    );
  }

  type ContourContext = {
    draftDarts?:typeof darts;
    baseFixture: ShirtFixture;
    workspacePattern: WorkspacePatternGeometry;
    customSeams: typeof customSeams;
    pieceEdits: typeof pieceEdits;
    patternMarks: typeof patternMarks;
  };
  function contourContext(): ContourContext {
    return { baseFixture, workspacePattern, customSeams, pieceEdits, patternMarks };
  }

  function preparePieceEdit(
    pieceId: string,
    edit: ShirtPieceEdit | null,
    lengthTarget?: { start: string; end: string; lengthMm: number },
    alignedTargets?: ReadonlyMap<string, ShirtPoint>,
    priorEdits = pieceEdits,
    priorFixture = fixture,
    context = contourContext(),
  ) {
    const {baseFixture, workspacePattern, customSeams, patternMarks, pieceEdits} = context;
    if (running || importing) throw new Error('Wait for the current operation to finish.');
    const requested = { ...priorEdits };
    if (edit)
      requested[pieceId] = {
        ...edit,
        canvasLabel:
          edit.canvasLabel ?? shirtConstructionFeatures(priorFixture, pieceId)?.pieceLabel ?? edit.name,
      };
    else delete requested[pieceId];
    const linked = syncSymmetryEdits(baseFixture, workspacePattern.symmetryLinks ?? [], priorEdits, requested, pieceId);
    const equalized = equalizeShirtLockedSeams(baseFixture, linked, customSeams, pieceId);
    const next = syncSymmetryEdits(
      baseFixture,
      workspacePattern.symmetryLinks ?? [],
      linked,
      equalized,
    );
    const edited = applyShirtPieceEdits(baseFixture, next);
    if (edit && edit.moves.length && edit.moves !== priorEdits[pieceId]?.moves) {
      const ring = edited.pieces.find((piece) => piece.pieceId === pieceId)?.contours[0].vertices;
      const imported = !workspacePattern.pieces.some(({ id }) => id === pieceId);
      const source = imported
        ? baseFixture.pieces.find((piece) => piece.pieceId === pieceId)
        : undefined;
      if (ring)
        assertPatternOutline(
          ring.map(({ pointMm }) => pointMm),
          source?.contours[0].vertices.map(({ pointMm }) => pointMm),
        );
      if (
        alignedTargets &&
        ring &&
        [...alignedTargets].some(([id, target]) => {
          const point = ring.find(({ vertexId }) => vertexId === id)?.pointMm;
          return !point || Math.hypot(point.x - target.x, point.y - target.y) > 0.02;
        })
      )
        throw new Error('The requested alignment conflicts with a seam lock.');
      const part=edited.pieces.find(p=>p.pieceId===pieceId);
      const sewing=part&&stitchStations(edited,part);
      if(sewing && edit.moves.at(-1)?.stitch){
        const previous=priorFixture.pieces.find(p=>p.pieceId===pieceId);
        assertPatternOutline(sewing.map(v=>v.pointMm),previous && stitchStations(priorFixture,previous)?.map(v=>v.pointMm));
      }
      if (lengthTarget && ring) {
        const measured=sewing?.some(v=>v.vertexId===lengthTarget.start)?sewing:ring;
        const edge = edgeLengthSpan(measured, lengthTarget.start, lengthTarget.end);
        if (
          !edge ||
          Math.abs(polylineLength(edge.map(({ pointMm }) => pointMm)) - lengthTarget.lengthMm) >
            0.01
        )
          throw new Error('The requested length conflicts with a seam lock.');
      }
      if (edit.moves.at(-1)?.offsets || lengthTarget || alignedTargets) {
        for (const part of edited.tableProjection.pieces) {
          if (part.pieceId !== pieceId && next[part.pieceId] === priorEdits[part.pieceId]) continue;
          const holes = part.contours.filter(({ role }) => role === 'hole');
          if (holes.length === 0) continue;
          const cut =
            part.contours.find(({ role, closed }) => role === 'cut-boundary' && closed) ??
            part.contours.find(({ role, closed }) => role === 'sewing-boundary' && closed);
          if (cut)
            assertEdgeLengthHoles(
              cut.vertices.map(({ pointMm }) => pointMm),
              holes.map(({ vertices }) => vertices.map(({ pointMm }) => pointMm)),
            );
        }
      }
      if (edit.moves.at(-1)?.offsets || edit.moves.at(-1)?.curveControl || lengthTarget || alignedTargets) {
        const previous = shirtConstructionFeatures(priorFixture, pieceId)?.seamAllowance;
        const updated = shirtConstructionFeatures(edited, pieceId)?.seamAllowance;
        if (
          previous &&
          updated &&
          ringStrictlyInside(previous.sewing, previous.cut) &&
          !ringStrictlyInside(updated.sewing, updated.cut)
        )
          throw new Error('Use a smaller move to keep the sewing line inside the cut outline.');
      }
    }
    applyShirtFasteners(applyShirtCustomSeams(edited, customSeams), fasteners);
    if (alignedTargets) {
      let marksChanged = false;
      const stableMarks = patternMarks.map((mark) => {
        if (next[mark.pieceId] === pieceEdits[mark.pieceId]) return mark;
        const before = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
        const after = edited.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
        if (!before || !after) return mark;
        const old = before.cameraMm,
          bounds = after.cameraMm;
        if (
          old.minX === bounds.minX &&
          old.minY === bounds.minY &&
          old.maxX === bounds.maxX &&
          old.maxY === bounds.maxY
        )
          return mark;
        const sx = (old.maxX - old.minX) / (bounds.maxX - bounds.minX);
        const sy = (old.maxY - old.minY) / (bounds.maxY - bounds.minY);
        const rebaseTangents = (vectors: PatternMark['tangentFractions']) =>
          vectors?.map((tangent) => tangent && { x: tangent.x * sx, y: tangent.y * sy });
        const preserved = {
          ...mark,
          points: mark.points.map((point) =>
            toPieceFraction(after, fromPieceFraction(before, point)),
          ),
          tangentFractions: rebaseTangents(mark.tangentFractions),
          incomingTangentFractions: rebaseTangents(mark.incomingTangentFractions),
        };
        if (internalMarkModes.some((mode) => mode === mark.mode))
          assertPreciseMark(edited, preserved);
        marksChanged = true;
        return preserved;
      });
      if (marksChanged) return { edited, next, stableMarks };
    }
    return { edited, next };
  }

  function prepareShoulderBalance(
    data: ShoulderBalance,
    seam: ShirtSeam,
    input: ShoulderBalanceDraft,
  ) {
    const moves = balanceShoulderMoves(data, input.onto, input.anchor, Number(input.lower));
    const requested = { ...pieceEdits };
    for (const { pieceId, vertexId, dx, dy, radius } of moves) {
      const source = baseFixture.pieces.find((piece) => piece.pieceId === pieceId);
      if (!source) throw new Error('One of the shoulder pieces is unavailable.');
      const current =
        requested[pieceId] ??
        defaultPieceEdit(
          source,
          patternToolLabels.get(pieceId) ?? fixture.pieceDisplayNames.get(pieceId) ?? pieceId,
        );
      requested[pieceId] = {
        ...current,
        canvasLabel:
          current.canvasLabel ??
          shirtConstructionFeatures(fixture, pieceId)?.pieceLabel ??
          current.name,
        moves: [...current.moves, { vertexId, dx, dy, radius }],
      };
    }
    const plan = prepareWorkspaceGeometry(workspacePattern, customSeams, fasteners, requested);
    for (const { pieceId, vertexId, fixedVertexId, dx, dy } of moves) {
      const ring = fixture.pieces.find((piece) => piece.pieceId === pieceId)?.contours[0].vertices;
      const evaluated = plan.edited.pieces.find((piece) => piece.pieceId === pieceId)?.contours[0]
        .vertices;
      const start = ring?.find((vertex) => vertex.vertexId === vertexId)?.pointMm;
      const end = evaluated?.find((vertex) => vertex.vertexId === vertexId)?.pointMm;
      const fixed = ring?.find((vertex) => vertex.vertexId === fixedVertexId)?.pointMm;
      const fixedResult = evaluated?.find((vertex) => vertex.vertexId === fixedVertexId)?.pointMm;
      if (
        !start ||
        !end ||
        !fixed ||
        !fixedResult ||
        Math.hypot(end.x - start.x - dx, end.y - start.y - dy) > 0.02 ||
        Math.hypot(fixed.x - fixedResult.x, fixed.y - fixedResult.y) > 0.02
      )
        throw new Error('The requested shoulder move conflicts with a seam or symmetry lock.');
    }
    for (const piece of plan.edited.tableProjection.pieces) {
      const { pieceId } = piece;
      if (plan.nextPieceEdits[pieceId] === pieceEdits[pieceId]) continue;
      const outline = piece.contours.find(({ role, closed }) => role === 'cut-boundary' && closed);
      const points = outline?.vertices.map(({ pointMm }) => pointMm);
      const prior = fixture.pieces.find(({ pieceId: id }) => id === pieceId)?.contours[0].vertices;
      if (!points || !prior) continue;
      assertPatternOutline(
        points,
        prior.map(({ pointMm }) => pointMm),
      );
      assertEdgeLengthHoles(
        points,
        piece.contours
          .filter(({ role }) => role === 'hole')
          .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm)),
      );
      const previous = shirtConstructionFeatures(fixture, pieceId)?.seamAllowance;
      const changed = shirtConstructionFeatures(plan.edited, pieceId)?.seamAllowance;
      if (
        previous &&
        changed &&
        ringStrictlyInside(previous.sewing, previous.cut) &&
        !ringStrictlyInside(changed.sewing, changed.cut)
      )
        throw new Error('Use a smaller move to keep the sewing line inside the cut outline.');
    }
    const preview = previewPrecisionFixture(plan.edited, plan.nextSeams, patternMarks);
    const changedSeam = preview.seams.find(({ id }) => id === seam.id);
    if (!changedSeam) throw new Error('The shoulder seam could not be preserved.');
    const checked = readShoulderBalance(preview, changedSeam);
    const outlines = comparePrecisionEdit(fixture, preview, data.front.pieceId).pieces;
    return { ...plan, checked, outlines };
  }

  function prepareWidthBoundaries(
    pieceId: string,
    changePlan: ReturnType<typeof planLocalBackWidth>,
  ) {
    const source = baseFixture.pieces.find((piece) => piece.pieceId === pieceId);
    const current = fixture.pieces.find((piece) => piece.pieceId === pieceId);
    const tablePiece = fixture.tableProjection.pieces.find((piece) => piece.pieceId === pieceId);
    if (!source || !current || !tablePiece)
      throw new Error('A panel selected for the width change is unavailable.');
    if (
      linkedPartner(workspacePattern.symmetryLinks ?? [], pieceId) ||
      baseFixture.authoredLayers?.some(
        ({ sourceId, pieceId: layerId }) => sourceId === pieceId || layerId === pieceId,
      )
    )
      throw new Error('Detach linked pieces or layers before changing this area.');
    if (
      tablePiece.contours.some(({ role }) => role === 'hole') ||
      darts.some((dart) => dart.pieceId === pieceId) ||
      elasticOperations.some((operation) => operation.pieceId === pieceId)
    )
      throw new Error(
        'Remove the cut-outs, darts or elastic from the affected panel before changing its width.',
      );

    const { map, stations } = changePlan;
    const priorEdit = pieceEdits[pieceId];
    const project = priorEdit ? mapShirtPiece(source, priorEdit) : (point: ShirtPoint) => point;
    const features = shirtConstructionFeatures(baseFixture, pieceId);
    const currentFeatures = shirtConstructionFeatures(fixture, pieceId);
    const mapped =
      features &&
      mapShirtPieceFeatures(features, currentFeatures?.pieceLabel ?? features.pieceLabel, (point) =>
        map(project(point)),
      );
    const movedFeatures = mapped && { ...mapped, grain: currentFeatures?.grain ?? null };
    const edits = tablePiece.contours.flatMap((contour): WorkspaceBoundaryEdit[] => {
      if (contour.role !== 'cut-boundary' && contour.role !== 'sewing-boundary') return [];
      const next = stations(contour.vertices);
      const points = next.map(({ point }) => point);
      assertPatternOutline(
        points,
        next.map(({ source }) => source),
      );
      return [
        {
          pieceId,
          role: contour.role,
          points,
          vertexIds: next.map(({ vertexId }) => vertexId ?? pieceId + ':width:' + uuidv4()),
          ...(contour.role === 'cut-boundary' ? { features: movedFeatures } : {}),
        },
      ];
    });
    const cut = edits.find(({ role }) => role === 'cut-boundary')?.points;
    const sew = edits.find(({ role }) => role === 'sewing-boundary')?.points;
    if (!cut) throw new Error('The panel cutting outline is unavailable.');
    const previousAllowance = shirtConstructionFeatures(fixture, pieceId)?.seamAllowance;
    if (
      sew &&
      previousAllowance &&
      ringStrictlyInside(previousAllowance.sewing, previousAllowance.cut) &&
      !ringStrictlyInside(sew, cut)
    )
      throw new Error('Use a smaller change so the sewing line stays inside the cutting outline.');

    return { pieceId, current, cut, edits, priorEdit, map };
  }

  function prepareWidthChange(changes: readonly ReturnType<typeof prepareWidthBoundaries>[]) {
    const next = saveWorkspaceBoundaries(
      workspacePattern,
      changes.flatMap(({ edits }) => edits),
    );
    const nextBase = applyWorkspacePattern(sourceFixture, next);
    const requestedEdits = { ...pieceEdits };
    let nextSeams = customSeams;
    for (const { pieceId, priorEdit, map } of changes) {
      const nextPiece = nextBase.pieces.find((piece) => piece.pieceId === pieceId)!;
      if (priorEdit)
        requestedEdits[pieceId] = { ...priorEdit, ...shirtPieceDimensions(nextPiece), moves: [] };
      nextSeams = rebaseSpreadSeams(
        fixture,
        nextBase,
        nextSeams,
        pieceId,
        { map, mapBoundaryEndpoint: map },
        'A partial seam endpoint would move off its edge. Reduce the change or move the area.',
      );
    }
    const plan = prepareWorkspaceGeometry(next, nextSeams, fasteners, requestedEdits);
    const transforms = new Map(
      changes.map(({ pieceId, current, cut, map }) => {
        const actual = plan.edited.pieces.find((piece) => piece.pieceId === pieceId);
        if (
          !actual ||
          actual.contours[0].vertices.length !== cut.length ||
          actual.contours[0].vertices.some(
            ({ pointMm }, index) => !sameCutPoint(pointMm, cut[index]!),
          )
        )
          throw new Error(
            'The width change conflicts with a seam lock. Check the linked seam lengths first.',
          );
        const remap = (point: ShirtPoint, keep = false) => {
          const previous = fromPieceFraction(current, point);
          return toPieceFraction(actual, keep ? previous : map(previous));
        };
        return [pieceId, { actual, map, remap }] as const;
      }),
    );
    const marks = patternMarks.some((mark) => transforms.has(mark.pieceId))
      ? patternMarks.map((mark) => {
          const transform = transforms.get(mark.pieceId);
          if (!transform) return mark;
          const { actual, map, remap } = transform;
          if (
            mark.mode === 'notch' &&
            mark.edges &&
            !mark.notchDistance &&
            !mark.seamTrim &&
            mark.stitchOn === undefined
          ) {
            const base = markPath(fixture, mark)[0];
            const anchored = base && notchNear(actual, map(base), mark.edges);
            if (anchored) return { ...mark, ...anchored, id: mark.id };
          }
          const keep = mark.mode === 'grainline' || mark.mode === 'cut-fold';
          const points = mark.points.map((point) => remap(point, keep));
          const handles = (vectors: PatternMark['tangentFractions'], sign: number) =>
            vectors?.map((tangent, index) => {
              if (!tangent) return null;
              const at = mark.points[index]!;
              const tip = remap({ x: at.x + sign * tangent.x, y: at.y + sign * tangent.y }, keep);
              return { x: sign * (tip.x - points[index]!.x), y: sign * (tip.y - points[index]!.y) };
            });
          return {
            ...mark,
            points,
            tangentFractions: handles(mark.tangentFractions, 1),
            incomingTangentFractions: handles(mark.incomingTangentFractions, -1),
          };
        })
      : patternMarks;
    const remapFastener = (endpoint: ShirtFastener['a']) => {
      const transform = transforms.get(endpoint.pieceId);
      return transform ? { ...endpoint, point: transform.remap(endpoint.point) } : endpoint;
    };
    const nextFasteners = fasteners.some(
      ({ a, b }) => transforms.has(a.pieceId) || transforms.has(b.pieceId),
    )
      ? fasteners.map((pair) => ({ ...pair, a: remapFastener(pair.a), b: remapFastener(pair.b) }))
      : fasteners;
    const candidate = previewPrecisionFixture(plan.edited, plan.nextSeams, marks, nextFasteners);
    for (const { pieceId, map } of changes)
      assertSpreadSewing(fixture, candidate, pieceId, { map, mapBoundaryEndpoint: map });
    if (
      marks.some(
        (mark, index) =>
          transforms.has(mark.pieceId) &&
          mark.mode === 'notch' &&
          markPath(fixture, patternMarks[index]!).length &&
          !markPath(candidate, mark).length,
      )
    )
      throw new Error('A notch would lose its position. Move the area or use a smaller change.');
    marks
      .filter(
        (mark) =>
          transforms.has(mark.pieceId) && internalMarkModes.some((mode) => mode === mark.mode),
      )
      .forEach((mark) => assertPreciseMark(candidate, mark));
    for (const pair of nextFasteners) {
      if (transforms.has(pair.a.pieceId) || transforms.has(pair.b.pieceId))
        checkFastenerFit(candidate, pair);
    }
    return { plan, marks, nextFasteners, candidate };
  }

  function prepareBackWidth(
    frame: ReturnType<typeof readBackWidthFrame>,
    zone: ReturnType<typeof backWidthZone>,
    change: number,
  ) {
    const { pieceId } = frame;
    const { plan, marks, nextFasteners, candidate } = prepareWidthChange([
      prepareWidthBoundaries(pieceId, planLocalBackWidth(frame, zone, change)),
    ]);
    const checkedFrame = readBackWidthFrame(candidate);
    const checked = backWidthSection(checkedFrame, zone.center);
    const impact = comparePrecisionEdit(fixture, candidate, pieceId, {
      pieceLabels: patternToolLabels,
    });
    if (
      Math.abs(checked.width - zone.section.width - change) > 0.02 ||
      Math.abs(checkedFrame.top - frame.top) > 0.02 ||
      Math.abs(checkedFrame.bottom - frame.bottom) > 0.02 ||
      [...impact.pieces.keys()].some((id) => id !== pieceId)
    )
      throw new Error('The width change cannot keep the yoke and hem fixed with this geometry.');
    return {
      plan,
      marks,
      nextFasteners,
      checked,
      area: backWidthArea(checkedFrame.stitch),
      impact,
    };
  }

  function prepareChestChange(target: number, frontShare: number) {
    if (
      !Number.isFinite(target) ||
      !Number.isFinite(frontShare) ||
      frontShare < 0 ||
      frontShare > 100
    )
      throw new Error('Enter a chest target and a front share between 0 and 100%.');
    const before = readShirtChest(fixture);
    const delta = target - before.front - before.back;
    if (Math.abs(delta) < 0.02)
      throw new Error('Enter a target different from the current half chest.');
    const front = (frontShare * delta) / 100;
    const amounts = [front, front, 2 * (delta - front)];
    const changes = before.frames.flatMap((frame, index) => {
      const amount = amounts[index]!;
      if (Math.abs(amount) < 1e-7) return [];
      const { map, along, levels } = planChestWidth(frame, amount);
      return [
        prepareWidthBoundaries(frame.pieceId, {
          map,
          stations: (vertices) => sampleWidthStations(vertices, along, levels, map),
        }),
      ];
    });
    const result = prepareWidthChange(changes);
    const after = readShirtChest(result.candidate);
    const impact = comparePrecisionEdit(fixture, result.candidate, before.frames[0].pieceId, {
      pieceLabels: patternToolLabels,
    });
    if (
      Math.abs(after.front + after.back - target) > 0.05 ||
      Math.abs(after.front - before.front - front) > 0.05 ||
      [...impact.pieces.keys()].some((id) => !changes.some(({ pieceId }) => pieceId === id))
    )
      throw new Error(
        'The chest target cannot be reached without moving another part of the shirt.',
      );
    if (impact.seams.some(({ name }) => /shoulder|neckline/i.test(name)))
      throw new Error('The chest target conflicts with the fixed shoulders or neckline.');
    const previousPom = pointsOfMeasure.find(({ id }) => id === chestPomId);
    const rebuiltPom = shirtChestPom(result.candidate, pointsOfMeasure);
    if (!rebuiltPom)
      throw new Error('The new chest measurement could not be attached to the panels.');
    const updatedPom: ShirtPom = {
      ...rebuiltPom,
      ...previousPom,
      specMm: {
        ...previousPom?.specMm,
        [fixture.projection.sizeToken]: target * (previousPom?.fullRound ? 2 : 1),
      },
    };
    const poms = previousPom
      ? pointsOfMeasure.map((pom) => (pom === previousPom ? updatedPom : pom))
      : [...pointsOfMeasure, updatedPom];
    return {
      ...result,
      source: fixture,
      before,
      after,
      impact,
      target,
      poms: shirtPomsSchema.parse(poms),
    };
  }

  function collarRebuildBlocker(replaced: readonly string[]) {
    const movedSize = (id: string) => {
      const edit = pieceEdits[id];
      const piece = baseFixture.pieces.find(({ pieceId }) => pieceId === id);
      if (!edit || !piece) return false;
      const dimensions = shirtPieceDimensions(piece);
      return (
        Math.abs(dimensions.widthMm - edit.widthMm) > 0.02 ||
        Math.abs(dimensions.heightMm - edit.heightMm) > 0.02
      );
    };
    const blocked: string[] = [];
    for (const id of new Set(replaced)) {
      const reasons = [
        (pieceEdits[id]?.moves.length || movedSize(id) ||
          workspacePattern.boundaryEdits?.some(({pieceId}) => pieceId === id) ||
          workspacePattern.outlineInsertions?.some(({pieceId}) => pieceId === id)) && 'shape',
        pieceEdits[id]?.allowanceProfile && 'seam allowance',
        patternMarks.some(({pieceId}) => pieceId === id) && 'marks',
        workspacePattern.symmetryLinks?.some(({a,b}) => a === id || b === id) && 'symmetry',
        (workspacePattern.layerGuides?.some(({a,b}) => a.pieceId === id || b.pieceId === id) ||
          fixture.authoredLayers?.some(({pieceId,sourceId}) => pieceId === id || sourceId === id)) && 'layers',
        darts.some(({pieceId}) => pieceId === id) && 'darts',
        elasticOperations.some(({pieceId}) => pieceId === id) && 'elastic',
        fasteners.some(({a,b}) => a.pieceId === id || b.pieceId === id) && 'fasteners',
        artwork.images.has(id) && 'artwork',
        fixture.authoredInterfacings?.has(id) && 'interfacing',
        fixture.authoredFinishes?.has(id) && 'finishes',
      ].filter(Boolean);
      if (reasons.length) {
        const name = patternToolLabels.get(id) ?? fixture.pieceDisplayNames.get(id) ?? id;
        blocked.push(name + ' (' + reasons.join(', ') + ')');
      }
    }
    if (blocked.length) {
      return 'Rebuilding would replace ' + blocked.join(', ') +
        '. Save a copy first. Remove the listed changes in the copy or start from an unmodified collar.';
    }
  }

  function prepareCollarUnit(drop: number) {
    const replaced: readonly string[] = [...collarUnitIds, ...collarSourceIds];
    const blocker = collarRebuildBlocker(replaced);
    if (blocker) throw new Error(blocker);

    const before = readCollarNeckline(fixture);
    const frontChanges =
      drop === 0
        ? []
        : [before[0]!, before[2]!].map((section) => {
            const map = lowerFrontNeckline(section, drop);
            return prepareWidthBoundaries(section.side.pieceId, {
              map,
              stations: (vertices) =>
                vertices.map(({ vertexId, pointMm }) => ({
                  vertexId,
                  point: map(pointMm),
                  source: pointMm,
                })),
            });
          });
    const reshaped = frontChanges.length ? prepareWidthChange(frontChanges) : undefined;
    const currentGeometry = reshaped?.plan.next ?? workspacePattern;
    const nextMarks = (reshaped?.marks ?? patternMarks).filter(
      ({ id }) => id !== collarCenterNotchId,
    );
    const pairs = reshaped?.nextFasteners ?? fasteners;
    const stage = reshaped?.plan.edited ?? applyShirtPieceEdits(baseFixture, pieceEdits);
    const priorOperations = reshaped?.plan.nextSeams ?? customSeams;
    const early = previewPrecisionFixture(stage, priorOperations, nextMarks, pairs);
    const backNotch = collarBackNotch(early);
    const marks = backNotch ? [...nextMarks, backNotch] : nextMarks;
    const candidate = backNotch
      ? previewPrecisionFixture(stage, priorOperations, marks, pairs)
      : early;
    const unit = linkCollarGeometry(sourceFixture, candidate);
    const draft: WorkspacePatternGeometry = {
      ...currentGeometry,
      removed: [...new Set([...currentGeometry.removed, ...collarSourceIds])],
      pieces: [
        ...currentGeometry.pieces.filter(({ id }) => !replaced.some((value) => value === id)),
        ...unit.pieces,
      ],
    };
    const newIds = new Set(unit.operations.map(({ id }) => id));
    const unsupportedSeam = priorOperations.find(
      ({ id, a, b, aTail, bTail }) =>
        !newIds.has(id) &&
        [a, b, ...(aTail ?? []), ...(bTail ?? [])].some(({ pieceId }) =>
          replaced.includes(pieceId),
        ),
    );
    if (unsupportedSeam)
      throw new Error(
        'Move the custom seam ' + unsupportedSeam.name + ' before rebuilding the linked collar.',
      );
    const actions = [
      ...priorOperations.filter(({ id }) => !newIds.has(id)),
      ...unit.operations.map((operation) => {
        const previous = priorOperations.find(({ id }) => id === operation.id);
        if (
          previous &&
          (previous.zipper ||
            previous.aTail?.length ||
            previous.bTail?.length ||
            previous.sectionEase?.length ||
            previous.stitchOn === 'cut' ||
            (previous.plannedRatio !== undefined && previous.plannedRatio !== 1))
        )
          throw new Error(
            'Restore the linked stitch settings on ' +
              previous.name +
              ' before rebuilding the collar.',
          );
        return {
          ...operation,
          name: previous?.name ?? operation.name,
          operationNumber: previous?.operationNumber ?? operation.operationNumber,
          finish: previous?.finish,
          pressFlat: previous?.pressFlat,
          allowancePress: previous?.allowancePress,
        };
      }),
    ];
    const nextBase = applyWorkspacePattern(sourceFixture, draft);
    const edits = { ...(reshaped?.plan.nextPieceEdits ?? pieceEdits) };
    for (const { id, name } of unit.pieces) {
      const piece = nextBase.pieces.find(({ pieceId }) => pieceId === id)!;
      const previous = edits[id];
      const original = edits[collarPlacementSources.get(id)!.pieceId];
      edits[id] = {
        ...defaultPieceEdit(piece, name),
        patternSlot: original?.patternSlot,
        cutQuantity: original?.cutQuantity,
        grainAngleDeg: original?.grainAngleDeg,
        ...previous,
        ...shirtPieceDimensions(piece),
        moves: [],
        allowanceMm: previous?.allowanceMm ?? original?.allowanceMm ?? 7,
      };
    }
    for (const id of collarSourceIds) delete edits[id];
    const plan = prepareWorkspaceGeometry(draft, actions, pairs, edits);
    const assembled = previewPrecisionFixture(plan.edited, plan.nextSeams, marks, pairs);
    for (const operation of unit.operations) {
      const seam = assembled.seams.find(({ id }) => id === operation.id);
      const measured = seam && shirtSeamCheckGeometry(assembled, seam)?.lengths;
      if (!seam || !measured || Math.abs(measured[0] - measured[1]) > 0.05)
        throw new Error('The stitch lines of ' + operation.name + ' do not match.');
      const pairing = pairShirtPatternSeam(assembled, seam, 14);
      if (pairing.status === 'ambiguous') throw new Error(operation.name + '. ' + pairing.message);
    }
    return {
      source: fixture,
      unit,
      plan,
      marks,
      fasteners: pairs,
      placementSources: collarPlacementSources,
    };
  }

  function savePieceEdit(...args: Parameters<typeof preparePieceEdit>) {
    const { next, stableMarks } = preparePieceEdit(...args);
    const changed = new Set(baseFixture.pieces.map(p => p.pieceId)
      .filter(id => next[id] !== pieceEdits[id]));
    if (changed.size) {
      const prior = applyShirtPieceEdits(baseFixture, pieceEdits);
      const after = applyShirtPieceEdits(baseFixture, next);
      checkChangedPieces(prior, after, changed);
    }
    if (stableMarks) {
      updateWorkspacePattern(
        workspacePattern,
        customSeams,
        undefined,
        stableMarks,
        fasteners,
        next,
      );
      return;
    }
    commitPieceEdits(next);
  }

  const recordPieceEdits = useValueHistory<typeof pieceEdits>(
    designHistory.record,
    (key, value) => {
      wsLocal.setItem(key, JSON.stringify(value));
      discardFitting();
      setPieceEdits(value);
      setError(false);
      setMessage('');
    },
  );

  function commitPieceEdits(next: typeof pieceEdits) {
    recordPieceEdits(shirtPieceStorageKey(baseFixture), pieceEdits, next);
  }

  function changeFocusedPiece(changes: Partial<ShirtPieceEdit>) {
    if (!focusedPiece || !focusedEdit) return;
    try {
      const id = focusedPiece.pieceId;
      if (
        changes.patternSlot === PURPOSE.interfacing &&
        supportOnly(fixture, { pieceId: id, slot: changes.patternSlot })
      )
        throw Error('keep one fabric');
      const next = {
        ...pieceEdits,
        [id]: {
          ...focusedEdit,
          canvasLabel: focusedFeatures?.pieceLabel ?? focusedEdit.name,
          ...changes,
        },
      };
      if ('patternSlot' in changes || 'layerOrder' in changes) {
        commitPieceEdits(next);
      } else if (
        ('importStamp' in changes && !('nativeMarks' in changes || 'zeroAllowance' in changes)) ||
        'lockMovement' in changes ||
        'hiddenIn3d' in changes ||
        'cutQuantity' in changes ||
        'name' in changes ||
        'canvasLabel' in changes
      ) {
        recordChange(pieceEdits, next, (value) => {
          wsLocal.setItem(shirtPieceStorageKey(baseFixture), JSON.stringify(value));
          setPieceEdits(value);
        });
      } else {
        const drawnGrain =
          changes.grainAngleDeg !== undefined &&
          patternMarks.find((mark) => mark.pieceId === id && mark.mode === 'grainline');
        if (drawnGrain && changes.grainAngleDeg !== undefined) {
          const grain = grainAtAngle(
            focusedFeatures?.grain ?? null,
            focusedPiece.contours[0].vertices.map(({ pointMm }) => pointMm),
            changes.grainAngleDeg,
          );
          if (!grain) throw new Error('A grainline at this angle does not fit inside this piece.');
          const marks = patternMarks.map((mark) =>
            mark.id === drawnGrain.id
              ? {
                  ...mark,
                  points: [
                    toPieceFraction(focusedPiece, grain.a),
                    toPieceFraction(focusedPiece, grain.b),
                  ],
                }
              : mark,
          );
          updateWorkspacePattern(workspacePattern, customSeams, undefined, marks, fasteners, next);
        } else {
          savePieceEdit(id, next[id]);
        }
      }
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function deleteInsertedPoint(piece: ShirtFixture['pieces'][number], edit: ShirtPieceEdit, key: string, context:ContourContext, fixture:ShirtFixture) {
    const {workspacePattern,baseFixture,customSeams,patternMarks,pieceEdits}=context;
    const { pieceId } = piece;
    const authored = workspacePattern.pieces.find(p=>p.id===pieceId && !p.sewing);
    const original = baseFixture.pieces.find(p=>p.pieceId===pieceId)!;
    if(JSON.stringify([edit.moves,edit.allowanceProfile]).includes(JSON.stringify(key)))
      throw new Error('Undo the dependent contour change or allowance first.');
    const next = authored ? {
      ...workspacePattern,
      pieces:workspacePattern.pieces.map(p=>p===authored?editWorkspaceOutline(p,key,'delete',original.sourceCenterMm):p),
    }: removeContourInsertion(workspacePattern, pieceId, key, edit);
    const stitch=stitchPiece(fixture,piece);
    const sewing=stitch?.contours[0].vertices.some(v=>v.vertexId===key);
    if (baseFixture.authoredLayers?.some(l => l.sourceId === pieceId || l.pieceId === pieceId) ||
      JSON.stringify([customSeams, patternMarks, pointsOfMeasure, fasteners, darts, elasticOperations]).includes(JSON.stringify(key)))
      throw new Error('Detach the layer, seam or mark using this point first.');
    const plan = prepareWorkspaceGeometry(next,customSeams,fasteners,pieceEdits,context);
    const updated=plan.edited.pieces.find(p=>p.pieceId===pieceId)!;
    const ring=(sewing?stitchPiece(plan.edited,updated):updated)?.contours[0].vertices;
    const before = (sewing?stitch!:piece).contours[0].vertices.filter(v => v.vertexId !== key);
    if (!ring || before.length !== ring.length || ring.some((v,i) => {
      const prior = before[i]!;
      return prior.vertexId !== v.vertexId || Math.hypot(prior.pointMm.x-v.pointMm.x,prior.pointMm.y-v.pointMm.y)>0.02;
    })) throw new Error('Removing this point would change another outline point.');
    // Compare each short imported segment to the same pair of remaining vertices.
    assertPatternOutline(ring.map(v => v.pointMm), before.map(v => v.pointMm));
    const candidate = previewPrecisionFixture(plan.edited, plan.nextSeams, patternMarks);
    for (const mark of patternMarks)
      if (mark.pieceId === pieceId && internalMarkModes.some(mode => mode === mark.mode))
        assertPreciseMark(candidate, mark);
    return plan;
  }

  function changeContourStations(
    piece: ShirtFixture['pieces'][number],
    edit: ShirtPieceEdit,
    index: number,
    action: Parameters<typeof insertContourStations>[6],
    sewing:boolean, seed:string, context:ContourContext, fixture:ShirtFixture,
  ) {
    const {workspacePattern,baseFixture,customSeams,patternMarks,pieceEdits}=context;
    const { pieceId } = piece;
    const shown=sewing?stitchPiece(fixture,piece):piece;
    if(!shown)throw new Error('The stitch contour is unavailable.');
    const change = insertContourStations(sourceFixture, baseFixture, workspacePattern, shown, edit, index, action,sewing,seed);
    const plan = prepareWorkspaceGeometry(change.nextState, customSeams, fasteners,
      change.edit === edit ? pieceEdits : { ...pieceEdits, [pieceId]: change.edit },context);
    const updated = plan.edited.pieces.find((p) => p.pieceId === pieceId)!;
    const ring = (sewing?stitchPiece(plan.edited,updated)!:updated).contours[0].vertices;
    const reference=plan.updated.pieces.find(p=>p.pieceId===pieceId)!;
    assertPatternOutline(ring.map(v => v.pointMm), (sewing?stitchPiece(plan.updated,reference)!:reference).contours[0].vertices.map(v=>v.pointMm));
    if(sewing)assertPatternOutline(updated.contours[0].vertices.map(v=>v.pointMm),reference.contours[0].vertices.map(v=>v.pointMm));
    for (const [key, point] of change.targets) {
      const current = ring.find(v => v.vertexId === key)?.pointMm;
      if (!current || Math.hypot(current.x-point.x,current.y-point.y) > 0.02)
        throw new Error('The contour change conflicts with a linked shape or seam.');
    }
    const candidate = previewPrecisionFixture(plan.edited, plan.nextSeams, patternMarks);
    for (const mark of patternMarks)
      if (mark.pieceId === pieceId && internalMarkModes.some(mode => mode === mark.mode))
        assertPreciseMark(candidate, mark);
    return plan;
  }

  function updateFasteners(next: readonly ShirtFastener[]) {
    const previous = new Map(fasteners.map((pair) => [pair.id, pair]));
    for (const pair of next)
      if (previous.get(pair.id) !== pair) checkFastenerFit(fixture, pair, cuttingOutlines);
    applyShirtFasteners(
      applyShirtDrawnMarks(applyShirtPieceEdits(baseFixture, pieceEdits), patternMarks),
      next,
    );
    recordChange(fasteners, next, (value) => {
      wsLocal.setItem(fastenersKey(baseFixture), JSON.stringify(value));
      setFasteners(value);
      discardFitting();
    });
  }

  const seamArchive = useRef<HTMLInputElement>(null);
  const bindingState = useRef({ baseFixture, pieceEdits, customSeams });
  useEffect(() => {
    bindingState.current = { baseFixture, pieceEdits, customSeams };
  }, [baseFixture, pieceEdits, customSeams]);

  async function restoreConfirmedSeams(file: File) {
    try {
      const { document, editable } = await readShirtProjectArchive(file);
      const { fixture: original } = isShirtDraftProject(document)
        ? await readShirtDraftProject(document)
        : await readShirtPatternSource(document, document.size);
      const current = bindingState.current;
      if (current.baseFixture !== baseFixture || current.pieceEdits !== pieceEdits || current.customSeams !== customSeams)
        throw Error('The pattern changed. Select the project again.');
      const archived = applyShirtPieceEdits(applyWorkspacePattern(original, editable.geometry), editable.edits);
      const next = reuseSeams(archived, editable.seams, applyShirtPieceEdits(baseFixture, pieceEdits), customSeams);
      updateCustomSeams(next, 0);
      setSewingMenuOpen(false);
      useSnackBarStore.getState().showMessage('Confirmed seams restored', 'success');
    } catch (reason) {
      reportOpenError(reason);
    }
  }

  function updateCustomSeams(
    next: readonly ShirtCustomSeam[],
    targetIndex: number,
    edited = pieceEdits,
    fitting?: SeamFitUpdate,
  ) {
    if (running || importing) throw new Error('Wait for the current operation to finish.');
    const links = workspacePattern.symmetryLinks ?? [];
    const symmetricEdits = symmetryEditRequest(edited);
    const symmetricSeams = syncSymmetrySeams(baseFixture, links, customSeams, next);
    if (symmetricSeams !== next || symmetricEdits !== edited) {
      const equalized = equalizeShirtLockedSeams(baseFixture, symmetricEdits, symmetricSeams);
      edited = syncSymmetryEdits(baseFixture, links, symmetricEdits, equalized);
      next = symmetricSeams;
    }
    const withSeams = applyShirtCustomSeams(applyShirtPieceEdits(baseFixture, edited), next);
    for (const operation of withSeams.seams) {
      const original = fixture.seams.find(({ id }) => id === operation.id);
      if (!operation.allowancePress || original?.allowancePress === operation.allowancePress)
        continue;
      const conflict = allowancePressConflict(withSeams, operation, operation.allowancePress);
      if (conflict)
        throw new Error(
          'Change the allowance press on #' +
            conflict.operationNumber +
            ' ' +
            conflict.name +
            ' first. Both operations use the same strip.',
        );
    }
    validateLayerGuides(withSeams, withSeams.layerGuides ?? []);
    let liveCommit = fitting === 'live';
    recordChange(
      { seams: customSeams, index: selectedIndex, mode: seamMode, edits: pieceEdits },
      { seams: next, index: targetIndex, mode: 'single' as const, edits: edited },
      (value) => {
        wsLocal.setItem(shirtSeamStorageKey(baseFixture), JSON.stringify(value.seams));
        if (edited !== pieceEdits) {
          wsLocal.setItem(shirtPieceStorageKey(baseFixture), JSON.stringify(value.edits));
          setPieceEdits(value.edits);
        }
        if (!liveCommit) {
          discardFitting();
          if (fitting) setFitAfterClosure(true);
        }
        liveCommit = false;
        setCustomSeams(value.seams);
        setSelectedIndex(value.index);
        setSeamMode(value.mode);
        setError(false);
        setMessage('');
      },
    );
  }

  function toggleOperationInFitting(target: ShirtFixture['seams'][number]) {
    skipInFitting([target], !skippedSeams.has(target.id));
  }

  function skipInFitting(targets: readonly ShirtFixture['seams'][number][], skip: boolean) {
    if (running || importing || liveZipPending.current || !targets.length) return false;
    const ids = new Set(requestedSkips);
    for (const target of targets)
      for (const { id } of fittingOperationGroup(fixture.seams, target)) {
        if (skip) ids.add(id);
        else ids.delete(id);
      }
    const key = skippedSeamIdsKey(sourceFixture);
    recordChange(requestedSkips, [...ids], (value) => {
      wsLocal.setItem(key, JSON.stringify(value));
      setRequestedSkips(value);
      discardFitting();
      setError(false);
      setMessage('');
    });
    return true;
  }

  function assemblyContext(): AssemblyContext {
    return {
      pieces: fitAssembly.pieces.map(({ pieceId }) => ({ pieceId, name: assemblyName(pieceId) })),
      seams: fitAssembly.seams.map(({ id, name, operationNumber }) => ({
        id,
        name,
        operationNumber,
      })),
    };
  }

  function assemblySeam(seamId: string | undefined) {
    return seamId === undefined ? undefined : fixture.seams.find(({ id }) => id === seamId);
  }

  function assemblyWhere({ target }: AssemblyError) {
    const seamId = target?.seamId;
    const named =
      seamId && (assemblySeam(seamId) ?? fitAssembly.seams.find(({ id }) => id === seamId));
    if (named && named.name) return named.name;
    const names = (target?.pieceIds ?? (target?.pieceId ? [target.pieceId] : [])).flatMap(
      (pieceId) => assemblyName(pieceId) ?? [],
    );
    if (!names.length) return;
    return names.length > 2
      ? names.slice(0, 2).join(' · ') + ' +' + (names.length - 2)
      : names.join(' · ');
  }

  /** The message for a hover: seam and piece names in place of their ids. */
  function assemblyDetail({ message: text }: AssemblyError) {
    const names = [
      ...fitAssembly.seams.map(({ id, name }) => [id, name] as const),
      ...fitAssembly.pieces.map(({ pieceId }) => [pieceId, assemblyName(pieceId)] as const),
    ];
    let detail = text;
    for (const [id, name] of names) {
      if (!name || id === name) continue;
      const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      detail = detail.replace(new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, 'g'), name);
    }
    return detail.replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b[0-9A-HJKMNP-TV-Z]{26}\b/gi,
      '…',
    );
  }

  /** Marks that hold the piece out of the 3D build, or nothing when it has to stay. */
  function holdOutMarks(pieceId: string) {
    const counts = (id: string) =>
      fixture.patternSlots?.get(id) !== PURPOSE.interfacing &&
      !patternMarks.some((mark) => mark.pieceId === id && mark.skipFitting);
    if (!fixture.pieces.some((piece) => piece.pieceId === pieceId) || !counts(pieceId)) return;
    if (!fixture.pieces.some((piece) => piece.pieceId !== pieceId && counts(piece.pieceId))) return;
    const mark: PatternMark = {
      id: uuidv4(),
      pieceId,
      mode: 'line',
      points: [],
      guideline: true,
      skipFitting: true,
    };
    return [...patternMarks, mark];
  }

  function assemblyFixes(problem: AssemblyError): FixId[] {
    const { seamId, pieceId } = problem.target ?? {};
    return problem.fixes.filter((fix) =>
      fix === 'skip'
        ? Boolean(seamId && assemblySeam(seamId) && !skippedSeams.has(seamId))
        : fix === 'step-apart'
          ? Boolean(body)
          : fix === 'reset-layout'
            ? canResetPlacement
            : fix === 'fast'
              ? fittingMesh !== 'fast'
              : fix === 'hold-out'
                ? Boolean(pieceId && holdOutMarks(pieceId))
                : true,
    );
  }

  function showPatternCanvas() {
    if (viewMode === 'mannequin-only')
      setViewMode(window.matchMedia('(max-width: 608px)').matches ? 'desktop-only' : 'split');
  }

  function selectAssemblyProblem({ target }: AssemblyError) {
    const index = target?.seamId ? fixture.seams.findIndex(({ id }) => id === target.seamId) : -1;
    if (index >= 0) selectSeam(index);
    else if (target?.pieceId) selectPiece(target.pieceId);
    else return;
    showPatternCanvas();
  }

  function fixAssembly(fix: FixId, problem: AssemblyError) {
    if (running || importing) return;
    const { seamId, pieceId } = problem.target ?? {};
    if (fix === 'skip') {
      const target = assemblySeam(seamId);
      if (target) skipInFitting([target], true);
    } else if (fix === 'step-apart') {
      discardFitting();
      if (viewMode === 'desktop-only') setViewMode('split');
      if (pieceId) selectPiece(pieceId);
      setArranging(true);
      draft.setTool('move');
      setError(false);
      setMessage('');
    } else if (fix === 'reset-layout') resetPlacement();
    else if (fix === 'fast') switchFittingMesh('fast');
    else if (fix === 'hold-out') {
      const next = pieceId && holdOutMarks(pieceId);
      if (!next) return;
      writePatternMarks(next);
      setError(false);
      setMessage('');
    } else void simulate();
  }

  /** Skip every listed seam the build can leave out, then Play. */
  function playAnyway() {
    if (running || importing) return;
    const targets = fixture.seams.filter(
      ({ id }) =>
        !skippedSeams.has(id) &&
        (assemblyProblems ?? []).some(({ target }) => target?.seamId === id),
    );
    if (!targets.length) void simulate();
    else if (skipInFitting(targets, true)) requestedFitting.current = true;
  }

  function useConstructionPaths() {
    const next = new Map(customSeams.map((operation) => [operation.id, operation]));
    const blocked: string[] = [];
    let changed = 0;
    const span = (side: ShirtFixture['seams'][number]['sideA']) => ({
      pieceId: side.pieceId,
      from: side.vertexIds[0]!,
      to: side.vertexIds.at(-1)!,
      crossesOrigin: side.range[1] >= 1,
    });
    for (const operation of fixture.seams) {
      if (operation.stitchOn || operation.id.startsWith('layer:')) continue;
      if (
        !seamChains(operation)
          .flat()
          .some(({ pieceId }) => shirtStitchingContour(fixture, pieceId))
      )
        continue;
      const matched = pairShirtPatternSeam(fixture, operation, 14);
      if (matched.status === 'ambiguous') {
        blocked.push(`${operation.operationNumber} ${operation.name}`);
        continue;
      }
      const saved = next.get(operation.id);
      next.set(operation.id, {
        ...(saved ?? {
          id: operation.id,
          name: operation.name,
          direction: operation.direction,
          a: span(operation.sideA),
          b: span(operation.sideB),
          preserveBaseGeometry: true,
        }),
        stitchOn: 'sewing',
      });
      changed++;
    }
    try {
      if (changed) updateCustomSeams([...next.values()], selectedIndex);
      setError(Boolean(blocked.length));
      setMessage(
        blocked.length
          ? `Check matching notches or sewing lines on ${blocked.join(', ')}.`
          : changed
            ? 'Sewing lines applied.'
            : 'No unassigned sewing lines.',
      );
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function moveSelectedSeam(delta: -1 | 1) {
    const neighbor = fixture.seams[selectedIndex + delta];
    const currentIndex = customSeams.findIndex(
      ({ id, preserveBaseGeometry }) => id === seam?.id && !preserveBaseGeometry,
    );
    const targetIndex = customSeams.findIndex(
      ({ id, preserveBaseGeometry }) => id === neighbor?.id && !preserveBaseGeometry,
    );
    if (currentIndex < 0 || targetIndex < 0) return;
    const reordered = [...customSeams];
    const current = reordered[currentIndex]!,
      target = reordered[targetIndex]!;
    if (current.operationNumber !== undefined || target.operationNumber !== undefined) {
      reordered[currentIndex] = { ...current, operationNumber: neighbor!.operationNumber };
      reordered[targetIndex] = { ...target, operationNumber: seam!.operationNumber };
    } else {
      [reordered[currentIndex], reordered[targetIndex]] = [target, current];
    }
    try {
      updateCustomSeams(reordered, selectedIndex + delta);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function writeSeamFinish(id: string, value?: SeamFinish) {
    const original = fixture.seams.find((item) => item.id === id);
    if (!original || original.id.startsWith('layer:')) return;
    try {
      if (original.zipper && !zipperCompatible({ ...original, finish: value }))
        throw new Error('Remove the zipper before applying this seam finish.');
      const proposed = fixture.seams.map((item) =>
        item.id === id ? { ...item, finish: value } : item,
      );
      if (value?.allowances === 'preset') finishingCutOutlines({ ...fixture, seams: proposed });
      const previous = customSeams.find((entry) => entry.id === id);
      const next = {
        ...(previous ?? {
          id,
          name: original.name,
          direction: original.direction,
          stitchOn: original.stitchOn,
          a: seamSpanFromSide(original.sideA),
          b: seamSpanFromSide(original.sideB),
          preserveBaseGeometry: true as const,
          pressFlat: original.pressFlat,
          allowancePress: original.allowancePress,
          sectionEase: original.sectionEase,
        }),
        finish: value,
      };
      updateCustomSeams(
        previous
          ? customSeams.map((entry) => (entry.id === id ? next : entry))
          : [...customSeams, next],
        fixture.seams.indexOf(original),
      );
      setFinishError(false);
      setFinishMessage(
        value ? seamFinishPresets[value.kind].label + ' applied' : 'Seam finish removed',
      );
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function beginButtonStand() {
    selectCanvasTool();
    setFinishTool('button-stand');
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
  }

  function buttonStandPreview(edge: FinishEdge, settings = buttonSettings) {
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === edge.pieceId);
    if (!piece) throw new Error('Choose a pattern piece.');
    const vertices = piece.contours[0].vertices;
    const outline = vertices.map(({ pointMm }) => pointMm);
    const indices = [...edge.segments, edge.end].map((id) =>
      vertices.findIndex(({ vertexId }) => vertexId === id),
    );
    if (indices.some((index) => index < 0)) throw new Error('This edge is no longer available.');
    return { piece, indices, ...projectButtonStand(outline, indices, settings) };
  }

  function applyButtonStand(edge: FinishEdge, settings: ButtonSettings) {
    try {
      if (edge.hasJoins) throw new Error('Choose a free edge for the button stand.');
      const current = workspacePattern.pieces.find(({ id }) => id === edge.pieceId);
      if (!current) throw new Error('Choose an editable pattern drafted in Lekalo.');
      if (current.outlineCurves?.some(({ startId }) => edge.segments.includes(startId)))
        throw new Error('Use a straight front opening for the button stand.');
      const { piece, indices, expanded, line, buttons, holes } = buttonStandPreview(edge, settings);
      if (current.outline.length !== expanded.length || pieceEdits[edge.pieceId]?.moves.length)
        throw new Error('Finish editing the front outline before adding its button stand.');
      assertPatternOutline(expanded);
      const grades =
        current.grades &&
        Object.fromEntries(
          Object.entries(current.grades).map(([size, grade]) => {
            if (grade.length !== expanded.length) return [size, grade];
            const outline = projectButtonStand(grade, indices, {
              ...settings,
              standOnly: true,
            }).expanded;
            assertPatternOutline(outline);
            return [size, outline];
          }),
        );
      const updated = { ...current, outline: expanded, grades };
      const next = {
        ...workspacePattern,
        pieces: workspacePattern.pieces.map((entry) => (entry === current ? updated : entry)),
      };
      const geometry = applyWorkspacePattern(sourceFixture, next);
      const displayed = applyShirtPieceEdits(geometry, pieceEdits).pieces.find(
        ({ pieceId }) => pieceId === edge.pieceId,
      )!;
      const at = (point: ShirtPoint) => toPieceFraction(displayed, point);
      const relocate = (point: ShirtPoint) => at(fromPieceFraction(piece, point));
      const row = uuidv4();
      const marks = patternMarks.map((mark) =>
        mark.pieceId === edge.pieceId && !mark.edges
          ? { ...mark, points: mark.points.map(relocate) }
          : mark,
      );
      const closures = fasteners.map((fastener) => ({
        ...fastener,
        a:
          fastener.a.pieceId === edge.pieceId
            ? { ...fastener.a, point: relocate(fastener.a.point) }
            : fastener.a,
        b:
          fastener.b.pieceId === edge.pieceId
            ? { ...fastener.b, point: relocate(fastener.b.point) }
            : fastener.b,
      }));
      marks.push({
        id: uuidv4(),
        mode: 'line',
        pieceId: edge.pieceId,
        points: line.map(at),
        text: 'Button line',
      });
      buttons.forEach((point, index) => {
        const buttonRow = { id: row, index };
        marks.push(
          {
            id: uuidv4(),
            mode: 'drill',
            placementKind: 'button',
            pieceId: edge.pieceId,
            points: [at(point)],
            placementSizeMm: settings.diameterMm,
            buttonRow,
          },
          {
            id: uuidv4(),
            mode: 'drill',
            placementKind: 'buttonhole',
            pieceId: edge.pieceId,
            points: [at(holes[index]!)],
            placementSizeMm: settings.diameterMm + 3,
            buttonRow,
          },
        );
      });
      updateWorkspacePattern(next, customSeams, undefined, marks, closures);
      setButtonSettings(settings);
      selectCanvasTool();
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function makeButtonPair(
    piece: ShirtFixture['pieces'][number],
    at: ShirtPoint,
    id?: string,
  ): ShirtFastener {
    const hole = neighboringButtonhole(piece, at, buttonSettings);
    return {
      id: id ?? uuidv4(),
      a: fastenerStation(piece, at),
      b: fastenerStation(piece, hole),
      diameterMm: buttonSettings.diameterMm,
      holeAngle: (piece.grainDegrees ?? 90) - 90 + buttonSettings.holeAngle,
      name: buttonCatalog.find(([kind]) => kind === buttonSettings.finish.button)![1],
      finish: buttonSettings.finish,
      initiallyOpen: true,
    };
  }

  function buttonPairForRow(row: string) {
    const marks = patternMarks.filter((mark) => mark.buttonRow?.id === row);
    return marks
      .filter(({ placementKind }) => placementKind === 'button')
      .map((button) => {
        const hole = marks.find(
          ({ buttonRow, placementKind }) =>
            buttonRow?.index === button.buttonRow?.index && placementKind === 'buttonhole',
        );
        if (!hole) throw new Error('The row has a button without its matching buttonhole.');
        const piece = fixture.pieces.find(({ pieceId }) => pieceId === button.pieceId)!;
        return {
          id: row + ':' + button.buttonRow!.index,
          a: { pieceId: button.pieceId, point: button.points[0]! },
          b: { pieceId: hole.pieceId, point: hole.points[0]! },
          name: buttonCatalog.find(([kind]) => kind === buttonSettings.finish.button)![1],
          diameterMm: buttonSettings.diameterMm,
          holeAngle: (piece.grainDegrees ?? 90) - 90 + buttonSettings.holeAngle,
          finish: { ...buttonSettings.finish, groupId: row },
          initiallyOpen: true as const,
        };
      });
  }

  function handleButtonsOnCanvas(event: React.PointerEvent<HTMLDivElement>) {
    if (
      finishTool !== 'buttons' ||
      event.button !== 0 ||
      hasSheetSelectionModifier(event) ||
      !(event.target instanceof Element) ||
      !event.target.closest('svg[data-sheet-viewport]')
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    const group = event.target.closest<SVGGElement>(
      '[data-fastener-piece],[data-cad-zero-connect-piece]',
    );
    const groupPieceId = group?.dataset.fastenerPiece ?? group?.dataset.cadZeroConnectPiece;
    const piece = group && fixture.pieces.find(({ pieceId }) => pieceId === groupPieceId);
    try {
      if (!group || !piece) throw new Error('Tap inside a piece.');
      const local = localAddPoint(group, event.clientX, event.clientY);
      if (!local) return true;
      const fastenerId = event.target
        .closest('[data-finishing-fastener]')
        ?.getAttribute('data-finishing-fastener');
      const existing = fasteners.find(({ id }) => fastenerId === id);
      const canvasMark = event.target
        .closest('[data-cad-pattern-mark]')
        ?.getAttribute('data-cad-pattern-mark');
      const matrix = group.getScreenCTM();
      const around = (point: ShirtPoint) =>
        Math.hypot(point.x - local.x, point.y - local.y) *
        (matrix ? Math.hypot(matrix.a, matrix.b) : 1);
      const row =
        existing?.finish?.groupId ??
        patternMarks.find(
          (mark) =>
            mark.buttonRow &&
            mark.pieceId === piece.pieceId &&
            (mark.id === canvasMark ||
              Boolean(markPath(fixture, mark)[0] && around(markPath(fixture, mark)[0]!) < 8)),
        )?.buttonRow?.id;
      const templatePairs = placketRow;
      const onTemplate =
        templatePairs.length > 0 &&
        (templatePairs.some(({ id }) => id === fastenerId) ||
          (!existing &&
            !replacesCanonicalPlacket(fasteners) &&
            canonicalPlacketMarks(fixture, piece.pieceId).some(({ at }) => around(at) < 9)));
      if (row && patternMarks.some((mark) => mark.buttonRow?.id === row)) {
        const updated = buttonPairForRow(row);
        updateFasteners([...fasteners.filter(({ finish }) => finish?.groupId !== row), ...updated]);
        setSelectedFastenerId(updated[0]?.id);
        setFinishMessage('Button row finished · ' + updated.length + ' pairs');
      } else if (onTemplate) {
        const b = fixture.pieces.find(({ pieceId }) => pieceId === templatePairs[0]?.b.pieceId);
        const next = templatePairs.map(
          (pair): ShirtFastener => ({
            ...(fasteners.find(({ id }) => id === pair.id) ?? pair),
            diameterMm: buttonSettings.diameterMm,
            holeAngle: (b?.grainDegrees ?? 90) - 90 + buttonSettings.holeAngle,
            name: buttonCatalog.find(([kind]) => kind === buttonSettings.finish.button)![1],
            finish: { ...buttonSettings.finish, groupId: 'original-placket' },
          }),
        );
        const ids = new Set(next.map(({ id }) => id));
        updateFasteners([...fasteners.filter(({ id }) => !ids.has(id)), ...next]);
        setSelectedFastenerId(fastenerId ?? next[0]?.id);
        setFinishMessage('Button row finished · ' + next.length + ' pairs');
      } else if (existing || row) {
        const name = buttonCatalog.find(([kind]) => kind === buttonSettings.finish.button)![1];
        updateFasteners(
          fasteners.map((item) => {
            if (item.id !== existing?.id && (!row || item.finish?.groupId !== row)) return item;
            const eyePiece = fixture.pieces.find(({ pieceId }) => pieceId === item.b.pieceId);
            return {
              ...item,
              name,
              diameterMm: buttonSettings.diameterMm,
              holeAngle: (eyePiece?.grainDegrees ?? 90) - 90 + buttonSettings.holeAngle,
              finish: { ...buttonSettings.finish, groupId: row },
            };
          }),
        );
        setFinishMessage(row ? 'Button row updated' : 'Button finish updated');
      } else {
        const anchor = patternMarks.find(
          (mark) =>
            mark.pieceId === piece.pieceId &&
            mark.placementKind === 'button' &&
            Boolean(markPath(fixture, mark)[0] && around(markPath(fixture, mark)[0]!) < 8),
        );
        const value = makeButtonPair(piece, anchor ? markPath(fixture, anchor)[0]! : local);
        updateFasteners([...fasteners, value]);
        setSelectedFastenerId(value.id);
        setFinishMessage('Button and buttonhole added');
      }
      selectPiece(piece.pieceId);
      setFinishError(false);
      setButtonGhost(undefined);
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
    }
    return true;
  }

  function useFinishingPresets(
    choice: FinishingLibraryCategory | undefined,
    presets: FinishingLibraryPresets,
  ) {
    closeFinishLibrary();
    if (!choice) return;
    setFinishPreset(presets.seam);
    setEdgePreset(presets.edge);
    setBandKind(presets.waistband);
    setBandArticle(presets.waistbandArticle);
    setStitchSettings(presets.stitch);
    setButtonSettings(presets.button);
    setZipPreset(presets.zipper);
    setReinforcement(presets.reinforcement);
    setReinforcementMode(presets.reinforcementMode);
    setHardwarePreset(presets.hardware);
    setLabelPresetValue(presets.label);
    setFinishError(false);
    setFinishMessage('');
    setFinishing(true);
    switch (choice) {
      case 'Stitches':
      case 'Threads':
        if (finishTool !== presets.stitchMode) beginFinishStitch(presets.stitchMode);
        return;
      case 'Tapes':
        if (finishTool !== presets.reinforcementMode) beginReinforcement(presets.reinforcementMode);
        return;
      case 'Hardware':
        if (finishTool !== 'hardware') beginHardware('hardware');
        return;
      default: {
        const tool = {
          'Seam types': 'seam',
          'Edges & hems': 'edge',
          Waistbands: 'waistband',
          Buttons: 'buttons',
          Zippers: 'zip',
          Labels: 'label',
        } as const;
        selectCanvasTool();
        setFinishTool(tool[choice]);
      }
    }
  }

  function editWaistband(value: Waistband) {
    const prefix = 'waistband:' + value.id + ':';
    try {
      const prior = value.source[0];
      if (!prior) throw new Error('The saved waistband has no source edge.');
      const seed: FinishEdge = {
        pieceId: prior.pieceId,
        segments: [prior.from],
        end: prior.to,
        arc: 0,
        path: [],
        seamIds: [],
        hasJoins: false,
      };
      const basis = {
        ...fixture,
        pieces: fixture.pieces.filter(({ pieceId }) => !pieceId.startsWith(prefix)),
        seams: fixture.seams.filter(({ id }) => !id.startsWith(prefix)),
      };
      const route = traceWaistband(basis, seed);
      setBandDraft({ route, value });
      setFinishError(false);
      setFinishMessage('');
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function openWaistband(edge: FinishEdge, kind: WaistbandKind, article?: FinishMaterial) {
    try {
      const route = traceWaistband(fixture, edge);
      const source = route.route.map(({ edge: { pieceId, from, to } }) => ({ pieceId, from, to }));
      const bandTool = kind === 'Rib band' || kind === 'Self-fabric band';
      if (
        patternMarks.some(({ waistband }) =>
          waistband?.source.some((saved) =>
            source.some(
              ({ pieceId, from, to }) =>
                saved.pieceId === pieceId && saved.from === from && saved.to === to,
            ),
          ),
        )
      )
        throw new Error('This edge already has a band. Select the band to edit it.');
      setBandDraft({
        route,
        value: {
          id: uuidv4(),
          kind,
          article,
          source,
          widthMm: kind === 'Yoga band' ? 85 : bandTool ? 25 : 35,
          ratio: waistbandElastic(kind) ? 1.2 : 1,
          color: design.color,
        },
      });
      setFinishError(false);
      setFinishMessage('');
      return true;
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }

  function editsWithoutWaistband(id: string) {
    const prefix = 'waistband:' + id + ':';
    const edits: Record<string, ShirtPieceEdit> = {};
    for (const [pieceId, edit] of Object.entries(pieceEdits)) {
      if (pieceId.startsWith(prefix)) continue;
      if (!edit.edgeFinishes?.some(({ waistbandId }) => waistbandId === id)) {
        edits[pieceId] = edit;
        continue;
      }
      const edgeFinishes = edit.edgeFinishes.filter(({ waistbandId }) => waistbandId !== id);
      const source = baseFixture.pieces.find((piece) => piece.pieceId === pieceId);
      const initial =
        source && defaultPieceEdit(source, baseFixture.pieceDisplayNames.get(pieceId) ?? pieceId);
      if (
        initial &&
        !edit.allowanceMm &&
        !edit.allowanceProfile &&
        !edit.interfacing &&
        !edgeFinishes.length &&
        !edit.moves.length &&
        edit.name === initial.name &&
        edit.widthMm === initial.widthMm &&
        edit.heightMm === initial.heightMm
      )
        continue;
      edits[pieceId] = { ...edit, edgeFinishes };
    }
    return edits;
  }

  function commitCutOnWaistband(draft: NonNullable<typeof bandDraft>) {
    const value: Waistband = { ...draft.value, stock: undefined, construction: 'cut-on' };
    const prefix = 'waistband:' + value.id + ':';
    const edits = editsWithoutWaistband(value.id);
    const marks: PatternMark[] = [];
    for (const [index, { edge }] of draft.route.route.entries()) {
      const { pieceId, from, to } = edge;
      const piece = baseFixture.pieces.find((item) => item.pieceId === pieceId);
      if (!piece) throw new Error('The waistband edge is no longer available.');
      const edit =
        edits[pieceId] ??
        defaultPieceEdit(piece, fixture.pieceDisplayNames.get(pieceId) ?? pieceId);
      const casing = casingSegments(fixture, edge, value);
      const existing = edit.edgeFinishes ?? [];
      if (existing.some(({ from }) => casing.some((part) => part.from === from)))
        throw new Error('Remove the existing edge finish before applying the waistband.');
      edits[pieceId] = { ...edit, edgeFinishes: [...existing, ...casing] };
      marks.push({
        id: prefix + 'elastic:' + index,
        pieceId,
        mode: 'line',
        guideline: true,
        points: [],
        edges: [from, to],
        stitchOn: 'sewing',
        offsetMm: value.widthMm / 2,
        waistband: value,
      });
      const lines = waistbandLines(value.kind);
      for (let line = 1; line <= lines; line++) {
        const offsetMm =
          lines === 1 ? value.widthMm - 2 : 2 + ((value.widthMm - 4) * (line - 1)) / (lines - 1);
        marks.push({
          id: prefix + 'stitch:' + index + ':' + line,
          pieceId,
          mode: 'topstitch-edge',
          points: [],
          edges: [from, to],
          stitchOn: 'sewing',
          offsetMm,
          stitchMm: 3,
          stitchFinish: {
            ...stitchSettings.finish,
            groupId: prefix + 'stitch',
            technique: 'Stitch line',
            color: value.color,
          },
        });
      }
    }
    const next = {
      ...workspacePattern,
      pieces: workspacePattern.pieces.filter(({ id }) => !id.startsWith(prefix)),
    };
    updateWorkspacePattern(
      next,
      customSeams.filter(({ id }) => !id.startsWith(prefix)),
      undefined,
      [...patternMarks.filter(({ id }) => !id.startsWith(prefix)), ...marks],
      fasteners,
      edits,
    );
    setSelectedMarkId(marks[0]?.id);
  }

  function hasOtherWaistbandWork(prefix: string) {
    const attached = (pieceId: string) => pieceId.startsWith(prefix);
    return (
      customSeams.some(
        ({ id, a, b, aTail, bTail }) =>
          !id.startsWith(prefix) &&
          [a, b, ...(aTail ?? []), ...(bTail ?? [])].some(({ pieceId }) => attached(pieceId)),
      ) ||
      patternMarks.some(({ id, pieceId }) => attached(pieceId) && !id.startsWith(prefix)) ||
      fasteners.some(({ a, b }) => attached(a.pieceId) || attached(b.pieceId)) ||
      workspacePattern.pieces.some(({ layer }) => layer && attached(layer.sourceId)) ||
      [...artwork.images.keys()].some(attached)
    );
  }

  function commitWaistbandStock(
    traced: ReturnType<typeof traceWaistband>,
    value: Waistband,
    previous?: Waistband,
  ) {
    const prefix = 'waistband:' + value.id + ':';
    if (previous && !previous.stock && hasOtherWaistbandWork(prefix))
      throw new Error(
        'Move the finishes or seams attached to this waistband before changing its cut.',
      );
    const kept = workspacePattern.pieces.filter(({ id }) => !id.startsWith(prefix));
    const garment = fixture.pieces.filter(({ pieceId }) => !pieceId.startsWith(prefix));
    const origin = {
      x: Math.max(0, ...garment.map(({ cameraMm }) => cameraMm.maxX)) + 55,
      y: Math.max(50, ...garment.map(({ cameraMm }) => cameraMm.maxY)) - value.widthMm,
    };
    const plan = makeWaistbandStock(value, traced, origin);
    const a = plan.spans.map(({ edge, reverse }) => {
      const part = fixture.pieces.find(({ pieceId }) => pieceId === edge.pieceId)!;
      const ring = part.contours[0].vertices;
      const from = ring.findIndex(({ vertexId }) => vertexId === edge.from);
      const to = ring.findIndex(({ vertexId }) => vertexId === edge.to);
      return {
        pieceId: edge.pieceId,
        from: edge.from,
        to: edge.to,
        crossesOrigin: to <= from,
        walkBackward: reverse ? (true as const) : undefined,
      };
    });
    const attach: ShirtCustomSeam = {
      id: prefix + 'attach',
      name: 'Attach waistband',
      direction: 'same',
      stitchOn: 'sewing',
      plannedRatio: plan.stock.workingMm / traced.length,
      a: a[0]!,
      aTail: a.slice(1),
      b: plan.b,
    };
    const edits = editsWithoutWaistband(value.id);
    if (plan.edgeFinishes.length) {
      edits[plan.piece.id] = {
        name: plan.piece.name,
        widthMm: plan.stock.workingMm,
        heightMm: value.widthMm,
        moves: [],
        edgeFinishes: plan.edgeFinishes,
      };
    }
    const inset = Math.min(1 / plan.stock.workingMm, 0.1);
    const guide: PatternMark = {
      id: prefix + 'elastic:0',
      pieceId: plan.piece.id,
      mode: 'line',
      guideline: true,
      points: [
        { x: inset, y: 0.5 },
        { x: 1 - inset, y: 0.5 },
      ],
      waistband: { ...value, stock: plan.stock, knitCutMm: undefined, construction: undefined },
    };
    const stitch: PatternMark = {
      id: prefix + 'stitch:0:1',
      pieceId: plan.piece.id,
      mode: 'line',
      points: [
        { x: inset, y: 0.1 },
        { x: 1 - inset, y: 0.1 },
      ],
      stitchMm: 3,
      stitchFinish: {
        ...stitchSettings.finish,
        groupId: prefix + 'stitch',
        technique: 'Stitch line',
        color: value.color,
      },
    };
    updateWorkspacePattern(
      { ...workspacePattern, pieces: [...kept, plan.piece] },
      [...customSeams.filter(({ id }) => !id.startsWith(prefix)), attach, ...plan.seams],
      undefined,
      [...patternMarks.filter(({ id }) => !id.startsWith(prefix)), guide, stitch],
      fasteners,
      edits,
      plan.piece.id,
    );
    setSelectedMarkId(guide.id);
  }

  function commitWaistband() {
    if (!bandDraft) return;
    try {
      const {
        route: { route, closed, length: waistLength },
        value,
      } = bandDraft;
      const prefix = 'waistband:' + value.id + ':';
      const previous = patternMarks.find(({ waistband }) => waistband?.id === value.id)?.waistband;
      const edited = Boolean(previous);
      const logo =
        value.kind === 'Logo elastic' && value.logo
          ? { ...value.logo, text: value.logo.text.trim() }
          : undefined;
      if (
        previous?.kind === 'Logo elastic' &&
        value.kind === previous.kind &&
        value.widthMm === previous.widthMm &&
        value.ratio === previous.ratio &&
        value.puckers === previous.puckers &&
        value.color === previous.color
      ) {
        if (running || importing) throw new Error('Wait for the current operation to finish.');
        // Artwork changes can reuse the cut, assembly and the accepted cloth frame.
        writePatternMarks(
          patternMarks.map((mark) =>
            mark.waistband?.id === value.id
              ? { ...mark, waistband: { ...mark.waistband, ...value, logo } }
              : mark,
          ),
        );
        setBandDraft(undefined);
        setFinishError(false);
        setFinishMessage(value.kind + ' waistband updated');
        return;
      }
      if (value.kind.startsWith('Covered')) {
        if (hasOtherWaistbandWork(prefix))
          throw new Error(
            'Move the finishes or seams attached to this waistband before changing its construction.',
          );
        commitCutOnWaistband(bandDraft);
        setBandDraft(undefined);
        setFinishError(false);
        setFinishMessage(value.kind + (edited ? ' waistband updated' : ' waistband added'));
        return;
      }
      if (exposedWaistband(value.kind)) {
        commitWaistbandStock(bandDraft.route, { ...value, logo }, previous);
        setBandDraft(undefined);
        setFinishError(false);
        setFinishMessage(value.kind + (edited ? ' waistband updated' : ' waistband added'));
        return;
      }
      const material = waistbandMaterial(value.kind);
      const knitCutMm = knitWaistbandLength(value, waistLength, draftMeasurements().waist);
      const lengthRatio = knitCutMm !== undefined ? knitCutMm / waistLength : 1;
      const sourceIds = new Set(fixture.pieces.map(({ pieceId }) => pieceId));
      const sourcePieces = fixture.pieces.filter(({ pieceId }) => !pieceId.startsWith(prefix));
      let x = Math.max(0, ...sourcePieces.map(({ cameraMm }) => cameraMm.maxX)) + 55;
      const baseline =
        Math.max(50, ...sourcePieces.map(({ cameraMm }) => cameraMm.maxY)) - value.widthMm;
      const bands = route.map(({ edge }, index): WorkspacePatternPiece => {
        const id = prefix + 'panel:' + index;
        const length = edge.length * lengthRatio;
        const start = x;
        x += length + 40;
        const name =
          (value.kind === 'Rib band' || value.kind === 'Self-fabric band'
            ? value.kind
            : 'Waistband') +
          ' · ' +
          (index + 1);
        const mid = start + length / 2;
        return {
          id,
          name,
          outlineVertexIds: ['a', 'b', 'c', 'd'].map((key) => id + ':' + key),
          outline: [
            { x: start, y: baseline },
            { x: start + length, y: baseline },
            { x: start + length, y: baseline + value.widthMm },
            { x: start, y: baseline + value.widthMm },
          ],
          features: {
            pieceLabel: name,
            materialLabel: value.article
              ? finishMaterialLabel(value.article)
              : material?.label ?? null,
            quantity: 1,
            fold: null,
            internal: [],
            notches: [],
            drills: [],
            grain: {
              kind: 'grain',
              origin: 'operator',
              ranges: [],
              confidence: 1,
              angleDeg: 90,
              a: { x: mid, y: baseline + value.widthMm / 4 },
              b: { x: mid, y: baseline + (value.widthMm * 3) / 4 },
            },
          },
        };
      });
      const additions: ShirtCustomSeam[] = [];
      const marks: PatternMark[] = [];
      const patternEdits = editsWithoutWaistband(value.id);
      route.forEach(({ edge, reverse }, index) => {
        const band = bands[index]!;
        const ids = band.outlineVertexIds!;
        if (!sourceIds.has(edge.pieceId))
          throw new Error('The waistband edge is no longer available.');
        const part = fixture.pieces.find(({ pieceId }) => pieceId === edge.pieceId)!;
        const corners = part.contours[0].vertices;
        const from = corners.findIndex(({ vertexId }) => vertexId === edge.from);
        const to = corners.findIndex(({ vertexId }) => vertexId === edge.to);
        additions.push({
          id: prefix + 'attach:' + index,
          name: 'Attach waistband ' + (index + 1),
          direction: reverse ? 'same' : 'reversed',
          stitchOn: 'sewing',
          ...(knitCutMm !== undefined && { plannedRatio: lengthRatio }),
          a: { pieceId: edge.pieceId, from: edge.from, to: edge.to, crossesOrigin: to <= from },
          b: { pieceId: band.id, from: ids[0]!, to: ids[1]! },
        });
        if (index < bands.length - 1 || (closed && bands.length > 1)) {
          const next = bands[(index + 1) % bands.length]!;
          additions.push({
            id: prefix + 'join:' + index,
            name: 'Join waistband ends',
            direction: 'reversed',
            stitchOn: 'sewing',
            a: { pieceId: band.id, from: ids[1]!, to: ids[2]! },
            b: {
              pieceId: next.id,
              from: next.outlineVertexIds![3]!,
              to: next.outlineVertexIds![0]!,
              crossesOrigin: true,
            },
          });
        }
        const cutLength = edge.length * lengthRatio;
        const offset = Math.min(1 / cutLength, 0.1);
        marks.push({
          id: prefix + 'elastic:' + index,
          pieceId: band.id,
          mode: 'line',
          guideline: true,
          points: [
            { x: offset, y: 0.5 },
            { x: 1 - offset, y: 0.5 },
          ],
          waistband: { ...value, stock: undefined, knitCutMm, construction: undefined, logo },
        });
        if (doubledWaistband(value.kind)) {
          patternEdits[band.id] = {
            name: band.name,
            widthMm: cutLength,
            heightMm: value.widthMm,
            moves: [],
            edgeFinishes: [
              {
                from: ids[2]!,
                to: ids[3]!,
                kind: 'knit-waistband-fold',
                widthMm: value.widthMm,
                waistbandId: value.id,
                foldIn3d: true,
              },
            ],
          };
        }
        for (let line = 1; line <= waistbandLines(value.kind); line++) {
          const y = line / (waistbandLines(value.kind) + 1);
          marks.push({
            id: prefix + 'stitch:' + index + ':' + line,
            pieceId: band.id,
            mode: 'line',
            points: [
              { x: offset, y },
              { x: 1 - offset, y },
            ],
            stitchMm: 3,
            stitchFinish: {
              ...stitchSettings.finish,
              groupId: prefix + 'stitch',
              technique: 'Stitch line',
              color: value.color,
            },
          });
        }
      });
      updateWorkspacePattern(
        {
          ...workspacePattern,
          pieces: [...workspacePattern.pieces.filter(({ id }) => !id.startsWith(prefix)), ...bands],
        },
        [...customSeams.filter(({ id }) => !id.startsWith(prefix)), ...additions],
        undefined,
        [...patternMarks.filter(({ id }) => !id.startsWith(prefix)), ...marks],
        fasteners,
        patternEdits,
      );
      setBandDraft(undefined);
      setFinishError(false);
      setFinishMessage(value.kind + (edited ? ' waistband updated' : ' waistband added'));
      setSelectedMarkId(marks[0]?.id);
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function removeWaistband(band: Waistband) {
    const prefix = 'waistband:' + band.id + ':';
    if (hasOtherWaistbandWork(prefix)) {
      setFinishError(true);
      setFinishMessage('Move the finishes or seams attached to this waistband before removing it.');
      return;
    }
    const edits = editsWithoutWaistband(band.id);
    updateWorkspacePattern(
      {
        ...workspacePattern,
        pieces: workspacePattern.pieces.filter(({ id }) => !id.startsWith(prefix)),
      },
      customSeams.filter(({ id }) => !id.startsWith(prefix)),
      undefined,
      patternMarks.filter(
        ({ id, pieceId }) => !id.startsWith(prefix) && !pieceId.startsWith(prefix),
      ),
      fasteners.filter(
        ({ a, b }) => !a.pieceId.startsWith(prefix) && !b.pieceId.startsWith(prefix),
      ),
      edits,
    );
    setSelectedMarkId(undefined);
    setFinishError(false);
    setFinishMessage('Waistband removed');
  }

  function boardPoint(event: Pick<React.PointerEvent, 'target' | 'clientX' | 'clientY'>) {
    const group =
      event.target instanceof Element
        ? event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]')
        : null;
    const piece = fixture.pieces.find(
      ({ pieceId }) => pieceId === group?.dataset.cadZeroConnectPiece,
    );
    const at = group && localAddPoint(group, event.clientX, event.clientY);
    return piece && at ? { piece, at } : undefined;
  }

  function placeLabel(event: React.PointerEvent<HTMLDivElement>) {
    if (
      finishTool !== 'label' ||
      toolUnavailable ||
      hasSheetSelectionModifier(event) ||
      event.button !== 0 ||
      !(event.target instanceof Element) ||
      event.target.closest('[data-label-turn]') ||
      !event.target.closest('svg[data-sheet-viewport]')
    )
      return false;
    const item = boardPoint(event);
    if (!item || !fitsLabel(fixture, item.piece.pieceId, labelPresetValue, item.at)) {
      setFinishError(true);
      setFinishMessage('Pick a spot with room for the label.');
    } else {
      const { piece, at } = item;
      const mark: PatternMark = {
        id: uuidv4(),
        mode: 'label',
        pieceId: piece.pieceId,
        points: [toPieceFraction(piece, at)],
        garmentLabel: labelPresetValue,
      };
      writePatternMarks([...patternMarks, mark]);
      selectPiece(piece.pieceId);
      setSelectedMarkId(mark.id);
      setFinishError(false);
      setFinishMessage(garmentLabelKindName(labelPresetValue.kind) + ' added');
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function beginLabelTurn(event: React.PointerEvent<SVGCircleElement>, mark: PatternMark) {
    const target = event.currentTarget.closest<SVGGElement>('[data-cad-zero-connect-piece]');
    const center = markPath(fixture, mark)[0];
    const at = target && localAddPoint(target, event.clientX, event.clientY);
    if (!target || !center || !at || event.button !== 0 || !mark.garmentLabel) return;
    turnLabel.current = {
      id: event.pointerId,
      mark,
      center,
      angle: Math.atan2(at.y - center.y, at.x - center.x),
      target,
    };
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function readLabelTurn(
    event: React.PointerEvent<HTMLDivElement>,
    phase: 'move' | 'end' | 'cancel',
  ) {
    const active = turnLabel.current;
    const label = active?.mark.garmentLabel;
    if (!active || active.id !== event.pointerId || !label) return false;
    if (phase !== 'move') {
      turnLabel.current = undefined;
      setLabelTurn(undefined);
    }
    event.preventDefault();
    event.stopPropagation();
    if (phase === 'cancel') return true;
    const { center } = active;
    const at = localAddPoint(active.target, event.clientX, event.clientY);
    if (!at) return true;
    const degree = ((Math.atan2(at.y - center.y, at.x - center.x) - active.angle) * 180) / Math.PI;
    const raw = label.turn + degree;
    const turn = (((event.shiftKey ? Math.round(raw / 15) * 15 : raw) + 540) % 360) - 180;
    if (phase === 'move') setLabelTurn({ id: active.mark.id, turn });
    else if (fitsLabel(fixture, active.mark.pieceId, { ...label, turn }, center)) {
      writePatternMarks(
        patternMarks.map((mark) =>
          mark.id !== active.mark.id ? mark : { ...mark, garmentLabel: { ...label, turn } },
        ),
      );
    } else {
      setFinishError(true);
      setFinishMessage('Keep the label inside the piece when turning it.');
    }
    return true;
  }

  function beginReinforcement(mode: 'interfacing' | 'tape' | 'boning', menu = false) {
    selectCanvasTool();
    setFinishTool(mode);
    setReinforcementMode(mode);
    if (mode === 'boning') internalDrawing.begin('line');
    setReinforcementMenuOpen(menu);
  }

  function reinforcementMark(
    start: AddedPointHit,
    end: AddedPointHit,
    mode: 'tape' | 'interfacing',
    wholeEdge = false,
  ) {
    const piece = start.piece;
    if (piece.pieceId !== end.piece.pieceId)
      throw new Error('Drag along the outline of one piece.');
    const picked = wholeEdge ? finishEdgeFromHit(fixture, start) : undefined;
    const edge = picked
      ? { from: picked.segments[0]!, to: picked.end }
      : reinforcementArc(piece, start, end);
    const kind = mode === 'tape' ? 'Tape' : 'Interfacing band';
    const value: Reinforcement = {
      kind,
      edge,
      article: reinforcement.articles?.[mode],
      widthMm: mode === 'tape' ? reinforcement.tapeMm : reinforcement.bandMm,
      ...(mode === 'tape'
        ? { tape: reinforcement.tape, color: reinforcement.color }
        : { weight: reinforcement.weight, color: '#9b6438' }),
    };
    return {
      id: uuidv4(),
      mode: 'line',
      pieceId: piece.pieceId,
      points: [],
      reinforcement: value,
    } satisfies PatternMark;
  }

  function commitReinforcement(mark: PatternMark) {
    if (!mark.reinforcement) return;
    reinforcementShape(fixture, mark.pieceId, mark.reinforcement, markPath(fixture, mark));
    writePatternMarks([...patternMarks.filter(({ id }) => id !== mark.id), mark]);
    selectPiece(mark.pieceId);
    setSelectedMarkId(mark.id);
    setFinishError(false);
    setFinishMessage(reinforcementLabel(mark.reinforcement) + ' added');
  }

  function pointerReinforcement(
    event: React.PointerEvent<HTMLDivElement>,
    phase: 'start' | 'move' | 'end' | 'cancel',
  ) {
    const kind = finishTool;
    if ((kind !== 'interfacing' && kind !== 'tape') || toolUnavailable) return false;
    const current = reinforcementDrag.current;
    const isCanvas =
      event.target instanceof Element && event.target.closest('svg[data-sheet-viewport]');
    if (phase === 'start') {
      if (
        !isCanvas ||
        !(event.target instanceof Element) ||
        event.target.closest('[data-cad-pattern-mark]') ||
        hasSheetSelectionModifier(event) ||
        event.button !== 0
      )
        return false;
      const group = event.target.closest('[data-cad-zero-connect-piece]');
      const start = hitTestAddPoint(event, fixture, [], { corners: true })?.hit;
      reinforcementDrag.current = {
        id: event.pointerId,
        start,
        pieceId:
          start?.piece.pieceId ?? group?.getAttribute('data-cad-zero-connect-piece') ?? undefined,
        x: event.clientX,
        y: event.clientY,
      };
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      return true;
    }
    if (!current || event.pointerId !== current.id) return false;
    event.preventDefault();
    event.stopPropagation();
    if (phase === 'end' || phase === 'cancel') {
      reinforcementDrag.current = undefined;
      setReinforcementPreview(undefined);
    }
    if (phase === 'cancel') return true;
    const moved = Math.hypot(event.clientX - current.x, event.clientY - current.y) > 5;
    try {
      if (!moved && phase === 'end' && kind === 'interfacing') {
        const pieceId = current.pieceId;
        const source = baseFixture.pieces.find((piece) => piece.pieceId === pieceId);
        if (!pieceId || !source) throw new Error('Choose a piece for interfacing.');
        const prior =
          pieceEdits[pieceId] ??
          defaultPieceEdit(source, fixture.pieceDisplayNames.get(pieceId) ?? pieceId);
        savePieceEdit(pieceId, {
          ...prior,
          interfacing: {
            article: fuseArticles[reinforcement.weight],
            stockArticle: reinforcement.articles?.interfacing,
            weight: reinforcement.weight,
            insetMm: 0,
          },
        });
        selectPiece(pieceId);
        setFinishError(false);
        setFinishMessage(reinforcement.weight + ' interfacing applied');
      } else if (current.start && (moved || phase === 'end')) {
        const last = moved
          ? hitTestAddPoint(
              {
                target: document.elementFromPoint(event.clientX, event.clientY) ?? event.target,
                currentTarget: event.currentTarget,
                clientX: event.clientX,
                clientY: event.clientY,
              },
              fixture,
              [],
              { corners: true },
            )?.hit
          : current.start;
        if (!last) throw new Error('End the band on the outline of the same piece.');
        const mark = reinforcementMark(current.start, last, kind, !moved);
        if (phase === 'end') {
          const prior =
            kind === 'tape' && !moved
              ? patternMarks.find(
                  (entry) =>
                    entry.pieceId === mark.pieceId &&
                    entry.reinforcement?.kind === 'Tape' &&
                    entry.reinforcement.edge?.from === mark.reinforcement.edge?.from &&
                    entry.reinforcement.edge?.to === mark.reinforcement.edge?.to &&
                    !entry.reinforcement.edge?.trim,
                )
              : undefined;
          if (
            prior?.reinforcement?.tape === mark.reinforcement.tape &&
            prior &&
            prior.reinforcement?.article?.id === mark.reinforcement.article?.id &&
            prior.reinforcement?.widthMm === mark.reinforcement.widthMm &&
            prior.reinforcement?.color === mark.reinforcement.color
          ) {
            writePatternMarks(patternMarks.filter(({ id }) => id !== prior.id));
            setSelectedMarkId(undefined);
            setFinishError(false);
            setFinishMessage('Tape removed');
          } else commitReinforcement(prior ? { ...mark, id: prior.id } : mark);
        } else setReinforcementPreview(mark);
      } else if (phase === 'end') throw new Error('Choose an edge for the tape.');
    } catch (reason) {
      if (phase === 'end') {
        setFinishError(true);
        setFinishMessage(reason instanceof Error ? reason.message : String(reason));
      } else setReinforcementPreview(undefined);
    }
    return true;
  }

  function beginHardware(mode: 'hardware' | 'lacing') {
    selectCanvasTool();
    setFinishTool(mode);
    setHardwareMode(mode);
    setHardwareMenuOpen(false);
  }

  function locateHardware(event: React.PointerEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element)) return;
    const group = event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]');
    const piece = fixture.pieces.find(
      ({ pieceId }) => pieceId === group?.dataset.cadZeroConnectPiece,
    );
    const point = group && localAddPoint(group, event.clientX, event.clientY);
    const at = piece && point && seatHardware(fixture, piece.pieceId, point, hardwarePreset);
    if (piece && at) return { pieceId: piece.pieceId, at };
  }

  function placeHardware(event: React.PointerEvent<HTMLDivElement>) {
    if (
      finishTool !== 'hardware' ||
      toolUnavailable ||
      hasSheetSelectionModifier(event) ||
      event.button !== 0 ||
      !(event.target instanceof Element) ||
      !event.target.closest('svg[data-sheet-viewport]')
    )
      return false;
    const id = event.target
      .closest('[data-cad-pattern-mark]')
      ?.getAttribute('data-cad-pattern-mark');
    const existing = patternMarks.find((mark) => mark.id === id && mark.hardware);
    if (existing) {
      selectPiece(existing.pieceId);
      setSelectedMarkId(existing.id);
    } else {
      const target = locateHardware(event);
      const piece = fixture.pieces.find(({ pieceId }) => target?.pieceId === pieceId);
      if (!target || !piece) {
        setFinishError(true);
        setFinishMessage('Put the hardware inside the cloth with enough room around it.');
      } else {
        const mark: PatternMark = {
          id: uuidv4(),
          mode: 'hardware',
          pieceId: piece.pieceId,
          points: [toPieceFraction(piece, target.at)],
          hardware: hardwarePreset,
        };
        writePatternMarks([...patternMarks, mark]);
        selectPiece(piece.pieceId);
        setSelectedMarkId(mark.id);
        setFinishError(false);
        setFinishMessage(hardwarePreset.kind + ' added');
      }
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function lacingEdgeFromPick(edge: FinishEdge): LacingEdge {
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === edge.pieceId)!;
    const vertices = piece.contours[0].vertices;
    const from = edge.segments[0]!,
      to = edge.end;
    const start = vertices.find(({ vertexId }) => vertexId === from)!.normalizedArc;
    const end = vertices.find(({ vertexId }) => vertexId === to)!.normalizedArc;
    const extent = (end - start + 1) % 1;
    return { pieceId: edge.pieceId, from, to, reverse: (edge.arc - start + 1) % 1 > extent / 2 };
  }

  function pickLaceEdge(edge: FinishEdge | undefined) {
    if (!edge || edge.hasJoins) {
      setFinishError(true);
      setFinishMessage(
        edge
          ? 'This edge is sewn. Unpick the seam to add lacing.'
          : 'Pick a free edge for lacing.',
      );
      return;
    }
    const picked = lacingEdgeFromPick(edge);
    if (!laceFirst) {
      setLaceFirst(picked);
      setFinishError(false);
      setFinishMessage('Choose the matching open edge from the same end.');
    } else if (laceFirst.pieceId !== picked.pieceId || laceFirst.from !== picked.from) {
      setLaceDraft({ value: { ...defaultLacing, a: laceFirst, b: picked } });
      setFinishError(false);
      setFinishMessage('');
    }
  }

  function commitLacing() {
    if (!laceDraft) return;
    const { id = uuidv4(), value } = laceDraft;
    try {
      lacingRoutes(fixture, value);
      const mark: PatternMark = {
        id,
        pieceId: value.a.pieceId,
        mode: 'lacing',
        points: [],
        lacing: value,
      };
      writePatternMarks([...patternMarks.filter((item) => item.id !== id), mark]);
      setSelectedMarkId(id);
      setLaceFirst(undefined);
      setLaceDraft(undefined);
      setFinishError(false);
      setFinishMessage('Lacing applied');
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function lacingOverlay() {
    if (!finishing || !tablePieces) return;
    const toBoard = (id: string, point: ShirtPoint) => {
      const item = tablePieces.find(({ identity }) => identity.pieceId === id);
      return item ? cadTablePieceRigidTransformV1(item).toDisplay(point) : point;
    };
    const items = patternMarks.flatMap(({ id, lacing }) => (lacing ? [{ id, lacing }] : []));
    if (laceDraft) items.push({ id: laceDraft.id ?? 'preview', lacing: laceDraft.value });
    else if (laceFirst && finishingPick.hover && !finishingPick.hover.hasJoins) {
      const match = lacingEdgeFromPick(finishingPick.hover);
      if (laceFirst.pieceId !== match.pieceId || laceFirst.from !== match.from)
        items.push({ id: 'preview', lacing: { ...defaultLacing, a: laceFirst, b: match } });
    }
    return items
      .filter(({ id }, index) => items.findLastIndex((item) => item.id === id) === index)
      .map(({ id, lacing }) => {
        try {
          const [a, b] = lacingRoutes(fixture, lacing).map((points, index) =>
            points.map((point) =>
              toBoard(index === 0 ? lacing.a.pieceId : lacing.b.pieceId, point),
            ),
          );
          const selected = id === selectedMarkId;
          const preview = id === 'preview';
          const pick = () => {
            if (!preview) {
              selectPiece(lacing.a.pieceId);
              setSelectedMarkId(id);
            }
          };
          return (
            <g
              key={id}
              role={preview ? undefined : 'button'}
              aria-label={preview ? undefined : 'Select lacing'}
              aria-pressed={preview ? undefined : selected}
              tabIndex={preview ? undefined : 0}
              pointerEvents={preview ? 'none' : undefined}
              opacity={preview ? 0.6 : 1}
              data-lacing={preview ? undefined : id}
              data-lacing-preview={preview || undefined}
              onPointerDown={(event) => {
                if (!hasSheetSelectionModifier(event)) {
                  event.stopPropagation();
                  pick();
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  pick();
                }
              }}
              fill='none'
              stroke={selected ? 'var(--color-highlightColor)' : lacing.color}
            >
              {lacingRungs(lacing).map(([first, last]) => {
                const start = a![first]!,
                  end = b![last]!;
                return (
                  <line
                    key={first + ':' + last}
                    x1={start.x}
                    y1={-start.y}
                    x2={end.x}
                    y2={-end.y}
                    strokeWidth={2}
                    strokeDasharray={preview ? '4 3' : undefined}
                    vectorEffect='non-scaling-stroke'
                    className='cursor-pointer'
                  />
                );
              })}
              {[...a!, ...b!].map(({ x, y }, i) => (
                <circle
                  key={i}
                  cx={x}
                  cy={-y}
                  r={lacing.diameterMm / 2}
                  fill='var(--color-bgColor)'
                  strokeWidth={1.5}
                  vectorEffect='non-scaling-stroke'
                />
              ))}
            </g>
          );
        } catch {
          return null;
        }
      });
  }

  function commitZippers(
    values: ReadonlyMap<string, Zipper | undefined>,
    fitting: SeamFitUpdate | undefined = acceptedCloth?.isCurrent() ? 'refit' : undefined,
  ) {
    const next = new Map(customSeams.map((entry) => [entry.id, entry]));
    for (const [id, zipper] of values) {
      const current = next.get(id);
      const seam = fixture.seams.find((item) => item.id === id);
      if (!seam) throw new Error('The zip seam is unavailable.');
      next.set(id, {
        ...(current ?? {
          id,
          name: seam.name,
          direction: seam.direction,
          stitchOn: seam.stitchOn,
          a: seamSpanFromSide(seam.sideA),
          b: seamSpanFromSide(seam.sideB),
          finish: seam.finish,
          preserveBaseGeometry: true as const,
          pressFlat: seam.pressFlat,
          allowancePress: seam.allowancePress,
          sectionEase: seam.sectionEase,
        }),
        zipper,
      });
    }
    updateCustomSeams([...next.values()], selectedIndex, pieceEdits, fitting);
  }

  function writeZipper(id: string, value: ZipperSettings, reflected = false) {
    if (liveZipPending.current) return false;
    const seam = fixture.seams.find((item) => item.id === id);
    if (!seam) return false;
    const previous = seam.zipper?.settings;
    if (previous && JSON.stringify(previous) === JSON.stringify(value)) return true;
    try {
      const update = new Map(setZipperOnRoute(fixture, seam, value, fittedSeamHeights));
      if (
        reflected &&
        fixture.seams.some(
          (item) => update.has(item.id) && !cutOnFoldMirrorsSeam(item, cutOnFoldPlans),
        )
      )
        throw new Error('Choose the sewn edge on the original half.');
      commitZippers(update);
      const installed = update.get(id)!;
      setZipGroup(installed.group);
      setFinishError(false);
      setFinishMessage('Zipper added · ' + canvasLength(installed.stockMm, canvasUnits) + ' stock');
      return true;
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }

  function removeZipper(group: string) {
    if (liveZipPending.current) return;
    commitZippers(
      new Map(
        fixture.seams
          .filter(({ zipper }) => zipper?.group === group)
          .map(({ id }) => [id, undefined]),
      ),
    );
    setZipGroup(undefined);
    setFinishMessage('Zipper removed');
  }

  function selectZipperHandle(
    seamId: string,
    pieceId: string,
    field: ZipperField,
    reflected = false,
  ) {
    const index = fixture.seams.findIndex(({ id }) => id === seamId);
    const zip = fixture.seams[index]?.zipper;
    if (!zip) return;
    setSelectedMarkId(undefined);
    setSelectedFastenerId(undefined);
    setSelectedBackPleatId(undefined);
    selectPiece(pieceId);
    selectSeam(index);
    setZipGroup(zip.group);
    setZipSelection({ group: zip.group, field, reflected });
  }

  function pickFittedZipper(
    group: string,
    field: ZipperField,
    reflected: boolean,
    requestedPosition?: number,
  ) {
    const index = fixture.seams.findIndex(({ zipper }) => {
      if (zipper?.group !== group) return false;
      const position = requestedPosition ?? zipperHandlePosition(zipper, field);
      return position >= zipper.start && position <= zipper.end;
    });
    const seam = fixture.seams[index];
    if (!seam?.zipper) return;
    selectZipperHandle(
      seam.id,
      (seam.zipper.swapSides ? seam.sideB : seam.sideA).pieceId,
      field,
      reflected,
    );
  }

  function applyZipPosition(group: string, change: Partial<Pick<Zipper, ZipperField>>) {
    setZipPreview(undefined);
    if (liveZipPending.current || running || importing) return;
    const entries = fixture.seams.filter(({ zipper }) => zipper?.group === group);
    const prior = entries[0]?.zipper;
    if (
      !prior ||
      !Object.entries(change).some(
        ([field, value]) => isZipField(field) && Math.abs(value - prior[field]) > 1e-8,
      )
    )
      return;

    try {
      const route = entries.map((seam) => ({ seam, zipper: { ...seam.zipper!, ...change } }));
      const changingStops = change.upperStop !== undefined || change.lowerStop !== undefined;
      const requiredStock = changingStops
        ? zipperStockLengthMm(zipperInstalledLengthMm(fixture, route))
        : 0;
      const updated = new Map(
        route.map(
          ({ seam, zipper }) =>
            [seam.id, { ...zipper, stockMm: Math.max(zipper.stockMm, requiredStock) }] as const,
        ),
      );
      const cloth = acceptedCloth?.isCurrent() ? acceptedCloth : undefined;
      const proposed = !changingStops
        ? cloth?.updateZipper?.(group, {
            opening: change.opening ?? prior.opening,
            bottomOpening: change.bottomOpening ?? prior.bottomOpening,
          })
        : undefined;
      if (!cloth || !proposed) {
        commitZippers(updated);
        return;
      }

      liveZipPending.current = true;
      setPendingZipOpening({ group, change });
      void proposed
        .then(async () => {
          if (!cloth.isCurrent()) return;
          try {
            commitZippers(updated, 'live');
            setFinishError(false);
            setFinishMessage('');
          } catch (reason) {
            // Restore the physical slider if the project could not save the new position.
            try {
              await cloth.updateZipper?.(group, prior);
            } catch {
              if (cloth.isCurrent()) discardFitting();
            }
            throw reason;
          }
        })
        .catch((reason: unknown) => {
          if (!cloth.isCurrent()) return;
          setFinishError(true);
          setFinishMessage(reason instanceof Error ? reason.message : String(reason));
        })
        .finally(() => {
          liveZipPending.current = false;
          setPendingZipOpening(undefined);
        });
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function beginZipGesture(event: React.PointerEvent<HTMLDivElement>) {
    if (
      !finishing ||
      toolUnavailable ||
      liveZipPending.current ||
      hasSheetSelectionModifier(event) ||
      event.button !== 0 ||
      !(event.target instanceof Element)
    )
      return false;
    const handle = event.target.closest<SVGElement>('[data-zip-handle],[data-zip-hardware-hit]');
    const group = handle?.closest<SVGGElement>('[data-cad-zero-connect-piece]');
    const seamId = handle?.getAttribute('data-zip-seam');
    const part = handle?.getAttribute('data-zip-part');
    const field =
      handle?.getAttribute('data-zip-handle') ??
      handle?.getAttribute('data-zip-hardware-hit') ??
      undefined;
    const zip = fixture.seams.find(({ id }) => id === seamId)?.zipper;
    const pieceId = group?.getAttribute('data-cad-zero-connect-piece');
    if (!handle || !pieceId || !seamId || !part || !zip || !isZipField(field)) return false;
    zipGesture.current = {
      pointerId: event.pointerId,
      seamId,
      field,
      pieceId,
      x: event.clientX,
      y: event.clientY,
      reflected: Boolean(handle.closest('[data-cut-on-fold-zip]')),
    };
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    return true;
  }

  function readZipGesture(event: React.PointerEvent<HTMLDivElement>, done = false, cancel = false) {
    const active = zipGesture.current;
    if (!active || active.pointerId !== event.pointerId) return false;
    event.preventDefault();
    event.stopPropagation();
    if (done) {
      zipGesture.current = undefined;
      setZipPreview(undefined);
      if (!cancel)
        selectZipperHandle(active.seamId, active.pieceId, active.field, active.reflected);
    }
    if (cancel || Math.hypot(event.clientX - active.x, event.clientY - active.y) <= 4) {
      if (!done) setZipPreview(undefined);
      return true;
    }
    const seam = fixture.seams.find(({ id }) => id === active.seamId);
    const zip = seam?.zipper;
    if (!zip) return true;
    const groups = Array.from(
      event.currentTarget.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]'),
    );
    let distance = Infinity;
    let progress = 0;
    for (const candidate of fixture.seams) {
      const current = candidate.zipper;
      if (current?.group !== zip.group) continue;
      for (const piece of groups) {
        const transform = piece.getScreenCTM();
        if (!transform) continue;
        const owner = piece.dataset.cadZeroConnectPiece ?? '';
        const axis = mirroredZipperGroups.has(zip.group)
          ? cutOnFoldPlans.get(owner)?.axis
          : undefined;
        const paths = zipperRenderPoints(fixture, candidate, owner);
        for (const path of axis
          ? [...paths, ...paths.map((path) => ({ ...path, points: path.points.map(axis.reflect) }))]
          : paths) {
          const points = path.points.map(({ x, y }) =>
            new DOMPoint(x, -y).matrixTransform(transform),
          );
          const spans = points
            .slice(1)
            .map((b, i) => Math.hypot(b.x - points[i]!.x, b.y - points[i]!.y));
          const length = spans.reduce((sum, span) => sum + span, 0);
          let walk = 0;
          for (const [i, span] of spans.entries()) {
            if (span < 0.001) continue;
            const a = points[i]!,
              b = points[i + 1]!;
            const dx = b.x - a.x,
              dy = b.y - a.y;
            const fraction = Math.max(
              0,
              Math.min(
                1,
                ((event.clientX - a.x) * dx + (event.clientY - a.y) * dy) / (span * span),
              ),
            );
            const gap = Math.hypot(
              event.clientX - a.x - dx * fraction,
              event.clientY - a.y - dy * fraction,
            );
            if (gap < distance) {
              distance = gap;
              const section =
                path.from + ((path.to - path.from) * (walk + span * fraction)) / length;
              progress = zipStamp(current, section);
            }
            walk += span;
          }
        }
      }
    }
    if (!Number.isFinite(distance)) return true;
    const change = zipperChange(zip, active.field, progress);
    if (done) applyZipPosition(zip.group, change);
    else setZipPreview({ group: zip.group, change });
    return true;
  }

  function showEdgeFinishLibrary(edge?: FinishEdge) {
    if (!edge) {
      setFinishLibrary('Edges & hems');
      return;
    }
    const prior = fixture.authoredFinishes
      ?.get(edge.pieceId)
      ?.find(({ from }) => edge.segments.includes(from));
    if (prior?.waistbandId) {
      const mark = patternMarks.find(({ waistband }) => waistband?.id === prior.waistbandId);
      if (mark?.waistband) editWaistband(mark.waistband);
      return;
    }
    setFinishError(false);
    setEdgeLibrary({ edge, value: prior ?? edgePreset });
  }

  function writeEdgeFinish(edge: FinishEdge, value?: EdgeFinishChoice) {
    if (value && isBandFinish(value)) return openWaistband(edge, value.kind, value.article);
    try {
      if (value && edge.hasJoins) throw new Error('This edge is sewn. Use Seam to finish it.');
      const source = baseFixture.pieces.find(({ pieceId }) => pieceId === edge.pieceId);
      if (!source) throw new Error('The original pattern piece is unavailable.');
      const vertices = source.contours[0].vertices;
      const edits =
        pieceEdits[edge.pieceId] ??
        defaultPieceEdit(source, fixture.pieceDisplayNames.get(edge.pieceId) ?? edge.pieceId);
      if (
        edits.edgeFinishes?.some(
          ({ from, waistbandId }) => waistbandId && edge.segments.includes(from),
        )
      )
        throw new Error('Edit the waistband to change the casing.');
      const next = (edits.edgeFinishes ?? []).filter(({ from }) => !edge.segments.includes(from));
      if (value) {
        const additions: ShirtEdgeFinish[] = edge.segments.map((from) => {
          const index = vertices.findIndex(({ vertexId }) => vertexId === from);
          if (index < 0) throw new Error('Choose an edge on the main pattern outline.');
          return { ...value, from, to: vertices[(index + 1) % vertices.length]!.vertexId };
        });
        next.push(...additions);
      }
      savePieceEdit(edge.pieceId, withEdgeFinishes(baseFixture, source, edits, next));
      setFinishError(false);
      setFinishMessage(value ? edgeFinishLabels[value.kind] + ' applied' : 'Edge finish removed');
      return true;
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }

  function beginFinishStitch(mode: FinishStitchMode) {
    selectCanvasTool();
    setFinishTool(mode);
    setLastStitchMode(mode);
    if (mode === 'stitch-line') internalDrawing.begin('line');
  }

  function buildStitchRows(edge: FinishEdge, settings = stitchSettings) {
    if (stitchRowsTooWide(settings)) return [];
    const operation = fixture.seams.find(({ id }) => id === edge.seamIds[0]);
    const chain = operation && seamChains(operation);
    const side = chain?.findIndex((spans) =>
      spans.some(
        ({ pieceId, range: [min, max] }) =>
          pieceId === edge.pieceId &&
          [edge.arc, edge.arc + 1].some((arc) => arc >= min - 1e-8 && arc <= max + 1e-8),
      ),
    );
    const parts = chain && side !== undefined && side >= 0 ? chain[side] : undefined;
    const technique = ['Edgestitch', 'Understitch'].includes(settings.finish.technique)
      ? settings.finish.technique
      : 'Topstitch';
    const groupId = operation
      ? 'seam-stitch:' + operation.id
      : 'edge-stitch:' + edge.pieceId + ':' + edge.segments[0] + ':' + edge.end;
    const targets = parts
      ? parts.map(seamSpanFromSide)
      : [
          {
            pieceId: edge.pieceId,
            from: edge.segments[0]!,
            to: edge.end,
            trim: undefined,
          },
        ];
    return targets.flatMap(({ pieceId, from, to, trim }) =>
      Array.from(
        { length: settings.rows },
        (_, row): PatternMark => ({
          id: uuidv4(),
          mode: 'topstitch-edge',
          pieceId,
          points: [],
          edges: [from, to],
          seamTrim: trim,
          stitchOn: operation ? 'sewing' : 'cut',
          offsetMm: stitchRowOffset(settings, row),
          stitchMm: settings.stitchMm,
          stitchFinish: { ...settings.finish, technique, groupId, seamId: operation?.id },
        }),
      ),
    );
  }

  function replaceFinishStitches(marks: PatternMark[], groupId?: string) {
    marks.forEach((mark) => assertInternalGeometry(fixture, mark));
    const key = groupId ?? marks[0]?.stitchFinish?.groupId;
    writePatternMarks([
      ...patternMarks.filter((mark) => !key || (mark.stitchFinish?.groupId ?? mark.id) !== key),
      ...marks,
    ]);
    setSelectedMarkId(marks[0]?.id);
  }

  function saveStitchRows(edge: FinishEdge) {
    try {
      if (stitchRowsTooWide(stitchSettings)) throw new Error(stitchRowsWidthError);
      const marks = buildStitchRows(edge);
      replaceFinishStitches(marks);
      const operation = fixture.seams.find(({ id }) => id === edge.seamIds[0]);
      const preset =
        operation?.finish?.allowances === 'preset' &&
        seamFinishPresets[operation.finish.kind].allowances;
      const limit = preset
        ? Math.min(...preset)
        : fixture.authoredAllowances?.get(edge.pieceId) ?? 10;
      const reach = stitchRowOffset(stitchSettings, stitchSettings.rows - 1);
      setStitchNotice(operation && reach > limit ? { limit, reach, marks } : undefined);
      setFinishError(false);
      setFinishMessage(
        marks[0]!.stitchFinish!.technique +
          ' applied · ' +
          stitchSettings.rows +
          (stitchSettings.rows === 1 ? ' row' : ' rows'),
      );
    } catch (reason) {
      setFinishError(true);
      setFinishMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function showSeamFinishLibrary(seamId?: string) {
    if (!seamId) {
      setFinishLibrary('Seam types');
      return;
    }
    const original = fixture.seams.find(({ id }) => id === seamId);
    setSeamLibrary({ seamId, value: (original && original.finish) || finishPreset });
  }

  function toggleSeamPress() {
    if (!seam || running || importing) return;
    const existing = customSeams.find(({ id }) => id === seam.id);
    const span = (side: ShirtFixture['seams'][number]['sideA']) => ({
      pieceId: side.pieceId,
      from: side.vertexIds[0]!,
      to: side.vertexIds.at(-1)!,
      crossesOrigin: side.range[1] >= 1,
    });
    try {
      const changed: ShirtCustomSeam = {
        ...(existing ?? {
          id: seam.id,
          name: seam.name,
          direction: seam.direction,
          a: span(seam.sideA),
          b: span(seam.sideB),
          preserveBaseGeometry: true,
        }),
        pressFlat: seam.pressFlat ? undefined : true,
      };
      updateCustomSeams(
        existing
          ? customSeams.map((operation) => (operation.id === seam.id ? changed : operation))
          : [...customSeams, changed],
        selectedIndex,
      );
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function beginSewing(mode: SewingMode) {
    selectCanvasTool();
    setSewingEditId(undefined);
    setTechPackOpen(false);
    setSewingMenuOpen(false);
    setViewMode('desktop-only');
    setSewingMode(mode);
  }

  function writeLayerGuides(guides: readonly ShirtLayerGuide[]) {
    validateLayerGuides(fixture, guides);
    updateWorkspacePattern({ ...workspacePattern, layerGuides: guides });
  }

  function writeSeamReview(
    change: Partial<
      Pick<
        ShirtCustomSeam,
        | 'constructionRole'
        | 'plannedRatio'
        | 'equalLength'
        | 'direction'
        | 'notchSections'
        | 'sectionEase'
        | 'allowancePress'
      >
    >,
    seamToEdit = seam,
  ) {
    const seam = seamToEdit;
    if (!seam) return;
    try {
      applySewing({
        ...(customSeams.find(({ id }) => id === seam.id) ?? {
          id: seam.id,
          name: seam.name,
          direction: seam.direction,
          constructionRole: seam.constructionRole,
          plannedRatio: seam.plannedRatio,
          equalLength: seam.equalLength,
          zipper: seam.zipper,
          finish: seam.finish,
          pressFlat: seam.pressFlat,
          allowancePress: seam.allowancePress,
          sectionEase: seam.sectionEase,
          stitchOn: seam.stitchOn,
          a: seamSpanFromSide(seam.sideA),
          b: seamSpanFromSide(seam.sideB),
          preserveBaseGeometry: true,
        }),
        ...change,
      });
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function removeSelectedSeamEdits() {
    if (!seam || !selectedSeamEdit || liveZipPending.current) return;
    try {
      const group = seam.zipper?.group;
      const remaining = customSeams
        .filter(({ id }) => id !== seam.id)
        .map((entry) =>
          group && entry.zipper?.group === group ? { ...entry, zipper: undefined } : entry,
        );
      const reset = selectedSeamEdit.preserveBaseGeometry || selectedSeamEdit.replaceBaseSpans;
      updateCustomSeams(
        remaining,
        reset ? selectedIndex : Math.max(0, selectedIndex - 1),
        pieceEdits,
        group && acceptedCloth?.isCurrent() ? 'refit' : undefined,
      );
      if (!reset) setSeamMode('none');
      if (group) {
        setZipGroup((selected) => (selected === group ? undefined : selected));
        setFinishError(false);
        setFinishMessage('Zipper removed');
      }
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function editSelectedSeam() {
    if (!seam || seam.id.startsWith('layer:') || running || importing) return;
    beginSewing(
      seam.proportional ||
        seam.sideATail?.length ||
        seam.sideBTail?.length ||
        seam.sideA.walkBackward ||
        seam.sideB.walkBackward
        ? 'multi'
        : 'free',
    );
    setSewingEditId(seam.id);
  }

  function applySewing(sew: ShirtCustomSeam) {
    const changed = customSeams.some(({ id }) => id === sew.id)
      ? customSeams.map((operation) =>
          operation.id === sew.id ? { ...operation, ...sew } : operation,
        )
      : [...customSeams, sew];
    const index = fixture.seams.findIndex(({ id }) => id === sew.id);
    updateCustomSeams(changed, index < 0 ? fixture.seams.length : index);
  }

  function unlinkSelectedMultiEdgeSeam() {
    if (!seam || !unlinkMultiEdge?.sections) return;
    try {
      const sections = nameUnlinkedSeams(seam, unlinkMultiEdge.sections);
      updateCustomSeams(
        customSeams.flatMap((entry) => (entry.id === seam.id ? sections : [entry])),
        selectedIndex,
      );
      setMessage(`${sections.length} independent seams created`);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function commitPointBinding(mark: PatternMark) {
    if (running || importing) throw new Error('Wait for the current operation to finish.');
    const next = patternMarks.some(({ id }) => id === mark.id)
      ? patternMarks.map((entry) => (entry.id === mark.id ? mark : entry))
      : [...patternMarks, mark];
    writePatternMarks(next);
    selectPiece(mark.pieceId);
    setSelectedMarkId(mark.id);
  }

  function writePatternMarks(next: readonly PatternMark[]) {
    for (const id of fixture.allowanceProfiles?.keys() ?? []) {
      const fold = (marks: readonly PatternMark[]) =>
        marks.find((mark) => mark.pieceId === id && mark.mode === 'cut-fold');
      if (fold(next) !== fold(patternMarks)) {
        const reason = 'Restore the original seam allowance before changing the cut-on-fold edge.';
        setError(true);
        setMessage(reason);
        return;
      }
    }
    // A legacy drawing command may also move or remove an anchor used by
    // this editor. Validate affected dependants before recording the change.
    if (patternMarks.some((m) => m.internalSource || m.stationPair || m.internalRecipe)) {
      try {
        next = validateInternal(fixture, patternMarks, next, true);
      } catch (reason) {
        setError(true);
        setMessage(reason instanceof Error ? reason.message : String(reason));
        return;
      }
    }
    const neededForFit = (mark: PatternMark) =>
      mark.internalSource ||
      mark.foldAtSeam ||
      mark.clothFold ||
      mark.iron ||
      mark.meshMm ||
      mark.skipFitting ||
      mark.hold ||
      mark.stitchMm ||
      mark.mode === 'pin' ||
      mark.mode === 'notch' ||
      mark.hardware ||
      mark.lacing ||
      mark.reinforcement ||
      mark.garmentLabel ||
      mark.waistband ||
      mark.mode === 'grainline' ||
      mark.mode === 'cut-fold';
    const fittingMarks = (marks: readonly PatternMark[]) => {
      const current = { ...fixture, authoredPatternMarks: marks };
      return marks
        .filter(neededForFit)
        .map((mark) =>
          mark.waistband
            ? { ...mark, waistband: { ...mark.waistband, logo: undefined, fabricColor: undefined } }
            : mark.pointBindings?.length
              ? { ...mark, resolvedPath: markPath(current, mark) }
              : mark,
        );
    };
    const fittingChanged =
      JSON.stringify(fittingMarks(patternMarks)) !== JSON.stringify(fittingMarks(next));
    recordChange(patternMarks, next, (value) => {
      wsLocal.setItem(patternMarksKey(baseFixture), JSON.stringify(value));
      setPatternMarks(value);
      if (fittingChanged) discardFitting();
    });
  }

  function topstitchSeam() {
    if (!seam || seamMode !== 'single' || running || importing) return;
    try {
      const additions: PatternMark[] = seamChains(seam)
        .flat()
        .map((side) => ({
          id: uuidv4(),
          pieceId: side.pieceId,
          mode: 'topstitch-edge',
          edges: [side.vertexIds[0]!, side.vertexIds.at(-1)!],
          points: [],
          stitchMm: 3,
        }));
      additions.forEach((mark) => assertInternalGeometry(fixture, mark));
      writePatternMarks([...patternMarks, ...additions]);
      setSelectedMarkId(additions[0]?.id);
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function changeTopstitchOffset(mark: PatternMark, offsetMm: number) {
    try {
      if (!Number.isFinite(offsetMm) || offsetMm < 0.5 || offsetMm > 30)
        throw new Error('Enter a topstitch offset from 0.5 to 30 mm.');
      const changed = { ...mark, offsetMm };
      assertInternalGeometry(fixture, changed);
      writePatternMarks(patternMarks.map((value) => (value.id === mark.id ? changed : value)));
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function setLineTopstitch(mark: PatternMark, stitchMm?: number) {
    try {
      if (stitchMm !== undefined && (!Number.isFinite(stitchMm) || stitchMm < 1 || stitchMm > 10))
        throw new Error('Enter a stitch length from 1 to 10 mm.');
      writePatternMarks(
        patternMarks.flatMap((value) =>
          value.id !== mark.id
            ? [value]
            : !stitchMm && mark.mode === 'topstitch-edge'
              ? []
              : [{ ...value, stitchMm }],
        ),
      );
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function editInternalLine(mark: PatternMark, replacements: readonly PatternMark[]) {
    try {
      replacements.forEach((value) => assertInternalGeometry(fixture, value));
      writePatternMarks(
        patternMarks.flatMap((value) => (value.id === mark.id ? replacements : [value])),
      );
      setSelectedMarkId(replacements[0]?.id);
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function beginCanvasSpec(mode: CanvasSpecMode, pinScope?: PatternMark['pinScope']) {
    // Opening Drawing preselects the previous tool. Choosing that row confirms
    // the tool and must leave the next canvas tap available for its first point.
    const fromDrawing = constructionMarkModes.some((mark) => mark === mode);
    const sameTool = !fromDrawing && canvasSpecs.mode === mode && canvasSpecs.pinScope === pinScope;
    selectCanvasTool();
    if (fromDrawing) setDrawingMenuOpen(false);
    setTechPackOpen(false);
    finishSurfaceMeasure();
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    canvasSpecs.begin(sameTool ? undefined : mode, pinScope);
  }

  function beginPatternMark(mode: PatternMarkMode) {
    selectCanvasTool();
    setTechPackOpen(false);
    setDrawingMenuOpen(false);
    setViewMode('desktop-only');
    setMarkMode(mode);
  }

  function updateWorkspacePattern(
    next: WorkspacePatternGeometry,
    nextSeams = customSeams,
    splitSource?: { pieceId: string; children: readonly string[] },
    nextMarks = patternMarks,
    nextFasteners = fasteners,
    requestedEdits = pieceEdits,
    recenteredPieceId?: string,
    construction?: { darts: ShirtDart[]; elastic: Elastic[] },
  ) {
    const plan = prepareWorkspaceGeometry(next, nextSeams, nextFasteners, requestedEdits);
    commitWorkspacePattern(
      plan,
      nextMarks,
      nextFasteners,
      splitSource,
      recenteredPieceId,
      construction,
    );
  }

  function prepareWorkspaceGeometry(
    next: WorkspacePatternGeometry,
    nextSeams = customSeams,
    nextFasteners = fasteners,
    requestedEdits = pieceEdits,
    context = contourContext(),
  ) {
    const { baseFixture: priorBase, workspacePattern: priorPattern, customSeams: priorSeams, pieceEdits: previousEdits } = context;
    if (running || importing) throw new Error('Wait for the current operation to finish.');
    let updated = applyWorkspacePattern(sourceFixture, next);
    const links = next.symmetryLinks ?? [];
    const mirrored = syncSymmetryContours(
      priorBase,
      updated,
      next,
      priorPattern.symmetryLinks ?? [],
      priorPattern,
    );
    if (mirrored !== next) {
      next = mirrored;
      updated = applyWorkspacePattern(sourceFixture, next);
    }
    const linksChanged = next.symmetryLinks !== priorPattern.symmetryLinks;
    const visited = new Set(links.flatMap(({ a, b }) => [a, b]));
    for (const pieceId of visited) {
      const prior = priorBase.pieces.find((piece) => piece.pieceId === pieceId);
      const current = updated.pieces.find((piece) => piece.pieceId === pieceId);
      if (
        !prior ||
        !current ||
        !symmetryContourChanged(prior.contours[0].vertices, current.contours[0].vertices)
      )
        continue;
      const identity = (point: ShirtPoint) => point;
      nextSeams = rebaseSpreadSeams(
        priorBase,
        updated,
        nextSeams,
        pieceId,
        {
          map: identity,
          mapBoundaryEndpoint: identity,
        },
        'This contour change would move a partial seam endpoint. Adjust that seam first.',
      );
    }
    for (const { a, b } of links) {
      if (!symmetryCompatible(updated, a, b))
        throw new Error(
          'The cut, sewing or grade outlines would stop matching. Unlink the pair to edit them independently.',
        );
    }
    if (linksChanged || nextSeams !== priorSeams)
      nextSeams = syncSymmetrySeams(updated, links, priorSeams, nextSeams, linksChanged);
    const modified = next.pieces.find((piece) => {
      const prior = priorPattern.pieces.find(({ id }) => id === piece.id);
      return prior && prior.outline !== piece.outline;
    })?.id;
    const linkedEdits = syncSymmetryEdits(updated, links, previousEdits, requestedEdits);
    const equalized = equalizeShirtLockedSeams(updated, linkedEdits, nextSeams, modified);
    const nextPieceEdits = syncSymmetryEdits(updated, links, linkedEdits, equalized);
    const edited = applyShirtPieceEdits(updated, nextPieceEdits);
    const updatedAssembly = applyShirtFasteners(
      applyShirtCustomSeams(edited, nextSeams),
      nextFasteners,
    );
    return { next, nextSeams, updated, nextPieceEdits, edited, updatedAssembly };
  }

  function commitWorkspacePattern(
    {
      next,
      nextSeams,
      updated,
      nextPieceEdits,
      updatedAssembly,
    }: ReturnType<typeof prepareWorkspaceGeometry>,
    nextMarks = patternMarks,
    nextFasteners = fasteners,
    splitSource?: { pieceId: string; children: readonly string[] },
    recenteredPieceId?: string,
    construction?: { darts: ShirtDart[]; elastic: Elastic[] },
    nextPoms?: readonly ShirtPom[],
    placementSources?: ReadonlyMap<string, { pieceId: string; depthM: number }>,
    sizeRange?: { saved: ShirtSizeRangeEdits; updates: readonly (readonly [string, unknown])[] },
  ) {
    if (splitSource)
      assertCutSewingPreserved(fixture, updatedAssembly, splitSource.pieceId, splitSource.children);
    const existing = new Map(
      (draft.placements ?? placement).map((value) => [value.pieceId, value]),
    );
    const placements = initialShirtPlacements(updated).map((value) => {
      const saved = existing.get(value.pieceId);
      if (saved) {
        if (value.pieceId !== recenteredPieceId) return saved;
        const prior = initialShirtPlacements(baseFixture).find(
          ({ pieceId }) => pieceId === value.pieceId,
        );
        const defaultPlacement =
          prior &&
          prior.translationM.every((coordinate, i) => coordinate === saved.translationM[i]) &&
          prior.rotationRowMajor.every((coordinate, i) => coordinate === saved.rotationRowMajor[i]);
        return defaultPlacement ? value : { ...saved, sourceOriginM: value.sourceOriginM };
      }
      const splitOrigin = splitSource?.children.includes(value.pieceId)
        ? existing.get(splitSource.pieceId)
        : undefined;
      if (splitOrigin) return { ...splitOrigin, pieceId: value.pieceId };
      const placementSource = placementSources?.get(value.pieceId);
      const inherited = placementSource && existing.get(placementSource.pieceId);
      if (placementSource && inherited) {
        const [x, y, z] = inherited.translationM;
        const r = inherited.rotationRowMajor;
        const depth = placementSource.depthM;
        return {
          ...inherited,
          sourceOriginM: value.sourceOriginM,
          pieceId: value.pieceId,
          translationM: [x + r[2] * depth, y + r[5] * depth, z + r[8] * depth] as const,
        };
      }
      const link = updated.authoredLayers?.find(({ pieceId }) => pieceId === value.pieceId);
      const original = link && existing.get(link.sourceId);
      if (!link || !original) return value;
      const [x, y, z] = original.translationM;
      const r = original.rotationRowMajor;
      const depth = link.side === 'over' ? 0.008 : -0.008;
      return {
        ...value,
        translationM: [x + r[2] * depth, y + r[5] * depth, z + r[8] * depth] as const,
        rotationRowMajor: r,
      };
    });
    const replacedPieces = new Map<string, readonly string[]>();
    if (splitSource) replacedPieces.set(splitSource.pieceId, splitSource.children);
    for (const [child, { pieceId }] of placementSources ?? []) {
      if (
        baseFixture.pieces.some((piece) => piece.pieceId === pieceId) &&
        !updated.pieces.some((piece) => piece.pieceId === pieceId)
      )
        replacedPieces.set(pieceId, [...(replacedPieces.get(pieceId) ?? []), child]);
    }
    const layoutParents =
      tablePieces?.filter(({ identity }) =>
        replacedPieces.has(identity.pieceId) || next.removed.includes(identity.pieceId),
      ) ?? [];
    const cutLayoutBefore = readTablePlacements(layoutParents);
    const cutLayoutAfter = layoutParents.flatMap((parent) => {
      const children = replacedPieces.get(parent.identity.pieceId);
      return inheritCutTablePlacements(
        parent,
        updated.pieces.filter(({ pieceId }) => children?.includes(pieceId)),
      );
    });
    const cutLayoutKeys = new Set([...cutLayoutBefore, ...cutLayoutAfter].map(({ key }) => key));
    const key = workspacePatternKey(sourceFixture);
    const seamKey = shirtSeamStorageKey(baseFixture);
    const identity = shirtWorkspaceIdentity(sourceFixture);
    const rangeKey = sizeRange && sizeRangeKey(sourceFixture);
    const rangeBefore = sizeRange && {
      saved: sizeRangeEdits,
      updates: sizeRange.updates.map(([key]) => {
        const stored = wsLocal.getItem(key);
        return [key, stored === null ? undefined : JSON.parse(stored)] as const;
      }),
    };
    const referenceChanged = referencePose?.some(({ pieceId }) => replacedPieces.has(pieceId));
    const referenceKey = shirtReferenceKey(fixture);
    const colorwaysChanged =
      replacedPieces.size > 0 &&
      colorways.choices.some(({ design }) =>
        [...replacedPieces.keys()].some((pieceId) => design.pieceColors[pieceId] !== undefined),
      );
    const cutColors = colorwaysChanged
      ? {
          ...colorways,
          choices: colorways.choices.map((choice) => {
            const pieceColors = { ...choice.design.pieceColors };
            for (const [source, children] of replacedPieces) {
              const color = pieceColors[source];
              if (color === undefined) continue;
              delete pieceColors[source];
              children.forEach((id) => {
                pieceColors[id] ??= color;
              });
            }
            return { ...choice, design: { ...choice.design, pieceColors } };
          }),
        }
      : colorways;
    recordChange(
      {
        geometry: workspacePattern,
        placements: draft.placements ?? placement,
        seams: customSeams,
        marks: patternMarks,
        fasteners,
        edits: pieceEdits,
        cutLayout: cutLayoutBefore,
        darts,
        elastic: elasticOperations,
        reference: referencePose,
        colorways,
        poms: pointsOfMeasure,
        sizeRange: rangeBefore,
      },
      {
        geometry: next,
        placements,
        seams: nextSeams,
        marks: nextMarks,
        fasteners: nextFasteners,
        edits: nextPieceEdits,
        cutLayout: cutLayoutAfter,
        darts: construction?.darts ?? darts,
        elastic: construction?.elastic ?? elasticOperations,
        reference: referenceChanged ? undefined : referencePose,
        colorways: cutColors,
        poms: nextPoms ?? pointsOfMeasure,
        sizeRange,
      },
      (value) => {
        const entries: [string, unknown][] = [
          [key, value.geometry],
          [storageKey(updated), value.placements],
        ];
        if (cutLayoutKeys.size)
          entries.push([
            tableLayoutKey,
            [
              ...storedTablePlacements(tableLayoutKey).filter(({ key }) => !cutLayoutKeys.has(key)),
              ...value.cutLayout,
            ],
          ]);
        if (nextSeams !== customSeams) entries.push([seamKey, value.seams]);
        if (nextMarks !== patternMarks) entries.push([patternMarksKey(baseFixture), value.marks]);
        if (nextPieceEdits !== pieceEdits)
          entries.push([shirtPieceStorageKey(baseFixture), value.edits]);
        if (nextFasteners !== fasteners) entries.push([fastenersKey(baseFixture), value.fasteners]);
        if (nextPoms) entries.push([shirtPomsKey(baseFixture), value.poms]);
        if (rangeKey && value.sizeRange) {
          entries.push([rangeKey, value.sizeRange.saved]);
          for (const [name, data] of value.sizeRange.updates) entries.push([name, data]);
        }
        if (referenceChanged) entries.push([referenceKey, value.reference]);
        if (colorwaysChanged) entries.push([colorwaysStorageKey(fixture), value.colorways]);
        if (construction) {
          entries.push(
            [shirtDartsKey(identity), value.darts],
            [elasticKey(identity), value.elastic],
          );
        }
        const saved = entries.map(([name]) => [name, wsLocal.getItem(name)] as const);
        try {
          for (const [name, data] of entries) {
            if (data === undefined) wsLocal.removeItem(name);
            else wsLocal.setItem(name, JSON.stringify(data));
          }
        } catch (reason) {
          saved.forEach(([name, data]) => {
            if (data === null) wsLocal.removeItem(name);
            else wsLocal.setItem(name, data);
          });
          throw reason;
        }
        discardFitting();
        draft.clear();
        setPlacement(value.placements);
        setWorkspacePattern(value.geometry);
        if (nextSeams !== customSeams) setCustomSeams(value.seams);
        if (nextMarks !== patternMarks) setPatternMarks(value.marks);
        if (nextPieceEdits !== pieceEdits) setPieceEdits(value.edits);
        if (nextFasteners !== fasteners) setFasteners(value.fasteners);
        if (nextPoms) setPointsOfMeasure([...value.poms]);
        if (value.sizeRange) {
          setSizeRangeEdits(value.sizeRange.saved);
          setSizeRangeInitial(undefined);
          setSizeRangePanelRevision((version) => version + 1);
          setSizeRangePreview(undefined);
        }
        if (referenceChanged) setReferencePose(value.reference);
        if (colorwaysChanged) setColorways(value.colorways);
        if (construction) {
          setDarts(value.darts);
          setElasticOperations(value.elastic);
        }
      },
    );
  }

  function editOutlinePoint(
    pieceId: string,
    vertexId: string,
    operation: 'split' | 'delete',
    ratio = 0.5,
    throwOnError = false,
  ) {
    const current = workspacePattern.pieces.find(({ id }) => id === pieceId);
    const original = baseFixture.pieces.find((piece) => piece.pieceId === pieceId);
    if (!current || !original || (current.sewing && operation === 'delete')) return;
    try {
      if (
        baseFixture.authoredLayers?.some((link) => [link.sourceId, link.pieceId].includes(pieceId))
      )
        throw new Error('Detach the layer before inserting or deleting contour points.');
      if (
        operation === 'delete' &&
        (pieceEdits[pieceId]?.moves.some(
          (move) => move.vertexId === vertexId || move.endVertexId === vertexId || move.offsets?.some(o => o.vertexId === vertexId),
        ) ||
          patternMarks.some((mark) => mark.pieceId === pieceId && mark.edges?.includes(vertexId)))
      )
        throw new Error('Restore the point or remove its attached measurement before deleting it.');
      const changed = editWorkspaceOutline(
        current,
        vertexId,
        operation,
        original.sourceCenterMm,
        ratio,
      );
      const next = {
        ...workspacePattern,
        pieces: workspacePattern.pieces.map((piece) => (piece.id === pieceId ? changed : piece)),
      };
      const nextFixture = applyShirtCustomSeams(
        applyShirtPieceEdits(applyWorkspacePattern(sourceFixture, next), pieceEdits),
        customSeams,
      );
      patternMarks
        .filter(
          (mark) =>
            mark.pieceId === pieceId &&
            ['line', 'curve', 'polygon', 'rectangle', 'ellipse'].includes(mark.mode),
        )
        .forEach((mark) => assertInternalGeometry(nextFixture, mark));
      updateWorkspacePattern(next);
      setError(false);
      setMessage('');
    } catch (reason) {
      if (throwOnError) throw reason;
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function writeElastic(next: readonly Elastic[]) {
    const accepted = elasticSchema.parse(next);
    for (const operation of accepted) projectElastic(dartFixture, patternMarks, operation);
    const key = elasticKey(shirtWorkspaceIdentity(sourceFixture));
    recordChange(elasticOperations, accepted, (value) => {
      wsLocal.setItem(key, JSON.stringify(value));
      setElasticOperations(value);
      discardFitting();
    });
  }

  function checkedDarts(next: readonly ShirtDart[]) {
    const changes = [
      ...darts.filter((dart) => !next.includes(dart)),
      ...next.filter((dart) => !darts.includes(dart)),
    ];
    if (changes.some(({ pieceId }) => linkedPartner(workspacePattern.symmetryLinks ?? [], pieceId)))
      throw new Error('Unlink the mirrored pieces before changing a dart.');
    const parsed = shirtDartsSchema.safeParse(next);
    if (!parsed.success) throw new Error('Check the dart width and points.');
    return parsed.data;
  }

  function writeDarts(next: readonly ShirtDart[]) {
    const accepted = checkedDarts(next);
    applyShirtDarts(dartBaseFixture, accepted, true);
    const key = shirtDartsKey(shirtWorkspaceIdentity(sourceFixture));
    recordChange(darts, accepted, (value) => {
      wsLocal.setItem(key, JSON.stringify(value));
      setDarts(value);
      discardFitting();
    });
  }

  function getCurrentDarts(){return darts}
  function getCurrentContour(){return fixture}
  function prepareDartRotation(
    source: Extract<ShirtDart, { kind: 'edge' }>,
    destination: ShirtPoint | string,
    settings: DartRotationSettings,
    operationId: string,
    save = false,
    draft?:ContourContext & {current:ShirtFixture},
  ) {
    const {workspacePattern,baseFixture,customSeams,pieceEdits,patternMarks}=draft??contourContext();
    const darts=draft?.draftDarts??getCurrentDarts();
    const fixture=draft?.current??getCurrentContour();
    const dartBaseFixture=applyShirtFasteners(applyShirtDrawnMarks(applyShirtCustomSeams(applyShirtPieceEdits(baseFixture,pieceEdits),customSeams),patternMarks),fasteners);
    const dartPointDistance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
    const pieceId = source.pieceId;
    if (linkedPartner(workspacePattern.symmetryLinks ?? [], pieceId))
      throw new Error('Unlink the mirrored pieces before rotating a dart.');
    const piece = dartBaseFixture.pieces.find((value) => value.pieceId === pieceId);
    if (!piece || !darts.some(({ id }) => id === source.id))
      throw new Error('Choose an existing edge dart.');
    const tablePiece = dartBaseFixture.tableProjection.pieces.find(
      (value) => value.pieceId === pieceId,
    )!;
    const feature = shirtConstructionFeatures(baseFixture, pieceId);
    if (
      source.style === 'keep-edge' ||
      darts.some(
        (dart) => dart.pieceId === pieceId && dart.kind === 'edge' && dart.style === 'keep-edge',
      )
    )
      throw new Error(
        'Rotate darts on a piece with Take in darts. Remove the Keep edge dart first.',
      );
    const old = projectDart(dartBaseFixture, source);
    if (tablePiece.contours.some(({ role }) => role === 'hole'))
      throw new Error('Move the dart before adding a cut-out to this piece.');
    if (
      shirtStitchingContour(dartBaseFixture, pieceId) ||
      fixture.authoredAllowances?.has(pieceId) ||
      fixture.authoredFinishes?.has(pieceId) ||
      fixture.authoredInterfacings?.has(pieceId) ||
      feature?.seamAllowance
    )
      throw new Error(
        'This piece has a separate sewing outline, allowance or finish. Rotate a copy without those layers.',
      );
    if (
      (fixture.gradeContours.get(pieceId)?.size ?? 0) > 1 ||
      baseFixture.authoredLayers?.some(
        ({ sourceId, pieceId: layerId }) => sourceId === pieceId || layerId === pieceId,
      )
    )
      throw new Error('Rotate on the base-size pattern before grading or linking a layer.');
    if (
      pieceEdits[pieceId]?.moves.length ||
      artwork.images.has(pieceId) ||
      fasteners.some(({ a, b }) => [a.pieceId, b.pieceId].includes(pieceId)) ||
      fixture.layerGuides?.some(({ a, b }) => [a.pieceId, b.pieceId].includes(pieceId)) ||
      elasticOperations.some((operation) => operation.pieceId === pieceId)
    )
      throw new Error(
        'Remove contour edits, artwork or edge attachments before rotating this dart.',
      );
    const original = baseFixture.pieces.find((value) => value.pieceId === pieceId)!;
    const edit = pieceEdits[pieceId];
    if (
      edit &&
      (edit.widthMm !== original.cameraMm.maxX - original.cameraMm.minX ||
        edit.heightMm !== original.cameraMm.maxY - original.cameraMm.minY)
    )
      throw new Error('Reset the edited dimensions before rotating this dart.');

    const target =
      typeof destination === 'string' ? darts.find((dart) => dart.id === destination) : undefined;
    if (
      typeof destination === 'string' &&
      (target?.kind !== 'edge' || target.pieceId !== pieceId || target.id === source.id)
    )
      throw new Error('Choose another edge dart on this piece.');
    const existing = target && projectDart(dartBaseFixture, target);
    const oldFeet = [old.left[0]!, old.right[0]!] as const;
    const targetFeet = existing ? ([existing.left[0]!, existing.right[0]!] as const) : undefined;
    const sourceTip = old.guide[0]!;
    if (
      Math.abs(
        dartPointDistance(oldFeet[0], sourceTip) - dartPointDistance(oldFeet[1], sourceTip),
      ) > 0.1
    )
      throw new Error(
        'Rotate dart needs equal legs. Centre the dart point before transferring its intake.',
      );
    const targetTip = existing?.guide[0];
    const pivot =
      targetFeet && targetTip && dartPointDistance(sourceTip, targetTip) > 0.1
        ? intersectDartAxes(oldFeet, sourceTip, targetFeet, targetTip)
        : sourceTip;
    const result = rotateDartGeometry(
      piece,
      oldFeet,
      pivot,
      targetFeet ? { opening: targetFeet } : (destination as ShirtPoint),
      settings,
      operationId,
    );
    const cuts = [...oldFeet, ...(targetFeet ?? [destination as ShirtPoint])].map(
      (point) => [pivot, point] as const,
    );
    const crosses = (points: readonly ShirtPoint[]) =>
      points.some(result.inIntake) || spreadCrossesPath(cuts, points);
    const fold = shirtConstructionFeatures(dartBaseFixture, pieceId)?.fold;
    if (
      fold &&
      ([fold.a, fold.b].some((point) => dartPointDistance(point, result.map(point)) > 0.1) ||
        crosses([fold.a, fold.b]))
    )
      throw new Error('Keep the cut-on-fold edge on the fixed side.');
    for (const seam of dartBaseFixture.seams) {
      if (
        seamChains(seam)
          .flat()
          .some((part) => part.pieceId === pieceId && crosses(part.samples))
      )
        throw new Error(
          `The transfer crosses ${seam.name}. Choose a free edge or detach that seam first.`,
        );
    }
    const marks = patternMarks.filter((mark) => mark.pieceId === pieceId);
    if (
      marks.some(
        (mark) =>
          mark.mode !== 'cut-fold' &&
          mark.mode !== 'grainline' &&
          (mark.edges ||
            mark.stitchMm ||
            mark.reinforcement ||
            mark.placementKind ||
            crosses(markPath(fixture, mark))),
      ) ||
      patternMarks.some(
        ({ lacing }) => lacing && [lacing.a.pieceId, lacing.b.pieceId].includes(pieceId),
      )
    )
      throw new Error('Keep the transfer clear of attached construction marks.');
    if (
      feature?.notches.some(({ at, seg }) => crosses([at]) || crosses(seg)) ||
      feature?.drills.some(({ at }) => crosses([at])) ||
      feature?.pointMarks?.some(({ at }) => crosses([at])) ||
      feature?.textMarks?.some(({ at }) => crosses([at])) ||
      feature?.internal.some(({ pts, closed, authoredQuadratic, authoredTurnAllowance }) => {
        const grid = authoredQuadratic && authoredQuadraticGrid(authoredQuadratic);
        const path = (grid && sampleAuthoredQuadratic(grid)) || pts;
        return authoredTurnAllowance || crosses(closed && path.length ? [...path, path[0]!] : path);
      })
    )
      throw new Error('Keep the transfer clear of imported construction lines and notches.');
    const otherDarts =
      fixture.authoredDarts?.filter(
        ({ dart }) => dart.pieceId === pieceId && dart.id !== source.id && dart.id !== target?.id,
      ) ?? [];
    if (
      otherDarts.some(({ dart, left, right }) => {
        const intersects = (leg: readonly ShirtPoint[]) => {
          if (dart.kind !== 'edge' || dartPointDistance(leg.at(-1)!, pivot) > 1e-6)
            return crosses(leg);
          const beforeTip = leg.at(-2)!;
          const tip = leg.at(-1)!;
          const stopShort = Math.min(0.01, 0.1 / dartPointDistance(beforeTip, tip));
          return crosses([...leg.slice(0, -1), dartMix(tip, beforeTip, stopShort)]);
        };
        return intersects(left) || intersects(right);
      })
    )
      throw new Error('Keep the transfer clear of other dart legs.');
    const mapped =
      feature &&
      mapShirtPieceFeatures(feature, feature.pieceLabel, result.map, result.mapWithAnchor);
    const next = saveWorkspaceBoundaries(workspacePattern, [
      {
        pieceId,
        role: 'cut-boundary',
        points: result.outline,
        vertexIds: result.vertices.map(({ vertexId }) => vertexId),
        features: mapped && {
          ...mapped,
          grain: fitWorkspaceGrain(feature?.grain ?? null, result.outline),
        },
      },
    ]);
    const geometry = applyWorkspacePattern(sourceFixture, next);
    const rotated = geometry.pieces.find((value) => value.pieceId === pieceId)!;
    const nextEdits = edit
      ? {
          ...pieceEdits,
          [pieceId]: {
            ...edit,
            widthMm: rotated.cameraMm.maxX - rotated.cameraMm.minX,
            heightMm: rotated.cameraMm.maxY - rotated.cameraMm.minY,
          },
        }
      : pieceEdits;
    const nextBase = applyShirtPieceEdits(geometry, nextEdits);
    const nextSeams = rebaseSpreadSeams(dartBaseFixture, nextBase, customSeams, pieceId, {
      map: result.map,
      mapBoundaryEndpoint: result.mapWithAnchor,
    });
    const withSeams = applyShirtCustomSeams(nextBase, nextSeams);
    const remap = (point: ShirtPoint) =>
      toPieceFraction(rotated, result.map(fromPieceFraction(piece, point)));
    const movedMarks = marks.length
      ? patternMarks.map((mark) => {
          if (mark.pieceId !== pieceId || mark.mode === 'cut-fold') return mark;
          if (mark.mode === 'grainline')
            return {
              ...mark,
              points: mark.points.map((point) =>
                toPieceFraction(rotated, fromPieceFraction(piece, point)),
              ),
            };
          const points = mark.points.map(remap);
          const remapHandles = (vectors: PatternMark['tangentFractions'], sign: number) =>
            vectors?.map((tangent, index) => {
              if (!tangent) return null;
              const point = mark.points[index]!;
              const tip = fromPieceFraction(piece, {
                x: point.x + sign * tangent.x,
                y: point.y + sign * tangent.y,
              });
              const moved = toPieceFraction(
                rotated,
                result.mapWithAnchor(tip, fromPieceFraction(piece, point)),
              );
              return {
                x: sign * (moved.x - points[index]!.x),
                y: sign * (moved.y - points[index]!.y),
              };
            });
          return {
            ...mark,
            points,
            tangentFractions: remapHandles(mark.tangentFractions, 1),
            incomingTangentFractions: remapHandles(mark.incomingTangentFractions, -1),
          };
        })
      : patternMarks;
    const createTransferred = (
      prior: Extract<ShirtDart, { kind: 'edge' }>,
      id: string,
      mouth: RotatedDartOpening,
      tip: ShirtPoint,
    ): ShirtDart => ({
      ...prior,
      id,
      fixedMouth: true,
      style: 'take-in',
      mouth: 0.5,
      startId: mouth[0].vertexId,
      endId: mouth[1].vertexId,
      tip: toPieceFraction(rotated, tip),
      widthMm: dartPointDistance(mouth[0].pointMm, mouth[1].pointMm),
    });
    const newId = target?.id ?? (result.retained ? operationId : source.id);
    const transformed = createTransferred(
      target?.kind === 'edge' ? target : source,
      newId,
      result.opening,
      result.tip,
    );
    const retainedTip =
      result.retained && dartPointDistance(sourceTip, pivot) > 0.1
        ? (() => {
            const centre = dartMix(result.retained[0].pointMm, result.retained[1].pointMm, 0.5);
            return dartMix(
              centre,
              pivot,
              Math.min(1, old.lengthMm / dartPointDistance(centre, pivot)),
            );
          })()
        : pivot;
    const movedDarts = darts.flatMap((dart): ShirtDart[] => {
      if (dart.pieceId !== pieceId) return [dart];
      if (dart.id === source.id)
        return result.retained
          ? [createTransferred(source, source.id, result.retained, retainedTip)]
          : [];
      if (dart.id === target?.id) return [];
      if (dart.kind === 'fish-eye')
        return [{ ...dart, top: remap(dart.top), bottom: remap(dart.bottom) }];
      if (dart.fixedMouth) return [{ ...dart, tip: remap(dart.tip) }];
      const nearest = closestOnPolyline(
        result.map(authoredDartMouth(piece, dart)),
        result.outline,
        true,
      );
      return [
        { ...dart, ...dartEdge(rotated, nearest.seg, nearest.q, true), tip: remap(dart.tip) },
      ];
    });
    movedDarts.push(transformed);
    const accepted = shirtDartsSchema.parse(movedDarts);
    const withMarks = applyShirtDrawnMarks(withSeams, movedMarks);
    for (const mark of movedMarks.filter((value) => value.pieceId === pieceId)) {
      if (internalMarkModes.some((mode) => mode === mark.mode))
        assertInternalGeometry(withSeams, mark);
    }
    const prepared = applyShirtDarts(withMarks, accepted, true);
    assertSpreadSewing(dartBaseFixture, withSeams, pieceId, {
      map: result.map,
      mapBoundaryEndpoint: result.mapWithAnchor,
    });
    if (save) {
      updateWorkspacePattern(
        next,
        nextSeams,
        undefined,
        movedMarks,
        fasteners,
        nextEdits,
        undefined,
        { darts: accepted, elastic: [...elasticOperations] },
      );
      selectPiece(pieceId);
    }
    return {
      result,
      rotation:{updated:geometry,edited:nextBase,geometry:next,edits:nextEdits,marks:movedMarks,seams:nextSeams,darts:accepted},
      outline: prepared.authoredDartCuts?.get(pieceId) ?? result.outline,
      id: newId,
      darts:
        prepared.authoredDarts?.filter(
          ({ dart }) => dart.id === newId || (result.retained && dart.id === source.id),
        ) ?? [],
    };
  }

  function writeDraftSheets(next: DraftSheet[]) {
    const key = draftSheetsKey(shirtWorkspaceIdentity(sourceFixture));
    recordChange(draftSheets, next, (value) => {
      wsLocal.setItem(key, JSON.stringify(value));
      setDraftSheets(value);
    });
  }

  function draftMeasurements() {
    const entries = (selectedModel.model?.measurements ?? measurements).flatMap(
      ({ name, valueMm }) =>
        name && typeof valueMm === 'number' && valueMm > 0
          ? [[name.replace(/^BODY_MEASUREMENT_NAME_/, '').toLowerCase(), valueMm] as const]
          : [],
    );
    const values = Object.fromEntries(entries);
    if (!values.bust && values.chest) values.bust = values.chest;
    return values;
  }

  function traceDraftSheet(sheet: DraftSheet) {
    const outlines = traceDraftLoops(sheet);
    const pieces = outlines.map((outline, index): WorkspacePatternPiece => {
      assertPatternOutline(outline);
      const xs = outline.map(({ x }) => x);
      const ys = outline.map(({ y }) => y);
      const center = {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
      const length =
        Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 4;
      const radians = (sheet.grain * Math.PI) / 180;
      const x = Math.cos(radians) * length;
      const y = Math.sin(radians) * length;
      const name = outlines.length === 1 ? sheet.name : `${sheet.name} ${index + 1}`;
      return {
        id: `piece-${uuidv4()}`,
        name,
        outline,
        features: {
          pieceLabel: name,
          materialLabel: null,
          quantity: 1,
          fold: null,
          internal: [],
          notches: [],
          drills: [],
          grain: {
            kind: 'grain',
            origin: 'operator',
            ranges: [],
            confidence: 1,
            angleDeg: sheet.grain,
            a: { x: center.x - x, y: center.y - y },
            b: { x: center.x + x, y: center.y + y },
          },
        },
      };
    });
    appendCanvasPieces(pieces);
    selectCanvasTool();
  }

  function precisionLineMark(edit: Extract<PrecisionEdit, { kind: 'parallel' }>): PatternMark {
    const { piece } = edit.line.hit;
    return {
      id: 'preview-precision-offset',
      pieceId: piece.pieceId,
      mode: 'line',
      beginsOnEdge: true,
      points: edit.points.map((point) => toPieceFraction(piece, point)),
    };
  }

  function precisionMarkEdit(
    edit: Extract<PrecisionEdit, { kind: 'divide' | 'align' }>,
  ): PatternMark | undefined {
    const hit = edit.kind === 'divide' ? edit.line.hit : edit.selection[0]!.hit;
    if (!hit.mark) return;
    const points = [...hit.mark.points];
    if (edit.kind === 'align') {
      for (const [i, { index }] of edit.selection.entries())
        points[index] = toPieceFraction(hit.piece, edit.positions[i]!);
    } else if (edit.line.intervals) {
      return dividePrecisionMark(
        hit.mark,
        edit.divisions.map((point) => authoredPrecisionDivision(edit.line, point)),
      );
    } else {
      for (const { segment, at } of edit.divisions.slice().reverse())
        points.splice(edit.line.segments[segment]! + 1, 0, toPieceFraction(hit.piece, at));
    }
    return { ...hit.mark, points };
  }

  function precisionContourAlignment(edit: Extract<PrecisionEdit, { kind: 'align' }>) {
    const { hit } = edit.selection[0]!;
    const role = hit.boundary?.sourceRole ?? hit.boundary?.role;
    const piece = baseFixture.pieces.find(({ pieceId }) => pieceId === hit.piece.pieceId);
    if (!piece) throw new Error('The source pattern is unavailable.');
    if (role === 'sewing-boundary') {
      const source = editableBoundary(hit);
      const current = pieceEdits[piece.pieceId];
      const project = current ? mapShirtPiece(piece, current) : (point: ShirtPoint) => point;
      const points = [...source.points];
      for (const [i, { index }] of edit.selection.entries()) {
        const original = source.points[index];
        const at = original && sourcePatternPoint(original, edit.positions[i]!, project);
        if (!at)
          throw new Error(
            'The selected point could not be aligned through the current shape edits.',
          );
        points[index] = at;
      }
      assertPatternOutline(points, source.points);
      return {
        pieceId: piece.pieceId,
        workspace: withWorkspaceBoundary(workspacePattern, baseFixture, { ...source, points }),
      };
    }
    const baseRing = piece.contours[0].vertices;
    const currentRing = hit.piece.contours[0].vertices;
    if (baseRing.length !== currentRing.length)
      throw new Error('Choose a point on the source outline.');
    const current =
      pieceEdits[piece.pieceId] ??
      defaultPieceEdit(piece, patternToolLabels.get(piece.pieceId) ?? piece.pieceId);
    const targets = new Map<string, ShirtPoint>();
    const moves = [...current.moves];
    const moved = currentRing.map(({ pointMm }) => pointMm);
    for (const [i, { index }] of edit.selection.entries()) {
      const source = moved[index]!;
      const destination = edit.positions[i]!;
      const id = currentRing[index]!.vertexId;
      targets.set(id, destination);
      const dx = destination.x - source.x,
        dy = destination.y - source.y;
      if (Math.hypot(dx, dy) <= 1e-7) continue;
      const nearest = Math.min(
        ...moved.map((point, other) =>
          index === other ? Infinity : Math.hypot(point.x - source.x, point.y - source.y),
        ),
      );
      if (nearest <= 1e-7) throw new Error('Choose distinct points to align.');
      moves.push({ vertexId: id, dx, dy, radius: Math.min(1, nearest / 2), exactVertex: true });
      moved[index] = destination;
    }
    assertPatternOutline(
      moved,
      currentRing.map(({ pointMm }) => pointMm),
    );
    return { pieceId: piece.pieceId, edit: { ...current, moves }, targets };
  }

  function assertPreciseMark(current: ShirtFixture, mark: PatternMark) {
    if (mark.points.length > maximumPatternMarkPoints)
      throw new Error(
        'This line would exceed the project limit of 256 points. Choose a shorter section or fewer parts.',
      );
    const piece = current.pieces.find(({ pieceId }) => pieceId === mark.pieceId);
    const curved =
      mark.mode === 'line' &&
      (mark.tangentFractions?.some(Boolean) || mark.incomingTangentFractions?.some(Boolean));
    const path =
      curved && piece ? samplePrecisionMark(piece, mark).points : markPath(current, mark);
    assertInternalGeometry(current, mark, path);
  }

  function previewPrecisionFixture(
    edited: ShirtFixture,
    seams: readonly ShirtCustomSeam[],
    marks: readonly PatternMark[],
    pairs = fasteners,
    previewDarts = darts,
  ) {
    const drawn = applyShirtDrawnMarks(applyShirtCustomSeams(edited, seams), marks);
    const withDarts = applyShirtDarts(
      applyShirtFasteners(drawn, pairs),
      previewDarts,
      previewDarts !== darts,
    );
    return withFinishingCuts(applyShirtElastic(withDarts, marks, elasticOperations));
  }

  // Use the current UI writer on Undo without retaining an entire workbench
  // render and its fitting meshes for each contour revision.
  const recordContour = useValueHistory<{
    edits: typeof pieceEdits;
    marks?: typeof patternMarks;
    geometry?: WorkspacePatternGeometry;
    seams?: typeof customSeams;
    range?: RangeChange[];
    darts?: typeof darts;
    skipEdits?: boolean;
    write: ReturnType<typeof contourWriter>;
  }>(designHistory.record, (_, value) => {
    value.write(
      value.skipEdits ? undefined : value.edits,
      value.marks,
      value.geometry,
      value.seams,
      value.range,
      value.darts,
    );
    if (value.darts) setDarts(value.darts);
    if (value.range?.length) setSizeRangeSources((prev) => new Map(prev));
    if (value.geometry) setWorkspacePattern(value.geometry);
    if (value.seams) setCustomSeams(value.seams);
    setPieceEdits(value.edits);
    if (value.marks) setPatternMarks(value.marks);
    discardFitting();
    setError(false);
    setMessage('');
  });

  // Every preview starts from its parent snapshot. No history or storage writes
  // until the user accepts the complete set of contour and notch edits.
  function prepareContourMotion(
    id: string,
    edit: ShirtPieceEdit,
    { move, target }: Proposal,
    priorEdits: typeof pieceEdits,
    candidate: ShirtFixture,
    context: ContourContext,
  ) {
    const motion = materialMotion(candidate, id, move);
    const result = preparePieceEdit(
      id,
      appendContourMove(edit, motion),
      target,
      undefined,
      priorEdits,
      candidate,
      context,
    );
    if (motion.stitch) {
      const original = candidate.pieces.find((p) => p.pieceId === id)!;
      const updated = result.edited.pieces.find((p) => p.pieceId === id)!;
      const stations = stitchStations(candidate, original)!;
      const actual = stitchStations(result.edited, updated);
      const expected = motionPoints(stations, { ...motion, offsets: motion.stitch.offsets });
      if (
        !actual ||
        actual.length !== expected.length ||
        actual.some(
          (v, i) =>
            v.vertexId !== stations[i]!.vertexId ||
            Math.hypot(v.pointMm.x - expected[i]!.x, v.pointMm.y - expected[i]!.y) > 0.02,
        )
      )
        throw new Error('The stitch change conflicts with a seam lock or linked pattern.');
    }
    return result;
  }

  function contourPlan(
    edited: ShirtFixture,
    next: typeof pieceEdits,
    marks: typeof patternMarks,
    pieceId: string,
    repair?: Repair,
    write = contourWriter(shirtWorkspaceIdentity(baseFixture), wsLocal, [
      fastenersKey(baseFixture),
      skippedSeamIdsKey(sourceFixture),
      shirtPomsKey(baseFixture),
      sizeRangeKey(sourceFixture),
      shirtDartsKey(shirtWorkspaceIdentity(sourceFixture)),
      elasticKey(shirtWorkspaceIdentity(sourceFixture)),
    ]),
    context = contourContext(),
    draftDarts = darts,
    prior?: ShirtFixture,
  ): ContourPlan {
    if (repair) {
      const piece = edited.pieces.find((p) => p.pieceId === pieceId);
      const mark = marks.find(
        (m) => m.id === repair.id && m.mode === 'notch' && m.pieceId === pieceId,
      );
      const replacement = piece && notchNear(piece, repair.at);
      if (!mark || mark.notchDistance || !replacement)
        throw new Error('Review the notch pair in Walk.');
      marks = marks.map((m) => (m === mark ? { ...mark, ...replacement, id: mark.id } : m));
    }
    const { baseFixture: base, workspacePattern: geometry, customSeams: seams } = context;
    const source = { ...applyShirtCustomSeams(edited, seams), authoredFasteners: fasteners };
    if (prior) {
      const adjusted = rebaseInternal(prior, source, marks, draftDarts);
      const moved = new Set([
        pieceId,
        ...source.pieces
          .filter((p) => next[p.pieceId] !== context.pieceEdits[p.pieceId])
          .map((p) => p.pieceId),
      ]);
      marks = validateInternal(source, marks, adjusted.marks, false, moved);
      draftDarts = adjusted.darts;
    }
    const snapshot = { ...context, pieceEdits: next, patternMarks: marks };
    const candidate = previewPrecisionFixture(edited, seams, marks, fasteners, draftDarts);
    const effects =
      draftDarts === darts &&
      next === pieceEdits &&
      marks === patternMarks &&
      geometry === workspacePattern
        ? []
        : contourDependencies(fixture, candidate, pointsOfMeasure);
    const issue = effects.find((e) => e.blocked);
    if (issue)
      throw new Error(
        (candidate.pieceDisplayNames.get(issue.pieceId) ?? issue.pieceId) + ' · ' + issue.label,
      );
    const currentEdit = (id: string) => {
      const source = base.pieces.find((p) => p.pieceId === id);
      if (!source) throw new Error('The selected piece is no longer available.');
      return next[id] ?? defaultPieceEdit(source, candidate.pieceDisplayNames.get(id) ?? id);
    };
    const propose: NonNullable<ContourPlan['propose']> = (id, step) => {
      const result = prepareContourMotion(id, currentEdit(id), step, next, candidate, snapshot);
      return contourPlan(
        result.edited,
        result.next,
        marks,
        id,
        step.repair,
        write,
        snapshot,
        draftDarts,
        source,
      );
    };
    const operate: NonNullable<ContourPlan['operate']> = (id, op) => {
      const piece = candidate.pieces.find((p) => p.pieceId === id);
      if (!piece) throw new Error('Piece unavailable.');
      const edit = currentEdit(id);
      if (op.kind === 'extract') {
        const derived = extractPiece(candidate, id, op);
        const workspace = { ...geometry, pieces: [...geometry.pieces, derived] };
        const rebuilt = applyWorkspacePattern(sourceFixture, workspace);
        return contourPlan(applyShirtPieceEdits(rebuilt, next), next, marks, id, undefined, write,
          { ...snapshot, workspacePattern: workspace, baseFixture: rebuilt }, draftDarts, source);
      }
      if(op.kind==='dart'){
        if(shirtWorkspaceIdentity(baseFixture)!==shirtWorkspaceIdentity(sourceFixture))throw Error('Use the base size for dart transfer.');
        const dart=(draftDarts).find(d=>d.pieceId===id&&d.id===op.dartId);
        if(dart?.kind!=='edge')throw Error('Choose an edge dart.');
        const data=prepareDartRotation(dart,op.at,{fraction:op.fraction,fixed:op.fixed},op.seed,false,{...snapshot,draftDarts,current:candidate}).rotation;
        return contourPlan(data.edited,data.edits,data.marks,id,undefined,write,{...snapshot,baseFixture:data.updated,workspacePattern:data.geometry,customSeams:data.seams},data.darts);
      }
      if (op.kind === 'notch' || op.kind === 'remove-notch') {
        let updated: typeof marks;
        if (op.kind === 'notch') {
          const mark = notchNear(piece, op.at);
          if (!mark || marks.some((m) => m.id === op.id))
            throw new Error('Choose a new position on the cutting line.');
          updated = [...marks, { ...mark, id: op.id }];
        } else {
          if (!marks.some((m) => m.id === op.id && m.pieceId === id && m.mode === 'notch'))
            throw new Error('Only drawn notches can be removed.');
          if (
            JSON.stringify([
              seams,
              marks.filter((m) => m.id !== op.id),
              fasteners,
              pointsOfMeasure,
              draftDarts,
              elasticOperations,
            ]).includes(JSON.stringify(op.id))
          )
            throw new Error('Unlink the notch first.');
          updated = marks.filter((m) => m.id !== op.id);
        }
        return contourPlan(edited, next, updated, id, undefined, write, snapshot, draftDarts);
      }
      if (op.kind === 'allowance') {
        if (candidate.authoredFinishes?.has(id) || candidate.authoredDartCuts?.has(id))
          throw new Error('Restore the edge finish or dart cut before changing the allowance.');
        const allowanceProfile = op.profile && allowanceProfileSchema.parse(op.profile);
        const result = preparePieceEdit(
          id,
          { ...edit, allowanceProfile },
          undefined,
          undefined,
          next,
          candidate,
          snapshot,
        );
        return contourPlan(
          result.edited,
          result.next,
          marks,
          id,
          undefined,
          write,
          snapshot,
          draftDarts,
          source,
        );
      }
      if (op.kind === 'reshape') {
        const ring = (op.sewing ? stitchPiece(candidate, piece) : piece)?.contours[0].vertices;
        if (!ring) throw new Error('Stitch line unavailable.');
        const { targets, extra } = shapeStations(ring, op);
        if (!extra.length && !op.nodes) {
          const offsets = ring.flatMap(({ vertexId, pointMm }) => {
            const p = targets.get(vertexId);
            return p ? [{ vertexId, dx: p.x - pointMm.x, dy: p.y - pointMm.y }] : [];
          });
          if (!offsets.length) throw new Error('Pick a longer edge.');
          return propose(id, { move: contourMove(offsets) });
        }
      }
      const result =
        op.kind === 'delete'
          ? deleteInsertedPoint(piece, edit, op.key, snapshot, candidate)
          : changeContourStations(
              piece,
              edit,
              (op.sewing ? stitchPiece(candidate, piece) : piece)?.contours[0].vertices.findIndex(
                (v) => v.vertexId === op.start,
              ) ?? -1,
              op,
              op.sewing,
              op.seed,
              snapshot,
              candidate,
            );
      return contourPlan(
        result.edited,
        result.nextPieceEdits,
        marks,
        id,
        undefined,
        write,
        {
          ...snapshot,
          baseFixture: result.updated,
          workspacePattern: result.next,
          customSeams: result.nextSeams,
        },
        draftDarts,
        source,
      );
    };
    return {
      construction: requestConstruction,
      internal: {
        source,
        marks,
        darts: draftDarts,
        update: (patch) => {
          const proposed = replayInternal({ source, marks, darts: draftDarts }, patch);
          const accepted = patch.darts ? checkedDarts(patch.darts) : draftDarts;
          return contourPlan(edited, next, proposed, pieceId, undefined, write, snapshot, accepted);
        },
      },
      candidate,
      edits: next,
      propose,
      operate,
      base,
      geometry,
      effects,
      version: write.stamp,
      rules: workspacePattern.contourRules,
      poms: pointsOfMeasure,
      adjust: (step) =>
        'repair' in step
          ? contourPlan(edited, next, marks, step.pieceId, step.repair, write, snapshot, draftDarts)
          : propose(step.pieceId, step),
      apply: (options) => {
        const rules = options?.rules ?? workspacePattern.contourRules;
        assertRules(candidate, rules, pointsOfMeasure);
        const updated = options?.geometry ?? geometry;
        const committed =
          rules === workspacePattern.contourRules ? updated : { ...updated, contourRules: rules };
        const range = options?.range;
        const reverse = range?.map(reverseGrade);
        const includeMarks = marks !== patternMarks;
        const structure = committed !== workspacePattern;
        const links = seams !== customSeams;
        recordContour(
          shirtPieceStorageKey(baseFixture),
          {
            edits: pieceEdits,
            skipEdits: next === pieceEdits,
            marks: includeMarks ? patternMarks : undefined,
            geometry: structure ? workspacePattern : undefined,
            seams: links ? customSeams : undefined,
            range: reverse,
            darts: draftDarts === darts ? undefined : darts,
            write,
          },
          {
            edits: next,
            skipEdits: next === pieceEdits,
            marks: includeMarks ? marks : undefined,
            geometry: structure ? committed : undefined,
            seams: links ? seams : undefined,
            range,
            darts: draftDarts === darts ? undefined : draftDarts,
            write,
          },
        );
      },
    };
  }

  function preparePrecision(edit: PrecisionEdit) {
    if (running || importing) throw new Error('Wait for the current operation to finish.');
    const hit = edit.kind === 'align' ? edit.selection[0]!.hit : edit.line.hit;
    const pieceId = hit.piece.pieceId;
    if (hit.mark?.pointBindings?.length)
      throw new Error('Unlink the internal shape before editing its line here.');
    if (edit.kind !== 'parallel' && hit.boundary?.readOnly)
      throw new Error('Choose the source boundary to edit its points.');

    const pointShiftMm =
      edit.kind === 'align'
        ? Math.max(
            ...edit.selection.map(({ at }, i) => {
              const target = edit.positions[i]!;
              return Math.hypot(target.x - at.x, target.y - at.y);
            }),
          )
        : undefined;
    const mark =
      edit.kind === 'parallel'
        ? { ...precisionLineMark(edit), id: uuidv4() }
        : precisionMarkEdit(edit);
    if (mark) {
      assertPreciseMark(fixture, mark);
      const marks =
        edit.kind === 'parallel'
          ? [...patternMarks, mark]
          : patternMarks.map((item) => (item.id === mark.id ? mark : item));
      const edited = applyShirtPieceEdits(baseFixture, pieceEdits);
      const candidate = previewPrecisionFixture(edited, customSeams, marks);
      const piece = candidate.pieces.find(({ pieceId }) => pieceId === mark.pieceId)!;
      const line = {
        before:
          edit.kind === 'parallel'
            ? edit.line.points
            : samplePrecisionMark(hit.piece, hit.mark!).points,
        after: samplePrecisionMark(piece, mark).points,
      };
      return {
        kind: 'mark' as const,
        pieceId,
        marks,
        markId: mark.id,
        preview: comparePrecisionEdit(fixture, candidate, pieceId, {
          line,
          pointShiftMm,
          pieceLabels: patternToolLabels,
        }),
      };
    }

    if (edit.kind === 'align') {
      const sewingDimensions =
        (hit.boundary?.sourceRole ?? hit.boundary?.role) === 'sewing-boundary';
      const options = { pointShiftMm, sewingDimensions, pieceLabels: patternToolLabels };
      const alignment = precisionContourAlignment(edit);
      if (alignment.edit) {
        const planned = preparePieceEdit(pieceId, alignment.edit, undefined, alignment.targets);
        if (!planned.stableMarks) {
          const candidate = previewPrecisionFixture(planned.edited, customSeams, patternMarks);
          return {
            kind: 'piece' as const,
            pieceId,
            edits: planned.next,
            preview: comparePrecisionEdit(fixture, candidate, pieceId, options),
          };
        }
        const plan = prepareWorkspaceGeometry(
          workspacePattern,
          customSeams,
          fasteners,
          planned.next,
        );
        const candidate = previewPrecisionFixture(plan.edited, plan.nextSeams, planned.stableMarks);
        return {
          kind: 'workspace' as const,
          pieceId,
          plan,
          marks: planned.stableMarks,
          preview: comparePrecisionEdit(fixture, candidate, pieceId, options),
        };
      }
      const plan = prepareWorkspaceGeometry(alignment.workspace!);
      const candidate = previewPrecisionFixture(plan.edited, plan.nextSeams, patternMarks);
      return {
        kind: 'workspace' as const,
        pieceId,
        plan,
        marks: patternMarks,
        preview: comparePrecisionEdit(fixture, candidate, pieceId, options),
      };
    }

    if (edit.kind !== 'divide') throw new Error('Choose a line to offset.');
    if (
      baseFixture.authoredLayers?.some(
        ({ sourceId, pieceId: layerId }) => sourceId === pieceId || layerId === pieceId,
      )
    )
      throw new Error('Detach the layer before inserting contour points.');
    const { segments } = edit.line;
    const source = editableBoundary(hit);
    const insertions = edit.divisions.map(({ segment, ratio, at }) => ({
      index: segments[segment]!,
      ratio,
      at,
    }));
    const points = [...source.points];
    const vertexIds = [...source.vertexIds];
    const base = baseFixture.pieces.find(({ pieceId }) => pieceId === source.pieceId);
    const current = pieceEdits[source.pieceId];
    const project = base && current ? mapShirtPiece(base, current) : (point: ShirtPoint) => point;
    for (const { index, ratio, at } of insertions.sort(
      (a, b) => b.index - a.index || b.ratio - a.ratio,
    )) {
      const a = source.points[index],
        b = source.points[(index + 1) % source.points.length];
      if (!a || !b) throw new Error('Choose the source pattern line.');
      const point = { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
      const displayed = project(point);
      if (Math.hypot(displayed.x - at.x, displayed.y - at.y) > 0.02)
        throw new Error('One of the division points would leave the reshaped line.');
      points.splice(index + 1, 0, point);
      vertexIds.splice(index + 1, 0, source.pieceId + ':point:' + uuidv4());
    }
    const plan = prepareWorkspaceGeometry(
      withWorkspaceBoundary(workspacePattern, baseFixture, { ...source, points, vertexIds }),
    );
    const candidate = previewPrecisionFixture(plan.edited, plan.nextSeams, patternMarks);
    const ring = candidate.tableProjection.pieces
      .find((piece) => piece.pieceId === pieceId)
      ?.contours.find(({ role }) => role === source.role)?.vertices;
    if (!ring) throw new Error('The divided outline could not be rebuilt.');
    const byId = new Map(ring.map(({ vertexId, pointMm }) => [vertexId, pointMm]));
    const indexById = new Map(vertexIds.map((id, index) => [id, index]));
    const after: ShirtPoint[] = [];
    for (const segment of segments) {
      const start = indexById.get(source.vertexIds[segment]!);
      const end = indexById.get(source.vertexIds[(segment + 1) % source.vertexIds.length]!);
      if (start === undefined || end === undefined)
        throw new Error('The divided edge could not be found.');
      for (let index = start; index !== end; index = (index + 1) % vertexIds.length) {
        const point = byId.get(vertexIds[index]!);
        if (!point) throw new Error('A division point could not be found.');
        after.push(point);
      }
    }
    const lastId = source.vertexIds[(segments.at(-1)! + 1) % source.vertexIds.length]!;
    const last = byId.get(lastId);
    if (!last) throw new Error('The end of the divided edge could not be found.');
    after.push(last);
    const line: PrecisionComparison = { before: edit.line.points, after };
    return {
      kind: 'workspace' as const,
      pieceId,
      plan,
      marks: patternMarks,
      preview: comparePrecisionEdit(fixture, candidate, pieceId, {
        line,
        pointShiftMm,
        pieceLabels: patternToolLabels,
      }),
    };
  }

  function applyPrecision(plan: ReturnType<typeof preparePrecision>) {
    if (running || importing) throw new Error('Wait for the current operation to finish.');
    if (plan.kind === 'mark') {
      writePatternMarks(plan.marks);
    } else if (plan.kind === 'workspace') {
      commitWorkspacePattern(plan.plan, plan.marks);
    } else {
      commitPieceEdits(plan.edits);
    }
    selectPiece(plan.pieceId);
    if (plan.kind === 'mark') setSelectedMarkId(plan.markId);
  }

  function insertCanvasPoint(hit: AddedPointHit, ratio: number) {
    const { piece, mark, index, boundary } = hit;
    if (mark?.pointBindings?.length)
      throw new Error('Unlink the internal shape before inserting a point.');
    if (boundary?.readOnly)
      throw new Error('This outline is generated. Add a point to the source pattern line.');
    const sourceRole = boundary?.sourceRole ?? boundary?.role;
    const savedBoundary = workspacePattern.boundaryEdits?.some(
      ({ pieceId, role }) => pieceId === piece.pieceId && role === sourceRole,
    );
    if (sourceRole === 'sewing-boundary' || savedBoundary) {
      const source = editableBoundary(hit);
      const points = [...source.points];
      const vertexIds = [...source.vertexIds];
      const a = points[index]!;
      const b = points[(index + 1) % points.length]!;
      points.splice(index + 1, 0, { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio });
      vertexIds.splice(index + 1, 0, source.pieceId + ':point:' + uuidv4());
      updateWorkspacePattern(
        withWorkspaceBoundary(workspacePattern, baseFixture, { ...source, points, vertexIds }),
      );
      selectPiece(piece.pieceId);
      return;
    }
    const pieceId = piece.pieceId;
    if (mark) {
      const points = [...mark.points];
      points.splice(index + 1, 0, toPieceFraction(piece, pointOnAddPointSpan(hit, ratio)));
      const replacement = { ...mark, points };
      assertInternalGeometry(fixture, replacement);
      writePatternMarks(patternMarks.map((item) => (item.id === mark.id ? replacement : item)));
    } else {
      const ring = piece.contours[0].vertices;
      const startId = ring[index]!.vertexId;
      if (
        baseFixture.authoredLayers?.some(
          ({ sourceId, pieceId: layerId }) => sourceId === pieceId || layerId === pieceId,
        )
      )
        throw new Error('Detach the layer before inserting contour points.');
      if (workspacePattern.pieces.some(({ id }) => id === pieceId)) {
        editOutlinePoint(pieceId, startId, 'split', ratio, true);
      } else {
        const insertions = workspacePattern.outlineInsertions ?? [];
        if (insertions.length >= 1024)
          throw new Error('This project has reached its limit of inserted DXF points.');
        const endId = ring[(index + 1) % ring.length]!.vertexId;
        updateWorkspacePattern({
          ...workspacePattern,
          outlineInsertions: [
            ...insertions,
            { pieceId, id: `${pieceId}:point:${uuidv4()}`, startId, endId, ratio },
          ],
        });
      }
    }
    selectPiece(pieceId);
  }

  function editableBoundary(hit: AddedPointHit): WorkspaceBoundaryEdit {
    const pieceId = hit.piece.pieceId;
    const role = hit.boundary?.sourceRole ?? hit.boundary?.role ?? 'cut-boundary';
    const contour = baseFixture.tableProjection.pieces
      .find((piece) => piece.pieceId === pieceId)
      ?.contours.find((contour) => contour.role === role);
    if (!contour) throw new Error('Choose an editable pattern line.');
    return {
      pieceId,
      role,
      points: contour.vertices.map(({ pointMm }) => pointMm),
      vertexIds: contour.vertices.map(({ vertexId }) => vertexId),
    };
  }

  function addLineFromPoint(hit: AddedPointHit, end: ShirtPoint, kind: 'guide' | 'pattern') {
    const { piece } = hit;
    const mark: PatternMark = {
      id: uuidv4(),
      pieceId: piece.pieceId,
      mode: 'line',
      points: [toPieceFraction(piece, pointOnAddPointSpan(hit)), toPieceFraction(piece, end)],
      guideline: kind === 'guide' ? true : undefined,
      beginsOnEdge: true,
    };
    assertInternalGeometry(fixture, mark);
    writePatternMarks([...patternMarks, mark]);
    selectPiece(piece.pieceId);
  }

  function prepareCurveTruing(seam: ShirtFixture['seams'][number], settings: TrueCurveDraft) {
    if (running || importing) throw new Error('Wait for the current operation to finish.');
    const reach = Number(settings.reach);
    if (settings.applied) return { preview: inspectTrueCurve(fixture, seam, settings.end, reach) };
    const truing = planTrueCurve(fixture, seam, settings.end, settings.tangent, reach);
    if (truing.gapDegrees < trueCurveAngleTolerance)
      return { preview: inspectTrueCurve(fixture, seam, settings.end, reach) };
    let next = workspacePattern;
    for (const { pieceId, role, stations } of truing.sides) {
      if (!stations) continue;
      const source = baseFixture.pieces.find((piece) => piece.pieceId === pieceId);
      const boundary = baseFixture.tableProjection.pieces
        .find((piece) => piece.pieceId === pieceId)
        ?.contours.find((contour) => contour.role === role);
      const displayed = fixture.tableProjection.pieces
        .find((piece) => piece.pieceId === pieceId)
        ?.contours.find((contour) => contour.role === role);
      if (
        !source ||
        !boundary ||
        !displayed ||
        boundary.vertices.length !== displayed.vertices.length
      )
        throw new Error('Choose a seam end with matching source contour stations.');
      if (
        baseFixture.authoredLayers?.some(
          ({ sourceId, pieceId: layerId }) => pieceId === sourceId || pieceId === layerId,
        )
      )
        throw new Error('Detach the layer before changing this contour.');
      const edit = pieceEdits[pieceId];
      const project = edit ? mapShirtPiece(source, edit) : (point: ShirtPoint) => point;
      const points: ShirtPoint[] = [];
      const vertexIds: string[] = [];
      for (const station of stations) {
        const original =
          station.sourceIndex === undefined ? undefined : boundary.vertices[station.sourceIndex];
        if (original && displayed.vertices[station.sourceIndex!]?.vertexId !== original.vertexId)
          throw new Error('Choose a seam end whose source points are still in order.');
        const unchanged = original && sameCutPoint(station.sourcePoint, station.point);
        const point = unchanged
          ? original.pointMm
          : sourcePatternPoint(original?.pointMm ?? station.sourcePoint, station.point, project);
        if (!point) throw new Error('The blend does not map back to the source outline.');
        points.push(point);
        vertexIds.push(original?.vertexId ?? pieceId + ':true:' + uuidv4());
      }
      next = withWorkspaceBoundary(next, baseFixture, { pieceId, role, points, vertexIds });
    }
    const plan = prepareWorkspaceGeometry(next);
    const candidate = previewPrecisionFixture(plan.edited, plan.nextSeams, patternMarks);
    for (const { pieceId } of truing.sides) {
      patternMarks
        .filter(
          (mark) =>
            mark.pieceId === pieceId && internalMarkModes.some((mode) => mode === mark.mode),
        )
        .forEach((mark) => assertPreciseMark(candidate, mark));
    }
    const updated = candidate.seams.find(({ id }) => id === seam.id);
    if (!updated) throw new Error('The selected seam could not be preserved.');
    const checked = inspectTrueCurve(candidate, updated, settings.end, reach);
    if (checked.lengths.some((length, index) => Math.abs(length - truing.lengths[index]!) > 0.1))
      throw new Error('This blend would change the stitching seam. Choose a shorter blend.');
    if (checked.gapDegrees >= truing.gapDegrees || checked.gapDegrees > 1)
      throw new Error(
        'This blend does not form a common tangent on the stitched outlines. Change the length or tangent.',
      );
    const sides = truing.sides.map((side, index) => {
      const realized = checked.sides[index]!;
      return {
        ...side,
        after: realized.after,
        alignedAfter: realized.alignedAfter,
        alignedTangentAfter: realized.alignedTangentAfter,
        tangent: realized.tangent,
      };
    });
    const impact = comparePrecisionEdit(fixture, candidate, seam.sideA.pieceId).seams;
    const relatedSeams = impact.filter(({ id }) => id !== seam.id);
    return { plan, preview: { ...truing, sides, relatedSeams, afterDegrees: checked.gapDegrees } };
  }

  function replaceCanvasCurve({ start, end, curves, bend }: CurveReplacement) {
    const piece = start.piece;
    const pieceId = piece.pieceId;
    if (start.mark) {
      if (start.mark.pointBindings?.length)
        throw new Error('Unlink the internal shape before reshaping its curve.');
      const curve = curves[0]!;
      const points = [...start.mark.points];
      const samples = Array.from({ length: 19 }, (_, i) =>
        toPieceFraction(
          piece,
          sampleWorkspaceCubic(curve.a, curve.b, curve.c, curve.d, (i + 1) / 20),
        ),
      );
      points.splice(start.index + 1, 0, ...samples);
      const updated = { ...start.mark, points };
      assertInternalGeometry(fixture, updated);
      writePatternMarks(patternMarks.map((mark) => (mark.id === updated.id ? updated : mark)));
      setSelectedMarkId(updated.id);
    } else {
      const drafted = workspacePattern.pieces.find(({ id }) => id === pieceId);
      const original = baseFixture.pieces.find((item) => item.pieceId === pieceId);
      if (!original || start.boundary?.readOnly)
        throw new Error('Choose the source pattern line to reshape it.');
      if (
        baseFixture.authoredLayers?.some(
          ({ sourceId, pieceId: layerId }) => sourceId === pieceId || layerId === pieceId,
        )
      )
        throw new Error('Detach this layer before replacing the outline.');
      const edit = pieceEdits[pieceId];
      if (edit?.moves.length)
        throw new Error('Restore the contour point edits before replacing its curve.');
      const source = original.cameraMm;
      const center = original.sourceCenterMm;
      const unscale = ({ x, y }: ShirtPoint) =>
        edit
          ? {
              x: center.x + ((x - center.x) * (source.maxX - source.minX)) / edit.widthMm,
              y: center.y + ((y - center.y) * (source.maxY - source.minY)) / edit.heightMm,
            }
          : { x, y };
      if (
        !drafted ||
        workspacePattern.boundaryEdits?.some(
          (edit) => edit.pieceId === pieceId && edit.role === 'cut-boundary',
        ) ||
        (start.boundary?.sourceRole ?? start.boundary?.role) === 'sewing-boundary'
      ) {
        const boundary = editableBoundary(start);
        const replacement = curves.map(({ a, b, c, d }) => ({
          a: unscale(a),
          b: unscale(b),
          c: unscale(c),
          d: unscale(d),
        }));
        const changed = replaceWorkspaceArc(
          {
            id: pieceId,
            name: pieceId,
            outline: boundary.points,
            outlineVertexIds: boundary.vertexIds,
          },
          start.index + start.ratio,
          end.index + end.ratio,
          replacement,
          center,
          true,
        );
        const next = withWorkspaceBoundary(workspacePattern, baseFixture, {
          ...boundary,
          points: [...changed.outline],
          vertexIds: [...changed.outlineVertexIds!],
        });
        const updated = applyShirtPieceEdits(
          applyWorkspacePattern(sourceFixture, next),
          pieceEdits,
        );
        patternMarks
          .filter(
            (mark) =>
              mark.pieceId === pieceId && internalMarkModes.some((mode) => mode === mark.mode),
          )
          .forEach((mark) => assertInternalGeometry(updated, mark));
        updateWorkspacePattern(next);
        selectPiece(pieceId);
        return;
      }
      const existing =
        bend &&
        drafted.outlineCurves?.findIndex(({ startId, endId }) => {
          const ids = drafted.outlineVertexIds!;
          const count = ids.length;
          const i = ids.indexOf(startId);
          return (start.index - i + count) % count < (ids.indexOf(endId) - i + count) % count;
        });
      let changed: WorkspacePatternPiece;
      if (existing !== undefined && existing >= 0) {
        if (!bend?.to) {
          selectPiece(pieceId);
          return;
        }
        const { startId, endId, startControl, endControl } = drafted.outlineCurves![existing]!;
        const ids = drafted.outlineVertexIds!;
        const i = ids.indexOf(startId);
        const j = ids.indexOf(endId);
        const count = ids.length;
        const fraction =
          (((start.index - i + count) % count) + bend.ratio) / ((j - i + count) % count);
        const t = Math.max(0.08, Math.min(0.92, fraction));
        const source = sampleWorkspaceCubic(
          drafted.outline[i]!,
          startControl,
          endControl,
          drafted.outline[j]!,
          t,
        );
        const target = unscale(bend.to);
        const weight = 3 * t * (1 - t);
        const dx = (target.x - source.x) / weight;
        const dy = (target.y - source.y) / weight;
        changed = editWorkspaceCurve(
          editWorkspaceCurve(
            drafted,
            existing,
            'startControl',
            { x: startControl.x + dx, y: startControl.y + dy },
            center,
          ),
          existing,
          'endControl',
          { x: endControl.x + dx, y: endControl.y + dy },
          center,
        );
      } else {
        const replacement = curves.map(({ a, b, c, d }) => ({
          a: unscale(a),
          b: unscale(b),
          c: unscale(c),
          d: unscale(d),
        }));
        changed = replaceWorkspaceArc(
          drafted,
          start.index + start.ratio,
          end.index + end.ratio,
          replacement,
          center,
        );
      }
      const remaining = new Set(changed.outlineVertexIds);
      if (
        patternMarks.some(
          (mark) => mark.pieceId === pieceId && mark.edges?.some((id) => !remaining.has(id)),
        )
      )
        throw new Error('A mark is attached to the part of the outline that would be replaced.');
      const next = {
        ...workspacePattern,
        pieces: workspacePattern.pieces.map((item) => (item.id === pieceId ? changed : item)),
      };
      const updated = applyShirtPieceEdits(applyWorkspacePattern(sourceFixture, next), pieceEdits);
      patternMarks
        .filter(
          (mark) =>
            mark.pieceId === pieceId && internalMarkModes.some((mode) => mode === mark.mode),
        )
        .forEach((mark) => assertInternalGeometry(updated, mark));
      updateWorkspacePattern(next);
    }
    selectPiece(pieceId);
  }
  function validateFullness(
    pieceId: string,
    mode: FullnessMode,
    slashes: FullnessResult['slashes'],
  ) {
    if (linkedPartner(workspacePattern.symmetryLinks ?? [], pieceId))
      throw new Error('Unlink the mirrored pieces before opening this outline.');
    const tablePiece = fixture.tableProjection.pieces.find((piece) => piece.pieceId === pieceId);
    if (!tablePiece) throw new Error('Choose a pattern piece.');
    const spreading = mode === 'spread';
    if (fixture.allowanceProfiles?.has(pieceId))
      throw new Error('Restore the original allowance before opening this piece.');
    const attachedMarks = patternMarks.filter((mark) => mark.pieceId === pieceId);
    const attachedDarts = darts.filter((dart) => dart.pieceId === pieceId);
    if (
      (!spreading && (attachedMarks.length || attachedDarts.length)) ||
      elasticOperations.some((operation) => operation.pieceId === pieceId)
    )
      throw new Error('Remove the attached marks, darts or elastic from this piece first.');
    const markCanTravel = (mark: PatternMark) =>
      mark.mode === 'cut-fold' ||
      (!mark.edges &&
        !mark.stitchMm &&
        !mark.reinforcement &&
        !mark.placementKind &&
        ['line', 'curve', 'polygon', 'grainline', 'drill'].includes(mark.mode));
    if (
      attachedMarks.some((mark) => !markCanTravel(mark)) ||
      fasteners.some(({ a, b }) => [a.pieceId, b.pieceId].includes(pieceId)) ||
      fixture.layerGuides?.some(({ a, b }) => [a.pieceId, b.pieceId].includes(pieceId)) ||
      patternMarks.some(
        ({ lacing }) => lacing && [lacing.a.pieceId, lacing.b.pieceId].includes(pieceId),
      )
    )
      throw new Error('Remove edge attachments from this piece before spreading.');
    if (
      attachedDarts.some(
        (dart) => dart.kind === 'edge' && (dart.style === 'keep-edge' || dart.blend),
      )
    )
      throw new Error(
        'This piece has a shaped dart cut. Turn off blending or remove the Keep edge dart before spreading.',
      );
    if (
      (!spreading && fixture.authoredAllowances?.has(pieceId)) ||
      fixture.authoredFinishes?.has(pieceId) ||
      fixture.authoredInterfacings?.has(pieceId) ||
      artwork.images.has(pieceId)
    )
      throw new Error('Remove the generated finish or artwork before opening this piece.');
    const authoredAllowance = fixture.authoredAllowances?.has(pieceId);
    if (authoredAllowance && tablePiece.contours.some(({ role }) => role === 'sewing-boundary'))
      throw new Error(
        'Remove the generated allowance to keep this imported sewing outline editable.',
      );
    const hit = (path: readonly ShirtPoint[]) => spreadCrossesPath(slashes, path);
    if (
      attachedMarks.some(
        (mark) =>
          mark.mode !== 'grainline' && mark.mode !== 'cut-fold' && hit(markPath(fixture, mark)),
      )
    )
      throw new Error('Keep each slash clear of the construction marks.');
    const projectedDarts =
      fixture.authoredDarts?.filter(({ dart }) => dart.pieceId === pieceId) ?? [];
    if (
      projectedDarts.length !== attachedDarts.length ||
      projectedDarts.some(({ left, right }) => hit(left) || hit(right))
    )
      throw new Error('Keep each slash clear of the dart legs.');
    if (tablePiece.contours.some(({ role }) => role === 'hole'))
      throw new Error('Choose a pattern piece without cut-outs for slash and spread.');
    if (
      baseFixture.authoredLayers?.some(
        ({ sourceId, pieceId: layerId }) => sourceId === pieceId || layerId === pieceId,
      )
    )
      throw new Error('Detach the layer before changing its outline.');
    const edit = pieceEdits[pieceId];
    const basePiece = baseFixture.pieces.find((piece) => piece.pieceId === pieceId)!;
    if (
      (edit &&
        (edit.moves.length ||
          edit.widthMm !== basePiece.cameraMm.maxX - basePiece.cameraMm.minX ||
          edit.heightMm !== basePiece.cameraMm.maxY - basePiece.cameraMm.minY)) ||
      (fixture.gradeContours.get(pieceId)?.size ?? 0) > 1
    )
      throw new Error('Spread this piece before applying contour edits or grading.');
    const feature = shirtConstructionFeatures(spreading ? baseFixture : fixture, pieceId);
    if (spreading && feature?.internal.some(({ authoredTurnAllowance }) => authoredTurnAllowance))
      throw new Error(
        'This piece has an imported turn allowance. Apply the spread before adding the turn.',
      );
    if (
      spreading &&
      feature?.internal.some(({ pts, closed, authoredQuadratic }) => {
        const grid = authoredQuadratic && authoredQuadraticGrid(authoredQuadratic);
        const path = (grid && sampleAuthoredQuadratic(grid)) || pts;
        return hit(closed && path.length ? [...path, path[0]!] : path);
      })
    )
      throw new Error('Keep each slash clear of the existing internal lines.');
    if (spreading && feature?.notches.some(({ seg, at }) => hit(seg) || hit([at])))
      throw new Error('Keep each slash clear of the imported notches.');
    return { tablePiece, attachedMarks, attachedDarts, edit, feature };
  }

  function applyFullness(pieceId: string, result: FullnessResult, spec: FullnessSpec) {
    const { tablePiece, attachedMarks, attachedDarts, edit, feature } = validateFullness(
      pieceId,
      spec.kind,
      result.slashes,
    );
    const original = fixture.pieces.find((piece) => piece.pieceId === pieceId)!;
    const spreading = spec.kind === 'spread';
    function buildBoundary(role: WorkspaceBoundaryEdit['role'], outline: readonly ShirtPoint[]) {
      const source = tablePiece!.contours.find((contour) => contour.role === role)!;
      const vertices = source.vertices.map(({ vertexId, pointMm }) => ({
        vertexId,
        at: result.map(pointMm),
      }));
      const points = [...outline];
      const vertexIds = points.map(
        (point) =>
          vertices.find(({ at }) => sameCutPoint(point, at))?.vertexId ??
          `${pieceId}:spread:${uuidv4()}`,
      );
      const origin = vertexIds.indexOf(source.vertices[0]!.vertexId);
      if (origin > 0) {
        points.push(...points.splice(0, origin));
        vertexIds.push(...vertexIds.splice(0, origin));
      }
      return { pieceId, role, points, vertexIds };
    }
    const cut = buildBoundary('cut-boundary', result.outline);
    const sewnContour = tablePiece.contours.find(({ role }) => role === 'sewing-boundary');
    const sewing = sewnContour && buildBoundary('sewing-boundary', result.sewing ?? result.outline);
    const mapped =
      feature &&
      mapShirtPieceFeatures(
        feature,
        feature.pieceLabel,
        result.map,
        spreading ? result.mapWithAnchor : undefined,
      );
    const origin = { origin: 'operator' as const, ranges: [], confidence: 1 };
    const lines = result.additions.flatMap(({ from, to, returnFrom, returnTo }) => {
      if (spec.kind === 'gather') {
        return [
          [
            { x: (from.x + returnFrom.x) / 2, y: (from.y + returnFrom.y) / 2 },
            { x: (to.x + returnTo.x) / 2, y: (to.y + returnTo.y) / 2 },
          ],
        ];
      }
      if (spec.kind === 'spread') return [];
      const middle = (start: ShirtPoint, end: ShirtPoint, amount: number) => ({
        x: start.x + (end.x - start.x) * amount,
        y: start.y + (end.y - start.y) * amount,
      });
      const positions =
        spec.pleatStyle === 'box' || spec.pleatStyle === 'inverted'
          ? [0, 0.25, 0.5, 0.75, 1]
          : [0, 0.5, 1];
      return positions.map((amount) => [
        middle(from, returnFrom, amount),
        middle(to, returnTo, amount),
      ]);
    });
    const next = saveWorkspaceBoundaries(workspacePattern, [
      {
        ...cut,
        features: mapped && {
          ...mapped,
          grain: fitWorkspaceGrain(spreading ? feature?.grain ?? null : mapped.grain, cut.points),
          internal: [
            ...mapped.internal,
            ...lines.map((pts) => ({
              ...origin,
              kind: 'internal' as const,
              pts,
              closed: false,
              label: spec.kind === 'pleat' ? 'pleat:' + spec.pleatStyle : spec.kind,
            })),
          ],
        },
      },
      ...(sewing ? [sewing] : []),
    ]);
    const revisedEdits = edit
      ? {
          ...pieceEdits,
          [pieceId]: {
            ...edit,
            widthMm:
              Math.max(...cut.points.map(({ x }) => x)) - Math.min(...cut.points.map(({ x }) => x)),
            heightMm:
              Math.max(...cut.points.map(({ y }) => y)) - Math.min(...cut.points.map(({ y }) => y)),
          },
        }
      : pieceEdits;
    const proposedGeometry = applyShirtPieceEdits(
      applyWorkspacePattern(sourceFixture, next),
      revisedEdits,
    );
    const proposedSeams = spreading
      ? rebaseSpreadSeams(fixture, proposedGeometry, customSeams, pieceId, result)
      : customSeams;
    const updatedFixture = applyShirtCustomSeams(proposedGeometry, proposedSeams);
    if (spreading) assertSpreadSewing(fixture, updatedFixture, pieceId, result);
    const operations = new Map(proposedSeams.map((operation) => [operation.id, operation]));
    if (spec.kind !== 'spread')
      for (const seam of fixture.seams) {
        if (
          !seamChains(seam)
            .flat()
            .some((side) => side.pieceId === pieceId)
        )
          continue;
        const updated = updatedFixture.seams.find(({ id }) => id === seam.id);
        if (!updated) continue;
        const before = shirtSeamDisplayLengths(fixture, seam);
        const after = shirtSeamDisplayLengths(updatedFixture, updated);
        if (
          after[0] <= 0 ||
          !after.some((length, index) => Math.abs(length - before[index]!) > 0.1)
        )
          continue;
        const operation = operations.get(seam.id) ?? {
          id: seam.id,
          name: seam.name,
          direction: seam.direction,
          stitchOn: seam.stitchOn,
          finish: seam.finish,
          zipper: seam.zipper,
          pressFlat: seam.pressFlat,
          allowancePress: seam.allowancePress,
          sectionEase: seam.sectionEase,
          a: seamSpanFromSide(seam.sideA),
          b: seamSpanFromSide(seam.sideB),
          preserveBaseGeometry: true as const,
        };
        operations.set(seam.id, {
          ...operation,
          plannedRatio: after[1] / after[0],
          equalLength: undefined,
        });
      }
    const nextSeams =
      operations.size !== customSeams.length ||
      customSeams.some((operation) => operations.get(operation.id) !== operation)
        ? [...operations.values()]
        : customSeams;
    const expanded = updatedFixture.pieces.find((piece) => piece.pieceId === pieceId)!;
    const remap = (point: ShirtPoint) =>
      toPieceFraction(expanded, result.map(fromPieceFraction(original, point)));
    const movedMarks = attachedMarks.length
      ? patternMarks.map((mark) => {
          if (mark.pieceId !== pieceId || mark.mode === 'cut-fold') return mark;
          if (mark.mode === 'grainline')
            return {
              ...mark,
              points: mark.points.map((point) =>
                toPieceFraction(expanded, fromPieceFraction(original, point)),
              ),
            };
          const points = mark.points.map(remap);
          const remapHandles = (vectors: PatternMark['tangentFractions'], sign: number) =>
            vectors?.map((tangent, i) => {
              if (!tangent) return null;
              const point = mark.points[i]!;
              const anchor = fromPieceFraction(original, point);
              const tip = fromPieceFraction(original, {
                x: point.x + sign * tangent.x,
                y: point.y + sign * tangent.y,
              });
              const moved = toPieceFraction(expanded, result.mapWithAnchor(tip, anchor));
              return { x: sign * (moved.x - points[i]!.x), y: sign * (moved.y - points[i]!.y) };
            });
          return {
            ...mark,
            points,
            tangentFractions: remapHandles(mark.tangentFractions, 1),
            incomingTangentFractions: remapHandles(mark.incomingTangentFractions, -1),
          };
        })
      : patternMarks;
    const movedDarts = attachedDarts.length
      ? darts.map((dart): ShirtDart => {
          if (dart.pieceId !== pieceId) return dart;
          if (dart.kind === 'fish-eye')
            return { ...dart, top: remap(dart.top), bottom: remap(dart.bottom) };
          if (dart.fixedMouth) return { ...dart, tip: remap(dart.tip) };
          const mouth = result.map(authoredDartMouth(original, dart));
          const outline = expanded.contours[0].vertices.map(({ pointMm }) => pointMm);
          const nearest = closestOnPolyline(mouth, outline, true);
          return {
            ...dart,
            ...dartEdge(expanded, nearest.seg, nearest.q, true),
            tip: remap(dart.tip),
          };
        })
      : undefined;
    movedMarks
      .filter(
        (mark) => mark.pieceId === pieceId && internalMarkModes.some((mode) => mode === mark.mode),
      )
      .forEach((mark) => assertInternalGeometry(updatedFixture, mark));
    if (movedDarts)
      applyShirtDarts(applyShirtDrawnMarks(updatedFixture, movedMarks), movedDarts, true);
    updateWorkspacePattern(
      next,
      nextSeams,
      undefined,
      movedMarks,
      fasteners,
      revisedEdits,
      undefined,
      movedDarts ? { darts: movedDarts, elastic: [...elasticOperations] } : undefined,
    );
    selectPiece(pieceId);
  }

  function cutGuidesFor(pieceId: string): CutGuide[] {
    const marks = patternMarks.flatMap((mark) =>
      mark.pieceId === pieceId && !mark.stitchMm && (mark.mode === 'line' || mark.mode === 'curve')
        ? [{ pieceId, markId: mark.id, points: markPath(fixture, mark) }]
        : [],
    );
    const native =
      shirtConstructionFeatures(fixture, pieceId)?.internal.flatMap((line, internalIndex) => {
        if (
          line.closed ||
          line.authoredTurnAllowance ||
          line.pts.length < 2 ||
          (line.label &&
            line.label !== 'draft-cad:internal-line' &&
            line.label !== 'draft-cad:internal-curve')
        )
          return [];
        const authored = marks.find(
          ({ points }) =>
            points.length === line.pts.length &&
            points.every((point, index) => sameCutPoint(point, line.pts[index]!)),
        );
        return [{ pieceId, internalIndex, markId: authored?.markId, points: line.pts }];
      }) ?? [];
    const consumed = new Set(native.map(({ markId }) => markId));
    return [
      ...native,
      ...marks.filter(({ markId, points }) => !consumed.has(markId) && points.length >= 2),
    ];
  }

  function cutBlocker(pieceId: string, guide?: CutGuide) {
    if ((fixture.gradeContours.get(pieceId)?.size ?? 0) > 1)
      return 'Cutting requires a single-size piece. Use a copy made before grading.';
    if (
      fixture.tableProjection.pieces
        .find((piece) => piece.pieceId === pieceId)
        ?.contours.some(({ role }) => role === 'hole')
    )
      return 'Choose a piece without internal cut-outs.';
    if (
      fixture.layerGuides?.some(({ a, b }) => [a.pieceId, b.pieceId].includes(pieceId)) ||
      fixture.authoredLayers?.some(
        (layer) => layer.sourceId === pieceId || layer.pieceId === pieceId,
      )
    )
      return 'Detach the linked layers before cutting this piece.';
    if (
      patternMarks.some(
        (mark) => mark.pieceId === pieceId && mark.mode !== 'cut-fold' && mark.id !== guide?.markId,
      ) ||
      darts.some((dart) => dart.pieceId === pieceId) ||
      elasticOperations.some((operation) => operation.pieceId === pieceId)
    )
      return 'Remove the attached marks, darts or elastic from this piece before cutting.';
    if (
      fasteners.some(({ a, b }) => [a.pieceId, b.pieceId].includes(pieceId)) ||
      patternMarks.some(
        ({ lacing }) => lacing && [lacing.a.pieceId, lacing.b.pieceId].includes(pieceId),
      ) ||
      fixture.seams.some(
        (seam) =>
          seam.zipper &&
          seamChains(seam)
            .flat()
            .some((part) => part.pieceId === pieceId),
      )
    )
      return 'Remove the fasteners, lacing or zipper from this piece before cutting.';
    if (canonicalPlacketMarks(fixture, pieceId).length)
      return 'This template placket has built-in fasteners that would lose their pairing.';
    const treatments = [
      ...(fixture.allowanceProfiles?.has(pieceId) ? ['the edited seam allowance'] : []),
      ...(fixture.authoredFinishes?.has(pieceId) ? ['the edge finish'] : []),
      ...(fixture.authoredInterfacings?.has(pieceId) ? ['Fusing'] : []),
    ];
    if (treatments.length)
      return `Remove ${new Intl.ListFormat('en').format(treatments)} before cutting this piece.`;
    if (artwork.images.has(pieceId)) return 'Remove the artwork from this piece before cutting.';
  }

  function cutPiece(
    pieceId: string,
    path: readonly ShirtPoint[],
    mode: CutMode = 'cut',
    guide?: CutGuide,
  ) {
    if (linkedPartner(workspacePattern.symmetryLinks ?? [], pieceId))
      throw new Error('Unlink the mirrored pieces before cutting one of them.');
    const original = fixture.pieces.find((piece) => piece.pieceId === pieceId);
    if (!original) throw new Error('Choose a cutting line on a pattern piece.');
    const blocker = cutBlocker(pieceId, guide);
    if (blocker) throw new Error(blocker);
    const piece = shirtPatternWriteJob(fixture, source).pieces.find(
      ({ identity }) => identity === pieceId,
    );
    const size = piece?.sizes[0];
    if (!piece || !size) throw new Error('Choose a cutting line on a pattern piece.');
    if (
      piece.sizes.length > 1 ||
      (fixture.gradeContours.get(pieceId)?.size ?? 0) > 1 ||
      size.cutLoops?.length
    )
      throw new Error('Choose a single-size piece without internal cut-outs.');
    const allowanceMm = fixture.authoredAllowances?.get(pieceId);
    const logicalCut = allowanceMm
      ? original.contours[0].vertices.map(({ pointMm }) => pointMm)
      : size.cut;
    const cut = preparePanelCut({ ...size, cut: logicalCut }, path, guide?.internalIndex);
    const originalFeatures = shirtConstructionFeatures(fixture, pieceId);
    const parts = cut.parts.map((part, index) => {
      const replacement = workspaceCutPiece(
        `${piece.displayName} ${index + 1}`,
        { ...part, grain: fitWorkspaceGrain(size.grain, part.cut) },
        piece.piecesPerGarment,
      );
      return {
        ...replacement,
        sourceCenterMm: original.sourceCenterMm,
        unverifiedStitchContour: shirtHasUnverifiedStitchContour(fixture, pieceId) || undefined,
        features: replacement.features && {
          ...replacement.features,
          grainDirected: originalFeatures?.grainDirected,
          materialLabel: originalFeatures?.materialLabel ?? null,
        },
      };
    });
    const children = parts.map(({ id }) => id);
    const next = {
      ...workspacePattern,
      removed: [...new Set([...workspacePattern.removed, pieceId])],
      pieces: [...workspacePattern.pieces.filter(({ id }) => id !== pieceId), ...parts],
      boundaryEdits: workspacePattern.boundaryEdits?.filter((edit) => edit.pieceId !== pieceId),
      outlineInsertions: workspacePattern.outlineInsertions?.filter(
        (edit) => edit.pieceId !== pieceId,
      ),
    };
    const nextSeams = transferCutSeams(
      fixture,
      pieceId,
      parts,
      cut.ends,
      customSeams,
      cut.stitchArms,
    );
    if (mode !== 'cut-only') {
      const [a, b] = parts.map((part) => spanAlongCut(part, cut.stitchPath));
      nextSeams.push({
        id: 'cut-' + uuidv4(),
        name:
          mode === 'shoulder'
            ? 'Shoulder princess seam'
            : mode === 'armhole'
              ? 'Armhole princess seam'
              : 'Cut seam',
        direction: 'same',
        stitchOn: allowanceMm ? 'sewing' : 'cut',
        a: a!,
        b: b!,
      });
    }
    const marks = patternMarks.filter(
      (mark) => mark.pieceId !== pieceId || (mark.id !== guide?.markId && mark.mode !== 'cut-fold'),
    );
    const slot = fixture.patternSlots?.get(pieceId);
    const edited: Record<string, ShirtPieceEdit> = { ...pieceEdits };
    delete edited[pieceId];
    if (slot || allowanceMm) {
      const projected = applyWorkspacePattern(sourceFixture, next);
      for (const part of parts) {
        const child = projected.pieces.find(({ pieceId }) => pieceId === part.id)!;
        edited[part.id] = { ...defaultPieceEdit(child, part.name), patternSlot: slot, allowanceMm };
      }
    }
    updateWorkspacePattern(next, nextSeams, { pieceId, children }, marks, fasteners, edited);
    const transferred = fixture.seams.filter((seam) =>
      seamChains(seam)
        .flat()
        .some((side) => side.pieceId === pieceId),
    ).length;
    return {
      name: piece.displayName,
      transferred,
      manualPlacement: Boolean(referencePose?.some((part) => part.pieceId === pieceId)),
    };
  }

  function symmetryLayers(pieceId: string) {
    return (baseFixture.authoredLayers ?? []).filter(
      ({ sourceId, pieceId: layerId }) => sourceId === pieceId || layerId === pieceId,
    );
  }

  function symmetryBlocker(pieceId: string) {
    if (symmetryLayers(pieceId).length) return 'Detach the layer before linking this pattern.';
    if (
      shirtConstructionFeatures(fixture, pieceId)?.fold ||
      fixture.tableProjection.pieces
        .find((piece) => piece.pieceId === pieceId)
        ?.contours.some(({ role }) => role === 'hole')
    )
      return 'A piece with a fold or cut-out needs independent editing.';
    if (
      darts.some((dart) => dart.pieceId === pieceId) ||
      elasticOperations.some((operation) => operation.pieceId === pieceId)
    )
      return 'Remove this piece’s darts or elastic before linking its outline.';
  }

  function symmetryAction(pieceId: string, sewing: boolean, existingId?: string) {
    try {
      const active = workspacePattern.symmetryLinks ?? [];
      const current = linkedPartner(active, pieceId);
      if (current) {
        updateWorkspacePattern({
          ...workspacePattern,
          symmetryLinks: active.map((item) => (item === current.link ? { ...item, sewing } : item)),
        });
      } else {
        const blocker =
          symmetryBlocker(pieceId) ?? (existingId ? symmetryBlocker(existingId) : undefined);
        if (blocker) throw new Error(blocker);
        const source = baseFixture.pieces.find((piece) => piece.pieceId === pieceId)!;
        const label = fixture.pieceDisplayNames.get(pieceId) ?? pieceId;
        if (existingId) {
          const other = baseFixture.pieces.find((piece) => piece.pieceId === existingId);
          const editedSource = fixture.pieces.find((piece) => piece.pieceId === pieceId);
          const editedOther = fixture.pieces.find((piece) => piece.pieceId === existingId);
          if (
            !other ||
            !editedSource ||
            !editedOther ||
            linkedPartner(active, existingId) ||
            !symmetryCompatible(baseFixture, pieceId, existingId) ||
            !symmetryCompatible(fixture, pieceId, existingId)
          )
            throw new Error('Choose a matching mirrored outline.');
          updateWorkspacePattern({
            ...workspacePattern,
            symmetryLinks: [...active, { a: pieceId, b: existingId, sewing }],
          });
        } else {
          const mirrored = copyWorkspacePatternPiece(
            baseFixture,
            pieceId,
            label.slice(0, 72) + ' mirror',
            'x',
          );
          const { maxX, minY, maxY } = source.cameraMm;
          const neighbors = fixture.pieces.filter(
            (part) => part.cameraMm.maxY > minY && part.cameraMm.minY < maxY,
          );
          const reflectedLeft = Math.min(...mirrored.outline.map(({ x }) => x));
          const offset =
            Math.max(maxX, ...neighbors.map((part) => part.cameraMm.maxX)) - reflectedLeft + 30;
          const move = ({ x, y }: ShirtPoint) => ({ x: x + offset, y });
          const gradePoints = baseFixture.gradeContours.get(pieceId);
          const grades =
            gradePoints &&
            Object.fromEntries(
              [...gradePoints]
                .filter(([size]) => size !== fixture.projection.sizeToken)
                .map(([size, points]) => [
                  size,
                  [...points]
                    .reverse()
                    .map(({ x, y }) => move({ x: 2 * source.sourceCenterMm.x - x, y })),
                ]),
            );
          const piece = {
            ...mirrored,
            outline: mirrored.outline.map(move),
            sewing: mirrored.sewing?.map(move),
            features:
              mirrored.features && mapShirtPieceFeatures(mirrored.features, mirrored.name, move),
            sourceCenterMm: move(source.sourceCenterMm),
            grades,
          };
          const next = {
            ...workspacePattern,
            pieces: [...workspacePattern.pieces, piece],
            symmetryLinks: [...active, { a: pieceId, b: piece.id, sewing }],
          };
          const projected = applyWorkspacePattern(sourceFixture, next);
          const target = projected.pieces.find(({ pieceId }) => pieceId === piece.id)!;
          const edits = {
            ...pieceEdits,
            [piece.id]: {
              ...defaultPieceEdit(target, piece.name),
              patternSlot: fixture.patternSlots?.get(pieceId),
            },
          };
          const linked = syncSymmetryEdits(
            projected,
            next.symmetryLinks,
            pieceEdits,
            edits,
            pieceId,
          );
          updateWorkspacePattern(next, customSeams, undefined, patternMarks, fasteners, linked);
        }
      }
      setSymmetryFeedback({
        pieceId,
        text: current
          ? sewing
            ? 'Linked sewing on'
            : 'Linked sewing off'
          : 'Mirrored patterns linked',
      });
      if (!current) focusSymmetrySummary();
    } catch (reason) {
      setSymmetryFeedback({
        pieceId,
        text: reason instanceof Error ? reason.message : String(reason),
        error: true,
      });
    }
  }

  function unlinkSymmetry(pieceId: string) {
    try {
      updateWorkspacePattern({
        ...workspacePattern,
        symmetryLinks: workspacePattern.symmetryLinks?.filter(
          ({ a, b }) => a !== pieceId && b !== pieceId,
        ),
      });
      setSymmetryFeedback({
        pieceId,
        text: 'Patterns unlinked. Both outlines and existing seams are kept.',
      });
      focusSymmetrySummary();
    } catch (reason) {
      setSymmetryFeedback({
        pieceId,
        text: reason instanceof Error ? reason.message : String(reason),
        error: true,
      });
    }
  }

  function focusSymmetrySummary() {
    requestAnimationFrame(() => symmetrySummary.current?.focus({ preventScroll: true }));
  }

  function copyPiece(pieceId: string, label: string, axis?: 'x' | 'y') {
    try {
      const suffix = axis ? `mirror ${axis.toUpperCase()}` : 'copy';
      const piece = copyWorkspacePatternPiece(fixture, pieceId, `${label} ${suffix}`, axis);
      const slot = fixture.patternSlots?.get(pieceId);
      addRelatedPiece(piece, slot);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function addRelatedPiece(piece: WorkspacePatternPiece, slot?: ShirtPieceEdit['patternSlot']) {
    const next = { ...workspacePattern, pieces: [...workspacePattern.pieces, piece] };
    const generated =
      slot &&
      applyWorkspacePattern(sourceFixture, next).pieces.find(({ pieceId }) => pieceId === piece.id);
    updateWorkspacePattern(
      next,
      customSeams,
      undefined,
      patternMarks,
      fasteners,
      generated
        ? {
            ...pieceEdits,
            [piece.id]: { ...defaultPieceEdit(generated, piece.name), patternSlot: slot },
          }
        : pieceEdits,
    );
  }

  function cloneLayer(pieceId: string, side: 'over' | 'under', lining = false) {
    try {
      const sourceId =
        baseFixture.authoredLayers?.find((layer) => layer.pieceId === pieceId)?.sourceId ?? pieceId;
      const label = fixture.pieceDisplayNames.get(sourceId) ?? sourceId;
      const piece = copyWorkspacePatternLayer(
        baseFixture,
        sourceId,
        lining ? label + ' · lining' : label + ' · layer ' + side,
        side,
      );
      const layers = workspacePattern.pieces.filter(
        (entry) => entry.layer?.sourceId === sourceId && entry.layer.side === side,
      );
      if (layers.length) throw new Error('This side already has a linked layer.');
      addRelatedPiece(piece, lining ? PURPOSE.lining : fixture.patternSlots?.get(sourceId));
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function detachLayer(pieceId: string) {
    try {
      const layer = workspacePattern.pieces.find(({ id }) => id === pieceId);
      if (!layer?.layer) return false;
      const visible = fixture.pieces.find((piece) => piece.pieceId === pieceId)!;
      const copy = copyWorkspacePatternPiece(fixture, pieceId, layer.name);
      updateWorkspacePattern({
        ...workspacePattern,
        pieces: workspacePattern.pieces.map((entry) =>
          entry.id === pieceId
            ? {
                ...copy,
                id: pieceId,
                sourceCenterMm: visible.sourceCenterMm,
                outlineVertexIds: visible.contours[0].vertices.map(({ vertexId }) => vertexId),
              }
            : entry,
        ),
      });
      setError(false);
      setMessage('');
      return true;
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }

  function pieceDeleteReason(pieceId: string) {
    if (linkedPartner(workspacePattern.symmetryLinks ?? [], pieceId))
      return 'Unlink the mirrored piece before deleting it.';
    if (!draftProject && fixture.pieces.length <= 1)
      return 'Keep at least one piece in an imported pattern.';
    if (artwork.images.has(pieceId)) return 'Remove this piece’s artwork first.';
    if (referencePose?.some((part) => part.pieceId === pieceId))
      return 'Detach this piece from the fitting reference first.';
    return undefined;
  }
  const focusedSymmetry =
    focusedPiece && linkedPartner(workspacePattern.symmetryLinks ?? [], focusedPiece.pieceId);
  const symmetryCandidates =
    !focusedSymmetry && focusedPiece && !symmetryBlocker(focusedPiece.pieceId)
      ? (() => {
          const raw = baseFixture.pieces.find(({ pieceId }) => pieceId === focusedPiece.pieceId);
          return raw
            ? baseFixture.pieces.flatMap((part) => {
                if (
                  part.pieceId === focusedPiece.pieceId ||
                  linkedPartner(workspacePattern.symmetryLinks ?? [], part.pieceId) ||
                  symmetryBlocker(part.pieceId) ||
                  !symmetryCompatible(baseFixture, raw.pieceId, part.pieceId) ||
                  !symmetryCompatible(fixture, raw.pieceId, part.pieceId)
                )
                  return [];
                return [
                  {
                    id: part.pieceId,
                    name: fixture.pieceDisplayNames.get(part.pieceId) ?? part.pieceId,
                  },
                ];
              })
            : [];
        })()
      : [];
  const canDeletePiece = (pieceId: string) => !pieceDeleteReason(pieceId);

  // The dialog and the command use the same filtered data, including links
  // whose other endpoint belongs to a different piece.
  function planPieceDeletion(pieceId: string) {
    const { [pieceId]: _deletedEdit, ...edits } = pieceEdits;
    const geometry = {
      ...workspacePattern,
      removed: [...new Set([...workspacePattern.removed, pieceId])],
      pieces: workspacePattern.pieces
        .filter(({ id }) => id !== pieceId)
        .map((piece) =>
          piece.layer?.sourceId === pieceId ? { ...piece, layer: undefined } : piece,
        ),
      boundaryEdits: workspacePattern.boundaryEdits?.filter((edit) => edit.pieceId !== pieceId),
      outlineInsertions: workspacePattern.outlineInsertions?.filter((edit) => edit.pieceId !== pieceId),
      layerGuides: workspacePattern.layerGuides?.filter(
        ({ a, b }) => a.pieceId !== pieceId && b.pieceId !== pieceId,
      ),
    };
    const seams = customSeams.filter(({ a, aTail, b, bTail }) =>
      [a, ...(aTail ?? []), b, ...(bTail ?? [])].every((side) => side.pieceId !== pieceId),
    );
    const marks = patternMarks.filter(
      ({ pieceId: owner, lacing }) =>
        owner !== pieceId && lacing?.a.pieceId !== pieceId && lacing?.b.pieceId !== pieceId,
    );
    const closures = fasteners.filter(({ a, b }) => a.pieceId !== pieceId && b.pieceId !== pieceId);
    const construction = {
      darts: darts.filter((dart) => dart.pieceId !== pieceId),
      elastic: elasticOperations.filter((operation) => operation.pieceId !== pieceId),
    };
    const removed = [
      ['Seam connections', fixture.seams.filter((seam) =>
        seamChains(seam).flat().some((side) => side.pieceId === pieceId),
      ).length],
      ['Layer guides', (workspacePattern.layerGuides?.length ?? 0) - (geometry.layerGuides?.length ?? 0)],
      ['Layer links', symmetryLayers(pieceId).length],
      ['Marks and lacing', patternMarks.length - marks.length],
      ['Fasteners', fasteners.length - closures.length],
      ['Darts', darts.length - construction.darts.length],
      ['Elastic operations', elasticOperations.length - construction.elastic.length],
    ] as const;
    const checkAnchors = callouts.some(({ anchor }) => anchor?.pieceId === pieceId) ||
      pointsOfMeasure.some(({ parts, pin, spatial, torsoSection }) =>
        pin?.pieceId === pieceId ||
        parts.some(({ a, b }) => a.pieceId === pieceId || b.pieceId === pieceId) ||
        spatial?.from.pieceId === pieceId || spatial?.to.pieceId === pieceId ||
        torsoSection?.paths.some((path) => path.pieceId === pieceId),
      );
    return {
      pieceId, geometry, seams, marks, closures, edits, construction, checkAnchors,
      name: patternToolLabels.get(pieceId) ?? pieceId,
      removed: removed.filter(([, count]) => count > 0),
    };
  }
  const pendingDeletion = piecePendingDelete ? planPieceDeletion(piecePendingDelete) : undefined;
  const cancelPieceDeletion = useRef<HTMLButtonElement>(null);

  function deletePiece(plan: ReturnType<typeof planPieceDeletion>) {
    if (!canDeletePiece(plan.pieceId)) return;
    try {
      updateWorkspacePattern(
        plan.geometry, plan.seams, undefined, plan.marks, plan.closures, plan.edits,
        undefined, plan.construction,
      );
      setSelectedMarkId(undefined);
      setSelectedFastenerId(undefined);
      clearSeamFocus();
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function fittedTorsoSection(hit: MeasurementSurfaceAcceptedClothPointV1) {
    const model = body?.project();
    if (!acceptedCloth?.isCurrent() || !model) return;
    const visible = new Set(
      fixture.pieces
        .filter(({ pieceId }) => !hiddenPieceIds.has(pieceId))
        .map(({ pieceId }) => pieceId),
    );
    return capturePomTorsoSection(acceptedCloth, hit, model, visible, fixture.projection.sizeToken);
  }

  function finishSurfaceMeasure() {
    setMeasuringSurface(false);
    setSurfaceDraftPointPreview(undefined);
    setTorsoDraft(undefined);
    setFirstSurfacePoint(undefined);
    setSurfaceAnchors(undefined);
    setSurfaceName('');
    setSurfaceError('');
  }

  function beginSurfacePom() {
    if (measuringSurface) {
      finishSurfaceMeasure();
      return;
    }
    if (!acceptedCloth?.isCurrent() || !surfaceChart || running) return;
    selectCanvasTool();
    setFitMapKind(undefined);
    setFitMapPoint(undefined);
    if (viewMode === 'desktop-only' || document.documentElement.clientWidth < 640)
      setViewMode('mannequin-only');
    setTechPackTab('measurements');
    setTechPackOpen(true);
    setTechPackExpanded(false);
    setSurfaceMethod('distance');
    setMeasuringSurface(true);
  }

  function saveSurfacePom() {
    if (surfaceMethod === 'torso' && torsoDraft && surfaceName.trim()) {
      try {
        saveCanvasPom({ name: surfaceName.trim(), parts: [], torsoSection: torsoDraft.section });
        finishSurfaceMeasure();
      } catch (reason) {
        setSurfaceError(reason instanceof Error ? reason.message : String(reason));
      }
      return;
    }
    if (!surfaceAnchors || !surfaceName.trim() || !surfaceDraft) return;
    const [from, to] = surfaceAnchors;
    const name = surfaceName.trim();
    try {
      if (surfaceMethod === 'distance') {
        const capturedMm = surfaceDraft.reading?.mm;
        if (capturedMm === undefined) return;
        saveCanvasPom({
          name,
          parts: [],
          spatial: {
            from,
            to,
            size: fixture.projection.sizeToken,
            capturedMm,
          },
        });
      } else {
        if (!surfaceDraft.part) return;
        saveCanvasPom({ name, parts: [surfaceDraft.part] });
      }
      finishSurfaceMeasure();
    } catch (reason) {
      setSurfaceError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function writeSurfaceMeasurements(next: readonly ShirtSurfaceMeasurement[]) {
    recordChange(surfaceMeasurements, next, (value) => {
      wsLocal.setItem(surfaceMeasurementsKey(baseFixture), JSON.stringify(value));
      setSurfaceMeasurements(value);
    });
  }
  function writePoms(next: readonly ShirtPom[]) {
    const verdict = shirtPomsSchema.safeParse(next);
    if (!verdict.success)
      throw new Error(verdict.error.issues[0]?.message ?? 'Check the measurement details.');
    recordChange(pointsOfMeasure, verdict.data, (value) => {
      wsLocal.setItem(shirtPomsKey(baseFixture), JSON.stringify(value));
      setPointsOfMeasure(value);
    });
  }

  function writeMeasurementSpec(next: ShirtMeasurementSpec) {
    const value = shirtMeasurementSpecSchema.parse(next);
    recordChange(measurementSpec, value, (spec) => {
      wsLocal.setItem(shirtMeasurementSpecKey(baseFixture), JSON.stringify(spec));
      setMeasurementSpec(spec);
    });
  }

  function importPoms(rows: readonly ShirtPom[], sizes: readonly string[]) {
    const existing = new Set(pomSizes(fixture, measurementSpec.extraSizes));
    const previous = { rows: pointsOfMeasure, spec: measurementSpec };
    const next = {
      rows: shirtPomsSchema.parse(rows),
      spec: shirtMeasurementSpecSchema.parse({
        ...measurementSpec,
        extraSizes: [...measurementSpec.extraSizes, ...sizes.filter((size) => !existing.has(size))],
      }),
    };
    const rowsKey = shirtPomsKey(baseFixture);
    const specKey = shirtMeasurementSpecKey(baseFixture);
    recordChange(previous, next, ({ rows, spec }) => {
      const prior = wsLocal.getItem(rowsKey);
      wsLocal.setItem(rowsKey, JSON.stringify(rows));
      try {
        wsLocal.setItem(specKey, JSON.stringify(spec));
      } catch (reason) {
        if (prior === null) wsLocal.removeItem(rowsKey);
        else wsLocal.setItem(rowsKey, prior);
        throw reason;
      }
      setPointsOfMeasure(rows);
      setMeasurementSpec(spec);
    });
  }

  function writeCallouts(next: readonly ShirtCallout[]) {
    const verdict = shirtCalloutsSchema.safeParse(next);
    if (!verdict.success) throw new Error(verdict.error.issues[0]?.message ?? 'Check the callout.');
    recordChange(authoredCallouts, verdict.data, (rows: ShirtCallout[] | undefined) => {
      const key = shirtCalloutsKey(baseFixture);
      if (rows === undefined) wsLocal.removeItem(key);
      else wsLocal.setItem(key, JSON.stringify(rows));
      setAuthoredCallouts(rows);
    });
    if (activeCallout && !verdict.data.some(({ id }) => id === activeCallout)) {
      setActiveCallout(undefined);
      setFocusCallout(undefined);
    }
  }

  function cancelCalloutPlacement() {
    setCalloutPlacement(undefined);
    if (canvasSpecs.mode === 'callout') canvasSpecs.begin();
  }

  function saveCalloutPlacement(id: string, anchor: NonNullable<ShirtCallout['anchor']>) {
    if (!callouts.some((callout) => callout.id === id)) return;
    writeCallouts(
      callouts.map((callout) => (callout.id === id ? { ...callout, anchor } : callout)),
    );
    cancelCalloutPlacement();
    setActiveCallout(id);
    setFocusCallout(id);
  }

  function beginCalloutPlacement(id: string, view: '2d' | '3d') {
    if (view === '3d' && (!surfaceChart || running)) return;
    selectCanvasTool();
    finishSurfaceMeasure();
    setFitMapKind(undefined);
    setFitMapPoint(undefined);
    setActiveCallout(id);
    setFocusCallout(undefined);
    setTechPackOpen(true);
    setTechPackTab('callouts');
    setTechPackExpanded(false);
    setCalloutPlacement({ id, view });
    if (view === '2d') {
      if (viewMode === 'mannequin-only') setViewMode('desktop-only');
      canvasSpecs.begin('callout');
      canvasSpecs.setText(callouts.find((callout) => callout.id === id)?.text || 'Callout');
    } else if (viewMode === 'desktop-only' || document.documentElement.clientWidth < 640) {
      setViewMode('mannequin-only');
    }
  }

  function showCallout(id: string, fromCanvas = false) {
    setActivePomId(undefined);
    setActiveCallout(id);
    setFocusCallout(fromCanvas ? id : undefined);
    if (fromCanvas) {
      setTechPackOpen(true);
      setTechPackTab('callouts');
    }
    const note = callouts.find((callout) => callout.id === id);
    if (!note?.anchor || fromCanvas) return;
    if (viewMode === 'mannequin-only' && !displayedSurfaceMarks.has(calloutKey(id)))
      setViewMode('desktop-only');
    focusPattern(false, note.anchor.pieceId);
  }

  function cancelAnnotationMove() {
    setMovingPom(undefined);
    setAnnotationPreview(undefined);
    setSurfaceEndpointError('');
    setMoveError('');
  }

  function selectAnnotation(id: string) {
    cancelAnnotationMove();
    if (isCalloutKey(id)) showCallout(calloutId(id), true);
    else showPom(id, true);
  }

  function moveAnnotation(
    id: string,
    pieceId: string,
    delta: ShirtPoint | undefined,
    commit: boolean,
  ) {
    if (!delta) {
      setAnnotationPreview(undefined);
      setMoveError('');
      return false;
    }
    const original = isCalloutKey(id)
      ? callouts.flatMap((note, index): ShirtPom[] =>
          note.id === calloutId(id) && note.anchor
            ? [{ id, code: String(index + 1), name: note.text, parts: [], pin: note.anchor }]
            : [],
        )[0]
      : pointsOfMeasure.find((pom) => pom.id === id);
    const next = original && moveShirtPom(fixture, original, pieceId, delta);
    if (!next) {
      if (commit) {
        setAnnotationPreview(undefined);
        setMoveError('Move the annotation onto its pattern piece.');
      }
      return false;
    }
    if (!commit) {
      setMoveError('');
      setAnnotationPreview(next);
      return true;
    }
    setAnnotationPreview(undefined);
    try {
      if (isCalloutKey(id) && next.pin) saveCalloutPlacement(calloutId(id), next.pin);
      else {
        const spatial = next.spatial;
        if (spatial) {
          const from = locatePomSurface?.(spatial.from),
            to = locatePomSurface?.(spatial.to);
          const length =
            acceptedCloth && from && to
              ? readPomSurface(acceptedCloth, [[from, to]])?.mm
              : undefined;
          if (!length) throw new Error('Fit the garment to move this 3D distance.');
          next.spatial = { ...spatial, capturedMm: length };
        }
        writePoms(pointsOfMeasure.map((pom) => (pom.id === id ? next : pom)));
      }
      cancelAnnotationMove();
      return true;
    } catch (reason) {
      setMoveError(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }

  function moveMeasurementEndpoint(
    id: string,
    index: number,
    end: 'a' | 'b',
    target: ShirtPoint | undefined,
    commit: boolean,
  ) {
    const original = target && pointsOfMeasure.find((pom) => pom.id === id);
    const next = original && target && moveShirtPomEndpoint(fixture, original, index, end, target);
    if (!next) {
      setAnnotationPreview(undefined);
      if (commit) setMoveError('Move the point within the pattern piece.');
      return;
    }
    setMoveError('');
    if (!commit) {
      setAnnotationPreview(next);
      return;
    }
    setAnnotationPreview(undefined);
    try {
      writePoms(pointsOfMeasure.map((pom) => (pom.id === id ? next : pom)));
      cancelAnnotationMove();
    } catch (reason) {
      setMoveError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function moveSurfaceEndpoint(
    endpoint: EditableSurfaceEndpoint,
    pointer: readonly [number, number] | undefined,
    commit: boolean,
  ) {
    const hit = pointer && acceptedCloth?.isCurrent() && surfacePick.current?.(...pointer);
    const target = hit && acceptedCloth && patternPointAtClothHit(acceptedCloth, hit);
    function reject(message: string) {
      if (endpoint.kind === 'draft') {
        setSurfaceDraftPointPreview(undefined);
        if (commit) setSurfaceError(message);
      } else {
        setAnnotationPreview(undefined);
        if (commit) setSurfaceEndpointError(message);
      }
    }
    if (!target || !acceptedCloth || !locatePomSurface) {
      reject('Drop the point on the visible fabric.');
      return;
    }
    if (endpoint.kind === 'draft') {
      const other = surfaceAnchors?.[endpoint.index === 0 ? 1 : 0];
      if (surfaceMethod === 'line' && other && target.pieceId !== other.pieceId) {
        reject('Keep both points on the same pattern piece.');
        return;
      }
      if (
        other?.pieceId === target.pieceId &&
        Math.hypot(other.at.x - target.at.x, other.at.y - target.at.y) < 0.1
      ) {
        reject('Pick two distinct points.');
        return;
      }
      setSurfaceError('');
      if (!commit) {
        setSurfaceDraftPointPreview({ index: endpoint.index, point: target });
      } else {
        if (other) setSurfaceAnchors(endpoint.index === 0 ? [target, other] : [other, target]);
        else setFirstSurfacePoint(target);
        setSurfaceDraftPointPreview(undefined);
      }
      return;
    }

    const pom = pointsOfMeasure.find(({ id }) => id === endpoint.pomId);
    if (!pom) return;
    let next: ShirtPom | undefined;
    if (endpoint.kind === 'distance' && pom.spatial) {
      const spatial = { ...pom.spatial, [endpoint.end]: target };
      const a = locatePomSurface(spatial.from),
        b = locatePomSurface(spatial.to);
      const mm = a && b ? readPomSurface(acceptedCloth, [[a, b]])?.mm : undefined;
      if (mm !== undefined) next = { ...pom, spatial: { ...spatial, capturedMm: mm } };
    } else if (endpoint.kind === 'pattern') {
      if (pom.parts[endpoint.part]?.a.pieceId !== target.pieceId) {
        reject('Keep the point on its pattern piece.');
        return;
      }
      const edited = moveShirtPomEndpoint(fixture, pom, endpoint.part, endpoint.end, target.at);
      const flat = edited && evaluateShirtPom(fixture, edited, fixture.projection.sizeToken);
      if (flat?.segments.every((path) => bindPomPath(path, locatePomSurface))) next = edited;
    }
    if (!next) {
      reject('This placement does not make a measurable line.');
      return;
    }
    setSurfaceEndpointError('');
    if (!commit) {
      setAnnotationPreview(next);
      return;
    }
    setAnnotationPreview(undefined);
    try {
      writePoms(pointsOfMeasure.map((row) => (row.id === next.id ? next : row)));
      cancelAnnotationMove();
    } catch (reason) {
      setSurfaceEndpointError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function beginAnnotationMove(id: string, view: '2d' | '3d', owner?: string) {
    selectCanvasTool();
    selectAnnotation(id);
    if (running) return;
    if (view === '3d' && !surfaceChart) view = '2d';
    if (view === '2d' && viewMode === 'mannequin-only') setViewMode('desktop-only');
    const pom = pointsOfMeasure.find((row) => row.id === id);
    if (pom?.torsoSection) {
      if (!acceptedCloth?.isCurrent() || !surfaceChart) return;
      const first = pom.torsoSection.paths[0];
      setMovingPom({
        id,
        pieceId: first.pieceId,
        from: first.points[0],
        view: '3d',
        point: false,
        torso: true,
      });
      if (viewMode === 'desktop-only' || document.documentElement.clientWidth < 640)
        setViewMode('mannequin-only');
      return;
    }
    const pin = isCalloutKey(id)
      ? callouts.find((callout) => callout.id === calloutId(id))?.anchor
      : pom?.pin;
    const pinPoint = pin && evaluateShirtPomPin(fixture, pin, fixture.projection.sizeToken);
    const endpoints = pom?.spatial && [pom.spatial.from, pom.spatial.to];
    const endpoint =
      endpoints && (endpoints.find(({ pieceId }) => pieceId === owner) ?? endpoints[0]);
    const path = pomPatternReadings
      .get(id)
      ?.segments.find(({ pieceId }) => !owner || pieceId === owner);
    const pieceId = endpoint?.pieceId ?? pin?.pieceId ?? path?.pieceId;
    const a = path?.points[Math.floor((path.points.length - 1) / 2)];
    const b = path?.points[Math.floor(path.points.length / 2)];
    const from =
      endpoint?.at ?? pinPoint ?? (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : undefined);
    if (!pieceId || !from) return;
    setFitMapKind(undefined);
    setFitMapPoint(undefined);
    setMovingPom({ id, pieceId, from, view, point: Boolean(pin) });
  }

  function placeMovedAnnotation(target: PomSpatialPoint | undefined) {
    if (!movingPom) return;
    const piece = target && fixture.pieces.find(({ pieceId }) => pieceId === target.pieceId);
    if (!target || !piece || !pointOnPomFabric(fixture, piece, target.at)) {
      setMoveError('Tap inside a piece.');
      return;
    }
    const { id, pieceId, point, from } = movingPom;
    if (point) {
      const pin = pomInsideAnchor(piece, target.at);
      try {
        if (isCalloutKey(id)) saveCalloutPlacement(calloutId(id), pin);
        else writePoms(pointsOfMeasure.map((pom) => (pom.id === id ? { ...pom, pin } : pom)));
        cancelAnnotationMove();
      } catch (reason) {
        setMoveError(reason instanceof Error ? reason.message : String(reason));
      }
      return;
    }
    if (target.pieceId !== pieceId) {
      setMoveError(
        'Select ' + (fixture.pieceDisplayNames.get(pieceId) ?? pieceId) + ' to move this line.',
      );
      return;
    }
    moveAnnotation(id, pieceId, { x: target.at.x - from.x, y: target.at.y - from.y }, true);
  }

  function placeMovedPomOnCloth(hit: MeasurementSurfaceAcceptedClothPointV1) {
    if (!acceptedCloth?.isCurrent()) return;
    if (movingPom?.torso) {
      const traced = fittedTorsoSection(hit);
      if (!traced) {
        setMoveError(
          'Pick a closed section between armhole and hem.',
        );
        return;
      }
      try {
        writePoms(
          pointsOfMeasure.map((pom) =>
            pom.id === movingPom.id ? { ...pom, torsoSection: traced.section } : pom,
          ),
        );
        cancelAnnotationMove();
      } catch (reason) {
        setMoveError(reason instanceof Error ? reason.message : String(reason));
      }
      return;
    }
    placeMovedAnnotation(patternPointAtClothHit(acceptedCloth, hit));
  }

  const moveInstruction =
    moveError ||
    (movingPom?.torso
      ? 'Pick a new height on the garment.'
      : movingPom?.point
        ? 'Pick a new point position.'
        : movingPom?.view === '2d'
          ? 'Drag an end to adjust. Pick a spot to move the line.'
          : 'Pick a new spot on the same piece.');

  function saveCanvasPom(
    value: Pick<ShirtPom, 'name' | 'parts' | 'fullRound' | 'pin' | 'spatial' | 'torsoSection'>,
  ) {
    const code = nextPomCode(pointsOfMeasure.map((pom) => pom.code));
    const created = { ...value, id: 'pom-' + uuidv4(), code };
    writePoms([...pointsOfMeasure, created]);
    openPomTable(created.id);
  }

  function openPomTable(id?: string) {
    const selection = id ?? activePomId;
    setPomTableFocus(selection);
    setActivePomId(selection);
    setTechPackTab('measurements');
    setTechPackOpen(true);
  }

  function showPom(id: string, fromCanvas = false) {
    setActiveCallout(undefined);
    setActivePomId(id);
    setPomTableFocus(fromCanvas ? id : undefined);
    if (fromCanvas) {
      setTechPackOpen(true);
      setTechPackTab('measurements');
    }
    const pom = pointsOfMeasure.find((pom) => pom.id === id);
    if (
      !fromCanvas &&
      (pom?.parts.length || pom?.pin || pom?.spatial || pom?.torsoSection) &&
      !displayedSurfaceMarks.has(id) &&
      viewMode === 'mannequin-only'
    )
      setViewMode('desktop-only');
    const ids = new Set([
      ...(pom?.parts.map(({ a }) => a.pieceId) ?? []),
      ...(pom?.pin ? [pom.pin.pieceId] : []),
      ...(pom?.spatial ? [pom.spatial.from.pieceId, pom.spatial.to.pieceId] : []),
      ...(pom?.torsoSection?.paths.map(({ pieceId }) => pieceId) ?? []),
    ]);
    if (!fromCanvas && table && ids.size) {
      const session = table.session.layout;
      const bounds = fitPatternImportDxfPhaseECadTablePieceBoundsV1({
        ...session,
        pieces: session.pieces.filter(({ identity }) => ids.has(identity.pieceId)),
      });
      if (bounds)
        setKeyboardView((previous) => ({
          action: 'focus',
          bounds,
          sequence: (previous?.sequence ?? 0) + 1,
        }));
    }
  }

  function reportOpenError(reason: unknown) {
    const text = projectOpenMessage(reason);
    setError(true);
    setMessage(text);
    // The fitting status is hidden while only the pattern canvas is visible.
    if (viewMode === 'desktop-only') useSnackBarStore.getState().showMessage(text, 'error');
  }

  async function openArchive(file: File, acceptReplay = false) {
    setImporting(true);
    try {
      const archive = await readShirtProjectArchive(file);
      await openDocument(archive.document, archive, false, file, acceptReplay);
    } catch (reason) {
      reportOpenError(reason);
    } finally {
      setImporting(false);
    }
  }

  async function openDocument(
    next: ActivePatternSource,
    archive?: Awaited<ReturnType<typeof readShirtProjectArchive>>,
    fromServer = false,
    archiveFile?: File,
    acceptReplay = false,
  ) {
    setImporting(true);
    setError(false);
    setMessage('');
    try {
      // A save on its way belongs to the document that is still open.
      await serverWrites.current;
      const loaded = isShirtDraftProject(next)
        ? await readShirtDraftProject(next)
        : await readShirtPatternSource(next, next.size);
      const imported: ShirtFixture = loaded.fixture;
      if (!archive && supportOnly(imported)) throw Error('add fabric sheets');
      const loadedSource = loaded.source;
      const expandedSha256 = archive?.project.source.expandedSha256;
      if (expandedSha256 && imported.sha256 !== expandedSha256)
        throw new Error('The saved grading rules did not rebuild the archived pattern.');
      const savedGeometry = archive?.editable.geometry ?? readWorkspacePattern(imported);
      const replacement = applyWorkspacePattern(imported, savedGeometry);
      const edits = !archive
        ? readShirtPieceEdits(replacement)
        : archive.project.panelLayout?.layers
          ? archive.editable.edits
          : restoredPieceOrders(replacement, archive.editable.edits);
      if (archive) {
        const { project: snapshot } = archive;
        let edited: ShirtFixture;
        try {
          edited = applyShirtPieceEdits(replacement, edits);
        } catch (reason) {
          const preview = archiveFile && previewOnly(archiveFile, snapshot);
          if (!preview) throw reason;
          setPreviewArchive(preview);
          return false;
        }
        const authored = applyShirtCustomSeams(edited, archive.editable.seams);
        const pieces = new Set(authored.pieces.map(({ pieceId }) => pieceId));
        if (
          pieces.size !== snapshot.pieces.length ||
          snapshot.pieces.some(({ pieceId }) => !pieces.has(pieceId))
        )
          throw new Error('The archived pattern pieces could not be rebuilt.');
        applyShirtFasteners(authored, snapshot.fasteners ?? []);
        if (archiveFile && !acceptReplay) {
          const changes = archiveOutlineChanges(snapshot, authored);
          if (changes.length) {
            setPreviewArchive({ file: archiveFile, project: snapshot, changes, affected: [] });
            return false;
          }
        }
        await restoreShirtArtwork(authored, archive.artwork);
        installArchiveEntries([
          ...activeSizeEntries(replacement, snapshot, edits),
          [colorwaysStorageKey(replacement), snapshot.colorways],
          ...archive.rangeEntries,
        ]);
      }
      const edited = applyShirtPieceEdits(replacement, edits);
      const construction = readShirtConstructionEdits(edited);
      let restoredSeams = construction.seams;
      let restoredMarks = construction.marks;
      let seamMessage = '';
      if (techCardEntry) {
        try {
          const response = await adminService.GetTechCard({
            id: techCardEntry.techCardId,
            vatCountryCode: undefined,
            clothFormSizeId: undefined,
            clothFormModelId: undefined,
          });
          if (!response.techCard) throw new Error('card unavailable');
          const loaded = loadTechCardSeams(
            edited,
            loadedSource,
            response.techCard,
            techCardEntry.scopeKey,
            construction.seams,
          );
          restoredSeams = loaded.seams;
          setTechCardSeamContext(loaded.context);
          if (loaded.issues.length) {
            console.error('Lekalo card seams not mapped', loaded.issues);
            seamMessage = 'seams not mapped';
          }
          const loadedFolds = loadTechCardFolds(
            edited,
            loadedSource,
            response.techCard,
            techCardEntry.scopeKey,
            construction.marks,
          );
          restoredMarks = loadedFolds.marks;
          setTechCardFoldContext(loadedFolds.context);
          if (loadedFolds.issues.length) {
            console.error('Lekalo card folds not mapped', loadedFolds.issues);
            seamMessage = 'folds not mapped';
          }
        } catch (reason) {
          console.error('Lekalo card seams unavailable', reason);
          setTechCardSeamContext(undefined);
          setTechCardFoldContext(undefined);
          seamMessage = 'seams unavailable';
        }
      } else {
        setTechCardSeamContext(undefined);
        setTechCardFoldContext(undefined);
      }
      const active = isShirtDraftProject(next)
        ? next
        : { ...next, size: imported.projection.sizeToken, card: imported.sheetLayers?.card };
      const resumeId = await writeActivePatternSource(active);
      const sameProject =
        !archive &&
        continuesPatternProject(next, activeDocument, fixture.pieces.length === 0);
      if (!sameProject) {
        documentOnServer.current = false;
        // Whatever is drawn or imported for a tech card stays in that card's project.
        if (!fromServer && !techCardEntry) leaveServerProject();
      }
      const url = new URL(window.location.href);
      if (url.searchParams.get('project') === sampleProject) url.searchParams.delete('project');
      if (!url.searchParams.has('project') && !url.searchParams.has('techCard')) {
        // The import, new and staged entry actions have been consumed. Reload
        // this tab into the same local source without changing a fresh visit.
        for (const key of ['new', 'entry', 'import']) url.searchParams.delete(key);
        window.history.replaceState({ ...window.history.state, lekaloSourceId: resumeId }, '', url);
      }
      discardFitting();
      if (sourceFixture.sha256 !== imported.sha256) setGradeSelection([]);
      sizeRangeLoad.current++;
      setSizeRangeSources(new Map());
      setSourceFixture(imported);
      setWorkspacePattern(savedGeometry);
      setDraftSheets(readDraftSheets(shirtWorkspaceIdentity(imported)));
      setDarts(readShirtDarts(shirtWorkspaceIdentity(imported)));
      setElasticOperations(readElastic(shirtWorkspaceIdentity(imported), imported));
      draftPoint.reset();
      canvasSpecs.begin();
      setPieceEdits(edits);
      setCustomSeams(restoredSeams);
      setRequestedSkips(readSkippedSeamIds(imported));
      setSewingMode(undefined);
      setMarkMode(undefined);
      shapes.begin();
      setPatternMarks(restoredMarks);
      setFasteners(readShirtFasteners(replacement));
      setSurfaceMeasurements(readSurfaceMeasurements(replacement));
      setPointsOfMeasure(readShirtPoms(replacement));
      setMeasurementSpec(readShirtMeasurementSpec(replacement));
      setAuthoredCallouts(readShirtCallouts(replacement));
      setActiveCallout(undefined);
      setFocusCallout(undefined);
      cancelCalloutPlacement();
      setActivePomId(undefined);
      measure.begin();
      finishSurfaceMeasure();
      setChangingModel(false);
      // A model belongs to its project: any other pattern starts by choosing its own.
      const nextMannequin = archive
        ? archive.project.mannequin
        : readMannequin(mannequinKey(imported)) ?? (sameProject ? pickedMannequin : undefined);
      if (nextMannequin) saveMannequin(mannequinKey(imported), nextMannequin);
      setPickedMannequin(nextMannequin);
      setSource(loadedSource);
      setActiveDocument(active);
      selectCanvasTool();
      if (!nextMannequin)
        setViewMode(window.matchMedia('(max-width: 608px)').matches ? 'mannequin-only' : 'split');
      else if (isShirtDraftProject(next)) setViewMode('desktop-only');
      setSelectedMarkId(undefined);
      setEditingGraphicId(undefined);
      setColorways(restoreColorways(replacement));
      setPlacement(archive?.project.placements ?? restore(replacement));
      setReferencePose(readShirtReference(replacement));
      setSelectedIndex(0);
      setSeamMode('none');
      draft.clear();
      designHistory.clear();
      setError(Boolean(seamMessage));
      setMessage(seamMessage);
      const warning = openingWarning(edited);
      if (warning) useSnackBarStore.getState().showMessage(warning, 'error');
      return true;
    } catch (reason) {
      if (reason instanceof FlatDrawingIssue) setFlatIssue(reason);
      else reportOpenError(reason);
      return false;
    } finally {
      setImporting(false);
    }
  }

  async function showDraftProjects() {
    try {
      const projects = await readDraftProjects();
      setProjectChoices(projects);
      setProjectChoice(projects.find(({ id }) => id !== draftProject?.id)?.id ?? '');
    } catch (reason) {
      reportOpenError(reason);
    }
  }

  function chooseSize(size: string) {
    if (
      !sourceFiles ||
      size === fixture.projection.sizeToken ||
      running ||
      importing ||
      draft.dirty
    )
      return;
    void openDocument({ ...sourceFiles, size });
  }

  async function openSample() {
    try {
      await openDocument({ ...(await loadShirtSampleFiles()), archiveId: sampleProject });
    } catch (reason) {
      reportOpenError(reason);
    }
  }

  function save() {
    try {
      if (persistentLayout) wsLocal.setItem(tableLayoutKey, persistentLayout);
      if (draft.placements) {
        const placements = draft.placements.map((piece) => {
          const normalize = (value: number) => (value === 0 ? 0 : value);
          const [sx, sy, sz] = piece.sourceOriginM;
          const [x, y, z] = piece.translationM;
          const [a, b, c, d, e, f, g, h, i] = piece.rotationRowMajor;
          return {
            ...piece,
            sourceOriginM: [normalize(sx), normalize(sy), normalize(sz)] as const,
            translationM: [normalize(x), normalize(y), normalize(z)] as const,
            rotationRowMajor: [
              normalize(a),
              normalize(b),
              normalize(c),
              normalize(d),
              normalize(e),
              normalize(f),
              normalize(g),
              normalize(h),
              normalize(i),
            ] as const,
          };
        });
        placements.forEach(assertDxfGarmentExplicitRigidPlacementV1);
        wsLocal.setItem(storageKey(fixture), JSON.stringify(placements));
        setPlacement(placements);
      }
      setError(false);
      setMessage('');
      return true;
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }

  function resetPlacement() {
    draft.replacePlacements(defaultPlacements);
    discardFitting();
    setError(false);
    setMessage('');
  }

  useEffect(() => {
    if (!fitAfterClosure || running || importing) return;
    setFitAfterClosure(false);
    void simulate();
  }, [fitAfterClosure, running, importing]);

  function toggleClosure(id: string) {
    const unfastened = new Set(
      buttoned
        ? design.unfastened
        : effectiveShirtFasteners(fixture)
            .filter(({ initiallyOpen }) => !initiallyOpen)
            .map(({ id }) => id),
    );
    if (unfastened.has(id)) unfastened.delete(id);
    else unfastened.add(id);
    updateDesign({ buttoned: true, unfastened: [...unfastened].sort() });
  }

  function changeMannequin(id: number) {
    const picked = models.find((entry) => entry.id === id);
    if (running || importing || !picked) return;
    if (id !== modelId) pickMannequin(picked);
    setShowBody(true);
    closeModelTiles();
  }

  function closeModelTiles() {
    setChangingModel(false);
    fittingViewport.current?.focus({ preventScroll: true });
  }

  const openModelPage = (modelPage: EditorPage['modelPage']) =>
    // The address stays the same, and leaving the page goes one step back.
    navigate({ search }, { state: { modelPage } satisfies EditorPage });

  function pickMannequin(picked: typeof model) {
    const choice = mannequinChoice(picked);
    saveMannequin(mannequinKey(sourceFixture), choice);
    discardFitting();
    setPickedMannequin(choice);
    saveServerMannequin(choice);
  }

  // A model comes back from its page before the list has it, or has its new sizes.
  const takenModel = useRef<typeof returnedModel>(undefined);
  useEffect(() => {
    if (
      !returnedModel ||
      takenModel.current === returnedModel ||
      modelCatalog.isFetching ||
      running ||
      importing
    )
      return;
    takenModel.current = returnedModel;
    const picked = catalogModels.find(({ id }) => id === returnedModel.id);
    // Without all its measurements a model waits in the tiles, unless it already stands here.
    if (!picked || (picked.id !== modelId && modelSizesState(picked) !== 'complete')) return;
    setChangingModel(false);
    if (JSON.stringify(mannequinChoice(picked)) === JSON.stringify(pickedMannequin)) return;
    pickMannequin(picked);
    setShowBody(true);
  });

  function editMannequinPose() {
    if (!pose.binding || running || importing) return;
    selectCanvasTool();
    discardFitting();
    setShowBody(true);
    setPriorPose(pose.binding.document);
    if (viewMode === 'desktop-only') setViewMode('mannequin-only');
  }

  function finishMannequinPose(savePose: boolean) {
    if (!priorPose || !pose.binding) return;
    if (savePose) {
      try {
        wsLocal.setItem(
          poseKey(modelId),
          encodeModelMannequinPoseDocumentV2(pose.binding.document),
        );
      } catch {
        setError(true);
        setMessage('The mannequin pose could not be saved in this browser.');
        return;
      }
    } else {
      pose.binding.onDiscreteEdit(priorPose.pose);
    }
    setPriorPose(undefined);
  }

  async function applyReferencePose(binding: ShirtReference) {
    setImporting(true);
    try {
      const sampleFiles = await loadShirtSampleFiles();
      const { fixture: sample } = await readShirtPatternSource(sampleFiles);
      const samplePlacement = initialShirtPlacements(sample);
      const original = draft.placements ?? placement;
      const staged = original.map((item) => {
        const part = binding.find(({ pieceId }) => pieceId === item.pieceId);
        const pose = part && samplePlacement.find(({ pieceId }) => pieceId === part.role);
        return pose
          ? {
              ...item,
              translationM: pose.translationM,
              rotationRowMajor: pose.rotationRowMajor,
            }
          : item;
      });
      staged.forEach(assertDxfGarmentExplicitRigidPlacementV1);
      const poseKey = shirtReferenceKey(fixture);
      recordChange(
        { binding: referencePose, placements: original },
        { binding, placements: staged },
        (value) => {
          const previous = wsLocal.getItem(poseKey);
          if (value.binding) wsLocal.setItem(poseKey, JSON.stringify(value.binding));
          else wsLocal.removeItem(poseKey);
          try {
            wsLocal.setItem(storageKey(fixture), JSON.stringify(value.placements));
          } catch (reason) {
            if (previous === null) wsLocal.removeItem(poseKey);
            else wsLocal.setItem(poseKey, previous);
            throw reason;
          }
          discardFitting();
          draft.clear();
          setReferencePose(value.binding);
          setPlacement(value.placements);
        },
      );
      setReferenceFields(undefined);
      setViewMode('split');
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setImporting(false);
    }
  }

  function showReferencePose() {
    const choices = shirtReferenceRoles.map(({ role, label }) => {
      const previous = referencePose?.find((value) => value.role === role)?.pieceId;
      const named = artwork.pieces.find(
        (piece) =>
          piece.label.toLowerCase() === role.toLowerCase() ||
          piece.label.toLowerCase() === label.toLowerCase(),
      );
      return [role, previous ?? named?.pieceId];
    });
    setReferenceFields(Object.fromEntries(choices));
  }

  function clearReferencePose() {
    try {
      recordChange(referencePose, undefined, (value) => {
        const key = shirtReferenceKey(fixture);
        if (value) wsLocal.setItem(key, JSON.stringify(value));
        else wsLocal.removeItem(key);
        setReferencePose(value);
        discardFitting();
      });
      setError(false);
      setMessage('');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function returnToInitialLayout() {
    setOrbitOnly(false);
    setMultiPick(false);
    discardFitting();
    setArranging(false);
    draft.setTool('select');
    setError(false);
    setMessage('');
  }

  async function switchPlayback(paused: boolean) {
    if (!playback || playbackPending) return;
    const owner = run.current;
    setPlaybackPending(true);
    try {
      await playback.setPaused(paused);
      if (!owner || run.current !== owner) return;
      setPlaybackPaused(paused);
      if (!paused) setSettlingCloth(true);
      setMessage(paused ? 'Cloth paused' : running ? 'Calculating fitting…' : 'Settling cloth');
      setError(false);
    } catch (reason) {
      if (!owner || run.current !== owner) return;
      setError(true);
      setMessage(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (owner && run.current === owner) setPlaybackPending(false);
    }
  }

  async function simulate(positions = draft.placements ?? placement) {
    if (!SHIRT_NATIVE_FITTING_AVAILABLE) {
      setError(true);
      setMessage('3D unavailable');
      return;
    }
    if (run.current && running) return;
    if (!body?.isCurrent() || importing || poseEditing || !hasSewing) return;
    // A cached fit can speed up Play. A slow build key or blocked IndexedDB
    // must not hold up the first frame or leave an old Play waiting after reset.
    let restored: Awaited<ReturnType<typeof readShirtFitting>>;
    if (!run.current && !cachedFit && restoring.current) {
      const generation = restoreGeneration.current;
      if (awaitingRestore.current === generation) return;
      awaitingRestore.current = generation;
      setRunning(true);
      setError(false);
      let timer: number | undefined;
      try {
        restored = await Promise.race([
          restoring.current,
          new Promise<undefined>((resolve) => {
            timer = window.setTimeout(() => resolve(undefined), 1000);
          }),
        ]);
      } finally {
        window.clearTimeout(timer);
        if (awaitingRestore.current === generation) awaitingRestore.current = undefined;
      }
      if (generation !== restoreGeneration.current || run.current) return;
      if (!body.isCurrent()) {
        setRunning(false);
        return;
      }
    }
    const fallback = restored
      ? { cloth: restored.frame, chart: restored.chart }
      : cachedFit && acceptedCloth?.isCurrent()
        ? { cloth: acceptedCloth, chart: artworkChart }
        : undefined;
    if (!fallback) discardFitting();
    const controller = new AbortController();
    run.current = controller;
    const ownsRun = () => run.current === controller;
    function currentCacheKey() {
      const input = currentFittingInput.current;
      const cache = fittingKey.current;
      if (input.body !== body || input.context !== fittingContext || liveZipPending.current) return;
      if (cache?.body === body && cache.context === fittingContext) return cache.key;
    }
    let chart: ShirtArtworkCutUv | undefined;
    let savedFirst = false;
    // Frames of the running fitting reach the 3D stage through its live channel, outside React;
    // the screen itself re-renders only for a frame that can be held (the drape is done) or a phase or freeze change.
    let liveFrame: ShirtClothFrame | undefined;
    const liveListeners = new Set<() => void>();
    const live = {
      latest: () => liveFrame,
      subscribe: (listener: () => void) => {
        liveListeners.add(listener);
        return () => liveListeners.delete(listener);
      },
    };
    let shownPhase = '';
    setError(false);
    setRunning(true);
    setMessage(`Preparing ${SHIRT_FITTING_ENGINES[engine].label}…`);
    try {
      // Paint the Stop action before preparing the body and cut topology.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      controller.signal.throwIfAborted();
      const reference = referencePose
        ? {
            fixture: (await readShirtPatternSource(await loadShirtSampleFiles(controller.signal)))
              .fixture,
            binding: referencePose,
          }
        : undefined;
      controller.signal.throwIfAborted();
      await playLocalShirtFitting(
        fitAssembly,
        positions,
        body,
        controller.signal,
        (cloth, status) => {
          if (!ownsRun() || controller.signal.aborted) return;
          if (cloth.grab) {
            lastFittedSeamHeights.current = cloth.fittedSeamHeights;
            const key = currentCacheKey();
            if (
              key &&
              (!savedFirst ||
                status.startsWith('Cloth at rest') ||
                status.startsWith('Cloth settling paused'))
            ) {
              savedFirst = true;
              const operations = fitAssembly.seams.map(({ operationNumber }) => operationNumber);
              // at rest the GPU fit's cloth form goes with the picture: a reload starts Play from it
              void (
                engine === 'gpu' && status.startsWith('Cloth at rest')
                  ? import('./gpu-fit/gpu-fit').then(({ lastClothForm }) => lastClothForm())
                  : Promise.resolve(undefined)
              )
                .then((form) => storeShirtFitting(key, cloth, operations, chart, form))
                .catch(() => undefined);
            }
          }
          const phase = status.split(' · ', 1)[0] ?? '';
          // Freeze acknowledgements can arrive while the simulation stays paused.
          // Each command changes a single piece and is acknowledged before the next.
          const freezeChanged =
            (liveFrame?.frozenPieces?.size ?? 0) !== (cloth.frozenPieces?.size ?? 0);
          liveFrame = cloth;
          liveListeners.forEach((listener) => listener());
          // A held pointer also has a grab handle. Its intermediate frames
          // already went to the stage, just like assembly and settling.
          if (!freezeChanged && phase === shownPhase && (!cloth.grab || phase === 'Dragging cloth'))
            return;
          shownPhase = phase;
          setCachedFit(false);
          setAcceptedCloth({ ...cloth, live });
          if (chart) setArtworkChart(chart);
          setError(false);
          setSettlingCloth(phase === 'Settling cloth' || phase === 'Dragging cloth');
          setMessage(phase);
        },
        {
          engine,
          materialId: fabric.id,
          placementSeams: skippedSeams.size ? fixture.seams : undefined,
          drapeFabric: drapeFabrics.get(fabric.id)?.id,
          useDefaultTorso:
            (fixture.canonicalShirt || fixture.gradedShirt) &&
            modelId === model.id &&
            pose.binding?.dirty === false,
          useReferenceMannequin: standardMannequin && pose.binding?.dirty !== true,
          formPlacket: true,
          stageLastPlacketButton: true,
          retainPlacketContact: true,
          buttoned,
          reference,
          unfastened: design.unfastened,
          onArtworkChart: (next) => {
            if (!ownsRun()) return;
            chart = next;
            if (!fallback) setArtworkChart(next);
          },
          onPlayback: (setPaused) => {
            if (ownsRun()) setPlayback({ setPaused });
          },
          onFitReady: () => {
            if (ownsRun()) setRunning(false);
          },
          onDragChange: (active) => {
            if (!ownsRun()) return;
            setDraggingCloth(active);
            setSettlingCloth(true);
          },
          onInteractionError: (message) => {
            if (!ownsRun()) return;
            setError(true);
            setMessage(message);
          },
        },
      );
    } catch (reason) {
      if (!ownsRun()) return;
      const kept = fallback?.cloth.isCurrent() ? fallback : undefined;
      setAcceptedCloth(kept?.cloth);
      setArtworkChart(kept?.chart);
      setCachedFit(Boolean(kept));
      if (controller.signal.aborted) {
        setMessage('');
      } else {
        const failure = reason instanceof Error ? reason.message : String(reason);
        setAssemblyFailure(toAssemblyError(reason, assemblyContext()));
        setError(true);
        setMessage(failure);
      }
    } finally {
      if (ownsRun()) {
        run.current = null;
        setRunning(false);
        setPlayback(undefined);
        setPlaybackPaused(false);
        setPlaybackPending(false);
        setSettlingCloth(false);
        setDraggingCloth(false);
      }
    }
  }

  useEffect(() => {
    if (!requestedFitting.current || !body?.isCurrent() || importing || running || !hasSewing)
      return;
    requestedFitting.current = false;
    void simulate();
  });

  function previewSeamRepair(preview?: SeamRepairPreview) {
    setSeamRepairPreview(preview);
    setSeamRepairNotice(undefined);
    clearSeamFocus();
    if (!preview || !table) return;
    if (preview.kind === 'stitch') {
      focusFinishIssue({ pieceId: preview.pieceId });
      return;
    }
    const repair = spanRepairs.find(
      ({ pieceId, kind }) => pieceId === preview.pieceId && kind === preview.kind,
    );
    if (!repair) return;
    const ids = new Set([preview.pieceId, ...repair.seams.map(({ sideB }) => sideB.pieceId)]);
    const layout = table.session.layout;
    const bounds = fitPatternImportDxfPhaseECadTablePieceBoundsV1({
      ...layout,
      pieces: layout.pieces.filter(({ identity }) => ids.has(identity.pieceId)),
    });
    if (bounds)
      setKeyboardView((previous) => ({
        action: 'focus',
        bounds,
        sequence: (previous?.sequence ?? 0) + 1,
      }));
  }

  function applySeamRepair() {
    try {
      if (previewSpan && previewSpan.kind !== 'cap') {
        const repaired = new Map(previewSpan.seams.map((entry) => [entry.id, entry]));
        const seams = customSeams.map((entry) => {
          const repair = repaired.get(entry.id);
          return repair
            ? {
                ...entry,
                a: seamSpanFromSide(repair.sideA),
                stitchOn: repair.stitchOn,
                notchSections: true as const,
              }
            : entry;
        });
        const marks = patternMarks.filter(({ id }) => !previewSpan.obsoleteMarkIds.includes(id));
        updateWorkspacePattern(workspacePattern, seams, undefined, marks);
        setSeamRepairNotice({
          message:
            previewSpan.kind === 'neckline'
              ? 'Neckline joins aligned at the shoulder notches.'
              : 'Armhole notch pairs updated on ' + previewSpan.label + '.',
        });
      } else if (previewSpan) {
        const edits = new Map(customSeams.map((entry) => [entry.id, entry]));
        for (const entry of previewSpan.seams) {
          const base = baseFixture.seams.some(({ id }) => id === entry.id);
          const previous = edits.get(entry.id);
          edits.set(entry.id, {
            ...previous,
            id: entry.id,
            name: entry.name,
            operationNumber: previous?.operationNumber,
            direction: entry.direction,
            stitchOn: entry.stitchOn,
            notchSections: entry.notchSections,
            plannedRatio: entry.plannedRatio,
            finish: entry.finish,
            pressFlat: entry.pressFlat,
            allowancePress: entry.allowancePress,
            sectionEase: entry.sectionEase,
            a: seamSpanFromSide(entry.sideA),
            b: seamSpanFromSide(entry.sideB),
            replaceBaseSpans: base || undefined,
            preserveBaseGeometry: undefined,
          });
        }
        const index = fixture.seams.findIndex(({ id }) => id === previewSpan.seams[0]!.id);
        updateCustomSeams([...edits.values()], index);
        setSeamRepairNotice({
          message: `${previewSpan.label} reconnected at the original notches.`,
        });
      } else if (stitchDraft?.geometry && seamRepairPreview?.kind === 'stitch') {
        const { pieceId } = seamRepairPreview;
        updateWorkspacePattern(stitchDraft.geometry);
        setSeamRepairNotice({
          message: `Stitch line set for ${fixture.pieceDisplayNames.get(pieceId) ?? pieceId}.`,
        });
      }
      setSeamRepairPreview(undefined);
    } catch (reason) {
      setSeamRepairNotice({
        message: reason instanceof Error ? reason.message : String(reason),
        error: true,
      });
    }
  }

  function focusPatternPieces(pieceIds: ReadonlySet<string>, paddingRatio?: number) {
    if (!table || !pieceIds.size) return;
    const { layout } = table.session;
    const bounds = fitPatternImportDxfPhaseECadTablePieceBoundsV1({
      ...layout,
      pieces: layout.pieces.filter(({ identity }) => pieceIds.has(identity.pieceId)),
    });
    if (bounds)
      setKeyboardView((previous) => ({
        action: 'focus',
        bounds,
        paddingRatio,
        sequence: (previous?.sequence ?? 0) + 1,
      }));
  }

  function focusSeam(index: number) {
    const target = fixture.seams[index];
    if (!target) return;
    selectSeam(index);
    if (seamLengthCheckOpen && tablePieces && canvasSurface.current) {
      const area = canvasSurface.current;
      const sheet = area.querySelector('svg[data-sheet-viewport]')?.getBoundingClientRect();
      const tools = area.querySelector('[data-lekalo-canvas-tools]')?.getBoundingClientRect();
      const bounds =
        sheet &&
        checkedSeamBounds(
          target.id,
          seamReview.spans,
          tablePieces,
          sheet.height,
          tools ? Math.max(0, tools.bottom - sheet.top) : 0,
        );
      if (bounds) {
        setKeyboardView((previous) => ({
          action: 'focus',
          bounds,
          paddingRatio: 0,
          sequence: (previous?.sequence ?? 0) + 1,
        }));
        return;
      }
    }
    focusPatternPieces(
      new Set(
        seamChains(target)
          .flat()
          .map(({ pieceId }) => pieceId),
      ),
      0.12,
    );
  }

  function selectSleeveCap(value: CapReviewSelection) {
    setCapSelection(value);
    const runs = capReviewSelection(capReviews, value).flatMap(({ runs }) => runs);
    const pieces = runs.length
      ? runs.map(({ pieceId }) => pieceId)
      : fixture.seams
          .filter(({ id }) => sleeveCapSide(id) === value.side)
          .flatMap((seam) =>
            seamChains(seam)
              .flat()
              .map(({ pieceId }) => pieceId),
          );
    focusPatternPieces(new Set(pieces), 0.1);
  }

  function openSleeveCap(from?: ShirtSeam) {
    const available = fixture.seams.flatMap(({ id }) => {
      const side = sleeveCapSide(id);
      return side ? [side] : [];
    });
    const side =
      (from && sleeveCapSide(from.id)) ?? (available.includes('right') ? 'right' : available[0]);
    if (!side) return;
    sleeveCapFromSeam.current = from?.id;
    clearSeamFocus();
    setSeamRepairPreview(undefined);
    const previous = capLink?.seamId === from?.id ? capLink?.selection : undefined;
    setCapLink(undefined);
    selectSleeveCap(previous ?? { side });
    requestAnimationFrame(() =>
      canvasSurface.current?.parentElement
        ?.querySelector<HTMLElement>('[data-sleeve-cap-title]')
        ?.focus({ preventScroll: true }),
    );
  }

  function backFromSleeveCap(seamId = sleeveCapFromSeam.current) {
    setCapSelection(undefined);
    sleeveCapFromSeam.current = undefined;
    if (seamId) focusFinishIssue({ seamId });
    else focusPattern(true);
    requestAnimationFrame(() =>
      (sleeveCapEntry.current ?? seamLengthCheckButton.current)?.focus({ preventScroll: true }),
    );
  }

  function inspectSleeveCapSeam(target: ShirtSeam) {
    if (!capSelection) return;
    const trace = Boolean(capSectors?.some(({ seam }) => seam.id === target.id));
    setCapLink({ seamId: target.id, selection: capSelection, trace });
    backFromSleeveCap(target.id);
  }

  function focusFinishIssue({
    seamId,
    pieceId,
    markId,
  }: Pick<FinishIssue, 'seamId' | 'pieceId' | 'markId'>) {
    const operation = fixture.seams.findIndex(({ id }) => id === seamId);
    if (operation >= 0) focusSeam(operation);
    else if (pieceId) focusPatternPieces(new Set([pieceId]));
    if (pieceId) selectPiece(pieceId);
    setSelectedMarkId(markId);
  }

  function inspectExportIssue(target: ShirtExportTarget) {
    if (target.kind === 'fitting') {
      setTechPackOpen(false);
      if (viewMode === 'desktop-only')
        setViewMode(window.innerWidth < 720 ? 'mannequin-only' : 'split');
      setExportFittingFocus(true);
      return;
    }
    if (target.kind === 'sewing') {
      setWorkspace(false);
      beginCanvasSewing('whole');
      return;
    }
    if (target.kind === 'pattern-measure') {
      beginPatternMark('measure-line');
      return;
    }
    if (target.kind === 'measurement') {
      openPomTable(target.id);
      if (viewMode === 'mannequin-only') setViewMode('desktop-only');
      return;
    }
    if (target.kind === 'library') {
      if (target.pieceId) selectPiece(target.pieceId);
      setTechPackOpen(false);
      setExportLibraryRequest((previous) => ({
        elementId: target.section === 'print' ? 'lekalo-export-print' : 'lekalo-export-fabric',
        sequence: (previous?.sequence ?? 0) + 1,
      }));
      return;
    }
    if (target.kind === 'notch') {
      const mark = patternMarks.find(({ id }) => id === target.id);
      if (mark) {
        setWorkspace(false);
        beginMarkTool('notch', mark);
      }
      return;
    }
    if (target.kind === 'pattern') {
      setWorkspace(false);
      if (viewMode === 'mannequin-only') setViewMode('desktop-only');
      if (target.pieceId) focusFinishIssue({ pieceId: target.pieceId });
      else focusPattern(true);
      requestAnimationFrame(() => canvasSurface.current?.focus({ preventScroll: true }));
      return;
    }
    setWorkspace(true);
    if (viewMode === 'mannequin-only')
      setViewMode(window.innerWidth < 720 ? 'desktop-only' : 'split');
    if (target.kind === 'fastener') {
      const pair = canvasFasteners?.find(({ id }) => id === target.id);
      if (!pair) return;
      selectFastenerOnCanvas(
        pair.id,
        target.pieceId,
        pair.b.pieceId === target.pieceId ? 'b' : 'a',
      );
      focusPatternPieces(new Set([pair.a.pieceId, pair.b.pieceId]), 0.12);
      return;
    }
    const { issue } = target;
    if (issue.id.startsWith('length:')) setSeamLengthCheckOpen(true);
    focusFinishIssue(issue);
    if (issue.seamId && (issue.id.startsWith('zip:') || issue.id.startsWith('finish:')))
      showSeamFinishLibrary(issue.seamId);
    else requestAnimationFrame(() => canvasSurface.current?.focus({ preventScroll: true }));
  }

  function lockFinishingSeams(ids: readonly string[], remove = false, groupLabel?: string) {
    try {
      const next = new Map(customSeams.map((entry) => [entry.id, entry]));
      let changed = false;
      for (const id of new Set(ids)) {
        const seam = fixture.seams.find((item) => item.id === id);
        if (!seam || seam.zipper || Boolean(seam.equalLength) === !remove) continue;
        changed = true;
        const previous = next.get(id);
        next.set(id, {
          ...(previous ?? {
            id,
            name: seam.name,
            direction: seam.direction,
            stitchOn: seam.stitchOn,
            finish: seam.finish,
            pressFlat: seam.pressFlat,
            preserveBaseGeometry: true as const,
            allowancePress: seam.allowancePress,
            sectionEase: seam.sectionEase,
            a: seamSpanFromSide(seam.sideA),
            b: seamSpanFromSide(seam.sideB),
          }),
          plannedRatio: remove ? undefined : 1,
          equalLength: remove ? undefined : true,
        });
      }
      if (!changed) return;
      const seams = [...next.values()];
      const edits = equalizeShirtLockedSeams(baseFixture, pieceEdits, seams);
      updateCustomSeams(seams, selectedIndex, edits);
      setFinishError(false);
      setFinishMessage(remove ? 'Seam unlocked' : 'Matching seams locked');
    } catch (reason) {
      setFinishError(true);
      const detail = reason instanceof Error ? reason.message : String(reason);
      setFinishMessage(
        groupLabel
          ? groupLabel +
              ' could not be locked. Match their lengths or deselect this group. ' +
              detail
          : detail,
      );
    }
  }

  function focusPattern(all: boolean, onlyPieceId?: string, tight = false) {
    if (!table) return false;
    const { layout } = table.session;
    const selected = layout.pieces.filter(({ identity }) =>
      onlyPieceId
        ? identity.pieceId === onlyPieceId
        : layout.selectedPieceKeys.includes(identity.key),
    );
    const input = { ...layout, pieces: all || !selected.length ? layout.pieces : selected };
    const initial = fitPatternImportDxfPhaseECadTablePieceBoundsV1(input);
    const span = initial ? Math.max(initial.maxX - initial.minX, initial.maxY - initial.minY) : 0;
    const bounds =
      onlyPieceId && !tight
        ? fitPatternImportDxfPhaseECadTablePieceBoundsV1(
            input,
            Math.max(26, span * (viewMode === 'split' ? 0.6 : 0.32)),
          )
        : initial;
    if (!bounds) return false;
    setKeyboardView((prior) => ({
      action: 'focus',
      bounds,
      paddingRatio: tight ? 0.1 : undefined,
      sequence: (prior?.sequence ?? 0) + 1,
    }));
    return true;
  }

  function setSheetSelection(all: boolean) {
    table?.update((session) => ({
      ...session,
      savedSeamSide: null,
      savedBoundary: null,
      layout: selectPatternImportDxfPhaseECadTablePiecesV1(
        session.layout,
        all ? session.layout.pieces.map(({ identity }) => identity.key) : [],
      ),
    }));
  }

  function copyAppearance() {
    const id = editingGraphicId ?? focusedPiece?.pieceId;
    if (!id || window.getSelection()?.toString()) return false;
    const print = editingGraphicId ? artwork.images.get(id) : undefined;
    setCopiedAppearance({
      color: design.pieceColors[id] ?? design.color,
      print: print && { bytes: print.bytes, fileName: print.fileName, placement: print.placement },
    });
    return true;
  }

  function pasteAppearance() {
    const copied = copiedAppearance;
    const ids = pieceRows
      .filter(({ identity }) => selectedKeys.includes(identity.key))
      .map(({ identity }) => identity.pieceId);
    if (!copied || !ids.length) return false;
    if (copied.print) {
      const { bytes, fileName, placement } = copied.print;
      const file = new File([bytes], fileName, { type: 'image/png' });
      void (async () => {
        for (const id of ids) await artwork.changePrint(id, file, placement);
      })();
    } else {
      const pieceColors = { ...design.pieceColors };
      for (const id of ids) pieceColors[id] = copied.color;
      updateDesign({ pieceColors });
    }
    return true;
  }

  function clearCanvasToolOrSelection() {
    if (insideAssembly) {
      closeInsideAssembly();
      return true;
    }
    if (multiPick) {
      setMultiPick(false);
      return true;
    }
    if (pieceMesh.active) {
      pieceMesh.close();
      return true;
    }
    if (iron.active) {
      iron.close();
      return true;
    }
    if (preFold.active) {
      preFold.close();
      return true;
    }
    if (foldTool.active) {
      foldTool.close();
      return true;
    }
    if (bindingTool.active) {
      bindingTool.cancel();
      restorePointBindingFocus();
      return true;
    }
    if (facingTool.active) {
      facingTool.close();
      return true;
    }
    if (shoulderBalance.active) {
      shoulderBalance.close();
      return true;
    }
    if (collarUnitOpen) {
      closeCollarUnit();
      return true;
    }
    if (sizeRangeOpen) {
      closeSizeRange();
      return true;
    }
    if (chestActive) {
      closeChestAdjustment();
      return true;
    }
    if (backWidth.active) {
      backWidth.close();
      return true;
    }
    if (trueCurveDraft) {
      closeCurveTruing();
      return true;
    }
    if (walkSeam) {
      closeSeamWalk();
      return true;
    }
    if (activePomId && !techPackOpen) {
      setActivePomId(undefined);
      return true;
    }
    if (seamLengthCheckOpen) {
      closeSeamLengthCheck();
      return true;
    }
    if (gradeLengthsOpen) {
      closeGradeLengths();
      return true;
    }
    if (allowanceTool) {
      closeAllowanceTool();
      return true;
    }
    if (fitMapKind && viewMode !== 'desktop-only') {
      closeFitMap();
      return true;
    }
    if (walkPattern.active) {
      walkPattern.begin();
      return true;
    }
    if (measure.active && measure.clear()) return true;
    if ((finishTool === 'stitch-line' || finishTool === 'boning') && internalDrawing.draft)
      internalDrawing.begin('line');
    else if (finishTool) selectCanvasTool();
    else if (seamReview.choices?.length) seamReview.dismissChoices();
    else if (displayMenuOpen) setDisplayMenuOpen(false);
    else if (markToolMenuOpen) setMarkToolMenuOpen(false);
    else if (markTool.mode === 'notch') closeNotchTool();
    else if (markTool.mode) markTool.begin();
    else if (sewingMenuOpen) setSewingMenuOpen(false);
    else if (canvasSew.mode && canvasSew.escape()) return true;
    else if (fullnessMenuOpen) setFullnessMenuOpen(false);
    else if (fullness.mode && fullness.escape()) return true;
    else if (elasticMenuOpen) setElasticMenuOpen(false);
    else if (elastic.mode && elastic.escape()) return true;
    else if (cutMenuOpen) setCutMenuOpen(false);
    else if (cutTool.mode && cutTool.escape()) return true;
    else if (dartMenuOpen) setDartMenuOpen(false);
    else if (dartTool.mode && dartTool.escape()) return true;
    else if (draftPointMenuOpen) setDraftPointMenuOpen(false);
    else if (draftPoint.active && draftPoint.escape()) return true;
    else if (curveMenuOpen) setCurveMenuOpen(false);
    else if (precisionMenuOpen) setPrecisionMenuOpen(false);
    else if (precision.mode) precision.begin();
    else if (pointMenuOpen) setPointMenuOpen(false);
    else if (shapeMenuOpen) setShapeMenuOpen(false);
    else if (showShortcuts && keyboardHints) setShowShortcuts(false);
    else if (poseEditing) finishMannequinPose(false);
    else if (calloutPlacement) cancelCalloutPlacement();
    else if (movingPom || annotationPreview || moveError) cancelAnnotationMove();
    else if (measuringSurface) finishSurfaceMeasure();
    else if (techPackOpen && dockedTechPack && techPackExpanded) setTechPackExpanded(false);
    else if (techPackOpen) setTechPackOpen(false);
    else if (editingGraphicId) setEditingGraphicId(undefined);
    else if (
      arranging ||
      editingPattern ||
      editingCurve ||
      canvasSpecs.mode ||
      canvasPan ||
      internalDrawing.mode ||
      outlineDrawing.mode ||
      shapes.mode ||
      addPoint.active ||
      curvesTool.mode ||
      draftPoint.active ||
      dartTool.mode ||
      cutTool.mode ||
      elastic.mode ||
      fullness.mode ||
      canvasSew.mode ||
      measure.active ||
      fastenerTool.active
    ) {
      if (arranging) draft.clear();
      selectCanvasTool();
    } else if (backPleatSelected) {
      setSelectedBackPleatId(undefined);
    } else if (finishing && selectedFastenerId) {
      setSelectedFastenerId(undefined);
    } else if (selectedMarkId) {
      setSelectedMarkId(undefined);
    } else if (zipSelection && zipSelection.group === zipGroup) {
      setZipSelection(undefined);
    } else if (focusedSeam) {
      clearSeamFocus();
    } else if (selectedKeys.length) {
      table?.update((session) =>
        activatePatternImportDxfPhaseECadTableZeroCanvasPieceV1(session, '', false),
      );
    } else return false;
    return true;
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (editingCurve) return;
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('dialog[open]')) return;
      if (
        target?.closest(
          'input,textarea,select,[contenteditable="true"],[role="combobox"][aria-expanded="true"],[role="listbox"],[role="menu"]',
        )
      )
        return;
      if (target?.closest('[role="dialog"]') && event.key !== 'Escape') return;
      const key =
        event.code === 'Semicolon'
          ? ';'
          : /^Key[A-Z]$/.test(event.code)
            ? event.code.slice(3).toLowerCase()
            : event.key.toLowerCase();
      const modified = event.metaKey || event.ctrlKey;
      if (
        fusingZoneCanvas &&
        !fusingZone &&
        ((!modified && (key === 'delete' || key === 'backspace')) ||
          (modified &&
            key === 'z' &&
            !event.shiftKey &&
            fusingZoneCanvas.bus.canUndo(fusingZoneCanvas.pieceId)))
      )
        return;
      if (!modified && key !== 'escape' && target?.closest('[role="combobox"]')) return;
      if (key === 'enter' && target?.closest('[data-drawing-actions] button')) return;
      if (poseEditing && key !== 'escape' && event.key !== '?') return;
      const locked = running || importing;
      const zone = target?.closest('[data-cad-desktop-zone],[data-cad-mannequin-zone]');
      const fitting =
        viewMode === 'mannequin-only' ||
        (viewMode === 'split' &&
          (zone
            ? zone.hasAttribute('data-cad-mannequin-zone')
            : lastViewport.current === 'fitting'));
      const cameraPreset = fitting && !techPackOpen ? fittingCameraPresets.get(key) : undefined;
      let handled = true;

      if (
        walkPattern.active &&
        !modified &&
        !locked &&
        key === 'enter' &&
        !target?.closest('button,a,[role="button"]')
      ) {
        walkPattern.begin();
      } else if (
        walkPattern.active &&
        !modified &&
        !locked &&
        (key === 'arrowleft' || key === 'arrowright')
      ) {
        const direction = key === 'arrowleft' ? -1 : 1;
        walkPattern.step(walkPattern.walk + direction * (event.shiftKey ? 10 : 1));
      } else if (modified && key === '0' && !event.shiftKey && !techPackOpen) {
        if (fitting) {
          setKeyboardCamera((previous) => ({
            action: 'focus',
            pieceIds: [],
            sequence: (previous?.sequence ?? 0) + 1,
          }));
        } else handled = focusPattern(true);
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        key === 'v'
      ) {
        selectCanvasTool();
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        key === 's'
      ) {
        if (!event.repeat) showSeamFinishLibrary();
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        key === 'e'
      ) {
        if (!event.repeat) showEdgeFinishLibrary();
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        key === 'n'
      ) {
        if (!event.repeat) setFinishLibrary('Buttons');
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        key === 'x'
      ) {
        if (!event.repeat) setFinishLibrary('Zippers');
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        key === 'f'
      ) {
        if (!event.repeat) beginHardware('hardware');
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        key === 'c'
      ) {
        if (!event.repeat) beginHardware('lacing');
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        (key === 'i' || key === 'y' || key === 'k')
      ) {
        if (!event.repeat)
          beginReinforcement(key === 'i' ? 'interfacing' : key === 'y' ? 'tape' : 'boning');
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        key === 'a'
      ) {
        if (!event.repeat) setFinishLibrary('Labels');
      } else if (
        finishing &&
        !locked &&
        !techPackOpen &&
        !modified &&
        (key === 'delete' || key === 'backspace') &&
        activeZip?.zipper &&
        !selectedMarkId &&
        !selectedFastenerId
      ) {
        if (!event.repeat) removeZipper(activeZip.zipper.group);
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !modified &&
        (key === 'delete' || key === 'backspace') &&
        selectedFastenerId &&
        selectedFasteners.some(({ id }) => id === selectedFastenerId)
      ) {
        updateFasteners(fasteners.filter(({ id }) => id !== selectedFastenerId));
        setSelectedFastenerId(undefined);
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !modified &&
        (key === 'delete' || key === 'backspace') &&
        !selectedMarkId &&
        finishingPick.picked &&
        !finishingPick.picked.hasJoins
      ) {
        const edge = finishingPick.picked;
        if (
          fixture.authoredFinishes
            ?.get(edge.pieceId)
            ?.some(({ from }) => edge.segments.includes(from))
        )
          writeEdgeFinish(edge);
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !modified &&
        (key === 'delete' || key === 'backspace') &&
        !selectedMarkId &&
        finishingPick.picked &&
        seamMode === 'single' &&
        seam
      ) {
        if (seam.finish) writeSeamFinish(seam.id);
      } else if (
        finishing &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        !modified &&
        !event.shiftKey &&
        finishStitchModes.some((row) => row[2].toLowerCase() === key)
      ) {
        if (!event.repeat)
          beginFinishStitch(finishStitchModes.find((row) => row[2].toLowerCase() === key)![0]);
      } else if (
        finishing &&
        !fitting &&
        !modified &&
        !event.shiftKey &&
        ['s', 't', 'e', 'n', 'x', 'f', 'i', 'a', 'm', 'd', 'y'].includes(key)
      ) {
        handled = false;
      } else if (
        !modified &&
        !event.shiftKey &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        key === 't'
      ) {
        if (!event.repeat) beginMeasure();
      } else if (measure.active && !modified && key === 'o') {
        measure.reverse();
      } else if (
        !modified &&
        !event.shiftKey &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        key === 'w'
      ) {
        if (!event.repeat) beginCanvasSewing(canvasSew.last);
      } else if (
        canvasSew.mode &&
        !modified &&
        !locked &&
        (key === 'backspace' || key === 'delete' || key === 'enter' || key === 'o')
      ) {
        if (key === 'enter')
          handled = !target?.closest('button,a,[role="button"]') && canvasSew.enter();
        else if (key === 'o') canvasSew.reverse();
        else canvasSew.back();
      } else if (
        !modified &&
        !event.shiftKey &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        (key === 's' ||
          (key === 'i' && fixture.pieces.length) ||
          (key === 'j' && fixture.pieces.length && !selectedMarkId))
      ) {
        if (!event.repeat) beginFullness(key === 's' ? 'spread' : key === 'i' ? 'pleat' : 'gather');
      } else if (
        fullness.mode &&
        !modified &&
        !locked &&
        ['enter', 'backspace', 'delete'].includes(key)
      ) {
        handled =
          key === 'enter'
            ? !target?.closest('button,a,[role="button"]') && fullness.enter()
            : fullness.back();
      } else if (
        !modified &&
        !event.shiftKey &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        key === 'e'
      ) {
        if (!event.repeat) beginElastic('elastic');
      } else if (
        !modified &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        key === 'x' &&
        !editingPattern &&
        !selectedMarkId &&
        !curvesTool.mode
      ) {
        if (!event.repeat) beginCut(cutTool.last);
      } else if (
        cutTool.mode &&
        !modified &&
        !locked &&
        (key === 'backspace' || key === 'delete' || key === 'enter')
      ) {
        if (key === 'enter')
          handled = !target?.closest('button,a,[role="button"]') && cutTool.enter();
        else cutTool.back();
      } else if (
        !modified &&
        !event.shiftKey &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        (key === 'd' || key === 'y')
      ) {
        if (!event.repeat) beginDart(key === 'd' ? 'edge' : 'fish-eye');
      } else if (
        !fitting &&
        !modified &&
        !event.shiftKey &&
        !locked &&
        !techPackOpen &&
        (key === 'n' || key === 'm')
      ) {
        beginMarkTool(key === 'n' ? 'notch' : 'mark');
      } else if (
        markTool.mode &&
        !modified &&
        !locked &&
        (key === 'delete' || key === 'backspace')
      ) {
        markTool.remove();
      } else if (
        dartTool.mode &&
        !modified &&
        !locked &&
        (key === 'delete' || key === 'backspace')
      ) {
        if (!dartTool.remove()) dartTool.escape();
      } else if (
        outlineDrawing.mode &&
        !locked &&
        (key === 'enter' ||
          (outlineDrawing.points.length > 0 &&
            (key === 'backspace' || (modified && key === 'z' && !event.shiftKey))))
      ) {
        if (key === 'enter') outlineDrawing.complete();
        else outlineDrawing.removeLast();
      } else if (
        curvesTool.mode === 'french' &&
        !modified &&
        !locked &&
        ['enter', 'backspace', 'o'].includes(key)
      ) {
        if (key === 'enter') curvesTool.complete();
        else if (key === 'backspace') curvesTool.back();
        else curvesTool.setReverse((prior) => !prior);
      } else if (
        addPoint.active &&
        !modified &&
        !locked &&
        (key === 'o' || (/^[0-9]$/.test(event.key) && addPoint.enterDistance(event.key)))
      ) {
        if (key === 'o') addPoint.setReverse((prior) => !prior);
      } else if (
        outlineDrawing.mode &&
        !modified &&
        !locked &&
        /^[0-9]$/.test(event.key) &&
        outlineDrawing.beginDimension(event.key)
      ) {
        // The inline length field now owns numeric input.
      } else if (
        internalDrawing.mode &&
        !techPackOpen &&
        !locked &&
        (key === 'enter' ||
          (internalDrawing.draft &&
            (key === 'delete' ||
              key === 'backspace' ||
              (modified && !event.shiftKey && key === 'z'))))
      ) {
        if (key === 'enter') internalDrawing.complete();
        else internalDrawing.removeLast();
      } else if (
        !modified &&
        !event.shiftKey &&
        !fitting &&
        !locked &&
        !techPackOpen &&
        (outlineDrawing.mode || shapes.mode || addPoint.active || draftPoint.active) &&
        ['v', 'a', 'k', 'p', 'r', 'c', 'h'].includes(key)
      ) {
        if (key === 'v') selectCanvasTool();
        else if (key === 'a') beginAddPoint();
        else if (key === 'k') beginDraftPoint();
        else if (key === 'p') beginOutline();
        else beginShape(key === 'r' ? 'rectangle' : key === 'c' ? 'circle' : 'ellipse');
      } else if (modified) {
        if (
          !locked &&
          !fitting &&
          !techPackOpen &&
          !editingPattern &&
          focusedPiece &&
          (event.code === 'BracketLeft' || event.code === 'BracketRight')
        ) {
          cloneLayer(focusedPiece.pieceId, event.code === 'BracketLeft' ? 'over' : 'under');
        } else if (key === 's') {
          if (!locked && (persistentLayout || draft.dirty)) save();
        } else if (key === 'z' || key === 'y') {
          stepHistory(key === 'y' || event.shiftKey ? 1 : -1);
        } else if (key === 'o' && !locked && !draft.dirty) {
          inputRef.current?.click();
        } else if (key === 'a' && !fitting && !techPackOpen && !editingPattern && table) {
          setSheetSelection(true);
        } else if (key === 'c' && !editingPattern && !techPackOpen) {
          handled = copyAppearance();
        } else if (key === 'v' && !locked && !editingPattern && !techPackOpen) {
          handled = pasteAppearance();
        } else if (key === 'enter' && editingGraphicId) {
          setEditingGraphicId(undefined);
        } else handled = false;
      } else if (key === 'escape') {
        const zip = zipGesture.current;
        if (zip) {
          zipGesture.current = undefined;
          setZipPreview(undefined);
          if (canvasSurface.current?.hasPointerCapture(zip.pointerId))
            canvasSurface.current.releasePointerCapture(zip.pointerId);
        } else handled = clearCanvasToolOrSelection();
      } else if (event.key === '?' && keyboardHints) {
        setShowShortcuts((open) => !open);
      } else if (event.repeat && !key.startsWith('arrow') && key !== '+' && key !== '-') {
        return;
      } else if (
        key === ' ' &&
        !techPackOpen &&
        !editingPattern &&
        !target?.closest('button,[role="button"],[role="radio"],a')
      ) {
        if (body && hasSewing && !importing) void simulate();
        else handled = false;
      } else if (key === 'a' && event.shiftKey && !techPackOpen) {
        setShowBody((visible) => !visible);
      } else if (cameraPreset) {
        setKeyboardCamera((prior) => ({
          action: 'view',
          preset: cameraPreset,
          sequence: (prior?.sequence ?? 0) + 1,
        }));
      } else if (fitting && !techPackOpen && ['+', '=', '-'].includes(event.key)) {
        setKeyboardCamera((prior) => ({
          action: 'zoom',
          factor: event.key === '-' ? 1.15 : 1 / 1.15,
          sequence: (prior?.sequence ?? 0) + 1,
        }));
      } else if ((key === 'f' && (event.shiftKey || fitting)) || key === 'home') {
        if (fitting && !techPackOpen) {
          const pieceIds = event.shiftKey || key === 'home' ? [] : visible3DSelection;
          focusFittingPieces(pieceIds);
        } else
          handled =
            !techPackOpen && !editingPattern && focusPattern(event.shiftKey || key === 'home');
      } else if (
        !fitting &&
        !techPackOpen &&
        !editingPattern &&
        (event.key === '+' || event.key === '=' || event.key === '-')
      ) {
        setKeyboardView((prior) => ({
          action: event.key === '-' ? 'out' : 'in',
          sequence: (prior?.sequence ?? 0) + 1,
        }));
      } else if (
        !locked &&
        !techPackOpen &&
        !editingPattern &&
        !arranging &&
        !shapes.mode &&
        !addPoint.active &&
        !curvesTool.mode &&
        !draftPoint.active &&
        !dartTool.mode &&
        !cutTool.mode &&
        !elastic.mode &&
        !fullness.mode &&
        !fitting &&
        key.startsWith('arrow') &&
        selectedKeys.length &&
        !target?.closest('button,[role="radio"],a')
      ) {
        const delta = patternImportDxfPhaseECadTableZeroKeyboardMoveDeltaV1(
          event.key,
          event.shiftKey,
        );
        const movable = pieceRows.find(
          ({ identity }) =>
            selectedKeys.includes(identity.key) && !tableMovementLocks.has(identity.pieceId),
        );
        if (delta && movable) moveTablePiece(movable.identity.key, delta);
        else handled = false;
      } else if (
        !locked &&
        !techPackOpen &&
        !editingPattern &&
        !shapes.mode &&
        !addPoint.active &&
        !curvesTool.mode &&
        !draftPoint.active &&
        !dartTool.mode &&
        !cutTool.mode &&
        !elastic.mode &&
        !fullness.mode &&
        (key === 'delete' || key === 'backspace')
      ) {
        if (target?.closest('[data-contour-point]')) {
          handled = false;
        } else if (markedWaistband) {
          removeWaistband(markedWaistband);
        } else if (selectedMarkId && patternMarks.some(({ id }) => id === selectedMarkId)) {
          const groupId = patternMarks.find(({ id }) => id === selectedMarkId)?.stitchFinish
            ?.groupId;
          writePatternMarks(
            patternMarks.filter(
              ({ id, stitchFinish }) =>
                id !== selectedMarkId && (!groupId || stitchFinish?.groupId !== groupId),
            ),
          );
          setSelectedMarkId(undefined);
        } else if (editingGraphicId) {
          void artwork.changePrint(editingGraphicId, null);
          setEditingGraphicId(undefined);
        } else if (
          !editingCurve &&
          !seamActionsOpen &&
          focusedPiece &&
          canDeletePiece(focusedPiece.pieceId)
        ) {
          setPiecePendingDelete(focusedPiece.pieceId);
        } else handled = false;
      } else if (!locked && !techPackOpen && !editingPattern) {
        if (fitting && (key === 'q' || key === 'w' || key === 'e')) {
          if (arranging && selectedPlacement && !event.shiftKey && key !== 'w') {
            const rotation = fittingPlacementRotationDegreesV1(selectedPlacement);
            const axis = draft.axis === 'x' ? 0 : draft.axis === 'y' ? 1 : 2;
            draft.setExactAxis(
              selectedPlacement.pieceId,
              'rotate',
              axis,
              rotation[axis] + (key === 'q' ? 15 : -15),
            );
          } else if (key === 'q') {
            draft.setTool('select');
          } else if (!acceptedCloth) {
            setArranging(true);
            draft.setTool(key === 'w' ? 'move' : 'rotate');
          } else handled = false;
        } else if (!fitting && key === 'v' && event.shiftKey && focusedPiece) {
          activateCurveTool();
        } else if (!fitting && key === 'a') {
          beginAddPoint();
        } else if (key === 'v') {
          selectCanvasTool();
          if (viewMode === 'mannequin-only') setViewMode('desktop-only');
        } else if (!fitting && key === 'h' && event.shiftKey) {
          selectCanvasTool();
          setCanvasPan(true);
        } else if (!fitting && key === 'c' && event.shiftKey) {
          beginCut('cut');
        } else if (!fitting && key === 'z' && focusedPiece) {
          activateCurveTool();
        } else if (!fitting && (key === 'g' || (key === 'r' && event.shiftKey))) {
          beginInternalDrawing(key === 'r' ? 'ellipse' : event.shiftKey ? 'polygon' : 'line');
        } else if (
          !fitting &&
          ((key === 'p' && !event.shiftKey) || (key === 's' && event.shiftKey))
        ) {
          beginOutline();
        } else if (!fitting && ['r', 'h', 'c'].includes(key)) {
          beginShape(key === 'r' ? 'rectangle' : key === 'c' ? 'circle' : 'ellipse');
        } else if (
          !fitting &&
          fixture.pieces.length &&
          (key === 'i' || (key === 'p' && event.shiftKey))
        ) {
          beginCanvasSpec('pin', key === 'p' ? 'box' : undefined);
        } else if (!fitting && key === 'k' && !event.shiftKey) {
          beginDraftPoint();
        } else if (!fitting && key === 'k' && fixture.pieces.length) {
          beginCanvasSpec('topstitch-edge');
        } else if (!fitting && key === 'l' && fixture.pieces.length) {
          beginInternalDrawing('line', event.shiftKey);
        } else if (!fitting && key === 'f') {
          beginCurveTool('french');
        } else if (!fitting && key === 'b' && !event.shiftKey) {
          beginCurveTool('curve');
        } else if (!fitting && key === ';' && seamMode === 'single' && seam) {
          topstitchSeam();
        } else if (!fitting && key === 'j' && selectedLine) {
          if (!selectedLine.stitchMm) setLineTopstitch(selectedLine, 3);
          if (internalDrawing.mode) internalDrawing.begin();
        } else if (!fitting && key === 'b' && seam && !internalDrawing.mode) {
          editSelectedSeam();
        } else if (!fitting && key === 'y' && event.shiftKey && gradeOptions.length) {
          toggleGrades();
        } else if (!fitting && event.shiftKey && (key === 'n' || key === 'm')) {
          beginSewing(key === 'n' ? 'segment' : 'multi');
        } else handled = false;
      } else handled = false;

      if (handled) event.preventDefault();
    }
    if (covered) return;
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const editingPattern = Boolean(
    markTool.mode ||
      markMode ||
      sewingMode ||
      layerGuideOpen ||
      outlineDrawing.mode ||
      fastenerTool.active ||
      shoulderBalance.active ||
      backWidth.active,
  );
  // Edge and point tools own taps on the outline. A measurement or callout
  // over the same point would otherwise open Techpack instead of editing it.
  const pickingGeometry = Boolean(
    editingPattern ||
    editingCurve ||
    finishTool ||
    canvasSew.mode ||
    cutTool.mode ||
    elastic.mode ||
    fullness.mode ||
    measure.active ||
    draftPoint.active ||
    addPoint.active ||
    precision.mode ||
    bindingTool.active ||
    facingTool.drafting ||
    shapes.mode ||
    curvesTool.mode ||
    trueCurveDraft ||
    internalDrawing.mode ||
    walkPattern.active,
  );
  const canShowFoldedDarts = !(
    pickingGeometry ||
    canvasSpecs.mode ||
    focusedGrade ||
    arranging ||
    seamLengthCheckOpen ||
    gradeLengthsOpen ||
    allowanceTool
  );
  const toolUnavailable = running || importing;

  function selectCanvasTool() {
    setStartInternal(false);
    pieceMesh.close();
    iron.close();
    preFold.close();
    foldTool.close();
    cancelAnnotationMove();
    setSelectedBackPleatId(undefined);
    setSelectedFastenerId(undefined);
    walkPattern.begin();
    setSeamWalk(undefined);
    finishingPick.clear();
    setFinishTool(undefined);
    setFinishMessage('');
    setStitchMenuOpen(false);
    setStitchNotice(undefined);
    setQuiltPieceId(undefined);
    setHoverQuiltPiece(undefined);
    setHoverBartack(undefined);
    setButtonGhost(undefined);
    setButtonStand(undefined);
    setZipGroup(undefined);
    setZipPreview(undefined);
    setHardwareMenuOpen(false);
    setBandDraft(undefined);
    setReinforcementMenuOpen(false);
    setReinforcementPreview(undefined);
    reinforcementDrag.current = undefined;
    setHardwareGhost(undefined);
    setLabelGhost(undefined);
    setLabelTurn(undefined);
    turnLabel.current = undefined;
    setLaceFirst(undefined);
    setLaceDraft(undefined);
    setFocusedGrade(undefined);
    setDisplayMenuOpen(false);
    setFinishCheckOpen(false);
    setCapSelection(undefined);
    setCapLink(undefined);
    sleeveCapFromSeam.current = undefined;
    setSeamLengthCheckOpen(false);
    setGradeLengthsOpen(false);
    setGradeLengthChoice(undefined);
    setGradeLengthPreview(undefined);
    setAllowanceTool(undefined);
    setAllowanceDraft(undefined);
    setAllowanceMessage(undefined);
    setFinishKeyOpen(false);
    setMarkToolMenuOpen(false);
    markTool.begin();
    setShapeMenuOpen(false);
    setShapeHelp(undefined);
    setPointMenuOpen(false);
    setPointHelp(false);
    addPoint.begin();
    precision.begin();
    bindingTool.cancel();
    facingTool.cancel();
    shoulderBalance.cancel();
    backWidth.cancel();
    setPrecisionMenuOpen(false);
    setCurveMenuOpen(false);
    setCurveHelp(undefined);
    curvesTool.begin();
    setTrueCurveDraft(undefined);
    setTrueCurveError('');
    setDraftPointMenuOpen(false);
    draftPoint.begin();
    setDartMenuOpen(false);
    dartTool.begin();
    setCutMenuOpen(false);
    cutTool.begin();
    setElasticMenuOpen(false);
    elastic.begin();
    setFullnessMenuOpen(false);
    fullness.begin();
    setSewingMenuOpen(false);
    canvasSew.begin();
    measure.begin();
    setLayerGuideOpen(false);
    fastenerTool.begin();
    outlineDrawing.begin();
    internalDrawing.begin();
    setDrawingSnap(undefined);
    setDrawingTopstitch(false);
    setSewingContourPiece(undefined);
    setFusingZone(undefined);
    setFusingEdges(undefined);
    setCanvasPan(false);
    setOrbitOnly(false);
    setMultiPick(false);
    canvasSpecs.begin();
    setCurvePieceId(undefined);
    setSewingMode(undefined);
    setMarkMode(undefined);
    shapes.begin();
    setArranging(false);
    draft.setTool('select');
  }

  function focusPrecisionAfterClose(event: Event, source: 'precision' | 'point') {
    if (!precisionEntry.current.focusPending || precisionEntry.current.source !== source) return;
    precisionEntry.current.focusPending = false;
    event.preventDefault();
    precision.focusPicker();
  }

  function beginPrecision(mode: PrecisionMode, source: 'precision' | 'point' = 'precision') {
    precisionEntry.current = { source, focusPending: true };
    selectCanvasTool();
    setSelectedMarkId(undefined);
    setTechPackOpen(false);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    precision.begin(mode);
  }

  function restorePointBindingFocus() {
    requestAnimationFrame(() => {
      const entry =
        pointBindingEntry.current === 'mark' ? editPointBindingButton.current : undefined;
      (entry ?? precisionButton.current)?.focus({ preventScroll: true });
    });
  }

  function beginPointBinding(
    mark = selectedPatternMark,
    entry: 'precision' | 'mark' = 'precision',
  ) {
    const target = mark && canLinkPatternMark(mark) ? mark : undefined;
    const pieceId = target?.pieceId ?? selectedPieceId ?? fixture.pieces[0]?.pieceId;
    if (!pieceId || toolUnavailable) return;
    enteringPointBinding.current = precisionMenuOpen;
    pointBindingEntry.current = entry;
    selectCanvasTool();
    setTechPackOpen(false);
    setViewMode('desktop-only');
    selectPiece(pieceId);
    bindingTool.begin(pieceId, target);
    requestAnimationFrame(() => {
      focusPattern(false, pieceId, true);
      bindingTool.focus();
    });
  }

  function beginFacingTool(source?: string, trigger?: HTMLButtonElement) {
    const pieceId = source ?? selectedPieceId ?? fixture.pieces[0]?.pieceId;
    if (!pieceId || toolUnavailable) return;
    enteringFacing.current = drawingMenuOpen;
    facingEntryButton.current = trigger ?? null;
    selectCanvasTool();
    clearSeamFocus();
    setSelectedMarkId(undefined);
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    setViewMode('desktop-only');
    selectPiece(pieceId);
    facingTool.begin(pieceId);
    requestAnimationFrame(() => {
      focusPattern(false, pieceId, true);
      facingTool.focus();
    });
  }

  function beginWalkPattern() {
    if (walkPattern.active) {
      walkPattern.begin();
      return;
    }
    selectCanvasTool();
    clearSeamFocus();
    setSelectedMarkId(undefined);
    setSelectedFastenerId(undefined);
    setTechPackOpen(false);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    walkPattern.begin(true);
  }

  function beginOutline() {
    selectCanvasTool();
    setLastShape('pen');
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    outlineDrawing.begin(true);
  }

  function beginShape(shape: CanvasShape) {
    selectCanvasTool();
    setLastShape(shape);
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    shapes.begin(shape);
  }

  function beginAddPoint(open = false) {
    selectCanvasTool();
    setDrawingMenuOpen(false);
    setSelectedMarkId(undefined);
    setTechPackOpen(false);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    addPoint.begin(true);
    setPointMenuOpen(open);
  }

  function beginDraftPoint(open = false) {
    selectCanvasTool();
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    draftPoint.begin(true);
    setDraftPointMenuOpen(open);
  }

  function beginFullness(mode: FullnessMode) {
    selectCanvasTool();
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    fullness.begin(mode);
  }

  function beginMeasure(method?: PomMode | 'pin', acrossPieces = false) {
    selectCanvasTool();
    finishSurfaceMeasure();
    setTechPackOpen(Boolean(method));
    if (method) {
      setTechPackTab('measurements');
      setTechPackExpanded(false);
    }
    setActivePomId(undefined);
    setPomTableFocus(undefined);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only' || (method && document.documentElement.clientWidth < 640))
      setViewMode('desktop-only');
    measure.begin(true, method, acrossPieces);
  }

  function beginCanvasSewing(mode: CanvasSewMode) {
    selectCanvasTool();
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    canvasSew.begin(mode);
  }

  function beginElastic(mode: ElasticMode) {
    selectCanvasTool();
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    elastic.begin(mode);
  }

  // Resolve the guide from the newly committed fixture, including any moved seam.
  useEffect(() => {
    if (!constructionRequest || toolUnavailable) return;
    const request = constructionRequest;
    requestConstruction(undefined);
    const id = request.pieceId;
    if (!fixture.pieces.some((p) => p.pieceId === id)) return;
    selectPiece(id);
    if (request.kind === 'facing') beginFacingTool(id);
    if (request.kind === 'cut') {
      beginCut('cut');
      const guide = cutGuidesFor(id).find((g) => request.markId && g.markId === request.markId);
      if (guide) cutTool.useGuide(guide);
    }
  }, [constructionRequest, toolUnavailable]);

  function beginCut(mode: CutMode) {
    selectCanvasTool();
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    cutTool.begin(mode);
  }

  function beginDart(kind: DartKind) {
    selectCanvasTool();
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    dartTool.begin(kind);
  }

  function beginBackWidth(entry: 'precision' | 'fullness' = 'precision') {
    if (!backWidth.available || toolUnavailable) return;
    backWidthPriorView.current = viewMode;
    backWidthEntry.current = entry;
    enteringBackWidth.current = entry === 'precision' && precisionMenuOpen;
    selectCanvasTool();
    setPrecisionMenuOpen(false);
    clearSeamFocus();
    setSelectedMarkId(undefined);
    setTechPackOpen(false);
    setViewMode('desktop-only');
    backWidth.begin();
  }

  function beginShoulderBalance(requested?: ShirtSeam) {
    if (!shoulderBalance.choices.length || toolUnavailable) return;
    shoulderBalanceContext.current = {
      view: viewMode,
      checkedSeamId: seamLengthCheckOpen ? requested?.id : undefined,
    };
    enteringShoulderBalance.current = precisionMenuOpen;
    selectCanvasTool();
    setPrecisionMenuOpen(false);
    setSeamMode('none');
    setSelectedMarkId(undefined);
    setTechPackOpen(false);
    setViewMode('desktop-only');
    shoulderBalance.begin(selectedPieceId, requested?.id);
  }

  function restoreShoulderBalanceContext() {
    const context = shoulderBalanceContext.current;
    shoulderBalanceContext.current = undefined;
    if (context) setViewMode(context.view);
    if (context?.checkedSeamId) {
      setSeamLengthCheckOpen(true);
      focusFinishIssue({ seamId: context.checkedSeamId });
    }
    requestAnimationFrame(() => {
      const button = context?.checkedSeamId
        ? shoulderBalanceCheckEntry.current
        : precisionButton.current;
      button?.focus({ preventScroll: true });
    });
  }

  function beginCurveTruing(requested?: ShirtFixture['seams'][number]) {
    const target =
      requested ||
      (seamMode === 'single' && seam && truingSeams.find(({ id }) => id === seam.id)) ||
      truingSeams.find(({ name }) => name === 'Right shoulder') ||
      truingSeams[0];
    if (!target) return;
    selectCanvasTool();
    enteringTrueCurve.current = curveMenuOpen;
    trueCurveFocusedSide.current = undefined;
    if (!trueCurveDraft)
      previousTruingContext.current = { view: viewMode, seamId: requested?.id, finishing };
    if (finishing) setFinishing(false);
    setSeamMode('none');
    setTechPackOpen(false);
    setViewMode('desktop-only');
    if (!curveMenuOpen || compactTruing)
      requestAnimationFrame(() =>
        trueCurvePanelSlot.current?.querySelector('select')?.focus({ preventScroll: true }),
      );
    setTrueCurveDraft({ seamId: target.id, end: 'start', tangent: 'blend', reach: '25' });
    focusPatternPieces(new Set([target.sideA.pieceId, target.sideB.pieceId]), 0.12);
  }

  function closeCurveTruing() {
    trueCurveFocusedSide.current = undefined;
    const previous = previousTruingContext.current;
    previousTruingContext.current = undefined;
    setTrueCurveDraft(undefined);
    setTrueCurveError('');
    if (previous?.view === 'split' && !narrowViewport) setViewMode(previous.view);
    const seam = previous?.seamId
      ? fixture.seams.findIndex(({ id }) => id === previous.seamId)
      : -1;
    if (seam >= 0) {
      setFinishing(Boolean(previous?.finishing));
      focusSeam(seam);
    }
    requestAnimationFrame(() => {
      const entry =
        seam >= 0
          ? canvasSurface.current?.querySelector<HTMLButtonElement>('[data-true-selected-seam]')
          : undefined;
      (entry ?? curveButton.current)?.focus({ preventScroll: true });
    });
  }

  function changeCurveTruing(changes: Partial<TrueCurveDraft>) {
    setTrueCurveDraft((current) => current && { ...current, ...changes, applied: undefined });
    setTrueCurveError('');
    const next = changes.seamId && truingSeams.find(({ id }) => id === changes.seamId);
    if (next) focusPatternPieces(new Set([next.sideA.pieceId, next.sideB.pieceId]), 0.12);
  }

  function focusCurveTruingSide(index: number) {
    trueCurveFocusedSide.current = index;
    const side = trueCurveProposal?.value?.preview.sides[index];
    if (!side) return;
    focusConnection(
      side.after.flatMap((point) => {
        const shown = pointOnTable({ pieceId: side.pieceId, point });
        return shown ? [shown] : [];
      }),
    );
  }

  function applyCurveTruing() {
    const prepared = trueCurveProposal?.value;
    if (!prepared?.plan || running || importing) return;
    try {
      commitWorkspacePattern(prepared.plan);
      setTrueCurveDraft(
        (draft) =>
          draft && {
            ...draft,
            applied: {
              before: prepared.preview.gapDegrees,
              after: prepared.preview.afterDegrees,
            },
          },
      );
      setTrueCurveError('');
      requestAnimationFrame(() =>
        trueCurvePanelSlot.current?.querySelector('select')?.focus({ preventScroll: true }),
      );
    } catch (reason) {
      setTrueCurveError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function beginCurveTool(mode: CurveMode) {
    selectCanvasTool();
    setLastLineTool(mode);
    setTechPackOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    curvesTool.begin(mode);
  }

  function beginMarkTool(mode: NotchMarkMode, mark?: PatternMark) {
    selectCanvasTool();
    setDrawingMenuOpen(false);
    setTechPackOpen(false);
    if (viewMode === 'mannequin-only' || mark) setViewMode('desktop-only');
    markTool.begin(mode, mark?.id);
    if (mode === 'mark') setMarkToolMenuOpen(true);
    if (mark) {
      selectWorkbenchMark(mark.pieceId, mark.id);
      requestAnimationFrame(() => {
        focusPattern(false, mark.pieceId, true);
        const field =
          notchDock.current?.querySelector<HTMLElement>('input[name="distance"]') ??
          notchDock.current?.querySelector<HTMLElement>('button');
        field?.focus({ preventScroll: true });
      });
    }
  }

  function closeNotchTool() {
    markTool.begin();
    requestAnimationFrame(() => notchToolTrigger.current?.focus({ preventScroll: true }));
  }

  function openInternalLines(id = selectedPieceId ?? fixture.pieces[0]?.pieceId) {
    if (!id || running || importing) return;
    selectCanvasTool();
    setDrawingMenuOpen(false);
    selectPiece(id);
    beginPieceDesk(id, true);
  }

  function beginInternalDrawing(mode: InternalMarkMode, topstitch = false) {
    selectCanvasTool();
    if (mode === 'line' && !topstitch) setLastLineTool('line');
    setDrawingTopstitch(topstitch);
    setDrawingMenuOpen(false);
    setSelectedMarkId(undefined);
    if (viewMode === 'mannequin-only') setViewMode('desktop-only');
    internalDrawing.begin(mode);
  }

  function runDrawingTool(mode: typeof lastDrawingTool) {
    setLastDrawingTool(mode);
    if (mode === 'notch') beginMarkTool(mode);
    else if (mode === 'grainline' || mode === 'cut-fold' || mode === 'drill') beginCanvasSpec(mode);
    else beginInternalDrawing(mode);
  }

  function changeStitchMenuOpen(open: boolean) {
    if (!open && !stitchMenuValidation.valid) {
      setFinishError(false);
      setFinishMessage('Kept the previous stitch settings. Use a value in range to change them.');
    }
    setStitchMenuOpen(open);
  }

  function changeReinforcementMenuOpen(open: boolean) {
    if (!open && invalidReinforcementMenu) {
      const width =
        reinforcementMode === 'tape'
          ? reinforcement.tapeMm
          : reinforcementMode === 'boning'
            ? reinforcement.channelMm
            : reinforcement.bandMm;
      setFinishError(false);
      setFinishMessage('Width kept at ' + width + ' mm. Use a value in range to change it.');
    }
    setReinforcementMenuOpen(open);
  }

  function dismissCanvasToolMenu() {
    const menuClosers: Array<(() => void) | false> = finishing
      ? [
          stitchMenuOpen && (() => changeStitchMenuOpen(false)),
          hardwareMenuOpen && (() => setHardwareMenuOpen(false)),
          reinforcementMenuOpen && (() => changeReinforcementMenuOpen(false)),
          displayMenuOpen && (() => setDisplayMenuOpen(false)),
          finishCheckOpen && (() => setFinishCheckOpen(false)),
          finishKeyOpen && (() => setFinishKeyOpen(false)),
        ]
      : [
          shapeMenuOpen &&
            (() => {
              setShapeMenuOpen(false);
              setShapeHelp(undefined);
            }),
          pointMenuOpen && (() => setPointMenuOpen(false)),
          curveMenuOpen &&
            (() => {
              setCurveMenuOpen(false);
              setCurveHelp(undefined);
            }),
          draftPointMenuOpen && (() => setDraftPointMenuOpen(false)),
          dartMenuOpen && (() => setDartMenuOpen(false)),
          cutMenuOpen && (() => setCutMenuOpen(false)),
          fullnessMenuOpen && (() => setFullnessMenuOpen(false)),
          elasticMenuOpen && (() => setElasticMenuOpen(false)),
          drawingMenuOpen && (() => setDrawingMenuOpen(false)),
          precisionMenuOpen && (() => setPrecisionMenuOpen(false)),
          markToolMenuOpen && (() => setMarkToolMenuOpen(false)),
          sewingMenuOpen && (() => setSewingMenuOpen(false)),
          displayMenuOpen && (() => setDisplayMenuOpen(false)),
        ];
    let dismissed = false;
    for (const close of menuClosers) {
      if (!close) continue;
      close();
      dismissed = true;
    }
    return dismissed;
  }

  function fitContour(pieceId: string) {
    // Leave room for dimension labels outside the fitted outline on phones.
    const shortSide = Math.min(window.innerWidth, window.innerHeight);
    focusPatternPieces(new Set([pieceId]), shortSide <= 360 ? 0.24 : shortSide <= 480 ? 0.2 : shortSide < 600 ? 0.14 : 0.1);
  }

  function activateCurveTool() {
    if (!focusedPiece) return;
    selectCanvasTool();
    beginPieceDesk(focusedPiece.pieceId,false);
  }

  function beginPieceDesk(id: string, internal: boolean) {
    setStartInternal(internal);
    const box = canvasSurface.current?.querySelector<SVGSVGElement>('svg[data-sheet-viewport]')
      ?.viewBox.baseVal;
    beforeContour.current = box && {
      minX: box.x,
      maxX: box.x + box.width,
      minY: -box.y - box.height,
      maxY: -box.y,
    };
    setCurvePieceId(id);
    fitContour(id);
    if (editingCurve)
      canvasSurface.current
        ?.querySelector<SVGElement>('[data-contour-point]')
        ?.focus({ preventScroll: true });
  }

  function setWorkspace(next: boolean) {
    selectCanvasTool();
    setFusingPanelPieceId(undefined);
    setFinishing(next);
    setTechPackOpen(false);
    if (next && viewMode === 'mannequin-only') setViewMode('split');
  }

  function sewingMenuCommand(
    label: string,
    icon: ReactNode,
    hint: string,
    run: () => void,
    disabled = !fixture.pieces.length,
  ) {
    return (
      <Button
        key={label}
        type='button'
        size='xs'
        variant='secondary'
        disabled={disabled}
        title={hint}
        className='min-h-7 w-full text-left!'
        onClick={run}
      >
        <span className='flex items-center gap-2'>
          {icon}
          {label}
        </span>
      </Button>
    );
  }

  const checkSewingLengthTool = (
    <ShirtCanvasTool
      triggerRef={seamLengthCheckButton}
      label='Check sewing length'
      icon={SeamLengthCheckIcon}
      active={seamLengthCheckOpen}
      panelId='lekalo-seam-lengths'
      disabled={toolUnavailable}
      onClick={() => {
        if (seamLengthCheckOpen) {
          closeSeamLengthCheck();
          return;
        }
        selectCanvasTool();
        setTechPackOpen(false);
        setSeamLengthCheckOpen(true);
      }}
    />
  );

  const gradeLengthTool = (
    <ShirtCanvasTool
      triggerRef={gradeLengthButton}
      label='Graded lengths'
      icon={GradeLengthIcon}
      active={gradeLengthsOpen}
      panelId='lekalo-grade-lengths'
      disabled={toolUnavailable || !fixture.pieces.length}
      onClick={() => {
        if (gradeLengthsOpen) {
          closeGradeLengths();
          return;
        }
        selectCanvasTool();
        setSeamMode('none');
        selectGradeLength(selectedPieceId ?? '');
        setGradeLengthDisplay('length');
        setTechPackOpen(false);
        setGradeLengthsOpen(true);
      }}
    />
  );

  // The display menu stays reachable while the tools scroll on narrow sheets.
  const toolsClass =
    'flex min-w-0 gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain overscroll-y-none touch-pan-x touch-pinch-zoom [&>*]:shrink-0 [&_button]:translate-y-0';
  const displayMenu = (
    <ShirtCanvasToolMenu
      label={finishing ? 'View options' : 'Show'}
      icon={<CanvasDisplayIcon />}
      active={false}
      disabled={!finishing && toolUnavailable}
      open={displayMenuOpen}
      onOpenChange={setDisplayMenuOpen}
      width='w-56'
    >
      {finishing ? (
        <FinishViewMenu
          display={display}
          view={finishView}
          unit={canvasUnits}
          checkingLengths={seamLengthCheckOpen}
          onDisplay={changeCanvasDisplay}
          onView={setFinishView}
          onUnit={setCanvasUnits}
          fittingSeamPairs={
            viewMode === 'desktop-only'
              ? undefined
              : {
                  visible: showAllSeams,
                  onChange: (visible) => setSeamMode(visible ? 'all' : 'none'),
                }
          }
        />
      ) : (
        <div className='grid gap-3 max-md:gap-1'>
          <div><WorkbenchRulerUnits unit={canvasUnits} setUnit={setCanvasUnits} /></div>
          <CanvasDisplayMenu
            value={display}
            onChange={changeCanvasDisplay}
            checkingLengths={seamLengthCheckOpen || gradeLengthsOpen}
            seamPairs={{
              visible: showAllSeams,
              onChange: (visible) => setSeamMode(visible ? 'all' : 'none'),
            }}
          />
          <CanvasAnnotationSwitches value={display} onChange={changeCanvasDisplay} />
        </div>
      )}
    </ShirtCanvasToolMenu>
  );
  // The text and annotation layers share the positions for this render and zoom.
  const edgeLabels = new Map<string, { unit: number; labels: ReturnType<typeof patternEdgeLabels> }>();
  function lengthsOnPiece(pieceId: string, unit: number) {
    if (editingCurve && pieceId !== curvePieceId) return [];
    const cached = edgeLabels.get(pieceId);
    if (cached?.unit === unit) return cached.labels;
    const piece = fixture.pieces.find((p) => p.pieceId === pieceId);
    const labels = piece ? patternEdgeLabels({ piece, unit, units: canvasUnits }) : [];
    edgeLabels.set(pieceId, { unit, labels });
    return labels;
  }
  const sheetMarks = createSheetPomLayout(
    (editingCurve ? [] : pieceRows).map((piece) => ({
      pieceId: piece.identity.pieceId,
      transform: cadTablePieceRigidTransformV1(piece),
      rotationDegrees: piece.rotationDegrees,
      text: (unit) => {
        const id = piece.identity.pieceId;
        const labels = display.lengths && !dockedTechPack ? lengthsOnPiece(id, unit) : [];
        const name = display.text && displayedPieceFeatures.get(piece.identity.key)?.pieceLabel;
        const ring = cuttingOutlines.get(id) ?? piece.sourceMaterialRings[0];
        return name && ring?.length ? [...labels, { label: name, at: labelAnchor(ring) }] : labels;
      },
      entries: visiblePomPaths.get(piece.identity.pieceId)?.filter(({ pom }) => showsAnnotation(pom.id)) ?? [],
    })),
    activeAnnotation,
  );
  const patternTools = (
    <div
      key='pattern'
      ref={bindToolWheel}
      className={`${toolsClass} ${
        allowanceOpen ? '@max-[40rem]:[&>*:not([aria-controls=lekalo-seam-allowance])]:hidden' : ''
      }`}
    >
      <ShirtCanvasTool
        label='Edit'
        icon={CursorArrowIcon}
        help={
          <span className='block max-w-64 text-left'>
            <strong className='block'>
              Edit{keyboardHints && <kbd> V</kbd>}
            </strong>
            {keyboardHints
              ? 'Drag to move. Shift-click to select more. Use Edit contour for points and curves.'
              : 'Drag to move. Select multiple pieces in Tools → Form.'}
          </span>
        }
        active={
          !allowanceOpen &&
          !editingPattern &&
          !editingCurve &&
          !shapes.mode &&
          !addPoint.active &&
          !curvesTool.mode &&
          !draftPoint.active &&
          !dartTool.mode &&
          !cutTool.mode &&
          !elastic.mode &&
          !fullness.mode &&
          !canvasSew.mode &&
          !walkPattern.active &&
          !measure.active &&
          !arranging &&
          !canvasSpecs.mode &&
          !canvasPan &&
          !togglePick &&
          !internalDrawing.mode
        }
        onClick={selectCanvasTool}
      />
      <GenericPopover
        open={shapeMenuOpen}
        onOpenChange={(open) => {
          if (open && !shapes.mode && !outlineDrawing.mode) {
            if (lastShape === 'pen') beginOutline();
            else beginShape(lastShape);
          }
          setShapeMenuOpen(open);
          if (!open) setShapeHelp(undefined);
        }}
        noTail
        className='w-56'
        triggerTooltip={shapeMenuOpen ? undefined : 'Shape'}
        openElement={
          <span className='relative flex items-center justify-center'>
            <ShapeToolIcon shape={lastShape} />
            <ChevronDownIcon
              width={8}
              height={8}
              className='absolute -right-2 -bottom-1'
              aria-hidden
            />
          </span>
        }
        triggerProps={{
          'aria-label': 'Shape',
          disabled: toolUnavailable,
          className: buttonVariants({
            variant: shapeMenuOpen || shapes.mode || outlineDrawing.mode ? 'main' : 'secondary',
            size: 'xs',
            className: canvasToolClass,
          }),
        }}
      >
        <div role='group' aria-label='Shape tools' className='flex flex-col gap-1'>
          {(
            [
              [
                'pen',
                'Pen',
                'P',
                keyboardHints
                  ? 'Click for corners, drag for curves. Click the start or press Enter to close.'
                  : 'Tap for corners. Drag for curves. Tap the start to close.',
              ],
              [
                'rectangle',
                'Rectangle',
                'R',
                'Drag a box or tap for size.',
              ],
              [
                'circle',
                'Circle',
                'C',
                'Drag out or tap for radius.',
              ],
              [
                'ellipse',
                'Ellipse',
                'H',
                'Drag a box or tap for size.',
              ],
            ] as const
          ).map(([shape, label, key, help]) => (
            <div key={shape}>
              <div className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1'>
                <Button
                  type='button'
                  size='xs'
                  variant={
                    (shape === 'pen' ? outlineDrawing.mode : shapes.mode === shape)
                      ? 'main'
                      : 'secondary'
                  }
                  className='min-h-8 text-left!'
                  aria-label={label}
                  aria-keyshortcuts={key}
                  onClick={() => (shape === 'pen' ? beginOutline() : beginShape(shape))}
                >
                  <span className='flex items-center gap-2 whitespace-nowrap'>
                    <ShapeToolIcon shape={shape} />
                    {label}
                  </span>
                </Button>
                <ToolHelp label={label} shortcut={key} expanded={shapeHelp === shape} onToggle={() => setShapeHelp(shapeHelp === shape ? undefined : shape)} />
              </div>
              {shapeHelp === shape && <p className='px-1.5 py-1.5 text-micro'>{help}</p>}
            </div>
          ))}
        </div>
      </GenericPopover>
      <GenericPopover
        open={pointMenuOpen}
        triggerRef={addPointButton}
        contentProps={{ onCloseAutoFocus: (event) => focusPrecisionAfterClose(event, 'point') }}
        onOpenChange={(open) => {
          if (open && !addPoint.active) beginAddPoint(true);
          else if (open) setPointMenuOpen(true);
          else setPointMenuOpen(false);
        }}
        noTail
        className='w-52'
        triggerTooltip={pointMenuOpen ? undefined : 'Add point'}
        openElement={
          <span className='relative flex items-center justify-center'>
            <span
              className='grid size-5 place-items-center  border border-current'
              aria-hidden
            >
              <PlusIcon width={12} height={12} />
            </span>
            <ChevronDownIcon
              width={8}
              height={8}
              className='absolute -right-2 -bottom-1'
              aria-hidden
            />
          </span>
        }
        triggerProps={{
          'aria-label': 'Add point',
          'aria-keyshortcuts': 'A',
          disabled: toolUnavailable,
          className: buttonVariants({
            variant: addPoint.active ? 'main' : 'secondary',
            size: 'xs',
            className: canvasToolClass,
          }),
        }}
      >
        <div className='space-y-2' aria-label='Add point options'>
          <div className='flex items-center justify-between text-micro font-bold'>
            <span>Add point</span>
            <ToolHelp label='Add point' shortcut='A' expanded={pointHelp} onToggle={() => setPointHelp((visible) => !visible)} />
          </div>
          {pointHelp && (
            <Text component='p' size='micro'>
              {keyboardHints
                ? 'Hover over an edge and type a distance. O swaps ends.'
                : 'Tap an edge to add a point. Drag to draw a line.'}
            </Text>
          )}
          {!keyboardHints && (
            <Button
              type='button'
              variant={addPoint.byDistance ? 'main' : 'secondary'}
              size='xs'
              className='min-h-7 w-full text-left!'
              aria-pressed={addPoint.byDistance}
              onClick={() => {
                addPoint.setByDistance(!addPoint.byDistance);
                setPointMenuOpen(false);
              }}
            >
              Point by distance
            </Button>
          )}
          <div role='group' aria-label='New lines' className='space-y-1'>
            <Text component='p' size='micro'>
              New lines
            </Text>
            {(
              [
                ['guide', 'Guideline'],
                ['pattern', 'Pattern line'],
              ] as const
            ).map(([kind, label]) => (
              <Button
                key={kind}
                type='button'
                size='xs'
                variant={addPoint.kind === kind ? 'main' : 'secondary'}
                className='min-h-7 w-full text-left!'
                aria-pressed={addPoint.kind === kind}
                onClick={() => {
                  addPoint.setByDistance(false);
                  addPoint.setKind(kind);
                  setPointMenuOpen(false);
                }}
              >
                <span className='flex items-center gap-2'>
                  {kind === 'guide' ? (
                    <DotsHorizontalIcon width={16} height={16} aria-hidden />
                  ) : (
                    <LineToolIcon tool='line' />
                  )}
                  <span className='grow'>{label}</span>
                  {addPoint.kind === kind && <CheckIcon width={14} height={14} aria-hidden />}
                </span>
              </Button>
            ))}
          </div>
          <Button
            type='button'
            variant='secondary'
            size='xs'
            className='min-h-7 w-full text-left!'
            onClick={() => beginPrecision('divide', 'point')}
          >
            Divide equally
          </Button>
          <div className='flex items-center gap-2 border-t border-borderColor pt-2'>
            <svg
              viewBox='0 0 18 18'
              width={16}
              height={16}
              fill='none'
              stroke='currentColor'
              strokeWidth='1.3'
              aria-hidden
            >
              <path d='M16 5H2l3-3M2 5l3 3m-3 5h14l-3-3m3 3-3 3' />
            </svg>
            <div className='grow [&>div]:flex-row-reverse [&>div]:items-center [&>div]:gap-1 [&_label]:text-micro'>
              <ToggleSwitch
                label='From end'
                checked={addPoint.reverse}
                onCheckedChange={addPoint.setReverse}
              />
            </div>
          </div>
        </div>
      </GenericPopover>
      <GenericPopover
        open={precisionMenuOpen}
        onOpenChange={setPrecisionMenuOpen}
        triggerRef={precisionButton}
        contentProps={{
          onCloseAutoFocus: (event) => {
            if (enteringBackWidth.current) {
              enteringBackWidth.current = false;
              event.preventDefault();
              backWidth.focus();
              return;
            }
            if (enteringShoulderBalance.current) {
              enteringShoulderBalance.current = false;
              event.preventDefault();
              shoulderBalance.focus();
              return;
            }
            if (!enteringPointBinding.current) return focusPrecisionAfterClose(event, 'precision');
            enteringPointBinding.current = false;
            event.preventDefault();
            bindingTool.focus();
          },
        }}
        title='Precision'
        triggerTooltip={precisionMenuOpen ? undefined : 'Precision'}
        triggerProps={{
          'aria-label': 'Precision',
          disabled: toolUnavailable || !fixture.pieces.length,
          className: buttonVariants({
            variant: precision.mode || bindingTool.active ? 'main' : 'secondary',
            size: 'xs',
            className: canvasToolClass,
          }),
        }}
        openElement={
          <svg
            width={18}
            height={18}
            viewBox='0 0 18 18'
            aria-hidden
            fill='none'
            stroke='currentColor'
            strokeWidth='1.3'
          >
            <path d='M2 14 14 2l2 2L4 16ZM11 5l1 1m-4 2 1 1m-4 2 1 1' />
          </svg>
        }
      >
        <div className='grid gap-1'>
          {precisionTools.map(([mode, label]) => (
            <Button
              type='button'
              key={mode}
              size='xs'
              variant={precision.mode === mode ? 'main' : 'secondary'}
              className='min-h-7 w-full justify-start'
              onClick={() => beginPrecision(mode)}
            >
              {label}
            </Button>
          ))}
          <Button
            type='button'
            size='xs'
            variant={bindingTool.active ? 'main' : 'secondary'}
            className='min-h-7 w-full justify-start'
            onClick={() => beginPointBinding()}
          >
            Link point
          </Button>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={!shoulderBalance.choices.length}
            className='min-h-7 w-full justify-start'
            onClick={() => beginShoulderBalance()}
          >
            Shoulder balance
          </Button>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={!backWidth.available}
            className='min-h-7 w-full justify-start'
            onClick={() => beginBackWidth()}
          >
            Local back width
          </Button>
          {sourceFixture.panelLayout?.stage?.unit && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              className='min-h-7 w-full justify-start'
              onClick={() => beginCollarUnit()}
            >
              Collar unit
            </Button>
          )}
        </div>
      </GenericPopover>
      <GenericPopover
        open={curveMenuOpen}
        triggerRef={curveButton}
        contentProps={{
          onCloseAutoFocus: (event) => {
            if (!enteringTrueCurve.current) return;
            enteringTrueCurve.current = false;
            event.preventDefault();
            trueCurvePanelSlot.current?.querySelector('select')?.focus({ preventScroll: true });
          },
        }}
        onOpenChange={(open) => {
          if (open && !trueCurveDraft && !curvesTool.mode && internalDrawing.mode !== 'line') {
            if (lastLineTool === 'line') beginInternalDrawing('line');
            else beginCurveTool(lastLineTool);
          }
          setCurveMenuOpen(open);
          if (!open) setCurveHelp(undefined);
        }}
        noTail
        className='w-56'
        triggerTooltip={curveMenuOpen ? undefined : 'Curves'}
        openElement={
          <span className='relative flex items-center justify-center'>
            <LineToolIcon tool={lastLineTool} />
            <ChevronDownIcon
              width={8}
              height={8}
              className='absolute -right-2 -bottom-1'
              aria-hidden
            />
          </span>
        }
        triggerProps={{
          'aria-label': 'Curves',
          disabled: toolUnavailable,
          className: buttonVariants({
            variant:
              curveMenuOpen || curvesTool.mode || trueCurveDraft || internalDrawing.mode === 'line'
                ? 'main'
                : 'secondary',
            size: 'xs',
            className: canvasToolClass,
          }),
        }}
      >
        <div role='group' aria-label='Curve tools' className='space-y-1'>
          {(
            [
              [
                'line',
                'Internal line',
                'L',
                keyboardHints
                  ? 'Select the start to close. Press Enter to leave open.'
                  : 'Tap the start to close. Use Finish line to leave open.',
              ],
              [
                'french',
                'French curve',
                'F',
                'Pick both ends on one piece. Add points to shape the curve, then apply.',
              ],
              [
                'curve',
                'Curve',
                'B',
                'Drag an edge to bend it. Adjust with the handles.',
              ],
            ] as const
          ).map(([mode, label, key, help]) => (
            <div key={mode}>
              <div className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1'>
                <Button
                  type='button'
                  size='xs'
                  variant={
                    (mode === 'line' ? internalDrawing.mode === 'line' : curvesTool.mode === mode)
                      ? 'main'
                      : 'secondary'
                  }
                  className='min-h-8 text-left!'
                  aria-label={label}
                  aria-keyshortcuts={key}
                  onClick={() =>
                    mode === 'line' ? beginInternalDrawing('line') : beginCurveTool(mode)
                  }
                >
                  <span className='flex items-center gap-2 whitespace-nowrap'>
                    <LineToolIcon tool={mode} />
                    {label}
                  </span>
                </Button>
                <ToolHelp label={label} shortcut={key} expanded={curveHelp === mode} onToggle={() => setCurveHelp(curveHelp === mode ? undefined : mode)} />
              </div>
              {curveHelp === mode && <p className='px-1.5 py-1.5 text-micro'>{help}</p>}
            </div>
          ))}
          <Button
            type='button'
            size='xs'
            variant={trueCurveDraft ? 'main' : 'secondary'}
            className='min-h-8 w-full text-left!'
            onClick={() => beginCurveTruing()}
            disabled={!truingSeams.length}
          >
            True at seam
          </Button>
        </div>
        {lastLineTool === 'french' && (
          <div className='mt-2 space-y-2 border-t border-borderColor pt-2'>
            <Text component='p' size='micro'>
              French curve
            </Text>
            {curvesTool.hasEnds ? (
              <div className='space-y-2 text-micro'>
                {(
                  [
                    ['Start', curvesTool.startMode, curvesTool.setStartMode],
                    ['End', curvesTool.endMode, curvesTool.setEndMode],
                  ] as const
                ).map(([label, mode, onChange]) => (
                  <div key={label} role='group' aria-label={label} className='space-y-1'>
                    <span>{label}</span>
                    {(
                      [
                        ['square', 'Square to edge'],
                        ['smooth', 'Smooth with edge'],
                        ['free', 'Free'],
                      ] as const satisfies readonly (readonly [CurveEnd, string])[]
                    ).map(([value, name]) => (
                      <Button
                        key={value}
                        type='button'
                        size='xs'
                        variant={mode === value ? 'main' : 'secondary'}
                        aria-pressed={mode === value}
                        className='min-h-6 w-full text-left!'
                        onClick={() => onChange(value)}
                      >
                        {name}
                      </Button>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <Text component='p' size='micro'>
                Pick the start and end to set how the curve leaves each edge.
              </Text>
            )}
            <Button
              type='button'
              size='xs'
              role='switch'
              aria-checked={curvesTool.showComb}
              variant={curvesTool.showComb ? 'main' : 'secondary'}
              className='min-h-7 w-full text-left!'
              onClick={() => curvesTool.setShowComb((visible) => !visible)}
            >
              <span className='flex items-center gap-2'>
                <svg
                  viewBox='0 0 18 18'
                  width={16}
                  height={16}
                  fill='none'
                  stroke='currentColor'
                  strokeWidth='1.3'
                  aria-hidden
                >
                  <path d='M1 4c4-5 7 5 16 0M1 9c4-5 7 5 16 0M1 14c4-5 7 5 16 0' />
                </svg>
                Curvature comb
              </span>
            </Button>
          </div>
        )}
      </GenericPopover>
      <GenericPopover
        open={draftPointMenuOpen}
        onOpenChange={(open) => {
          if (open && !draftPoint.active) beginDraftPoint(true);
          else if (open) setDraftPointMenuOpen(true);
          else setDraftPointMenuOpen(false);
        }}
        noTail
        className='w-52'
        triggerTooltip={draftPointMenuOpen ? undefined : 'Draft point'}
        openElement={
          <span className='relative flex items-center justify-center'>
            <DraftPointIcon />
            <ChevronDownIcon
              width={8}
              height={8}
              className='absolute -right-2 -bottom-1'
              aria-hidden
            />
          </span>
        }
        triggerProps={{
          'aria-label': 'Draft point',
          'aria-keyshortcuts': 'K',
          disabled: toolUnavailable,
          className: buttonVariants({
            variant: draftPoint.active ? 'main' : 'secondary',
            size: 'xs',
            className: canvasToolClass,
          }),
        }}
      >
        <DraftPointMenu
          kind={draftPoint.kind}
          guidelines={draftPoint.guidelines}
          onPickLocation={!keyboardHints ? () => {
            draftPoint.setPickLocation(true);
            setDraftPointMenuOpen(false);
          } : undefined}
          onSheet={() => {
            draftPoint.createSheet(
              canvasSurface.current?.querySelector<SVGSVGElement>('svg[data-sheet-viewport]'),
            );
            setDraftPointMenuOpen(false);
          }}
          onKind={(kind) => {
            draftPoint.setKind(kind);
            setDraftPointMenuOpen(false);
          }}
          onGuidelines={draftPoint.setGuidelines}
        />
      </GenericPopover>
      <ShirtCanvasToolMenu
        label={dartTool.last === 'edge' ? 'Dart' : 'Fish-eye dart'}
        keys='D Y'
        icon={<DartIcon kind={dartTool.last} />}
        active={Boolean(dartTool.mode)}
        disabled={toolUnavailable}
        open={dartMenuOpen}
        onOpenChange={setDartMenuOpen}
        onActivate={() => beginDart(dartTool.last)}
        width='w-64'
      >
        <DartMenu
          mode={dartTool.mode ?? dartTool.last}
          style={dartTool.style}
          width={dartTool.edgeWidth}
          onMode={beginDart}
          onStyle={dartTool.setStyle}
          profile={dartTool.profile}
          onProfile={dartTool.setProfile}
          onWidth={dartTool.setEdgeWidth}
        />
        {!keyboardHints && (
          <Button type='button' size='xs' className='mt-1 min-h-8 w-full'
            variant={dartTool.noSnap ? 'main' : 'secondary'} aria-pressed={dartTool.noSnap}
            onClick={() => dartTool.setNoSnap(!dartTool.noSnap)}>
            No snap
          </Button>
        )}
      </ShirtCanvasToolMenu>
      <ShirtCanvasToolMenu
        label='Cut'
        keys='X'
        icon={<CutIcon mode={cutTool.last} />}
        active={Boolean(cutTool.mode)}
        disabled={toolUnavailable}
        open={cutMenuOpen}
        onOpenChange={setCutMenuOpen}
        onActivate={() => beginCut(cutTool.last)}
        width='w-60'
      >
        <CutMenu active={cutTool.mode ?? cutTool.last} onMode={beginCut} />
      </ShirtCanvasToolMenu>
      <ShirtCanvasToolMenu
        label={
          fullness.last === 'spread' ? 'Spread' : fullness.last === 'gather' ? 'Gather' : 'Pleat'
        }
        keys={finishing ? undefined : 'S J I'}
        icon={<FullnessIcon kind={fullness.last} />}
        active={Boolean(fullness.mode)}
        disabled={toolUnavailable}
        open={fullnessMenuOpen}
        triggerRef={fullnessButton}
        onOpenChange={setFullnessMenuOpen}
        onActivate={() => beginFullness(fullness.last)}
        width='w-52'
      >
        <FullnessMenu
          active={fullness.mode ?? fullness.last}
          slashes={fullness.placement}
          opening={fullness.opening}
          shortcuts={!finishing}
          onMode={beginFullness}
          onSlashes={fullness.setPlacement}
          onOpening={fullness.setOpening}
          onBackWidth={backWidth.available ? () => beginBackWidth('fullness') : undefined}
        />
      </ShirtCanvasToolMenu>
      {collarFall.available && (
        <ShirtCanvasTool
          label='collar fall'
          icon={CollarFallIcon}
          active={collarFall.present}
          disabled={toolUnavailable}
          onClick={collarFall.toggle}
        />
      )}
      <ShirtCanvasToolMenu
        label={elastic.last === 'elastic' ? 'Elastic' : 'Shirring'}
        keys='E'
        icon={<ElasticIcon mode={elastic.last} />}
        active={Boolean(elastic.mode)}
        disabled={toolUnavailable}
        open={elasticMenuOpen}
        onOpenChange={setElasticMenuOpen}
        onActivate={() => beginElastic(elastic.last)}
        width='w-48'
      >
        <ElasticMenu active={elastic.mode ?? elastic.last} onMode={beginElastic} />
      </ShirtCanvasToolMenu>
      <ShirtCanvasTool
        label='Place'
        icon={DimensionsIcon}
        active={arranging}
        disabled={toolUnavailable}
        onClick={() => {
          selectCanvasTool();
          if (acceptedCloth) discardFitting();
          if (viewMode === 'desktop-only') {
            const width = canvasSurface.current?.closest(
              'section[data-cad-workbench-split-shell-v1]',
            )?.clientWidth;
            setViewMode((width ?? window.innerWidth) < 720 ? 'mannequin-only' : 'split');
          }
          setArranging(true);
          draft.setTool('move');
        }}
      />
      <GenericPopover
        open={drawingMenuOpen}
        triggerRef={drawingButton}
        contentProps={{
          onCloseAutoFocus: (event) => {
            if (!enteringFacing.current) return;
            enteringFacing.current = false;
            event.preventDefault();
            facingTool.focus();
          },
        }}
        onOpenChange={(open) => {
          if (
            open &&
            !internalDrawing.mode &&
            !constructionMarkModes.some((mode) => mode === canvasSpecs.mode) &&
            fixture.pieces.length
          )
            runDrawingTool(lastDrawingTool);
          setDrawingMenuOpen(open);
        }}
        noTail
        triggerTooltip='Drawing'
        openElement={<Pencil1Icon width={18} height={18} aria-hidden />}
        triggerProps={{
          'aria-label': 'Drawing',
          disabled: toolUnavailable,
          className: buttonVariants({
            variant:
              drawingMenuOpen ||
              facingTool.active ||
              internalDrawing.mode ||
              constructionMarkModes.some((mode) => mode === canvasSpecs.mode) ||
              markMode
                ? 'main'
                : 'secondary',
            size: 'xs',
            className: canvasToolClass,
          }),
        }}
      >
        <div role='group' aria-label='Drawing tools' className='grid w-56 gap-1'>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className='min-h-8 w-full text-left!'
            disabled={running || importing || !fixture.pieces.length}
            onClick={() => openInternalLines()}
          >
            Edit internal lines
          </Button>
          {(
            [
              ['line', 'Internal line', <LineToolIcon key='line' tool='line' />],
              ['curve', 'Smooth internal line', <LineToolIcon key='curve' tool='curve' />],
              [
                'polygon',
                'Internal polygon',
                <svg
                  key='polygon'
                  viewBox='0 0 18 18'
                  width={18}
                  height={18}
                  fill='none'
                  stroke='currentColor'
                  strokeWidth='1.5'
                  aria-hidden
                >
                  <path d='M3 14 4 5l8-2 3 7-5 5Z' />
                </svg>,
              ],
              [
                'rectangle',
                'Internal rectangle',
                <ShapeToolIcon key='rectangle' shape='rectangle' />,
              ],
              ['ellipse', 'Internal ellipse', <ShapeToolIcon key='ellipse' shape='ellipse' />],
            ] as const
          ).map(([mode, label, icon]) => (
            <Button
              key={mode}
              type='button'
              size='xs'
              variant={internalDrawing.mode === mode ? 'main' : 'secondary'}
              aria-pressed={internalDrawing.mode === mode}
              disabled={!fixture.pieces.length}
              className='min-h-7 w-full text-left!'
              onClick={() => runDrawingTool(mode)}
            >
              <span className='flex items-center gap-2'>
                {icon}
                {label}
              </span>
            </Button>
          ))}
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={!fixture.pieces.length}
            className='min-h-7 w-full text-left!'
            onClick={() => beginFacingTool()}
          >
            <span className='flex items-center gap-2'>
              <SeamFinishIcon />
              Facing from edge
            </span>
          </Button>
          {focusedDraftGrade && focusedPiece && (
            <Button
              type='button'
              size='xs'
              variant={sewingContourPiece ? 'main' : 'secondary'}
              className='min-h-7 w-full text-left!'
              onClick={() => {
                beginInternalDrawing('polygon');
                setSewingContourPiece(focusedPiece.pieceId);
              }}
            >
              <span className='flex items-center gap-2'>
                <SeamFinishIcon />
                Draw sewing contour
              </span>
            </Button>
          )}
          <div className='mt-1 grid gap-1 border-t border-hairline pt-2'>
            {(
              [
                ['grainline', 'Grainline', 'M9 2v14M6 5l3-3 3 3M6 13l3 3 3-3'],
                ['cut-fold', 'Cut on fold', 'M9 2v3m0 2v4m0 2v3M3 5v8h2m10-8v8h-2'],
                ['notch', 'Notch', 'M2 5h4l3 5 3-5h4M2 14h14'],
                ['drill', 'Drill mark', 'M9 2v4m0 6v4M2 9h4m6 0h4M7 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0'],
              ] as const
            ).map(([mode, label, path]) => (
              <Button
                key={mode}
                type='button'
                size='xs'
                disabled={!fixture.pieces.length}
                variant={
                  (mode === 'notch' ? markTool.mode === mode : canvasSpecs.mode === mode)
                    ? 'main'
                    : 'secondary'
                }
                aria-pressed={mode === 'notch' ? markTool.mode === mode : canvasSpecs.mode === mode}
                className='min-h-7 w-full text-left!'
                onClick={() => runDrawingTool(mode)}
              >
                <span className='flex items-center gap-2'>
                  <svg
                    viewBox='0 0 18 18'
                    width={18}
                    height={18}
                    fill='none'
                    stroke='currentColor'
                    strokeWidth='1.5'
                    strokeLinejoin='round'
                    aria-hidden
                  >
                    <path d={path} />
                  </svg>
                  {label}
                </span>
              </Button>
            ))}
          </div>
        </div>
      </GenericPopover>
      <ShirtCanvasToolMenu
        label='Notch and Mark'
        triggerRef={notchToolTrigger}
        keys='N / M'
        icon={<NotchMarkIcon mode={markTool.last} />}
        active={Boolean(markTool.mode)}
        disabled={toolUnavailable || !fixture.pieces.length}
        open={markToolMenuOpen}
        onOpenChange={(open) => {
          // Notch replaces this trigger with its own dock. A hidden popover
          // would consume the first tap on the pattern to dismiss itself.
          if (open && !markTool.mode) beginMarkTool(markTool.last);
          else setMarkToolMenuOpen(open);
        }}
        width='w-52'
      >
        <div role='group' aria-label='Notch and Mark tools' className='grid gap-1'>
          {(['notch', 'mark'] as const).map((mode) => (
            <Button
              key={mode}
              type='button'
              size='xs'
              variant={markTool.last === mode ? 'main' : 'secondary'}
              aria-pressed={markTool.mode === mode}
              onClick={() => beginMarkTool(mode)}
            >
              <span className='flex w-full items-center gap-2'>
                <NotchMarkIcon mode={mode} />
                <span className='grow text-left'>
                  {mode === 'notch' ? 'Notch' : 'Mark'}
                </span>
                {keyboardHints && <kbd>{mode === 'notch' ? 'N' : 'M'}</kbd>}
              </span>
            </Button>
          ))}
          {markTool.last === 'mark' && markTool.settings}
        </div>
      </ShirtCanvasToolMenu>
      <ShirtCanvasTool
        label='Measure'
        icon={MeasureIcon}
        active={measure.active}
        disabled={toolUnavailable}
        help={
          <span className='block max-w-56'>
            Measure{keyboardHints && <kbd> T</kbd>}. Pick two points. Extend line adds a point. Other way round switches paths.
          </span>
        }
        onClick={() => beginMeasure()}
      />
      {gradeLengthTool}
      {sizeRangeAvailable && (
        <ShirtCanvasTool
          triggerRef={sizeRangeButton}
          label='Size range'
          icon={RulerSquareIcon}
          active={sizeRangeOpen}
          panelId='lekalo-size-range'
          disabled={toolUnavailable}
          onClick={() => beginSizeRange()}
        />
      )}

      <ShirtCanvasTool
        triggerRef={allowanceButton}
        label='Seam allowance'
        icon={AllowanceIcon}
        active={Boolean(allowanceTool)}
        panelId='lekalo-seam-allowance'
        disabled={toolUnavailable || !fixture.pieces.length}
        onClick={() => {
          if (allowanceTool) {
            closeAllowanceTool();
            return;
          }
          selectCanvasTool();
          setTechPackOpen(false);
          setSeamMode('none');
          setAllowanceTool({ pieceId: selectedPieceId, scope: 'piece' });
          if (selectedPieceId) focusPattern(false, selectedPieceId, true);
        }}
      />
      <ShirtCanvasToolMenu
        label='Sewing'
        keys='W'
        icon={<SewIcon mode={canvasSew.last} />}
        active={Boolean(canvasSew.mode || sewingMode || layerGuideOpen || fastenerTool.active)}
        disabled={toolUnavailable}
        open={sewingMenuOpen}
        onOpenChange={setSewingMenuOpen}
        onActivate={() => beginCanvasSewing(canvasSew.last)}
        width='w-56'
      >
        <SewMenu mode={canvasSew.last} onMode={beginCanvasSewing}>
          <div className='max-h-[55vh] space-y-3 overflow-y-auto border-t border-borderColor pt-2'>
            <div role='group' aria-label='Assembly' className='grid gap-1'>
              <Text component='p' size='micro' className='text-labelColor'>
                Assembly
              </Text>
              <input ref={seamArchive} type='file' accept='.zip' className='sr-only'
                aria-label='Confirmed seam project' onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void restoreConfirmedSeams(file);
                }} />
              {sewingMenuCommand(
                'Reuse confirmed seams',
                <SewIcon mode='whole' />,
                'Import confirmed seam roles from a matching project ZIP.',
                () => seamArchive.current?.click(),
                running || importing || !fixture.pieces.length,
              )}
              {sewingMenuCommand(
                'Join layers',
                <SewIcon mode='whole' />,
                'Join points on two existing layers so they stay together.',
                () => {
                  selectCanvasTool();
                  setLayerGuideOpen(true);
                  setViewMode('desktop-only');
                },
                fixture.pieces.length < 2,
              )}
            </div>
            <div role='group' aria-label='Finishing' className='grid gap-1'>
              <Text component='p' size='micro' className='text-labelColor'>
                Finishing
              </Text>
              {sewingMenuCommand(
                'Topstitch along edge',
                <StitchFinishIcon mode='topstitch' />,
                'Pick two edge points for offset stitching.',
                () => beginCanvasSpec('topstitch-edge'),
              )}
              {sewingMenuCommand(
                'Draw topstitch',
                <StitchFinishIcon mode='stitch-line' />,
                'Draw a stitch line inside one piece.',
                () => beginInternalDrawing('line', true),
              )}
              {sewingMenuCommand(
                'Pair button and buttonhole',
                <ButtonFinishIcon />,
                'Pick the button position, then its matching buttonhole.',
                () => {
                  selectCanvasTool();
                  if (viewMode === 'mannequin-only') setViewMode('desktop-only');
                  fastenerTool.begin(true);
                },
              )}
            </div>
            <div role='group' aria-label='3D fitting' className='grid gap-1'>
              <Text component='p' size='micro' className='text-labelColor'>
                3D fitting
              </Text>
              {(
                [
                  [
                    undefined,
                    'Pin point',
                    'M11 3a3 3 0 0 1 4 4l-3 3v3h-3l-5 5m5-5v-3l2-3Z',
                    'Hold one point during fitting.',
                  ],
                  [
                    'box',
                    'Pin rectangle',
                    'M3 4h12v10H3zM6 7h6m-6 4h6',
                    'Drag a rectangle to hold the fabric inside it.',
                  ],
                  [
                    'lasso',
                    'Pin lasso',
                    'M3 12c-3-7 11-11 13-4 2 6-7 9-11 5l-2 3',
                    'Draw around the area to hold during fitting.',
                  ],
                  [
                    'piece',
                    'Pin whole piece',
                    'M3 5 7 3h4l4 2 2 4-4 2v5H5v-5l-4-2Z',
                    'Hold the entire piece during fitting.',
                  ],
                ] as const
              ).map(([scope, label, icon, hint]) =>
                sewingMenuCommand(
                  label,
                  <svg
                    viewBox='0 0 18 18'
                    width={18}
                    height={18}
                    fill='none'
                    stroke='currentColor'
                    strokeWidth='1.4'
                    strokeLinejoin='round'
                    aria-hidden
                  >
                    <path d={icon} />
                  </svg>,
                  hint,
                  () => beginCanvasSpec('pin', scope),
                ),
              )}
              {patternMarks.some(({ mode }) => mode === 'pin') && (
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  disabled={running || importing}
                  onClick={() => {
                    writePatternMarks(patternMarks.filter(({ mode }) => mode !== 'pin'));
                    setSewingMenuOpen(false);
                  }}
                >
                  Remove all pins
                </Button>
              )}
            </div>
          </div>
        </SewMenu>
      </ShirtCanvasToolMenu>
      {checkSewingLengthTool}
      <ShirtCanvasTool
        label='Waistband'
        icon={EdgeFinishIcon}
        active={finishTool === 'waistband'}
        disabled={toolUnavailable}
        onClick={() => setFinishLibrary('Waistbands')}
      />
    </div>
  );

  const editedStitches = editStitchGroup
    ? patternMarks.filter(
        ({ id, stitchFinish }) => (stitchFinish?.groupId ?? id) === editStitchGroup,
      )
    : [];
  const editEdgeStitchRows = Boolean(
    editedStitches.length &&
      !editStitchGroup?.startsWith('waistband:') &&
      editedStitches.every((mark) => mark.mode === 'topstitch-edge'),
  );
  const stitchDialogMode = quiltPieceId
    ? 'quilting'
    : stitchDialogDraft?.finish.technique === 'Bartack'
      ? 'bartack'
      : stitchDialogDraft?.finish.technique === 'Stitch line'
        ? 'stitch-line'
        : 'topstitch';

  const stitchHint = {
    topstitch: 'Tap a seam or free edge.',
    'stitch-line': 'Draw a stitch line inside a piece.',
    bartack: 'Tap inside a piece.',
    quilting: keyboardHints ? 'Point to a piece for a preview.' : 'Tap a piece to quilt it.',
  }[lastStitchMode];
  const hardwareHint =
    hardwareMode === 'lacing'
      ? 'Pick the first free edge.'
      : 'Tap fabric to place ' + hardwarePreset.kind.toLowerCase() + '.';
  const reinforcementHint = {
    interfacing: 'Tap a piece or drag along an edge.',
    tape: 'Tap an edge or drag a span.',
    boning: keyboardHints ? 'Draw the channel. Press Enter to finish.' : 'Draw the channel, then tap Finish line.',
  }[reinforcementMode];

  const finishingTools = (
    <div
      key='finishing'
      ref={bindToolWheel}
      className={toolsClass + ' items-center'}
    >
      <ShirtCanvasTool
        label='Pick'
        icon={CursorArrowIcon}
        active={
          !canvasPan &&
          !finishTool &&
          !walkPattern.active &&
          !foldTool.active &&
          !preFold.active &&
          !iron.active &&
          !pieceMesh.active
        }
        disabled={toolUnavailable}
        help={
          <span className='block max-w-56'>
            Pick{keyboardHints && <kbd> V</kbd>}. Choose an edge or a finish to see its properties.
          </span>
        }
        onClick={() => selectCanvasTool()}
      />
      <ShirtCanvasTool
        label='Walk Pattern'
        icon={WalkPatternIcon}
        active={walkPattern.active}
        disabled={toolUnavailable}
        onClick={beginWalkPattern}
      />
      <ShirtCanvasTool
        label='Seam'
        icon={SeamFinishIcon}
        active={finishTool === 'seam'}
        disabled={toolUnavailable}
        help={
          <span className='block max-w-56'>
            Seam{keyboardHints && <kbd> S</kbd>}. Pick a finish, then a sewn edge.
          </span>
        }
        onClick={() => showSeamFinishLibrary()}
      />
      <ShirtCanvasToolMenu
        label='Stitches'
        triggerRef={stitchToolTrigger}
        keys='T / L / B / U'
        icon={<StitchFinishIcon mode={lastStitchMode} />}
        active={Boolean(
          finishTool && ['topstitch', 'stitch-line', 'bartack', 'quilting'].includes(finishTool),
        )}
        disabled={toolUnavailable}
        open={stitchMenuOpen}
        onOpenChange={changeStitchMenuOpen}
        onActivate={() => beginFinishStitch(lastStitchMode)}
        width='w-[19rem]'
      >
        <FinishStitchMenu
          mode={lastStitchMode}
          settings={stitchSettings}
          hint={stitchHint}
          onMode={(mode) => {
            beginFinishStitch(mode);
            setStitchMenuOpen(true);
          }}
          onChange={setStitchSettings}
          onInvalid={stitchMenuValidation.report}
          onLibrary={() => {
            setStitchMenuOpen(false);
            openFinishLibraryFromTool('Stitches', stitchToolTrigger.current);
          }}
        />
      </ShirtCanvasToolMenu>
      <ShirtCanvasTool
        label='Edge'
        icon={EdgeFinishIcon}
        active={finishTool === 'edge'}
        disabled={toolUnavailable}
        help={
          <span className='block max-w-56'>
            Edge{keyboardHints && <kbd> E</kbd>}. Pick a finish, then a free edge.
          </span>
        }
        onClick={() => showEdgeFinishLibrary()}
      />
      <ShirtCanvasTool
        label='Fold'
        icon={ClothFoldIcon}
        active={foldTool.active}
        disabled={toolUnavailable}
        help='Fold along an internal line.'
        onClick={() => {
          if (foldTool.active) {
            foldTool.close();
            return;
          }
          selectCanvasTool();
          foldTool.begin();
        }}
      />
      <ShirtCanvasTool
        label='pre-fold'
        icon={PreFoldIcon}
        active={preFold.active}
        disabled={toolUnavailable}
        onClick={() => {
          if (preFold.active) {
            preFold.close();
            return;
          }
          selectCanvasTool();
          preFold.begin();
        }}
      />
      <ShirtCanvasTool
        label='iron'
        icon={IronIcon}
        active={iron.active}
        disabled={toolUnavailable}
        onClick={() => {
          if (iron.active) {
            iron.close();
            return;
          }
          selectCanvasTool();
          iron.begin();
        }}
      />
      <ShirtCanvasTool
        label='mesh'
        icon={MeshIcon}
        active={pieceMesh.active === 'mesh'}
        disabled={toolUnavailable}
        onClick={() => {
          if (pieceMesh.active === 'mesh') {
            pieceMesh.close();
            return;
          }
          selectCanvasTool();
          pieceMesh.begin('mesh');
        }}
      />
      <ShirtCanvasTool
        label='freeze'
        icon={FreezeIcon}
        active={pieceMesh.active === 'freeze'}
        disabled={toolUnavailable}
        onClick={() => {
          if (pieceMesh.active === 'freeze') {
            pieceMesh.close();
            return;
          }
          selectCanvasTool();
          pieceMesh.begin('freeze');
        }}
      />
      <ShirtCanvasTool
        label='stiffen'
        icon={StiffenIcon}
        active={pieceMesh.active === 'stiffen'}
        disabled={toolUnavailable}
        onClick={() => {
          if (pieceMesh.active === 'stiffen') {
            pieceMesh.close();
            return;
          }
          selectCanvasTool();
          pieceMesh.begin('stiffen');
        }}
      />
      <ShirtCanvasTool
        label='skip piece'
        icon={SkipPieceIcon}
        active={pieceMesh.active === 'skip piece'}
        disabled={toolUnavailable}
        onClick={() => {
          if (pieceMesh.active === 'skip piece') {
            pieceMesh.close();
            return;
          }
          selectCanvasTool();
          pieceMesh.begin('skip piece');
        }}
      />
      <ShirtCanvasTool
        label='Buttons'
        icon={ButtonFinishIcon}
        active={finishTool === 'buttons'}
        disabled={toolUnavailable}
        help={
          <span className='block max-w-56'>
            Buttons{keyboardHints && <kbd> N</kbd>}. Pick a style, then fabric or a button row.
          </span>
        }
        onClick={() => setFinishLibrary('Buttons')}
      />
      <ShirtCanvasTool
        label='Zip'
        icon={ZipperIcon}
        active={finishTool === 'zip'}
        disabled={toolUnavailable}
        help={
          <span className='block max-w-56'>
            Zip{keyboardHints && <kbd> X</kbd>}. Pick a style, then a sewn edge.
          </span>
        }
        onClick={() => setFinishLibrary('Zippers')}
      />
      <ShirtCanvasToolMenu
        label='Hardware'
        triggerRef={hardwareToolTrigger}
        keys='F / C'
        icon={<HardwareIcon lacing={hardwareMode === 'lacing'} />}
        active={finishTool === 'hardware' || finishTool === 'lacing'}
        disabled={toolUnavailable}
        open={hardwareMenuOpen}
        onOpenChange={setHardwareMenuOpen}
        onActivate={() => beginHardware(hardwareMode)}
        width='w-64'
      >
        <div className='grid gap-2'>
          <FinishToolPicker
            label='Hardware tools'
            value={hardwareMode}
            onChange={(mode) => {
              beginHardware(mode);
              setHardwareMenuOpen(true);
            }}
            options={[
              { value: 'hardware', label: 'Hardware', keycap: 'F', icon: <HardwareIcon /> },
              { value: 'lacing', label: 'Lacing', keycap: 'C', icon: <HardwareIcon lacing /> },
            ]}
          />
          <FinishToolHint>{hardwareHint}</FinishToolHint>
          {hardwareMode === 'hardware' && (
            <FinishToolMenuAction
              onClick={() => {
                setHardwareMenuOpen(false);
                openFinishLibraryFromTool('Hardware', hardwareToolTrigger.current);
              }}
            >
              Hardware library
            </FinishToolMenuAction>
          )}
        </div>
      </ShirtCanvasToolMenu>
      <ShirtCanvasToolMenu
        label='Interfacing'
        triggerRef={reinforcementToolTrigger}
        keys='I / Y / K'
        icon={<ReinforcementIcon mode={reinforcementMode} />}
        active={finishTool === 'interfacing' || finishTool === 'tape' || finishTool === 'boning'}
        disabled={toolUnavailable}
        open={reinforcementMenuOpen}
        onOpenChange={changeReinforcementMenuOpen}
        onActivate={() => beginReinforcement(reinforcementMode)}
        width='w-64'
      >
        <ReinforcementMenu
          mode={reinforcementMode}
          value={reinforcement}
          hint={reinforcementHint}
          onMode={(mode) => beginReinforcement(mode, true)}
          onChange={setReinforcement}
          onInvalid={(_field, invalid) => setInvalidReinforcementMenu(invalid)}
          onLibrary={() => {
            setReinforcementMenuOpen(false);
            openFinishLibraryFromTool('Tapes', reinforcementToolTrigger.current);
          }}
        />
      </ShirtCanvasToolMenu>
      <ShirtCanvasTool
        label='Label'
        icon={GarmentLabelIcon}
        active={finishTool === 'label'}
        disabled={toolUnavailable}
        help={
          <span className='block max-w-56'>
            Label{keyboardHints && <kbd> A</kbd>}. Pick a label, then a piece.
          </span>
        }
        onClick={() => setFinishLibrary('Labels')}
      />
      <ShirtCanvasTool
        label='Finishing library'
        icon={FinishingLibraryIcon}
        active={Boolean(finishLibrary)}
        disabled={toolUnavailable}
        onClick={() =>
          setFinishLibrary(
            finishTool === 'zip'
              ? 'Zippers'
              : finishTool === 'label'
                ? 'Labels'
                : finishTool === 'hardware' || finishTool === 'lacing'
                  ? 'Hardware'
                  : finishTool === 'buttons'
                    ? 'Buttons'
                    : finishTool === 'edge'
                      ? 'Edges & hems'
                      : finishTool === 'waistband'
                        ? 'Waistbands'
                        : finishTool === 'interfacing' ||
                            finishTool === 'tape' ||
                            finishTool === 'boning'
                          ? 'Tapes'
                          : finishTool === 'topstitch' ||
                              finishTool === 'stitch-line' ||
                              finishTool === 'bartack' ||
                              finishTool === 'quilting'
                            ? 'Stitches'
                            : 'Seam types',
          )
        }
      />
      <ShirtCanvasTool
        label='Fit'
        icon={FitPatternIcon}
        active={false}
        disabled={false}
        help={
          <span>
            Fit pattern{keyboardHints && <kbd> ⌘0 / Ctrl+0</kbd>}
          </span>
        }
        onClick={() => focusPattern(true)}
      />
      {checkSewingLengthTool}
      <ShirtCanvasToolMenu
        label='Check finishing'
        icon={<FinishCheckIcon count={issues.length} />}
        active={false}
        disabled={false}
        open={finishCheckOpen}
        onOpenChange={setFinishCheckOpen}
        width='w-80'
      >
        <FinishReview
          issues={issues}
          groups={matchingGroups}
          units={canvasUnits}
          onSelect={focusFinishIssue}
          onOpenIssue={(issue) => {
            focusFinishIssue(issue);
            setFinishCheckOpen(false);
            if (issue.seamId && (issue.id.startsWith('finish:') || issue.id.startsWith('zip:'))) {
              showSeamFinishLibrary(issue.seamId);
            }
          }}
          onLock={(ids, labels) => lockFinishingSeams(ids, false, labels.join(', '))}
          result={finishMessage ? { message: finishMessage, error: finishError } : undefined}
        />
      </ShirtCanvasToolMenu>
      <ShirtCanvasToolMenu
        label='Colour key'
        icon={<ColourKeyIcon />}
        active={false}
        disabled={false}
        open={finishKeyOpen}
        onOpenChange={setFinishKeyOpen}
        width='w-64'
      >
        <FinishColourKey />
      </ShirtCanvasToolMenu>
    </div>
  );
  const edgeKind = finishTool === 'edge' || finishTool === 'waistband' || finishTool === 'lacing'
    ? 'free' : finishTool === 'seam' || finishTool === 'zip' ? 'sewn' : undefined;
  const touchToolActive = Boolean(
    shapes.mode || outlineDrawing.mode || internalDrawing.mode || addPoint.active ||
    draftPoint.active || curvesTool.mode || cutTool.mode || canvasSew.mode ||
    dartTool.mode || elastic.mode || fullness.mode || measure.active || markTool.mode ||
    finishTool || precision.mode || walkPattern.active || canvasPan || togglePick
  );
  const canEditSheet = !toolUnavailable && !editingPattern && !techPackOpen && !arranging;
  const movablePiece = !keyboardHints && canEditSheet && (!touchToolActive || togglePick)
    ? pieceRows.find(({identity}) => selectedKeys.includes(identity.key) && !tableMovementLocks.has(identity.pieceId))
    : undefined;
  const canvasTools = (finishing || !gradeLengthsOpen) && (
    <div
      role='toolbar'
      aria-label={finishing ? 'Finishing tools' : 'Canvas tools'}
      className='ui-command-strip pointer-events-auto flex max-w-full items-start gap-1 border border-borderColor bg-bgColor p-1'
    >
      {finishing ? finishingTools : patternTools}
      {!keyboardHints && !editingPattern && !techPackOpen && (
        <SheetTouchActions
          count={selectedKeys.length}
          pan={canvasPan}
          multi={togglePick}
          onMode={(mode) => {
            selectCanvasTool();
            setCanvasPan(mode === 'pan');
            setMultiPick(mode === 'multi');
          }}
          select={(all) => {
            if (touchToolActive && !togglePick) selectCanvasTool();
            setSheetSelection(all);
          }}
          move={movablePiece ? (x, y) => moveTablePiece(movablePiece.identity.key, { x, y }) : undefined}
          copy={focusedPiece || editingGraphicId ? copyAppearance : undefined}
          paste={copiedAppearance && canEditSheet ? pasteAppearance : undefined}
          layer={canEditSheet && !touchToolActive && !finishing && focusedPiece && selectedKeys.length === 1
            ? (side) => cloneLayer(focusedPiece.pieceId, side)
            : undefined}
          zoom={(direction) => {
            if (direction === 'fit') focusPattern(true);
            else setKeyboardView((prior) => ({ action: direction, sequence: (prior?.sequence ?? 0) + 1 }));
          }}
          busy={touchToolActive}
          cancel={clearCanvasToolOrSelection}
        />
      )}
      {displayMenu}
    </div>
  );

  function withCanvasTools(editor: ReactNode) {
    return (
      <div className='flex h-full min-h-0 flex-col'>
        <div className='flex shrink-0 border-b border-hairline bg-bgColor px-2 py-1'>
          {canvasTools}
        </div>
        <div className='min-h-0 flex-1'>{editor}</div>
      </div>
    );
  }

  const dockFastenerPair = Boolean(
    activeFastener && (fastenerPairDocked || placketCountDraft !== undefined),
  );
  const buttonPairPanel = activeFastener &&
    activeFastenerCheck &&
    !dockedTechPack &&
    !editingPatternMeasure && (
      <ButtonPairPanel
        title={
          activePlacketIndex >= 0 ? 'Placket pair ' + (activePlacketIndex + 1) : activeFastener.name
        }
        check={activeFastenerCheck}
        onSlide={!keyboardHints && canSlideButton && !pointDrag.preview
          ? (mm) => slideFastener(activeFastener,
              selectedFastenerHandle?.id === activeFastener.id ? selectedFastenerHandle.side : 'a', mm)
          : undefined}
        closed={isFastenerClosed(buttoned, design.unfastened, activeFastener)}
        disabled={running || importing}
        count={activePlacketIndex >= 0 && placketRow.length > 1 ? placketRow.length : undefined}
        draft={placketCountDraft}
        layout={placketDraft?.layout}
        error={placketDraft?.error}
        docked={dockFastenerPair}
        onFocusPair={() => {
          setFastenerPairDocked(true);
          focusConnection(
            [activeFastener.a, activeFastener.b].flatMap((side) => {
              const point = pointOnTable({
                pieceId: side.pieceId,
                point: fastenerPoint(fixture, side),
              });
              return point ? [point] : [];
            }),
          );
        }}
        onToggle={() => {
          toggleClosure(activeFastener.id);
          if (body?.isCurrent() && viewMode !== 'desktop-only') setFitAfterClosure(true);
        }}
        onEdit={() => {
          setPlacketCountDraft(String(placketRow.length));
          focusPatternPieces(new Set([activeFastener.a.pieceId, activeFastener.b.pieceId]), 0.17);
        }}
        onCount={setPlacketCountDraft}
        onApply={applyPlacketSpacing}
        onCancel={closePlacketSpacing}
        onClose={() => {
          const id = activeFastener.id;
          const side = selectedFastenerHandle?.side ?? 'a';
          setPlacketCountDraft(undefined);
          setSelectedFastenerId(undefined);
          requestAnimationFrame(() =>
            canvasSurface.current
              ?.querySelector<SVGElement>(
                '[data-finishing-fastener="' +
                  CSS.escape(id) +
                  '"][data-finishing-fastener-side="' +
                  side +
                  '"]',
              )
              ?.focus({ preventScroll: true }),
          );
        }}
      />
    );

  const pointOnTable = ({ pieceId, point }: { pieceId: string; point: ShirtPoint }) => {
    const piece = tablePieces?.find(({ identity }) => identity.pieceId === pieceId);
    return piece && cadTablePieceRigidTransformV1(piece).toDisplay(point);
  };
  const notchLinkPoints =
    selectedNotch && activeNotchMatch
      ? [pointOnTable(selectedNotch), pointOnTable(activeNotchMatch.peer)].filter(
          (point) => point !== undefined,
        )
      : [];
  const activeZipField =
    finishing && zipSelection?.group === zipGroup ? zipSelection?.field : undefined;
  const zipLinkPoints =
    activeZipField && zipGroup
      ? fixture.seams.flatMap((operation) => {
          const saved = operation.zipper;
          if (!saved || saved.group !== zipGroup) return [];
          const zip = zipTravel?.group === zipGroup ? { ...saved, ...zipTravel.change } : saved;
          const position = zipperHandlePosition(zip, activeZipField);
          return seamChains(operation)
            .flat()
            .map(({ pieceId }) => pieceId)
            .filter((id, index, ids) => ids.indexOf(id) === index)
            .flatMap((pieceId) =>
              zipperRenderPoints(fixture, operation, pieceId).flatMap((part) => {
                const from = zipStamp(zip, part.from);
                const to = zipStamp(zip, part.to);
                if (
                  Math.abs(to - from) < 1e-8 ||
                  position < Math.min(from, to) - 1e-8 ||
                  position > Math.max(from, to) + 1e-8
                )
                  return [];
                const pointAt = zipPointAt(
                  part.points,
                  Math.min(1, Math.max(0, (position - from) / (to - from))),
                );
                const axis =
                  zipSelection?.reflected && mirroredZipperGroups.has(zipGroup)
                    ? cutOnFoldPlans.get(pieceId)?.axis
                    : undefined;
                const point = pointOnTable({
                  pieceId,
                  point: axis ? axis.reflect(pointAt) : pointAt,
                });
                return point ? [point] : [];
              }),
            );
        })
      : [];
  function focusConnection(points: readonly ShirtPoint[]) {
    if (points.length < 2) return;
    const xs = points.map(({ x }) => x);
    const ys = points.map(({ y }) => y);
    const left = Math.min(...xs),
      right = Math.max(...xs),
      bottom = Math.min(...ys),
      top = Math.max(...ys);
    const padding = Math.max(38, Math.hypot(right - left, top - bottom) * 0.1);
    const bounds = {
      minX: left - padding,
      maxX: right + padding,
      minY: bottom - padding,
      maxY: top + padding,
    };
    setKeyboardView((previous) => ({
      action: 'focus',
      bounds,
      paddingRatio: 0.08,
      sequence: (previous?.sequence ?? 0) + 1,
    }));
  }
  const connectionCard = !editingPatternMeasure &&
    !walkSeam &&
    !seamLengthCheckOpen &&
    !allowanceOpen &&
    !gradeLengthsOpen &&
    !markTool.mode &&
    (selectedNotch || activeZipField) && (
      <div
        role='group'
        aria-label='Selected connection'
        data-lekalo-selected-connection=''
        className='flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border border-borderColor bg-bgColor px-2 py-1 text-micro'
      >
        <span role='status' className='min-w-0 flex-1'>
          {selectedNotch
            ? activeNotchMatch
              ? `Matching notches · ${patternToolLabels.get(selectedNotch.pieceId) ?? selectedNotch.pieceId} ↔ ${patternToolLabels.get(activeNotchMatch.peer.pieceId) ?? activeNotchMatch.peer.pieceId}`
              : notchMatches.length > 1
                ? 'Matching notches · Choose a seam'
                : 'Notch · No verified match'
            : activeZipField && `${zipperFieldLabel(activeZipField)} · Both tapes`}
        </span>
        {uniqueNotchPeers > 1 && (
          <Select native
            aria-label='Notch seam'
            value={notchLinkId ?? ''}
            onChange={(event) => setNotchLinkId(event.currentTarget.value)}
          >
            <option value='' disabled>
              Choose seam
            </option>
            {notchMatches.map((match) => {
              const operation = fixture.seams.find(({ id }) => id === match.seamId);
              const key = notchMatchKey(match);
              return (
                <option key={key} value={key}>
                  {operation?.operationNumber} {operation?.name} ·{' '}
                  {patternToolLabels.get(match.peer.pieceId) ?? match.peer.pieceId}
                </option>
              );
            })}
          </Select>
        )}
        {!finishing && selectedNotch && selectedPatternMark?.mode === 'notch' && (
          <Button
            type='button'
            size='xs'
            variant='underline'
            className='min-h-8'
            onClick={() => beginMarkTool('notch', selectedPatternMark)}
          >
            Edit notch
          </Button>
        )}
        {(activeZipField ? zipLinkPoints : notchLinkPoints).length >= 2 && (
          <Button
            type='button'
            size='xs'
            variant='underline'
            className='min-h-7'
            onClick={() => focusConnection(activeZipField ? zipLinkPoints : notchLinkPoints)}
          >
            Focus pair
          </Button>
        )}
        <Button
          type='button'
          size='xs'
          variant='underline'
          className='min-h-7'
          onClick={() => {
            setSelectedMarkId(undefined);
            setZipSelection(undefined);
            canvasSurface.current?.focus({ preventScroll: true });
          }}
        >
          Clear
        </Button>
      </div>
    );
  const focusActions = patternNavigationAvailable && selectedPatternPieceIds.size > 0 && (
    <>
      <Button
        type='button'
        size='xs'
        variant='default'
        className={canvasCommandClass}
        aria-label='Focus selection in 2D'
        onClick={focusSelectionIn2D}
      >
        Focus 2D
      </Button>
      <Button
        type='button'
        size='xs'
        variant='default'
        className={canvasCommandClass}
        aria-label='Focus selection in 3D'
        aria-keyshortcuts={viewMode === 'desktop-only' ? undefined : 'F'}
        title={
          !pieceNavigationAvailable
            ? 'Waiting for the mannequin'
            : visible3DSelection.length
              ? viewMode === 'desktop-only'
                ? 'Open 3D and focus the selection'
                : keyboardHints ? 'Focus selection (F in the 3D view)' : 'Focus selection in 3D'
              : 'Selection is hidden in 3D'
        }
        disabled={!pieceNavigationAvailable || !visible3DSelection.length}
        onClick={focusSelectionIn3D}
      >
        Focus 3D
      </Button>
    </>
  );
  const deleteReason = focusedPiece && pieceDeleteReason(focusedPiece.pieceId);
  const deleteAction = focusedPiece && (
    <Tooltip
      trigger={
        <span
          className='ml-auto shrink-0'
          tabIndex={deleteReason ? 0 : undefined}
          aria-label={deleteReason || undefined}
        >
          <Button
            type='button'
            size='xs'
            variant='default'
            className='flex size-8 items-center justify-center p-0 hover:bg-pageBg hover:text-error focus-visible:text-error'
            aria-label='Delete piece'
            disabled={toolUnavailable || Boolean(deleteReason)}
            onClick={() => setPiecePendingDelete(focusedPiece.pieceId)}
          >
            <TrashIcon width={16} height={16} aria-hidden />
          </Button>
        </span>
      }
    >
      {deleteReason || 'Delete piece'}
    </Tooltip>
  );
  // A seam, mark or measurement can keep its parent piece selected.
  // Never offer to delete that piece while the child owns the action area.
  const showSeamActions = seamActionsOpen && !facingTool.active && !bindingTool.active;
  const adjustingPattern =
    collarUnitOpen || sizeRangeOpen || chestActive || shoulderBalance.active || backWidth.active;
  const bottomPanelOpen = Boolean(
    dartTool.inspector ||
    showSeamActions ||
    gradeLengthsOpen ||
    seamLengthCheckOpen ||
    allowanceOpen ||
    adjustingPattern ||
    (narrowViewport && precision.mode) ||
    (compactTruing && trueCurveDraft) ||
    bindingTool.active ||
    facingTool.active ||
    markTool.mode === 'notch' ||
    measure.controls ||
    buttonPairPanel ||
    connectionCard
  );
  const pieceCommandsAvailable =
    !adjustingPattern &&
    !seamActionsOpen &&
    !seamLengthCheckOpen &&
    !connectionCard &&
    !buttonPairPanel &&
    !trueCurveDraft &&
    !bindingTool.active &&
    !calloutPlacement &&
    !movingPom &&
    !(display.measurements && activePom);
  const pieceActions = pieceCommandsAvailable &&
    !finishing &&
    !allowanceOpen &&
    !gradeLengthsOpen &&
    !capCanvasActive &&
    !facingTool.active &&
    markTool.mode !== 'notch' &&
    finishTool !== 'button-stand' &&
    focusedPiece &&
    !techPackOpen &&
    !markMode &&
    !sewingMode &&
    !layerGuideOpen &&
    !shapes.mode &&
    !addPoint.active &&
    !curvesTool.mode &&
    !draftPoint.active &&
    !dartTool.mode &&
    !cutTool.mode &&
    !elastic.mode &&
    !fullness.mode &&
    !canvasSew.mode &&
    !measure.active &&
    !outlineDrawing.mode &&
    !arranging &&
    !measuringSurface &&
    viewMode !== 'mannequin-only' && (
    <CanvasSelectionBar
      label='Selected pattern piece'
      key={focusedPiece.pieceId}
      name={selectedPieceLabel ?? focusedPiece.pieceId}
      menuActions={focusActions}
      otherActions={
        <>
          <Button
            ref={facingQuickButton}
            type='button'
            size='xs'
            className={canvasCommandClass}
            variant='default'
            disabled={toolUnavailable}
            onClick={(event: React.MouseEvent<HTMLButtonElement>) =>
              beginFacingTool(focusedPiece.pieceId, event.currentTarget)
            }
          >
            Facing
          </Button>
          {focusedDraftGrade && (
            <Button
              type='button'
              size='xs'
              className={canvasCommandClass}
              variant='default'
              disabled={toolUnavailable}
              onClick={() => beginButtonStand()}
            >
              Button stand
            </Button>
          )}
        </>
      }
      trailing={deleteAction}
    >
      <Button
        type='button'
        size='xs'
        className={canvasCommandClass + ' aria-pressed:bg-textColor aria-pressed:text-bgColor'}
        variant='default'
        disabled={running || importing}
        aria-pressed={editingCurve}
        aria-keyshortcuts='Z Shift+V'
        onClick={editingCurve ? selectCanvasTool : activateCurveTool}
      >
        Edit contour
      </Button>
      <Button
        type='button'
        size='xs'
        className={canvasCommandClass}
        variant='default'
        disabled={running || importing}
        onClick={() => openInternalLines(focusedPiece.pieceId)}
      >
        Internal lines
      </Button>
    </CanvasSelectionBar>
  );
  const selectionNavigation = pieceCommandsAvailable && !pieceActions && focusActions && (
    <div
      role='group'
      aria-label='Selected pattern pieces'
      className='flex max-w-full items-center gap-1 border border-borderColor bg-bgColor px-1.5'
    >
      <span
        role='status'
        className='min-w-0 truncate px-0.5 text-micro'
        title={selectedPatternPieceIds.size === 1 ? selectedPieceLabel : undefined}
      >
        {selectedPatternPieceIds.size === 1
          ? selectedPieceLabel
          : `${selectedPatternPieceIds.size} pieces`}
      </span>
      {focusActions}
    </div>
  );

  const mannequinMenu = (
    <ShirtMannequinSettingsMenu
      settings={stageSettings}
      update={(change) => setStageSettings((value) => ({ ...value, ...change }))}
      showBody={showBody}
      onShowBody={setShowBody}
      onEditPose={
        mannequin && pose.binding && !running && !importing && !poseEditing
          ? editMannequinPose
          : undefined
      }
    />
  );
  const stageMenu = (
    <ShirtStageSettingsMenu
      settings={stageSettings}
      update={(change) => setStageSettings((value) => ({ ...value, ...change }))}
      showStage={showStage}
      onShowStage={setShowStage}
      annotationControls={
        viewMode === 'mannequin-only' && (
          <CanvasAnnotationSwitches
            value={display}
            onChange={changeCanvasDisplay}
            only3D
          />
        )
      }
    />
  );
  const documentTitle = techCardEntry
    ? `${techCardEntry.cardName} · ${techCardEntry.slotLabel}`
    : `${designName} · ${fixture.projection.sizeToken}`;
  const savedDocument = serverState === 'saved' && savedSnapshot === project;
  const compactStatus = serverState === 'saving' ? 'saving' : savedDocument ? 'saved' : '';
  const documentStatus = (
    <>
      {savedDocument && (
        <Text component='span' size='micro' variant='label'>
          saved
        </Text>
      )}
      {serverState === 'saving' && (
        <Text component='span' size='micro' variant='label'>
          saving
        </Text>
      )}
      {serverState === 'conflict' && remoteProject?.id && (
        <Button
          type='button'
          size='xs'
          variant='underline'
          onClick={() => void openRemoteProject(remoteProject.id!)}
        >
          reload
        </Button>
      )}
      {compareRunners && (
        <div className='w-32 shrink-0'>
          <Select
            size='sm'
            name='solver'
            placeholder='Fitting engine'
            value={engine}
            className='w-32'
            items={fittingEngineItems}
            onValueChange={selectFittingEngine}
            disabled={running}
          />
        </div>
      )}
      {techCardEntry && (
        <Button
          type='button'
          size='xs'
          variant='main'
          loading={serverState === 'saving'}
          disabled={importing || running}
          onClick={() => void finishTechCardPattern()}
        >
          done
        </Button>
      )}
    </>
  );
  const exportMenu = (
    <ShirtExportMenu
      inFileMenu={compactCommands}
      fixture={fixture}
      source={source}
      project={project}
      acceptedCloth={fittedGarmentView}
      flatStitches={flatStitches}
      flatFitting={running ? undefined : acceptedCloth}
      fittingRunning={running}
      hasSewing={hasSewing}
      onInspect={inspectExportIssue}
      captureImage={
        body && viewMode !== 'desktop-only'
          ? async (request) => {
              if (!captureRef.current)
                throw new Error('Wait for the 3D workspace to load.');
              return captureRef.current(request);
            }
          : undefined
      }
    />
  );

  return (
    <main
      onPointerDownCapture={(event) => {
        const zone =
          event.target instanceof Element &&
          event.target.closest('[data-cad-desktop-zone],[data-cad-mannequin-zone]');
        if (zone)
          lastViewport.current = zone.hasAttribute('data-cad-mannequin-zone')
            ? 'fitting'
            : 'pattern';
      }}
      className='flex h-[calc(100dvh-var(--shell-offset,0rem))] flex-col overflow-hidden bg-pageBg [&>section]:h-auto [&>section]:flex-1'
      data-lekalo-local-shirt=''
      data-fitting-engine={engine}
    >
      {fileIssue && (
        <div className='flex shrink-0 items-center justify-between gap-2 border-b px-3' role='alert'>
          <Text component='span' variant='errorLabel' className='max-h-24 min-w-0 overflow-y-auto break-words'>
            {fileIssue}
          </Text>
          <Button type='button' variant='underline' size='xs' onClick={() => setFileIssue('')}>
            dismiss
          </Button>
        </div>
      )}
      {sizeRangeFits && (
        <SizeRangeCompare
          sizes={sizeRangeFits}
          body={body}
          mannequinName={selectedModel.model?.name ?? 'Lekalo M'}
          options={{
            cotton: drapeFabrics.get(fabric.id)?.id ?? 'cotton',
            materialId: fabric.id,
            buttoned,
            unfastened: design.unfastened,
            useDefaultTorso: standardMannequin && pose.binding?.dirty === false,
          }}
          onClose={closeSizeRangeFit}
        />
      )}
      <input
        ref={inputRef}
        type='file'
        accept='.dxf,.rul'
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          const [file, ...sheets] = files.filter(({ name }) => /\.dxf$/i.test(name));
          const rul = files.find(({ name }) => /\.rul$/i.test(name));
          if (file) void openDocument({ file, sheets: sheets.length ? sheets : undefined, rul });
          else if (rul && sourceFiles) void openDocument({ ...sourceFiles, rul, size: undefined });
        }}
      />
      <input
        ref={archiveInputRef}
        type='file'
        accept='.zip'
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void openArchive(file);
        }}
      />
      <input
        ref={rulInputRef}
        type='file'
        accept='.rul'
        hidden
        onChange={(event) => {
          const rul = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (rul && sourceFiles) void openDocument({ ...sourceFiles, rul, size: undefined });
        }}
      />
      {flatIssue && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open title='Read-only DXF' hideCancel confirmLabel='Back to pattern'
          onOpenChange={(open) => { if (!open) setFlatIssue(undefined); }}
          onConfirm={() => setFlatIssue(undefined)}
        >
          <FlatPreview issue={flatIssue} />
        </ConfirmationModal>
      )}
      {previewArchive && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open
          title={previewArchive.changes ? 'Check outlines' : 'Read-only project'}
          confirmLabel={previewArchive.changes ? 'Open editable version' : 'Download original ZIP'}
          onCancel={() => setPreviewArchive(undefined)}
          onOpenChange={(open) => {
            if (!open) setPreviewArchive(undefined);
          }}
          onConfirm={() => {
            if (previewArchive.changes) void openArchive(previewArchive.file, true);
            else downloadFile(previewArchive.file, previewArchive.file.name);
          }}
        >
          <ArchiveOutlines preview={previewArchive} />
          {previewArchive.changes && (
            <Button
              variant='secondary'
              onClick={() => downloadFile(previewArchive.file, previewArchive.file.name)}
            >
              Download original ZIP
            </Button>
          )}
        </ConfirmationModal>
      )}
      {newProjectFields && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open
          title='New pattern project'
          confirmLabel='Create'
          confirmDisabled={
            !newProjectFields.name.trim() ||
            !/^[A-Za-z0-9_-]{1,16}$/.test(newProjectFields.size.trim())
          }
          onCancel={() => setNewProjectFields(undefined)}
          onOpenChange={(open) => {
            if (!open) setNewProjectFields(undefined);
          }}
          onConfirm={() => {
            const size = newProjectFields.size.trim();
            const name = newProjectFields.name.trim();
            if (!name || !/^[A-Za-z0-9_-]{1,16}$/.test(size)) return;
            void openDocument({ kind: 'draft', id: uuidv4(), name, size });
            setNewProjectFields(undefined);
          }}
        >
          <div className='grid gap-3'>
            <label className='text-micro'>
              Project name
              <Input
                value={newProjectFields.name}
                maxLength={80}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setNewProjectFields({ ...newProjectFields, name: event.target.value })
                }
              />
            </label>
            <label className='text-micro'>
              Base size
              <Input
                value={newProjectFields.size}
                maxLength={16}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setNewProjectFields({ ...newProjectFields, size: event.target.value })
                }
              />
            </label>
            {(!newProjectFields.name.trim() ||
              !/^[A-Za-z0-9_-]{1,16}$/.test(newProjectFields.size.trim())) && (
              <Text component='p' role='alert' variant='errorLabel'>
                Enter a name and a valid base size.
              </Text>
            )}
          </div>
        </ConfirmationModal>
      )}
      {projectChoices && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open
          title='Open draft project'
          confirmLabel='Open'
          confirmDisabled={!projectChoice}
          onCancel={() => setProjectChoices(undefined)}
          onOpenChange={(open) => {
            if (!open) setProjectChoices(undefined);
          }}
          onConfirm={() => {
            const selected = projectChoices.find(({ id }) => id === projectChoice);
            if (selected) void openDocument(selected);
            setProjectChoices(undefined);
          }}
        >
          {projectChoices.length ? (
            <Select
              name='draft-project'
              placeholder='Choose a draft'
              value={projectChoice || undefined}
              onValueChange={setProjectChoice}
              items={projectChoices.map(({ id, name, size }) => ({
                value: id,
                label: name + ' · ' + size,
              }))}
            />
          ) : (
            <Text component='p' size='micro'>
              No local draft projects.
            </Text>
          )}
        </ConfirmationModal>
      )}
      {serverProjectChoices && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open
          title='open'
          confirmLabel='open'
          confirmDisabled={!serverProjectChoice}
          onCancel={() => setServerProjectChoices(undefined)}
          onOpenChange={(open) => {
            if (!open) setServerProjectChoices(undefined);
          }}
          onConfirm={() => {
            if (serverProjectChoice) void openRemoteProject(serverProjectChoice);
            setServerProjectChoices(undefined);
          }}
        >
          {serverProjectChoices.length ? (
            <Select
              name='server-project'
              placeholder='choose project'
              value={serverProjectChoice || undefined}
              onValueChange={setServerProjectChoice}
              items={serverProjectChoices.flatMap((choice) =>
                choice.id
                  ? [{ value: choice.id, label: displayPatternProjectTitle(choice.title) }]
                  : [],
              )}
            />
          ) : (
            <Text component='p' size='micro'>
              no projects
            </Text>
          )}
        </ConfirmationModal>
      )}
      {saveAsTitle !== undefined && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open
          title='save as'
          confirmLabel='save'
          confirmDisabled={!saveAsTitle.trim()}
          onCancel={() => setSaveAsTitle(undefined)}
          onOpenChange={(open) => {
            if (!open) setSaveAsTitle(undefined);
          }}
          onConfirm={() => {
            if (saveAsTitle.trim()) void saveServerProject(true, saveAsTitle);
            setSaveAsTitle(undefined);
          }}
        >
          <label className='grid gap-1 text-micro'>
            project name
            <Input
              autoFocus
              value={saveAsTitle}
              maxLength={255}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                setSaveAsTitle(event.target.value)
              }
            />
          </label>
        </ConfirmationModal>
      )}
      {referenceFields && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open
          title='Reference shirt placement'
          confirmLabel='Apply'
          confirmDisabled={!referenceSelection?.success || importing}
          onCancel={() => setReferenceFields(undefined)}
          onOpenChange={(open) => {
            if (!open && !importing) setReferenceFields(undefined);
          }}
          onConfirm={() => {
            if (referenceSelection?.success) void applyReferencePose(referenceSelection.data);
          }}
        >
          <div className='grid gap-2 sm:grid-cols-2'>
            {shirtReferenceRoles.map(({ role, label }) => (
              <Select
                key={role}
                name={`shirt-pose-${role}`}
                placeholder={label}
                value={referenceFields[role]}
                items={artwork.pieces.map(({ pieceId, label }) => ({ value: pieceId, label }))}
                onValueChange={(pieceId) =>
                  setReferenceFields({ ...referenceFields, [role]: pieceId })
                }
                disabled={importing}
              />
            ))}
          </div>
          {error && (
            <Text component='p' role='alert' variant='errorLabel'>
              {message}
            </Text>
          )}
        </ConfirmationModal>
      )}
      {(stitchLibraryOpen || quiltPieceId) && (
        <FinishSettingsDialog
          open
          sheet
          title={quiltPieceId ? 'Quilting' : 'Stitch, thread and colour'}
          confirmLabel='Apply'
          closeOnConfirm={false}
          confirmDisabled={
            editEdgeStitchRows && stitchRowsTooWide(stitchDialogDraft ?? stitchSettings)
          }
          onCancel={() => {
            setStitchLibraryOpen(false);
            setQuiltPieceId(undefined);
            setEditStitchGroup(undefined);
            setStitchDialogDraft(undefined);
          }}
          onOpenChange={(open) => {
            if (!open) {
              setStitchLibraryOpen(false);
              setQuiltPieceId(undefined);
              setEditStitchGroup(undefined);
              setStitchDialogDraft(undefined);
            }
          }}
          onConfirm={() => {
            const settings = stitchDialogDraft ?? stitchSettings;
            try {
              if (quiltPieceId) {
                const piece = fixture.pieces.find(({ pieceId }) => pieceId === quiltPieceId);
                if (!piece) throw new Error('Select a piece to quilt.');
                const stitchFinish = {
                  ...settings.finish,
                  technique: 'Quilting' as const,
                  groupId: 'quilting:' + piece.pieceId,
                  quilt: settings.quilt,
                };
                replaceFinishStitches(
                  quiltPaths(fixture, piece, settings.quilt).map((path) =>
                    newStitchLine(piece, path, stitchFinish, settings.stitchMm),
                  ),
                );
                setQuiltPieceId(undefined);
                setFinishMessage('Quilting applied');
                setFinishError(false);
              } else if (editStitchGroup) {
                const edited = editEdgeStitchRows
                  ? resizeEdgeStitchRows(editedStitches, settings, selectedLine?.id)
                  : editedStitches;
                replaceFinishStitches(
                  edited.map((mark) => {
                    const style = {
                      ...mark.stitchFinish!,
                      tex: settings.finish.tex,
                      style: settings.finish.style,
                      color: settings.finish.color,
                      article: settings.finish.article,
                      technique: editEdgeStitchRows
                        ? settings.finish.technique
                        : mark.stitchFinish!.technique,
                    };
                    if (style.technique !== 'Bartack')
                      return { ...mark, stitchMm: settings.stitchMm, stitchFinish: style };
                    const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark.pieceId)!;
                    const line = markPath(fixture, mark);
                    const a = line[0]!,
                      b = line.at(-1)!;
                    const updated = safeBartack(
                      piece,
                      { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
                      settings.bartackLength,
                      settings.bartackAngle,
                      style,
                    );
                    return { ...updated, id: mark.id, stitchMm: settings.stitchMm };
                  }),
                  editStitchGroup,
                );
              }
              setStitchLibraryOpen(false);
              setEditStitchGroup(undefined);
              setStitchDialogDraft(undefined);
            } catch (reason) {
              setFinishError(true);
              setFinishMessage(reason instanceof Error ? reason.message : String(reason));
            }
          }}
        >
          {(report) => (
            <>
              <StitchSettingsFields
                onInvalid={report}
                mode={stitchDialogMode}
                showRows={editEdgeStitchRows}
                settings={stitchDialogDraft ?? stitchSettings}
                onChange={(settings) => {
                  setStitchDialogDraft(settings);
                  setFinishError(false);
                  setFinishMessage('');
                }}
              />
              {finishError && (
                <Text component='p' role='alert' variant='errorLabel'>
                  {finishMessage}
                </Text>
              )}
            </>
          )}
        </FinishSettingsDialog>
      )}
      {finishLibrary && (
        <FinishingLibrary
          start={finishLibrary}
          size={fixture.projection.sizeToken}
          value={{
            seam: finishPreset,
            edge: edgePreset,
            waistband: bandKind,
            waistbandArticle: bandArticle,
            stitch: stitchSettings,
            stitchMode: lastStitchMode,
            button: buttonSettings,
            zipper: zipPreset,
            reinforcement,
            reinforcementMode,
            hardware: hardwarePreset,
            label: labelPresetValue,
          }}
          onDone={useFinishingPresets}
          onClose={closeFinishLibrary}
          returnFocusTo={finishLibraryTrigger.current}
        />
      )}
      {bandDraft && (
        <FinishSettingsDialog
          sheet
          title='Waistband'
          open
          confirmLabel={
            patternMarks.some(({ waistband }) => waistband?.id === bandDraft.value.id)
              ? 'Update'
              : 'Add'
          }
          onCancel={() => setBandDraft(undefined)}
          onOpenChange={(open) => {
            if (!open) setBandDraft(undefined);
          }}
          onConfirm={commitWaistband}
          closeOnConfirm={false}
        >
          {(report) => (
            <div className='grid gap-2'>
              <p className='text-micro text-labelColor'>
                {Array.from(
                  new Set(
                    bandDraft.route.route.map(
                      ({ edge }) => fixture.pieceDisplayNames.get(edge.pieceId) ?? edge.pieceId,
                    ),
                  ),
                ).join(' / ')}
                {' · '}
                {bandDraft.route.route.length}
                {bandDraft.route.route.length === 1 ? ' edge' : ' edges'}
                {' · '}
                {canvasLength(bandDraft.route.length, canvasUnits)}
              </p>
              <WaistbandFields
                value={bandDraft.value}
                lengthMm={bandDraft.route.length}
                closed={bandDraft.route.closed}
                measurements={draftMeasurements()}
                garmentColor={design.color}
                onChange={(value) => {
                  setBandDraft({ ...bandDraft, value });
                  setFinishError(false);
                }}
                onInvalid={report}
              />
              {finishError && (
                <p role='alert' className='text-micro'>
                  {finishMessage}
                </p>
              )}
            </div>
          )}
        </FinishSettingsDialog>
      )}
      {labelLibrary && (
        <LabelLibrary
          value={labelLibrary.value}
          size={fixture.projection.sizeToken}
          onChange={(value) => {
            setLabelLibrary({ ...labelLibrary, value });
            setFinishError(false);
          }}
          onClose={() => setLabelLibrary(undefined)}
          error={finishError ? finishMessage : undefined}
          onDone={() => {
            const { id, value } = labelLibrary;
            const mark = patternMarks.find((entry) => entry.id === id);
            const center = mark && markPath(fixture, mark)[0];
            if (!mark || !center || !fitsLabel(fixture, mark.pieceId, value, center)) {
              setFinishError(true);
              setFinishMessage('This label needs more space on the piece.');
              return;
            }
            writePatternMarks(
              patternMarks.map((entry) =>
                entry.id !== id ? entry : { ...entry, garmentLabel: value },
              ),
            );
            setFinishError(false);
            setFinishMessage(garmentLabelKindName(value.kind) + ' updated');
            setLabelLibrary(undefined);
          }}
        />
      )}
      {hardwareLibrary && (
        <HardwareLibrary
          value={hardwareLibrary.value}
          error={finishError ? finishMessage : undefined}
          onChange={(value) => {
            setHardwareLibrary({ ...hardwareLibrary, value });
            setFinishError(false);
          }}
          onClose={() => setHardwareLibrary(undefined)}
          onDone={() => {
            const { id, value } = hardwareLibrary;
            const mark = patternMarks.find((item) => item.id === id);
            const piece = fixture.pieces.find(({ pieceId }) => pieceId === mark?.pieceId);
            const point = mark && markPath(fixture, mark)[0];
            const at = piece && point && seatHardware(fixture, piece.pieceId, point, value);
            if (!piece || !at) {
              setFinishError(true);
              setFinishMessage('This hardware needs more room on the cloth.');
              return;
            }
            writePatternMarks(
              patternMarks.map((item) =>
                item.id !== id
                  ? item
                  : { ...item, hardware: value, points: [toPieceFraction(piece, at)] },
              ),
            );
            setFinishError(false);
            setFinishMessage(value.kind + ' updated');
            setHardwareLibrary(undefined);
          }}
        />
      )}
      {laceDraft && (
        <FinishSettingsDialog
          sheet
          open
          title='Lacing'
          confirmLabel='Apply'
          confirmDisabled={Boolean(laceReadings?.error)}
          onOpenChange={(open) => {
            if (!open) {
              setLaceDraft(undefined);
              setLaceFirst(undefined);
              setFinishError(false);
              setFinishMessage('');
            }
          }}
          onCancel={() => {
            setLaceDraft(undefined);
            setLaceFirst(undefined);
            setFinishError(false);
            setFinishMessage('');
          }}
          onConfirm={commitLacing}
          closeOnConfirm={false}
        >
          {(report) => (
            <>
              <LacingFields
                onInvalid={report}
                value={laceDraft.value}
                onChange={(value) => {
                  setLaceDraft({ ...laceDraft, value: { ...laceDraft.value, ...value } });
                  setFinishError(false);
                }}
              />
              {laceReadings?.rows && (
                <div
                  className='grid gap-1 border-t border-hairline pt-2'
                  aria-label='Eyelet row checks'
                >
                  {laceReadings.rows.map(
                    ({ pieceId, minimumPitchMm, maximumPitchMm, clearanceMm }, index) => {
                      const pitch =
                        maximumPitchMm - minimumPitchMm < 0.1
                          ? minimumPitchMm.toFixed(1)
                          : minimumPitchMm.toFixed(1) + '–' + maximumPitchMm.toFixed(1);
                      return (
                        <Row
                          key={index}
                          label={
                            (index === 0 ? 'A · ' : 'B · ') +
                            (patternToolLabels.get(pieceId) ?? pieceId)
                          }
                          value={
                            pitch + ' mm pitch · ' + clearanceMm.toFixed(1) + ' mm cut clearance'
                          }
                        />
                      );
                    },
                  )}
                </div>
              )}
              {(laceReadings?.error || finishError) && (
                <p role='alert' className='pt-2 text-micro text-error'>
                  {laceReadings?.error ?? finishMessage}
                </p>
              )}
            </>
          )}
        </FinishSettingsDialog>
      )}
      {zipLibrary && (
        <ZipperLibrary
          value={zipLibrary.value}
          error={finishError ? finishMessage : undefined}
          onChange={(value) => {
            setZipLibrary({ ...zipLibrary, value });
            setFinishError(false);
          }}
          onClose={() => {
            setZipLibrary(undefined);
            setFinishError(false);
          }}
          onDone={() => {
            if (writeZipper(zipLibrary.seamId, zipLibrary.value)) setZipLibrary(undefined);
          }}
        />
      )}
      {buttonStand && standSettings && (
        <FinishSettingsDialog
          sheet
          open
          title='Button stand'
          confirmLabel='Apply'
          closeOnConfirm={false}
          onCancel={() => {
            setButtonStand(undefined);
            setFinishError(false);
            setFinishMessage('');
          }}
          onOpenChange={(open) => {
            if (!open) {
              setButtonStand(undefined);
              setFinishError(false);
              setFinishMessage('');
            }
          }}
          onConfirm={() => applyButtonStand(buttonStand, standSettings)}
        >
          {(report) => (
            <>
              <ButtonStandFields
                onInvalid={report}
                value={standSettings}
                onChange={(value) => {
                  setStandSettings(value);
                  setFinishError(false);
                  setFinishMessage('');
                }}
              />
              {finishError && (
                <Text component='p' role='alert' variant='errorLabel'>
                  {finishMessage}
                </Text>
              )}
            </>
          )}
        </FinishSettingsDialog>
      )}
      {buttonEdit && buttonEditDraft && (
        <FinishSettingsDialog
          sheet
          open
          title={'Edit ' + buttonEdit.name}
          confirmLabel='Apply'
          closeOnConfirm={false}
          onOpenChange={(open) => {
            if (!open) setButtonEdit(undefined);
          }}
          onCancel={() => setButtonEdit(undefined)}
          onConfirm={() => {
            try {
              const piece = fixture.pieces.find(({ pieceId }) => pieceId === buttonEdit.a.pieceId);
              const angle = buttonEditDraft.holeAngle + (piece?.grainDegrees ?? 90) - 90;
              const oldLabel = buttonCatalog.find(
                ([kind]) => kind === buttonEdit.finish?.button,
              )?.[1];
              const newLabel = buttonCatalog.find(
                ([kind]) => kind === buttonEditDraft.finish.button,
              )?.[1];
              updateFasteners(
                fasteners.map((entry) =>
                  entry.id === buttonEdit.id
                    ? {
                        ...entry,
                        diameterMm: buttonEditDraft.diameterMm,
                        holeAngle: (((angle % 360) + 540) % 360) - 180,
                        name: entry.name === oldLabel ? newLabel ?? entry.name : entry.name,
                        finish: buttonEditDraft.finish,
                      }
                    : entry,
                ),
              );
              setButtonEdit(undefined);
            } catch (reason) {
              setButtonEditError(reason instanceof Error ? reason.message : String(reason));
            }
          }}
        >
          {(report) => (
            <>
              <ButtonFinishFields
                onInvalid={report}
                value={buttonEditDraft}
                onChange={(next) => {
                  setButtonEditDraft(next);
                  setButtonEditError('');
                }}
              />
              {buttonEditError && (
                <Text component='p' role='alert' variant='errorLabel'>
                  {buttonEditError}
                </Text>
              )}
            </>
          )}
        </FinishSettingsDialog>
      )}
      {edgeLibrary && (
        <EdgeFinishLibrary
          value={edgeLibrary.value}
          target={
            fixture.pieceDisplayNames.get(edgeLibrary.edge.pieceId) ?? edgeLibrary.edge.pieceId
          }
          error={finishError ? finishMessage : undefined}
          onChange={(value) => {
            setEdgeLibrary({ ...edgeLibrary, value });
            setFinishError(false);
          }}
          onClose={() => {
            setEdgeLibrary(undefined);
            setFinishError(false);
          }}
          onDone={() => {
            if (writeEdgeFinish(edgeLibrary.edge, edgeLibrary.value)) setEdgeLibrary(undefined);
          }}
        />
      )}
      {seamLibrary && (
        <SeamFinishLibrary
          value={seamLibrary.value}
          target={fixture.seams.find(({ id }) => id === seamLibrary.seamId)?.name}
          onChange={(value) => setSeamLibrary({ ...seamLibrary, value })}
          onClose={() => setSeamLibrary(undefined)}
          onDone={() => {
            writeSeamFinish(seamLibrary.seamId, seamLibrary.value);
            setSeamLibrary(undefined);
          }}
        />
      )}
      {showShortcuts && keyboardHints && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open
          title='Keyboard shortcuts'
          confirmLabel='Done'
          onOpenChange={setShowShortcuts}
          onCancel={() => setShowShortcuts(false)}
          onConfirm={() => setShowShortcuts(false)}
        >
          <dl className='grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-2 gap-y-2 text-micro sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-4'>
            {[
              ['V', 'Edit patterns'],
              ['A / O', 'Add point / Measure from the other end'],
              ['K', 'Draft point'],
              ['Shift + H', 'Pan the pattern canvas'],
              ['P / R / C / H', 'Pen / Rectangle / Circle / Ellipse'],
              ['Shift + F / Home', 'Fit view'],
              ['L / F / B', 'Internal line / French curve / Curve'],
              ['+ / −', 'Zoom the active view'],
              ['2 / 8 (3D)', 'Front / Back'],
              ['6 / 4 (3D)', 'Left / Right'],
              ['3 / 1 (3D)', 'Front three-quarter views'],
              ['5 / 0 (3D)', 'Top / Bottom'],
              ['↑ ↓ ← →', 'Move selection by 1 mm'],
              ['Shift + ↑ ↓ ← →', 'Move selection by 10 mm'],
              ['Z / Shift + V', 'Edit contour'],
              ['Shift + A', 'Show / Hide mannequin'],
              ['G / Shift + R', 'Draw internal line / ellipse'],
              ['Shift + G / Enter', 'Internal polygon / Finish'],
              ['X / Delete', 'Insert / delete focused line or outline point'],
              ['R / H (2D)', 'Create rectangle / ellipse pattern'],
              ['Shift + S', 'Draw outline'],
              ['X / Shift + C', 'Cut pattern'],
              ['T / O (Measure)', 'Measure / Reverse outline'],
              ['W / O (2D)', 'Sew / Reverse side B'],
              ['Enter (Ratio)', 'Finish side A / sew side B'],
              ['N / M', 'Notch / Mark'],
              ['Shift + N / Shift + M', 'Segment / multi-edge sewing'],
              ['Shift + pick (Sew)', 'Extend edges / longer path in Free'],
              ['Del / Backspace (sewing)', 'Undo the last span or endpoint'],
              ['Shift + B', 'Edit the selected seam'],
              ['S / J / I', 'Spread / Gather / Pleat'],
              ['E', 'Elastic'],
              ['D / Y', 'Dart / Fish-eye dart'],
              ['Shift + Y', 'Show / Hide grade lines'],
              ['J', 'Apply or edit topstitch on the selected line'],
              [
                'Shift + K / Shift + L / ;',
                'Topstitch segment / free / selected seam',
              ],
              ['Shift + I / Shift + P', 'Pin a point / Pin an area with a box'],
              ['Q / W / E (3D)', 'Select / Move / Rotate'],
              ['Q / E (placing)', 'Rotate the selected piece in 15° steps'],
              ['Space', 'Start / Stop simulation'],
              ['Delete / Backspace', 'Delete the active element'],
              ['Esc', 'Cancel the tool or clear selection'],
              ['Ctrl / ⌘ + Z', 'Undo'],
              ['Ctrl / ⌘ + Shift + Z / Ctrl + Y', 'Redo'],
              ['Ctrl / ⌘ + A', 'Select all patterns'],
              ['Ctrl / ⌘ + C / V', 'Copy / Paste color or artwork'],
              ['Ctrl + [ / ]', 'Clone linked layer above / below'],
              ['Ctrl / ⌘ + O', 'Import DXF / RUL'],
              ['Ctrl / ⌘ + S', 'Save placement'],
              ['?', 'Show keyboard shortcuts'],
            ].map(([keys, action]) => (
              <div key={keys} className='contents'>
                <dt>
                  <kbd>{keys}</kbd>
                </dt>
                <dd>{action}</dd>
              </div>
            ))}
          </dl>
        </ConfirmationModal>
      )}
      {pendingDeletion && (
        <ConfirmationModal
          contentData={{ 'data-cad-dialog': '' }}
          open
          title='Delete pattern piece'
          description={`Delete ${pendingDeletion.name} and its connections to other pieces?`}
          confirmLabel='Delete piece'
          confirmDisabled={toolUnavailable || !canDeletePiece(pendingDeletion.pieceId)}
          cancelRef={cancelPieceDeletion}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelPieceDeletion.current?.focus({ preventScroll: true });
          }}
          onOpenChange={(open) => {
            if (!open) setPiecePendingDelete(undefined);
          }}
          onConfirm={() => deletePiece(pendingDeletion)}
        >
          <div className='grid gap-3 [overflow-wrap:anywhere]'>
            <Text component='p'>
              Delete <strong>{pendingDeletion.name}</strong> from this pattern?
            </Text>
            <Text component='p'>
              This also removes its connections. Other pieces stay.
            </Text>
            {pendingDeletion.removed.length > 0 && (
              <dl className='grid gap-1 border-y border-hairline py-2 text-control'>
                {pendingDeletion.removed.map(([label, count]) => (
                  <div key={label} className='flex justify-between gap-2'>
                    <dt>{label}</dt>
                    <dd>{count}</dd>
                  </div>
                ))}
              </dl>
            )}
            {pendingDeletion.checkAnchors && (
              <Text component='p'>Check linked measurements and callouts for missing anchors.</Text>
            )}
          </div>
        </ConfirmationModal>
      )}
      <CadWorkbenchStudioRailsV1
        className='flex-1'
        data={{
          designName,
          form: {
            mannequin: {
              value: modelId,
              options: modelChoices.map(({ value, label }) => ({ value: Number(value), label })),
            },
            mannequinVisible: showBody,
            selectedPieceKeys: selectedKeys,
            pieces: pieceRows.map(({ identity }) => ({
              objectKey: identity.key,
              pieceId: identity.pieceId,
              label:
                artwork.pieces.find(({ pieceId }) => pieceId === identity.pieceId)?.label ??
                identity.pieceId,
            })),
          },
          library: {
            material: {
              value: design.material,
              options: VISUAL_UNCALIBRATED_CLOTH_PRESETS.map(({ id, label }) => ({
                value: id,
                label:
                  id === design.material && mixedFabrics
                    ? 'mixed fabrics'
                    : id === design.material && design.catalogFabric
                      ? design.catalogFabric.name
                      : drapeFabrics.get(id)?.label ?? label,
              })),
            },
            color: {
              value: design.color,
              options: colors.some(({ value }) => value === design.color)
                ? colors
                : [
                    ...colors,
                    {
                      value: design.color,
                      label: design.catalogFabric?.color || design.color,
                      swatchCss: design.color,
                    },
                  ],
            },
            graphics: [...artwork.images].map(([value, image]) => ({
              value,
              label: image.placement?.name ?? image.fileName,
            })),
            appliedGraphicIds: [...artwork.images.keys()],
          },
          specs: {
            size: {
              value: fixture.projection.sizeToken,
              options: fixture.sizeOptions.map((value) => ({ label: value, value })),
            },
            operations: navigation,
          },
          selectedSeamId: seamMode === 'single' ? seam?.id ?? null : null,
          seams: fixture.seams.map((operation) => ({
            id: operation.id,
            label:
              operation.name +
              (operation.finish ? ' · ' + seamFinishPresets[operation.finish.kind].label : ''),
            operationNumber: operation.operationNumber,
            sides: displayedSeamSides
              .get(operation.id)!
              .flat()
              .map((side) => ({
                pieceLabel: fixture.pieceDisplayNames.get(side.pieceId) ?? side.pieceId,
                lengthLabel: `${side.lengthMm.toFixed(1)} mm`,
              })),
          })),
        }}
        actions={{
          onSelectPiece: (key, { toggle }) => {
            const row = pieceRows.find(({ identity }) => identity.key === key);
            if (!row) return;
            if (seamActionsOpen && !finishing) clearSeamFocus();
            selectPiece(row.identity.pieceId, toggle);
          },
          onSelectMannequin: changeMannequin,
          onSelectSize:
            fixture.sizeOptions.length > 1 && !running && !importing && !draft.dirty
              ? chooseSize
              : undefined,
          onMannequinVisibleChange: setShowBody,
          onSelectMaterial: running
            ? undefined
            : (material) =>
                updateDesign({
                  material: material ?? VISUAL_UNCALIBRATED_CLOTH_PRESETS[0]!.id,
                }),
          onSelectColor: (color) => updateDesign({ color: color ?? colors[0].value }),
          onSelectOperation: selectSeam,
          onSelectSeam: (id) => {
            const index = fixture.seams.findIndex((candidate) => candidate.id === id);
            if (index >= 0) selectSeam(index);
          },
        }}
        reviewOnly
        onOpenRightRail={() => {
          if (dockedTechPack) {
            cancelCalloutPlacement();
            setTechPackOpen(false);
          }
        }}
        hideSummarySeams
        hideSummaryMaterials={Boolean(focusedPiece)}
        hideMannequinControls
        libraryRequest={exportLibraryRequest}
        libraryMaterialPicker={
          <div id='lekalo-export-fabric' tabIndex={-1}>
            <ShirtCatalogPicker
              selected={design.catalogFabric}
              value={design.material}
              disabled={running || importing}
              presets={VISUAL_UNCALIBRATED_CLOTH_PRESETS.map(({ id, label }) => ({
                value: id,
                label: drapeFabrics.get(id)?.label ?? label,
              }))}
              onPreset={(material) => updateDesign({ material, catalogFabric: undefined })}
              onPick={(fabric) =>
                updateDesign({
                  catalogFabric: fabric,
                  material: estimateFabricPreset(fabric),
                  ...(fabric.hex ? { color: fabric.hex } : {}),
                })
              }
              onSignedIn={() => void modelCatalog.refetch()}
            />
          </div>
        }
        libraryContent={
          <div className='space-y-2'>
            <div className='flex flex-wrap gap-1'>
              <ShirtTextArtwork
                artwork={artwork}
                onSelect={(pieceId) => {
                  selectPiece(pieceId);
                  setEditingGraphicId(pieceId);
                }}
              />
              {selectedPieceId && artwork.images.get(selectedPieceId)?.placement && (
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  aria-pressed={artwork.images.get(selectedPieceId)?.placement?.repeat}
                  disabled={artwork.status !== 'ready'}
                  onClick={() => {
                    const placement = artwork.images.get(selectedPieceId)?.placement;
                    if (placement)
                      void artwork.changePlacement(selectedPieceId, {
                        ...placement,
                        repeat: !placement.repeat,
                      });
                  }}
                >
                  Repeat print
                </Button>
              )}
            </div>
            <div id='lekalo-export-print' tabIndex={-1}>
              <ShirtArtworkPanel
                artwork={artwork}
                selectedPieceId={selectedPieceId}
                onSelectPiece={selectPiece}
                onEditGraphic={setEditingGraphicId}
              />
            </div>
          </div>
        }
        assembly={
          hasSewing && (
            <AssemblyChecklist
              problems={assemblyProblems}
              skippedSeams={fixture.seams
                .filter(({ id }) => skippedSeams.has(id))
                .map(({ id, name }) => ({ id, name: name || 'seam' }))}
              heldOutPieces={[
                ...new Set(
                  patternMarks.flatMap(({ pieceId, skipFitting }) =>
                    skipFitting ? [pieceId] : [],
                  ),
                ),
              ].map((id) => ({ id, name: assemblyName(id) ?? 'piece' }))}
              where={assemblyWhere}
              detail={assemblyDetail}
              fixes={assemblyFixes}
              disabled={running || importing}
              onSelect={selectAssemblyProblem}
              onFix={fixAssembly}
              onUnskipSeam={(id) => {
                const target = assemblySeam(id);
                if (target) skipInFitting([target], false);
              }}
              onRestorePiece={(id) =>
                writePatternMarks(
                  patternMarks.filter((mark) => !(mark.pieceId === id && mark.skipFitting)),
                )
              }
              onPlayAnyway={playAnyway}
              onShownChange={setAssemblyShown}
            />
          )
        }
        reviewOperations={
          <PatternImportDxfPhaseECadTableDraftOperationsPanelV1
            editor={
              seamMode === 'single' && seam ? (
                <div className='space-y-2 p-3'>
                  <section
                    className='grid gap-1 border-b border-hairline pb-2'
                    aria-label='Operation in fitting'
                  >
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      className='justify-self-start'
                      disabled={running || importing || Boolean(pendingZipOpening)}
                      onClick={() => toggleOperationInFitting(seam)}
                    >
                      {seamSkipped ? 'Include in fitting' : 'Skip in fitting'}
                    </Button>
                    {seamSkipped && (
                      <Text component='p' role='status' size='micro'>
                        Skipped in fitting
                      </Text>
                    )}
                    {seam.zipper && fittingOperationGroup(fixture.seams, seam).length > 1 && (
                      <Text component='p' size='micro'>
                        Operations on this zipper change together.
                      </Text>
                    )}
                  </section>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={running || importing}
                    onClick={useConstructionPaths}
                  >
                    Use sewing lines in fitting
                  </Button>
                  {displayedSeamSides.get(seam.id)!.map((spans, index) => (
                    <div key={index} className='space-y-0.5'>
                      {(index === 1 && seam.proportional && seam.direction === 'reversed'
                        ? [...spans].reverse()
                        : spans
                      ).map((side, i) => (
                        <Text key={i} component='p' size='micro'>
                          {index === 0 ? 'A' : 'B'}
                          {spans.length > 1 ? i + 1 : ''} ·{' '}
                          {fixture.pieceDisplayNames.get(side.pieceId) ?? side.pieceId} ·{' '}
                          {side.lengthMm.toFixed(1)} mm
                        </Text>
                      ))}
                    </div>
                  ))}
                  <Text component='p' size='micro'>
                    {seam.direction === 'same' ? 'Same direction' : 'Reversed direction'}
                  </Text>
                  {finishing && !seam.id.startsWith('layer:') && !seam.zipper && (
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      onClick={() => lockFinishingSeams([seam.id], Boolean(seam.equalLength))}
                    >
                      {seam.equalLength ? 'Unlock equal length' : 'Lock equal length'}
                    </Button>
                  )}
                  {seam.zipper && (
                    <Row
                      label='Zipper'
                      value={
                        seam.zipper.settings.installation + ' · ' + seam.zipper.stockMm / 10 + ' cm'
                      }
                    />
                  )}
                  <section
                    className='grid gap-1 border-t border-hairline pt-2'
                    aria-label='Seam finish'
                  >
                    {seam.finish && (
                      <Row label='Seam finish' value={seamFinishPresets[seam.finish.kind].label} />
                    )}
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={running || importing || seam.id.startsWith('layer:')}
                      onClick={() => showSeamFinishLibrary(seam.id)}
                    >
                      {seam.finish ? 'Edit seam finish' : 'Set seam finish'}
                    </Button>
                  </section>
                  <FoldSeamControl
                    fixture={fixture}
                    seam={seam}
                    marks={patternMarks}
                    disabled={running || importing || seamSkipped || Boolean(pendingZipOpening)}
                    onChange={writePatternMarks}
                  />
                  {!finishing && (allowancePressAvailable || seam.allowancePress) && (
                    <AllowancePressControl
                      value={seam.allowancePress}
                      available={allowancePressAvailable}
                      conflicts={allowancePressConflicts}
                      disabled={running || importing}
                      sides={[allowancePressSides![0]!, allowancePressSides![1]!]}
                      onChange={(allowancePress) => writeSeamReview({ allowancePress })}
                    />
                  )}
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={running || importing || seam.id.startsWith('layer:')}
                    onClick={editSelectedSeam}
                  >
                    Edit seam
                  </Button>
                  {unlinkMultiEdge && (
                    <>
                      <Button
                        type='button'
                        size='xs'
                        variant='secondary'
                        disabled={running || importing || Boolean(unlinkMultiEdge.reason)}
                        onClick={unlinkSelectedMultiEdgeSeam}
                        title={
                          unlinkMultiEdge.reason ??
                          'Keep the matching sections as independent seams'
                        }
                      >
                        Unlink M:N
                      </Button>
                      {unlinkMultiEdge.reason && (
                        <Text component='p' size='micro'>
                          {unlinkMultiEdge.reason}
                        </Text>
                      )}
                    </>
                  )}
                  {finishing && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={!canInspectAssembly}
                      title={canInspectAssembly ? undefined : 'Run a fitting to inspect inside'}
                      onClick={() => openInsideAssembly('seam:' + seam.id)}
                    >
                      Inspect inside
                    </Button>
                  )}
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={running || importing}
                    onClick={topstitchSeam}
                  >
                    Topstitch seam
                  </Button>
                  {!seam.sideATail?.length && !seam.sideBTail?.length && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={running || importing}
                      aria-pressed={Boolean(seam.pressFlat)}
                      onClick={toggleSeamPress}
                    >
                      {seam.pressFlat ? 'Release seam flattening' : 'Flatten joined seam'}
                    </Button>
                  )}
                  {customSeams.some(
                    ({ id, preserveBaseGeometry }) => id === seam.id && !preserveBaseGeometry,
                  ) && (
                    <div className='flex flex-wrap gap-1' aria-label='Assembly Order sequence'>
                      {([-1, 1] as const).map((delta) => (
                        <Button
                          key={delta}
                          type='button'
                          size='xs'
                          variant='secondary'
                          disabled={
                            running ||
                            importing ||
                            !customSeams.some(
                              ({ id, preserveBaseGeometry }) =>
                                id === fixture.seams[selectedIndex + delta]?.id &&
                                !preserveBaseGeometry,
                            )
                          }
                          onClick={() => moveSelectedSeam(delta)}
                        >
                          {delta < 0 ? 'Move seam up' : 'Move seam down'}
                        </Button>
                      ))}
                    </div>
                  )}
                  {mirrorSeam && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      onClick={() => selectSeam(mirrorSeamIndex)}
                    >
                      Mirrored seam #{mirrorSeam.operationNumber}
                    </Button>
                  )}
                  {selectedSeamEdit && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={running || importing || Boolean(pendingZipOpening)}
                      onClick={removeSelectedSeamEdits}
                    >
                      {removeSeamLabel}
                    </Button>
                  )}
                </div>
              ) : null
            }
            compactReview
            reviewList
            result={null}
            operationNumber={seam?.operationNumber}
            navigation={navigation}
            onSelectOperation={selectSeam}
          />
        }
        workspaceHeader={{
          compact: compactCommands,
          finishing,
          onModeChange: setWorkspace,
          modeDisabled: toolUnavailable,
          document: (
            <>
              <CadWorkbenchFittingActionsV1
                part='file'
                desktop={!compactCommands}
                fileTitle={compactCommands && compactStatus ? compactStatus + ' · ' + documentTitle : documentTitle}
                fileAction={compactCommands && (
                  <>
                    {documentStatus}
                    {exportMenu}
                  </>
                )}
                file={[
                  ...(techCardEntry
                    ? [
                        {
                          label: 'Back to tech card',
                          run: () =>
                            navigate(
                              `${ROUTES.singleTechCard.replace(':id', String(techCardEntry.techCardId))}?tab=patterns`,
                            ),
                        },
                      ]
                    : []),
                  {
                    label: 'save',
                    run: () => void saveServerProject(false),
                    disabled: importing || running || serverState === 'saving',
                  },
                  ...(techCardEntry
                    ? []
                    : [
                        {
                          label: 'save as',
                          run: () =>
                            setSaveAsTitle(displayPatternProjectTitle(remoteProject?.title)),
                          disabled: importing || running || serverState === 'saving',
                        },
                      ]),
                  {
                    label: 'open',
                    run: () => void showServerProjects(),
                    disabled: importing || running || draft.dirty,
                  },
                  {
                    label: 'New project',
                    run: () => setNewProjectFields({ name: 'Untitled', size: 'M' }),
                    disabled: importing || running || draft.dirty,
                  },
                  {
                    label: 'Open draft project',
                    run: () => void showDraftProjects(),
                    disabled: importing || running || draft.dirty,
                  },
                  {
                    label: 'Import DXF / RUL',
                    run: () => inputRef.current?.click(),
                    disabled: importing || running || draft.dirty,
                  },
                  {
                    label: 'Open project ZIP',
                    run: () => archiveInputRef.current?.click(),
                    disabled: importing || running || draft.dirty,
                  },
                  {
                    label: 'Add grading rules (.rul)',
                    run: () => rulInputRef.current?.click(),
                    disabled: !sourceFiles || importing || running || draft.dirty,
                  },
                  {
                    label: 'Open sample shirt',
                    run: () => void openSample(),
                    disabled:
                      (fixture.canonicalShirt && fixture.archiveId === sampleProject) ||
                      importing ||
                      running ||
                      draft.dirty,
                  },
                  {
                    label: 'Reference shirt placement',
                    run: showReferencePose,
                    disabled:
                      fixture.canonicalShirt ||
                      fixture.pieces.length < shirtReferenceRoles.length ||
                      importing ||
                      running ||
                      draft.dirty,
                  },
                  ...(referencePose
                    ? [
                        {
                          label: 'Use manual placement',
                          run: clearReferencePose,
                          disabled: importing || running,
                        },
                      ]
                    : []),
                  {
                    label: 'Reset placement',
                    run: resetPlacement,
                    disabled: !canResetPlacement || running || importing,
                  },
                  {
                    label: 'Save placement',
                    run: save,
                    disabled: (!persistentLayout && !draft.dirty) || running || importing,
                  },
                  ...(keyboardHints
                    ? [{ label: 'Keyboard shortcuts', run: () => setShowShortcuts(true) }]
                    : []),
                ]}
              />
            </>
          ),
          history: (
            <CadWorkbenchFittingActionsV1
              part='history'
              desktop={!compactCommands}
              file={[]}
              undo={canStep(-1) ? () => stepHistory(-1) : undefined}
              redo={canStep(1) ? () => stepHistory(1) : undefined}
            />
          ),
          actions: (
            <>
              {documentStatus}
              {exportMenu}
            </>
          ),
        }}
        specsTools={
          <div className='mb-3 space-y-3 pb-2'>
            <div className='grid grid-cols-2 gap-1' role='toolbar' aria-label='Specs tools'>
              <Text component='span' size='micro' className='col-span-full'>Measure</Text>
              {(
                [
                  ['measure-point', 'Point'],
                  ['measure-line', 'Line'],
                  ['measure-edge', 'Edge'],
                  ['callout', 'Callout'],
                ] as const
              ).map(([mode, label]) => (
                <Button
                  key={mode}
                  type='button'
                  size='xs'
                  variant='secondary'
                  aria-label={mode === 'callout' ? label : `Measure ${label}`}
                  aria-pressed={mode === 'callout' ? canvasSpecs.mode === mode : undefined}
                  onClick={() => {
                    if (mode === 'callout') {
                      setTechPackTab('callouts');
                      setTechPackOpen(true);
                      setViewMode('split');
                    } else
                      beginMeasure(
                        mode === 'measure-point'
                          ? 'pin'
                          : mode === 'measure-edge'
                            ? 'along'
                            : 'straight',
                      );
                  }}
                >
                  {label}
                </Button>
              ))}
              <Button
                type='button'
                size='xs'
                variant='secondary'
                className='col-span-full'
                aria-pressed={measuringSurface}
                disabled={!surfaceChart || running}
                title={!surfaceChart ? 'Fit the garment to measure it' : undefined}
                onClick={beginSurfacePom}
              >
                Measure 3D
              </Button>
            </div>
            {canvasSpecs.mode && (
              <div className='space-y-2 border-b border-hairline pb-2'>
                {canvasSpecs.mode === 'callout' && (
                  <Input
                    name='canvas-callout'
                    placeholder='Callout text'
                    aria-label='Callout text'
                    value={canvasSpecs.text}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                      canvasSpecs.setText(event.target.value)
                    }
                  />
                )}
                <Text component='p' role='status' size='micro'>
                  {canvasSpecs.first
                    ? 'Pick the second point on the same piece.'
                    : 'Pick a point on the 2D piece.'}
                </Text>
                {canvasSpecs.error && (
                  <Text component='p' role='alert' variant='errorLabel'>
                    {canvasSpecs.error}
                  </Text>
                )}
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  onClick={() => canvasSpecs.begin()}
                >
                  Cancel measurement
                </Button>
              </div>
            )}
            {patternMarks
              .filter((mark) => mark.mode.startsWith('measure'))
              .map((mark) => (
                <div key={mark.id} className='flex items-center justify-between gap-1'>
                  <Text component='span' size='micro'>
                    {mark.pieceId} · {markLabel(mark, markPath(fixture, mark))}
                  </Text>
                  <Button
                    type='button'
                    size='xs'
                    variant='underline'
                    aria-label={`Remove mark on ${mark.pieceId}`}
                    onClick={() =>
                      writePatternMarks(patternMarks.filter(({ id }) => id !== mark.id))
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}
            {surfaceMeasurements.map((measurement, index) => (
              <Row
                key={measurement.id}
                label={`3D measurement ${index + 1}`}
                value={
                  <div className='flex items-center gap-2'>
                    {shirtSurfaceDistanceMm(measurement).toFixed(1)} mm
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      aria-label={`Remove 3D measurement ${index + 1}`}
                      onClick={() =>
                        writeSurfaceMeasurements(
                          surfaceMeasurements.filter(({ id }) => id !== measurement.id),
                        )
                      }
                    >
                      Remove
                    </Button>
                  </div>
                }
              />
            ))}
          </div>
        }
        selectedSummaryTitle={
          editingGraphic ? 'Edit Graphic' : finishing ? 'Finish Properties' : 'Piece Summary'
        }
        replaceSummary={Boolean(editingGraphic)}
        selectedSummary={
          editingGraphic?.placement && editingGraphicId ? (
            <ShirtGraphicEditor
              key={editingGraphicId}
              artwork={artwork}
              image={{ ...editingGraphic, placement: editingGraphic.placement }}
              pieceId={editingGraphicId}
              onClose={() => setEditingGraphicId(undefined)}
            />
          ) : (
            focusedPiece && (
              <div className='mb-2 space-y-3 border-b border-hairline pb-2'>
                {!finishing &&
                  sourceFixture.panelLayout?.stage?.unit &&
                  !collarUnitOpen &&
                  [...collarSourceIds, ...collarUnitIds].some(
                    (id) => id === focusedPiece.pieceId,
                  ) && (
                    <Button
                      ref={collarUnitPieceButton}
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={toolUnavailable}
                      className='min-h-8'
                      onClick={() => beginCollarUnit(true)}
                    >
                      {collarUnitLinked ? 'Adjust collar unit' : 'Link collar unit'}
                    </Button>
                  )}
                {!finishing && focusedEdit && focusedCut && (
                  <ShirtPieceInspector
                    key={focusedPiece.pieceId}
                    name={focusedEdit.name}
                    canvasLabel={focusedFeatures?.pieceLabel ?? focusedEdit.name}
                    grain={focusedFeatures?.grain?.angleDeg}
                    quantity={focusedCutQuantity}
                    review={review && (
                      <div className='grid gap-1 text-small'>
                        <span>{review.description}</span>
                        <NativeReview base={baseFixture} id={focusedPiece.pieceId} edit={focusedEdit}
                          change={changeFocusedPiece} disabled={toolUnavailable} />
                        {review.reason ? <span>{review.reason}</span> : (
                          <Button type='button' size='xs' variant='secondary'
                            disabled={toolUnavailable}
                            aria-pressed={review.stamp === focusedEdit.importStamp}
                            onClick={() => changeFocusedPiece({
                              importStamp: review.stamp === focusedEdit.importStamp ? undefined : review.stamp,
                            })}>
                            {review.stamp === focusedEdit.importStamp ? 'Confirmed · undo' : 'Confirm scale and cutting'}
                          </Button>
                        )}
                      </div>
                    )}
                    slot={fixture.patternSlots?.get(focusedPiece.pieceId)}
                    weightGsm={fixture.fabricByPiece?.get(focusedPiece.pieceId)?.weightGsm}
                    unresolvedSeams={unresolvedSheetSeams(
                      fixture.sheetLayers,
                      focusedPiece.pieceId,
                    )}
                    attachmentNotice={sheetAttachment(fitAssembly, focusedPiece.pieceId)}
                    fuseWeight={focusedEdit.interfacing?.weight}
                    onFuseWeight={
                      focusedEdit.interfacing
                        ? (weight) => {
                            if (focusedEdit.interfacing)
                              changeFocusedPiece({
                                interfacing: { ...focusedEdit.interfacing, weight },
                              });
                          }
                        : undefined
                    }
                    order={focusedEdit.layerOrder}
                    onOrder={(layerOrder) => changeFocusedPiece({ layerOrder })}
                    hidden={focusedEdit.hiddenIn3d}
                    locked={focusedEdit.lockMovement}
                    disabled={toolUnavailable}
                    deleteButton={deleteAction}
                    canCreateLining={!hasLinkedLining && !liningSourceId}
                    allowance={
                      canEditFocusedAllowance
                        ? focusedEdit.allowanceMm ?? 0
                        : focusedSewing &&
                          (cutVisible(focusedPiece.pieceId)
                            ? 'Hide cut contour'
                            : 'Show cut contour')
                    }
                    canEditAllowance={canEditFocusedAllowance}
                    allowanceVisible={cutVisible(focusedPiece.pieceId)}
                    onToggleAllowance={() => {
                      const id = focusedPiece.pieceId;
                      setCutVisibility((prior) => new Map(prior).set(id, !cutVisible(id)));
                    }}
                    fusing={focusedFusing}
                    onName={(name) =>
                      changeFocusedPiece({
                        name,
                        canvasLabel: focusedFeatures?.pieceLabel ?? focusedEdit.name,
                      })
                    }
                    onCanvasLabel={(canvasLabel) => changeFocusedPiece({ canvasLabel })}
                    onGrain={(value) =>
                      changeFocusedPiece({ grainAngleDeg: ((value % 360) + 360) % 360 })
                    }
                    onQuantity={(cutQuantity) => changeFocusedPiece({ cutQuantity })}
                    onSlot={(patternSlot) => changeFocusedPiece({ patternSlot })}
                    onToggleVisibility={() =>
                      changeFocusedPiece({ hiddenIn3d: !focusedEdit.hiddenIn3d })
                    }
                    onToggleLock={() =>
                      changeFocusedPiece({ lockMovement: !focusedEdit.lockMovement })
                    }
                    onFit={() => focusPattern(false)}
                    onAllowance={(allowanceMm) => {
                      if (allowanceMm !== (focusedEdit.allowanceMm ?? 0))
                        changeFocusedPiece({ allowanceMm });
                    }}
                    mirror={
                      <ShirtSymmetryPanel
                        summaryRef={symmetrySummary}
                        blocked={symmetryBlocker(focusedPiece.pieceId)}
                        layers={symmetryLayers(focusedPiece.pieceId).map(({ pieceId }) => ({
                          id: pieceId,
                          name: fixture.pieceDisplayNames.get(pieceId) ?? pieceId,
                          current: pieceId === focusedPiece.pieceId,
                        }))}
                        onDetachLayer={(layerId) => {
                          if (!detachLayer(layerId)) return;
                          setSymmetryFeedback({
                            pieceId: focusedPiece.pieceId,
                            text: 'Layer detached.',
                          });
                          focusSymmetrySummary();
                        }}
                        feedback={
                          symmetryFeedback?.pieceId === focusedPiece.pieceId
                            ? symmetryFeedback
                            : undefined
                        }
                        partner={
                          focusedSymmetry && {
                            id: focusedSymmetry.id,
                            name:
                              fixture.pieceDisplayNames.get(focusedSymmetry.id) ??
                              focusedSymmetry.id,
                            sewing: focusedSymmetry.link.sewing,
                          }
                        }
                        candidates={symmetryCandidates}
                        disabled={toolUnavailable}
                        onCopy={() => copyPiece(focusedPiece.pieceId, focusedEdit.name, 'x')}
                        onCreate={(sewing) => symmetryAction(focusedPiece.pieceId, sewing)}
                        onLink={(id, sewing) => symmetryAction(focusedPiece.pieceId, sewing, id)}
                        onSelect={() => {
                          if (!focusedSymmetry) return;
                          selectPiece(focusedSymmetry.id);
                          focusSymmetrySummary();
                        }}
                        onSewing={(sewing) => symmetryAction(focusedPiece.pieceId, sewing)}
                        onUnlink={() => unlinkSymmetry(focusedPiece.pieceId)}
                      />
                    }
                    onLining={() => cloneLayer(focusedPiece.pieceId, 'under', true)}
                    onFacing={(trigger) => beginFacingTool(focusedPiece.pieceId, trigger)}
                    onDuplicate={() => copyPiece(focusedPiece.pieceId, focusedEdit.name)}
                    onDetach={liningSourceId ? () => detachLayer(focusedPiece.pieceId) : undefined}
                  />
                )}
                {selectedPatternMark?.placementKind === 'landmark' &&
                  selectedPatternMark.pieceId === focusedPiece.pieceId && (
                    <section
                      aria-label='Landmark properties'
                      className='space-y-2 border-b border-hairline pb-2'
                    >
                      <label className='grid gap-1 text-micro'>
                        Landmark name
                        <Input
                          key={selectedPatternMark.id + selectedPatternMark.text}
                          maxLength={80}
                          defaultValue={selectedPatternMark.text || 'Landmark'}
                          disabled={toolUnavailable}
                          onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                          }}
                          onBlur={(event: React.FocusEvent<HTMLInputElement>) => {
                            const text = event.currentTarget.value.trim() || 'Landmark';
                            if (text !== selectedPatternMark.text)
                              writePatternMarks(
                                patternMarks.map((mark) =>
                                  mark.id === selectedPatternMark.id ? { ...mark, text } : mark,
                                ),
                              );
                          }}
                        />
                      </label>
                      <Button
                        type='button'
                        size='xs'
                        variant='underline'
                        disabled={toolUnavailable}
                        onClick={() => {
                          writePatternMarks(
                            patternMarks.filter(({ id }) => id !== selectedPatternMark.id),
                          );
                          setSelectedMarkId(undefined);
                        }}
                      >
                        Remove landmark
                      </Button>
                    </section>
                  )}
                {selectedWaistband && (
                  <section
                    aria-label='Waistband properties'
                    className='space-y-2 border-b border-hairline pb-2'
                  >
                    <Row label={selectedWaistband.kind} value={selectedWaistband.widthMm + ' mm'} />
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={toolUnavailable}
                      onClick={() => editWaistband(selectedWaistband)}
                    >
                      Edit waistband
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={toolUnavailable}
                      onClick={() => removeWaistband(selectedWaistband)}
                    >
                      Remove waistband
                    </Button>
                  </section>
                )}
                {finishing &&
                  patternMarks
                    .filter(({ id }) => id === selectedMarkId)
                    .map((mark) =>
                      mark.hardware || mark.lacing || mark.reinforcement || mark.garmentLabel ? (
                        <section
                          key={mark.id}
                          aria-label='Selected trim'
                          className='space-y-2 border-b border-hairline pb-2'
                        >
                          <Row
                            label={
                              mark.hardware?.kind ??
                              (mark.garmentLabel
                                ? garmentLabelKindName(mark.garmentLabel.kind)
                                : mark.reinforcement
                                  ? reinforcementLabel(mark.reinforcement)
                                  : 'Lacing')
                            }
                            value={
                              mark.garmentLabel
                                ? mark.garmentLabel.widthMm +
                                  ' × ' +
                                  mark.garmentLabel.heightMm +
                                  ' mm'
                                : mark.hardware
                                  ? mark.hardware.sizeMm + ' mm'
                                  : mark.reinforcement
                                    ? mark.reinforcement.widthMm + ' mm'
                                    : mark.lacing!.count + ' eyelets per side'
                            }
                          />
                          {mark.reinforcement && (
                            <FinishNumberSetting
                              label='Width (mm)'
                              {...reinforcementWidthRange(
                                mark.reinforcement.kind === 'Boning'
                                  ? 'boning'
                                  : mark.reinforcement.kind === 'Tape'
                                    ? 'tape'
                                    : 'interfacing',
                              )}
                              value={mark.reinforcement.widthMm}
                              commitOnBlur
                              onChange={(widthMm) => {
                                try {
                                  commitReinforcement({
                                    ...mark,
                                    reinforcement: { ...mark.reinforcement!, widthMm },
                                  });
                                } catch (reason) {
                                  setFinishError(true);
                                  setFinishMessage(String(reason));
                                }
                              }}
                            />
                          )}
                          {!mark.reinforcement && (
                            <Button
                              type='button'
                              size='xs'
                              variant='underline'
                              onClick={() => editTrim(mark)}
                            >
                              Edit{' '}
                              {mark.garmentLabel ? 'label' : mark.hardware ? 'hardware' : 'lacing'}
                            </Button>
                          )}
                          <Button
                            type='button'
                            size='xs'
                            variant='underline'
                            onClick={() => {
                              writePatternMarks(patternMarks.filter(({ id }) => id !== mark.id));
                              setSelectedMarkId(undefined);
                            }}
                          >
                            Remove
                          </Button>
                        </section>
                      ) : null,
                    )}
                {finishing && activeZip?.zipper && (
                  <section
                    className='space-y-2 border-b border-hairline pb-2'
                    aria-label='Zipper properties'
                  >
                    <Row
                      label='Zipper stock'
                      value={
                        activeZip.zipper.settings.installation +
                        ' · ' +
                        canvasLength(activeZip.zipper.stockMm, canvasUnits)
                      }
                    />
                    <ZipperPositionFields
                      key={activeZip.zipper.group}
                      value={{
                        ...activeZip.zipper,
                        ...(zipTravel?.group === activeZip.zipper.group
                          ? zipTravel.change
                          : undefined),
                      }}
                      disabled={toolUnavailable}
                      pending={Boolean(pendingZipOpening)}
                      onPreview={(change) =>
                        setZipPreview(change && { group: activeZip.zipper!.group, change })
                      }
                      onCommit={(change) => applyZipPosition(activeZip.zipper!.group, change)}
                    />
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={Boolean(pendingZipOpening)}
                      onClick={() => {
                        setFinishError(false);
                        setZipLibrary({ seamId: activeZip.id, value: activeZip.zipper!.settings });
                      }}
                    >
                      Edit zipper
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={Boolean(pendingZipOpening)}
                      onClick={() => removeZipper(activeZip.zipper!.group)}
                    >
                      Remove zipper
                    </Button>
                  </section>
                )}
                {finishing && finishingPick.picked?.pieceId === focusedPiece.pieceId && (
                  <FinishSelection
                    fixture={fixture}
                    edge={finishingPick.picked}
                    onSeam={(id) => showSeamFinishLibrary(id)}
                    onEdge={() => showEdgeFinishLibrary(finishingPick.picked)}
                    onRemoveEdge={() => {
                      if (finishingPick.picked) writeEdgeFinish(finishingPick.picked);
                    }}
                  />
                )}
                {!finishing && focusedDraftGrade && (
                  <ShirtGradeFields
                    key={'grading:' + focusedDraftGrade.id}
                    baseSize={fixture.projection.sizeToken}
                    outline={focusedDraftGrade.outline}
                    grades={focusedDraftGrade.grades ?? {}}
                    target={
                      focusedGrade?.pieceId === focusedDraftGrade.id ? focusedGrade : undefined
                    }
                    onChange={(grades) =>
                      updateWorkspacePattern({
                        ...workspacePattern,
                        pieces: workspacePattern.pieces.map((entry) =>
                          entry.id === focusedDraftGrade.id ? { ...entry, grades } : entry,
                        ),
                      })
                    }
                    onFocus={(point) => {
                      setFocusedGrade(point && { ...point, pieceId: focusedDraftGrade.id });
                      if (point) {
                        showGrade(point.size);
                        if (viewMode === 'mannequin-only') setViewMode('desktop-only');
                      }
                    }}
                  />
                )}
                {!finishing &&
                  focusedEdit &&
                  workspacePattern.pieces.some(
                    ({ id, sewing }) => id === focusedPiece.pieceId && !sewing,
                  ) && (
                    <ShirtEdgeFinishFields
                      key={'finishes:' + focusedPiece.pieceId}
                      piece={focusedPiece}
                      finishes={focusedEdit.edgeFinishes ?? []}
                      disabled={running || importing}
                      onChange={(edgeFinishes) =>
                        savePieceEdit(focusedPiece.pieceId, withEdgeFinishes(baseFixture, baseFixture.pieces.find(p => p.pieceId === focusedPiece.pieceId) ?? focusedPiece, focusedEdit, edgeFinishes))
                      }
                    />
                  )}
                {finishing && focusedFusing}
                {selectedLine?.pieceId === focusedPiece.pieceId && selectedLine.stitchFinish && (
                  <div className='flex flex-wrap gap-2'>
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      onClick={() => {
                        const finish = selectedLine.stitchFinish!;
                        const group = finish.groupId ?? selectedLine.id;
                        const runs = edgeStitchRuns(
                          patternMarks.filter(
                            ({ id, stitchFinish }) => (stitchFinish?.groupId ?? id) === group,
                          ),
                        );
                        const selectedRun = runs.find((run) =>
                          run.some(({ id }) => id === selectedLine.id),
                        );
                        const placement =
                          selectedRun && selectedLine.mode === 'topstitch-edge'
                            ? stitchRowSettings(selectedRun)
                            : undefined;
                        setStitchDialogDraft({
                          ...stitchSettings,
                          ...placement,
                          finish,
                          stitchMm: selectedLine.stitchMm ?? 3,
                          quilt: finish.quilt ?? stitchSettings.quilt,
                          bartackLength: finish.bartackLength ?? stitchSettings.bartackLength,
                          bartackAngle: finish.bartackAngle ?? stitchSettings.bartackAngle,
                        });
                        setFinishError(false);
                        setFinishMessage('');
                        if (finish.quilt) setQuiltPieceId(selectedLine.pieceId);
                        else {
                          setEditStitchGroup(finish.groupId ?? selectedLine.id);
                          setStitchLibraryOpen(true);
                        }
                      }}
                    >
                      Edit stitch properties
                    </Button>
                  </div>
                )}
                {selectedLine?.pieceId === focusedPiece.pieceId && (
                  <div className='flex flex-wrap items-end gap-2'>
                    {selectedLine.stitchMm ? (
                      <label className='min-w-24 flex-1 text-micro'>
                        Stitch length (mm)
                        <Input
                          key={selectedLine.id + selectedLine.stitchMm}
                          type='number'
                          min={1}
                          max={10}
                          step='any'
                          defaultValue={selectedLine.stitchMm}
                          disabled={running || importing}
                          onBlur={(event: React.FocusEvent<HTMLInputElement>) => {
                            const value = Number(event.currentTarget.value);
                            if (value !== selectedLine.stitchMm)
                              setLineTopstitch(selectedLine, value);
                          }}
                          onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                          }}
                        />
                      </label>
                    ) : null}
                    {selectedLine.mode === 'topstitch-edge' && (
                      <label className='min-w-24 flex-1 text-micro'>
                        Edge offset (mm)
                        <Input
                          key={selectedLine.id + ':' + selectedLine.offsetMm}
                          type='number'
                          min={0.5}
                          max={30}
                          step='any'
                          defaultValue={selectedLine.offsetMm ?? 3}
                          disabled={running || importing}
                          onBlur={(event: React.FocusEvent<HTMLInputElement>) => {
                            const value = Number(event.currentTarget.value);
                            if (value !== (selectedLine.offsetMm ?? 3))
                              changeTopstitchOffset(selectedLine, value);
                          }}
                          onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                          }}
                        />
                      </label>
                    )}
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={running || importing}
                      onClick={() =>
                        setLineTopstitch(selectedLine, selectedLine.stitchMm ? undefined : 3)
                      }
                    >
                      {selectedLine.stitchMm ? 'Remove topstitch' : 'Add topstitch'}
                    </Button>
                  </div>
                )}
                {finishing &&
                  placketRow.length > 1 &&
                  [placketRow[0]!.a.pieceId, placketRow[0]!.b.pieceId].includes(
                    focusedPiece.pieceId,
                  ) && (
                    <Button
                      type='button'
                      size='xs'
                      variant='underline'
                      disabled={running || importing}
                      onClick={() => {
                        selectCanvasTool();
                        const pair =
                          placketRow.find(({ id }) => id === selectedFastenerId) ?? placketRow[0]!;
                        selectFastenerOnCanvas(
                          pair.id,
                          focusedPiece.pieceId,
                          pair.a.pieceId === focusedPiece.pieceId ? 'a' : 'b',
                        );
                        setPlacketCountDraft(String(placketRow.length));
                        focusPatternPieces(new Set([pair.a.pieceId, pair.b.pieceId]), 0.17);
                      }}
                    >
                      Adjust placket row
                    </Button>
                  )}
                {selectedFasteners.length > 0 && (
                  <ShirtFastenerProperties
                    entries={selectedFasteners}
                    selectedId={selectedFastenerId}
                    disabled={running || importing}
                    isFastened={(id) =>
                      isFastenerClosed(
                        buttoned,
                        design.unfastened,
                        fasteners.find((fastener) => fastener.id === id) ?? { id },
                      )
                    }
                    onSelect={setSelectedFastenerId}
                    onToggle={toggleClosure}
                    onEdit={(entry) => {
                      const piece = fixture.pieces.find(
                        ({ pieceId }) => pieceId === entry.a.pieceId,
                      );
                      const crossgrain = (piece?.grainDegrees ?? 90) - 90;
                      setButtonEditDraft({
                        ...initialButtonSettings,
                        diameterMm: entry.diameterMm,
                        holeAngle: ((((entry.holeAngle - crossgrain) % 360) + 540) % 360) - 180,
                        finish: entry.finish ?? initialButtonSettings.finish,
                      });
                      setButtonEditError('');
                      setButtonEdit(entry);
                    }}
                    onSave={(entry) =>
                      updateFasteners(
                        fasteners.map((prior) => (prior.id === entry.id ? entry : prior)),
                      )
                    }
                    onRemove={(id) => {
                      updateFasteners(fasteners.filter((entry) => entry.id !== id));
                      setSelectedFastenerId(undefined);
                    }}
                  />
                )}
                <section
                  aria-label='Appearance in 3D'
                  className='space-y-2 border-t border-hairline pt-2'
                >
                  <Text component='h4' size='micro' className='font-bold'>
                    Look in 3D
                  </Text>
                  <Select
                    name='piece-color'
                    aria-label='Piece color in 3D'
                    placeholder='Piece color'
                    value={design.pieceColors[focusedPiece.pieceId] ?? 'inherit'}
                    items={[{ value: 'inherit', label: 'Colorway color' }, ...colors]}
                    onValueChange={(color) => {
                      const pieceColors = { ...design.pieceColors };
                      if (color === 'inherit') delete pieceColors[focusedPiece.pieceId];
                      else pieceColors[focusedPiece.pieceId] = color;
                      updateDesign({ pieceColors });
                    }}
                  />
                </section>
              </div>
            )
          )
        }
        shellProps={{
          // During a rotation the rails can briefly leave too little room for a split.
          // Keep the 2D canvas mounted so the local contour draft survives.
          viewMode: editingCurve ? 'desktop-only' : viewMode,
          measurementUnit: canvasUnits,
          onMeasurementUnitChange: setCanvasUnits,
          rulerInCanvasTools: true,
          onViewModeChange: (mode) => {
            if (mode === 'desktop-only' && insideAssembly) setInsideAssembly(undefined);
            if (mode === 'mannequin-only') setSeamWalk(undefined);
            if (mode === 'mannequin-only' && gradeLengthsOpen) closeGradeLengths();
            if (mode === 'mannequin-only') facingTool.cancel();
            if (mode === 'mannequin-only') {
              shoulderBalance.cancel();
              backWidth.cancel();
            }
            if (mode === 'desktop-only' && poseEditing) finishMannequinPose(false);
            if (!dockedTechPack) setTechPackOpen(false);
            if (
              (mode === 'desktop-only' && calloutPlacement?.view === '3d') ||
              (mode === 'mannequin-only' && calloutPlacement?.view === '2d')
            )
              cancelCalloutPlacement();
            if (mode === 'desktop-only') finishSurfaceMeasure();
            if (
              (mode === 'desktop-only' && movingPom?.view === '3d') ||
              (mode === 'mannequin-only' && movingPom?.view === '2d')
            )
              cancelAnnotationMove();
            setViewMode(mode);
          },
          defaultSplitPercent: 55.5,
          workspaceControlsAtBottom: true,
          fixedWorkspaceControls: true,
          keepMannequinMounted: true,
          hideWorkspaceDock: bottomPanelOpen,
          workspaceStartAction: bottomPanelOpen ? undefined : (
              <ShirtColorwayMenu
                key={fixture.sha256}
                size={fixture.projection.sizeToken}
                value={colorways}
                onChange={updateColorways}
                sizes={fixture.sizeOptions}
                onSizeChange={chooseSize}
                disabled={running || importing}
                sizeDisabled={draft.dirty}
                grades={
                  gradeOptions.length
                    ? {
                        options: gradeOptions.map((size) => ({ size, color: gradeColor(size) })),
                        shown: visibleGrades,
                        onToggleAll: toggleGrades,
                        onChange: (size, shown) =>
                          setGradeSelection(
                            shown
                              ? [...visibleGrades, size]
                              : visibleGrades.filter((token) => token !== size),
                          ),
                      }
                    : undefined
                }
              />
            ),
          dockWorkspaceOverlay: dockedTechPack,
          resizableWorkspaceOverlay: true,
          onCloseWorkspaceOverlay: () => {
            cancelCalloutPlacement();
            cancelAnnotationMove();
            setTechPackOpen(false);
          },
          workspaceOverlayExpanded: dockedTechPack && techPackExpanded,
          workspaceOverlay: techPackOpen ? (
            <ShirtTechPackSheet
              fixture={fixture}
              project={project}
              flatStitches={flatStitches}
              flatFitting={running ? undefined : acceptedCloth}
              onFlatStitches={setFlatStitches}
              onMeasure={(across) => beginMeasure('straight', across)}
              onMeasure3D={beginSurfacePom}
              canMeasure3D={Boolean(surfaceChart && !running)}
              measuring3D={measuringSurface}
              measured3D={measuredPomMm}
              onShowPom={(id) => {
                cancelAnnotationMove();
                if (id) showPom(id);
                else {
                  setActivePomId(undefined);
                  setPomTableFocus(undefined);
                }
              }}
              onAdjustChest={
                chestMeasure && !running && !importing ? beginChestAdjustment : undefined
              }
              onChangePoms={writePoms}
              onChangeMeasurementSpec={writeMeasurementSpec}
              onImportPoms={importPoms}
              sheet={techPackTab}
              expanded={techPackExpanded}
              onExpandedChange={setTechPackExpanded}
              onSheetChange={(next) => {
                if (calloutPlacement && next !== 'callouts') cancelCalloutPlacement();
                cancelAnnotationMove();
                setTechPackTab(next);
              }}
              activePomId={activePomId}
              focusPomId={pomTableFocus}
              activeCallout={activeCallout}
              focusCallout={focusCallout}
              calloutPlacement={calloutPlacement}
              annotationMove={
                movingPom
                  ? { instructions: moveInstruction, cancel: cancelAnnotationMove }
                  : undefined
              }
              onSelectCallout={(id) => {
                cancelAnnotationMove();
                showCallout(id);
              }}
              onChangeCallouts={writeCallouts}
              onPlaceCallout={beginCalloutPlacement}
              onCancelCalloutPlacement={cancelCalloutPlacement}
            />
          ) : undefined,
          workspaceViewAction: (
            <>
              <Button
                type='button'
                size='xs'
                variant={techPackOpen ? 'main' : 'secondary'}
                aria-pressed={techPackOpen}
                disabled={poseEditing}
                onClick={() => {
                  setPomTableFocus(undefined);
                  if (gradeLengthsOpen) closeGradeLengths();
                  if (techPackOpen) {
                    cancelCalloutPlacement();
                    cancelAnnotationMove();
                  }
                  setTechPackOpen((open) => !open);
                }}
              >
                Techpack
              </Button>
            </>
          ),
          desktop: markMode ? (
            withCanvasTools(
              <ShirtPatternMarkEditor
                key={markMode}
                mode={markMode}
                fixture={fixture}
                selectedPieceId={selectedPieceId}
                onSave={(mark) => writePatternMarks([...patternMarks, mark])}
                onClose={() => {
                  setMarkMode(undefined);
                  setViewMode('split');
                }}
              />,
            )
          ) : layerGuideOpen ? (
            withCanvasTools(
              <ShirtLayerGuideEditor
                fixture={fixture}
                selectedPieceId={selectedPieceId}
                onSave={(guide) => {
                  const current = workspacePattern.layerGuides ?? [];
                  writeLayerGuides(
                    current.some(({ id }) => id === guide.id)
                      ? current.map((item) => (item.id === guide.id ? guide : item))
                      : [...current, guide],
                  );
                }}
                onDelete={(id) =>
                  writeLayerGuides(
                    (workspacePattern.layerGuides ?? []).filter((guide) => guide.id !== id),
                  )
                }
                onClose={() => {
                  setLayerGuideOpen(false);
                  setViewMode('split');
                }}
              />,
            )
          ) : sewingMode ? (
            withCanvasTools(
              <ShirtSewingEditor
                key={sewingEditId ?? sewingMode}
                mode={sewingMode}
                fixture={fixture}
                selectedPieceId={selectedPieceId}
                editingSeam={seamBeingEdited}
                customSeam={customSeams.find(({ id }) => id === sewingEditId)}
                onSave={applySewing}
                onClose={() => {
                  setSewingMode(undefined);
                  setSewingEditId(undefined);
                  setViewMode('split');
                }}
              />,
            )
          ) : (
            <div className='@container flex h-full min-h-0 min-w-0'>
              <div
                className={`flex w-full min-h-0 min-w-0 flex-col ${markTool.mode === 'notch' ? 'relative' : ''} ${seamLengthCheckOpen || gradeLengthsOpen || allowanceOpen || connectionCard || dockFastenerPair || bindingTool.active || facingTool.active || shoulderBalance.active || backWidth.active || chestActive || sizeRangeOpen || collarUnitOpen || markTool.mode === 'notch' ? '' : '@min-[40rem]:flex-row'}`}
              >
                <div
                  ref={canvasSurface}
                  data-lekalo-finishing-canvas={finishing ? '' : undefined}
                  data-lekalo-seam-focus={focusedSeam ? '' : undefined}
                  data-lekalo-seam-actions-open={showSeamActions ? '' : undefined}
                  data-lekalo-dart-inspector={dartTool.inspector ? '' : undefined}
                  data-lekalo-connection-active={
                    connectionCard || dockFastenerPair ? '' : undefined
                  }
                  data-lekalo-walk-active={walkPattern.active ? '' : undefined}
                  data-lekalo-allowance-focus={allowancePieceId ? '' : undefined}
                  data-lekalo-length-focus={
                    checkedSeam || walkSeam || capCanvasActive ? '' : undefined
                  }
                  data-lekalo-grade-inspection={gradeLengthsOpen ? '' : undefined}
                  tabIndex={-1}
                  className={`relative min-h-0 min-w-0 flex-1 focus:outline-none [&>section]:h-full [&>section]:min-h-0 [&[data-shape-tool]_svg[data-sheet-viewport]]:cursor-(--lekalo-shape-cursor)! [&[data-shape-tool]_svg[data-sheet-viewport]_*]:cursor-(--lekalo-shape-cursor)! ${seamLengthCheckOpen && fixture.sheetLayers ? '[&_g:not([aria-pressed=true])>[data-cad-zero-connect-notch]]:stroke-textColor' : ''}`}
                  style={
                    facingTool.picking ||
                    bindingTool.pickOnCanvas ||
                    shapes.mode ||
                    outlineDrawing.mode ||
                    addPoint.active ||
                    precision.mode ||
                    curvesTool.mode ||
                    draftPoint.active ||
                    dartTool.mode ||
                    cutTool.mode ||
                    elastic.mode ||
                    fullness.mode ||
                    canvasSew.mode ||
                    measure.active ||
                    markTool.mode
                      ? ({
                          '--lekalo-shape-cursor': cutTool.mode
                            ? cutCursor
                            : facingTool.picking ||
                                bindingTool.pickOnCanvas ||
                                addPoint.active ||
                                precision.mode ||
                                curvesTool.mode ||
                                draftPoint.active ||
                                dartTool.mode ||
                                elastic.mode ||
                                fullness.mode ||
                                canvasSew.mode ||
                                measure.active ||
                                markTool.mode
                              ? 'crosshair'
                              : patternShapeCursor(shapes.mode ?? 'pen'),
                        } as React.CSSProperties)
                      : undefined
                  }
                  data-shape-tool={
                    (facingTool.picking
                      ? 'facing-edge'
                      : bindingTool.pickOnCanvas
                        ? 'link-point'
                        : precision.mode) ??
                    shapes.mode ??
                    (outlineDrawing.mode
                      ? 'pen'
                      : addPoint.active
                        ? 'add-point'
                        : draftPoint.active
                          ? 'draft-point'
                          : dartTool.mode
                            ? 'dart'
                            : cutTool.mode
                              ? 'cut'
                              : elastic.mode ??
                                fullness.mode ??
                                canvasSew.mode ??
                                (measure.active && !measure.authoringPom
                                  ? 'measure'
                                  : markTool.mode ?? curvesTool.mode))
                  }
                  onClickCapture={(event) => {
                    if (
                      (precision.mode || bindingTool.active || facingTool.drafting) &&
                      !canvasPan &&
                      !hasSheetSelectionModifier(event) &&
                      event.target instanceof Element &&
                      event.target.closest('svg[data-sheet-viewport]')
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      return;
                    }
                    if (
                      closingCanvasMenu.current &&
                      event.target instanceof Element &&
                      event.target.closest('svg[data-sheet-viewport]')
                    ) {
                      closingCanvasMenu.current = false;
                      event.currentTarget.focus({ preventScroll: true });
                      event.preventDefault();
                      event.stopPropagation();
                      return;
                    }
                    if (
                      allowanceTool &&
                      !canvasPan &&
                      event.button === 0 &&
                      !hasSheetSelectionModifier(event) &&
                      event.target instanceof Element
                    ) {
                      const owner = event.target
                        .closest('[data-cad-zero-connect-piece]')
                        ?.getAttribute('data-cad-zero-connect-piece');
                      if (owner) {
                        event.stopPropagation();
                        if (owner !== allowancePieceId) chooseAllowanceTarget(owner);
                        return;
                      }
                    }
                    if (
                      gradeLengthsOpen &&
                      !canvasPan &&
                      event.button === 0 &&
                      !hasSheetSelectionModifier(event)
                    ) {
                      if (
                        event.target instanceof Element &&
                        event.target.closest('[data-graded-length-edge]')
                      )
                        return;
                      const picked = hitTestAddPoint(event, fixture, [], {
                        midpoints: false,
                        tolerance: 6,
                        contours: (target) => {
                          const piece = gradeLengthPieces.get(
                            target.dataset.cadZeroConnectPiece ?? '',
                          );
                          return piece?.outline
                            ? [{ id: 'grade-length', points: piece.outline }]
                            : [];
                        },
                      })?.hit;
                      if (picked) {
                        const { pieceId } = picked.piece;
                        const key = gradeLengthPieces
                          .get(pieceId)
                          ?.edgeKeyBySegment.get(picked.index);
                        if (key) {
                          event.stopPropagation();
                          selectGradeLength(pieceId, key);
                          return;
                        }
                      }
                    }
                    if (
                      !finishing ||
                      !inspectSeams ||
                      editingPatternMeasure ||
                      event.button !== 0 ||
                      hasSheetSelectionModifier(event) ||
                      !(event.target instanceof Element)
                    )
                      return;
                    const target = event.target;
                    if (target.closest('[data-cad-pattern-notch],[aria-label^="Internal point"]'))
                      return;
                    const id = target
                      .closest('[data-cad-pattern-mark]')
                      ?.getAttribute('data-cad-pattern-mark');
                    const mark = id && patternMarks.find((entry) => entry.id === id);
                    const lineMark =
                      mark &&
                      ['line', 'curve', 'polygon'].includes(mark.mode) &&
                      !mark.hardware &&
                      !mark.garmentLabel &&
                      !mark.reinforcement &&
                      !mark.waistband;
                    // An internal line's generous hit area can cover an adjacent cut edge at fit zoom.
                    if (!lineMark && !target.closest('[data-shirt-internal-line-editor]')) return;
                    if (pickCanvasSeams(seamReview.locateAll(event, true))) {
                      event.preventDefault();
                      event.stopPropagation();
                    }
                  }}
                  onDoubleClickCapture={(event) => {
                    // Contour insertion is handled on pointer-up. A double tap on
                    // the keypad must not reset the sheet camera or close the tool.
                    if (editingCurve) {
                      event.stopPropagation();
                      return;
                    }
                    if (
                      (fusingZone || finishTool === 'stitch-line' || finishTool === 'boning') &&
                      internalDrawing.draft
                    ) {
                      event.stopPropagation();
                      internalDrawing.complete();
                      return;
                    }
                    if (
                      measure.active ||
                      canvasSew.mode ||
                      fullness.doubleClick(event) ||
                      fullness.mode ||
                      !(event.target instanceof Element) ||
                      !event.target.closest('svg[data-sheet-viewport]') ||
                      event.target.closest('[data-cad-zero-connect-piece],[data-fastener-piece]')
                    )
                      return;
                    selectCanvasTool();
                  }}
                  onKeyDownCapture={(event) => {
                    if (
                      finishTool === 'edge' ||
                      finishTool === 'waistband' ||
                      finishTool === 'lacing'
                    )
                      finishingPick.pickByKey(event, 'free');
                    if (finishTool === 'seam' || finishTool === 'zip')
                      finishingPick.pickByKey(event, 'sewn');
                  }}
                  onPointerLeave={() => {
                    precision.clearHover();
                    setDrawingSnap(undefined);
                    outlineDrawing.clearHover();
                    seamReview.clear();
                    setHardwareGhost(undefined);
                    setLabelGhost(undefined);
                    cutTool.clearHover();
                    elastic.clearHover();
                    fullness.clearHover();
                    canvasSew.clearHover();
                    measure.clearHover();
                    markTool.clearHover();
                    finishingPick.clearHover();
                    canvasSpecs.clearGrainlinePreview();
                    dartTool.clearHover();
                  }}
                  onPointerMoveCapture={(event) => {
                    if (editingCurve) return;
                    if (!canvasPan && (precision.move(event) || walkPattern.move(event))) return;
                    if (inspectSeams && !event.buttons) seamReview.move(event);
                    if (
                      readZipGesture(event) ||
                      readLabelTurn(event, 'move') ||
                      pointerReinforcement(event, 'move')
                    )
                      return;
                    if (finishTool === 'label') {
                      if (!pointDrag.move(event)) {
                        const target = boardPoint(event);
                        setLabelGhost(
                          target &&
                            fitsLabel(fixture, target.piece.pieceId, labelPresetValue, target.at)
                            ? { pieceId: target.piece.pieceId, at: target.at }
                            : undefined,
                        );
                      }
                      return;
                    }
                    if (finishTool === 'hardware') {
                      if (!pointDrag.move(event)) setHardwareGhost(locateHardware(event));
                      return;
                    }
                    if (finishTool === 'buttons' && event.target instanceof Element) {
                      const group = event.target.closest<SVGGElement>(
                        '[data-fastener-piece],[data-cad-zero-connect-piece]',
                      );
                      const groupPieceId =
                        group?.dataset.fastenerPiece ?? group?.dataset.cadZeroConnectPiece;
                      const target = fixture.pieces.find(({ pieceId }) => pieceId === groupPieceId);
                      const at = group && localAddPoint(group, event.clientX, event.clientY);
                      try {
                        setButtonGhost(
                          target && at ? makeButtonPair(target, at, 'preview') : undefined,
                        );
                      } catch {
                        setButtonGhost(undefined);
                      }
                      return;
                    }
                    if (
                      (finishTool === 'quilting' || finishTool === 'bartack') &&
                      event.target instanceof Element
                    ) {
                      const group = event.target.closest<SVGGElement>(
                        '[data-cad-zero-connect-piece]',
                      );
                      const target = fixture.pieces.find(
                        ({ pieceId }) => pieceId === group?.dataset.cadZeroConnectPiece,
                      );
                      if (finishTool === 'quilting') setHoverQuiltPiece(target?.pieceId);
                      else {
                        const point = group && localAddPoint(group, event.clientX, event.clientY);
                        try {
                          const mark =
                            target &&
                            point &&
                            safeBartack(
                              target,
                              point,
                              stitchSettings.bartackLength,
                              stitchSettings.bartackAngle,
                              { ...stitchSettings.finish, technique: 'Bartack' },
                            );
                          setHoverBartack(
                            mark
                              ? { pieceId: mark.pieceId, points: markPath(fixture, mark) }
                              : undefined,
                          );
                        } catch {
                          setHoverBartack(undefined);
                        }
                      }
                      return;
                    }
                    if (
                      pointDrag.move(event) ||
                      (finishTool && finishingPick.move(event)) ||
                      measure.move(event) ||
                      markTool.move(event) ||
                      canvasSew.move(event) ||
                      cutTool.move(event) ||
                      fullness.move(event) ||
                      elastic.move(event)
                    )
                      return;
                    if (
                      !canvasPan &&
                      (internalDrawing.mode || shapes.mode)
                    ) {
                      const snapped =
                        shapes.mode && (event.shiftKey || shapes.constrained)
                          ? undefined
                          : findDrawingSnap(event, internalDrawing.draft?.pieceId);
                      setDrawingSnap((previous) =>
                        previous?.pieceId === snapped?.pieceId &&
                        previous?.world.x === snapped?.world.x &&
                        previous?.world.y === snapped?.world.y
                          ? previous
                          : snapped,
                      );
                    }
                    if (
                      dartTool.move(event) ||
                      draftPoint.move(event) ||
                      curvesTool.move(event) ||
                      addPoint.move(event) ||
                      shapes.move(event) ||
                      canvasSpecs.updatePinArea(event)
                    )
                      return;
                    if (canvasSpecs.moveGrainline(event)) return;
                    if (outlineDrawing.mode) outlineDrawing.move(event);
                    else internalDrawing.move(event);
                  }}
                  onPointerUpCapture={(event) => {
                    if (
                      !readZipGesture(event, true) &&
                      !readLabelTurn(event, 'end') &&
                      !pointerReinforcement(event, 'end') &&
                      !internalDrawing.finishDrag(event) &&
                      !pointDrag.finish(event) &&
                      !fullness.finish(event) &&
                      !canvasSew.finish(event) &&
                      !cutTool.finish(event) &&
                      !dartTool.finish(event) &&
                      !draftPoint.finish(event) &&
                      !curvesTool.finish(event) &&
                      !addPoint.finish(event) &&
                      !shapes.finish(event) &&
                      !canvasSpecs.finishPinArea(event)
                    )
                      outlineDrawing.finishTangent(event);
                  }}
                  onPointerCancelCapture={(event) => {
                    if (
                      !readZipGesture(event, true, true) &&
                      !readLabelTurn(event, 'cancel') &&
                      !pointerReinforcement(event, 'cancel') &&
                      !internalDrawing.finishDrag(event, true) &&
                      !pointDrag.finish(event, true) &&
                      !fullness.finish(event, true) &&
                      !canvasSew.finish(event, true) &&
                      !cutTool.finish(event, true) &&
                      !dartTool.finish(event, true) &&
                      !draftPoint.finish(event, true) &&
                      !curvesTool.finish(event, true) &&
                      !addPoint.finish(event, true) &&
                      !shapes.finish(event, true) &&
                      !canvasSpecs.finishPinArea(event, true)
                    )
                      outlineDrawing.finishTangent(event, true);
                  }}
                  onPointerDownCapture={(event) => {
                    closingCanvasMenu.current = false;
                    if (
                      !canvasPan &&
                      !precisionMenuOpen &&
                      (facingTool.pick(event) || bindingTool.pick(event) || precision.pick(event))
                    )
                      return;
                    if (
                      (bindingTool.active || facingTool.drafting) &&
                      !canvasPan &&
                      !hasSheetSelectionModifier(event) &&
                      event.button === 0 &&
                      event.target instanceof Element &&
                      event.target.closest('svg[data-sheet-viewport]')
                    ) {
                      event.stopPropagation();
                      return;
                    }
                    if (
                      event.target instanceof Element &&
                      event.target.closest(
                        '[data-contour-tools],[data-shirt-inline-edit],[data-shirt-edge-length],[data-pom-on-piece],[data-pom-path-on-piece],[data-measure-point-handle]',
                      )
                    )
                      return;
                    if (
                      event.button === 0 &&
                      event.target instanceof Element &&
                      event.target.closest('svg[data-sheet-viewport]') &&
                      dismissCanvasToolMenu()
                    ) {
                      closingCanvasMenu.current = true;
                      event.preventDefault();
                      event.stopPropagation();
                      return;
                    }
                    if (
                      (gradeLengthsOpen || allowanceTool) &&
                      !canvasPan &&
                      event.button === 0 &&
                      !hasSheetSelectionModifier(event) &&
                      event.target instanceof Element &&
                      event.target.closest('[data-cad-zero-connect-piece]')
                    ) {
                      if (
                        allowanceTool &&
                        event.target.closest('[data-allowance-edge],[data-allowance-corner]')
                      )
                        return;
                      event.stopPropagation();
                      return;
                    }
                    if (
                      finishing &&
                      !toolUnavailable &&
                      (pieceMesh.pick(event) || iron.pick(event) || preFold.pick(event))
                    )
                      return;
                    if (foldTool.pick(event)) return;
                    if (!canvasPan && collarFall.pick(event)) return;
                    if (!canvasPan && walkPattern.pick(event)) return;
                    if (
                      event.target instanceof Element &&
                      event.target.closest('[data-zone-editor],[data-fusing-edge]')
                    )
                      return;
                    if (
                      event.target instanceof Element &&
                      event.target.closest('[data-grade-handle],[data-label-turn]')
                    )
                      return;
                    if (
                      (finishTool === 'quilting' || finishTool === 'bartack') &&
                      event.button === 0 &&
                      event.target instanceof Element &&
                      !event.shiftKey &&
                      !event.ctrlKey &&
                      !event.metaKey
                    ) {
                      const group = event.target.closest<SVGGElement>(
                        '[data-cad-zero-connect-piece]',
                      );
                      const piece = fixture.pieces.find(
                        ({ pieceId }) => pieceId === group?.dataset.cadZeroConnectPiece,
                      );
                      if (!piece || !group) return;
                      event.preventDefault();
                      event.stopPropagation();
                      selectPiece(piece.pieceId);
                      setStitchMenuOpen(false);
                      if (finishTool === 'quilting') {
                        setQuiltPieceId(piece.pieceId);
                        setFinishError(false);
                        setFinishMessage('');
                      } else {
                        const point = localAddPoint(group, event.clientX, event.clientY);
                        try {
                          if (point)
                            replaceFinishStitches([
                              safeBartack(
                                piece,
                                point,
                                stitchSettings.bartackLength,
                                stitchSettings.bartackAngle,
                                { ...stitchSettings.finish, technique: 'Bartack' },
                              ),
                            ]);
                          setFinishError(false);
                          setFinishMessage('Bartack applied');
                        } catch (reason) {
                          setFinishError(true);
                          setFinishMessage(
                            reason instanceof Error ? reason.message : String(reason),
                          );
                        }
                      }
                      return;
                    }
                    if (event.target instanceof Element && event.target.closest('[data-lacing]'))
                      return;
                    if (
                      beginZipGesture(event) ||
                      (finishTool === 'zip' && finishingPick.pick(event))
                    )
                      return;
                    if (
                      pointerReinforcement(event, 'start') ||
                      handleButtonsOnCanvas(event) ||
                      beginFinishingAttachmentDrag(event) ||
                      placeHardware(event) ||
                      placeLabel(event)
                    )
                      return;
                    if (markTool.pick(event)) {
                      setMarkToolMenuOpen(false);
                      return;
                    }
                    if (finishTool && finishingPick.pick(event)) {
                      setStitchMenuOpen(false);
                      return;
                    }
                    if (
                      (!measure.authoringPom && measure.pick(event)) ||
                      canvasSew.pick(event) ||
                      cutTool.pick(event) ||
                      fullness.pick(event) ||
                      elastic.pick(event) ||
                      dartTool.pick(event) ||
                      draftPoint.pick(event) ||
                      curvesTool.pick(event) ||
                      addPoint.pick(event) ||
                      shapes.pick(event) ||
                      fastenerTool.pick(event) ||
                      outlineDrawing.pick(event) ||
                      internalDrawing.pick(event)
                    )
                      return;
                    if (
                      event.target instanceof Element &&
                      event.target.closest('svg[data-sheet-viewport]') &&
                      !event.target.closest(
                        '[data-cad-pattern-mark],[data-shirt-internal-line-editor]',
                      )
                    )
                      setSelectedMarkId(undefined);
                    canvasSpecs.pick(event);
                  }}
                  onContextMenu={(event) => {
                    if (walkPattern.context(event)) return;
                    if (draftPoint.contextMenu(event) || !(event.target instanceof Element)) return;
                    const pieceId = event.target
                      .closest('[data-cad-zero-connect-piece]')
                      ?.getAttribute('data-cad-zero-connect-piece');
                    if (event.ctrlKey || event.metaKey) {
                      event.preventDefault();
                      return;
                    }
                    if (!pieceId) return;
                    event.preventDefault();
                    selectPiece(pieceId);
                  }}
                >
                  {fixture.pieces.length === 0 && (
                    <div className='pointer-events-none absolute inset-0 z-30 flex items-center justify-center'>
                      <div className={'pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2' + touchPanel}>
                        <Text component='p' size='micro' className='basis-full text-center'>
                          Import or draw a piece to enable editing, grading and sewing.
                        </Text>
                        <Button
                          type='button'
                          size='sm'
                          variant='main'
                          onClick={() => inputRef.current?.click()}
                        >
                          import dxf
                        </Button>
                        <Button
                          type='button'
                          size='sm'
                          variant='underline'
                          onClick={() => setNewProjectFields({ name: 'Untitled', size: 'M' })}
                        >
                          new
                        </Button>
                      </div>
                    </div>
                  )}
                  {viewMode === 'desktop-only' && foldTool.preview && (
                    <div className='absolute right-2 bottom-28 z-10 w-46 max-w-[42%] sm:right-3 sm:bottom-14 sm:w-56'>
                      {foldTool.preview}
                    </div>
                  )}
                  <div
                    data-lekalo-canvas-tools=''
                    className={
                      'pointer-events-none absolute top-2 inset-x-2 z-20 flex' + touchPanel +
                      (!compactTruing && curveTruingPanel ? ' bottom-[var(--cad-dock,3rem)]' : '')
                    }
                  >
                    <div className='flex max-w-full min-h-0 flex-col items-start gap-1'>
                      {!capCanvasActive &&
                        !sizeRangeInspectedSeam &&
                        !bindingTool.active &&
                        !facingTool.active &&
                        !shoulderBalance.active &&
                        !backWidth.active &&
                        !chestActive &&
                        !sizeRangeOpen &&
                        !collarUnitOpen &&
                        markTool.mode !== 'notch' &&
                        (!compactTruing || !curveTruingPanel) &&
                        canvasTools}
                      {!narrowViewport && precision.controls}
                      {selectedBindings && !finishing && !precision.mode && !trueCurveDraft && (
                        <div className='pointer-events-auto flex flex-wrap items-center gap-1 border border-borderColor bg-bgColor py-0.5 pl-1'>
                          <Button
                            ref={editPointBindingButton}
                            type='button'
                            size='xs'
                            variant='secondary'
                            className='min-h-8'
                            disabled={toolUnavailable}
                            onClick={() => beginPointBinding(selectedPatternMark, 'mark')}
                          >
                            Edit point link
                          </Button>
                          {selectedBindings.some(({ geometry }) => !geometry) && (
                            <span className='pr-1 text-micro' role='status'>
                              Reference unavailable
                            </span>
                          )}
                        </div>
                      )}
                      {foldTool.controls}
                      {finishing && preFold.controls}
                      {finishing && iron.controls}
                      {finishing && pieceMesh.controls}
                      {finishing &&
                        !preFold.active &&
                        !iron.active &&
                        !pieceMesh.active &&
                        selectedPieceId &&
                        (collarFall.pieceIds as readonly string[]).includes(selectedPieceId) &&
                        collarFall.controls}
                      {backPleatSelected && (
                        <span role='status' className='sr-only'>
                          The outer notches meet at the marked point on the other piece.
                        </span>
                      )}
                      {walkPattern.controls}
                      {!keyboardHints && canPickFinish && edgeKind && selectedPieceId && (
                        <div className='pointer-events-auto flex max-w-full items-center gap-1 border border-borderColor bg-bgColor p-1 text-micro'>
                          <Button type='button' size='xs' variant='secondary' className='size-8 p-0'
                            aria-label='Previous edge' onClick={() => finishingPick.cycleEdge(selectedPieceId, edgeKind, -1)}>←</Button>
                          <span>{finishingPick.keyboard
                            ? `${finishingPick.keyboard.index + 1} / ${finishingPick.keyboard.count}`
                            : edgeKind === 'free' ? 'Free edge' : 'Seam'}</span>
                          <Button type='button' size='xs' variant='secondary' className='size-8 p-0'
                            aria-label='Next edge' onClick={() => finishingPick.cycleEdge(selectedPieceId, edgeKind, 1)}>→</Button>
                          <Button type='button' size='xs' variant='main'
                            disabled={finishingPick.keyboard?.kind !== edgeKind || finishingPick.keyboard.edge.pieceId !== selectedPieceId}
                            onClick={() => finishingPick.acceptEdge(edgeKind)}>Apply</Button>
                        </div>
                      )}
                      {keyboardHints && finishingPick.keyboard && (
                        <div
                          role='status'
                          data-keyboard-finish-edge=''
                          className='border border-borderColor bg-bgColor px-2 py-1 text-micro'
                        >
                          {finishingPick.keyboard.kind === 'sewn'
                            ? fixture.seams.find(
                                ({ id }) => id === finishingPick.keyboard!.edge.seamIds[0],
                              )?.name
                            : 'Free edge ' +
                              (finishingPick.keyboard.index + 1) +
                              ' of ' +
                              finishingPick.keyboard.count}
                          {keyboardHints && (
                            <>
                              {' · '}
                              <kbd>←</kbd>/<kbd>→</kbd> to cycle · <kbd>Enter</kbd> to use
                            </>
                          )}
                        </div>
                      )}
                      {finishing && selectedTrim && selectedPatternMark && (
                        <Button
                          type='button'
                          size='xs'
                          variant='secondary'
                          className='pointer-events-auto lg:hidden'
                          onClick={() => editTrim(selectedPatternMark)}
                        >
                          Edit {selectedTrim}
                        </Button>
                      )}
                      {(finishing || finishTool === 'button-stand' || finishTool === 'waistband') &&
                        (finishTool || finishMessage) &&
                        (finishError ||
                          !(stitchMenuOpen || hardwareMenuOpen || reinforcementMenuOpen)) && (
                          <div className='pointer-events-auto flex flex-wrap items-center gap-2 border border-borderColor bg-bgColor px-2 py-1 text-micro'>
                            {!zipErrorAtPointer && (
                              <span role={finishError ? 'alert' : 'status'}>
                                {finishMessage ||
                                  (finishTool === 'hardware' || finishTool === 'lacing'
                                    ? hardwareHint
                                    : finishTool === 'waistband'
                                      ? 'Choose a free edge for the band.'
                                      : finishTool === 'label'
                                        ? 'Place the label inside a piece.'
                                        : finishTool === 'interfacing' ||
                                            finishTool === 'tape' ||
                                            finishTool === 'boning'
                                          ? reinforcementHint
                                          : finishTool === 'zip'
                                            ? 'Choose a sewn edge for the zip.'
                                            : finishTool === 'edge'
                                              ? edgeChoiceLabel(edgePreset) +
                                                ' · Choose a free edge'
                                              : finishTool === 'seam'
                                                ? seamFinishPresets[finishPreset.kind].label +
                                                  ' · Choose a sewn edge'
                                                : finishTool === 'buttons'
                                                  ? 'Pick fabric or a button row.'
                                                  : finishTool === 'button-stand'
                                                    ? 'Choose the straight front edge.'
                                                    : stitchHint)}
                              </span>
                            )}
                            {finishTool === 'seam' && (
                              <Button
                                type='button'
                                size='xs'
                                variant='underline'
                                onClick={() => showSeamFinishLibrary()}
                              >
                                Seam types
                              </Button>
                            )}
                            {finishTool === 'label' && (
                              <Button
                                type='button'
                                size='xs'
                                variant='underline'
                                onClick={() => setFinishLibrary('Labels')}
                              >
                                Labels
                              </Button>
                            )}
                            {finishTool === 'hardware' && (
                              <Button
                                type='button'
                                size='xs'
                                variant='underline'
                                onClick={() => setFinishLibrary('Hardware')}
                              >
                                Hardware library
                              </Button>
                            )}
                            {finishTool === 'zip' && (
                              <Button
                                type='button'
                                size='xs'
                                variant='underline'
                                onClick={() => setFinishLibrary('Zippers')}
                              >
                                Zippers
                              </Button>
                            )}
                            {finishTool === 'buttons' && (
                              <Button
                                type='button'
                                size='xs'
                                variant='underline'
                                onClick={() => setFinishLibrary('Buttons')}
                              >
                                Button styles
                              </Button>
                            )}
                            {finishTool === 'edge' && (
                              <Button
                                type='button'
                                size='xs'
                                variant='underline'
                                onClick={() => showEdgeFinishLibrary()}
                              >
                                Edge finishes
                              </Button>
                            )}
                            {stitchNotice && (
                              <StitchLengthNotice
                                limit={stitchNotice.limit}
                                reach={stitchNotice.reach}
                                onMove={() => {
                                  try {
                                    replaceFinishStitches(
                                      stitchNotice.marks.map((mark) => ({
                                        ...mark,
                                        offsetMm: Math.max(
                                          minStitchOffsetMm,
                                          ((mark.offsetMm ?? 0) * stitchNotice.limit) /
                                            stitchNotice.reach,
                                        ),
                                      })),
                                    );
                                    setStitchNotice(undefined);
                                    setFinishError(false);
                                  } catch (reason) {
                                    setFinishError(true);
                                    setFinishMessage(
                                      reason instanceof Error ? reason.message : String(reason),
                                    );
                                  }
                                }}
                              />
                            )}
                          </div>
                        )}
                      {(keyboardHints || !curveMenuOpen) && curvesTool.controls}
                      {!compactTruing && curveTruingPanel && (
                        <div
                          className='pointer-events-auto min-h-0 max-w-full overflow-y-auto overscroll-contain'
                          ref={trueCurvePanelSlot}
                        >
                          {curveTruingPanel}
                        </div>
                      )}
                      {(keyboardHints || !cutMenuOpen) && cutTool.controls}
                      {fullness.controls}
                      {dartTool.controls}
                      {elastic.controls}
                      {(keyboardHints || !sewingMenuOpen) && canvasSew.status}
                      {markTool.mode !== 'notch' && markTool.controls}
                      {fastenerTool.controls}
                      {(canvasSpecs.mode === 'pin' ||
                        canvasSpecs.mode === 'topstitch-edge' ||
                        constructionMarkModes.some((mode) => mode === canvasSpecs.mode)) && (
                        <div className='pointer-events-auto flex max-w-full flex-wrap items-center gap-2 border border-borderColor bg-bgColor p-2'>
                          <Text component='span' size='micro' role='status'>
                            {canvasSpecs.error ||
                              (canvasSpecs.mode === 'pin'
                                ? canvasSpecs.pinScope === 'piece'
                                  ? 'Choose a pattern to hold in 3D.'
                                  : canvasSpecs.pinScope
                                    ? 'Drag over the mesh to hold that area in 3D.'
                                    : 'Pick a point on the pattern to hold it in 3D.'
                                : canvasSpecs.mode === 'grainline'
                                  ? canvasSpecs.first
                                    ? 'Pick the grainline end.'
                                    : 'Pick the grainline start.'
                                  : canvasSpecs.mode === 'drill'
                                    ? 'Pick a point on the piece.'
                                    : 'Pick an edge.')}
                          </Text>
                          {canvasSpecs.mode === 'grainline' && (
                            <Button
                              type='button'
                              size='sm'
                              variant={canvasSpecs.snapGrainline ? 'main' : 'secondary'}
                              aria-pressed={canvasSpecs.snapGrainline}
                              title={keyboardHints ? 'Snap to 45° increments (Shift)' : 'Snap to 45°'}
                              onClick={() => canvasSpecs.setSnapGrainline(!canvasSpecs.snapGrainline)}
                            >
                              Snap 45°
                            </Button>
                          )}
                          <Button
                            type='button'
                            size='sm'
                            variant='underline'
                            onClick={() => canvasSpecs.begin()}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                      {outlineDrawing.mode && !outlineDrawing.dimensionPanel && (keyboardHints || !shapeMenuOpen) && (
                        <div
                          className='pointer-events-auto flex flex-wrap items-center gap-2 border border-borderColor bg-bgColor p-1.5'
                          aria-label='Draw pattern outline'
                        >
                          <Input
                            name='outline-name'
                            className='max-w-40'
                            aria-label='Piece name'
                            placeholder='Piece name'
                            onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
                              if (event.key === 'Enter' && outlineDrawing.points.length >= 3) {
                                event.preventDefault();
                                outlineDrawing.complete();
                              } else if (event.key === 'Escape') {
                                event.preventDefault();
                                outlineDrawing.begin();
                              }
                            }}
                            value={outlineDrawing.name}
                            maxLength={80}
                            onChange={(event: ChangeEvent<HTMLInputElement>) =>
                              outlineDrawing.setName(event.target.value)
                            }
                          />
                          <Button type='button' size='xs' variant='surface' aria-pressed={outlineDrawing.magnet} onClick={()=>{outlineDrawing.clearHover();outlineDrawing.setMagnet(!outlineDrawing.magnet)}}>{outlineDrawing.magnet?'snap on':'snap off'}</Button>
                          <Button type='button' size='xs' variant='surface' aria-pressed={outlineDrawing.smooth} onClick={()=>outlineDrawing.setSmooth(!outlineDrawing.smooth)}>{outlineDrawing.smooth?'smooth':'corners'}</Button>
                          {!!outlineDrawing.points.length&&<Button type='button' size='xs' variant='surface' onClick={outlineDrawing.removeLast}>undo point</Button>}
                          {!outlineDrawing.points.length && (
                            <>
                              <Text component='span' size='micro' role='status'>
                                Tap for a point · drag for a curve
                              </Text>
                              <Button
                                type='button'
                                size='xs'
                                variant='underline'
                                onClick={() => outlineDrawing.begin()}
                              >
                                Cancel
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                      {fusingEdges && (
                        <div
                          role='status'
                          className='pointer-events-auto flex items-center gap-2 border border-borderColor bg-bgColor p-1.5 text-micro'
                        >
                          Select edges, then apply fusing in the piece panel.
                          <Button
                            type='button'
                            size='xs'
                            variant='underline'
                            onClick={() => setFusingEdges(undefined)}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                      {internalDrawing.mode && !internalDrawing.draft && (keyboardHints || (!drawingMenuOpen && !curveMenuOpen)) && (
                        <div className='pointer-events-auto flex items-center gap-2 border border-borderColor bg-bgColor p-1.5'>
                          <Text component='span' size='micro' role='status'>
                            {internalDrawing.error ||
                              (fusingZone
                                ? 'Start inside the highlighted piece.'
                                : internalDrawing.mode === 'rectangle' || internalDrawing.mode === 'ellipse'
                                  ? 'Drag inside a piece or tap two opposite corners.'
                                  : 'Tap inside a piece to start.')}
                          </Text>
                          <Button
                            type='button'
                            size='xs'
                            variant='underline'
                            onClick={() => {
                              internalDrawing.begin();
                              setFusingZone(undefined);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                  {outlineDrawing.mode && !outlineDrawing.dimensionPanel && outlineDrawing.points.length > 0 && (
                    <DrawingActions
                      surfaceRef={canvasSurface}
                      ready={outlineDrawing.points.length >= 3}
                      closed
                      remaining={3 - outlineDrawing.points.length}
                      error={outlineDrawing.error}
                      onUndo={outlineDrawing.removeLast}
                      onDimension={outlineDrawing.exactSegment}
                      onFinish={() => outlineDrawing.complete()}
                      onCancel={() => outlineDrawing.begin()}
                    />
                  )}
                  {internalDrawing.draft && internalDrawing.mode && (
                    <DrawingActions
                      surfaceRef={canvasSurface}
                      ready={
                        internalDrawing.draft.points.length >=
                        (internalDrawing.mode === 'polygon' ? 3 : 2)
                      }
                      closed={internalDrawing.mode === 'polygon'}
                      hint={
                        internalDrawing.mode === 'rectangle' || internalDrawing.mode === 'ellipse'
                          ? 'Tap the opposite corner'
                          : undefined
                      }
                      blocked={internalDrawing.closureBlocked}
                      remaining={
                        (internalDrawing.mode === 'polygon' ? 3 : 2) -
                        internalDrawing.draft.points.length
                      }
                      error={internalDrawing.error}
                      onUndo={internalDrawing.removeLast}
                      onFinish={() => internalDrawing.complete()}
                      onCancel={() => {
                        internalDrawing.begin();
                        setFusingZone(undefined);
                      }}
                    />
                  )}
                  {!keyboardHints && shapes.mode && !shapes.controls && !shapeMenuOpen && (
                    <div className='absolute bottom-12 left-2 z-20 flex gap-1 bg-bgColor'>
                      <Button type='button' size='xs' variant={shapes.constrained ? 'main' : 'secondary'}
                        aria-pressed={shapes.constrained} onClick={() => shapes.setConstrained(!shapes.constrained)}>
                        {shapes.mode === 'circle' ? 'No snap' : '1:1 · No snap'}
                      </Button>
                      <Button type='button' size='xs' variant='secondary' onClick={selectCanvasTool}>Done</Button>
                    </div>
                  )}
                  {shapes.controls}
                  {outlineDrawing.dimensionPanel}
                  <div className={!keyboardHints && (pointMenuOpen || draftPointMenuOpen) ? 'hidden' : 'contents'}>
                    {addPoint.controls}
                    {draftPoint.controls}
                  </div>
                  {cutTool.error && (
                    <CutErrorNotice surfaceRef={canvasSurface} text={cutTool.error.text} />
                  )}
                  {edgeHint && !addPoint.active && (
                    <div
                      data-edge-snap={edgeHint.snap ?? 'edge'}
                      className='pointer-events-none absolute z-10 border border-borderColor bg-bgColor px-2 py-1 text-micro'
                      style={{
                        left: `clamp(8px, ${edgeHint.left + 12}px, calc(100% - 113px))`,
                        top: `clamp(8px, ${edgeHint.top + 10}px, calc(100% - 32px))`,
                      }}
                    >
                      {edgeSnapLabel(edgeHint)}
                    </div>
                  )}
                  {zipHintAnchor && zipHint && (
                    <div
                      data-zip-preview-label=''
                      role={zipErrorAtPointer ? 'alert' : 'status'}
                      className='pointer-events-none absolute z-10 max-w-48 border border-borderColor bg-bgColor px-2 py-1 text-micro'
                      style={{
                        left: `clamp(8px, ${zipHintAnchor.left + 12}px, calc(100% - 200px))`,
                        top: `clamp(8px, ${zipHintAnchor.top + 10}px, calc(100% - 48px))`,
                      }}
                    >
                      {zipHint}
                    </div>
                  )}
                  {dartTool.inspector}
                  {walkPattern.popup}
                  {inspectSeams &&
                    !facingTool.active &&
                    !seamLengthCheckOpen &&
                    !focusedSeam &&
                    seamReview.hovered &&
                    seamReview.anchor &&
                    seamReview.hovered.seam.id !== seamReview.selected?.seam.id && (
                      <CanvasSeamHint
                        fixture={fixture}
                        review={seamReview.hovered}
                        anchor={seamReview.anchor}
                        unit={canvasUnits}
                      />
                    )}
                  {finishing && seamReview.choices && seamReview.choices.length > 1 && (
                    <CanvasSeamPicker
                      choices={seamReview.choices}
                      pick={selectSeamFromCanvas}
                      dismiss={seamReview.dismissChoices}
                    />
                  )}
                  {showSeamActions && walkSeam && seamWalk && walkSeamPlan ? (
                    <SeamWalkPanel
                      key={walkSeam.id}
                      seam={walkSeam}
                      plan={walkSeamPlan}
                      position={seamWalk.position}
                      labels={patternToolLabels}
                      onClose={closeSeamWalk}
                      onStep={stepSeamWalk}
                      highlightedStop={highlightedWalkStop}
                      onHighlight={highlightSeamWalkStop}
                      onClearStaleEase={
                        toolUnavailable
                          ? undefined
                          : () => {
                              const active = new Set(
                                walkSeamPlan.status === 'ready'
                                  ? walkSeamPlan.sections
                                      .filter(({ easeMm }) => easeMm !== undefined)
                                      .map(({ key }) => key)
                                  : [],
                              );
                              const targets = walkSeam.sectionEase?.filter(({ section }) =>
                                active.has(section),
                              );
                              writeSeamReview(
                                { sectionEase: targets?.length ? targets : undefined },
                                walkSeam,
                              );
                            }
                      }
                      onEase={
                        toolUnavailable
                          ? undefined
                          : (key, value) => {
                              try {
                                const sectionEase = updateSectionEase(
                                  walkSeam.sectionEase,
                                  key,
                                  value,
                                );
                                writeSeamReview(
                                  {
                                    sectionEase,
                                    notchSections:
                                      value !== undefined ? true : walkSeam.notchSections,
                                    equalLength: value ? undefined : walkSeam.equalLength,
                                  },
                                  walkSeam,
                                );
                              } catch (reason) {
                                setError(true);
                                setMessage(
                                  reason instanceof Error ? reason.message : String(reason),
                                );
                              }
                            }
                      }
                    />
                  ) : (
                    showSeamActions &&
                    seamReview.selected &&
                    seam && (
                      <CanvasSeamActions
                        review={seamReview.selected}
                        walk={toolUnavailable ? undefined : () => beginSeamWalk(seam)}
                        trueCurves={
                          !toolUnavailable && canTrueShirtSeam(seam)
                            ? () => beginCurveTruing(seam)
                            : undefined
                        }
                        measurements={finishing ? { fixture, unit: canvasUnits } : undefined}
                        allowancePress={
                          finishing && (allowancePressAvailable || seam.allowancePress) ? (
                            <AllowancePressControl
                              value={seam.allowancePress}
                              available={allowancePressAvailable}
                              conflicts={allowancePressConflicts}
                              disabled={toolUnavailable}
                              sides={[allowancePressSides![0]!, allowancePressSides![1]!]}
                              onChange={(allowancePress) => writeSeamReview({ allowancePress })}
                            />
                          ) : undefined
                        }
                        dismiss={clearSeamFocus}
                        pieceName={(id) => fixture.pieceDisplayNames.get(id) ?? id}
                        changeRole={
                          toolUnavailable
                            ? undefined
                            : (constructionRole) => writeSeamReview({ constructionRole })
                        }
                        changeRatio={(plannedRatio) =>
                          writeSeamReview({
                            plannedRatio,
                            equalLength: plannedRatio === 1 ? seam.equalLength : undefined,
                          })
                        }
                        toggleLock={
                          seam.zipper
                            ? undefined
                            : () => lockFinishingSeams([seam.id], Boolean(seam.equalLength))
                        }
                        reverse={
                          seam.zipper
                            ? undefined
                            : () =>
                                writeSeamReview({
                                  direction: seam.direction === 'same' ? 'reversed' : 'same',
                                })
                        }
                        edit={editSelectedSeam}
                        mirror={
                          mirrorSeam
                            ? {
                                number: mirrorSeam.operationNumber,
                                select: () => focusSeam(mirrorSeamIndex),
                              }
                            : undefined
                        }
                        unlink={
                          unlinkMultiEdge && !toolUnavailable
                            ? { run: unlinkSelectedMultiEdgeSeam, reason: unlinkMultiEdge.reason }
                            : undefined
                        }
                        remove={
                          selectedSeamEdit && !pendingZipOpening
                            ? {
                                label: removeSeamLabel,
                                run: removeSelectedSeamEdits,
                              }
                            : undefined
                        }
                      />
                    )
                  )}
                  {moveError && !movingPom && (
                    <p
                      role='status'
                      className='pointer-events-none absolute bottom-12 left-2 z-10 max-w-[90%] border border-hairline bg-bgColor px-2 py-1 text-micro'
                    >
                      {moveError}
                    </p>
                  )}
                  {display.measurements && activePom && !measure.active && !dockedTechPack && (
                    <div
                      tabIndex={-1}
                      data-pom-on-pattern=''
                      className='absolute right-2 bottom-12 z-20 flex flex-wrap items-center gap-2 border border-borderColor bg-bgColor px-2 py-1 text-micro'
                    >
                      <span role='status'>
                        {activePom.name} ·{' '}
                        {activePomReading
                          ? pomLength(activePomReading.mm)
                          : 'Measurement unavailable'}
                      </span>
                      <Button
                        type='button'
                        size='xs'
                        variant='secondary'
                        onClick={() => openPomTable()}
                      >
                        Back to measurements
                      </Button>
                      <Button
                        type='button'
                        size='xs'
                        variant='underline'
                        onClick={() => {
                          setActivePomId(undefined);
                          requestAnimationFrame(() =>
                            canvasSurface.current?.focus({ preventScroll: true }),
                          );
                        }}
                      >
                        Clear POM focus
                      </Button>
                    </div>
                  )}
                  {measure.popup}
                  {measure.controls && (
                    <div className='cad-bottom-panel pointer-events-none absolute bottom-[var(--cad-dock,3rem)] right-2 left-2 z-20 flex max-h-[45%] justify-center [&>*]:overflow-y-auto [&>*]:overscroll-contain'>
                      {measure.controls}
                    </div>
                  )}
                  <PatternImportDxfPhaseECadTableZeroConnectCanvasV1
                    catalog={catalog}
                    projection={fixture.tableProjection}
                    tableSessionOwner={canvasTable ?? undefined}
                    compactReview
                    showRulers={false}
                    directManipulation
                    onPieceMove={moveTablePiece}
                    onDirectDragPreview={(svg, keys) => {
                      const previewSeams = previewCanvasSeamConnections(svg, keys);
                      return (delta) => {
                        previewSeams?.(delta);
                        if (measure.authoringPom) measure.paintDraftLinks(svg);
                      };
                    }}
                    onTablePick={(event, pressedTarget) => {
                      if (togglePick || canvasPan) return false;
                      if (editingCurve) return true;
                      const surface = canvasSurface.current;
                      if (measure.authoringPom && surface) {
                        return measure.pick({
                          target: pressedTarget ?? event.target,
                          currentTarget: surface,
                          clientX: event.clientX,
                          clientY: event.clientY,
                          button: event.button,
                          ctrlKey: event.ctrlKey,
                          metaKey: event.metaKey,
                          shiftKey: event.shiftKey,
                          preventDefault: () => event.preventDefault(),
                          stopPropagation: () => event.stopPropagation(),
                        });
                      }
                      if (hasSheetSelectionModifier(event)) return false;
                      const pleatId =
                        pressedTarget instanceof Element &&
                        pressedTarget
                          .closest('[data-back-pleat-hit]')
                          ?.getAttribute('data-back-pleat-hit');
                      if (pleatId) {
                        toggleBackPleat(pleatId);
                        return true;
                      }
                      if (backPleatSelected) setSelectedBackPleatId(undefined);
                      if (movingPom?.view === '2d') {
                        const group =
                          pressedTarget instanceof Element
                            ? pressedTarget.closest<SVGGElement>('[data-cad-zero-connect-piece]')
                            : null;
                        const pieceId = group?.dataset.cadZeroConnectPiece;
                        const at = group && localAddPoint(group, event.clientX, event.clientY);
                        placeMovedAnnotation(pieceId && at ? { pieceId, at } : undefined);
                        return true;
                      }
                      if (pressedTarget instanceof Element) {
                        const fusingPieceId = pressedTarget
                          .closest('[data-open-fusing]')
                          ?.getAttribute('data-open-fusing');
                        if (fusingPieceId && inspectSeams) {
                          openFusingFromCanvas(fusingPieceId);
                          return true;
                        }
                        const mark = pressedTarget.closest('[data-pattern-mark-piece-drag]');
                        const markId = mark?.getAttribute('data-cad-pattern-mark');
                        const markPieceId = mark
                          ?.closest('[data-cad-zero-connect-piece]')
                          ?.getAttribute('data-cad-zero-connect-piece');
                        if (markId && markPieceId) {
                          selectWorkbenchMark(markPieceId, markId);
                          return true;
                        }
                        const notch = pressedTarget
                          .closest('[data-cad-pattern-notch]')
                          ?.getAttribute('data-cad-pattern-notch');
                        if (notch) {
                          selectCanvasNotch(notch);
                          return true;
                        }
                        const placket = pressedTarget
                          .closest('[data-placket-button]')
                          ?.getAttribute('data-placket-button');
                        if (placket) {
                          if (!running) toggleClosure(placket);
                          return true;
                        }
                        const fastener = pressedTarget.closest(
                          '[data-finishing-fastener][role="button"]',
                        );
                        const id = fastener?.getAttribute('data-finishing-fastener');
                        const pieceId = fastener?.getAttribute('data-fastener-piece');
                        if (id && pieceId) {
                          const side =
                            fastener?.getAttribute('data-finishing-fastener-side') === 'b'
                              ? 'b'
                              : 'a';
                          selectFastenerOnCanvas(id, pieceId, side);
                          return true;
                        }
                      }
                      const table = canvasSurface.current;
                      if (!inspectSeams || !table || facingTool.active || bindingTool.active) return false;
                      const pointer = {
                        currentTarget: table,
                        target: event.target,
                        clientX: event.clientX,
                        clientY: event.clientY,
                        button: event.button,
                        ctrlKey: event.ctrlKey,
                        metaKey: event.metaKey,
                        shiftKey: event.shiftKey,
                        preventDefault: () => event.preventDefault(),
                        stopPropagation: () => event.stopPropagation(),
                      };
                      if (pickCanvasSeams(seamReview.locateAll(pointer))) return true;
                      seamReview.dismissChoices();
                      if (finishing && finishingPick.pick(pointer, true)) return true;
                      setSeamMode('none');
                      setZipGroup(undefined);
                      finishingPick.clear();
                      return false;
                    }}
                    directPan={canvasPan || editingCurve}
                    additiveSelection={togglePick}
                    pieceForeground={(pieceId, unit, layer, zoom, labelBox) => {
                      const fall = layer === 'labels' ? collarFall.overlay(pieceId, unit) : null;
                      const buttons =
                        finishing && layer === 'labels' ? (
                          pieceMesh.active ? (
                            pieceMesh.overlay(pieceId)
                          ) : iron.active ? (
                            iron.overlay(pieceId, unit)
                          ) : preFold.active ? (
                            preFold.overlay(pieceId, unit)
                          ) : (
                            <>
                              {canvasButtonMarks(pieceId, unit)}
                              {foldTool.overlay(pieceId, unit)}
                              {fall}
                            </>
                          )
                        ) : (
                          fall ?? undefined
                        );
                      if (measure.authoringPom)
                        return layer === 'paths' ? measure.pieceOverlay(pieceId, unit) : buttons;
                      if (measure.active || measuringSurface || calloutPlacement) return buttons;
                      const showPleat =
                        layer === 'paths' &&
                        !chestActive &&
                        pleats.length > 0 &&
                        !walkPattern.active &&
                        !walkSeam &&
                        !seamLengthCheckOpen &&
                        !gradeLengthsOpen &&
                        !allowanceTool &&
                        !(canShowFoldedDarts && dartPreviews.has(pieceId));
                      const annotations = (zoom < patternDetailZoom || pickingGeometry || dartTool.mode || chestActive || capCanvasActive
                        ? []
                        : sheetMarks(pieceId, unit, labelBox)
                      ).map(({ pom, points, offset, partIndex }, index) => (
                        <PatternPomMark
                          key={pom.id + ':' + index}
                          pom={pom}
                          points={points}
                          unit={unit}
                          offset={offset}
                          layer={layer}
                          selected={activeAnnotation === pom.id}
                          quiet={Boolean(activeAnnotation && activeAnnotation !== pom.id)}
                          value={
                            activeAnnotation === pom.id && pomPatternReadings.has(pom.id)
                              ? pomLength(pomPatternReadings.get(pom.id)!.mm)
                              : undefined
                          }
                          onSelect={() =>
                            pom.id === chestPomId
                              ? openPomTable(pom.id)
                              : beginAnnotationMove(pom.id, '2d', pieceId)
                          }
                          onMove={
                            running ||
                            pom.id === chestPomId ||
                            pom.torsoSection ||
                            (pom.spatial && !locatePomSurface)
                              ? undefined
                              : (delta, commit) => moveAnnotation(pom.id, pieceId, delta, commit)
                          }
                          onMoveEndpoint={
                            !running &&
                            pom.id !== chestPomId &&
                            activeAnnotation === pom.id &&
                            partIndex !== undefined
                              ? (end, point, commit) =>
                                  moveMeasurementEndpoint(pom.id, partIndex, end, point, commit)
                              : undefined
                          }
                        />
                      ));
                      return showPleat ? (
                        <>
                          {annotations}
                          {pleats.map(
                            (pleat) =>
                              (pieceId === pleat.panel ||
                                (pleat.id === selectedBackPleatId && pieceId === pleat.mate)) && (
                                <CanvasPleat
                                  key={pleat.id}
                                  pleat={pleat}
                                  pieceId={pieceId}
                                  unit={unit}
                                  selected={pleat.id === selectedBackPleatId}
                                  interactive={inspectSeams && !editingPatternMeasure}
                                  onToggle={() => toggleBackPleat(pleat.id)}
                                />
                              ),
                          )}
                        </>
                      ) : buttons ? (
                        <>
                          {annotations}
                          {buttons}
                        </>
                      ) : (
                        annotations
                      );
                    }}
                    viewOverlay={(view) => (
                      <>
                        {walkPattern.active && walkPattern.overlay(view)}
                        {walkSeamPlan?.status === 'ready' && seamWalk && tablePieces && (
                          <SeamWalkOverlay
                            plan={walkSeamPlan}
                            position={seamWalk.position}
                            layout={tablePieces}
                            labels={patternToolLabels}
                            unit={view.unit}
                            onStep={stepSeamWalk}
                            highlightedStop={highlightedWalkStop}
                            onHighlight={highlightSeamWalkStop}
                          />
                        )}
                        {measure.overlay(view)}
                        {cutTool.error && (
                          <circle
                            data-cut-error-anchor=''
                            pointerEvents='none'
                            cx={cutTool.error.at.x}
                            cy={-cutTool.error.at.y}
                            r={4 * view.unit}
                            fill='var(--color-bgColor)'
                            stroke='var(--color-error)'
                            strokeWidth={1.6}
                            vectorEffect='non-scaling-stroke'
                          />
                        )}
                        {outlineDrawing.mode && <HandGuide guide={outlineDrawing.guide} knot={outlineDrawing.live} unit={view.unit}/>}
                        {drawingSnap &&
                          !outlineDrawing.snapped &&
                          (shapes.mode || internalDrawing.mode) && (
                            <rect
                              data-drawing-snap=''
                              x={drawingSnap.world.x - 4 * view.unit}
                              y={-drawingSnap.world.y - 4 * view.unit}
                              width={8 * view.unit}
                              height={8 * view.unit}
                              fill='var(--color-bgColor)'
                              stroke='var(--color-highlightColor)'
                              strokeWidth={1.5}
                              vectorEffect='non-scaling-stroke'
                              pointerEvents='none'
                            />
                          )}
                        {outlineDrawing.points.length > 0 && (
                          <circle
                            data-pen-close-target=''
                            data-snapped={outlineDrawing.snapped || undefined}
                            cx={outlineDrawing.points[0]?.x}
                            cy={-outlineDrawing.points[0]!.y}
                            r={(outlineDrawing.snapped ? 5 : 3.5) * view.unit}
                            fill={
                              outlineDrawing.snapped
                                ? 'var(--color-highlightColor)'
                                : 'var(--color-bgColor)'
                            }
                            stroke='var(--color-highlightColor)'
                            strokeWidth={1.2}
                            vectorEffect='non-scaling-stroke'
                            pointerEvents='none'
                          />
                        )}
                      </>
                    )}
                    keyboardView={keyboardView}
                    backdrop={
                      <>
                        {display.form && !editingCurve &&
                          table &&
                          !dockedTechPack &&
                          !allowancePieceId &&
                          !checkedSeam &&
                          !walkSeam &&
                          !capCanvasActive &&
                          !backWidth.active &&
                          !gradeLengthsOpen && (
                            <ShirtMannequinSilhouette
                              body={body}
                              bounds={table.session.viewportBounds}
                            />
                          )}
                        {draftPoint.overlay}
                      </>
                    }
                    foreground={
                      <>
                        {shapes.overlay}
                        {!seamLengthCheckOpen &&
                          !walkSeam &&
                          !allowancePieceId &&
                          connectionTrace &&
                          tablePieces && (
                            <CanvasSeamConnections review={connectionTrace} layout={tablePieces} />
                          )}
                        {connectionCard && notchLinkPoints.length === 2 && (
                          <polyline
                            data-notch-connection=''
                            points={ptsAttr(notchLinkPoints)}
                            pointerEvents='none'
                            data-seam-connection-from={
                              tablePieces?.find(
                                ({ identity }) => identity.pieceId === selectedNotch?.pieceId,
                              )?.identity.key
                            }
                            data-seam-connection-to={
                              tablePieces?.find(
                                ({ identity }) =>
                                  identity.pieceId === activeNotchMatch?.peer.pieceId,
                              )?.identity.key
                            }
                            fill='none'
                            stroke='var(--color-highlightColor)'
                            strokeDasharray='4 4'
                            strokeWidth={1.6}
                            vectorEffect='non-scaling-stroke'
                          />
                        )}
                        {lacingOverlay()}
                        {outlineDrawing.points.length > 0 && (
                          <g
                            data-draft-pattern-outline=''
                            pointerEvents='none'
                            stroke='var(--color-highlightColor)'
                            fill='none'
                          >
                            <circle
                              data-drawing-finish-anchor=''
                              cx={outlineDrawing.points.at(-1)!.x}
                              cy={-outlineDrawing.points.at(-1)!.y}
                              r={0}
                            />
                            <polyline
                              points={ptsAttr(outlineDrawing.previewPoints)}
                              vectorEffect='non-scaling-stroke'
                            />
                            <line
                              key={outlineDrawing.points.length}
                              ref={outlineDrawing.preview}
                              visibility={outlineDrawing.snapped||outlineDrawing.live ? 'hidden' : undefined}
                              strokeDasharray='4 4'
                              vectorEffect='non-scaling-stroke'
                              x1={outlineDrawing.points.at(-1)?.x}
                              y1={-outlineDrawing.points.at(-1)!.y}
                              x2={outlineDrawing.points.at(-1)?.x}
                              y2={-outlineDrawing.points.at(-1)!.y}
                            />
                            {outlineDrawing.points.length > 1 && (
                              <line
                                ref={outlineDrawing.closingPreview}
                                strokeDasharray='2 5'
                                strokeOpacity={0.55}
                                vectorEffect='non-scaling-stroke'
                                x1={outlineDrawing.points[0]?.x}
                                y1={-outlineDrawing.points[0]!.y}
                                x2={outlineDrawing.points.at(-1)?.x}
                                y2={-outlineDrawing.points.at(-1)!.y}
                              />
                            )}
                            {outlineDrawing.closingSegment && (
                              <polyline
                                points={ptsAttr(outlineDrawing.closingSegment)}
                                strokeWidth={1.5}
                                vectorEffect='non-scaling-stroke'
                              />
                            )}
                          </g>
                        )}
                      </>
                    }
                    pieceFeatures={allowancePieceId ? undefined : displayedPieceFeatures}
                    lockedPieceIds={tableMovementLocks}
                    showPieceQuantity={
                      !editingCurve &&
                      !chestActive &&
                      !finishing &&
                      !checkedSeam &&
                      !(seamLengthCheckOpen && fixture.sheetLayers) &&
                      !walkSeam &&
                      !facingTool.active &&
                      markTool.mode !== 'notch'
                    }
                    pieceCutSlotLabels={cutSlotLabels}
                    notchDisplay={editingCurve ? undefined : {
                      showAllowance: display.allowance && (!finishing || finishView.allowances),
                      resolveId: notchCanvasId,
                      pieceLabel: (pieceId) => patternToolLabels.get(pieceId),
                      selectedId: markTool.mode === 'notch' ? markTool.selectedId : selectedMarkId,
                      pairedId: activeNotchMatch?.peer.id,
                      onSelect: selectCanvasNotch,
                    }}
                    hiddenPieceFeatureLayers={
                      new Set([
                        ...(editingCurve ? ['seamAllowance', 'notches'] as const : []),
                        ...(!editingCurve && display.text &&
                        !checkedSeam &&
                        !(seamLengthCheckOpen && fixture.sheetLayers) &&
                        !facingTool.active &&
                        !shoulderBalance.active
                          ? []
                          : (['pieceLabel', 'materialLabel', 'textMarks'] as const)),
                        ...(editingCurve || chestActive ||
                        checkedSeam ||
                        walkSeam ||
                        capCanvasActive ||
                        backWidth.active ||
                        gradeLengthsOpen
                          ? (['grain', 'fold', 'internal', 'drills', 'pointMarks'] as const)
                          : []),
                      ])
                    }
                    pieceSeamHighlights={
                      finishing || chestActive || allowancePieceId || walkSeam || capTrace
                        ? undefined
                        : (pieceId) =>
                            visibleSeams.flatMap((item) =>
                              displayedSeamSides.get(item.id)!.flatMap((spans, index) =>
                                spans.flatMap((side) => {
                                  if (side.pieceId !== pieceId) return [];
                                  const name = index === 0 ? 'A' : 'B';
                                  return [
                                    {
                                      seamId: item.id,
                                      side: name,
                                      points: side.samples,
                                      color: CAD_WORKBENCH_SEAM_SIDE_COLORS[name],
                                    },
                                  ];
                                }),
                              ),
                            )
                    }
                    pieceAppearance={(pieceId, unit, zoom) => {
                      // The focused editor hides the rest of the sheet, including every annotation.
                      if (editingCurve && pieceId !== curvePieceId) return {};
                      if (chestActive && chestMeasure)
                        return {
                          fillCss: 'var(--lekalo-pattern-fill)',
                          fillOpacity: 0.35,
                          dimmed: chestFocus
                            ? pieceId !== chestFocus
                            : !chestMeasure.frames.some((frame) => frame.pieceId === pieceId),
                          showAllowance: false,
                          displayOutline: cuttingOutlines.get(pieceId),
                          interactionOverlay: (
                            <ChestAdjustmentOverlay
                              pieceId={pieceId}
                              unit={unit}
                              before={chestMeasure}
                              preview={chestPreview}
                            />
                          ),
                        };
                      if (allowancePieceId) {
                        const active = allowancePieceId === pieceId;
                        const drawing =
                          active && !allowanceBlocker ? allowancePiece?.layout : undefined;
                        const preview = active ? allowanceProjection?.cut : undefined;
                        const outline =
                          preview ??
                          cuttingOutlines.get(pieceId) ??
                          fixture.pieces
                            .find((value) => value.pieceId === pieceId)
                            ?.contours[0].vertices.map(({ pointMm }) => pointMm);
                        return {
                          fillCss: 'var(--lekalo-pattern-fill)',
                          fillOpacity: 0.42,
                          dimmed: !active,
                          showAllowance: false,
                          displayOutline: outline,
                          interactionOverlay: drawing && outline && allowanceTool && (
                            <AllowanceCanvasTargets
                              layout={drawing}
                              outline={outline}
                              preview={Boolean(preview)}
                              scope={allowanceTool.scope}
                              pick={allowanceTool.pick}
                              unit={unit}
                              disabled={canvasPan}
                              onPick={(pick) => chooseAllowanceTarget(pieceId, pick)}
                            />
                          ),
                        };
                      }
                      const image = artwork.images.get(pieceId);
                      const logo = bandLogos.get(pieceId);
                      const piece = artwork.pieces.find((value) => value.pieceId === pieceId);
                      const patternPiece = fixture.pieces.find(
                        (value) => value.pieceId === pieceId,
                      );
                      const foldAxis = cutOnFoldPlans.get(pieceId)?.axis;
                      let standPreview: ReturnType<typeof buttonStandPreview> | undefined;
                      if (buttonStand?.pieceId === pieceId) {
                        try {
                          standPreview = buttonStandPreview(buttonStand);
                        } catch {
                          /* The form can change the width. */
                        }
                      }
                      let quiltPreview: ReturnType<typeof quiltPaths> = [];
                      if (
                        finishTool === 'quilting' &&
                        patternPiece &&
                        (quiltPieceId ?? hoverQuiltPiece) === pieceId
                      ) {
                        try {
                          quiltPreview = quiltPaths(fixture, patternPiece, stitchSettings.quilt);
                        } catch {
                          /* The form can change spacing. */
                        }
                      }
                      const firstSpecPoint =
                        patternPiece && canvasSpecs.first?.pieceId === pieceId
                          ? fromPieceFraction(patternPiece, canvasSpecs.first.markPoint)
                          : undefined;
                      const gradeTarget =
                        focusedPiece?.pieceId === pieceId &&
                        focusedGrade?.pieceId === pieceId &&
                        visibleGrades.includes(focusedGrade.size) &&
                        !running &&
                        !importing &&
                        !canvasPan
                          ? focusedGrade
                          : undefined;
                      const gradeOutline =
                        gradeTarget && fixture.gradeContours.get(pieceId)?.get(gradeTarget.size);
                      const placketMarks =
                        !finishing &&
                        pieceId === fixture.panelLayout?.buttonRow?.button &&
                        !replacesCanonicalPlacket(fasteners) &&
                        selectedPieceId === pieceId &&
                        !canvasPan &&
                        !arranging &&
                        !fastenerTool.active
                          ? canonicalPlacketMarks(fixture, pieceId)
                          : [];
                      const interfacing = fixture.authoredInterfacings?.get(pieceId);
                      const fusingPathPreview =
                        fusingPreview?.pieceId === pieceId && fusingPreview.path;
                      const gradedFusing =
                        fusingPreview?.pieceId === pieceId ? fusingPreview.grade : undefined;
                      const zoneCanvas =
                        fusingZoneCanvas?.pieceId === pieceId && !fusingZone
                          ? fusingZoneCanvas
                          : undefined;
                      const showAppliedFusing =
                        interfacing && (!zoneCanvas || Boolean(zoneCanvas.spec.zone));
                      const canOpenFusing =
                        inspectSeams &&
                        !editingCurve &&
                        !fastenerTool.active &&
                        !layerGuideOpen &&
                        !fusingPathPreview &&
                        !zoneCanvas &&
                        interfacing?.shape?.mode === 'zone';
                      const editSource = baseFixture.pieces.find(
                        (piece) => piece.pieceId === pieceId,
                      );
                      const currentEdit =
                        editSource &&
                        (pieceEdits[pieceId] ??
                          defaultPieceEdit(
                            editSource,
                            artwork.pieces.find((piece) => piece.pieceId === pieceId)?.label ??
                              fixture.pieceDisplayNames.get(pieceId) ??
                              pieceId,
                          ));
                      const activeEdit = focusedPiece?.pieceId === pieceId;
                      const authoredPiece = activeEdit ? focusedDraftGrade : undefined;
                      const graphicEditable = Boolean(
                        image?.placement &&
                          selectedPieceId === pieceId &&
                          !canvasPan &&
                          !arranging &&
                          !running &&
                          !importing,
                      );
                      const zipperFold = zipperConstruction.get(pieceId);
                      const modifiedCut = cuttingOutlines.get(pieceId);
                      const showCut =
                        !seamLengthCheckOpen && !gradeLengthsOpen && cutVisible(pieceId);
                      const sewingContour =
                        modifiedCut || !showCut
                          ? shirtStitchingContour(fixture, pieceId)
                          : undefined;
                      const strip = fusingEdges?.pieceId === pieceId ? fusingEdges : undefined;
                      const stripRuns = strip && focusedCut ? edgeRunsOf(focusedCut) : [];
                      const dartPreview = canShowFoldedDarts
                        ? dartPreviews.get(pieceId)
                        : undefined;
                      const dartOutline = dartPreview?.outline;
                      const showMeasurements =
                        !dockedTechPack &&
                        !walkSeam &&
                        !seamLengthCheckOpen &&
                        !gradeLengthsOpen &&
                        !allowanceTool &&
                        !dartOutline &&
                        !walkPattern.active &&
                        !facingTool.active &&
                        !shoulderBalance.active &&
                        !backWidth.active &&
                        !chestActive &&
                        !sizeRangeOpen &&
                        !collarUnitOpen &&
                        markTool.mode !== 'notch' &&
                        (!finishing || !focusedSeam) &&
                        zoom >= patternDetailZoom;
                      const seamSpans =
                        !capTrace &&
                        (finishing || seamLengthCheckOpen) &&
                        !walkSeam &&
                        !dartOutline &&
                        !walkPattern.active
                          ? seamReview.spans.get(pieceId)
                          : undefined;
                      const currentOutline = showCut
                        ? modifiedCut
                        : sewingContour ?? fixture.authoredDartCuts?.get(pieceId);
                      return {
                        fillCss: 'var(--lekalo-pattern-fill)',
                        fillOpacity: 0.42,
                        showAllowance: showCut,
                        dimmed: backWidth.active
                          ? pieceId !== backWidth.pieceId
                          : gradeLengthsOpen && gradeLengthChoice?.pieceId
                            ? gradeLengthChoice.pieceId !== pieceId
                            : focusedSeamPieces
                              ? !focusedSeamPieces.has(pieceId)
                              : walkPattern.ghostId === pieceId,
                        displayOutline: dartOutline ?? currentOutline,
                        boundaryOverlay: (
                          <>
                            {showCut && modifiedCut && sewingContour && !dartOutline && (
                              <polygon
                                data-cad-zero-connect-contour-role='sewing-boundary'
                                points={ptsAttr(sewingContour)}
                                fill='none'
                                stroke='var(--color-labelColor)'
                                strokeWidth={0.9}
                                strokeDasharray='3 3'
                                vectorEffect='non-scaling-stroke'
                                pointerEvents='none'
                              />
                            )}
                            {seamLengthCheckOpen &&
                              stitchDraft?.outline &&
                              seamRepairPreview?.pieceId === pieceId && (
                                <polygon
                                  data-stitch-repair-preview=''
                                  points={ptsAttr(stitchDraft.outline)}
                                  fill='none'
                                  stroke='var(--color-highlightColor)'
                                  strokeWidth={2}
                                  vectorEffect='non-scaling-stroke'
                                  pointerEvents='none'
                                />
                              )}
                            {patternPiece && seamSpans?.length ? (
                              <CanvasSeamLayer
                                spans={seamSpans}
                                center={patternPiece.sourceCenterMm}
                                unit={unit}
                                zoom={zoom}
                                selectedId={
                                  seamLengthCheckOpen
                                    ? checkedSeam?.seam.id
                                    : seamMode === 'single'
                                      ? seam?.id
                                      : undefined
                                }
                                hoveredId={focusedSeam ? undefined : seamReview.hovered?.seam.id}
                                onlySelected={Boolean(focusedSeam)}
                                warningIds={seamLengthWarningIds}
                                warningsOnly={seamLengthCheckOpen}
                                showColors={finishing && finishView.seamPairs}
                                showNumbers={
                                  finishing && finishView.seamNumbers && !seamLengthCheckOpen
                                }
                              />
                            ) : null}
                            {capSectors && capPieces?.has(pieceId) && (
                              <SleeveCapOverlay
                                sectors={capSectors}
                                pieceId={pieceId}
                                unit={unit}
                              />
                            )}
                            {seamLengthCheckOpen &&
                              previewSpanSides
                                .filter((part) => part.pieceId === pieceId)
                                .map((part, i) => (
                                  <polyline
                                    key={i}
                                    data-cap-repair-preview=''
                                    points={ptsAttr(part.samples)}
                                    fill='none'
                                    stroke='var(--color-highlightColor)'
                                    strokeWidth={2}
                                    vectorEffect='non-scaling-stroke'
                                    pointerEvents='none'
                                  />
                                ))}
                          </>
                        ),
                        interactionOverlay: (
                          <>
                            {foldAxis && patternPiece && (
                              <g
                                data-cut-on-fold-mirror=''
                                transform={foldAxis.svgTransform}
                                pointerEvents='none'
                              >
                                <polygon
                                  points={ptsAttr(
                                    (seamLengthCheckOpen || gradeLengthsOpen
                                      ? sewingContour
                                      : undefined) ??
                                      patternPiece.contours[0].vertices.map(
                                        ({ pointMm }) => pointMm,
                                      ),
                                  )}
                                  fill='var(--color-textColor)'
                                  fillOpacity={0.05}
                                  stroke='var(--color-textColor)'
                                  strokeOpacity={0.35}
                                  strokeWidth={1}
                                  vectorEffect='non-scaling-stroke'
                                />
                                {shirtConstructionFeatures(fixture, pieceId)?.internal.map(
                                  ({ pts }, index) => (
                                    <polyline
                                      key={index}
                                      points={ptsAttr(pts)}
                                      fill='none'
                                      stroke='var(--color-textColor)'
                                      strokeOpacity={0.35}
                                      strokeWidth={1}
                                      strokeDasharray='4 3'
                                      vectorEffect='non-scaling-stroke'
                                    />
                                  ),
                                )}
                              </g>
                            )}
                            {zoneCanvas && !toolUnavailable && (
                              <g transform='scale(10)' data-workbench-zone-editor=''>
                                <FuseZoneEditor
                                  px={unit / 10}
                                  piece={{}}
                                  ci={pieceId}
                                  spec={zoneCanvas.spec}
                                  outline={zoneCanvas.outline.map(({ x, y }) => ({
                                    x: x / 10,
                                    y: -y / 10,
                                  }))}
                                  inner={zoneCanvas.boundary.map(({ x, y }) => ({
                                    x: x / 10,
                                    y: -y / 10,
                                  }))}
                                  lines={zoneCanvas.lines}
                                  bus={zoneCanvas.bus}
                                  snapPoint={(event) => {
                                    const hit = nearestDrawingSnap(
                                      event,
                                      snapTargets,
                                      pieceId,
                                      zoneCanvas.rings,
                                    );
                                    return hit && { x: hit.local.x / 10, y: -hit.local.y / 10 };
                                  }}
                                  onChange={({ zone }) =>
                                    zoneCanvas.onChange(
                                      zone && !('dxfPieceKey' in zone) ? zone : null,
                                    )
                                  }
                                />
                              </g>
                            )}
                            {fusingZone?.pieceId === pieceId && (
                              <g pointerEvents='none' data-fusing-zone-limit=''>
                                {fusingZone.rings.map((ring, index) => (
                                  <polygon
                                    key={index}
                                    points={ptsAttr(ring)}
                                    fill='none'
                                    stroke='var(--color-highlightColor)'
                                    strokeWidth={1.4}
                                    strokeDasharray='5 4'
                                    vectorEffect='non-scaling-stroke'
                                  />
                                ))}
                              </g>
                            )}
                            {stripRuns.map(({ index, points }) => {
                              const active = Boolean(strip?.edges.includes(index));
                              const toggle = () =>
                                setFusingEdges(
                                  (current) =>
                                    current && {
                                      ...current,
                                      edges: active
                                        ? current.edges.filter((edge) => edge !== index)
                                        : [...current.edges, index],
                                    },
                                );
                              return (
                                <g
                                  key={index}
                                  data-fusing-edge={index}
                                  role='button'
                                  tabIndex={0}
                                  aria-label={'Fusing edge ' + (index + 1)}
                                  aria-pressed={active}
                                  className='cursor-pointer outline-none focus-visible:[&>polyline:last-child]:stroke-[4]'
                                  onPointerDown={(event) => {
                                    if (event.button !== 0 || hasSheetSelectionModifier(event))
                                      return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    toggle();
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key !== 'Enter' && event.key !== ' ') return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    toggle();
                                  }}
                                >
                                  <polyline
                                    points={ptsAttr(points)}
                                    fill='none'
                                    stroke='transparent'
                                    strokeWidth={16}
                                    vectorEffect='non-scaling-stroke'
                                    pointerEvents='stroke'
                                  />
                                  <polyline
                                    points={ptsAttr(points)}
                                    fill='none'
                                    stroke='var(--color-highlightColor)'
                                    strokeOpacity={active ? 1 : 0.36}
                                    strokeWidth={active ? 3 : 1.5}
                                    vectorEffect='non-scaling-stroke'
                                    strokeDasharray={active ? undefined : '3 3'}
                                    pointerEvents='none'
                                  />
                                </g>
                              );
                            })}
                            {addPoint.active && addPoint.cueFor(pieceId, unit)}
                            {precision.cueFor(pieceId, unit)}
                            {bindingTool.overlay(pieceId, unit)}
                            {facingTool.overlay(pieceId, unit)}
                            {shoulderBalance.overlay(pieceId, unit)}
                            {backWidth.overlay(pieceId, unit)}
                            {selectedPatternMark?.pieceId === pieceId &&
                              selectedBindings?.map(
                                ({ binding, geometry }) =>
                                  geometry && (
                                    <BindingOverlay
                                      key={binding.index}
                                      geometry={geometry}
                                      markId={selectedPatternMark.id}
                                      unit={unit}
                                    />
                                  ),
                              )}
                            {curvesTool.overlay(pieceId, unit)}
                            {trueCurveProposal?.value?.preview.sides
                              .filter((side) => side.pieceId === pieceId)
                              .map((side) => (
                                <TrueCurveOverlay key={side.pieceId} side={side} unit={unit} />
                              ))}
                            {dartPreview && (
                              <ClosedDartLines
                                lines={dartPreview.lines}
                                selectedId={dartTool.closedId}
                              />
                            )}
                            {focusedSymmetry &&
                              (pieceId === focusedPiece?.pieceId ||
                                pieceId === focusedSymmetry.id) &&
                              patternPiece && (
                                <polygon
                                  data-linked-symmetry={pieceId}
                                  className='pointer-events-none'
                                  points={ptsAttr(
                                    patternPiece.contours[0].vertices.map(({ pointMm }) => pointMm),
                                  )}
                                  fill='none'
                                  stroke='var(--color-highlightColor)'
                                  strokeDasharray='5 4'
                                  strokeWidth={2}
                                  vectorEffect='non-scaling-stroke'
                                />
                              )}
                            {dartTool.overlay(pieceId, unit, dartPreview?.closed)}
                            {showMeasurements &&
                              differenceLabels
                                .get(pieceId)
                                ?.map(({ id, at, message, detail, warning }) => (
                                  <CanvasLabel
                                    key={id}
                                    at={{ ...at, y: at.y - 9 * unit }}
                                    tag='seam'
                                    unit={unit}
                                    detail={detail}
                                    warning={warning}
                                  >
                                    {message}
                                  </CanvasLabel>
                                ))}
                            {markTool.overlay(pieceId, unit)}
                            {finishingPick.overlay(pieceId)}
                            {!finishing && !seamLengthCheckOpen && reviewTrace && (
                              <CanvasSeamTrace review={reviewTrace} pieceId={pieceId} unit={unit} />
                            )}
                            {waistPreview?.route
                              .filter(({ edge }) => edge.pieceId === pieceId)
                              .map(({ edge }) => (
                                <polyline
                                  key={edge.from}
                                  data-waistband-preview=''
                                  points={ptsAttr(edge.path)}
                                  stroke='var(--color-highlightColor)'
                                  fill='none'
                                  strokeWidth={3}
                                  strokeDasharray='5 4'
                                  vectorEffect='non-scaling-stroke'
                                  pointerEvents='none'
                                />
                              ))}
                            {reinforcementPreview?.pieceId === pieceId && (
                              <g pointerEvents='none' opacity={0.65}>
                                <ShirtMarkOverlay
                                  fixture={fixture}
                                  mark={reinforcementPreview}
                                  radius={14}
                                  showText={false}
                                />
                              </g>
                            )}
                            {finishTool === 'label' && labelGhost?.pieceId === pieceId && (
                              <g opacity={0.55} pointerEvents='none' data-label-preview=''>
                                <LabelGlyph value={labelPresetValue} point={labelGhost.at} />
                              </g>
                            )}
                            {finishTool === 'hardware' && hardwareGhost?.pieceId === pieceId && (
                              <g pointerEvents='none' opacity={0.55} data-hardware-preview=''>
                                <HardwareGlyph value={hardwarePreset} point={hardwareGhost.at} />
                              </g>
                            )}
                            {showCut &&
                              zipperFold?.folds.map(({ id, path }) => (
                                <polyline
                                  key={id}
                                  data-zipper-fold=''
                                  points={ptsAttr(path)}
                                  stroke='var(--color-textColor)'
                                  strokeOpacity={0.75}
                                  fill='none'
                                  strokeWidth={1}
                                  strokeDasharray='4 3'
                                  vectorEffect='non-scaling-stroke'
                                  pointerEvents='none'
                                />
                              ))}
                            {finishing &&
                              fixture.seams.flatMap((seam) => {
                                const preview = seam.zipper
                                  ? undefined
                                  : zipRoutePreview?.entries?.get(seam.id);
                                const zip = seam.zipper ?? preview;
                                if (!zip) return [];
                                const tracks = (reflected: boolean) => (
                                  <ZipperTracks
                                    fixture={fixture}
                                    seam={seam}
                                    pieceId={pieceId}
                                    zip={zip}
                                    travel={
                                      zipTravel?.group === zip.group ? zipTravel.change : undefined
                                    }
                                    preview={Boolean(preview)}
                                    fabricColor={
                                      design.pieceColors[pieceId] ??
                                      bandColors.get(pieceId) ??
                                      design.color
                                    }
                                    selection={
                                      zipGroup === zip.group &&
                                      zipSelection?.group === zip.group &&
                                      zipSelection.reflected === reflected
                                        ? zipSelection.field
                                        : undefined
                                    }
                                    onSelect={
                                      toolUnavailable
                                        ? undefined
                                        : (seamId, owner, field) =>
                                            selectZipperHandle(seamId, owner, field, reflected)
                                    }
                                    unit={unit}
                                    showStitches={finishView.stitches}
                                  />
                                );
                                const mirrors = (
                                  preview ? zipRoutePreview?.mirrored : mirroredZipperGroups
                                )?.has(zip.group);
                                return [
                                  <g key={seam.id}>
                                    {tracks(false)}
                                    {foldAxis && mirrors && (
                                      <g
                                        data-cut-on-fold-zip=''
                                        transform={foldAxis.svgTransform}
                                        opacity={
                                          zipSelection?.reflected &&
                                          zipSelection.group === zip.group
                                            ? 1
                                            : 0.68
                                        }
                                      >
                                        {tracks(true)}
                                      </g>
                                    )}
                                  </g>,
                                ];
                              })}
                            {showMeasurements &&
                              display.lengths &&
                              !measure.active &&
                              patternPiece &&
                              lengthsOnPiece(pieceId, unit).map(({ at, label }, i) => (
                                <CanvasLabel key={i} at={at} unit={unit} tag='edge'>{label}</CanvasLabel>
                              ))}
                            {standPreview && (
                              <g
                                pointerEvents='none'
                                data-button-stand-preview=''
                                fill='none'
                                stroke='var(--color-highlightColor)'
                              >
                                <polygon
                                  points={ptsAttr(standPreview.extension)}
                                  fillOpacity={0.08}
                                  fill='var(--color-highlightColor)'
                                  strokeDasharray='5 4'
                                  vectorEffect='non-scaling-stroke'
                                />
                                {standPreview.buttons.map(({ x, y }, i) => (
                                  <circle
                                    key={i}
                                    cx={x}
                                    cy={-y}
                                    r={buttonSettings.diameterMm / 2}
                                    vectorEffect='non-scaling-stroke'
                                  />
                                ))}
                              </g>
                            )}
                            {buttonGhost?.a.pieceId === pieceId &&
                              (() => {
                                const button = fastenerPoint(fixture, buttonGhost.a),
                                  eye = fastenerPoint(fixture, buttonGhost.b);
                                return (
                                  <g
                                    data-button-preview=''
                                    pointerEvents='none'
                                    stroke='var(--color-highlightColor)'
                                    fill='none'
                                  >
                                    <circle
                                      cx={button.x}
                                      cy={-button.y}
                                      r={buttonGhost.diameterMm / 2}
                                      vectorEffect='non-scaling-stroke'
                                    />
                                    <polyline
                                      points={ptsAttr(buttonholePoints(buttonGhost, eye))}
                                      vectorEffect='non-scaling-stroke'
                                    />
                                  </g>
                                );
                              })()}
                            {finishing &&
                              showCut &&
                              patternPiece &&
                              fixture.authoredFinishes?.get(pieceId)?.map((edge) => {
                                const ring = patternPiece.contours[0].vertices;
                                const a = ring.find(
                                  ({ vertexId }) => vertexId === edge.from,
                                )?.pointMm;
                                const b = ring.find(
                                  ({ vertexId }) => vertexId === edge.to,
                                )?.pointMm;
                                return (
                                  a &&
                                  b && (
                                    <polyline
                                      key={edge.from}
                                      data-edge-finish={edge.kind}
                                      points={ptsAttr([a, b])}
                                      stroke={
                                        isThreadedEdge(edge.kind) || edge.kind === 'pinked'
                                          ? 'transparent'
                                          : EDGE_FINISH_STITCH_COLOR
                                      }
                                      strokeDasharray={
                                        edgeFinishCatalog[edge.kind].stitch ? '4 3' : undefined
                                      }
                                      strokeWidth={2.25}
                                      vectorEffect='non-scaling-stroke'
                                      pointerEvents='none'
                                    />
                                  )
                                );
                              })}
                            {(!finishing || finishView.stitches) &&
                              fixture.authoredEdgeStitches
                                ?.get(pieceId)
                                ?.map((stroke, i) => (
                                  <polyline
                                    key={i}
                                    data-edge-stitch={stroke.kind}
                                    points={ptsAttr(stroke.points)}
                                    fill='none'
                                    stroke={EDGE_FINISH_STITCH_COLOR}
                                    strokeWidth={0.9}
                                    strokeDasharray={stroke.needle ? '1.8 1.15' : undefined}
                                    vectorEffect='non-scaling-stroke'
                                    pointerEvents='none'
                                  />
                                ))}
                            {topstitchPreview
                              .filter((mark) => mark.pieceId === pieceId)
                              .map((mark, i) => (
                                <polyline
                                  key={i}
                                  data-topstitch-preview=''
                                  points={ptsAttr(markPath(fixture, mark))}
                                  fill='none'
                                  stroke='var(--color-highlightColor)'
                                  strokeDasharray='3 3'
                                  strokeWidth={2}
                                  vectorEffect='non-scaling-stroke'
                                  pointerEvents='none'
                                />
                              ))}
                            {quiltPreview.map((line, index) => (
                              <polyline
                                key={index}
                                data-quilt-preview=''
                                points={ptsAttr(line)}
                                fill='none'
                                stroke='var(--color-highlightColor)'
                                strokeDasharray='5 4'
                                vectorEffect='non-scaling-stroke'
                                pointerEvents='none'
                              />
                            ))}
                            {hoverBartack?.pieceId === pieceId && (
                              <polyline
                                data-bartack-preview=''
                                points={ptsAttr(hoverBartack.points)}
                                fill='none'
                                stroke='var(--color-highlightColor)'
                                strokeWidth={2}
                                vectorEffect='non-scaling-stroke'
                                pointerEvents='none'
                              />
                            )}
                            {cutTool.overlay(pieceId)}
                            {canvasSew.overlay(pieceId, unit)}
                            {fullness.overlay(pieceId, unit)}
                            {fullness.mode === 'spread' &&
                              fullness.edgeHint?.piece.pieceId === pieceId && (
                                <EdgeAlignment hit={fullness.edgeHint} />
                              )}
                            {elastic.overlay(pieceId)}
                            {elastic.edgeHint?.piece.pieceId === pieceId && (
                              <EdgeAlignment hit={elastic.edgeHint} />
                            )}
                            {!gradeLengthsOpen &&
                              fixture.gradeContours.get(pieceId) &&
                              Array.from(fixture.gradeContours.get(pieceId)!)
                                .filter(([size]) => visibleGrades.includes(size))
                                .map(([size, points]) => (
                                  <polygon
                                    key={size}
                                    data-grade-size={size}
                                    points={points.map(({ x, y }) => `${x},${-y}`).join(' ')}
                                    fill='none'
                                    stroke={gradeColor(size)}
                                    strokeWidth={1.2}
                                    vectorEffect='non-scaling-stroke'
                                    pointerEvents='none'
                                  />
                                ))}
                            {gradeTarget && gradeOutline && (
                              <GradeCanvasHandles
                                key={gradeTarget.size}
                                points={gradeOutline}
                                unit={unit}
                                selected={gradeTarget.index}
                                color={gradeColor(gradeTarget.size)}
                                onPick={(index) => setFocusedGrade({ ...gradeTarget, index })}
                                onMove={(outline) =>
                                  updateWorkspacePattern({
                                    ...workspacePattern,
                                    pieces: workspacePattern.pieces.map((entry) =>
                                      entry.id === pieceId
                                        ? {
                                            ...entry,
                                            grades: {
                                              ...entry.grades,
                                              [gradeTarget.size]: outline,
                                            },
                                          }
                                        : entry,
                                    ),
                                  })
                                }
                                onError={(message) => {
                                  setError(true);
                                  setMessage(message);
                                }}
                              />
                            )}
                            {internalDrawing.draft?.pieceId === pieceId && (
                              <>
                                <ShirtMarkOverlay
                                  fixture={fixture}
                                  mark={internalDrawing.draft}
                                  radius={14}
                                  selected
                                />
                                {patternPiece &&
                                  (() => {
                                    const last = fromPieceFraction(
                                      patternPiece,
                                      internalDrawing.draft.points.at(-1)!,
                                    );
                                    return (
                                      <circle
                                        data-drawing-finish-anchor=''
                                        cx={last.x}
                                        cy={-last.y}
                                        r={0}
                                        pointerEvents='none'
                                      />
                                    );
                                  })()}
                                {patternPiece &&
                                  (internalDrawing.draft.mode === 'line' ||
                                    internalDrawing.draft.mode === 'polygon') &&
                                  internalDrawing.draft.points.length >= 3 &&
                                  (() => {
                                    const start = fromPieceFraction(
                                      patternPiece,
                                      internalDrawing.draft.points[0]!,
                                    );
                                    return (
                                      <circle
                                        cx={start.x}
                                        cy={-start.y}
                                        r={3 * unit}
                                        fill='var(--color-bgColor)'
                                        stroke='var(--color-highlightColor)'
                                        strokeWidth={1.2}
                                        vectorEffect='non-scaling-stroke'
                                        pointerEvents='none'
                                      />
                                    );
                                  })()}
                                {patternPiece &&
                                  internalDrawing.closureBlocked &&
                                  (() => {
                                    const start = fromPieceFraction(
                                      patternPiece,
                                      internalDrawing.draft.points[0]!,
                                    );
                                    const end = fromPieceFraction(
                                      patternPiece,
                                      internalDrawing.draft.points.at(-1)!,
                                    );
                                    return (
                                      <line
                                        x1={start.x}
                                        y1={-start.y}
                                        x2={end.x}
                                        y2={-end.y}
                                        stroke='var(--color-error)'
                                        strokeDasharray='4 4'
                                        vectorEffect='non-scaling-stroke'
                                        pointerEvents='none'
                                      />
                                    );
                                  })()}
                                <polyline
                                  data-internal-line-preview=''
                                  ref={internalDrawing.preview}
                                  fill='none'
                                  stroke='var(--color-highlightColor)'
                                  strokeDasharray='4 4'
                                  vectorEffect='non-scaling-stroke'
                                  pointerEvents='none'
                                />
                              </>
                            )}
                            {!internalDrawing.mode &&
                              !canvasSpecs.mode &&
                              !canvasPan &&
                              !running &&
                              patternPiece &&
                              patternMarks
                                .filter(
                                  (mark) =>
                                    mark.id === selectedMarkId &&
                                    mark.pieceId === pieceId &&
                                    !bindingTool.active &&
                                    !facingTool.drafting &&
                                    !mark.internalSource &&
                                    !mark.pointBindings?.length &&
                                    !mark.waistband &&
                                    !mark.reinforcement &&
                                    ['line', 'curve', 'polygon'].includes(mark.mode),
                                )
                                .map((mark) => (
                                  <ShirtInternalLineEditor
                                    surfaceRef={canvasSurface}
                                    key={mark.id}
                                    fixture={fixture}
                                    piece={patternPiece}
                                    mark={mark}
                                    unit={unit}
                                    onChange={(replacements) =>
                                      editInternalLine(mark, replacements)
                                    }
                                  />
                                ))}
                            {firstSpecPoint && (
                              <circle
                                cx={firstSpecPoint.x}
                                cy={-firstSpecPoint.y}
                                r={8}
                                fill='var(--color-highlightColor)'
                                pointerEvents='none'
                                data-canvas-spec-anchor=''
                              />
                            )}
                            {firstSpecPoint && canvasSpecs.mode === 'grainline' && (
                              <path
                                ref={canvasSpecs.grainlinePreview}
                                visibility='hidden'
                                fill='none'
                                stroke='var(--color-highlightColor)'
                                strokeWidth={1.4}
                                strokeLinecap='round'
                                strokeLinejoin='round'
                                vectorEffect='non-scaling-stroke'
                                pointerEvents='none'
                                data-grainline-preview=''
                              />
                            )}
                            {canvasSpecs.areaPieceId === pieceId && (
                              <polyline
                                ref={canvasSpecs.pinPreview}
                                fill='var(--color-highlightColor)'
                                fillOpacity={0.08}
                                stroke='var(--color-highlightColor)'
                                strokeDasharray='4 4'
                                vectorEffect='non-scaling-stroke'
                                pointerEvents='none'
                              />
                            )}
                            {graphicEditable && image?.placement && piece && (
                              <ShirtGraphicPlacement
                                piece={piece}
                                image={image}
                                placement={image.placement}
                                active={editingGraphicId === pieceId}
                                onActivate={() => setEditingGraphicId(pieceId)}
                                onCommit={(position) =>
                                  void artwork.changePlacement(pieceId, position)
                                }
                              />
                            )}
                            {fastenerTool.first?.pieceId === pieceId && (
                              <circle
                                cx={fastenerPoint(fixture, fastenerTool.first).x}
                                cy={-fastenerPoint(fixture, fastenerTool.first).y}
                                r={8}
                                fill='var(--color-highlightColor)'
                                pointerEvents='none'
                              />
                            )}
                            {!finishing && canvasButtonMarks(pieceId, unit)}
                            {placketDraft?.layout && (
                              <ButtonRowPreview
                                fixture={fixture}
                                pieceId={pieceId}
                                unit={unit}
                                pairs={placketDraft.layout.pairs}
                              />
                            )}
                            {placketMarks?.map(({ at }, index) => {
                              const id = 'placket-button-' + (index + 1);
                              if (fasteners.some((item) => item.id === id)) return null;
                              const closed = buttoned && !design.unfastened?.includes(id);
                              return (
                                <circle
                                  key={id}
                                  role='button'
                                  tabIndex={0}
                                  r={8}
                                  cx={at.x}
                                  cy={-at.y}
                                  aria-label={
                                    (closed ? 'Unfasten' : 'Fasten') +
                                    ' placket button ' +
                                    (index + 1)
                                  }
                                  aria-pressed={closed}
                                  fill={
                                    closed ? 'var(--color-bgColor)' : 'var(--color-highlightColor)'
                                  }
                                  stroke='var(--color-textColor)'
                                  vectorEffect='non-scaling-stroke'
                                  className='cursor-pointer outline-none'
                                  data-placket-button={id}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      if (!running) toggleClosure(id);
                                    }
                                  }}
                                />
                              );
                            })}
                            {editingCurve &&
                            activeEdit &&
                            patternPiece &&
                            editSource &&
                            currentEdit &&
                            !gradeTarget &&
                            !finishing &&
                            !running &&
                            !importing &&
                            !canvasPan &&
                            !internalDrawing.mode &&
                            !outlineDrawing.mode &&
                            !shapes.mode &&
                            !addPoint.active &&
                            !canvasSpecs.mode &&
                            !arranging ? (
                              <ShirtPieceHandles
                                dxfSource={source}
                                initialInternal={startInternal}
                                poms={pointsOfMeasure}
                                grades={async(size)=>{
                                  const source=sizeRangeSources.get(size)??(sourceFiles?(await readShirtPatternSource(sourceFiles,size)).fixture:undefined);
                                  if(!source)throw new Error('Source unavailable. Load the graded pattern.');
                                  if((sourceFixture.canonicalShirt||sourceFixture.gradedShirt)&&!source.gradedShirt&&!source.canonicalShirt)
                                    throw new Error('No verified seam assembly. Check the grade rules.');
                                  const document=readShirtSizeState(source);
                                  const identity=shirtWorkspaceIdentity(source);
                                  const keys=[workspacePatternKey(source),shirtSeamStorageKey(source),patternMarksKey(source),
                                    fastenersKey(source),shirtPomsKey(source),shirtDartsKey(identity),elasticKey(identity),
                                    skippedSeamIdsKey(source),sizeRangeKey(sourceFixture),'lekalo:contour-draft:1:'+identity+':'+size];
                                  const snapshot=keys.map(key=>wsLocal.getItem(key));
                                  const independent=!!readSizeRangeEdits(sourceFixture)[size]?.independent||snapshot.at(-1)!=null;
                                  return {fixture:document.fixture,independent,document,geometryBefore:snapshot[0],marksBefore:snapshot[2],before:wsLocal.getItem(shirtPieceStorageKey(source)),check:(columns)=>{
                                    if(keys.some((key,i)=>!(i===0&&columns?.includes(2)||i===2&&columns?.includes(1))&&wsLocal.getItem(key)!==snapshot[i]))throw Error('Size '+size+' changed. Review sizes again.');
                                  }};
                                }}
                                projectName={documentTitle}
                                key={pieceId}
                                pieces={pieceRows.flatMap(({ identity }) => {
                                  const id = identity.pieceId;
                                  return baseFixture.pieces.some((p) => p.pieceId === id)
                                    ? [{ id, label: patternToolLabels.get(id) ?? fixture.pieceDisplayNames.get(id) ?? id }]
                                    : [];
                                })}
                                onPiece={(id) => {
                                  selectPiece(id);
                                  setCurvePieceId(id);
                                  fitContour(id);
                                }}
                                onExit={() => {
                                  const bounds = beforeContour.current;
                                  setKeyboardView((previous) => ({
                                    action: 'focus', bounds, paddingRatio: 0, sequence: (previous?.sequence ?? 0) + 1,
                                  }));
                                  setCurvePieceId(undefined);
                                }}
                                undo={canStep(-1) ? () => stepHistory(-1) : undefined}
                                redo={canStep(1) ? () => stepHistory(1) : undefined}
                                onFit={() => fitContour(pieceId)}
                                original={editSource}
                                displayed={patternPiece}
                                edit={currentEdit}
                                unit={unit}
                                canvas={canvasSurface.current}
                                fixture={fixture}
                                skipped={skippedSeams}
                                authored={authoredPiece?.outlineCurves}
                                imported={importedCurves}
                                tolerance={{
                                  unit: seamLengthUnit,
                                  limit: validSeamLengthLimit
                                    ? seamLengthLimit : Number(defaultSeamLengthLimits[seamLengthUnit]),
                                }}
                                begin={() => contourPlan(applyShirtPieceEdits(baseFixture, pieceEdits),pieceEdits,patternMarks,pieceId)}
                                resolve={(id, plan) => {
                                  const original = plan.base?.pieces.find(p=>p.pieceId===id);
                                  const displayed = plan.candidate.pieces.find(p=>p.pieceId===id);
                                  if (!original || !displayed) throw new Error('Piece unavailable.');
                                  const authored = plan.geometry?.pieces.find(p=>p.id===id)?.outlineCurves;
                                  return {
                                    original, displayed, authored,
                                    imported: authored?.length ? [] : importedOutlineCurves(original,displayed),
                                    edit: plan.edits?.[id] ?? defaultPieceEdit(original, fixture.pieceDisplayNames.get(id) ?? id),
                                  };
                                }}
                              />
                            ) : null}
                          </>
                        ),
                        overlay: (
                          <>
                            {gradedFusing && (
                              <g
                                data-fusing-grade-preview={gradedFusing.size}
                                pointerEvents='none'
                                fill='none'
                                stroke='var(--color-highlightColor)'
                                strokeWidth={1.2}
                              >
                                <polygon
                                  points={ptsAttr(gradedFusing.outline)}
                                  strokeDasharray='5 4'
                                  vectorEffect='non-scaling-stroke'
                                />
                                {gradedFusing.sewing && (
                                  <polygon
                                    points={ptsAttr(gradedFusing.sewing)}
                                    strokeDasharray='2 4'
                                    strokeOpacity={0.55}
                                    vectorEffect='non-scaling-stroke'
                                  />
                                )}
                                <path
                                  d={gradedFusing.path}
                                  fill='var(--color-highlightColor)'
                                  fillOpacity={0.22}
                                  fillRule='evenodd'
                                  vectorEffect='non-scaling-stroke'
                                />
                                <path
                                  data-fusing-grade-base=''
                                  d={gradedFusing.basePath}
                                  stroke='var(--color-textColor)'
                                  strokeOpacity={0.55}
                                  strokeDasharray='3 3'
                                  vectorEffect='non-scaling-stroke'
                                />
                              </g>
                            )}
                            {!gradedFusing && (fusingPathPreview || showAppliedFusing) && (
                              <path
                                data-fusing-preview={fusingPathPreview ? '' : undefined}
                                data-interfacing-pattern={
                                  interfacing?.shape?.mode ?? (interfacing ? 'whole' : undefined)
                                }
                                d={
                                  fusingPathPreview ||
                                  (interfacing ? fusingPath(interfacing.regions) : '')
                                }
                                fillRule='evenodd'
                                fill='var(--color-highlightColor)'
                                fillOpacity={0.12}
                                stroke='var(--color-highlightColor)'
                                strokeWidth={1}
                                strokeDasharray='4 3'
                                vectorEffect='non-scaling-stroke'
                                pointerEvents={canOpenFusing ? 'fill' : 'none'}
                                data-open-fusing={canOpenFusing ? pieceId : undefined}
                                className={
                                  canOpenFusing
                                    ? 'cursor-pointer hover:fill-opacity-20 focus-visible:fill-opacity-20 focus:outline-none'
                                    : undefined
                                }
                                role={canOpenFusing ? 'button' : undefined}
                                tabIndex={canOpenFusing ? 0 : undefined}
                                aria-label={
                                  canOpenFusing
                                    ? 'Edit fusing zone for ' +
                                      (fixture.pieceDisplayNames.get(pieceId) ?? pieceId)
                                    : undefined
                                }
                                onKeyDown={
                                  canOpenFusing
                                    ? (event) => {
                                        if (event.key !== 'Enter' && event.key !== ' ') return;
                                        event.preventDefault();
                                        event.stopPropagation();
                                        openFusingFromCanvas(pieceId);
                                      }
                                    : undefined
                                }
                              >
                                {canOpenFusing && <title>Edit fusing zone</title>}
                              </path>
                            )}
                            {logo && piece && (
                              <g data-waistband-logo=''>
                                <ShirtArtworkCutPrint piece={piece} imageUrl={logo.chartUrl} />
                              </g>
                            )}
                            {image && piece && !graphicEditable && (
                              <ShirtArtworkCutPrint
                                piece={piece}
                                imageUrl={image.chartUrl ?? image.imageUrl}
                                opacity={0.45}
                              />
                            )}
                            {patternMarks
                              .filter(
                                (mark) =>
                                  mark.pieceId === pieceId &&
                                  mark.mode !== 'notch' &&
                                  mark.mode !== 'callout' &&
                                  (display.measurements || !mark.mode.startsWith('measure-')) &&
                                  (!finishing || finishView.stitches || !mark.stitchMm) &&
                                  ((!mark.hardware && !mark.reinforcement && !mark.garmentLabel) ||
                                    finishing),
                              )
                              .map((mark) => (
                                <ShirtMarkOverlay
                                  key={mark.id}
                                  fixture={fixture}
                                  mark={
                                    pointDrag.preview?.key === mark.id && patternPiece
                                      ? {
                                          ...mark,
                                          points: [
                                            toPieceFraction(patternPiece, pointDrag.preview.point),
                                          ],
                                        }
                                      : labelTurn?.id === mark.id && mark.garmentLabel
                                        ? {
                                            ...mark,
                                            garmentLabel: {
                                              ...mark.garmentLabel,
                                              turn: labelTurn.turn,
                                            },
                                          }
                                        : mark
                                  }
                                  radius={14}
                                  unit={unit}
                                  onBeginLabelTurn={
                                    mark.garmentLabel
                                      ? (event) => beginLabelTurn(event, mark)
                                      : undefined
                                  }
                                  selected={selectedMarkId === mark.id}
                                  allowPieceDrag={
                                    !finishing &&
                                    !editingCurve &&
                                    inspectSeams &&
                                    ['line', 'curve', 'polygon', 'topstitch-edge'].includes(
                                      mark.mode,
                                    )
                                  }
                                  showText={display.text}
                                  onSelect={
                                    canvasPan ||
                                    internalDrawing.mode ||
                                    canvasSpecs.mode ||
                                    running ||
                                    selectedMarkId === mark.id
                                      ? undefined
                                      : () => selectWorkbenchMark(pieceId, mark.id)
                                  }
                                />
                              ))}
                            {gradeLengthsOpen && !canvasPan && (
                              <g data-graded-length-lines='' fill='none'>
                                {gradeLengthPieces
                                  .get(pieceId)
                                  ?.edges.toSorted(
                                    (a, b) =>
                                      Number(a.kind === 'outline') - Number(b.kind === 'outline'),
                                  )
                                  .map((line) => {
                                    const selected =
                                      gradeLengthChoice?.pieceId === pieceId &&
                                      gradeLengthEdge?.key === line.key;
                                    const chart = selected
                                      ? selectedBaseGradeLength?.points ?? line.points
                                      : line.points;
                                    const points = ptsAttr(chart);
                                    const pieceFocused =
                                      !gradeLengthChoice || gradeLengthChoice.pieceId === pieceId;
                                    return (
                                      <g
                                        key={line.key}
                                        role='button'
                                        tabIndex={0}
                                        aria-pressed={selected}
                                        aria-label={
                                          (patternToolLabels.get(pieceId) ?? pieceId) +
                                          ', ' +
                                          line.label
                                        }
                                        data-graded-length-edge={line.key}
                                        className='group cursor-crosshair outline-none'
                                        onClick={(event) => {
                                          if (hasSheetSelectionModifier(event)) return;
                                          event.stopPropagation();
                                          selectGradeLength(pieceId, line.key);
                                        }}
                                        onKeyDown={(event) => {
                                          if (event.key !== 'Enter' && event.key !== ' ') return;
                                          event.preventDefault();
                                          event.stopPropagation();
                                          selectGradeLength(pieceId, line.key);
                                        }}
                                      >
                                        <title>{line.label}</title>
                                        <polyline
                                          points={points}
                                          stroke='transparent'
                                          strokeWidth={line.kind === 'outline' ? 15 : 10}
                                          vectorEffect='non-scaling-stroke'
                                          pointerEvents='stroke'
                                        />
                                        <polyline
                                          points={points}
                                          stroke='var(--color-highlightColor)'
                                          strokeWidth={selected ? 3 : 1.8}
                                          strokeDasharray={selected ? undefined : '5 3'}
                                          data-graded-length-selected={selected || undefined}
                                          vectorEffect='non-scaling-stroke'
                                          pointerEvents='none'
                                          className={
                                            selected
                                              ? undefined
                                              : (pieceFocused ? 'opacity-65' : 'opacity-30') +
                                                ' group-hover:opacity-100 group-focus-visible:opacity-100 group-focus-visible:stroke-[3]'
                                          }
                                        />
                                        {selected &&
                                          [chart[0]!, chart.at(-1)!].map((point, index) => (
                                            <circle
                                              key={index}
                                              cx={point.x}
                                              cy={-point.y}
                                              r={3 / Math.max(0.01, zoom)}
                                              fill='var(--color-bgColor)'
                                              stroke='var(--color-highlightColor)'
                                              strokeWidth={1.5}
                                              vectorEffect='non-scaling-stroke'
                                              pointerEvents='none'
                                            />
                                          ))}
                                      </g>
                                    );
                                  })}
                                {gradeLengthChoice?.pieceId === pieceId &&
                                  previewGradeLength?.points && (
                                    <g strokeDasharray='6 4' pointerEvents='none'>
                                      <polyline
                                        points={ptsAttr(previewGradeLength.points)}
                                        stroke='var(--color-bgColor)'
                                        strokeWidth={6}
                                        vectorEffect='non-scaling-stroke'
                                      />
                                      <polyline
                                        data-graded-length-preview={previewGradeLength.size}
                                        points={ptsAttr(previewGradeLength.points)}
                                        stroke={gradeColor(previewGradeLength.size)}
                                        strokeWidth={3.3}
                                        vectorEffect='non-scaling-stroke'
                                      />
                                    </g>
                                  )}
                                {gradeLengthChoice?.pieceId === pieceId &&
                                  gradeLengthEdge &&
                                  patternPiece &&
                                  (() => {
                                    const row = previewGradeLength ?? selectedBaseGradeLength;
                                    const mm = row?.mm ?? gradeLengthEdge.mm;
                                    return (
                                      <GradeLengthCanvasValue
                                        points={row?.points ?? gradeLengthEdge.points}
                                        center={patternPiece.sourceCenterMm}
                                        unit={unit}
                                        size={row?.size ?? gradeLengthBaseSize}
                                        mm={mm}
                                        baseMm={selectedBaseGradeLength?.mm ?? gradeLengthEdge.mm}
                                        display={gradeLengthDisplay}
                                        projected={row?.projected}
                                        color={
                                          previewGradeLength
                                            ? gradeColor(previewGradeLength.size)
                                            : 'var(--color-highlightColor)'
                                        }
                                      />
                                    );
                                  })()}
                              </g>
                            )}
                          </>
                        ),
                      };
                    }}
                  />
                  {pieceActions && (
                    <div className='pointer-events-none absolute inset-x-2 bottom-[var(--cad-dock,3rem)] z-10'>
                      {pieceActions}
                    </div>
                  )}
                  {viewMode === 'desktop-only' &&
                    selectionNavigation &&
                    !addPoint.active &&
                    !adjustingPattern &&
                    !bindingTool.active &&
                    !facingTool.active &&
                    !editingPattern &&
                    !connectionCard &&
                    !allowanceOpen &&
                    !gradeLengthsOpen &&
                    !seamLengthCheckOpen &&
                    !buttonPairPanel && (
                      <div className='absolute right-2 bottom-12 z-10 max-w-[calc(100%-1rem)]'>
                        {selectionNavigation}
                      </div>
                    )}
                  {buttonPairPanel}
                </div>
                {compactTruing && curveTruingPanel && (
                  <div
                    ref={trueCurvePanelSlot}
                    className='cad-bottom-panel mb-[var(--cad-dock,3rem)] max-h-[min(48%,19rem)] shrink-0 overflow-y-auto overscroll-contain border-t border-borderColor bg-bgColor [&>form]:w-full [&>form]:border-0'
                  >
                    {curveTruingPanel}
                  </div>
                )}
                {markTool.mode === 'notch' && (
                  <div
                    ref={notchDock}
                    data-lekalo-notch-dock=''
                    className={
                      'cad-bottom-panel absolute inset-x-2 z-20 max-h-[42%] overflow-y-auto overscroll-contain bg-bgColor' +
                      (markTool.dockAtTop ? ' top-2' : ' bottom-[var(--cad-dock,3rem)]')
                    }
                    onKeyDown={(event) => {
                      if (event.key !== 'Escape') return;
                      event.preventDefault();
                      event.stopPropagation();
                      closeNotchTool();
                    }}
                  >
                    {markTool.controls}
                  </div>
                )}
                {collarUnitOpen && collarUnitNeckline && (
                  <CollarUnitPanel
                    neckline={collarUnitNeckline}
                    linked={collarUnitLinked}
                    result={collarUnitPreview?.unit}
                    blocker={collarRebuildBlocker([...collarUnitIds, ...collarSourceIds])}
                    error={collarUnitError}
                    onPreview={previewCollarUnit}
                    onClear={() => {
                      setCollarUnitPreview(undefined);
                      setCollarUnitError(undefined);
                    }}
                    onApply={applyCollarUnit}
                    onClose={closeCollarUnit}
                  />
                )}
                {sizeRangeOpen && (
                  <SizeRangePanel
                    key={sizeRangePanelRevision}
                    rows={sizeRangeRows}
                    baseSize={sourceFixture.projection.sizeToken}
                    saved={sizeRangeEdits}
                    initial={sizeRangeInitial}
                    expanded={sizeRangeDetail}
                    onExpanded={setSizeRangeDetail}
                    ready={sizeRangeRows.length === sourceFixture.sizeOptions.length}
                    preview={Boolean(sizeRangePreview)}
                    error={sizeRangeError}
                    onClear={() => {
                      setSizeRangePreview(undefined);
                      setSizeRangeError(undefined);
                    }}
                    onPreview={previewSizeRange}
                    onApply={applySizeRange}
                    onClose={() => closeSizeRange()}
                    onOpenSeam={openSizeRangeSeam}
                    onFit={beginSizeRangeFit}
                  />
                )}
                {chestActive && chestMeasure && (
                  <ChestAdjustmentPanel
                    before={chestMeasure}
                    size={fixture.projection.sizeToken}
                    pieces={chestMeasure.frames.map(({ pieceId }) => ({
                      id: pieceId,
                      label: patternToolLabels.get(pieceId) ?? pieceId,
                    }))}
                    activePiece={chestFocus}
                    onFocusPiece={focusChestPiece}
                    startingTarget={(() => {
                      const pom = pointsOfMeasure.find(({ id }) => id === chestPomId);
                      const stored = pom?.specMm?.[fixture.projection.sizeToken];
                      return stored === undefined
                        ? chestMeasure.front + chestMeasure.back
                        : stored / (pom?.fullRound ? 2 : 1);
                    })()}
                    preview={chestPreview}
                    error={chestError}
                    onPreview={previewChestAdjustment}
                    onClear={() => {
                      setChestPreview(undefined);
                      setChestError(undefined);
                    }}
                    onSizeRange={
                      sizeRangeAvailable
                        ? (delta, frontShare) => beginSizeRange({ delta, frontShare })
                        : undefined
                    }
                    onApply={applyChestAdjustment}
                    onClose={() => closeChestAdjustment()}
                  />
                )}
                {backWidth.active && (
                  <div className={canvasToolPanelClass}>
                    {backWidth.controls}
                  </div>
                )}
                {shoulderBalance.active && (
                  <div className={canvasToolPanelClass}>
                    {shoulderBalance.controls}
                  </div>
                )}
                {(bindingTool.active || facingTool.active) && (
                  <div className={canvasToolPanelClass}>
                    {facingTool.active ? facingTool.controls : bindingTool.controls}
                  </div>
                )}
                {narrowViewport && precision.mode && (
                  <div className='cad-bottom-panel mb-[var(--cad-dock,3rem)] max-h-[min(44%,16rem)] shrink-0 overflow-y-auto overscroll-contain border-t border-borderColor bg-bgColor [&>form]:w-full [&>form]:border-0'>
                    {precision.controls}
                  </div>
                )}
                {connectionCard && <div className='cad-bottom-panel mb-[var(--cad-dock,3rem)] max-h-[42%] shrink-0 overflow-y-auto overscroll-contain px-2'>{connectionCard}</div>}
                {gradeLengthsOpen && (
                  <ShirtGradeLengthPanel
                    baseSize={fixture.projection.sizeToken}
                    pieces={fixture.pieces.map(({ pieceId }) => ({
                      id: pieceId,
                      label:
                        patternToolLabels.get(pieceId) ??
                        fixture.pieceDisplayNames.get(pieceId) ??
                        pieceId,
                    }))}
                    pieceId={gradeLengthChoice?.pieceId}
                    role={gradeLengthPiece?.role}
                    edges={gradeLengthPiece?.edges ?? []}
                    edge={gradeLengthEdge}
                    rows={gradeLengths}
                    preview={gradeLengthPreview}
                    color={gradeColor}
                    pending={gradeLengthReferencePending}
                    height={gradeLengthPanelHeight}
                    onHeight={setGradeLengthPanelHeight}
                    display={gradeLengthDisplay}
                    onDisplay={setGradeLengthDisplay}
                    onPiece={selectGradeLength}
                    onEdge={(edgeKey) => {
                      if (gradeLengthChoice)
                        selectGradeLength(gradeLengthChoice.pieceId, edgeKey || undefined);
                    }}
                    onPreview={setGradeLengthPreview}
                    onFit={() =>
                      gradeLengthChoice?.pieceId
                        ? focusPattern(false, gradeLengthChoice.pieceId, true)
                        : focusPattern(true)
                    }
                    onClose={closeGradeLengths}
                  />
                )}
                {allowanceTool && (
                  <ShirtSeamAllowancePanel
                    pieces={fixture.pieces.map(({ pieceId, contours }) => ({
                      id: pieceId,
                      label:
                        patternToolLabels.get(pieceId) ??
                        fixture.pieceDisplayNames.get(pieceId) ??
                        pieceId,
                      outline: contours[0].vertices.map(({ pointMm }) => pointMm),
                    }))}
                    pieceId={allowancePieceId}
                    layout={allowancePiece?.layout}
                    profile={currentAllowance}
                    scope={allowanceTool.scope}
                    pick={allowanceTool.pick}
                    height={allowancePanelHeight}
                    onHeight={setAllowancePanelHeight}
                    imported={Boolean(allowancePiece?.importedCut && !savedAllowance)}
                    preview={Boolean(allowanceProjection?.cut)}
                    error={allowanceMessage ?? allowanceProjection?.error}
                    cutOutline={
                      allowanceDraft
                        ? allowanceProjection?.cut
                        : allowancePieceId
                          ? cuttingOutlines.get(allowancePieceId) ??
                            fixture.pieces
                              .find(({ pieceId }) => pieceId === allowancePieceId)
                              ?.contours[0].vertices.map(({ pointMm }) => pointMm)
                          : undefined
                    }
                    evaluateCut={
                      allowancePiece &&
                      ((profile) =>
                        projectAllowance(allowancePiece.stations, profile, allowancePiece.fold).cut)
                    }
                    blocker={allowanceBlocker}
                    dirty={Boolean(allowanceDraft)}
                    saved={Boolean(savedAllowance)}
                    onPiece={(id) => chooseAllowanceTarget(id)}
                    onFit={() => {
                      if (allowancePieceId) focusPattern(false, allowancePieceId, true);
                    }}
                    onScope={(scope) => {
                      setAllowanceTool({ pieceId: allowancePieceId, scope });
                      if (allowancePieceId && scope !== 'piece')
                        focusPattern(false, allowancePieceId, true);
                    }}
                    onChange={editAllowanceDraft}
                    onApply={() => saveAllowanceProfile(allowanceDraft)}
                    onRestore={() => saveAllowanceProfile()}
                    onClose={closeAllowanceTool}
                  />
                )}
                {capOpen && capSelection && (
                  <SleeveCapPanel
                    reviews={capReviews}
                    selection={capSelection}
                    height={capPanelHeight}
                    onHeight={setCapPanelHeight}
                    onSelect={selectSleeveCap}
                    onBack={() => backFromSleeveCap()}
                    onClose={closeSeamLengthCheck}
                    onInspect={inspectSleeveCapSeam}
                  />
                )}
                {seamLengthCheckOpen && !capOpen && (
                  <SeamLengthCheckPanel
                    measured={seamLengths}
                    unavailable={unavailableSeamLengths}
                    warnings={seamLengthWarnings}
                    fitAssembly={fitAssembly}
                    unverifiedPieces={unverifiedStitchPieces}
                    pieceLabels={patternToolLabels}
                    height={seamLengthPanelHeight}
                    onHeight={setSeamLengthPanelHeight}
                    repairs={{
                      spans: spanRepairs,
                      stitchLines: stitchRepairs,
                      preview: seamRepairPreview,
                      notice: seamRepairNotice,
                      previewError: stitchDraft?.error,
                      onPreview: previewSeamRepair,
                      onApply: applySeamRepair,
                    }}
                    selected={checkedSeam?.seam.id}
                    limit={seamLengthLimit}
                    unit={seamLengthUnit}
                    value={seamLengthValue}
                    valid={validSeamLengthLimit}
                    onUnit={setSeamLengthUnit}
                    onClose={closeSeamLengthCheck}
                    onValue={(value) =>
                      setSeamLengthLimits((limits) => ({ ...limits, [seamLengthUnit]: value }))
                    }
                    onSelect={(seamId) => {
                      setCapLink(undefined);
                      focusFinishIssue({ seamId });
                    }}
                    onFit={(seamId) => {
                      if (capLink?.seamId === seamId && capPieces?.size)
                        focusPatternPieces(capPieces, 0.1);
                      else focusFinishIssue({ seamId });
                    }}
                    onBack={() => {
                      setCapLink(undefined);
                      clearSeamFocus();
                      focusPattern(true);
                    }}
                    sizeRange={
                      sizeRangeInspectedSeam?.id === checkedSeam?.seam.id && sizeRangeInspectedSeam
                        ? {
                            notchIssue: sizeRangeInspectedSeam.notchIssue,
                            onBack: () => {
                              closeSeamLengthCheck();
                              beginSizeRange();
                            },
                          }
                        : undefined
                    }
                    fromSleeveCap={Boolean(capLink && capLink.seamId === checkedSeam?.seam.id)}
                    sleeveCap={
                      (
                        checkedSeam
                          ? sleeveCapSide(checkedSeam.seam.id)
                          : fixture.seams.some(({ id }) => sleeveCapSide(id))
                      )
                        ? { open: openSleeveCap, ref: sleeveCapEntry }
                        : undefined
                    }
                    shoulderBalance={
                      checkedSeam &&
                      shoulderBalance.choices.some(({ id }) => id === checkedSeam.seam.id)
                        ? { open: beginShoulderBalance, ref: shoulderBalanceCheckEntry }
                        : undefined
                    }
                    onWalk={(target) => {
                      closeSeamLengthCheck();
                      beginSeamWalk(target);
                    }}
                    onMatchNotches={(seamId, reverse) => {
                      const target = fixture.seams.find(({ id }) => id === seamId);
                      if (!target || target.zipper) return;
                      const direction = reverse
                        ? target.direction === 'same'
                          ? 'reversed'
                          : 'same'
                        : target.direction;
                      writeSeamReview({ direction, notchSections: true }, target);
                    }}
                  />
                )}
              </div>
            </div>
          ),
          mannequin: (
            <div
              ref={fittingViewport}
              tabIndex={-1}
              aria-label='3D fitting'
              data-camera-only={(orbitActive && !poseEditing && !insideGeometry) || undefined}
              className='relative flex h-full min-h-0 flex-col @container'
            >
              {choosingModel && (
                <ModelTiles
                  models={models}
                  modelId={modelId}
                  loading={modelCatalog.isLoading || (importing && !mannequin)}
                  failed={modelCatalog.isError && !modelCatalog.data}
                  disabled={running || importing}
                  onRetry={() => void modelCatalog.refetch()}
                  onPick={changeMannequin}
                  onCreate={() => openModelPage('new')}
                  onEdit={openModelPage}
                  onClose={mannequin ? closeModelTiles : undefined}
                />
              )}
              {insideTarget && insideGeometry && (
                <div className='max-h-[45%] shrink-0 overflow-y-auto'>
                  <AssemblyInspectionPanel
                    target={insideTarget}
                    targets={insideTargets}
                    observedOrder={
                      insideGeometry.depths && !insideGeometry.depths.coincident
                        ? [...insideGeometry.depths.ids].reverse()
                        : undefined
                    }
                    solo={insideAssembly?.solo}
                    onTarget={openInsideAssembly}
                    onSolo={(solo) =>
                      setInsideAssembly((current) => current && { ...current, solo })
                    }
                    outside={Boolean(insideAssembly?.outside)}
                    onFacing={(outside) =>
                      setInsideAssembly((current) => current && { ...current, outside })
                    }
                    onClose={closeInsideAssembly}
                  />
                </div>
              )}
              <div className='relative min-h-0 flex-1' inert={choosingModel}>
                <div className='h-full'>
                  <PatternImportDxfPhaseECadMannequinModelPickerViewV1
                    models={models}
                    loading={!mannequin && modelCatalog.isLoading}
                    disabled={running || importing}
                    modelId={modelId}
                    sizeName={() => ''}
                    onModelChange={changeMannequin}
                    modelBar={
                      mannequin ? (
                        <ModelBar
                          model={selectedModel}
                          disabled={running || importing}
                          onChange={() => setChangingModel(true)}
                        >
                          {standInSizes && catalogModels.some(({ id }) => id === modelId) && (
                            <Button
                              type='button'
                              size='sm'
                              variant='underline'
                              className='shrink-0'
                              onClick={() => openModelPage(modelId)}
                            >
                              check measurements
                            </Button>
                          )}
                        </ModelBar>
                      ) : null
                    }
                    poseBinding={pose.binding}
                    poseEditingMode={poseEditing}
                    poseLoading={pose.loading}
                    poseError={pose.error}
                    onRetryPose={pose.retry}
                    onDisplayedBodyInputV1={setBody}
                    buildDependencies={bodyBuild.dependencies}
                    buildingView={
                      <BodyBuildView
                        build={bodyBuild}
                        running={running}
                        pieces={overlay?.pieces}
                        numbers={bodyNumbers}
                      />
                    }
                    fittingOverlay={poseEditing ? undefined : overlay}
                    ownsFittingPlacement
                    acceptedCloth={clothView}
                    fittingViewOptions={{
                      showBody: insideGeometry ? false : showBody,
                      showStage: insideGeometry ? false : showStage,
                      resetKey: cameraReset,
                      keyboardCamera,
                      captureRef,
                      appearance: inspectionAppearance,
                      inspectionCamera,
                      exportCloth: fittedGarmentView,
                      onFirstFrame: bodyBuild.shown,
                    }}
                    reserveViewportHeight
                  />
                </div>
                {poseEditing && pose.binding && (
                  <MannequinPoseToolbar
                    value={pose.binding.document.pose.bodyTwistDegrees}
                    onChange={(bodyTwistDegrees) => {
                      const binding = pose.binding;
                      if (binding) binding.onDiscreteEdit({ ...binding.document.pose, bodyTwistDegrees });
                    }}
                    onReset={() => pose.binding?.onReset()}
                    onFinish={finishMannequinPose}
                  />
                )}
                {viewMode !== 'mannequin-only' && foldTool.preview && (
                  <div className='absolute bottom-12 left-2 z-30 w-64 max-w-[calc(100%-1rem)]'>
                    {foldTool.preview}
                  </div>
                )}
                <div
                  role='group'
                  aria-label='3D view tools'
                  className='ui-command-strip pointer-events-none absolute inset-x-2 top-13 z-20 flex flex-wrap items-start gap-1 [&>*]:pointer-events-auto [&>button]:shrink-0'
                >
                  {body && !poseEditing && !insideGeometry && !running && !acceptedCloth && (
                    arranging ? (
                      <>
                        <Button
                          type='button'
                          size='xs'
                          variant='main'
                          className='min-h-8 text-control!'
                          onClick={() => {
                            if (draft.dirty && !save()) return;
                            setArranging(false);
                            draft.setTool('select');
                          }}
                        >
                          Done
                        </Button>
                        <Button
                          type='button'
                          size='xs'
                          variant='secondary'
                          className='min-h-8 bg-bgColor text-control!'
                          onClick={() => {
                            draft.clear();
                            draft.setTool('select');
                            setArranging(false);
                          }}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        type='button'
                        size='xs'
                        variant='secondary'
                        className='min-h-8 whitespace-nowrap bg-bgColor text-control!'
                        aria-label='Arrange pattern pieces'
                        onClick={() => {
                          setOrbitOnly(false);
                          setMultiPick(false);
                          setArranging(true);
                          draft.setTool('move');
                        }}
                      >
                        <span>Arrange<span className='@max-[22rem]:sr-only'> pieces</span></span>
                      </Button>
                    )
                  )}
                  {canFreezePieces && !poseEditing && !insideGeometry && (
                    <div className='shrink-0'>
                      <GenericPopover
                        title='Freeze pieces'
                        triggerProps={{
                          className:
                            'inline-flex min-h-8 items-center gap-1.5 border border-borderColor bg-bgColor px-2 text-control uppercase',
                          'aria-label': frozenPieces?.size
                            ? `Freeze pieces, ${frozenPieces.size} frozen`
                            : 'Freeze pieces',
                        }}
                        contentProps={{ side: 'bottom', align: 'start', sideOffset: 5 }}
                        openElement={
                          <>
                            <svg
                              aria-hidden
                              className='size-3.5'
                              viewBox='0 0 16 16'
                              fill='none'
                              stroke='currentColor'
                              strokeLinecap='round'
                            >
                              <path d='M8 1.5v13m-5.6-9.75 11.2 6.5m0-6.5L2.4 11.25M6 3.5l2 2 2-2m-4 9 2-2 2 2' />
                            </svg>
                            {frozenPieces?.size ? `${frozenPieces.size} frozen` : 'Freeze'}
                          </>
                        }
                      >
                        <div className='grid min-w-52 gap-2'>
                          <label className='grid gap-1 text-micro'>
                            Piece
                            <Select native
                              value={freezeSelection}
                              onChange={(event) => selectPiece(event.currentTarget.value)}
                            >
                              <option value='' disabled>
                                Select a piece
                              </option>
                              {fixture.pieces
                                .filter(({ pieceId }) => fittingPieceIds.has(pieceId))
                                .map(({ pieceId }) => (
                                  <option key={pieceId} value={pieceId}>
                                    {patternToolLabels.get(pieceId) ??
                                      fixture.pieceDisplayNames.get(pieceId) ??
                                      pieceId}
                                    {frozenPieces?.has(pieceId) ? ' · Frozen' : ''}
                                  </option>
                                ))}
                            </Select>
                          </label>
                          <Button
                            type='button'
                            size='xs'
                            variant={selectionFrozen ? 'secondary' : 'main'}
                            className='justify-self-start'
                            disabled={!freezeSelection || freezePending}
                            aria-busy={freezePending}
                            onClick={() => void togglePieceFreeze(freezeSelection)}
                          >
                            {selectionFrozen ? 'Unfreeze piece' : 'Freeze piece'}
                          </Button>
                          <span role='status' className='text-micro'>
                            {selectionFrozen
                              ? 'Fixed while other pieces move.'
                              : 'Keep this piece in place.'}
                          </span>
                          {freezeError && (
                            <span role='alert' className='text-micro'>
                              {freezeError}
                            </span>
                          )}
                        </div>
                      </GenericPopover>
                    </div>
                  )}
                  {mannequin && finishing && !insideGeometry && (
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={!canInspectAssembly}
                      title={canInspectAssembly ? undefined : 'Run a fitting to inspect inside'}
                      className='min-h-8 whitespace-nowrap bg-bgColor text-control!'
                      onClick={() => openInsideAssembly()}
                    >
                      <span className="whitespace-nowrap">Inside<span className="@max-[22rem]:hidden"> view</span></span>
                    </Button>
                  )}
                </div>
                {!poseEditing && !insideGeometry && fitMapKind && (
                  <ShirtFitMapPanel
                    kind={fitMapKind}
                    limit={fitMapLimits[fitMapKind]}
                    status={
                      fitMap
                        ? undefined
                        : running
                          ? 'Waiting for the fitted garment…'
                          : !acceptedCloth
                            ? 'Run the simulation to see fit maps.'
                            : fitMapKind === 'pressure'
                              ? 'No pressure data for this fit.'
                              : 'No strain data for this fit.'
                    }
                    reading={
                      fitMapReading === undefined ||
                      (fitMapPieceId && hiddenPieceIds.has(fitMapPieceId))
                        ? undefined
                        : {
                            value: fitMapReading,
                            piece:
                              fitMapPieceId &&
                              (fixture.pieceDisplayNames.get(fitMapPieceId) ?? fitMapPieceId),
                          }
                    }
                    onKind={setFitMapKind}
                    onLimit={(value) =>
                      setFitMapLimits((limits) => ({ ...limits, [fitMapKind]: value }))
                    }
                    onClose={closeFitMap}
                  />
                )}
                {(drawnSurfaceMarks.size > 0 || torsoDraft || surfaceEndpoints.length > 0) && (
                  <SurfacePomMarks
                    overlayRef={pomSurfaceOverlay}
                    marks={drawnSurfaceMarks}
                    selected={activeAnnotation}
                    endpoints={surfaceEndpoints}
                    onMoveEndpoint={moveSurfaceEndpoint}
                    onSelect={(id) => {
                      const pom = pointsOfMeasure.find((row) => row.id === id);
                      if (acceptedCloth?.isCurrent() && pom && !pom.torsoSection && !pom.pin)
                        selectAnnotation(id);
                      else beginAnnotationMove(id, '3d');
                    }}
                    onMove={
                      !running && !movingPom ? (id) => beginAnnotationMove(id, '3d') : undefined
                    }
                    preview={Boolean(torsoDraft)}
                    display={pomLength}
                  />
                )}
                {surfaceEndpointError && (
                  <p
                    role='status'
                    className='pointer-events-none absolute bottom-12 left-2 z-20 max-w-[90%] border border-hairline bg-bgColor px-2 py-1 text-micro'
                  >
                    {surfaceEndpointError}
                  </p>
                )}
                {measuringSurface && acceptedCloth && (
                  <form
                    aria-label='3D measurement'
                    className='absolute top-23 right-2 left-2 z-20 flex max-w-lg flex-wrap items-end gap-2 border border-borderColor bg-bgColor p-2 text-micro'
                    onSubmit={(event) => {
                      event.preventDefault();
                      saveSurfacePom();
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Escape') return;
                      event.stopPropagation();
                      finishSurfaceMeasure();
                    }}
                  >
                    <label className='grid gap-1'>
                      Method
                      <Select native
                        value={surfaceMethod}
                        onChange={(event) => {
                          setSurfaceMethod(event.currentTarget.value as typeof surfaceMethod);
                          setSurfaceDraftPointPreview(undefined);
                          setTorsoDraft(undefined);
                          setFirstSurfacePoint(undefined);
                          setSurfaceAnchors(undefined);
                          setSurfaceError('');
                        }}
                      >
                        <option value='distance'>3D distance</option>
                        <option value='line'>Pattern line from 3D</option>
                        <option value='torso'>Around torso</option>
                      </Select>
                    </label>
                    <Text component='span' size='micro' role='status'>
                      {surfaceMethod === 'torso'
                        ? torsoDraft
                          ? `${pomLength(torsoDraft.section.capturedMm)} around the torso`
                          : 'Pick the measurement height on the garment.'
                        : surfaceDraft?.flat
                          ? `${pomLength(surfaceDraft.flat.mm)} on pattern${
                              surfaceDraft.reading?.mm === undefined
                                ? ''
                                : ` · ${pomLength(surfaceDraft.reading.mm)} on garment`
                            }`
                          : surfaceDraft?.reading?.mm !== undefined
                            ? `${pomLength(surfaceDraft.reading.mm)} on garment`
                            : surfaceAnchors
                              ? 'Choose two mappable points on the cloth.'
                              : firstSurfacePoint
                                ? 'Pick the second point'
                                : 'Pick a point on the fitted garment'}
                    </Text>
                    {(surfaceAnchors || torsoDraft) && (
                      <label className='grid gap-1'>
                        Name
                        <Input
                          name='surface-pom-name'
                          value={surfaceName}
                          autoFocus
                          maxLength={90}
                          required
                          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                            setSurfaceName(event.target.value)
                          }
                        />
                      </label>
                    )}
                    <Button
                      type='submit'
                      size='xs'
                      variant='main'
                      disabled={(!surfaceDraft && !torsoDraft) || !surfaceName.trim()}
                    >
                      Save measurement
                    </Button>
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      onClick={finishSurfaceMeasure}
                    >
                      Cancel
                    </Button>
                    {surfaceError && (
                      <p role='alert' className='w-full'>
                        {surfaceError}
                      </p>
                    )}
                  </form>
                )}
                {!poseEditing && !insideGeometry && (
                  <div className='pointer-events-none absolute inset-x-0 top-11 bottom-0'>
                  <CadWorkbenchFittingToolbarV1
                    clearBottomDock
                    selectionActions={
                      browserUnavailable ? (
                        <Button type='button' size='xs' variant='secondary' className='min-h-8'
                          onClick={() => {
                            selectFittingEngine('fashioncraft');
                            requestedFitting.current = true;
                          }}>
                          Run with FashionCraft
                        </Button>
                      ) : showClothModes ? (
                        <>
                          {selectionNavigation}
                          <div role='group' aria-label='Touch mode' className='flex gap-1 border border-borderColor bg-bgColor p-1'>
                            <Button type='button' size='xs' className='min-h-8' aria-pressed={!orbitActive}
                              variant={orbitActive ? 'secondary' : 'main'} onClick={() => setOrbitOnly(false)}>
                              Grab cloth
                            </Button>
                            <Button type='button' size='xs' className='min-h-8' aria-pressed={orbitActive}
                              variant={orbitActive ? 'main' : 'secondary'} onClick={() => setOrbitOnly(true)}>
                              Orbit
                            </Button>
                          </div>
                        </>
                      ) : orbitActive || togglePick ? (
                        <Button type='button' size='xs' variant='main' className='min-h-8'
                          onClick={() => { setOrbitOnly(false); setMultiPick(false); }}>
                          {orbitActive ? 'Orbit only' : 'Multi-select'} · Done
                        </Button>
                      ) : viewMode !== 'desktop-only' ? selectionNavigation : null
                    }
                    tool={draft.tool}
                    onToolChange={(tool) => {
                      setOrbitOnly(false);
                      setMultiPick(false);
                      draft.setTool(tool);
                    }}
                    axis={draft.axis}
                    onAxisChange={draft.setAxis}
                    canTransform={Boolean(arranging && body && !running && !acceptedCloth)}
                    hasUnsavedChanges={draft.dirty}
                    precision={
                      selectedPlacement && selectedPieceLabel && draft.tool !== 'select'
                        ? {
                            pieceLabel: selectedPieceLabel,
                            values:
                              draft.tool === 'rotate'
                                ? fittingPlacementRotationDegreesV1(selectedPlacement)
                                : [
                                    selectedPlacement.translationM[0] * 1000,
                                    selectedPlacement.translationM[1] * 1000,
                                    selectedPlacement.translationM[2] * 1000,
                                  ],
                            onChange: (index, value) =>
                              draft.setExactAxis(
                                selectedPlacement.pieceId,
                                draft.tool === 'rotate' ? 'rotate' : 'move',
                                index,
                                value,
                              ),
                          }
                        : undefined
                    }
                    status={
                      browserUnavailable
                        ? 'Browser solver unavailable for this fitting.'
                        : error && !(assemblyShown && playFailure)
                        ? message
                        : resumeSettling
                          ? 'Resume to finish draping.'
                          : fittingLabel === 'retry'
                            ? 'Cloth not settled. Retry the fit.'
                        : running || playbackPaused || settlingCloth
                          ? undefined
                          : cachedFit
                            ? undefined
                            : !body
                              ? mannequin && 'Preparing mannequin…'
                              : importing
                                ? 'Importing DXF…'
                                : !hasSewing
                                  ? 'Add a seam to simulate'
                                  : skippedSeams.size
                                    ? skippedSeams.size +
                                      (skippedSeams.size === 1
                                        ? ' operation skipped'
                                        : ' operations skipped')
                                    : undefined
                    }
                    statusError={error && !(assemblyShown && playFailure)}
                    options={
                      <>
                        {(['fast', 'detailed'] as const).map((mesh) => (
                          <Button
                            key={mesh}
                            type='button'
                            size='xs'
                            className='text-control!'
                            variant={fittingMesh === mesh ? 'main' : 'secondary'}
                            aria-pressed={fittingMesh === mesh}
                            disabled={running && fittingMesh !== mesh}
                            onClick={() => switchFittingMesh(mesh)}
                          >
                            {mesh}
                          </Button>
                        ))}
                        {(acceptedCloth || running || arranging) && (
                          <Button
                            type='button'
                            size='xs'
                            variant='secondary'
                            className='text-control!'
                            aria-label='Initial layout'
                            onClick={returnToInitialLayout}
                          >
                            initial layout
                          </Button>
                        )}
                      </>
                    }
                    settingsTriggerRef={fittingSettingsButton}
                    settings={(close) => (
                      <>
                        {!keyboardHints && (
                          <CameraActions
                            close={close}
                            orbit={orbitActive}
                            allowMulti={pieceNavigationAvailable}
                            allowOrbit={!pointTool}
                            multi={togglePick}
                            view={(preset) => setKeyboardCamera((prior) => ({
                              action: 'view', preset, sequence: (prior?.sequence ?? 0) + 1,
                            }))}
                            zoom={(factor) => setKeyboardCamera((prior) => ({
                              action: 'zoom', factor, sequence: (prior?.sequence ?? 0) + 1,
                            }))}
                            toggleOrbit={() => { setMultiPick(false); setOrbitOnly(!cameraOnly); }}
                            toggleMulti={() => {
                              if (arranging) {
                                setOrbitOnly(false);
                                draft.setTool('select');
                              } else selectCanvasTool();
                              setMultiPick(!togglePick);
                            }}
                          />
                        )}
                        {stageMenu}
                        <Button
                          type='button'
                          size='xs'
                          variant={fitMapKind ? 'main' : 'secondary'}
                          disabled={!mannequin}
                          aria-expanded={Boolean(fitMapKind)}
                          aria-controls={fitMapKind ? 'lekalo-fit-map' : undefined}
                          className='col-span-2 flex! items-center justify-center gap-1.5 text-control!'
                          onClick={() => {
                            close();
                            if (fitMapKind) closeFitMap();
                            else {
                              finishSurfaceMeasure();
                              setOrbitOnly(false);
                              setMultiPick(false);
                              setFitMapKind('strain');
                            }
                          }}
                        >
                          <FitMapIcon /> Fit map
                        </Button>
                      </>
                    )}
                    mannequin={mannequinMenu}
                  >
                    <Button
                      size='xs'
                      variant='default'
                      className='size-8 p-0'
                      title={dockedTechPack ? 'Fit garment' : 'Fit 3D view'}
                      aria-label={dockedTechPack ? 'Fit garment' : 'Fit 3D view'}
                      onClick={
                        dockedTechPack ? focusGarment : () => setCameraReset((key) => key + 1)
                      }
                    >
                      <EnterFullScreenIcon width={16} height={16} aria-hidden />
                    </Button>
                    <Button
                      ref={fittingPlayButton}
                      type='button'
                      size='xs'
                      variant='main'
                      className={
                        'min-w-0 text-control!' +
                        (fittingStarting
                          ? ' disabled:bg-textColor! disabled:text-bgColor! disabled:cursor-wait!'
                          : '')
                      }
                      disabled={
                        playbackPending ||
                        fittingStarting ||
                        checkingGpu ||
                        (!running && (!body || importing || !hasSewing))
                      }
                      data-fitting-state={fittingLabel}
                      data-fitting-ready={
                        Boolean(acceptedCloth && !running && !settlingCloth && !playbackPaused) ||
                        undefined
                      }
                      aria-label={
                        restartCloth ? 'Restart simulation' : fittingLabel === 'play'
                          ? 'Play'
                          : fittingAdvancing && playbackAction
                            ? 'pause ' + fittingLabel
                            : fittingLabel
                      }
                      aria-busy={playbackPending || fittingAdvancing}
                      onClick={() =>
                        playbackAction ? void switchPlayback(fittingAdvancing) : void simulate()
                      }
                    >
                      <span className='flex items-center justify-center gap-1.5 whitespace-nowrap'>
                        {restartCloth ? <ResetIcon aria-hidden width={14} height={14} /> : <svg
                          aria-hidden
                          width='10'
                          height='10'
                          viewBox='0 0 10 10'
                          fill='currentColor'
                          className={fittingStarting ? 'motion-safe:animate-spin' : undefined}
                        >
                          {fittingStarting ? (
                            <circle
                              cx='5'
                              cy='5'
                              r='4'
                              fill='none'
                              stroke='currentColor'
                              strokeWidth='1.5'
                              strokeDasharray='18 8'
                            />
                          ) : (
                            <path
                              d={
                                fittingAdvancing ? 'M1 1h3v8H1z M6 1h3v8H6z' : 'M2 0.5 9.5 5 2 9.5z'
                              }
                            />
                          )}
                        </svg>}
                        <span className='truncate @max-[18rem]/playback:sr-only'>
                          {restartCloth ? 'Restart' : fittingLabel}
                        </span>
                      </span>
                    </Button>
                  </CadWorkbenchFittingToolbarV1>
                  </div>
                )}
              </div>
            </div>
          ),
          operationsPanel: null,
        }}
      />
    </main>
  );
}

async function loadShirtSampleFiles(signal?: AbortSignal): Promise<PatternSourceFiles> {
  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  const sample = (name: string) =>
    new URL(`${base}lekalo/sample/${name}`, window.location.href).href;
  const dxf = await fetch(sample('allsizes-l-m-s-xl-xs.dxf'), { signal });
  if (!dxf.ok) throw new Error('Sample DXF unavailable');
  return {
    file: new File([await dxf.blob()], 'allsizes-l-m-s-xl-xs.dxf'),
  };
}

type LoadedWorkbench = Readonly<{
  fixture: ShirtFixture;
  source: ShirtDxfSource;
  document: ActivePatternSource;
  construction: ReturnType<typeof readShirtConstructionEdits>;
}>;

async function loadInitialWorkbench(fresh = false, resumeId?: string): Promise<LoadedWorkbench> {
  // A direct sample link leaves the last active project untouched.
  const openSampleLink =
    new URLSearchParams(window.location.search).get('project') === sampleProject;
  const saved =
    fresh || openSampleLink ? undefined : await readActivePatternSource(resumeId).catch(() => undefined);
  const document: ActivePatternSource = openSampleLink
    ? { ...(await loadShirtSampleFiles()), archiveId: sampleProject }
    : saved ?? {
        kind: 'draft',
        id: uuidv4(),
        name: 'Untitled',
        size: 'M',
      };
  const loaded = isShirtDraftProject(document)
    ? await readShirtDraftProject(document)
    : await readShirtPatternSource(document, document.size);
  const base = applyWorkspacePattern(loaded.fixture, readWorkspacePattern(loaded.fixture));
  const construction = readShirtConstructionEdits(
    applyShirtPieceEdits(base, readShirtPieceEdits(base)),
    !saved,
  );
  return { ...loaded, document, construction };
}

function projectOpenMessage(reason: unknown) {
  if (reason instanceof ZodError) {
    const first = reason.issues[0];
    const field = first?.path.join('.') || 'project';
    return (
      'Cannot open ' +
      field +
      ' · ' +
      (first?.message ?? 'unknown format') +
      '. Keep the original ZIP and check the project version.'
    );
  }
  if (reason instanceof Error && !(reason instanceof TypeError) && reason.message.trim()) {
    if (/^invalid zip data$/i.test(reason.message)) {
      return 'Could not open the ZIP archive. Check the file and try again.';
    }
    if (/^not a DXF file/i.test(reason.message)) {
      return 'Could not read the DXF file. Check the file and try again.';
    }
    return reason.message;
  }
  return 'Could not open the pattern. Check the file or connection and try again.';
}

export function LekaloWorkbench() {
  const [loaded, setLoaded] = useState<LoadedWorkbench>();
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const id = window.history.state?.lekaloSourceId;
    const resumeId = typeof id === 'string' && id ? id : undefined;
    const fresh =
      (!resumeId && params.size === 0) ||
      ['new', 'project', 'entry', 'import', 'techCard'].some((key) => params.has(key));
    void loadInitialWorkbench(fresh, resumeId)
      .then((value) => {
        if (active) setLoaded(value);
      })
      .catch((error) => {
        if (active) setLoadError(projectOpenMessage(error));
      });
    return () => {
      active = false;
    };
  }, []);

  if (loadError)
    return (
      <div className='flex flex-wrap items-center gap-2'>
        <Text component='p' role='alert' variant='errorLabel' className='[overflow-wrap:anywhere]'>
          {loadError}
        </Text>
        <Button type='button' variant='secondary' onClick={() => window.location.reload()}>
          retry
        </Button>
      </div>
    );
  if (!loaded) return <Text component='p'>Loading editor…</Text>;
  return (
    <TooltipProvider>
      <ModelPageOverEditor>
        {(over) => <ShirtWorkbench {...loaded} {...over} />}
      </ModelPageOverEditor>
    </TooltipProvider>
  );
}

type EditorPage = { modelPage: 'new' | number };

/** The admin's own model page over the editor, which stays mounted with its unsaved work. */
function ModelPageOverEditor({
  children,
}: {
  children: (over: { returnedModel?: { id: number }; covered: boolean }) => ReactNode;
}) {
  const navigate = useNavigate();
  const page = (useLocation().state as Partial<EditorPage> | null)?.modelPage;
  const [returnedModel, setReturnedModel] = useState<{ id: number }>();
  const editing = typeof page === 'number' ? page : undefined;
  useEffect(() => (editing ? () => setReturnedModel({ id: editing }) : undefined), [editing]);
  return (
    <>
      {page && (
        <>
          <style>{'[data-fixed-workspace-controls] { display: none; }'}</style>
          <Model
            modelId={editing}
            onLeave={(createdModelId) => {
              if (createdModelId) setReturnedModel({ id: createdModelId });
              navigate(-1);
            }}
          />
        </>
      )}
      <div className={page ? 'hidden' : 'contents'}>
        {children({ returnedModel, covered: Boolean(page) })}
      </div>
    </>
  );
}

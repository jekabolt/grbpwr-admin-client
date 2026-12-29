import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ATTACH_LABEL_WORK, labelAttachmentFact, linkedLabels } from './label-attach-stitch';
import { adminService } from 'api/api';
import type { ChangeTechCardSeamsRequest } from 'api/proto-http/admin';
import { runSeamChange } from './assembly-seams/seam-change';
import { MaterialThumb } from 'components/managers/materials/components/material-thumb';
import {
  common_TechCardButtonholeOrientation,
  common_TechCardButtonholeStyle,
  common_TechCardMachineType,
  common_TechCardOperationType,
  type common_Material,
  type common_TechCardOperation,
} from 'api/proto-http/admin';
import { withSeamHints } from 'lib/seam-hints';
import { workspacePath } from 'lib/host';
import { notify } from 'lib/stores/store';
import { unitDisplayName } from 'lib/assembly-unit-name';
import { cn } from 'lib/utility';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent as ReactChangeEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { useFieldArray, useFormContext, useFormState, useWatch } from 'react-hook-form';
import { ROUTES } from 'constants/routes';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  AddDoor,
  Placeholder,
  Accordion,
  Button,
  CalloutBox,
  Chip,
  ChipRow,
  Close,
  Combobox,
  type ComboboxGroup,
  ConfirmationModal,
  GroupLabel,
  RowTotal,
  HeaderWarnings,
  type HeaderWarning,
  SectionHeader,
  Text,
  Input,
  Select,
  Toolbar,
  ToolbarSpacer,
  ViewSwitch,
  type ViewSwitchOption,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  DecimalField,
  InputField,
  SelectField,
  Tile,
  Tiles,
  TILE_PRESS,
  TILE_QUIET,
} from 'ui';
import { AiTextareaField } from 'components/managers/tech-card/ai-enhance/ai-textarea-field';
import { withOwedLabelRefs } from './label-bom';
import { LabelShapeIcon } from './label-shape-icon';
import { decimalToInput, parseDecimalNumber, sanitizeDecimal } from 'utils/decimal';
import { revealField } from 'utils/field-errors';
import { isDxfUrl } from 'utils/pattern';
import { ulid } from 'utils/ulid';
import {
  // ВИДЫ ОПЕРАЦИЙ (0324): подписи пятнадцати новых словарей берутся ТАМ ЖЕ, где их берёт печатный
  // лист. Второй набор слов здесь означал бы, что экран и бумага могут разойтись в названии одного
  // и того же токена, — а расходятся они молча и обнаруживаются в цеху.
  HOLE_PREP_LABELS,
  LABEL_ATTACH_STITCH_LABELS,
  PEEL_MODE_LABELS,
  PRESS_ACTION_LABELS,
  REINFORCEMENT_LABELS,
  SEAM_SECURING_LABELS,
  ZIPPER_APPLICATION_LABELS,
  // Обязательный вопрос глагола и пикер по любому из этих словарей — оттуда же и по той же
  // причине: их спрашивает не только сетка открытого шага, но и диалог создания.
  STEP_DISCRIMINATORS,
  OPERATION_TYPE_LABELS,
  type OperationFormStringField,
  attachmentKindLabel,
  attachmentOptions,
  // ПОДПИСИ ДЛЯ ПОЛОСЫ ОСТАТКОВ — ТЕ ЖЕ, ЧТО У ПЕЧАТНОГО ЛИСТА. Второй набор слов означал бы,
  // что строка остатка и бумага могут разойтись в названии одного токена.
  bindingStyleLabel,
  buttonAttachPatternLabel,
  cleaningKindLabel,
  hardwareAttachMethodLabel,
  holePrepLabel,
  inspectCoverageLabel,
  labelAttachStitchLabel,
  peelModeLabel,
  pressActionLabel,
  pressTowardLabel,
  printMethodLabel,
  reinforcementLabel,
  trimActionLabel,
  wetProcessKindLabel,
  zipperApplicationLabel,
  effectiveMachineSettings,
  effectivePressSettings,
  effectiveSeamClass,
  operationHasSeam,
  operationHeading,
  operationTypeOptionsFor,
  seamAllowanceText,
  seamClassLabel,
  seamClassOptions,
  seamSecuringLabel,
  stepEnumOptions,
  stitchLengthMm,
  topstitchModeOptionsFor,
  topstitchModeTakesWidth,
  topstitchWidthLabel,
  zoneOptions,
} from './operation-options';
// ВИД ОПЕРАЦИИ — ОДИН СПИСОК ПОВЕРХ ДВУХ ОСЕЙ (см. operation-kinds.ts). Здесь он спрашивается
// дважды: пикером в открытом шаге и — через диалог создания — на рождении шага.
import {
  KIND_BY_WORK_TOKEN,
  KIND_PROPERTY_FIELDS,
  OPERATION_KIND_BY_ID,
  kindLabelOf,
  kindOf,
  isTopstitchStep,
  operationHowKind,
  type OperationKind,
} from './operation-kinds';
// КАТАЛОГ РАБОТ — СЕРВЕРНЫЕ ДАННЫЕ (0329). Пикер работ, синонимный поиск и дефолты берутся отсюда;
// в бандле остаётся только снимок-фолбэк, чтобы список никогда не был пустым.
import {
  SLIT_OVERCAST_WORK,
  columnToFormField,
  cutLengthNoun,
  formValueToWorkDefault,
  groupWorks,
  machineTokenToEnum,
  resolveStepDefaults,
  searchWorks,
  variantAfterWork,
  workApplication,
  workDefaultsForForm,
  workNaming,
  type StepDefaultFill,
  type WorkItem,
} from './operation-work';
import { useOperationWorkCatalog } from './useOperationWorkCatalog';
import { autoFuseRefusal, operationStepNumber, serverKeepsFusingStep } from './fusing-override';
import { operationMoveMembership, planMove, sweepOperationOrder } from './operation-move';
import { AdoptMachineIntoProfile, AdoptPressIntoProfile } from './equipment-park';
import {
  isMachineStepType,
  isPressStepType,
  isWeldMachineType,
  machineProfileName,
  machineTypeLabel,
  machineTypeOptionsFor,
  needleTypeLabel,
  needleTypeOptions,
  pressClothLabel,
  pressClothOptions,
  pressEquipmentLabel,
  pressEquipmentOptions,
  pressProcessShort,
  pressProfileFitsStep,
  pressProfileName,
  resolveMachineProfile,
  resolvePressProfile,
  stepLaysStitches,
  stepTypeOwnsBlock,
  threadTensionLabel,
  threadTensionOptions,
} from './equipment-options';
import { kindLabel, preferredBomKinds } from './bom-kind';
import type { FormGarmentLabel } from './labels-schema';
import { labelShownSizeText } from './garment-label-pieces';
import { ensureLabelLineKey, labelSizeText } from './sewn-label-row';
import { COMPOSITION_LABEL_KEY, isCompositionLabel, labelBomLine } from './sewn-label-model';
import { useLabelStock } from './use-label-stock';
import { wireInt as wireIntOf } from './wire-int';
import { garmentLabelKindNames, kindLabel as garmentLabelName } from './tech-card-options';
// ВЫВОДИМОСТЬ — ЧИСТЫЕ ФУНКЦИИ ЖИВУТ ОТДЕЛЬНО, И ЭТО НЕ СТИЛЬ. Правило «ровно один кандидат или
// молчим» проверяется пробой на фикстурах, а не глазами по редактору на семь тысяч строк;
// подстановка же — жест интерфейса, и она вся здесь: значение в поле + видимая метка.
import {
  inferStep,
  zoneIsUnset,
  type InferenceAlias,
  type InferenceCard,
  type InferencePress,
  type InferenceStep,
  type StepInference,
} from './operation-inference';
// ПАНЕЛЬ РАТИФИКАЦИИ (R7-В) — ВТОРОЙ ВЫЗЫВАТЕЛЬ ЕДИНСТВЕННОГО ПИСАТЕЛЯ. Она пишет в ту же форму,
// что и открытый шаг, и через ту же функцию (`workApplication`); своего пути записи в сеть у неё
// нет, сохраняет карточку обычная «Save». Импорт односторонний: `emptyOperation` уезжает к ней
// ПРОПОМ, потому что обратный импорт замкнул бы два модуля в цикл.
import { OperationsRatifyPanel } from './operations-ratify-panel';
import { ResidueStrip, type ResidueErrorRow, type ResidueRow } from './residue-strip';
import { cardHasDxf } from './nesting/card-has-dxf';
import {
  findPiece,
  useDxfGeometry,
  useDxfIndex,
  type FoundPiece,
  type ScopedDxfFile,
} from './nesting/dxf-geometry';
import { bindingForScope, bindingScopes, scopeKeyOfBinding } from './bom-purpose';
import { useUndoHistory } from './undo-history';
import {
  pieceBlockRefs,
  pieceRefKey,
  rollGoodsScopes,
  type PieceAliasRow,
} from './piece-block-refs';
import type { PieceCloth } from './piece-cloth';
import { assemblySweep, classifyAssemblyInputs, type AssemblyResult } from './assembly-frontier';
import { removeGate, removePrice, savedSeamsOnStep, type AssemblyPrice } from './assembly-cause';
import { assemblyBlocks, type AssemblyBlock } from './assembly-blocks';
import { drawnTailSteps, processedPieceOf } from './assembly-layout';
import type { AssemblyStep as AssemblyStepShape } from './assembly-frontier';
import {
  AssemblyCreateDialog,
  type CreatePrefill,
  type CreateResult,
} from './assembly-create-dialog';
import { suggestUnitCode } from './assembly-suggest';
import { type UnitRenameNotice } from './assembly-rename';
import { isCountedLine, qtyStepFromFormOperation, stepQtyOfLine } from './button-qty';
import { OperationButtonAttachChecks, OperationMaterialStepQty } from './operation-quantity-marks';
import { targetAddPrefill } from './assembly-node-views';
import {
  appendLabel,
  canRedo,
  canUndo,
  dropForm,
  dropStale,
  dropMove,
  dropRedoTop,
  dropUndoTop,
  emptyHistory,
  finishUndo,
  issueStepWrite,
  insertLabel,
  issuesToRelink,
  moveLabel,
  peekRedo,
  peekUndo,
  pushUndo,
  record,
  redoStep,
  redoTitle,
  resolvePending,
  operationRowPrint,
  skeletonCanUndo,
  skeletonIssueLinks,
  skeletonLabel,
  type SkeletonUndoState,
  undoStep,
  undoTitle,
  type History,
  type HistoryEntry,
  type PendingAppend,
  type RenameInputSite,
  type RenameOutputSite,
  removeLabel,
  removeRestoreIndex,
  removeUndoRefusal,
  runStepMutation,
  runStepWrite,
  STILL_SAVING,
  waitForIdle,
} from './last-mutation';
import { followOpenStep, useActiveStepStore } from './assembly-map/active-step';
import {
  resolveAssemblyTableWorkbenchOpenV1,
  shouldShowLegacyAssemblyEmptyStateV1,
} from './assembly-table-auto-open-v1';
import { AssemblyFullscreen, FROZEN_REFUSAL, restoreScreenFocus } from './assembly-fullscreen';
import { SeamWalk } from './seam-walk';
import { StepTimeField } from './step-time-field';
import { DEFAULT_SEAM_TOLERANCE_MM } from './step-seams/seam-length';
import {
  heldSeamKeys,
  restorableSeamKeys,
  seamWritesInFlight,
} from './step-seams/step-removal-seams';
import {
  linkKeys,
  linkedStepRows,
  mergeStepRemovalRows,
  runStepRemovalChange,
  quietCleanupChange,
  readCardForStepUndo,
  runStepRemovalCleanup,
  cleanupCall,
  runStepRemovalRedoChange,
  runStepRemovalUndoChange,
  savedRemovalStillPresent,
  type StepRemovalSnapshot,
} from './step-removal-change';
import { AssemblySchematic } from './assembly-schematic';
import { SequenceRail } from './sequence-rail';
import {
  ButtonAttachTiles,
  PressActionTiles,
  PressTowardTiles,
  SeamKindTiles,
  StepHeaderIcon,
  TopstitchEdgeSelect,
  TopstitchRowTiles,
  WorkVariantTiles,
} from './step-icon-tiles';
import { UnitNameField, unitNameProducerIndex } from './unit-block';
import { OperationMediaStrip } from './operation-media-strip';
import { type SchematicMode, useSchematicPrefs } from './use-schematic-prefs';
import { stripKeysOf, stripKeysOfCard } from './cut-strips/strip-pieces';
import { StripTileFace } from './cut-strips/strip-tile';
import { cutStripNorm } from './cut-strips/norm';
import { stepBindingNorm } from './cut-strips/step-norm';
import type { CutStrip } from './cut-strip-editor/use-cut-strip';
import {
  bindingBomLines,
  bindingLineSub,
  bindingStripsOfStep,
  freshBindingStrip,
  isBindingLine,
  isBindingOperation,
  teardownBindingStrips,
} from './binding-step';
import { useBindingStripTeardown } from './use-binding-strip-teardown';
import { useTopstitchLineTeardown } from './use-topstitch-line-teardown';
import { stepKindFlip } from './step-kind-flip';
import { useStepSeamUnlink } from './use-step-seam-unlink';
import { isTopstitchThreadLine, type TopstitchLine } from './topstitch-lines';
import { PieceAddChip, PieceRef, useFormAssemblyPieces, useFormPieces } from './piece-picker';
import { PieceSilhouette, PieceTile, SILHOUETTE_INK } from './piece-silhouette';
import { operationWriteOrder, type TechCardFormData } from './schema';
import { posesOf, rowsOf, useSeamsStore } from './assembly-seams/seams-store';
import type {
  SeamWrites,
  StrictSeamAcceptResult,
  StrictSeamUpsertResult,
} from './assembly-seams/use-seam-decisions';
import { foldRowsOf, useFoldsStore } from './assembly-folds/folds-store';
import {
  PatternImportDxfPhaseEAssemblyOrderEntryMountV1,
  createPatternImportDxfPhaseESavedGarmentMeshProductionOwnerV1,
} from './pattern-import/phase-e-workbench/assembly-order-entry';
import { SavedClothPhysicalControlsV1 } from 'components/cloth-simulation-spike/saved-cloth-physical-controls-v1';
import { createPatternImportDxfProductCompositeSidecarProductionTransactionV4 } from './pattern-import/phase-e-workbench-v2/composite-sidecar-production-transaction-v4';
import { createPatternImportDxfPhaseESavedAssemblySnapshotProductionRpcV1 } from './pattern-import/phase-e-workbench-v2/saved-assembly-snapshot-production-rpc-v1';
import { createPatternImportDxfPhaseEZeroConnectProductionDurableBridgeV1 } from './pattern-import/phase-e-workbench-v2/zero-connect-durable-composite-v4';
import {
  capturePatternImportDxfPhaseEZeroConnectDurableRetryV1,
  executePatternImportDxfPhaseEZeroConnectDurableRetryV1,
  isPatternImportDxfPhaseEZeroConnectDurableRetryableV1,
  retryPatternImportDxfPhaseEZeroConnectDurableRetryV1,
  startPatternImportDxfPhaseEZeroConnectDurableRetryV1,
  type PatternImportDxfPhaseEZeroConnectDurableRetryStateV1,
} from './pattern-import/phase-e-workbench-v2/zero-connect-durable-retry-v1';
import {
  readPatternImportDxfProductExactNSeamProductionSessionV2,
  subscribePatternImportDxfProductExactNSeamProductionSessionV2,
} from './pattern-import/phase-e-workbench-v2/exact-n-seam-production-session-v2';
import {
  capturePatternImportDxfPhaseECadSemanticPendingUpgradeV1,
  planPatternImportDxfPhaseECadSemanticOperationUpgradeV1,
  type PatternImportDxfPhaseECadSemanticPendingUpgradeV1,
} from './pattern-import/phase-e-workbench-v2/cad-command-semantic-operation-upgrade-v1';
import {
  readPatternImportDxfPhaseECadSemanticReimportSessionV1,
  subscribePatternImportDxfPhaseECadSemanticReimportSessionV1,
} from './pattern-import/phase-e-workbench-v2/cad-command-semantic-reimport-session-owner-v1';
import {
  preparePatternImportDxfPhaseECadCommandAuthoringHandoffV1,
  revisionOfPatternImportDxfPhaseECadCommandAuthoringOperationV1,
  type PatternImportDxfPhaseECadCommandAuthoringHandoffOwnerV1,
} from './pattern-import/phase-e-workbench-v2/cad-command-draft-authoring-handoff-v1';
import {
  PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_AUTHORING_HANDOFF_V1,
  type PatternImportDxfPhaseEZeroConnectAuthoringHandoffOwnerV1,
} from './pattern-import/phase-e-workbench-v2/cad-table-zero-connect-authoring-handoff-v1';
import {
  executePatternImportDxfPhaseECadTableCrossScopeAuthoringHandoffV1,
  type PatternImportDxfPhaseECadTableCrossScopeAuthoringHandoffOwnerV1,
} from './pattern-import/phase-e-workbench-v2/cad-table-cross-scope-authoring-handoff-v1';
import {
  preparePatternImportDxfPhaseECadTablePressDraftRowV1,
  type PatternImportDxfPhaseECadTablePressAuthoringOwnerV1,
} from './pattern-import/phase-e-workbench-v2/cad-table-press-authoring-v1';
import { preparePatternImportDxfPhaseEZeroConnectCardOperationRowV1 } from './pattern-import/phase-e-workbench-v2/cad-table-zero-connect-row-adapter-v1';
import { buildPatternImportDxfPhaseECadTableZeroConnectIdentityPlanV1 } from './pattern-import/phase-e-workbench-v2/cad-table-zero-connect-session-v1';
import {
  PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_EXISTING_OPERATION_ATTACH_CLAIMS_V1,
  capturePatternImportDxfPhaseEZeroConnectExistingOperationPendingV1,
  executePatternImportDxfPhaseEZeroConnectExistingOperationAttachOnceV1,
  readPatternImportDxfPhaseEZeroConnectExistingOperationAttachOnceV1,
  revalidatePatternImportDxfPhaseEZeroConnectExistingOperationPendingV1,
  verifyPatternImportDxfPhaseEZeroConnectExistingOperationReadbackV1,
  type PatternImportDxfPhaseEZeroConnectExistingOperationAttachBlockerV1,
  type PatternImportDxfPhaseEZeroConnectExistingOperationOwnerResultV1,
  type PatternImportDxfPhaseEZeroConnectExistingOperationOwnerV1,
  type PatternImportDxfPhaseEZeroConnectExistingOperationPendingV1,
} from './pattern-import/phase-e-workbench-v2/cad-table-zero-connect-existing-operation-attach-v1';
import {
  readPatternImportDxfPhaseECardSessionV1,
  subscribePatternImportDxfPhaseECardSessionV1,
} from './pattern-import/phase-e-workbench-card-session-v1';
import type { PatternImportDxfPhaseELinkedN1ProfileChoiceV1 } from './pattern-import/phase-e-workbench-v2/cad-table-existing-linked-n1-finalize-v1';
import { readPatternImportDxfPhaseEZeroConnectCurrentSavedReplayV1 } from './pattern-import/phase-e-workbench-v2/cad-table-zero-connect-phase-e-authority-v1';
import type { SavedFullAssemblyDiagnosticProfileV1 } from './pattern-import/phase-e-workbench-v2/saved-full-assembly-diagnostic-profile-v1';
import {
  PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_EXISTING_LINKED_N1_REBIND_CLAIMS_V1,
  canReleasePatternImportDxfPhaseEZeroConnectExistingLinkedN1V1,
  capturePatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1,
  executePatternImportDxfPhaseEZeroConnectExistingLinkedN1WriteOnceV1,
  preparePatternImportDxfPhaseEZeroConnectExistingLinkedN1RebindV1,
  readPatternImportDxfPhaseEZeroConnectExistingLinkedN1WriteOnceV1,
  revalidatePatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1,
  resolvePatternImportDxfPhaseELinkedN1MetadataResumeDirectionV1,
  verifyPatternImportDxfPhaseEZeroConnectExistingLinkedN1ReadbackV1,
  type PatternImportDxfPhaseEZeroConnectExistingLinkedN1BlockerV1,
  type PatternImportDxfPhaseEZeroConnectExistingLinkedN1OwnerResultV1,
  type PatternImportDxfPhaseEZeroConnectExistingLinkedN1OwnerV1,
  type PatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1,
} from './pattern-import/phase-e-workbench-v2/cad-table-zero-connect-existing-linked-operation-rebind-v1';
import {
  PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_POST_SAVE_OWNER_CLAIMS_V1,
  PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_POST_SAVE_OWNER_V1,
  activatePatternImportDxfPhaseEZeroConnectPostSaveLifecycleV1,
  createPatternImportDxfPhaseEZeroConnectPendingHandoffV1,
  deactivatePatternImportDxfPhaseEZeroConnectPostSaveLifecycleV1,
  markPatternImportDxfPhaseEZeroConnectPendingSeamAttachedV1,
  patternImportDxfPhaseEZeroConnectPendingForOperationV1,
  planPatternImportDxfPhaseEZeroConnectOperationSeamAttachV1,
  refreshPatternImportDxfPhaseEZeroConnectSeamLinkAuthorityV1,
  resolvePatternImportDxfPhaseEZeroConnectCurrentPostSaveAttemptV1,
  type PatternImportDxfPhaseEZeroConnectPendingHandoffV1,
  type PatternImportDxfPhaseEZeroConnectPostSaveLifecycleOwnerV1,
  type PatternImportDxfPhaseEZeroConnectPostSaveOwnerBlockerV1,
  type PatternImportDxfPhaseEZeroConnectPostSaveOwnerResultV1,
  type PatternImportDxfPhaseEZeroConnectPostSaveOwnerV1,
} from './pattern-import/phase-e-workbench-v2/cad-table-zero-connect-post-save-owner-v1';
import {
  executePatternImportDxfPhaseEZeroConnectStrictSeamWriteOnceV1,
  preparePatternImportDxfPhaseEZeroConnectPostSaveSeamLinkV1,
  preparePatternImportDxfPhaseEZeroConnectStoredSeamV1,
} from './pattern-import/phase-e-workbench-v2/cad-table-zero-connect-post-save-seam-link-v1';
import {
  matchesPatternImportDxfPhaseEZeroConnectFreshSavedOperationInputsV1,
  resolvePatternImportDxfPhaseEZeroConnectFreshSavedOperationBindingV1,
} from './pattern-import/phase-e-workbench-v2/zero-connect-fresh-saved-operation-binding-v1';
import {
  activatePatternImportDxfPhaseEZeroConnectSecondSaveCompletionV1,
  blocksPatternImportDxfPhaseEZeroConnectNextConnectionV1,
  deactivatePatternImportDxfPhaseEZeroConnectSecondSaveCompletionV1,
  type PatternImportDxfPhaseEZeroConnectSecondSaveCompletionOwnerV1,
} from './pattern-import/phase-e-workbench-v2/zero-connect-second-save-completion-v1';
import { PatternImportDxfPhaseECadTableZeroOperationProductionMountV1 } from './pattern-import/phase-e-workbench-v2/cad-table-zero-operation-production-mount-v1';
import type { CadWorkbenchPhysicalHostV1 } from './pattern-import/phase-e-workbench-v2/cad-workbench-physical-host-v1';
import { useSavedClothPhysicalHostV1 } from './pattern-import/phase-e-workbench-v2/use-saved-cloth-physical-host-v1';
import { projectPatternImportDxfPhaseECadTableCurrentOperationV1 } from './pattern-import/phase-e-workbench-v2/cad-table-current-operation-projection-v1';
import {
  PATTERN_IMPORT_DXF_PHASE_E_CAD_OPERATION_NAVIGATION_V1,
  type PatternImportDxfPhaseECadOperationNavigationV1,
} from './pattern-import/phase-e-workbench-v2/cad-operation-navigation-v1';
import { resolvePatternImportDxfPhaseECadWorkbenchOperationEditorOwnershipV1 } from './pattern-import/phase-e-workbench-v2/cad-workbench-operation-editor-ownership-v1';
import { resolvePatternImportDxfPhaseECadWorkbenchThreadCatalogV1 } from './pattern-import/phase-e-workbench-v2/cad-workbench-bom-visual-authority-v1';
import {
  parsePatternImportDxfPhaseECadWorkbenchStitchEditorFieldV1,
  resolvePatternImportDxfPhaseECadWorkbenchStitchEditorHandoffV1,
  type PatternImportDxfPhaseECadWorkbenchStitchEditorContextV1,
  type PatternImportDxfPhaseECadWorkbenchStitchEditorFieldV1,
} from './pattern-import/phase-e-workbench-v2/cad-workbench-stitch-editor-handoff-v1';
import {
  derivePatternImportDxfPhaseECadWorkbenchStitchEditCapabilitiesV1,
  planPatternImportDxfPhaseECadWorkbenchStitchRouteIntentV1,
  type PatternImportDxfPhaseECadWorkbenchStitchEditCapabilitiesV1,
} from './pattern-import/phase-e-workbench-v2/cad-workbench-stitch-route-intent-v1';
import { useStepSeams } from './step-seams/step-seams-context';
import { UnitPictureTile } from './step-seams/unit-picture-tile';
import {
  hasMultipleStepPieces,
  easeOf,
  fullyUsedEdges,
  suggestStepPair,
  usedEdgesBeforeStep,
  type FormOpLike,
} from './step-seams/step-seams-model';
import { StepSeamsDoor, StepSeamsRow, type SeamPickerRequest } from './step-seams/step-seams-row';
import { FOLD_STEP_REFUSAL, foldsClosingOn } from './assembly-folds/fold-step';
import { StepFoldsRow } from './assembly-folds/step-folds-row';
import type { PieceShapeMap } from './use-piece-shapes';
import {
  rankOrphanBlocks,
  type OrphanBlockCandidate,
  type OrphanBoardState,
  type OrphanPieceInfo,
} from './orphan-pieces';
import { planOldPieceOps } from './nesting/old-pieces-ops';
import type { PieceGeom, SkeletonStep } from 'lib/assembly-skeleton/types';
import {
  clearReview,
  ghostCandidates,
  nextMarkedOperation,
  removeGhostFromStep,
  replaceGhost,
  reviewAfterEdit,
  unaliasedPieceKeys,
  unplacedPieceKeys,
  type CardOperation,
} from 'lib/dxf-reconcile';
import { opPieceRefs } from 'lib/dxf-reconcile/defaults';
import { useTechCardAutosave } from './design/autosave-contract';
import { useWorkshopSettings } from 'components/managers/workshop/useWorkshopSettings';
import {
  techCardKeys,
  useTechCard,
} from 'components/managers/tech-cards/components/useTechCardQuery';
import {
  clearStepLinksOwed,
  clearStepRemovalOwed,
  hasStepRemovalOwed,
  markStepRemovalOwed,
  owedStepRemovals,
  type OwedStepRemoval,
} from './card-owed';

/** Стабильная пустая карта: `new Map()` в пропе рождал бы новую ссылку на каждый рендер. */
const EMPTY_MEDIA_URLS: Map<number, string> = new Map();

const SEAM_WRITE_SETTLE_TIMEOUT_MS = 20_000;
/** Pauses before a failed step-removal cleanup runs again on its own (U1 #5). */
const REMOVAL_RETRY_MS = [5_000, 15_000, 45_000, 120_000];

/** A destructive removal waits for earlier seam writes, then continues even if one never returns. */
function waitForSeamWritesToSettle(): Promise<boolean> {
  return waitForIdle({
    busy: () => seamWritesInFlight(useSeamsStore.getState()),
    subscribe: (notify) => useSeamsStore.subscribe(notify),
    timeoutMs: SEAM_WRITE_SETTLE_TIMEOUT_MS,
  });
}

const STEP_WRITE_SOURCE = Symbol('step-write-source');
type TransactionGatedSeamWrites = SeamWrites & { [STEP_WRITE_SOURCE]: SeamWrites };
// Keep the full 72 px silhouette. Reserve a column beside it for removal.
const WITH_BOX = { w: 72, h: 72 };
const WITH_CLOSE = cn(
  'absolute top-px right-px z-10 size-7 bg-bgColor p-0 [@media(pointer:coarse)]:size-8',
  TILE_QUIET,
);

type ReviewPatternRow = {
  lineKey?: string;
  url?: string;
  filename?: string;
  name?: string;
  bomLineKey?: string;
  fabricPurpose?: string;
  history?: Array<{ url?: string }>;
};

type ReuploadBaseline = {
  patterns: ReviewPatternRow[];
  aliases: PieceAliasRow[];
  pieceKeys: Set<string>;
};

const copyPatternRows = (rows: readonly ReviewPatternRow[]): ReviewPatternRow[] =>
  rows.map((row) => ({ ...row, history: row.history?.map((rev) => ({ ...rev })) }));

const copyAliases = (rows: readonly PieceAliasRow[]): PieceAliasRow[] =>
  rows.map((row) => ({ ...row }));

/**
 * После сохранения активный URL уже новый, а старый лист лежит в read-only history. History —
 * только вытесненные файлы, новейший первым (активный сервер в неё не кладёт, enrich.go), так что
 * только что заменённый — первая запись с URL не активного; до сохранения кэш карточки ещё несёт
 * прежний активный URL, и он точнее.
 */
function previousPatternRows(
  current: readonly ReviewPatternRow[],
  saved: readonly ReviewPatternRow[],
): ReviewPatternRow[] {
  const byKey = new Map(saved.map((row) => [(row.lineKey ?? '').trim(), row]));
  return current.map((row, index) => {
    const stored = byKey.get((row.lineKey ?? '').trim()) ?? saved[index];
    if (!stored) return { ...row };
    const activeBeforeSave = stored.url && stored.url !== row.url ? stored.url : '';
    const replaced = stored.history?.find((rev) => !!rev.url && rev.url !== stored.url)?.url;
    const previousUrl = activeBeforeSave || replaced || '';
    return previousUrl
      ? { ...row, url: previousUrl, filename: stored.filename }
      : { ...row, url: '' };
  });
}

function reviewDxfPack(
  rows: readonly ReviewPatternRow[],
  scopes: ReturnType<typeof rollGoodsScopes>,
): ScopedDxfFile[] {
  const sheets = bindingScopes(scopes, rows);
  return rows
    .filter((row): row is ReviewPatternRow & { url: string } => !!row.url && isDxfUrl(row.url))
    .map((row) => ({
      scopeKey: scopeKeyOfBinding(row.fabricPurpose, row.bomLineKey, sheets),
      name: (row.name ?? '').trim() || (row.filename ?? '').trim() || 'pattern.dxf',
      url: row.url,
    }));
}

const NONE_OP_TYPE = 'TECH_CARD_OPERATION_TYPE_UNKNOWN';
const NONE_ZONE = 'TECH_CARD_GARMENT_ZONE_UNKNOWN';
const NONE_SEAM_CLASS = 'TECH_CARD_SEAM_CLASS_UNKNOWN';
const NONE_ATTACHMENT = 'TECH_CARD_ATTACHMENT_KIND_UNKNOWN';
const NONE_TOPSTITCH = 'TECH_CARD_TOPSTITCH_MODE_UNKNOWN';
// The unset member of each equipment vocabulary. In this feature UNSET NEVER MEANS ZERO — it means
// «inherit», and the placeholder beside the control says what would be inherited and from where.
const NONE_MACHINE = 'TECH_CARD_MACHINE_TYPE_UNKNOWN';
const NONE_PRESS_EQUIPMENT = 'TECH_CARD_PRESS_EQUIPMENT_UNKNOWN';
const NONE_NEEDLE = 'TECH_CARD_NEEDLE_TYPE_UNKNOWN';
const NONE_TENSION = 'TECH_CARD_THREAD_TENSION_UNKNOWN';
const NONE_PRESS_CLOTH = 'TECH_CARD_PRESS_CLOTH_UNKNOWN';

// ВИДЫ ОПЕРАЦИЙ (0324): незаданный член пятнадцати новых словарей. UNSET ЗДЕСЬ — «НЕ УКАЗАНО», И
// ЭТО НЕ «НЕТ»: явное «нет» у семи из них есть отдельным ответом (`NONE` — «без закрепки», «нет
// носителя», «отверстие не готовят»), и стереть его в UNKNOWN значило бы стереть инструкцию.
// Наследования у этих полей нет ни от профиля, ни от карточки — пусто здесь означает ровно
// «никто не сказал».
const NONE_SEAM_SECURING = 'TECH_CARD_SEAM_SECURING_UNKNOWN';
const NONE_BINDING_STYLE = 'TECH_CARD_BINDING_STYLE_UNKNOWN';
const NONE_LABEL_ATTACH = 'TECH_CARD_LABEL_ATTACH_STITCH_UNKNOWN';
const NONE_ATTACH_METHOD = 'TECH_CARD_HARDWARE_ATTACH_METHOD_UNKNOWN';
const NONE_HOLE_PREP = 'TECH_CARD_HOLE_PREP_UNKNOWN';
const NONE_REINFORCEMENT = 'TECH_CARD_REINFORCEMENT_UNKNOWN';
const NONE_PRINT_METHOD = 'TECH_CARD_PRINT_METHOD_UNKNOWN';
const NONE_PEEL_MODE = 'TECH_CARD_PEEL_MODE_UNKNOWN';
const NONE_TRIM_ACTION = 'TECH_CARD_TRIM_ACTION_UNKNOWN';
const NONE_CLEANING_KIND = 'TECH_CARD_CLEANING_KIND_UNKNOWN';
const NONE_COVERAGE_MODE = 'TECH_CARD_INSPECT_COVERAGE_UNKNOWN';
const NONE_WET_PROCESS = 'TECH_CARD_WET_PROCESS_KIND_UNKNOWN';
const NONE_BUTTONHOLE_STYLE = 'TECH_CARD_BUTTONHOLE_STYLE_UNKNOWN';
const NONE_BUTTONHOLE_ORIENTATION = 'TECH_CARD_BUTTONHOLE_ORIENTATION_UNKNOWN';
const NONE_ATTACH_PATTERN = 'TECH_CARD_BUTTON_ATTACH_PATTERN_UNKNOWN';
const NONE_ZIPPER_APPLICATION = 'TECH_CARD_ZIPPER_APPLICATION_UNKNOWN';
// ВТО (0325). `UNKNOWN` у под-глагола — законный ответ на ЛЮБОМ ВТО-шаге, а не недозаполненность:
// строка PRESS, записанная до этой волны, его и несёт.
const NONE_PRESS_ACTION = 'TECH_CARD_PRESS_ACTION_UNKNOWN';
const NONE_PRESS_TOWARD = 'TECH_CARD_PRESS_TOWARD_UNKNOWN';
const PRESS_TO_ONE_SIDE = 'TECH_CARD_PRESS_ACTION_TO_ONE_SIDE';

// The machine types that make a WELD rather than a stitch — the same pair isWeldMachineType names,
// split apart here because only one of them blows hot air: an ultrasonic horn heats the material
// itself and has no air temperature to state.
const SEAM_TAPING = 'TECH_CARD_MACHINE_TYPE_SEAM_TAPING';
// Цикловые автоматы: у петли, пуговицы и закрепки есть отверстие, усилитель и программа цикла — но
// нет «способа крепления» и нет стропы. Тот же список, что в маппере записи.
const CYCLE_MACHINES = [
  'TECH_CARD_MACHINE_TYPE_BUTTONHOLE',
  'TECH_CARD_MACHINE_TYPE_BUTTON_ATTACH',
  'TECH_CARD_MACHINE_TYPE_BARTACK',
];
const BUTTONHOLE_MACHINE = 'TECH_CARD_MACHINE_TYPE_BUTTONHOLE';
const BARTACK_MACHINE = 'TECH_CARD_MACHINE_TYPE_BARTACK';
const BUTTON_ATTACH_MACHINE = 'TECH_CARD_MACHINE_TYPE_BUTTON_ATTACH';
const ZIPPER_MACHINE = 'TECH_CARD_MACHINE_TYPE_ZIPPER_SETTING';
const BINDING_MACHINE = 'TECH_CARD_MACHINE_TYPE_BINDING_TAPING';
// КЛАСС ШВА «ОКАНТОВОЧНЫЙ» — ВЕДУЩЕЕ ПОЛЕ ОКАНТОВКИ (0328). Окантовочная машинка говорит «это
// окантовка» во второй раз и обязательным спутником не является: кант притачивают и на
// прямострочке, и до F22 такая окантовка своё исполнение назвать не могла.
const BOUND_SEAM_CLASS = 'TECH_CARD_SEAM_CLASS_BS_BOUND';
const LASER_ENGRAVE = 'TECH_CARD_PRINT_METHOD_LASER_ENGRAVE';
const THREADED_HARDWARE = 'TECH_CARD_HARDWARE_ATTACH_METHOD_THREADED';

// ТРИ ДИСЦИПЛИНЫ ПУСТОТЫ — ТРИ СПИСКА ИМЁН, а не один: у enum'а пусто это токен `*_UNKNOWN`, у
// целого — 0, у децимала — пустая строка (на проводе `inputToDecimal('')` вернёт undefined, ключ
// выпадет, колонка останется NULL). Очистка скрытого ходит по ним типизированно, чтобы поле,
// переехавшее из одной дисциплины в другую, роняло сборку здесь, а не записывало '' в int.
type StepEnumField =
  | 'machineType'
  | 'needleType'
  | 'threadTension'
  | 'pressEquipment'
  | 'pressCloth'
  | 'topstitchMode'
  | 'seamClass'
  | 'attachmentKind'
  | 'seamSecuring'
  | 'bindingStyle'
  | 'labelAttachStitch'
  | 'attachMethod'
  | 'holePrep'
  | 'reinforcement'
  | 'printMethod'
  | 'peelMode'
  | 'trimAction'
  | 'cleaningKind'
  | 'coverageMode'
  | 'wetProcessKind'
  | 'buttonholeStyle'
  | 'buttonholeOrientation'
  | 'attachPattern'
  | 'zipperApplication'
  | 'pressAction'
  | 'pressToward';
type StepTextField =
  | 'machineProfileKey'
  | 'threadTensionNote'
  | 'stitchWidthMm'
  | 'pressProfileKey'
  | 'pressPressureNCm2'
  | 'topstitchWidthMm'
  | 'attachmentSizeMm'
  | 'stitchesPerCm'
  | 'seamAllowanceMm'
  | 'needleGaugeMm'
  | 'rowSpacingMm'
  | 'fullnessRatio'
  | 'pitchMm'
  | 'foldbackMm'
  | 'feedSpeedMMin'
  | 'residualAllowanceMm'
  | 'residualTailMaxMm'
  | 'cutLengthMm'
  | 'bartackLengthMm';
type StepIntField =
  | 'threadCount'
  | 'needleSizeNm'
  | 'pressTemperatureC'
  | 'pressDwellSec'
  | 'topstitchRows'
  | 'needleCount'
  | 'placementCount'
  | 'cycleStitchCount'
  | 'secondPressSec'
  | 'airTemperatureC';

// СОСТОЯНИЕ ОДНОГО ПОЛЯ ШАГА: показан ли его контрол и заполнено ли значение. Из одного списка
// таких состояний выводятся ОБА потребителя — пилюля «сколько названо» и полоса остатков, — потому
// что два списка полей разъехались бы молча ровно на новом поле следующей волны.
//
// `kind` — входит ли поле в ЗОНУ СВОЙСТВ ВИДА (её пилюля). НЕ ПИШЕТСЯ РУКОЙ: членство выводится
// из `KIND_PROPERTY_FIELDS` — того же списка, которым `CORE_STEP_FIELDS` решает, раскрывать ли
// створку. Полсотни рукописных флажков были бы полусотней мест, где он молча разойдётся со
// списком. Оборудование и шесть дискриминаторов глагола в пилюлю не входят — они стоят в других
// местах экрана, — но остатками бывают ровно так же, поэтому в таблице они есть.
type StepFieldState = {
  label: string;
  shown: boolean;
  filled: boolean;
  text: string;
  kind: boolean;
} & (
  | { discipline: 'enum'; field: StepEnumField; none: string }
  | { discipline: 'text'; field: StepTextField }
  | { discipline: 'int'; field: StepIntField }
  | { discipline: 'bool'; field: 'pressSteam' }
);

// ПОДПИСЬ ПЕРЕДАЁТСЯ ФУНКЦИЕЙ, А НЕ ГОТОВЫМ ТЕКСТОМ, и это не экономия символов. Готовым текстом
// значение и его словарь были бы ДВУМЯ независимыми аргументами — то есть строку `needleType`
// можно было бы подписать словарём натяжения нити, и ничто бы не возразило. Здесь словарь
// применяется К ТОМУ ЖЕ значению внутри, и такая пара невыразима.
const enumState = (
  field: StepEnumField,
  label: string,
  value: string,
  none: string,
  labelOf: (v: string) => string,
  shown: boolean,
): StepFieldState => ({
  discipline: 'enum',
  field,
  none,
  label,
  shown,
  kind: KIND_PROPERTY_FIELDS.includes(field),
  filled: !!value && value !== none,
  // Токен новее этого бандла подписи не имеет — тогда показывается он сам. Пустая строка вместо
  // значения читалась бы как «поле пустое», то есть как ровно обратное тому, что происходит.
  text: labelOf(value) || value,
});
const textState = (
  field: StepTextField,
  label: string,
  value: string,
  shown: boolean,
): StepFieldState => ({
  discipline: 'text',
  field,
  label,
  shown,
  kind: KIND_PROPERTY_FIELDS.includes(field),
  filled: value.trim() !== '',
  text: value.trim(),
});
const intState = (
  field: StepIntField,
  label: string,
  value: number,
  shown: boolean,
): StepFieldState => ({
  discipline: 'int',
  field,
  label,
  shown,
  kind: KIND_PROPERTY_FIELDS.includes(field),
  filled: value > 0,
  text: String(value),
});
// Ключ профиля — ULID, и целиком он не читается ничем. Показывается тем же хвостом, каким его
// показывает пикер профиля, когда профиль не найден: человек сверяет строку с пикером глазами.
const keyState = (
  field: StepTextField,
  label: string,
  value: string,
  shown: boolean,
): StepFieldState => ({
  discipline: 'text',
  field,
  label,
  shown,
  kind: KIND_PROPERTY_FIELDS.includes(field),
  filled: value.trim() !== '',
  text: value.trim() ? `#${value.trim().slice(-6)}` : '',
});
// Пар — ТРЁХЗНАЧНЫЙ: `false` это ответ «прижать сухим», а не пустота. Поэтому и заполненность
// у него своя, и текст называет обе стороны словами.
const steamState = (value: boolean | undefined, shown: boolean): StepFieldState => ({
  discipline: 'bool',
  field: 'pressSteam',
  label: 'steam',
  shown,
  kind: KIND_PROPERTY_FIELDS.includes('pressSteam'),
  filled: value !== undefined,
  text: value ? 'with steam' : 'no steam — press dry',
});
// ДВЕ ПРИВАТНЫЕ КАРТЫ ПЕТЛИ читаются так же, как остальные пятнадцать словарей — с фолбэком на
// сам токен: подпись есть у всех, кроме члена НОВЕЕ этого бандла, и он обязан назваться собой.
const itemLabel =
  (labels: Record<string, string>) =>
  (value: string): string =>
    labels[value] || value;

// Подпись режима отстрочки берётся у ТОГО ЖЕ списка, что рисует селект: словарь тотален над
// контрактом, и режим новее бандла обязан назваться токеном, а не пустотой.
const topstitchModeText = (mode: string): string =>
  topstitchModeOptionsFor(mode).find((o) => o.value === mode)?.label ?? mode;

// Подпись класса шва — у ТОГО ЖЕ списка, что рисует селект «seam class»; класс новее бандла
// называется собственным токеном, а не пустотой.
const seamClassText = (v: string): string =>
  seamClassOptions.find((o) => o.value === v)?.label ?? v;

// FA1 / FA5 — ЕДИНСТВЕННЫЕ ДВЕ ПОДПИСИ, ЖИВУЩИЕ ЗДЕСЬ, А НЕ В ОБЩЕМ СЛОВАРЕ, и причина в форме
// слова: на листе форма и направление петли печатаются ОДНОЙ вещью («horizontal round-end
// buttonhole»), поэтому там они заведены прилагательными и приватны. Селекту нужен самостоятельный
// пункт с существительным, иначе список читается «straight / eyelet / round-end» без ответа на
// вопрос «чего». Тотальный `Record` — тот же диффчек контракта, что у остальных карт.
const BUTTONHOLE_STYLE_ITEMS: Record<common_TechCardButtonholeStyle, string> = {
  TECH_CARD_BUTTONHOLE_STYLE_UNKNOWN: '',
  TECH_CARD_BUTTONHOLE_STYLE_STRAIGHT: 'straight buttonhole',
  TECH_CARD_BUTTONHOLE_STYLE_EYELET: 'eyelet buttonhole',
  TECH_CARD_BUTTONHOLE_STYLE_ROUND_END: 'round-end buttonhole',
  TECH_CARD_BUTTONHOLE_STYLE_OTHER: 'other shape (see note)',
};
const BUTTONHOLE_ORIENTATION_ITEMS: Record<common_TechCardButtonholeOrientation, string> = {
  TECH_CARD_BUTTONHOLE_ORIENTATION_UNKNOWN: '',
  TECH_CARD_BUTTONHOLE_ORIENTATION_HORIZONTAL: 'horizontal',
  TECH_CARD_BUTTONHOLE_ORIENTATION_VERTICAL: 'vertical',
  TECH_CARD_BUTTONHOLE_ORIENTATION_ANGLED: 'angled',
};

// WHICH OF THE TWO EQUIPMENT BLOCKS A STEP OWNS. One step type answers «machine», three answer
// «ВТО», the rest own neither — and the server refuses a field from the wrong block BY NAME, so
// these two predicates decide what is rendered, what is cleared and what is counted as an override.
// They live in equipment-options because CARD DEFAULTS counts profile references through the same
// question, and a second copy of «which types are ВТО» would go stale on the day a fourth is added.
const isMachineType = isMachineStepType;
const isPressType = isPressStepType;

// The fields of the core grid — the ones that are on screen whatever the fold is doing. Everything
// else lives inside «differs from standard», which has to open itself when one of those fails.
export const CORE_STEP_FIELDS = new Set([
  'operationType',
  // РАБОТА СТОИТ В ЯДРЕ СЕТКИ — пикер работ первый контрол шага. Серверный отказ по имени
  // `work` («такой работы нет», «глагол не совпал», «не та машинка») обязан лечь на него, а не
  // раскрывать створку переопределений, в которой этого контрола нет.
  'work',
  'machineType',
  'pressEquipment',
  'zone',
  'smv',
  'calloutNumber',
  'note',
  'inputKeys',
  'bomLineKeys',
  // Блок «produces» стоит в ядре редактора, а не в фолде переопределений: серверный отказ на
  // этих полях не должен раскрывать фолд, в котором нужного контрола нет.
  'outputUnitKey',
  'outputUnitName',
  // Icon tiles (0436) sit in the core editor, so their refusals must not open the fold either.
  'seamKind',
  'workVariant',
  'buttonHoles',
  // ШЕСТЬ ДИСКРИМИНАТОРОВ ВОЛНЫ 0324 — по одному на глагол, и все шестеро REQUIRED. Они стоят в
  // ядре сетки (STEP_DISCRIMINATORS), значит и здесь: попади любой из них в этот фолд, его
  // серверный или зодовский отказ раскрывал бы аккордеон, в котором контрола нет вовсе.
  'attachMethod',
  'printMethod',
  'trimAction',
  'cleaningKind',
  'coverageMode',
  'wetProcessKind',
  // ЗОНА СВОЙСТВ ВИДА — ТРИДЦАТЬ ОДНО ИМЯ, УЕХАВШЕЕ ИЗ СТВОРКИ НА ВИД. Список берётся ОДИН, из
  // `operation-kinds`, потому что у него два потребителя (это множество и предзаполнение с
  // последнего шага того же вида), и разъехались бы они молча. Ловушка, ради которой это здесь:
  // поле, переехавшее в открытую зону и НЕ попавшее в это множество, заставит серверный отказ
  // РАСКРЫВАТЬ СТВОРКУ, в которой контрола уже нет, — ровно тот дефект, от которого множество и
  // защищает.
  ...KIND_PROPERTY_FIELDS,
]);

// What a step INHERITS, written the way it is shown: «4 (оверлок у окна)», «4 (card)», «not set».
// The value alone is not enough — a technologist reading «4» in grey has to know whether clearing
// the field would keep it (a card default that applies to every step) or change it (a profile that
// applies to this machine), and the source is the whole difference.
const NOT_SET = 'not set';
const inheritedText = (value: string, source: string) => (value ? `${value} (${source})` : NOT_SET);

// The label a picker shows on its «inherit» option, so an enum override states its inherited value
// the same way a text field states it in the placeholder. Radix renders the option list from the
// items array, so the option itself carries the sentence — there is no placeholder to put it in.
function withInheritLabel<T extends { value: string; label: string }>(
  options: T[],
  unset: string,
  inherited: string,
): T[] {
  if (!inherited || inherited === NOT_SET) return options;
  return options.map((o) => (o.value === unset ? { ...o, label: `inherit: ${inherited}` } : o));
}

// Drag payload for the piece tray. A private MIME type so a stray text drop from elsewhere can
// never be mistaken for a piece reference; the plain-text mirror (prefixed) is only a fallback for
// browsers that drop custom types, and every drop is validated against the declared pieces anyway.
const PIECE_DND_TYPE = 'application/x-grbpwr-piece';
const PIECE_DND_PREFIX = 'grbpwr-piece:';

// Keep a Radix select from ballooning when its selected option is long: clip the value span (the
// trigger's first child) with an ellipsis instead of letting the text wrap the control taller/wider.
const selectNoGrow = '[&>span:first-child]:min-w-0 [&>span:first-child]:truncate';

// The BOM sections an operation can CONSUME, in picker order. The rule is «чем соединяют», not
// «что соединяют»: roll goods (fabric / lining / insulation) reach a step through inputKeys —
// they ARE the parts being joined — and packaging never reaches the sewing floor, it rides
// packaging_recipe. Interlining is the deliberate exception on the roll-goods side: fusing is
// consumed AT a fusing step.
//
// The store has NEVER filtered this — tech_card_operation_bom (0200) accepts any BOM line of the
// card, resolveBomRef checks nothing but the key, and the CONSTRUCTION digest already hashes
// bomLineKeys. The old thread+interlining pair was a client-side scope, and it was the only reason
// фурнитура / тесьма / декор / этикетки could not be attached to the step that consumes them.
const OPERATION_LINKABLE_SECTIONS = [
  'TECH_CARD_BOM_SECTION_HARDWARE',
  'TECH_CARD_BOM_SECTION_THREAD',
  'TECH_CARD_BOM_SECTION_INTERLINING',
  'TECH_CARD_BOM_SECTION_TRIM',
  'TECH_CARD_BOM_SECTION_DECORATION',
  'TECH_CARD_BOM_SECTION_LABEL',
];
const LINKABLE_SECTION_INDEX = new Map(OPERATION_LINKABLE_SECTIONS.map((s, i) => [s, i]));

// The lines that SHOULD end up on some step — the picker's set minus labels, which have their own
// warning: a tag or a sticker sits in the same section and is never sewn.
export const OPERATION_EXPECTED_SECTIONS = new Set(
  OPERATION_LINKABLE_SECTIONS.filter((s) => s !== 'TECH_CARD_BOM_SECTION_LABEL'),
);

// A step whose verb names a material it does not link is almost always an omission. Kept to the two
// unambiguous verbs: a button-attach machine consumes a fastener, a fusing step consumes fusible.
// Buttonholing is deliberately absent — it consumes thread, which nearly every step does, so the
// check would fire as noise and stop being read.
//
// TWO MAPS BECAUSE THERE ARE TWO AXES NOW (0306). «Fusing» is still a step TYPE; «button attach» is
// a MACHINE, and its token left the type enum entirely — keyed on the type this whole check went
// silently dead, which a `Record<string, …>` cannot notice. `Partial<Record<Enum, …>>` is the shape
// that can: a key outside the contract stops the build, an absent key is a legitimate «no opinion».
type ExpectedMaterial = { section: string; what: string };
const OPERATION_TYPE_EXPECTS: Partial<Record<common_TechCardOperationType, ExpectedMaterial>> = {
  TECH_CARD_OPERATION_TYPE_FUSING: {
    section: 'TECH_CARD_BOM_SECTION_INTERLINING',
    what: 'fusing',
  },
};
const LABEL_SECTION = 'TECH_CARD_BOM_SECTION_LABEL';
const MACHINE_TYPE_EXPECTS: Partial<Record<common_TechCardMachineType, ExpectedMaterial>> = {
  TECH_CARD_MACHINE_TYPE_BUTTON_ATTACH: {
    section: 'TECH_CARD_BOM_SECTION_HARDWARE',
    what: 'hardware',
  },
};

// Short captions for the grouped picker. techCardBomSectionOptions carries the long disambiguating
// form («hardware (пуговицы / молнии / кнопки)») — right for a select, far too wide for a caption
// sitting above a row of chips.
const LINKABLE_SECTION_LABEL: Record<string, string> = {
  TECH_CARD_BOM_SECTION_HARDWARE: 'hardware',
  TECH_CARD_BOM_SECTION_THREAD: 'thread',
  TECH_CARD_BOM_SECTION_INTERLINING: 'fusing',
  TECH_CARD_BOM_SECTION_TRIM: 'trim / elastic',
  TECH_CARD_BOM_SECTION_DECORATION: 'decoration',
  TECH_CARD_BOM_SECTION_LABEL: 'labels',
};

// A new step starts EMPTY on every override. Nothing is pre-filled from a preset any more: the
// moment a default is written into the row, «the technologist chose 4 st/cm» becomes
// indistinguishable from «it defaulted to 4», and the card stops being able to say which steps
// genuinely differ.
export const emptyOperation = {
  historyKey: '',
  operationNumber: 0,
  operationType: NONE_OP_TYPE,
  // РАБОТА (0330) — пустая строка, и это ЗАКОННОЕ состояние, а не заготовка. Новый шаг вида не
  // несёт, пока человек его не назвал; до тех пор шаг живёт по старой деривации (`kindOf`).
  work: '',
  workVariant: '',
  seamKind: '',
  zone: NONE_ZONE,
  calloutNumber: 0, // 0 = no sketch pin linked
  smv: '',
  // A hand-made step is never a draft; only the assembly skeleton writes `true` (rowFromStep).
  draft: false,
  // Nor does it carry a re-upload mark (0422): only a DXF re-upload writes one (lib/dxf-reconcile).
  // «+ to assembly» and every created step start clean.
  review: '',
  // Membership is inferred until the operator explicitly drops this step on a block divider.
  assemblyBlockDetached: false,
  seamClass: NONE_SEAM_CLASS,
  stitchesPerCm: '',
  seamAllowanceMm: '',
  topstitchMode: NONE_TOPSTITCH,
  topstitchWidthMm: '',
  topstitchRows: 0,
  attachmentKind: NONE_ATTACHMENT,
  attachmentSizeMm: '',
  // Both equipment blocks start unset — «inherit», not «zero» (0306). They are listed here rather
  // than left to the zod defaults because this object is spread straight into the field array:
  // a key missing here is a field RHF never registers, and the first render of the control would
  // read `undefined` off a row the schema believes is complete.
  machineType: NONE_MACHINE,
  machineProfileKey: '',
  threadCount: 0,
  needleType: NONE_NEEDLE,
  needleSizeNm: 0,
  threadTension: NONE_TENSION,
  threadTensionNote: '',
  stitchWidthMm: '',
  pressEquipment: NONE_PRESS_EQUIPMENT,
  pressProfileKey: '',
  pressTemperatureC: 0,
  pressDwellSec: 0,
  pressPressureNCm2: '',
  // NOT `false`: three-valued (absent = inherit, false = «press it dry», true = «with steam»), and
  // a default of false would state the instruction «dry» on every step nobody has answered.
  pressSteam: undefined as boolean | undefined,
  pressCloth: NONE_PRESS_CLOTH,
  // ВИДЫ ОПЕРАЦИЙ (0324): ТРИДЦАТЬ ДВА КЛЮЧА, И НИ ОДНОГО НЕЛЬЗЯ ОПУСТИТЬ. Довод — тот же, что у
  // блоков оборудования выше, и он сильнее всего именно здесь: объект расстилается прямо в строку
  // массива полей, и ключ, которого тут нет, RHF НЕ РЕГИСТРИРУЕТ ВОВСЕ. Контрол такого поля читает
  // с формы `undefined`, а круг «загрузил → сохранил» теряет значение молча — увидеть потерю
  // нечем, потому что терять нечего: поля в форме не существовало.
  //
  // Дисциплина пустоты — ровно как в схеме: enum → `*_UNKNOWN`, int32 → `0`, decimal → `''`.
  // Порядок — канон плана (S → PL → H → P → W → T → F → C → Q → WP, затем дельта), тот же, что у
  // схемы, маппера и колонок стора: разъезд порядка между четырьмя списками и есть тот дефект шва,
  // ради которого канон назначен.
  needleCount: 0,
  needleGaugeMm: '',
  seamSecuring: NONE_SEAM_SECURING,
  rowSpacingMm: '',
  fullnessRatio: '',
  placementCount: 0,
  pitchMm: '',
  attachMethod: NONE_ATTACH_METHOD,
  holePrep: NONE_HOLE_PREP,
  reinforcement: NONE_REINFORCEMENT,
  foldbackMm: '',
  cycleStitchCount: 0,
  printMethod: NONE_PRINT_METHOD,
  peelMode: NONE_PEEL_MODE,
  secondPressSec: 0,
  airTemperatureC: 0,
  feedSpeedMMin: '',
  trimAction: NONE_TRIM_ACTION,
  residualAllowanceMm: '',
  residualTailMaxMm: '',
  pressAction: NONE_PRESS_ACTION,
  pressToward: NONE_PRESS_TOWARD,
  cleaningKind: NONE_CLEANING_KIND,
  coverageMode: NONE_COVERAGE_MODE,
  wetProcessKind: NONE_WET_PROCESS,
  buttonholeStyle: NONE_BUTTONHOLE_STYLE,
  cutLengthMm: '',
  buttonholeOrientation: NONE_BUTTONHOLE_ORIENTATION,
  bartackLengthMm: '',
  attachPattern: NONE_ATTACH_PATTERN,
  buttonHoles: 0,
  zipperApplication: NONE_ZIPPER_APPLICATION,
  bindingStyle: NONE_BINDING_STYLE,
  labelAttachStitch: NONE_LABEL_ATTACH,
  note: '',
  inputKeys: [] as string[],
  labelKeys: [] as string[],
  outputUnitKey: '',
  outputUnitName: '',
  bomLineKeys: [] as string[],
  // Снимки шага — по тому же доводу, что и блоки оборудования выше: ключ, отсутствующий здесь,
  // RHF не регистрирует вовсе. Пустой список у НОВОГО шага ничего не теряет, зато делает форму
  // однородной: всякий читатель `operations.N.media` получает массив, а не `undefined`.
  media: [] as OperationFormValue['media'],
};

type OperationFormValue = NonNullable<TechCardFormData['operations']>[number];
type PendingMoveChoice = {
  from: number;
  to: number;
  standalone: boolean;
  stepKey: string;
  options: string[];
  selected: string;
};

function zeroConnectPostSaveRefused(
  blocker: PatternImportDxfPhaseEZeroConnectPostSaveOwnerBlockerV1,
  context: Readonly<{
    historyKey?: string | null;
    operationNumber?: number | null;
    seamKey?: string | null;
  }> = {},
): PatternImportDxfPhaseEZeroConnectPostSaveOwnerResultV1 {
  const pending =
    blocker.code === 'zero-connect-seam-link-operation-pending-save' ||
    blocker.code === 'zero-connect-seam-link-geometry-unavailable';
  return Object.freeze({
    ok: false as const,
    status: pending ? ('pending' as const) : ('blocked' as const),
    historyKey: context.historyKey ?? null,
    operationNumber: context.operationNumber ?? null,
    seamKey: context.seamKey ?? null,
    blocker,
    claims: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_POST_SAVE_OWNER_CLAIMS_V1,
  });
}

function zeroConnectExistingOperationRefused(
  blocker: PatternImportDxfPhaseEZeroConnectExistingOperationAttachBlockerV1,
  pending: PatternImportDxfPhaseEZeroConnectExistingOperationPendingV1 | null = null,
): PatternImportDxfPhaseEZeroConnectExistingOperationOwnerResultV1 {
  return Object.freeze({
    ok: false as const,
    status: 'blocked' as const,
    historyKey: pending?.historyKey ?? null,
    operationNumber: pending?.operationNumber ?? null,
    seamKey: null,
    blocker,
    claims: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_EXISTING_OPERATION_ATTACH_CLAIMS_V1,
  });
}

function zeroConnectExistingLinkedN1Refused(
  blocker: PatternImportDxfPhaseEZeroConnectExistingLinkedN1BlockerV1,
  pending: PatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1 | null = null,
): PatternImportDxfPhaseEZeroConnectExistingLinkedN1OwnerResultV1 {
  return Object.freeze({
    ok: false as const,
    status: 'blocked' as const,
    historyKey: pending?.target.historyKey ?? null,
    operationNumber: pending?.target.operationNumber ?? null,
    seamKey: pending?.target.seamKey ?? null,
    blocker,
    claims: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_EXISTING_LINKED_N1_REBIND_CLAIMS_V1,
  });
}

function ZeroConnectExistingLinkedN1Action({
  pending,
  owner,
}: {
  pending: PatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1;
  owner: PatternImportDxfPhaseEZeroConnectExistingLinkedN1OwnerV1;
}) {
  const [chosenDirection, setDirection] = useState<'same' | 'reversed' | null>(null);
  const resumeDirection = pending.metadataResumeDirection;
  const direction = resumeDirection ?? chosenDirection;
  const [linking, setLinking] = useState(false);
  const [profileKey, setProfileKey] = useState('');
  const [profiles, setProfiles] = useState<readonly SavedFullAssemblyDiagnosticProfileV1[]>([]);
  const [profileLoadFailed, setProfileLoadFailed] = useState(false);
  const [result, setResult] =
    useState<PatternImportDxfPhaseEZeroConnectExistingLinkedN1OwnerResultV1 | null>(null);

  const techCardId = pending.target.techCardId;
  const importSession = useSyncExternalStore(
    useCallback(
      (listener) => subscribePatternImportDxfPhaseECardSessionV1(techCardId, listener),
      [techCardId],
    ),
    useCallback(() => readPatternImportDxfPhaseECardSessionV1(techCardId), [techCardId]),
    () => null,
  );
  const canSaveMetadata =
    pending.target.orderedRowKeys.length === 1 &&
    pending.request.catalog.pieces.length === 2 &&
    (Boolean(resumeDirection) || importSession?.draft.dxfNativeSewingReplay?.replayReady === true);
  useEffect(() => {
    if (!canSaveMetadata) return;
    let current = true;
    void import('./pattern-import/phase-e-workbench-v2/saved-full-assembly-diagnostic-profile-v1')
      .then(({ SAVED_FULL_ASSEMBLY_DIAGNOSTIC_PROFILES_V1 }) => {
        if (current) setProfiles(SAVED_FULL_ASSEMBLY_DIAGNOSTIC_PROFILES_V1);
      })
      .catch(() => {
        if (current) setProfileLoadFailed(true);
      });
    return () => {
      current = false;
    };
  }, [canSaveMetadata]);
  const selectedProfile = profiles.find(({ id, revision }) => `${id}@${revision}` === profileKey);
  const profile: PatternImportDxfPhaseELinkedN1ProfileChoiceV1 | undefined =
    canSaveMetadata && selectedProfile
      ? { id: selectedProfile.id, revision: selectedProfile.revision }
      : undefined;
  const canSubmit =
    !linking &&
    !result?.ok &&
    direction !== null &&
    owner.status === 'available' &&
    (!canSaveMetadata || !!profile);

  const rebind = async () => {
    if (!canSubmit || !direction || owner.status !== 'available') return;
    setLinking(true);
    try {
      setResult(
        resumeDirection
          ? await owner.rebind(pending, direction, profile, 'resume-metadata')
          : await owner.rebind(pending, direction, profile),
      );
    } finally {
      setLinking(false);
    }
  };

  return (
    <div
      className='mb-2 flex flex-wrap items-center gap-1 border border-borderColor bg-bgColor p-1.5'
      data-zero-connect-existing-linked-n1={pending.target.seamKey}
    >
      <Text component='span' size='micro' className='mr-1 font-bold'>
        {resumeDirection ? 'Saved exact connection' : 'Update exact connection'}
      </Text>
      {resumeDirection ? (
        <Text component='span' size='micro'>
          {resumeDirection === 'same' ? 'Same direction' : 'Reversed'}
        </Text>
      ) : (
        (['same', 'reversed'] as const).map((value) => (
          <Button
            key={value}
            type='button'
            size='xs'
            variant='default'
            className={cn(
              'h-7 border px-2 text-micro',
              direction === value
                ? 'border-textColor bg-textColor text-bgColor'
                : 'border-borderColor bg-bgColor text-textColor',
            )}
            aria-pressed={direction === value}
            disabled={linking || Boolean(result)}
            onClick={() => {
              setDirection(value);
              setResult(null);
            }}
          >
            {value === 'same' ? 'Same direction' : 'Reversed'}
          </Button>
        ))
      )}
      {canSaveMetadata ? (
        <Select
          name='n1-diagnostic-profile'
          aria-label='Connection preview material'
          placeholder='Choose diagnostic preview material'
          value={profileKey || undefined}
          items={profiles.map(({ id, revision, label }) => ({
            value: `${id}@${revision}`,
            label,
          }))}
          readOnly={linking || Boolean(result)}
          onValueChange={setProfileKey}
        />
      ) : null}
      <Button
        type='button'
        size='xs'
        variant='main'
        disabled={!canSubmit}
        onClick={() => void rebind()}
      >
        {linking
          ? 'Saving…'
          : result?.ok
            ? 'Saved'
            : result?.seamWriteConfirmed
              ? 'Retry pattern metadata'
              : resumeDirection
                ? 'Save pattern metadata'
                : result
                  ? 'Check saved seam'
                  : canSaveMetadata
                    ? 'Save exact connection'
                    : 'Update seam'}
      </Button>
      {!result?.ok && owner.status === 'available' ? (
        <Button
          type='button'
          size='xs'
          variant='underline'
          className='h-7 px-2 text-micro'
          disabled={linking}
          onClick={() => owner.cancel(pending)}
        >
          {result ? 'Close' : 'Cancel'}
        </Button>
      ) : null}
      <Text component='span' size='micro' variant='label' className='basis-full'>
        {result?.ok
          ? result.durablePatternMetadata
            ? 'Exact connection and pattern metadata saved.'
            : `Seam ${result.seamKey} now uses the selected exact edges.`
          : result?.blocker
            ? result.seamWriteConfirmed
              ? `Seam saved. ${result.blocker.detail}`
              : result.blocker.detail
            : owner.status === 'unavailable'
              ? owner.blocker.detail
              : profileLoadFailed
                ? 'The diagnostic preview material could not be loaded.'
                : resumeDirection
                  ? 'Choose an uncalibrated preview material for the saved seam.'
                  : canSaveMetadata
                    ? 'Choose how the two edges meet and select an uncalibrated preview material.'
                    : 'Choose how the two exact edges meet.'}
      </Text>
    </div>
  );
}

function ZeroConnectExistingOperationAction({
  pending,
  owner,
}: {
  pending: PatternImportDxfPhaseEZeroConnectExistingOperationPendingV1;
  owner: PatternImportDxfPhaseEZeroConnectExistingOperationOwnerV1;
}) {
  const [direction, setDirection] = useState<'same' | 'reversed' | null>(null);
  const [linking, setLinking] = useState(false);
  const [result, setResult] =
    useState<PatternImportDxfPhaseEZeroConnectExistingOperationOwnerResultV1 | null>(null);

  const link = async () => {
    if (linking || result?.ok || !direction || owner.status !== 'available') return;
    setLinking(true);
    try {
      setResult(await owner.link(pending, direction));
    } finally {
      setLinking(false);
    }
  };

  return (
    <div
      className='mb-2 flex flex-wrap items-center gap-1 border border-borderColor bg-bgColor p-1.5'
      data-zero-connect-existing-operation={pending.historyKey}
    >
      <Text component='span' size='micro' className='mr-1 font-bold'>
        Exact connection
      </Text>
      {(['same', 'reversed'] as const).map((value) => (
        <Button
          key={value}
          type='button'
          size='xs'
          variant='default'
          className={cn(
            'h-7 border px-2 text-micro',
            direction === value
              ? 'border-textColor bg-textColor text-bgColor'
              : 'border-borderColor bg-bgColor text-textColor',
          )}
          aria-pressed={direction === value}
          disabled={linking || Boolean(result)}
          onClick={() => {
            setDirection(value);
            setResult(null);
          }}
        >
          {value === 'same' ? 'Same direction' : 'Reversed'}
        </Button>
      ))}
      <Button
        type='button'
        size='xs'
        variant='main'
        className='h-7 border border-textColor bg-textColor px-2 text-micro font-bold text-bgColor disabled:cursor-not-allowed disabled:opacity-40'
        disabled={linking || Boolean(result?.ok) || !direction || owner.status !== 'available'}
        onClick={() => void link()}
      >
        {linking ? 'Linking…' : result?.ok ? 'Linked' : result ? 'Check saved link' : 'Link seam'}
      </Button>
      {!result && owner.status === 'available' ? (
        <Button
          type='button'
          size='xs'
          variant='underline'
          className='h-7 px-2 text-micro'
          disabled={linking}
          onClick={() => owner.cancel(pending)}
        >
          Cancel
        </Button>
      ) : null}
      <Text component='span' size='micro' variant='label' className='basis-full'>
        {result?.ok
          ? `Seam ${result.seamKey} is linked to operation ${result.operationNumber}.`
          : result?.blocker
            ? result.blocker.detail
            : owner.status === 'unavailable'
              ? owner.blocker.detail
              : 'Choose direction. The seam row and operation link are saved atomically.'}
      </Text>
    </div>
  );
}

function ZeroConnectPostSaveAction({
  index,
  pending,
  owner,
  durablePersistence,
  onRetryDurablePersistence,
}: {
  index: number;
  pending: PatternImportDxfPhaseEZeroConnectPendingHandoffV1;
  owner: PatternImportDxfPhaseEZeroConnectPostSaveOwnerV1;
  durablePersistence: PatternImportDxfPhaseEZeroConnectDurableRetryStateV1 | null;
  onRetryDurablePersistence: () => void;
}) {
  const { control } = useFormContext<TechCardFormData>();
  const operationNumber =
    (useWatch({ control, name: `operations.${index}.operationNumber` }) as number | undefined) ?? 0;
  const [direction, setDirection] = useState<'same' | 'reversed' | null>(null);
  const [linking, setLinking] = useState(false);
  const [result, setResult] =
    useState<PatternImportDxfPhaseEZeroConnectPostSaveOwnerResultV1 | null>(null);

  const link = async () => {
    if (linking || !direction || operationNumber <= 0 || owner.status !== 'available') return;
    setLinking(true);
    try {
      setResult(
        await owner.link({
          schemaVersion: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_POST_SAVE_OWNER_V1,
          candidate: pending.candidate,
          catalog: pending.catalog,
          projection: pending.projection,
          authoringAuthority: pending.authoringAuthority,
          authoringAuthorityRefresh: pending.authoringAuthorityRefresh,
          direction,
        }),
      );
    } finally {
      setLinking(false);
    }
  };

  if (pending.status === 'in-memory-final-seam-attached-awaiting-second-save') {
    if (durablePersistence?.status === 'blocked')
      return (
        <div
          className='mb-2 flex flex-wrap items-center gap-1 border border-borderColor bg-bgColor p-1.5'
          data-zero-connect-durable-blocker={durablePersistence.blocker?.code ?? 'unknown'}
        >
          <Text component='span' size='micro' variant='label' className='min-w-0 flex-1'>
            {durablePersistence.blocker?.detail ??
              'The exact connection could not be persisted durably.'}
          </Text>
          {isPatternImportDxfPhaseEZeroConnectDurableRetryableV1(durablePersistence) ? (
            <Button
              size='sm'
              variant='main'
              className='font-bold'
              onClick={onRetryDurablePersistence}
            >
              Retry durable save
            </Button>
          ) : null}
        </div>
      );
    return (
      <Text
        component='p'
        size='micro'
        variant='label'
        className='mb-2'
        data-zero-connect-pending-handoff={pending.historyKey}
      >
        {durablePersistence
          ? `Seam linked · verifying durable exact geometry for operation ${pending.savedOperationNumber}…`
          : `Seam linked · save the card once more to persist it on operation ${pending.savedOperationNumber}.`}
      </Text>
    );
  }

  return (
    <div
      className='mb-2 flex flex-wrap items-center gap-1 border border-borderColor bg-bgColor p-1.5'
      data-zero-connect-pending-handoff={pending.historyKey}
    >
      <Text component='span' size='micro' className='mr-1 font-bold'>
        CAD connection
      </Text>
      {(['same', 'reversed'] as const).map((value) => (
        <Chip
          key={value}
          selected={direction === value}
          pressed={direction === value}
          className='min-h-8 [@media(pointer:coarse)]:min-h-11'
          disabled={linking}
          onClick={() => {
            setDirection(value);
            setResult(null);
          }}
        >
          {value === 'same' ? 'Same direction' : 'Reversed'}
        </Chip>
      ))}
      <Button
        size='sm'
        variant='main'
        className='font-bold disabled:cursor-not-allowed disabled:opacity-40'
        disabled={linking || !direction || operationNumber <= 0 || owner.status !== 'available'}
        onClick={() => void link()}
      >
        {linking ? 'Linking…' : 'Link seam'}
      </Button>
      <Text component='span' size='micro' variant='label' className='basis-full'>
        {result?.blocker
          ? result.blocker.detail
          : owner.status === 'unavailable'
            ? owner.blocker.detail
            : operationNumber <= 0
              ? 'Save this operation first. The table keeps its exact edge evidence in this session.'
              : 'Choose direction, link the echoed seam key, then save the card normally.'}
      </Text>
    </div>
  );
}
// One row of the card's equipment park, as the form holds it (decimals as strings). The step editor
// reads the park to resolve what a blank field would inherit; CARD DEFAULTS owns editing it.
type EquipmentDefaultsForm = NonNullable<TechCardFormData['construction']['equipmentDefaults']>;
type MachineProfileRow = NonNullable<EquipmentDefaultsForm['machines']>[number];
type PressProfileRow = NonNullable<EquipmentDefaultsForm['presses']>[number];

/** A step row exactly as the field array holds it. */
export type OperationRow = typeof emptyOperation;

export function newOperationRow(overrides: Partial<OperationRow> = {}): OperationRow {
  return { ...emptyOperation, historyKey: ulid(), ...overrides };
}

/**
 * THE ONE DEFINITION OF «A FILLED STEP THIS SCREEN WRITES». The create dialog's result and the
 * skeleton's step both land here: a second spread of `emptyOperation` next to this one would drift
 * from it silently (a field added to one writer and not the other is a field RHF never registers).
 *
 * Pure: no form, no history, no position. The caller decides where the row goes.
 */
export function rowFromCreate(r: CreateResult): OperationRow {
  return newOperationRow({
    inputKeys: r.inputKeys,
    outputUnitKey: r.outputUnitKey,
    outputUnitName: r.outputUnitName,
    operationType: r.operationType as OperationRow['operationType'],
    zone: r.zone as OperationRow['zone'],
    ...(r.machineType ? { machineType: r.machineType as OperationRow['machineType'] } : {}),
    ...(r.pressEquipment
      ? { pressEquipment: r.pressEquipment as OperationRow['pressEquipment'] }
      : {}),
    // ОБЯЗАТЕЛЬНЫЙ ВОПРОС ГЛАГОЛА — ПАРОЙ «ПОЛЕ + ЗНАЧЕНИЕ». Какое из шести полей несёт ответ,
    // решает `STEP_DISCRIMINATORS` в диалоге; здесь ключ подставляется по имени, потому что
    // второй разбор «у какого глагола какое поле» разошёлся бы с таблицей молча — и шаг уехал
    // бы в форму с `*_UNKNOWN` там, где сервер требует значение безусловно.
    ...(r.discriminatorField && r.discriminatorValue
      ? ({ [r.discriminatorField]: r.discriminatorValue } as Partial<OperationRow>)
      : {}),
    // ОСТАЛЬНОЕ, ЧТО ПРОСТАВИЛ ПУНКТ ПИКЕРА: класс шва у отстрочки, под-глагол у ВТО (0325).
    // Имена, которых в `emptyOperation` нет, отбрасываются ЗДЕСЬ, а не молча ниже: строка
    // расстилается прямо в массив полей, и ключ, которого RHF не регистрировал, поехал бы в
    // форму мусором. Щит остаётся и после 0325 — следующее поле пикера войдёт тем же путём.
    ...(Object.fromEntries(
      Object.entries(r.kindWrites ?? {}).filter(([k]) => k in emptyOperation),
    ) as Partial<OperationRow>),
  });
}

/**
 * STEP MATERIALS THAT FOLLOW FROM THE STEP (23-AUTO #8): a fusing step consumes the card's
 * interlining, a label-attach step its label. Linked only when unambiguous — exactly one line of
 * that section on the card — and only when the step links none of that section yet. Returns the keys
 * to ADD; a person's links are never touched.
 */
export function autoStepMaterialKeys(
  row: {
    operationType?: string;
    work?: string;
    labelAttachStitch?: string;
    bomLineKeys?: readonly string[];
  },
  bomLines: ReadonlyArray<{ lineKey?: string; section?: string }>,
): string[] {
  const linked = new Set((row.bomLineKeys ?? []).map((k) => k.trim()).filter(Boolean));
  const out: string[] = [];
  const take = (section: string) => {
    const lines = bomLines.filter((b) => b.section === section && !!b.lineKey?.trim());
    if (lines.length !== 1) return;
    if (lines.some((b) => linked.has(b.lineKey!.trim()))) return;
    out.push(lines[0].lineKey!.trim());
  };
  if (row.operationType === 'TECH_CARD_OPERATION_TYPE_FUSING')
    take('TECH_CARD_BOM_SECTION_INTERLINING');
  // J1: the label step is known by its work; its stitch now follows the label it links.
  if ((row.work ?? '').trim() === ATTACH_LABEL_WORK) take('TECH_CARD_BOM_SECTION_LABEL');
  return out;
}

const OP_TYPE_PREFIX = 'TECH_CARD_OPERATION_TYPE_';
const ZONE_PREFIX = 'TECH_CARD_GARMENT_ZONE_';
const MACHINE_PREFIX = 'TECH_CARD_MACHINE_TYPE_';
const PRESS_STEP_TYPES = new Set([
  'TECH_CARD_OPERATION_TYPE_PRESS',
  'TECH_CARD_OPERATION_TYPE_PRESS_OPEN',
  'TECH_CARD_OPERATION_TYPE_FUSING',
]);

/**
 * What a skeleton step needs from the card to become a row the server accepts: the machine and the
 * pressing equipment of the card's park. The server refuses a MACHINE step without `machine_type`
 * and a pressing step without `press_equipment`; the skeleton reads neither off the pattern, so both
 * come from here and the proposal screen says «check» beside them.
 */
export type SkeletonRowContext = {
  /** The card's machine profiles (CARD DEFAULTS), in card order. */
  machines: ReadonlyArray<{ machineType?: string }>;
  /** The card's press profiles, in card order. */
  presses: ReadonlyArray<{ pressEquipment?: string; operationType?: string }>;
  /** The card's default seam class (CARD DEFAULTS) — prefilled on machine joins. */
  defaultSeamClass?: string;
  /** The card's BOM lines — a fusing step links the one interlining line (autoStepMaterialKeys). */
  bomLines?: ReadonlyArray<{ lineKey?: string; section?: string }>;
};

/** Enum or lower-case token → the wire enum name; '' stays ''. */
const enumOf = (prefix: string, v: string | undefined): string => {
  const s = (v ?? '').trim();
  if (!s) return '';
  return s.startsWith(prefix) ? s : `${prefix}${s.toUpperCase()}`;
};

/**
 * The machine a draft MACHINE step gets: the step's own (when the skeleton named one), else the first
 * machine of the card's park, else lockstitch. `fromCard` / `fallback` say which — the proposal
 * screen words it («card default», «no machine on the card»), it is never silent.
 */
export function skeletonMachineOf(
  step: Pick<SkeletonStep, 'machineType'>,
  ctx: SkeletonRowContext,
): { machineType: string; source: 'step' | 'card' | 'fallback' } {
  const own = enumOf(MACHINE_PREFIX, step.machineType);
  if (own && own !== NONE_MACHINE) return { machineType: own, source: 'step' };
  const park = ctx.machines.find((m) => !!m.machineType && m.machineType !== NONE_MACHINE);
  if (park?.machineType) return { machineType: park.machineType, source: 'card' };
  return { machineType: 'TECH_CARD_MACHINE_TYPE_LOCKSTITCH', source: 'fallback' };
}

/**
 * The pressing equipment of a draft pressing step: the first press profile written for this process
 * (or for any), else the obvious tool — a fusing press for fusing, an iron for the rest.
 */
export function skeletonPressOf(
  operationType: string,
  ctx: SkeletonRowContext,
): { pressEquipment: string; source: 'card' | 'fallback' } {
  const fits = ctx.presses.find(
    (p) =>
      !!p.pressEquipment &&
      p.pressEquipment !== NONE_PRESS_EQUIPMENT &&
      (!p.operationType || p.operationType === NONE_OP_TYPE || p.operationType === operationType),
  );
  if (fits?.pressEquipment) return { pressEquipment: fits.pressEquipment, source: 'card' };
  return {
    pressEquipment:
      operationType === 'TECH_CARD_OPERATION_TYPE_FUSING'
        ? 'TECH_CARD_PRESS_EQUIPMENT_FUSING_PRESS'
        : 'TECH_CARD_PRESS_EQUIPMENT_IRON',
    source: 'fallback',
  };
}

/** A skeleton step's zone as the wire wants it; an unnamed zone becomes OTHER, never UNKNOWN. */
export function skeletonZoneOf(step: Pick<SkeletonStep, 'zone'>): string {
  const z = enumOf(ZONE_PREFIX, step.zone);
  return !z || z === NONE_ZONE ? 'TECH_CARD_GARMENT_ZONE_OTHER' : z;
}

/**
 * A skeleton step → the row it becomes. Goes through `rowFromCreate`, so a skeleton step and a step
 * made in the create dialog are the same kind of row: nothing in the data says where it came from.
 * A machine join stores UNKNOWN: the card standard is resolved when the row is read, so changing
 * the standard changes every inheriting join. Work and SMV stay empty: SMV comes with the work
 * (`prefillForWork`), and the skeleton names no work.
 */
export function rowFromStep(step: SkeletonStep, ctx: SkeletonRowContext): OperationRow {
  const operationType = enumOf(OP_TYPE_PREFIX, step.operationType);
  const isMachine = operationType === 'TECH_CARD_OPERATION_TYPE_MACHINE';
  // DRAFT (0410): the one writer of `draft: true`. Stored on the step, so the mark survives a reload
  // and the whole team sees which steps nobody has checked.
  const row = rowFromCreate({
    inputKeys: step.inputs.map((k) => k.trim()).filter(Boolean),
    outputUnitKey: step.outputUnitKey.trim(),
    outputUnitName: step.outputUnitKey.trim() ? step.outputUnitName.trim() : '',
    operationType,
    zone: skeletonZoneOf(step),
    ...(isMachine ? { machineType: skeletonMachineOf(step, ctx).machineType } : {}),
    ...(PRESS_STEP_TYPES.has(operationType)
      ? { pressEquipment: skeletonPressOf(operationType, ctx).pressEquipment }
      : {}),
  });
  const join = isMachine && step.inputs.filter((k) => k.trim()).length >= 2;
  const materials = autoStepMaterialKeys(row, ctx.bomLines ?? []);
  return {
    ...row,
    ...(join ? { seamClass: NONE_SEAM_CLASS } : {}),
    ...(materials.length ? { bomLineKeys: [...row.bomLineKeys, ...materials] } : {}),
    draft: true,
  };
}

/**
 * The Press step a fold picked on a piece tile closes on, when the piece has no own step for it:
 * that piece alone, an iron, pressed flat, draft until someone reviews it. Pure; the caller places it.
 */
export function rowForFold(
  pieceKey: string,
  foldKeys: readonly string[],
): OperationRow & { foldKeys: string[] } {
  return {
    ...rowFromCreate({
      inputKeys: [pieceKey.trim()],
      outputUnitKey: '',
      outputUnitName: '',
      operationType: 'TECH_CARD_OPERATION_TYPE_PRESS',
      zone: 'TECH_CARD_GARMENT_ZONE_OTHER',
      pressEquipment: 'TECH_CARD_PRESS_EQUIPMENT_IRON',
      kindWrites: { pressAction: 'TECH_CARD_PRESS_ACTION_PRESS_FLAT' },
    }),
    foldKeys: [...foldKeys],
    draft: true,
  };
}

/**
 * The print a draft row is judged by: the WHOLE persisted step (`operationRowPrint`), less `draft`
 * itself and the server-stamped `operationNumber` — a save re-stamps it, and a save is not a touch.
 * Any edit of any field (allowance, topstitch, a kind block, BOM links, photos) takes the mark off.
 */
const draftPrint = (row: Record<string, unknown> | undefined): string => operationRowPrint(row);

/** Дельта подстановки нитки над `bomLineKeys` — ровно то, что делает эффект редактора. */
type ThreadDelta = { remove?: string; add?: string };

/** Строка, какой её сделала бы ОДНА подстановка поверх `ref`: поля значением, нитка — дельтами. */
function withSuggested(
  ref: Record<string, unknown>,
  sugg: { fields: Record<string, unknown>; thread: ThreadDelta[] },
): Record<string, unknown> {
  let keys = [...((ref.bomLineKeys as string[] | undefined) ?? [])];
  for (const d of sugg.thread) {
    keys = keys.filter((k) => k !== d.remove && k !== d.add);
    if (d.add) keys.push(d.add);
  }
  return { ...ref, ...sugg.fields, bomLineKeys: keys };
}

/** What `OperationsField` reports back after an apply request. */
export type SkeletonApplyResult = {
  nonce: number;
  /** Rows written. 0 with `refused` set means nothing changed. */
  applied: number;
  refused?: string;
};

/** The panel's «undo» of the apply `nonce`; `seq` dedupes presses. */
export type SkeletonUndoRequest = { nonce: number; seq: number };

/** What `OperationsField` reports after an undo or a redo of a skeleton apply. */
export type SkeletonUndoResult = {
  nonce: number;
  /** Rows taken back by an undo (0 on a redo or a refusal). */
  undone: number;
  /** Rows written again by a redo. */
  redone?: number;
  /** Why nothing was undone, in words. */
  refused?: string;
};

/** A request to write skeleton steps into the form (modelled on `addRequest`; nonce dedupes). */
export type SkeletonApplyRequest = {
  steps: SkeletonStep[];
  mode: 'append' | 'replace';
  nonce: number;
  /** `replace` over a non-empty list is refused unless the person confirmed it. */
  confirmedReplace?: boolean;
};

type PickerOption = { value: number; label: string };
// materialId is the SLOT DEFAULT article. It is read from the form (not from the card read) so an
// article picked on the BOM tab and not yet saved still resolves here.
type BomLine = {
  lineKey?: string;
  name?: string;
  section?: string;
  materialId?: number;
  kind?: string;
  unit?: string;
  purpose?: string;
  fabricWidth?: string;
  spec?: string;
};

type CadOperationNavigationRow = {
  operationNumber?: number;
  operationType?: common_TechCardOperationType;
  machineType?: common_TechCardMachineType;
  seamClass?: string;
  topstitchMode?: string;
  work?: string;
  zone?: Parameters<typeof operationHeading>[0]['zone'];
  note?: string;
  inputKeys: string[];
  seamKeys: string[];
  outputUnitKey?: string;
  outputUnitName?: string;
  bomLineKeys: string[];
};

// What each colourway actually takes for a slot. The operation links the SLOT («основная молния»);
// the article is per colourway, so this is the read-side join that makes «в разных колорвеях разная
// фурнитура» visible on the step instead of only on the colorways tab.
export type ColorwayArticles = {
  // one entry per live colourway, in card order
  colorways: {
    label: string;
    // BOM line_key → the pins on that colourway's usages of the slot (0 / absent = inherit the
    // slot default). A key MISSING from the map means this colourway's recipe does not use the
    // slot at all — a different statement from «uses it with no article», and shown as such.
    pinsByLineKey: Map<string, number[]>;
  }[];
  materialNameById: Map<number, string>;
  materialById: Map<number, common_Material>;
  /** Purpose-binding roll goods already owned by cut pieces or a marker norm. */
  bindingBlockedLineKeys: ReadonlySet<string>;
};

// Из чего кроится каждая деталь — по колорвеям, в порядке карточки.
//
// СОСЕД `ColorwayArticles`, А НЕ ЕГО ЧАСТЬ, и это не дробление: тот отвечает на вопрос ШАГА («какой
// артикул этот колорвей берёт на слот, который операция потребляет»), этот — на вопрос ДЕТАЛИ («из
// какой ткани её кроят»). Ключи у них разные (line_key СЛОТА против line_key ДЕТАЛИ), и склеенные
// в один тип они заставили бы каждого читателя разбираться, какой из двух ключей ему нужен.
//
// Карта КЛЮЧУЕТСЯ СЫРЫМ lineKey ДЕТАЛИ — не `pieceRefKey(lineKey)`, которым ключуются контуры
// чертежа: это два разных пространства ключей на одном экране, и перепутать их значит получить
// пустую карту при живом рецепте, ничего при этом не сломав на глаз.
export type ColorwayCloth = {
  /** Слово оператора: цвет из кода колорвея, иначе базовый SKU, иначе `#id`. */
  label: string;
  /** lineKey ДЕТАЛИ → её ткань. Ключа нет = рецепт про эту деталь молчит (`unbound`). */
  map: Map<string, PieceCloth>;
};

// Mirrors the server's entity.EffectiveMaterialId (internal/entity/techcard.go): the colourway pin
// wins, else the slot default, else 0 = no article at all. Same rule as colorway-recipe.tsx's
// effectiveMaterialId, which resolves it over that file's own draft/slot types — deliberately not
// shared, because importing the recipe editor's types into the construction tab would couple a
// read-only display to an editor's staging model. If one of the two changes, both must.
// Reads a drag payload back as a piece lineKey — the private MIME type first, the prefixed
// text/plain mirror as the fallback. Returns '' for anything that isn't ours.
function readPieceDrag(dt: DataTransfer): string {
  const raw = dt.getData(PIECE_DND_TYPE) || dt.getData('text/plain');
  if (!raw) return '';
  return raw.startsWith(PIECE_DND_PREFIX) ? raw.slice(PIECE_DND_PREFIX.length) : raw;
}

// ── derived-state leaves ─────────────────────────────────────────────────────────────────────
// Both of these watch the WHOLE operations array, which changes on every keystroke anywhere in the
// section. They render nothing (or one line), so the re-render stops at them instead of running
// through the rail and the editor.

// PlacementSync lived here and is gone with the column it fed. It derived `placement` from the
// linked piece names and WROTE IT INTO THE ROW — a computed value stored as a fact, hashed into a
// signed digest, and printed beside the very pieces it was derived from. The zone dictionary now
// answers «where», and the piece chips answer «on what».

function RailTotal() {
  const { control } = useFormContext<TechCardFormData>();
  const operations = (useWatch({ control, name: 'operations' }) ?? []) as OperationFormValue[];
  // ONE total, because there is one time column. The rail used to sum SAM and SMV separately and
  // then explain, under both, that they legitimately differ — an explanation only needed because
  // the form asked for the same fact twice.
  const total = operations.reduce((acc, o) => {
    const n = parseDecimalNumber(o?.smv);
    return acc + (Number.isFinite(n) ? n : 0);
  }, 0);
  // A RAIL WITH NO STEP HAS NOTHING TO CLOSE (O-48, Codex T48-2): no total at all, and the door
  // below becomes the rail's first row. «total · 0 · 0.0 min» over an empty rail would be an ink
  // rule closing nothing — the same silence-at-zero as `RailUnnamedWord` below.
  if (operations.length === 0) return null;
  return (
    // THE TOTAL CLOSES THE RUN (O-48): it stands right under the last step — not under the door —
    // with its ink rule above it, and «+ operation» comes after it, a step away. The rail's steps
    // are boxes, not hairline rows, so a step of air (8px) keeps the ink off the last box's edge;
    // the two lines touching would read as one heavy edge of that box.
    <RowTotal
      className='mt-2'
      label={
        <Text size='micro' variant='label' tracking='label' component='span' className='uppercase'>
          total · {operations.length}
        </Text>
      }
      value={
        <Text size='micro' component='span' title='sum of SMV across the assembly order'>
          {`${total.toFixed(1)} min`}
        </Text>
      }
    />
  );
}

// WHAT IS WRONG WITH THE ASSEMBLY ORDER — ONE `! N` DOOR IN THE BLOCK HEADER (TABS-LITE).
//
// Four card-level facts used to sit as lines and stats over the rail and the tab: steps not named
// yet, pieces the shown colourway leaves without cloth, BOM materials no step consumes, and labels
// no step sews on. Each is a defect of the block, so each is one header warning; a fix rides with
// it where one exists. Zero of everything renders nothing.
//
// A LEAF WITH ITS OWN SUBSCRIPTIONS, like RailTotal: `operations` changes on every keystroke in the
// section, and the re-render must stop here rather than run through the rail and the editor.
//
// On a released card the ratify door is not offered: the panel writes, a released card is not
// written. The count stays — it is a fact either way.
type RailProblem = { index: number; status: 'missing' | 'broken' | 'review' };

function OperationsHeaderWarnings({
  frozen,
  onRatify,
  onStepProblem,
  onWarningCountChange,
  stepProblems,
  cloth,
}: {
  frozen?: boolean;
  onRatify: () => void;
  onStepProblem: (index: number) => void;
  /** Count-only receipt for the card-level preflight owner; warning text never leaves this leaf. */
  onWarningCountChange?: (count: number | null) => void;
  stepProblems: RailProblem[];
  cloth?: HeaderWarning | null;
}) {
  const { control } = useFormContext<TechCardFormData>();
  const operations = (useWatch({ control, name: 'operations' }) ?? []) as OperationFormValue[];
  const seams = useStepSeams();
  const seamGeometry = seams?.geometry;
  const seamGuessHints = seams?.guessHints;
  const seamServer = useSeamsStore((state) => state.server);
  const seamPending = useSeamsStore((state) => state.pending);
  const seamsByKey = useMemo(
    () =>
      new Map(
        rowsOf({ server: seamServer, pending: seamPending }).map((row) => [row.seamKey, row]),
      ),
    [seamServer, seamPending],
  );
  const seamGeoms = useMemo(() => {
    const map = new Map<string, PieceGeom>();
    for (const [key, piece] of seamGeometry?.pieces ?? []) map.set(key, piece.geom);
    return map;
  }, [seamGeometry?.pieces]);
  const seamPieceKeys = useMemo(() => {
    const set = new Set<string>(seamGeometry?.pieces.keys() ?? []);
    for (const piece of seams?.techCard?.techCard?.pieces ?? []) {
      if (piece.lineKey) set.add(piece.lineKey);
    }
    for (const key of stripKeysOfCard(seams?.techCard)) set.add(key);
    return set;
  }, [seams?.techCard, seamGeometry?.pieces]);
  const missingSeamSteps = useMemo(() => {
    if (!seams || seamGeometry?.dep.status === 'pending') return [];
    // The card's hints ride on the steps they name (SignalOp.hints); none → the same array.
    const ops = withSeamHints(operations as FormOpLike[], seamGuessHints) as FormOpLike[];
    return ops.flatMap((operation, index) => {
      if (
        (operation.seamKeys?.length ?? 0) > 0 ||
        !hasMultipleStepPieces(ops, index, seamPieceKeys, seamGeoms)
      ) {
        return [];
      }
      const used = fullyUsedEdges(
        usedEdgesBeforeStep(ops, index, seamsByKey, seamGeoms),
        seamGeoms,
      );
      return suggestStepPair(
        ops,
        index,
        seamPieceKeys,
        seamGeoms,
        used,
        easeOf(operation),
        seamsByKey,
      )
        ? []
        : [index];
    });
  }, [
    operations,
    seamGeometry?.dep.status,
    seamGeoms,
    seamGuessHints,
    seamPieceKeys,
    seams,
    seamsByKey,
  ]);
  const bomItems = (useWatch({ control, name: 'bomItems' }) ?? []) as Array<{
    lineKey?: string;
    name?: string;
    section?: string;
    kind?: string;
    id?: number;
  }>;
  const garmentLabels = (useWatch({ control, name: 'garmentLabels' }) ?? []) as Array<{
    key?: string;
    kind?: string;
    lineKey?: string;
    bomItemId?: number;
    bomLineKey?: string;
  }>;
  const total = operations.length;
  // An empty `work` is the only «not named»: the wire and the schema already carry it as a string.
  const unnamed = operations.reduce((n, o) => n + (((o?.work ?? '') as string).trim() ? 0 : 1), 0);

  // A material the card BUYS but no step CONSUMES. Labels are excluded (they ride tech_card_label /
  // the assembly bill), which is what OPERATION_EXPECTED_SECTIONS encodes. Silent while the card has
  // no step at all: there every material is trivially off-step.
  const attachedKeys = new Set(operations.flatMap((o) => o?.bomLineKeys ?? []));
  const offStep =
    total > 0
      ? bomItems.filter((b) => {
          if (!OPERATION_EXPECTED_SECTIONS.has(b.section ?? '')) return false;
          const key = b.lineKey?.trim();
          return !key || !attachedKeys.has(key);
        })
      : [];
  const ownedLabelKeys = new Set(operations.flatMap((operation) => operation.labelKeys ?? []));
  const labelsOffRoute =
    total > 0
      ? garmentLabels.filter((label) => {
          const key = label.lineKey?.trim() || '';
          return key && !ownedLabelKeys.has(key);
        })
      : [];
  // Steps with no sketch pin — counted only once the sketch carries pins at all; on a card without
  // a pinned sketch every step is trivially unpinned.
  const pinCount = ((useWatch({ control, name: 'callouts' }) ?? []) as Array<{ number?: number }>)
    .length;
  const unpinned =
    pinCount > 0 ? operations.filter((o) => !((o?.calloutNumber ?? 0) > 0)).length : 0;

  const items: HeaderWarning[] = [];
  stepProblems.forEach(({ index, status }) => {
    items.push({
      text: `${operationStepNumber(index)} · ${status}`,
      error: true,
      action: { label: 'open step', onClick: () => onStepProblem(index) },
    });
  });
  operations.forEach((operation, index) => {
    (operation.topstitchLines ?? []).forEach((line) => {
      if (!line.stale) return;
      items.push({
        text: `${operationStepNumber(index)} · stale line`,
        error: true,
        action: { label: 'open step', onClick: () => onStepProblem(index) },
      });
    });
  });
  missingSeamSteps.forEach((index) => {
    items.push({
      text: `${operationStepNumber(index)} · no seam`,
      error: true,
      action: { label: 'open step', onClick: () => onStepProblem(index) },
    });
  });
  if (unnamed > 0) {
    items.push({
      text: `${unnamed} of ${total} ${total === 1 ? 'step' : 'steps'} not named`,
      action: frozen ? undefined : { label: 'ratify names', onClick: onRatify },
    });
  }
  if (cloth) items.push(cloth);
  if (offStep.length > 0) {
    items.push(`on no step: ${offStep.map((b) => b.name?.trim() || 'unnamed').join(' · ')}`);
  }
  if (labelsOffRoute.length > 0) {
    items.push(
      `on no step: ${labelsOffRoute.map((label) => label.key?.trim() || 'label').join(' · ')}`,
    );
  }
  if (unpinned > 0)
    items.push(`${unpinned} ${unpinned === 1 ? 'step' : 'steps'} without a sketch pin`);

  const warningCount = items.length;
  useEffect(() => onWarningCountChange?.(warningCount), [onWarningCountChange, warningCount]);
  useEffect(() => () => onWarningCountChange?.(null), [onWarningCountChange]);
  if (items.length === 0) return null;
  return (
    <span className='contents' data-unnamed-steps={unnamed || undefined}>
      <HeaderWarnings items={items} countOnly />
    </span>
  );
}

// ── фронтир ──────────────────────────────────────────────────────────────────────────────────
// Что реально лежит на столе перед шагом k: детали, ещё не съеденные джойнами, плюс узлы,
// произведённые раньше и ещё не съеденные.
//
// СЧИТАЕТСЯ В ЛИСТЕ. Подписка на весь массив `operations` из корня OperationsField
// перерисовывала бы всё поле на каждое нажатие клавиши в любом шаге — дисциплина этого файла
// прямо требует держать кросс-операционные вычисления в листьях или в getValues на событии.
//
// Правила — из общего с сервером порта (assembly-frontier), а не из собственных представлений:
// пикер обязан предлагать РОВНО то, что примет запись.
type AssemblyView = {
  res: AssemblyResult;
  /** что шаг index имеет право взять входом */
  availableBefore: (index: number) => Set<string>;
  /** живые узлы на фронтире шага (в порядке появления) */
  liveUnitsBefore: (index: number) => string[];
  /** ключ детали → узел, внутри которого она теперь лежит */
  eatenInto: Map<string, string>;
};

function useAssemblyView(pieces: PieceRef[]): AssemblyView {
  const ops = useWatch({ name: 'operations' }) as
    | Array<{
        inputKeys?: string[];
        outputUnitKey?: string;
        outputUnitName?: string;
        assemblyBlockDetached?: boolean;
      }>
    | undefined;
  return useMemo(() => {
    const sweepPieces = pieces.map((p) => ({ lineKey: p.lineKey, name: p.name }));
    const pieceKeys = new Set(sweepPieces.map((p) => p.lineKey));
    const steps = (ops ?? []).map((o) => ({
      inputs: classifyAssemblyInputs(pieceKeys, (o?.inputKeys ?? []).filter(Boolean)),
      outputUnitKey: (o?.outputUnitKey ?? '').trim(),
      outputUnitName: (o?.outputUnitName ?? '').trim(),
      assemblyBlockDetached: !!o?.assemblyBlockDetached,
    }));
    const res = assemblySweep(sweepPieces, steps);
    const eatenInto = new Map<string, string>();
    res.consumedBy.forEach((stepIdx, key) => {
      const into = steps[stepIdx]?.outputUnitKey;
      if (into) eatenInto.set(key, into);
    });
    const before = (index: number) => new Set(res.frontierBefore[index] ?? res.frontier);
    return {
      res,
      availableBefore: before,
      liveUnitsBefore: (index: number) =>
        (res.frontierBefore[index] ?? res.frontier).filter((k) => res.units.has(k)),
      eatenInto,
    };
  }, [ops, pieces]);
}

type RailGrouping = {
  broken: Set<number>;
  /** Блоки и шаги для схемы — тот же свип, второй раз считать незачем. */
  schematicBlocks: AssemblyBlock[];
  schematicSteps: AssemblyStepShape[];
  res: ReturnType<typeof assemblySweep>;
  /** Индекс шага → шапка блока, которую надо врезать ПЕРЕД ним. */
  headerBefore: Map<number, { block: AssemblyBlock; smv: string; terminal: boolean }>;
  /** Все шаги вне узлов, включая поздние прогоны без собственной шапки. */
  looseSteps: Set<number>;
  /** Explicitly detached rows: outside every block, but not part of the loose tail. */
  standaloneSteps: Set<number>;
  /** Размечена ли карточка: без узлов досье вырождается в сегодняшний плоский рельс. */
  marked: boolean;
  /** Σ SMV блока по его ключу ('' — хвостовой). Считается тем же `sumSmv`, что и в рельсе. */
  smvOfBlock: Map<string, string>;
  /**
   * Σ SMV ХВОСТОВОГО БОКСА ПОЛОТНА — по тем шагам, которые он РИСУЕТ, и это другое множество,
   * чем `smvOfBlock.get('')`.
   *
   * Два числа потому, что вопросов два, а не потому, что кто-то не убрал дубль. Рельс печатает
   * под заголовком «◌ outside units» ВСЕ шаги вне узлов, и его Σ обязана считать их все. Бокс
   * полотна рисует только те, которым не досталось плитки (обработка одной детали уехала к своей
   * детали), и его Σ обязана считать ровно нарисованное. Одно число на оба вопроса — это и был
   * дефект: коробка с надписью «1 step» печатала рядом сумму двух.
   */
  tailSmv: string;
};

// useRailGrouping — досье: тот же рельс, но с врезанными заголовками подсборок.
//
// Считает ОДИН свип на обе задачи (маркеры сломанных шагов и группировку), потому что второй
// свип на тех же данных был бы чистой платой за раздельность хуков.
//
// Заголовок врезается ПЕРЕД первым шагом блока — то есть блок это диапазон в последовательности,
// а не контейнер. Порядок остаётся за технологом, перетаскивание глобальное; если он утащит шаг
// в чужой блок, заголовки просто перестроятся, а не запретят жест.
function useRailGrouping(pieces: PieceRef[], smvOf: (i: number) => string): RailGrouping {
  const ops = useWatch({ name: 'operations' }) as
    | Array<{
        inputKeys?: string[];
        outputUnitKey?: string;
        outputUnitName?: string;
        assemblyBlockDetached?: boolean;
      }>
    | undefined;
  return useMemo(() => {
    const sweepPieces = pieces.map((p) => ({ lineKey: p.lineKey, name: p.name }));
    const pieceKeys = new Set(sweepPieces.map((p) => p.lineKey));
    const steps = (ops ?? []).map((o) => ({
      inputs: classifyAssemblyInputs(pieceKeys, (o?.inputKeys ?? []).filter(Boolean)),
      outputUnitKey: (o?.outputUnitKey ?? '').trim(),
      outputUnitName: (o?.outputUnitName ?? '').trim(),
      assemblyBlockDetached: !!o?.assemblyBlockDetached,
    }));
    const res = assemblySweep(sweepPieces, steps);

    const broken = new Set<number>();
    for (const v of res.violations) if (v.step >= 0) broken.add(v.step);

    const grouped = assemblyBlocks(steps, res);
    const liveUnits = res.frontier.filter((k) => res.units.has(k));
    const headerBefore = new Map<
      number,
      { block: AssemblyBlock; smv: string; terminal: boolean }
    >();

    const sumSmv = (idx: number[]) => {
      let total = 0;
      let any = false;
      for (const i of idx) {
        const n = Number((smvOf(i) ?? '').replace(',', '.'));
        if (Number.isFinite(n) && n > 0) {
          total += n;
          any = true;
        }
      }
      return any ? String(Math.round(total * 100) / 100) : '';
    };

    const smvOfBlock = new Map<string, string>();
    for (const b of [...grouped.blocks, grouped.loose]) {
      if (b.steps.length === 0) continue;
      const first = Math.min(...b.steps);
      const smv = sumSmv(b.steps);
      smvOfBlock.set(b.key, smv);
      headerBefore.set(first, {
        block: b,
        smv,
        terminal: liveUnits.length === 1 && liveUnits[0] === b.key,
      });
    }
    // Σ ХВОСТОВОГО БОКСА — ПО НАРИСОВАННЫМ СТРОКАМ, тем же `sumSmv`, что и всё остальное.
    //
    // РЕШЕНИЕ, СЛОВАМИ: коробка отвечает на вопрос «что здесь лежит», а обработка, уехавшая на
    // плитку своей детали, здесь не лежит — её строка нарисована в другом месте экрана. Второй
    // смысл («сколько работы скатывается сюда») у этой коробки быть не может: она не узел, в неё
    // ничего не скатывается, и именно за притворство узлом её и переписывали. Множество берётся
    // у `drawnTailSteps` — у того же правила, по которому раскладка отмеряет коробке высоту.
    const tailSmv = sumSmv(drawnTailSteps(grouped.loose.steps, steps));
    return {
      broken,
      headerBefore,
      looseSteps: new Set(grouped.loose.steps),
      standaloneSteps: new Set(grouped.standalone),
      smvOfBlock,
      tailSmv,
      marked: grouped.blocks.length > 0,
      schematicBlocks: [...grouped.blocks, grouped.loose],
      schematicSteps: steps,
      res,
    };
  }, [ops, pieces, smvOf]);
}

// AssemblyTray — лоток, который перестал врать.
//
// ЛИСТ, и это не стилистика: он подписан на весь массив operations (фронтир иначе не посчитать),
// и будь эта подписка в корне OperationsField, всё поле перерисовывалось бы на каждое нажатие
// клавиши в любом шаге.
//
// Съеденные детали НЕ рисуются стеной зачёркнутых: на позднем шаге съедено почти всё, и такая
// стена сообщала бы только о том, что работа идёт. Вместо неё — свёрнутый счётчик, который
// называет узел, куда деталь ушла. Решение прототипа, а не изобретение.
function AssemblyTray({
  pieces,
  pieceShapes,
  cloth,
  tiled,
  highlighted,
  stepIndex,
  onAdd,
}: {
  pieces: PieceRef[];
  pieceShapes: PieceShapeMap;
  /** Ткань деталей ПЕРВОГО колорвея. Лоток — не место выбирать колорвей: он приедет с полкой. */
  cloth?: Map<string, PieceCloth> | null;
  tiled: boolean;
  highlighted: boolean;
  stepIndex: number;
  onAdd: (key: string) => void;
}) {
  const view = useAssemblyView(pieces);
  const [consumedOpen, setConsumedOpen] = useState(false);

  const available = view.availableBefore(stepIndex);
  const units = view.liveUnitsBefore(stepIndex);
  const onTable = pieces.filter((p) => available.has(p.lineKey));
  const eaten = pieces.filter((p) => !available.has(p.lineKey));

  return (
    <>
      {units.map((key) => {
        const unit = view.res.units.get(key);
        const name = unitDisplayName({ key, outputUnitName: unit?.name });
        return (
          <Chip
            key={`unit:${key}`}
            onClick={() => onAdd(key)}
            title={`${name}: a unit of ${unit?.leaves.length ?? 0} pieces — click to add it to the open step`}
          >
            ▣ {name}
          </Chip>
        );
      })}
      {onTable.map((p) => (
        <TrayChip
          key={p.lineKey}
          piece={p}
          shape={pieceShapes?.get(pieceRefKey(p.lineKey)) ?? null}
          cloth={cloth?.get(p.lineKey) ?? null}
          tiled={tiled}
          highlighted={highlighted}
          onAdd={() => onAdd(p.lineKey)}
        />
      ))}
      {eaten.length > 0 && (
        <>
          <Chip
            dashed
            onClick={() => setConsumedOpen((v) => !v)}
            title='Each piece can belong to one join. These pieces are already used.'
          >
            already in units · {eaten.length}
          </Chip>
          {consumedOpen &&
            eaten.map((p) => {
              const into = view.eatenInto.get(p.lineKey);
              const intoName = into
                ? unitDisplayName({ key: into, outputUnitName: view.res.units.get(into)?.name })
                : '';
              return (
                <Text key={`eaten:${p.lineKey}`} size='micro' variant='label' component='span'>
                  {p.name}
                  {intoName ? ` ∈ ${intoName}` : ''}
                </Text>
              );
            })}
        </>
      )}
    </>
  );
}

// ── piece tray ───────────────────────────────────────────────────────────────────────────────
// Wiring 14 operations to their pieces used to mean opening 14 popovers. The tray puts every
// DECLARED piece on one strip: drag a chip onto a step in the rail, or — the keyboard and touch
// path, which is not optional — click it and it lands on the step currently open in the editor.
function TrayChip({
  piece,
  shape,
  cloth,
  tiled,
  onAdd,
  highlighted = false,
}: {
  piece: PieceRef;
  /** Контур детали из общего разбора; null — привязки нет, кэш холодный или разбор не заказан. */
  shape: FoundPiece | null;
  /** Ткань детали; null — рецепт про неё молчит, и плитка остаётся ровно такой, какой была. */
  cloth?: PieceCloth | null;
  /** Карточка показывает детали плитками (у неё есть хоть один контур), а не чипами. */
  tiled: boolean;
  onAdd: () => void;
  highlighted?: boolean;
}) {
  const dragProps = {
    draggable: true,
    onDragStart: (e: ReactDragEvent) => {
      e.dataTransfer.setData(PIECE_DND_TYPE, piece.lineKey);
      e.dataTransfer.setData('text/plain', `${PIECE_DND_PREFIX}${piece.lineKey}`);
      e.dataTransfer.effectAllowed = 'copy';
    },
  };
  const hint = `${piece.name} — click to add it to the open step, or drag it onto any step`;

  // ПЛИТКА — это КНОПКА с плиткой внутри, а не чип с картинкой. Чип меряется строкой текста, и
  // 56-пиксельный квадрат внутри него растянул бы чип по вертикали, оставив канту чипа роль рамки
  // вокруг рамки — то самое box-in-box, которое DESIGN.md запрещает первым пунктом.
  if (tiled) {
    return (
      <Button
        variant='surface'
        type='button'
        onClick={onAdd}
        title={hint}
        aria-label={`add piece ${piece.name} to the open step`}
        {...dragProps}
        className={cn(
          'cursor-grab border bg-bgColor transition-colors active:cursor-grabbing',
          piece.strip ? 'border-textColor' : 'border-borderColor',
          TILE_PRESS,
          'hover:border-textColor',
          highlighted && 'motion-safe:animate-pulse border-textColor',
        )}
      >
        {piece.strip ? (
          <StripTileFace
            name={piece.name}
            qty={piece.strip.qty}
            found={shape}
            className='size-14'
          />
        ) : (
          <PieceTile found={shape} name={piece.name} cloth={cloth} />
        )}
      </Button>
    );
  }

  return (
    <Chip
      onClick={onAdd}
      title={hint}
      aria-label={`add piece ${piece.name} to the open step`}
      {...dragProps}
      className={cn(
        'cursor-grab active:cursor-grabbing',
        piece.strip && 'border-textColor font-bold',
        // flashed by the editor's «＋ piece» — pull the eye to the chips now clickable. The border
        // and fill carry the state on their own, so the pulse is pure decoration and is dropped for
        // anyone who asked for less motion.
        highlighted && 'motion-safe:animate-pulse border-textColor bg-pageBg text-textColor',
      )}
    >
      {piece.name}
      {piece.strip ? ` ×${piece.strip.qty}` : ''}
    </Chip>
  );
}

// ── produces: что шаг собирает ───────────────────────────────────────────────────────────────
// Узел — не поле «опишите шаг», а РЕЗУЛЬТАТ шага, на который ссылаются входы следующих шагов.
// Именно поэтому он необязателен: пустой ключ значит «шаг ничего не собирает», это обработка, и
// её входы остаются на столе. Ровно этим он отличается от свободнотекстового `node`, который
// был обязательным и который действующий конструктор заполнить не смог (0289).
//
// ПОГЛОЩЕНИЯ КАК ОТДЕЛЬНОЙ МЕХАНИКИ ЗДЕСЬ НЕТ, и это не упущение: «GARMENT + HEM → GARMENT»
// выражается тем, что автор берёт узел входом и пишет его же ключ выходом. Движок узнаёт
// поглощение сам; отдельная кнопка «поглотить» была бы вторым способом сказать то же самое.

/** A refused gesture of the sequence editor: no field holds the answer, so it goes to the inbox. */
function refuseGesture(subject: string, text: string, detail: string) {
  notify({ sev: 'error', subject, text, detail });
}

function ProducesBlock({
  index,
  inputKeys,
  pieces,
  assembly,
  onEdit,
}: {
  index: number;
  inputKeys: string[];
  pieces: PieceRef[];
  assembly: AssemblyView;
  /**
   * Шаг ИЗМЕНЁН кнопкой этого блока — гасит формовую историю отмены.
   *
   * Седьмая точка сброса — `focusin` на доке, то есть прикрытие РАЗМЕТКОЙ, а не контракт. В Chrome
   * оно случайно работает: `mousedown` фокусирует кнопку, и `focusin` успевает до `click`. **В
   * Safari нативная кнопка по клику фокуса не получает вовсе**, и сценарий «создал шаг → нажал
   * здесь „make it a unit“ → ⌘Z» снёс бы шаг вместе со свежей разметкой. Тот же довод, которым
   * это чинили у писателей полосы снимков: писатель объявляет правку сам.
   */
  onEdit?: () => void;
}) {
  const { getValues, setValue } = useFormContext<TechCardFormData>();
  const outputKey = (useWatch({ name: `operations.${index}.outputUnitKey` }) ?? '') as string;
  const outputName = (useWatch({ name: `operations.${index}.outputUnitName` }) ?? '') as string;
  const [draftName, setDraftName] = useState('');

  const byKey = useMemo(() => new Map(pieces.map((p) => [p.lineKey, p])), [pieces]);
  const usable = inputKeys.filter((k) => byKey.has(k) || assembly.res.units.has(k));
  // Защитная гигиена для старых/внешних мутаций: без внутреннего ключа имя не имеет владельца и
  // сервер отвергнет теневое значение. Удаление шага уносит оба поля вместе со строкой.
  useEffect(() => {
    if (!outputKey && outputName) {
      setValue(`operations.${index}.outputUnitName`, '', { shouldDirty: true });
    }
  }, [outputKey, outputName, index, setValue]);
  const nameProducer = unitNameProducerIndex(assembly.res, outputKey, index);

  // Внутренний ключ выводится из зоны и занятого пространства имён. Владелец его не видит и не
  // отвечает за коллизии: `suggestUnitCode` всегда сдвигается к свободному варианту.
  const suggest = () => {
    const zone = (getValues(`operations.${index}.zone`) ?? '') as string;
    // Занято — это и узлы, И КЛЮЧИ ДЕТАЛЕЙ: пространство имён одно (правило 6), и предлагать
    // код, совпавший с деталью, значит предлагать заведомый отказ.
    const taken = new Set<string>([
      ...((getValues('operations') ?? []) as Array<{ outputUnitKey?: string }>)
        .map((o) => (o?.outputUnitKey ?? '').trim())
        .filter(Boolean),
      ...pieces.map((p) => p.lineKey),
    ]);
    return suggestUnitCode(zone, taken);
  };

  const declare = (name: string) => {
    if (usable.length < 2) {
      return;
    }
    const code = suggest();
    setValue(`operations.${index}.outputUnitKey`, code, { shouldDirty: true });
    setValue(`operations.${index}.outputUnitName`, name.trim(), { shouldDirty: true });
    // Разметка появилась снова — намерение «снять разметку» отменено. Без этого сценарий
    // «снял → передумал → объявил заново» уходил бы в отказ «снял и одновременно прислал узлы»,
    // а снять флаг руками нечем.
    setValue('assemblyCleared', false, { shouldDirty: true });
    onEdit?.();
  };

  if (usable.length < 2 && !outputKey) return null;

  return (
    <div className='col-span-2 space-y-px sm:col-span-1'>
      <Text size='micro' variant='label' tracking='label' className='leading-none uppercase'>
        unit
      </Text>
      {!outputKey ? (
        <div>
          <Input
            value={draftName}
            aria-label='unit name'
            maxLength={255}
            onChange={(event: ReactChangeEvent<HTMLInputElement>) =>
              setDraftName(event.target.value)
            }
            onBlur={() => {
              if (draftName.trim()) declare(draftName);
            }}
            onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              event.currentTarget.blur();
            }}
          />
        </div>
      ) : (
        <>
          <div>
            {/* Имя живёт на первом производителе. Поглощающий шаг показывает то же поле, но пишет
                в канонический адрес: сервер очищает outputUnitName на всех поглощениях, потому
                что второе имя одного узла было бы вторым мнением о факте. */}
            <UnitNameField unitKey={outputKey} producedAt={nameProducer} />
          </div>
          {/* Узел должен быть произведён ИМЕННО ЭТИМ шагом (или им поглощён). Предыдущий гейт
              спрашивал только «узел с таким ключом существует» — а он мог состояться ДРУГИМ
              шагом: у второго производителя джойн отвергнут, входы НЕ съедены, и кнопка
              заменяла бы в поздних шагах ЖИВЫЕ ЗАКОННЫЕ ссылки, выбрасывая их состав. Починка,
              которая ломает — ровно то, от чего предостерегал комментарий, пока предикат был не
              тот. */}
          <BootstrapEatenRefs index={index} outputKey={outputKey} assembly={assembly} />
        </>
      )}
    </div>
  );
}

// BootstrapEatenRefs — «заменить съеденные ссылки узлом».
//
// БЕЗ ЭТОЙ КНОПКИ ФИЧУ НЕЛЬЗЯ ПРИМЕНИТЬ К ЖИВОЙ КАРТОЧКЕ. Сегодняшние карты законно ссылаются
// на одну деталь из многих шагов: стачали, отстрочили, приутюжили — все три несут рукав. Стоит
// объявить первый узел, и каждый поздний шаг, ссылающийся на съеденную деталь, начинает
// нарушать правило 1 — а правило 1 отказывает ВСЕЙ записи. Руками это часы правок под жёсткими
// отказами; здесь — одно действие.
function BootstrapEatenRefs({
  index,
  outputKey,
  assembly,
}: {
  index: number;
  outputKey: string;
  assembly: AssemblyView;
}) {
  const { getValues, setValue } = useFormContext<TechCardFormData>();
  const ops = (useWatch({ name: 'operations' }) ?? []) as Array<{ inputKeys?: string[] }>;

  // Узел должен быть произведён ЭТИМ шагом — или им поглощён. Иначе кнопки быть не должно вовсе.
  const unit = assembly.res.units.get(outputKey);
  const mineIsReal = !!unit && (unit.producedAt === index || unit.absorbedAt.includes(index));

  // Съеденным считается только то, что съел ИМЕННО ЭТОТ шаг, по свидетельству движка, а не по
  // списку входов. Список входов — это заявка; съедено ли по ней что-нибудь, знает проход:
  // у отвергнутого джойна входы остаются на столе, и «замена» превратила бы законные ссылки в
  // висячие.
  const mine = new Set<string>();
  assembly.res.consumedBy.forEach((eater, key) => {
    if (eater === index && key !== outputKey) mine.add(key);
  });
  // Кандидаты — только ПОЗЖЕ этого шага: шаг раньше него деталь ещё не потерял.
  const affected: number[] = [];
  ops.forEach((o, i) => {
    if (i <= index) return;
    if ((o?.inputKeys ?? []).some((k) => mine.has(k))) affected.push(i);
  });
  if (!mineIsReal || affected.length === 0) return null;

  const apply = () => {
    const all = (getValues('operations') ?? []) as Array<{ inputKeys?: string[] }>;
    affected.forEach((i) => {
      const cur = (all[i]?.inputKeys ?? []).filter(Boolean);
      // Узел встаёт НА МЕСТО первого заменённого входа, а не в начало списка: порядок входов —
      // авторский, он несёт интерлив «деталь между узлами» и попадает в подпись секции. Сдвигать
      // его молча значило бы протухать подпись за автора.
      const next: string[] = [];
      let placed = false;
      for (const k of cur) {
        if (mine.has(k)) {
          if (!placed && !cur.includes(outputKey)) {
            next.push(outputKey);
            placed = true;
          }
          continue;
        }
        next.push(k);
      }
      if (!placed && !next.includes(outputKey)) next.unshift(outputKey);
      setValue(`operations.${i}.inputKeys`, next, { shouldDirty: true });
    });
    // The chip goes with the work it asked for: that is the receipt.
    setValue('assemblyCleared', false, { shouldDirty: true });
  };

  return (
    <div className='mt-1'>
      <Button type='button' variant='underline' size='xs' onClick={apply}>
        replace references
      </Button>
    </div>
  );
}

// ClearAssemblyButton — «снять разметку узлов».
//
// ДВЕ ПОЛОВИНЫ, И ОНИ НЕДЕЛИМЫ. Распаковка без флага упрётся в контентный бекстоп сервера
// («запись не несёт ни одного узла против карточки, которая их несёт»); флаг без распаковки — в
// «противоречие: снял и одновременно прислал узлы». Поэтому кнопка делает обе вещи разом и
// оставляет форму в состоянии, которое сервер принимает строкой «cleared=true» своей таблицы.
//
// РАСПАКОВКА ПО ЗАМЫКАНИЮ, а не отбрасыванием: шаг со входами [SHELL, SL] после наивного
// удаления узла остался бы с одним рукавом, а полочка и спинка, жившие внутри SHELL, к нему не
// вернулись бы — карточка врала бы о том, что этот шаг сшивает.
/**
 * «Снять фотографии шагов» — путь отступления для операционных снимков.
 *
 * Он обязателен, а не удобен. Операции пишутся полной заменой, поэтому сервер отклоняет
 * осведомлённую запись без снимков против карточки, у которой они есть, — иначе отставшая вкладка
 * стирала бы десятки выносок молча. Значит убрать ПОСЛЕДНИЙ снимок руками, без объявленного
 * намерения, было бы невозможно: сохранение упиралось бы в бекстоп.
 *
 * Кнопка видна и когда форма уже пуста, а сохранённая карточка ещё несёт снимки: ровно тот же
 * довод, что у кнопки снятия разметки узлов — отказ, из которого нет выхода, хуже отказа.
 */
function ClearOperationMediaButton({
  storedHasMedia,
  frozen = false,
}: {
  storedHasMedia: boolean;
  frozen?: boolean;
}) {
  const { getValues, setValue } = useFormContext<TechCardFormData>();
  const [confirming, setConfirming] = useState(false);

  // Диалог рисуется ПОРТАЛОМ в body, куда внешний `<fieldset disabled>` не достаёт: карточку
  // могли выпустить, пока он открыт. Гейт поэтому в самом мутаторе, а диалог закрывается сам.
  useEffect(() => {
    if (frozen) setConfirming(false);
  }, [frozen]);

  const ops = (useWatch({ name: 'operations' }) ?? []) as Array<{ media?: unknown[] }>;
  const inForm = ops.reduce((n, o) => n + (o?.media?.length ?? 0), 0);
  if (frozen) return null;
  if (inForm === 0 && !storedHasMedia) return null;

  const clear = () => {
    if (frozen) return;
    const list = (getValues('operations') ?? []) as Array<Record<string, unknown>>;
    list.forEach((_, i) => setValue(`operations.${i}.media`, [], { shouldDirty: true }));
    // Намерение живёт ровно одно сохранение: маппер записи гасит его сам, а черновик не хранит.
    setValue('mediaCleared', true, { shouldDirty: true });
    // The photos leave the steps on screen; the header chip carries the save.
    setConfirming(false);
  };

  return (
    <>
      <Chip dashed onClick={() => setConfirming(true)} title='remove every photo from every step'>
        clear the step photos
      </Chip>
      <ConfirmationModal
        contentData={{ 'data-tech-card-dialog': '' }}
        open={confirming}
        onOpenChange={setConfirming}
        onConfirm={clear}
        title='clear the step photos'
        confirmLabel='clear'
        cancelLabel='keep'
        width='sm'
        // Тот же щит, что у остальных модалок тех-карты: после портала фокус возвращается экрану,
        // когда экран в DOM есть. Сегодня из-под открытого фулскрина до этой кнопки не дотянуться
        // и возврат — no-op, но правило едет с модалкой, а не с сегодняшней раскладкой страницы.
        onCloseAutoFocus={restoreScreenFocus}
      >
        <Text size='micro'>
          {inForm > 0
            ? `photos (${inForm}) will be removed from every step, along with the callouts on them.`
            : 'there are no photos in the form any more; the button declares to the server the intent to clear them from the saved card.'}{' '}
          the files themselves stay in the library.
        </Text>
      </ConfirmationModal>
    </>
  );
}

function ClearAssemblyButton({
  pieces,
  storedHasUnits,
  frozen = false,
}: {
  pieces: PieceRef[];
  /** Размечена ли СОХРАНЁННАЯ карточка. Не то же самое, что размечена форма. */
  storedHasUnits: boolean;
  /** Выпущенная карточка: намерение снять разметку объявлять не из чего и незачем. */
  frozen?: boolean;
}) {
  const { getValues, setValue } = useFormContext<TechCardFormData>();
  const view = useAssemblyView(pieces);
  const [confirming, setConfirming] = useState(false);

  // Кнопка видна и когда форма УЖЕ не размечена, а сохранённая карточка ещё размечена.
  //
  // Без этого путь отступления не работал: восстановленный черновик (или любой другой источник
  // распакованных входов) даёт форму без узлов, кнопка исчезает, сохранение упирается в бекстоп
  // с текстом «нажмите „снять разметку узлов“» — а нажимать нечего, и единственный выход
  // перезагрузка с потерей правок. Отказ, из которого нет выхода, хуже отказа.
  const inForm = view.res.units.size;
  if (inForm === 0 && !storedHasUnits) return null;
  // Модалка подтверждения портальная, то есть рендерится ВНЕ `<fieldset disabled>` карточки и
  // остаётся живой; без явного флага диалог, открытый до выпуска, взводил бы намерение уже на
  // замороженной карточке (близнец гасится тем же способом).
  if (frozen) return null;

  const clear = () => {
    const ops = (getValues('operations') ?? []) as Array<{
      inputKeys?: string[];
      outputUnitKey?: string;
      assemblyBlockDetached?: boolean;
    }>;
    const pieceKeys = new Set(pieces.map((p) => p.lineKey));
    const sweepPieces = pieces.map((p) => ({ lineKey: p.lineKey, name: p.name }));
    const allSteps = ops.map((o) => ({
      inputs: classifyAssemblyInputs(pieceKeys, (o?.inputKeys ?? []).filter(Boolean)),
      outputUnitKey: (o?.outputUnitKey ?? '').trim(),
      outputUnitName: '',
      assemblyBlockDetached: !!o?.assemblyBlockDetached,
    }));
    // Состав узла берётся НА МОМЕНТ ШАГА, а не финальный. Разница не косметическая: при
    // «A+B→GARMENT, обработка [GARMENT], GARMENT+C→GARMENT» финальное замыкание вернуло бы
    // обработке и деталь C, которой на её шаге ещё не существовало. Сервер такое примет —
    // последовательность останется валидной, — и карточка соврёт о том, что этот шаг делает.
    //
    // Префиксный проход: n ≤ 60 шагов, стоимость незаметна, а альтернатива — хранить снимки
    // замыканий в движке ради одной кнопки.
    const unitsBefore = (i: number) => assemblySweep(sweepPieces, allSteps.slice(0, i)).units;
    ops.forEach((o, i) => {
      const seen = new Set<string>();
      const expanded: string[] = [];
      const asOfStep = unitsBefore(i);
      for (const k of o?.inputKeys ?? []) {
        const unit = asOfStep.get(k) ?? view.res.units.get(k);
        // Оборванный ключ (не деталь И не узел — обычно удалённый шаг-производитель или легаси
        // «piece deleted») при распаковке ОТБРАСЫВАЕТСЯ. Оставь его — и запись со снятой
        // разметкой всё равно «несёт узлы» с точки зрения сервера, то есть кнопка ломала бы
        // собственный контракт: обещает состояние, которое сервер примет, а отдаёт отказ.
        if (!unit && !pieceKeys.has(k)) continue;
        for (const leaf of unit ? unit.leaves : [k]) {
          if (!seen.has(leaf)) {
            seen.add(leaf);
            expanded.push(leaf);
          }
        }
      }
      setValue(`operations.${i}.inputKeys`, expanded, { shouldDirty: true });
      setValue(`operations.${i}.outputUnitKey`, '', { shouldDirty: true });
      setValue(`operations.${i}.outputUnitName`, '', { shouldDirty: true });
      setValue(`operations.${i}.assemblyBlockDetached`, false, { shouldDirty: true });
    });
    // Намерение объявляется ровно на это сохранение.
    setValue('assemblyCleared', true, { shouldDirty: true });
    // The markup leaves the steps on screen; the header chip carries the save.
    setConfirming(false);
  };

  return (
    <>
      <Chip
        dashed
        onClick={() => setConfirming(true)}
        title='clear units and restore piece inputs across the card'
      >
        clear unit markup{inForm > 0 ? ` · ${inForm}` : ''}
      </Chip>
      <ConfirmationModal
        contentData={{ 'data-tech-card-dialog': '' }}
        open={confirming}
        onOpenChange={setConfirming}
        onConfirm={clear}
        title='clear unit markup?'
        confirmLabel='clear'
        // Тот же щит, что у соседа выше: правило «после портала фокус возвращается экрану» едет
        // с модалкой, а no-op вне фулскрина обеспечивает сам возврат.
        onCloseAutoFocus={restoreScreenFocus}
      >
        <Text size='micro'>
          {inForm > 0 ? `units on the card: ${inForm}.` : 'This clears units from the saved card.'}{' '}
          Unit inputs revert to pieces. Output keys clear and construction approval is marked as
          changed.
        </Text>
      </ConfirmationModal>
    </>
  );
}

// StepNumberDrift — предупреждение о переезде номеров шагов.
//
// Номер операции сервер присваивает САМ как (position+1)*10, и делал это ещё до узлов сборки.
// Значит номера двигает не разметка, а изменение ПОРЯДКА — и вот тут расходятся две вещи,
// которые легко счесть одной:
//
//   - ссылки дефектов на номера шагов переезжают автоматически (remapIssues) — это машина;
//   - НАПЕЧАТАННЫЕ номера в обращающихся тех-паках и в головах цеха не переезжают никак.
//
// Первичная разметка карточки в узлы обычно и означает перестановку шагов, поэтому баннер
// появляется ровно там, где переезд реален, и называет его до сохранения, а не после.
//
// Баннер, а не модалка: модалка выстреливала бы на каждом сохранении после любой перестановки и
// быстро стала бы кнопкой «ок, не читая».
function StepNumberDrift() {
  const ops = (useWatch({ name: 'operations' }) ?? []) as Array<{ operationNumber?: number }>;
  const moves = ops
    .map((o, i) => ({ from: o?.operationNumber ?? 0, to: (i + 1) * 10 }))
    .filter((m) => m.from > 0 && m.from !== m.to);
  if (moves.length === 0) return null;
  return (
    <CalloutBox tone='error'>
      <Text size='micro'>
        On save, steps and defect links update. Printed packs keep old numbers.
        {moves.length <= 3 && <b> {moves.map((m) => `${m.from}→${m.to}`).join(', ')}</b>}
      </Text>
      {moves.length > 3 && (
        <details>
          <summary className='text-micro uppercase'>{moves.length} step changes</summary>
          <Text size='micro'>{moves.map((m) => `${m.from}→${m.to}`).join(', ')}</Text>
        </details>
      )}
    </CalloutBox>
  );
}

const SEQUENCE_VIEWS = [
  {
    value: 'schematic',
    label: 'schematic',
    hint: 'units and what feeds them, laid out on a canvas',
  },
  { value: 'list', label: 'list', hint: 'the steps in order, one line each' },
] as const satisfies readonly ViewSwitchOption<SchematicMode>[];

/**
 * Переключатель вида последовательности: схема сборки или список шагов.
 *
 * НАЗЫВАЕТ ПОЛОЖЕНИЕ, А НЕ ЦЕЛЬ. До этого здесь стоял один чип с подписью «as a list» / «as a
 * schematic» — то есть подписью следующего вида, а не текущего. С открытой схемой он читался
 * «список», и понять, где ты находишься, можно было только по полотну под ним. Оба вида на виду
 * сразу: вопрос «где я» отвечен подписью, а не догадкой.
 *
 * ОБА СЕГМЕНТА ВСЕГДА НАРИСОВАНЫ, поэтому ширина полосы не зависит от выбора. Подпись «as a
 * schematic» была на пять знаков длиннее «as a list», и орган ёрзал даже там, где контейнер стоял
 * на месте.
 *
 * Виды правят ОДНИ И ТЕ ЖЕ данные, поэтому это переключатель вида, а не две вкладки с разным
 * содержимым; подсказки сегментов говорят, что показывает каждый.
 */
function SequenceViewSwitch({
  mode,
  onMode,
}: {
  mode: SchematicMode;
  onMode: (next: SchematicMode) => void;
}) {
  return (
    <ViewSwitch<SchematicMode>
      quiet
      label='sequence view'
      value={mode}
      onChange={onMode}
      options={SEQUENCE_VIEWS}
    />
  );
}

// ── two controls the field library has no shape for ──────────────────────────────────────────
//
// Both exist because a Radix select can only hold a NON-EMPTY STRING, and two of this feature's
// values are legitimately neither: «no profile named» is the empty string, and «steam not stated»
// is `undefined`. Encoding them at the control instead of in the form is deliberate — the moment
// the sentinel reaches the form it also reaches the save mapper, and «__inherit__» would travel to
// the server as a profile key.
const PROFILE_INHERIT = '__inherit__';

function EncodedSelectField<T>({
  name,
  label,
  items,
  encode,
  decode,
  className,
}: {
  name: `operations.${number}.${'machineProfileKey' | 'pressProfileKey' | 'pressSteam'}`;
  label: string;
  items: { value: string; label: string }[];
  encode: (value: T) => string;
  decode: (option: string) => T;
  className?: string;
}) {
  const { control } = useFormContext<TechCardFormData>();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <Select
            name={name}
            items={items}
            placeholder={label}
            value={encode(field.value as T)}
            onValueChange={(v?: string) => field.onChange(decode(v ?? ''))}
            invalid={!!fieldState.error}
            className={className}
          />
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

// A NUMBER WHOSE ZERO MEANS «NOT STATED», and therefore a box that has to be EMPTY at zero.
// InputField renders `field.value ?? ''`, so an unset thread count would sit in the control as a
// literal `0` — which is both a wrong reading (there is no zero-thread machine) and the end of the
// placeholder mechanism, because a box with a value in it never shows its placeholder and the
// inherited value would stop being visible anywhere. The `value` prop lands after the spread inside
// InputField, so passing it here overrides that default while onChange still goes to RHF.
//
// AND `step='any'` WITH NO `min` / `max`, which is the less obvious half. The card's <form> does not
// carry noValidate, so the browser runs native constraint validation on submit — and a number input
// has an IMPLICIT step of 1, so a mistyped «92.5» is a stepMismatch that aborts the submit with a
// native bubble before RHF ever runs. These controls live inside an accordion that is CLOSED on any
// step that inherits everything, so the save button would simply stop working, pointing at a field
// nobody can see. `step='any'` switches the native check off; the bands are enforced in the schema
// instead, where the message lands on the field and the editor walks to the failing step.
function InheritableNumberField({
  name,
  label,
  value,
  placeholder = '',
}: {
  name: `operations.${number}.${
    | 'threadCount'
    | 'needleSizeNm'
    | 'pressTemperatureC'
    | 'pressDwellSec'
    // ВИДЫ ОПЕРАЦИЙ (0324). Пятеро новых пришли за ОБОИМИ доводами выше — ноль обязан читаться
    // пустой коробкой, а `step='any'` обязан снять нативную проверку шага, — и НЕ пришли за
    // третьим: наследовать им неоткуда, лестницы у этих полей нет. Плейсхолдер у них поэтому
    // ПРИМЕР («1..12»), а не обещание, и на месте он стоит только потому, что коробка пуста.
    | 'needleCount'
    | 'placementCount'
    | 'cycleStitchCount'
    | 'secondPressSec'
    | 'airTemperatureC'}`;
  label: string;
  value: number;
  placeholder?: string;
}) {
  return (
    <InputField
      name={name}
      type='number'
      step='any'
      valueAsNumber
      label={label}
      placeholder={placeholder}
      value={value || ''}
    />
  );
}

// ONE VALUE IN TWO UNITS, and only one of them is stored. The card records stitches per cm; the
// length in mm is `10 / density` and is written into no field at all — a second column would be a
// second truth, and the two would disagree the first time somebody edited one of them.
//
// So this input is a MIRROR: it shows the length the stored density works out to, and typing a
// length writes the density back. While it has focus it shows exactly what was typed (the local
// draft) rather than the round-trip of it — without that, typing «3» would set density 3.33, which
// renders back as «3.0» and moves the cursor out from under the next keystroke.
function StitchLengthMirror({
  index,
  density,
  placeholder,
}: {
  index: number;
  density: string;
  /** What the density would be inherited as, already in millimetres — «2.5 (card)». */
  placeholder: string;
}) {
  const { setValue } = useFormContext<TechCardFormData>();
  const [draft, setDraft] = useState<string | null>(null);
  // The division lives in operation-options (stitchLengthMm) because the printed sheet shows the
  // same pair — two copies of `10 / density` are two roundings of one number.
  const derived = stitchLengthMm(density);
  const onChange = (raw: string) => {
    const text = sanitizeDecimal(raw, 1);
    setDraft(text);
    if (!text.trim()) {
      // Clearing the length clears the density: they are the same fact, and leaving the density
      // behind would put a value back in the box the moment focus left it.
      setValue(`operations.${index}.stitchesPerCm`, '', { shouldDirty: true });
      return;
    }
    const mm = parseDecimalNumber(text);
    if (!Number.isFinite(mm) || mm <= 0) return;
    setValue(`operations.${index}.stitchesPerCm`, String(Math.round((10 / mm) * 100) / 100), {
      shouldDirty: true,
    });
  };
  return (
    <div className='space-y-px'>
      <label htmlFor={`op-${index}-stitch-length`} className='block leading-none'>
        <Text size='micro' variant='label' tracking='label' className='leading-none uppercase'>
          = stitch length, mm
        </Text>
      </label>
      <Input
        name={`op-${index}-stitch-length`}
        inputMode='decimal'
        placeholder={placeholder}
        title='updates stitch density'
        value={draft ?? derived}
        onChange={(e: ReactChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
        onBlur={() => setDraft(null)}
      />
    </div>
  );
}

// ── ВЫВОДИМОСТЬ: ЧТО КАРТОЧКА ЗНАЕТ ПРО ШАГ САМА ───────────────────────────────────────────────
//
// ТРИ ПРАВИЛА ПОДСТАНОВКИ, И ОНИ ЖЕ — ГРАНИЦА ЭТОГО КУСКА:
//
//  1. ТОЛЬКО В ПУСТОЕ. Заполненное не трогается никогда — ни своё, ни чужое. Ответ человека
//     старше любого вывода.
//  2. ТОЛЬКО ВИДИМО И ТОЛЬКО С МЕТКОЙ. Значение стоит в том же контроле, что и ответ человека, и
//     рядом с ним — метка «suggested». Жёсткой записи (в обход экрана, на сохранении, на сервер)
//     нет ни одной: зона входит в подпись карточки, и написать её за человека нельзя.
//  3. ПОДСТАВЛЕННОЕ СНИМАЕТСЯ И ОТЗЫВАЕТСЯ. Касание метки убирает значение и гасит подсказку
//     навсегда для этого шага; правка контрола гасит метку, а значение оставляет человеку. И
//     наоборот: пока метка стоит, значение — наше, поэтому исчезнувшее основание (добавили вторую
//     деталь, кандидатов стало два) ОТЗЫВАЕТ подстановку. Оставить её значило бы, что карточка
//     утверждает то, чего уже не выводит.
//
// ФОРМА НЕ ПАЧКАЕТСЯ ПОДСТАНОВКОЙ (`shouldDirty: false`). Открыть карточку и закрыть — не правка,
// и синий значок «есть несохранённое» от простого просмотра приучил бы не смотреть на него вовсе.
// Дальше значение живёт как всякое другое: сохранится вместе с первой настоящей правкой шага,
// на глазах и с меткой.

/** Поля, у которых бывает метка «подставлено». Ключи локального состояния редактора. */
type SuggestedField = 'zone' | 'press' | 'thread';

/**
 * Снимок карточки для вывода. Собирается из ТЕХ ЖЕ подписок, что уже держит редактор: список
 * операций он читает через `useAssemblyView`, парк прессов и строки BOM — своими, и вторая
 * подписка на то же имя стоит здесь только новой памяткой, а не новой перерисовкой.
 */
function useStepInference(
  index: number,
  pieces: PieceRef[],
  bomLines: BomLine[],
  parkPresses: InferencePress[],
  // Что на этом шаге написали МЫ. Вычитается из снимка перед выводом — см. довод у вызова: вывод,
  // читающий собственную догадку как факт, замыкается сам на себя.
  own: { zone: boolean; thread?: string; press: boolean },
): StepInference {
  const ops = useWatch({ name: 'operations' }) as InferenceStep[] | undefined;
  const defaultSeamClass = useWatch({ name: 'construction.defaultSeamClass' }) as
    | string
    | undefined;
  const aliases = (useWatch({ name: 'pieceDxfAliases' }) ?? []) as InferenceAlias[];
  const { zone: ownZone, thread: ownThread, press: ownPress } = own;
  return useMemo(() => {
    const steps = (ops ?? []).map((o, i) => {
      if (i !== index) return o;
      const stripped: InferenceStep = { ...o };
      if (ownZone) stripped.zone = '';
      if (ownThread) {
        stripped.bomLineKeys = (stripped.bomLineKeys ?? []).filter((k) => k !== ownThread);
      }
      if (ownPress) {
        stripped.pressEquipment = '';
        stripped.pressProfileKey = '';
      }
      return stripped;
    });
    const card: InferenceCard = {
      defaultSeamClass,
      pieces: pieces.map((p) => ({ lineKey: p.lineKey, name: p.name })),
      bomLines,
      aliases,
      presses: parkPresses,
      steps,
    };
    // ТОЛЬКО ОТКРЫТЫЙ ШАГ, а не вся карточка: редактор смонтирован в единственном экземпляре, а
    // сто двадцать шесть выводов на каждое нажатие клавиши — это не подсказка, а тормоз.
    return inferStep(card, index);
  }, [
    ops,
    defaultSeamClass,
    aliases,
    pieces,
    bomLines,
    parkPresses,
    index,
    ownZone,
    ownThread,
    ownPress,
  ]);
}

// ── the step editor ──────────────────────────────────────────────────────────────────────────
function OperationLabelPicker({
  index,
  frozen,
  attachment,
}: {
  index: number;
  frozen: boolean;
  /** An «attach label» step: each linked label's attachment is shown as the step's fact (J1). */
  attachment?: boolean;
}) {
  const { control, getValues, setValue } = useFormContext<TechCardFormData>();
  const labels = (useWatch({ control, name: 'garmentLabels' }) ?? []) as FormGarmentLabel[];
  const operations = useWatch({ control, name: 'operations' }) ?? [];
  const bomItems = (useWatch({ control, name: 'bomItems' }) ?? []) as NonNullable<
    TechCardFormData['bomItems']
  >;
  const { materialById } = useLabelStock();
  const selected = (operations[index]?.labelKeys ?? []).filter(Boolean);
  const ownedElsewhere = new Set(
    operations.flatMap((operation, operationIndex) =>
      operationIndex === index ? [] : operation.labelKeys ?? [],
    ),
  );
  // The composition label is drawn in its own block and joins the card on first use, so it is
  // offered here even before its row exists.
  const offered = labels.some((label) => isCompositionLabel(label.key))
    ? labels
    : [...labels, { key: COMPOSITION_LABEL_KEY, lineKey: '' } as FormGarmentLabel];
  const available = offered.filter((label) => {
    const key = label.lineKey?.trim() || '';
    return !key || selected.includes(key) || !ownedElsewhere.has(key);
  });
  const [, setParams] = useSearchParams();
  const toggle = (label: FormGarmentLabel) => {
    const key = ensureLabelLineKey(getValues, setValue, label.key?.trim() || '');
    if (!key) return;
    setValue(
      `operations.${index}.labelKeys`,
      selected.includes(key) ? selected.filter((value) => value !== key) : [...selected, key],
      { shouldDirty: true },
    );
  };

  return (
    <>
      <GroupLabel>labels</GroupLabel>
      {available.length ? (
        <div className='flex flex-wrap gap-2'>
          {available.map((label) => {
            const key = label.lineKey?.trim() || '';
            const kind = label.kind?.trim() || label.key?.trim() || '';
            const name =
              label.key?.trim() || garmentLabelName(garmentLabelKindNames, kind) || 'label';
            const size = labelShownSizeText(label) || labelSizeText(label);
            const material = materialById.get(wireIntOf(labelBomLine(label, bomItems)?.materialId));
            return (
              <Tile
                key={key || label.key}
                name={name}
                sub={size ? `${size} mm` : ''}
                selected={selected.includes(key)}
                pressed={selected.includes(key)}
                media={
                  material ? (
                    <MaterialThumb
                      material={material}
                      size='lg'
                      className='h-16 w-full border-b border-hairline'
                    />
                  ) : (
                    <span className='flex h-16 items-center justify-center border-b border-hairline bg-pageBg'>
                      <LabelShapeIcon label={label} size={48} />
                    </span>
                  )
                }
                className='w-32 p-0 [&>p]:mx-2'
                onClick={frozen ? undefined : () => toggle(label)}
              />
            );
          })}
        </div>
      ) : (
        <Button
          type='button'
          variant='underline'
          size='xs'
          onClick={() =>
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                next.set('tab', 'labels');
                return next;
              },
              { replace: true },
            )
          }
        >
          add labels
        </Button>
      )}
      {attachment && (
        <LabelAttachmentFacts
          labels={linkedLabels(selected, labels)}
          stored={operations[index]?.labelAttachStitch}
        />
      )}
    </>
  );
}

/** «brand · sewn 2 sides · left + right» per linked label; with none, the step's own stored stitch. */
function LabelAttachmentFacts({ labels, stored }: { labels: FormGarmentLabel[]; stored?: string }) {
  if (!labels.length) {
    const text = labelAttachStitchLabel(stored);
    return text ? (
      <Text size='small' variant='label' component='p'>
        {text}
      </Text>
    ) : null;
  }
  return (
    <div className='flex flex-col gap-1'>
      {labels.map((label) => {
        const name =
          label.key?.trim() ||
          garmentLabelName(garmentLabelKindNames, label.kind?.trim() || '') ||
          'label';
        const fact = labelAttachmentFact(label);
        const word = fact.words;
        const notSewn = fact.notSewn;
        return (
          <Text
            key={label.lineKey || label.key}
            size='small'
            variant={!word ? 'error' : notSewn ? 'label' : 'default'}
            component='p'
          >
            {name} · {word || 'no attachment'}
          </Text>
        );
      })}
    </div>
  );
}

function OperationBindingPicker({
  index,
  lines,
  frozen,
  isEditorFrozen,
  articles,
}: {
  index: number;
  lines: BomLine[];
  frozen: boolean;
  isEditorFrozen: () => boolean;
  articles?: ColorwayArticles;
}) {
  const { control, getValues, setValue } = useFormContext<TechCardFormData>();
  const operation = useWatch({ control, name: `operations.${index}` });
  const strips = (useWatch({ control, name: 'cutStrips' }) ?? []) as CutStrip[];
  const pieces = useWatch({ control, name: 'pieces' }) ?? [];
  const sizeIds = (useWatch({ control, name: 'sizeIds' }) ?? []) as number[];
  const baseSizeId = Number(useWatch({ control, name: 'baseSampleSizeId' }) ?? 0);
  const teardownBinding = useBindingStripTeardown();
  const blockedPurposeLineKeys = useMemo(() => {
    const keys = new Set(articles?.bindingBlockedLineKeys ?? []);
    for (const piece of pieces) {
      for (const material of piece.materials ?? []) {
        const key = material.bomLineKey?.trim();
        if (key) keys.add(key);
      }
    }
    return keys;
  }, [articles?.bindingBlockedLineKeys, pieces]);
  const options = useMemo(
    () => bindingBomLines(lines, blockedPurposeLineKeys),
    [blockedPurposeLineKeys, lines],
  );

  const toggle = async (line: BomLine) => {
    if (isEditorFrozen()) return;
    const bomLineKey = line.lineKey?.trim() ?? '';
    if (!bomLineKey) return;
    const currentOperation = getValues(`operations.${index}`);
    const currentStrips = (getValues('cutStrips') ?? []) as CutStrip[];
    const own = bindingStripsOfStep(currentOperation, currentStrips, bomLineKey);

    if (own.length) {
      // The tile is this step's link to the line: unpicking it unlinks the line too.
      if (!(await teardownBinding({ stepIndexes: [index], bomLineKeys: [bomLineKey] }))) return;
      if (isEditorFrozen()) return;
      setValue(
        `operations.${index}.bomLineKeys`,
        (currentOperation?.bomLineKeys ?? []).filter((key) => key !== bomLineKey),
        { shouldDirty: true },
      );
      return;
    }

    const bomLineKeys = (currentOperation?.bomLineKeys ?? []) as string[];
    const material = articles?.materialById.get(wireIntOf(line.materialId));
    const strip = freshBindingStrip({ line, sizeIds, material });
    const lineKey = strip.lineKey?.trim() ?? '';
    if (!lineKey) return;
    setValue('cutStrips', [...currentStrips, strip] as never, { shouldDirty: true });
    setValue(
      `operations.${index}.inputKeys`,
      [...(currentOperation?.inputKeys ?? []).filter((key) => key !== lineKey), lineKey],
      { shouldDirty: true },
    );
    setValue(
      `operations.${index}.bomLineKeys`,
      [...bomLineKeys.filter((key) => key !== bomLineKey), bomLineKey],
      { shouldDirty: true },
    );
  };

  if (!options.length) return null;
  return (
    <>
      <GroupLabel>binding</GroupLabel>
      <div className='flex flex-wrap gap-2'>
        {options.map((line) => {
          const key = line.lineKey?.trim() ?? '';
          const own = bindingStripsOfStep(operation, strips, key);
          const selected = own.length > 0;
          const edges = own.filter((strip) => !!strip.seamKey?.trim()).length;
          const material = articles?.materialById.get(wireIntOf(line.materialId));
          const norm = stepBindingNorm({ operation, strips, line, baseSizeId, material });
          const normText =
            norm.kind === 'metres'
              ? `${norm.m.toFixed(2)} m`
              : norm.kind === 'no_width'
                ? 'no width'
                : 'no pattern';
          const subText = selected
            ? `${edges} ${edges === 1 ? 'edge' : 'edges'} · ${edges ? normText : '—'}`
            : bindingLineSub(line);
          const sub =
            selected && edges > 0 && norm.kind === 'no_width' ? (
              <span className='text-error'>{subText}</span>
            ) : (
              subText
            );
          return (
            <Tile
              key={key}
              name={line.name?.trim() || 'binding'}
              sub={sub}
              selected={selected}
              pressed={selected}
              media={
                material ? (
                  <MaterialThumb
                    material={material}
                    size='lg'
                    className='h-16 w-full border-b border-hairline'
                  />
                ) : (
                  <span className='flex h-16 items-center justify-center overflow-hidden border-b border-hairline bg-pageBg'>
                    <StripTileFace name='tape' qty={1} found={null} className='h-16 w-full' />
                  </span>
                )
              }
              className='w-32 p-0 [&>p]:mx-2'
              onClick={frozen ? undefined : () => void toggle(line)}
            />
          );
        })}
      </div>
    </>
  );
}

function OperationTopstitchThreadPicker({
  index,
  lines,
  frozen,
  articles,
}: {
  index: number;
  lines: BomLine[];
  frozen: boolean;
  articles?: ColorwayArticles;
}) {
  const { control, getValues, setValue } = useFormContext<TechCardFormData>();
  const operation = useWatch({ control, name: `operations.${index}` });
  const ctx = useStepSeams();
  const teardownTopstitch = useTopstitchLineTeardown();
  const options = lines.filter(isTopstitchThreadLine);
  if (!options.length) return null;

  const toggle = (line: BomLine) => {
    const key = line.lineKey?.trim() ?? '';
    if (!key) return;
    const current = getValues(`operations.${index}`);
    const currentKeys = current?.bomLineKeys ?? [];
    const eligibleKeys = new Set(
      options.map((candidate) => candidate.lineKey?.trim()).filter(Boolean),
    );
    if (currentKeys.includes(key)) {
      teardownTopstitch({ stepIndexes: [index], bomLineKeys: [key] });
      setValue(
        `operations.${index}.bomLineKeys`,
        currentKeys.filter((candidate) => candidate !== key),
        { shouldDirty: true },
      );
      return;
    }
    const replaced = currentKeys.filter(
      (candidate) => candidate !== key && eligibleKeys.has(candidate),
    );
    if (replaced.length) {
      teardownTopstitch({ stepIndexes: [index], bomLineKeys: replaced });
    }
    setValue(
      `operations.${index}.bomLineKeys`,
      [...currentKeys.filter((candidate) => !eligibleKeys.has(candidate)), key],
      { shouldDirty: true },
    );
  };

  return (
    <>
      <GroupLabel>thread</GroupLabel>
      <div className='flex flex-wrap gap-2'>
        {options.map((line) => {
          const key = line.lineKey?.trim() ?? '';
          const selected = (operation?.bomLineKeys ?? []).includes(key);
          const count = ((operation?.topstitchLines ?? []) as TopstitchLine[]).filter(
            (topstitchLine) => topstitchLine.bomLineKey === key,
          ).length;
          const norm = cutStripNorm(
            ctx?.techCard?.cutStripNorms,
            key,
            ctx?.techCard?.techCard?.baseSampleSizeId,
          );
          const amount = parseDecimalNumber(norm);
          const sub = selected
            ? `${count} ${count === 1 ? 'line' : 'lines'} · ${!count ? '—' : Number.isFinite(amount) ? `${amount.toFixed(2)} m` : 'no pattern'}`
            : 'thread · topstitch';
          const material = articles?.materialById.get(wireIntOf(line.materialId));
          return (
            <Tile
              key={key}
              name={line.name?.trim() || 'topstitch'}
              sub={sub}
              selected={selected}
              pressed={selected}
              media={
                material ? (
                  <MaterialThumb
                    material={material}
                    size='lg'
                    className='h-16 w-full border-b border-hairline'
                  />
                ) : undefined
              }
              className='w-32 p-0 [&>p]:mx-2'
              onClick={frozen ? undefined : () => toggle(line)}
            />
          );
        })}
      </div>
    </>
  );
}

// The whole sewing spec for ONE step. Remounted (keyed on the field id) whenever the selection
// moves, so the "skip the first run" guards below start clean and selecting a step never dirties
// the form.
function OperationEditor({
  index,
  bomLines,
  pieces,
  pieceShapes,
  previousPieceShapes,
  ghostKeys,
  cloth,
  colorwayArticles,
  pinOptions,
  onInsertAfter,
  onRemove,
  onMarkReviewed,
  onReviewAccepted,
  onFlashPieces,
  onActiveBomChange,
  onDropPiece,
  onReplaceGhost,
  onRemoveGhost,
  mediaUrls,
  serverOperations,
  onEdit,
  isEditorFrozen,
  onStitchEditCapabilitiesChange,
  frozen = false,
  noteSuggested,
  revokeSuggestions,
}: {
  /** Ручка поля операций: отозвать подстановки открытого шага СЕЙЧАС (перед записью каркаса). */
  revokeSuggestions?: { current: (() => void) | null };
  /**
   * «Эту строку сейчас переписала подстановка, а не человек» (зона, нитка, утюг — `shouldDirty:
   * false`). Детектор черновика берёт отпечаток заново и метку не снимает; пачка каркаса на вершине
   * истории принимает значение как своё (ревью Codex P2).
   */
  noteSuggested?: (index: number, field: string, value: unknown) => void;
  // У нитки — ДЕЛЬТА ({ remove?, add? }), а не весь список: ссылку, добавленную рукой рядом
  // с подставленной, подстановка не «покрывает».
  index: number;
  bomLines: BomLine[];
  pieces: PieceRef[];
  /** Контуры деталей карточки — та же карта, что у рельса и у тарелки. */
  pieceShapes: PieceShapeMap;
  /** Контуры с предыдущего листа; null до окончания ленивого разбора или после его отказа. */
  previousPieceShapes: PieceShapeMap;
  /** Детали карточки без единого живого алиаса DXF. */
  ghostKeys: ReadonlySet<string>;
  /**
   * Ткань деталей ПЕРВОГО колорвея — та же карта, что у лотка и у полотна схемы. Здесь она ЧИТАЕТСЯ
   * плиткой состава шага и больше ничем: редактор пишет в форму шаг, а не рецепт.
   */
  cloth?: Map<string, PieceCloth> | null;
  /** Concrete catalog articles used by each colourway for linked BOM lines. */
  colorwayArticles?: ColorwayArticles;
  pinOptions: PickerOption[];
  onInsertAfter: () => void;
  onRemove: () => void;
  onMarkReviewed: () => void;
  onReviewAccepted: () => void;
  onFlashPieces: () => void;
  onActiveBomChange?: (k: string | null) => void;
  onDropPiece: (index: number, lineKey: string) => void;
  /** Заменить призрака во всей карте и перейти к следующей метке. */
  onReplaceGhost: (index: number, ghostKey: string, nextKey: string) => void;
  /** Убрать призрака только из этого шага и перейти к следующей метке. */
  onRemoveGhost: (index: number, ghostKey: string) => void;
  /** Растворение — тот же мутатор, что зовут полотно и схема. */
  /** Адреса операционных снимков; форма возит только media_id. */
  mediaUrls?: Map<number, string>;
  /** Saved read-only quantities; the form deliberately does not own or save them. */
  serverOperations?: readonly common_TechCardOperation[];
  /**
   * Шаг ИЗМЕНЁН редактором. Сегодня зовут только писатели полосы снимков: их приёмная модалка и
   * холст выносок живут в порталах, и сброс записи отмены по `focusin` секции дока их не видит.
   * Остальные поля редактора — обычные инпуты внутри дока, фокус в них есть, но прикрытие
   * разметкой не контракт: новый писатель, ушедший в портал, обязан позвать это же.
   */
  onEdit?: () => void;
  /** Synchronous half of the effective frozen state, used after destructive awaits. */
  isEditorFrozen: () => boolean;
  /** Publishes navigation-only stitch targets owned by this exact editor instance. */
  onStitchEditCapabilitiesChange?: (
    capabilities: PatternImportDxfPhaseECadWorkbenchStitchEditCapabilitiesV1 | null,
  ) => void;
  /** Карточка выпущена: снимки и выноски читаются, но не правятся. */
  frozen?: boolean;
}) {
  const form = useFormContext<TechCardFormData>();
  const { control, getValues, setValue } = form;
  const stitchEditorRootRef = useRef<HTMLDivElement>(null);
  const teardownBinding = useBindingStripTeardown();
  const teardownTopstitch = useTopstitchLineTeardown();
  const unlinkSeams = useStepSeamUnlink();
  const cutStrips = (useWatch({ control, name: 'cutStrips' }) ?? []) as CutStrip[];
  const cutLineKeys = new Set(
    cutStrips.map((strip) => strip.bomLineKey?.trim() ?? '').filter(Boolean),
  );
  const opNumber = (index + 1) * 10;
  const storedOperationNumber = (useWatch({
    control,
    name: `operations.${index}.operationNumber`,
  }) ?? opNumber) as number;
  const opType = (useWatch({ control, name: `operations.${index}.operationType` }) ?? '') as string;
  const review = (useWatch({ control, name: `operations.${index}.review` }) ?? '') as string;
  const draft = !!useWatch({ control, name: `operations.${index}.draft` });
  const calloutNumber = (useWatch({ control, name: `operations.${index}.calloutNumber` }) ??
    0) as number;
  const [addingMaterial, setAddingMaterial] = useState(false);
  const [over, setOver] = useState(false);
  const [seamPicker, setSeamPicker] = useState<SeamPickerRequest | null>(null);
  useEffect(() => {
    if (!frozen) return;
    setSeamPicker(null);
    setAddingMaterial(false);
  }, [frozen]);

  // The overrides fold. Open when the step already differs — a folded panel hiding a value the
  // operator set is worse than an open one showing nothing.
  const zoneValue = (useWatch({ control, name: `operations.${index}.zone` }) ?? '') as string;
  const noteValue = (useWatch({ control, name: `operations.${index}.note` }) ?? '') as string;
  const seamClass = (useWatch({ control, name: `operations.${index}.seamClass` }) ??
    NONE_SEAM_CLASS) as string;
  const seamKind = (
    (useWatch({ control, name: `operations.${index}.seamKind` }) ?? '') as string
  ).trim();
  const cardSeamClass = (useWatch({
    control,
    name: 'construction.defaultSeamClass',
  }) ?? NONE_SEAM_CLASS) as string;
  const effectiveSeam = effectiveSeamClass(seamClass, cardSeamClass);
  const seamAllowanceMm = (useWatch({ control, name: `operations.${index}.seamAllowanceMm` }) ??
    '') as string;
  const stitchesPerCm = (useWatch({ control, name: `operations.${index}.stitchesPerCm` }) ??
    '') as string;
  const topstitchMode = (useWatch({ control, name: `operations.${index}.topstitchMode` }) ??
    NONE_TOPSTITCH) as string;
  // Отступ и число рядов ЧИТАЮТСЯ, а не только пишутся: они уехали в зону свойств вида, а её
  // счётчик и гейт показа обязаны видеть заполненное значение — иначе шаг с шестью миллиметрами
  // отстрочки отрисовался бы как «ничего не названо».
  const topstitchWidthMm = (useWatch({ control, name: `operations.${index}.topstitchWidthMm` }) ??
    '') as string;
  const topstitchRows = (useWatch({ control, name: `operations.${index}.topstitchRows` }) ??
    0) as number;
  const attachmentKind = (useWatch({ control, name: `operations.${index}.attachmentKind` }) ??
    NONE_ATTACHMENT) as string;
  // Watched, not merely written: «set as card profile» has to know whether a size is pinned to the
  // foot before it may move the foot into the park (see machineTakes — clearing the kind out from
  // under a size would trip the effect below and silently delete the number).
  const attachmentSizeMm = (useWatch({ control, name: `operations.${index}.attachmentSizeMm` }) ??
    '') as string;

  // --- the two equipment axes (0306) --------------------------------------------------------
  // «На чём» the step is done. machineType / pressEquipment are REQUIRED by their step type and sit
  // in the core grid beside the type; everything else below is an override whose blank means
  // «inherit», and lives in the fold with the rest of the overrides.
  const machineType = (useWatch({ control, name: `operations.${index}.machineType` }) ??
    NONE_MACHINE) as string;
  const machineProfileKey = (useWatch({ control, name: `operations.${index}.machineProfileKey` }) ??
    '') as string;
  const threadCount = (useWatch({ control, name: `operations.${index}.threadCount` }) ??
    0) as number;
  const needleType = (useWatch({ control, name: `operations.${index}.needleType` }) ??
    NONE_NEEDLE) as string;
  const needleSizeNm = (useWatch({ control, name: `operations.${index}.needleSizeNm` }) ??
    0) as number;
  const threadTension = (useWatch({ control, name: `operations.${index}.threadTension` }) ??
    NONE_TENSION) as string;
  const threadTensionNote = (useWatch({ control, name: `operations.${index}.threadTensionNote` }) ??
    '') as string;
  const stitchWidthMm = (useWatch({ control, name: `operations.${index}.stitchWidthMm` }) ??
    '') as string;
  const pressEquipment = (useWatch({ control, name: `operations.${index}.pressEquipment` }) ??
    NONE_PRESS_EQUIPMENT) as string;
  const pressProfileKey = (useWatch({ control, name: `operations.${index}.pressProfileKey` }) ??
    '') as string;
  const pressTemperatureC = (useWatch({ control, name: `operations.${index}.pressTemperatureC` }) ??
    0) as number;
  const pressDwellSec = (useWatch({ control, name: `operations.${index}.pressDwellSec` }) ??
    0) as number;
  const pressPressureNCm2 = (useWatch({
    control,
    name: `operations.${index}.pressPressureNCm2`,
  }) ?? '') as string;
  // `undefined` is a VALUE here, not a missing read — see the tri-state control below.
  const pressSteam = useWatch({ control, name: `operations.${index}.pressSteam` }) as
    | boolean
    | undefined;
  const pressCloth = (useWatch({ control, name: `operations.${index}.pressCloth` }) ??
    NONE_PRESS_CLOTH) as string;

  // --- ВИДЫ ОПЕРАЦИЙ (0324): тридцать два факта девяти новых глаголов -------------------------
  // По одному `useWatch` на поле, как и у двух осей выше. Не «на всякий случай»: каждое из этих
  // значений читают счётчик фолда (пилюля решает, ОТКРЫТЬ ли аккордеон на монтировании — заполненный
  // факт за закрытой створкой равносилен потерянному) и правила показа соседей.
  const needleCount = (useWatch({ control, name: `operations.${index}.needleCount` }) ??
    0) as number;
  const needleGaugeMm = (useWatch({ control, name: `operations.${index}.needleGaugeMm` }) ??
    '') as string;
  const seamSecuring = (useWatch({ control, name: `operations.${index}.seamSecuring` }) ??
    NONE_SEAM_SECURING) as string;
  const rowSpacingMm = (useWatch({ control, name: `operations.${index}.rowSpacingMm` }) ??
    '') as string;
  const fullnessRatio = (useWatch({ control, name: `operations.${index}.fullnessRatio` }) ??
    '') as string;
  const placementCount = (useWatch({ control, name: `operations.${index}.placementCount` }) ??
    0) as number;
  const pitchMm = (useWatch({ control, name: `operations.${index}.pitchMm` }) ?? '') as string;
  const attachMethod = (useWatch({ control, name: `operations.${index}.attachMethod` }) ??
    NONE_ATTACH_METHOD) as string;
  const holePrep = (useWatch({ control, name: `operations.${index}.holePrep` }) ??
    NONE_HOLE_PREP) as string;
  const reinforcement = (useWatch({ control, name: `operations.${index}.reinforcement` }) ??
    NONE_REINFORCEMENT) as string;
  const foldbackMm = (useWatch({ control, name: `operations.${index}.foldbackMm` }) ??
    '') as string;
  const cycleStitchCount = (useWatch({ control, name: `operations.${index}.cycleStitchCount` }) ??
    0) as number;
  const printMethod = (useWatch({ control, name: `operations.${index}.printMethod` }) ??
    NONE_PRINT_METHOD) as string;
  const peelMode = (useWatch({ control, name: `operations.${index}.peelMode` }) ??
    NONE_PEEL_MODE) as string;
  const secondPressSec = (useWatch({ control, name: `operations.${index}.secondPressSec` }) ??
    0) as number;
  const airTemperatureC = (useWatch({ control, name: `operations.${index}.airTemperatureC` }) ??
    0) as number;
  const feedSpeedMMin = (useWatch({ control, name: `operations.${index}.feedSpeedMMin` }) ??
    '') as string;
  const trimAction = (useWatch({ control, name: `operations.${index}.trimAction` }) ??
    NONE_TRIM_ACTION) as string;
  const residualAllowanceMm = (useWatch({
    control,
    name: `operations.${index}.residualAllowanceMm`,
  }) ?? '') as string;
  const residualTailMaxMm = (useWatch({
    control,
    name: `operations.${index}.residualTailMaxMm`,
  }) ?? '') as string;
  const pressAction = (useWatch({ control, name: `operations.${index}.pressAction` }) ??
    NONE_PRESS_ACTION) as string;
  const pressToward = (useWatch({ control, name: `operations.${index}.pressToward` }) ??
    NONE_PRESS_TOWARD) as string;
  const cleaningKind = (useWatch({ control, name: `operations.${index}.cleaningKind` }) ??
    NONE_CLEANING_KIND) as string;
  const coverageMode = (useWatch({ control, name: `operations.${index}.coverageMode` }) ??
    NONE_COVERAGE_MODE) as string;
  const wetProcessKind = (useWatch({ control, name: `operations.${index}.wetProcessKind` }) ??
    NONE_WET_PROCESS) as string;
  const buttonholeStyle = (useWatch({ control, name: `operations.${index}.buttonholeStyle` }) ??
    NONE_BUTTONHOLE_STYLE) as string;
  const cutLengthMm = (useWatch({ control, name: `operations.${index}.cutLengthMm` }) ??
    '') as string;
  const buttonholeOrientation = (useWatch({
    control,
    name: `operations.${index}.buttonholeOrientation`,
  }) ?? NONE_BUTTONHOLE_ORIENTATION) as string;
  const bartackLengthMm = (useWatch({ control, name: `operations.${index}.bartackLengthMm` }) ??
    '') as string;
  const attachPattern = (useWatch({ control, name: `operations.${index}.attachPattern` }) ??
    NONE_ATTACH_PATTERN) as string;
  const buttonHoles = (useWatch({ control, name: `operations.${index}.buttonHoles` }) ??
    0) as number;
  const zipperApplication = (useWatch({ control, name: `operations.${index}.zipperApplication` }) ??
    NONE_ZIPPER_APPLICATION) as string;
  const bindingStyle = (useWatch({ control, name: `operations.${index}.bindingStyle` }) ??
    NONE_BINDING_STYLE) as string;
  const labelAttachStitch = (useWatch({ control, name: `operations.${index}.labelAttachStitch` }) ??
    NONE_LABEL_ATTACH) as string;

  // --- ОСЬ «РАБОТА» ШАГА, ПРОЧИТАННАЯ ДО ГЕЙТОВ ------------------------------------------------
  //
  // ЧИТАЕТСЯ ЗДЕСЬ, А НЕ У ПИКЕРА (он ниже, и до 0331 значение жило там), ПОТОМУ ЧТО ЕЁ СПРАШИВАЮТ
  // ГЕЙТЫ ПОЛЕЙ. Работа отвечает на вопрос «несёт ли шаг это поле» наравне с машинкой: длина
  // прорези законна на зигзаге ровно потому, что работа названа. Гейт, который работы не видит,
  // прячет поле, которое сервер ТРЕБУЕТ, — и владелец получает отказ на контроле, которого нет на
  // экране. Второго чтения нет и быть не может: `const` ниже по телу компилятор бы и не отдал.
  const workValue = (
    (useWatch({ control, name: `operations.${index}.work` }) ?? '') as string
  ).trim();
  const workVariant = (
    (useWatch({ control, name: `operations.${index}.workVariant` }) ?? '') as string
  ).trim();
  // КАТАЛОГ ЧИТАЕТСЯ ТУТ ЖЕ, И РОВНО ПО ТОМУ ЖЕ ДОВОДУ, ЧТО СТРОКОЙ ВЫШЕ. До R8 он жил у пикера
  // (ниже по телу), но ЯРЛЫК длины прорези спрашивает не только сам токен, а и то, знаком ли он
  // каталогу: работа новее бандла — это не петля, и назвать её петлёй значит соврать. Пикер берёт
  // ту же переменную там, где стоял его собственный вызов, — второго обращения к сети нет, ключ
  // запроса один на приложение.
  const { catalog: workCatalog, refresh: refreshCatalog } = useOperationWorkCatalog();

  const isMachineStep = isMachineType(opType);
  const isPressStep = isPressType(opType);

  // --- ЧТО ЭТОТ ГЛАГОЛ ВООБЩЕ НЕСЁТ (0324) ---------------------------------------------------
  //
  // ДВА РАЗНЫХ ВОПРОСА, И ИХ НЕЛЬЗЯ ПУТАТЬ. `isPressStep` отвечает «шаг ЕСТЬ ВТО», из чего следует
  // ОБЯЗАТЕЛЬНОСТЬ пикера оборудования, — и печать в этот список намеренно не входит.
  // `ownsBlock('pressSettings')` отвечает «шагу МОЖНО дать настройки пресса»: термотрансфер
  // прижимают температурой, выдержкой и силиконовой бумагой, не будучи ВТО-шагом. Ниже стоит
  // второй — и стоит ВЕЗДЕ, где спрашивают про ВТО-поля: рендер блока «pressing mode», счётчик
  // створки и очистка скрытого. Разойдись хоть один — и получится либо факт печатного шага,
  // стёртый при первом же открытии, либо контрол, чьё значение выбрасывает маппер.
  //
  // ГРАВИРОВКА В ЭТОТ ГЕЙТ НЕ ДОПИСАНА, И ЭТО РЕШЕНИЕ, А НЕ ЗАБЫВЧИВОСТЬ. Схема отвергает все
  // семь ВТО-полей при `laser_engrave` — у лазера нет ни носителя, ни плиты, — но отказ она ставит
  // НА КАЖДОЕ ПОЛЕ ОТДЕЛЬНО и предлагает два равных выхода: «очисти настройки прижима ИЛИ выбери
  // другой метод печати». Оба требуют, чтобы числа были на экране. Соседний `showPrint` при
  // гравировке гаснет — но гаснет ВМЕСТЕ СО СВОЕЙ ОЧИСТКОЙ, а очистка ВТО-полей стоит на
  // `ownsPressSettings` без метода: погасив здесь один рендер, мы получили бы живые невидимые
  // значения и отказ на контроле, которого нет на экране. Дописать же метод и в очистку значит
  // молча стирать 160 °C, ключ профиля и силиконовую бумагу от одного промаха в селекте метода —
  // после чего второй выход, «верни метод», уже ничего не вернёт. Печать берёт пресс взаймы: она
  // не обязана терять его настройки, пока идёт спор о том, чем наносят.
  const ownsBlock = (b: Parameters<typeof stepTypeOwnsBlock>[1]) => stepTypeOwnsBlock(opType, b);
  const ownsPressSettings = ownsBlock('pressSettings');
  // ЯВНЫЙ тип машины — тот, что назван НА ШАГЕ. Разрешённый через профиль не засчитывается ни
  // здесь, ни в маппере, ни на сервере: профиль можно перенаправить на другую машинку, не тронув
  // ни одного шага, и правило, стоящее на разрешённой лестнице, поменяло бы смысл сохранённых
  // карточек задним числом.
  const onMachine = (...tokens: string[]) => isMachineStep && tokens.includes(machineType);
  const isHardwareStep = opType === 'TECH_CARD_OPERATION_TYPE_HARDWARE_SET';
  const onCycleMachine = onMachine(...CYCLE_MACHINES);
  const isWeldStep = isMachineStep && isWeldMachineType(machineType);
  const isLaserPrint = printMethod === LASER_ENGRAVE;
  // Семейства ровно в том виде, в каком их принимает сервер: гейт глагола И, где он есть, гейт
  // явной машинки. Ими гейтится ВСЁ — рендер, очистка скрытого и счётчик фолда, — потому что три
  // разных ответа на «несёт ли шаг это поле» и есть тот дефект, от которого карточка отказывается
  // сохраняться, показывая ошибку на контроле, которого нет на экране.
  const showStitching = ownsBlock('stitching');
  // ИГЛА И РЯДЫ СТРОЧКИ — НЕ У СВАРОЧНОЙ МАШИНЫ. Собственный гейт S-блока — «это машинный шаг», а
  // сварочная машина машинная; без этой строки открытая зона рисовала на ультразвуке число игл,
  // калибр, закрепку и шаг между рядами — четыре контрола, значения которых уезжают на провод, а
  // сервер отвергает их ПО ИМЕНИ («у сварочной машины нет ни иглы, ни нитки»), отказывая вместе с
  // ними ВСЕЙ карточкой. Дефект был и до пикера, но пикер довёл до него в один клик.
  //
  // ПОСАДКА (`fullnessRatio`) ОСТАЁТСЯ, И ЭТО НЕ НЕДОСМОТР: сервер разрешает её на сварке
  // СОЗНАТЕЛЬНО — посадка есть соотношение длин слоёв при ПОДАЧЕ, свойство подачи, а не иглы, и
  // сварочная машина слои подаёт (у неё на то и `feed_speed_m_min`). Шов этикетки тоже остаётся:
  // машинного гейта у него нет вовсе.
  const showNeedleFacts = showStitching && !isWeldStep;
  const showPlacement = ownsBlock('placement');
  const showHardware = ownsBlock('hardware') && (isHardwareStep || onCycleMachine);
  const showPrint = ownsBlock('print') && !isLaserPrint;
  const showWeld = ownsBlock('weld') && isWeldStep;
  const showTrim = ownsBlock('trim');
  const showThreadTrim = ownsBlock('threadTrim');
  // G — ПОД-ГЛАГОЛ ВТО. Гейт СВОЙ, а не `ownsPressSettings`: тот отвечает «шагу можно дать
  // настройки пресса» и включает дублирование и печать, а под-глагол сервер на них отвергает по
  // имени. И НЕ `isPressStep`: разутюжка — глагол `PRESS_OPEN`, который сам и есть ответ, а
  // второй его записью (`PRESS_OPEN` + `open`) форма родила бы два написания одного факта — два
  // разных кортежа в проекции дайджеста секции. Дублирование сюда не входит по контракту.
  const showPressAction = opType === 'TECH_CARD_OPERATION_TYPE_PRESS';
  // НАПРАВЛЕНИЕ — ТОЛЬКО У «ЗАУТЮЖИТЬ». При остальных приёмах припуск никуда не укладывается:
  // контрол там не «необязателен», он бессмыслен, и сервер отвергает поле по имени.
  const showPressToward = showPressAction && pressAction === PRESS_TO_ONE_SIDE;
  // ПРОРЕЗЬ ОБМЁТЫВАЕТ НЕ ТОЛЬКО ПЕТЕЛЬНЫЙ АВТОМАТ (0331), И СПРАШИВАТЬ ОБ ЭТОМ ОБЯЗАНЫ ОБА ЭТАЖА
  // ГЕЙТА. Владелец просил «прорезь под пояс, обмётанную зигзагом»; 0331 завела такую работу, и на
  // зигзаге ЛОЖЕН был внешний гейт тоже — блока не было вовсе, так что чинить один внутренний
  // `showCutLength` значило бы чинить половину. Список четырёх машинок при этом не тронут: у
  // закрепки, пуговицы и молнии второго входа нет, и расширить их заодно значило бы показать
  // контрол, который сервер отвергает по имени.
  const isSlitOvercast = workValue === SLIT_OVERCAST_WORK;
  const showFastening =
    ownsBlock('fastening') &&
    (isSlitOvercast ||
      onMachine(BUTTONHOLE_MACHINE, BARTACK_MACHINE, BUTTON_ATTACH_MACHINE, ZIPPER_MACHINE));
  // ВТОРОЙ ЭТАЖ ТЕХ ЖЕ ГЕЙТОВ — правила ВНУТРИ семейства, у которых свой контрол. До Ф4 они
  // стояли переписанными в трёх местах (рендер, очистка скрытого, счётчик), и разъезд любых двух
  // давал либо невидимое значение, либо стёртое. Теперь они названы ОДИН раз и читаются всеми:
  // рендером, полосой остатков и счётчиками.
  const showTopstitch =
    isMachineStep ||
    topstitchMode !== NONE_TOPSTITCH ||
    topstitchWidthMm.trim() !== '' ||
    topstitchRows > 0;
  const showTopstitchWidth = showTopstitch && topstitchModeTakesWidth(topstitchMode);
  const showNeedleGauge = showNeedleFacts && needleCount >= 2;
  // A step on the binding machine is a binding step even before its class says «bound»: the
  // binding tiles are the only control that writes that class, so gating them on it alone left
  // the «Bind / tape edge» kind (which writes the machine, not the class) showing join tiles.
  const showBindingStyle =
    showStitching && (effectiveSeam === BOUND_SEAM_CLASS || onMachine(BINDING_MACHINE));
  const showPitch = showPlacement && placementCount >= 2;
  const showFoldback = showHardware && isHardwareStep && attachMethod === THREADED_HARDWARE;
  const showAirTemperature = showWeld && onMachine(SEAM_TAPING);
  const showButtonhole = showFastening && onMachine(BUTTONHOLE_MACHINE);
  // ДЛИНА ПРОРЕЗИ — ЕДИНСТВЕННОЕ ПОЛЕ СЕМЕЙСТВА С ДВУМЯ ВХОДАМИ, и потому у неё СВОЙ гейт, а не
  // общий `showButtonhole`. Дословное зеркало сервера (`workAcceptsCutLength` рядом с
  // `machineIsOneOf(machineButtonhole)`): стиль петли и её направление остаются фактами ПЕТЕЛЬНОЙ
  // МАШИНЫ — сервер отвергает их по имени на любой другой, — а длина описывает саму РАБОТУ, и
  // работа называет её на зигзаге тоже.
  const showCutLength = showFastening && (isSlitOvercast || onMachine(BUTTONHOLE_MACHINE));
  // ЯРЛЫК НАЗЫВАЕТ ТО, ЧТО РЕЖУТ, И ПОЭТОМУ ОН НЕ ОДИН. На шаге прорези «buttonhole cut» — ложь:
  // петли там нет, есть разрез под пояс. У каждого входа своё имя, и общего слова у них не
  // нашлось: «cut length» не говорит НИ ЧЕГО о том, что режут, а поле именно об этом. Подпись
  // читается ещё и полосой остатков — там она обязана быть той же самой, иначе человек ищет на
  // экране слово, которого на нём нет.
  //
  // САМО СЛОВО СЧИТАЕТ `cutLengthNoun`, И СЧИТАЕТ ЕГО ОДИН РАЗ НА КЛИЕНТ. Тернарник, стоявший
  // здесь литералами, был ПЕРВОЙ из двух копий: вторая жила в составителе фраз печатного листа и
  // говорила «buttonhole» всегда, — экран после 0331 звал поле «slit cut», а в цех продолжала
  // уезжать бумага со словом «петля». Общая лестница ещё и добавляет ступень, которой у тернарника
  // быть не могло: работу, КАТАЛОГУ НЕЗНАКОМУЮ (токен новее бандла — обычное состояние между
  // выкаткой бэка и клиента), она называет токеном вместо того, чтобы выдать за петлю.
  const cutLengthLabel = `${cutLengthNoun(workCatalog, workValue)} cut, mm`;
  const showBartack = showFastening && onMachine(BUTTONHOLE_MACHINE, BARTACK_MACHINE);
  const showAttachPattern = showFastening && onMachine(BUTTON_ATTACH_MACHINE);
  const showZipper = showFastening && onMachine(ZIPPER_MACHINE);
  // Обязательный вопрос глагола — один на глагол, и его текущее значение нужно пикеру, чтобы
  // токен новее этого бандла не превратился в пустой триггер (см. stepEnumOptions).
  const stepDiscriminator = STEP_DISCRIMINATORS[opType as common_TechCardOperationType];
  const discriminatorValue = stepDiscriminator
    ? (
        {
          attachMethod,
          printMethod,
          trimAction,
          cleaningKind,
          coverageMode,
          wetProcessKind,
        } as Record<string, string>
      )[stepDiscriminator.field] ?? ''
    : '';

  // The sewing overrides, counted apart from the equipment ones: a ВТО step has no seam class and
  // no stitch density, so on those steps this half of the fold is hidden — but ONLY while it is
  // empty. A value that exists is shown wherever it is, because a hidden number still prints on the
  // tech pack and still moves the section digest, and the operator is the one who decides it goes.
  //
  // ОТСТРОЧКИ ЗДЕСЬ БОЛЬШЕ НЕТ, И ЭТО НЕ ПОТЕРЯ. Режим, отступ и число рядов уехали в ЗОНУ СВОЙСТВ
  // ВИДА — они стоят на виду, — а эта пилюля считает то, что створка ПРЯЧЕТ, и обязана считать
  // ровно это: «differs from standard: 1» над створкой, в которой нечего смотреть, учит не читать
  // счётчик вовсе.
  const sewingOverrideCount = [
    seamClass !== NONE_SEAM_CLASS,
    seamAllowanceMm.trim() !== '',
    stitchesPerCm.trim() !== '',
    attachmentKind !== NONE_ATTACHMENT,
  ].filter(Boolean).length;
  // Шов и плотность прячутся у ВТО-шага — но ТОЛЬКО пока он их не несёт: значение, которое ЕСТЬ,
  // показывается там, где оно есть. Тот же ответ, что у полосы остатков, и потому предикат один.
  const showSewingOverrides = !isPressStep || sewingOverrideCount > 0;
  const showAttachmentSize =
    showSewingOverrides &&
    attachmentKind !== NONE_ATTACHMENT &&
    attachmentKind !== 'TECH_CARD_ATTACHMENT_KIND_NONE';
  // Дискриминатор глагола рисуется РОВНО ОДИН на шаг — тот, что назвала таблица STEP_DISCRIMINATORS.
  // Значит и «показан ли контрол» у всех шести — это один вопрос к ней, а не шесть сравнений
  // глагола, разложенных по коду.
  const showsDiscriminator = (field: string) => stepDiscriminator?.field === field;

  // --- ОДНА ТАБЛИЦА СОСТОЯНИЙ ПОЛЕЙ ШАГА ------------------------------------------------------
  //
  // Каждая строка отвечает на два вопроса сразу: ПОКАЗАН ЛИ контрол этого поля (тот же предикат,
  // что рисует блок) и ЗАПОЛНЕНО ЛИ значение. Из одной таблицы выводятся ОБА потребителя:
  //   • пилюля зоны свойств — сколько фактов вида НАЗВАНО (показано И заполнено);
  //   • полоса остатков — что заполнено, но НЕ показано.
  // Второй список полей здесь был бы пятой копией правил и разъехался бы с первым молча — ровно
  // на новом поле следующей волны, которое допишут в одно место из двух.
  //
  // ТРИ ДИСЦИПЛИНЫ ПУСТОТЫ НЕ СМЕШИВАЮТСЯ (`discipline`): у enum'а пусто это токен `*_UNKNOWN`, у
  // целого — 0, у децимала — пустая строка. Различающий тег нужен не для красоты: по нему
  // `clearResidueField` выбирает, ЧЕМ стереть поле, и поле, переехавшее из одной дисциплины в
  // другую, роняет сборку здесь, а не пишет '' в int.
  //
  // ШЕСТЬ ДИСКРИМИНАТОРОВ ГЛАГОЛА (`kind: false`) в пилюлю не входят — они стоят в ядре сетки
  // рядом с пикером вида, — но в таблице ЕСТЬ: на чужом глаголе они такие же остатки, как всё
  // прочее, и полоса обязана их показывать.
  const stepFields: StepFieldState[] = [
    enumState('machineType', 'machine', machineType, NONE_MACHINE, machineTypeLabel, isMachineStep),
    keyState('machineProfileKey', 'machine profile', machineProfileKey, isMachineStep),
    intState('threadCount', 'threads', threadCount, isMachineStep),
    enumState(
      'needleType',
      'needle point',
      needleType,
      NONE_NEEDLE,
      needleTypeLabel,
      isMachineStep,
    ),
    intState('needleSizeNm', 'needle size, Nm', needleSizeNm, isMachineStep),
    enumState(
      'threadTension',
      'thread tension',
      threadTension,
      NONE_TENSION,
      threadTensionLabel,
      isMachineStep,
    ),
    textState('threadTensionNote', 'tension note', threadTensionNote, isMachineStep),
    textState('stitchWidthMm', 'stitch width, mm', stitchWidthMm, isMachineStep),
    // ПИКЕР ОБОРУДОВАНИЯ СТОИТ НА `isPressStep`, А БЛОК НАСТРОЕК — НА `ownsPressSettings`: у
    // печати настройки пресса есть, а пикера нет (она берёт термопресс взаймы). Здесь стоят оба
    // предиката, каждый на своём поле, — сложить их значило бы либо спрятать чужое, либо
    // объявить остатком то, что человек прямо сейчас редактирует.
    enumState(
      'pressEquipment',
      'equipment',
      pressEquipment,
      NONE_PRESS_EQUIPMENT,
      pressEquipmentLabel,
      isPressStep,
    ),
    keyState('pressProfileKey', 'press profile', pressProfileKey, ownsPressSettings),
    intState('pressTemperatureC', 'temperature, °C', pressTemperatureC, ownsPressSettings),
    intState('pressDwellSec', 'dwell, sec', pressDwellSec, ownsPressSettings),
    textState('pressPressureNCm2', 'pressure, N/cm²', pressPressureNCm2, ownsPressSettings),
    steamState(pressSteam, ownsPressSettings),
    enumState(
      'pressCloth',
      'press cloth',
      pressCloth,
      NONE_PRESS_CLOTH,
      pressClothLabel,
      ownsPressSettings,
    ),
    textState('attachmentSizeMm', 'attachment size, mm', attachmentSizeMm, showAttachmentSize),
    // ШОВ И ПЛОТНОСТЬ (ревью шва Ф4+Ф5+Ф7). Четвёрка «seam & stitch» прячется у ВТО-шага, пока он
    // её не несёт. UNKNOWN у класса шва законно наследует стандарт карточки даже при названном
    // topstitch mode; сам mode открывает секцию и даёт контролу свой именованный путь ошибки.
    enumState(
      'seamClass',
      'seam class',
      seamClass,
      NONE_SEAM_CLASS,
      seamClassText,
      showSewingOverrides,
    ),
    textState('seamAllowanceMm', 'seam allowance, mm', seamAllowanceMm, showSewingOverrides),
    textState('stitchesPerCm', 'stitches / cm', stitchesPerCm, showSewingOverrides),
    enumState(
      'attachmentKind',
      'attachment',
      attachmentKind,
      NONE_ATTACHMENT,
      attachmentKindLabel,
      showSewingOverrides,
    ),
    // отстрочка
    enumState(
      'topstitchMode',
      'topstitch',
      topstitchMode,
      NONE_TOPSTITCH,
      topstitchModeText,
      showTopstitch,
    ),
    textState(
      'topstitchWidthMm',
      topstitchWidthLabel(topstitchMode),
      topstitchWidthMm,
      showTopstitchWidth,
    ),
    intState('topstitchRows', 'rows of topstitching', topstitchRows, showTopstitchWidth),
    // S — строчка
    intState('needleCount', 'needles', needleCount, showNeedleFacts),
    textState('needleGaugeMm', 'gauge between needles, mm', needleGaugeMm, showNeedleGauge),
    enumState(
      'seamSecuring',
      'securing',
      seamSecuring,
      NONE_SEAM_SECURING,
      seamSecuringLabel,
      showNeedleFacts,
    ),
    textState('rowSpacingMm', 'spacing between stitch rows, mm', rowSpacingMm, showNeedleFacts),
    textState('fullnessRatio', 'ease / gathering, ratio', fullnessRatio, showStitching),
    enumState(
      'bindingStyle',
      'binding fold',
      bindingStyle,
      NONE_BINDING_STYLE,
      bindingStyleLabel,
      showBindingStyle,
    ),
    enumState(
      'labelAttachStitch',
      'label stitched',
      labelAttachStitch,
      NONE_LABEL_ATTACH,
      labelAttachStitchLabel,
      showStitching,
    ),
    // PL — повторы
    intState('placementCount', 'repeats', placementCount, showPlacement),
    textState('pitchMm', 'pitch, mm', pitchMm, showPitch),
    // H — фурнитура
    enumState(
      'attachMethod',
      'held on by',
      attachMethod,
      NONE_ATTACH_METHOD,
      hardwareAttachMethodLabel,
      showsDiscriminator('attachMethod'),
    ),
    enumState('holePrep', 'hole prep', holePrep, NONE_HOLE_PREP, holePrepLabel, showHardware),
    enumState(
      'reinforcement',
      'reinforcement',
      reinforcement,
      NONE_REINFORCEMENT,
      reinforcementLabel,
      showHardware,
    ),
    intState('cycleStitchCount', 'cycle stitches', cycleStitchCount, showHardware),
    textState('foldbackMm', 'webbing foldback, mm', foldbackMm, showFoldback),
    // P — печать
    enumState(
      'printMethod',
      'print method',
      printMethod,
      NONE_PRINT_METHOD,
      printMethodLabel,
      showsDiscriminator('printMethod'),
    ),
    enumState('peelMode', 'peel', peelMode, NONE_PEEL_MODE, peelModeLabel, showPrint),
    intState('secondPressSec', 'second press, sec', secondPressSec, showPrint),
    // W — сварка
    intState('airTemperatureC', 'hot air, °C', airTemperatureC, showAirTemperature),
    textState('feedSpeedMMin', 'feed speed, m/min', feedSpeedMMin, showWeld),
    // T / F / C / Q / WP
    enumState(
      'trimAction',
      'cut',
      trimAction,
      NONE_TRIM_ACTION,
      trimActionLabel,
      showsDiscriminator('trimAction'),
    ),
    textState('residualAllowanceMm', 'allowance left, mm', residualAllowanceMm, showTrim),
    textState('residualTailMaxMm', 'longest tail, mm', residualTailMaxMm, showThreadTrim),
    enumState(
      'cleaningKind',
      'clean off',
      cleaningKind,
      NONE_CLEANING_KIND,
      cleaningKindLabel,
      showsDiscriminator('cleaningKind'),
    ),
    enumState(
      'coverageMode',
      'coverage',
      coverageMode,
      NONE_COVERAGE_MODE,
      inspectCoverageLabel,
      showsDiscriminator('coverageMode'),
    ),
    enumState(
      'wetProcessKind',
      'bath',
      wetProcessKind,
      NONE_WET_PROCESS,
      wetProcessKindLabel,
      showsDiscriminator('wetProcessKind'),
    ),
    // FA — петли, закрепки, пуговицы, молнии
    enumState(
      'buttonholeStyle',
      'buttonhole shape',
      buttonholeStyle,
      NONE_BUTTONHOLE_STYLE,
      itemLabel(BUTTONHOLE_STYLE_ITEMS),
      showButtonhole,
    ),
    textState('cutLengthMm', cutLengthLabel, cutLengthMm, showCutLength),
    enumState(
      'buttonholeOrientation',
      'buttonhole direction',
      buttonholeOrientation,
      NONE_BUTTONHOLE_ORIENTATION,
      itemLabel(BUTTONHOLE_ORIENTATION_ITEMS),
      showButtonhole,
    ),
    textState('bartackLengthMm', 'bartack length, mm', bartackLengthMm, showBartack),
    enumState(
      'attachPattern',
      'button pattern',
      attachPattern,
      NONE_ATTACH_PATTERN,
      (v) => buttonAttachPatternLabel(v, buttonHoles),
      showAttachPattern,
    ),
    enumState(
      'zipperApplication',
      'zip application',
      zipperApplication,
      NONE_ZIPPER_APPLICATION,
      zipperApplicationLabel,
      showZipper,
    ),
    // G — ВТО
    enumState(
      'pressAction',
      'press action',
      pressAction,
      NONE_PRESS_ACTION,
      pressActionLabel,
      showPressAction,
    ),
    enumState(
      'pressToward',
      'allowance goes',
      pressToward,
      NONE_PRESS_TOWARD,
      pressTowardLabel,
      showPressToward,
    ),
  ];
  // СКОЛЬКО СВОЙСТВ ВИДА УЖЕ НАЗВАНО — пилюля ЗОНЫ СВОЙСТВ, а не створки. До пикера эти факты
  // лежали в створке и накручивали её счётчик; теперь они стоят на виду, и складывать их с
  // «differs from standard» значило бы обещать во створке то, чего в ней нет.
  //
  // ШЕСТЬ ДИСКРИМИНАТОРОВ СЮДА НЕ ВХОДЯТ: они стоят в ядре сетки, рядом с пикером вида.
  //
  // Гейт — те же `show*`, что у рендера: непоказанный факт чужого семейства не имеет права
  // считаться. Он не исчезает — он переезжает в полосу остатков строкой ниже.
  // ЧТО ИЗ ЭТОГО СЕЙЧАС НА ЭКРАНЕ. Поля, которых в таблице нет вовсе, — ядро сетки (глагол, зона,
  // время, выноска, note) и ссылки: они на экране всегда, и их отказ ложится на свой контрол.
  const mountedByTable = new Map(stepFields.map((f) => [f.field as string, f.shown]));
  // ЕСТЬ ЛИ У ЗОНЫ СВОЙСТВ ЧТО ПОКАЗАТЬ. Считается по ТЕМ ЖЕ предикатам, что рисуют блоки: список
  // блоков пункта на этот вопрос не ответит — у чистки и контроля он не пуст, а единственное их
  // поле стоит в ядре сетки рядом с пикером, и «ничего не названо» над пустым местом было бы
  // неправдой в обе стороны сразу.
  const [overridesOpen, setOverridesOpen] = useState(false);
  const [stepParams, setStepParams] = useSearchParams();
  const seamPick = stepParams.get('pick');
  useEffect(() => {
    if (seamPick === String(storedOperationNumber)) setOverridesOpen(true);
  }, [seamPick, storedOperationNumber]);

  // AND IT OPENS ITSELF ON AN ERROR. Nearly every field in the fold can now fail a check — a thread
  // count out of band, a tension note without its scale, a density that would not fit the column —
  // and a blocking error behind a closed disclosure is a save button that stops working with
  // nothing on screen to fix: the error router focuses a control that is not rendered. The core
  // grid's own fields are always visible, so they are excluded and the panel stays shut for them.
  const { errors: formErrors } = useFormState({ control, name: `operations.${index}` });
  const stepErrors = (
    formErrors.operations as unknown as Array<Record<string, unknown> | undefined> | undefined
  )?.[index];
  // СТВОРКА РАСКРЫВАЕТСЯ НА ОШИБКЕ — но только на такой, которую в ней МОЖНО ПОЧИНИТЬ. Отказ на
  // поле, чей контрол не смонтирован вовсе, живёт в полосе остатков; раскрыв ради него створку,
  // редактор показал бы пустую красную панель и увёл человека от единственного места, где у него
  // есть [clear].
  const errorAt = (field: string): string | undefined => {
    const node = (stepErrors as Record<string, { message?: unknown }> | undefined)?.[field];
    const message = node?.message;
    return typeof message === 'string' ? message : node ? '' : undefined;
  };

  // --- ПОЛОСА ОСТАТКОВ: ЗАПОЛНЕННОЕ, КОТОРОГО ЭТОТ ШАГ НЕ НЕСЁТ ------------------------------
  //
  // Инверсия таблицы состояний, и ничего сверх неё: строка = заполнено И контрол не показан.
  // Второй таблицы полей здесь нет и быть не должно — она разъехалась бы с первой молча.
  const residueRows: ResidueRow[] = stepFields
    .filter((f) => f.filled && !f.shown)
    .map((f) => ({
      field: f.field,
      path: `operations.${index}.${f.field}`,
      label: f.label,
      value: f.text,
      error: errorAt(f.field),
    }));

  // ВТОРОЙ РОД СТРОК — ОТКАЗ БЕЗ ЗНАЧЕНИЯ И БЕЗ КОНТРОЛА, и без него полоса не закрывает дыру.
  // Случай приносит строгий разбор отстрочки на сервере: ширина задана, режим — нет, сервер
  // отвечает `topstitch_mode: required`. Остатка нет (поле пустое), контрола может не быть — и
  // отказ снова оказался бы невидимым, то есть карточка снова перестала бы сохраняться молча.
  //
  // ПОЛЯ, КОТОРЫХ НЕТ В ТАБЛИЦЕ, СЧИТАЮТСЯ СМОНТИРОВАННЫМИ: это ядро сетки (глагол, зона, время,
  // выноска, note) и ссылки — они на экране всегда, и их отказ ложится на собственный контрол.
  const residueErrorRows: ResidueErrorRow[] = Object.keys(stepErrors ?? {})
    .filter((field) => mountedByTable.get(field) === false)
    .filter((field) => !residueRows.some((r) => r.field === field))
    .map((field) => ({
      field,
      path: `operations.${index}.${field}`,
      label: stepFields.find((f) => f.field === field)?.label ?? field,
      // Отказ без слов — редкость (и zod, и сервер всегда присылают текст), но строка обязана
      // остаться видимой: отказ, о котором нечего сказать, всё равно блокирует сохранение.
      error: errorAt(field) || 'this field was refused',
    }));

  // [CLEAR] — ЕДИНСТВЕННОЕ МЕСТО, ГДЕ ФОРМА СТИРАЕТ ЗНАЧЕНИЕ ШАГА, и жест здесь человеческий.
  // Три дисциплины пустоты разведены тегом, а не одним `as never`: поле, переехавшее из одной
  // дисциплины в другую, обязано ронять сборку здесь, а не писать '' в int.
  const clearResidueField = (field: string) => {
    const row = stepFields.find((f) => f.field === field);
    if (!row) return;
    const p = `operations.${index}` as const;
    const before = getValues(`${p}.${row.field}`);
    if (row.discipline === 'enum') setValue(`${p}.${row.field}`, row.none, { shouldDirty: true });
    else if (row.discipline === 'text') setValue(`${p}.${row.field}`, '', { shouldDirty: true });
    else if (row.discipline === 'int') setValue(`${p}.${row.field}`, 0, { shouldDirty: true });
    else setValue(`${p}.${row.field}`, undefined, { shouldDirty: true });
    // A cleared kind field is a kind change like any select: owned strips and lines go with it.
    if (isKindField(row.field)) {
      void afterKindField(row.field, String(before ?? ''))(getValues(`${p}.${row.field}`));
    }
  };

  // ЗДЕСЬ СТОЯЛИ ЧЕТЫРЕ ЭФФЕКТА ОЧИСТКИ, И ИХ БОЛЬШЕ НЕТ.
  //
  // Они писали пустоту в поля чужого семейства с `shouldDirty` — на МОНТИРОВАНИИ, то есть от
  // одного открытия карточки, до всякого человеческого жеста. Довод у них был верный («сервер
  // отвергает поле чужого семейства по имени, а контрола на экране уже нет»), а лечение —
  // обратное: вместо того чтобы ПОКАЗАТЬ значение, они его СТИРАЛИ. Технолог переключал глагол
  // шага и терял тридцать шесть возможных фактов, не увидев ни одного из них ни разу.
  //
  // Их предикаты никуда не делись — они и были правильной половиной. Все до одного стоят выше,
  // в таблице `stepFields`, и решают ровно один вопрос: показать поле контролом ИЛИ строкой
  // остатка. Стирает теперь только человек, и только через [clear].

  // --- the card's equipment park, and what this step inherits from it ---------------------------
  const parkMachines = (useWatch({
    control,
    name: 'construction.equipmentDefaults.machines',
  }) ?? []) as MachineProfileRow[];
  const parkPresses = (useWatch({
    control,
    name: 'construction.equipmentDefaults.presses',
  }) ?? []) as PressProfileRow[];

  // ССЫЛКА НА ПРОФИЛЬ ЧУЖОГО ТИПА ТОЖЕ БОЛЬШЕ НЕ СНИМАЕТСЯ САМА, и это та же порода, что четыре
  // эффекта выше. Комментарий, стоявший здесь, сам называл довод: «профиль неверного типа сервер
  // ОТВЕРГАЕТ». Отвергает — значит скажет об этом ИМЕНЕМ поля, а пикер профиля на своём шаге
  // рендерится всегда, то есть отказу есть куда лечь. Путь достижим с провода без единой правки:
  // карточка сохранена → тип профиля поменяли в парке → открытие карточки стирало ссылку с
  // `shouldDirty` ещё до того, как кто-нибудь её увидел.
  //
  // ЦЕНА НАЗВАНА ВСЛУХ: сменив тип машинки руками, устаревшую ссылку теперь снимает человек — сам
  // или по подсказке серверного отказа. Это ровно тот обмен, ради которого делалась вся фаза:
  // лишний жест вместо молчаливой потери.

  // WHAT THIS STEP WOULD INHERIT, and from where — shown as a placeholder, stored nowhere. The
  // card's own standard wins over the workshop's, exactly as the server resolves it.
  const cardAllowanceMm = (useWatch({ control, name: 'requiredSeamAllowanceMm' }) ?? '') as string;
  const cardStitchDensity = (useWatch({ control, name: 'construction.defaultStitchesPerCm' }) ??
    '') as string;
  const { data: workshop } = useWorkshopSettings();
  const shopAllowanceMm = decimalToInput(workshop?.settings?.defaultSeamAllowanceMm).trim();

  // The profile this step resolves to, by the ladder in §3 (key → the single profile of its type →
  // nothing). `machineProfile` is what every machine placeholder quotes, and the ONE thing that
  // makes a blank field readable: «4 (оверлок у окна)» says the step will be sewn with four threads
  // and where that four came from, where an empty box says only that nobody typed anything.
  const machineProfile = isMachineStep
    ? resolveMachineProfile(parkMachines, machineType, machineProfileKey)
    : undefined;
  // И ЗДЕСЬ ТОТ ЖЕ ВОПРОС, ЧТО У ПЕЧАТНОГО ЛИСТА (`ownsPress` в tech-pack-document): шаг, которому
  // МОЖНО дать настройки пресса, наследует их по той же лестнице. Со списком трёх ВТО-глаголов
  // печатный шаг, пришедший с ВТО (глагол переключили, оборудование и ключ остались), показывал бы
  // выбранный профиль в пикере, «no profile» в заголовке над ним и пустые плейсхолдеры — при том
  // что бумага печатала бы унаследованные 160 °C. Процесс профиля лестницу по-прежнему сужает:
  // профиль, написанный для дублирования, печати не отвечает, универсальный — отвечает.
  const pressProfile = ownsPressSettings
    ? resolvePressProfile(parkPresses, pressEquipment, pressProfileKey, opType)
    : undefined;
  const machineSource = machineProfile ? machineProfileName(machineProfile) : '';
  const pressSource = pressProfile ? pressProfileName(pressProfile) : '';
  const fromMachine = (v: string | number | undefined) =>
    machineProfile && v !== undefined && v !== '' && v !== 0
      ? inheritedText(String(v), machineSource)
      : '';
  const fromPress = (v: string | number | undefined) =>
    pressProfile && v !== undefined && v !== '' && v !== 0
      ? inheritedText(String(v), pressSource)
      : '';

  // The density is the one setting with a rung on BOTH ladders: the machine's profile answers it
  // first (it belongs to the machine this step runs on), the card default answers for everything
  // with no machine of its own. Resolved once, as a number and a source, because it is shown twice —
  // once as st/cm and once as the length in mm, and the two must agree about where they came from.
  const inheritedDensity = machineProfile?.stitchesPerCm?.trim()
    ? { value: machineProfile.stitchesPerCm.trim(), source: machineSource }
    : cardStitchDensity.trim()
      ? { value: cardStitchDensity.trim(), source: 'card' }
      : { value: '', source: '' };
  const inheritedDensityLengthMm = stitchLengthMm(inheritedDensity.value);

  const inherited = {
    seamAllowance: cardAllowanceMm.trim()
      ? `${cardAllowanceMm.trim()} (card)`
      : shopAllowanceMm
        ? `${shopAllowanceMm} (workshop)`
        : NOT_SET,
    stitchDensity: inheritedDensity.value
      ? inheritedText(inheritedDensity.value, inheritedDensity.source)
      : NOT_SET,
    // The same inherited fact in the other unit. Computed, never stored — see StitchLengthMirror.
    stitchLength: inheritedDensityLengthMm
      ? inheritedText(inheritedDensityLengthMm, inheritedDensity.source)
      : NOT_SET,
    threadCount: fromMachine(machineProfile?.threadCount) || NOT_SET,
    needleType: fromMachine(needleTypeLabel(machineProfile?.needleType)) || NOT_SET,
    needleSizeNm: fromMachine(machineProfile?.needleSizeNm) || NOT_SET,
    threadTension: fromMachine(threadTensionLabel(machineProfile?.threadTension)) || NOT_SET,
    stitchWidthMm: fromMachine(machineProfile?.stitchWidthMm?.trim()) || NOT_SET,
    attachment: fromMachine(attachmentKindLabel(machineProfile?.attachmentKind)) || NOT_SET,
    pressTemperatureC: fromPress(pressProfile?.pressTemperatureC) || NOT_SET,
    pressDwellSec: fromPress(pressProfile?.pressDwellSec) || NOT_SET,
    pressPressureNCm2: fromPress(pressProfile?.pressPressureNCm2?.trim()) || NOT_SET,
    // A tri-state read as a sentence: `false` is «press it dry», an answer, and printing it as
    // «not set» would hide the one instruction the profile was written to give.
    pressSteam:
      pressProfile && pressProfile.pressSteam !== undefined
        ? inheritedText(pressProfile.pressSteam ? 'with steam' : 'dry', pressSource)
        : NOT_SET,
    pressCloth: fromPress(pressClothLabel(pressProfile?.pressCloth)) || NOT_SET,
  };

  // The off-part materials this operation consumes. Multi, because one operation genuinely joins
  // several — «втачать молнию» takes the zip AND the thread. Scoped to the sections that can be
  // consumed BY a step (see OPERATION_LINKABLE_SECTIONS), sorted into that same order so фурнитура
  // leads and the list reads as a spec rather than as the BOM's own ordering.
  const selectedBomKeys = (useWatch({
    control,
    name: `operations.${index}.bomLineKeys`,
  }) ?? []) as string[];
  const linkableBoms = useMemo(
    () =>
      bomLines
        .filter((b) => LINKABLE_SECTION_INDEX.has(b.section ?? ''))
        .sort(
          (a, b) =>
            (LINKABLE_SECTION_INDEX.get(a.section ?? '') ?? 0) -
            (LINKABLE_SECTION_INDEX.get(b.section ?? '') ?? 0),
        ),
    [bomLines],
  );
  // The BOM thread list that used to live here fed a «нитки (артикул)» combo. Both are gone: the
  // thread an operation consumes IS the material chip, and the combo was a second answer that the
  // printed sheet then had to subtract from the first.
  const toggleBom = (key: string) => {
    if (selectedBomKeys.includes(key))
      teardownTopstitch({ stepIndexes: [index], bomLineKeys: [key] });
    const next = selectedBomKeys.includes(key)
      ? selectedBomKeys.filter((k) => k !== key)
      : [...selectedBomKeys, key];
    setValue(`operations.${index}.bomLineKeys`, next, { shouldDirty: true });
  };

  // --- ВИД ОПЕРАЦИИ: ОДИН СПИСОК ВМЕСТО ДВУХ ОСЕЙ -----------------------------------------------
  //
  // ВИД НИГДЕ НЕ ХРАНИТСЯ, И ЭТО ГЛАВНОЕ. Он ВЫЧИСЛЯЕТСЯ из тех же сохранённых полей (`kindOf`), а
  // выбор пункта пишет ровно эти поля. Колонка «вид» на шаге стала бы теневым значением к паре
  // осей, и первая же правка машинки рассинхронизировала бы их молча.
  //
  // ВИДЫ СТРОК BOM НУЖНЫ РЕЗОЛВУ: у кнопки, хольнитена и люверса ОДИН глагол и ОДИН метод
  // (`HARDWARE_SET` + `press_set`), различает их «что ставим» — то есть `kind` привязанной строки.
  const stepBomKinds = useMemo(
    () =>
      selectedBomKeys.map((k) => bomLines.find((b) => b.lineKey === k)?.kind ?? '').filter(Boolean),
    [selectedBomKeys, bomLines],
  );
  const resolvedKind = kindOf({
    operationType: opType,
    machineType,
    seamClass,
    topstitchMode,
    attachMethod,
    coverageMode,
    labelAttachStitch,
    work: workValue,
    // ПОД-ГЛАГОЛ ВТО — ЧАСТЬ ЗАПИСИ, ПО КОТОРОЙ ОПОЗНАЁТСЯ ПУНКТ (0325). Без него семь ВТО-пунктов
    // читались бы одним «Press flat»: выбрал «Steam» — заголовок сказал бы «приутюжить».
    pressAction,
    bomKinds: stepBomKinds,
  });

  // ПАМЯТЬ О ВЫБРАННОМ ПУНКТЕ — НА ОДИН СЕАНС РЕДАКТОРА И ТОЛЬКО ДО ОБЩЕГО РОДИТЕЛЯ.
  //
  // У четырёх пунктов запись сама по себе их не опознаёт: кнопку от хольнитена отличает `kind`
  // привязанной строки BOM, «пришить этикетку» от «стачать» — заполненный шов этикетки. Пока
  // различающий факт не назван, резолв честно отвечает общим пунктом (`pendingResolve`) — сказать
  // «Snap» ему неоткуда. Показывать в этот момент общий пункт вместо только что выбранного значило
  // бы переигрывать выбор человека у него на глазах. Память гаснет, как только состояние перестаёт
  // соответствовать и пункту, и его родителю: дальше правит уже не пикер, а данные.
  const [pickedKindId, setPickedKindId] = useState('');
  const pickedKind = pickedKindId ? OPERATION_KIND_BY_ID.get(pickedKindId) : undefined;
  const derivedKind =
    pickedKind &&
    resolvedKind &&
    (pickedKind.id === resolvedKind.id || pickedKind.pendingResolve === resolvedKind.id)
      ? pickedKind
      : resolvedKind;

  // --- ОСЬ «РАБОТА»: ХРАНИМАЯ, СТРОКОЙ-ТОКЕНОМ (0330) ------------------------------------------
  //
  // ДВОЕКОДЬЕ ПЕРЕХОДНОГО ПЕРИОДА, И ОНО ЗДЕСЬ ЯВНОЕ. Строка, у которой работа НАЗВАНА, живёт по
  // ней; строка без работы — по прежней деривации из пары (глагол, машинка), как жила годы. Сто
  // прод-строк свалки размечает человек, автоматического переписывания нет ни на одной стороне,
  // поэтому оба пути обязаны работать одновременно — и будут, пока владелец не доразметит.
  //
  // САМО ЗНАЧЕНИЕ (`workValue`) И КАТАЛОГ (`workCatalog`) ПРОЧИТАНЫ ВЫШЕ, в кластере `useWatch`:
  // с 0331 токен спрашивают гейты полей, а с R8 каталог спрашивает ещё и ЯРЛЫК длины прорези, —
  // и то и другое стоит раньше по телу компонента. Здесь остаётся только то, что нужно ПИКЕРУ.
  const activeWork = workValue ? workCatalog.byToken.get(workValue) : undefined;
  // ПУНКТ, ОТВЕЧАЮЩИЙ ЭТОЙ РАБОТЕ, — только для ПРЕДСТАВЛЕНИЯ: суженный список «на чём», порядок
  // материалов, указатель «где факты живут на самом деле». У четырёх работ 0331 пункта нет вовсе
  // (их личность — глагол с машинкой, и она уже записана), и тогда представление берётся у старой
  // деривации: она отвечает по той же записи и потому не может противоречить ей.
  const workKind = workValue ? KIND_BY_WORK_TOKEN.get(workValue) : undefined;
  const activeKind = workKind ?? derivedKind;

  /**
   * ЧТО СТОИТ В ПИКЕРЕ. Три состояния, и все три — правда о записи:
   *   * работа названа и каталог её знает — ЕЁ ярлык (каталог авторитетен, не бандл);
   *   * работа названа, а каталога с ней нет (токен новее бандла, отказ сети) — САМ ТОКЕН, с
   *     припиской. Пустой триггер читался бы как «вид не назван», то есть как враньё о записи, —
   *     та же защитная форма, что у машинки и глагола;
   *   * работы нет — имя, выведенное из записи по-старому, и подпись под пикером говорит, что оно
   *     выведено, а не сохранено.
   *
   * РЕШЕНИЕ БЕРЁТСЯ У `workNaming`, А НЕ ПОВТОРЯЕТСЯ ЗДЕСЬ (R8): ту же лестницу спрашивает
   * `operationHeading`, и разойтись им нечем. Своё у триггера ровно одно — ПРИПИСКА к незнакомому
   * токену: заголовок печатает голый токен (в цеху приписке не место), а пикер обязан назвать
   * причину. Разное оформление одного решения, а не второе решение.
   */
  const workNamed = workNaming(workCatalog, workValue);
  const workLabel =
    workNamed.kind === 'catalog'
      ? workNamed.text
      : workNamed.kind === 'token'
        ? `${workNamed.text} — ${workNamed.live ? 'unknown to this app version' : 'not named yet'}`
        : derivedKind
          ? kindLabelOf(derivedKind)
          : '';

  /**
   * СУЖЕННЫЙ СПИСОК «НА ЧЁМ» — ИЗ КАТАЛОГА, КОГДА РАБОТА НАЗВАНА, и из пункта бандла, когда нет.
   *
   * Порядок именно такой: у работы, которой этот бандл не знает (0331 завела `slit_overcast` на
   * зигзаге ИЛИ петельном), суженного списка в бандле нет вовсе, а вопрос «на чём» она задаёт.
   * Пустой ответ каталога — не «список не сужен», а «сужать нечем»: тогда показывается полный
   * список, и это шире, а не у́же, — потерять ответ человека такое сужение не может.
   */
  const askedMachines: string[] | undefined = activeWork
    ? activeWork.machineMode === 'ask'
      ? activeWork.machines.map(machineTokenToEnum)
      : undefined
    : activeKind?.askMachine
      ? (activeKind.askMachine as readonly string[]).slice()
      : undefined;
  const kindHowKind = operationHowKind(activeKind?.id, workValue);
  const howKind = showBindingStyle ? 'bind' : kindHowKind;

  // The workbench's stitch strip is a read-only projection. A contextual click comes back to this
  // one editor through `?stitch=<field>`; the resolver only reveals/focuses an already-registered
  // control. It does not write a value, add another form owner or ask for autosave.
  const stitchEditorContext = useMemo<PatternImportDxfPhaseECadWorkbenchStitchEditorContextV1>(
    () => ({
      frozen,
      showTopstitch,
      showSewingOverrides,
      showNeedleFacts,
      needleCount,
      topstitchModeTakesWidth: topstitchModeTakesWidth(topstitchMode),
      topstitchModeInSetup: howKind !== 'topstitch',
      topstitchOffsetInSetup: howKind !== 'topstitch' && howKind !== 'hem',
      topstitchOperation: activeKind?.id === 'A2',
      eligibleTopstitchThreadCount: (() => {
        const catalog = resolvePatternImportDxfPhaseECadWorkbenchThreadCatalogV1(bomLines);
        return catalog.ok ? catalog.keys.length : 0;
      })(),
    }),
    [
      activeKind?.id,
      bomLines,
      frozen,
      howKind,
      needleCount,
      showNeedleFacts,
      showSewingOverrides,
      showTopstitch,
      topstitchMode,
    ],
  );
  const stitchEditCapabilities = useMemo(
    () => derivePatternImportDxfPhaseECadWorkbenchStitchEditCapabilitiesV1(stitchEditorContext),
    [stitchEditorContext],
  );
  useEffect(() => {
    onStitchEditCapabilitiesChange?.(stitchEditCapabilities);
    return () => onStitchEditCapabilitiesChange?.(null);
  }, [onStitchEditCapabilitiesChange, stitchEditCapabilities]);
  const stitchFocusField = parsePatternImportDxfPhaseECadWorkbenchStitchEditorFieldV1(
    stepParams.get('stitch'),
  );
  const stitchEditorHandoff = stitchFocusField
    ? resolvePatternImportDxfPhaseECadWorkbenchStitchEditorHandoffV1(
        stitchFocusField,
        stitchEditorContext,
      )
    : null;
  const isLabelStep = activeKind?.id === 'B5' || activeKind?.id === 'J3';
  const showIdentityOperation = !activeKind || activeKind.verb !== opType;
  const showIdentityMachine =
    isMachineStep &&
    (!activeKind ||
      !!askedMachines ||
      !activeKind.writes?.machineType ||
      activeKind.writes.machineType !== machineType ||
      (activeWork ? activeWork.machineMode === 'ask' : false));
  const showIdentityEquipment =
    isPressStep &&
    (!activeKind ||
      !activeKind.writes?.pressEquipment ||
      activeKind.writes.pressEquipment !== pressEquipment);
  const showIdentityPressAction =
    isPressStep &&
    howKind !== 'press-action' &&
    !!activeKind?.pressAction &&
    activeKind.pressAction !== pressAction;
  const writtenDiscriminator = stepDiscriminator
    ? activeKind?.writes?.[stepDiscriminator.field]
    : undefined;
  const showIdentityDiscriminator =
    !!stepDiscriminator && (!writtenDiscriminator || writtenDiscriminator !== discriminatorValue);

  /**
   * СТРОКИ ПИКЕРА — ОТ КАТАЛОГА, ГРУППАМИ, С ПОИСКОМ ПО СИНОНИМАМ.
   *
   * Промах поиска ≠ пустота: фильтр отдаёт группы, примитив рисует строку «nothing matches …».
   * Снятая (retired) работа не предлагается — но если она СТОИТ на шаге, её ярлык всё равно виден
   * в триггере: строка, уже размеченная этим токеном, обязана открываться своим именем.
   */
  const filterWorks = useCallback(
    (query: string): ComboboxGroup[] => {
      const groups = groupWorks(searchWorks(workCatalog, query)).map((g) => ({
        key: g.key,
        label: g.label,
        // СТРОКА НЕСЁТ ТОЛЬКО ИМЯ РАБОТЫ. Приписка «спросит машинку» стояла здесь и была снята:
        // ответ на «на чём» и так стоит соседним контролом раскрытым, а лишнее слово в строке
        // делает имя работы неточным и к поиску глазами, и к сравнению текстом.
        options: g.items.map((w) => ({ value: w.token, label: w.label })),
      }));
      // «Снять вид» стоит ПЕРВОЙ строкой и только тогда, когда снимать есть что. На осведомлённой
      // записи пустая работа — человеческий жест, исполняемый буквально; поэтому жест обязан
      // существовать на экране, а не только в контракте.
      if (workValue && !query.trim()) {
        return [
          { key: '__unset__', label: 'this step', options: [{ value: '', label: '— no kind —' }] },
          ...groups,
        ];
      }
      return groups;
    },
    [workCatalog, workValue],
  );

  /**
   * ВЫБОР ПУНКТА — ЗАПИСЬ, А НЕ НАСЛЕДОВАНИЕ, и различие это принципиально. Глагол, машинка, класс
   * шва у отстрочки и дискриминатор — это ВЫБОР ТЕХНОЛОГА, сделанный одним кликом, и он уезжает в
   * строку шага. Значения, которые пришли бы из парка или карточных дефолтов, не пишутся никогда:
   * иначе «технолог выбрал 4 ст/см» перестанет отличаться от «так вышло».
   *
   * СМЕНА ВИДА НИЧЕГО НЕ СТИРАЕТ — то же правило, что у смены глагола. Промах мышью по списку не
   * должен стоить заполненного шага; лишнее уберёт та же очистка скрытого, что и раньше, и уберёт
   * ровно по гейту сервера, а не по короткому списку пункта.
   *
   * ЕДИНСТВЕННОЕ ИСКЛЮЧЕНИЕ — ЯКОРЬ, КОТОРЫЙ ПИКЕР САМ И ПОСТАВИЛ (`kindClears`, спрошенный
   * писателем). Без него правило оборачивалось против себя: оставшийся `topstitch_mode` или легаси-OS перехватывал
   * резолв, и пять пунктов не брались ВОВСЕ — то есть выбор человека стирался целиком ради поля,
   * которое человек не заполнял.
   */
  /**
   * E1: the plain selects that decide the step kind (operation, machine, topstitch mode, seam class)
   * take the step's owned rows with them exactly like `applyWork`. The field is already written when
   * this runs, so the value before the change comes from this render's watch. A refused seam delete
   * puts the field back: a B1 step never leaves B1 with its strips still priced.
   */
  const afterKindField =
    (field: KindField, before: string) => async (value: string | number | undefined) => {
      if (isEditorFrozen()) return;
      const next = getValues(`operations.${index}`);
      const flip = stepKindFlip({ ...next, [field]: before }, { ...next, [field]: value ?? '' });
      if (flip.binding) {
        const tornDown = await teardownBinding({ stepIndexes: [index] });
        if (isEditorFrozen()) return;
        if (!tornDown) {
          setValue(`operations.${index}.${field}`, before, { shouldDirty: true });
          return;
        }
      }
      if (flip.topstitch) teardownTopstitch({ stepIndexes: [index] });
      if (flip.seams) {
        const unlinked = await unlinkSeams(index);
        if (isEditorFrozen()) return;
        if (!unlinked) setValue(`operations.${index}.${field}`, before, { shouldDirty: true });
      }
    };

  const applyWork = async (token: string) => {
    if (isEditorFrozen()) return;
    const p = `operations.${index}` as const;
    const currentOperation = getValues(p);
    // «СНЯТЬ ВИД» — ОДНА ЗАПИСЬ И БОЛЬШЕ НИЧЕГО. Ни глагол, ни машинка, ни одно свойство не
    // трогаются: человек сказал «эта работа названа неправильно», а не «этот шаг стал другим».
    // Строка немедленно возвращается на прежнюю деривацию — то самое двоекодье.
    if (!token) {
      if (
        isBindingOperation(currentOperation) &&
        !isBindingOperation({ ...currentOperation, work: '' })
      ) {
        if (!(await teardownBinding({ stepIndexes: [index] }))) return;
        if (isEditorFrozen()) return;
      }
      const nextOperation = { ...currentOperation, work: '' };
      if (isTopstitchStep(currentOperation) && !isTopstitchStep(nextOperation)) {
        teardownTopstitch({ stepIndexes: [index] });
      }
      setPickedKindId('');
      setValue(`${p}.work`, '', { shouldDirty: true });
      setValue(`${p}.workVariant`, variantAfterWork('', workVariant), { shouldDirty: true });
      return;
    }
    const item = workCatalog.byToken.get(token);
    if (!item) return;
    const k = KIND_BY_WORK_TOKEN.get(token);

    // ЧТО ИМЕННО ЗАПИСАТЬ, РЕШАЕТ ЕДИНСТВЕННЫЙ ПИСАТЕЛЬ (`workApplication`), И ЭТА СТРОКА — ЛИШЬ
    // ОДИН ИЗ ДВУХ ЕГО ВЫЗЫВАТЕЛЕЙ. Раньше правила жили ОРКЕСТРОВКОЙ ПРЯМО ЗДЕСЬ — замкнутой на
    // семь `useWatch` открытой строки, — и экран ратификации (R7), пишущий ту же работу в ту же
    // форму, позвать её не мог вовсе: ему пришлось бы завести ВТОРУЮ редакцию тех же правил, и
    // разошлись бы они молча. Ни одно правило при выносе не переписано; здесь остались ровно
    // жесты формы — что положить и в каком порядке.
    const {
      writes: written,
      clears,
      links,
    } = workApplication({
      item,
      kind: k,
      // СНИМОК ЧИТАЕТСЯ У ФОРМЫ ДО ПЕРВОЙ ЗАПИСИ: и машинка, и ВТО-оборудование, и обе ссылки на
      // профили — это ОТВЕТЫ ЧЕЛОВЕКА, которые применение обязано увидеть нетронутыми.
      current: {
        operationType: opType,
        machineType,
        pressEquipment,
        seamClass,
        seamKind,
        topstitchMode,
        attachMethod,
        coverageMode,
        labelAttachStitch,
        pressAction,
        workVariant,
        bomKinds: stepBomKinds,
        machineProfileKey,
        pressProfileKey,
      },
      park: { machines: parkMachines, presses: parkPresses },
    });
    const nextOperation = { ...currentOperation, work: token, ...written, ...clears };
    const flip = stepKindFlip(currentOperation, nextOperation);
    if (flip.binding) {
      if (!(await teardownBinding({ stepIndexes: [index] }))) return;
      if (isEditorFrozen()) return;
    }
    if (flip.topstitch) teardownTopstitch({ stepIndexes: [index] });
    if (flip.seams) {
      if (!(await unlinkSeams(index))) return;
      if (isEditorFrozen()) return;
    }
    setPickedKindId(k?.id ?? '');

    // РАБОТА ПИШЕТСЯ ПЕРВОЙ И ВСЕГДА — даже когда пункта у неё нет вовсе (0331). Это идентичность
    // шага, ради которой фаза и заведена: без неё сто lockstitch-строк снова становятся
    // неотличимыми, а сервер снова не может повесить на работу ни одного правила.
    setValue(`${p}.work`, token, { shouldDirty: true });
    const writes = Object.entries(written) as Array<[OperationFormStringField, string]>;
    for (const [field, value] of writes) {
      // ИМЯ, КОТОРОГО В СТРОКЕ ФОРМЫ НЕТ, ПРОПУСКАЕТСЯ МОЛЧА. Так `press_action` и дождался
      // своего контракта (0325) — не написав ни разу и не сломав ни одного шага; теперь имя в
      // `emptyOperation` есть, и под-глагол ВТО едет отсюда, без единой правки в этом цикле.
      // Щит остаётся: следующее поле пикера войдёт тем же путём.
      if (!(field in emptyOperation)) continue;
      setValue(`${p}.${field}`, value, { shouldDirty: true });
    }

    // СНЯТИЕ ЯКОРЯ — ПОСЛЕ ЗАПИСИ И ДО ПОДСТАНОВКИ, и порядок этот несущий: снятие считается по
    // УЖЕ ПРИМЕНЁННОМУ набору, а подстановка пишет в пустое и обязана видеть снятое пустым.
    const cleared = Object.entries(clears) as Array<[OperationFormStringField, string]>;
    for (const [field, value] of cleared) {
      if (!(field in emptyOperation)) continue;
      setValue(`${p}.${field}`, value, { shouldDirty: true });
    }

    // И НИ ОДНОГО ЧИСЛА ИЗ ПАРКА В СТРОКУ ШАГА: подтягивается СВЯЗЬ, а не значения. Отсутствие
    // ключа в ответе значит «связывать нечем» — профиля нет, их несколько, или человек уже ответил
    // сам; писать в этом месте пустую строку значило бы стереть его ответ.
    if (links.machineProfileKey !== undefined) {
      setValue(`${p}.machineProfileKey`, links.machineProfileKey, { shouldDirty: true });
    }
    if (links.pressProfileKey !== undefined) {
      setValue(`${p}.pressProfileKey`, links.pressProfileKey, { shouldDirty: true });
    }
    // The material the named work implies (a fusing step's interlining, a label step's label),
    // only when the card has exactly one such line and the step links none yet.
    const named = (getValues(p) ?? {}) as OperationFormValue;
    const implied = autoStepMaterialKeys(
      {
        operationType: named.operationType,
        work: named.work,
        bomLineKeys: named.bomLineKeys,
      },
      bomLines,
    );
    if (implied.length) {
      setValue(`${p}.bomLineKeys`, [...(named.bomLineKeys ?? []), ...implied], {
        shouldDirty: true,
      });
    }
    prefillForWork(item, k);
  };

  /**
   * ПОДСТАНОВКА ПРИ ВЫБОРЕ РАБОТЫ — ДВЕ СТУПЕНИ И ОДИН ПОРЯДОК.
   *
   * ПРИОРИТЕТ: последний такой же шаг НА ЭТОЙ КАРТОЧКЕ > глобальный дефолт работы > пусто.
   * Карточка — контекст ближе: поставил на ЭТОМ изделии отстрочку 4 мм, хотя «вообще» у тебя 6, —
   * следующая отстрочка этого изделия обязана прийти четвёркой. Обратный порядок молча переписывал
   * бы решение, принятое пять минут назад, решением, принятым полгода назад.
   *
   * САМ ПОРЯДОК ЖИВЁТ В ЧИСТОЙ ФУНКЦИИ (`resolveStepDefaults`), а не здесь, ровно затем, чтобы
   * проба могла его ПЕРЕВЕРНУТЬ и потребовать красноты. Правило, размазанное по телу компонента,
   * мутации не поддаётся, а значит и не проверено.
   *
   * ПЕРЕНОСЯТСЯ ТОЛЬКО СВОЙСТВА ВИДА и НИЧЕГО ИЗ СТВОРКИ: у полей створки есть ступень выше
   * (профиль парка, карточные дефолты), они НАСЛЕДУЮТСЯ, а наследование не пишет никогда. Список
   * глобальных дефолтов приходит СЕРВЕРНЫМ реестром (`catalog.defaultFields`) — тем же, который
   * их и принимает; карточная ступень идёт по `KIND_PROPERTY_FIELDS`, потому что она ничего
   * серверу не шлёт и живёт целиком в форме.
   *
   * ЧТО ПОДСТАВЛЕНО — ВИДНО. Записанное складывается в `prefilled`, и под пикером встаёт строка,
   * называющая каждое значение и его источник («from step 12», «default for topstitch»). Это
   * ЗАПИСЬ по человеческому жесту (`shouldDirty: true`), а не догадка системы: метка объясняет
   * происхождение и даёт снять значение, но не владеет им — в отличие от подстановки выводимости
   * (зона, нитка, утюг), которая живёт ровно пока стоит её метка.
   */
  function prefillForWork(item: WorkItem, k: OperationKind | undefined) {
    const rows = (getValues('operations') ?? []) as OperationFormValue[];
    const empty = emptyOperation as Record<string, unknown>;

    // СТУПЕНЬ 1 — ПОСЛЕДНИЙ ТАКОЙ ЖЕ ШАГ ЭТОЙ КАРТОЧКИ. «Такой же» читается ДВОЕКОДЬЕМ: строка с
    // работой сравнивается по токену, строка без работы — по старой деривации. Иначе первая же
    // размеченная строка перестала бы видеть своих неразмеченных предшественниц, и обещание
    // «поставил шесть — следующий приходит с шестью» сломалось бы ровно в день выкатки.
    let source: Record<string, unknown> | undefined;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (i === index) continue;
      const r = rows[i] as unknown as Record<string, unknown>;
      const rowWork = ((r.work ?? '') as string).trim();
      if (rowWork) {
        if (rowWork === item.token) {
          source = r;
          break;
        }
        continue;
      }
      if (!k) continue;
      const bomKeys = (r.bomLineKeys ?? []) as string[];
      const rk = kindOf({
        operationType: r.operationType as string,
        machineType: r.machineType as string,
        seamClass: r.seamClass as string,
        topstitchMode: r.topstitchMode as string,
        attachMethod: r.attachMethod as string,
        coverageMode: r.coverageMode as string,
        labelAttachStitch: r.labelAttachStitch as string,
        work: r.work as string,
        pressAction: r.pressAction as string,
        bomKinds: bomKeys
          .map((key) => bomLines.find((b) => b.lineKey === key)?.kind ?? '')
          .filter(Boolean),
      });
      if (rk?.id === k.id) {
        source = r;
        break;
      }
    }
    const fromCard: Record<string, string | number> = {};
    if (source) {
      for (const field of KIND_PROPERTY_FIELDS) {
        const from = source[field];
        if (typeof from === 'string' || typeof from === 'number') fromCard[field] = from;
      }
    }

    // СТУПЕНЬ 2 — ГЛОБАЛЬНЫЙ ДЕФОЛТ РАБОТЫ, по серверному реестру полей.
    const fromGlobal: Record<string, string | number> = {};
    for (const d of workDefaultsForForm(workCatalog, item.token, empty)) {
      fromGlobal[d.field] = d.value;
    }

    // ТЕКУЩЕЕ СОСТОЯНИЕ ШАГА ЧИТАЕТСЯ ПОСЛЕ ЗАПИСИ ЛИЧНОСТИ, и это не мелочь порядка: личность
    // (класс шва, под-глагол ВТО, метод крепления) уже в форме, и поле, которое она только что
    // заполнила, дефолт перебивать не имеет права — иначе выбор работы спорил бы сам с собой.
    const p = `operations.${index}` as const;
    const current: Record<string, unknown> = {};
    const fields = [...new Set([...Object.keys(fromCard), ...Object.keys(fromGlobal)])];
    for (const field of fields) {
      current[field] = getValues(`${p}.${field}` as `operations.${number}.note`) as unknown;
    }
    const fills: Array<
      Omit<StepDefaultFill, 'source'> & { source: StepDefaultFill['source'] | 'catalog' }
    > = resolveStepDefaults(fields, empty, current, fromCard, fromGlobal);
    // TIME, A REAL VALUE (23-AUTO #6): an empty `smv` takes the same kind of step's time on THIS card
    // (`card`, «from step N»), else the catalogue's last time for this work (`catalog`). Written as
    // a value the person can clear with the chip; a typed time is never overwritten.
    const smvNow = ((getValues(`${p}.smv`) ?? '') as string).trim();
    if (!smvNow) {
      const cardSmvValue = ((source?.smv ?? '') as string).toString().trim();
      const catalogSmvValue = workCatalog.smvHints.get(item.token)?.smv?.trim() ?? '';
      if (cardSmvValue) fills.push({ field: 'smv', value: cardSmvValue, source: 'card' });
      else if (catalogSmvValue)
        fills.push({ field: 'smv', value: catalogSmvValue, source: 'catalog' });
    }
    for (const f of fills) {
      setValue(`${p}.${f.field}` as `operations.${number}.note`, f.value as never, {
        shouldDirty: true,
      });
    }
  }

  const rememberDefault = useMutation({
    mutationFn: (v: { workToken: string; field: string; value: string }) =>
      adminService.RememberOperationWorkDefault({
        workToken: v.workToken,
        field: v.field,
        value: v.value,
        clear: false,
      }),
    onSuccess: () => {
      // Каталог перечитывается: дефолт, только что записанный, обязан подставиться на следующем
      // же шаге, а не через перезагрузку страницы.
      // The re-read marks the button `✓`: that is the receipt.
      refreshCatalog();
    },
    onError: (e: unknown) => {
      // ОТКАЗ ПОКАЗЫВАЕТСЯ ДОСЛОВНО. Сервер отвечает ИМЕНЕМ поля («у этой настройки своя лестница
      // наследования»), и переписывать это своими словами значило бы прятать единственное
      // объяснение, которое у человека есть.
      notify({
        sev: 'error',
        subject: 'DEFAULT',
        text: 'not remembered',
        detail: e instanceof Error ? e.message : 'could not remember that default',
      });
    },
  });

  /**
   * ЧТО МОЖНО ЗАПОМНИТЬ КАК ДЕФОЛТ — ПО СЕРВЕРНОМУ РЕЕСТРУ, И ТОЛЬКО ПО НЕМУ.
   *
   * Список полей приходит в ответе каталога (`default_fields`) — тем же срезом, которым RPC
   * проверяет присланное имя. Клиентский `KIND_PROPERTY_FIELDS` для этого негоден: он отвечает на
   * ДРУГИЕ вопросы (что переносится с прошлого шага, что обязано стоять в `CORE_STEP_FIELDS`),
   * живёт своей жизнью и уже носил колонку, снятую миграцией. Кнопка, нарисованная по нему,
   * стояла бы на поле, которое сервер отвергает по имени, — то есть обещала бы жест, всегда
   * отвечающий отказом.
   *
   * Предлагается только ЗАПОЛНЕННОЕ и только ПОКАЗАННОЕ: запоминать пустоту нечего, а «запомни то,
   * чего не видно» — жест вслепую. Состояние поля берётся из той же таблицы `stepFields`, из
   * которой считается пилюля и строится полоса остатков; второй такой таблицы здесь нет.
   */
  const rememberableDefaults = (() => {
    if (!activeWork || workCatalog.defaultFields.length === 0) return [];
    const byField = new Map(stepFields.map((f) => [f.field as string, f]));
    const stored = workCatalog.defaults.get(activeWork.token);
    const out: Array<{
      column: string;
      label: string;
      text: string;
      value: string;
      already: boolean;
    }> = [];
    for (const column of workCatalog.defaultFields) {
      const field = columnToFormField(column);
      if (!(field in emptyOperation)) continue;
      const state = byField.get(field);
      if (!state || !state.filled || !state.shown) continue;
      const raw = getValues(`operations.${index}.${field}` as `operations.${number}.note`);
      const value = formValueToWorkDefault((emptyOperation as Record<string, unknown>)[field], raw);
      if (!value) continue;
      out.push({
        column,
        label: state.label,
        text: state.text,
        value,
        already: stored?.get(column) === value,
      });
    }
    return out;
  })();

  const selectedPieceKeys = (useWatch({
    control,
    name: `operations.${index}.inputKeys`,
  }) ?? []) as string[];
  // Выноска на фото — тоже ссылка шага: призрак, на которого указывает только она, держит orphan
  // (reviewAfterEdit), значит и плитку с × и заменами получает так же, как вход. Иначе метку
  // нечем было снять, а релиз ждал её вечно.
  const stepMedia = useWatch({ control, name: `operations.${index}.media` }) as
    | CardOperation['media']
    | undefined;
  const byKey = useMemo(() => new Map(pieces.map((p) => [p.lineKey, p])), [pieces]);
  const chosenPieces = selectedPieceKeys.filter((k) => byKey.has(k));
  const chosenGhosts =
    review.trim() === 'orphan'
      ? [...new Set([...chosenPieces, ...opPieceRefs({ media: stepMedia }).annotations])].filter(
          (key) => byKey.has(key) && ghostKeys.has(key),
        )
      : [];
  const chosenLivePieces = chosenPieces.filter((key) => !chosenGhosts.includes(key));
  // Фронтир нужен редактору дважды: чтобы отличить вход-УЗЕЛ от оборванной ссылки на деталь и
  // чтобы предложить замену съеденных ссылок при объявлении узла. Подписка здесь одна на всю
  // форму, а не по строке рельса: редактор смонтирован в единственном экземпляре.
  const assembly = useAssemblyView(pieces);
  const cardOperations = (getValues('operations') ?? []) as CardOperation[];
  // Нарушения ИМЕННО ЭТОГО шага. Карточные (правило 4) сюда не попадают — они про сборку
  // целиком и место им на релизном гейте, а не в строке шага.
  const stepViolations = assembly.res.violations.filter((v) => v.step === index);
  const unitNames = new Map<string, string>();
  for (const operation of cardOperations) {
    const key = (operation.outputUnitKey ?? '').trim();
    if (key && !unitNames.has(key)) {
      unitNames.set(key, unitDisplayName({ key, outputUnitName: operation.outputUnitName }));
    }
  }
  const ownerViolationMessage = (message: string) => {
    let shown = message;
    for (const [key, name] of unitNames) {
      shown = shown.replaceAll(`“${key}”`, `“${name}”`).replaceAll(`unit ${key}`, `unit ${name}`);
    }
    return shown;
  };
  const chosenUnits = selectedPieceKeys.filter((k) => !byKey.has(k) && assembly.res.units.has(k));
  const shapedPieces = pieces.flatMap((piece) => {
    const found = pieceShapes?.get(pieceRefKey(piece.lineKey));
    return found ? [{ pieceLineKey: piece.lineKey, shapes: [found.piece] }] : [];
  });
  const candidatesByGhost = new Map(
    chosenGhosts.map((ghostKey) => {
      const previous = previousPieceShapes?.get(pieceRefKey(ghostKey));
      return [
        ghostKey,
        previous
          ? ghostCandidates(
              {
                pieceLineKey: ghostKey,
                shapes: [previous.piece],
                step: cardOperations[index],
                assembly: { pieces, operations: cardOperations },
              },
              shapedPieces,
              3,
            )
          : [],
      ] as const;
    }),
  );
  // The same composed heading the rail shows, so the open step and its row in the list are named
  // identically — they used to differ, because the rail fell back to the type while the editor
  // header printed only the type and the row printed `node`.
  const editorHeading =
    operationHeading({
      operationType: opType as Parameters<typeof operationHeading>[0]['operationType'],
      machineType: machineType as common_TechCardMachineType,
      // Оба сырых входа едут в общий резолв: mode якорит новые A2, OS читает легаси-строки.
      // здесь и «Topstitch» в пикере на два сантиметра выше.
      seamClass,
      topstitchMode,
      // ...А НАЗВАННАЯ РАБОТА БЬЁТ И ЕГО (R8). Именно здесь оставался остаток R6: шаг с классом шва
      // отстрочки, которому назначили работу без пункта, звался отстрочкой во всех заголовках,
      // пока пикер на два сантиметра выше называл его выбранной работой.
      work: workValue,
      workCatalog,
      zone: zoneValue as Parameters<typeof operationHeading>[0]['zone'],
      pieceNames: selectedPieceKeys.map(
        (k) =>
          byKey.get(k)?.name ??
          `▣ ${unitDisplayName({ key: k, outputUnitName: assembly.res.units.get(k)?.name })}`,
      ),
      note: noteValue,
    }) || 'new step';
  // A key that no longer resolves (its piece was deleted on the PATTERNS tab, or an older card
  // invented one through the removed picker) is SURFACED, not silently dropped — the save would
  // unlink it and nobody would know which operation lost a part.
  // Оборванная ссылка — это ключ, который НЕ деталь И НЕ узел. Без второй половины проверки
  // каждый вход-узел отрисовался бы красным «piece deleted»: узла нет в списке деталей по
  // определению, он не деталь.
  const danglingPieces = selectedPieceKeys.filter(
    (k) => !byKey.has(k) && !assembly.res.units.has(k),
  );
  const removePieceKey = (lineKey: string) => {
    const next = selectedPieceKeys.filter((k) => k !== lineKey);
    setValue(`operations.${index}.inputKeys`, next, { shouldDirty: true });
  };

  // ── ВЫВОДИМОСТЬ ЭТОГО ШАГА ─────────────────────────────────────────────────────────────────────
  //
  // ВЫВОД СЧИТАЕТСЯ ПО ДАННЫМ ЧЕЛОВЕКА, А НЕ ПО СВОИМ СОБСТВЕННЫМ. Подставленное вычитается из
  // снимка ПЕРЕД выводом, и без этого вышла бы петля с обратной связью: привязали нитку — источник
  // видит «нитка уже привязана» — подсказка гаснет — подстановка отзывается — источник снова видит
  // пустое. Экран мигал бы, а причина сидела бы в том, что система читает как факт собственную
  // догадку.
  const [applied, setApplied] = useState<{
    zone?: string;
    thread?: string;
    press?: { equipment: string; profileKey: string };
  }>({});
  const [dismissed, setDismissed] = useState<Set<SuggestedField>>(() => new Set());

  // ЧТО НАПИСАЛИ МЫ — В РЕФЕ, ЗАПИСЫВАЕТСЯ СИНХРОННО С `setValue`. Состояние `applied` рисует
  // метку и приезжает следующим рендером, а решение «это наша запись или ответ человека»
  // принимается в тот же миг, когда подписка приносит новое значение поля. Разница в один рендер
  // тут не мелочь: между записью и её отражением в состоянии наша же подстановка выглядела бы
  // ответом человека — и метка не появилась бы никогда.
  const wroteRef = useRef<{
    zone?: string;
    thread?: string;
    press?: { equipment: string; profileKey: string };
  }>({});

  // «ЧЕЛОВЕК ОЧИСТИЛ ПОЛЕ» РАСПОЗНАЁТСЯ ФОКУСОМ, А НЕ ЗНАЧЕНИЕМ, и это не вкус, а замер. Пустота
  // в поле при живой подстановке случается ДВАЖДЫ: регистрация контрола после монтирования формы
  // сбрасывает поле к дефолту (та самая ловушка «значение до монтирования» — видна на живом
  // бандле), и человек выбирает «—…—» пикером. По значению они неразличимы: маппер чтения кладёт
  // в пустую зону ЯВНЫЙ `UNKNOWN` (`schema.ts`, `o.zone || UNKNOWN`), то есть сброс и жест пишут
  // одну и ту же строку. Различает их фокус: сброс регистрации не фокусирует ничего, человек —
  // всегда. До касания контрола пустота лечится ПОВТОРНОЙ подстановкой (как и было), после —
  // принимается ответом: пустота тоже ответ, и подставлять обратно под курсором нельзя, иначе
  // селект выглядит сломанным, а единственным работающим жестом снятия остаётся метка.
  const zoneTouchedRef = useRef(false);
  const pressTouchedRef = useRef(false);

  const inference = useStepInference(index, pieces, bomLines, parkPresses, {
    zone: wroteRef.current.zone !== undefined,
    thread: wroteRef.current.thread,
    press: !!wroteRef.current.press,
  });

  const zoneSuggested = inference.zone.value;
  const threadSuggested = inference.thread.lineKey;
  const pressSuggested = inference.press.pressEquipment;
  const pressProfileSuggested = inference.press.profileKey;

  /** Человек ответил сам — поле его. Больше не предлагаем на этом шаге. */
  const dismiss = useCallback((field: SuggestedField) => {
    delete wroteRef.current[field];
    setDismissed((prev) => (prev.has(field) ? prev : new Set(prev).add(field)));
    setApplied((prev) => {
      if (prev[field] === undefined) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  // ЗОНА. Подставляется только в незаполненное; исчезло основание — подстановка ОТЗЫВАЕТСЯ, потому
  // что пока метка стоит, значение наше, а не человека. Зона входит в подпись карточки, и оставить
  // на ней утверждение, которого система уже не выводит, — это ровно тот тихий дефект, ради
  // которого весь этот кусок сделан видимым.
  //
  // СОСТОЯНИЕ ПОЛЯ БЕРЁТСЯ ИЗ ПОДПИСКИ, А НЕ ИЗ `getValues`, И ЭТО НЕ СТИЛЬ. Эффекты ребёнка
  // выполняются РАНЬШЕ эффекта монтирования формы, а до него `getValues` отвечает из
  // `_defaultValues`: подстановка читала «пусто» там, где значение уже стояло, и не видела, что
  // её собственная запись не доехала. Подписка отвечает одинаково в любой момент жизни формы.
  //
  // «ЧЕЛОВЕК ТРОНУЛ КОНТРОЛ» ОПРЕДЕЛЯЕТСЯ ЗДЕСЬ, А НЕ КОЛБЭКОМ СЕЛЕКТА, И ЭТО ПОЧИНКА, А НЕ ВКУС.
  // `onValueChange` у Radix срабатывает и на ВНЕШНЕЕ изменение управляемого значения — то есть на
  // нашу же подстановку. Повешенное на него снятие метки гасило подсказку в тот же кадр, в
  // котором она появлялась, и выглядело это как «вывод не работает».
  useEffect(() => {
    if (frozen || dismissed.has('zone')) return;
    const ours = wroteRef.current.zone;
    if (ours !== undefined && !zoneIsUnset(zoneValue) && zoneValue !== ours) {
      dismiss('zone'); // человек выбрал своё поверх подставленного — значение остаётся ему
      return;
    }
    // ЧЕЛОВЕК ОЧИСТИЛ ПОЛЕ ПИКЕРОМ («— zone —») ПОВЕРХ ПОДСТАВЛЕННОГО. Пустота — тоже его ответ.
    // Жест распознаётся фокусом (см. довод у `zoneTouchedRef`): сброс регистрации контрола пишет
    // ту же пустоту, но без фокуса, — и лечится повторной подстановкой ветками ниже.
    if (ours !== undefined && zoneIsUnset(zoneValue) && zoneTouchedRef.current) {
      dismiss('zone');
      return;
    }
    if (ours === undefined && !zoneIsUnset(zoneValue)) return; // чужой ответ не трогаем никогда
    if (zoneSuggested) {
      wroteRef.current.zone = zoneSuggested;
      if (zoneValue !== zoneSuggested) {
        noteSuggested?.(index, 'zone', zoneSuggested);
        setValue(`operations.${index}.zone`, zoneSuggested, { shouldDirty: false });
      }
      if (applied.zone !== zoneSuggested) setApplied((prev) => ({ ...prev, zone: zoneSuggested }));
      return;
    }
    if (ours === undefined) return;
    delete wroteRef.current.zone;
    if (!zoneIsUnset(zoneValue)) {
      noteSuggested?.(index, 'zone', NONE_ZONE);
      setValue(`operations.${index}.zone`, NONE_ZONE, { shouldDirty: false });
    }
    setApplied((prev) => {
      const next = { ...prev };
      delete next.zone;
      return next;
    });
  }, [zoneSuggested, zoneValue, applied.zone, frozen, dismissed, index, setValue, dismiss]);

  // НИТКА. Привязка — это добавление ключа в тот же список, куда его кладёт человек, поэтому
  // отзыв обязан снимать РОВНО наш ключ и не трогать соседние.
  useEffect(() => {
    if (frozen || dismissed.has('thread')) return;
    const ours = wroteRef.current.thread;
    if (threadSuggested) {
      if (ours === threadSuggested && selectedBomKeys.includes(threadSuggested)) return;
      wroteRef.current.thread = threadSuggested;
      const others = selectedBomKeys.filter((k) => k !== ours && k !== threadSuggested);
      noteSuggested?.(index, 'bomLineKeys', { remove: ours, add: threadSuggested });
      setValue(`operations.${index}.bomLineKeys`, [...others, threadSuggested], {
        shouldDirty: false,
      });
      if (applied.thread !== threadSuggested) {
        setApplied((prev) => ({ ...prev, thread: threadSuggested }));
      }
      return;
    }
    if (ours === undefined) return;
    delete wroteRef.current.thread;
    if (selectedBomKeys.includes(ours)) {
      noteSuggested?.(index, 'bomLineKeys', { remove: ours });
      setValue(
        `operations.${index}.bomLineKeys`,
        selectedBomKeys.filter((k) => k !== ours),
        { shouldDirty: false },
      );
    }
    setApplied((prev) => {
      const next = { ...prev };
      delete next.thread;
      return next;
    });
  }, [threadSuggested, selectedBomKeys, applied.thread, frozen, dismissed, index, setValue]);

  // УТЮГ. Оборудование и ключ профиля едут ПАРОЙ: ключ без оборудования сервер отвергает, а
  // оборудование без ключа на карточке с одним профилем — половина ответа, которую человеку
  // пришлось бы дописывать вторым жестом.
  useEffect(() => {
    if (frozen || dismissed.has('press')) return;
    const ours = wroteRef.current.press;
    const eqSet = !!pressEquipment && pressEquipment !== NONE_PRESS_EQUIPMENT;
    if (ours && eqSet && pressEquipment !== ours.equipment) {
      dismiss('press');
      return;
    }
    // Человек очистил оборудование пикером («— equipment —») поверх подставленного — тот же жест,
    // что у зоны: пустота — его ответ, обратно не подставляем. Фокус отличает жест от сброса
    // регистрации контрола (см. `pressTouchedRef`).
    if (ours && !eqSet && pressTouchedRef.current) {
      dismiss('press');
      return;
    }
    if (!ours && eqSet) return;
    if (pressSuggested) {
      wroteRef.current.press = { equipment: pressSuggested, profileKey: pressProfileSuggested };
      if (pressEquipment !== pressSuggested) {
        noteSuggested?.(index, 'pressEquipment', pressSuggested);
        setValue(`operations.${index}.pressEquipment`, pressSuggested, { shouldDirty: false });
      }
      if (pressProfileSuggested && pressProfileKey !== pressProfileSuggested) {
        noteSuggested?.(index, 'pressProfileKey', pressProfileSuggested);
        setValue(`operations.${index}.pressProfileKey`, pressProfileSuggested, {
          shouldDirty: false,
        });
      }
      if (applied.press?.equipment !== pressSuggested) {
        setApplied((prev) => ({
          ...prev,
          press: { equipment: pressSuggested, profileKey: pressProfileSuggested },
        }));
      }
      return;
    }
    if (!ours) return;
    delete wroteRef.current.press;
    if (eqSet) {
      noteSuggested?.(index, 'pressEquipment', NONE_PRESS_EQUIPMENT);
      setValue(`operations.${index}.pressEquipment`, NONE_PRESS_EQUIPMENT, { shouldDirty: false });
    }
    if (ours.profileKey && pressProfileKey) {
      noteSuggested?.(index, 'pressProfileKey', '');
      setValue(`operations.${index}.pressProfileKey`, '', { shouldDirty: false });
    }
    setApplied((prev) => {
      const next = { ...prev };
      delete next.press;
      return next;
    });
  }, [
    pressSuggested,
    pressProfileSuggested,
    pressEquipment,
    pressProfileKey,
    applied.press?.equipment,
    frozen,
    dismissed,
    index,
    setValue,
    dismiss,
  ]);

  // ПОДСТАВЛЕННОЕ НЕ ЖИВЁТ ДОЛЬШЕ СВОЕЙ МЕТКИ. Редактор размонтируется при смене выбранного шага,
  // и `wroteRef`/`applied` умирают вместе с ним — а значение, написанное нами, оставалось в форме
  // БЕЗ метки, при следующем открытии шага сходило за ответ человека («чужой ответ не трогаем») и
  // уезжало с сохранением немаркированным фактом. Хуже всего это нитке: её чип неотличим от
  // привязанного руками. Поэтому при размонтировании неснятая подстановка ОТЗЫВАЕТСЯ; заново
  // открытый шаг предложит её снова — уже с меткой. Сохранение при ОТКРЫТОМ шаге значение увозит —
  // но там метка стоит на экране, это и есть контракт «на глазах и с меткой».
  //
  // ДВЕ ЗАЩИТЫ ВНУТРИ: (а) отзывается только значение, всё ещё РАВНОЕ нашему, — ответ человека
  // поверх и сдвиг индексов при удалении шага не трогаются; (б) значение, совпадающее с БАЗОЙ
  // формы (defaultValues), не трогается вовсе: после сохранения база = сервер, и «отозвать» его —
  // значит молча разъехаться с сохранённым, то есть подготовить стирание следующим сохранением.
  const indexRef = useRef(index);
  indexRef.current = index;
  // ОТЗЫВ ПОДСТАНОВОК — одна функция на два случая: размонтирование редактора и запись каркаса,
  // которая сейчас заменит или сдвинет строки (`revokeSuggestions`): снимок «до» обязан видеть
  // шаг таким, каким его оставил человек, а не с подставленным значением без метки.
  const revokeAll = useRef<() => void>(() => {});
  revokeAll.current = () => {
    const wrote = wroteRef.current;
    // Локальный `index` НАРОЧНО затеняет проп значением на момент размонтирования: сдвиг
    // индексов при удалении шага не должен отзывать значение чужого шага, а путь записи обязан
    // читаться разметочной проверкой роундтрипа тем же паттерном, что у остальных эффектов.
    const index = indexRef.current;
    const base = (form.formState.defaultValues?.operations?.[index] ?? {}) as {
      zone?: string;
      bomLineKeys?: string[];
      pressEquipment?: string;
      pressProfileKey?: string;
    };
    if (wrote.zone !== undefined) {
      const cur = getValues(`operations.${index}.zone`);
      if (cur === wrote.zone && base.zone !== wrote.zone) {
        noteSuggested?.(index, 'zone', NONE_ZONE);
        setValue(`operations.${index}.zone`, NONE_ZONE, { shouldDirty: false });
      }
    }
    if (wrote.thread) {
      const keys = (getValues(`operations.${index}.bomLineKeys`) ?? []) as string[];
      if (keys.includes(wrote.thread) && !(base.bomLineKeys ?? []).includes(wrote.thread)) {
        noteSuggested?.(index, 'bomLineKeys', { remove: wrote.thread });
        setValue(
          `operations.${index}.bomLineKeys`,
          keys.filter((k) => k !== wrote.thread),
          { shouldDirty: false },
        );
      }
    }
    if (wrote.press) {
      const eq = getValues(`operations.${index}.pressEquipment`);
      if (eq === wrote.press.equipment && base.pressEquipment !== wrote.press.equipment) {
        noteSuggested?.(index, 'pressEquipment', NONE_PRESS_EQUIPMENT);
        setValue(`operations.${index}.pressEquipment`, NONE_PRESS_EQUIPMENT, {
          shouldDirty: false,
        });
        if (
          wrote.press.profileKey &&
          getValues(`operations.${index}.pressProfileKey`) === wrote.press.profileKey &&
          base.pressProfileKey !== wrote.press.profileKey
        ) {
          noteSuggested?.(index, 'pressProfileKey', '');
          setValue(`operations.${index}.pressProfileKey`, '', { shouldDirty: false });
        }
      }
    }
    wroteRef.current = {};
  };
  useEffect(() => {
    return () => revokeAll.current();
    // Пустые зависимости НАРОЧНО: отзыв — только на настоящем размонтировании. Пересборка эффекта
    // на смене index отзывала бы по СТАРОМУ индексу значение уже другого шага.
  }, []);
  useEffect(() => {
    if (!revokeSuggestions) return;
    const revoke = () => revokeAll.current();
    revokeSuggestions.current = revoke;
    return () => {
      if (revokeSuggestions.current === revoke) revokeSuggestions.current = null;
    };
  }, [revokeSuggestions]);

  // The chip row IS the material link. The legacy single `bomLineKey` went with the break — it
  // asked the same question with room for one answer, and an operation genuinely takes several.
  const linkedMaterialLines = selectedBomKeys
    .map((k) => bomLines.find((b) => b.lineKey === k))
    .filter(Boolean) as BomLine[];
  const linkedMaterials = linkedMaterialLines.filter(
    (line) =>
      (activeKind?.id !== 'B1' || !isBindingLine(line)) &&
      (activeKind?.id !== 'A2' || !isTopstitchThreadLine(line)),
  );
  const quantityStep = qtyStepFromFormOperation(
    {
      operationNumber: storedOperationNumber,
      operationType: opType,
      machineType,
      placementCount,
      bomLineKeys: selectedBomKeys,
    },
    serverOperations?.find((operation) => operation.operationNumber === storedOperationNumber),
  );
  const buttonArticleIds = linkedMaterials
    .filter((line) => line.kind === 'TECH_CARD_BOM_KIND_BUTTON')
    .flatMap((line) => {
      const defaultId = wireIntOf(line.materialId);
      if (!colorwayArticles?.colorways.length) return defaultId > 0 ? [defaultId] : [];
      return colorwayArticles.colorways.flatMap(({ pinsByLineKey }) => {
        const pins = pinsByLineKey.get(line.lineKey?.trim() ?? '');
        if (!pins) return [];
        return pins
          .map((pin) => (wireIntOf(pin) > 0 ? wireIntOf(pin) : defaultId))
          .filter((id) => id > 0);
      });
    });
  const articleHoleValues = [...new Set(buttonArticleIds)].map(
    (id) => colorwayArticles?.materialById.get(id)?.hardwareAttrs?.buttonHoles,
  );
  const distinctArticleHoles = [
    ...new Set(articleHoleValues.filter((holes): holes is number => holes != null && holes > 0)),
  ];
  const buttonArticleHoles =
    articleHoleValues.length > 0 &&
    articleHoleValues.every((holes) => holes != null && holes > 0) &&
    distinctArticleHoles.length === 1
      ? distinctArticleHoles[0]
      : null;
  const bomOutOfRange = selectedBomKeys.length > linkedMaterialLines.length;
  const unlinkedBoms = linkableBoms.filter(
    (line) =>
      !selectedBomKeys.includes(line.lineKey ?? '') &&
      (activeKind?.id !== 'B1' || !isBindingLine(line)),
  );
  // Grouped for the reveal: six sections in one flat pile would read as undifferentiated, and
  // «нитки основных швов» sitting next to «основная молния» invites the wrong pick. linkableBoms is
  // already sorted into section order, so a Map keeps the groups in that order too. Not memoised on
  // purpose — unlinkedBoms is a fresh array every render, so a useMemo over it would recompute
  // anyway while costing a dependency that lies about being stable.
  //
  // Within that, ЧТО ЭТО ЗА ПОЗИЦИЯ (0278) does the actual suggesting: a button-attach step offers
  // buttons and snaps before the rest of the фурнитура, and the group holding them leads. This only
  // ever REORDERS — never filters — so a step that genuinely takes something unexpected is one
  // glance further down rather than unreachable, and a card whose lines carry no kind yet reads
  // exactly as it did before. Since 0306 the hunch comes off the MACHINE for every sewing step —
  // the step type stopped naming one.
  // ВИД ДОБАВЛЯЕТ СВОИ ВИДЫ МАТЕРИАЛА К ПОДСКАЗКЕ, А НЕ ФИЛЬТРУЕТ СПИСОК. Кнопка, хольнитен и
  // люверс различаются ТОЛЬКО строкой BOM, поэтому пункт обязан поднять нужные виды наверх; но
  // отфильтровать остальные он права не имеет — шаг, законно берущий что-то неожиданное, должен
  // остаться в одном взгляде отсюда, а не стать недостижимым (тот же довод, что у
  // `preferredBomKinds`: это эвристика показа, а не правило хранения).
  const preferredKinds = new Set<string>([
    ...preferredBomKinds(opType, machineType),
    ...(activeKind?.bomKinds ?? []),
  ]);
  const isPreferred = (b: BomLine) => !!b.kind && preferredKinds.has(b.kind);
  const unlinkedBySection = (() => {
    const groups = new Map<string, BomLine[]>();
    for (const b of unlinkedBoms) {
      const section = b.section ?? '';
      const bucket = groups.get(section);
      if (bucket) bucket.push(b);
      else groups.set(section, [b]);
    }
    for (const lines of groups.values()) {
      lines.sort((a, b) => Number(isPreferred(b)) - Number(isPreferred(a)));
    }
    return Array.from(groups.entries()).sort(
      ([, a], [, b]) => Number(b.some(isPreferred)) - Number(a.some(isPreferred)),
    );
  })();

  // Which article each colourway actually takes for the slots this step consumes. THE reason the
  // link is worth having: the operation names the role and stays colourway-agnostic, so without
  // this a technologist reading the step cannot tell that BLK takes an antique-brass zip where
  // BONE takes silver. Resolution mirrors the server (pin → slot default → none).
  //
  // Not memoised, for the same reason as unlinkedBySection above: linkedMaterials is rebuilt on
  // every render, so a useMemo keyed on it would recompute anyway while claiming a stability it
  // does not have.
  // «Пришить кнопки», у которых не привязана ни одна кнопка. Checked against the LINKED lines, so
  // it clears the moment the operator picks one. Both axes have an opinion: the step type answers
  // for fusing, the machine for the button-attach automat.
  const expects =
    OPERATION_TYPE_EXPECTS[opType as common_TechCardOperationType] ??
    (isMachineStep ? MACHINE_TYPE_EXPECTS[machineType as common_TechCardMachineType] : undefined);
  const expectsMaterial =
    expects && !linkedMaterials.some((b) => b.section === expects.section) ? expects : null;
  // No label line to pick and none can be made here: they are made on the labels tab.
  const noLabelToPick =
    expectsMaterial?.section === LABEL_SECTION &&
    !unlinkedBoms.some((b) => b.section === LABEL_SECTION);
  const openLabelsTab = () =>
    setStepParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', 'labels');
        next.delete('sample');
        next.delete('fits');
        return next;
      },
      { replace: true },
    );

  // A pin that no longer resolves (its callout was deleted from the drawing) keeps a visible,
  // re-selectable option instead of reading as «— пин —» — the same defensive fallback the issues
  // list uses for a removed operation.
  const rowPinOptions = useMemo(() => {
    if (!calloutNumber || pinOptions.some((o) => o.value === calloutNumber)) return pinOptions;
    return [
      ...pinOptions,
      { value: calloutNumber, label: `#${calloutNumber} — not found (removed?)` },
    ];
  }, [pinOptions, calloutNumber]);

  // WHICH PROFILE OF THE PARK THIS STEP POINTS AT. Narrowed to the machine the step runs on,
  // because a profile of another type is a FieldViolation on save, not a preference — and the
  // «inherit» option says what leaving it blank would actually do, which depends entirely on how
  // many profiles of that machine the card holds: one is inherited by type, two are ambiguous and
  // inherit nothing at all (§3). A dangling key keeps a visible option, like the sketch pin above:
  // the save detaches it silently, so the picker is the only place that can still say so.
  const machineProfileOptions = useMemo(() => {
    const ofType = parkMachines.filter(
      (m) => m.machineType === machineType && (m.profileKey ?? '').trim(),
    );
    const inheritLabel =
      ofType.length === 1
        ? `inherit: ${machineProfileName(ofType[0])}`
        : ofType.length === 0
          ? 'no profile for this machine'
          : `— pick one of ${ofType.length} —`;
    const opts = [
      { value: PROFILE_INHERIT, label: inheritLabel },
      ...ofType.map((m) => ({ value: m.profileKey ?? '', label: machineProfileName(m) })),
    ];
    const key = machineProfileKey.trim();
    if (key && !opts.some((o) => o.value === key)) {
      opts.push({ value: key, label: `#${key.slice(-6)} — profile not found (removed?)` });
    }
    return opts;
  }, [parkMachines, machineType, machineProfileKey]);

  // The ВТО twin, with one extra narrowing the machines have no equivalent of: a press profile
  // declares WHICH PROCESS it is for, so a fusing profile is not offered on a разутюжка. It is not
  // a courtesy — the process is half of what a press profile MEANS, and the ladder now refuses a
  // mismatch at both rungs, the named one included (resolvePressProfile). What the picker still
  // does not do is HIDE a mismatch that is already chosen: the reference survives the save (the
  // server checks only the equipment on the key), so a profile whose process was changed on the
  // defaults tab has to stay listed, or the step would hold a pointer the operator cannot see or
  // remove — and the settings would simply be gone from the step's placeholders with nothing on
  // screen saying why.
  const pressProfileOptions = useMemo(() => {
    const usable = parkPresses.filter(
      (p) =>
        p.pressEquipment === pressEquipment &&
        (p.profileKey ?? '').trim() &&
        (pressProfileFitsStep(p, opType) || p.profileKey === pressProfileKey),
    );
    // Counted over what would ACTUALLY be inherited (the strict predicate), so the option cannot
    // say «pick one of 2» because of a mismatched profile that is only listed to stay removable.
    const inheritable = usable.filter((p) => pressProfileFitsStep(p, opType));
    const inheritLabel =
      inheritable.length === 1
        ? `inherit: ${pressProfileName(inheritable[0])}`
        : inheritable.length === 0
          ? 'no profile for this equipment'
          : `— pick one of ${inheritable.length} —`;
    const opts = [
      { value: PROFILE_INHERIT, label: inheritLabel },
      // THE MISMATCH IS LISTED AND SAID OUT LOUD. Listing it silently would be the worse half of
      // both worlds: the step reads as pointing at a mode whose temperature is nowhere on screen,
      // and the sheet prints «not set» beside a profile the picker shows as chosen. The label
      // names the process it IS for, because that is what has to change for it to answer here —
      // either the profile's process on the defaults tab, or this step's own pick.
      ...usable.map((p) => ({
        value: p.profileKey ?? '',
        label: pressProfileFitsStep(p, opType)
          ? pressProfileName(p)
          : `${pressProfileName(p)} — ${pressProcessShort(p.operationType) || 'another process'} only, nothing inherited`,
      })),
    ];
    const key = pressProfileKey.trim();
    if (key && !opts.some((o) => o.value === key)) {
      opts.push({ value: key, label: `#${key.slice(-6)} — profile not found (removed?)` });
    }
    return opts;
  }, [parkPresses, pressEquipment, pressProfileKey, opType]);

  // --- СВОДКИ ЗОНЫ СВОЙСТВ: ЧТО ШАГ ГОВОРИТ, СЛОЖИВ СВОЁ И УНАСЛЕДОВАННОЕ -----------------------
  //
  // Считает это ТОТ ЖЕ композитор, что и печатный лист (`effectiveMachineSettings` /
  // `effectivePressSettings`): сводка, написанная здесь вторым разом, разошлась бы с бумагой ровно
  // там, где бумагу никто не сверяет. `overridden` тут не нужен — это одна строка для чтения, а
  // не колонка настроек, и правится она в створке.
  const machineSummaryText = isMachineStep
    ? effectiveMachineSettings(
        {
          threadCount,
          needleType,
          needleSizeNm,
          threadTension,
          threadTensionNote,
          attachmentKind,
          attachmentSizeMm,
          stitchesPerCm,
          stitchWidthMm,
        },
        machineProfile,
        // КАРТОЧНАЯ ПЛОТНОСТЬ — ТОЛЬКО ТАМ, ГДЕ СТРОЧКА ЕСТЬ, и вопрос этот теперь общий с бумагой.
        // Здесь она передавалась БЕЗУСЛОВНО, а печатный лист держал свой предикат, — и на шаге
        // термоленты или ультразвука сводка показывала унаследованные «4 st/cm (2.5 mm)» там, где
        // бумага молчала. Молчала она по делу: эти две машины соединяют теплом, стежка у них нет
        // вовсе (оттого нет и номера по ISO 4915). Расходились не числа, а право числа тут быть.
        stepLaysStitches(opType, machineType) ? cardStitchDensity : undefined,
      )
        .map((x) => x.text)
        .join(' · ')
    : '';
  const pressSummaryText = ownsPressSettings
    ? effectivePressSettings(
        { pressTemperatureC, pressDwellSec, pressPressureNCm2, pressSteam, pressCloth },
        pressProfile,
      )
        .map((x) => x.text)
        .join(' · ')
    : '';
  // ШОВ — три факта, и припуск читается ПО ЛЕСТНИЦЕ: собственный, иначе карточный / цеховой. Иначе
  // строка сказала бы «припуск не указан» на шаге, который его исправно наследует.
  //
  // ЛЕСТНИЦУ И СЛОВА ДЕРЖИТ ОБЩИЙ СОСТАВИТЕЛЬ, А НЕ ЭТА СТРОКА. Здесь стояла ручная сборка, и её
  // не было на второй поверхности: карта примерки печатала «SA 10 mm» и умела назвать ТОЛЬКО
  // собственное значение, так что исправно унаследованный припуск был виден в редакторе и не был
  // виден на карте. Ступени по-прежнему собирает редактор (`inherited` ниже читает те же два
  // источника для плейсхолдера поля), а ПОРЯДОК ступеней и слова их источников — общие.
  //
  // ЗАОДНО ВЕРНУЛИСЬ МИЛЛИМЕТРЫ: ручная сборка писала «allowance 10 mm» у собственного значения и
  // «allowance 10 (card)» у унаследованного, потому что источник склеивался со ступенью раньше,
  // чем к числу успевала пристать единица. Плейсхолдер поля так и печатает — и правильно, единицу
  // там называет подпись поля, — а в бегущей строке рядом с «6 mm from the edge» голое число
  // читается в тех единицах, в которых читатель работает.
  // Есть ли у шага шов — по его СОБСТВЕННОМУ классу: карточный стандарт есть у всех шагов.
  const hasSeam = operationHasSeam(opType, seamClass);
  const seamSummaryText = [
    hasSeam ? seamClassLabel(effectiveSeam) : '',
    seamAllowanceText({
      own: seamAllowanceMm,
      card: cardAllowanceMm,
      workshop: shopAllowanceMm,
      operationType: opType,
      seamClass,
    }),
    seamSecuringLabel(seamSecuring),
  ]
    .filter(Boolean)
    .join(' · ');
  // Сводка шва — там, где шов есть. У подрезки, чистки и упаковки строка «seam · припуск 10 мм
  // (карточка)» верна и бессмысленна: она называет карточный стандарт, а не факт этого шага, — и
  // три таких строки подряд учат не читать сводки вовсе.
  const showSeamSummary = showSewingOverrides && (hasSeam || seamAllowanceMm.trim() !== '');
  const setupSummaryText = [
    isMachineStep && machineType !== NONE_MACHINE ? machineTypeLabel(machineType) : '',
    isPressStep && pressEquipment !== NONE_PRESS_EQUIPMENT
      ? pressEquipmentLabel(pressEquipment)
      : '',
    !isMachineStep && !isPressStep
      ? OPERATION_TYPE_LABELS[opType as common_TechCardOperationType] ?? ''
      : '',
    machineSummaryText,
    pressSummaryText,
    showSeamSummary ? seamSummaryText : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const frontFields = new Set([
    'work',
    'zone',
    'smv',
    'inputKeys',
    'bomLineKeys',
    'media',
    'outputUnitKey',
    'outputUnitName',
    'note',
  ]);
  if (showIdentityOperation) frontFields.add('operationType');
  if (showIdentityMachine) frontFields.add('machineType');
  if (showIdentityEquipment) frontFields.add('pressEquipment');
  if (showIdentityPressAction) frontFields.add('pressAction');
  if (showIdentityDiscriminator && stepDiscriminator) frontFields.add(stepDiscriminator.field);
  if (showPressToward) frontFields.add('pressToward');
  const howFields: Record<typeof howKind, readonly string[]> = {
    fuse: ['workVariant'],
    'press-action': ['pressAction'],
    join: ['seamKind'],
    topstitch: ['seamKind', 'topstitchMode', 'topstitchWidthMm', 'topstitchRows'],
    bind: ['seamKind', 'bindingStyle'],
    hem: ['seamKind', 'topstitchWidthMm'],
    buttonhole: ['buttonholeStyle', 'cutLengthMm', 'buttonholeOrientation', 'placementCount'],
    button: ['buttonHoles', 'attachPattern', 'placementCount', 'pitchMm'],
    zip: ['zipperApplication'],
    bartack: ['bartackLengthMm'],
    label: ['labelAttachStitch'],
    gather: ['fullnessRatio'],
    none: [],
  };
  howFields[howKind].forEach((field) => frontFields.add(field));
  const hasSetupError = Object.keys(stepErrors ?? {}).some((field) => !frontFields.has(field));
  useEffect(() => {
    if (!stitchFocusField || !stitchEditorHandoff) return;
    if (!stitchEditorHandoff.ok) {
      setStepParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete('stitch');
          return next;
        },
        { replace: true },
      );
      return;
    }
    if (stitchEditorHandoff.openSetup && !overridesOpen && !hasSetupError) {
      setOverridesOpen(true);
      return;
    }
    const frame = requestAnimationFrame(() => {
      const target = stitchEditorRootRef.current?.querySelector<HTMLElement>(
        `[data-stitch-editor-target="${stitchEditorHandoff.target}"]`,
      );
      if (!target) return;
      const focusable = target.matches('button,input,select,textarea,[role="button"],[tabindex]')
        ? target
        : target.querySelector<HTMLElement>(
            'button,input,select,textarea,[role="button"],[tabindex]',
          );
      target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      focusable?.focus({ preventScroll: true });
      setStepParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete('stitch');
          return next;
        },
        { replace: true },
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [hasSetupError, overridesOpen, setStepParams, stitchEditorHandoff, stitchFocusField]);

  // THE PRESET EFFECT AND THE THREAD AUTO-FILL BOTH LIVED HERE, and both are gone: nothing is
  // pre-filled from the step type any more. What replaces them is the PLACEHOLDER — the inherited
  // value is shown with its source and stored nowhere, which is the whole difference between «the
  // technologist chose 4 threads» and «it defaulted to 4».

  const variantOneEditor = (
    <>
      <div className='mb-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-hairline pb-2'>
        <StepHeaderIcon index={index} />
        <Text size='default' component='h4' className='shrink-0 tabular-nums'>
          {opNumber}
        </Text>
        <Text
          size='control'
          variant='uppercase'
          tracking='label'
          component='span'
          className='line-clamp-2 min-w-36 flex-1 break-words'
          title={editorHeading}
          data-editor-heading={index}
        >
          {editorHeading}
        </Text>
        <div className='ml-auto flex flex-wrap items-center justify-end gap-2'>
          {draft && (
            <Button
              type='button'
              variant='underline'
              size='xs'
              disabled={frozen}
              onClick={onMarkReviewed}
              data-editor-draft={index}
            >
              mark reviewed
            </Button>
          )}
          {review.trim() && review.trim() !== 'orphan' && (
            <Button
              type='button'
              variant='underline'
              size='xs'
              disabled={frozen}
              onClick={onReviewAccepted}
              data-editor-review={index}
            >
              accept review
            </Button>
          )}
          <span className='flex items-center gap-6'>
            <StepSeamsDoor index={index} onOpen={setSeamPicker} />
            <span className='hidden items-center gap-6 sm:flex'>
              <Button type='button' variant='underline' size='xs' onClick={onInsertAfter}>
                + below
              </Button>
              <Button type='button' variant='underline' size='xs' onClick={onRemove}>
                remove
              </Button>
            </span>
          </span>
        </div>
      </div>

      <div className='@container/identity grid grid-cols-2 gap-2'>
        <ProducesBlock
          index={index}
          inputKeys={selectedPieceKeys}
          pieces={pieces}
          assembly={assembly}
          onEdit={onEdit}
        />
        <div
          className='col-span-2 space-y-px sm:col-span-1'
          data-kind-picker={index}
          data-step-work={workValue || undefined}
        >
          <Text size='micro' variant='label' tracking='label' className='leading-none uppercase'>
            kind
          </Text>
          <Combobox
            name={`operationWork-${index}`}
            placeholder='kind'
            searchPlaceholder='search'
            valueLabel={workLabel}
            filter={filterWorks}
            onSelect={applyWork}
            readOnly={frozen}
          />
        </div>
        <div
          className='col-span-2 col-start-1 space-y-px @min-[40rem]/identity:col-span-1'
          onFocusCapture={() => {
            zoneTouchedRef.current = true;
          }}
        >
          <SelectField
            name={`operations.${index}.zone`}
            label='zone *'
            items={zoneOptions}
            className={selectNoGrow}
          />
        </div>
        <div className='col-span-2 grid grid-cols-1 gap-2 @min-[20rem]/identity:grid-cols-2 @min-[40rem]/identity:col-span-1'>
          <StepTimeField name={`operations.${index}.smv`} label='time, min' />
          <StepTimeField
            name={`operations.${index}.seamToleranceMm`}
            label='seam tol, mm'
            what='tolerance'
            step={1}
            empty={DEFAULT_SEAM_TOLERANCE_MM}
          />
        </div>
        {showIdentityOperation && (
          <SelectField
            name={`operations.${index}.operationType`}
            label='operation *'
            items={operationTypeOptionsFor(opType)}
            onAfterChange={afterKindField('operationType', opType)}
            className={selectNoGrow}
          />
        )}
        {showIdentityMachine && (
          <SelectField
            name={`operations.${index}.machineType`}
            label='machine *'
            onAfterChange={afterKindField('machineType', machineType)}
            items={
              askedMachines
                ? machineTypeOptionsFor(machineType).filter(
                    (option) =>
                      askedMachines.includes(option.value) || option.value === machineType,
                  )
                : machineTypeOptionsFor(machineType)
            }
            className={selectNoGrow}
          />
        )}
        {showIdentityEquipment && (
          <div
            className='space-y-px'
            onFocusCapture={() => {
              pressTouchedRef.current = true;
            }}
          >
            <SelectField
              name={`operations.${index}.pressEquipment`}
              label='equipment *'
              items={pressEquipmentOptions}
              className={selectNoGrow}
            />
          </div>
        )}
        {showIdentityPressAction && (
          <SelectField
            name={`operations.${index}.pressAction`}
            label='press action'
            items={stepEnumOptions(PRESS_ACTION_LABELS, '— not stated —', pressAction)}
            className={selectNoGrow}
          />
        )}
        {showIdentityDiscriminator && stepDiscriminator && (
          <SelectField
            name={`operations.${index}.${stepDiscriminator.field}`}
            label={stepDiscriminator.label}
            items={stepEnumOptions(
              stepDiscriminator.labels,
              stepDiscriminator.unset,
              discriminatorValue,
            )}
            className={selectNoGrow}
          />
        )}
      </div>

      {isLabelStep && (
        <OperationLabelPicker
          index={index}
          frozen={frozen}
          attachment={workValue === ATTACH_LABEL_WORK}
        />
      )}

      {activeKind?.id === 'A2' && (
        <div data-stitch-editor-target='thread'>
          <OperationTopstitchThreadPicker
            index={index}
            lines={bomLines}
            frozen={frozen}
            articles={colorwayArticles}
          />
        </div>
      )}

      {activeKind?.id === 'B1' && (
        <OperationBindingPicker
          index={index}
          lines={bomLines}
          frozen={frozen}
          isEditorFrozen={isEditorFrozen}
          articles={colorwayArticles}
        />
      )}

      {((howKind !== 'none' && howKind !== 'label') || showPressToward) && (
        <>
          <GroupLabel>how</GroupLabel>
          {howKind === 'fuse' && <WorkVariantTiles index={index} label='' />}
          {howKind === 'press-action' && <PressActionTiles index={index} />}
          {howKind === 'join' && <SeamKindTiles index={index} family='join' label='' />}
          {howKind === 'bind' && <SeamKindTiles index={index} family='bind' label='' />}
          {howKind === 'hem' && (
            <div className='space-y-2'>
              <SeamKindTiles index={index} family='hem' label='' />
              {showTopstitchWidth && (
                <div className='grid grid-cols-2 gap-2'>
                  <DecimalField
                    name={`operations.${index}.topstitchWidthMm`}
                    label='distance, mm'
                    maxDecimals={1}
                    data-stitch-editor-target='offset'
                  />
                </div>
              )}
            </div>
          )}
          {howKind === 'topstitch' && (
            <div className='space-y-2'>
              <div className='grid grid-cols-2 gap-2 sm:grid-cols-3'>
                <div data-stitch-editor-target='type'>
                  <SelectField
                    name={`operations.${index}.topstitchMode`}
                    label='at'
                    onAfterChange={afterKindField('topstitchMode', topstitchMode)}
                    items={topstitchModeOptionsFor(topstitchMode)}
                    className={selectNoGrow}
                  />
                </div>
                <TopstitchEdgeSelect index={index} className={selectNoGrow} />
                {showTopstitchWidth && (
                  <DecimalField
                    name={`operations.${index}.topstitchWidthMm`}
                    label='distance, mm'
                    maxDecimals={1}
                    data-stitch-editor-target='offset'
                  />
                )}
              </div>
              <TopstitchRowTiles index={index} label='' />
            </div>
          )}
          {howKind === 'buttonhole' && (
            <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
              <SelectField
                name={`operations.${index}.buttonholeStyle`}
                label='shape'
                items={stepEnumOptions(BUTTONHOLE_STYLE_ITEMS, '— not stated —', buttonholeStyle)}
                className={selectNoGrow}
              />
              <DecimalField
                name={`operations.${index}.cutLengthMm`}
                label='cut, mm'
                maxDecimals={1}
              />
              <SelectField
                name={`operations.${index}.buttonholeOrientation`}
                label='direction'
                items={stepEnumOptions(
                  BUTTONHOLE_ORIENTATION_ITEMS,
                  '— not stated —',
                  buttonholeOrientation,
                )}
                className={selectNoGrow}
              />
              <InheritableNumberField
                name={`operations.${index}.placementCount`}
                label='repeats'
                value={placementCount}
              />
            </div>
          )}
          {howKind === 'button' && (
            <div className='space-y-2'>
              <ButtonAttachTiles index={index} show bomLines={bomLines} frozen={frozen} label='' />
              <div className='grid grid-cols-2 gap-2'>
                <InheritableNumberField
                  name={`operations.${index}.placementCount`}
                  label='repeats'
                  value={placementCount}
                />
                <DecimalField
                  name={`operations.${index}.pitchMm`}
                  label='pitch, mm'
                  maxDecimals={1}
                />
              </div>
            </div>
          )}
          {howKind === 'zip' && (
            <div className='grid grid-cols-2 gap-2'>
              <SelectField
                name={`operations.${index}.zipperApplication`}
                label='application'
                items={stepEnumOptions(
                  ZIPPER_APPLICATION_LABELS,
                  '— not stated —',
                  zipperApplication,
                )}
                className={selectNoGrow}
              />
            </div>
          )}
          {howKind === 'bartack' && (
            <div className='grid grid-cols-2 gap-2'>
              <DecimalField
                name={`operations.${index}.bartackLengthMm`}
                label='length, mm'
                maxDecimals={1}
              />
            </div>
          )}
          {howKind === 'gather' && (
            <div className='grid grid-cols-2 gap-2'>
              <DecimalField
                name={`operations.${index}.fullnessRatio`}
                label='ratio'
                maxDecimals={2}
              />
            </div>
          )}
          {showPressToward && <PressTowardTiles index={index} />}
        </>
      )}

      <GroupLabel>with</GroupLabel>
      <div className='flex flex-wrap items-start gap-1.5'>
        {chosenLivePieces.map((key) => (
          <span
            key={key}
            className='group relative inline-flex h-18 w-26 shrink-0 border pr-8 border-borderColor'
          >
            <PieceTile
              found={pieceShapes?.get(pieceRefKey(key)) ?? null}
              previousFound={previousPieceShapes?.get(pieceRefKey(key)) ?? null}
              reviewMode={review.trim() === 'reshaped' ? 'reshaped' : undefined}
              name={byKey.get(key)?.name ?? ''}
              cloth={cloth?.get(key) ?? null}
              pxBox={WITH_BOX}
              className='size-18'
            />
            <Close
              aria-label={`remove piece ${byKey.get(key)?.name ?? ''}`}
              onClick={() => removePieceKey(key)}
              className={cn(WITH_CLOSE)}
            />
          </span>
        ))}
        {danglingPieces.map((key) => (
          <span
            key={key}
            className='group relative inline-flex h-18 w-26 shrink-0 border pr-8 border-error'
          >
            <PieceTile found={null} name='missing' pxBox={WITH_BOX} className='size-18' />
            <Close
              aria-label='remove missing piece'
              onClick={() => removePieceKey(key)}
              className={cn(WITH_CLOSE, 'text-error')}
            />
          </span>
        ))}
        {chosenUnits.map((key) => (
          <span
            key={`u:${key}`}
            className='group relative inline-flex h-18 w-26 shrink-0 border pr-8 border-borderColor'
          >
            <UnitPictureTile
              leaves={assembly.res.units.get(key)?.leaves ?? []}
              unitKey={key}
              stepIndex={index}
              name={unitDisplayName({
                key,
                outputUnitName: assembly.res.units.get(key)?.name,
              })}
            />
            <Close
              aria-label='remove unit'
              onClick={() => removePieceKey(key)}
              className={cn(WITH_CLOSE)}
            />
          </span>
        ))}
        {chosenGhosts.map((ghostKey) => {
          const ghostName = byKey.get(ghostKey)?.name?.trim() || 'piece';
          const previous = previousPieceShapes?.get(pieceRefKey(ghostKey)) ?? null;
          return (
            <Fragment key={`ghost:${ghostKey}`}>
              <span className='group relative inline-flex h-18 w-26 shrink-0 border pr-8 border-dashed border-error'>
                <PieceTile
                  found={null}
                  previousFound={previous}
                  reviewMode='orphan'
                  name={ghostName}
                  pxBox={WITH_BOX}
                  className='size-18'
                />
                <Close
                  aria-label={`remove missing piece ${ghostName}`}
                  onClick={() => onRemoveGhost(index, ghostKey)}
                  className={cn(WITH_CLOSE, 'text-error')}
                />
              </span>
              {(candidatesByGhost.get(ghostKey) ?? []).map((candidate) => {
                const piece = byKey.get(candidate.pieceLineKey);
                return (
                  <Button
                    key={`${ghostKey}:${candidate.pieceLineKey}`}
                    onClick={() => onReplaceGhost(index, ghostKey, candidate.pieceLineKey)}
                    className='size-18 border border-borderColor bg-bgColor hover:border-textColor'
                  >
                    <PieceTile
                      found={pieceShapes?.get(pieceRefKey(candidate.pieceLineKey)) ?? null}
                      name={piece?.name?.trim() || 'piece'}
                      cloth={cloth?.get(candidate.pieceLineKey) ?? null}
                      pxBox={WITH_BOX}
                      className='size-18'
                    />
                  </Button>
                );
              })}
            </Fragment>
          );
        })}
        {linkedMaterials.map((material) => {
          const lineKey = material.lineKey?.trim() ?? '';
          const counted = isCountedLine({
            section: material.section,
            cutToLength: cutLineKeys.has(lineKey),
          });
          const stepQty = lineKey && counted ? stepQtyOfLine(quantityStep, lineKey) : null;
          return (
            <span
              key={material.lineKey}
              className='group relative h-18 w-26'
              onMouseEnter={() => onActiveBomChange?.(material.lineKey ?? null)}
              onMouseLeave={() => onActiveBomChange?.(null)}
            >
              <Tile
                title={kindLabel(material.kind) ?? LINKABLE_SECTION_LABEL[material.section ?? '']}
                className='justify-end pt-8'
              >
                <Text
                  size='micro'
                  className='line-clamp-2 font-bold break-words uppercase'
                  title={material.name?.trim()}
                >
                  {material.name?.trim() || 'unnamed'}
                </Text>
                {lineKey && lineKey === applied.thread && (
                  <Text size='micro' variant='label' component='span' data-suggested='thread'>
                    suggested
                  </Text>
                )}
              </Tile>
              <OperationMaterialStepQty qty={stepQty} />
              <Close
                aria-label={`remove material ${material.name?.trim() || ''}`}
                onClick={() => {
                  if (material.lineKey && material.lineKey === applied.thread) dismiss('thread');
                  toggleBom(material.lineKey ?? '');
                }}
                className={cn(WITH_CLOSE, 'left-px right-auto')}
              />
            </span>
          );
        })}
        <AddDoor shape='inline' className='min-h-8 justify-center' onClick={onFlashPieces}>
          piece
        </AddDoor>
        {unlinkedBoms.length > 0 && (
          <Button
            type='button'
            size='sm'
            variant='secondary'
            aria-pressed={addingMaterial}
            onClick={() => setAddingMaterial((open) => !open)}
            className='self-start border-dashed px-2'
          >
            {addingMaterial ? 'cancel' : '+ material'}
          </Button>
        )}
        <OperationMediaStrip
          name={`operations.${index}.media`}
          urlById={mediaUrls ?? EMPTY_MEDIA_URLS}
          frozen={frozen}
          renderPiecePicker={({ selected, onPick }) => (
            <PieceAddChip
              pieces={pieces}
              selected={selected}
              onPick={onPick}
              shapeOf={(key) => pieceShapes?.get(pieceRefKey(key)) ?? null}
            />
          )}
          pieceLabel={(key) => pieces.find((piece) => piece.lineKey === key)?.name}
          onEdit={onEdit}
        />
      </div>
      <OperationButtonAttachChecks index={index} articleHoles={buttonArticleHoles} />
      <StepSeamsRow index={index} picker={seamPicker} onPicker={setSeamPicker} />
      <StepFoldsRow index={index} />
      {addingMaterial && unlinkedBySection.length > 0 && (
        <div className='mt-2 space-y-2'>
          {unlinkedBySection.map(([section, lines]) => (
            <div key={section}>
              <Text size='micro' variant='label' tracking='label' className='uppercase'>
                {LINKABLE_SECTION_LABEL[section] ?? section}
              </Text>
              <ChipRow>
                {lines.map((line) => (
                  <Chip
                    key={line.lineKey}
                    onClick={() => {
                      toggleBom(line.lineKey ?? '');
                      if (unlinkedBoms.length === 1) setAddingMaterial(false);
                    }}
                  >
                    {line.name?.trim() || 'unnamed'}
                  </Chip>
                ))}
              </ChipRow>
            </div>
          ))}
        </div>
      )}
      {bomOutOfRange && (
        <Text size='micro' variant='error' className='mt-1'>
          material removed
        </Text>
      )}
      {noLabelToPick ? (
        <Button
          type='button'
          variant='underline'
          size='xs'
          className='mt-1'
          onClick={openLabelsTab}
        >
          material missing → labels & pkg
        </Button>
      ) : (
        expectsMaterial &&
        unlinkedBoms.length > 0 &&
        !addingMaterial && (
          <Button
            type='button'
            variant='underline'
            size='xs'
            className='mt-1'
            onClick={() => setAddingMaterial(true)}
          >
            material missing
          </Button>
        )
      )}
      {stepViolations.length > 0 && (
        <CalloutBox tone='error'>
          <div className='flex flex-col gap-0.5'>
            {stepViolations.map((violation, violationIndex) => (
              <Text key={`${violation.rule}:${violation.detail}:${violationIndex}`} size='micro'>
                {ownerViolationMessage(violation.message)}
              </Text>
            ))}
          </div>
        </CalloutBox>
      )}

      <div className='mt-3'>
        <AiTextareaField
          name={`operations.${index}.note`}
          label='note'
          rows={1}
          autoGrow
          spareLines={0}
          className='min-h-0'
          maxLength={1000}
          enhance='note'
        />
      </div>

      <div className='mt-3'>
        <Accordion
          open={overridesOpen || hasSetupError}
          onOpenChange={setOverridesOpen}
          tone={hasSetupError ? 'error' : 'default'}
          title={
            <span className='flex min-w-0 items-baseline gap-2'>
              <Text size='control' variant='uppercase' tracking='label' component='span'>
                setup
              </Text>
              {setupSummaryText && (
                <Text size='micro' variant='label' component='span' className='truncate'>
                  {setupSummaryText}
                </Text>
              )}
            </span>
          }
        >
          <ResidueStrip
            rows={residueRows}
            errorRows={residueErrorRows}
            caption='stored fields'
            onClear={clearResidueField}
          />
          <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
            {!showIdentityOperation && (
              <SelectField
                name={`operations.${index}.operationType`}
                label='operation'
                onAfterChange={afterKindField('operationType', opType)}
                items={operationTypeOptionsFor(opType)}
                className={selectNoGrow}
              />
            )}
            {(isMachineStep || machineType !== NONE_MACHINE) && !showIdentityMachine && (
              <SelectField
                name={`operations.${index}.machineType`}
                label='machine'
                onAfterChange={afterKindField('machineType', machineType)}
                items={machineTypeOptionsFor(machineType)}
                className={selectNoGrow}
              />
            )}
            {(isPressStep || pressEquipment !== NONE_PRESS_EQUIPMENT) && !showIdentityEquipment && (
              <div
                className='space-y-px'
                onFocusCapture={() => {
                  pressTouchedRef.current = true;
                }}
              >
                <SelectField
                  name={`operations.${index}.pressEquipment`}
                  label='equipment'
                  items={pressEquipmentOptions}
                  className={selectNoGrow}
                />
              </div>
            )}
            {stepDiscriminator && !showIdentityDiscriminator && (
              <SelectField
                name={`operations.${index}.${stepDiscriminator.field}`}
                label={stepDiscriminator.label}
                items={stepEnumOptions(
                  stepDiscriminator.labels,
                  stepDiscriminator.unset,
                  discriminatorValue,
                )}
                className={selectNoGrow}
              />
            )}
            <SelectField
              name={`operations.${index}.calloutNumber`}
              label='PIN'
              items={rowPinOptions}
              valueAsNumber
              className={selectNoGrow}
            />

            {howKind !== 'fuse' && <WorkVariantTiles index={index} className='sm:col-span-2' />}
            {!['join', 'bind', 'hem'].includes(howKind) &&
              howKind !== 'topstitch' &&
              (!['buttonhole', 'button'].includes(howKind) || !!seamKind) && (
                <SeamKindTiles
                  index={index}
                  family={showStitching || seamKind ? 'stored' : null}
                  className='sm:col-span-2'
                />
              )}
            {showTopstitch && howKind !== 'topstitch' && (
              <>
                <div data-stitch-editor-target='type'>
                  <SelectField
                    name={`operations.${index}.topstitchMode`}
                    label='topstitch'
                    onAfterChange={afterKindField('topstitchMode', topstitchMode)}
                    items={topstitchModeOptionsFor(topstitchMode)}
                    className={selectNoGrow}
                  />
                </div>
                {showTopstitchWidth && howKind !== 'hem' && (
                  <DecimalField
                    name={`operations.${index}.topstitchWidthMm`}
                    label={topstitchWidthLabel(topstitchMode)}
                    maxDecimals={1}
                    data-stitch-editor-target='offset'
                  />
                )}
                <TopstitchRowTiles index={index} className='sm:col-span-2' />
              </>
            )}

            {showNeedleFacts && (
              <>
                <div data-stitch-editor-target='gauge-prerequisite'>
                  <InheritableNumberField
                    name={`operations.${index}.needleCount`}
                    label='needles'
                    value={needleCount}
                  />
                </div>
                {showNeedleGauge && (
                  <DecimalField
                    name={`operations.${index}.needleGaugeMm`}
                    label='needle gauge, mm'
                    maxDecimals={1}
                    data-stitch-editor-target='gauge'
                  />
                )}
                <SelectField
                  name={`operations.${index}.seamSecuring`}
                  label='securing'
                  items={stepEnumOptions(SEAM_SECURING_LABELS, '— not stated —', seamSecuring)}
                  className={selectNoGrow}
                />
                <DecimalField
                  name={`operations.${index}.rowSpacingMm`}
                  label='row spacing, mm'
                  maxDecimals={1}
                />
              </>
            )}
            {showStitching && howKind !== 'gather' && (
              <DecimalField
                name={`operations.${index}.fullnessRatio`}
                label='ease'
                maxDecimals={2}
              />
            )}
            {showStitching && howKind !== 'label' && (
              <SelectField
                name={`operations.${index}.labelAttachStitch`}
                label='label stitched'
                items={stepEnumOptions(
                  LABEL_ATTACH_STITCH_LABELS,
                  '— not stated —',
                  labelAttachStitch,
                )}
                className={selectNoGrow}
              />
            )}

            {showButtonhole && howKind !== 'buttonhole' && (
              <>
                <SelectField
                  name={`operations.${index}.buttonholeStyle`}
                  label='buttonhole shape'
                  items={stepEnumOptions(BUTTONHOLE_STYLE_ITEMS, '— not stated —', buttonholeStyle)}
                  className={selectNoGrow}
                />
                <SelectField
                  name={`operations.${index}.buttonholeOrientation`}
                  label='direction'
                  items={stepEnumOptions(
                    BUTTONHOLE_ORIENTATION_ITEMS,
                    '— not stated —',
                    buttonholeOrientation,
                  )}
                  className={selectNoGrow}
                />
              </>
            )}
            {showCutLength && howKind !== 'buttonhole' && (
              <DecimalField
                name={`operations.${index}.cutLengthMm`}
                label={cutLengthLabel}
                maxDecimals={1}
              />
            )}
            {showBartack && howKind !== 'bartack' && (
              <DecimalField
                name={`operations.${index}.bartackLengthMm`}
                label='bartack, mm'
                maxDecimals={1}
              />
            )}
            {showZipper && howKind !== 'zip' && (
              <SelectField
                name={`operations.${index}.zipperApplication`}
                label='zip application'
                items={stepEnumOptions(
                  ZIPPER_APPLICATION_LABELS,
                  '— not stated —',
                  zipperApplication,
                )}
                className={selectNoGrow}
              />
            )}
            {howKind !== 'button' && (
              <ButtonAttachTiles
                index={index}
                show={showAttachPattern}
                bomLines={bomLines}
                frozen={frozen}
                className='sm:col-span-2'
              />
            )}

            {showWeld && (
              <>
                {showAirTemperature && (
                  <InheritableNumberField
                    name={`operations.${index}.airTemperatureC`}
                    label='hot air, °C'
                    value={airTemperatureC}
                  />
                )}
                <DecimalField
                  name={`operations.${index}.feedSpeedMMin`}
                  label='feed, m/min'
                  maxDecimals={1}
                />
              </>
            )}
            {showPlacement && !['button', 'buttonhole'].includes(howKind) && (
              <InheritableNumberField
                name={`operations.${index}.placementCount`}
                label='repeats'
                value={placementCount}
              />
            )}
            {showPitch && howKind !== 'button' && (
              <DecimalField
                name={`operations.${index}.pitchMm`}
                label='pitch, mm'
                maxDecimals={1}
              />
            )}
            {showHardware && (
              <>
                <SelectField
                  name={`operations.${index}.holePrep`}
                  label='hole prep'
                  items={stepEnumOptions(HOLE_PREP_LABELS, '— not stated —', holePrep)}
                  className={selectNoGrow}
                />
                <SelectField
                  name={`operations.${index}.reinforcement`}
                  label='reinforcement'
                  items={stepEnumOptions(REINFORCEMENT_LABELS, '— not stated —', reinforcement)}
                  className={selectNoGrow}
                />
                <InheritableNumberField
                  name={`operations.${index}.cycleStitchCount`}
                  label='cycle stitches'
                  value={cycleStitchCount}
                />
                {showFoldback && (
                  <DecimalField
                    name={`operations.${index}.foldbackMm`}
                    label='foldback, mm'
                    maxDecimals={1}
                  />
                )}
              </>
            )}
            {showPrint && (
              <>
                <SelectField
                  name={`operations.${index}.peelMode`}
                  label='peel'
                  items={stepEnumOptions(PEEL_MODE_LABELS, '— not stated —', peelMode)}
                  className={selectNoGrow}
                />
                <InheritableNumberField
                  name={`operations.${index}.secondPressSec`}
                  label='second press, sec'
                  value={secondPressSec}
                />
              </>
            )}
            {showTrim && (
              <DecimalField
                name={`operations.${index}.residualAllowanceMm`}
                label='allowance left, mm'
                maxDecimals={1}
              />
            )}
            {showThreadTrim && (
              <DecimalField
                name={`operations.${index}.residualTailMaxMm`}
                label='longest tail, mm'
                maxDecimals={1}
              />
            )}
            {showPressAction && howKind !== 'press-action' && !showIdentityPressAction && (
              <SelectField
                name={`operations.${index}.pressAction`}
                label='press action'
                items={stepEnumOptions(PRESS_ACTION_LABELS, '— not stated —', pressAction)}
                className={selectNoGrow}
              />
            )}
            {isMachineStep && (
              <>
                <EncodedSelectField<string>
                  name={`operations.${index}.machineProfileKey`}
                  label='machine profile'
                  items={machineProfileOptions}
                  encode={(value) => (value?.trim() ? value : PROFILE_INHERIT)}
                  decode={(option) => (option === PROFILE_INHERIT ? '' : option)}
                  className={selectNoGrow}
                />
                <InheritableNumberField
                  name={`operations.${index}.threadCount`}
                  label='threads'
                  value={threadCount}
                  placeholder={inherited.threadCount}
                />
                <SelectField
                  name={`operations.${index}.needleType`}
                  label='needle point'
                  items={withInheritLabel(needleTypeOptions, NONE_NEEDLE, inherited.needleType)}
                  className={selectNoGrow}
                />
                <InheritableNumberField
                  name={`operations.${index}.needleSizeNm`}
                  label='needle size, Nm'
                  value={needleSizeNm}
                  placeholder={inherited.needleSizeNm}
                />
                <SelectField
                  name={`operations.${index}.threadTension`}
                  label='thread tension'
                  items={withInheritLabel(
                    threadTensionOptions,
                    NONE_TENSION,
                    inherited.threadTension,
                  )}
                  className={selectNoGrow}
                />
                {(threadTension !== NONE_TENSION || threadTensionNote.trim() !== '') && (
                  <InputField
                    name={`operations.${index}.threadTensionNote`}
                    label='tension note'
                    maxLength={64}
                  />
                )}
                <DecimalField
                  name={`operations.${index}.stitchWidthMm`}
                  label='stitch width, mm'
                  maxDecimals={1}
                  placeholder={inherited.stitchWidthMm}
                />
                <div className='self-end'>
                  <AdoptMachineIntoProfile
                    index={index}
                    step={{
                      machineType,
                      machineProfileKey,
                      threadCount,
                      needleType,
                      needleSizeNm,
                      threadTension,
                      threadTensionNote,
                      stitchWidthMm,
                      stitchesPerCm,
                      attachmentKind,
                      attachmentSizeMm,
                    }}
                  />
                </div>
              </>
            )}

            {ownsPressSettings && (
              <>
                <EncodedSelectField<string>
                  name={`operations.${index}.pressProfileKey`}
                  label='press profile'
                  items={pressProfileOptions}
                  encode={(value) => (value?.trim() ? value : PROFILE_INHERIT)}
                  decode={(option) => (option === PROFILE_INHERIT ? '' : option)}
                  className={selectNoGrow}
                />
                <InheritableNumberField
                  name={`operations.${index}.pressTemperatureC`}
                  label='temperature, °C'
                  value={pressTemperatureC}
                  placeholder={inherited.pressTemperatureC}
                />
                <InheritableNumberField
                  name={`operations.${index}.pressDwellSec`}
                  label='dwell, sec'
                  value={pressDwellSec}
                  placeholder={inherited.pressDwellSec}
                />
                <DecimalField
                  name={`operations.${index}.pressPressureNCm2`}
                  label='pressure, N/cm²'
                  maxDecimals={1}
                  placeholder={inherited.pressPressureNCm2}
                />
                <EncodedSelectField<boolean | undefined>
                  name={`operations.${index}.pressSteam`}
                  label='steam'
                  items={[
                    {
                      value: 'inherit',
                      label:
                        inherited.pressSteam === NOT_SET
                          ? '— inherit —'
                          : `inherit: ${inherited.pressSteam}`,
                    },
                    { value: 'yes', label: 'with steam' },
                    { value: 'no', label: 'press dry' },
                  ]}
                  encode={(value) => (value === undefined ? 'inherit' : value ? 'yes' : 'no')}
                  decode={(option) => (option === 'inherit' ? undefined : option === 'yes')}
                  className={selectNoGrow}
                />
                <SelectField
                  name={`operations.${index}.pressCloth`}
                  label='press cloth'
                  items={withInheritLabel(
                    pressClothOptions,
                    NONE_PRESS_CLOTH,
                    inherited.pressCloth,
                  )}
                  className={selectNoGrow}
                />
                {isPressStep && (
                  <div className='self-end'>
                    <AdoptPressIntoProfile
                      index={index}
                      step={{
                        operationType: opType,
                        pressEquipment,
                        pressProfileKey,
                        pressTemperatureC,
                        pressDwellSec,
                        pressPressureNCm2,
                        pressSteam,
                        pressCloth,
                      }}
                    />
                  </div>
                )}
              </>
            )}

            {showSewingOverrides && (
              <>
                <SelectField
                  name={`operations.${index}.seamClass`}
                  label='seam class'
                  onAfterChange={afterKindField('seamClass', seamClass)}
                  items={seamClassOptions}
                  className={selectNoGrow}
                />
                <DecimalField
                  name={`operations.${index}.seamAllowanceMm`}
                  label='allowance, mm'
                  maxDecimals={1}
                  placeholder={inherited.seamAllowance}
                />
                <DecimalField
                  name={`operations.${index}.stitchesPerCm`}
                  label='stitches / cm'
                  maxDecimals={2}
                  placeholder={inherited.stitchDensity}
                  data-stitch-editor-target='density'
                />
                <StitchLengthMirror
                  index={index}
                  density={stitchesPerCm}
                  placeholder={inherited.stitchLength}
                />
                <SelectField
                  name={`operations.${index}.attachmentKind`}
                  label='attachment'
                  items={withInheritLabel(attachmentOptions, NONE_ATTACHMENT, inherited.attachment)}
                  className={selectNoGrow}
                />
                {showAttachmentSize && (
                  <DecimalField
                    name={`operations.${index}.attachmentSizeMm`}
                    label='attachment, mm'
                    maxDecimals={1}
                  />
                )}
              </>
            )}

            {activeWork && rememberableDefaults.length > 0 && (
              <div
                className='flex flex-col gap-1 sm:col-span-2'
                data-work-defaults={activeWork.token}
              >
                <Text size='micro' variant='label' component='span'>
                  remember for
                </Text>
                <ChipRow>
                  {rememberableDefaults.map((item) => (
                    <Chip
                      key={item.column}
                      data-remember-field={item.column}
                      selected={item.already}
                      disabled={item.already || rememberDefault.isPending || frozen}
                      onClick={() =>
                        rememberDefault.mutate({
                          workToken: activeWork.token,
                          field: item.column,
                          value: item.value,
                        })
                      }
                    >
                      {item.label} = {item.text}
                    </Chip>
                  ))}
                </ChipRow>
              </div>
            )}
          </div>
        </Accordion>
      </div>

      <div className='mt-3 flex items-center justify-end gap-3 border-t border-hairline pt-2 sm:hidden'>
        <Button type='button' variant='underline' size='xs' onClick={onInsertAfter}>
          + below
        </Button>
        <Button type='button' variant='underline' size='xs' onClick={onRemove}>
          remove
        </Button>
      </div>
    </>
  );

  return (
    <div
      ref={stitchEditorRootRef}
      data-operation-stitch-editor-owner=''
      onDragEnter={(e: ReactDragEvent) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragOver={(e: ReactDragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e: ReactDragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e: ReactDragEvent) => {
        e.preventDefault();
        setOver(false);
        const key = readPieceDrag(e.dataTransfer);
        if (key) onDropPiece(index, key);
      }}
      className={cn(
        'min-w-0 flex-1 border bg-bgColor p-3 transition-colors',
        over ? 'border-textColor' : 'border-borderColor',
      )}
    >
      {variantOneEditor}
    </div>
  );
}

// Per-node sewing operations (Sheet «Обработка», lower block). Operations are an ordered
// assembly sequence (№ 10, 20, 30…); the backend returns them sorted by number.
//
// Layout is a rail + editor, the same grammar the hero and archive block editors use: the whole
// sequence stays on one screen as 26px lines (which is what makes it read as an ORDER), and the
// step you are on opens beside it as a full sewing spec.
/** Step fields whose change can move a step in or out of B1 / A2 (see `stepKindFlip`). */
const KIND_FIELDS = ['operationType', 'machineType', 'topstitchMode', 'seamClass'] as const;
type KindField = (typeof KIND_FIELDS)[number];
const isKindField = (field: string): field is KindField =>
  (KIND_FIELDS as readonly string[]).includes(field);

/** The no-operation route owns only displayed-body observation; nested fallbacks borrow V1's host. */
function PatternImportDxfPhaseECadTableTopLevelZeroOperationMountV1({
  techCardId,
  zeroConnectAuthoringHandoff,
  pressAuthoringHandoff,
  disabled,
}: Readonly<{
  techCardId?: number;
  zeroConnectAuthoringHandoff: PatternImportDxfPhaseEZeroConnectAuthoringHandoffOwnerV1;
  pressAuthoringHandoff: PatternImportDxfPhaseECadTablePressAuthoringOwnerV1;
  disabled: boolean;
}>) {
  const savedClothPhysicalHost = useSavedClothPhysicalHostV1({
    row: null,
    selectedOperationNumber: 0,
    createCanonicalOwner: createPatternImportDxfPhaseESavedGarmentMeshProductionOwnerV1,
  });
  const physicalHost: CadWorkbenchPhysicalHostV1 = {
    onDisplayedBodyInputV1: savedClothPhysicalHost.onDisplayedBodyInputV1,
    panel: () => (
      <SavedClothPhysicalControlsV1 host={savedClothPhysicalHost} row={null} disabled={disabled} />
    ),
  };

  return (
    <PatternImportDxfPhaseECadTableZeroOperationProductionMountV1
      techCardId={techCardId}
      physicalHost={physicalHost}
      zeroConnectAuthoringHandoff={zeroConnectAuthoringHandoff}
      pressAuthoringHandoff={pressAuthoringHandoff}
      disabled={disabled}
    />
  );
}

export function OperationsField({
  assemblyTableActive = false,
  workbenchOnly = false,
  activePin = null,
  onActivePinChange,
  activeBom = null,
  onActiveBomChange,
  colorwayArticles,
  pieceClothByColorway,
  pieceShapes = null,
  orphanBlocks = [],
  addRequest = null,
  onAdded,
  applyRequest = null,
  onSkeletonApplied,
  skeletonUndoRequest = null,
  onSkeletonUndone,
  onSkeletonUndoable,
  emptyAction,
  storedHasUnits = false,
  storedHasMedia = false,
  frozen = false,
  operationMediaUrls,
  draftPending = false,
  onSave,
  saving = false,
  sketchNote,
  headerAction,
  onWarningCountChange,
}: {
  /** The production Assembly Table tab is visible; prepare its single CAD owner without a door. */
  assemblyTableActive?: boolean;
  /** Render only the focused CAD/mannequin surface; the legacy Assembly Order has its own tab. */
  workbenchOnly?: boolean;
  /** Несёт ли СОХРАНЁННАЯ карточка разметку — предикат тот же, что у маппера (§7.2 сервера). */
  storedHasUnits?: boolean;
  /** Несёт ли СОХРАНЁННАЯ карточка фотографии шагов — предикат тот же, что у серверного щита. */
  storedHasMedia?: boolean;
  /**
   * Карточка выпущена. Внешний `<fieldset disabled>` глушит кнопки, но НЕ pointer-обработчики на
   * div — а схема Ф7 стала жестовой. Поэтому гейт обязан быть явным, и он приезжает пропом.
   */
  frozen?: boolean;
  /** Адреса операционных снимков с чтения карточки: форма возит только media_id. */
  operationMediaUrls?: Map<number, string>;
  activePin?: number | null;
  onActivePinChange?: (n: number | null) => void;
  activeBom?: string | null;
  onActiveBomChange?: (k: string | null) => void;
  colorwayArticles?: ColorwayArticles;
  /**
   * Ткань деталей по колорвеям, в порядке карточки. Считается вкладкой (два источника — слоты из
   * формы, рецепт с чтения) и приезжает сюда готовой картой: собирать её здесь значило бы считать
   * заново на каждый введённый в шаг символ.
   *
   * ИНЛАЙН ВСЕГДА БЕРЁТ `[0]`, и переключателя колорвея тут нет: он приедет с полкой фулскрина.
   * Пока его нет, экран обязан НАЗЫВАТЬ показанный колорвей словом — иначе одноцветная штриховка
   * молча выдаёт первый колорвей за единственный.
   */
  pieceClothByColorway?: ColorwayCloth[];
  // Контуры деталей, посчитанные ОДИН раз на вкладке и стабильные по ссылке. Приходят пропом, а не
  // своим хуком: здесь их читают тарелка, каждый чип открытого шага и каждая строка рельса, а этот
  // компонент перерисовывается на каждый символ — считать карту заново на каждый рендер значило бы
  // обнулять memo у PieceShape во всех двадцати строках сразу.
  pieceShapes?: PieceShapeMap;
  /** Current DXF blocks not owned by a live piece; used only by an orphan tile's relink row. */
  orphanBlocks?: OrphanBlockCandidate[];
  // request from the construction panel to append an operation for a part (nonce dedupes)
  addRequest?: { placement: string; nonce: number } | null;
  onAdded?: () => void;
  /**
   * SKELETON STEPS TO WRITE — the only door through which the assembly skeleton reaches the form.
   * Modelled on `addRequest`: nothing happens until a new `nonce` arrives, so a proposal that is
   * only looked at changes nothing. Rows are built by `rowFromStep`; after the write they are
   * ordinary steps carrying `draft = true` (0410) until an edit or «reviewed».
   */
  applyRequest?: SkeletonApplyRequest | null;
  /** Answer to `applyRequest`: how many rows landed, or why none did. */
  onSkeletonApplied?: (r: SkeletonApplyResult) => void;
  /**
   * The panel's «undo» (03-P2 §6): take back the apply with this `nonce`. Same inversion as ⌘Z on
   * the field's history, and only while that apply's record is on top and its rows are still draft.
   */
  skeletonUndoRequest?: SkeletonUndoRequest | null;
  /** Answer to an undo or a redo of a skeleton apply (⌘Z, ⇧⌘Z, the panel's «undo»). */
  onSkeletonUndone?: (r: SkeletonUndoResult) => void;
  /** The nonce of the apply that ⌘Z would take back now, or null — the panel shows «undo» by it. */
  onSkeletonUndoable?: (nonce: number | null) => void;
  /** A second door in the empty state, beside «+ operation» (the skeleton's «suggest»). */
  emptyAction?: ReactNode;
  /**
   * У карточки есть НЕВОССТАНОВЛЕННЫЙ черновик. Нужен ровно одному решению: подавить автооткрытие
   * фулскрина по `?fs=1`. Коллаут черновика живёт в корне карточки, под оверлеем его не видно, а
   * «restore», нажатый после выхода, затирает всё, что сделано в фулскрине.
   */
  draftPending?: boolean;
  /**
   * Сохранение карточки — то же самое, что жмёт кнопка в шапке. Хром фулскрина зовёт его же. Нет его —
   * нет и кнопки: карточка, которая сохраняет себя сама, кнопки сохранения не носит (O-60, D-59).
   */
  onSave?: () => void;
  /** Сохранение идёт: кнопка фулскрина обязана знать это так же, как шапка. */
  saving?: boolean;
  /**
   * ЗАРЕЗЕРВИРОВАН под эскиз-заметку над полотном фулскрина (Ф6б). Принимается и прокидывается как
   * есть: этот файл о содержимом узла ничего не знает и знать не должен.
   */
  sketchNote?: ReactNode;
  /** The tab's own controls for the block header (pattern parsing state, the skeleton door). */
  headerAction?: ReactNode;
  /** Count-only projection of the exact warning list rendered in this block header. */
  onWarningCountChange?: (count: number | null) => void;
} = {}) {
  const { clearErrors, control, getValues, setValue, watch } = useFormContext<TechCardFormData>();
  const stepSeams = useStepSeams();
  const seamStoreCardId = useSeamsStore((state) => state.cardId);
  const teardownBinding = useBindingStripTeardown();
  const { fields, append, remove, insert, move, replace } = useFieldArray({
    control,
    name: 'operations',
  });
  // The card's numeric id, read off the route: this component isn't given one via props (it only
  // ever renders under /tech-cards/:id or /add-tech-card, same as the `numId` every sibling
  // section derives in index.tsx). Two readers: the schematic's per-card prefs and the door that
  // prints the SAVED assembly order. Undefined on an unsaved card — the prefs then live in memory
  // only, and the print door is not drawn.
  const { id: routeId } = useParams<{ id: string }>();
  const techCardId = routeId ? parseInt(routeId, 10) : undefined;
  const exactNApplicationOwner = useMemo(
    () => createPatternImportDxfProductCompositeSidecarProductionTransactionV4(),
    [],
  );
  const exactNSession = useSyncExternalStore(
    useCallback(
      (listener: () => void) =>
        subscribePatternImportDxfProductExactNSeamProductionSessionV2(techCardId, listener),
      [techCardId],
    ),
    useCallback(
      () => readPatternImportDxfProductExactNSeamProductionSessionV2(techCardId),
      [techCardId],
    ),
    () => null,
  );
  const { data: savedCard } = useTechCard(techCardId);
  const autosave = useTechCardAutosave();
  const [cadSemanticSessionRevision, setCadSemanticSessionRevision] = useState(0);
  useEffect(
    () =>
      subscribePatternImportDxfPhaseECadSemanticReimportSessionV1(techCardId, () =>
        setCadSemanticSessionRevision((revision) => revision + 1),
      ),
    [techCardId],
  );
  const cadSemanticSession = useMemo(
    () => readPatternImportDxfPhaseECadSemanticReimportSessionV1(techCardId),
    [cadSemanticSessionRevision, techCardId],
  );
  const [params, setParams] = useSearchParams();
  const [stitchEditCapabilities, setStitchEditCapabilities] =
    useState<PatternImportDxfPhaseECadWorkbenchStitchEditCapabilitiesV1 | null>(null);
  const publishStitchEditCapabilities = useCallback(
    (capabilities: PatternImportDxfPhaseECadWorkbenchStitchEditCapabilitiesV1 | null) =>
      setStitchEditCapabilities(capabilities),
    [],
  );
  const editStitchField = useCallback(
    (field: PatternImportDxfPhaseECadWorkbenchStitchEditorFieldV1) => {
      const capability = stitchEditCapabilities?.[field];
      if (!capability?.editable) return;
      setParams(
        (previous) => {
          const intent = planPatternImportDxfPhaseECadWorkbenchStitchRouteIntentV1({
            current: previous,
            field,
            capability,
          });
          return intent.ok ? new URLSearchParams(intent.search) : previous;
        },
        { replace: true },
      );
    },
    [setParams, stitchEditCapabilities],
  );
  // КАТАЛОГ РАБОТ НА ВЕСЬ РЕЛЬС — ОДНОЙ ПОДПИСКОЙ (R8). Имя шага теперь спрашивает работу, а
  // спрашивают его здесь три места сразу: строка рельса, схема сборки и панель ратификации.
  // Ключ у запроса один на приложение, поэтому второго обращения к сети хук не делает; но
  // подписка на строку рельса означала бы сто двадцать шесть подписок на карточке свалки, и
  // каталог обязан приехать сюда, а не в каждую строку.
  const { catalog: workCatalog } = useOperationWorkCatalog();
  // ПАНЕЛЬ РАТИФИКАЦИИ — ОДНО СОСТОЯНИЕ ОТКРЫТОСТИ И НИ ОДНОГО СВОЕГО МУТАТОРА (то же правило, что
  // у фулскрина сборки, R3): `useFieldArray` по операциям существует в единственном экземпляре —
  // здесь, наверху, — а панель пишет в ту же форму существующим писателем.
  //
  // СОСТОЯНИЕ ЖИВЁТ В КОРНЕ, А НЕ В СЧЁТЧИКЕ, КОТОРЫЙ ЕГО ОТКРЫВАЕТ: счётчик исчезает, как только
  // неназванных не остаётся (это его собственное правило, «ноль прячет строку»), — и панель,
  // жившая внутри него, закрывалась бы САМА в момент, когда человек назвал последний шаг, унося
  // с собой контекст «а как названы соседи», ради которого она и рисует всю карточку.
  const [ratifyOpen, setRatifyOpen] = useState(false);
  const [pendingMoveChoice, setPendingMoveChoice] = useState<PendingMoveChoice | null>(null);

  // Which step the editor is showing. Clamped rather than reset, so deleting the last step keeps
  // the editor on a real row instead of blanking.
  //
  // Новый объект на каждый выбор: так отличается жест, выбравший шаг, от списка, сменившегося сам.
  const [selection, setSelection] = useState({ index: 0 });
  const [zeroConnectPendingHandoff, setZeroConnectPendingHandoff] =
    useState<PatternImportDxfPhaseEZeroConnectPendingHandoffV1 | null>(null);
  const [zeroConnectExistingOperationPending, setZeroConnectExistingOperationPending] =
    useState<PatternImportDxfPhaseEZeroConnectExistingOperationPendingV1 | null>(null);
  const [zeroConnectExistingLinkedN1Pending, setZeroConnectExistingLinkedN1Pending] =
    useState<PatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1 | null>(null);
  const zeroConnectExistingOperationPendingRef = useRef(zeroConnectExistingOperationPending);
  const zeroConnectExistingLinkedN1PendingRef = useRef(zeroConnectExistingLinkedN1Pending);
  const zeroConnectExistingLinkedN1FinalizeRef = useRef<AbortController | null>(null);
  const zeroConnectPendingHandoffRef = useRef(zeroConnectPendingHandoff);
  const zeroConnectPostSaveLifecycleRef =
    useRef<PatternImportDxfPhaseEZeroConnectPostSaveLifecycleOwnerV1 | null>(null);
  const zeroConnectSecondSaveCompletionRef =
    useRef<PatternImportDxfPhaseEZeroConnectSecondSaveCompletionOwnerV1 | null>(null);
  const [zeroConnectDurableRetry, setZeroConnectDurableRetry] =
    useState<PatternImportDxfPhaseEZeroConnectDurableRetryStateV1 | null>(null);
  const zeroConnectDurableRetryRef = useRef(zeroConnectDurableRetry);
  const zeroConnectDurablePersistenceRef = useRef<Readonly<{
    attempt: number;
    controller: AbortController;
  }> | null>(null);
  const autosaveLastSavedAtRef = useRef(autosave.lastSavedAt);
  zeroConnectPendingHandoffRef.current = zeroConnectPendingHandoff;
  zeroConnectExistingOperationPendingRef.current = zeroConnectExistingOperationPending;
  zeroConnectExistingLinkedN1PendingRef.current = zeroConnectExistingLinkedN1Pending;
  zeroConnectDurableRetryRef.current = zeroConnectDurableRetry;
  autosaveLastSavedAtRef.current = autosave.lastSavedAt;
  useEffect(() => {
    zeroConnectExistingOperationPendingRef.current = null;
    setZeroConnectExistingOperationPending(null);
    zeroConnectExistingLinkedN1PendingRef.current = null;
    setZeroConnectExistingLinkedN1Pending(null);
    return () => {
      zeroConnectExistingLinkedN1PendingRef.current = null;
      zeroConnectExistingLinkedN1FinalizeRef.current?.abort();
    };
  }, [techCardId]);
  const clearZeroConnectExistingOperationPending = useCallback(
    (pending: PatternImportDxfPhaseEZeroConnectExistingOperationPendingV1): boolean => {
      if (zeroConnectExistingOperationPendingRef.current !== pending) return false;
      zeroConnectExistingOperationPendingRef.current = null;
      setZeroConnectExistingOperationPending(null);
      return true;
    },
    [],
  );
  const clearZeroConnectExistingLinkedN1Pending = useCallback(
    (pending: PatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1): boolean => {
      if (
        zeroConnectExistingLinkedN1PendingRef.current !== pending ||
        !canReleasePatternImportDxfPhaseEZeroConnectExistingLinkedN1V1(pending)
      )
        return false;
      zeroConnectExistingLinkedN1FinalizeRef.current?.abort();
      zeroConnectExistingLinkedN1PendingRef.current = null;
      setZeroConnectExistingLinkedN1Pending(null);
      return true;
    },
    [],
  );
  useEffect(() => {
    const lifecycle = activatePatternImportDxfPhaseEZeroConnectPostSaveLifecycleV1(
      zeroConnectPostSaveLifecycleRef,
      zeroConnectPendingHandoffRef.current,
    );
    const completion = activatePatternImportDxfPhaseEZeroConnectSecondSaveCompletionV1(
      zeroConnectSecondSaveCompletionRef,
      zeroConnectPendingHandoffRef.current,
      autosaveLastSavedAtRef.current,
    );
    return () => {
      zeroConnectDurablePersistenceRef.current?.controller.abort();
      zeroConnectDurablePersistenceRef.current = null;
      deactivatePatternImportDxfPhaseEZeroConnectPostSaveLifecycleV1(
        zeroConnectPostSaveLifecycleRef,
        lifecycle,
      );
      deactivatePatternImportDxfPhaseEZeroConnectSecondSaveCompletionV1(
        zeroConnectSecondSaveCompletionRef,
        completion,
      );
    };
  }, []);
  useEffect(() => {
    zeroConnectPostSaveLifecycleRef.current?.bindCurrent(zeroConnectPendingHandoff);
    zeroConnectSecondSaveCompletionRef.current?.bindCurrent(
      zeroConnectPendingHandoff,
      autosaveLastSavedAtRef.current,
    );
  }, [zeroConnectPendingHandoff]);
  useEffect(() => {
    const pending = zeroConnectPendingHandoffRef.current;
    const completion = zeroConnectSecondSaveCompletionRef.current;
    if (
      !completion ||
      !pending ||
      pending.status !== 'in-memory-final-seam-attached-awaiting-second-save'
    )
      return;
    if (zeroConnectDurableRetryRef.current?.pending === pending) return;
    const seamState = useSeamsStore.getState();
    const completed = completion.complete({
      pending,
      currentPending: zeroConnectPendingHandoffRef.current,
      completedSavedAt: autosave.lastSavedAt,
      autosaveStatus: autosave.status,
      currentTechCardId: techCardId,
      savedCard: savedCard
        ? {
            id: savedCard.id,
            lockVersion: savedCard.lockVersion,
            operations: savedCard.techCard?.operations,
            patterns: savedCard.techCard?.patterns,
            bomItems: savedCard.techCard?.bomItems,
          }
        : null,
      liveOperations: (getValues('operations') ?? []) as OperationFormValue[],
      storedSeamCardId: seamState.cardId,
      storedSeamLockVersion: seamState.serverVersion,
      storedSeams: seamState.server,
    });
    if (!completed.ok || zeroConnectPendingHandoffRef.current !== completed.completedPending)
      return;
    const completedPending = completed.completedPending;
    if (completedPending.status !== 'in-memory-final-seam-attached-awaiting-second-save') return;
    const row = Object.freeze({
      ...completedPending.refreshedAuthoringAuthority.row,
      cardLockVersion: savedCard!.lockVersion!,
    });
    const durableRetry = capturePatternImportDxfPhaseEZeroConnectDurableRetryV1(
      completedPending,
      row,
    );
    zeroConnectDurableRetryRef.current = durableRetry;
    setZeroConnectDurableRetry(durableRetry);
  }, [autosave.lastSavedAt, autosave.status, getValues, savedCard, techCardId]);
  useEffect(() => {
    const retry = zeroConnectDurableRetry;
    if (!retry) return;
    if (retry.pending !== zeroConnectPendingHandoff || retry.row.techCardId !== techCardId) {
      if (zeroConnectDurableRetryRef.current === retry) zeroConnectDurableRetryRef.current = null;
      setZeroConnectDurableRetry((current) => (current === retry ? null : current));
      return;
    }
    if (retry.status === 'ready') {
      const started = startPatternImportDxfPhaseEZeroConnectDurableRetryV1(retry);
      if (started) {
        zeroConnectDurableRetryRef.current = started;
        setZeroConnectDurableRetry(started);
      }
      return;
    }
    if (retry.status !== 'persisting') return;
    zeroConnectDurablePersistenceRef.current?.controller.abort();
    const controller = new AbortController();
    zeroConnectDurablePersistenceRef.current = Object.freeze({
      attempt: retry.attempt,
      controller,
    });
    const snapshot = createPatternImportDxfPhaseESavedAssemblySnapshotProductionRpcV1(
      retry.pending.savedOperationNumber,
    );
    const durable = createPatternImportDxfPhaseEZeroConnectProductionDurableBridgeV1(
      retry.pending.savedOperationNumber,
      exactNApplicationOwner,
      snapshot.authorityAdapter,
    );
    void executePatternImportDxfPhaseEZeroConnectDurableRetryV1(
      retry,
      durable.persist,
      controller.signal,
    ).then((outcome) => {
      if (
        controller.signal.aborted ||
        zeroConnectDurablePersistenceRef.current?.attempt !== retry.attempt ||
        zeroConnectDurablePersistenceRef.current?.controller !== controller ||
        zeroConnectDurableRetryRef.current !== retry ||
        zeroConnectPendingHandoffRef.current !== retry.pending
      )
        return;
      zeroConnectDurablePersistenceRef.current = null;
      if (!outcome.ok) {
        zeroConnectDurableRetryRef.current = outcome.next;
        setZeroConnectDurableRetry(outcome.next);
        return;
      }
      zeroConnectDurableRetryRef.current = null;
      setZeroConnectDurableRetry(null);
      zeroConnectPendingHandoffRef.current = null;
      zeroConnectPostSaveLifecycleRef.current?.bindCurrent(null);
      setZeroConnectPendingHandoff(null);
    });
    return () => {
      controller.abort();
      if (zeroConnectDurablePersistenceRef.current?.controller === controller)
        zeroConnectDurablePersistenceRef.current = null;
    };
  }, [exactNApplicationOwner, techCardId, zeroConnectDurableRetry, zeroConnectPendingHandoff]);
  const retryZeroConnectDurablePersistence = useCallback(() => {
    setZeroConnectDurableRetry((current) => {
      if (
        !current ||
        current.pending !== zeroConnectPendingHandoffRef.current ||
        current.row.techCardId !== techCardId
      )
        return current;
      const next = retryPatternImportDxfPhaseEZeroConnectDurableRetryV1(current);
      zeroConnectDurableRetryRef.current = next;
      return next;
    });
  }, [techCardId]);
  const selected = selection.index;
  const setSelected = useCallback((next: number | ((current: number) => number)) => {
    setSelection((cur) => ({ index: typeof next === 'function' ? next(cur.index) : next }));
  }, []);
  const selectedIndex = fields.length === 0 ? -1 : Math.min(selected, fields.length - 1);
  const [cadWorkbenchOpen, setCadWorkbenchOpen] = useState(false);
  useEffect(() => {
    setCadWorkbenchOpen((current) =>
      resolveAssemblyTableWorkbenchOpenV1(current, assemblyTableActive, selectedIndex),
    );
  }, [assemblyTableActive, selectedIndex]);
  const cadOperationEditorOwnership =
    resolvePatternImportDxfPhaseECadWorkbenchOperationEditorOwnershipV1(
      selectedIndex,
      assemblyTableActive,
    );

  // СПИСОК СМЕНИЛСЯ БЕЗ ЖЕСТА (сервер вставил шаг при записи): редактор остаётся на той же строке.
  // Сверка по historyKey, номер строки к этому моменту уже чужой.
  const seenRows = useRef({ keys: [] as string[], open: -1, selection });
  useLayoutEffect(() => {
    const seen = seenRows.current;
    const keys = ((getValues('operations') ?? []) as Array<{ historyKey?: string }>).map(
      (op) => op?.historyKey ?? '',
    );
    const at = seen.selection === selection ? followOpenStep(seen.keys, seen.open, keys) : null;
    seenRows.current = { keys, open: at ?? selectedIndex, selection };
    if (at != null && at !== selectedIndex) setSelection({ index: at });
  }, [fields, selection, selectedIndex, getValues]);

  // КАРТА СБОРКИ ПОКАЗЫВАЕТ ОТКРЫТЫЙ ШАГ, какими бы путями он ни открылся.
  const stepStore = useActiveStepStore();
  useLayoutEffect(() => {
    stepStore?.setOpen(selectedIndex >= 0 ? selectedIndex : null);
  }, [stepStore, selectedIndex]);
  useEffect(() => {
    if (!stepStore) return;
    stepStore.setOpener((index) => {
      setSelected(index);
      requestAnimationFrame(() =>
        document.querySelector(`[data-rail-step="${index}"]`)?.scrollIntoView({ block: 'nearest' }),
      );
    });
    return () => {
      stepStore.setOpener(null);
      stepStore.setOpen(null);
    };
  }, [stepStore, setSelected]);
  // Строка под мышью могла уехать или размонтироваться, а mouseleave в этом случае не приходит.
  useEffect(() => {
    stepStore?.hover(null);
  }, [stepStore, fields]);

  // Operation numbers are POSITIONAL — the mapper re-stamps (i+1)*10 on every save — so any edit
  // that moves a row renumbers the ones after it. issues[].operationNumber references operations BY
  // NUMBER, so the same edit has to remap them (same class as nf05-01, laundered through the
  // number) or an issue flagged on op 20 silently points at the WRONG operation on the factory
  // sheet. `mapIndex` returns the row's new index, or null when it is going away.
  // Always called BEFORE the array is edited, so getValues() still reports the pre-edit positions.
  const remapIssues = useCallback(
    (mapIndex: (oldIndex: number) => number | null) => {
      const issues = getValues('issues') ?? [];
      const count = (getValues('operations') ?? []).length;
      issues.forEach((iss, ii) => {
        const n = iss.operationNumber ?? 0;
        if (!n) return;
        // Only a reference this editor could have minted is positional: an exact multiple of ten
        // inside the current range. Anything else is ALREADY dangling, and shifting it would
        // launder it into a valid number pointing at an operation it was never about — a stray 15
        // becoming a clean 10 is worse than a stray 15.
        if (n % 10 !== 0) return;
        const oldIndex = n / 10 - 1;
        if (oldIndex < 0 || oldIndex >= count) return;
        const nextIndex = mapIndex(oldIndex);
        const next = nextIndex == null ? 0 : (nextIndex + 1) * 10;
        if (next !== n) setValue(`issues.${ii}.operationNumber`, next, { shouldDirty: true });
      });
    },
    [getValues, setValue],
  );

  // --- ИСТОРИЯ ЖЕСТОВ ---------------------------------------------------------------------------
  //
  // История живёт РЯДОМ С МУТАТОРАМИ, а не в фулскрине (R3): отменяет она их же, и разъехаться
  // записи с тем, что она отменяет, негде только здесь. Вся чистая арифметика — в
  // `last-mutation.ts` под пробой; тут остаётся дисциплина «кто пишет, кто сбрасывает, кто гейтит».
  //
  // ОДНА СТОПКА НА ОБА ХРАНИЛИЩА, И ЭТО НЕ КОМПРОМИСС. Позиции нод — презентация (localStorage),
  // последовательность — форма; но человек делает жесты В ОДНОМ ПОРЯДКЕ, и «создал шаг → подвигал
  // ноды → ⌘Z» обязано отменить ПЕРЕСТАНОВКУ. Две отдельные стопки этот порядок потеряли бы, и ⌘Z
  // молча снёс бы созданный шаг — ровно тот дефект, на который упёрся владелец. Смешанной записи
  // при этом не существует: род `move` не касается RHF ВООБЩЕ (иначе перетаскивание начнёт
  // взводить isDirty и пугать beforeunload), а формовые роды не трогают раскладку.
  //
  // REF — ИСТИНА, СОСТОЯНИЕ — ТОЛЬКО ДЛЯ ЧИПОВ. Ref нужен потому, что историю читают и пишут
  // обработчики, которым нельзя ждать следующего рендера; состояние — потому что чипы обязаны
  // гаснуть и зажигаться, а ref никого не перерисовывает. Оба пишутся ОДНОЙ функцией, чтобы
  // разойтись им было негде.
  type Hist = History<OperationFormValue>;
  type RemoveEntry = Extract<HistoryEntry<OperationFormValue>, { kind: 'remove' }>;
  type RemovalChangeSnapshot = StepRemovalSnapshot<OperationFormValue> & {
    record: RemoveEntry;
    owed: OwedStepRemoval;
  };
  const history = useRef<Hist>(emptyHistory<OperationFormValue>());
  const [histView, setHistView] = useState<Hist>(history.current);
  const pendingAppend = useRef<PendingAppend<OperationFormValue> | null>(null);
  // Пустой `+ operation` ещё не знает своего места. Первый назначенный вход знает, и только пока
  // строку не двигали явно, он вправе поставить её за последней операцией своей цели.
  const placeBlankOnFirstInput = useRef(new Set<string>());
  // ИНВЕРСИЯ ИДЁТ ЧЕРЕЗ ТЕ ЖЕ МУТАТОРЫ, А ОНИ САМИ — ТОЧКИ СБРОСА. `removeOperation` гасит формовую
  // историю (массив поехал), и отмена создания, зовущая его, стёрла бы всю остальную историю
  // первым же ⌘Z. Флаг поднят ровно на синхронное время применения записи.
  const applying = useRef(false);
  const stepTransactionRef = useRef(false);
  const stepWriteOwner = useRef(false);
  const [stepTransaction, setStepTransaction] = useState(false);
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  const editorFrozen = frozen || stepTransaction;
  const isEditorFrozen = useCallback(() => frozenRef.current || stepTransactionRef.current, []);
  const sourceStepWrites = stepSeams
    ? (stepSeams.writes as Partial<TransactionGatedSeamWrites>)[STEP_WRITE_SOURCE] ??
      stepSeams.writes
    : null;
  const guardedStepWrites = useMemo<TransactionGatedSeamWrites | null>(() => {
    if (!sourceStepWrites) return null;
    const write = <T,>(start: () => Promise<T>, refused: T) =>
      runStepWrite({
        transaction: stepTransactionRef,
        owner: stepWriteOwner,
        write: start,
        refused,
        onRefused: () => refuseGesture('SEAMS', 'not saved', 'still saving'),
      });
    const notWritten = { ok: false as const, why: STILL_SAVING };
    const strictNotWritten: StrictSeamUpsertResult = Object.freeze({
      ok: false as const,
      rows: Object.freeze([]) as readonly [],
      seamKeys: Object.freeze([]) as readonly [],
      outcome: 'not-attempted' as const,
      blocker: Object.freeze({
        code: 'write-in-flight' as const,
        detail: STILL_SAVING,
      }),
    });
    const strictAcceptNotWritten: StrictSeamAcceptResult = strictNotWritten;
    return {
      change: (c, opts) => write(() => sourceStepWrites.change(c, opts), notWritten),
      fresh: () => sourceStepWrites.fresh(),
      acceptSeam: (row, step) => write(() => sourceStepWrites.acceptSeam(row, step), notWritten),
      acceptSeamStrict: (row, step, guard) =>
        write(() => sourceStepWrites.acceptSeamStrict(row, step, guard), strictAcceptNotWritten),
      detachSeam: (step, seamKey, gone) =>
        write(() => sourceStepWrites.detachSeam(step, seamKey, gone), notWritten),
      placePoses: (step, put, drop, reflag) =>
        write(() => sourceStepWrites.placePoses(step, put, drop, reflag), false),
      upsert: (rows, errorAt) => write(() => sourceStepWrites.upsert(rows, errorAt), false),
      upsertWithReceipt: (rows, errorAt, guard) =>
        write(() => sourceStepWrites.upsertWithReceipt(rows, errorAt, guard), strictNotWritten),
      remove: (rows) => write(() => sourceStepWrites.remove(rows), false),
      upsertPoses: (rows) => write(() => sourceStepWrites.upsertPoses(rows), false),
      removePoses: (rows) => write(() => sourceStepWrites.removePoses(rows), false),
      frozen: sourceStepWrites.frozen || stepTransaction,
      [STEP_WRITE_SOURCE]: sourceStepWrites,
    };
  }, [sourceStepWrites, stepTransaction]);
  if (stepSeams && guardedStepWrites) {
    // The provider's context object is shared by every writer mounted under this editor. Replacing
    // its write layer here gives old async callbacks the same synchronous transaction gate.
    stepSeams.frozen = editorFrozen;
    stepSeams.writes = guardedStepWrites;
  }
  const issueTransactionWrite = useCallback(
    <T,>(write: () => T): T => issueStepWrite(stepWriteOwner, write),
    [],
  );
  const removalCleanupFlight = useRef<Promise<void> | null>(null);
  const cleanupQueryClient = useQueryClient();
  // Set beside `undoHistoryApi` below: a cleanup that deletes rows cuts the card history.
  const cutHistoryForCleanup = useRef<() => void>(() => undefined);

  const clearRemovalDebt = useCallback((cardId: number, entry: OwedStepRemoval) => {
    clearStepRemovalOwed(cardId, entry.historyKey, entry.operationNumber);
  }, []);

  // U1 #5: a cleanup that failed for a transient reason runs again on its own, a few times with a
  // growing pause, instead of waiting for the next card save. The save path still retries after.
  const removalRetries = useRef(new Map<string, { timer: number; attempt: number }>());
  const restartRemovalCleanup = useRef<(cardId: number, entry: OwedStepRemoval) => void>(
    () => undefined,
  );
  const scheduleRemovalRetry = useCallback((cardId: number, entry: OwedStepRemoval) => {
    const id = `${cardId}:${entry.historyKey}:${entry.operationNumber}`;
    const prev = removalRetries.current.get(id);
    if (prev) window.clearTimeout(prev.timer);
    const attempt = (prev?.attempt ?? 0) + 1;
    const delay = REMOVAL_RETRY_MS[attempt - 1];
    if (delay === undefined) {
      removalRetries.current.delete(id);
      return;
    }
    const fire = () => {
      // An undo or a removal holds the steps: wait for it, the same attempt.
      if (stepTransactionRef.current) {
        removalRetries.current.set(id, { timer: window.setTimeout(fire, delay), attempt });
        return;
      }
      // The debt as it stands now: an undo and a redo meanwhile wrote a new one under the same step,
      // and the old candidates must not clear it.
      const owed = owedStepRemovals(cardId).find(
        (e) => e.historyKey === entry.historyKey && e.operationNumber === entry.operationNumber,
      );
      if (!owed) {
        removalRetries.current.delete(id);
        return;
      }
      restartRemovalCleanup.current(cardId, owed);
    };
    removalRetries.current.set(id, { timer: window.setTimeout(fire, delay), attempt });
  }, []);
  useEffect(() => {
    const retries = removalRetries.current;
    return () => {
      for (const { timer } of retries.values()) window.clearTimeout(timer);
      retries.clear();
    };
  }, []);

  const startRemovalCleanup = useCallback(
    (cardId: number, entries: readonly OwedStepRemoval[]) => {
      if (!entries.length || !sourceStepWrites) return;
      const before = removalCleanupFlight.current ?? Promise.resolve();
      const run = before.then(async () => {
        for (const entry of entries) {
          if (useSeamsStore.getState().cardId !== cardId) return;
          await runStepRemovalCleanup(entry, {
            active: () => hasStepRemovalOwed(cardId, entry.historyKey, entry.operationNumber),
            operations: () =>
              ((getValues('operations') ?? []) as OperationFormValue[]).map((operation) => ({
                operationNumber: operation.operationNumber,
                seamKeys: operation.seamKeys,
                poseKeys: operation.poseKeys,
              })),
            cutStrips: () => (getValues('cutStrips') ?? []) as CutStrip[],
            rows: () => {
              const state = useSeamsStore.getState();
              return {
                seams: state.cardId === cardId ? state.server : [],
                poses: state.cardId === cardId ? state.poses : [],
              };
            },
            // C1: the function, not a prebuilt delete, is queued. `runSeamChange` rebuilds it only
            // after its body flush and on lock_version_moved, under the version that saved those
            // operation links. A newly linked row therefore never reaches a delete request.
            // The door is called here, not through the seam writes: its server call marks a sent
            // delete that ended without a server answer (the rows may be gone) for the step undo.
            change: quietCleanupChange(entry.candidateKeys, async (input) =>
              sourceStepWrites.frozen
                ? { ok: false, why: 'frozen' }
                : runSeamChange(
                    cardId,
                    input,
                    { verb: 'removal', quiet: true },
                    {
                      call: cleanupCall(entry.historyKey, (req: ChangeTechCardSeamsRequest) =>
                        adminService.ChangeTechCardSeams(req),
                      ),
                      settled: (id) =>
                        void cleanupQueryClient.invalidateQueries({
                          queryKey: techCardKeys.detail(id),
                        }),
                    },
                  ),
            ),
            cutHistory: () => cutHistoryForCleanup.current(),
            clear: () => clearRemovalDebt(cardId, entry),
            retryLater: () => scheduleRemovalRetry(cardId, entry),
          });
        }
      });
      const flight = run.finally(() => {
        if (removalCleanupFlight.current === flight) removalCleanupFlight.current = null;
      });
      removalCleanupFlight.current = flight;
    },
    [cleanupQueryClient, clearRemovalDebt, getValues, scheduleRemovalRetry, sourceStepWrites],
  );
  restartRemovalCleanup.current = (cardId, entry) => startRemovalCleanup(cardId, [entry]);

  const replayedRemovalCard = useRef<number | null>(null);
  useEffect(() => {
    if (!techCardId || !savedCard?.techCard || !stepSeams) return;
    if (replayedRemovalCard.current === techCardId) return;
    if (seamStoreCardId !== techCardId) return;
    replayedRemovalCard.current = techCardId;
    const entries = owedStepRemovals(techCardId);
    const operations = savedCard.techCard.operations ?? [];
    const cleanup: OwedStepRemoval[] = [];
    for (const entry of entries) {
      // A reload that still reads the numbered step proves the form-only removal never landed.
      if (savedRemovalStillPresent(entry, operations)) clearRemovalDebt(techCardId, entry);
      else cleanup.push(entry);
    }
    startRemovalCleanup(techCardId, cleanup);
  }, [clearRemovalDebt, savedCard, seamStoreCardId, startRemovalCleanup, stepSeams, techCardId]);

  const seenRemovalSave = useRef<{ cardId: number; at: number } | null>(null);
  useEffect(() => {
    const savedAt = autosave.lastSavedAt;
    if (!techCardId || !savedAt || !stepSeams || stepTransaction) return;
    if (seamStoreCardId !== techCardId) return;
    const seen = seenRemovalSave.current;
    if (seen?.cardId === techCardId && seen.at === savedAt) return;
    seenRemovalSave.current = { cardId: techCardId, at: savedAt };
    const current = (getValues('operations') ?? []) as OperationFormValue[];
    const cleanup: OwedStepRemoval[] = [];
    for (const entry of owedStepRemovals(techCardId)) {
      if (entry.at > savedAt) continue;
      if (current.some((operation) => operation.historyKey === entry.historyKey))
        clearRemovalDebt(techCardId, entry);
      else cleanup.push(entry);
    }
    startRemovalCleanup(techCardId, cleanup);
  }, [
    autosave.lastSavedAt,
    clearRemovalDebt,
    getValues,
    seamStoreCardId,
    startRemovalCleanup,
    stepSeams,
    stepTransaction,
    techCardId,
  ]);

  const waitForRemovalCleanup = useCallback(async (): Promise<boolean> => {
    // A cleanup may have been queued just before undo acquired the step transaction. Its outcome
    // decides whether undo is the zero-request form branch or the one-upsert restore branch.
    for (;;) {
      const flight = removalCleanupFlight.current;
      if (!flight) break;
      await flight;
      if (removalCleanupFlight.current === flight) break;
    }
    return waitForSeamWritesToSettle();
  }, []);

  /** Suppress history invalidation only for the synchronous form commit of an inverse gesture. */
  const applyToForm = (fn: () => void) => {
    applying.current = true;
    try {
      fn();
    } finally {
      applying.current = false;
    }
  };

  const setHistory = useCallback((next: Hist) => {
    // Чистые функции отдают ТОТ ЖЕ объект, когда менять нечего, — и ре-рендера тогда не будет.
    if (next === history.current) return;
    history.current = next;
    setHistView(next);
  }, []);

  /**
   * ВСЕ ДЕСЯТЬ ТОЧЕК СБРОСА — ЭТО ОНА. Формовые записи умирают, раскладочные живут: ни перестановка
   * строк, ни правка полей, ни выпуск карточки, ни закрытие фулскрина раскладку не трогают, и
   * хоронить вместе с формой возможность вернуть подвинутую ноду не за что.
   */
  const clearFormHistoryNow = useCallback(() => {
    pendingAppend.current = null;
    setHistory(dropStale(history.current));
  }, [setHistory]);

  const clearFormHistory = useCallback(() => {
    if (applying.current) return;
    if (stepTransactionRef.current) return;
    clearFormHistoryNow();
  }, [clearFormHistoryNow]);

  /** The card was replaced, frozen, or the screen left: removals die here too. */
  const dropFormHistory = useCallback(() => {
    if (applying.current) return;
    pendingAppend.current = null;
    setHistory(dropForm(history.current));
  }, [setHistory]);

  /**
   * (10/10) РЕСЕТ ФОРМЫ — ДЕСЯТАЯ ТОЧКА, И ЕДИНСТВЕННАЯ, КОТОРУЮ НИКТО НЕ ЗВАЛ.
   *
   * Т5 постановила прямо: «после успешного save форма ресетится с новыми id строк, и формовые
   * записи ОБЯЗАНЫ умереть». Половина этого держалась щитом по `fieldId` — отмена после save
   * отказывала, потому что строки по адресу больше не те. ПОВТОРУ ЭТОТ ЩИТ НЕДОСТУПЕН ПО
   * ПОСТРОЕНИЮ: отменённой строки в форме нет, тождества спрашивать не у чего, и судить остаётся
   * по длине — а она после сохранения совпадает ровно. Отсюда «создал → ⌘Z → Save → ⇧⌘Z»:
   * шаг молча возвращался в ТОЛЬКО ЧТО СОХРАНЁННУЮ карточку и взводил isDirty, без единого слова.
   * Замерено стендом на ОБОИХ формовых родах — и у дописывания, и у вставки; дыра наследная и
   * симметричная, потому и закрывается одна на все рода сразу, а не в `canRedo` каждого.
   *
   * Второго щита ради этого не заводится: сброс формовых записей в системе один — `dropForm`, —
   * и здесь к нему просто подводится провод от события, которое до сих пор никто не слушал.
   *
   * СИГНАЛ — ПУСТОЕ `name` В ПОДПИСКЕ RHF. Именованное изменение это правка поля или мутация
   * массива (`useFieldArray` шлёт имя массива); безымянное бывает только у `reset()`. Чтение то
   * же, что у соседа по вкладке (`construction-tab.tsx`, отпечаток ткани), и это не совпадение:
   * другого способа увидеть ресет у потребителя формы нет.
   *
   * `watch(cb)` НЕ РЕНДЕРИТ — в отличие от `useWatch`. Подписка на всю форму через `useWatch`
   * означала бы ре-рендер корня поля на каждый символ в любом поле карточки.
   *
   * ПОД АВТОСЕЙВОМ ЭТА ТОЧКА МОЛЧИТ — И ТАК И НАДО (27.09 · T61 r5, замерено на RHF 7.62). Полного
   * ресета после записи больше нет ни одного: `settleFormAfterSave` (useTechCardAutosave.ts) пишет
   * значения через setValue — событием С ИМЕНЕМ — и ставит базу `reset(…, { keepValues: true })`, а
   * такой ресет события значений не шлёт вовсе (`watch(cb)` в 7.62 слушает только payload с
   * `values`); форма создаётся с `defaultValues`, без `values`, и сама не ресетится. Строки при этом не
   * перечеканиваются: массив той же длины пишется по листьям, и id useFieldArray живут; массив другой
   * длины пишется целиком — перечеканиваются только его id, и щит отмены по `fieldId` тогда отказывает,
   * как отказывал до этой точки. Отмена через автосейв бьёт в ТОТ ЖЕ шаг и есть просто следующая
   * правка: чип скажет «unsaved», автосейв её запишет. Тихой записи в «сохранённую» карточку, ради
   * которой точка заводилась (Save → ⇧⌘Z), без кнопки Save не бывает; поведение не меняется. Замер —
   * `scripts/techcard-autosave-probe.mjs`, (12), с мутантом полного ресета.
   */
  useEffect(() => {
    const sub = watch((_, { name }) => {
      if (name) return;
      placeBlankOnFirstInput.current.clear();
      dropFormHistory();
    });
    return () => sub.unsubscribe();
  }, [watch, dropFormHistory]);

  // ВТОРОЙ ТАКТ ЗАПИСИ append. `append()` из RHF ничего не возвращает, а `fields` в замыкании
  // мутатора — снимок ДО вставки: `fields[at]?.id` там всегда `undefined`, и записанный синхронно
  // guard отказывал бы всегда. Поэтому мутатор пишет полузапись, а id дозаполняется здесь, когда
  // массив строк уже приехал. Не дозаполнилось — значит между тактами прошла чужая мутация, и
  // запись обязана умереть, а не дождаться следующего массива.
  useEffect(() => {
    const p = pendingAppend.current;
    if (!p) return;
    pendingAppend.current = null;
    const rec = resolvePending(p, fields);
    if (!rec) return;
    // ПОВТОР (⇧⌘Z) НЕ ГАСИТ СТОПКУ ВОЗВРАТА, новый жест — гасит. Иначе ⇧⌘Z, нажатое трижды,
    // вернуло бы ровно один жест и молча забыло два.
    setHistory(p.redone ? pushUndo(history.current, rec) : record(history.current, rec));
  }, [fields, setHistory]);

  /** Everything a removal must return, read while the row is still on the card. */
  const removeRecord = (index: number): RemoveEntry | null => {
    const operations = (getValues('operations') ?? []) as OperationFormValue[];
    const stored = operations[index];
    if (!stored?.historyKey) return null;
    // Snapshot the whole row before a binding teardown. Its strips and every patched link return
    // with it on undo; only the later cleanup is allowed to remove their server rows.
    const row = structuredClone(stored);
    const seamState = useSeamsStore.getState();
    const seamRows = linkedStepRows(row, { seams: seamState.server, poses: seamState.poses });
    const onCard = cardKeysNow();
    const seamKeys = [...(row.seamKeys ?? []), ...(row.poseKeys ?? [])];
    const number = operationStepNumber(index);
    const linkedIssues = (getValues('issues') ?? []).filter(
      (issue) => issue.operationNumber === number,
    );
    return {
      kind: 'remove',
      historyKey: stored.historyKey,
      row,
      before: operations.map((op) => op.historyKey ?? ''),
      issues: structuredClone(linkedIssues),
      pieceKeys: [...new Set(row.inputKeys ?? [])].filter((key) => onCard.pieceKeys.has(key)),
      seamKeys: [...new Set(seamKeys)],
      bomLineKeys: [...new Set(row.bomLineKeys ?? [])].filter((key) => onCard.bomLineKeys.has(key)),
      seamRows: structuredClone(seamRows),
      label: removeLabel(index),
    };
  };

  const cardKeysNow = () => {
    const seams = useSeamsStore.getState();
    return {
      pieceKeys: new Set([
        ...(getValues('pieces') ?? []).map((piece) => piece.lineKey ?? ''),
        ...stripKeysOf(((getValues as (name: string) => unknown)('cutStrips') ?? []) as []),
      ]),
      seamKeys: new Set([...rowsOf(seams), ...posesOf(seams)].map((row) => row.seamKey)),
      bomLineKeys: new Set((getValues('bomItems') ?? []).map((item) => item.lineKey ?? '')),
    };
  };

  // ГЕЙТ ЗАМОРОЗКИ ПЕРВОЙ СТРОКОЙ У КАЖДОГО МУТАТОРА, как у `appendStep` и `addInputToOperation`.
  // Сегодня все трое прикрыты косвенно: кнопки редактора и ручка перетаскивания — настоящие
  // <button> под внешним `<fieldset disabled>`, а док фулскрина обёрнут своим fieldset. Но
  // прикрытие разметкой — не контракт: `moveOperation` уже уезжает пропом в портал (потребитель
  // Ф6в), и первый вызыватель вне формы дописал бы перенумерацию в выпущенную карточку молча.
  const removeOperation = async (
    index: number,
    {
      preserveHistory = false,
      redo = false,
      recordRemoval,
    }: {
      preserveHistory?: boolean;
      redo?: boolean;
      recordRemoval?: (record: RemoveEntry) => void;
    } = {},
  ): Promise<boolean> => {
    if (frozen) return false;
    if (!stepSeams) return false;
    const requestedHistoryKey = getValues(`operations.${index}.historyKey`);
    if (!requestedHistoryKey) return false;
    const run = redo ? runStepRemovalRedoChange : runStepRemovalChange;
    return run<RemovalChangeSnapshot>({
      settle: waitForSeamWritesToSettle,
      // Step removal cuts the card history; the step's own record is its only way back.
      cutHistory: () => undoHistoryApi.cut('step-removal'),
      snapshot: () => {
        const operations = (getValues('operations') ?? []) as OperationFormValue[];
        const currentIndex = operations.findIndex(
          (operation) => operation.historyKey === requestedHistoryKey,
        );
        if (currentIndex < 0) {
          refuseGesture('SEQUENCE', 'not removed', 'the sequence has changed since');
          return null;
        }
        if (foldsClosingOn(operations, currentIndex).length > 0) {
          refuseGesture('FOLDS', FOLD_STEP_REFUSAL, 'NO STEP');
          return null;
        }
        if (
          !preserveHistory &&
          serverKeepsFusingStep(operations[currentIndex], getValues('pieces') ?? [])
        ) {
          refuseGesture(`STEP ${operationStepNumber(currentIndex)}`, 'auto fuse', 'piece is fused');
          return null;
        }
        const removalRecord = removeRecord(currentIndex);
        if (!removalRecord) return null;
        const seamState = useSeamsStore.getState();
        const stripsBefore = structuredClone((getValues('cutStrips') ?? []) as CutStrip[]);
        // A binding step takes its strip with it. This plan and every row payload are captured before
        // the form edit; the server is untouched until a saved body no longer holds the step.
        const teardown = teardownBindingStrips(
          {
            cutStrips: stripsBefore,
            operations,
            seamRows: seamState.server,
          },
          { stepIndexes: [currentIndex] },
        );
        const bindingChanged =
          teardown.operations.length > 0 || teardown.strips.length !== stripsBefore.length;
        const patches = teardown.operations.flatMap((patch) => {
          if (patch.index === currentIndex) return [];
          const operation = operations[patch.index];
          if (!operation?.historyKey) return [];
          return [
            {
              historyKey: operation.historyKey,
              before: {
                inputKeys: [...(operation.inputKeys ?? [])],
                seamKeys: [...(operation.seamKeys ?? [])],
              },
              after: { inputKeys: [...patch.inputKeys], seamKeys: [...patch.seamKeys] },
            },
          ];
        });
        const rows = mergeStepRemovalRows(removalRecord.seamRows ?? { seams: [], poses: [] }, {
          seams: seamState.server.filter((row) => teardown.seamRowsToRemove.includes(row.seamKey)),
          poses: [],
        });
        const operationNumber =
          operations[currentIndex]?.operationNumber ?? operationStepNumber(currentIndex);
        // A strip that outlives the step (not torn down with it) still holds its seam: never owed.
        const stripHeld = heldSeamKeys({ operations: [], cutStrips: teardown.strips });
        const candidateKeys = [
          ...new Set([...linkKeys(removalRecord.row), ...teardown.seamRowsToRemove]),
        ].filter((key) => !stripHeld.has(key));
        const binding = bindingChanged
          ? {
              stripsBefore,
              stripsAfter: structuredClone(teardown.strips),
              patches,
            }
          : undefined;
        const record = {
          ...removalRecord,
          seamRows: structuredClone(rows),
          operationNumber,
          cleanupKeys: candidateKeys,
          ...(binding ? { binding } : {}),
        };
        return {
          step: { historyKey: record.historyKey },
          row: structuredClone(record.row),
          rows: structuredClone(rows),
          operationNumber,
          candidateKeys,
          record,
          owed: {
            historyKey: record.historyKey,
            operationNumber,
            candidateKeys,
            at: Date.now(),
          },
        };
      },
      remove: (snapshot) => {
        const commit = () => {
          const operations = (getValues('operations') ?? []) as OperationFormValue[];
          const currentIndex = operations.findIndex(
            (operation) => operation.historyKey === snapshot.step.historyKey,
          );
          if (currentIndex < 0) return;
          const operationNumber =
            operations[currentIndex]?.operationNumber ?? snapshot.operationNumber;
          placeBlankOnFirstInput.current.delete(snapshot.step.historyKey);
          if (!preserveHistory) clearFormHistoryNow(); // (1/10) массив поехал
          const binding = snapshot.record.binding;
          if (binding) {
            setValue('cutStrips', structuredClone(binding.stripsAfter) as never, {
              shouldDirty: true,
            });
            for (const patch of binding.patches) {
              const patchIndex = operations.findIndex(
                (operation) => operation.historyKey === patch.historyKey,
              );
              if (patchIndex < 0) continue;
              setValue(`operations.${patchIndex}.inputKeys`, [...patch.after.inputKeys], {
                shouldDirty: true,
              });
              setValue(`operations.${patchIndex}.seamKeys`, [...patch.after.seamKeys], {
                shouldDirty: true,
              });
            }
          }
          remapIssues((old) => (old === currentIndex ? null : old > currentIndex ? old - 1 : old));
          remove(currentIndex);
          // Clamp the STORED index, not just the rendered one: deleting the open last row leaves
          // `selected` past the end, and the next reorder would then open the wrong step.
          const lastAfter = Math.max(0, operations.length - 2);
          setSelected((selectedIndex) =>
            Math.min(selectedIndex > currentIndex ? selectedIndex - 1 : selectedIndex, lastAfter),
          );
          if (techCardId && operationNumber > 0) clearStepLinksOwed(techCardId, operationNumber);
        };
        if (preserveHistory) applyToForm(commit);
        else commit();
      },
      record: (snapshot) => {
        if (recordRemoval) recordRemoval(snapshot.record);
        else if (!preserveHistory) setHistory(record(history.current, snapshot.record));
      },
      owe: (snapshot) => {
        if (techCardId && snapshot.candidateKeys.length)
          markStepRemovalOwed(techCardId, snapshot.owed);
      },
      refuse: (why) => refuseGesture('SEQUENCE', 'not removed', why),
      unsettled: STILL_SAVING,
    });
  };

  const runDirectRemoval = async (index: number): Promise<boolean> =>
    (await runStepMutation(stepTransactionRef, setStepTransaction, () => removeOperation(index))) ??
    false;

  const insertAfter = (index: number) => {
    if (isEditorFrozen()) return;
    clearFormHistory(); // (2/10)
    remapIssues((old) => (old > index ? old + 1 : old));
    insert(index + 1, newOperationRow());
    setSelected(index + 1);
  };

  const moveOperation = (from: number, to: number, standalone = false, choice?: string) => {
    // ГЕЙТ С ОТКАЗОМ СЛОВАМИ, а не молчанием: ручка ⠿ рельса в СПИСКЕ ФУЛСКРИНА — настоящая
    // <button> в портале, вне обоих fieldset (внешнего карточки и докового), и на выпущенной
    // карточке жест перетаскивания честно начинается и доезжает досюда — строка прыгала бы
    // обратно без единого слова. Инлайновую ручку глушит внешний fieldset, снекбар не спамит.
    if (isEditorFrozen()) {
      if (choice) setPendingMoveChoice(null);
      refuseGesture(
        'SEQUENCE',
        stepTransactionRef.current ? 'not moved' : 'frozen',
        stepTransactionRef.current ? 'still saving' : FROZEN_REFUSAL,
      );
      return;
    }
    const operations = (getValues('operations') ?? []) as OperationFormValue[];
    const operation = operations[from];
    if (!operation) return;
    const membership = operationMoveMembership(
      operation,
      standalone,
      new Set(pieces.map((piece) => piece.lineKey)),
    );
    if (!membership.accepted) {
      if (choice) setPendingMoveChoice(null);
      if (membership.reason === 'pieces-only') {
        refuseGesture('SEQUENCE', 'pieces only', 'use cut pieces');
        return;
      }
      // Производящий шаг — несущая точка графа: снятие его выхода превращает каждую позднюю ссылку
      // на узел в unknown-key, а строгий свип затем не производит и все зависимые узлы. Снять его
      // можно только явным удалением шага.
      refuseGesture('SEQUENCE', 'join kept', `remove ▣ ${membership.outputUnitKey} explicitly`);
      return;
    }
    if (from === to && !!operation.assemblyBlockDetached === membership.assemblyBlockDetached)
      return;
    const plannedOperations = operations.map((row, index) =>
      index === from ? { ...row, assemblyBlockDetached: membership.assemblyBlockDetached } : row,
    );
    const plan = planMove(plannedOperations, from, to, {
      pieces: pieces.map((piece) => ({ lineKey: piece.lineKey, name: piece.name })),
      foldRows: foldRowsOf(useFoldsStore.getState()),
      choice,
    });
    if (plan.kind === 'refuse') {
      if (choice) setPendingMoveChoice(null);
      refuseGesture(
        'SEQUENCE',
        plan.reason === FOLD_STEP_REFUSAL ? FOLD_STEP_REFUSAL : 'move refused',
        plan.reason === FOLD_STEP_REFUSAL ? 'FOLD ORDER' : plan.reason,
      );
      return;
    }
    if (plan.kind === 'choose') {
      setPendingMoveChoice({
        from,
        to,
        standalone,
        stepKey: plan.stepKey,
        options: plan.options,
        selected: plan.options.includes(choice ?? '') ? choice! : plan.options[0],
      });
      return;
    }

    // (3/10) САМАЯ ДОРОГАЯ ИЗ ДЕСЯТИ: row + repaired inputs land as one field-array write. An
    // intermediate moved row with its old input would be exactly the refused state this gate
    // prevents, and autosave is allowed to observe neither half on its own.
    setPendingMoveChoice(null);
    if (operation.historyKey) placeBlankOnFirstInput.current.delete(operation.historyKey);
    clearFormHistory();
    const target = Math.min(Math.max(to, 0), plannedOperations.length - 1);
    if (from !== target) {
      remapIssues((old) => {
        if (old === from) return target;
        if (from < target) return old > from && old <= target ? old - 1 : old;
        return old >= target && old < from ? old + 1 : old;
      });
    }
    const next = [...plannedOperations];
    const [movedOperation] = next.splice(from, 1);
    next.splice(target, 0, { ...movedOperation, inputKeys: plan.inputKeys });
    replace(next);
    if (from !== target) {
      setSelected((selectedIndex) => {
        if (selectedIndex === from) return target;
        if (from < selectedIndex && selectedIndex <= target) return selectedIndex - 1;
        if (target <= selectedIndex && selectedIndex < from) return selectedIndex + 1;
        return selectedIndex;
      });
    }
  };

  // append here (this field array owns the rendered list) when the panel requests it. The request
  // no longer carries a step title: there is no title to carry, and the two fields it used to
  // pre-fill (`node`, `placement`) were the same piece name written twice.
  const seenAddRequest = useRef<number | null>(null);
  useEffect(() => {
    if (!addRequest || addRequest.nonce === seenAddRequest.current) return;
    if (isEditorFrozen()) return;
    seenAddRequest.current = addRequest.nonce;
    clearFormHistory(); // (4/10) шаг дописала ПАНЕЛЬ, а не жест полотна
    append(newOperationRow());
    setSelected(fields.length);
    onAdded?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addRequest?.nonce, stepTransaction]);

  // --- КАРКАС СБОРКИ: ЗАПИСЬ ПРЕДЛОЖЕНИЯ ---------------------------------------------------------
  //
  // ЕДИНСТВЕННАЯ ДВЕРЬ КАРКАСА В ФОРМУ, и открывается она только новым `nonce`: предложение, на
  // которое просто смотрят, не меняет ни одного поля (приёмка волны, п.5 — «ничего молча»).
  // Строки собирает `rowFromStep`, то есть тот же писатель, что и диалог создания: после записи это
  // обычные шаги; след происхождения — только поле `draft` (0410), до первой правки или «reviewed».
  // Отзыв подстановок открытого шага — регистрирует редактор (см. OperationEditor.revokeAll).
  const revokeSuggestions = useRef<(() => void) | null>(null);

  // Последний увиденный nonce: перемонтированное поле получает тот же `applyRequest` (состояние
  // живёт выше, у двери) и без этой памяти записало бы предложение второй раз.
  const seenApply = useRef<number | null>(applyRequest?.nonce ?? null);
  useEffect(() => {
    if (!applyRequest || applyRequest.nonce === seenApply.current) return;
    seenApply.current = applyRequest.nonce;
    const answer = (r: Omit<SkeletonApplyResult, 'nonce'>) =>
      onSkeletonApplied?.({ nonce: applyRequest.nonce, ...r });
    // Гейт заморозки первой строкой — как у каждого мутатора этого файла.
    if (isEditorFrozen())
      return answer({
        applied: 0,
        refused: stepTransactionRef.current ? 'still saving' : FROZEN_REFUSAL,
      });
    const steps = applyRequest.steps;
    if (steps.length === 0) return answer({ applied: 0, refused: 'no steps to apply' });
    const current = getValues('operations') ?? [];
    const replacing = applyRequest.mode === 'replace';
    if (replacing && current.length > 0 && !applyRequest.confirmedReplace) {
      return answer({
        applied: 0,
        refused: `replacing ${current.length} ${current.length === 1 ? 'step' : 'steps'} needs a confirmation`,
      });
    }
    void (async () => {
      if (
        replacing &&
        !(await teardownBinding({ stepIndexes: current.map((_, index) => index) }))
      ) {
        answer({ applied: 0, refused: 'binding seams not removed' });
        return;
      }
      if (isEditorFrozen()) {
        answer({
          applied: 0,
          refused: stepTransactionRef.current ? 'still saving' : FROZEN_REFUSAL,
        });
        return;
      }
      const park = getValues('construction.equipmentDefaults');
      const defaultSeamClass = getValues('construction.defaultSeamClass') ?? '';
      const proposed = steps.map((s) =>
        rowFromStep(s, {
          machines: park?.machines ?? [],
          presses: park?.presses ?? [],
          defaultSeamClass,
          bomLines: getValues('bomItems') ?? [],
        }),
      );
      // ОТМЕНА ЗАПИСИ (03-P2 §6): снимок «до» берётся ДО записи, глубоко — строки с `media[].mediaId`,
      // флаги карточки и номера шагов в дефектах. Формовые записи старше этой не гасятся: после
      // replace их щит по `fieldId` откажет сам, словами; после append они и так целы.
      // Подстановка открытого шага (без жеста человека) не должна попасть в снимок «до» голым
      // значением: отозвать её сейчас — после отмены редактор предложит её снова, С МЕТКОЙ.
      revokeSuggestions.current?.();
      const settled = (getValues('operations') ?? []) as typeof current;
      // Save groups scattered steps of a unit. Apply that same permutation to the new
      // batch up front so the displayed steps and the undo snapshot survive autosave.
      // An append must never renumber or remove an existing step.
      const prefix = replacing ? [] : settled;
      const order = operationWriteOrder({
        ...getValues(),
        operations: [...prefix, ...proposed],
      });
      const rows = prefix.every((_, i) => order[i] === i)
        ? order.slice(prefix.length).map((index) => proposed[index - prefix.length])
        : proposed;
      const before = {
        rows: replacing ? structuredClone(settled) : [],
        mediaCleared: !!getValues('mediaCleared'),
        assemblyCleared: !!getValues('assemblyCleared'),
        issues: structuredClone(getValues('issues') ?? []),
      };
      if (replacing) {
        // Старые шаги уходят все: позиционные ссылки дефектов на них повисли бы на чужих шагах.
        remapIssues(() => null);
        replace(rows);
      } else {
        // Хвостом: номера стоящих шагов не двигаются, ремапить нечего.
        append(rows);
      }
      // ЗАМЕНА СНИМАЕТ ТО, ЧТО НЕСЛИ СТАРЫЕ ШАГИ, — и обязана сказать это серверу. Строки каркаса
      // приходят без снимков; без объявленного намерения щит сервера отвергает «осведомлённую
      // пустоту» против карточки со снимками — и с ней КАЖДЫЙ следующий автосейв. Так же с узлами,
      // когда ни одна новая строка узла не объявляет. Маппер всё равно сверит флаг с сохранённой
      // карточкой, так что лишний флаг на карточке без снимков/узлов не уходит.
      const hadMedia =
        storedHasMedia ||
        current.some((o) => ((o as { media?: unknown[] }).media?.length ?? 0) > 0);
      const hadUnits =
        storedHasUnits || current.some((o) => (o?.outputUnitKey ?? '').trim() !== '');
      if (replacing && hadMedia) setValue('mediaCleared', true, { shouldDirty: true });
      if (rows.some((r) => r.outputUnitKey)) {
        setValue('assemblyCleared', false, { shouldDirty: true });
      } else if (replacing && hadUnits) {
        setValue('assemblyCleared', true, { shouldDirty: true });
      }
      const from = replacing ? 0 : current.length;
      pendingAppend.current = null;
      snapshotPending.current = applyRequest.nonce;
      setHistory(
        record(history.current, {
          kind: 'skeleton',
          nonce: applyRequest.nonce,
          mode: replacing ? 'replace' : 'append',
          from,
          count: rows.length,
          before,
          after: {
            rows: structuredClone(rows),
            // Чужие шаги — какими они стоят сейчас; пачка — как построена. Чужая часть уточняется
            // первым проходом детектора после записи (`snapshotPending`): открытый до записи шаг
            // мог нести живую подстановку редактора, которую его размонтирование тут же отзовёт.
            all: structuredClone([...(replacing ? [] : settled), ...rows]),
            mediaCleared: !!getValues('mediaCleared'),
            assemblyCleared: !!getValues('assemblyCleared'),
            issues: (getValues('issues') ?? []).map((iss) => iss.operationNumber ?? 0),
          },
          label: skeletonLabel(replacing ? 'replace' : 'append', rows.length),
        }),
      );
      setSelected(from);
      // Запись — правка без жеста клавиатуры: автосейв ждёт человека, и просьба говорит ему, что
      // человек был (кнопка «apply»).
      autosave.request('skeleton');
      answer({ applied: rows.length });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyRequest?.nonce]);

  // CAD Pattern edits enter the card through THIS owner, never through the workbench. The callback
  // re-reads the selected row at click time, validates the complete dependency-closed batch, and
  // performs one field-array append. It deliberately does not request autosave: after the handoff
  // these are ordinary `draft` rows, edited and saved by the existing Assembly Order flow.
  const cadCommandHandoffLocks = useRef(new Map<string, number>());
  const [, publishCadCommandHandoffLock] = useState(0);
  const [cadSemanticPendingUpgrades, setCadSemanticPendingUpgrades] = useState<
    readonly PatternImportDxfPhaseECadSemanticPendingUpgradeV1[]
  >([]);
  const [cadSemanticUpgradeFeedback, setCadSemanticUpgradeFeedback] = useState<string | null>(null);
  useEffect(() => {
    setCadSemanticPendingUpgrades([]);
    setCadSemanticUpgradeFeedback(null);
  }, [techCardId]);
  const selectedCadAuthoringOperation =
    selectedIndex >= 0
      ? ((getValues('operations') ?? [])[selectedIndex] as OperationFormValue | undefined)
      : undefined;
  const selectedCadAuthoringProjection = selectedCadAuthoringOperation
    ? projectPatternImportDxfPhaseECadTableCurrentOperationV1(selectedCadAuthoringOperation)
    : null;
  const selectedCadAuthoringKey = selectedCadAuthoringOperation?.historyKey ?? '';
  const selectedCadAuthoringLocked = selectedCadAuthoringKey
    ? cadCommandHandoffLocks.current.get(selectedCadAuthoringKey)
    : undefined;
  const cadCommandAuthoringHandoff: PatternImportDxfPhaseECadCommandAuthoringHandoffOwnerV1 =
    selectedCadAuthoringLocked !== undefined
      ? {
          status: 'unavailable',
          blocker: {
            code: 'authoring-source-immutable',
            detail: `CAD source revision ${selectedCadAuthoringLocked} was handed off and is now immutable.`,
          },
        }
      : selectedCadAuthoringProjection
        ? {
            status: 'available',
            operationNumber: selectedCadAuthoringProjection.operationNumber ?? 0,
            assemblyRevision: revisionOfPatternImportDxfPhaseECadCommandAuthoringOperationV1(
              selectedCadAuthoringProjection,
            ),
            ingest: (request) => {
              if (frozen)
                return {
                  ok: false,
                  inserted: 0,
                  draftOperationIds: [],
                  sourceRevision: request.sourceRevision,
                  blocker: {
                    code: 'authoring-owner-frozen',
                    detail: FROZEN_REFUSAL,
                  },
                };
              const live = (getValues('operations') ?? [])[selectedIndex] as
                | OperationFormValue
                | undefined;
              if (!live)
                return {
                  ok: false,
                  inserted: 0,
                  draftOperationIds: [],
                  sourceRevision: request.sourceRevision,
                  blocker: {
                    code: 'authoring-operation-mismatch',
                    detail: 'The selected Assembly Order row is no longer available.',
                  },
                };
              const current = projectPatternImportDxfPhaseECadTableCurrentOperationV1(live);
              const existing = (getValues('operations') ?? []).map(
                (operation) => operation.historyKey ?? '',
              );
              const prepared = preparePatternImportDxfPhaseECadCommandAuthoringHandoffV1({
                request,
                currentOperation: current,
                existingHistoryKeys: existing,
                workCatalog,
                // The current card owner has no readback receipt correlating compiled DXF bytes
                // with a fresh ordinary re-import yet. The compiler therefore emits only explicit
                // persistence-pending draft rows with conservative work semantics.
                reimportReceipt: null,
              });
              if (!prepared.ok)
                return {
                  ok: false,
                  inserted: 0,
                  draftOperationIds: [],
                  sourceRevision: request.sourceRevision,
                  blocker: prepared.blocker,
                };
              const pendingUpgrade = capturePatternImportDxfPhaseECadSemanticPendingUpgradeV1(
                request,
                current,
              );
              if (!pendingUpgrade)
                return {
                  ok: false,
                  inserted: 0,
                  draftOperationIds: [],
                  sourceRevision: request.sourceRevision,
                  blocker: {
                    code: 'cad-semantic-reimport-receipt-invalid',
                    detail: 'The exact same-session CAD upgrade evidence could not be retained.',
                  },
                };
              const rows = prepared.rows.map((row) =>
                newOperationRow({
                  historyKey: row.historyKey,
                  draft: row.draft,
                  operationType: row.operationType,
                  zone: row.zone,
                  work: row.work,
                  inputKeys: [...row.inputKeys],
                  note: row.note,
                }),
              );
              clearFormHistory();
              append(rows);
              setCadSemanticPendingUpgrades((currentPending) =>
                Object.freeze([...currentPending, pendingUpgrade]),
              );
              setCadSemanticUpgradeFeedback(null);
              cadCommandHandoffLocks.current.set(selectedCadAuthoringKey, request.sourceRevision);
              publishCadCommandHandoffLock((revision) => revision + 1);
              return {
                ok: true,
                inserted: rows.length,
                draftOperationIds: prepared.draftOperationIds,
                sourceRevision: request.sourceRevision,
                blocker: null,
              };
            },
          }
        : {
            status: 'unavailable',
            blocker: {
              code: 'authoring-owner-unavailable',
              detail: 'The existing Assembly Order form owner is not mounted for this selection.',
            },
          };

  const selectedCadSemanticPending = cadSemanticPendingUpgrades.find((pending) =>
    pending.historyKeys.includes(selectedCadAuthoringKey),
  );
  const selectedCadSemanticReceipt = selectedCadSemanticPending
    ? cadSemanticSession.receipts.find((receipt) => {
        const first = selectedCadSemanticPending.drafts[0];
        return (
          first !== undefined &&
          receipt.sourceRevision === selectedCadSemanticPending.sourceRevision &&
          receipt.source.catalogCanonicalSha256 === first.sourceCatalogCanonicalSha256 &&
          receipt.source.sizeSelectionCanonicalSha256 === first.sourceSizeSelectionCanonicalSha256
        );
      }) ?? null
    : null;
  const upgradeSelectedCadSemanticDrafts = () => {
    if (!selectedCadSemanticPending || frozen) return;
    const liveRows = (getValues('operations') ?? []) as OperationFormValue[];
    const plan = planPatternImportDxfPhaseECadSemanticOperationUpgradeV1({
      pending: selectedCadSemanticPending,
      receipt: selectedCadSemanticReceipt,
      liveRows,
      workCatalog,
    });
    if (!plan.ok) {
      setCadSemanticUpgradeFeedback(`${plan.blocker.detail} [${plan.blocker.code}]`);
      return;
    }
    if (plan.status === 'already-verified') {
      setCadSemanticUpgradeFeedback('Verified re-import semantics are already applied.');
      return;
    }
    clearFormHistory();
    for (const update of plan.updates) {
      setValue(`operations.${update.index}.operationType`, update.operationType, {
        shouldDirty: true,
      });
      setValue(`operations.${update.index}.work`, update.work, { shouldDirty: true });
      setValue(`operations.${update.index}.note`, update.note, { shouldDirty: true });
    }
    setCadSemanticUpgradeFeedback(
      `${plan.updates.length} CAD draft${plan.updates.length === 1 ? '' : 's'} verified in place. Save the tech card normally.`,
    );
  };

  // Contextual Press/Iron gestures append one ordinary editable draft through this sole field-array
  // owner. Exact piece authority is prepared by the active 2D scope; this boundary only admits the
  // detached candidate, resolves its work through the current catalog and performs one local append.
  const pressAuthoringHandoff: PatternImportDxfPhaseECadTablePressAuthoringOwnerV1 = frozen
    ? {
        status: 'unavailable',
        blocker: {
          code: 'press-authoring-owner-frozen',
          detail: FROZEN_REFUSAL,
        },
      }
    : {
        status: 'available',
        ingest: (candidate, { focusDraft } = { focusDraft: true }) => {
          if (!techCardId || candidate.techCardId !== techCardId)
            return {
              ok: false,
              inserted: 0,
              historyKey: null,
              blocker: {
                code: 'press-exact-selection-unavailable',
                detail: 'The selected Press pieces do not belong to the current tech card.',
              },
            };
          const liveOperations = (getValues('operations') ?? []) as OperationFormValue[];
          const identity = newOperationRow().historyKey;
          const preparedPress = preparePatternImportDxfPhaseECadTablePressDraftRowV1({
            candidate,
            historyKey: identity,
            existingHistoryKeys: liveOperations.map(({ historyKey }) => historyKey ?? ''),
            workCatalog,
          });
          if (!preparedPress.ok)
            return {
              ok: false,
              inserted: 0,
              historyKey: null,
              blocker: preparedPress.blocker,
            };
          clearFormHistory();
          append(
            newOperationRow({
              ...preparedPress.row,
              inputKeys: [...preparedPress.row.inputKeys],
            }),
          );
          if (focusDraft) setSelected(liveOperations.length);
          return {
            ok: true,
            inserted: 1,
            historyKey: preparedPress.row.historyKey,
            blocker: null,
          };
        },
      };

  // A connection drawn on the 2D table enters the card through the same, sole field-array owner.
  // The workbench only supplies exact detached evidence. This boundary re-reads the live rows,
  // rebuilds the append identity plan and rejects stale/duplicate evidence before one append.
  // It deliberately does not save or mint a persisted operation identity: the ordinary card save
  // remains the only network writer, and the current backend returns only a positional number.
  const zeroConnectAuthoringHandoff: PatternImportDxfPhaseEZeroConnectAuthoringHandoffOwnerV1 =
    frozen
      ? {
          status: 'unavailable',
          blocker: {
            code: 'zero-connect-authoring-owner-frozen',
            detail: FROZEN_REFUSAL,
          },
        }
      : {
          status: 'available',
          ingest: (request) => {
            if (
              request.schemaVersion !== PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_AUTHORING_HANDOFF_V1
            )
              return {
                ok: false,
                inserted: 0,
                historyKey: null,
                sessionRevision: null,
                blocker: {
                  code: 'zero-connect-authoring-write-refused',
                  detail: 'The 2D table connection uses an unsupported handoff schema.',
                },
              };
            const liveOperations = (getValues('operations') ?? []) as OperationFormValue[];
            if (
              zeroConnectExistingOperationPendingRef.current ||
              zeroConnectExistingLinkedN1PendingRef.current ||
              blocksPatternImportDxfPhaseEZeroConnectNextConnectionV1(
                zeroConnectPendingHandoff,
                liveOperations,
              )
            )
              return {
                ok: false,
                inserted: 0,
                historyKey: null,
                sessionRevision: request.session.revision,
                blocker: {
                  code: 'zero-connect-authoring-write-refused',
                  detail:
                    'Finish or remove the pending CAD connection before starting another one.',
                },
              };
            const selectedExistingOperation =
              selectedIndex >= 0 ? liveOperations[selectedIndex] : undefined;
            const candidateInputKeys = request.candidate.connection.sides.map(({ pieceLineKey }) =>
              pieceLineKey.trim(),
            );
            const targetsExistingEmptyOperation = Boolean(
              selectedExistingOperation &&
                Number.isSafeInteger(selectedExistingOperation.operationNumber) &&
                (selectedExistingOperation.operationNumber ?? 0) > 0 &&
                (selectedExistingOperation.seamKeys ?? []).length === 0 &&
                (selectedExistingOperation.inputKeys ?? []).length === candidateInputKeys.length &&
                (selectedExistingOperation.inputKeys ?? []).every(
                  (key, index) => key.trim() === candidateInputKeys[index],
                ),
            );
            const targetsExistingLinkedN1Operation = Boolean(
              selectedExistingOperation &&
                Number.isSafeInteger(selectedExistingOperation.operationNumber) &&
                (selectedExistingOperation.operationNumber ?? 0) > 0 &&
                (selectedExistingOperation.seamKeys ?? []).length >= 1 &&
                (selectedExistingOperation.inputKeys ?? []).length === candidateInputKeys.length &&
                (selectedExistingOperation.inputKeys ?? []).every(
                  (key, index) => key.trim() === candidateInputKeys[index],
                ),
            );
            if (targetsExistingLinkedN1Operation) {
              const captured = capturePatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1({
                request,
                techCardId,
                selectedIndex,
                liveOperations,
                savedCard,
                currentRows: [
                  ...rowsOf(useSeamsStore.getState()),
                  ...posesOf(useSeamsStore.getState()),
                ],
                seamWriterCardId: stepSeams?.cardId,
                seamWriterLockVersion: useSeamsStore.getState().serverVersion,
              });
              if (!captured.ok)
                return {
                  ok: false,
                  inserted: 0,
                  historyKey: null,
                  sessionRevision: request.session.revision,
                  blocker: {
                    code: 'zero-connect-authoring-write-refused',
                    detail: captured.blocker.detail,
                  },
                };
              const metadataResumeDirection = stepSeams
                ? resolvePatternImportDxfPhaseELinkedN1MetadataResumeDirectionV1(
                    captured.pending,
                    savedCard,
                    { nameOf: stepSeams.nameOf, grainDeg: stepSeams.geometry.grainDeg },
                  )
                : null;
              const pending = metadataResumeDirection
                ? Object.freeze({ ...captured.pending, metadataResumeDirection })
                : captured.pending;
              zeroConnectExistingLinkedN1PendingRef.current = pending;
              setZeroConnectExistingLinkedN1Pending(pending);
              setSelected(captured.operationIndex);
              return {
                ok: true,
                inserted: 0,
                historyKey: captured.pending.target.historyKey,
                sessionRevision: request.session.revision,
                blocker: null,
              };
            }
            if (targetsExistingEmptyOperation) {
              const captured = capturePatternImportDxfPhaseEZeroConnectExistingOperationPendingV1({
                request,
                techCardId,
                selectedIndex,
                liveOperations,
                savedCard,
                seamWriterCardId: stepSeams?.cardId,
                seamWriterLockVersion: useSeamsStore.getState().serverVersion,
              });
              if (!captured.ok)
                return {
                  ok: false,
                  inserted: 0,
                  historyKey: null,
                  sessionRevision: request.session.revision,
                  blocker: {
                    code: 'zero-connect-authoring-write-refused',
                    detail: captured.blocker.detail,
                  },
                };
              zeroConnectExistingOperationPendingRef.current = captured.pending;
              setZeroConnectExistingOperationPending(captured.pending);
              setSelected(captured.operationIndex);
              return {
                ok: true,
                inserted: 0,
                historyKey: captured.pending.historyKey,
                sessionRevision: request.session.revision,
                blocker: null,
              };
            }
            const identity = buildPatternImportDxfPhaseECadTableZeroConnectIdentityPlanV1(
              [request.session],
              liveOperations.length,
            );
            if (!identity.ok)
              return {
                ok: false,
                inserted: 0,
                historyKey: null,
                sessionRevision: request.session.revision,
                blocker: {
                  code: 'zero-connect-authoring-write-refused',
                  detail:
                    identity.blockers[0]?.detail ??
                    'The current Assembly Order cannot admit this connection draft.',
                },
              };
            const prepared = preparePatternImportDxfPhaseEZeroConnectCardOperationRowV1({
              candidate: request.candidate,
              session: request.session,
              identityPlan: identity.plan,
              existingHistoryKeys: liveOperations.map(({ historyKey }) => historyKey ?? ''),
            });
            if (!prepared.ok)
              return {
                ok: false,
                inserted: 0,
                historyKey: null,
                sessionRevision: prepared.sessionRevision,
                blocker: prepared.blocker,
              };
            const row = prepared.row;
            const pending = createPatternImportDxfPhaseEZeroConnectPendingHandoffV1({
              historyKey: row.historyKey,
              request,
            });
            if (!pending)
              return {
                ok: false,
                inserted: 0,
                historyKey: null,
                sessionRevision: prepared.sessionRevision,
                blocker: {
                  code: 'zero-connect-authoring-write-refused',
                  detail: 'The exact zero-connect gesture evidence could not be retained.',
                },
              };
            clearFormHistory();
            append(
              newOperationRow({
                ...row,
                inputKeys: [...row.inputKeys],
              }),
            );
            setSelected(liveOperations.length);
            zeroConnectPendingHandoffRef.current = pending;
            zeroConnectPostSaveLifecycleRef.current?.bindCurrent(pending);
            setZeroConnectPendingHandoff(pending);
            return {
              ok: true,
              inserted: 1,
              historyKey: row.historyKey,
              sessionRevision: prepared.sessionRevision,
              blocker: null,
            };
          },
        };

  const zeroConnectExistingOperationOwner: PatternImportDxfPhaseEZeroConnectExistingOperationOwnerV1 =
    frozen
      ? {
          status: 'unavailable',
          blocker: {
            code: 'existing-operation-writer-stale',
            detail: FROZEN_REFUSAL,
          },
        }
      : !stepSeams
        ? {
            status: 'unavailable',
            blocker: {
              code: 'existing-operation-writer-stale',
              detail: 'The existing saved-card seam writer is not mounted.',
            },
          }
        : {
            status: 'available',
            cancel: clearZeroConnectExistingOperationPending,
            link: async (pending, direction) => {
              const refuse = (
                blocker: PatternImportDxfPhaseEZeroConnectExistingOperationAttachBlockerV1,
              ) => zeroConnectExistingOperationRefused(blocker, pending);
              const refuseBeforeWrite = (
                blocker: PatternImportDxfPhaseEZeroConnectExistingOperationAttachBlockerV1,
              ) => {
                clearZeroConnectExistingOperationPending(pending);
                return zeroConnectExistingOperationRefused(blocker, pending);
              };
              if (zeroConnectExistingOperationPendingRef.current !== pending)
                return refuse({
                  code: 'existing-operation-selection-mismatch',
                  detail: 'A newer exact connection replaced this operation attach request.',
                });
              const revalidate = () =>
                revalidatePatternImportDxfPhaseEZeroConnectExistingOperationPendingV1(pending, {
                  techCardId,
                  selectedIndex: seenRows.current.open,
                  liveOperations: (getValues('operations') ?? []) as OperationFormValue[],
                  savedCard,
                  seamWriterCardId: stepSeams.cardId,
                  seamWriterLockVersion: useSeamsStore.getState().serverVersion,
                });
              const prepared = preparePatternImportDxfPhaseEZeroConnectStoredSeamV1({
                candidate: pending.request.candidate,
                catalog: pending.request.catalog,
                projection: pending.request.projection,
                direction,
                nameOf: stepSeams.nameOf,
                grainDeg: null,
              });
              if (!prepared.ok)
                return refuseBeforeWrite({
                  code: 'existing-operation-request-invalid',
                  detail: prepared.blocker.detail,
                });
              const retainedWrite =
                readPatternImportDxfPhaseEZeroConnectExistingOperationAttachOnceV1<StrictSeamAcceptResult>(
                  pending,
                  direction,
                );
              if (retainedWrite === null)
                return refuse({
                  code: 'existing-operation-request-invalid',
                  detail: 'The seam direction cannot change after the atomic link write started.',
                });
              let atomicWrite = retainedWrite;
              if (atomicWrite === undefined) {
                const current = revalidate();
                if (!current.ok) return refuseBeforeWrite(current.blocker);
                const refreshed = await refreshPatternImportDxfPhaseEZeroConnectSeamLinkAuthorityV1(
                  {
                    schemaVersion: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_POST_SAVE_OWNER_V1,
                    candidate: pending.request.candidate,
                    catalog: pending.request.catalog,
                    projection: pending.request.projection,
                    authoringAuthority: pending.request.authoringAuthority,
                    authoringAuthorityRefresh: pending.request.authoringAuthorityRefresh,
                    direction,
                  },
                  new AbortController().signal,
                  'current',
                );
                if (!refreshed.ok)
                  return refuseBeforeWrite({
                    code: 'existing-operation-writer-stale',
                    detail: refreshed.blocker.detail,
                  });
                const beforeWrite = revalidate();
                if (!beforeWrite.ok) return refuseBeforeWrite(beforeWrite.blocker);
                atomicWrite =
                  executePatternImportDxfPhaseEZeroConnectExistingOperationAttachOnceV1(
                    pending,
                    direction,
                    () =>
                      stepSeams.writes.acceptSeamStrict(
                        prepared.storedSeam,
                        { historyKey: pending.historyKey },
                        {
                          expectedLockVersion: pending.capturedCardLockVersion,
                          validate: () => {
                            if (
                              zeroConnectExistingOperationPendingRef.current !== pending ||
                              frozenRef.current
                            )
                              return { ok: false as const, why: 'The exact connection changed.' };
                            const late = revalidate();
                            return late.ok
                              ? { ok: true as const }
                              : { ok: false as const, why: late.blocker.detail };
                          },
                        },
                      ),
                  ) ?? undefined;
              }
              if (!atomicWrite)
                return refuse({
                  code: 'existing-operation-request-invalid',
                  detail: 'The atomic link write could not retain this exact gesture.',
                });
              const accepted = await atomicWrite;
              if (!accepted.ok && accepted.outcome === 'not-attempted')
                return refuseBeforeWrite({
                  code: 'existing-operation-writer-stale',
                  detail: accepted.blocker.detail,
                });
              let fresh;
              try {
                fresh = await adminService.GetTechCard({
                  id: pending.techCardId,
                  vatCountryCode: undefined,
                  clothFormSizeId: undefined,
                  clothFormModelId: undefined,
                });
              } catch (error) {
                return refuse({
                  code: 'existing-operation-readback-mismatch',
                  detail:
                    error instanceof Error
                      ? error.message
                      : 'The atomic seam link could not be read back.',
                });
              }
              const readback = verifyPatternImportDxfPhaseEZeroConnectExistingOperationReadbackV1({
                pending,
                accepted: accepted.ok
                  ? { ok: true, key: accepted.seamKey }
                  : { ok: false, why: accepted.blocker.detail },
                expectedSeam: prepared.storedSeam,
                freshCard: fresh.techCard,
              });
              if (!readback.ok) return refuse(readback.blocker);
              if (zeroConnectExistingOperationPendingRef.current !== pending)
                return refuse({
                  code: 'existing-operation-selection-mismatch',
                  detail: 'The selected operation changed while reading back the atomic link.',
                });
              const liveOperations = (getValues('operations') ?? []) as OperationFormValue[];
              const matches = liveOperations.flatMap((operation, operationIndex) =>
                operation.historyKey === pending.historyKey &&
                operation.operationNumber === pending.operationNumber
                  ? [{ operation, operationIndex }]
                  : [],
              );
              if (
                matches.length !== 1 ||
                (matches[0]!.operation.seamKeys ?? []).length !== 0 ||
                !pending.orderedInputKeys.every(
                  (key, index) => matches[0]!.operation.inputKeys?.[index] === key,
                )
              )
                return refuse({
                  code: 'existing-operation-selection-mismatch',
                  detail:
                    'The live Assembly Order row changed before adopting the atomic seam link.',
                });
              clearFormHistory();
              setValue(`operations.${matches[0]!.operationIndex}.seamKeys`, [readback.seamKey], {
                shouldDirty: true,
              });
              zeroConnectExistingOperationPendingRef.current = null;
              setZeroConnectExistingOperationPending(null);
              return Object.freeze({
                ok: true as const,
                status: 'atomic-seam-and-operation-link-confirmed' as const,
                historyKey: pending.historyKey,
                operationNumber: pending.operationNumber,
                seamKey: readback.seamKey,
                blocker: null,
                claims: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_EXISTING_OPERATION_ATTACH_CLAIMS_V1,
              });
            },
          };

  const zeroConnectExistingLinkedN1Owner: PatternImportDxfPhaseEZeroConnectExistingLinkedN1OwnerV1 =
    frozen
      ? {
          status: 'unavailable',
          blocker: {
            code: 'existing-linked-n1-writer-stale',
            detail: FROZEN_REFUSAL,
          },
        }
      : !stepSeams
        ? {
            status: 'unavailable',
            blocker: {
              code: 'existing-linked-n1-writer-stale',
              detail: 'The existing saved-card seam writer is not mounted.',
            },
          }
        : {
            status: 'available',
            cancel: clearZeroConnectExistingLinkedN1Pending,
            rebind: async (pending, direction, profile, mode) => {
              const resumeMetadata = mode === 'resume-metadata';
              const refuse = (
                blocker: PatternImportDxfPhaseEZeroConnectExistingLinkedN1BlockerV1,
              ) => zeroConnectExistingLinkedN1Refused(blocker, pending);
              const refuseBeforeWrite = (
                blocker: PatternImportDxfPhaseEZeroConnectExistingLinkedN1BlockerV1,
              ) => {
                if (clearZeroConnectExistingLinkedN1Pending(pending))
                  refuseGesture(
                    'CONNECTION',
                    'Exact connection could not be saved',
                    blocker.detail,
                  );
                return refuse(blocker);
              };
              if (zeroConnectExistingLinkedN1PendingRef.current !== pending)
                return refuse({
                  code: 'existing-linked-n1-selection-mismatch',
                  detail: 'A newer exact connection replaced this seam update request.',
                });
              if (
                resumeMetadata &&
                (!profile ||
                  pending.metadataResumeDirection !== direction ||
                  !readPatternImportDxfPhaseEZeroConnectCurrentSavedReplayV1(
                    pending.request.authoringAuthority,
                  ))
              )
                return refuseBeforeWrite({
                  code: 'existing-linked-n1-finalize-blocked',
                  detail: 'Select the exact saved seam and a current diagnostic preview material.',
                });
              if (!resumeMetadata && pending.metadataResumeDirection)
                return refuse({
                  code: 'existing-linked-n1-request-invalid',
                  detail: 'Use Save pattern metadata for this already saved exact seam.',
                });
              if (profile && !exactNApplicationOwner)
                return refuseBeforeWrite({
                  code: 'existing-linked-n1-finalize-blocked',
                  detail: 'The saved pattern metadata writer is unavailable.',
                });
              const revalidate = (committedSeamKey?: string) => {
                const seamState = useSeamsStore.getState();
                return revalidatePatternImportDxfPhaseEZeroConnectExistingLinkedN1PendingV1(
                  pending,
                  {
                    techCardId,
                    selectedIndex: seenRows.current.open,
                    liveOperations: (getValues('operations') ?? []) as OperationFormValue[],
                    savedCard,
                    currentRows: [...rowsOf(seamState, committedSeamKey), ...posesOf(seamState)],
                    seamWriterCardId: stepSeams.cardId,
                    seamWriterLockVersion: seamState.serverVersion,
                  },
                );
              };
              const prepared = preparePatternImportDxfPhaseEZeroConnectExistingLinkedN1RebindV1(
                pending,
                direction,
                {
                  nameOf: stepSeams.nameOf,
                  grainDeg: stepSeams.geometry.grainDeg,
                },
              );
              if (!prepared.ok)
                return refuseBeforeWrite({
                  code: prepared.blocker.code,
                  detail: prepared.blocker.detail,
                });
              let atomicWrite = resumeMetadata
                ? undefined
                : readPatternImportDxfPhaseEZeroConnectExistingLinkedN1WriteOnceV1(
                    pending,
                    direction,
                  );
              let metadataResumeAuthority: typeof pending.request.authoringAuthority | undefined;
              if (atomicWrite === null)
                return refuse({
                  code: 'existing-linked-n1-request-invalid',
                  detail: 'The seam direction cannot change after the exact update started.',
                });
              if (atomicWrite === undefined) {
                const current = revalidate();
                if (!current.ok) return refuseBeforeWrite(current.blocker);
                const refreshed = await refreshPatternImportDxfPhaseEZeroConnectSeamLinkAuthorityV1(
                  {
                    schemaVersion: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_POST_SAVE_OWNER_V1,
                    candidate: pending.request.candidate,
                    catalog: pending.request.catalog,
                    projection: pending.request.projection,
                    authoringAuthority: pending.request.authoringAuthority,
                    authoringAuthorityRefresh: pending.request.authoringAuthorityRefresh,
                    direction,
                  },
                  new AbortController().signal,
                  'current',
                );
                if (!refreshed.ok)
                  return refuseBeforeWrite({
                    code: 'existing-linked-n1-writer-stale',
                    detail: refreshed.blocker.detail,
                  });
                if (zeroConnectExistingLinkedN1PendingRef.current !== pending || frozenRef.current)
                  return refuseBeforeWrite({
                    code: 'existing-linked-n1-selection-mismatch',
                    detail: 'The exact connection changed before it could be saved.',
                  });
                const beforeWrite = revalidate();
                if (!beforeWrite.ok) return refuseBeforeWrite(beforeWrite.blocker);
                if (resumeMetadata) {
                  if (
                    refreshed.authority.row.cardLockVersion !==
                      pending.target.capturedCardLockVersion ||
                    !readPatternImportDxfPhaseEZeroConnectCurrentSavedReplayV1(refreshed.authority)
                  )
                    return refuseBeforeWrite({
                      code: 'existing-linked-n1-writer-stale',
                      detail: 'The current saved DXF could not be reopened for metadata.',
                    });
                  metadataResumeAuthority = refreshed.authority;
                } else
                  atomicWrite =
                    executePatternImportDxfPhaseEZeroConnectExistingLinkedN1WriteOnceV1(
                      pending,
                      direction,
                      () =>
                        stepSeams.writes.acceptSeamStrict(
                          prepared.receipt.storedSeam,
                          { historyKey: pending.target.historyKey },
                          {
                            expectedLockVersion: pending.target.capturedCardLockVersion,
                            expectedExistingSeamKey: pending.target.seamKey,
                            validate: () => {
                              if (
                                zeroConnectExistingLinkedN1PendingRef.current !== pending ||
                                frozenRef.current
                              )
                                return { ok: false as const, why: 'The exact connection changed.' };
                              const late = revalidate(pending.target.seamKey);
                              return late.ok
                                ? { ok: true as const }
                                : { ok: false as const, why: late.blocker.detail };
                            },
                          },
                        ),
                    ) ?? undefined;
              }
              if (!resumeMetadata && !atomicWrite)
                return refuse({
                  code: 'existing-linked-n1-request-invalid',
                  detail: 'The exact seam update could not retain this gesture.',
                });
              const accepted = await atomicWrite?.catch(
                (error): StrictSeamAcceptResult => ({
                  ok: false,
                  rows: [],
                  seamKeys: [],
                  outcome: 'unknown',
                  blocker: {
                    code: 'write-failed',
                    detail:
                      error instanceof Error ? error.message : 'The seam write was interrupted.',
                  },
                }),
              );
              if (accepted && !accepted.ok && accepted.outcome === 'not-attempted')
                return refuse({
                  code: 'existing-linked-n1-writer-stale',
                  detail: accepted.blocker.detail,
                });
              let fresh;
              try {
                fresh = await adminService.GetTechCard({
                  id: pending.target.techCardId,
                  vatCountryCode: undefined,
                  clothFormSizeId: undefined,
                  clothFormModelId: undefined,
                });
              } catch (error) {
                return refuse({
                  code: 'existing-linked-n1-readback-mismatch',
                  detail:
                    error instanceof Error
                      ? error.message
                      : 'The exact saved seam could not be read back.',
                });
              }
              const readbackInput = {
                pending,
                expectedSeam: prepared.receipt.storedSeam,
                freshCard: fresh.techCard,
              };
              const readback = verifyPatternImportDxfPhaseEZeroConnectExistingLinkedN1ReadbackV1(
                resumeMetadata
                  ? { ...readbackInput, mode: 'resume-metadata' }
                  : { ...readbackInput, accepted: accepted! },
              );
              if (!readback.ok) return refuse(readback.blocker);
              if (zeroConnectExistingLinkedN1PendingRef.current !== pending)
                return refuse({
                  code: 'existing-linked-n1-selection-mismatch',
                  detail: 'The selected operation changed while reading back the exact seam.',
                });
              if (profile && exactNApplicationOwner && fresh.techCard) {
                const failFinalization = (detail: string) =>
                  Object.freeze({
                    ...refuse({ code: 'existing-linked-n1-finalize-blocked', detail }),
                    seamWriteConfirmed: true as const,
                  });
                if (zeroConnectExistingLinkedN1FinalizeRef.current)
                  return failFinalization('Pattern metadata is already saving.');
                const controller = new AbortController();
                zeroConnectExistingLinkedN1FinalizeRef.current = controller;
                try {
                  const { finalizePatternImportDxfPhaseEExistingLinkedN1V1 } = await import(
                    './pattern-import/phase-e-workbench-v2/cad-table-existing-linked-n1-finalize-v1'
                  );
                  const snapshot = createPatternImportDxfPhaseESavedAssemblySnapshotProductionRpcV1(
                    readback.operationNumber,
                  );
                  const durable = createPatternImportDxfPhaseEZeroConnectProductionDurableBridgeV1(
                    readback.operationNumber,
                    exactNApplicationOwner,
                    snapshot.authorityAdapter,
                  );
                  const finalized = await finalizePatternImportDxfPhaseEExistingLinkedN1V1({
                    pending,
                    profile,
                    direction,
                    readback,
                    freshCard: fresh.techCard,
                    metadataResumeAuthority,
                    isCurrent: () =>
                      !frozenRef.current &&
                      zeroConnectExistingLinkedN1PendingRef.current === pending &&
                      (!resumeMetadata || revalidate().ok),
                    signal: controller.signal,
                    persist: durable.persist,
                  });
                  if (!finalized.ok)
                    return failFinalization(
                      `${finalized.blocker.detail} [${finalized.blocker.code}]`,
                    );
                } catch (error) {
                  return failFinalization(
                    error instanceof Error ? error.message : 'Pattern metadata could not be saved.',
                  );
                } finally {
                  if (zeroConnectExistingLinkedN1FinalizeRef.current === controller)
                    zeroConnectExistingLinkedN1FinalizeRef.current = null;
                }
              }
              if (zeroConnectExistingLinkedN1PendingRef.current === pending) {
                zeroConnectExistingLinkedN1PendingRef.current = null;
                setZeroConnectExistingLinkedN1Pending(null);
                if (profile)
                  notify({
                    sev: 'ok',
                    subject: 'CONNECTION',
                    text: resumeMetadata ? 'Pattern metadata saved' : 'Exact connection saved',
                  });
              }
              return Object.freeze({
                ok: true as const,
                status: 'existing-linked-n1-rebound-exact' as const,
                durablePatternMetadata: !!profile,
                historyKey: pending.target.historyKey,
                operationNumber: readback.operationNumber,
                seamKey: readback.seamKey,
                blocker: null,
                claims: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_EXISTING_LINKED_N1_REBIND_CLAIMS_V1,
              });
            },
          };

  // Phase two is deliberately a separate, user-triggered boundary. The operation must have come
  // back through the ordinary card save with its same client history key and a positive positional
  // number; then the existing seam writer persists one row and only its verified echoed key is
  // attached through this field-array owner. No save is triggered here and the two writes are not
  // presented as atomic.
  const zeroConnectPostSaveOwner: PatternImportDxfPhaseEZeroConnectPostSaveOwnerV1 = frozen
    ? {
        status: 'unavailable',
        blocker: {
          code: 'zero-connect-seam-link-owner-frozen',
          detail: FROZEN_REFUSAL,
        },
      }
    : !stepSeams
      ? {
          status: 'unavailable',
          blocker: {
            code: 'zero-connect-seam-link-owner-unavailable',
            detail: 'The existing seam and Assembly Order owners are not mounted.',
          },
        }
      : {
          status: 'available',
          link: async (request) => {
            if (
              request.schemaVersion !==
                PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_POST_SAVE_OWNER_V1 ||
              (request.direction !== 'same' && request.direction !== 'reversed')
            )
              return zeroConnectPostSaveRefused({
                code: 'zero-connect-seam-link-request-invalid',
                detail: 'Choose an explicit same or reversed seam direction for this connection.',
              });
            const pending = zeroConnectPendingHandoffRef.current;
            if (
              !pending ||
              pending.status !== 'in-memory-awaiting-save-direction-and-seam-link' ||
              pending.candidate !== request.candidate ||
              pending.catalog !== request.catalog ||
              pending.projection !== request.projection ||
              pending.authoringAuthority !== request.authoringAuthority ||
              pending.authoringAuthorityRefresh !== request.authoringAuthorityRefresh
            )
              return zeroConnectPostSaveRefused({
                code: 'zero-connect-seam-link-request-invalid',
                detail: 'The pending exact connection changed before seam linking began.',
              });
            const zeroConnectPostSaveLifecycle = zeroConnectPostSaveLifecycleRef.current;
            if (!zeroConnectPostSaveLifecycle)
              return zeroConnectPostSaveRefused({
                code: 'zero-connect-seam-link-owner-superseded',
                detail: 'The exact seam-link lifecycle is not mounted.',
              });
            const lifecycleTicket = zeroConnectPostSaveLifecycle.begin(pending);
            if (!lifecycleTicket)
              return zeroConnectPostSaveRefused({
                code: 'zero-connect-seam-link-owner-superseded',
                detail: 'A newer exact seam-link attempt superseded this request.',
              });
            try {
              const currentSavedOperation = () => {
                if (frozenRef.current) return null;
                const operations = (getValues('operations') ?? []) as OperationFormValue[];
                const saved = resolvePatternImportDxfPhaseEZeroConnectCurrentPostSaveAttemptV1({
                  lifecycle: zeroConnectPostSaveLifecycle,
                  ticket: lifecycleTicket,
                  pending,
                  currentPending: zeroConnectPendingHandoffRef.current,
                  operations,
                });
                if (!saved.ok || saved.operationIndex !== seenRows.current.open) return null;
                return Object.freeze({ saved, operations });
              };
              const initial = currentSavedOperation();
              if (!initial)
                return zeroConnectPostSaveRefused({
                  code: 'zero-connect-seam-link-operation-changed',
                  detail:
                    'The current saved operation or its exact ordered inputs changed before seam linking.',
                });
              const { saved } = initial;
              const cardId = stepSeams.cardId;
              if (!cardId || cardId !== request.catalog.techCardId)
                return zeroConnectPostSaveRefused(
                  {
                    code: 'zero-connect-seam-link-geometry-unavailable',
                    detail: 'The current saved-card seam writer is unavailable for linking.',
                  },
                  {
                    historyKey: saved.savedOperation.historyKey,
                    operationNumber: saved.savedOperation.operationNumber,
                  },
                );
              const initialSeamKeys = [
                ...(initial.operations[saved.operationIndex].seamKeys ?? []),
              ];
              const sameSeamKeys = (keys: readonly string[]) =>
                keys.length === initialSeamKeys.length &&
                keys.every((key, index) => key === initialSeamKeys[index]);
              const currentCapturedOperation = () => {
                const current = currentSavedOperation();
                if (
                  !current ||
                  useSeamsStore.getState().cardId !== cardId ||
                  current.saved.savedOperation.operationNumber !==
                    saved.savedOperation.operationNumber ||
                  !sameSeamKeys(current.operations[current.saved.operationIndex].seamKeys ?? [])
                )
                  return null;
                return current;
              };
              const prepared = preparePatternImportDxfPhaseEZeroConnectPostSaveSeamLinkV1({
                savedOperation: saved.savedOperation,
                candidate: request.candidate,
                catalog: request.catalog,
                projection: request.projection,
                direction: request.direction,
                nameOf: stepSeams.nameOf,
                grainDeg: null,
              });
              if (!prepared.ok)
                return zeroConnectPostSaveRefused(prepared.blocker, {
                  historyKey: saved.savedOperation.historyKey,
                  operationNumber: saved.savedOperation.operationNumber,
                });
              const refreshed = await refreshPatternImportDxfPhaseEZeroConnectSeamLinkAuthorityV1(
                request,
                lifecycleTicket.signal,
              );
              if (!refreshed.ok)
                return zeroConnectPostSaveRefused(refreshed.blocker, {
                  historyKey: saved.savedOperation.historyKey,
                  operationNumber: saved.savedOperation.operationNumber,
                });
              if (!currentCapturedOperation())
                return zeroConnectPostSaveRefused({
                  code: 'zero-connect-seam-link-owner-superseded',
                  detail: 'The exact seam-link attempt changed during authority refresh.',
                });
              const expectedLockVersion = refreshed.authority.row.cardLockVersion;
              let completed;
              try {
                if (!currentCapturedOperation())
                  return zeroConnectPostSaveRefused({
                    code: 'zero-connect-seam-link-owner-superseded',
                    detail: 'The exact seam-link attempt changed before the seam write.',
                  });
                completed = await executePatternImportDxfPhaseEZeroConnectStrictSeamWriteOnceV1(
                  pending,
                  prepared.receipt,
                  async (rows) => {
                    const notAttempted = (detail: string): StrictSeamUpsertResult => ({
                      ok: false,
                      rows: [],
                      seamKeys: [],
                      outcome: 'not-attempted',
                      blocker: { code: 'write-failed', detail },
                    });
                    let beforeWrite;
                    try {
                      beforeWrite = await adminService.GetTechCard({
                        id: cardId,
                        vatCountryCode: undefined,
                        clothFormSizeId: undefined,
                        clothFormModelId: undefined,
                      });
                    } catch {
                      return notAttempted('The exact saved operation could not be read.');
                    }
                    if (
                      beforeWrite.techCard?.id !== cardId ||
                      beforeWrite.techCard.lockVersion !== expectedLockVersion
                    )
                      return notAttempted(
                        'The saved card changed after the exact DXF authority was refreshed.',
                      );

                    const savedOperations = (
                      beforeWrite.techCard.techCard?.operations ?? []
                    ).filter(
                      ({ operationNumber }) =>
                        operationNumber === saved.savedOperation.operationNumber,
                    );
                    const [sideA, sideB] = pending.candidate.connection.sides;
                    if (
                      !currentCapturedOperation() ||
                      savedOperations.length !== 1 ||
                      !matchesPatternImportDxfPhaseEZeroConnectFreshSavedOperationInputsV1(
                        savedOperations[0].inputKeys,
                        [sideA.pieceLineKey, sideB.pieceLineKey],
                      ) ||
                      !sameSeamKeys(savedOperations[0].seamKeys ?? [])
                    )
                      return notAttempted(
                        'The exact operation or its links differ from the current saved card.',
                      );

                    return stepSeams.writes.upsertWithReceipt([...rows], undefined, {
                      expectedLockVersion,
                      validate: () =>
                        currentCapturedOperation()
                          ? { ok: true as const }
                          : {
                              ok: false as const,
                              why: 'The selected exact operation changed before the seam write.',
                            },
                    });
                  },
                );
              } catch (error) {
                return zeroConnectPostSaveRefused({
                  code: 'strict-seam-write-refused',
                  detail:
                    error instanceof Error
                      ? error.message
                      : 'The existing strict seam writer refused the exact seam.',
                });
              }
              if (!currentCapturedOperation())
                return zeroConnectPostSaveRefused({
                  code: 'zero-connect-seam-link-owner-superseded',
                  detail: 'The exact seam-link attempt changed during the seam write.',
                });
              if (!completed.ok)
                return zeroConnectPostSaveRefused(completed.blocker, {
                  historyKey: saved.savedOperation.historyKey,
                  operationNumber: saved.savedOperation.operationNumber,
                });
              const finalReceipt = completed.receipt;
              const advancedPending = markPatternImportDxfPhaseEZeroConnectPendingSeamAttachedV1(
                pending,
                finalReceipt,
                finalReceipt.seamWriteLockVersion,
                refreshed.authority,
              );
              if (!advancedPending)
                return zeroConnectPostSaveRefused(
                  {
                    code: 'zero-connect-seam-link-operation-changed',
                    detail:
                      'The exact connection changed after the seam write; it was not attached.',
                  },
                  {
                    historyKey: saved.savedOperation.historyKey,
                    operationNumber: saved.savedOperation.operationNumber,
                    seamKey: finalReceipt.finalSeamKey,
                  },
                );
              const fresh = await adminService.GetTechCard({
                id: cardId,
                vatCountryCode: undefined,
                clothFormSizeId: undefined,
                clothFormModelId: undefined,
              });
              if (!currentCapturedOperation())
                return zeroConnectPostSaveRefused({
                  code: 'zero-connect-seam-link-owner-superseded',
                  detail: 'The exact seam-link attempt changed while reading back the saved card.',
                });
              const lockVersion = fresh.techCard?.lockVersion;
              if (
                fresh.techCard?.id !== cardId ||
                !Number.isSafeInteger(lockVersion) ||
                (lockVersion ?? -1) < 0
              )
                throw new TypeError(
                  'The fresh saved card identity or exact seam-write lock version is unavailable.',
                );
              const freshBinding =
                resolvePatternImportDxfPhaseEZeroConnectFreshSavedOperationBindingV1({
                  pending: advancedPending,
                  currentCardLockVersion: lockVersion,
                  operations: fresh.techCard.techCard?.operations ?? [],
                });
              if (!freshBinding.ok)
                return zeroConnectPostSaveRefused(
                  {
                    code:
                      freshBinding.blocker.code === 'fresh-saved-card-lock-mismatch'
                        ? 'zero-connect-seam-link-card-lock-unavailable'
                        : 'zero-connect-seam-link-operation-changed',
                    detail: freshBinding.blocker.detail,
                  },
                  {
                    historyKey: saved.savedOperation.historyKey,
                    operationNumber: saved.savedOperation.operationNumber,
                    seamKey: finalReceipt.finalSeamKey,
                  },
                );
              const current = currentCapturedOperation();
              if (!current)
                return zeroConnectPostSaveRefused({
                  code: 'zero-connect-seam-link-owner-superseded',
                  detail: 'The exact seam-link attempt changed before operation attachment.',
                });
              const attach = planPatternImportDxfPhaseEZeroConnectOperationSeamAttachV1(
                current.operations,
                finalReceipt,
              );
              if (!attach.ok)
                return zeroConnectPostSaveRefused(attach.blocker, {
                  historyKey: saved.savedOperation.historyKey,
                  operationNumber: saved.savedOperation.operationNumber,
                  seamKey: finalReceipt.finalSeamKey,
                });
              if (!currentCapturedOperation())
                return zeroConnectPostSaveRefused({
                  code: 'zero-connect-seam-link-owner-superseded',
                  detail: 'The exact seam-link attempt changed before the form mutation.',
                });
              if (attach.changed) {
                clearFormHistory();
                setValue(`operations.${attach.operationIndex}.seamKeys`, [...attach.seamKeys], {
                  shouldDirty: true,
                });
              }
              zeroConnectPendingHandoffRef.current = advancedPending;
              zeroConnectPostSaveLifecycle.bindCurrent(advancedPending);
              setZeroConnectPendingHandoff(advancedPending);
              return Object.freeze({
                ok: true as const,
                status: 'final-echoed-seam-key-attached' as const,
                historyKey: saved.savedOperation.historyKey,
                operationNumber: saved.savedOperation.operationNumber,
                seamKey: finalReceipt.finalSeamKey,
                blocker: null,
                claims: PATTERN_IMPORT_DXF_PHASE_E_ZERO_CONNECT_POST_SAVE_OWNER_CLAIMS_V1,
              });
            } catch (error) {
              return zeroConnectPostSaveRefused({
                code: 'zero-connect-seam-link-card-lock-unavailable',
                detail:
                  error instanceof Error
                    ? error.message
                    : 'The current card lock could not be read after the seam write.',
              });
            } finally {
              zeroConnectPostSaveLifecycle.finish(lifecycleTicket);
            }
          },
        };

  const crossScopeOperation =
    selectedIndex >= 0
      ? ((getValues('operations') ?? [])[selectedIndex] as OperationFormValue | undefined) ?? null
      : null;
  const crossScopeInputKeys = (crossScopeOperation?.inputKeys ?? [])
    .map((key) => key.trim())
    .filter(Boolean);
  const crossScopeOperationBindingReady = Boolean(
    crossScopeOperation &&
      Number.isSafeInteger(crossScopeOperation.operationNumber) &&
      (crossScopeOperation.operationNumber ?? 0) > 0 &&
      /^[A-Za-z0-9][A-Za-z0-9._:/#-]{0,255}$/.test(crossScopeOperation.historyKey ?? '') &&
      crossScopeInputKeys.length === 2 &&
      new Set(crossScopeInputKeys).size === 2,
  );
  const crossScopeAuthoringHandoff: PatternImportDxfPhaseECadTableCrossScopeAuthoringHandoffOwnerV1 =
    frozen
      ? {
          status: 'unavailable',
          blocker: {
            code: 'cross-scope-authoring-owner-frozen',
            detail: FROZEN_REFUSAL,
          },
        }
      : !stepSeams
        ? {
            status: 'unavailable',
            blocker: {
              code: 'cross-scope-authoring-owner-unavailable',
              detail: 'The existing seam and Assembly Order owners are not mounted.',
            },
          }
        : !crossScopeOperationBindingReady
          ? {
              status: 'unavailable',
              blocker: {
                code: 'cross-scope-authoring-operation-mismatch',
                detail:
                  'Save one operation with stable history and exactly two distinct piece inputs before linking material scopes.',
              },
            }
          : {
              status: 'available',
              link: async (request) => {
                const operations = (getValues('operations') ?? []) as OperationFormValue[];
                const selectedOperation =
                  selectedIndex >= 0 ? operations[selectedIndex] ?? null : null;
                const toExactOperation = (operation: OperationFormValue) => ({
                  historyKey: operation.historyKey ?? '',
                  operationNumber: operation.operationNumber ?? 0,
                  inputKeys: operation.inputKeys ?? [],
                  seamKeys: operation.seamKeys ?? [],
                });
                const result =
                  await executePatternImportDxfPhaseECadTableCrossScopeAuthoringHandoffV1({
                    request,
                    techCardId: stepSeams.cardId ?? 0,
                    selectedOperation: selectedOperation
                      ? toExactOperation(selectedOperation)
                      : null,
                    geometry: [...stepSeams.geometry.pieces.values()].map(({ geom }) => geom),
                    geometrySizeToken: stepSeams.geometry.size,
                    nameOf: stepSeams.nameOf,
                    grainDeg: stepSeams.geometry.grainDeg,
                    strictUpsert: (rows) => stepSeams.writes.upsertWithReceipt([...rows]),
                    readOperations: () =>
                      ((getValues('operations') ?? []) as OperationFormValue[]).map(
                        toExactOperation,
                      ),
                  });
                if (result.ok) {
                  clearFormHistory();
                  setValue(`operations.${result.operationIndex}.seamKeys`, [...result.seamKeys], {
                    shouldDirty: true,
                  });
                }
                return result;
              },
            };

  // --- ЧЕРНОВИК КАРКАСА (0410): МЕТКА — ПОЛЕ СТРОКИ `draft`, А НЕ СОСТОЯНИЕ СЕССИИ -------------------
  //
  // Правда одна — `operations[i].draft`: его ставит `rowFromStep`, его везёт автосейв, его читает
  // перезагрузка, его видит вся команда. Здесь только ДЕТЕКТОР ПЕРВОГО КАСАНИЯ: у каждой строки-
  // черновика запоминается отпечаток ВСЕГО шага (`draftPrint`) в момент, когда метка впервые
  // увидена (запись каркаса, загрузка карточки); строка, чьи поля разошлись с ним, теряет метку
  // НАВСЕГДА (`draft = false`, грязное поле → автосейв), даже если потом вернуть как было.
  //
  // КЛЮЧ — id строки useFieldArray. Замер M0 (`yarn skeleton:ui`): автосейв после записи каркаса id НЕ
  // перечеканивает (массив той же длины пишется по листьям) — подозрение 03-P2 §6 не подтвердилось.
  // Но и перечеканка не страшна: строка с неизвестным id получает отпечаток заново, а метка живёт в
  // данных, не в этой карте.
  //
  // ЗАПИСЬ — НЕ КАСАНИЕ. Если отпечаток разошёлся, а строка совпадает с сохранённой базой формы на
  // том же месте, — это лёг автосейв (сервер мог канонизировать поле), и отпечаток берётся заново.
  //
  // МЕТКА ПЕРЕЗАЛИВА (0422) ЕДЕТ ТЕМ ЖЕ ДЕТЕКТОРОМ: правка шага с `review` снимает её
  // (`reviewAfterEdit`), кроме 'orphan' — тот живёт, пока шаг ссылается на призрак (деталь без
  // единого алиаса), и уходит только заменой призрака или удалением его из шага.
  const [draftIds, setDraftIds] = useState<ReadonlySet<string>>(() => new Set());
  const draftRef = useRef(draftIds);
  draftRef.current = draftIds;
  // Есть ли сейчас шаги с меткой перезалива — без них и без черновиков сверку будит только смена
  // самих меток (или всей формы).
  const reviewRowsRef = useRef(false);
  const draftBase = useRef(new Map<string, { print: string; row: Record<string, unknown> }>());
  // ТОЧНЫЕ ЗАПИСИ ПОДСТАНОВКИ (ревью Codex P2): строка → поле → значение, а у нитки — цепочка
  // дельт { remove?, add? } над списком связей. От «касания» освобождается только то, что
  // подстановка написала, и ровно так; человеческая правка в том же коммите (другое поле, ДРУГАЯ
  // нитка рядом с подставленной) остаётся правкой и снимает draft. Только для draft: щит отмены
  // каркаса подстановку не прощает (строгий, см. skeletonCanUndo).
  type Suggested = { fields: Record<string, unknown>; thread: ThreadDelta[] };
  const suggestedWrites = useRef(new Map<number, Suggested>());
  // Nonce записи каркаса, чей снимок «после» ещё не уточнён по осевшей карточке (см. запись).
  const snapshotPending = useRef<number | null>(null);
  const noteSuggested = useCallback((index: number, field: string, value: unknown) => {
    const m = suggestedWrites.current;
    const cur = m.get(index) ?? { fields: {}, thread: [] };
    if (field === 'bomLineKeys') cur.thread.push(value as ThreadDelta);
    else cur.fields[field] = structuredClone(value);
    m.set(index, cur);
  }, []);
  const [touchTick, setTouchTick] = useState(0);
  useEffect(() => {
    const sub = watch((_, { name }) => {
      // Флаги карточки и дефекты сверяет щит отмены каркаса — их правка тоже будит пересчёт.
      if (name && /^(issues|mediaCleared|assemblyCleared)/.test(name)) {
        setTouchTick((t) => t + 1);
        return;
      }
      if (name && !name.startsWith('operations')) return;
      // Без черновиков и меток перезалива будить сверку стоит только сменой самой метки, всего
      // массива шагов (перезалив пишет его целиком) или всей формы — reset.
      if (
        draftRef.current.size === 0 &&
        !reviewRowsRef.current &&
        name &&
        name !== 'operations' &&
        !name.endsWith('.draft') &&
        !name.endsWith('.review')
      )
        return;
      setTouchTick((t) => t + 1);
    });
    return () => sub.unsubscribe();
  }, [watch]);
  useEffect(() => {
    const ops = (getValues('operations') ?? []) as Record<string, unknown>[];
    const saved = ((control._defaultValues as { operations?: unknown[] }).operations ??
      []) as Record<string, unknown>[];
    const base = draftBase.current;
    const top = peekUndo(history.current);
    const batch = top?.kind === 'skeleton' ? top : null;
    const next = new Set<string>();
    const touched: number[] = [];
    const live = new Set<string>();
    let anyReview = false;
    fields.forEach((f, i) => {
      live.add(f.id);
      const row = ops[i];
      const marked = typeof row?.review === 'string' && row.review !== '';
      if (marked) anyReview = true;
      if (!row?.draft && !marked) {
        base.delete(f.id);
        return;
      }
      const print = draftPrint(row);
      const was = base.get(f.id);
      const keep = () => {
        base.set(f.id, { print, row: structuredClone(row) });
        if (row.draft) next.add(f.id);
      };
      if (was?.print === print) return keep();
      // С чем сверять подстановку: прежний вид строки, а при первом взгляде — то, что положила
      // запись каркаса (подстановка может лечь раньше первого взгляда детектора: эффекты
      // редактора-ребёнка идут до эффектов поля в том же коммите).
      const ref =
        was?.row ??
        (batch && i >= batch.from && i < batch.from + batch.count
          ? (batch.after.rows[i - batch.from] as Record<string, unknown>)
          : undefined);
      const sugg = suggestedWrites.current.get(i);
      // Подстановка принимается, только если строка = прежний вид + ЕЁ поля с ЕЁ значениями.
      const bySuggestion =
        sugg !== undefined && (ref === undefined || draftPrint(withSuggested(ref, sugg)) === print);
      if (bySuggestion) return keep();
      if (was === undefined) return keep(); // впервые увиденная строка
      // Лёгшая запись: строка = сохранённой базе на том же месте (сервер мог канонизировать поле).
      if (draftPrint(saved[i]) === print) return keep();
      base.delete(f.id);
      touched.push(i);
    });
    for (const id of [...base.keys()]) if (!live.has(id)) base.delete(id);
    suggestedWrites.current.clear();
    // ПЕРВЫЙ ПРОХОД ПОСЛЕ ЗАПИСИ КАРКАСА: карточка осела (редактор прежнего шага размонтирован и
    // отозвал свою подстановку) — снимок «после» берёт чужие шаги, флаги и дефекты ОТСЮДА, а
    // пачку — как построена (подстановка на ней — уже отличие, отмены не будет). Это не rebase:
    // один раз, в том же такте, что запись, без единого жеста человека между ними.
    if (batch && snapshotPending.current === batch.nonce) {
      snapshotPending.current = null;
      setHistory({
        undo: [
          ...history.current.undo.slice(0, -1),
          {
            ...batch,
            after: {
              ...batch.after,
              all: structuredClone([...ops.slice(0, batch.from), ...batch.after.rows]),
              mediaCleared: !!getValues('mediaCleared'),
              assemblyCleared: !!getValues('assemblyCleared'),
              issues: (getValues('issues') ?? []).map((iss) => iss.operationNumber ?? 0),
            },
          },
        ],
        redo: history.current.redo,
      });
    }
    reviewRowsRef.current = anyReview;
    if (!editorFrozen) {
      // Призраки карты — только если правка задела помеченный шаг (иначе считать нечего).
      const ghosts = touched.some((index) => ops[index]?.review)
        ? unaliasedPieceKeys(
            (getValues('pieces') ?? []).map((p) => ({ lineKey: p?.lineKey ?? '' })),
            getValues('pieceDxfAliases') ?? [],
          )
        : [];
      for (const index of touched) {
        const row = ops[index];
        if (row?.draft) setValue(`operations.${index}.draft`, false, { shouldDirty: true });
        const review = typeof row?.review === 'string' ? row.review : '';
        if (!review) continue;
        const after = reviewAfterEdit(row as CardOperation, ghosts);
        if (after !== review) setValue(`operations.${index}.review`, after, { shouldDirty: true });
      }
    } else for (const index of touched) if (ops[index]?.draft) next.add(fields[index].id);
    setDraftIds((prev) =>
      prev.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next,
    );
  }, [touchTick, fields, getValues, setValue, control, editorFrozen, setHistory]);
  // Жест «проверено»: клик по чипу draft снимает метку, не трогая ни одного поля шага. Выпущенная
  // карточка не правится — и метку там не снять (чип — кнопка внутри `<fieldset disabled>`).
  const markReviewed = (i: number) => {
    if (isEditorFrozen()) return;
    setValue(`operations.${i}.draft`, false, { shouldDirty: true, shouldTouch: true });
  };
  const acceptReview = (i: number) => {
    if (isEditorFrozen()) return;
    const operations = (getValues('operations') ?? []) as CardOperation[];
    const mark = operations[i]?.review?.trim() ?? '';
    // An orphan is resolved by replacing or removing the missing piece, never by acknowledging it.
    if (!mark || mark === 'orphan') return;
    const nextOperations = operations.map((operation, index) =>
      index === i ? clearReview(operation) : operation,
    );
    setValue(`operations.${i}.review`, '', { shouldDirty: true, shouldTouch: true });
    const next = nextMarkedOperation(nextOperations, i);
    if (next >= 0) setSelected(next);
  };

  const bomItems = (useWatch({ control, name: 'bomItems' }) ?? []) as BomLine[];
  const callouts = (useWatch({ control, name: 'callouts' }) ?? []) as Array<{
    number?: number;
    part?: string;
  }>;
  // Only DECLARED pieces reach the tray. Inventing a piece from inside an operation is what
  // produced dangling codes in the first place, so that path is gone: «+ new piece» walks to the
  // PATTERNS tab, where a piece also gets its cut data instead of just a name.
  // `pieces` is what a step can take, strips included; `cutPieces` is what the pattern and the
  // recipe answer for. A strip has no block to re-link and no cloth to assign.
  const pieces = useFormAssemblyPieces();
  const cutPieces = useFormPieces();

  // Чем именно заканчивается «+ new piece», решает наличие чертежа: пока его нет, деталь заводят
  // руками на вкладке деталей; как только к карточке привязан первый DXF, единственным автором
  // деталей становится модалка «↔ детали кроя», а ручная кнопка исчезает — вести к её якорю
  // значило бы отправить оператора в пустоту.
  const patterns = useWatch({ control, name: 'patterns' });
  const hasDxf = cardHasDxf(patterns);
  const aliases = (useWatch({ control, name: 'pieceDxfAliases' }) ?? []) as PieceAliasRow[];
  const reviewKinds = (useWatch({
    control,
    name: 'operations',
    compute: (rows) => (rows ?? []).map((row) => (row?.review ?? '').trim()),
  }) ?? []) as string[];
  // Compact CAD navigation is a read projection of this existing owner. Keeping the exact heading
  // and context inputs in one computed watch makes the dock follow edits without a second form,
  // field array or document model.
  const cadNavigationRows = (useWatch({
    control,
    name: 'operations',
    compute: (rows) =>
      (rows ?? []).map((row) => ({
        operationNumber: row?.operationNumber,
        operationType: row?.operationType,
        machineType: row?.machineType,
        seamClass: row?.seamClass,
        topstitchMode: row?.topstitchMode,
        work: row?.work,
        zone: row?.zone,
        note: row?.note,
        inputKeys: [...(row?.inputKeys ?? [])],
        seamKeys: [...(row?.seamKeys ?? [])],
        outputUnitKey: row?.outputUnitKey,
        outputUnitName: row?.outputUnitName,
        bomLineKeys: [...(row?.bomLineKeys ?? [])],
      })),
  }) ?? []) as CadOperationNavigationRow[];
  const operationPieceInputs = (useWatch({
    control,
    name: 'operations',
    compute: (rows) =>
      (rows ?? []).map((row) => [...new Set((row?.inputKeys ?? []).filter(Boolean))]),
  }) ?? []) as string[][];
  const anyReview = reviewKinds.some(Boolean);
  const patternRows = (patterns ?? []) as ReviewPatternRow[];
  const [sessionPreviousPatterns, setSessionPreviousPatterns] = useState<ReviewPatternRow[] | null>(
    null,
  );
  const [sessionPreviousAliases, setSessionPreviousAliases] = useState<PieceAliasRow[] | null>(
    null,
  );
  const [reuploadedPieceKeys, setReuploadedPieceKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const reuploadBaseline = useRef<ReuploadBaseline | null>(null);
  const baselineTimer = useRef<number | null>(null);
  if (!reuploadBaseline.current) {
    reuploadBaseline.current = {
      patterns: copyPatternRows(patternRows),
      aliases: copyAliases(aliases),
      pieceKeys: new Set(cutPieces.map((piece) => piece.lineKey)),
    };
  }
  useEffect(() => {
    const baseline = reuploadBaseline.current!;
    const previousByKey = new Map(
      baseline.patterns.map((row) => [(row.lineKey ?? '').trim(), row]),
    );
    const replaced = patternRows.some((row, index) => {
      const before = previousByKey.get((row.lineKey ?? '').trim()) ?? baseline.patterns[index];
      return !!before?.url && !!row.url && before.url !== row.url;
    });
    if (baselineTimer.current) window.clearTimeout(baselineTimer.current);
    const settle = () => {
      reuploadBaseline.current = {
        patterns: copyPatternRows(patternRows),
        aliases: copyAliases(aliases),
        pieceKeys: new Set(cutPieces.map((piece) => piece.lineKey)),
      };
    };
    if (replaced) {
      setSessionPreviousPatterns(copyPatternRows(baseline.patterns));
      setSessionPreviousAliases(copyAliases(baseline.aliases));
      const added = cutPieces
        .map((piece) => piece.lineKey)
        .filter((key) => key && !baseline.pieceKeys.has(key));
      if (added.length > 0) {
        setReuploadedPieceKeys((current) => new Set([...current, ...added]));
      }
      settle();
      return;
    }
    // RHF writes pieces/aliases before it swaps the sheet URL. Defer the baseline one task so all
    // writes of that re-upload are observed as one change; an ordinary edit settles here.
    baselineTimer.current = window.setTimeout(settle, 0);
  }, [patternRows, aliases, cutPieces]);
  useEffect(
    () => () => {
      if (baselineTimer.current) window.clearTimeout(baselineTimer.current);
    },
    [],
  );

  const savedPatterns = (savedCard?.techCard?.patterns ?? []) as ReviewPatternRow[];
  const savedAliases = (savedCard?.techCard?.pieceDxfAliases?.items ?? []) as PieceAliasRow[];
  const previousRows = useMemo(
    () => sessionPreviousPatterns ?? previousPatternRows(patternRows, savedPatterns),
    [sessionPreviousPatterns, patternRows, savedPatterns],
  );
  const scopes = useMemo(() => rollGoodsScopes(bomItems), [bomItems]);
  const previousPack = useMemo(() => reviewDxfPack(previousRows, scopes), [previousRows, scopes]);
  const previousGeometry = useDxfGeometry(
    previousPack,
    anyReview && params.get('tab') === 'assembly-order',
  );
  const previousIndex = useDxfIndex(previousGeometry.data);
  const ghostKeys = useMemo(
    () =>
      new Set(
        unaliasedPieceKeys(
          cutPieces.map((piece) => ({ lineKey: piece.lineKey })),
          aliases,
        ),
      ),
    [cutPieces, aliases],
  );
  const previousPieceShapes = useMemo<PieceShapeMap>(() => {
    if (!previousIndex) return null;
    const refs = pieceBlockRefs(
      sessionPreviousAliases ?? (savedAliases.length > 0 ? savedAliases : aliases),
      scopes,
    );
    // После перезагрузки сессии нет, а в сохранённых алиасах призрака уже нет (сверка отвязала
    // его блок): контур в прежнем листе ищется по имени детали — сопоставление и сверка называют
    // новую деталь именем её блока. Без этого у призрака пропадали и контур, и замены.
    const priorScopes = [...previousIndex.filesOfScope.keys()];
    for (const piece of cutPieces) {
      const key = pieceRefKey(piece.lineKey);
      if (refs.has(key) || !ghostKeys.has(piece.lineKey.trim())) continue;
      refs.set(
        key,
        priorScopes.map((scopeKey) => ({ scopeKey, block: piece.name })),
      );
    }
    const found = new Map<string, FoundPiece | null>();
    for (const [key, pieceRefs] of refs) found.set(key, findPiece(previousIndex, pieceRefs));
    return found;
  }, [previousIndex, sessionPreviousAliases, savedAliases, aliases, scopes, cutPieces, ghostKeys]);

  const operationsByPiece = useMemo(() => {
    const counts = new Map<string, number>();
    for (const inputKeys of operationPieceInputs) {
      for (const key of inputKeys) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [operationPieceInputs]);
  const orphanPieces = useMemo(() => {
    const out = new Map<string, OrphanPieceInfo>();
    if (!pieceShapes) return out;
    for (const piece of cutPieces) {
      if (pieceShapes.get(pieceRefKey(piece.lineKey))) continue;
      const operations = operationsByPiece.get(piece.lineKey) ?? 0;
      const previous = previousPieceShapes?.get(pieceRefKey(piece.lineKey))?.piece;
      out.set(piece.lineKey, {
        kind: operations > 0 ? 'used' : 'hidden',
        operations,
        candidates: rankOrphanBlocks(previous, orphanBlocks),
      });
    }
    return out;
  }, [pieceShapes, cutPieces, operationsByPiece, previousPieceShapes, orphanBlocks]);
  const orphanKeys = useMemo(() => new Set(orphanPieces.keys()), [orphanPieces]);
  const hiddenOrphanKeys = useMemo(
    () =>
      new Set(
        [...orphanPieces]
          .filter(([, orphan]) => orphan.kind === 'hidden')
          .map(([lineKey]) => lineKey),
      ),
    [orphanPieces],
  );
  const [expandedOrphan, setExpandedOrphan] = useState<string | null>(null);
  const [showHiddenOrphans, setShowHiddenOrphans] = useState(false);
  useEffect(() => {
    if (expandedOrphan && orphanPieces.get(expandedOrphan)?.kind !== 'used') {
      setExpandedOrphan(null);
    }
    if (hiddenOrphanKeys.size === 0 && showHiddenOrphans) setShowHiddenOrphans(false);
  }, [expandedOrphan, orphanPieces, hiddenOrphanKeys, showHiddenOrphans]);

  const relinkOrphan = useCallback(
    (lineKey: string, candidate: OrphanBlockCandidate) => {
      if (isEditorFrozen()) return;
      const scope = scopes.find((item) => item.key === candidate.scopeKey);
      if (!scope) return;
      clearFormHistory();
      const current = (getValues('pieceDxfAliases') ?? []) as PieceAliasRow[];
      const links = bindingScopes(scopes, current);
      const live = current.filter(
        (alias) =>
          !(
            pieceRefKey(alias.pieceLineKey ?? '') === pieceRefKey(lineKey) &&
            scopeKeyOfBinding(alias.fabricPurpose, alias.bomLineKey, links) === candidate.scopeKey
          ),
      );
      const binding = bindingForScope(scope);
      setValue(
        'pieceDxfAliases',
        [
          ...live,
          {
            ...binding,
            blockName: candidate.block,
            pieceLineKey: lineKey,
          },
        ],
        { shouldDirty: true, shouldTouch: true },
      );
      setExpandedOrphan(null);
    },
    [clearFormHistory, getValues, isEditorFrozen, scopes, setValue],
  );

  const deleteOrphan = useCallback(
    (lineKey: string) => {
      if (isEditorFrozen()) return;
      clearFormHistory();
      const currentPieces = getValues('pieces') ?? [];
      setValue(
        'pieces',
        currentPieces.filter((piece) => piece.lineKey !== lineKey),
        { shouldDirty: true, shouldTouch: true },
      );
      const folded = pieceRefKey(lineKey);
      const currentAliases = (getValues('pieceDxfAliases') ?? []) as PieceAliasRow[];
      setValue(
        'pieceDxfAliases',
        currentAliases.filter((alias) => pieceRefKey(alias.pieceLineKey ?? '') !== folded),
        { shouldDirty: true, shouldTouch: true },
      );
      const operations = (getValues('operations') ?? []) as NonNullable<
        TechCardFormData['operations']
      >;
      const plan = planOldPieceOps(operations, new Set([lineKey]));
      if (plan.changed) setValue('operations', plan.operations, { shouldDirty: true });
      setExpandedOrphan(null);
    },
    [clearFormHistory, getValues, isEditorFrozen, setValue],
  );

  const orphanBoard = useMemo<OrphanBoardState>(
    () => ({
      pieces: orphanPieces,
      hiddenKeys: hiddenOrphanKeys,
      orphanKeys,
      expandedKey: expandedOrphan,
      showHidden: showHiddenOrphans,
      frozen: editorFrozen,
      onTogglePiece: (lineKey) =>
        setExpandedOrphan((current) => (current === lineKey ? null : lineKey)),
      onToggleHidden: () => setShowHiddenOrphans((current) => !current),
      onRelink: relinkOrphan,
      onDelete: deleteOrphan,
    }),
    [
      orphanPieces,
      hiddenOrphanKeys,
      orphanKeys,
      expandedOrphan,
      showHiddenOrphans,
      editorFrozen,
      relinkOrphan,
      deleteOrphan,
    ],
  );

  // ПЛИТКАМИ ИЛИ ЧИПАМИ — решается ОДИН раз на весь блок, по наличию хоть одного контура.
  //
  // Не «у этой детали контур есть» построчно: смешанная полоса из квадратов и коротких чипов
  // читается как сломанная вёрстка, а не как разница в данных. И не «карточка вообще с
  // выкройками»: пока разбор не заказан или ещё идёт, форм нет ни у кого, и сетка пустых квадратов
  // с именами была бы хуже сегодняшних чипов — тот же список, только втрое выше.
  const tiled = useMemo(
    () => !!pieceShapes && [...pieceShapes.values()].some(Boolean),
    [pieceShapes],
  );

  // Инлайновые поверхности (полотно схемы и лоток) показывают ПЕРВЫЙ колорвей карточки. Выбирать
  // колорвей здесь нечем и не нужно: орган выбора приедет с полкой фулскрина, а до тех пор экран
  // отвечает за то, чтобы показанный колорвей был НАЗВАН.
  const inlineCloth = pieceClothByColorway?.[0] ?? null;

  // CLOTH (M8) — the hatch is a texture, and a texture alone may not carry state, so the pieces the
  // shown colourway leaves without cloth (or unsorted) are counted in the block header, with the
  // door to the colourways tab where they are assigned. Silent when there is nothing to say, and
  // silent on a card with no colourway at all: there is no recipe to count against yet.
  const clothWarning = useMemo<HeaderWarning | null>(() => {
    if (cutPieces.length === 0 || !inlineCloth) return null;
    let unbound = 0;
    let unsorted = 0;
    for (const p of cutPieces) {
      const state = inlineCloth.map.get(p.lineKey)?.state ?? 'unbound';
      if (state === 'unbound') unbound += 1;
      else if (state === 'unsorted') unsorted += 1;
    }
    if (!unbound && !unsorted) return null;
    const parts: string[] = [];
    if (unbound) parts.push(`${unbound} without cloth`);
    if (unsorted) parts.push(`${unsorted} unsorted`);
    return {
      text: `${inlineCloth.label} · ${parts.join(' · ')}`,
      action: {
        label: 'assign pieces on colorways',
        onClick: () =>
          setParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              next.set('tab', 'colorways');
              return next;
            },
            { replace: true },
          ),
      },
    };
  }, [cutPieces, inlineCloth, setParams]);

  const pinOptions = useMemo<PickerOption[]>(
    () => [
      { value: 0, label: '— pin —' },
      ...callouts
        .filter((c) => (c.number ?? 0) > 0)
        .map((c) => ({
          value: c.number as number,
          label: `#${c.number}${c.part?.trim() ? ` ${c.part}` : ''}`,
        })),
    ],
    [callouts],
  );

  // A blocking error must never hide behind a step that isn't open (`node` is required), and only
  // ONE step is mounted now, so the editor has to walk to the failing one itself.
  const { errors, submitCount } = useFormState({ control });
  const opErrors = errors.operations as unknown as (unknown | undefined)[] | undefined;
  const errorIndices = useMemo(() => {
    const set = new Set<number>();
    if (Array.isArray(opErrors)) {
      opErrors.forEach((e, i) => {
        if (e) set.add(i);
      });
    }
    return set;
  }, [opErrors]);
  const firstErrorIndex = errorIndices.size ? Math.min(...errorIndices) : -1;
  // Шаги, ломающие сборку. Считается ЗДЕСЬ, потому что рельс живёт в корне и другого места нет.
  // ЦЕНА ВЫШЕ, ЧЕМ ОБЕЩАЛА ЭТА СТРОКА РАНЬШЕ, — ЗАМЕРЕНО: `useWatch('operations')` срабатывает и
  // на правку note/SMV ВНУТРИ шага (матчер RHF сверяет имена по префиксу, значения приходят
  // КЛОНОМ — ссылка массива новая на каждое уведомление), так что корень поля перерисовывается на
  // каждый символ, а useMemo свипа промахивается вместе с ним. Долг ДО этой ветки: тот же хук
  // стоял в корне и на базе. Лечение — опция `compute` у useWatch с проекцией на
  // inputKeys/outputUnitKey/smv (она bail-out'ит по deep-equal), отдельной фазой, не попутно.
  // ДЕФОЛТ РЕЖИМА ВЫВОДИТСЯ, А НЕ КОНСТАНТА. На неразмеченной карточке — а сегодня это каждая —
  // досье вырождается в один заголовок «вне узлов» над всем списком, то есть в шум. Поэтому
  // группировка включается ровно тогда, когда есть что группировать, и переключатель появляется
  // тогда же.
  const smvOf = useCallback(
    (i: number) => (getValues(`operations.${i}.smv`) ?? '') as string,
    [getValues],
  );
  const grouping = useRailGrouping(pieces, smvOf);
  const brokenSteps = grouping.broken;
  const stepProblems = useMemo<RailProblem[]>(() => {
    const problems: RailProblem[] = [];
    fields.forEach((_, index) => {
      if (errorIndices.has(index)) problems.push({ index, status: 'missing' });
      else if (brokenSteps.has(index)) problems.push({ index, status: 'broken' });
      else if (reviewKinds[index]) problems.push({ index, status: 'review' });
    });
    return problems;
  }, [brokenSteps, errorIndices, fields, reviewKinds]);
  const problemIndices = useMemo(
    () => new Set(stepProblems.map(({ index }) => index)),
    [stepProblems],
  );
  // ДЕФОЛТ ВЫВОДИТСЯ, А НЕ КОНСТАНТА. План объявлял схему режимом по умолчанию — и на любой
  // сегодняшней карточке это дало бы пустое полотно на первом же открытии, то есть экран,
  // который читается как «сломалось». Схема становится дефолтом ровно там, где есть что
  // рисовать; пользовательский выбор живёт в сессии и уступает, когда узлов нет.
  //
  // Ф7: выбор пережил перезагрузку — он лёг в предпочтения карточки рядом с ручными позициями.
  // Вывод остался фолбэком, когда предпочтения нет; замечание §10.3 («сохранённая схема на
  // карточке без узлов = пустое полотно») сняла сама Ф7 — полотно без узлов теперь показывает
  // детали.
  const schematicNodeKeys = useCallback(() => {
    const live = new Set<string>(['']); // '' — хвостовой бокс, он тоже нода
    for (const p of pieces) live.add(p.lineKey);
    for (const k of grouping.res.units.keys()) live.add(k);
    return live;
  }, [pieces, grouping.res]);
  const prefs = useSchematicPrefs(techCardId, schematicNodeKeys);
  const mode = prefs.mode;
  const setMode = prefs.setMode;
  // Незавершённый жест создания: что уже назначено входами и не предлагается ли поглощение.
  // Живёт здесь, а не в схеме, потому что пишет в форму тоже отсюда.
  const [pendingCreate, setPendingCreate] = useState<CreatePrefill | null>(null);
  const [removeWarning, setRemoveWarning] = useState<{
    stepIndex: number;
    fieldId: string;
    price: AssemblyPrice;
  } | null>(null);
  // ВСЕ ОРГАНЫ СОЗДАНИЯ ВХОДЯТ ЧЕРЕЗ ЭТУ ДВЕРЬ. Ховер-полоса уже несёт явный `at`; выбор одной
  // детали или одного узла раньше нёс только состав и потому дописывал тот же шаг в общий хвост.
  const openCreate = useCallback(
    (prefill: CreatePrefill | null) => {
      if (prefill && isEditorFrozen()) return;
      setPendingCreate(
        prefill
          ? targetAddPrefill(
              prefill,
              grouping.schematicSteps,
              grouping.res,
              grouping.schematicBlocks,
            )
          : null,
      );
    },
    [grouping.schematicSteps, grouping.res, grouping.schematicBlocks, isEditorFrozen],
  );
  const editorRef = useRef<HTMLDivElement>(null);
  // Карточку выпустили, пока диалог открыт — диалог обязан закрыться сам: он живёт порталом, и
  // никакая заморозка разметки его не гасит.
  useEffect(() => {
    if (!frozen) return;
    setPendingCreate(null);
    setRemoveWarning(null);
    setPendingMoveChoice(null);
    // (8/10) ГОНКА RELEASE. Карточку выпустили, пока фулскрин открыт: жест, сделанный секунду
    // назад, отменять уже нельзя — правка выпущенной карточки запрещена целиком (R10). Гейт на
    // самом ⌘Z стоит тоже, но записи обязаны умереть, а не ждать, пока в них упрутся.
    //
    // УМИРАЮТ ТОЛЬКО ФОРМОВЫЕ, и это ровно то, ради чего сброс стал по-родовым: раскладка на
    // выпущенной карточке ЗАКОННА (R10), значит и отмена перестановки обязана её пережить.
    dropFormHistory();
  }, [frozen, dropFormHistory]);
  useEffect(() => {
    if (!stepTransaction) return;
    setPendingCreate(null);
    setRemoveWarning(null);
    setPendingMoveChoice(null);
    setRatifyOpen(false);
  }, [stepTransaction]);
  // While a step transaction runs, the editor takes no pointer, focus or typing at all: a plain
  // field edit is not a mutator and would slip past the frozen gates.
  useEffect(() => {
    const roots = document.querySelectorAll<HTMLElement>('[data-history-owner="construction"]');
    roots.forEach((root) => {
      root.inert = stepTransaction;
    });
  }, [stepTransaction]);
  // ЯВНЫЙ ВЫБОР ПОЛЬЗОВАТЕЛЯ СИЛЬНЕЕ ВЫВОДА — иначе получается замкнутый круг, в который я и
  // попал: схема была доступна только на размеченной карточке, а разметить первый узел можно было
  // только в списке. Схема, на которой сборку собирают с нуля, обязана быть достижима с нуля.
  //
  // Вывод остаётся дефолтом: неразмеченная карточка открывается списком (пустое полотно на первом
  // открытии читается как «сломалось»), размеченная — схемой. Но переключиться можно всегда.
  //
  // МЕТКИ ПЕРЕЗАЛИВА ПРИНИМАЕТ ТОЛЬКО СТРОКА РЕЛЬСА (`ok`), у схемы их нет вовсе: пока на карточке
  // есть помеченный шаг, вид открывается списком. Выбор вида, сделанный при метках, сильнее; метки
  // ушли — выбор забыт, и следующий перезалив снова откроет список.
  const [reviewMode, setReviewMode] = useState<SchematicMode | null>(null);
  useEffect(() => {
    if (!anyReview) setReviewMode(null);
  }, [anyReview]);
  const effectiveMode = anyReview
    ? reviewMode ?? 'list'
    : mode ?? (grouping.marked ? 'schematic' : 'list');
  const pickMode = (next: SchematicMode) => {
    if (anyReview) setReviewMode(next);
    setMode(next);
  };
  const grouped = grouping.marked && effectiveMode === 'list';
  // Заголовок рельса называет режим, чтобы «схемой» не читалось как «что-то ещё».
  const prevSubmit = useRef(submitCount);
  const prevErrorCount = useRef(errorIndices.size);
  useEffect(() => {
    const submitted = submitCount !== prevSubmit.current;
    const appeared = errorIndices.size > prevErrorCount.current;
    prevSubmit.current = submitCount;
    prevErrorCount.current = errorIndices.size;
    if (firstErrorIndex < 0) return;
    // A save attempt ALWAYS lands on the first failing step, because that is the one the tech-card
    // error router focuses and calls revealField() on — its field has to be mounted for the reveal
    // to find it, and revealField retries for a few frames, which is exactly long enough.
    //
    // Between saves (a server-pinned violation) only move when a NEW error appeared and the open
    // step is clean: reordering rows shifts which index is "first" without anything having gone
    // wrong, and that must not yank the editor out from under a drag.
    if (submitted || (appeared && !errorIndices.has(selectedIndex))) setSelected(firstErrorIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitCount, errorIndices]);

  // The sketch cross-highlight stays a HOVER preview on both sides. Lighting the open step's pin
  // permanently was tried and reverted: the pin fills error-red while it is the active one, so the
  // step you are editing read as the step that is broken.

  // Clicking «＋ piece» in the editor briefly flashes the tray, so the eye is pulled to the chips
  // now clickable. A short pulse, not a persisted mode — the chips stay clickable regardless.
  const [highlightPieces, setHighlightPieces] = useState(false);
  const flashTimer = useRef<number | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const flashPieces = () => {
    trayRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setHighlightPieces(true);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setHighlightPieces(false), 2600);
  };
  useEffect(
    () => () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
    },
    [],
  );

  // Вход шага — деталь ИЛИ узел, поэтому проверка «существует ли такая деталь» снята: ключ узла
  // деталью не является по определению.
  //
  // ФРОНТИР СВЕРЯЕТСЯ ПО ЦЕЛЕВОМУ ШАГУ, а не по открытому. Лоток фильтрован фронтиром выбранного
  // шага, но перетащить чип можно на ЛЮБОЙ шаг рельса — и деталь, свободная на шаге 8, на шаге 3
  // может быть ещё не съедена, а на шаге 12 уже съедена. Без этой сверки drop молча создавал бы
  // последовательность, которую сервер отвергнет целиком, и автор узнал бы об этом на сохранении.
  //
  // Считается через getValues НА СОБЫТИИ, а не подпиской: подписка на весь массив operations в
  // корне поля перерисовывала бы всё на каждое нажатие клавиши.
  const addInputToOperation = (index: number, key: string) => {
    // ГЕЙТ ЗАМОРОЗКИ ПЕРВОЙ СТРОКОЙ, как у `appendStep` и `removeOperation`. Внешний
    // `<fieldset disabled>` карточки глушит клик и фокус, но НЕ pointer/DnD-жест на div — а
    // единственный настоящий вызыватель этого мутатора и есть дроп чипа детали на строку рельса
    // (`onDropPiece`). То есть на ВЫПУЩЕННОЙ карточке дроп правил форму, взводя isDirty, и никакая
    // разметка этого не останавливала. Тем более он не остановит фулскрин: тот живёт порталом в
    // body, куда fieldset не достаёт вовсе.
    if (isEditorFrozen()) return;
    if (index < 0 || !key) return;
    const cur = (getValues(`operations.${index}.inputKeys`) ?? []) as string[];
    if (cur.includes(key)) return;

    const formOps = (getValues('operations') ?? []) as Array<{
      historyKey?: string;
      operationType?: string;
      operationNumber?: number;
      draft?: boolean;
      inputKeys?: string[];
      outputUnitKey?: string;
      outputUnitName?: string;
      assemblyBlockDetached?: boolean;
    }>;
    const autoFuse = autoFuseRefusal(
      formOps,
      (getValues('pieces') ?? []) as Array<{ lineKey?: string; fused?: boolean }>,
      index,
      key,
    );
    if (autoFuse) {
      refuseGesture(
        `STEP ${operationStepNumber(index)}`,
        `auto fuse ${autoFuse.autoStepNumber}`,
        pieces.find((piece) => piece.lineKey === key)?.name ?? key,
      );
      return;
    }
    const sweepPieces = pieces.map((p) => ({ lineKey: p.lineKey, name: p.name }));
    const pieceKeys = new Set(sweepPieces.map((p) => p.lineKey));
    const steps = formOps.map((o) => ({
      inputs: classifyAssemblyInputs(pieceKeys, (o?.inputKeys ?? []).filter(Boolean)),
      outputUnitKey: (o?.outputUnitKey ?? '').trim(),
      outputUnitName: (o?.outputUnitName ?? '').trim(),
      assemblyBlockDetached: !!o?.assemblyBlockDetached,
    }));
    const res = assemblySweep(sweepPieces, steps);
    const available = formOps[index]?.assemblyBlockDetached
      ? [...pieceKeys]
      : res.frontierBefore[index] ?? res.frontier;
    if (!available.includes(key)) {
      const eater = res.consumedBy.get(key);
      const into = eater !== undefined ? steps[eater]?.outputUnitKey : '';
      const inputName =
        pieces.find((piece) => piece.lineKey === key)?.name ??
        unitDisplayName({ key, outputUnitName: res.units.get(key)?.name });
      const intoName = into
        ? unitDisplayName({ key: into, outputUnitName: res.units.get(into)?.name })
        : '';
      refuseGesture(
        `STEP ${index + 1}`,
        'input refused',
        intoName
          ? `“${inputName}” is already inside unit ${intoName} at this step — it cannot be taken again`
          : `“${inputName}” is not on the table yet at this step`,
      );
      return;
    }
    // (6/10) НЕ СТРУКТУРНАЯ, НО ШАГ ИЗМЕНЁН — и сброс стоит здесь, ПОСЛЕ отказа фронтира: жест,
    // который движок отклонил, ничего не менял и гасить чужую отмену не вправе. Массив при
    // добавлении входа тот же, `fieldId` на месте — guard пропустил бы, — а устаревший ⌘Z снёс бы
    // шаг ВМЕСТЕ с только что добавленной деталью.
    const historyKey = formOps[index]?.historyKey ?? '';
    const placeNow = cur.length === 0 && placeBlankOnFirstInput.current.has(historyKey);
    const placed = placeNow
      ? targetAddPrefill(
          { inputKeys: [key], intent: 'process' },
          grouping.schematicSteps,
          grouping.res,
          grouping.schematicBlocks,
        )
      : null;
    if (historyKey) placeBlankOnFirstInput.current.delete(historyKey);
    clearFormHistory();
    setValue(`operations.${index}.inputKeys`, [...cur, key], { shouldDirty: true });
    if (placed?.at !== undefined && placed.at !== index) moveOperation(index, placed.at);
  };

  // Cut pieces are a section of the PATTERNS tab (they used to have their own, then sat on
  // colorways). One target for every card shape — an auxiliary card has no colorways tab.
  const goToPiecesTab = () => {
    const next = new URLSearchParams(params);
    next.set('tab', 'patterns');
    setParams(next, { replace: true });
    // that tab is a sibling `hidden` panel, so it is already mounted — one frame is enough
    // Обе цели живут на ОДНОЙ вкладке (детали кроя — секция PATTERNS), различается только якорь.
    // На карточке с чертежом кнопка сопоставления рендерится ТОЛЬКО внутри выбранной плитки
    // материала и только когда у той есть файлы: оператор, оставивший выбранным пустой материал,
    // «без материала» или PDF, пришёл бы на вкладку, где подсвечивать нечего. Поэтому переход
    // отступает на полку материалов — она стоит всегда и объясняет следующий шаг.
    // Pieces come only from pattern files now: without a DXF the target is the slot grid (drop
    // files there), with one it is the selected slot's `pieces` door, falling back to the grid.
    window.setTimeout(() => {
      if (!hasDxf || !revealField('patterns.match')) revealField('patterns.shelf');
    }, 120);
  };

  /**
   * «+ operation» ВКЛАДКИ: пустой шаг и редактор под ним.
   *
   * ТОЛЬКО ЭТА ПОВЕРХНОСТЬ. Фулскрин ту же надпись носил, но там пустой шаг оказывался тупиком:
   * лотка нет, состав набрать нечем, и владелец, нажавший единственную подписанную кнопку, не мог
   * сшить несколько деталей вовсе — его «+ new operation» теперь открывает диалог создания.
   * Здесь пустой шаг тупиком не является: лоток стоит прямо над списком, клик по чипу кладёт
   * деталь в открытый шаг, а редактор — тут же под рельсом.
   */
  const addOperation = () => {
    // Тот же гейт и по той же причине: сегодня кнопку «+ operation» душит внешний fieldset, но
    // мутатор про заморозку не знает, а вызыватель ВНЕ формы дописал бы шаг в выпущенную
    // карточку. Гейт стоит у мутатора, а не у каждой кнопки.
    if (isEditorFrozen()) return;
    // (5/10) Пустой шаг — не жест полотна: отменять его ⌘Z нечего, а старая запись после него
    // указывала бы на шаг, стоящий уже не там.
    clearFormHistory();
    const row = newOperationRow();
    placeBlankOnFirstInput.current.add(row.historyKey);
    setSelected(fields.length);
    append(row);
  };

  const openNextReview = (operations: CardOperation[], afterIndex: number) => {
    const next = nextMarkedOperation(operations, afterIndex);
    if (next < 0) return;
    setSelected(next);
    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  };

  const replaceStepGhost = (index: number, ghostKey: string, nextKey: string) => {
    if (isEditorFrozen()) return;
    const operations = (getValues('operations') ?? []) as OperationFormValue[];
    const next = replaceGhost(operations, ghostKey, nextKey, { ghosts: ghostKeys });
    if (next.every((row, i) => row === operations[i])) return;
    clearFormHistory();
    next.forEach((row, i) => {
      if (row !== operations[i])
        setValue(`operations.${i}`, row, { shouldDirty: true, shouldTouch: true });
    });
    openNextReview(next, index);
  };

  const removeStepGhost = (index: number, ghostKey: string) => {
    if (isEditorFrozen()) return;
    const operations = (getValues('operations') ?? []) as OperationFormValue[];
    const row = operations[index];
    if (!row) return;
    const nextRow = removeGhostFromStep(row, ghostKey, { ghosts: ghostKeys });
    if (nextRow === row) return;
    const next = operations.map((operation, i) => (i === index ? nextRow : operation));
    // Призрак из джойна двух оставил бы узел из одного входа: сборка такого не примет, а снятая
    // метка увела бы на следующий шаг мимо нарушения. Отказ — словами движка, как у дропа;
    // джойн чинят входом, удалением шага или заменой призрака.
    const sweepPieces = pieces.map((p) => ({ lineKey: p.lineKey, name: p.name }));
    const violationsOf = (ops: readonly OperationFormValue[]) =>
      sweepOperationOrder(sweepPieces, ops).violations;
    const sig = (v: { rule: number; detail: string; step: number; key: string }) =>
      `${v.rule}|${v.detail}|${v.step}|${v.key}`;
    const had = new Set(violationsOf(operations).map(sig));
    const broken = violationsOf(next).find((v) => !had.has(sig(v)));
    if (broken) {
      refuseGesture(`STEP ${index + 1}`, 'input refused', broken.message);
      return;
    }
    clearFormHistory();
    setValue(`operations.${index}`, nextRow, { shouldDirty: true, shouldTouch: true });
    openNextReview(next, index);
  };

  const addReuploadedPiece = (pieceKey: string) => {
    if (isEditorFrozen() || !pieceKey) return;
    clearFormHistory();
    const placed = targetAddPrefill(
      { inputKeys: [pieceKey], intent: 'process' },
      grouping.schematicSteps,
      grouping.res,
      grouping.schematicBlocks,
    );
    const at = Math.min(Math.max(placed.at ?? fields.length, 0), fields.length);
    remapIssues((old) => (old >= at ? old + 1 : old));
    insert(at, newOperationRow({ inputKeys: [pieceKey], review: '', draft: false }));
    setSelected(at);
    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  };

  /** `+ fold` on a piece tile: the Press step its fold closes on, at `at`. Returns its index. */
  const insertFoldPress = (at: number, pieceKey: string, foldKeys: readonly string[]) => {
    if (isEditorFrozen() || !pieceKey) return null;
    clearFormHistory();
    const index = Math.min(Math.max(at, 0), fields.length);
    remapIssues((old) => (old >= index ? old + 1 : old));
    insert(index, rowForFold(pieceKey, foldKeys));
    return index;
  };

  // --- авторинг, общий для СПИСКА и СХЕМЫ -------------------------------------------------------
  //
  // Мутаторы живут ЗДЕСЬ и в одном экземпляре, а схема их только вызывает. Два вида, редактирующих
  // одни данные, опасны не тем, что их два, — источник истины и так один, это форма, — а тем, что
  // каждый легко обзаводится СВОЕЙ логикой мутаций, и через полгода «сшить» в списке и «сшить» на
  // схеме начинают расходиться в мелочах. Поэтому общий обработчик, а не два похожих.

  /**
   * ВСТАВИТЬ ЗАПОЛНЕННЫЙ ШАГ НА ПОЗИЦИЮ `at` — ЕДИНСТВЕННОЕ МЕСТО, ГДЕ СХЕМА ПИШЕТ В ФОРМУ. Диалог
   * только собирает аргументы; вся запись — здесь, в одном экземпляре, ровно как договаривались в
   * T-23 про мутаторы.
   *
   * До Ф7 эту роль делили `joinIntoUnit` и `addStepIntoUnit`, и оба создавали шаг из
   * `emptyOperation` — с типом и зоной в UNKNOWN, то есть заведомо невалидный. Технолог получал
   * строку с «!» и долг вместо результата. Теперь минимум валидности собран ДО записи.
   *
   * ПОЗИЦИЯ — АРГУМЕНТ, А НЕ ВТОРОЙ МУТАТОР (Т6). Дописывание в конец есть частный случай вставки
   * (`at === fields.length`), и разводить их на две функции значило бы завести двух писателей
   * одного рода: гейт заморозки, ремап ссылок дефектов и запись отмены пришлось бы держать
   * синхронными в обеих, а расходятся такие пары молча. Отличается только род записи истории —
   * там разница настоящая, см. ниже.
   *
   * Соседи: `insertAfter` вставляет ПУСТУЮ строку-долг (жест рельса, своя история), `addOperation`
   * дописывает пустую в конец (кнопка вкладки). Этот — единственный, кто кладёт ЗАПОЛНЕННЫЙ шаг.
   */
  const insertStepAt = (at: number, r: CreateResult) => {
    // ЗАМОРОЗКА ПРОВЕРЯЕТСЯ ЗДЕСЬ, а не только в разметке. Диалог рисуется порталом в body —
    // внешний `<fieldset disabled>` карточки до него не достаёт вовсе. Гонка настоящая: нажали
    // Release, пока запрос летит открыли создание, ответ перевёл карточку в RELEASED — и
    // «создать» дописал бы шаг в выпущенную карточку, взведя isDirty.
    if (isEditorFrozen()) return;
    // СТРОКА СОБИРАЕТСЯ ОТДЕЛЬНОЙ ПЕРЕМЕННОЙ, потому что её берёт себе запись истории: ⇧⌘Z
    // дописывает ЕЁ ЖЕ, а не пустой шаг. Собрать её второй раз в повторе значило бы завести второе
    // определение того, что такое «созданный этим жестом шаг».
    const created = rowFromCreate(r);
    const autoKeys = autoStepMaterialKeys(created, getValues('bomItems') ?? []);
    const row = autoKeys.length
      ? { ...created, bomLineKeys: [...created.bomLineKeys, ...autoKeys] }
      : created;
    // ССЫЛКИ ДЕФЕКТОВ ЕДУТ ВНИЗ ВМЕСТЕ СО СВОИМИ ШАГАМИ, и считается это ДО правки массива:
    // `remapIssues` читает позиции через getValues. При вставке хвостом (`at === fields.length`)
    // формула не двигает ничего — сдвигать нечего, — поэтому она одна на оба случая, а не две.
    remapIssues((old) => (old >= at ? old + 1 : old));
    // ПОЛУЗАПИСЬ ИСТОРИИ — до самой вставки, чтобы эффект на `[fields]` застал её уже стоящей.
    // Прежние записи здесь НЕ гасятся: в этом вся история — жест ложится ПОВЕРХ предыдущих.
    //
    // РОД ЗАПИСИ ВЫБИРАЕТ ПОЗИЦИЯ, И ЭТО НЕ УДВОЕНИЕ. Отличаются два рода ровно тем, чем
    // отличаются два жеста для человека: «дописал в конец» и «вставил между» — разные поступки, и
    // чип отмены обязан называть каждый своим словом. Щиты повтора у них тоже разные по числу и
    // СОВПАДАЮТ на хвосте (`lengthAfter - 1 === index`), так что граница проходит там же, где
    // проходит смысл, и ни один случай не остаётся без щита.
    const tail = at === fields.length;
    pendingAppend.current = {
      kind: tail ? 'append' : 'insert',
      index: at,
      expectedLength: fields.length + 1,
      row,
      label: tail ? appendLabel(at) : insertLabel(at),
      // Жест с узлом ниже перезапишет `assemblyCleared` — снимаем значение ДО жеста, чтобы
      // инверсия вернула и его: «снял разметку → сшил → ⌘Z» без отката флага молча теряло
      // намерение снятия, и следующее сохранение не доносило его до сервера.
      ...(r.outputUnitKey ? { clearedBefore: !!getValues('assemblyCleared') } : {}),
    };
    // `insert(at, row)` при `at === fields.length` делает ровно то же, что `append`: строка
    // ложится последней. Второй мутатор ради этого случая был бы вторым писателем одного рода.
    insert(at, row);
    // Разметка появилась — намерение «снять разметку» отменено. Сегодняшний `joinIntoUnit` этого
    // НЕ делал (в отличие от `declare()`), и сценарий «снял → передумал → сшил заново» уходил в
    // отказ «снял и одновременно прислал узлы». Починка попутная и намеренная.
    if (r.outputUnitKey) setValue('assemblyCleared', false, { shouldDirty: true });
    setSelected(at);
    setPendingCreate(null);
    // Шаг создан — редактор обязан оказаться перед глазами, иначе жест кончается там же, где
    // начался, и результат приходится искать.
    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  };

  /**
   * ЧТО ЛЕЖИТ НА СТОЛЕ ТАМ, КУДА МЕТИТ ОТКРЫТЫЙ ДИАЛОГ. Без позиции — конец последовательности
   * (прежнее поведение), с позицией — фронтир ПЕРЕД целевым шагом.
   *
   * Адрес из намерения может оказаться числом из прошлого (последовательность изменилась, пока
   * диалог открыт) — тогда `frontierBefore` по нему пуст, и отступать надо к конечному фронтиру, а
   * не к пустому списку: пустой означал бы «на столе нет ничего», и диалог отказал бы даже тому
   * составу, который жест уже назначил.
   */
  const frontierForCreate =
    pendingCreate?.at === undefined
      ? grouping.res.frontier
      : grouping.res.frontierBefore[pendingCreate.at] ?? grouping.res.frontier;

  /**
   * В КАКОЙ УЗЕЛ ПОПАДЁТ ШАГ С ТАКИМ СОСТАВОМ НА ЭТОЙ ПОЗИЦИИ — ОТВЕТОМ ДВИЖКА, а не пересказом.
   *
   * Принадлежность шага узлу нигде не хранится: `assembly-blocks.ts` выводит её транзитивно из
   * входов и пересчитывает на каждое изменение. Значит единственный честный способ ответить на
   * «попадёт ли это в COLLAR» — собрать последовательность С ВСТАВЛЕННЫМ кандидатом и спросить у
   * той же проекции, которая потом и нарисует блоки. Правило «блок решает первый вход, ведущий к
   * узлу» переписанное здесь второй раз, разошлось бы с оригиналом молча.
   *
   * Прогон стоит один проход по шагам и живёт ровно пока открыт диалог.
   */
  const unitOfPlanned = useCallback(
    (draft: { inputKeys: string[]; outputUnitKey: string }) => {
      const at = pendingCreate?.at;
      if (at === undefined) return '';
      const sweepPieces = pieces.map((p) => ({ lineKey: p.lineKey, name: p.name }));
      const pieceKeys = new Set(sweepPieces.map((p) => p.lineKey));
      const steps = [...grouping.schematicSteps];
      const clamped = Math.min(Math.max(at, 0), steps.length);
      steps.splice(clamped, 0, {
        inputs: classifyAssemblyInputs(pieceKeys, draft.inputKeys.filter(Boolean)),
        outputUnitKey: draft.outputUnitKey.trim(),
        outputUnitName: '',
      });
      const res = assemblySweep(sweepPieces, steps);
      return assemblyBlocks(steps, res).blockOfStep.get(clamped) ?? '';
    },
    [pendingCreate?.at, pieces, grouping.schematicSteps],
  );

  /**
   * НА ЧЬЕЙ ПЛИТКЕ ПОЯВИТСЯ ШАГ С ТАКИМ СОСТАВОМ — ТЕМ ЖЕ ПРАВИЛОМ, ПО КОТОРОМУ СТРОКА РИСУЕТСЯ.
   *
   * Щит диалога до сих пор спрашивал вопрос СЛАБЕЕ дела: «остался ли этот вход в составе». Строка
   * же появляется на плитке только у шага, у которого вход ОДИН РАЗЛИЧНЫЙ и это та самая деталь, и
   * который ничего не собирает. Добавь человек второй вход или переключи результат на новый узел —
   * строка не появится, а щит молчал: обещание жеста «строка будет НА ЭТОЙ плитке» переставало
   * держаться, и диалог об этом не говорил.
   *
   * Правило не переписано здесь второй раз, а взято `processedPieceOf` — оттуда, где оно живёт и
   * откуда его читает раскладка. Позиция не спрашивается вовсе: принадлежность плитке от места в
   * последовательности не зависит (в отличие от принадлежности узлу), и вводить сюда `at` значило
   * бы завести зависимость, которой у правила нет.
   */
  const pieceOfPlanned = useCallback(
    (draft: { inputKeys: string[]; outputUnitKey: string }) => {
      const pieceKeys = new Set(pieces.map((p) => p.lineKey));
      return processedPieceOf({
        inputs: classifyAssemblyInputs(pieceKeys, draft.inputKeys.filter(Boolean)),
        outputUnitKey: draft.outputUnitKey.trim(),
        outputUnitName: '',
      });
    },
    [pieces],
  );

  /**
   * ДИАЛОГ СОЗДАНИЯ ЗАКОНЧИЛСЯ «CREATE». Позицию несёт САМО НАМЕРЕНИЕ, а не второй колбэк: жест,
   * начавшийся точкой вставки внутри узла, и жест, начавшийся «+ new operation», приходят сюда
   * одной дорогой и расходятся ровно одним числом. Второй путь означал бы, что однажды они
   * разойдутся и поведением.
   *
   * АДРЕС КЛАМПИТСЯ: пока диалог открыт, последовательность могла измениться (соседний жест,
   * отмена, ресет формы после save), и `at` из намерения — число из прошлого. За концом массива
   * `insert` из RHF молча кладёт строку в конец; клампом это делается явно и одинаково для всех.
   */
  const appendStep = (r: CreateResult) => {
    const inferred = r.outputUnitKey
      ? undefined
      : targetAddPrefill(
          { inputKeys: r.inputKeys, intent: 'process' },
          grouping.schematicSteps,
          grouping.res,
          grouping.schematicBlocks,
        ).at;
    const at = pendingCreate?.at ?? inferred;
    insertStepAt(at === undefined ? fields.length : Math.min(Math.max(at, 0), fields.length), r);
  };

  /**
   * Every user door of REMOVE asks this gate; undo of a created step calls the mutator directly.
   * A fold refusal comes first and stays inside the mutator, so it is said in one place.
   */
  const requestRemoveOperation = async (stepIndex: number) => {
    if (isEditorFrozen()) return;
    const ops = getValues('operations') ?? [];
    const closing = foldsClosingOn(ops, stepIndex);
    const seamsLost = savedSeamsOnStep(ops[stepIndex]?.seamKeys, rowsOf(useSeamsStore.getState()));
    const price = removePrice(pieces, grouping.schematicSteps, stepIndex, seamsLost);
    const fieldId = fields[stepIndex]?.id;
    const refused = serverKeepsFusingStep(ops[stepIndex], getValues('pieces') ?? []);
    if (refused || removeGate(closing, price) !== 'ask' || !price || !fieldId) {
      await runDirectRemoval(stepIndex);
      return;
    }
    setRemoveWarning({ stepIndex, fieldId, price });
  };

  /**
   * ПЕРЕЗАПИСЬ КЛЮЧА ПО СПИСКУ МЕСТ — одна на жест и на обе его инверсии.
   *
   * Второй экземпляр этой арифметики (свой в мутаторе, свой в ⌘Z) означал бы, что отмена
   * переименования однажды перестанет попадать ровно в те места, которые переписал жест, — и
   * разойдутся они молча, на карточке, где ключ стоит в десятке мест.
   */
  const rewriteUnitKeySites = (
    sites: { outputs: RenameOutputSite[]; inputs: RenameInputSite[] },
    key: string,
  ) => {
    for (const s of sites.outputs) {
      setValue(`operations.${s.index}.outputUnitKey`, key, { shouldDirty: true });
    }
    for (const s of sites.inputs) {
      // Читается ЗАНОВО на каждой записи: у одного шага ключ может стоять несколькими входами
      // (законной такая строка не будет, но переписать её обязаны все, а не первый), и снимок,
      // взятый один раз, потерял бы предыдущую правку.
      const cur = [
        ...(((getValues(`operations.${s.index}.inputKeys`) as string[]) ?? []) as string[]),
      ];
      cur[s.at] = key;
      setValue(`operations.${s.index}.inputKeys`, cur, { shouldDirty: true });
    }
  };

  /**
   * ПЕРЕЕЗД НОД — ЕДИНСТВЕННЫЙ ПИСАТЕЛЬ РАСКЛАДКИ НА ЭТОМ ЭКРАНЕ, и он же кладёт запись в историю.
   *
   * ПОЧЕМУ ЗДЕСЬ, А НЕ В ПОЛОТНЕ И НЕ В ФУЛСКРИНЕ. Стопка одна на оба хранилища (иначе теряется
   * порядок жестов, и «создал → подвигал → ⌘Z» сносит созданное), а формовые мутаторы живут только
   * здесь (R3). Значит и раскладочная запись обязана рождаться здесь.
   *
   * НИ ОДНОГО `setValue`. Перемещение ноды не взводит `isDirty` — инвариант с Ф3: раскладка это
   * презентация, и «подвинул блок» не имеет права попросить сохранение и разбудить beforeunload.
   * Отмена перемещения — по той же причине — тоже идёт мимо формы, одним `prefs.restore`.
   *
   * «Позицию до жеста» изобретать не приходится: `restore` возвращает обратную пачку, посчитанную
   * по своему СИНХРОННОМУ снимку оверрайдов. Ноды, которую не двигали, в снимке нет — и обратная
   * правка честно говорит «снять оверрайд», то есть вернуть ноду авто-раскладке.
   */
  const moveNodes = useCallback(
    (moves: { key: string; at: { x: number; y: number } }[]) => {
      if (stepTransactionRef.current) return;
      if (moves.length === 0) return;
      const back = prefs.restore(moves);
      setHistory(
        record(history.current, {
          kind: 'move',
          back,
          forward: moves.map((m) => ({ key: m.key, at: m.at })),
          label: moveLabel(moves.length),
        }),
      );
    },
    [prefs, setHistory],
  );

  /**
   * ВЕСТЬ О СОСТОЯВШЕМСЯ ПЕРЕИМЕНОВАНИИ — чтобы выделение не слетало молча.
   *
   * Ключи узлов держит у себя ВЫДЕЛЕНИЕ, и живёт оно в двух местах: у инлайновой схемы и у
   * фулскрина. Оба чистят выбор от ключей, которых больше нет на полотне, — и переименованный
   * узел выглядит для этой чистки исчезнувшим, хотя не делся никуда.
   *
   * ЛИБО ОБА ВИДА, ЛИБО НИ ОДНОГО: один вид, помнящий выделение, и второй, теряющий, хуже двух
   * теряющих — человек перестаёт понимать правило. Поэтому весть уходит обоим одним пропом.
   *
   * НЕ ПОДНИМАЕМ САМО ВЫДЕЛЕНИЕ СЮДА: это состояние ЖЕСТА, а не данных, у видов оно разное
   * (инлайн режет фронтиром, полотно берёт маркизой что угодно), и общее хранилище связало бы два
   * экрана, которым знать о выборе друг друга незачем.
   *
   * НОВЫЙ ОБЪЕКТ НА КАЖДЫЙ ЖЕСТ, включая ⌘Z и ⇧⌘Z: тождеством и распознаётся «весть новая», иначе
   * цикл «A → B → A» дошёл бы до вида один раз.
   */
  const [renamedUnit, setRenamedUnit] = useState<UnitRenameNotice | null>(null);

  /**
   * СБРОС РАСКЛАДКИ уносит и раскладочную историю. «Расставь заново» — подтверждённый жест (R8), и
   * после него отмена одного давнего перетаскивания вернула бы ОДНУ ноду в место, которого на
   * экране больше нигде нет: это не «отменил», а «поломал заново». Формовые записи он не трогает —
   * последовательность шагов сбросом раскладки не менялась.
   */
  const resetPositions = useCallback(() => {
    if (stepTransactionRef.current) return;
    setHistory(dropMove(history.current));
    prefs.reset();
  }, [prefs, setHistory]);

  /** Выход шага, как его читает движок сборки: щит переименования сверяется с ним же. */
  const outputUnitKeyOf = (i: number) =>
    (getValues(`operations.${i}.outputUnitKey`) as string) ?? '';

  /**
   * Входы шага — второй читатель щита, нужный ПЕРЕИМЕНОВАНИЮ: его инверсия правит не только
   * выходы, и «переписанное место всё ещё носит мой ключ» надо спрашивать у обоих видов мест.
   */
  const inputKeysOf = (i: number) =>
    ((getValues(`operations.${i}.inputKeys`) as string[]) ?? []) as string[];

  /**
   * ИНВЕРСИЯ ЗАПИСИ КАРКАСА — ОДНА НА ОБА РЕЖИМА ПО СМЫСЛУ: вернуть то, что стояло до записи.
   * Хвостовая пачка снимается удалением СВОИХ строк (`remove` — id стоящих шагов живут), замена —
   * снимком «до» целиком, с фото (`media[].mediaId`). Флаги `mediaCleared` / `assemblyCleared` —
   * как стояли: без отката replace поверх фото оставил бы `mediaCleared`, и следующая запись сняла
   * бы фото со шагов, которые отмена вернула. Номера шагов в дефектах — из снимка, по содержимому
   * дефекта, а не по его месту в массиве.
   *
   * Щит — `skeletonCanUndo`: вся карточка в том, что пишет отмена, та же, что оставила запись. Отказ — словами, и запись
   * снимается: тронутую пачку вернуть нельзя, не стерев чужую работу. Возвращает текст отказа.
   */
  /** Всё, что пишет отмена записи каркаса, — как оно стоит сейчас. */
  const undoStateNow = () => ({
    rows: (getValues('operations') ?? []) as unknown as SkeletonUndoState['rows'],
    mediaCleared: !!getValues('mediaCleared'),
    assemblyCleared: !!getValues('assemblyCleared'),
    issues: (getValues('issues') ?? []).map((iss) => iss.operationNumber ?? 0),
  });
  const undoSkeleton = (rec: Extract<Hist['undo'][number], { kind: 'skeleton' }>) => {
    if (frozen) return FROZEN_REFUSAL;
    if (!skeletonCanUndo(rec, undoStateNow())) {
      setHistory(dropUndoTop(history.current));
      return 'the card changed since the apply — nothing to undo';
    }
    applyToForm(() => {
      if (rec.mode === 'replace') {
        replace(structuredClone(rec.before.rows));
      } else {
        remove(Array.from({ length: rec.count }, (_, k) => rec.from + k));
      }
      setValue('mediaCleared', rec.before.mediaCleared, { shouldDirty: true });
      setValue('assemblyCleared', rec.before.assemblyCleared, { shouldDirty: true });
      const links = skeletonIssueLinks(rec.before.issues, getValues('issues') ?? []);
      for (const { index, operationNumber } of links) {
        setValue(`issues.${index}.operationNumber`, operationNumber, { shouldDirty: true });
      }
    });
    setSelected(rec.mode === 'replace' ? 0 : Math.max(0, rec.from - 1));
    setHistory(undoStep(history.current));
    onSkeletonUndone?.({ nonce: rec.nonce, undone: rec.count });
    return null;
  };

  // «undo» ПАНЕЛИ — та же инверсия, что ⌘Z, но только СВОЕЙ записи: на вершине чужая — отказ.
  const seenUndo = useRef<number | null>(skeletonUndoRequest?.seq ?? null);
  useEffect(() => {
    if (!skeletonUndoRequest || skeletonUndoRequest.seq === seenUndo.current) return;
    seenUndo.current = skeletonUndoRequest.seq;
    if (stepTransactionRef.current) {
      onSkeletonUndone?.({
        nonce: skeletonUndoRequest.nonce,
        undone: 0,
        refused: 'still saving',
      });
      return;
    }
    const top = peekUndo(history.current);
    if (top?.kind !== 'skeleton' || top.nonce !== skeletonUndoRequest.nonce) {
      onSkeletonUndone?.({
        nonce: skeletonUndoRequest.nonce,
        undone: 0,
        refused: 'a later change sits on top of it — undo that first',
      });
      return;
    }
    const refused = undoSkeleton(top);
    if (refused) onSkeletonUndone?.({ nonce: top.nonce, undone: 0, refused });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skeletonUndoRequest?.seq]);

  // Какую запись ⌘Z взял бы сейчас — панель показывает «undo» только ей и только пока щит пускает.
  const lastUndoable = useRef<number | null>(null);
  useEffect(() => {
    const top = peekUndo(histView);
    const n =
      top?.kind === 'skeleton' && !frozen && skeletonCanUndo(top, undoStateNow())
        ? top.nonce
        : null;
    if (n === lastUndoable.current) return;
    lastUndoable.current = n;
    onSkeletonUndoable?.(n);
  }, [histView, touchTick, fields, frozen, getValues, onSkeletonUndoable]);

  /**
   * ⌘Z и чип отмены — ЕДИНСТВЕННЫЕ вызыватели инверсии (⇧⌘Z — её зеркало ниже).
   *
   * ГЕЙТ ЗАМОРОЗКИ — ПО-РОДОВОЙ. На выпущенной карточке (R10) раскладывать можно, править нельзя:
   * значит отмена перестановки обязана РАБОТАТЬ, а формовая — отказать словами. Прежний общий гейт
   * резал оба рода скопом, и подвинутый на выпущенной карточке блок нельзя было вернуть вовсе.
   * Формовых записей на замороженной карточке к этому моменту и так нет — эффект заморозки (8/10)
   * их гасит, — но щит стоит поясом и подтяжками: гонка Release живёт в этом файле не первый раз.
   *
   * ПУСТАЯ ИСТОРИЯ — ТИХИЙ `return`, ни звука. Прямое требование владельца, и оно отменяет решение
   * ревью Ф4 («молчание на ⌘Z хуже»). Провалившийся guard молчанием НЕ покрывается: там запись
   * БЫЛА, и молчание читалось бы как «отменил», хотя не отменено ничего.
   */
  const undoRemoval = async (rec: RemoveEntry): Promise<boolean> => {
    const saved = rec.seamRows ?? { seams: [], poses: [] };
    return runStepRemovalUndoChange<OperationFormValue, { at: number }>(
      {
        step: { historyKey: rec.historyKey },
        row: structuredClone(rec.row),
        rows: structuredClone(saved),
        operationNumber: rec.operationNumber ?? 0,
        candidateKeys: rec.cleanupKeys ?? linkKeys(rec.row),
      },
      {
        alreadyBack: () =>
          ((getValues('operations') ?? []) as OperationFormValue[]).some(
            (op) => op.historyKey === rec.historyKey,
          ),
        close: () => {
          if (techCardId && rec.operationNumber)
            clearStepRemovalOwed(techCardId, rec.historyKey, rec.operationNumber);
          if (peekUndo(history.current) === rec) setHistory(dropUndoTop(history.current));
        },
        validate: () => {
          const seamState = useSeamsStore.getState();
          const operations = (getValues('operations') ?? []) as OperationFormValue[];
          const rowKeys = operations.map((op) => op.historyKey ?? '');
          const confirmedSeamKeys = new Set(
            [...seamState.server, ...seamState.poses].map((row) => row.seamKey),
          );
          const bindingChanged = rec.binding?.patches.some((patch) => {
            const operation = operations.find((row) => row.historyKey === patch.historyKey);
            return (
              !operation ||
              JSON.stringify(operation.inputKeys ?? []) !== JSON.stringify(patch.after.inputKeys) ||
              JSON.stringify(operation.seamKeys ?? []) !== JSON.stringify(patch.after.seamKeys)
            );
          });
          const keys = cardKeysNow();
          for (const strip of rec.binding?.stripsBefore ?? []) {
            const stripKey = strip.lineKey?.trim();
            if (stripKey) keys.pieceKeys.add(stripKey);
          }
          return frozenRef.current
            ? FROZEN_REFUSAL
            : peekUndo(history.current) !== rec
              ? 'the sequence has changed since'
              : bindingChanged
                ? 'the sequence has changed since'
                : removeUndoRefusal(rec, {
                    rowKeys,
                    ...keys,
                    seamKeys: restorableSeamKeys(confirmedSeamKeys, saved),
                  });
        },
        settle: waitForRemovalCleanup,
        // A cleanup delete may have landed unseen: the card itself, from the server, not the cache.
        readServer: async () => (techCardId ? readCardForStepUndo(techCardId) : false),
        cutHistory: () => undoHistoryApi.cut('step-removal-undo'),
        rows: () => {
          const seamState = useSeamsStore.getState();
          return { seams: seamState.server, poses: seamState.poses };
        },
        restore: (row, keyMap) => {
          const rowKeys = ((getValues('operations') ?? []) as OperationFormValue[]).map(
            (op) => op.historyKey ?? '',
          );
          const at = removeRestoreIndex(rec.before, rec.historyKey, rowKeys);
          applyToForm(() => {
            if (rec.binding) {
              const current = structuredClone((getValues('cutStrips') ?? []) as CutStrip[]);
              const afterKeys = new Set(
                rec.binding.stripsAfter.map((strip) => strip.lineKey?.trim() ?? ''),
              );
              const removed = rec.binding.stripsBefore
                .filter((strip) => !afterKeys.has(strip.lineKey?.trim() ?? ''))
                .map((strip) => ({
                  ...structuredClone(strip),
                  seamKey: strip.seamKey
                    ? keyMap.get(strip.seamKey) ?? strip.seamKey
                    : strip.seamKey,
                }));
              const restored = [...current];
              for (const strip of removed) {
                const stripKey = strip.lineKey?.trim() ?? '';
                if (!stripKey || restored.some((currentStrip) => currentStrip.lineKey === stripKey))
                  continue;
                const home = rec.binding.stripsBefore.findIndex(
                  (currentStrip) => currentStrip.lineKey?.trim() === stripKey,
                );
                let target = restored.length;
                for (let distance = 1; distance < rec.binding.stripsBefore.length; distance += 1) {
                  const before = rec.binding.stripsBefore[home - distance]?.lineKey?.trim();
                  const beforeAt = before
                    ? restored.findIndex((currentStrip) => currentStrip.lineKey?.trim() === before)
                    : -1;
                  if (beforeAt >= 0) {
                    target = beforeAt + 1;
                    break;
                  }
                  const after = rec.binding.stripsBefore[home + distance]?.lineKey?.trim();
                  const afterAt = after
                    ? restored.findIndex((currentStrip) => currentStrip.lineKey?.trim() === after)
                    : -1;
                  if (afterAt >= 0) {
                    target = afterAt;
                    break;
                  }
                }
                restored.splice(target, 0, strip);
              }
              setValue('cutStrips', restored as never, { shouldDirty: true });
              const operations = (getValues('operations') ?? []) as OperationFormValue[];
              for (const patch of rec.binding.patches) {
                const patchIndex = operations.findIndex(
                  (operation) => operation.historyKey === patch.historyKey,
                );
                if (patchIndex < 0) continue;
                setValue(`operations.${patchIndex}.inputKeys`, [...patch.before.inputKeys], {
                  shouldDirty: true,
                });
                setValue(
                  `operations.${patchIndex}.seamKeys`,
                  patch.before.seamKeys.map((key) => keyMap.get(key) ?? key),
                  { shouldDirty: true },
                );
              }
            }
            remapIssues((old) => (old >= at ? old + 1 : old));
            // A label undo that ran while this step was out owes it those refs.
            insert(at, withOwedLabelRefs(row, getValues), { shouldFocus: false });
            for (const i of issuesToRelink(rec.issues, getValues('issues') ?? [])) {
              setValue(`issues.${i}.operationNumber`, operationStepNumber(at), {
                shouldDirty: true,
              });
            }
          });
          return { at };
        },
        change: (input) =>
          issueTransactionWrite(
            () =>
              stepSeams?.writes.change(input, { verb: 'undo', quiet: true }) ??
              Promise.resolve({ ok: false as const, why: STILL_SAVING }),
          ),
        clearOwed: () => {
          if (techCardId && rec.operationNumber)
            clearStepRemovalOwed(techCardId, rec.historyKey, rec.operationNumber);
        },
        finishHistory: () => setHistory(finishUndo(history.current, rec, true)),
        select: ({ at }) => setSelected(at),
        refuse: (why) => refuseGesture('SEQUENCE', 'not undone', why),
        unsettled: STILL_SAVING,
      },
    );
  };

  const redoRemoval = async (rec: RemoveEntry): Promise<boolean> => {
    const operations = (getValues('operations') ?? []) as OperationFormValue[];
    const index = operations.findIndex((op) => op.historyKey === rec.historyKey);
    if (index < 0 || foldsClosingOn(operations, index).length > 0) {
      setHistory(dropRedoTop(history.current));
      refuseGesture('SEQUENCE', 'nothing to redo', 'the sequence has changed since');
      return false;
    }
    return removeOperation(index, {
      preserveHistory: true,
      redo: true,
      recordRemoval: (fresh) => {
        if (peekRedo(history.current) !== rec) return;
        setHistory(pushUndo(dropRedoTop(history.current), fresh));
      },
    });
  };

  const performUndoGesture = async () => {
    const rec = peekUndo(history.current);
    if (!rec) return; // тишина: отменять нечего, и говорить не о чем
    if (rec.kind !== 'move' && frozen) {
      refuseGesture('SEQUENCE', 'frozen', FROZEN_REFUSAL);
      return;
    }
    if (rec.kind === 'skeleton') {
      const refused = undoSkeleton(rec);
      if (refused) {
        refuseGesture('SEQUENCE', 'not undone', refused);
        onSkeletonUndone?.({ nonce: rec.nonce, undone: 0, refused });
      }
      return;
    }
    if (rec.kind === 'remove') {
      await undoRemoval(rec);
      return;
    }
    if (!canUndo(rec, fields, outputUnitKeyOf, inputKeysOf)) {
      // Ряд строк уехал (чаще всего — ресет формы после save). Умирает ВСЯ формовая половина
      // истории, а не одна запись: они все из той же, уже несуществующей эпохи. Раскладочные живут.
      setHistory(dropStale(history.current));
      refuseGesture('SEQUENCE', 'nothing to undo', 'the sequence has changed since');
      return;
    }
    if (rec.kind === 'move') {
      prefs.restore(rec.back);
    } else if (rec.kind === 'append' || rec.kind === 'insert') {
      // ОДНА ИНВЕРСИЯ НА ОБА РОДА: удалить строку по адресу. Дописывание и вставка расходятся
      // только в повторе — там надо знать, куда возвращать, — а обратно они идут одинаково.
      // Ремап ссылок дефектов уже внутри мутатора — своего удаления заводить нельзя (R3).
      const removed = await removeOperation(rec.index, { preserveHistory: true });
      if (!removed) return;
      applyToForm(() => {
        // Жест перезаписал `assemblyCleared` — инверсия возвращает и его.
        if (rec.clearedBefore !== undefined)
          setValue('assemblyCleared', rec.clearedBefore, { shouldDirty: true });
      });
      setHistory(finishUndo(history.current, rec, true));
      return;
    } else {
      // ОДНО НАЖАТИЕ ВОЗВРАЩАЕТ ВСЕ ТРИ ВИДА МЕСТ. Тем же переписывателем, что их и правил, — по
      // адресам, записанным жестом, а не по повторному скану: шаг, дописавший ссылку на НОВЫЙ ключ
      // уже после переименования, эту ссылку сделал сам, и отмена чужой работы не касается.
      applyToForm(() => rewriteUnitKeySites(rec, rec.from));
      // И РАСКЛАДКУ — ТЕМ ЖЕ НАЖАТИЕМ. Вернуть ссылки, оставив ноду под новым кодом, значит
      // оставить её в авто-раскладке: жест был один, и половин у него нет.
      prefs.restore(rec.posBack);
      // …и выделение: инверсия переименования — тоже переименование, только в другую сторону.
      setRenamedUnit({ from: rec.to, to: rec.from });
    }
    setHistory(undoStep(history.current));
  };
  const undoGesture = () =>
    runStepMutation(stepTransactionRef, setStepTransaction, performUndoGesture);

  const performRedoGesture = async () => {
    const rec = peekRedo(history.current);
    if (!rec) return; // та же тишина: возвращать нечего
    if (rec.kind !== 'move' && frozen) {
      refuseGesture('SEQUENCE', 'frozen', FROZEN_REFUSAL);
      return;
    }
    if (rec.kind === 'remove') {
      await redoRemoval(rec);
      return;
    }
    if (!canRedo(rec, fields, outputUnitKeyOf, inputKeysOf)) {
      setHistory(dropStale(history.current));
      refuseGesture('SEQUENCE', 'nothing to redo', 'the sequence has changed since');
      return;
    }
    if (rec.kind === 'move') {
      prefs.restore(rec.forward);
      setHistory(redoStep(history.current));
      return;
    }
    if (rec.kind === 'skeleton') {
      // ПОВТОР ЗАПИСИ КАРКАСА: те же строки (снова draft) и те же флаги, что ставила запись. Без
      // двухтактного захвата — запись адресуется позицией и меткой, а не `fieldId`.
      applyToForm(() => {
        if (rec.mode === 'replace') {
          remapIssues(() => null);
          replace(structuredClone(rec.after.rows));
        } else {
          append(structuredClone(rec.after.rows));
        }
        setValue('mediaCleared', rec.after.mediaCleared, { shouldDirty: true });
        setValue('assemblyCleared', rec.after.assemblyCleared, { shouldDirty: true });
      });
      setSelected(rec.from);
      setHistory(redoStep(history.current));
      onSkeletonUndone?.({ nonce: rec.nonce, undone: 0, redone: rec.count });
      return;
    }
    if (rec.kind === 'append') {
      // ПОВТОР СОЗДАНИЯ ИДЁТ ЧЕРЕЗ ТОТ ЖЕ ДВУХТАКТНЫЙ ЗАХВАТ: RHF выдаёт новой строке НОВЫЙ id, и
      // запись, вернувшаяся в стопку отмены со старым, отказала бы на первом же ⌘Z. Поэтому запись
      // снимается со стопки возврата здесь, а в стопку отмены её кладёт эффект `[fields]`.
      setHistory(dropRedoTop(history.current));
      pendingAppend.current = {
        kind: 'append',
        index: rec.index,
        expectedLength: rec.index + 1,
        row: rec.row,
        label: rec.label,
        redone: true,
        ...(rec.clearedBefore !== undefined ? { clearedBefore: rec.clearedBefore } : {}),
      };
      applyToForm(() => {
        append({ ...rec.row });
        if (rec.clearedBefore !== undefined) {
          setValue('assemblyCleared', false, { shouldDirty: true });
        }
      });
      setSelected(rec.index);
      return;
    }
    if (rec.kind === 'insert') {
      // ТОТ ЖЕ ДВУХТАКТНЫЙ ЗАХВАТ, ЧТО У СОЗДАНИЯ, и по той же причине: RHF выдаёт вернувшейся
      // строке НОВЫЙ id. Отличие ровно одно — позиция берётся ИЗ ЗАПИСИ: повтор обязан вернуть шаг
      // туда, откуда его сняли, иначе ⇧⌘Z молча превращал бы вставку в дописывание.
      setHistory(dropRedoTop(history.current));
      pendingAppend.current = {
        kind: 'insert',
        index: rec.index,
        expectedLength: fields.length + 1,
        row: rec.row,
        label: rec.label,
        redone: true,
        ...(rec.clearedBefore !== undefined ? { clearedBefore: rec.clearedBefore } : {}),
      };
      applyToForm(() => {
        // Ремап ссылок дефектов — как у прямого жеста: строки ниже адреса снова едут вниз.
        remapIssues((old) => (old >= rec.index ? old + 1 : old));
        insert(rec.index, { ...rec.row });
        if (rec.clearedBefore !== undefined) {
          setValue('assemblyCleared', false, { shouldDirty: true });
        }
      });
      setSelected(rec.index);
      return;
    }
    applyToForm(() => rewriteUnitKeySites(rec, rec.to));
    prefs.restore(rec.posForward); // зеркало отмены: раскладка возвращается тем же нажатием
    setRenamedUnit({ from: rec.from, to: rec.to });
    setHistory(redoStep(history.current));
  };
  const redoGesture = () =>
    runStepMutation(stepTransactionRef, setStepTransaction, performRedoGesture);

  // --- общее для ВСЕХ ТРЁХ видов ----------------------------------------------------------------
  //
  // Подпись шага и имя детали считаются в одном экземпляре по той же причине, по которой в одном
  // экземпляре живут мутаторы: разойдутся — разойдутся молча, и «шаг 30» на схеме перестанет
  // совпадать с «шагом 30» в фулскрине.

  /**
   * Короткая подпись шага — ТА ЖЕ, ЧТО НА ОСТАЛЬНЫХ ЭКРАНАХ: один вызов композитора и ни одной
   * своей ступени поверх него.
   *
   * ЗАМЕТКА ЕДЕТ ВНУТРЬ, А НЕ ВПЕРЁД. Здесь она стояла ПЕРЕД вызовом и потому била даже названную
   * работу: шаг с работой `moscow_hem` и непустой заметкой рельс звал «Hem — rolled (Moscow) ·
   * front», а схема сборки и фулскрин — текстом заметки. Одна строка формы, два имени на двух
   * экранах, и на схеме — ровно то слово, которое композитор считает ПОСЛЕДНЕЙ ступенью: у него
   * заметка это аварийный выход для шага, который формулой не описывается («work» не названа,
   * глагол вырождается в «step», зоны нет), а не заголовок по умолчанию.
   *
   * ФОЛБЭК ПРИ ЭТОМ ЦЕЛ, и это не оговорка: композитор приходит к первой строке заметки САМ, в той
   * же точке, где приходил, — просто теперь он единственный, кто решает, когда до неё дошло.
   */
  // Схема и фулскрин печатают шаг этим словом — пометка черновика каркаса едет в них отсюда же,
  // без второго провода через все виды (в рельсе списка у неё свой узел, `draft`).
  const labelOfStep = (i: number) =>
    (operationHeading({
      operationType: getValues(`operations.${i}.operationType`) as Parameters<
        typeof operationHeading
      >[0]['operationType'],
      machineType: getValues(`operations.${i}.machineType`) as common_TechCardMachineType,
      seamClass: getValues(`operations.${i}.seamClass`) as string,
      topstitchMode: getValues(`operations.${i}.topstitchMode`) as Parameters<
        typeof operationHeading
      >[0]['topstitchMode'],
      // Схема сборки называет шаг тем же словом, что рельс: работа названа — её подпись (R8).
      work: getValues(`operations.${i}.work`) as string,
      workCatalog,
      zone: getValues(`operations.${i}.zone`) as Parameters<typeof operationHeading>[0]['zone'],
      pieceNames: [],
      note: getValues(`operations.${i}.note`) as string,
    }) || 'step') + (draftIds.has(fields[i]?.id ?? '') ? ' · draft' : '');

  const pieceNameOf = (k: string) => pieces.find((p) => p.lineKey === k)?.name ?? k;
  const cadOperationNavigation: PatternImportDxfPhaseECadOperationNavigationV1 = {
    schemaVersion: PATTERN_IMPORT_DXF_PHASE_E_CAD_OPERATION_NAVIGATION_V1,
    selectedIndex,
    items: fields.map((field, index) => {
      const row = cadNavigationRows[index];
      const storedNumber = Number(row?.operationNumber ?? 0);
      const operationNumber =
        Number.isSafeInteger(storedNumber) && storedNumber > 0 ? storedNumber : (index + 1) * 10;
      const inputKeys = (row?.inputKeys ?? []).map((key) => key.trim()).filter(Boolean);
      const seamKeys = (row?.seamKeys ?? []).map((key) => key.trim()).filter(Boolean);
      const outputKey = row?.outputUnitKey?.trim() ?? '';
      const bomLineKeys = (row?.bomLineKeys ?? []).map((key) => key.trim()).filter(Boolean);
      const missing = errorIndices.has(index);
      const broken = brokenSteps.has(index);
      const review = Boolean(reviewKinds[index]);
      const draft = draftIds.has(field.id);
      const warnings = [
        missing ? 'required fields' : null,
        broken ? 'assembly dependency' : null,
        review ? 'review' : null,
      ].filter((warning): warning is string => Boolean(warning));
      return {
        index,
        operationNumber,
        title: labelOfStep(index).replace(/ · draft$/, ''),
        work: row?.work?.trim() || null,
        typeLabel: row?.operationType
          ? OPERATION_TYPE_LABELS[row.operationType] ?? row.operationType
          : null,
        status: {
          missing,
          broken,
          problem: problemIndices.has(index),
          draft,
          review,
        },
        context: {
          inputs: inputKeys.map((key) => ({ key, label: pieceNameOf(key) })),
          seamKeys,
          output: outputKey
            ? { key: outputKey, label: row?.outputUnitName?.trim() || outputKey }
            : null,
          bomRefs: bomLineKeys.map((key) => ({
            key,
            label: bomItems.find((line) => line.lineKey?.trim() === key)?.name?.trim() || key,
          })),
          warnings,
        },
      };
    }),
  };
  const unplacedReuploadedKeys = unplacedPieceKeys(
    [...reuploadedPieceKeys],
    (getValues('operations') ?? []) as CardOperation[],
  ).filter((key) => pieces.some((piece) => piece.lineKey === key));
  const reuploadedPieceDoors = unplacedReuploadedKeys.map((pieceKey, index) => {
    const piece = pieces.find((row) => row.lineKey === pieceKey);
    const pieceName = piece?.name?.trim() || 'piece';
    const shape = pieceShapes?.get(pieceRefKey(pieceKey)) ?? null;
    return (
      <AddDoor
        key={pieceKey}
        afterRows={index === 0 && fields.length > 0}
        onClick={() => addReuploadedPiece(pieceKey)}
        aria-label={`add ${pieceName} to assembly`}
      >
        <span className='flex min-w-0 items-center gap-1'>
          <PieceSilhouette
            found={shape}
            boxClassName={`m-0 size-4 ${SILHOUETTE_INK}`}
            boxPx={{ w: 16, h: 16 }}
          />
          <span className='truncate'>{pieceName}</span>
        </span>
      </AddDoor>
    );
  });

  const pickStepInline = (i: number) => {
    setSelected(i);
    // Схема отправила к шагу — редактор обязан оказаться перед глазами, иначе «открыть шаг»
    // открывает его за пределами экрана.
    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  };

  // АДРЕС ЗОВЁТ К ШАГУ: `?op=460` (номер операции) или `?unit=base` (ключ выпускаемого узла). Это
  // посадочная полоса якорей аудита сборки — «op:460» из находки приезжает сюда через `navTo`.
  //
  // ЖЕСТ ТОТ ЖЕ, ЧТО У СХЕМЫ СБОРКИ, и намеренно тот же: `setSelected` + прокрутка редактора в
  // кадр — второй способ «показать шаг» разошёлся бы с первым ровно в тех случаях, где это дороже
  // всего (открытый фулскрин, редактор на другом шаге).
  //
  // ПАРАМЕТР СНИМАЕТСЯ СРАЗУ И ВСЕГДА, тем же идиомом, что `fs` (функциональный апдейтер, чтобы
  // не затереть соседей; `replace`, чтобы прыжок не засорял Back). Иначе F5 через полчаса снова
  // утаскивал бы человека к шагу, о котором он давно забыл, — и снимать его надо и в случае
  // ПРОМАХА тоже, иначе адрес остаётся заряженным навсегда.
  //
  // ПРОМАХ МОЛЧИТ. Номера операций позиционные и перештамповываются на сохранении, так что ссылка
  // из старого отчёта может указывать в никуда; выбор «ближайшего» шага показал бы не тот, о
  // котором находка, а прокрутка наверх выглядела бы как поломка. Ничего не происходит — это
  // честнее обоих.
  //
  // `opi` — ИНДЕКС шага в форме (0-based), не номер: его ставит перезалив DXF, когда метки легли
  // на шаги, у которых номера ещё нет (join разреза, шаги до первого сохранения).
  const opParam = params.get('op');
  const unitParam = params.get('unit');
  const opiParam = params.get('opi');
  useEffect(() => {
    if (opParam == null && unitParam == null && opiParam == null) return;
    const ops = (getValues('operations') ?? []) as Array<{
      operationNumber?: number;
      outputUnitKey?: string;
    }>;
    let idx = -1;
    if (opiParam != null) {
      const n = Number(opiParam);
      if (Number.isInteger(n) && n >= 0 && n < ops.length) idx = n;
    }
    if (idx < 0 && opParam != null) {
      const n = parseInt(opParam, 10);
      // Сверка по СОХРАНЁННОМУ номеру, без «а вдруг это кратное десяти» — та же граница, что у
      // `remapIssues`: подставленный номер увёл бы к чужому шагу молча.
      if (Number.isFinite(n) && n > 0) {
        idx = ops.findIndex((o) => (o?.operationNumber ?? 0) === n);
      }
    }
    if (idx < 0 && unitParam != null) {
      const key = unitParam.trim();
      if (key) idx = ops.findIndex((o) => (o?.outputUnitKey ?? '').trim() === key);
    }
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.delete('op');
        p.delete('unit');
        p.delete('opi');
        return p;
      },
      { replace: true },
    );
    if (idx < 0) return;
    setSelected(idx);
    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  }, [opParam, unitParam, opiParam, getValues, setParams]);

  // --- фулскрин: ТРЕТИЙ ВИД ---------------------------------------------------------------------
  //
  // Открытость живёт в URL: F5 возвращает туда же, ссылкой можно поделиться, Back работает. Правил
  // у записи два, и оба неочевидны. ФУНКЦИОНАЛЬНЫЙ апдейтер — потому что снимок `params` в замыкании
  // затирает всё, что успели поставить соседи (открытый ящик задач, вкладка); `{ replace: true }` —
  // потому что вход и выход из вида не событие истории: без него Back начинает возить по фулскрину
  // вместо того, чтобы уводить со страницы.
  const fsOpen = params.get('fs') === '1';
  const fsChipRef = useRef<HTMLElement>(null);
  /** Автооткрытие — это `?fs=1`, ПРИШЕДШИЙ С АДРЕСОМ, а не поставленный рукой. */
  const fsFromUrl = useRef(params.get('fs') === '1');
  const fsAutoResolved = useRef(false);

  const setFullscreen = useCallback(
    (on: boolean) => {
      if (on) fsAutoResolved.current = true; // ручной вход подавлению больше не подлежит
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (on) {
            p.set('fs', '1');
            // Фулскрин — вид ВКЛАДКИ СБОРКИ. Пришедший по ссылке без `tab` иначе открывал бы
            // оверлей над заголовком карточки, а по выходу оставлял бы человека не там, где он
            // только что работал.
            p.set('tab', 'assembly-order');
          } else {
            p.delete('fs');
          }
          return p;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  // The seam walk lives in the URL too: a reload returns to it, Back leaves the page.
  const walkOpen = params.get('walk') === '1' && !fsOpen && !!techCardId;
  const setWalk = useCallback(
    (on: boolean) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (on) {
            p.set('walk', '1');
            p.set('tab', 'assembly-order');
          } else {
            p.delete('walk');
          }
          return p;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  // ЧЕРНОВИК СИЛЬНЕЕ АДРЕСА. Восстановленный черновик объявляет себя коллаутом в корне карточки —
  // под оверлеем его не видно, а «restore», нажатый после выхода, затёр бы всю работу, сделанную в
  // фулскрине. Поэтому автооткрытие по адресу подавляется; ручной вход позже работает как обычно.
  //
  // Не «эффект на маунт»: `draft.pending` вычисляется эффектом РОДИТЕЛЯ, а детские эффекты бегут
  // раньше родительских — на маунте здесь всегда false.
  useEffect(() => {
    if (fsAutoResolved.current || !fsFromUrl.current || !draftPending) return;
    fsAutoResolved.current = true;
    setFullscreen(false);
  }, [draftPending, setFullscreen]);

  // ВКЛАДКА ДОПИСЫВАЕТСЯ И ПРИШЕДШЕМУ ПО ССЫЛКЕ `?fs=1`, а не только ручному входу. Вкладки
  // смонтированы все сразу, поэтому оверлей открывается и поверх заголовка карточки — а по выходу
  // человек оказывается не там, где только что работал.
  //
  // ОДНА ЗАМЕНА АДРЕСА НА ВИЗИТ — РЕФОМ, А НЕ ОБЕЩАНИЕМ В КОММЕНТАРИИ. Безусловный энфорсер
  // спорит с любым другим писателем `tab` до бесконечности: ревью Ф3 поймало ровно такую петлю с
  // фолбэком `navTo('header')` на IDEA-карточке, где вкладки CONSTRUCTION нет вовсе. Петля
  // разорвана в `index.tsx` (там `?fs=1` снимается первым), но лечить надо и сторону, которая
  // спорит: энфорсер пишет один раз за визит и уступает. Уступить здесь правильно всегда — свою
  // вкладку он уже назвал, а всякий, кто перебил его после этого, знает о видимости вкладок
  // больше, чем поле операций.
  const tabParam = params.get('tab');
  const tabEnforced = useRef(false);
  useEffect(() => {
    if (!fsOpen) {
      tabEnforced.current = false;
      return;
    }
    if (tabEnforced.current || tabParam === 'assembly-order') return;
    tabEnforced.current = true;
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set('tab', 'assembly-order');
        return p;
      },
      { replace: true },
    );
  }, [fsOpen, tabParam, setParams]);

  // ФОКУС ВОЗВРАЩАЕТСЯ НА ЧИП ВХОДА РУКАМИ. Radix возвращает его на элемент, который был активным
  // при открытии, но чип живёт внутри блока, который на время фулскрина не рендерится вовсе — то
  // есть возвращать Radix некуда, и фокус уходит на body.
  const wasFsOpen = useRef(fsOpen);
  useEffect(() => {
    const closed = wasFsOpen.current && !fsOpen;
    wasFsOpen.current = fsOpen;
    if (!closed) return;
    requestAnimationFrame(() => fsChipRef.current?.focus());
  }, [fsOpen]);

  // И ЗЕРКАЛЬНО — ФОКУС ПОСЛЕ ДИАЛОГА СОЗДАНИЯ, СНАРУЖИ ВНУТРЬ. Через этот диалог проходит КАЖДОЕ
  // создание шага, и он единственная модалка фулскрина, которая живёт СНАРУЖИ него: диалог нужен
  // обоим видам и потому смонтирован всегда, вне блока `sequence`. Значит `Dialog.Content` экрана
  // отсюда не достать ни `closest`, ни ref-ом — экран находит себя сам, по своему признаку, и это
  // делает `restoreScreenFocus`, отданная диалогу пропом `onCloseAutoFocus` (у его монтирования
  // ниже).
  //
  // ИМЕННО ПРОПОМ, А НЕ ЭФФЕКТОМ НА ЗАКРЫТИИ `pendingCreate`. Эффект здесь стоял и был обязан
  // ждать кадр — не из осторожности, а по замеру: он бежит РАНЬШЕ, чем `Presence` снимает портал,
  // и на тот момент кнопка «cancel» ещё жива и держит фокус (стенд: возврат звался на 643.4мс,
  // `focusout … to null` приходил на 643.8) — guard видел живого владельца и не делал ничего.
  // Возврат, зависящий от такта рендера, однажды перестаёт попадать: достаточно чужой правки в
  // порядке эффектов или смены версии Radix. Radix зовёт проп ровно тогда, когда сам готов отдать
  // фокус, — такт ждать не нужно.

  // ДЕВЯТАЯ ТОЧКА СБРОСА (ревью Ф4) — ГРАНИЦА ВИЗИТА ФУЛСКРИНА, обе стороны. Восемь точек стерегут
  // массив и правки внутри фулскрина, но ⌘Z и чипы живут ТОЛЬКО в нём, а история — здесь, и она
  // переживала закрытие оверлея. Снаружи же шаг правится мимо всех восьми: редактор списка не имеет
  // focusin-сброса, «make it a unit» и «clear unit markup» пишут в форму напрямую. Сценарий
  // «create в фулскрине → закрыл → дописал заметку в списке → открыл → ⌘Z» сносил шаг ВМЕСТЕ с
  // заметкой — ровно то, от чего точка 6 стережёт добор детали. Отмена обещает «ой» сразу после
  // жеста; жест из прошлого визита — уже не «сразу».
  //
  // A REMOVAL OUTLIVES THE BORDER: it is keyed by `historyKey` and returns the step whole, so a step
  // removed in the list can still come back from the fullscreen and the other way round.
  useEffect(() => {
    clearFormHistory();
  }, [fsOpen, clearFormHistory]);

  // The list has no chip of its own: the card's UNDO is its door. REMOVE takes the focus away with
  // its button, so ⌘Z lands outside `data-history-owner` and has to reach this stack from there too.
  // The fullscreen answers for itself. A layout move has nothing to show here and stays in it.
  const undoHistoryApi = useUndoHistory();
  const setHistoryOwner = undoHistoryApi.setOwner;
  cutHistoryForCleanup.current = () => undoHistoryApi.cut('step-removal-cleanup');
  const historyDoors = useRef({ undo: undoGesture, redo: redoGesture });
  historyDoors.current = { undo: undoGesture, redo: redoGesture };
  useEffect(() => {
    if (fsOpen) {
      setHistoryOwner(null);
      return;
    }
    const undoTop = peekUndo(histView);
    const redoTop = peekRedo(histView);
    setHistoryOwner({
      undoDepth: undoTop && undoTop.kind !== 'move' ? histView.undo.length : 0,
      redoDepth: redoTop && redoTop.kind !== 'move' ? histView.redo.length : 0,
      undoLabel: undoTop?.label,
      redoLabel: redoTop?.label,
      undo: () => historyDoors.current.undo(),
      redo: () => historyDoors.current.redo(),
    });
  }, [fsOpen, histView, setHistoryOwner]);
  useEffect(() => () => setHistoryOwner(null), [setHistoryOwner]);

  const routeHistoryKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || event.altKey)
      return;
    const target = event.target as HTMLElement;
    const nativeTextInput =
      target instanceof HTMLInputElement &&
      ![
        'button',
        'checkbox',
        'color',
        'file',
        'hidden',
        'image',
        'radio',
        'range',
        'reset',
        'submit',
      ].includes(target.type);
    if (nativeTextInput || target instanceof HTMLTextAreaElement || target.isContentEditable)
      return;
    const undo = (event.metaKey || event.ctrlKey) && event.code === 'KeyZ' && !event.shiftKey;
    const redo =
      ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ' && event.shiftKey) ||
      (event.ctrlKey && !event.metaKey && event.code === 'KeyY');
    if (!undo && !redo) return;
    event.preventDefault();
    if (undo) void undoGesture();
    else void redoGesture();
  };

  // ONE editor node, two possible homes. OperationsField still owns the only useFieldArray and
  // react-hook-form tree; opening CAD unmounts the inline placement before the same editor is
  // mounted in its dock. Rendering both would register every operation control twice.
  const selectedZeroConnectPending = patternImportDxfPhaseEZeroConnectPendingForOperationV1(
    zeroConnectPendingHandoff,
    selectedIndex >= 0
      ? ((getValues('operations') ?? [])[selectedIndex] as OperationFormValue | undefined)
      : null,
  );
  const selectedZeroConnectExistingOperationPending =
    zeroConnectExistingOperationPending && selectedIndex >= 0
      ? (getValues('operations') ?? [])[selectedIndex]?.historyKey ===
        zeroConnectExistingOperationPending.historyKey
        ? zeroConnectExistingOperationPending
        : null
      : null;
  const selectedZeroConnectExistingLinkedN1Pending =
    zeroConnectExistingLinkedN1Pending && selectedIndex >= 0
      ? (getValues('operations') ?? [])[selectedIndex]?.historyKey ===
        zeroConnectExistingLinkedN1Pending.target.historyKey
        ? zeroConnectExistingLinkedN1Pending
        : null
      : null;
  const selectedOperationEditor =
    selectedIndex >= 0 ? (
      <OperationEditor
        key={`${fields[selectedIndex]?.id ?? 'op'}:${selectedIndex}`}
        noteSuggested={noteSuggested}
        revokeSuggestions={revokeSuggestions}
        index={selectedIndex}
        bomLines={bomItems}
        pieces={pieces}
        pieceShapes={pieceShapes}
        previousPieceShapes={previousPieceShapes}
        ghostKeys={ghostKeys}
        cloth={inlineCloth?.map ?? null}
        colorwayArticles={colorwayArticles}
        pinOptions={pinOptions}
        onInsertAfter={() => insertAfter(selectedIndex)}
        onRemove={() => requestRemoveOperation(selectedIndex)}
        onMarkReviewed={() => markReviewed(selectedIndex)}
        onReviewAccepted={() => acceptReview(selectedIndex)}
        onFlashPieces={flashPieces}
        onActiveBomChange={onActiveBomChange}
        onEdit={clearFormHistory}
        onDropPiece={addInputToOperation}
        onReplaceGhost={replaceStepGhost}
        onRemoveGhost={removeStepGhost}
        mediaUrls={operationMediaUrls}
        serverOperations={savedCard?.techCard?.operations}
        isEditorFrozen={isEditorFrozen}
        onStitchEditCapabilitiesChange={publishStitchEditCapabilities}
        frozen={editorFrozen}
      />
    ) : null;

  if (workbenchOnly) {
    return (
      <div
        className='min-w-0'
        data-assembly-workbench-surface=''
        data-history-owner='construction'
        onKeyDown={routeHistoryKey}
      >
        {selectedIndex >= 0 ? (
          <div className='min-w-0' data-selected-operation-cad-owner=''>
            {selectedZeroConnectExistingLinkedN1Pending ? (
              <ZeroConnectExistingLinkedN1Action
                key={selectedZeroConnectExistingLinkedN1Pending.target.historyKey}
                pending={selectedZeroConnectExistingLinkedN1Pending}
                owner={zeroConnectExistingLinkedN1Owner}
              />
            ) : null}
            {selectedZeroConnectExistingOperationPending ? (
              <ZeroConnectExistingOperationAction
                key={selectedZeroConnectExistingOperationPending.historyKey}
                pending={selectedZeroConnectExistingOperationPending}
                owner={zeroConnectExistingOperationOwner}
              />
            ) : null}
            {selectedZeroConnectPending ? (
              <ZeroConnectPostSaveAction
                key={selectedZeroConnectPending.historyKey}
                index={selectedIndex}
                pending={selectedZeroConnectPending}
                owner={zeroConnectPostSaveOwner}
                durablePersistence={
                  zeroConnectDurableRetry?.pending === selectedZeroConnectPending
                    ? zeroConnectDurableRetry
                    : null
                }
                onRetryDurablePersistence={retryZeroConnectDurablePersistence}
              />
            ) : null}
            <PatternImportDxfPhaseEAssemblyOrderEntryMountV1
              techCardId={techCardId}
              selectedIndex={selectedIndex}
              operationsPanel={
                cadOperationEditorOwnership.renderInWorkbench ? selectedOperationEditor : undefined
              }
              operationNavigation={cadOperationNavigation}
              onSelectOperation={setSelected}
              cadCommandAuthoringHandoff={cadCommandAuthoringHandoff}
              zeroConnectAuthoringHandoff={zeroConnectAuthoringHandoff}
              emptyOperationConnectionPending={Boolean(selectedZeroConnectExistingOperationPending)}
              crossScopeAuthoringHandoff={crossScopeAuthoringHandoff}
              pressAuthoringHandoff={pressAuthoringHandoff}
              stitchEditCapabilities={stitchEditCapabilities ?? undefined}
              onEditStitchField={editStitchField}
              exactNApplicationOwner={exactNApplicationOwner}
              exactNSession={exactNSession}
              workbenchOpen={cadWorkbenchOpen}
              autoOpen={assemblyTableActive}
              onOpenChange={setCadWorkbenchOpen}
              frozen={frozen}
            />
          </div>
        ) : (
          <div className='min-w-0' data-zero-operation-cad-owner=''>
            <PatternImportDxfPhaseECadTableTopLevelZeroOperationMountV1
              techCardId={techCardId}
              zeroConnectAuthoringHandoff={zeroConnectAuthoringHandoff}
              pressAuthoringHandoff={pressAuthoringHandoff}
              disabled={frozen}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className='space-y-stack' data-history-owner='construction' onKeyDown={routeHistoryKey}>
      <SectionHeader
        title='operations'
        action={
          <>
            <OperationsHeaderWarnings
              frozen={editorFrozen}
              onRatify={() => setRatifyOpen(true)}
              onStepProblem={(index) => setSelected(index)}
              onWarningCountChange={onWarningCountChange}
              stepProblems={stepProblems}
              cloth={clothWarning}
            />
            {headerAction}
          </>
        }
      />

      <StepNumberDrift />

      {/* ПУТЬ ОТСТУПЛЕНИЯ ЖИВЁТ СНАРУЖИ ЛОТКА. Лоток прячется при нуле операций, а именно там
          отказ щита и настигает: у сохранённой карточки снимки есть, в форме шагов не осталось,
          сервер требует объявить намерение — и кнопка, которой это делают, оказалась бы за
          `hidden`. Отказ, из которого нет выхода, хуже отказа. */}
      {/* Без внешнего условия: компонент сам решает, показываться ли, и знает про ОБА источника —
          снимки в форме и снимки сохранённой карточки. Внешнее условие про второй источник
          прятало кнопку там, где снимки добавили, но ещё не сохранили. */}
      <ChipRow>
        <ClearOperationMediaButton storedHasMedia={storedHasMedia} frozen={editorFrozen} />
        {/* ТА ЖЕ ПРИЧИНА, ЧТО У СОСЕДА СЛЕВА, и её пришлось усвоить дважды: кнопка снятия
            разметки узлов жила ВНУТРИ лотка деталей, а лоток прячется при нуле операций. Сценарий
            отказа ровно такой: у сохранённой карточки узлы есть, технолог удалил все шаги, чтобы
            пересобрать последовательность, сервер требует объявить намерение — и кнопка, которой
            это делают, оказалась за `hidden`. Починку применили к одному щиту из двух. */}
        <ClearAssemblyButton
          pieces={pieces}
          storedHasUnits={storedHasUnits}
          frozen={editorFrozen}
        />
      </ChipRow>

      {/* piece tray — click a chip to add it to the open step, or drag it onto any step. Hidden
          while the sequence is empty: with nothing to attach a piece TO, every chip in it is a
          dead end and the strip only reports «нет операций». */}
      <div ref={trayRef} className={cn(fields.length === 0 && 'hidden')}>
        <Toolbar sticky>
          <Text size='micro' variant='label' component='span' className='uppercase'>
            pieces
          </Text>
          {pieces.length === 0 ? (
            <Text size='micro' variant='label' component='span'>
              none
            </Text>
          ) : (
            <AssemblyTray
              pieces={pieces}
              pieceShapes={pieceShapes}
              cloth={inlineCloth?.map ?? null}
              tiled={tiled}
              highlighted={highlightPieces}
              stepIndex={selectedIndex}
              onAdd={(key) => addInputToOperation(selectedIndex, key)}
            />
          )}
          {/* Чип называет ДЕЙСТВИЕ, которое оператор увидит по приезде, а не абстрактное
              «добавить»: с чертежом это модалка сопоставления, без чертежа — ручная кнопка. */}
          <Chip dashed onClick={goToPiecesTab}>
            {hasDxf ? 'pieces' : '+ pattern files'}
          </Chip>
          {/* Only while the open step is asking for pieces: a standing «click → step N» explained
              an obvious control. */}
          {highlightPieces && (
            <>
              <ToolbarSpacer />
              <Text size='micro' component='span' className='font-bold'>
                {`click a piece → step ${(selectedIndex + 1) * 10}`}
              </Text>
            </>
          )}
        </Toolbar>
      </div>

      {/* Заглушка пустой последовательности уступает схеме, как только схему попросили. Карточка с
          деталями и нулём шагов — ПЕРВОЕ состояние любой тех-карты, и именно с него сборку и
          начинают; закрывать его заглушкой значило бы не пустить на схему ровно там, где она
          нужнее всего. */}
      {/* ПОКА ФУЛСКРИН ОТКРЫТ, БЛОК «SEQUENCE» НЕ РЕНДЕРИТСЯ ВОВСЕ — и накрыт условием ровно он.
          Два смонтированных `OperationEditor` на одни имена полей дали бы каждому полю двух
          писателей; а `AssemblyCreateDialog` и корневой `StepNumberDrift` живут СНАРУЖИ этого
          блока и остаются смонтированными всегда: диалог создания нужен фулскрину так же, как
          инлайну. */}
      {walkOpen && (
        <SeamWalk
          fields={fields}
          cardId={techCardId}
          frozen={editorFrozen}
          selectedIndex={selectedIndex}
          onExit={(index) => {
            setSelected(index);
            setWalk(false);
          }}
        />
      )}

      {fsOpen || walkOpen ? null : shouldShowLegacyAssemblyEmptyStateV1({
          assemblyTableActive,
          operationCount: fields.length,
          unplacedPieceCount: unplacedReuploadedKeys.length,
          effectiveMode,
        }) ? (
        <div className='flex flex-col items-center gap-2 border border-dashed border-borderColor px-3 py-8 text-center'>
          <Text size='micro' variant='label'>
            the assembly sequence is empty so far. add the first step.
          </Text>
          <div className='flex items-center gap-2'>
            <Button type='button' variant='main' size='sm' onClick={addOperation}>
              + operation
            </Button>
            {emptyAction}
            {pieces.length > 0 && (
              <Chip
                nonForm
                dashed
                onClick={() => setMode('schematic')}
                title='lay the pieces out and assemble units by gestures'
              >
                assemble on the schematic
              </Chip>
            )}
          </div>
        </div>
      ) : (
        // ОБЁРТКА, А НЕ ФРАГМЕНТ. Родитель — `space-y-stack`, то есть 10px между СВОИМИ детьми;
        // фрагмент своих детей в него и высыпает, и заголовок отъезжал от размеченного им
        // содержимого на 4px (`mb-1`) + 10px вместо положенных 4px. Подпись группы обязана
        // сидеть вплотную к тому, что подписывает, — иначе линейка читается как разделитель
        // между двумя разными вещами.
        <div>
          {/* ЗАГОЛОВОК ГРУППЫ ВЫНЕСЕН ИЗ КОЛОНКИ, КОТОРАЯ МЕНЯЕТ ШИРИНУ. Он жил внутри неё, а
              переключатель вида сидел в правом слоте — то есть был прижат к правому краю
              контейнера шириной то 520px (список), то во всю секцию (схема). Одно нажатие
              перебрасывало орган через полэкрана, и второе приходилось искать глазами. Здесь же
              он был `sticky` только в списке: у прокрученной страницы переключение роняло
              заголовок с прилипшей строки обратно в поток, то есть двигало его и по вертикали.

              Полоса заголовка одинакова в обоих режимах и не прилипает ни в одном, поэтому
              переключатель стоит на месте при любом состоянии прокрутки. Прилипание осталось у
              рельса списка: прилипающая полоса поверх полотна схемы мешала бы таскать узлы.

              Подсказка «⠿ drag» отсюда убрана. Она повторяла вводный абзац секции слово в слово
              («drag ⠿ to change the order») и вдобавок висела над схемой, где никакого ⠿ нет. */}
          {/* Отбивка снизу шире дефолтных 4px и равна 10px — шагу `stack`, на котором стоит вся
              секция (`space-y-stack` у родителя). Дефолт рассчитан на заголовок из ОДНОГО текста;
              этот держит ещё и орган, стал вдвое выше, и линейка под ним прижималась к первой
              строке содержимого. Правка местная: у прочих заголовков в приложении в слоте ничего
              не стоит, и трогать их ритм не за что. */}
          <GroupLabel
            flush
            className='mb-stack flex-wrap'
            lead={
              <ChipRow>
                <SequenceViewSwitch mode={effectiveMode} onMode={pickMode} />
                {/* `nonForm` — ОБЯЗАТЕЛЬНО: на выпущенной карточке всё это живёт под внешним
                    `<fieldset disabled>`, а он глушит настоящую кнопку насмерть. Смотреть и
                    раскладывать разрешено и там (R10), значит и вход обязан работать. */}
                <Chip
                  ref={fsChipRef}
                  nonForm
                  quiet
                  onClick={() => setFullscreen(true)}
                  title='open the assembly on a full-screen canvas'
                >
                  fullscreen
                </Chip>
                {/* ПЕЧАТЬ — СОХРАНЁННОЙ карточки, в новой вкладке: лист берёт GetTechCard, а не
                    черновик формы, поэтому у несохранённой карточки кнопки нет — печатать было бы
                    нечего, и кнопка, печатающая «не то, что на экране», хуже отсутствующей. */}
                {techCardId ? (
                  <span className='inline-flex items-center gap-1'>
                    <Chip nonForm quiet onClick={() => setWalk(true)} data-seam-walk-door=''>
                      seams
                    </Chip>
                    <Chip
                      nonForm
                      quiet
                      onClick={() =>
                        window.open(
                          workspacePath(
                            ROUTES.techCardAssemblyPrint.replace(':id', String(techCardId)),
                          ),
                          '_blank',
                          'noopener',
                        )
                      }
                      title='print saved steps in a new tab'
                    >
                      print
                    </Chip>
                  </span>
                ) : null}
              </ChipRow>
            }
          >
            sequence
          </GroupLabel>
          <div
            className={cn(
              'flex flex-col gap-3',
              effectiveMode === 'list' && 'lg:flex-row lg:items-start',
            )}
          >
            <div
              className={cn(
                'w-full',
                effectiveMode === 'list' &&
                  'lg:sticky lg:top-36 lg:w-[min(44%,32.5rem)] lg:shrink-0',
              )}
            >
              {effectiveMode === 'schematic' ? (
                <AssemblySchematic
                  blocks={grouping.schematicBlocks}
                  steps={grouping.schematicSteps}
                  res={grouping.res}
                  labelOf={labelOfStep}
                  pieceNameOf={pieceNameOf}
                  onPickStep={pickStepInline}
                  onCreate={openCreate}
                  pieceShapes={pieceShapes}
                  cloth={inlineCloth?.map ?? null}
                  smvOfBlock={grouping.smvOfBlock}
                  tailSmv={grouping.tailSmv}
                  positions={prefs.pos}
                  // ИНЛАЙНОВАЯ СХЕМА ПИШЕТ В ТУ ЖЕ ИСТОРИЮ, хотя ⌘Z в ней нет. Иначе жест,
                  // сделанный здесь, оказался бы невидим для истории, и первое же ⌘Z в фулскрине
                  // отменило бы что-то ДРУГОЕ — жест старше последнего. Сигнатура у инлайна
                  // одиночная (`key, at`), поэтому пачка из одной правки.
                  onMove={(key, at) => moveNodes([{ key, at }])}
                  onResetPositions={resetPositions}
                  // ВЕСТЬ ИДЁТ ОБОИМ ВИДАМ, а не одному: полуразведённый проп — ровно тот дефект,
                  // который этот раунд вычищал.
                  renamedUnit={renamedUnit}
                  orphanBoard={orphanBoard}
                  onInsertFoldPress={insertFoldPress}
                  frozen={editorFrozen}
                />
              ) : (
                <div className='lg:max-h-[calc(100dvh-16rem)] lg:overflow-y-auto'>
                  <SequenceRail
                    fields={fields}
                    grouped={grouped}
                    headerBefore={grouping.headerBefore}
                    looseSteps={grouping.looseSteps}
                    standaloneSteps={grouping.standaloneSteps}
                    selectedIndex={selectedIndex}
                    onSelect={(index) => {
                      if (window.matchMedia('(max-width: 63.999rem)').matches)
                        pickStepInline(index);
                      else setSelected(index);
                    }}
                    errorIndices={errorIndices}
                    brokenSteps={brokenSteps}
                    problemIndices={problemIndices}
                    activePin={activePin}
                    activeBom={activeBom}
                    pieceShapes={pieceShapes}
                    onHoverPin={(n) => onActivePinChange?.(n)}
                    onDropPiece={addInputToOperation}
                    // Перестановка остаётся МУТАТОРОМ ЭТОГО ФАЙЛА: гейт `frozen`, ремап
                    // issues[].operationNumber и сброс формовой истории (3/10) стоят у него.
                    onMoveOperation={moveOperation}
                    readPieceDrag={readPieceDrag}
                    // Каталог работ — ОДНОЙ подпиской на весь рельс: имя строки спрашивает работу.
                    workCatalog={workCatalog}
                    // Шаги каркаса, которых ещё никто не проверил (поле `draft`, 0410).
                    draftIds={draftIds}
                  />
                </div>
              )}
              {/* ИТОГ ЗАКРЫВАЕТ РЕЛЬС, ДВЕРЬ СТОИТ ЗА НИМ (O-48, ревью Codex T48-2). Итог — сразу
                  под последним шагом: его чернильная черта закрывает прогон шагов, а не дверь.
                  Дверь «+ operation» — после итога, на шаг (`mt-4`, 16px), пока шаги есть; у
                  пустого рельса итога нет вовсе, и дверь — его первая строка, без зазора. Тот же
                  порядок и те же зазоры — у рельса фулскрина. */}
              <RailTotal />
              {reuploadedPieceDoors}
              <AddDoor
                afterRows={fields.length > 0 || unplacedReuploadedKeys.length > 0}
                onClick={addOperation}
              >
                operation
              </AddDoor>
            </div>

            {selectedIndex >= 0 && (
              // ТОЧНАЯ РУЧКА ДЛЯ ПРОБЫ, как `data-rail-step` у строки рельса: «редактор перед
              // глазами» — это про КОРОБКУ редактора, а она выше заголовка и выше любого его
              // контрола. Меряя заголовок, проба меряла бы не то, что скроллится.
              <div
                ref={editorRef}
                data-step-editor='1'
                // K-12 · ВТОРАЯ КОЛОНКА ОБЯЗАНА УМЕТЬ СЖИМАТЬСЯ. Коробка стояла БЕЗ ЕДИНОГО
                // класса рядом с рельсом `lg:w-130 lg:shrink-0`, то есть её flex-минимум
                // разрешался в `min-width: auto` = min-content ВСЕГО редактора шага. Пока
                // min-content уже колонки, это незаметно (замерено: на окне 1280 редактор 768px
                // при доступных 768, на 1024 — 512 при 512, переполнения нет), но защиты не было
                // никакой: любой неразрывный контрол шире колонки утащил бы вбок всю страницу,
                // потому что ниже формы `min-w-0` в цепочке больше нет.
                // Соседний экран с точно такой же парой «липкий рельс 320 + редактор» делает это
                // правильно — construction-tab.tsx:764 (`min-w-0 … lg:flex-1`); здесь просто
                // забыли. `lg:flex-1` вешается ТОЛЬКО в режиме списка: в схематичном ряд стоит
                // колонкой, и там `flex-1` растягивал бы высоту, а не ширину.
                className={cn('min-w-0 scroll-mt-20', effectiveMode === 'list' && 'lg:flex-1')}
              >
                {selectedCadSemanticPending ? (
                  <CalloutBox
                    tone={selectedCadSemanticReceipt ? 'note' : 'warning'}
                    className='mb-2'
                  >
                    <div
                      className='flex flex-wrap items-center justify-between gap-2'
                      data-cad-semantic-persistence-upgrade=''
                    >
                      <div className='min-w-0'>
                        <Text component='p' size='micro' className='font-bold'>
                          CAD geometry persistence
                        </Text>
                        <Text component='p' size='micro'>
                          {selectedCadSemanticReceipt
                            ? 'Fresh DXF re-import exact-matched this same-session compile. Upgrade the existing draft rows in place.'
                            : cadSemanticSession.blocker?.detail ??
                              'Pending: compile and re-import the generated DXF through the ordinary Patterns import in this same card session.'}
                        </Text>
                        {cadSemanticUpgradeFeedback ? (
                          <Text component='p' size='micro' className='mt-1 font-bold'>
                            {cadSemanticUpgradeFeedback}
                          </Text>
                        ) : null}
                      </div>
                      <Button
                        type='button'
                        size='xs'
                        variant='main'
                        disabled={frozen || !selectedCadSemanticReceipt}
                        onClick={upgradeSelectedCadSemanticDrafts}
                      >
                        Verify re-import
                      </Button>
                    </div>
                  </CalloutBox>
                ) : null}
                {selectedZeroConnectPending ? (
                  <ZeroConnectPostSaveAction
                    key={selectedZeroConnectPending.historyKey}
                    index={selectedIndex}
                    pending={selectedZeroConnectPending}
                    owner={zeroConnectPostSaveOwner}
                    durablePersistence={
                      zeroConnectDurableRetry?.pending === selectedZeroConnectPending
                        ? zeroConnectDurableRetry
                        : null
                    }
                    onRetryDurablePersistence={retryZeroConnectDurablePersistence}
                  />
                ) : null}
                {selectedZeroConnectExistingOperationPending ? (
                  <ZeroConnectExistingOperationAction
                    key={selectedZeroConnectExistingOperationPending.historyKey}
                    pending={selectedZeroConnectExistingOperationPending}
                    owner={zeroConnectExistingOperationOwner}
                  />
                ) : null}
                {selectedZeroConnectExistingLinkedN1Pending ? (
                  <ZeroConnectExistingLinkedN1Action
                    key={selectedZeroConnectExistingLinkedN1Pending.target.historyKey}
                    pending={selectedZeroConnectExistingLinkedN1Pending}
                    owner={zeroConnectExistingLinkedN1Owner}
                  />
                ) : null}
                {cadOperationEditorOwnership.renderInline ? selectedOperationEditor : null}
              </div>
            )}
          </div>
        </div>
      )}

      {fsOpen && (
        <AssemblyFullscreen
          blocks={grouping.schematicBlocks}
          steps={grouping.schematicSteps}
          res={grouping.res}
          pieces={pieces}
          pieceNameOf={pieceNameOf}
          labelOf={labelOfStep}
          pieceShapes={pieceShapes}
          orphanBoard={orphanBoard}
          onInsertFoldPress={insertFoldPress}
          smvOfBlock={grouping.smvOfBlock}
          tailSmv={grouping.tailSmv}
          // ЦЕЛИКОМ, а не разложенный на positions/onMove/…: после Ф5б в объекте появятся ось и её
          // писатель, и они обязаны дойти до потребителя без правки этого файла.
          //
          // `reset` ПОДМЕНЁН ОБЁРТКОЙ, потому что сброс раскладки обязан унести и раскладочную
          // историю — иначе ⌘Z после «reset layout» вернул бы ОДНУ ноду в место, которого на
          // экране больше нет. Подменой, а не новым пропом: писатель раскладки у экрана один, и
          // второй канал к нему означал бы, что однажды позовут не тот.
          prefs={{ ...prefs, reset: resetPositions }}
          renamedUnit={renamedUnit}
          selectedIndex={selectedIndex}
          onPickStep={pickStepInline}
          setPendingCreate={openCreate}
          addInputToOperation={addInputToOperation}
          // `addOperation` ФУЛСКРИНУ БОЛЬШЕ НЕ ОТДАЁТСЯ. Его «+ new operation» ведёт в диалог
          // создания (`setPendingCreate`), а не дописывает пустой шаг: там нет ни лотка, ни
          // способа набрать состав руками, и пустой шаг с нулём входов оказывался тупиком. Здесь,
          // на вкладке, кнопка остаётся прежней — лоток стоит прямо над списком.
          moveOperation={moveOperation}
          // РЕЛЬС РЕЖИМА СПИСКА (Ф6в) — ТЕ ЖЕ ДАННЫЕ И ТЕ ЖЕ КОЛБЭКИ, ЧТО У ИНЛАЙНОВОГО ниже, и
          // приезжают они пропами по той же причине, что и всё остальное: `useFieldArray` живёт в
          // единственном экземпляре здесь, второй с ним не синхронизируется. Сам `SequenceRail`
          // фулскрин импортирует сам — модуль ОДИН на оба вида.
          railFields={fields}
          railMarked={grouping.marked}
          railHeaderBefore={grouping.headerBefore}
          railLooseSteps={grouping.looseSteps}
          railStandaloneSteps={grouping.standaloneSteps}
          railErrorIndices={errorIndices}
          railBrokenSteps={brokenSteps}
          railProblemIndices={problemIndices}
          railDraftIds={draftIds}
          activePin={activePin}
          activeBom={activeBom}
          onHoverPin={(n) => onActivePinChange?.(n)}
          readPieceDrag={readPieceDrag}
          onMoveNodes={moveNodes}
          onUndo={undoGesture}
          undoTitle={undoTitle(peekUndo(histView))}
          canUndo={peekUndo(histView) !== null}
          onRedo={redoGesture}
          redoTitle={redoTitle(peekRedo(histView))}
          canRedo={peekRedo(histView) !== null}
          // СЕДЬМАЯ ИЗ ДЕСЯТИ ТОЧЕК СБРОСА, и listener у неё ОДИН — на контейнере дока (вешает
          // его фулскрин, потому что док — его орган). Правки ПОЛЕЙ после create жестовым ⌘Z не
          // отменяются: возражение «undo возвращает больше, чем жест» живёт внутри выбранного
          // варианта, и снять его можно только так — перестав обещать отмену, как только начали
          // печатать. У поля есть СВОЯ, родная отмена ввода, и перехватывать ⌘Z в поле нельзя:
          // ровно поэтому правки полей в историю не попадают вовсе, а не «попадают позже».
          onDockEdit={clearFormHistory}
          // БИЛДЕР, А НЕ ГОТОВЫЙ ЭЛЕМЕНТ. `OperationEditor` — приватная функция этого файла с
          // полутора десятками пропов; вытаскивать её наружу ради фулскрина значило бы затеять
          // незапланированный рефакторинг там, где он опаснее всего. Билдер замыкает её со всеми
          // пропами прямо здесь, а ОРГАН ДОБОРА решает ФУЛСКРИН и передаёт аргументом: в Ф3 это
          // была снекбар-заглушка, в Ф5в — арм режима добора, и этот файл не тронулся. Теперь тем
          // же аргументом приезжают и СЛОВА про этот орган: инлайновые звали к лотку, которого в
          // фулскрине нет вовсе.
          renderDockEditor={(addPiece) =>
            selectedIndex >= 0 ? (
              <OperationEditor
                noteSuggested={noteSuggested}
                revokeSuggestions={revokeSuggestions}
                // ТОТ ЖЕ KEY-КОНТРАКТ, что у инлайна, и упрощать его нельзя: оба «пропусти первый
                // прогон» сторожа редактора привязаны к монтированию, а их эффекты зависят от
                // `index`. Пере-сортировка открытого шага меняет индекс без ремаунта — и пресет
                // типа операции с заполнением нитки из BOM отрабатывают так, будто их только что
                // выбрали, тихо записывая в пустые поля машины и нитки.
                key={`${fields[selectedIndex]?.id ?? 'op'}:${selectedIndex}`}
                index={selectedIndex}
                bomLines={bomItems}
                pieces={pieces}
                pieceShapes={pieceShapes}
                previousPieceShapes={previousPieceShapes}
                ghostKeys={ghostKeys}
                cloth={inlineCloth?.map ?? null}
                colorwayArticles={colorwayArticles}
                pinOptions={pinOptions}
                onInsertAfter={() => insertAfter(selectedIndex)}
                onRemove={() => requestRemoveOperation(selectedIndex)}
                onMarkReviewed={() => markReviewed(selectedIndex)}
                onReviewAccepted={() => acceptReview(selectedIndex)}
                onFlashPieces={addPiece.onArm}
                onActiveBomChange={onActiveBomChange}
                onEdit={clearFormHistory}
                onDropPiece={addInputToOperation}
                onReplaceGhost={replaceStepGhost}
                onRemoveGhost={removeStepGhost}
                mediaUrls={operationMediaUrls}
                serverOperations={savedCard?.techCard?.operations}
                isEditorFrozen={isEditorFrozen}
                frozen={editorFrozen}
              />
            ) : null
          }
          // Второй экземпляр: корневой остался под оверлеем, а удалить шаг можно прямо из дока.
          // Компонент самодостаточен — форму он читает через контекст, а контекст в порталы
          // проникает.
          dockChrome={<StepNumberDrift />}
          // Готовым узлом, как `dockChrome`: `RailTotal` — приватный компонент этого файла без
          // пропов, и вытаскивать его наружу ради фулскрина значило бы затевать рефакторинг там,
          // где он не нужен.
          railTotal={
            <>
              <RailTotal />
              {reuploadedPieceDoors}
            </>
          }
          frozen={editorFrozen}
          onSave={onSave}
          saving={saving}
          pieceClothByColorway={pieceClothByColorway ?? []}
          sketchNote={sketchNote}
          onExit={() => setFullscreen(false)}
        />
      )}

      <ConfirmationModal
        contentData={{ 'data-tech-card-dialog': '' }}
        open={removeWarning != null && !editorFrozen}
        onOpenChange={(open) => {
          if (!open) setRemoveWarning(null);
        }}
        onConfirm={async () => {
          if (!removeWarning || isEditorFrozen()) return;
          // The dialog holds an address: an autosave reset or a release can move the rows under it,
          // and removing by a stale index would delete someone else's step.
          if (fields[removeWarning.stepIndex]?.id !== removeWarning.fieldId) {
            refuseGesture('SEQUENCE', 'not removed', 'the sequence has changed since');
            return;
          }
          await runDirectRemoval(removeWarning.stepIndex);
        }}
        title={
          removeWarning
            ? `REMOVE ${getValues(`operations.${removeWarning.stepIndex}.operationNumber`) || (removeWarning.stepIndex + 1) * 10} ${labelOfStep(removeWarning.stepIndex).split(' · ')[0]}?`.toUpperCase()
            : ''
        }
        confirmLabel='remove'
        cancelLabel='cancel'
        onCloseAutoFocus={restoreScreenFocus}
      >
        {removeWarning && (
          <ChipRow className='gap-2'>
            {removeWarning.price.breaks.map((stepIndex) => (
              <Chip key={stepIndex}>
                {getValues(`operations.${stepIndex}.operationNumber`) || (stepIndex + 1) * 10}{' '}
                {labelOfStep(stepIndex).split(' · ')[0]}
              </Chip>
            ))}
            {removeWarning.price.breaks.length > 0 && (
              <Chip tone='error'>
                breaks {removeWarning.price.breaks.length}{' '}
                {removeWarning.price.breaks.length === 1 ? 'op' : 'ops'}
              </Chip>
            )}
            {removeWarning.price.seamsLost > 0 && (
              <Chip tone='error'>
                {removeWarning.price.seamsLost}{' '}
                {removeWarning.price.seamsLost === 1 ? 'seam' : 'seams'}
              </Chip>
            )}
            {removeWarning.price.unitsLost.map((key) => {
              const producer = grouping.schematicSteps.find((step) => step.outputUnitKey === key);
              return (
                <Chip key={`unit:${key}`} tone='error'>
                  lost {unitDisplayName({ key, outputUnitName: producer?.outputUnitName })}
                </Chip>
              );
            })}
            {removeWarning.price.piecesDropped.map((key) => (
              <Chip key={`piece:${key}`} tone='error'>
                dropped {pieces.find((piece) => piece.lineKey === key)?.name ?? key}
              </Chip>
            ))}
          </ChipRow>
        )}
      </ConfirmationModal>

      {/* ПАНЕЛЬ РАТИФИКАЦИИ МОНТИРУЕТСЯ ЗДЕСЬ, СНАРУЖИ ОБОИХ РЕЖИМОВ РЕЛЬСА, — как и прочие
          диалоги этого файла. Открывает её счётчик неназванных, который стоит НАД обоими режимами
          (список и схема), и панель обязана пережить переключение вида: она про имена шагов, а не
          про то, каким из двух способов эти шаги сейчас нарисованы. */}
      <OperationsRatifyPanel
        open={ratifyOpen && !editorFrozen}
        // ЗАМОРОЗКА — ПРОПОМ, И ЭТО НЕ ПОВТОР ВНЕШНЕГО `<fieldset disabled>`. До панели фиелдсет не
        // достаёт вовсе (`Dialog.Portal container={document.body}` выносит её наружу), а кнопка,
        // которая панель открывает, на выпущенной карточке не рисуется — то есть без этого пропа
        // панель, открытая на черновике и пережившая выпуск карточки, продолжала бы писать.
        frozen={editorFrozen}
        onClose={() => setRatifyOpen(false)}
        catalog={workCatalog}
        // ПУСТЫЕ ЗНАЧЕНИЯ СТРОКИ ШАГА — ПРОПОМ. Это тот же щит, что и у строки шага: имя, которого
        // строка формы не знает, писатель пропускает молча. Обратный импорт замкнул бы модули.
        blanks={emptyOperation}
        // АДРЕСАЦИЯ, А НЕ КОПИЯ: панель ведёт к контролам открытого шага — своего пикера входов и
        // своего пикера приёма ВТО у неё нет и не будет.
        //
        // ТЕМ ЖЕ ПРИЁМОМ, ЧТО У СХЕМЫ И У СОЗДАНИЯ ШАГА (`pickStepInline`): выбрать И ДОСКРОЛЛИТЬ.
        // Панель — полноэкранная модалка, редактор стоит НИЖЕ рельса, а «open the step» — её
        // единственный ответ на четыре молчащих яруса, то есть самый частый её жест; без скролла он
        // открывал бы шаг за пределами экрана, и человек оставался бы на том же месте, с закрытой
        // панелью и без видимого результата. Второй копии скролла здесь не заводится.
        onOpenStep={(index) => {
          pickStepInline(index);
          setRatifyOpen(false);
        }}
      />

      <ConfirmationModal
        contentData={{ 'data-tech-card-dialog': '' }}
        open={pendingMoveChoice != null && !editorFrozen}
        onOpenChange={(open) => {
          if (!open) setPendingMoveChoice(null);
        }}
        onConfirm={() => {
          if (!pendingMoveChoice || isEditorFrozen()) return;
          const current = (getValues('operations') ?? []) as OperationFormValue[];
          const operation = current[pendingMoveChoice.from];
          const currentStepKey = operation?.historyKey?.trim() || `step:${pendingMoveChoice.from}`;
          if (!operation || currentStepKey !== pendingMoveChoice.stepKey) {
            setPendingMoveChoice(null);
            refuseGesture('SEQUENCE', 'not moved', 'the sequence has changed since');
            return;
          }
          moveOperation(
            pendingMoveChoice.from,
            pendingMoveChoice.to,
            pendingMoveChoice.standalone,
            pendingMoveChoice.selected,
          );
        }}
        onCancel={() => setPendingMoveChoice(null)}
        title='Pieces'
        confirmLabel='Move'
        hideCancel
        confirmDisabled={!pendingMoveChoice?.selected}
        closeOnConfirm={false}
        onCloseAutoFocus={restoreScreenFocus}
      >
        <Tiles min={96}>
          {(pendingMoveChoice?.options ?? []).map((key) => {
            const piece = pieces.find((candidate) => candidate.lineKey === key);
            const selected = pendingMoveChoice?.selected === key;
            const name =
              piece?.name ??
              unitDisplayName({ key, outputUnitName: grouping.res.units.get(key)?.name });
            return (
              <Tile
                key={key}
                selected={selected}
                pressed={selected}
                title={name}
                onClick={() =>
                  setPendingMoveChoice((current) =>
                    current ? { ...current, selected: key } : current,
                  )
                }
                media={
                  piece ? (
                    piece.strip ? (
                      <StripTileFace
                        name={piece.name}
                        qty={piece.strip.qty}
                        found={pieceShapes?.get(pieceRefKey(key)) ?? null}
                        className='size-14'
                      />
                    ) : (
                      <PieceTile
                        found={pieceShapes?.get(pieceRefKey(key)) ?? null}
                        name={piece.name}
                        cloth={inlineCloth?.map.get(key) ?? null}
                      />
                    )
                  ) : undefined
                }
                name={piece ? undefined : name}
                sub={piece ? undefined : 'unit'}
              />
            );
          })}
        </Tiles>
      </ConfirmationModal>

      <AssemblyCreateDialog
        prefill={editorFrozen ? null : pendingCreate}
        onClose={() => setPendingCreate(null)}
        onCreate={appendStep}
        // ФРОНТИР ЦЕЛЕВОЙ ПОЗИЦИИ, А НЕ КОНЦА ЛИСТА. У жеста без позиции это одно и то же, у
        // вставки — нет: `frontierBefore[at]` считает, что лежало на столе ПЕРЕД шагом `at`, а
        // конечный фронтир предложил бы входы, которые к этой позиции ещё не произведены или уже
        // съедены, то есть заведомо отвергаемый движком состав. Вставка ничего не меняет в
        // префиксе `0..at-1`, поэтому фронтир СТАРОГО массива на этом адресе и есть фронтир нового.
        frontier={frontierForCreate}
        unitKeys={new Set(grouping.res.units.keys())}
        pieceKeys={new Set(pieces.map((p) => p.lineKey))}
        labelOf={(k) =>
          pieces.find((p) => p.lineKey === k)?.name ??
          unitDisplayName({ key: k, outputUnitName: grouping.res.units.get(k)?.name })
        }
        unitOfPlanned={unitOfPlanned}
        pieceOfPlanned={pieceOfPlanned}
        onCloseAutoFocus={restoreScreenFocus}
      />
    </div>
  );
}

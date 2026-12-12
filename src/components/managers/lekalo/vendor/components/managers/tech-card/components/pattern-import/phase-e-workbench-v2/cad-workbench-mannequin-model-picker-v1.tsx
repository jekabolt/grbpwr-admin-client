import type { ModelOpenReferenceDisplayedBodySnapshotV1 } from 'components/managers/model/components/model-open-reference-displayed-body-snapshot-v1';
import {
  createCadMannequinDisplayedBodyInputSessionV1,
  type CadMannequinDisplayedBodyInputObserverV1,
  type CadMannequinDisplayedBodySourceV1,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-mannequin-displayed-body-input-session-v1';
import type { common_Model } from 'api/proto-http/admin';
import { createModelMannequinPoseDraftOwnerV1 } from 'components/managers/model/components/model-mannequin-pose-draft-owner-v1';
import { createModelMannequinPoseSessionBindingV1 } from 'components/managers/model/components/model-mannequin-pose-session-v1';
import { MODEL_OPEN_REFERENCE_DIRECT_NEUTRAL_POSE_V9 } from 'components/managers/model/components/model-open-reference-direct-pose-v9';
import {
  ModelOpenReferencePreviewFromInput,
  type ModelOpenReferenceDirectPoseBindingV9,
} from 'components/managers/lekalo/vendor/components/managers/model/components/model-open-reference-preview';
import type { ModelOpenReferencePreviewInputV1 } from 'components/managers/model/components/model-open-reference-preview-input-v1';
import { modelFormRevisionKeyV1 } from 'components/managers/model/components/schema';
import { useAllModels } from 'components/managers/models/components/useModelQuery';
import type {
  MeasurementSurfacePatternDragPlaneV1,
  MeasurementSurfacePatternPieceOverlayV1,
  MeasurementSurfacePatternPieceV1,
  MeasurementSurfacePatternPieceTransformV1,
  MeasurementSurfaceWorkbenchViewOptionsV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { ROUTES } from 'constants/routes';
import type { ModelMannequinPoseDocumentV2 } from 'lib/cloth/body/model-mannequin-pose-document-v2';
import { useDictionary } from 'lib/providers/dictionary-provider';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { Button, CheckboxCommon, Pill, Select, Text } from 'ui';

import type { TechCardFormData } from 'components/managers/tech-card/components/schema';
import { BodyPicker } from 'components/managers/tech-card/components/design/render/model-picker';
import {
  cadMannequinPlacementGroupKeysV1,
  type CadMannequinTableSelectionV1,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-mannequin-placement-group-v1';
import { CAD_MANNEQUIN_ARRANGEMENT_LIMITS_V1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-mannequin-arrangement-document-v1';
import { CadMannequinPatternOffsetControlsV1 } from './cad-mannequin-pattern-offset-controls-v1';
import {
  buildPatternImportDxfPhaseECadMannequinPatternPieceOverlayV1,
  type PatternImportDxfPhaseECadMannequinPatternOverlayDecorationV1,
  type PatternImportDxfPhaseECadMannequinPatternOverlayToolV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-mannequin-pattern-piece-overlay-v1';
import type {
  PatternImportDxfPhaseECadMannequinDxfStagingSelectionV1,
  PatternImportDxfPhaseECadMannequinDxfStagingSourceV1,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-mannequin-dxf-staging-v1';
import type { PatternImportDxfPhaseECadMannequinSceneOverlayRendererBridgeV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-mannequin-scene-overlay-renderer-bridge-v1';
import type { CadTableSavedTopstitchOverlayV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-saved-topstitch-overlay-v1';
import type { CadWorkbenchPhysicalHostV1 } from './cad-workbench-physical-host-v1';

export const PATTERN_IMPORT_DXF_PHASE_E_CAD_MANNEQUIN_MODEL_PICKER_V1 =
  'pattern-import-dxf-phase-e-cad-mannequin-model-picker/1' as const;
const DRAG_PLANES = ['view', 'xy', 'xz', 'yz'] as const;
const ZERO_PATTERN_OFFSET_M = [0, 0, 0] as const;
type PatternTransforms = Readonly<Record<string, MeasurementSurfacePatternPieceTransformV1>>;

export const PATTERN_IMPORT_DXF_PHASE_E_CAD_MANNEQUIN_MODEL_PICKER_CLAIMS_V1 = Object.freeze({
  techCardBaseModelFieldReused: true,
  existingModelListQueryReused: true,
  existingMeasurementPreviewReused: true,
  existingMannequinPreviewProviderReused: true,
  exactPatternPiecesUseExistingThreeScene: true,
  exactPatternPiecesRemainVisibleWithoutModel: true,
  patternPieceTransformsRemainPresentationOnly: true,
  geometryScaleToolExposed: false,
  stagedPiecesRemainVisibleWithoutSelection: true,
  orbitAndZoomRemainRendererGestures: true,
  createsSecondFormOwner: false,
  createsCameraAuthority: false,
  createsModelWriteOwner: false,
  paperDollClaimsMeasurementShape: false,
  ordinarySelectionPersistsThroughExistingTechCardSave: true,
  workbenchSelectionPersistsThroughExistingArrangementSave: true,
  neutralPoseCreatesSessionOwner: true,
  sessionPoseNeverWritesFromAssemblyTable: true,
} as const);

type TopstitchVisibility = Readonly<{ visible: boolean; onChange: (visible: boolean) => void }>;

export function PatternImportDxfPhaseECadMannequinViewToolbarV1({
  patternTool,
  onPatternTool,
  dragPlane,
  onDragPlaneChange,
  patternTransformDisabled = false,
  poseEditing,
  poseEditingDisabled = false,
  hidePoseEditing = false,
  onPoseEditingChange,
  topstitchVisibility,
}: Readonly<{
  patternTool?: PatternImportDxfPhaseECadMannequinPatternOverlayToolV1;
  onPatternTool?: (tool: PatternImportDxfPhaseECadMannequinPatternOverlayToolV1) => void;
  dragPlane?: MeasurementSurfacePatternDragPlaneV1;
  onDragPlaneChange?: (plane: MeasurementSurfacePatternDragPlaneV1) => void;
  patternTransformDisabled?: boolean;
  poseEditing: boolean;
  poseEditingDisabled?: boolean;
  hidePoseEditing?: boolean;
  onPoseEditingChange: (enabled: boolean) => void;
  topstitchVisibility?: TopstitchVisibility;
}>) {
  return (
    <nav
      className='flex shrink-0 flex-wrap items-center gap-1 border-b border-borderColor px-2 py-1'
      aria-label='Mannequin tools'
      data-cad-mannequin-view-toolbar=''
    >
      {patternTool && onPatternTool ? (
        <>
          {(['select', 'translate', 'rotate'] as const).map((tool) => (
            <Button
              key={tool}
              size='xs'
              variant={patternTool === tool ? 'simpleReverseWithBorder' : 'underline'}
              aria-pressed={patternTool === tool}
              disabled={patternTransformDisabled && tool !== 'select'}
              data-cad-mannequin-pattern-tool={tool}
              onClick={() => onPatternTool(tool)}
            >
              {tool === 'translate' ? 'move' : tool}
            </Button>
          ))}
        </>
      ) : null}
      {patternTool === 'translate' && dragPlane && onDragPlaneChange ? (
        <Select
          name='cad-placement-drag-plane'
          size='sm'
          placeholder='Move plane'
          value={dragPlane}
          items={DRAG_PLANES.map((value) => ({
            value,
            label: value === 'view' ? 'View plane' : `${value.toUpperCase()} plane`,
          }))}
          onValueChange={(value) => {
            const plane = DRAG_PLANES.find((option) => option === value);
            if (plane) onDragPlaneChange(plane);
          }}
          readOnly={patternTransformDisabled}
        />
      ) : null}
      {topstitchVisibility ? (
        <Button
          type='button'
          size='xs'
          variant={topstitchVisibility.visible ? 'simpleReverseWithBorder' : 'underline'}
          aria-label='Show topstitch in 3D'
          aria-pressed={topstitchVisibility.visible}
          onClick={() => topstitchVisibility.onChange(!topstitchVisibility.visible)}
        >
          Topstitch
        </Button>
      ) : null}
      {!hidePoseEditing && (
        <label className='ml-auto flex min-h-7 cursor-pointer items-center gap-1.5 px-1 text-micro font-bold'>
          <CheckboxCommon
            name='cad-mannequin-change-pose'
            checked={poseEditing}
            disabled={poseEditingDisabled}
            aria-label='Change pose'
            data-cad-mannequin-change-pose=''
            onChange={onPoseEditingChange}
          />
          <span>Change pose</span>
        </label>
      )}
    </nav>
  );
}

export function modelPreviewInputFromSavedModelV1(
  model: common_Model,
): ModelOpenReferencePreviewInputV1 {
  return Object.freeze({
    gender: model.model?.gender,
    measurements: Object.freeze(
      Object.fromEntries(
        (model.model?.measurements ?? []).flatMap((measurement) =>
          measurement.name &&
          typeof measurement.valueMm === 'number' &&
          Number.isFinite(measurement.valueMm) &&
          measurement.valueMm > 0
            ? [[measurement.name, measurement.valueMm] as const]
            : [],
        ),
      ),
    ),
  });
}

export function selectedCadWorkbenchModelV1(
  models: readonly common_Model[] | undefined,
  modelId: number,
): common_Model | null {
  if (!Number.isSafeInteger(modelId) || modelId <= 0) return null;
  return models?.find((model) => model.id === modelId) ?? null;
}

export type PatternImportDxfPhaseECadMannequinModelPickerViewPropsV1 = Readonly<{
  models: readonly common_Model[] | undefined;
  loading?: boolean;
  error?: boolean;
  modelId: number;
  disabled?: boolean;
  sizeName: (id: number) => string;
  onModelChange: (modelId: number) => void;
  paperDoll?: ReactNode;
  stagedPieces?: ReactNode;
  patternPieceScene?: PatternImportDxfPhaseECadMannequinPatternPieceSceneV1 | null;
  poseBinding?: ModelOpenReferenceDirectPoseBindingV9;
  poseEditingMode?: boolean;
  poseLoading?: boolean;
  poseError?: unknown;
  onRetryPose?: () => void;
  onDisplayedBodyInputV1?: CadMannequinDisplayedBodyInputObserverV1;
  acceptedCloth?: CadWorkbenchPhysicalHostV1['acceptedCloth'];
  fittingViewOptions?: MeasurementSurfaceWorkbenchViewOptionsV1;
  hideModelPicker?: boolean;
  fittingOverlay?: CadWorkbenchPhysicalHostV1['fittingOverlay'];
  ownsFittingPlacement?: boolean;
  reserveViewportHeight?: boolean;
  onSaveMannequinArrangement?: CadWorkbenchPhysicalHostV1['onSaveMannequinArrangement'];
  onReadMannequinArrangement?: CadWorkbenchPhysicalHostV1['onReadMannequinArrangement'];
  arrangementSourceKey?: string;
}>;

export type PatternImportDxfPhaseECadMannequinPoseSessionV1 = Readonly<{
  binding: ModelOpenReferenceDirectPoseBindingV9 | undefined;
  loading: boolean;
  error: unknown;
  retry: () => void;
}>;

/**
 * Creates a neutral, session-only pose draft for the selected measurement model. Changing models
 * creates a new owner, so Assembly Table never reads or writes a persisted Model pose.
 */
export function usePatternImportDxfPhaseECadMannequinPoseSessionV1(
  modelId: number,
  initialPose?: ModelMannequinPoseDocumentV2,
): PatternImportDxfPhaseECadMannequinPoseSessionV1 {
  const validModelId = Number.isSafeInteger(modelId) && modelId > 0 ? modelId : undefined;
  const owner = useMemo(() => {
    if (!validModelId) return undefined;
    const nextOwner = createModelMannequinPoseDraftOwnerV1({
      modelId: validModelId,
      neutralPose: MODEL_OPEN_REFERENCE_DIRECT_NEUTRAL_POSE_V9,
    });
    // `absent` is a synchronous local initialization path even though the shared owner API is
    // Promise-shaped for the Models page's persisted transport.
    void nextOwner.loadRemote({ kind: 'absent' });
    if (initialPose) nextOwner.applyEdit(initialPose.pose);
    return nextOwner;
  }, [validModelId, initialPose]);
  const [snapshotState, setSnapshotState] = useState(() => ({
    owner,
    snapshot: owner?.getSnapshot() ?? null,
  }));
  const snapshot =
    snapshotState.owner === owner ? snapshotState.snapshot : owner?.getSnapshot() ?? null;
  useEffect(() => {
    if (!owner) return;
    setSnapshotState({ owner, snapshot: owner.getSnapshot() });
    return owner.subscribe(() => setSnapshotState({ owner, snapshot: owner.getSnapshot() }));
  }, [owner]);
  const binding = useMemo(
    () =>
      owner && snapshot && snapshot.phase !== 'unloaded'
        ? createModelMannequinPoseSessionBindingV1(owner, snapshot)
        : undefined,
    [owner, snapshot],
  );
  return Object.freeze({
    binding,
    loading: Boolean(validModelId) && !binding,
    error: null,
    retry: () => undefined,
  });
}

export type PatternImportDxfPhaseECadMannequinPatternPieceSceneV1 = Readonly<{
  annotationSource?: Readonly<{ identity: string; revision: string; sha256: string }>;
  sources: readonly PatternImportDxfPhaseECadMannequinDxfStagingSourceV1[];
  activeScopeKey?: string | null;
  tableSelection?: CadMannequinTableSelectionV1;
  selection?: PatternImportDxfPhaseECadMannequinDxfStagingSelectionV1 | null;
  swatchesByScope?: Readonly<Record<string, string | null | undefined>>;
  decorations?: readonly PatternImportDxfPhaseECadMannequinPatternOverlayDecorationV1[];
  savedTopstitch?: CadTableSavedTopstitchOverlayV1;
  topstitchVisibility?: TopstitchVisibility;
  guides?: MeasurementSurfacePatternPieceOverlayV1['guides'];
  sceneOverlay?: PatternImportDxfPhaseECadMannequinSceneOverlayCapabilityV1;
  onFocus?: (selection: PatternImportDxfPhaseECadMannequinDxfStagingSelectionV1) => void;
}>;

export type PatternImportDxfPhaseECadMannequinUnboundStageLayoutV1 = Readonly<{
  viewBox: string;
  pieces: readonly Readonly<{
    piece: MeasurementSurfacePatternPieceV1;
    fillPathD: string;
    strokePathD: string;
    transform: string;
  }>[];
}>;

function patternContourPathD(
  contour: MeasurementSurfacePatternPieceV1['contours'][number],
): string {
  const [first, ...rest] = contour.vertices;
  if (!first) return '';
  return `M ${first.pointMm.x} ${first.pointMm.y} ${rest
    .map(({ pointMm }) => `L ${pointMm.x} ${pointMm.y}`)
    .join(' ')} Z`;
}

function patternPiecePaths(piece: MeasurementSurfacePatternPieceV1): Readonly<{
  fillPathD: string;
  strokePathD: string;
}> {
  const outerRole = piece.contours.some(({ role }) => role === 'cut-boundary')
    ? 'cut-boundary'
    : 'sewing-boundary';
  const fillPathD = piece.contours
    .filter(({ role }) => role === outerRole || role === 'hole')
    .map(patternContourPathD)
    .filter(Boolean)
    .join(' ');
  const strokePathD = piece.contours.map(patternContourPathD).filter(Boolean).join(' ');
  return Object.freeze({ fillPathD, strokePathD });
}

/**
 * Fits the exact prepared contours into one model-free presentation stage. Every piece shares one
 * scale, so relative pattern dimensions remain visible while the selected model is still empty.
 */
export function layoutPatternImportDxfPhaseECadMannequinUnboundStageV1(
  overlay: MeasurementSurfacePatternPieceOverlayV1,
): PatternImportDxfPhaseECadMannequinUnboundStageLayoutV1 | null {
  const source = overlay.pieces.flatMap((piece) => {
    const points = piece.contours.flatMap((contour) =>
      contour.vertices.map(({ pointMm }) => pointMm),
    );
    if (points.length < 3) return [];
    const minX = Math.min(...points.map(({ x }) => x));
    const maxX = Math.max(...points.map(({ x }) => x));
    const minY = Math.min(...points.map(({ y }) => y));
    const maxY = Math.max(...points.map(({ y }) => y));
    if (![minX, maxX, minY, maxY].every(Number.isFinite)) return [];
    return [{ piece, minX, maxX, minY, maxY, ...patternPiecePaths(piece) }];
  });
  if (source.length === 0) return null;
  const commonSpan = Math.max(
    ...source.map(({ minX, maxX, minY, maxY }) => Math.max(maxX - minX, maxY - minY)),
  );
  if (!Number.isFinite(commonSpan) || commonSpan <= 0) return null;
  const columns = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(source.length))));
  const rows = Math.ceil(source.length / columns);
  const cell = commonSpan * 1.28;
  return Object.freeze({
    viewBox: `0 0 ${columns * cell} ${rows * cell}`,
    pieces: Object.freeze(
      source.map(({ piece, minX, maxX, minY, maxY, fillPathD, strokePathD }, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const centreX = (minX + maxX) / 2;
        const centreY = (minY + maxY) / 2;
        return Object.freeze({
          piece,
          fillPathD,
          strokePathD,
          transform: `translate(${column * cell + cell / 2 - centreX} ${
            row * cell + cell / 2 - centreY
          })`,
        });
      }),
    ),
  });
}

export function PatternImportDxfPhaseECadMannequinUnboundPatternStageV1({
  overlay,
}: Readonly<{ overlay: MeasurementSurfacePatternPieceOverlayV1 }>) {
  const layout = useMemo(
    () => layoutPatternImportDxfPhaseECadMannequinUnboundStageV1(overlay),
    [overlay],
  );
  if (!layout) return null;
  return (
    <div
      className='absolute inset-0 min-h-0 overflow-hidden bg-pageBg p-3'
      data-cad-mannequin-unbound-pattern-stage=''
      data-cad-mannequin-unbound-pattern-count={layout.pieces.length}
    >
      <svg
        className='h-full w-full text-textColor'
        viewBox={layout.viewBox}
        preserveAspectRatio='xMidYMid meet'
        aria-label='Prepared pattern pieces'
      >
        {layout.pieces.map(({ piece, fillPathD, strokePathD, transform }) => (
          <g
            key={piece.pieceKey}
            transform={transform}
            role='button'
            tabIndex={0}
            aria-label={piece.pieceLineKey}
            data-cad-mannequin-unbound-pattern-piece={piece.pieceKey}
            data-selected={piece.selected || undefined}
            className='cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-textColor'
            onClick={() => overlay.onSelectPiece?.(piece)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              overlay.onSelectPiece?.(piece);
            }}
          >
            <path
              d={fillPathD}
              fill={piece.swatchCss ?? 'white'}
              fillOpacity={piece.selected ? 0.72 : 0.46}
              fillRule='evenodd'
              stroke='none'
            />
            <path
              d={strokePathD}
              fill='none'
              stroke='currentColor'
              strokeWidth={piece.selected ? 3 : 1.25}
              vectorEffect='non-scaling-stroke'
            />
          </g>
        ))}
      </svg>
    </div>
  );
}

export type PatternImportDxfPhaseECadMannequinSceneOverlayCapabilityV1 =
  | Readonly<{
      status: 'available';
      bridge: PatternImportDxfPhaseECadMannequinSceneOverlayRendererBridgeV1;
      blocker: null;
    }>
  | Readonly<{
      status: 'blocked';
      bridge: null;
      blocker: Readonly<{
        code:
          | 'authoritative-full-exact-graph-unavailable'
          | 'authoritative-saved-exact-binding-invalid'
          | 'authoritative-scene-overlay-invalid';
        detail: string;
      }>;
    }>;

export const PATTERN_IMPORT_DXF_PHASE_E_CAD_MANNEQUIN_PRODUCTION_SCENE_OVERLAY_BLOCKED_V1 =
  Object.freeze({
    status: 'blocked' as const,
    bridge: null,
    blocker: Object.freeze({
      code: 'authoritative-full-exact-graph-unavailable' as const,
      detail:
        'The current Assembly Order mount has no caller-supplied full exact capture graph; exact seam and thread scene layers stay hidden.',
    }),
  });

export function PatternImportDxfPhaseECadMannequinModelPickerViewV1({
  models,
  loading = false,
  error = false,
  modelId,
  disabled = false,
  sizeName,
  onModelChange,
  paperDoll = null,
  stagedPieces = null,
  patternPieceScene = null,
  poseBinding,
  poseEditingMode,
  poseLoading = false,
  poseError = null,
  onRetryPose,
  onDisplayedBodyInputV1,
  acceptedCloth,
  fittingViewOptions,
  hideModelPicker = false,
  fittingOverlay,
  ownsFittingPlacement = false,
  reserveViewportHeight = false,
  onSaveMannequinArrangement,
  onReadMannequinArrangement,
  arrangementSourceKey,
}: PatternImportDxfPhaseECadMannequinModelPickerViewPropsV1) {
  const selected = selectedCadWorkbenchModelV1(models, modelId);
  const selectedRevision = selected ? modelFormRevisionKeyV1(selected) : null;
  const observesBody = onDisplayedBodyInputV1 !== undefined;
  const currentBodySourceRef = useRef<CadMannequinDisplayedBodySourceV1 | null>(null);
  currentBodySourceRef.current =
    observesBody &&
    selected &&
    selectedRevision &&
    poseBinding &&
    !loading &&
    !error &&
    !poseLoading &&
    !poseError
      ? {
          modelId: `tech-card-base-model:${selected.id ?? 0}`,
          modelContentRevision: selectedRevision,
          poseDocumentCanonicalKey: poseBinding.canonicalKey,
        }
      : null;
  const bodySourceKey = currentBodySourceRef.current
    ? JSON.stringify(currentBodySourceRef.current)
    : null;
  const bodyInputCallbackRef = useRef(onDisplayedBodyInputV1);
  // Inline consumer callback changes do not rebuild/copy the same accepted body.
  // Retain the last observer so removing it still receives its final null revocation.
  if (onDisplayedBodyInputV1) bodyInputCallbackRef.current = onDisplayedBodyInputV1;
  const bodyInputSessionRef = useRef<ReturnType<
    typeof createCadMannequinDisplayedBodyInputSessionV1
  > | null>(null);
  const latestDisplayedBodyRef = useRef<ModelOpenReferenceDisplayedBodySnapshotV1 | null>(null);
  const handleDisplayedBodySnapshot = useCallback(
    (snapshot: ModelOpenReferenceDisplayedBodySnapshotV1 | null) => {
      latestDisplayedBodyRef.current = snapshot;
      void bodyInputSessionRef.current?.observe(snapshot);
    },
    [],
  );
  useEffect(() => {
    const source = currentBodySourceRef.current;
    if (!source) {
      latestDisplayedBodyRef.current = null;
      return;
    }
    const session = createCadMannequinDisplayedBodyInputSessionV1({
      source,
      readCurrentSource: () => currentBodySourceRef.current,
      onInput: (input) => bodyInputCallbackRef.current?.(input),
    });
    bodyInputSessionRef.current = session;
    // Child acceptance effects may run first; consume their actual latest observation once.
    void session.observe(latestDisplayedBodyRef.current);
    return () => {
      if (bodyInputSessionRef.current === session) bodyInputSessionRef.current = null;
      session.dispose();
    };
  }, [bodySourceKey]);
  const [patternTool, setPatternTool] =
    useState<PatternImportDxfPhaseECadMannequinPatternOverlayToolV1>('select');
  const [dragPlane, setDragPlane] = useState<MeasurementSurfacePatternDragPlaneV1>('view');
  const [poseEditing, setPoseEditing] = useState(false);
  const editingBody = (poseEditingMode ?? poseEditing) && !fittingOverlay;
  const [patternTransforms, setPatternTransforms] = useState<PatternTransforms>({});
  // Pointer, numeric and undo commands can arrive before React publishes the next overlay.
  const latestTransforms = useRef(patternTransforms);
  const publishTransforms = useCallback((next: PatternTransforms) => {
    latestTransforms.current = next;
    setPatternTransforms(next);
  }, []);
  const placementHistory = useRef<
    (readonly {
      pieceKey: string;
      previous: MeasurementSurfacePatternPieceTransformV1 | undefined;
    }[])[]
  >([]);
  const [canUndoPlacement, setCanUndoPlacement] = useState(false);
  const [arrangementSaving, setArrangementSaving] = useState(false);
  const [arrangementMessage, setArrangementMessage] = useState<string | null>(null);
  const arrangementSource =
    patternPieceScene?.sources.find(
      ({ scopeKey }) => scopeKey === patternPieceScene.activeScopeKey,
    ) ?? (patternPieceScene?.sources.length === 1 ? patternPieceScene.sources[0] : null);
  const arrangementExpected =
    arrangementSource && selected?.id && selectedRevision && poseBinding
      ? {
          scopeKey: arrangementSource.scopeKey,
          projection: arrangementSource.projection,
          mannequin: {
            baseModelId: selected.id,
            modelFormRevisionKeyV1: selectedRevision,
            poseBinding: { canonicalKey: poseBinding.canonicalKey },
          },
        }
      : null;
  const arrangementKey = arrangementExpected
    ? JSON.stringify([
        arrangementSourceKey,
        arrangementExpected.scopeKey,
        arrangementExpected.projection.sourceFileId,
        arrangementExpected.projection.expectedCatalogCanonicalSha256,
        arrangementExpected.projection.sizeSelectionCanonicalSha256,
        arrangementExpected.projection.sizeToken,
        arrangementExpected.mannequin,
      ])
    : null;
  const placementTurn = useMemo(
    () =>
      arrangementKey &&
      !disabled &&
      !loading &&
      !error &&
      !poseLoading &&
      !poseError &&
      !poseEditing
        ? Symbol()
        : null,
    [arrangementKey, disabled, loading, error, poseLoading, poseError, poseEditing],
  );
  const currentPlacementTurn = useRef<typeof placementTurn>(null);
  useLayoutEffect(() => {
    currentPlacementTurn.current = placementTurn;
    placementHistory.current = [];
    setCanUndoPlacement(false);
    return () => {
      currentPlacementTurn.current = null;
    };
  }, [placementTurn]);
  const arrangementCurrent = useRef({
    key: arrangementKey,
    expected: arrangementExpected,
    read: onReadMannequinArrangement,
  });
  arrangementCurrent.current = {
    key: arrangementKey,
    expected: arrangementExpected,
    read: onReadMannequinArrangement,
  };
  const arrangementEdits = useRef(0);
  const arrangementSaveController = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    publishTransforms({});
    setArrangementMessage(null);
    setArrangementSaving(false);
    return () => arrangementSaveController.current?.abort();
  }, [arrangementKey, publishTransforms]);
  useEffect(() => {
    const controller = new AbortController();
    const current = arrangementCurrent.current;
    const edits = arrangementEdits.current;
    if (current.expected && current.read) {
      void current
        .read(current.expected, controller.signal)
        .then((pieces) => {
          if (
            !controller.signal.aborted &&
            arrangementCurrent.current.key === current.key &&
            arrangementEdits.current === edits &&
            pieces
          ) {
            publishTransforms(
              Object.fromEntries(pieces.map(({ pieceKey, transform }) => [pieceKey, transform])),
            );
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted && arrangementCurrent.current.key === current.key)
            setArrangementMessage(
              error instanceof Error ? error.message : 'Saved arrangement could not be read.',
            );
        });
    }
    return () => controller.abort();
  }, [arrangementKey, publishTransforms]);
  const saveArrangement = async () => {
    const source = arrangementSource;
    const key = arrangementKey;
    const editGeneration = arrangementEdits.current;
    if (
      !source ||
      arrangementCurrent.current.key !== key ||
      currentPlacementTurn.current !== placementTurn ||
      !selected?.id ||
      !selectedRevision ||
      !poseBinding ||
      !onSaveMannequinArrangement
    )
      return;
    setArrangementSaving(true);
    setArrangementMessage(null);
    const controller = new AbortController();
    arrangementSaveController.current = controller;
    try {
      await onSaveMannequinArrangement(
        {
          annotationSource: patternPieceScene?.annotationSource,
          scopeKey: source.scopeKey,
          projection: source.projection,
          mannequin: {
            baseModelId: selected.id,
            modelFormRevisionKeyV1: selectedRevision,
            poseBinding: { canonicalKey: poseBinding.canonicalKey },
          },
          pieces: source.projection.pieces.map(({ pieceId, pieceLineKey }) => {
            const pieceKey = `${source.scopeKey}:${pieceId}:${pieceLineKey}`;
            const transform = latestTransforms.current[pieceKey];
            return {
              pieceKey,
              scopeKey: source.scopeKey,
              pieceId,
              pieceLineKey,
              transform: transform
                ? {
                    offsetM: [...transform.offsetM] as [number, number, number],
                    rotationRad: transform.rotationRad,
                  }
                : { offsetM: [0, 0, 0] as const, rotationRad: 0 },
            };
          }),
        },
        controller.signal,
      );
      if (!controller.signal.aborted && arrangementCurrent.current.key === key)
        setArrangementMessage(
          arrangementEdits.current === editGeneration
            ? 'Placement saved. Cloth preview is unchanged.'
            : 'Earlier placement saved. Cloth preview is unchanged. Current changes are not saved.',
        );
    } catch (error) {
      if (!controller.signal.aborted && arrangementCurrent.current.key === key)
        setArrangementMessage(
          error instanceof Error ? error.message : 'Arrangement could not be saved.',
        );
    } finally {
      if (arrangementCurrent.current.key === key) setArrangementSaving(false);
    }
  };
  const commitPlacement = useCallback(
    (updates: PatternTransforms) => {
      if (!placementTurn || currentPlacementTurn.current !== placementTurn) return;
      const current = latestTransforms.current;
      const changes = Object.entries(updates).filter(([key, transform]) => {
        const previous = current[key];
        const offset = previous?.offsetM ?? ZERO_PATTERN_OFFSET_M;
        return (
          transform.rotationRad !== (previous?.rotationRad ?? 0) ||
          transform.offsetM.some((value, axis) => value !== offset[axis])
        );
      });
      if (!changes.length) return;
      placementHistory.current.push(
        changes.map(([pieceKey]) => ({ pieceKey, previous: current[pieceKey] })),
      );
      setCanUndoPlacement(true);
      arrangementEdits.current += 1;
      setArrangementMessage(null);
      publishTransforms(Object.freeze({ ...current, ...updates }));
    },
    [placementTurn, publishTransforms],
  );
  const handlePatternTransform = useCallback(
    (pieceKey: string, transform: MeasurementSurfacePatternPieceTransformV1) => {
      const source = arrangementCurrent.current.expected;
      if (
        source?.projection.pieces.some(
          ({ pieceId, pieceLineKey }) =>
            pieceKey === `${source.scopeKey}:${pieceId}:${pieceLineKey}`,
        )
      )
        commitPlacement({ [pieceKey]: transform });
    },
    [commitPlacement],
  );
  const selectionProjection = patternPieceScene?.tableSelection?.projection;
  const selectionScope = patternPieceScene?.tableSelection?.scopeKey;
  const selectionKeys = patternPieceScene?.tableSelection?.selectedPieceKeys;
  const activeProjection = arrangementSource?.projection;
  const activeScope = arrangementSource?.scopeKey;
  const groupKeys = useMemo(
    () =>
      cadMannequinPlacementGroupKeysV1(
        selectionProjection && selectionScope && selectionKeys
          ? {
              projection: selectionProjection,
              scopeKey: selectionScope,
              selectedPieceKeys: selectionKeys,
            }
          : undefined,
        activeProjection && activeScope
          ? { projection: activeProjection, scopeKey: activeScope }
          : null,
      ),
    [selectionProjection, selectionScope, selectionKeys, activeProjection, activeScope],
  );
  const currentGroup =
    useRef<MeasurementSurfacePatternPieceOverlayV1['translationGroup']>(undefined);
  const translationGroup = useMemo<
    MeasurementSurfacePatternPieceOverlayV1['translationGroup']
  >(() => {
    if (!placementTurn || patternTool !== 'translate' || groupKeys.length < 2) return undefined;
    const group: NonNullable<MeasurementSurfacePatternPieceOverlayV1['translationGroup']> = {
      pieceKeys: groupKeys,
      onTranslateBy(deltaM) {
        if (currentGroup.current !== group) return;
        const updates: Record<string, MeasurementSurfacePatternPieceTransformV1> = {};
        for (const key of groupKeys) {
          const previous = latestTransforms.current[key];
          const offset = previous?.offsetM ?? ZERO_PATTERN_OFFSET_M;
          const offsetM: [number, number, number] = [
            offset[0] + deltaM[0],
            offset[1] + deltaM[1],
            offset[2] + deltaM[2],
          ];
          if (
            offsetM.some(
              (value) =>
                !Number.isFinite(value) ||
                Math.abs(value) > CAD_MANNEQUIN_ARRANGEMENT_LIMITS_V1.maxOffsetMetres,
            )
          )
            return;
          updates[key] = { offsetM, rotationRad: previous?.rotationRad ?? 0 };
        }
        commitPlacement(updates);
      },
    };
    return group;
  }, [placementTurn, patternTool, groupKeys, commitPlacement]);
  useLayoutEffect(() => {
    currentGroup.current = translationGroup;
    return () => {
      currentGroup.current = undefined;
    };
  }, [translationGroup]);
  const rotationTurn = useMemo(
    () => (placementTurn && patternTool === 'rotate' && groupKeys.length > 1 ? Symbol() : null),
    [placementTurn, patternTool, groupKeys],
  );
  const [enabledRotationTurn, setEnabledRotationTurn] = useState<symbol | null>(null);
  const currentRotationGroup =
    useRef<MeasurementSurfacePatternPieceOverlayV1['rotationGroup']>(undefined);
  const rotationGroup = useMemo<MeasurementSurfacePatternPieceOverlayV1['rotationGroup']>(() => {
    if (!rotationTurn || enabledRotationTurn !== rotationTurn) return undefined;
    const group: NonNullable<MeasurementSurfacePatternPieceOverlayV1['rotationGroup']> = {
      pieceKeys: groupKeys,
      onRotate(pivotKey, radians, displacements) {
        if (
          currentRotationGroup.current !== group ||
          latestTransforms.current !== patternTransforms ||
          !Number.isFinite(radians) ||
          radians === 0 ||
          displacements.size !== groupKeys.length ||
          !groupKeys.includes(pivotKey)
        )
          return;
        const pivot = displacements.get(pivotKey);
        if (!pivot || pivot[0] !== 0 || pivot[1] !== 0) return;
        const updates: Record<string, MeasurementSurfacePatternPieceTransformV1> = {};
        for (const key of groupKeys) {
          const delta = displacements.get(key);
          if (!delta) return;
          const previous = patternTransforms[key];
          const offset = previous?.offsetM ?? ZERO_PATTERN_OFFSET_M;
          const offsetM: [number, number, number] = [
            offset[0] + delta[0],
            offset[1] + delta[1],
            offset[2],
          ];
          const rotationRad = (previous?.rotationRad ?? 0) + radians;
          if (
            offsetM.some(
              (value) =>
                !Number.isFinite(value) ||
                Math.abs(value) > CAD_MANNEQUIN_ARRANGEMENT_LIMITS_V1.maxOffsetMetres,
            ) ||
            Math.abs(rotationRad) > CAD_MANNEQUIN_ARRANGEMENT_LIMITS_V1.maxRotationRadians
          )
            return;
          updates[key] = { offsetM, rotationRad };
        }
        commitPlacement(updates);
      },
    };
    return group;
  }, [rotationTurn, enabledRotationTurn, groupKeys, patternTransforms, commitPlacement]);
  useLayoutEffect(() => {
    currentRotationGroup.current = rotationGroup;
    return () => {
      currentRotationGroup.current = undefined;
    };
  }, [rotationGroup]);
  const undoPlacement = () => {
    if (!placementTurn || currentPlacementTurn.current !== placementTurn) return;
    const edit = placementHistory.current.pop();
    if (!edit) return;
    const next = { ...latestTransforms.current };
    for (const { pieceKey, previous } of edit) {
      if (previous) next[pieceKey] = previous;
      else delete next[pieceKey];
    }
    setCanUndoPlacement(placementHistory.current.length > 0);
    arrangementEdits.current += 1;
    setArrangementMessage(null);
    publishTransforms(Object.freeze(next));
  };
  const patternOverlayResult = useMemo(
    () =>
      patternPieceScene
        ? buildPatternImportDxfPhaseECadMannequinPatternPieceOverlayV1({
            ...patternPieceScene,
            preserveLegacyMultiScopeLanes: Boolean(
              onReadMannequinArrangement || onSaveMannequinArrangement,
            ),
            decorations:
              patternPieceScene.sceneOverlay?.status === 'available'
                ? patternPieceScene.sceneOverlay.bridge.decorations
                : patternPieceScene.decorations,
            guides:
              patternPieceScene.sceneOverlay?.status === 'available'
                ? patternPieceScene.sceneOverlay.bridge.guides
                : patternPieceScene.guides,
            tool: placementTurn ? patternTool : 'select',
            dragPlane,
            translationGroup,
            rotationGroup,
            transformsByPieceKey: patternTransforms,
            onTransform: placementTurn ? handlePatternTransform : undefined,
          })
        : null,
    [
      dragPlane,
      handlePatternTransform,
      onReadMannequinArrangement,
      onSaveMannequinArrangement,
      translationGroup,
      rotationGroup,
      patternPieceScene,
      patternTool,
      patternTransforms,
      placementTurn,
    ],
  );
  const physicalOverlay = useMemo(() => {
    if (!fittingOverlay) return undefined;
    const sourceOverlay = patternOverlayResult?.ok ? patternOverlayResult.overlay : undefined;
    const staged = new Map(sourceOverlay?.pieces.map((piece) => [piece.pieceKey, piece]));
    return {
      ...fittingOverlay,
      onSelectPiece: (hit, options) => {
        const { scopeKey, pieceId, pieceLineKey } = hit;
        if (patternPieceScene?.onFocus)
          patternPieceScene.onFocus({ scopeKey, pieceId, pieceLineKey, seamId: null });
        else fittingOverlay.onSelectPiece?.(hit, options);
      },
      pieces: fittingOverlay.pieces.map((piece) => {
        const previous = staged.get(piece.pieceKey);
        const selection = patternPieceScene?.selection;
        return {
          ...piece,
          swatchCss: previous?.swatchCss ?? piece.swatchCss,
          selected:
            previous?.selected ||
            piece.selected ||
            (selection?.scopeKey === piece.scopeKey &&
              selection.pieceId === piece.pieceId &&
              selection.pieceLineKey === piece.pieceLineKey),
          seams:
            previous?.seams.filter((seam) =>
              piece.contours.some(
                ({ contourId, vertices }) =>
                  contourId === seam.contourId &&
                  seam.orderedVertexIds.every((id) =>
                    vertices.some(({ vertexId }) => vertexId === id),
                  ),
              ),
            ) ?? piece.seams,
        };
      }),
    } satisfies MeasurementSurfacePatternPieceOverlayV1;
  }, [fittingOverlay, patternOverlayResult, patternPieceScene]);
  const offsetPiece =
    !ownsFittingPlacement &&
    patternTool === 'translate' &&
    patternOverlayResult?.ok &&
    placementTurn &&
    onSaveMannequinArrangement
      ? patternOverlayResult.overlay.pieces.find(
          ({ selected, scopeKey }) => selected && scopeKey === arrangementSource?.scopeKey,
        )
      : undefined;
  const sceneOverlayBridge =
    patternPieceScene?.sceneOverlay?.status === 'available'
      ? patternPieceScene.sceneOverlay.bridge
      : null;
  const correspondenceGuides =
    sceneOverlayBridge?.guides.filter(({ kind }) => kind === 'correspondence') ?? [];
  const threadGuides = sceneOverlayBridge?.guides.filter(({ kind }) => kind === 'thread') ?? [];
  const unboundPatternStage =
    patternOverlayResult?.ok && patternOverlayResult.overlay.visibility.pieces ? (
      <PatternImportDxfPhaseECadMannequinUnboundPatternStageV1
        overlay={patternOverlayResult.overlay}
      />
    ) : (
      stagedPieces
    );

  useEffect(() => setPoseEditing(false), [modelId, selectedRevision]);

  return (
    <section
      className={`flex h-full min-h-0 flex-col gap-2${reserveViewportHeight ? ' overflow-y-auto overscroll-y-contain' : ''}`}
      aria-label='Mannequin model'
      data-cad-mannequin-model-picker=''
      data-cad-mannequin-model-id={selected?.id ?? undefined}
      data-cad-mannequin-model-state={
        loading ? 'loading' : error ? 'error' : selected ? 'selected' : 'empty'
      }
      data-cad-mannequin-scene-overlay-status={
        patternPieceScene?.sceneOverlay?.status ?? 'not-requested'
      }
      data-cad-mannequin-scene-overlay-blocker={
        patternPieceScene?.sceneOverlay?.status === 'blocked'
          ? patternPieceScene.sceneOverlay.blocker.code
          : undefined
      }
      data-cad-mannequin-scene-overlay-edge-count={sceneOverlayBridge?.decorations.length}
      data-cad-mannequin-scene-overlay-correspondence-count={
        correspondenceGuides.length || undefined
      }
      data-cad-mannequin-scene-overlay-thread-count={threadGuides.length || undefined}
      data-cad-mannequin-scene-overlay-edges={sceneOverlayBridge?.decorations
        .map(({ seamId, side, semanticColorCss }) => `${seamId}:${side}:${semanticColorCss}`)
        .join('|')}
      data-cad-mannequin-scene-overlay-seam-ordinals={
        sceneOverlayBridge?.decorations.length
          ? JSON.stringify(
              sceneOverlayBridge.decorations.map(({ seamId, side, operationSeam }) => ({
                seamId,
                side,
                ...operationSeam,
              })),
            )
          : undefined
      }
      data-cad-mannequin-scene-overlay-correspondences={
        sceneOverlayBridge
          ? correspondenceGuides
              .map(({ seamId, from, to }) => `${seamId}:${from.vertexId}->${to.vertexId}`)
              .join('|')
          : undefined
      }
      data-cad-mannequin-scene-overlay-threads={
        sceneOverlayBridge
          ? threadGuides
              .map(
                ({ seamId, thread }) =>
                  `${seamId}:${thread?.bomLineKey ?? ''}:${thread?.colorCss ?? ''}`,
              )
              .join('|')
          : undefined
      }
    >
      {(!hideModelPicker || !selected || error) && (
        <div className='flex shrink-0 flex-wrap items-center gap-2 border-b border-borderColor bg-bgColor p-2'>
          {error ? (
            <Text
              component='p'
              size='micro'
              variant='label'
              className='min-w-[14rem] flex-1'
              data-cad-model-picker-unavailable=''
            >
              Model picker unavailable
            </Text>
          ) : (
            <BodyPicker
              models={models}
              loading={loading}
              modelId={modelId}
              bodyType=''
              sizeName={sizeName}
              disabled={disabled}
              modelsOnly
              name='cad-mannequin-base-model'
              className='min-w-[14rem] flex-1'
              onModel={onModelChange}
              onBodyType={() => undefined}
            />
          )}
          {!selected ? (
            <Link
              to={ROUTES.addModel}
              className='shrink-0 text-micro font-bold uppercase underline underline-offset-2'
            >
              Create from measurements
            </Link>
          ) : null}
        </div>
      )}

      {selected && !error && !ownsFittingPlacement ? (
        <PatternImportDxfPhaseECadMannequinViewToolbarV1
          patternTool={
            !ownsFittingPlacement && patternOverlayResult?.ok
              ? patternOverlayResult.overlay.tool
              : undefined
          }
          onPatternTool={
            !ownsFittingPlacement && patternOverlayResult?.ok ? setPatternTool : undefined
          }
          dragPlane={dragPlane}
          onDragPlaneChange={setDragPlane}
          patternTransformDisabled={!placementTurn}
          poseEditing={editingBody}
          poseEditingDisabled={!poseBinding || Boolean(poseError) || Boolean(fittingOverlay)}
          hidePoseEditing={ownsFittingPlacement}
          onPoseEditingChange={setPoseEditing}
          topstitchVisibility={patternPieceScene?.topstitchVisibility}
        />
      ) : null}
      {!ownsFittingPlacement && rotationTurn ? (
        <div className='flex flex-wrap items-center gap-2 px-2'>
          <Button
            type='button'
            size='xs'
            variant={rotationGroup ? 'simpleReverseWithBorder' : 'secondary'}
            aria-pressed={Boolean(rotationGroup)}
            onClick={() => setEnabledRotationTurn(rotationGroup ? null : rotationTurn)}
          >
            Rotate group about a piece
          </Button>
          {rotationGroup && (
            <Text component='span' size='micro'>
              Drag a selected piece to use its center as the world Z pivot.
            </Text>
          )}
        </div>
      ) : null}
      {offsetPiece ? (
        <CadMannequinPatternOffsetControlsV1
          key={JSON.stringify([
            arrangementKey,
            offsetPiece.pieceKey,
            offsetPiece.lane,
            offsetPiece.laneIndex,
          ])}
          offsetM={offsetPiece.transform?.offsetM ?? ZERO_PATTERN_OFFSET_M}
          onApply={(axis, valueM) => {
            if (arrangementCurrent.current.key !== arrangementKey) return;
            const previous = latestTransforms.current[offsetPiece.pieceKey];
            const offsetM: [number, number, number] = [
              ...(previous?.offsetM ?? ZERO_PATTERN_OFFSET_M),
            ];
            offsetM[axis] = valueM;
            handlePatternTransform(offsetPiece.pieceKey, {
              offsetM,
              rotationRad: previous?.rotationRad ?? 0,
            });
          }}
        />
      ) : null}
      {!ownsFittingPlacement && onSaveMannequinArrangement && selected && patternPieceScene ? (
        <div className='flex shrink-0 items-center gap-2 px-2 py-1'>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={!placementTurn || !canUndoPlacement}
            onClick={undoPlacement}
          >
            Undo placement
          </Button>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={
              disabled ||
              arrangementSaving ||
              !arrangementSource ||
              !poseBinding ||
              poseLoading ||
              Boolean(poseError)
            }
            onClick={() => void saveArrangement()}
          >
            {arrangementSaving ? 'Saving…' : 'Save arrangement'}
          </Button>
          {arrangementMessage ? (
            <Text component='span' size='micro' role='status'>
              {arrangementMessage}
            </Text>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className='relative min-h-[20rem] flex-1 overflow-hidden'>
          {unboundPatternStage}
          <div className='absolute bottom-2 left-2 z-10 space-y-1 bg-bgColor/90 px-2 py-1'>
            <Pill tone='warn'>models unavailable</Pill>
          </div>
        </div>
      ) : !selected ? (
        <div className='relative min-h-[20rem] flex-1 overflow-hidden'>
          {unboundPatternStage}
          <div className='absolute bottom-2 left-2 z-10 flex items-center gap-2 bg-bgColor/90 px-2 py-1'>
            <Pill tone={loading ? 'attention' : 'ink'}>
              {loading ? 'loading models' : 'no model selected'}
            </Pill>
            <Text component='p' size='micro' variant='label'>
              Select a model to place these pieces around it.
            </Text>
          </div>
        </div>
      ) : poseError ? (
        <div className='relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 text-center'>
          <div className='relative z-10 space-y-2'>
            <Text component='p' size='micro' variant='errorLabel' role='alert'>
              Pose session could not be prepared.
            </Text>
            {onRetryPose ? (
              <Button type='button' size='xs' variant='underline' onClick={onRetryPose}>
                Retry pose
              </Button>
            ) : null}
          </div>
          {unboundPatternStage}
        </div>
      ) : poseLoading || !poseBinding ? (
        <div className='relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 text-center'>
          <Text component='p' size='micro' variant='label' role='status' className='relative z-10'>
            Preparing pose session…
          </Text>
          {unboundPatternStage}
        </div>
      ) : (
        <div
          className={`relative flex flex-1 flex-col p-2 ${reserveViewportHeight ? 'min-h-72' : 'min-h-0 overflow-hidden'}`}
          data-cad-measurement-model-preview=''
        >
          <div className={`min-h-0 flex-1 ${stagedPieces ? 'px-24' : ''}`}>
            <ModelOpenReferencePreviewFromInput
              key={selectedRevision}
              input={modelPreviewInputFromSavedModelV1(selected)}
              modelId={`tech-card-base-model:${selected.id ?? 0}`}
              modelContentRevision={selectedRevision ?? 'tech-card-base-model:unbound'}
              poseControls='full-body-v9'
              directPoseBindingV9={poseBinding}
              onDisplayedBodySnapshotV1={observesBody ? handleDisplayedBodySnapshot : undefined}
              directPoseViewportEditingEnabledV9={editingBody}
              previewExternalPoseChangesV9={poseEditingMode !== undefined}
              hideDirectPoseControlV9
              acceptedCloth={acceptedCloth}
              reserveWorkbenchViewportHeight={reserveViewportHeight}
              variant='workbench'
              workbenchViewOptions={fittingViewOptions}
              patternPieceOverlay={
                !acceptedCloth
                  ? physicalOverlay ??
                    (patternOverlayResult?.ok ? patternOverlayResult.overlay : undefined)
                  : undefined
              }
            />
          </div>
          {stagedPieces}
        </div>
      )}

      {!ownsFittingPlacement && paperDoll ? (
        <details className='shrink-0 border-t border-borderColor bg-bgColor' data-cad-paper-doll=''>
          <summary className='cursor-pointer px-2 py-1.5 text-micro font-bold uppercase'>
            Pattern paper doll
          </summary>
          <div className='max-h-[26rem] overflow-auto border-t border-hairline p-2'>
            {paperDoll}
          </div>
        </details>
      ) : null}
    </section>
  );
}

/**
 * A saved Workbench arrangement owns its preview model. Beyond that context, model selection
 * continues to use the ordinary TechCard form.
 */
export function PatternImportDxfPhaseECadMannequinModelPickerV1({
  disabled = false,
  paperDoll = null,
  stagedPieces = null,
  patternPieceScene = null,
  onDisplayedBodyInputV1,
  acceptedCloth,
  fittingOverlay,
  ownsFittingPlacement = false,
  reserveViewportHeight = false,
  onSaveMannequinArrangement,
  onReadMannequinArrangement,
  onReadSavedMannequinModelId,
  arrangementSourceKey,
}: Readonly<{
  disabled?: boolean;
  paperDoll?: ReactNode;
  stagedPieces?: ReactNode;
  patternPieceScene?: PatternImportDxfPhaseECadMannequinPatternPieceSceneV1 | null;
  onDisplayedBodyInputV1?: CadMannequinDisplayedBodyInputObserverV1;
  acceptedCloth?: CadWorkbenchPhysicalHostV1['acceptedCloth'];
  fittingOverlay?: CadWorkbenchPhysicalHostV1['fittingOverlay'];
  ownsFittingPlacement?: boolean;
  reserveViewportHeight?: boolean;
  onSaveMannequinArrangement?: CadWorkbenchPhysicalHostV1['onSaveMannequinArrangement'];
  onReadMannequinArrangement?: CadWorkbenchPhysicalHostV1['onReadMannequinArrangement'];
  onReadSavedMannequinModelId?: CadWorkbenchPhysicalHostV1['onReadSavedMannequinModelId'];
  arrangementSourceKey?: string;
}>) {
  const form = useFormContext<TechCardFormData>();
  const cardModelId =
    (useWatch({ control: form.control, name: 'baseModelId' }) as number | undefined) ?? 0;
  const sourceKey = onReadSavedMannequinModelId ? arrangementSourceKey ?? null : null;
  const [pickedModel, setPickedModel] = useState<{ sourceKey: string; modelId: number } | null>(
    null,
  );
  const [savedModel, setSavedModel] = useState<{
    sourceKey: string;
    modelId: number | null;
  } | null>(null);
  useEffect(() => {
    if (sourceKey === null || !onReadSavedMannequinModelId) return;
    const controller = new AbortController();
    const settle = (modelId: number | null) => {
      if (!controller.signal.aborted) setSavedModel({ sourceKey, modelId });
    };
    void onReadSavedMannequinModelId(controller.signal).then(settle, () => settle(null));
    return () => controller.abort();
  }, [onReadSavedMannequinModelId, sourceKey]);
  const modelId =
    sourceKey === null
      ? cardModelId
      : pickedModel?.sourceKey === sourceKey
        ? pickedModel.modelId
        : savedModel?.sourceKey === sourceKey
          ? savedModel.modelId ?? cardModelId
          : 0;
  const { data: models, isLoading, isError } = useAllModels();
  const poseSession = usePatternImportDxfPhaseECadMannequinPoseSessionV1(modelId);
  const { dictionary } = useDictionary();
  const sizeNames = useMemo(
    () =>
      new Map(
        (dictionary?.sizes ?? []).flatMap((size) =>
          size.id == null ? [] : ([[size.id, size.name ?? `#${size.id}`]] as const),
        ),
      ),
    [dictionary?.sizes],
  );

  return (
    <PatternImportDxfPhaseECadMannequinModelPickerViewV1
      models={models}
      loading={isLoading}
      error={isError}
      modelId={modelId}
      disabled={disabled}
      sizeName={(id) => sizeNames.get(id) ?? `#${id}`}
      onModelChange={(nextModelId) => {
        if (sourceKey !== null) {
          setPickedModel({ sourceKey, modelId: nextModelId });
          return;
        }
        form.setValue('baseModelId', nextModelId, {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        });
      }}
      paperDoll={paperDoll}
      stagedPieces={stagedPieces}
      patternPieceScene={patternPieceScene}
      poseBinding={poseSession.binding}
      poseLoading={poseSession.loading}
      poseError={poseSession.error}
      onRetryPose={poseSession.retry}
      onDisplayedBodyInputV1={onDisplayedBodyInputV1}
      acceptedCloth={acceptedCloth}
      fittingOverlay={fittingOverlay}
      ownsFittingPlacement={ownsFittingPlacement}
      reserveViewportHeight={reserveViewportHeight}
      onSaveMannequinArrangement={onSaveMannequinArrangement}
      onReadMannequinArrangement={onReadMannequinArrangement}
      arrangementSourceKey={arrangementSourceKey}
    />
  );
}

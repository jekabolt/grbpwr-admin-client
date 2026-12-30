import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import type { ButtonLook } from 'components/managers/lekalo/vendor/lib/cloth/material/button-look-v1';
import type { ZipperHardware } from 'components/managers/lekalo/vendor/lib/cloth/material/zipper-hardware-v1';
import { pickClothSliderTarget, sampleClothSlider } from './measurement-surface-zip-hardware-v1';
import {
  makeClothZipMesh,
  releaseClothZipMesh,
  updateClothZipMesh,
  type ClothZipMeshV1,
  type MeasurementSurfaceClothZipMeshV1,
} from './measurement-surface-cloth-zip-v1';
import {
  createClothStitchLinesV1,
  DEFAULT_GARMENT_THREAD_DIAMETER_M,
  updateClothStitchLinesV1,
} from './measurement-surface-cloth-stitch-v1';
import { compileClothHemV1 } from './measurement-surface-cloth-hem-v1';
import { fittedLighting, mannequinOcclusion } from './measurement-surface-body-shade-v1';
import {
  createSurfaceButton,
  positionSurfaceButton,
  releaseSurfaceButton,
} from './measurement-surface-cloth-button-v1';
import {
  createMeasurementSurfaceClothLabelV1,
  updateMeasurementSurfaceClothLabelV1,
  type MeasurementSurfaceClothLabelV1,
} from './measurement-surface-cloth-label-v1';
import * as THREE from 'three';
import {
  cottonSurfaceRoughnessV1,
  createMeasurementSurfaceCottonMapsV1,
  createMeasurementSurfaceCottonMaterialV1,
  syncMeasurementSurfaceCottonColorV1,
} from './measurement-surface-cotton-v1';
import { MEASUREMENT_SURFACE_PRINCIPAL_STRAIN_SCALE_V1 as principalStrainScale } from 'components/shared/measurement-surface-principal-strain-scale-v1';
import {
  MEASUREMENT_SURFACE_FIT_MAP_COLORS_V1,
  type MeasurementSurfaceFitMapKindV1,
} from './measurement-surface-fit-map-scale-v1';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { VertexNormalsHelper } from 'three/examples/jsm/helpers/VertexNormalsHelper.js';
import { cn } from 'lib/utility';
import type { DxfProductSavedRowIdentityV1 } from 'lib/pattern-import/dxf-product-saved-reprocess-owner-v1';
import {
  updateMeasurementSurfaceLivePositionsV1,
  type MeasurementSurfaceLivePositionUpdateV1,
} from 'components/shared/measurement-surface-live-positions-v1';
import {
  createMeasurementSurfaceSeamOrdinalBadgeBuilderV1,
  disposeMeasurementSurfaceSeamOrdinalBadgeV1,
} from 'components/shared/measurement-surface-seam-ordinal-badges-v1';
import type { MeasurementBodyFrameV2 } from 'lib/cloth/body/measurement-body-frame-v2';
import type {
  MeasurementSurfaceLodV1,
  MeasurementSurfaceMeshV1,
  MeasurementWatertightSurfaceArtifactV1,
} from 'lib/cloth/body/measurement-watertight-surface-v1';
import type { MeasurementSurfaceActiveMeasurementGuideV1 } from 'components/shared/measurement-surface-active-measurement-guide-v1';
import {
  createMeasurementSurfaceGuideLayerV1,
  disposeMeasurementSurfaceGuideLayerV1,
  measurementSurfaceGuideAirDatasetV1,
  measurementSurfaceGuideCameraActionV1,
  syncMeasurementSurfaceGuideResolutionV1,
  type MeasurementSurfaceGuideCameraFacingV1,
  type MeasurementSurfaceGuideCameraTargetV1,
  type MeasurementSurfaceGuideCameraViewV1,
  updateMeasurementSurfaceGuideLayerPositionsV1,
  type MeasurementSurfaceGuideSceneBindingV1,
} from 'components/shared/measurement-surface-guide-lines-v1';

export type MeasurementSurfaceLodKey = 'display' | 'collisionCandidate';
export type MeasurementSurfaceViewPreset =
  | 'front'
  | 'left-front'
  | 'back'
  | 'left'
  | 'side'
  | 'right-front'
  | 'top'
  | 'bottom';

export type MeasurementSurfaceKeyboardCameraV1 = Readonly<
  {
    sequence: number;
  } & (
    | { action: 'view'; preset: MeasurementSurfaceViewPreset }
    | { action: 'zoom'; factor: number }
    | { action: 'focus'; pieceIds: readonly string[] }
  )
>;
export type MeasurementSurfaceStageStatus = 'initializing' | 'ready' | 'error';

/** Detached accepted buffer values with exact source references; no cloth authority. */
export interface MeasurementSurfaceDisplayedGeometryAcceptanceV1 {
  readonly frame: MeasurementBodyFrameV2;
  readonly mesh: MeasurementSurfaceMeshV1;
  readonly sourcePositions: Float32Array;
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

export interface MeasurementSurfaceOverlays {
  readonly wireframe: boolean;
  readonly normals: boolean;
  readonly landmarks: boolean;
  readonly sectionPlanes: boolean;
}

export type MeasurementSurfaceInspectionCameraV1 = Readonly<{
  centerM: readonly [number, number, number];
  direction: readonly [number, number, number];
  radiusM: number;
}>;

export interface MeasurementSurfaceWorkbenchViewOptionsV1 {
  readonly showBody: boolean;
  readonly showStage: boolean;
  /** Changes request a reset to the current camera preset. */
  readonly resetKey: number;
  readonly keyboardCamera?: MeasurementSurfaceKeyboardCameraV1;
  readonly inspectionCamera?: MeasurementSurfaceInspectionCameraV1;
  /** Full garment render state for exports while inspecting selected pieces. */
  readonly exportCloth?: MeasurementSurfaceAcceptedClothV1;
  readonly captureRef?: RefObject<MeasurementSurfaceWorkbenchCaptureV1 | null>;
  readonly appearance?: MeasurementSurfaceWorkbenchAppearanceV1;
  /** The body has just been drawn for the first time. */
  readonly onFirstFrame?: () => void;
}

export type MeasurementSurfaceWorkbenchAppearanceV1 = Readonly<{
  visibleBackground: boolean;
  visibleDesign: boolean;
  backgroundColor?: string;
  bodyColor?: string;
  lighting?: readonly [number, number, number];
  pixelBudget?: number;
  antialias?: boolean;
  clothShadows?: boolean;
}>;

export type MeasurementSurfaceWorkbenchCaptureRequestV1 = Readonly<{
  view: 'front' | 'back' | 'left' | 'right';
  size: 512 | 1024 | 2048;
  format: 'png' | 'jpg';
  includeBody: boolean;
  includeBackground: boolean;
}>;

export type MeasurementSurfaceWorkbenchCaptureV1 = (
  request: MeasurementSurfaceWorkbenchCaptureRequestV1,
) => Promise<Blob>;

export interface MeasurementSurfacePatternPieceTransformV1 {
  readonly offsetM: readonly [number, number, number];
  readonly rotationRad: number;
}

export interface MeasurementSurfacePhysicalPiecePlacementV1 {
  readonly sourceOriginM: readonly [number, number, number];
  readonly translationM: readonly [number, number, number];
  readonly rotationRowMajor: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
}

export type MeasurementSurfacePhysicalPlacementAxisV1 = 'X' | 'Y' | 'Z';
export type MeasurementSurfacePhysicalPlacementEditV1 =
  | Readonly<{
      kind: 'translate';
      pieces: readonly Readonly<{
        pieceId: string;
        pieceLineKey: string;
        translationM: readonly [number, number, number];
      }>[];
    }>
  | Readonly<{
      kind: 'rotate-piece-world';
      pieceId: string;
      pieceLineKey: string;
      axis: MeasurementSurfacePhysicalPlacementAxisV1;
      degrees: number;
    }>;

export interface MeasurementSurfacePatternPieceContourV1 {
  readonly contourId: string;
  readonly role: 'sewing-boundary' | 'cut-boundary' | 'hole';
  readonly vertices: readonly Readonly<{
    vertexId: string;
    pointMm: Readonly<{ x: number; y: number }>;
  }>[];
}

export interface MeasurementSurfacePatternPieceSeamV1 {
  readonly seamId: string;
  readonly side: 'A' | 'B';
  readonly contourId: string;
  readonly colorCss: string | null;
  readonly operationSeam?: Readonly<{ operationNumber: number; ordinal: number }>;
  readonly ordinalBadgeVisible?: boolean;
  readonly orderedVertexIds: readonly string[];
  /** Source sewing points for the visible line when it differs from the authoring contour. */
  readonly orderedDisplayPointsMm?: readonly Readonly<{ x: number; y: number }>[];
  readonly thread: Readonly<{ bomLineKey: string; colorCss: string }> | null;
  readonly pins: readonly Readonly<{ pinId: string; vertexId: string }>[];
}

export type MeasurementSurfaceArtworkBoundsMmV1 = Readonly<{
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}>;

export interface MeasurementSurfacePatternPieceV1 {
  readonly pieceKey: string;
  readonly scopeKey: string;
  readonly pieceId: string;
  readonly pieceLineKey: string;
  readonly lane: 'left' | 'right' | 'front' | 'back';
  readonly laneIndex: number;
  readonly contours: readonly MeasurementSurfacePatternPieceContourV1[];
  /** Optional 3D panel shape and visible outline in the same source chart. */
  readonly displayContours?: readonly MeasurementSurfacePatternPieceContourV1[];
  /** A posed triangulation on the same material chart, before simulation. */
  readonly placedMesh?: Readonly<{
    flat: readonly (readonly [number, number])[];
    placed: readonly (readonly [number, number, number])[];
    indices: readonly number[];
    boundary: readonly (readonly number[])[];
  }>;
  readonly selected: boolean;
  readonly swatchCss: string | null;
  readonly transform: MeasurementSurfacePatternPieceTransformV1 | null;
  /** Source contour coordinates are physical X/Y millimeters when this is set. */
  readonly physicalPlacement?: MeasurementSurfacePhysicalPiecePlacementV1;
  /** Caller-owned texture on the physical source X/Y chart, with V increasing along source Y. */
  readonly artwork?: Readonly<{
    texture: THREE.Texture;
    boundsMm: MeasurementSurfaceArtworkBoundsMmV1;
  }>;
  readonly seams: readonly MeasurementSurfacePatternPieceSeamV1[];
  readonly topstitch?: Readonly<{
    lineKey: string;
    operationNumber: number;
    widthMm: number;
    threadBomLineKey: string;
    pointsMm: readonly [Readonly<{ x: number; y: number }>, Readonly<{ x: number; y: number }>];
  }>;
}

export type MeasurementSurfacePatternPieceGuideEndpointV1 = Readonly<{
  pieceKey: string;
  contourId: string;
}> &
  (
    | Readonly<{ vertexId: string; pointMm?: never }>
    | Readonly<{ vertexId?: never; pointMm: Readonly<{ x: number; y: number }> }>
  );

export interface MeasurementSurfacePatternPieceGuideV1 {
  readonly guideId: string;
  readonly kind: 'correspondence' | 'thread';
  readonly seamId: string;
  readonly from: MeasurementSurfacePatternPieceGuideEndpointV1;
  readonly to: MeasurementSurfacePatternPieceGuideEndpointV1;
  /** Thread guides are hidden unless the existing BOM/colorway supplied this colour. */
  readonly thread: Readonly<{ bomLineKey: string; colorCss: string }> | null;
}

export type MeasurementSurfacePatternDragPlaneV1 = 'view' | 'xy' | 'xz' | 'yz';

export type MeasurementSurfaceAnnotationProjectionV1 = (
  project: (point: readonly [number, number, number]) => readonly [number, number] | undefined,
  viewport: DOMRect,
  isOccluded?: (point: readonly [number, number, number]) => boolean,
  patternPointWorld?: (
    pieceId: string,
    pointMm: Readonly<{ x: number; y: number }>,
  ) => readonly [number, number, number] | undefined,
  pickClothPoint?: (
    clientX: number,
    clientY: number,
  ) => MeasurementSurfaceAcceptedClothPointV1 | null,
) => void;

export interface MeasurementSurfacePatternPieceOverlayV1 {
  /** Exact contour revision. Selection/tool changes intentionally do not mint geometry. */
  readonly revision: string;
  readonly pieces: readonly MeasurementSurfacePatternPieceV1[];
  readonly tool: 'select' | 'translate' | 'rotate';
  readonly dragPlane?: MeasurementSurfacePatternDragPlaneV1;
  readonly physicalPlacement?: Readonly<{
    rotationAxis: MeasurementSurfacePhysicalPlacementAxisV1;
    depthDrag?: boolean;
    onEdit?: (edit: MeasurementSurfacePhysicalPlacementEditV1) => void;
  }>;
  readonly rotationGroup?: Readonly<{
    pieceKeys: readonly string[];
    onRotate: (
      pivotKey: string,
      radians: number,
      displacements: ReadonlyMap<string, readonly [number, number]>,
    ) => void;
  }>;
  readonly translationGroup?: Readonly<{
    pieceKeys: readonly string[];
    onTranslateBy: (deltaM: readonly [number, number, number]) => void;
  }>;
  readonly visibility: Readonly<{
    pieces: boolean;
    edges: boolean;
    seams: boolean;
    pins: boolean;
    thread: boolean;
  }>;
  readonly guides?: readonly MeasurementSurfacePatternPieceGuideV1[];
  readonly onProjectAnnotations?: MeasurementSurfaceAnnotationProjectionV1;
  readonly onSelectPiece?: (
    piece: Pick<
      MeasurementSurfacePatternPieceV1,
      'pieceKey' | 'scopeKey' | 'pieceId' | 'pieceLineKey'
    >,
    options?: Readonly<{ toggle: boolean }>,
  ) => void;
  readonly onTransformPiece?: (
    pieceKey: string,
    transform: MeasurementSurfacePatternPieceTransformV1,
  ) => void;
}

/** An original named occurrence on an exact saved cut row. */
export type MeasurementSurfaceAcceptedClothPieceV1 = Readonly<{
  row: DxfProductSavedRowIdentityV1;
  sizeToken: string;
  pieceId: string;
  pieceLineKey: string;
  sourceInstancePath: readonly string[];
}>;

export type MeasurementSurfaceAcceptedClothPointV1 = Readonly<{
  triangleIndex: number;
  barycentric: readonly [number, number, number];
}>;

export type MeasurementSurfaceAcceptedClothArtworkV1 = Readonly<{
  /** Two values per expanded draw corner, in exactly the same order as positionsM. */
  uvsInDrawOrder: Float32Array;
  /** Caller-owned textures in triangle range order. An empty slot keeps the cloth color. */
  texturesInRangeOrder: readonly (THREE.Texture | undefined)[];
}>;

export type MeasurementSurfaceClothRayV1 = Readonly<{
  origin: Readonly<{ x: number; y: number; z: number }>;
  direction: Readonly<{ x: number; y: number; z: number }>;
}>;

export type MeasurementSurfaceClothGrabV1 = Readonly<{
  /** Check before capturing a press, even if the previous frame is still on screen. */
  canBegin?: () => boolean;
  /** The visible draw triangle may be behind one or more hidden layers. */
  begin: (ray: MeasurementSurfaceClothRayV1, triangleIndex?: number) => boolean;
  move: (ray: MeasurementSurfaceClothRayV1) => void;
  end: () => void;
}>;

export type MeasurementSurfaceClothButtonV1 = Readonly<{
  /** Distance from the attachment on the fabric to the underside of the cap. */
  standOffM?: number;
  shadePieceId?: string;
  /** A closed head normally rests on the hole. Keep the sewn point for layer isolation. */
  sewnPieceId?: string;
  through?: Readonly<{ pieceId: string; sewnPositionM: readonly [number, number, number] }>;
  positionM: readonly [number, number, number];
  normal: readonly [number, number, number];
  radiusM: number;
  id?: string;
  style?: string;
  color?: number;
  tangent?: readonly [number, number, number];
  look?: ButtonLook;
  zipperHardware?: ZipperHardware;
  slidePath?: readonly Readonly<{
    positionM: readonly [number, number, number];
    normal?: readonly [number, number, number];
    fraction: number;
    span?: number;
  }>[];
}>;

/** An accepted frame in the displayed body's world-metre geometry. */
export type MeasurementSurfaceAcceptedClothV1 = Readonly<{
  positionsM: Float32Array;
  /** Optional per-corner normals in the same expanded draw order as the accepted positions. */
  normals?: Float32Array;
  /** Optional repeated textile chart in draw order, independent of artwork UVs. */
  cottonWeaveUvInDrawOrder?: Float32Array;
  /** Three distances per corner to the sewn edges of its triangle in the material chart. */
  seamDistancesM?: Float32Array;
  /** Cut-space distance, station, length (mm) and finished width, row count, pitch. */
  hemChart?: Readonly<{
    coordinates: Float32Array;
    finish: Float32Array;
    /** Turn count of bias tape, only on garments with binding. */
    binding?: Float32Array;
    /** Existing hem at a partial edge treatment, on faces spanning its ends. */
    originalHem?: Readonly<{ coordinates: Float32Array; finish: Float32Array }>;
  }>;
  frameNumber: number;
  ranges: readonly Readonly<{
    triangleOffset: number;
    triangleCount: number;
    color: number;
    roughness?: number;
    /** Material of this cut. Older frames have a single weave for every range. */
    fabricPreset?: string | null;
    /** A cut with its own assignment keeps it when the main article is changed. */
    inheritsFabric?: boolean;
    visible?: boolean;
    sourcePiece?: MeasurementSurfaceAcceptedClothPieceV1;
    /** Piece identity for accepted frames without an admin source row. */
    patternPieceId?: string;
  }>[];
  isCurrent: () => boolean;
  showBackside?: boolean;
  artwork?: MeasurementSurfaceAcceptedClothArtworkV1;
  onSelectPiece?: (piece: MeasurementSurfaceAcceptedClothPieceV1) => void;
  onSelectPatternPiece?: (pieceId: string) => void;
  highlightedPatternPieceIds?: ReadonlySet<string>;
  onMeasureMiss?: () => void;
  onMeasurePoint?: (hit: MeasurementSurfaceAcceptedClothPointV1) => void;
  onProjectAnnotations?: MeasurementSurfaceAnnotationProjectionV1;
  grab?: MeasurementSurfaceClothGrabV1;
  buttons?: readonly MeasurementSurfaceClothButtonV1[];
  zippers?: readonly MeasurementSurfaceClothZipMeshV1[];
  labels?: readonly MeasurementSurfaceClothLabelV1[];
  onActivateButton?: (id: string) => void;
  onSlideButton?: (id: string, fraction: number) => void;
  nativeInternalLines?: Readonly<{
    frameNumber: number;
    positionsM: Float32Array;
    segmentsM: Float32Array;
    threadStart?: number;
    threadColors?: Uint32Array;
    stitches?: Readonly<{ segmentsM: Float32Array; colors?: Uint32Array; normals?: Float32Array }>;
  }>;
  principalStrain?: Readonly<{
    frameNumber: number;
    positionsM: Float32Array;
    valuesInDrawOrder: Float32Array;
  }>;
  fitMap?: Readonly<{
    kind: MeasurementSurfaceFitMapKindV1;
    frameNumber: number;
    positionsM: Float32Array;
    valuesInDrawOrder: Float32Array;
    maximum: number;
    selectedPoint?: MeasurementSurfaceAcceptedClothPointV1;
    onMiss?: () => void;
  }>;
  /** Frames of a running fitting delivered outside React; this carrier is the durable fallback. */
  live?: MeasurementSurfaceAcceptedClothLiveV1;
}>;

export type MeasurementSurfaceAcceptedClothLiveV1 = Readonly<{
  /** The newest frame of the running fitting, already in the same form as the carrier. */
  latest(): MeasurementSurfaceAcceptedClothV1 | undefined;
  /** Called whenever `latest()` may return a new frame. Returns the unsubscribe function. */
  subscribe(onFrame: () => void): () => void;
}>;

/** The cloth the stage shows: the newest live frame, else the carrier, while it is current. */
export function resolveMeasurementSurfaceAcceptedClothV1(
  carrier: MeasurementSurfaceAcceptedClothV1 | undefined,
): MeasurementSurfaceAcceptedClothV1 | undefined {
  const cloth = carrier?.live?.latest() ?? carrier;
  return cloth?.isCurrent() === true ? cloth : undefined;
}

/** Follows one live channel by identity; notifications only mark dirty and wake the caller. */
export function createMeasurementSurfaceAcceptedClothLiveFollowerV1(onFrame: () => void) {
  let live: MeasurementSurfaceAcceptedClothLiveV1 | undefined;
  let unsubscribe: (() => void) | undefined;
  let dirty = false;
  const follow = (next: MeasurementSurfaceAcceptedClothLiveV1 | undefined) => {
    if (next === live) return;
    unsubscribe?.();
    unsubscribe = undefined;
    live = next;
    dirty = false;
    if (!next) return;
    unsubscribe = next.subscribe(() => {
      if (live !== next) return;
      dirty = true;
      onFrame();
    });
  };
  return {
    follow,
    /** True once for any number of notifications since the previous call. */
    take: () => {
      const was = dirty;
      dirty = false;
      return was;
    },
    dispose: () => follow(undefined),
  };
}

function finiteMeasurementSurfaceValuesV1(values: Float32Array) {
  for (let index = 0; index < values.length; index += 1)
    if (!Number.isFinite(values[index])) return false;
  return true;
}

function sameAcceptedClothFrame(
  previous: MeasurementSurfaceAcceptedClothV1,
  next: MeasurementSurfaceAcceptedClothV1,
) {
  return (
    previous.frameNumber === next.frameNumber &&
    previous.positionsM === next.positionsM &&
    previous.normals === next.normals &&
    previous.cottonWeaveUvInDrawOrder === next.cottonWeaveUvInDrawOrder &&
    previous.seamDistancesM === next.seamDistancesM &&
    previous.hemChart === next.hemChart &&
    previous.ranges === next.ranges &&
    previous.isCurrent === next.isCurrent
  );
}

type AcceptedClothMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial[]>;

// Tighten the depth range to keep the back of a fold from winning individual
// depth samples along its silhouette. Leave half the empty space in front of
// the closest bound. Zooming inside a bound restores the original near plane.
export function fittedClothNearV1(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const axis = camera.getWorldDirection(new THREE.Vector3());
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const sphere = new THREE.Sphere();
  let nearest = Infinity;
  scene.traverseVisible((object) => {
    if (nearest <= camera.near) return;
    if (object instanceof THREE.Sprite) {
      nearest = Math.min(
        nearest,
        sphere.center.setFromMatrixPosition(object.matrixWorld).sub(eye).dot(axis),
      );
      return;
    }
    if (
      !(
        object instanceof THREE.Mesh ||
        object instanceof THREE.Line ||
        object instanceof THREE.Points
      )
    )
      return;
    const source = object instanceof THREE.InstancedMesh ? object : object.geometry;
    if (!source.boundingSphere) source.computeBoundingSphere();
    if (!source.boundingSphere || source.boundingSphere.isEmpty()) return;
    sphere.copy(source.boundingSphere).applyMatrix4(object.matrixWorld);
    const depth = sphere.center.sub(eye).dot(axis) - sphere.radius;
    nearest = Math.min(nearest, depth);
  });
  return nearest > camera.near && nearest < camera.far
    ? Math.max(camera.near, nearest * 0.5)
    : camera.near;
}

function syncAcceptedClothPieceHighlight(
  mesh: AcceptedClothMesh,
  cloth: MeasurementSurfaceAcceptedClothV1,
) {
  const { highlightedPatternPieceIds } = cloth;
  for (const [index, { sourcePiece, patternPieceId, visible }] of cloth.ranges.entries()) {
    const id = sourcePiece?.pieceId ?? patternPieceId;
    const selected = id && visible !== false && highlightedPatternPieceIds?.has(id);
    const material = mesh.material[index];
    material.emissive.setHex(selected ? 0x4d60ff : 0x000000);
    material.emissiveIntensity = selected ? 0.72 : 0;
  }
}

function compileMeasurementSurfaceArtworkV1(shader: THREE.WebGLProgramParametersWithUniforms) {
  if (shader.defines?.FABRIC_HEM) compileClothHemV1(shader, DEFAULT_GARMENT_THREAD_DIAMETER_M);
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <map_fragment>',
    `
      #if defined(USE_MAP) && !defined(USE_COLOR)
        vec4 artwork = texture2D(map, vMapUv);
        vec2 coverage = step(vec2(0.0), vMapUv) * step(vMapUv, vec2(1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, artwork.rgb, artwork.a * coverage.x * coverage.y);
      #endif
    `,
  );
}

// Only the garment casts into these maps. The mannequin can therefore
// receive soft shadows from close fabric without biasing its own geometry.
function compileFittedMannequin(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader =
    'attribute float bodyOcclusion; varying float obscured;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n obscured = bodyOcclusion;',
    );
  shader.fragmentShader =
    'varying float obscured;\n' +
    shader.fragmentShader
      .replace(
        '#include <lights_lambert_pars_fragment>',
        fittedLighting(THREE.ShaderChunk.lights_lambert_pars_fragment),
      )
      .replace(
        '#include <shadowmap_pars_fragment>',
        `
      #include <shadowmap_pars_fragment>
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        // Both depth and spread are fractions of the fitted light volume.
        // Sample a disc with more weight at the point of contact.
        float garmentShade(inout float localCover, float facing, sampler2D depths,
                           vec2 size, float bias, float radius, vec4 coord) {
          // Both direct light and the contribution to localCover vanish here.
          if (facing <= -max(fittingSourceRadius, 0.25)) return 1.0;
          vec3 q = coord.xyz / coord.w;
          if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 1.0;
          const mat2 turn = mat2(-0.73737, 0.67549, -0.67549, -0.73737);
          vec2 dir = vec2(1.0, 0.0);
          float cover = 0.0;
          for (int i = 0; i < 24; ++i) {
            float t = (float(i) + 0.5) / 24.0;
            float spread = mix(0.005, 0.011, t) * t;
            vec2 sampleUv = q.xy + dir * spread;
            float gap = q.z - unpackRGBAToDepth(texture2D(depths, sampleUv));
            float nearby = 1.0 - 0.93 * smoothstep(0.008, 0.062, gap);
            cover += nearby * smoothstep(0.0, 2.0 * spread + 0.0005, gap);
            dir = turn * dir;
          }
          localCover += (cover / 24.0) * smoothstep(-0.25, 0.75, facing);
          return 1.0 - cover * (0.88 / 24.0);
        }
      #endif
    `,
      )
      .replace(
        '#include <lights_fragment_begin>',
        'float localCover = 0.0;\n' +
          THREE.ShaderChunk.lights_fragment_begin.replace(
            'getShadow( directionalShadowMap',
            'garmentShade(localCover, dot(geometryNormal, directLight.direction), directionalShadowMap',
          ),
      )
      .replace(
        '#include <aomap_fragment>',
        `
      #include <aomap_fragment>
      #if NUM_DIR_LIGHTS > 0
        // Keep the unshaded light presets and the fit map unchanged.
        vec3 sources = vec3(0.0);
        for (int i = 0; i < NUM_DIR_LIGHTS; i++) sources += directionalLights[i].color;
        if (receiveShadow && any(greaterThan(sources, vec3(0.0)))) {
          float blocked = clamp(obscured, 0.0, 0.75);
          reflectedLight.indirectDiffuse *= 1.0 - 0.70 * blocked;
          reflectedLight.directDiffuse *= 1.0 - 0.26 * blocked;
        }
      #endif
      // Fabric nearby screens some of the sky even outside the direct light.
      // Bound the loss where the different views of the cloth overlap.
      reflectedLight.indirectDiffuse *= 1.0 - 0.46 * min(1.0, localCover / 1.6);
    `,
      )
      .replace(
        '#include <opaque_fragment>',
        `
      // Roll off bright highlights together to preserve the material's hue.
      if (receiveShadow) {
        float peak = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
        outgoingLight /= 1.0 + 0.24 * peak;
      }
      #include <opaque_fragment>
    `,
      );
}

// The cloth on a covered button uses the same yarns and light as its cut.
// It has its own chart, with no print, seam groove or selection highlight.
function compileFabricFinish(shader: THREE.WebGLProgramParametersWithUniforms) {
  // Match the source used for diffuse lighting in the specular terms too.
  const lighting = fittedLighting(THREE.ShaderChunk.lights_physical_pars_fragment).replaceAll(
    'saturate( dot( normal, lightDir ) )',
    'fabricCosine( dot( normal, lightDir ) )',
  );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      #ifndef USE_COLOR
        #if defined(USE_AOMAP) && defined(USE_NORMALMAP)
          // When individual fibers become subpixel, their short repeat can read
          // as checks. Resolve the two yarns per weave repeat over a longer chart.
          vec2 stride = vNormalMapUv;
          float distant = smoothstep(0.18, 0.64, max(length(dFdx(stride)), length(dFdy(stride))));
          float fiber = texture2D(aoMap, vAoMapUv).g;
          float threads = texture2D(aoMap, stride * (2.0 / vec2(textureSize(aoMap, 0)))).b;
          diffuseColor.rgb *= 1.0 + 0.38 * (fiber - 0.5) * (1.0 - 0.84 * distant)
            + 0.142 * distant * (threads - 0.5);
        #endif
      #endif
    `,
    )
    // Filter the narrow direct reflection over the light's apparent disc.
    // The half vector spreads more at grazing angles. Keep the cloth's
    // roughness for visibility, indirect light and the material itself.
    .replace(
      '#include <lights_physical_pars_fragment>',
      lighting.replaceAll(
        'float D = D_GGX( alpha, dotNH );',
        `
          float sourceAlpha = alpha;
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && !defined(USE_COLOR) && !defined(PHYSICAL)
            if (receiveShadow && alpha < 0.4) {
              float spread = (1.0 - smoothstep(0.20, 0.40, alpha)) * 0.38;
              float delta = min(1.0, spread / max(2.0 * dotVH, 0.125));
              sourceAlpha = sqrt(mix(pow2(alpha), 1.0, pow2(delta)));
            }
          #endif
          float D = D_GGX( sourceAlpha, dotNH );
        `,
      ),
    )
    .replace(
      '#include <opaque_fragment>',
      `
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && !defined(USE_COLOR) && !defined(PHYSICAL)
        // Fit the highlight into the remaining range without clipping the
        // brightest dye channel. The diffuse color and matte cuts stay put.
        float gloss = 1.0 - smoothstep(0.20, 0.40, pow2(material.roughness));
        if (receiveShadow && gloss > 0.0) {
          vec3 detail = reflectedLight.directSpecular;
          vec3 matte = outgoingLight - detail;
          float peak = max(matte.r, max(matte.g, matte.b));
          float shine = max(detail.r, max(detail.g, detail.b));
          float room = max(0.001, 1.0 - peak);
          outgoingLight = matte + detail * (room / (room + shine * gloss));
        }
      #endif
      #include <opaque_fragment>
    `,
    );
  // At grazing angles a pixel may cover only a sliver of a triangle.
  // Sample the shadow inside that sliver. Interpolating at the pixel centre
  // can extrapolate far past the fold and leave a dotted line on the cloth.
  const coveredShadow = (source: string) =>
    source.replace(
      'varying vec4 vDirectionalShadowCoord',
      'centroid varying vec4 vDirectionalShadowCoord',
    );
  shader.vertexShader = shader.vertexShader.replace(
    '#include <shadowmap_pars_vertex>',
    coveredShadow(THREE.ShaderChunk.shadowmap_pars_vertex),
  );

  // In the fitted orthographic light volume, depth and UV have the same
  // scale. Keep contact shadows crisp, widen the filter only for a raised fold.
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <shadowmap_pars_fragment>',
      `
      ${coveredShadow(THREE.ShaderChunk.shadowmap_pars_fragment)}
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
        // A tilted face can span many depth texels even if its interpolated
        // normal points at the lamp. Compare each sample to the receiving
        // plane at the sample centre, so a moving fold cannot shadow itself.
        float fabricCover(sampler2D depths, vec2 size, vec3 q, vec2 slope, float scale, bool nearby) {
          vec2 local = fract(q.xy * size) - 0.5;
          float cover = 0.0;
          for (int y = -1; y <= 1; ++y) {
            for (int x = -1; x <= 1; ++x) {
              vec2 offset = vec2(float(x), float(y)) - local;
              float depth = unpackRGBAToDepth(texture2D(depths, q.xy + offset / size));
              float gap = ((q.z - depth) * size.x + dot(slope, offset)) * scale;
              // Quadratic weights keep the shadow continuous across texels.
              vec2 tail = 1.5 - abs(offset);
              vec2 w = mix(0.75 - offset * offset, 0.5 * tail * tail, step(0.5, abs(offset)));
              float blocked = nearby
                ? smoothstep(0.21, 1.05, gap) * (1.0 - smoothstep(3.0, 6.0, gap))
                : smoothstep(0.5, 2.5, gap);
              cover += w.x * w.y * blocked;
            }
          }
          return cover;
        }
        // Preserve the soft shadow's 4x4 footprint and bias. Its diagonal
        // samples can land beyond the bias even on a flat face. Ignore
        // only matches to that same plane on the side facing the light.
        float fabricContact(sampler2D depths, vec2 size, vec3 q, vec2 gradient, float bias, float facing) {
          vec2 local = fract(q.xy * size + 0.5);
          float cover = 0.0;
          for (int y = -1; y <= 2; ++y) {
            for (int x = -1; x <= 2; ++x) {
              vec2 offset = vec2(float(x), float(y)) - local;
              float depth = unpackRGBAToDepth(texture2D(depths, q.xy + offset / size));
              vec2 weight = min(vec2(1.0), 2.0 - abs(offset));
              float gap = (q.z - depth) * size.x + dot(gradient, offset);
              float onPlane = 1.0 - smoothstep(0.02, 0.16, abs(gap));
              // Filter the depth comparison as well as its position. A hard
              // threshold leaves diagonal stripes beneath small, raised trims.
              float shade = smoothstep(-0.5, 0.5, (q.z + bias - depth) * size.x);
              cover += shade * weight.x * weight.y * (1.0 - facing * onPlane);
            }
          }
          return 1.0 - cover / 9.0;
        }
        float fabricShadow(vec3 lightNormal, float facing, inout float cover, sampler2D depths,
                           vec2 size, float bias, float radius, vec4 coord) {
          vec3 q = coord.xyz / coord.w;
          vec3 dx = dFdx(q), dy = dFdy(q);
          vec3 plane = cross(dx, dy);
          if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 1.0;
          vec2 gradient = -plane.xy * sign(plane.z) / max(abs(plane.z), 1e-14);
          // Estimate nearby cover from both sides of the rear hemisphere.
          if (radius == 0.0) {
            // A smoothed normal can still face the lamp when the actual
            // surface turns away. The reverse side must not occlude itself.
            float planeFacing = plane.z / max(length(plane), 1e-14);
            if (facing > 0.18 && planeFacing > 0.18) {
              float shade = fabricCover(depths, size, q, gradient, facing, true);
              cover = max(cover, shade * smoothstep(0.18, 0.58, min(facing, planeFacing)));
            }
            return 1.0;
          }
          float incidence = abs(facing);
          float slope = clamp(sqrt(max(0.0, 1.0 - incidence * incidence)) / max(incidence, 0.125), 1.0, 8.0);
          bias *= slope;
          float planeSlope = length(plane.xy) / max(abs(plane.z), 1e-14);
          // Correct only the face turned toward the lamp. The opposite
          // face belongs in shadow even if its smooth normal is still lit.
          float towardLight = plane.z / max(length(plane), 1e-14);
          // Close to grazing incidence a single face can fill the filter
          // with its own shadow. Follow the smooth normal in the light's
          // image plane so neighbouring faces share the same sampling bias.
          vec2 away = lightNormal.xy / max(length(lightNormal), 1e-14);
          float fraction = (1.0 - smoothstep(0.25, 0.62, facing)) * smoothstep(-0.15, 0.08, facing);
          q.xy += away * (3.0 * fraction) / size;
          float litSide = smoothstep(0.0, 0.1, towardLight);
          float grazing = smoothstep(0.0, 1.0, planeSlope - slope) * litSide;
          float contact = grazing < 1.0 ? fabricContact(depths, size, q, gradient, bias, litSide) : 1.0;
          if (grazing > 0.0) {
            float shade = fabricCover(depths, size, q, gradient, 1.0 / max(planeSlope, 1.0), false);
            contact = mix(contact, 1.0 - shade, grazing);
          }
          vec2 pixel = 1.0 / size;
          q.z += bias;
          float blocked = 0.0;
          float separation = 0.0;
          const mat2 turn = mat2(-0.73737, 0.67549, -0.67549, -0.73737);
          vec2 stepDir = vec2(1.0, 0.0);
          // A single nearest texel can flip the entire penumbra on a slanted
          // fold. Interpolate blocker weights and gaps separately so the empty
          // texel beside an edge never contributes a fictitious depth.
          for (int i = 0; i < 10; ++i) {
            vec2 uv = q.xy + stepDir * pixel * sqrt(4.0 * float(i));
            vec2 local = fract(uv * size - 0.5);
            for (int y = 0; y < 2; ++y) {
              for (int x = 0; x < 2; ++x) {
                vec2 offset = vec2(float(x), float(y)) - local;
                vec2 weight = 1.0 - abs(offset);
                float depth = unpackRGBAToDepth(texture2D(depths, uv + offset * pixel));
                float gap = (q.z - depth) * size.x;
                float w = weight.x * weight.y * smoothstep(5.0, 12.0, gap / slope);
                separation += w * gap;
                blocked += w;
              }
            }
            stepDir = turn * stepDir;
          }
          if (blocked < 0.01) return contact;
          float width = clamp(0.20 * separation / blocked, 1.0, 8.0);
          float visibility = 0.0;
          // In a close-up a single shadow texel can cover several pixels.
          // Fade to bilinear filtering of the comparisons, never the depths.
          // Keep the single lookup per tap at normal viewing distances.
          float footprint = min(length(dx), length(dy)) * size.x;
          float softness = 1.0 - smoothstep(0.20, 0.55, footprint);
          for (int i = 0; i < 32; ++i) {
            float spread = width * sqrt((float(i) + 0.5) / 32.0);
            vec2 uv = q.xy + stepDir * pixel * spread;
            if (softness == 0.0) {
              float depth = unpackRGBAToDepth(texture2D(depths, uv));
              visibility += smoothstep(-1.0, 1.0, (depth - q.z) * size.x + spread);
            } else {
              vec2 local = fract(uv * size - 0.5);
              vec2 blend = mix(step(vec2(0.5), local), local, softness);
              for (int y = 0; y < 2; ++y) {
                for (int x = 0; x < 2; ++x) {
                  vec2 corner = vec2(float(x), float(y));
                  vec2 weight = 1.0 - abs(corner - blend);
                  float depth = unpackRGBAToDepth(texture2D(depths, uv + (corner - local) * pixel));
                  visibility += weight.x * weight.y * smoothstep(-1.0, 1.0, (depth - q.z) * size.x + spread);
                }
              }
            }
            stepDir = turn * stepDir;
          }
          return mix(contact, visibility / 32.0, smoothstep(1.0, 3.0, width) * min(1.0, blocked * 0.5));
        }
      #endif
    `,
    )
    .replace(
      '#include <lights_fragment_begin>',
      'float layerCover = 0.0;\n' +
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'getShadow( directionalShadowMap',
          'fabricShadow(mat3(directionalShadowMatrix[ i ]) * inverseTransformDirection(nonPerturbedNormal, viewMatrix), ' +
            'dot(nonPerturbedNormal, directLight.direction), layerCover, directionalShadowMap',
        ),
    )
    .replace(
      '#include <aomap_fragment>',
      `
      #include <aomap_fragment>
      reflectedLight.indirectDiffuse *= 1.0 - 0.28 * layerCover;
    `,
    );
}

// A filtered, tone-on-tone sewing line on the cloth itself. Shares its depth, print
// and dye. There is no overlay bridging separated pieces or covering the body.
function compileSewnSurface(shader: THREE.WebGLProgramParametersWithUniforms) {
  compileMeasurementSurfaceArtworkV1(shader);
  shader.uniforms.threadDiameter = { value: DEFAULT_GARMENT_THREAD_DIAMETER_M };
  shader.vertexShader =
    'attribute vec3 seamDistance; varying vec3 vSeam;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vSeam = seamDistance;',
    );
  shader.fragmentShader =
    'varying vec3 vSeam; uniform float threadDiameter;\n' +
    shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      #ifndef USE_COLOR
        // A diagonal stitch covers the same width as a horizontal one.
        vec3 seamDx = dFdx(vSeam), seamDy = dFdy(vSeam);
        vec3 pixel = sqrt(seamDx * seamDx + seamDy * seamDy + vec3(1e-14));
        vec3 width = max(pixel, vec3(threadDiameter));
        vec3 edge = 1.0 - smoothstep(0.25 * width, width, vSeam);
        // Resolve the thread in its groove only while it spans a pixel.
        // On stretched triangles the chart alone can overstate its width.
        vec3 dx = -dFdx(vViewPosition), dy = -dFdy(vViewPosition);
        float footprint = min(length(dx), length(dy));
        vec3 closeUp = 1.0 - smoothstep(0.35, 1.05, max(pixel, footprint) / threadDiameter);
        vec3 relative = vSeam / threadDiameter;
        vec3 valley = closeUp * exp(-0.5 * relative * relative);
        vec3 thread = closeUp * exp(-8.0 * relative * relative);
        vec3 shade = 0.27 * edge + 0.15 * valley - 0.23 * thread;
        diffuseColor.rgb *= 1.0 - max(max(shade.x, shade.y), shade.z);
      #endif
    `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
      #include <normal_fragment_maps>
      #ifndef USE_COLOR
        // A shallow groove at the stitch. Filter its profile at the current
        // pixel footprint and bend only the shading normal, never the cut.
        vec3 plane = cross(dx, dy);
        // At a very tight turn, the shared shading normal can point into
        // the visible face. Reflect that component back out, fading to zero
        // at grazing angles. Keep the two sides independent of camera motion.
        vec3 geometric = normalize(plane);
        float inward = min(0.0, dot(nonPerturbedNormal, geometric));
        if (inward < 0.0) {
          float weight = inward * inward * inward * inward;
          #if NUM_DIR_LIGHTS > 0 && !defined(FLAT_SHADED)
            // A sliver that turns back on itself can face a lamp even though
            // the entire smooth patch faces away. Keep that patch in shade.
            // A short interpolated normal indicates disagreeing corners.
            float lit = -1.0;
            for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
              if (any(greaterThan(directionalLights[i].color, vec3(0.0))))
                lit = max(lit, dot(nonPerturbedNormal, directionalLights[i].direction));
            }
            float reversal = inward * inward * dot(vNormal, vNormal);
            weight *= 1.0 - smoothstep(0.50, 0.70, reversal) * (1.0 - smoothstep(-0.15, 0.0, lit));
          #endif
          nonPerturbedNormal = normalize(nonPerturbedNormal - 2.0 * inward * weight * geometric);
          normal = normalize(normal - 2.0 * weight * dot(normal, geometric) * geometric);
        }
        vec3 band = sqrt(vec3(pow(4.0 * threadDiameter, 2.0)) + pixel * pixel);
        vec3 t = vSeam / band;
        vec3 profile = 3.0 * threadDiameter / band * t * exp(-2.0 * t * t);
        profile += relative * (0.18 * valley - 1.6 * thread);
        vec3 along = dx * dot(seamDy, profile) - dy * dot(seamDx, profile);
        vec3 slope = cross(plane, along) / max(dot(plane, plane), 1e-20);
        normal = normalize(normal - slope * min(1.0, 0.42 / max(length(slope), 0.0001)));
      #endif
    `,
      );
  compileFabricFinish(shader);
}

function setMeasurementSurfaceArtworkMapV1(
  material: THREE.MeshLambertMaterial | THREE.MeshStandardMaterial,
  texture: THREE.Texture | undefined,
) {
  if (material.map === (texture ?? null)) return;
  material.map = texture ?? null;
  if (texture && material.onBeforeCompile !== compileSewnSurface)
    material.onBeforeCompile = compileMeasurementSurfaceArtworkV1;
  material.needsUpdate = true;
}

export function updateMeasurementSurfaceAcceptedClothArtworkV1(
  mesh: AcceptedClothMesh,
  artwork: MeasurementSurfaceAcceptedClothArtworkV1 | undefined,
) {
  const uvs = artwork?.uvsInDrawOrder;
  const textures = artwork?.texturesInRangeOrder;
  const valid =
    uvs &&
    textures?.length === mesh.material.length &&
    textures.some(Boolean) &&
    uvs.length === mesh.geometry.getAttribute('position').count * 2 &&
    uvs.every(Number.isFinite);
  if (valid) mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  else mesh.geometry.deleteAttribute('uv');
  mesh.material.forEach((material, index) =>
    setMeasurementSurfaceArtworkMapV1(material, valid ? textures[index] : undefined),
  );
}

function acceptedNativeLineOverlayV1(cloth: MeasurementSurfaceAcceptedClothV1) {
  const overlay = cloth.nativeInternalLines;
  if (
    !overlay ||
    overlay.frameNumber !== cloth.frameNumber ||
    overlay.positionsM !== cloth.positionsM ||
    !cloth.isCurrent()
  )
    return null;
  return overlay;
}

function isAcceptedLineBufferV1(segmentsM: Float32Array) {
  return (
    segmentsM.length > 0 &&
    segmentsM.length % 6 === 0 &&
    finiteMeasurementSurfaceValuesV1(segmentsM)
  );
}

function acceptedInternalLineSegmentsV1(cloth: MeasurementSurfaceAcceptedClothV1) {
  const segmentsM = acceptedNativeLineOverlayV1(cloth)?.segmentsM;
  return segmentsM && isAcceptedLineBufferV1(segmentsM) ? segmentsM : null;
}

function acceptedStitchLinesV1(cloth: MeasurementSurfaceAcceptedClothV1) {
  const stitches = acceptedNativeLineOverlayV1(cloth)?.stitches;
  return stitches && isAcceptedLineBufferV1(stitches.segmentsM) ? stitches : null;
}

export function createMeasurementSurfaceAcceptedInternalLinesV1(
  cloth: MeasurementSurfaceAcceptedClothV1,
) {
  const segmentsM = acceptedInternalLineSegmentsV1(cloth);
  if (!segmentsM) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(segmentsM.slice(), 3));
  const material = new THREE.LineBasicMaterial({
    color: 0xee8657,
    depthWrite: false,
    toneMapped: false,
  });
  const lines = new THREE.LineSegments(geometry, material);
  colorAcceptedInternalLines(
    lines,
    cloth.nativeInternalLines?.threadStart,
    cloth.nativeInternalLines?.threadColors,
  );
  lines.renderOrder = 1;
  return lines;
}

function colorAcceptedInternalLines(
  lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>,
  threadStart?: number,
  threadColors?: Uint32Array,
) {
  if (
    lines.geometry.userData.threadStart === threadStart &&
    lines.geometry.userData.threadColors === threadColors
  )
    return;
  lines.geometry.userData.threadStart = threadStart;
  lines.geometry.userData.threadColors = threadColors;
  if (threadStart === undefined) {
    lines.geometry.deleteAttribute('color');
    lines.material.color.setHex(0xee8657);
    lines.material.vertexColors = false;
  } else {
    const positions = lines.geometry.getAttribute('position');
    const colors = new Float32Array(positions.count * 3);
    const seam = new THREE.Color(0xee8657);
    const stitch = new THREE.Color();
    for (let vertex = 0; vertex < positions.count; vertex++)
      (vertex < threadStart
        ? seam
        : stitch.setHex(threadColors?.[vertex - threadStart] ?? 0x5d5145)
      ).toArray(colors, vertex * 3);
    lines.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    lines.material.color.setHex(0xffffff);
    lines.material.vertexColors = true;
  }
  lines.material.needsUpdate = true;
}

/** Copy a valid frame's segments into mounted lines of the same count; false → caller recreates. */
export function updateMeasurementSurfaceAcceptedInternalLinesV1(
  lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>,
  cloth: MeasurementSurfaceAcceptedClothV1,
): boolean {
  const segmentsM = acceptedInternalLineSegmentsV1(cloth);
  const positions = lines.geometry.getAttribute('position');
  if (
    !segmentsM ||
    !(positions instanceof THREE.BufferAttribute) ||
    positions.array.length !== segmentsM.length
  )
    return false;
  positions.copyArray(segmentsM);
  colorAcceptedInternalLines(
    lines,
    cloth.nativeInternalLines?.threadStart,
    cloth.nativeInternalLines?.threadColors,
  );
  positions.needsUpdate = true;
  lines.geometry.computeBoundingSphere();
  return true;
}

/** The rendered material side also controls ordinary raycasting against the same mesh. */
export function updateMeasurementSurfaceAcceptedClothBacksideV1(
  mesh: AcceptedClothMesh,
  showBackside = true,
) {
  const side = showBackside ? THREE.DoubleSide : THREE.FrontSide;
  for (const material of mesh.material) {
    if (material.side === side) continue;
    material.side = side;
    material.needsUpdate = true;
  }
}

/** Apply the exact frame's scalar data to its existing mesh without replacing geometry or groups. */
export function updateMeasurementSurfaceAcceptedClothStrainV1(
  mesh: AcceptedClothMesh,
  cloth: MeasurementSurfaceAcceptedClothV1,
): boolean {
  const fitMap = cloth.fitMap;
  const overlay = fitMap ?? cloth.principalStrain;
  const positions = mesh.geometry.getAttribute('position');
  const triangleCount = positions.count / 3;
  const values = overlay?.valuesInDrawOrder;
  const show =
    !!overlay &&
    overlay.frameNumber === cloth.frameNumber &&
    overlay.positionsM === cloth.positionsM &&
    positions.count * 3 === cloth.positionsM.length &&
    values instanceof Float32Array &&
    values.length === triangleCount &&
    values.every(Number.isFinite) &&
    (!fitMap || (Number.isFinite(fitMap.maximum) && fitMap.maximum > 0)) &&
    cloth.isCurrent();

  if (show) {
    const palette = fitMap && MEASUREMENT_SURFACE_FIT_MAP_COLORS_V1[fitMap.kind];
    const clampMagnitude = fitMap?.maximum ?? principalStrainScale.clampMagnitude;
    let colors = mesh.geometry.getAttribute('color');
    if (!colors) {
      colors = new THREE.BufferAttribute(new Float32Array(positions.count * 3), 3);
      mesh.geometry.setAttribute('color', colors);
    }
    const cold = new THREE.Color(palette?.minimum ?? principalStrainScale.compression);
    const center = new THREE.Color(palette?.neutral ?? principalStrainScale.neutral);
    const hot = new THREE.Color(palette?.maximum ?? principalStrainScale.extension);
    const color = new THREE.Color();
    for (const [index, value] of values.entries()) {
      const blend = Math.min(Math.abs(value) / clampMagnitude, 1);
      color.copy(center).lerp(value < 0 ? cold : hot, blend);
      const first = index * 3;
      colors.setXYZ(first, color.r, color.g, color.b);
      colors.setXYZ(first + 1, color.r, color.g, color.b);
      colors.setXYZ(first + 2, color.r, color.g, color.b);
    }
    colors.needsUpdate = true;
  }

  for (const [index, material] of mesh.material.entries()) {
    if (material.vertexColors === show) continue;
    material.color.setHex(show ? 0xffffff : cloth.ranges[index].color);
    material.vertexColors = show;
    if (material instanceof THREE.MeshPhysicalMaterial)
      syncMeasurementSurfaceCottonColorV1(material, cloth.ranges[index].color, show);
    material.needsUpdate = true;
  }
  return show;
}

/** Build the accepted mesh with private, dynamic position/normal copies; null for an invalid frame. */
export function createMeasurementSurfaceAcceptedClothMeshV1(
  cloth: MeasurementSurfaceAcceptedClothV1,
): AcceptedClothMesh | null {
  if (!cloth.positionsM.length || cloth.positionsM.length % 9 !== 0) return null;
  let triangle = 0;
  if (
    !finiteMeasurementSurfaceValuesV1(cloth.positionsM) ||
    !cloth.ranges.length ||
    cloth.ranges.some((range) => {
      if (
        range.triangleOffset !== triangle ||
        range.triangleCount <= 0 ||
        !Number.isSafeInteger(range.triangleCount)
      )
        return true;
      triangle += range.triangleCount;
      return false;
    }) ||
    triangle * 9 !== cloth.positionsM.length
  )
    return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(cloth.positionsM.slice(), 3));
  if (
    cloth.normals?.length === cloth.positionsM.length &&
    finiteMeasurementSurfaceValuesV1(cloth.normals)
  )
    geometry.setAttribute('normal', new THREE.BufferAttribute(cloth.normals.slice(), 3));
  else geometry.computeVertexNormals();
  (geometry.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  (geometry.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  const weaveUv = cloth.cottonWeaveUvInDrawOrder;
  const cottonRanges = cloth.ranges.map(
    ({ fabricPreset }) => fabricPreset === undefined || fabricPreset === 'cotton',
  );
  const cotton =
    weaveUv &&
    cottonRanges.includes(true) &&
    weaveUv.length === geometry.getAttribute('position').count * 2 &&
    finiteMeasurementSurfaceValuesV1(weaveUv)
      ? createMeasurementSurfaceCottonMapsV1()
      : undefined;
  if (cotton && weaveUv) {
    geometry.setAttribute('uv1', new THREE.BufferAttribute(weaveUv, 2));
    geometry.addEventListener('dispose', () => {
      cotton.normalMap.dispose();
      cotton.roughnessMap.dispose();
      cotton.aoMap.dispose();
    });
  }
  const seams = cloth.seamDistancesM;
  if (seams?.length === cloth.positionsM.length && finiteMeasurementSurfaceValuesV1(seams))
    geometry.setAttribute('seamDistance', new THREE.BufferAttribute(seams, 3));
  const hem = cloth.hemChart;
  if (
    hem &&
    hem.coordinates.length === cloth.positionsM.length &&
    hem.finish.length === cloth.positionsM.length &&
    finiteMeasurementSurfaceValuesV1(hem.coordinates) &&
    finiteMeasurementSurfaceValuesV1(hem.finish)
  ) {
    geometry.setAttribute('hemPath', new THREE.BufferAttribute(hem.coordinates, 3));
    geometry.setAttribute('hemStyle', new THREE.BufferAttribute(hem.finish, 3));
    if (
      hem.binding &&
      hem.binding.length * 3 === cloth.positionsM.length &&
      finiteMeasurementSurfaceValuesV1(hem.binding)
    )
      geometry.setAttribute('biasTurns', new THREE.BufferAttribute(hem.binding, 1));
    const original = hem.originalHem;
    if (
      original &&
      original.coordinates.length === cloth.positionsM.length &&
      original.finish.length === cloth.positionsM.length &&
      finiteMeasurementSurfaceValuesV1(original.coordinates) &&
      finiteMeasurementSurfaceValuesV1(original.finish)
    ) {
      geometry.setAttribute('originalHemPath', new THREE.BufferAttribute(original.coordinates, 3));
      geometry.setAttribute('originalHemStyle', new THREE.BufferAttribute(original.finish, 3));
    }
  }
  const materials = cloth.ranges.map(
    ({ triangleOffset, triangleCount, color, roughness, visible }, index) => {
      geometry.addGroup(triangleOffset * 3, triangleCount * 3, index);
      const material =
        cotton && cottonRanges[index]
          ? createMeasurementSurfaceCottonMaterialV1(color, cotton, roughness)
          : new THREE.MeshStandardMaterial({ color, roughness: roughness ?? 0.75 });
      if (geometry.hasAttribute('hemPath')) {
        material.defines = { ...material.defines, FABRIC_HEM: 1 };
        const binding = geometry.getAttribute('biasTurns');
        if (
          binding?.array
            .subarray(triangleOffset * 3, (triangleOffset + triangleCount) * 3)
            .some(Boolean)
        )
          material.defines.FABRIC_BINDING = 1;
        const original = geometry.getAttribute('originalHemStyle');
        if (
          original?.array
            .subarray(triangleOffset * 9, (triangleOffset + triangleCount) * 9)
            .some(Boolean)
        )
          material.defines.FABRIC_HEM_JOIN = 1;
        material.onBeforeCompile = compileMeasurementSurfaceArtworkV1;
      }
      if (geometry.hasAttribute('seamDistance')) material.onBeforeCompile = compileSewnSurface;
      material.visible = visible !== false;
      return material;
    },
  );
  const mesh = new THREE.Mesh(geometry, materials);
  updateMeasurementSurfaceAcceptedClothBacksideV1(mesh, cloth.showBackside);
  if (cloth.artwork) updateMeasurementSurfaceAcceptedClothArtworkV1(mesh, cloth.artwork);
  syncAcceptedClothPieceHighlight(mesh, cloth);
  return mesh;
}

function sameAcceptedClothArtworkV1(
  previous: MeasurementSurfaceAcceptedClothArtworkV1 | undefined,
  next: MeasurementSurfaceAcceptedClothArtworkV1 | undefined,
) {
  if (previous === next) return true;
  if (
    !previous ||
    !next ||
    previous.uvsInDrawOrder !== next.uvsInDrawOrder ||
    previous.texturesInRangeOrder.length !== next.texturesInRangeOrder.length
  )
    return false;
  for (let index = 0; index < next.texturesInRangeOrder.length; index += 1)
    if (previous.texturesInRangeOrder[index] !== next.texturesInRangeOrder[index]) return false;
  return true;
}

/**
 * Apply a frame of the mounted frame's topology to its mesh in place: the geometry, attributes,
 * groups and materials are kept. False (nothing changed) when the caller must rebuild instead.
 * Principal strain and internal lines stay with their own helpers.
 */
export function updateMeasurementSurfaceAcceptedClothFrameV1(
  mesh: AcceptedClothMesh,
  previous: MeasurementSurfaceAcceptedClothV1,
  next: MeasurementSurfaceAcceptedClothV1,
): boolean {
  const { geometry } = mesh;
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  if (
    !(positions instanceof THREE.BufferAttribute) ||
    !(normals instanceof THREE.BufferAttribute) ||
    positions.array.length !== next.positionsM.length ||
    normals.array.length !== next.positionsM.length ||
    previous.positionsM.length !== next.positionsM.length ||
    previous.cottonWeaveUvInDrawOrder !== next.cottonWeaveUvInDrawOrder ||
    previous.seamDistancesM !== next.seamDistancesM ||
    previous.hemChart !== next.hemChart ||
    previous.ranges.length !== next.ranges.length ||
    mesh.material.length !== next.ranges.length
  )
    return false;
  for (let index = 0; index < next.ranges.length; index += 1) {
    const before = previous.ranges[index];
    const after = next.ranges[index];
    if (
      before.triangleOffset !== after.triangleOffset ||
      before.triangleCount !== after.triangleCount ||
      before.fabricPreset !== after.fabricPreset
    )
      return false;
  }
  if (!finiteMeasurementSurfaceValuesV1(next.positionsM)) return false;

  positions.copyArray(next.positionsM);
  positions.needsUpdate = true;
  if (
    next.normals?.length === next.positionsM.length &&
    finiteMeasurementSurfaceValuesV1(next.normals)
  ) {
    normals.copyArray(next.normals);
    normals.needsUpdate = true;
  } else geometry.computeVertexNormals();
  for (let index = 0; index < next.ranges.length; index += 1) {
    const material = mesh.material[index];
    const { color, roughness, visible } = next.ranges[index];
    material.visible = visible !== false;
    const cotton = material instanceof THREE.MeshPhysicalMaterial;
    material.roughness = roughness ?? (cotton ? cottonSurfaceRoughnessV1 : 0.75);
    if (previous.ranges[index].color !== color) {
      if (!material.vertexColors) material.color.setHex(color);
      if (cotton) syncMeasurementSurfaceCottonColorV1(material, color, material.vertexColors);
    }
  }
  if (previous.showBackside !== next.showBackside)
    updateMeasurementSurfaceAcceptedClothBacksideV1(mesh, next.showBackside);
  if (!sameAcceptedClothArtworkV1(previous.artwork, next.artwork))
    updateMeasurementSurfaceAcceptedClothArtworkV1(mesh, next.artwork);
  if (previous.highlightedPatternPieceIds || next.highlightedPatternPieceIds)
    syncAcceptedClothPieceHighlight(mesh, next);
  geometry.computeBoundingSphere();
  if (geometry.boundingBox) geometry.computeBoundingBox();
  return true;
}

function intersectAcceptedCloth(
  raycaster: THREE.Raycaster,
  clothMesh: THREE.Mesh,
  bodyMesh: THREE.Mesh | null,
  cloth: MeasurementSurfaceAcceptedClothV1,
) {
  if (!cloth.isCurrent()) return null;
  const hit = raycaster
    .intersectObjects(bodyMesh?.visible ? [bodyMesh, clothMesh] : [clothMesh], false)
    .find(
      ({ object, face }) =>
        object !== clothMesh || cloth.ranges[face?.materialIndex ?? 0]?.visible !== false,
    );
  return hit?.object === clothMesh && hit.faceIndex != null && cloth.isCurrent() ? hit : null;
}

/** Resolve the frontmost accepted triangle's exact source occurrence. */
export function pickMeasurementSurfaceAcceptedClothPieceV1(
  raycaster: THREE.Raycaster,
  clothMesh: THREE.Mesh,
  bodyMesh: THREE.Mesh | null,
  cloth: MeasurementSurfaceAcceptedClothV1,
): MeasurementSurfaceAcceptedClothPieceV1 | null {
  const triangle = intersectAcceptedCloth(raycaster, clothMesh, bodyMesh, cloth)?.faceIndex;
  if (triangle == null) return null;
  return (
    cloth.ranges.find(
      ({ triangleOffset, triangleCount }) =>
        triangle >= triangleOffset && triangle < triangleOffset + triangleCount,
    )?.sourcePiece ?? null
  );
}

/** Pick on the same rendered triangle and camera used for ordinary garment selection. */
export function pickMeasurementSurfaceAcceptedClothPointV1(
  raycaster: THREE.Raycaster,
  clothMesh: THREE.Mesh,
  bodyMesh: THREE.Mesh | null,
  cloth: MeasurementSurfaceAcceptedClothV1,
): MeasurementSurfaceAcceptedClothPointV1 | null {
  const hit = intersectAcceptedCloth(raycaster, clothMesh, bodyMesh, cloth);
  const triangleIndex = hit?.faceIndex;
  if (triangleIndex == null || !hit?.face || triangleIndex * 9 + 8 >= cloth.positionsM.length)
    return null;
  const offset = triangleIndex * 9;
  const weights = THREE.Triangle.getBarycoord(
    clothMesh.worldToLocal(hit.point.clone()),
    new THREE.Vector3().fromArray(cloth.positionsM, offset),
    new THREE.Vector3().fromArray(cloth.positionsM, offset + 3),
    new THREE.Vector3().fromArray(cloth.positionsM, offset + 6),
    new THREE.Vector3(),
  );
  if (!weights || !weights.toArray().every((value) => value >= -1e-9 && value <= 1 + 1e-9))
    return null;
  const [a, b, c] = weights.toArray().map((value) => THREE.MathUtils.clamp(value, 0, 1));
  const sum = a + b + c;
  return Object.freeze({ triangleIndex, barycentric: [a / sum, b / sum, c / sum] as const });
}

export const MEASUREMENT_SURFACE_PATTERN_PIECE_PROJECTED_HIT_RECEIPT_V1 =
  'measurement-surface-pattern-piece-projected-hit-receipt-v1' as const;
export const MEASUREMENT_SURFACE_PATTERN_PIECE_TRANSFORM_RECEIPT_V1 =
  'measurement-surface-pattern-piece-transform-receipt-v1' as const;

export interface MeasurementSurfacePatternPieceProjectedHitReceiptV1 {
  readonly schemaVersion: typeof MEASUREMENT_SURFACE_PATTERN_PIECE_PROJECTED_HIT_RECEIPT_V1;
  readonly overlayRevision: string;
  readonly renderRevision: number;
  readonly viewport: Readonly<{ width: number; height: number }>;
  readonly targets: readonly Readonly<{
    pieceKey: string;
    pieceId: string;
    /** Canvas viewport fraction, clamped to the inclusive [0, 1] range. */
    x: number;
    /** Canvas viewport fraction, clamped to the inclusive [0, 1] range. */
    y: number;
  }>[];
}

export interface MeasurementSurfacePatternPieceTransformReceiptV1 {
  readonly schemaVersion: typeof MEASUREMENT_SURFACE_PATTERN_PIECE_TRANSFORM_RECEIPT_V1;
  readonly source: 'caller-owned-overlay-props';
  readonly overlayRevision: string;
  readonly transformRevision: string;
  readonly transforms: readonly Readonly<{
    pieceKey: string;
    pieceId: string;
    offsetM: readonly [number, number, number];
    rotationRad: number;
  }>[];
}

function measurementSurfaceReceiptRecordV1(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function measurementSurfaceReceiptStringV1(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function measurementSurfaceReceiptFiniteV1(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function measurementSurfaceReceiptHashV1(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Reconstructs the published transform receipt from caller-owned overlay props only. Local Three
 * gesture state can therefore never masquerade as a completed application transform.
 */
export function measurementSurfacePatternPieceTransformReceiptV1(
  overlay: MeasurementSurfacePatternPieceOverlayV1 | undefined,
): MeasurementSurfacePatternPieceTransformReceiptV1 | null {
  if (!overlay || !measurementSurfaceReceiptStringV1(overlay.revision)) return null;
  const seenPieceKeys = new Set<string>();
  const transforms: MeasurementSurfacePatternPieceTransformReceiptV1['transforms'][number][] = [];
  for (const piece of [...overlay.pieces].sort((left, right) =>
    left.pieceKey.localeCompare(right.pieceKey),
  )) {
    if (
      !measurementSurfaceReceiptStringV1(piece.pieceKey) ||
      !measurementSurfaceReceiptStringV1(piece.pieceId) ||
      seenPieceKeys.has(piece.pieceKey)
    ) {
      return null;
    }
    seenPieceKeys.add(piece.pieceKey);
    const offset = piece.transform?.offsetM ?? ([0, 0, 0] as const);
    const rotationRad = piece.transform?.rotationRad ?? 0;
    if (!offset.every(Number.isFinite) || !Number.isFinite(rotationRad)) return null;
    transforms.push(
      Object.freeze({
        pieceKey: piece.pieceKey,
        pieceId: piece.pieceId,
        offsetM: Object.freeze(
          offset.map((value) => (Object.is(value, -0) ? 0 : value)) as [number, number, number],
        ),
        rotationRad: Object.is(rotationRad, -0) ? 0 : rotationRad,
      }),
    );
  }
  const canonical = JSON.stringify([
    overlay.revision,
    transforms.map(({ pieceKey, pieceId, offsetM, rotationRad }) => [
      pieceKey,
      pieceId,
      offsetM,
      rotationRad,
    ]),
  ]);
  return Object.freeze({
    schemaVersion: MEASUREMENT_SURFACE_PATTERN_PIECE_TRANSFORM_RECEIPT_V1,
    source: 'caller-owned-overlay-props',
    overlayRevision: overlay.revision,
    transformRevision: `pattern-transform-v1:${measurementSurfaceReceiptHashV1(canonical)}`,
    transforms: Object.freeze(transforms),
  });
}

export function validateMeasurementSurfacePatternPieceTransformReceiptV1(
  value: unknown,
  expectedOverlayRevision: string,
): MeasurementSurfacePatternPieceTransformReceiptV1 | null {
  const record = measurementSurfaceReceiptRecordV1(value);
  if (
    !record ||
    record.schemaVersion !== MEASUREMENT_SURFACE_PATTERN_PIECE_TRANSFORM_RECEIPT_V1 ||
    record.source !== 'caller-owned-overlay-props' ||
    record.overlayRevision !== expectedOverlayRevision ||
    !measurementSurfaceReceiptStringV1(record.transformRevision) ||
    !Array.isArray(record.transforms)
  ) {
    return null;
  }
  const seenPieceKeys = new Set<string>();
  const transforms: MeasurementSurfacePatternPieceTransformReceiptV1['transforms'][number][] = [];
  for (const candidate of record.transforms) {
    const transform = measurementSurfaceReceiptRecordV1(candidate);
    const pieceKey = measurementSurfaceReceiptStringV1(transform?.pieceKey);
    const pieceId = measurementSurfaceReceiptStringV1(transform?.pieceId);
    const rotationRad = measurementSurfaceReceiptFiniteV1(transform?.rotationRad);
    const offset = transform?.offsetM;
    if (
      !transform ||
      !pieceKey ||
      !pieceId ||
      seenPieceKeys.has(pieceKey) ||
      rotationRad === null ||
      !Array.isArray(offset) ||
      offset.length !== 3 ||
      offset.some((coordinate) => measurementSurfaceReceiptFiniteV1(coordinate) === null)
    ) {
      return null;
    }
    seenPieceKeys.add(pieceKey);
    transforms.push(
      Object.freeze({
        pieceKey,
        pieceId,
        offsetM: Object.freeze([offset[0], offset[1], offset[2]] as [number, number, number]),
        rotationRad,
      }),
    );
  }
  return Object.freeze({
    schemaVersion: MEASUREMENT_SURFACE_PATTERN_PIECE_TRANSFORM_RECEIPT_V1,
    source: 'caller-owned-overlay-props',
    overlayRevision: expectedOverlayRevision,
    transformRevision: record.transformRevision as string,
    transforms: Object.freeze(transforms),
  });
}

export function validateMeasurementSurfacePatternPieceProjectedHitReceiptV1(
  value: unknown,
  expected: Readonly<{ overlayRevision: string; renderRevision?: number }>,
): MeasurementSurfacePatternPieceProjectedHitReceiptV1 | null {
  const record = measurementSurfaceReceiptRecordV1(value);
  const viewport = measurementSurfaceReceiptRecordV1(record?.viewport);
  const renderRevision = measurementSurfaceReceiptFiniteV1(record?.renderRevision);
  const width = measurementSurfaceReceiptFiniteV1(viewport?.width);
  const height = measurementSurfaceReceiptFiniteV1(viewport?.height);
  if (
    !record ||
    record.schemaVersion !== MEASUREMENT_SURFACE_PATTERN_PIECE_PROJECTED_HIT_RECEIPT_V1 ||
    record.overlayRevision !== expected.overlayRevision ||
    renderRevision === null ||
    !Number.isInteger(renderRevision) ||
    renderRevision <= 0 ||
    (expected.renderRevision !== undefined && renderRevision !== expected.renderRevision) ||
    width === null ||
    width <= 0 ||
    height === null ||
    height <= 0 ||
    !Array.isArray(record.targets)
  ) {
    return null;
  }
  const seenPieceKeys = new Set<string>();
  const targets: MeasurementSurfacePatternPieceProjectedHitReceiptV1['targets'][number][] = [];
  for (const candidate of record.targets) {
    const target = measurementSurfaceReceiptRecordV1(candidate);
    const pieceKey = measurementSurfaceReceiptStringV1(target?.pieceKey);
    const pieceId = measurementSurfaceReceiptStringV1(target?.pieceId);
    const x = measurementSurfaceReceiptFiniteV1(target?.x);
    const y = measurementSurfaceReceiptFiniteV1(target?.y);
    if (
      !target ||
      !pieceKey ||
      !pieceId ||
      seenPieceKeys.has(pieceKey) ||
      x === null ||
      x < 0 ||
      x > 1 ||
      y === null ||
      y < 0 ||
      y > 1
    ) {
      return null;
    }
    seenPieceKeys.add(pieceKey);
    targets.push(Object.freeze({ pieceKey, pieceId, x, y }));
  }
  return Object.freeze({
    schemaVersion: MEASUREMENT_SURFACE_PATTERN_PIECE_PROJECTED_HIT_RECEIPT_V1,
    overlayRevision: expected.overlayRevision,
    renderRevision,
    viewport: Object.freeze({ width, height }),
    targets: Object.freeze(targets),
  });
}

interface MeasurementSurfacePatternPieceSceneBindingV1 {
  readonly piece: MeasurementSurfacePatternPieceV1;
  readonly anchor: THREE.Group;
  readonly content: THREE.Group;
  readonly basePosition: THREE.Vector3;
  readonly meshes: readonly THREE.Mesh[];
  readonly localPoint: (pointMm: Readonly<{ x: number; y: number }>) => THREE.Vector3;
  readonly vertexLocalPositions: ReadonlyMap<string, THREE.Vector3>;
}

export function measurementSurfacePatternDragPlaneV1(
  mode: MeasurementSurfacePatternDragPlaneV1,
  camera: THREE.Camera,
  anchor: THREE.Vector3,
): THREE.Plane {
  const normal = new THREE.Vector3();
  switch (mode) {
    case 'view':
      camera.getWorldDirection(normal);
      break;
    case 'xy':
      normal.z = 1;
      break;
    case 'xz':
      normal.y = 1;
      break;
    case 'yz':
      normal.x = 1;
      break;
  }
  return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, anchor);
}

export function measurementSurfacePatternDragIntersectionV1(
  ray: THREE.Ray,
  plane: THREE.Plane,
  camera: Pick<THREE.PerspectiveCamera, 'near' | 'far' | 'matrixWorldInverse'>,
): THREE.Vector3 | null {
  const alignment = plane.normal.dot(ray.direction);
  // At grazing incidence tiny pointer motion would throw the piece across the scene.
  if (Math.abs(alignment) < Math.sin(Math.PI / 180)) return null;
  const distance = -plane.distanceToPoint(ray.origin) / alignment;
  if (!Number.isFinite(distance) || distance <= 0) return null;
  const point = ray.at(distance, new THREE.Vector3());
  const depth = -point.clone().applyMatrix4(camera.matrixWorldInverse).z;
  return depth >= camera.near && depth <= camera.far ? point : null;
}

export function measurementSurfaceMovePatternOnPlaneV1(
  ray: THREE.Ray,
  camera: Pick<THREE.PerspectiveCamera, 'near' | 'far' | 'matrixWorldInverse'>,
  gesture: { plane: THREE.Plane; startPoint: THREE.Vector3; startPosition: THREE.Vector3 },
  position: THREE.Vector3,
  depthDragUp?: THREE.Vector3,
): void {
  const point = measurementSurfacePatternDragIntersectionV1(ray, gesture.plane, camera);
  if (!point) return;
  const delta = point.sub(gesture.startPoint);
  if (depthDragUp) {
    const depth = delta.dot(depthDragUp);
    delta.copy(gesture.plane.normal).multiplyScalar(depth);
  } else delta.projectOnPlane(gesture.plane.normal);
  position.copy(gesture.startPosition).add(delta);
}

export function focusMeasurementSurfacePatternHitV1(
  overlay: MeasurementSurfacePatternPieceOverlayV1 | undefined,
  piece: MeasurementSurfacePatternPieceV1,
) {
  const group = overlay?.translationGroup;
  if (overlay?.tool === 'translate' && group?.pieceKeys.includes(piece.pieceKey)) return group;
  // During a group move the table keeps its full selection and inspector focus.
  overlay?.onSelectPiece?.(piece);
  return undefined;
}

export function captureMeasurementSurfaceTranslationGroupV1(
  group: NonNullable<MeasurementSurfacePatternPieceOverlayV1['translationGroup']>,
  bindings: ReadonlyMap<string, { anchor: Pick<THREE.Group, 'position'> }>,
) {
  if (group.pieceKeys.length < 2) return null;
  const starts = new Map<THREE.Vector3, THREE.Vector3>();
  for (const key of group.pieceKeys) {
    const position = bindings.get(key)?.anchor.position;
    if (!position || starts.has(position)) return null;
    starts.set(position, position.clone());
  }
  const delta = new THREE.Vector3();
  function preview(change: THREE.Vector3) {
    delta.copy(change);
    for (const [position, start] of starts) position.copy(start).add(delta);
  }
  return {
    group,
    preview,
    finish(commit: boolean) {
      for (const [position, start] of starts) position.copy(start);
      if (commit && delta.lengthSq() > 0) group.onTranslateBy([delta.x, delta.y, delta.z]);
    },
  };
}

export function measurementSurfaceRotationGroupForHitV1(
  overlay: MeasurementSurfacePatternPieceOverlayV1 | undefined,
  pieceKey: string,
) {
  return overlay?.tool === 'rotate' && overlay.rotationGroup?.pieceKeys.includes(pieceKey)
    ? overlay.rotationGroup
    : undefined;
}

export function captureMeasurementSurfaceRotationGroupV1(
  group: NonNullable<MeasurementSurfacePatternPieceOverlayV1['rotationGroup']>,
  bindings: ReadonlyMap<
    string,
    { anchor: Pick<THREE.Group, 'position'>; content: Pick<THREE.Group, 'rotation'> }
  >,
  pivotKey: string,
  startPoint: THREE.Vector3,
) {
  if (group.pieceKeys.length < 2 || !group.pieceKeys.includes(pivotKey)) return null;
  const pivot = bindings.get(pivotKey)?.anchor.position.clone();
  if (!pivot) return null;
  function bearing(point: THREE.Vector3, center: THREE.Vector3) {
    const x = point.x - center.x;
    const y = point.y - center.y;
    // A ray through the pivot does not define an angle.
    return Number.isFinite(x) && Number.isFinite(y) && Math.hypot(x, y) > 1e-6
      ? Math.atan2(y, x)
      : null;
  }
  const initial = bearing(startPoint, pivot);
  if (initial === null) return null;
  const members = new Map<
    string,
    { position: THREE.Vector3; start: THREE.Vector3; rotation: THREE.Euler; angle: number }
  >();
  const anchors = new Set<THREE.Vector3>();
  for (const key of group.pieceKeys) {
    const binding = bindings.get(key);
    if (!binding || anchors.has(binding.anchor.position)) return null;
    anchors.add(binding.anchor.position);
    members.set(key, {
      position: binding.anchor.position,
      start: binding.anchor.position.clone(),
      rotation: binding.content.rotation,
      angle: binding.content.rotation.z,
    });
  }
  let previous = initial;
  let turns = 0;
  let radians = 0;
  let finished = false;
  return {
    group,
    preview(point: THREE.Vector3) {
      if (finished) return;
      const current = bearing(point, pivot);
      if (current === null) return;
      if (current - previous > Math.PI) turns--;
      else if (current - previous < -Math.PI) turns++;
      previous = current;
      const relative = current - initial;
      radians = relative + 2 * Math.PI * turns;
      const cos = Math.cos(relative),
        sin = Math.sin(relative);
      for (const [key, member] of members) {
        member.position.copy(member.start);
        if (key !== pivotKey && relative !== 0) {
          const x = member.start.x - pivot.x,
            y = member.start.y - pivot.y;
          member.position.x = pivot.x + x * cos - y * sin;
          member.position.y = pivot.y + x * sin + y * cos;
        }
        member.rotation.z = member.angle + radians;
      }
    },
    finish(commit: boolean) {
      if (finished) return;
      finished = true;
      const displacements = new Map<string, readonly [number, number]>();
      for (const [key, member] of members) {
        displacements.set(key, [
          member.position.x - member.start.x,
          member.position.y - member.start.y,
        ]);
        member.position.copy(member.start);
        member.rotation.z = member.angle;
      }
      if (commit && radians !== 0) group.onRotate(pivotKey, radians, displacements);
    },
  };
}

export function measurementSurfaceCommittedPatternGestureV1(gesture: {
  startPosition: THREE.Vector3;
  startRotation: number;
  binding: {
    basePosition: THREE.Vector3;
    anchor: Pick<THREE.Group, 'position'>;
    content: Pick<THREE.Group, 'rotation'>;
    piece: Pick<MeasurementSurfacePatternPieceV1, 'transform'>;
  };
}): MeasurementSurfacePatternPieceTransformV1 | null {
  const { anchor, basePosition, content, piece } = gesture.binding;
  const rotationRad = content.rotation.z;
  if (anchor.position.equals(gesture.startPosition) && rotationRad === gesture.startRotation)
    return null;
  // World position includes the staging origin. Reuse unchanged local components exactly.
  const previous = piece.transform?.offsetM ?? [0, 0, 0];
  const offsetM: [number, number, number] = [...previous];
  for (const index of [0, 1, 2] as const) {
    const position = anchor.position.getComponent(index);
    if (position !== gesture.startPosition.getComponent(index))
      offsetM[index] = position - basePosition.getComponent(index);
  }
  return Object.freeze({ offsetM: Object.freeze(offsetM), rotationRad });
}

interface MeasurementSurfacePatternPieceSceneGuideBindingV1 {
  readonly line: THREE.Line;
  readonly fromBinding: MeasurementSurfacePatternPieceSceneBindingV1;
  readonly fromLocal: THREE.Vector3;
  readonly toBinding: MeasurementSurfacePatternPieceSceneBindingV1;
  readonly toLocal: THREE.Vector3;
}

interface StageRuntime {
  readonly applyView: (view: MeasurementSurfaceViewPreset) => void;
  readonly resetView: (view: MeasurementSurfaceViewPreset) => void;
  readonly focusPieces: (pieceIds: readonly string[]) => boolean;
  readonly inspectRegion: (target: MeasurementSurfaceInspectionCameraV1 | undefined) => void;
  readonly restoreCamera: (state: MeasurementSurfaceCameraStateV10) => void;
  readonly zoomBy: (factor: number) => void;
  readonly scheduleRender: () => void;
  readonly wire: THREE.Mesh;
  readonly normals: VertexNormalsHelper;
  readonly syncSceneryVisibility: () => void;
  readonly captureWorkbenchImage: MeasurementSurfaceWorkbenchCaptureV1;
  readonly controls: OrbitControls;
  readonly scene: THREE.Scene;
  patternPieceBindings: ReadonlyMap<string, MeasurementSurfacePatternPieceSceneBindingV1>;
  patternPieceGuides: readonly MeasurementSurfacePatternPieceSceneGuideBindingV1[];
  readonly syncPatternPieceOverlay: (key: string) => void;
  readonly syncAcceptedCloth: () => void;
  /** Apply the current accepted cloth without scheduling; true when a render is needed. */
  readonly applyAcceptedCloth: () => boolean;
  readonly updateLivePositions: (positions: Float32Array) => MeasurementSurfaceLivePositionUpdateV1;
  readonly syncMeasurementGuide: (
    guide: MeasurementSurfaceActiveMeasurementGuideV1 | undefined,
  ) => void;
  readonly syncGuideCamera: () => void;
  jointLayer: THREE.Group | null;
  jointMarkers: ReadonlyMap<string, THREE.Mesh>;
  jointGroupsSignature: string;
  measurementGuideLayer: THREE.Group | null;
  measurementGuideBindings: readonly MeasurementSurfaceGuideSceneBindingV1[];
  readonly syncRotationGizmo: (editor: MeasurementSurfaceJointEditorV1 | undefined) => void;
  readonly syncPositionDragTargets: (
    targets: readonly MeasurementSurfacePositionDragTargetV8[],
  ) => void;
  readonly cancelRotationGizmo: () => void;
  readonly cancelPositionDrag: () => void;
}

export interface MeasurementSurfaceCameraStateV10 {
  readonly direction: readonly [number, number, number];
  readonly targetOffsetRadius: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly distanceRadius: number;
  readonly viewPreset: MeasurementSurfaceViewPreset;
}

function finiteTuple3(value: readonly [number, number, number], label: string) {
  if (!value.every(Number.isFinite)) throw new RangeError(`${label} must be finite.`);
  return value;
}

/**
 * Stores an orbit camera relative to the current body bounds so a retained stage can rebuild its
 * posed mesh without snapping the user back to the front view.
 */
export function measurementSurfaceSnapshotCameraV10(options: {
  readonly positionM: readonly [number, number, number];
  readonly targetM: readonly [number, number, number];
  readonly centerM: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly radiusM: number;
  readonly viewPreset: MeasurementSurfaceViewPreset;
}): MeasurementSurfaceCameraStateV10 {
  const position = new THREE.Vector3(...finiteTuple3(options.positionM, 'camera position'));
  const target = new THREE.Vector3(...finiteTuple3(options.targetM, 'camera target'));
  const center = new THREE.Vector3(...finiteTuple3(options.centerM, 'body center'));
  const up = new THREE.Vector3(...finiteTuple3(options.up, 'camera up'));
  if (!Number.isFinite(options.radiusM) || options.radiusM <= 0) {
    throw new RangeError('Body radius must be positive and finite.');
  }
  const offset = position.sub(target);
  const distance = offset.length();
  if (!Number.isFinite(distance) || distance <= 0 || up.lengthSq() === 0) {
    throw new RangeError('Camera direction, distance, and up vector must be non-degenerate.');
  }
  const targetOffset = target.sub(center).divideScalar(options.radiusM);
  const direction = offset.normalize();
  return Object.freeze({
    direction: Object.freeze(direction.toArray() as [number, number, number]),
    targetOffsetRadius: Object.freeze(targetOffset.toArray() as [number, number, number]),
    up: Object.freeze(up.normalize().toArray() as [number, number, number]),
    distanceRadius: distance / options.radiusM,
    viewPreset: options.viewPreset,
  });
}

export function measurementSurfaceRestoreCameraV10(options: {
  readonly state: MeasurementSurfaceCameraStateV10;
  readonly centerM: readonly [number, number, number];
  readonly radiusM: number;
}): Readonly<{
  positionM: readonly [number, number, number];
  targetM: readonly [number, number, number];
  up: readonly [number, number, number];
}> {
  const { state } = options;
  const center = new THREE.Vector3(...finiteTuple3(options.centerM, 'body center'));
  const direction = new THREE.Vector3(...finiteTuple3(state.direction, 'camera direction'));
  const targetOffset = new THREE.Vector3(
    ...finiteTuple3(state.targetOffsetRadius, 'camera target offset'),
  );
  const up = new THREE.Vector3(...finiteTuple3(state.up, 'camera up'));
  if (
    !Number.isFinite(options.radiusM) ||
    options.radiusM <= 0 ||
    !Number.isFinite(state.distanceRadius) ||
    state.distanceRadius <= 0 ||
    direction.lengthSq() === 0 ||
    up.lengthSq() === 0
  ) {
    throw new RangeError('Saved camera state must be positive, finite, and non-degenerate.');
  }
  const target = center.add(targetOffset.multiplyScalar(options.radiusM));
  const position = target
    .clone()
    .add(direction.normalize().multiplyScalar(state.distanceRadius * options.radiusM));
  return Object.freeze({
    positionM: Object.freeze(position.toArray() as [number, number, number]),
    targetM: Object.freeze(target.toArray() as [number, number, number]),
    up: Object.freeze(up.normalize().toArray() as [number, number, number]),
  });
}

export interface MeasurementSurfaceJointEditorGroupV1 {
  readonly id: string;
  readonly label: string;
  readonly headM: readonly [number, number, number];
  readonly tailM: readonly [number, number, number];
}

export interface MeasurementSurfaceJointEditorV1 {
  readonly mode: 'camera' | 'edit-pose';
  readonly groups: readonly MeasurementSurfaceJointEditorGroupV1[];
  readonly selectedGroupId: string;
  readonly selectedChannel: string;
  readonly overlayStatus: 'ready' | 'unavailable';
  /** Deterministic acceptance signal for applied versus synchronous last-valid live markers. */
  readonly liveOverlayStatus?: 'updated' | 'applied' | 'off';
  readonly liveOverlaySignature?: string;
  readonly onSelectGroup: (groupId: string) => void;
  readonly rotationGizmo?: MeasurementSurfaceRotationGizmoV6;
  readonly positionDragTargets?: readonly MeasurementSurfacePositionDragTargetV8[];
}

export function measurementSurfaceLiveJointOverlayDatasetV10(
  editor: MeasurementSurfaceJointEditorV1 | undefined,
): Readonly<{ status: 'updated' | 'applied' | 'off'; signature: string }> {
  return Object.freeze({
    status: editor?.liveOverlayStatus ?? 'off',
    signature: editor?.liveOverlaySignature ?? '',
  });
}

export interface MeasurementSurfacePositionDragTargetV8 {
  /** Stable body/overlay binding. Changing it cancels an active gesture. */
  readonly revision: string;
  readonly groupId: string;
  readonly pivotM: readonly [number, number, number];
  readonly onStart: (targetM: readonly [number, number, number]) => void;
  readonly onMove: (targetM: readonly [number, number, number]) => void;
  readonly onFinish: (outcome: 'commit' | 'cancel') => void;
}

export interface MeasurementSurfaceRotationGizmoV6 {
  /** Stable body/selection binding. Changing it cancels an active gesture. */
  readonly revision: string;
  readonly pivotM: readonly [number, number, number];
  /** Right-handed local-to-world rotation frame, flattened in row-major order. */
  readonly localToWorld: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  readonly axis: 'x' | 'y' | 'z';
  readonly onStart: (angleDegrees: number) => void;
  readonly onMove: (angleDegrees: number) => void;
  readonly onFinish: (outcome: 'commit' | 'cancel') => void;
}

interface TransformControlsPointerV6 {
  readonly x: number;
  readonly y: number;
  readonly button: number;
}

interface TransformControlsPointerAdapterV6 {
  readonly hover: (pointer: TransformControlsPointerV6) => void;
  readonly down: (pointer: TransformControlsPointerV6) => void;
  readonly move: (pointer: TransformControlsPointerV6) => void;
  readonly up: (pointer: TransformControlsPointerV6) => void;
  readonly rotationAngle: () => number;
  readonly activeAxis: () => string | null;
}

interface TransformControlsRuntimeShapeV6 {
  pointerHover?: (pointer: TransformControlsPointerV6) => void;
  pointerDown?: (pointer: TransformControlsPointerV6) => void;
  pointerMove?: (pointer: TransformControlsPointerV6) => void;
  pointerUp?: (pointer: TransformControlsPointerV6) => void;
  rotationAngle?: number;
  axis?: string | null;
}

interface TransformControlsPickerRuntimeV9 {
  readonly _gizmo?: Readonly<{
    picker?: Readonly<Record<string, THREE.Object3D>>;
  }>;
}

interface ExclusiveRendererLease {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
}

const exclusiveRendererLeases = new Map<string, ExclusiveRendererLease>();

export interface MeasurementSurfaceRendererSizeStateV1 {
  width: number;
  height: number;
  pixelRatio: number;
}

export const MEASUREMENT_SURFACE_MAX_DRAWING_BUFFER_PIXELS_V1 = 225_000;
export const MEASUREMENT_SURFACE_CAPTURE_MAX_DRAWING_BUFFER_PIXELS_V1 = 1_600_000;
export const MEASUREMENT_SURFACE_JOINT_MARKER_HIT_DIAMETER_CSS_PX_V1 = 56;
export const MEASUREMENT_SURFACE_JOINT_MARKER_COARSE_HIT_DIAMETER_CSS_PX_V9 = 64;

export function measurementSurfaceJointMarkerHitDiameterV9(coarsePointer: boolean): number {
  return coarsePointer
    ? MEASUREMENT_SURFACE_JOINT_MARKER_COARSE_HIT_DIAMETER_CSS_PX_V9
    : MEASUREMENT_SURFACE_JOINT_MARKER_HIT_DIAMETER_CSS_PX_V1;
}

export type MeasurementSurfaceSelectedJointVisibilityV10 = 'none' | 'visible' | 'occluded';

export function measurementSurfaceSelectedJointOcclusionSamplesV10(
  groups: readonly MeasurementSurfaceJointEditorGroupV1[],
  selectedGroupId: string,
): readonly (readonly [number, number, number])[] {
  const selected = groups.find(({ id }) => id === selectedGroupId);
  if (!selected) return Object.freeze([]);
  const parentId = selectedGroupId.endsWith('-wrist')
    ? selectedGroupId.replace(/-wrist$/u, '-elbow')
    : selectedGroupId.endsWith('-elbow')
      ? selectedGroupId.replace(/-elbow$/u, '-shoulder-group')
      : selectedGroupId.endsWith('-ankle')
        ? selectedGroupId.replace(/-ankle$/u, '-knee')
        : selectedGroupId.endsWith('-knee')
          ? selectedGroupId.replace(/-knee$/u, '-hip-group')
          : null;
  const parent = parentId ? groups.find(({ id }) => id === parentId) : null;
  if (!parent) return Object.freeze([selected.headM, selected.tailM]);
  const start = new THREE.Vector3(...parent.headM);
  const end = new THREE.Vector3(...selected.headM);
  return Object.freeze([
    Object.freeze(start.clone().lerp(end, 0.25).toArray() as [number, number, number]),
    Object.freeze(start.clone().lerp(end, 0.5).toArray() as [number, number, number]),
    Object.freeze(start.clone().lerp(end, 0.75).toArray() as [number, number, number]),
    selected.headM,
    selected.tailM,
  ]);
}

/** Distal joint centers sit slightly under their own skin; only a materially earlier surface hides them. */
export function measurementSurfaceSelectedJointVisibilityV10(options: {
  readonly groupId: string | null;
  readonly markerDistanceM: number;
  readonly nearestSurfaceDistanceM: number | null;
  readonly bodyRadiusM: number;
}): MeasurementSurfaceSelectedJointVisibilityV10 {
  if (!options.groupId) return 'none';
  if (!/(?:elbow|wrist|knee|ankle)$/u.test(options.groupId)) return 'visible';
  if (
    !Number.isFinite(options.markerDistanceM) ||
    options.markerDistanceM <= 0 ||
    !Number.isFinite(options.bodyRadiusM) ||
    options.bodyRadiusM <= 0 ||
    options.nearestSurfaceDistanceM === null ||
    !Number.isFinite(options.nearestSurfaceDistanceM)
  ) {
    return 'visible';
  }
  // The ray first meets the selected limb's own skinned surface. A generous product tolerance
  // keeps that local shell visible while a torso between the camera and limb remains occluded.
  const ownSkinToleranceM = Math.max(0.1, options.bodyRadiusM * 0.09);
  return options.markerDistanceM - options.nearestSurfaceDistanceM > ownSkinToleranceM
    ? 'occluded'
    : 'visible';
}

export function measurementSurfaceJointEditorEffectiveEditModeV1(
  editor: MeasurementSurfaceJointEditorV1 | undefined,
): boolean {
  return editor?.mode === 'edit-pose' && editor.overlayStatus === 'ready';
}

export function measurementSurfaceOrbitControlsEnabledV2(options: {
  readonly interactive: boolean;
  readonly editor: MeasurementSurfaceJointEditorV1 | undefined;
  readonly unifiedJointInteraction: boolean;
}): boolean {
  return (
    options.interactive &&
    (options.unifiedJointInteraction ||
      !measurementSurfaceJointEditorEffectiveEditModeV1(options.editor))
  );
}

/** Keep camera gestures separate from events owned by the stage and other pointers. */
export function bindMeasurementSurfaceOrbitPointersV1(
  canvas: HTMLCanvasElement,
  isOrbitEnabled: () => boolean,
): () => void {
  const active = new Map<number, string>();
  const down = (event: PointerEvent) => {
    if (!isOrbitEnabled()) return;
    const overlapsMouseGesture =
      active.size > 0 &&
      (event.pointerType !== 'touch' || [...active.values()].some((type) => type !== 'touch'));
    if (active.has(event.pointerId) || overlapsMouseGesture) {
      event.stopImmediatePropagation();
      return;
    }
    active.set(event.pointerId, event.pointerType);
  };
  const end = (event: PointerEvent) => {
    // Pinned OrbitControls assumes any surviving pointer is a tracked touch after an end.
    if (!active.delete(event.pointerId)) event.stopImmediatePropagation();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointerup', end);
    canvas.removeEventListener('pointercancel', end);
    active.clear();
  };
}

export function measurementSurfaceJointGroupsSignatureV1(
  groups: readonly MeasurementSurfaceJointEditorGroupV1[],
): string {
  return JSON.stringify(groups.map(({ id, headM, tailM }) => [id, ...headM, ...tailM]));
}

export function measurementSurfaceJointGroupsTopologyMatchesV10(
  currentGroupIds: Iterable<string>,
  groups: readonly MeasurementSurfaceJointEditorGroupV1[],
): boolean {
  const current = new Set(currentGroupIds);
  return current.size === groups.length && groups.every(({ id }) => current.has(id));
}

export function measurementSurfaceRotationGizmoSignatureV6(
  gizmo: MeasurementSurfaceRotationGizmoV6 | undefined,
): string {
  return gizmo
    ? JSON.stringify([gizmo.revision, gizmo.axis, ...gizmo.pivotM, ...gizmo.localToWorld])
    : '';
}

export function measurementSurfaceRotationGizmoMatrixV6(
  frame: MeasurementSurfaceRotationGizmoV6['localToWorld'],
): THREE.Matrix4 {
  if (!frame.every(Number.isFinite)) throw new RangeError('Rotation gizmo frame must be finite.');
  return new THREE.Matrix4().set(
    frame[0],
    frame[1],
    frame[2],
    0,
    frame[3],
    frame[4],
    frame[5],
    0,
    frame[6],
    frame[7],
    frame[8],
    0,
    0,
    0,
    0,
    1,
  );
}

/**
 * `three@0.161` exposes these pointer methods in runtime JavaScript but omits them from its type
 * declaration. The narrow checked adapter fails soft if that pinned API ever disappears.
 */
export function measurementSurfaceTransformControlsPointerAdapterV6(
  controls: TransformControlsRuntimeShapeV6,
): TransformControlsPointerAdapterV6 | null {
  if (
    typeof controls.pointerHover !== 'function' ||
    typeof controls.pointerDown !== 'function' ||
    typeof controls.pointerMove !== 'function' ||
    typeof controls.pointerUp !== 'function'
  ) {
    return null;
  }
  const adapter: TransformControlsPointerAdapterV6 = {
    hover: (pointer: TransformControlsPointerV6) => controls.pointerHover?.(pointer),
    down: (pointer: TransformControlsPointerV6) => controls.pointerDown?.(pointer),
    move: (pointer: TransformControlsPointerV6) => controls.pointerMove?.(pointer),
    up: (pointer: TransformControlsPointerV6) => controls.pointerUp?.(pointer),
    rotationAngle: () =>
      typeof controls.rotationAngle === 'number' && Number.isFinite(controls.rotationAngle)
        ? controls.rotationAngle
        : 0,
    activeAxis: () => (typeof controls.axis === 'string' ? controls.axis : null),
  };
  return Object.freeze(adapter);
}

/** Widens only TransformControls' invisible rotate picker; the visible local-axis ring stays thin. */
export function measurementSurfaceExpandRotationPickerV9(
  controls: TransformControlsPickerRuntimeV9,
  minimumTubeRadius = 0.18,
): number {
  if (!Number.isFinite(minimumTubeRadius) || minimumTubeRadius <= 0) {
    throw new RangeError('Rotation picker tube radius must be positive and finite.');
  }
  const picker = controls._gizmo?.picker?.rotate;
  if (!picker) return 0;
  let replacements = 0;
  picker.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !(object.geometry instanceof THREE.TorusGeometry)) {
      return;
    }
    const current = object.geometry;
    const { radius, tube, radialSegments, tubularSegments, arc } = current.parameters;
    if (tube >= minimumTubeRadius) return;
    object.geometry = new THREE.TorusGeometry(
      radius,
      minimumTubeRadius,
      radialSegments,
      tubularSegments,
      arc,
    );
    current.dispose();
    replacements += 1;
  });
  return replacements;
}

/** Equal-distance projections resolve to the first group in the canonical overlay order. */
export function measurementSurfaceNearestJointMarkerV1(options: {
  readonly pointerX: number;
  readonly pointerY: number;
  readonly markers: readonly Readonly<{ id: string; screenX: number; screenY: number }>[];
  readonly hitDiameterCssPx?: number;
}): string | null {
  const hitDiameter =
    options.hitDiameterCssPx ?? MEASUREMENT_SURFACE_JOINT_MARKER_HIT_DIAMETER_CSS_PX_V1;
  if (!Number.isFinite(hitDiameter) || hitDiameter <= 0) {
    throw new RangeError('Joint marker hit diameter must be positive and finite.');
  }
  const hitRadius = hitDiameter / 2;
  let closest: { id: string; distance: number } | null = null;
  for (const marker of options.markers) {
    const distance = Math.hypot(
      options.pointerX - marker.screenX,
      options.pointerY - marker.screenY,
    );
    if (distance <= hitRadius && (closest === null || distance < closest.distance)) {
      closest = { id: marker.id, distance };
    }
  }
  return closest?.id ?? null;
}

export type MeasurementSurfaceJointPointerOwnerV9 =
  | 'position-drag'
  | 'marker-selection'
  | 'rotation-gizmo'
  | 'camera';

/**
 * A selected joint's rotation ring can overlap a different joint's enlarged position target when
 * limbs are close to the body. Keep the ring available in empty space and over its own marker,
 * but never let that unrelated ring erase another joint's full 56/64 px target.
 */
export function measurementSurfaceRotationGizmoOwnsPointerV10(options: {
  readonly rotationGizmoHit: boolean;
  readonly projectedMarkerId: string | null;
  readonly selectedGroupId: string;
}): boolean {
  return (
    options.rotationGizmoHit &&
    (options.projectedMarkerId === null || options.projectedMarkerId === options.selectedGroupId)
  );
}

/** An actual ring-axis hit wins; otherwise the enlarged marker keeps selection/drag priority. */
export function measurementSurfaceJointPointerOwnerV9(options: {
  readonly button: number;
  readonly selectedMarkerId: string | null;
  readonly markerHasPositionTarget: boolean;
  readonly rotationGizmoAvailable: boolean;
  readonly rotationGizmoHit?: boolean;
}): MeasurementSurfaceJointPointerOwnerV9 {
  if (options.button === 0 && options.rotationGizmoAvailable && options.rotationGizmoHit === true) {
    return 'rotation-gizmo';
  }
  if (options.selectedMarkerId !== null) {
    return options.button === 0 && options.markerHasPositionTarget
      ? 'position-drag'
      : 'marker-selection';
  }
  return options.button === 0 && options.rotationGizmoAvailable ? 'rotation-gizmo' : 'camera';
}

/** @internal Bounds raster cost while CSS keeps the inspection surface at its full layout size. */
export function measurementSurfaceDrawingBufferPixelRatioV1(
  width: number,
  height: number,
  devicePixelRatio: number,
  maximumPixels = MEASUREMENT_SURFACE_MAX_DRAWING_BUFFER_PIXELS_V1,
): number {
  const boundedDevicePixelRatio = Math.min(Math.max(devicePixelRatio, 0.25), 2);
  const pixelBudgetRatio = Math.sqrt(maximumPixels / Math.max(width * height, 1));
  return Math.min(boundedDevicePixelRatio, pixelBudgetRatio);
}

/** @internal Camera changes must not reallocate an unchanged WebGL drawing buffer. */
export function resizeMeasurementSurfaceRendererIfNeededV1(
  renderer: Pick<THREE.WebGLRenderer, 'setPixelRatio' | 'setSize'>,
  state: MeasurementSurfaceRendererSizeStateV1,
  width: number,
  height: number,
  pixelRatio: number,
): boolean {
  if (state.width === width && state.height === height && state.pixelRatio === pixelRatio)
    return false;
  if (state.pixelRatio !== pixelRatio) renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  state.width = width;
  state.height = height;
  state.pixelRatio = pixelRatio;
  return true;
}

export const MEASUREMENT_SURFACE_WARMUP_RENDER_COUNT_V1 = 5;

const GUIDE_CAMERA_TURN_MS_V1 = 400;

export const MEASUREMENT_SURFACE_STAGE_DEFAULT_CLASS_NAME_V1 =
  'relative h-[68vh] min-h-96 w-full overflow-hidden bg-pageBg';

export function measurementSurfaceStageClassNameV1(className?: string): string {
  return cn(MEASUREMENT_SURFACE_STAGE_DEFAULT_CLASS_NAME_V1, className);
}

/** @internal Pre-presents both wire states, then restores the requested visible state. */
export function nextMeasurementSurfaceWarmupWireVisibilityV1(
  completedRenderCount: number,
  requestedVisibility: boolean,
): boolean | null {
  if (completedRenderCount >= MEASUREMENT_SURFACE_WARMUP_RENDER_COUNT_V1) return null;
  if (completedRenderCount === 1) return !requestedVisibility;
  return requestedVisibility;
}

/** @internal Primes every fixed camera direction before publishing the requested final view. */
export function nextMeasurementSurfaceWarmupViewV1(
  completedRenderCount: number,
  requestedView: MeasurementSurfaceViewPreset,
): MeasurementSurfaceViewPreset | null {
  if (completedRenderCount === 2) return 'side';
  if (completedRenderCount === 3) return 'back';
  if (completedRenderCount === 4) return requestedView;
  return null;
}

function cssColor(name: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) throw new Error(`Required design color token ${name} is missing.`);
  return value;
}

/** Vertex normals of the displayed body; guide lines bound to its vertices stand off along them. */
function displayedNormals(geometry: THREE.BufferGeometry): Float32Array | null {
  const normals = geometry.getAttribute('normal');
  return normals instanceof THREE.BufferAttribute && normals.array instanceof Float32Array
    ? normals.array
    : null;
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) material.forEach((item) => item.dispose());
  else material.dispose();
}

function createLandmarks(frame: MeasurementBodyFrameV2): THREE.Points {
  const positions = new Float32Array(frame.landmarks.length * 3);
  frame.landmarks.forEach(({ positionM }, index) => positions.set(positionM, index * 3));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: cssColor('--color-textColor'),
    depthTest: false,
    size: 0.018,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = 3;
  return points;
}

function createSectionPlanes(frame: MeasurementBodyFrameV2, box: THREE.Box3): THREE.Group {
  const size = box.getSize(new THREE.Vector3());
  const width = Math.max(size.x * 1.15, 0.5);
  const depth = Math.max(size.z * 1.5, 0.45);
  const group = new THREE.Group();
  for (const stationId of ['chest', 'waist', 'hip'] as const) {
    const station = frame.torsoStations.find(({ id }) => id === stationId);
    if (!station) throw new Error(`Measurement body frame is missing ${stationId} station.`);
    const planeGeometry = new THREE.PlaneGeometry(width, depth);
    const planeMaterial = new THREE.MeshBasicMaterial({
      color: cssColor('--color-borderColor'),
      depthWrite: false,
      opacity: 0.16,
      side: THREE.DoubleSide,
      transparent: true,
    });
    const plane = new THREE.Mesh(planeGeometry, planeMaterial);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = station.yM;
    plane.renderOrder = 1;
    plane.userData.surfaceSectionPlane = true;

    const edgeGeometry = new THREE.EdgesGeometry(planeGeometry);
    const edgeMaterial = new THREE.LineBasicMaterial({
      color: cssColor('--color-labelColor'),
      transparent: true,
      opacity: 0.72,
    });
    const edge = new THREE.LineSegments(edgeGeometry, edgeMaterial);
    edge.rotation.copy(plane.rotation);
    edge.position.copy(plane.position);
    edge.renderOrder = 2;
    edge.userData.surfaceSectionPlaneEdge = true;
    group.add(plane, edge);
  }
  return group;
}

function disposeSectionPlanes(group: THREE.Group | null): void {
  group?.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
      object.geometry.dispose();
      disposeMaterial(object.material);
    }
  });
}

export function measurementSurfaceMeasurementGuideDatasetV1(
  guide: MeasurementSurfaceActiveMeasurementGuideV1 | undefined,
): Readonly<{
  activeMeasurement: string;
  status: 'off' | MeasurementSurfaceActiveMeasurementGuideV1['status'];
  pathCount: number;
  visualGuideOnly: boolean;
}> {
  return Object.freeze({
    activeMeasurement: guide?.measurementName ?? '',
    status: guide?.status ?? 'off',
    pathCount: guide?.status === 'visible' || guide?.status === 'limited' ? guide.paths.length : 0,
    visualGuideOnly: guide?.claims.visualGuideOnly ?? false,
  });
}

function createJointEditorLayer(groups: readonly MeasurementSurfaceJointEditorGroupV1[]): {
  readonly layer: THREE.Group;
  readonly markers: ReadonlyMap<string, THREE.Mesh>;
} {
  const layer = new THREE.Group();
  layer.name = 'measurement-surface-joint-editor';
  const markers = new Map<string, THREE.Mesh>();
  const skeletonPositions = new Float32Array(groups.length * 6);
  groups.forEach((group, index) => {
    skeletonPositions.set(group.headM, index * 6);
    skeletonPositions.set(group.tailM, index * 6 + 3);
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 12, 8),
      new THREE.MeshBasicMaterial({
        color: cssColor('--color-labelColor'),
        depthTest: false,
      }),
    );
    marker.position.set(...group.headM);
    marker.renderOrder = 5;
    marker.userData.jointGroupId = group.id;
    layer.add(marker);
    markers.set(group.id, marker);
  });
  const skeletonGeometry = new THREE.BufferGeometry();
  skeletonGeometry.setAttribute('position', new THREE.BufferAttribute(skeletonPositions, 3));
  const skeletonMaterial = new THREE.LineBasicMaterial({
    color: cssColor('--color-labelColor'),
    depthTest: false,
    opacity: 0.72,
    transparent: true,
  });
  const skeleton = new THREE.LineSegments(skeletonGeometry, skeletonMaterial);
  skeleton.renderOrder = 4;
  skeleton.userData.jointSkeleton = true;
  layer.add(skeleton);
  layer.visible = false;
  return { layer, markers };
}

function updateJointEditorLayer(
  layer: THREE.Group | null,
  markers: ReadonlyMap<string, THREE.Mesh>,
  groups: readonly MeasurementSurfaceJointEditorGroupV1[],
): boolean {
  if (!layer || !measurementSurfaceJointGroupsTopologyMatchesV10(markers.keys(), groups)) {
    return false;
  }
  const skeleton = layer.children.find(
    (object): object is THREE.LineSegments =>
      object instanceof THREE.LineSegments && object.userData.jointSkeleton === true,
  );
  if (!skeleton) return false;
  const positions = skeleton.geometry.getAttribute('position');
  if (!(positions instanceof THREE.BufferAttribute) || positions.count !== groups.length * 2) {
    return false;
  }
  groups.forEach((group, index) => {
    markers.get(group.id)?.position.set(...group.headM);
    positions.setXYZ(index * 2, ...group.headM);
    positions.setXYZ(index * 2 + 1, ...group.tailM);
  });
  positions.needsUpdate = true;
  skeleton.geometry.computeBoundingSphere();
  return true;
}

function disposeJointEditorLayer(layer: THREE.Group | null): void {
  layer?.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
      object.geometry.dispose();
      disposeMaterial(object.material);
    }
  });
}

export function measurementSurfacePatternPieceLaneOffsetV1(options: {
  readonly lane: MeasurementSurfacePatternPieceV1['lane'];
  readonly laneIndex: number;
  readonly bodyRadiusM: number;
}): readonly [number, number, number] {
  const row = Math.max(0, Math.floor(options.laneIndex));
  const radius = options.bodyRadiusM;
  const alternating = row % 2 === 0 ? -1 : 1;
  const tier = Math.floor(row / 2);
  if (options.lane === 'left') {
    return Object.freeze([-radius * (1.03 + tier * 0.42), alternating * radius * 0.38, 0]);
  }
  if (options.lane === 'right') {
    return Object.freeze([radius * (1.03 + tier * 0.42), alternating * radius * 0.38, 0]);
  }
  if (options.lane === 'front') {
    return Object.freeze([
      alternating * radius * 0.42,
      radius * (1.02 + tier * 0.42),
      radius * 0.2,
    ]);
  }
  return Object.freeze([
    alternating * radius * 0.42,
    -radius * (1.02 + tier * 0.42),
    -radius * 0.2,
  ]);
}

export function measurementSurfacePhysicalPieceBasisV1(
  placement: MeasurementSurfacePhysicalPiecePlacementV1,
) {
  const [a, b, c, d, e, f, g, h, i] = placement.rotationRowMajor;
  const rotation = new THREE.Matrix4().set(a, b, c, 0, d, e, f, 0, g, h, i, 0, 0, 0, 0, 1);
  const [x, y, z] = placement.sourceOriginM;
  return {
    position: new THREE.Vector3(...placement.translationM),
    orientation: new THREE.Quaternion().setFromRotationMatrix(rotation),
    localPoint(pointMm: Readonly<{ x: number; y: number }>, liftM = 0) {
      return new THREE.Vector3(pointMm.x * 0.001 - x, pointMm.y * 0.001 - y, liftM - z);
    },
  };
}

export function measurementSurfacePhysicalRotationDegreesV1(
  axis: MeasurementSurfacePhysicalPlacementAxisV1,
  deltaX: number,
  deltaY: number,
) {
  const degrees = ((axis === 'X' ? -deltaY : deltaX) * 0.5) % 360;
  return Number.isFinite(degrees) ? degrees : 0;
}

const physicalRotationAxisV1 = {
  X: new THREE.Vector3(1, 0, 0),
  Y: new THREE.Vector3(0, 1, 0),
  Z: new THREE.Vector3(0, 0, 1),
};

export function rotateMeasurementSurfacePhysicalPieceV1(
  start: THREE.Quaternion,
  axis: MeasurementSurfacePhysicalPlacementAxisV1,
  degrees: number,
  orientation: THREE.Quaternion,
) {
  orientation
    .setFromAxisAngle(physicalRotationAxisV1[axis], THREE.MathUtils.degToRad(degrees))
    .multiply(start);
}

/** Physical picks require triangle hits, never interpolated lighting normals. */
export function measurementSurfacePositionOnlyPickMeshV1(
  rendered: THREE.Mesh,
  cached?: THREE.Mesh,
): THREE.Mesh {
  const pick = cached ?? new THREE.Mesh(new THREE.BufferGeometry(), rendered.material);
  const { geometry } = rendered;
  pick.geometry.setAttribute('position', geometry.getAttribute('position'));
  pick.geometry.setIndex(geometry.index);
  pick.geometry.groups = geometry.groups;
  pick.geometry.setDrawRange(geometry.drawRange.start, geometry.drawRange.count);
  pick.geometry.boundingBox = geometry.boundingBox;
  pick.geometry.boundingSphere = geometry.boundingSphere;
  pick.material = rendered.material;
  pick.userData = rendered.userData;
  pick.matrixWorld.copy(rendered.matrixWorld);
  return pick;
}

function patternPieceLine(
  points: readonly THREE.Vector3[],
  color: THREE.ColorRepresentation,
  opacity = 1,
): THREE.Line {
  const geometry = new THREE.BufferGeometry().setFromPoints([...points]);
  const material = new THREE.LineBasicMaterial({
    color,
    depthTest: true,
    depthWrite: false,
    opacity,
    transparent: opacity < 1,
  });
  const line = new THREE.Line(geometry, material);
  line.renderOrder = 6;
  return line;
}

function disposePatternPieceLayerV1(layer: THREE.Group | null): void {
  layer?.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
      object.geometry.dispose();
      disposeMaterial(object.material);
    }
    if (object instanceof THREE.Sprite) disposeMeasurementSurfaceSeamOrdinalBadgeV1(object);
  });
}

function createPatternPieceLayerV1(
  overlay: MeasurementSurfacePatternPieceOverlayV1 | undefined,
  bodyCenter: THREE.Vector3,
  bodyRadiusM: number,
): Readonly<{
  layer: THREE.Group | null;
  bindings: ReadonlyMap<string, MeasurementSurfacePatternPieceSceneBindingV1>;
  guides: readonly MeasurementSurfacePatternPieceSceneGuideBindingV1[];
}> {
  if (!overlay?.visibility.pieces || overlay.pieces.length === 0) {
    return Object.freeze({ layer: null, bindings: new Map(), guides: Object.freeze([]) });
  }
  const allPoints = overlay.pieces.flatMap((piece) =>
    piece.contours.flatMap((contour) => contour.vertices.map(({ pointMm }) => pointMm)),
  );
  if (allPoints.length < 3)
    return Object.freeze({ layer: null, bindings: new Map(), guides: Object.freeze([]) });
  const minX = Math.min(...allPoints.map(({ x }) => x));
  const maxX = Math.max(...allPoints.map(({ x }) => x));
  const minY = Math.min(...allPoints.map(({ y }) => y));
  const maxY = Math.max(...allPoints.map(({ y }) => y));
  const largestDimensionMm = Math.max(maxX - minX, maxY - minY);
  if (!Number.isFinite(largestDimensionMm) || largestDimensionMm <= 0) {
    return Object.freeze({ layer: null, bindings: new Map(), guides: Object.freeze([]) });
  }
  const scaleMPerMm = 0.001;
  const layer = new THREE.Group();
  layer.name = 'measurement-surface-pattern-pieces-v1';
  const bindings = new Map<string, MeasurementSurfacePatternPieceSceneBindingV1>();
  const addOrdinalBadge = createMeasurementSurfaceSeamOrdinalBadgeBuilderV1();

  const groupKeys = new Set(
    overlay.tool === 'rotate'
      ? overlay.rotationGroup?.pieceKeys
      : overlay.translationGroup?.pieceKeys,
  );
  for (const piece of overlay.pieces) {
    const highlighted = piece.selected || groupKeys.has(piece.pieceKey);
    const piecePoints = piece.contours.flatMap((contour) =>
      contour.vertices.map(({ pointMm }) => pointMm),
    );
    if (piecePoints.length < 3) continue;
    const pieceCenterX =
      (Math.min(...piecePoints.map(({ x }) => x)) + Math.max(...piecePoints.map(({ x }) => x))) / 2;
    const pieceCenterY =
      (Math.min(...piecePoints.map(({ y }) => y)) + Math.max(...piecePoints.map(({ y }) => y))) / 2;
    const physical = piece.physicalPlacement
      ? measurementSurfacePhysicalPieceBasisV1(piece.physicalPlacement)
      : undefined;
    const localPoint =
      physical?.localPoint ??
      ((pointMm: Readonly<{ x: number; y: number }>, z = 0) =>
        new THREE.Vector3(
          (pointMm.x - pieceCenterX) * scaleMPerMm,
          -(pointMm.y - pieceCenterY) * scaleMPerMm,
          z,
        ));
    const anchor = new THREE.Group();
    anchor.name = `pattern-piece:${piece.pieceKey}`;
    const offset = measurementSurfacePatternPieceLaneOffsetV1({
      lane: piece.lane,
      laneIndex: piece.laneIndex,
      bodyRadiusM,
    });
    const basePosition = physical?.position ?? bodyCenter.clone().add(new THREE.Vector3(...offset));
    anchor.position.copy(basePosition);
    if (!physical && piece.transform)
      anchor.position.add(new THREE.Vector3(...piece.transform.offsetM));
    const content = new THREE.Group();
    if (physical) content.quaternion.copy(physical.orientation);
    else content.rotation.z = piece.transform?.rotationRad ?? 0;
    anchor.add(content);
    layer.add(anchor);

    const meshes: THREE.Mesh[] = [];
    const vertexLocalPositions = new Map<string, THREE.Vector3>();
    piece.contours.forEach((contour) =>
      contour.vertices.forEach(({ vertexId, pointMm }) =>
        vertexLocalPositions.set(
          `${contour.contourId}\u0000${vertexId}`,
          localPoint(pointMm, 0.02),
        ),
      ),
    );
    const displayContours = piece.displayContours ?? piece.contours;
    const outerContours = displayContours.filter(({ role }) => role !== 'hole');
    const holeContours = displayContours.filter(({ role }) => role === 'hole');
    const placed = physical && outerContours.length === 1 ? piece.placedMesh : undefined;
    const displayedPoint = (i: number) => {
      const [x, y, z] = placed!.placed[i]!;
      return localPoint({ x: x * 1000, y: y * 1000 }, z);
    };
    const trace = (path: THREE.Path, contour: MeasurementSurfacePatternPieceContourV1) => {
      contour.vertices.forEach(({ pointMm }, index) => {
        const { x, y } = localPoint(pointMm);
        if (index) path.lineTo(x, y);
        else path.moveTo(x, y);
      });
      path.closePath();
    };
    outerContours.forEach((outer, outerIndex) => {
      const first = outer.vertices[0]?.pointMm;
      if (!first) return;
      const shape = new THREE.Shape();
      trace(shape, outer);
      if (outerIndex === 0) {
        holeContours.forEach((hole) => {
          if (!hole.vertices.length) return;
          const path = new THREE.Path();
          trace(path, hole);
          shape.holes.push(path);
        });
      }
      const geometry = placed ? new THREE.BufferGeometry() : new THREE.ShapeGeometry(shape);
      if (placed) {
        const chart = placed.flat.flatMap(([x, y]) => localPoint({ x, y }).toArray());
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(chart, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(placed.flat.flat(), 2));
        geometry.setIndex([...placed.indices]);
      }
      const sourceOriginZ = piece.physicalPlacement?.sourceOriginM[2];
      if (sourceOriginZ) geometry.translate(0, 0, -sourceOriginZ);
      const material = new THREE.MeshLambertMaterial({
        color: piece.swatchCss ?? cssColor('--color-bgColor'),
        emissive: highlighted ? cssColor('--color-highlightColor') : 0x000000,
        emissiveIntensity: highlighted ? 0.2 : 0,
        opacity: highlighted ? 0.96 : 0.76,
        side: THREE.DoubleSide,
        transparent: true,
      });
      const { artwork, physicalPlacement } = piece;
      if (artwork && physicalPlacement) {
        const { minX, minY, maxX, maxY } = artwork.boundsMm;
        const widthMm = maxX - minX;
        const heightMm = maxY - minY;
        if (widthMm > 0 && heightMm > 0 && Number.isFinite(widthMm + heightMm)) {
          const [originX, originY] = physicalPlacement.sourceOriginM;
          const positions = geometry.getAttribute('position');
          const uv = geometry.getAttribute('uv');
          for (let i = 0; i < positions.count; i++) {
            uv.setXY(
              i,
              ((positions.getX(i) + originX) * 1000 - minX) / widthMm,
              ((positions.getY(i) + originY) * 1000 - minY) / heightMm,
            );
          }
          setMeasurementSurfaceArtworkMapV1(material, artwork.texture);
        }
      }
      if (placed) {
        const xyz = placed.placed.flatMap((_, i) => displayedPoint(i).toArray());
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
        geometry.computeVertexNormals();
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `pattern-piece-mesh:${piece.pieceKey}:${outer.contourId}`;
      mesh.renderOrder = 4;
      mesh.userData.patternPieceKey = piece.pieceKey;
      mesh.userData.patternPieceId = piece.pieceId;
      mesh.userData.patternPieceScopeKey = piece.scopeKey;
      mesh.userData.patternPieceContourId = outer.contourId;
      content.add(mesh);
      meshes.push(mesh);
    });

    if (overlay.visibility.edges) {
      displayContours.forEach((contour, index) => {
        const points =
          placed?.boundary[index]?.map(displayedPoint) ??
          contour.vertices.map(({ pointMm }) => localPoint(pointMm, 0.004));
        if (points.length > 1) points.push(points[0].clone());
        const edge = patternPieceLine(
          points,
          highlighted ? cssColor('--color-highlightColor') : cssColor('--color-textColor'),
          contour.role === 'hole' ? 0.55 : 0.9,
        );
        edge.name = `pattern-piece-edge:${piece.pieceKey}:${contour.contourId}`;
        edge.userData.patternPieceKey = piece.pieceKey;
        edge.userData.patternPieceContourId = contour.contourId;
        content.add(edge);
      });
    }

    if (overlay.visibility.seams) {
      piece.seams.forEach((seam) => {
        const contour = piece.contours.find(({ contourId }) => contourId === seam.contourId);
        if (!contour) return;
        const vertices = new Map(contour.vertices.map((vertex) => [vertex.vertexId, vertex]));
        const seamPoints = seam.orderedDisplayPointsMm
          ? seam.orderedDisplayPointsMm.map((point) => localPoint(point, 0.009))
          : seam.orderedVertexIds.flatMap((vertexId) => {
              const vertex = vertices.get(vertexId);
              return vertex ? [localPoint(vertex.pointMm, 0.009)] : [];
            });
        if (seamPoints.length < 2) return;
        const seamColor = seam.colorCss ?? (seam.side === 'A' ? 0xff3b30 : 0x1268e3);
        const seamLine = patternPieceLine(seamPoints, seamColor);
        seamLine.name = `pattern-piece-seam:${seam.seamId}:${seam.side}`;
        seamLine.userData.patternPieceKey = piece.pieceKey;
        seamLine.userData.seamId = seam.seamId;
        seamLine.userData.seamSide = seam.side;
        if (seam.operationSeam) {
          seamLine.userData.operationNumber = seam.operationSeam.operationNumber;
          seamLine.userData.seamOrdinal = seam.operationSeam.ordinal;
        }
        seamLine.userData.contourId = seam.contourId;
        seamLine.userData.orderedVertexIds = seam.orderedVertexIds;
        content.add(seamLine);
        if (seam.ordinalBadgeVisible)
          addOrdinalBadge(seamLine, seam, seamPoints, seamColor, cssColor('--color-bgColor'));
        if (overlay.visibility.thread && seam.thread) {
          const threadLine = patternPieceLine(
            seamPoints.map((point) => point.clone().setZ(0.015)),
            seam.thread.colorCss,
          );
          threadLine.name = `pattern-piece-thread:${seam.seamId}:${seam.thread.bomLineKey}`;
          threadLine.userData.bomLineKey = seam.thread.bomLineKey;
          threadLine.userData.seamId = seam.seamId;
          content.add(threadLine);
        }
        if (overlay.visibility.pins) {
          seam.pins.forEach(({ pinId, vertexId }) => {
            const vertex = vertices.get(vertexId);
            if (!vertex) return;
            const start = localPoint(vertex.pointMm, 0.012);
            const end = start.clone().add(new THREE.Vector3(0, bodyRadiusM * 0.08, 0));
            const pin = patternPieceLine([start, end], seamColor);
            pin.name = `pattern-piece-pin:${seam.seamId}:${pinId}`;
            pin.userData.pinId = pinId;
            pin.userData.vertexId = vertexId;
            pin.userData.seamId = seam.seamId;
            content.add(pin);
          });
        }
      });
    }

    if (overlay.visibility.thread && piece.topstitch) {
      const { lineKey, operationNumber, widthMm, threadBomLineKey, pointsMm } = piece.topstitch;
      const line = patternPieceLine(
        pointsMm.map((point) => localPoint(point, 0.0005)),
        cssColor('--color-highlightColor'),
      );
      line.name = `pattern-piece-topstitch:${lineKey}`;
      line.userData.topstitch = { lineKey, operationNumber, widthMm, threadBomLineKey };
      line.userData.patternPieceKey = piece.pieceKey;
      content.add(line);
    }

    if (piece.selected && overlay.tool !== 'select') {
      const gizmo = new THREE.Group();
      gizmo.name = `pattern-piece-${overlay.tool}-gizmo:${piece.pieceKey}`;
      const size = bodyRadiusM * 0.13;
      if (overlay.tool === 'translate') {
        gizmo.add(
          patternPieceLine(
            [new THREE.Vector3(-size, 0, 0.02), new THREE.Vector3(size, 0, 0.02)],
            cssColor('--color-highlightColor'),
          ),
          patternPieceLine(
            [new THREE.Vector3(0, -size, 0.02), new THREE.Vector3(0, size, 0.02)],
            cssColor('--color-highlightColor'),
          ),
        );
      } else {
        const ringPoints = Array.from({ length: 33 }, (_, index) => {
          const angle = (index / 32) * Math.PI * 2;
          return new THREE.Vector3(Math.cos(angle) * size, Math.sin(angle) * size, 0.02);
        });
        gizmo.add(patternPieceLine(ringPoints, cssColor('--color-highlightColor')));
      }
      content.add(gizmo);
    }
    bindings.set(
      piece.pieceKey,
      Object.freeze({
        piece,
        anchor,
        content,
        basePosition,
        meshes: Object.freeze(meshes),
        localPoint,
        vertexLocalPositions,
      }),
    );
  }
  const guides: MeasurementSurfacePatternPieceSceneGuideBindingV1[] = [];
  const guidePoint = (
    binding: MeasurementSurfacePatternPieceSceneBindingV1,
    endpoint: MeasurementSurfacePatternPieceGuideEndpointV1,
  ) => {
    if (!endpoint.pointMm)
      return binding.vertexLocalPositions.get(`${endpoint.contourId}\u0000${endpoint.vertexId}`);
    const placement = binding.piece.physicalPlacement;
    if (
      !placement ||
      !binding.piece.contours.some(({ contourId }) => contourId === endpoint.contourId)
    )
      return undefined;
    return measurementSurfacePhysicalPieceBasisV1(placement).localPoint(endpoint.pointMm);
  };
  (overlay.guides ?? []).forEach((guide) => {
    if (guide.kind === 'thread' && (!overlay.visibility.thread || !guide.thread)) return;
    if (guide.kind === 'correspondence' && !overlay.visibility.seams) return;
    const fromBinding = bindings.get(guide.from.pieceKey);
    const toBinding = bindings.get(guide.to.pieceKey);
    if (!fromBinding || !toBinding) return;
    const fromLocal = guidePoint(fromBinding, guide.from);
    const toLocal = guidePoint(toBinding, guide.to);
    if (!fromLocal || !toLocal) return;
    const color =
      guide.kind === 'thread' && guide.thread
        ? guide.thread.colorCss
        : cssColor('--color-highlightColor');
    const line = patternPieceLine([new THREE.Vector3(), new THREE.Vector3()], color, 0.85);
    if (guide.from.pointMm && line.material instanceof THREE.LineBasicMaterial)
      line.material.depthTest = false;
    line.name = `pattern-piece-guide:${guide.kind}:${guide.guideId}`;
    line.userData.seamId = guide.seamId;
    line.userData.from = guide.from;
    line.userData.to = guide.to;
    line.userData.bomLineKey = guide.thread?.bomLineKey ?? '';
    layer.add(line);
    guides.push(Object.freeze({ line, fromBinding, fromLocal, toBinding, toLocal }));
  });
  return Object.freeze({ layer, bindings, guides: Object.freeze(guides) });
}

function directionForView(
  view: MeasurementSurfaceViewPreset | MeasurementSurfaceGuideCameraViewV1,
): THREE.Vector3 {
  if (view === 'back-three-quarter') return new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);
  if (view === 'side') return new THREE.Vector3(1, 0, 0);
  if (view === 'left') return new THREE.Vector3(-1, 0, 0);
  if (view === 'left-front') return new THREE.Vector3(-Math.SQRT1_2, 0, Math.SQRT1_2);
  if (view === 'right-front') return new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2);
  if (view === 'top' || view === 'bottom')
    return new THREE.Vector3(0, view === 'top' ? 1 : -1, 1e-6);
  if (view === 'back') return new THREE.Vector3(0, 0, -1);
  return new THREE.Vector3(0, 0, 1);
}

function selectLod(
  artifact: MeasurementWatertightSurfaceArtifactV1,
  lod: MeasurementSurfaceLodKey,
): MeasurementSurfaceLodV1 {
  return lod === 'display' ? artifact.lods.display : artifact.lods.collisionCandidate;
}

export function resolveMeasurementSurfaceRenderSelectionV1(
  artifact: MeasurementWatertightSurfaceArtifactV1,
  lod: MeasurementSurfaceLodKey,
  displayMeshOverride?: MeasurementSurfaceMeshV1,
): Readonly<{
  selectedLod: MeasurementSurfaceLodV1;
  renderMesh: MeasurementSurfaceMeshV1;
  dataLod: string;
  openReferenceVisual: boolean;
}> {
  const selectedLod = selectLod(artifact, lod);
  const openReferenceVisual = lod === 'display' && displayMeshOverride !== undefined;
  return Object.freeze({
    selectedLod,
    renderMesh: openReferenceVisual ? displayMeshOverride : selectedLod.mesh,
    dataLod: openReferenceVisual ? 'open-reference-display' : selectedLod.id,
    openReferenceVisual,
  });
}

/** Snapshot the buffers actually installed in the existing Three geometry; no viewport authority. */
export function measurementSurfaceAcceptedGeometryV1(
  geometry: THREE.BufferGeometry | null,
  frame: MeasurementBodyFrameV2,
  mesh: MeasurementSurfaceMeshV1,
  sourcePositions: Float32Array,
): MeasurementSurfaceDisplayedGeometryAcceptanceV1 | null {
  const positions = geometry?.getAttribute('position');
  const indices = geometry?.getIndex();
  if (
    !positions ||
    positions.itemSize !== 3 ||
    !(positions.array instanceof Float32Array) ||
    !indices ||
    indices.itemSize !== 1 ||
    !(indices.array instanceof Uint32Array) ||
    positions.array.length !== sourcePositions.length ||
    positions.count !== mesh.vertexCount ||
    indices.array.length !== mesh.indices.length ||
    indices.count !== mesh.triangleCount * 3 ||
    !positions.array.every(
      (value, index) => Number.isFinite(value) && Object.is(value, sourcePositions[index]),
    ) ||
    !indices.array.every(
      (value, index) => value === mesh.indices[index] && value < mesh.vertexCount,
    )
  )
    return null;
  return Object.freeze({
    frame,
    mesh,
    sourcePositions,
    positions: positions.array.slice(),
    indices: indices.array.slice(),
  });
}

export function MeasurementWatertightSurfaceV1Stage({
  artifact,
  frame,
  lod,
  displayMeshOverride,
  viewPreset,
  workbenchViewOptions,
  overlays,
  onStatus,
  onRenderCount,
  className,
  interactive = true,
  exclusiveContextGroup,
  accessibleLabel,
  jointEditor,
  liveDisplayPositions,
  onDisplayedGeometryV1,
  unifiedJointInteraction = false,
  patternPieceOverlay,
  acceptedCloth,
  measurementGuide,
  measurementGuidePresentation = 'interactive',
  measurementGuideCameraView,
  retainVisibleCanvasOnRebuild = false,
}: {
  artifact: MeasurementWatertightSurfaceArtifactV1;
  frame: MeasurementBodyFrameV2;
  lod: MeasurementSurfaceLodKey;
  displayMeshOverride?: MeasurementSurfaceMeshV1;
  viewPreset: MeasurementSurfaceViewPreset;
  workbenchViewOptions?: MeasurementSurfaceWorkbenchViewOptionsV1;
  overlays: MeasurementSurfaceOverlays;
  onStatus: (status: MeasurementSurfaceStageStatus, error?: string) => void;
  onRenderCount: (count: number) => void;
  /** Overrides the default inspection height for compact production-editor previews. */
  className?: string;
  /** Enables pointer and keyboard camera controls. Static card previews must disable this. */
  interactive?: boolean;
  /** Makes renderers in the same on-demand surface release the previous context first. */
  exclusiveContextGroup?: string;
  /** Human-readable description. Diagnostic provenance is deliberately excluded by default. */
  accessibleLabel?: string;
  /** Optional fail-soft pointer shortcut layer. The external control rail remains keyboard authority. */
  jointEditor?: MeasurementSurfaceJointEditorV1;
  /** Retained-topology positions for live pose frames. The existing WebGL context is not replaced. */
  liveDisplayPositions?: Float32Array;
  /** Accepted existing Stage buffers only; null on rebuild, rejection, loss or teardown. */
  onDisplayedGeometryV1?: (
    accepted: MeasurementSurfaceDisplayedGeometryAcceptanceV1 | null,
  ) => void;
  /** Lets empty-canvas gestures orbit while joint/ring hits remain pose gestures. */
  unifiedJointInteraction?: boolean;
  /** Optional caller-owned exact pattern projection rendered inside this existing Three scene. */
  patternPieceOverlay?: MeasurementSurfacePatternPieceOverlayV1;
  acceptedCloth?: MeasurementSurfaceAcceptedClothV1;
  /** Focus-driven visual measurement line. It is a guide, never a tape or fit claim. */
  measurementGuide?: MeasurementSurfaceActiveMeasurementGuideV1;
  /** Capture-only framing renders the exact guide close-up at a supersampled resolution. */
  measurementGuidePresentation?: 'interactive' | 'capture';
  /** View the focused field's guide reads from; the camera turns there and back on blur. */
  measurementGuideCameraView?: MeasurementSurfaceGuideCameraTargetV1;
  /** Keeps the last rendered frame visible while replacement geometry warms on the same canvas. */
  retainVisibleCanvasOnRebuild?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<StageRuntime | null>(null);
  const cameraStateRef = useRef<MeasurementSurfaceCameraStateV10 | null>(null);
  const rendererLifetimeRef = useRef<THREE.WebGLRenderer | null>(null);
  const contextReleaseGenerationRef = useRef(0);
  const hasReadyCanvasFrameRef = useRef(false);
  const onStatusRef = useRef(onStatus);
  const onRenderCountRef = useRef(onRenderCount);
  const overlaysRef = useRef(overlays);
  const showBody = workbenchViewOptions?.showBody ?? true;
  const showStage = workbenchViewOptions?.showStage ?? true;
  const resetKey = workbenchViewOptions?.resetKey ?? 0;
  const appearance = workbenchViewOptions?.appearance;
  const inspectionCamera = workbenchViewOptions?.inspectionCamera;
  const inspectionCameraRef = useRef(inspectionCamera);
  inspectionCameraRef.current = inspectionCamera;
  const beforeInspectionRef = useRef<MeasurementSurfaceCameraStateV10 | null>(null);
  const inspectionMinDistanceRef = useRef<number | undefined>(undefined);
  const appearanceRef = useRef(appearance);
  const visibilityRef = useRef({ showBody, showStage });
  const viewPresetRef = useRef(viewPreset);
  const jointEditorRef = useRef(jointEditor);
  const liveDisplayPositionsRef = useRef(liveDisplayPositions);
  const onDisplayedGeometryRef = useRef(onDisplayedGeometryV1);
  const displayedGeometryReadyRef = useRef(false);
  const captureDisplayedGeometryRef = useRef<
    (() => MeasurementSurfaceDisplayedGeometryAcceptanceV1 | null) | null
  >(null);
  const observesDisplayedGeometryRef = useRef(onDisplayedGeometryV1 !== undefined);
  const patternPieceOverlayRef = useRef(patternPieceOverlay);
  const acceptedClothRef = useRef(acceptedCloth);
  const exportClothRef = useRef(workbenchViewOptions?.exportCloth);
  exportClothRef.current = workbenchViewOptions?.exportCloth;
  const onFirstFrameRef = useRef(workbenchViewOptions?.onFirstFrame);
  onFirstFrameRef.current = workbenchViewOptions?.onFirstFrame;
  const measurementGuideRef = useRef(measurementGuide);
  const measurementGuideCameraViewRef = useRef(measurementGuideCameraView);
  // Survives stage rebuilds so a blur after a rebuild still restores the owner's camera.
  const guideCameraTurnRef = useRef<{
    view: MeasurementSurfaceGuideCameraViewV1;
    saved: MeasurementSurfaceCameraStateV10 | null;
  } | null>(null);
  onStatusRef.current = onStatus;
  onRenderCountRef.current = onRenderCount;
  overlaysRef.current = overlays;
  visibilityRef.current = { showBody, showStage };
  appearanceRef.current = appearance;
  viewPresetRef.current = viewPreset;
  jointEditorRef.current = jointEditor;
  liveDisplayPositionsRef.current = liveDisplayPositions;
  // Keep the last subscriber for its final null when observation is disabled.
  if (onDisplayedGeometryV1) onDisplayedGeometryRef.current = onDisplayedGeometryV1;
  observesDisplayedGeometryRef.current = onDisplayedGeometryV1 !== undefined;
  patternPieceOverlayRef.current = patternPieceOverlay;
  acceptedClothRef.current = acceptedCloth;
  measurementGuideRef.current = measurementGuide;
  measurementGuideCameraViewRef.current = measurementGuideCameraView;
  const patternPieceOverlayRenderKey = patternPieceOverlay
    ? JSON.stringify([
        patternPieceOverlay.revision,
        patternPieceOverlay.tool,
        patternPieceOverlay.physicalPlacement?.rotationAxis,
        patternPieceOverlay.physicalPlacement?.depthDrag,
        patternPieceOverlay.translationGroup?.pieceKeys,
        patternPieceOverlay.rotationGroup?.pieceKeys,
        patternPieceOverlay.visibility,
        patternPieceOverlay.guides,
        patternPieceOverlay.pieces.map(
          ({
            pieceKey,
            selected,
            swatchCss,
            transform,
            physicalPlacement,
            displayContours,
            placedMesh,
            artwork,
            seams,
            topstitch,
          }) => [
            pieceKey,
            selected,
            swatchCss,
            transform,
            physicalPlacement,
            displayContours,
            placedMesh,
            artwork && [artwork.texture.uuid, artwork.boundsMm],
            seams,
            topstitch,
          ],
        ),
      ])
    : '';
  const patternPieceOverlayRenderKeyRef = useRef(patternPieceOverlayRenderKey);
  patternPieceOverlayRenderKeyRef.current = patternPieceOverlayRenderKey;

  useEffect(() => {
    displayedGeometryReadyRef.current = false;
    captureDisplayedGeometryRef.current = null;

    onDisplayedGeometryRef.current?.(null);
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const retainedCameraAtMount = interactive ? cameraStateRef.current : null;

    let animationFrame = 0;
    let readyFrame = 0;
    let readyScheduled = false;
    let displayedContextLost = false;
    let warmupRenderCount = 0;
    let disposed = false;
    let renderCount = 0;
    let resizeObserver: ResizeObserver | null = null;
    let controls: OrbitControls | null = null;
    let removeOrbitPointerGuard: (() => void) | null = null;
    let renderer: THREE.WebGLRenderer | null = null;
    let geometry: THREE.BufferGeometry | null = null;
    let surfaceMaterial: THREE.MeshLambertMaterial | null = null;
    let wireMaterial: THREE.MeshBasicMaterial | null = null;
    let normals: VertexNormalsHelper | null = null;
    let landmarks: THREE.Points | null = null;
    let sectionPlanes: THREE.Group | null = null;
    let grid: THREE.GridHelper | null = null;
    let jointPointerHandler: ((event: PointerEvent) => void) | null = null;
    let jointPointerMoveHandler: ((event: PointerEvent) => void) | null = null;
    let jointPointerFinishHandler: ((event: PointerEvent) => void) | null = null;
    let jointPointerCancelHandler: ((event: PointerEvent) => void) | null = null;
    let jointLostPointerCaptureHandler: ((event: PointerEvent) => void) | null = null;
    let jointPointerLeaveHandler: (() => void) | null = null;
    let rotationEscapeHandler: ((event: globalThis.KeyboardEvent) => void) | null = null;
    let rotationBlurHandler: (() => void) | null = null;
    let rotationVisibilityHandler: (() => void) | null = null;
    let transformControls: TransformControls | null = null;
    let transformPointerAdapter: TransformControlsPointerAdapterV6 | null = null;
    let transformAnchor: THREE.Object3D | null = null;
    let transformObjectChangeHandler: (() => void) | null = null;
    let transformSignature = '';
    let transformPublishedAxis: MeasurementSurfaceRotationGizmoV6['axis'] | 'none' = 'none';
    let transformSession: Readonly<{
      pointerId: number;
      signature: string;
      onMove: (angleDegrees: number) => void;
      onFinish: (outcome: 'commit' | 'cancel') => void;
    }> | null = null;
    let positionDragSession: Readonly<{
      pointerId: number;
      revision: string;
      plane: THREE.Plane;
      onMove: (targetM: readonly [number, number, number]) => void;
      onFinish: (outcome: 'commit' | 'cancel') => void;
    }> | null = null;
    let suppressTransformMove = false;
    let contextCanvas: HTMLCanvasElement | null = null;
    let contextLostHandler: ((event: { preventDefault(): void }) => void) | null = null;
    let scene: THREE.Scene | null = null;
    let surface: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> | null = null;
    let camera: THREE.PerspectiveCamera | null = null;
    const clothCamera = new THREE.PerspectiveCamera();
    let bodyCenter: THREE.Vector3 | null = null;
    let bodyRadius = 0;
    let cameraFitRadius = 0;
    let patternPieceLayer: THREE.Group | null = null;
    let acceptedClothMesh: AcceptedClothMesh | null = null;
    let acceptedClothMapPoint:
      | THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>
      | undefined;
    let acceptedClothInternalLines: ReturnType<
      typeof createMeasurementSurfaceAcceptedInternalLinesV1
    > = null;
    let acceptedClothStitches: ReturnType<typeof createClothStitchLinesV1> | null = null;
    let acceptedClothButtons: THREE.InstancedMesh<
      THREE.CylinderGeometry,
      THREE.MeshStandardMaterial
    > | null = null;
    const detailedButtons = new Map<number, { key: string; mesh: THREE.Group }>();
    const detailedButtonLayer = new THREE.Group();
    const zipperLayer = new THREE.Group();
    const acceptedClothZippers = new Map<string, ClothZipMeshV1>();
    const buttonTransform = new THREE.Object3D();
    const buttonNormal = new THREE.Vector3();
    const buttonUp = new THREE.Vector3(0, 1, 0);
    let mountedCloth: MeasurementSurfaceAcceptedClothV1 | undefined;
    // A live frame only marks the channel dirty; the next render callback pulls the newest one.
    const acceptedClothLive = createMeasurementSurfaceAcceptedClothLiveFollowerV1(() =>
      scheduleRender(),
    );
    let activeClothGrab: {
      pointerId: number;
      grab: MeasurementSurfaceClothGrabV1;
      touch: boolean;
      x: number;
      y: number;
      clickPieceId?: string;
      clickButtonId?: string;
      /** Keep the solver idle until a selectable cloth press actually becomes a drag. */
      pendingRay?: THREE.Ray;
      triangleIndex: number;
    } | null = null;
    function finishClothGrab() {
      const action = activeClothGrab;
      if (!action) return;
      activeClothGrab = null;
      if (!action.pendingRay) action.grab.end();
      if (controls) controls.enabled = true;
      if (contextCanvas) {
        delete contextCanvas.dataset.clothGrabActive;
        contextCanvas.style.cursor = '';
        if (!action.touch && contextCanvas.hasPointerCapture(action.pointerId))
          contextCanvas.releasePointerCapture(action.pointerId);
      }
    }
    function clothPointerRay(event: PointerEvent, button: number) {
      if (!camera) return null;
      const point = normalizedTransformPointer(event, button);
      if (!point) return null;
      camera.updateMatrixWorld();
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(point.x, point.y), camera);
      return raycaster;
    }
    let acceptedClothPointer: {
      id: number;
      x: number;
      y: number;
      frame: MeasurementSurfaceAcceptedClothV1;
      touch: boolean;
      buttonId?: string;
      slide?: MeasurementSurfaceClothButtonV1;
      sliderTarget?: ReturnType<typeof pickClothSliderTarget>;
    } | null = null;
    function findClothSlider(slide: MeasurementSurfaceClothButtonV1) {
      const buttons = mountedCloth?.buttons;
      const index = buttons?.findIndex((button) => button.id === slide.id) ?? -1;
      return index >= 0 ? { button: buttons![index]!, index } : undefined;
    }
    function writeClothButtonPose(button: MeasurementSurfaceClothButtonV1, index: number) {
      const detail = detailedButtons.get(index);
      if (detail) {
        positionSurfaceButton(detail.mesh, button);
        return;
      }
      if (!acceptedClothButtons) return;
      const { positionM, normal, radiusM, style } = button;
      buttonNormal.set(...normal).normalize();
      const height = style === 'shank' ? 0.003 : 0.002;
      const center = button.standOffM === undefined ? 0.0016 : height / 2 + button.standOffM;
      buttonTransform.position.set(...positionM).addScaledVector(buttonNormal, center);
      buttonTransform.quaternion.setFromUnitVectors(buttonUp, buttonNormal);
      const extended = style === 'toggle' || style === 'frog' || style === 'zip-slider';
      buttonTransform.scale.set(
        radiusM * (extended ? 1.6 : 1),
        height,
        radiusM * (extended ? 0.55 : 1),
      );
      buttonTransform.updateMatrix();
      acceptedClothButtons.setMatrixAt(index, buttonTransform.matrix);
      acceptedClothButtons.instanceMatrix.needsUpdate = true;
    }
    function releaseClothSlider() {
      const pointer = acceptedClothPointer;
      if (!pointer?.slide) return;
      acceptedClothPointer = null;
      if (controls) controls.enabled = true;
      if (contextCanvas) {
        contextCanvas.style.cursor = '';
        delete contextCanvas.dataset.clothSlider;
        delete contextCanvas.dataset.clothSliderFraction;
        if (!pointer.touch && contextCanvas.hasPointerCapture(pointer.id))
          contextCanvas.releasePointerCapture(pointer.id);
      }
      const current = findClothSlider(pointer.slide);
      if (current) writeClothButtonPose(current.button, current.index);
      scheduleRender();
    }
    function cancelClothTouch() {
      if (activeClothGrab?.touch) finishClothGrab();
      if (acceptedClothPointer?.touch) {
        releaseClothSlider();
        acceptedClothPointer = null;
      }
    }
    const clothSlop = (event: PointerEvent) => (event.pointerType === 'touch' ? 8 : 4);
    const trackAcceptedClothPointer = (event: PointerEvent) => {
      const pointer = acceptedClothPointer;
      if (!pointer || pointer.id !== event.pointerId) return null;
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > clothSlop(event)) {
        acceptedClothPointer = null;
        return null;
      }
      return pointer;
    };
    const removeAcceptedClothInternalLines = () => {
      const lines = acceptedClothInternalLines;
      acceptedClothInternalLines = null;
      delete canvas.dataset.acceptedClothInternalLinesFrame;
      if (lines) {
        lines.removeFromParent();
        lines.geometry.dispose();
        lines.material.dispose();
      }
      if (acceptedClothStitches) {
        acceptedClothStitches.removeFromParent();
        acceptedClothStitches.geometry.dispose();
        acceptedClothStitches.material.dispose();
        acceptedClothStitches = null;
      }
    };
    const removeAcceptedClothButtons = () => {
      const buttons = acceptedClothButtons;
      acceptedClothButtons = null;
      detailedButtons.forEach(({ mesh }) => releaseSurfaceButton(mesh));
      detailedButtons.clear();
      detailedButtonLayer.removeFromParent();
      delete canvas.dataset.clothDetailedButtonCount;
      delete canvas.dataset.clothZipperHardwareCount;
      delete canvas.dataset.clothButtonCount;
      if (!buttons) return;
      buttons.removeFromParent();
      buttons.geometry.dispose();
      buttons.material.dispose();
      buttons.dispose();
    };
    const acceptedClothLabels = new Map<
      string,
      NonNullable<ReturnType<typeof createMeasurementSurfaceClothLabelV1>>
    >();
    const releaseLabel = (
      label: NonNullable<ReturnType<typeof createMeasurementSurfaceClothLabelV1>>,
    ) => {
      label.removeFromParent();
      label.geometry.dispose();
      label.material.map?.dispose();
      label.material.dispose();
      for (const object of label.children)
        if (object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          object.material.dispose();
        }
    };
    const removeAcceptedCloth = () => {
      const previous = acceptedClothMesh;
      acceptedClothMesh = null;
      if (surface) surface.receiveShadow = false;
      releaseClothSlider();
      mountedCloth = undefined;
      acceptedClothPointer = null;
      delete canvas.dataset.acceptedClothFrame;
      delete canvas.dataset.acceptedClothMapPoint;
      delete canvas.dataset.acceptedClothOverlay;
      delete canvas.dataset.acceptedClothOverlayFrame;
      removeAcceptedClothInternalLines();
      removeAcceptedClothButtons();
      acceptedClothZippers.forEach(releaseClothZipMesh);
      acceptedClothZippers.clear();
      zipperLayer.removeFromParent();
      delete canvas.dataset.clothZipperPartCount;
      acceptedClothLabels.forEach(releaseLabel);
      acceptedClothLabels.clear();
      delete canvas.dataset.clothLabelCount;
      if (acceptedClothMapPoint) {
        acceptedClothMapPoint.removeFromParent();
        acceptedClothMapPoint.geometry.dispose();
        acceptedClothMapPoint.material.dispose();
        acceptedClothMapPoint = undefined;
      }
      if (!previous) return;
      previous.removeFromParent();
      previous.geometry.dispose();
      for (const material of previous.material) material.dispose();
    };
    let mountedPatternPieceKey = patternPieceOverlayRenderKeyRef.current;
    let measurementGuideLayer: THREE.Group | null = null;
    let measurementGuideBindings: readonly MeasurementSurfaceGuideSceneBindingV1[] = Object.freeze(
      [],
    );
    let guideCameraAnimation = 0;
    let guideCameraAnimationEnd: (() => void) | null = null;
    /** The owner's camera a running restore swings back to; a turn started mid-swing keeps it. */
    let guideCameraRestoreTarget: MeasurementSurfaceCameraStateV10 | null = null;
    let syncGuideCamera: (jump?: boolean) => void = () => undefined;
    let controlsStartHandler: (() => void) | null = null;
    let focusMeasurementGuideFrame: (layer: THREE.Group) => void = () => undefined;
    const clothSliderEvents = new AbortController();
    let patternPiecePointerDownHandler: ((event: PointerEvent) => void) | null = null;
    let patternPiecePointerMoveHandler: ((event: PointerEvent) => void) | null = null;
    let patternPiecePointerFinishHandler: ((event: PointerEvent) => void) | null = null;
    let cancelledPatternPointer: AbortController | null = null;
    let patternPieceGesture: Readonly<{
      pointerId: number;
      overlayKey: string;
      onTransform: MeasurementSurfacePatternPieceOverlayV1['onTransformPiece'];
      physical: {
        onEdit: NonNullable<
          NonNullable<MeasurementSurfacePatternPieceOverlayV1['physicalPlacement']>['onEdit']
        >;
        rotationAxis: MeasurementSurfacePhysicalPlacementAxisV1;
        requestedRotationAxis: MeasurementSurfacePhysicalPlacementAxisV1;
        startClientX: number;
        startClientY: number;
        startOrientation: THREE.Quaternion;
        depthDragUp?: THREE.Vector3;
        degrees: number;
        moved: boolean;
      } | null;
      binding: MeasurementSurfacePatternPieceSceneBindingV1;
      tool: 'translate' | 'rotate';
      groupMove: ReturnType<typeof captureMeasurementSurfaceTranslationGroupV1>;
      groupRotation: ReturnType<typeof captureMeasurementSurfaceRotationGroupV1>;
      dragPlane: MeasurementSurfacePatternDragPlaneV1;
      plane: THREE.Plane;
      startPoint: THREE.Vector3;
      startPosition: THREE.Vector3;
      startAngle: number;
      startRotation: number;
    }> | null = null;
    const rendererSize: MeasurementSurfaceRendererSizeStateV1 = {
      width: 0,
      height: 0,
      pixelRatio: 0,
    };
    const positionOnlyPickMeshes = new WeakMap<THREE.Mesh, THREE.Mesh>();

    function positionOnlyPickMesh(rendered: THREE.Mesh): THREE.Mesh {
      const cached = positionOnlyPickMeshes.get(rendered);
      const pick = measurementSurfacePositionOnlyPickMeshV1(rendered, cached);
      if (!cached) positionOnlyPickMeshes.set(rendered, pick);
      return pick;
    }

    function patternPickMeshes(bindings: readonly MeasurementSurfacePatternPieceSceneBindingV1[]) {
      return bindings.flatMap(({ piece, meshes }) =>
        piece.physicalPlacement ? meshes.map(positionOnlyPickMesh) : meshes,
      );
    }

    function writeTransformDataset() {
      if (!contextCanvas) return;
      contextCanvas.dataset.transformAxis = transformPublishedAxis;
      contextCanvas.dataset.gizmoDragging = transformSession ? 'true' : 'false';
    }

    function pickAnnotationClothPoint(clientX: number, clientY: number) {
      const cloth = mountedCloth;
      if (disposed || !interactive || !camera || !acceptedClothMesh || !cloth?.isCurrent())
        return null;
      const point = normalizedTransformPointer({ clientX, clientY }, 0);
      if (!point || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return null;
      camera.updateMatrixWorld();
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(point.x, point.y), camera);
      return pickMeasurementSurfaceAcceptedClothPointV1(
        raycaster,
        acceptedClothMesh,
        surface,
        cloth,
      );
    }

    function normalizedTransformPointer(
      event: Pick<PointerEvent, 'clientX' | 'clientY'>,
      button: number,
    ) {
      if (!contextCanvas) return null;
      const rect = contextCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return Object.freeze({
        x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
        button,
      });
    }

    function patternPieceHit(event: PointerEvent) {
      if (
        !contextCanvas ||
        !camera ||
        !patternPieceLayer?.visible ||
        !runtimeRef.current?.patternPieceBindings.size
      )
        return null;
      const pointer = normalizedTransformPointer(event, event.button);
      if (!pointer) return null;
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(pointer.x, pointer.y), camera);
      const meshes = patternPickMeshes([...runtimeRef.current.patternPieceBindings.values()]);
      const hit = raycaster.intersectObjects(meshes, false)[0];
      const pieceKey =
        typeof hit?.object.userData.patternPieceKey === 'string'
          ? hit.object.userData.patternPieceKey
          : null;
      const binding = pieceKey ? runtimeRef.current.patternPieceBindings.get(pieceKey) : undefined;
      if (binding?.piece.physicalPlacement && hit && bodyOccludesPhysicalPanel(raycaster, hit))
        return null;
      return binding ?? null;
    }

    function bodyOccludesPhysicalPanel(raycaster: THREE.Raycaster, hit: THREE.Intersection) {
      if (!surface?.visible) return false;
      const bodyHit = raycaster.intersectObject(positionOnlyPickMesh(surface), false)[0];
      return !!bodyHit && bodyHit.distance < hit.distance;
    }

    function projectedPatternPieceHitTarget(
      binding: MeasurementSurfacePatternPieceSceneBindingV1,
      allMeshes: readonly THREE.Mesh[],
    ): MeasurementSurfacePatternPieceProjectedHitReceiptV1['targets'][number] | null {
      if (!camera) return null;
      const raycaster = new THREE.Raycaster();
      for (const mesh of binding.meshes) {
        const position = mesh.geometry.getAttribute('position');
        if (!(position instanceof THREE.BufferAttribute) || position.itemSize < 3) continue;
        const index = mesh.geometry.getIndex();
        const triangleCount = Math.floor((index?.count ?? position.count) / 3);
        const stride = Math.max(1, Math.floor(triangleCount / 256));
        for (let triangle = 0; triangle < triangleCount; triangle += stride) {
          const vertexOffset = triangle * 3;
          const aIndex = index ? index.getX(vertexOffset) : vertexOffset;
          const bIndex = index ? index.getX(vertexOffset + 1) : vertexOffset + 1;
          const cIndex = index ? index.getX(vertexOffset + 2) : vertexOffset + 2;
          const centroid = new THREE.Vector3()
            .fromBufferAttribute(position, aIndex)
            .add(new THREE.Vector3().fromBufferAttribute(position, bIndex))
            .add(new THREE.Vector3().fromBufferAttribute(position, cIndex))
            .multiplyScalar(1 / 3);
          mesh.localToWorld(centroid);
          const projected = centroid.clone().project(camera);
          if (
            !Number.isFinite(projected.x) ||
            !Number.isFinite(projected.y) ||
            !Number.isFinite(projected.z) ||
            projected.z < -1 ||
            projected.z > 1 ||
            projected.x < -1 ||
            projected.x > 1 ||
            projected.y < -1 ||
            projected.y > 1
          ) {
            continue;
          }
          raycaster.setFromCamera(new THREE.Vector2(projected.x, projected.y), camera);
          const firstHit = raycaster.intersectObjects([...allMeshes], false)[0];
          if (firstHit?.object.userData.patternPieceKey !== binding.piece.pieceKey) continue;
          if (binding.piece.physicalPlacement && bodyOccludesPhysicalPanel(raycaster, firstHit))
            continue;
          const roundViewportFraction = (value: number) =>
            THREE.MathUtils.clamp(Math.round(value * 1_000_000) / 1_000_000, 0, 1);
          return Object.freeze({
            pieceKey: binding.piece.pieceKey,
            pieceId: binding.piece.pieceId,
            x: roundViewportFraction((projected.x + 1) / 2),
            y: roundViewportFraction((1 - projected.y) / 2),
          });
        }
      }
      return null;
    }

    function publishPatternPieceAcceptanceReceipts(renderRevision: number) {
      if (!contextCanvas || !camera) return;
      const overlay = patternPieceOverlayRef.current;
      const transformReceipt = measurementSurfacePatternPieceTransformReceiptV1(overlay);
      if (transformReceipt) {
        contextCanvas.dataset.patternPieceTransformReceipt = JSON.stringify(transformReceipt);
        contextCanvas.dataset.patternPieceTransformRevision = transformReceipt.transformRevision;
      } else {
        delete contextCanvas.dataset.patternPieceTransformReceipt;
        delete contextCanvas.dataset.patternPieceTransformRevision;
      }
      const bindings = [...(runtimeRef.current?.patternPieceBindings.values() ?? [])].sort((a, b) =>
        a.piece.pieceKey.localeCompare(b.piece.pieceKey),
      );
      const rect = contextCanvas.getBoundingClientRect();
      if (
        !overlay ||
        bindings.length === 0 ||
        !Number.isFinite(rect.width) ||
        rect.width <= 0 ||
        !Number.isFinite(rect.height) ||
        rect.height <= 0
      ) {
        delete contextCanvas.dataset.patternPieceHitReceipt;
        return;
      }
      camera.updateMatrixWorld(true);
      const allMeshes = patternPickMeshes(bindings);
      const targets = bindings.flatMap((binding) => {
        const target = projectedPatternPieceHitTarget(binding, allMeshes);
        return target ? [target] : [];
      });
      // The contract is all-or-nothing: a partial target list could select the wrong visible piece.
      if (targets.length !== bindings.length) {
        delete contextCanvas.dataset.patternPieceHitReceipt;
        return;
      }
      const receipt: MeasurementSurfacePatternPieceProjectedHitReceiptV1 = Object.freeze({
        schemaVersion: MEASUREMENT_SURFACE_PATTERN_PIECE_PROJECTED_HIT_RECEIPT_V1,
        overlayRevision: overlay.revision,
        renderRevision,
        viewport: Object.freeze({ width: rect.width, height: rect.height }),
        targets: Object.freeze(targets),
      });
      contextCanvas.dataset.patternPieceHitReceipt = JSON.stringify(receipt);
    }

    function publishPatternPieceMetadata(bindingCount: number) {
      if (!contextCanvas) return;
      const overlay = patternPieceOverlayRef.current;
      const guides = overlay?.guides ?? [];
      contextCanvas.dataset.patternPieceCount = String(bindingCount);
      contextCanvas.dataset.patternSeamSides = [
        ...new Set(overlay?.pieces.flatMap(({ seams }) => seams.map(({ side }) => side)) ?? []),
      ]
        .sort()
        .join(',');
      contextCanvas.dataset.patternCorrespondenceGuideCount = String(
        guides.filter(({ kind }) => kind === 'correspondence').length,
      );
      contextCanvas.dataset.patternSeamIds = [
        ...new Set(overlay?.pieces.flatMap(({ seams }) => seams.map(({ seamId }) => seamId)) ?? []),
      ]
        .sort()
        .join(',');

      contextCanvas.dataset.patternThreadGuideCount = String(
        guides.filter(({ kind }) => kind === 'thread').length,
      );
      contextCanvas.dataset.patternThreadColors = [
        ...new Set(guides.flatMap(({ thread }) => (thread ? [thread.colorCss] : []))),
      ].join(',');
      const topstitch = overlay?.pieces.find((piece) => piece.topstitch)?.topstitch;
      const line =
        topstitch &&
        patternPieceLayer?.getObjectByName(`pattern-piece-topstitch:${topstitch.lineKey}`);
      if (line instanceof THREE.Line) {
        const positions = line.geometry.getAttribute('position');
        const start = new THREE.Vector3(positions.getX(0), positions.getY(0), positions.getZ(0));
        const end = new THREE.Vector3(positions.getX(1), positions.getY(1), positions.getZ(1));
        contextCanvas.dataset.patternTopstitch = JSON.stringify({
          ...line.userData.topstitch,
          pieceKey: line.userData.patternPieceKey,
          lengthMm: 1000 * start.distanceTo(end),
          startM: line.localToWorld(start).toArray(),
          endM: line.localToWorld(end).toArray(),
        });
      } else {
        delete contextCanvas.dataset.patternTopstitch;
      }
      contextCanvas.dataset.selectedPatternPiece =
        overlay?.pieces.find(({ selected }) => selected)?.pieceId ?? '';
      contextCanvas.dataset.patternPieceTool = overlay?.tool ?? 'off';
    }

    function pointerAngleAroundPatternPiece(
      event: PointerEvent,
      binding: MeasurementSurfacePatternPieceSceneBindingV1,
    ) {
      if (!camera || !contextCanvas) return 0;
      const rect = contextCanvas.getBoundingClientRect();
      const projected = binding.anchor.position.clone().project(camera);
      const centerX = rect.left + ((projected.x + 1) * rect.width) / 2;
      const centerY = rect.top + ((1 - projected.y) * rect.height) / 2;
      return Math.atan2(event.clientY - centerY, event.clientX - centerX);
    }

    function suppressCancelledPatternPointer(pointerId: number) {
      cancelledPatternPointer?.abort();
      clothSliderEvents.abort();
      const suppression = new AbortController();
      cancelledPatternPointer = suppression;
      const swallow = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        // The next real press can reuse this pointer ID.
        if (event.type === 'pointerdown') {
          suppression.abort();
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === 'click') suppression.abort();
      };
      const options = { capture: true, signal: suppression.signal };
      window.addEventListener('pointerdown', swallow, options);
      window.addEventListener('pointerup', swallow, options);
      window.addEventListener('click', swallow, options);
    }

    function isPatternPieceGestureCurrent(gesture: NonNullable<typeof patternPieceGesture>) {
      const overlay = patternPieceOverlayRef.current;
      return (
        gesture.overlayKey === patternPieceOverlayRenderKeyRef.current &&
        (!gesture.groupRotation || gesture.groupRotation.group === overlay?.rotationGroup) &&
        (!gesture.groupMove || gesture.groupMove.group === overlay?.translationGroup) &&
        (gesture.tool !== 'translate' || gesture.dragPlane === (overlay?.dragPlane ?? 'view')) &&
        (gesture.physical
          ? gesture.physical.onEdit === overlay?.physicalPlacement?.onEdit &&
            gesture.physical.requestedRotationAxis === overlay?.physicalPlacement?.rotationAxis
          : gesture.onTransform === overlay?.onTransformPiece)
      );
    }

    function finishPatternPieceGesture(outcome: 'commit' | 'cancel') {
      const gesture = patternPieceGesture;
      if (!gesture) return;
      patternPieceGesture = null;
      const commit = outcome === 'commit' && isPatternPieceGestureCurrent(gesture);
      const { physical } = gesture;
      const { anchor, content, piece } = gesture.binding;
      let physicalEdit: MeasurementSurfacePhysicalPlacementEditV1 | undefined;
      if (physical?.moved && commit) {
        const { pieceId, pieceLineKey } = piece;
        if (gesture.tool === 'rotate' && physical.degrees !== 0) {
          physicalEdit = {
            kind: 'rotate-piece-world',
            pieceId,
            pieceLineKey,
            axis: physical.rotationAxis,
            degrees: physical.degrees,
          };
        } else if (gesture.tool === 'translate' && !anchor.position.equals(gesture.startPosition)) {
          physicalEdit = {
            kind: 'translate',
            pieces: [{ pieceId, pieceLineKey, translationM: anchor.position.toArray() }],
          };
        }
      }
      if (physical) {
        anchor.position.copy(gesture.startPosition);
        content.quaternion.copy(physical.startOrientation);
      } else if (!commit) {
        gesture.binding.anchor.position.copy(gesture.startPosition);
        gesture.binding.content.rotation.z = gesture.startRotation;
      }
      if (!commit) suppressCancelledPatternPointer(gesture.pointerId);
      if (contextCanvas?.hasPointerCapture(gesture.pointerId)) {
        contextCanvas.releasePointerCapture(gesture.pointerId);
      }
      if (controls) controls.enabled = interactive;
      if (contextCanvas) {
        contextCanvas.dataset.patternPieceGesture = 'idle';
        contextCanvas.style.cursor = '';
      }
      scheduleRender();
      if (physical) {
        if (physicalEdit) physical.onEdit(physicalEdit);
        if (
          commit &&
          patternPieceOverlayRef.current?.pieces.some(({ pieceKey }) => pieceKey === piece.pieceKey)
        )
          patternPieceOverlayRef.current.onSelectPiece?.(piece);
      } else if (gesture.groupRotation) {
        gesture.groupRotation.finish(commit);
      } else if (gesture.groupMove) {
        gesture.groupMove.finish(commit);
      } else if (commit) {
        const transform = measurementSurfaceCommittedPatternGestureV1(gesture);
        if (transform) gesture.onTransform?.(piece.pieceKey, transform);
      }
    }

    function cancelPatternPieceOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || (!patternPieceGesture && !acceptedClothPointer?.slide)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (acceptedClothPointer?.slide) releaseClothSlider();
      else finishPatternPieceGesture('cancel');
    }

    function projectedJointMarkerId(
      event: PointerEvent,
      editor: MeasurementSurfaceJointEditorV1,
    ): string | null {
      if (!renderer || !controls) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const markers: { id: string; screenX: number; screenY: number }[] = [];
      for (const group of editor.groups) {
        const projected = new THREE.Vector3(...group.headM).project(controls.object);
        if (projected.z < -1 || projected.z > 1) continue;
        markers.push({
          id: group.id,
          screenX: ((projected.x + 1) * rect.width) / 2,
          screenY: ((1 - projected.y) * rect.height) / 2,
        });
      }
      if (contextCanvas) {
        contextCanvas.dataset.projectedJointMarkers = JSON.stringify(markers);
      }
      const coarsePointer =
        event.pointerType === 'touch' ||
        event.pointerType === 'pen' ||
        (window.matchMedia?.('(pointer: coarse)').matches ?? false);
      return measurementSurfaceNearestJointMarkerV1({
        pointerX: event.clientX - rect.left,
        pointerY: event.clientY - rect.top,
        markers,
        hitDiameterCssPx: measurementSurfaceJointMarkerHitDiameterV9(coarsePointer),
      });
    }

    function publishJointHover(groupId: string | null, positionTarget: boolean) {
      if (!contextCanvas) return;
      contextCanvas.dataset.hoveredJointGroup = groupId ?? '';
      contextCanvas.style.cursor = groupId ? (positionTarget ? 'grab' : 'pointer') : '';
      const selectedId = jointEditorRef.current?.selectedGroupId;
      for (const [candidateId, marker] of runtimeRef.current?.jointMarkers ?? []) {
        const selected = candidateId === selectedId;
        const hovered = candidateId === groupId;
        marker.scale.setScalar(selected ? 1.6 : hovered ? 1.3 : 1);
        const material = marker.material;
        if (material instanceof THREE.MeshBasicMaterial) {
          material.color.set(
            cssColor(selected || hovered ? '--color-textColor' : '--color-labelColor'),
          );
        }
      }
      scheduleRender();
    }

    function applySelectedJointGhosting(occluded: boolean) {
      const selectedId = jointEditorRef.current?.selectedGroupId;
      for (const [groupId, marker] of runtimeRef.current?.jointMarkers ?? []) {
        const ghosted = groupId === selectedId && occluded;
        const material = marker.material;
        if (material instanceof THREE.MeshBasicMaterial) {
          if (material.transparent !== ghosted) material.needsUpdate = true;
          material.transparent = ghosted;
          material.opacity = ghosted ? 0.3 : 1;
        }
      }
      transformControls?.traverse((object) => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          const userData = material.userData as { surfaceBaseOpacityV10?: number };
          const baseOpacity = userData.surfaceBaseOpacityV10 ?? material.opacity;
          userData.surfaceBaseOpacityV10 = baseOpacity;
          const transparent = occluded || baseOpacity < 1;
          if (material.transparent !== transparent) material.needsUpdate = true;
          material.transparent = transparent;
          material.opacity = occluded ? baseOpacity * 0.3 : baseOpacity;
        }
      });
    }

    function publishSelectedJointVisibility() {
      if (!contextCanvas || !camera || !surface || !bodyRadius) return;
      const selectedId = jointEditorRef.current?.selectedGroupId ?? null;
      const marker = selectedId ? runtimeRef.current?.jointMarkers.get(selectedId) : null;
      if (
        !selectedId ||
        !marker ||
        !measurementSurfaceJointEditorEffectiveEditModeV1(jointEditorRef.current)
      ) {
        contextCanvas.dataset.selectedJointVisibility = 'none';
        applySelectedJointGhosting(false);
        return;
      }
      const samples = measurementSurfaceSelectedJointOcclusionSamplesV10(
        jointEditorRef.current?.groups ?? [],
        selectedId,
      );
      const visibility = samples.some((sample) => {
        const sampleDirection = new THREE.Vector3(...sample).sub(camera!.position);
        const markerDistanceM = sampleDirection.length();
        const raycaster = new THREE.Raycaster(
          camera!.position,
          sampleDirection.normalize(),
          0,
          markerDistanceM,
        );
        const nearestSurfaceDistanceM =
          raycaster.intersectObject(surface!, false)[0]?.distance ?? null;
        return (
          measurementSurfaceSelectedJointVisibilityV10({
            groupId: selectedId,
            markerDistanceM,
            nearestSurfaceDistanceM,
            bodyRadiusM: bodyRadius,
          }) === 'occluded'
        );
      })
        ? 'occluded'
        : 'visible';
      contextCanvas.dataset.selectedJointVisibility = visibility;
      applySelectedJointGhosting(visibility === 'occluded');
    }

    function finishRotationGizmo(outcome: 'commit' | 'cancel') {
      const session = transformSession;
      if (!session) return;
      transformSession = null;
      if (outcome === 'cancel' && transformControls?.dragging) {
        suppressTransformMove = true;
        transformControls.reset();
        suppressTransformMove = false;
      }
      transformPointerAdapter?.up({ x: 0, y: 0, button: 0 });
      if (contextCanvas?.hasPointerCapture(session.pointerId)) {
        contextCanvas.releasePointerCapture(session.pointerId);
      }
      session.onFinish(outcome);
      writeTransformDataset();
      if (contextCanvas) contextCanvas.style.cursor = 'grab';
      scheduleRender();
    }

    function finishPositionDrag(outcome: 'commit' | 'cancel') {
      const session = positionDragSession;
      if (!session) return;
      positionDragSession = null;
      if (contextCanvas?.hasPointerCapture(session.pointerId)) {
        contextCanvas.releasePointerCapture(session.pointerId);
      }
      session.onFinish(outcome);
      if (contextCanvas) {
        contextCanvas.dataset.positionDragging = 'false';
        contextCanvas.style.cursor = 'grab';
      }
      scheduleRender();
    }

    function syncPositionDragTargets(targets: readonly MeasurementSurfacePositionDragTargetV8[]) {
      if (
        positionDragSession &&
        !targets.some(({ revision }) => revision === positionDragSession?.revision)
      ) {
        finishPositionDrag('cancel');
      }
    }

    function syncRotationGizmo(editor: MeasurementSurfaceJointEditorV1 | undefined) {
      if (!transformControls || !transformAnchor || !transformPointerAdapter) {
        transformPublishedAxis = 'none';
        if (contextCanvas) {
          contextCanvas.dataset.transformAxis = 'none';
          contextCanvas.dataset.gizmoDragging = 'false';
        }
        return;
      }
      const editMode = measurementSurfaceJointEditorEffectiveEditModeV1(editor);
      const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      const gizmo = editMode && !coarsePointer ? editor?.rotationGizmo : undefined;
      const nextSignature = measurementSurfaceRotationGizmoSignatureV6(gizmo);
      if (transformSession && transformSession.signature !== nextSignature) {
        finishRotationGizmo('cancel');
      }
      if (!gizmo) {
        if (transformSession) finishRotationGizmo('cancel');
        transformControls.detach();
        transformControls.enabled = false;
        transformControls.visible = false;
        transformSignature = '';
        transformPublishedAxis = 'none';
        writeTransformDataset();
        scheduleRender();
        return;
      }
      if (nextSignature !== transformSignature && !transformSession) {
        try {
          if (!gizmo.pivotM.every(Number.isFinite)) {
            throw new RangeError('Rotation gizmo pivot must be finite.');
          }
          const matrix = measurementSurfaceRotationGizmoMatrixV6(gizmo.localToWorld);
          transformAnchor.position.set(...gizmo.pivotM);
          transformAnchor.quaternion.setFromRotationMatrix(matrix).normalize();
          transformAnchor.scale.setScalar(1);
          transformAnchor.updateMatrixWorld(true);
          transformControls.attach(transformAnchor);
          transformControls.setMode('rotate');
          transformControls.setSpace('local');
          transformControls.setRotationSnap(THREE.MathUtils.degToRad(1));
          transformControls.showX = gizmo.axis === 'x';
          transformControls.showY = gizmo.axis === 'y';
          transformControls.showZ = gizmo.axis === 'z';
          transformSignature = nextSignature;
          transformPublishedAxis = gizmo.axis;
        } catch {
          transformControls.detach();
          transformControls.enabled = false;
          transformControls.visible = false;
          transformSignature = '';
          transformPublishedAxis = 'none';
          writeTransformDataset();
          scheduleRender();
          return;
        }
      }
      transformControls.enabled = true;
      transformControls.visible = true;
      writeTransformDataset();
      scheduleRender();
    }

    function syncMeasurementGuide(
      guide: MeasurementSurfaceActiveMeasurementGuideV1 | undefined,
    ): void {
      if (!scene || !geometry || !contextCanvas) return;
      if (measurementGuideLayer) scene.remove(measurementGuideLayer);
      disposeMeasurementSurfaceGuideLayerV1(measurementGuideLayer);
      const positionAttribute = geometry.getAttribute('position');
      const positions =
        positionAttribute instanceof THREE.BufferAttribute &&
        positionAttribute.array instanceof Float32Array
          ? positionAttribute.array
          : new Float32Array();
      const next = createMeasurementSurfaceGuideLayerV1(
        guide,
        positions,
        cssColor('--color-highlightColor'),
        displayedNormals(geometry),
      );
      measurementGuideLayer = next.layer;
      measurementGuideBindings = next.bindings;
      if (measurementGuideLayer) scene.add(measurementGuideLayer);
      const dataset = measurementSurfaceMeasurementGuideDatasetV1(guide);
      contextCanvas.dataset.activeMeasurementGuide = dataset.activeMeasurement;
      contextCanvas.dataset.measurementGuideStatus = dataset.status;
      contextCanvas.dataset.measurementGuidePathCount = String(dataset.pathCount);
      contextCanvas.dataset.measurementGuideVisualOnly = String(dataset.visualGuideOnly);
      contextCanvas.dataset.measurementGuideAir = measurementSurfaceGuideAirDatasetV1(guide);
      contextCanvas.dataset.measurementGuideView =
        guide?.status === 'visible' || guide?.status === 'limited' ? guide.view ?? 'front' : 'none';
      const runtime = runtimeRef.current;
      if (runtime) {
        runtime.measurementGuideLayer = measurementGuideLayer;
        runtime.measurementGuideBindings = measurementGuideBindings;
      }
      if (measurementGuidePresentation === 'capture' && measurementGuideLayer) {
        focusMeasurementGuideFrame(measurementGuideLayer);
      }
      scheduleRender();
    }

    /** Where the camera looks at the body from, within 10 degrees; `free` anywhere else. */
    function stageCameraFacing(): MeasurementSurfaceGuideCameraFacingV1 {
      if (!camera || !controls) return 'free';
      const direction = camera.position.clone().sub(controls.target).normalize();
      if (direction.z > 0.985) return 'front';
      if (direction.z < -0.985) return 'back';
      if (direction.dot(directionForView('back-three-quarter')) > 0.985)
        return 'back-three-quarter';
      return Math.abs(direction.x) > 0.985 ? 'side' : 'free';
    }

    function snapshotStageCamera(): MeasurementSurfaceCameraStateV10 | null {
      if (!camera || !controls || !bodyCenter || cameraFitRadius <= 0 || !contextCanvas)
        return null;
      return measurementSurfaceSnapshotCameraV10({
        positionM: camera.position.toArray() as [number, number, number],
        targetM: controls.target.toArray() as [number, number, number],
        centerM: bodyCenter.toArray() as [number, number, number],
        up: camera.up.toArray() as [number, number, number],
        radiusM: cameraFitRadius,
        viewPreset:
          contextCanvas.dataset.viewPreset === 'side' || contextCanvas.dataset.viewPreset === 'back'
            ? contextCanvas.dataset.viewPreset
            : 'front',
      });
    }

    function stopGuideCameraAnimation(finish: boolean): void {
      if (guideCameraAnimation !== 0) cancelAnimationFrame(guideCameraAnimation);
      guideCameraAnimation = 0;
      guideCameraRestoreTarget = null;
      const end = guideCameraAnimationEnd;
      guideCameraAnimationEnd = null;
      if (finish) end?.();
      if (contextCanvas) contextCanvas.dataset.measurementGuideCameraMotion = 'still';
    }

    function publishGuideCameraDataset(): void {
      if (!contextCanvas) return;
      const turn = guideCameraTurnRef.current;
      contextCanvas.dataset.measurementGuideCamera = turn
        ? `${turn.saved ? 'turned' : 'owner'}-${turn.view}`
        : 'owner';
      if (guideCameraAnimation === 0) contextCanvas.dataset.measurementGuideCameraMotion = 'still';
    }

    /** The owner took the camera (orbit, preset): keep it on blur, never swing it back. */
    function releaseGuideCamera(): void {
      stopGuideCameraAnimation(false);
      const turn = guideCameraTurnRef.current;
      if (turn) turn.saved = null;
      publishGuideCameraDataset();
    }

    function cleanup() {
      if (disposed) return;
      displayedGeometryReadyRef.current = false;
      captureDisplayedGeometryRef.current = null;

      onDisplayedGeometryRef.current?.(null);
      finishRotationGizmo('cancel');
      finishPositionDrag('cancel');
      finishPatternPieceGesture('cancel');
      finishClothGrab();
      cancelledPatternPointer?.abort();
      // A rebuild mid-turn keeps the turned end pose, so the rebuilt stage does not swing again.
      stopGuideCameraAnimation(true);
      if (interactive) {
        const snapshot = snapshotStageCamera();
        if (snapshot) cameraStateRef.current = snapshot;
      }
      disposed = true;
      const runtime = runtimeRef.current;
      runtimeRef.current = null;
      if (animationFrame !== 0) cancelAnimationFrame(animationFrame);
      if (readyFrame !== 0) cancelAnimationFrame(readyFrame);
      resizeObserver?.disconnect();
      if (controls) {
        controls.removeEventListener('change', scheduleRender);
        if (controlsStartHandler) controls.removeEventListener('start', controlsStartHandler);
        controls.dispose();
      }
      removeOrbitPointerGuard?.();
      if (contextCanvas && contextLostHandler) {
        contextCanvas.removeEventListener('webglcontextlost', contextLostHandler);
      }
      if (contextCanvas) {
        delete contextCanvas.dataset.patternPieceHitReceipt;
        delete contextCanvas.dataset.patternPieceTransformReceipt;
        delete contextCanvas.dataset.patternPieceTransformRevision;
      }
      normals?.dispose();
      if (landmarks) {
        landmarks.geometry.dispose();
        disposeMaterial(landmarks.material);
      }
      disposeSectionPlanes(sectionPlanes);
      if (contextCanvas && jointPointerHandler) {
        contextCanvas.removeEventListener('pointerdown', jointPointerHandler);
      }
      if (contextCanvas && jointPointerMoveHandler) {
        contextCanvas.removeEventListener('pointermove', jointPointerMoveHandler);
      }
      if (contextCanvas && jointPointerFinishHandler) {
        contextCanvas.removeEventListener('pointerup', jointPointerFinishHandler);
      }
      if (contextCanvas && jointPointerCancelHandler) {
        contextCanvas.removeEventListener('pointercancel', jointPointerCancelHandler);
      }
      if (contextCanvas && jointLostPointerCaptureHandler) {
        contextCanvas.removeEventListener('lostpointercapture', jointLostPointerCaptureHandler);
      }
      if (contextCanvas && jointPointerLeaveHandler) {
        contextCanvas.removeEventListener('pointerleave', jointPointerLeaveHandler);
      }
      if (contextCanvas && patternPiecePointerDownHandler) {
        contextCanvas.removeEventListener('pointerdown', patternPiecePointerDownHandler);
      }
      if (contextCanvas && patternPiecePointerMoveHandler) {
        contextCanvas.removeEventListener('pointermove', patternPiecePointerMoveHandler);
      }
      if (contextCanvas && patternPiecePointerFinishHandler) {
        contextCanvas.removeEventListener('pointerup', patternPiecePointerFinishHandler);
        contextCanvas.removeEventListener('pointercancel', patternPiecePointerFinishHandler);
        contextCanvas.removeEventListener('lostpointercapture', patternPiecePointerFinishHandler);
      }
      window.removeEventListener('keydown', cancelPatternPieceOnEscape, true);
      if (rotationEscapeHandler) window.removeEventListener('keydown', rotationEscapeHandler);
      if (rotationBlurHandler) window.removeEventListener('blur', rotationBlurHandler);
      if (rotationVisibilityHandler) {
        document.removeEventListener('visibilitychange', rotationVisibilityHandler);
      }
      if (transformControls) {
        transformControls.removeEventListener('change', scheduleRender);
        if (transformObjectChangeHandler) {
          transformControls.removeEventListener('objectChange', transformObjectChangeHandler);
        }
        transformControls.detach();
        transformControls.dispose();
        transformControls.removeFromParent();
      }
      transformAnchor?.removeFromParent();
      disposeJointEditorLayer(runtime?.jointLayer ?? null);
      disposePatternPieceLayerV1(patternPieceLayer);
      acceptedClothLive.dispose();
      removeAcceptedCloth();
      disposeMeasurementSurfaceGuideLayerV1(measurementGuideLayer);
      geometry?.dispose();
      surfaceMaterial?.dispose();
      wireMaterial?.dispose();
      if (grid) {
        grid.geometry.dispose();
        disposeMaterial(grid.material);
      }
      scene?.children.forEach((light) => {
        if (light instanceof THREE.DirectionalLight) light.shadow.dispose();
      });
      scene?.clear();
      if (renderer) {
        renderer.renderLists.dispose();
        renderer.dispose();
      }
    }

    function scheduleRender() {
      // Camera/view/resize and gesture changes invalidate old viewport coordinates synchronously.
      if (contextCanvas) delete contextCanvas.dataset.patternPieceHitReceipt;
      if (disposed || animationFrame !== 0) return;
      animationFrame = requestAnimationFrame(() => {
        animationFrame = 0;
        const runtime = runtimeRef.current;
        if (disposed || !renderer || !scene || !controls || !runtime) return;
        try {
          // Many live notifications within one display frame collapse into this one pull.
          if (acceptedClothLive.take()) runtime.applyAcceptedCloth();
          controls.update();
          if (runtime.normals.visible) runtime.normals.update();
          for (const { anchor, piece } of runtime.patternPieceBindings.values()) {
            if (!piece.physicalPlacement) anchor.quaternion.copy(controls.object.quaternion);
          }
          runtime.scene.updateMatrixWorld(true);
          for (const guide of runtime.patternPieceGuides) {
            const from = guide.fromBinding.content.localToWorld(guide.fromLocal.clone());
            const to = guide.toBinding.content.localToWorld(guide.toLocal.clone());
            const positions = guide.line.geometry.getAttribute('position');
            if (positions instanceof THREE.BufferAttribute && positions.count >= 2) {
              positions.setXYZ(0, from.x, from.y, from.z);
              positions.setXYZ(1, to.x, to.y, to.z);
              positions.needsUpdate = true;
              guide.line.geometry.computeBoundingSphere();
            }
          }
          publishSelectedJointVisibility();
          syncMeasurementSurfaceGuideResolutionV1(
            measurementGuideLayer,
            rendererSize.width,
            rendererSize.height,
          );
          const eye = controls.object;
          if (acceptedClothMesh?.visible && eye instanceof THREE.PerspectiveCamera) {
            // Use a separate projection so picking, measurements and layout keep their camera.
            const near = fittedClothNearV1(scene, eye);
            clothCamera.copy(eye, false);
            clothCamera.near = near;
            clothCamera.updateProjectionMatrix();
            renderer.render(scene, clothCamera);
          } else renderer.render(scene, eye);
          const projectAnnotations =
            mountedCloth?.onProjectAnnotations ??
            patternPieceOverlayRef.current?.onProjectAnnotations;
          if (projectAnnotations) {
            const point = new THREE.Vector3();
            const cloth = mountedCloth;
            const mesh = acceptedClothMesh;
            const sight = cloth && mesh?.visible ? new THREE.Raycaster() : undefined;
            const target = new THREE.Vector3();
            const direction = new THREE.Vector3();
            const blockers = mesh && surface?.visible ? [mesh, surface] : mesh ? [mesh] : [];
            const pieces = cloth
              ? undefined
              : new Map(
                  Array.from(runtime.patternPieceBindings.values(), (binding) => [
                    binding.piece.pieceId,
                    binding,
                  ]),
                );
            projectAnnotations(
              (position) => {
                point.set(...position).project(controls!.object);
                if (
                  !Number.isFinite(point.x) ||
                  !Number.isFinite(point.y) ||
                  point.z < -1 ||
                  point.z > 1
                )
                  return;
                return [(point.x + 1) * 50, (1 - point.y) * 50];
              },
              renderer.domElement.getBoundingClientRect(),
              sight &&
                ((position) => {
                  target.set(...position);
                  const origin = controls!.object.position;
                  direction.subVectors(target, origin);
                  sight.far = Math.max(0, direction.length() - 0.018);
                  sight.set(origin, direction.normalize());
                  return sight
                    .intersectObjects(blockers, false)
                    .some(
                      ({ object, face }) =>
                        object !== mesh ||
                        cloth?.ranges[face?.materialIndex ?? 0]?.visible !== false,
                    );
                }),
              pieces &&
                ((id, at) => {
                  const binding = pieces.get(id);
                  return binding
                    ?.localPoint(at)
                    .applyMatrix4(binding.content.matrixWorld)
                    .toArray();
                }),
              cloth && pickAnnotationClothPoint,
            );
          }
          renderCount += 1;
          renderer.domElement.dataset.renderCount = String(renderCount);
          renderer.domElement.dataset.cameraFacing = stageCameraFacing();
          publishPatternPieceAcceptanceReceipts(renderCount);
          onRenderCountRef.current(renderCount);
          warmupRenderCount += 1;
          const nextWarmupWireVisibility = nextMeasurementSurfaceWarmupWireVisibilityV1(
            warmupRenderCount,
            overlaysRef.current.wireframe,
          );
          const nextWarmupView = nextMeasurementSurfaceWarmupViewV1(
            warmupRenderCount,
            viewPresetRef.current,
          );
          if (nextWarmupWireVisibility !== null) {
            runtime.wire.visible = visibilityRef.current.showBody && nextWarmupWireVisibility;
            if (nextWarmupView === null) scheduleRender();
            else if (warmupRenderCount === 4 && retainedCameraAtMount) {
              runtime.restoreCamera(retainedCameraAtMount);
            } else runtime.applyView(nextWarmupView);
            return;
          }
          if (!readyScheduled) {
            readyScheduled = true;
            // A focus that arrived during warmup turns without animation once the stage is ready.
            syncGuideCamera(true);
            renderer.domElement.style.opacity = '1';
            hasReadyCanvasFrameRef.current = true;
            onFirstFrameRef.current?.();
            readyFrame = requestAnimationFrame(() => {
              readyFrame = 0;
              if (!disposed) {
                displayedGeometryReadyRef.current = !displayedContextLost;
                if (!displayedContextLost && observesDisplayedGeometryRef.current) {
                  const accepted = captureDisplayedGeometryRef.current?.() ?? null;

                  onDisplayedGeometryRef.current?.(accepted);
                }
                onStatusRef.current('ready');
              }
            });
          }
        } catch (reason: unknown) {
          cleanup();
          onStatusRef.current('error', reason instanceof Error ? reason.message : String(reason));
        }
      });
    }

    try {
      if (artifact.sourceRevision !== frame.sourceRevision || artifact.pose !== frame.pose.kind) {
        throw new Error('Surface artifact and measurement frame do not describe the same build.');
      }
      if (artifact.frameRevision !== frame.revision) {
        throw new Error('Surface artifact and measurement frame revisions do not match.');
      }

      const { selectedLod, renderMesh, dataLod } = resolveMeasurementSurfaceRenderSelectionV1(
        artifact,
        lod,
        displayMeshOverride,
      );
      scene = new THREE.Scene();
      scene.background = new THREE.Color(cssColor('--color-pageBg'));

      geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(renderMesh.positions.slice(), 3).setUsage(THREE.DynamicDrawUsage),
      );
      geometry.setIndex(new THREE.BufferAttribute(renderMesh.indices.slice(), 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();

      let acceptedSourcePositions = renderMesh.positions;
      const captureAcceptedGeometry = () =>
        measurementSurfaceAcceptedGeometryV1(geometry, frame, renderMesh, acceptedSourcePositions);
      captureDisplayedGeometryRef.current = captureAcceptedGeometry;
      const publishAcceptedGeometry = (sourcePositions: Float32Array) => {
        acceptedSourcePositions = sourcePositions;
        if (!displayedContextLost) captureDisplayedGeometryRef.current = captureAcceptedGeometry;
        // No geometry copies or scans in ordinary preview paths without an observer.
        if (!observesDisplayedGeometryRef.current) return;
        const accepted = captureDisplayedGeometryRef.current?.() ?? null;

        if (displayedGeometryReadyRef.current) onDisplayedGeometryRef.current?.(accepted);
      };

      surfaceMaterial = new THREE.MeshLambertMaterial({
        color: cssColor('--color-bgColor'),
      });
      wireMaterial = new THREE.MeshBasicMaterial({
        color: cssColor('--color-textColor'),
        depthWrite: false,
        opacity: 0.2,
        transparent: true,
        wireframe: true,
      });
      surface = new THREE.Mesh(geometry, surfaceMaterial);
      const wire = new THREE.Mesh(geometry, wireMaterial);
      wire.renderOrder = 2;
      scene.add(surface, wire);

      normals = new VertexNormalsHelper(
        surface,
        selectedLod.grid.cellSizeM * 0.36,
        new THREE.Color(cssColor('--color-labelColor')).getHex(),
      );
      if (!Array.isArray(normals.material)) {
        normals.material.transparent = true;
        normals.material.opacity = 0.62;
      }
      scene.add(normals);

      const box = geometry.boundingBox ?? new THREE.Box3().setFromObject(surface);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const bodyGeometryRadius = Math.max(
        geometry.boundingSphere?.radius ?? size.length() * 0.5,
        0.1,
      );
      bodyCenter = center;
      bodyRadius = bodyGeometryRadius;

      const patternPieceScene = createPatternPieceLayerV1(
        patternPieceOverlayRef.current,
        center,
        bodyGeometryRadius,
      );
      patternPieceLayer = patternPieceScene.layer;
      if (patternPieceLayer) scene.add(patternPieceLayer);
      const fitRadius = () => {
        if (!patternPieceLayer) return bodyGeometryRadius;
        const patternSphere = new THREE.Box3()
          .setFromObject(patternPieceLayer)
          .getBoundingSphere(new THREE.Sphere());
        return patternSphere.isEmpty()
          ? bodyGeometryRadius
          : Math.max(
              bodyGeometryRadius,
              patternSphere.center.distanceTo(center) + patternSphere.radius,
            );
      };
      let radius = fitRadius();
      cameraFitRadius = radius;

      landmarks = createLandmarks(frame);
      sectionPlanes = createSectionPlanes(frame, box);
      scene.add(landmarks, sectionPlanes);

      const ambientLight = new THREE.HemisphereLight(0xffffff, 0x777777, 2.25);
      scene.add(ambientLight);
      const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
      keyLight.position.set(1.8, 2.5, 2.2);
      const rimLight = new THREE.DirectionalLight(0xffffff, 1.05);
      rimLight.position.set(-1.6, 1.2, -1.4);
      scene.add(keyLight, rimLight);
      const shadowLights: THREE.DirectionalLight[] = [];
      if (appearanceRef.current?.clothShadows) {
        geometry.setAttribute(
          'bodyOcclusion',
          new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count), 1),
        );
        surfaceMaterial.onBeforeCompile = compileFittedMannequin;
        // The rim and its mirror measure how much sky a nearby layer blocks
        // from either side. The mirror contributes depth only, never color.
        const mirror = new THREE.DirectionalLight(0xffffff, 0);
        mirror.position.copy(rimLight.position);
        mirror.position.x *= -1;
        scene.add(mirror);
        shadowLights.push(keyLight, rimLight, mirror);
        const radius = bodyGeometryRadius;
        for (const light of shadowLights) {
          const distance = light.position.length();
          light.target.position.copy(center);
          light.position.add(center);
          scene.add(light.target);
          light.castShadow = true;
          const shadow = light.shadow;
          Object.assign(shadow.camera, {
            left: -radius,
            right: radius,
            bottom: -radius,
            top: radius,
            near: Math.max(0.01, distance - radius),
            far: distance + radius,
          });
          shadow.camera.updateProjectionMatrix();
          const resolution = light === keyLight ? 2048 : 1024;
          shadow.mapSize.set(resolution, resolution);
          shadow.bias = -2 / resolution;
          // Zero filter radius selects the cloth's local depth filter.
          if (light !== keyLight) shadow.radius = 0;
          shadow.autoUpdate = false;
          shadow.needsUpdate = true;
        }
      }
      // Orbit and zoom leave the light and garment in the same world pose.
      const refreshClothShadows = () => {
        for (const light of shadowLights) light.shadow.needsUpdate = true;
      };

      const gridSize = Math.max(size.x, size.z, 1.2) * 1.25;
      grid = new THREE.GridHelper(
        gridSize,
        12,
        cssColor('--color-borderColor'),
        cssColor('--color-hairline'),
      );
      scene.add(grid);

      camera = new THREE.PerspectiveCamera(32, 1, 0.001, 100);
      // The explicit wire overlay is the edge treatment. MSAA made SwiftShader serialize a
      // 999x680 surface+wire present for hundreds of milliseconds without improving topology.
      if (exclusiveContextGroup) {
        const previousLease = exclusiveRendererLeases.get(exclusiveContextGroup);
        if (previousLease && previousLease.canvas !== canvas) {
          previousLease.renderer.forceContextLoss();
          exclusiveRendererLeases.delete(exclusiveContextGroup);
        }
      }
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias:
          measurementGuidePresentation === 'capture' || appearanceRef.current?.antialias === true,
        powerPreference: 'high-performance',
      });
      if (exclusiveContextGroup) {
        exclusiveRendererLeases.set(exclusiveContextGroup, { canvas, renderer });
      }
      rendererLifetimeRef.current = renderer;
      if (keyLight.castShadow) {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      }
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.opacity =
        retainVisibleCanvasOnRebuild && hasReadyCanvasFrameRef.current ? '1' : '0';
      renderer.domElement.style.touchAction = 'none';
      renderer.domElement.dataset.lod = dataLod;
      renderer.domElement.dataset.renderCount = '0';
      renderer.domElement.dataset.renderMode = 'on-demand';
      renderer.domElement.setAttribute('data-testid', 'measurement-watertight-surface-v1-canvas');
      renderer.domElement.setAttribute('aria-hidden', 'true');
      contextCanvas = renderer.domElement;
      contextCanvas.dataset.positionDragging = 'false';
      contextCanvas.dataset.hoveredJointGroup = '';
      contextCanvas.dataset.selectedJointVisibility = 'none';
      contextCanvas.dataset.transformHoverAxis = 'none';
      publishPatternPieceMetadata(patternPieceScene.bindings.size);
      contextCanvas.dataset.patternPieceGesture = 'idle';

      contextLostHandler = (event) => {
        event.preventDefault();
        displayedContextLost = true;
        displayedGeometryReadyRef.current = false;
        captureDisplayedGeometryRef.current = null;

        onDisplayedGeometryRef.current?.(null);
        if (!disposed) onStatusRef.current('error', 'WebGL context was lost.');
      };
      contextCanvas.addEventListener('webglcontextlost', contextLostHandler);

      const detachedTransformElement = document.createElement('div');
      transformControls = new TransformControls(camera, detachedTransformElement);
      measurementSurfaceExpandRotationPickerV9(
        transformControls as unknown as TransformControlsPickerRuntimeV9,
      );
      transformPointerAdapter = measurementSurfaceTransformControlsPointerAdapterV6(
        transformControls as unknown as TransformControlsRuntimeShapeV6,
      );
      if (transformPointerAdapter) {
        transformAnchor = new THREE.Object3D();
        transformAnchor.name = 'measurement-surface-rotation-gizmo-anchor-v6';
        transformControls.name = 'measurement-surface-rotation-gizmo-v6';
        transformControls.enabled = false;
        transformControls.visible = false;
        transformControls.setSize(0.72);
        transformControls.addEventListener('change', scheduleRender);
        transformObjectChangeHandler = () => {
          if (suppressTransformMove || !transformSession || !transformPointerAdapter) return;
          transformSession.onMove(
            THREE.MathUtils.radToDeg(transformPointerAdapter.rotationAngle()),
          );
          writeTransformDataset();
          scheduleRender();
        };
        transformControls.addEventListener('objectChange', transformObjectChangeHandler);
        scene.add(transformAnchor, transformControls);
      } else {
        transformControls.dispose();
        transformControls = null;
      }

      jointPointerHandler = (event) => {
        const editor = jointEditorRef.current;
        if (
          !editor ||
          !measurementSurfaceJointEditorEffectiveEditModeV1(editor) ||
          !renderer ||
          !controls
        )
          return;
        const gizmo = editor.rotationGizmo;
        let rotationGizmoHit = false;
        if (gizmo && transformControls?.enabled && transformPointerAdapter) {
          const transformPointer = normalizedTransformPointer(event, 0);
          if (transformPointer) {
            transformPointerAdapter.hover(transformPointer);
            rotationGizmoHit = transformPointerAdapter.activeAxis() !== null;
          }
        }
        // Resolve the thin local ring together with the enlarged 56/64 px marker target. A ring
        // keeps priority over its own marker, while another joint's position target stays whole.
        const selectedId = projectedJointMarkerId(event, editor);
        const positionTarget = editor.positionDragTargets?.find(
          ({ groupId }) => groupId === selectedId,
        );
        const pointerOwner = measurementSurfaceJointPointerOwnerV9({
          button: event.button,
          selectedMarkerId: selectedId,
          markerHasPositionTarget: positionTarget !== undefined,
          rotationGizmoAvailable:
            gizmo !== undefined &&
            transformControls?.enabled === true &&
            transformPointerAdapter !== null,
          rotationGizmoHit: measurementSurfaceRotationGizmoOwnsPointerV10({
            rotationGizmoHit,
            projectedMarkerId: selectedId,
            selectedGroupId: editor.selectedGroupId,
          }),
        });
        if (pointerOwner === 'position-drag' && selectedId && positionTarget) {
          if (positionDragSession) finishPositionDrag('cancel');
          const pivot = new THREE.Vector3(...positionTarget.pivotM);
          const planeNormal = controls.object.getWorldDirection(new THREE.Vector3()).normalize();
          positionDragSession = Object.freeze({
            pointerId: event.pointerId,
            revision: positionTarget.revision,
            plane: new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, pivot),
            onMove: positionTarget.onMove,
            onFinish: positionTarget.onFinish,
          });
          contextCanvas?.setPointerCapture(event.pointerId);
          if (contextCanvas) {
            contextCanvas.dataset.positionDragging = 'true';
            contextCanvas.style.cursor = 'grabbing';
          }
          editor.onSelectGroup(selectedId);
          positionTarget.onStart(positionTarget.pivotM);
          event.preventDefault();
          event.stopImmediatePropagation();
          scheduleRender();
          return;
        }
        if (pointerOwner === 'marker-selection' && selectedId) {
          publishJointHover(selectedId, false);
          event.preventDefault();
          event.stopImmediatePropagation();
          editor.onSelectGroup(selectedId);
          return;
        }
        if (pointerOwner === 'rotation-gizmo' && gizmo && transformPointerAdapter) {
          const transformPointer = normalizedTransformPointer(event, 0);
          if (transformPointer) {
            transformPointerAdapter.hover(transformPointer);
            transformPointerAdapter.down(transformPointer);
            if (transformControls?.dragging) {
              transformSession = Object.freeze({
                pointerId: event.pointerId,
                signature: measurementSurfaceRotationGizmoSignatureV6(gizmo),
                onMove: gizmo.onMove,
                onFinish: gizmo.onFinish,
              });
              contextCanvas?.setPointerCapture(event.pointerId);
              if (contextCanvas) contextCanvas.style.cursor = 'grabbing';
              gizmo.onStart(0);
              writeTransformDataset();
              event.preventDefault();
              event.stopImmediatePropagation();
              scheduleRender();
            }
          }
        }
      };
      jointPointerMoveHandler = (event) => {
        if (positionDragSession && event.pointerId === positionDragSession.pointerId) {
          if (!camera) return;
          const pointer = normalizedTransformPointer(event, -1);
          if (!pointer) return;
          const target = new THREE.Vector3();
          const raycaster = new THREE.Raycaster();
          raycaster.setFromCamera(new THREE.Vector2(pointer.x, pointer.y), camera);
          if (raycaster.ray.intersectPlane(positionDragSession.plane, target)) {
            positionDragSession.onMove([target.x, target.y, target.z]);
            event.preventDefault();
            event.stopImmediatePropagation();
            scheduleRender();
          }
          return;
        }
        if (transformSession && event.pointerId === transformSession.pointerId) {
          const pointer = normalizedTransformPointer(event, -1);
          if (!pointer) return;
          transformPointerAdapter?.move(pointer);
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        const editor = jointEditorRef.current;
        if (!editor || !measurementSurfaceJointEditorEffectiveEditModeV1(editor)) {
          publishJointHover(null, false);
          return;
        }
        const hoveredId = projectedJointMarkerId(event, editor);
        if (transformControls?.enabled && transformPointerAdapter) {
          const pointer = normalizedTransformPointer(event, -1);
          if (pointer) {
            transformPointerAdapter.hover(pointer);
            const axis = transformPointerAdapter.activeAxis();
            if (
              axis &&
              measurementSurfaceRotationGizmoOwnsPointerV10({
                rotationGizmoHit: true,
                projectedMarkerId: hoveredId,
                selectedGroupId: editor.selectedGroupId,
              })
            ) {
              publishJointHover(null, false);
              if (contextCanvas) {
                contextCanvas.dataset.transformHoverAxis = axis;
                contextCanvas.style.cursor = 'grab';
              }
              scheduleRender();
              return;
            }
          }
        }
        const hoveredPositionTarget = editor.positionDragTargets?.some(
          ({ groupId }) => groupId === hoveredId,
        );
        publishJointHover(hoveredId, hoveredPositionTarget === true);
        if (contextCanvas) {
          contextCanvas.dataset.transformHoverAxis = 'none';
        }
      };
      jointPointerFinishHandler = (event) => {
        if (positionDragSession && event.pointerId === positionDragSession.pointerId) {
          finishPositionDrag('commit');
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (!transformSession || event.pointerId !== transformSession.pointerId) return;
        finishRotationGizmo('commit');
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      jointPointerCancelHandler = (event) => {
        if (positionDragSession && event.pointerId === positionDragSession.pointerId) {
          finishPositionDrag('cancel');
          return;
        }
        if (!transformSession || event.pointerId !== transformSession.pointerId) return;
        finishRotationGizmo('cancel');
      };
      jointLostPointerCaptureHandler = (event) => {
        if (positionDragSession && event.pointerId === positionDragSession.pointerId) {
          finishPositionDrag('cancel');
          return;
        }
        if (!transformSession || event.pointerId !== transformSession.pointerId) return;
        finishRotationGizmo('cancel');
      };
      rotationEscapeHandler = (event) => {
        if (event.key !== 'Escape' || (!transformSession && !positionDragSession)) return;
        event.preventDefault();
        if (positionDragSession) finishPositionDrag('cancel');
        else finishRotationGizmo('cancel');
      };
      rotationBlurHandler = () => {
        finishClothGrab();
        releaseClothSlider();
        finishRotationGizmo('cancel');
        finishPositionDrag('cancel');
        if (patternPieceGesture?.physical) finishPatternPieceGesture('cancel');
      };
      rotationVisibilityHandler = () => {
        if (document.visibilityState === 'hidden') {
          finishClothGrab();
          releaseClothSlider();
          finishRotationGizmo('cancel');
          finishPositionDrag('cancel');
          if (patternPieceGesture?.physical) finishPatternPieceGesture('cancel');
        }
      };
      jointPointerLeaveHandler = () => {
        if (transformSession || positionDragSession) return;
        publishJointHover(null, false);
        if (transformControls) transformControls.axis = null;
        if (contextCanvas) contextCanvas.dataset.transformHoverAxis = 'none';
      };
      contextCanvas.addEventListener('pointerdown', jointPointerHandler);
      contextCanvas.addEventListener('pointermove', jointPointerMoveHandler);
      contextCanvas.addEventListener('pointerup', jointPointerFinishHandler);
      contextCanvas.addEventListener('pointercancel', jointPointerCancelHandler);
      contextCanvas.addEventListener('lostpointercapture', jointLostPointerCaptureHandler);
      contextCanvas.addEventListener('pointerleave', jointPointerLeaveHandler);
      window.addEventListener('keydown', rotationEscapeHandler);
      window.addEventListener('blur', rotationBlurHandler);
      document.addEventListener('visibilitychange', rotationVisibilityHandler);

      function projectClothSlider(event: PointerEvent, slide: MeasurementSurfaceClothButtonV1) {
        const path = slide.slidePath;
        if (!camera || !path?.length || !contextCanvas) return;
        const bounds = contextCanvas.getBoundingClientRect();
        const point = new THREE.Vector3();
        const projected = path.map(({ positionM, fraction, span }) => {
          point.set(...positionM).project(camera!);
          return {
            x: bounds.left + ((point.x + 1) * bounds.width) / 2,
            y: bounds.top + ((1 - point.y) * bounds.height) / 2,
            fraction,
            span,
          };
        });
        return pickClothSliderTarget(projected, event.clientX, event.clientY);
      }

      function interestInButton(event: PointerEvent) {
        if (
          !event.isPrimary ||
          !interactive ||
          (!mountedCloth?.onActivateButton && !mountedCloth?.onSlideButton) ||
          !mountedCloth.isCurrent() ||
          !acceptedClothButtons?.visible
        )
          return;
        const ray = clothPointerRay(event, event.button);
        const hit = ray
          ?.intersectObject(acceptedClothButtons)
          .find(({ instanceId }) => instanceId !== undefined && !detailedButtons.has(instanceId));
        const detail = detailedButtons.size
          ? ray?.intersectObject(detailedButtonLayer, true)[0]
          : undefined;
        const index =
          detail && (!hit || detail.distance < hit.distance)
            ? detail.object.parent?.userData.buttonIndex
            : hit?.instanceId;
        const exact = typeof index === 'number' ? mountedCloth.buttons?.[index] : undefined;
        const touch = event.pointerType === 'touch';
        if (exact || (!touch && !mountedCloth.onSlideButton) || !camera || !contextCanvas)
          return exact;
        const bounds = contextCanvas.getBoundingClientRect();
        const point = new THREE.Vector3();
        let best: MeasurementSurfaceClothButtonV1 | undefined;
        let minimum = touch ? 18 : 9;
        for (const candidate of mountedCloth.buttons ?? []) {
          const slider = mountedCloth.onSlideButton && candidate.slidePath?.length;
          if (!slider && !(touch && mountedCloth.onActivateButton && candidate.id)) continue;
          point.set(...candidate.positionM).project(camera);
          if (point.z < -1 || point.z > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1)
            continue;
          const x = bounds.left + ((point.x + 1) * bounds.width) / 2;
          const y = bounds.top + ((1 - point.y) * bounds.height) / 2;
          const distance = Math.hypot(event.clientX - x, event.clientY - y);
          if (distance < minimum) {
            // A larger touch target must not pick a button on the other side of the garment.
            if (touch) {
              const probe = new THREE.Raycaster();
              probe.setFromCamera(new THREE.Vector2(point.x, point.y), camera);
              probe.far = Math.max(0, probe.ray.origin.distanceTo(point.set(...candidate.positionM)) -
                Math.max(candidate.radiusM, 0.003));
              if ((surface?.visible && probe.intersectObject(surface, false).length) ||
                  (acceptedClothMesh?.visible && probe.intersectObject(acceptedClothMesh, false).length))
                continue;
            }
            minimum = distance;
            best = candidate;
          }
        }
        return best;
      }

      patternPiecePointerDownHandler = (event) => {
        // Leave the complete gesture to OrbitControls, including starts on cloth or hardware.
        if (contextCanvas?.closest('[data-camera-only="true"]')) return;
        if (event.button !== 0 || event.altKey || !camera || patternPieceGesture)
          return;
        const touch = event.pointerType === 'touch';
        // Let OrbitControls register both ends of a touch. Only a one-finger move
        // belongs to the garment. A second finger hands the gesture to the camera.
        if (touch && !event.isPrimary && mountedCloth) {
          cancelClothTouch();
          return;
        }
        if (activeClothGrab || acceptedClothPointer?.slide) return;
        const hardware = interestInButton(event);
        if (hardware && mountedCloth) {
          const slide = hardware.slidePath && mountedCloth.onSlideButton ? hardware : undefined;
          acceptedClothPointer = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            frame: mountedCloth,
            touch,
            buttonId: hardware.id,
            slide,
          };
          if (slide) {
            if (!touch && controls) controls.enabled = false;
            contextCanvas?.setPointerCapture(event.pointerId);
            if (contextCanvas) {
              contextCanvas.style.cursor = 'grabbing';
              if (slide.id) contextCanvas.dataset.clothSlider = slide.id;
            }
            event.preventDefault();
            if (!touch) event.stopImmediatePropagation();
          }
          // A slider owns the drag. On other hardware a click activates
          // the button, while dragging pulls the fabric immediately below.
          if (slide || !hardware.id) return;
        }
        if (
          event.isPrimary &&
          interactive &&
          mountedCloth?.grab &&
          mountedCloth.grab.canBegin?.() !== false &&
          mountedCloth.isCurrent() &&
          acceptedClothMesh?.visible
        ) {
          const raycaster = clothPointerRay(event, event.button);
          const hit =
            raycaster &&
            pickMeasurementSurfaceAcceptedClothPointV1(
              raycaster,
              acceptedClothMesh,
              surface,
              mountedCloth,
            );
          const range =
            hit &&
            mountedCloth.onSelectPatternPiece &&
            mountedCloth.ranges.find(
              ({ triangleOffset, triangleCount }) =>
                hit.triangleIndex >= triangleOffset &&
                hit.triangleIndex < triangleOffset + triangleCount,
            );
          const clickPieceId = range
            ? range.sourcePiece?.pieceId ?? range.patternPieceId
            : undefined;
          const clickButtonId = hardware?.id;
          const pending = touch || clickButtonId || clickPieceId;
          if (
            hit &&
            raycaster &&
            (pending || mountedCloth.grab.begin(raycaster.ray, hit.triangleIndex))
          ) {
            acceptedClothPointer = null;
            activeClothGrab = {
              pointerId: event.pointerId,
              grab: mountedCloth.grab,
              touch,
              x: event.clientX,
              y: event.clientY,
              clickPieceId,
              clickButtonId,
              pendingRay: pending ? raycaster.ray.clone() : undefined,
              triangleIndex: hit.triangleIndex,
            };
            if (!touch && controls) controls.enabled = false;
            contextCanvas?.setPointerCapture(event.pointerId);
            if (contextCanvas && !activeClothGrab.pendingRay) {
              contextCanvas.dataset.clothGrabActive = 'true';
              contextCanvas.style.cursor = 'grabbing';
            }
            event.preventDefault();
            if (!touch) event.stopImmediatePropagation();
            return;
          }
        }
        if (hardware) return;
        if (
          event.isPrimary &&
          interactive &&
          (mountedCloth?.onSelectPiece ||
            mountedCloth?.onSelectPatternPiece ||
            mountedCloth?.onMeasurePoint) &&
          mountedCloth === resolveMeasurementSurfaceAcceptedClothV1(acceptedClothRef.current) &&
          mountedCloth.isCurrent()
        ) {
          acceptedClothPointer = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            frame: mountedCloth,
            touch,
          };
          return;
        }
        if (mountedPatternPieceKey !== patternPieceOverlayRenderKeyRef.current) return;
        const binding = patternPieceHit(event);
        if (!binding) return;
        const overlay = patternPieceOverlayRef.current;
        const tool = overlay?.tool ?? 'select';
        const placed = binding.piece.physicalPlacement !== undefined;
        if (placed && (!interactive || !event.isPrimary)) return;
        const physical = placed ? overlay?.physicalPlacement : undefined;
        const onPhysicalEdit = tool !== 'select' ? physical?.onEdit : undefined;
        if (placed && !onPhysicalEdit)
          overlay?.onSelectPiece?.(binding.piece, { toggle: event.shiftKey });
        const rotateGroup = !placed
          ? measurementSurfaceRotationGroupForHitV1(overlay, binding.piece.pieceKey)
          : undefined;
        const group =
          rotateGroup || placed
            ? undefined
            : focusMeasurementSurfacePatternHitV1(overlay, binding.piece);
        const onTransform = placed ? undefined : overlay?.onTransformPiece;
        if (
          tool === 'select' ||
          (!onPhysicalEdit && (!onTransform || (!binding.piece.selected && !group && !rotateGroup)))
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          scheduleRender();
          return;
        }
        const dragPlane = rotateGroup
          ? 'xy'
          : tool === 'translate'
            ? overlay?.dragPlane ?? 'view'
            : 'view';
        const plane = measurementSurfacePatternDragPlaneV1(
          dragPlane,
          camera,
          binding.anchor.position,
        );
        const pointer = normalizedTransformPointer(event, event.button);
        if (!pointer) return;
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(pointer.x, pointer.y), camera);
        const startPoint = measurementSurfacePatternDragIntersectionV1(
          raycaster.ray,
          plane,
          camera,
        );
        if (!startPoint) return;
        const bindings = runtimeRef.current?.patternPieceBindings;
        const groupMove =
          group && bindings ? captureMeasurementSurfaceTranslationGroupV1(group, bindings) : null;
        const groupRotation =
          rotateGroup && bindings
            ? captureMeasurementSurfaceRotationGroupV1(
                rotateGroup,
                bindings,
                binding.piece.pieceKey,
                startPoint,
              )
            : null;
        if ((group && !groupMove) || (rotateGroup && !groupRotation)) return;
        patternPieceGesture = Object.freeze({
          pointerId: event.pointerId,
          overlayKey: mountedPatternPieceKey,
          onTransform,
          physical:
            onPhysicalEdit && physical
              ? {
                  onEdit: onPhysicalEdit,
                  rotationAxis: tool === 'rotate' && event.shiftKey ? 'Z' : physical.rotationAxis,
                  requestedRotationAxis: physical.rotationAxis,
                  startClientX: event.clientX,
                  startClientY: event.clientY,
                  startOrientation: binding.content.quaternion.clone(),
                  depthDragUp:
                    tool === 'translate' && dragPlane === 'view' && (event.shiftKey || physical.depthDrag)
                      ? new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
                      : undefined,
                  degrees: 0,
                  moved: false,
                }
              : null,
          binding,
          tool,
          groupMove,
          groupRotation,
          dragPlane,
          plane,
          startPoint,
          startPosition: binding.anchor.position.clone(),
          startAngle: pointerAngleAroundPatternPiece(event, binding),
          startRotation: binding.content.rotation.z,
        });
        if (controls) controls.enabled = false;
        contextCanvas?.setPointerCapture(event.pointerId);
        if (contextCanvas) {
          contextCanvas.dataset.patternPieceGesture = tool;
          contextCanvas.style.cursor = tool === 'translate' ? 'grabbing' : 'crosshair';
        }
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      patternPiecePointerMoveHandler = (event) => {
        if (activeClothGrab?.pointerId === event.pointerId) {
          const action = activeClothGrab;
          event.preventDefault();
          event.stopImmediatePropagation();
          if (
            action.pendingRay &&
            Math.hypot(event.clientX - action.x, event.clientY - action.y) <= clothSlop(event)
          )
            return;
          if (action.pendingRay) {
            action.clickPieceId = undefined;
            action.clickButtonId = undefined;
            if (!action.grab.begin(action.pendingRay, action.triangleIndex)) {
              finishClothGrab();
              return;
            }
            action.pendingRay = undefined;
            if (contextCanvas) {
              contextCanvas.dataset.clothGrabActive = 'true';
              contextCanvas.style.cursor = 'grabbing';
            }
          }
          const raycaster = clothPointerRay(event, -1);
          if (raycaster) action.grab.move(raycaster.ray);
          return;
        }
        if (acceptedClothPointer?.id === event.pointerId && acceptedClothPointer.slide) {
          const { x, y, slide } = acceptedClothPointer;
          const current = findClothSlider(slide);
          const moved = Math.hypot(event.clientX - x, event.clientY - y) > clothSlop(event);
          const target = moved && current ? projectClothSlider(event, current.button) : undefined;
          if (current && target) {
            acceptedClothPointer.sliderTarget = target;
            if (contextCanvas) contextCanvas.dataset.clothSliderFraction = String(target.fraction);
            writeClothButtonPose(
              {
                ...current.button,
                ...sampleClothSlider(current.button, target.fraction, target.span),
              },
              current.index,
            );
            scheduleRender();
          } else if (current && acceptedClothPointer.sliderTarget) {
            acceptedClothPointer.sliderTarget = undefined;
            if (contextCanvas) delete contextCanvas.dataset.clothSliderFraction;
            writeClothButtonPose(current.button, current.index);
            scheduleRender();
          }
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        trackAcceptedClothPointer(event);
        const gesture = patternPieceGesture;
        if (!gesture || gesture.pointerId !== event.pointerId || !camera) return;
        if (!isPatternPieceGestureCurrent(gesture)) {
          finishPatternPieceGesture('cancel');
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (gesture.physical) {
          const physical = gesture.physical;
          const dx = event.clientX - physical.startClientX;
          const dy = event.clientY - physical.startClientY;
          if (!physical.moved && Math.hypot(dx, dy) < 4) return;
          physical.moved = true;
          if (gesture.tool === 'rotate') {
            physical.degrees = measurementSurfacePhysicalRotationDegreesV1(
              physical.rotationAxis,
              dx,
              dy,
            );
            rotateMeasurementSurfacePhysicalPieceV1(
              physical.startOrientation,
              physical.rotationAxis,
              physical.degrees,
              gesture.binding.content.quaternion,
            );
            scheduleRender();
            return;
          }
        }
        if (gesture.tool === 'translate' || gesture.groupRotation) {
          const pointer = normalizedTransformPointer(event, -1);
          if (!pointer) return;
          const raycaster = new THREE.Raycaster();
          raycaster.setFromCamera(new THREE.Vector2(pointer.x, pointer.y), camera);
          if (gesture.groupRotation) {
            const point = measurementSurfacePatternDragIntersectionV1(
              raycaster.ray,
              gesture.plane,
              camera,
            );
            if (point) gesture.groupRotation.preview(point);
          } else {
            measurementSurfaceMovePatternOnPlaneV1(
              raycaster.ray,
              camera,
              gesture,
              gesture.binding.anchor.position,
              gesture.physical?.depthDragUp,
            );
            gesture.groupMove?.preview(
              gesture.binding.anchor.position.clone().sub(gesture.startPosition),
            );
          }
        } else {
          const angle = pointerAngleAroundPatternPiece(event, gesture.binding);
          gesture.binding.content.rotation.z = gesture.startRotation + (angle - gesture.startAngle);
        }
        scheduleRender();
      };
      patternPiecePointerFinishHandler = (event) => {
        if (activeClothGrab?.pointerId === event.pointerId) {
          const { clickPieceId, clickButtonId, x, y } = activeClothGrab;
          finishClothGrab();
          if (event.type === 'pointerup' && Math.hypot(event.clientX - x, event.clientY - y) <= clothSlop(event)) {
            if (clickButtonId) {
              if (interestInButton(event)?.id === clickButtonId)
                mountedCloth?.onActivateButton?.(clickButtonId);
            } else if (clickPieceId) mountedCloth?.onSelectPatternPiece?.(clickPieceId);
          }
          event.preventDefault();
          if (event.pointerType !== 'touch') event.stopImmediatePropagation();
          return;
        }
        if (acceptedClothPointer?.id === event.pointerId) {
          const sliding = acceptedClothPointer.slide;
          if (sliding) {
            const { x, y } = acceptedClothPointer;
            const current = findClothSlider(sliding);
            const fraction =
              event.type === 'pointerup' &&
              current &&
              Math.hypot(event.clientX - x, event.clientY - y) > clothSlop(event)
                ? projectClothSlider(event, current.button)?.fraction
                : undefined;
            releaseClothSlider();
            event.preventDefault();
            if (event.pointerType !== 'touch') event.stopImmediatePropagation();
            if (event.type === 'pointerup' && current && sliding.id && mountedCloth?.isCurrent()) {
              if (fraction !== undefined) mountedCloth.onSlideButton?.(sliding.id, fraction);
              else mountedCloth.onActivateButton?.(sliding.id);
            }
            return;
          }
          const captured = trackAcceptedClothPointer(event);
          acceptedClothPointer = null;
          if (
            event.type !== 'pointerup' ||
            !captured ||
            !camera ||
            !acceptedClothMesh ||
            !mountedCloth ||
            mountedCloth !== resolveMeasurementSurfaceAcceptedClothV1(acceptedClothRef.current) ||
            (!captured.buttonId && !sameAcceptedClothFrame(captured.frame, mountedCloth)) ||
            captured.frame.onMeasurePoint !== mountedCloth.onMeasurePoint
          )
            return;
          const buttonId = interestInButton(event)?.id;
          if (captured.buttonId && captured.buttonId !== buttonId) return;
          if (buttonId && mountedCloth.onActivateButton) {
            mountedCloth.onActivateButton(buttonId);
            return;
          }
          const point = normalizedTransformPointer(event, event.button);
          if (!point || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return;
          camera.updateMatrixWorld();
          const raycaster = new THREE.Raycaster();
          raycaster.setFromCamera(new THREE.Vector2(point.x, point.y), camera);
          if (mountedCloth.onMeasurePoint) {
            const hit = pickMeasurementSurfaceAcceptedClothPointV1(
              raycaster,
              acceptedClothMesh,
              surface,
              mountedCloth,
            );
            if (hit) mountedCloth.onMeasurePoint(hit);
            else if (mountedCloth.onMeasureMiss) mountedCloth.onMeasureMiss();
            else mountedCloth.fitMap?.onMiss?.();
            return;
          }
          if (mountedCloth.onSelectPatternPiece) {
            const triangle = intersectAcceptedCloth(
              raycaster,
              acceptedClothMesh,
              surface,
              mountedCloth,
            )?.faceIndex;
            const range =
              triangle == null
                ? undefined
                : mountedCloth.ranges.find(
                    ({ triangleOffset, triangleCount }) =>
                      triangle >= triangleOffset && triangle < triangleOffset + triangleCount,
                  );
            const id = range?.sourcePiece?.pieceId ?? range?.patternPieceId;
            if (id) mountedCloth.onSelectPatternPiece(id);
            return;
          }
          const piece = pickMeasurementSurfaceAcceptedClothPieceV1(
            raycaster,
            acceptedClothMesh,
            surface,
            mountedCloth,
          );
          if (piece) mountedCloth.onSelectPiece?.(piece);
          return;
        }
        if (!patternPieceGesture || patternPieceGesture.pointerId !== event.pointerId) return;
        if (patternPieceGesture.physical && event.type === 'pointerup')
          patternPiecePointerMoveHandler?.(event);
        event.preventDefault();
        event.stopImmediatePropagation();
        finishPatternPieceGesture(event.type === 'pointerup' ? 'commit' : 'cancel');
      };
      const captureSlider = { capture: true, signal: clothSliderEvents.signal };
      contextCanvas.addEventListener(
        'pointerdown',
        (event) => {
          if (
            event.button === 0 &&
            !event.altKey &&
            mountedCloth?.onSlideButton &&
            interestInButton(event)?.slidePath
          )
            patternPiecePointerDownHandler?.(event);
        },
        captureSlider,
      );
      contextCanvas.addEventListener(
        'pointermove',
        (event) => {
          if (acceptedClothPointer?.slide) patternPiecePointerMoveHandler?.(event);
        },
        captureSlider,
      );
      for (const type of ['pointerup', 'pointercancel'] as const) {
        contextCanvas.addEventListener(
          type,
          (event) => {
            if (acceptedClothPointer?.slide) patternPiecePointerFinishHandler?.(event);
          },
          captureSlider,
        );
      }
      contextCanvas.addEventListener('pointerdown', patternPiecePointerDownHandler);
      contextCanvas.addEventListener('pointermove', patternPiecePointerMoveHandler);
      contextCanvas.addEventListener('pointerup', patternPiecePointerFinishHandler);
      contextCanvas.addEventListener('pointercancel', patternPiecePointerFinishHandler);
      contextCanvas.addEventListener('lostpointercapture', patternPiecePointerFinishHandler);
      window.addEventListener('keydown', cancelPatternPieceOnEscape, true);

      // Stage-specific pointer handlers get the event before the orbit controller.
      removeOrbitPointerGuard = bindMeasurementSurfaceOrbitPointersV1(
        renderer.domElement,
        () => controls?.enabled === true,
      );
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enabled = interactive;
      controls.enableDamping = false;
      controls.enablePan = true;
      controls.minDistance = radius * 1.15;
      controls.maxDistance = radius * 12;
      controls.target.copy(center);

      const fit = (direction?: THREE.Vector3, target = center, targetRadius = radius) => {
        if (!renderer || !controls || !camera) return;
        const width = Math.max(host.clientWidth, 1);
        const height = Math.max(host.clientHeight, 1);
        const pixelRatio = measurementSurfaceDrawingBufferPixelRatioV1(
          width,
          height,
          window.devicePixelRatio || 1,
          measurementGuidePresentation === 'capture'
            ? MEASUREMENT_SURFACE_CAPTURE_MAX_DRAWING_BUFFER_PIXELS_V1
            : appearanceRef.current?.pixelBudget ??
                MEASUREMENT_SURFACE_MAX_DRAWING_BUFFER_PIXELS_V1,
        );
        const aspect = width / height;
        camera.aspect = aspect;
        const verticalFov = THREE.MathUtils.degToRad(camera.fov);
        const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
        const distance = (targetRadius / Math.sin(Math.min(verticalFov, horizontalFov) / 2)) * 1.12;
        const viewDirection =
          direction ?? camera.position.clone().sub(target).normalize().multiplyScalar(1);
        if (viewDirection.lengthSq() === 0) viewDirection.set(0, 0, 1);
        camera.up.set(0, 1, 0);
        camera.position.copy(target).add(viewDirection.normalize().multiplyScalar(distance));
        camera.near = Math.max(distance / 1000, 0.001);
        camera.far = distance * 100;
        camera.updateProjectionMatrix();
        resizeMeasurementSurfaceRendererIfNeededV1(
          renderer,
          rendererSize,
          width,
          height,
          pixelRatio,
        );
        controls.target.copy(target);
        controls.update();
        scheduleRender();
      };

      focusMeasurementGuideFrame = (layer: THREE.Group) => {
        const guideBox = new THREE.Box3().setFromObject(layer);
        const guideSphere = guideBox.getBoundingSphere(new THREE.Sphere());
        if (guideSphere.radius <= 0 || !bodyRadius) return;
        const focusRadius = Math.max(guideSphere.radius * 4, bodyRadius * 0.42);
        const direction =
          viewPresetRef.current === 'front'
            ? new THREE.Vector3(0.32, 0.03, 1).normalize()
            : directionForView(viewPresetRef.current);
        fit(direction, guideSphere.center, focusRadius);
      };

      const resize = () => {
        if (!renderer || !controls || !camera) return;
        const width = Math.max(host.clientWidth, 1);
        const height = Math.max(host.clientHeight, 1);
        const pixelRatio = measurementSurfaceDrawingBufferPixelRatioV1(
          width,
          height,
          window.devicePixelRatio || 1,
          measurementGuidePresentation === 'capture'
            ? MEASUREMENT_SURFACE_CAPTURE_MAX_DRAWING_BUFFER_PIXELS_V1
            : appearanceRef.current?.pixelBudget ??
                MEASUREMENT_SURFACE_MAX_DRAWING_BUFFER_PIXELS_V1,
        );
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        resizeMeasurementSurfaceRendererIfNeededV1(
          renderer,
          rendererSize,
          width,
          height,
          pixelRatio,
        );
        controls.update();
        scheduleRender();
      };

      let pieceFocusMinDistance: number | undefined;
      const applyView = (view: MeasurementSurfaceViewPreset) => {
        pieceFocusMinDistance = undefined;
        if (controls && !beforeInspectionRef.current) controls.minDistance = radius * 1.15;
        renderer?.domElement.setAttribute('data-view-preset', view);
        fit(directionForView(view));
      };

      const resetView = (view: MeasurementSurfaceViewPreset) => {
        finishPatternPieceGesture('cancel');
        releaseGuideCamera();
        applyView(view);
      };

      const focusPieces = (ids: readonly string[]) => {
        if (!ids.length || !camera || !controls) return false;
        const bounds = new THREE.Box3();
        const pieceIds = new Set(ids);
        const cloth = resolveMeasurementSurfaceAcceptedClothV1(acceptedClothRef.current);
        if (!cloth && patternPieceLayer?.visible) {
          for (const { piece, content } of runtimeRef.current?.patternPieceBindings.values() ??
            []) {
            if (pieceIds.has(piece.pieceId)) bounds.expandByObject(content, true);
          }
        }
        const visibleRanges = cloth?.ranges.filter(({ visible }) => visible !== false);
        const selectedRanges = visibleRanges?.filter(({ sourcePiece, patternPieceId }) => {
          const id = sourcePiece?.pieceId ?? patternPieceId;
          return id !== undefined && pieceIds.has(id);
        });
        if (cloth && selectedRanges) {
          const point = new THREE.Vector3();
          for (const { triangleOffset, triangleCount } of selectedRanges) {
            const end = (triangleOffset + triangleCount) * 9;
            for (let i = triangleOffset * 9; i < end; i += 3)
              bounds.expandByPoint(point.fromArray(cloth.positionsM, i));
          }
        }
        if (bounds.isEmpty()) return false;
        const sphere = bounds.getBoundingSphere(new THREE.Sphere());
        if (sphere.radius <= 0) return false;
        releaseGuideCamera();
        const direction = camera.position.clone().sub(controls.target).normalize();
        if (
          cloth?.highlightedPatternPieceIds &&
          selectedRanges?.length &&
          selectedRanges.length !== visibleRanges?.length &&
          acceptedClothMesh?.visible
        ) {
          const outward = sphere.center.clone().sub(center);
          outward.y = 0;
          // A front-facing close-up cannot show a piece on the back of the body.
          // Keep the orbit angle unless it faces away from the selected piece.
          if (outward.lengthSq() > 0.035 ** 2 && direction.dot(outward.normalize()) < -0.3)
            direction.set(outward.x, direction.y, outward.z).normalize();
        }
        if (!beforeInspectionRef.current) {
          pieceFocusMinDistance = Math.min(radius * 1.15, sphere.radius * 0.75);
          controls.minDistance = pieceFocusMinDistance;
        }
        fit(direction, sphere.center, sphere.radius);
        return true;
      };

      const syncSceneryVisibility = () => {
        const { showBody, showStage } = visibilityRef.current;
        const appearance = appearanceRef.current;
        const {
          wireframe,
          normals: showNormals,
          landmarks: showLandmarks,
          sectionPlanes: showSections,
        } = overlaysRef.current;
        // Keep the accepted geometry buffer installed for the active body observer.
        if (surface) surface.visible = showBody;
        wire.visible = showBody && wireframe;
        if (normals) normals.visible = showBody && showNormals;
        if (landmarks) landmarks.visible = showBody && showLandmarks;
        if (sectionPlanes) sectionPlanes.visible = showBody && showSections;
        if (grid) grid.visible = showStage;
        if (appearance) {
          if (scene)
            scene.background = new THREE.Color(
              appearance.visibleBackground
                ? appearance.backgroundColor ?? cssColor('--color-pageBg')
                : cssColor('--color-pageBg'),
            );
          surfaceMaterial?.color.set(appearance.bodyColor ?? cssColor('--color-bgColor'));
          [ambientLight.intensity, keyLight.intensity, rimLight.intensity] =
            appearance.lighting ?? [2.25, 2.4, 1.05];
          // None and Flat have no directional contribution or layer shadows.
          for (const light of shadowLights)
            if (light !== keyLight) light.shadow.radius = rimLight.intensity ? 0 : 1;
          if (acceptedClothMesh && acceptedClothMesh.visible !== appearance.visibleDesign)
            refreshClothShadows();
          for (const object of [
            patternPieceLayer,
            acceptedClothMesh,
            acceptedClothInternalLines,
            acceptedClothStitches,
            acceptedClothButtons,
            detailedButtonLayer,
            zipperLayer,
          ])
            if (object) object.visible = appearance.visibleDesign;
          acceptedClothLabels.forEach((label) => {
            label.visible = appearance.visibleDesign;
          });
          resize();
        }
        canvas.dataset.bodyVisible = String(showBody);
        canvas.dataset.stageVisible = String(showStage);
        scheduleRender();
      };

      const captureWorkbenchImage: MeasurementSurfaceWorkbenchCaptureV1 = async ({
        view,
        size: pixels,
        format,
        includeBody,
        includeBackground,
      }) => {
        if (!renderer || !scene || renderer.getContext().isContextLost())
          throw new Error('Open the 3D workspace to export images.');
        const inspectionCloth = acceptedClothRef.current;
        const exportCloth = exportClothRef.current;
        if (exportCloth) acceptedClothRef.current = exportCloth;
        let exportPatternLayer: THREE.Group | null = null;
        try {
          applyAcceptedCloth();
          const overlay = patternPieceOverlayRef.current;
          if (!acceptedClothMesh && overlay?.pieces.some(({ selected }) => selected)) {
            exportPatternLayer = createPatternPieceLayerV1(
              {
                ...overlay,
                pieces: overlay.pieces.map((piece) => ({ ...piece, selected: false })),
                tool: 'select',
                rotationGroup: undefined,
                translationGroup: undefined,
              },
              center,
              bodyGeometryRadius,
            ).layer;
          }
          const garment = acceptedClothMesh ?? exportPatternLayer ?? patternPieceLayer;
          if (!garment) throw new Error('There is no garment to export.');

          const captured = new THREE.Scene();
          captured.background = includeBackground
            ? scene.background
            : format === 'jpg'
              ? new THREE.Color(0xffffff)
              : null;
          const bounds = new THREE.Box3().setFromObject(garment);
          if (includeBody && surface) bounds.expandByObject(surface);
          if (bounds.isEmpty())
            throw new Error('There is no displayed garment geometry to export.');
          for (const light of scene.children)
            if (light instanceof THREE.Light) captured.add(light.clone());
          const visibleGarment = garment.clone();
          visibleGarment.visible = true;
          captured.add(visibleGarment);
          if (acceptedClothButtons) captured.add(acceptedClothButtons.clone());
          if (detailedButtons.size) captured.add(detailedButtonLayer.clone());
          if (acceptedClothZippers.size) captured.add(zipperLayer.clone());
          if (includeBody && surface) {
            const bodyMesh = surface.clone();
            bodyMesh.visible = true;
            captured.add(bodyMesh);
          }

          const sphere = bounds.getBoundingSphere(new THREE.Sphere());
          const camera = new THREE.PerspectiveCamera(32, 1, 0.001, 100);
          const direction =
            view === 'left'
              ? new THREE.Vector3(-1, 0, 0)
              : directionForView(view === 'right' ? 'side' : view);
          camera.position
            .copy(sphere.center)
            .addScaledVector(direction, Math.max(sphere.radius, 0.05) * 4.12);
          camera.lookAt(sphere.center);

          const target = new THREE.WebGLRenderTarget(pixels, pixels, { samples: 4 });
          target.texture.colorSpace = renderer.outputColorSpace;
          const previous = renderer.getRenderTarget();
          const clearColor = renderer.getClearColor(new THREE.Color());
          const clearAlpha = renderer.getClearAlpha();
          const rgba = new Uint8Array(pixels * pixels * 4);
          try {
            renderer.setRenderTarget(target);
            renderer.setClearColor(0, 0);
            renderer.clear();
            renderer.render(captured, camera);
            renderer.readRenderTargetPixels(target, 0, 0, pixels, pixels, rgba);
          } finally {
            renderer.setRenderTarget(previous);
            renderer.setClearColor(clearColor, clearAlpha);
            target.dispose();
          }

          const output = document.createElement('canvas');
          output.width = pixels;
          output.height = pixels;
          const context = output.getContext('2d');
          if (!context) throw new Error('Could not prepare the exported image.');
          const data = context.createImageData(pixels, pixels);
          const stride = pixels * 4;
          for (let row = 0; row < pixels; row++) {
            const source = (pixels - row - 1) * stride;
            data.data.set(rgba.subarray(source, source + stride), row * stride);
          }
          context.putImageData(data, 0, 0);
          const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
          return new Promise<Blob>((resolve, reject) =>
            output.toBlob(
              (blob) =>
                blob ? resolve(blob) : reject(new Error('Could not encode the exported image.')),
              mime,
              0.94,
            ),
          );
        } finally {
          disposePatternPieceLayerV1(exportPatternLayer);
          if (exportCloth) {
            acceptedClothRef.current = inspectionCloth;
            syncAcceptedCloth();
          }
        }
      };

      const restoreCamera = (state: MeasurementSurfaceCameraStateV10) => {
        if (!renderer || !controls || !camera) return;
        const restored = measurementSurfaceRestoreCameraV10({
          state,
          centerM: center.toArray() as [number, number, number],
          radiusM: radius,
        });
        camera.position.set(...restored.positionM);
        camera.up.set(...restored.up);
        controls.target.set(...restored.targetM);
        camera.near = Math.max((state.distanceRadius * radius) / 1000, 0.001);
        camera.far = state.distanceRadius * radius * 100;
        camera.updateProjectionMatrix();
        controls.update();
        renderer.domElement.dataset.viewPreset = state.viewPreset;
        scheduleRender();
      };

      const inspectRegion = (target: MeasurementSurfaceInspectionCameraV1 | undefined) => {
        if (!target) {
          const previous = beforeInspectionRef.current;
          beforeInspectionRef.current = null;
          delete canvas.dataset.insideView;
          if (controls && inspectionMinDistanceRef.current !== undefined)
            controls.minDistance = inspectionMinDistanceRef.current;
          inspectionMinDistanceRef.current = undefined;
          if (previous) restoreCamera(previous);
          return;
        }
        finishPatternPieceGesture('cancel');
        if (!beforeInspectionRef.current) {
          releaseGuideCamera();
          beforeInspectionRef.current = snapshotStageCamera();
        }
        if (controls) {
          inspectionMinDistanceRef.current ??= controls.minDistance;
          controls.minDistance = Math.max(0.012, target.radiusM * 0.25);
        }
        canvas.dataset.insideView = 'true';
        fit(
          new THREE.Vector3(...target.direction),
          new THREE.Vector3(...target.centerM),
          target.radiusM,
        );
      };

      // Only a new body shape needs a new estimate. Cloth frames, pulls and
      // camera motion reuse the values on the same display geometry.
      let shadedVersion = -1;
      const updateMannequinShade = () => {
        if (!surface?.receiveShadow || !geometry?.index) return;
        const position = geometry.getAttribute('position');
        if (!(position instanceof THREE.BufferAttribute) || shadedVersion === position.version)
          return;
        const shade = geometry.getAttribute('bodyOcclusion');
        if (!shade) return;
        shade.array.set(
          mannequinOcclusion(
            position.array,
            geometry.getAttribute('normal').array,
            geometry.index.array,
            geometry.boundingSphere?.radius ?? bodyGeometryRadius,
          ),
        );
        shade.needsUpdate = true;
        shadedVersion = position.version;
      };

      const syncAcceptedClothStrain = (
        mesh: AcceptedClothMesh,
        frame: MeasurementSurfaceAcceptedClothV1,
      ) => {
        const show = updateMeasurementSurfaceAcceptedClothStrainV1(mesh, frame);
        mesh.castShadow = mesh.receiveShadow = !show && keyLight.castShadow;
        if (surface) surface.receiveShadow = mesh.castShadow;
        updateMannequinShade();
        const point = show ? frame.fitMap?.selectedPoint : undefined;
        const triangle = point?.triangleIndex;
        const range =
          triangle === undefined
            ? undefined
            : frame.ranges.find(
                ({ triangleOffset, triangleCount }) =>
                  triangle >= triangleOffset && triangle < triangleOffset + triangleCount,
              );
        if (point && range && range.visible !== false) {
          if (!acceptedClothMapPoint) {
            acceptedClothMapPoint = new THREE.Mesh(
              new THREE.SphereGeometry(0.01, 12, 8),
              new THREE.MeshBasicMaterial({
                color: 0x3522d4,
                depthWrite: false,
                toneMapped: false,
              }),
            );
            acceptedClothMapPoint.renderOrder = 6;
            mesh.add(acceptedClothMapPoint);
          }
          const offset = point.triangleIndex * 9;
          const [a, b, c] = point.barycentric;
          const positions = frame.positionsM;
          const axis = (i: number) =>
            a * positions[offset + i]! +
            b * positions[offset + 3 + i]! +
            c * positions[offset + 6 + i]!;
          acceptedClothMapPoint.position.set(axis(0), axis(1), axis(2));
          acceptedClothMapPoint.visible = true;
          canvas.dataset.acceptedClothMapPoint = String(point.triangleIndex);
        } else {
          if (acceptedClothMapPoint) acceptedClothMapPoint.visible = false;
          delete canvas.dataset.acceptedClothMapPoint;
        }
        if (show) {
          canvas.dataset.acceptedClothOverlay = frame.fitMap?.kind ?? 'principal-strain';
          canvas.dataset.acceptedClothOverlayFrame = String(frame.frameNumber);
        } else {
          delete canvas.dataset.acceptedClothOverlay;
          delete canvas.dataset.acceptedClothOverlayFrame;
        }
      };
      const syncAcceptedClothInternalLines = (frame: MeasurementSurfaceAcceptedClothV1) => {
        removeAcceptedClothInternalLines();
        acceptedClothInternalLines = createMeasurementSurfaceAcceptedInternalLinesV1(frame);
        const stitches = acceptedStitchLinesV1(frame);
        if (stitches)
          acceptedClothStitches = createClothStitchLinesV1(
            stitches.segmentsM,
            stitches.colors,
            stitches.normals,
          );
        for (const lines of [acceptedClothInternalLines, acceptedClothStitches]) {
          if (!lines) continue;
          lines.visible = appearanceRef.current?.visibleDesign ?? true;
          scene?.add(lines);
          canvas.dataset.acceptedClothInternalLinesFrame = String(frame.frameNumber);
        }
      };
      const syncAcceptedClothButtons = (frame: MeasurementSurfaceAcceptedClothV1) => {
        const { buttons } = frame;
        if (!buttons?.length) {
          removeAcceptedClothButtons();
          return;
        }
        if (acceptedClothButtons?.count !== buttons.length) {
          removeAcceptedClothButtons();
          acceptedClothButtons = new THREE.InstancedMesh(
            new THREE.CylinderGeometry(0.94, 1, 1, 16),
            new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.43 }),
            buttons.length,
          );
          acceptedClothButtons.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          acceptedClothButtons.visible = appearanceRef.current?.visibleDesign ?? true;
          scene?.add(acceptedClothButtons);
          scene?.add(detailedButtonLayer);
          detailedButtonLayer.visible = acceptedClothButtons.visible;
        }
        const tint = new THREE.Color();
        buttons.forEach((button, index) => {
          const { id, positionM, radiusM, color, style, look, zipperHardware } = button;
          const prior = detailedButtons.get(index);
          const pieceId = look?.material === 'cloth' ? look.clothPieceId : undefined;
          const cut = pieceId
            ? frame.ranges.findIndex(
                (range) => (range.sourcePiece?.pieceId ?? range.patternPieceId) === pieceId,
              )
            : -1;
          const wrap = cut >= 0 ? acceptedClothMesh?.material[cut] : undefined;
          const dye = color ?? (wrap ? frame.ranges[cut].color : undefined);
          const key =
            (look || zipperHardware) &&
            JSON.stringify([
              id,
              look,
              zipperHardware,
              radiusM,
              dye,
              style,
              wrap?.id,
              wrap?.roughness,
            ]);
          if (prior && prior.key !== key) {
            releaseSurfaceButton(prior.mesh);
            detailedButtons.delete(index);
          }
          if (key) {
            const detail =
              prior?.key === key
                ? prior.mesh
                : createSurfaceButton(
                    dye === color ? button : { ...button, color: dye },
                    wrap && { source: wrap, finish: compileFabricFinish },
                  );
            if (detail) {
              if (detail !== prior?.mesh) {
                detail.userData.buttonIndex = index;
                if (keyLight.castShadow && button.standOffM !== undefined)
                  detail.traverse((child) => {
                    if (child instanceof THREE.Mesh) child.castShadow = true;
                  });
                detailedButtons.set(index, { key, mesh: detail });
                detailedButtonLayer.add(detail);
              }
              const preview =
                acceptedClothPointer?.slide?.id === id
                  ? acceptedClothPointer?.sliderTarget
                  : undefined;
              positionSurfaceButton(
                detail,
                preview
                  ? { ...button, ...sampleClothSlider(button, preview.fraction, preview.span) }
                  : button,
              );
              // Zero out the legacy instanced marker for this button. Rich mesh owns its picking.
              buttonTransform.position.set(...positionM);
              buttonTransform.scale.setScalar(0);
              buttonTransform.updateMatrix();
              acceptedClothButtons!.setMatrixAt(index, buttonTransform.matrix);
              return;
            }
          }
          acceptedClothButtons!.setColorAt(index, tint.setHex(color ?? 0x8c785f));
          writeClothButtonPose(button, index);
        });
        acceptedClothButtons.instanceMatrix.needsUpdate = true;
        if (acceptedClothButtons.instanceColor)
          acceptedClothButtons.instanceColor.needsUpdate = true;
        acceptedClothButtons.computeBoundingSphere();
        canvas.dataset.clothButtonCount = String(buttons.length);
        if (detailedButtons.size)
          canvas.dataset.clothDetailedButtonCount = String(detailedButtons.size);
        else delete canvas.dataset.clothDetailedButtonCount;
        const zipCount = buttons.filter(({ zipperHardware }) => zipperHardware).length;
        if (zipCount) canvas.dataset.clothZipperHardwareCount = String(zipCount);
        else delete canvas.dataset.clothZipperHardwareCount;
      };

      const syncAcceptedClothZippers = (frame: MeasurementSurfaceAcceptedClothV1) => {
        const present = new Set<string>();
        for (const surface of frame.zippers ?? []) {
          const previous = acceptedClothZippers.get(surface.key);
          if (!previous || !updateClothZipMesh(previous, surface)) {
            if (previous) releaseClothZipMesh(previous);
            const mesh = makeClothZipMesh(surface);
            acceptedClothZippers.set(surface.key, mesh);
            zipperLayer.add(mesh);
          }
          present.add(surface.key);
        }
        acceptedClothZippers.forEach((mesh, key) => {
          if (present.has(key)) return;
          releaseClothZipMesh(mesh);
          acceptedClothZippers.delete(key);
        });
        if (acceptedClothZippers.size) {
          if (!zipperLayer.parent) {
            zipperLayer.visible = appearanceRef.current?.visibleDesign ?? true;
            scene?.add(zipperLayer);
          }
          canvas.dataset.clothZipperPartCount = String(acceptedClothZippers.size);
        } else {
          zipperLayer.removeFromParent();
          delete canvas.dataset.clothZipperPartCount;
        }
      };
      const syncAcceptedClothLabels = (frame: MeasurementSurfaceAcceptedClothV1) => {
        const active = new Set<string>();
        for (const label of frame.labels ?? []) {
          const key = JSON.stringify([
            label.id,
            label.name,
            label.words,
            label.color,
            label.stitch,
            label.ratio,
          ]);
          active.add(key);
          const prior = acceptedClothLabels.get(key);
          if (prior) {
            updateMeasurementSurfaceClothLabelV1(prior, label);
          } else {
            const mesh = createMeasurementSurfaceClothLabelV1(label);
            if (!mesh) continue;
            mesh.visible = appearanceRef.current?.visibleDesign ?? true;
            acceptedClothLabels.set(key, mesh);
            scene?.add(mesh);
          }
        }
        acceptedClothLabels.forEach((mesh, key) => {
          if (active.has(key)) return;
          releaseLabel(mesh);
          acceptedClothLabels.delete(key);
        });
        if (acceptedClothLabels.size)
          canvas.dataset.clothLabelCount = String(acceptedClothLabels.size);
        else delete canvas.dataset.clothLabelCount;
      };

      const applyAcceptedCloth = (): boolean => {
        if (disposed || !scene) return false;
        const next = resolveMeasurementSurfaceAcceptedClothV1(acceptedClothRef.current);
        if (activeClothGrab && activeClothGrab.grab !== next?.grab) finishClothGrab();
        if (next === mountedCloth) return false;
        refreshClothShadows();
        if (
          next &&
          mountedCloth &&
          acceptedClothMesh &&
          sameAcceptedClothFrame(mountedCloth, next)
        ) {
          const strainChanged =
            mountedCloth.principalStrain !== next.principalStrain ||
            mountedCloth.fitMap !== next.fitMap;
          const backsideChanged = mountedCloth.showBackside !== next.showBackside;
          const highlightChanged =
            mountedCloth.highlightedPatternPieceIds !== next.highlightedPatternPieceIds;
          if (highlightChanged) syncAcceptedClothPieceHighlight(acceptedClothMesh, next);
          const internalLinesChanged =
            mountedCloth.nativeInternalLines !== next.nativeInternalLines;
          if (strainChanged) syncAcceptedClothStrain(acceptedClothMesh, next);
          if (backsideChanged)
            updateMeasurementSurfaceAcceptedClothBacksideV1(acceptedClothMesh, next.showBackside);
          if (internalLinesChanged) syncAcceptedClothInternalLines(next);
          const artworkChanged = mountedCloth.artwork !== next.artwork;
          if (artworkChanged)
            updateMeasurementSurfaceAcceptedClothArtworkV1(acceptedClothMesh, next.artwork);
          const labelsChanged = mountedCloth.labels !== next.labels;
          if (labelsChanged) syncAcceptedClothLabels(next);
          const buttonsChanged = mountedCloth.buttons !== next.buttons;
          if (buttonsChanged) syncAcceptedClothButtons(next);
          const zippersChanged = mountedCloth.zippers !== next.zippers;
          if (zippersChanged) syncAcceptedClothZippers(next);
          mountedCloth = next;
          return (
            strainChanged ||
            backsideChanged ||
            highlightChanged ||
            internalLinesChanged ||
            artworkChanged ||
            buttonsChanged ||
            labelsChanged ||
            zippersChanged ||
            Boolean(next.onProjectAnnotations)
          );
        }
        if (
          next &&
          mountedCloth &&
          acceptedClothMesh &&
          updateMeasurementSurfaceAcceptedClothFrameV1(acceptedClothMesh, mountedCloth, next)
        ) {
          // A surface measurement is frame-local, hardware is tracked by its stable id.
          if (!acceptedClothPointer?.slide && !acceptedClothPointer?.buttonId)
            acceptedClothPointer = null;
          if (
            mountedCloth.principalStrain ||
            next.principalStrain ||
            mountedCloth.fitMap ||
            next.fitMap
          )
            syncAcceptedClothStrain(acceptedClothMesh, next);
          const stitches = acceptedStitchLinesV1(next);
          const stitchesUpdated = acceptedClothStitches
            ? stitches &&
              updateClothStitchLinesV1(
                acceptedClothStitches,
                stitches.segmentsM,
                stitches.colors,
                stitches.normals,
              )
            : !stitches;
          const linesUpdated = acceptedClothInternalLines
            ? updateMeasurementSurfaceAcceptedInternalLinesV1(acceptedClothInternalLines, next)
            : !acceptedInternalLineSegmentsV1(next);
          if (!stitchesUpdated || !linesUpdated) syncAcceptedClothInternalLines(next);
          else if (acceptedClothInternalLines || acceptedClothStitches)
            canvas.dataset.acceptedClothInternalLinesFrame = String(next.frameNumber);
          if (
            mountedCloth.buttons !== next.buttons ||
            (mountedCloth.ranges !== next.ranges &&
              next.buttons?.some((button) => button.look?.material === 'cloth'))
          )
            syncAcceptedClothButtons(next);
          if (mountedCloth.labels !== next.labels) syncAcceptedClothLabels(next);
          if (mountedCloth.zippers !== next.zippers) syncAcceptedClothZippers(next);
          canvas.dataset.acceptedClothFrame = String(next.frameNumber);
          mountedCloth = next;
          return true;
        }
        removeAcceptedCloth();
        const clothMesh = next && createMeasurementSurfaceAcceptedClothMeshV1(next);
        if (!next || !clothMesh) return true;
        acceptedClothMesh = clothMesh;
        acceptedClothMesh.visible = appearanceRef.current?.visibleDesign ?? true;
        syncAcceptedClothStrain(acceptedClothMesh, next);
        scene.add(acceptedClothMesh);
        syncAcceptedClothInternalLines(next);
        syncAcceptedClothButtons(next);
        syncAcceptedClothZippers(next);
        syncAcceptedClothLabels(next);
        canvas.dataset.acceptedClothFrame = String(next.frameNumber);
        mountedCloth = next;
        return true;
      };
      const syncAcceptedCloth = () => {
        if (disposed || !scene) return;
        acceptedClothLive.follow(acceptedClothRef.current?.live);
        if (applyAcceptedCloth()) scheduleRender();
      };

      const syncPatternPieceOverlay = (key: string) => {
        const runtime = runtimeRef.current;
        if (disposed || !runtime || !controls || !scene) return;
        if (patternPieceGesture && !isPatternPieceGestureCurrent(patternPieceGesture))
          finishPatternPieceGesture('cancel');
        if (key === mountedPatternPieceKey) {
          if (patternPieceOverlayRef.current?.onProjectAnnotations) scheduleRender();
          return;
        }
        try {
          const replacement = createPatternPieceLayerV1(
            patternPieceOverlayRef.current,
            center,
            bodyGeometryRadius,
          );
          finishPatternPieceGesture('cancel');
          const savedCamera = snapshotStageCamera();
          if (patternPieceLayer) scene.remove(patternPieceLayer);
          disposePatternPieceLayerV1(patternPieceLayer);
          patternPieceLayer = replacement.layer;
          if (patternPieceLayer) {
            patternPieceLayer.visible = appearanceRef.current?.visibleDesign ?? true;
            scene.add(patternPieceLayer);
          }
          runtime.patternPieceBindings = replacement.bindings;
          runtime.patternPieceGuides = replacement.guides;
          mountedPatternPieceKey = key;
          publishPatternPieceMetadata(replacement.bindings.size);

          const previousRadius = radius;
          radius = fitRadius();
          cameraFitRadius = radius;
          if (!beforeInspectionRef.current)
            controls.minDistance = pieceFocusMinDistance ?? radius * 1.15;
          controls.maxDistance = radius * 12;
          if (
            savedCamera &&
            radius !== previousRadius &&
            !patternPieceOverlayRef.current?.physicalPlacement?.onEdit
          )
            restoreCamera(savedCamera);
          scheduleRender();
        } catch (reason: unknown) {
          cleanup();
          onStatusRef.current('error', reason instanceof Error ? reason.message : String(reason));
        }
      };

      const zoomBy = (factor: number) => {
        if (!controls || !camera || !Number.isFinite(factor) || factor <= 0) return;
        const offset = camera.position.clone().sub(controls.target);
        const currentDistance = offset.length();
        if (!Number.isFinite(currentDistance) || currentDistance <= 0) return;
        const nextDistance = THREE.MathUtils.clamp(
          currentDistance * factor,
          controls.minDistance,
          controls.maxDistance,
        );
        camera.position.copy(controls.target).add(offset.normalize().multiplyScalar(nextDistance));
        camera.updateProjectionMatrix();
        controls.update();
        scheduleRender();
      };

      const animateGuideCamera = (
        toPosition: THREE.Vector3,
        toTarget: THREE.Vector3,
        finish: () => void,
        jump: boolean,
      ) => {
        stopGuideCameraAnimation(false);
        if (!camera || !controls) return;
        const reducedMotion =
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        if (jump || reducedMotion) {
          finish();
          return;
        }
        const fromTarget = controls.target.clone();
        const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(fromTarget));
        const to = new THREE.Spherical().setFromVector3(toPosition.clone().sub(toTarget));
        let deltaTheta = to.theta - from.theta;
        if (deltaTheta > Math.PI) deltaTheta -= Math.PI * 2;
        if (deltaTheta < -Math.PI) deltaTheta += Math.PI * 2;
        const started = performance.now();
        const target = new THREE.Vector3();
        const offset = new THREE.Spherical();
        guideCameraAnimationEnd = finish;
        if (contextCanvas) contextCanvas.dataset.measurementGuideCameraMotion = 'moving';
        const step = (now: number) => {
          guideCameraAnimation = 0;
          if (disposed || !camera || !controls) return;
          const t = THREE.MathUtils.clamp((now - started) / GUIDE_CAMERA_TURN_MS_V1, 0, 1);
          if (t >= 1) {
            stopGuideCameraAnimation(true);
            return;
          }
          const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
          target.lerpVectors(fromTarget, toTarget, eased);
          offset.set(
            THREE.MathUtils.lerp(from.radius, to.radius, eased),
            THREE.MathUtils.lerp(from.phi, to.phi, eased),
            from.theta + deltaTheta * eased,
          );
          camera.up.set(0, 1, 0);
          camera.position.setFromSpherical(offset).add(target);
          controls.target.copy(target);
          scheduleRender();
          guideCameraAnimation = requestAnimationFrame(step);
        };
        guideCameraAnimation = requestAnimationFrame(step);
      };

      syncGuideCamera = (jump = false) => {
        if (!readyScheduled || measurementGuidePresentation === 'capture' || !camera) return;
        const turn = guideCameraTurnRef.current;
        const targetView = measurementGuideCameraViewRef.current ?? null;
        const action = measurementSurfaceGuideCameraActionV1({
          targetView,
          turn: turn ? { view: turn.view, ownerCameraSaved: turn.saved !== null } : null,
          editPose: measurementSurfaceJointEditorEffectiveEditModeV1(jointEditorRef.current),
          interactive,
          // A running guide animation already carries the camera to the front or the owner's camera.
          cameraFacing: guideCameraAnimation !== 0 ? 'free' : stageCameraFacing(),
        });
        const animateToView = (
          view: MeasurementSurfaceViewPreset | MeasurementSurfaceGuideCameraViewV1,
        ) => {
          if (!camera) return;
          const verticalFov = THREE.MathUtils.degToRad(camera.fov);
          const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect);
          const distance = (radius / Math.sin(Math.min(verticalFov, horizontalFov) / 2)) * 1.12;
          animateGuideCamera(
            center.clone().add(directionForView(view).multiplyScalar(distance)),
            center,
            () => fit(directionForView(view)),
            jump,
          );
        };
        if (action === 'forget') {
          stopGuideCameraAnimation(false);
          guideCameraTurnRef.current = null;
        } else if (action === 'front') {
          guideCameraTurnRef.current = null;
          animateToView('front');
        } else if (action === 'turn' && targetView !== null && targetView !== 'front') {
          guideCameraTurnRef.current = {
            view: targetView,
            // Mid-restore the camera is half way back; the owner's camera is the restore target.
            saved: turn?.saved ?? guideCameraRestoreTarget ?? snapshotStageCamera(),
          };
          animateToView(targetView);
        } else if (action === 'restore' && turn?.saved) {
          const saved = turn.saved;
          guideCameraTurnRef.current = null;
          const restored = measurementSurfaceRestoreCameraV10({
            state: saved,
            centerM: center.toArray() as [number, number, number],
            radiusM: radius,
          });
          animateGuideCamera(
            new THREE.Vector3(...restored.positionM),
            new THREE.Vector3(...restored.targetM),
            () => {
              restoreCamera(saved);
              // A front field focused mid-swing read the camera as free; check it once it lands.
              queueMicrotask(() => {
                if (!disposed) syncGuideCamera();
              });
            },
            jump,
          );
          if (guideCameraAnimation !== 0) guideCameraRestoreTarget = saved;
        }
        publishGuideCameraDataset();
      };
      controlsStartHandler = releaseGuideCamera;

      const initialEditor = jointEditorRef.current;
      const initialJointLayer = initialEditor?.groups.length
        ? createJointEditorLayer(initialEditor.groups)
        : null;
      if (initialJointLayer) scene.add(initialJointLayer.layer);
      const updateLivePositions = (
        positions: Float32Array,
      ): MeasurementSurfaceLivePositionUpdateV1 => {
        if (!geometry || !contextCanvas) {
          captureDisplayedGeometryRef.current = null;
          onDisplayedGeometryRef.current?.(null);
          return Object.freeze({ status: 'rejected', reason: 'Display geometry is unavailable.' });
        }
        const result = updateMeasurementSurfaceLivePositionsV1({
          geometry,
          positions,
          updateNormals: true,
        });
        contextCanvas.dataset.livePositionStatus = result.status;
        if (result.status === 'rejected') {
          captureDisplayedGeometryRef.current = null;
          onDisplayedGeometryRef.current?.(null);
          contextCanvas.dataset.livePositionError = result.reason;
          return result;
        }
        delete contextCanvas.dataset.livePositionError;
        updateMannequinShade();
        publishAcceptedGeometry(positions);
        if (normals?.visible) normals.update();
        updateMeasurementSurfaceGuideLayerPositionsV1(
          measurementGuideBindings,
          positions,
          displayedNormals(geometry),
        );
        scheduleRender();
        return result;
      };
      runtimeRef.current = {
        applyView,
        resetView,
        focusPieces,
        inspectRegion,
        restoreCamera,
        zoomBy,
        scheduleRender,
        wire,
        normals,
        syncSceneryVisibility,
        captureWorkbenchImage,
        controls,
        scene,
        patternPieceBindings: patternPieceScene.bindings,
        patternPieceGuides: patternPieceScene.guides,
        syncPatternPieceOverlay,
        syncAcceptedCloth,
        applyAcceptedCloth,
        updateLivePositions,
        syncMeasurementGuide,
        syncGuideCamera: () => syncGuideCamera(),
        jointLayer: initialJointLayer?.layer ?? null,
        jointMarkers: initialJointLayer?.markers ?? new Map(),
        jointGroupsSignature: measurementSurfaceJointGroupsSignatureV1(initialEditor?.groups ?? []),
        measurementGuideLayer,
        measurementGuideBindings,
        syncRotationGizmo,
        syncPositionDragTargets,
        cancelRotationGizmo: () => finishRotationGizmo('cancel'),
        cancelPositionDrag: () => finishPositionDrag('cancel'),
      };
      if (liveDisplayPositionsRef.current) {
        updateLivePositions(liveDisplayPositionsRef.current);
      }
      syncMeasurementGuide(measurementGuideRef.current);
      syncAcceptedCloth();
      syncSceneryVisibility();
      controls.addEventListener('change', scheduleRender);
      controls.addEventListener('start', controlsStartHandler);
      syncRotationGizmo(initialEditor);
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);
      applyView(viewPreset);
      if (retainedCameraAtMount) restoreCamera(retainedCameraAtMount);
      if (inspectionCameraRef.current) inspectRegion(inspectionCameraRef.current);
    } catch (reason: unknown) {
      cleanup();
      onStatusRef.current('error', reason instanceof Error ? reason.message : String(reason));
    }

    return cleanup;
  }, [
    artifact,
    displayMeshOverride,
    exclusiveContextGroup,
    frame,
    interactive,
    lod,
    measurementGuidePresentation,
    retainVisibleCanvasOnRebuild,
  ]);

  useEffect(() => {
    runtimeRef.current?.syncPatternPieceOverlay(patternPieceOverlayRenderKey);
  }, [
    patternPieceOverlayRenderKey,
    patternPieceOverlay?.onProjectAnnotations,
    patternPieceOverlay?.onTransformPiece,
    patternPieceOverlay?.physicalPlacement?.onEdit,
    patternPieceOverlay?.translationGroup,
    patternPieceOverlay?.rotationGroup,
    patternPieceOverlay?.dragPlane,
  ]);

  useEffect(() => {
    contextReleaseGenerationRef.current += 1;
    return () => {
      const renderer = rendererLifetimeRef.current;
      const releaseGeneration = contextReleaseGenerationRef.current + 1;
      contextReleaseGenerationRef.current = releaseGeneration;
      queueMicrotask(() => {
        // React StrictMode immediately replays effects in development. A remount advances this
        // generation before the microtask, while a real card/stage unmount does not.
        if (contextReleaseGenerationRef.current !== releaseGeneration) return;
        renderer?.forceContextLoss();
        if (exclusiveContextGroup) {
          const lease = exclusiveRendererLeases.get(exclusiveContextGroup);
          if (lease?.renderer === renderer) exclusiveRendererLeases.delete(exclusiveContextGroup);
        }
        if (rendererLifetimeRef.current === renderer) rendererLifetimeRef.current = null;
      });
    };
  }, [exclusiveContextGroup]);

  useLayoutEffect(() => runtimeRef.current?.syncAcceptedCloth(), [acceptedCloth]);

  useEffect(() => {
    runtimeRef.current?.inspectRegion(inspectionCamera);
  }, [inspectionCamera]);

  const captureRef = workbenchViewOptions?.captureRef;
  useEffect(() => {
    if (!captureRef) return;
    captureRef.current = async (request) => {
      const runtime = runtimeRef.current;
      if (!runtime) throw new Error('Wait for the 3D workspace to load.');
      return runtime.captureWorkbenchImage(request);
    };
    return () => {
      captureRef.current = null;
    };
  }, [captureRef]);

  useEffect(() => {
    runtimeRef.current?.resetView(viewPreset);
  }, [resetKey, viewPreset]);

  const keyboardCamera = workbenchViewOptions?.keyboardCamera;
  const lastKeyboardView = useRef<MeasurementSurfaceViewPreset>(viewPreset);
  useEffect(() => {
    if (!keyboardCamera) return;
    const runtime = runtimeRef.current;
    if (!runtime) return;
    if (keyboardCamera.action === 'view') {
      lastKeyboardView.current = keyboardCamera.preset;
      runtime.resetView(keyboardCamera.preset);
    } else if (keyboardCamera.action === 'zoom') {
      runtime.zoomBy(keyboardCamera.factor);
    } else if (!runtime.focusPieces(keyboardCamera.pieceIds)) {
      runtime.resetView(lastKeyboardView.current);
    }
  }, [keyboardCamera]);

  useEffect(() => {
    runtimeRef.current?.syncSceneryVisibility();
  }, [
    overlays.landmarks,
    overlays.normals,
    overlays.sectionPlanes,
    overlays.wireframe,
    showBody,
    showStage,
    appearance,
  ]);

  useEffect(() => {
    runtimeRef.current?.syncMeasurementGuide(measurementGuide);
  }, [measurementGuide]);

  useEffect(() => {
    runtimeRef.current?.syncGuideCamera();
  }, [measurementGuideCameraView]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const editor = jointEditorRef.current;
    const groupsSignature = measurementSurfaceJointGroupsSignatureV1(editor?.groups ?? []);
    if (groupsSignature !== runtime.jointGroupsSignature) {
      const updatedInPlace = updateJointEditorLayer(
        runtime.jointLayer,
        runtime.jointMarkers,
        editor?.groups ?? [],
      );
      if (!updatedInPlace) {
        if (runtime.jointLayer) runtime.scene.remove(runtime.jointLayer);
        disposeJointEditorLayer(runtime.jointLayer);
        const nextLayer = editor?.groups.length ? createJointEditorLayer(editor.groups) : null;
        runtime.jointLayer = nextLayer?.layer ?? null;
        runtime.jointMarkers = nextLayer?.markers ?? new Map();
        if (nextLayer) runtime.scene.add(nextLayer.layer);
      }
      runtime.jointGroupsSignature = groupsSignature;
    }
    const editMode = measurementSurfaceJointEditorEffectiveEditModeV1(editor);
    runtime.controls.enabled = measurementSurfaceOrbitControlsEnabledV2({
      interactive,
      editor,
      unifiedJointInteraction,
    });
    if (runtime.jointLayer) runtime.jointLayer.visible = editMode;
    const canvas = canvasRef.current;
    const hoveredGroupId = canvas?.dataset.hoveredJointGroup ?? '';
    for (const [groupId, marker] of runtime.jointMarkers) {
      const selected = groupId === editor?.selectedGroupId;
      const hovered = groupId === hoveredGroupId;
      marker.scale.setScalar(selected ? 1.6 : hovered ? 1.3 : 1);
      const material = marker.material;
      if (material instanceof THREE.MeshBasicMaterial) {
        material.color.set(
          cssColor(selected || hovered ? '--color-textColor' : '--color-labelColor'),
        );
      }
    }
    if (canvas) {
      const liveOverlayDataset = measurementSurfaceLiveJointOverlayDatasetV10(editor);
      canvas.dataset.jointEditorMode = editMode ? 'edit-pose' : editor ? 'camera' : 'off';
      canvas.dataset.selectedJointGroup = editor?.selectedGroupId ?? '';
      canvas.dataset.selectedJointChannel = editor?.selectedChannel ?? '';
      canvas.dataset.overlayStatus = editor?.overlayStatus ?? 'off';
      canvas.dataset.liveJointOverlayStatus = liveOverlayDataset.status;
      canvas.dataset.liveJointOverlaySignature = liveOverlayDataset.signature;
    }
    runtime.syncRotationGizmo(editor);
    runtime.syncPositionDragTargets(editor?.positionDragTargets ?? []);
    runtime.syncGuideCamera();
    runtime.scheduleRender();
  }, [
    interactive,
    jointEditor?.groups,
    jointEditor?.liveOverlaySignature,
    jointEditor?.liveOverlayStatus,
    jointEditor?.mode,
    jointEditor?.overlayStatus,
    jointEditor?.positionDragTargets,
    jointEditor?.rotationGizmo?.axis,
    jointEditor?.rotationGizmo?.localToWorld,
    jointEditor?.rotationGizmo?.pivotM,
    jointEditor?.rotationGizmo?.revision,
    jointEditor?.selectedChannel,
    jointEditor?.selectedGroupId,
    unifiedJointInteraction,
  ]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !liveDisplayPositions) return;
    runtime.updateLivePositions(liveDisplayPositions);
  }, [liveDisplayPositions]);

  const observesDisplayedGeometry = onDisplayedGeometryV1 !== undefined;
  useEffect(() => {
    const accepted =
      observesDisplayedGeometry && displayedGeometryReadyRef.current
        ? captureDisplayedGeometryRef.current?.() ?? null
        : null;

    onDisplayedGeometryRef.current?.(accepted);
  }, [observesDisplayedGeometry]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      !measurementSurfaceOrbitControlsEnabledV2({
        interactive,
        editor: jointEditor,
        unifiedJointInteraction,
      })
    )
      return;
    const runtime = runtimeRef.current;
    if (!runtime) return;
    if (event.key === 'Home' || event.key.toLowerCase() === 'r') runtime.applyView('front');
    else if (event.key === 'ArrowLeft') runtime.applyView('side');
    else if (event.key === 'ArrowRight') runtime.applyView('back');
    else if (event.key === 'ArrowUp' || event.key === '+') runtime.zoomBy(0.85);
    else if (event.key === 'ArrowDown' || event.key === '-') runtime.zoomBy(1.15);
    else return;
    event.preventDefault();
  };

  const mannequinKind =
    lod === 'display' && displayMeshOverride
      ? 'CC0 open-reference visual mannequin'
      : `${lod === 'display' ? 'display' : 'collision candidate'} analytical mannequin`;
  const sceneLabel = accessibleLabel ?? `3D ${mannequinKind} in ${artifact.pose} pose`;
  const editMode = measurementSurfaceJointEditorEffectiveEditModeV1(jointEditor);
  const measurementGuideDescription =
    measurementGuide?.status === 'visible' || measurementGuide?.status === 'limited'
      ? ` Visual ${measurementGuide.label} guide is highlighted.`
      : '';

  return (
    <div
      ref={hostRef}
      role='img'
      aria-label={
        editMode
          ? `${sceneLabel}. 3D mannequin joint editor. Canvas markers mirror the Pose joint controls.${measurementGuideDescription}`
          : interactive
            ? `${sceneLabel}. Drag to orbit or use the wheel to zoom. Keyboard: Left for side, Right for back, Home for front, Up and Down to zoom.${measurementGuideDescription}`
            : `${sceneLabel}. Static front view.${measurementGuideDescription}`
      }
      tabIndex={interactive && (unifiedJointInteraction || !editMode) ? 0 : undefined}
      onKeyDown={handleKeyDown}
      className={measurementSurfaceStageClassNameV1(className)}
    >
      <canvas
        ref={canvasRef}
        aria-hidden='true'
        data-source-revision={artifact.sourceRevision}
        data-testid='measurement-watertight-surface-v1-canvas'
      />
      {measurementGuide?.status === 'visible' || measurementGuide?.status === 'limited' ? (
        <div
          aria-hidden='true'
          className='pointer-events-none absolute left-2 top-2 border border-hairline bg-pageBg px-2 py-1 font-mono text-micro text-textColor'
          data-testid='measurement-surface-active-guide-label'
        >
          {measurementGuide.label}
        </div>
      ) : null}
    </div>
  );
}

import { projectExtensions } from './project-extensions';
import { seamRole } from './seam-role';
import {
  archiveMarksSchema as archiveMarks,
  encodeArchiveMark,
  validateArchiveMarks,
} from './grading/archive-marks';
import { captureSizeRange, restoreSizeRange, type SizeSnapshot } from './grading/size-archive';
import type { PatternSourceFiles } from './pattern-source';
import { syncStations } from './internal-pairs';
import { v4 as uuidv4 } from 'uuid';
import { skippedSeamIdsSchema } from './fitting-operations';
import { allowancePressSchema, sectionEaseSchema } from './seam-pressing';
import { layoutSchema } from './torso-placement';
import { seamWalkRange, trimSeamSamples } from './seam-span';
import { zipSync, unzipSync, strFromU8, strToU8, type Zippable } from 'fflate';
import { z } from 'zod';

import {
  decodeModelMannequinPoseDocumentV2,
  type ModelMannequinPoseDocumentV2,
} from 'lib/cloth/body/model-mannequin-pose-document-v2';
import { assertDxfGarmentExplicitRigidPlacementV1 } from 'lib/cloth/domain/dxf-garment-physical-initialization-v1';
import {
  type ClothMaterialV1,
  validateClothMaterialV1,
} from 'lib/cloth/material/cloth-material-v1';
import { fileSha256Hex as sha256Hex } from 'lib/features/sha256';
import { makeShirtGradedCutsDxf, makeShirtSlotDxfs, makeShirtPatternDxf } from './export-pattern';
import { shirtLayerGuideSchema } from './layer-guides';
import { workspacePatternSchema, type WorkspacePatternGeometry } from './workspace-pieces';
import { pointLineBindingsSchema } from './point-line-binding';
import { isShirtPieceEdit, type ShirtPieceEdit, type ShirtPieceEdits } from './piece-edits';
import type { ActivePatternSource } from './source-storage';
import { sheetSetDigest, type SheetOriginal } from './pattern-sheets';
import { cardSchema, type LayerCard } from './sheet-layers';
import { seamSpansOverlap, type ShirtCustomSeam } from './sewing';
import { edgeFinishSchema } from './edge-finishing';
import { shirtFastenerSchema } from './fasteners';
import { waistbandSchema } from './waistband';
import { garmentLabelSchema } from './garment-label';
import { reinforcementSchema } from './reinforcement';
import { hardwareSchema, lacingSchema } from './hardware';
import { zipperSchema } from './zipper';
import { buttonRowSchema } from './button-finishing';
import { stitchFinishSchema } from './stitch-finish';
import { seamFinishSchema } from './seam-finish';
import { interfacingSchema, shirtInterfacingSheets } from './interfacing';
import { shirtReferenceSchema, type ShirtReference } from './shirt-reference';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';

import type { MannequinChoice } from './mannequin-sizes';
import type { ShirtFixture } from './fixture';
import { elasticSchema, type Elastic } from './elastic';
import { shirtDartsSchema, type ShirtDart } from './darts';
import { draftSheetsSchema, type DraftSheet } from './draft-sheets';
import type { ShirtPlacement } from './simulation';
import type { ShirtPrintPlacement } from './print-placement';
import { patternReferences, canLinkPatternMark, type PatternMark } from './pattern-marks';
import type { ShirtTablePlacement } from './table-layout-storage';
import { shirtColorwaysSchema, type ShirtColorways } from './colorways';
import {
  shirtSurfaceMeasurementsSchema,
  type ShirtSurfaceMeasurement,
} from './surface-measurements';
import { shirtCalloutsSchema, type ShirtCallout } from './callouts';
import {
  shirtMeasurementSpecSchema,
  shirtPomsSchema,
  type ShirtMeasurementSpec,
  type ShirtPom,
} from './points-of-measure';

const projectSchemaVersion = 'lekalo-shirt-project/1';
const sourcePath = 'source/original.dxf';
const previewPath = 'preview.png';
const rulesPath = 'source/grade.rul';

export type ShirtDxfSource = Readonly<{
  extensions?: import('./project-extensions').ProjectExtensions;
  bytes: Blob | ArrayBuffer;
  fileName: string;
  originals?: readonly SheetOriginal[];
  card?: LayerCard;
  draft?: true;
  /** Present when size rules expanded the DXF used by the loaded pattern. */
  uploadedBytes?: Blob | ArrayBuffer;
  rangeFiles?: PatternSourceFiles;
  appliedRul?: File;
}>;

type ShirtArtworkPng = Readonly<{
  fileName: string;
  bytes: Blob;
  placement?: ShirtPrintPlacement;
  chartUrl?: string;
}>;

export type ShirtProjectState = Readonly<{
  placements: readonly ShirtPlacement[];
  mannequin?: Readonly<{
    /** The model picked for this project; its measurements then come from the model. */
    modelId?: number;
    name: string;
    gender?: string;
    measurements: readonly Readonly<{ name?: string; valueMm?: number }>[];
    /** Measurements that differ from the built-in profile. */
    edited?: readonly string[];
    pose?: ModelMannequinPoseDocumentV2;
  }>;
  /** Currently applied material, including any local solver overrides. */
  fabric?: ClothMaterialV1;
  color?: string;
  colorways?: ShirtColorways;
  previewPng?: Blob;
  /** Original PNG blobs keyed by piece ID. */
  artwork?: ReadonlyMap<string, ShirtArtworkPng>;
  patternMarks?: readonly PatternMark[];
  seamTurns?: true;
  draftSheets?: readonly DraftSheet[];
  darts?: readonly ShirtDart[];
  elastic?: readonly Elastic[];
  tablePlacements?: readonly ShirtTablePlacement[];
  shirtReference?: ShirtReference;
  surfaceMeasurements?: readonly ShirtSurfaceMeasurement[];
  pointsOfMeasure?: readonly ShirtPom[];
  measurementSpec?: ShirtMeasurementSpec;
  callouts?: readonly ShirtCallout[];
  editable?: Readonly<{
    draftName?: string;
    gradingOrigin?: ShirtFixture['gradingOrigin'];
    geometry: WorkspacePatternGeometry;
    edits: ShirtPieceEdits;
    seams: readonly ShirtCustomSeam[];
  }>;
  gradingRules?: File;
  sizeSnapshot?: SizeSnapshot;
  collectSizeRange?: () => Promise<ArchivedSizeRange | undefined>;
  skippedSeamIds?: readonly string[];
}>;

const identifier = z.string().trim().min(1);
const dxfFileName = z
  .string()
  .regex(/^[^/\\]+\.dxf$/i)
  .refine((name) => [...name].every((character) => character.charCodeAt(0) >= 32));
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const byteLength = z.number().int().positive();
const png = z.object({ mimeType: z.literal('image/png'), sha256, byteLength });
const arc = z.number().min(0).max(1);
const point = z.object({ x: z.number(), y: z.number() });
const vertex = z.object({ vertexId: identifier, normalizedArc: arc, pointMm: point });
const contour = z.object({
  contourId: identifier,
  role: z.literal('cut-boundary'),
  closed: z.literal(true),
  vertices: z.array(vertex).min(3),
});
const vector3 = z.tuple([z.number(), z.number(), z.number()]);
const rotation = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
]);
const placement = z.strictObject({
  pieceId: identifier,
  sourceOriginM: vector3,
  translationM: vector3,
  rotationRowMajor: rotation,
});
const seamSide = z.object({
  pieceId: identifier,
  contourId: identifier,
  range: z.tuple([arc, z.number().min(0).max(2)]),
  lengthMm: z.number().positive(),
  vertexIds: z.array(identifier).min(2),
  trim: z.tuple([z.number().min(0).lt(1), z.number().min(0).lt(1)]).optional(),
  crossesOrigin: z.literal(true).optional(),
  walkBackward: z.literal(true).optional(),
});
const customSpan = z.object({
  pieceId: identifier,
  from: identifier,
  to: identifier,
  crossesOrigin: z.boolean().optional(),
  walkBackward: z.literal(true).optional(),
  trim: z.tuple([z.number().gte(0).lt(1), z.number().gte(0).lt(1)]).optional(),
});
const activeEdits = z.strictObject({
  gradingOrigin: z.strictObject({ base: identifier, geometry: workspacePatternSchema }).optional(),
  draftName: z.string().trim().min(1).max(100).optional(),
  geometry: workspacePatternSchema,
  edits: z.record(identifier, z.custom<ShirtPieceEdit>(isShirtPieceEdit)),
  seams: z
    .array(
      z.object({
        id: identifier,
        name: identifier,
        direction: z.enum(['same', 'reversed']),
        operationNumber: z.number().int().positive().optional(),
        techCardSeamKey: identifier.optional(),
        techCardOperationNumber: z.number().int().positive().optional(),
        techCardOperationHistoryKey: identifier.optional(),
        a: customSpan,
        b: customSpan,
        aTail: z.array(customSpan).max(15).optional(),
        bTail: z.array(customSpan).max(15).optional(),
        preserveBaseGeometry: z.literal(true).optional(),
        replaceBaseSpans: z.literal(true).optional(),
        symmetryPeer: identifier.optional(),
        stitchOn: z.enum(['sewing', 'cut']).optional(),
        notchSections: z.literal(true).optional(),
        proportional: z.literal(true).optional(),
        skipFoldMirror: z.literal(true).optional(),
        pressFlat: z.literal(true).optional(),
        equalLength: z.literal(true).optional(),
        allowancePress: allowancePressSchema.optional(),
        sectionEase: sectionEaseSchema.optional(),
        constructionRole: seamRole.optional(),
        plannedRatio: z.number().positive().optional(),
        finish: seamFinishSchema.optional(),
        zipper: zipperSchema.optional(),
      }),
    )
    .max(2_000),
});
// Shared with Grading Studio. A contour-only commit can carry edits without a
// half-chest row, and a drawing can be deliberately cleared independently.
const savedTable = z
  .array(
    z.object({
      key: identifier,
      x: z.number().finite(),
      y: z.number().finite(),
      degrees: z.number().finite(),
    }),
  )
  .optional();
const peer = z.object({ size: identifier, sha256 });
const sizeRangeArchiveSchema = z.strictObject({
  base: identifier,
  rows: z
    .array(
      z.strictObject({
        size: identifier,
        independent: z.boolean(),
        cut: z
          .strictObject({
            sha256,
            geometry: workspacePatternSchema,
            edits: activeEdits.shape.edits,
            poms: shirtPomsSchema.optional(),
            measurementSpec: shirtMeasurementSpecSchema.optional(),
            callouts: shirtCalloutsSchema.optional(),
            tablePlacements: savedTable,
            placements: z.array(placement).optional(),
            shirtReference: shirtReferenceSchema.optional(),
            surfaceMeasurements: shirtSurfaceMeasurementsSchema.optional(),
            draftSheets: draftSheetsSchema.optional(),
            seamTurns: z.boolean().optional(),
            darts: shirtDartsSchema.optional(),
            elastic: elasticSchema.optional(),
            fasteners: z.array(shirtFastenerSchema).optional(),
            skippedSeamIds: skippedSeamIdsSchema.optional(),
          })
          .optional(),
      }),
    )
    .max(256),
  construction: z
    .array(peer.extend({ marks: archiveMarks }))
    .max(256)
    .optional(),
  seamEdits: z
    .array(peer.extend({ seams: activeEdits.shape.seams }))
    .max(256)
    .optional(),
});
export type ArchivedSizeRange = z.infer<typeof sizeRangeArchiveSchema>;
const editableSchema = activeEdits.extend({ sizeRange: sizeRangeArchiveSchema.optional() });
const gradingRulesSchema = z.object({
  fileName: z.string().regex(/^[^/\\]+\.rul$/i),
  byteLength,
  sha256,
  path: z.literal(rulesPath),
});
// v1 readers validate project.json strictly but can discard nested fields in
// editable. Advertise the required sections before an older editor can save a
// flattened copy. A source RUL by itself needs no extra feature.
const requiredFeature = z.enum(['grade-rules', 'grade-origin', 'size-range', 'facing']);
function gradingFeatures(editable?: {
  geometry: WorkspacePatternGeometry;
  gradingOrigin?: unknown;
  sizeRange?: unknown;
}) {
  const features: z.infer<typeof requiredFeature>[] = [];
  if (editable?.geometry.grading) features.push('grade-rules');
  if (editable?.gradingOrigin) features.push('grade-origin');
  if (editable?.sizeRange) features.push('size-range');
  if (editable?.geometry.pieces.some((piece) => piece.facing)) features.push('facing');
  return features.length ? features : undefined;
}
const projectSchema = z.strictObject({
  ...projectExtensions.shape,
  requiredFeatures: z.array(requiredFeature).min(1).optional(),
  skippedSeamIds: skippedSeamIdsSchema.optional(),
  editable: editableSchema.optional(),
  gradingRules: gradingRulesSchema.optional(),
  schemaVersion: z.literal(projectSchemaVersion),
  size: identifier,
  units: z.object({ pattern: z.literal('mm'), placement: z.literal('m') }),
  source: z.object({
    fileName: dxfFileName,
    path: z.literal(sourcePath),
    sha256,
    byteLength,
    expandedSha256: sha256.optional(),
    sheets: z
      .array(z.object({ fileName: dxfFileName, sha256, byteLength }))
      .min(1)
      .optional(),
    card: cardSchema.optional(),
  }),
  pieces: z.array(
    z.object({
      pieceId: identifier,
      pieceLineKey: identifier,
      block: identifier,
      displayName: identifier.optional(),
      grainDegrees: z.number(),
      contours: z.array(contour).length(1),
    }),
  ),
  draftSheets: draftSheetsSchema.optional(),
  darts: shirtDartsSchema.optional(),
  elastic: elasticSchema.optional(),
  gradeSizes: z.array(identifier).min(2).optional(),
  layers: z
    .array(
      z.object({
        pieceId: identifier,
        sourceId: identifier,
        side: z.enum(['over', 'under']),
      }),
    )
    .optional(),
  layerGuides: z.array(shirtLayerGuideSchema).optional(),
  seams: z.array(
    z.object({
      id: identifier,
      name: identifier,
      operationNumber: z.number().int().positive(),
      direction: z.enum(['same', 'reversed']),
      stitchOn: z.enum(['sewing', 'cut']).optional(),
      notchSections: z.literal(true).optional(),
      proportional: z.literal(true).optional(),
      skipFoldMirror: z.literal(true).optional(),
      constructionRole: seamRole.optional(),
      plannedRatio: z.number().positive().finite().optional(),
      equalLength: z.literal(true).optional(),
      finish: seamFinishSchema.optional(),
      zipper: zipperSchema.optional(),
      pressFlat: z.literal(true).optional(),
      allowancePress: allowancePressSchema.optional(),
      sectionEase: sectionEaseSchema.optional(),
      sideA: seamSide,
      sideB: seamSide,
      sideATail: z.array(seamSide).min(1).max(15).optional(),
      sideBTail: z.array(seamSide).min(1).max(15).optional(),
    }),
  ),
  placements: z.array(placement),
  panelLayout: layoutSchema.optional(),
  mannequin: z
    .object({
      modelId: z.number().int().positive().optional(),
      name: identifier,
      gender: z.string().optional(),
      measurements: z
        .array(
          z.object({
            name: z.string().regex(/^BODY_MEASUREMENT_NAME_(?!UNKNOWN$|UNSPECIFIED$)[A-Z0-9_]+$/),
            valueMm: z.number().positive(),
          }),
        )
        .min(1),
      edited: z.array(z.string()).optional(),
      pose: z.unknown().optional(),
    })
    .optional(),
  fabric: z
    .custom<ClothMaterialV1>((value) => {
      try {
        return !!value && validateClothMaterialV1(value as ClothMaterialV1).length === 0;
      } catch {
        return false;
      }
    })
    .optional(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  preview: png.extend({ path: z.literal(previewPath) }).optional(),
  colorways: shirtColorwaysSchema.optional(),
  surfaceMeasurements: shirtSurfaceMeasurementsSchema.optional(),
  pointsOfMeasure: shirtPomsSchema.optional(),
  measurementSpec: shirtMeasurementSpecSchema.optional(),
  callouts: shirtCalloutsSchema.optional(),
  seamAllowances: z
    .array(
      z.object({
        pieceId: identifier,
        millimetres: z.number().min(0).max(100),
      }),
    )
    .optional(),
  fasteners: z.array(shirtFastenerSchema).optional(),
  shirtReference: shirtReferenceSchema.optional(),
  interfacings: z
    .array(
      interfacingSchema.extend({
        pieceId: identifier,
        areaMm2: z.number().positive(),
        quantity: z.number().int().positive(),
      }),
    )
    .optional(),
  edgeFinishes: z
    .array(
      z.object({
        pieceId: identifier,
        edges: z.array(edgeFinishSchema).min(1),
      }),
    )
    .optional(),
  tablePlacements: savedTable,
  seamTurns: z.literal(true).optional(),
  patternMarks: archiveMarks.optional(),
  artwork: z
    .array(
      png.extend({
        pieceId: identifier,
        placement: z
          .object({
            name: identifier,
            widthMm: z.number().positive(),
            heightMm: z.number().positive(),
            xMm: z.number(),
            yMm: z.number(),
            rotationDeg: z.number(),
            flipX: z.boolean(),
            flipY: z.boolean(),
            repeat: z.boolean(),
          })
          .optional(),
        path: z.string().regex(/^artwork\/[1-9]\d*\.png$/),
        fileName: identifier,
      }),
    )
    .optional(),
});

function requireUnique<T>(items: readonly T[], label: string) {
  if (new Set(items).size !== items.length) throw new Error(`Duplicate ${label} in project.`);
}

function validateSeamSide(
  side: z.infer<typeof seamSide>,
  cut: z.infer<typeof contour> | undefined,
) {
  const [start, end] = side.range;
  const vertices = cut?.vertices;
  const startIndex = vertices?.findIndex(({ vertexId }) => vertexId === side.vertexIds[0]) ?? -1;
  if (!vertices || cut.contourId !== side.contourId || start >= end || startIndex < 0)
    throw new Error(`Invalid seam range on ${side.pieceId}.`);
  const endIndex = startIndex + side.vertexIds.length - 1;
  const steps = endIndex - startIndex;
  if (
    steps >= vertices.length ||
    !side.vertexIds.every((id, i) => vertices[(startIndex + i) % vertices.length]!.vertexId === id)
  ) {
    throw new Error(`Seam endpoints or ordered vertices do not match ${side.pieceId}.`);
  }
  if (side.crossesOrigin && endIndex < vertices.length)
    throw new Error(`Invalid seam direction on ${side.pieceId}.`);
  const expected = seamWalkRange(vertices, startIndex, steps, side.trim);
  if (Math.abs(expected[0] - start) > 1e-10 || Math.abs(expected[1] - end) > 1e-10)
    throw new Error(`Seam endpoints do not match ${side.pieceId}.`);
  const points = trimSeamSamples(
    side.vertexIds.map((_, i) => vertices[(startIndex + i) % vertices.length]!.pointMm),
    side.trim,
  );
  let lengthMm = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    lengthMm += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (Math.abs(lengthMm - side.lengthMm) > 1e-6)
    throw new Error(`Seam length does not match the cut contour of ${side.pieceId}.`);
}

export type ShirtProjectDocument = Omit<z.infer<typeof projectSchema>, 'mannequin'> & {
  mannequin?: {
    modelId?: number;
    name: string;
    gender?: string;
    measurements: { name: string; valueMm: number }[];
    edited?: string[];
    pose?: ModelMannequinPoseDocumentV2;
  };
};

/** Validate a decoded project.json, including references back to its native cut contours. */
function assertProjectPointBindings(marks: readonly PatternMark[]) {
  syncStations([], marks);
  for (const m of marks) {
    const r = m.internalRecipe;
    if (r?.kind === 'topstitch') {
      const ref = r.reference;
      if (
        !m.stitchMm ||
        m.mode !== 'line' ||
        (ref.kind === 'mark' &&
          !marks.some(
            (o) =>
              o.id === ref.markId &&
              o.pieceId === m.pieceId &&
              o.internalRecipe?.kind !== 'topstitch',
          ))
      )
        throw Error('Missing topstitch reference.');
    }
  }
  const overrides = new Set<string>();
  for (const mark of marks) {
    if (!mark.internalSource) continue;
    const key = JSON.stringify([mark.pieceId, mark.internalSource]);
    const drill = mark.mode === 'drill';
    if (
      overrides.has(key) ||
      !canLinkPatternMark(mark) ||
      mark.guideline ||
      !mark.internalSource.startsWith(drill ? 'drill/' : 'internal/') ||
      (drill
        ? mark.points.length !== 1
        : !['line', 'polygon', 'curve'].includes(mark.mode) ||
          mark.points.length < (mark.mode === 'polygon' ? 3 : 2))
    )
      throw new Error('Invalid or duplicate internal line source.');
    overrides.add(key);
  }
  if (!marks.some((m) => patternReferences(m).length)) return;
  const dependencies = new Map(marks.map(({ id }) => [id, 0]));
  const dependants = new Map<string, string[]>();

  for (const mark of marks) {
    for (const { index } of mark.pointBindings ?? []) {
      if (!canLinkPatternMark(mark) || index >= mark.points.length)
        throw new Error('A point binding refers to an unknown control point.');
    }
    for (const reference of patternReferences(mark)) {
      if (reference.kind !== 'mark' || !dependencies.has(reference.markId)) continue;
      const linked = dependants.get(reference.markId) ?? [];
      linked.push(mark.id);
      dependants.set(reference.markId, linked);
      dependencies.set(mark.id, dependencies.get(mark.id)! + 1);
    }
  }

  const ready = [...dependencies].filter(([, count]) => count === 0).map(([id]) => id);
  for (let cursor = 0; cursor < ready.length; cursor++) {
    for (const target of dependants.get(ready[cursor]!) ?? []) {
      const remaining = dependencies.get(target)! - 1;
      dependencies.set(target, remaining);
      if (remaining === 0) ready.push(target);
    }
  }
  if (ready.length !== dependencies.size)
    throw new Error('The saved project contains circular point bindings.');
}

export function parseShirtProject(value: unknown): ShirtProjectDocument {
  const parsed = projectSchema.safeParse(value);
  if (!parsed.success) {
    if (
      parsed.error.issues.some(
        (issue) =>
          issue.path[0] === 'requiredFeatures' ||
          (issue.path[0] === 'editable' && issue.code === 'unrecognized_keys'),
      )
    )
      throw Error('This project needs a newer editor. Open it in the version that saved it.');
    throw parsed.error;
  }
  const { mannequin, ...project } = parsed.data;
  const required = project.requiredFeatures;
  if (required) {
    const expected = gradingFeatures(project.editable);
    if (
      !expected ||
      expected.length !== required.length ||
      expected.some((k) => !required.includes(k))
    )
      throw Error('The saved project is incomplete. Open the original project ZIP.');
  }
  const origin = project.editable?.gradingOrigin;
  if (
    origin &&
    (origin.base === project.size ||
      project.editable?.draftName ||
      !origin.geometry.grading?.sheets.length ||
      origin.geometry.grading.sheets.some(
        (sheet) => (sheet.projectSize ?? sheet.base) !== origin.base,
      ))
  )
    throw new Error('Review the saved grading base.');
  if (project.editable?.sizeRange && !required) throw Error('Missing required size range data.');
  if (project.source.expandedSha256 && !project.gradingRules)
    throw new Error('The saved project needs its original grading rules.');
  if (!project.pieces.length && !project.draftSheets?.length)
    throw new Error('The project must contain a piece or a draft sheet.');
  const pieceIds = project.pieces.map(({ pieceId }) => pieceId);
  requireUnique(pieceIds, 'piece IDs');
  validateArchiveMarks(project.patternMarks, pieceIds);
  if (
    project.patternMarks?.some(
      ({ mode, notchDistance, edges }) =>
        notchDistance && (mode !== 'notch' || !edges || edges[0] === edges[1]),
    )
  )
    throw new Error('A fixed notch needs two distinct contour points.');
  const held = new Set<string>();
  for (const mark of project.patternMarks ?? []) {
    if (!mark.hold) continue;
    const key = JSON.stringify([mark.pieceId, 'frozen' in mark.hold]);
    if (
      mark.mode !== 'line' ||
      !mark.guideline ||
      !pieceIds.includes(mark.pieceId) ||
      held.has(key)
    )
      throw new Error('Invalid held piece.');
    held.add(key);
  }
  const skipped = new Set<string>();
  for (const mark of project.patternMarks ?? []) {
    if (!mark.skipFitting) continue;
    if (
      mark.mode !== 'line' ||
      !mark.guideline ||
      mark.points.length ||
      mark.meshMm ||
      mark.hold ||
      mark.iron ||
      mark.clothFold ||
      !pieceIds.includes(mark.pieceId) ||
      skipped.has(mark.pieceId)
    )
      throw new Error('Invalid skipped piece.');
    skipped.add(mark.pieceId);
  }
  if (skipped.size && skipped.size === pieceIds.length) throw new Error('Missing active fabric.');
  const meshed = new Set<string>();
  for (const mark of project.patternMarks ?? []) {
    if (mark.meshMm === undefined) continue;
    if (
      mark.mode !== 'line' ||
      !mark.guideline ||
      !pieceIds.includes(mark.pieceId) ||
      meshed.has(mark.pieceId)
    )
      throw new Error('Invalid mesh piece.');
    meshed.add(mark.pieceId);
  }
  if (
    project.patternMarks?.some(
      ({ iron, pieceId, mode, guideline }) =>
        iron &&
        (mode !== 'line' ||
          !guideline ||
          iron.upper.pieceId !== pieceId ||
          !pieceIds.includes(pieceId) ||
          !pieceIds.includes(iron.lower.pieceId)),
    )
  )
    throw new Error('Missing iron layer.');
  if (
    project.patternMarks?.some(
      (m) =>
        m.foldAtSeam &&
        (m.mode !== 'line' ||
          !m.foldGuide ||
          !m.guideline ||
          m.iron ||
          m.clothFold ||
          m.points.length < 2 ||
          !pieceIds.includes(m.pieceId)),
    )
  )
    throw new Error('Invalid fold at seam.');
  if (project.patternMarks) assertProjectPointBindings(project.patternMarks);
  if (project.darts?.some(({ pieceId }) => !pieceIds.includes(pieceId)))
    throw new Error('A dart refers to an unknown piece.');
  if (project.elastic?.some(({ pieceId }) => !pieceIds.includes(pieceId)))
    throw new Error('An elastic operation refers to an unknown piece.');
  if (project.shirtReference?.some(({ pieceId }) => !pieceIds.includes(pieceId)))
    throw new Error('The reference layout refers to an unknown piece.');
  requireUnique(
    (project.interfacings ?? []).map(({ pieceId }) => pieceId),
    'interfacing pieces',
  );
  if (project.interfacings?.some(({ pieceId }) => !pieceIds.includes(pieceId)))
    throw new Error('An interfacing refers to an unknown piece.');
  requireUnique(
    (project.fasteners ?? []).map(({ id }) => id),
    'fasteners',
  );
  if (
    project.fasteners?.some(
      ({ a, b }) => !pieceIds.includes(a.pieceId) || !pieceIds.includes(b.pieceId),
    )
  )
    throw new Error('A fastener refers to an unknown piece.');
  const allowanceIds = (project.seamAllowances ?? []).map(({ pieceId }) => pieceId);
  requireUnique(allowanceIds, 'seam allowances');
  if (allowanceIds.some((id) => !pieceIds.includes(id)))
    throw new Error('A seam allowance refers to an unknown piece.');
  requireUnique(
    project.pieces.map(({ block }) => block),
    'DXF blocks',
  );
  requireUnique(
    project.pieces.map(({ contours }) => contours[0]!.contourId),
    'contour IDs',
  );
  const cuts = new Map(project.pieces.map(({ pieceId, contours }) => [pieceId, contours[0]!]));
  requireUnique(
    (project.edgeFinishes ?? []).map(({ pieceId }) => pieceId),
    'edge finish pieces',
  );
  requireUnique(
    (project.edgeHolds ?? []).map(({ id }) => id),
    'edge holds',
  );
  for (const { runs } of project.edgeHolds ?? []) {
    for (const { pieceId, target } of runs) {
      const cut = cuts.get(pieceId);
      const known =
        cut &&
        (target.type === 'edge'
          ? [target.from, target.to].every((id) => cut.vertices.some((v) => v.vertexId === id))
          : project.patternMarks?.some(
              (mark) => mark.pieceId === pieceId && mark.id === target.markId,
            ));
      if (!known) throw Error('A held edge refers to a removed piece, point or fold line.');
    }
  }
  for (const { pieceId, edges } of project.edgeFinishes ?? []) {
    const cut = cuts.get(pieceId);
    if (!cut) throw new Error('An edge finish refers to an unknown piece.');
    requireUnique(
      edges.map(({ from }) => from),
      'edge finishes',
    );
    for (const { from, to } of edges) {
      const index = cut.vertices.findIndex(({ vertexId }) => vertexId === from);
      if (index < 0 || cut.vertices[(index + 1) % cut.vertices.length]!.vertexId !== to)
        throw new Error('An edge finish refers to an unknown edge.');
    }
  }
  for (const { contourId, vertices } of cuts.values()) {
    requireUnique(
      vertices.map(({ vertexId }) => vertexId),
      'vertex IDs',
    );
    if (
      vertices[0]!.normalizedArc !== 0 ||
      vertices.at(-1)!.normalizedArc >= 1 ||
      vertices.some(
        ({ normalizedArc }, i) => i > 0 && normalizedArc <= vertices[i - 1]!.normalizedArc,
      )
    ) {
      throw new Error(`Invalid ordered arc coordinates on ${contourId}.`);
    }
  }
  requireUnique(
    project.placements.map(({ pieceId }) => pieceId),
    'placement IDs',
  );
  if (
    project.placements.length !== cuts.size ||
    project.placements.some(({ pieceId }) => !cuts.has(pieceId))
  )
    throw new Error('The project must contain one placement per piece.');
  project.placements.forEach(assertDxfGarmentExplicitRigidPlacementV1);

  requireUnique(
    project.seams.map(({ id }) => id),
    'seam IDs',
  );
  if (project.skippedSeamIds?.some((id) => !project.seams.some((seam) => seam.id === id)))
    throw new Error('A skipped operation refers to an unknown seam.');
  requireUnique(
    project.seams.map(({ operationNumber }) => operationNumber),
    'operation numbers',
  );
  for (const { id, sideA, sideB, sideATail = [], sideBTail = [] } of project.seams) {
    const spans = [sideA, ...sideATail, sideB, ...sideBTail];
    spans.forEach((side) => validateSeamSide(side, cuts.get(side.pieceId)));
    if (spans.some((span, i) => spans.slice(0, i).some((other) => seamSpansOverlap(span, other))))
      throw new Error(`Overlapping seam sides on ${id}.`);
  }

  if (project.tablePlacements) {
    const keys = new Set(
      project.pieces.map(({ pieceId, pieceLineKey }) =>
        patternImportDxfPhaseECadTablePieceKeyV1(pieceId, pieceLineKey),
      ),
    );
    requireUnique(
      project.tablePlacements.map(({ key }) => key),
      '2D placement keys',
    );
    if (project.tablePlacements.some(({ key }) => !keys.has(key)))
      throw new Error('2D placement references a piece outside the project.');
  }

  if (project.artwork) {
    requireUnique(
      project.artwork.map(({ pieceId }) => pieceId),
      'artwork piece IDs',
    );
    requireUnique(
      project.artwork.map(({ path }) => path),
      'artwork paths',
    );
    if (project.artwork.some(({ pieceId }) => !cuts.has(pieceId)))
      throw new Error('Artwork references a piece outside the project.');
  }

  if (!mannequin) return project;
  requireUnique(
    mannequin.measurements.map(({ name }) => name),
    'body measurements',
  );
  return {
    ...project,
    mannequin: {
      ...(mannequin.modelId ? { modelId: mannequin.modelId } : {}),
      name: mannequin.name,
      ...(mannequin.gender ? { gender: mannequin.gender } : {}),
      measurements: mannequin.measurements,
      ...(mannequin.edited?.length ? { edited: mannequin.edited } : {}),
      ...(mannequin.pose === undefined
        ? {}
        : { pose: decodeModelMannequinPoseDocumentV2(mannequin.pose) }),
    },
  };
}

async function primaryDxf(fixture: ShirtFixture, source: ShirtDxfSource) {
  // Blob snapshots an ArrayBuffer before hashing or passing it to the browser.
  const loaded = new Blob([source.bytes], { type: 'application/dxf' });
  const expected = source.originals?.[0]?.sha256 ?? fixture.sha256;
  if (
    !loaded.size ||
    (await sha256Hex(loaded)) !== expected ||
    (source.originals && (await sheetSetDigest(source.originals, source.card)) !== fixture.sha256)
  )
    throw new Error('The source DXF does not match the loaded shirt.');
  const blob =
    source.uploadedBytes === undefined
      ? loaded
      : new Blob([source.uploadedBytes], { type: 'application/dxf' });
  if (!blob.size) throw new Error('The uploaded DXF is empty.');
  const fileName = dxfFileName.safeParse(source.fileName.split(/[/\\]/).at(-1));
  return { blob, fileName: fileName.success ? fileName.data : 'original.dxf' };
}

export async function makeShirtDxfDownload(fixture: ShirtFixture, source: ShirtDxfSource) {
  const primary = await primaryDxf(fixture, source);
  if (!source.originals) return primary;
  const entries: Zippable = {};
  for (const [i, { file }] of source.originals.entries()) {
    const name = dxfFileName.parse(file.name);
    entries[i + 1 + '/' + name] = new Uint8Array(await file.arrayBuffer());
  }
  return {
    blob: new Blob([new Uint8Array(zipSync(entries))], { type: 'application/zip' }),
    fileName: 'sheets.zip',
  };
}

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const pngEndChunk = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];

function hasProjectPngStructure(header: Uint8Array, tail: Uint8Array) {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  return (
    pngSignature.every((byte, i) => header[i] === byte) &&
    view.getUint32(8) === 13 &&
    view.getUint32(12) === 0x49484452 &&
    view.getUint32(16) !== 0 &&
    view.getUint32(20) !== 0 &&
    pngEndChunk.every((byte, i) => tail[i] === byte)
  );
}

export async function canArchiveShirtProjectPng(blob: Blob) {
  if (blob.size < 45) return false;
  const [header, tail] = await Promise.all([
    blob.slice(0, 24).arrayBuffer(),
    blob.slice(-pngEndChunk.length).arrayBuffer(),
  ]);
  return hasProjectPngStructure(new Uint8Array(header), new Uint8Array(tail));
}

async function readPng(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length < 45 || !hasProjectPngStructure(bytes, bytes.subarray(-pngEndChunk.length)))
    throw new Error('Project images must be PNG files.');

  return {
    bytes,
    mimeType: 'image/png',
    sha256: await sha256Hex(bytes),
    byteLength: bytes.length,
  } as const;
}

export async function makeShirtProjectDownload(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  {
    placements,
    mannequin,
    fabric,
    color,
    colorways,
    previewPng,
    artwork,
    patternMarks,
    draftSheets,
    darts,
    elastic,
    tablePlacements,
    shirtReference,
    surfaceMeasurements,
    pointsOfMeasure,
    measurementSpec,
    callouts,
    editable,
    gradingRules,
    sizeSnapshot,
    collectSizeRange,
    skippedSeamIds,
  }: ShirtProjectState,
  mode: 'export' | 'recovery' = 'export',
) {
  const range =
    sizeSnapshot ??
    // Recovery may supply the last snapshot from before a competing write.
    // Never overwrite that snapshot with another tab's current construction marks.
    (editable && !source.draft && !collectSizeRange && !editable.gradingOrigin
      ? await captureSizeRange(fixture, source, gradingRules)
      : undefined);
  const [original, preview, prints] = await Promise.all([
    primaryDxf(fixture, source),
    previewPng ? readPng(previewPng) : undefined,
    Promise.all(
      Array.from(artwork ?? [], async ([pieceId, image], index) => {
        return {
          pieceId,
          path: `artwork/${index + 1}.png`,
          fileName: image.fileName,
          placement: image.placement,
          ...(await readPng(image.bytes)),
        };
      }),
    ),
  ]);
  const sheets =
    editable?.gradingOrigin?.geometry.grading?.sheets ?? editable?.geometry.grading?.sheets;
  const gradedCuts =
    mode === 'export' && (source.draft || sheets?.length)
      ? makeShirtGradedCutsDxf(
          fixture,
          source,
          sheets?.flatMap((sheet) => sheet.sizes),
        )
      : undefined;
  const saved = editable && {
    ...editable,
    sizeRange: range ? range.archive : await collectSizeRange?.(),
  };
  const ruleBytes = gradingRules ? await gradingRules.arrayBuffer() : undefined;
  const rules =
    gradingRules && ruleBytes?.byteLength
      ? {
          fileName: gradingRules.name,
          byteLength: ruleBytes.byteLength,
          sha256: await sha256Hex(ruleBytes),
          path: rulesPath,
        }
      : undefined;
  const uploaded = source.uploadedBytes !== undefined;
  const project = parseShirtProject({
    ...projectExtensions.parse(source.rangeFiles?.extensions ?? source.extensions ?? {}),
    schemaVersion: projectSchemaVersion,
    requiredFeatures: gradingFeatures(saved),
    editable: saved,
    skippedSeamIds,
    gradingRules: rules,
    size: fixture.projection.sizeToken,
    units: { pattern: 'mm', placement: 'm' },
    source: {
      fileName: original.fileName,
      path: sourcePath,
      sha256: uploaded
        ? await sha256Hex(original.blob)
        : source.originals?.[0]?.sha256 ?? fixture.sha256,
      sheets: source.originals
        ?.slice(1)
        .map(({ file, sha256 }) => ({ fileName: file.name, byteLength: file.size, sha256 })),
      card: source.card,
      byteLength: original.blob.size,
      expandedSha256: uploaded ? fixture.sha256 : undefined,
    },
    pieces: fixture.pieces.map((piece) => ({
      ...piece,
      displayName: fixture.pieceDisplayNames.get(piece.pieceId),
    })),
    gradeSizes: gradedCuts?.tokens,
    seams: fixture.seams,
    layers: fixture.authoredLayers,
    layerGuides: fixture.layerGuides?.length ? fixture.layerGuides : undefined,
    seamAllowances: fixture.authoredAllowances?.size
      ? Array.from(fixture.authoredAllowances, ([pieceId, millimetres]) => ({
          pieceId,
          millimetres,
        }))
      : undefined,
    fasteners: fixture.authoredFasteners,
    interfacings: fixture.authoredInterfacings?.size
      ? Array.from(
          fixture.authoredInterfacings,
          ([pieceId, { article, insetMm, insetNet, weight, shape, grain, areaMm2, quantity }]) => ({
            pieceId,
            article,
            insetMm,
            insetNet,
            weight,
            shape,
            grain,
            areaMm2,
            quantity,
          }),
        )
      : undefined,
    edgeFinishes: fixture.authoredFinishes?.size
      ? Array.from(fixture.authoredFinishes, ([pieceId, edges]) => ({ pieceId, edges }))
      : undefined,
    placements,
    panelLayout: fixture.panelLayout,
    seamTurns: fixture.sheetLayers?.folds?.some((m) => m.foldAtSeam) ? true : undefined,
    patternMarks: patternMarks?.length ? patternMarks : undefined,
    draftSheets: draftSheets?.length ? draftSheets : undefined,
    darts: darts?.length ? darts : undefined,
    elastic: elastic?.length ? elastic : undefined,
    shirtReference,
    tablePlacements: tablePlacements?.length ? tablePlacements : undefined,
    surfaceMeasurements: surfaceMeasurements?.length ? surfaceMeasurements : undefined,
    pointsOfMeasure: pointsOfMeasure?.length ? pointsOfMeasure : undefined,
    measurementSpec,
    callouts,
    mannequin,
    fabric,
    color,
    colorways,
    preview: preview ? { ...preview, path: previewPath } : undefined,
    artwork: prints.length ? prints : undefined,
  });
  const archivedRange = project.editable?.sizeRange;
  const archived = {
    ...project,
    patternMarks: project.patternMarks?.map(encodeArchiveMark),
    editable: archivedRange?.construction
      ? {
          ...project.editable,
          sizeRange: {
            ...archivedRange,
            construction: archivedRange.construction.map((row) => ({
              ...row,
              marks: row.marks.map(encodeArchiveMark),
            })),
          },
        }
      : project.editable,
  };
  const entries: Zippable = {
    'project.json': strToU8(
      JSON.stringify(archived, null, mode === 'export' ? 2 : undefined) + '\n',
    ),
    [sourcePath]: new Uint8Array(await original.blob.arrayBuffer()),
  };
  for (const [i, { file }] of source.originals?.slice(1).entries() ?? []) {
    entries['source/sheets/' + i + '.dxf'] = new Uint8Array(await file.arrayBuffer());
  }
  if (mode === 'export' && (source.draft || editable) && fixture.pieces.length) {
    const current = makeShirtPatternDxf(fixture, source, undefined, 'draft');
    entries['patterns/current.dxf'] = new Uint8Array(await current.blob.arrayBuffer());
    for (const { name, dxfText } of makeShirtSlotDxfs(fixture, source))
      entries['patterns/slots/' + name + '.dxf'] = strToU8(dxfText);
  }
  if (gradedCuts)
    entries['patterns/graded-cuts.dxf'] = new Uint8Array(await gradedCuts.blob.arrayBuffer());
  if (mode === 'export') {
    shirtInterfacingSheets(fixture).forEach(({ filename, dxfText }) => {
      entries['interfacing/' + filename] = strToU8(dxfText);
    });
  }
  if (rules && ruleBytes) entries[rulesPath] = new Uint8Array(ruleBytes);
  if (preview) entries[previewPath] = [preview.bytes, { level: 0 }];
  for (const { path, bytes } of prints) entries[path] = [bytes, { level: 0 }];
  range?.assertCurrent();
  return {
    blob: new Blob(
      [new Uint8Array(mode === 'export' ? zipSync(entries) : zipSync(entries, { level: 0 }))],
      { type: 'application/zip' },
    ),
    fileName: `lekalo-shirt-${project.size}.zip`,
  };
}

/** The same archive standing on another model; every other file and field stays as it was saved. */
export async function withProjectMannequin(archive: Blob, mannequin: MannequinChoice) {
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  if (!entries['project.json']) throw new Error('This archive does not contain a Lekalo project.');
  const project = { ...JSON.parse(strFromU8(entries['project.json'])), mannequin };
  parseShirtProject(project);
  const changed: Zippable = {};
  for (const [path, bytes] of Object.entries(entries))
    changed[path] = path.endsWith('.png') ? [bytes, { level: 0 }] : bytes;
  changed['project.json'] = strToU8(JSON.stringify(project, null, 2) + '\n');
  return new Blob([new Uint8Array(zipSync(changed))], { type: 'application/zip' });
}

export async function readShirtProjectArchive(archive: File) {
  const limit = 120 * 1024 * 1024;
  if (!archive.size || archive.size > limit) throw new Error('Choose a project ZIP under 120 MB.');
  let extracted = 0;
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()), {
    filter(info) {
      const accepted =
        info.name === 'project.json' ||
        info.name === sourcePath ||
        info.name === rulesPath ||
        /^source\/sheets\/\d+\.dxf$/.test(info.name) ||
        /^artwork\/\d+\.png$/i.test(info.name);
      if (accepted && (extracted += info.originalSize) > limit)
        throw new Error('The saved project is too large to open.');
      return accepted;
    },
  });
  if (!entries['project.json']) throw new Error('This archive does not contain a Lekalo project.');
  const project = parseShirtProject(JSON.parse(strFromU8(entries['project.json'])));
  if (!project.editable)
    throw new Error('This project was exported without editable workspace data.');
  async function verified(path: string, meta: { byteLength: number; sha256: string }) {
    const bytes = entries[path];
    if (
      !bytes ||
      bytes.byteLength !== meta.byteLength ||
      (await sha256Hex(new Uint8Array(bytes).buffer)) !== meta.sha256
    )
      throw new Error('An archived file is missing or has changed.');
    return new Uint8Array(bytes);
  }
  const bytes = await verified(sourcePath, project.source);
  const file = new File([bytes], project.source.fileName);
  const sheets =
    project.source.sheets &&
    (await Promise.all(
      project.source.sheets.map(
        async (meta, index) =>
          new File([await verified('source/sheets/' + index + '.dxf', meta)], meta.fileName),
      ),
    ));
  const rules = project.gradingRules;
  const rul = rules ? new File([await verified(rulesPath, rules)], rules.fileName) : undefined;
  const id = uuidv4();
  const extensions = projectExtensions.parse(project);
  const document: ActivePatternSource = project.editable.draftName
    ? { kind: 'draft', extensions, id, name: project.editable.draftName, size: project.size }
    : {
        file,
        rul,
        sheets,
        card: project.source.card,
        archiveId: id,
        extensions,
        gradingBase: project.editable.gradingOrigin?.base,
        size: project.size,
        panelLayout: project.panelLayout,
      };
  const artwork = await Promise.all(
    (project.artwork ?? []).map(async (item) => ({
      ...item,
      blob: new Blob([await verified(item.path, item)], { type: 'image/png' }),
    })),
  );
  const range = project.editable.sizeRange;
  if (range && !('file' in document)) throw Error('A saved size range needs a source pattern.');
  const rangeEntries =
    range && 'file' in document
      ? await restoreSizeRange(document, project.size, range, assertProjectPointBindings)
      : [];
  return {
    document,
    project,
    editable: project.editable,
    artwork,
    rangeEntries,
    sizeEntries: rangeEntries,
  };
}

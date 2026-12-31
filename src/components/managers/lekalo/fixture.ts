import { groupLooseDrawing } from './loose-pattern';
import {
  nativeRanks,
  nativeGrain,
  declaredHalf,
  fusedCutOnly,
  type NativeRanks,
} from './native-release';
import { fileSha256Hex } from 'lib/features/sha256';
import type { AllowancePress, SectionEase } from './seam-pressing';
import type { PatternSlotKey } from './pattern-slots';
import type { PieceHold } from './piece-hold';
import type { LayerPress } from './iron';
import type { SheetLayers, SheetFabric } from './sheet-layers';
import type { Zipper } from './zipper';
import type { StitchFinish } from './stitch-finish';
import type { SeamFinish } from './seam-finish';
import type { SeamEndTrim } from './seam-span';
import type { CadTablePieceFeatures } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-features-v1';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { RUL_SAME_PLACE_MM } from 'lib/pattern-import/adapters/rul';
import { minimumNotchSectionMm } from './seam-span';
import { ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { distanceToPolyline } from 'lib/grade-map/geom';
import { dxfFastPath, readDxf } from 'lib/pattern-import/adapters/dxf';
import { segmentDxf } from 'components/managers/lekalo/vendor/lib/pattern-import/adapters/dxf/segment';
import type { DxfPieceCandidate } from 'components/managers/lekalo/vendor/lib/pattern-import/adapters/dxf/dxf-types';
import {
  PATTERN_IMPORT_DXF_PRODUCT_PHASE_E_ASSEMBLY_PROJECTION_V1,
  type PatternImportDxfProductPhaseEAssemblyProjectionV1,
} from 'lib/pattern-import/dxf-product-phase-e-assembly-workbench-v1';
import assembly from './assembly.json';
import { layoutSchema, type PanelLayout } from './torso-placement';
import type { ShirtEdgeFinish, ShirtHemStrip } from './edge-finishing';
import type { EdgeFinishStroke } from './edge-treatment-geometry';
import type { ShirtFastener } from './fasteners';
import type { DrillFeature, InternalFeature } from 'lib/pattern-import/types';
import type { InterfacingSource, ProjectedShirtInterfacing } from './interfacing';
import type { ShirtLayerGuide } from './layer-guides';
import type { ElasticPaths } from './elastic';
import type { ProjectedDart } from './darts';
import type { PatternMark } from './pattern-marks';
import type { AllowanceProfile } from './seam-allowance';
import type { GradeSheet } from './grading/document';
import type { WorkspacePatternGeometry } from './workspace-pieces';

export const SHIRT_SCOPE = 'TECH_CARD_BOM_PURPOSE_MAIN';

export type ShirtPoint = Readonly<{ x: number; y: number }>;

export type GradeArtwork = {
  features?: CadTablePieceFeatures;
  sewing?: readonly ShirtPoint[];
  darts?: readonly ProjectedDart[];
  hardware?: readonly import('./grading/hardware').HardwareGlyph[];
  fastenerMarks?: ReadonlySet<object>;
};

function nativeFeatures(
  native: DxfPieceCandidate['dxf'],
  sewing?: readonly ShirtPoint[],
  grainDirected?: boolean,
): CadTablePieceFeatures {
  const { features } = native;
  return {
    pieceLabel: native.savedDisplayName ?? native.identity,
    materialLabel: null,
    quantity: native.quantity ?? native.instances ?? 1,
    grain: features.find((feature) => feature.kind === 'grain') ?? null,
    grainDirected,
    fold: features.find((feature) => feature.kind === 'fold') ?? null,
    internal: features
      .filter((feature) => feature.kind === 'internal')
      .filter((feature) => !(feature.closed && sewing && sameSewingOutline(feature.pts, sewing))),
    notches: features.filter((feature) => feature.kind === 'notch'),
    drills: features.filter((feature) => feature.kind === 'drill'),
    pointMarks: native.pointMarks,
    textMarks: native.textMarks,
  };
}
type Triple = readonly [number, number, number];

export type ShirtFixture = Awaited<ReturnType<typeof prepareLekaloShirtFixture>> &
  Readonly<{
    archiveId?: string;
    panelLayout?: PanelLayout;
    /** Unedited pattern whose guides were expanded with the same grading rules. */
    gradeSource?: ShirtFixture;
    importedGrading?: ReadonlyMap<string, GradeSheet>;
    /** Source table only. Rebuilt on opening the project's original DXF and RUL. */
    importedRuleTable?: import('lib/pattern-import/adapters/rul').RulTable;
    gradeSeamMatches?: readonly import('./grading/seam-registration').SeamMatch[];
    gradingOrigin?: Readonly<{ base: string; geometry: WorkspacePatternGeometry }>;
    /** Derived from the opened source, never accepted from an archive. */
    gradingOriginKey?: string;
    chestGradeSource?: ShirtFixture;
    chestGradeFixtures?: ReadonlyMap<string, ShirtFixture>;
    confirmedZero?: ReadonlySet<string>;
    /** Imported fusible parts that have no independent sewing path. */
    sewingFromCut?: ReadonlySet<string>;
    stitchInsets?: ReadonlyMap<string, number>;
    patternSlots?: ReadonlyMap<string, PatternSlotKey>;
    sheetLayers?: SheetLayers;
    layerByPiece?: ReadonlyMap<string, number>;
    fabricByPiece?: ReadonlyMap<string, SheetFabric & { grainDegrees: number }>;
    authoredElastic?: readonly ElasticPaths[];
    authoredDarts?: readonly ProjectedDart[];
    authoredDartCuts?: ReadonlyMap<string, readonly ShirtPoint[]>;
    rejectedDarts?: readonly Readonly<{ id: string; reason: string }>[];
    authoredPatternMarks?: readonly PatternMark[];
    finishingCuts?: ReadonlyMap<string, readonly ShirtPoint[]>;
    authoredAllowances?: ReadonlyMap<string, number>;
    allowanceProfiles?: ReadonlyMap<string, AllowanceProfile>;
    authoredPins?: readonly Readonly<{
      pieceId: string;
      points: readonly ShirtPoint[];
      scope?: 'box' | 'lasso' | 'piece';
    }>[];
    authoredTopstitches?: readonly Readonly<{
      id: string;
      pieceId: string;
      points: readonly ShirtPoint[];
      stitchMm: number;
      finish?: StitchFinish;
    }>[];
    authoredInterfacings?: ReadonlyMap<string, ProjectedShirtInterfacing>;
    authoredFasteners?: readonly ShirtFastener[];
    sourcePlacketDrills?: ReadonlyMap<string, readonly DrillFeature[]>;
    projectedFastenerMarks?: ReadonlySet<DrillFeature | InternalFeature>;
    authoredLayers?: readonly Readonly<{
      pieceId: string;
      sourceId: string;
      side: 'over' | 'under';
    }>[];
    layerGuides?: readonly ShirtLayerGuide[];
    layerPresses?: readonly LayerPress[];
    meshByPiece?: ReadonlyMap<string, number>;
    pieceHolds?: Readonly<Record<string, PieceHold>>;
    authoredHems?: ReadonlyMap<string, readonly ShirtHemStrip[]>;
    authoredHemShells?: ReadonlyMap<string, readonly ShirtPoint[]>;
    authoredEdgeStitches?: ReadonlyMap<
      string,
      readonly import('./edge-treatment-geometry').EdgeFinishStroke[]
    >;
    authoredFinishes?: ReadonlyMap<string, readonly ShirtEdgeFinish[]>;
  }>;
export type ShirtSide = Readonly<{
  pieceId: string;
  contourId: string;
  range: readonly [number, number];
  lengthMm: number;
  vertexIds: readonly string[];
  samples: readonly ShirtPoint[];
  fitSewingSamples?: readonly ShirtPoint[];
  trim?: SeamEndTrim;
  crossesOrigin?: true;
  walkBackward?: true;
}>;
export type ShirtSeam = Readonly<{
  id: string;
  name: string;
  operationNumber: number;
  direction: 'same' | 'reversed';
  stitchOn?: 'sewing' | 'cut';
  notchSections?: true;
  proportional?: true;
  pressFlat?: true;
  allowancePress?: AllowancePress;
  sectionEase?: SectionEase;
  constructionRole?: import('./seam-role').SeamRole;
  plannedRatio?: number;
  equalLength?: true;
  finish?: SeamFinish;
  zipper?: Zipper;
  foldReflection?: true;
  /** Derived for fitting. Both plies follow the full path of one editable operation. */
  joinedPlyOf?: string;
  /** One independent run of a composite operation, expanded only for fitting. */
  intervalOf?: string;
  /** Derived for fitting only. Each station follows the original join on the folded edge. */
  foldPly?: Extract<import('./pair-sewing-paths').PairedSewingPaths, { status: 'matched' }>;
  foldPlyOf?: { id: string; side: 'A' | 'B' };
  /** Derived for an unchanged sheet edge when the grid can register its interior marks. */
  notchPlan?: {
    spacingMm: number;
    pattern: Extract<import('./pair-sewing-paths').PairedSewingPaths, { status: 'matched' }>;
  };
  skipFoldMirror?: true;
  sideA: ShirtSide;
  sideB: ShirtSide;
  sideATail?: readonly ShirtSide[];
  sideBTail?: readonly ShirtSide[];
}>;

function pointAt(points: readonly ShirtPoint[], index: number): ShirtPoint {
  const start = Math.floor(index);
  const fraction = index - start;
  const a = points[start % points.length]!;
  if (fraction === 0) return a;
  const b = points[(start + 1) % points.length]!;
  return { x: a.x + fraction * (b.x - a.x), y: a.y + fraction * (b.y - a.y) };
}

function distance(a: ShirtPoint, b: ShirtPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function sameSewingOutline(a: readonly ShirtPoint[], b: readonly ShirtPoint[]) {
  const toleranceMm = 0.06;
  return (
    a.every((point) => distanceToPolyline(point, b, true) < toleranceMm) &&
    b.every((point) => distanceToPolyline(point, a, true) < toleranceMm)
  );
}

function arcLengths(points: readonly ShirtPoint[]) {
  const lengths = [0];
  points.forEach((point, index) =>
    lengths.push(lengths[index]! + distance(point, points[(index + 1) % points.length]!)),
  );
  return lengths;
}

function triple(input: readonly number[]): Triple {
  if (input.length !== 3 || input.some((value) => !Number.isFinite(value)))
    throw new Error('Invalid shirt placement coordinates.');
  return [input[0]!, input[1]!, input[2]!];
}

// Preserve the upload digest as the document identity. Only ignore extra
// line breaks after the authored EOF when selecting the assembly template.
export async function assemblyDigest(bytes: ArrayBuffer, digest: string) {
  if (digest === assembly.sha256) return digest;
  const data = new Uint8Array(bytes);
  let end = data.length;
  while (end > 0 && (data[end - 1] === 10 || data[end - 1] === 13)) end--;
  if (
    end + 2 >= data.length ||
    data[end] !== 13 ||
    data[end + 1] !== 10 ||
    data[end - 3] !== 69 ||
    data[end - 2] !== 79 ||
    data[end - 1] !== 70
  )
    return digest;
  return (await fileSha256Hex(data.subarray(0, end + 2))) === assembly.sha256
    ? assembly.sha256
    : digest;
}
export async function readLekaloShirtCatalog(bytes: ArrayBuffer, fileName?: string) {
  const original = await readDxf(
    { id: 'local-lekalo-shirt', name: fileName ?? 'allsizes-l-m-s-xl-xs.dxf', bytes },
    { sagittaMm: 0.05, keepFills: true },
  );
  const flat = groupLooseDrawing(original);
  const source = flat?.source ?? original;
  const segmentation = segmentDxf(source, { retainNotchDirection: true });
  const stitchOnly = new Set<string>();
  // A stitch-only drawing has no cutting boundary yet. Allow edits in the
  // stitch frame, but require an explicit allowance before production.
  if (flat || !segmentation.pieces.some((p) => p.cut)) {
    for (const p of segmentation.pieces) {
      if (p.cut || !p.seam || p.nested) continue;
      if (Object.values(p.roles).includes('cut-extra')) continue;
      stitchOnly.add(p.block);
      p.cut = p.seam;
    }
    if (flat && segmentation.pieces.some((p) => !p.cut))
      throw Error('Flat DXF · one or more pieces could not be separated. Export separate blocks.');
  }
  // The DXF parser uppercases sizes. Restore the editor's unsized token
  // only for an exact match to our own single-size manifest.
  if (
    segmentation.sizes.length === 1 &&
    segmentation.sizes[0]!.token === 'SAMPLE' &&
    segmentation.pieces.every(
      (p) => source.meta.pieceNamesByBlock?.get(p.block)?.sourceSize === 'Sample',
    )
  ) {
    segmentation.sizes[0]!.token = 'Sample';
    for (const piece of segmentation.pieces) if (piece.size === 'SAMPLE') piece.size = 'Sample';
    if (segmentation.sampleSize?.token === 'SAMPLE') segmentation.sampleSize.token = 'Sample';
  }
  const originals = new Map<string, string>();
  const owners = new Map<string, string>();
  for (const piece of segmentation.pieces) {
    const saved = source.meta.pieceNamesByBlock?.get(piece.block);
    const key = (saved?.identity === piece.identity && saved.sourceIdentity) || piece.identity;
    if (
      (owners.has(key) && owners.get(key) !== piece.identity) ||
      (originals.has(piece.identity) && originals.get(piece.identity) !== key)
    )
      throw Error('Conflicting original piece identities across the size range.');
    owners.set(key, piece.identity);
    originals.set(piece.identity, key);
  }
  // Resolve only exact manifest block matches, leaving physical names intact.
  for (const piece of segmentation.pieces) piece.identity = originals.get(piece.identity)!;
  const sourceSizeTokens = segmentation.sizes.map(({ token }) => token);
  const ungradedIdentities = new Set(
    segmentation.pieces.filter(({ cut, uni }) => !!cut && uni).map(({ identity }) => identity),
  );
  const sizeOptions = segmentation.sizes
    .map(({ token }) => token)
    .filter((token) => segmentation.pieces.some(({ size, cut }) => token === size && cut));
  if (!sizeOptions.length) sizeOptions.push('Sample');
  const gradeDimensions = new Map<
    string,
    Map<string, Readonly<{ widthMm: number; heightMm: number }>>
  >();
  const gradeContours = new Map<string, Map<string, readonly ShirtPoint[]>>();
  for (const { identity, size, cut } of segmentation.pieces) {
    if (!cut || cut.pts.length < 3) continue;
    const token = size || 'Sample';
    const outlines = gradeContours.get(identity) ?? new Map<string, readonly ShirtPoint[]>();
    outlines.set(token, cut.pts);
    gradeContours.set(identity, outlines);
    const box = cut.pts.reduce(
      ({ x0, x1, y0, y1 }, { x, y }) => ({
        x0: Math.min(x0, x),
        x1: Math.max(x1, x),
        y0: Math.min(y0, y),
        y1: Math.max(y1, y),
      }),
      { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity },
    );
    const sizes = gradeDimensions.get(identity) ?? new Map();
    sizes.set(token, { widthMm: box.x1 - box.x0, heightMm: box.y1 - box.y0 });
    gradeDimensions.set(identity, sizes);
  }
  const authoredPieces = new Map<string, DxfPieceCandidate['dxf']>();
  const gradeArtwork = new Map<string, Map<string, GradeArtwork>>();
  const gradedFusingSources = new Map<string, Map<string, InterfacingSource>>();
  for (const { candidates } of dxfFastPath(source, segmentation).families) {
    for (const candidate of candidates as DxfPieceCandidate[]) {
      const native = candidate.dxf;
      const name = source.meta.pieceNamesByBlock?.get(native.block);
      if (name?.sourceIdentity === native.identity) native.savedDisplayName = name.displayName;
      const looseLabel = flat?.names.get(native.block);
      if (looseLabel) native.savedDisplayName = looseLabel;
      authoredPieces.set(native.block, native);
      const sizes =
        gradedFusingSources.get(native.identity) ?? new Map<string, InterfacingSource>();
      const block = segmentation.pieces.find(({ block }) => block === native.block);
      const sewing =
        native.features.find((feature) => feature.kind === 'seam')?.pts ?? block?.seam?.pts;
      const marks = gradeArtwork.get(native.identity) ?? new Map<string, GradeArtwork>();
      marks.set(native.size || 'Sample', {
        sewing,
        features: nativeFeatures(native, sewing, block?.grain?.directed),
      });
      gradeArtwork.set(native.identity, marks);
      sizes.set(native.size || 'Sample', {
        sewing,
        internals: native.features.flatMap((feature) =>
          feature.kind === 'internal'
            ? [{ layer: feature.label || 'Internal', closed: feature.closed, points: feature.pts }]
            : [],
        ),
      });
      gradedFusingSources.set(native.identity, sizes);
    }
  }
  const notchPoints = new Map<number, ShirtPoint>();
  for (const path of source.doc.pages[0]!.paths) {
    if (path.pts.length === 1 && source.meta.pathEntity[path.id] === 'POINT')
      notchPoints.set(path.id, path.pts[0]!);
  }
  return {
    fileId: source.doc.file.id,
    sha256: source.doc.file.sha256,
    assemblyDigest: await assemblyDigest(bytes, source.doc.file.sha256),
    segmentation,
    sourceSizeTokens,
    ungradedIdentities,
    sizeOptions,
    stitchOnly,
    sourceRanks: nativeRanks(segmentation.pieces),
    nativeHalves: new Set(
      segmentation.pieces
        .filter((p) => declaredHalf(p, source.meta.halfFoldBlocks))
        .map((p) => p.block),
    ),
    generatedFusing: source.meta.generatedFusing,
    hasManifest: source.meta.manifest,
    gradeDimensions,
    gradeContours,
    authoredPieces,
    gradedFusingSources,
    gradeArtwork,
    notchPoints,
  };
}

export async function prepareLekaloShirtFixture(
  bytes: ArrayBuffer,
  fileName?: string,
  selectedSize?: string,
) {
  const catalog = await readLekaloShirtCatalog(bytes, fileName);
  return shirtFixtureFromCatalog(catalog, fileName, selectedSize);
}

export function shirtFixtureFromCatalog(
  catalog: Awaited<ReturnType<typeof readLekaloShirtCatalog>>,
  fileName?: string,
  selectedSize?: string,
  rulSourceSha256?: string,
  gradeSource?: ShirtFixture,
) {
  const {
    fileId,
    sha256,
    segmentation,
    sourceSizeTokens,
    ungradedIdentities,
    sizeOptions,
    gradeDimensions,
    gradeContours,
    authoredPieces,
    gradedFusingSources,
  } = catalog;
  const exactShirtSource = catalog.assemblyDigest === assembly.sha256;
  const canonicalShirt = exactShirtSource && (!selectedSize || selectedSize === assembly.size);
  if (!fileName && !exactShirtSource)
    throw new Error('This preset is bound to the exact shirt DXF used to author its 20 seams.');
  if (selectedSize && !sizeOptions.includes(selectedSize))
    throw new Error(`The DXF has no recognized pattern pieces in size ${selectedSize}.`);
  const sizeToken =
    selectedSize ??
    (canonicalShirt
      ? assembly.size
      : sizeOptions.includes('M')
        ? 'M'
        : segmentation.sampleSize && sizeOptions.includes(segmentation.sampleSize.token)
          ? segmentation.sampleSize.token
          : sizeOptions[0]!);
  const detected = segmentation.pieces.filter(
    ({ size, cut, uni }) => !!cut && (size === sizeToken || (!canonicalShirt && (!size || uni))),
  );
  if (!detected.length)
    throw new Error(
      'No closed cut or stitch outline. Export a flat DXF with a closed layer 1 or 14 per piece.',
    );
  if (new Set(detected.map(({ identity }) => identity)).size !== detected.length)
    throw new Error('The sample size has duplicate pattern piece names.');
  // RUL expansion retains the source vertices in order. Only reuse the authored stations
  // on a grade expanded from this exact shirt and verified to have every original piece.
  const gradedShirt = rulSourceSha256 === assembly.sha256 && sizeToken !== assembly.size;
  const authoredAssembly = canonicalShirt || gradedShirt;
  const blockForSize = (block: string) =>
    gradedShirt ? block.slice(0, -assembly.size.length) + sizeToken : block;
  if (gradedShirt && detected.length !== assembly.pieces.length)
    throw new Error('The graded shirt no longer has all nine verified pattern pieces.');
  const assemblySeams = authoredAssembly ? assembly.seams : [];
  const savedSides = assemblySeams.flatMap(({ sideA, sideB }) => [sideA, sideB]);
  const pieceLayout = authoredAssembly
    ? assembly.pieces.map((piece) => ({ ...piece, block: blockForSize(piece.block) }))
    : detected.map(({ block, cut }, index) => ({
        block,
        cutVertexCount: cut!.pts.length,
        positionM: [(index % 2 ? 1 : -1) * (0.25 + 0.42 * Math.floor(index / 2)), 1.24, 0.37],
        rotationRad: [0, 0, 0],
      }));
  const pieces = pieceLayout.map(({ block, cutVertexCount, positionM, rotationRad }) => {
    const piece = detected.find((entry) => entry.block === block);
    const points = piece?.cut?.pts;
    if (!piece || !points || points.length < 3 || points.length !== cutVertexCount)
      throw new Error(`The cut outline for ${block} could not be verified.`);
    const pieceId = piece.identity;
    const contourId = `${pieceId}:cut`;
    const lengths = arcLengths(points);
    const total = lengths[points.length]!;
    const coordinates = new Set(points.map((_, index) => index));
    if (authoredAssembly) {
      // Preserve references to the original split points in saved projects.
      for (const [stationBlock, index] of assembly.preservedCutStations) {
        if (
          typeof stationBlock === 'string' &&
          blockForSize(stationBlock) === block &&
          typeof index === 'number'
        )
          coordinates.add(index);
      }
    }
    savedSides.forEach(([sideBlock, lo, hi]) => {
      if (typeof sideBlock !== 'string' || blockForSize(sideBlock) !== block) return;
      if (
        typeof lo !== 'number' ||
        typeof hi !== 'number' ||
        lo < 0 ||
        hi > points.length ||
        lo >= hi
      )
        throw new Error(`Invalid native ring span on ${block}.`);
      coordinates.add(lo % points.length);
      coordinates.add(hi % points.length);
    });
    // A closed CLO polyline can repeat its first vertex at the end or
    // have coincident stations. Preserve every surviving native ID. Changing
    // ordinals into IDs would silently move the user's existing seam anchors.
    const nativeIndices = [...coordinates]
      .sort((a, b) => a - b)
      .filter(
        (i) =>
          authoredAssembly || i === 0 || (lengths[i]! < total && lengths[i]! > lengths[i - 1]!),
      );
    if (!(total > 0) || nativeIndices.length < 3)
      throw Error(block + ' · the cut contour needs three distinct points.');
    const vertices = nativeIndices.map((index, ordinal) => {
      const start = Math.floor(index);
      const pointMm = pointAt(points, index);
      return {
        ordinal,
        vertexId: `${contourId}:${index}`,
        pointMm,
        normalizedArc: (lengths[start]! + distance(points[start]!, pointMm)) / total,
      };
    });
    const { minX, minY, maxX, maxY } = points.reduce(
      (bounds, { x, y }) => ({
        minX: Math.min(bounds.minX, x),
        minY: Math.min(bounds.minY, y),
        maxX: Math.max(bounds.maxX, x),
        maxY: Math.max(bounds.maxY, y),
      }),
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
    return {
      pieceId,
      pieceLineKey: pieceId,
      block,
      grainDegrees: piece.grain?.angleDeg ?? 0,
      contours: [{ contourId, role: 'cut-boundary' as const, closed: true, vertices }],
      cameraMm: { minX, minY, maxX, maxY, padding: 20 },
      sourceCenterMm: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
      positionM: triple(positionM),
      rotationRad: triple(rotationRad),
      nativeIndices,
      total,
    };
  });
  const pieceByBlock = new Map(pieces.map((piece) => [piece.block, piece]));
  // A cut vertex can move away from its notch as the outline is graded.
  // Only follow the notch if it was exactly the authored seam endpoint.
  // RUL preserves the order of the notch entities inside each block.
  function gradedNotch(piece: (typeof pieces)[number], index: number) {
    if (!gradedShirt || !gradeSource || !index) return index;
    const source = gradeSource.pieces.find((p) => p.pieceId === piece.pieceId);
    if (!source) throw Error(`Missing original outline for ${piece.block}.`);
    const vertex = source.contours[0]!.vertices[source.nativeIndices.indexOf(index)];
    if (!vertex) return index; // End of ring
    const key = patternImportDxfPhaseECadTablePieceKeyV1(source.pieceId, source.pieceLineKey);
    const notches = gradeSource.pieceFeatures.get(key)?.notches ?? [];
    const slot = notches.findIndex(({ at }) => distance(at, vertex.pointMm) === 0);
    if (slot < 0) return index;
    const target = authoredPieces.get(piece.block)?.features.filter((f) => f.kind === 'notch');
    if (!target || target.length !== notches.length)
      throw Error(`Missing matching notches for ${piece.block}.`);
    const { at } = target[slot]!;
    const matches = piece.contours[0]!.vertices.filter(
      (v) =>
        Number.isInteger(piece.nativeIndices[v.ordinal]) &&
        distance(v.pointMm, at) <= RUL_SAME_PLACE_MM,
    );
    if (matches.length !== 1)
      throw Error(`Expected one cut vertex at the graded seam notch for ${piece.block}.`);
    const current = piece.contours[0]!.vertices[piece.nativeIndices.indexOf(index)];
    if (!current) throw Error(`Missing graded seam endpoint for ${piece.block}.`);
    // The sewing path already treats a mark within the end section as
    // the endpoint. Keep its saved vertex and the existing triangulation.
    const delta = Math.abs(matches[0]!.normalizedArc - current.normalizedArc) * piece.total;
    return delta < minimumNotchSectionMm ? index : piece.nativeIndices[matches[0]!.ordinal]!;
  }
  // Keep the saved endpoints unless grading has moved an original
  // end mark inside a registered span. It would then be counted twice,
  // once as a join and once as an interior correspondence. Restore the
  // original notch binding consistently on both sides of each shared join.
  const inside = ([block, from, to]: (string | number)[]) => {
    const piece = pieceByBlock.get(blockForSize(String(block)));
    if (!piece || typeof from !== 'number' || typeof to !== 'number') return false;
    return [from, to].some((index) => {
      const match = gradedNotch(piece, index);
      return match !== index && from < match && match < to;
    });
  };
  const restoreNotches =
    gradedShirt &&
    assemblySeams.some(
      ({ sideA, sideB, notchSections }) => notchSections && (inside(sideA) || inside(sideB)),
    );
  const station = (piece: (typeof pieces)[number], index: number) =>
    restoreNotches ? gradedNotch(piece, index) : index;
  const resolveSide = ([block, from, to]: (string | number)[]): ShirtSide => {
    const piece = pieceByBlock.get(blockForSize(String(block)));
    if (!piece || typeof from !== 'number' || typeof to !== 'number')
      throw new Error('Shirt seam references an unknown piece.');
    const { vertices, contourId } = piece.contours[0]!;
    const first = piece.nativeIndices.indexOf(station(piece, from));
    const endOfRing = to === detected.find(({ block }) => block === piece.block)?.cut?.pts.length;
    const last = endOfRing ? vertices.length : piece.nativeIndices.indexOf(station(piece, to));
    if (first < 0 || last <= first)
      throw new Error(`Missing ordered native seam endpoints for ${piece.block}.`);
    const startArc = vertices[first]!.normalizedArc;
    const endArc = endOfRing ? 1 : vertices[last]!.normalizedArc;
    const selected = vertices.slice(first, last + 1);
    if (endOfRing) selected.push(vertices[0]!);
    return {
      pieceId: piece.pieceId,
      contourId,
      range: [startArc, endArc],
      lengthMm: (endArc - startArc) * piece.total,
      vertexIds: selected.map(({ vertexId }) => vertexId),
      samples: selected.map(({ pointMm }) => pointMm),
    };
  };
  const seams: ShirtSeam[] = assemblySeams.map(
    ({ id, label, sideA, sideB, direction, notchSections }, index) => {
      const a = resolveSide(sideA);
      const b = resolveSide(sideB);
      if (a.pieceId === b.pieceId && a.range[0] < b.range[1] && b.range[0] < a.range[1])
        throw new Error(`The two arms of ${label} overlap on the same piece.`);
      return {
        id,
        name: label,
        operationNumber: 10 * (index + 1),
        direction: direction === 'same' ? ('same' as const) : ('reversed' as const),
        ...(notchSections && { notchSections: true as const }),
        sideA: a,
        sideB: b,
      };
    },
  );
  const projection = {
    schemaVersion: PATTERN_IMPORT_DXF_PRODUCT_PHASE_E_ASSEMBLY_PROJECTION_V1,
    expectedCatalogCanonicalSha256: sha256,
    sizeSelectionCanonicalSha256: sha256,
    sourceFileId: fileId,
    sizeToken,
    joinMode: 'catalog-ordinal-to-phase-d-point',
    pieces,
    geometryPlacementApplied: false,
  } satisfies PatternImportDxfProductPhaseEAssemblyProjectionV1;
  const unverifiedStitchContours = new Set<string>();
  const sewingFromCut = new Set<string>();
  const pieceFeatures = new Map<string, CadTablePieceFeatures>();
  const pieceDisplayNames = new Map<string, string>();
  const tableProjection: PatternImportDxfProductPhaseEAssemblyProjectionV1 = {
    ...projection,
    pieces: pieces.map((piece) => {
      const native = authoredPieces.get(piece.block);
      const block = detected.find(({ block }) => block === piece.block);
      if (!native || !block?.cut) return piece;
      const { features } = native;
      if (native.savedDisplayName) pieceDisplayNames.set(piece.pieceId, native.savedDisplayName);
      let sewing = features.find((feature) => feature.kind === 'seam')?.pts ?? block.seam?.pts;
      if (!sewing && fusedCutOnly(block, catalog.generatedFusing)) {
        sewing = block.cut.pts;
        sewingFromCut.add(piece.pieceId);
      }
      if (block.unverifiedStitchContour && !sewing) unverifiedStitchContours.add(piece.pieceId);
      const pieceKey = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
      const cutPathId = block.cut.paths[0];
      const sewingPathId = block.seam?.paths[0];
      const seamAllowance =
        sewing &&
        cutPathId !== undefined &&
        sewingPathId !== undefined &&
        ringStrictlyInside(sewing, block.cut.pts)
          ? { cutPathId, sewingPathId, cut: block.cut.pts, sewing: sewing }
          : undefined;
      pieceFeatures.set(pieceKey, {
        ...nativeFeatures(native, sewing, block.grain?.directed),
        pieceLabel: native.savedDisplayName ?? piece.pieceId,
        grain: nativeGrain(
          features.find((feature) => feature.kind === 'grain'),
          block,
        ),
        seamAllowance,
      });
      if (!sewing || sewing.length < 3) return piece;
      const contourId = `${piece.pieceId}:sewing`;
      const lengths = arcLengths(sewing);
      const length = lengths.at(-1)!;
      if (length <= 0) return piece;
      return {
        ...piece,
        contours: [
          ...piece.contours,
          {
            contourId,
            role: 'sewing-boundary',
            closed: true,
            vertices: sewing.map((pointMm, ordinal) => ({
              ordinal,
              vertexId: `${contourId}:${ordinal}`,
              pointMm,
              normalizedArc: lengths[ordinal]! / length,
            })),
          },
        ],
      };
    }),
  };
  return {
    projection,
    tableProjection,
    unverifiedStitchContours,
    ...(sewingFromCut.size && { sewingFromCut }),
    pieceFeatures,
    pieceDisplayNames,
    pieces,
    seams,
    ...(authoredAssembly && { panelLayout: layoutSchema.parse(assembly.panelLayout) }),
    ...({
      sourceRanks: catalog.sourceRanks,
      nativeHalfFolds: new Set(
        detected.filter((p) => catalog.nativeHalves.has(p.block)).map((p) => p.identity),
      ),
      stitchOnly: new Set(
        detected.filter((p) => catalog.stitchOnly.has(p.block)).map((p) => p.identity),
      ),
    } as {
      sourceRanks?: NativeRanks;
      nativeHalfFolds?: ReadonlySet<string>;
      stitchOnly?: ReadonlySet<string>;
    }),
    sha256,
    canonicalShirt,
    gradedShirt,
    exactShirtSource,
    ...(exactShirtSource && sha256 !== assembly.sha256 && { equivalentTemplateSource: sha256 }),
    sourceSizeTokens,
    ungradedIdentities,
    sizeOptions,
    gradeDimensions,
    gradeContours,
    gradedFusingSources,
    ...(catalog.gradeArtwork?.size ? { gradeArtwork: catalog.gradeArtwork } : {}),
  };
}

export type ShirtWorkspaceRef = Pick<ShirtFixture, 'sha256' | 'archiveId' | 'canonicalShirt'> & {
  projection: Pick<ShirtFixture['projection'], 'sizeToken'>;
};

export function shirtWorkspaceIdentity(fixture: ShirtWorkspaceRef) {
  if (fixture.archiveId)
    return fixture.sha256 + ':' + fixture.archiveId + ':' + fixture.projection.sizeToken;
  return fixture.canonicalShirt
    ? fixture.sha256
    : `${fixture.sha256}:${fixture.projection.sizeToken}`;
}

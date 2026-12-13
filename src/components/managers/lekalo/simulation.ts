import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { pairSeamChain } from './seam-chain';
import { Euler, Matrix4, Quaternion } from 'three';
import {
  projectCurrentModelDisplayedTriangleBodyInputV1,
  type ModelDisplayedTriangleBodyOwnedInputV1,
} from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import {
  continueStagedSourceCutFramesV1,
  runStagedSourceCutFramesV1,
} from 'components/cloth-simulation-spike/run-staged-source-cut-frames-v1';
import type { MeasurementSurfaceAcceptedClothV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { decodeParticleMassGpuV1 } from 'lib/cloth/compiler/material-package';
import { compileRegularSourceCutCarrierV1 } from 'lib/cloth/compiler/regular-source-cut-carrier-v1';
import { compileSourceCutCarrierMaterialV1 } from 'lib/cloth/compiler/source-cut-carrier-material-v1';
import type { Vec2Mm } from 'lib/cloth/domain/garment-assembly-ir';
import type { DxfGarmentExplicitPiecePlacementV1 } from 'lib/cloth/domain/dxf-garment-assembly-explicit-placement-stage-v1';
import type { ClothMaterialV1 } from 'lib/cloth/material/cloth-material-v1';
import { VISUAL_UNCALIBRATED_CLOTH_PRESETS } from 'lib/cloth/material/presets';
import { prepareSourceCutSurfaceProjectionV1 } from 'components/managers/lekalo/vendor/lib/cloth/runtime/cpu/source-cut-surface-projection-v1';
import {
  prepareGarmentStagedSourceCutCoreV1,
  prepareGarmentStagedSourceCutSeamsV1,
  projectGarmentStagedSourceCutSeamSegmentsV1,
  snapshotGarmentStagedSourceCutCoreV1,
} from 'components/managers/lekalo/vendor/lib/cloth/runtime/webgpu/garment-staged-source-cut-core-v1';
import { createXpbdDeviceSession } from 'lib/cloth/runtime/webgpu/xpbd-device-session';
import { simplify } from 'lib/pattern-import/write/geom';

import type { ShirtFixture, ShirtSide } from './fixture';
import { layPanels } from './torso-placement';

export type ShirtPlacement = DxfGarmentExplicitPiecePlacementV1;

export function initialShirtPlacements(fixture: ShirtFixture): readonly ShirtPlacement[] {
  return fixture.pieces.map(({ pieceId, positionM, rotationRad, sourceCenterMm }) => {
    const rotation = new Quaternion().setFromEuler(new Euler(...rotationRad));
    const r = new Matrix4().makeRotationFromQuaternion(rotation).elements;
    return {
      pieceId,
      sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
      translationM: positionM,
      rotationRowMajor: [
        r[0] || 0,
        r[4] || 0,
        r[8] || 0,
        r[1] || 0,
        r[5] || 0,
        r[9] || 0,
        r[2] || 0,
        r[6] || 0,
        r[10] || 0,
      ],
    };
  });
}

export function sameShirtPlacement(placed: ShirtPlacement, original: ShirtPlacement | undefined) {
  return (
    !!original &&
    placed.translationM.every((value, i) => value === original.translationM[i]) &&
    placed.rotationRowMajor.every((value, i) => value === original.rotationRowMajor[i]) &&
    placed.sourceOriginM.every((value, i) => value === original.sourceOriginM[i])
  );
}

function sourceStations(
  { pieceId, samples, lengthMm }: ShirtSide,
  count: number,
  reverse: boolean,
  positions = Array.from({ length: count + 1 }, (_, index) => index / count),
) {
  const lengths = [0];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    lengths.push(lengths[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  let upper = 1;
  const stations = positions.map((fraction) => {
    const target = fraction * lengthMm;
    while (upper < lengths.length - 1 && lengths[upper]! < target) upper++;
    const a = samples[upper - 1]!;
    const b = samples[upper]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segmentLength = lengths[upper]! - lengths[upper - 1]!;
    const endpointPadding = Math.min(0.04 / segmentLength, 0.1);
    const t = Math.min(
      1 - endpointPadding,
      Math.max(endpointPadding, (target - lengths[upper - 1]!) / segmentLength),
    );
    // The local contact carrier is simplified within the importer sagitta. A microscopic
    // inward margin prevents rounded boundary stations from straddling a clipped edge.
    const insetMm = 0.05;
    return {
      pieceId,
      positionMm: [
        a.x + t * dx - (insetMm * dy) / segmentLength,
        a.y + t * dy + (insetMm * dx) / segmentLength,
      ] as Vec2Mm,
    };
  });
  return reverse ? stations.reverse() : stations;
}

export function shirtStitches(fixture: ShirtFixture) {
  // The press export has hundreds of tiny subdivision segments, including points
  // separated by less than the registered-grid resolution on corresponding sides.
  // Choose physical stitch stations by arc length on the unchanged native polylines.
  return fixture.seams.flatMap((seam) => {
    const { id, operationNumber, direction, sideA, sideB } = seam;
    if (seam.stitchOn === 'sewing') {
      const pattern = pairShirtPatternSeam(fixture, seam, 14);
      if (pattern.status === 'ambiguous') return [];
      return pattern.pairs.map(({ a, b }, sourcePairIndex) => ({
        seamId: id,
        operationOrder: operationNumber,
        sourcePairIndex,
        sideA: { pieceId: a.pieceId, positionMm: [a.pointMm.x, a.pointMm.y] as Vec2Mm },
        sideB: { pieceId: b.pieceId, positionMm: [b.pointMm.x, b.pointMm.y] as Vec2Mm },
      }));
    }

    if (
      seam.sideATail?.length ||
      seam.sideBTail?.length ||
      sideA.walkBackward ||
      sideB.walkBackward
    )
      return pairSeamChain(seam, 14).pairs.map(({ a, b }, sourcePairIndex) => ({
        seamId: id,
        operationOrder: operationNumber,
        sourcePairIndex,
        sideA: sourceStations(a.side, 1, false, [a.fraction])[0]!,
        sideB: sourceStations(b.side, 1, false, [b.fraction])[0]!,
      }));
    const count = Math.ceil(Math.max(sideA.lengthMm, sideB.lengthMm) / 14);
    const a = sourceStations(sideA, count, false);
    const b = sourceStations(sideB, count, direction === 'reversed');
    return a.map((station, sourcePairIndex) => ({
      seamId: id,
      operationOrder: operationNumber,
      sourcePairIndex,
      sideA: station,
      sideB: b[sourcePairIndex]!,
    }));
  });
}

export function shirtFabric(presetId?: string): ClothMaterialV1 {
  const preset =
    VISUAL_UNCALIBRATED_CLOTH_PRESETS.find(({ id }) => id === presetId) ??
    VISUAL_UNCALIBRATED_CLOTH_PRESETS[0]!;
  const bend =
    preset === VISUAL_UNCALIBRATED_CLOTH_PRESETS[0]
      ? 0.001
      : (preset.bendComplianceInvNm.warp + preset.bendComplianceInvNm.weft) / 2;
  return { ...preset, bendComplianceInvNm: { warp: bend, weft: bend } };
}

export function prepareShirtSimulation(
  fixture: ShirtFixture,
  placements: readonly ShirtPlacement[],
  assertCurrentSource: () => boolean,
  signal?: AbortSignal,
  fabric = shirtFabric(),
  useDefaultTorso = false,
) {
  signal?.throwIfAborted();
  if (!assertCurrentSource()) throw new Error('The local shirt placement changed.');
  const pieces = fixture.pieces.map(({ pieceId, contours }) => ({
    pieceId,
    ringMm: simplify(
      contours[0]!.vertices.map(({ pointMm }) => pointMm),
      true,
      0.045,
    ).map(({ x, y }) => [x, y] as const),
    angleDeg: 0,
    phaseX: 0.8541019662496847,
    phaseY: 0.26463299874007795,
  }));
  const { mesh, cuts, materialPositionsMm } = compileRegularSourceCutCarrierV1(
    { sourceFingerprint: fixture.sha256, spacingMm: 40, maximumTriangleTests: 2_000_000, pieces },
    signal,
  );
  const dtS = 1 / 120;
  const solverIterations = 8;
  const materialOptions = { dtS, solverIterations, allowUncalibratedVisual: true };
  const grains = fixture.pieces.map(({ pieceId, grainDegrees }) => ({ pieceId, grainDegrees }));
  const assignments = [
    {
      id: fabric.id,
      materialRevision: fabric.revision,
      pieceIds: pieces.map(({ pieceId }) => pieceId),
    },
  ];
  const cutTolerances = {
    absoluteAreaToleranceMm2: 1e-6,
    relativeAreaTolerance: 1e-8,
    centroidToleranceMm: 1e-6,
  };
  const cutMaterial = compileSourceCutCarrierMaterialV1(
    mesh,
    grains,
    assignments,
    [fabric],
    materialOptions,
    cuts,
    cutTolerances,
  );
  const world = new Float32Array(mesh.restPositions2Mm.length * 2);
  for (const { pieceId, vertexOffset, vertexCount } of mesh.pieceRanges) {
    const placement = placements.find((entry) => entry.pieceId === pieceId);
    if (!placement) throw new Error(`The initial placement for ${pieceId} is missing.`);
    const { sourceOriginM, rotationRowMajor: r, translationM } = placement;
    for (let i = vertexOffset; i < vertexOffset + vertexCount; i++) {
      const x = materialPositionsMm[2 * i]! * 0.001 - sourceOriginM[0];
      const y = materialPositionsMm[2 * i + 1]! * 0.001 - sourceOriginM[1];
      const z = -sourceOriginM[2];
      world.set(
        [
          translationM[0] + r[0] * x + r[1] * y + r[2] * z,
          translationM[1] + r[3] * x + r[4] * y + r[5] * z,
          translationM[2] + r[6] * x + r[7] * y + r[8] * z,
          decodeParticleMassGpuV1(cutMaterial.cutParticleMassRecords, i).inverseMassKgInv,
        ],
        4 * i,
      );
    }
  }
  if (useDefaultTorso)
    layPanels(
      world,
      mesh.pieceRanges,
      placements,
      initialShirtPlacements(fixture),
      fixture.panelLayout,
      true,
    );
  const material = prepareGarmentStagedSourceCutCoreV1(
    {
      mesh,
      grains,
      assignments,
      materials: [fabric],
      materialOptions,
      continuumMaterials: [
        {
          materialId: fabric.id,
          materialRevision: fabric.revision,
          provenance: { calibrationStatus: 'uncalibrated-visual', sourceId: 'local-shirt-preview' },
          complianceMPerN: { warp: 8e-11, weft: 1.2e-10, shear: 5e-10 },
        },
      ],
      cutByPiece: cuts,
      cutTolerances,
      currentPositionsMInvMass: world,
      parameters: {
        dtS,
        solverIterations,
        frameCount: 1,
        gravityMps2Y: -9.81,
        windAccelerationMps2Z: 0,
        distanceComplianceMPerN: 2e-7,
        seamComplianceMPerN: 1e-8,
      },
      budgets: {
        maxParticles: 2_000,
        maxTriangles: 5_000,
        maxConstraintCount: 15_000,
        maxGpuBytes: 16 * 1024 * 1024,
        maxDispatches: 120_000,
        maxConstraintInvocations: 50_000_000,
        maxWorkgroupsPerDispatch: 65_535,
      },
    },
    signal,
  );
  const seams = prepareGarmentStagedSourceCutSeamsV1(
    material,
    shirtStitches(fixture),
    {
      maxTriangleTests: 2_000_000,
      maxSupportBytes: 96_000,
    },
    signal,
  );
  const surface = prepareSourceCutSurfaceProjectionV1(
    snapshotGarmentStagedSourceCutCoreV1(material).cut,
    90_000,
  );
  return { material, seams, surface };
}

// The model's renderer-owned topology is closed. Signed volume supplies its winding to the
// existing contact kernel without replacing the body mesh or adding a collision proxy.
function bodyOutwardSign(positions: Float32Array, triangles: Uint32Array): 1 | -1 {
  let volume6 = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i]! * 3;
    const b = triangles[i + 1]! * 3;
    const c = triangles[i + 2]! * 3;
    volume6 +=
      positions[a]! *
        (positions[b + 1]! * positions[c + 2]! - positions[b + 2]! * positions[c + 1]!) +
      positions[a + 1]! * (positions[b + 2]! * positions[c]! - positions[b]! * positions[c + 2]!) +
      positions[a + 2]! * (positions[b]! * positions[c + 1]! - positions[b + 1]! * positions[c]!);
  }
  if (!Number.isFinite(volume6) || Math.abs(volume6) < 1e-9)
    throw new Error('Lekalo mannequin winding could not be established.');
  return volume6 < 0 ? -1 : 1;
}

export type ShirtClothFrame = Omit<MeasurementSurfaceAcceptedClothV1, 'ranges'> &
  Readonly<{
    maximumSeamGapMm: number;
    /** Original pattern coordinates in mm, two values per expanded draw corner. */
    patternPositionsMm?: Float32Array;
    fitMapValues?: import('./fit-map-data').ShirtFitMapValues;
    frozenPieces?: ReadonlySet<string>;
    freezePiece?: (pieceId: string, frozen: boolean) => Promise<void>;
    updateZipper?: (
      group: string,
      values: Pick<import('./zipper').Zipper, 'opening' | 'bottomOpening'>,
    ) => Promise<void> | undefined;
    ranges: readonly (MeasurementSurfaceAcceptedClothV1['ranges'][number] &
      Readonly<{
        waistbandId?: string;
      }>)[];
    threadSegmentsM?: Float32Array;
    /** Semantic ranges in the same segment order as threadSegmentsM, before any view filtering. */
    threadStitches?: readonly import('./flat-stitch-notation').FlatStitchRange[];
    stitchVertexCount?: number;
    threadColors?: Uint32Array;
    seamPairsForOperation: (operationOrder: number) => Float32Array;
    fittedSeamHeights?: (seamId: string) => readonly [number, number] | undefined;
  }>;

export async function playShirtSimulation(
  fixture: ShirtFixture,
  placements: readonly ShirtPlacement[],
  input: ModelDisplayedTriangleBodyOwnedInputV1,
  signal: AbortSignal,
  onFrame: (cloth: ShirtClothFrame, message: string) => void,
  options: Readonly<{
    fabric?: ClothMaterialV1;
    useDefaultTorso?: boolean;
    onPrepared?: (prepared: ReturnType<typeof prepareShirtSimulation>) => void;
  }> = {},
) {
  const displayed = projectCurrentModelDisplayedTriangleBodyInputV1(input);
  if (!displayed) throw new Error('The rendered Lekalo mannequin is unavailable.');
  const isCurrent = () => input.isCurrent();
  const prepared = prepareShirtSimulation(
    fixture,
    placements,
    isCurrent,
    signal,
    options.fabric,
    options.useDefaultTorso,
  );
  options.onPrepared?.(prepared);
  const { material, seams, surface } = prepared;
  const device = await createXpbdDeviceSession(document.createElement('canvas'));
  try {
    signal.throwIfAborted();
    const lease = device.acquireExclusive();
    try {
      const firstStage = seams.stages[0];
      if (!firstStage) throw new Error('The shirt has no registered stitches.');
      // The prefit torso starts under material stress; smaller pulls keep the facing
      // layers within the contact backtracking budget while the carrier settles.
      const contractionM = options.useDefaultTorso ? 0.001 : 0.004;
      const makeCommand = (operationOrder: number, action: 'activate' | 'contract-active') => {
        const reductionM = action === 'activate' ? 0 : contractionM;
        return {
          operationOrder,
          action,
          requestedReductionM: reductionM,
          maximumReductionM: reductionM,
        };
      };
      const publish = (receipt: Awaited<ReturnType<typeof runStagedSourceCutFramesV1>>) => {
        const frame = receipt.validated.at(-1)!;
        const { positionsMInvMass } = receipt;
        const active = frame.activeSeams.length;
        const maxGapMm =
          Math.max(...frame.activeSeams.map(({ maximumGapM }) => maximumGapM)) * 1000;
        const positionsM = surface.project(positionsMInvMass);
        const cloth: ShirtClothFrame = {
          maximumSeamGapMm: maxGapMm,
          positionsM,
          normals: surface.projectSmoothNormals(positionsM),
          frameNumber: frame.frame,
          ranges: surface.drawRanges.map(({ triangleOffset, triangleCount }) => ({
            triangleOffset,
            triangleCount,
            color: 0xe7d9c8,
          })),
          isCurrent,
          showBackside: true,
          seamPairsForOperation: (operationOrder) =>
            projectGarmentStagedSourceCutSeamSegmentsV1(
              material,
              seams,
              positionsMInvMass,
              operationOrder,
            ),
        };
        onFrame(
          cloth,
          `Cloth frame ${frame.frame} · ${active}/${seams.stages.length} seams active · ${maxGapMm.toFixed(1)} mm max gap`,
        );
      };
      let receipt = await runStagedSourceCutFramesV1(
        {
          frame: {
            material,
            seams,
            bodyPositionsM: displayed.bodyPositionsM,
            bodyTriangles: displayed.bodyTriangles,
            bodyOutwardSign: bodyOutwardSign(displayed.bodyPositionsM, displayed.bodyTriangles),
            bodyContactVisitBudget: 3800,
            intent: makeCommand(firstStage.operationOrder, 'activate'),
            budgets: {
              maxGpuBytes: 16 * 1024 * 1024,
              maxDispatches: 120_000,
              maxPaddedInvocations: 50_000_000,
              maxContactTriangleVisits: 500_000_000,
            },
          },
          ownedLease: lease,
          assertCurrentSource: isCurrent,
          maxCopyBytes: 32 * 1024 * 1024,
          maximumStepDisplacementM: 0.004,
          // A lightly supported cut-carrier vertex can overshoot an embedded stitch.
          // Bound that vertex without shrinking the whole garment's proposal to its scale.
          capDisplacementPerParticle: true,
          enableLocalClothContactResponse: true,
        },
        signal,
      );
      publish(receipt);
      for (const stage of seams.stages.slice(1)) {
        receipt = await continueStagedSourceCutFramesV1(
          receipt,
          makeCommand(stage.operationOrder, 'activate'),
          signal,
        );
        publish(receipt);
      }
      const lastOrder = seams.stages.at(-1)!.operationOrder;
      for (let step = 0; step < 24; step++) {
        receipt = await continueStagedSourceCutFramesV1(
          receipt,
          makeCommand(lastOrder, 'contract-active'),
          signal,
        );
        publish(receipt);
      }
    } finally {
      lease.release();
    }
  } finally {
    await device.dispose();
  }
}

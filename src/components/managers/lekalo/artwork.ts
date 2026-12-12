import type {
  MeasurementSurfaceAcceptedClothV1,
  MeasurementSurfaceArtworkBoundsMmV1,
  MeasurementSurfacePatternPieceOverlayV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { snapshotGarmentStagedSourceCutDisplayChartV1 } from 'components/managers/lekalo/vendor/lib/cloth/runtime/webgpu/garment-staged-source-cut-core-v1';
import type { Texture } from 'three';

import type { ShirtFixture } from './fixture';
import type { prepareShirtSimulation } from './simulation';
import type { ShirtPrintPlacement } from './print-placement';

export type ShirtArtworkPiece = Readonly<{
  pieceId: string;
  label: string;
  boundsMm: MeasurementSurfaceArtworkBoundsMmV1;
  /** SVG path in native millimeters with CAD Y negated for SVG. */
  cutPath: string;
}>;

export type ShirtArtworkImage = Readonly<{
  fileName: string;
  bytes: Blob;
  imageUrl: string;
  texture: Texture;
  placement?: ShirtPrintPlacement;
  chartUrl?: string;
}>;

export type ShirtArtworkImages = ReadonlyMap<string, ShirtArtworkImage>;
type ShirtArtworkTextures = ReadonlyMap<string, Pick<ShirtArtworkImage, 'texture'>>;

const pieceNames: Readonly<Record<string, string>> = {
  BP_M: 'Back yoke (BP)',
  BP_1_M: 'Back',
  BP_2_M: 'Back yoke (BP_2)',
  FP_R_M: 'Right front',
  FP_L_M: 'Left front',
  SL_R_M: 'Right sleeve',
  SL_L_M: 'Left sleeve',
  CLR_3_M: 'Collar (CLR_3)',
  CLR_4_M: 'Collar (CLR_4)',
};

export function getShirtArtworkPieces(fixture: ShirtFixture): readonly ShirtArtworkPiece[] {
  return fixture.pieces.map(({ pieceId, block, cameraMm, contours }) => ({
    pieceId,
    label: fixture.pieceDisplayNames.get(pieceId) ?? pieceNames[block] ?? block,
    boundsMm: {
      minX: cameraMm.minX,
      minY: cameraMm.minY,
      maxX: cameraMm.maxX,
      maxY: cameraMm.maxY,
    },
    cutPath: contours
      .map(({ vertices }) =>
        vertices
          .map(({ pointMm: { x, y } }, index) => `${index ? 'L' : 'M'}${x},${-y}`)
          .join(' ')
          .concat(' Z'),
      )
      .join(' '),
  }));
}

export type ShirtArtworkCutUv = Readonly<{
  uvsInDrawOrder: Float32Array;
  ranges: ReturnType<typeof prepareShirtSimulation>['surface']['drawRanges'];
}>;

const unit = (value: number) => Math.min(1, Math.max(0, value));

export function prepareShirtArtworkUv(
  fixture: ShirtFixture,
  { material, surface }: Pick<ReturnType<typeof prepareShirtSimulation>, 'material' | 'surface'>,
): ShirtArtworkCutUv {
  const { carrierRestPositions2Mm } = snapshotGarmentStagedSourceCutDisplayChartV1(material);
  const { drawRanges } = surface;
  const pieces = new Map(fixture.pieces.map((piece) => [piece.pieceId, piece]));
  const triangleCount = drawRanges.reduce((count, range) => count + range.triangleCount, 0);
  const uvsInDrawOrder = new Float32Array(triangleCount * 6);
  for (const { pieceId, triangleOffset, triangleCount } of drawRanges) {
    const piece = pieces.get(pieceId);
    if (!piece) throw new Error(`The source cut chart is missing ${pieceId}.`);
    const { minX, minY, maxX, maxY } = piece.cameraMm;
    for (let corner = triangleOffset * 3; corner < (triangleOffset + triangleCount) * 3; corner++) {
      const { particleOffsets, weights } = surface.cornerSupport(corner);
      let x = 0;
      let y = 0;
      for (let i = 0; i < 3; i++) {
        const offset = particleOffsets[i] / 2; // vec4 simulation stride to vec2 chart stride
        x += weights[i] * carrierRestPositions2Mm[offset];
        y += weights[i] * carrierRestPositions2Mm[offset + 1];
      }
      uvsInDrawOrder[corner * 2] = unit((x - minX) / (maxX - minX));
      uvsInDrawOrder[corner * 2 + 1] = unit((y - minY) / (maxY - minY));
    }
  }
  return { uvsInDrawOrder, ranges: drawRanges };
}

export function attachShirtArtworkToCloth(
  cloth: MeasurementSurfaceAcceptedClothV1,
  chart: ShirtArtworkCutUv | undefined,
  images: ShirtArtworkTextures,
): MeasurementSurfaceAcceptedClothV1 {
  if (
    !chart ||
    !images.size ||
    chart.ranges.length !== cloth.ranges.length ||
    chart.uvsInDrawOrder.length * 3 !== cloth.positionsM.length * 2 ||
    !chart.ranges.every(({ triangleOffset, triangleCount, pieceId }, index) => {
      const range = cloth.ranges[index];
      return (
        triangleOffset === range.triangleOffset &&
        triangleCount === range.triangleCount &&
        (!range.sourcePiece || range.sourcePiece.pieceId === pieceId)
      );
    })
  )
    return cloth;

  const texturesInRangeOrder = chart.ranges.map(({ pieceId }) => images.get(pieceId)?.texture);
  return texturesInRangeOrder.some(Boolean)
    ? { ...cloth, artwork: { uvsInDrawOrder: chart.uvsInDrawOrder, texturesInRangeOrder } }
    : cloth;
}

export function attachShirtArtworkToFitting(
  overlay: MeasurementSurfacePatternPieceOverlayV1 | undefined,
  pieces: readonly ShirtArtworkPiece[],
  images: ShirtArtworkTextures,
): MeasurementSurfacePatternPieceOverlayV1 | undefined {
  if (!overlay || !images.size) return overlay;
  return {
    ...overlay,
    pieces: overlay.pieces.map((piece) => {
      const image = images.get(piece.pieceId);
      const source = pieces.find(({ pieceId }) => pieceId === piece.pieceId);
      if (!image || !source || !piece.physicalPlacement) return piece;
      return { ...piece, artwork: { texture: image.texture, boundsMm: source.boundsMm } };
    }),
  };
}

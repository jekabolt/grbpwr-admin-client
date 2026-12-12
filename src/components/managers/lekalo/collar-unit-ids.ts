export const collarStandId = 'shirt-collar-stand';
export const collarStandFacingId = 'shirt-collar-stand-facing';
export const collarLeafId = 'shirt-collar-leaf';
export const collarLeafFacingId = 'shirt-collar-leaf-facing';
export const collarSourceIds = ['CLR_3', 'CLR_4'] as const;
export const collarUnitIds = [collarStandId, collarStandFacingId, collarLeafId, collarLeafFacingId] as const;

export const collarPlacementSources = new Map<string, { pieceId: string; depthM: number }>([
  [collarStandId, { pieceId: collarSourceIds[0], depthM: 0 }],
  [collarStandFacingId, { pieceId: collarSourceIds[1], depthM: 0 }],
  [collarLeafId, { pieceId: collarSourceIds[0], depthM: -0.008 }],
  [collarLeafFacingId, { pieceId: collarSourceIds[1], depthM: 0.008 }],
]);

import type { PanelLayout } from './torso-placement';

export const collarStandId = 'shirt-collar-stand';
export const collarStandFacingId = 'shirt-collar-stand-facing';
export const collarLeafId = 'shirt-collar-leaf';
export const collarLeafFacingId = 'shirt-collar-leaf-facing';
export function collarSources(layout?: PanelLayout) {
  return layout?.stage ? [layout.stage.first, layout.stage.second] : [];
}
export const collarUnitIds = [
  collarStandId,
  collarStandFacingId,
  collarLeafId,
  collarLeafFacingId,
] as const;

export function collarPlacements(layout?: PanelLayout) {
  const sources = new Map<string, { pieceId: string; depthM: number }>();
  const stage = layout?.stage;
  if (!stage?.unit) return sources;
  const depth = stage.unit.leafOffsetM;
  sources.set(collarStandId, { pieceId: stage.first, depthM: 0 });
  sources.set(collarStandFacingId, { pieceId: stage.second, depthM: 0 });
  sources.set(collarLeafId, { pieceId: stage.first, depthM: -depth });
  sources.set(collarLeafFacingId, { pieceId: stage.second, depthM: depth });
  return sources;
}

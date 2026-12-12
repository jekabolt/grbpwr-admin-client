import type { ShirtPlacement } from './simulation';

// Authored on the default size M body. Only current XYZ changes. Rest lengths,
// cut charts, embedded seam supports and inverse masses stay on the original DXF.
const torsoSides = new Map([
  ['FP_R', 1],
  ['FP_L', 1],
  ['BP_1', -1],
]);

export function applyShirtTorsoStart(
  positionsMInvMass: Float32Array,
  ranges: readonly Readonly<{ pieceId: string; vertexOffset: number; vertexCount: number }>[],
  placements: readonly ShirtPlacement[],
  defaults: readonly ShirtPlacement[],
) {
  // The fit preset belongs to the default relative layout of all three panels.
  for (const pieceId of torsoSides.keys()) {
    const placed = placements.find((placement) => placement.pieceId === pieceId);
    const original = defaults.find((placement) => placement.pieceId === pieceId);
    if (
      !placed ||
      !original ||
      placed.sourceOriginM.some((value, index) => value !== original.sourceOriginM[index]) ||
      placed.rotationRowMajor.some((value, index) => value !== original.rotationRowMajor[index]) ||
      placed.translationM.some((value, index) => value !== original.translationM[index])
    )
      return;
  }

  const sideRadiusM = 0.26;
  const depthRadiusM = 0.21;
  const quarterArcM = 0.37;
  const torsoCenterDepthM = 0.023;
  const maximumWrapHeightM = 1.23;
  const flatAtHeightM = 1.32;
  const backRaiseM = 0.033;
  for (const { pieceId, vertexOffset, vertexCount } of ranges) {
    const side = torsoSides.get(pieceId);
    if (!side) continue;
    for (let vertex = vertexOffset; vertex < vertexOffset + vertexCount; vertex++) {
      const at = vertex * 4;
      const x = positionsMInvMass[at]!;
      const y = positionsMInvMass[at + 1]!;
      const z = positionsMInvMass[at + 2]!;
      const angle = ((Math.PI / 2) * x) / quarterArcM;
      const t = Math.min(
        1,
        Math.max(0, (flatAtHeightM - y) / (flatAtHeightM - maximumWrapHeightM)),
      );
      const blend = t * t * (3 - 2 * t);
      positionsMInvMass[at] = x + (sideRadiusM * Math.sin(angle) - x) * blend;
      if (side === -1) positionsMInvMass[at + 1] = y + backRaiseM * blend;
      positionsMInvMass[at + 2] =
        z + (torsoCenterDepthM + side * depthRadiusM * Math.cos(angle) - z) * blend;
    }
  }
}

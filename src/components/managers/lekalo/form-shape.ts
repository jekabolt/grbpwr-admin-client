// The cloth form's pure part, as in the cloth-edit adapter's src/lib/cloth/garment-edit/form-store.ts
// (12f2c7f2f) without its server half: this screen keeps the form in the browser's fitting cache, not on a tech card.

const MAX_VERTICES = 100_000;
const MAX_TRIANGLES = 400_000;

export type ClothFormBuild = Readonly<{
  solverVersion: string;
  mesher: string;
  sceneBuilder: string;
  body: string;
  /** Scene panel id → fabric / physical preset id. */
  fabricByPanel: Readonly<Record<string, string>>;
}>;
export type ClothFormSettle = Readonly<{
  reason: 'rest' | 'step-limit' | 'fixed';
  thresholdMm: number;
  windowSteps: number;
  steps: number;
  residualMm: number;
}>;
export type ClothFormPanel = Readonly<{ id: string; vertexStart: number; vertexCount: number }>;

/** A form: positions and flat uv per vertex (metres, scene order), triangles, panel ranges. */
export type ClothFormShape = Readonly<{
  positions: Float32Array;
  flat: Float32Array;
  triangles: Uint32Array;
  panels: readonly ClothFormPanel[];
  settle: ClothFormSettle;
}>;

export function clothFormShapeProblem(shape: ClothFormShape): string | null {
  const vertices = shape.positions.length / 3;
  if (!Number.isInteger(vertices) || vertices === 0) return 'positions must be xyz per vertex';
  if (vertices > MAX_VERTICES) return `more than ${MAX_VERTICES} vertices`;
  if (shape.flat.length !== vertices * 2) return 'flat must be uv per vertex';
  const triangles = shape.triangles.length / 3;
  if (!Number.isInteger(triangles) || triangles === 0)
    return 'triangles must be three indices each';
  if (triangles > MAX_TRIANGLES) return `more than ${MAX_TRIANGLES} triangles`;
  for (const index of shape.triangles)
    if (index >= vertices) return `triangle index ${index} is past the last vertex`;
  for (const value of shape.positions)
    if (!Number.isFinite(value)) return 'positions must be finite';
  let next = 0;
  for (const panel of shape.panels) {
    if (!panel.id) return 'a panel has no id';
    if (panel.vertexStart !== next || panel.vertexCount <= 0)
      return `panel ${panel.id} does not continue the vertex order`;
    next += panel.vertexCount;
  }
  if (next !== vertices) return 'panels must cover every vertex in order';
  const { settle } = shape;
  if (settle.reason === 'fixed') {
    if (settle.thresholdMm !== 0 || settle.windowSteps !== 0) return 'a fixed run has no rest test';
  } else {
    if (!(settle.thresholdMm >= 0.01 && settle.thresholdMm <= 5))
      return 'the rest threshold must be 0.01..5 mm';
    if (settle.reason === 'rest' && !(settle.residualMm < settle.thresholdMm))
      return 'a rest needs the last move below the threshold';
  }
  return null;
}

/** A form at rest and what made it: kept with the fitting so a reload starts Play from it. */
export type SavedClothForm = Readonly<{ shape: ClothFormShape; build: ClothFormBuild }>;

import { clothCard } from '../cloth-cards';

export type GpuPrepRequest = { module: WebAssembly.Module; scene: string; shared?: boolean };
export type GpuPrepReply =
  | { ok: true; start: string; files: Record<string, ArrayBuffer>; shared?: boolean }
  | { ok: false; message: string };

/** One run of the cloth module: the scene is /work/scene.json, the answer is read from /work/out.json. */
export type DenseBuildRequest = {
  module: WebAssembly.Module;
  scene: string;
  args: readonly string[];
};
export type DenseBuildReply =
  | { ok: true; scene: ArrayBuffer; ms: number }
  | { ok: false; message: string };

/** The garment's fabric as the fit reads it from the scene; `source` says where the numbers come from. */
export type SceneFabric = Readonly<{
  /** Thickness of one layer, mm: the radius a fold bends at. */
  thicknessMm: number;
  /** Coulomb friction of the fabric on the mannequin. */
  bodyFriction: number;
  /** Number of cloth vertices before global or local refinement. */
  sourceVertices?: number;
  /** Vertex counts by panel before changing the resolution of the mesh. */
  sourcePanelVertices?: Readonly<Record<string, number>>;
  /** Measured vertex mass for an archived contact calibration. */
  layerReferenceMassKg?: number;
  source: string;
}>;

export const SELF_GAP = 0.0015;
export function sceneFabric(preset?: string): SceneFabric {
  const card = clothCard(preset ?? 'cotton');
  if (!card) return DEFAULT_SCENE_FABRIC;
  return {
    thicknessMm: card.parameters.thickness * 1000,
    bodyFriction: card.parameters.friction,
    source: 'fabric table: ' + card.name,
  };
}
export const DEFAULT_SCENE_FABRIC = sceneFabric();

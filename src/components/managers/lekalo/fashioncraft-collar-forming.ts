// Archive payload only. Play uses the project's finishing operations.
type Vec2 = readonly [number, number];
type Triple = readonly [number, number, number];
type RollTarget = Readonly<{ vertex: number; weight: number; stand: boolean }>;
type RollPanel = Readonly<{
  curve: readonly Vec2[];
  facing: boolean;
  vertices: readonly RollTarget[];
}>;

export type FashionCraftCollarForming = Readonly<{
  support: Triple;
  supportLocal: number;
  neckline: readonly number[];
  panels: readonly RollPanel[];
  edges: readonly Vec2[];
  radiusM: number;
  turnDegrees: number;
  pressGain: number;
  takeFormedRest: boolean;
  afterDrapeFrames: number;
  formingFrames: number;
}>;

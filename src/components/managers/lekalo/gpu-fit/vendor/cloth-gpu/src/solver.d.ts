// Types for the verbatim JavaScript beside this file (not part of the copy).
/* eslint-disable @typescript-eslint/no-explicit-any */
export const GRAB_STIFFNESS: number;
export const DEFAULT_SETTINGS: Readonly<Record<string, unknown>>;
/** Settings for after a hand lets go of the cloth. */
export const AFTER_RELEASE: Readonly<Record<string, unknown>>;
export function selfTopology(
  pack: {
    n: number;
    positions: Float32Array;
    terms: ArrayBuffer;
  },
  reach?: number,
): { triangles: Uint32Array; near: Uint32Array };
export class ClothSolver {
  static create(
    device: GPUDevice,
    pack: any,
    shaders: Record<string, string>,
    options?: {
      settings?: Record<string, unknown>;
      subgroups?: boolean;
      grabs?: number;
      sweepMask?: Uint8Array;
      parallelGrid?: boolean;
    },
  ): Promise<ClothSolver>;
  readonly n: number;
  readonly settings: Record<string, unknown>;
  reset(): void;
  inheritContactSides(previous: ClothSolver): void;
  readRestGradient(): Promise<Float32Array>;
  rememberRest(transform: (source: string) => string, reference?: Float32Array): Promise<void>;
  forgetRest(): void;
  dispose(): void;
  origin: number[];
  steps: number;
  awake: number;
  readonly selfBase: number;
  readonly state: 'dragging' | 'resting' | 'settling';
  readonly positionBuffer: GPUBuffer;
  readonly start: GPUBuffer;
  readonly velocity: GPUBuffer;
  readonly history: GPUBuffer;
  readonly body: GPUBuffer;
  readonly quietRun: number;
  /** The term list on the device (the package's terms, then grab and self-contact slots). */
  readonly terms: GPUBuffer;
  configure(settings?: Record<string, unknown>): void;
  setLayerScale(share: number): void;
  grab(grab: {
    vertices: number[];
    weights: number[];
    target: number[];
    stiffness?: number;
  }): number | null;
  moveGrab(id: number, target: number[]): void;
  release(id: number, options?: { endDamping?: boolean }): void;
  wake(): void;
  checkRest(): Promise<string>;
  encodeSteps(encoder: GPUCommandEncoder, count?: number, timed?: boolean): boolean;
  run(count: number, batch?: number): Promise<number>;
  readWorld(): Promise<Float64Array>;
  /** Self contact waits for the seams to close; call once a frame. */
  watchSeams(): Promise<boolean>;
  readonly selfActive: boolean;
  seamMedian?: number;
}
export function requestDevice(options?: {
  subgroups?: boolean;
}): Promise<{ adapter: GPUAdapter; device: GPUDevice }>;

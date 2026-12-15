import { describe, expect, it } from 'vitest';
import { acceptsStitches, restoreStitches, stitchKey, type StitchState } from './layer-checkpoint';
import type { ClothSolver } from './vendor/cloth-gpu/src/solver.js';

const buffer = (size: number) => ({ size });
const core = () =>
  ({
    positionBuffer: buffer(32),
    velocity: buffer(32),
    history: buffer(32),
    terms: buffer(320),
    selfBase: 2,
    awake: 0,
    steps: 0,
  }) as unknown as ClothSolver;
const checkpoint = (): StitchState => ({
  key: 'scene',
  frame: 1280,
  firstContact: 933,
  awake: 2,
  data: new ArrayBuffer(256),
});

describe('continuation after the last moving layer stitch', () => {
  it('only accepts a full readback inside the original frame budget', () => {
    const accept = (data: Partial<StitchState>) =>
      acceptsStitches({ ...checkpoint(), ...data }, 'scene', core(), 930, 4, 3600, 2);
    expect(accept({})).toBe(true);
    for (const change of [
      { frame: 1279 },
      { frame: 3600 },
      { firstContact: 929 },
      { firstContact: 1281 },
      { awake: 0 },
      { awake: 2561 },
      { key: 'changed' },
      { data: new ArrayBuffer(252) },
    ])
      expect(accept(change)).toBe(false);
  });

  it('restores all three motion arrays and only the contact tail, never the material or quiet counter', () => {
    const solver = core(),
      saved = checkpoint();
    const writes: unknown[][] = [];
    const device = {
      queue: { writeBuffer: (...args: unknown[]) => writes.push(args) },
    } as unknown as GPUDevice;
    restoreStitches(device, solver, saved, 2);
    expect(writes).toEqual([
      [solver.positionBuffer, 0, saved.data, 0, 32],
      [solver.velocity, 0, saved.data, 32, 32],
      [solver.history, 0, saved.data, 64, 32],
      [solver.terms, 160, saved.data, 96, 160],
    ]);
    expect(solver.steps).toBe(2560);
    expect(solver.awake).toBe(2);
  });

  it('invalidates changes to the complete scene, mesh mode and shader features', async () => {
    const device = (features: string[]) =>
      ({ features: new Set(features) }) as unknown as GPUDevice;
    const a = device(['a', 'b']);
    const key = await stitchKey('scene', false, a);
    expect(await stitchKey('scene', false, device(['b', 'a']))).toBe(key);
    expect(await stitchKey('scene2', false, a)).not.toBe(key);
    expect(await stitchKey('scene', true, a)).not.toBe(key);
    expect(await stitchKey('scene', false, device(['b']))).not.toBe(key);
  });
});

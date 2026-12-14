import { describe, expect, it, vi } from 'vitest';
import vbd from './vendor/cloth-gpu/shaders/vbd.wgsl?raw';
import { fastSettling, freeFoldTips } from './fast-settling';

const ply = [
  [0, 0.02],
  [0, 0],
  [1, 0],
  [1, -0.02],
];
const vertices = [...ply, ...ply].map((flat) => ({ flat }));
const indices = new Uint32Array([0, 1, 2, 3, 2, 1, 4, 5, 6, 7, 6, 5]);
const panels = ['outer', 'under'].map((id, i) => ({ id, vertexStart: 4 * i, vertexCount: 4 }));
const fold = { panels: ['outer', 'under'], preFold: true, angle: 180 };
const ids = [0, 3, 4, 7];

function study() {
  const writeBuffer = vi.fn();
  const tips = fastSettling(vbd, ids, { writeBuffer } as unknown as GPUQueue)!;
  const solver = {
    settings: { dt: 1 / 120, quiet: 0.0005, iterations: 16, quietSteps: 12, edgeContact: false },
    body: { size: 96 } as GPUBuffer,
    state: 'settling' as 'settling' | 'resting',
    wake: vi.fn(),
    quietRun: 1,
  };
  return { tips, solver, writeBuffer };
}

describe('Fast settling', () => {
  it('only considers a matched pair of folded plies with four unstitched narrow ends', () => {
    expect(freeFoldTips(indices, vertices, [[1, 6]], panels, [fold])).toEqual(ids);
    expect(freeFoldTips(indices, vertices, [[3, 7]], panels, [fold])).toEqual([]);
    for (const change of [{ preFold: false }, { angle: 90 }, { panels: ['outer', 'outer'] }])
      expect(freeFoldTips(indices, vertices, [], panels, [{ ...fold, ...change }])).toEqual([]);
    for (const width of [0, 0.1, 0.5])
      expect(
        freeFoldTips(indices, [{ flat: [0, width] }, ...vertices.slice(1)], [], panels, [fold]),
      ).toEqual([]);
  });

  it('keeps the original shader on an unknown layout or unmatched tips', () => {
    const { tips } = study();
    expect(tips.shader).toContain('min(slack,targets[v].w*body.pad1)');
    expect(tips.shader).toContain('v==0u || v==3u || v==4u || v==7u');
    const queue = {} as GPUQueue;
    expect(fastSettling(vbd, [], queue)).toBeUndefined();
    expect(fastSettling(tips.shader, ids, queue)).toBeUndefined();
    expect(fastSettling(vbd.replace('pad1:f32', 'extra:f32'), ids, queue)).toBeUndefined();
    expect(
      fastSettling(vbd.replace('initial_energy+1e-9', 'initial_energy'), ids, queue),
    ).toBeUndefined();
  });

  it('does not enter on an early cut, completed rest, different sweep count or incompatible body', () => {
    const { tips, solver, writeBuffer } = study();
    expect(tips.advance(solver, 400, 'settling', 500)).toBe(false);
    expect(tips.advance(solver, 400, 'resting', 3600)).toBe(false);
    for (const change of [
      { edgeContact: true },
      { iterations: 8 },
      { dt: 1 / 60 },
      { quiet: 0.001 },
    ])
      expect(
        tips.advance(
          { ...solver, settings: { ...solver.settings, ...change } },
          400,
          'settling',
          3600,
        ),
      ).toBe(false);
    solver.body = { size: 112 } as GPUBuffer;
    expect(tips.advance(solver, 400, 'settling', 3600)).toBe(false);
    expect(writeBuffer).not.toHaveBeenCalled();
    expect(solver.wake).not.toHaveBeenCalled();
    tips.verify(solver);
  });

  it('keeps tip resets local for 80 frames and requires fresh quiet windows around the mass switch', () => {
    const { tips, solver, writeBuffer } = study();
    const step = (frame: number, rest = 'settling') => tips.advance(solver, frame, rest, 3600);
    expect(step(400)).toBe(true);
    expect(tips.flowing).toBe(false);
    const allowance = new Float32Array([(0.5 * 0.00025 ** 2) / 16]);
    expect(writeBuffer).toHaveBeenLastCalledWith(solver.body, 92, allowance);
    expect(step(404)).toBe(true);
    expect(tips.flowing).toBe(true);
    const clearBuffer = vi.fn(),
      velocity = {} as GPUBuffer;
    tips.resetTips({ clearBuffer } as unknown as GPUCommandEncoder, velocity);
    expect(clearBuffer.mock.calls).toEqual(ids.map((v) => [velocity, v * 16, 16]));
    expect(step(424, 'resting')).toBe(true);
    expect(solver.wake).toHaveBeenCalledTimes(2);
    expect(step(480)).toBe(true);
    expect(tips.flowing).toBe(true);
    expect(step(484)).toBe(true);
    expect(tips.flowing).toBe(false);
    expect(solver.wake).toHaveBeenCalledTimes(3);
    expect(step(488)).toBe(false);
    expect(() => tips.finish(solver, 488)).toThrow();
    solver.body = { size: 96, label: 'replacement' } as GPUBuffer;
    tips.bind(solver);
    expect(writeBuffer).toHaveBeenLastCalledWith(solver.body, 92, allowance);
    solver.state = 'resting';
    solver.quietRun = 24;
    expect(() => tips.verify(solver)).toThrow();
    tips.finish(solver, 588);
    expect(writeBuffer).toHaveBeenLastCalledWith(solver.body, 92, new Float32Array([0]));
    tips.bind(solver);
    expect(writeBuffer).toHaveBeenCalledTimes(3);
    expect(step(592)).toBe(false);
    solver.quietRun = 23;
    expect(() => tips.verify(solver)).toThrow();
    solver.quietRun = 24;
    tips.verify(solver);
  });
});

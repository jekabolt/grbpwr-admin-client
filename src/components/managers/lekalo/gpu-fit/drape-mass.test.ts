import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import type { GpuPrepReply, GpuPrepRequest } from './gpu-fit-shared';
import { drapeMasses, plainSheet } from './drape-mass';
import { clothCards } from '../cloth-cards';

const scene = {
  version: 1,
  body: {
    vertices: [
      [0, 0, -2],
      [1, 0, -2],
      [0, 1, -2],
      [0, 0, -1],
    ],
    triangles: [
      [0, 2, 1],
      [0, 1, 3],
      [0, 3, 2],
      [1, 2, 3],
    ],
  },
  vertices: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map((flat) => ({ flat, world: [...flat, 0] })),
  triangles: [
    [0, 1, 2],
    [0, 3, 2],
  ],
  panels: [{ id: 'plain', vertexStart: 0, vertexCount: 4 }],
  seams: [],
  closures: [],
  facingTacks: [],
  layerTacks: [],
  options: { drapeFabric: 'cotton' },
};

it('admits only a single unweighted fabric with standard assembly', () => {
  expect(plainSheet(scene)).toBe(true);
  for (const extra of [
    { simulation: { load: { kg: 0.1, vertex: 0 } } },
    { lateCloth: {} },
    { version: 2 },
    { options: { ...scene.options, panelFabrics: {} } },
    { options: { ...scene.options, fabric: 'linen' } },
    { panels: [{ ...scene.panels[0]!, interfacing: {} }] },
    { panels: [{ ...scene.panels[0]!, arealDensityKgPerM2: 0.13 }] },
  ])
    expect(plainSheet({ ...scene, ...extra })).toBe(false);
});

it('checks every assembly mass, oriented face and vertex index without writing to the original', () => {
  const base = Float32Array.from([2, 1, 2, 1], (x) => (x * 0.2) / 6);
  const files = {
    'masses.bin': base.buffer,
    'triangles.bin': new Uint32Array([0, 1, 2, 0, 2, 3]).buffer,
  };
  for (const { density } of Object.values(clothCards)) {
    const expected = Float32Array.from([2, 1, 2, 1], (x) => (x / 6) * density);
    expect(new Float32Array(drapeMasses(scene, files, density)!)).toEqual(expected);
  }
  for (const density of [0, -1, NaN, Infinity])
    expect(drapeMasses(scene, files, density)).toBeUndefined();
  for (const bad of [
    [0, 1],
    [0, 1, 3, 0, 1, 4],
    [0, 1, 2, 0, 3, 2],
  ]) {
    expect(
      drapeMasses(scene, { ...files, 'triangles.bin': new Uint32Array(bad).buffer }, 0.125),
    ).toBeUndefined();
  }
  expect(base).toEqual(Float32Array.from([2, 1, 2, 1], (x) => (x * 0.2) / 6));
  new Uint32Array(base.buffer)[3]!++;
  expect(drapeMasses(scene, files, 0.125)).toBeUndefined();
});

it('matches start and all files in the installed module and preserves refusals and fallback', async () => {
  const module = await WebAssembly.compile(
    Uint8Array.from(
      await readFile(new URL('../vendor/lib/cloth/pkg/cloth_solver.wasm', import.meta.url)),
    ),
  );
  const postMessage = vi.fn<(reply: GpuPrepReply) => void>();
  const worker = {
    postMessage,
    onmessage: async (_event: { data: GpuPrepRequest }) => {
      throw Error('Missing preparation handler');
    },
  };
  vi.stubGlobal('self', worker);
  try {
    await import('./gpu-prep.worker');
    async function run(value: unknown, shared: boolean) {
      await worker.onmessage({ data: { module, scene: JSON.stringify(value), shared } });
      return postMessage.mock.lastCall![0];
    }
    for (const drapeFabric of ['cotton', 'linen']) {
      const sample = { ...scene, options: { drapeFabric } };
      const ref = await run(sample, false);
      if (!ref.ok) throw Error(ref.message);
      const trial = await run(sample, true);
      expect(trial).toEqual({ ...ref, shared: true });
    }
    // Not all sheet cards are also valid WASM drape preset IDs.
    for (const drapeFabric of ['viscose', 'suiting-wool', 'cotton-elastane']) {
      const sample = { ...scene, options: { drapeFabric } };
      const ref = await run(sample, false);
      expect(ref.ok).toBe(false);
      expect(await run(sample, true)).toEqual(ref);
    }
    const loaded = { ...scene, simulation: { load: { kg: 0.1, vertex: 0 } } };
    const normal = await run(loaded, false);
    expect(normal.ok).toBe(true);
    expect(await run(loaded, true)).toEqual(normal);
    const bad = { ...scene, triangles: [[0, 1, 9999]] };
    const refused = await run(bad, false);
    expect(refused.ok).toBe(false);
    expect(await run(bad, true)).toEqual(refused);
  } finally {
    vi.unstubAllGlobals();
  }
});

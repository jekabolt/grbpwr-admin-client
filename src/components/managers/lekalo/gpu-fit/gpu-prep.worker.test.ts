import { readFile } from 'node:fs/promises';
import { it, expect, vi } from 'vitest';
import type {
  DenseBuildRequest,
  DenseBuildReply,
  GpuPrepReply,
  GpuPrepRequest,
} from './gpu-fit-shared';
import { clothCards } from '../cloth-cards';

function patches() {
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
    vertices: [] as { flat: number[]; world: number[] }[],
    triangles: [] as number[][],
    panels: [] as {
      id: string;
      vertexStart: number;
      vertexCount: number;
      grainDegrees: number;
      arealDensityKgPerM2?: number;
    }[],
    seams: [],
    closures: [],
    facingTacks: [],
    layerTacks: [],
    options: { drapeFabric: 'cotton' },
  };
  for (let i = 0; i < 2; i++) {
    const start = scene.vertices.length;
    scene.panels.push({
      id: i ? 'B' : 'A',
      vertexStart: start,
      vertexCount: 4,
      grainDegrees: i * 90,
    });
    for (let [x, y] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const)
      scene.vertices.push({ flat: [x, y], world: [x + 2 * i, y, 0] });
    scene.triangles.push([start, start + 1, start + 2], [start, start + 2, start + 3]);
  }

  return scene;
}

it('packs two square metres using the selected cards and lets a sheet override mass only', async () => {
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
    for (const [preset, weight] of [
      ['cotton', undefined],
      ['linen', undefined],
      ['linen', clothCards.viscose.density],
    ] as const) {
      const sample = patches();
      const card = preset === 'cotton' ? clothCards['shirting-cotton'] : clothCards.linen;
      sample.panels[0]!.arealDensityKgPerM2 = weight;
      const scene = JSON.stringify({
        ...sample,
        options: { ...sample.options, panelFabrics: { A: { preset, grainDegrees: 0 } } },
      });
      await worker.onmessage({ data: { module, scene } });
      const reply = postMessage.mock.lastCall![0];
      if (!reply.ok) throw Error(reply.message);
      expect(JSON.parse(reply.start).panelFabricCount).toBe(1);
      const masses = new Float32Array(reply.files['drape-masses.bin']!);
      expect(masses.slice(0, 4).reduce((a, b) => a + b, 0)).toBeCloseTo(weight ?? card.density, 6);
      expect(masses.slice(4).reduce((a, b) => a + b, 0)).toBeCloseTo(
        clothCards['shirting-cotton'].density,
        6,
      );
      const base = new Float32Array(reply.files['masses.bin']!);
      expect(base.slice(4).reduce((a, b) => a + b, 0)).toBeCloseTo(0.2, 6);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it('packs the same elastic on Fast, Detailed and a locally refined neighbour', async () => {
  const { runWasiSolver } = await import('../wasm-fit/wasi-run');
  const module = await WebAssembly.compile(
    Uint8Array.from(
      await readFile(new URL('../vendor/lib/cloth/pkg/cloth_solver.wasm', import.meta.url)),
    ),
  );
  vi.doMock('./solver-module', () => ({ solverModuleOf: async () => module }));
  const built = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      onmessage!: (event: { data: DenseBuildReply }) => void;
      terminate() {}
      postMessage({ scene, args }: DenseBuildRequest) {
        expect(JSON.parse(scene)).not.toHaveProperty('originalGripAreaM2');
        built(args[0]);
        const files = new Map([['scene.json', new TextEncoder().encode(scene)]]);
        const run = runWasiSolver(module, new Uint8Array(0), () => undefined, {
          args: [...args],
          files,
        });
        if (run.exitCode) throw Error(run.stderr);
        this.onmessage({ data: { ok: true, scene: files.get('out.json')!.slice().buffer, ms: 0 } });
      }
    },
  );
  const worker = {
    postMessage: vi.fn<(reply: GpuPrepReply) => void>(),
    onmessage: async (_event: { data: GpuPrepRequest }) => {
      throw Error('Missing preparation handler');
    },
  };
  vi.stubGlobal('self', worker);
  try {
    vi.resetModules();
    await import('./gpu-prep.worker');
    const { denseSceneOf, refinePieces } = await import('./dense-scene');
    const base = patches();
    const coarse = {
      ...base,
      vertices: base.vertices.map(({ flat, world }) => ({
        flat: [flat[0]! / 5, flat[1]! / 5] as const,
        world: [world[0]! / 5, world[1]! / 5, 0] as const,
      })),
      elasticLines: [{ vertices: [4, 5, 6], ratio: 2, strength: 50 }],
    };
    const detailed = await denseSceneOf(coarse, 100);
    const local = await refinePieces(coarse, new Map([['A', 100]]));
    const both = await refinePieces(detailed, new Map([['A', 25]]));
    expect(detailed.panels[1]!.vertexStart).toBeGreaterThan(4);
    expect(local.panels[1]!.vertexStart).toBeGreaterThan(4);
    expect(both.panels[1]!.vertexStart).toBeGreaterThan(detailed.panels[1]!.vertexStart);
    const edited = await denseSceneOf(
      {
        ...coarse,
        elasticLines: [{ vertices: [6, 5, 4], ratio: 4, strength: 20 }],
      },
      100,
    );
    expect(built.mock.calls.filter(([name]) => name === 'dense-build-clean')).toHaveLength(1);
    const source = {
      ...coarse,
      fabric: {
        source: 'test',
        thicknessMm: 1,
        bodyFriction: 0.5,
        sourcePanelVertices: { A: 4, B: 4 },
      },
    };
    const fine = await denseSceneOf(source, 100);
    const finer = await refinePieces(fine, new Map([['A', 25]]));
    for (const refined of [fine, finer]) {
      const area = (refined as typeof fine & { originalGripAreaM2: number[] }).originalGripAreaM2;
      expect(area).toHaveLength(refined.vertices.length);
      expect(area[0]).toBeGreaterThan(0);
    }
    for (const scene of [coarse, detailed, local, both, edited]) {
      await worker.onmessage({ data: { module, scene: JSON.stringify(scene) } });
      const reply = worker.postMessage.mock.lastCall![0];
      if (!reply.ok) throw Error(reply.message);
      expect(JSON.parse(reply.start).elasticSegments).toBe(2);
      const words = new Uint32Array(reply.files['terms.bin']!);
      const floats = new Float32Array(words.buffer);
      const terms = [];
      for (let i = 0; i < words.length; i += 20) {
        if (words[i + 4] !== 4) continue;
        terms.push([words[i], words[i + 1], floats[i + 8], floats[i + 9]]);
      }
      const b = scene.panels[1]!.vertexStart;
      const rest = Math.fround(scene === edited ? 0.05 : 0.1);
      expect(terms).toEqual(
        scene === edited
          ? [
              [b + 2, b + 1, rest, 100],
              [b + 1, b, rest, 100],
            ]
          : [
              [b, b + 1, rest, 250],
              [b + 1, b + 2, rest, 250],
            ],
      );
    }
  } finally {
    vi.doUnmock('./solver-module');
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

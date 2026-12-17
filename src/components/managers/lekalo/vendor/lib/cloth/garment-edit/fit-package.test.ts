import { describe, expect, it } from 'vitest';

import { carryFitPositions, fitPackageMeshCheck, partMapSceneFit } from './fit-package';
import { goldenShirt } from './garment-edit.test-fixture';
import { coldLiveFit, libraryEditInput, type SolverScene } from './library-input';
import type { GarmentPartMap } from './part-map';
import type { FlatPoint } from './protocol';
import { garmentKey } from './protocol';
import realMap from './shirt-golden.map.json';
import sleeve from './shirt-golden.sl-r.mesh.json';

const MAP = realMap as unknown as GarmentPartMap;
const N = sleeve.flat.length;
const HEM = 82;

function scene(): SolverScene {
  const world = [0, 0, 0] as const;
  const mesh = sleeve.flat.map(([x, y]) => ({ flat: [x, y] as const, world }));
  return {
    version: 1,
    vertices: [...mesh, ...mesh.map((vertex) => ({ ...vertex }))],
    triangles: sleeve.triangles,
    panels: [
      { id: 'SL_R', vertexStart: 0, vertexCount: N },
      { id: 'SL_L', vertexStart: N, vertexCount: N },
    ],
    seams: [{ id: 'S1', operation: 1, pairs: [[0, N]] }],
    zipperRails: [],
    body: { kept: true },
  };
}

/** Cloth positions that say where each vertex came from: x = index. */
function marked(count: number): Float32Array {
  const out = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) out.set([index, index * 2, -index], index * 3);
  return out;
}

describe('fit package mesh check', () => {
  it('a hem drag keeps the mesh and names only moved sleeve vertices', () => {
    const live = coldLiveFit(scene(), goldenShirt(), MAP);
    const outline = live.snapshot.panels.find(({ id }) => id === 'SL_R')!.outline;
    const moved = outline.map(([x, y], at): FlatPoint => (at === HEM ? [x, y - 20] : [x, y]));
    const pkg = libraryEditInput(live, {
      type: 'garment-edit',
      garment: garmentKey('shirt-golden', 'M'),
      revision: 1,
      base: 0,
      phase: 'commit',
      changes: [{ kind: 'outline', panel: 'SL_R', outline: moved }],
    });
    if (!pkg.ok) throw new Error(pkg.problem);
    // The new scene is a whole fit body: fields the layer does not know pass through.
    expect(pkg.input.scene.zipperRails).toBe(live.scene.zipperRails);
    expect(pkg.input.scene.body).toBe(live.scene.body);

    const started = performance.now();
    const check = fitPackageMeshCheck(live.scene, pkg.input.scene);
    console.log('mesh check ms', (performance.now() - started).toFixed(2), 'vertices', 2 * N);
    if (!check.sameMesh) throw new Error(check.problem);
    expect(check.changedVertices.length).toBeGreaterThan(0);
    expect(Math.max(...check.changedVertices)).toBeLessThan(N);
    expect([...check.changedVertices]).toEqual([...check.changedVertices].sort((a, b) => a - b));
    expect(fitPackageMeshCheck(live.scene, live.scene)).toEqual({
      sameMesh: true,
      changedVertices: new Uint32Array(),
    });
  });

  it.each([
    ['vertex count 302 → 301', (s: SolverScene) => ({ ...s, vertices: s.vertices.slice(1) })],
    [
      'panel SL_L: id or vertex range changed',
      (s: SolverScene) => ({ ...s, panels: [s.panels[0], { ...s.panels[1], vertexStart: N - 1 }] }),
    ],
    [
      'triangles changed',
      (s: SolverScene) => ({ ...s, triangles: sleeve.triangles.map(([a, b, c]) => [a, c, b]) }),
    ],
    [
      'seam S1: pairs changed',
      (s: SolverScene) => ({ ...s, seams: [{ id: 'S1', pairs: [[1, N]] }] }),
    ],
  ])('a new mesh is not the same: %s', (problem, change) => {
    const before = scene();
    const after = change(before);
    const expected = problem.replace('302 → 301', `${2 * N} → ${2 * N - 1}`);
    expect(fitPackageMeshCheck(before, after)).toEqual({ sameMesh: false, problem: expected });
  });
});

describe('carry fit positions onto a new mesh', () => {
  it('the same mesh carries every position as it is', () => {
    const before = scene();
    const positions = marked(2 * N);
    expect(carryFitPositions(before, positions, scene())).toEqual(positions);
  });

  it('follows each vertex to its nearest old point in the same panel, whatever the numbering', () => {
    const before = scene();
    const reversed = before.vertices.slice(0, N).reverse();
    const after: SolverScene = {
      ...before,
      vertices: [...reversed, ...before.vertices.slice(N)],
    };
    const positions = marked(2 * N);
    const started = performance.now();
    const carried = carryFitPositions(before, positions, after);
    console.log('carry ms', (performance.now() - started).toFixed(2), 'vertices', 2 * N);
    for (let index = 0; index < N; index++) {
      const [x, y] = after.vertices[index].flat;
      const source = before.vertices.findIndex(
        ({ flat }, at) => at < N && flat[0] === x && flat[1] === y,
      );
      expect(carried[index * 3]).toBe(source);
    }
    expect(carried.subarray(N * 3)).toEqual(positions.subarray(N * 3));
  });

  it('a point between old points takes the nearest; a new panel starts at its world', () => {
    const before: SolverScene = {
      vertices: [
        { flat: [0, 0], world: [0, 0, 0] },
        { flat: [1, 0], world: [0, 0, 0] },
        { flat: [5, 5], world: [0, 0, 0] },
      ],
      panels: [
        { id: 'A', vertexStart: 0, vertexCount: 2 },
        { id: 'B', vertexStart: 2, vertexCount: 1 },
      ],
      seams: [],
    };
    const after: SolverScene = {
      vertices: [
        { flat: [0.4, 0.1], world: [9, 9, 9] },
        { flat: [0.9, -3], world: [9, 9, 9] },
        { flat: [0.5, 0.5], world: [7, 8, 9] },
      ],
      panels: [
        { id: 'A', vertexStart: 0, vertexCount: 2 },
        { id: 'C', vertexStart: 2, vertexCount: 1 },
      ],
      seams: [],
    };
    const positions = new Float32Array([1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect([...carryFitPositions(before, positions, after)]).toEqual([1, 1, 1, 2, 2, 2, 7, 8, 9]);
    expect(() => carryFitPositions(before, new Float32Array(3), after)).toThrow(TypeError);
  });
});

describe('part map on a scene mesh', () => {
  it('the golden map lands on the real sleeve mesh; a shifted layout does not', () => {
    const fit = partMapSceneFit(MAP, goldenShirt(), scene());
    const sleeveFit = fit.find(({ panel }) => panel === 'SL_R')!;
    console.log('SL_R cut on mesh mm', sleeveFit.cutOnMeshMaxMm.toFixed(3));
    expect(sleeveFit.cutOnMeshMaxMm).toBeLessThan(1);
    expect(fit.find(({ panel }) => panel === 'BP')!.cutOnMeshMaxMm).toBe(Infinity);

    const shifted = scene();
    const moved: SolverScene = {
      ...shifted,
      vertices: shifted.vertices.map(({ flat: [x, y], world }) => ({ flat: [x + 0.01, y], world })),
    };
    const off = partMapSceneFit(MAP, goldenShirt(), moved).find(({ panel }) => panel === 'SL_R')!;
    expect(off.cutOnMeshMaxMm).toBeGreaterThan(5);
  });
});

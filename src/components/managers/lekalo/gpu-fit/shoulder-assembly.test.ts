import { describe, expect, it, vi } from 'vitest';
import profile from '../solver-comparison/shirt-m-detailed.json';
import { Vector3 } from 'three';
import type { SceneFoldLine } from './fold-terms';
import { fittingOptions } from './fitting-search';
import { sewingPath } from './pre-fold-sewing';
import {
  armholeMask,
  collarRim,
  matchesAssembly,
  shoulderPasses,
  shoulderStart,
  shoulderTravel,
} from './shoulder-assembly';

vi.mock('./prepare-shirt', () => ({
  crossedEdges: () => [
    {
      key: '0/1/2/3',
      outerVertex: 0,
      lowerTriangle: [1, 2, 3],
      direction: new Vector3(0, 0, 1),
    },
  ],
}));

describe('optional shoulder assembly', () => {
  it('rejects different inputs or different initial positions without modifying the mesh', async () => {
    expect(fittingOptions(new URLSearchParams('fitSpeed=staged'))).toEqual({
      enabled: true,
      earlySweeps: false,
      shared: true,
      local: true,
    });
    expect(fittingOptions(new URLSearchParams('fitSpeed=other')).enabled).toBe(false);
    expect(await matchesAssembly('{"vertices":[]}', profile.vertices, profile)).toBe(false);
    const pack = {
      n: 5023,
      positions: new Float32Array(5023 * 4),
      origin: [0, 0, 0],
      indices: new Uint32Array(0),
      masses: new Float32Array(5023),
    };
    const copy = pack.positions.slice();
    expect(await shoulderStart(pack, { panels: [], seams: [] }, profile)).toBeUndefined();
    expect(pack.positions).toEqual(copy);
  });
  it('selects one ring from both armholes, regardless of triangle order', () => {
    const seams: { operation: number; pairs: [number, number][] }[] = [
      { operation: 120, pairs: [[0, 1]] },
      { operation: 140, pairs: [[2, 3]] },
    ];
    const idx = Uint32Array.of(0, 1, 4, 4, 5, 6, 6, 7, 8, 2, 3, 9);
    expect(armholeMask(10, idx, seams, [])).toBeUndefined();
    expect(armholeMask(10, idx, seams, [120, 120])).toBeUndefined();
    const mask = armholeMask(10, idx, seams, profile.armholes);
    expect(mask).toEqual(Uint8Array.of(1, 1, 1, 1, 1, 0, 0, 0, 0, 1));
    expect(armholeMask(10, idx.reverse(), seams, profile.armholes)).toEqual(mask);
    expect(armholeMask(10, idx, seams.slice(1), profile.armholes)).toBeUndefined();
    expect(armholeMask(10, idx, [...seams, ...seams], profile.armholes)).toBeUndefined();
  });
  it('honours the velocity limit and finishes exactly at the seam in both schedules', () => {
    const terms = new ArrayBuffer(80);
    new Uint32Array(terms).set([0, 1, 0, 0, 2, 2]);
    new Float32Array(terms).set([1, -1, 0, 0, 500], 8);
    const far = 0.214796,
      speed = 0.00135;
    const pack = {
      n: 2,
      termCount: 1,
      terms,
      positions: Float32Array.of(0, 0, 0, 0, far, 0, 0, 0),
    };
    const normal = sewingPath(pack, speed)!;
    expect(normal.frames).toBe(Math.ceil((1.5 * far) / speed));
    const paced = sewingPath(pack, speed, undefined, false, [], (far, speed) =>
      shoulderTravel(far, speed, profile.trajectory),
    )!;
    expect(paced.frames).toBe(209);
    for (const path of [normal, paced]) {
      let last = path.at(0).closed;
      expect(last).toBe(0);
      for (let f = 1; f <= path.frames; f++) {
        const { closed } = path.at(f);
        expect(closed).toBeGreaterThan(last);
        expect((closed - last) * far).toBeLessThanOrEqual(speed);
        last = closed;
      }
      expect(last).toBe(1);
      expect(path.at(path.frames).buffer[0]).toBe(0);
    }
  });
  it('boosts only the middle of braking, then restores full passes before closure', () => {
    let current = { iterations: 16, localIterations: 0 };
    for (let i = 1; i <= 240; i++) {
      current = shoulderPasses(i, 209, profile.trajectory) ?? current;
      expect(current.iterations).toBe(i < 193 ? 6 : 16);
      expect(current.localIterations).toBe(i >= 144 && i < 160 ? 2 : 0);
    }
    expect(shoulderPasses(1, 208, profile.trajectory)).toBeUndefined();
    expect(shoulderPasses(1, 209, { ...profile.trajectory, assemblyIterations: 8 })).toEqual({
      iterations: 8,
      localIterations: 0,
    });
  });
  it('requires a common collar joint, free edge and observed reversal before adding a contact', () => {
    const panels = ['front', 'rim', 'inner', 'other'].map((id, i) => ({
      id,
      vertexCount: 2,
      vertexStart: i * 2,
    }));
    const folds: SceneFoldLine[] = [
      {
        id: 'collar',
        preFold: true,
        angle: 180,
        toward: 'outside',
        panels: ['rim', 'inner'],
        path: [],
        pressed: true,
        side: 1,
      },
    ];
    const end = (v: number) => ({ vertices: [v], weights: [1] });
    const closures = [{ a: end(1), b: end(6) }];
    const x = (h: number) => new Float32Array([-1, 0, h, 0, 1, 0, h, 0, 0, -1, 0, 0, 0, 1, 0, 0]);
    const probe = (early: number, now: number, linked = 4, indices = [2, 3, 7]) =>
      collarRim(
        {
          panels,
          closures,
          seams: [
            {
              pairs: [
                [0, 4],
                [linked, 2],
              ],
            },
          ],
        },
        new Uint32Array(indices),
        [{ button: 'front', hole: 'other', top: 'front' }],
        folds,
        x(early),
        x(0.001),
        x(now),
        0.0015,
      );
    expect(probe(0.002, -0.001)).toMatchObject([{ key: '0/1/2/3', clearance: 0.0015 }]);
    expect(probe(0.001, -0.001)).toEqual([]);
    expect(probe(0.002, 0.001)).toEqual([]);
    expect(probe(0.002, -0.001, 5)).toEqual([]);
    expect(probe(0.002, -0.001, 4, [2, 3, 7, 3, 2, 6])).toEqual([]);
  });
});

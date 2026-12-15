import { describe, expect, it } from 'vitest';
import { ironClearance, syncPressGaps } from './iron-contacts';
import { supportCrossings } from './prepare-shirt';
import { ClothSolver, DEFAULT_SETTINGS } from './vendor/cloth-gpu/src/solver.js';
import { preFoldGrips, holdPreFolds, releasePreFolds } from './pre-fold-hold';
import vbd from './vendor/cloth-gpu/shaders/vbd.wgsl?raw';
import {
  compressionResistance,
  gripSweep,
  restSweep,
  settledContacts,
  crossingSides,
  sewingContacts,
  contactOrder,
  contactPositions,
  orderedContacts,
  snapshotRange,
} from './pre-fold-contacts';
import search from './vendor/cloth-gpu/shaders/selfcontact.wgsl?raw';
import type { SceneFoldLine } from './fold-terms';

const base = {
  positions: new Float32Array([-1, -1, 0, 0, 1, -1, 0, 0, 0, -0.1, 0, 0, 0, -0.4, 0.002, 0]),
  uv: new Float32Array([-1, -1, 1, -1, 0, -0.1, 0, 0.4]),
  indices: [0, 1, 2],
};
const panel = { id: 'a', vertexStart: 0, vertexCount: 4 };
const fold: SceneFoldLine = {
  id: 'fold',
  panels: ['a'],
  side: 1,
  toward: 'inside',
  preFold: true,
  path: [
    [-1, 0],
    [1, 0],
  ],
  angle: 180,
  pressed: false,
};
describe('sewing a laid fold', () => {
  it('keeps the compression law in both energy paths through sewing, settling and gripping', () => {
    const source = compressionResistance(contactPositions(vbd));
    for (const shader of [source, settledContacts(source), gripSweep(settledContacts(source))]) {
      expect(shader.match(/axial\(ew,t\.b\.w,cz,t\.c\.w,dot\(w,w\)\)/g)).toHaveLength(2);
      expect(shader.match(/axial\(ef,t\.c\.x,cz,t\.c\.w,dot\(f,f\)\)/g)).toHaveLength(2);
      expect(shader).toContain('if s < -1.0/3.0 && c>0.0');
    }
    expect(() => compressionResistance('')).toThrow('Missing axial cloth energy');
  });
  it('uses a separate slot for the rest gradient and keeps the full energy test', () => {
    const initial = contactPositions(vbd);
    for (const source of [initial, settledContacts(initial)]) {
      const drag = restSweep(source);
      expect(drag).toContain('probes[config.moving+v]=vec4f(gradients[0]');
      expect(drag).toContain('let r=probes[config.moving+v].xyz');
      expect(drag).toContain('probes[copyIndex] = positions[copyIndex]');
      expect(drag.slice(drag.indexOf('initial_energy=energies[0];'))).toContain(
        source.slice(source.indexOf('initial_energy=energies[0];')),
      );
      expect(source).not.toContain('remember_rest');
    }
    expect(() => restSweep('')).toThrow('missing contact shader section');
  });
  it('does not allow energy growth during a grip with either line search', () => {
    const source = settledContacts(contactPositions(vbd));
    for (const shader of [source, source.replace('initial_energy+1e-9', 'initial_energy+slack')]) {
      const grip = gripSweep(shader);
      expect(grip).toContain('energies[0]<=initial_energy && energies[0]<1e25');
      expect(grip).toContain('let load=g-share*r');
      const work = 'initial_energy-energies[0]>=dot(probes[config.moving+v].xyz,old-candidate)';
      expect(grip).toContain(work);
      expect(restSweep(shader)).not.toContain(work);
      expect(restSweep(shader)).toContain('energies[0]<=initial_energy+');
    }
  });
  it('guards only the line search on an unmarked hinge after assembly', () => {
    const initial = contactPositions(vbd);
    const settled = settledContacts(initial);
    const energy = 'fn energy_value(';
    expect(settled.split(energy)[0]).toBe(initial.split(energy)[0]);
    expect(settled.split(energy)[1]).toContain('if t.a.y==0.0');
    expect(settled).toContain('was[local]=positions[v].xyz');
    expect(settled).toContain('mix(oldA,na,fraction)');
    expect(initial).not.toContain('startVolume');
    expect(() => settledContacts('')).toThrow('missing contact shader section');
  });
  it('keeps dispatch order and maps contact neighbours back to their own dispatch', () => {
    const original = Uint32Array.of(3, 0, 2, 1);
    expect([...contactOrder(original, 4)]).toEqual([3, 0, 2, 1, 1, 3, 2, 0]);
    expect([...original]).toEqual([3, 0, 2, 1]);
    expect(snapshotRange(33)).toEqual({ offset: 33, count: 2 });
    expect(contactPositions(vbd)).toContain('probes[other].xyz');
    const changed = orderedContacts(search);
    expect(changed).toContain('atomicMax(&words[list');
    expect(changed).toContain('distance(p,m)');
    expect(crossingSides(changed, [], [])).toEqual(changed);
    const corner = { outerVertex: 3, lowerTriangle: [6, 7, 8], side: -1 };
    const first = crossingSides(
      changed,
      [corner],
      [
        [2, 1],
        [3, 2],
        [1, 3],
        [4, 5],
      ],
    );
    const guarded = crossingSides(first, [{ ...corner, outerVertex: 9, side: 1 }], []);
    expect(guarded).toContain(
      '(v==3u || v==2u || v==1u) && all(f.xyz==vec3u(6u,7u,8u)) {s = -1.0;}',
    );
    expect(guarded).toContain('(v==9u) && all(f.xyz==vec3u(6u,7u,8u)) {s = 1.0;}');
    expect(guarded.indexOf('s = -1.0;')).toBeLessThan(guarded.indexOf('let faceDistance'));
    expect(crossingSides(changed, [corner], [[3, 6]])).not.toContain('v==3u || v==6u');
    expect(changed).not.toContain('let push=max(find.gap-s*dot(p-a,normal),0.0);');
    expect(changed.match(/which\[k-1u\]>t/g)).toHaveLength(2);
  });
  it('restricts early contacts to a connected fold until release', () => {
    const pieces = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({
      ...panel,
      id,
      vertexStart: i * panel.vertexCount,
    }));
    const shader = sewingContacts(
      search,
      pieces,
      [
        { ...fold, panels: ['a', 'b'] },
        { ...fold, panels: ['c'] },
        { ...fold, panels: ['b', 'd'] },
        { ...fold, panels: ['e'], angle: 0 },
      ],
      7,
    );
    expect(shader).toContain('terms[7u].info.y!=0u');
    expect(shader).toContain('v>=0u && v<4u {return 2u;}');
    expect(shader).toContain('v>=8u && v<12u {return 1u;}');
    expect(shader).toContain('v>=12u && v<16u {return 2u;}');
    expect(shader).not.toContain('v>=16u && v<20u');
  });
  it('checks each folded panel against itself while distinct layers are sewn', () => {
    const pieces = ['a', 'b', 'c'].map((id, i) => ({
      ...panel,
      id,
      vertexStart: i * panel.vertexCount,
    }));
    const shader = sewingContacts(
      search,
      pieces,
      [
        { ...fold, panels: ['a'] },
        { ...fold, panels: ['b'] },
        { ...fold, panels: ['c'], preFold: false },
      ],
      0,
      [{ a: ['a'], b: ['c'] }],
    );
    expect(shader).toContain('if find.sewing!=0u');
    expect(shader).toContain('v>=0u && v<4u {return 1u;}');
    expect(shader).toContain('v>=4u && v<8u {return 2u;}');
    expect(shader).toContain('v>=0u && v<4u {return (w>=8u && w<12u);}');
    expect(shader).not.toContain('v>=8u && v<12u {return 3u;}');
    expect(shader).toContain('if !sewing_pair(v,w) && (group_id==0u || group_id!=sewing_group(w))');
  });
  it('keeps the sewing mask through gravity updates and releases it at closure', () => {
    const find = {};
    const writes: number[][] = [];
    const solver = {
      settings: { ...DEFAULT_SETTINGS },
      device: {
        queue: {
          writeBuffer(target: object, offset: number, data: ArrayBuffer) {
            if (target !== find) return;
            expect(offset).toBe(0);
            expect(data.byteLength).toBe(64);
            writes.push(Array.from(new Uint32Array(data, 40, 3)));
          },
        },
      },
      find,
      gridCells: 16,
      gridCap: 128,
      pack: {},
      n: 4,
      alignment: 256,
      colors: [],
    };
    for (const settings of [
      {},
      { selfSewing: true },
      { gravity: [0, 0, 0] },
      { selfSewing: false },
    ])
      ClothSolver.prototype.configure.call(solver, settings);
    expect(writes).toEqual([
      [16, 128, 0],
      [16, 128, 1],
      [16, 128, 1],
      [16, 128, 0],
    ]);
  });
  it('requires both sides of every early contact to exist and be distinct', () => {
    const run = (a: string[], b: string[]) =>
      sewingContacts(search, [{ ...panel, id: 'a' }], [], 0, [{ a, b }]);
    expect(() => run([], ['a'])).toThrow('missing sewing layer');
    expect(() => run(['a'], ['a'])).toThrow('same panel');
    expect(() => run(['missing'], ['absent'])).toThrow('missing sewing panel missing');
  });
  it('only protects opposite surfaces, including two pairs sharing a panel', () => {
    const pieces = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({
      ...panel,
      id,
      vertexStart: i * panel.vertexCount,
    }));
    const shader = sewingContacts(search, pieces, [], 0, [
      { a: ['a'], b: ['b'] },
      { a: ['c'], b: ['b', 'd'] },
    ]);
    expect(shader).toContain('if find.sewing!=0u');
    expect(shader).not.toContain('if terms[0u].info.y!=0u');
    expect(shader).toContain('v>=0u && v<4u {return (w>=4u && w<8u);}');
    expect(shader).toContain('v>=4u && v<8u {return (w>=0u && w<4u) || (w>=8u && w<12u);}');
    expect(shader).toContain('v>=8u && v<12u {return (w>=4u && w<8u) || (w>=12u && w<16u);}');
    expect(shader).toContain('v>=12u && v<16u {return (w>=8u && w<12u);}');
    expect(shader).not.toContain('v>=16u && v<20u');
    expect(shader).toContain('if !sewing_pair(v,w)');
    expect(orderedContacts(shader)).toContain('find.sewing');
  });
  it('holds only overlapping folded faces, never an ordinary drawn line', () => {
    const pairs = preFoldGrips(base, [panel], [fold], 0.0021);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.height).toBeCloseTo(0.002, 7);
    expect(preFoldGrips(base, [panel], [{ ...fold, preFold: false }], 0.0021)).toEqual([]);
    expect(preFoldGrips(base, [panel], [{ ...fold, angle: 0 }], 0.0021)).toEqual([]);
  });
  it('keeps projected points at reach on a vertical support and visits wings in vertex order', () => {
    const mesh = {
      positions: Float32Array.of(
        0,
        -1,
        -1,
        0,
        0,
        -1,
        1,
        0,
        0,
        -0.1,
        0,
        0,
        0.002,
        -0.4,
        0,
        0,
        8,
        -0.4,
        0,
        0,
        -0.002,
        -0.5,
        0,
        0,
      ),
      uv: Float32Array.of(...base.uv, 0, 0.5, 0, 0.6),
      indices: [0, 1, 2, 0, 2, 1],
    };
    const pieces = [{ ...panel, vertexCount: 6 }];
    const pairs = preFoldGrips(mesh, pieces, [fold], 0.002, true);
    expect(pairs.map((p) => p.outerVertex)).toEqual([3, 5]);
    expect(pairs.map((p) => p.lowerTriangle)).toEqual([
      [0, 1, 2],
      [0, 1, 2],
    ]);
    expect(pairs).toEqual(preFoldGrips(mesh, pieces, [fold], 0.002));
  });
  it('holds a pair by the outside until release and allows the inside to slide', () => {
    const pitch = 0.002;
    const pack = {
      positions: new Float32Array([...base.positions, ...base.positions]),
      uv: new Float32Array([...base.uv, ...base.uv]),
      indices: [0, 1, 2, 4, 5, 6],
      n: 8,
      termCount: 0,
      terms: new ArrayBuffer(0),
      ranges: new Uint32Array(32),
      incident: new Uint32Array(0),
    };
    const pieces = [panel, { ...panel, id: 'b', vertexStart: 4 }];
    for (const toward of ['inside', 'outside'] as const) {
      const pairs = preFoldGrips(pack, pieces, [{ ...fold, panels: ['a', 'b'], toward }], pitch);
      expect(
        preFoldGrips(pack, pieces, [{ ...fold, panels: ['a', 'b'], toward }], pitch, true),
      ).toEqual(pairs);
      expect(pairs).toHaveLength(2);
      expect(pairs[0]!.anchor?.toArray().reduce((a, b) => a + b)).toBeCloseTo(1);
      expect(pairs[1]!.anchor).toBeUndefined();
      const held = holdPreFolds(pack, pairs, { stiffness: 1, massRef: 0 });
      const values = new Float32Array(held.terms);
      expect(values[48]).toBeCloseTo(-3 * pitch, 7);
      expect(values[52]).toBe(-1);
      expect(values[68]).toBeCloseTo(-pitch, 7);
      expect(values[72]).toBe(0);
      const released = releasePreFolds(held.terms, 0, pitch);
      expect([released[45], released[65]]).toEqual([0, 0]);
    }
  });
  it('appends a press after separating a sewn corner without replacing its contact or side', () => {
    const pack = {
      positions: new Float32Array([...base.positions, ...base.positions]),
      uv: new Float32Array([...base.uv, ...base.uv]),
      indices: [0, 1, 2, 4, 5, 6],
      n: 8,
      termCount: 1,
      terms: new ArrayBuffer(80),
      ranges: new Uint32Array(32),
      incident: new Uint32Array(0),
    };
    new Uint32Array(pack.terms).set([3, 0, 1, 2, 14, 4]);
    const guard = {
      key: 'corner',
      outerVertex: 7,
      lowerTriangle: [4, 5, 6] as [number, number, number],
      side: -1,
    };
    const pressure = { stiffness: 1, massRef: 0 };
    const separated = supportCrossings(pack, [guard], pressure, 0.0015);
    const shader = crossingSides(orderedContacts(search), [guard], []);
    const pairs = [
      { outerVertex: 3, lowerTriangle: [0, 1, 2] as [number, number, number], height: 0.0006 },
    ];
    const pressed = holdPreFolds(separated, pairs, pressure);
    syncPressGaps(pressed.terms, pack.termCount, pairs);
    const changed = ironClearance(shader, separated.termCount, pairs.length);
    expect(pressed.termCount).toBe(4);
    expect(pressed.terms.slice(80, 160)).toEqual(separated.terms.slice(80));
    expect(new Float32Array(pressed.terms)[8]).toBeCloseTo(Math.abs(pairs[0]!.height), 8);
    expect(changed).toContain('(v==7u) && all(f.xyz==vec3u(4u,5u,6u)) {s = -1.0;}');
    expect(changed).toContain('pairIndex = 2u; pairIndex < 3u');
    const both = ironClearance(changed, 7, 2);
    expect(both).toContain('pairIndex = 2u; pairIndex < 3u');
    expect(both).toContain('pairIndex = 7u; pairIndex < 9u');
    expect(both.split('var clearance = find.gap;')).toHaveLength(2);
    expect(both).toContain('term.a=vec4f(clearance,');
  });
  it('releases attraction but keeps the non-crossing side without changing existing terms', () => {
    const pack = {
      ...base,
      n: 4,
      termCount: 1,
      terms: new ArrayBuffer(80),
      ranges: new Uint32Array(16),
      incident: new Uint32Array(0),
    };
    new Uint32Array(pack.terms).set([0, 1, 2, 0, 0, 3]);
    const held = holdPreFolds(pack, preFoldGrips(pack, [panel], [fold], 0.0021), {
      stiffness: 1,
      massRef: 0,
    });
    expect(held.termCount).toBe(3);
    const reals = new Float32Array(held.terms);
    expect(reals[28]).toBe(-reals[48]!);
    expect(reals[35]).toBe(-reals[55]!);
    const off = releasePreFolds(held.terms, pack.termCount, 0.0015);
    expect(off.byteOffset).toBe(80);
    expect([off[5], off[25]]).toEqual([4, 0]);
    expect(reals[28]).toBeCloseTo(0.0015, 7);
    expect(reals[32]).toBe(1);
    expect(held.terms.slice(0, 80)).toEqual(pack.terms);
  });
});

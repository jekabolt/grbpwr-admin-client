import { describe, expect, it } from 'vitest';
import {
  fittingOptions,
  fittingSearch,
  guardedFittingGrid,
  parallelFittingGrid,
} from './fitting-search';
import { orderedContacts, sewingContacts } from './pre-fold-contacts';
import { ironClearance } from './iron-contacts';
import { DEFAULT_SETTINGS } from './vendor/cloth-gpu/src/solver.js';
import selfcontact from './vendor/cloth-gpu/shaders/selfcontact.wgsl?raw';
import step from './vendor/cloth-gpu/shaders/step.wgsl?raw';

describe('fitting contact search', () => {
  it('reserves one range per cell, keeps ordered ties and falls back on a clipped search', () => {
    const standard = guardedFittingGrid(orderedContacts(selfcontact));
    const s = parallelFittingGrid(standard);
    expect(s).toContain('@workgroup_size(64)\nfn grid_reserve(');
    expect(s).not.toContain('fn grid_scan(');
    expect(s).not.toContain('find.cells+h+1u');
    expect(s).toContain('atomicStore(&grid[2u*find.cells],0u)');
    expect(s).toContain('atomicAdd(&grid[2u*find.cells],n)');
    expect(s).toContain('atomicLoad(&grid[2u*find.cells+1u+h])');
    expect(s).toContain('if used<SELF_CANDIDATES {candidates[v*SELF_CANDIDATES+used]=NONE;}');
    expect(s).toContain('best[k-1u]==d && which[k-1u]>t');
    expect(s).toContain('if k>0u && which[k-1u]==t {continue;}');
    expect(s).toContain('if !indexed && (is_near(');
    expect(s).toContain('atomicOr(&grid[3u*find.cells+1u+find.cap],0x80000000u)');
    expect(() => parallelFittingGrid(orderedContacts(selfcontact))).toThrow();
    expect(() => parallelFittingGrid(guardedFittingGrid(selfcontact))).toThrow();
    expect(() => parallelFittingGrid(s)).toThrow();
    expect(() => parallelFittingGrid(standard.replace('t==NONE', 'false'))).toThrow();
  });
  it('preserves direct layer exclusions during sewing in indexed and overflow searches', () => {
    const panels = ['front', 'facing', 'pocket'].map((id, i) => ({
      id,
      vertexStart: 3 * i,
      vertexCount: 3,
    }));
    const sewing = sewingContacts(selfcontact, panels, [], 0, [
      { a: ['front'], b: ['facing'] },
      { a: ['front'], b: ['pocket'] },
    ]);
    const source = guardedFittingGrid(orderedContacts(sewing));
    const parallel = parallelFittingGrid(source);
    const filters = (text: string) =>
      text.slice(text.indexOf('fn sewing_pair('), text.indexOf('fn closest('));
    expect(filters(parallel)).toContain('if find.sewing!=0u');
    expect(filters(parallel)).toEqual(filters(source));
    expect(parallel).toContain('if is_near(v,f.x) || is_near(v,f.y) || is_near(v,f.z)');
    expect(parallel).toContain(
      'if !indexed && (is_near(v,f.x) || is_near(v,f.y) || is_near(v,f.z))',
    );
  });
  it('retains the pressed gap when rebuilding the parallel search after draping', () => {
    const parallel = parallelFittingGrid(guardedFittingGrid(orderedContacts(selfcontact)));
    const pressed = ironClearance(parallel, 321, 17);
    const early = ironClearance(orderedContacts(selfcontact), 321, 17);
    expect(parallelFittingGrid(guardedFittingGrid(early))).toBe(pressed);
    expect(pressed).toContain('fn grid_reserve(');
    expect(pressed).toContain('var pairIndex = 321u; pairIndex < 338u');
    expect(pressed).toContain('term.a=vec4f(clearance,find.stiffness');
  });
  it('keeps reference iterations on resume even when both technical options are requested', () => {
    const options = (key: string) => fittingOptions(new URLSearchParams(key));
    const both = '&fitGrid=local&fitPrep=shared';
    const full = { enabled: true, earlySweeps: false, shared: true, local: true };
    expect(options('fitSpeed=resume' + both + '&fitTips=steady')).toEqual(full);
    expect(options('fitSpeed=trial' + both)).toEqual({ ...full, earlySweeps: true });
    expect(options('fitSpeed=resume')).toEqual({ ...full, shared: false, local: false });
    expect(options('fitSpeed=resume&fitGrid=local')).toEqual({ ...full, shared: false });
    expect(options('fitSpeed=resume&fitPrep=shared')).toEqual({ ...full, local: false });
    for (const key of ['', both, 'fitSpeed=unknown' + both])
      expect(options(key)).toEqual({
        enabled: false,
        earlySweeps: false,
        shared: false,
        local: false,
      });
  });

  const settings = { ...DEFAULT_SETTINGS, contact: 0.000375 };
  it('covers the largest relative move until the next search without changing the exact query', () => {
    const grid = fittingSearch(settings)!;
    expect(grid.sewing.selfGrid).toBe(2);
    expect(grid.sewing.selfReach).toBeCloseTo(0.00945, 10);
    expect(grid.settled).toEqual({ selfReach: 0.008, selfGrid: 1 });
    expect(step).toContain('2.0*r,4.0*r');
    expect(step).toContain('params.relaxation*rq-');
    for (const relaxation of [0.1, 0.45, 0.5]) {
      const trial = fittingSearch({ ...settings, relaxation })!;
      const maximumMove = 4 * settings.contact * relaxation;
      expect(trial.sewing.selfReach).toBeGreaterThan(0.008 + 2 * maximumMove);
    }
  });

  it('retains the every-step search on resume and leaves unsupported packs unchanged', () => {
    const resumed = fittingSearch({ ...settings, selfGrid: 1, contact: 0.00075 })!;
    expect(resumed.sewing).toEqual(resumed.settled);
    for (const change of [
      { selfGrid: 0 },
      { selfGrid: 0.5 },
      { selfReach: 0.012 },
      { selfCell: 0.02 },
      { contact: 0 },
      { contact: 0.1 },
      { relaxation: 0.51 },
      { refresh: true },
      { selfQuery: NaN },
      { selfQuery: Infinity },
    ])
      expect(fittingSearch({ ...settings, ...change })).toBeUndefined();
  });

  it('falls back to the full loop and neighbourhood exclusions on overflow or a clipped box', () => {
    const panels = [
      { id: 'a', vertexStart: 0, vertexCount: 3 },
      { id: 'b', vertexStart: 3, vertexCount: 3 },
    ];
    const sewing = sewingContacts(selfcontact, panels, [], 1, [{ a: ['a'], b: ['b'] }]);
    const shader = guardedFittingGrid(orderedContacts(sewing));
    expect(shader).toContain('atomicOr(&grid[3u*find.cells+1u+find.cap],0x80000000u)');
    expect(shader).toContain(
      'let indexed=find.grid==1u && atomicLoad(&grid[3u*find.cells+1u+find.cap])==0u',
    );
    expect(shader).toContain('select(find.tris,SELF_CANDIDATES,indexed)');
    expect(shader).toContain('if indexed {t=candidates[');
    expect(shader).toContain('if !indexed && (is_near(');
    expect(shader).toContain('d==best[SELF_SLOTS-1u]');
    expect(() => guardedFittingGrid(shader)).toThrow();
    expect(() =>
      guardedFittingGrid(selfcontact.replace('atomicAdd(&grid[3u', 'atomicAdd(&grid[4u')),
    ).toThrow();
  });
});

import { describe, expect, it } from 'vitest';
import { fittingOptions, fittingSearch, guardedFittingGrid } from './fitting-search';
import { orderedContacts, sewingContacts } from './pre-fold-contacts';
import { DEFAULT_SETTINGS } from './vendor/cloth-gpu/src/solver.js';
import selfcontact from './vendor/cloth-gpu/shaders/selfcontact.wgsl?raw';
import step from './vendor/cloth-gpu/shaders/step.wgsl?raw';

describe('fitting contact search', () => {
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

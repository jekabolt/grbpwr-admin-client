import { it, expect } from 'vitest';
import { panelCloth, withPatternCloth } from './panel-cloth';

const stock = { stockCode: 'test-article', weightGsm: 125, grainDegrees: 0 };
const ring = [
  { x: 100, y: -40 },
  { x: 120, y: -40 },
  { x: 120, y: -20 },
];
const regions = [
  { outer: ring, holes: [] },
  { outer: ring.map((p) => ({ ...p, x: p.x + 40 })), holes: [] },
];
it('takes the sheet weight and grain without inventing a mechanical preset', () => {
  expect(panelCloth(stock)).toEqual({ panel: { arealDensityKgPerM2: 0.125, grainDegrees: 0 } });
  expect(panelCloth({ ...stock, preset: 'wool' }).selection).toEqual({
    preset: 'wool',
    grainDegrees: 0,
  });
  expect(panelCloth(stock, undefined, 90, { preset: 'linen', grainDegrees: 90 }).selection).toEqual(
    { preset: 'linen', grainDegrees: 0 },
  );
});
it('maps authored zones to metres on the original chart, keeping the grain on the panel', () => {
  const { panel } = panelCloth(undefined, { weight: 'Medium', regions }, 45);
  expect(panel.grainDegrees).toBe(45);
  expect(panel.interfacing).toEqual({
    bendWarpMultiplier: 3.7,
    bendWeftMultiplier: 2.77,
    regionsFlatM: [
      {
        outer: [
          [0.1, -0.04],
          [0.12, -0.04],
          [0.12, -0.02],
        ],
        holes: [],
      },
      {
        outer: [
          [0.14, -0.04],
          [0.16, -0.04],
          [0.16, -0.02],
        ],
        holes: [],
      },
    ],
  });
  expect(panelCloth(stock, { regions }).panel.interfacing).toBeUndefined();
  expect(
    panelCloth(stock, { weight: 'Light', regions, shape: { mode: 'allowance' } }).panel.interfacing,
  ).toBeUndefined();
  expect(() => panelCloth(undefined, { regions, weight: 'Heavy' })).toThrow('grain direction');
});
it('takes the current cloth when reusing an existing mesh and clears deleted settings', () => {
  const fresh = { id: 'a', vertexStart: 0, vertexCount: 3 };
  const cached = {
    ...fresh,
    vertexCount: 50,
    ...panelCloth(stock, { weight: 'Heavy', regions }).panel,
  };
  const result = withPatternCloth(
    { panels: [cached], options: { panelFabrics: { a: { preset: 'silk', grainDegrees: 30 } } } },
    { panels: [fresh] },
  );
  expect(result.panels[0]).toEqual({ ...fresh, vertexCount: 50 });
  expect(result.options?.panelFabrics).toBeUndefined();
  expect(cached.interfacing).toBeDefined();
});

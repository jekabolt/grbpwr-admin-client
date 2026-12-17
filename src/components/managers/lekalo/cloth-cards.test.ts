import { expect, it } from 'vitest';
import { clothCards, clothCard, drapePanels } from './cloth-cards';

it('maps the light cotton choice to the seed measurement and preserves its weft estimate', () => {
  const cotton = clothCard('cotton');
  expect(cotton).toEqual(clothCard('shirting-cotton'));
  expect(cotton?.parameters).toMatchObject({
    density: 0.125,
    thickness: 0.0006,
    bend_weft: 2.1249999999999998e-7,
  });
  expect(clothCard('constructor')).toBeUndefined();
});

it.each(Object.keys(clothCards))('keeps the assigned stock weight when selecting %s', (preset) => {
  const a = { id: 'a' },
    b = { id: 'b', sourcePieceId: 'c' },
    d = { id: 'd', arealDensityKgPerM2: 0.18 };
  const expected = clothCard(preset)!.parameters.density;
  expect(
    drapePanels([a, b, d], { drapeFabric: preset, panelFabrics: { c: { preset: 'linen' } } }),
  ).toEqual([{ ...a, arealDensityKgPerM2: expected }, { ...b, arealDensityKgPerM2: 0.234 }, d]);
  expect(drapePanels([d], { drapeFabric: preset })).toBeUndefined();
  expect(
    drapePanels([a], { drapeFabric: 'cotton', panelFabrics: { a: { preset: 'denim' } } }),
  ).toBeUndefined();
  expect(drapePanels([a])).toBeUndefined();
});

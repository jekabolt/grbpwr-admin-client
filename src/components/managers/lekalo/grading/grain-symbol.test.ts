import { expect, it } from 'vitest';
import { grainHint, grainSymbol } from './grain-symbol';
import { copyHeightArtwork, heightArtwork } from './height-artwork';
import type { GradeArtwork } from '../fixture';

it('fits a shared arrow to the collar without editing the axis or measuring the shortened symbol', () => {
  const collar = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 40 },
    { x: 0, y: 40 },
  ];
  const source = { a: { x: 50, y: 80 }, b: { x: 50, y: -40 } };
  const symbol = grainSymbol(source, collar)!;
  expect(symbol.a.x).toBe(50);
  expect(symbol.b.x).toBe(50);
  expect(symbol.a.y).toBeLessThan(40);
  expect(symbol.b.y).toBeGreaterThan(0);
  expect(symbol.a.y).toBeGreaterThan(symbol.b.y);
  expect(grainHint(symbol, source).lengthMm).toBe(120);
  expect(source).toEqual({ a: { x: 50, y: 80 }, b: { x: 50, y: -40 } });
  expect(grainSymbol(symbol, collar)).toBe(symbol);
  expect(grainSymbol(null, collar)).toBeUndefined();
});

it('retains the original directed grain on another height without accepting proposed grainlines', () => {
  const axis = {
    kind: 'grain' as const,
    a: { x: 10, y: 80 },
    b: { x: 10, y: -40 },
    angleDeg: -90,
    ranges: [],
    confidence: 1,
  };
  const features: NonNullable<GradeArtwork['features']> = {
    pieceLabel: 'Collar',
    materialLabel: 'Cotton',
    quantity: 2,
    grain: { ...axis, origin: 'proposed' },
    grainDirected: true,
    fold: null,
    drills: [],
    notches: [],
    internal: [],
  };
  expect(copyHeightArtwork(features)).toBeUndefined();
  const source = copyHeightArtwork({ ...features, grain: { ...axis, origin: 'operator' } })!;
  const result = heightArtwork(source).features!;
  expect(result).toMatchObject({
    pieceLabel: 'Collar',
    quantity: 2,
    materialLabel: 'Cotton',
    grainDirected: true,
    grain: { ...axis, origin: 'derived' },
  });
  expect(result.grain!.a).not.toBe(axis.a);
});

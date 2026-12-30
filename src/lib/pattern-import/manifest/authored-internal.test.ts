import { describe, expect, it } from 'vitest';
import {
  authoredInternalVertices,
  parseManifestAuthoredInternal,
  sampleAuthoredQuadratic,
} from './authored-internal';
import type { AuthoredQuadraticGrid } from '../types';

const grid: AuthoredQuadraticGrid = [0, 0, 3_000_000, 0, 10_000_000, 0];

it('retains the original dart diamond and paired samples on a rotated double-ended dart', () => {
  const entry = {
    index: 0,
    label: 'draft-cad:fish-eye',
    closed: true,
    vertices: [0, 0, 3, 5, 0, 10, -3, 5],
  };
  expect(parseManifestAuthoredInternal([entry], 1)).toEqual([entry]);
  const leg = (sign: number) =>
    [0, 0.2, 0.4, 0.53, 0.75, 1].map((t) => {
      const offset = sign * 5 * Math.sin(Math.PI * t);
      return { x: 357.24 + 42 * t + 0.8 * offset, y: -11.567 + 56 * t - 0.6 * offset };
    });
  const vertices = authoredInternalVertices([...leg(1), ...leg(-1).slice(1, -1).reverse()]);
  const sampled = { ...entry, vertices };
  expect(parseManifestAuthoredInternal([sampled], 1)).toEqual([sampled]);
  for (const invalid of [
    { ...sampled, closed: false },
    { ...sampled, label: 'draft-cad:dart' },
    { ...sampled, vertices: vertices.slice(0, 6) },
    { ...sampled, vertices: vertices.slice(0, -2) },
    { ...sampled, vertices: vertices.with(3, vertices[3] + 1000) },
    { ...sampled, vertices: vertices.map(() => 0) },
    { ...sampled, vertices: vertices.with(2, NaN) },
  ])
    expect(parseManifestAuthoredInternal([invalid], 1)).toBeNull();
});

describe('the fixed-grid French curve contract', () => {
  it('samples the actual quadratic midpoint even when start, control and end are collinear', () => {
    expect(sampleAuthoredQuadratic(grid)).toEqual([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 10, y: 0 },
    ]);
    const reversal: AuthoredQuadraticGrid = [0, 0, 20_000_000, 0, 10_000_000, 0];
    const points = sampleAuthoredQuadratic(reversal)!;
    expect(points.length).toBeGreaterThan(3);
    expect(Math.max(...points.map(({ x }) => x))).toBeGreaterThan(10);
    expect(points.at(-1)).toEqual({ x: 10, y: 0 });
  });

  it('refuses coincident endpoints, non-grid controls and excessive subdivision', () => {
    expect(sampleAuthoredQuadratic([0, 0, 3_000_000, 0, 0, 0])).toBeNull();
    expect(sampleAuthoredQuadratic([0, 0, Number.NaN, 0, 1_000_000, 0])).toBeNull();
    expect(sampleAuthoredQuadratic([0, 0, 0, 10 ** 15, 10 ** 15, 0])).toBeNull();
  });

  it('retains legacy samples and only parses an explicit, open French-curve grid', () => {
    const ordinary = {
      index: 0,
      label: 'draft-cad:french-curve',
      closed: false,
      vertices: authoredInternalVertices(sampleAuthoredQuadratic(grid)!),
    };
    expect(parseManifestAuthoredInternal([ordinary], 1)).toEqual([ordinary]);
    expect(parseManifestAuthoredInternal([{ ...ordinary, quadratic: grid }], 1)).toEqual([
      { ...ordinary, quadratic: grid },
    ]);
    for (const invalid of [
      { ...ordinary, quadratic: [0, 0, 0] },
      { ...ordinary, quadratic: [0, 0, 0.5, 0, 10_000_000, 0] },
      { ...ordinary, quadratic: grid, label: 'draft-cad:internal-line' },
      { ...ordinary, quadratic: grid, closed: true },
    ])
      expect(parseManifestAuthoredInternal([invalid], 1)).toBeNull();
  });
});

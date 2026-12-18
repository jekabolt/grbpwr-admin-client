import { expect, it } from 'vitest';
import { squareSpec } from '../gate';
import type { PieceSpec } from '../types';
import { planScopes } from './scope';

function region(rank: number): PieceSpec {
  const base = squareSpec();
  return {
    ...base,
    seed: 10 + rank,
    printedSizeRange: [rank, rank],
    ungraded: false,
    nameOrigin: 'text',
    sizes: [{ ...base.sizes[0], rank, sizeId: 1 + rank, sizeToken: String(rank) }],
  };
}

function plan(a: PieceSpec, b: PieceSpec, split = false) {
  const targets = ['main', 'contrast'].map((scopeKey) => ({
    scopeKey,
    label: scopeKey,
    fabricPurpose: scopeKey,
    bomLineKey: scopeKey,
    isInterlining: false,
  }));
  return planScopes(
    [b, a],
    {
      byPurpose: split ? { main: [a.seed], contrast: [b.seed] } : { main: [a.seed, b.seed] },
      interliningInBom: false,
      proposals: [],
    },
    targets,
  );
}
it('collects separately printed sizes in rank order with their original region and material', () => {
  const a = region(0),
    b = region(1);
  const merged = plan(a, b);
  expect(merged.problems).toEqual([]);
  expect(merged.scopes[0].specs).toHaveLength(1);
  expect(merged.scopes[0].specs[0].sizes.map((z) => [z.rank, z.sourceSeed, z.cut])).toEqual([
    [0, a.seed, a.sizes[0].cut],
    [1, b.seed, b.sizes[0].cut],
  ]);
  expect(plan(a, b, true).scopes.map((s) => s.specs[0].sizes.map((z) => z.rank))).toEqual([
    [0],
    [1],
  ]);
});
it('keeps duplicates blocked when titles, print ranges, cut instructions or mapped sizes conflict', () => {
  const a = region(0),
    b = region(1);
  for (const change of [
    { displayName: 'different' },
    { printedSizeRange: [0, 1] as [number, number] },
    { printedSizeRange: undefined },
    { nameOrigin: 'ai' as const },
    { piecesPerGarment: 2 },
    { unfoldedFold: true },
    { sizes: [{ ...b.sizes[0], sizeId: a.sizes[0].sizeId }] },
  ]) {
    expect(plan(a, { ...b, ...change }).problems[0]?.kind).toBe('duplicate');
  }
});

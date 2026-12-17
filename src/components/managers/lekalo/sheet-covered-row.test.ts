import { describe, expect, it } from 'vitest';
import type { LayerCard } from './sheet-layers';
import { stepOrder, registeredCover } from './sheet-covered-row';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';

function rank(last: string[] | undefined, extra: string[] = []) {
  const ops = [
    { operationNumber: 1, inputKeys: ['a', 'b'], outputUnitKey: 'ab', layerOrder: ['b', 'a'] },
    { operationNumber: 2, inputKeys: ['c', 'd'], outputUnitKey: 'cd' },
    { operationNumber: 3, inputKeys: ['ab', 'cd'], outputUnitKey: 'all', layerOrder: last },
  ];
  if (extra.length)
    ops.push({
      operationNumber: 4,
      inputKeys: ['a', 'd'],
      outputUnitKey: 'other',
      layerOrder: extra,
    });
  return stepOrder({
    operations: ops.reverse(),
    pieces: ['a', 'b', 'c', 'd', 'unrelated'].map((lineKey) => ({ lineKey })),
  } as unknown as LayerCard);
}

describe('local order of assembly blocks', () => {
  it('passes order to members without inventing order inside a unit', () => {
    const below = rank(['cd', 'ab']);
    expect(below('b', 'a')).toBe(true);
    expect(below('a', 'b')).toBe(false);
    expect(below('d', 'a')).toBe(true);
    expect(below('d', 'b')).toBe(true);
    expect(below('c', 'd')).toBe(false);
    expect(below('d', 'c')).toBe(false);
    expect(below('unrelated', 'b')).toBe(false);
  });

  it('declines missing, partial, duplicated, stale and contradictory orders', () => {
    for (const order of [undefined, ['ab'], ['cd', 'cd'], ['cd', 'new']]) {
      const below = rank(order);
      expect(below('d', 'a')).toBe(false);
      expect(below('a', 'd')).toBe(false);
    }
    const below = rank(['cd', 'ab'], ['a', 'd']);
    expect(below('a', 'd')).toBe(false);
    expect(below('d', 'a')).toBe(false);
  });
});

it('starts only a fully registered cover on the outside of its facing', () => {
  const mesh = {
    vertices: [0, 1, 2].flatMap((x) =>
      [0, 2 * SELF_GAP].map((z) => ({
        world: [x, 0, z] as const,
        flat: [x, 0] as const,
      })),
    ),
  };
  const a = { vertices: [0, 2, 4], weights: [0.25, 0.5, 0.25] } as const;
  const b = { vertices: [1, 3, 5], weights: [0.5, 0, 0.5] } as const;
  const pair = { a, b };
  expect(registeredCover(mesh, [pair])).toBe(true);
  expect(registeredCover(mesh, [])).toBe(false);
  expect(registeredCover(mesh, [pair, { a: b, b: a }])).toBe(false);
  expect(registeredCover(mesh, [pair, { a, b: a }])).toBe(false);
  expect(registeredCover(mesh, [pair, { a, b: { ...b, weights: [1, 0, 0] } }])).toBe(false);
});

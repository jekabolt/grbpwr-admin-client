import { describe, expect, it } from 'vitest';
import type { LayerCard } from './sheet-layers';
import { stepOrder } from './sheet-covered-row';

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

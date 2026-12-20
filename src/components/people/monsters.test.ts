import { expect, it } from 'vitest';
import { dealMonsters, monster, monsterCount } from './monsters';
import { fabrics, pieces } from './patterns';
import { rememberMonster, savedMonster } from './monster-image';

it('deals eight different cuts and expressions in the full palette', () => {
  const cards = dealMonsters().map(monster);
  expect(new Set(cards.map((m) => m.piece)).size).toBe(8);
  expect(new Set(cards.map((m) => m.color))).toEqual(new Set(fabrics));
  expect(new Set(cards.map((m) => [m.eyes, m.brows, m.mouth].join())).size).toBe(8);
  expect(monster(monsterCount - 1).piece).toBe(pieces.at(-1));
});

it('only animates the exact image confirmed by the server', () => {
  rememberMonster('/avatar/abc', 0);
  expect(savedMonster('/avatar/abc')).toBe(0);
  expect(savedMonster('')).toBeUndefined();
  expect(savedMonster('/avatar/def')).toBeUndefined();
  rememberMonster('/avatar/def', monsterCount);
  expect(savedMonster('/avatar/def')).toBeUndefined();
});

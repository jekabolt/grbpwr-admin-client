import { describe, it, expect } from 'vitest';
import type { ChainSet, LineClass } from '../../types';
import { fragmentRowReview, fragmentReview } from './fragment-review';

const row = (
  id: number,
  sizeLabel: string | null,
  chains: number[],
  role: LineClass['role'] = 'size',
): LineClass => ({
  id,
  sizeLabel,
  chains,
  role,
  sig: 'row-' + id,
  confidence: 1,
  totalLengthMm: 0,
  evidence: [],
});
const rows = [row(0, 'S', [7]), row(1, 'M', [19]), row(2, null, [23], 'internal')];
const chain = (id: number, path: number, from: number, to: number) => ({
  id,
  ranges: [{ path, from, to }],
});
const set = {
  classes: rows,
  chains: [chain(7, 50, 0, 1), chain(19, 50, 1, 2), chain(23, 51, 0, 1), chain(27, 50, 0, 1)],
} as ChainSet;
describe('source-range review on the current assembly', () => {
  it('confirms only actual ranges, with line answers above row answers across successive edits', () => {
    const reviewed = fragmentRowReview(rows, rows, rows, ['row-2', 'obsolete']);
    const r = fragmentReview({
      ...set,
      fragmentReview: reviewed,
      assigned: [
        { chain: 23, classes: [1] },
        { chain: 7, classes: [] },
      ],
    });
    expect(r.targets(51, 0, 'S')).toEqual(['M']);
    expect(r.targets(50, 0, 'S')).toEqual([]);
    expect(r.targets(50, 1, 'S')).toEqual(['S']);
  });
  it('rebinds just the affected samples, including source edges outside the clicked chain', () => {
    const mapped = fragmentRowReview(
      rows,
      rows,
      [{ ...rows[0], sizeLabel: 'M' }, { ...rows[1], sizeLabel: 'S' }, rows[2]],
      [],
    );
    const r = fragmentReview({ ...set, fragmentReview: mapped });
    expect(r.targets(52, 0, 'S')).toEqual(['M']);
    expect(r.targets(52, 0, 'M')).toEqual(['S']);
    expect(r.targets(52, 0, 'L')).toEqual(['L']);
  });
  it('requires agreement where answers cover the same original edge, and honors an explicit shared answer', () => {
    const a = fragmentReview({
      ...set,
      assigned: [
        { chain: 7, classes: [0] },
        { chain: 27, classes: [1] },
      ],
    });
    expect(a.targets(50, 0, 'S')).toEqual([]);
    expect(a.targets(50, 1, 'S')).toEqual(['S']);
    const b = fragmentReview({ ...set, assigned: [{ chain: 7, classes: [0, 1] }] });
    expect(b.targets(50, 0, 'S')).toEqual(['S', 'M']);
  });
});

it('binds a renamed sample only in the file that supplied the row', () => {
  const geometry = {
    chains: set.chains,
    paths: [
      { id: 50, src: { file: 'one' } },
      { id: 51, src: { file: 'one' } },
    ],
  } as Parameters<typeof fragmentRowReview>[4];
  const changed = fragmentRowReview(
    rows,
    rows,
    [{ ...rows[0], sizeLabel: 'L' }, rows[1], rows[2]],
    [],
    geometry,
  );
  const review = fragmentReview({ ...set, fragmentReview: changed });
  expect(review.targets(60, 0, 'S', 'one')).toEqual(['L']);
  expect(review.targets(60, 0, 'S', 'two')).toEqual(['S']);
});

it('a role edit covers its source edges and keeps the independent sample on other paths', () => {
  const edited = [{ ...rows[0], role: 'ignore' as const, sizeLabel: null }, rows[1], rows[2]];
  const changed = fragmentRowReview(rows, rows, edited, []);
  const r = fragmentReview({ ...set, fragmentReview: changed });
  expect(r.targets(50, 0, 'S')).toEqual([]);
  expect(r.targets(75, 0, 'S')).toEqual(['S']);
});

it('only an explicit common role shares the source edges with all named sizes', () => {
  const common = row(3, null, [7], 'common');
  const current = { ...set, classes: [...rows, common] };
  expect(fragmentReview(current).sharedChains.size).toBe(0);
  const r = fragmentReview({ ...current, assigned: [{ chain: 7, classes: [3] }] });
  expect(r.targets(50, 0, 'S')).toEqual(['S', 'M']);
  expect([...r.sharedChains]).toEqual([7]);
  expect(r.targets(50, 1, 'S')).toEqual(['S']);
});

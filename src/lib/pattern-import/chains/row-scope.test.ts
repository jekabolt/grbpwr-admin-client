import { describe, expect, it } from 'vitest';
import type { Chain, ChainSet, IRPath, PathRange, RowScope, Sheet } from '../types';
import { captureRow, membersOf, rowSources, scopedRow } from './row-scope';
import { readScope, scopeParts } from './row-scope-record';

const files = [{ id: 'pdf', sha256: 'a'.repeat(64) }];
const path = (id: number, op: number, x: number): IRPath => ({
  id,
  closed: false,
  style: 0,
  src: { file: 'pdf', page: 1, op, sub: 0 },
  pts: [0, 1, 2].map((y) => ({ x, y })),
});
const makeSheet = (paths: IRPath[]): Sheet => ({
  id: 0,
  poses: [],
  pairs: [],
  bbox: { minX: 0, maxX: 2, minY: 0, maxY: 2 },
  missing: [],
  paths,
  texts: [],
  rasters: [],
  styles: [],
  warnings: [],
});
const range = (path: number, from = 0, to = 2) => ({ path, from, to });
const setOf = (ranges: PathRange[][]): ChainSet => ({
  chains: ranges.map(
    (r, id): Chain => ({
      id,
      closed: false,
      pts: [],
      ranges: r,
      style: 0,
      lengthMm: 2,
      motif: null,
    }),
  ),
  classes: [
    {
      id: 0,
      role: 'size',
      sig: 'row',
      sizeLabel: 'L',
      chains: ranges.map((_, i) => i),
      totalLengthMm: ranges.length * 2,
      evidence: [],
      confidence: 0.7,
    },
  ],
  orphans: [],
  warnings: [],
  bundles: [],
});

describe('whole-row PDF decision', () => {
  const sheet = makeSheet([path(9, 12, 0), path(4, 13, 0)]);
  const selected = [range(9)];
  async function original() {
    return captureRow(await rowSources(sheet, files, selected), [selected])!;
  }
  it('finds both children after renumbering, including in a different row, and keeps coincident foreign ink', async () => {
    const now = makeSheet([path(60, 13, 0), path(44, 12, 0)]);
    const set = setOf([[range(60)], [range(44, 1, 2)], [range(44, 0, 1)]]);
    const scope = await original();
    const m = membersOf(scope, await rowSources(now, files, scope), set);
    expect([...m.whole]).toEqual([1, 2]);
    expect(m.lost).toBe(false);
    const changed = scopedRow(
      set,
      set.classes[0],
      m.whole,
      { sig: 'row', role: 'ignore', sizeLabel: null },
      false,
    );
    expect(changed.classes.map((c) => [c.role, c.chains])).toEqual([
      ['size', [0]],
      ['ignore', [1, 2]],
    ]);
    expect(changed.chains).toBe(set.chains);
  });
  it('holds a mixed carrier and detects changed geometry and missing input', async () => {
    const scope = await original(),
      mixed = setOf([[range(9, 0, 1), range(4)]]);
    const found = membersOf(scope, await rowSources(sheet, files, scope), mixed);
    expect([...found.partial]).toEqual([0]);
    expect(found.lost).toBe(true);
    for (const [s, f] of [
      [makeSheet([path(9, 12, 1)]), files],
      [sheet, [{ id: 'pdf', sha256: 'b'.repeat(64) }]],
    ] as const) {
      const match = membersOf(scope, await rowSources(s, f, scope), setOf([selected]));
      expect([...match.partial]).toEqual(f === files ? [0] : []);
      expect(match.whole.size).toBe(0);
      expect(match.lost).toBe(true);
    }
  });
  it('does not silently capture a row with an unreferenced member', async () => {
    expect(captureRow(await rowSources(sheet, files, selected), [selected, []])).toBeNull();
  });
  it('only replays a complete ledger, independently for each row', async () => {
    const one = await original();
    const scope: RowScope = { v: 1, paths: Array.from({ length: 130 }, () => one.paths[0]) };
    const parts = scopeParts(scope, 'row').map((value) => ({
      kind: 'legend-ranges',
      step: 'sizes',
      subject: 'range',
      value,
    }));
    expect(readScope([...parts].reverse(), 'row', parts.length)).toEqual(scope);
    expect(readScope(parts.slice(1), 'row', parts.length)).toBeUndefined();
    expect(readScope([...parts, parts[0]], 'row', parts.length)).toBeUndefined();
    expect(readScope(parts, 'other', parts.length)).toBeUndefined();
  });
});

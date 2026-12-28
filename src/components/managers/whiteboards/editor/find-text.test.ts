import { expect, it } from 'vitest';
import { createObject } from '../model/objects';
import { cellRect, findText, replaceText } from './find-text';

const point = { x: 0, y: 0 };
const grid = {
  ...createObject('table', point, 'author'),
  width: 400,
  height: 100,
  table: {
    cells: [
      ['A+B', 'a+b a+b'],
      ['A+B', 'control'],
    ],
    widths: [50, 150],
    heights: [30, 70],
  },
};

it('finds visible cells and replaces literal text without changing locked or hidden items', () => {
  const section = { ...createObject('section', point, 'author'), contentsHidden: true };
  const locked = { ...grid, id: 'locked', locked: true };
  const hidden = { ...grid, id: 'hidden', sectionId: section.id };
  const items = [grid, section, locked, hidden];
  const hits = findText(items, 'a+b');
  expect(hits).toHaveLength(6);
  expect(hits[1].cell).toEqual([0, 1]);
  expect(cellRect(grid, [0, 1])).toEqual({ x: 100, y: 0, width: 300, height: 30 });
  const next = replaceText(items, hits, 'a+b', '$1');
  expect(next[0].table?.cells).toEqual([
    ['$1', '$1 $1'],
    ['$1', 'control'],
  ]);
  expect(grid.table.cells[0][0]).toBe('A+B');
  expect(next[2]).toBe(locked);
  expect(next[3]).toBe(hidden);
});
it('addresses a merged cell once and reveals its whole scaled rectangle', () => {
  const merged = {
    ...grid,
    table: { ...grid.table, merges: [{ row: 0, col: 0, rows: 1, cols: 2 }] },
  };
  expect(findText([merged], 'a+b').map((h) => h.cell)).toEqual([
    [0, 0],
    [1, 0],
  ]);
  expect(cellRect(merged, [0, 0])).toEqual({ x: 0, y: 0, width: 400, height: 30 });
});

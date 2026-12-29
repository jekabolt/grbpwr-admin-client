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

it('moves untouched links and formatting through every match, including literal replacement tokens', () => {
  const shape = {
    ...createObject('shape', point, 'author'),
    text: 'Q1 Brief q1',
    marks: [
      { kind: 'bold' as const, from: 3, to: 8 },
      { kind: 'link' as const, from: 3, to: 8, url: 'https://example.org/brief' },
    ],
  };
  const hits = findText([shape], 'q1');
  const [next] = replaceText([shape], hits, 'q1', '2027');
  expect(next.text).toBe('2027 Brief 2027');
  expect(next.marks).toEqual(shape.marks.map((m) => ({ ...m, from: 5, to: 10 })));
  expect(replaceText([shape], hits, 'q1', '')[0].marks).toEqual(
    shape.marks.map((m) => ({ ...m, from: 1, to: 6 })),
  );
  expect(shape.marks[0].from).toBe(3);
});

it('skips invalid destinations while updating matching labels and valid URLs', () => {
  const card = { ...createObject('link', point, 'author'), text: 'https://example.org/brief' };
  const shape = { ...createObject('shape', point, 'author'), text: 'example.org' };
  const items = [card, shape],
    hits = findText(items, 'example.org');
  let skipped = 0;
  const next = replaceText(items, hits, 'example.org', 'Design team', () => skipped++);
  expect(next[0]).toBe(card);
  expect(next[1].text).toBe('Design team');
  expect(skipped).toBe(1);
  expect(replaceText(items, hits, 'example.org', 'example.com')[0].text).toBe(
    'https://example.com/brief',
  );
});

it('grows only the bottom row of a scaled merged cell and preserves the original scale', () => {
  const merged = {
    ...grid,
    height: 200,
    table: { ...grid.table, merges: [{ row: 0, col: 0, rows: 2, cols: 2 }] },
  };
  const [next] = replaceText(
    [merged],
    findText([merged], 'A+B'),
    'A+B',
    'Description',
    undefined,
    (value, width) => {
      expect(value).toBe('Description');
      expect(width).toBe(400);
      return 256;
    },
  );
  expect(next.table?.heights).toEqual([30, 98]);
  expect(next.height).toBe(256);
  expect(merged.table.heights).toEqual([30, 70]);
});

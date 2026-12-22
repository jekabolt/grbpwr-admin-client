import assert from 'node:assert/strict';
import { build } from 'esbuild';

// FigJam's table rules (model/table.ts and objects/table/defaults.ts) without a browser.
const result = await build({
  stdin: {
    contents:
      "export * from './src/components/managers/whiteboards/model/table';" +
      "export { tableFor } from './src/components/managers/whiteboards/objects/table/defaults';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const m = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`
);

// Creation: a click is 2×2 of 192×64; a drag rounds the cell count up, never below 2×2.
const click = m.tableFor(0, 0);
assert.deepEqual([click.width, click.height], [384, 128]);
assert.deepEqual(m.tableFor(230, 90).table.cells.length, 2);
const drag = m.tableFor(420, 140);
assert.deepEqual([drag.table.widths.length, drag.table.heights.length], [3, 3]);
assert.deepEqual([drag.width, drag.height], [576, 192]);

const t = {
  cells: [
    ['a', 'b', 'c'],
    ['d', 'e', 'f'],
  ],
  widths: [100, 200, 300],
  heights: [40, 50],
};

// Insert and remove keep every array in step and copy the neighbour's size.
const wide = m.insertColumns(t, 1);
assert.deepEqual(wide.cells[0], ['a', '', 'b', 'c']);
assert.deepEqual(wide.widths, [100, 200, 200, 300]);
const tall = m.insertRows(t, 2);
assert.deepEqual(tall.cells[2], ['', '', '']);
assert.deepEqual(tall.heights, [40, 50, 50]);
assert.deepEqual(m.removeColumns(t, [0, 2]).cells, [['b'], ['e']]);
assert.equal(m.removeRows(t, [0, 1]), t, 'the last row stays');

// Moves.
assert.deepEqual(m.moveColumn(t, 0, 2).cells[0], ['b', 'c', 'a']);
assert.deepEqual(m.moveColumn(t, 0, 2).widths, [200, 300, 100]);
assert.deepEqual(m.moveRow(t, 1, 0).cells, [
  ['d', 'e', 'f'],
  ['a', 'b', 'c'],
]);

// Merge joins texts into the top-left cell; insert inside widens it; remove narrows it.
const merged = m.merge(t, { top: 0, left: 0, bottom: 0, right: 1 });
assert.equal(merged.cells[0][0], 'a\nb');
assert.equal(merged.cells[0][1], '');
assert.deepEqual(merged.merges, [{ row: 0, col: 0, rows: 1, cols: 2 }]);
assert.deepEqual(m.spanAt(merged, 0, 1), { row: 0, col: 0, rows: 1, cols: 2 });
assert.deepEqual(m.insertColumns(merged, 1).merges, [{ row: 0, col: 0, rows: 1, cols: 3 }]);
assert.equal(m.removeColumns(merged, [1]).merges, undefined, 'a 1×1 merge is no merge');
assert.deepEqual(m.cover(merged, { top: 0, left: 1, bottom: 1, right: 1 }), {
  top: 0,
  left: 0,
  bottom: 1,
  right: 1,
});
assert.equal(m.unmerge(merged, { top: 0, left: 1, bottom: 0, right: 1 }).merges, undefined);
// A row move keeps a merge that lies in that row and drops one it would tear.
assert.deepEqual(m.moveRow(merged, 0, 1).merges, [{ row: 1, col: 0, rows: 1, cols: 2 }]);
const column = m.merge(t, { top: 0, left: 2, bottom: 1, right: 2 });
assert.equal(m.moveRow(column, 0, 1).merges, undefined);

// Fills.
const painted = m.fillArea(t, { top: 1, left: 1, bottom: 1, right: 2 }, '#ffe299');
assert.deepEqual(painted.fills, [
  ['', '', ''],
  ['', '#ffe299', '#ffe299'],
]);
assert.equal(m.fillArea(painted, m.wholeTable(t), '').fills, undefined);

// Spreadsheet text in and out, growing the table on paste.
assert.deepEqual(m.parseDelimited('x\ty\n1\t"two\nlines"\n'), [
  ['x', 'y'],
  ['1', 'two\nlines'],
]);
assert.deepEqual(m.parseDelimited('a,"b,c",d'), [['a', 'b,c', 'd']]);
const grown = m.paste(t, 1, 2, [
  ['p', 'q'],
  ['r', 's'],
]);
assert.deepEqual([grown.widths.length, grown.heights.length], [4, 3]);
assert.deepEqual(grown.cells[2], ['', '', 'r', 's']);
assert.equal(m.toDelimited(merged, m.wholeTable(t), ','), '"a\nb",,c\nd,e,f');

console.log('whiteboard table ok');

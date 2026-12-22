import type { TableData } from './objects';

// FigJam's table operations as pure functions over TableData, so the editor stays a thin layer
// of pointer and key handling and the probe can check every rule without a browser.

export type Span = { row: number; col: number; rows: number; cols: number };
export type Area = { top: number; left: number; bottom: number; right: number };

export const MIN_COLUMN = 48;
export const MIN_ROW = 32;

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
export const tableSize = (t: TableData) => ({ width: sum(t.widths), height: sum(t.heights) });

const fillsOf = (t: TableData) => t.fills ?? t.cells.map((row) => row.map(() => ''));
const copy = (t: TableData): TableData => structuredClone(t);

/** The merge covering a cell, if any. */
export function spanAt(t: TableData, row: number, col: number): Span | undefined {
  return t.merges?.find(
    (s) => row >= s.row && row < s.row + s.rows && col >= s.col && col < s.col + s.cols,
  );
}

/** An area grown until no merge sticks out of it, like FigJam's selection of merged cells. */
export function cover(t: TableData, area: Area): Area {
  let a = { ...area };
  for (let changed = true; changed; ) {
    changed = false;
    for (const s of t.merges ?? []) {
      const inside =
        s.row <= a.bottom &&
        s.row + s.rows - 1 >= a.top &&
        s.col <= a.right &&
        s.col + s.cols - 1 >= a.left;
      if (!inside) continue;
      const next = {
        top: Math.min(a.top, s.row),
        left: Math.min(a.left, s.col),
        bottom: Math.max(a.bottom, s.row + s.rows - 1),
        right: Math.max(a.right, s.col + s.cols - 1),
      };
      if (JSON.stringify(next) !== JSON.stringify(a)) {
        a = next;
        changed = true;
      }
    }
  }
  return a;
}

function shiftMerges(
  merges: Span[] | undefined,
  axis: 'row' | 'col',
  at: number,
  by: number,
): Span[] | undefined {
  if (!merges) return merges;
  const size = axis === 'row' ? 'rows' : 'cols';
  const next = merges
    .map((s) => {
      const start = s[axis],
        end = s[axis] + s[size];
      if (by > 0) {
        if (at <= start) return { ...s, [axis]: start + by };
        if (at < end) return { ...s, [size]: s[size] + by };
        return s;
      }
      // Removal of [at, at - by): cut the span by the overlap.
      const cutEnd = at - by;
      const overlap = Math.max(0, Math.min(end, cutEnd) - Math.max(start, at));
      const newStart = start >= cutEnd ? start + by : Math.min(start, at);
      return { ...s, [axis]: newStart, [size]: s[size] - overlap };
    })
    .filter((s) => s.rows > 0 && s.cols > 0 && s.rows * s.cols > 1);
  return next.length ? next : undefined;
}

export function insertRows(t: TableData, at: number, count = 1): TableData {
  const next = copy(t);
  const height = t.heights[Math.min(at, t.heights.length - 1)] ?? 64;
  const cols = t.widths.length;
  next.cells.splice(at, 0, ...Array.from({ length: count }, () => Array<string>(cols).fill('')));
  next.heights.splice(at, 0, ...Array<number>(count).fill(height));
  if (t.fills)
    next.fills!.splice(at, 0, ...Array.from({ length: count }, () => Array<string>(cols).fill('')));
  next.merges = shiftMerges(t.merges, 'row', at, count);
  return next;
}

export function insertColumns(t: TableData, at: number, count = 1): TableData {
  const next = copy(t);
  const width = t.widths[Math.min(at, t.widths.length - 1)] ?? 192;
  next.cells.forEach((r) => r.splice(at, 0, ...Array<string>(count).fill('')));
  next.widths.splice(at, 0, ...Array<number>(count).fill(width));
  next.fills?.forEach((r) => r.splice(at, 0, ...Array<string>(count).fill('')));
  next.merges = shiftMerges(t.merges, 'col', at, count);
  return next;
}

/** Removes rows; a table keeps at least one. Indices may come in any order. */
export function removeRows(t: TableData, rows: number[]): TableData {
  const gone = [...new Set(rows)].sort((a, b) => b - a);
  if (gone.length >= t.heights.length) return t;
  let next = t;
  for (const r of gone) {
    const n = copy(next);
    n.cells.splice(r, 1);
    n.heights.splice(r, 1);
    n.fills?.splice(r, 1);
    n.merges = shiftMerges(next.merges, 'row', r, -1);
    next = n;
  }
  return next;
}

export function removeColumns(t: TableData, cols: number[]): TableData {
  const gone = [...new Set(cols)].sort((a, b) => b - a);
  if (gone.length >= t.widths.length) return t;
  let next = t;
  for (const c of gone) {
    const n = copy(next);
    n.cells.forEach((r) => r.splice(c, 1));
    n.widths.splice(c, 1);
    n.fills?.forEach((r) => r.splice(c, 1));
    n.merges = shiftMerges(next.merges, 'col', c, -1);
    next = n;
  }
  return next;
}

function moveIn<T>(list: T[], from: number, to: number) {
  const [x] = list.splice(from, 1);
  list.splice(to, 0, x);
}

/** Where index `i` ends up when the line at `from` moves to `to`. */
function moved(i: number, from: number, to: number) {
  if (i === from) return to;
  if (from < to && i > from && i <= to) return i - 1;
  if (from > to && i >= to && i < from) return i + 1;
  return i;
}

/**
 * Moves one row or column to index `to` (its index after the move). A merge the move would
 * tear apart is undone first: FigJam keeps a merge whole or not at all.
 */
function moveLine(t: TableData, axis: 'row' | 'col', from: number, to: number): TableData {
  const size = axis === 'row' ? 'rows' : 'cols';
  const count = axis === 'row' ? t.heights.length : t.widths.length;
  if (from === to || to < 0 || to >= count) return t;
  const next = copy(t);
  const lo = Math.min(from, to),
    hi = Math.max(from, to);
  const merges = (t.merges ?? [])
    .filter((s) => s[size] === 1 || s[axis] > hi || s[axis] + s[size] - 1 < lo)
    .map((s) => ({ ...s, [axis]: moved(s[axis], from, to) }));
  if (merges.length) next.merges = merges;
  else delete next.merges;
  if (axis === 'row') {
    moveIn(next.cells, from, to);
    moveIn(next.heights, from, to);
    if (next.fills) moveIn(next.fills, from, to);
  } else {
    next.cells.forEach((r) => moveIn(r, from, to));
    moveIn(next.widths, from, to);
    next.fills?.forEach((r) => moveIn(r, from, to));
  }
  return next;
}
export const moveRow = (t: TableData, from: number, to: number) => moveLine(t, 'row', from, to);
export const moveColumn = (t: TableData, from: number, to: number) => moveLine(t, 'col', from, to);

export function resizeColumn(t: TableData, col: number, width: number): TableData {
  const next = copy(t);
  next.widths[col] = Math.max(MIN_COLUMN, width);
  return next;
}

export function resizeRow(t: TableData, row: number, height: number): TableData {
  const next = copy(t);
  next.heights[row] = Math.max(MIN_ROW, height);
  return next;
}

/** Merges an area into its top-left cell; the texts join line by line, like FigJam. */
export function merge(t: TableData, area: Area): TableData {
  const a = cover(t, area);
  if (a.top === a.bottom && a.left === a.right) return t;
  const next = copy(t);
  const texts: string[] = [];
  for (let r = a.top; r <= a.bottom; r++)
    for (let c = a.left; c <= a.right; c++) {
      if (next.cells[r][c]) texts.push(next.cells[r][c]);
      next.cells[r][c] = '';
    }
  next.cells[a.top][a.left] = texts.join('\n');
  next.merges = [
    ...(t.merges ?? []).filter(
      (s) =>
        s.row > a.bottom ||
        s.row + s.rows - 1 < a.top ||
        s.col > a.right ||
        s.col + s.cols - 1 < a.left,
    ),
    { row: a.top, col: a.left, rows: a.bottom - a.top + 1, cols: a.right - a.left + 1 },
  ];
  return next;
}

/** Splits every merge that touches the area. */
export function unmerge(t: TableData, area: Area): TableData {
  const left = (t.merges ?? []).filter(
    (s) =>
      s.row > area.bottom ||
      s.row + s.rows - 1 < area.top ||
      s.col > area.right ||
      s.col + s.cols - 1 < area.left,
  );
  if (left.length === (t.merges ?? []).length) return t;
  const next = copy(t);
  if (left.length) next.merges = left;
  else delete next.merges;
  return next;
}

export function fillArea(t: TableData, area: Area, color: string): TableData {
  const next = copy(t);
  next.fills = fillsOf(t).map((row, r) =>
    row.map((f, c) =>
      r >= area.top && r <= area.bottom && c >= area.left && c <= area.right ? color : f,
    ),
  );
  if (next.fills.every((row) => row.every((f) => !f))) delete next.fills;
  return next;
}

export function clearArea(t: TableData, area: Area): TableData {
  const next = copy(t);
  next.cells = t.cells.map((row, r) =>
    row.map((v, c) =>
      r >= area.top && r <= area.bottom && c >= area.left && c <= area.right ? '' : v,
    ),
  );
  return next;
}

/** Writes a block of text cells at (row, col), growing the table to fit, like a spreadsheet paste. */
export function paste(t: TableData, row: number, col: number, block: string[][]): TableData {
  const rows = block.length,
    cols = Math.max(0, ...block.map((r) => r.length));
  let next = t;
  const moreRows = row + rows - next.heights.length;
  if (moreRows > 0) next = insertRows(next, next.heights.length, moreRows);
  const moreCols = col + cols - next.widths.length;
  if (moreCols > 0) next = insertColumns(next, next.widths.length, moreCols);
  next = copy(next);
  block.forEach((r, y) => r.forEach((v, x) => (next.cells[row + y][col + x] = v)));
  return next;
}

/** Spreadsheet text (tab- or comma-separated, quotes allowed) as rows of cells. */
export function parseDelimited(text: string): string[][] {
  const body = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const sep = body.includes('\t') ? '\t' : ',';
  const rows: string[][] = [[]];
  let cell = '',
    quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) {
      rows[rows.length - 1].push(cell);
      cell = '';
    } else if (ch === '\n') {
      rows[rows.length - 1].push(cell);
      rows.push([]);
      cell = '';
    } else cell += ch;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

/** An area of the table as delimited text; cells with the separator, quotes or lines are quoted. */
export function toDelimited(t: TableData, area: Area, sep: '\t' | ',' = '\t'): string {
  const quote = (v: string) => (/[\t,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return t.cells
    .slice(area.top, area.bottom + 1)
    .map((row) =>
      row
        .slice(area.left, area.right + 1)
        .map(quote)
        .join(sep),
    )
    .join('\n');
}

export const wholeTable = (t: TableData): Area => ({
  top: 0,
  left: 0,
  bottom: t.heights.length - 1,
  right: t.widths.length - 1,
});

/** Whether any merge touches the area. */
export const hasMerge = (t: TableData, a: Area) =>
  !!t.merges?.some(
    (s) =>
      s.row <= a.bottom &&
      s.row + s.rows - 1 >= a.top &&
      s.col <= a.right &&
      s.col + s.cols - 1 >= a.left,
  );

/** FigJam's one Merge button: splits merges under the area, or merges the area if it has none. */
export const toggleMerge = (t: TableData, a: Area) =>
  hasMerge(t, a) ? unmerge(t, a) : merge(t, a);

/** The one fill every cell of the area shares ('' for none), or undefined when they differ. */
export function sharedFill(t: TableData, a: Area): string | undefined {
  const seen = new Set<string>();
  for (let r = a.top; r <= a.bottom; r++)
    for (let c = a.left; c <= a.right; c++) seen.add(t.fills?.[r]?.[c] ?? '');
  return seen.size === 1 ? [...seen][0] : undefined;
}

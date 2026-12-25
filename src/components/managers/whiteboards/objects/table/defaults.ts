import type { TableData } from '../../model/objects';
// FigJam's table, read on 22 Dec 2026 at 100%: 192×64 cells; a click makes 2×2 with its
// top-left corner at the pointer, a drag makes as many cells as the drag reaches, never < 2×2.
export const CELL = { width: 192, height: 64 };
export function emptyTable(rows = 2, columns = 2): TableData {
  return {
    cells: Array.from({ length: rows }, () => Array<string>(columns).fill('')),
    widths: Array(columns).fill(CELL.width),
    heights: Array(rows).fill(CELL.height),
  };
}
/** The table a drag of `width` × `height` board px draws. */
export function tableFor(width: number, height: number) {
  const columns = Math.max(2, Math.ceil(width / CELL.width - 1e-6));
  const rows = Math.max(2, Math.ceil(height / CELL.height - 1e-6));
  return {
    width: columns * CELL.width,
    height: rows * CELL.height,
    table: emptyTable(rows, columns),
  };
}
export const tableDefaults = () => tableFor(0, 0);

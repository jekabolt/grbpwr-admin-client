import type { TableData } from '../../model/objects';
export function emptyTable(rows = 3, columns = 3): TableData {
  return {
    cells: Array.from({ length: rows }, () => Array<string>(columns).fill('')),
    widths: Array(columns).fill(100),
    heights: Array(rows).fill(40),
  };
}
export const tableDefaults = () => ({ width: 300, height: 120, table: emptyTable() });

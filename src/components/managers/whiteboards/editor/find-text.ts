import { hiddenContents, type BoardObject } from '../model/objects';
import { adjustMarks } from '../model/text';
import { spanAt, tableSize } from '../model/table';
import { fitText } from './text-fit';

type Cell = [number, number];
export type TextHit = { item: BoardObject; text: string; cell?: Cell };

export function findText(items: BoardObject[], query: string) {
  const hits: TextHit[] = [];
  if (!query) return hits;
  const needle = query.toLowerCase();
  const hidden = hiddenContents(items);
  for (const item of items) {
    if (hidden.has(item.id)) continue;
    if (item.text.toLowerCase().includes(needle)) hits.push({ item, text: item.text });
    const table = item.table;
    if (!table) continue;
    table.cells.forEach((row, r) =>
      row.forEach((text, c) => {
        if (!text.toLowerCase().includes(needle)) return;
        const span = spanAt(table, r, c);
        if (!span || (span.row === r && span.col === c)) hits.push({ item, text, cell: [r, c] });
      }),
    );
  }
  return hits;
}

export function cellRect(item: BoardObject, [r, c]: Cell) {
  const table = item.table!;
  const size = tableSize(table);
  const sx = item.width / size.width,
    sy = item.height / size.height;
  const span = spanAt(table, r, c);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  return {
    x: item.x + sx * sum(table.widths.slice(0, c)),
    y: item.y + sy * sum(table.heights.slice(0, r)),
    width: sx * sum(table.widths.slice(c, c + (span?.cols ?? 1))),
    height: sy * sum(table.heights.slice(r, r + (span?.rows ?? 1))),
  };
}

export function replaceText(
  items: BoardObject[],
  hits: TextHit[],
  query: string,
  replacement: string,
) {
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const changed = new Map<string, BoardObject>();
  for (const { item, text, cell } of hits) {
    if (item.locked) continue;
    const value = text.replace(pattern, () => replacement);
    if (text === value) continue;
    const next = changed.get(item.id) ?? item;
    if (cell && item.table) {
      // Clone a matched table once, even when every cell matches.
      const table = next.table === item.table ? structuredClone(item.table) : next.table!;
      table.cells[cell[0]][cell[1]] = value;
      changed.set(item.id, { ...next, table });
    } else {
      changed.set(
        item.id,
        fitText({ ...next, text: value, marks: adjustMarks(text, value, item.marks) }),
      );
    }
  }
  if (!changed.size) return items;
  return items
    .map((o) => changed.get(o.id) ?? o)
    .filter((o) => o.kind !== 'text' || o.text || !changed.has(o.id));
}

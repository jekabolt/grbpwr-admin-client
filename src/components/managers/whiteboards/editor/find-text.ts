import { hiddenContents, normaliseLink, type BoardObject } from '../model/objects';
import type { TextMark } from '../model/text';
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

// Map boundaries through individual matches. Treating the first and last
// replacement as one edit would erase every mark between them.
function remapMarks(
  marks: TextMark[] | undefined,
  offsets: number[],
  before: number,
  after: number,
) {
  const shift = (pos: number) => {
    let lo = 0,
      hi = offsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid] + before <= pos) lo = mid + 1;
      else hi = mid;
    }
    const start = offsets[lo];
    return (start !== undefined && start < pos ? start : pos) + lo * (after - before);
  };
  return marks
    ?.map((mark) => ({ ...mark, from: shift(mark.from), to: shift(mark.to) }))
    .filter((mark) => mark.from < mark.to);
}

function measureCell(value: string, width: number) {
  if (typeof document === 'undefined') return 0;
  const probe = document.createElement('div');
  probe.className =
    'absolute invisible px-4 py-3 text-reading leading-snug break-words whitespace-pre-wrap';
  probe.style.width = width + 'px';
  probe.textContent = value;
  (document.querySelector('[data-whiteboard-editor]') ?? document.body).append(probe);
  const height = probe.scrollHeight;
  probe.remove();
  return height;
}

export function replaceText(
  items: BoardObject[],
  hits: TextHit[],
  query: string,
  replacement: string,
  onInvalidLink?: () => void,
  measure = measureCell,
) {
  if (!query) return items;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const changed = new Map<string, BoardObject>();
  for (const { item, text, cell } of hits) {
    if (item.locked) continue;
    const offsets: number[] = [];
    const value = text.replace(pattern, (_, offset: number) => {
      if (item.marks?.length) offsets.push(offset);
      return replacement;
    });
    if (text === value) continue;
    const next = changed.get(item.id) ?? item;
    if (cell && item.table) {
      // Clone a matched table once, even when every cell matches.
      const table = next.table === item.table ? structuredClone(item.table) : next.table!;
      table.cells[cell[0]][cell[1]] = value;
      const rect = cellRect(next, cell);
      const growth = Math.max(0, measure(value, rect.width) - rect.height);
      if (growth > 0) {
        const span = spanAt(table, ...cell);
        const bottom = cell[0] + (span?.rows ?? 1) - 1;
        table.heights[bottom] += (growth * tableSize(table).height) / next.height;
      }
      changed.set(item.id, { ...next, table, height: next.height + growth });
    } else if (item.kind === 'link' && !normaliseLink(value)) {
      onInvalidLink?.();
    } else {
      changed.set(
        item.id,
        fitText({
          ...next,
          text: value,
          marks: remapMarks(item.marks, offsets, query.length, replacement.length),
        }),
      );
    }
  }
  if (!changed.size) return items;
  return items
    .map((o) => changed.get(o.id) ?? o)
    .filter((o) => o.kind !== 'text' || o.text || !changed.has(o.id));
}

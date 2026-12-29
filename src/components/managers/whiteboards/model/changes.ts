import type { BoardObject } from './objects';

// The document model is immutable. Most edits preserve order and only
// replace one object. Keep an order vector only for structural edits.
export type Changes = {
  put: BoardObject[];
  remove: string[];
  order?: { start: number; end: number; ids: string[] };
};

export function changes(from: BoardObject[], to: BoardObject[]): Changes {
  if (from.length === to.length && to.every((o, i) => o.id === from[i].id))
    return { put: to.filter((o, i) => o !== from[i]), remove: [] };
  const existing = new Map(from.map((o) => [o.id, o]));
  const put = to.filter((o) => {
    const changed = existing.get(o.id) !== o;
    existing.delete(o.id);
    return changed;
  });
  // Adding a stroke at the end or removing it again needs no copy of
  // thousands of untouched ids. Save only the middle that changed order.
  let start = 0,
    tail = 0;
  const limit = Math.min(from.length, to.length);
  while (start < limit && from[start].id === to[start].id) start++;
  while (tail < limit - start && from[from.length - 1 - tail].id === to[to.length - 1 - tail].id)
    tail++;
  return {
    put,
    remove: Array.from(existing.keys()),
    order: {
      start,
      end: from.length - tail,
      ids: to.slice(start, to.length - tail).map((o) => o.id),
    },
  };
}

export function applyChanges(items: BoardObject[], change: Changes): BoardObject[] {
  if (!change.order) {
    const changed = new Map(change.put.map((o) => [o.id, o]));
    return items.map((o) => changed.get(o.id) ?? o);
  }
  const byId = new Map(items.map((o) => [o.id, o]));
  for (const item of change.put) byId.set(item.id, item);
  const { start, end, ids } = change.order;
  return [
    ...items.slice(0, start).map((o) => o.id),
    ...ids,
    ...items.slice(end).map((o) => o.id),
  ].map((id) => {
    const item = byId.get(id);
    if (!item) throw new Error('Missing whiteboard object');
    return item;
  });
}

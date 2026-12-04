import { assignSections, bounds, type BoardObject } from './objects';

export const arrangements = [
  'Align left',
  'Align center',
  'Align right',
  'Align top',
  'Align middle',
  'Align bottom',
  'Distribute horizontally',
  'Distribute vertically',
] as const;
export type Arrangement = (typeof arrangements)[number];

// Treat a group or a section with its contents as a single unit of layout.
export function layoutUnits(selection: BoardObject[]) {
  const groups = new Map<string, BoardObject[]>();
  const movable = selection.filter((o) => !o.locked);
  const sections = new Set(movable.filter((o) => o.kind === 'section').map((o) => o.id));
  for (const o of movable) {
    if (o.sectionId && sections.has(o.sectionId)) continue;
    const key = o.groupId ?? o.id;
    const group = groups.get(key) ?? [];
    group.push(o);
    groups.set(key, group);
  }
  return Array.from(groups.values(), (members) => ({ members, frame: bounds(members)! }));
}

export function arrange(items: BoardObject[], ids: Set<string>, action: Arrangement, gap?: number) {
  const units = layoutUnits(items.filter((o) => ids.has(o.id)));
  const distribute = action.startsWith('Distribute');
  if (units.length < (distribute && gap === undefined ? 3 : 2)) return items;
  const vertical = ['Align top', 'Align middle', 'Align bottom', 'Distribute vertically'].includes(
    action,
  );
  const axis = vertical ? 'y' : 'x',
    size = vertical ? 'height' : 'width';
  const frame = bounds(units.map((u) => u.frame))!;
  let cursor = frame[axis],
    spacing = 0;
  if (distribute) {
    units.sort((a, b) => a.frame[axis] - b.frame[axis]);
    spacing =
      gap ?? (frame[size] - units.reduce((n, u) => n + u.frame[size], 0)) / (units.length - 1);
  }
  const offsets = new Map<string, number>();
  for (const unit of units) {
    let target = frame[axis];
    if (distribute) {
      target = cursor;
      cursor += unit.frame[size] + spacing;
    } else if (action === 'Align center' || action === 'Align middle')
      target += (frame[size] - unit.frame[size]) / 2;
    else if (action === 'Align right' || action === 'Align bottom')
      target += frame[size] - unit.frame[size];
    for (const o of unit.members) offsets.set(o.id, target - unit.frame[axis]);
  }
  const changed = new Set<string>();
  const moved = items.map((o) => {
    const delta = offsets.get(o.id) ?? (o.sectionId && offsets.get(o.sectionId));
    if (!delta) return o;
    changed.add(o.id);
    return { ...o, [axis]: o[axis] + delta };
  });
  return changed.size ? assignSections(moved, changed) : items;
}

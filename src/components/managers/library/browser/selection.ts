export type SelectionPoint = { x: number; y: number };

export type SelectionRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type SelectionTarget = { key: string; rect: SelectionRect };

/** A new set with `key` flipped, leaving the caller's set untouched. */
export function toggleSelection(selected: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(selected);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** The inclusive display-order range from the anchor to the target. */
export function rangeSelection(
  order: readonly string[],
  anchor: string | null,
  target: string,
  selected: ReadonlySet<string> = new Set(),
  additive = false,
): Set<string> {
  const targetIndex = order.indexOf(target);
  if (targetIndex < 0) return new Set(selected);
  const anchorIndex = anchor === null ? -1 : order.indexOf(anchor);
  const from = anchorIndex < 0 ? targetIndex : Math.min(anchorIndex, targetIndex);
  const to = anchorIndex < 0 ? targetIndex : Math.max(anchorIndex, targetIndex);
  const next = additive ? new Set(selected) : new Set<string>();
  for (let index = from; index <= to; index += 1) next.add(order[index]);
  return next;
}

/** A normalized rectangle between two points. */
export function selectionRect(a: SelectionPoint, b: SelectionPoint): SelectionRect {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}

/** Touching an edge counts, matching Finder-style marquee selection. */
export function rectsIntersect(a: SelectionRect, b: SelectionRect): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

/** Keys whose boxes touch the marquee, optionally added to an existing selection. */
export function marqueeSelection(
  targets: readonly SelectionTarget[],
  marquee: SelectionRect,
  selected: ReadonlySet<string> = new Set(),
): Set<string> {
  const next = new Set(selected);
  for (const target of targets) {
    if (rectsIntersect(marquee, target.rect)) next.add(target.key);
  }
  return next;
}

export const LONG_PRESS_MS = 400;
export const LONG_PRESS_MOVE_PX = 8;

export type LongPressState =
  | { phase: 'idle' }
  | { phase: 'pending' | 'active'; pointerId: number; origin: SelectionPoint };

export type LongPressEvent =
  | { type: 'start'; pointerId: number; point: SelectionPoint }
  | { type: 'move'; pointerId: number; point: SelectionPoint }
  | { type: 'fire'; pointerId: number }
  | { type: 'end'; pointerId: number }
  | { type: 'cancel'; pointerId: number };

/** Pure state transition; the component owns the timer and pointer capture. */
export function longPressTransition(
  state: LongPressState,
  event: LongPressEvent,
  moveLimit = LONG_PRESS_MOVE_PX,
): LongPressState {
  if (event.type === 'start') {
    return { phase: 'pending', pointerId: event.pointerId, origin: event.point };
  }
  if (state.phase === 'idle' || state.pointerId !== event.pointerId) return state;
  if (event.type === 'cancel' || event.type === 'end') return { phase: 'idle' };
  if (event.type === 'fire') {
    return state.phase === 'pending' ? { ...state, phase: 'active' } : state;
  }
  if (state.phase === 'active') return state;
  const distance = Math.hypot(event.point.x - state.origin.x, event.point.y - state.origin.y);
  return distance > moveLimit ? { phase: 'idle' } : state;
}

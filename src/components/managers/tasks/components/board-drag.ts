import {
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import type { TaskStatus } from '../api/types';

/** Where a held card lands: a column, and the card it goes above (null = the column's end). */
export type DropSlot = { status: TaskStatus; before: number | null };

/** The first card whose middle is below the pointer takes the slot above it. */
export function slotBefore(
  rows: readonly { id: number; top: number; height: number }[],
  y: number,
): number | null {
  return rows.find((row) => y < row.top + row.height / 2)?.id ?? null;
}

/** Past every card: the server clamps a position to its column's end. */
export const COLUMN_END = 2_147_483_647;

type PlacedCard = { id: number; position: number; archivedAt?: string };

/**
 * MoveTask's position for a drop: the INDEX in the server's column (active cards, gap-free 0..n-1,
 * without the held card). The column we hold may be a subset — a project filter is applied
 * server-side, so cards the board never loaded still occupy slots — so the index is not counted
 * here: it is read off the card the slot sits above, whose own position IS its index. Only when
 * the held card sits above that card in the same column does it shift one up. Archived cards
 * carry a frozen position outside the sequence and are skipped.
 */
export function dropPosition(
  column: readonly PlacedCard[],
  activeId: number,
  before: number | null,
): number {
  const self = column.find((t) => t.id === activeId && !t.archivedAt);
  const rest = column.filter((t) => t.id !== activeId);
  const at = before == null ? -1 : rest.findIndex((t) => t.id === before);
  const lift = (p: number) => (self && self.position < p ? p - 1 : p);

  const below = at < 0 ? undefined : rest.slice(at).find((t) => !t.archivedAt);
  if (below) return lift(below.position);
  const above = (at < 0 ? rest : rest.slice(0, at)).filter((t) => !t.archivedAt).at(-1);
  if (above) return lift(above.position + 1);
  return self ? self.position : 0;
}

/**
 * The lane under the cursor; off every lane, the nearest one. A lane hidden on a narrow screen has
 * no box and never wins.
 */
export const cursorThenNearest: CollisionDetection = (args) => {
  const droppableContainers = args.droppableContainers.filter(
    (container) => (args.droppableRects.get(container.id)?.width ?? 0) > 0,
  );
  const within = pointerWithin({ ...args, droppableContainers });
  return within.length > 0 ? within : closestCenter({ ...args, droppableContainers });
};

const KEY_STEP: Record<string, readonly [number, number]> = {
  ArrowDown: [0, 72],
  ArrowUp: [0, -72],
  ArrowRight: [296, 0],
  ArrowLeft: [-296, 0],
};

/** Arrows: a card's height down the lane, one lane across. */
export const keyboardStep: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
  const step = KEY_STEP[event.code];
  if (!step) return undefined;
  event.preventDefault();
  return { x: currentCoordinates.x + step[0], y: currentCoordinates.y + step[1] };
};

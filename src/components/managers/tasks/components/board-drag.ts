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
 * Only visible lanes are eligible. Inside the board the nearest lane also covers its header and gaps.
 */
export const cursorThenNearest: CollisionDetection = (args) => {
  const droppableContainers = args.droppableContainers.filter(
    (container) => (args.droppableRects.get(container.id)?.width ?? 0) > 0,
  );
  const point = args.pointerCoordinates;
  if (!point) return closestCenter({ ...args, droppableContainers });

  // Off the scrollport, even a lane scrolled out of sight can win closestCenter.
  const board = droppableContainers[0]?.node.current
    ?.closest('.task-board')
    ?.getBoundingClientRect();
  if (
    !board ||
    point.x < board.left ||
    point.x > board.right ||
    point.y < board.top ||
    point.y > board.bottom
  )
    return [];

  const within = pointerWithin({ ...args, droppableContainers });
  if (within.length) return within;
  // Over a header or gutter, use the finger's x rather than the centre of a wide card.
  return closestCenter({
    ...args,
    droppableContainers,
    collisionRect: {
      left: point.x,
      top: point.y,
      right: point.x,
      bottom: point.y,
      width: 0,
      height: 0,
    },
  });
};

// The gap and cards are in visual order. Aim just inside the far half of the
// neighbour so a single keypress crosses its midpoint even with a tall cover.
export const keyboardStep: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
  const horizontal = event.code === 'ArrowLeft' || event.code === 'ArrowRight';
  if (!horizontal && event.code !== 'ArrowUp' && event.code !== 'ArrowDown') return;
  event.preventDefault();
  const { over, collisionRect, droppableContainers, droppableRects } = context;
  if (!over || !collisionRect) return;
  const direction = event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : 1;
  if (horizontal) {
    const lanes = Array.from(droppableRects.values())
      .filter((rect) => rect.width > 0)
      .sort((a, b) => a.left - b.left);
    const current = droppableRects.get(over.id);
    if (!current) return;
    const index = lanes.indexOf(current);
    const target = lanes[index + direction];
    if (index < 0 || !target) return;
    return { x: target.left + (target.width - collisionRect.width) / 2, y: currentCoordinates.y };
  }
  const lane = droppableContainers.get(over.id)?.node.current;
  if (!lane) return;
  const entries = Array.from(
    lane.querySelectorAll(':scope > [data-task-card], :scope > [data-drop-slot]'),
  );
  const gap = entries.findIndex((entry) => entry.hasAttribute('data-drop-slot'));
  const next = entries[gap + direction];
  if (gap < 0 || !next) return;
  const box = next.getBoundingClientRect();
  const y = box.top + box.height * (direction > 0 ? 0.75 : 0.25);
  return { x: currentCoordinates.x, y: y - collisionRect.height / 2 };
};

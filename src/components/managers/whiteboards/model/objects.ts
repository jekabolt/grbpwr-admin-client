import type { Point, Rect } from './camera';

export const shapes = [
  'Rectangle',
  'Rounded rectangle',
  'Ellipse',
  'Diamond',
  'Triangle',
  'Hexagon',
  'Pentagon',
  'Octagon',
  'Parallelogram',
  'Trapezoid',
  'Star',
  'Arrow',
  'Cylinder',
  'Document',
] as const;
export type Shape = (typeof shapes)[number];
export const colors = { Yellow: '#fff2a8', Pink: '#ffd7df', Blue: '#cde6ff', Green: '#d3ecc4' };
export type ObjectKind = 'sticky' | 'shape' | 'text';
export type BoardObject = Rect & {
  id: string;
  kind: ObjectKind;
  text: string;
  author: string;
  color: keyof typeof colors;
  shape: Shape;
  locked: boolean;
};

export function createObject(kind: ObjectKind, point: Point, author: string): BoardObject {
  return {
    ...point,
    id: crypto.randomUUID(),
    kind,
    text: '',
    width: kind === 'shape' ? 180 : 240,
    height: kind === 'sticky' ? 240 : kind === 'shape' ? 120 : 48,
    author,
    shape: 'Rectangle',
    color: 'Yellow',
    locked: false,
  };
}

export function intersects(a: Rect, b: Rect) {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

export function bounds(items: Rect[]): Rect | null {
  if (!items.length) return null;
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const item of items) {
    x = Math.min(x, item.x);
    y = Math.min(y, item.y);
    right = Math.max(right, item.x + item.width);
    bottom = Math.max(bottom, item.y + item.height);
  }
  return { x, y, width: right - x, height: bottom - y };
}

export function reorder(items: BoardObject[], ids: Set<string>, forward: boolean, toEnd: boolean) {
  const selected = (o: BoardObject) => ids.has(o.id) && !o.locked;
  const order = forward ? items.slice() : items.slice().reverse();
  if (toEnd) order.sort((a, b) => Number(selected(a)) - Number(selected(b)));
  else
    for (let i = order.length - 2; i >= 0; i--) {
      if (selected(order[i]) && !selected(order[i + 1]))
        [order[i], order[i + 1]] = [order[i + 1], order[i]];
    }
  if (!forward) order.reverse();
  return order.every((item, index) => item === items[index]) ? items : order;
}

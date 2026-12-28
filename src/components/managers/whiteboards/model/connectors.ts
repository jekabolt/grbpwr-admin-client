import type { Point, Rect } from './camera';
import {
  centre,
  hiddenContents,
  isConnector,
  outline,
  turnPoint,
  type BoardObject,
} from './objects';

export type Anchor = Point & { id: string; magnet?: 'auto' | 'side' | 'pin' };
export const caps = ['None', 'Arrow', 'Triangle', 'Circle', 'Diamond'] as const;
export type Cap = (typeof caps)[number];
export const endCap = (o: BoardObject) => o.endCap ?? (o.drawing === 'plain' ? 'None' : 'Arrow');
const zero = { x: 0, y: 0 };
const add = (a: Point, b: Point, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const sub = (a: Point, b: Point) => add(a, b, -1);
const len = (p: Point) => Math.hypot(p.x, p.y);
const dist = (a: Point, b: Point) => len(sub(a, b));
const mid = (a: Point, b: Point) => add(a, sub(b, a), 0.5);
const axis = ({ x, y }: Point) =>
  Math.abs(x) >= Math.abs(y) ? { x: Math.sign(x) || 1, y: 0 } : { x: 0, y: Math.sign(y) };
const ellipse = (o: BoardObject) =>
  o.kind === 'shape'
    ? ['Ellipse', 'Or', 'Summing junction'].includes(o.shape)
    : o.kind === 'image' && o.imageShape === 'circle';
// Coordinates in the host's own unrotated frame, with the centre at (0,0).
function radius(o: BoardObject, { x, y }: Point) {
  if (ellipse(o)) return Math.hypot(x, y);
  if (o.kind === 'shape') {
    switch (o.shape) {
      case 'Diamond':
        return Math.abs(x) + Math.abs(y);
      case 'Triangle':
        return Math.max(y, 2 * Math.abs(x) - y);
      case 'Downward triangle':
        return Math.max(-y, 2 * Math.abs(x) + y);
      case 'Octagon':
        return Math.max(Math.abs(x), Math.abs(y), (Math.abs(x) + Math.abs(y)) / 1.4);
      case 'Trapezoid':
        return Math.max(Math.abs(y), (Math.abs(x) - 0.2 * y) / 0.8);
      case 'Parallelogram':
        return Math.max(Math.abs(y), Math.abs(x + y * 0.25) / 0.75);
      case 'Left parallelogram':
        return Math.max(Math.abs(y), Math.abs(x - y * 0.25) / 0.75);
      case 'Hexagon':
        return Math.max(Math.abs(y), Math.abs(x) + Math.abs(y) * 0.5);
    }
  }
  return Math.max(Math.abs(x), Math.abs(y));
}
function relative(o: BoardObject, p: Point) {
  const c = centre(o),
    v = sub(turnPoint(p, c, -(o.rotation ?? 0)), c);
  return { x: (v.x * 2) / o.width, y: (v.y * 2) / o.height };
}
function boundary(o: BoardObject, v: Point) {
  const scale = radius(o, v);
  return scale ? add({ x: 0.5, y: 0.5 }, v, 0.5 / scale) : { x: 1, y: 0.5 };
}
export function absolute(o: BoardObject, v: Point) {
  return turnPoint({ x: o.x + o.width * v.x, y: o.y + o.height * v.y }, centre(o), o.rotation ?? 0);
}
export const ports = (o: BoardObject) =>
  [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ].map((v) => boundary(o, v));
export function snapAt(
  items: BoardObject[],
  p: Point,
  reach: number,
  pin = false,
  exclude?: string,
): Anchor | undefined {
  const hidden = hiddenContents(items);
  let nearest: Anchor | undefined;
  let best = reach;
  for (let i = items.length - 1; i >= 0; i--) {
    const o = items[i];
    if (
      o.id === exclude ||
      o.kind === 'drawing' ||
      o.kind === 'section' ||
      o.locked ||
      hidden.has(o.id) ||
      o.width <= 0 ||
      o.height <= 0
    )
      continue;
    const v = relative(o, p);
    if (Math.abs(v.x) > 1 + (2 * reach) / o.width || Math.abs(v.y) > 1 + (2 * reach) / o.height)
      continue;
    const inside = radius(o, v) <= 1;
    if (pin && inside) return { id: o.id, magnet: 'pin', ...add({ x: 0.5, y: 0.5 }, v, 0.5) };
    let closest: Point | undefined,
      distance = Infinity;
    for (const port of ports(o)) {
      const d = dist(absolute(o, port), p);
      if (d < distance) {
        distance = d;
        closest = port;
      }
    }
    // Leave room for automatic attachment even when zoomed far out.
    if (inside && distance > Math.min(reach, 0.3 * Math.min(o.width, o.height)))
      return { id: o.id, magnet: 'auto', x: 0.5, y: 0.5 };
    if (closest && (inside || distance <= best)) {
      const side: Anchor = { id: o.id, magnet: 'side', ...closest };
      if (inside) return side;
      nearest = side;
      best = distance;
    }
  }
  return nearest;
}

type End = { p: Point; normal: Point };
function attach(
  host: BoardObject | undefined,
  anchor: Anchor | undefined,
  free: Point,
  toward: Point,
  straight: boolean,
): End {
  if (!host || !anchor) return { p: free, normal: zero };
  const v = relative(host, toward);
  const local = anchor.magnet === 'auto' ? boundary(host, straight ? v : axis(v)) : anchor;
  const edge = absolute(host, local);
  const direction = sub(edge, centre(host));
  const unit = add(zero, direction, 1 / (len(direction) || 1));
  const normal = anchor.magnet === 'pin' ? zero : axis(direction);
  // Old anchors are exact relative positions. Leave them untouched.
  const p =
    anchor.magnet === 'auto' || anchor.magnet === 'side'
      ? add(edge, straight ? unit : normal, 5)
      : edge;
  return { p, normal };
}

function crosses(a: Point, b: Point, box: Rect) {
  return (
    Math.max(a.x, b.x) > box.x &&
    Math.min(a.x, b.x) < box.x + box.width &&
    Math.max(a.y, b.y) > box.y &&
    Math.min(a.y, b.y) < box.y + box.height
  );
}
function simplify(path: Point[]) {
  const result: Point[] = [];
  for (const p of path) {
    const b = result.at(-1),
      a = result.at(-2);
    if (b && dist(b, p) < 0.001) continue;
    if (a && b && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) result.pop();
    result.push(p);
  }
  return result.length < 2 ? [path[0], path[path.length - 1]] : result;
}

// Score a bounded number of orthogonal routes, including lanes around intervening shapes.
function elbow(start: End, end: End, boxes: Rect[], bend?: Point) {
  const a = start.p,
    b = end.p;
  const pad = Math.min(20, dist(a, b) / 3);
  const s = add(a, start.normal, pad),
    t = add(b, end.normal, pad);
  const viaX = (x: number) => [a, s, { x, y: s.y }, { x, y: t.y }, t, b];
  const viaY = (y: number) => [a, s, { x: s.x, y }, { x: t.x, y }, t, b];
  if (bend) {
    const c = add(mid(a, b), bend);
    return simplify(bend.x !== 0 ? viaX(c.x) : viaY(c.y));
  }
  const c = mid(s, t);
  const paths = [
    viaX(c.x),
    viaY(c.y),
    [a, s, { x: s.x, y: t.y }, t, b],
    [a, s, { x: t.x, y: s.y }, t, b],
  ];
  let left = Math.min(s.x, t.x),
    right = Math.max(s.x, t.x),
    top = Math.min(s.y, t.y),
    bottom = Math.max(s.y, t.y);
  for (const r of boxes) {
    if (!crosses(s, t, r)) continue;
    left = Math.min(left, r.x);
    right = Math.max(right, r.x + r.width);
    top = Math.min(top, r.y);
    bottom = Math.max(bottom, r.y + r.height);
  }
  paths.push(viaX(left - 20), viaX(right + 20), viaY(top - 20), viaY(bottom + 20));
  let best = Infinity,
    chosen: Point[] = [];
  for (const path of paths) {
    const route = simplify(path);
    let cost = route.length * 8;
    for (let i = 1; i < route.length; i++) {
      const p = route[i - 1],
        q = route[i];
      cost += dist(p, q);
      for (const r of boxes) if (crosses(p, q, r)) cost += 10000;
    }
    // The stubs must not be folded back through a pinned side.
    for (const [delta, n] of [
      [sub(route[1], a), start.normal],
      [sub(route[route.length - 2], b), end.normal],
    ]) {
      if (len(n) && delta.x * n.x + delta.y * n.y <= 0) cost += 20000;
    }
    if (cost < best) {
      best = cost;
      chosen = route;
    }
  }
  return chosen;
}

export function worldPoints(o: BoardObject) {
  const points = (o.points ?? []).map((p) => ({ x: o.x + p.x * o.width, y: o.y + p.y * o.height }));
  // Earlier boards stored only the ends of a horizontal cubic.
  if (o.drawing === 'curve' && points.length === 2) {
    const [a, b] = points;
    const x = (a.x + b.x) / 2;
    return [a, { x, y: a.y }, { x, y: b.y }, b];
  }
  return points;
}
function withPoints(item: BoardObject, points: Point[]) {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - x),
    height = Math.max(1, Math.max(...ys) - y);
  return {
    ...item,
    x,
    y,
    width,
    height,
    points: points.map((p) => ({ x: (p.x - x) / width, y: (p.y - y) / height })),
  };
}
const obstacle = (o: BoardObject) =>
  ['shape', 'sticky', 'image', 'table', 'mindmap', 'code'].includes(o.kind);

function nearRoute(r: Rect, a: Point, b: Point) {
  return (
    r.x < Math.max(a.x, b.x) + 64 &&
    r.y < Math.max(a.y, b.y) + 64 &&
    r.x + r.width > Math.min(a.x, b.x) - 64 &&
    r.y + r.height > Math.min(a.y, b.y) - 64
  );
}

function scene(items: BoardObject[]) {
  const hidden = hiddenContents(items);
  return {
    byId: new Map(items.map((o) => [o.id, o])),
    boxes: items.filter((o) => !hidden.has(o.id) && obstacle(o)).map(outline),
  };
}

export function route(
  item: BoardObject,
  items: BoardObject[],
  from: Point,
  to: Point,
  context = scene(items),
): BoardObject {
  const { byId, boxes } = context;
  const hostA = item.startAnchor && byId.get(item.startAnchor.id);
  const hostB = item.endAnchor && byId.get(item.endAnchor.id);
  const target = (o: BoardObject | undefined, anchor: Anchor | undefined, p: Point) =>
    o && anchor ? absolute(o, anchor) : p;
  const straight = item.drawing !== 'elbow' && item.drawing !== 'curve';
  const start = attach(hostA, item.startAnchor, from, target(hostB, item.endAnchor, to), straight);
  const end = attach(hostB, item.endAnchor, to, target(hostA, item.startAnchor, from), straight);
  const a = start.p,
    b = end.p;
  let points = [a, b];
  if (item.drawing === 'elbow') {
    const nearby = boxes.filter((r) => nearRoute(r, a, b));
    points = elbow(start, end, nearby, item.bend);
  }
  if (item.drawing === 'curve') {
    const d = Math.min(240, Math.max(28, dist(a, b) * 0.45));
    const control = (end: End, other: Point) =>
      add(
        add(end.p, len(end.normal) ? end.normal : axis(sub(other, end.p)), d),
        item.bend ?? zero,
        4 / 3,
      );
    points = [a, control(start, b), control(end, a), b];
  }
  return withPoints(
    {
      ...item,
      startAnchor: hostA ? item.startAnchor : undefined,
      endAnchor: hostB ? item.endAnchor : undefined,
    },
    points,
  );
}
// For a move, both snapshots have the same object order. Rebuild the whole
// scene on structural changes, since they can hide or detach multiple hosts.
function routingChanges(items: BoardObject[], previous: BoardObject[]) {
  if (items.length !== previous.length) return;
  const changed = new Set<string>();
  const obstacles: Rect[] = [];
  for (let i = 0; i < items.length; i++) {
    const next = items[i],
      old = previous[i];
    if (next === old) continue;
    if (
      next.id !== old.id ||
      next.kind !== old.kind ||
      next.sectionId !== old.sectionId ||
      next.contentsHidden !== old.contentsHidden
    )
      return;
    changed.add(next.id);
    // An obstacle may enter a route or leave a previously blocked route.
    if (obstacle(next)) obstacles.push(outline(old), outline(next));
  }
  return { changed, obstacles };
}

export function resolveConnections(items: BoardObject[], previous?: BoardObject[]) {
  const delta = previous && routingChanges(items, previous);
  let context: ReturnType<typeof scene> | undefined;
  let nodes: Set<string> | undefined;
  return items.map((o) => {
    // Deletion, cut and paste-to-replace can all remove a mind-map parent.
    if (o.parentNode) {
      nodes ??= new Set(items.filter((item) => item.kind === 'mindmap').map((item) => item.id));
      if (!nodes.has(o.parentNode)) return { ...o, parentNode: undefined };
    }
    if (!isConnector(o.drawing) || !o.points || o.points.length < 2) return o;
    if (
      delta &&
      !delta.changed.has(o.id) &&
      !(o.startAnchor && delta.changed.has(o.startAnchor.id)) &&
      !(o.endAnchor && delta.changed.has(o.endAnchor.id))
    ) {
      if (o.drawing !== 'elbow' || !delta.obstacles.length) return o;
      const ends = worldPoints(o);
      if (!delta.obstacles.some((r) => nearRoute(r, ends[0], ends[ends.length - 1]))) return o;
    }
    const points = worldPoints(o);
    const next = route(o, items, points[0], points[points.length - 1], (context ??= scene(items)));
    // Keep memoized views for paths unaffected by this gesture.
    return next.x === o.x &&
      next.y === o.y &&
      next.width === o.width &&
      next.height === o.height &&
      o.startAnchor === next.startAnchor &&
      o.endAnchor === next.endAnchor &&
      next.points?.length === o.points.length &&
      next.points.every((p, i) => p.x === o.points?.[i].x && p.y === o.points?.[i].y)
      ? o
      : next;
  });
}

// Sample the cubic in board coordinates for positioning and dragging its label.
export function along(item: BoardObject, fraction = item.labelPosition ?? 0.5, nearest?: Point) {
  let points = worldPoints(item);
  if (points.length < 2) return { point: centre(item), fraction };
  if (item.drawing === 'curve' && points.length === 4) {
    const [a, b, c, d] = points;
    points = Array.from({ length: 33 }, (_, i) => {
      const t = i / 32,
        s = 1 - t;
      return add(
        add(add(add(zero, a, s * s * s), b, 3 * t * s * s), c, 3 * t * t * s),
        d,
        t * t * t,
      );
    });
  }
  const lengths = points.slice(1).map((p, i) => dist(p, points[i]));
  const total = lengths.reduce((sum, n) => sum + n, 0) || 1;
  let before = 0,
    best = Infinity,
    result = { point: points[0], fraction };
  for (let i = 0; i < lengths.length; i++) {
    const length = lengths[i] || 0.0001,
      a = points[i],
      v = sub(points[i + 1], a);
    const w = nearest && sub(nearest, a);
    const t = w
      ? (w.x * v.x + w.y * v.y) / (length * length)
      : (fraction * total - before) / length;
    const u = Math.min(1, Math.max(0, t)),
      q = add(a, v, u);
    const cost = nearest ? dist(q, nearest) : Math.abs(t - u);
    if (cost < best) {
      best = cost;
      result = { point: q, fraction: (before + u * length) / total };
    }
    before += length;
  }
  return result;
}
export function bendHandle(item: BoardObject) {
  const pts = worldPoints(item);
  if (pts.length < 2) return;
  if (item.drawing === 'curve' && pts.length === 4) {
    return {
      point: add(mid(pts[0], pts[3]), sub(mid(pts[1], pts[2]), mid(pts[0], pts[3])), 0.75),
      axis: 'both',
    };
  }
  if (item.drawing !== 'elbow') return;
  const i = Math.floor((pts.length - 1) / 2);
  const a = pts[i],
    b = pts[i + 1];
  return { point: mid(a, b), axis: a.x === b.x ? 'x' : 'y' };
}
export function dragBend(item: BoardObject, p: Point, from?: Point) {
  const h = bendHandle(item);
  if (!h) return;
  if (from) p = add(h.point, sub(p, from));
  if (h.axis === 'both') return add(item.bend ?? zero, sub(p, h.point));
  const points = worldPoints(item);
  const offset = sub(p, mid(points[0], points[points.length - 1]));
  return h.axis === 'x' ? { x: offset.x || 0.001, y: 0 } : { x: 0, y: offset.y };
}

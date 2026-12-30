import { z } from 'zod';
import { dist, lerp, pathOf, project, pointAt } from 'lib/grade-map/geom';
import type { ShirtPoint as Point } from './fixture';
import type { Station } from './contour-geometry';
import { edgeLengthSpan } from './edge-length';

// Both vectors follow the path. The incoming control is at anchor - incoming.
const point = z.strictObject({ x: z.number().finite(), y: z.number().finite() });
export const pathNodes = z
  .array(point.extend({ incoming: point.optional(), outgoing: point.optional() }))
  .min(2)
  .max(1024);
export const savedPath = z.strictObject({
  pieceId: z.string().min(1),
  sewing: z.boolean(),
  start: z.string().min(1),
  end: z.string().min(1),
  nodes: pathNodes,
});
export type SavedPath = z.infer<typeof savedPath>;
export type PathNode = SavedPath['nodes'][number];
export type Grip = Pick<PathNode, 'incoming' | 'outgoing'>;
export type Knot = PathNode & { tangent?: Point };
export function node({ x, y, incoming, outgoing, tangent }: Knot): PathNode {
  return { x, y, incoming: incoming ?? tangent, outgoing: outgoing ?? tangent };
}
const add = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
export function controls(a: PathNode, b: PathNode) {
  return [a.outgoing ? add(a, a.outgoing) : a, b.incoming ? sub(b, b.incoming) : b] as const;
}
export function reverseNodes(nodes: PathNode[]) {
  const flip = (v?: Point) => v && { x: -v.x, y: -v.y };
  return nodes
    .slice()
    .reverse()
    .map(({ x, y, incoming, outgoing }) => ({
      x,
      y,
      incoming: flip(outgoing),
      outgoing: flip(incoming),
    }));
}
export function splitNodes(nodes: PathNode[], index: number, t: number) {
  const a = nodes[index]!,
    b = nodes[index + 1]!;
  if (!a || !b || !(t > 0 && t < 1)) throw Error('Choose a position between two nodes.');
  const result = nodes.slice();
  if (!a.outgoing && !b.incoming) {
    result.splice(index + 1, 0, lerp(a, b, t));
    return result;
  }
  const [c, d] = controls(a, b);
  const l = lerp(a, c, t),
    m = lerp(c, d, t),
    r = lerp(d, b, t);
  const u = lerp(l, m, t),
    v = lerp(m, r, t),
    q = lerp(u, v, t);
  result.splice(
    index,
    2,
    { ...a, outgoing: sub(l, a) },
    { ...q, incoming: sub(q, u), outgoing: sub(v, q) },
    { ...b, incoming: sub(b, r) },
  );
  return result;
}
export function sampleNodes(nodes: PathNode[]) {
  const out: Point[] = [{ x: nodes[0]!.x, y: nodes[0]!.y }];
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1]!,
      b = nodes[i]!;
    if (a.outgoing || b.incoming) {
      const [c, d] = controls(a, b);
      const count = Math.max(
        8,
        Math.min(96, Math.ceil((dist(a, c) + dist(c, d) + dist(d, b)) / 3)),
      );
      for (let j = 1; j < count; j++) {
        const t = j / count;
        const x = lerp(a, c, t),
          y = lerp(c, d, t),
          z = lerp(d, b, t);
        out.push(lerp(lerp(x, y, t), lerp(y, z, t), t));
      }
    }
    out.push({ x: b.x, y: b.y });
  }
  return out;
}
// Reuse handles only if the material still follows the saved path, in order.
// Project partial pins back onto the new stations after each edit.
export function recoverPath(record: SavedPath, vertices: readonly Station[]) {
  const span = edgeLengthSpan(vertices, record.start, record.end);
  if (!span) return;
  const path = pathOf(
    span.map((v) => v.pointMm),
    false,
  );
  const curve = pathOf(sampleNodes(record.nodes), false);
  if (!path || !curve) return;
  const a = project(path, curve.pts[0]!),
    b = project(path, curve.pts.at(-1)!);
  if (a.d > 0.085 || b.d > 0.085 || b.s - a.s < 0.5) return;
  const ratio = (b.s - a.s) / curve.total;
  if (
    curve.pts.some((q, i) => dist(q, pointAt(path, a.s + curve.cum[i]! * ratio)) > 0.11) ||
    path.pts.some((p, i) => {
      const s = path.cum[i]!;
      return s > a.s && s < b.s && dist(p, pointAt(curve, (s - a.s) / ratio)) > 0.11;
    })
  )
    return;
  const nodes = record.nodes.slice();
  nodes[0] = { ...nodes[0]!, ...pointAt(path, a.s) };
  nodes[nodes.length - 1] = { ...nodes.at(-1)!, ...pointAt(path, b.s) };
  return { path, lo: a.s, hi: b.s, nodes, ends: { startId: record.start, endId: record.end } };
}

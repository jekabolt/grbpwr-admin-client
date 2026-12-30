import { v4 as uuid } from 'uuid';
import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { reverseNodes, splitNodes, type PathNode } from './desk-path';
import {
  add,
  closed,
  editablePath,
  lineControls,
  sub,
  tangents,
  times,
  vector,
} from './internal-geometry';
import { markPath, toPieceFraction, type PatternMark } from './pattern-marks';
import { penVectors } from './internal-pen';
import { dependants, put, type Marks } from './internal-model';

function path(f: ShirtFixture, m: PatternMark) {
  if (m.pointBindings?.length || m.stationPair || m.linkedMirror || m.internalRecipe)
    throw Error('Release the construction link before changing its topology.');
  const mark = editablePath(f, m);
  if (!['line', 'polygon'].includes(mark.mode)) throw Error('Select a path.');
  const p = f.pieces.find((o) => o.pieceId === m.pieceId)!;
  const { incoming, outgoing } = tangents(mark);
  const nodes: PathNode[] = lineControls(f, mark).map((pt, i) => ({
    ...pt,
    incoming: incoming[i] ? vector(p, incoming[i]!, true) : undefined,
    outgoing: outgoing[i] ? vector(p, outgoing[i]!, true) : undefined,
  }));
  const write = (list: PathNode[], mode = mark.mode): PatternMark => {
    if (list.length > 256) throw Error('Too many points in the resulting path.');
    return {
      ...mark,
      mode,
      points: list.map((q) => toPieceFraction(p, q)),
      ...penVectors(p, list),
    };
  };
  return { nodes, write };
}
export function breakPath(f: ShirtFixture, marks: Marks, m: PatternMark, index: number) {
  const { nodes, write } = path(f, m);
  if (closed(m) || index <= 0 || index >= nodes.length - 1)
    throw Error('Select an interior point on an open path.');
  if (dependants(marks, m.id).length) throw Error('Reassign the dependent lines before splitting.');
  const left = nodes.slice(0, index + 1),
    right = nodes.slice(index);
  left[index] = { ...left[index]!, outgoing: undefined };
  right[0] = { ...right[0]!, incoming: undefined };
  const other = { ...write(right), id: uuid(), internalSource: undefined };
  return put(marks, write(left), other);
}
export function joinPaths(f: ShirtFixture, marks: Marks, a: PatternMark, b: PatternMark) {
  if (a.id === b.id || closed(a) || closed(b) || a.pieceId !== b.pieceId)
    throw Error('Select two open lines on the same piece.');
  if (b.internalSource || dependants(marks, b.id).length)
    throw Error('The second line is a source. Keep it as the first line or release its links.');
  if (a.stitchMm !== b.stitchMm || a.guideline !== b.guideline)
    throw Error('Join lines with the same construction role.');
  const { nodes, write } = path(f, a),
    peer = path(f, b).nodes;
  const choices = [nodes, reverseNodes(nodes)].flatMap((x) =>
    [peer, reverseNodes(peer)].map((y) => ({ x, y, gap: dist(x.at(-1)!, y[0]!) })),
  );
  const { x, y, gap } = choices.sort((a, b) => a.gap - b.gap)[0]!;
  if (x !== nodes && dependants(marks, a.id).length)
    throw Error('Joining would reverse the attached reference.');
  const last = x.at(-1)!;
  const merged =
    gap < 1e-5
      ? [...x.slice(0, -1), { ...last, outgoing: y[0]!.outgoing }, ...y.slice(1)]
      : [
          ...x.slice(0, -1),
          { ...last, outgoing: undefined },
          { ...y[0]!, incoming: undefined },
          ...y.slice(1),
        ];
  return put(
    marks.filter((m) => m.id !== b.id),
    write(merged),
  );
}
const unit = (d: Point) => {
  const size = Math.hypot(d.x, d.y);
  if (size < 1e-7) throw Error('Choose a longer segment.');
  return times(d, 1 / size);
};
export function fillet(f: ShirtFixture, m: PatternMark, i: number, r: number) {
  const { nodes, write } = path(f, m);
  const n = nodes.length,
    b = nodes[i],
    a = nodes[i - 1] ?? (closed(m) ? nodes[n - 1] : undefined),
    c = nodes[i + 1] ?? (closed(m) ? nodes[0] : undefined);
  if (!a || !b || !c || !(r > 0)) throw Error('Choose a corner and a positive radius.');
  if (a.outgoing || b.incoming || b.outgoing || c.incoming)
    throw Error('Choose a corner between two straight segments.');
  const u = unit(sub(a, b)),
    v = unit(sub(c, b));
  const angle = Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y)));
  const trim = r / Math.tan(angle / 2),
    handle = (4 * r * Math.tan((Math.PI - angle) / 4)) / 3;
  if (angle < 1e-4 || Math.PI - angle < 1e-4 || trim >= Math.min(dist(a, b), dist(c, b)) - 1e-5)
    throw Error('The radius does not fit this corner.');
  nodes.splice(
    i,
    1,
    { ...add(b, times(u, trim)), outgoing: times(u, -handle) },
    { ...add(b, times(v, trim)), incoming: times(v, handle) },
  );
  return write(nodes);
}
export function divideEdge(f: ShirtFixture, m: PatternMark, i: number, count: number) {
  const { nodes, write } = path(f, m);
  if (!Number.isInteger(count) || count < 2 || nodes.length + count - 1 > 256)
    throw Error('Choose at least two divisions within the point limit.');
  const ring = closed(m);
  if (ring) nodes.push({ ...nodes[0]! });
  const a = nodes[i],
    b = nodes[i + 1];
  if (!a || !b) throw Error('Choose a segment.');
  // Approximate the inverse arc-length function, then split the original cubic exactly.
  const table = [0];
  let prev: Point = a;
  for (let j = 1; j <= 256; j++) {
    const q = j === 256 ? b : splitNodes([a, b], 0, j / 256)[1]!;
    table.push(table[j - 1]! + dist(q, prev));
    prev = q;
  }
  let out = nodes,
    upper = 1;
  for (let k = count - 1; k >= 1; k--) {
    const mm = (table[256]! * k) / count;
    const j = table.findIndex((s) => s >= mm);
    if (j <= 0) throw Error('The segment is too short.');
    const t = (j - 1 + (mm - table[j - 1]!) / (table[j]! - table[j - 1]!)) / 256;
    out = splitNodes(out, i, t / upper);
    upper = t;
  }
  if (ring) {
    const end = out.pop()!;
    out[0] = { ...out[0]!, incoming: end.incoming };
  }
  return write(out);
}

// Resolve the nearest intersection on either straight terminal ray. Keep the
// opposite endpoint fixed and never remove an intermediate curve implicitly.
export function meetGuide(f: ShirtFixture, m: PatternMark, guide: PatternMark, extend: boolean) {
  if (closed(m) || m.pieceId !== guide.pieceId || m.id === guide.id)
    throw Error('Choose an open path and a different guide.');
  const { nodes, write } = path(f, m);
  const target = markPath(f, guide);
  const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
  const hits: { index: number; point: Point; distance: number }[] = [];
  for (const index of [0, nodes.length - 1]) {
    const end = nodes[index]!,
      inner = nodes[index === 0 ? 1 : index - 1]!;
    if (index === 0 ? end.outgoing || inner.incoming : end.incoming || inner.outgoing) continue;
    const d = sub(end, inner);
    for (let i = 1; i < target.length; i++) {
      const a = target[i - 1]!,
        v = sub(target[i]!, a),
        w = sub(a, end);
      const denom = cross(d, v);
      if (Math.abs(denom) < 1e-8) continue;
      const t = cross(w, v) / denom,
        u = cross(w, d) / denom;
      if (u < -1e-7 || u > 1 + 1e-7 || (extend ? t <= 1e-7 : t >= -1e-7 || t <= -1 + 1e-7))
        continue;
      const point = add(end, times(d, t));
      hits.push({ index, point, distance: dist(end, point) });
    }
  }
  const nearest = hits.sort((a, b) => a.distance - b.distance)[0];
  if (!nearest)
    throw Error(
      extend ? 'No guide beyond a straight end.' : 'The guide must cross a straight end segment.',
    );
  nodes[nearest.index] = nearest.point;
  return write(nodes);
}

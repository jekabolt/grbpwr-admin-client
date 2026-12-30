import type { ShirtPoint } from '../fixture';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { edgeLengthSpan } from '../edge-length';
import { dist, lerp, pathOf } from 'lib/grade-map/geom';
import { recoverPath, sampleNodes, splitNodes, type PathNode, type SavedPath } from '../desk-path';

type Station = { vertexId: string; pointMm: ShirtPoint; next: ShirtPoint };
const plus = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x + b.x, y: a.y + b.y });
const minus = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });

// Fit only the displacement of the two relative handles. Endpoints are
// fixed at their material stations. Never invent a handle on a straight join.
function fitHandles(a: PathNode, b: PathNode, offsets: ShirtPoint[]) {
  if (!a.outgoing && !b.incoming) return;
  const end = offsets.length - 1;
  const fixedStart = dist(offsets[0], offsets[1]) < 1e-8;
  const fixedEnd = dist(offsets[end], offsets[end - 1]) < 1e-8;
  let aa = 0,
    ab = 0,
    bb = 0;
  const left = { x: 0, y: 0 },
    right = { x: 0, y: 0 };
  for (let i = 1; i < end; i++) {
    const t = i / end,
      u = 1 - t;
    const l = a.outgoing && !fixedStart ? 3 * u * u * t : 0,
      r = b.incoming && !fixedEnd ? -3 * u * t * t : 0;
    const residual = minus(offsets[i], lerp(offsets[0], offsets[end], t * t * (3 - 2 * t)));
    aa += l * l;
    ab += l * r;
    bb += r * r;
    left.x += l * residual.x;
    left.y += l * residual.y;
    right.x += r * residual.x;
    right.y += r * residual.y;
  }
  if (!a.outgoing || fixedStart) aa = 1;
  if (!b.incoming || fixedEnd) bb = 1;
  const det = aa * bb - ab * ab;
  if (det < 1e-10) return;
  const solve = (p: ShirtPoint, q: ShirtPoint, k: number) => ({
    x: (k * p.x - ab * q.x) / det,
    y: (k * p.y - ab * q.y) / det,
  });
  if (a.outgoing) a.outgoing = plus(a.outgoing, solve(left, right, bb));
  if (b.incoming) b.incoming = plus(b.incoming, solve(right, left, aa));
}

// A short influence range can end halfway through a cubic. Split only
// the editable curve, never the material or its grade bindings.
function fitPart(
  start: PathNode,
  end: PathNode,
  offsets: ShirtPoint[],
  refine: boolean,
): PathNode[] {
  const last = offsets.length - 1;
  const a = { ...start, ...plus(start, offsets[0]) },
    b = { ...end, ...plus(end, offsets[last]) };
  fitHandles(a, b, offsets);
  if (!refine || last < 2) return [a, b];
  const da = a.outgoing && start.outgoing ? minus(a.outgoing, start.outgoing) : { x: 0, y: 0 };
  const db = b.incoming && end.incoming ? minus(b.incoming, end.incoming) : { x: 0, y: 0 };
  let worst = 0.055,
    split = 0;
  for (let i = 1; i < last; i++) {
    const t = i / last,
      u = 1 - t;
    const base = lerp(offsets[0], offsets[last], t * t * (3 - 2 * t));
    const error = dist(offsets[i], {
      x: base.x + 3 * u * t * (u * da.x - t * db.x),
      y: base.y + 3 * u * t * (u * da.y - t * db.y),
    });
    if (error > worst) {
      worst = error;
      split = i;
    }
  }
  if (!split) return [a, b];
  const [l, m, r] = splitNodes([start, end], 0, split / last);
  const left = fitPart(l, m, offsets.slice(0, split + 1), true);
  const right = fitPart(m, r, offsets.slice(split), true);
  return joinParts(left, right);
}

function joinParts(left: PathNode[], right: PathNode[]) {
  if (!left.length) return right;
  const mid = left[left.length - 1];
  if (right[0].outgoing) mid.outgoing = right[0].outgoing;
  left.push(...right.slice(1));
  return left;
}

function reshape(path: SavedPath, span: Station[]) {
  const source = recoverPath(path, span);
  if (!source) return path;
  const target = span.map(({ vertexId, next }) => ({ vertexId, pointMm: next }));
  const curve = pathOf(sampleNodes(path.nodes), false);
  if (!curve || source.path.pts.length !== span.length) return path;
  const {
    lo,
    hi,
    path: { cum },
  } = source;
  const deltas = span.map((v) => minus(v.next, v.pointMm));
  // The handles may describe only part of the pinned span. Use the same
  // arc correspondence as recoverPath, in the original (not graded) shape.
  let station = 0;
  const offsetAt = (arc: number) => {
    const s = lo + (hi - lo) * Math.min(1, arc / curve.total);
    while (station + 2 < cum.length && s > cum[station + 1]) station++;
    return lerp(
      deltas[station],
      deltas[station + 1],
      (s - cum[station]) / (cum[station + 1] - cum[station]),
    );
  };
  let arc = 0;
  const parts: ShirtPoint[][] = [];
  for (let i = 1; i < path.nodes.length; i++) {
    const samples = sampleNodes([path.nodes[i - 1], path.nodes[i]]);
    const offsets = samples.map((p, j) => {
      if (j) arc += dist(p, samples[j - 1]);
      return offsetAt(arc);
    });
    parts.push(offsets);
  }
  for (const refine of [false, true]) {
    let nodes: PathNode[] = [];
    for (let i = 0; i < parts.length; i++) {
      nodes = joinParts(nodes, fitPart(path.nodes[i], path.nodes[i + 1], parts[i], refine));
      if (nodes.length > 1024) break;
    }
    if (nodes.length > 1024) break;
    const candidate = { ...path, nodes };
    if (recoverPath(candidate, target)) return candidate;
  }
  if (recoverPath(path, target)) return path;
  throw new Error(
    'This change would detach the curve handles. Adjust the curve in Edit Contour first.',
  );
}

// Prefer an exact similarity transform when the entire pinned span follows it.
export function followCutControls(
  state: WorkspacePatternGeometry,
  pieceId: string,
  ring: { vertices: readonly string[]; outline: readonly ShirtPoint[] },
  cut: readonly ShirtPoint[],
  sewing = false,
): WorkspacePatternGeometry {
  const paths = state.editablePaths;
  if (!paths?.some((path) => path.pieceId === pieceId && path.sewing === sewing)) return state;
  const vertices = ring.vertices.map((vertexId, i) => ({
    vertexId,
    pointMm: ring.outline[i],
    next: cut[i],
  }));
  const editablePaths = paths.map((path) => {
    if (path.pieceId !== pieceId || path.sewing !== sewing) return path;
    const span = edgeLengthSpan(vertices, path.start, path.end);
    if (!span || span.every((v) => dist(v.pointMm, v.next) < 1e-9)) return path;
    const a = span[0];
    const b = span[span.length - 1];
    const x = b.pointMm.x - a.pointMm.x;
    const y = b.pointMm.y - a.pointMm.y;
    const u = b.next.x - a.next.x;
    const v = b.next.y - a.next.y;
    const d = x * x + y * y;
    if (d < 1e-8 || u * u + v * v < 1e-8) return reshape(path, span);
    const real = (x * u + y * v) / d;
    const imag = (x * v - y * u) / d;
    const vector = (p: ShirtPoint) => ({
      x: real * p.x - imag * p.y,
      y: imag * p.x + real * p.y,
    });
    const move = (p: ShirtPoint) => {
      const offset = vector({ x: p.x - a.pointMm.x, y: p.y - a.pointMm.y });
      return { x: a.next.x + offset.x, y: a.next.y + offset.y };
    };
    if (span.some((p) => dist(move(p.pointMm), p.next) > 1e-6)) return reshape(path, span);
    const candidate = {
      ...path,
      nodes: path.nodes.map((node) => ({
        ...move(node),
        ...(node.incoming && { incoming: vector(node.incoming) }),
        ...(node.outgoing && { outgoing: vector(node.outgoing) }),
      })),
    };
    const target = span.map(({ vertexId, next }) => ({ vertexId, pointMm: next }));
    if (!recoverPath(path, span)) return path;
    return recoverPath(candidate, target) ? candidate : reshape(path, span);
  });
  return { ...state, editablePaths };
}

import { signedArea } from 'lib/grade-map/geom';
import { ringSelfIntersects } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import type { ShirtPoint } from './fixture';
import { allowanceCornerWidths, type allowanceLayout, type AllowanceProfile } from './seam-allowance';

type Layout = ReturnType<typeof allowanceLayout>;
type Corner = Layout['corners'][number];
export type CornerFoldFirst = 'before' | 'after';
type LayerName = 'body' | 'first' | 'second' | 'both';
type Layer = { kind: LayerName; polygon: readonly ShirtPoint[] };
type Difference = { moving: ShirtPoint; reference: ShirtPoint; mm: number };

export const cornerFoldToleranceMm = 0.05;
const epsilon = 1e-7;
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
const minus = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const mix = (a: ShirtPoint, b: ShirtPoint, t: number) =>
  ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const length = ({ x, y }: ShirtPoint) => Math.hypot(x, y);

function unit(vector: ShirtPoint) {
  const size = length(vector);
  if (size < epsilon) throw new Error('The stitch directions at this corner are too short.');
  return { x: vector.x / size, y: vector.y / size };
}

function clip(polygon: readonly ShirtPoint[], distance: (p: ShirtPoint) => number) {
  const result: ShirtPoint[] = [];
  function add(point: ShirtPoint) {
    const previous = result.at(-1);
    if (!previous || length(minus(point, previous)) > epsilon) result.push(point);
  }
  for (const [index, a] of polygon.entries()) {
    const b = polygon[(index + 1) % polygon.length]!;
    const start = distance(a), end = distance(b);
    if (start >= -epsilon) add(a);
    if ((start >= -epsilon) !== (end >= -epsilon))
      add(mix(a, b, Math.max(0, Math.min(1, start / (start - end)))));
  }
  if (result.length > 1 && length(minus(result[0]!, result.at(-1)!)) <= epsilon) result.pop();
  return result.length >= 3 && Math.abs(signedArea(result)) > epsilon ? result : [];
}

function reflect(point: ShirtPoint, inward: ShirtPoint) {
  const projection = 2 * dot(point, inward);
  return { x: point.x - inward.x * projection, y: point.y - inward.y * projection };
}

function foldLayers(layers: readonly Layer[], inward: ShirtPoint, stage: 'first' | 'second') {
  return layers.flatMap(({ kind, polygon }): Layer[] => {
    const stays = clip(polygon, (p) => dot(p, inward));
    const moves = clip(polygon, (p) => -dot(p, inward));
    return [
      ...(stays.length ? [{ kind, polygon: stays }] : []),
      ...(moves.length ? [{ kind: kind === 'first' ? 'both' as const : stage,
        polygon: moves.map((point) => reflect(point, inward)) }] : []),
    ];
  });
}

function cornerEnd(path: readonly ShirtPoint[], depth: number, reach: number, probe: number) {
  const crossings: number[] = [];
  for (const [index, a] of path.entries()) {
    const b = path[(index + 1) % path.length]!;
    if ((a.y <= depth) === (b.y <= depth)) continue;
    crossings.push(mix(a, b, (depth - a.y) / (b.y - a.y)).x);
  }
  crossings.sort((a, b) => a - b);
  let local: number | undefined;
  let nearby = 0;
  for (let i = 0; i + 1 < crossings.length; i += 2) {
    const start = crossings[i]!, end = crossings[i + 1]!;
    if (start >= reach || end <= -reach || end - start < epsilon) continue;
    nearby++;
    if (start <= probe && end >= probe && start >= -reach) local = start;
  }
  return { local, ambiguous: nearby > 1 };
}

function firstFoldDifference(path: readonly ShirtPoint[], width: number, reach: number, probe: number) {
  const margin = 1e-5;
  const levels = new Set([margin, width - margin, width / 2]);
  function addDepth(depth: number) {
    const station = Math.abs(depth);
    if (station <= margin || station >= width - margin) return;
    levels.add(station - margin);
    levels.add(station + margin);
  }
  for (const [index, a] of path.entries()) {
    if (Math.abs(a.x) <= reach) addDepth(a.y);
    const b = path[(index + 1) % path.length]!;
    if (Math.abs(a.x - b.x) < epsilon) continue;
    for (const x of [-reach, probe, reach]) {
      const along = (x - a.x) / (b.x - a.x);
      if (along > 0 && along < 1) addDepth(mix(a, b, along).y);
    }
  }
  let gap: Difference | undefined;
  let overhang: Difference | undefined;
  let checkedDepth = 0;
  let limited = false;
  for (const y of [...levels].sort((a, b) => a - b)) {
    const folded = cornerEnd(path, -y, reach, probe);
    const adjacent = cornerEnd(path, y, reach, probe);
    const ambiguous = folded.ambiguous || adjacent.ambiguous;
    if (ambiguous || folded.local === undefined || adjacent.local === undefined) {
      limited = checkedDepth === 0 || width - checkedDepth > cornerFoldToleranceMm;
      if (ambiguous && limited) throw new Error('Another edge enters this corner’s fold area.');
      break;
    }
    const moving = folded.local, reference = adjacent.local;
    checkedDepth = y;
    const delta = moving - reference;
    const pair = { moving: { x: moving, y }, reference: { x: reference, y }, mm: Math.abs(delta) };
    if (delta > epsilon && (!gap || pair.mm > gap.mm)) gap = pair;
    if (delta < -epsilon && (!overhang || pair.mm > overhang.mm)) overhang = pair;
  }
  return { gap, overhang, checkedDepth, limited };
}

export function inspectCornerFold(
  layout: Layout, corner: Corner, profile: AllowanceProfile, sourceCut: readonly ShirtPoint[], first: CornerFoldFirst,
) {
  const { points } = layout;
  const before = points[(corner.index + points.length - 1) % points.length]!;
  const after = points[(corner.index + 1) % points.length]!;
  const beforeRay = unit(minus(before, corner.point));
  const afterRay = unit(minus(after, corner.point));
  const [u, other] = first === 'before' ? [beforeRay, afterRay] : [afterRay, beforeRay];
  const normalSign = Math.sign(dot({ x: -u.y, y: u.x }, other));
  const inward = { x: -u.y * normalSign, y: u.x * normalSign };
  const nextRay = { x: dot(other, u), y: dot(other, inward) };
  const nextInward = { x: nextRay.y, y: -nextRay.x };
  if (!corner.editable || nextRay.y < 0.14)
    throw new Error('Choose a convex corner with two distinct stitch directions.');

  const firstEdge = first === 'before' ? corner.before : corner.after;
  const nextEdge = first === 'before' ? corner.after : corner.before;
  const widths = allowanceCornerWidths(layout, corner, profile);
  const width = widths[first];
  const nextWidth = widths[first === 'before' ? 'after' : 'before'];
  if (Math.min(width, nextWidth) < cornerFoldToleranceMm)
    throw new Error('Both edges need an allowance for the fold check.');
  const reach = 3.2 * Math.max(width, nextWidth);
  const inFrame = (point: ShirtPoint) => {
    const relative = minus(point, corner.point);
    return { x: dot(relative, u), y: dot(relative, inward) };
  };
  const cut = sourceCut.map(inFrame);
  if (cut.length < 3) throw new Error('The current cut outline is unavailable.');
  const window = (polygon: readonly ShirtPoint[]) => [
    (p: ShirtPoint) => p.x + reach, (p: ShirtPoint) => reach - p.x,
    (p: ShirtPoint) => p.y + reach, (p: ShirtPoint) => reach - p.y,
  ].reduce((result, edge) => clip(result, edge), [...polygon]);
  const patch = window(cut);
  const body = window(points.map(inFrame));
  if (!patch.length || !body.length || ringSelfIntersects(patch) || ringSelfIntersects(body))
    throw new Error('This corner is too close to another part of the cut for a flat check.');

  const outside = Math.max(0, ...body.map((p) => Math.max(-p.y, -dot(p, nextInward))));
  if (outside > Math.max(width, nextWidth) * 0.5)
    throw new Error('A curved stitch line or nearby edge prevents a straight fold check.');

  // The cut crosses both slices through the crease. Their ends should coincide
  // after reflection. Only the local part of the adjacent cut is measured.
  const probe = Math.min(firstEdge.length * 0.65, reach * 0.85);
  const difference = firstFoldDifference(cut, width, reach, probe);
  const flat: Layer[] = [{ kind: 'body', polygon: patch }];
  const firstFold = foldLayers(flat, { x: 0, y: 1 }, 'first');
  const bothFolds = foldLayers(firstFold, nextInward, 'second');
  const secondOverhang = bothFolds.reduce<Difference | undefined>((largest, { polygon }) => {
    for (const point of polygon) {
      if (point.y < -epsilon && -point.y > (largest?.mm ?? 0))
        largest = { moving: point, reference: { x: point.x, y: 0 }, mm: -point.y };
    }
    return largest;
  }, undefined);
  const firstCrease = [{ x: 0, y: 0 }, { x: reach, y: 0 }];
  const nextCrease = [{ x: 0, y: 0 }, { x: nextRay.x * reach, y: nextRay.y * reach }];
  return {
    firstEdge: firstEdge.index + 1,
    nextEdge: nextEdge.index + 1,
    width, nextWidth, reach, body, firstCrease, nextCrease, tangentApproximation: outside > 0.25,
    layers: [flat, firstFold, bothFolds] as const,
    ...difference, secondOverhang,
  };
}

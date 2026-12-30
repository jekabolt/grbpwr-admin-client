import { dist, signedArea } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { compoundMove } from './compound';
import { seriesOf } from './height-grid';
import { adjacentGradeArcs } from './contour';
import { pointValues, type PieceGrading } from './operations';
import { gradeTargets, type GradeScope, type GradeAxis } from './rules';
import type { GradeStack } from './stack';

export const directions = [
  'down',
  'up',
  'left',
  'right',
  'tangent',
  'normal',
  'grain',
  'axis',
  'parallel',
  'extend',
  'rotate',
] as const;
export type DirectionSettings = {
  kind: (typeof directions)[number];
  side: 'before' | 'after';
  from?: string;
  to?: string;
};
type Artwork = ReadonlyMap<
  string,
  { features?: { grain?: { a: ShirtPoint; b: ShirtPoint } | null } }
>;
const diff = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });
function unit(p: ShirtPoint) {
  const length = Math.hypot(p.x, p.y);
  if (!(length > 1e-8)) throw new Error('Choose a nonzero direction.');
  return { x: p.x / length, y: p.y / length };
}
const left = (v: ShirtPoint) => ({ x: -v.y, y: v.x });

export function localDirection(
  model: PieceGrading,
  id: string,
  size: string,
  settings: DirectionSettings,
  art: Artwork,
  reverse = false,
) {
  const { kind, side, from, to } = settings;
  const ring = model.rings.get(size);
  const at = ring?.anchors.get(id);
  if (!ring || !at || model.stale.has(size)) throw new Error('Check point bindings.');
  const { sheet } = model;
  const desk = sheet.projectSize ?? sheet.base;
  function anchor(key?: string) {
    const found = key && ring?.anchors.get(key);
    if (!found) throw new Error('Choose matched reference points.');
    return found;
  }
  let source = '',
    partner: string | undefined,
    pivot: ShirtPoint | undefined,
    adjacent: string | undefined;
  let axis: ShirtPoint;
  if (kind === 'down' || kind === 'up' || kind === 'left' || kind === 'right') {
    axis = {
      x: Number(kind === 'right') - Number(kind === 'left'),
      y: Number(kind === 'up') - Number(kind === 'down'),
    };
    source = kind.toUpperCase();
  } else if (kind === 'grain') {
    const key = art.get(size)?.features?.grain ? size : desk;
    const grain = art.get(key)?.features?.grain;
    if (!grain) throw new Error('No grainline on this size or the working pattern.');
    axis = unit(diff(grain.b, grain.a));
    source = 'GRAIN ' + key;
  } else if (kind === 'axis') {
    axis = unit(diff(anchor(to), anchor(from)));
    source = from + ' → ' + to;
  } else if (kind === 'rotate' || kind === 'extend') {
    pivot = anchor(from);
    const v = unit(diff(at, pivot));
    axis = kind === 'rotate' ? left(v) : v;
    source = (kind === 'rotate' ? (reverse ? 'CW ABOUT ' : 'CCW ABOUT ') : 'FROM ') + from;
  } else {
    const { outline, vertices } = ring;
    const { start, before, after } = adjacentGradeArcs(ring, id);
    const flipped = signedArea(outline) * signedArea(model.rings.get(sheet.base)!.outline) < 0;
    const prior = (side === 'before') !== flipped;
    const span = prior ? before : after;
    adjacent = span.id;
    const i = (start + (prior ? -1 : 1) + outline.length) % outline.length;
    let neighbor = outline[i];
    // A cubic handle is authoritative only on the physical construction.
    // Measured DXFs and edited sizes have their own sampled outlines.
    const curve =
      size === desk
        ? model.workspace.pieces
            .find((p) => p.id === sheet.pieceId)
            ?.outlineCurves?.find((c) => (prior ? c.endId : c.startId) === vertices[start])
        : undefined;
    if (curve) {
      const handle = prior ? curve.endControl : curve.startControl;
      if (dist(handle, at) > 1e-8) neighbor = handle;
    }
    if (kind === 'parallel') {
      if (ring.bindings.size < 3)
        throw new Error('Set a third point to hold the rest of the outline.');
      // Translate the whole span along the normal to its end-to-end line.
      // Either endpoint must give the same displacement on a curved cut.
      const end = anchor(span.id);
      let prev = at;
      let incoming: ShirtPoint | undefined;
      for (const point of [...span.stations.map((s) => outline[s.index]), end]) {
        const edge = diff(point, prev);
        if (Math.hypot(edge.x, edge.y) < 1e-8) continue;
        if (incoming && incoming.x * edge.x + incoming.y * edge.y <= 0)
          throw new Error('Add a grade point at the corner to move one edge.');
        incoming = edge;
        prev = point;
      }
      neighbor = end;
      partner = span.id;
    }
    const tangent = unit(side === 'before' ? diff(at, neighbor) : diff(neighbor, at));
    source = side === 'before' ? span.id + ' → ' + id : id + ' → ' + span.id;
    if (kind === 'tangent') axis = tangent;
    else {
      const area = signedArea(model.rings.get(sheet.base)!.outline);
      if (!area) throw new Error('Review the direction of this outline.');
      axis = unit(area > 0 ? { x: tangent.y, y: -tangent.x } : left(tangent));
      source += reverse ? ' · IN' : ' · OUT';
    }
  }
  if (reverse) axis = { x: -axis.x, y: -axis.y };
  return { at, axis, source, partner, pivot, adjacent };
}

export function previewDirection(
  model: PieceGrading,
  id: string,
  size: string,
  settings: DirectionSettings,
  amount: number,
  scope: GradeScope,
  art: Artwork,
  stack?: GradeStack,
  lock: 'xy' | GradeAxis = 'xy',
) {
  if (!Number.isFinite(amount) || !amount) throw new Error('Enter a nonzero amount.');
  const targets = gradeTargets(seriesOf(model), size, scope);
  if (!targets.length) throw new Error('The base size is protected.');
  const move = compoundMove(model, id, targets, stack);
  const cache = new Map<string, ReturnType<typeof pointValues>>();
  const reference = localDirection(model, id, size, settings, art);
  for (const key of targets) {
    try {
      const { at, axis, pivot, partner, adjacent } = localDirection(model, id, key, settings, art);
      let delta = { x: axis.x * amount, y: axis.y * amount };
      if (settings.kind === 'rotate' && pivot) {
        const theta = ((amount % 360) * Math.PI) / 180;
        const r = diff(at, pivot),
          c = Math.cos(theta) - 1,
          s = Math.sin(theta);
        delta = { x: c * r.x - s * r.y, y: s * r.x + c * r.y };
      }
      if (settings.kind === 'extend' && pivot && dist(at, pivot) + amount <= 1e-8)
        throw new Error('Do not cross the fixed point.');
      if ((lock === 'x' && Math.abs(delta.y) > 1e-8) || (lock === 'y' && Math.abs(delta.x) > 1e-8))
        throw new Error('Unlock both axes for this direction.');
      if (adjacent !== reference.adjacent)
        throw new Error('Different adjacent anchor. Check the traversal.');
      for (const point of partner ? [id, partner] : [id]) {
        if (!cache.has(point)) cache.set(point, pointValues(model, point));
        const current = cache.get(point)!.get(key);
        if (!current) throw new Error('Match ' + point + ' on the base and this size.');
        move.set(
          point,
          key,
          { x: current.x + delta.x, y: current.y + delta.y },
          point === id ? partner : id,
        );
      }
    } catch (error) {
      throw new Error(key + ' · ' + (error instanceof Error ? error.message : String(error)));
    }
  }
  const preview = move.finish();
  if (!preview.changes.size) throw new Error('Values already match.');
  return preview;
}

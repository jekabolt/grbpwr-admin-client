import { dist, lerp, pathOf, pointAt, signedArea } from 'lib/grade-map/geom';
import type { ShirtFixture } from './fixture';
import { projectDart, shirtDartsSchema, type ShirtDart } from './darts';
import { dartDefaults, placeGradedDart } from './grading/dart';
import { fromPieceFraction } from './pattern-marks';

function same(a: unknown, b: unknown) {
  const stringify = (v: unknown) =>
    JSON.stringify(v, (_, n: unknown) => {
      if (typeof n === 'number') return Math.round(n * 1e8) / 1e8;
      if (n && typeof n === 'object' && !Array.isArray(n))
        return Object.fromEntries(Object.entries(n).sort(([a], [b]) => a.localeCompare(b)));
      return n;
    });
  return stringify(a) === stringify(b);
}
function mouth(f: ShirtFixture, d: Extract<ShirtDart, { kind: 'edge' }>) {
  const ring = f.pieces.find((v) => v.pieceId === d.pieceId)?.contours[0].vertices;
  const i = ring?.findIndex((v) => v.vertexId === d.startId) ?? -1,
    j = ring?.findIndex((v) => v.vertexId === d.endId) ?? -1;
  if (!ring || i < 0 || j < 0 || i === j) throw Error('Choose both dart ends on this size.');
  const span = i < j ? ring.slice(i, j + 1) : [...ring.slice(i), ...ring.slice(0, j + 1)];
  const arc = pathOf(
    span.map((v) => v.pointMm),
    false,
  );
  if (!arc) throw Error('Dart opening no longer exists.');
  return {
    at: d.fixedMouth ? lerp(arc.pts[0]!, arc.pts.at(-1)!, 0.5) : pointAt(arc, d.mouth * arc.total),
    length: arc.total,
    points: arc.pts,
    clockwise: signedArea(ring.map((v) => v.pointMm)) < 0,
  };
}

// The opening is measured on its own edge. Carry the axis relative to that
// opening, not relative to the sheet origin. A fish-eye dart is located by its centre in both editors.
export function sizeDart(
  d: ShirtDart,
  from: ShirtFixture,
  to: ShirtFixture,
  scale: boolean,
): ShirtDart {
  const a = from.pieces.find((v) => v.pieceId === d.pieceId),
    b = to.pieces.find((v) => v.pieceId === d.pieceId);
  if (!a || !b) throw Error('Dart piece is missing in this size.');
  const projected =
    from.authoredDarts?.find((v) => v.dart.id === d.id && same(d, v.dart)) ?? projectDart(from, d);
  const settings = dartDefaults(projected);
  if (d.kind === 'fish-eye') {
    const top = fromPieceFraction(b, d.top),
      bottom = fromPieceFraction(b, d.bottom);
    if (scale) {
      const dx = projected.guide.at(-1)!.x - projected.guide[0]!.x,
        dy = projected.guide.at(-1)!.y - projected.guide[0]!.y;
      const sx = (b.cameraMm.maxX - b.cameraMm.minX) / (a.cameraMm.maxX - a.cameraMm.minX);
      const sy = (b.cameraMm.maxY - b.cameraMm.minY) / (a.cameraMm.maxY - a.cameraMm.minY);
      settings.width *= Math.hypot(sx * dy, sy * dx) / settings.length;
      settings.length = dist(top, bottom);
      settings.angle = (Math.atan2(bottom.y - top.y, bottom.x - top.x) * 180) / Math.PI;
    }
    return placeGradedDart(to, b, settings, lerp(top, bottom, 0.5)).projected.dart;
  }
  if (d.style === 'keep-edge')
    throw Error('Grade the reshaped dart outline before transferring it.');
  const start = mouth(from, d),
    end = mouth(to, d);
  if (start.clockwise !== end.clockwise) throw Error('Review the direction of the dart opening.');
  if (scale) {
    settings.width *= end.length / start.length;
    settings.length = dist(end.at, fromPieceFraction(b, d.tip));
  }
  if (d.fixedMouth) settings.width = dist(end.points[0]!, end.points.at(-1)!);
  const result = placeGradedDart(to, b, settings, end.at, {
    clockwise: end.clockwise,
    forward: true,
    fixed: d.fixedMouth,
    blend: d.blend,
    startId: d.startId,
    endId: d.endId,
    points: end.points,
    mm: d.mouth * end.length,
    total: end.length,
  });
  if (d.fixedMouth && Math.abs(result.legs[0]! - result.legs[1]!) > 0.1)
    throw Error('Review the two dart legs on this size.');
  return result.projected.dart;
}

export function gradeDarts(
  source: ShirtFixture,
  edited: ShirtFixture,
  peer: ShirtFixture,
  next: ShirtFixture,
  current: ShirtDart[],
  scale: boolean,
) {
  const list = (f: ShirtFixture) => new Map(f.authoredDarts?.map(({ dart }) => [dart.id, dart]));
  const before = list(source),
    after = list(edited);
  const result = new Map(current.map((d) => [d.id, d]));
  const changed = new Set<string>();
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(id),
      dart = after.get(id);
    if (same(old, dart)) continue;
    const saved = result.get(id);
    if (old ? !saved || !same(saved, sizeDart(old, source, peer, scale)) : saved)
      throw Error('This size has an independent or missing dart. Check its legs and intake.');
    changed.add(id);
    if (dart) result.set(id, sizeDart(dart, edited, next, scale));
    else result.delete(id);
  }
  return { changed, darts: changed.size ? shirtDartsSchema.parse([...result.values()]) : current };
}

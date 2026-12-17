import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  canonicalPlacketMarks,
  fastenerFootprints,
  fastenerPoint,
  isPlacketFastener,
  type ShirtFastener,
} from './fasteners';
import { toPieceFraction } from './pattern-marks';
import { shirtConstructionFeatures } from './sewing';

const sides = ['a', 'b'] as const;
type Side = (typeof sides)[number];

function direction(a: ShirtPoint, b: ShirtPoint): ShirtPoint | undefined {
  const x = b.x - a.x;
  const y = b.y - a.y;
  const length = Math.hypot(x, y);
  if (length < 0.001) return;
  const sign = y < 0 || (y === 0 && x < 0) ? -1 : 1;
  return { x: (sign * x) / length, y: (sign * y) / length };
}

function slideAxis(fixture: ShirtFixture, pieceId: string): ShirtPoint {
  const marks = canonicalPlacketMarks(fixture, pieceId);
  const first = marks[0];
  const last = marks.at(-1);
  const grain = shirtConstructionFeatures(fixture, pieceId)?.grain;
  return (
    (first && last && direction(last.at, first.at)) ||
    (grain && direction(grain.a, grain.b)) || { x: 0, y: 1 }
  );
}

export function neighboringButtonSpacing(
  fixture: ShirtFixture,
  selected: ShirtFastener,
  fasteners: readonly ShirtFastener[],
) {
  const axis = slideAxis(fixture, selected.a.pieceId);
  const center = fastenerPoint(fixture, selected.a);
  const template = (pair: ShirtFastener) => isPlacketFastener(fixture, pair);
  const group = selected.finish?.groupId;
  let above: number | undefined;
  let below: number | undefined;
  for (const pair of fasteners) {
    if (
      pair.id === selected.id ||
      pair.a.pieceId !== selected.a.pieceId ||
      pair.b.pieceId !== selected.b.pieceId
    )
      continue;
    if (template(selected) ? !template(pair) : pair.finish?.groupId !== group || template(pair))
      continue;

    const point = fastenerPoint(fixture, pair.a);
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    // Without a saved row, only buttons aligned with this placket count as neighbors.
    if (!group && !template(selected) && Math.abs(dx * axis.y - dy * axis.x) > 4) continue;
    const offset = dx * axis.x + dy * axis.y;
    if (offset > 0) above = Math.min(above ?? Infinity, offset);
    else below = Math.min(below ?? Infinity, -offset);
  }
  return { above, below };
}

export function prepareFastenerSlide(fixture: ShirtFixture, fastener: ShirtFastener, handle: Side) {
  const footprints = fastenerFootprints(
    fastener,
    fastenerPoint(fixture, fastener.a),
    fastenerPoint(fixture, fastener.b),
  );
  const parts = sides.map((side) => {
    const station = fastener[side];
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === station.pieceId)!;
    return {
      piece,
      axis: slideAxis(fixture, station.pieceId),
      point: fastenerPoint(fixture, station),
      ring: piece.contours[0].vertices.map(({ pointMm }) => pointMm),
      footprint: footprints[side],
    };
  });
  const active = parts[handle === 'a' ? 0 : 1]!;
  const offset = (point: ShirtPoint) =>
    (point.x - active.point.x) * active.axis.x + (point.y - active.point.y) * active.axis.y;
  const shifted = ({ x, y }: ShirtPoint, axis: ShirtPoint, delta: number): ShirtPoint => ({
    x: x + axis.x * delta,
    y: y + axis.y * delta,
  });
  const fits = (delta: number) =>
    parts.every(({ footprint, ring, axis }) =>
      footprint.every((point) => inside(shifted(point, axis, delta), ring)),
    );
  function constrain(point: ShirtPoint) {
    const requested = offset(point);
    if (fits(requested)) return shifted(active.point, active.axis, requested);
    let valid = 0;
    let invalid = requested;
    for (let i = 0; i < 16; i++) {
      const probe = (valid + invalid) / 2;
      if (fits(probe)) valid = probe;
      else invalid = probe;
    }
    return shifted(active.point, active.axis, valid);
  }
  function moveBy(delta: number): ShirtFastener {
    const [a, b] = parts.map(({ piece, point, axis }) => ({
      pieceId: piece.pieceId,
      point: toPieceFraction(piece, shifted(point, axis, delta)),
    }));
    return { ...fastener, a: a!, b: b! };
  }
  return {
    origin: active.point,
    constrain,
    move: (point: ShirtPoint) => moveBy(offset(point)),
    nudge: (millimeters: number) => (fits(millimeters) ? moveBy(millimeters) : undefined),
  };
}

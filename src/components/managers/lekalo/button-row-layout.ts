import { railPoints } from './button-finishing';
import {
  canonicalPlacketFasteners,
  effectiveShirtFasteners,
  fastenerClearances,
  fastenerFootprints,
  fastenerPoint,
  isPlacketFastener,
  type ShirtFastener,
} from './fasteners';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { toPieceFraction } from './pattern-marks';

function extent(axis: ShirtPoint, from: ShirtPoint, to: ShirtPoint) {
  return (to.x - from.x) * axis.x + (to.y - from.y) * axis.y;
}

function track(fixture: ShirtFixture, a: ShirtFastener, b: ShirtFastener, side: 'a' | 'b') {
  const first = fastenerPoint(fixture, a[side]);
  const last = fastenerPoint(fixture, b[side]);
  const length = Math.hypot(last.x - first.x, last.y - first.y);
  const axis =
    length > 0
      ? { x: (last.x - first.x) / length, y: (last.y - first.y) / length }
      : { x: 0, y: -1 };
  return { first, last, length, axis };
}

export function placketButtonRow(fixture: ShirtFixture) {
  const original = canonicalPlacketFasteners(fixture);
  if (!original.length) return [];
  const { axis, first } = track(fixture, original[0]!, original.at(-1)!, 'a');
  return effectiveShirtFasteners(fixture)
    .filter((pair) => isPlacketFastener(fixture, pair))
    .sort(
      (a, b) =>
        extent(axis, first, fastenerPoint(fixture, a.a)) -
        extent(axis, first, fastenerPoint(fixture, b.a)),
    );
}

export function fastenerCheck(
  fixture: ShirtFixture,
  pair: ShirtFastener,
  cuts?: ReadonlyMap<string, readonly ShirtPoint[]>,
) {
  const original = isPlacketFastener(fixture, pair) ? canonicalPlacketFasteners(fixture) : [];
  const centers = { a: fastenerPoint(fixture, pair.a), b: fastenerPoint(fixture, pair.b) };
  const { aMm, bMm, holeLengthMm } = fastenerClearances(fixture, pair, cuts);
  let alignmentMm: number | undefined;
  if (original.length >= 2) {
    const a = track(fixture, original[0]!, original.at(-1)!, 'a');
    const b = track(fixture, original[0]!, original.at(-1)!, 'b');
    alignmentMm = extent(b.axis, b.first, centers.b) - extent(a.axis, a.first, centers.a);
  }
  return {
    aMm,
    bMm,
    alignmentMm,
    holeLengthMm,
    holeTooShort: holeLengthMm + 1e-6 < pair.diameterMm,
  };
}

export function evenlySpacePlacket(
  fixture: ShirtFixture,
  row: readonly ShirtFastener[],
  count: number,
  selected: ShirtFastener,
  freshId: () => string,
  cuts?: ReadonlyMap<string, readonly ShirtPoint[]>,
) {
  const first = row[0];
  const last = row.at(-1);
  if (!first || !last || first === last || count < 2)
    throw new Error('Keep at least two pairs in the row.');
  const a = track(fixture, first, last, 'a');
  const b = track(fixture, first, last, 'b');
  const buttons = railPoints(a.first, a.last, count, 0, 0);
  const holes = railPoints(b.first, b.last, count, 0, 0);
  const buttonPiece = fixture.pieces.find(({ pieceId }) => pieceId === first.a.pieceId)!;
  const holePiece = fixture.pieces.find(({ pieceId }) => pieceId === first.b.pieceId)!;
  const pairs = buttons.map((button, index): ShirtFastener => {
    if (index === 0) return { ...first, replacesPlacket: true };
    if (index === count - 1) return { ...last, replacesPlacket: true };
    const previous = index < row.length - 1 ? row[index] : undefined;
    return {
      ...(previous ?? selected),
      id: previous?.id ?? freshId(),
      replacesPlacket: true,
      a: { pieceId: buttonPiece.pieceId, point: toPieceFraction(buttonPiece, button) },
      b: { pieceId: holePiece.pieceId, point: toPieceFraction(holePiece, holes[index]!) },
    };
  });
  const buttonPitch = a.length / (count - 1);
  const holePitch = b.length / (count - 1);
  for (const [index, pair] of pairs.entries()) {
    const { aMm, bMm, holeLengthMm } = fastenerClearances(fixture, pair, cuts);
    if (Math.min(aMm, bMm) < 1e-6)
      throw new Error('Pair ' + (index + 1) + ' reaches or crosses a cut edge.');
    if (holeLengthMm + 1e-6 < pair.diameterMm)
      throw new Error('The buttonhole on pair ' + (index + 1) + ' is shorter than its button.');
    const next = pairs[index + 1];
    const buttonDiameter = (item: ShirtFastener) =>
      Math.max(item.diameterMm, item.finish?.underbutton?.diameterMm ?? 0);
    if (next && (buttonDiameter(pair) + buttonDiameter(next)) * 0.5 > buttonPitch)
      throw new Error('There is too little space between buttons. Reduce the count.');
    if (next) {
      const along = (item: ShirtFastener, center: ShirtPoint) =>
        fastenerFootprints(item, center, center).b.map((point) => extent(b.axis, center, point));
      if (
        Math.max(...along(pair, holes[index]!)) - Math.min(...along(next, holes[index + 1]!)) >
        holePitch
      )
        throw new Error('Buttonholes overlap. Reduce the count or shorten the buttonholes.');
    }
  }
  return { pairs, buttonPitch, holePitch };
}

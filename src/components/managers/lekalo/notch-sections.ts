import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import type { ShirtPoint } from './fixture';
import { hitTestAddPoint, pointOnAddPointSpan } from './add-point-tool';
import type { ShirtFixture } from './fixture';
import { minimumNotchSectionMm, seamCornerIndices, seamEdgeStops } from './seam-span';
import { previewShirtSeamSpan, shirtConstructionFeatures, shirtStitchingContour, type ShirtSeamSpan } from './sewing';

export type NotchSectionStop = { position: number; arc: number; notch: boolean };
type Piece = ShirtFixture['pieces'][number];
export type NotchDisplayOutline = (pieceId: string) => readonly ShirtPoint[] | undefined;

export function hitTestNotchOutline(
  event: Parameters<typeof hitTestAddPoint>[0],
  fixture: ShirtFixture,
  displayed: NotchDisplayOutline,
  snap: boolean,
  tolerance?: number,
) {
  const outlines = (target: SVGGElement) => {
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === target.dataset.cadZeroConnectPiece);
    if (!piece) return [];
    return [{ id: piece.pieceId, points: displayed(piece.pieceId) ?? piece.contours[0].vertices.map(({ pointMm }) => pointMm) }];
  };
  const found = hitTestAddPoint(event, fixture, [], { corners: snap, midpoints: snap, contours: outlines, tolerance });
  if (!found || !displayed(found.hit.piece.pieceId)) return found;
  const hit = found.hit;
  const ring = hit.piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const cut = closestOnPolyline(pointOnAddPointSpan(hit), ring, true);
  const a = ring[cut.seg]!, b = ring[(cut.seg + 1) % ring.length]!;
  return { ...found, hit: { ...hit, index: cut.seg, a, b, ratio: cut.t, length: Math.hypot(b.x - a.x, b.y - a.y) } };
}

export function sewingSectionStops(
  fixture: ShirtFixture,
  piece: Piece,
): readonly NotchSectionStop[] {
  const vertices = piece.contours[0].vertices;
  const ring = vertices.map(({ pointMm }) => pointMm);
  const features = shirtConstructionFeatures(fixture, piece.pieceId);
  const sewing = shirtStitchingContour(fixture, piece.pieceId);
  const epsilon = 1e-8;
  const notches = (features?.notches ?? []).flatMap((notch) => {
    const at = notch.seamSourceAt ?? notch.at;
    const cut = closestOnPolyline(at, ring, true);
    if (cut.d > 0.75 && (!sewing || closestOnPolyline(at, sewing, true).d > 0.75)) return [];
    const ratio = cut.t <= epsilon ? 0 : cut.t >= 1 - epsilon ? 1 : cut.t;
    const from = vertices[cut.seg]!.normalizedArc;
    const to = vertices[cut.seg + 1]?.normalizedArc ?? 1;
    return [
      {
        position: (cut.seg + ratio) % vertices.length,
        arc: (from + (to - from) * ratio) % 1,
        notch: true,
      },
    ];
  });
  const corners = seamCornerIndices(ring);
  const cornerStops = corners.length + notches.length >= 2 ? corners : seamEdgeStops(piece);
  const stops = cornerStops.map(
    (position): NotchSectionStop => ({
      position,
      arc: vertices[position]!.normalizedArc,
      notch: false,
    }),
  );
  for (const mark of notches.sort((a, b) => a.arc - b.arc)) {
    const duplicate = stops.find((stop) => {
      const gap = Math.abs(mark.arc - stop.arc);
      return Math.min(gap, 1 - gap) * piece.total < minimumNotchSectionMm;
    });
    if (!duplicate) stops.push(mark);
    else if (!duplicate.notch && duplicate.position === mark.position) duplicate.notch = true;
  }
  if (stops.length < 2)
    return seamEdgeStops(piece).map((position) => ({
      position,
      arc: vertices[position]!.normalizedArc,
      notch: stops[0]?.position === position,
    }));
  return stops.sort((a, b) => a.arc - b.arc);
}

export function validateNotchSection(fixture: ShirtFixture, span: ShirtSeamSpan) {
  const sewing = previewShirtSeamSpan(fixture, span, 'sewing');
  if (!sewing || sewing.lengthMm < minimumNotchSectionMm)
    throw new Error('This section is too short on the sewing line. Choose a longer section.');
}

export function sectionAround(stops: readonly NotchSectionStop[], station: number) {
  if (stops.length < 2) return;
  const index = stops.findLastIndex(({ arc }) => arc <= station);
  const before = stops[index < 0 ? stops.length - 1 : index]!;
  const after = stops[(index + 1) % stops.length]!;
  const wraps = after.arc <= before.arc;
  const arc = station < before.arc ? station + 1 : station;
  const middle = (before.arc + after.arc + Number(wraps)) / 2;
  return { before, after, wraps, forward: arc <= middle };
}

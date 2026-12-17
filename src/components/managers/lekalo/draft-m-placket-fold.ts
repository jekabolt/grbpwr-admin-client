import { fastenerPoint } from './fasteners';
import assembly from './assembly.json';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { shirtStitchingContour } from './sewing';
import { draftMWorkspaceSha256 } from './shirt-m-notch-data';

export function draftMPlacketFold(fixture: ShirtFixture, pieceId: string): ShirtPoint[] {
  if (fixture.sha256 !== draftMWorkspaceSha256 || fixture.authoredHems?.has(pieceId)) return [];
  const piece = fixture.pieces.find((value) => value.pieceId === pieceId);
  const contour = shirtStitchingContour(fixture, pieceId);
  if (!piece || !contour) return [];
  const role = fixture.pieceDisplayNames.get(pieceId) ?? piece.block;
  const { button, hole } = assembly.panelLayout.buttonRow;
  if (role !== button && role !== hole) return [];
  const { maxDriftMm, minOffsetMm, maxOffsetMm, stepMm } = assembly.patternViews.placket;
  const stations = (fixture.authoredFasteners ?? []).flatMap(({ a, b }) =>
    [a, b].filter((side) => side.pieceId === pieceId).map((side) => fastenerPoint(fixture, side)),
  );
  if (stations.length < 2) return [];
  const centerX = stations.reduce((sum, point) => sum + point.x, 0) / stations.length;
  const low = Math.min(...stations.map(({ y }) => y));
  const high = Math.max(...stations.map(({ y }) => y));
  const outward = Math.sign(centerX - piece.sourceCenterMm.x);
  const line = contour.find((a, index) => {
    const b = contour[(index + 1) % contour.length]!;
    const widthA = outward * (a.x - centerX);
    const widthB = outward * (b.x - centerX);
    return (
      Math.min(a.y, b.y) <= low &&
      Math.max(a.y, b.y) >= high &&
      Math.abs(a.x - b.x) < maxDriftMm &&
      Math.min(widthA, widthB) >= minOffsetMm &&
      Math.max(widthA, widthB) <= maxOffsetMm
    );
  });
  if (!line) return [];
  const end = contour[(contour.indexOf(line) + 1) % contour.length]!;
  const count = Math.ceil(Math.hypot(end.x - line.x, end.y - line.y) / stepMm);
  return Array.from({ length: count + 1 }, (_, index) => ({
    x: line.x + ((end.x - line.x) * index) / count,
    y: line.y + ((end.y - line.y) * index) / count,
  }));
}

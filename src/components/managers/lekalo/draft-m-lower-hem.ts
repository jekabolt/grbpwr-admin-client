import { simplify } from 'lib/pattern-import/write/geom';
import assembly from './assembly.json';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { draftMWorkspaceSha256 } from './shirt-m-notch-data';
import { shirtStitchingContour } from './sewing';

const { riseMm, stepMm, simplifyMm } = assembly.patternViews.hem;
const hems = new Map(Object.entries(riseMm));

export function draftMLowerHem(fixture: ShirtFixture, pieceId: string): ShirtPoint[] {
  if (fixture.sha256 !== draftMWorkspaceSha256 || fixture.authoredHems?.has(pieceId)) return [];
  const piece = fixture.pieces.find((candidate) => candidate.pieceId === pieceId);
  const role = piece && (fixture.pieceDisplayNames.get(pieceId) ?? piece.block);
  if (!role || !hems.has(role)) return [];
  const contour = shirtStitchingContour(fixture, pieceId);
  if (!contour?.length) return [];
  const lower = Math.min(...contour.map(({ y }) => y));
  // The sewn back hem has two sloping wings. Cuffs and fronts have a nearly level
  // lower run in the same authored sewing contour.
  const limit = lower + hems.get(role)!;
  const first = contour.findIndex(({ y }, i) => y <= limit && contour.at(i - 1)!.y > limit);
  if (first < 0) return [];
  const ordered = [...contour.slice(first), ...contour.slice(0, first)];
  const stop = ordered.findIndex(({ y }) => y > limit);
  if (stop < 2) return [];
  const run = simplify(ordered.slice(0, stop), false, simplifyMm);
  const stations: ShirtPoint[] = [run[0]!];
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1]!,
      b = run[i]!;
    const count = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / stepMm);
    for (let j = 1; j <= count; j++) {
      stations.push({ x: a.x + ((b.x - a.x) * j) / count, y: a.y + ((b.y - a.y) * j) / count });
    }
  }
  return stations;
}

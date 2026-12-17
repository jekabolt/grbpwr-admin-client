import { signedArea } from 'lib/grade-map/geom';
import assembly from './assembly.json';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { seamChains } from './seam-chain';
import {
  shirtConstructionFeatures,
  shirtSeamCheckGeometry,
  shirtStitchingContour,
  shirtUnverifiedStitchPieces,
} from './sewing';

export type BackWidthDraft = { level: string; height: string; change: string };
export type BackWidthSection = {
  width: number;
  ends: readonly [ShirtPoint, ShirtPoint];
};
type BackWidthFrame = {
  pieceId: string;
  along: (point: ShirtPoint) => number;
  across: (point: ShirtPoint) => number;
  horizontal: ShirtPoint;
  top: number;
  bottom: number;
  stitch: readonly ShirtPoint[];
};
type BackWidthZone = {
  level: number;
  height: number;
  center: number;
  section: BackWidthSection;
  boundaryLines: readonly (readonly [ShirtPoint, ShirtPoint])[];
};

const reference = assembly.patternViews;
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
const interpolate = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const draftEpsilon = 1e-6;

export function localBackPiece(fixture: ShirtFixture) {
  const yoke = fixture.seams.find(({ id }) => id === reference.yokeSeam);
  return (
    yoke &&
    seamChains(yoke)
      .flat()
      .find(({ pieceId }) => pieceId === reference.back)?.pieceId
  );
}

export function readBackWidthFrame(fixture: ShirtFixture): BackWidthFrame {
  const pieceId = localBackPiece(fixture);
  const piece = fixture.pieces.find((value) => value.pieceId === pieceId);
  const yoke = fixture.seams.find(({ id }) => id === reference.yokeSeam);
  const yokeSide =
    yoke &&
    seamChains(yoke)
      .flat()
      .find((side) => side.pieceId === pieceId);
  const yokeStitch =
    yoke &&
    shirtSeamCheckGeometry(fixture, yoke)
      ?.sides.flat()
      .find((side) => side.pieceId === pieceId);
  if (
    !piece ||
    !yoke ||
    !yokeSide ||
    !yokeStitch ||
    shirtUnverifiedStitchPieces(fixture, yoke).length
  )
    throw new Error('Verify the back yoke seam to define the fixed top of this adjustment.');

  const grain = shirtConstructionFeatures(fixture, piece.pieceId)?.grain;
  const direction = grain ? { x: grain.b.x - grain.a.x, y: grain.b.y - grain.a.y } : { x: 0, y: 1 };
  const norm = Math.hypot(direction.x, direction.y);
  if (norm < draftEpsilon) throw new Error('Set a grain direction on the back.');
  const yokeMid = yokeSide.samples[Math.floor(yokeSide.samples.length / 2)]!;
  const sign =
    Math.sign(
      dot(
        { x: yokeMid.x - piece.sourceCenterMm.x, y: yokeMid.y - piece.sourceCenterMm.y },
        direction,
      ),
    ) || 1;
  const vertical = { x: (sign * direction.x) / norm, y: (sign * direction.y) / norm };
  const horizontal = { x: vertical.y, y: -vertical.x };
  const along = (point: ShirtPoint) => dot(point, vertical);
  const across = (point: ShirtPoint) => dot(point, horizontal);
  const ring = piece.contours[0].vertices;
  const hemCorners = reference.sideSeams.flatMap((sideId) => {
    const seam = fixture.seams.find(({ id }) => id === sideId);
    const side =
      seam &&
      seamChains(seam)
        .flat()
        .find((part) => part.pieceId === pieceId);
    if (!side) return [];
    const lowerAtStart = along(side.samples[0]!) < along(side.samples.at(-1)!);
    return [side.vertexIds[lowerAtStart ? 0 : side.vertexIds.length - 1]!];
  });
  const a = ring.findIndex(({ vertexId }) => vertexId === hemCorners[0]);
  const b = ring.findIndex(({ vertexId }) => vertexId === hemCorners[1]);
  if (hemCorners.length !== 2 || a < 0 || b < 0 || a === b)
    throw new Error('Verify both side seams to define the fixed hem.');
  const first = Math.min(a, b),
    last = Math.max(a, b);
  const inner = ring.slice(first, last + 1);
  const outer = [...ring.slice(last), ...ring.slice(0, first + 1)];
  const highest = (path: typeof inner) => Math.max(...path.map(({ pointMm }) => along(pointMm)));
  const top = Math.min(...[...yokeSide.samples, ...yokeStitch.samples].map(along));
  const bottom = Math.min(highest(inner), highest(outer));
  if (top - bottom < 50) throw new Error('The free area between the yoke and hem is too short.');
  return {
    along,
    across,
    horizontal,
    top,
    bottom,
    pieceId: piece.pieceId,
    stitch: shirtStitchingContour(fixture, piece.pieceId) ?? ring.map(({ pointMm }) => pointMm),
  };
}

export function backWidthSection(frame: BackWidthFrame, at: number): BackWidthSection {
  const points = frame.stitch
    .flatMap((a, i) => {
      const b = frame.stitch[(i + 1) % frame.stitch.length]!;
      const start = frame.along(a),
        end = frame.along(b);
      if (start <= at === end <= at) return [];
      return [interpolate(a, b, (at - start) / (end - start))];
    })
    .sort((a, b) => frame.across(a) - frame.across(b));
  if (points.length !== 2)
    throw new Error('Choose a level that crosses a single span of the back.');
  const ends = [points[0]!, points[1]!] as const;
  return { width: frame.across(ends[1]) - frame.across(ends[0]), ends };
}

export function backWidthDefaults(frame: BackWidthFrame): BackWidthDraft {
  const height = Math.min(120, Math.floor((frame.top - frame.bottom) / 2));
  return { level: String(height / 2 + 25), height: String(height), change: '0' };
}

export function backWidthZone(frame: BackWidthFrame, draft: BackWidthDraft): BackWidthZone {
  const level = Number(draft.level),
    height = Number(draft.height);
  if (
    [draft.level, draft.height].some((value) => !value.trim()) ||
    !Number.isFinite(level) ||
    !Number.isFinite(height) ||
    height < 20
  )
    throw new Error('Enter a level and an area height of at least 20 mm.');
  const center = frame.top - level;
  const upper = center + height / 2,
    lower = center - height / 2;
  if (upper > frame.top - 1 || lower < frame.bottom + 1)
    throw new Error('Keep the adjustment area between the yoke and the hem.');
  const section = backWidthSection(frame, center);
  const boundaryLines = [upper, lower].map((at) => backWidthSection(frame, at).ends);
  return { level, height, center, section, boundaryLines };
}

export function planLocalBackWidth(frame: BackWidthFrame, zone: BackWidthZone, change: number) {
  if (!Number.isFinite(change)) throw new Error('Enter a signed width change in millimetres.');
  if (Math.abs(change) > Math.min(zone.height / 2, zone.section.width / 4))
    throw new Error('Use a smaller change or a taller area to keep the side curves smooth.');
  const axis = (frame.across(zone.section.ends[0]) + frame.across(zone.section.ends[1])) / 2;
  const map = (point: ShirtPoint) => {
    const distance = Math.abs(frame.along(point) - zone.center) / (zone.height / 2);
    if (distance >= 1 - draftEpsilon || !change) return point;
    const weight = (1 - distance * distance) ** 2;
    const move = ((frame.across(point) - axis) * weight * change) / zone.section.width;
    return { x: point.x + frame.horizontal.x * move, y: point.y + frame.horizontal.y * move };
  };

  const steps = Math.ceil(zone.height / 8);
  const levels = Array.from(
    new Set([
      zone.center,
      ...Array.from(
        { length: steps + 1 },
        (_, index) => zone.center + zone.height * (index / steps - 0.5),
      ),
    ]),
  ).sort((a, b) => a - b);
  const stations = (vertices: WidthStations) =>
    sampleWidthStations(vertices, frame.along, levels, map);

  return { map, stations };
}

type WidthStations = readonly { vertexId: string; pointMm: ShirtPoint }[];

export function sampleWidthStations(
  vertices: WidthStations,
  along: (point: ShirtPoint) => number,
  levels: readonly number[],
  map: (point: ShirtPoint) => ShirtPoint,
) {
  return vertices.flatMap(({ vertexId, pointMm: a }, i) => {
    const b = vertices[(i + 1) % vertices.length]!.pointMm;
    const ya = along(a),
      yb = along(b);
    const positions =
      Math.abs(yb - ya) <= draftEpsilon
        ? []
        : levels
            .map((y) => (y - ya) / (yb - ya))
            .filter((t) => t > draftEpsilon && t < 1 - draftEpsilon)
            .sort((x, y) => x - y);
    return [
      { point: map(a), source: a, vertexId },
      ...positions.map((t) => {
        const source = interpolate(a, b, t);
        return { point: map(source), source, vertexId: undefined };
      }),
    ];
  });
}

export function backWidthArea(points: readonly ShirtPoint[]) {
  return Math.abs(signedArea(points)) / 100;
}

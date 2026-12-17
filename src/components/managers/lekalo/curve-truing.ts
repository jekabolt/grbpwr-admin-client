import { dist, mod, pathOf, pointAt, project, type Path } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import {
  shirtSeamCheckGeometry,
  shirtStitchingContour,
  shirtUnverifiedStitchPieces,
} from './sewing';
import { sampleWorkspaceCubic } from './workspace-pieces';

export type TrueSeamEnd = 'start' | 'end';
export type TrueTangentMode = 'blend' | 'keep-a' | 'keep-b';
export const trueCurveAngleTolerance = 0.25;

type BoundaryRole = 'cut-boundary' | 'sewing-boundary';
type CurveStation = {
  sourceIndex?: number;
  sourcePoint: ShirtPoint;
  point: ShirtPoint;
};

export type TrueCurveSide = {
  pieceId: string;
  role: BoundaryRole;
  anchor: ShirtPoint;
  tangent: ShirtPoint;
  before: readonly ShirtPoint[];
  after: readonly ShirtPoint[];
  alignedBefore: readonly ShirtPoint[];
  alignedAfter: readonly ShirtPoint[];
  alignedTangentBefore: ShirtPoint;
  alignedTangentAfter: ShirtPoint;
  stations?: readonly CurveStation[];
  reachMm: number;
};

type SeamCurve = {
  pieceId: string;
  role: BoundaryRole;
  rim: Path;
  arc: number;
  anchor: ShirtPoint;
  travel: number;
  along: ShirtPoint;
  across: ShirtPoint;
  outgoing: ShirtPoint;
};

const subtract = (a: ShirtPoint, b: ShirtPoint): ShirtPoint => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
const offset = (a: ShirtPoint, dir: ShirtPoint, amount: number): ShirtPoint => ({
  x: a.x + dir.x * amount,
  y: a.y + dir.y * amount,
});

function unit(p: ShirtPoint) {
  const size = Math.hypot(p.x, p.y);
  if (size < 1e-8) throw new Error('The contour needs two distinct points here.');
  return { x: p.x / size, y: p.y / size };
}

function chart(side: SeamCurve, vector: ShirtPoint) {
  return { x: dot(vector, side.along), y: dot(vector, side.across) };
}

function fromChart(side: SeamCurve, vector: ShirtPoint) {
  return offset(offset({ x: 0, y: 0 }, side.along, vector.x), side.across, vector.y);
}

function turn(a: ShirtPoint, b: ShirtPoint) {
  return (Math.atan2(Math.abs(a.x * b.y - a.y * b.x), dot(a, b)) * 180) / Math.PI;
}

export function canTrueShirtSeam(seam: ShirtSeam) {
  return (
    seam.sideA.pieceId !== seam.sideB.pieceId &&
    !seam.sideATail?.length &&
    !seam.sideBTail?.length &&
    seam.stitchOn !== 'cut' &&
    !seam.zipper &&
    !seam.id.startsWith('layer:')
  );
}

function readSeamCurve(
  fixture: ShirtFixture,
  side: ShirtSide,
  fromLast: boolean,
  sideSign: number,
): SeamCurve {
  const table = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === side.pieceId);
  const sewing = shirtStitchingContour(fixture, side.pieceId);
  const role = sewing ? 'sewing-boundary' : 'cut-boundary';
  const contour = table?.contours.find((item) => item.role === role);
  const vertices = contour?.vertices.map(({ pointMm }) => pointMm);
  if (
    !vertices?.length ||
    (sewing &&
      (sewing.length !== vertices.length ||
        sewing.some((point, index) => dist(point, vertices[index]!) > 0.001)))
  )
    throw new Error('Choose a seam with editable stitching boundaries on both pieces.');

  const perimeter = pathOf([...vertices, vertices[0]!], false);
  if (!perimeter || perimeter.pts.length !== vertices.length + 1)
    throw new Error('A stitching boundary contains coincident points.');
  // The open path preserves the source contour's station order and winding.
  const rim: Path = { ...perimeter, closed: true, pts: vertices };
  const chain = pathOf(fromLast ? [...side.samples].reverse() : side.samples, false);
  if (!chain || chain.total < 3) throw new Error('This seam end is too short to align.');

  const picked = project(rim, pointAt(chain, 0));
  const inside = project(rim, pointAt(chain, Math.min(2, chain.total / 4)));
  if (picked.d > 0.1 || inside.d > 0.2)
    throw new Error('The seam end could not be located on its stitching boundary.');
  const directionIntoSeam = mod(inside.s - picked.s, rim.total);
  const travel = directionIntoSeam < rim.total / 2 ? -1 : 1;
  if (Math.min(directionIntoSeam, rim.total - directionIntoSeam) < 0.05)
    throw new Error('The other edge at this seam end is ambiguous.');

  const anchor = pointAt(rim, picked.s);
  const along = unit(subtract(pointAt(chain, Math.min(1, chain.total / 6)), anchor));
  const outgoing = unit(subtract(pointAt(rim, picked.s + travel * 0.12), anchor));
  const normal = { x: -along.y, y: along.x };
  const wing = dot(outgoing, normal);
  if (Math.abs(wing) < 0.08)
    throw new Error('Choose an end where the seam meets a separate curve.');
  const flip = sideSign * Math.sign(wing);
  return {
    pieceId: side.pieceId,
    role,
    rim,
    arc: picked.s,
    anchor,
    travel,
    along,
    across: { x: normal.x * flip, y: normal.y * flip },
    outgoing,
  };
}

function seamCurves(fixture: ShirtFixture, seam: ShirtSeam, end: TrueSeamEnd) {
  if (!canTrueShirtSeam(seam))
    throw new Error('Choose a stitching seam between two separate pieces.');
  if (shirtUnverifiedStitchPieces(fixture, seam).length)
    throw new Error('Verify both stitching boundaries in Check lengths first.');
  const geometry = shirtSeamCheckGeometry(fixture, seam);
  const a = geometry?.sides[0][0];
  const b = geometry?.sides[1][0];
  if (!a || !b) throw new Error('The two stitching boundaries could not be resolved.');
  const lastA = (end === 'end') !== Boolean(a.walkBackward);
  const lastB = ((end === 'end') !== (seam.direction === 'reversed')) !== Boolean(b.walkBackward);
  return {
    a: readSeamCurve(fixture, a, lastA, -1),
    b: readSeamCurve(fixture, b, lastB, 1),
    lengths: geometry.lengths,
  };
}

export function measureTrueSeam(fixture: ShirtFixture, seam: ShirtSeam, end: TrueSeamEnd) {
  const { a, b, lengths } = seamCurves(fixture, seam, end);
  const tangentA = chart(a, a.outgoing);
  const tangentB = chart(b, b.outgoing);
  return { gapDegrees: turn({ x: -tangentA.x, y: -tangentA.y }, tangentB), lengths };
}

function arcFrom(side: SeamCurve, distance: number) {
  return mod(side.arc + side.travel * distance, side.rim.total);
}

function distanceOnCurve(side: SeamCurve, arc: number) {
  return mod((arc - side.arc) * side.travel, side.rim.total);
}

function availableReach(side: SeamCurve, desired: number) {
  let reach = Math.min(desired, side.rim.total / 8);
  for (const arc of side.rim.cum.slice(0, -1)) {
    const distance = distanceOnCurve(side, arc);
    if (distance < 1 || distance >= reach) continue;
    const at = pointAt(side.rim, arc);
    const before = subtract(at, pointAt(side.rim, arc - side.travel * 0.05));
    const after = subtract(pointAt(side.rim, arc + side.travel * 0.05), at);
    if (turn(before, after) > 40) reach = distance;
  }
  return reach;
}

function endPatch(
  side: SeamCurve,
  tangent: ShirtPoint,
  desired: number,
  retained: boolean,
): TrueCurveSide {
  const { rim, anchor } = side;
  const reach = availableReach(side, desired);
  if (reach < 2)
    throw new Error('There is too little space beside one seam end to blend its curve.');
  const supportArc = arcFrom(side, reach);
  const support = pointAt(rim, supportArc);
  const supportTangent = unit(subtract(pointAt(rim, supportArc + side.travel * 0.06), support));
  const radius = dist(anchor, support) / 3;
  const first = offset(anchor, tangent, radius);
  const last = offset(support, supportTangent, -radius);
  const at = (distance: number) => pointAt(rim, arcFrom(side, distance));
  const curve = (distance: number) =>
    retained ? at(distance) : sampleWorkspaceCubic(anchor, first, last, support, distance / reach);
  const steps = Math.ceil(reach / 0.35);
  const distances = [
    0,
    0.04,
    ...Array.from({ length: steps }, (_, i) => ((i + 1) * reach) / steps),
  ];
  const before = distances.map(at);
  const after = distances.map(curve);
  const frame = (point: ShirtPoint) => chart(side, subtract(point, anchor));
  if (retained)
    return {
      pieceId: side.pieceId,
      role: side.role,
      anchor,
      tangent: side.outgoing,
      before,
      after,
      alignedBefore: before.map(frame),
      alignedAfter: after.map(frame),
      alignedTangentBefore: chart(side, side.outgoing),
      alignedTangentAfter: chart(side, side.outgoing),
      reachMm: reach,
    };

  const stations = rim.cum.slice(0, -1).map((arc, sourceIndex) => {
    const sourcePoint = rim.pts[sourceIndex]!;
    const distance = distanceOnCurve(side, arc);
    const point = distance > 1e-6 && distance < reach - 1e-6 ? curve(distance) : sourcePoint;
    return { arc, sourceIndex, sourcePoint, point };
  });
  const samples = distances.map((distance) => {
    const arc = arcFrom(side, distance);
    return { arc, sourceIndex: undefined, sourcePoint: at(distance), point: curve(distance) };
  });
  const inserted = samples.filter(({ arc }) =>
    stations.every((station) => {
      const distance = Math.abs(station.arc - arc);
      return Math.min(distance, rim.total - distance) > 0.008;
    }),
  );
  return {
    pieceId: side.pieceId,
    role: side.role,
    anchor,
    tangent,
    before,
    after,
    alignedBefore: before.map(frame),
    alignedAfter: after.map(frame),
    alignedTangentBefore: chart(side, side.outgoing),
    alignedTangentAfter: chart(side, tangent),
    stations: [...stations, ...inserted].sort((a, b) => a.arc - b.arc),
    reachMm: reach,
  };
}

export function describeTrueCurveEnds(fixture: ShirtFixture, seam: ShirtSeam) {
  const relevant = fixture.seams.filter(
    ({ id, name }) => id !== seam.id && /neckline|armhole/i.test(name),
  );
  const neighbors = relevant.flatMap((entry) => {
    const geometry = shirtSeamCheckGeometry(fixture, entry);
    return (
      geometry?.sides.flat().map((side) => ({
        pieceId: side.pieceId,
        points: [side.samples[0]!, side.samples.at(-1)!],
        label: /neckline/i.test(entry.name) ? 'Neckline' : 'Armhole',
      })) ?? []
    );
  });
  const label = (end: TrueSeamEnd) => {
    const fallback = end === 'start' ? 'Start of seam' : 'End of seam';
    try {
      const { a, b } = seamCurves(fixture, seam, end);
      let nearest = 3;
      let feature = '';
      for (const curve of [a, b]) {
        for (const neighbor of neighbors) {
          if (neighbor.pieceId !== curve.pieceId) continue;
          for (const point of neighbor.points) {
            const gap = dist(point, curve.anchor);
            if (gap >= nearest) continue;
            nearest = gap;
            feature = neighbor.label;
          }
        }
      }
      return feature ? feature + ' · ' + (end === 'start' ? 'start' : 'end') : fallback;
    } catch {
      return fallback;
    }
  };
  return { start: label('start'), end: label('end') };
}

export function inspectTrueCurve(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  end: TrueSeamEnd,
  reachMm: number,
) {
  const { a, b, lengths } = seamCurves(fixture, seam, end);
  const ahead = chart(a, a.outgoing);
  const gapDegrees = turn({ x: -ahead.x, y: -ahead.y }, chart(b, b.outgoing));
  const reach = Number.isFinite(reachMm) && reachMm >= 2 && reachMm <= 100 ? reachMm : 25;
  return {
    gapDegrees,
    afterDegrees: gapDegrees,
    lengths,
    sides: [endPatch(a, a.outgoing, reach, true), endPatch(b, b.outgoing, reach, true)] as const,
  };
}

export function planTrueCurve(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  end: TrueSeamEnd,
  mode: TrueTangentMode,
  reachMm: number,
) {
  if (!Number.isFinite(reachMm) || reachMm < 2 || reachMm > 100)
    throw new Error('Enter a blend length from 2 to 100 mm.');
  const { a, b, lengths } = seamCurves(fixture, seam, end);
  const awayA = chart(a, a.outgoing);
  const towardA = { x: -awayA.x, y: -awayA.y };
  const awayB = chart(b, b.outgoing);
  const gapDegrees = turn(towardA, awayB);
  if (gapDegrees > 120) throw new Error('This join is too sharp to true with a local blend.');
  const tangent =
    mode === 'keep-a' ? towardA : mode === 'keep-b' ? awayB : unit(offset(towardA, awayB, 1));
  return {
    gapDegrees,
    lengths,
    sides: [
      endPatch(a, fromChart(a, { x: -tangent.x, y: -tangent.y }), reachMm, mode === 'keep-a'),
      endPatch(b, fromChart(b, tangent), reachMm, mode === 'keep-b'),
    ] as const,
  };
}

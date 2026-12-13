import { edgeRunsOf } from 'lib/fusing-dxf/edge-runs';
import { dist, distanceToPolyline, pathOf, pointAt, project } from 'lib/grade-map/geom';
import assembly from './assembly.json';
import { foldedCourses } from './seam-course-measurements';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import {
  shirtConstructionFeatures,
  shirtSeamCheckGeometry,
  shirtStitchingContour,
  shirtUnverifiedStitchPieces,
} from './sewing';

type Piece = ShirtFixture['pieces'][number];
export type BalanceAnchor = 'neck' | 'armhole';
export type BalanceTarget = 'both' | 'front' | 'back';

type BalanceSide = Readonly<{
  pieceId: string;
  shoulder: readonly ShirtPoint[];
  neckline: readonly ShirtPoint[];
  cutEnds: readonly [string, string];
  basePoints: readonly [ShirtPoint, ShirtPoint];
  neckFirst: boolean;
  up: ShirtPoint;
  dropMm: number;
  slope: number;
  seamMm: number;
  necklineMm: number;
  armholeMm?: number;
  hemMm?: number;
  shoulderToHemMm?: number;
}>;

export type ShoulderBalance = Readonly<{
  front: BalanceSide;
  back: BalanceSide;
  facing?: { seam: ShirtSeam; pieceId: string };
  frontMinusBackMm?: number;
}>;

export type ShoulderMove = {
  pieceId: string;
  vertexId: string;
  fixedVertexId: string;
  dx: number;
  dy: number;
  radius: number;
};

const labels = new Map(assembly.seams.map(({ id, label }) => [id, label]));
const knownLabel = ({ id, name }: ShirtSeam) => labels.get(id) ?? name;
const sub = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
const cross = (a: ShirtPoint, b: ShirtPoint) => a.x * b.y - a.y * b.x;
const scale = (point: ShirtPoint, by: number) => ({ x: point.x * by, y: point.y * by });
const add = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x + b.x, y: a.y + b.y });

export function balanceShoulders(fixture: ShirtFixture) {
  return fixture.seams.filter(
    (seam) =>
      /^(Right|Left) shoulder$/i.test(knownLabel(seam)) &&
      seam.sideA.pieceId !== seam.sideB.pieceId &&
      !seam.sideATail?.length &&
      !seam.sideBTail?.length,
  );
}

function sewingSide(fixture: ShirtFixture, seam: ShirtSeam, pieceId: string) {
  if (shirtUnverifiedStitchPieces(fixture, seam).length) return;
  return shirtSeamCheckGeometry(fixture, seam)
    ?.sides.flat()
    .find((side) => side.pieceId === pieceId);
}

function associatedSeam(fixture: ShirtFixture, pieceId: string, match: RegExp) {
  return fixture.seams.find(
    (seam) =>
      match.test(knownLabel(seam)) &&
      [seam.sideA, seam.sideB].some((side) => side.pieceId === pieceId),
  );
}

function upAlongGrain(fixture: ShirtFixture, piece: Piece, high: ShirtPoint) {
  const grain = shirtConstructionFeatures(fixture, piece.pieceId)?.grain;
  const direction = grain ? sub(grain.b, grain.a) : { x: 0, y: 1 };
  const norm = Math.hypot(direction.x, direction.y);
  if (norm < 1e-8) return { x: 0, y: 1 };
  const hand = dot(sub(high, piece.sourceCenterMm), direction) < 0 ? -1 : 1;
  return scale(direction, hand / norm);
}

function downToLine(
  origin: ShirtPoint,
  up: ShirtPoint,
  points: readonly ShirtPoint[],
  closed: boolean,
) {
  const down = scale(up, -1);
  let result: { at: ShirtPoint; mm: number; segment: number } | undefined;
  for (let index = 0; index < points.length - (closed ? 0 : 1); index++) {
    const a = points[index]!;
    const b = points[(index + 1) % points.length]!;
    const edge = sub(b, a);
    const denominator = cross(down, edge);
    if (Math.abs(denominator) < 1e-8) continue;
    const relative = sub(a, origin);
    const fraction = cross(relative, down) / denominator;
    const mm = cross(relative, edge) / denominator;
    if (fraction < -1e-8 || fraction > 1 + 1e-8 || mm <= 1 || (result && result.mm > mm)) continue;
    result = { at: add(origin, scale(down, mm)), mm, segment: index };
  }
  return result;
}

function hem(fixture: ShirtFixture, piece: Piece, origin: ShirtPoint, up: ShirtPoint) {
  const rim =
    shirtStitchingContour(fixture, piece.pieceId) ??
    piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const hit = downToLine(origin, up, rim, true);
  if (!hit) return;
  return {
    heightMm: hit.mm,
    hemMm: edgeRunsOf(rim).find(({ segmentIndices }) => segmentIndices.includes(hit.segment))
      ?.length,
  };
}

function shoulderSide(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  cut: ShirtSide,
  role: 'front' | 'back',
  armholePieces: readonly string[],
  armholePrefix: string,
) {
  const pieceId = cut.pieceId;
  const piece = fixture.pieces.find((value) => value.pieceId === pieceId);
  const rawNeckline = associatedSeam(fixture, pieceId, /^Neckline\b/i);
  const necklineCut =
    rawNeckline && [rawNeckline.sideA, rawNeckline.sideB].find((side) => side.pieceId === pieceId);
  const neckline = rawNeckline && sewingSide(fixture, rawNeckline, pieceId);
  const shoulder = sewingSide(fixture, seam, pieceId);
  if (!piece || !shoulder || !necklineCut || !neckline || cut.samples.length < 2)
    throw new Error('Verify the shoulder and neckline sewing lines first.');

  const first = cut.samples[0]!;
  const last = cut.samples.at(-1)!;
  const firstGap = distanceToPolyline(first, necklineCut.samples, false);
  const lastGap = distanceToPolyline(last, necklineCut.samples, false);
  if (Math.min(firstGap, lastGap) > 2 || Math.abs(firstGap - lastGap) < 2)
    throw new Error('The neck end of this shoulder could not be identified.');
  const neckFirst = firstGap < lastGap;
  const cutEnds = [cut.vertexIds[0]!, cut.vertexIds.at(-1)!] as const;
  const baseRing = piece.contours[0].vertices;
  const firstBase = baseRing.find(({ vertexId }) => vertexId === cutEnds[0])?.pointMm;
  const lastBase = baseRing.find(({ vertexId }) => vertexId === cutEnds[1])?.pointMm;
  if (!firstBase || !lastBase) throw new Error('The base shoulder points could not be located.');
  const path = neckFirst ? shoulder.samples : [...shoulder.samples].reverse();
  const neck = path[0]!;
  const outer = path.at(-1)!;
  const span = sub(neck, outer);
  const up = upAlongGrain(fixture, piece, neck);
  const dropMm = dot(span, up);
  const armhole = fixture.seams
    .filter((operation) =>
      knownLabel(operation).toLowerCase().startsWith(armholePrefix.toLowerCase()),
    )
    .flatMap((operation) =>
      armholePieces.flatMap((id) => {
        const row = sewingSide(fixture, operation, id);
        return row ? [row.lengthMm] : [];
      }),
    );
  const frontHem = role === 'front' ? hem(fixture, piece, neck, up) : undefined;

  return {
    pieceId,
    shoulder: path,
    neckline: neckline.samples,
    up,
    neckFirst,
    cutEnds,
    basePoints: neckFirst ? ([firstBase, lastBase] as const) : ([lastBase, firstBase] as const),
    dropMm,
    slope: (Math.atan2(dropMm, Math.abs(cross(span, up))) * 180) / Math.PI,
    seamMm: shoulder.lengthMm,
    necklineMm: neckline.lengthMm,
    armholeMm: armhole.length ? armhole.reduce((a, b) => a + b, 0) : undefined,
    hemMm: frontHem?.hemMm,
    shoulderToHemMm: frontHem?.heightMm,
  };
}

function backLength(fixture: ShirtFixture, shoulder: BalanceSide, join: ShirtSeam, back: Piece) {
  const yoke = sewingSide(fixture, join, shoulder.pieceId);
  const lower = sewingSide(fixture, join, back.pieceId);
  const ray = yoke && downToLine(shoulder.shoulder[0]!, shoulder.up, yoke.samples, false);
  const yokePath = yoke && pathOf(yoke.samples, false);
  if (!ray || !yokePath || !lower) return;
  const from = project(yokePath, ray.at).s;

  const pairs = foldedCourses(fixture).get(join.id)?.pairs;
  const sideA = join.sideA.pieceId === shoulder.pieceId;
  let backStart: ShirtPoint | undefined;
  if (pairs?.length) {
    const rows = pairs
      .map(({ a, b }) => ({
        at: project(yokePath, sideA ? a.point : b.point).s,
        back: sideA ? b.point : a.point,
      }))
      .sort((a, b) => a.at - b.at);
    const next = rows.findIndex(({ at }) => at >= from);
    const a = rows[Math.max(0, next - 1)];
    const b = rows[next];
    backStart =
      a && b && b.at > a.at
        ? add(a.back, scale(sub(b.back, a.back), (from - a.at) / (b.at - a.at)))
        : b?.back ?? rows.at(-1)?.back;
  } else {
    const lowerPath = pathOf(lower.samples, false);
    const fraction = from / yokePath.total;
    if (lowerPath)
      backStart = pointAt(
        lowerPath,
        lowerPath.total * (join.direction === 'reversed' ? 1 - fraction : fraction),
      );
  }
  if (!backStart) return;
  const hit = hem(fixture, back, backStart, upAlongGrain(fixture, back, backStart));
  if (hit) return { hemMm: hit.hemMm, shoulderToHemMm: ray.mm + hit.heightMm };
}

export function readShoulderBalance(fixture: ShirtFixture, seam: ShirtSeam): ShoulderBalance {
  const side = /^left/i.test(knownLabel(seam)) ? 'L' : 'R';
  const yokeJoin = fixture.seams.find((operation) => knownLabel(operation) === 'Back yoke');
  const mainYoke =
    yokeJoin &&
    [seam.sideA, seam.sideB].find(
      ({ pieceId }) => pieceId === yokeJoin.sideA.pieceId || pieceId === yokeJoin.sideB.pieceId,
    );
  if (!mainYoke || !yokeJoin) throw new Error('The back yoke seam is missing.');
  const mainFront = seam.sideA.pieceId === mainYoke.pieceId ? seam.sideB : seam.sideA;
  const backId =
    yokeJoin.sideA.pieceId === mainYoke.pieceId ? yokeJoin.sideB.pieceId : yokeJoin.sideA.pieceId;
  const backPiece = fixture.pieces.find(({ pieceId }) => pieceId === backId);
  const front = shoulderSide(
    fixture,
    seam,
    mainFront,
    'front',
    [mainFront.pieceId],
    side + ' armhole',
  );
  const yoke = shoulderSide(
    fixture,
    seam,
    mainYoke,
    'back',
    [mainYoke.pieceId, backId],
    side + ' armhole',
  );
  const back = { ...yoke, ...(backPiece && backLength(fixture, yoke, yokeJoin, backPiece)) };
  const facingSeam = associatedSeam(
    fixture,
    yoke.pieceId,
    new RegExp('^Yoke facing ' + (side === 'L' ? 'left' : 'right') + ' shoulder$', 'i'),
  );
  const facing = facingSeam && {
    seam: facingSeam,
    pieceId:
      facingSeam.sideA.pieceId === yoke.pieceId
        ? facingSeam.sideB.pieceId
        : facingSeam.sideA.pieceId,
  };
  return {
    front,
    back,
    facing,
    frontMinusBackMm:
      front.shoulderToHemMm !== undefined && back.shoulderToHemMm !== undefined
        ? front.shoulderToHemMm - back.shoulderToHemMm
        : undefined,
  };
}

export function balanceShoulderMoves(
  data: ShoulderBalance,
  target: BalanceTarget,
  anchor: BalanceAnchor,
  lowerMm: number,
): ShoulderMove[] {
  if (!Number.isFinite(lowerMm)) throw new Error('Enter a shoulder move in millimeters.');
  const panels = target === 'both' ? [data.front, data.back] : [data[target]];
  const moves = panels.map((panel) => {
    const moveFirst = (anchor === 'armhole') === panel.neckFirst;
    const radius = dist(panel.shoulder[0]!, panel.shoulder.at(-1)!) * 0.55;
    if (Math.abs(lowerMm) * 2 > radius)
      throw new Error('Use a smaller move to keep the opposite end of the shoulder fixed.');
    const { x: dx, y: dy } = scale(panel.up, -lowerMm);
    return {
      pieceId: panel.pieceId,
      vertexId: panel.cutEnds[moveFirst ? 0 : 1],
      fixedVertexId: panel.cutEnds[moveFirst ? 1 : 0],
      dx,
      dy,
      radius,
    };
  });
  const yoke = moves.find(({ pieceId }) => pieceId === data.back.pieceId);
  if (yoke && data.facing) {
    const { seam, pieceId } = data.facing;
    const [main, lining] =
      seam.sideA.pieceId === pieceId ? [seam.sideB, seam.sideA] : [seam.sideA, seam.sideB];
    const mainFirst = main.vertexIds[0] === yoke.vertexId;
    if (!mainFirst && main.vertexIds.at(-1) !== yoke.vertexId)
      throw new Error('The matching yoke facing shoulder needs review first.');
    const first = mainFirst !== (seam.direction === 'reversed');
    moves.push({
      ...yoke,
      pieceId,
      vertexId: (first ? lining.vertexIds[0] : lining.vertexIds.at(-1))!,
      fixedVertexId: (first ? lining.vertexIds.at(-1) : lining.vertexIds[0])!,
    });
  }
  return moves;
}

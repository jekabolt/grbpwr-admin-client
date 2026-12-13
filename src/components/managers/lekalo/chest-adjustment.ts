import assembly from './assembly.json';
import { canonicalPlacketFasteners, fastenerPoint } from './fasteners';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { shirtSeamCheckGeometry, shirtStitchingContour } from './sewing';

export const chestPomId = 'shirt-pom-half-chest';
export const chestDropMm = 25.4;
const epsilon = 1e-6;
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
const minus = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const mix = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const average = (a: ShirtPoint, b: ShirtPoint) => mix(a, b, 0.5);

function unit(a: ShirtPoint) {
  const size = Math.hypot(a.x, a.y);
  if (size < epsilon) throw new Error('The shirt chest has no stable direction.');
  return { x: a.x / size, y: a.y / size };
}

const { sideSeams: sideIds, back: backId } = assembly.patternViews;

function chestSide(fixture: ShirtFixture, index: number, frontId: string) {
  const seam = fixture.seams.find(({ id }) => id === sideIds[index]);
  const geometry = seam && shirtSeamCheckGeometry(fixture, seam);
  const front = geometry?.sides.flat().find(({ pieceId }) => pieceId === frontId);
  const back = geometry?.sides.flat().find(({ pieceId }) => pieceId === backId);
  if (!front || !back) throw new Error('Verify both shirt side seams to measure the chest.');
  return { front: front.samples, back: back.samples };
}

function orderSide(side: readonly ShirtPoint[], up: ShirtPoint) {
  const start = side[0]!,
    end = side.at(-1)!;
  return dot(start, up) > dot(end, up)
    ? { underarm: start, hem: end, points: side }
    : { underarm: end, hem: start, points: [...side].reverse() };
}

function crossAt(points: readonly ShirtPoint[], up: ShirtPoint, level: number) {
  const at = points.flatMap((a, i) => {
    const b = points[i + 1];
    if (!b) return [];
    const start = dot(a, up),
      end = dot(b, up);
    if (start <= level === end <= level) return [];
    return [mix(a, b, (level - start) / (end - start))];
  });
  if (at.length !== 1) throw new Error('The chest line needs one crossing on each side seam.');
  return at[0]!;
}

type ChestFrame = {
  pieceId: string;
  ends: readonly [ShirtPoint, ShirtPoint];
  width: number;
  level: number;
  upper: number;
  lower: number;
  along: (point: ShirtPoint) => number;
  across: (point: ShirtPoint) => number;
  horizontal: ShirtPoint;
  centerRail?: (level: number) => number;
};

function makeFrame(
  pieceId: string,
  a: ShirtPoint,
  b: ShirtPoint,
  up: ShirtPoint,
  level: number,
  upper: number,
  hem: number,
  centerRail?: ChestFrame['centerRail'],
): ChestFrame {
  const horizontal = { x: up.y, y: -up.x };
  const lower = level - Math.min(120, (level - hem) * 0.55);
  const ends = [a, b] as const;
  const width = Math.abs(dot(minus(b, a), horizontal));
  if (width < 30 || upper - level < 10 || level - lower < 40)
    throw new Error('The shirt sides are too short or narrow for this chest adjustment.');
  return {
    pieceId,
    ends,
    width,
    level,
    upper,
    lower,
    horizontal,
    centerRail,
    along: (point) => dot(point, up),
    across: (point) => dot(point, horizontal),
  };
}

export function readShirtChest(fixture: ShirtFixture) {
  const placket = canonicalPlacketFasteners(fixture);
  const first = placket[0],
    last = placket.at(-1);
  if ((!fixture.canonicalShirt && !fixture.gradedShirt) || !first || !last || first === last)
    throw new Error(
      'The chest adjustment needs a shirt front with a center placket and two side seams.',
    );
  const front = (side: 'a' | 'b', index: number) => {
    const a = fastenerPoint(fixture, first[side]);
    const b = fastenerPoint(fixture, last[side]);
    const pieceId = first[side].pieceId;
    const seam = chestSide(fixture, index, pieceId);
    const up = unit(minus(a, b));
    const ordered = orderSide(seam.front, up);
    const top = dot(ordered.underarm, up);
    const level = top - chestDropMm;
    const sidePoint = crossAt(ordered.points, up, level);
    const railPoint = (height: number) => mix(a, b, (height - dot(a, up)) / dot(minus(b, a), up));
    const center = railPoint(level);
    const horizontal = { x: up.y, y: -up.x };
    const frame = makeFrame(
      pieceId,
      center,
      sidePoint,
      up,
      level,
      top,
      dot(ordered.hem, up),
      (height) => dot(railPoint(height), horizontal),
    );
    return { frame, back: seam.back };
  };
  const right = front('a', 0);
  const left = front('b', 1);
  const firstBack = orderSide(right.back, { x: 0, y: 1 });
  const lastBack = orderSide(left.back, { x: 0, y: 1 });
  const axis = unit(minus(lastBack.underarm, firstBack.underarm));
  const towardUnderarm = minus(
    average(firstBack.underarm, lastBack.underarm),
    average(firstBack.hem, lastBack.hem),
  );
  const normal = { x: -axis.y, y: axis.x };
  const sign = Math.sign(dot(towardUnderarm, normal)) || 1;
  const up = { x: normal.x * sign, y: normal.y * sign };
  const top = Math.min(dot(firstBack.underarm, up), dot(lastBack.underarm, up));
  const level = top - chestDropMm;
  const back = makeFrame(
    backId,
    crossAt(right.back, up, level),
    crossAt(left.back, up, level),
    up,
    level,
    top,
    Math.max(dot(firstBack.hem, up), dot(lastBack.hem, up)),
  );
  if (
    [right.frame, left.frame, back].some(({ pieceId }) => !shirtStitchingContour(fixture, pieceId))
  )
    throw new Error('Each chest panel needs a stitch outline.');
  return {
    front: (right.frame.width + left.frame.width) / 2,
    back: back.width / 2,
    frames: [right.frame, left.frame, back] as const,
  };
}

function smoothstep(t: number) {
  const weight = Math.max(0, Math.min(1, t));
  return weight * weight * (3 - 2 * weight);
}

export function planChestWidth(frame: ChestFrame, change: number) {
  if (!Number.isFinite(change) || Math.abs(change) > Math.min(55, frame.width * 0.2))
    throw new Error('Choose a smaller chest change for this panel.');
  const [a, b] = frame.ends;
  const center = frame.across(average(a, b));
  const sideSign = Math.sign(frame.across(b) - frame.across(a));
  const placketClearance = 20;
  const map = (point: ShirtPoint) => {
    const y = frame.along(point);
    if (y >= frame.upper || y <= frame.lower || !change) return point;
    const weight =
      y >= frame.level
        ? smoothstep((frame.upper - y) / (frame.upper - frame.level))
        : smoothstep((y - frame.lower) / (frame.level - frame.lower));
    const x = frame.across(point);
    const relative = frame.centerRail
      ? sideSign *
        Math.max(
          0,
          ((x - frame.centerRail(y)) * sideSign - placketClearance) /
            (frame.width - placketClearance),
        )
      : (x - center) / frame.width;
    const shift = relative * change * weight;
    return { x: point.x + frame.horizontal.x * shift, y: point.y + frame.horizontal.y * shift };
  };
  const levels = [
    ...Array.from(
      { length: 6 },
      (_, index) => frame.upper - ((frame.upper - frame.level) * index) / 5,
    ),
    ...Array.from(
      { length: 15 },
      (_, index) => frame.level - ((frame.level - frame.lower) * (index + 1)) / 15,
    ),
  ];
  return { map, levels, along: frame.along };
}

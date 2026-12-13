import {
  dist,
  lerp,
  mod,
  pathOf,
  pointAt,
  pointInRing,
  project,
  type Path,
} from 'lib/grade-map/geom';
import assembly from './assembly.json';
import { simplify } from 'lib/pattern-import/write/geom';
import { draftMLowerHem } from './draft-m-lower-hem';
import { edgeFinishCatalog } from './edge-finishing';
import { planAuthoredYoke } from './fashioncraft-authored-yoke';
import { reflectFold } from './fashioncraft-finished-return';
import { draftMPlacketFold } from './draft-m-placket-fold';
import { layerGuidePath } from './layer-guides';
import { indexPomSurface } from './pom-surface';
import { worldShirtSurfacePoint } from './surface-measurements';
import type { ShirtClothFrame } from './simulation';
import { canonicalPlacketMarks, effectiveShirtFasteners, fastenerPoint } from './fasteners';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { authoredFlatStitch, edgeFlatStitch } from './flat-stitch-notation';
import { seamFinishPresets, type SeamFinish } from './seam-finish';
import { shirtConstructionFeatures, shirtSeamDisplaySides, shirtStitchingContour } from './sewing';
import { shirtReferenceRoles, type ShirtReference } from './shirt-reference';
import type { FlatConstruction, FlatPath, ShirtFlats } from './tech-flats';

type P = ShirtPoint;
type BackFold = NonNullable<NonNullable<ReturnType<typeof planAuthoredYoke>>['finishedPattern']>;
const flatFeature = (points: Line, construction: FlatConstruction): FlatPath => ({
  kind: 'construction',
  points,
  construction,
});
type Line = readonly P[];
type Draw = (point: P) => P;
type Hand = -1 | 1;
type ProjectedPanel = { id: string; draw: Draw; onFace?: (point: P) => boolean };
type BodySide = {
  shoulder: Line;
  armhole: Line;
  side: Line;
  hem: Line;
  neck: Line;
  yokeAtArmhole?: P;
};
const first = (line: Line) => line[0]!;
const last = (line: Line) => line.at(-1)!;
const midpoint = (a: P, b: P) => lerp(a, b, 0.5);
const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;
const minus = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y });
const normal = (vector: P): P => ({ x: -vector.y, y: vector.x });
function unit(a: P, b: P): P {
  const size = dist(a, b);
  return size > 1e-6 ? { x: (b.x - a.x) / size, y: (b.y - a.y) / size } : { x: 1, y: 0 };
}
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const nearer = (line: Line, p: P) =>
  dist(first(line), p) <= dist(last(line), p) ? first(line) : last(line);
const farther = (line: Line, p: P) => (nearer(line, p) === first(line) ? last(line) : first(line));
const toward = (line: Line, p: P) => (nearer(line, p) === last(line) ? line : [...line].reverse());
const away = (line: Line, p: P) => (nearer(line, p) === first(line) ? line : [...line].reverse());
const sewPoint = (path: Path, point: P) => pointAt(path, project(path, point).s);
const arcMid = (line: Line) => {
  const arc = pathOf(line, false);
  return arc ? pointAt(arc, arc.total / 2) : first(line);
};

function interval(path: Path, start: number, length: number) {
  const stations = path.cum
    .slice(0, -1)
    .map((s) => mod(s - start, path.total))
    .filter((s) => s > 1e-6 && s < length - 1e-6)
    .sort((a, b) => a - b);
  return [0, ...stations, length].map((s) => pointAt(path, start + s));
}

function freeEdge(path: Path, from: P, to: P): Line {
  const a = project(path, from).s,
    b = project(path, to).s;
  const length = mod(b - a, path.total);
  return length <= path.total / 2
    ? interval(path, a, length)
    : interval(path, b, path.total - length).reverse();
}

function connect(...lines: Line[]) {
  const points: P[] = [];
  for (const line of lines)
    for (const p of line) if (!points.length || dist(last(points), p) > 0.05) points.push(p);
  return points;
}

function fitLandmarks(frame?: ShirtClothFrame) {
  const pattern = frame?.patternPositionsMm;
  if (
    !frame?.isCurrent() ||
    !pattern ||
    pattern.length * 3 !== frame.positionsM.length * 2 ||
    !Number.isFinite(frame.maximumSeamGapMm) ||
    frame.maximumSeamGapMm > 35
  )
    return;
  const locate = indexPomSurface(pattern, frame.ranges);
  return (pieceId: string, at: P, inside: P) => {
    for (const fraction of [0, 0.02, 0.05, 0.09]) {
      const hit = locate({ pieceId, at: lerp(at, inside, fraction) });
      const point = hit && worldShirtSurfacePoint(frame, hit);
      if (point?.every(Number.isFinite)) return point;
    }
  };
}
type FitLandmarks = ReturnType<typeof fitLandmarks>;

function fittedSlope(sample: FitLandmarks, panel: string, start: P, end: P, inside: P) {
  if (!sample) return;
  const a = sample(panel, start, inside),
    b = sample(panel, end, inside);
  if (!a || !b) return;
  const delta = { y: a[1] - b[1], across: Math.hypot(a[0] - b[0], a[2] - b[2]) };
  const size = Math.hypot(delta.y, delta.across) * 1000;
  if (size < dist(start, end) * 0.55 || size > dist(start, end) * 1.15 || delta.y <= 0) return;
  return Math.atan2(delta.y, delta.across);
}

function readSewing(fixture: ShirtFixture) {
  const joins = fixture.seams
    .filter(({ id }) => !id.startsWith('layer:'))
    .map((seam) => ({
      seam,
      sides: shirtSeamDisplaySides(fixture, seam),
    }));
  const used = new Set<string>();
  function between(a: string, b: string) {
    return joins.flatMap(({ seam, sides: [left, right] }) => {
      const pairs = [
        [left, right],
        [right, left],
      ] as const;
      const match = pairs.find(
        ([one, two]) => one.some((s) => s.pieceId === a) && two.some((s) => s.pieceId === b),
      );
      if (!match) return [];
      const [one, two] = match;
      return [
        { seam, from: one.filter((s) => s.pieceId === a), to: two.filter((s) => s.pieceId === b) },
      ];
    });
  }
  function line(a: string, b: string) {
    const match = between(a, b)
      .flatMap(({ seam, from }) => from.map((side) => ({ seam, side })))
      .sort((a, b) => b.side.lengthMm - a.side.lengthMm)[0];
    if (match) used.add(match.seam.id);
    return match?.side.samples;
  }
  const rings = new Map(
    fixture.pieces.map((piece) => [
      piece.pieceId,
      pathOf(
        shirtStitchingContour(fixture, piece.pieceId) ??
          piece.contours[0].vertices.map(({ pointMm }) => pointMm),
        true,
      ),
    ]),
  );
  return { joins, between, line, rings, used };
}

function frontPanel(
  id: string,
  sleeve: string,
  yoke: string,
  back: string,
  collar: string,
  fixture: ShirtFixture,
  sewing: ReturnType<typeof readSewing>,
  hand: Hand,
) {
  const ring = sewing.rings.get(id);
  const neckline = sewing.line(id, collar);
  const shoulderJoin = sewing.line(id, yoke);
  const armJoin = sewing.line(id, sleeve);
  const sideJoin = sewing.line(id, back);
  if (!ring || !neckline || !shoulderJoin || !armJoin || !sideJoin) return;
  const innerShoulder = nearer(shoulderJoin, arcMid(neckline));
  const armShoulder = farther(shoulderJoin, innerShoulder);
  const underarm = farther(armJoin, armShoulder);
  const outerHem = farther(sideJoin, underarm);
  const centerNeck = farther(neckline, innerShoulder);
  // The sewn center-front edge runs from the open neckline to the corner by the hem.
  const baseline = unit(outerHem, underarm);
  const closure = ring.pts.find(
    (p, i) =>
      dist(p, centerNeck) < 2 &&
      [ring.pts[mod(i - 1, ring.pts.length)]!, ring.pts[(i + 1) % ring.pts.length]!].some(
        (q) => dist(q, p) > 50 && Math.abs(dot(unit(p, q), baseline)) > 0.93,
      ),
  );
  const centerHem =
    closure &&
    ring.pts.reduce((best, p) => {
      const rank = (q: P) =>
        Math.abs(dot(minus(q, centerNeck), normal(baseline))) +
        Math.abs(dot(minus(q, outerHem), baseline));
      return rank(p) < rank(best) ? p : best;
    }, outerHem);
  // Find the center-front hem by its parallelism to the lengthwise grain.
  const features = shirtConstructionFeatures(fixture, id);
  const grain = features?.grain;
  const lengthwise = grain ? unit(grain.a, grain.b) : baseline;
  const candidates = ring.pts.filter(
    (p) => Math.abs(dot(minus(p, outerHem), lengthwise)) < dist(centerNeck, outerHem) * 0.12,
  );
  const center = candidates.reduce(
    (best, p) =>
      Math.abs(dot(minus(p, centerNeck), normal(lengthwise))) <
      Math.abs(dot(minus(best, centerNeck), normal(lengthwise)))
        ? p
        : best,
    centerHem ?? outerHem,
  );
  const down = unit(centerNeck, center);
  const across = normal(down);
  const out = Math.sign(dot(minus(outerHem, center), across));
  const marks = canonicalPlacketMarks(fixture, id).map(({ at }) => at);
  const fasteners = effectiveShirtFasteners(fixture)
    .flatMap(({ a, b }) => [a, b])
    .filter((station) => station.pieceId === id)
    .map((station) => fastenerPoint(fixture, station));
  const closureMarks = fasteners.length ? fasteners : marks;
  const x = (p: P) => dot(minus(p, centerNeck), across) * out;
  const width = Math.abs(x(outerHem));
  const overlap = closureMarks.length
    ? Math.max(0, Math.min(width * 0.12, x(closureMarks[0]!)))
    : 0;
  const height = dot(minus(center, innerShoulder), down);
  if (!out || width < 15 || height < 30) return;
  const hem = freeEdge(ring, outerHem, center);
  function layout(targetHeight: number, chestReduction = 0) {
    const depth = (p: P) => (dot(minus(p, innerShoulder), down) * targetHeight) / height;
    const armTop = depth(armShoulder),
      chest = depth(underarm);
    const chestX = x(underarm) - overlap;
    const draw: Draw = (p) => {
      const across = x(p) - overlap;
      const y = depth(p);
      const weight = clamp(
        Math.min(
          (y - armTop) / Math.max(1, chest - armTop),
          (targetHeight - y) / Math.max(1, targetHeight - chest),
        ),
      );
      return { x: hand * (across - chestReduction * weight * clamp(across / chestX) ** 2), y };
    };
    const map = (line: Line) => line.map(draw);
    return {
      draw,
      overlap,
      marks: marks.map(draw),
      centerNeck: draw(centerNeck),
      id,
      placketFold: map(draftMPlacketFold(fixture, id)),
      placketLines: (features?.internal ?? []).map(({ pts }) => map(pts)),
      nativeHem: hem,
      nativeSide: away(sideJoin, underarm),
      body: {
        neck: map(away(neckline, innerShoulder)),
        shoulder: map(away(shoulderJoin, innerShoulder)),
        armhole: map(away(armJoin, armShoulder)),
        side: map(away(sideJoin, underarm)),
        hem: map(hem),
      } satisfies BodySide,
    };
  }
  return { height, layout };
}

type FlatFront = ReturnType<NonNullable<ReturnType<typeof frontPanel>>['layout']>;

function fittedTorsoRatio(fronts: readonly FlatFront[], sample: FitLandmarks) {
  if (!sample) return;
  const locate = sample;
  const sides = fronts.map(({ nativeSide }) => pathOf(nativeSide, false));
  if (!sides[0] || !sides[1]) return;
  const left = sides[0],
    right = sides[1];
  const interior = fronts.map(({ nativeHem, nativeSide }) =>
    midpoint(arcMid(nativeHem), arcMid(nativeSide)),
  );
  function width(station: number) {
    const a = locate(fronts[0]!.id, pointAt(left, left.total * station), interior[0]!);
    const b = locate(fronts[1]!.id, pointAt(right, right.total * station), interior[1]!);
    if (!a || !b || Math.abs(a[1] - b[1]) > 0.095 || Math.abs(a[2] - b[2]) > 0.14) return;
    const widthMm = Math.abs(b[0] - a[0]) * 1000;
    return widthMm >= 240 && widthMm <= 720 ? widthMm : undefined;
  }
  const medianWidth = (stations: number[]) => {
    const widths = stations
      .map(width)
      .filter((value): value is number => value !== undefined)
      .sort((a, b) => a - b);
    return widths.length > 1 ? widths[Math.floor(widths.length / 2)] : undefined;
  };
  const chest = medianWidth([0.09, 0.14, 0.19]),
    lower = medianWidth([0.78, 0.84, 0.9]);
  if (!chest || !lower) return;
  const ratio = lower / chest;
  return ratio > 0.76 && ratio < 1.2 ? ratio : undefined;
}

function projectedChest(chest: number, hem: number, armholeDepth: number, fittedRatio?: number) {
  if (chest <= hem || hem <= 0) return chest;
  // In a neutral orthographic view the upper side rolls into the armhole. Keep
  // the measured hem and some taper. With a fitting, use the measured ratio of
  // the projected sections and bound what a single settled frame can change.
  const neutral = chest - Math.min((chest - hem) * 0.59, armholeDepth * 0.1);
  if (fittedRatio === undefined) return neutral;
  const fromFit = hem / fittedRatio;
  return Math.max(chest - (chest - hem) * 0.82, Math.min(chest, neutral * 0.45 + fromFit * 0.55));
}

// The hidden return is folded behind the visible back. Use the same two reflections as
// the fitting chart, in pattern millimetres, without consuming a simulation frame.
function foldedBack(pattern: BackFold) {
  const tuples = (line: BackFold['outer']) =>
    line.map(({ x, y }) => [x, y] as const) as unknown as Parameters<typeof reflectFold>[1];
  const outer = tuples(pattern.outer),
    inner = tuples(pattern.inner);
  const landed = reflectFold(outer[1], inner);
  const foot = first(pattern.outer);
  const head = { x: landed[0], y: landed[1] };
  return (p: P): P => {
    const split = foot.x + ((head.x - foot.x) * (p.y - foot.y)) / (head.y - foot.y);
    if (p.x >= split) return p;
    const [x, y] = reflectFold(reflectFold([p.x, p.y], inner), outer);
    return { x, y };
  };
}

function backPanels(
  sewing: ReturnType<typeof readSewing>,
  back: string,
  yoke: string,
  collar: string,
  fronts: readonly [string, string],
  sleeves: readonly [string, string],
  height: number,
  frontViews: readonly [BodySide, BodySide],
  fold: BackFold | undefined,
  fittedRatio?: number,
) {
  const ring = sewing.rings.get(back);
  const yokeJoin = sewing.line(yoke, back);
  const backJoin = sewing.line(back, yoke);
  const neckline = sewing.line(yoke, collar);
  const shoulders = fronts.map((id) => sewing.line(yoke, id));
  const sides = fronts.map((id) => sewing.line(back, id));
  const arms = sleeves.map((id) => sewing.line(yoke, id));
  const lowerArms = sleeves.map((id) => sewing.line(back, id));
  if (
    !ring ||
    !yokeJoin ||
    !backJoin ||
    !neckline ||
    [...shoulders, ...sides, ...arms, ...lowerArms].some((line) => !line)
  )
    return;
  const anchor = (line: Line, index: number, joins: (Line | undefined)[]) =>
    nearer(line, arcMid(joins[index]!));
  // Right and left are reversed when looking at the garment from behind.
  const top = [anchor(yokeJoin, 1, arms), anchor(yokeJoin, 0, arms)] as const;
  const neck = [anchor(neckline, 1, shoulders), anchor(neckline, 0, shoulders)] as const;
  const cross = unit(...top),
    vertical = normal(cross);
  const up = Math.sign(dot(minus(arcMid(neckline), arcMid(yokeJoin)), vertical));
  const middle = midpoint(...neck);
  const rawYoke: Draw = (p) => ({
    x: dot(minus(p, middle), cross),
    y: -up * dot(minus(p, middle), vertical),
  });
  const shoulderEnds = [1, 0].map((i) => rawYoke(farther(shoulders[i]!, arcMid(neckline))));
  const targetShoulders = [1, 0].map((i) => last(frontViews[i]!.shoulder));
  const yokeDraw: Draw = (p) => {
    const raw = rawYoke(p),
      i = raw.x < 0 ? 0 : 1;
    const source = shoulderEnds[i]!,
      target = targetShoulders[i]!;
    return { x: (-raw.x * target.x) / source.x, y: (raw.y * target.y) / source.y };
  };
  const targets = top.map(yokeDraw);
  const join = [anchor(backJoin, 1, lowerArms), anchor(backJoin, 0, lowerArms)] as const;
  const bottom = sides.map((side, i) => farther(side!, arcMid(lowerArms[i]!))).reverse() as [P, P];
  const physical = fold ? foldedBack(fold) : (p: P) => p;
  const [upperLeft, upperRight] = join.map(physical);
  const [lowerLeft, lowerRight] = bottom.map(physical);
  const upperCenter = midpoint(upperLeft!, upperRight!),
    lowerCenter = midpoint(lowerLeft!, lowerRight!);
  const down = unit(upperCenter, lowerCenter);
  const nativeHeight = dot(minus(lowerCenter, upperCenter), down);
  if (nativeHeight < 30 || height <= Math.max(targets[0]!.y, targets[1]!.y) + 10) return;
  const joinHalf = dist(upperLeft!, upperRight!) / 2,
    hemHalf = dist(lowerLeft!, lowerRight!) / 2;
  const axisTop = unit(upperLeft!, upperRight!),
    axisHem = unit(lowerLeft!, lowerRight!);
  const averageY = (targets[0]!.y + targets[1]!.y) / 2;
  const rawBody: Draw = (native) => {
    const point = physical(native);
    const offset = minus(point, upperCenter);
    const across = unit(
      { x: 0, y: 0 },
      lerp(axisTop, axisHem, clamp(dot(offset, down) / nativeHeight)),
    );
    const vertical = normal(across);
    const nativeDepth = dot(offset, vertical) * Math.sign(dot(down, vertical));
    const fraction = nativeDepth / nativeHeight;
    const nativeCenter = lerp(upperCenter, lowerCenter, fraction);
    const x = dot(minus(point, nativeCenter), across);
    const sway = clamp(fraction);
    const half = joinHalf * (1 - sway) + hemHalf * sway;
    const u = x / Math.max(1, half);
    const targetX = (targets[0]!.x * (1 - u) + targets[1]!.x * (1 + u)) / 2;
    const targetY = (targets[0]!.y * (1 - u) + targets[1]!.y * (1 + u)) / 2;
    const release = 1 - (1 - clamp(sway * 3)) ** 2;
    return {
      x: targetX * (1 - release) + x * release,
      y: targetY * (1 - sway) + fraction * height + (sway - fraction) * averageY,
    };
  };
  const underarms = ([1, 0] as const).map((i) => nearer(sides[i]!, arcMid(lowerArms[i]!)));
  const rawUnderarms = underarms.map(rawBody);
  const sewnUnderarms = underarms.map(physical);
  const sewnChest = Math.abs(dot(minus(sewnUnderarms[1]!, sewnUnderarms[0]!), axisHem));
  const armholeDepth =
    frontViews.reduce((sum, view) => sum + last(view.armhole).y - last(view.shoulder).y, 0) / 2;
  const displayChest = 2 * projectedChest(sewnChest / 2, hemHalf, armholeDepth, fittedRatio);
  const bodyDraw: Draw = (point) => {
    const raw = rawBody(point);
    const i = raw.x < 0 ? 0 : 1;
    const source = rawUnderarms[i]!,
      target = last(frontViews[1 - i]!.armhole);
    const yokeY = targets[i]!.y;
    const influence =
      Math.min(
        clamp((raw.y - yokeY) / (source.y - yokeY)),
        clamp((height - raw.y) / (height - source.y)),
      ) * clamp(Math.abs(raw.x / source.x));
    return {
      x: raw.x + influence * ((Math.sign(source.x) * displayChest) / 2 - source.x),
      y: raw.y + influence * (target.y - source.y),
    };
  };
  const views = ([1, 0] as const).map((i): BodySide => {
    const j = 1 - i;
    const shoulder = away(shoulders[i]!, neck[j]).map(yokeDraw);
    const upperArm = away(arms[i]!, farther(shoulders[i]!, neck[j])).map(yokeDraw);
    const lowerArm = away(lowerArms[i]!, join[j]).map(bodyDraw);
    const yokeAtArmhole = targets[j]!;
    upperArm[upperArm.length - 1] = yokeAtArmhole;
    lowerArm[0] = yokeAtArmhole;
    return {
      neck: [],
      shoulder,
      yokeAtArmhole,
      armhole: connect(upperArm, lowerArm),
      side: away(sides[i]!, farther(lowerArms[i]!, join[j])).map(bodyDraw),
      hem: freeEdge(ring, bottom[j], bottom[1 - j]).map(bodyDraw),
    };
  });
  const nativeHem = freeEdge(ring, ...bottom);
  const pleat: FlatPath[] = [];
  if (fold) {
    const hem = pathOf(nativeHem, false)!;
    const foot = bodyDraw(sewPoint(hem, fold.outer[0]));
    const crown = yokeDraw(fold.plan.pleat.yokeCatch.sewing);
    const outer = [
      crown,
      ...[0.14, 0.3, 0.58, 0.8].map((t) => bodyDraw(lerp(fold.outer[1], fold.outer[0], t))),
      foot,
    ];
    const returnLine = [0, 0.14, 0.3, 0.58, 0.8, 1].map((t) => {
      const area = lerp(fold.inner[1], fold.inner[0], t);
      const axis = [
        [fold.outer[0].x, fold.outer[0].y],
        [fold.outer[1].x, fold.outer[1].y],
      ] as const;
      const [x, y] = reflectFold([area.x, area.y], axis);
      const point = bodyDraw({ x, y });
      return t === 0 ? { x: point.x, y: crown.y } : t === 1 ? foot : point;
    });
    pleat.push(flatFeature(outer, 'Back pleat'), flatFeature(returnLine, 'Pleat return'));
  }
  return {
    views: [views[0]!, views[1]!] as const,
    yokeDraw,
    bodyDraw,
    nativeHem,
    pleat,
    neck: away(neckline, neck[0]).map(yokeDraw),
    join: yokeJoin.map(yokeDraw),
  };
}

function sleevePattern(
  sewing: ReturnType<typeof readSewing>,
  id: string,
  front: string,
  yoke: string,
  back: string,
  sample: FitLandmarks,
) {
  const ring = sewing.rings.get(id);
  const underarm = sewing.between(id, id)[0];
  const frontCap = sewing.line(id, front),
    yokeCap = sewing.line(id, yoke),
    backCap = sewing.line(id, back);
  if (!ring || !underarm || !frontCap || !yokeCap || !backCap) return;
  sewing.used.add(underarm.seam.id);
  const cuffEnds = [underarm.from[0]!.samples, underarm.to[0]!.samples].map(
    (line) =>
      [first(line), last(line)].sort(
        (a, b) =>
          Math.min(dist(a, nearer(frontCap, a)), dist(a, nearer(backCap, a))) -
          Math.min(dist(b, nearer(frontCap, b)), dist(b, nearer(backCap, b))),
      )[1]!,
  ) as [P, P];
  const cuff = freeEdge(ring, ...cuffEnds);
  const cuffMiddle = arcMid(cuff);
  const capShoulder = nearer(frontCap, arcMid(yokeCap));
  const fullCuff = pathOf(cuff, false);
  if (!fullCuff) return;
  const capDepth = dist(capShoulder, sewPoint(fullCuff, capShoulder));
  const width = fullCuff.total / 2;
  const capFeet = [farther(frontCap, capShoulder), farther(backCap, arcMid(yokeCap))] as const;
  const capBase = midpoint(...capFeet);
  const capRise = Math.abs(dot(minus(capShoulder, capBase), normal(unit(...capFeet))));
  const bicep = dist(...capFeet);
  if (width < 10 || capDepth < 10 || capRise < 5 || bicep < 10) return;
  const inside = midpoint(capBase, cuffMiddle);
  const fittedPitch = fittedSlope(sample, id, capShoulder, cuffMiddle, inside);
  let fittedWidth: number | undefined;
  const shoulder = sample?.(id, capShoulder, inside),
    hem = sample?.(id, cuffMiddle, inside);
  if (sample && shoulder && hem) {
    const dx = hem[0] - shoulder[0],
      dy = hem[1] - shoulder[1];
    const length = Math.hypot(dx, dy);
    const stations = Array.from({ length: 11 }, (_, i) =>
      sample(id, pointAt(fullCuff, (fullCuff.total * i) / 10), inside),
    ).filter((point): point is NonNullable<typeof point> => Boolean(point));
    if (length > capDepth * 0.00055 && stations.length >= 8) {
      const across = stations.map(([x, y]) => (-dy * x + dx * y) / length);
      const widthMm = (Math.max(...across) - Math.min(...across)) * 1000;
      if (widthMm >= width * 0.52 && widthMm <= width * 1.06) fittedWidth = widthMm;
    }
  }
  return {
    id,
    ring,
    cuffEnds,
    cuffMiddle,
    capShoulder,
    capDepth,
    capRise,
    bicep,
    width,
    frontCap,
    yokeCap,
    backCap,
    fittedPitch,
    fittedWidth,
  };
}

function sleevePanel(
  pattern: NonNullable<ReturnType<typeof sleevePattern>>,
  body: BodySide,
  hand: Hand,
  isBack: boolean,
  fittedPitch?: number,
  fittedWidthFactor?: number,
) {
  const {
    id,
    ring,
    cuffEnds,
    cuffMiddle,
    capShoulder,
    capDepth,
    capRise,
    bicep,
    width,
    frontCap,
    yokeCap,
    backCap,
  } = pattern;
  const outer = last(body.shoulder),
    under = last(body.armhole);
  const patternPitch = Math.min(0.69, Math.max(0.4, Math.atan2(capRise, width)));
  const drop =
    fittedPitch === undefined
      ? patternPitch
      : patternPitch + Math.min(0.11, Math.max(-0.11, (fittedPitch - patternPitch) * 0.48));
  const axis = { x: hand * Math.cos(drop), y: Math.sin(drop) };
  const span = { x: -hand * axis.y, y: Math.abs(axis.x) };
  // A sewn sleeve exposes a section of a tube. Start between a round cuff
  // (diameter = circumference / pi) and the fully flattened half-circumference.
  // The same factor scales its cut bicep and hem, preserving the sleeve taper.
  const neutralWidthFactor = (1 + 2 / Math.PI) / 2;
  const widthFactor =
    fittedWidthFactor === undefined
      ? neutralWidthFactor
      : neutralWidthFactor * 0.4 + fittedWidthFactor * 0.6;
  const drawnWidth = width * widthFactor;
  const armholeSpan = dot(minus(under, outer), span);
  if (armholeSpan < 10) return;
  const opening = ((bicep * widthFactor) / 2 - armholeSpan) / 2;
  const outerCuff = {
    x: outer.x + capDepth * axis.x - opening * span.x,
    y: outer.y + capDepth * axis.y - opening * span.y,
  };
  const innerCuff = { x: outerCuff.x + drawnWidth * span.x, y: outerCuff.y + drawnWidth * span.y };
  const capEase = Math.min(capRise * 0.22, Math.max(capDepth * 0.055, opening * 0.9));
  const capEnd = Math.min(0.8, Math.max(0.16, dot(minus(under, outer), axis) / capDepth));
  const crownOffset = (along: number) => {
    const t = clamp(along / capEnd);
    return capEase * 12 * (t * (1 - t)) ** 2;
  };
  const shoulderEdge = Array.from({ length: 19 }, (_, i) => {
    const t = i / 18;
    const edge = lerp(outer, outerCuff, t);
    return { x: edge.x, y: edge.y - crownOffset(t) };
  });
  const visibleCap = isBack
    ? connect(away(yokeCap, capShoulder), away(backCap, nearer(backCap, arcMid(yokeCap))))
    : away(frontCap, capShoulder);
  const cap = pathOf(visibleCap, false),
    netArmhole = pathOf(body.armhole, false);
  if (!cap || !netArmhole) return;
  const yokeStation = body.yokeAtArmhole;
  const joinAt = yokeStation ? project(netArmhole, yokeStation).s : 0;
  const armholeLine = netArmhole.pts.map((point, i) => {
    const arc = netArmhole.cum[i]!;
    if (yokeStation && arc <= joinAt) return point;
    const t = (arc - joinAt) / (netArmhole.total - joinAt);
    // Foreshorten the turn of the armhole near the underside of the sleeve.
    // The shoulder, yoke join and underarm stay at their sewn endpoints.
    const blend = Math.sin(Math.PI * t) * 0.27 + t * t * 0.22;
    return lerp(point, lerp(yokeStation ?? outer, under, t), blend);
  });
  const armhole = pathOf(armholeLine, false);
  if (!armhole) return;
  const cuffSide =
    dist(cuffEnds[0], last(visibleCap)) < dist(cuffEnds[1], last(visibleCap))
      ? cuffEnds[0]
      : cuffEnds[1];
  const across = unit(cuffMiddle, cuffSide);
  const vertical = normal(across);
  const nativeCuff = (point: P) => dot(minus(point, cuffMiddle), vertical);
  const fromCenter = (point: P) => dot(minus(point, cuffMiddle), across);
  const crownX = fromCenter(capShoulder);
  const outerCuffHalf = freeEdge(ring, cuffMiddle, cuffSide);
  const cuffArc = pathOf(outerCuffHalf, false);
  if (!cuffArc) return;
  const projectCuff = (p: P) => {
    const t = project(cuffArc, p).s / cuffArc.total;
    const base = lerp(outerCuff, innerCuff, t);
    return { x: base.x + axis.x * nativeCuff(p), y: base.y + axis.y * nativeCuff(p) };
  };
  const draw: Draw = (point) => {
    const depth = nativeCuff(point) / nativeCuff(capShoulder);
    const reach = fromCenter(point) - crownX * clamp(depth);
    const topSpan = fromCenter(last(visibleCap)) - crownX;
    const u = clamp(reach / (width * (1 - clamp(depth)) + topSpan * clamp(depth)));
    const capPoint = pointAt(cap, cap.total * u);
    const armPoint = pointAt(armhole, armhole.total * u);
    const cuffPoint = projectCuff(pointAt(cuffArc, cuffArc.total * u));
    const v = Math.max(0, Math.min(1.035, 1 - nativeCuff(point) / nativeCuff(capPoint)));
    const placed = lerp(armPoint, cuffPoint, v);
    return { x: placed.x, y: placed.y - crownOffset(clamp(v)) * (1 - u) };
  };
  const onFace = (p: P) => {
    const depth = clamp(nativeCuff(p) / nativeCuff(capShoulder));
    return fromCenter(p) >= crownX * depth - 0.2;
  };
  return {
    id,
    draw,
    onFace,
    nativeHem: outerCuffHalf,
    armholeLine,
    outline: connect(shoulderEdge, outerCuffHalf.map(projectCuff), [innerCuff, under]),
  };
}

function centeredHem(line: Line) {
  const end = line.findIndex((p) => Math.sign(p.x) !== Math.sign(first(line).x));
  if (end < 1) return [...line, { x: 0, y: last(line).y }];
  const a = line[end - 1]!,
    b = line[end]!;
  return [...line.slice(0, end), lerp(a, b, -a.x / (b.x - a.x))];
}

function collarPanels(
  sewing: ReturnType<typeof readSewing>,
  outer: string,
  facing: string,
  yoke: string,
  fixture: ShirtFixture,
  fronts: readonly [
    ReturnType<NonNullable<ReturnType<typeof frontPanel>>['layout']>,
    ReturnType<NonNullable<ReturnType<typeof frontPanel>>['layout']>,
  ],
  backNeck: Line,
  placketEdges: readonly [number, number],
  sample: FitLandmarks,
) {
  const boundary = sewing.line(outer, facing),
    attachment = sewing.line(facing, yoke);
  const joins = fronts.map(({ id }) => sewing.line(facing, id));
  const ring = sewing.rings.get(outer);
  if (!boundary || !attachment || !ring || joins.some((line) => !line)) return;
  const facingEnds = joins.map((line) => farther(line!, arcMid(attachment)));
  const facingBoundary = sewing.line(facing, outer);
  if (!facingBoundary) return;
  const ends = facingEnds.map((p) =>
    nearer(facingBoundary, p) === first(facingBoundary) ? first(boundary) : last(boundary),
  );
  const [leftEnd, rightEnd] = ends as [P, P];
  if (dist(leftEnd, rightEnd) < 20) return;
  const across = unit(leftEnd, rightEnd);
  const origin = midpoint(leftEnd, rightEnd);
  const rawHeight = normal(across);
  const height = Math.sign(dot(minus(arcMid(boundary), origin), rawHeight));
  const nativeX = (p: P) => dot(minus(p, origin), across);
  const nativeY = (p: P) => height * dot(minus(p, origin), rawHeight);
  const halfWidth = dist(...(ends as [P, P])) / 2;
  const depth = Math.max(...boundary.map(nativeY));
  const guides = (fixture.layerGuides ?? []).filter(
    ({ name, a, b }) =>
      /^Collar guide [23]$/.test(name) &&
      [a.pieceId, b.pieceId].includes(outer) &&
      [a.pieceId, b.pieceId].includes(facing),
  );
  const guide = guides.flatMap(({ a, b }) => layerGuidePath(fixture, a.pieceId === outer ? a : b));
  const fold =
    guide.length > 2
      ? guide
      : (shirtConstructionFeatures(fixture, outer)?.internal ?? [])
          .filter(
            ({ pts }) =>
              pts.length >= 3 &&
              dist(first(pts), last(pts)) > halfWidth * 0.7 &&
              pts.every((p) => nativeY(p) > depth * 0.23 && nativeY(p) < depth * 0.63),
          )
          .flatMap(({ pts }) => pts);
  const stand = (fold.length ? Math.min(...fold.map(nativeY)) : depth * 0.29) * 0.73;
  if (depth < 8) return;
  const frontNeck = fronts.map(({ body }) => first(body.neck));
  const upper = (line: Line, a: P, b: P) => {
    const from = first(line),
      to = last(line);
    return line.map((p) => {
      const t = (p.x - from.x) / (to.x - from.x);
      const near = lerp(a, b, t);
      const depth = Math.max(0, p.y - lerp(from, to, t).y);
      return { x: near.x, y: near.y - stand * 0.48 - depth * 0.44 };
    });
  };
  const makeCrown = (a: P, b: P) => {
    const top = upper(backNeck, a, b);
    const ends = top.map((p) => ({
      x: midpoint(a, b).x + (p.x - midpoint(a, b).x) * 0.94,
      y: p.y,
    }));
    return connect([a], ends, [b]);
  };
  const crownFront = makeCrown(frontNeck[0]!, frontNeck[1]!);
  const crownBack = makeCrown(first(backNeck), last(backNeck));
  const leafSources = fronts.map(({ centerNeck, body }, i) => {
    const hand = i === 0 ? -1 : 1;
    const end = ends[i]!;
    const raw = away(boundary, end);
    const station = nearer(joins[i]!, arcMid(attachment));
    const facingHalf = dist(facingEnds[0]!, facingEnds[1]!) / 2;
    const ratio = Math.min(0.85, Math.max(0.13, dist(facingEnds[i]!, station) / (2 * facingHalf)));
    const half = raw.filter((p) => nativeX(p) * hand >= -0.5);
    const tip = half.reduce(
      (best, p) => (hand * nativeX(p) > hand * nativeX(best) ? p : best),
      end,
    );
    const top =
      half.at(half.findIndex((p) => hand * nativeX(p) <= halfWidth * (1 - 2 * ratio))) ??
      last(half);
    const source = freeEdge(ring, end, top);
    const tipDepth = nativeY(tip);
    const guideEnd = fold.length
      ? fold.reduce((best, p) =>
          Math.abs(nativeX(p) - nativeX(end)) < Math.abs(nativeX(best) - nativeX(end)) ? p : best,
        )
      : undefined;
    const foldDepth = Math.max(
      stand * 0.75,
      Math.min(tipDepth * 0.75, guideEnd ? nativeY(guideEnd) : stand),
    );
    const corner = first(body.neck);
    const root = { x: corner.x, y: corner.y - stand * 0.18 };
    const close = { x: placketEdges[i]!, y: centerNeck.y };
    const neck = body.neck;
    const n0 = first(neck),
      n1 = last(neck);
    const neckArc = pathOf(neck, false);
    const opening = Array.from({ length: 41 }, (_, station) => {
      const fraction = station / 40;
      const point = neckArc ? pointAt(neckArc, neckArc.total * fraction) : lerp(n0, n1, fraction);
      const nativeDepth =
        Math.abs(n1.y - n0.y) > 0.01 ? clamp((point.y - n0.y) / (n1.y - n0.y)) : fraction;
      const depth = fraction * 0.65 + nativeDepth * 0.35;
      return {
        x: root.x + (close.x - root.x) * (1 - (1 - depth) ** 1.8),
        y: root.y + (close.y - root.y) * depth,
      };
    });
    function whereDepth(line: Line, axis: (point: P) => number, depth: number) {
      const index = line.findIndex((point) => axis(point) >= depth);
      if (index <= 0) return { index: 0, point: first(line) };
      const a = line[index - 1]!,
        b = line[index]!;
      const range = axis(b) - axis(a);
      return { index, point: range > 1e-8 ? lerp(a, b, (depth - axis(a)) / range) : b };
    }
    const start = whereDepth(source, nativeY, foldDepth);
    const breakAt = whereDepth(
      opening,
      ({ y }) => y,
      close.y - Math.min((close.y - root.y) * 0.3, foldDepth * 0.54),
    );
    const standRun = connect([breakAt.point], opening.slice(breakAt.index));
    const foldRun = connect(opening.slice(0, breakAt.index), [breakAt.point]);
    const leafSlope = fittedSlope(sample, outer, start.point, tip, midpoint(tip, top));
    return {
      close,
      root,
      hand,
      tip,
      tipDepth,
      top,
      foldDepth,
      start,
      source,
      opening,
      breakAt,
      standRun,
      foldRun,
      leafSlope,
    };
  });
  const [leftSlope, rightSlope] = leafSources.map(({ leafSlope }) => leafSlope);
  const fittedFall =
    leftSlope !== undefined && rightSlope !== undefined && Math.abs(leftSlope - rightSlope) < 0.4
      ? (Math.sin(leftSlope) + Math.sin(rightSlope)) / 2
      : undefined;
  const fall =
    fittedFall === undefined
      ? 0.71
      : 0.71 + Math.min(0.14, Math.max(-0.11, (fittedFall - 0.71) * 0.45));
  const leaves = leafSources.map(
    ({ close, root, hand, tip, tipDepth, top, foldDepth, start, source, breakAt }) => {
      const lead = breakAt.point;
      const point = {
        x: hand * (Math.abs(root.x) * 0.64 + (tipDepth - foldDepth) * 0.19),
        y: lead.y + Math.max(14, dist(tip, start.point) * fall * 1.08),
      };
      const ab = minus(tip, start.point),
        ac = minus(top, start.point);
      const det = ab.x * ac.y - ab.y * ac.x;
      const projectLeaf: Draw = (p) => {
        const ap = minus(p, start.point);
        const u = (ap.x * ac.y - ap.y * ac.x) / det;
        const v = (ab.x * ap.y - ab.y * ap.x) / det;
        return {
          x: lead.x + u * (point.x - lead.x) + v * (root.x - lead.x),
          y: lead.y + u * (point.y - lead.y) + v * (root.y - lead.y),
        };
      };
      return {
        line:
          Math.abs(det) > 1e-4
            ? connect([start.point], source.slice(start.index)).map(projectLeaf)
            : [lead, point, root],
        frame: {
          id: outer,
          draw: projectLeaf,
          onFace: (p: P) =>
            Math.abs(det) > 1e-4 &&
            nativeX(p) * hand >= Math.abs(nativeX(top)) &&
            nativeY(p) > foldDepth - 2,
        },
        close,
      };
    },
  );
  const roots = [first(frontNeck), last(frontNeck)].map((corner) => ({
    x: corner.x,
    y: corner.y - stand * 0.18,
  }));
  const foldLine = pathOf(
    [...fold].sort((a, b) => nativeX(a) - nativeX(b)),
    false,
  );
  const roll = foldLine
    ? Array.from({ length: 33 }, (_, i) => {
        const t = i / 32;
        const p = pointAt(foldLine, foldLine.total * t);
        const base = lerp(roots[0]!, roots[1]!, t);
        const endDepth = nativeY(lerp(first(foldLine.pts), last(foldLine.pts), t));
        return { x: base.x, y: base.y + Math.max(0, nativeY(p) - endDepth) * 0.55 };
      })
    : [];
  const a = leaves[0]!.close,
    b = leaves[1]!.close;
  const throat = [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + stand * 0.045 }, b];
  // Shade the inside of the neck above the roll. Below it the front of the
  // shirt, the collar fall and the two ends of the stand are opaque cloth.
  const openingEdge =
    roll.length > 1
      ? roll
      : Array.from({ length: 17 }, (_, i) => {
          const t = i / 16;
          const point = lerp(roots[0]!, roots[1]!, t);
          return { x: point.x, y: point.y + stand * 0.35 * 4 * t * (1 - t) };
        });
  const opening = outline(connect(crownFront, [...openingEdge].reverse()));
  const backArc = pathOf(backNeck, false)!;
  const peak = upper(backNeck, first(backNeck), last(backNeck));
  const topArc = pathOf(peak, false)!;
  const viewBack: ProjectedPanel = {
    id: outer,
    onFace: (p) => Math.abs(nativeX(p)) <= halfWidth * 0.45 && nativeY(p) >= 0,
    draw: (p) => {
      const t = clamp(0.5 + nativeX(p) / (0.9 * halfWidth));
      const lower = pointAt(backArc, backArc.total * t);
      return lerp(lower, pointAt(topArc, topArc.total * t), clamp(nativeY(p) / depth));
    },
  };
  return {
    crownFront,
    crownBack,
    leaves,
    roll: openingEdge,
    opening,
    throat,
    viewBack,
    fittedFall,
    standRuns: leafSources.map(({ standRun }) => standRun),
    foldRuns: leafSources.map(({ foldRun }) => foldRun),
  };
}

const documentedFinishes = new Set<SeamFinish['kind']>([
  'overlocked',
  'plain-open-overlocked',
  'safety-four',
  'safety-five',
  'flatlock',
  'butted-zigzag',
]);

function finishMarks(sewing: ReturnType<typeof readSewing>, visible: readonly ProjectedPanel[]) {
  const marked = sewing.joins.filter(
    ({ seam }) => seam.finish && documentedFinishes.has(seam.finish.kind),
  );
  return {
    notes: marked.map(({ seam }, i) => ({
      number: i + 1,
      seam: seam.name,
      finish: seamFinishPresets[seam.finish!.kind].label,
    })),
    marks: marked.flatMap(({ sides }, i) => {
      for (const { pieceId, samples } of sides.flat()) {
        const station = arcMid(samples);
        const panel = visible.find((p) => p.id === pieceId && (!p.onFace || p.onFace(station)));
        if (panel) return [{ number: i + 1, at: panel.draw(station) }];
      }
      return [];
    }),
  };
}

function stitchPaths(fixture: ShirtFixture, panels: readonly ProjectedPanel[]): FlatPath[] {
  return panels.flatMap(({ id, draw, onFace }) => {
    const paths: FlatPath[] = [];
    const marks = [
      ...(fixture.authoredTopstitches ?? [])
        .filter(({ pieceId }) => pieceId === id)
        .map(({ points, finish }) => ({ points, stitch: authoredFlatStitch(finish) })),
      ...(fixture.authoredEdgeStitches?.get(id) ?? []).map(({ points, kind }) => ({
        points,
        stitch: edgeFlatStitch(kind),
      })),
    ];
    for (const { points, stitch } of marks) {
      let run: P[] = [];
      function flush() {
        if (run.length > 1) paths.push({ kind: 'stitch', points: run, stitch });
        run = [];
      }
      for (const point of points) {
        if (onFace && !onFace(point)) flush();
        else run.push(draw(point));
      }
      flush();
    }
    return paths;
  });
}

function panelHems(fixture: ShirtFixture, panel: ProjectedPanel, nativeHem: Line) {
  const { id, draw, onFace } = panel;
  const authored = fixture.authoredHems?.get(id);
  const edge = pathOf(nativeHem, false);
  if (!edge) return [];
  const paths: FlatPath[] = [];
  if (authored?.length) {
    for (const { sewing, cut, turns } of authored) {
      // The visible return edge is one turn wide, including on double-turn hems.
      const source = sewing.map((p, i) => lerp(cut[i]!, p, 1 + 1 / turns));
      if (!onFace || onFace(midpoint(first(source), last(source))))
        paths.push(flatFeature(source.map(draw), 'Hem fold'));
    }
    return paths;
  }
  const construction = shirtConstructionFeatures(fixture, id);
  if (!construction?.seamAllowance) return [];
  const recognized = fixture.exactShirtSource || draftMLowerHem(fixture, id).length > 0;
  const cut = pathOf(construction.seamAllowance.cut, true);
  if (!cut) return [];
  const checks = [0.2, 0.35, 0.65, 0.8]
    .map((t) => project(cut, pointAt(edge, edge.total * t)).d)
    .sort((a, b) => a - b);
  const depth = (checks[1]! + checks[2]!) / 2;
  if (depth < 2) return [];
  if (!recognized) {
    // A DXF can supply the turn as an internal line or as a deeper free-edge
    // allowance. A uniform allowance by itself is insufficient to declare a hem.
    const explicit = construction.internal.find(
      ({ closed, pts }) =>
        !closed &&
        pts.length > 1 &&
        dist(first(pts), last(pts)) > edge.total * 0.55 &&
        pts.every((p) => Math.abs(project(edge, p).d - depth) < Math.max(3, depth * 0.45)),
    );
    if (explicit) return [flatFeature(explicit.pts.map(draw), 'Hem fold')];
    const net = pathOf(construction.seamAllowance.sewing, true);
    if (!net) return [];
    const amount = Array.from(
      { length: 25 },
      (_, i) => project(cut, pointAt(net, (net.total * i) / 25)).d,
    ).sort((a, b) => a - b)[12]!;
    if (depth < amount * 1.5 + 2) return [];
  }
  const inset = Math.min(edge.total * 0.035, depth * 0.6);
  const steps = Math.max(4, Math.ceil(edge.total / 8));
  const stations = Array.from(
    { length: steps + 1 },
    (_, i) => inset + ((edge.total - 2 * inset) * i) / steps,
  );
  const points = stations.map((station) => {
    const p = pointAt(edge, station);
    // Use the net edge tangent, since the nearest cut point at a mitre may be on
    // the side seam. Reflect the actual amount of cloth toward the panel.
    const nearer = Math.min(1.5, inset * 0.8);
    const tangent = unit(pointAt(edge, station - nearer), pointAt(edge, station + nearer));
    const inward = normal(tangent);
    const outward = minus(sewPoint(cut, p), p);
    const sign = Math.sign(dot(outward, inward));
    return draw({ x: p.x - inward.x * depth * sign, y: p.y - inward.y * depth * sign });
  });
  return [flatFeature(points, 'Hem fold')];
}

function dartFolds(fixture: ShirtFixture, panels: readonly ProjectedPanel[]) {
  return (fixture.authoredDarts ?? []).flatMap(({ dart, guide, left, right }) => {
    const line = dart.kind === 'edge' ? [midpoint(left[0]!, right[0]!), ...guide] : guide;
    return panels
      .filter(({ id, onFace }) => id === dart.pieceId && (!onFace || line.every(onFace)))
      .map(({ draw }) => flatFeature(line.map(draw), 'Dart fold'));
  });
}

function visibleThread(paths: FlatPath[], silhouette: FlatPath) {
  const ring = silhouette.points;
  const boundary = pathOf(ring, true)!;
  const cross = (a: P, b: P) => a.x * b.y - a.y * b.x;
  return paths.flatMap((path) => {
    const runs: P[][] = [];
    let run: P[] = [];
    const flush = () => {
      if (run.length > 1) runs.push(run);
      run = [];
    };
    // Finishing laid on a free cut allowance turns to the inside of the
    // finished outline. Keep its actual authored position along that edge.
    const projectTurnedThread = (point: P) => {
      if (!path.stitch || path.stitch.kind === 'stitch-line' || pointInRing(point, ring))
        return point;
      const hit = project(boundary, point);
      if (hit.d < 0.01 || hit.d > 16) return point;
      const onEdge = pointAt(boundary, hit.s);
      const folded = lerp(point, onEdge, 2 + 0.8 / hit.d);
      return pointInRing(folded, ring) ? folded : point;
    };
    const placed = path.points.map(projectTurnedThread);
    for (let i = 1; i < placed.length; i++) {
      const from = placed[i - 1]!,
        to = placed[i]!;
      const axis = minus(to, from);
      const intersections = [0, 1];
      for (let j = 1; j < ring.length; j++) {
        const a = ring[j - 1]!,
          b = ring[j]!;
        const edge = minus(b, a),
          offset = minus(a, from);
        const determinant = cross(axis, edge);
        if (Math.abs(determinant) < 1e-10) continue;
        const t = cross(offset, edge) / determinant,
          u = cross(offset, axis) / determinant;
        if (t > 1e-7 && t < 1 - 1e-7 && u >= 0 && u <= 1) intersections.push(t);
      }
      intersections.sort((a, b) => a - b);
      for (let j = 1; j < intersections.length; j++) {
        const a = lerp(from, to, intersections[j - 1]!),
          b = lerp(from, to, intersections[j]!);
        if (dist(a, b) < 1e-4) continue;
        const mid = midpoint(a, b);
        if (!pointInRing(mid, ring) && project(boundary, mid).d > 0.03) {
          flush();
          continue;
        }
        if (run.length && dist(last(run), a) > 0.1) flush();
        if (!run.length) run.push(a);
        run.push(b);
      }
    }
    flush();
    return runs.map((points) => ({ ...path, points }));
  });
}

function fastenerPaths(
  fixture: ShirtFixture,
  fronts: readonly ReturnType<NonNullable<ReturnType<typeof frontPanel>>['layout']>[],
): FlatPath[] {
  const circles = (points: readonly P[], diameter: number) =>
    points.map(
      (center): FlatPath => ({
        kind: 'hardware',
        points: Array.from({ length: 19 }, (_, i) => {
          const angle = (Math.PI * i) / 9;
          return {
            x: center.x + (diameter / 2) * Math.cos(angle),
            y: center.y + (diameter / 2) * Math.sin(angle),
          };
        }),
      }),
    );
  const authored = effectiveShirtFasteners(fixture).flatMap((fastener) => {
    const panel =
      fronts.find(({ id }) => id === fastener.a.pieceId) ??
      fronts.find(({ id }) => id === fastener.b.pieceId);
    if (!panel) return [];
    const station = panel.id === fastener.a.pieceId ? fastener.a : fastener.b;
    return circles([panel.draw(fastenerPoint(fixture, station))], fastener.diameterMm);
  });
  return authored.length
    ? authored
    : circles(fronts.find(({ marks }) => marks.length)?.marks ?? [], 10);
}

function outline(points: Line): FlatPath {
  return { kind: 'outline', points: connect(points, [first(points)]) };
}
const seam = (points: Line): FlatPath => ({ kind: 'seam', points });

function placketRail(
  panel: ReturnType<NonNullable<ReturnType<typeof frontPanel>>['layout']>,
  height: number,
) {
  const { placketFold, placketLines, overlap } = panel;
  const fold =
    placketFold.length > 1
      ? placketFold
      : placketLines.find(
          (line) =>
            line.length >= 2 &&
            Math.abs(first(line).y - last(line).y) > height * 0.65 &&
            line.every(({ x }) => Math.abs(x) > overlap * 0.6 && Math.abs(x) < overlap * 1.6),
        );
  if (!overlap || !fold) return;
  return (first(fold).x + last(fold).x) / 2;
}

function frontThread(
  thread: FlatPath[],
  rails: readonly FlatPath[],
  height: number,
  collars: readonly Line[],
) {
  const edges = rails.map(({ points }) => pathOf(points, false)!);
  const collarEdges = collars
    .map((points) => pathOf(points, false))
    .filter((path): path is Path => Boolean(path));
  return thread.filter(({ points, stitch }) => {
    const top = first(points),
      bottom = last(points);
    // Signed M imports can contain coincident closure and edge guides on both
    // plies. The folds above are the visible construction on a buttoned shirt.
    if (
      stitch?.kind === 'stitch-line' &&
      Math.abs(top.y - bottom.y) > height * 0.45 &&
      edges.length === 2
    ) {
      const center = (edges[0]!.pts[0]!.x + edges[1]!.pts[0]!.x) / 2;
      if (
        points.every(({ x }) => Math.abs(x - center) < 0.65) ||
        edges.some((edge) => points.every((point) => project(edge, point).d < 0.85))
      )
        return false;
    }
    return (
      stitch?.kind !== 'stitch-line' ||
      !collarEdges.some((edge) => points.every((point) => project(edge, point).d < 0.8))
    );
  });
}

function assembledSide(
  left: BodySide,
  right: BodySide,
  sleeves: readonly { outline: Line }[],
  hem: Line,
  crown: Line,
) {
  return outline(
    connect(
      left.shoulder,
      sleeves[0]!.outline,
      left.side,
      hem,
      [...right.side].reverse(),
      [...sleeves[1]!.outline].reverse(),
      [...right.shoulder].reverse(),
      [...crown].reverse(),
    ),
  );
}

export function assembledShirtFlats(
  fixture: ShirtFixture,
  binding?: ShirtReference,
  frame?: ShirtClothFrame,
): ShirtFlats | undefined {
  const roles =
    binding ??
    (fixture.canonicalShirt
      ? shirtReferenceRoles.map(({ role }) => ({ role, pieceId: role }))
      : undefined);
  if (!roles) return;
  const id = (role: string) => roles.find((entry) => entry.role === role)?.pieceId ?? '';
  const sewing = readSewing(fixture);
  const sample = fitLandmarks(frame);
  const { arms, stage } = assembly.panelLayout;
  const rightArm = arms.find((arm) => arm.side === 'right');
  const leftArm = arms.find((arm) => arm.side === 'left');
  if (!rightArm || !leftArm) return;
  const frontIds = [id(rightArm.front), id(leftArm.front)] as const;
  const sleeveIds = [id(rightArm.piece), id(leftArm.piece)] as const;
  const { back: backRole, yoke, lining } = assembly.patternViews;
  const yokeId = id(yoke),
    backId = id(backRole),
    innerId = id(lining);
  const facing = id(stage.first),
    collarId = id(stage.second);
  if (![...frontIds, ...sleeveIds, yokeId, backId, innerId, facing, collarId].every(Boolean))
    return;
  const a = frontPanel(frontIds[0], sleeveIds[0], yokeId, backId, facing, fixture, sewing, -1);
  const b = frontPanel(frontIds[1], sleeveIds[1], yokeId, backId, facing, fixture, sewing, 1);
  if (!a || !b) return;
  const height = (a.height + b.height) / 2;
  const rawFronts = [a.layout(height), b.layout(height)] as const;
  const fittedRatio = fittedTorsoRatio(rawFronts, sample);
  const frontReduction = rawFronts.map(({ body }) => {
    const arm = last(body.armhole),
      hem = last(body.side);
    const chest = Math.abs(arm.x);
    return (
      chest - projectedChest(chest, Math.abs(hem.x), arm.y - last(body.shoulder).y, fittedRatio)
    );
  });
  const fronts = [
    a.layout(height, frontReduction[0]),
    b.layout(height, frontReduction[1]),
  ] as const;
  const issues: string[] = [];
  let backFold: BackFold | undefined;
  try {
    backFold = planAuthoredYoke(fixture, {
      yoke: yokeId,
      back: backId,
      facing: innerId,
    })?.finishedPattern;
  } catch {
    // An edited seam can leave the pleat's catches or fold rails unresolved.
    issues.push('Back pleat: check the fold guides and catches in Assembly Order.');
  }
  if (
    !backFold &&
    !issues.length &&
    fixture.authoredPatternMarks?.some((mark) => mark.pieceId === backId && mark.clothFold?.preFold)
  )
    issues.push('Back pleat: the fold guides could not be matched to the yoke.');
  const back = backPanels(
    sewing,
    backId,
    yokeId,
    facing,
    frontIds,
    sleeveIds,
    height,
    [fronts[0].body, fronts[1].body],
    backFold,
    fittedRatio,
  );
  if (!back) return;
  const rails = fronts.flatMap((panel) => {
    const x = placketRail(panel, height);
    return x === undefined ? [] : [{ x, id: panel.id }];
  });
  const leftRail = rails.find(({ x }) => x < 0);
  const rightRail = rails.find(({ x }) => x >= 0);
  const collar = collarPanels(
    sewing,
    collarId,
    facing,
    yokeId,
    fixture,
    fronts,
    back.neck,
    [leftRail?.x ?? -fronts[0].overlap, rightRail?.x ?? fronts[1].overlap],
    sample,
  );
  if (!collar) return;
  const rightSleeve = sleevePattern(sewing, sleeveIds[0], frontIds[0], yokeId, backId, sample);
  const leftSleeve = sleevePattern(sewing, sleeveIds[1], frontIds[1], yokeId, backId, sample);
  if (!rightSleeve || !leftSleeve) return;
  const { fittedPitch: rightPitch } = rightSleeve,
    { fittedPitch: leftPitch } = leftSleeve;
  const fittedPitch =
    leftPitch !== undefined && rightPitch !== undefined && Math.abs(rightPitch - leftPitch) < 0.26
      ? (rightPitch + leftPitch) / 2
      : undefined;
  const l = leftSleeve.fittedWidth,
    r = rightSleeve.fittedWidth;
  const fittedWidthFactor =
    l !== undefined && r !== undefined && Math.abs(r - l) < Math.max(r, l) * 0.24
      ? (l / leftSleeve.width + r / rightSleeve.width) / 2
      : undefined;
  const sleevesFront = [
    sleevePanel(rightSleeve, fronts[0].body, -1, false, fittedPitch, fittedWidthFactor),
    sleevePanel(leftSleeve, fronts[1].body, 1, false, fittedPitch, fittedWidthFactor),
  ];
  const sleevesBack = [
    sleevePanel(leftSleeve, back.views[0], -1, true, fittedPitch, fittedWidthFactor),
    sleevePanel(rightSleeve, back.views[1], 1, true, fittedPitch, fittedWidthFactor),
  ];
  if (sleevesFront.some((s) => !s) || sleevesBack.some((s) => !s)) return;
  const left = fronts[0].body,
    right = fronts[1].body;
  const centerY = (collar.leaves[0]!.close.y + collar.leaves[1]!.close.y) / 2;
  const overlap = Math.max(...fronts.map((panel) => panel.overlap));
  const buttonholePanels = new Set(
    (fixture.authoredFasteners ?? [])
      .filter(({ a, b }) => frontIds.includes(a.pieceId) && frontIds.includes(b.pieceId))
      .map(({ b }) => b.pieceId),
  );
  const placket = [leftRail, rightRail].flatMap((rail, i) =>
    rail
      ? [
          flatFeature(
            [collar.leaves[i]!.close, { x: rail.x, y: height }],
            buttonholePanels.size === 1 && !buttonholePanels.has(rail.id)
              ? 'Placket underlap'
              : 'Front overlap',
          ),
        ]
      : [],
  );
  const hemsFront = [...fronts, ...sleevesFront.map((s) => s!)].flatMap((panel) =>
    panelHems(fixture, panel, panel.nativeHem),
  );
  const hemsBack = [
    ...panelHems(fixture, { id: backId, draw: back.bodyDraw }, back.nativeHem),
    ...sleevesBack.map((s) => s!).flatMap((panel) => panelHems(fixture, panel, panel.nativeHem)),
  ];
  const frontPanels = [
    ...fronts,
    ...sleevesFront.map((s) => s!),
    ...collar.leaves.map(({ frame }) => frame),
  ];
  const rearPanels = [
    { id: yokeId, draw: back.yokeDraw },
    { id: backId, draw: back.bodyDraw },
    ...sleevesBack.map((s) => s!),
    collar.viewBack,
  ];
  const frontFinish = finishMarks(sewing, frontPanels);
  const backFinish = finishMarks(sewing, rearPanels);
  const frontOutline = assembledSide(
    left,
    right,
    sleevesFront.map((s) => s!),
    connect(centeredHem(left.hem), [...centeredHem(right.hem)].reverse()),
    collar.crownFront,
  );
  const front: FlatPath[] = [
    { ...collar.opening, kind: 'interior' },
    frontOutline,
    ...sleevesFront.map((sleeve) => seam(sleeve!.armholeLine)),
    ...collar.leaves.map(({ line }) => seam(line)),
    ...(collar.roll.length ? [flatFeature(collar.roll, 'Collar roll')] : []),
    ...collar.foldRuns.map((line) => seam(line)),
    ...collar.standRuns.map((line) => flatFeature(line, 'Collar stand')),
    ...(placket.length === 2 ? [seam(collar.throat)] : []),
    ...(placket.length
      ? placket
      : [
          seam([
            { x: overlap, y: centerY },
            { x: overlap, y: height },
          ]),
        ]),
    ...hemsFront,
    ...dartFolds(fixture, frontPanels),
    ...visibleThread(
      frontThread(
        stitchPaths(fixture, frontPanels),
        placket,
        height,
        collar.leaves.map(({ line }) => line),
      ),
      frontOutline,
    ),
    ...fastenerPaths(fixture, fronts),
  ];
  const [backLeft, backRight] = back.views;
  const rearOutline = assembledSide(
    backLeft,
    backRight,
    sleevesBack.map((s) => s!),
    backLeft.hem,
    collar.crownBack,
  );
  const rear: FlatPath[] = [
    rearOutline,
    ...sleevesBack.map((sleeve) => seam(sleeve!.armholeLine)),
    seam(back.neck),
    seam(back.join),
    ...back.pleat,
    ...hemsBack,
    ...dartFolds(fixture, rearPanels),
    ...visibleThread(stitchPaths(fixture, rearPanels), rearOutline),
  ];
  const linings = new Set([innerId, facing]);
  for (const { seam: operation, sides } of sewing.joins) {
    if (operation.zipper) issues.push(operation.name + ': zipper detail is in Assembly Order.');
    else if (
      !sewing.used.has(operation.id) &&
      !sides
        .flat()
        .every(
          ({ pieceId }) =>
            linings.has(pieceId) ||
            (roles.some((entry) => entry.pieceId === pieceId) &&
              sides.flat().some(({ pieceId }) => linings.has(pieceId))),
        )
    )
      issues.push(operation.name + ': the seam could not be placed on these views.');
  }
  for (const [pieceId, finishes] of fixture.authoredFinishes ?? []) {
    const name = fixture.pieceDisplayNames.get(pieceId) ?? pieceId;
    for (const finish of finishes) {
      const covered =
        (fixture.authoredHems?.get(pieceId)?.length && edgeFinishCatalog[finish.kind].turns > 0) ||
        fixture.authoredEdgeStitches?.get(pieceId)?.length;
      if (!covered && finish.kind !== 'allowance' && finish.kind !== 'raw')
        issues.push(
          name + ': ' + edgeFinishCatalog[finish.kind].label + ' detail is in the pattern.',
        );
    }
  }
  const points = [...front, ...rear].flatMap((item) => item.points);
  if (points.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return;
  const halfWidth = Math.max(...points.map(({ x }) => Math.abs(x)));
  const top = Math.min(...points.map(({ y }) => y));
  const bottom = Math.max(...points.map(({ y }) => y));
  const scale = 616 / (halfWidth * 2);
  const draw: Draw = (p) => ({ x: 320 + p.x * scale, y: 12 + (p.y - top) * scale });
  const normalize = (paths: FlatPath[]) =>
    paths.map((path) => ({
      ...path,
      points: (path.kind === 'stitch' || path.kind === 'hardware'
        ? path.points
        : simplify(path.points, false, 0.32)
      ).map(draw),
    }));
  return {
    source: 'pattern',
    fitAssisted:
      fittedPitch !== undefined ||
      fittedWidthFactor !== undefined ||
      fittedRatio !== undefined ||
      collar.fittedFall !== undefined,
    width: 640,
    height: (bottom - top) * scale + 24,
    front: normalize(front),
    back: normalize(rear),
    finishNotes: frontFinish.notes,
    constructionIssues: [...new Set(issues)],
    finishMarks: {
      front: frontFinish.marks.map((mark) => ({ ...mark, at: draw(mark.at) })),
      back: backFinish.marks.map((mark) => ({ ...mark, at: draw(mark.at) })),
    },
  };
}

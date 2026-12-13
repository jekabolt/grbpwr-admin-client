/**
 * Initial pose only: rolls one flat sleeve into the cone its own underarm seam describes and
 * seats that cone on the upper arm of the displayed body.
 *
 * The two arms of a sleeve's underarm seam are straight lines that meet at an apex, so the flat
 * piece is a sector of a developed cone. Mapping sector angle to azimuth is an isometry: rest
 * lengths, areas and the grain are untouched, and the two edges of the same piece end up one
 * seam gap apart instead of a full sleeve width apart. A rigid move of the whole piece can never
 * do that.
 *
 * Only world XYZ of the sleeve's own vertex range is written. Rest geometry, inverse mass (the
 * fourth lane), indices, UV and seam stations are inputs at most and are never changed.
 *
 * Body frame: metres, +Y up, +X subject-left (measurement-body-frame-v2).
 */

export const SLEEVE_PREWRAP_V1 = 'sleeve-prewrap/1' as const;

export type SleevePrewrapSideV1 = 'left' | 'right';
type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];
type Segment2 = readonly [Vec2, Vec2];

export type SleevePrewrapArmAxisV1 = Readonly<{
  side: SleevePrewrapSideV1;
  /** Axis point level with the innermost arm vertex (top of the shoulder cut). */
  rootM: Vec3;
  /** Unit direction from the shoulder towards the hand. */
  directionM: Vec3;
  /** Length of the upper-arm span the axis was fitted to. */
  spanM: number;
  /** Median and largest body radius about the axis over that span. */
  radiusM: number;
  maximumRadiusM: number;
}>;

export type SleevePrewrapInputV1 = Readonly<{
  side: SleevePrewrapSideV1;
  bodyPositionsM: Float32Array;
  bodyTriangles: Uint32Array;
  /** Flat native XY in millimetres, two per vertex, indexed like the world buffer. */
  materialPositionsMm: ArrayLike<number>;
  /** Pressed vertices in material XYZ millimetres, indexed within this sleeve. */
  pressedPositionsMm?: ReadonlyMap<number, Vec3>;
  /** The sleeve's cut outline in the same flat millimetres, XY pairs of a closed ring. */
  outlineMm: ArrayLike<number>;
  vertexOffset: number;
  vertexCount: number;
  /** Both arms of the sleeve's own underarm seam in flat millimetres, in any order. */
  underarmMm: readonly [Segment2, Segment2];
  /**
   * Rotation of the sleeve's current rigid placement. It only decides which way round the cone
   * is rolled, so the cap half that faced the front panel still faces it.
   */
  rigidRotationRowMajor: ArrayLike<number>;
  /** A material point on the cap run that sews to the front armhole. */
  frontCapPointMm?: Vec2;
  /** Opening left between the two underarm edges at mid seam. Default 12 mm. */
  seamGapM?: number;
  /**
   * Smallest accepted distance from the sleeve to the body, read on the cut outline and on the
   * carrier vertices inside it. Default 8 mm: it has to cover the chord sag of the carrier
   * grid on the cone (about 3 mm at 40 mm spacing) on top of the solver's own contact margin.
   */
  minimumBodyClearanceM?: number;
  /** How far down the arm the underarm point may slide to find that clearance. Default 0.3 m. */
  maximumSlideM?: number;
}>;

export type SleevePrewrapReportV1 = Readonly<{
  version: typeof SLEEVE_PREWRAP_V1;
  side: SleevePrewrapSideV1;
  /** False leaves the world buffer exactly as it was. */
  applied: boolean;
  reason: 'clear' | 'no-clear-position';
  arm: SleevePrewrapArmAxisV1;
  cone: Readonly<{
    sectorRad: number;
    halfAngleRad: number;
    openingRad: number;
    cuffRadiusM: number;
    armholeRadiusM: number;
  }>;
  /** Distance of the underarm point from the arm root along the axis. */
  slideM: number;
  /** Smallest signed distance to the body over the checked sleeve points at that position. */
  bodyClearanceM: number;
  pointsInsideBody: number;
  underarmGapM: Readonly<{ maximum: number; rms: number }>;
  /** The sleeve point that set the clearance: where it sits on the piece and on the cone. */
  limiting: Readonly<{ flatMm: Vec2; azimuthDeg: number; beyondUnderarmM: number }>;
}>;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + b[0] * t,
  a[1] + b[1] * t,
  a[2] + b[2] * t,
];
function unit(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]);
  if (!(length > 1e-9)) throw new RangeError('Sleeve pre-wrap met a degenerate direction.');
  return [a[0] / length, a[1] / length, a[2] / length];
}

/**
 * Finds the upper-arm axis of one side from the body's own vertices. The arm must be abducted
 * far enough to leave the torso silhouette (A- or T-pose); a hanging arm is refused.
 */
export function fitSleevePrewrapArmAxisV1(
  bodyPositionsM: Float32Array,
  side: SleevePrewrapSideV1,
): SleevePrewrapArmAxisV1 {
  const sign = side === 'left' ? 1 : -1;
  const count = bodyPositionsM.length / 3;
  if (!Number.isInteger(count) || count < 16)
    throw new RangeError('Sleeve pre-wrap needs body vertices as XYZ triples.');
  let minY = Infinity;
  let maxY = -Infinity;
  let reach = -Infinity;
  for (let i = 0; i < count; i++) {
    const y = bodyPositionsM[3 * i + 1]!;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    reach = Math.max(reach, sign * bodyPositionsM[3 * i]!);
  }
  const height = maxY - minY;
  if (!(height > 0) || !Number.isFinite(reach) || reach <= 0)
    throw new RangeError('Sleeve pre-wrap needs a finite upright body.');

  // Above the hips a lateral slice through the torso is tall; through an abducted arm it is short.
  const floorY = minY + 0.45 * height;
  const slice = 0.02;
  const sliceCount = Math.floor(reach / slice) + 1;
  const low = new Float64Array(sliceCount).fill(Infinity);
  const high = new Float64Array(sliceCount).fill(-Infinity);
  for (let i = 0; i < count; i++) {
    const lateral = sign * bodyPositionsM[3 * i]!;
    const y = bodyPositionsM[3 * i + 1]!;
    if (y < floorY || lateral < 0) continue;
    const index = Math.min(sliceCount - 1, Math.floor(lateral / slice));
    low[index] = Math.min(low[index]!, y);
    high[index] = Math.max(high[index]!, y);
  }
  let rootSlice = -1;
  for (let index = sliceCount - 1; index >= 0; index--) {
    if (high[index]! < low[index]!) continue;
    if (high[index]! - low[index]! > 0.18 * height) break;
    rootSlice = index;
  }
  const rootLateral = rootSlice * slice;
  const arm: number[] = [];
  if (rootSlice >= 0)
    for (let i = 0; i < count; i++)
      if (bodyPositionsM[3 * i + 1]! >= floorY && sign * bodyPositionsM[3 * i]! >= rootLateral)
        arm.push(i);
  if (arm.length < 24 || reach - rootLateral < 0.2)
    throw new RangeError('Sleeve pre-wrap needs an arm held clear of the torso.');
  const at = (i: number): Vec3 => [
    bodyPositionsM[3 * i]!,
    bodyPositionsM[3 * i + 1]!,
    bodyPositionsM[3 * i + 2]!,
  ];

  // Principal direction of the whole arm, pointing out and down.
  let centre: Vec3 = [0, 0, 0];
  for (const i of arm) centre = mix(centre, at(i), 1 / arm.length);
  const covariance = new Float64Array(9);
  for (const i of arm) {
    const p = at(i);
    for (let row = 0; row < 3; row++)
      for (let column = 0; column < 3; column++)
        covariance[3 * row + column] += (p[row]! - centre[row]!) * (p[column]! - centre[column]!);
  }
  let direction = unit([sign, -1, 0]);
  for (let pass = 0; pass < 48; pass++)
    direction = unit([
      covariance[0]! * direction[0] + covariance[1]! * direction[1] + covariance[2]! * direction[2],
      covariance[3]! * direction[0] + covariance[4]! * direction[1] + covariance[5]! * direction[2],
      covariance[6]! * direction[0] + covariance[7]! * direction[1] + covariance[8]! * direction[2],
    ]);
  if (sign * direction[0] - direction[1] < 0)
    direction = [-direction[0], -direction[1], -direction[2]];

  // Refit to the upper arm only: a line through the centres of its cross-sections.
  const station = 0.02;
  let span = 0;
  let start = 0;
  let radii: number[] = [];
  for (let pass = 0; pass < 4; pass++) {
    const e1 = unit(
      Math.abs(direction[2]) < 0.9 ? cross(direction, [0, 0, 1]) : cross(direction, [0, 1, 0]),
    );
    const e2 = cross(direction, e1);
    let minimum = Infinity;
    let maximum = -Infinity;
    const local = arm.map((i) => {
      const p = at(i);
      const offset: Vec3 = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]];
      const t = dot(offset, direction);
      minimum = Math.min(minimum, t);
      maximum = Math.max(maximum, t);
      return [t, dot(offset, e1), dot(offset, e2)] as const;
    });
    span = Math.min(0.32, 0.45 * (maximum - minimum));
    start = minimum;
    const stations = Math.floor((span - 0.05) / station);
    if (stations < 4) throw new RangeError('Sleeve pre-wrap found too short an upper arm.');
    const box = Array.from({ length: stations }, () => ({
      n: 0,
      u0: Infinity,
      u1: -Infinity,
      v0: Infinity,
      v1: -Infinity,
      r: 0,
    }));
    for (const [t, u, v] of local) {
      const index = Math.floor((t - minimum - 0.05) / station);
      const entry = box[index];
      if (index < 0 || !entry) continue;
      entry.n++;
      entry.u0 = Math.min(entry.u0, u);
      entry.u1 = Math.max(entry.u1, u);
      entry.v0 = Math.min(entry.v0, v);
      entry.v1 = Math.max(entry.v1, v);
      entry.r = Math.max(entry.r, Math.hypot(u, v));
    }
    const centres = box.flatMap(({ n, u0, u1, v0, v1 }, index) =>
      n < 6
        ? []
        : [[minimum + 0.05 + (index + 0.5) * station, (u0 + u1) / 2, (v0 + v1) / 2] as const],
    );
    if (centres.length < 4) throw new RangeError('Sleeve pre-wrap found too sparse an upper arm.');
    radii = box.filter(({ n }) => n >= 6).map(({ r }) => r);
    const meanT = centres.reduce((sum, [t]) => sum + t, 0) / centres.length;
    const meanU = centres.reduce((sum, [, u]) => sum + u, 0) / centres.length;
    const meanV = centres.reduce((sum, [, , v]) => sum + v, 0) / centres.length;
    let tt = 0;
    let tu = 0;
    let tv = 0;
    for (const [t, u, v] of centres) {
      tt += (t - meanT) ** 2;
      tu += (t - meanT) * (u - meanU);
      tv += (t - meanT) * (v - meanV);
    }
    const slopeU = tu / tt;
    const slopeV = tv / tt;
    centre = mix(mix(centre, e1, meanU - slopeU * meanT), e2, meanV - slopeV * meanT);
    direction = unit(mix(mix(direction, e1, slopeU), e2, slopeV));
  }
  radii.sort((a, b) => a - b);
  return {
    side,
    rootM: mix(centre, direction, start),
    directionM: direction,
    spanM: span,
    radiusM: radii[Math.floor(radii.length / 2)]!,
    maximumRadiusM: radii.at(-1)!,
  };
}

function closestDistanceSquared(p: Vec3, a: Vec3, b: Vec3, c: Vec3) {
  // Closest point on a triangle (Ericson, Real-Time Collision Detection 5.1.5).
  const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ap: Vec3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  let q: Vec3;
  if (d1 <= 0 && d2 <= 0) q = a;
  else {
    const bp: Vec3 = [p[0] - b[0], p[1] - b[1], p[2] - b[2]];
    const d3 = dot(ab, bp);
    const d4 = dot(ac, bp);
    const cp: Vec3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    const d5 = dot(ab, cp);
    const d6 = dot(ac, cp);
    const vc = d1 * d4 - d3 * d2;
    const vb = d5 * d2 - d1 * d6;
    const va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) q = b;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) q = mix(a, ab, d1 / (d1 - d3));
    else if (d6 >= 0 && d5 <= d6) q = c;
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) q = mix(a, ac, d2 / (d2 - d6));
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
      q = mix(b, [c[0] - b[0], c[1] - b[1], c[2] - b[2]], (d4 - d3) / (d4 - d3 + (d5 - d6)));
    else {
      const denominator = 1 / (va + vb + vc);
      q = mix(mix(a, ab, vb * denominator), ac, vc * denominator);
    }
  }
  return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
}

function rayCrosses(origin: Vec3, direction: Vec3, a: Vec3, b: Vec3, c: Vec3) {
  const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const h = cross(direction, e2);
  const determinant = dot(e1, h);
  if (Math.abs(determinant) < 1e-14) return false;
  const s: Vec3 = [origin[0] - a[0], origin[1] - a[1], origin[2] - a[2]];
  const u = dot(s, h) / determinant;
  if (u < 0 || u > 1) return false;
  const q = cross(s, e1);
  const v = dot(direction, q) / determinant;
  if (v < 0 || u + v > 1) return false;
  return dot(e2, q) / determinant > 0;
}

/** Developed cone of a sleeve: apex, centre line and sector, all in flat millimetres. */
function developSleeve(input: SleevePrewrapInputV1) {
  const [[a0, a1], second] = input.underarmMm;
  const along = (from: Vec2, to: Vec2): Vec2 => [to[0] - from[0], to[1] - from[1]];
  const da = along(a0, a1);
  // Pair the ends that lie on the same side of the sleeve.
  const [b0, b1] =
    da[0] * (second[1][0] - second[0][0]) + da[1] * (second[1][1] - second[0][1]) >= 0
      ? second
      : ([second[1], second[0]] as const);
  const db = along(b0, b1);
  const turn = da[0] * db[1] - da[1] * db[0];
  const sine = turn / (Math.hypot(da[0], da[1]) * Math.hypot(db[0], db[1]));
  if (!Number.isFinite(sine) || Math.abs(sine) < 0.02)
    throw new RangeError('Sleeve pre-wrap needs underarm edges that taper to an apex.');
  const lambda = ((b0[0] - a0[0]) * db[1] - (b0[1] - a0[1]) * db[0]) / turn;
  const apex: Vec2 = [a0[0] + lambda * da[0], a0[1] + lambda * da[1]];
  const middle: Vec2 = [(a0[0] + a1[0] + b0[0] + b1[0]) / 4, (a0[1] + a1[1] + b0[1] + b1[1]) / 4];
  const reach = Math.hypot(middle[0] - apex[0], middle[1] - apex[1]);
  const b: Vec2 = [(middle[0] - apex[0]) / reach, (middle[1] - apex[1]) / reach];
  const u: Vec2 = [b[1], -b[0]];
  const polar = ([x, y]: Vec2) => {
    const dx = x - apex[0];
    const dy = y - apex[1];
    return {
      rho: Math.hypot(dx, dy),
      phi: Math.atan2(dx * u[0] + dy * u[1], dx * b[0] + dy * b[1]),
    };
  };
  const ends = [a0, a1, b0, b1].map(polar);
  const sector = Math.abs((ends[0]!.phi + ends[1]!.phi) / 2 - (ends[2]!.phi + ends[3]!.phi) / 2);
  // The cap is whatever of the piece continues past one pair of seam ends.
  const { vertexOffset, vertexCount, materialPositionsMm: flat } = input;
  let near = Infinity;
  let far = -Infinity;
  for (let i = vertexOffset; i < vertexOffset + vertexCount; i++) {
    const h = (flat[2 * i]! - apex[0]) * b[0] + (flat[2 * i + 1]! - apex[1]) * b[1];
    near = Math.min(near, h);
    far = Math.max(far, h);
  }
  const edgeNear = Math.min(ends[0]!.rho, ends[1]!.rho, ends[2]!.rho, ends[3]!.rho);
  const edgeFar = Math.max(ends[0]!.rho, ends[1]!.rho, ends[2]!.rho, ends[3]!.rho);
  const capIsWide = far - edgeFar >= edgeNear - near;
  const rhoA = [ends[0]!.rho, ends[1]!.rho].sort((x, y) => x - y) as [number, number];
  const rhoB = [ends[2]!.rho, ends[3]!.rho].sort((x, y) => x - y) as [number, number];
  return { u, sector, polar, capIsWide, rhoA, rhoB };
}

/**
 * Wraps one sleeve around its arm, writing world XYZ of its own vertices into `worldXyzw`
 * (stride 4). Each side is independent: call it once per sleeve.
 */
export function prewrapSleeveV1(
  input: SleevePrewrapInputV1,
  worldXyzw: Float32Array,
): SleevePrewrapReportV1 {
  const { side, bodyPositionsM, bodyTriangles, vertexOffset, vertexCount } = input;
  const flat = input.materialPositionsMm;
  const seamGapM = input.seamGapM ?? 0.012;
  const requiredM = input.minimumBodyClearanceM ?? 0.008;
  const maximumSlideM = input.maximumSlideM ?? 0.3;
  if (
    !Number.isInteger(vertexOffset) ||
    !Number.isInteger(vertexCount) ||
    vertexOffset < 0 ||
    vertexCount < 3 ||
    (vertexOffset + vertexCount) * 4 > worldXyzw.length ||
    (vertexOffset + vertexCount) * 2 > flat.length ||
    bodyTriangles.length % 3 !== 0 ||
    input.outlineMm.length < 6 ||
    input.outlineMm.length % 2 !== 0 ||
    ![seamGapM, requiredM, maximumSlideM].every((value) => Number.isFinite(value) && value > 0)
  )
    throw new RangeError('Sleeve pre-wrap received an invalid vertex range or tolerance.');

  const arm = fitSleevePrewrapArmAxisV1(bodyPositionsM, side);
  const { u, sector, polar, capIsWide, rhoA, rhoB } = developSleeve(input);
  const rhoMiddleM = (rhoA[0] + rhoA[1] + rhoB[0] + rhoB[1]) * 0.00025;
  // Azimuth = k * sector angle. The opening is solved so the edges stay one seam gap apart.
  let opening = 0;
  for (let pass = 0; pass < 12; pass++)
    opening =
      2 * Math.asin(Math.min(1, (seamGapM * (2 * Math.PI - opening)) / (2 * rhoMiddleM * sector)));
  const k = (2 * Math.PI - opening) / sector;
  if (!(k > 1.0001)) throw new RangeError('Sleeve pre-wrap cannot close a sector this wide.');
  const cosine = Math.sqrt(1 - 1 / (k * k));

  // World frame of the cone. The centre line of the sleeve lies on the outer side of the arm.
  const towardShoulder: Vec3 = [-arm.directionM[0], -arm.directionM[1], -arm.directionM[2]];
  const axis = capIsWide ? towardShoulder : arm.directionM;
  const lateral: Vec3 = [side === 'left' ? 1 : -1, 0, 0];
  const outward = unit(mix(lateral, axis, -dot(lateral, axis)));
  const r = input.rigidRotationRowMajor;
  const rigidU: Vec3 = [
    r[0]! * u[0] + r[1]! * u[1],
    r[3]! * u[0] + r[4]! * u[1],
    r[6]! * u[0] + r[7]! * u[1],
  ];
  let tangent = cross(axis, outward);
  const frontAzimuth = input.frontCapPointMm && Math.sin(k * polar(input.frontCapPointMm).phi);
  const alignment =
    frontAzimuth !== undefined && Math.abs(frontAzimuth * tangent[2]) > 1e-4
      ? frontAzimuth * tangent[2]
      : dot(tangent, rigidU);
  if (alignment < 0) tangent = [-tangent[0], -tangent[1], -tangent[2]];

  const mapped = (point: Vec2) => {
    const { rho, phi } = polar(point);
    return { point, rhoM: rho * 0.001, azimuth: k * phi, depthM: 0 };
  };
  const carrier = Array.from({ length: vertexCount }, (_, index) => {
    const pressed = input.pressedPositionsMm?.get(index);
    return pressed
      ? { ...mapped([pressed[0], pressed[1]]), depthM: pressed[2] * 0.001 }
      : mapped([flat[2 * (vertexOffset + index)]!, flat[2 * (vertexOffset + index) + 1]!]);
  });
  // Cloth is the cut, not its carrier grid: clearance is read on the cut outline and on the
  // carrier vertices inside it. Carrier vertices past the outline only extend the same cone.
  const outline = input.outlineMm;
  const outlineCount = outline.length / 2;
  const insideOutline = ([x, y]: Vec2) => {
    let inside = false;
    for (let i = 0, j = outlineCount - 1; i < outlineCount; j = i++) {
      const yi = outline[2 * i + 1]!;
      const yj = outline[2 * j + 1]!;
      if (yi > y !== yj > y) {
        const xi = outline[2 * i]!;
        if (x < xi + ((outline[2 * j]! - xi) * (y - yi)) / (yj - yi)) inside = !inside;
      }
    }
    return inside;
  };
  const checks = carrier.filter(
    ({ point }, index) => input.pressedPositionsMm?.has(index) || insideOutline(point),
  );
  const stride = Math.max(1, Math.floor(outlineCount / 160));
  for (let i = 0; i < outlineCount; i += stride)
    checks.push(mapped([outline[2 * i]!, outline[2 * i + 1]!]));

  const armholeRhoM = (capIsWide ? rhoA[1] + rhoB[1] : rhoA[0] + rhoB[0]) * 0.0005;
  const cuffRhoM = (capIsWide ? rhoA[0] + rhoB[0] : rhoA[1] + rhoB[1]) * 0.0005;
  const place = (apexM: Vec3, rhoM: number, azimuth: number, depthM = 0): Vec3 => {
    // Surface offsets follow the cone normal. A pressed hem remains inside the
    // rolled sleeve instead of being flattened back onto its material chart.
    const radius = rhoM / k + depthM * cosine;
    const onAxis = mix(apexM, axis, rhoM * cosine - depthM / k);
    return mix(
      mix(onAxis, outward, radius * Math.cos(azimuth)),
      tangent,
      radius * Math.sin(azimuth),
    );
  };
  // The underarm point sits `slideM` down the arm from its root.
  const apexAt = (slideM: number) =>
    mix(mix(arm.rootM, arm.directionM, slideM), axis, -armholeRhoM * cosine);

  type Triangle = readonly [Vec3, Vec3, Vec3];
  const vertex = (i: number): Vec3 => [
    bodyPositionsM[3 * i]!,
    bodyPositionsM[3 * i + 1]!,
    bodyPositionsM[3 * i + 2]!,
  ];
  const body: { corners: Triangle; low: Vec3; high: Vec3 }[] = [];
  for (let t = 0; t < bodyTriangles.length; t += 3) {
    const corners: Triangle = [
      vertex(bodyTriangles[t]!),
      vertex(bodyTriangles[t + 1]!),
      vertex(bodyTriangles[t + 2]!),
    ];
    const lane = (pick: (...values: number[]) => number): Vec3 => [
      pick(corners[0][0], corners[1][0], corners[2][0]),
      pick(corners[0][1], corners[1][1], corners[2][1]),
      pick(corners[0][2], corners[1][2], corners[2][2]),
    ];
    body.push({ corners, low: lane(Math.min), high: lane(Math.max) });
  }
  // The inside test casts a slightly skewed lateral ray so it never runs along a mesh edge.
  const ray = unit([side === 'left' ? 1 : -1, 0.0131, 0.0173]);
  // For either arm, Y and Z increase along the ray. Bound its travel in
  // each by the far side of the triangle's X interval. Retain boundary hits.
  const rayY = ray[1] / Math.abs(ray[0]);
  const rayZ = ray[2] / Math.abs(ray[0]);
  const padM = 1e-9;

  /** Signed clearance of the cloth at one station; `quick` stops at the first failing point. */
  const measure = (slideM: number, quick: boolean) => {
    const apexM = apexAt(slideM);
    const points = checks.map(({ rhoM, azimuth, depthM }) => place(apexM, rhoM, azimuth, depthM));
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (const p of points)
      for (let lane = 0; lane < 3; lane++) {
        low[lane] = Math.min(low[lane]!, p[lane]!);
        high[lane] = Math.max(high[lane]!, p[lane]!);
      }
    const margin = quick ? requiredM : 0.06;
    const nearby: typeof body = [];
    const inLine: typeof body = [];
    for (const triangle of body) {
      const within = (lane: number, pad: number) =>
        triangle.high[lane]! >= low[lane]! - pad && triangle.low[lane]! <= high[lane]! + pad;
      if (!within(1, margin) || !within(2, margin)) continue;
      if (within(1, 0.01) && within(2, 0.01)) inLine.push(triangle);
      if (within(0, margin)) nearby.push(triangle);
    }
    let clearance = Infinity;
    let limiting = 0;
    let inside = 0;
    for (let index = 0; index < points.length; index++) {
      const p = points[index]!;
      let best = Infinity;
      for (const { low: lo, high: hi, corners } of nearby) {
        // Squared distance to the box bounds the triangle distance from below.
        const dx = Math.max(0, lo[0] - p[0], p[0] - hi[0]);
        const dy = Math.max(0, lo[1] - p[1], p[1] - hi[1]);
        const dz = Math.max(0, lo[2] - p[2], p[2] - hi[2]);
        if (dx * dx + dy * dy + dz * dz > best + 1e-12) continue;
        best = Math.min(best, closestDistanceSquared(p, corners[0], corners[1], corners[2]));
      }
      let distance = Math.sqrt(best);
      if (!quick || distance >= requiredM) {
        let crossings = 0;
        for (const { low: lo, high: hi, corners } of inLine) {
          if (hi[1] < p[1] - padM || hi[2] < p[2] - padM) continue;
          const reach = ray[0] > 0 ? hi[0] - p[0] : p[0] - lo[0];
          if (
            reach < -padM ||
            lo[1] > p[1] + reach * rayY + padM ||
            lo[2] > p[2] + reach * rayZ + padM
          )
            continue;
          if (rayCrosses(p, ray, corners[0], corners[1], corners[2])) crossings++;
        }
        if (crossings % 2 === 1) {
          inside++;
          distance = -distance;
        }
      }
      if (distance < clearance) {
        clearance = distance;
        limiting = index;
      }
      if (quick && clearance < requiredM) break;
    }
    return { slideM, apexM, clearance, inside, limiting };
  };

  // Nearest the shoulder first: the first station where the whole sleeve clears the body.
  let found: number | undefined;
  let closest = { slideM: 0, clearance: -Infinity };
  for (let slideM = 0; slideM <= maximumSlideM + 1e-9 && found === undefined; slideM += 0.005) {
    const trial = measure(slideM, true);
    if (trial.clearance >= requiredM) found = slideM;
    else if (trial.clearance > closest.clearance) closest = trial;
  }
  const applied = found !== undefined;
  const chosen = measure(found ?? closest.slideM, false);

  // Stations paired the way the seam is sewn: equal fractions from the cuff on both edges.
  let gapSquares = 0;
  let gapMaximum = 0;
  const edgeAzimuth = Math.PI - opening / 2;
  for (let index = 0; index <= 16; index++) {
    const t = index / 16;
    const pa = place(chosen.apexM, (rhoA[0] + t * (rhoA[1] - rhoA[0])) * 0.001, edgeAzimuth);
    const pb = place(chosen.apexM, (rhoB[0] + t * (rhoB[1] - rhoB[0])) * 0.001, -edgeAzimuth);
    const gap = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
    gapSquares += gap * gap;
    gapMaximum = Math.max(gapMaximum, gap);
  }

  if (applied) {
    const next = carrier.map(({ rhoM, azimuth, depthM }) =>
      place(chosen.apexM, rhoM, azimuth, depthM),
    );
    if (!next.every((p) => p.every(Number.isFinite)))
      throw new RangeError('Sleeve pre-wrap produced a non-finite position.');
    next.forEach((p, index) => worldXyzw.set(p, 4 * (vertexOffset + index)));
  }
  const worst = checks[chosen.limiting]!;
  return {
    version: SLEEVE_PREWRAP_V1,
    side,
    applied,
    reason: applied ? 'clear' : 'no-clear-position',
    arm,
    cone: {
      sectorRad: sector,
      halfAngleRad: Math.asin(1 / k),
      openingRad: opening,
      cuffRadiusM: cuffRhoM / k,
      armholeRadiusM: armholeRhoM / k,
    },
    slideM: chosen.slideM,
    bodyClearanceM: chosen.clearance,
    pointsInsideBody: chosen.inside,
    underarmGapM: { maximum: gapMaximum, rms: Math.sqrt(gapSquares / 17) },
    limiting: {
      flatMm: worst.point,
      azimuthDeg: (worst.azimuth * 180) / Math.PI,
      beyondUnderarmM: (capIsWide ? 1 : -1) * (worst.rhoM - armholeRhoM) * cosine,
    },
  };
}

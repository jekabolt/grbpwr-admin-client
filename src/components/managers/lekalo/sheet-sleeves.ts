import { pathOf, pointAt } from 'lib/grade-map/geom';
import { pairSeamChain } from './seam-chain';
import { sheetStitchIntervals } from './sheet-walk';
import {
  fitSleevePrewrapArmAxisV1,
  type SleevePrewrapArmAxisV1,
} from 'components/managers/lekalo/vendor/lib/cloth/domain/sleeve-prewrap-v1';
import type { ShirtFixture, ShirtPoint, ShirtSide } from './fixture';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import { samePlacement } from './torso-placement';
import { sleeveSlideM } from './sheet-sleeve-clearance';
import { startRearCorners } from './sheet-corner-start';
import type { ShirtPlacement } from './simulation';

type Range = { pieceId: string; vertexOffset: number; vertexCount: number };
type Mark = { side: 'left' | 'right'; back: boolean; inner: boolean };
type Strip = {
  range: Range;
  back: boolean;
  inner: boolean;
  u: number[];
  s: number[];
  width: number;
  radius?: number;
  at: (p: ShirtPoint) => { u: number; s: number };
};
type Seam = { front: ShirtSide; back: ShirtSide };
const clearance = 2 * SELF_GAP;

// The two long joins of a sleeve go from the cap to the cuff.
// Use the mean direction of those two chords for the grain-plane
// rotation. The highest shared join gives a common axial origin.
function develop(
  range: Range,
  mark: Mark,
  joins: Seam[],
  flat: ArrayLike<number>,
): Strip | undefined {
  const edges = joins.map((j) => {
    const side = mark.back ? j.back : j.front;
    const points = side.fitSewingSamples ?? side.samples;
    const a = points[0]!,
      b = points.at(-1)!;
    return a.y > b.y ? { top: a, bottom: b } : { top: b, bottom: a };
  });
  const [a, b] = edges;
  if (
    !a ||
    !b ||
    edges.length !== 2 ||
    a.top.y === a.bottom.y ||
    b.top.y === b.bottom.y ||
    (a.top.x - b.top.x) * (a.bottom.x - b.bottom.x) <= 0
  )
    return;
  const dx = a.bottom.x + b.bottom.x - a.top.x - b.top.x;
  const dy = a.bottom.y + b.bottom.y - a.top.y - b.top.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0) || a.top.y === b.top.y || a.top.x === b.top.x) return;
  const start = a.top.y > b.top.y ? a.top : b.top;
  const u: number[] = [],
    s: number[] = [];
  let lo = Infinity,
    hi = -Infinity;
  for (let i = range.vertexOffset; i < range.vertexOffset + range.vertexCount; i++) {
    const x = flat[2 * i]! - start.x,
      y = flat[2 * i + 1]! - start.y;
    const across = (y * dx - x * dy) / (1000 * length);
    u.push(across);
    s.push((x * dx + y * dy) / (1000 * length));
    lo = Math.min(lo, across);
    hi = Math.max(hi, across);
  }
  if (!(hi > lo)) return;
  return {
    range,
    back: mark.back,
    inner: mark.inner,
    s,
    width: hi - lo,
    u: u.map((v) => v - (lo + hi) / 2),
    at(p) {
      const x = p.x - start.x,
        y = p.y - start.y;
      return {
        u: (y * dx - x * dy) / (1000 * length) - (lo + hi) / 2,
        s: (x * dx + y * dy) / (1000 * length),
      };
    },
  };
}

function strips(
  fixture: ShirtFixture,
  marked: ReadonlyMap<string, Mark>,
  side: Mark['side'],
  ranges: readonly Range[],
  flat: ArrayLike<number>,
) {
  const pairs = new Map<string, Seam[]>();
  for (const seam of fixture.seams) {
    if (seam.sideATail || seam.sideBTail) continue;
    const a = marked.get(seam.sideA.pieceId),
      b = marked.get(seam.sideB.pieceId);
    if (!a || !b || a.side !== side || b.side !== side || a.back === b.back || a.inner !== b.inner)
      continue;
    const front = a.back ? seam.sideB : seam.sideA,
      back = a.back ? seam.sideA : seam.sideB;
    const key = JSON.stringify([front.pieceId, back.pieceId]);
    pairs.set(key, [...(pairs.get(key) ?? []), { front, back }]);
  }
  const result: Strip[] = [];
  const layers = new Set<boolean>();
  for (const joins of pairs.values()) {
    if (joins.length !== 2) continue;
    const pair = joins[0]!;
    const front = ranges.find((r) => r.pieceId === pair.front.pieceId);
    const back = ranges.find((r) => r.pieceId === pair.back.pieceId);
    if (!front || !back) return;
    const f = develop(front, marked.get(front.pieceId)!, joins, flat);
    const b = develop(back, marked.get(back.pieceId)!, joins, flat);
    if (!f || !b || layers.has(f.inner)) return;
    layers.add(f.inner);
    result.push(f, b);
  }
  if (result.length && layers.has(false)) return result;
}
type Triangle = readonly [number, number, number];

// The maximum intrusion of a chord of arc length w is bounded by
// w² / (8 r). The bound holds across the triangle interior too.
function outerRadius(inner: number, panels: Strip[], faces: readonly Triangle[]) {
  let spread = 0;
  let length = 0;
  for (const p of panels) {
    length += p.width;
    const start = p.range.vertexOffset;
    for (const [a, b, c] of faces) {
      if (a < start || a >= start + p.range.vertexCount) continue;
      const x = p.u[a - start]!,
        y = p.u[b - start]!,
        z = p.u[c - start]!;
      spread = Math.max(spread, Math.max(x, y, z) - Math.min(x, y, z));
    }
  }
  const r = inner + SELF_GAP;
  return Math.max(
    (length + 2 * clearance) / (2 * Math.PI),
    (r + Math.hypot(r, spread / Math.SQRT2)) / 2,
  );
}

function armRadius(arm: SleevePrewrapArmAxisV1, body: Float32Array, reach: number) {
  const d = arm.directionM;
  let radius = arm.maximumRadiusM;
  for (let i = 0; i < body.length; i += 3) {
    const x = body[i]! - arm.rootM[0],
      y = body[i + 1]! - arm.rootM[1],
      z = body[i + 2]! - arm.rootM[2];
    if (x * d[0] < 0) continue;
    const s = x * d[0] + y * d[1] + z * d[2];
    if (s < 0 || s > reach) continue;
    const r = Math.hypot(x - s * d[0], y - s * d[1], z - s * d[2]);
    if (r <= 2 * arm.maximumRadiusM) radius = Math.max(radius, r);
  }
  return radius;
}
// A facing sewn to both layers at the wrist is a separate strip.
// Align it along the common seam in developed coordinates. Circular
// averaging keeps points next to one another over the chart's cut.
function wristStrip(
  fixture: ShirtFixture,
  strips: Strip[],
  range: Range,
  flat: ArrayLike<number>,
  r: number,
) {
  const ring = new Map(strips.map((p) => [p.range.pieceId, p]));
  const host = new Set<boolean>();
  let x = 0,
    z = 0,
    down = 0,
    weight = 0;
  for (const seam of fixture.seams.flatMap(sheetStitchIntervals)) {
    if (
      ![seam.sideA, ...(seam.sideATail ?? []), seam.sideB, ...(seam.sideBTail ?? [])].some(
        (s) => s.pieceId === range.pieceId,
      )
    )
      continue;
    const paths = new Map(
      [seam.sideA, ...(seam.sideATail ?? []), seam.sideB, ...(seam.sideBTail ?? [])].map((p) => [
        p,
        pathOf(p.fitSewingSamples ?? p.samples, false),
      ]),
    );
    if ([...paths.values()].some((p) => !p?.total)) return;
    const arc = (p: ShirtSide) => paths.get(p)!;
    const run = (p: ShirtSide) => {
      const path = arc(p);
      const side = { ...p, lengthMm: path.total };
      paths.set(side, path);
      return side;
    };
    const data = pairSeamChain(
      {
        ...seam,
        sideA: run(seam.sideA),
        sideB: run(seam.sideB),
        sideATail: seam.sideATail?.map(run),
        sideBTail: seam.sideBTail?.map(run),
      },
      Number.MAX_VALUE,
    );
    for (const [i, pair] of data.pairs.entries()) {
      const [a, b] = pair.a.side.pieceId === range.pieceId ? [pair.a, pair.b] : [pair.b, pair.a];
      if (a.side.pieceId !== range.pieceId) continue;
      const p = ring.get(b.side.pieceId);
      if (!p) continue;
      host.add(p.inner);
      const pa = pointAt(arc(a.side), a.fraction * a.side.lengthMm);
      const q = p.at(pointAt(arc(b.side), b.fraction * b.side.lengthMm));
      const angle = q.u / p.radius! + (p.back ? Math.PI : 0) - pa.x / (1000 * r);
      const w = data.weightsM[i]!;
      x += w * Math.sin(angle);
      z += w * Math.cos(angle);
      down += w * (q.s + pa.y / 1000);
      weight += w;
    }
  }
  if (host.size !== 2 || !(weight > 0) || !Math.hypot(x, z)) return;
  const u: number[] = [],
    s: number[] = [],
    delta = Math.atan2(x, z);
  const at = (p: ShirtPoint) => ({ u: p.x / 1000 + delta * r, s: down / weight - p.y / 1000 });
  for (let i = range.vertexOffset; i < range.vertexOffset + range.vertexCount; i++) {
    const q = at({ x: flat[2 * i]!, y: flat[2 * i + 1]! });
    u.push(q.u);
    s.push(q.s);
  }
  return { range, back: false, inner: true, u, s, width: Math.max(...u) - Math.min(...u), at };
}

// Map a flat chart to a cylinder without scaling the material.
// Both panels meet at the two side generators, leaving room for
// contact and a separate, concentric lining.
function wrap(arm: SleevePrewrapArmAxisV1, strips: Strip[], phase: number, world: Float32Array) {
  const d = arm.directionM;
  const scale = Math.hypot(d[0], d[1]);
  if (!(scale > 0)) return;
  const right = [-d[1] / scale, d[0] / scale, 0];
  const front = [(-d[0] * d[2]) / scale, (-d[1] * d[2]) / scale, scale];
  for (const part of strips) {
    const r = part.radius!;
    for (let i = 0; i < part.range.vertexCount; i++) {
      const along = part.s[i]!;
      const angle = part.u[i]! / r + phase + (part.back ? Math.PI : 0);
      const x = r * Math.sin(angle),
        z = r * Math.cos(angle);
      for (let k = 0; k < 3; k++) {
        world[(part.range.vertexOffset + i) * 4 + k] =
          arm.rootM[k]! + along * d[k]! + right[k]! * x + front[k]! * z;
      }
    }
  }
}

type Point3 = readonly [number, number, number];
export type SleeveLayers = {
  inner: string[];
  outer: string[];
  axisM: readonly [Point3, Point3];
};

export function placeSheetSleeves(
  fixture: ShirtFixture,
  placements: readonly ShirtPlacement[],
  defaults: readonly ShirtPlacement[],
  ranges: readonly Range[],
  bodyPositionsM: Float32Array,
  bodyTriangles: Uint32Array,
  flat: ArrayLike<number>,
  world: Float32Array,
  faces: readonly Triangle[],
) {
  const marked = fixture.sheetLayers?.sleeves;
  const wrapped: SleeveLayers[] = [];
  if (!marked?.size || !bodyTriangles.length || !faces.length) return wrapped;
  for (const side of ['left', 'right'] as const) {
    const group = [...marked].filter(([, m]) => m.side === side);
    if (
      !group.length ||
      group.some(([id]) => {
        const placed = placements.find((p) => p.pieceId === id);
        return (
          !placed ||
          !samePlacement(
            placed,
            defaults.find((p) => p.pieceId === id),
          )
        );
      })
    )
      continue;
    const panels = strips(fixture, marked, side, ranges, flat);
    if (!panels) continue;
    let arm: SleevePrewrapArmAxisV1;
    try {
      arm = fitSleevePrewrapArmAxisV1(bodyPositionsM, side);
    } catch {
      continue;
    } // A low arm has no separate silhouette.
    const rest = group.filter(([id]) => !panels.some((p) => p.range.pieceId === id));
    const lining = panels.filter((p) => p.inner),
      shell = panels.filter((p) => !p.inner);
    const reach = Math.max(...panels.map((p) => Math.max(...p.s)));
    const body = armRadius(arm, bodyPositionsM, reach);
    const radius = lining.length ? outerRadius(body, lining, faces) : body;
    for (const p of lining) p.radius = radius;
    const shellRadius = outerRadius(radius, shell, faces);
    for (const p of shell) p.radius = shellRadius;
    if (rest.length) {
      if (rest.length !== 1) continue;
      const other = ranges.find((r) => r.pieceId === rest[0]![0]);
      const first = other && wristStrip(fixture, panels, other, flat, radius);
      if (!other || !first) continue;
      const middle = outerRadius(radius, [first], faces);
      const outside = outerRadius(middle, shell, faces);
      for (const p of shell) p.radius = outside;
      const facing = wristStrip(fixture, panels, other, flat, middle);
      if (!facing) continue;
      panels.push({ ...facing, radius: middle });
    }
    // Aim the cap away from the torso. Everything on this arm shares
    // the same rotation, including the strip between lining and shell.
    const crown = shell.reduce((a, b) => (Math.min(...a.s) < Math.min(...b.s) ? a : b));
    const tip = crown.s.indexOf(Math.min(...crown.s));
    const phase =
      ((side === 'left' ? 1 : -1) * Math.PI) / 2 -
      (crown.back ? Math.PI : 0) -
      crown.u[tip]! / crown.radius!;
    if (
      !Number.isFinite(phase) ||
      !panels.every(
        (p) =>
          p.radius &&
          Number.isFinite(p.radius) &&
          p.u.every(Number.isFinite) &&
          p.s.every(Number.isFinite),
      )
    )
      continue;
    wrap(arm, panels, phase, world);
    const [dx, dy, dz] = arm.directionM;
    const slide = sleeveSlideM(
      arm.directionM,
      arm.maximumRadiusM,
      SELF_GAP,
      world,
      faces,
      panels.map((p) => p.range),
      bodyPositionsM,
      bodyTriangles,
    );
    if (slide)
      for (const { range } of panels) {
        for (let i = range.vertexOffset; i < range.vertexOffset + range.vertexCount; i++) {
          for (let k = 0; k < 3; k++)
            world[i * 4 + k] = world[i * 4 + k]! + arm.directionM[k]! * slide;
        }
      }
    // Report only the two complete shells that were actually wrapped.
    // The wrist facing joins their ends, and is not a third sleeve.
    if (lining.length && reach > 0) {
      const [x, y, z] = arm.rootM;
      const at = (s: number): Point3 => [x + dx * s, y + dy * s, z + dz * s];
      wrapped.push({
        inner: lining.map((p) => p.range.pieceId),
        outer: shell.map((p) => p.range.pieceId),
        axisM: [at(slide), at(slide + reach)],
      });
    }
  }
  return wrapped;
}

export function placeSheetGarment(...args: Parameters<typeof placeSheetSleeves>) {
  startRearCorners(...args);
  return placeSheetSleeves(...args);
}

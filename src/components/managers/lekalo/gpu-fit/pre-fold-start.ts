import { Quaternion, Vector3 } from 'three';
import { panelBands, stackBands } from './stack-bands';
import type { FoldVec2, SceneFoldLine } from './fold-terms';

/** A point `d` (m, + on the turning side) across a fold of `turn` radians spread over a band `width` wide,
 * laid onto the fold: its distance across the line and its lift off the pattern's plane. */
export function foldProfile(d: number, width: number, turn: number): [number, number] {
  const start = -width / 2;
  if (d <= start || turn <= 0) return [d, 0];
  const r = width / turn,
    phi = Math.min(d - start, width) / r;
  const x = start + r * Math.sin(phi),
    z = r * (1 - Math.cos(phi));
  if (d <= width / 2) return [x, z];
  const past = d - width / 2;
  return [x + past * Math.cos(turn), z + past * Math.sin(turn)];
}

export type Turn = Pick<SceneFoldLine, 'path' | 'side' | 'angle' | 'toward'> & { widthM: number };
export function normalizedTurn<T extends { angle: number; toward: 'inside' | 'outside' }>(fold: T) {
  return fold.angle <= 180
    ? fold
    : {
        ...fold,
        angle: 360 - fold.angle,
        toward: (fold.toward === 'inside' ? 'outside' : 'inside') as T['toward'],
      };
}

// Distance and local bend axis measured on the original pattern, independently of triangle edges.
function section([x, y]: FoldVec2, line: Turn) {
  let best = Infinity,
    d = 0,
    nx = 0,
    ny = 0;
  for (let i = 1; i < line.path.length; i++) {
    const [ax, ay] = line.path[i - 1]!,
      [bx, by] = line.path[i]!;
    const dx = bx - ax,
      dy = by - ay,
      l = Math.hypot(dx, dy);
    if (!l) continue;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (l * l)));
    const miss = Math.hypot(x - ax - u * dx, y - ay - u * dy);
    if (miss >= best) continue;
    best = miss;
    nx = (-line.side * dy) / l;
    ny = (line.side * dx) / l;
    d = (x - ax) * nx + (y - ay) * ny;
  }
  return { d, nx, ny };
}

// Two opposite turns share a section through the first crease. Integrate their signed
// curvatures together, including the overlap where a dart closes to a single point.
// Rotating the whole remaining flap by a partly bent frame there would kink the hem.
function returnSection(uv: FoldVec2, a: Turn, b: Turn) {
  const u = section(uv, a);
  const foot: FoldVec2 = [uv[0] - u.d * u.nx, uv[1] - u.d * u.ny];
  const v = section(foot, b);
  const dot = u.nx * v.nx + u.ny * v.ny;
  if (dot <= 0) return;
  // Two guides ending at a common tip describe a taper. Beyond the
  // tip the material is flat. Allow the same 0.1 mm as the guide joiner.
  const ends = [0, a.path.length - 1];
  const tip = ends.find((i) =>
    [b.path[0]!, b.path.at(-1)!].some(
      (q) => Math.hypot(a.path[i]![0] - q[0], a.path[i]![1] - q[1]) < 0.0001,
    ),
  );
  if (tip !== undefined) {
    const p = a.path[tip]!,
      next = a.path[tip === 0 ? 1 : tip - 1]!;
    if ((foot[0] - p[0]) * (next[0] - p[0]) + (foot[1] - p[1]) * (next[1] - p[1]) <= 0)
      return new Vector3(...uv, 0);
  }
  const depth = -v.d / dot;
  const radii = [a.widthM / 2, b.widthM / 2];
  const [ra, rb] = radii as [number, number];
  if (!ra || !rb) return;
  const start = Math.min(-ra, depth - rb);
  function integrate(end: number) {
    if (end <= start) return { x: end, z: 0 };
    const bounds = [-ra, ra, depth - rb, depth + rb]
      .filter((x) => x > start && x < end)
      .sort((x, y) => x - y);
    let angle = 0,
      x = start,
      z = 0,
      last = start;
    for (const along of [...bounds, end]) {
      const middle = (last + along) / 2;
      const k =
        (((Math.abs(middle) < ra ? a.angle / a.widthM : 0) -
          (Math.abs(middle - depth) < rb ? b.angle / b.widthM : 0)) *
          Math.PI) /
        180;
      const delta = (along - last) * k;
      const span = delta === 0 ? along - last : (2 * Math.sin(delta / 2)) / k;
      x += span * Math.cos(angle + delta / 2);
      z += span * Math.sin(angle + delta / 2);
      angle += delta;
      last = along;
    }
    return { x, z };
  }
  let { x, z } = integrate(u.d);
  // Distribute the take-up of a tapered return equally across the two
  // wings. A single moving wing would bear all the in-plane shear.
  if (tip !== undefined) {
    const far = Math.max(ra, depth + rb);
    const total = integrate(far);
    x += (far - total.x) / 2;
    z -= total.z / 2;
  }
  return new Vector3(foot[0] + x * u.nx, foot[1] + x * u.ny, a.toward === 'outside' ? -z : z);
}

// Tangents and bisectors depend only on the immutable pattern path.
// Compute them once for the whole mesh, including its boundary cuts.
function prepareCurve(path: Turn['path']) {
  const segments = path.slice(1).flatMap(([x, y], i) => {
    const [a, b] = path[i]!;
    const l = Math.hypot(x - a, y - b);
    return l ? [{ a, b, l, tx: (x - a) / l, ty: (y - b) / l }] : [];
  });
  const joints = segments.map((s, i) => {
    const prev = segments[i - 1];
    if (!prev) return 0;
    const den = 1 + prev.tx * s.tx + prev.ty * s.ty;
    return den > 0 ? (prev.tx * s.ty - prev.ty * s.tx) / den : 0;
  });
  return { segments, joints };
}
const curves = new WeakMap<Turn['path'], ReturnType<typeof prepareCurve>>();

// For the flat preview use a continuous field of bend directions.
// Projecting to a single segment flips narrow triangles where the nearest
// segment changes. At signed height h, the bisector of a joint cuts the
// offset edge at h*tan(turn/2) from the end. Blend between both cuts.
export function previewSection(uv: FoldVec2, line: Turn) {
  if (line.path.length <= 2) return section(uv, line);
  let curve = curves.get(line.path);
  if (!curve) {
    curve = prepareCurve(line.path);
    curves.set(line.path, curve);
  }
  const { segments, joints } = curve;
  let result,
    best = Infinity;
  for (let i = 0; i < segments.length; i++) {
    const { a, b, l, tx, ty } = segments[i]!;
    const x = uv[0] - a,
      y = uv[1] - b;
    const along = x * tx + y * ty,
      h = y * tx - x * ty;
    const start = joints[i]!,
      end = -(joints[i + 1] ?? 0);
    const lo = h * start,
      hi = l + h * end;
    if (hi <= lo || (i && along < lo) || (i + 1 < segments.length && along > hi)) continue;
    const miss = Math.hypot(h, along - Math.max(0, Math.min(l, along)));
    if (miss >= best) continue;
    const u = Math.max(0, Math.min(1, (along - lo) / (hi - lo)));
    const slope = start + (end - start) * u;
    const scale = line.side / Math.hypot(1, slope);
    result = { d: h * line.side, nx: (tx * slope - ty) * scale, ny: (ty * slope + tx) * scale };
    best = miss;
  }
  return result ?? section(uv, line);
}

/** Develop the circular bend in material space. The next bend acts in the local frame left
 * by earlier bends, so a return fold lifts the third ply instead of sending it through the first. */
export function turnPoint(
  uv: FoldVec2,
  lines: readonly Turn[],
  layerOffset = 0,
  at = section,
  bands = layerOffset ? undefined : stackBands(lines),
) {
  if (!layerOffset && lines.length === 2) {
    const [a, b] = lines as readonly [Turn, Turn];
    if (a.toward !== b.toward && a.angle === b.angle && a.angle > 0) {
      const result = returnSection(uv, a, b);
      if (result) return result;
    }
  }
  const point = new Vector3(uv[0], uv[1], 0);
  const frame = new Quaternion();
  for (const [i, line] of lines.entries()) {
    const { d: distance, nx, ny } = at(uv, line);
    const d = distance - (bands?.[i]?.shiftM ?? 0);
    const width = bands?.[i]?.widthM ?? line.widthM;
    if (d <= -width / 2 || !line.angle) continue;
    const angle = (line.angle * Math.PI) / 180;
    const sense = line.toward === 'outside' ? -1 : 1;
    const [across, lift] = foldProfile(d, width, angle);
    const delta = new Vector3(nx * (across - d), ny * (across - d), lift * sense);
    point.add(delta.applyQuaternion(frame));
    const phi = Math.min(1, d / width + 0.5) * angle * sense;
    frame.multiply(new Quaternion().setFromAxisAngle(new Vector3(ny, -nx, 0), phi));
  }
  // A paired ply follows the normal after *all* turns, including on the fixed side.
  if (layerOffset) point.add(new Vector3(0, 0, layerOffset).applyQuaternion(frame));
  return point;
}

type Mesh = { positions: Float32Array; uv: Float32Array; indices: Uint32Array | number[] };
type Panel = { vertexStart: number; vertexCount: number };
/** Carry a folded pattern to the existing (possibly curved) arrangement. Use the UV Jacobian
 * to orient the normal consistently even when adjacent faces use different index order. */
export function layPreFold({ positions, uv, indices }: Mesh, panel: Panel, lines: readonly Turn[]) {
  const from = panel.vertexStart,
    to = from + panel.vertexCount;
  const pos = (i: number) => new Vector3().fromArray(positions, 4 * i);
  const triangles = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!,
      b = indices[i + 1]!,
      c = indices[i + 2]!;
    if (a < from || a >= to || b < from || b >= to || c < from || c >= to) continue;
    const x = uv[2 * a]!,
      y = uv[2 * a + 1]!,
      u = uv[2 * b]! - x,
      v = uv[2 * b + 1]! - y,
      r = uv[2 * c]! - x,
      s = uv[2 * c + 1]! - y,
      det = u * s - r * v;
    if (!det) continue;
    const p = pos(a),
      e = pos(b).sub(p),
      f = pos(c).sub(p);
    const normal = new Vector3().crossVectors(e, f).normalize().multiplyScalar(Math.sign(det));
    triangles.push({ x, y, u, v, r, s, det, p, e, f, normal });
  }
  if (!triangles.length) throw Error('missing panel triangles');
  const bands = panelBands(lines, uv, panel) ?? [];
  let moved = 0;
  for (let i = from; i < to; i++) {
    const a = uv[2 * i]!,
      b = uv[2 * i + 1]!;
    const q = turnPoint([a, b], lines, 0, section, bands);
    if (q.x === a && q.y === b && !q.z) continue;
    let best = Infinity;
    const result = new Vector3();
    for (const t of triangles) {
      const x = q.x - t.x,
        y = q.y - t.y;
      const h = (x * t.s - y * t.r) / t.det,
        k = (y * t.u - x * t.v) / t.det;
      // Outside the panel, extend its nearest boundary triangle instead of clamping the flap to its edge.
      const miss = Math.max(0, -h, -k, h + k - 1) * Math.sqrt(Math.abs(t.det));
      if (miss >= best) continue;
      best = miss;
      result
        .copy(t.p)
        .addScaledVector(t.e, h)
        .addScaledVector(t.f, k)
        .addScaledVector(t.normal, q.z);
      if (!miss) break;
    }
    result.toArray(positions, 4 * i);
    moved++;
  }
  return moved;
}

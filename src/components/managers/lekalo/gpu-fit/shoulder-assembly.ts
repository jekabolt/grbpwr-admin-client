// The faster assembly is opt-in. The current shoulder rotations and travel
// envelope were checked on the Detailed Shirt M reference layout. Keep the
// normal path for a different cut, avatar, material, saved fit or tool.
import type calibration from '../solver-comparison/shirt-m-detailed.json';
import type { SceneFoldLine } from './fold-terms';
import type { SewingTack } from './pre-fold-sewing';
import { crossedEdges } from './prepare-shirt';

type Panel = { id: string; vertexStart: number; vertexCount: number };
type Seam = { operation?: number; pairs: [number, number][] };
type Layout = { panels: Panel[]; seams?: Seam[]; closures?: readonly SewingTack[] };
type Packed = {
  n: number;
  origin: number[];
  positions: Float32Array;
  indices: Uint32Array;
  masses: Float32Array;
};

type Profile = typeof calibration;
type Schedule = Profile['trajectory'];

export async function matchesAssembly(scene: string, n: number, profile: Profile) {
  if (n !== profile.vertices) return false;
  // Include editor-only inputs (fabric, folds, layer order, tools) which
  // are intentionally stripped before the pack goes to the worker.
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scene));
  const key = Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('');
  return key === profile.sceneSHA256;
}

export function armholeMask(
  n: number,
  indices: Uint32Array,
  seams: readonly Seam[],
  operations: readonly number[],
) {
  if (!operations.length || new Set(operations).size !== operations.length) return;
  const edge = new Uint8Array(n);
  for (const operation of operations) {
    const group = seams.filter((s) => s.operation === operation);
    if (group.length !== 1 || !group[0]!.pairs.length) return;
    for (const [a, b] of group[0]!.pairs) edge[a] = edge[b] = 1;
  }
  // One ring only. Do not let triangle order grow the selection.
  const mask = edge.slice();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!,
      b = indices[i + 1]!,
      c = indices[i + 2]!;
    if (edge[a] || edge[b] || edge[c]) mask[a] = mask[b] = mask[c] = 1;
  }
  return mask;
}

// Rotate the two back plies together. The front and back angles preserve
// the average shoulder seam depth. Only solver coordinates change.
export async function shoulderStart(pack: Packed, scene: Layout, profile: Profile) {
  if (pack.n !== profile.vertices || !scene.seams) return;
  const bytes = await crypto.subtle.digest('SHA-256', pack.positions.slice());
  const layout = Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('');
  if (layout !== profile.layoutSHA256) return;
  const mask = armholeMask(pack.n, pack.indices, scene.seams, profile.armholes);
  if (!mask || mask.reduce((a, b) => a + b, 0) !== profile.ringVertices) return;
  const pos = pack.positions.slice();
  for (const p of scene.panels) {
    const rotation = profile.rotations.find((r) => r.pieces.includes(p.id));
    if (!rotation) continue;
    const cy = rotation.pivotYM - pack.origin[1]!;
    const cz = rotation.pivotZM - pack.origin[2]!;
    const theta = (rotation.degrees * Math.PI) / 180;
    const c = Math.cos(theta),
      s = Math.sin(theta);
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) {
      const y = pos[4 * i + 1]! - cy,
        z = pos[4 * i + 2]! - cz;
      pos[4 * i + 1] = cy + c * y - s * z;
      pos[4 * i + 2] = cz + s * y + c * z;
    }
  }
  const span = Math.max(
    ...scene.seams.flatMap((s) =>
      s.pairs.map(([a, b]) =>
        Math.hypot(...[0, 1, 2].map((k) => pos[4 * a + k]! - pos[4 * b + k]!)),
      ),
    ),
  );
  if (!Number.isFinite(span) || Math.abs(span - profile.spanM) > 0.000001) return;
  pack.positions.set(pos);
  return {
    mask,
    assemblyMass: pack.masses.slice(),
    fullLead: profile.trajectory.fullLead,
    travel: (far: number, speed: number) => shoulderTravel(far, speed, profile.trajectory),
    passes: (frame: number, frames: number) => shoulderPasses(frame, frames, profile.trajectory),
  };
}

// Integrate a smooth velocity ramp over the first tenth of the base
// journey. Extra time at the end extends braking equally on each side
// of the original ramp start. The peak speed stays within the limit.
export function shoulderTravel(far: number, speed: number, schedule: Schedule) {
  const base = Math.ceil(far / (0.9 * speed));
  const extra = schedule.extraBrakeFrames;
  const frames = base + extra;
  const down = base * 0.1 + 2 * extra;
  return {
    frames,
    at(frame: number) {
      if (frame <= 0) return 0;
      const left = frames - frame;
      if (left <= 0) return 1;
      if (left < down) {
        const x = left / down;
        return 1 - (down * x * x * x * (1 - x / 2)) / (0.9 * base);
      }
      const t = frame / base,
        u = Math.min(t, 1 - t),
        x = u / 0.1;
      const progress = (u < 0.1 ? 0.1 * x * x * x * (1 - x / 2) : u - 0.05) / 0.9;
      return t <= 0.5 ? progress : 1 - progress;
    },
  };
}

export function shoulderPasses(frame: number, frames: number, schedule: Schedule) {
  if (frames !== schedule.frames) return;
  const { assemblyIterations: iterations, localIterations, fullIterations } = schedule;
  if (frame === 1 || frame === schedule.boostEnd) return { iterations, localIterations: 0 };
  if (frame === schedule.boostStart) return { iterations, localIterations };
  if (frame === frames - schedule.fullLead)
    return { iterations: fullIterations, localIterations: 0 };
}

type Crossings = ReturnType<typeof crossedEdges>;

// A tack can put two non-adjacent edges inside the solver's topological
// exclusion radius. Check the collar free rim against a segment from a
// neck stitch to the button. Require a side reversal in the same frame.
export function collarRim(
  scene: Layout,
  indices: Uint32Array,
  fastenings: Parameters<typeof crossedEdges>[4],
  folds: readonly SceneFoldLine[],
  before: Float32Array,
  closed: Float32Array,
  local: Float32Array,
  gap: number,
): Crossings {
  const fold = folds.filter(
    (f) => f.preFold && f.angle === 180 && f.panels.length === 2 && f.toward === 'outside',
  );
  const { panels, seams, closures } = scene;
  if (fold.length !== 1 || fastenings.length !== 1 || !seams || !closures) return [];
  const [outside, inside] = fold[0]!.panels;
  const outer = panels.find((p) => p.id === outside),
    inner = panels.find((p) => p.id === inside);
  if (!outer || !inner) return [];
  const on = (p: Panel, i: number) => i >= p.vertexStart && i < p.vertexStart + p.vertexCount;
  const links = (p: Panel) =>
    seams
      .flatMap((s) => s.pairs)
      .map(([a, b]): [number, number] => (on(inner, a) ? [a, b] : [b, a]))
      .filter(([a, b]) => on(inner, a) && on(p, b));
  const joint = new Set(links(outer).map(([a]) => a));
  const button = new Set(closures.flatMap((c) => [...c.a.vertices, ...c.b.vertices]));
  const closure = fastenings[0]!,
    out: Crossings = [];
  for (const name of new Set([closure.button, closure.hole])) {
    const front = panels.find((p) => p.id === name);
    if (!front) continue;
    const matched = links(front);
    if (!matched.some(([a]) => joint.has(a))) continue;
    const seam = new Set(matched.map(([, b]) => b));
    const relation = (a: Panel, b: Panel) => ({
      outerVertex: a.vertexStart,
      lowerTriangle: [b.vertexStart],
      side: -1,
    });
    const list = crossedEdges(
      local,
      indices,
      panels,
      [relation(front, outer), relation(outer, front)],
      [{ button: name, hole: outer.id, top: name }],
    );
    for (const edge of list) {
      if (!('direction' in edge)) continue;
      const i = edge.outerVertex,
        [j, k, l] = edge.lowerTriangle;
      if (!((seam.has(i) && button.has(j)) || (seam.has(j) && button.has(i)))) continue;
      let faces = 0;
      for (let t = 0; t < indices.length; t += 3) {
        const a = indices[t],
          b = indices[t + 1],
          c = indices[t + 2];
        if ((a === k || b === k || c === k) && (a === l || b === l || c === l)) faces++;
      }
      if (faces !== 1) continue;
      const geometry = (x: Float32Array) => {
        const pt = (v: number) => edge.direction.clone().fromArray(x, 4 * v);
        const axis = pt(j)
          .sub(pt(i))
          .cross(pt(l).sub(pt(k)))
          .normalize();
        return { axis, separation: axis.dot(pt(i).sub(pt(k))) };
      };
      const now = geometry(local),
        sign = Math.sign(now.axis.dot(edge.direction));
      const split = (x: Float32Array) => {
        const at = geometry(x);
        return at.axis.dot(now.axis) > 0 ? sign * at.separation : NaN;
      };
      if (split(before) > gap && Number.isFinite(split(closed)) && sign * now.separation < 0)
        out.push({ ...edge, clearance: gap });
    }
  }
  return out;
}

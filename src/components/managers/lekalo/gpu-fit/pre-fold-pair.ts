import { Box3, Vector3 } from 'three';
import { guideOffset, plyProfile, type FoldVec2, type SceneFoldLine } from './fold-terms';

type Panel = { id: string; vertexStart: number; vertexCount: number };
type Mesh = { positions: Float32Array; uv: Float32Array; indices: Uint32Array | number[] };
type Seam = { pairs: readonly (readonly [number, number])[] };
const owns = (p: Panel, i: number) => i >= p.vertexStart && i < p.vertexStart + p.vertexCount;

// Lay two explicitly selected plies around one axis. Their fixed edge follows the rail
// in the arrangement, with its facing set by the other side of the attachment seam.
// At the bend the two neutral surfaces are concentric, one layer pitch apart.
export function laySewnPair(
  mesh: Mesh,
  panels: readonly Panel[],
  seams: readonly Seam[],
  line: SceneFoldLine,
  pitch: number,
) {
  const outer = panels.find((p) => p.id === line.panels[0]),
    inner = panels.find((p) => p.id === line.panels[1]);
  if (!outer || !inner) throw Error('missing fold layer');
  const uv = (v: number): FoldVec2 => [mesh.uv[v * 2]!, mesh.uv[v * 2 + 1]!];
  const pos = (v: number) => new Vector3().fromArray(mesh.positions, v * 4);
  const min = (p: Panel) => {
    const corner = [Infinity, Infinity];
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) {
      const c = uv(i);
      corner[0] = Math.min(corner[0]!, c[0]);
      corner[1] = Math.min(corner[1]!, c[1]);
    }
    return corner;
  };
  const home = min(outer),
    other = min(inner);
  const delta = guideOffset(line, [other[0]! - home[0]!, other[1]! - home[1]!]);
  const flat = (i: number): FoldVec2 => {
    const [x, y] = uv(i);
    if (owns(outer, i)) return [x, y];
    if (delta) return [x - delta[0], y - delta[1]];
    return [x - other[0]! + home[0]!, y - other[1]! + home[1]!];
  };
  // Continue the tangent at each end. Clamping to the guide's final point
  // would collapse the free end of the piece into a single column.
  function chart(q: FoldVec2) {
    let u = 0,
      d = 0,
      run = 0,
      best = Infinity;
    for (let i = 1; i < line.path.length; i++) {
      const a = line.path[i - 1]!,
        b = line.path[i]!;
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        l = Math.hypot(dx, dy);
      if (!l) continue;
      const x = q[0] - a[0],
        y = q[1] - a[1];
      const s = (x * dx + y * dy) / l;
      const offset = (y * dx - x * dy) / l;
      const miss = Math.hypot(offset, s - Math.max(0, Math.min(l, s)));
      if (miss < best) {
        best = miss;
        u = run + s;
        d = offset * line.side;
      }
      run += l;
    }
    return { u, d };
  }
  const first = seams
    .flatMap((s) => s.pairs)
    .flatMap(([a, b]) => {
      const has = (v: number) => owns(outer, v) || owns(inner, v);
      if (has(a) === has(b)) return [];
      const i = has(a) ? a : b,
        j = i === a ? b : a;
      const { u, d } = chart(flat(i));
      return d < 0 ? [{ i, j, h: -d, u, at: pos(i), target: pos(j) }] : [];
    });
  if (first.length < 2) return false;
  const preferred = first.some((s) => owns(outer, s.i)) ? outer : inner;
  const rail = first
    .filter((s) => owns(preferred, s.i))
    .sort((a, b) => a.u - b.u)
    .filter((s, i, a) => !i || s.u > a[i - 1]!.u);
  if (rail.length < 2) return false;
  const up = new Vector3();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = mesh.indices[i]!,
      b = mesh.indices[i + 1]!,
      c = mesh.indices[i + 2]!;
    if (owns(preferred, a))
      up.add(
        pos(b)
          .sub(pos(a))
          .cross(pos(c).sub(pos(a))),
      );
  }
  if (!up.lengthSq()) return false;
  up.normalize();
  const offset = rail.reduce((v, s) => v.add(s.at).sub(s.target), new Vector3());
  if (up.dot(offset) < 0) up.negate();
  // An arrangement may be expanded for visibility. Keep its shape and
  // centre but integrate with the seam's *material* lengths. Otherwise
  // closing a stretched edge unrolls the fold before contact starts.
  const material = rail.map(({ i }) => new Vector3(...flat(i), 0));
  const at = [rail[0]!.at.clone()];
  for (let k = 1; k < rail.length; k++) {
    const step = rail[k]!.at.clone().sub(rail[k - 1]!.at);
    if (!step.lengthSq()) return false;
    step.setLength(material[k]!.distanceTo(material[k - 1]!));
    at.push(at[k - 1]!.clone().add(step));
  }
  const centre = (pts: Vector3[]) => new Box3().setFromPoints(pts).getCenter(new Vector3());
  const shift = centre(rail.map((s) => s.at)).sub(centre(at));
  for (const point of at) point.add(shift);
  const normals = at.map((_, i) =>
    at[Math.min(at.length - 1, i + 1)]!.clone()
      .sub(at[Math.max(i - 1, 0)]!)
      .cross(up)
      .normalize()
      .multiplyScalar(line.side * (line.toward === 'outside' ? -1 : 1)),
  );
  const angle = (line.angle * Math.PI) / 180;
  const width = angle * pitch;
  for (const p of [outer, inner]) {
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) {
      const { u, d } = chart(flat(i));
      let j = 0;
      while (j + 2 < rail.length && rail[j + 1]!.u < u) j++;
      const a = rail[j]!,
        b = rail[j + 1]!,
        t = (u - a.u) / (b.u - a.u);
      const start = at[j]!.clone().lerp(at[j + 1]!, t);
      const n = normals[j]!.clone()
        .lerp(normals[j + 1]!, t)
        .normalize();
      const [across, lift] = plyProfile(d, width, angle, p === outer ? -pitch / 2 : pitch / 2);
      start
        .addScaledVector(up, a.h + (b.h - a.h) * t + across)
        .addScaledVector(n, lift)
        .toArray(mesh.positions, 4 * i);
    }
  }
  return true;
}

import { Triangle, Vector3 } from 'three';
import { foldPathForPanel, sideDistance, type SceneFoldLine } from './fold-terms';
import { turnPoint } from './pre-fold-start';
import { withLayerPairs } from './vendor/cloth-gpu/src/package.js';

type Panel = { id: string; vertexStart: number; vertexCount: number };
type Mesh = { uv: Float32Array; indices: Uint32Array | number[] };
type Seam = { pairs: readonly (readonly [number, number])[] };
type Support = {
  outerVertex: number;
  lowerTriangle: [number, number, number];
  side: number;
  weights: Vector3;
};
const owns = (p: Panel, v: number) => v >= p.vertexStart && v < p.vertexStart + p.vertexCount;

// Beyond the fixed edge a folded flap is supported by the next pattern
// piece. Unfold that seam locally, using only corresponding stitches. The
// order is the specified fold direction, never the pose before assembly.
export function seamSupports(
  mesh: Mesh,
  panels: readonly Panel[],
  seams: readonly Seam[],
  lines: readonly SceneFoldLine[],
  pitch: number,
) {
  const flat = (i: number) => new Vector3(mesh.uv[2 * i]!, mesh.uv[2 * i + 1]!, 0);
  const faces = new Map<Panel, { tri: Triangle; ids: [number, number, number] }[]>();
  const supports: Support[] = [];
  for (const line of lines) {
    if (!line.preFold || line.angle !== 180 || line.panels.length !== 2) continue;
    const layers = panels.filter((p) => line.panels.includes(p.id));
    const inside = (v: number) => layers.some((p) => owns(p, v));
    for (const layer of layers) {
      const path = foldPathForPanel(line, layer, panels, mesh.uv);
      const d = (i: number) =>
        sideDistance([mesh.uv[2 * i]!, mesh.uv[2 * i + 1]!], path, line.side);
      const widthM = Math.PI * pitch;
      const rails = seams.flatMap((s) => {
        const pairs = s.pairs.flatMap(([i, j]) => {
          const [a, b] = owns(layer, i) ? [i, j] : [j, i];
          if (!owns(layer, a) || inside(b) || d(a) >= -widthM / 2) return [];
          const panel = panels.find((p) => owns(p, b));
          return panel ? [{ fixed: flat(a), mate: flat(b), panel }] : [];
        });
        return pairs.slice(1).flatMap((q, i) => {
          const p = pairs[i]!;
          if (p.panel !== q.panel) return [];
          const edge = q.fixed.clone().sub(p.fixed),
            mate = q.mate.clone().sub(p.mate);
          if (!edge.lengthSq() || !mate.lengthSq()) return [];
          return [{ ...p, edge, mateEdge: mate }];
        });
      });
      if (!rails.length) continue;
      for (let v = layer.vertexStart; v < layer.vertexStart + layer.vertexCount; v++) {
        if (d(v) <= widthM / 2) continue;
        const point = turnPoint(
          [mesh.uv[2 * v]!, mesh.uv[2 * v + 1]!],
          [{ ...line, path, widthM }],
        );
        point.z = 0;
        let best = Infinity,
          nearest: (typeof rails)[number] | undefined,
          along = 0;
        for (const rail of rails) {
          const delta = point.clone().sub(rail.fixed);
          const u = Math.max(0, Math.min(1, delta.dot(rail.edge) / rail.edge.lengthSq()));
          const dist = delta.addScaledVector(rail.edge, -u).lengthSq();
          if (dist < best) {
            best = dist;
            nearest = rail;
            along = u;
          }
        }
        if (!nearest) continue;
        const { panel, fixed, mate, edge, mateEdge } = nearest;
        const signed = edge.clone().cross(point.clone().sub(fixed)).z / edge.length();
        // Same side as the fold axis: already supported on this piece.
        const foot = fixed.clone().addScaledVector(edge, along);
        const towardLine = new Vector3(-edge.y, edge.x, 0).normalize();
        const shifted = foot.clone().addScaledVector(towardLine, signed);
        if (
          sideDistance([shifted.x, shifted.y], path, line.side) >=
          sideDistance([foot.x, foot.y], path, line.side)
        )
          continue;
        let tris = faces.get(panel);
        if (!tris) {
          tris = [];
          for (let j = 0; j < mesh.indices.length; j += 3) {
            const a = mesh.indices[j]!,
              b = mesh.indices[j + 1]!,
              c = mesh.indices[j + 2]!;
            if (owns(panel, a))
              tris.push({ tri: new Triangle(flat(a), flat(b), flat(c)), ids: [a, b, c] });
          }
          faces.set(panel, tris);
        }
        const base = mate.clone().addScaledVector(mateEdge, along);
        const transverse = new Vector3(-mateEdge.y, mateEdge.x, 0).normalize();
        const hits = [1, -1].flatMap((sign) => {
          const sample = base.clone().addScaledVector(transverse, sign * Math.abs(signed));
          const face = tris.find((t) => t.tri.containsPoint(sample));
          return face ? [{ face, sign, sample }] : [];
        });
        if (hits.length !== 1) continue;
        const { face, sign, sample } = hits[0]!;
        const side =
          Math.sign(signed) *
          sign *
          Math.sign(face.tri.getNormal(new Vector3()).z) *
          (line.toward === 'outside' ? -1 : 1);
        const weights = face.tri.getBarycoord(sample, new Vector3());
        if (side && weights)
          supports.push({ outerVertex: v, lowerTriangle: face.ids, side, weights });
      }
    }
  }
  return supports;
}

export function supportOverSeams<
  T extends Mesh & { terms: ArrayBuffer; termCount: number; layerPairs?: unknown[] },
>(pack: T, supports: Support[], pressure: { stiffness: number; massRef: number }, gap: number) {
  if (!supports.length) return pack;
  const next: T = withLayerPairs(pack, supports, { ...pressure, gap });
  next.layerPairs = pack.layerPairs;
  const values = new Float32Array(next.terms);
  for (const [i, s] of supports.entries()) {
    const o = 20 * (pack.termCount + i);
    values[o + 12] = 1; // finite face only, free to slide past its edges
    values[o + 15] = s.side;
  }
  return next;
}

// During closure the seam may be wider than the whole flap. Measure
// against the moving material point across the seam, discounting the
// remaining assembly displacement. Only block motion into the next
// ply. A tangential tie would also pull both free edges to the seam.
export function travelOverSeams(
  pack: { terms: ArrayBuffer; positions: Float32Array },
  start: number,
  supports: ReturnType<typeof seamSupports>,
  pitch: number,
) {
  if (!supports.length) return;
  const sliding = new Float32Array(pack.terms, start * 80, 20 * supports.length);
  const buffer = sliding.slice();
  const pos = (i: number) => new Vector3().fromArray(pack.positions, i * 4);
  const offsets = supports.map(({ outerVertex, lowerTriangle, weights }, i) => {
    const o = 20 * i;
    buffer.set([-1, weights.y, weights.z], o + 12);
    const delta = pos(outerVertex);
    for (const [j, v] of lowerTriangle.entries())
      delta.addScaledVector(pos(v), -weights.getComponent(j));
    return delta;
  });
  return {
    sliding,
    at(closed: number) {
      for (const [i, offset] of offsets.entries()) {
        buffer[20 * i + 8] = closed * pitch;
        offset
          .clone()
          .multiplyScalar(1 - closed)
          .toArray(buffer, 20 * i + 16);
      }
      return buffer;
    },
  };
}

export function travelingContactShader(source: string) {
  const marker = 'fn layer_gap(t:Term,x:array<vec3f,4>)->Layer {';
  if (!source.includes(marker)) throw Error('missing layer contact shader');
  return source.replace(
    marker,
    marker +
      `
    if t.b.x < 0.0 && t.info.x == 14u {
        let n0 = cross(x[2]-x[1],x[3]-x[1]);
        let n = t.b.w * n0 / max(length(n0), 1e-20);
        let w = vec4f(1, t.b.y + t.b.z - 1, -t.b.y, -t.b.z);
        let delta = (x[0]-x[1]) - t.b.y*(x[2]-x[1]) - t.b.z*(x[3]-x[1]) - t.c.xyz;
        return Layer(t.a.x - dot(n,delta),n,w);
    }`,
  );
}

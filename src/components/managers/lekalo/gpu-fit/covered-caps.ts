import capContact from './cap-contact.wgsl?raw';
import { Ray, Triangle, Vector3 } from 'three';
import { withoutCandidates } from './vendor/cloth-gpu/src/package.js';

type Panel = { id: string; vertexStart: number; vertexCount: number; sourcePieceId?: string };
type Cap = {
  id: string;
  radiusM: number;
  heightM: number;
  above?: readonly string[];
  folded?: boolean;
};
export type SewingLayer = { a: readonly string[]; b: readonly string[]; caps?: readonly Cap[] };
type Anchor = { vertices: readonly number[]; weights: readonly number[] };
type Pack = {
  n: number;
  termCount: number;
  terms: ArrayBuffer;
  positions: Float32Array;
  masses: Float32Array;
  indices: Uint32Array;
  incident: Uint32Array;
  ranges: Uint32Array;
};
type Face = { ids: number[]; tri: Triangle };

// The cap sits on the exposed ply at the buttonhole. Find that material
// point before sewing. Only the closed fastenings in this solve can
// supply a support. Unfastening rebuilds the pack without it.
export function coveredCaps<T extends Pack>(
  pack: T,
  panels: readonly Panel[],
  layers: readonly SewingLayer[],
  closures: readonly { id?: string; b: Anchor }[],
  thicknessMm: (p: Panel) => number | undefined,
  pressure: { stiffness: number; massRef: number },
  gap: number,
  layerGap = gap,
): T {
  if (!layers.some((layer) => layer.caps?.length)) return pack;
  const point = (i: number) => new Vector3().fromArray(pack.positions, i * 4);
  const has = (p: Panel, v: number) => v >= p.vertexStart && v < p.vertexStart + p.vertexCount;
  function faces(p: Panel) {
    const rows: Face[] = [];
    for (let i = 0; i < pack.indices.length; i += 3) {
      const a = pack.indices[i]!,
        b = pack.indices[i + 1]!,
        c = pack.indices[i + 2]!;
      if (!has(p, a)) continue;
      if (!has(p, b) || !has(p, c)) throw Error('Mixed support triangle on ' + p.id);
      rows.push({ ids: [a, b, c], tri: new Triangle(point(a), point(b), point(c)) });
    }
    return rows;
  }
  const rows: {
    anchor: Face;
    weights: Vector3;
    side: number;
    face: Face;
    radius: number;
    gap: number;
    margin?: number;
    order?: boolean;
  }[] = [];
  const seen = new Set<string>();
  const registered = new Set<string>();
  for (const layer of layers)
    for (const cap of layer.caps ?? []) {
      const closure = closures.find((c) => c.id === cap.id);
      if (!closure) continue;
      if (!cap.id || seen.has(cap.id)) throw Error('Missing or repeated covered fastening id');
      seen.add(cap.id);
      const eye = panels.find((p) => p.id === layer.a[0]),
        cover = panels.find((p) => p.id === layer.b[0]);
      if (layer.a.length !== 1 || layer.b.length !== 1 || !eye || !cover || eye === cover)
        throw Error('Missing distinct buttonhole and covering panel for ' + cap.id);
      const { vertices, weights } = closure.b;
      if (vertices.length !== 3 || weights.length !== 3 || !vertices.every((v) => has(eye, v)))
        throw Error('Missing buttonhole triangle on ' + eye.id);
      const cloth = thicknessMm(cover);
      if (!(cloth && cloth > 0 && Number.isFinite(cloth)))
        throw Error('Missing thickness for ' + cover.id);
      if (!(cap.radiusM > 0 && cap.heightM > 0 && Number.isFinite(cap.heightM + cap.radiusM)))
        throw Error('Missing head radius or height for ' + cap.id);
      const seat = faces(eye),
        outside = faces(cover);
      const base = seat.find((f) => vertices.every((i) => f.ids.includes(i)));
      if (!base) throw Error('Missing support face for ' + cap.id);
      const center = vertices.reduce(
        (v, i, j) => v.addScaledVector(point(i), weights[j]!),
        new Vector3(),
      );
      const axis = base.tri.getNormal(new Vector3());
      const hit = new Vector3();
      function cast(direction: Vector3, pieces: Face[], limit = Infinity) {
        const ray = new Ray(center, direction);
        let result: { face: Face; position: Vector3; distance: number } | undefined;
        for (const face of pieces) {
          const { a, b, c } = face.tri;
          if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
          const distance = hit.distanceTo(center);
          if (distance > 0 && distance < limit) {
            result = { face, position: hit.clone(), distance };
            limit = distance;
          }
        }
        return result;
      }
      const front = cast(axis, outside),
        back = cast(axis.clone().negate(), outside);
      const top = front && back ? (front.distance < back.distance ? front : back) : front ?? back;
      if (!top) throw Error('Missing cover over fastening ' + cap.id);
      if (top === back) axis.negate();
      const turn = cap.folded
        ? cast(
            axis,
            seat.filter((f) => !f.ids.some((i) => vertices.includes(i))),
            top.distance,
          )
        : undefined;
      if (cap.folded && !turn) throw Error('Missing folded surface above fastening ' + cap.id);
      const anchor = turn?.face ?? base;
      const bary = anchor.tri.getBarycoord(turn?.position ?? center, new Vector3());
      const side = Math.sign(anchor.tri.getNormal(new Vector3()).dot(axis));
      if (!bary || !side) throw Error('Invalid support face for ' + cap.id);
      const levels = [
        cover,
        ...(cap.above ?? []).map((id) => {
          const panel = panels.find((p) => p.id === id);
          if (!panel) throw Error('Missing layer above fastening ' + cap.id);
          return panel;
        }),
      ];
      if (new Set([eye, ...levels]).size !== levels.length + 1)
        throw Error('Repeated layer above fastening ' + cap.id);
      // Register the triangles whose projections actually meet this head.
      // Once registered, the contact follows the material as the layers slide.
      const origin = turn?.position ?? center;
      function overlaps(face: Face) {
        const project = (point: Vector3) => point.clone().sub(origin).projectOnPlane(axis);
        const { a, b, c } = face.tri;
        const tri = new Triangle(project(a), project(b), project(c));
        return tri.closestPointToPoint(new Vector3(), new Vector3()).length() <= cap.radiusM;
      }
      let previous: Face[] = [];
      for (const [level, panel] of levels.entries()) {
        const facesHere = level ? faces(panel) : outside;
        const touched = facesHere.filter(overlaps);
        if (!touched.length) throw Error('Missing material over ' + cap.id + ' in ' + panel.id);
        for (const face of facesHere)
          rows.push({
            anchor,
            weights: bary,
            side,
            face,
            radius: cap.radiusM,
            gap: cap.heightM + cloth / 2000 + level * gap,
            margin: cloth / 2000 + level * gap,
          });
        for (const under of previous)
          for (const face of touched) {
            const key = under.ids.join('/') + ':' + face.ids.join('/');
            if (registered.has(key)) continue;
            registered.add(key);
            const dir = Math.sign(under.tri.getNormal(new Vector3()).dot(axis));
            if (!dir) continue;
            rows.push({
              anchor: under,
              weights: new Vector3(),
              side: dir,
              face,
              radius: 0,
              gap: layerGap,
              order: true,
            });
          }
        previous = touched;
      }
    }
  if (!rows.length) return pack;
  const terms = new ArrayBuffer(80 * (pack.termCount + rows.length));
  new Uint8Array(terms).set(new Uint8Array(pack.terms));
  const words = new Uint32Array(terms),
    values = new Float32Array(terms);
  rows.forEach(({ anchor, weights, side, face, radius, gap, order, margin }, i) => {
    const start = (pack.termCount + i) * 20;
    const ids = face.ids;
    words.set([...anchor.ids, ids[0]!, 16, 6, ids[1]!, ids[2]!], start);
    const mass = ids.reduce((sum, id) => sum + pack.masses[id]!, 0) / ids.length;
    values.set(
      [
        ...weights.toArray(),
        side,
        radius,
        gap,
        (pressure.stiffness * mass) / pressure.massRef,
        order ? 1 : 0,
        margin ?? 0,
      ],
      start + 8,
    );
  });
  return withoutCandidates(
    { ...pack, terms, termCount: pack.termCount + rows.length },
    pack.termCount,
  );
}

// Preserve the original shaders on assemblies with no covered fastenings.
export function capSupportShader(shader: string) {
  const marker = 'fn evaluate(t:Term,v:u32,p:vec3f)->Result {';
  const energy = 'fn energy_value(t:Term,v:u32,p:vec3f)->f32 {';
  if (shader.split(marker).length !== 2 || shader.split(energy).length !== 2)
    throw Error('Missing material shader for covered fastenings');
  return shader
    .replace(
      marker,
      capContact + '\n' + marker + '\n    if t.info.x==16u {return cap_load(t,v,p);}',
    )
    .replace(energy, energy + '\n    if t.info.x==16u {return cap_load(t,v,p).e;}');
}

import { materialAttachments, type SewingTack } from './pre-fold-sewing';
import capContact from './cap-contact.wgsl?raw';
import { Ray, Triangle, Vector3 } from 'three';
import { withoutCandidates } from './vendor/cloth-gpu/src/package.js';

type Panel = { id: string; vertexStart: number; vertexCount: number; sourcePieceId?: string };
type Cap = {
  id: string;
  radiusM: number;
  heightM: number;
  /** A loose head sits on its sewn panel, not at the centre of an eye. */
  seatThicknessMm?: number;
  above?: readonly string[];
  folded?: boolean;
  /** Matching material point on the turned button ply, in pattern metres. */
  sewnReturn?: readonly [number, number];
};
export type SewingLayer = { a: readonly string[]; b: readonly string[]; caps?: readonly Cap[] };
type Anchor = { vertices: readonly number[]; weights: readonly number[] };
type Pack = {
  n: number;
  termCount: number;
  terms: ArrayBuffer;
  positions: Float32Array;
  uv?: Float32Array;
  masses: Float32Array;
  indices: Uint32Array;
  incident: Uint32Array;
  ranges: Uint32Array;
};
type Face = { ids: number[]; tri: Triangle };
export type ButtonHead = Pick<Cap, 'id' | 'radiusM' | 'heightM'> & { a: Anchor; b: Anchor };

// An unfastened button stays sewn to its own panel. Test the opposite
// cloth over the head in the current pose, with no spring to the eye.
// Keep the original material positions for the solver and all later edits.
export function openedHeads<T extends Pack>(
  pack: T,
  pose: Float32Array,
  panels: readonly Panel[],
  heads: readonly ButtonHead[],
  closed: readonly { id?: string }[],
  thicknessMm: (p: Panel) => number | undefined,
  pressure: { stiffness: number; massRef: number },
  gap: number,
): T {
  const panelOf = (end: Anchor) =>
    panels.find((p) =>
      end.vertices.every((i) => i >= p.vertexStart && i < p.vertexStart + p.vertexCount),
    );
  const active = new Set(closed.map((c) => c.id));
  const layers: SewingLayer[] = [];
  const seats: { id: string; b: Anchor }[] = [];
  for (const { id, radiusM, heightM, a, b } of heads) {
    if (active.has(id)) continue;
    const sewn = panelOf(a),
      eye = panelOf(b);
    if (!sewn || !eye) throw Error('Missing button or eye panel for ' + id);
    if (sewn === eye) continue;
    const seatThicknessMm = thicknessMm(sewn);
    if (!(seatThicknessMm && seatThicknessMm > 0 && Number.isFinite(seatThicknessMm)))
      throw Error('Missing thickness for ' + sewn.id);
    layers.push({ a: [sewn.id], b: [eye.id], caps: [{ id, radiusM, heightM, seatThicknessMm }] });
    seats.push({ id, b: a });
  }
  if (!layers.length) return pack;
  const live = { ...pack, positions: pose };
  const supported = coveredCaps(live, panels, layers, seats, thicknessMm, pressure, gap);
  return supported === live ? pack : { ...supported, positions: pack.positions };
}

// The cap sits on the exposed ply at the buttonhole. Find that material
// point before sewing. Only the closed fastenings in this solve can
// supply a support. Unfastening rebuilds the pack without it.
export function coveredCaps<T extends Pack>(
  pack: T,
  panels: readonly Panel[],
  layers: readonly SewingLayer[],
  closures: readonly { id?: string; a?: Anchor; b: Anchor }[],
  thicknessMm: (p: Panel) => number | undefined,
  pressure: { stiffness: number; massRef: number },
  gap: number,
  layerGap = gap,
  skip: (why: string) => void = (why) => console.warn('[gpufit] skipped button support: ' + why),
  spans: readonly [number, number, number, number][] = [],
): T {
  if (!spans.length && !layers.some((layer) => layer.caps?.length)) return pack;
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
  const holes: { axis: number; face: Face; bary: Vector3; eye: Anchor; stiffness: number }[] = [];
  const replaced = new Set<number>();
  const acrossGap = new Set<number>();
  const edges = new Map<string, number[]>();
  // A vertex-face search misses crossings in the middle of two
  // long edges. Only pair edges incident to the two sewn faces.
  function incidentEdges(face: number[]) {
    const found = new Map<string, [number, number]>();
    for (let i = 0; i < pack.indices.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = pack.indices[i + j]!,
          b = pack.indices[i + ((j + 1) % 3)]!;
        if (!face.includes(a) && !face.includes(b)) continue;
        const edge: [number, number] = a < b ? [a, b] : [b, a];
        found.set(edge.join('/'), edge);
      }
    }
    return [...found.values()];
  }
  const withButton = closures.filter((c): c is SewingTack & { id?: string } => !!c.a);
  const slotsFor = withButton.length ? materialAttachments(pack, withButton) : undefined;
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
      // Distances are measured between the two mid-surfaces. The fabric
      // between them can compress on both sides of the rigid head.
      const clothGap = (cloth + (cap.seatThicknessMm ?? 0)) / 2000;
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
      // A manual move can leave the hole outside the turned ply. The
      // closure itself remains valid, only this optional support is gone.
      if (!top) {
        skip('Missing cover over fastening ' + cap.id);
        continue;
      }
      if (top === back) axis.negate();
      const turn = cap.folded
        ? cast(
            axis,
            seat.filter((f) => !f.ids.some((i) => vertices.includes(i))),
            top.distance,
          )
        : undefined;
      if (cap.folded && !turn) {
        skip('Missing folded surface above fastening ' + cap.id);
        continue;
      }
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
      // Validate the entire stack before registering any incidence.
      const stack = levels.map((panel, level) => {
        const facesHere = level ? faces(panel) : outside;
        return { panel, facesHere, touched: facesHere.filter(overlaps) };
      });
      const missing = stack.find((entry) => !entry.touched.length);
      if (missing) {
        skip('Missing material over ' + cap.id + ' in ' + missing.panel.id);
        continue;
      }
      // A button through a folded buttonhole passes through both plies.
      // Keep the registration and centre-to-centre spacing of the laid
      // return. Unfastening removes both the support and this constraint.
      if ((turn || cap.sewnReturn) && closure.a && slotsFor) {
        const slots = slotsFor({ a: closure.a, b: closure.b });
        const stiffness =
          slots.length === 1 ? new Float32Array(pack.terms)[20 * slots[0]! + 12] : undefined;
        if (!stiffness || !(stiffness > 0) || !Number.isFinite(stiffness)) {
          skip('Missing unique fastening spring for ' + cap.id);
          continue;
        }
        if (cap.sewnReturn) {
          const fixed = closure.a;
          const mark = cap.sewnReturn;
          const resolve = () => {
            const sewn = panels.find((p) => fixed.vertices.every((i) => has(p, i)));
            const uv = pack.uv;
            if (
              !sewn ||
              !uv ||
              fixed.vertices.length !== 3 ||
              fixed.weights.length !== 3 ||
              mark.length !== 2 ||
              !mark.every(Number.isFinite)
            )
              return 'Missing button attachment coordinates for ';
            const target = new Vector3(...mark, 0);
            const flat = (i: number) => new Vector3(uv[2 * i], uv[2 * i + 1], 0);
            const original = fixed.vertices.reduce(
              (v, i, j) => v.addScaledVector(point(i), fixed.weights[j]!),
              new Vector3(),
            );
            for (const face of faces(sewn)) {
              const [a, b, c] = face.ids.map(flat);
              const weights = new Triangle(a, b, c).getBarycoord(target, new Vector3());
              if (!weights || Math.min(weights.x, weights.y, weights.z) < 0) continue;
              const pos = face.ids.reduce(
                (v, i, j) => v.addScaledVector(point(i), weights.getComponent(j)),
                new Vector3(),
              );
              const normal = face.tri.getNormal(new Vector3());
              const distance = pos.clone().sub(original).dot(normal);
              if (
                face.ids.some((i) => fixed.vertices.includes(i)) ||
                !(distance * center.clone().sub(pos).dot(normal) > 0)
              )
                return 'Check folded button layer order for ';
              return { face, weights, distance };
            }
            return 'Missing matching folded button point for ';
          };
          // Edits and restored poses can invalidate the optional return.
          // Keep the direct spring until both replacement links are known.
          const match = resolve();
          const slot = slots[0]!;
          if (typeof match === 'string') skip(match + cap.id);
          else if (replaced.has(slot)) skip('Repeated folded button support for ' + cap.id);
          else {
            const { distance, face, weights } = match;
            replaced.add(slot);
            holes.push({ axis: distance, face, bary: weights, eye: fixed, stiffness });
            const nearEdges = incidentEdges(face.ids);
            for (const [a, b] of incidentEdges(base.ids))
              for (const [u, v] of nearEdges) {
                const ids = [a, b, u, v];
                if (new Set(ids).size !== 4) continue;
                edges.set(ids.join('/'), ids);
              }
            acrossGap.add(holes.length);
            holes.push({
              axis: -Math.sign(distance) * gap,
              face,
              bary: weights,
              eye: closure.b,
              stiffness,
            });
          }
        }
        if (turn)
          holes.push({ axis: side * turn.distance, face: anchor, bary, eye: closure.b, stiffness });
      }
      let previous: Face[] = [];
      for (const [level, { facesHere, touched }] of stack.entries()) {
        for (const face of facesHere)
          rows.push({
            anchor,
            weights: bary,
            side,
            face,
            radius: cap.radiusM,
            gap: cap.heightM + clothGap + level * gap,
            margin: clothGap + level * gap,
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
  for (const ids of spans) {
    const [a, b, c, d] = ids;
    if (!edges.has([c, d, a, b].join('/'))) edges.set(ids.join('/'), ids);
  }
  if (!rows.length && !edges.size) return pack;
  const edgeStart = pack.termCount + rows.length + holes.length;
  const termCount = edgeStart + edges.size;
  const terms = new ArrayBuffer(80 * termCount);
  new Uint8Array(terms).set(new Uint8Array(pack.terms));
  const words = new Uint32Array(terms),
    values = new Float32Array(terms);
  for (const slot of replaced) values[20 * slot + 12] = 0;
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
  holes.forEach(({ axis, face, bary, eye, stiffness }, i) => {
    const start = 20 * (pack.termCount + rows.length + i);
    const [a, b, c] = eye.vertices,
      [u, v, w] = eye.weights;
    words.set([...face.ids, a!, 15, 6, b!, c!], start);
    values.set([...bary.toArray(), -u!, stiffness, -v!, -w!, axis, ...face.ids], start + 8);
  });
  let cursor = edgeStart;
  for (const ids of edges.values()) {
    const start = 20 * cursor++;
    const mass = ids.reduce((sum, id) => sum + pack.masses[id]!, 0) / ids.length;
    words.set([...ids, 14, 4, 0, 2], start);
    values.set([gap, (pressure.stiffness * mass) / pressure.massRef], start + 8);
  }
  // A pair of spaced plies must still collide. The disabled shortcut
  // and its replacement across the gap are not zero-length seams.
  if (!replaced.size) return withoutCandidates({ ...pack, terms, termCount }, pack.termCount);
  const separatedJoins = new Set(replaced);
  for (const i of acrossGap) separatedJoins.add(pack.termCount + rows.length + i);
  return withoutCandidates({ ...pack, terms, termCount, separatedJoins }, pack.termCount);
}

// Preserve the original shaders on assemblies with no covered fastenings.
export function capSupportShader(shader: string) {
  const layer = 'fn layer_gap(t:Term,x:array<vec3f,4>)->Layer {';
  if (shader.split(layer).length !== 2)
    throw Error('Missing material shader for covered fastenings');
  shader = shader.replace(
    layer,
    layer +
      `
    if t.info.x==14u && t.info.w==2u {
        // Freeze the closest material points only for the current
        // physical step. Motion along the tangent is unrestricted.
        let empty=Layer(0.0,vec3f(0),vec4f(0));
        let p=balls[t.ids.x].center_radius.xyz;
        let q=balls[t.ids.z].center_radius.xyz;
        let e=balls[t.ids.y].center_radius.xyz-p;
        let f=balls[t.ids.w].center_radius.xyz-q;
        let d=q-p;let axis=cross(e,f);let den=dot(axis,axis);
        if den==0.0 {return empty;}
        let u=dot(axis,cross(d,f))/den;
        let v=dot(axis,cross(d,e))/den;
        if u<=0.0 || u>=1.0 || v<=0.0 || v>=1.0 {return empty;}
        let side=sign(dot(axis,d));
        if side==0.0 {return empty;}
        let n=-side*normalize(axis);
        let change=mix(x[2],x[3],v)-mix(x[0],x[1],u);
        return Layer(t.a.x+dot(change,n),n,vec4f(1.0-u,u,v-1.0,-v));
    }
`,
  );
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

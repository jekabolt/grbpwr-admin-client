import { colorGraph, termVertices } from './pack.js';
// Loader for a packed scene of the Rust preparation (`pack <scene.json> <folder>`:
// manifest.json + .bin files, interface section 1). Returns the same shape `packSheet` does,
// so the step loop does not care where its buffers came from.

const TYPES = { f32: Float32Array, u32: Uint32Array };

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`cannot load ${url}`);
  return response.arrayBuffer();
}

/**
 * @param {string|URL} base folder with manifest.json, with a trailing slash
 * @param {(url: URL) => Promise<ArrayBuffer>} read how to get a file (fetch by default)
 */
export async function loadPackage(base, read = fetchBytes) {
  const root = new URL(base, globalThis.location?.href);
  const manifest = JSON.parse(new TextDecoder().decode(await read(new URL('manifest.json', root))));
  // format 3 adds the registered layer pairs (already kind-14 terms in the term list)
  if (![1, 2, 3].includes(manifest.formatVersion))
    throw new Error(`package format ${manifest.formatVersion} is not supported`);
  const files = {};
  await Promise.all(
    manifest.buffers.map(async (b) => {
      const bytes = await read(new URL(b.file, root));
      if (bytes.byteLength !== b.byteLength || b.byteLength !== b.count * b.strideBytes) {
        throw new Error(
          `${b.file}: ${bytes.byteLength} bytes, manifest says ${b.count} x ${b.strideBytes}`,
        );
      }
      files[b.name] = bytes;
    }),
  );
  return fromFiles(manifest, files);
}

export function fromFiles(manifest, files) {
  const as = (name, type) => new TYPES[type](files[name]);
  const n = manifest.vertexCount;
  const positions = as('positions', 'f32');
  const order = as('order', 'u32');
  const colorRanges = manifest.colors.filter((c) => c.count > 0);
  let terms = files.terms;
  // format 3 keeps the layer terms in their own file; the incident lists count them where they
  // stood in the term list (layerTermOffset), so they go back in there
  if (files.layerPairs?.byteLength) {
    const at = manifest.layerTermOffset * 80,
      all = new Uint8Array(terms.byteLength + files.layerPairs.byteLength);
    all.set(new Uint8Array(terms, 0, at));
    all.set(new Uint8Array(files.layerPairs), at);
    all.set(new Uint8Array(terms, at), at + files.layerPairs.byteLength);
    terms = all.buffer;
  }
  const incident = as('incident', 'u32');
  const kinds = {};
  const words = new Uint32Array(terms);
  for (let t = 0; t < words.length / 20; t++)
    kinds[words[20 * t + 4]] = (kinds[words[20 * t + 4]] ?? 0) + 1;
  return {
    n,
    total: positions.length / 4, // cloth, then the fixed body
    origin: manifest.originM,
    panels: manifest.panels ?? [],
    positions,
    masses: as('masses', 'f32'),
    velocities: as('velocities', 'f32'), // xyz per vertex, world axes
    terms,
    termCount: terms.byteLength / 80,
    ranges: as('ranges', 'u32'),
    incident: incident.length ? incident : new Uint32Array(1),
    order: order.length ? order : new Uint32Array(1),
    colorRanges,
    colorCount: manifest.colorCount,
    indices: as('triangles', 'u32'),
    bodyIndices: as('bodyTriangles', 'u32'),
    uv: as('uv', 'f32'),
    settings: {
      dt: manifest.dtS,
      iterations: manifest.iterations,
      damping: manifest.dampingPerS,
      gravity: manifest.gravityMPerS2,
      contact: manifest.contactRadiusM,
      relaxation: manifest.contactRelaxation,
      friction: manifest.friction, // the engine's body friction (its browser step takes the scene's)
    },
    // The snapshot of the first step's preparation, for checking ours against it.
    packed: {
      targets: as('targets', 'f32'),
      balls: as('balls', 'f32'),
      config: as('config', 'u32'),
    },
    manifest,
    counts: {
      vertices: n,
      body: positions.length / 4 - n,
      triangles: manifest.triangleCount,
      hinges: manifest.hingeCount,
      colors: manifest.colorCount,
      terms: terms.byteLength / 80,
      restTerms: manifest.restTermCount,
      kinds,
    },
  };
}

/**
 * The body's baked distance field (report 10 of the preparation lane): `<name>.json` next to a
 * dense little-endian f32 file, x fastest, then y, then z; metres, negative inside.
 */
export async function loadBodyField(url, read = fetchBytes) {
  const at = new URL(url, globalThis.location?.href);
  const info = JSON.parse(new TextDecoder().decode(await read(at)));
  if (
    (info.version !== 1 && info.version !== 2) ||
    info.byteOrder !== 'little-endian' ||
    info.axisOrder !== 'x-fastest-y-then-z' ||
    info.distanceSign !== 'negative-inside'
  ) {
    throw new Error('body field: unknown layout');
  }
  const bytes = await read(new URL(info.dataFile, at));
  if (bytes.byteLength !== info.byteLength)
    throw new Error(`body field: ${bytes.byteLength} bytes, expected ${info.byteLength}`);
  // version 2: an rgba32float twin per node = unit outward gradient (xyz) and the node's own
  // interpolation error (w, "local margin"), used instead of the one largest error of the grid
  let nodes = null;
  if (info.version === 2 && info.auxiliaryFile && info.gradient?.stored) {
    const aux = await read(new URL(info.auxiliaryFile, at));
    if (aux.byteLength !== info.auxiliaryByteLength || aux.byteLength !== 16 * info.voxelCount)
      throw new Error(`body field: ${aux.byteLength} bytes in the gradient file`);
    nodes = new Float32Array(aux);
  }
  return {
    dimensions: info.dimensions,
    boundsMin: info.boundsMinM,
    step: info.stepM[0],
    error: info.maxInterpolationErrorM,
    data: new Float32Array(bytes),
    nodes,
  };
}

/** Distance and outward normal at a world point, the same arithmetic as the shader's (for checks). */
export function sampleBody(field, p) {
  const [nx, ny, nz] = field.dimensions;
  const g = p.map(
    (value, a) => (value - field.boundsMin[a] - (field.shift?.[a] ?? 0)) / field.step,
  );
  if (g.some((value, a) => value < 0 || value > field.dimensions[a] - 1)) return null;
  const i = g.map((value, a) => Math.min(Math.floor(value), field.dimensions[a] - 2));
  const f = g.map((value, a) => value - i[a]);
  const c = (x, y, z) => field.data[i[0] + x + nx * (i[1] + y + ny * (i[2] + z))];
  const mix = (a, b, t) => a + (b - a) * t;
  void nz;
  const distance = mix(
    mix(mix(c(0, 0, 0), c(1, 0, 0), f[0]), mix(c(0, 1, 0), c(1, 1, 0), f[0]), f[1]),
    mix(mix(c(0, 0, 1), c(1, 0, 1), f[0]), mix(c(0, 1, 1), c(1, 1, 1), f[0]), f[1]),
    f[2],
  );
  return distance;
}

/**
 * Ours, not the engine's: let the package's `precisionVertices` move. The preparation keeps them
 * pinned and out of the colour queue (it solves them in f64); here each one goes into the first
 * existing colour that holds none of its term neighbours, or into a new colour. Returns the pack.
 */
export function freeVertices(pack, list = pack.manifest.precisionVertices ?? []) {
  if (!list.length) return pack;
  const { n } = pack;
  const words = new Uint32Array(pack.terms);
  const near = new Map(list.map((v) => [v, new Set()]));
  for (let t = 0; t < words.length / 20; t++) {
    const o = 20 * t;
    const ids = termVertices(words, o, 4).filter((id) => id < n);
    for (const v of ids)
      if (near.has(v)) for (const other of ids) if (other !== v) near.get(v).add(other);
  }
  const colors = pack.colorRanges.map((c) => [
    ...pack.order.subarray(c.offset, c.offset + c.count),
  ]);
  const colorOf = new Int32Array(n).fill(-1);
  colors.forEach((members, c) => members.forEach((v) => (colorOf[v] = c)));
  const positions = new Float32Array(pack.positions);
  for (const v of list) {
    if (colorOf[v] >= 0) continue;
    const taken = new Set([...near.get(v)].map((other) => colorOf[other]));
    let c = 0;
    while (taken.has(c)) c++;
    if (c === colors.length) colors.push([]);
    colors[c].push(v);
    colorOf[v] = c;
    positions[4 * v + 3] = 0;
  }
  let offset = 0;
  const colorRanges = colors.map((members) => {
    const range = { offset, count: members.length };
    offset += members.length;
    return range;
  });
  return {
    ...pack,
    positions,
    order: Uint32Array.from(colors.flat()),
    colorRanges,
    colorCount: colors.length,
    counts: { ...pack.counts, colors: colors.length },
    freed: list.length,
  };
}

/**
 * Ours, not the engine's: adds "layer over layer" terms (kind 14, plane measure) to a loaded
 * package, one per pair (outer vertex over a lower triangle), then rebuilds the incidence lists
 * and the colouring. The package's contact candidates lose their incidence tail (they are off).
 * `side` = +1 when the outer layer lies along the lower triangle's normal, -1 otherwise.
 */
// massRef (ours): when set, each pair's stiffness is scaled by its outer vertex's mass over massRef, so the
// pressure per area stays the same after subdivision. The caller supplies the source-mesh reference.
export function withLayerPairs(
  pack,
  pairs,
  { gap = 0.002, stiffness = 5000, side = 1, count = 4, massRef = 0 } = {},
) {
  const n = pack.n;
  const before = pack.termCount;
  const terms = new ArrayBuffer((before + pairs.length) * 80);
  new Uint8Array(terms).set(new Uint8Array(pack.terms));
  const u32 = new Uint32Array(terms);
  const f32 = new Float32Array(terms);
  pairs.forEach((pair, i) => {
    const o = 20 * (before + i);
    u32.set([pair.outerVertex, ...pair.lowerTriangle, 14, count, 0, 0], o);
    const k =
      massRef > 0 && pack.masses
        ? (stiffness * pack.masses[pair.outerVertex]) / massRef
        : stiffness;
    f32.set([gap, k, 0, 0, 0, 0, 0, side], o + 8);
  });
  const lists = Array.from({ length: n }, (_, v) => [
    ...pack.incident.subarray(pack.ranges[4 * v], pack.ranges[4 * v + 1]),
  ]);
  pairs.forEach((pair, i) =>
    [pair.outerVertex, ...pair.lowerTriangle]
      .slice(0, count)
      .forEach((v) => lists[v].push(before + i)),
  );
  const incident = new Uint32Array(lists.reduce((sum, list) => sum + list.length, 0));
  const ranges = new Uint32Array(4 * n);
  let cursor = 0;
  lists.forEach((list, v) => {
    ranges[4 * v] = cursor;
    incident.set(list, cursor);
    cursor += list.length;
    ranges[4 * v + 1] = cursor;
  });
  for (let v = 0; v < n; v++) ranges[4 * v + 2] = ranges[4 * v + 3] = cursor;
  // every term joins all cloth vertices it reads
  const READS = { 0: 3, 1: 4, 4: 2, 14: 4 };
  const elements = [];
  for (let t = 0; t < before + pairs.length; t++) {
    const kind = u32[20 * t + 4];
    if (kind >= 10 && kind <= 13) continue;
    const reads = READS[kind] ?? Math.max(1, u32[20 * t + 5]);
    elements.push(termVertices(u32, 20 * t, reads).filter((v) => v < n));
  }
  const colors = colorGraph(n, elements);
  const order = new Uint32Array(n);
  const colorRanges = [];
  let at = 0;
  for (const color of colors) {
    colorRanges.push({ offset: at, count: color.length });
    order.set(color, at);
    at += color.length;
  }
  return {
    ...pack,
    terms,
    termCount: before + pairs.length,
    incident,
    ranges,
    order,
    colorRanges,
    colorCount: colors.length,
    layerPairs: pairs.map((pair) => ({ ...pair, side })),
  };
}

/**
 * Ours, not the engine's: a package seated with contact carries its first step's contact
 * candidates (kinds 10..13) in the incidence tails and in its colouring (17 colours instead of
 * 9 on 5 031). With the candidates off (`count` 0), this drops them from the tails and recolours
 * over the remaining terms; the other tail terms (closures, tacks: kind 3) stay.
 */
export function withoutCandidates(pack, appendFrom = pack.termCount) {
  const n = pack.n;
  const u32 = new Uint32Array(pack.terms);
  const candidate = (t) => u32[20 * t + 4] >= 10 && u32[20 * t + 4] <= 13;
  const lists = [];
  let total = 0;
  for (let v = 0; v < n; v++) {
    const r = pack.ranges.subarray(4 * v, 4 * v + 4);
    const main = [...pack.incident.subarray(r[0], r[1])];
    const tail = [...pack.incident.subarray(r[2], r[3])].filter((t) => !candidate(t));
    lists.push([main, tail]);
    total += main.length + tail.length;
  }
  // New six-vertex supports belong to the material incidence, not the
  // per-step candidate tail. Recolour every participant in the same pass.
  for (let t = appendFrom; t < pack.termCount; t++) {
    for (const v of termVertices(u32, 20 * t, u32[20 * t + 5])) {
      lists[v][0].push(t);
      total++;
    }
  }
  const incident = new Uint32Array(total);
  const ranges = new Uint32Array(4 * n);
  let cursor = 0;
  lists.forEach(([main, tail], v) => {
    ranges[4 * v] = cursor;
    incident.set(main, cursor);
    cursor += main.length;
    ranges[4 * v + 1] = ranges[4 * v + 2] = cursor;
    incident.set(tail, cursor);
    cursor += tail.length;
    ranges[4 * v + 3] = cursor;
  });
  const READS = { 0: 3, 1: 4, 4: 2, 14: 4 };
  const elements = [];
  for (let t = 0; t < u32.length / 20; t++) {
    if (candidate(t)) continue;
    const reads = READS[u32[20 * t + 4]] ?? Math.max(1, u32[20 * t + 5]);
    elements.push(termVertices(u32, 20 * t, reads).filter((v) => v < n));
  }
  const colors = colorGraph(n, elements);
  const order = new Uint32Array(n);
  const colorRanges = [];
  let at = 0;
  for (const color of colors) {
    colorRanges.push({ offset: at, count: color.length });
    order.set(color, at);
    at += color.length;
  }
  return {
    ...pack,
    incident,
    ranges,
    order,
    colorRanges,
    colorCount: colors.length,
    counts: { ...pack.counts, colors: colors.length },
  };
}

/**
 * Placket "layer over layer" pairs built from the pattern, for any package with closures (ours).
 * The package starts with the placket open: the outer panel's uv is shifted by the mean offset that
 * puts its closure points (side a) on the lower panel's (side b); every outer vertex whose shifted
 * point lies on a lower triangle is paired with it (barycentric weights). Same file shape as
 * packages/layer-pairs/*.json.
 */
export function placketPairsFromPattern(pack, { outer, lower, tolerance = 0.02 } = {}) {
  const uv = pack.uv,
    panels = pack.panels ?? [];
  const part = (id) => panels.find((item) => item.id === id);
  const inside = (item, v) => v >= item.vertexStart && v < item.vertexStart + item.vertexCount;
  const top = part(outer),
    bottom = part(lower);
  if (!top || !bottom) throw new Error('Missing button or buttonhole panel.');
  const point = ({ vertices, weights }) =>
    [0, 1].map((k) => vertices.reduce((sum, v, j) => sum + weights[j] * uv[2 * v + k], 0));
  const closures = (pack.manifest?.closures ?? pack.closures ?? []).filter(
    (c) => inside(top, c.a.vertices[0]) && inside(bottom, c.b.vertices[0]),
  );
  if (!closures.length) return { outerPanel: outer, lowerPanel: lower, pairs: [] };
  const shift = [0, 1].map(
    (k) => closures.reduce((sum, c) => sum + point(c.b)[k] - point(c.a)[k], 0) / closures.length,
  );
  const triangles = [];
  for (let i = 0; i < pack.indices.length; i += 3)
    if (inside(bottom, pack.indices[i])) triangles.push(pack.indices.subarray(i, i + 3));
  const pairs = [];
  for (let v = top.vertexStart; v < top.vertexStart + top.vertexCount; v++) {
    const q = [uv[2 * v] + shift[0], uv[2 * v + 1] + shift[1]];
    for (const [a, b, c] of triangles) {
      const det =
        (uv[2 * b] - uv[2 * a]) * (uv[2 * c + 1] - uv[2 * a + 1]) -
        (uv[2 * c] - uv[2 * a]) * (uv[2 * b + 1] - uv[2 * a + 1]);
      if (Math.abs(det) < 1e-18) continue;
      const u =
        ((q[0] - uv[2 * a]) * (uv[2 * c + 1] - uv[2 * a + 1]) -
          (uv[2 * c] - uv[2 * a]) * (q[1] - uv[2 * a + 1])) /
        det;
      const r =
        ((uv[2 * b] - uv[2 * a]) * (q[1] - uv[2 * a + 1]) -
          (q[0] - uv[2 * a]) * (uv[2 * b + 1] - uv[2 * a + 1])) /
        det;
      if (u >= -tolerance && r >= -tolerance && u + r <= 1 + tolerance) {
        pairs.push({ outerVertex: v, lowerTriangle: [a, b, c], weights: [1 - u - r, u, r] });
        break;
      }
    }
  }
  // the other way round: every lower vertex under the shifted outer panel, against the outer triangle over it
  const upper = [];
  for (let i = 0; i < pack.indices.length; i += 3)
    if (inside(top, pack.indices[i])) upper.push(pack.indices.subarray(i, i + 3));
  const reverse = [];
  for (let v = bottom.vertexStart; v < bottom.vertexStart + bottom.vertexCount; v++) {
    const q = [uv[2 * v] - shift[0], uv[2 * v + 1] - shift[1]];
    for (const [a, b, c] of upper) {
      const det =
        (uv[2 * b] - uv[2 * a]) * (uv[2 * c + 1] - uv[2 * a + 1]) -
        (uv[2 * c] - uv[2 * a]) * (uv[2 * b + 1] - uv[2 * a + 1]);
      if (Math.abs(det) < 1e-18) continue;
      const u =
        ((q[0] - uv[2 * a]) * (uv[2 * c + 1] - uv[2 * a + 1]) -
          (uv[2 * c] - uv[2 * a]) * (q[1] - uv[2 * a + 1])) /
        det;
      const r =
        ((uv[2 * b] - uv[2 * a]) * (q[1] - uv[2 * a + 1]) -
          (q[0] - uv[2 * a]) * (uv[2 * b + 1] - uv[2 * a + 1])) /
        det;
      if (u >= -tolerance && r >= -tolerance && u + r <= 1 + tolerance) {
        reverse.push({ outerVertex: v, lowerTriangle: [a, b, c], weights: [1 - u - r, u, r] });
        break;
      }
    }
  }
  return { outerPanel: outer, lowerPanel: lower, shift, pairs, reverse };
}

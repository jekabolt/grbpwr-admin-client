// Rectangular sheet: mesh, rest data, graph colouring and the buffers `vbd.wgsl` expects.
// The layout follows FashionCraft's CPU packing (src/gpu_vbd.rs, `Prepared::new` and
// `step_inner`) and its sheet builder (src/model.rs, `Pattern::build`). Plain JS, f64 on the
// CPU; only the packed buffers are f32/u32.

export const TERM_BYTES = 80; // ids:vec4u, info:vec4u, a:vec4f, b:vec4f, c:vec4f
export const BALL_BYTES = 32; // center_radius:vec4f, guess:vec4f

export const DEFAULT_MATERIAL = Object.freeze({
  warp: 350, // N/m
  weft: 180,
  shear: 45,
  compressionRatio: 0.15,
  compressionTransition: 0.005,
  bendWarp: 0.00008, // N m
  bendWeft: 0.00004,
  density: 0.2, // kg/m2
  grainDegrees: 0,
  internalDamping: 0, // s
});

/** Cells per side for a square sheet of roughly `vertices` vertices. */
export function cellsFor(vertices) {
  return Math.max(1, Math.round(Math.sqrt(vertices)) - 1);
}

/**
 * Mesh of a `width` x `height` sheet with `nx` x `ny` cells, hung by the two corners of its
 * first row. `tiltDegrees` turns the start pose about that row: 0 hangs straight down,
 * 90 starts level.
 */
export function buildSheet(options = {}) {
  const {
    width = 1,
    height = 1,
    nx = 39,
    ny = 39,
    tiltDegrees = 70,
    material = DEFAULT_MATERIAL,
  } = options;
  const n = (nx + 1) * (ny + 1);
  const uv = new Float64Array(2 * n);
  const x = new Float64Array(3 * n);
  const tilt = (tiltDegrees * Math.PI) / 180;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const v = j * (nx + 1) + i;
      const px = (width * i) / nx;
      const py = (height * j) / ny;
      uv[2 * v] = px;
      uv[2 * v + 1] = py;
      x[3 * v] = px - width * 0.5;
      x[3 * v + 1] = -py * Math.cos(tilt);
      x[3 * v + 2] = py * Math.sin(tilt);
    }
  }
  const triangles = [];
  const restArea = new Float64Array(n);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      // Alternate diagonals, as the engine does.
      const faces =
        (i + j) % 2 === 0
          ? [
              [a, b, d],
              [a, d, c],
            ]
          : [
              [a, b, c],
              [b, d, c],
            ];
      for (const vertices of faces) {
        const [p, q, r] = vertices;
        // dm = [rest1 - rest0, rest2 - rest0] as columns.
        const m00 = uv[2 * q] - uv[2 * p];
        const m10 = uv[2 * q + 1] - uv[2 * p + 1];
        const m01 = uv[2 * r] - uv[2 * p];
        const m11 = uv[2 * r + 1] - uv[2 * p + 1];
        const det = m00 * m11 - m01 * m10;
        const area = 0.5 * Math.abs(det);
        for (const v of vertices) restArea[v] += area / 3;
        // invDm columns: xAxis = (m11, -m10)/det, yAxis = (-m01, m00)/det.
        triangles.push({
          vertices,
          invDm: { xAxis: [m11 / det, -m10 / det], yAxis: [-m01 / det, m00 / det] },
          area,
        });
      }
    }
  }
  // Hinges in the engine's order: an edge is closed by the second triangle that meets it.
  const hinges = [];
  const open = new Map();
  for (const t of triangles) {
    const [a0, b0, c0] = t.vertices;
    for (const [a, b, c] of [
      [a0, b0, c0],
      [b0, c0, a0],
      [c0, a0, b0],
    ]) {
      const key = Math.min(a, b) * n + Math.max(a, b);
      const first = open.get(key);
      if (first) {
        open.delete(key);
        const ex = uv[2 * b] - uv[2 * a];
        const ey = uv[2 * b + 1] - uv[2 * a + 1];
        const length2 = ex * ex + ey * ey;
        const length = Math.sqrt(length2);
        hinges.push({
          vertices: [a, b, c, first.opposite],
          weight: (3 * length2) / (first.area + t.area),
          across: [-ey / length, ex / length],
          restAngle: 0,
        });
      } else {
        open.set(key, { opposite: c, area: t.area });
      }
    }
  }
  const masses = new Float64Array(n);
  for (let i = 0; i < n; i++) masses[i] = restArea[i] * material.density;
  const pins = new Uint8Array(n);
  pins[0] = 1;
  pins[nx] = 1;
  return { n, nx, ny, width, height, uv, x, triangles, hinges, masses, pins, material };
}

// Packed constraints store four vertex indices first. A six-point
// attachment places its last two indices in info.zw, past kind/count.
export function termVertices(words, offset, reads) {
  if (words[offset + 4] !== 15 && words[offset + 4] !== 16)
    return [...words.subarray(offset, offset + reads)];
  return [
    ...words.subarray(offset, offset + 4),
    ...words.subarray(offset + 6, offset + 6 + words[offset + 5] - 4),
  ];
}

/** Greedy colouring in vertex order (src/vbd/coloring.rs): no two vertices of one element share a colour. */
export function colorGraph(n, elements) {
  const neighbours = Array.from({ length: n }, () => new Set());
  for (const ids of elements) {
    for (const a of ids) for (const b of ids) if (a !== b) neighbours[a].add(b);
  }
  const assigned = new Int32Array(n).fill(-1);
  const colors = [];
  for (let v = 0; v < n; v++) {
    const blocked = new Set();
    for (const i of neighbours[v]) if (i < v) blocked.add(assigned[i]);
    let color = 0;
    while (blocked.has(color)) color++;
    if (color === colors.length) colors.push([]);
    colors[color].push(v);
    assigned[v] = color;
  }
  return colors;
}

/**
 * Buffers for `vbd.wgsl`. Positions are local to `origin` (the sheet's centroid) so that f32
 * keeps its precision near the cloth, as the engine does.
 */
export function packSheet(mesh) {
  const { n, material: m } = mesh;
  const pairs = mesh.pairs ?? [];
  const extra = mesh.extra ?? [];
  const termCount = mesh.triangles.length + mesh.hinges.length + pairs.length + extra.length;
  const terms = new ArrayBuffer(termCount * TERM_BYTES);
  const u32 = new Uint32Array(terms);
  const f32 = new Float32Array(terms);
  const grain = (m.grainDegrees * Math.PI) / 180;
  const s = Math.sin(grain);
  const c = Math.cos(grain);
  const dampingBits = new Uint32Array(new Float32Array([m.internalDamping]).buffer)[0];
  let k = 0;
  const elements = [];
  for (const t of mesh.triangles) {
    const o = k * 20; // 20 words per term
    const { xAxis, yAxis } = t.invDm;
    const u = [xAxis[0] * c + yAxis[0] * s, xAxis[1] * c + yAxis[1] * s];
    const v = [-xAxis[0] * s + yAxis[0] * c, -xAxis[1] * s + yAxis[1] * c];
    u32.set([t.vertices[0], t.vertices[1], t.vertices[2], 0, 0, 3, dampingBits, 0], o);
    f32.set([-u[0] - u[1], u[0], u[1], t.area], o + 8);
    f32.set([-v[0] - v[1], v[0], v[1], m.warp], o + 12);
    f32.set([m.weft, m.shear, m.compressionRatio, m.compressionTransition], o + 16);
    elements.push(t.vertices);
    k++;
  }
  for (const h of mesh.hinges) {
    const o = k * 20;
    const aw = h.across[0] * c + h.across[1] * s;
    const af = -h.across[0] * s + h.across[1] * c;
    u32.set([...h.vertices, 1, 4, dampingBits, 0], o);
    f32.set([h.weight * (m.bendWarp * aw * aw + m.bendWeft * af * af), h.restAngle, 0, 0], o + 8);
    elements.push(h.vertices);
    k++;
  }
  // "Layer over layer" pairs built once: the shader's point-triangle barrier (kind 12).
  for (const pair of pairs) {
    u32.set([...pair.vertices, 12, 4, 0, 0], k * 20);
    f32.set([pair.distance, pair.stiffness, 0, 0], k * 20 + 8);
    elements.push(pair.vertices);
    k++;
  }
  // Ready-made terms: `count` leading ids take the energy, `span` leading ids are read (and so
  // must not share a colour).
  const takes = [];
  for (const term of extra) {
    u32.set([...term.ids, term.kind, term.count, 0, 0], k * 20);
    f32.set(
      [...(term.a ?? [0, 0, 0, 0]), ...(term.b ?? [0, 0, 0, 0]), ...(term.c ?? [0, 0, 0, 0])],
      k * 20 + 8,
    );
    elements.push(term.ids.slice(0, term.span ?? term.count));
    takes[k] = term.count;
    k++;
  }
  // Static incidence: for every vertex, its terms in term order.
  const rows = Array.from({ length: n }, () => []);
  elements.forEach((ids, term) =>
    ids.slice(0, takes[term] ?? ids.length).forEach((v) => rows[v].push(term)),
  );
  const incidentCount = rows.reduce((sum, row) => sum + row.length, 0);
  const incident = new Uint32Array(Math.max(incidentCount, 1));
  const ranges = new Uint32Array(4 * n);
  let cursor = 0;
  for (let v = 0; v < n; v++) {
    ranges[4 * v] = cursor;
    incident.set(rows[v], cursor);
    cursor += rows[v].length;
    ranges[4 * v + 1] = cursor;
    // No contact or grab terms yet: the second range is empty.
    ranges[4 * v + 2] = incidentCount;
    ranges[4 * v + 3] = incidentCount;
  }
  const origin = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) origin[a] += mesh.x[3 * i + a] / n;
  const positions = new Float32Array(4 * n);
  const masses = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) positions[4 * i + a] = mesh.x[3 * i + a] - origin[a];
    positions[4 * i + 3] = mesh.pins[i] ? 1 : 0;
    masses[i] = mesh.masses[i];
  }
  // Pinned vertices never run a local update, so they are left out of the dispatch order.
  const colors = colorGraph(n, elements);
  const order = [];
  const colorRanges = [];
  for (const color of colors) {
    const offset = order.length;
    for (const v of color) if (!mesh.pins[v]) order.push(v);
    if (order.length > offset) colorRanges.push({ offset, count: order.length - offset });
  }
  const indices = new Uint32Array(mesh.triangles.length * 3);
  mesh.triangles.forEach((t, i) => indices.set(t.vertices, 3 * i));
  return {
    n,
    origin,
    positions,
    masses,
    terms,
    termCount,
    ranges,
    incident,
    order: new Uint32Array(order.length ? order : [0]),
    colorRanges,
    colorCount: colors.length,
    indices,
    counts: {
      vertices: n,
      triangles: mesh.triangles.length,
      hinges: mesh.hinges.length,
      colors: colors.length,
      maxIncident: rows.reduce((most, row) => Math.max(most, row.length), 0),
    },
  };
}

/**
 * A ball the cloth cannot enter: one fixed vertex at its centre after the cloth, and for every
 * cloth vertex the shader's point-point barrier (kind 10) with the ball's radius as the
 * contact distance. STUB: stands in for a body until the distance field exists; no friction,
 * and thin cloth moving faster than a radius per step would pass through.
 * @param {{center:number[], radius:number, stiffness?:number}} ball centre in scene coordinates
 */
export function addBall(pack, { center, radius, stiffness = 2000 }) {
  const n = pack.n;
  const total = pack.positions.length / 4;
  const positions = new Float32Array(4 * (total + 1));
  positions.set(pack.positions);
  positions.set(
    [center[0] - pack.origin[0], center[1] - pack.origin[1], center[2] - pack.origin[2], 1],
    4 * total,
  );
  const base = pack.terms.byteLength / TERM_BYTES;
  const terms = new ArrayBuffer((base + n) * TERM_BYTES);
  new Uint8Array(terms).set(new Uint8Array(pack.terms));
  const u32 = new Uint32Array(terms);
  const f32 = new Float32Array(terms);
  const incident = new Uint32Array(pack.incident.length + n);
  incident.set(pack.incident);
  const ranges = new Uint32Array(pack.ranges);
  for (let v = 0; v < n; v++) {
    if (ranges[4 * v + 3] !== ranges[4 * v + 2])
      throw new Error('addBall expects an empty contact tail');
    const o = (base + v) * 20;
    u32.set([v, total, 0, 0, 10, 2, 0, 0], o);
    f32.set([radius, stiffness, 0, 0], o + 8);
    incident[pack.incident.length + v] = base + v;
    ranges[4 * v + 2] = pack.incident.length + v;
    ranges[4 * v + 3] = pack.incident.length + v + 1;
  }
  return {
    ...pack,
    positions,
    terms,
    termCount: base + n,
    incident,
    ranges,
    total: total + 1,
    ball: { center: [...center], radius },
  };
}

/**
 * Two level sheets, one over the other: a large one held along its whole edge and a smaller
 * free one `gap` above its middle. Every upper vertex is paired once, here, with the lower
 * triangles within `margin` of it in the plane; nothing is searched for while it runs.
 */
export function buildLayers({
  cells = 40,
  upperShare = 0.5,
  gap = 0.006,
  margin = 0.02,
  distance = 0.003,
  stiffness = 100000,
  pairs: withPairs = true,
} = {}) {
  const lower = buildSheet({ nx: cells, ny: cells, tiltDegrees: 90 });
  const upperCells = Math.max(2, Math.round(cells * upperShare));
  const size = upperCells / cells;
  const upper = buildSheet({
    nx: upperCells,
    ny: upperCells,
    width: size,
    height: size,
    tiltDegrees: 90,
  });
  const n = lower.n + upper.n;
  const x = new Float64Array(3 * n);
  x.set(lower.x);
  for (let v = 0; v < upper.n; v++) {
    x[3 * (lower.n + v)] = upper.x[3 * v];
    x[3 * (lower.n + v) + 1] = gap;
    x[3 * (lower.n + v) + 2] = upper.x[3 * v + 2] + (1 - size) / 2;
  }
  const uv = new Float64Array(2 * n);
  uv.set(lower.uv);
  uv.set(upper.uv, 2 * lower.n);
  const masses = new Float64Array(n);
  masses.set(lower.masses);
  masses.set(upper.masses, lower.n);
  const pins = new Uint8Array(n);
  for (let j = 0; j <= cells; j++)
    for (let i = 0; i <= cells; i++)
      if (i === 0 || j === 0 || i === cells || j === cells) pins[j * (cells + 1) + i] = 1;
  const move = (ids) => ids.map((v) => v + lower.n);
  const triangles = [
    ...lower.triangles,
    ...upper.triangles.map((t) => ({ ...t, vertices: move(t.vertices) })),
  ];
  const hinges = [
    ...lower.hinges,
    ...upper.hinges.map((h) => ({ ...h, vertices: move(h.vertices) })),
  ];
  const pairs = [];
  if (withPairs) {
    const cell = 1 / cells;
    const reach = Math.ceil(margin / cell) + 1;
    for (let v = lower.n; v < n; v++) {
      const [px, pz] = [x[3 * v], x[3 * v + 2]];
      const ci = Math.floor((px + 0.5) / cell);
      const cj = Math.floor(pz / cell);
      for (let j = Math.max(0, cj - reach); j <= Math.min(cells - 1, cj + reach); j++) {
        for (let i = Math.max(0, ci - reach); i <= Math.min(cells - 1, ci + reach); i++) {
          for (const t of [
            lower.triangles[2 * (j * cells + i)],
            lower.triangles[2 * (j * cells + i) + 1],
          ]) {
            if (
              flatDistance(
                px,
                pz,
                t.vertices.map((k) => [x[3 * k], x[3 * k + 2]]),
              ) <= margin
            )
              pairs.push({ vertices: [v, ...t.vertices], distance, stiffness });
          }
        }
      }
    }
  }
  return {
    n,
    nx: cells,
    ny: cells,
    width: 1,
    height: 1,
    uv,
    x,
    triangles,
    hinges,
    masses,
    pins,
    material: lower.material,
    pairs,
    lowerCount: lower.n,
    lowerTriangles: lower.triangles.length,
  };
}

// Distance in the plane from a point to a triangle (0 inside).
function flatDistance(px, pz, [a, b, c]) {
  const side = (p, q) => (q[0] - p[0]) * (pz - p[1]) - (q[1] - p[1]) * (px - p[0]);
  const [s0, s1, s2] = [side(a, b), side(b, c), side(c, a)];
  if ((s0 >= 0 && s1 >= 0 && s2 >= 0) || (s0 <= 0 && s1 <= 0 && s2 <= 0)) return 0;
  const edge = (p, q) => {
    const [ex, ez] = [q[0] - p[0], q[1] - p[1]];
    const t = Math.min(1, Math.max(0, ((px - p[0]) * ex + (pz - p[1]) * ez) / (ex * ex + ez * ez)));
    return Math.hypot(px - p[0] - t * ex, pz - p[1] - t * ez);
  };
  return Math.min(edge(a, b), edge(b, c), edge(c, a));
}

// Two sheets as one mesh: the upper one after the lower one, at positions `x`.
function join(lower, upper, x, pins) {
  const n = lower.n + upper.n;
  const uv = new Float64Array(2 * n);
  uv.set(lower.uv);
  uv.set(upper.uv, 2 * lower.n);
  const masses = new Float64Array(n);
  masses.set(lower.masses);
  masses.set(upper.masses, lower.n);
  const move = (ids) => ids.map((v) => v + lower.n);
  return {
    n,
    nx: lower.nx,
    ny: lower.ny,
    width: lower.width,
    height: lower.height,
    uv,
    x,
    masses,
    pins,
    material: lower.material,
    triangles: [
      ...lower.triangles,
      ...upper.triangles.map((t) => ({ ...t, vertices: move(t.vertices) })),
    ],
    hinges: [...lower.hinges, ...upper.hinges.map((h) => ({ ...h, vertices: move(h.vertices) }))],
    lowerCount: lower.n,
    lowerTriangles: lower.triangles.length,
  };
}

// The triangle of a sheet under a point of its own flat pattern, with the point's weights on it.
function locate(sheet, px, py) {
  const cell = (value, size, count) =>
    Math.min(count - 1, Math.max(0, Math.floor((value / size) * count - 1e-9)));
  const at = 2 * (cell(py, sheet.height, sheet.ny) * sheet.nx + cell(px, sheet.width, sheet.nx));
  for (const t of [sheet.triangles[at], sheet.triangles[at + 1]]) {
    const [a, b, c] = t.vertices.map((v) => [sheet.uv[2 * v], sheet.uv[2 * v + 1]]);
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    const u = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / det;
    const w = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / det;
    if (u >= -1e-9 && w >= -1e-9 && u + w <= 1 + 1e-9)
      return { vertices: t.vertices, weights: [1 - u - w, u, w] };
  }
  throw new Error('point outside the sheet');
}

/**
 * A small sheet lying over a part of a larger one ("layer over layer"), sewn to it at `sewn`
 * vertices and kept on its side by one prebuilt pair per upper vertex:
 * contact 'signed' = our term that keeps the side (kind 14), 'upper' = the same moving the
 * upper layer only,
 * 'abs' = the engine's point-triangle barrier (kind 12), 'none' = no pairs.
 * The gap fades to zero over `fade` cells around the sewn vertices; those carry no pair.
 * @param {{lower:object, upper:object, offset:number[], sewn:(i:number,j:number)=>boolean, hold:(i:number,j:number)=>boolean}} parts
 *   sheets from `buildSheet` with tilt 0, `offset` of the upper one in cells of the lower one
 */
function overlay(
  { lower, upper, offset, sewn, hold },
  {
    gap = 0.002,
    contact = 'signed',
    stiffness = 5000,
    seamStiffness = 3000,
    fade = 2,
    measure = 'plane',
    cross = 0,
    wave = 0,
    reverse = false,
  } = {},
) {
  const cellX = lower.width / lower.nx;
  const cellY = lower.height / lower.ny;
  const under = (i, j) => (offset[1] + j) * (lower.nx + 1) + offset[0] + i;
  const stitched = [];
  for (let j = 0; j <= upper.ny; j++)
    for (let i = 0; i <= upper.nx; i++) if (sewn(i, j)) stitched.push([i, j]);
  const n = lower.n + upper.n;
  const x = new Float64Array(3 * n);
  x.set(lower.x);
  const pins = new Uint8Array(n);
  for (let j = 0; j <= lower.ny; j++)
    for (let i = 0; i <= lower.nx; i++) if (hold(i, j)) pins[j * (lower.nx + 1) + i] = 1;
  const extra = [];
  const seams = [];
  const anchors = [];
  for (let j = 0; j <= upper.ny; j++) {
    for (let i = 0; i <= upper.nx; i++) {
      const v = lower.n + j * (upper.nx + 1) + i;
      const below = under(i, j);
      let near = Infinity;
      for (const [si, sj] of stitched) near = Math.min(near, Math.hypot(si - i, sj - j));
      const t = Math.min(1, near / fade);
      const reach = gap * t * t * (3 - 2 * t);
      x[3 * v] = lower.x[3 * below];
      x[3 * v + 1] = lower.x[3 * below + 1];
      // cross: start with the upper layer pushed through the lower one by this much (the pair still
      // gets its side from the layout, not from this pose); wave = period in cells, 0 = everywhere
      const through = cross * t * (wave ? 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / wave) : 1);
      x[3 * v + 2] = reach - through; // the lower sheet's own normal looks along -z
      if (near === 0) {
        extra.push({
          ids: [v, below, 0, 0],
          kind: 2,
          count: 2,
          a: [0, 1, 0, 0],
          b: [seamStiffness, 0, 0, 0],
        });
        seams.push([v, below]);
        continue;
      }
      if (contact === 'none') continue;
      const spot = locate(lower, (offset[0] + i) * cellX, (offset[1] + j) * cellY);
      anchors.push({ vertex: v, triangle: spot.vertices, weights: spot.weights, side: -1, reach });
      if (contact === 'abs')
        extra.push({ ids: [v, ...spot.vertices], kind: 12, count: 4, a: [reach, stiffness, 0, 0] });
      else
        extra.push({
          ids: [v, ...spot.vertices],
          kind: 14,
          count: contact === 'signed' ? 4 : 1,
          span: 4,
          a: [reach, stiffness, 0, 0],
          b: [measure === 'triangle' ? 1 : 0, 0, 0, -1],
        });
    }
  }
  // reverse: the same pair the other way round, one per lower vertex under the upper sheet (its
  // own vertex against the upper triangle over it), so an edge of one layer cannot pass a
  // triangle of the other between two vertices that are both on their own side.
  if (reverse && contact !== 'none' && contact !== 'abs') {
    for (let j = 0; j <= upper.ny; j++) {
      for (let i = 0; i <= upper.nx; i++) {
        let near = Infinity;
        for (const [si, sj] of stitched) near = Math.min(near, Math.hypot(si - i, sj - j));
        if (near === 0) continue;
        const t = Math.min(1, near / fade);
        const spot = locate(
          upper,
          Math.min(i, upper.nx - 1e-6) * cellX,
          Math.min(j, upper.ny - 1e-6) * cellY,
        );
        extra.push({
          ids: [under(i, j), ...spot.vertices.map((v) => v + lower.n)],
          kind: 14,
          count: 4,
          span: 4,
          a: [gap * t * t * (3 - 2 * t), stiffness, 0, 0],
          b: [measure === 'triangle' ? 1 : 0, 0, 0, 1],
        });
      }
    }
  }
  return {
    ...join(lower, upper, x, pins),
    extra,
    seams,
    anchors,
    upperNx: upper.nx,
    upperNy: upper.ny,
    gap,
  };
}

/** Two strips 35 x 220 mm, the upper one held by a bar tack at the top and three buttons. */
export function buildStrips(options = {}) {
  const { hold = 'ends' } = options;
  const sheet = () => buildSheet({ width: 0.035, height: 0.22, nx: 8, ny: 44, tiltDegrees: 0 });
  const buttons = [8, 22, 36];
  return overlay(
    {
      lower: sheet(),
      upper: sheet(),
      offset: [0, 0],
      sewn: (i, j) => (j === 0 && i >= 2 && i <= 6) || (i === 4 && buttons.includes(j)),
      hold: (i, j) => hold === 'all' || j === 0 || (hold === 'ends' && j === 44),
    },
    options,
  );
}

/** A patch pocket 120 x 140 mm on a piece 250 x 300 mm: sewn along both sides and the bottom, open at the top. */
export function buildPocket(options = {}) {
  const { hold = 'edge' } = options;
  return overlay(
    {
      lower: buildSheet({ width: 0.25, height: 0.3, nx: 50, ny: 60, tiltDegrees: 0 }),
      upper: buildSheet({ width: 0.12, height: 0.14, nx: 24, ny: 28, tiltDegrees: 0 }),
      offset: [13, 16],
      sewn: (i, j) => i === 0 || i === 24 || j === 28,
      hold: (i, j) => j === 0 || (hold === 'edge' && (i === 0 || i === 50 || j === 60)),
    },
    options,
  );
}

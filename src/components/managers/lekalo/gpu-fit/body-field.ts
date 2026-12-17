// Verbatim from wt/cloth-render 5dad27b12 (tools/cloth-render/src/body-field.ts); change it there and copy again.
/* eslint-disable */
// @ts-nocheck
// Body distance field baked on the GPU in the page, from the mannequin's triangles.
//
//   const field = await bakeBodyField(device, positions, triangles);   // world metres, xyz per vertex
//   pack.body = field;                                                 // what loadBodyField() returns
//
// The grid is the one the offline baker writes (`body-6mm`): bounds of the mesh plus 4 cm, 6 mm step,
// x fastest, negative inside, inside/outside by the parity of crossings along the same fixed ray
// (checked by a second ray, a third on a tie).
// With `local` (default) it also bakes the version 2 twin: per node the outward gradient (xyz) and the
// node's own interpolation margin (w), as the offline `augment` does; the core then uses that margin
// instead of the one largest error of the grid.

export interface BodyField {
  dimensions: [number, number, number];
  boundsMin: [number, number, number];
  step: number;
  error: number;
  data: Float32Array;
  nodes: Float32Array | null;
  /** milliseconds: tree on the CPU, distances, margins, read back */
  timing: { treeMs: number; distanceMs: number; localMs: number; readMs: number; totalMs: number };
}

const BAKE_RAY = [1.0, 0.3713906763541037, 0.6941287492943211];
const F32_EPS = 2 ** -23;

/** Bounding-volume tree over the triangles: nodes as [lo.xyz, a, hi.xyz, b], leaves flagged in b. */
function buildTree(v: Float64Array, tri: Uint32Array, origin: number[]) {
  const count = tri.length / 3;
  const lo = new Float64Array(count * 3),
    hi = new Float64Array(count * 3),
    mid = new Float64Array(count * 3);
  for (let t = 0; t < count; t++)
    for (let a = 0; a < 3; a++) {
      const x = v[3 * tri[3 * t] + a],
        y = v[3 * tri[3 * t + 1] + a],
        z = v[3 * tri[3 * t + 2] + a];
      lo[3 * t + a] = Math.min(x, y, z);
      hi[3 * t + a] = Math.max(x, y, z);
      mid[3 * t + a] = (x + y + z) / 3;
    }
  const order = Uint32Array.from({ length: count }, (_, i) => i);
  const nodes: number[] = [];
  const LEAF = 4;
  const build = (start: number, end: number): number => {
    const at = nodes.length / 8;
    nodes.push(0, 0, 0, 0, 0, 0, 0, 0);
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const cbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++)
      for (let a = 0; a < 3; a++) {
        const t = order[i];
        box[a] = Math.min(box[a], lo[3 * t + a]);
        box[3 + a] = Math.max(box[3 + a], hi[3 * t + a]);
        cbox[a] = Math.min(cbox[a], mid[3 * t + a]);
        cbox[3 + a] = Math.max(cbox[3 + a], mid[3 * t + a]);
      }
    for (let a = 0; a < 3; a++) {
      nodes[8 * at + a] = box[a] - origin[a];
      nodes[8 * at + 4 + a] = box[3 + a] - origin[a];
    }
    if (end - start <= LEAF) {
      nodes[8 * at + 3] = start;
      nodes[8 * at + 7] = (end - start) | 0x80000000;
      return at;
    }
    const axis = [0, 1, 2].reduce(
      (best, a) => (cbox[3 + a] - cbox[a] > cbox[3 + best] - cbox[best] ? a : best),
      0,
    );
    const part = order.subarray(start, end);
    part.sort((p, q) => mid[3 * p + axis] - mid[3 * q + axis]);
    const half = (start + end) >> 1;
    const left = build(start, half),
      right = build(half, end);
    nodes[8 * at + 3] = left;
    nodes[8 * at + 7] = right;
    return at;
  };
  build(0, count);
  const words = new ArrayBuffer(nodes.length * 4);
  const f = new Float32Array(words),
    u = new Uint32Array(words);
  for (let i = 0; i < nodes.length; i++)
    if ((i & 3) === 3) u[i] = nodes[i] >>> 0;
    else f[i] = nodes[i];
  const corners = new Float32Array(count * 12);
  for (let i = 0; i < count; i++)
    for (let k = 0; k < 3; k++)
      for (let a = 0; a < 3; a++)
        corners[12 * i + 4 * k + a] = v[3 * tri[3 * order[i] + k] + a] - origin[a];
  return { nodes: words, corners };
}

const COMMON = /* wgsl */ `
struct Params { dims: vec3u, total: u32, step: f32, universal: f32, rounding: f32, cells: u32, ray: vec3f, pad: f32 };
@group(0) @binding(0) var<uniform> P: Params;
fn flat(wg: vec3u, local: u32) -> u32 { return (wg.y * 256u + wg.x) * 64u + local; }
`;

const BAKE =
  COMMON +
  /* wgsl */ `
struct Node { lo: vec3f, a: u32, hi: vec3f, b: u32 };
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> dist: array<f32>;
@group(0) @binding(4) var<storage, read_write> largest: atomic<u32>;

fn boxDist2(p: vec3f, lo: vec3f, hi: vec3f) -> f32 { let d = max(max(lo - p, p - hi), vec3f(0.)); return dot(d, d); }

fn closest(p: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec3f {
  let ab = b - a; let ac = c - a; let ap = p - a;
  let d1 = dot(ab, ap); let d2 = dot(ac, ap);
  if (d1 <= 0. && d2 <= 0.) { return a; }
  let bp = p - b; let d3 = dot(ab, bp); let d4 = dot(ac, bp);
  if (d3 >= 0. && d4 <= d3) { return b; }
  let vc = d1 * d4 - d3 * d2;
  if (vc <= 0. && d1 >= 0. && d3 <= 0.) { return a + ab * (d1 / (d1 - d3)); }
  let cp = p - c; let d5 = dot(ab, cp); let d6 = dot(ac, cp);
  if (d6 >= 0. && d5 <= d6) { return c; }
  let vb = d5 * d2 - d1 * d6;
  if (vb <= 0. && d2 >= 0. && d6 <= 0.) { return a + ac * (d2 / (d2 - d6)); }
  let va = d3 * d6 - d5 * d4;
  if (va <= 0. && d4 - d3 >= 0. && d5 - d6 >= 0.) { return b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6))); }
  let den = 1. / (va + vb + vc);
  return a + ab * (vb * den) + ac * (vc * den);
}

fn crosses(o: vec3f, dir: vec3f, a: vec3f, b: vec3f, c: vec3f) -> bool {
  let e1 = b - a; let e2 = c - a; let q0 = cross(dir, e2); let det = dot(e1, q0);
  if (abs(det) < 1e-14) { return false; }
  let inv = 1. / det; let s = o - a; let u = dot(s, q0) * inv;
  if (u < 0. || u > 1.) { return false; }
  let q = cross(s, e1); let v = dot(dir, q) * inv;
  if (v < 0. || u + v > 1.) { return false; }
  return dot(e2, q) * inv > 0.;
}

fn hitsBox(o: vec3f, inv: vec3f, lo: vec3f, hi: vec3f) -> bool {
  let t0 = (lo - o) * inv; let t1 = (hi - o) * inv;
  let near = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let far = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  return far >= max(near, 0.);
}

fn parity(p: vec3f, dir: vec3f) -> bool {
  let inv = 1. / dir;
  var stack: array<u32, 48>;
  var hits = 0u;
  var top = 1u; stack[0] = 0u;
  while (top > 0u) {
    top -= 1u;
    let n = nodes[stack[top]];
    if (!hitsBox(p, inv, n.lo, n.hi)) { continue; }
    if ((n.b & 0x80000000u) != 0u) {
      for (var t = n.a; t < n.a + (n.b & 0x7fffffffu); t++) {
        if (crosses(p, dir, tris[3u * t].xyz, tris[3u * t + 1u].xyz, tris[3u * t + 2u].xyz)) { hits += 1u; }
      }
    } else { stack[top] = n.a; stack[top + 1u] = n.b; top += 2u; }
  }
  return (hits & 1u) == 1u;
}

@compute @workgroup_size(64)
fn bake(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) li: u32) {
  let i = flat(wg, li);
  if (i >= P.total) { return; }
  let x = i % P.dims.x; let y = (i / P.dims.x) % P.dims.y; let z = i / (P.dims.x * P.dims.y);
  let p = vec3f(f32(x), f32(y), f32(z)) * P.step;
  var stack: array<u32, 48>;
  var top = 1u; stack[0] = 0u;
  var best = 1e30;
  while (top > 0u) {
    top -= 1u;
    let n = nodes[stack[top]];
    if (boxDist2(p, n.lo, n.hi) >= best) { continue; }
    if ((n.b & 0x80000000u) != 0u) {
      for (var t = n.a; t < n.a + (n.b & 0x7fffffffu); t++) {
        let q = closest(p, tris[3u * t].xyz, tris[3u * t + 1u].xyz, tris[3u * t + 2u].xyz) - p;
        best = min(best, dot(q, q));
      }
    } else {
      let l = nodes[n.a]; let r = nodes[n.b];
      let dl = boxDist2(p, l.lo, l.hi); let dr = boxDist2(p, r.lo, r.hi);
      if (dl < dr) {
        if (dr < best) { stack[top] = n.b; top += 1u; }
        if (dl < best) { stack[top] = n.a; top += 1u; }
      } else {
        if (dl < best) { stack[top] = n.a; top += 1u; }
        if (dr < best) { stack[top] = n.b; top += 1u; }
      }
    }
  }
  // inside when the crossings along the fixed ray are odd; a ray through an edge or a vertex can miscount
  // in f32, so a second ray checks it and a third breaks a tie
  var inside = parity(p, P.ray);
  if (parity(p, vec3f(0.217604718497123, 1., 0.531908234812331)) != inside) { inside = parity(p, vec3f(-0.4630152, 0.2834911, 1.)); }
  let d = select(1., -1., inside) * sqrt(best);
  dist[i] = d;
  atomicMax(&largest, bitcast<u32>(abs(d)));
}
`;

const LOCAL =
  COMMON +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> dist: array<f32>;
@group(0) @binding(2) var<storage, read_write> cells: array<f32>;
@group(0) @binding(3) var<storage, read_write> nodes: array<vec4f>;

fn corner(k: u32) -> vec3f { return vec3f(f32(k & 1u), f32((k >> 1u) & 1u), f32(k >> 2u)); }

// The offline bound: a signed distance is 1-Lipschitz, so on a 6x6x6 split of the cell the error at a
// sub-point is at most interpolated - value(node) + |sub-point - node| for each corner node; take the
// tightest node per subcell (its corners bound it), the worst subcell for the cell.
@compute @workgroup_size(64)
fn margin(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) li: u32) {
  let i = flat(wg, li);
  if (i >= P.cells) { return; }
  let cx = P.dims.x - 1u; let cy = P.dims.y - 1u;
  let x = i % cx; let y = (i / cx) % cy; let z = i / (cx * cy);
  var d: array<f32, 8>;
  var near = false;
  for (var k = 0u; k < 8u; k++) {
    let c = vec3u(x, y, z) + vec3u(corner(k));
    d[k] = dist[c.x + P.dims.x * (c.y + P.dims.y * c.z)];
    near = near || abs(d[k]) <= 3. * P.step;
  }
  var m = P.universal;
  if (near) {
    var interp: array<f32, 343>;
    for (var s = 0u; s < 343u; s++) {
      let t = vec3f(f32(s % 7u), f32((s / 7u) % 7u), f32(s / 49u)) / 6.;
      var v = 0.;
      for (var k = 0u; k < 8u; k++) {
        let w = mix(1. - t, t, corner(k));
        v += w.x * w.y * w.z * d[k];
      }
      interp[s] = v;
    }
    var worst = 0.;
    for (var sc = 0u; sc < 216u; sc++) {
      let base = vec3u(sc % 6u, (sc / 6u) % 6u, sc / 36u);
      var tight = 1e30;
      for (var n = 0u; n < 8u; n++) {
        var bound = 0.;
        for (var k = 0u; k < 8u; k++) {
          let g = base + vec3u(corner(k));
          let s = g.x + 7u * (g.y + 7u * g.z);
          let t = vec3f(g) / 6.;
          bound = max(bound, interp[s] - d[n] + P.step * length(t - corner(n)));
        }
        tight = min(tight, bound);
      }
      worst = max(worst, tight);
    }
    m = min(P.universal, worst);
  }
  cells[i] = m + P.rounding;
}

@compute @workgroup_size(64)
fn node(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) li: u32) {
  let i = flat(wg, li);
  if (i >= P.total) { return; }
  let at = vec3u(i % P.dims.x, (i / P.dims.x) % P.dims.y, i / (P.dims.x * P.dims.y));
  var g: vec3f;
  for (var axis = 0u; axis < 3u; axis++) {
    var a = at; var b = at;
    a[axis] = select(at[axis] - 1u, 0u, at[axis] == 0u);
    b[axis] = min(at[axis] + 1u, P.dims[axis] - 1u);
    let slope = dist[b.x + P.dims.x * (b.y + P.dims.y * b.z)] - dist[a.x + P.dims.x * (a.y + P.dims.y * a.z)];
    g[axis] = slope / (P.step * f32(b[axis] - a[axis]));
  }
  var m = 0.;
  for (var k = 0u; k < 8u; k++) {
    let neg = vec3u(corner(k));
    let c = min(vec3u(max(vec3i(at) - vec3i(neg), vec3i(0))), P.dims - vec3u(2u));
    m = max(m, cells[c.x + (P.dims.x - 1u) * (c.y + (P.dims.y - 1u) * c.z)]);
  }
  nodes[i] = vec4f(g, m);
}
`;

const pipelines = new WeakMap<
  GPUDevice,
  { bake: GPUComputePipeline; margin: GPUComputePipeline; node: GPUComputePipeline }
>();
function pipelinesFor(device: GPUDevice) {
  let p = pipelines.get(device);
  if (!p) {
    const bake = device.createShaderModule({ code: BAKE }),
      local = device.createShaderModule({ code: LOCAL });
    p = {
      bake: device.createComputePipeline({
        layout: 'auto',
        compute: { module: bake, entryPoint: 'bake' },
      }),
      margin: device.createComputePipeline({
        layout: 'auto',
        compute: { module: local, entryPoint: 'margin' },
      }),
      node: device.createComputePipeline({
        layout: 'auto',
        compute: { module: local, entryPoint: 'node' },
      }),
    };
    pipelines.set(device, p);
  }
  return p;
}

const groups = (count: number): [number, number] => {
  const g = Math.ceil(count / 64);
  return [Math.min(g, 256), Math.ceil(g / 256)];
};

async function readBack(device: GPUDevice, source: GPUBuffer, bytes: number): Promise<ArrayBuffer> {
  const staging = device.createBuffer({
    size: bytes,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(source, 0, staging, 0, bytes);
  device.queue.submit([encoder.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const out = staging.getMappedRange().slice(0);
  staging.destroy();
  return out;
}

/**
 * Bake the body's signed distance field on `device`.
 * positions: world metres, `stride` floats per vertex (xyz first); triangles: three vertex indices each.
 */
export async function bakeBodyField(
  device: GPUDevice,
  positions: ArrayLike<number>,
  triangles: ArrayLike<number>,
  o: { stride?: number; step?: number; padding?: number; local?: boolean } = {},
): Promise<BodyField> {
  const t0 = performance.now();
  const stride = o.stride ?? 3,
    step = o.step ?? 0.006,
    padding = o.padding ?? 0.04;
  const count = Math.floor(positions.length / stride);
  const v = new Float64Array(count * 3);
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++)
    for (let a = 0; a < 3; a++) {
      const x = Number(positions[stride * i + a]);
      v[3 * i + a] = x;
      lo[a] = Math.min(lo[a], x);
      hi[a] = Math.max(hi[a], x);
    }
  // the offline grid: bounds less the padding, ceil(extent / step) + 1 samples per axis
  const boundsMin = lo.map((x) => x - padding) as [number, number, number];
  const dims = [0, 1, 2].map((a) => Math.ceil((hi[a] + padding - boundsMin[a]) / step) + 1) as [
    number,
    number,
    number,
  ];
  const total = dims[0] * dims[1] * dims[2];
  const cells = (dims[0] - 1) * (dims[1] - 1) * (dims[2] - 1);
  const tree = buildTree(v, Uint32Array.from(triangles), boundsMin);
  const t1 = performance.now();

  const P = pipelinesFor(device);
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  const make = (size: number, use = usage) =>
    device.createBuffer({ size: Math.max(16, size), usage: use });
  const nodeBuf = make(tree.nodes.byteLength),
    triBuf = make(tree.corners.byteLength);
  device.queue.writeBuffer(nodeBuf, 0, tree.nodes);
  device.queue.writeBuffer(triBuf, 0, tree.corners);
  const dist = make(total * 4),
    largest = make(4);
  const params = make(64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const writeParams = (universal: number, rounding: number) => {
    const b = new ArrayBuffer(64);
    new Uint32Array(b, 0, 4).set([...dims, total]);
    new Float32Array(b, 16, 3).set([step, universal, rounding]);
    new Uint32Array(b, 28, 1)[0] = cells;
    new Float32Array(b, 32, 3).set(BAKE_RAY);
    device.queue.writeBuffer(params, 0, b);
  };
  writeParams(0, 0);
  let encoder = device.createCommandEncoder();
  let pass = encoder.beginComputePass();
  pass.setPipeline(P.bake);
  pass.setBindGroup(
    0,
    device.createBindGroup({
      layout: P.bake.getBindGroupLayout(0),
      entries: [params, nodeBuf, triBuf, dist, largest].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    }),
  );
  pass.dispatchWorkgroups(...groups(total));
  pass.end();
  device.queue.submit([encoder.finish()]);
  const maxAbs = new Float32Array(await readBack(device, largest, 4))[0];
  const t2 = performance.now();

  const universal = Math.sqrt(3) * 0.5 * step;
  const error = universal + maxAbs * F32_EPS + 1e-12;
  let nodesOut: GPUBuffer | null = null;
  if (o.local !== false) {
    writeParams(universal, maxAbs * F32_EPS + 2e-6);
    const cellBuf = make(cells * 4);
    nodesOut = make(total * 16);
    encoder = device.createCommandEncoder();
    pass = encoder.beginComputePass();
    pass.setPipeline(P.margin);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: P.margin.getBindGroupLayout(0),
        entries: [params, dist, cellBuf].map((buffer, binding) => ({
          binding,
          resource: { buffer },
        })),
      }),
    );
    pass.dispatchWorkgroups(...groups(cells));
    pass.setPipeline(P.node);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: P.node.getBindGroupLayout(0),
        entries: [params, dist, cellBuf, nodesOut].map((buffer, binding) => ({
          binding,
          resource: { buffer },
        })),
      }),
    );
    pass.dispatchWorkgroups(...groups(total));
    pass.end();
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    cellBuf.destroy();
  }
  const t3 = performance.now();
  const [data, nodes] = await Promise.all([
    readBack(device, dist, total * 4),
    nodesOut ? readBack(device, nodesOut, total * 16) : Promise.resolve(null),
  ]);
  const t4 = performance.now();
  for (const b of [nodeBuf, triBuf, dist, largest, params, nodesOut]) b?.destroy();
  return {
    dimensions: dims,
    boundsMin,
    step,
    error,
    data: new Float32Array(data),
    nodes: nodes ? new Float32Array(nodes) : null,
    timing: {
      treeMs: t1 - t0,
      distanceMs: t2 - t1,
      localMs: t3 - t2,
      readMs: t4 - t3,
      totalMs: t4 - t0,
    },
  };
}

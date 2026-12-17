// The step loop on WebGPU. One step, in the engine's order (src/gpu_vbd.rs `step_inner` and
// `sweep`): targets and first guess -> `predict` -> `iterations` sweeps, each one `iterate`
// dispatch per colour -> velocities. Everything stays on the GPU; the caller reads
// `positionBuffer` (vec4f per vertex, local to `origin`) however it likes.

import { BALL_BYTES, termVertices } from './pack.js';
import { sweepRegion } from './sweep-region.js';
import { bodyFieldTexture } from './body-texture.js';

// ours: settings for the cloth after a hand lets go of it on a fitting screen. The default rest damping
// (below 0.2 m/s) and the 8 s rest limit freeze a hem that is still sliding down after a yank; with these
// it slides back under its own weight and still comes to rest (pair it with bodyFriction 0.3 on the body).
export const AFTER_RELEASE = { restSpeed: 0.05, quietLimit: 1800 };

export const GRAB_STIFFNESS = 300;

export const DEFAULT_SETTINGS = Object.freeze({
  dt: 1 / 240, // s, the engine's default; 16 sweeps at 1/60 leave the sheet visibly rubbery
  iterations: 16, // sweeps over all colours per step
  damping: 1.5, // 1/s, as the engine's default
  gravity: [0, -9.81, 0],
  radius: 1e9, // m, movement bound of one step when `contact` is 0: effectively none
  contact: 0, // m, contact distance; above 0 the engine's movement bound applies (share of 2..4 x this)
  relaxation: 0.45, // share of the contact query distance a vertex may move in one step
  bodyStiffness: 5000, // N/m, penalty of the body's distance field (when the pack has `body`)
  bodyFriction: 0, // Coulomb coefficient of cloth against the body field
  bodySlip: 0.001, // m/s, speed below which that friction is smoothed
  restDamping: 40, // 1/s, extra damping of a vertex slower than `restSpeed`, growing as it slows; 0 = off. A patch: what keeps feeding the motion is not found
  restSpeed: 0.2, // m/s
  bendDamping: 0, // s, the bend term resists the change of its fold within a step (ours); 0 = off. Needs `refresh` off
  bendCap: 0, // upper limit of a bend term's weight (ours); 0 = none
  // Bend weight at most this share of the term's vertices' inertia (ours, see bend_weight in
  // vbd.wgsl); 0 = none. Without a limit the few stiff bend edges of small triangles keep settled
  // cloth moving.
  bendRatio: 10,
  bendScale: 1, // multiplies every bend weight
  stretchScale: 1, // multiplies the triangles' membrane energy
  squeeze: -1, // >= 0: compression share of the triangles instead of the package's
  bodyNormalSmooth: false, // body normal from central differences (six more field samples per evaluation)
  layerScale: 1, // share of the layer term's (kind 14) stiffness in force; raised from 0 for a soft start
  bodyStoredNormal: true, // with a version-2 field: normal from the stored node gradients (else from the distances)
  bodySkin: 0.001, // m, cloth thickness kept off the body, on top of the field's interpolation error
  // Rest is a speed, not a move per step: the three values below are given for a 1/60 s step and
  // rescaled to the step in use (0.5 mm per 1/60 s = 30 mm/s; 12 steps = 0.2 s; 480 steps = 8 s).
  quiet: 0.0005, // m, largest move of a vertex per 1/60 s that still counts as rest
  quietSteps: 12, // steps in a row under `quiet`
  quietLimit: 480, // steps after which the cloth rests regardless
  // Cloth against cloth (ours, selfcontact.wgsl): gap kept between a vertex and the triangles near
  // it (0 = off), its stiffness, how far pairs are looked for at each step start, the friction
  // coefficient, and how far along the cloth (start-pose edge lengths, seams and joins of length 0)
  // a vertex's neighbours are never pairs: a sewn seam is not a contact.
  selfGap: 0,
  // when it starts: 'seams' = once the median seam pair is closer than `selfSeamGap` (from a flat
  // layout, pairs found while seams pull panels through each other keep the wrong side);
  // 'now' = from the first step (a start from a finished pose)
  selfStart: 'seams',
  selfSeamGap: 0.002,
  selfSeamShare: 0.9, // which seam pair is measured: 0.5 = the median, 0.9 = all but the widest tenth
  selfStiffness: 1000,
  selfQuery: 0.008,
  selfFriction: 0.3,
  selfExclude: 0.03,
  // the pair search: 0 = every triangle at every step; N = a hashed grid rebuilt every N steps,
  // keeping per vertex the nearest triangles within `selfReach` (0 = twice `selfQuery`); cell edge
  // `selfCell` (0 = 2.5 reaches: fewer cells a triangle touches, shorter lists than a cell of one reach)
  selfGrid: 4,
  selfReach: 0,
  selfCell: 0,
  // Stretch limit (ours, membrane term in vbd.wgsl): an edge longer than this many times its pattern
  // length gets an extra energy of `strainStiffness` x the fabric's warp stiffness per unit of
  // excess strain; 0 = off (the engine's step)
  strainLimit: 0,
  strainStiffness: 100,
  refresh: false, // re-centre the bounds between sweeps when 1% of the vertices sit on them (engine's CPU step)
});

const TERM_BYTES = 80;
const SELF_SLOTS = 8; // as in vbd.wgsl and selfcontact.wgsl
const SELF_CANDIDATES = 24; // as in selfcontact.wgsl
const SELF_GRID_PER = 160; // grid entries a triangle may take on average
const SELF_TERMS = SELF_SLOTS + 2; // per vertex: its slots, then its corner list (40 words)

async function text(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`cannot load ${url}`);
  return response.text();
}

/** Shader sources, relative to this module. */
export async function loadShaders(base = new URL('../shaders/', import.meta.url)) {
  const names = [
    'vbd',
    'reduce_portable',
    'reduce_subgroup',
    'probe_system',
    'step',
    'selfcontact',
  ];
  const sources = await Promise.all(names.map((name) => text(new URL(`${name}.wgsl`, base))));
  return Object.fromEntries(names.map((name, i) => [name, sources[i]]));
}

async function module(device, label, code) {
  const shader = device.createShaderModule({ label, code });
  const info = await shader.getCompilationInfo();
  const errors = info.messages.filter((m) => m.type === 'error');
  if (errors.length) {
    throw new Error(
      `${label}: ${errors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('; ')}`,
    );
  }
  return shader;
}

export class ClothSolver {
  /**
   * @param {GPUDevice} device
   * @param {ReturnType<import('./pack.js').packSheet>} pack
   * @param {object} shaders from `loadShaders`
   * @param {object} options settings, plus `subgroups` to use the engine's subgroup reductions
   */
  static async create(device, pack, shaders, options = {}) {
    const solver = new ClothSolver(device, pack, options);
    try {
      await solver.#build(shaders, Boolean(options.subgroups), options.sweepMask);
      return solver;
    } catch (error) {
      // If pipeline creation fails, drop this owner's texture lease, not the live solver's.
      solver.dispose();
      throw error;
    }
  }

  constructor(device, pack, options) {
    this.device = device;
    this.pack = pack;
    this.n = pack.n;
    this.origin = pack.origin;
    this.settings = { ...DEFAULT_SETTINGS, ...pack.settings, ...options.settings };
    this.steps = 0;
    // The alternate shader reserves independent ranges, one thread per cell.
    // Select its entry point and dispatch width together at construction.
    this.parallelGrid = Boolean(options.parallelGrid);
    this.grabCapacity = options.grabs ?? 4; // slots kept in the tail so a grab never rebuilds buffers
    this.grabs = new Map();
  }

  // A new contact graph replaces this solver on the same GPU device.
  // Release its storage, including the buffers held only by bind groups.
  #storage = [];
  dispose() {
    for (const resource of this.#storage) resource.destroy();
    this.#storage.length = 0;
  }

  async #build(shaders, subgroups, sweepMask) {
    const { device, pack, n } = this;
    this.subgroups = subgroups;
    // The engine swaps the lane builtin and the reduction file for subgroup devices; the copy
    // of vbd.wgsl itself is never edited.
    const lane = subgroups
      ? '@builtin(subgroup_invocation_id)'
      : '@builtin(local_invocation_index)';
    const code =
      (subgroups ? 'enable subgroups;\n' : '') +
      [
        shaders.vbd,
        subgroups ? shaders.reduce_subgroup : shaders.reduce_portable,
        shaders.probe_system,
      ]
        .join('\n')
        .replaceAll('@builtin(local_invocation_index)', lane);
    const vbd = await module(device, 'vbd', code);
    const step = await module(device, 'step', shaders.step);

    const S = GPUBufferUsage.STORAGE;
    const buffer = (label, data, usage) => {
      const size = Math.max(16, Math.ceil(data.byteLength / 4) * 4);
      const b = device.createBuffer({ label, size, usage: usage | GPUBufferUsage.COPY_DST });
      this.#storage.push(b);
      device.queue.writeBuffer(b, 0, data);
      return b;
    };
    const empty = (label, size, usage) => {
      const storage = device.createBuffer({ label, size: Math.max(16, size), usage });
      this.#storage.push(storage);
      return storage;
    };
    this.positionBuffer = buffer(
      'positions',
      pack.positions,
      S | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_SRC,
    );
    this.targets = empty('targets', n * 16, S | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    this.ranges = buffer('ranges', pack.ranges, S);
    // Tail room for grabs: one term per slot, and per grabbed vertex a private copy of its
    // dynamic incidence (contacts of the package) with the grab term appended.
    let longest = 0;
    for (let v = 0; v < n; v++)
      longest = Math.max(longest, pack.ranges[4 * v + 3] - pack.ranges[4 * v + 2]);
    this.grabRow = longest + 1;
    this.termBase = pack.terms.byteLength / TERM_BYTES;
    this.incidentBase = pack.incident.length;
    // self contact (ours): SELF_SLOTS term slots per vertex after the grabs
    this.selfBase = this.termBase + this.grabCapacity;
    this.terms = empty(
      'terms',
      (this.selfBase + n * SELF_TERMS) * TERM_BYTES,
      S | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    );
    bendFactors(pack);
    device.queue.writeBuffer(this.terms, 0, pack.terms);
    this.incident = empty(
      'incident',
      (this.incidentBase + this.grabCapacity * 3 * this.grabRow) * 4,
      S | GPUBufferUsage.COPY_DST,
    );
    device.queue.writeBuffer(this.incident, 0, pack.incident);
    // Colour of every dispatched vertex: a grab may only join vertices of different colours.
    this.colorOf = new Int32Array(n).fill(-1);
    (pack.colorRanges ?? []).forEach((color, c) => {
      for (let k = 0; k < color.count; k++) this.colorOf[pack.order[color.offset + k]] = c;
    });
    this.balls = empty(
      'balls',
      n * BALL_BYTES,
      S | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    );
    this.motion = empty('motion', 32, S | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    this.order = buffer('order', pack.order, S);
    this.probes = empty('probes', n * 64, S | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    this.start = empty('start', n * 16, S | GPUBufferUsage.COPY_DST);
    this.velocity = empty(
      'velocity',
      n * 16,
      S | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    );
    this.history = empty('history', n * 16, S | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
    this.params = empty('params', 64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    // One Config per colour, each at its own aligned offset of one uniform buffer.
    this.alignment = device.limits.minUniformBufferOffsetAlignment;
    this.colors = pack.colorRanges.length ? pack.colorRanges : [{ offset: 0, count: 0 }];
    this.config = empty(
      'config',
      this.alignment * this.colors.length,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );

    const entry = (binding, type, hasDynamicOffset = false) => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type, hasDynamicOffset },
    });
    // The body's distance field: a 3D texture of f32 (the stage's eight storage buffers are taken).
    // Without a body: one cell and zero stiffness.
    const field = pack.body ?? { dimensions: [2, 2, 2], data: new Float32Array(8).fill(1e9) };
    this.bodyTexture = bodyFieldTexture(device, field, this.#storage);
    this.body = empty('body', 96, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const vbdLayout = device.createBindGroupLayout({
      label: 'vbd',
      entries: [
        ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
          i === 7
            ? entry(i, 'uniform', true)
            : entry(i, i === 0 || i === 8 ? 'storage' : 'read-only-storage'),
        ),
        {
          binding: 9,
          visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: 'unfilterable-float', viewDimension: '3d' },
        },
        entry(10, 'uniform'),
      ],
    });
    const bindOrder = (order) => {
      const vbdBuffers = [
        this.positionBuffer,
        this.targets,
        this.ranges,
        this.terms,
        this.incident,
        this.balls,
        order,
        this.config,
        this.probes,
      ];
      return device.createBindGroup({
        layout: vbdLayout,
        entries: [
          ...vbdBuffers.map((b, binding) => ({
            binding,
            resource: binding === 7 ? { buffer: b, offset: 0, size: 16 } : { buffer: b },
          })),
          { binding: 9, resource: this.bodyTexture.createView() },
          { binding: 10, resource: { buffer: this.body } },
        ],
      });
    };
    this.vbdBind = bindOrder(this.order);
    if (sweepMask) {
      const { order, counts } = sweepRegion(pack, sweepMask);
      this.region = { counts, bind: bindOrder(buffer('sweep order', order, S)) };
    }
    const stepLayout = device.createBindGroupLayout({
      label: 'step',
      entries: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => entry(i, i === 6 ? 'uniform' : 'storage')),
    });
    const stepBuffers = [
      this.positionBuffer,
      this.targets,
      this.balls,
      this.start,
      this.velocity,
      this.history,
      this.params,
      this.motion,
    ];
    this.stepBind = device.createBindGroup({
      layout: stepLayout,
      entries: stepBuffers.map((b, binding) => ({ binding, resource: { buffer: b } })),
    });
    // self contact (ours): triangles and the neighbours a vertex never pairs with
    const { triangles, near } = selfTopology(pack, this.settings.selfExclude);
    // seam pairs (kind-2 terms joining two cloth vertices) for the start of self contact
    const words = new Uint32Array(pack.terms),
      seams = [];
    for (let t = 0; t < pack.termCount; t++)
      if (
        words[20 * t + 4] === 2 &&
        words[20 * t + 5] === 2 &&
        words[20 * t] < this.n &&
        words[20 * t + 1] < this.n
      )
        seams.push(words[20 * t], words[20 * t + 1]);
    this.seamPairs = new Uint32Array(seams);
    this.selfTriangles = triangles.length / 4;
    {
      let sum = 0;
      const x = pack.positions;
      for (let i = 0; i < triangles.length; i += 4)
        for (const [a, b] of [
          [0, 1],
          [1, 2],
          [2, 0],
        ])
          sum += Math.hypot(
            ...[0, 1, 2].map((k) => x[4 * triangles[i + a] + k] - x[4 * triangles[i + b] + k]),
          );
      this.meanEdge = sum / Math.max(1, (3 * triangles.length) / 4);
    }
    // grid: a power of two of cells, about 8 per triangle; room for SELF_GRID_PER entries a triangle
    this.gridCells = 1 << Math.ceil(Math.log2(Math.max(1024, 8 * this.selfTriangles)));
    this.gridCap = SELF_GRID_PER * this.selfTriangles;
    this.grid = empty(
      'self grid',
      (3 * this.gridCells + 2 + this.gridCap) * 4,
      S | GPUBufferUsage.COPY_SRC,
    );
    this.candidates = empty('self candidates', n * SELF_CANDIDATES * 4, S);
    this.selfAge = 0;
    this.find = empty('self find', 64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const findLayout = device.createBindGroupLayout({
      label: 'self contact',
      entries: [
        entry(0, 'read-only-storage'),
        entry(1, 'storage'),
        entry(2, 'read-only-storage'),
        entry(3, 'read-only-storage'),
        entry(4, 'uniform'),
        entry(5, 'storage'),
        entry(6, 'storage'),
      ],
    });
    this.findBind = device.createBindGroup({
      layout: findLayout,
      entries: [
        this.positionBuffer,
        this.terms,
        buffer('self triangles', triangles, S),
        buffer('self near', near, S),
        this.find,
        this.grid,
        this.candidates,
      ].map((b, binding) => ({ binding, resource: { buffer: b } })),
    });
    const pipeline = (shader, layout, entryPoint) =>
      device.createComputePipelineAsync({
        label: entryPoint,
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        compute: { module: shader, entryPoint },
      });
    [
      this.predict,
      this.iterate,
      this.probe,
      this.probeSystem,
      this.begin,
      this.finish,
      this.clear,
      this.measure,
      this.clipped,
      this.recentre,
      this.settle,
    ] = await Promise.all([
      pipeline(vbd, vbdLayout, 'predict'),
      pipeline(vbd, vbdLayout, 'iterate'),
      pipeline(vbd, vbdLayout, 'probe'),
      pipeline(vbd, vbdLayout, 'probe_system'),
      pipeline(step, stepLayout, 'begin'),
      pipeline(step, stepLayout, 'finish'),
      pipeline(step, stepLayout, 'clear'),
      pipeline(step, stepLayout, 'measure'),
      pipeline(step, stepLayout, 'clipped'),
      pipeline(step, stepLayout, 'recentre'),
      pipeline(step, stepLayout, 'settle'),
    ]);
    // Build the rest sweep on demand for a grip or an eligible local edit.
    // Play keeps its original shader module and pipelines.
    this.buildRestSweep = async (transform) => {
      const shader = await module(
        device,
        'grip',
        transform(code).replaceAll('@builtin(local_invocation_index)', lane),
      );
      const [record, iterate] = await Promise.all(
        ['remember_rest', 'iterate'].map((name) => pipeline(shader, vbdLayout, name)),
      );
      return { record, iterate };
    };
    const selfShader = await module(device, 'selfcontact', shaders.selfcontact);
    [
      this.findPairs,
      this.scatterCorners,
      this.gridClear,
      this.gridCount,
      this.gridScan,
      this.gridFill,
      this.gridGather,
    ] = await Promise.all(
      [
        'find_pairs',
        'scatter',
        'grid_clear',
        'grid_count',
        this.parallelGrid ? 'grid_reserve' : 'grid_scan',
        'grid_fill',
        'grid_gather',
      ].map((name) => pipeline(selfShader, findLayout, name)),
    );
    this.timing = device.features.has('timestamp-query')
      ? {
          set: device.createQuerySet({ type: 'timestamp', count: 2 }),
          resolve: empty('timing', 16, GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC),
          read: empty('timing read', 16, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST),
          busy: false,
        }
      : null;
    if (this.timing) this.#storage.push(this.timing.set);
    this.reset();
  }

  /** Dispatches one step issues: (clear + measure) + begin + predict + iterations x colours + finish. */
  get dispatchesPerStep() {
    const local = this.settings.localIterations
      ? this.settings.localIterations * this.region.counts.filter(Boolean).length
      : 0;
    return (
      local +
      3 +
      (this.settings.contact > 0 ? 2 : 0) +
      this.settings.iterations * (this.colors.length + (this.settings.refresh ? 3 : 0))
    );
  }

  /** Change settings; they apply from the next encoded step. */
  configure(settings = {}) {
    const extra = settings.localIterations ?? this.settings.localIterations ?? 0;
    if (
      !Number.isSafeInteger(extra) ||
      extra < 0 ||
      (extra &&
        (!this.region ||
          (settings.refresh ?? this.settings.refresh) ||
          (settings.chebyshev ?? this.settings.chebyshev) > 0))
    ) {
      throw Error('Local sweeps require a region without refresh or acceleration');
    }
    Object.assign(this.settings, settings);
    this.selfOn ??= this.settings.selfStart === 'now';
    const { dt, damping, gravity, radius, contact, relaxation } = this.settings;
    const params = new ArrayBuffer(64);
    new Float32Array(params).set([
      gravity[0],
      gravity[1],
      gravity[2],
      dt,
      damping,
      radius,
      0,
      contact,
      relaxation,
      Math.max(1, Math.ceil(0.01 * this.n)),
      this.settings.quiet * 60 * dt,
      0,
      this.settings.restDamping,
      this.settings.restSpeed,
    ]);
    new Uint32Array(params).set([this.n], 6);
    this.device.queue.writeBuffer(this.params, 0, params);
    const field = this.pack.body;
    const body = new ArrayBuffer(96);
    if (field) {
      // positions are local to `origin`; `shift` places the field elsewhere (stands only)
      const shift = field.shift ?? [0, 0, 0];
      new Float32Array(body, 0, 4).set([
        ...field.boundsMin.map((value, a) => value + shift[a] - this.origin[a]),
        field.step,
      ]);
      new Uint32Array(body, 16, 4).set([...field.dimensions, 0]);
      // with stored errors the margin is already inside the texture's distance
      new Float32Array(body, 32, 4).set([
        this.settings.bodySkin + (field.nodes ? 0 : field.error),
        this.settings.bodyStiffness,
        this.settings.bodyFriction,
        this.settings.bodySlip * this.settings.dt,
      ]);
    } else new Uint32Array(body, 16, 4).set([2, 2, 2, 0]);
    new Float32Array(body, 28, 1)[0] = this.settings.layerScale;
    new Float32Array(body, 52, 6).set([
      this.settings.bendDamping,
      this.settings.bendCap,
      this.settings.bendRatio,
      this.settings.bendScale,
      this.settings.squeeze,
      this.settings.stretchScale,
    ]);
    new Uint32Array(body, 76, 1)[0] = this.selfActive ? this.selfBase : 0; // self contact
    new Float32Array(body, 80, 2).set([this.settings.strainLimit, this.settings.strainStiffness]); // stretch limit (ours)
    new Float32Array(body, 88, 1)[0] = this.settings.edgeContact ? 1 : 0;
    const find = new ArrayBuffer(64);
    new Uint32Array(find, 0, 4).set([
      this.n,
      this.selfTriangles,
      this.selfBase,
      this.settings.selfGrid > 0 ? 1 : 0,
    ]);
    new Float32Array(find, 16, 6).set([
      this.settings.selfGap,
      this.settings.selfStiffness,
      this.settings.selfQuery,
      this.settings.selfFriction,
      this.settings.selfCell || 2.5 * (this.settings.selfReach || 2 * this.settings.selfQuery),
      this.settings.selfReach || 2 * this.settings.selfQuery,
    ]);
    // Optional sewing shader reads a thirteenth word. Its uniform
    // remains aligned to a full vec4 when using the ordinary shader.
    new Uint32Array(find, 40, 3).set([
      this.gridCells,
      this.gridCap,
      this.settings.selfSewing ? 1 : 0,
    ]);
    this.selfAge = 0; // rebuild the grid at the next step
    this.device.queue.writeBuffer(this.find, 0, find);
    new Uint32Array(body, 48, 1)[0] =
      field?.nodes && this.settings.bodyStoredNormal ? 2 : this.settings.bodyNormalSmooth ? 1 : 0;
    this.device.queue.writeBuffer(this.body, 0, body);
    const config = new ArrayBuffer(this.alignment * this.colors.length);
    const inverseDt = new Float32Array([1 / dt]);
    this.colors.forEach((color, i) => {
      new Uint32Array(config, i * this.alignment, 4).set([color.offset, color.count, this.n, 0]);
      new Float32Array(config, i * this.alignment + 12, 1).set(inverseDt);
    });
    this.device.queue.writeBuffer(this.config, 0, config);
  }

  /** Share of the layer term's stiffness in force (soft start); takes effect at the next submit. */
  setLayerScale(share) {
    this.settings.layerScale = share;
    this.device.queue.writeBuffer(this.body, 28, new Float32Array([share]));
  }

  /** Keep the contact sides when adding terms to an unchanged, resting mesh. */
  inheritContactSides(previous) {
    if (!this.selfActive || !previous.selfActive) return;
    if (
      previous.device !== this.device ||
      previous.n !== this.n ||
      !this.pack.indices ||
      previous.pack.indices !== this.pack.indices
    )
      throw new Error('Contact history requires the same mesh and device.');
    // find_pairs reads the previous triangle and side in each slot.
    // The following corner lists contain absolute term indices and
    // must be rebuilt by scatter at the new base.
    const commands = this.device.createCommandEncoder();
    commands.copyBufferToBuffer(
      previous.terms,
      previous.selfBase * TERM_BYTES,
      this.terms,
      this.selfBase * TERM_BYTES,
      this.n * SELF_SLOTS * TERM_BYTES,
    );
    this.device.queue.submit([commands.finish()]);
  }

  /** Back to the packed start pose at rest. */
  reset() {
    this.restSweep = undefined;
    this.origin = this.pack.origin;
    this.selfAge = 0; // the grid's lists belong to the old pose
    this.selfOn = this.settings.selfStart === 'now'; // from a reset, self contact waits for the seams again
    this.seamWatch = 0;
    const { device, pack, n } = this;
    device.queue.writeBuffer(this.positionBuffer, 0, pack.positions);
    device.queue.writeBuffer(this.ranges, 0, pack.ranges);
    this.grabs.clear();
    const start = new Float32Array(4 * n);
    const velocity = new Float32Array(4 * n);
    for (let i = 0; i < n; i++) {
      start[4 * i + 3] = pack.masses[i];
      if (pack.velocities) velocity.set(pack.velocities.subarray(3 * i, 3 * i + 3), 4 * i);
    }
    device.queue.writeBuffer(this.start, 0, start);
    device.queue.writeBuffer(this.velocity, 0, velocity);
    device.queue.writeBuffer(this.history, 0, new Float32Array(4 * n)); // w = 0: no guess history yet
    device.queue.writeBuffer(
      this.terms,
      this.selfBase * TERM_BYTES,
      new Uint8Array(n * SELF_TERMS * TERM_BYTES),
    ); // self contact: no pairs
    this.configure();
    this.steps = 0;
    this.wake();
  }

  /** Record the stationary load once, before the first grip term. The
   * grip shader uses the second n slots of the diagnostic buffer. */
  async rememberRest(transform, reference) {
    if (this.grabs.size || this.restSweep) throw Error('Expected unheld cloth at rest.');
    const { device } = this;
    const { record, iterate } = await this.buildRestSweep(transform);
    if (reference) {
      this.writeRestGradient(reference);
      this.restSweep = iterate;
      return;
    }
    const encoder = device.createCommandEncoder();
    encoder.clearBuffer(this.velocity);
    const pass = encoder.beginComputePass();
    this.#begin(pass);
    pass.setPipeline(record);
    pass.setBindGroup(0, this.vbdBind, [0]);
    pass.dispatchWorkgroups(this.n);
    pass.end();
    device.queue.submit([encoder.finish()]);
    this.restSweep = iterate;
  }

  /** A later grip must record the new pose, after any support rebuild. */
  forgetRest() {
    if (this.grabs.size) throw Error('Cannot replace the load during a grip.');
    this.restSweep = undefined;
  }

  #begin(pass) {
    pass.setBindGroup(0, this.stepBind);
    if (this.settings.contact > 0) {
      pass.setPipeline(this.clear); // also before `measure` when the last refresh left a count
      pass.dispatchWorkgroups(1);
      pass.setPipeline(this.measure);
      pass.dispatchWorkgroups(Math.ceil(this.n / 64));
    }
    pass.setPipeline(this.begin);
    pass.dispatchWorkgroups(Math.ceil(this.n / 64));
    if (this.selfActive) {
      // self contact (ours): pairs from the step-start positions
      pass.setBindGroup(0, this.findBind);
      if (this.settings.selfGrid > 0 && this.selfAge++ % this.settings.selfGrid === 0) {
        pass.setPipeline(this.gridClear);
        pass.dispatchWorkgroups(Math.ceil(this.gridCells / 64));
        pass.setPipeline(this.gridCount);
        pass.dispatchWorkgroups(Math.ceil(this.selfTriangles / 64));
        pass.setPipeline(this.gridScan);
        pass.dispatchWorkgroups(this.parallelGrid ? Math.ceil(this.gridCells / 64) : 1);
        pass.setPipeline(this.gridFill);
        pass.dispatchWorkgroups(Math.ceil(this.selfTriangles / 64));
        pass.setPipeline(this.gridGather);
        pass.dispatchWorkgroups(Math.ceil(this.n / 64));
      }
      pass.setPipeline(this.findPairs);
      pass.dispatchWorkgroups(Math.ceil(this.n / 64));
      pass.setPipeline(this.scatterCorners);
      pass.dispatchWorkgroups(Math.ceil(this.n / 64));
    }
  }

  /**
   * Hold a point of the cloth: a kind-2 term of the engine's shader with weights summing to 1.
   * Accept a single vertex or three mutually connected vertices (a triangle), so their colours differ and
   * nothing is recoloured. Returns a grab id, or null when no slot is free.
   * @param {{vertices:number[], weights:number[], target:number[], stiffness?:number}} grab target in scene coordinates
   */
  grab({ vertices, weights, target, stiffness = GRAB_STIFFNESS }) {
    const { device, pack } = this;
    let slot = 0;
    while (this.grabs.has(slot)) slot++;
    if (slot >= this.grabCapacity) return null;
    const colors = vertices.map((v) => this.colorOf[v]).filter((c) => c >= 0);
    const single = vertices.length === 1 && weights.length === 1 && weights[0] === 1;
    if (
      !single &&
      (vertices.length !== 3 ||
        new Set(vertices).size !== 3 ||
        new Set(colors).size !== colors.length)
    )
      throw new Error('grab requires one vertex or one triangle');
    for (const other of this.grabs.values())
      if (other.vertices.some((v) => vertices.includes(v))) return null;
    const term = this.termBase + slot;
    const data = new ArrayBuffer(TERM_BYTES);
    new Uint32Array(data).set([
      vertices[0],
      vertices[1] ?? vertices[0],
      vertices[2] ?? vertices[0],
      0,
      2,
      vertices.length,
      0,
      0,
    ]);
    new Float32Array(data).set(
      [
        weights[0],
        weights[1] ?? 0,
        weights[2] ?? 0,
        0,
        stiffness,
        0,
        0,
        0,
        ...this.#local(target),
        1,
      ],
      8,
    );
    device.queue.writeBuffer(this.terms, term * TERM_BYTES, data);
    vertices.forEach((v, j) => {
      const from = pack.ranges[4 * v + 2];
      const length = pack.ranges[4 * v + 3] - from;
      const row = new Uint32Array(length + 1);
      row.set(pack.incident.subarray(from, from + length));
      row[length] = term;
      const offset = this.incidentBase + (slot * 3 + j) * this.grabRow;
      device.queue.writeBuffer(this.incident, offset * 4, row);
      device.queue.writeBuffer(
        this.ranges,
        (4 * v + 2) * 4,
        new Uint32Array([offset, offset + length + 1]),
      );
    });
    (this.termTargets ??= new Map()).set(term, [...target]);
    this.grabs.set(slot, { vertices: [...vertices] });
    this.wake();
    return slot;
  }

  /** New target of a grab: only the term's `c.xyz` is rewritten. */
  moveGrab(id, target) {
    if (this.grabs.has(id)) this.setTermTarget(this.termBase + id, target);
  }

  /** Rewrite `c.xyz` of any kind-2 term, e.g. the grab a package carries in its own tail. */
  setTermTarget(term, target) {
    (this.termTargets ??= new Map()).set(term, [...target]);
    this.device.queue.writeBuffer(
      this.terms,
      term * TERM_BYTES + 64,
      new Float32Array(this.#local(target)),
    );
  }

  /**
   * Move the origin to the mean of the moving vertices, as the engine does at the start of every
   * part of a step. Reads the positions back and rewrites them, so it is for comparisons with
   * the engine's trace, not for the frame loop.
   */
  async rebase() {
    const total = this.pack.positions.length / 4;
    const local = await this.#read(this.positionBuffer, total * 16);
    const mean = [0, 0, 0];
    let moving = 0;
    for (let i = 0; i < this.n; i++) {
      if (local[4 * i + 3] > 0.5) continue;
      moving++;
      for (let a = 0; a < 3; a++) mean[a] += local[4 * i + a] + this.origin[a];
    }
    if (!moving) return;
    const origin = mean.map((sum) => sum / moving);
    for (let i = 0; i < total; i++)
      for (let a = 0; a < 3; a++) local[4 * i + a] = local[4 * i + a] + this.origin[a] - origin[a];
    this.origin = origin;
    this.device.queue.writeBuffer(this.positionBuffer, 0, local);
    for (const [term, target] of this.termTargets ?? [])
      this.device.queue.writeBuffer(
        this.terms,
        term * TERM_BYTES + 64,
        new Float32Array(this.#local(target)),
      );
  }

  // Removing passive damping must keep the motion recorded since the
  // hand let go. A normal release always starts a fresh quiet window.
  release(id, { endDamping = false } = {}) {
    const grab = this.grabs.get(id);
    if (!grab) return;
    for (const v of grab.vertices) {
      this.device.queue.writeBuffer(
        this.ranges,
        (4 * v + 2) * 4,
        this.pack.ranges.subarray(4 * v + 2, 4 * v + 4),
      );
    }
    this.grabs.delete(id);
    if (!endDamping) this.wake();
  }

  /**
   * Rest. `state` is 'dragging' while a point is held, 'resting' once the largest move of a
   * vertex per step stayed under `settings.quiet` for `settings.quietSteps` steps in a row (or
   * `settings.quietLimit` steps passed since the last wake), else 'settling'. The caller skips
   * `encodeSteps` while resting and calls `checkRest` now and then (it reads 20 bytes).
   */
  get state() {
    return this.grabs.size ? 'dragging' : this.resting ? 'resting' : 'settling';
  }

  /** Self contact is on: a gap is set and, unless it starts at once, the seams have closed. */
  get selfActive() {
    return this.settings.selfGap > 0 && (this.selfOn || this.settings.selfStart === 'now');
  }

  /**
   * Self contact waiting for the seams (ours): every 0.1 s of cloth time, the median seam pair
   * distance; under `selfSeamGap` it switches self contact on (with fresh pairs) until a reset.
   */
  async watchSeams() {
    if (
      this.settings.selfGap <= 0 ||
      this.selfActive ||
      this.seamChecking ||
      !this.seamPairs.length
    )
      return this.selfActive;
    if (this.steps - (this.seamWatch ?? 0) < Math.round(0.1 / this.settings.dt)) return false;
    this.seamChecking = true;
    this.seamWatch = this.steps;
    const p = await this.#read(this.positionBuffer, this.n * 16);
    this.seamChecking = false;
    const pairs = this.seamPairs,
      gaps = new Float32Array(pairs.length / 2);
    for (let i = 0; i < gaps.length; i++) {
      const a = 4 * pairs[2 * i],
        b = 4 * pairs[2 * i + 1];
      gaps[i] = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
    }
    gaps.sort();
    this.seamMedian =
      gaps[Math.min(gaps.length - 1, Math.floor(this.settings.selfSeamShare * gaps.length))];
    if (this.seamMedian < this.settings.selfSeamGap && !this.selfOn) {
      this.selfOn = true;
      this.selfOnAt = this.steps;
      this.device.queue.writeBuffer(
        this.terms,
        this.selfBase * TERM_BYTES,
        new Uint8Array(this.n * SELF_TERMS * TERM_BYTES),
      );
      this.configure();
    }
    return this.selfActive;
  }

  /** Leave rest and start the count again: a grab, a release, a reset, an edit. */
  wake() {
    this.resting = false;
    this.awake = 0;
    this.wakes = (this.wakes ?? 0) + 1;
    this.device.queue.writeBuffer(this.motion, 12, new Uint32Array([0]));
  }

  async checkRest() {
    if (this.resting || this.checking) return this.state;
    this.checking = true;
    const [wakes, awake] = [this.wakes, this.awake];
    const words = new Uint32Array((await this.#read(this.motion, 32)).buffer);
    this.checking = false;
    this.quietRun = words[3];
    this.lastMove = new Float32Array(words.buffer, 16, 1)[0];
    if (
      wakes === this.wakes &&
      !this.grabs.size &&
      (words[3] >= this.settings.quietSteps / (60 * this.settings.dt) ||
        awake >= this.settings.quietLimit / (60 * this.settings.dt))
    ) {
      this.resting = true;
      this.restedAfter = awake;
      this.restedBy = words[3] >= this.settings.quietSteps ? 'quiet' : 'limit';
    }
    return this.state;
  }

  #local(world) {
    return [world[0] - this.origin[0], world[1] - this.origin[1], world[2] - this.origin[2]];
  }

  #sweeps(pass, predict, sweeps) {
    if (predict) {
      pass.setPipeline(this.predict);
      pass.setBindGroup(0, this.vbdBind, [0]);
      pass.dispatchWorkgroups(Math.ceil(this.n / 64));
    }
    const groups = Math.ceil(this.n / 64);
    for (let sweep = 0; sweep < sweeps; sweep++) {
      // Before every sweep, the first included (a clipped warm start counts), as the CPU step.
      if (this.settings.refresh) {
        pass.setBindGroup(0, this.stepBind);
        pass.setPipeline(this.clear);
        pass.dispatchWorkgroups(1);
        pass.setPipeline(this.clipped);
        pass.dispatchWorkgroups(groups);
        pass.setPipeline(this.recentre);
        pass.dispatchWorkgroups(groups);
      }
      pass.setPipeline(this.restSweep ?? this.iterate);
      this.colors.forEach((color, i) => {
        if (!color.count) return;
        pass.setBindGroup(0, this.vbdBind, [i * this.alignment]);
        pass.dispatchWorkgroups(color.count); // one 32-lane workgroup per vertex
      });
    }
  }

  /**
   * One whole step, submitted pass by pass with the positions read after each: the prediction,
   * then every colour of every sweep. For comparing against a pass-by-pass trace; slow.
   */
  async tracedStep() {
    const groups = Math.ceil(this.n / 64);
    const out = [];
    const submit = async (kind, iteration, color, fill) => {
      const encoder = this.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      fill(pass);
      pass.end();
      this.device.queue.submit([encoder.finish()]);
      if (kind) out.push({ kind, iteration, color, world: await this.readWorld() });
    };
    await submit('predict', null, null, (pass) => {
      this.#begin(pass);
      this.#sweeps(pass, true, 0);
    });
    for (
      let sweep = 1;
      sweep <= this.settings.iterations + (this.settings.localIterations ?? 0);
      sweep++
    ) {
      const region = sweep > this.settings.iterations ? this.region : undefined;
      for (let i = 0; i < this.colors.length; i++) {
        const count = region ? region.counts[i] : this.colors[i].count;
        if (!count) continue;
        await submit('color', sweep, i, (pass) => {
          pass.setPipeline(this.restSweep ?? this.iterate);
          pass.setBindGroup(0, region ? region.bind : this.vbdBind, [i * this.alignment]);
          pass.dispatchWorkgroups(count);
        });
      }
    }
    await submit(null, null, null, (pass) => {
      pass.setPipeline(this.finish);
      pass.setBindGroup(0, this.stepBind);
      pass.dispatchWorkgroups(groups);
      pass.setPipeline(this.settle);
      pass.dispatchWorkgroups(1);
    });
    this.steps += 1;
    return out;
  }

  /** Encode `count` whole steps into one compute pass. `timed` records GPU time of the pass. */
  encodeSteps(encoder, count = 1, timed = false) {
    const timing = timed && this.timing && !this.timing.busy ? this.timing : null;
    const pass = encoder.beginComputePass({
      label: 'cloth steps',
      timestampWrites: timing
        ? { querySet: timing.set, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 }
        : undefined,
    });
    for (let s = 0; s < count; s++) {
      this.#begin(pass);
      this.#sweeps(pass, true, this.settings.iterations);
      if (this.settings.localIterations) {
        pass.setPipeline(this.restSweep ?? this.iterate);
        const { bind, counts } = this.region;
        for (let sweep = 0; sweep < this.settings.localIterations; sweep++) {
          counts.forEach((count, i) => {
            if (!count) return;
            pass.setBindGroup(0, bind, [i * this.alignment]);
            pass.dispatchWorkgroups(count);
          });
        }
      }
      pass.setPipeline(this.finish);
      pass.setBindGroup(0, this.stepBind);
      pass.dispatchWorkgroups(Math.ceil(this.n / 64));
      pass.setPipeline(this.settle);
      pass.dispatchWorkgroups(1);
    }
    pass.end();
    this.steps += count;
    this.awake += count;
    if (timing) {
      encoder.resolveQuerySet(timing.set, 0, 2, timing.resolve, 0);
      encoder.copyBufferToBuffer(timing.resolve, 0, timing.read, 0, 16);
    }
    return Boolean(timing);
  }

  /** After submitting an `encodeSteps(.., true)` that returned true: GPU milliseconds of that pass. */
  async readTiming() {
    const timing = this.timing;
    timing.busy = true;
    try {
      await timing.read.mapAsync(GPUMapMode.READ);
      const [a, b] = new BigUint64Array(timing.read.getMappedRange().slice(0));
      timing.read.unmap();
      return Number(b - a) / 1e6;
    } finally {
      timing.busy = false;
    }
  }

  /**
   * Run `count` steps and wait for the GPU; returns wall milliseconds per step. `before(step)`
   * (1-based number of the step about to run) forces one step per submit, e.g. to move a grab.
   */
  async run(count, batch = 8, before = null) {
    const start = performance.now();
    if (before) batch = 1;
    for (let done = 0; done < count; done += batch) {
      if (before) before(this.steps + 1);
      const encoder = this.device.createCommandEncoder();
      this.encodeSteps(encoder, Math.min(batch, count - done));
      this.device.queue.submit([encoder.finish()]);
    }
    await this.device.queue.onSubmittedWorkDone();
    const ms = (performance.now() - start) / count;
    await this.watchSeams();
    return ms;
  }

  async #read(buffer, bytes, encoder = this.device.createCommandEncoder()) {
    const read = this.device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    encoder.copyBufferToBuffer(buffer, 0, read, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(read.getMappedRange().slice(0));
    read.destroy();
    return data;
  }

  /**
   * A copy of the positions for picking, without waiting for it in the frame: a promise of
   * vec4f per cloth vertex, or null while all three read buffers are still in flight.
   */
  snapshot() {
    this.readPool ??= [];
    let slot = this.readPool.find((s) => !s.busy);
    if (!slot) {
      if (this.readPool.length >= 3) return null;
      slot = {
        buffer: this.device.createBuffer({
          size: this.n * 16,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        }),
        busy: false,
      };
      this.readPool.push(slot);
    }
    slot.busy = true;
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.positionBuffer, 0, slot.buffer, 0, this.n * 16);
    this.device.queue.submit([encoder.finish()]);
    return slot.buffer.mapAsync(GPUMapMode.READ).then(() => {
      const data = new Float32Array(slot.buffer.getMappedRange().slice(0));
      slot.buffer.unmap();
      slot.busy = false;
      return data;
    });
  }

  /** Positions, vec4f per vertex (xyz local to `origin`, w = pinned flag). */
  readPositions() {
    return this.#read(this.positionBuffer, this.n * 16);
  }

  /** Self contact (ours): the pairs of the last step start, [vertex, a, b, c] per used slot. */
  async readSelfPairs() {
    const words = new Uint32Array(
      (await this.#read(this.terms, (this.selfBase + this.n * SELF_SLOTS) * TERM_BYTES)).buffer,
    );
    const pairs = [];
    for (let s = this.selfBase; s < this.selfBase + this.n * SELF_SLOTS; s++)
      if (words[20 * s + 5] === 1) pairs.push(words.slice(20 * s, 20 * s + 4));
    return pairs;
  }

  /** Self contact (ours): the grid at its last rebuild: fullest cell, entries, entries that did not fit. */
  async readGridLoad() {
    const words = new Uint32Array(
      (await this.#read(this.grid, (3 * this.gridCells + 2 + this.gridCap) * 4)).buffer,
    );
    let most = 0;
    for (let c = 0; c < this.gridCells; c++) most = Math.max(most, words[c]);
    return {
      most,
      entries: words[2 * this.gridCells],
      dropped: words[3 * this.gridCells + 1 + this.gridCap],
      cells: this.gridCells,
      cellMm: +(
        1000 *
        (this.settings.selfCell || 2.5 * (this.settings.selfReach || 2 * this.settings.selfQuery))
      ).toFixed(1),
    };
  }

  readVelocities() {
    return this.#read(this.velocity, this.n * 16);
  }

  /** The adaptive guess's memory: a + damping*v of the last step, w > 0.5 = valid. */
  readHistory() {
    return this.#read(this.history, this.n * 16);
  }

  /** Positions in scene coordinates, xyz per cloth vertex, f64. */
  async readWorld() {
    const local = await this.readPositions();
    const world = new Float64Array(3 * this.n);
    for (let i = 0; i < this.n; i++)
      for (let a = 0; a < 3; a++) world[3 * i + a] = local[4 * i + a] + this.origin[a];
    return world;
  }

  /**
   * Measure the stationary load of an accepted pose before editing its material.
   * Keep the original contacts and gravity, remove residual velocity. A single
   * read copies a vec4f (gradient xyz, energy w) per vertex, never the field.
   */
  async readRestGradient() {
    const { quietSteps, dt } = this.settings;
    if (this.state !== 'resting' || !(this.quietRun >= quietSteps / (60 * dt)) || this.restSweep)
      throw Error('Expected unheld cloth after a full quiet window.');
    const encoder = this.device.createCommandEncoder();
    encoder.clearBuffer(this.velocity);
    const pass = encoder.beginComputePass();
    this.#begin(pass);
    pass.setPipeline(this.probe);
    pass.setBindGroup(0, this.vbdBind, [0]);
    pass.dispatchWorkgroups(this.n);
    pass.end();
    const load = await this.#read(this.probes, this.n * 16, encoder);
    if (!load.every(Number.isFinite)) throw Error('Non-finite rest gradient.');
    return load;
  }

  /** Slot 0 is also the contact snapshot. Reserve slot 1 for the prior load. */
  writeRestGradient(load) {
    if (
      this.grabs.size ||
      this.restSweep ||
      !(load instanceof Float32Array) ||
      load.length !== 4 * this.n ||
      !load.every(Number.isFinite)
    )
      throw Error('Invalid rest gradient for this solver.');
    this.device.queue.writeBuffer(this.probes, this.n * 16, load);
  }

  /** What `begin` prepares for the next step (targets, balls), without running the step. */
  async prepared() {
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    this.#begin(pass);
    pass.end();
    const targets = await this.#read(this.targets, this.n * 16, encoder);
    return { targets, balls: await this.#read(this.balls, this.n * BALL_BYTES) };
  }

  /**
   * The engine's `probe` (gradient xyz, energy w per vertex) on targets and balls given by the
   * caller, e.g. a package's own snapshot, at the current positions.
   */
  async probeWith(targets, balls) {
    this.device.queue.writeBuffer(this.targets, 0, targets);
    this.device.queue.writeBuffer(this.balls, 0, balls);
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.probe);
    pass.setBindGroup(0, this.vbdBind, [0]);
    pass.dispatchWorkgroups(this.n);
    pass.end();
    return this.#read(this.probes, this.n * 16, encoder);
  }

  /**
   * The GPU's local systems at the current positions, for checking against the CPU.
   * `partial` = sweeps of an unfinished step to run first (0 probes the start of a step, where
   * every vertex still sits on its start position). The state is left mid-step: `reset` after.
   */
  async probeSystems(partial = 0) {
    if (this.restSweep) throw Error('Reset cloth before reusing the grip residual buffer.');
    const n = this.n;
    let encoder = this.device.createCommandEncoder();
    let pass = encoder.beginComputePass();
    this.#begin(pass);
    if (partial > 0) this.#sweeps(pass, true, partial);
    pass.setPipeline(this.probe);
    pass.setBindGroup(0, this.vbdBind, [0]);
    pass.dispatchWorkgroups(n);
    pass.end();
    const engine = await this.#read(this.probes, n * 16, encoder); // (force, line-search energy)
    encoder = this.device.createCommandEncoder();
    pass = encoder.beginComputePass();
    pass.setPipeline(this.probeSystem);
    pass.setBindGroup(0, this.vbdBind, [0]);
    pass.dispatchWorkgroups(n);
    pass.end();
    const systems = await this.#read(this.probes, n * 64, encoder);
    const [positions, targets] = await Promise.all([
      this.readPositions(),
      this.#read(this.targets, n * 16),
    ]);
    return { positions, targets, engine, systems };
  }
}

/** A device with what the solver needs, or an error that says what is missing. */
export async function requestDevice(options = {}) {
  if (!navigator.gpu) throw new Error('WebGPU is not available');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('no WebGPU adapter');
  const features = ['timestamp-query'];
  if (options.subgroups) features.push('subgroups');
  const device = await adapter.requestDevice({
    requiredFeatures: features.filter((f) => adapter.features.has(f)),
    requiredLimits: {
      maxStorageBuffersPerShaderStage: Math.min(10, adapter.limits.maxStorageBuffersPerShaderStage),
    },
  });
  if (device.limits.maxStorageBuffersPerShaderStage < 8)
    throw new Error('needs 8 storage buffers per stage');
  return { adapter, device };
}

/**
 * Fills, for every bend term, a.z with its smallest wing height squared (m²) and b with 1/c_k,
 * c_k = |∂(n_a − n_b)/∂x_k|² of each of its four vertices on the starting positions (the pattern
 * laid out: undeformed triangles). Ours; the engine leaves a.z and b empty for bend terms.
 */
/**
 * Self contact (ours): the cloth's triangles (from the membrane terms, kind 0) as vec4u, and per
 * vertex the vertices closer than `reach` along the cloth: shortest paths over the triangles' edges
 * (their lengths in the start pose, flat for a package laid out flat) and every join of kind 2
 * (seams, buttons, tacks) at length 0. CSR: n+1 offsets (absolute), then the lists.
 */
export function selfTopology(pack, reach = 0.03) {
  const n = pack.n;
  const words = ArrayBuffer.isView(pack.terms)
    ? new Uint32Array(pack.terms.buffer, pack.terms.byteOffset, pack.terms.byteLength / 4)
    : new Uint32Array(pack.terms);
  const triangles = [];
  const links = Array.from({ length: n }, () => new Map());
  const x = pack.positions;
  const length = (a, b) =>
    Math.hypot(x[4 * a] - x[4 * b], x[4 * a + 1] - x[4 * b + 1], x[4 * a + 2] - x[4 * b + 2]);
  const link = (ids, joined) => {
    for (const a of ids)
      for (const b of ids)
        if (a !== b && a < n && b < n)
          links[a].set(b, joined ? 0 : Math.min(links[a].get(b) ?? Infinity, length(a, b)));
  };
  for (let t = 0; t < words.length / 20; t++) {
    const kind = words[20 * t + 4];
    if (kind === 0) {
      const ids = [words[20 * t], words[20 * t + 1], words[20 * t + 2]];
      if (ids.every((v) => v < n)) {
        triangles.push(...ids, 0);
        link(ids, false);
      }
    }
  }
  for (let o = 0; o < words.length; o += 20) {
    if (words[o + 4] !== 2 && words[o + 4] !== 15) continue;
    if (pack.separatedJoins?.has(o / 20)) continue;
    link(termVertices(words, o, words[o + 5]), true);
  }
  const lists = links.map((_, v) => {
    // Dijkstra cut at `reach`; the neighbourhoods are small, a sorted array is enough
    const best = new Map([[v, 0]]);
    const open = [[0, v]];
    while (open.length) {
      const [d, a] = open.shift();
      if (d > best.get(a)) continue;
      for (const [b, l] of links[a]) {
        const e = d + l;
        if (e < reach && e < (best.get(b) ?? Infinity)) {
          best.set(b, e);
          let i = open.length;
          while (i > 0 && open[i - 1][0] > e) i--;
          open.splice(i, 0, [e, b]);
        }
      }
    }
    best.delete(v);
    return [...best.keys()].sort((p, q) => p - q); // by id: selfcontact.wgsl searches it by halves
  });
  const near = new Uint32Array(n + 1 + lists.reduce((sum, list) => sum + list.length, 0));
  let at = n + 1;
  lists.forEach((list, v) => {
    near[v] = at;
    near.set(list, at);
    at += list.length;
  });
  near[n] = at;
  return { triangles: new Uint32Array(triangles), near };
}

export function bendFactors(pack) {
  const words = new Uint32Array(pack.terms),
    reals = new Float32Array(pack.terms),
    p = pack.positions;
  for (let t = 0; t < words.length / 20; t++) {
    if (words[20 * t + 4] !== 1) continue;
    const at = (k) => {
      const v = words[20 * t + k];
      return [p[4 * v], p[4 * v + 1], p[4 * v + 2]];
    };
    const [x0, x1, x2, x3] = [0, 1, 2, 3].map(at);
    const d = (x, y) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
    const le = d(x1, x0);
    const height = (x) => {
      const e = [x1[0] - x0[0], x1[1] - x0[1], x1[2] - x0[2]],
        u = [x[0] - x0[0], x[1] - x0[1], x[2] - x0[2]];
      return (
        Math.hypot(
          e[1] * u[2] - e[2] * u[1],
          e[2] * u[0] - e[0] * u[2],
          e[0] * u[1] - e[1] * u[0],
        ) / le
      );
    };
    const h2 = height(x2),
      h3 = height(x3);
    if (!(le > 0 && h2 > 0 && h3 > 0)) continue;
    reals[20 * t + 10] = Math.min(h2, h3) ** 2;
    // a normal turns by (move ⟂ its triangle)·(lever)/(twice its area): wing vertex lever |e|,
    // edge vertex lever = length of the opposite side
    const c = [
      (d(x2, x1) / (le * h2) + d(x3, x1) / (le * h3)) ** 2,
      (d(x2, x0) / (le * h2) + d(x3, x0) / (le * h3)) ** 2,
      1 / (h2 * h2),
      1 / (h3 * h3),
    ];
    for (let k = 0; k < 4; k++) reals[20 * t + 12 + k] = 1 / c[k];
  }
}

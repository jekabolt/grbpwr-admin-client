import type { ClothSolver } from './vendor/cloth-gpu/src/solver.js';

type Panel = { id: string; vertexStart: number; vertexCount: number };
type Fold = { panels: readonly string[]; angle: number; preFold?: boolean };
type Solver = Pick<ClothSolver, 'body' | 'settings' | 'quietRun' | 'wake' | 'state'>;

// Only the two free ends on each ply of a folded pair. Never apply the
// smaller energy allowance to a seam, a regular ear or an interior vertex.
export function freeFoldTips(
  indices: ArrayLike<number>,
  vertices: readonly { flat: readonly number[] }[],
  seams: readonly (readonly [number, number])[],
  panels: readonly Panel[],
  folds: readonly Fold[],
) {
  const count = new Uint32Array(vertices.length);
  for (let i = 0; i < indices.length; i++) count[indices[i]!]!++;
  for (const [a, b] of seams) count[a] = count[b] = 0;
  const length = (a: number, b: number) => {
    const x = vertices[a]!.flat,
      y = vertices[b]!.flat;
    return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!);
  };
  const ids: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = indices[i + k]!;
      if (count[v] !== 1) continue;
      const a = indices[i + ((k + 1) % 3)]!,
        b = indices[i + ((k + 2) % 3)]!;
      const short = Math.min(length(v, a), length(v, b));
      if (short > 0 && short < 0.1 * length(a, b)) ids.push(v);
    }
  }
  if (ids.length !== 4) return [];
  const paired = folds.some(
    ({ preFold, angle, panels: pair }) =>
      preFold &&
      angle === 180 &&
      pair.length === 2 &&
      pair[0] !== pair[1] &&
      pair.every((id) => {
        const panel = panels.find((p) => p.id === id);
        return (
          panel &&
          ids.filter((v) => v >= panel.vertexStart && v < panel.vertexStart + panel.vertexCount)
            .length === 2
        );
      }),
  );
  return paired ? ids : [];
}

// The last float of the existing 96-byte Body uniform is reserved and
// zeroed by configure(). Leave the original descent test everywhere else.
const descent = 'if lane==0u && energies[0]<=initial_energy+1e-9 && energies[0]<1e25 {';
const endDrift = 84; // first four frames static, then 80 carrying cloth velocity

export function fastSettling(source: string, ids: number[], queue: GPUQueue) {
  if (
    ids.length !== 4 ||
    !source.includes('edge_contact:f32, pad1:f32') ||
    source.includes('body.pad1') ||
    source.split(descent).length !== 2
  )
    return;
  const select = ids.map((v) => 'v==' + v + 'u').join(' || ');
  const shader = source.replace(
    descent,
    'var slack=1e-9; if body.pad1>0.0 && (' +
      select +
      ') {slack=min(slack,targets[v].w*body.pad1);} ' +
      'if lane==0u && energies[0]<=initial_energy+slack && energies[0]<1e25 {',
  );
  let start = 0,
    factor = 0,
    flowing = false;
  function bind(solver: Solver) {
    if (factor) queue.writeBuffer(solver.body, 92, new Float32Array([factor]));
  }
  function quiet(solver: Solver) {
    return (
      solver.state === 'resting' &&
      solver.quietRun >= Number(solver.settings.quietSteps) / (60 * Number(solver.settings.dt))
    );
  }
  return {
    shader,
    bind,
    get flowing() {
      return flowing;
    },
    resetTips(commands: GPUCommandEncoder, velocity: GPUBuffer) {
      for (const v of ids) commands.clearBuffer(velocity, 16 * v, 16);
    },
    // Called at the normal four-frame rest checks. Suppress acceptance
    // inside the moving interval and restart the entire quiet window at exit.
    advance(solver: Solver, frame: number, rest: string, limit: number) {
      if (!start) {
        const { dt, quiet, iterations, edgeContact } = solver.settings;
        if (
          rest === 'resting' ||
          edgeContact ||
          solver.body.size !== 96 ||
          iterations !== 16 ||
          dt !== 1 / 120 ||
          quiet !== 0.0005 ||
          frame + endDrift + 2 * Number(solver.settings.quietSteps) >= limit
        )
          return false;
        // Bound added energy across all sweeps by the inertial energy
        // of a single quiet substep, using each tip's own mass / dt².
        const move = quiet * 60 * dt;
        factor = (0.5 * move * move) / iterations;
        start = frame;
        bind(solver);
        console.info('[gpufit] tip study on ' + factor + ' frame ' + frame);
        solver.wake();
        return true;
      }
      if (!factor || frame > start + endDrift) return false;
      flowing = frame < start + endDrift;
      if (!flowing || rest === 'resting') solver.wake();
      return true;
    },
    finish(solver: Solver, frame: number) {
      if (!factor) return;
      if (flowing || !quiet(solver)) throw Error('Missing rest before switching to drape mass');
      factor = 0;
      queue.writeBuffer(solver.body, 92, new Float32Array([0]));
      console.info('[gpufit] tip study off frame ' + frame);
    },
    verify(solver: Solver) {
      if (start && (factor || !quiet(solver)))
        throw Error('Fast settling did not reach a fresh rest under drape mass');
    },
  };
}

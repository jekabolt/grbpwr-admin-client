import type { ClothSolver } from './vendor/cloth-gpu/src/solver.js';

// State immediately after the final moving stitch, before the free drape.
// Never restore a quiet decision. Retain the time already spent in the run.
export type StitchState = {
  key: string;
  frame: number;
  firstContact: number;
  awake: number;
  data: ArrayBuffer;
};

// The next begin() overwrites start.xyz, targets and balls. With selfGrid=1
// find_pairs rebuilds the candidates, but needs the previous triangle sides.
// Keep all self-contact records including their corner lists. No material,
// mannequin field, constraint, position pin or mass is inferred from a pose.
function transfers(solver: ClothSolver) {
  const offset = solver.selfBase * 80;
  return [
    { buffer: solver.positionBuffer, offset: 0 },
    { buffer: solver.velocity, offset: 0 },
    { buffer: solver.history, offset: 0 },
    { buffer: solver.terms, offset },
  ].map(({ buffer, offset }) => ({ buffer, offset, size: buffer.size - offset }));
}

export async function stitchKey(scene: string, dense: boolean, device: GPUDevice) {
  const features = [...device.features].sort();
  const data = new TextEncoder().encode(JSON.stringify([dense, features, scene]));
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('');
}

export function acceptsStitches(
  state: StitchState | undefined,
  key: string,
  solver: ClothSolver,
  travel: number,
  every: number,
  limit: number,
  steps: number,
): state is StitchState {
  return (
    !!state &&
    state.key === key &&
    Number.isInteger(state.frame) &&
    state.frame % every === 0 &&
    state.frame < limit &&
    Number.isInteger(state.firstContact) &&
    state.firstContact >= travel &&
    state.firstContact <= state.frame &&
    Number.isInteger(state.awake) &&
    state.awake >= steps &&
    state.awake <= state.frame * steps &&
    state.data.byteLength === transfers(solver).reduce((sum, t) => sum + t.size, 0)
  );
}

export async function captureStitches(
  device: GPUDevice,
  solver: ClothSolver,
  key: string,
  frame: number,
  firstContact: number,
): Promise<StitchState | undefined> {
  if (
    solver.state !== 'settling' ||
    solver.quietRun !== 0 ||
    !solver.selfActive ||
    solver.settings.selfGrid !== 1 ||
    solver.settings.selfSewing
  )
    return;
  const parts = transfers(solver);
  const size = parts.reduce((sum, t) => sum + t.size, 0);
  if (size > 8 * 1024 * 1024) return;
  const copy = device.createBuffer({
    size,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  try {
    const commands = device.createCommandEncoder();
    let at = 0;
    for (const t of parts) {
      commands.copyBufferToBuffer(t.buffer, t.offset, copy, at, t.size);
      at += t.size;
    }
    device.queue.submit([commands.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const data = copy.getMappedRange().slice(0);
    return { key, frame, firstContact, awake: solver.awake, data };
  } finally {
    copy.destroy();
  }
}

export function restoreStitches(
  device: GPUDevice,
  solver: ClothSolver,
  state: StitchState,
  steps: number,
) {
  let at = 0;
  for (const t of transfers(solver)) {
    device.queue.writeBuffer(t.buffer, t.offset, state.data, at, t.size);
    at += t.size;
  }
  solver.steps = state.frame * steps;
  solver.awake = state.awake;
}

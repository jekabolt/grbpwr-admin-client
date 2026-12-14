import { Vector3 } from 'three';
import { openSeams } from './open-seams';

type End = { vertices: readonly number[]; weights: readonly number[] };
type Closure = { a: End; b: End };
export type SewingTack = { a: End; b: End; afterOperation?: number };

const attachmentKey = (entries: [number, number][]) =>
  entries
    .sort(([a], [b]) => a - b)
    .map(([v, w]) => v + ':' + Math.fround(w))
    .join(',');
const weighted = (end: End, sign: number): [number, number][] =>
  end.vertices.flatMap((v, i) => (end.weights[i] ? [[v, sign * end.weights[i]!]] : []));
const tackKey = ({ a, b }: SewingTack) => attachmentKey([...weighted(a, 1), ...weighted(b, -1)]);

// Mirror garment-shirt/src/input.rs barycentric and compile_closure.
// In particular an endpoint on a cut can lose a round-off weight when
// the core packs it. Compare the actual remaining material coordinates.
function compiledTackKey({ a, b }: SewingTack) {
  const values = new Map<number, number>();
  for (const [end, sign] of [
    [a, 1],
    [b, -1],
  ] as const) {
    const weights = end.weights.map((w) => Math.min(1, Math.max(0, w)));
    const sum = weights.reduce((s, w) => s + w, 0);
    end.vertices.forEach((v, j) =>
      values.set(v, (values.get(v) ?? 0) + sign * (weights[j]! / sum)),
    );
  }
  const terms = [...values].filter(([, w]) => Math.abs(w) > 1e-12).sort(([i], [j]) => i - j);
  if (!terms.length) throw Error('A layer stitch needs two distinct material points.');
  terms[0]![1] -= terms.reduce((sum, [, w]) => sum + w, 0);
  return attachmentKey(terms);
}

// Preserve packed vertex order and match material points by all their
// signed weights. A neighbouring button can share the same triangles.
export function layerTackStages(
  pack: { terms: ArrayBuffer; termCount: number },
  seams: readonly { operation?: number; pairs: readonly (readonly [number, number])[] }[],
  tacks: readonly SewingTack[],
) {
  const requested = tacks.filter((t) => t.afterOperation !== undefined);
  if (!requested.length) return [];
  const matches = new Map(requested.map((t) => [compiledTackKey(t), [] as number[]]));
  const words = new Uint32Array(pack.terms);
  const values = new Float32Array(pack.terms);
  for (let t = 0; t < pack.termCount; t++) {
    const o = 20 * t;
    const count = words[o + 5]!;
    if (words[o + 4] === 15) {
      if (count < 5 || count > 6 || values[o + 15] !== 0) continue;
    } else if (words[o + 4] !== 2 || count < 2 || count > 4 || values[o + 19] !== 0) continue;
    if (values[o + 16] || values[o + 17] || values[o + 18]) continue;
    const key = attachmentKey(
      Array.from({ length: count }, (_, i) => [
        words[o + (i < 4 ? i : i + 2)]!,
        values[o + (i < 4 ? 8 + i : 9 + i)]!,
      ]),
    );
    matches.get(key)?.push(t);
  }
  const stages = new Map<number, { tack: SewingTack; term: number; stiffness: number }[]>();
  for (const tack of requested) {
    const operation = tack.afterOperation!;
    const slots = matches.get(compiledTackKey(tack))!;
    if (slots.length !== 1)
      throw Error('Expected one matching layer stitch after operation ' + operation);
    const term = slots.pop()!;
    const stage = stages.get(operation) ?? [];
    stage.push({ tack, term, stiffness: values[20 * term + 12]! });
    stages.set(operation, stage);
  }
  return [...stages]
    .sort(([a], [b]) => a - b)
    .map(([operation, stitches]) => {
      const support = seams.filter((s) => s.operation === operation && s.pairs.length);
      if (!support.length) throw Error('Missing supporting seam for operation ' + operation);
      return { operation, stitches, support };
    });
}

// An excluded panel has no contact until its first stitches. Keep its
// laid pose in the frame of the opposite stitch points as they travel.
// Only a set spanning an area defines a frame without guessing a twist.
function stagedPlacement(
  start: number,
  original: Float32Array,
  positions: Float32Array,
  ends: readonly End[],
) {
  if (ends.length < 3) return;
  for (let i = 3; i < original.length; i += 4) if (original[i]! > 0.5) return;
  const samples = (point: (id: number) => Vector3) =>
    ends.map((e) =>
      e.vertices.reduce((v, id, i) => v.addScaledVector(point(id), e.weights[i]!), new Vector3()),
    );
  const center = (points: Vector3[]) =>
    points.reduce((v, p) => v.add(p), new Vector3()).divideScalar(points.length);
  const rest = samples((id) => new Vector3().fromArray(positions, 4 * id));
  const pivot = center(rest);
  const offsets = rest.map((p) => p.clone().sub(pivot));
  const longest = (vs: Vector3[]) =>
    vs.reduce((a, b) => (a.lengthSq() >= b.lengthSq() ? a : b)).clone();
  const axis = longest(offsets);
  const span = axis.length();
  if (!span) return;
  axis.normalize();
  const across = longest(offsets.map((p) => p.clone().projectOnPlane(axis)));
  // The input positions are Float32. A width below a unit in the last
  // place of the span cannot establish a second material direction.
  if (across.length() <= span * 2 ** -23) return;
  across.normalize();
  // Use all stations, including those between corners. Orthogonalise
  // the two material coordinates before fitting the current frame.
  const x = offsets.map((p) => p.dot(axis)),
    y = offsets.map((p) => p.dot(across));
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0);
  const xx = dot(x, x),
    yy = dot(y, y),
    xy = dot(x, y);
  const u = x.map((v, i) => v - (y[i]! * xy) / yy);
  const v = y.map((w, i) => w - (x[i]! * xy) / xx);
  const normal = axis.clone().cross(across).normalize();
  const relative = (r: Vector3) => [r.dot(axis), r.dot(across), r.dot(normal)] as const;
  const local = Array.from({ length: original.length / 4 }, (_, i) =>
    relative(new Vector3().fromArray(original, 4 * i).sub(pivot)),
  );
  const released = original.slice();
  return {
    released,
    update(world: Float64Array, origin: ArrayLike<number>, fixed: Float32Array) {
      const now = samples((id) => new Vector3().fromArray(world, 3 * id));
      const at = center(now);
      const vector = (w: number[]) =>
        now
          .reduce((s, p, i) => s.addScaledVector(p.clone().sub(at), w[i]!), new Vector3())
          .normalize();
      const a = vector(u),
        c = a.clone().cross(vector(v));
      if (c.length() <= 2 ** -23) return false;
      c.normalize();
      const b = c.clone().cross(a);
      at.sub(new Vector3().fromArray(origin));
      for (const [i, [rx, ry, rz]] of local.entries()) {
        const p = at.clone().addScaledVector(a, rx).addScaledVector(b, ry).addScaledVector(c, rz);
        p.toArray(fixed, 4 * i);
        for (let j = 0; j < 3; j++) {
          released[4 * i + j] = fixed[4 * i + j]!;
          world[3 * (start + i) + j] = fixed[4 * i + j]! + origin[j]!;
        }
      }
      return true;
    },
  };
}

type PanelRange = { id: string; vertexStart: number; vertexCount: number };
export type SewingHolds = {
  stagePanelsUntilFirstSeam?: readonly string[];
  holdPanelsUntilFirstSeam?: readonly string[];
};

// A hold in the project ends when the first link comes into play.
// Edge seams and ordinary fastenings are already live at the start.
// Match the native distinction between staged (inert) and held (pinned).
export function waitingPanels(
  pack: { positions: Float32Array<ArrayBuffer>; terms: ArrayBuffer },
  panels: readonly PanelRange[],
  seams: readonly (readonly [number, number])[],
  tacks: readonly SewingTack[],
  options?: SewingHolds,
  materialTerms = pack.terms.byteLength / 80,
) {
  const inert = new Set(options?.stagePanelsUntilFirstSeam);
  const requested = new Set([...(options?.holdPanelsUntilFirstSeam ?? []), ...inert]);
  if (!requested.size) return;
  const { positions } = pack;
  const owner = new Map<number, string>();
  for (const { id, vertexStart, vertexCount } of panels) {
    if (!requested.delete(id)) continue;
    for (let i = vertexStart; i < vertexStart + vertexCount; i++) owner.set(i, id);
  }
  if (requested.size) throw Error('Missing panel for temporary hold: ' + [...requested].join(', '));
  const first = new Map<string, number>();
  const link = (v: number, step = -Infinity) => {
    const id = owner.get(v);
    if (id !== undefined) first.set(id, Math.min(first.get(id) ?? Infinity, step));
  };
  for (const [a, b] of seams) {
    link(a);
    link(b);
  }
  for (const t of tacks) {
    link(t.a.vertices[0]!, t.afterOperation);
    link(t.b.vertices[0]!, t.afterOperation);
  }
  const blocks: {
    id: string;
    operation: number;
    offset: number;
    placement?: ReturnType<typeof stagedPlacement>;
    original: Float32Array<ArrayBuffer>;
    fixed: Float32Array<ArrayBuffer>;
  }[] = [];
  for (const { id, vertexStart, vertexCount } of panels) {
    const operation = first.get(id);
    if (operation === undefined || !Number.isFinite(operation)) continue;
    const original = positions.subarray(4 * vertexStart, 4 * (vertexStart + vertexCount));
    const fixed = original.slice();
    // 0 is free and 1 is pinned. An inert pin (2) also excludes
    // this panel as a contact surface for still moving vertices.
    for (let i = 3; i < fixed.length; i += 4) fixed[i] = inert.has(id) ? 2 : 1;
    const ends: End[] = [];
    if (inert.has(id))
      for (const { a, b, afterOperation } of tacks) {
        if (afterOperation !== operation) continue;
        const opposite =
          owner.get(a.vertices[0]!) === id ? b : owner.get(b.vertices[0]!) === id ? a : undefined;
        if (!opposite) continue;
        const other = owner.get(opposite.vertices[0]!);
        if (other !== undefined && (first.get(other) ?? Infinity) >= operation) continue;
        ends.push(opposite);
      }
    const placement = stagedPlacement(vertexStart, original, positions, ends);
    blocks.push({
      operation,
      id,
      original,
      fixed,
      offset: original.byteOffset - positions.byteOffset,
      placement,
    });
  }
  if (!blocks.length) return;
  const exclude = blocks.some((block) => inert.has(block.id));
  const barriers: { operation: number; field: Float32Array<ArrayBuffer>; stiffness: number }[] = [];
  if (exclude) {
    // Preserve the graph colouring and incidence of registered pairs.
    // Restore only the pressure field when BOTH plies are present.
    const words = new Uint32Array(pack.terms);
    const data = new Float32Array(pack.terms);
    for (let o = 0; o < materialTerms * 20; o += 20) {
      if (words[o + 4] !== 14 || !words[o + 5]) continue;
      let operation = -Infinity;
      for (let j = 0; j < 4; j++) {
        const id = owner.get(words[o + j]!);
        if (id !== undefined && inert.has(id))
          operation = Math.max(operation, first.get(id) ?? -Infinity);
      }
      if (!Number.isFinite(operation)) continue;
      const field = data.subarray(o + 9, o + 10);
      barriers.push({ operation, field, stiffness: field[0]! });
      field[0] = 0;
    }
  }
  return {
    blocks,
    exclude,
    follow(
      world: Float64Array,
      origin: ArrayLike<number>,
      write: (offset: number, row: Float32Array<ArrayBuffer>) => void,
    ) {
      for (const { placement, fixed, offset } of blocks) {
        if (placement?.update(world, origin, fixed)) write(offset, fixed);
      }
    },
    resume(
      step: number,
      queue: GPUQueue,
      solver: {
        positionBuffer: GPUBuffer;
        terms: GPUBuffer;
        configure(): void;
      },
    ) {
      const released = blocks.filter((b) => b.operation === step);
      if (!released.length) return released;
      for (const block of released) {
        queue.writeBuffer(
          solver.positionBuffer,
          block.offset,
          block.placement?.released ?? block.original,
        );
        block.placement = undefined;
      }
      this.release(step, (field) => queue.writeBuffer(solver.terms, field.byteOffset, field));
      // Pinned vertices had no query candidates, even when their faces
      // remained active. Rebuild on the very first free step in both modes.
      solver.configure();
      return released;
    },
    release(step: number, write: (field: Float32Array<ArrayBuffer>) => void) {
      for (const { operation, field, stiffness } of barriers) {
        if (operation !== step) continue;
        field[0] = stiffness;
        write(field);
      }
    },
  };
}

// The solver already coloured these terms. While they wait, leave
// their incidence intact and set only the spring stiffness to zero.
// At activation, begin at the two *current* points on the cloth.
export function stagedStitches(
  pack: { terms: ArrayBuffer; termCount: number; n: number },
  seams: Parameters<typeof layerTackStages>[1],
  tacks: Parameters<typeof layerTackStages>[2],
) {
  const groups = layerTackStages(pack, seams, tacks);
  if (!groups.length) return;
  const terms = new Float32Array(pack.terms);
  for (const { stitches } of groups) for (const { term } of stitches) terms[20 * term + 12] = 0;
  let next = 0;
  let active: { path: ReturnType<typeof sewingPath>; frame: number } | undefined;

  return {
    get pending() {
      return groups[next]?.operation;
    },
    get moving() {
      return !!active;
    },
    begin(
      world: Float64Array,
      local: () => Float32Array,
      gap: number,
      share: number,
      travel: number,
    ) {
      const group = groups[next];
      if (!group || active) return;
      const measured = openSeams(world, group.support, gap, share);
      if (measured.rankMm === undefined || measured.rankMm >= gap * 1000) return;
      if (!(travel > 0)) throw Error('Missing motion per frame for layer stitches.');
      const positions = local();
      const path = sewingPath(
        { ...pack, positions },
        travel,
        [],
        true,
        group.stitches.map((s) => s.tack),
      );
      active = { path, frame: 0 };
      return {
        operation: group.operation,
        count: group.stitches.length,
        frames: path?.frames ?? 1,
      };
    },
    advance(write: (offset: number, row: Float32Array<ArrayBuffer>) => void) {
      if (!active) return false;
      const { path } = active;
      const step = path?.at(++active.frame);
      const done = !step || step.closed === 1;
      for (const { term, stiffness } of groups[next]!.stitches) {
        const start = 20 * term;
        terms[start + 12] = stiffness;
        if (path && step) {
          const at = start + 16 - path.offset / Float32Array.BYTES_PER_ELEMENT;
          terms.set(step.buffer.subarray(at, at + 3), start + 16);
        }
        // Do not overwrite any seam, button or support between stitches.
        write(
          (start + 12) * Float32Array.BYTES_PER_ELEMENT,
          terms.subarray(start + 12, start + 19),
        );
      }
      if (done) {
        active = undefined;
        next++;
      }
      return done;
    },
  };
}

type LayerPair = { outerVertex: number; lowerTriangle: readonly number[]; side?: number };

// Keep the signed separation of the two cloth surfaces at an
// attachment inside a triangle, even when the mesh is coarse.
// Never add an uncoloured neighbour to the solver's material term.
function faceClearance(
  terms: ArrayBuffer,
  closures: readonly Closure[],
  pairs: readonly LayerPair[],
  gap: number,
  indices: Uint32Array,
) {
  const words = new Uint32Array(terms),
    data = new Float32Array(terms);
  const slots = new Map<string, number>();
  for (let o = 0; o < words.length; o += 20) {
    if (words[o + 4] !== 15 || (words[o + 5] !== 5 && words[o + 5] !== 6)) continue;
    const id = attachmentKey(
      Array.from({ length: words[o + 5]! }, (_, i) => [
        words[o + (i < 4 ? i : i + 2)]!,
        data[o + (i < 4 ? 8 + i : 9 + i)]!,
      ]),
    );
    slots.set(id, slots.has(id) ? -1 : o);
  }
  if (!slots.size) return 0;
  let count = 0;
  for (const { a, b } of closures) {
    const o = slots.get(tackKey({ a, b }));
    if (o === undefined || o < 0 || data[o + 15] !== 0) continue;
    const onto = (from: End, to: End, sign: number) => {
      if (weighted(to, 1).length !== 3) return false;
      const sides = new Set(
        pairs
          .filter(
            (p) =>
              p.side &&
              from.vertices.includes(p.outerVertex) &&
              p.lowerTriangle.some((v) => to.vertices.includes(v)),
          )
          .map((p) => p.side),
      );
      if (sides.size !== 1) return false;
      for (let i = 0; i < indices.length; i += 3) {
        const tri = indices.subarray(i, i + 3);
        if (!tri.every((v) => to.vertices.includes(v))) continue;
        data[o + 15] = sign * [...sides][0]! * gap;
        data.set(tri, o + 16);
        return true;
      }
      return false;
    };
    if (onto(a, b, 1) || onto(b, a, -1)) count++;
  }
  return count;
}

// Only a fastening at two mesh vertices with mutual layer contact
// has a guaranteed normal support. A projected stitch on the edges
// of two triangles can move inside them and still needs its full tie.
export function closureClearance(
  terms: ArrayBuffer,
  closures: readonly Closure[],
  pairs: readonly LayerPair[],
  gap: number,
  indices?: Uint32Array,
) {
  const faces = indices ? faceClearance(terms, closures, pairs, gap, indices) : 0;
  const support = (v: number, w: number) =>
    pairs.some((p) => p.outerVertex === v && p.lowerTriangle.includes(w));
  const edgeKey = (v: number, w: number) => Math.min(v, w) + ':' + Math.max(v, w);
  const joins = new Set<string>();
  for (const { a, b } of closures) {
    const v = a.vertices[a.weights.indexOf(1)],
      w = b.vertices[b.weights.indexOf(1)];
    if (v !== undefined && w !== undefined && support(v, w) && support(w, v))
      joins.add(edgeKey(v, w));
  }
  if (!joins.size) return faces;
  const words = new Uint32Array(terms),
    data = new Float32Array(terms);
  const slots = new Map<string, number>();
  for (let o = 0; o < words.length; o += 20) {
    if (words[o + 4] !== 2 || words[o + 5] !== 2 || data[o + 19] !== 0) continue;
    const sign = data[o + 8]!;
    if (Math.abs(sign) !== 1 || data[o + 9] !== -sign) continue;
    const v = words[o]!,
      w = words[o + 1]!;
    const key = edgeKey(v, w);
    // A coincident seam or tack must remain closed. The packed term
    // has no attachment id, so leave a multiply used pair untouched.
    if (joins.has(key)) slots.set(key, slots.has(key) ? -1 : o);
  }
  let count = faces;
  for (const o of slots.values()) {
    if (o < 0) continue;
    data[o + 13] = gap;
    count++;
  }
  return count;
}

// The cloth starts laid, but opposite seam edges can still be far apart.
// Close all original seam offsets together so a distant attachment cannot
// jerk one face through its folded neighbour. Kind 2 uses sum(w*x)-target.
// Positions and offsets are both in the GPU pack's local frame.
export function sewingPath(
  pack: { termCount: number; terms: ArrayBuffer; positions: Float32Array; n: number },
  motionPerFrame: number,
  seams?: readonly (readonly [number, number])[],
  relativeMotion = false,
  tacks: readonly SewingTack[] = [],
  schedule?: (far: number, speed: number) => { frames: number; at: (frame: number) => number },
) {
  const stitched = new Set(
    tacks.map((t) => (t.afterOperation === undefined ? tackKey(t) : compiledTackKey(t))),
  );
  const edge = (a: number, b: number) => Math.min(a, b) * pack.n + Math.max(a, b);
  const joining = seams && new Set(seams.map(([a, b]) => edge(a, b)));
  const words = new Uint32Array(pack.terms),
    data = new Float32Array(pack.terms);
  const goals: { o: number; delta: number[] }[] = [];
  let far = 0;
  for (let t = 0; t < pack.termCount; t++) {
    const o = 20 * t,
      count = words[o + 5]!;
    const exact = words[o + 4] === 15;
    if (
      exact
        ? !stitched.size || count < 5 || count > 6 || data[o + 15] !== 0
        : words[o + 4] !== 2 || count < 2 || count > 4 || data[o + 19] !== 0
    )
      continue;
    if (data[o + 16] || data[o + 17] || data[o + 18]) continue;
    const ids = exact
      ? Uint32Array.of(...words.subarray(o, o + 4), ...words.subarray(o + 6, o + count + 2))
      : words.subarray(o, o + count);
    const weight = (j: number) => data[o + (j < 4 ? 8 + j : 9 + j)]!;
    if (ids.some((v) => v >= pack.n)) continue;
    // Only named stitches travel. A button can use the same triangle
    // but different barycentric coordinates.
    if (exact || (joining && (count !== 2 || !joining.has(edge(ids[0]!, ids[1]!))))) {
      if (!stitched.size || !stitched.has(attachmentKey(Array.from(ids, (v, j) => [v, weight(j)]))))
        continue;
    }
    const delta = [0, 1, 2].map((axis) => {
      let sum = 0;
      for (let j = 1; j < count; j++)
        sum +=
          weight(j) * (pack.positions[4 * ids[j]! + axis]! - pack.positions[4 * ids[0]! + axis]!);
      return sum;
    });
    // The target is a difference. Both unpinned endpoints may
    // approach by one movement radius per step.
    const free = relativeMotion
      ? ids.reduce(
          (sum, v, j) => (pack.positions[4 * v + 3]! > 0.5 ? sum : sum + Math.abs(weight(j))),
          0,
        )
      : 1;
    far = Math.max(far, Math.hypot(...delta) / Math.max(1, free));
    goals.push({ o: o + 16, delta });
  }
  if (!goals.length || !far || !(motionPerFrame > 0)) return;
  const start = goals[0]!.o,
    end = goals.at(-1)!.o + 3;
  const buffer = data.slice(start, end);
  // Smoothstep has zero end velocities and peak slope 3/2.
  const frames = Math.ceil(((3 / 2) * far) / motionPerFrame);
  const paced = schedule?.(far, motionPerFrame);
  return {
    frames: paced?.frames ?? frames,
    offset: start * 4,
    at(frame: number) {
      const t = Math.max(0, Math.min(1, frame / frames)),
        closed = t * t * (3 - 2 * t);
      const progress = paced?.at(frame) ?? closed;
      for (const { o, delta } of goals)
        for (let k = 0; k < 3; k++)
          buffer[o - start + k] = progress === 1 ? 0 : delta[k]! * (1 - progress);
      return { buffer, closed: progress };
    },
  };
}

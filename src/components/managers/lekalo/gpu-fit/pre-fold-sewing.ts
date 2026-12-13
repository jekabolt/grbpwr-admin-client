type End = { vertices: readonly number[]; weights: readonly number[] };
type Closure = { a: End; b: End };
export type SewingTack = { a: End; b: End };

const attachmentKey = (entries: [number, number][]) =>
  entries
    .sort(([a], [b]) => a - b)
    .map(([v, w]) => v + ':' + Math.fround(w))
    .join(',');
const weighted = (end: End, sign: number): [number, number][] =>
  end.vertices.flatMap((v, i) => (end.weights[i] ? [[v, sign * end.weights[i]!]] : []));
const tackKey = ({ a, b }: SewingTack) => attachmentKey([...weighted(a, 1), ...weighted(b, -1)]);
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
) {
  const stitched = new Set(tacks.map(tackKey));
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
  return {
    frames,
    offset: start * 4,
    at(frame: number) {
      const t = Math.max(0, Math.min(1, frame / frames)),
        closed = t * t * (3 - 2 * t);
      for (const { o, delta } of goals)
        for (let k = 0; k < 3; k++)
          buffer[o - start + k] = closed === 1 ? 0 : delta[k]! * (1 - closed);
      return { buffer, closed };
    },
  };
}

// A vertex selection for additional VBD passes. Partition only inside
// colours: no two writers in the dispatch can share a material term.
// A contact snapshot still covers every vertex, including inactive ones.
// Update the inverse permutation the shader uses for same-colour reads.
export function sweepRegion({ n, order, colorRanges }, mask) {
  if (!(mask instanceof Uint8Array) || mask.length !== n || !(order instanceof Uint32Array)) {
    throw Error('Expected one sweep mask entry per vertex');
  }
  const snapshot = order.length === 2 * n;
  const first = colorRanges[0];
  if (snapshot ? first?.offset !== n || first?.count !== Math.ceil(n / 32) : order.length !== n) {
    throw Error('Unexpected VBD order or snapshot range');
  }
  const ids = order.slice(),
    seen = new Uint8Array(n),
    counts = [];
  let covered = 0,
    total = 0;
  if (snapshot) counts.push(first.count);
  for (const { offset, count } of colorRanges.slice(snapshot ? 1 : 0)) {
    if (offset !== covered || !Number.isInteger(count) || count < 0 || count > n - offset) {
      throw Error('Incomplete VBD colour partition');
    }
    const stop = offset + count;
    let active = offset;
    for (let i = offset; i < stop; i++) {
      const v = order[i];
      if (v >= n || seen[v] || (snapshot && order[n + v] !== i))
        throw Error('Invalid VBD permutation');
      seen[v] = 1;
      if (mask[v]) ids[active++] = v;
    }
    counts.push(active - offset);
    total += active - offset;
    for (let i = offset; i < stop; i++) if (!mask[order[i]]) ids[active++] = order[i];
    if (snapshot) for (let i = offset; i < stop; i++) ids[n + ids[i]] = i;
    covered = stop;
  }
  if (covered !== n || !total) throw Error('Empty region or incomplete VBD order');
  return { order: ids, counts, total };
}

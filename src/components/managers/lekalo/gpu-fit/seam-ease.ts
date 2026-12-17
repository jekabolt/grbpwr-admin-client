type Pair = [number, number];
type Seam = { pairs: Pair[]; chainMetrics?: unknown };
type Panel = Readonly<{ id: string; vertexStart: number; vertexCount: number }>;

/** Vertices of the other side further apart than this many of the seam's mean steps make a knot, not a corner. */
const KNOT_STEPS = 3;

/**
 * A seam that sews one vertex to several far-apart vertices of the other side gathers the fabric between them
 * into one point: an intake (a pleat) with nothing to fold it. Unless the folded form is there (a fold line on
 * the gathered panel), the seam's pairs are spread along its length as ease: each vertex of the longer side is
 * sewn at the same share of the shorter side's length. Returns how many seams were eased.
 */
export function easeKnottedSeams(
  seams: Seam[],
  flat: (vertex: number) => readonly [number, number],
  panels: readonly Panel[],
  foldedPanels: ReadonlySet<string>,
): number {
  const panelOf = (vertex: number) =>
    panels.find(
      ({ vertexStart, vertexCount }) => vertex >= vertexStart && vertex < vertexStart + vertexCount,
    )?.id;
  const gap = (a: number, b: number) => {
    const [x, y] = flat(a),
      [u, v] = flat(b);
    return Math.hypot(u - x, v - y);
  };
  const arc = (seam: Seam, side: 0 | 1) => {
    const length = [0];
    for (let i = 1; i < seam.pairs.length; i++)
      length.push(length[i - 1]! + gap(seam.pairs[i - 1]![side], seam.pairs[i]![side]));
    return length;
  };
  let eased = 0;
  for (const seam of seams) {
    // Authored station weights belong to these exact pairs. Redistributing
    // them by the straight-line gap can even bridge an unsewn interval.
    if (seam.pairs.length < 3 || seam.chainMetrics != null) continue;
    // A continuous seam can cross panel junctions. The two charts have
    // unrelated origins, so neither the arc nor the gap spans the junction.
    const [first, second] = seam.pairs[0]!;
    const left = panelOf(first),
      right = panelOf(second);
    if (!left || !right || seam.pairs.some(([a, b]) => panelOf(a) !== left || panelOf(b) !== right))
      continue;
    for (const side of [0, 1] as const) {
      const other = (1 - side) as 0 | 1;
      const along = arc(seam, other);
      const step = along.at(-1)! / (seam.pairs.length - 1);
      const across = new Map<number, number[]>();
      for (const pair of seam.pairs)
        across.set(pair[side], [...(across.get(pair[side]) ?? []), pair[other]]);
      const knot = [...across.values()].some((ends) =>
        ends.some((a) => ends.some((b) => gap(a, b) > KNOT_STEPS * step)),
      );
      const gathered = panelOf(seam.pairs[0]![other]);
      if (!knot || (gathered && foldedPanels.has(gathered))) continue;
      const own = arc(seam, side);
      const stations = seam.pairs.map((pair) => pair[side]);
      seam.pairs = seam.pairs.map((pair, i): Pair => {
        const at = (along[i]! / along.at(-1)!) * own.at(-1)!;
        let k = 0;
        for (let j = 1; j < own.length; j++)
          if (Math.abs(own[j]! - at) < Math.abs(own[k]! - at)) k = j;
        const eased: Pair = [0, 0];
        eased[side] = stations[k]!;
        eased[other] = pair[other];
        return eased;
      });
      eased++;
      break;
    }
  }
  return eased;
}

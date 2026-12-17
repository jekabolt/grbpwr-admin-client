type SeamRecord = {
  id?: string;
  operation?: number;
  pairs: readonly (readonly [number, number])[];
};

// Report gaps using the very same contact threshold and rank as the
// GPU seam watcher. Keep the scene's operation and station numbers so a
// reported mismatch can be checked against the source in the editor.
export function openSeams(
  world: Float64Array,
  seams: readonly SeamRecord[],
  gap: number,
  share: number,
) {
  const distances: number[] = [];
  const rows = seams.flatMap(({ id, operation, pairs }, index) => {
    let outside = 0,
      maximum = 0,
      station = 0;
    for (const [i, [a, b]] of pairs.entries()) {
      const d = Math.hypot(
        world[3 * a]! - world[3 * b]!,
        world[3 * a + 1]! - world[3 * b + 1]!,
        world[3 * a + 2]! - world[3 * b + 2]!,
      );
      distances.push(d);
      if (d < gap) continue;
      outside++;
      if (d > maximum) {
        maximum = d;
        station = i + 1;
      }
    }
    return outside
      ? [
          {
            id: id ?? index + 1,
            operation,
            station,
            outside,
            stations: pairs.length,
            maxMm: 1000 * maximum,
          },
        ]
      : [];
  });
  rows.sort((a, b) => b.maxMm - a.maxMm);
  distances.sort((a, b) => a - b);
  const rank = Math.min(distances.length - 1, Math.floor(distances.length * share));
  return { gapMm: gap * 1000, share, rankMm: rank < 0 ? undefined : 1000 * distances[rank]!, rows };
}

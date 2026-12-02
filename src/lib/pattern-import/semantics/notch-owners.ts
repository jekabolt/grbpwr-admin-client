import { styleKey } from '../chains/link';
import type { ChainSet, Feature, NotchFeature, PathRange, Sheet, SizeRun } from '../types';
import { dist } from './geom';
import { NOTCH_MAX_CHAIN_MM } from './features';

/** Only a complete, unambiguous set of labelled dashed samples can assign a mark's pen. */
export function legendPathRanks(
  sheet: Pick<Sheet, 'paths' | 'styles'>,
  set: Pick<ChainSet, 'classes' | 'chains'>,
  run: SizeRun,
): Map<number, number> {
  const ranks = new Map<number, number>();
  if (run.sizes.length < 2) return ranks;
  const byPen = new Map<string, number>();
  for (const size of run.sizes) {
    const row = set.classes.find((c) => c.id === size.classId && c.role === 'size');
    const samples = row?.evidence.filter((e) => e.kind === 'legend-sample');
    if (samples?.length !== 1) return ranks;
    const sample = samples[0];
    if (
      sample.kind !== 'legend-sample' ||
      sample.nestingOnly ||
      sample.alike.length ||
      sample.label !== size.label
    )
      return ranks;
    const chain = set.chains[sample.chain],
      style = chain && sheet.styles[chain.style];
    if (!style?.dash?.some((d) => d > 0)) return ranks;
    const key = styleKey(style);
    if (byPen.has(key)) return ranks;
    byPen.set(key, size.rank);
  }
  const styles = sheet.styles.map((s) => byPen.get(styleKey(s)));
  for (const path of sheet.paths) {
    const rank = styles[path.style];
    if (rank !== undefined) ranks.set(path.id, rank);
  }
  return ranks;
}

const rangeKey = (r: PathRange) =>
  [r.path, Math.min(r.from, r.to), Math.max(r.from, r.to)].join(':');

/** Discard a second reading of the same edges only when the labelled owner
 * actually carries them and the current size has its own nearby drawn mark. */
export function assignDrawnNotches(
  rows: { rank: number; features: Feature[] }[],
  ranks: ReadonlyMap<number, number>,
): void {
  const confirmed = new Map<string, NotchFeature | null>();
  const own = new Map<number, NotchFeature[]>();
  for (const { rank, features } of rows) {
    const marks = features.filter(
      (f): f is NotchFeature =>
        f.kind === 'notch' &&
        f.origin === 'detected' &&
        !f.graded &&
        f.ranges.length > 0 &&
        f.ranges.every((r) => ranks.get(r.path) === rank),
    );
    own.set(rank, marks);
    for (const mark of marks)
      for (const r of mark.ranges) {
        const key = rangeKey(r);
        const previous = confirmed.get(key);
        confirmed.set(key, previous === undefined || previous === mark ? mark : null);
      }
  }
  for (const { rank, features } of rows) {
    const local = own.get(rank)!;
    for (let i = features.length - 1; i >= 0; i--) {
      const f = features[i];
      if (f.kind !== 'notch' || f.origin !== 'detected' || f.graded || !f.ranges.length) continue;
      const owner = ranks.get(f.ranges[0].path);
      const original = confirmed.get(rangeKey(f.ranges[0]));
      if (
        !original ||
        owner === undefined ||
        owner === rank ||
        !f.ranges.every(
          (r) => ranks.get(r.path) === owner && confirmed.get(rangeKey(r)) === original,
        )
      )
        continue;
      if (local.some((m) => dist(m.at, f.at) <= NOTCH_MAX_CHAIN_MM)) features.splice(i, 1);
    }
  }
}

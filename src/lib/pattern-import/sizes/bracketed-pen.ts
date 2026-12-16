import type { CrossSection } from '../chains/bundles';
import { scaledVecs, shapeCosineBest, type Signature } from '../chains/motif';
import { LEGEND_ID, type LegendHit } from './legend-id';

/** Both immediate neighbours must name single lines and leave exactly one rank between them. */
function missingRank(section: CrossSection, ranks: ReadonlyMap<number, number>): number | null {
  const pos = section.lanes.findIndex((lane) => lane.includes(section.from));
  const left = section.lanes[pos - 1];
  const right = section.lanes[pos + 1];
  if (section.lanes[pos]?.length !== 1 || left?.length !== 1 || right?.length !== 1) return null;
  const a = ranks.get(left[0]);
  const b = ranks.get(right[0]);
  return a !== undefined && b !== undefined && Math.abs(a - b) === 2 ? (a + b) / 2 : null;
}

export function bracketedPenRanks(
  sections: readonly CrossSection[],
  ranks: ReadonlyMap<number, number>,
  labels: readonly (string | null)[],
  sigs: readonly Signature[],
  legend: readonly LegendHit[],
  eligible: (id: number) => boolean,
): Map<number, number> {
  const additions = new Map<number, number>();
  if (!legend.length) return additions;
  const neighbours = new Map<number, { rank: number | null; count: number }>();
  for (const section of sections) {
    const id = section.from;
    if (ranks.has(id) || !eligible(id)) continue;
    const rank = missingRank(section, ranks);
    const previous = neighbours.get(id);
    neighbours.set(id, {
      rank: previous && previous.rank !== rank ? null : rank,
      count: (previous?.count ?? 0) + 1,
    });
  }
  const samples = legend.map(({ label, chain }) => ({ label, vectors: scaledVecs(sigs[chain]) }));
  for (const [id, { rank, count }] of neighbours) {
    if (rank === null || count < 2 || labels[rank] == null) continue;
    const sig = sigs[id];
    if (
      !sig.reliable ||
      !sig.backbone?.fill ||
      sig.declared ||
      !sig.gaps.length ||
      !sig.pieces.length
    )
      continue;
    let preferred = -Infinity;
    let strongest = -Infinity;
    for (const sample of samples) {
      const score = shapeCosineBest(sample.vectors, sig.vec);
      strongest = Math.max(strongest, score);
      if (sample.label === labels[rank]) preferred = Math.max(preferred, score);
    }
    if (preferred >= LEGEND_ID.minScore && strongest - preferred < LEGEND_ID.minMargin)
      additions.set(id, rank);
  }
  return additions;
}

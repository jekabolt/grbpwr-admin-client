import type { PieceCandidate, PieceFamily, SizeRun } from 'lib/pattern-import/types';

export function outlineReference(c: PieceCandidate, family: PieceFamily, run?: SizeRun) {
  if (c.outer.length || c.cornerBase || c.operatorCorner || c.operatorSection) return;
  const label = (rank: number) => run?.sizes.find((size) => size.rank === rank)?.label;
  const hint = c.gradeHint;
  if (hint && hint.pred.length >= 3) {
    const sources = hint.from.map(label);
    return {
      points: hint.pred,
      name: 'Grade estimate',
      description: [
        hint.extrapolated ? 'Extrapolated outline' : 'Estimated outline',
        sources.every(Boolean) ? 'from sizes ' + sources.join(' and ') : 'from neighbouring sizes',
        '· a guide for tracing on the pieces step, not an outline that is written.',
      ].join(' '),
    };
  }
  const neighbor = family.candidates
    .filter(
      (other) =>
        other.rank !== c.rank &&
        (other.operatorCorner?.length ||
          (other.outcome === 'closed' &&
            other.outer.length >= 3 &&
            other.guard?.status !== 'held')),
    )
    .sort((a, b) => Math.abs(a.rank - c.rank) - Math.abs(b.rank - c.rank))[0];
  const size = neighbor && label(neighbor.rank);
  if (!neighbor || !size) return;
  return {
    points: neighbor.operatorCorner ?? neighbor.outer,
    name: 'Reference size ' + size,
    description: 'The dashed outline shows size ' + size + ' of this piece as a reference.',
  };
}

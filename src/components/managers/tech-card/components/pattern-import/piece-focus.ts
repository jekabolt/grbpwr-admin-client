import { shownBase, waitsForOperator } from 'lib/pattern-import/pieces/accept-outline';
import type {
  BlockReason,
  DraftScope,
  GrowthComparison,
  OffsetBlock,
  PieceFamily,
  PieceSpec,
  PtMm,
  SeedId,
  SizeMapEntry,
} from 'lib/pattern-import/types';
import { rowPlace } from './steps/left-place';

import { growthComparison } from 'lib/pattern-import/semantics/growth-comparison';

/** Older worker reports contain the measured cut areas only in their message. */
export function reportedGrowth(detail: string, entries: readonly SizeMapEntry[]) {
  const values = /^cut area does not grow with size \((.*) cm²\)$/.exec(detail)?.[1];
  if (!values) return;
  const sizes: GrowthComparison['peak'][] = [];
  for (const value of values.split(', ')) {
    const match = /^(.*) ([0-9.]+)$/.exec(value);
    const entry = match && entries.find((e) => e.card?.token === match[1]);
    if (!match || !entry) return;
    sizes.push({ rank: entry.source.rank, sizeToken: match[1], areaMm2: Number(match[2]) * 100 });
  }
  return growthComparison(sizes);
}

export type PieceTarget = {
  seed: SeedId;
  rank: number | null;
  at?: PtMm;
  why: string;
  growth?: GrowthComparison;
};

export function targetForBlock(
  block: string,
  specs: readonly PieceSpec[],
  why: string,
): PieceTarget | null {
  const key = block.toLowerCase();
  for (const spec of specs) {
    if (spec.identity.toLowerCase() === key) return { seed: spec.seed, rank: null, why };
    const size = spec.sizes.find((z) => `${spec.identity}_${z.sizeToken}`.toLowerCase() === key);
    if (size) return { seed: size.sourceSeed ?? spec.seed, rank: size.rank, why };
  }
  return null;
}

/** The blocked reasons whose answer is on the pieces step (a region, its walls, its sizes). */
export const PIECES_REASONS: ReadonlySet<BlockReason> = new Set<BlockReason>([
  'outline-review',
  'leak',
  'merged',
  'tiny',
  'non-monotone',
  'sizes-not-distinguished',
  'grade-ambiguous',
]);

export function targetFromBlocked(
  b: {
    seed: SeedId;
    reason: BlockReason;
    detail: string;
    offset?: OffsetBlock;
    growth?: GrowthComparison;
  },
  family: PieceFamily | undefined,
): PieceTarget {
  if (b.growth)
    return {
      seed: b.seed,
      rank: b.growth.problem?.rank ?? b.growth.drop.rank,
      ...(b.growth.problem && { at: b.growth.problem.at }),
      why: b.detail,
      growth: b.growth,
    };
  if (b.offset)
    return {
      seed: b.seed,
      rank: b.offset.rank,
      at: b.offset.at,
      why: offsetWhy(b.offset, b.detail),
    };
  const cands = [...(family?.candidates ?? [])].sort((x, y) => x.rank - y.rank);
  const section = b.reason === 'outline-review' ? cands.find((c) => c.operatorSection) : undefined;
  let rank: number | null =
    section?.rank ?? cands.find((c) => waitsForOperator(c, family))?.rank ?? null;
  if (rank == null && b.reason === 'non-monotone') {
    // the first size that is not larger than the one below it
    for (let i = 1; i < cands.length; i++)
      if (cands[i].areaMm2 <= cands[i - 1].areaMm2) {
        rank = cands[i].rank;
        break;
      }
  }
  const candidate = cands.find((c) => c.rank === rank);
  const at =
    (candidate && shownBase(candidate, undefined)?.guard.issues[0]?.at) ??
    rowPlace(candidate).places[0];
  return { seed: b.seed, rank, why: b.detail, at };
}

/** «the seam derived from the cut crosses itself — worst at (x, y) on the sheet»: the block, said. */
export function offsetWhy(o: OffsetBlock, detail: string): string {
  const line =
    o.line === 'seam' ? 'the seam derived from the cut' : 'the cut derived from the seam';
  const at = o.at ? ` — worst at (${o.at.x.toFixed(0)}, ${o.at.y.toFixed(0)}) on the sheet` : '';
  const why = detail.replace(/^[^:]*:\s*/, '');
  return `${line}: ${why}${at}`;
}
/**
 * The rank of a written size token. A block written once for two sizes names them both («6-8»);
 * the pieces step shows each size on its own: the pair is its first size. Unknown → undefined.
 */
export function rankOfSize(
  sizes: readonly { token: string; rank: number }[],
  token: string,
): number | undefined {
  const exact = sizes.find((z) => z.token === token);
  if (exact) return exact.rank;
  for (const part of token.split('-')) {
    const z = sizes.find((q) => q.token === part);
    if (z) return z.rank;
  }
  return undefined;
}

export function writtenTarget(
  scope: DraftScope,
  specs: readonly PieceSpec[],
  block: string,
  why: string,
): PieceTarget | null {
  const b = scope.manifest.blocks.find((b) => b.block === block);
  const spec = b && specs.find((p) => p.identity === b.identity);
  if (!b || !spec) return targetForBlock(block, specs, why);
  const rank = rankOfSize(scope.manifest.sizes, b.sizeToken);
  const size =
    spec.sizes.find((z) => z.sizeToken === b.sizeToken) ??
    spec.sizes.find((z) => z.rank === rank) ??
    (spec.ungraded ? spec.sizes[0] : undefined);
  return { seed: size?.sourceSeed ?? spec.seed, rank: size?.rank ?? rank ?? null, why };
}

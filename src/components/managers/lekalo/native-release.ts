import type { DxfBlockPiece } from './vendor/lib/pattern-import/adapters/dxf/dxf-types';
import type { WriteJob, GrainFeature, PtMm } from 'lib/pattern-import/types';
import { sharedCutReview, type SharedCut } from './grading/shared-cut';
import { sameDxfRankOutline } from 'lib/pattern-import/pieces/gfit/silent';
import {
  pointOnRings,
  fitGrainInside,
  grainOutsideMm,
  GRAIN_PROPOSAL_MIN_MM,
} from 'lib/pattern-import/semantics/grain-inside';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';

type Rank = Pick<
  DxfBlockPiece,
  'block' | 'group' | 'sizeSource' | 'cut' | 'seam' | 'nested' | 'uni'
>;
export type NativeRanks = ReadonlyMap<string, ReadonlyMap<string, Rank>>;
export function nativeRanks(blocks: DxfBlockPiece[]) {
  const byId = new Map<string, Map<string, Rank>>();
  for (const { identity, size, block, group, sizeSource, cut, seam, nested, uni } of blocks) {
    if (!size || !cut || uni) continue;
    const bySize = byId.get(identity) ?? new Map<string, Rank>();
    bySize.set(size, { block, group, sizeSource, cut, seam, nested, uni });
    byId.set(identity, bySize);
  }
  return byId;
}

// Same physical shape is legal only where independent labelled blocks prove it.
// A single copied CLO cut around different sewing lines is NOT a shared grade.
export function gradeEvidence(job: WriteJob, source?: NativeRanks, confirmations?: SharedCut[]) {
  const byCode = new Map(job.pieces.map((p) => [p.identity, p]));
  return (code: string, rank: number) => {
    const piece = byCode.get(code);
    if (!piece || piece.ungraded || rank <= 0) return;
    const sizes = source?.get(piece.sourceIdentity ?? code);
    const a = piece.sizes.find((s) => s.rank === rank - 1);
    const b = piece.sizes.find((s) => s.rank === rank);
    if (!a || !b) return;
    const confirmed = confirmations?.find(
      (pair) =>
        pair.pieceId === (piece.sourceIdentity ?? code) &&
        pair.size === b.sizeToken &&
        pair.peer === a.sizeToken,
    );
    if (
      confirmed?.proof &&
      sharedCutReview(piece, confirmed.peer, confirmed.size).proof === confirmed.proof
    )
      return { confirmedRank: rank - 1 };
    const x = sizes?.get(a.sizeToken),
      y = sizes?.get(b.sizeToken);
    if (
      !x?.cut ||
      !y?.cut ||
      x.nested ||
      y.nested ||
      x.sizeSource === 'none' ||
      y.sizeSource === 'none' ||
      x.group === y.group ||
      !x.block ||
      !y.block ||
      x.block === y.block
    )
      return;
    if (
      !sameDxfRankOutline(x.cut.pts, y.cut.pts) ||
      !sameDxfRankOutline(a.cut, x.cut.pts) ||
      !sameDxfRankOutline(b.cut, y.cut.pts)
    )
      return;
    if (!!x.seam !== !!y.seam || !!a.seam !== !!b.seam) return;
    if (x.seam && y.seam && !sameDxfRankOutline(x.seam.pts, y.seam.pts)) return;
    if (a.seam && b.seam && !sameDxfRankOutline(a.seam, b.seam)) return;
    return { coincidentDxfRank: rank - 1 };
  };
}

// Reposition only a native DXF direction glyph in the same block. Never infer
// a missing grain line, rotate it or move a hand-placed construction line.
export function nativeGrain(g: GrainFeature | undefined, block: DxfBlockPiece) {
  const cut = block.cut?.pts;
  if (
    !g ||
    !cut ||
    !block.grain ||
    block.grain.others.length ||
    block.grain.form === 'longest-segment' ||
    g.origin !== 'detected' ||
    !g.evidence?.includes('dxf-layer')
  )
    return g ?? null;
  const { a, b } = g;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (
    pointOnRings(mid, [cut]) ||
    Math.hypot(a.x - b.x, a.y - b.y) - grainOutsideMm(a, b, [cut]) >= GRAIN_PROPOSAL_MIN_MM
  )
    return g;
  const fit = fitGrainInside(a, b, [cut], { tol: 0, minMm: 1 });
  if (!fit) return g;
  return { ...g, a: fit[0], b: fit[1], recenteredNative: true as const };
}

export function declaredHalf(block: DxfBlockPiece, confirmed?: ReadonlySet<string>) {
  return (
    confirmed?.has(block.block) ||
    block.labels.annotation.some((text) =>
      /^(?:annotation:\s*)?(?:half\s*-\s*)?cut\s+(?:[1-9]\d*\s+)?on\s+fold$/i.test(text.trim()),
    )
  );
}
export function followsFold(a: PtMm, b: PtMm, cut: PtMm[]) {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2);
  if (!steps || steps > 50000) return false;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (
      closestOnPolyline({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, cut, true).d > 0.15
    )
      return false;
  }
  return true;
}

export function fusedCutOnly(block: DxfBlockPiece, generated: boolean) {
  const { labels } = block;
  return (
    !!block.cut &&
    !block.seam &&
    !block.nested &&
    !block.unverifiedStitchContour &&
    (generated ||
      (/^(?:fusible\s+)?interlining(?:$|\s+-\s+)/i.test(labels.material ?? '') &&
        labels.material === labels.category &&
        labels.annotation.some((t) => /^(?:annotation:\s*)?fused$/i.test(t))))
  );
}

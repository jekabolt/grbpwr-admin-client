import {
  FAMILY_GRAIN_MM,
  GRAIN_AGREE_DEG,
  lineAngleDiff,
  fitGrainInside,
  grainOutsideMm,
} from '../semantics/grain-inside';
import type { GateReport, WriteJob } from '../types';
import { writeAndGate, type WriteAndGateCtx } from './index';

function issues(report: GateReport) {
  return new Set(
    report.checks.flatMap((c) =>
      c.ok
        ? []
        : (c.blocks.length ? c.blocks : ['*']).map((b) => JSON.stringify([c.id, c.severity, b])),
    ),
  );
}

/** Try once on the pre-layout job, where all sizes still share sheet coordinates. */
export async function writeDraftWithRepair(job: WriteJob, ctx: WriteAndGateCtx) {
  const first = await writeAndGate(job, ctx);
  const original = { ...first, job };
  if (
    !ctx.automaticDraft ||
    ctx.retainedLineSplit ||
    job.preserveNativeLayout ||
    !job.source.files.length ||
    job.source.files.some((f) => f.kind !== 'pdf')
  )
    return original;
  const suspect = first.report.checks.find(
    (c) => c.id === 'G18-grain-source' && !c.ok && c.severity === 'block',
  );
  if (!suspect) return original;
  const blocks = first.detail.manifest.blocks;
  const flagged = new Set(
    first.report.checks.flatMap((c) =>
      !c.ok && (c.id === 'G16-glyphs' || c.id === 'G18-grain-source' || c.id === 'G5-features')
        ? c.blocks
        : [],
    ),
  );
  let changed = false;
  const pieces = job.pieces.map((piece) => {
    const blockOf = (sizeId: number) =>
      blocks.find((b) => b.identity === piece.identity && b.sizeId === sizeId)?.block;
    const donors = piece.sizes.filter((s) => {
      const block = blockOf(s.sizeId);
      return (
        block &&
        !flagged.has(block) &&
        s.grain?.origin === 'detected' &&
        !s.grain.evidence?.includes('borrowed') &&
        !s.grain.evidence?.includes('operator')
      );
    });
    if (!donors.length) return piece;
    const sizes = piece.sizes.map((size) => {
      const block = blockOf(size.sizeId);
      if (
        !block ||
        !suspect.blocks.includes(block) ||
        size.cutLoops?.length ||
        !size.grain ||
        size.grain.origin === 'operator' ||
        size.grain.evidence?.includes('operator')
      )
        return size;
      const candidates = donors
        .filter((s) => s.sourceSeed === size.sourceSeed)
        .sort((a, b) => Math.abs(a.rank - size.rank) - Math.abs(b.rank - size.rank));
      const donor = candidates[0];
      const g = donor?.grain;
      if (
        !g ||
        candidates.some(
          (s) => s.grain && lineAngleDiff(g.angleDeg, s.grain.angleDeg) > GRAIN_AGREE_DEG,
        ) ||
        grainOutsideMm(g.a, g.b, [size.cut], FAMILY_GRAIN_MM) > 0
      )
        return size;
      const fit = fitGrainInside(g.a, g.b, [size.cut]);
      if (!fit) return size;
      changed = true;
      return {
        ...size,
        grain: {
          ...g,
          a: fit[0],
          b: fit[1],
          origin: 'derived' as const,
          confidence: g.confidence * 0.9,
          evidence: [...(g.evidence ?? []), 'borrowed' as const],
        },
      };
    });
    return { ...piece, sizes };
  });
  if (!changed) return original;
  const candidate = { ...job, pieces };
  // A speculative write cannot make the already checked first output unavailable.
  const retry = await writeAndGate(candidate, ctx).catch(() => null);
  if (!retry) return original;
  const prior = issues(first.report);
  if (
    retry.report.checks.some((c) => c.id === 'G18-grain-source' && !c.ok) ||
    [...issues(retry.report)].some((k) => !prior.has(k))
  )
    return original;
  return { ...retry, job: candidate };
}

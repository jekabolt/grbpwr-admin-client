import type { GateCheck, WriteJob } from 'lib/pattern-import/types';
import type { Plan } from 'lib/pattern-import/write';

export type ProductionIssue = {
  code:
    | 'notch'
    | 'stitch'
    | 'cut'
    | 'outline'
    | 'size'
    | 'grain'
    | 'fabric'
    | 'readback'
    | 'file'
    | GateCheck['id'];
  pieceId?: string;
  size?: string;
  mark?: string;
  index?: number;
  detail: string;
};

// The user-facing text is also part of the archive regression fingerprint.
// Keep navigation independent of translated names and DXF block aliases.
export class ProductionError extends Error {
  constructor(readonly issue: ProductionIssue) {
    super(issue.detail);
  }
}
export function productionIssue(reason: unknown): ProductionIssue {
  return reason instanceof ProductionError
    ? reason.issue
    : {
        code: 'file',
        detail: reason instanceof Error ? reason.message : String(reason),
      };
}

export function gateIssue(job: WriteJob, plan: Plan, checks: GateCheck[]): ProductionIssue {
  const failed = checks.filter((c) => !c.ok && c.severity === 'block');
  const detail = failed.map((c) => c.note).join('; ') || 'Pattern export gate failed.';
  const check = failed[0];
  if (!check) return { code: 'file', detail };
  const shape = check.shapeIssues?.[0];
  const block = plan.blocks.find((b) => check.blocks.includes(b.name));
  const piece =
    job.pieces.find((p) => p.identity === (shape?.identity ?? block?.identity)) ??
    job.pieces.find((p) => check.blocks.includes(p.identity));
  const size = shape?.size ?? block?.labelSize;
  const layer = piece?.sizes.find((s) => s.sizeToken === size) ?? piece?.sizes[0];
  const code = shape
    ? 'size'
    : check.id === 'G1-roundtrip' && layer && !layer.seam
      ? 'stitch'
      : check.id === 'G5-features' && layer && !layer.grain
        ? 'grain'
        : check.id;
  return { code, detail, size, pieceId: piece?.sourceIdentity ?? piece?.identity };
}

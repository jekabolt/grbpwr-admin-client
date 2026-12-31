import type { GateCheck, WriteJob } from 'lib/pattern-import/types';
import { sharedCutReview } from './grading/shared-cut';
import type { Plan } from 'lib/pattern-import/write';

export type GradePair = {
  size: string;
  peer: string;
  share?: ReturnType<typeof sharedCutReview>;
  kind: NonNullable<GateCheck['sizePairs']>[number]['kind'] | 'extra-turn' | 'missing-turn';
  at?: { x: number; y: number };
};
export type ProductionIssue = {
  gradePairs?: GradePair[];
  at?: GradePair['at'];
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

export function pairTitle(pair: GradePair) {
  switch (pair.kind) {
    case 'extra-turn':
      return 'Extra turn';
    case 'missing-turn':
      return 'Missing turn';
    case 'collapse':
      return pair.share?.changeMm != null ? 'Nearly identical cuts' : 'Coincident outlines';
    case 'area':
      return 'Size order';
    case 'perimeter-drop':
      return 'Shorter outline';
    case 'perimeter-spike':
      return 'Large length step';
  }
}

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
  // A gate can hold the whole family although only two adjacent ranks conflict.
  // Never infer the pair from an English note or alphabetical block order.
  const shape =
    check.shapeIssues?.find((s) => s.peerSize && s.located) ??
    check.shapeIssues?.find((s) => s.peerSize) ??
    check.shapeIssues?.[0];
  const pair = check.sizePairs?.[0];
  const identity = shape?.identity ?? pair?.identity;
  const target = shape?.size ?? pair?.size;
  const place = check.places?.find((p) => check.blocks.includes(p.block));
  const block = identity
    ? plan.blocks.find((b) => b.identity === identity && b.labelSize === target)
    : (place && plan.blocks.find((b) => b.name === place.block)) ??
      plan.blocks.find((b) => check.blocks.includes(b.name));
  const piece =
    job.pieces.find((p) => p.identity === (identity ?? block?.identity)) ??
    job.pieces.find((p) => check.blocks.includes(p.identity));
  const size = target ?? block?.labelSize;
  const toLocal = (id: string, point: { x: number; y: number }) => {
    const shift = plan.offsets?.[id];
    return shift ? { x: point.x - shift.dx, y: point.y - shift.dy } : undefined;
  };
  const at = shape
    ? shape.located
      ? toLocal(shape.identity, shape.at)
      : undefined
    : place && block && block.name === place.block
      ? toLocal(block.identity, { x: place.at[0], y: place.at[1] })
      : undefined;
  const gradePairs: GradePair[] = [];
  if (shape) {
    for (const entry of [shape, ...(check.shapeIssues ?? [])]) {
      if (
        entry.identity !== identity ||
        !entry.peerSize ||
        entry.size === entry.peerSize ||
        gradePairs.some(
          (p) =>
            (p.size === entry.size && p.peer === entry.peerSize) ||
            (p.peer === entry.size && p.size === entry.peerSize),
        )
      )
        continue;
      gradePairs.push({
        size: entry.size,
        peer: entry.peerSize,
        kind: entry.kind,
        at: entry.located ? toLocal(entry.identity, entry.at) : undefined,
      });
    }
  } else
    for (const entry of check.sizePairs ?? []) {
      if (entry.identity === identity)
        gradePairs.push({
          size: entry.size,
          peer: entry.peer,
          kind: entry.kind,
          share:
            piece && entry.kind === 'collapse'
              ? sharedCutReview(piece, entry.peer, entry.size)
              : undefined,
        });
    }
  const layer = piece?.sizes.find((s) => s.sizeToken === size) ?? piece?.sizes[0];
  const code = shape
    ? 'size'
    : check.id === 'G1-roundtrip' && layer && !layer.seam
      ? 'stitch'
      : check.id === 'G5-features' && layer && !layer.grain
        ? 'grain'
        : check.id;
  return {
    code,
    detail,
    size,
    pieceId: piece?.sourceIdentity ?? piece?.identity,
    ...(gradePairs.length ? { gradePairs } : {}),
    ...(at ? { at } : {}),
  };
}

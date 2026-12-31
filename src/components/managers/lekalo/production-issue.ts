import { undashed } from 'lib/pattern-import/semantics/glyphs';
import { drillMarkOf } from 'lib/pattern-import/gate/drill-mark';
import { polylineLength } from 'lib/pattern-import/write/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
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
  paths?: { x: number; y: number }[][];
  // A diagnostic for another size carries just that piece in its original frame.
  // Never project a checked stroke onto a draft with different local corrections.
  checkedPiece?: Pick<WriteJob['pieces'][number]['sizes'][number], 'cut' | 'seam'>;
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

export function withCheckedPiece(
  issue: ProductionIssue,
  job: WriteJob | undefined,
  current: string,
) {
  if (!job || !issue.size || !issue.pieceId || issue.size === current) return issue;
  const piece = job.pieces.find((p) => (p.sourceIdentity ?? p.identity) === issue.pieceId);
  const layer = piece?.sizes.find((s) => s.sizeToken === issue.size);
  if (!layer) return issue;
  return { ...issue, checkedPiece: { cut: layer.cut, seam: layer.seam } };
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
  // Use the pre-layout strokes. The gate's block positions are on the
  // exported sheet, not in the local coordinate frame of the desk.
  let paths: ProductionIssue['paths'];
  if (layer && (!size || layer.sizeToken === size)) {
    if (code === 'G16-glyphs') {
      paths = undashed(
        layer.internal.flatMap(({ pts, closed }) => {
          if (pts.length < 2 || drillMarkOf({ pts, closed })) return [];
          const lengthMm = polylineLength(pts, closed);
          return lengthMm < PATIMPORT.glyphShortMm ? [{ pts, closed, lengthMm }] : [];
        }),
      ).map((v) => (v.closed ? [...v.pts, v.pts[0]!] : v.pts));
    } else if (code === 'G5-features') {
      paths = [...layer.drills.map((v) => [v.at]), ...layer.notches.map((v) => [...v.seg])];
    } else if (code === 'stitch' || code === 'grain') paths = [[...layer.cut, layer.cut[0]!]];
  }
  return {
    code,
    detail,
    size,
    pieceId: piece?.sourceIdentity ?? piece?.identity,
    ...(paths?.length ? { paths } : {}),
  };
}

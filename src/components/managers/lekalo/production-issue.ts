import { undashed } from 'lib/pattern-import/semantics/glyphs';
import { drillMarkOf } from 'lib/pattern-import/gate/drill-mark';
import { polylineLength } from 'lib/pattern-import/write/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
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
  paths?: { x: number; y: number }[][];
  // A diagnostic for another size carries just that piece in its original frame.
  // Never project a checked stroke onto a draft with different local corrections.
  checkedPiece?: Pick<WriteJob['pieces'][number]['sizes'][number], 'cut' | 'seam'>;
  mark?: string;
  index?: number;
  detail: string;
};

export const issueTitle = (issue: ProductionIssue) => {
  switch (issue.code) {
    case 'notch':
      return 'Notch off the cut edge';
    case 'fabric':
      return 'Different fabric';
    case 'grain':
      return 'Check grainline';
    case 'stitch':
      return 'Missing stitch line';
    case 'cut':
      return 'Set seam allowance';
    case 'G20-nested-piece':
      return 'Check nested outlines';
    case 'G5-features':
      return 'Check drill marks and internal lines';
    case 'G16-glyphs':
      return 'Check marks inside piece';
    case 'G8-monotone':
      return 'Check the order of graded outlines';
    case 'size':
      return 'Check size range';
    case 'outline':
      return 'Check contours';
    case 'readback':
      return 'DXF differs after reopening';
    default:
      return 'Check production DXF';
  }
};
export function nextStep(issue: ProductionIssue) {
  switch (issue.code) {
    case 'size':
      return 'Compare the piece set and outlines across sizes. You can save the working ZIP while you review them.';
    case 'G8-monotone':
      return 'Compare adjacent sizes in Grading and check that each outline follows the size order.';
    case 'fabric':
      return 'Check this piece’s material. Use the project ZIP to keep separate fabric files.';
    case 'grain':
      return 'Check the grainline on this piece before cutting.';
    case 'cut':
      return 'Add the cut outside the stitch line. Choose 0 mm only if the two lines coincide.';
    case 'stitch':
      return 'Keep the original cut and add a stitch line inside, or use the outline as the stitch line.';
    case 'G5-features':
    case 'G16-glyphs':
      return 'Check which lines and marks belong to the pattern and which are annotations.';
    case 'G20-nested-piece':
      return 'Review the inner contour and confirm which piece it belongs to.';
    default:
      return;
  }
}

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

// Grading reports a single witness in local drawing coordinates. A contour
// check may instead supply multiple segments, including a crossing point.
export function contourFindingPaths(issue: ProductionIssue) {
  return issue.paths?.length ? issue.paths : issue.at ? [[issue.at]] : undefined;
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
    ...(gradePairs.length ? { gradePairs } : {}),
    ...(at ? { at } : {}),
  };
}

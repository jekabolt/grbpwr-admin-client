import { ProductionError } from './production-issue';
import type { NotchFeature, PieceSizeSpec, PtMm } from 'lib/pattern-import/types';
import type { CadTablePieceFeatures } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-features-v1';
import { plannedNotch } from 'lib/pattern-import/write/plan';
import { closestOnPolyline, signedArea } from 'lib/pattern-import/write/geom';
import { pointInPolygon } from 'lib/pattern-import/adapters/dxf/geometry';
import { sha256HexSync } from 'lib/features/sha256';
import { expectedNotchAnchor } from './outline-readback';

export const needsCut =
  'Stitch outline only. Set the allowance or confirm zero allowance in Cutting & materials.';
// Persist manual placements in the original piece frame, never in screen or nest coordinates.
export type MarkDecision = { key: string; action: 'internal' | 'edge'; at?: PtMm };
export type SourceMark = ReturnType<typeof misplacedMarks>[number];
export function markOnCut(cut: PtMm[], n: NotchFeature, target: PtMm) {
  const edge = closestOnPolyline(target, cut, true);
  if (!Number.isFinite(target.x) || !Number.isFinite(target.y) || !(edge.d < 0.001))
    throw Error('The cut changed. Place the notch again.');
  const planned = plannedNotch(
    signedArea(cut) < 0 ? [...cut].reverse() : cut,
    { ...n, at: edge.q },
    [],
    'Notch',
  );
  return {
    ...n,
    at: planned.a,
    seg: [planned.a, planned.b] as [PtMm, PtMm],
    depthMm: planned.depthMm,
    origin: 'operator' as const,
  };
}
export function markDecisions(
  current: readonly MarkDecision[],
  choice: MarkDecision,
  undo = false,
) {
  const next = current.filter((d) => d.key !== choice.key);
  if (!undo) next.push(choice);
  return next.length ? next : undefined;
}

type Outline = Pick<PieceSizeSpec, 'cut' | 'seam' | 'notches'> & { pendingCut?: boolean };
export function markKey(n: NotchFeature, index: number) {
  return sha256HexSync(
    new TextEncoder().encode(
      JSON.stringify([index, n.at.x, n.at.y, n.seg[1].x, n.seg[1].y, n.depthMm]),
    ),
  );
}
export function misplacedMarks(size: Outline) {
  if (size.pendingCut || size.cut.length < 3) return [];
  return size.notches.flatMap((n, index) => {
    if (n.origin !== 'detected' || n.authoredGroup) return [];
    const { q, d } = closestOnPolyline(expectedNotchAnchor(n, size), size.cut, true);
    if (d < 0.1) return [];
    const collision = size.notches.some(
      (other, i) => i !== index && Math.hypot(other.at.x - q.x, other.at.y - q.y) < 1.5,
    );
    const inside = n.seg.every((p) => pointInPolygon(p, size.cut));
    return [
      {
        n,
        index,
        key: markKey(n, index),
        q,
        d,
        collision,
        inside,
        why:
          'Notch ' +
          (index + 1) +
          ' is ' +
          d.toFixed(2) +
          ' mm off the cut. Review the mark in Cutting & materials.',
      },
    ];
  });
}
export function assertNativeMarks(size: Outline) {
  if (size.pendingCut) throw new ProductionError({ code: 'cut', detail: needsCut });
  const issue = misplacedMarks(size)[0];
  if (issue)
    throw new ProductionError({
      code: 'notch',
      mark: issue.key,
      paths: [[issue.n.at], [issue.n.at, issue.q]],
      index: issue.index,
      detail: issue.why,
    });
}

export function classifyMarks(
  features: CadTablePieceFeatures,
  decisions: readonly MarkDecision[],
  cut: PtMm[],
  seam: PtMm[] | null,
) {
  if (!decisions.length) return features;
  const proposals = misplacedMarks({ cut, seam, notches: features.notches });
  const byKey = new Map(decisions.map((d) => [d.key, d]));
  const internal = [...features.internal];
  const notches: CadTablePieceFeatures['notches'] = [];
  const placed: NotchFeature[] = [];
  for (const [index, n] of features.notches.entries()) {
    const proposal = proposals.find((p) => p.index === index);
    const choice = proposal && byKey.get(proposal.key);
    if (!proposal || !choice) {
      notches.push(n);
      continue;
    }
    byKey.delete(proposal.key);
    if (choice.action === 'internal' && proposal.inside && !choice.at) {
      internal.push({
        kind: 'internal',
        origin: 'operator',
        confidence: 1,
        ranges: n.ranges,
        pts: [...n.seg],
        closed: false,
      });
    } else if (choice.action === 'edge') {
      const moved = markOnCut(cut, n, choice.at ?? proposal.q);
      placed.push(moved);
      notches.push(moved);
    } else throw Error('Review the mark on its original piece.');
  }
  if (byKey.size) throw Error('The original notch changed. Review the mark again.');
  // Check the final set. A later source mark may already be a line or may
  // have been moved away from this edge by an earlier user action.
  for (const n of placed) {
    if (
      notches.some(
        (other) => other !== n && Math.hypot(other.at.x - n.at.x, other.at.y - n.at.y) < 1.5,
      )
    )
      throw Error('Two notches would overlap.');
  }
  return { ...features, notches, internal };
}

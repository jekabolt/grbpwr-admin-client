import type { NotchFeature, PieceSizeSpec, PtMm } from 'lib/pattern-import/types';
import type { CadTablePieceFeatures } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-features-v1';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import { pointInPolygon } from 'lib/pattern-import/adapters/dxf/geometry';
import { sha256HexSync } from 'lib/features/sha256';
import { expectedNotchAnchor } from './outline-readback';

export const needsCut =
  'Stitch outline only. Set the allowance or confirm zero allowance in Cutting & materials.';
export type MarkDecision = { key: string; action: 'edge' | 'internal' };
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
  if (size.pendingCut) throw Error(needsCut);
  const issue = misplacedMarks(size)[0];
  if (issue) throw Error(issue.why);
}

export function classifyMarks(
  features: CadTablePieceFeatures,
  decisions: readonly MarkDecision[],
  cut: PtMm[],
  seam: PtMm[] | null,
) {
  if (!decisions.length) return features;
  const proposals = misplacedMarks({ cut, seam, notches: features.notches });
  const byKey = new Map(decisions.map((d) => [d.key, d.action]));
  const internal = [...features.internal];
  const notches: CadTablePieceFeatures['notches'] = [];
  for (const [index, n] of features.notches.entries()) {
    const proposal = proposals.find((p) => p.index === index);
    const action = proposal && byKey.get(proposal.key);
    if (!proposal || !action) {
      notches.push(n);
      continue;
    }
    byKey.delete(proposal.key);
    if (action === 'internal' && proposal.inside) {
      internal.push({
        kind: 'internal',
        origin: 'operator',
        confidence: 1,
        ranges: n.ranges,
        pts: [...n.seg],
        closed: false,
      });
    } else if (action === 'edge' && !proposal.collision) {
      const at = proposal.q;
      if (notches.some((m) => Math.hypot(m.at.x - at.x, m.at.y - at.y) < 1.5))
        throw Error('Two notches would overlap.');
      const tip = { x: at.x + n.seg[1].x - n.at.x, y: at.y + n.seg[1].y - n.at.y };
      notches.push({ ...n, at, seg: [at, tip], origin: 'operator' });
    } else throw Error('Review the mark on its original piece.');
  }
  if (byKey.size) throw Error('The original notch changed. Review the mark again.');
  return { ...features, notches, internal };
}

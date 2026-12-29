import type { Rule } from './desk-rule-schema';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { ShirtPom } from './points-of-measure';
import { readWatch, ringAt } from './desk-measures';
import { planSeamWalk } from './seam-walk';
type Spec = Rule['spec'];
type Line = Extract<Spec, { kind: 'direction' }>['line'];
const angle = (a: ShirtPoint, b: ShirtPoint) => {
  if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) throw Error('Choose a longer line.');
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
};
const wrap = (v: number) => v - 360 * Math.round(v / 360);
function bearing(f: ShirtFixture, l: Line) {
  const ring = ringAt(f, l.pieceId, l.sewing);
  const p = ring?.find((v) => v.vertexId === l.at),
    q = ring?.find((v) => v.vertexId === l.end);
  if (!p || !q) throw Error('Line missing');
  return angle(p.pointMm, q.pointMm);
}
export function ruleValues(
  f: ShirtFixture,
  pieceId: string,
  s: Spec,
  poms: readonly ShirtPom[] = [],
): number[] {
  switch (s.kind) {
    case 'length': {
      const value = readWatch(f, s.watch, poms);
      if (!value) throw Error('Measurement unavailable');
      return [value.mm];
    }
    case 'ease': {
      const seam = f.seams.find((v) => v.id === s.seam);
      const walk = seam && planSeamWalk(f, seam);
      if (!walk || walk.status !== 'ready' || walk.staleEase)
        throw Error(walk?.status === 'blocked' ? walk.message : 'Check notch pairs and ease.');
      return walk.sections.map((v) => v.deltaMm);
    }
    case 'direction':
      return [wrap(bearing(f, s.line) - (s.relative ? bearing(f, s.relative) : 0))];
    default: {
      const ring = ringAt(f, pieceId, s.sewing);
      const i = ring?.findIndex((v) => v.vertexId === s.at) ?? -1;
      if (!ring || i < 0) throw Error('Point missing');
      const p = ring[i]!.pointMm;
      if (s.kind === 'point') return [p.x, p.y];
      const a = angle(ring[(i + ring.length - 1) % ring.length]!.pointMm, p),
        b = angle(p, ring[(i + 1) % ring.length]!.pointMm);
      return s.kind === 'corner' ? [wrap(b - a)] : [a, b];
    }
  }
}
export function assertRules(
  f: ShirtFixture,
  rules: readonly Rule[] = [],
  poms: readonly ShirtPom[] = [],
) {
  for (const [index, r] of rules.entries()) {
    const title = 'Lock ' + (index + 1) + ' · ' + r.label;
    const angular = ['corner', 'tangent', 'direction'].includes(r.spec.kind);
    let actual: number[];
    try {
      actual = ruleValues(f, r.pieceId, r.spec, poms);
    } catch {
      actual = [];
    }
    const deltas = actual.map((v, i) => (angular ? wrap(v - r.values[i]!) : v - r.values[i]!));
    const worst =
      r.spec.kind === 'point' ? Math.hypot(...deltas) : Math.max(...deltas.map(Math.abs));
    const issue =
      actual.length !== r.values.length
        ? 'reference changed'
        : !Number.isFinite(worst)
          ? 'unavailable'
          : worst > (angular ? 0.1 : 0.02)
            ? 'would change by ' + Number(worst.toFixed(2)) + (angular ? '°' : ' mm')
            : null;
    if (issue)
      throw Error(title + ' ' + issue + '. Cancel the move or release it in Select → Constraints.');
  }
}

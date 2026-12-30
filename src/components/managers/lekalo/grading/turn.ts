import { dist, lerp } from 'lib/grade-map/geom';
import {
  turnAllowanceMarker,
  verifyTurnAllowanceGeometry,
} from 'lib/pattern-import/manifest/authored-turn-allowance';
import type { ShirtPoint } from '../fixture';
import type { MarkRule } from './document';

type Line = NonNullable<MarkRule['from']['line']>;
type Edge = [ShirtPoint, ShirtPoint];
type Ring = readonly ShirtPoint[];

export function verifyTurn(line: Line, cut?: Ring, sewing?: Ring) {
  const marker = line.allowance && turnAllowanceMarker(line.allowance);
  if (
    !marker ||
    line.closed ||
    line.quadratic ||
    line.label !== 'draft-cad:pattern-line' ||
    !cut ||
    !sewing ||
    !verifyTurnAllowanceGeometry(marker, cut, sewing, line.points, false)
  )
    throw new Error('Review the original cut, sewing edge and turn line.');
}

// A turn is one measured crease along the actual sewing edge. Never
// synthesize its width from a sample or treat it as a free internal line.
export function gradeTurn(rule: MarkRule, cut: Ring, sewing?: Ring, path?: Ring) {
  const line = rule.from.line,
    variant = line?.allowance?.variant;
  if (
    !line ||
    !variant ||
    rule.shape ||
    rule.pleat ||
    rule.dart ||
    (rule.replace && rule.replace.line?.allowance?.variant !== variant)
  )
    throw new Error('Match the same type of turn.');
  if (!sewing || sewing.length !== 4)
    throw new Error('A four-sided sewing line is required for this turn.');
  if (!path || path.length !== 2 || cut.length !== 4)
    throw new Error('Choose the two ends of one straight cut edge.');
  const edge: Edge = [path[0], path[1]];
  const start = line.points[0],
    length = dist(start, line.points.at(-1)!);
  if (length < 1e-6) throw new Error('Review the original crease.');
  const matches = sewing.flatMap((p, i) => {
    const seam: Edge = [p, sewing[(i + 1) % sewing.length]];
    const authoredTurnAllowance = { variant, cut: edge, sewing: seam };
    const marker = turnAllowanceMarker(authoredTurnAllowance);
    if (!marker) return [];
    const pts = line.points.map((q, j) =>
      !j ? p : j === line.points.length - 1 ? seam[1] : lerp(p, seam[1], dist(start, q) / length),
    );
    if (!verifyTurnAllowanceGeometry(marker, cut, sewing, pts, false)) return [];
    return [{ pts, authoredTurnAllowance }];
  });
  if (matches.length !== 1) throw new Error('Check the cut direction, sewing edge and turn depth.');
  return matches[0];
}

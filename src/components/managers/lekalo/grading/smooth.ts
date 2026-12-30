import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import {
  adjacentGradeArcs,
  assertGradeOutline,
  influenceWeights,
  orientInfluence,
  type BoundOutline,
} from './contour';
import type { CurveInfluence } from './document';
import { pointValues, previewGradeEdit, type PieceGrading } from './operations';
import type { GradeScope } from './rules';
import type { GradeStack } from './stack';
import { checkMarkEdit } from './marks';

export function joinTurn(ring: BoundOutline, id: string) {
  const { start } = adjacentGradeArcs(ring, id);
  const o = ring.outline,
    at = o[start],
    a = o[(start + o.length - 1) % o.length],
    b = o[(start + 1) % o.length];
  if (dist(a, at) < 1e-8 || dist(b, at) < 1e-8) throw new Error('Review the zero-length edge.');
  const u = Math.atan2(at.y - a.y, at.x - a.x),
    v = Math.atan2(b.y - at.y, b.x - at.x);
  return Math.atan2(Math.sin(v - u), Math.cos(v - u));
}

// Rotate the immediate links to a common tangent without changing their
// lengths. The correction decays to zero before the adjacent anchors.
export function smoothJoin(
  ring: BoundOutline,
  id: string,
  limits?: CurveInfluence,
  reference = ring.outline,
) {
  const turn = joinTurn(ring, id);
  if (Math.abs(turn) < 1e-8) return { outline: ring.outline, turn: 0, max: 0 };
  if (Math.abs(Math.PI - Math.abs(turn)) < 1e-6) throw new Error('Review the reversed edge.');
  const reach = orientInfluence(reference, limits);
  const arcs = adjacentGradeArcs({ ...ring, outline: reference }, id);
  const fixed = (side: 'before' | 'after') => reach[side].pin || reach[side].fraction === 0;
  if (fixed('before') && fixed('after')) throw new Error('Release at least one tangent in Curve.');
  const next = ring.outline.slice();
  const at = next[arcs.start];
  let max = 0;
  for (const side of ['before', 'after'] as const) {
    if (fixed(side)) continue;
    const other = side === 'before' ? 'after' : 'before';
    const angle = (side === 'before' ? turn : -turn) * (fixed(other) ? 1 : 0.5);
    const weights = influenceWeights(arcs[side], { ...reach[side], pin: true }, reach.profile);
    for (const { index, w } of weights) {
      if (w === 0) continue;
      const a = angle * w,
        c = Math.cos(a),
        s = Math.sin(a);
      const p = ring.outline[index],
        x = p.x - at.x,
        y = p.y - at.y;
      const q: ShirtPoint = { x: at.x + x * c - y * s, y: at.y + x * s + y * c };
      max = Math.max(max, dist(q, p));
      next[index] = q;
    }
  }
  assertGradeOutline(next, ring.outline);
  return { outline: next, turn, max };
}

export function previewSmooth(
  model: PieceGrading,
  id: string,
  size: string,
  scope: GradeScope,
  stack?: GradeStack,
) {
  const value = pointValues(model, id).get(size);
  if (!value) throw new Error('Choose a matched point.');
  const edit = previewGradeEdit(model, id, { size, mode: 'base', scope, value }, stack);
  const limits = model.sheet.anchors.find((a) => a.id === id)?.influence;
  const report = new Map<string, { degrees: number; max: number }>();
  for (const target of edit.targets) {
    try {
      const row = model.rings.get(target)!;
      const original = model.sheet.rows.find((r) => r.size === target)?.original;
      const result = smoothJoin(row, id, limits, original);
      if (!result.turn) continue;
      edit.changes.set(target, result.outline);
      report.set(target, { degrees: (Math.abs(result.turn) * 180) / Math.PI, max: result.max });
    } catch (e) {
      throw new Error(target + ' · ' + (e instanceof Error ? e.message : String(e)));
    }
  }
  if (!report.size) throw new Error('The selected links are already tangent.');
  checkMarkEdit(edit);
  return { ...edit, smoothing: report };
}

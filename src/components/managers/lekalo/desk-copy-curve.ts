import { v4 as uuid } from 'uuid';
import { dist, pointAt } from 'lib/grade-map/geom';
import type { ShirtPoint as Point } from './fixture';
import { pairedRun } from './hand-pair';
import { direction, minus, plus, scale, dot, linePath } from './hand-geometry';
import { trial, type Trial } from './desk-fit';
import type { DeskState } from './contour-session';
import { protectCorrection, type Protection } from './desk-protect';
import { planSeamWalk } from './seam-walk';

const perp = (v: Point) => ({ x: -v.y, y: v.x });
// The chord is pinned at both ends. Work in sewing order, then return
// samples in the recipient's material order with the original stations intact.
export function copyProfile(
  from: readonly Point[],
  to: readonly Point[],
  mirror: boolean,
  flip: boolean,
) {
  const source = linePath(flip ? [...from].reverse() : from),
    target = linePath(to);
  const a = source.pts[0]!,
    b = target.pts[0]!,
    c = source.pts.at(-1)!,
    d = target.pts.at(-1)!;
  if (Math.min(dist(a, c), dist(b, d)) < 1) throw Error('Pick two open edges.');
  const u = direction(minus(c, a)),
    v = direction(minus(d, b)),
    ratio = dist(b, d) / dist(a, c);
  const sourceMm = [...target.cum];
  for (const s of source.cum) {
    const at = (s * target.total) / source.total;
    if (sourceMm.every((n) => Math.abs(n - at) > 0.01)) sourceMm.push(at);
  }
  sourceMm.sort((a, b) => a - b);
  const points = sourceMm.map((s) => {
    const p = minus(pointAt(source, (s * source.total) / target.total), a);
    return plus(
      b,
      plus(
        scale(v, ratio * dot(p, u)),
        scale(perp(v), ratio * dot(p, perp(u)) * (mirror ? -1 : 1)),
      ),
    );
  });
  if (points.every((p, i) => dist(p, pointAt(target, sourceMm[i]!)) < 0.005))
    throw Error('The edges already have the same shape.');
  return { points, sourceMm };
}

export function previewCopy(
  state: DeskState,
  seamId: string,
  from: string,
  mirror: boolean,
  protect: Protection,
): Trial {
  const f = state.plan.candidate;
  const pair = pairedRun(f, seamId, from);
  if (!pair || !pair.a.sewing || !pair.b.sewing)
    throw Error('Choose a pair of editable stitch lines.');
  const { a, b } = pair;
  const seam = f.seams.find((v) => v.id === seamId)!;
  const before = planSeamWalk(f, seam);
  if (before.status !== 'ready' || before.staleEase) throw Error('Check the notch pairs first.');
  const edit = copyProfile(a.path.pts, b.path.pts, mirror, a.reverse !== b.reverse);
  const title = (mirror ? 'Mirror' : 'Copy') + ' curve · ' + seam.name;
  const next = trial(
    state,
    [
      {
        pieceId: b.pieceId,
        operation: {
          kind: 'reshape',
          sewing: true,
          start: b.start,
          end: b.end,
          lo: 0,
          hi: b.path.total,
          seed: uuid(),
          ...edit,
        },
      },
    ],
    title.slice(0, 160),
  );
  protectCorrection(state.plan, next.plan, protect);
  const candidate = next.plan.candidate,
    updated = candidate.seams.find((v) => v.id === seamId);
  const check = updated && planSeamWalk(candidate, updated);
  if (
    !check ||
    check.status !== 'ready' ||
    check.staleEase ||
    before.sections.length !== check.sections.length ||
    before.sections.some((v, i) => v.key !== check.sections[i]?.key)
  )
    throw Error('The new curve would change a notch pair.');
  const result = pairedRun(candidate, seamId, from);
  if (
    !result ||
    result.a.path.pts.length !== a.path.pts.length ||
    a.path.pts.some((v, i) => dist(v, result.a.path.pts[i]!) > 0.01)
  )
    throw Error('A link would also change the source curve.');
  return {
    title,
    description: 'Stitch length',
    next,
    before: b.path.total,
    after: result.b.path.total,
    spans: [],
    seam: seamId,
  };
}

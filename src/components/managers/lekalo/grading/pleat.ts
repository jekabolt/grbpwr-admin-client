import type { GradeArtwork, ShirtPoint } from '../fixture';
import { foldCloth, pleatClothFolds, resolveFoldAxis, usableFoldLine } from '../cloth-fold';
import { dist, lerp } from 'lib/grade-map/geom';
import type { MarkRule } from './document';
import { moveInternal } from './internal';

type Internal = NonNullable<GradeArtwork['features']>['internal'];
type Bundle = NonNullable<NonNullable<MarkRule['from']['line']>['group']>;
function count(label?: string) {
  switch (label) {
    case 'pleat:box':
    case 'pleat:inverted':
      return 5;
    case 'pleat:knife-right':
    case 'pleat:knife-left':
      return 3;
    default:
      return 0;
  }
}
// The fullness tool writes an ordered group, with the return as the
// last line. Do not select or replace a single crease from the group.
export function pleatGroup(lines: Internal, index: number) {
  const label = lines[index]?.label,
    n = count(label);
  if (!n) return;
  const ids = lines.flatMap((m, i) => (m.label === label ? [i] : []));
  if (ids.length % n !== 0) return;
  const first = Math.floor(ids.indexOf(index) / n) * n;
  const group = ids.slice(first, first + n).map((i) => ({ index: i, points: lines[i].pts }));
  if (
    group.some(
      (g) =>
        lines[g.index].closed ||
        !usableFoldLine(g.points) ||
        lines[g.index].authoredQuadratic ||
        lines[g.index].authoredTurnAllowance,
    )
  )
    return;
  return group;
}
function middle(points: ShirtPoint[]) {
  return lerp(points[0], points.at(-1)!, 0.5);
}
export function pleatFrame(group: Bundle) {
  const center = group[Math.floor(group.length / 2)].points;
  const p = middle(center);
  const a = center[0],
    b = center.at(-1)!;
  const down = { x: (b.x - a.x) / dist(a, b), y: (b.y - a.y) / dist(a, b) };
  const normal = { x: down.y, y: -down.x };
  const cross = (v: ShirtPoint) => (v.x - p.x) * normal.x + (v.y - p.y) * normal.y;
  const offsets = group.map((g) => cross(middle(g.points)));
  const span = offsets.at(-1)! - offsets[0];
  const valid = group.every(
    ({ points }, i) =>
      points.every((q) => Math.abs(cross(q) - offsets[i]) < 0.1) &&
      (!i || Math.sign(span) * (offsets[i] - offsets[i - 1]) > 0.01),
  );
  return { center: p, span: Math.abs(span), valid, normal, down, offsets };
}
export function gradePleat(
  pieceId: string,
  rule: MarkRule,
  at: ShirtPoint,
  cut: readonly ShirtPoint[],
) {
  const { group, label } = rule.from.line!;
  const settings = rule.pleat;
  if (!settings || !group || count(label) !== group.length)
    throw new Error('Review the complete pleat.');
  const frame = pleatFrame(group);
  if (
    !frame.valid ||
    !Number.isFinite(settings.span) ||
    settings.span <= 0 ||
    !Number.isFinite(settings.angle)
  )
    throw new Error('Check the pleat order, width and angle.');
  const scale = settings.span / frame.span;
  const radians = ((settings.angle % 360) * Math.PI) / 180,
    cos = Math.cos(radians),
    sin = Math.sin(radians);
  const rotate = (x: number, y: number) => ({
    x: at.x + x * cos - y * sin,
    y: at.y + x * sin + y * cos,
  });
  const paths = group.map(({ points }, i) => {
    const shift = frame.offsets[i] * (scale - 1);
    const mapped = points.map((p) =>
      rotate(
        p.x - frame.center.x + frame.normal.x * shift,
        p.y - frame.center.y + frame.normal.y * shift,
      ),
    );
    if (!settings.extend) {
      moveInternal({ points: mapped, closed: false }, mapped[0], cut, {
        pivot: 'first',
        angle: 0,
        x: 1,
        y: 1,
      });
      return mapped;
    }
    const a = mapped[0],
      b = mapped.at(-1)!,
      mid = middle(mapped),
      length = dist(a, b);
    const half = 1.01 / length;
    const axis = resolveFoldAxis([lerp(mid, a, 2 * half), lerp(mid, b, 2 * half)], cut);
    if (!axis) throw new Error('Pleat line ' + (i + 1) + ' does not cross a connected cut span.');
    return [...axis.path];
  });
  if (!pleatFrame(paths.map((points, index) => ({ index, points }))).valid)
    throw new Error('Pleat lines would cross.');
  const folds = pleatClothFolds(
    pieceId,
    paths.map((pts) => ({ pts, label })),
  );
  if (folds.length !== paths.length - 1) throw new Error('Review pleat folds.');
  if (folds.some((f) => !resolveFoldAxis(f.path, cut)))
    throw new Error('Keep each crease on a connected span.');
  const pose = foldCloth(folds, cut);
  // Include the intersections with the actual rim. Folding just the existing
  // corners would omit the return and the crease from long straight edges.
  const axes = folds.map((f) => resolveFoldAxis(f.path, cut)!.path);
  const ends = axes.flat();
  const creases = axes.map((axis) =>
    axis.map((p) => {
      const [x, y] = pose(p);
      return { x, y };
    }),
  );
  const closed = cut.flatMap((a, i) => {
    const b = cut[(i + 1) % cut.length],
      length = dist(a, b);
    const edge = ends
      .filter(
        (p) =>
          dist(p, a) > 1e-6 &&
          dist(p, b) > 1e-6 &&
          Math.abs(dist(a, p) + dist(p, b) - length) < 1e-7,
      )
      .sort((u, v) => dist(a, u) - dist(a, v));
    return [a, ...edge].map((p) => {
      const [x, y] = pose(p);
      return { x, y };
    });
  });
  return { paths, folds, closed, creases };
}

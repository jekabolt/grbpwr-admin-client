import { dist, signedArea, pathOf, pointAt } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import type { GradeScene } from './view';
import type { gradeFrontLabels } from './front-landmarks';
import { correspondingRuns } from './inspection-hints';

type Path = readonly ShirtPoint[];
type Route = { name: string; cut: Path; sewing?: Path };
export type RulerOrigin = {
  id: string;
  name: string;
  before: Route;
  after: Route;
  preferred: 'before' | 'after';
};

// A corner is named by its two confirmed runs. Neither winding nor the first
// DXF station tells us which direction goes from the shoulder to the armhole.
const corners = [
  ['Shoulder tip', 'Armhole', 'Shoulder'],
  ['Underarm', 'Armhole', 'Side cut'],
  ['Neck point', 'Neckline', 'Shoulder'],
  ['Side hem', 'Side cut', 'Hem'],
  ['Front hem', 'Hem', 'Front edge'],
  ['Front neck', 'Neckline', 'Front edge'],
  ['Front underarm', 'Sleeve cap', 'Front edge'],
  ['Back underarm', 'Sleeve cap', 'Back edge'],
  ['Front sleeve hem', 'Sleeve hem', 'Front edge'],
  ['Back sleeve hem', 'Sleeve hem', 'Back edge'],
];

// Name the two falloff distances by the pattern edges they affect. Walk in
// the displayed ring's order, independent of both grade and ruler direction.
export function cornerRange(
  corner: string,
  route: string,
  vertices: readonly { pointMm: ShirtPoint }[],
  index: number,
  next: ShirtPoint | undefined,
) {
  const pair = corners.find(([name]) => name === corner);
  if (!pair || !next || !vertices[index] || vertices.length < 3) return;
  const other = pair[1] === route ? pair[2] : pair[2] === route ? pair[1] : undefined;
  if (!other) return;
  const near = (step: number) =>
    dist(vertices[(index + step + vertices.length) % vertices.length]!.pointMm, next) < 1e-6;
  if (near(1) === near(-1)) return;
  return near(1) ? { before: other, after: route } : { before: route, after: other };
}

export function frontRulerOrigins(
  scene: GradeScene,
  size: string,
  labels: ReturnType<typeof gradeFrontLabels>,
  sewing?: Path,
): RulerOrigin[] {
  const ring = scene.rows.get(size)?.ring;
  if (!ring || !labels) return [];
  const reversed = signedArea(ring.outline) * signedArea(scene.base.outline) < 0;
  const pairs = sewing && correspondingRuns(ring.outline, sewing);
  const routes = new Map<string, Route>();
  for (const [cut, name] of labels.names) {
    const paired = pairs?.find(([run]) => run[0] === cut[0] && run.at(-1) === cut.at(-1));
    routes.set(name, { name, cut, sewing: paired?.[1] });
  }
  const reverse = (route: Route) => ({
    ...route,
    cut: [...route.cut].reverse(),
    sewing: route.sewing?.slice().reverse(),
  });
  return corners.flatMap(([name, preferred, other]) => {
    const a = routes.get(preferred),
      b = routes.get(other);
    if (!a || !b) return [];
    const forward = a.cut[0] === b.cut.at(-1);
    if (!forward && b.cut[0] !== a.cut.at(-1)) return [];
    const from = forward ? a.cut[0] : b.cut[0];
    const ids = [...ring.anchors].filter(([, at]) => at === from);
    if (ids.length !== 1) return [];
    const incoming = reverse(forward ? b : a),
      outgoing = forward ? a : b;
    if (incoming.sewing && outgoing.sewing && dist(incoming.sewing[0], outgoing.sewing[0]) > 0.001)
      return [];
    return [
      {
        id: ids[0][0],
        name,
        before: reversed ? outgoing : incoming,
        after: reversed ? incoming : outgoing,
        preferred: forward !== reversed ? ('after' as const) : ('before' as const),
      },
    ];
  });
}

export function alongRun(points: Path, mm: number) {
  const path = pathOf(points, false);
  if (!path || !Number.isFinite(mm) || mm <= 0) throw new Error('Enter a positive distance.');
  if (mm > path.total + 1e-8)
    throw new Error('This edge ends at ' + Number(path.total.toFixed(2)) + ' mm.');
  const at = pointAt(path, mm);
  return { at, points: [...path.pts.filter((_, i) => path.cum[i] < mm - 1e-8), at] };
}

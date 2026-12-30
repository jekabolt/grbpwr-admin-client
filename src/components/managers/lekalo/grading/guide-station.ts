import { pathOf, project, type Path } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';

// Two equally near legs must not silently pick the first one. A shared
// vertex is fine when both segments describe the same station on the path.
export function uniqueStation(path: Path, at: ShirtPoint) {
  const { s, d } = project(path, at);
  for (let i = 1; i < path.pts.length; i++) {
    const leg = pathOf([path.pts[i - 1], path.pts[i]], false);
    if (!leg) continue;
    const pick = project(leg, at);
    if (Math.abs(pick.d - d) < 1e-6 && Math.abs(path.cum[i - 1] + pick.s - s) > 1e-5)
      throw Error('Two positions are equally close. Choose another line.');
  }
  return { s, d };
}

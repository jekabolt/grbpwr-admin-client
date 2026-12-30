import { dist } from 'lib/grade-map/geom';
import { AUTHORED_NOTCH_STROKES } from 'lib/pattern-import/manifest/authored-notches';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import type { GradeArtwork, ShirtPoint } from '../fixture';
import type { AllowanceRule } from './allowance-rule';
import { allowanceRuns } from './allowance-runs';

type Positions = readonly ShirtPoint[];
type Notches = NonNullable<GradeArtwork['features']>['notches'];
type Origins = NonNullable<AllowanceRule['notchOrigins']>;
type Stroke = { seg: readonly [ShirtPoint, ShirtPoint] };
const epsilon = 1e-6;
const changed = 'The notches changed. Check all strokes of the notch together.';

export function notchSources(notches: Notches): Origins {
  return notches.map(({ at, seg, depthMm, markId, authoredGroup }) => ({
    at,
    tip: seg[1],
    depthMm,
    markId,
    ...(authoredGroup && { group: { ...authoredGroup } }),
  }));
}

// Each member keeps its own sewing contact. A group can move as one only
// when moving all contacts preserves the original stroke offsets.
export function checkNotchGroups(
  origins: Origins,
  targets: Positions,
  cut: Positions,
  stations: Positions,
  sewing: Positions,
) {
  if (!origins.some((o) => o.group)) return;
  const seen = new Set<string>();
  const edgeOf = (path: Positions) => {
    const runs = allowanceRuns(path).edges;
    return (at: ShirtPoint) => {
      const { seg, d } = closestOnPolyline(at, path, true);
      return d <= epsilon ? runs.find((r) => r.segmentIndices.includes(seg)) : undefined;
    };
  };
  const cutEdge = edgeOf(cut),
    seamEdge = edgeOf(sewing);
  for (let i = 0; i < origins.length; i++) {
    const first = origins[i],
      group = first.group;
    if (!group) continue;
    const { shape, groupId } = group;
    const count = AUTHORED_NOTCH_STROKES[shape];
    if (!groupId || seen.has(groupId) || !count || i + count > origins.length) throw Error(changed);
    seen.add(groupId);
    const edge = cutEdge(targets[i]),
      seam = seamEdge(stations[i]);
    if (!edge || !seam) throw Error(changed);
    for (let j = 0; j < count; j++) {
      const k = i + j,
        n = origins[k];
      if (n.group?.groupId !== groupId || n.group.shape !== shape || n.group.index !== j)
        throw Error(changed);
      if (n.reviewed)
        throw Error('A stroke could move to a different stitching point. Try another width.');
      if (cutEdge(targets[k]) !== edge || seamEdge(stations[k]) !== seam)
        throw Error('The notch crosses a corner. Keep all its strokes on one edge.');
      if (
        Math.hypot(
          targets[k].x - targets[i].x - (n.at.x - first.at.x),
          targets[k].y - targets[i].y - (n.at.y - first.at.y),
        ) > epsilon
      )
        throw Error(changed);
      for (let a = i; a < k; a++) {
        const sharedTip = dist(n.tip, origins[a].tip) <= epsilon;
        if (shape === 'v' && !sharedTip)
          throw Error('The V-notch changed. Join both strokes at one tip.');
        if (
          dist(n.at, origins[a].at) <= epsilon ||
          dist(stations[k], stations[a]) <= epsilon ||
          (shape !== 'v' && sharedTip)
        )
          throw Error(changed);
      }
    }
    i += count - 1;
  }
}

function centre(points: Positions) {
  if (points.length === 1) return points[0];
  return points.reduce((p, q) => ({ x: p.x + q.x / points.length, y: p.y + q.y / points.length }), {
    x: 0,
    y: 0,
  });
}

export function notchTrace(
  before: readonly Stroke[],
  targets: Positions,
  shape?: NonNullable<Origins[number]['group']>['shape'],
) {
  if (!before.some((s, i) => dist(s.seg[0], targets[i]) > epsilon)) return;
  const strokes = before.map((s) => s.seg);
  const at = centre(strokes.map((s) => s[0])),
    after = centre(targets);
  return { kind: 'notches' as const, strokes, shape, at, after, measured: [at, after] };
}

export function notchChanges(notches: Notches, targets?: Positions, replaced = new Set<number>()) {
  const shifted: NonNullable<ReturnType<typeof notchTrace>>[] = [];
  let kept = 0;
  for (let i = 0; i < notches.length; ) {
    const group = notches[i].authoredGroup;
    const next = i + (group ? AUTHORED_NOTCH_STROKES[group.shape] : 1);
    // The visible rule supplies its own trace. The underlying imported
    // geometry still travels with the cut in case the rule is removed.
    if (!replaced.has(i)) {
      const trace =
        targets && notchTrace(notches.slice(i, next), targets.slice(i, next), group?.shape);
      if (trace) shifted.push(trace);
      else kept++;
    }
    i = next;
  }
  return { shifted, kept };
}

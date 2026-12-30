import { edgeRunsOf } from 'lib/fusing-dxf/edge-runs';
import { polylineLength } from 'lib/pattern-import/write/geom';
import type { ShirtPoint } from '../fixture';
import { allowanceLayout, type AllowanceProfile } from '../seam-allowance';
import { hintCorners } from './hint-runs';

type Ring = readonly ShirtPoint[];
export const allowanceVertices = (ring: Ring) =>
  ring.map((pointMm, i) => ({ pointMm, vertexId: 'stitch:' + i }));

// Locate real turns without one-grid-cell jogs, but keep the original
// endpoints, station IDs, chord lengths and corner tangents for the profile.
export function allowanceRuns(points: Ring, stored?: AllowanceProfile) {
  const full = allowanceLayout(allowanceVertices(points));
  const samples = hintCorners(points);
  if (samples.length === points.length || samples.length < 3) return full;
  const turns = edgeRunsOf(samples);
  if (turns.length < 2) return full;
  const starts = turns.map((r) => r.points[0].source);
  const corners = starts.map((i) => full.corners.find((c) => c.index === i));
  if (corners.some((c) => !c)) return full;
  const edges = starts.map((start, index) => {
    const stop = starts[(index + 1) % starts.length];
    const segmentIndices: number[] = [];
    for (let i = start; i !== stop; i = (i + 1) % points.length) segmentIndices.push(i);
    const path = [...segmentIndices, stop].map((i) => ({
      ...points[i],
      vertexId: full.vertices[i].vertexId,
    }));
    return {
      ...corners[index]!.after,
      index,
      segmentIndices,
      points: path,
      length: polylineLength(path, false),
      to: full.vertices[stop].vertexId,
    };
  });
  // Keep older explicit split widths editable.
  if (
    stored?.edges.some((e) => !edges.some((r) => e.from === r.from && e.to === r.to)) ||
    stored?.corners.some((c) => !edges.some((r) => r.from === c.at))
  )
    return full;
  return {
    ...full,
    edges,
    corners: corners.map((corner, i) => ({
      ...corner!,
      before: edges.at(i - 1)!,
      after: edges[i],
    })),
  };
}

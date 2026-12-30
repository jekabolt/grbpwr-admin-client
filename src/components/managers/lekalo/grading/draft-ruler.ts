import { dist, pathOf } from 'lib/grade-map/geom';
import type { DeskState, GradeOrigin } from '../contour-session';
import { notchCutSpan, notchStitchSpan } from '../pattern-marks';
import { shirtConstructionFeatures, shirtStitchingContour } from '../sewing';
import { readPieceGrading } from './operations';
import { gradeScene } from './view';
import { gradeFrontLabels } from './front-landmarks';
import { alongRun, frontRulerOrigins } from './front-ruler';
import { contourRuler } from './contour-ruler';
import { edgeLengthSpan } from '../edge-length';
import { locateOnRun } from '../contour-relative';

// Resolve names and direction on the bound source. Measure on the current draft.
// A moved corner no longer coincides with the source grade point.
export function draftRuler(state: DeskState, origin: GradeOrigin) {
  const { base, geometry } = state.root;
  const { pieceId, projectSize: size } = origin;
  const reading = origin.view.ruler;
  if (!base || !geometry || !reading || size !== origin.size) return;
  const candidate = state.plan.candidate;
  const piece = candidate.pieces.find((p) => p.pieceId === pieceId);
  if (!piece || candidate.projection.sizeToken !== size) return;
  try {
    const model = readPieceGrading(base, geometry, pieceId);
    if (model.rings.get(size)?.bindings.get(origin.point) !== origin.vertex) return;
    const scene = gradeScene(model);
    const origins = frontRulerOrigins(
      scene,
      size,
      gradeFrontLabels(scene, size),
      shirtStitchingContour(state.source, pieceId),
    );
    const start = origins.find((o) => o.id === origin.point);
    if (!start) return;
    const route = start[reading.side];
    const path = reading.stitching ? route.sewing : route.cut;
    if (!path) return;
    // The new distance may exceed the old line length after an extension.
    const sample = Math.min(reading.mm, (pathOf(path, false)?.total ?? 0) / 2);
    const source = contourRuler(
      model,
      state.source,
      size,
      origins,
      start,
      { ...reading, mm: sample },
      alongRun(path, sample).at,
    );
    const edges: [string, string] = [source.start.vertex, source.end.vertex];
    const vertices = piece.contours[0].vertices;
    const stations = edgeLengthSpan(vertices, ...edges);
    if (
      !stations ||
      stations.length !== source.ids.length ||
      stations.some((v, i) => v.vertexId !== source.ids[i])
    )
      return;
    const cut = notchCutSpan(candidate, piece, edges);
    const sewing = notchStitchSpan(candidate, piece, edges);
    const stitch = sewing ? pathOf(sewing, false) ?? undefined : undefined;
    const arc = reading.stitching ? stitch : cut && pathOf(cut, false);
    if (!arc) return;
    const location = locateOnRun(vertices, stations, arc, source.fromEnd, reading.mm);
    const line = {
      ...source,
      reading,
      stitch,
      notchAt: location?.precise ? location.cut : undefined,
      notchMiss: location?.miss ?? 0,
    };
    const last = state.past.findLast(
      (s) =>
        s.pieceId === pieceId &&
        'operation' in s &&
        (s.operation.kind === 'notch' || s.operation.kind === 'revise-notch') &&
        s.operation.reference,
    );
    if (!last || !('operation' in last)) return { line };
    const op = last.operation;
    if ((op.kind !== 'notch' && op.kind !== 'revise-notch') || !op.reference) return;
    const { distance } = op.reference;
    if (
      op.reference.edges.some((key, i) => key !== edges[i]) ||
      (distance.from === 'end') !== source.fromEnd ||
      !!distance.stitching !== reading.stitching ||
      distance.mm !== reading.mm
    )
      return;
    const hits = shirtConstructionFeatures(candidate, pieceId)?.notches.filter(
      (n) => n.markId === op.id,
    );
    if (hits?.length !== 1 || !line.notchAt || dist(hits[0].at, line.notchAt) > 1e-5) return;
    const trace = alongRun(source.fromEnd ? [...arc.pts].reverse() : arc.pts, reading.mm).points;
    return {
      line,
      id: op.id,
      measurement: { trace, reading, start: start.name, name: route.name },
    };
  } catch {
    // Ambiguous or missing anchors must never fall back to a nearest edge.
    return;
  }
}

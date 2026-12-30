import { dist } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import { contourMove, type Station } from '../contour-geometry';
import { stitchStations } from '../contour-stitch';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { shirtHasUnverifiedStitchContour, shirtConstructionFeatures } from '../sewing';
import { offsetChords } from './allowance-edge-offset';
import { correspondingRuns } from './hint-runs';
import { assertGradeOutline } from './contour';
import { inside, staysInside } from './containment';
import { ringStrictlyInside } from '../vendor/lib/fusing-dxf/spline';

type Edge = { start: string; end: string };
const review = 'Check both ends of this edge on the cut and stitching.';

export function allowanceOnRun(
  vertices: readonly Station[],
  sewing: readonly ShirtPoint[],
  { start, end }: Edge,
) {
  const cut = vertices.map((v) => v.pointMm);
  const pairs = correspondingRuns(cut, sewing)?.filter(
    ([c]) =>
      vertices[cut.indexOf(c[0])]?.vertexId === start &&
      vertices[cut.indexOf(c.at(-1)!)]?.vertexId === end,
  );
  if (pairs?.length !== 1 || start === end) throw Error(review);
  const [before, stitch] = pairs[0];
  const indices = before.map((p) => cut.indexOf(p));
  if (indices.some((i, j) => i < 0 || i !== (indices[0] + j) % cut.length)) throw Error(review);
  const samples = stitch.flatMap((p, i) =>
    i ? [{ x: (p.x + stitch[i - 1].x) / 2, y: (p.y + stitch[i - 1].y) / 2 }, p] : [p],
  );
  const measure = (edge: readonly ShirtPoint[]) =>
    samples.map((p) => closestOnPolyline(p, edge, false).d);
  const widths = measure(before);
  const range = (values: number[]) => ({ min: Math.min(...values), max: Math.max(...values) });
  return {
    before,
    stitch,
    current: range(widths),
    change(delta: number) {
      if (!Number.isFinite(delta) || Math.abs(delta) < 0.01 || Math.abs(delta) > 100)
        throw Error('Enter a change between 0.01 and 100 mm.');
      if (widths.some((w) => w + delta <= 0 || w + delta > 100.001))
        throw Error('Keep the allowance above 0 and up to 100 mm along the entire edge.');
      const steps = new Map(indices.slice(0, -1).map((i) => [i, delta]));
      const outline = offsetChords(cut, sewing, steps, [{ indices, delta }]);
      assertGradeOutline(outline, cut);
      const after = indices.map((i) => outline[i]);
      const actual = measure(after);
      // Verify the difference at every station. A curved DXF edge can have
      // varying widths even when the nominal allowance is a round number.
      if (actual.some((w, i) => Math.abs(w - widths[i] - delta) > 0.05))
        throw Error('The width would change unevenly. Try a smaller amount.');
      const move = contourMove(
        indices.map((i) => ({
          vertexId: vertices[i].vertexId,
          dx: outline[i].x - cut[i].x,
          dy: outline[i].y - cut[i].y,
        })),
      );
      return {
        move: { ...move, allowanceOnly: true as const },
        after,
        outline,
        result: range(actual),
      };
    },
  };
}

export function workingAllowance(fixture: ShirtFixture, id: string, edge: Edge) {
  const piece = fixture.pieces.find((p) => p.pieceId === id);
  const stations = piece && stitchStations(fixture, piece);
  if (
    !piece ||
    !stations ||
    shirtHasUnverifiedStitchContour(fixture, id) ||
    fixture.authoredAllowances?.has(id) ||
    fixture.authoredFinishes?.has(id) ||
    fixture.authoredDartCuts?.has(id) ||
    fixture.authoredDarts?.some((d) => d.dart.pieceId === id)
  )
    throw Error(review);
  const vertices = piece.contours[0].vertices;
  const sewing = stations.map((v) => v.pointMm);
  const run = allowanceOnRun(vertices, sewing, edge);
  return {
    ...run,
    change(delta: number) {
      const result = run.change(delta);
      if (delta >= 0) return result;
      const before = vertices.map((v) => v.pointMm);
      const after = result.outline;
      const lost = (p: ShirtPoint) => inside(p, before) && !inside(p, after);
      const clipped = (p: ShirtPoint, q: ShirtPoint) =>
        staysInside(p, q, before) && !staysInside(p, q, after);
      const f = shirtConstructionFeatures(fixture, id);
      if (
        f &&
        (f.drills.some((d) => lost(d.at)) ||
          f.pointMarks?.some((d) => lost(d.at)) ||
          [f.grain, f.fold, ...(f.savedFoldAxes ?? [])].some((a) => a && clipped(a.a, a.b)) ||
          f.internal.some((l) =>
            l.pts.some((p, i, v) => lost(p) || ((i > 0 || l.closed) && clipped(v.at(i - 1)!, p))),
          ))
      )
        throw Error(
          'This width would cut through a mark or internal line. Increase the allowance.',
        );
      if (
        fixture.tableProjection.pieces
          .find((p) => p.pieceId === id)
          ?.contours.some(
            (c) =>
              c.role === 'hole' &&
              !ringStrictlyInside(
                c.vertices.map((v) => v.pointMm),
                after,
              ),
          )
      )
        throw Error('This width would cross a cut-out. Increase the allowance.');
      return result;
    },
    verify(candidate: ShirtFixture, outline: ShirtPoint[]) {
      const saved = candidate.pieces.find((p) => p.pieceId === id);
      const cut = saved?.contours[0].vertices;
      const stitch = saved && stitchStations(candidate, saved);
      if (
        !cut ||
        cut.length !== vertices.length ||
        cut.some(
          (v, i) => v.vertexId !== vertices[i].vertexId || dist(v.pointMm, outline[i]) > 1e-6,
        ) ||
        !stitch ||
        stitch.length !== stations.length ||
        stitch.some(
          (v, i) => v.vertexId !== stations[i].vertexId || dist(v.pointMm, sewing[i]) > 1e-6,
        )
      )
        throw Error(
          'A seam lock or linked piece changed the preview. Check the edge before applying.',
        );
    },
  };
}

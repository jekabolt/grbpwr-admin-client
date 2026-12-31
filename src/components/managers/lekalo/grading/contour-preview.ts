import { signedArea } from 'lib/grade-map/geom';
import { appendContourMove, moveStations, type Reach } from '../contour-geometry';
import { offsetRun } from '../contour-relative';
import { materialMotion, stitchStations } from '../contour-stitch';
import type { ShirtFixture } from '../fixture';
import { shirtPieceDimensions } from '../piece-edits';
import { evaluateShirtPom, shirtChestPom } from '../points-of-measure';
import { shirtStitchingContour } from '../sewing';
import { checkShirtSize, type readShirtSizeState } from '../size-range';
import { applyWorkspacePattern, assertPatternOutline } from '../workspace-pieces';
import { localFittingCuts } from './fitting';
import { checkFitLandmarks } from './fit-landmarks';
import { preserveGradeDrawing } from './internal-frame';
import { placeDrawing, type EdgePosition } from './edge-position';
import { seamChanges } from './seam-report';

type Document = ReturnType<typeof readShirtSizeState>;
type Request = {
  size: string;
  piece: string;
  line: 'stitch' | 'cut';
  vertices: string[];
  mm: number;
  reach?: Reach;
  pointShift?: { x: number; y: number };
  positions?: EdgePosition[];
};
function points(fixture: ShirtFixture, id: string) {
  const piece = fixture.pieces.find((p) => p.pieceId === id);
  if (!piece) throw Error('Missing piece in this size.');
  return piece.contours[0].vertices.map((v) => v.pointMm);
}
function validate(before: ReturnType<typeof points>, after: ReturnType<typeof points>) {
  if (before.length !== after.length || signedArea(before) * signedArea(after) <= 0)
    throw Error('Contour direction or stations changed.');
  assertPatternOutline(after, before);
}

// An inspection copy always replays local edits against the same material
// source. Never replay a second time on the already edited, displayed cut.
export function previewContourOffset(doc: Document, request: Request) {
  const { fixture, raw, geometry, edits } = doc;
  const { size, piece: id, line, vertices, mm, reach = { before: 0, after: 0 } } = request;
  if (!size || fixture.projection.sizeToken !== size || raw.projection.sizeToken !== size)
    throw Error('Open the matching assembly first.');
  if (
    !Number.isFinite(mm) ||
    ![reach.before, reach.after].every((n) => Number.isFinite(n) && n >= 0)
  )
    throw Error('Check distance and blend lengths.');
  if (!mm) return;
  const conflicts = localFittingCuts(raw, geometry);
  if (conflicts.length) throw Error('Review independent cuts on ' + conflicts.join(', ') + '.');
  for (const state of [geometry, raw.gradingOrigin?.geometry]) {
    const sheet = state?.grading?.sheets.find((s) => s.pieceId === id);
    if (
      sheet &&
      (sheet.locked.includes(size) ||
        sheet.omitted?.includes(size) ||
        sheet.constant ||
        sheet.rows.some((r) => r.size !== size && r.sourceSize === size) ||
        sheet.heightGrid?.cells.some((c) => c.key === size))
    )
      throw Error('Check the size mapping and locks before changing this piece.');
  }
  const piece = fixture.pieces.find((p) => p.pieceId === id);
  if (!piece) throw Error('Missing piece in this size.');
  const stations = line === 'stitch' ? stitchStations(fixture, piece) : piece.contours[0].vertices;
  if (!stations) throw Error('No separate stitching line on this piece.');
  const start = stations.findIndex((v) => v.vertexId === vertices[0]);
  if (
    start < 0 ||
    (request.pointShift
      ? vertices.length !== 1 ||
        !Number.isFinite(request.pointShift.x + request.pointShift.y) ||
        Math.abs(Math.hypot(request.pointShift.x, request.pointShift.y) - Math.abs(mm)) > 1e-6
      : vertices.length < 2) ||
    vertices.length >= stations.length ||
    ![1, -1].some((step) =>
      vertices.every(
        (key, i) =>
          stations[(start + step * i + stations.length) % stations.length].vertexId === key,
      ),
    )
  )
    throw Error('Choose a continuous edge on this size.');
  if (request.pointShift && line === 'cut' && !stitchStations(fixture, piece))
    throw Error('A separate stitching line is needed to level the cut.');
  const shift = request.pointShift
    ? moveStations(stations, vertices, request.pointShift, reach)
    : offsetRun(stations, vertices, mm, reach);
  const move = materialMotion(fixture, id, shift);
  if (line === 'stitch' && !move.stitch?.offsets.length)
    throw Error('The stitching line is no longer linked.');
  const previous = edits[id] ?? {
    name: fixture.pieceDisplayNames.get(id) ?? fixture.panelLayout?.labels?.[id] ?? id,
    ...shirtPieceDimensions(piece),
    moves: [],
  };
  const next = { ...edits, [id]: appendContourMove(previous, move) };
  const base = applyWorkspacePattern(raw, geometry);
  // Only reframe explicit drawings. An absent drawing inherits the sample
  // turns and must stay absent when the edited size is saved.
  let marks = doc.marks;
  const result = doc.rebuild(
    base,
    next,
    marks.length || request.positions?.length
      ? (edited) => {
          marks = preserveGradeDrawing(fixture, edited, marks, []).marks;
          if (request.positions?.length) marks = placeDrawing(edited, marks, id, request.positions);
          return marks;
        }
      : undefined,
  );
  checkFitLandmarks(fixture, result, geometry.fitLandmarks);
  validate(points(fixture, id), points(result, id));
  const before = shirtStitchingContour(fixture, id);
  const after = shirtStitchingContour(result, id);
  if (before) {
    if (!after) throw Error('The stitching line was lost.');
    validate([...before], [...after]);
    if (
      line === 'cut' &&
      before.some((p, i) => Math.hypot(p.x - after[i].x, p.y - after[i].y) > 1e-6)
    )
      throw Error('Cut-only change moved the stitching line.');
  }
  const chest = shirtChestPom(fixture, doc.poms);
  const measures = [
    ...doc.poms,
    ...(chest && !doc.poms.some((p) => p.id === chest.id) ? [chest] : []),
  ]
    .filter((p) => !p.spatial && !p.torsoSection)
    .map((p) => ({
      id: p.id,
      before: evaluateShirtPom(fixture, p, size)?.mm,
      after: evaluateShirtPom(result, p, size)?.mm,
    }));
  const seams = seamChanges(checkShirtSize(result), checkShirtSize(fixture), []);
  return { size, fixture: result, edits: next, marks, seams, measures };
}

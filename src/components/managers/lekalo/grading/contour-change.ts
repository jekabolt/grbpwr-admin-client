import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture } from '../fixture';
import { shirtConstructionFeatures } from '../sewing';
import { saveWorkspaceBoundaries, type WorkspacePatternGeometry } from '../workspace-pieces';
import { assertGradeOutline } from './contour';
import { gradeRow, gradeSheetSchema, saveGradeSheet } from './document';
import { readPieceGrading } from './operations';
import { followCutControls } from './path-controls';
import { expandedBase } from './stations';

type Stations = Readonly<ShirtFixture['pieces'][number]['contours'][number]['vertices']>;

function moved(before: Stations, after: Stations) {
  if (before.length !== after.length || before.some((v, i) => v.vertexId !== after[i].vertexId))
    throw Error('Review the changed outline and its grading points before applying.');
  return before.some((v, i) => dist(v.pointMm, after[i].pointMm) > 1e-8);
}

// The editable piece alone can omit the stitch line and inner cut-outs.
// Check the projection too, before allowing the history entry to be written.
export function assertContourPreview(preview: ShirtFixture, result: ShirtFixture) {
  const saved = new Map(result.tableProjection.pieces.map((p) => [p.pieceId, p]));
  for (const piece of preview.tableProjection.pieces) {
    const other = saved.get(piece.pieceId);
    if (!other || other.contours.length !== piece.contours.length)
      throw Error('Review the boundaries of the edited piece before applying.');
    for (const line of piece.contours) {
      const match = other.contours.find(
        (c) => c.contourId === line.contourId && c.role === line.role,
      );
      if (!match || match.closed !== line.closed || moved(line.vertices, match.vertices))
        throw Error('Review the stitch line and inner contours before applying.');
    }
  }
}

// Commit a material edit once. The contour preview already includes smoothing,
// symmetry and seam locks. Never move the grade points a second time.
export function saveContourChange(
  base: ShirtFixture,
  state: WorkspacePatternGeometry,
  edited: ShirtFixture,
  pieceId: string,
) {
  const before = base.pieces.find((p) => p.pieceId === pieceId)?.contours[0].vertices;
  const after = edited.pieces.find((p) => p.pieceId === pieceId)?.contours[0].vertices;
  if (!before || !after) throw Error('Check the working piece before applying.');
  const changed = moved(before, after);
  const stitch = (f: ShirtFixture) =>
    f.tableProjection.pieces
      .find((p) => p.pieceId === pieceId)
      ?.contours.find((c) => c.role === 'sewing-boundary' && c.closed)?.vertices;
  const seam = stitch(base),
    nextSeam = stitch(edited);
  if (!!seam !== !!nextSeam) throw Error('Review the stitch line before applying.');
  const sewing = seam && nextSeam && moved(seam, nextSeam);
  if (!changed && !sewing) return state;
  const model = readPieceGrading(base, state, pieceId);
  let { sheet } = model;
  const size = sheet.projectSize ?? sheet.base;
  const ring = model.rings.get(size);
  if (!ring || model.stale.has(size) || model.stale.has(sheet.base))
    throw Error('Review the grading points on ' + pieceId + ' before moving this outline.');
  if (sheet.locked.includes(size)) throw Error('Unlock ' + size + ' before changing this contour.');
  if (sheet.constant) throw Error('Detach the fixed piece before changing its contour.');
  const actual = expandedBase(after, sheet.stations);
  const indices = new Map(actual.map((v, i) => [v.vertexId, i]));
  if (
    indices.size !== ring.vertices.length ||
    ring.vertices.some((id, i) => actual[i]?.vertexId !== id)
  )
    throw Error('Review the grading points after changing the outline.');
  if (changed) {
    assertGradeOutline(
      actual.map((v) => v.pointMm),
      ring.outline,
    );
    if (!sheet.rows.find((row) => row.size === size)?.original)
      sheet = gradeRow(sheet, size, { original: [...ring.outline] });
    const anchors = sheet.anchors.map((anchor) => ({
      ...anchor,
      links: anchor.links.map((link) => {
        if (link.size !== size) return link;
        const key = ring.bindings.get(anchor.id);
        const index = key ? indices.get(key) : undefined;
        if (index === undefined) throw Error('Review the grading point ' + anchor.id + '.');
        const at = actual[index].pointMm;
        return dist(at, link.at) <= 1e-8
          ? link
          : { ...link, index, at, vertexId: key, exception: true };
      }),
    }));
    state = saveGradeSheet(state, gradeSheetSchema.parse({ ...sheet, anchors }));
  }
  const write = (a: Stations, b: Stations, sewing: boolean) => {
    const vertices = a.map((v) => v.vertexId);
    const outline = a.map((v) => v.pointMm);
    const points = b.map((v) => v.pointMm);
    state = followCutControls(state, pieceId, { vertices, outline }, points, sewing);
    state = saveWorkspaceBoundaries(state, [
      {
        pieceId,
        role: sewing ? 'sewing-boundary' : 'cut-boundary',
        vertexIds: vertices,
        points,
        ...(!sewing && { features: shirtConstructionFeatures(edited, pieceId) }),
      },
    ]);
  };
  if (changed) write(before, after, false);
  if (sewing && seam && nextSeam) write(seam, nextSeam, true);
  return state;
}

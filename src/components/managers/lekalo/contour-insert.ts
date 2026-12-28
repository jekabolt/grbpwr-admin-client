import { v4 as uuidv4 } from 'uuid';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { dist } from 'lib/grade-map/geom';
import { appendContourMove, contourMove, type Offset } from './contour-geometry';
import { mapShirtPiece, type ShirtPieceEdit } from './piece-edits';
import {
  applyWorkspacePattern,
  editWorkspaceOutline,
  withWorkspaceBoundary,
  type WorkspacePatternGeometry,
} from './workspace-pieces';

type Piece = ShirtFixture['pieces'][number];
type Operation = { kind: 'split'; ratio: number } | { kind: 'smooth' };

// Only undo an added DXF station. Removing an imported source vertex would
// invalidate the source indices of the remaining outline and seam samples.
export function removeContourInsertion(
  state: WorkspacePatternGeometry,
  pieceId: string,
  id: string,
  edit: ShirtPieceEdit,
) {
  const all = state.outlineInsertions ?? [];
  if (!id.startsWith(pieceId + ':point:') || !all.some((p) => p.pieceId === pieceId && p.id === id))
    throw new Error('Only inserted points can be removed from an imported outline.');
  if (
    all.some((p) => p.startId === id || p.endId === id) ||
    edit.moves.some(
      (m) => m.vertexId === id || m.endVertexId === id || m.offsets?.some((o) => o.vertexId === id),
    ) ||
    state.boundaryEdits?.some((b) => b.pieceId === pieceId && b.role === 'cut-boundary')
  )
    throw new Error('Undo the dependent contour changes before removing this point.');
  return { ...state, outlineInsertions: all.filter((p) => p.id !== id) };
}

function mix(a: ShirtPoint, b: ShirtPoint, t: number) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// Insert in material coordinates. Compensate for earlier non-linear shape
// edits at the new stations, without moving the two ends of a split.
export function insertContourStations(
  source: ShirtFixture,
  base: ShirtFixture,
  state: WorkspacePatternGeometry,
  displayed: Piece,
  edit: ShirtPieceEdit,
  index: number,
  op: Operation,
) {
  const pieceId = displayed.pieceId;
  if (base.authoredLayers?.some((l) => l.sourceId === pieceId || l.pieceId === pieceId))
    throw new Error('Detach the layer before inserting contour points.');
  const original = base.pieces.find((p) => p.pieceId === pieceId)!;
  const ring = displayed.contours[0].vertices;
  const material = original.contours[0].vertices;
  if (
    !ring[index] ||
    material.length !== ring.length ||
    material.some((v, i) => v.vertexId !== ring[i]!.vertexId)
  )
    throw new Error('Select the source outline before changing its points.');
  const boundary = state.boundaryEdits?.find(
    (e) => e.pieceId === pieceId && e.role === 'cut-boundary',
  );
  const authored = state.pieces.find((p) => p.id === pieceId);
  let draft = authored;
  const ids = material.map((v) => v.vertexId);
  const points = material.map((v) => v.pointMm);
  const added = [...(state.outlineInsertions ?? [])];
  const targets = new Map<string, ShirtPoint>();
  function insert(startId: string, ratio: number, target: ShirtPoint) {
    const i = ids.indexOf(startId);
    if (i < 0 || !(ratio > 0 && ratio < 1)) throw new Error('Choose a position inside the edge.');
    const j = (i + 1) % ids.length;
    let id = pieceId + (op.kind === 'split' ? ':point:' : ':sample:') + uuidv4();
    if (boundary) {
      if (boundary.vertexIds.length !== material.length)
        throw new Error('Choose the source boundary.');
    } else if (draft) {
      draft = editWorkspaceOutline(draft, startId, 'split', original.sourceCenterMm, ratio);
      const updatedIds = [...draft.outlineVertexIds!];
      updatedIds[i + 1] = id;
      draft = { ...draft, outlineVertexIds: updatedIds };
    } else {
      if (added.length >= 1024)
        throw new Error('This project has reached its limit of inserted DXF points.');
      added.push({ pieceId, startId, endId: ids[j]!, ratio, id });
    }
    const p = mix(points[i]!, points[j]!, ratio);
    ids.splice(i + 1, 0, id);
    points.splice(i + 1, 0, p);
    targets.set(id, target);
    return id;
  }
  const v = ring[index]!,
    next = ring[(index + 1) % ring.length]!;
  if (op.kind === 'split') insert(v.vertexId, op.ratio, mix(v.pointMm, next.pointMm, op.ratio));
  else {
    const prev = ring[(index + ring.length - 1) % ring.length]!;
    const l = dist(prev.pointMm, v.pointMm),
      r = dist(v.pointMm, next.pointMm);
    const reach = Math.min(12, l * 0.4, r * 0.4);
    if (reach < 0.5) throw new Error('Select a corner with more space on both sides.');
    const a = mix(v.pointMm, prev.pointMm, reach / l),
      b = mix(v.pointMm, next.pointMm, reach / r);
    const curve = (t: number) => mix(mix(a, v.pointMm, t), mix(v.pointMm, b, t), t);
    // Keep the original corner ID at the midpoint for linked marks and seams.
    let start = insert(prev.vertexId, 1 - reach / l, a);
    for (let i = 1; i < 5; i++) start = insert(start, 1 / (6 - i), curve(i / 10));
    targets.set(v.vertexId, curve(0.5));
    start = v.vertexId;
    for (let i = 1; i <= 5; i++)
      start = insert(start, reach / (5 * r - (i - 1) * reach), curve(0.5 + i / 10));
  }
  const nextState = boundary
    ? withWorkspaceBoundary(state, base, { ...boundary, points, vertexIds: ids })
    : draft
      ? { ...state, pieces: state.pieces.map((p) => (p.id === pieceId ? draft! : p)) }
      : { ...state, outlineInsertions: added };
  const piece = applyWorkspacePattern(source, nextState).pieces.find((p) => p.pieceId === pieceId)!;
  const project = mapShirtPiece(piece, edit);
  const offsets: Offset[] = [];
  for (const [vertexId, to] of targets) {
    const station = piece.contours[0].vertices.find((v) => v.vertexId === vertexId);
    if (!station) throw new Error('The contour could not retain the inserted point.');
    const from = project(station.pointMm);
    if (dist(from, to) > 1e-7) offsets.push({ vertexId, dx: to.x - from.x, dy: to.y - from.y });
  }
  return {
    nextState,
    edit: offsets.length ? appendContourMove(edit, contourMove(offsets)) : edit,
    targets,
  };
}

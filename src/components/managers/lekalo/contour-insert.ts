import { v4 as uuidv4 } from 'uuid';
import { sampleNodes } from './desk-path';
import { shapeStations, type ShapeEdit } from './hand-geometry';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { footOnSegment } from 'lib/pattern-import/semantics/geom';
import { dist } from 'lib/grade-map/geom';
import { appendContourMove, contourMove, type Offset } from './contour-geometry';
import { materialMotion, stitchPiece } from './contour-stitch';
import { applyShirtPieceEdits, mapShirtPiece, type ShirtPieceEdit } from './piece-edits';
import {
  applyWorkspacePattern,
  editWorkspaceOutline,
  withWorkspaceBoundary,
  type WorkspacePatternGeometry,
} from './workspace-pieces';

type Piece = ShirtFixture['pieces'][number];
type Operation =
  | { kind: 'grade'; samples: { id: string; start: string; ratio: number }[] }
  | ShapeEdit
  | { kind: 'split'; ratio: number }
  | { kind: 'smooth' };

// Only undo an added DXF station. Removing an imported source vertex would
// invalidate the source indices of the remaining outline and seam samples.
export function removeContourInsertion(
  state: WorkspacePatternGeometry,
  pieceId: string,
  id: string,
  edit: ShirtPieceEdit,
) {
  const stitch = state.boundaryEdits?.find(
    (b) => b.pieceId === pieceId && b.role === 'sewing-boundary' && b.vertexIds.includes(id),
  );
  if (stitch && id.startsWith(pieceId + ':point:')) {
    if (
      edit.moves.some((m) => m.stitch?.offsets.some((o) => o.vertexId === id)) ||
      JSON.stringify(edit.allowanceProfile ?? {}).includes(JSON.stringify(id))
    )
      throw new Error('Undo the dependent stitch changes before removing this point.');
    const at = stitch.vertexIds.indexOf(id);
    const support = allowanceId(id);
    if (
      edit.moves.some(
        (m) =>
          m.vertexId === support ||
          m.endVertexId === support ||
          m.offsets?.some((o) => o.vertexId === support),
      )
    )
      throw new Error('Undo the dependent allowance changes before removing this point.');
    return {
      ...state,
      boundaryEdits: state.boundaryEdits!.map((b) => {
        if (b.pieceId !== pieceId) return b;
        const i = b === stitch ? at : b.vertexIds.indexOf(support);
        return i < 0
          ? b
          : {
              ...b,
              points: b.points.filter((_, j) => i !== j),
              vertexIds: b.vertexIds.filter((_, j) => i !== j),
            };
      }),
    };
  }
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

const allowanceId = (id: string) =>
  id.replace(':point:', ':allowance:').replace(':sample:', ':allowance-sample:');

// A new stitch control needs a corresponding material station on a long
// straight cut. Otherwise the stitch can bend while the cut stays a chord.
function addAllowanceStations(
  state: WorkspacePatternGeometry,
  base: ShirtFixture,
  piece: Piece,
  added: ReadonlyMap<string, ShirtPoint>,
  ids: string[],
  points: ShirtPoint[],
  materialIds: Set<string>,
) {
  const cut = piece.contours[0].vertices;
  const outer = cut.map((v) => v.pointMm),
    vertexIds = cut.map((v) => v.vertexId);
  for (const key of added.keys()) {
    if (materialIds.has(key)) continue;
    const point = points[ids.indexOf(key)]!;
    const feet = outer.map((a, i) => ({
      i,
      ...footOnSegment(point, a, outer[(i + 1) % outer.length]!),
    }));
    const { i, t } = feet.reduce((a, b) => (a.d < b.d ? a : b));
    const a = outer[i]!,
      b = outer[(i + 1) % outer.length]!;
    if (Math.min(t, 1 - t) * dist(a, b) < 0.1) continue;
    outer.splice(i + 1, 0, mix(a, b, t));
    vertexIds.splice(i + 1, 0, allowanceId(key));
  }
  if (outer.length === cut.length) return state;
  return withWorkspaceBoundary(state, base, {
    pieceId: piece.pieceId,
    role: 'cut-boundary',
    points: outer,
    vertexIds,
  });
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
  sewing = false,
  seed: string = uuidv4(),
) {
  const pieceId = displayed.pieceId;
  if (base.authoredLayers?.some((l) => l.sourceId === pieceId || l.pieceId === pieceId))
    throw new Error('Detach the layer before inserting contour points.');
  const original = base.pieces.find((p) => p.pieceId === pieceId)!;
  const ring = displayed.contours[0].vertices;
  const material = (sewing ? stitchPiece(base, original) : original)?.contours[0].vertices;
  if (!material) throw new Error('The stitch contour is unavailable.');
  if (
    !ring[index] ||
    material.length !== ring.length ||
    material.some((v, i) => v.vertexId !== ring[i]!.vertexId)
  )
    throw new Error('Select the source outline before changing its points.');
  const boundary = sewing
    ? { pieceId, role: 'sewing-boundary' as const, vertexIds: material.map((v) => v.vertexId) }
    : state.boundaryEdits?.find((e) => e.pieceId === pieceId && e.role === 'cut-boundary');
  const authored = state.pieces.find((p) => p.id === pieceId);
  let draft = authored;
  const ids = material.map((v) => v.vertexId);
  const points = material.map((v) => v.pointMm);
  const posed = ring.map((v) => v.pointMm);
  const added = [...(state.outlineInsertions ?? [])];
  const targets = new Map<string, ShirtPoint>();
  function insert(startId: string, ratio: number, target: ShirtPoint, gradeId?: string) {
    const i = ids.indexOf(startId);
    if (i < 0 || !(ratio > 0 && ratio < 1)) throw new Error('Choose a position inside the edge.');
    const j = (i + 1) % ids.length;
    const id =
      gradeId ??
      pieceId + (op.kind === 'split' ? ':point:' + seed : ':sample:' + seed + ':' + targets.size);
    if (ids.includes(id)) throw new Error('Duplicate contour station.');
    if (boundary) {
      if (boundary.vertexIds.length !== ring.length) throw new Error('Choose the source boundary.');
    } else if (draft) {
      draft = editWorkspaceOutline(draft, startId, 'split', original.sourceCenterMm, ratio, id);
      if (op.kind === 'split' && draft.outlineCurves?.some((c) => c.endId === id)) {
        const before = draft.outline[i + 1]!;
        // Use the material point for the authored curve. Retain the current
        // displacement interpolated between adjacent samples on an edited piece.
        const predicted = mapShirtPiece(original, edit);
        const u = predicted(points[i]!),
          w = predicted(points[j]!),
          start = predicted(before);
        const baseline = mix(u, w, ratio);
        target = { x: start.x + target.x - baseline.x, y: start.y + target.y - baseline.y };
      }
    } else {
      if (added.length >= 1024)
        throw new Error('This project has reached its limit of inserted DXF points.');
      added.push({ pieceId, startId, endId: ids[j]!, ratio, id });
    }
    const p = mix(points[i]!, points[j]!, ratio);
    posed.splice(i + 1, 0, mix(posed[i]!, posed[j]!, ratio));
    ids.splice(i + 1, 0, id);
    points.splice(i + 1, 0, p);
    targets.set(id, target);
    return id;
  }
  const v = ring[index]!,
    next = ring[(index + 1) % ring.length]!;
  if (op.kind === 'grade') {
    if (draft) throw Error('Use material grades on imported pieces only.');
    for (const sample of op.samples) {
      const i = ids.indexOf(sample.start);
      if (i < 0) throw Error('Grade station unavailable.');
      insert(
        sample.start,
        sample.ratio,
        mix(points[i]!, points[(i + 1) % points.length]!, sample.ratio),
        sample.id,
      );
    }
  } else if (op.kind === 'split')
    insert(v.vertexId, op.ratio, mix(v.pointMm, next.pointMm, op.ratio));
  else if (op.kind === 'reshape') {
    const shape = shapeStations(ring, op);
    for (const [key, at] of shape.targets) targets.set(key, at);
    // Each split references the remainder of the same original segment.
    const remainders = new Map<string, { key: string; ratio: number }>();
    for (const { start, ratio, to } of shape.extra) {
      const prior = remainders.get(start) ?? { key: start, ratio: 0 };
      const key = insert(prior.key, (ratio - prior.ratio) / (1 - prior.ratio), to);
      remainders.set(start, { key, ratio });
    }
  } else {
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
  let nextState = boundary
    ? withWorkspaceBoundary(state, base, { ...boundary, points, vertexIds: ids })
    : draft
      ? { ...state, pieces: state.pieces.map((p) => (p.id === pieceId ? draft! : p)) }
      : { ...state, outlineInsertions: added };
  if (sewing)
    nextState = addAllowanceStations(
      nextState,
      base,
      original,
      targets,
      ids,
      points,
      new Set(material.map((v) => v.vertexId)),
    );
  if (op.kind === 'reshape' && (op.nodes || state.editablePaths?.length)) {
    const editablePaths = (state.editablePaths ?? []).filter(
      (p) =>
        p.pieceId !== pieceId || p.sewing !== sewing || p.start !== op.start || p.end !== op.end,
    );
    if (op.nodes) {
      const samples = sampleNodes(op.nodes);
      if (
        samples.length !== op.points.length ||
        samples.some((p, i) => dist(p, op.points[i]!) > 1e-6)
      )
        throw Error('The path controls changed. Redraw this section.');
      editablePaths.push({ pieceId, sewing, start: op.start, end: op.end, nodes: op.nodes });
    }
    nextState = { ...nextState, editablePaths };
  }
  const updated = applyWorkspacePattern(source, nextState);
  const piece = updated.pieces.find((p) => p.pieceId === pieceId)!;
  if (sewing) {
    const fixture = applyShirtPieceEdits(updated, { [pieceId]: edit });
    const shown = stitchPiece(fixture, fixture.pieces.find((p) => p.pieceId === pieceId)!)!;
    // A newly subdivided stitch station has no history. Seat it on the
    // displayed seam before computing the normals for the next allowance.
    const seats = new Map(ids.map((id, i) => [id, posed[i]!]));
    const inherited = shown.contours[0].vertices.flatMap(({ vertexId, pointMm: p }) => {
      const to = seats.get(vertexId);
      return to && targets.has(vertexId) && dist(p, to) > 1e-7
        ? [{ vertexId, dx: to.x - p.x, dy: to.y - p.y }]
        : [];
    });
    // A previous deformation may have moved the two cut endpoints. A
    // freshly inserted material sample must interpolate their current pose.
    const before = applyShirtPieceEdits(base, { [pieceId]: edit }).pieces.find(
      (p) => p.pieceId === pieceId,
    )!;
    const old = original.contours[0].vertices,
      previous = before.contours[0].vertices;
    const current = fixture.pieces.find((p) => p.pieceId === pieceId)!.contours[0].vertices;
    const correction = current.flatMap(({ vertexId, pointMm }, index) => {
      if (old.some((v) => v.vertexId === vertexId)) return [];
      const materialPoint = piece.contours[0].vertices[index]!.pointMm;
      const { i, t } = old
        .map((a, i) => ({
          i,
          ...footOnSegment(materialPoint, a.pointMm, old[(i + 1) % old.length]!.pointMm),
        }))
        .reduce((a, b) => (a.d < b.d ? a : b));
      const target = mix(previous[i]!.pointMm, previous[(i + 1) % old.length]!.pointMm, t);
      return dist(target, pointMm) < 1e-7
        ? []
        : [{ vertexId, dx: target.x - pointMm.x, dy: target.y - pointMm.y }];
    });
    const withCut =
      correction.length || inherited.length
        ? appendContourMove(edit, {
            ...contourMove(
              correction.length ? correction : [{ vertexId: current[0]!.vertexId, dx: 0, dy: 0 }],
            ),
            stitch: { offsets: inherited },
          })
        : edit;
    const aligned =
      withCut === edit ? fixture : applyShirtPieceEdits(updated, { [pieceId]: withCut });
    const alignedSew = stitchPiece(aligned, aligned.pieces.find((p) => p.pieceId === pieceId)!)!;
    const adjusted = alignedSew.contours[0].vertices.flatMap(({ vertexId, pointMm: p }) => {
      const to = targets.get(vertexId);
      return to && dist(p, to) > 1e-7 ? [{ vertexId, dx: to.x - p.x, dy: to.y - p.y }] : [];
    });
    return {
      nextState,
      targets,
      edit: adjusted.length
        ? appendContourMove(withCut, materialMotion(aligned, pieceId, contourMove(adjusted)))
        : withCut,
    };
  }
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

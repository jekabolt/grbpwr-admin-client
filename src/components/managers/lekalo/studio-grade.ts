import { dist, lerp } from 'lib/grade-map/geom';
import type { ShirtFixture } from './fixture';
import type { Station } from './contour-geometry';
import type { DeskState } from './contour-session';
import { ringAt } from './desk-measures';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from './workspace-pieces';
import { insertContourStations, removeContourInsertion } from './contour-insert';
import { stitchPiece } from './contour-stitch';
import { applyShirtPieceEdits, shirtPieceDimensions, type ShirtPieceEdit } from './piece-edits';
import { toPieceFraction, type PatternMark } from './pattern-marks';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function materialSamples(
  before: readonly Station[],
  after: readonly Station[],
  shown: readonly Station[],
) {
  const original = new Map(before.map((v, i) => [v.vertexId, i]));
  const kept = new Set(after.map((v) => v.vertexId));
  const deleted = before.filter((v) => !kept.has(v.vertexId));
  if (deleted.some((v) => !v.vertexId.includes(':point:')))
    throw Error('Cannot remove a source station in another size.');
  if (
    !same(
      after.filter((v) => original.has(v.vertexId)).map((v) => v.vertexId),
      before.filter((v) => kept.has(v.vertexId)).map((v) => v.vertexId),
    )
  )
    throw Error('Contour order changed.');
  const samples: { id: string; start: string; ratio: number }[] = [];
  const baseline = after.map((v, i) => {
    const index = original.get(v.vertexId);
    if (index !== undefined) return shown[index]!;
    let j = (i + after.length - 1) % after.length,
      k = (i + 1) % after.length;
    while (j !== i && !original.has(after[j]!.vertexId)) j = (j + after.length - 1) % after.length;
    while (k !== i && !original.has(after[k]!.vertexId)) k = (k + 1) % after.length;
    const l = original.get(after[j]!.vertexId),
      r = original.get(after[k]!.vertexId);
    if (l === undefined || r === undefined || r !== (l + 1) % before.length)
      throw Error('Incompatible station anchors.');
    const a = before[l]!.pointMm,
      b = before[r]!.pointMm;
    const t = dist(a, v.pointMm) / dist(a, b);
    if (!(t > 0 && t < 1) || dist(lerp(a, b, t), v.pointMm) > 0.02)
      throw Error('The new station is off its reference segment.');
    const previous = after[(i + after.length - 1) % after.length]!;
    const prior = dist(a, previous.pointMm) / dist(a, b);
    samples.push({ id: v.vertexId, start: previous.vertexId, ratio: (t - prior) / (1 - prior) });
    return { vertexId: v.vertexId, pointMm: lerp(shown[l]!.pointMm, shown[r]!.pointMm, t) };
  });
  return { samples, baseline, deleted };
}
export function rebuildTopology(
  state: DeskState,
  raw: ShirtFixture,
  geometry: WorkspacePatternGeometry,
  edits: Record<string, ShirtPieceEdit>,
  id: string,
  sewing: boolean,
) {
  const source = state.root.base && ringAt(state.root.base, id, sewing),
    final = state.plan.base && ringAt(state.plan.base, id, sewing),
    shown = ringAt(state.source, id, sewing)!;
  if (
    !source ||
    !final ||
    !same(
      source.map((v) => v.vertexId),
      shown.map((v) => v.vertexId),
    )
  )
    throw Error('Missing material reference.');
  const { samples, baseline, deleted } = materialSamples(source, final, shown);
  let base = applyWorkspacePattern(raw, geometry);
  const original = base.pieces.find((v) => v.pieceId === id)!;
  const edit = edits[id] ?? { name: id, ...shirtPieceDimensions(original), moves: [] };
  for (const v of deleted) {
    if (JSON.stringify(edit).includes(JSON.stringify(v.vertexId)))
      throw Error('Grade edits use this point.');
    geometry = removeContourInsertion(geometry, id, v.vertexId, edit);
  }
  if (samples.length) {
    base = applyWorkspacePattern(raw, geometry);
    const displayed = applyShirtPieceEdits(base, edits);
    const piece = displayed.pieces.find((v) => v.pieceId === id)!;
    const result = insertContourStations(
      raw,
      base,
      geometry,
      sewing ? stitchPiece(displayed, piece)! : piece,
      edit,
      0,
      { kind: 'grade', samples },
      sewing,
    );
    geometry = result.nextState;
    if (result.edit !== edit) edits[id] = result.edit;
  }
  return { geometry, baseline };
}
export function gradedNotches(
  before: readonly PatternMark[],
  after: readonly PatternMark[],
  target: ShirtFixture,
  marks: readonly PatternMark[],
) {
  const result = [...marks];
  const changed = new Set([...before, ...after].map((m) => m.id));
  for (const id of changed) {
    const prior = before.find((m) => m.id === id),
      next = after.find((m) => m.id === id);
    if (same(prior, next)) continue;
    const old = result.find((m) => m.id === id);
    if (
      (prior &&
        (!old ||
          prior.mode !== 'notch' ||
          old.pieceId !== prior.pieceId ||
          old.mode !== 'notch' ||
          !same(prior.edges, old.edges) ||
          prior.edgeFraction !== old.edgeFraction)) ||
      (!prior && old)
    )
      throw Error('This size has an independent mark.');
    if (old) result.splice(result.indexOf(old), 1);
    if (!next) continue;
    if (
      next.mode !== 'notch' ||
      !next.edges ||
      next.edgeFraction === undefined ||
      next.notchDistance
    )
      throw Error('Only anchored contour notches can be transferred.');
    const piece = target.pieces.find((p) => p.pieceId === next.pieceId)!;
    const ring = piece.contours[0].vertices;
    const i = ring.findIndex((v) => v.vertexId === next.edges![0]);
    if (i < 0 || ring[(i + 1) % ring.length]!.vertexId !== next.edges[1])
      throw Error('Notch edge changed. Check its position in this size.');
    const at = lerp(ring[i]!.pointMm, ring[(i + 1) % ring.length]!.pointMm, next.edgeFraction);
    result.push({ ...next, points: [toPieceFraction(piece, at)] });
  }
  return result;
}

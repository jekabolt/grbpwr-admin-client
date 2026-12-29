import type { ShirtFixture } from './fixture';
import { applyShirtPieceEdits, shirtPieceDimensions, type ShirtPieceEdits } from './piece-edits';
import { appendContourMove } from './contour-geometry';
import { materialMotion, stitchStations } from './contour-stitch';
import { editableSeamSpan } from './contour-seam-span';
import { seamChains } from './seam-chain';
import { applyShirtCustomSeams, shirtSeamDisplayLengths, type ShirtCustomSeam } from './sewing';
import { assertPatternOutline } from './workspace-pieces';

/** Persist geometry with the seam lock so matching lengths survive the project and DXF exports. */
export function equalizeShirtLockedSeams(
  base: ShirtFixture,
  saved: ShirtPieceEdits,
  seams: readonly ShirtCustomSeam[],
  editedId?: string,
): ShirtPieceEdits {
  const locked = seams.filter(({ equalLength }) => equalLength);
  if (!locked.length) return saved;
  const apply = (edits: ShirtPieceEdits) =>
    applyShirtCustomSeams(applyShirtPieceEdits(base, edits), seams);
  let edits = saved;
  let fixture = apply(edits);
  const adjusted = new Set<string>();
  for (let pass = 0; pass < 8; pass++) {
    let mismatched = false;
    for (const { id } of locked) {
      const seam = fixture.seams.find((value) => value.id === id);
      if (!seam) throw new Error('A locked seam is no longer available.');
      const [a, b] = shirtSeamDisplayLengths(fixture, seam);
      if (Math.abs(a - b) < 0.35) continue;
      mismatched = true;
      const [first, second] = seamChains(seam);
      const chooseSecond =
        editedId && first.some(({ pieceId }) => pieceId === editedId)
          ? true
          : editedId && second.some(({ pieceId }) => pieceId === editedId)
            ? false
            : a >= b;
      const targets = chooseSecond ? second : first;
      const wanted = chooseSecond ? a : b;
      const before = chooseSecond ? b : a;
      const side = [...targets]
        .filter(
          ({ pieceId }) =>
            pieceId !== editedId || targets.every((part) => part.pieceId === editedId),
        )
        .sort((left, right) => right.lengthMm - left.lengthMm)[0]!;
      const pattern = fixture.pieces.find(({ pieceId }) => pieceId === side.pieceId)!;
      const source = base.pieces.find(({ pieceId }) => pieceId === side.pieceId)!;
      const vertexId = side.vertexIds[0]!,
        endVertexId = side.vertexIds.at(-1)!;
      const p = pattern.contours[0].vertices.find(
        (vertex) => vertex.vertexId === vertexId,
      )?.pointMm;
      const q = pattern.contours[0].vertices.find(
        (vertex) => vertex.vertexId === endVertexId,
      )?.pointMm;
      const length = p && q ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
      if (!p || !q || length < 2) throw new Error(seam.name + ' needs movable seam ends.');
      const max = Math.min(120, length * 0.32);
      const existing = edits[source.pieceId] ?? {
        name: base.pieceDisplayNames.get(source.pieceId) ?? source.pieceId,
        ...shirtPieceDimensions(source),
        moves: [],
      };
      const dual = stitchStations(fixture, pattern);
      const span = dual && editableSeamSpan(fixture, seam, side, !chooseSecond);
      if (dual && !span)
        throw new Error(seam.name + ' needs a confirmed stitch span before locking.');
      const trial = (movement: number) => {
        if (Math.abs(movement) > max)
          throw new Error(seam.name + ' needs a smaller length change to lock it.');
        if (span) {
          const move = materialMotion(fixture, source.pieceId, {
            vertexId: span.start,
            endVertexId: span.end,
            edgeLength: {
              scale: 1 + movement / span.length,
              anchor: span.reverse ? 'end' : 'start',
            },
            dx: 0,
            dy: 0,
            radius: Math.max(12, length * 0.44, Math.abs(movement) * 2.25),
          });
          return { ...edits, [source.pieceId]: appendContourMove(existing, move) };
        }
        return {
          ...edits,
          [source.pieceId]: {
            ...existing,
            moves: [
              ...existing.moves,
              {
                vertexId,
                endVertexId,
                anchorStart: true,
                dx: ((q.x - p.x) / length) * movement,
                dy: ((q.y - p.y) / length) * movement,
                radius: Math.max(12, length * 0.44, Math.abs(movement) * 2.25),
              },
            ],
          },
        };
      };
      let previousDistance = 0,
        previousLength = before;
      let distance = Math.max(-max, Math.min(max, wanted - before));
      let found = false;
      for (let step = 0; step < 9; step++) {
        const candidate = trial(distance);
        const result = apply(candidate);
        const target = result.seams.find((value) => value.id === id)!;
        const values = shirtSeamDisplayLengths(result, target);
        const current = values[chooseSecond ? 1 : 0];
        const goal = values[chooseSecond ? 0 : 1];
        const error = current - goal;
        if (Math.abs(error) < 0.3) {
          edits = candidate;
          fixture = result;
          adjusted.add(source.pieceId);
          found = true;
          break;
        }
        const derivative = (current - previousLength) / (distance - previousDistance);
        previousLength = current;
        previousDistance = distance;
        const next =
          distance -
          error / (Number.isFinite(derivative) && Math.abs(derivative) >= 0.15 ? derivative : 1);
        distance = Math.max(-max, Math.min(max, next));
        if (Math.abs(distance - previousDistance) < 1e-5) break;
      }
      if (!found)
        throw new Error(
          seam.name + ' could not be matched without distorting its neighbouring edges.',
        );
    }
    if (!mismatched) {
      for (const pieceId of adjusted) {
        const piece = fixture.pieces.find((value) => value.pieceId === pieceId)!;
        const source = base.pieces.find((p) => p.pieceId === pieceId)!;
        assertPatternOutline(
          piece.contours[0].vertices.map(({ pointMm }) => pointMm),
          source.contours[0].vertices.map((v) => v.pointMm),
        );
        const sewing = stitchStations(fixture, piece);
        if (sewing)
          assertPatternOutline(
            sewing.map((v) => v.pointMm),
            stitchStations(base, source)?.map((v) => v.pointMm),
          );
      }
      return edits;
    }
  }
  throw new Error('The selected seam lengths constrain one another. Lock a smaller group.');
}

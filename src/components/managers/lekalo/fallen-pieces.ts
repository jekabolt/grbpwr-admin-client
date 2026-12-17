import { AssemblyError } from './assembly-error';

type Panel = Readonly<{
  id: string;
  vertexStart: number;
  vertexCount: number;
  sourcePieceId?: string;
}>;

/** How far a whole piece must hang below the mannequin's soles to count as fallen. The fitting has
 * no floor and the body field ends at the body: cloth down there touches nothing, can only keep
 * falling, and keeps the run from ever coming to rest. A piece the garment holds on the body never
 * gets there whole, so the margin only has to clear a hem that sags a little past the feet. */
export const FALLEN_PIECE_MARGIN_M = 0.1;

const NAMED = 6;

/** World height (y up) under which a whole piece is off the mannequin for good. */
export function fallenPieceLimitY(body: readonly (readonly number[])[]): number {
  let lowest = Infinity;
  for (const point of body) if (point[1]! < lowest) lowest = point[1]!;
  return lowest - FALLEN_PIECE_MARGIN_M;
}

/** Pieces, by `sourcePieceId ?? id`, with a panel whose every active vertex is below `limitY`. */
export function fallenPieces(
  positions: ArrayLike<number>,
  panels: readonly Panel[],
  limitY: number,
  activeVertices = positions.length / 3,
): string[] {
  if (!Number.isFinite(limitY)) return [];
  const fallen = new Set<string>();
  for (const { id, sourcePieceId, vertexStart, vertexCount } of panels) {
    const end = vertexStart + vertexCount;
    if (vertexCount <= 0 || end > activeVertices || 3 * end > positions.length) continue;
    let below = true;
    for (let vertex = vertexStart; below && vertex < end; vertex++)
      below = positions[3 * vertex + 1]! < limitY;
    if (below) fallen.add(sourcePieceId ?? id);
  }
  return [...fallen];
}

/** The checklist row: arrange the pieces on the body in 3D, or leave the first one out of the fit. */
export function fallenPiecesError(
  pieceIds: readonly string[],
  name: (pieceId: string) => string = (pieceId) => pieceId,
): AssemblyError {
  const listed = pieceIds.slice(0, NAMED).map(name).join(', ');
  const more = pieceIds.length > NAMED ? ` +${pieceIds.length - NAMED} more` : '';
  return new AssemblyError(
    'placement',
    `Fell off the mannequin: ${listed}${more}. Sew them to the garment or place them on the body.`,
    {
      target: { pieceId: pieceIds[0], pieceIds },
      what: 'fell off',
      fixes: ['step-apart', 'hold-out'],
    },
  );
}

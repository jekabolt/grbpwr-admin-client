import type { PatternImportDxfProductPhaseEAssemblyProjectionV1 } from 'lib/pattern-import/dxf-product-phase-e-assembly-workbench-v1';
import type { PtMm } from 'lib/pattern-import/types';
import { partMapProblem, type GarmentPartMap } from './part-map';
import {
  garmentSnapshotProblem,
  type GarmentPanelSnapshot,
  type GarmentSeamSnapshot,
  type GarmentSnapshot,
} from './snapshot';

type Projection = PatternImportDxfProductPhaseEAssemblyProjectionV1;

/** The part of the editor's exact projection this layer reads. */
export type EditorProjection = Readonly<{
  sizeToken: Projection['sizeToken'];
  pieces: readonly Pick<Projection['pieces'][number], 'pieceId' | 'pieceLineKey' | 'contours'>[];
}>;

/** An outline point that differs from the projection: a committed move or the live drag. */
export type EditorPointMove = Readonly<{ contourId: string; vertexId: string; pointMm: PtMm }>;

export type EditorSnapshotInput = Readonly<{
  projection: EditorProjection;
  /** From the scene builder, with the scene: which piece and contour each scene panel is. */
  map: GarmentPartMap;
  /** Applied in order; a later move of the same vertex wins. */
  moves?: readonly EditorPointMove[];
  /** Fabric by scene panel, where the editor changed it after the map was built. */
  fabrics?: Readonly<Record<string, string>>;
  /** Seams as the editor has them now; the map's when absent. */
  seams?: readonly GarmentSeamSnapshot[];
  darts?: readonly string[];
  closures?: readonly string[];
}>;

export type EditorSnapshotResult =
  | Readonly<{ ok: true; snapshot: GarmentSnapshot }>
  | Readonly<{ ok: false; problem: string }>;

const MM_PER_M = 1000;

function signedArea(points: readonly (readonly [number, number])[]): number {
  let twice = 0;
  for (let index = 0; index < points.length; index++) {
    const [x0, y0] = points[index];
    const [x1, y1] = points[(index + 1) % points.length];
    twice += x0 * y1 - x1 * y0;
  }
  return twice / 2;
}

/**
 * Editor millimetres → metres in the piece's own coordinates, one closed counter-clockwise loop
 * per scene panel (section 4 v3, rule 9). Placing the panel in the scene layout, a mirrored copy's
 * reflection included, is the fit side's job, so both copies of one piece carry the same outline
 * (rule 11). A reversed loop keeps its first point first, so the outline's anchor does not move.
 */
export function garmentSnapshotFromEditor(input: EditorSnapshotInput): EditorSnapshotResult {
  const { projection, map } = input;
  const mapProblem = partMapProblem(map);
  if (mapProblem) return { ok: false, problem: `part map: ${mapProblem}` };
  // Rule 12: a scene, and its map, is one size; another size is another garment.
  if (projection.sizeToken !== map.size)
    return {
      ok: false,
      problem: `the editor shows size ${projection.sizeToken}, the part map is for ${map.size}`,
    };

  const moved = new Map<string, PtMm>();
  for (const move of input.moves ?? [])
    moved.set(`${move.contourId}\u0000${move.vertexId}`, move.pointMm);

  const panels: GarmentPanelSnapshot[] = [];
  for (const entry of map.panels) {
    const piece = projection.pieces.find(
      (candidate) =>
        candidate.pieceId === entry.pieceId &&
        (entry.pieceLineKey === undefined || candidate.pieceLineKey === entry.pieceLineKey),
    );
    if (!piece) return { ok: false, problem: `panel ${entry.panel}: piece not in the projection` };
    const contours = piece.contours.filter(({ role }) => role === entry.contour);
    if (contours.length !== 1)
      return {
        ok: false,
        problem: `panel ${entry.panel}: expected one ${entry.contour}, found ${contours.length}`,
      };
    const [contour] = contours;
    if (!contour.closed) return { ok: false, problem: `panel ${entry.panel}: contour is open` };

    const points = contour.vertices.map(({ vertexId, pointMm }) => {
      const point = moved.get(`${contour.contourId}\u0000${vertexId}`) ?? pointMm;
      return [point.x / MM_PER_M, point.y / MM_PER_M] as const;
    });
    const first = points[0];
    const last = points[points.length - 1];
    if (points.length > 1 && first[0] === last[0] && first[1] === last[1]) points.pop();
    const outline = signedArea(points) < 0 ? [points[0], ...points.slice(1).reverse()] : points;
    panels.push({
      id: entry.panel,
      outline,
      fabric: input.fabrics?.[entry.panel] ?? entry.fabric,
    });
  }

  const snapshot: GarmentSnapshot = {
    panels,
    seams: (input.seams ?? map.seams).map((seam) => ({ ...seam })),
    darts: [...(input.darts ?? map.darts)],
    closures: [...(input.closures ?? map.closures)],
  };
  const problem = garmentSnapshotProblem(snapshot);
  return problem ? { ok: false, problem } : { ok: true, snapshot };
}

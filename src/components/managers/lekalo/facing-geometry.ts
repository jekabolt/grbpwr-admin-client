import { dist, pathOf, pointAt, project } from 'lib/grade-map/geom';
import { simplify } from 'lib/pattern-import/write/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  boundaryReferenceOptions,
  boundaryReferencePath,
  type BoundaryReference,
} from './point-line-binding';
import { parallelPatternPath } from './precision-pattern-geometry';
import { projectAllowance } from './seam-allowance';
import { seamChains } from './seam-chain';
import {
  shirtConstructionFeatures,
  shirtHasUnverifiedStitchContour,
  shirtSeamDisplaySides,
  shirtStitchingContour,
} from './sewing';
import { assertPatternOutline, type WorkspacePatternPiece } from './workspace-pieces';
import type { FacingRecipe, FacingParams } from './grading/facing-params';

export type FacingEdge = ReturnType<typeof boundaryReferenceOptions>[number] & {
  seamName?: string;
  curved: boolean;
};

export function facingSourceEdges(fixture: ShirtFixture, pieceId: string): FacingEdge[] {
  if (shirtHasUnverifiedStitchContour(fixture, pieceId)) return [];
  const role = shirtStitchingContour(fixture, pieceId) ? 'sewing-boundary' : 'cut-boundary';
  const seams = fixture.seams
    .filter((seam) =>
      seamChains(seam)
        .flat()
        .some((part) => part.pieceId === pieceId),
    )
    .flatMap((seam) =>
      shirtSeamDisplaySides(fixture, seam)
        .flat()
        .filter((part) => part.pieceId === pieceId)
        .map((part) => ({ name: seam.name, path: pathOf(part.samples, false) })),
    );
  return boundaryReferenceOptions(fixture, pieceId).flatMap((edge) => {
    if (edge.reference.role !== role) return [];
    const reference = boundaryReferencePath(fixture, pieceId, edge.reference);
    const path = reference && pathOf(reference.points, false);
    if (!path) return [];
    const match = seams
      .map((seam) => {
        if (!seam.path) return { name: seam.name, share: 0 };
        const candidates = [0, 0.5, 1].map((t) =>
          project(path, pointAt(seam.path!, t * seam.path!.total)),
        );
        const share = candidates.every(({ d }) => d <= 1)
          ? Math.abs(candidates[2]!.s - candidates[0]!.s) / Math.max(path.total, seam.path.total)
          : 0;
        return { name: seam.name, share };
      })
      .sort((a, b) => b.share - a.share)[0];
    const seamName = match && match.share >= 0.65 ? match.name : undefined;
    const curved = path.total - dist(path.pts[0]!, path.pts.at(-1)!) > 0.3;
    return [{ ...edge, seamName, curved }];
  });
}

export type FacingDraftGeometry = Readonly<{
  pieceId: string;
  reference: BoundaryReference;
  widthMm: number;
  allowanceMm: number;
  trimStartMm: number;
  trimEndMm: number;
  side: 'inside' | 'outside';
}>;

export type FacingGeometry = Readonly<{
  recipe?: FacingRecipe;
  source: readonly ShirtPoint[];
  sewing: readonly ShirtPoint[];
  cut: readonly ShirtPoint[];
  sourceLengthMm: number;
  matchingLengthMm: number;
}>;

export function planFacingGeometry(
  fixture: ShirtFixture,
  draft: FacingDraftGeometry,
): FacingGeometry {
  if (shirtHasUnverifiedStitchContour(fixture, draft.pieceId))
    throw new Error('Verify this piece’s sewing contour before drafting a facing.');
  if (draft.reference.role === 'cut-boundary' && shirtStitchingContour(fixture, draft.pieceId))
    throw new Error('Choose an edge on the sewing contour.');
  const reference = boundaryReferencePath(fixture, draft.pieceId, draft.reference);
  if (!reference) throw new Error('Choose an available sewing edge.');
  return {
    ...planFacingPath(reference, draft),
    recipe: { ...draft, path: [...reference.points] },
  };
}

export function planFacingPath(
  reference: { points: readonly ShirtPoint[]; insideSign?: number },
  draft: FacingParams,
): FacingGeometry {
  if (!Number.isFinite(draft.widthMm) || draft.widthMm < 1 || draft.widthMm > 200)
    throw new Error('Enter a facing width from 1 to 200 mm.');
  if (!Number.isFinite(draft.allowanceMm) || draft.allowanceMm < 0 || draft.allowanceMm > 50)
    throw new Error('Enter a seam allowance from 0 to 50 mm.');
  const path = reference && pathOf(reference.points, false);
  if (!path) throw new Error('Choose an available sewing edge.');
  const start = draft.trimStartMm;
  const end = path.total - draft.trimEndMm;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end > path.total ||
    end - start < 1
  )
    throw new Error('Leave at least 1 mm of the selected edge.');
  const source = pathOf(
    [
      pointAt(path, start),
      ...path.pts.filter(
        (_, index) => path.cum[index]! > start + 1e-6 && path.cum[index]! < end - 1e-6,
      ),
      pointAt(path, end),
    ],
    false,
  )!;
  const direction = reference.insideSign === -1 ? -1 : 1;
  const normal = draft.side === 'inside' ? direction : -direction;
  // Keep the copied seam at the imported resolution. Remove sub-0.01 mm rounding noise
  // from the parallel only, where tiny changes of direction can reverse neighbouring segments.
  const offsetSource = simplify(source.pts, false, 0.01);
  const parallel = parallelPatternPath(
    offsetSource,
    draft.widthMm,
    normal === 1 ? 'left' : 'right',
  );
  if (!parallel) throw new Error('Reduce the width or shorten the span around the tight curve.');
  const sewing = [...source.pts, ...parallel.toReversed()];
  try {
    assertPatternOutline(sewing, sewing);
  } catch {
    throw new Error('The facing crosses itself. Reduce the width or shorten the selected edge.');
  }
  const vertices = sewing.map((pointMm, index) => ({ vertexId: 'stitch:' + index, pointMm }));
  const { cut } = projectAllowance(vertices, {
    defaultMm: draft.allowanceMm,
    edges: [],
    corners: [],
  });
  assertPatternOutline(cut, cut);
  return {
    source: source.pts,
    sewing,
    cut,
    sourceLengthMm: end - start,
    matchingLengthMm: source.total,
  };
}

export function facingPatternPiece(
  fixture: ShirtFixture,
  sourcePieceId: string,
  geometry: FacingGeometry,
  id: string,
  name: string,
): WorkspacePatternPiece {
  return {
    id,
    name,
    facingOf: geometry.recipe ? undefined : sourcePieceId,
    outline: geometry.cut,
    facing: geometry.recipe,
    sewing: geometry.sewing,
    features: {
      pieceLabel: name,
      materialLabel: null,
      quantity: 1,
      grain: shirtConstructionFeatures(fixture, sourcePieceId)?.grain ?? null,
      fold: null,
      internal: [],
      notches: [],
      drills: [],
    },
  };
}

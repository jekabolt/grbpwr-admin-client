import { bridgeInPlace } from './sheet-band-bridge';
import type { Cdt2dPoint } from 'cdt2d';
import {
  projectCurrentModelDisplayedTriangleBodyInputV1,
  type ModelDisplayedTriangleBodyOwnedInputV1,
} from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import { unfoldShirtForFitting } from './cut-on-fold';
import {
  initialFashionCraftPlacements,
  prepareFashionCraftInput,
  type FashionCraftInput,
} from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import type { previewMesh } from './pre-fold-preview';
import type { ShirtPlacement } from './simulation';
import { samePlacement } from './torso-placement';
import { bandTurnEdges } from './sheet-seam-turn';

// Keep the original material chart for picking. The editor applies the
// rigid placement on top, so convert the prepared world points back to
// its local frame exactly once.
export function bandPreviewMesh(
  scene: Pick<FashionCraftInput, 'vertices' | 'panels' | 'triangles'>,
  pose: ShirtPlacement,
  allowFlat = false,
): ReturnType<typeof previewMesh> {
  const panel = scene.panels.find((p) => p.id === pose.pieceId);
  if (!panel) return;
  const { vertexStart: start, vertexCount: count } = panel;
  const vertices = scene.vertices.slice(start, start + count);
  if (
    !vertices.length ||
    (!allowFlat && vertices.every((v) => v.world[2] === vertices[0]!.world[2]))
  )
    return;
  const flat = vertices.map(({ flat: [x, y] }): Cdt2dPoint => [1000 * x, 1000 * y]);
  const { sourceOriginM: o, translationM: t, rotationRowMajor: r } = pose;
  const placed = vertices.map(({ world }) => {
    const x = world[0] - t[0],
      y = world[1] - t[1],
      z = world[2] - t[2];
    return [
      o[0] + r[0] * x + r[3] * y + r[6] * z,
      o[1] + r[1] * x + r[4] * y + r[7] * z,
      o[2] + r[2] * x + r[5] * y + r[8] * z,
    ] as [number, number, number];
  });
  // Trace only unshared triangle edges. The supported strips have a
  // single closed outline. Never connect two rings with a visible edge.
  const border = new Map<number, Set<number>>();
  const indices: number[] = [];
  for (const face of scene.triangles) {
    if (face[0] < start || face[0] >= start + count) continue;
    for (let k = 0; k < 3; k++) {
      const a = face[k]! - start,
        b = face[(k + 1) % 3]! - start;
      indices.push(a);
      if (border.get(b)?.delete(a)) continue;
      if (!border.has(a)) border.set(a, new Set());
      border.get(a)!.add(b);
    }
  }
  const ends = [...border].filter(([, to]) => to.size);
  if (ends.length < 3 || ends.some(([, to]) => to.size !== 1)) return;
  let v = ends[0]![0];
  const ring: number[] = [];
  while (border.has(v)) {
    const step = border.get(v)!.values().next().value;
    if (step === undefined) return;
    ring.push(v);
    border.delete(v);
    v = step;
  }
  if (ring.length !== ends.length || v !== ring[0]) return;
  return { flat, placed, indices, boundary: [ring], anchor: undefined };
}

export function previewSheetBands(
  fixture: ShirtFixture,
  poses: readonly ShirtPlacement[],
  body: ModelDisplayedTriangleBodyOwnedInputV1 | null,
  meshes: Map<string, ReturnType<typeof previewMesh>>,
) {
  const sheets = fixture.sheetLayers;
  const marked = bandTurnEdges(fixture);
  if (!body) return;
  const manual = fixture.authoredPatternMarks?.filter((m) => m.foldAtSeam) ?? [];
  const bands =
    marked?.length === 2
      ? sheets?.stackedEdges
          ?.filter((s) => marked.some((r) => r.seam_key === s.seamId))
          .flatMap((pair) => [pair.upper, pair.lower]) ?? []
      : [];
  const ids = [...new Set([...bands, ...manual.map((m) => m.pieceId)])].filter(
    (id) => !meshes.has(id),
  );
  if (!ids.length) return;
  const insert = bridgeInPlace(fixture);
  if (insert && !ids.includes(insert.pieceId) && !meshes.has(insert.pieceId))
    ids.push(insert.pieceId);
  const defaults = initialFashionCraftPlacements(fixture);
  if (
    poses.some(
      (p) =>
        !samePlacement(
          p,
          defaults.find((d) => d.pieceId === p.pieceId),
        ),
    )
  )
    return;
  // Only for the original arrangement. A partially edited pattern
  // stays editable even when it cannot yet be meshed for Play.
  try {
    const form = projectCurrentModelDisplayedTriangleBodyInputV1(body);
    if (!form) return;
    const scene = prepareFashionCraftInput(unfoldShirtForFitting(fixture), poses, form, {
      onSewingLine: true,
    });
    for (const pose of poses)
      if (ids.includes(pose.pieceId)) {
        const mesh = bandPreviewMesh(scene, pose, !bands.includes(pose.pieceId));
        if (mesh) meshes.set(pose.pieceId, mesh);
      }
  } catch {
    // The full fitting reports construction errors when the user presses Play.
  }
}

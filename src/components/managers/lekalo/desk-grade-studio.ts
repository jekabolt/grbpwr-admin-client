import { dist } from 'lib/grade-map/geom';
import type { Station } from './contour-geometry';
import type { ShirtPoint } from './fixture';
import { matchSizeStations } from './grade-correspondence';
import { anchorIndices } from './grading/contour';
import { previewDependencies } from './grading/inheritance';
import { commitGradeEdit, type GradeEditPreview, type PieceGrading } from './grading/operations';
import type { WorkspacePatternGeometry } from './workspace-pieces';

// A saved link has priority over point order, including for a rotated outline.
// The Studio reader validates each link's position against the material it refers to.
export function registeredCutSamples(
  model: PieceGrading,
  size: string,
  before: readonly Station[],
  after: readonly Station[],
  peer: ShirtPoint[],
  ordered: boolean,
) {
  const { sheet, stale, rings } = model,
    source = sheet.projectSize ?? sheet.base;
  const a = rings.get(source),
    b = rings.get(size);
  const review = () => {
    throw Error('Check the ' + size + ' point matches in Grading Studio.');
  };
  if (
    !a ||
    !b ||
    stale.has(source) ||
    stale.has(size) ||
    sheet.base === size ||
    a.vertices.length !== before.length ||
    b.outline.length !== peer.length ||
    a.vertices.some((id, i) => before[i]!.vertexId !== id) ||
    b.outline.some((p, i) => dist(p, peer[i]!) > 1e-6)
  )
    return review();
  const origin = anchorIndices(a),
    dest = anchorIndices(b);
  const keys = new Map<number, string>();
  for (const [key, index] of origin) {
    const j = dest.get(key);
    if (j === undefined) return review();
    keys.set(j, before[index]!.vertexId);
  }
  if (dest.size !== keys.size) return review();
  // Partial bindings do not invalidate an otherwise verified ordered cut.
  // They may never contradict it silently.
  const agrees = ordered && [...keys].every(([i, id]) => before[i]?.vertexId === id);
  if (!agrees && keys.size < 3) return review();
  const taken = new Set(before.map((v) => v.vertexId));
  const aligned = agrees
    ? { old: [...before], moved: [...after], extra: [] as number[], anchors: keys.size }
    : matchSizeStations(
        before,
        after,
        peer.map((pointMm, i) => {
          let key = 'unmatched:' + size + ':' + i;
          while (taken.has(key)) key = ':' + key;
          return { pointMm, vertexId: keys.get(i) ?? key };
        }),
      );
  const exceptions = new Set(
    sheet.anchors.flatMap((anchor) =>
      anchor.links.some((l) => l.size === size && l.exception) ? [dest.get(anchor.id)] : [],
    ),
  );
  for (const i of exceptions)
    if (i !== undefined && dist(aligned.old[i]!.pointMm, aligned.moved[i]!.pointMm) > 1e-7)
      throw Error(
        'This point has an individual correction in ' + size + '. Review it in Grading Studio.',
      );
  return aligned;
}

// Use the Studio transaction for registered cuts. It preserves original outlines,
// advances point witnesses and checks marks, graphics, fittings and dependencies.
export function storeContourGrades(
  state: WorkspacePatternGeometry,
  rows: { model: PieceGrading; size: string; outline: ShirtPoint[] }[],
) {
  const plans = new Map<string, GradeEditPreview>();
  for (const { model, size, outline } of rows) {
    if (model.workspace !== state) throw Error('Grading changed. Review sizes again.');
    const { pieceId } = model.sheet;
    const ring = model.rings.get(size)!;
    const affected = [...anchorIndices(ring)].flatMap(([key, i]) =>
      dist(ring.outline[i]!, outline[i]!) > 1e-8 ? [key] : [],
    );
    const edit: GradeEditPreview = plans.get(pieceId) ?? {
      model,
      pointId: affected[0] ?? '',
      pieces: [pieceId],
      changes: new Map(),
      targets: [],
      affected: new Map(),
    };
    edit.affected!.set(size, affected);
    edit.changes.set(size, outline);
    edit.targets.push(size);
    plans.set(pieceId, edit);
  }
  const [main, ...others] = plans.values();
  if (!main) return state;
  const preview = previewDependencies({ ...main, others });
  const all = [preview, ...(preview.others ?? [])];
  if (
    all.length !== plans.size ||
    all.some((edit) => {
      const shown = plans.get(edit.model.sheet.pieceId);
      return (
        !shown ||
        shown.changes.size !== edit.changes.size ||
        [...edit.changes].some(([size, next]) => {
          const proposed = shown.changes.get(size);
          return (
            !proposed ||
            proposed.length !== next.length ||
            next.some((p, i) => dist(p, proposed[i]!) > 1e-6)
          );
        })
      );
    })
  )
    throw Error('Review the linked pieces in Grading Studio before applying.');
  return commitGradeEdit(state, preview);
}

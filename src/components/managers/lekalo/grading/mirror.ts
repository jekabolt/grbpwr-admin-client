import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { symmetryMatch, symmetryStations } from '../symmetry';
import { expandedBase } from './stations';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import {
  gradeRow,
  gradeSheetFor,
  sameGradeOutline,
  saveGradeOutlines,
  type GradeLink,
} from './document';

export function changedGradeSizes(previous: ShirtFixture, updated: ShirtFixture, pieceId: string) {
  const before = previous.gradeContours.get(pieceId),
    after = updated.gradeContours.get(pieceId);
  const sizes = new Set([...(before?.keys() ?? []), ...(after?.keys() ?? [])]);
  sizes.delete(previous.projection.sizeToken);
  return [...sizes].filter((key) => !sameGradeOutline(before?.get(key), after?.get(key)));
}

const stations = (outline: readonly ShirtPoint[]) =>
  outline.map((pointMm, i) => ({ pointMm, vertexId: String(i) }));

// For an existing mirrored grade, the ring may have a different starting
// station from the base. Recover the permutation from the prior size pair.
export function targetIndices(
  points: readonly ShirtPoint[],
  prior: readonly ShirtPoint[] | undefined,
  target: readonly ShirtPoint[] | undefined,
  match: NonNullable<ReturnType<typeof symmetryMatch>>,
) {
  if (!prior && !target) return points.map((_, i) => (match.reversed ? points.length - 1 - i : i));
  const indices =
    prior &&
    target &&
    prior.length === points.length &&
    symmetryStations(stations(prior), stations(target), match.map)?.vertices;
  if (!indices) throw new Error('Review the mirrored grade correspondence before editing.');
  return points.map((_, i) => Number(indices.get(String(i))));
}

export function mirrorGrades(
  previous: ShirtFixture,
  updated: ShirtFixture,
  state: WorkspacePatternGeometry,
  sourceId: string,
  targetId: string,
  sizes: string[],
) {
  const sourcePiece = updated.pieces.find((p) => p.pieceId === sourceId)!;
  const targetPiece = updated.pieces.find((p) => p.pieceId === targetId)!;
  const map = symmetryMatch(sourcePiece, targetPiece)?.map;
  const source = gradeSheetFor(updated, state, sourceId);
  let target = gradeSheetFor(updated, state, targetId);
  const base = source.projectSize ?? source.base;
  const sourceVertices = expandedBase(sourcePiece.contours[0].vertices, source.stations);
  const targetVertices = expandedBase(targetPiece.contours[0].vertices, target.stations);
  const match = map && symmetryStations(sourceVertices, targetVertices, map);
  if (!match) throw new Error('Restore the original mirrored outlines or unlink this pair.');
  const indexById = new Map(targetVertices.map((v, i) => [v.vertexId, i]));
  const changes = new Map<string, readonly ShirtPoint[]>();
  const permutations = new Map<string, number[]>();
  target = {
    ...target,
    heightGrid: source.heightGrid ?? target.heightGrid,
    sizes: [...new Set([...source.sizes, ...sizes, ...target.sizes])],
  };
  for (const size of sizes) {
    const changed = updated.gradeContours.get(sourceId)?.get(size);
    if (!changed) throw new Error('Remove the size from both linked pieces together.');
    const prior = previous.gradeContours.get(sourceId)?.get(size);
    const oldTarget = previous.gradeContours.get(targetId)?.get(size);
    const indices = targetIndices(changed, prior, oldTarget, match);
    permutations.set(size, indices);
    const reflected: ShirtPoint[] = [];
    const lineage = source.rows.find((r) => r.size === size)?.lineage;
    const targetLineage: string[] = [];
    for (const [i, p] of changed.entries()) {
      const j = indices[i];
      reflected[j] = match.map(p);
      if (lineage) {
        const counterpart = match.vertices.get(lineage[i]);
        if (!counterpart) throw new Error('Review the base outline of the linked piece.');
        targetLineage[j] = counterpart;
      }
    }
    changes.set(size, reflected);
    const row = target.rows.find((r) => r.size === size);
    target = gradeRow(target, size, {
      lineage: row?.lineage ?? (lineage ? targetLineage : undefined),
      original: row?.original ?? (oldTarget ? [...oldTarget] : undefined),
    });
  }
  // Keep the partner's own point IDs, provenance and other sizes.
  const anchors = target.anchors.map((a) => ({
    ...a,
    links: a.links.map((link) => {
      const points = changes.get(link.size);
      if (!points) return link;
      const before = previous.gradeContours.get(targetId)?.get(link.size)?.[link.index];
      if (!before || dist(before, link.at) > 1e-6)
        throw new Error('Review the linked grade point.');
      return { ...link, at: points[link.index] };
    }),
  }));
  for (const anchor of source.anchors) {
    const origin = anchor.links.find((l) => l.size === base)!;
    const station = sourceVertices[origin.index];
    if (!station || dist(station.pointMm, origin.at) > 1e-6)
      throw new Error('Review the source grade point.');
    const vertexId = match.vertices.get(station.vertexId);
    const index = vertexId === undefined ? undefined : indexById.get(vertexId);
    if (index === undefined) throw new Error('Review the mirrored base point.');
    const baseLink: GradeLink = {
      size: base,
      index,
      vertexId,
      at: targetVertices[index].pointMm,
      source: 'derived',
    };
    let partner = anchors.find((a) => a.links.some((l) => l.size === base && l.index === index));
    if (!partner) {
      const id = anchors.some((a) => a.id === anchor.id) ? crypto.randomUUID() : anchor.id;
      partner = { id, links: [baseLink] };
      anchors.push(partner);
    }
    for (const link of anchor.links) {
      const lineage = target.rows.find((r) => r.size === link.size)?.lineage;
      // Copies made before the first binding still have reliable station IDs.
      // Do not infer correspondences on an untouched imported outline.
      const copyIndex =
        vertexId && link.vertexId === station.vertexId ? lineage?.indexOf(vertexId) : undefined;
      const j = permutations.get(link.size)?.[link.index] ?? copyIndex;
      if (j === undefined || j < 0 || target.locked.includes(link.size)) continue;
      const existing = partner.links.find((l) => l.size === link.size);
      if (existing) {
        if (existing.index !== j) throw new Error('Review conflicting paired grade points.');
        continue;
      }
      const at = (changes.get(link.size) ?? updated.gradeContours.get(targetId)?.get(link.size))?.[
        j
      ];
      if (!at) throw new Error('Review the linked grade point.');
      partner.links.push({
        size: link.size,
        index: j,
        vertexId: lineage?.[j],
        at,
        source: 'derived',
      });
    }
  }
  return saveGradeOutlines(state, { ...target, anchors }, changes);
}

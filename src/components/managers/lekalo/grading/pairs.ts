import { seamReport, targetSource } from './seam-report';
import { dist, pathOf, signedArea } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from '../fixture';
import { seamChains } from '../seam-chain';
import { fittingNotches } from '../fashioncraft-pattern-seams';
import { matchAssemblyRing, matchRuleRing } from './rul';
import type { FitEntry } from './comparison';
import { trimSeamSamples } from '../seam-span';
import { shirtGeneratedCut, shirtStitchingContour, shirtUnverifiedStitchPieces } from '../sewing';
import {
  seamLengthDiagnostics,
  type SeamLengthUnit,
  type SeamLengthDiagnostic,
} from '../seam-length-check';
import { readPieceGrading, type PieceGrading } from './operations';
import { sameGradeOutline } from './document';
import { gradeScene, type GradeScene, type GradePreview } from './view';
import { reviewNotches } from './seam-notches';
import { heightStitching } from './height-stitching';
import { planSeamWalk } from '../seam-walk';
import { gridKey, gridLabel, samePosition } from './height-grid';

export type PairReading = {
  size: string;
  line: string;
  source: string;
  paths: readonly (readonly ShirtPoint[])[];
  reason?: string;
  missingHeight?: { piece: string; size: string; setupOnly?: boolean };
  partnerCut?: { model: PieceGrading; outline: readonly ShirtPoint[] };
  stitchingPreview?: PairReading;
  localStitching?: string;
  a?: number;
  b?: number;
  target?: number;
  differenceMm?: number;
  differencePercent?: number;
  diagnostic?: SeamLengthDiagnostic;
  walkSource?: ShirtFixture;
  independent?: boolean;
  offsets?: Map<string, ShirtPoint>;
  notchIssue?: string;
  notchCounts?: ReturnType<typeof fittingNotches>['counts'];
  pleat?: ReturnType<typeof fittingNotches>['pleat'];
};
export function pairStatus(row: PairReading, unit: SeamLengthUnit, limit: number | undefined) {
  return seamReport(row, unit, limit).status;
}
export function pieceSeams(fixture: ShirtFixture, id: string) {
  return fixture.seams.filter(
    (s) =>
      !s.id.startsWith('layer:') &&
      seamChains(s)
        .flat()
        .some((side) => side.pieceId === id),
  );
}
function measured(row: PairReading, a: number, b: number, target?: number): PairReading {
  if (![a, b].every((v) => Number.isFinite(v) && v > 0))
    return { ...row, reason: 'Invalid length' };
  if (row.source === 'No target' || target === undefined || !Number.isFinite(target) || target <= 0)
    return { ...row, a, b, reason: 'No valid target' };
  const differenceMm = b - target;
  return { ...row, a, b, target, differenceMm, differencePercent: (100 * differenceMm) / target };
}

// Follow ordered stations across the closing edge. A copied grade carries the
// physical vertex IDs. Imported rings require actual links, even on equal counts.
function cutRun(side: ShirtSide, model: PieceGrading, size: string, ring: GradeScene['base']) {
  const base = model.rings.get(model.sheet.projectSize ?? model.sheet.base)!;
  const lineage = model.sheet.rows.find((r) => r.size === size)?.lineage;
  const mapped = new Map<string, string>();
  if (!lineage) {
    for (const [id, key] of base.bindings) {
      const other = ring.bindings.get(id);
      const links = model.sheet.anchors.find((a) => a.id === id)?.links;
      if (other && links?.every((l) => l.size !== size || l.source !== 'fitted'))
        mapped.set(key, other);
    }
  }
  const ids = side.vertexIds;
  const indices = ids.map((id) => ring.vertices.indexOf(lineage ? id : mapped.get(id) ?? ''));
  if (indices.length < 2 || indices.some((i) => i < 0)) return;
  const n = ring.vertices.length;
  const direction = signedArea(base.outline) * signedArea(ring.outline) < 0 ? -1 : 1;
  const samples = [ring.outline[indices[0]]];
  for (let i = 1; i < indices.length; i++) {
    const start = indices[i - 1];
    const count = ((indices[i] - start) * direction + n) % n;
    if (!count || samples.length + count > n + 1) return;
    // A trim is a fraction of the original edge. Do not apply it to a
    // shorter segment after insertion or resampling.
    if (count > 1 && ((i === 1 && side.trim?.[0]) || (i === indices.length - 1 && side.trim?.[1])))
      return;
    for (let k = 1; k <= count; k++) samples.push(ring.outline[(start + direction * k + n) % n]);
  }
  return trimSeamSamples(samples, side.trim);
}
function lineType(fixture: ShirtFixture, seam: ShirtSeam) {
  const types = new Set(
    seamChains(seam)
      .flat()
      .map((side) =>
        side.fitSewingSamples || shirtStitchingContour(fixture, side.pieceId) ? 'Sewing' : 'Cut',
      ),
  );
  return types.size === 1 ? [...types][0] : 'Mixed';
}
// A size assembly may add stations or move the piece origin. The import
// tolerance is too loose for live edits. Reject even small shape changes.
export function assemblyOffset(
  outline: readonly ShirtPoint[],
  piece: ShirtFixture['pieces'][number],
) {
  const ring = piece.contours[0].vertices.map((v) => v.pointMm);
  if (sameGradeOutline(outline, ring)) return { x: 0, y: 0 };
  const indices =
    matchRuleRing(outline, ring) ??
    (piece.nativeIndices && matchAssemblyRing(outline, ring, piece.nativeIndices));
  if (!indices || indices.length !== new Set(indices).size) return;
  const first = ring[indices[0]];
  const x = outline[0].x - first.x,
    y = outline[0].y - first.y;
  if (
    indices.some(
      (k, i) => Math.hypot(outline[i].x - ring[k].x - x, outline[i].y - ring[k].y - y) > 1e-6,
    )
  )
    return;
  return { x, y };
}

export function sheetPoint(row: PairReading, id: string, p: ShirtPoint) {
  const d = row.offsets?.get(id);
  return d ? { x: p.x + d.x, y: p.y + d.y } : p;
}

function recordedPair(
  row: PairReading,
  id: string,
  seam: ShirtSeam,
  fixture: ShirtFixture,
  info?: SeamLengthDiagnostic,
) {
  if (!info) return { ...row, reason: 'Missing seam path' };
  row.paths = info.sides
    .flat()
    .filter((s) => s.pieceId === id)
    .map((s) => s.samples.map((p) => sheetPoint(row, id, p)));
  const { warning, counts, pleat } = fittingNotches(fixture, info.passes ?? [{ seam }]);
  row.pleat = pleat;
  row.notchCounts = counts;
  if (warning)
    row.notchIssue =
      counts && counts[0] !== counts[1]
        ? 'Notches A ' + counts[0] + ' · B ' + counts[1] + ' · Check pairs'
        : warning;
  if (info.passes || row.line === 'Mixed' || (row.line === 'Cut' && seam.stitchOn === 'sewing'))
    return { ...row, reason: 'Review sewing paths' };
  if (seam.sectionEase?.length && !info.notches?.sections?.some((s) => s.easeMm !== undefined))
    return { ...row, reason: 'Review ease targets' };
  return measured(
    { ...row, diagnostic: info, walkSource: fixture },
    info.a,
    info.b,
    info.expectedB,
  );
}
function inspectHeightPair(
  fixture: ShirtFixture,
  parts: Map<string, PieceGrading>,
  size: string,
  seam: ShirtSeam,
  id: string,
  read: (source: ShirtFixture) => SeamLengthDiagnostic | undefined,
): PairReading | undefined {
  try {
    const check = heightStitching(fixture, parts, size, seam);
    if (!check) return;
    const { assembly, operation } = check;
    const pair = recordedPair(
      { size, line: 'Sewing', source: 'No target', paths: [] },
      id,
      operation,
      assembly,
      read(assembly),
    );
    if (!pair.walkSource || pair.notchIssue || pair.pleat || pair.diagnostic?.notches?.message)
      return;
    const plan = planSeamWalk(assembly, operation);
    if (plan.status !== 'ready' || plan.staleEase || plan.sections.length < 2) return;
    // Keep an open inspector only for these exact paths and marks, even if
    // the same height code is later reused or another piece becomes active.
    const localStitching = JSON.stringify([
      size,
      gridLabel(parts.get(id)!.sheet, size),
      operation,
      [...assembly.pieceFeatures.values()].map((f) => [f.seamAllowance, f.notches]),
    ]);
    return { ...pair, localStitching };
  } catch {
    // The pair of cut outlines is still useful if the stitching cannot be proven.
    return;
  }
}

export function pairReadings(
  fixture: ShirtFixture,
  model: PieceGrading,
  scene: GradeScene,
  seam: ShirtSeam,
  preview?: GradePreview,
  diagnostic?: (source: ShirtFixture) => SeamLengthDiagnostic | undefined,
  onlySize?: string,
  assemblies?: ReadonlyMap<string, FitEntry>,
  inspectHeight?: string,
): PairReading[] {
  const chains = seamChains(seam);
  const all = chains.flat();
  const id = model.sheet.pieceId;
  const parts = new Map<string, PieceGrading>([[id, preview?.layer ?? model]]);
  const extra = new Map(
    (preview?.others ?? []).map((edit) => [
      edit.model.sheet.pieceId,
      gradeScene(edit.model, undefined, edit),
    ]),
  );
  const edits = preview ? [preview, ...(preview.others ?? [])] : [];
  function ringFor(key: string, size: string) {
    if (key === id) return scene.rows.get(size)?.ring;
    return extra.get(key)?.rows.get(size)?.ring ?? parts.get(key)?.rings.get(size);
  }
  const source = targetSource(seam);
  const line = lineType(fixture, seam);
  const read =
    diagnostic ??
    ((f: ShirtFixture) => seamLengthDiagnostics(f).measured.find((d) => d.seam.id === seam.id));
  const unavailable = shirtUnverifiedStitchPieces(fixture, seam).length > 0;
  const base = model.sheet.projectSize ?? model.sheet.base;
  return scene.sheet.sizes
    .filter((s) => onlySize === undefined || s === onlySize)
    .map((size): PairReading => {
      const row: PairReading = { size, line, source, paths: [] };
      try {
        if (unavailable) return { ...row, reason: 'Unverified stitching' };
        for (const { pieceId } of all) {
          if (!parts.has(pieceId))
            parts.set(pieceId, readPieceGrading(model.fixture, model.workspace, pieceId));
          const part = parts.get(pieceId)!;
          if (!samePosition(model.sheet, part.sheet, size) || !part.rings.has(size)) {
            const name =
              fixture.pieceDisplayNames.get(pieceId) ??
              fixture.panelLayout?.labels?.[pieceId] ??
              pieceId;
            const label = gridLabel(model.sheet, size);
            const cell = model.sheet.heightGrid?.cells.find((c) => c.key === size);
            const grid = part.sheet.heightGrid;
            if (cell) {
              const other = grid && gridKey(grid, cell.size, cell.height);
              if (other && other !== size && part.rings.has(other))
                return { ...row, reason: 'Check DXF codes for ' + label + ' on ' + name };
              if (other === size)
                return { ...row, reason: 'Missing cut for ' + label + ' on ' + name };
              if (part.sheet.sizes.includes(size) || part.sheet.omitted?.includes(size))
                return { ...row, reason: 'Check DXF codes for ' + label + ' on ' + name };
              return {
                ...row,
                reason: 'No ' + label + ' on ' + name,
                missingHeight:
                  !part.sheet.constant && part.rings.has(cell.size) && !part.stale.has(cell.size)
                    ? { piece: pieceId, size: cell.size }
                    : undefined,
              };
            }
            return {
              ...row,
              missingHeight:
                model.sheet.heightGrid &&
                !grid &&
                !part.sheet.constant &&
                part.rings.has(size) &&
                !part.stale.has(size)
                  ? { piece: pieceId, size, setupOnly: true }
                  : undefined,
              reason: part.rings.has(size)
                ? 'Check size and height'
                : 'No ' + label + ' on ' + name,
            };
          }
          if (part.stale.has(size) || part.stale.has(base))
            return { ...row, reason: 'Review bindings' };
          if (
            edits.some(
              (edit) =>
                pieceId !== edit.model.sheet.pieceId &&
                edit.changes.has(size) &&
                edit.pieces.includes(pieceId),
            )
          )
            return { ...row, reason: 'Awaiting mirror update' };
        }
        // Even the project-size geometry can refer to two different primary heights.
        if (
          size === base &&
          !edits.some(
            (edit) =>
              edit.changes.has(size) && all.some((side) => edit.pieces.includes(side.pieceId)),
          )
        )
          return recordedPair(row, id, seam, fixture, read(fixture));
        // Size Range can supply a complete assembly, including its own
        // notch plan and ease targets. Never use a saved path after a draft
        // displaces either side, or substitute the base target for a missing one.
        const entry = assemblies?.get(size);
        if (entry?.issue) return { ...row, reason: entry.issue };
        const saved = entry?.fixture ?? fixture.chestGradeFixtures?.get(size);
        // The separate 2D preview never supplies production or fitting data.
        if (!saved && model.sheet.heightGrid?.cells.some((cell) => cell.key === size)) {
          const others = [...parts.keys()].filter((piece) => piece !== id);
          const outline = others.length === 1 && ringFor(others[0], size)?.outline;
          if (outline) row.partnerCut = { model: parts.get(others[0])!, outline };
          if (
            outline &&
            inspectHeight === size &&
            !edits.length &&
            all.every(({ pieceId }) =>
              sameGradeOutline(
                ringFor(pieceId, size)?.outline,
                parts.get(pieceId)?.rings.get(size)?.outline,
              ),
            )
          ) {
            row.stitchingPreview = inspectHeightPair(fixture, parts, size, seam, id, read);
          }
        }
        for (const { pieceId } of all) {
          const owner = parts.get(pieceId)!;
          const local = owner.sheet.rows.find((r) => r.size === size);
          const edit = edits.find((e) => e.model.sheet.pieceId === pieceId);
          const updated =
            edit?.sewingPreview?.get(size) ??
            edit?.facingSheet?.rows.find((r) => r.size === size)?.facing?.sewing;
          if (!updated && !local?.allowance && !local?.facing) continue;
          const sewing = updated ?? owner.fixture.gradeArtwork?.get(pieceId)?.get(size)?.sewing;
          if (!saved || !sewing || !sameGradeOutline(sewing, shirtStitchingContour(saved, pieceId)))
            return { ...row, reason: 'Review updated sewing paths' };
        }
        if (saved) {
          const operation = saved.seams.find((s) => s.id === seam.id);
          const pieces = seamChains(seam).map((chain) => chain.map((s) => s.pieceId));
          if (
            saved.projection.sizeToken !== size ||
            !operation ||
            !seamChains(operation).every(
              (chain, i) =>
                chain.length === pieces[i].length &&
                chain.every((side, j) => side.pieceId === pieces[i][j]),
            )
          )
            return { ...row, reason: 'Review size operation' };
          row.line = lineType(saved, operation);
          row.source = targetSource(operation);
          if (shirtUnverifiedStitchPieces(saved, operation).length)
            return { ...row, reason: 'Unverified stitching' };
          const offsets = new Map<string, ShirtPoint>();
          const current = all.every(({ pieceId }) => {
            const piece = saved.pieces.find((p) => p.pieceId === pieceId);
            const outline = ringFor(pieceId, size)?.outline;
            let delta = outline && piece && assemblyOffset(outline, piece);
            // A saved independent contour deliberately departs from its grading
            // rule. Prove the unedited assembly matches the sheet, then use its
            // origin for the edited seam. Never substitute it for a live draft.
            const doc = entry?.document;
            if (
              !delta &&
              outline &&
              piece &&
              entry?.independent &&
              doc?.fixture === saved &&
              !edits.length &&
              doc.edits[pieceId]?.moves.length
            ) {
              const original = doc.raw.pieces.find((p) => p.pieceId === pieceId);
              if (
                original &&
                original.contours[0].vertices.length === piece.contours[0].vertices.length &&
                original.contours[0].vertices.every(
                  (v, i) => v.vertexId === piece.contours[0].vertices[i].vertexId,
                )
              ) {
                delta = assemblyOffset(outline, original);
                if (delta) row.independent = true;
              }
            }
            if (!delta) return false;
            if (delta.x || delta.y) offsets.set(pieceId, delta);
            return true;
          });
          if (current) {
            if (offsets.size) row.offsets = offsets;
            const review = reviewNotches(fixture, saved, operation, parts, size);
            if (!review) return { ...row, reason: 'Review updated notch pairs' };
            return recordedPair(row, id, review.operation, review.assembly, read(review.assembly));
          }
          if (
            row.line !== 'Cut' ||
            line !== 'Cut' ||
            row.source !== source ||
            operation.stitchOn !== seam.stitchOn ||
            !seamChains(operation)
              .flat()
              .every(
                (side, i) =>
                  side.vertexIds.length === all[i].vertexIds.length &&
                  side.vertexIds.every((key, k) => key === all[i].vertexIds[k]) &&
                  (side.trim?.[0] ?? 0) === (all[i].trim?.[0] ?? 0) &&
                  (side.trim?.[1] ?? 0) === (all[i].trim?.[1] ?? 0),
              )
          )
            return { ...row, reason: 'Size paths changed' };
        }
        for (const { pieceId } of all) {
          if (parts.get(pieceId)?.sheet.marks?.some((m) => m.size === size && m.kind === 'notches'))
            return { ...row, reason: 'Review updated notch pairs' };
          if (
            line !== 'Cut' ||
            seam.stitchOn === 'sewing' ||
            shirtGeneratedCut(fixture, pieceId) ||
            fixture.gradeArtwork?.get(pieceId)?.get(size)?.sewing ||
            seam.foldPly ||
            seam.foldReflection ||
            seam.sectionEase?.length ||
            seam.notchSections
          )
            return { ...row, reason: 'Requires graded sewing paths' };
        }
        const paths: (readonly ShirtPoint[])[] = [];
        const totals = chains.map((chain) =>
          chain.reduce((sum, side) => {
            const part = parts.get(side.pieceId)!;
            const ring = ringFor(side.pieceId, size);
            const vertices = part.fixture.pieces.find((p) => p.pieceId === side.pieceId)
              ?.contours[0].vertices;
            const original = side.vertexIds.map(
              (key) => vertices?.find((v) => v.vertexId === key)?.pointMm,
            );
            if (!ring || original.some((p) => !p)) return NaN;
            const ref = trimSeamSamples(original as ShirtPoint[], side.trim);
            if (
              ref.length !== side.samples.length ||
              ref.some((p, i) => dist(p, side.samples[i]) > 1e-5)
            )
              return NaN;
            const samples = cutRun(side, part, size, ring);
            if (!samples) return NaN;
            if (part.sheet.pieceId === id) paths.push(samples);
            return sum + (pathOf(samples, false)?.total ?? NaN);
          }, 0),
        );
        if (!totals.every(Number.isFinite)) return { ...row, reason: 'Match cut stations' };
        return measured(
          { ...row, paths },
          totals[0],
          totals[1],
          totals[0] * (seam.plannedRatio ?? 1),
        );
      } catch {
        return { ...row, reason: 'Review seam geometry' };
      }
    });
}

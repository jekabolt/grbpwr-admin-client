import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { anchorIndices, assertGradeOutline } from './contour';
import {
  cornerPairs,
  localReference,
  registeredCuts,
  type ContourSet,
  type Pair,
} from './contour-files';
import { gradeSheetSchema, saveGradeOutlines, type GradeSheet, type GradeRow } from './document';
import { readPieceGrading, type PieceGrading } from './operations';
import { type RevisionReview, compareRevision } from './revision';
import { fitRevision, revisionToleranceMm } from './revision-fit';

type Outline = readonly ShirtPoint[];
type Source = NonNullable<GradeRow['revision']>;
type ReviewRow = RevisionReview['rows'][number];

function bindCorners(
  model: PieceGrading,
  sheet: GradeSheet,
  size: string,
  positions: Pair[],
  local: Outline,
  manual: boolean,
) {
  const base = model.rings.get(sheet.base)!;
  const anchors = sheet.anchors.slice();
  const ids = new Set(anchors.map((a) => a.id));
  const sources = new Map(
    anchors.flatMap((a) =>
      a.links.filter((l) => l.size === sheet.base).map((l) => [l.index, a] as const),
    ),
  );
  const occupied = new Map(
    anchors.flatMap((a) =>
      a.links.filter((l) => l.size === size).map((l) => [l.index, a] as const),
    ),
  );
  const source = manual ? ('confirmed' as const) : ('fitted' as const);
  let n = 1,
    restored = 0;
  for (const [i, j] of positions) {
    const current = sources.get(i);
    const existing = current?.links.find((l) => l.size === size);
    if (existing || occupied.has(j)) {
      if (manual && existing?.index !== j)
        throw new Error(size + ' · Review the existing binding for V' + (j + 1) + '.');
      continue;
    }
    const target = { size, index: j, at: local[j], source };
    if (current)
      anchors[anchors.indexOf(current)] = { ...current, links: [...current.links, target] };
    else {
      while (ids.has('P' + n)) n++;
      const id = 'P' + n++;
      ids.add(id);
      anchors.push({
        id,
        links: [
          {
            size: sheet.base,
            index: i,
            at: base.outline[i],
            source,
            vertexId: sheet.projectSize ? undefined : base.vertices[i],
          },
          target,
        ],
      });
    }
    restored++;
  }
  return { sheet: { ...sheet, anchors }, restored };
}

export function reviewContourSet(model: PieceGrading, set: ContourSet): RevisionReview {
  const { workspace, fixture } = model;
  const { pieceId, base } = model.sheet;
  if (model.sheet.constant || model.stale.has(base))
    throw new Error('Review the base and its bindings first.');
  if (workspace.symmetryLinks?.some((l) => l.a === pieceId || l.b === pieceId))
    throw new Error('Review the mirror pair together before importing.');
  const sample = model.rings.get(base)!.outline;
  const input = registeredCuts(model, set);
  if (!input.length) throw new Error('Assign at least one non-base cut to ' + pieceId + '.');
  const expected = new Set([...model.sheet.sizes, ...input.map((r) => r.size)]);
  const sizes = set.order.filter((s) => expected.has(s));
  if (
    new Set(sizes).size !== expected.size ||
    sizes.length !== expected.size ||
    model.sheet.sizes.some((s, i) => sizes.filter((t) => model.sheet.sizes.includes(t))[i] !== s)
  )
    throw new Error('Include every size once and keep the existing order.');
  if (model.sheet.group && sizes.length !== model.sheet.sizes.length)
    throw new Error('Reserve the new size in the size group first.');
  let sheet = { ...model.sheet, sizes };
  const additions = new Map<string, Outline>();
  const issues: RevisionReview['issues'] = [];
  const data: { size: string; previous: Outline; local: Outline; revision: Source }[] = [];
  let restored = 0;
  for (const { file, cut, size, offset, points } of input) {
    const saved = sheet.rows.find((r) => r.size === size);
    const current = model.rings.get(size);
    const previous = localReference(model, size);
    const prior = saved?.revision?.registration;
    if (
      current &&
      !cut.pairs &&
      prior &&
      saved?.revision?.digest === file.digest &&
      prior.block === cut.block &&
      prior.size === cut.token &&
      prior.mmPerUnit === file.scale &&
      dist(prior.offset, offset) < 1e-6
    )
      continue;
    if (
      sheet.locked.includes(size) ||
      sheet.projectSize === size ||
      saved?.facing ||
      model.stale.has(size) ||
      sheet.omitted?.includes(size) ||
      saved?.lineage ||
      saved?.splits?.length ||
      saved?.derived
    )
      throw new Error(size + ' · Protected or derived cut. Review the size or exclude it.');
    if (current && current.outline.length !== previous.length)
      throw new Error(size + ' · Review changed stations.');
    const pairs = cut.pairs ?? cornerPairs(previous, points);
    const fitted = fitRevision(previous, points, pairs);
    if (!fitted)
      throw new Error(size + ' · Match at least three distinct points in contour order.');
    if (current && fitted.mm > revisionToleranceMm)
      throw new Error(
        size +
          ' · Fit error ' +
          fitted.mm.toFixed(3) +
          ' mm at file V' +
          (fitted.peak + 1) +
          '. Check the matches.',
      );
    const outline = current ? fitted.outline : points;
    const local = current?.outline ?? points;
    assertGradeOutline(outline, local);
    const revision: Source = {
      file: file.file,
      digest: file.digest,
      source: 'contour',
      outline,
      registration: {
        size: cut.token,
        block: cut.block,
        offset,
        mmPerUnit: file.scale!,
        matches: pairs.map(([i, j]) => ({
          index: i,
          at: previous[i],
          fileAt: points[j],
          manual: !!cut.pairs,
        })),
      },
      fit: current ? { mm: fitted.mm, peak: fitted.peak, vertices: points.length } : undefined,
    };
    if (!current) additions.set(size, points);
    // Existing size registration maps the previous file to this one. Its
    // correspondence to the grading base is a different pair of rings.
    const binds = current ? cornerPairs(sample, saved?.original ?? current.outline) : pairs;
    const bound = bindCorners(model, sheet, size, binds, local, !current && !!cut.pairs);
    sheet = bound.sheet;
    restored += bound.restored;
    if (
      current &&
      !bound.restored &&
      !cut.pairs &&
      previous.every((p, i) => dist(p, outline[i]) < 1e-5)
    )
      continue;
    if (
      current &&
      !bound.restored &&
      saved?.revision &&
      JSON.stringify(saved.revision.registration) === JSON.stringify(revision.registration) &&
      previous.every((p, i) => dist(p, outline[i]) < 1e-5)
    )
      continue;
    data.push({ size, local, previous: current ? previous : points, revision });
  }
  const name = [...new Set(input.map((r) => r.file.file))].join(' + ');
  const fileMarks = input.flatMap(({ size, cut }) =>
    cut.marks?.length ? [{ size, details: cut.marks }] : [],
  );
  if (!data.length) return { model, rows: [], issues, name, fileMarks };
  const state = saveGradeOutlines(workspace, gradeSheetSchema.parse(sheet), additions);
  const contours = new Map(fixture.gradeContours);
  contours.set(pieceId, new Map([...(contours.get(pieceId) ?? []), ...additions]));
  const prepared = readPieceGrading({ ...fixture, gradeContours: contours }, state, pieceId);
  const rows: ReviewRow[] = data.map((row) => ({
    ...row,
    indices: anchorIndices(prepared.rings.get(row.size)!),
    ...compareRevision(row.previous, row.local, row.revision.outline),
  }));
  const kept = sizes.filter((size) => size !== base && !input.some((r) => r.size === size));
  if (kept.length) issues.push({ size: kept.join(', '), reason: 'Kept in project' });
  return {
    model: prepared,
    originalModel: model,
    fileMarks,
    rows,
    issues,
    name,
    added: [...additions.keys()],
    restored,
  };
}

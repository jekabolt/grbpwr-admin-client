import type { WorkspacePatternGeometry } from '../workspace-pieces';
import {
  gradeRow,
  gradeSheetSchema,
  saveGradeOutlines,
  saveGradeSheet,
  type GradeLink,
} from './document';
import { groupMembers, linkedIds } from './groups';
import { gridKey, heightSizes, heightGridSchema, heightCode, type HeightGrid } from './height-grid';
import { readPieceGrading, type PieceGrading } from './operations';
import { notchSources } from './allowance-notches';
import { allowanceArtwork } from './allowance-stations';
import { resolveAllowance } from './allowance-rule';
import { copyHeightArtwork } from './height-artwork';
import { shirtConstructionFeatures } from '../sewing';

function members(model: PieceGrading) {
  const { sheet, workspace, fixture } = model;
  if (sheet.constant) throw Error('Choose a graded group member.');
  const ids = new Set(groupMembers(model).flatMap((s) => linkedIds(workspace, s.pieceId)));
  if (!ids.has(sheet.pieceId)) throw Error('Review the size group.');
  return [...ids].map((id) => {
    const other = id === sheet.pieceId ? model : readPieceGrading(fixture, workspace, id);
    if (
      other.sheet.base !== sheet.base ||
      JSON.stringify(other.sheet.sizes) !== JSON.stringify(sheet.sizes) ||
      JSON.stringify(other.sheet.heightGrid) !== JSON.stringify(sheet.heightGrid)
    )
      throw Error('Check the size and height grid on ' + id + '.');
    return other;
  });
}

export function configureHeights(model: PieceGrading, primary: number, heights: number[]) {
  const previous = model.sheet.heightGrid;
  if (previous && primary !== previous.primary)
    throw Error('Keep the original height on this grid.');
  const parsed = heightGridSchema.safeParse({
    primary,
    heights: [...heights].sort((a, b) => a - b),
    cells: previous?.cells ?? [],
  });
  if (!parsed.success)
    throw Error('Include the original height and every used height once, in whole cm.');
  const grid = parsed.data;
  if (previous && grid.heights.join() === previous.heights.join())
    throw Error('These heights already match.');
  return members(model).reduce(
    (state, { sheet }) =>
      saveGradeSheet(state, gradeSheetSchema.parse({ ...sheet, heightGrid: grid })),
    model.workspace,
  );
}

function copyMember(
  state: WorkspacePatternGeometry,
  model: PieceGrading,
  grid: HeightGrid,
  key: string,
  from: string,
) {
  const { sheet, rings, stale } = model;
  if (
    sheet.omitted?.includes(key) ||
    sheet.sizes.includes(key) ||
    rings.has(key) ||
    model.fixture.gradeContours.get(sheet.pieceId)?.has(key)
  )
    throw Error('This size code already exists on ' + sheet.pieceId + '.');
  const updated = { ...sheet, sizes: [...sheet.sizes, key], heightGrid: grid };
  if (sheet.constant) return saveGradeSheet(state, gradeSheetSchema.parse(updated));
  const source = rings.get(from);
  if (!source || stale.has(from) || stale.has(sheet.base))
    throw Error('Check the source size on ' + sheet.pieceId + ' / ' + from + '.');
  const row = sheet.rows.find((r) => r.size === from);
  const lineage = from === (sheet.projectSize ?? sheet.base) ? [...source.vertices] : row?.lineage;
  const anchors = sheet.anchors.map((anchor) => {
    const vertex = source.bindings.get(anchor.id);
    // An imported unmatched point is not evidence for a new binding.
    if (!vertex) return anchor;
    const index = source.vertices.indexOf(vertex);
    const link: GradeLink = {
      size: key,
      index,
      vertexId: lineage?.[index],
      at: source.outline[index],
      source: 'created',
    };
    return { ...anchor, links: [...anchor.links, link] };
  });
  let allowance = row?.allowance;
  let marks = sheet.marks;
  const art = model.fixture.gradeArtwork?.get(sheet.pieceId)?.get(from);
  const features =
    from === (sheet.projectSize ?? sheet.base)
      ? shirtConstructionFeatures(model.fixture, sheet.pieceId)
      : art?.features;
  if (allowance?.notchCuts) {
    // The target has no DXF block of its own. Preserve the stroke witnesses,
    // including the original hidden by a local rule, independently of the
    // source height. Check every member before publishing the group.
    if (!art?.features || art.features.notches.length !== allowance.notchCuts.length)
      throw Error('Review the cut notches on ' + sheet.pieceId + ' / ' + from + '.');
    const origins = allowance.notchOrigins ?? notchSources(art.features.notches);
    allowance = { ...allowance, notchOrigins: origins };
    const { sewing, stations } = resolveAllowance(allowance, source.outline);
    allowanceArtwork(art, sewing, source.outline, allowance.notchCuts, stations, origins);
    const rules = marks?.filter((m) => m.size === from && m.kind === 'notches');
    if (marks && rules?.length) marks = [...marks, ...rules.map((r) => ({ ...r, size: key }))];
  }
  const next = gradeRow({ ...updated, anchors, marks }, key, {
    lineage,
    allowance,
    heightArtwork: copyHeightArtwork(features, allowance),
  });
  return saveGradeOutlines(state, next, new Map([[key, source.outline]]));
}

// The first height uses the original size codes. Allocate exactly one
// contour per graded member, even when other cells on this line are empty.
export function addHeightCell(
  model: PieceGrading,
  size: string,
  height: number,
  from = size,
  code?: string,
) {
  const { sheet } = model;
  const grid = sheet.heightGrid;
  if (
    !grid ||
    !heightSizes(sheet).includes(size) ||
    !grid.heights.includes(height) ||
    gridKey(grid, size, height)
  )
    throw Error('Choose an empty size and height.');
  if (from !== size && !grid.cells.some((c) => c.key === from && c.size === size))
    throw Error('Copy from the same size.');
  const key = code?.trim() || heightCode(sheet, size, height);
  if (!/^[A-Z0-9]{1,16}$/.test(key) || key === 'UNI')
    throw Error('Use 1–16 uppercase letters or digits for the DXF code.');
  const next = { ...grid, cells: [...grid.cells, { size, height, key }] };
  const state = members(model).reduce(
    (s, member) => copyMember(s, member, next, key, from),
    model.workspace,
  );
  return { state, key };
}

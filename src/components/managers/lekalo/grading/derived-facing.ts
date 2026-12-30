import { dist, pathOf, signedArea } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import { planFacingGeometry, planFacingPath } from '../facing-geometry';
import { shirtHasUnverifiedStitchContour, shirtStitchingContour } from '../sewing';
import { seamCornerIndices } from '../seam-span';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { symmetryMatch } from '../symmetry';
import { targetIndices } from './mirror';
import { applyGradeOverlays, gradeRow, saveGradeOutlines, type GradeSheet } from './document';
import { dependencyOrder } from './dependency-graph';
import { gradedSewing } from './allowance-rule';
import { readPieceGrading, type PieceGrading, type GradeEditPreview } from './operations';
import {
  facingParams,
  type FacingRecipe,
  type FacingParams,
  type FacingRow,
} from './facing-params';

type Ring = readonly ShirtPoint[];
type Segment = Pick<FacingRow, 'start' | 'end' | 'reverse'>;
type Selection = { sourceSize: string; size: string; edge?: Segment; params?: FacingParams };
const same = (a: Ring | undefined, b: Ring) =>
  !!a && a.length === b.length && a.every((p, i) => dist(p, b[i]) < 1e-6);
const physical = (s: GradeSheet) => s.projectSize ?? s.base;
const error = (id: string, size: string, why: string) => new Error(id + ' / ' + size + ' · ' + why);
export function interval(ring: Ring, edge: Segment) {
  const { start, end, reverse } = edge;
  const direction = reverse ? -1 : 1;
  if (!ring[start] || !ring[end] || start === end)
    throw new Error('Review the selected facing interval.');
  const count = ((end - start) * direction + ring.length) % ring.length;
  const points = Array.from(
    { length: count + 1 },
    (_, i) => ring[(start + direction * i + ring.length) % ring.length],
  );
  return { points, insideSign: Math.sign(signedArea(ring)) * direction };
}

export function facingEdges(ring: Ring) {
  const corners = seamCornerIndices(ring);
  const stops = corners.length >= 2 ? corners : ring.map((_, i) => i);
  return stops.map((start, i) => {
    const edge = { start, end: stops[(i + 1) % stops.length], reverse: false };
    const { points } = interval(ring, edge);
    const length = pathOf(points, false)?.total ?? 0;
    return { edge, points, length };
  });
}
export function facingSource(model: PieceGrading) {
  const { workspace, fixture, sheet } = model;
  const part = workspace.pieces.find((p) => p.id === sheet.pieceId);
  const recipe = part?.facing;
  if (!part || !recipe) throw new Error('Choose a facing created from an edge.');
  const original = planFacingGeometry(fixture, recipe);
  if (
    !same(original.recipe?.path, recipe.path) ||
    !same(part.outline, original.cut) ||
    !same(part.sewing, original.sewing)
  )
    throw new Error('The original facing or source edge changed. Review the working size.');
  const parent = readPieceGrading(fixture, workspace, recipe.pieceId);
  return { recipe, parent };
}
export function sourceRing(
  parent: PieceGrading,
  role: FacingRecipe['reference']['role'],
  size: string,
) {
  const { fixture, sheet } = parent;
  if (shirtHasUnverifiedStitchContour(fixture, sheet.pieceId))
    throw new Error('Verify the sewing contour first.');
  if (physical(sheet) === size || !parent.rings.has(size) || parent.stale.has(size))
    throw error(sheet.pieceId, size, 'Review the graded source cut.');
  const seam = fixture.gradeArtwork?.get(sheet.pieceId)?.get(size)?.sewing;
  if (role === 'sewing-boundary') {
    if (!seam?.length) throw error(sheet.pieceId, size, 'Missing graded sewing contour.');
    return seam;
  }
  if (seam?.length || shirtStitchingContour(fixture, sheet.pieceId))
    throw error(sheet.pieceId, size, 'Select the verified sewing edge.');
  return parent.rings.get(size)!.outline;
}

// Only copied vertex identities or two confirmed endpoint bindings carry a
// cut interval across sizes. A measured sewing contour needs its own match.
export function automaticEdge(
  parent: PieceGrading,
  recipe: FacingRecipe,
  size: string,
): Segment | undefined {
  if (recipe.reference.role !== 'cut-boundary') return;
  const sample = parent.rings.get(physical(parent.sheet))!;
  const row = parent.rings.get(size);
  if (!row) return;
  const lineage = parent.sheet.rows.find((r) => r.size === size)?.lineage;
  function map(id: string) {
    const key = [...sample.bindings].find(([, v]) => v === id)?.[0];
    if (key) return row!.vertices.indexOf(row!.bindings.get(key) ?? '');
    return lineage?.indexOf(id) ?? -1;
  }
  const start = map(recipe.reference.from),
    end = map(recipe.reference.to);
  if (start < 0 || end < 0 || start === end) return;
  return { start, end, reverse: signedArea(sample.outline) * signedArea(row.outline) < 0 };
}
export function boundFacingEdge(
  parent: PieceGrading,
  recipe: FacingRecipe,
  size: string,
  source: Ring,
  current?: FacingRow,
): Segment | undefined {
  if (
    current?.sourceSize === size &&
    current.sourceId === recipe.pieceId &&
    current.role === recipe.reference.role &&
    source.length === current.source.length &&
    Math.sign(signedArea(source)) === Math.sign(signedArea(current.source)) &&
    same(interval(source, current).points, interval(current.source, current).points)
  )
    return current;
  if (current?.manual) return;
  return automaticEdge(parent, recipe, size);
}
function build(
  row: Pick<FacingRow, 'role' | 'sourceId' | 'sourceSize' | 'manual'> & FacingParams & Segment,
  ring: Ring,
) {
  const params = facingParams.parse(row);
  const geometry = planFacingPath(interval(ring, row), params);
  const { start, end, reverse, sourceId, sourceSize, role } = row;
  const facing: FacingRow = {
    ...params,
    sourceId,
    sourceSize,
    role,
    manual: row.manual,
    start,
    end,
    reverse,
    source: [...ring],
    sewing: [...geometry.sewing],
    state: 'follow',
    length: geometry.sourceLengthMm,
  };
  return { facing, cut: geometry.cut };
}
function writable(model: PieceGrading, size: string) {
  const { sheet, workspace } = model,
    id = sheet.pieceId;
  if (
    sheet.constant ||
    sheet.base === size ||
    physical(sheet) === size ||
    sheet.locked.includes(size) ||
    workspace.symmetryLinks?.some((p) => p.a === id || p.b === id)
  )
    throw error(id, size, 'Protected facing size.');
}
function replaceable(model: PieceGrading, size: string) {
  const { sheet } = model;
  if (
    sheet.anchors.some((a) => a.links.some((l) => l.size === size)) ||
    sheet.marks?.some((m) => m.size === size) ||
    sheet.prints?.some((m) => m.size === size) ||
    model.workspace.grading?.fasteners?.some((p) =>
      [p.a, p.b].some((t) => t.pieceId === sheet.pieceId && t.size === size),
    )
  )
    throw error(
      sheet.pieceId,
      size,
      'Review existing matches and marks before rebuilding the facing.',
    );
}
export function previewFacing(
  model: PieceGrading,
  action: 'link' | 'freeze' | 'resume' | 'unlink',
  picks: Selection[],
): GradeEditPreview {
  const { fixture, workspace } = model;
  let { sheet } = model;
  const id = sheet.pieceId;
  const rows = new Map<string, Ring>();
  const targets = picks.map((p) => p.size);
  if (!targets.length || targets.length !== new Set(targets).size)
    throw new Error('Choose distinct facing sizes.');
  const data = action === 'link' || action === 'resume' ? facingSource(model) : undefined;
  const lengths: number[] = [];
  for (const pick of picks) {
    const { size, sourceSize } = pick;
    writable(model, size);
    const current = sheet.rows.find((r) => r.size === size)?.facing;
    if (action !== 'link' && (!current || current.state === 'detached'))
      throw error(id, size, 'Choose a linked facing.');
    if (!data) {
      sheet = gradeRow(sheet, size, {
        facing: { ...current!, state: action === 'freeze' ? 'frozen' : 'detached' },
      });
      continue;
    }
    const { parent, recipe } = data;
    if (model.rings.has(size) && !current)
      throw error(id, size, 'This size already has an independent cut.');
    if (current?.state === 'detached')
      throw error(id, size, 'Keep the independent cut or remove its size first.');
    if (!sheet.sizes.includes(size)) {
      if (sheet.group || sheet.omitted?.includes(size) || !parent.sheet.sizes.includes(size))
        throw error(id, size, 'Add the size in Sizes first.');
      const n = parent.sheet.sizes.indexOf(size);
      const sizes = sheet.sizes.slice();
      const i = sizes.findIndex((s) => parent.sheet.sizes.indexOf(s) > n);
      sizes.splice(i < 0 ? sizes.length : i, 0, size);
      sheet = { ...sheet, sizes };
    }
    replaceable(model, size);
    const role = recipe.reference.role;
    const source = sourceRing(parent, role, sourceSize);
    const edge = pick.edge ?? boundFacingEdge(parent, recipe, sourceSize, source, current);
    if (!edge) throw error(id, size, 'Confirm the source edge for this size.');
    const { cut, facing } = build(
      {
        ...edge,
        manual: pick.edge ? true : current?.manual,
        ...facingParams.parse(pick.params ?? current ?? recipe),
        sourceId: recipe.pieceId,
        sourceSize,
        role,
      },
      source,
    );
    rows.set(size, cut);
    sheet = gradeRow(sheet, size, { facing });
    lengths.push(facing.length);
  }
  const next = saveGradeOutlines(workspace, sheet, rows);
  dependencyOrder(
    next.grading?.dependencies ?? [],
    next.symmetryLinks,
    next.pieces,
    next.grading?.sheets,
  );
  const gradeContours = new Map(fixture.gradeContours);
  gradeContours.set(id, new Map([...(gradeContours.get(id) ?? []), ...rows]));
  const updated = applyGradeOverlays({ ...fixture, gradeContours }, next);
  const layer = readPieceGrading(updated, next, id);
  checkGradeFacings(updated, next);
  const range = [...new Set(lengths.map((n) => n.toFixed(2)))].sort(
    (a, b) => Number(a) - Number(b),
  );
  const details = targets.length === 1 ? targets[0] : targets.length + ' SIZES';
  const joined = range.length > 1 ? range[0] + '–' + range.at(-1) : range[0];
  return {
    model,
    pointId: '',
    targets,
    pieces: [id],
    changes: new Map(),
    layer,
    facingNote:
      'FACING · ' +
      action.toUpperCase() +
      ' · ' +
      details +
      (joined ? ' · JOIN ' + joined + ' mm' : ''),
  };
}
function validateSource(model: PieceGrading, row: FacingRow, size: string) {
  const current = sourceRing(model, row.role, row.sourceSize);
  if (
    current.length !== row.source.length ||
    !same(interval(current, row).points, interval(row.source, row).points) ||
    Math.sign(signedArea(current)) !== Math.sign(signedArea(row.source))
  )
    throw error(model.sheet.pieceId, size, 'The facing source changed. Match the edge again.');
  return current;
}
export function checkGradeFacings(fixture: ShirtFixture, state: WorkspacePatternGeometry) {
  for (const sheet of state.grading?.sheets ?? []) {
    const linked = sheet.rows.filter((r) => r.facing?.state === 'follow');
    if (!linked.length) continue;
    const child = readPieceGrading(fixture, state, sheet.pieceId);
    const { parent, recipe } = facingSource(child);
    for (const { size, facing } of linked) {
      const f = facing!;
      if (recipe.pieceId !== f.sourceId || recipe.reference.role !== f.role)
        throw error(sheet.pieceId, size, 'Review the facing source.');
      const source = validateSource(parent, f, size);
      const next = build(f, source);
      if (
        !same(child.rings.get(size)?.outline, next.cut) ||
        !same(f.sewing, next.facing.sewing) ||
        Math.abs(next.facing.length - f.length) > 1e-6
      )
        throw error(sheet.pieceId, size, 'Freeze or unlink the facing before changing its cut.');
    }
  }
}
function movedSource(parent: PieceGrading, size: string, edit: GradeEditPreview) {
  const moved = edit.changes.get(size)!;
  if (edit.model.sheet.pieceId === parent.sheet.pieceId) return moved;
  const find = (id: string) => parent.fixture.pieces.find((p) => p.pieceId === id)!;
  const match = symmetryMatch(find(edit.model.sheet.pieceId), find(parent.sheet.pieceId));
  if (!match) throw new Error('Check the mirrored facing source.');
  const indices = targetIndices(
    moved,
    edit.model.rings.get(size)!.outline,
    parent.rings.get(size)!.outline,
    match,
  );
  const mapped: ShirtPoint[] = [];
  indices.forEach((j, i) => {
    mapped[j] = match.map(moved[i]);
  });
  return mapped;
}
export function withFacingFollowers(preview: GradeEditPreview): GradeEditPreview {
  const { fixture, workspace } = preview.model;
  const withSewing = (edit: GradeEditPreview) => {
    const sewingPreview = new Map<string, Ring>();
    for (const [size, cut] of edit.changes) {
      const rule = edit.model.sheet.rows.find((r) => r.size === size)?.allowance;
      if (rule) sewingPreview.set(size, gradedSewing(rule, cut));
    }
    return sewingPreview.size ? { ...edit, sewingPreview } : edit;
  };
  if (
    [preview, ...(preview.others ?? [])].some((e) => e.model.sheet.rows.some((r) => r.allowance))
  ) {
    preview = { ...withSewing(preview), others: preview.others?.map(withSewing) };
  }
  const sheets = workspace.grading?.sheets;
  if (!sheets?.some((s) => s.rows.some((r) => r.facing))) return preview;
  const edits = [preview, ...(preview.others ?? [])];
  const byId = new Map(edits.flatMap((e) => e.pieces.map((id) => [id, e] as const)));
  const additions: GradeEditPreview[] = [];
  for (const sheet of sheets) {
    const id = sheet.pieceId;
    const direct = byId.get(id);
    let child: PieceGrading | undefined;
    let parent: PieceGrading | undefined;
    const changes = new Map<string, Ring>();
    let updated = sheet;
    for (const { size, facing: f } of sheet.rows) {
      if (!f || f.state === 'detached') continue;
      if (direct?.changes.has(size)) throw error(id, size, 'Unlink before changing a derived cut.');
      const edit = byId.get(f.sourceId);
      if (f.state !== 'follow' || !edit?.changes.has(f.sourceSize) || f.role !== 'cut-boundary')
        continue;
      if (direct) throw error(id, size, 'Review the source and facing separately.');
      child ??= readPieceGrading(fixture, workspace, id);
      parent ??= facingSource(child).parent;
      validateSource(parent, f, size);
      const source = movedSource(parent, f.sourceSize, edit);
      if (source.length !== f.source.length)
        throw error(id, size, 'Rematch the changed source edge.');
      const { cut, facing } = build(f, source);
      if (
        same(child.rings.get(size)?.outline, cut) &&
        same(f.sewing, facing.sewing) &&
        same(interval(f.source, f).points, interval(source, f).points)
      )
        continue;
      writable(child, size);
      if (!same(child.rings.get(size)?.outline, cut)) {
        replaceable(child, size);
        changes.set(size, cut);
      }
      updated = gradeRow(updated, size, { facing });
    }
    if (updated !== sheet && child) {
      const model = child;
      const targets = updated.rows
        .filter((r) => r.facing !== sheet.rows.find((p) => p.size === r.size)?.facing)
        .map((r) => r.size);
      additions.push({ model, changes, pointId: '', pieces: [id], targets, facingSheet: updated });
    }
  }
  return {
    ...preview,
    facingChecked: true,
    others: additions.length ? [...(preview.others ?? []), ...additions] : preview.others,
  };
}

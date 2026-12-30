import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import {
  OutlineSpacingError,
  withWorkspaceBoundary,
  type WorkspacePatternGeometry,
} from '../workspace-pieces';
import { assertGradeOutline, gradeAnchors, shiftGradeAnchor, type BoundOutline } from './contour';
import {
  gradeRow,
  gradeSheetFor,
  gradeSheetSchema,
  saveGradeOutlines,
  saveGradeSheet,
  savedGradeSheet,
  type GradeLink,
  type GradeSheet,
} from './document';
import { proposeGrade, type GradeEdit } from './rules';
import { stackProtects, type GradeStack } from './stack';
import { expandedBase, insertStation, type MeasuredStation } from './stations';
import { checkMarkEdit } from './marks';
import { checkHardwareCut } from './hardware';
import { checkGraphicEdit } from './graphics';
import { previewDependencies, storeDependencies, type DependencyChange } from './inheritance';
import { symmetryMatch, symmetryStations } from '../symmetry';
import { gridLabel, seriesOf, type GridAxis } from './height-grid';
import { followCutControls } from './path-controls';

type GradeRing = BoundOutline & { anchors: ReadonlyMap<string, ShirtPoint> };

export type PieceGrading = {
  gridAxis?: GridAxis;
  fixture: ShirtFixture;
  workspace: WorkspacePatternGeometry;
  sheet: GradeSheet;
  rings: ReadonlyMap<string, GradeRing>;
  stale: ReadonlySet<string>;
};

function ring(
  outline: readonly ShirtPoint[],
  vertices: readonly string[],
  bindings: Map<string, string>,
): GradeRing {
  const contour = { outline, vertices, bindings };
  return { ...contour, anchors: gradeAnchors(contour) };
}

// Use the unscaled workspace fixture. Camera, piece placement and layout
// transforms must never become part of a saved rule.
export function readPieceGrading(
  fixture: ShirtFixture,
  state: WorkspacePatternGeometry,
  pieceId: string,
): PieceGrading {
  const piece = fixture.pieces.find((p) => p.pieceId === pieceId);
  if (!piece) throw new Error('Choose a pattern piece.');
  const sheet = gradeSheetFor(fixture, state, pieceId);
  const base = expandedBase(piece.contours[0].vertices, sheet.stations);
  const sizes = fixture.gradeContours.get(pieceId);
  const rings = new Map<string, GradeRing>();
  const stale = new Set<string>();
  for (const size of sheet.sizes) {
    const isBase = size === (sheet.projectSize ?? sheet.base);
    const outline = isBase ? base.map((v) => v.pointMm) : sizes?.get(size);
    if (!outline) continue;
    const row = sheet.rows.find((r) => r.size === size);
    const lineage = row?.lineage;
    if (lineage && lineage.length !== outline.length) stale.add(size);
    const vertices = isBase
      ? base.map((v) => v.vertexId)
      : outline.map((_, i) => lineage?.[i] ?? size + ':' + i);
    const bindings = new Map<string, string>();
    for (const anchor of sheet.anchors) {
      const link = anchor.links.find((l) => l.size === size);
      if (!link) continue;
      const i = link.vertexId ? vertices.indexOf(link.vertexId) : link.index;
      if (!outline[i] || dist(outline[i], link.at) > 1e-6) {
        stale.add(size);
        continue;
      }
      bindings.set(anchor.id, vertices[i]);
    }
    rings.set(size, ring(outline, vertices, bindings));
  }
  if (!rings.has(sheet.base)) throw new Error('The grading base has no outline.');
  return { sheet, rings, stale, workspace: state, fixture };
}

export function insertGradePoint(
  model: PieceGrading,
  id: string,
  index: number,
  t: number,
  measured?: ReadonlyMap<string, MeasuredStation>,
) {
  const { fixture, workspace, sheet } = model;
  const state = insertStation(model, id, index, t, measured?.get(sheet.pieceId));
  const pair = workspace.symmetryLinks?.find((l) => l.a === sheet.pieceId || l.b === sheet.pieceId);
  if (!pair) return state;
  const other = pair.a === sheet.pieceId ? pair.b : pair.a;
  const partner = readPieceGrading(fixture, state, other);
  const a = fixture.pieces.find((p) => p.pieceId === sheet.pieceId)!;
  const b = fixture.pieces.find((p) => p.pieceId === other)!;
  const map = symmetryMatch(a, b)?.map;
  const toVertices = (m: PieceGrading) => {
    const ring = rowFor(m, m.sheet.base);
    return ring.vertices.map((vertexId, i) => ({ vertexId, pointMm: ring.outline[i] }));
  };
  const from = toVertices(model);
  const to = toVertices(partner);
  const match = map && symmetryStations(from, to, map);
  if (!match) throw new Error('Review the linked base contours.');
  const key = match.vertices.get(from[(index + Number(match.reversed)) % from.length].vertexId);
  const j = to.findIndex((v) => v.vertexId === key);
  const partnerId = partner.sheet.anchors.some((a) => a.id === id) ? crypto.randomUUID() : id;
  const updated = insertStation(
    partner,
    partnerId,
    j,
    match.reversed ? 1 - t : t,
    measured?.get(other),
  );
  const added = savedGradeSheet(updated, other)!.anchors.find((a) => a.id === partnerId)!;
  const primary = savedGradeSheet(updated, sheet.pieceId)!.anchors.find((a) => a.id === id)!;
  if (
    added.links.length !== primary.links.length ||
    primary.links.some((l) => !added.links.some((r) => r.size === l.size))
  )
    throw new Error('Check locked sizes and grade copies on both linked pieces.');
  return updated;
}

function rowFor(model: PieceGrading, size: string) {
  const row = model.rings.get(size);
  if (!row) throw new Error('Missing size: ' + size);
  return row;
}

// Prepare once so the scope on screen describes the exact insertion we commit.
// Imported cuts, locked sizes and a rebased series can each have different links.
export function prepareGradePoint(
  model: PieceGrading,
  id: string,
  target: {
    segment?: { index: number; t: number };
    vertex?: number;
    measured?: ReadonlyMap<string, MeasuredStation>;
  },
) {
  const { sheet, workspace } = model;
  const { segment, vertex } = target;
  if (!segment && vertex === undefined) throw new Error('Choose a position on the cut.');
  const next = segment
    ? insertGradePoint(model, id, segment.index, segment.t, target.measured)
    : saveGradeSheet(workspace, bindGradePoint(model, sheet.base, vertex!, id));
  const links = savedGradeSheet(next, sheet.pieceId)?.anchors.find((a) => a.id === id)?.links;
  if (!links?.length) throw new Error('Check the point on the base cut.');
  const sizes = sheet.sizes.filter((s) => links.some((link) => link.size === s));
  const pair =
    segment &&
    workspace.symmetryLinks?.find((link) => link.a === sheet.pieceId || link.b === sheet.pieceId);
  const mirror = pair && (pair.a === sheet.pieceId ? pair.b : pair.a);
  return { next, id, sizes, mirror };
}

export function pointValues(model: PieceGrading, pointId: string) {
  const values = new Map<string, ShirtPoint>();
  const origin = model.rings.get(model.sheet.base)?.anchors.get(pointId);
  if (!origin) return values;
  for (const [size, ring] of model.rings) {
    const p = ring.anchors.get(pointId);
    if (p) values.set(size, { x: p.x - origin.x, y: p.y - origin.y });
  }
  return values;
}

function withBinding(sheet: GradeSheet, id: string, link: GradeLink) {
  const current = sheet.anchors.find((a) => a.id === id);
  const links = [...(current?.links ?? []).filter((l) => l.size !== link.size), link];
  const anchors = current
    ? sheet.anchors.map((a) => (a.id === id ? { ...a, links } : a))
    : [...sheet.anchors, { id, links }];
  return { ...sheet, anchors };
}

// Explicit user confirmation or a trusted rule is required on measured
// grades. We can propagate a new binding only on a recorded copy of the base.
export function bindGradePoint(
  model: PieceGrading,
  size: string,
  index: number,
  id: string,
  source: GradeLink['source'] = 'confirmed',
  ruleId?: string,
) {
  const { sheet } = model;
  const row = rowFor(model, size);
  const at = row.outline[index];
  if (!at || !Number.isInteger(index)) throw new Error('Choose a point on the outline.');
  if (sheet.locked.includes(size)) throw new Error('Unlock ' + size + ' before changing bindings.');
  const base = size === sheet.base;
  const vertexId =
    size === (sheet.projectSize ?? sheet.base) || sheet.rows.find((r) => r.size === size)?.lineage
      ? row.vertices[index]
      : undefined;
  const prior = sheet.anchors.find((a) => a.id === id)?.links.find((l) => l.size === size);
  let next = withBinding(sheet, id, {
    size,
    at,
    index,
    vertexId,
    source,
    ruleId: ruleId ?? prior?.ruleId,
    exception: prior?.ruleId ? true : undefined,
  });
  if (base) {
    for (const copy of sheet.rows) {
      if (!copy.lineage || sheet.locked.includes(copy.size)) continue;
      const i = copy.lineage.indexOf(row.vertices[index]);
      const p = model.rings.get(copy.size)?.outline[i];
      if (!p || sheet.anchors.find((a) => a.id === id)?.links.some((l) => l.size === copy.size))
        continue;
      next = withBinding(next, id, {
        size: copy.size,
        at: p,
        index: i,
        vertexId: row.vertices[index],
        source: 'created',
      });
    }
  }
  return gradeSheetSchema.parse(next);
}

export function bindingRepairs(model: PieceGrading, stack?: GradeStack) {
  const ids =
    stack && 'anchor' in stack ? [stack.anchor, ...('second' in stack ? [stack.second] : [])] : [];
  return model.sheet.anchors.flatMap((anchor) =>
    model.sheet.sizes.flatMap((size) => {
      const ring = model.rings.get(size);
      if (!ring || ring.bindings.has(anchor.id)) return [];
      if (!ids.includes(anchor.id) && !anchor.links.some((l) => l.size === size)) return [];
      return [{ size, id: anchor.id }];
    }),
  );
}

export function addGradeCopies(
  state: WorkspacePatternGeometry,
  model: PieceGrading,
  order: readonly string[],
) {
  let { sheet } = model;
  const base = rowFor(model, sheet.base);
  if (sheet.sizes.some((s) => !order.includes(s)) || new Set(order).size !== order.length)
    throw new Error('Keep each existing size exactly once.');
  if (model.stale.has(sheet.base)) throw new Error('Review base point bindings first.');
  const changes = new Map<string, readonly ShirtPoint[]>();
  sheet = { ...sheet, sizes: [...order] };
  for (const size of order) {
    if (model.rings.has(size) || model.sheet.sizes.includes(size)) continue;
    if (!/^[A-Za-z0-9_-]{1,16}$/.test(size) || size === '__proto__')
      throw new Error('Use 1–16 letters, numbers, underscores or hyphens.');
    changes.set(size, base.outline);
    sheet = gradeRow(sheet, size, { lineage: [...base.vertices] });
    for (const [id, vertexId] of base.bindings) {
      const index = base.vertices.indexOf(vertexId);
      sheet = withBinding(sheet, id, {
        size,
        vertexId,
        index,
        at: base.outline[index],
        source: 'created',
      });
    }
  }
  return saveGradeOutlines(state, sheet, changes);
}

export type GradeEditPreview = {
  model: PieceGrading;
  pointId: string;
  changes: Map<string, readonly ShirtPoint[]>;
  targets: string[];
  pieces: string[];
  affected?: Map<string, string[]>;
  others?: GradeEditPreview[];
  dependencies?: DependencyChange;
  layer?: PieceGrading;
  facingChecked?: true;
  facingSheet?: GradeSheet;
  facingNote?: string;
  fusingNote?: string;
  allowancePreview?: {
    size: string;
    line?: 'cut' | 'sewing';
    before?: readonly ShirtPoint[];
    after?: readonly ShirtPoint[];
    inset?: number;
    matched: number;
    kept: number;
    moved: number;
    drills: number;
    internal: number;
    shifted: readonly import('./marks').AllowanceMarkTrace[];
  };
  sewingPreview?: Map<string, readonly ShirtPoint[]>;
  smoothing?: ReadonlyMap<string, { degrees: number; max: number }>;
};

export function previewGradeEdit(
  model: PieceGrading,
  pointId: string,
  edit: GradeEdit,
  stack?: GradeStack,
  rigidNeighbor?: string,
): GradeEditPreview {
  if (stackProtects(stack, pointId)) throw new Error('Reset Stack to edit this anchor.');
  const { sheet, stale } = model;
  const { targets, delta } = proposeGrade(seriesOf(model), pointValues(model, pointId), edit);
  const pair = model.workspace.symmetryLinks?.find(
    (p) => p.a === sheet.pieceId || p.b === sheet.pieceId,
  );
  const partner = pair && (pair.a === sheet.pieceId ? pair.b : pair.a);
  if (partner) {
    const locked = savedGradeSheet(model.workspace, partner)?.locked ?? [];
    const conflicts = targets.filter((t) => locked.includes(t));
    if (conflicts.length)
      throw new Error('Locked grade: ' + partner + ' / ' + conflicts.join(', ') + '.');
  }
  const changes = new Map<string, readonly ShirtPoint[]>();
  for (const size of targets) {
    if (stale.has(sheet.base) || stale.has(size))
      throw new Error('Review changed point bindings before moving this size.');
    const row = rowFor(model, size);
    const original = sheet.rows.find((r) => r.size === size)?.original;
    const influence = sheet.anchors.find((a) => a.id === pointId)?.influence;
    const next = shiftGradeAnchor(row, pointId, delta, false, original, influence, rigidNeighbor);
    if (next !== row.outline) changes.set(size, next);
  }
  return {
    model,
    pointId,
    changes,
    targets,
    pieces: partner ? [sheet.pieceId, partner] : [sheet.pieceId],
  };
}

export function commitGradeEdit(
  state: WorkspacePatternGeometry,
  preview: ReturnType<typeof previewGradeEdit>,
) {
  preview = previewDependencies(preview);
  const edits = [preview, ...(preview.others ?? [])];
  const seen = new Set<string>();
  for (const edit of edits) {
    if (state !== edit.model.workspace || edit.model.fixture !== preview.model.fixture)
      throw new Error('The project changed. Review the grade again.');
    if (edit !== preview && edit.others?.length) throw new Error('Review nested point selections.');
    checkMarkEdit(edit);
    checkGraphicEdit(edit);
    for (const [size, cut] of edit.changes)
      checkHardwareCut(state, edit.model.sheet.pieceId, size, cut);
    for (const id of edit.pieces) {
      if (seen.has(id)) throw new Error('Select just one side of the linked pair: ' + id + '.');
      seen.add(id);
    }
  }
  if (preview.layer) return preview.layer.workspace;
  return storeDependencies(edits.reduce(writeGradeEdit, state), preview.dependencies);
}

export function checkGradeCuts({ model, pointId, changes, facingSheet }: GradeEditPreview) {
  if (facingSheet) return;
  const { sheet } = model;
  for (const [size, outline] of changes) {
    const ring = rowFor(model, size);
    try {
      assertGradeOutline(outline, ring.outline);
    } catch (error) {
      if (!(error instanceof OutlineSpacingError)) throw error;
      const { fixture } = model;
      const piece =
        fixture.pieceDisplayNames.get(sheet.pieceId) ??
        fixture.panelLayout?.labels?.[sheet.pieceId] ??
        sheet.pieceId;
      const vertex = ring.bindings.get(pointId);
      const near =
        vertex &&
        (vertex === ring.vertices[error.edge] ||
          vertex === ring.vertices[(error.edge + 1) % outline.length]);
      const gap = error.gap < 0.001 ? '<0.001' : String(Number(error.gap.toFixed(3)));
      const where = near ? ' by the selected point' : '';
      throw new Error(
        `${piece} · ${gridLabel(sheet, size)} · Cut segment too short${where} (${gap} mm). Try a smaller move.`,
      );
    }
  }
}

function writeGradeEdit(
  state: WorkspacePatternGeometry,
  preview: GradeEditPreview,
): WorkspacePatternGeometry {
  const { model, pointId, changes } = preview;
  if (preview.facingSheet) return saveGradeOutlines(state, preview.facingSheet, changes);
  let { sheet } = model;
  if (!changes.size) return state;
  checkGradeCuts(preview);
  for (const [size, outline] of changes) {
    const ring = rowFor(model, size);
    const original = sheet.rows.find((r) => r.size === size)?.original;
    if (!original) sheet = gradeRow(sheet, size, { original: [...ring.outline] });
    for (const id of preview.affected?.get(size) ?? [pointId]) {
      const previous = sheet.anchors.find((a) => a.id === id)!.links.find((l) => l.size === size)!;
      const index = ring.vertices.indexOf(ring.bindings.get(id)!);
      sheet = withBinding(sheet, id, {
        ...previous,
        index,
        at: outline[index],
        exception: true,
      });
    }
  }
  const desk = sheet.projectSize;
  const cut = desk && changes.get(desk);
  if (desk && cut) {
    state = updateDeskCut(state, model, desk, cut);
    const partner = preview.pieces.find((id) => id !== sheet.pieceId);
    if (partner) state = mirrorDeskCut(state, model, desk, cut, partner);
    const others = new Map(changes);
    others.delete(desk);
    return saveGradeOutlines(state, { ...sheet, stations: undefined }, others);
  }
  return saveGradeOutlines(state, sheet, changes);
}

function updateDeskCut(
  state: WorkspacePatternGeometry,
  model: PieceGrading,
  desk: string,
  cut: readonly ShirtPoint[],
) {
  const ring = rowFor(model, desk);
  const pieceId = model.sheet.pieceId;
  const entry = state.pieces.find((p) => p.id === pieceId);
  const edit = {
    pieceId,
    role: 'cut-boundary' as const,
    points: [...cut],
    vertexIds: [...ring.vertices],
  };
  const bounded = withWorkspaceBoundary(state, model.fixture, edit);
  if (
    !entry ||
    state.boundaryEdits?.some((e) => e.pieceId === pieceId && e.role === 'cut-boundary')
  ) {
    state = bounded;
  } else {
    const control = (id: string, p: ShirtPoint) => {
      const i = ring.vertices.indexOf(id);
      if (i < 0) throw new Error('Review the curve control points.');
      return { x: p.x + cut[i].x - ring.outline[i].x, y: p.y + cut[i].y - ring.outline[i].y };
    };
    const outlineCurves = entry.outlineCurves?.map((c) => ({
      ...c,
      startControl: control(c.startId, c.startControl),
      endControl: control(c.endId, c.endControl),
    }));
    state = {
      ...state,
      pieces: state.pieces.map((p) =>
        p === entry ? { ...p, outline: cut, outlineVertexIds: ring.vertices, outlineCurves } : p,
      ),
    };
  }
  return followCutControls(state, pieceId, ring, cut);
}

function mirrorDeskCut(
  state: WorkspacePatternGeometry,
  model: PieceGrading,
  desk: string,
  cut: readonly ShirtPoint[],
  partner: string,
) {
  const { fixture, workspace, sheet } = model;
  const other = readPieceGrading(fixture, workspace, partner);
  if (
    other.sheet.projectSize !== desk ||
    other.stale.has(desk) ||
    other.sheet.locked.includes(desk)
  )
    throw new Error('Review the linked working size before moving this point.');
  const a = fixture.pieces.find((p) => p.pieceId === sheet.pieceId)!;
  const b = fixture.pieces.find((p) => p.pieceId === partner)!;
  const source = rowFor(model, desk),
    target = rowFor(other, desk);
  const map = symmetryMatch(a, b)?.map;
  const vertices = (r: GradeRing) =>
    r.vertices.map((vertexId, i) => ({ vertexId, pointMm: r.outline[i] }));
  const match = map && symmetryStations(vertices(source), vertices(target), map);
  if (!match) throw new Error('Review the linked contour stations.');
  const pairs = new Map(
    source.vertices.map((id, i) => [match.vertices.get(id), match.map(cut[i])]),
  );
  const reflected = target.vertices.map((id) => {
    const point = pairs.get(id);
    if (!point) throw new Error('Missing mirrored vertex.');
    return point;
  });
  assertGradeOutline(reflected, target.outline);
  const anchors = other.sheet.anchors.map((a) => ({
    ...a,
    links: a.links.map((link) => {
      if (link.size !== desk) return link;
      const i = link.vertexId ? target.vertices.indexOf(link.vertexId) : link.index;
      return { ...link, index: i, at: reflected[i] };
    }),
  }));
  const saved = updateDeskCut(state, other, desk, reflected);
  return saveGradeSheet(saved, { ...other.sheet, stations: undefined, anchors });
}

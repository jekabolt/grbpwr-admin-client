import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { gradeRow, gradeSheetSchema, saveGradeSheet } from './document';
import { gradeRun, seriesOf } from './height-grid';
import { readPieceGrading, type PieceGrading } from './operations';

function update(state: WorkspacePatternGeometry, model: PieceGrading, size: string, next?: string) {
  let { sheet } = model;
  if (!sheet.sizes.includes(size))
    throw new Error('Review size ' + size + ' on ' + sheet.pieceId + '.');
  if (sheet.base === size) throw new Error('Change the grading base first.');
  if (sheet.projectSize === size)
    throw new Error('The working pattern size belongs to the project.');
  if (sheet.locked.includes(size))
    throw new Error('Locked grade: ' + sheet.pieceId + ' / ' + size + '.');
  if (next !== undefined) {
    if (!/^[A-Za-z0-9_-]{1,16}$/.test(next) || next === '__proto__')
      throw new Error('Use 1–16 letters, numbers, underscores or hyphens.');
    if (sheet.sizes.includes(next)) throw new Error('That size already exists.');
  }
  const piece = state.pieces.find((p) => p.id === sheet.pieceId);
  const row = sheet.rows.find((r) => r.size === size);
  const original =
    row?.sourceSize ??
    (!piece &&
    !row?.lineage &&
    !row?.derived &&
    model.rings.has(size) &&
    !sheet.heightGrid?.cells.some((cell) => cell.key === size)
      ? size
      : undefined);
  const omitted = new Set(sheet.omitted);
  if (next && omitted.has(next) && next !== original)
    throw new Error('That name belongs to an original size.');
  if (original && next === original) omitted.delete(original);
  else if (original) omitted.add(original);
  if (original && !row && next) sheet = gradeRow(sheet, size, { sourceSize: original });
  const rename = (s: string) => (s === size && next ? next : s);
  if (!next && sheet.heightGrid?.cells.some((c) => c.size === size))
    throw Error('Remove the other heights of ' + size + ' first.');
  sheet = gradeSheetSchema.parse({
    ...sheet,
    heightGrid: sheet.heightGrid && {
      ...sheet.heightGrid,
      cells: sheet.heightGrid.cells
        .filter((c) => c.key !== size || next)
        .map((c) => ({ ...c, key: rename(c.key), size: rename(c.size) })),
    },
    omitted: omitted.size ? [...omitted] : undefined,
    sizes: sheet.sizes.filter((s) => s !== size || next).map(rename),
    breaksBefore: sheet.breaksBefore?.filter((s) => s !== size || next).map(rename),
    heightBreaksBefore: sheet.heightBreaksBefore?.filter((s) => s !== size || next).map(rename),
    prints: sheet.prints
      ?.filter((p) => p.size !== size || next)
      .map((p) => ({ ...p, size: rename(p.size) })),
    marks: sheet.marks
      ?.filter((m) => m.size !== size || next)
      .map((m) => ({ ...m, size: rename(m.size) })),
    rows: sheet.rows
      .filter((r) => r.size !== size || next)
      .map((r) => ({
        ...r,
        size: rename(r.size),
        sourceSize: r.size === size ? (next === original ? undefined : original) : r.sourceSize,
        derived: r.derived && {
          ...r.derived,
          from: rename(r.derived.from),
          to: rename(r.derived.to),
        },
      })),
    anchors: sheet.anchors.map((a) => ({
      ...a,
      links: a.links
        .filter((l) => l.size !== size || next)
        .map((l) => ({ ...l, size: rename(l.size) })),
    })),
  });
  const saved = saveGradeSheet(state, sheet);
  if (saved.grading) {
    saved.grading.sheets = saved.grading.sheets.map((child) => {
      let updated = child;
      for (const row of child.rows) {
        const f = row.facing;
        if (!f || f.state === 'detached' || f.sourceId !== sheet.pieceId || f.sourceSize !== size)
          continue;
        if (!next && (child.locked.includes(row.size) || row.size === child.base))
          throw new Error('Protected facing on ' + child.pieceId + ' / ' + row.size + '.');
        updated = gradeRow(updated, row.size, {
          facing: next ? { ...f, sourceSize: next } : { ...f, state: 'detached' },
        });
      }
      return updated;
    });
  }
  if (saved.grading?.dependencies) {
    saved.grading.dependencies = saved.grading.dependencies.flatMap((d) => {
      const affected = (end: typeof d.lead) => end.pieceId === sheet.pieceId && end.size === size;
      if (!affected(d.lead) && !affected(d.follow)) return [d];
      if (!next) {
        const child = state.grading?.sheets.find((s) => s.pieceId === d.follow.pieceId);
        if (child?.locked.includes(d.follow.size) || child?.base === d.follow.size)
          throw new Error('Protected dependent size on ' + d.follow.pieceId + '.');
        return [];
      }
      return [
        {
          ...d,
          lead: affected(d.lead) ? { ...d.lead, size: next } : d.lead,
          follow: affected(d.follow) ? { ...d.follow, size: next } : d.follow,
        },
      ];
    });
  }
  if (saved.grading?.fasteners) {
    saved.grading.fasteners = saved.grading.fasteners.flatMap((rule) => {
      const affected = (side: 'a' | 'b') =>
        rule[side].pieceId === sheet.pieceId && rule[side].size === size;
      if (!affected('a') && !affected('b')) return [rule];
      if (!next) {
        for (const station of [rule.a, rule.b]) {
          const other = state.grading?.sheets.find((s) => s.pieceId === station.pieceId);
          if (other?.locked.includes(station.size) || other?.base === station.size)
            throw new Error(
              'Protected fastener on ' + station.pieceId + ' / ' + station.size + '.',
            );
        }
        return [];
      }
      return [
        {
          ...rule,
          a: affected('a') ? { ...rule.a, size: next } : rule.a,
          b: affected('b') ? { ...rule.b, size: next } : rule.b,
        },
      ];
    });
  }
  if (!piece?.grades || !Object.hasOwn(piece.grades, size)) return saved;
  const grades = Object.fromEntries(
    Object.entries(piece.grades)
      .filter(([s]) => s !== size || next)
      .map(([s, points]) => [rename(s), points]),
  );
  return { ...saved, pieces: saved.pieces.map((p) => (p === piece ? { ...p, grades } : p)) };
}

// Each half has its own provenance, locks and point IDs. The caller commits
// the two updated sheets and their outlines as one history entry.
export function changeSeriesSize(model: PieceGrading, size: string, next?: string) {
  const { workspace, fixture, sheet } = model;
  const pair = workspace.symmetryLinks?.find((p) => p.a === sheet.pieceId || p.b === sheet.pieceId);
  const target = pair && (pair.a === sheet.pieceId ? pair.b : pair.a);
  const primary = update(workspace, model, size, next);
  if (!target) return primary;
  const other = readPieceGrading(fixture, workspace, target);
  return update(primary, other, size, next);
}

export function toggleStepBreak(model: PieceGrading, right: string) {
  const { fixture, workspace, sheet } = model;
  const field =
    model.gridAxis === 'height' && sheet.heightGrid ? 'heightBreaksBefore' : 'breaksBefore';
  const keys = gradeRun(seriesOf(model), right).keys;
  const i = keys.indexOf(right);
  if (i < 1 || !keys[i - 1]) throw new Error('Choose a gap between adjacent sizes.');
  const pair = workspace.symmetryLinks?.find((p) => p.a === sheet.pieceId || p.b === sheet.pieceId);
  const other = pair && (pair.a === sheet.pieceId ? pair.b : pair.a);
  const members = other ? [sheet, readPieceGrading(fixture, workspace, other).sheet] : [sheet];
  const remove = sheet[field]?.includes(right);
  return members.reduce((state, member) => {
    const run = gradeRun({ ...member, gridAxis: model.gridAxis }, right).keys;
    const j = run.indexOf(right);
    if (j < 1 || run[j - 1] !== keys[i - 1])
      throw new Error('Match the size order on both pieces.');
    const breaks = new Set(member[field]);
    if (remove) breaks.delete(right);
    else breaks.add(right);
    return saveGradeSheet(state, { ...member, [field]: [...breaks] });
  }, workspace);
}

export function rebaseSeries(model: PieceGrading, base: string) {
  const { fixture, workspace, sheet } = model;
  const pair = workspace.symmetryLinks?.find((p) => p.a === sheet.pieceId || p.b === sheet.pieceId);
  const id = pair && (pair.a === sheet.pieceId ? pair.b : pair.a);
  const members = id ? [model, readPieceGrading(fixture, workspace, id)] : [model];
  let state = workspace;
  for (const { sheet, rings, stale } of members) {
    if (base === sheet.base) continue;
    const ring = rings.get(base);
    if (!ring || stale.has(base) || sheet.anchors.some((a) => !ring.bindings.has(a.id)))
      throw new Error('Review the point matches on ' + sheet.pieceId + ' / ' + base + '.');
    if (sheet.locked.includes(base))
      throw new Error('Unlock ' + base + ' on ' + sheet.pieceId + ' first.');
    const projectSize = sheet.projectSize ?? sheet.base;
    state = saveGradeSheet(
      state,
      gradeSheetSchema.parse({
        ...sheet,
        base,
        projectSize: projectSize === base ? undefined : projectSize,
      }),
    );
  }
  return state;
}

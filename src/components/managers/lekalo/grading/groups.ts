import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { gradeSheetSchema, saveGradeSheet, savedGradeSheet, type GradeSheet } from './document';
import { addGradeCopies, readPieceGrading, type PieceGrading } from './operations';
import { buildSeries, type SeriesMethod } from './series';
import { changeSeriesSize, rebaseSeries, toggleStepBreak } from './size-change';

export type MemberKind = 'graded' | 'fixed';
export function groupMembers(model: PieceGrading) {
  const { sheet, workspace, fixture } = model;
  if (!sheet.group) return [sheet];
  return (workspace.grading?.sheets ?? []).filter(
    (s) => s.group === sheet.group && fixture.pieces.some((p) => p.pieceId === s.pieceId),
  );
}
export function linkedIds(state: WorkspacePatternGeometry, id: string) {
  const pair = state.symmetryLinks?.find((p) => p.a === id || p.b === id);
  return pair ? [id, pair.a === id ? pair.b : pair.a] : [id];
}

function constantSheet(id: string, template: GradeSheet, missing: string[]) {
  return gradeSheetSchema.parse({
    pieceId: id,
    group: template.group,
    base: template.base,
    projectSize: template.projectSize,
    sizes: template.sizes,
    heightGrid: template.heightGrid,
    breaksBefore: template.breaksBefore,
    heightBreaksBefore: template.heightBreaksBefore,
    locked: [],
    anchors: [],
    rows: [],
    constant: { missing },
  });
}

export function assignSizeGroup(
  model: PieceGrading,
  name: string,
  assignments: ReadonlyMap<string, MemberKind>,
) {
  const { sheet, workspace, fixture } = model;
  const group = name.trim();
  if (!group || group.length > 64) throw new Error('Name the size group (1–64 characters).');
  if (sheet.constant) throw new Error('Choose a graded member to manage this group.');
  if (group !== sheet.group && workspace.grading?.sheets.some((s) => s.group === group))
    throw new Error('Open the existing group to assign more pieces.');
  const template = { ...sheet, group };
  const missing = sheet.sizes.filter((s) => !model.rings.has(s));
  const members = new Map<string, MemberKind>();
  const include = (id: string, kind: MemberKind) => {
    const ids = linkedIds(workspace, id);
    if (ids.length > 1 && kind === 'fixed') throw new Error('Use graded mode for linked pieces.');
    for (const key of ids) {
      if (members.has(key) && members.get(key) !== kind)
        throw new Error('Conflicting assignment for ' + key + '.');
      members.set(key, kind);
    }
  };
  for (const s of groupMembers(model)) include(s.pieceId, s.constant ? 'fixed' : 'graded');
  for (const [id, kind] of assignments) include(id, kind);
  let state = saveGradeSheet(workspace, template);
  for (const [id, kind] of members) {
    if (id === sheet.pieceId) continue;
    const candidate = readPieceGrading(fixture, workspace, id);
    const other = candidate.sheet;
    if (other.heightGrid && JSON.stringify(other.heightGrid) !== JSON.stringify(sheet.heightGrid))
      throw Error('Check the size and height grid on ' + id + '.');
    if (other.group && other.group !== sheet.group)
      throw new Error('Detach ' + id + ' from ' + other.group + ' first.');
    if (other.group && other.group === sheet.group) {
      state = saveGradeSheet(state, { ...other, group });
      continue;
    }
    if (kind === 'fixed') {
      if (
        !other.constant &&
        (other.rows.length ||
          other.marks?.length ||
          other.prints?.length ||
          other.anchors.length ||
          other.omitted?.length ||
          other.locked.length ||
          other.stations?.length ||
          [...candidate.rings.keys()].some((s) => s !== (other.projectSize ?? other.base)))
      )
        throw new Error('Fixed mode requires an ungraded piece: ' + id + '.');
      state = saveGradeSheet(state, constantSheet(id, template, missing));
      continue;
    }
    if (candidate.stale.size) throw new Error('Review point bindings on ' + id + '.');
    for (const s of candidate.rings.keys()) {
      if (!sheet.sizes.includes(s) || missing.includes(s))
        throw new Error('Group would hide ' + id + ' / ' + s + '.');
    }
    const retained = other.sizes.filter((s) => candidate.rings.has(s));
    const added = sheet.sizes.filter((s) => !missing.includes(s) && !candidate.rings.has(s));
    if (
      added.some(
        (s) =>
          other.omitted?.includes(s) ||
          other.locked.includes(s) ||
          other.rows.some((r) => r.size === s) ||
          other.anchors.some((a) => a.links.some((l) => l.size === s)),
      )
    )
      throw new Error('Review missing or hidden sizes on ' + id + '.');
    if (other.locked.includes(template.base))
      throw new Error('Unlock ' + template.base + ' on ' + id + ' first.');
    const filled = addGradeCopies(
      state,
      { ...candidate, sheet: { ...other, sizes: retained, breaksBefore: undefined } },
      sheet.sizes.filter((s) => !missing.includes(s)),
    );
    const updated = savedGradeSheet(filled, id)!;
    state = saveGradeSheet(
      filled,
      gradeSheetSchema.parse({
        ...updated,
        group,
        sizes: sheet.sizes,
        heightGrid: sheet.heightGrid,
        base: sheet.base,
        projectSize: sheet.projectSize,
        breaksBefore: sheet.breaksBefore,
        heightBreaksBefore: sheet.heightBreaksBefore,
      }),
    );
  }
  return state;
}

export function detachSizeGroup(model: PieceGrading) {
  const { sheet, workspace } = model;
  if (!sheet.group) throw new Error('Choose a size group first.');
  const ids = linkedIds(workspace, sheet.pieceId);
  const remaining = groupMembers(model).filter((s) => !ids.includes(s.pieceId));
  if (remaining.length && remaining.every((s) => s.constant))
    throw new Error('Detach the fixed pieces first.');
  let state = workspace;
  for (const id of ids) {
    const member = savedGradeSheet(state, id);
    if (!member || member.group !== sheet.group)
      throw new Error('Review the linked group assignments.');
    const physical = member.projectSize ?? member.base;
    state = saveGradeSheet(
      state,
      member.constant
        ? { pieceId: id, base: physical, sizes: [physical], anchors: [], rows: [], locked: [] }
        : { ...member, group: undefined },
    );
  }
  return state;
}
export type SeriesChange =
  | { action: 'order'; sizes: string[]; method: SeriesMethod; fill?: string }
  | { action: 'rename' | 'remove'; size: string; next?: string }
  | { action: 'break' | 'base'; size: string };

function change(model: PieceGrading, edit: SeriesChange) {
  switch (edit.action) {
    case 'order':
      return buildSeries(model, edit.sizes, edit.method, edit.fill);
    case 'base':
      return rebaseSeries(model, edit.size);
    case 'break':
      return toggleStepBreak(model, edit.size);
    case 'rename':
    case 'remove':
      return changeSeriesSize(model, edit.size, edit.next);
  }
}

// Each independent construction is evaluated with its own anchors. A
// linked pair is processed once. The caller publishes only the final state.
export function changeSizeGroup(model: PieceGrading, edit: SeriesChange) {
  const { sheet, fixture, workspace } = model;
  if (sheet.constant) throw new Error('Edit the series from a graded member.');
  if (!sheet.group) return change(model, edit);
  const members = groupMembers(model);
  const done = new Set<string>();
  let state = workspace;
  for (const member of [sheet, ...members]) {
    const id = member.pieceId;
    if (member.constant || done.has(id)) continue;
    const linked = linkedIds(state, id);
    if (linked.some((key) => !members.some((s) => s.pieceId === key)))
      throw new Error('Match the linked group assignments first.');
    for (const key of linked) done.add(key);
    const source = readPieceGrading(fixture, state, id);
    if (
      source.sheet.base !== sheet.base ||
      JSON.stringify(source.sheet.sizes) !== JSON.stringify(sheet.sizes)
    )
      throw new Error('Review the size group on ' + id + '.');
    state = change({ ...source, gridAxis: model.gridAxis }, edit);
    if (edit.action === 'order' && linked.length === 2) {
      const partner = savedGradeSheet(state, linked[1])!;
      state = saveGradeSheet(state, { ...partner, sizes: [...edit.sizes] });
    }
  }
  const updated = savedGradeSheet(state, sheet.pieceId)!;
  const gaps = new Set(sheet.sizes.filter((s) => !model.rings.has(s)));
  if (edit.action === 'order') {
    if (edit.fill) gaps.delete(edit.fill);
    if (edit.method === 'gap')
      for (const size of edit.sizes) if (!sheet.sizes.includes(size)) gaps.add(size);
  } else if (edit.action === 'rename' && edit.next && gaps.delete(edit.size)) gaps.add(edit.next);
  for (const member of members)
    if (member.constant)
      state = saveGradeSheet(
        state,
        constantSheet(
          member.pieceId,
          updated,
          updated.sizes.filter((s) => gaps.has(s)),
        ),
      );
  return state;
}

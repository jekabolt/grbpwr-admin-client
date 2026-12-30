import type { ShirtFixture, ShirtPoint } from '../fixture';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { symmetryMatch } from '../symmetry';
import { targetIndices } from './mirror';
import { assertGradeOutline } from './contour';
import { compoundMove } from './compound';
import { checkGradeFacings, withFacingFollowers } from './derived-facing';
import {
  readPieceGrading,
  pointValues,
  type GradeEditPreview,
  type PieceGrading,
} from './operations';
import {
  checkDependencyMembers,
  dependencyOrder,
  endKey,
  type BindingEnd,
  type Dependency,
} from './dependency-graph';
import { saveGradeSheet, savedGradeSheet, gradingSchema, type GradeSheet } from './document';

export type DependencyChange = {
  rules: Dependency[];
  members: GradeSheet[];
  note: string;
  locals: BindingEnd[];
};
export type LinkAction = 'follow' | 'keep' | 'local' | 'resume' | 'unlink';
const delta = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const close = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
const label = (p: BindingEnd) => [p.pieceId, p.point, p.size].join(' / ');
const physical = (m: PieceGrading) => m.sheet.projectSize ?? m.sheet.base;

function linkedValue(link: Dependency, source: ShirtPoint, current: ShirtPoint) {
  const { transform, offset } = link;
  return {
    x:
      transform === 'y'
        ? current.x
        : source.x * (transform === 'flip x' ? -1 : 1) + (offset?.x ?? 0),
    y:
      transform === 'x'
        ? current.y
        : source.y * (transform === 'flip y' ? -1 : 1) + (offset?.y ?? 0),
  };
}

// A grade is measured in native coordinates relative to the physical project
// size. Changing the Rules zero must not change the result of a link.
function values(fixture: ShirtFixture, state: WorkspacePatternGeometry) {
  const members = new Map<string, PieceGrading>();
  const after = new Map<string, GradeEditPreview>();
  function piece(id: string) {
    if (!members.has(id)) members.set(id, readPieceGrading(fixture, state, id));
    return members.get(id)!;
  }
  function position(end: BindingEnd, size: string, next: boolean) {
    const model = piece(end.pieceId);
    const ring = model.rings.get(size);
    const key = ring?.bindings.get(end.point);
    const i = key ? ring!.vertices.indexOf(key) : -1;
    if (!ring || i < 0 || model.stale.has(size))
      throw new Error('Review point bindings on ' + label({ ...end, size }) + '.');
    const edit = next ? after.get(end.pieceId) : undefined;
    const moved = edit?.changes.get(size);
    if (!edit || !moved) return ring.outline[i];
    if (edit.model.sheet.pieceId === end.pieceId) return moved[i];
    const find = (id: string) => fixture.pieces.find((p) => p.pieceId === id)!;
    const match = symmetryMatch(find(edit.model.sheet.pieceId), find(end.pieceId));
    if (!match) throw new Error('Review mirrored source ' + end.pieceId + '.');
    const from = edit.model.rings.get(size)!.outline;
    const j = targetIndices(moved, from, ring.outline, match).indexOf(i);
    if (j < 0) throw new Error('Review mirrored grade correspondence.');
    return match.map(moved[j]);
  }
  function read(end: BindingEnd, next = false) {
    const owner = piece(end.pieceId);
    return delta(position(end, end.size, next), position(end, physical(owner), next));
  }
  function put(edit: GradeEditPreview) {
    members.set(edit.model.sheet.pieceId, edit.model);
    for (const id of edit.pieces) after.set(id, edit);
  }
  return { members, after, piece, read, put };
}
export function checkGradeDependencies(fixture: ShirtFixture, state: WorkspacePatternGeometry) {
  checkGradeFacings(fixture, state);
  const rules = state.grading?.dependencies;
  if (!rules?.length) return;
  dependencyOrder(rules, state.symmetryLinks, state.pieces, state.grading?.sheets);
  checkDependencyMembers(state.grading!.sheets, rules);
  const { read } = values(fixture, state);
  for (const d of rules) {
    const child = read(d.follow),
      source = read(d.lead);
    if (!d.local && !close(child, linkedValue(d, source, child)))
      throw new Error('Review the inherited point on ' + label(d.follow) + '.');
  }
}
export function storeDependencies(state: WorkspacePatternGeometry, change?: DependencyChange) {
  if (!change) return state;
  for (const sheet of change.members)
    if (!savedGradeSheet(state, sheet.pieceId)) state = saveGradeSheet(state, sheet);
  const grading = {
    ...state.grading!,
    dependencies: change.rules.length ? change.rules : undefined,
  };
  const checked = gradingSchema.safeParse(grading);
  if (!checked.success) throw new Error(checked.error.issues[0].message);
  return { ...state, grading };
}
function writable(model: PieceGrading, end: BindingEnd) {
  const { sheet } = model;
  if (
    sheet.constant ||
    end.size === physical(model) ||
    end.size === sheet.base ||
    sheet.locked.includes(end.size)
  )
    throw new Error('Protected dependent grade on ' + label(end) + '.');
}
function combine(a: GradeEditPreview, b: GradeEditPreview) {
  if (a.model.sheet.pieceId !== b.model.sheet.pieceId)
    throw new Error('Edit the linked side of the mirror or detach the rule.');
  const changes = new Map(a.changes);
  const affected = new Map(a.affected);
  for (const size of changes.keys()) if (!affected.has(size)) affected.set(size, [a.pointId]);
  for (const [size, outline] of b.changes) {
    const old = changes.get(size),
      base = b.model.rings.get(size)!.outline;
    const combined = old
      ? outline.map((p, i) => ({
          x: p.x + (old[i].x - base[i].x),
          y: p.y + (old[i].y - base[i].y),
        }))
      : outline;
    assertGradeOutline(combined, base);
    changes.set(size, combined);
    affected.set(size, [
      ...new Set([...(affected.get(size) ?? []), ...(b.affected?.get(size) ?? [b.pointId])]),
    ]);
  }
  return { ...a, changes, affected, targets: [...new Set([...a.targets, ...b.targets])] };
}

// Keep a copied layer's intermediate curve stations in lockstep as long as
// the whole row still matches. A local exception switches to point links.
function copiedCuts(
  child: PieceGrading,
  incoming: Dependency[],
  after: Map<string, GradeEditPreview>,
) {
  const id = child.sheet.pieceId;
  const source = child.workspace.pieces.find((p) => p.id === id)?.layer?.sourceId;
  const edit = source && after.get(source);
  if (
    !edit ||
    edit.model.sheet.pieceId !== source ||
    child.workspace.symmetryLinks?.some((p) => p.a === id || p.b === id)
  )
    return;
  const changes = new Map<string, readonly ShirtPoint[]>(),
    affected = new Map<string, string[]>();
  const bySize = new Map<string, Dependency[]>();
  for (const d of incoming) {
    const list = bySize.get(d.follow.size) ?? [];
    list.push(d);
    bySize.set(d.follow.size, list);
  }
  for (const [size, group] of bySize) {
    const origin = group[0].lead.size;
    const moved = edit.changes.get(origin);
    if (
      !moved ||
      group.some(
        (d) =>
          !d.copied ||
          d.offset ||
          d.local ||
          d.transform !== 'xy' ||
          d.lead.pieceId !== source ||
          d.lead.size !== origin,
      )
    )
      continue;
    const from = edit.model.rings.get(origin),
      to = child.rings.get(size);
    if (
      !from ||
      !to ||
      from.outline.length !== to.outline.length ||
      moved.length !== to.outline.length ||
      group.length !== from.bindings.size ||
      group.length !== to.bindings.size
    )
      continue;
    const offset = delta(to.outline[0], from.outline[0]);
    if (to.outline.some((p, i) => !close(delta(p, from.outline[i]), offset))) continue;
    if (
      group.some(
        (d) =>
          from.vertices.indexOf(from.bindings.get(d.lead.point)!) !==
          to.vertices.indexOf(to.bindings.get(d.follow.point)!),
      )
    )
      continue;
    writable(child, group[0].follow);
    const outline = moved.map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }));
    assertGradeOutline(outline, to.outline);
    changes.set(size, outline);
    affected.set(
      size,
      group
        .filter(
          (d) =>
            !close(
              from.anchors.get(d.lead.point)!,
              moved[from.vertices.indexOf(from.bindings.get(d.lead.point)!)],
            ),
        )
        .map((d) => d.follow.point),
    );
  }
  if (changes.size)
    return {
      model: child,
      pointId: incoming[0].follow.point,
      targets: [...changes.keys()],
      pieces: [id],
      changes,
      affected,
    };
}

export function previewDependencies(
  raw: GradeEditPreview,
  command?: { rules: Dependency[]; note: string; force: Set<string> },
): GradeEditPreview {
  const { model } = raw,
    { workspace, fixture } = model;
  const prior = workspace.grading?.dependencies ?? [];
  if (raw.dependencies || raw.layer || raw.facingChecked) return raw;
  if (!prior.length && !command) return withFacingFollowers(raw);
  const rules = command?.rules.slice() ?? prior.slice();
  const locals: BindingEnd[] = [];
  const { piece, put, read, members, after } = values(fixture, workspace);
  members.set(model.sheet.pieceId, model);
  const edits = new Map<string, GradeEditPreview>();
  const record = (e: GradeEditPreview) => {
    edits.set(e.model.sheet.pieceId, e);
    put(e);
  };
  const { others, ...main } = raw;
  if (!command) {
    record(main);
    for (const edit of others ?? []) record(edit);
  }
  const order = dependencyOrder(
    rules,
    workspace.symmetryLinks,
    workspace.pieces,
    workspace.grading?.sheets,
  );
  for (const incoming of order) {
    const id = incoming[0].follow.pieceId;
    const direct = after.get(id);
    const driven = incoming.filter(
      (d) => command?.force.has(endKey(d.follow)) || after.has(d.lead.pieceId) || direct,
    );
    if (!driven.length) continue;
    const child = piece(id);
    const copied = direct ? undefined : copiedCuts(child, incoming, after);
    if (copied) record(copied);
    const moves: { end: BindingEnd; value: ShirtPoint }[] = [];
    for (const d of driven) {
      if (d.local) continue;
      const { follow, lead } = d;
      if (copied?.changes.has(follow.size)) continue;
      const old = read(follow),
        next = read(follow, true);
      const forced = command?.force.has(endKey(follow));
      if (!forced) {
        const initial = linkedValue(d, read(lead), old);
        if (!close(initial, old))
          throw new Error('Review the original link on ' + label(follow) + '.');
        // Editing a controlled coordinate on the child creates a single local exception.
        if (
          direct?.changes.has(follow.size) &&
          !close(linkedValue(d, read(lead), next), next) &&
          !close(linkedValue(d, read(lead, true), next), next)
        ) {
          writable(child, follow);
          rules[rules.indexOf(d)] = { ...d, local: true };
          locals.push(follow);
          continue;
        }
      }
      const wanted = linkedValue(d, read(lead, true), next);
      if (close(next, wanted)) continue;
      writable(child, follow);
      const current = pointValues(child, follow.point).get(follow.size);
      if (!current) throw new Error('Review the grading base on ' + id + '.');
      const diff = delta(wanted, next);
      moves.push({ end: follow, value: { x: current.x + diff.x, y: current.y + diff.y } });
    }
    if (moves.length) {
      const shift = compoundMove(child, moves[0].end.point, [
        ...new Set(moves.map((m) => m.end.size)),
      ]);
      for (const { end, value } of moves) shift.set(end.point, end.size, value);
      const inherited = shift.finish();
      const previous = direct ?? copied;
      record(previous ? combine(previous, inherited) : inherited);
    }
    for (const d of driven) {
      if (d.local || locals.includes(d.follow)) continue;
      const actual = read(d.follow, true);
      if (!close(actual, linkedValue(d, read(d.lead, true), actual)))
        throw new Error('Conflicting grade moves on ' + label(d.follow) + '.');
    }
  }
  const primary = edits.get(model.sheet.pieceId) ?? main;
  if (command) primary.targets = main.targets;
  edits.delete(model.sheet.pieceId);
  const dependencies = {
    rules,
    members: [...members.values()].map((m) => m.sheet),
    note: command?.note ?? '',
    locals,
  };
  return withFacingFollowers({
    ...primary,
    others: edits.size ? [...edits.values()] : undefined,
    dependencies,
  });
}

export function previewLink(model: PieceGrading, action: LinkAction, assignments: Dependency[]) {
  if (!assignments.length) throw new Error('Select at least one size.');
  const { sheet, fixture, workspace } = model;
  const rules = (workspace.grading?.dependencies ?? []).slice();
  const force = new Set<string>();
  const seen = new Set<string>();
  const { read, piece } = values(fixture, workspace);
  for (const d of assignments) {
    const { follow, lead } = d;
    if (follow.pieceId !== sheet.pieceId) throw new Error('Choose a target on the current piece.');
    writable(model, follow);
    const key = endKey(follow);
    if (seen.has(key)) throw new Error('Duplicate target on ' + label(follow) + '.');
    seen.add(key);
    const index = rules.findIndex((r) => endKey(r.follow) === key);
    if (action === 'follow' || action === 'keep') {
      if (index !== -1) throw new Error('Unlink the existing rule on ' + label(follow) + ' first.');
      const parent = piece(lead.pieceId);
      if ((model.rings.get(follow.size)?.bindings.size ?? 0) < 2)
        throw new Error('Match a second point on ' + label(follow) + ' before linking.');
      if (lead.size === physical(parent) || parent.sheet.constant)
        throw new Error('Select a graded source size.');
      const source = read(lead),
        current = read(follow);
      const edge: Dependency = { follow, lead, transform: d.transform };
      if (action === 'keep') edge.offset = delta(current, linkedValue(edge, source, current));
      rules.push(edge);
      force.add(key);
    } else {
      if (index < 0) throw new Error('Missing link on ' + label(follow) + '.');
      if (action === 'unlink') rules.splice(index, 1);
      else {
        rules[index] = { ...rules[index], local: action === 'local' ? true : undefined };
        if (action === 'resume') force.add(key);
      }
    }
  }
  const targets = [...new Set(assignments.map((d) => d.follow.size))];
  const first = assignments[0];
  const name = (p: BindingEnd) =>
    (fixture.pieceDisplayNames.get(p.pieceId) ?? p.pieceId) +
    (assignments.length === 1 ? ' / ' + p.point + ' / ' + p.size : '');
  const note =
    action.toUpperCase() +
    ' · ' +
    name(first.lead) +
    ' → ' +
    name(first.follow) +
    ' · ' +
    assignments.length +
    (assignments.length === 1 ? ' LINK' : ' LINKS');
  return previewDependencies(
    { model, pointId: first.follow.point, changes: new Map(), targets, pieces: [sheet.pieceId] },
    { rules, note, force },
  );
}

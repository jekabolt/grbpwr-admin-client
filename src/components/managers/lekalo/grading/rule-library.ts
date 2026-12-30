import { dist } from 'lib/grade-map/geom';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { compoundMove } from './compound';
import { saveGradeSheet, savedGradeSheet } from './document';
import { previewDependencies } from './inheritance';
import { samePosition } from './height-grid';
import {
  commitGradeEdit,
  pointValues,
  readPieceGrading,
  type GradeEditPreview,
  type PieceGrading,
} from './operations';
import {
  assignmentKey,
  ruleCatalogSchema,
  ruleKey,
  type CatalogRule,
  type CatalogVersion,
  type RuleAssignment,
  type RuleCatalog,
} from './rule-catalog';
import { type GradeStack, stackProtects } from './stack';

const tolerance = 1e-6;
type Target = Pick<RuleAssignment, 'pieceId' | 'point'>;

export function catalogOf(model: PieceGrading): RuleCatalog {
  return model.workspace.grading?.library ?? { rules: [], assignments: [] };
}

function store(state: WorkspacePatternGeometry, library: RuleCatalog): WorkspacePatternGeometry {
  return {
    ...state,
    grading: {
      version: 1,
      sheets: [],
      ...state.grading,
      library: ruleCatalogSchema.parse(library),
    },
  };
}

export function assignmentOf(model: PieceGrading, point: string) {
  const { rules, assignments } = catalogOf(model);
  const target = assignments.find((a) => a.pieceId === model.sheet.pieceId && a.point === point);
  const rule = target && rules.find((r) => ruleKey(r) === target.rule);
  return rule && target ? { rule, target } : undefined;
}

function witness(model: PieceGrading, point: string) {
  const { base, pieceId } = model.sheet;
  const vertex = model.rings.get(base)?.bindings.get(point);
  if (!vertex || model.stale.has(base) || model.sheet.constant)
    throw Error('Review base point ' + pieceId + ' / ' + point + '.');
  return vertex;
}

export function captureRule(model: PieceGrading, point: string): CatalogVersion {
  witness(model, point);
  const values = pointValues(model, point);
  const { base, sizes } = model.sheet;
  const offsets = sizes
    .filter((s) => s !== base)
    .map((size) => {
      const value = values.get(size);
      if (!value || model.stale.has(size))
        throw Error('Match ' + point + ' on ' + size + ' first.');
      return { size, ...value };
    });
  if (!offsets.length) throw Error('Add another size first.');
  return { base, offsets, heightGrid: model.sheet.heightGrid };
}

export function saveRuleVersion(
  model: PieceGrading,
  point: string,
  name: string,
  garment: string,
  append = false,
) {
  const library = catalogOf(model);
  const key = ruleKey({ name, garment });
  const old = library.rules.find((r) => ruleKey(r) === key);
  if (!name.trim() || !garment.trim()) throw Error('Enter a rule name and garment type.');
  if (append !== !!old)
    throw Error(
      append ? 'Choose a saved rule.' : 'Rule already exists. Choose it to add a version.',
    );
  const version = captureRule(model, point);
  const last = old?.versions.at(-1);
  if (
    last &&
    last.base === version.base &&
    JSON.stringify(last.heightGrid) === JSON.stringify(version.heightGrid) &&
    last.offsets.length === version.offsets.length &&
    last.offsets.every(
      (p, i) => p.size === version.offsets[i].size && dist(p, version.offsets[i]) <= tolerance,
    )
  )
    throw Error('The latest version already has these values.');
  const next = { name, garment, versions: [...(old?.versions ?? []), version] };
  return store(saveGradeSheet(model.workspace, model.sheet), {
    rules: old ? library.rules.map((r) => (r === old ? next : r)) : [...library.rules, next],
    // Creating a rule at an unassigned point links only that point. Adding a
    // version never upgrades even the author without reviewing the differences.
    assignments:
      old || assignmentOf(model, point)
        ? library.assignments
        : [
            ...library.assignments,
            {
              pieceId: model.sheet.pieceId,
              point,
              version: 1,
              mode: 'link',
              rule: key,
              baseVertex: witness(model, point),
            },
          ],
  });
}

export function detachRule(model: PieceGrading, target: Target) {
  const library = catalogOf(model);
  const assignments = library.assignments.filter((a) => assignmentKey(a) !== assignmentKey(target));
  if (assignments.length === library.assignments.length) throw Error('No assignment here.');
  return store(model.workspace, { ...library, assignments });
}

function member(model: PieceGrading, pieceId: string) {
  return pieceId === model.sheet.pieceId
    ? model
    : readPieceGrading(model.fixture, model.workspace, pieceId);
}

export function ruleDifferences(
  model: PieceGrading,
  point: string,
  version: CatalogVersion,
  stack?: GradeStack,
) {
  const { sheet } = model;
  const vertex = witness(model, point);
  const assigned = assignmentOf(model, point);
  const prior = assigned?.rule.versions[assigned.target.version - 1];
  if (assigned && assigned.target.baseVertex !== vertex)
    throw Error('Base point changed. Review the assignment.');
  if (sheet.base !== version.base || (prior && prior.base !== sheet.base))
    throw Error('Different grading base. Review ' + sheet.pieceId + ' / ' + point + '.');
  for (const source of [version, prior]) {
    if (!source) continue;
    for (const key of [source.base, ...source.offsets.map((o) => o.size)]) {
      if (!sheet.sizes.includes(key)) continue;
      if (
        source.heightGrid
          ? !samePosition(source, sheet, key)
          : sheet.heightGrid?.cells.some((c) => c.key === key)
      )
        throw Error(
          'Different height for ' + key + '. Review ' + sheet.pieceId + ' / ' + point + '.',
        );
    }
  }
  const current = pointValues(model, point);
  const missing = [
    ...new Set([...(prior?.offsets ?? []), ...version.offsets].map((o) => o.size)),
  ].filter(
    (s) =>
      !sheet.sizes.includes(s) ||
      !version.offsets.some((o) => o.size === s) ||
      !current.has(s) ||
      model.stale.has(s),
  );
  if (missing.length) throw Error('Check missing sizes or bindings: ' + missing.join(', ') + '.');
  const protectedPoint = stackProtects(stack, point);
  return version.offsets.map((next) => {
    const { size } = next;
    const value = current.get(size)!;
    const before = prior?.offsets.find((p) => p.size === size);
    const changed = dist(value, next) > tolerance;
    const local = !!before && dist(before, value) > tolerance;
    const locked = protectedPoint || sheet.locked.includes(size);
    return {
      size,
      value,
      next,
      before,
      changed,
      local,
      locked,
      key: JSON.stringify([sheet.pieceId, point, size]),
      keep: changed && (local || locked),
    };
  });
}

export type RulePlan = {
  model: PieceGrading;
  preview?: GradeEditPreview;
  next: WorkspacePatternGeometry;
  rows: { target: RuleAssignment; cells: ReturnType<typeof ruleDifferences> }[];
};

export function previewRule(
  model: PieceGrading,
  rule: CatalogRule,
  version: number,
  targets: Target[],
  mode: 'link' | 'copy' | 'update',
  decisions: ReadonlyMap<string, boolean> = new Map(),
  stack?: GradeStack,
): RulePlan {
  const library = catalogOf(model);
  const revision = rule.versions[version - 1];
  if (!library.rules.includes(rule) || !revision || !targets.length)
    throw Error('Choose a rule version and a point.');
  const members = new Map([[model.sheet.pieceId, model]]);
  const groups = new Map<string, ReturnType<typeof compoundMove>>();
  const keys = new Set<string>();
  const rows = targets.map(({ pieceId, point }) => {
    const key = assignmentKey({ pieceId, point });
    if (keys.has(key)) throw Error('Duplicate assignment.');
    keys.add(key);
    const local = members.get(pieceId) ?? member(model, pieceId);
    members.set(pieceId, local);
    const prior = assignmentOf(local, point);
    if (mode === 'update') {
      if (prior?.rule !== rule || prior.target.mode !== 'link')
        throw Error('Only linked points can be updated.');
    } else if (prior) throw Error('Detach the existing assignment first.');
    const activeStack = local === model ? stack : undefined;
    const cells = ruleDifferences(local, point, revision, activeStack);
    const target: RuleAssignment = {
      pieceId,
      point,
      baseVertex: witness(local, point),
      rule: ruleKey(rule),
      mode: mode === 'copy' ? 'copy' : 'link',
      version,
    };
    for (const cell of cells) {
      if (!cell.changed) continue;
      if (mode === 'update' && (decisions.get(cell.key) ?? cell.keep)) continue;
      if (cell.locked)
        throw Error('Protected: ' + pieceId + ' / ' + point + ' / ' + cell.size + '.');
      const move = groups.get(pieceId) ?? compoundMove(local, point, [], activeStack);
      move.set(point, cell.size, { x: cell.next.x, y: cell.next.y });
      groups.set(pieceId, move);
    }
    return { target, cells };
  });
  const edits = [...groups].map(([, move]) => {
    const edit = move.finish();
    return { ...edit, targets: [...edit.changes.keys()] };
  });
  let preview: GradeEditPreview | undefined;
  if (edits.length) {
    const first = edits.find((e) => e.model === model) ?? edits[0];
    preview = previewDependencies({ ...first, others: edits.filter((e) => e !== first) });
    // An inherited move can reach a point that was deliberately left alone.
    // Check the final combined contour against each decision before accepting.
    const all = [preview, ...(preview.others ?? [])];
    for (const { target, cells } of rows) {
      const edit = all.find((e) => e.model.sheet.pieceId === target.pieceId);
      if (!edit) continue;
      const { rings, sheet } = edit.model;
      const base = rings.get(sheet.base)?.anchors.get(target.point);
      for (const cell of cells) {
        const outline = edit.changes.get(cell.size);
        if (!outline) continue;
        const ring = rings.get(cell.size)!;
        const actual = outline[ring.vertices.indexOf(ring.bindings.get(target.point)!)];
        const keep = mode === 'update' && (decisions.get(cell.key) ?? cell.keep);
        const expected = keep ? cell.value : cell.next;
        if (
          !actual ||
          !base ||
          dist(actual, { x: base.x + expected.x, y: base.y + expected.y }) > tolerance
        )
          throw Error(
            'Conflicting grade link: ' +
              target.pieceId +
              ' / ' +
              target.point +
              ' / ' +
              cell.size +
              '.',
          );
      }
    }
  }
  let state = preview ? commitGradeEdit(model.workspace, preview) : model.workspace;
  for (const { target } of rows) {
    if (!savedGradeSheet(state, target.pieceId))
      state = saveGradeSheet(state, members.get(target.pieceId)!.sheet);
  }
  const next = store(state, {
    ...library,
    assignments: [
      ...library.assignments.filter((a) => !keys.has(assignmentKey(a))),
      ...rows.map((row) => row.target),
    ],
  });
  return { model, preview, next, rows };
}

export function applyRule(state: WorkspacePatternGeometry, plan: RulePlan) {
  if (state !== plan.model.workspace) throw Error('Project changed. Review the rule again.');
  return plan.next;
}

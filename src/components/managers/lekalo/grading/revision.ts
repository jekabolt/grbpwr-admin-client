import { compareRuleTables, type RuleDifference } from './rule-comparison';
import { changedArtwork, type MarkDifference } from './exchange-check';
import { sha256Hex } from 'lib/features/sha256';
import { bboxOf, dist } from 'lib/grade-map/geom';
import type { GradeArtwork, ShirtFixture, ShirtPoint } from '../fixture';
import { readShirtPatternSource } from '../pattern-source';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { anchorIndices, assertGradeOutline } from './contour';
import {
  gradeRow,
  gradeSheetSchema,
  saveGradeOutlines,
  saveGradeSheet,
  savedGradeSheet,
  type GradeRow,
} from './document';
import { previewDependencies } from './inheritance';
import { commitGradeEdit, readPieceGrading, type PieceGrading } from './operations';
import { matchRuleRing } from './rul';
import { fitRevision, revisionToleranceMm } from './revision-fit';

type Outline = readonly ShirtPoint[];
type Revision = NonNullable<GradeRow['revision']>;
type Assignment = NonNullable<Revision['reassignments']>[number] & {
  index: number;
  previous: { size: string; rule: string }[];
  movements: { size: string; mm: number; direction?: string }[];
};
type Choice = 'local' | 'incoming' | 'previous';
const epsilon = 1e-5;

export function revisionMovement(from: ShirtPoint, to: ShirtPoint) {
  const mm = dist(from, to);
  if (mm <= epsilon) return;
  const x = to.x - from.x;
  const y = to.y - from.y;
  const direction =
    Math.abs(y) <= epsilon
      ? x > 0
        ? 'right'
        : 'left'
      : Math.abs(x) <= epsilon
        ? y > 0
          ? 'up'
          : 'down'
        : undefined;
  return { mm, direction };
}

export function compareRevision(previous: Outline, local: Outline, incoming: Outline) {
  if (previous.length !== local.length || local.length !== incoming.length)
    throw new Error('Review added or removed points.');
  let max = 0;
  let peak = 0;
  const changes = previous.flatMap((before, index) => {
    const current = local[index],
      next = incoming[index];
    const residual = dist(current, next);
    if (residual > max) {
      max = residual;
      peak = index;
    }
    const mine = dist(before, current) > epsilon;
    const theirs = dist(before, next) > epsilon;
    if (!mine && !theirs) return [];
    const kind = residual <= epsilon ? 'same' : !theirs ? 'local' : mine ? 'conflict' : 'incoming';
    return [{ index, kind, before, current, next }];
  });
  const conflicts = changes.filter((c) => c.kind === 'conflict');
  return { changes, conflicts, max, peak };
}

type ReviewRow = ReturnType<typeof compareRevision> & {
  size: string;
  revision: Revision;
  previous: Outline;
  local: Outline;
  indices: Map<string, number>;
};
type MarkSource = { cut: Outline; art?: GradeArtwork };
export type MarkDrawing = {
  size: string;
  original: MarkSource;
  incoming: MarkSource;
  dx: number;
  dy: number;
  differences: MarkDifference[];
};
export type RevisionReview = {
  assignments?: Assignment[];
  confirmed?: ReadonlySet<Assignment>;
  markDrawings?: MarkDrawing[];
  model: PieceGrading;
  originalModel?: PieceGrading;
  added?: string[];
  restored?: number;
  rows: ReviewRow[];
  ruleChanges?: RuleDifference[];
  fileMarks?: { size: string; details: string[] }[];
  issues: { size: string; reason: string }[];
  name: string;
};

// Tie each decision to this exact reading of this piece, never just a rule
// number that can be shared by other anchors or reused in another file.
export function pendingAssignments(review?: RevisionReview) {
  return review?.rows.length
    ? review.assignments?.filter((a) => !review.confirmed?.has(a)) ?? []
    : [];
}

export function toggleAssignment(review: RevisionReview, assignment: Assignment): RevisionReview {
  if (!review.assignments?.includes(assignment)) throw new Error('Review the new file again.');
  const confirmed = new Set(review.confirmed);
  if (confirmed.has(assignment)) confirmed.delete(assignment);
  else confirmed.add(assignment);
  return { ...review, confirmed };
}

// Infer a traversal from the tagged stations of BOTH sizes. The untagged
// points may be retained only if one cyclic order satisfies every witness.
export function ruleTraversal(count: number, pairs: [number, number][]) {
  if (count < 3 || new Set(pairs.map(([i]) => i)).size < 3) return;
  const [a, b] = pairs[0];
  const options = [1, -1]
    .map((dir) => Array.from({ length: count }, (_, i) => (b + (i - a) * dir + count) % count))
    .filter((map) => pairs.every(([i, j]) => map[i] === j));
  return options.length === 1 ? options[0] : undefined;
}

export async function reviewRuleRevision(
  model: PieceGrading,
  file: File,
  rul: File,
): Promise<RevisionReview> {
  return compareRuleSource(
    model,
    await readRuleSource(file, rul, model.sheet.projectSize ?? model.sheet.base),
  );
}

export async function readRuleSource(file: File, rul: File, desk: string) {
  const { fixture: incoming } = await readShirtPatternSource({ file, rul }, desk);
  const hashes = await Promise.all(
    [file, rul].map(async (f) => sha256Hex(new Uint8Array(await f.arrayBuffer()))),
  );
  const digest = await sha256Hex(new TextEncoder().encode(hashes.join('/')));
  if (!digest || hashes.some((h) => !h)) throw new Error('Could not verify the source files.');
  const name = file.name + ' + ' + rul.name;
  return { incoming, name, digest };
}

export function sourceRuleChanges(before: ShirtFixture, after: ShirtFixture) {
  return before.importedRuleTable && after.importedRuleTable
    ? compareRuleTables(before.importedRuleTable, after.importedRuleTable)
    : [];
}

export function compareRuleSource(
  model: PieceGrading,
  { incoming, name, digest }: Awaited<ReturnType<typeof readRuleSource>>,
  ruleChanges = sourceRuleChanges(model.fixture, incoming),
): RevisionReview {
  const { sheet, fixture, rings } = model;
  const { pieceId } = sheet;
  const desk = sheet.projectSize ?? sheet.base;
  const origin = fixture.importedGrading?.get(pieceId);
  if (!origin || origin.base !== desk)
    throw new Error('The active piece needs original RUL bindings.');
  const updated = incoming.importedGrading?.get(pieceId);
  if (!updated || updated.base !== desk)
    throw new Error('Check the incoming piece, base and rules.');
  const fresh = readPieceGrading(incoming, { pieces: [], removed: [] }, pieceId);
  const prior = rings.get(desk)!.outline;
  const after = fresh.rings.get(desk)!.outline;
  const first = bboxOf(prior),
    second = bboxOf(after);
  const dx = first.minX - second.minX;
  const dy = first.minY - second.minY;
  const align = (p: ShirtPoint) => ({ x: p.x + dx, y: p.y + dy });
  const base = prior.length === after.length && matchRuleRing(prior, after);
  const direct = base && prior.every((p, i) => dist(p, align(after[base[i]])) <= epsilon);
  const registration: [number, number][] = [];
  const assignments: Assignment[] = [];
  const accepted = new Map<string, Assignment['previous']>();
  for (const row of sheet.rows) {
    if (!updated.sizes.includes(row.sourceSize ?? row.size)) continue;
    for (const link of row.revision?.reassignments ?? []) {
      const prior = accepted.get(link.point) ?? [];
      prior.push({ size: row.size, rule: link.incoming });
      accepted.set(link.point, prior);
    }
  }
  const tags = origin.anchors.map((a) => {
    const witness = a.links.find((l) => l.size === desk);
    if (!witness?.ruleId) throw new Error('Missing original rule · ' + a.id);
    const matches = updated.anchors.filter((b) =>
      b.links.some((l) => l.size === desk && dist(witness.at, align(l.at)) <= epsilon),
    );
    if (
      matches.length !== 1 ||
      !prior[witness.index] ||
      dist(prior[witness.index], witness.at) > epsilon
    ) {
      const atPoint = updated.anchors.flatMap((b) =>
        b.links.filter((l) => l.size === desk && dist(witness.at, align(l.at)) <= epsilon),
      );
      const rule =
        atPoint.length === 1
          ? '#' + atPoint[0].ruleId
          : atPoint.length
            ? 'ambiguous point'
            : 'missing point';
      throw new Error(
        'Confirm changed rule assignments on the base. ' +
          pieceId +
          ' / ' +
          a.id +
          ' · #' +
          witness.ruleId +
          ' → ' +
          rule,
      );
    }
    const match = matches[0];
    const incomingLink = match.links.find((l) => l.size === desk)!;
    if (
      !incomingLink.ruleId ||
      !after[incomingLink.index] ||
      dist(after[incomingLink.index], incomingLink.at) > epsilon ||
      (base && base[witness.index] !== incomingLink.index)
    )
      throw new Error('Check the base point · ' + a.id);
    const previous = accepted.get(a.id)?.filter((p) => p.rule !== incomingLink.ruleId) ?? [];
    const changed = incomingLink.ruleId !== witness.ruleId || previous.length > 0;
    if (changed) {
      const local = sheet.anchors
        .find((point) => point.id === a.id)
        ?.links.find((l) => l.size === desk);
      if (
        !local ||
        local.index !== witness.index ||
        local.ruleId !== witness.ruleId ||
        dist(local.at, witness.at) > epsilon
      )
        throw new Error('Review changed point bindings · ' + a.id);
      assignments.push({
        point: a.id,
        index: witness.index,
        original: witness.ruleId,
        incoming: incomingLink.ruleId,
        previous,
        movements: [],
      });
    }
    registration.push([witness.index, incomingLink.index]);
    return { a, match, original: witness.ruleId, incomingId: incomingLink.ruleId };
  });
  const assigned = new Set(tags.map((t) => t.match));
  if (assigned.size !== tags.length || assigned.size !== updated.anchors.length) {
    const extra = updated.anchors
      .filter((a) => !assigned.has(a))
      .map((a) => a.id + ' #' + a.links.find((l) => l.size === desk)?.ruleId);
    throw new Error(
      'Review the new rule assignments. ' +
        pieceId +
        ' · ' +
        (extra.join(', ') || 'ambiguous base points'),
    );
  }
  if (!direct) {
    const fit = fitRevision(prior, after.map(align), registration);
    if (!fit || fit.mm > epsilon || fit.outline.some((p, i) => dist(p, prior[i]) > epsilon))
      throw new Error('The supplier base has changed. Check its alignment.');
  }
  const reassignments = assignments
    .filter((a) => a.original !== a.incoming)
    .map(({ point, original, incoming }) => ({ point, original, incoming }));
  const rows: ReviewRow[] = [],
    issues: RevisionReview['issues'] = [];
  const markDrawings: MarkDrawing[] = [];
  const fileMarks: NonNullable<RevisionReview['fileMarks']> = [];
  for (const token of updated.sizes) {
    const row = sheet.rows.find((r) => (r.sourceSize ?? r.size) === token);
    const size = row?.size ?? token;
    const differences: MarkDifference[] = [];
    const before = fixture.gradeArtwork?.get(pieceId)?.get(token);
    const file = incoming.gradeArtwork?.get(pieceId)?.get(token);
    const details = changedArtwork(before, file, { dx, dy }, differences);
    if (details.length) {
      fileMarks.push({ size, details });
      const oldCut = row?.original ?? rings.get(size)?.outline;
      const newCut = fresh.rings.get(token)?.outline;
      if (oldCut && newCut && differences.length)
        markDrawings.push({
          size,
          original: { cut: oldCut, art: before },
          incoming: { cut: newCut, art: file },
          dx,
          dy,
          differences,
        });
    }
    if (token === desk) continue;
    const ring = rings.get(size);
    const proposed = fresh.rings.get(token);
    const reject = (reason: string) => issues.push({ size, reason });
    if (!ring || !proposed || (sheet.omitted?.includes(token) && !row)) {
      reject('Match this size first');
      continue;
    }
    const original = row?.original ?? ring.outline;
    const previous = row?.revision?.outline ?? original;
    if (
      model.stale.has(size) ||
      row?.splits?.length ||
      row?.lineage ||
      row?.derived ||
      previous.length !== ring.outline.length ||
      original.length !== ring.outline.length
    ) {
      reject('Review changed point bindings');
      continue;
    }
    const pairs = tags.flatMap(
      ({ a, match, original: originalId, incomingId }): [number, number][] => {
        const left = a.links.find((l) => l.size === token);
        const right = match.links.find((l) => l.size === token);
        if (
          !left ||
          !right ||
          !original[left.index] ||
          left.ruleId !== originalId ||
          right.ruleId !== incomingId ||
          !proposed.outline[right.index] ||
          dist(right.at, proposed.outline[right.index]) > epsilon ||
          dist(left.at, original[left.index]) > epsilon
        )
          return [];
        return [[left.index, right.index]];
      },
    );
    if (pairs.length !== tags.length) {
      reject('Confirm the order of the rule points');
      continue;
    }
    const aligned = proposed.outline.map(align);
    const map =
      direct && original.length === aligned.length
        ? ruleTraversal(original.length, pairs)
        : undefined;
    const fit = map ? undefined : fitRevision(original, aligned, pairs);
    if (fit && fit.mm > revisionToleranceMm) {
      reject(
        'Fit error ' +
          fit.mm.toFixed(3) +
          ' mm at file V' +
          (fit.peak + 1) +
          ' · match points manually',
      );
      continue;
    }
    const outline = map ? map.map((j) => aligned[j]) : fit?.outline;
    if (!outline) {
      reject('Confirm the order of the rule points');
      continue;
    }
    const comparison = compareRevision(previous, ring.outline, outline);
    const indices = anchorIndices(ring);
    if (
      assignments.some((assignment) => {
        const link = origin.anchors
          .find((a) => a.id === assignment.point)
          ?.links.find((l) => l.size === token);
        return !link || indices.get(assignment.point) !== link.index;
      })
    ) {
      reject('Review changed point bindings');
      continue;
    }
    for (const assignment of assignments) {
      const i = indices.get(assignment.point)!;
      const movement = revisionMovement(previous[i], outline[i]);
      if (movement) assignment.movements.push({ size, ...movement });
    }
    if (!comparison.changes.some((c) => c.kind !== 'local')) continue;
    if (sheet.locked.includes(size) || sheet.base === size || sheet.constant || row?.facing) {
      reject('Protected size');
      continue;
    }
    rows.push({
      size,
      previous,
      local: ring.outline,
      ...comparison,
      indices,
      revision: {
        file: name,
        digest,
        source: 'rul',
        reassignments: reassignments.length ? reassignments : undefined,
        outline,
        fit: fit && { mm: fit.mm, peak: fit.peak, vertices: fit.vertices },
      },
    });
  }
  for (const size of sheet.sizes) {
    const source = sheet.rows.find((r) => r.size === size)?.sourceSize ?? size;
    if (!updated.sizes.includes(source))
      issues.push({ size, reason: 'Absent from file · kept in project' });
  }
  return { model, rows, issues, name, fileMarks, markDrawings, ruleChanges, assignments };
}

export type RevisionChoices = Map<string, Map<number, Choice>>;
export function mergeRevision(row: ReviewRow, choices?: Map<number, Choice>) {
  const result = [...row.local];
  for (const c of row.changes) {
    const choice = choices?.get(c.index);
    if (c.kind === 'conflict' && !choice) throw new Error('Resolve conflicts in ' + row.size + '.');
    if (choice === 'previous') result[c.index] = c.before;
    else if (choice === 'incoming' || (!choice && c.kind === 'incoming')) result[c.index] = c.next;
  }
  assertGradeOutline(result, row.local);
  return result;
}

export function previewRevision(review: RevisionReview, choices: RevisionChoices) {
  return previewDependencies(revisionEdit(review, choices));
}

function revisionEdit(review: RevisionReview, choices: RevisionChoices) {
  const { model, rows } = review;
  const id = model.sheet.pieceId;
  const changes = new Map<string, Outline>();
  const affected = new Map<string, string[]>();
  if (!rows.length) throw new Error('No matching changes to apply.');
  const pending = pendingAssignments(review)[0];
  if (pending)
    throw new Error(
      'Confirm rule change · ' +
        id +
        ' / ' +
        pending.point +
        ' · #' +
        pending.original +
        ' → #' +
        pending.incoming,
    );
  for (const row of rows) {
    const next = mergeRevision(row, choices.get(row.size));
    if (next.every((p, i) => dist(p, row.local[i]) <= epsilon)) continue;
    changes.set(row.size, next);
    affected.set(
      row.size,
      [...row.indices].filter(([, i]) => dist(next[i], row.local[i]) > epsilon).map(([key]) => key),
    );
  }
  if (changes.size && model.workspace.symmetryLinks?.some((l) => l.a === id || l.b === id))
    throw new Error('Review linked mirror pieces together.');
  return {
    model,
    pointId: '',
    pieces: [id],
    targets: [...changes.keys()],
    changes,
    affected,
  };
}

export function applyRevision(
  state: WorkspacePatternGeometry,
  review: RevisionReview,
  choices: RevisionChoices,
) {
  return planRevisions(state, (review.originalModel ?? review.model).fixture, [{ review, choices }])
    .next;
}

// Stage new DXF sizes on one immutable snapshot before resolving links. A sequential
// apply would make the next comparison stale and could move a dependent cut twice.
export function planRevisions(
  state: WorkspacePatternGeometry,
  fixture: ShirtFixture,
  selections: { review: RevisionReview; choices: RevisionChoices }[],
) {
  if (!selections.length) throw new Error('Choose a piece to update.');
  let workspace = state;
  const contours = new Map(fixture.gradeContours);
  const seen = new Set<string>();
  const blocks = new Set<string>();
  const scales = new Map<string, number>();
  for (const { review } of selections) {
    const original = review.originalModel ?? review.model;
    if (original.workspace !== state || original.fixture !== fixture)
      throw new Error('The project changed. Review the files again.');
    const { sheet } = review.model;
    const id = sheet.pieceId;
    if (seen.has(id)) throw new Error('Duplicate piece ' + id);
    seen.add(id);
    for (const { revision } of review.rows) {
      const r = revision.registration;
      if (!r) continue;
      const key = JSON.stringify([revision.digest, r.block, r.size]);
      if (blocks.has(key)) throw new Error('Cut already assigned · ' + r.block + ' ' + r.size);
      blocks.add(key);
      if (scales.has(revision.digest) && scales.get(revision.digest) !== r.mmPerUnit)
        throw new Error('Check file units · ' + revision.file);
      scales.set(revision.digest, r.mmPerUnit);
    }
    if (review.originalModel) {
      const cuts = review.model.fixture.gradeContours.get(id)!;
      const additions = new Map((review.added ?? []).map((size) => [size, cuts.get(size)!]));
      workspace = saveGradeOutlines(workspace, sheet, additions);
      if (cuts) contours.set(id, cuts);
    }
  }
  const prepared = workspace === state ? fixture : { ...fixture, gradeContours: contours };
  const [first, ...others] = selections.map(({ review, choices }) =>
    revisionEdit({ ...review, model: { ...review.model, workspace, fixture: prepared } }, choices),
  );
  const preview = previewDependencies({ ...first, others });
  const edits = [preview, ...(preview.others ?? [])];
  let next = commitGradeEdit(workspace, preview);
  for (const { review, choices } of selections) {
    const id = review.model.sheet.pieceId;
    const edit = edits.find((e) => e.model.sheet.pieceId === id)!;
    for (const row of review.rows) {
      const after = edit.changes.get(row.size);
      if (!after) continue;
      const chosen = choices.get(row.size);
      const intended = mergeRevision(row, chosen);
      for (const c of row.changes) {
        if (
          (chosen?.has(c.index) || c.kind !== 'local') &&
          dist(after[c.index], intended[c.index]) > epsilon
        )
          throw new Error('Review linked changes · ' + id + ' ' + row.size);
      }
    }
    next = saveRevision(next, review, edit);
  }
  return { next, edits, workspace: state, fixture };
}

function saveRevision(
  next: WorkspacePatternGeometry,
  review: RevisionReview,
  preview: ReturnType<typeof previewRevision>,
) {
  let sheet = savedGradeSheet(next, review.model.sheet.pieceId) ?? review.model.sheet;
  for (const row of review.rows) {
    const outline = preview.changes.get(row.size) ?? row.local;
    sheet = gradeRow(sheet, row.size, { revision: row.revision });
    sheet = {
      ...sheet,
      anchors: sheet.anchors.map((a) => ({
        ...a,
        links: a.links.map((link) => {
          if (link.size !== row.size) return link;
          const i = row.indices.get(a.id);
          if (i === undefined || dist(outline[i], link.at) > epsilon)
            throw new Error('Review the point assignments.');
          return {
            ...link,
            exception:
              (row.revision.source === 'contour' && link.ruleId
                ? link.exception || dist(link.at, row.previous[i]) > epsilon
                : dist(link.at, row.revision.outline[i]) > epsilon) || undefined,
          };
        }),
      })),
    };
  }
  return saveGradeSheet(next, gradeSheetSchema.parse(sheet));
}

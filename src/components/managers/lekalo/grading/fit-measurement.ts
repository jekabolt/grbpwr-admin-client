import type { ShirtFixture, ShirtPoint } from '../fixture';
import { chestPomId } from '../chest-adjustment';
import { evaluateShirtPom, type ShirtPom } from '../points-of-measure';
import { applyWorkspacePattern } from '../workspace-pieces';
import { compoundMove } from './compound';
import { sameGradeOutline } from './document';
import { samePosition } from './height-grid';
import { previewDependencies } from './inheritance';
import { assignmentOf } from './rule-library';
import { pieceSeams, pairReadings, pairStatus } from './pairs';
import { defaultSeamLengthLimits, type SeamLengthUnit } from '../seam-length-check';
import { measureCut, measurementGap, splitMeasurement, type MeasureChoice } from './measurement';
import {
  commitGradeEdit,
  pointValues,
  readPieceGrading,
  type GradeEditPreview,
  type PieceGrading,
} from './operations';
import { stackProtects, type GradeStack } from './stack';
import { gradeReadings, gradeScene } from './view';

type Reading = NonNullable<ReturnType<typeof measureCut>>;
export type FitAxis = 'chord' | 'vertical' | 'horizontal';
export type FitMove = { point: string; axis: FitAxis; weight: number };
export type FitContext = {
  tolerance?: { unit: SeamLengthUnit; limit?: number };
  model: PieceGrading;
  fixture: ShirtFixture;
  source: ShirtFixture;
  choice: MeasureChoice;
  size: string;
  selected: string;
  stack?: GradeStack;
  lock?: 'xy' | 'x' | 'y';
};
type Segment = Reading['segments'][number];

export function fitOptions(ctx: FitContext, segment: Segment) {
  const { model, selected, size, choice, stack } = ctx;
  const part =
    segment.pieceId === model.sheet.pieceId
      ? model
      : readPieceGrading(model.fixture, model.workspace, segment.pieceId);
  const { sheet, rings, stale } = part;
  if (!samePosition(model.sheet, sheet, size))
    throw Error('Review the height on ' + segment.pieceId + '.');
  const protectedSize = sheet.base === size || !!sheet.constant || sheet.locked.includes(size);
  const ring = rings.get(size);
  if (!ring || stale.has(size) || stale.has(sheet.base))
    throw Error('Match the points on ' + segment.pieceId + '.');
  const localStack = part === model ? stack : undefined;
  const side = choice.side;
  const adjacent = side && gradeReadings(gradeScene(part), selected).lengths.get(size)?.[side]?.id;
  const points = [...ring.anchors.keys()].filter(
    (p) =>
      (!side || p === selected || p === adjacent) &&
      rings.get(sheet.base)?.anchors.has(p) &&
      !stackProtects(localStack, p),
  );
  if (side && !adjacent) throw Error('Check both ends of this cut.');
  const ends = [segment.points[0], segment.points.at(-1)!];
  const matched = points.find((p) => {
    const at = ring.anchors.get(p)!;
    return ends.some((q) => Math.hypot(at.x - q.x, at.y - q.y) < 1e-5);
  });
  const preferred = side && points.includes(selected) ? selected : matched;
  return { part, points, preferred, protectedSize, localStack };
}

function unit(segment: Segment, direction: FitAxis): ShirtPoint {
  if (direction === 'horizontal') return { x: 1, y: 0 };
  if (direction === 'vertical') return { x: 0, y: 1 };
  const a = segment.points[0],
    b = segment.points.at(-1)!;
  const x = b.x - a.x,
    y = b.y - a.y,
    length = Math.hypot(x, y);
  if (length < 1e-6) throw Error('Choose a direction for this closed path.');
  return { x: x / length, y: y / length };
}

// Each sample starts from the same unmodified geometry. The true cut length
// includes the intermediate stations displaced by the anchor's A/B weights.
function solve(initial: number[], wanted: number[], sample: (shifts: number[]) => number[]) {
  const error = (lengths: number[]) => Math.max(...lengths.map((v, i) => Math.abs(v - wanted[i])));
  let lengths = initial,
    shifts = initial.map(() => 0);
  for (let iteration = 0; iteration < 14; iteration++) {
    const prior = error(lengths);
    if (prior < 1e-5) return shifts;
    const slopes = shifts.map((_, i) => {
      const probe = shifts.slice();
      probe[i] += 0.01;
      return sample(probe).map((mm, k) => (mm - lengths[k]) / 0.01);
    });
    // The same anchor can affect a neighbouring measurement on the piece.
    // Solve all segment corrections together, with pivoting and backtracking.
    const rows = lengths.map((v, i) => [...slopes.map((s) => s[i]), wanted[i] - v]);
    for (let i = 0; i < rows.length; i++) {
      let best = i;
      for (let k = i + 1; k < rows.length; k++)
        if (Math.abs(rows[k][i]) > Math.abs(rows[best][i])) best = k;
      [rows[i], rows[best]] = [rows[best], rows[i]];
      const pivot = rows[i][i];
      if (!Number.isFinite(pivot) || Math.abs(pivot) < 1e-5)
        throw Error(
          'This point cannot control the length in that direction. Choose another point or direction.',
        );
      rows[i] = rows[i].map((v) => v / pivot);
      for (const [k, row] of rows.entries()) {
        if (k === i) continue;
        const factor = row[i];
        rows[k] = row.map((v, j) => v - factor * rows[i][j]);
      }
    }
    let improved = false;
    for (let step = 1; step >= 1 / 128; step /= 2) {
      const next = shifts.map((v, i) => v + step * rows[i].at(-1)!);
      try {
        const measured = sample(next);
        if (error(measured) >= prior) continue;
        lengths = measured;
        shifts = next;
        improved = true;
        break;
      } catch {
        // Large trial moves can cross the outline. Never retain such a sample.
      }
    }
    if (!improved) break;
  }
  if (error(lengths) > 0.001)
    throw Error(
      'Cannot reach this length. Remaining ' +
        Number(error(lengths).toFixed(3)) +
        ' mm. Review the point or direction.',
    );
  return shifts;
}

function read(
  ctx: FitContext,
  model: PieceGrading,
  fixture: ShirtFixture,
  draft?: GradeEditPreview,
) {
  const scene = gradeScene(model, undefined, draft);
  const found = measureCut(
    fixture,
    scene,
    gradeReadings(scene, ctx.selected),
    ctx.choice,
    ctx.size,
  );
  if (!found || !Number.isFinite(found.mm)) throw Error('Review the measured path for this size.');
  return found;
}

function changedFixture(fixture: ShirtFixture, draft: GradeEditPreview, size: string) {
  const gradeContours = new Map(fixture.gradeContours);
  for (const edit of [draft, ...(draft.others ?? [])]) {
    const outline = edit.changes.get(size);
    if (!outline) continue;
    const id = edit.model.sheet.pieceId;
    const sizes = new Map(gradeContours.get(id));
    sizes.set(size, [...outline]);
    gradeContours.set(id, sizes);
  }
  return { ...fixture, gradeContours };
}

export function previewMeasurement(
  ctx: FitContext,
  target: number,
  moves: FitMove[],
  poms: readonly ShirtPom[] = [],
) {
  const { model, fixture, choice, size, lock, stack, selected } = ctx;
  const id = model.sheet.pieceId;
  const before = read(ctx, model, fixture);
  const { change } = measurementGap(before.mm, target);
  if (Math.abs(change) < 0.001) throw Error('This length already matches.');
  if (before.segments.length !== moves.length) throw Error('Review the measurement parts.');
  const factor = (choice.pom?.fullRound ? 2 : 1) * (choice.pom?.id === chestPomId ? 0.5 : 1);
  const parts = before.segments.map((seg, i) => {
    const { part, protectedSize, points, localStack } = fitOptions(ctx, seg);
    const move = moves[i];
    if (move.weight && (protectedSize || !points.includes(move.point)))
      throw Error('Choose an editable point for ' + seg.pieceId + ' or redistribute its share.');
    const axis = move.weight ? unit(seg, move.axis) : { x: 0, y: 0 };
    if ((lock === 'x' && Math.abs(axis.y) > 1e-7) || (lock === 'y' && Math.abs(axis.x) > 1e-7))
      throw Error('Choose a direction along the unlocked axis.');
    if (
      choice.pom &&
      !sameGradeOutline(
        part.rings.get(size)?.outline,
        fixture.gradeContours.get(seg.pieceId)?.get(size),
      )
    )
      throw Error('Review the measurement against the working cut on ' + seg.pieceId + '.');
    return { seg, part, move, axis, localStack, index: i };
  });
  const split = splitMeasurement(
    change,
    moves.map((m) => ({ weight: m.weight, factor, locked: false })),
  );
  const wanted = parts.map(({ seg }, i) => seg.mm + split.pieces[i].perPiece);
  if (wanted.some((n) => n < 1e-5)) throw Error('A section would collapse. Review the shares.');
  const moving = parts.filter((p) => p.move.weight > 0);
  const variables = moving.map(({ part, move }) => {
    const current = pointValues(part, move.point).get(size);
    if (!current) throw Error('Match ' + move.point + ' on both sizes.');
    return current;
  });
  const build = (shifts: number[]) => {
    const pieces = new Map<string, ReturnType<typeof compoundMove>>();
    for (const [i, { part, move, localStack, axis }] of moving.entries()) {
      const key = part.sheet.pieceId;
      let edit = pieces.get(key);
      if (!edit) {
        edit = compoundMove(part, move.point, [size], localStack);
        pieces.set(key, edit);
      }
      edit.set(move.point, size, {
        x: variables[i].x + axis.x * shifts[i],
        y: variables[i].y + axis.y * shifts[i],
      });
    }
    const main = pieces.get(id)?.finish() ?? compoundMove(model, selected, [size], stack).finish();
    pieces.delete(id);
    main.others = [...pieces.values()].map((m) => m.finish());
    return main;
  };
  const shifts = solve(
    moving.map((p) => p.seg.mm),
    moving.map((p) => wanted[p.index]),
    (values) => {
      const draft = build(values);
      const candidate = read(
        ctx,
        model,
        choice.pom ? changedFixture(fixture, draft, size) : fixture,
        draft,
      );
      return moving.map(({ index }) => candidate.segments[index].mm);
    },
  );
  const draft = previewDependencies(build(shifts));
  // Preflight the complete command, including followers, linked halves, local
  // exceptions and mark checks. Re-read the exact saved contours in memory.
  const state = commitGradeEdit(model.workspace, draft);
  const projected = applyWorkspacePattern(ctx.source, state);
  const updated = readPieceGrading(projected, state, id);
  const afterFixture = {
    ...fixture,
    gradeContours: new Map(fixture.gradeContours),
    gradedFusingSources: new Map(fixture.gradedFusingSources),
  };
  const changed = new Set<string>();
  const overrides = new Set<string>();
  for (const edit of [draft, ...(draft.others ?? [])]) {
    if (!edit.changes.has(size)) continue;
    for (const point of edit.affected?.get(size) ?? [edit.pointId]) {
      const { sheet } = edit.model;
      const link = sheet.anchors.find((a) => a.id === point)?.links.find((l) => l.size === size);
      const assignment = assignmentOf(edit.model, point);
      const rules = [
        !link?.exception && link?.ruleId,
        assignment?.target.mode === 'link' && assignment.rule.name,
      ].filter(Boolean);
      if (rules.length) overrides.add(sheet.pieceId + ' / ' + point + ' · ' + rules.join(', '));
    }
    for (const key of edit.pieces) {
      changed.add(key);
      const contour = projected.gradeContours.get(key)?.get(size);
      if (!contour && choice.pom) throw Error('Check the graded cut on ' + key + '.');
      if (contour) afterFixture.gradeContours.set(key, projected.gradeContours.get(key)!);
      const sewing = projected.gradedFusingSources.get(key);
      if (sewing) afterFixture.gradedFusingSources.set(key, sewing);
    }
  }
  for (const [key, cut] of draft.changes) {
    const original = model.rings.get(key)!;
    for (const [point, vertex] of original.bindings) {
      if (!stackProtects(stack, point)) continue;
      const i = original.vertices.indexOf(vertex);
      if (Math.hypot(cut[i].x - original.outline[i].x, cut[i].y - original.outline[i].y) > 1e-6)
        throw Error('Stack protects ' + point + '.');
    }
  }
  const after = read(ctx, updated, afterFixture);
  if (
    Math.abs(after.mm - target) > 0.001 ||
    after.segments.length !== wanted.length ||
    after.segments.some(
      (part, i) => part.pieceId !== parts[i].seg.pieceId || Math.abs(part.mm - wanted[i]) > 0.001,
    )
  )
    throw Error(
      'The saved shape would measure ' +
        Number(after.mm.toFixed(3)) +
        ' mm. Review linked pieces and shares.',
    );
  const impacts = poms
    .filter(
      (p) =>
        !p.excluded && p.id !== choice.pom?.id && p.parts.some((a) => changed.has(a.a.pieceId)),
    )
    .flatMap((p) => {
      if (p.torsoSection || p.spatial) return [];
      try {
        const from = evaluateShirtPom(fixture, p, size)?.mm;
        const to = evaluateShirtPom(afterFixture, p, size)?.mm;
        if (from !== undefined && to !== undefined && Math.abs(to - from) < 0.001) return [];
        return [{ label: p.code, from, to }];
      } catch {
        return [{ label: p.code, from: undefined, to: undefined }];
      }
    });
  const tolerance = ctx.tolerance ?? {
    unit: 'mm' as const,
    limit: Number(defaultSeamLengthLimits.mm),
  };
  const seams = new Map<
    string,
    {
      id: string;
      label: string;
      from?: number;
      to?: number;
      reason?: string;
      status: ReturnType<typeof pairStatus>;
    }
  >();
  for (const edit of [draft, ...(draft.others ?? [])]) {
    if (!edit.changes.has(size)) continue;
    const part = edit.model;
    const baseline = gradeScene(part);
    const candidate = gradeScene(part, undefined, edit);
    const combined =
      edit === draft
        ? draft
        : { ...edit, others: [draft, ...(draft.others ?? []).filter((other) => other !== edit)] };
    for (const seam of pieceSeams(fixture, part.sheet.pieceId)) {
      if (seams.has(seam.id)) continue;
      const prior = pairReadings(fixture, part, baseline, seam, undefined, undefined, size)[0];
      const next = pairReadings(fixture, part, candidate, seam, combined, undefined, size)[0];
      seams.set(seam.id, {
        id: seam.id,
        label: seam.name || seam.id,
        status: next ? pairStatus(next, tolerance.unit, tolerance.limit) : 'NOT CHECKED',
        from: prior?.differenceMm,
        to: next?.differenceMm,
        reason: next?.reason,
      });
    }
  }
  return {
    draft,
    before,
    after,
    target,
    impacts,
    tolerance,
    seams: [...seams.values()],
    overrides: [...overrides],
    shifts: moving.map(({ seg, move, axis }, i) => ({
      pieceId: seg.pieceId,
      point: move.point,
      x: shifts[i] * axis.x,
      y: shifts[i] * axis.y,
    })),
  };
}
export type MeasurementPreview = ReturnType<typeof previewMeasurement>;

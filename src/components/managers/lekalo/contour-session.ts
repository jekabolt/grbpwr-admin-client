import { sizeMoveSchema } from './size-move';
import { easeSchema, type EaseChange } from './desk-ease';
import { layerNames } from './grading/layer-names';
import { notchReferenceSchema, type NotchReference } from './notch-distance';
import { shirtConstructionFeatures } from './sewing';
import { dist } from 'lib/grade-map/geom';
import {
  landmarkSchema,
  landmarkTask,
  resolveLandmark,
  type Landmark,
  type Task,
} from './desk-landmarks';
import { extractOperation, type ExtractOperation } from './desk-extract';
import { pathNodes } from './desk-path';
import { shirtDartsSchema } from './darts';
import { internalPatchSchema, type InternalPatch } from './internal-desk';
import { assertRules } from './desk-rules';
import { ruleSchema, type Rule } from './desk-rule-schema';
import { watchSchema } from './desk-measures';
import { verifyHandPair, verifyReshape } from './hand-pair';
import { z } from 'zod';
import { isShirtPieceEdit } from './piece-edits';
import { allowanceProfileSchema } from './seam-allowance';
import { contourStamp } from './contour-storage';
import type { ContourPlan, PairStep, Proposal } from './contour-review';
import type { ShirtFixture } from './fixture';

// Persist source identities, never a transient index in the filtered drawing.
const productionFix = z
  .object({
    kind: z.literal('production'),
    repair: z.discriminatedUnion('action', [
      z.object({ action: z.literal('internal'), key: z.string().min(1) }).strict(),
      z
        .object({
          action: z.literal('edge'),
          key: z.string().min(1),
          at: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
        })
        .strict(),
      z
        .object({
          action: z.literal('pair'),
          mode: z.enum(['inside', 'outside', 'zero']),
          mm: z.number().finite().min(0).max(100),
        })
        .strict(),
    ]),
  })
  .strict();
export type ProductionFix = z.infer<typeof productionFix>;

export type ContourOperation =
  | ProductionFix
  | ExtractOperation
  | {
      kind: 'dart';
      seed: string;
      dartId: string;
      at: import('./fixture').ShirtPoint;
      fraction: number;
      fixed: 'before' | 'after';
    }
  | import('./hand-geometry').ShapeEdit
  | { kind: 'split'; start: string; ratio: number; sewing: boolean; seed: string }
  | { kind: 'smooth'; start: string; sewing: boolean; seed: string }
  | { kind: 'delete'; key: string }
  | { kind: 'notch'; at: import('./fixture').ShirtPoint; id: string; reference?: NotchReference }
  | {
      kind: 'revise-notch';
      at: import('./fixture').ShirtPoint;
      id: string;
      reference: NotchReference;
      previous: number;
    }
  | { kind: 'remove-notch'; id: string }
  | { kind: 'edge-allowance'; start: string; end: string; delta: number }
  | { kind: 'allowance'; profile?: import('./seam-allowance').AllowanceProfile };
export type HandPair = {
  pieceId: string;
  seamId: string;
  pair: [
    {
      pieceId: string;
      operation: import('./hand-geometry').ShapeEdit | Extract<ContourOperation, { kind: 'notch' }>;
    },
    {
      pieceId: string;
      operation: import('./hand-geometry').ShapeEdit | Extract<ContourOperation, { kind: 'notch' }>;
    },
  ];
};
export type FitStep =
  | PairStep
  | { pieceId: string; proposal: Proposal }
  | {
      pieceId: string;
      operation: Extract<ContourOperation, { kind: 'reshape' | 'split' | 'allowance' }>;
    };
export type FitCommand = { pieceId: string; fitting: string; steps: FitStep[] };
type EaseStep = { pieceId: string; ease: EaseChange };
type ReferenceStep = { pieceId: string; task: Task; landmark: Landmark | null };
export type DeskCommand =
  | EaseStep
  | ReferenceStep
  | FitCommand
  | { pieceId: string; internal: InternalPatch }
  | { pieceId: string; rules: Rule[] }
  | HandPair
  | { pieceId: string; proposal: Proposal }
  | { pieceId: string; operation: ContourOperation }
  | PairStep;
export type DeskState = {
  source: ShirtFixture;
  root: ContourPlan;
  plan: ContourPlan;
  past: DeskCommand[];
  future: DeskCommand[];
  checkpoints: ReadonlyMap<number, ContourPlan>;
};

export function runDeskCommand(parent: ContourPlan, step: DeskCommand) {
  if ('ease' in step) {
    if (!parent.ease) throw Error('Open the seam on the main pattern.');
    const next = parent.ease(step.ease);
    assertRules(next.candidate, parent.rules, parent.poms);
    return {
      ...next,
      rules: parent.rules,
      geometry: parent.geometry,
      easeEdits: [...(parent.easeEdits ?? []).filter((v) => v.seam !== step.ease.seam), step.ease],
    };
  }
  if ('landmark' in step) {
    if (!parent.geometry) throw Error('Open the pattern to save reference points.');
    const { pieceId, task } = step;
    const saved = (parent.geometry.fitLandmarks ?? []).filter(
      (v) => v.pieceId !== pieceId || v.task !== task,
    );
    if (step.landmark) {
      const entry = landmarkSchema.parse(step.landmark);
      if (
        entry.task !== task ||
        entry.pieceId !== pieceId ||
        !resolveLandmark(parent.candidate, entry)
      )
        throw Error('Select both reference points again.');
      saved.push(entry);
    }
    return { ...parent, geometry: { ...parent.geometry, fitLandmarks: saved } };
  }
  if ('rules' in step) {
    const rules = ruleSchema.array().parse(step.rules);
    // Allow removal of a stale reference even when another invalid lock remains.
    assertRules(
      parent.candidate,
      rules.filter((r) => !parent.rules?.some((old) => JSON.stringify(old) === JSON.stringify(r))),
      parent.poms,
    );
    return { ...parent, rules };
  }
  // One fitting operation can touch several pieces. Check the finished assembly
  // before making any part of it visible in the history.
  const next =
    'fitting' in step
      ? step.steps.reduce<ContourPlan>((plan, part) => runGeometry(plan, part), parent)
      : runGeometry(parent, step);
  assertRules(next.candidate, parent.rules, parent.poms);
  const fitLandmarks = parent.geometry?.fitLandmarks;
  const geometry =
    fitLandmarks && next.geometry && fitLandmarks !== next.geometry.fitLandmarks
      ? { ...next.geometry, fitLandmarks }
      : next.geometry;
  return { ...next, geometry, rules: parent.rules, easeEdits: parent.easeEdits };
}
function runGeometry(
  parent: ContourPlan,
  step: Exclude<DeskCommand, { rules: Rule[] } | FitCommand | ReferenceStep | EaseStep>,
) {
  if ('internal' in step) {
    if (!parent.internal) throw Error('Internal geometry unavailable.');
    return parent.internal.update(step.internal);
  }
  if ('pair' in step) {
    if (!parent.operate) throw new Error('Unsupported contour action.');
    const [a, b] = step.pair;
    if (
      a.pieceId === b.pieceId ||
      a.operation.kind !== b.operation.kind ||
      step.pieceId !== a.pieceId
    )
      throw new Error('Check the two pieces.');
    const next = parent.operate(a.pieceId, a.operation);
    const both = next.operate!(b.pieceId, b.operation);
    verifyHandPair(parent.candidate, both.candidate, step);
    return both;
  }
  if ('operation' in step) {
    if (!parent.operate) throw new Error('Unsupported contour action.');
    const next = parent.operate(step.pieceId, step.operation);
    if (step.operation.kind === 'reshape')
      verifyReshape(parent.candidate, next.candidate, step.pieceId, step.operation);
    return next;
  }
  if (!('proposal' in step)) return parent.adjust(step);
  if (!parent.propose) throw new Error('This piece cannot be edited here.');
  return parent.propose(step.pieceId, step.proposal);
}

// Bounded checkpoints keep repeated Undo responsive without retaining one
// fixture per gesture. Commands remain unbounded and are the only saved history.
export function beginDesk(source: ShirtFixture, root: ContourPlan): DeskState {
  return { source, root, plan: root, past: [], future: [], checkpoints: new Map() };
}
export function stageDesk(state: DeskState, steps: DeskCommand[]): DeskState {
  if (!steps.length) return state;
  const checkpoints = new Map(state.checkpoints);
  let plan = state.plan;
  for (const [i, step] of steps.entries()) {
    if ('operation' in step && step.operation.kind === 'revise-notch') {
      const { id, previous, reference } = step.operation;
      const prior = [...state.past, ...steps.slice(0, i)].findLast(
        (s) =>
          s.pieceId === step.pieceId &&
          'operation' in s &&
          'id' in s.operation &&
          s.operation.id === id,
      );
      const op = prior && 'operation' in prior && prior.operation;
      const old = op && (op.kind === 'notch' || op.kind === 'revise-notch') && op.reference;
      if (
        !old ||
        old.distance.mm !== previous ||
        previous === reference.distance.mm ||
        old.distance.from !== reference.distance.from ||
        !!old.distance.stitching !== !!reference.distance.stitching ||
        old.edges.some((key, j) => reference.edges[j] !== key)
      )
        throw Error('Select the notch in this draft again.');
    }
    const depth = state.past.length + i;
    if (depth > 0 && depth % 10 === 0) {
      checkpoints.set(depth, plan);
      if (checkpoints.size > 6) checkpoints.delete(checkpoints.keys().next().value!);
    }
    plan = runDeskCommand(plan, step);
  }
  return { ...state, plan, checkpoints, past: [...state.past, ...steps], future: [] };
}
export function travelDesk(state: DeskState, redo: boolean): DeskState {
  const step = (redo ? state.future : state.past).at(-1);
  if (!step) return state;
  if (redo) return { ...stageDesk(state, [step]), future: state.future.slice(0, -1) };
  const past = state.past.slice(0, -1);
  const checkpoints = new Map([...state.checkpoints].filter(([depth]) => depth <= past.length));
  const [offset, parent] = [...checkpoints].at(-1) ?? [0, state.root];
  const replay = stageDesk(
    { ...state, checkpoints, past: past.slice(0, offset), plan: parent },
    past.slice(offset),
  );
  return { ...replay, future: [...state.future, step] };
}
export function commitDesk(
  state: DeskState,
  current: ShirtFixture,
  options?: import('./contour-review').DeskCommit | string | null,
) {
  if (state.source !== current)
    throw new Error('Pattern changed. Reopen this draft before applying.');
  if (typeof options === 'string' || options === null)
    return commitGradeDesk(state, current, options);
  if (state.past.length || options?.range?.length) {
    assertRules(state.plan.candidate, state.plan.rules, state.plan.poms);
    applyDesk(state, options);
  }
}

// Only send the changed metadata. Grading builds the final geometry from
// its own size document and must retain that document's version checks.
function applyDesk(state: DeskState, options?: import('./contour-review').DeskCommit) {
  const { plan } = state;
  if (state.past.some((s) => 'landmark' in s))
    options = { ...options, fitLandmarks: plan.geometry?.fitLandmarks };
  if (plan.rules !== undefined) options = { ...options, rules: plan.rules };
  plan.apply(options);
}

function commitGradeDesk(state: DeskState, current: ShirtFixture, draft?: string | null) {
  if (state.source !== current)
    throw new Error('Pattern changed. Reopen this draft before applying.');
  if (!state.past.length) return;
  if (draft === undefined) return applyDesk(state);
  if (state.plan.easeEdits?.length) throw Error('Set ease on the main pattern.');
  const movement = state.past.some(
    (step) =>
      'proposal' in step ||
      'move' in step ||
      ('operation' in step && step.operation.kind === 'edge-allowance'),
  );
  const operations = state.past.flatMap((step) =>
    'operation' in step && step.operation.kind !== 'edge-allowance' ? [step] : [],
  );
  if (movement && operations.length) {
    for (const { operation: op, pieceId } of operations) {
      if ((op.kind !== 'notch' && op.kind !== 'revise-notch') || !op.reference)
        throw new Error('Apply grading moves separately from other contour tools.');
      const notches = shirtConstructionFeatures(state.plan.candidate, pieceId)?.notches;
      const notch = notches?.find((n) => n.markId === op.id);
      if (
        !notches ||
        !notch ||
        notches.some((other) => other !== notch && dist(other.at, notch.at) <= 0.05)
      )
        throw Error(
          'Review the notch at ' + op.reference.distance.mm + ' mm before applying the move.',
        );
    }
  }
  if (
    operations.some(
      ({ operation: { kind } }) =>
        kind !== 'notch' && kind !== 'revise-notch' && kind !== 'remove-notch',
    )
  )
    return applyDesk(state);
  assertRules(state.plan.candidate, state.plan.rules, state.plan.poms);
  applyDesk(state, { draft });
}

const key = z.string().min(1);
const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const repair = z.object({
  id: key,
  seamId: key,
  at: point,
  index: z.number().int().nonnegative(),
  delta: z.number().finite(),
  keys: z.array(key),
  residuals: z.array(z.number().finite()),
});
const target = z.object({ start: key, end: key, lengthMm: z.number().finite().positive() });
const move = z.custom<Proposal['move']>((value) =>
  isShirtPieceEdit({ name: 'Move', widthMm: 1, heightMm: 1, moves: [value] }),
);
const station = { start: key, sewing: z.boolean(), seed: z.string().uuid() };
const reshape = z.object({
  kind: z.literal('reshape'),
  ...station,
  end: key,
  lo: z.number().finite().nonnegative(),
  hi: z.number().finite().positive(),
  points: z.array(point).min(2).max(32768),
  keepLength: z.boolean().optional(),
  nativeBend: z.boolean().optional(),
  sourceMm: z.array(z.number().finite().nonnegative()).min(2).max(32768).optional(),
  nodes: pathNodes.optional(),
});
const newNotch = z.object({
  kind: z.literal('notch'),
  reference: notchReferenceSchema.optional(),
  at: point,
  id: z.string().uuid(),
});
const side = z.object({ pieceId: key, operation: z.union([reshape, newNotch]) });
const split = z.object({ kind: z.literal('split'), ...station, ratio: z.number().gt(0).lt(1) });
const allowance = z.object({
  kind: z.literal('allowance'),
  profile: allowanceProfileSchema.optional(),
});
const operation = z.discriminatedUnion('kind', [
  productionFix,
  extractOperation,
  reshape,
  z.object({
    kind: z.literal('dart'),
    seed: z.string().uuid(),
    dartId: key,
    at: point,
    fraction: z.number().gt(0).lte(1),
    fixed: z.enum(['before', 'after']),
  }),
  split,
  z.object({ kind: z.literal('smooth'), ...station }),
  z.object({ kind: z.literal('delete'), key }),
  newNotch,
  z.object({ kind: z.literal('remove-notch'), id: key }),
  z.object({
    kind: z.literal('revise-notch'),
    at: point,
    id: z.string().uuid(),
    reference: notchReferenceSchema,
    previous: z.number().finite().positive(),
  }),
  z.object({ kind: z.literal('allowance'), profile: allowanceProfileSchema.optional() }),
  z.object({
    kind: z.literal('edge-allowance'),
    start: key,
    end: key,
    delta: z
      .number()
      .finite()
      .min(-100)
      .max(100)
      .refine((n) => Math.abs(n) >= 0.01),
  }),
]);
const fitStep = z.union([
  z.object({ pieceId: key, operation: z.union([reshape, split, allowance]) }).strict(),
  z
    .object({
      pieceId: key,
      proposal: z.object({ move, target: target.optional(), repair: repair.optional() }),
    })
    .strict(),
  z.object({ pieceId: key, move, target }).strict(),
  z.object({ pieceId: key, repair }).strict(),
]);
const command = z.union([
  z.object({ pieceId: key, ease: easeSchema }).strict(),
  z.object({ pieceId: key, task: landmarkTask, landmark: landmarkSchema.nullable() }).strict(),
  z
    .object({ pieceId: key, fitting: key.max(160), steps: z.array(fitStep).min(1).max(16) })
    .strict(),
  z.object({ pieceId: key, internal: internalPatchSchema }).strict(),
  z.object({ pieceId: key, rules: z.array(ruleSchema) }).strict(),
  z.object({ pieceId: key, seamId: key, pair: z.tuple([side, side]) }).strict(),
  z.object({ pieceId: key, operation }).strict(),
  z
    .object({
      pieceId: key,
      proposal: z.object({ move, target: target.optional(), repair: repair.optional() }),
    })
    .strict(),
  z.object({ pieceId: key, move, target }).strict(),
  z.object({ pieceId: key, repair }).strict(),
]);
const savedLayers = z.record(z.enum(layerNames), z.enum(['off', 'background', 'pick']));
// A kept movement must still update its grade after the page is reloaded.
// The point and the grading view are not inferred from the last open tool.
const gradeOrigin = z.object({
  pieceId: key,
  vertex: key,
  point: key,
  size: key,
  projectSize: key,
  view: z.object({
    display: z
      .object({
        layers: savedLayers,
        restoreLayers: savedLayers.optional(),
        grid: z.boolean(),
        isolation: z.enum(['all', 'piece', 'pair']),
        partner: key.optional(),
        shown: z.array(key).nullable().optional(),
        restore: z.object({ active: key, visible: z.array(key) }).optional(),
      })
      .optional(),
    ruler: z
      .object({
        side: z.enum(['before', 'after']),
        mm: z.number().finite().positive(),
        stitching: z.boolean(),
      })
      .optional(),
    dimension: z.enum(['size', 'height']),
    mode: z.enum(['base', 'step']),
    stack: z
      .union([
        z.object({ kind: z.enum(['x', 'y', 'xy']), anchor: key }),
        z.object({ kind: z.enum(['direction', 'segment']), anchor: key, second: key }),
        z.object({ kind: z.enum(['center', 'left', 'right', 'top', 'bottom']) }),
      ])
      .optional(),
    rules: z.boolean(),
    lens: z.boolean(),
    edit: z.boolean(),
    zoom: z.union([z.literal(2), z.literal(4), z.literal(8)]),
  }),
});
export type GradeOrigin = ReturnType<
  typeof import('./grading/contour-jump').resolveContourPoint
> & {
  view: import('./grading/contour-jump').GradeContourView;
};
export function deskVersion(version: string, origin?: GradeOrigin) {
  // An older editor must refuse a linked draft rather than dropping its rule.
  return origin ? 'grading.' + contourStamp([version, gradeOrigin.parse(origin)]) : version;
}
const sizeIntent = z
  .object({
    sizes: z
      .array(key)
      .min(1)
      .refine((values) => new Set(values).size === values.length),
    scale: z.boolean(),
    focus: key.optional(),
    local: z.array(z.object({ size: key, moves: z.array(sizeMoveSchema) })).optional(),
  })
  .strict();
export type SizeIntent = z.infer<typeof sizeIntent>;
const draftSchema = z.object({
  sizeIntent: sizeIntent.optional(),
  origin: gradeOrigin.optional(),
  version: key,
  active: key,
  internal: z.boolean().optional(),
  markId: key.optional(),
  watches: z.array(watchSchema).optional(),
  seam: key.optional(),
  past: z.array(command),
  future: z.array(command),
  result: key,
});
// Read-only thumbnails are optional. Never use them for replay or applying a change.
const thumbnail = z.object({
  savedAt: z.number().int().positive().max(8640000000000000),
  outlines: z.array(z.object({ id: key, points: z.array(point).min(3).max(256) })).max(256),
});
export function readDeskPreview(raw: string | null) {
  if (!raw) return;
  try {
    const parsed = thumbnail.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return;
  }
}
export function draftResult(plan: ContourPlan, legacy = false) {
  const data = [
    plan.geometry,
    plan.edits,
    ...(plan.easeEdits?.length ? [plan.easeEdits] : []),
    plan.candidate.authoredPatternMarks,
    // Match replay's field order even for a dart built directly by the tool.
    ...(plan.internal?.darts.length ? [shirtDartsSchema.parse(plan.internal.darts)] : []),
    ...(plan.rules?.length ? [plan.rules] : []),
  ];
  if (legacy) return contourStamp(data);
  // Reloading the workspace through the schema can reorder object keys.
  // Array order (vertices, control handles, edit commands) is significant.
  const ordered = JSON.stringify(data, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    );
  });
  return 'ordered.' + contourStamp(ordered);
}
export function restoreDesk(raw: string, source: ShirtFixture, root: ContourPlan, version: string) {
  const parsed = draftSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new Error('Invalid contour history.');
  const saved = parsed.data;
  if (saved.version !== deskVersion(version, saved.origin))
    throw new Error('The saved project or its checks changed.');
  const ids = new Set(source.pieces.map((p) => p.pieceId));
  if (!ids.has(saved.active) || [...saved.past, ...saved.future].some((s) => !ids.has(s.pieceId)))
    throw new Error('A draft piece is missing.');
  if (
    saved.origin &&
    (!ids.has(saved.origin.pieceId) || saved.origin.projectSize !== source.projection.sizeToken)
  )
    throw new Error('The working piece or size changed.');
  const next = stageDesk(beginDesk(source, root), saved.past);
  if (draftResult(next.plan, !saved.result.startsWith('ordered.')) !== saved.result)
    throw new Error('The replayed pattern differs from the saved draft.');
  stageDesk(next, saved.future.slice().reverse());
  return {
    state: { ...next, future: saved.future },
    active: saved.active,
    origin: saved.origin,
    internal: saved.internal,
    markId: saved.markId,
    seam: saved.seam,
    watches: saved.watches,
    sizeIntent: saved.sizeIntent,
  };
}

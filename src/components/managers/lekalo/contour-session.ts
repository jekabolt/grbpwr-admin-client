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

export type ContourOperation =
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
  | { kind: 'notch'; at: import('./fixture').ShirtPoint; id: string }
  | { kind: 'remove-notch'; id: string }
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
export type DeskCommand =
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
  return { ...next, rules: parent.rules };
}
function runGeometry(
  parent: ContourPlan,
  step: Exclude<DeskCommand, { rules: Rule[] } | FitCommand>,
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
  options?: import('./contour-review').DeskCommit,
) {
  if (state.source !== current)
    throw new Error('Pattern changed. Reopen this draft before applying.');
  if (state.past.length) {
    assertRules(state.plan.candidate, state.plan.rules, state.plan.poms);
    state.plan.apply({ ...options, rules: state.plan.rules });
  }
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
const newNotch = z.object({ kind: z.literal('notch'), at: point, id: z.string().uuid() });
const side = z.object({ pieceId: key, operation: z.union([reshape, newNotch]) });
const split = z.object({ kind: z.literal('split'), ...station, ratio: z.number().gt(0).lt(1) });
const allowance = z.object({
  kind: z.literal('allowance'),
  profile: allowanceProfileSchema.optional(),
});
const operation = z.discriminatedUnion('kind', [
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
  allowance,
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
const draftSchema = z.object({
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
export function draftResult(plan: ContourPlan) {
  return contourStamp([
    plan.geometry,
    plan.edits,
    plan.candidate.authoredPatternMarks,
    // Match replay's field order even for a dart built directly by the tool.
    ...(plan.internal?.darts.length ? [shirtDartsSchema.parse(plan.internal.darts)] : []),
    ...(plan.rules?.length ? [plan.rules] : []),
  ]);
}
export function restoreDesk(raw: string, source: ShirtFixture, root: ContourPlan, version: string) {
  const parsed = draftSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new Error('Invalid contour history.');
  const saved = parsed.data;
  if (saved.version !== version) throw new Error('The saved project or its checks changed.');
  const ids = new Set(source.pieces.map((p) => p.pieceId));
  if (!ids.has(saved.active) || [...saved.past, ...saved.future].some((s) => !ids.has(s.pieceId)))
    throw new Error('A draft piece is missing.');
  const next = stageDesk(beginDesk(source, root), saved.past);
  if (draftResult(next.plan) !== saved.result)
    throw new Error('The replayed pattern differs from the saved draft.');
  stageDesk(next, saved.future.slice().reverse());
  return {
    state: { ...next, future: saved.future },
    active: saved.active,
    internal: saved.internal,
    markId: saved.markId,
    seam: saved.seam,
    watches: saved.watches,
  };
}

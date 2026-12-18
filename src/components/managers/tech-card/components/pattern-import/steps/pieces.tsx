import { AnswerStatus, PanelSections } from '../operator-panel';
import { placeEditApplied } from './place-edit-applied';
import './pieces-panel.css';
import { absentActions, leaveOutConsequence } from 'lib/pattern-import/pieces/absent-size';
import { waitsForOperator } from 'lib/pattern-import/pieces/accept-outline';
import { isUnchecked } from 'lib/pattern-import/pieces/unchecked';
import { guardLabels, leakReason, REFUSED_SHORT } from './outline-reasons';
import { rowPlace } from './left-place';
import { SharedOutlineDetails } from './shared-outline-review';
import {
  PiecesLeft,
  PiecesPlaceWindow,
  targetPlace,
  keepOnPieces,
  leftGroups,
  lookFirst,
  piecesLeft,
  undoWords,
  type LeftAction,
  type LeftItem,
} from './pieces-left';
import { decidedWords } from './place-view';
import { nextAfter, undoClosed, useLeftClosed } from './left-closed';
import { WrittenStack, writtenRows } from './written-stack';
import { bridgeResult } from './bridge-result';
import { SizesApart, apartRows } from './sizes-apart';
import { ShapesAll } from './shapes-all';
import { FlatGap, FlatMarksLayer, flatMarks, flatName } from './pieces-flat';
// Pieces step: review the filled regions and their sizes, seeds and boundary lines.
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BoxMm,
  ChainId,
  FillOutcome,
  PieceCandidate,
  PieceEdit,
  PieceFamily,
  PtMm,
  SeedId,
  SetAside,
  StageIO,
  VariantMark,
} from 'lib/pattern-import/types';
import { PATIMPORT, SLIVER_MM } from 'lib/pattern-import/types';
import { Button, Chip, ChipRow, FoldCaret, GroupLabel, HeaderWarnings, Text } from 'ui';
import { sheetAnswerEdits, sheetQuestion } from 'lib/pattern-import/pieces/sheets';
import { cn } from 'lib/utility';
import { SHEET_INK, SheetViewport, f32Attr, inside, ptsAttr, vy } from '../sheet-viewport';
import { frameLines } from '../frame-lines';
import type { ImportSessionApi } from '../use-import-session';
import { exportedRanks, variantsOf } from '../use-import-session';
import {
  Panel,
  SplitStage,
  ask,
  fmtPct,
  useAnsweredAndGo,
  useAutoAnswer,
  useLikelySlot,
  useQuizSlot,
} from '../ui-bits';
import { plural, useWizardPrimary } from '../stages';
import { closedBySeed, joinsThatOpened } from './join-guard';
import {
  OutlineOfChoice,
  StretchChoice,
  stretchPreview,
  yourGaps,
  type StretchPanel,
} from './stretch-panel';
import {
  clickedStretch,
  strokeAt,
  strokeOutEdit,
  heldOpened,
  outlineOfMeasure,
  outlineSources,
} from 'lib/pattern-import/pieces/stretch';
import type { PieceTarget } from '../piece-focus';
import { modelFromCard } from '../autopilot/card-match';
import { provenCopy, weakAsides } from '../auto-advance';
import type { CardContext } from '../client';
import { DroppedLabels } from './not-in-file';
import { AbsentConfirm, PenChoice, ShapeChoice, type PenLook } from './left-panels';
import { answersDroppedByRescope } from '../answers';
import {
  measureShape,
  shapeFromEdit,
  shapeFromPrediction,
  type ShapeMeasure,
} from 'lib/pattern-import/pieces/shape-from';
import { cutOf } from 'lib/pattern-import/pieces/operator-cut';
import { linesNear, nearestLine } from './line-pick';
import {
  AsideSilhouette,
  ModelThumb,
  asideOutline,
  asideTouch,
  OutlineTile,
  RegionCrop,
  TouchCrop,
  faceOutline,
  ownChains,
} from './pieces-guide';
import type { AsideTouch, TouchPart } from './pieces-guide';

type Tool = 'pan' | 'seed' | 'bridge' | 'wall' | 'ignore' | 'shared' | 'lasso' | 'reseed' | 'pen';

const HINT: Record<Tool, string> = {
  pan: 'click a piece to select · wheel zoom · drag pan',
  seed: 'click inside a piece the sheet did not number',
  bridge:
    'click a free end of the open outline, then each next point — two clicks bridge a gap, more draw the missing stretch · Esc to stop',
  wall: 'click a line the fill should treat as an outline (a facing line, a seam)',
  ignore: 'click a line that is not an outline (frame, watermark, label box)',
  shared:
    'select a piece, then click a line printed once for several of its sizes · click it again to take it back',
  lasso: 'draw around several numbers to join them · around one of two touching pieces to split',
  reseed: 'click another spot inside the selected piece',
  pen: 'click a line of the size — every line drawn the same way is lit · click another to add its look',
};

/** The toolbar: tool, word, what it does. */
/** The pen's panel key when it is opened for the whole sheet, not from a «left» row. */
const SHEET_PEN = 'sheet';

const TOOLS = [
  ['pan', 'pan', 'pan and select'],
  [
    'bridge',
    'draw a stretch',
    'clicks from one free end to the other: a stretch the file does not draw',
  ],
  ['wall', 'follow this line', 'a drawn line the fill should treat as an outline'],
  ['ignore', 'ignore this line', 'a line that is not of the piece: no outline, no mark'],
  ['shared', 'line shared by sizes', 'a line printed once for several sizes of the selected piece'],
  // owner, 7 Dec: «fill from a spot» is the quiet link under the list of pieces; join and split
  // are the answers of the questions that need them (part of piece N / two pieces touch)
] as const satisfies readonly (readonly [Tool, string, string])[];

type Bridge = Extract<PieceEdit, { kind: 'bridge' }>;
type SharedLine = Extract<PieceEdit, { kind: 'shared-line' }>;

/** Where the worker will land a click of a drawn stretch (display only; the same rule as
 * pieces/operator snapBridge: a line END within 4 mm, else a line within 2 mm, else the click). */
function landOn(previews: readonly Float32Array[], p: PtMm, skip: ReadonlySet<number>): PtMm {
  let best: PtMm | null = null;
  let bd = 4;
  previews.forEach((a, id) => {
    if (skip.has(id) || a.length < 4) return;
    const closed = a[0] === a[a.length - 2] && a[1] === a[a.length - 1];
    if (closed) return;
    for (const k of [0, a.length - 2]) {
      const d = Math.hypot(a[k] - p.x, a[k + 1] - p.y);
      if (d <= bd) {
        bd = d;
        best = { x: a[k], y: a[k + 1] };
      }
    }
  });
  if (best) return best;
  const n = nearestLine(previews, p, 2, skip);
  return n ? n.at : p;
}

const SHARED_NOT_STRAIGHT =
  'this line is not straight — only a straight line can be declared shared';

const OUTCOME: Record<FillOutcome, { word: string; tone: 'ok' | 'warn' | 'attention' | 'mut' }> = {
  closed: { word: 'closed', tone: 'ok' },
  leak: { word: 'leak', tone: 'warn' },
  merged: { word: 'two pieces touch', tone: 'attention' },
  tiny: { word: 'tiny', tone: 'mut' },
  refused: { word: 'sizes unclear', tone: 'attention' },
};

/** Where a seed came from, as the regions list says it (A2: 'face' = a closed outline). */
/** A2: why a closed outline was set aside (D3: shown, one click from a piece). */
const ASIDE_WORD: Record<SetAside['reason'], string> = {
  sheet: 'a border round the whole sheet',
  'tile-frame': 'a page frame',
  'test-square': 'the test square',
  legend: 'a legend box (line samples with sizes)',
  table: 'a table',
  logo: 'a logo or a hatching',
  background: 'drawn in background lines',
  unlabelled: 'no piece number inside',
  'other-size': "another size's drawing of a piece",
  'size-copy': 'another size of a piece already found',
  'seam-line': 'a seam line of a piece already found',
  joined: 'drawn against a piece already found',
  'inner-line': 'cut off a piece by an inner line',
  'other-pen': 'a mark inside a piece (a label box, a mark)',
  'code-text': 'part of a printed code',
  'by-measure': 'a piece cut by measurements, not drawn on the sheet',
};

/** H1: why the sizes of a piece were held back (the candidate's `gradeRefusal`). */
const REFUSED: Record<NonNullable<PieceCandidate['gradeRefusal']>, string> = {
  'sizes-not-distinguished':
    'the sizes are drawn alike here and nothing on the sheet proves which line is which size, so this size gets no outline. try another spot inside the piece (a different spot can prove the sizes), or mark it not a piece.',
  'size-count':
    'how many sizes this sheet draws is not settled. answer it on the sizes step ("sizes drawn on this sheet").',
  'grade-ambiguous':
    'two size layouts fit these lines equally well, so no outline is given. try another spot inside the piece, or mark it not a piece.',
};

/**
 * The reader's own detail on a refusal, minus the sentence REFUSED already says (FLY-final copy 6:
 * the panel printed it twice). Its generic sentences end in the specific reason in brackets.
 */
const GENERIC_DETAIL = [
  'several sizes are drawn alike here and nothing proves which line is which size',
  'more than one size layout fits these lines',
  'how many sizes this sheet draws is not known',
];
function refusalExtra(detail: string | undefined): string | null {
  if (!detail) return null;
  if (!GENERIC_DETAIL.some((g) => detail.startsWith(g))) return detail;
  return /\(([^()]*)\)\s*$/.exec(detail)?.[1] ?? null;
}

const STYLE: Record<FillOutcome, { fill: string; stroke: string; dash: boolean }> = {
  closed: { fill: SHEET_INK.fill, stroke: SHEET_INK.ink, dash: false },
  leak: { fill: 'var(--color-bgColor)', stroke: SHEET_INK.red, dash: true },
  merged: { fill: 'var(--color-bgColor)', stroke: SHEET_INK.blue, dash: true },
  tiny: {
    fill: 'color-mix(in srgb, var(--color-bgColor) 60%, var(--color-pageBg))',
    stroke: SHEET_INK.mut,
    dash: true,
  },
  refused: { fill: 'var(--color-bgColor)', stroke: SHEET_INK.blue, dash: true },
};

const centre = (pts: PtMm[]) => {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return { x: x / pts.length, y: y / pts.length };
};

/**
 * One thing the operator answers on this step, in the order the footer asks them (model, the
 * regions, the cross-sheet question). The guide shows ONE at a time; the checklist shows them all.
 */
type Problem =
  | { key: 'model'; kind: 'model' }
  | {
      key: string;
      kind: 'region';
      seed: number;
      rank: number;
      outcome: FillOutcome;
      /** 'two pieces touch': the whole region (every number in it), asked once. */
      group?: TouchGroup;
    }
  /** Several regions where pieces touch, all with the same likely answer: one question for all. */
  | { key: 'touch'; kind: 'touch'; groups: TouchGroup[] }
  | { key: 'sheet'; kind: 'sheet' }
  /** Optional, after the required ones: were the outlines left out on a guess left out right? */
  | { key: 'aside'; kind: 'aside' };

/**
 * One region where pieces touch, asked ONCE for every number in it (owner 17.10: «quiz too long»
 * — it was one question per number, so a pair was asked twice). The answer is a seed edit, so it
 * covers every size of those numbers at once.
 */
type TouchGroup = {
  key: string;
  /** The numbers (seeds) in the region, the asked one first. */
  seeds: number[];
  /** The size the region is shown in. */
  rank: number;
  outer: PtMm[];
  areaMm2: number;
  /** The engine's own proof: exactly two numbers, each the other's only partner. */
  proven: boolean;
  /** The likely answer: one piece, or this part (a label, a mark: tiny) is not a piece. */
  likely: { kind: 'join' } | { kind: 'drop'; seed: number };
  /** Proven, likely one piece, and not two printed piece numbers: joined without asking. */
  auto: boolean;
};

/**
 * How one garment differs on the sheet: the engine's `pieces.out.variantMarks` (VARIANT-MARKS.md).
 * A mark the client can show is sure and says something: a cutting line (`cut` — the garment cuts
 * the piece there; `edge` — it keeps the piece's drawn edge where another garment cuts) or a piece
 * of that garment alone (`piece`). Uncertain marks change nothing, so they draw nothing.
 */
const markShows = (m: VariantMark) =>
  !m.uncertain && (m.cutLines.length > 0 || m.pieces.length > 0);
/** Squared distance from `p` to the closed outline `poly` (its edges). */
const distToOutline2 = (p: PtMm, poly: readonly PtMm[]) => {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const ex = a.x + t * dx - p.x;
    const ey = a.y + t * dy - p.y;
    best = Math.min(best, ex * ex + ey * ey);
  }
  return best;
};
const polyLen = (l: readonly PtMm[]) => {
  let n = 0;
  for (let i = 1; i < l.length; i++) n += Math.hypot(l[i].x - l[i - 1].x, l[i].y - l[i - 1].y);
  return n;
};
/** How far (mm) a cutting line's end may lie from an outline and still be ON it. */
/** Stage 2 item 4: half the side of the view on a worst place another step named (mm). */
const FOCUS_PLACE_MM = 40;
const ON_OUTLINE_MM = 1.5;
/**
 * A cutting line that may be drawn in the size `poly` is drawn in: both its ends lie on that
 * outline (an `edge` line runs along it, a `cut` line ends on its sides / is its new cut edge).
 * The engine gives one line per size and no size label; a bigger or other size's line ends a
 * whole grade step (≈ 12 mm on kombinezon) off and is left out — no nearest fallback: a wrong
 * size's line is worse than none. Smaller sizes' lines sharing the fold end still pass; the caller
 * keeps the longest.
 */
/** VARIANTS-2: a cut line this far off its outline was drawn so in the PDF (`offMm`). */
const CUT_OFF_MM = 1.5;
const lineOn = (l: readonly PtMm[], poly: readonly PtMm[]) =>
  l.length > 1 &&
  poly.length > 2 &&
  distToOutline2(l[0], poly) <= ON_OUTLINE_MM ** 2 &&
  distToOutline2(l[l.length - 1], poly) <= ON_OUTLINE_MM ** 2;
/**
 * One garment's picture, every piece in ONE size: its pieces (a piece another garment owns is
 * already left out by the caller), each in this garment's own outline where the engine cut one
 * (`outlines` — given in one representative size, so the picture uses that size's rank for every
 * piece), else as drawn in that rank; the pieces its marks touch tinted; its cutting lines — only
 * per piece the one line drawn in the size shown (`lineOn`, the longest), none when no line is.
 * `at.own: false` (the sheet under the pointer): the size on screen, the drawn outlines as given.
 */
function garmentPicture(
  v: string,
  fams: readonly PieceFamily[],
  marks: readonly VariantMark[],
  at: { rank: number; rankOfSize: (size: string) => number | null; own: boolean },
) {
  const mine = marks.filter((m) => m.label === v && markShows(m));
  const given = at.own
    ? mine
        .flatMap((m) => m.outlines ?? [])
        .map((o) => at.rankOfSize(o.size))
        .find((r): r is number => r != null)
    : undefined;
  const rank = given ?? at.rank;
  const own = new Map<number, PtMm[]>();
  if (at.own)
    for (const m of mine)
      for (const o of m.outlines ?? [])
        if (o.poly.length > 2 && at.rankOfSize(o.size) === rank) own.set(o.seed, o.poly);
  const touched = new Set(mine.flatMap((m) => m.pieces));
  const drawn = (f: PieceFamily) => f.candidates.find((c) => c.rank === rank)?.outer ?? [];
  const shapes = fams.map((f) => own.get(f.seed) ?? drawn(f));
  const cutLines: PtMm[][] = [];
  const cutOff: boolean[] = [];
  for (const m of mine) {
    if (m.kind === 'piece') continue;
    // VARIANTS-2: a line carries its size (legend row / PDF layer / pen — never the nearest
    // outline): the size shown takes exactly its own lines. `offMm > 1.5`: the PDF itself drew
    // that line off its outline — drawn, but dashed and said so.
    const sized = m.cutLines.filter((l) => l.size != null && at.rankOfSize(l.size) === rank);
    for (const l of sized) {
      cutLines.push(l.poly);
      cutOff.push((l.offMm ?? 0) > CUT_OFF_MM);
    }
    // an unsized line (no evidence of its size): only by its ends on this size's outline, the
    // longest per piece — no nearest fallback, a wrong size's line is worse than none
    const bare = m.cutLines.filter((l) => l.size == null);
    if (!bare.length) continue;
    for (const sd of m.pieces) {
      const i = fams.findIndex((f) => f.seed === sd);
      if (i < 0) continue;
      const on = bare.filter((l) => lineOn(l.poly, shapes[i]));
      if (on.length) {
        cutLines.push(on.reduce((x, y) => (polyLen(y.poly) > polyLen(x.poly) ? y : x)).poly);
        cutOff.push(false);
      }
    }
  }
  return {
    rank,
    outlines: shapes,
    tinted: fams.map((f) => touched.has(f.seed)),
    cutLines,
    cutOff,
  };
}

/** What the canvas shows lit (blue) because a tile or a garment picture is under the pointer. */
type Hot =
  | { kind: 'piece'; seed: number }
  | { kind: 'aside'; id: number }
  | { kind: 'garment'; v: string }
  | null;

/**
 * A two-parts split in progress, as one transaction: stage 1 = the first loop sent, 2 = waiting
 * for the loop round the other part, 3 = the second loop sent. `baseline` = the edits before the
 * first loop, `cuts` = the exact split edits sent since (the edits must be baseline + cuts, by
 * identity — any other edit in between ends the transaction, keeping what is there); `sent` = the
 * pieces output the last loop was drawn on (the check waits for a newer one). Kept in the quiz
 * slot: the step unmounts while the pieces run again.
 */
type SplitCheck = {
  stage: 1 | 2 | 3;
  rank: number;
  orig: number;
  a1: number;
  first: number;
  other: number;
  baseline: readonly PieceEdit[];
  cuts: PieceEdit[];
  sent: unknown;
};

/** A set-aside reason in two or three words, the caption of its tiles. */
const ASIDE_SHORT: Partial<Record<SetAside['reason'] | 'size-copy?', string>> = {
  unlabelled: 'no number',
  'size-copy?': 'between sizes',
  joined: 'touches a piece',
  'inner-line': 'cut by a line',
  'other-pen': 'mark inside',
};
/**
 * A thin band between two drawn lines (a size copy the engine calls a sliver, or an outline that
 * fills under a tenth of its own box): never a piece, so never asked — it stays left out.
 */
const askable = (a: SetAside) => {
  if (a.copy?.how === 'sliver') return false;
  const boxArea = (a.box.maxX - a.box.minX) * (a.box.maxY - a.box.minY);
  return !(a.areaMm2 > 0 && boxArea > 0 && a.areaMm2 / boxArea < 0.1);
};
/** An answer of the set-aside quiz, kept until the quiz is sent. */
type AsideAnswer = 'yes' | 'no' | { join: number };

/** A checklist row as it was last seen open: a fixed one keeps its words, greyed, with a ✓. */
type SeenRow = { order: number; label: string; seed?: number };

function guardSummary(c: PieceCandidate) {
  // A manual decision, never the automatic "ready": the operator took the held outline as shown
  if (c.operatorAccepted)
    return `operator confirmed · ${plural(c.operatorAccepted.guard.issues.length, 'warning')} accepted`;
  if (c.operatorCorner) return 'operator confirmed';
  if (c.guard?.status !== 'held') return '';
  const counts = new Map<string, number>();
  for (const issue of c.guard.issues) {
    const label = guardLabels[issue.kind];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const share = c.guard.ownShare;
  return [
    `check outline · ${plural(c.guard.issues.length, 'place')}`,
    [...counts].map(([label, n]) => (n === 1 ? label : `${label} ×${n}`)).join(', '),
    share == null ? '' : `${fmtPct(share)} on size ink`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function PiecesStep({
  automaticDraft = false,
  api,
  card,
  initialTarget = null,
}: {
  automaticDraft?: boolean;
  api: ImportSessionApi;
  /** A10: the card, whose name / style number may name the model (a one-click suggestion). */
  card?: CardContext;
  /** Sent from check / details ("fix in pieces"): select it, zoom to it, say why. */
  initialTarget?: PieceTarget | null;
}) {
  const { session, inputs } = api;
  const { remember } = useContext(DroppedLabels);
  // the checklist's memory for this import (owned by the wizard: the step unmounts while the
  // pieces run again after an answer, and a fixed question must come back as fixed, not vanish)
  const seen = useQuizSlot('pieces', () => ({
    variant: session.variant ?? null,
    rows: new Map<string, SeenRow>(),
    /** «yes — all right» on the set-aside check. */
    asideOk: false,
    savedPlace: null as { edit: PieceEdit; message: string } | null,
    restoreNotice: '',
    restoreBefore: null as typeof inputs | null,
    restoredId: null as number | null,
    /** Outlines brought back from the set-aside check: aside id → the piece it became. */
    promoted: new Map<number, { aside: SetAside; seed: number }>(),
    /** Every set-aside outline the quiz has shown (aside id → it): a repeated batch is adopted. */
    asideById: new Map<number, SetAside>(),
    split: null as SplitCheck | null,
    /** The set-aside quiz, one outline at a time: the aside ids answered, in order. */
    asideDone: [] as number[],
    /** The garment picked without asking (styles the client cannot tell apart); once per import. */
    autoVariant: null as string | null,
    /** The run (sessionId) the automatic pick was sent for: one send per run, StrictMode-proof. */
    autoTried: null as number | null,
    /** «change» on the picked-for-you garment: ask from now on, never pick again. */
    autoReopened: false,
    /**
     * Each number's own outline per size, the last time it closed alone: when it then touches
     * another piece, the picture draws the two parts apart (the engine gives one outline only).
     */
    own: new Map<number, Map<number, { outer: PtMm[]; areaMm2: number }>>(),
    /** Touch regions joined without asking: never again (undone = asked). */
    autoDone: new Set<string>(),
    /** Regions clicked off the one-question-for-all: asked one by one. */
    touchOff: new Set<string>(),
    /** The last answer that covered several edits: its words, how many, and the edits after it. */
    applied: null as {
      text: string;
      n: number;
      at: number;
      /** «part of piece N»: the set-aside outlines it brought back (undo leaves them out again). */
      drop?: number[];
      /** The set-aside quiz: the edit list before it was sent (undo goes back to it). */
      restore?: readonly PieceEdit[];
      /** The set-aside quiz: every outline the batch answered (undo asks them again). */
      batch?: number[];
      /** The set-aside quiz: the seeds it brought back for the first time (undo leaves them out). */
      fresh?: number[];
      /** «part of piece N»: the pieces joined to (the quiet line says in which sizes). */
      hosts?: number[];
    } | null,
    /** What the data says about each set-aside outline, per pieces run (and size on screen). */
    asideCache: { out: null as unknown, m: new Map<string, unknown>() },
    /** The quiz's answers not sent yet (aside id → answer), sent once at its end. */
    answers: new Map<number, AsideAnswer>(),
    /** How many answers are being applied right now (0 = none). */
    committing: 0,
    /** The last send of the quiz failed: its answers are kept, «try again» sends them again. */
    applyFailed: false,
    /** A send that failed half way: the edit list before it, and the outlines it brought back. */
    pendingBefore: null as readonly PieceEdit[] | null,
    pendingFresh: [] as number[],
    /** The quiz's answers, one step per card (back takes the last step off). */
    asideSteps: [] as number[][],
    /** Group cards: the pictures flipped away from the likely answer. */
    flip: new Set<number>(),
    /** The session error as the last render saw it (a run that failed). */
    errNow: null as unknown,
    /** The piece edits as the last render saw them (the step remounts during a run). */
    editsNow: [] as readonly PieceEdit[],
    /** The set-aside outlines answered by the program itself (skip / autopilot), not by hand. */
    auto: new Set<number>(),
    /** The pieces as the last render saw them (closed sizes before and after a join). */
    famsNow: undefined as readonly PieceFamily[] | undefined,
    /** Outlines whose program-chosen join was taken back: «decide for me» no longer joins them. */
    noAutoJoin: new Set<number>(),
    /** Joins the program took back, said on the quiet line. */
    notJoined: '' as string,
    /** «show» on a quiet line of outlines answered without asking. */
    showAuto: null as 'auto' | 'inner' | null,
  }));
  seen.editsNow = inputs.edits;
  seen.errNow = session.error ?? null;
  seen.famsNow = session.pieces?.families;
  const splitRef = {
    get current() {
      return seen.split;
    },
    set current(v: SplitCheck | null) {
      seen.split = v;
    },
  };
  const [target] = useState(initialTarget);
  const [growthEdits] = useState(inputs.edits);
  const growth = target?.growth;
  const [targetWindow, setTargetWindow] = useState(!!target?.at);
  const out = session.pieces;
  const runSizes = session.sizes?.run.sizes ?? [];
  const [rank, setRank] = useState(
    () => target?.rank ?? Math.min(2, Math.max(0, runSizes.length - 1)),
  );
  const [tool, setTool] = useState<Tool>('pan');
  /** «not in this file» pressed once on this pair (`seed/rank`): the next press goes to sizes. */
  const [fileAsk, setFileAsk] = useState<string | null>(null);
  const [pickedPiece, setPickedPiece] = useState<number | null>(null);
  const [sel, setSel] = useState<number | null>(() => target?.seed ?? null);
  // 5a: the «left» list's open card, and the place window opened from it
  // (undefined: not touched yet — the step opens on the first row, b9 7 Dec A1)
  const [leftOpen, setLeftOpen] = useState<string | null | undefined>(target ? null : undefined);
  // b9, 7 Dec (A): which of the open row's places the view is on («1 of N»)
  const [placeIdx, setPlaceIdx] = useState(0);
  // stage 3: the panel a «left» card shows while the operator weighs one action (left-panels.tsx)
  // item (d): the list of every size that can take a neighbour size's shape, in place of «left»
  const [drawer, setDrawer] = useState<'decisions' | 'pieces' | 'excluded' | null>(null);
  const [shapesAll, setShapesAll] = useState(false);
  const [leftPanel, setLeftPanel] = useState<
    | { kind: 'shape'; key: string; pred: PtMm[]; m: ShapeMeasure }
    | { kind: 'absent'; key: string }
    // seed null: the pen opened for the whole sheet (the «not checked against the print» row)
    | { kind: 'pen'; key: string; seed: number | null; rank: number }
    // the stretch tool (C): a size built from its found strokes, and «the outline of size M»
    | StretchPanel
    | { kind: 'outline-of'; key: string; from: number }
    | null
  >(null);
  // stage 3 (#a1–#a3): the looks clicked for «show me the line of size N», each in both scopes
  type PenOut = NonNullable<StageIO['pen-preview']['out']>;
  const [penLooks, setPenLooks] = useState<{ all: PenOut; piece: PenOut | null }[]>([]);
  const [looking, setLooking] = useState<string | null>(null);
  // the rows whose place window was opened from the list (a second click folds those only)
  useEffect(() => {
    if (automaticDraft || leftOpen !== undefined) return;
    const first = piecesLeft(session)[0];
    if (!first) return;
    setLeftOpen(first.key);
    setSel(first.family.seed);
    setRank(first.candidate.rank);
    setPlaceIdx(0);
    setZoomTo({
      seed: first.family.seed,
      rank: first.candidate.rank,
      at: rowPlace(first.candidate).places[0],
    });
  }, [automaticDraft, leftOpen, session]);
  // place-panel mockup (state after a save): the open row that the operator's action closed
  const leftNow = useMemo(
    () => piecesLeft(session),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.pieces, session.sizes],
  );
  const leftClosed = useLeftClosed(api, leftNow, leftOpen);
  /** The box the sheet zooms to: a piece the operator was sent to, or picked in the note. */
  const [zoomTo, setZoomTo] = useState<{
    seed: number;
    rank: number | null;
    at?: PtMm;
  } | null>(target);
  const jump = (it: { seed: number; rank: number | null; at?: PtMm }) => {
    setSel(it.seed);
    if (it.rank != null) setRank(it.rank);
    setZoomTo({ seed: it.seed, rank: it.rank, at: it.at });
  };
  type CornerEdit = Extract<PieceEdit, { kind: 'corner' }>;
  const [hint, setHint] = useState<string | { edit: CornerEdit; size: string } | null>(null);
  // b9 / owner, Leah 7 Dec: the place window closes on «save» and the list came back with no word
  // that anything was saved; reopened, the next place's blue line read «not saved» beside «undo».
  // A corner edit (a mended line or section) that lands says so here, under the list, by its size.
  const editsSeen = useRef(api.inputs.edits);
  // the corner edit just sent, said only once the worker has made the pieces with it: «Saved ✓»
  // when it lay, its reason when it did not (b9, Leah 00 7 Dec: «Saved» over an edit refused)
  const [sent, setSent] = useState<{
    at: number;
    edit: CornerEdit;
  } | null>(null);
  useEffect(() => {
    const was = editsSeen.current;
    const now = api.inputs.edits;
    editsSeen.current = now;
    if (now === was || now.length <= was.length) return;
    const e = now[now.length - 1];
    if (e.kind !== 'corner' || was.includes(e)) return;
    setSent({ at: now.length - 1, edit: e });
    setHint('Saving…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api.inputs.edits]);
  useEffect(() => {
    if (!sent || session.busy) return;
    if (api.inputs.edits[sent.at] !== sent.edit) {
      setSent(null);
      setHint(null);
      return;
    }
    const c = session.pieces?.families
      .find((f) => f.seed === sent.edit.seed)
      ?.candidates.find((x) => x.rank === sent.edit.rank);
    const size =
      session.sizes?.run.sizes.find((z) => z.rank === sent.edit.rank)?.label ??
      `#${sent.edit.rank}`;
    const piece = markOf.get(sent.edit.seed) ?? sent.edit.seed;
    const no = c?.placeRefused?.find((r) => r.edit === sent.at);
    setHint(
      no
        ? `Not saved — piece ${piece}, size ${size}: ${no.error} Remove the edit in its window.`
        : c
          ? { edit: sent.edit, size }
          : null,
    );
    setSent(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent, session.busy, session.pieces]);
  // 6f, 7 Dec: a drawn stretch is answered once the fill has run again — never silence
  const [bridgeSent, setBridgeSent] = useState<{
    seed: SeedId;
    rank: number;
    from: PtMm;
    to: PtMm;
  } | null>(null);
  const [bridgeRing, setBridgeRing] = useState<PtMm | null>(null);
  useEffect(() => {
    if (!bridgeSent || session.busy || !session.chains) return;
    const c = session.pieces?.families
      .find((f) => f.seed === bridgeSent.seed)
      ?.candidates.find((x) => x.rank === bridgeSent.rank);
    const skip = new Set<number>();
    for (const e of api.inputs.edits)
      if (e.kind === 'ignore-line') skip.add(e.chain);
      else if (e.kind === 'set-wall') skip.delete(e.chain);
    const got = bridgeResult(c, bridgeSent, session.chains.chainPreview, skip);
    if (got) setHint(got.text);
    setBridgeRing(got?.ring ?? null);
    setBridgeSent(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridgeSent, session.busy, session.pieces]);
  // the lasso armed by «one piece»: it joins the parts drawn around, it does not split
  const [lassoJoin, setLassoJoin] = useState(false);
  // the lasso armed by «two parts»: a loop round ONE part; round both is asked again, never joined
  const [lassoSplit, setLassoSplit] = useState(false);

  /** Every tool on the toolbar, not only the ones the selected region's problem needs. */
  /** The closed regions' list, opened by hand (a closed region picked on the sheet opens it too). */

  /** A2: the set-aside group opened in the list, and the outline the sheet zooms to. */
  const [asideOpen, setAsideOpen] = useState<string | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);
  const [pickedAside, setAsideAt] = useState<SetAside | null>(null);
  const [zoomToAside, setZoomToAside] = useState(false);
  const asideAt = pickedAside && out?.setAside?.find((a) => a.id === pickedAside.id);
  /** Apply wall selections to this size or the entire size range. */
  const [allSizes, setAllSizes] = useState(false);
  /** Stage 4: the last point of the stretch being drawn (the next click draws on from it). */
  const [bridgeAt, setBridgeAt] = useState<PtMm | null>(null);
  /** mm per screen pixel of the last render: a click picks a line within a few pixels. */
  const unitRef = useRef(1);
  const variants = variantsOf(out?.seeds ?? [], api.baseSeeds, out?.variants);
  const named =
    card && variants.length > 1 && !session.variant
      ? modelFromCard(
          variants,
          card,
          session.files.map((f) => f.name),
        )
      : null;
  const families = useMemo(() => out?.families ?? [], [out]);
  // ── garments PROVABLY the same are not asked (owner 16.10: «why do we need it if identical»):
  // the engine reported what tells the models apart (`variantMarks` present) and found nothing —
  // no cutting line (knife), no piece of one model's own, no unsure label — and every garment gets
  // the same pieces. Without that report the client cannot know: the engine cuts a model along its
  // own cutting lines (pieces/variants.ts `variantKnives`) even when no seed carries the model,
  // so styles sharing every seed may still differ (kombinezon: A and B cut the waist and the
  // bodice at different heights) → asked, each garment's picture drawn from its marks
  // (`garmentPicture`: its own outlines, its cutting lines in blue). The automatic pick goes through the shell's `autoAnswer` (a
  // running autopilot is resumed, not disarmed), once per run; said in the panel and the header
  // (D5: never silent), «change» asks the question ──
  const marks: VariantMark[] = out?.variantMarks ?? [];
  // `[]` (present, empty) = the engine proved the models identical. Absent = the sheet prints no
  // cutting line of a model and no model's label in a piece (pieces/variants `variantMarksOut`
  // returns undefined only then) — no knife can cut one model apart, so with the same pieces in
  // every garment nothing tells them apart either (owner, 7 Dec: noise) → not asked
  const marksSayNone = !out?.variantMarks?.length;
  const pieceSetOf = (v: string) =>
    families
      .filter((f) => {
        const sv = out?.seeds.find((x) => x.id === f.seed)?.variant;
        return sv == null || sv === v;
      })
      .map((f) => f.seed)
      .sort((a, b) => a - b)
      .join(',');
  const sets = variants.map(pieceSetOf);
  const looksSame = variants.length > 1 && marksSayNone && sets.every((k) => k === sets[0]);
  const autoPick = named?.pick ?? variants[0] ?? null;
  const autoGo =
    looksSame &&
    !session.variant &&
    seen.autoTried !== session.sessionId &&
    !seen.autoReopened &&
    !!autoPick &&
    families.length > 0;
  const autoAnswer = useAutoAnswer(api);
  // LIKELY ANSWERS (ui-bits): what «skip — decide for me» takes on this step
  const likelyModel = useLikelySlot('pieces-model');
  const likelyTouch = useLikelySlot('pieces-touch');
  const likelyAside = useLikelySlot('pieces-aside');
  useEffect(() => {
    if (!autoGo || session.busy || !autoPick) return;
    // the one-shot guard is read and set HERE, right before the send: a StrictMode replay of this
    // effect (same render, same `autoGo`) finds it taken and sends nothing
    const sid = session.sessionId;
    if (sid == null || seen.autoTried === sid) return;
    seen.autoTried = sid;
    seen.autoVariant = autoPick;
    void autoAnswer({ type: 'variant', variant: autoPick });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoGo, session.busy]);
  /** A garment is still to pick: the regions and outlines asked belong to no garment yet. */
  const modelOpen = variants.length > 1 && !session.variant;
  // skip: the garment the card names (strong or suggested); none named = no safe guess, a stop
  likelyModel.current =
    variants.length > 1 && !session.variant && !autoGo && named?.pick && !session.busy
      ? {
          key: 'pieces-model',
          what: 'garment',
          answer: `${named.pick} (${named.strong ? 'the card names it' : 'suggested by the card'})`,
          sig: named.pick,
          likely: () => autoAnswer({ type: 'variant', variant: named.pick }),
        }
      : null;
  /** The garment on screen was picked for the operator (not asked). */
  const autoShown = !!session.variant && session.variant === seen.autoVariant && !seen.autoReopened;
  const reopenVariant = () => {
    seen.autoReopened = true;
    void api.dispatch({ type: 'variant', variant: null });
  };
  const [hot, setHot] = useState<Hot>(null);
  const [, bump] = useState(0);
  /** The answer just clicked, shown as working while the run is busy (no silent click). */
  const [doing, setDoing] = useState<string | null>(null);
  useEffect(() => {
    if (!session.busy) setDoing(null);
  }, [session.busy]);
  useEffect(() => {
    if (tool === 'pan') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc here cancels the drawing only: never the wizard's own Esc (discard this import?)
      e.preventDefault();
      e.stopPropagation();
      if (splitRef.current?.stage === 2) splitRef.current = null;
      setTool('pan');
      setLassoJoin(false);
      setLassoSplit(false);
    };
    // capture on window: before the dialog's own Esc listener on the document
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tool]);
  // owner, 7 Dec: Cmd+Z / Ctrl+Z on the step. Inside a line being drawn it takes back the last point;
  // outside, the step's last edit, whatever tool made it (the same undo as «undo: …»). Shift redoes
  // an edit Cmd+Z took back while nothing else was edited since. The body is set further down,
  // after the early returns (null there: the keys do nothing on those screens); never in a field.
  const keyUndo = useRef<((redo: boolean) => void) | null>(null);
  keyUndo.current = null;
  const redoRef = useRef<{ base: readonly PieceEdit[]; stack: PieceEdit[] } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'z' || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!keyUndo.current) return;
      e.preventDefault();
      keyUndo.current(e.shiftKey);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // the outlines left out on a guess that are big enough to be a piece: the optional check
  const weakList = out ? weakAsides(out.setAside, families, out.seeds).filter(askable) : [];
  const go = useAnsweredAndGo();
  const markOf = useMemo(() => new Map(families.map((f, i) => [f.seed, i + 1])), [families]);

  // ── what needs a fix: only the sizes that are exported must close (the footer's own rule) ──
  const mapped = exportedRanks(session.sizes?.map);
  const isExp = (r: number) => !mapped || mapped.has(r);
  const needsFix = (f: PieceFamily) =>
    f.candidates.some((c) => isExp(c.rank) && waitsForOperator(c, f));
  const cand = (f: PieceFamily) => f.candidates.find((c) => c.rank === rank) ?? f.candidates[0];
  /** The size that shows the region's problem: the one on screen, else the first open one. */
  const problemOf = (f: PieceFamily): PieceCandidate => {
    const c = cand(f);
    return waitsForOperator(c, f) && isExp(c.rank)
      ? c
      : f.candidates.find((x) => isExp(x.rank) && waitsForOperator(x, f)) ?? c;
  };
  // D6: a piece (or a whole tile sheet) drawn twice, or one cut between two sheets — asked here
  const sheetQ = out ? sheetQuestion(out.sheets, api.inputs.sheetAnswers) : null;

  // A reseed moves the seed: draw its marker where the operator clicked, not where the text put
  // it (FLY-final M2: the marker stayed at the old point). Undo drops the edit and moves it back.
  const movedTo = new Map<number, PtMm>();
  for (const e of inputs.edits) if (e.kind === 'reseed') movedTo.set(e.seed, e.at);
  const seedAt = (id: number) => out?.seeds.find((s) => s.id === id);
  const pointOf = (id: number) => movedTo.get(id) ?? seedAt(id)?.at;
  /** A part's word: its number on the sheet, else plainly that it has none. */
  const nameOf = (seed: number) => String(markOf.get(seed) ?? 'unnamed part');
  const flatCtx = { semantics: api.flatSemantics, names: session.names, seeds: out?.seeds ?? [] };
  const sizeLabel = (r: number) => runSizes.find((z) => z.rank === r)?.label || `#${r + 1}`;
  // every number's own outline per size while it closes alone (the touch picture's two parts)
  for (const f of families)
    for (const c of f.candidates)
      if (c.outcome === 'closed' && c.outer.length > 2) {
        const m = seen.own.get(f.seed) ?? new Map<number, { outer: PtMm[]; areaMm2: number }>();
        m.set(c.rank, { outer: c.outer, areaMm2: c.areaMm2 });
        seen.own.set(f.seed, m);
      }

  /**
   * Two numbers in one outline: the region's own other number is the one whose fill, at the same
   * size, is ALSO 'two pieces touch' and gives the same region (same area within 3 %, its number
   * inside this outline). A separately closed nested piece (a pocket, a facing) sits inside too but
   * closes on its own — 'closed', another area — so it is never taken for a part of this one.
   */
  const rawPartners = (f: PieceFamily, c: PieceCandidate): PieceFamily[] =>
    c.outcome !== 'merged' || c.outer.length < 3
      ? []
      : families.filter((g) => {
          if (g.seed === f.seed) return false;
          const gc = g.candidates.find((x) => x.rank === c.rank);
          if (!gc || gc.outcome !== 'merged') return false;
          if (Math.abs(gc.areaMm2 - c.areaMm2) > 0.03 * c.areaMm2) return false;
          const at = pointOf(g.seed);
          return !!at && inside(at, c.outer);
        });
  /** Proven only when reciprocal and unique: each of the two lists exactly the other. */
  const partnersOf = (f: PieceFamily, c: PieceCandidate): PieceFamily[] => {
    const raw = rawPartners(f, c);
    if (raw.length !== 1) return [];
    const gc = raw[0].candidates.find((x) => x.rank === c.rank);
    const back = gc ? rawPartners(raw[0], gc) : [];
    return back.length === 1 && back[0].seed === f.seed ? raw : [];
  };
  const broughtBack = new Set([...seen.promoted.values()].map((x) => x.seed));
  /**
   * Every number of a region where pieces touch: the pair rule's, the part already cut mid-split
   * (its outline no longer overlaps), and a brought-back outline whose number sits in it (after a
   * cut it no longer reads as the same region, so the pair rule alone would miss it).
   */
  const partsOf = (f: PieceFamily, c: PieceCandidate): PieceFamily[] => {
    if (c.outcome !== 'merged') return [f];
    const cut =
      seen.split?.stage === 2 && seen.split.other === f.seed
        ? families.find((g) => g.seed === seen.split!.first)
        : undefined;
    const back =
      c.outer.length > 2
        ? families.filter((g) => {
            if (g.seed === f.seed || !broughtBack.has(g.seed)) return false;
            const at = pointOf(g.seed);
            return !!at && inside(at, c.outer);
          })
        : [];
    return [...new Set([f, ...rawPartners(f, c), ...(cut ? [cut] : []), ...back])];
  };
  /** A part's own area: its outline when it closed alone, its outline seed's, the one brought back. */
  const partArea = (seed: number, r: number, whole: number) => {
    const ok = (a?: number) => (a != null && a > 0 && a < 0.97 * whole ? a : null);
    const back = [...seen.promoted.values()].find((x) => x.seed === seed)?.aside;
    return (
      ok(seen.own.get(seed)?.get(r)?.areaMm2) ??
      ok(seedAt(seed)?.face?.areaMm2) ??
      ok(back?.areaMm2) ??
      null
    );
  };
  const merges = (seeds: number[]) =>
    inputs.edits.some(
      (e) =>
        e.kind === 'merge' &&
        e.seeds.length === seeds.length &&
        seeds.every((s) => e.seeds.includes(s)),
    );
  // ── two pieces touch: ONE question per region (every number in it), its likely answer known ──
  const touchGroups: TouchGroup[] = [];
  const grouped = new Set<number>();
  for (const f of families) {
    if (!needsFix(f) || grouped.has(f.seed)) continue;
    const c = problemOf(f);
    if (c.outcome !== 'merged') continue;
    const seeds = partsOf(f, c)
      .map((g) => g.seed)
      .filter((s) => s === f.seed || !grouped.has(s));
    for (const s of seeds) grouped.add(s);
    const key = `t${[...seeds].sort((a, b) => a - b).join('-')}`;
    // a part under a twentieth of the rest (a label, a mark) is most likely not a piece
    const tiny = seeds.filter((s) => {
      const a = partArea(s, c.rank, c.areaMm2);
      return a != null && a < 0.05 * (c.areaMm2 - a);
    });
    const likely: TouchGroup['likely'] =
      seeds.length >= 2 && tiny.length === 1 ? { kind: 'drop', seed: tiny[0] } : { kind: 'join' };
    const proven = seeds.length === 2 && partnersOf(f, c).length === 1;
    // two printed piece numbers can be two real pieces drawn touching: those are always asked
    const printed = seeds.filter((s) => seedAt(s)?.origin === 'text' && !broughtBack.has(s));
    touchGroups.push({
      key,
      seeds,
      rank: c.rank,
      outer: c.outer,
      areaMm2: c.areaMm2,
      proven,
      likely,
      // joined once without asking; undone → asked (the merge edit gone from the inputs)
      auto:
        proven &&
        likely.kind === 'join' &&
        printed.length < 2 &&
        (!seen.autoDone.has(key) || merges(seeds)),
    });
  }
  /** The exported sizes a region touches in («8, 10, 12»): one answer covers them all. */
  const touchSizes = (g: TouchGroup) => {
    const f = families.find((x) => x.seed === g.seeds[0]);
    return (f?.candidates ?? [])
      .filter((c) => isExp(c.rank) && c.outcome === 'merged')
      .map((c) => sizeLabel(c.rank));
  };
  const touchWords = (g: TouchGroup) => {
    const z = touchSizes(g);
    return z.length > 1 ? ` · applied to sizes ${z.join(', ')}` : '';
  };
  const askTouch = touchGroups.filter((g) => !g.auto);
  const bulk = askTouch.filter((g) => !seen.touchOff.has(g.key));
  /** Every region still asked has the same likely answer: one question for them all. */
  const together =
    bulk.length >= 2 && bulk.every((g) => g.likely.kind === bulk[0].likely.kind) ? bulk : [];

  // ── the set-aside outlines: which are asked, which are answered by the data alone ──
  const pv = session.chains?.chainPreview ?? [];
  type AsideItem = { a: SetAside; seed: number | null; picked: boolean };
  /** The geometry asked of the set-aside outlines, once per pieces run (the step re-renders a lot). */
  const asideCache = () => {
    if (seen.asideCache.out !== out) seen.asideCache = { out, m: new Map() };
    return seen.asideCache.m;
  };
  const lastEdit = inputs.edits[inputs.edits.length - 1];
  const savedOutline = hint && typeof hint === 'object' && hint.edit === lastEdit ? hint : null;
  const dropped = (seed: number) =>
    inputs.edits.some((e) => e.kind === 'not-a-piece' && e.seed === seed);
  for (const a of weakList) seen.asideById.set(a.id, a);
  // a stopped batch repeated by the footer's «run again» (its move, STOPFIX) brought outlines back
  // outside the quiz's send: they are that send's — adopted, so «try again» sends only their joins
  // and undo leaves them out again
  if (!seen.committing && seen.answers.size)
    for (const c of inputs.clickSeeds) {
      const a = c.aside == null ? undefined : seen.asideById.get(c.aside);
      if (!a || seen.promoted.has(a.id) || !seen.answers.has(a.id) || dropped(c.id)) continue;
      if (weakList.some((w) => w.id === a.id)) continue;
      seen.promoted.set(a.id, { aside: a, seed: c.id });
      if (seen.pendingBefore) seen.pendingFresh = [...seen.pendingFresh, c.id];
    }
  const asideItems: AsideItem[] = [
    ...weakList
      .filter((a) => !seen.promoted.has(a.id))
      .map((a) => ({ a, seed: null, picked: false })),
    ...[...seen.promoted.values()].map((p) => ({
      a: p.aside,
      seed: p.seed,
      picked: !dropped(p.seed),
    })),
  ];
  // ── «part of piece N»: a set-aside outline drawn against a piece (a hem or cuff extension drawn
  // under it as its own rectangle) is brought back and joined to that piece in one answer ──
  type Join = {
    /** The outline lies inside this piece (its edge on or within the piece's): a zone of it. */
    inner: boolean;
    /** Inside the piece in some sizes, outside it in others: a strip between its graded lines. */
    graded: boolean;
    /** Its whole edge on the piece's outline in some size: the piece's own line, another size. */
    same: boolean;
    insideMm: number;
    perimMm: number;
    seed: number;
    sharedMm: number;
    full: boolean;
    below: boolean;
    outer: PtMm[];
    edge: PtMm[][];
  };
  /** The pieces an outline touches (an edge shared, or more than a hairline over), most first. */
  const joinsOf = (it: AsideItem): Join[] => {
    const own = it.seed;
    const key = `j${it.a.id}:${own ?? ''}:${rank}`;
    const hit = asideCache().get(key) as Join[] | undefined;
    if (hit) return hit;
    const a = it.a;
    const w = a.box.maxX - a.box.minX;
    const h = a.box.maxY - a.box.minY;
    const side = Math.min(w, h);
    const ol = a.areaMm2 > 0 && w > 0 && h > 0 ? asideOutline(a.box, pv) : null;
    const res: Join[] = [];
    for (const f of ol ? families : []) {
      if (f.seed === own) continue;
      let best: (AsideTouch & { c: PieceCandidate }) | null = null;
      /** The size where it lies inside the piece (per size: a strip between graded lines lies
       * outside the small sizes and inside the big ones — a zone of the piece all the same). */
      let within: (AsideTouch & { c: PieceCandidate }) | null = null;
      /** Sizes it lies within / clearly outside; its edge IS the piece's line in some size. */
      let inRanks = 0;
      let outRanks = 0;
      let same = false;
      // the size on screen first: its outline is the one the picture draws
      const cs = [cand(f), ...f.candidates.filter((c) => c !== cand(f))];
      for (const c of cs) {
        if (c.outcome !== 'closed' || c.outer.length <= 4) continue;
        const b = c.bbox;
        if (b.minX > a.box.maxX + 4 || b.maxX < a.box.minX - 4) continue;
        if (b.minY > a.box.maxY + 4 || b.maxY < a.box.minY - 4) continue;
        const t = asideTouch(ol!, c.outer);
        if (!best || t.sharedMm > best.sharedMm + 1) best = { ...t, c };
        const on = t.insideMm + t.sharedMm >= 0.95 * t.perimMm;
        if (on) inRanks++;
        else if (t.insideMm + t.sharedMm < 0.5 * t.perimMm) outRanks++;
        if (t.sharedMm >= 0.95 * t.perimMm) same = true;
        if (!within && on) within = { ...t, c };
      }
      if (!best) continue;
      const hair = Math.max(5, 0.1 * side);
      // round the whole piece (a frame, the sheet's margin): never a part of it
      if (holds(a.box, best.c.bbox) && !holds(best.c.bbox, a.box)) continue;
      // its whole edge on or inside the piece's (in some size): a zone of that piece (a waistband
      // or facing drawn within it, or the piece's own line in another size) — nothing to join
      const inner = !!within;
      if (within) best = within;
      if (best.sharedMm < hair && best.insideMm < hair) continue;
      if (!inner) {
        // bigger than the piece: the piece is the part, not the other way round
        if (a.areaMm2 > best.c.areaMm2) continue;
        // a band between two lines (graded size lines): narrower than any piece is cut
        if (side < 2 * SLIVER_MM) continue;
      }
      res.push({
        // between the piece's own graded lines: inside the big sizes, outside the small ones
        graded: inner && outRanks > 0 && inRanks > 0,
        same,
        insideMm: best.insideMm,
        perimMm: best.perimMm,
        inner,
        seed: f.seed,
        sharedMm: best.sharedMm,
        full: best.full,
        below: a.box.maxY <= best.c.bbox.minY + 2,
        outer: best.c.outer,
        edge: best.edge,
      });
    }
    res.sort((x, y) => y.sharedMm - x.sharedMm);
    asideCache().set(key, res);
    return res;
  };
  /** A box round another (3 mm slack: a face's box is cut from a raster). */
  const holds = (o: BoxMm, i: BoxMm) =>
    o.minX <= i.minX + 3 && o.minY <= i.minY + 3 && o.maxX >= i.maxX - 3 && o.maxY >= i.maxY - 3;
  /** One full edge shared with exactly one piece: «part of piece N» is the likely answer. */
  const likelyJoin = (js: Join[]) =>
    js.length > 0 && js[0].full && (js.length === 1 || js[1].sharedMm < 0.2 * js[0].sharedMm);
  /** The outline can still be brought back by this answer (a re-dropped one: its drop taken off). */
  const canJoin = (it: AsideItem) => it.seed == null || it.picked || dropped(it.seed);
  // the real pieces' sizes (the size on screen): an outline far outside them is no piece
  const pieceAreas = families
    .map((f) => cand(f).areaMm2)
    .filter((x) => x > 0)
    .sort((a, b) => a - b);
  const typical = pieceAreas.length ? pieceAreas[Math.floor(pieceAreas.length / 2)] : 0;
  /** The size key's samples (the legend rows' own drawing): an outline round them is the legend. */
  const legendAt = (session.chains?.classes ?? []).flatMap((c) =>
    c.evidence.flatMap((e) => (e.kind === 'legend-sample' ? [e.at, e.textAt] : [])),
  );
  /**
   * What the data says about an outline left out on a guess:
   * - 'join': one full edge on exactly one piece (a hem rectangle drawn under it) — «part of piece N»;
   * - 'auto': PROVEN no piece — an engine reason (frame, table, legend, …), an engine-proven size
   *   copy, a strip between a piece's own graded lines, the piece's own line in another size, the
   *   size key's samples, a garment sketch (mostly open strokes) — never asked, on a quiet line
   *   with «show» and a way back;
   * - 'group': a likely answer only (a closed shape inside a piece, a frame round a piece, a small
   *   outline, marks) — asked, one question per kind with its pictures, the likely answer chosen;
   * - 'ask': could be a piece, asked alone.
   */
  type GroupKey = 'inner' | 'frame' | 'small' | 'marks';
  type AsideClass =
    | { kind: 'ask' | 'join' }
    | { kind: 'auto'; word: string; host?: number }
    | { kind: 'group'; group: GroupKey; word: string; host?: number };
  const classOf = (it: AsideItem): AsideClass => {
    // brought back by the operator: theirs, asked as it is (a «part of» one still with its piece)
    if (it.seed != null) return likelyJoin(joinsOf(it)) ? { kind: 'join' } : { kind: 'ask' };
    const key = `c${it.a.id}:${rank}`;
    const hit = asideCache().get(key) as AsideClass | undefined;
    if (hit) return hit;
    const group = (g: GroupKey, word: string, host?: number): AsideClass => ({
      kind: 'group',
      group: g,
      word,
      host,
    });
    const c = ((): AsideClass => {
      const a = it.a;
      // the engine's own word first
      if (a.reason === 'legend') return auto('legend');
      if (a.reason === 'table') return auto('table');
      if (a.reason === 'code-text' || a.reason === 'by-measure') return auto('text block');
      if (a.reason === 'logo') return auto('logo');
      if (a.reason === 'test-square') return auto('test square');
      if (a.reason === 'sheet' || a.reason === 'tile-frame' || a.reason === 'background')
        return auto('frame');
      if (a.reason === 'size-copy' && out && provenCopy(a, families, out.seeds))
        return auto('other size');
      const js = joinsOf(it);
      const inner = js.filter((j) => j.inner);
      if (inner.length === 1) {
        const j = inner[0];
        if (j.same) return { kind: 'auto', word: 'other size', host: j.seed };
        if (j.graded || a.copy?.how === 'lines' || a.copy?.how === 'sliver')
          return { kind: 'auto', word: 'strip between sizes', host: j.seed };
        return group('inner', `inside piece ${nameOf(j.seed)}`, j.seed);
      }
      if (likelyJoin(js)) return { kind: 'join' };
      const box = a.box;
      const w = box.maxX - box.minX;
      const h = box.maxY - box.minY;
      const inBox = (p: PtMm) =>
        p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
      if (legendAt.filter(inBox).length >= 2) return auto('legend');
      const area = a.areaMm2 > 0 ? a.areaMm2 : w * h;
      // what is drawn inside it: a pattern piece holds a few long lines (grain, notches)
      const { idx, small } = ownChains(box, pv);
      const isClosed = (i: number) => {
        const c = pv[i];
        return c.length >= 8 && Math.hypot(c[0] - c[c.length - 2], c[1] - c[c.length - 1]) <= 0.5;
      };
      const open = idx.filter((i) => !isClosed(i)).length;
      // round a whole piece: likely the sheet's frame or a box drawn round a piece — asked (a real
      // piece is never dropped on a guess)
      if (families.some((f) => holds(box, cand(f).bbox) && !holds(cand(f).bbox, box)))
        return group('frame', 'frame');
      // a drawing of the garment: many short strokes, mostly open (gathers, a zigzag)
      if (idx.length >= 10 && small >= 0.5 * idx.length && open >= 0.6 * idx.length)
        return auto('sketch');
      if (small >= 6 && small > idx.length * 0.5) return group('marks', 'marks');
      if (pieceAreas.length && area < 0.5 * pieceAreas[0]) return group('small', 'small outline');
      if (pieceAreas.length && area > 1.5 * pieceAreas[pieceAreas.length - 1])
        return group('frame', 'frame');
      return { kind: 'ask' };
    })();
    asideCache().set(key, c);
    return c;
  };
  const auto = (word: string): AsideClass => ({ kind: 'auto', word });
  // ── the set-aside quiz: one outline at a time, an edge shared with a piece first, then the
  // likeliest pieces; what the data answers is never asked ──
  const rankOf = (it: AsideItem) => {
    const a = it.a;
    const area = a.areaMm2 > 0 ? a.areaMm2 : (a.box.maxX - a.box.minX) * (a.box.maxY - a.box.minY);
    const off = typical > 0 && area > 0 ? Math.abs(Math.log(area / typical)) : 9;
    return (likelyJoin(joinsOf(it)) ? -100 : 0) + off;
  };
  const autoOut = asideItems.filter((it) => classOf(it).kind === 'auto');
  const singles = asideItems
    .filter((it) => {
      const k = classOf(it).kind;
      return k === 'ask' || k === 'join';
    })
    .sort((x, y) => rankOf(x) - rankOf(y) || x.a.id - y.a.id);
  const joinItems = singles.filter((it) => classOf(it).kind === 'join');
  /**
   * The quiz, card by card: the «part of piece N» outlines (together when there are several),
   * then one card per kind of likely non-piece, then the outlines that could be a piece.
   */
  type QuizCard =
    | { key: string; kind: 'one'; it: AsideItem }
    | { key: string; kind: 'group'; group: GroupKey | 'join'; items: AsideItem[] };
  const GROUP_ORDER: GroupKey[] = ['inner', 'frame', 'small', 'marks'];
  const quizCards: QuizCard[] = [
    ...(joinItems.length >= 2
      ? [{ key: 'g-join', kind: 'group' as const, group: 'join' as const, items: joinItems }]
      : joinItems.map((it) => ({ key: `a${it.a.id}`, kind: 'one' as const, it }))),
    ...GROUP_ORDER.flatMap((g) => {
      const items = asideItems.filter((it) => {
        const c = classOf(it);
        return c.kind === 'group' && c.group === g;
      });
      return items.length ? [{ key: `g-${g}`, kind: 'group' as const, group: g, items }] : [];
    }),
    ...singles
      .filter((it) => classOf(it).kind !== 'join')
      .map((it) => ({ key: `a${it.a.id}`, kind: 'one' as const, it })),
  ];
  const cardItems = (c: QuizCard) => (c.kind === 'one' ? [c.it] : c.items);
  const cardDone = (c: QuizCard) => cardItems(c).every((it) => seen.asideDone.includes(it.a.id));
  const cardsLeft = quizCards.filter((c) => !cardDone(c));
  /** Every outline the quiz asks about (one by one or in a group). */
  const quiz = quizCards.flatMap(cardItems);

  // ── THE GUIDE: every open question in the footer's order; one is on the card at a time ──
  const openProblems: Problem[] = [
    ...(variants.length > 1 && !session.variant && !autoGo
      ? [{ key: 'model', kind: 'model' } as const]
      : []),
    ...families.filter(needsFix).flatMap((f): Problem[] => {
      const g = touchGroups.find((x) => x.seeds[0] === f.seed);
      // another number of a region asked under its first number
      if (!g && grouped.has(f.seed)) return [];
      if (g?.auto) return [];
      if (g && together.includes(g))
        return g === together[0] ? [{ key: 'touch', kind: 'touch', groups: together }] : [];
      const c = problemOf(f);
      return [
        {
          key: g ? g.key : `r${f.seed}`,
          kind: 'region',
          seed: f.seed,
          rank: c.rank,
          outcome: c.outcome,
          group: g,
        },
      ];
    }),
    ...(sheetQ ? [{ key: 'sheet', kind: 'sheet' } as const] : []),
  ];
  /** The question the operator picked (a checklist row, a region on the sheet); else the first. */
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const active = openProblems.find((p) => p.key === activeKey) ?? openProblems[0] ?? null;
  const cardNow = active?.kind === 'aside' ? cardsLeft[0] ?? null : null;
  const quizNow = cardNow?.kind === 'one' ? cardNow.it : null;
  const groupNow = cardNow?.kind === 'group' ? cardNow : null;
  const quizJoins = quizNow && canJoin(quizNow) ? joinsOf(quizNow).slice(0, 2) : [];
  const quizLikely = likelyJoin(quizJoins);
  /** A group card: each outline's likely answer, and the other one (its picture clicked). */
  const groupAns = (g: GroupKey | 'join', it: AsideItem, flipped: boolean): AsideAnswer => {
    if (g === 'join') return flipped ? 'no' : { join: joinsOf(it)[0]?.seed ?? -1 };
    return flipped ? 'yes' : 'no';
  };
  const groupWord = (g: GroupKey | 'join', it: AsideItem, flipped: boolean) => {
    const host = g === 'join' ? joinsOf(it)[0]?.seed : (classOf(it) as { host?: number }).host;
    if (g === 'join' || g === 'inner')
      return flipped
        ? g === 'join'
          ? 'not part of it'
          : 'its own piece'
        : `part of piece ${host != null ? nameOf(host) : '?'}`;
    return flipped ? 'a piece' : (classOf(it) as { word?: string }).word ?? 'not a piece';
  };
  const hostsOf = (items: AsideItem[], g: GroupKey | 'join') =>
    [
      ...new Set(
        items.flatMap((it) => {
          const h = g === 'join' ? joinsOf(it)[0]?.seed : (classOf(it) as { host?: number }).host;
          return h != null ? [h] : [];
        }),
      ),
    ]
      .sort((x, y) => (markOf.get(x) ?? 0) - (markOf.get(y) ?? 0))
      .map(nameOf);
  const groupQ = (c: Extract<QuizCard, { kind: 'group' }>) => {
    const n = c.items.length;
    const hs = hostsOf(c.items, c.group);
    const pcs = `piece${hs.length > 1 ? 's' : ''} ${hs.join(', ')}`;
    switch (c.group) {
      case 'join':
        return `the ${n} blue outlines ${c.items.every((it) => joinsOf(it)[0]?.below) ? 'under' : 'against'} ${pcs}: part of those pieces?`;
      case 'inner':
        return `${n > 1 ? `the ${n} blue shapes` : 'the blue shape'} inside ${pcs}: part of ${hs.length > 1 || n > 1 ? 'them' : `piece ${hs[0]}`}?`;
      case 'frame':
        return `${plural(n, 'frame')} round pieces: not pieces?`;
      case 'small':
        return `${plural(n, 'small outline')}: not pieces?`;
      default:
        return `${plural(n, 'outline')} of marks or text: not pieces?`;
    }
  };
  /** The set-aside card's one question. */
  const asideQ = groupNow
    ? groupQ(groupNow)
    : quizNow
      ? quizLikely
        ? `is the blue outline part of piece ${nameOf(quizJoins[0].seed)}?`
        : 'is the blue outline a pattern piece?'
      : seen.answers.size
        ? seen.applyFailed
          ? `couldn't apply ${plural(seen.answers.size, 'answer')}: try again?`
          : `apply ${plural(seen.answers.size, 'answer')}?`
        : 'none of these is a piece: all right?';
  /** Every question seen open since the step opened (or the model last changed): fixed ones stay. */
  if (seen.variant !== (session.variant ?? null)) {
    // another model is another set of regions: what the last one asked is not "fixed"
    seen.variant = session.variant ?? null;
    for (const k of [...seen.rows.keys()]) if (k !== 'model') seen.rows.delete(k);
    seen.asideOk = false;
    seen.asideDone = [];
    seen.promoted.clear();
    seen.asideById.clear();
    seen.split = null;
    seen.own.clear();
    seen.autoDone.clear();
    seen.touchOff.clear();
    seen.applied = null;
    seen.asideSteps = [];
    seen.answers = new Map();
    seen.flip = new Set();
  }
  // the engine proves two numbers name one outline: joined without asking, said on a quiet line
  const autoNext = touchGroups.find((g) => g.auto && !seen.autoDone.has(g.key));
  useEffect(() => {
    if (!autoNext || session.busy || seen.autoDone.has(autoNext.key)) return;
    seen.autoDone.add(autoNext.key);
    seen.applied = {
      text: `${autoNext.seeds.map(nameOf).join(' and ')} are one outline: joined${touchWords(autoNext)}`,
      n: 1,
      at: inputs.edits.length + 1,
    };
    // an automatic answer, not the operator's: through the shell's autoAnswer (the whole edit list,
    // as editPieces would send it), so a running autopilot is resumed, never disarmed
    void autoAnswer({
      type: 'piece-edits',
      edits: [...inputs.edits, { kind: 'merge', seeds: autoNext.seeds }],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoNext?.key, session.busy]);
  // the card follows the active question: a resolved region hands over to the next one by itself
  const initialQuestion = useRef<string | null>(target ? active?.key ?? null : null);
  const activeRegion = active?.kind === 'region' ? active : null;
  // the question for several regions: the sheet goes to the first of them
  const viewAt =
    activeRegion ??
    (active?.kind === 'touch'
      ? { seed: active.groups[0].seeds[0], rank: active.groups[0].rank, outcome: 'merged' }
      : null);
  useEffect(() => {
    // the step opened from check / details: the piece it was sent to keeps the view
    const keep = !!target && initialQuestion.current === active?.key;
    if (!keep) initialQuestion.current = null;
    // the sheet pen sets the size it shows: that rank change is not a new question, and dropping
    // the pen to pan here left its click dead (Tansy, 7 Dec: size 7 after three pens, held rows open)
    if (keep || !viewAt || (leftPanel?.kind === 'pen' && leftPanel.key === SHEET_PEN)) return;
    jump({ seed: viewAt.seed, rank: viewAt.rank });
    setTool('pan');
    // the same region asked again after an answer (two pieces → a gap) is a new question too
  }, [active?.key, viewAt?.outcome, viewAt?.rank]);
  // a loop has applied: did it split? Two identified parts, both closed, adding up to the region
  useEffect(() => {
    const p = splitRef.current;
    if (!p) return;
    const want = [...p.baseline, ...p.cuts];
    const same = (n: number) =>
      inputs.edits.length >= n && want.slice(0, n).every((e, i) => inputs.edits[i] === e);
    // another edit came in between (an undo, a drop, a gap): the transaction ends, nothing undone
    // an undo that took a recorded cut off (fewer edits than the transaction holds, with nothing
    // still in flight) ends it too — else stage 2 would wait for a cut that is no longer there
    const shrunk = inputs.edits.length < want.length && !session.busy && out !== p.sent;
    if (
      shrunk ||
      !same(Math.min(inputs.edits.length, want.length)) ||
      inputs.edits.length > want.length
    ) {
      splitRef.current = null;
      setHint('split stopped — answer again');
      return;
    }
    if (p.stage === 2 || session.busy || inputs.edits.length !== want.length || out === p.sent)
      return;
    const at = (seed: number) =>
      families.find((f) => f.seed === seed)?.candidates.find((c) => c.rank === p.rank);
    // back to exactly the edits before the first loop: the cuts are the last edits (checked above),
    // so taking them off one by one restores that list (the session has no 'set edits' answer
    // that keeps its own copy in step)
    const restore = () => {
      splitRef.current = null;
      setHint("didn't split — try again");
      void (async () => {
        for (let k = 0; k < p.cuts.length; k++) await api.editPieces('undo');
      })();
    };
    const a = at(p.first);
    const b = at(p.other);
    const partition = (x: number, y: number) => Math.abs(x + y - p.orig) <= 0.05 * p.orig;
    if (p.stage === 1) {
      if (!a || a.outcome !== 'closed' || a.areaMm2 > 0.97 * p.orig) return restore();
      if (b?.outcome === 'merged') {
        // the other part still reads as the whole region: ask for its loop
        splitRef.current = { ...p, stage: 2, a1: a.areaMm2 };
        setHint(null);
        setSel(p.other);
        setRank(p.rank);
        setZoomTo({ seed: p.other, rank: p.rank });
        setLassoJoin(false);
        setLassoSplit(true);
        setTool('lasso');
        return;
      }
      // the other part closed by itself: it must still be the rest of the region
      if (b?.outcome === 'closed' && partition(a.areaMm2, b.areaMm2)) {
        splitRef.current = null;
        setHint('split into two parts');
        return;
      }
      return restore();
    }
    if (!b || b.outcome !== 'closed' || !a || a.outcome !== 'closed') return restore();
    if (!partition(a.areaMm2, b.areaMm2)) return restore();
    splitRef.current = null;
    setHint('split into two parts');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [out, session.busy, inputs.edits]);
  const advanced = useRef<typeof leftClosed.closed>(null);
  useEffect(() => {
    const closed = leftClosed.closed;
    if (!closed || closed === advanced.current || session.busy) return;
    advanced.current = closed;
    if (
      seen.notJoined ||
      seen.applied?.hosts?.some((id) =>
        families.find((f) => f.seed === id)?.candidates.some((c) => c.mergeOpen?.headClosed),
      )
    )
      return;
    const next = nextAfter(leftNow, closed.seed);
    setLeftOpen(next?.key ?? null);
    setLeftPanel(null);
    setPlaceIdx(0);
    setLooking(
      next && closed.after.at(-1)?.kind !== 'accept-outline' && lookFirst(next.candidate)
        ? next.key
        : null,
    );
    if (next) {
      setActiveKey(null);
      setSel(next.family.seed);
      setRank(next.candidate.rank);
      setZoomTo({
        seed: next.family.seed,
        rank: next.candidate.rank,
        at: rowPlace(next.candidate).places[0],
      });
    }
  }, [leftClosed.closed, session.busy, leftNow, families, seen]);
  // the set-aside quiz answers not sent yet go out when the step closes (left mid-quiz)
  // the quiz's answers not sent yet: the footer's primary sends them (leaving the step), never an
  // unmount (the shell unmounts the step on every run)
  const applyAsides = useRef<() => void>(() => {});
  useWizardPrimary(
    seen.answers.size > 0 && !seen.committing
      ? {
          label: `apply ${plural(seen.answers.size, 'answer')}`,
          onClick: () => applyAsides.current(),
          title: 'the outlines answered so far; the rest stay as they are',
        }
      : null,
  );
  // (iii) a shared-line click proposes; confirmed below the selected piece
  /** The last shared-line click found nothing straight: the sheet's bar says so. */
  const [sharedRefused, setSharedRefused] = useState(false);
  const [sharedPending, setSharedPending] = useState<{
    seed: SeedId;
    chains: ChainId[];
    keys: string[];
    sheet: number;
    straight: boolean;
  } | null>(null);
  // tile frames left on the sheet are not drawn (frame-lines.ts): display only
  const frames = useMemo(
    () =>
      frameLines(
        session.chains?.chainPreview ?? [],
        session.sheet?.sheet.poses,
        (session.pieces?.families ?? []).flatMap((f) =>
          f.candidates.filter((c) => c.outer.length > 2).map((c) => c.outer),
        ),
      ),
    [session.chains?.chainPreview, session.sheet, session.pieces?.families],
  );
  if (!out || !session.sheet || !session.chains) return null;
  const previews = session.chains.chainPreview;
  const sheetBox = session.sheet.sheet.bbox;
  // the last word on a line wins: "use line" after "ignore line" makes it a wall again, and back
  const ignored = new Set<number>();
  const used = new Map<number, number | null>();
  for (const e of inputs.edits) {
    if (e.kind === 'ignore-line') {
      ignored.add(e.chain);
      used.delete(e.chain);
    } else if (e.kind === 'set-wall') {
      ignored.delete(e.chain);
      used.set(e.chain, e.rank);
    }
  }
  const bridges = inputs.edits.filter((e): e is Bridge => e.kind === 'bridge');
  const labelOf = (r: number) => runSizes.find((z) => z.rank === r)?.label || `#${r + 1}`;
  // stage 3: the undo strips read the answers themselves (the step is made again on every run, so
  // nothing kept in this component would survive to show them)
  const penDone = api.inputs.sizePens?.at(-1) ?? null;
  /** The rank of a size named by its source label (the engine's `outlines[].size`). */
  const rankOfSize = (size: string) => runSizes.find((z) => z.label === size)?.rank ?? null;
  // (iii) the lines the operator declared shared by sizes of a piece: a click adds one for every
  // size of the selected piece, the same click on the same line takes it back
  const sharedEdits = inputs.edits.filter((e): e is SharedLine => e.kind === 'shared-line');
  const sharedState = out?.sharedLines ?? [];
  const sharedStateOf = (e: SharedLine) =>
    sharedState.find(
      (x) =>
        x.seed === e.seed &&
        x.sheet === e.sheet &&
        x.keys.length === e.keys.length &&
        x.keys.every((k, i) => k === e.keys[i]),
    );
  /** Why a declared line no longer acts (none when it does): the line is gone, is not straight, or
   *  some of its keys were not found. */
  const sharedBroken = (e: SharedLine): string | null => {
    const st = sharedStateOf(e);
    if (!st?.stale.length) return null;
    if (st.stale.some((x) => x.why === 'not-straight')) return 'not a straight line — not declared';
    if (st.chains.length === 0) return 'line no longer found — not declared';
    return `${plural(st.stale.length, 'key')} not found`;
  };
  // (iii) every answer that stopped acting, whatever piece is selected and whatever question owns
  // the side panel: shown on the sheet, as the confirm is
  const brokenShared = sharedEdits.flatMap((e) => {
    const why = sharedBroken(e);
    return why ? [{ e, why }] : [];
  });
  const setEdits = (edits: PieceEdit[]) => api.dispatch({ type: 'piece-edits', edits });
  // a click proposes; the operator sees every piece of line it takes lit before confirming
  const clickShared = async (f: PieceFamily, near: { id: ChainId; d: number }[]) => {
    // a click on a line already declared for this piece takes it back
    const keyed = near.flatMap((n) => {
      const l = session.chains?.chainLines?.[n.id];
      return l?.key ? [l] : [];
    });
    const had = sharedEdits.find(
      (e) => e.seed === f.seed && keyed.some((l) => e.sheet === l.sheet && e.keys.includes(l.key)),
    );
    if (had) {
      setSharedPending(null);
      setHint('shared line taken back — this piece is measured against its own lines only there');
      return setEdits(inputs.edits.filter((e) => e !== had));
    }
    const got = await api.previewSharedLine({ seed: f.seed, near });
    if (got && !got.straight) {
      setSharedPending(null);
      setSharedRefused(true);
      setHint(SHARED_NOT_STRAIGHT);
      return;
    }
    setSharedRefused(false);
    if (got && !got.chains.length) {
      setHint('this straight line lies outside the piece — nothing to declare for it');
      return;
    }
    if (!got || !got.keys.length) {
      setHint('this line has no key to keep — it cannot be declared shared');
      return;
    }
    setSharedPending({ seed: f.seed, ...got });
    setHint(
      `${plural(got.chains.length, 'piece')} of one straight line lit — confirm to declare it shared by every size of this piece`,
    );
  };
  const confirmShared = () => {
    const p = sharedPending;
    const f = p && families.find((x) => x.seed === p.seed);
    setSharedPending(null);
    if (!p || !f) return;
    const ranks = f.candidates.map((c) => c.rank).sort((a, b) => a - b);
    setHint(`line declared shared by ${plural(ranks.length, 'size')} of this piece`);
    return api.editPieces({
      kind: 'shared-line',
      seed: p.seed,
      sheet: p.sheet,
      keys: p.keys,
      ranks,
    });
  };
  /** Narrow (or widen) the sizes of one shared line; the last size off takes the line back. */
  const toggleSharedRank = (e: SharedLine, r: number) => {
    const ranks = e.ranks.includes(r)
      ? e.ranks.filter((x) => x !== r)
      : [...e.ranks, r].sort((a, b) => a - b);
    return setEdits(
      ranks.length
        ? inputs.edits.map((x) => (x === e ? { ...e, ranks } : x))
        : inputs.edits.filter((x) => x !== e),
    );
  };
  const pickTool = (t: Tool) => {
    setTool(t);
    setBridgeAt(null);
    // the lit line waits for a confirm only while its tool is on
    if (t !== 'shared') setSharedPending(null);
    if (t !== 'pen') setPenLooks([]);
    setSharedRefused(false);
    setLassoJoin(false);
    setLassoSplit(false);
  };

  const outcomeOf = (f: PieceFamily): FillOutcome =>
    f.candidates.find((c) => waitsForOperator(c, f))?.outcome ?? 'closed';
  const selected = families.find((f) => f.seed === sel) ?? null;
  /** The chains declared shared for the selected piece, lit on the sheet. */
  const sharedLit = new Set(
    sharedState.filter((x) => x.seed === selected?.seed).flatMap((x) => x.chains),
  );
  const selectedSize = selected?.candidates.find((c) => c.rank === rank);
  const derivedSizes = selected?.candidates.filter((c) => c.adjacentGrade) ?? [];
  const reviewSizes = families.flatMap((family) =>
    family.candidates
      .filter(
        (c) =>
          isExp(c.rank) &&
          !family.sharedOutline &&
          !waitsForOperator(c, family) &&
          !c.adjacentGrade &&
          !decidedWords(c) &&
          (c.cornerBase || c.guard?.status === 'held'),
      )
      .map((candidate) => ({ family, candidate, key: `${family.seed}/${candidate.rank}` })),
  );
  const refusedSel = !!selected && cand(selected).outcome === 'refused';
  // the drawn stretch ends with its tool (Esc, another tool, an answer)
  if (tool !== 'bridge' && bridgeAt) setBridgeAt(null);
  // a refused size has no outline to close: a drawn stretch cannot prove which line is it
  if (tool === 'bridge' && refusedSel) setTool('pan');
  const zoomFam = zoomTo ? families.find((f) => f.seed === zoomTo.seed) : undefined;
  const zoomCand = zoomFam
    ? zoomFam.candidates.find((c) => c.rank === (zoomTo?.rank ?? rank)) ?? cand(zoomFam)
    : undefined;
  // an open size has no outline: the view goes to the piece's outline in another size
  const zoomShape =
    zoomCand && zoomCand.outer.length > 4
      ? zoomCand
      : zoomFam?.candidates.find((c) => c.outer.length > 4) ??
        (zoomCand && zoomCand.outer.length > 2 ? zoomCand : undefined);
  // stage 2 item 4: a worst place named by the step that sent the operator here — the view on it
  const zoomBox =
    zoomToAside && asideAt
      ? asideAt.box
      : zoomTo?.at
        ? {
            minX: zoomTo.at.x - FOCUS_PLACE_MM,
            maxX: zoomTo.at.x + FOCUS_PLACE_MM,
            minY: zoomTo.at.y - FOCUS_PLACE_MM,
            maxY: zoomTo.at.y + FOCUS_PLACE_MM,
          }
        : zoomShape
          ? zoomShape.bbox
          : null;
  const asides = out.setAside ?? [];
  // a size copy not proven a copy of a seeded piece (auto-advance provenCopy) is a guess: apart
  const asideKey = (a: SetAside) =>
    a.seed
      ? `label:${a.reason}`
      : a.reason === 'size-copy' && !provenCopy(a, families, out.seeds)
        ? 'size-copy?'
        : a.reason;
  const asideGroups = [...new Set(asides.map(asideKey))].map((key) => ({
    key,
    list: asides.filter((a) => asideKey(a) === key),
  }));
  const asideWords = (a: SetAside) =>
    asideKey(a) === 'size-copy?'
      ? 'between the sizes of a piece, but not another size of one'
      : a.reason === 'code-text'
        ? 'a number read as part of a printed code (smaller than the piece numbers, digits beside it)'
        : a.reason === 'by-measure'
          ? `a piece the sheet gives as dimensions, not as an outline${a.why ? ` («${a.why}»)` : ''}`
          : a.seed
            ? `a piece number in ${ASIDE_WORD[a.reason]}`
            : ASIDE_WORD[a.reason];
  const restoreOutline = async (a: SetAside) => {
    setAsideAt(null);
    seen.restoreBefore = inputs;
    const result = await api.promoteAsides([a.id]);
    const seed = result?.seeds[a.id];
    seen.restoreNotice =
      seed == null
        ? result?.skipped[0]?.why || 'Could not restore this outline.'
        : `Outline ${a.id} restored as a piece.`;
    if (seed != null) {
      seen.restoredId = a.id;
      setLeftOpen(null);
      setSel(seed);
    }
    bump((n) => n + 1);
  };

  const selClosed = !!selected && !needsFix(selected);
  /** What is wrong with a region: a short word on the row, the whole instruction as its title. */
  const whyOf = (c: PieceCandidate): { short: string; full: string } => {
    if (c.adjacentGrade)
      return {
        short: 'derived',
        full: `derived between sizes ${c.adjacentGrade.from.map(labelOf).join(' and ')} · written in the cut, marked DERIVED FROM on the piece`,
      };
    switch (c.outcome) {
      case 'refused': {
        const r = c.gradeRefusal ?? 'sizes-not-distinguished';
        const extra = refusalExtra(c.gradeDetail);
        return { short: REFUSED_SHORT[r], full: `${REFUSED[r]}${extra ? ` (${extra})` : ''}` };
      }
      case 'leak':
        return {
          short: 'open outline',
          full: leakReason(c),
        };
      case 'merged':
        return {
          short: 'two pieces touch',
          full: 'two numbered pieces read as one outline: they touch. draw a lasso around one of them to split.',
        };
      case 'tiny':
        return {
          short: 'too small',
          full: `smaller than ${PATIMPORT.minPieceAreaMm2 / 100} cm² — a label or a mark, not a piece.`,
        };
      default:
        return {
          short: 'closed',
          full: guardSummary(c) || 'closed and snapped to the drawn lines.',
        };
    }
  };
  const notAPiece = (f: PieceFamily) => {
    // keep how the region read, for "not in this file" on check
    const big = Math.max(...f.candidates.map((c) => c.areaMm2));
    remember(
      f.seed,
      `region ${markOf.get(f.seed)}${big > 0 ? ` · ${(big / 100).toFixed(0)} cm²` : ''}`,
    );
    const p = api.editPieces({ kind: 'not-a-piece', seed: f.seed });
    setSel(null);
    return p;
  };
  const editsLine = [
    plural(inputs.edits.length, 'edit'),
    bridges.length && `${plural(bridges.length, 'gap')} closed`,
    used.size && `${plural(used.size, 'line')} used`,
    ignored.size && `${plural(ignored.size, 'line')} ignored`,
    `${inputs.clickSeeds.length} clicked ${inputs.clickSeeds.length === 1 ? 'piece' : 'pieces'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const onLasso = (poly: PtMm[]) => {
    const ins = families.filter((f) => {
      const s = seedAt(f.seed);
      return s && inside(s.at, poly);
    });
    if (ins.length >= 2 && lassoSplit) {
      setHint('loop one part only — try again');
      return;
    }
    if (ins.length >= 2) {
      void api.editPieces({ kind: 'merge', seeds: ins.map((f) => f.seed) });
      setHint(`joined ${ins.length} parts into one piece`);
    } else if (lassoJoin) {
      // «one piece» never splits: a lasso around fewer than two labels joins nothing
      setHint('draw around both parts (both labels inside the lasso) to join them');
      setTool('pan');
      setLassoJoin(false);
      return;
    } else {
      const c = centre(poly);
      const target =
        ins[0] ?? families.find((f) => outcomeOf(f) === 'merged' && inside(c, cand(f).outer));
      if (target) {
        // the loop the operator drew is the only cut sent: one part per loop. The first loop's
        // result is checked (it cut something, it closed); the other part is asked for next, and
        // both parts must add up to the region — else the loops are undone ("didn't split")
        const p = splitRef.current;
        const cut: PieceEdit = { kind: 'split', seed: target.seed, lassoMm: poly };
        if (p?.stage === 2 && p.other === target.seed) {
          splitRef.current = { ...p, stage: 3, cuts: [...p.cuts, cut], sent: out };
        } else {
          const tc = target.candidates.find((x) => x.rank === rank) ?? cand(target);
          // the other part: the proven pair, else the one other number inside this outline
          const proven = partnersOf(target, tc);
          const raw = rawPartners(target, tc);
          const other = proven.length === 1 ? proven[0] : raw.length === 1 ? raw[0] : null;
          if (!other) {
            // two parts need two numbers to tell them apart: nothing is cut
            setHint('no second number in this outline — use not a piece, or add a piece');
            setTool('pan');
            setLassoSplit(false);
            return;
          }
          splitRef.current = {
            stage: 1,
            rank: tc.rank,
            orig: tc.areaMm2,
            a1: 0,
            first: target.seed,
            other: other.seed,
            baseline: [...inputs.edits],
            cuts: [cut],
            sent: out,
          };
        }
        void api.editPieces(cut);
        setHint('splitting…');
      } else
        setHint('no piece number inside the lasso and no touching pieces under it — nothing to do');
    }
    setTool('pan');
    setLassoJoin(false);
    setLassoSplit(false);
  };

  // ── the guide's checklist: every question seen open, fixed ones greyed with a ✓ ──
  if (variants.length > 1 && !seen.rows.has('model'))
    seen.rows.set('model', { order: 0, label: 'which garment is this card' });
  for (const p of openProblems) {
    if (p.kind === 'region') {
      const f = families.find((x) => x.seed === p.seed)!;
      const m = markOf.get(p.seed) ?? 0;
      seen.rows.set(p.key, {
        order: 1 + m,
        // the number is the region's current mark: a region gone from the sheet has none
        label: whyOf(problemOf(f)).short,
        seed: p.seed,
      });
    } else if (p.kind === 'touch') {
      // the regions it asks together are one question now
      for (const g of p.groups) seen.rows.delete(g.key);
      seen.rows.set(p.key, {
        order: 1 + Math.min(...p.groups.map((g) => markOf.get(g.seeds[0]) ?? 0)),
        label: 'pieces touch',
      });
    } else if (p.kind === 'sheet')
      seen.rows.set(p.key, { order: 1e6, label: 'pieces across sheets' });
    else if (p.kind === 'aside')
      seen.rows.set(p.key, { order: 2e6, label: 'outlines left out · optional' });
  }
  // the garment, once picked, is its own quiet line (with «change»), not a row of the list
  const checklist = [...seen.rows.entries()]
    // the optional check is not a row: it is asked after the list, on its own
    .filter(([k]) => k !== 'aside')
    .filter(([k]) => k !== 'model' || openProblems.some((p) => p.kind === 'model'))
    .sort((a, b) => a[1].order - b[1].order);
  /** One question needs no list and no count: the card says it. */
  const listed = checklist.length >= 2;

  // ── the active card: the region it asks about, and only the answers to its kind ──
  const activeFam = activeRegion
    ? families.find((f) => f.seed === activeRegion.seed) ?? null
    : null;
  const activeCand = activeFam ? problemOf(activeFam) : null;
  const activeWhy = activeFam && activeCand ? whyOf(activeCand) : null;
  const expRanks = activeFam
    ? [...activeFam.candidates].filter((c) => isExp(c.rank)).sort((a, b) => a.rank - b.rank)
    : [];
  const badRanks = expRanks.filter((c) => activeFam && waitsForOperator(c, activeFam));
  /** The problem is in some sizes only: the card says which ('in 44 46'). */
  const partly = badRanks.length > 0 && badRanks.length < expRanks.length;
  const openPieceLabel =
    activeFam && (seedAt(activeFam.seed)?.text?.text.trim() || `piece ${nameOf(activeFam.seed)}`);
  /** The other numbers inside this outline (shown large even when not proven a pair). */
  const others = activeFam && activeCand ? rawPartners(activeFam, activeCand) : [];
  /** The region where pieces touch that the card asks about (one question for every number). */
  const activeTouch = activeRegion?.group ?? null;
  /** The pieces the active question is about: lit on the canvas, their numbers drawn large. */
  /** The set-aside card on screen: its outlines (lettered a, b, …) and the pieces they join. */
  const cardShown = active?.kind === 'aside' && cardNow ? cardItems(cardNow) : [];
  const cardHosts = [
    ...new Set(
      cardShown.flatMap((it) => {
        const h = groupNow
          ? groupNow.group === 'join'
            ? joinsOf(it)[0]?.seed
            : (classOf(it) as { host?: number }).host
          : quizJoins[0]?.seed;
        return h != null ? [h] : [];
      }),
    ),
  ];
  /** The view zooms to the card's outlines and the pieces they belong to, all at once. */
  const cardBox = cardShown.length
    ? [
        ...cardShown.map((it) => it.a.box),
        ...cardHosts.flatMap((h) => {
          const f = families.find((x) => x.seed === h);
          return f ? [cand(f).bbox] : [];
        }),
      ].reduce((u, b) => ({
        minX: Math.min(u.minX, b.minX),
        minY: Math.min(u.minY, b.minY),
        maxX: Math.max(u.maxX, b.maxX),
        maxY: Math.max(u.maxY, b.maxY),
      }))
    : null;
  const letterOf = (i: number) => String.fromCharCode(97 + i);
  const asked = cardShown.length
    ? new Set(cardHosts)
    : active?.kind === 'touch'
      ? new Set(active.groups.flatMap((g) => g.seeds))
      : activeTouch
        ? new Set(activeTouch.seeds)
        : activeFam
          ? new Set([activeFam.seed, ...others.map((g) => g.seed)])
          : null;
  const markWord = nameOf;
  /**
   * The card shows this region or a reference size of the same piece. A 4-point outline is the
   * fill's placeholder box for an open region, not a shape — never shown as one.
   */
  const cropBox = !activeCand
    ? null
    : activeCand.outer.length > 4
      ? {
          minX: Math.min(...activeCand.outer.map((p) => p.x)),
          minY: Math.min(...activeCand.outer.map((p) => p.y)),
          maxX: Math.max(...activeCand.outer.map((p) => p.x)),
          maxY: Math.max(...activeCand.outer.map((p) => p.y)),
        }
      : activeFam?.candidates.find((c) => c.outer.length > 4)?.bbox ?? null;
  const arm = (t: Tool) => {
    if (!activeFam || !activeCand) return;
    setSel(activeFam.seed);
    setRank(activeCand.rank);
    pickTool(t);
  };
  type Answer = {
    label: string;
    onClick: () => void;
    /** ≤8 words: how to answer, for the footer's coach bubble (`data-ask-hint`). */
    how: string;
    title?: string;
    pressed?: boolean;
    disabled?: boolean;
  };
  const notThis: Answer | null = activeFam
    ? {
        label: 'not a piece',
        how: 'mark it as not a piece',
        title: 'a label, a mark or a frame: drop it from the pieces',
        onClick: () => notAPiece(activeFam),
      }
    : null;
  /** A region's parts as its picture draws them: number, where, its own outline when known. */
  const touchParts = (g: TouchGroup): TouchPart[] => {
    const area = (o: readonly PtMm[]) =>
      Math.abs(
        o.reduce((n, p, i) => n + p.x * o[(i + 1) % o.length].y - o[(i + 1) % o.length].x * p.y, 0),
      ) / 2;
    const parts = g.seeds.map((s) => {
      const own = seen.own.get(s)?.get(g.rank);
      const box =
        seedAt(s)?.face?.box ?? [...seen.promoted.values()].find((x) => x.seed === s)?.aside.box;
      let outer: PtMm[] | null = own ? own.outer : null;
      if (!outer && box) {
        outer = faceOutline(box, previews) ?? [
          { x: box.minX, y: box.minY },
          { x: box.maxX, y: box.minY },
          { x: box.maxX, y: box.maxY },
          { x: box.minX, y: box.maxY },
        ];
      }
      // an outline as big as the region is the region itself, not a part of it
      if (outer && area(outer) >= 0.97 * g.areaMm2) outer = null;
      return { n: nameOf(s), at: pointOf(s) ?? null, outer, a: outer ? area(outer) : Infinity };
    });
    // every part known: the biggest is the rest of the region (blue), the others drawn on it
    if (parts.every((x) => x.outer)) {
      const big = parts.reduce((x, y) => (y.a > x.a ? y : x));
      big.outer = null;
    }
    return parts.map(({ n, at, outer }) => ({ n, at, outer }));
  };
  const sizesOfAll = (gs: TouchGroup[]) => {
    const z = [...new Set(gs.flatMap(touchSizes))];
    return z.length > 1 ? ` · applied to sizes ${z.join(', ')}` : '';
  };
  /** The answer for a region where pieces touch: one edit, said on the quiet line with undo. */
  const touchEdit = (g: TouchGroup, how: 'join' | number) => {
    if (how === 'join') return api.editPieces({ kind: 'merge', seeds: g.seeds });
    const f = families.find((x) => x.seed === how);
    return f ? notAPiece(f) : Promise.resolve();
  };
  // skip: each region where pieces touch takes its likely answer (one piece, or the small part
  // dropped); a region with one number only (a loop is needed) has no guess
  const touchLikely = askTouch.filter((g) => g.likely.kind === 'drop' || g.seeds.length >= 2);
  likelyTouch.current =
    touchLikely.length > 0 && !modelOpen && !session.busy
      ? {
          key: touchLikely.length > 1 ? 'pieces-touch' : 'pieces-region',
          what: `${plural(touchLikely.length, 'region')} where pieces touch`,
          answer: touchLikely
            .map((g) =>
              g.likely.kind === 'drop'
                ? `${nameOf(g.likely.seed)} not a piece`
                : `${g.seeds.map(nameOf).join(' + ')} one piece`,
            )
            .join(', '),
          sig: touchLikely.map((g) => g.key).join(','),
          likely: async () => {
            for (const g of touchLikely)
              await touchEdit(g, g.likely.kind === 'drop' ? g.likely.seed : 'join');
          },
        }
      : null;
  const answerTouch = (gs: TouchGroup[], how: (g: TouchGroup) => 'join' | number) => {
    pickTool('pan');
    setHint(null);
    const hows = gs.map(how);
    seen.applied = {
      text:
        (hows.every((h) => h === 'join')
          ? `${gs.map((g) => g.seeds.map(nameOf).join(' + ')).join(', ')} joined`
          : hows.every((h) => h !== 'join')
            ? `${hows.map((h) => nameOf(h as number)).join(', ')} ${hows.length > 1 ? 'are' : 'is'} not ${hows.length > 1 ? 'pieces' : 'a piece'}`
            : 'answered') + sizesOfAll(gs),
      n: gs.length,
      at: inputs.edits.length + gs.length,
    };
    // one edit after the other: each re-runs the pieces; the shell moves on when nothing is asked
    go(
      (async () => {
        for (let k = 0; k < gs.length; k++) await touchEdit(gs[k], hows[k]);
      })(),
    );
  };
  // ── the outlines answered without asking: one quiet line each kind, «show» lists them ──
  const wordAuto = (it: AsideItem) => {
    const c = classOf(it);
    return c.kind === 'auto' ? c.word : '';
  };
  const hostOf = (it: AsideItem) => {
    const c = classOf(it);
    return c.kind === 'auto' || c.kind === 'group' ? c.host ?? null : null;
  };
  /** «3 sketches», «16 strips between sizes»: the noun takes the plural, not the phrase. */
  const many = (w: string, n: number) => {
    if (n === 1) return w;
    const ws = w.split(' ');
    const k = w.includes(' between ') ? 0 : ws.length - 1;
    ws[k] = /(sh|ch|x|s)$/.test(ws[k]) ? `${ws[k]}es` : `${ws[k]}s`;
    return `${n} ${ws.join(' ')}`;
  };
  const autoLine = (() => {
    const by = new Map<string, number>();
    for (const it of autoOut) by.set(wordAuto(it), (by.get(wordAuto(it)) ?? 0) + 1);
    return [...by]
      .sort((x, y) => x[1] - y[1])
      .map(([w, n]) => many(w, n))
      .join(', ');
  })();
  /** A quiet line of outlines answered without asking, «show» → each with its picture and a way back. */
  const quietList = (o: {
    key: 'auto' | 'inner';
    line: string;
    items: { it: AsideItem; word: string; host: number | null }[];
  }) => {
    const open = seen.showAuto === o.key;
    return (
      <div className='flex flex-col gap-2' data-aside-quiet={o.key}>
        <div className='flex flex-wrap items-center gap-2'>
          <Text size='micro' variant='label' component='span'>
            {o.line} ·
          </Text>
          <Button
            variant='underline'
            size='xs'
            className='text-labelColor hover:text-textColor'
            onClick={() => {
              seen.showAuto = open ? null : o.key;
              bump((n) => n + 1);
            }}
          >
            {open ? 'hide' : 'show'}
          </Button>
        </div>
        {open && (
          <ul className='grid grid-cols-2 gap-2'>
            {o.items.map(({ it, word, host }) => {
              const back = seen.answers.get(it.a.id) === 'yes';
              const hj = host != null ? joinsOf(it).find((j) => j.seed === host) : undefined;
              return (
                <li
                  key={it.a.id}
                  className='flex flex-col gap-1 border border-borderColor p-1'
                  onPointerEnter={() => setHot({ kind: 'aside', id: it.a.id })}
                  onPointerLeave={() => setHot(null)}
                >
                  <AsideSilhouette
                    box={it.a.box}
                    previews={previews}
                    outline={faceOutline(it.a.box, previews) ?? undefined}
                    hosts={hj ? [hj] : undefined}
                    title={word}
                    className='w-full bg-bgColor'
                    style={{ height: 72 }}
                  />
                  <div className='flex flex-wrap items-center gap-2'>
                    <Text size='micro' variant='label' component='span'>
                      {word}
                    </Text>
                    <Button
                      variant='underline'
                      size='xs'
                      className={cn(
                        'ml-auto hover:text-textColor',
                        back ? 'text-textColor' : 'text-labelColor',
                      )}
                      aria-pressed={back}
                      disabled={!!session.busy || seen.committing > 0}
                      onClick={() => {
                        if (back) seen.answers.delete(it.a.id);
                        else seen.answers.set(it.a.id, 'yes');
                        bump((n) => n + 1);
                      }}
                    >
                      {back ? 'a piece ✓' : host != null ? "it's its own piece" : 'this is a piece'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };
  /** What a join did to the piece's sizes: those it opened (closed before), before / after. */
  const joinOpened = (f: PieceFamily) => {
    const cs = f.candidates.filter((c) => isExp(c.rank));
    const now = cs.filter((c) => c.outcome === 'closed').length;
    const opened = cs.filter((c) => c.mergeOpen?.headClosed).length;
    return { opened, was: now + opened, now, of: cs.length };
  };
  /** Undo a join by its joined part: the merge leaves the list, the part is left out again. */
  const undoJoin = (part: number) =>
    api.dispatch({
      type: 'piece-edits',
      edits: [
        ...inputs.edits.filter(
          (e) =>
            !(e.kind === 'merge' && e.seeds.includes(part)) &&
            !(e.kind === 'not-a-piece' && e.seed === part),
        ),
        { kind: 'not-a-piece', seed: part },
      ],
    });
  /** The quiet line's undo: every edit of the last answer, newest first. */
  const undoApplied = () => {
    const a = seen.applied;
    seen.applied = null;
    void (async () => {
      for (let k = 0; k < (a?.n ?? 1); k++) await api.editPieces('undo');
      // the set-aside quiz: back to the exact list before it, the outlines it brought back for the
      // first time left out again (those brought back before were already dropped in that list)
      const back = a?.drop ?? [];
      if (a?.restore) {
        const restore = a.restore;
        const fresh = (a.fresh ?? []).filter(
          (sd) => !restore.some((e) => e.kind === 'not-a-piece' && e.seed === sd),
        );
        await api.dispatch({
          type: 'piece-edits',
          edits: [...restore, ...fresh.map((sd): PieceEdit => ({ kind: 'not-a-piece', seed: sd }))],
        });
      }
      const again = a?.batch ?? back;
      if (again.length) {
        seen.asideDone = seen.asideDone.filter((x) => !again.includes(x));
        seen.asideSteps = seen.asideSteps
          .map((st) => st.filter((x) => !again.includes(x)))
          .filter((st) => st.length);
        seen.asideOk = false;
        bump((n) => n + 1);
      }
    })();
  };
  const answers: Answer[] = (() => {
    if (active?.kind === 'model') {
      const order = named?.pick
        ? [named.pick, ...variants.filter((v) => v !== named.pick)]
        : variants;
      return order.map((v) => ({
        label: v,
        how: 'pick the model to import',
        title:
          v === named?.pick
            ? [
                named.strong ? 'the card names it' : 'suggested by the card',
                ...named.evidence,
              ].join(' · ')
            : undefined,
        onClick: () => void api.dispatch({ type: 'variant', variant: v }),
      }));
    }
    if (active?.kind === 'aside') return []; // the one-outline quiz has its own answers
    if (active?.kind === 'sheet' && sheetQ) {
      return (
        sheetQ.kind === 'alternative'
          ? ([
              ['keep', 'keep one sheet'],
              ['union', 'keep both'],
            ] as const)
          : sheetQ.kind === 'copy'
            ? ([
                ['copy', 'keep one'],
                ['both', 'two pieces'],
              ] as const)
            : sheetQ.kind === 'empty'
              ? ([['empty', 'no piece here']] as const)
              : ([
                  ['separate', 'separate pieces'],
                  ['halves', 'one, cut apart'],
                ] as const)
      ).map(([answer, label]) => ({
        label,
        how: 'say how the sheets relate',
        onClick: () =>
          void api.dispatch({
            type: 'sheet-answer',
            key: sheetQ.key,
            answer,
            edits: sheetAnswerEdits(out.sheets, sheetQ.key, answer),
          }),
      }));
    }
    if (!activeFam || !activeCand || !notThis) return [];
    // stage 2: an open size with nothing to close — it leaves the cut, listed as absent (undo on
    // the quiet line)
    const size = sizeLabel(activeCand.rank);
    const fileKey = `${activeCand.seed}/${activeCand.rank}`;
    const notHere: Answer[] = absentActions(activeCand).map((a) =>
      a.kind === 'not-in-piece'
        ? {
            label: 'not in this piece',
            how: `say size ${size} is not in this piece`,
            title: `this piece has no size ${size}: it leaves this piece's cut and is listed as absent`,
            onClick: () => void api.editPieces(a.edit),
          }
        : fileAsk === fileKey
          ? {
              // the second press: the consequence was said on the first one
              label: `leave out ${size} on sizes →`,
              how: 'the sizes step reads the pieces again',
              title: leaveOutConsequence(size),
              pressed: true,
              onClick: () => void api.dispatch({ type: 'back', to: a.to }),
            }
          : {
              label: 'not in this file',
              how: `leave size ${size} out of the file`,
              title: leaveOutConsequence(size),
              onClick: () => setFileAsk(fileKey),
            },
    );
    switch (activeCand.outcome) {
      case 'leak':
        return [
          {
            // stage 4: the open stretch is drawn in by the operator, from one free end to the other
            label: 'draw stretch',
            how: 'click from one free end to the other',
            title: HINT.bridge,
            pressed: tool === 'bridge' && sel === activeFam.seed,
            onClick: () => arm('bridge'),
          },
          notThis,
          ...notHere,
        ];
      case 'merged':
        // the touch card draws its own answers (pictures + «isn't a piece» chips)
        return [];
      case 'tiny': {
        // 5a (b9): a sliver is not «a piece or not» — the size has no outline; say how to get one
        const inPiece = notHere.filter((a) => a.label === 'not in this piece');
        const rest = notHere.filter((a) => a.label !== 'not in this piece');
        return [
          {
            label: 'fill from another spot',
            how: 'click another spot inside the piece',
            title: 'click inside the piece: the fill starts again from there',
            pressed: tool === 'reseed' && sel === activeFam.seed,
            onClick: () => arm('reseed'),
          },
          {
            label: 'draw the missing stretch',
            how: 'click from one free end to the other',
            title: HINT.bridge,
            pressed: tool === 'bridge' && sel === activeFam.seed,
            onClick: () => arm('bridge'),
          },
          ...inPiece.map((a) => ({ ...a, label: `size ${size} is not in this piece` })),
          { ...notThis, label: 'this is not a piece' },
          ...rest,
        ];
      }
      case 'refused':
        return [
          activeCand.gradeRefusal === 'size-count'
            ? {
                label: '← sizes',
                how: 'answer the size count on sizes',
                onClick: () => void api.dispatch({ type: 'back', to: 'sizes' }),
              }
            : {
                label: 'try another spot',
                how: 'click another spot inside the piece',
                title: 'click another spot inside the piece: the sizes are read again from there',
                pressed: tool === 'reseed' && sel === activeFam.seed,
                onClick: () => arm('reseed'),
              },
          notThis,
          ...notHere,
        ];
      default:
        return [notThis, ...notHere];
    }
  })();
  /** A drawing tool is on: the banner over the sheet says what to do, in one line. */
  const selMark = sel != null ? markWord(sel) : '';
  const banner =
    tool === 'lasso'
      ? lassoJoin
        ? 'draw a loop around both parts'
        : sel != null
          ? splitRef.current?.stage === 2
            ? `now draw a loop around part ${selMark}`
            : `draw a loop around part ${selMark} only`
          : 'draw a loop'
      : tool === 'bridge'
        ? bridgeAt
          ? `click the next point · on the other free end the stretch is closed · Esc to stop`
          : 'click a free end of the open outline'
        : tool === 'reseed'
          ? `click another spot inside piece ${selMark}`
          : tool === 'seed'
            ? 'click inside the piece'
            : tool === 'wall'
              ? 'click the line the outline should follow'
              : tool === 'ignore'
                ? 'click the line to ignore'
                : tool === 'shared'
                  ? sel != null
                    ? `click the line piece ${selMark} shares with its other sizes`
                    : 'select a piece first'
                  : '';
  /** The card asks a question: what the parser is stuck on, in the operator's words. */
  const question = !active
    ? null
    : active.kind === 'touch'
      ? active.groups[0].likely.kind === 'drop'
        ? `${active.groups.length} small parts: not pieces?`
        : `${active.groups.length} places where pieces touch: one piece each?`
      : activeTouch
        ? `${activeTouch.seeds.map(nameOf).join(' and ')} touch: one piece?`
        : active.kind === 'model'
          ? 'which garment is this card?'
          : active.kind === 'aside'
            ? // 5a (b9): the set-aside quiz never holds the file — it says so
              `optional · ${asideQ}`
            : active.kind === 'sheet'
              ? sheetQ?.text ?? 'how do these sheets relate?'
              : activeCand?.outcome === 'leak'
                ? `${openPieceLabel} · size ${labelOf(activeCand.rank)} · open outline`
                : activeCand?.outcome === 'merged'
                  ? 'one piece or two parts?'
                  : activeCand?.outcome === 'tiny'
                    ? `the fill found only a sliver of ${Math.max(1, Math.round(activeCand.areaMm2 / 100))} cm², so size ${labelOf(activeCand.rank)} has no outline`
                    : 'sizes unclear — try elsewhere?';
  const qIndex = active ? checklist.findIndex(([k]) => k === active.key) : -1;
  /** A quiet «2 of 4» beside the question, only when there are several. */
  const counter = listed && qIndex >= 0 ? `${qIndex + 1} of ${checklist.length}` : null;

  // ── the garments, the tiles, what the canvas lights ──
  const garments = variants.map((v) => ({
    v,
    // a piece no garment label claims is in every garment (the garments differ by cutting lines)
    fams: families.filter((f) => {
      const sv = seedAt(f.seed)?.variant;
      return sv == null || sv === v;
    }),
  }));
  const hotGarment = hot?.kind === 'garment' ? garments.find((g) => g.v === hot.v) : undefined;
  /** The garment under the pointer: its cutting lines on the sheet, in the size on screen. */
  const hotGarmentPic = hotGarment
    ? garmentPicture(hotGarment.v, hotGarment.fams, marks, { rank, rankOfSize, own: false })
    : null;
  const hotGarmentLines = hotGarmentPic?.cutLines ?? [];
  const hotSeeds =
    hot?.kind === 'piece'
      ? new Set([hot.seed])
      : hotGarment
        ? new Set(hotGarment.fams.map((f) => f.seed))
        : null;
  /** «sizes 6–14»: the exported sizes of a piece. */
  const sizesOf = (f: PieceFamily) => {
    const r = f.candidates
      .filter((c) => isExp(c.rank))
      .map((c) => c.rank)
      .sort((a, b) => a - b);
    if (!r.length) return 'no size exported';
    return r.length === 1
      ? `size ${labelOf(r[0])}`
      : `sizes ${labelOf(r[0])}–${labelOf(r[r.length - 1])}`;
  };
  /**
   * The quiz is over: everything left keeps its current guess, and the operator has looked at the
   * outlines set aside — said to the engine (UXHOOKS `inputs.asideReviewed`: per tile sheet, the
   * digest of the set as it is AFTER the last answer's re-run, so the answer itself is not a
   * "changed set"), which drops the step's offer. The shell then moves on if nothing else is asked.
   */
  /**
   * The quiz is over (or left): its answers are sent, and only when every run of that send went
   * through is the engine told the outlines were looked at (reviewAsides). A send that failed
   * keeps every answer and asks again («couldn't apply · try again»).
   */
  const flushAsides = async () => {
    seen.asideOk = true;
    setHot(null);
    bump((n) => n + 1);
    if (await commitAsides()) return api.reviewAsides();
    seen.asideOk = false;
    bump((n) => n + 1);
    return undefined;
  };
  const quizEnd = () => {
    if (seen.committing) return;
    go(flushAsides());
  };
  applyAsides.current = quizEnd;
  // skip: every card left takes its pre-selected answer (joins yes, inside shapes part of, frames /
  // small / marks not pieces), a lone uncertain outline stays as the engine guessed; the batch goes
  // out through the same flush as the primary «apply N answers», awaited to the end
  // (after the garment: another garment is another set of outlines, the quiz starts over)
  likelyAside.current =
    asideItems.length > 0 && !modelOpen && !seen.asideOk && !seen.committing && !session.busy
      ? {
          key: 'pieces-aside',
          what: `${plural(asideItems.length, 'outline')} set aside`,
          answer: (() => {
            const n = cardsLeft.reduce(
              (k, c) =>
                k + (c.kind === 'group' ? c.items.length : likelyJoin(joinsOf(c.it)) ? 1 : 0),
              0,
            );
            return n ? `${plural(n, 'pre-selected answer')}, the rest as read` : 'left as read';
          })(),
          sig: `${asideItems.map((it) => it.a.id).join(',')}|${seen.answers.size}`,
          likely: () => {
            for (const c of cardsLeft) {
              const items = cardItems(c).filter((it) => !seen.asideDone.includes(it.a.id));
              for (const it of items) {
                const ans: AsideAnswer | null =
                  c.kind === 'group'
                    ? groupAns(c.group, it, false)
                    : likelyJoin(joinsOf(it)) && canJoin(it) && !seen.noAutoJoin.has(it.a.id)
                      ? { join: joinsOf(it)[0].seed }
                      : null;
                // a join taken back is not chosen again by the program: it stays as read
                const taken = !!ans && typeof ans === 'object' && seen.noAutoJoin.has(it.a.id);
                if (ans && !taken) seen.answers.set(it.a.id, ans);
                if (ans && !taken && typeof ans === 'object') seen.auto.add(it.a.id);
                seen.asideDone = [...seen.asideDone, it.a.id];
              }
            }
            return flushAsides();
          },
          // b9 (Leah 7 Dec): a join taken back is said in the autopilot's list, not lost with the step
          outcome: () => seen.notJoined || undefined,
        }
      : null;
  /**
   * The quiz's answers, sent once: every outline brought back in ONE batch (PROMOTE-BATCH: one
   * pieces run, undone whole on a stop or a failure), then ONE list of piece edits naming the seeds
   * it returned (the joins, the outlines left out again). An outline the batch skipped stays set
   * aside, said on the quiet line. The answers stay until all of it went through.
   */
  const commitAsides = async (): Promise<boolean> => {
    if (seen.committing) return false;
    const todo = [...seen.answers].flatMap(([id, ans]) => {
      const it = asideItems.find((x) => x.a.id === id);
      return it ? [{ it, ans }] : [];
    });
    const bring = (x: { ans: AsideAnswer }) => x.ans !== 'no';
    const promote = todo.filter((x) => bring(x) && x.it.seed == null);
    const reBring = todo
      .filter((x) => bring(x) && x.it.seed != null && !x.it.picked)
      .map((x) => x.it.seed!);
    const leave = todo
      .filter((x) => !bring(x) && x.it.seed != null && x.it.picked)
      .map((x) => x.it.seed!);
    const joins = todo.filter((x) => typeof x.ans === 'object');
    if (!promote.length && !reBring.length && !leave.length && !joins.length) {
      seen.answers = new Map();
      seen.applyFailed = false;
      return true;
    }
    seen.committing = todo.filter((x) => bring(x) || leave.includes(x.it.seed ?? -1)).length;
    seen.applyFailed = false;
    bump((n) => n + 1);
    // a send that failed half way goes on from where it stopped: the list before it is the one
    // undo goes back to, the outlines it already brought back are this send's too
    const before = seen.pendingBefore ?? seen.editsNow;
    seen.pendingBefore = before;
    const tick = () => new Promise((r) => setTimeout(r, 30));
    try {
      const skipped: { id: number; why: string }[] = [];
      if (promote.length) {
        const r = await api.promoteAsides(promote.map((x) => x.it.a.id));
        // null: the whole batch was undone (a stop or a failure) — nothing kept, ask again
        if (!r) throw new Error('the outlines could not be brought back');
        for (const x of promote) {
          const sd = r.seeds[x.it.a.id];
          if (sd == null) continue;
          seen.promoted.set(x.it.a.id, { aside: x.it.a, seed: sd });
          if (!seen.pendingFresh.includes(sd)) seen.pendingFresh = [...seen.pendingFresh, sd];
        }
        skipped.push(...r.skipped);
      }
      const gone = new Set(skipped.map((x) => x.id));
      const seedOf = (it: AsideItem) => it.seed ?? seen.promoted.get(it.a.id)?.seed ?? null;
      const now = seen.editsNow;
      const merges: PieceEdit[] = joins.flatMap((x) => {
        const sd = seedOf(x.it);
        const host = (x.ans as { join: number }).join;
        return sd == null || host < 0 ? [] : [{ kind: 'merge', seeds: [host, sd] }];
      });
      const edits: PieceEdit[] = [
        ...now.filter((e) => !(e.kind === 'not-a-piece' && reBring.includes(e.seed))),
        ...leave.map((sd): PieceEdit => ({ kind: 'not-a-piece', seed: sd })),
        ...merges,
      ];
      const same = edits.length === now.length && edits.every((e, i) => e === now[i]);
      const closedBefore = closedBySeed(seen.famsNow);
      if (!same) {
        await api.dispatch({ type: 'piece-edits', edits });
        await tick();
        if (seen.errNow) throw new Error('the pieces did not run');
      }
      // b9 (Leah 7 Dec): a join the program chose that opened closed sizes is taken back and asked
      // again — the outline goes back to where it was before this answer, the host keeps its sizes
      const hurt = joinsThatOpened(
        joins.flatMap((x) => {
          const sd = seedOf(x.it);
          return seen.auto.has(x.it.a.id) && !gone.has(x.it.a.id) && sd != null
            ? [{ host: (x.ans as { join: number }).join, part: sd }]
            : [];
        }),
        closedBefore,
        closedBySeed(seen.famsNow),
      );
      const takenBack = new Set(
        joins.filter((x) => hurt.some((h) => h.part === seedOf(x.it))).map((x) => x.it.a.id),
      );
      if (hurt.length) {
        const parts = new Set(hurt.map((h) => h.part));
        const fresh = hurt.filter((h) => seen.pendingFresh.includes(h.part));
        edits.splice(
          0,
          edits.length,
          ...edits.filter((e) => !(e.kind === 'merge' && e.seeds.some((sd) => parts.has(sd)))),
          // a promoted outline goes back out (as before the answer: not brought back), unanswered
          ...fresh.map((h): PieceEdit => ({ kind: 'not-a-piece', seed: h.part })),
        );
        await api.dispatch({ type: 'piece-edits', edits });
        await tick();
        if (seen.errNow) throw new Error('the pieces did not run');
        seen.asideDone = seen.asideDone.filter((id) => !takenBack.has(id));
        for (const id of takenBack) seen.noAutoJoin.add(id);
        seen.asideOk = false;
        seen.notJoined = hurt
          .map(
            (h) =>
              `Not joined to piece ${nameOf(h.host)}: it would open ${plural(h.opened, 'closed size')}. Decide yourself.`,
          )
          .join(' ');
      } else seen.notJoined = '';
      for (const x of joins) seen.auto.delete(x.it.a.id);
      const joined = joins.filter((x) => !gone.has(x.it.a.id) && !takenBack.has(x.it.a.id));
      const hosts = joined.map((x) => (x.ans as { join: number }).join);
      const fresh = seen.pendingFresh;
      const back =
        promote.filter((x) => !gone.has(x.it.a.id)).length + reBring.length - joined.length;
      seen.applied = {
        text: [
          joined.length
            ? `${plural(joined.length, 'outline')} joined to piece${new Set(hosts).size > 1 ? 's' : ''} ${[...new Set(hosts.map(nameOf))].join(', ')}`
            : '',
          back > 0 ? `${plural(back, 'outline')} back as pieces` : '',
          leave.length ? `${plural(leave.length, 'outline')} left out` : '',
          // the batch skipped them (read again, or the fill made no piece): still set aside
          skipped.length
            ? `${plural(skipped.length, 'outline')} stayed set aside (${skipped[0].why})`
            : '',
        ]
          .filter(Boolean)
          .join(' · '),
        n: 0,
        at: edits.length,
        restore: before,
        batch: todo.map((x) => x.it.a.id),
        fresh,
        drop: todo.filter((x) => bring(x) && !gone.has(x.it.a.id)).map((x) => x.it.a.id),
        hosts,
      };
      seen.answers = new Map();
      seen.pendingBefore = null;
      seen.pendingFresh = [];
      // a join taken back: the step stays, its question is asked again (not a failure)
      return takenBack.size === 0;
    } catch {
      seen.applyFailed = true;
      return false;
    } finally {
      seen.committing = 0;
      bump((n) => n + 1);
    }
  };
  /** One answer to the card (one outline, or a group's outlines with their likely answers). */
  const record = (xs: { it: AsideItem; ans: AsideAnswer }[]) => {
    if (!xs.length) return;
    setHot(null);
    seen.notJoined = '';
    for (const { it, ans } of xs) {
      seen.auto.delete(it.a.id);
      seen.answers.set(it.a.id, ans);
      if (!seen.asideDone.includes(it.a.id)) seen.asideDone = [...seen.asideDone, it.a.id];
    }
    seen.asideSteps = [...seen.asideSteps, xs.map((x) => x.it.a.id)];
    seen.flip = new Set();
    const done = new Set(seen.asideDone);
    if (quiz.every((x) => done.has(x.a.id))) quizEnd();
    else bump((n) => n + 1);
  };
  const quizAnswer = (piece: boolean) => {
    if (quizNow) record([{ it: quizNow, ans: piece ? 'yes' : 'no' }]);
  };
  const answerJoin = (pairs: { it: AsideItem; host: number }[]) =>
    record(pairs.map(({ it, host }) => ({ it, ans: { join: host } })));
  const answerGroup = (c: Extract<QuizCard, { kind: 'group' }>) =>
    record(
      c.items
        .filter((it) => !seen.asideDone.includes(it.a.id))
        .map((it) => ({ it, ans: groupAns(c.group, it, seen.flip.has(it.a.id)) })),
    );
  const quizBack = () => {
    const last = seen.asideSteps[seen.asideSteps.length - 1] ?? [];
    seen.asideSteps = seen.asideSteps.slice(0, -1);
    seen.asideDone = seen.asideDone.filter((x) => !last.includes(x));
    for (const id of last) seen.answers.delete(id);
    bump((n) => n + 1);
  };
  const wordOf = (a: SetAside) =>
    ASIDE_SHORT[asideKey(a) === 'size-copy?' ? 'size-copy?' : a.reason] ?? 'left out';
  const hotAside =
    hot?.kind === 'aside' ? asideItems.find((it) => it.a.id === hot.id)?.a : undefined;
  const hotFam = hot?.kind === 'piece' ? families.find((f) => f.seed === hot.seed) : undefined;
  /** The canvas pans to what a tile under the pointer shows, when it is off-screen. */
  const reveal = hotAside?.box ?? (hotFam ? cand(hotFam).bbox : null);
  /** The header: the count only when there is a list of questions. */
  const ASK_KEY: Record<Problem['kind'], string> = {
    model: 'pieces-model',
    region: 'pieces-region',
    touch: 'pieces-touch',
    sheet: 'pieces-sheet',
    aside: 'pieces-aside',
  };
  /** The quiet line of the last answer that covered several edits (or was given for you). */
  const appliedNow = seen.applied && inputs.edits.length === seen.applied.at ? seen.applied : null;
  const closed = leftClosed.closed;
  const revertClosed = closed && undoClosed(api, closed);
  const restored =
    !!seen.restoreBefore && seen.restoreBefore === api.undoBeforeInputs && api.canUndo;
  const sessionMove = api.canUndo && api.undoBeforeInputs?.edits === inputs.edits;
  const undoResult = () => {
    if (restored) {
      seen.restoreNotice = '';
      seen.restoredId = null;
      seen.restoreBefore = null;
      api.undo();
    } else if (appliedNow) undoApplied();
    else if (closed && revertClosed) {
      setLooking(null);
      setLeftOpen(closed.key);
      jump({ seed: closed.seed, rank: closed.rank });
      leftClosed.clear();
      if (closed.before.every((edit, i) => closed.after[i] === edit)) {
        redoRef.current = {
          base: closed.before,
          stack: closed.after.slice(closed.before.length).reverse(),
        };
      }
      revertClosed();
    } else if (sessionMove) api.undo();
    else if (lastEdit) {
      const prefix = inputs.edits.slice(0, -1);
      const old = redoRef.current;
      const chained =
        old &&
        old.base.length === inputs.edits.length &&
        old.base.every((e, i) => e === inputs.edits[i]);
      redoRef.current = { base: prefix, stack: [...(chained ? old.stack : []), lastEdit] };
      void api.editPieces('undo');
    } else if (api.canUndo) api.undo();
  };
  keyUndo.current = (redo) => {
    if (session.busy) return;
    const edits = inputs.edits;
    const last = edits[edits.length - 1];
    if (redo) {
      const r = redoRef.current;
      const same = !!r && r.base.length === edits.length && r.base.every((e, i) => e === edits[i]);
      const e = same ? r!.stack.pop() : undefined;
      if (!e) return;
      redoRef.current = { base: [...edits, e], stack: r!.stack };
      void api.editPieces(e);
      setHint(`Redone: ${undoWords(e, labelOf)}`);
      return;
    }
    // a line being drawn: its last point
    if (leftPanel?.kind === 'stretch' && leftPanel.mode === 'hand' && leftPanel.via.length) {
      setLeftPanel({ ...leftPanel, via: leftPanel.via.slice(0, -1) });
      setHint('Undone: the last point');
      return;
    }
    if (leftPanel?.kind === 'pen' && penLooks.length) {
      setPenLooks(penLooks.slice(0, -1));
      setHint('Undone: the last line shown');
      return;
    }
    if (tool === 'bridge' && bridgeAt) {
      // each click after the first drew a stretch to it: the point goes, and its stretch
      const drew = last?.kind === 'bridge' && last.to.x === bridgeAt.x && last.to.y === bridgeAt.y;
      if (drew) void api.editPieces('undo');
      setBridgeAt(drew ? last.from : null);
      setHint('Undone: the last point');
      return;
    }
    undoResult();
  };
  /**
   * Two pieces touch, one region: its picture (each part its own fill, the edge they share heavy),
   * the two answers as pictures, and «N isn't a piece» for every part — the likely one marked.
   */
  const renderTouch = (g: TouchGroup) => {
    const parts = touchParts(g);
    const dropSeed = g.likely.kind === 'drop' ? g.likely.seed : null;
    const lead = g.seeds[0];
    const pics = [
      {
        label: 'one piece',
        mode: 'one' as const,
        suggested: g.likely.kind === 'join',
        pressed: tool === 'lasso' && lassoJoin && sel === lead,
        title: `${g.seeds.map(nameOf).join(' and ')} are one piece`,
        onClick: () => {
          if (g.seeds.length >= 2) return answerTouch([g], () => 'join');
          // one number only: the loop round the parts to join (the banner says so)
          arm('lasso');
          setLassoJoin(true);
          setZoomTo({ seed: lead, rank: g.rank });
        },
      },
      {
        label: 'two pieces',
        mode: 'two' as const,
        suggested: false,
        pressed: tool === 'lasso' && !lassoJoin && sel === lead,
        title: `draw a loop around part ${nameOf(lead)}`,
        onClick: () => {
          arm('lasso');
          setLassoSplit(true);
          setZoomTo({ seed: lead, rank: g.rank });
        },
      },
    ];
    return (
      <div
        className='flex flex-col gap-3'
        data-touch={g.key}
        data-touch-likely={dropSeed != null ? `drop ${nameOf(dropSeed)}` : 'join'}
        data-touch-sizes={touchSizes(g).join(',')}
      >
        <TouchCrop
          region={g.outer}
          parts={parts}
          className='w-full border border-hairline bg-bgColor'
          style={{ height: 200 }}
        />
        <div className='grid grid-cols-2 gap-2'>
          {pics.map((x, i) => (
            <button
              key={x.label}
              type='button'
              {...ask(ASK_KEY.region, i === 0)}
              data-ask-hint={i === 0 ? 'one piece, or two pieces' : undefined}
              {...(x.suggested ? { 'data-ask-fix': ASK_KEY.region, 'data-suggested': 'true' } : {})}
              aria-label={x.label}
              aria-pressed={x.pressed}
              aria-busy={doing === x.label && !!session.busy}
              title={x.title}
              disabled={!!session.busy}
              onClick={() => {
                setDoing(x.label);
                x.onClick();
              }}
              className={cn(
                'flex flex-col gap-1 bg-bgColor p-2 text-left hover:border-textColor focus-visible:outline focus-visible:outline-2 focus-visible:outline-textColor disabled:cursor-default',
                x.suggested ? 'border-2 border-textColor' : 'border border-borderColor',
                x.pressed && 'bg-pageBg',
              )}
            >
              <TouchCrop
                region={g.outer}
                parts={parts}
                mode={x.mode}
                className='w-full'
                style={{ height: 96 }}
              />
              <Text size='micro' component='span'>
                {doing === x.label && session.busy ? `${x.label}…` : x.label}
              </Text>
            </button>
          ))}
        </div>
        <ChipRow>
          {g.seeds.map((s) => (
            <Chip
              key={s}
              selected={s === dropSeed}
              data-suggested={s === dropSeed ? 'true' : undefined}
              aria-label={`${nameOf(s)} isn&apos;t a piece`}
              title={`part ${nameOf(s)} is a label or a mark: drop it`}
              disabled={!!session.busy}
              onClick={() => answerTouch([g], () => s)}
            >
              {nameOf(s)} isn&apos;t a piece
            </Chip>
          ))}
        </ChipRow>
      </div>
    );
  };
  /**
   * Several regions, the same likely answer: one question, the regions small side by side. A
   * region clicked is taken off (asked apart afterwards); one click answers the rest.
   */
  const renderTouchAll = (gs: TouchGroup[]) => {
    const drop = gs[0].likely.kind === 'drop';
    return (
      <div className='flex flex-col gap-3' data-touch-all={gs.length}>
        <div className='grid grid-cols-3 gap-2'>
          {gs.map((g) => (
            <button
              key={g.key}
              type='button'
              aria-label={`${g.seeds.map(nameOf).join(' + ')}: ask apart`}
              title='ask this one apart'
              disabled={!!session.busy}
              onClick={() => {
                seen.touchOff.add(g.key);
                setHot(null);
                bump((n) => n + 1);
              }}
              onPointerEnter={() => setHot({ kind: 'piece', seed: g.seeds[0] })}
              onPointerLeave={() => setHot(null)}
              className='flex flex-col gap-1 border border-borderColor bg-bgColor p-1 text-left hover:border-textColor focus-visible:outline focus-visible:outline-2 focus-visible:outline-textColor disabled:cursor-default'
            >
              <TouchCrop
                region={g.outer}
                parts={touchParts(g)}
                className='w-full'
                style={{ height: 90 }}
              />
              <Text size='micro' component='span'>
                {g.likely.kind === 'drop'
                  ? `${nameOf(g.likely.seed)} isn't a piece`
                  : g.seeds.map(nameOf).join(' + ')}
              </Text>
            </button>
          ))}
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            {...ask(ASK_KEY.touch)}
            data-ask-hint='one click answers them all'
            {...(drop ? {} : { 'data-ask-fix': ASK_KEY.touch })}
            data-suggested='true'
            variant='secondary'
            size='sm'
            className='border-2 border-textColor'
            disabled={!!session.busy}
            onClick={() =>
              answerTouch(gs, (g) => (g.likely.kind === 'drop' ? g.likely.seed : 'join'))
            }
          >
            {`yes, all ${gs.length}`}
          </Button>
          <Button
            variant='underline'
            size='xs'
            className='text-labelColor hover:text-textColor'
            disabled={!!session.busy}
            onClick={() => {
              for (const g of gs) seen.touchOff.add(g.key);
              bump((n) => n + 1);
            }}
          >
            one by one
          </Button>
        </div>
      </div>
    );
  };

  // ── 5a: what is left, and the place window on one of them ──
  const left = piecesLeft(session);
  const shapeCount = left.filter(
    (it) => !!shapeFromPrediction(it.candidate) && !!it.candidate.gradeHint,
  ).length;
  // b9 (C): an open «left» row shows only its own actions under its card — the queue's other
  // question (another piece, another size) and the held-sizes summary wait until it is closed
  const leftItem = left.find((it) => it.key === leftOpen);
  // the piece and size being worked on: the panel's own row, else the open row
  const workItem = (leftPanel && left.find((it) => it.key === leftPanel.key)) || leftItem;
  const workPlace = rowPlace(workItem?.candidate);
  const placeAt = workPlace.places[Math.min(placeIdx, workPlace.places.length - 1)];
  const goPlace = (it: LeftItem, i: number) => {
    const at = rowPlace(it.candidate).places[i];
    setPlaceIdx(i);
    setZoomTo({ seed: it.family.seed, rank: it.candidate.rank, at });
  };
  const placeOf = (it: LeftItem) => {
    // an action of this card that did not lie says so in the card, in the step's own words
    const refused = it.candidate.placeRefused ?? [];
    const notSaved = refused.length ? (
      <span className='flex flex-col gap-0.5' data-testid='left-not-saved'>
        {refused.map((r) => (
          <Text key={r.edit} size='micro' component='p' className='font-bold text-error'>
            {`Not saved — ${r.error}`}
          </Text>
        ))}
      </span>
    ) : null;
    const where = placeWords(it);
    return notSaved || where ? (
      <>
        {notSaved}
        {where}
      </>
    ) : null;
  };
  const placeWords = (it: LeftItem) => {
    if (it.key !== workItem?.key) return null;
    const n = workPlace.places.length;
    if (n > 1)
      return (
        <Text size='micro' component='p' data-testid='left-place'>
          {`place ${Math.min(placeIdx, n - 1) + 1} of ${n} on the sheet `}
          <Button
            variant='underline'
            size='xs'
            className='inline'
            onClick={() => goPlace(it, (placeIdx + 1) % n)}
          >
            next place
          </Button>
        </Text>
      );
    if (n === 1) return null;
    return (
      <Text size='micro' variant='label' component='p' data-testid='left-place'>
        {workPlace.tried
          ? 'No single place: the outline the program tried is drawn red dashed on the sheet.'
          : 'No single place on the sheet for this size.'}
      </Text>
    );
  };
  const hideActive =
    !!leftItem &&
    !(
      active?.kind === 'region' &&
      active.seed === leftItem.family.seed &&
      active.rank === leftItem.candidate.rank
    );
  const titleOf = (seed: number) =>
    out.seeds.find((x) => x.id === seed)?.text?.text || `piece ${nameOf(seed)}`;
  // A5: a row is named by the number the sheet draws on the piece, then its own printed name
  const leftName = (seed: number) => {
    const text = out.seeds.find((x) => x.id === seed)?.text?.text;
    const mark = markOf.get(seed);
    return mark ? `piece ${mark}${text ? ` · ${text}` : ''}` : titleOf(seed);
  };
  // A5: the old question block's answers, in the row's card (leak and sliver sizes)
  const leftActions = (it: LeftItem): LeftAction[] => {
    const c = it.candidate;
    // b9, 7 Dec: «sizes drawn alike» (refused, the size not named) is the case the pen is built
    // for; a wrong size count is answered on the sizes step, not here
    const refused = c.outcome === 'refused' && c.gradeRefusal !== 'size-count';
    // b9, 7 Dec (b): a HELD size (closed, the guard holding it — palto 21/72 «runs on size 80»)
    // opens the stretch tool on the operator's word; a ready size gets no such path
    if (c.outcome === 'closed' && c.guard?.status === 'held') {
      if (!c.printedFragments?.length) return [];
      const opened = heldOpened(c, api.inputs.edits);
      return [
        {
          label: `Build size ${labelOf(c.rank)} from its found strokes`,
          testid: 'left-stretch-held',
          pressed: leftPanel?.kind === 'stretch' && leftPanel.key === it.key,
          note: 'Kept as it is until every gap is closed.',
          onClick: () => {
            jump({ seed: it.family.seed, rank: c.rank });
            if (!opened)
              void api.editPieces({ kind: 'stretch-open', seed: it.family.seed, rank: c.rank });
            setLeftPanel({ kind: 'stretch', key: it.key, gap: null, mode: 'gap', via: [] });
          },
        },
      ];
    }
    if (c.outcome !== 'leak' && c.outcome !== 'tiny' && !refused) return [];
    const seed = it.family.seed;
    const on = (t: Tool) => tool === t && sel === seed && rank === c.rank;
    const fill: LeftAction = {
      label: 'Fill from another spot',
      testid: 'left-reseed',
      pressed: on('reseed'),
      onClick: () => {
        jump({ seed, rank: c.rank });
        pickTool('reseed');
      },
    };
    const draw: LeftAction = {
      label: 'Draw the missing stretch',
      testid: 'left-bridge',
      pressed: on('bridge'),
      onClick: () => {
        // the sheet centres on the piece (where the fill got out, when known)
        jump({ seed, rank: c.rank, at: c.leakAt });
        pickTool('bridge');
      },
    };
    // stage 3 (mockup #s0, b9 7 Dec): the main action — the operator shows the size's line
    const pen: LeftAction = {
      label: `Show me the line of size ${labelOf(c.rank)}`,
      testid: 'left-pen',
      main: true,
      pressed: leftPanel?.kind === 'pen' && leftPanel.key === it.key,
      note: 'Click it on the sheet; it counts on every piece.',
      onClick: () => startPen(it),
    };
    // the stretch tool (C, owner 7 Dec): the size built from its own found strokes — the main action
    // where strokes were found; «follow this line» names a whole line the size's (set-wall); the
    // pen by look comes after them on such a sheet (owner via b9)
    const line = c.stretchLine;
    const build: LeftAction[] = line
      ? [
          {
            label: `Build size ${labelOf(c.rank)} from its found strokes`,
            testid: 'left-stretch',
            main: true,
            pressed: leftPanel?.kind === 'stretch' && leftPanel.key === it.key,
            note: plural(line.gaps.filter((g) => !g.closed).length, 'gap') + ' to close',
            onClick: () => {
              jump({ seed, rank: c.rank });
              setLeftPanel({ kind: 'stretch', key: it.key, gap: null, mode: 'gap', via: [] });
            },
          },
          {
            label: 'Follow this line',
            testid: 'left-follow',
            pressed: on('wall'),
            note: 'Click its line on this piece.',
            onClick: () => {
              jump({ seed, rank: c.rank });
              pickTool('wall');
            },
          },
        ]
      : [];
    if (line) pen.main = false;
    const outlineOf: LeftAction[] = outlineSources(it.family, c)
      .sort((a, b) => Math.abs(a.rank - c.rank) - Math.abs(b.rank - c.rank))
      .slice(0, 2)
      .map((o) => ({
        label: `Use the outline of size ${labelOf(o.rank)}`,
        testid: `left-outline-of-${labelOf(o.rank)}`,
        note: `A copy: cut exactly as size ${labelOf(o.rank)}.`,
        onClick: () => {
          jump({ seed, rank: c.rank });
          setLeftPanel({ kind: 'outline-of', key: it.key, from: o.rank });
        },
      }));
    const notIn = absentActions(c).flatMap((a) => (a.kind === 'not-in-piece' ? [a] : []))[0];
    // stage 3 (mockup #s0): the grade prediction, offered only where the repair made one
    const pred = shapeFromPrediction(c);
    const near = c.gradeHint
      ? c.gradeHint.from
          .slice()
          .sort((a, b) => Math.abs(a - c.rank) - Math.abs(b - c.rank) || a - b)[0]
      : null;
    const shape: LeftAction[] =
      pred && near != null
        ? [
            {
              label: `Take the shape from size ${labelOf(near)}`,
              testid: 'left-shape',
              note: 'Checked against the print; you confirm.',
              onClick: () => {
                jump({ seed, rank: c.rank });
                setLeftPanel({
                  kind: 'shape',
                  key: it.key,
                  pred,
                  m: measureShape(pred, inkLines(), otherOutlines(it.family, c.rank)),
                });
              },
            },
          ]
        : [];
    // b9, 7 Dec: a leak keeps no pair of free ends — no «draw the missing stretch» on it; the two
    // actions that lose a shape sit under «or» (stage 3 mockup)
    // b9 (Leah 7 Dec): a size a join opened starts with what the join did and its undo — not with
    // «use the outline of size M» on every size the join opened
    const joinUndo: LeftAction[] =
      c.mergeOpen && !(appliedNow?.hosts?.includes(it.family.seed) && joinOpened(it.family).opened)
        ? (() => {
            pen.main = false;
            for (const b of build) b.main = false;
            const { opened } = joinOpened(it.family);
            return [
              {
                label: 'Undo the join',
                testid: 'left-undo-join',
                main: true,
                note: opened
                  ? `The join opened ${plural(opened, 'closed size')}.`
                  : 'Joined with an outline that has no line in this size.',
                onClick: () => void undoJoin(c.mergeOpen!.part),
              },
            ];
          })()
        : [];
    // item 6 (coordinator, 7 Dec — palto: 9 of 13 sizes closed by shape): the neighbour size's
    // shape is the second answer when what the program proposes on its own does not close the size
    // (gaps left to the operator, or no found line); a size its proposals close keeps it folded
    const shapeSecond = shape.length > 0 && !c.mergeOpen && (!line || yourGaps(line).length > 0);
    const first = shapeSecond ? [...build, pen].filter((a) => a.main).slice(0, 1) : [];
    return [
      ...joinUndo,
      ...first,
      ...(shapeSecond ? shape : []),
      ...[...build, pen].filter((a) => !first.includes(a)),
      // a refused size has no outline to close: a drawn stretch cannot say which line is it
      ...(c.outcome === 'leak' ? [] : refused ? [fill] : [fill, draw]),
      ...(shapeSecond ? [] : shape),
      ...outlineOf,
      ...(notIn
        ? [
            {
              label: `Size ${labelOf(c.rank)} is not in this piece`,
              testid: 'left-absent',
              quiet: true,
              onClick: () => setLeftPanel({ kind: 'absent', key: it.key }),
            },
          ]
        : []),
      {
        label: 'This is not a piece',
        testid: 'left-not-piece',
        quiet: true,
        onClick: () => notAPiece(it.family),
      },
      // A8: a line every size of the piece runs on — applies to the piece, not one size
      ...(c.outcome === 'leak' || refused
        ? []
        : [
            {
              label: 'Line shared by sizes',
              testid: 'left-shared',
              pressed: tool === 'shared' && sel === seed,
              onClick: () => {
                jump({ seed, rank: c.rank });
                pickTool('shared');
              },
            },
          ]),
    ];
  };
  /** Every printed line of the sheet, as the measure of a prediction reads it (sheet mm). */
  const inkLines = () =>
    previews.map((a) => {
      const pts: PtMm[] = [];
      for (let i = 0; i + 1 < a.length; i += 2) pts.push({ x: a[i], y: a[i + 1] });
      return pts;
    });
  /** The closed outlines of the piece's other sizes: what a prediction must not run along. */
  const otherOutlines = (f: PieceFamily, rank: number) =>
    f.candidates.flatMap((x) => {
      if (x.rank === rank) return [];
      const cut = cutOf(x);
      return cut?.outcome === 'closed' && cut.outer.length > 2
        ? [{ rank: x.rank, ring: cut.outer }]
        : [];
    });
  const startPen = (it: LeftItem) => {
    jump({ seed: it.family.seed, rank: it.candidate.rank });
    pickTool('pen');
    setPenLooks([]);
    setLeftPanel({ kind: 'pen', key: it.key, seed: it.family.seed, rank: it.candidate.rank });
  };
  /** b9 (b), 7 Dec: the pen for one size on the whole sheet, from the row over «left». */
  const startSheetPen = (r: number) => {
    // palto pass, 7 Dec: the same «Show its line» again puts the pen away (it stayed on the sheet)
    if (leftPanel?.kind === 'pen' && leftPanel.key === SHEET_PEN && leftPanel.rank === r) {
      setPenLooks([]);
      setLeftPanel(null);
      pickTool('pan');
      return;
    }
    setRank(r);
    pickTool('pen');
    setPenLooks([]);
    setLeftPanel({ kind: 'pen', key: SHEET_PEN, seed: null, rank: r });
  };
  /** A click with the pen: the look under it, in both scopes — ADDED to the looks so far. */
  const clickPen = async (near: { id: ChainId; d: number }[]) => {
    if (leftPanel?.kind !== 'pen') {
      setHint('open a size in «left» and press «Show me the line» first');
      return;
    }
    const size = labelOf(leftPanel.rank);
    const q = { near, rank: leftPanel.rank, size };
    const all = await api.previewPen({ ...q, seed: null });
    if (!all || !all.chains.length) {
      setHint('no line with a pen of its own under the click — zoom in and click the line itself');
      return;
    }
    if (penLooks.some((l) => l.all.chains.includes(all.chain))) {
      setHint('this look is already lit — click a line drawn another way to add it');
      return;
    }
    const piece =
      leftPanel.seed == null ? null : await api.previewPen({ ...q, seed: leftPanel.seed });
    setPenLooks([...penLooks, { all, piece }]);
    setHint(`${plural(all.chains.length, 'line')} lit — see what they give size ${size}`);
  };
  /** The union of the looks in one scope: each line once. */
  const penUnion = (pick: (l: { all: PenOut; piece: PenOut | null }) => PenOut | null) => {
    const byId = new Map<number, { mm: number; row: string; key: string; sheet: number }>();
    const pieces = new Set<number>();
    const reopen = new Map<string, { seed: number; rank: number }>();
    let mode: PenLook['mode'] = 'dash';
    for (const l of penLooks) {
      const o = pick(l);
      if (!o) continue;
      if (o.mode === 'rhythm') mode = 'rhythm';
      o.chains.forEach((id, i) =>
        byId.set(id, { mm: o.lens[i], row: o.rowOf[i], key: o.keyOf[i], sheet: o.sheet }),
      );
      o.pieces.forEach((x) => pieces.add(x));
      o.reopen.forEach((x) => reopen.set(`${x.seed}:${x.rank}`, x));
    }
    const rows = new Map<string, { n: number; mm: number }>();
    for (const v of byId.values()) {
      const r = rows.get(v.row) ?? { n: 0, mm: 0 };
      r.n++;
      r.mm += v.mm;
      rows.set(v.row, r);
    }
    const look: PenLook = {
      mode,
      chains: [...byId.keys()],
      lengthMm: [...byId.values()].reduce((a, v) => a + v.mm, 0),
      rows: [...rows].map(([row, r]) => ({ row, ...r })),
      pieces: [...pieces],
      reopen: [...reopen.values()],
    };
    return { look, byId };
  };
  const savePen = (scope: 'all' | 'piece', it: LeftItem | null) => {
    if (leftPanel?.kind !== 'pen' || (scope === 'piece' && !it)) return;
    const rank = leftPanel.rank;
    const size = labelOf(rank);
    const { look, byId } = penUnion((l) => (scope === 'all' ? l.all : l.piece));
    // a dash for the whole sheet is a legend key (read at assemble); the rest is a line answer
    const keyed = penLooks.flatMap((l) => {
      const o = scope === 'all' ? l.all : l.piece;
      return o && !(scope === 'all' && o.mode === 'dash' && o.pen)
        ? o.keyOf.map((k) => ({ k, s: o.sheet }))
        : [];
    });
    const sheets = [...new Set(keyed.map((x) => x.s))];
    const assign = sheets.map((sheet) => ({
      sheet,
      keys: [...new Set(keyed.filter((x) => x.s === sheet).map((x) => x.k))],
      to: { rank },
    }));
    const pens =
      scope === 'all'
        ? penLooks.flatMap((l) => (l.all.mode === 'dash' && l.all.pen ? [l.all.pen] : []))
        : [];
    if (!byId.size) return;
    setPenLooks([]);
    setLeftPanel(null);
    pickTool('pan');
    void api.dispatch({
      type: 'size-pen',
      pen: {
        size,
        by: 'operator',
        mode: look.mode,
        scope,
        ...(scope === 'piece' && it
          ? { piece: titleOf(it.family.seed), seed: it.family.seed }
          : {}),
        rank,
        lines: byId.size,
        lengthMm: look.lengthMm,
        ...(assign.length ? { assign } : {}),
        ...(pens.length ? { pens } : {}),
      },
    });
  };
  // b9 (b), 7 Dec: closed outlines the outline check could not hold against their own print — the
  // sheet gives no line of that size to check them by (`guard/index.ts`: no ink for the size).
  // Owner, 7 Dec: they stop the step until a pen judges them or the operator confirms «as drawn».
  const unchecked = new Map<number, Set<number>>();
  const asDrawn = new Map<number, Set<number>>();
  // 6f, 7 Dec: as-drawn pieces the operator had closed another way keep that outline (display only)
  const asDrawnKept = new Map<number, Set<number>>();
  for (const f of families)
    for (const c of f.candidates)
      if (isUnchecked(c)) {
        const m = c.operatorAsDrawn ? asDrawn : unchecked;
        m.set(c.rank, (m.get(c.rank) ?? new Set()).add(f.seed));
        if (c.operatorAsDrawn && (c.operatorShape || c.operatorLine))
          asDrawnKept.set(c.rank, (asDrawnKept.get(c.rank) ?? new Set()).add(f.seed));
      }
  /** The pen's panel: one size, from a «left» row (`it`) or for the whole sheet (null). */
  const penPanel = (r: number, it: LeftItem | null) => {
    const busy = !!api.session.busy;
    const size = labelOf(r);
    const cancel = () => {
      setPenLooks([]);
      setLeftPanel(null);
      pickTool('pan');
    };
    if (!penLooks.length)
      return (
        <span className='flex flex-col gap-1' data-testid='left-pen-panel'>
          <GroupLabel>{`the line of size ${size}`}</GroupLabel>
          <Text size='micro' component='p'>
            {`Click one line of size ${size} on the sheet. Nothing changes until you save.`}
          </Text>
          <Button variant='underline' size='sm' data-testid='pen-cancel' onClick={cancel}>
            Cancel
          </Button>
        </span>
      );
    return (
      <PenChoice
        size={size}
        looks={penLooks.map((l) => penUnion(() => l.all).look)}
        all={penUnion((l) => l.all).look}
        piece={it ? penUnion((l) => l.piece).look : undefined}
        dropped={answersDroppedByRescope(api.inputs)}
        labelOf={labelOf}
        pieceName={titleOf}
        busy={busy}
        onSaveAll={() => savePen('all', it)}
        onSavePiece={it ? () => savePen('piece', it) : undefined}
        onAgain={() => {
          setPenLooks([]);
          setHint(`click another line of size ${size}`);
        }}
        onCancel={cancel}
      />
    );
  };
  const panelOf = (it: LeftItem) => {
    if (!leftPanel || leftPanel.key !== it.key) return null;
    const c = it.candidate;
    const busy = !!api.session.busy;
    if (leftPanel.kind === 'pen') return penPanel(c.rank, it);
    if (leftPanel.kind === 'stretch') {
      const line = c.stretchLine;
      if (!line) return null;
      return (
        <StretchChoice
          size={labelOf(c.rank)}
          line={line}
          panel={leftPanel}
          labelOf={labelOf}
          busy={busy}
          onPanel={setLeftPanel}
          onEdit={(e) => {
            // a stretch laid: back to the list of gaps, the next one is the operator's to open
            if (!Array.isArray(e) || e.length) void api.editPieces(e);
            setLeftPanel({ ...leftPanel, gap: null, mode: 'gap', via: [], clicked: undefined });
          }}
          onShowGap={(g) => jump({ seed: it.family.seed, rank: c.rank, at: g.from })}
          onShowAt={(at) => jump({ seed: it.family.seed, rank: c.rank, at })}
          onFollow={() => {
            jump({ seed: it.family.seed, rank: c.rank });
            pickTool('wall');
          }}
          onCancel={() => setLeftPanel(null)}
        />
      );
    }
    if (leftPanel.kind === 'outline-of') {
      const from = it.family.candidates.find((x) => x.rank === leftPanel.from);
      if (!from) return null;
      const got = outlineOfMeasure(c, from);
      return (
        <OutlineOfChoice
          size={labelOf(c.rank)}
          from={labelOf(from.rank)}
          foundMm={got.foundMm}
          meanMm={got.meanMm}
          busy={busy}
          onUse={() => {
            setLeftPanel(null);
            void api.editPieces({
              kind: 'outline-of',
              seed: it.family.seed,
              rank: c.rank,
              from: from.rank,
            });
          }}
          onStretch={
            c.stretchLine
              ? () =>
                  setLeftPanel({ kind: 'stretch', key: it.key, gap: null, mode: 'gap', via: [] })
              : undefined
          }
          onCancel={() => setLeftPanel(null)}
        />
      );
    }
    if (leftPanel.kind === 'absent') {
      const notIn = absentActions(c).flatMap((a) => (a.kind === 'not-in-piece' ? [a] : []))[0];
      return (
        <AbsentConfirm
          size={labelOf(c.rank)}
          piece={titleOf(it.family.seed)}
          others={it.family.candidates.filter((x) => x.rank !== c.rank).map((x) => labelOf(x.rank))}
          busy={busy}
          onYes={() => {
            setLeftPanel(null);
            if (notIn) void api.editPieces(notIn.edit);
          }}
          onBack={() => setLeftPanel(null)}
        />
      );
    }
    const hint = c.gradeHint!;
    const near = hint.from
      .slice()
      .sort((a, b) => Math.abs(a - c.rank) - Math.abs(b - c.rank) || a - b)[0];
    return (
      <ShapeChoice
        size={labelOf(c.rank)}
        from={labelOf(near)}
        busy={busy}
        onUse={() => {
          const e = shapeFromEdit(c, leftPanel.m);
          setLeftPanel(null);
          if (e) {
            void api.editPieces(e);
          }
        }}
        onCancel={() => setLeftPanel(null)}
      />
    );
  };
  // A1: while the «left» list is there, a question about one of its pieces is answered in its card
  const askInLeft =
    left.length > 0 &&
    active?.kind === 'region' &&
    !activeTouch &&
    left.some((it) => it.family.seed === active.seed);
  const joinAlert = appliedNow?.hosts?.some((id) =>
    families.some((f) => f.seed === id && joinOpened(f).opened),
  );
  const pendingCheck = closed && reviewSizes.some((it) => it.key === closed.key);
  const editedSize =
    lastEdit?.kind === 'corner' && seen.savedPlace?.edit === lastEdit
      ? families
          .find((f) => f.seed === lastEdit.seed)
          ?.candidates.find((c) => c.rank === lastEdit.rank)
      : undefined;
  const resultText = restored
    ? seen.restoreNotice
    : seen.savedPlace &&
        editedSize &&
        !session.busy &&
        placeEditApplied(editedSize, lastEdit, inputs.edits.length - 1)
      ? seen.savedPlace.message
      : appliedNow
        ? appliedNow.text
        : closed && revertClosed
          ? `${closed.after.at(-1)?.kind === 'accept-outline' ? 'Accepted:' : 'Outline closed ·'} ${leftName(closed.seed)} · size ${labelOf(closed.rank)}${pendingCheck ? ' · review pending' : ''}`
          : savedOutline
            ? `Outline saved · size ${savedOutline.size}`
            : sessionMove
              ? 'Last change on Pieces'
              : lastEdit
                ? undoWords(lastEdit, labelOf)
                : api.canUndo
                  ? 'Last change on Pieces'
                  : '';
  const statusLine = (
    <div className='flex flex-col gap-1 empty:hidden' aria-live='polite'>
      {seen.notJoined && (
        <Text
          component='p'
          size='micro'
          className='text-error'
          role='alert'
          data-testid='not-joined'
        >
          {seen.notJoined}
        </Text>
      )}
      {resultText && (
        <AnswerStatus className='pieces-panel-result'>
          {joinAlert && appliedNow?.hosts ? (
            <JoinOpenedNote
              families={families.filter((f) => appliedNow.hosts!.includes(f.seed))}
              of={joinOpened}
              nameOf={nameOf}
            />
          ) : (
            <Text size='micro' component='span'>
              {resultText}
            </Text>
          )}
          <Button
            variant='underline'
            size='xs'
            disabled={!!session.busy}
            title={editsLine}
            onClick={undoResult}
            data-testid='pieces-undo'
          >
            {joinAlert ? 'Undo the join' : 'Undo'} <kbd>⌘Z</kbd>
          </Button>
        </AnswerStatus>
      )}
      {typeof hint === 'string' && (
        <Text component='p' size='micro'>
          {hint}
        </Text>
      )}
      {seen.restoreNotice && !restored && !seen.restoreNotice.endsWith('restored as a piece.') && (
        <Text component='p' size='micro' role='alert'>
          {seen.restoreNotice}
        </Text>
      )}
    </div>
  );
  const decisions = writtenRows({
    edits: inputs.edits,
    // item 6: a size written as drawn is a row of «tell the sizes apart», with its undo
    asDrawn,
    keptBy: asDrawnKept,
    labelOf,
    nameOf,
    undoAsDrawn: (r) => void api.editPieces({ kind: 'as-drawn', rank: r, on: false }),
    // the last answer is the plain undo (its journal line); an earlier one is taken out
    undoEdit: (e) =>
      inputs.edits.at(-1) === e
        ? void api.editPieces('undo')
        : void api.dispatch({
            type: 'piece-edits',
            edits: inputs.edits.filter((x) => x !== e),
          }),
  });
  for (const [i, e] of inputs.edits.entries()) {
    if (
      e.kind === 'as-drawn' ||
      e.kind === 'shape-from' ||
      (e.kind === 'outline-of' && e.from != null)
    )
      continue;
    const scoped = 'seed' in e && e.seed != null;
    const later = inputs.edits.slice(i + 1);
    const independent =
      scoped &&
      later.every((other) => 'seed' in other && other.seed != null && other.seed !== e.seed);
    const removable = independent || e === lastEdit;
    decisions.push({
      key: `edit-${i}`,
      text: [scoped ? leftName(e.seed!) : '', undoWords(e, labelOf)].filter(Boolean).join(' · '),
      testid: 'recorded-decision',
      undoTestid: 'undo-recorded-decision',
      undo: removable
        ? () => {
            if (e === lastEdit && appliedNow) undoApplied();
            else if (e === lastEdit) void api.editPieces('undo');
            else
              void api.dispatch({
                type: 'piece-edits',
                edits: inputs.edits.filter((_, idx) => idx !== i),
              });
          }
        : undefined,
    });
  }
  for (const seed of inputs.clickSeeds) {
    if (seed.aside == null) continue;
    decisions.push({
      key: `restore-${seed.id}`,
      text: `Outline ${seed.aside} restored as a piece`,
      testid: 'restore-decision',
      undoTestid: 'undo-restored-outline',
      undo: restored && seen.restoredId === seed.aside ? undoResult : undefined,
    });
  }
  const lookingAt = looking
    ? left.find((it) => it.key === looking) ?? reviewSizes.find((it) => it.key === looking)
    : undefined;
  const questions = openProblems.filter(
    (p) => p.kind !== 'region' || !!p.group || !left.some((it) => it.family.seed === p.seed),
  );
  const finished =
    families.length > 0 &&
    !left.length &&
    !reviewSizes.length &&
    !openProblems.length &&
    !unchecked.size &&
    !session.busy;

  const showPicked = selected && selClosed && pickedPiece === selected.seed;
  const review =
    !showPicked && !left.length && !questions.length && reviewSizes.length
      ? reviewSizes.find((item) => item.family.seed === sel && item.candidate.rank === rank) ??
        reviewSizes[0]
      : undefined;

  if (targetWindow && target && selected && selectedSize) {
    const place = targetPlace(
      target,
      selected,
      selectedSize,
      titleOf(selected.seed),
      labelOf(rank),
    );
    if (place)
      return (
        <PiecesPlaceWindow
          api={api}
          item={{ family: selected, candidate: selectedSize, key: place.key }}
          name={place.piece}
          size={place.size}
          statusLine={statusLine}
          onSaveLine={(edit, message) => {
            seen.savedPlace = { edit, message };
            bump((n) => n + 1);
          }}
          initialPlace={place}
          onBack={() => setTargetWindow(false)}
        />
      );
  }
  if (lookingAt)
    return (
      <PiecesPlaceWindow
        statusLine={statusLine}
        onSaveLine={(edit, message) => {
          seen.savedPlace = { edit, message };
          bump((n) => n + 1);
        }}
        key={lookingAt.key}
        api={api}
        item={lookingAt}
        initialIndex={workItem?.key === lookingAt.key ? placeIdx : 0}
        name={titleOf(lookingAt.family.seed)}
        size={labelOf(lookingAt.candidate.rank)}
        onBack={() => setLooking(null)}
      />
    );

  // the stretch tool: the found line of the size whose panel is open, and the line its gap shows now
  const stretchItem =
    leftPanel?.kind === 'stretch' ? left.find((x) => x.key === leftPanel.key) : undefined;
  const stretchLine = stretchItem?.candidate.stretchLine;
  const stretchShown =
    stretchLine && leftPanel?.kind === 'stretch'
      ? stretchPreview(stretchLine, leftPanel)
      : undefined;
  const stretchPicking =
    leftPanel?.kind === 'stretch' &&
    ((leftPanel.gap != null && (leftPanel.mode === 'print' || leftPanel.mode === 'hand')) ||
      (leftPanel.gap == null && leftPanel.mode === 'out'));

  return (
    <SplitStage
      stackOnNarrow
      canvas={
        <Panel
          title='pieces on the sheet'
          aside={
            // the operator's own tools: an answer still starts the tool it needs; 5a (b9) every
            // tool in one row, nothing behind «more tools»
            <span className='flex flex-wrap items-center gap-1' data-testid='pieces-tools'>
              <Button
                size='xs'
                variant='underline'
                aria-pressed={showExcluded}
                onClick={() => {
                  setShowExcluded(!showExcluded);
                  pickTool('pan');
                }}
              >
                {showExcluded ? 'Hide excluded outlines' : 'Show excluded outlines'}
              </Button>
              {TOOLS.map(([t, word, title]) => (
                <Chip
                  quiet
                  key={t}
                  selected={tool === t}
                  pressed={tool === t}
                  onClick={() => pickTool(t)}
                  title={t === 'pan' ? HINT.pan : title}
                >
                  {word}
                </Chip>
              ))}
            </span>
          }
          bodyClassName='p-0 flex flex-col'
        >
          {(tool === 'wall' || tool === 'bridge') && (
            <ChipRow>
              <Chip
                selected={!allSizes}
                pressed={!allSizes}
                onClick={() => setAllSizes(false)}
                title={
                  tool === 'bridge'
                    ? 'the stretch is missing in this size only'
                    : 'the line bounds this size only'
                }
              >
                size {labelOf(rank)}
              </Chip>
              <Chip
                selected={allSizes}
                pressed={allSizes}
                onClick={() => setAllSizes(true)}
                title={
                  tool === 'bridge'
                    ? 'the stretch is missing in a line every size shares'
                    : 'the line bounds every size'
                }
              >
                all sizes
              </Chip>
            </ChipRow>
          )}
          {/* while an answer is drawn on the sheet, the sheet is where the coach points */}
          <div
            className='relative min-h-0 flex-1'
            data-ask-zone={tool !== 'pan' ? '' : undefined}
            data-ask-label={tool !== 'pan' ? banner : undefined}
          >
            {/* B3: which size the sheet shows, from the start (the tool banner takes the spot) */}
            {tool === 'pan' && runSizes.length > 0 && (
              <div
                className='pointer-events-none absolute left-2 top-2 z-10 border border-borderColor bg-bgColor px-2 py-1 text-micro'
                data-testid='flat-size'
              >
                {`size ${labelOf(rank)}`}
              </div>
            )}
            {/* a drawing tool is only ever started by an answer: the sheet says what to do */}
            {tool !== 'pan' && (
              <div
                className='absolute inset-x-2 top-2 z-10 flex items-center gap-3 px-3 py-2 text-micro text-bgColor'
                style={{ background: SHEET_INK.blue }}
              >
                {/* (iii) the confirm sits on the sheet, not in the side panel: an open question
                    owns the panel, and the lit line would wait for a button nobody sees */}
                {tool === 'shared' && sharedPending ? (
                  <span
                    data-shared-confirm
                    className='flex min-w-0 flex-1 flex-wrap items-center gap-3'
                  >
                    <span>
                      {`one straight line · ${plural(sharedPending.chains.length, 'piece')} lit`}
                    </span>
                    <Button
                      variant='underlineReverse'
                      size='xs'
                      disabled={!!session.busy}
                      onClick={() => void confirmShared()}
                      className='h-auto px-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-bgColor'
                    >
                      declare shared by all sizes
                    </Button>
                    <Button
                      variant='underlineReverse'
                      size='xs'
                      onClick={() => setSharedPending(null)}
                      className='h-auto px-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-bgColor'
                    >
                      cancel
                    </Button>
                  </span>
                ) : (
                  <span className='min-w-0 flex-1' data-shared-refused={sharedRefused || undefined}>
                    {tool === 'shared' && sharedRefused ? SHARED_NOT_STRAIGHT : banner}
                  </span>
                )}
                <Button
                  variant='underlineReverse'
                  size='xs'
                  onClick={() => pickTool('pan')}
                  className='h-auto shrink-0 px-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-bgColor'
                >
                  cancel · esc
                </Button>
              </div>
            )}
            {brokenShared.length > 0 && (
              <div
                data-shared-stale
                className='absolute inset-x-2 bottom-2 z-10 flex flex-col gap-1 px-3 py-2 text-micro text-bgColor'
                style={{ background: SHEET_INK.red }}
              >
                {brokenShared.map(({ e, why }) => (
                  <span key={`${e.seed}|${e.keys.join('|')}`} className='flex flex-wrap gap-3'>
                    <span className='min-w-0 flex-1'>
                      {`piece ${nameOf(e.seed)} · shared line: ${why} — the piece is measured on its own lines there`}
                    </span>
                    <Button
                      variant='underlineReverse'
                      size='xs'
                      onClick={() => setSel(e.seed)}
                      className='h-auto px-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-bgColor'
                    >
                      show piece
                    </Button>
                    <Button
                      variant='underlineReverse'
                      size='xs'
                      disabled={!!session.busy}
                      onClick={() => void setEdits(inputs.edits.filter((x) => x !== e))}
                      className='h-auto px-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-bgColor'
                    >
                      remove answer
                    </Button>
                  </span>
                ))}
              </div>
            )}
            <SheetViewport
              bbox={session.sheet.sheet.bbox}
              focus={cardBox ?? zoomBox}
              reveal={reveal}
              tool={
                stretchPicking
                  ? 'point'
                  : tool === 'pan'
                    ? 'pan'
                    : tool === 'lasso'
                      ? 'lasso'
                      : 'point'
              }
              onPick={(k) => {
                const hit = k?.startsWith('aside:')
                  ? asides.find((a) => a.id === Number(k.slice(6)))
                  : null;
                setZoomToAside(false);
                setAsideAt(hit ?? null);
                if (hit) {
                  setSel(null);
                  return;
                }
                setPickedPiece(k ? Number(k) : null);
                setSel(k ? Number(k) : null);
                if (k) setLeftOpen(null);
                // a region with a question picked on the sheet becomes the card's question
                const n = k ? Number(k) : null;
                const pk =
                  n == null
                    ? undefined
                    : openProblems.find((p) =>
                        p.kind === 'region'
                          ? p.seed === n || !!p.group?.seeds.includes(n)
                          : p.kind === 'touch' && p.groups.some((g) => g.seeds.includes(n)),
                      );
                if (pk) setActiveKey(pk.key);
              }}
              onPoint={(pt) => {
                if (stretchPicking && stretchLine && leftPanel?.kind === 'stretch') {
                  if (leftPanel.mode === 'out') {
                    // «remove a stroke from the line»: the found stroke under the click
                    const hit = strokeAt(stretchLine, pt, Math.max(1.5, unitRef.current * 8));
                    if (!hit) {
                      setLeftPanel({
                        ...leftPanel,
                        clicked: {
                          error:
                            stretchLine.strokes.length < 2
                              ? 'The line has one stroke left: nothing to stand on without it.'
                              : 'No stroke of this line under the click — click on the stroke itself.',
                        },
                      });
                      return;
                    }
                    void api.editPieces(strokeOutEdit(stretchLine, hit.key));
                    setLeftPanel({ ...leftPanel, mode: 'gap', clicked: undefined });
                    return;
                  }
                  const gap = stretchLine.gaps.find((g) => g.i === leftPanel.gap);
                  if (!gap) return;
                  if (leftPanel.mode === 'hand') {
                    setLeftPanel({ ...leftPanel, via: [...leftPanel.via, pt] });
                    return;
                  }
                  const hit = nearestLine(
                    previews,
                    pt,
                    Math.max(1.5, unitRef.current * 8),
                    ignored,
                  );
                  if (!hit) {
                    setLeftPanel({
                      ...leftPanel,
                      clicked: {
                        error: 'No printed line under the click — click on the stroke itself.',
                      },
                    });
                    return;
                  }
                  const a = previews[hit.id];
                  const pts: PtMm[] = [];
                  for (let i = 0; i + 1 < a.length; i += 2) pts.push({ x: a[i], y: a[i + 1] });
                  const got = clickedStretch(stretchLine, gap, { id: hit.id, pts });
                  setLeftPanel({
                    ...leftPanel,
                    clicked:
                      'error' in got ? { error: got.error } : { pts: got.pts, chain: hit.id },
                  });
                  return;
                }
                if (tool === 'bridge') {
                  // each click lands on the drawing like the worker will (snapBridge) and draws on
                  // from the last one: two clicks bridge a gap, more draw the missing stretch
                  const to = landOn(previews, pt, ignored);
                  if (bridgeAt && Math.hypot(to.x - bridgeAt.x, to.y - bridgeAt.y) >= 0.05) {
                    void api.editPieces({
                      kind: 'bridge',
                      seed: sel,
                      rank: allSizes ? null : rank,
                      from: bridgeAt,
                      to,
                    });
                    setHint(
                      `stretch drawn in ${allSizes ? 'every size' : `size ${labelOf(rank)}`}, marked as drawn in — the fill runs again`,
                    );
                    setBridgeRing(null);
                    if (rank != null && sel != null)
                      setBridgeSent({ seed: sel, rank, from: bridgeAt, to });
                  }
                  setBridgeAt(to);
                  return;
                }
                if (tool === 'wall') {
                  const hit = nearestLine(previews, pt, Math.max(1.5, unitRef.current * 8));
                  if (!hit) {
                    setHint('no line under the click — zoom in and click on the line itself');
                    return;
                  }
                  if (
                    growth &&
                    target?.seed === sel &&
                    !allSizes &&
                    selectedSize?.walls.includes(hit.id) &&
                    !ignored.has(hit.id)
                  ) {
                    setHint(`Size ${labelOf(rank)} already follows this printed line.`);
                    return;
                  }
                  void api.editPieces({
                    kind: 'set-wall',
                    chain: hit.id,
                    rank: allSizes ? null : rank,
                  });
                  setHint(
                    `line used as an outline in ${allSizes ? 'every size' : `size ${labelOf(rank)}`} — the pieces it touches are filled again`,
                  );
                  return;
                }
                if (tool === 'ignore') {
                  const hit = nearestLine(
                    previews,
                    pt,
                    Math.max(1.5, unitRef.current * 8),
                    ignored,
                  );
                  if (!hit) {
                    setHint('no line under the click — zoom in and click on the line itself');
                    return;
                  }
                  void api.editPieces({ kind: 'ignore-line', chain: hit.id });
                  setHint(
                    'line ignored — no wall, no drill or internal line of any piece, not in the DXF',
                  );
                  return;
                }
                if (tool === 'shared') {
                  if (!selected) {
                    setHint('select the piece first, then click the line its sizes share');
                    return;
                  }
                  const near = linesNear(previews, pt, Math.max(1.5, unitRef.current * 8));
                  if (!near.length) {
                    setHint('no line under the click — zoom in and click on the line itself');
                    return;
                  }
                  void clickShared(selected, near);
                  return;
                }
                if (tool === 'pen') {
                  const near = linesNear(previews, pt, Math.max(1.5, unitRef.current * 8));
                  if (!near.length) {
                    setHint('no line under the click — zoom in and click on the line itself');
                    return;
                  }
                  void clickPen(near);
                  return;
                }
                if (tool === 'seed') {
                  void api.addSeed(pt).then((id) => id != null && setSel(id));
                  setHint('piece added — its outline is read from the click');
                } else if (tool === 'reseed' && sel != null) {
                  void api.editPieces({ kind: 'reseed', seed: sel, at: pt });
                  setTool('pan');
                }
              }}
              onLasso={onLasso}
            >
              {({ unit, box }) => (
                <>
                  {(unitRef.current = unit) && null}
                  <g
                    fill='none'
                    stroke={SHEET_INK.source}
                    strokeWidth={unit * 0.6}
                    pointerEvents='none'
                  >
                    {previews.map((a, i) =>
                      a.length < 4 || ignored.has(i) || frames.has(i) ? null : (
                        <polyline key={i} points={f32Attr(a)} />
                      ),
                    )}
                  </g>
                  <g
                    fill='none'
                    stroke={SHEET_INK.red}
                    strokeWidth={unit * 1}
                    strokeDasharray={`${unit * 3} ${unit * 3}`}
                    pointerEvents='none'
                  >
                    {[...ignored].map((i) =>
                      previews[i] ? <polyline key={`x${i}`} points={f32Attr(previews[i])} /> : null,
                    )}
                  </g>
                  {penLooks.length > 0 && (
                    // stage 3 (#a2): the lines that would go to the size, lit; this piece's thicker
                    <g fill='none' pointerEvents='none' data-testid='pen-preview'>
                      {penLooks.flatMap((l, k) =>
                        l.all.chains.map((id) =>
                          previews[id] ? (
                            <polyline
                              key={`p${k}-${id}`}
                              points={f32Attr(previews[id])}
                              stroke={SHEET_INK.blue}
                              strokeWidth={unit * (l.piece?.chains.includes(id) ? 3 : 1.8)}
                              strokeOpacity={0.8}
                            />
                          ) : null,
                        ),
                      )}
                    </g>
                  )}
                  {leftPanel?.kind === 'shape' && (
                    <g fill='none' pointerEvents='none' data-testid='shape-preview'>
                      <polygon
                        points={ptsAttr(leftPanel.pred)}
                        stroke={SHEET_INK.blue}
                        strokeWidth={unit * 1.5}
                      />
                    </g>
                  )}
                  {stretchLine && leftPanel?.kind === 'stretch' && (
                    // the stretch tool: the size's found strokes green, the program's joins across the
                    // dash blanks blue, the gap ends as circles, the outline it is laid along grey
                    // dashed; the open gap's line thick blue, closed ones blue
                    <g fill='none' pointerEvents='none' data-testid='stretch-preview'>
                      <polygon
                        points={ptsAttr(stretchLine.template.ring)}
                        stroke={SHEET_INK.mut}
                        strokeWidth={unit * 1}
                        strokeDasharray={`${unit * 3} ${unit * 3}`}
                      />
                      {stretchLine.runs.map((r, i) => (
                        <polyline
                          key={`r${i}`}
                          points={ptsAttr(r)}
                          stroke={SHEET_INK.green}
                          strokeWidth={unit * 2.5}
                        />
                      ))}
                      {stretchLine.joins.map((j, i) => (
                        <polyline
                          key={`j${i}`}
                          points={ptsAttr(j)}
                          stroke={SHEET_INK.blue}
                          strokeWidth={unit * 2.5}
                        />
                      ))}
                      {stretchLine.gaps.map((g) =>
                        g.closed ? (
                          <polyline
                            key={`c${g.i}`}
                            points={ptsAttr(g.closed.pts)}
                            stroke={SHEET_INK.blue}
                            strokeWidth={unit * 2.5}
                          />
                        ) : g.proposal && !g.proposal.foreign && leftPanel.gap !== g.i ? (
                          <polyline
                            key={`p${g.i}`}
                            points={ptsAttr(g.proposal.pts)}
                            stroke={SHEET_INK.blue}
                            strokeWidth={unit * 1.5}
                            strokeDasharray={`${unit * 2} ${unit * 2}`}
                          />
                        ) : null,
                      )}
                      {stretchShown && (
                        <polyline
                          points={ptsAttr(stretchShown)}
                          stroke={SHEET_INK.blue}
                          strokeWidth={unit * 4}
                          strokeOpacity={0.8}
                        />
                      )}
                      {/* owner, 7 Dec: each gap left to the operator is a place on the sheet —
                          a red ring and its number; the program's proposals are the dashed blue */}
                      {yourGaps(stretchLine).map((g, k) => {
                        // coordinator, 7 Dec: a gap is its two ends (rings of the place's
                        // size, whatever the gap's length) and a thin dashed chord between them;
                        // the open one heavier; its number at the first end
                        const on = leftPanel.gap === g.i;
                        const w = unit * (on ? 2.2 : 1.2);
                        const at = g.from;
                        return (
                          <g key={`yg${g.i}`} data-testid='sheet-gap' stroke={SHEET_INK.red}>
                            <line
                              x1={g.from.x}
                              y1={vy(g.from.y)}
                              x2={g.to.x}
                              y2={vy(g.to.y)}
                              strokeWidth={w * 0.7}
                              strokeDasharray={`${unit * 4} ${unit * 3}`}
                            />
                            {[g.from, g.to].map((p, e) => (
                              <circle
                                key={e}
                                cx={p.x}
                                cy={vy(p.y)}
                                r={unit * (on ? 7 : 5)}
                                strokeWidth={w}
                              />
                            ))}
                            <text
                              x={at.x + unit * 9}
                              y={vy(at.y) - unit * 6}
                              fill={SHEET_INK.red}
                              stroke='none'
                              fontSize={unit * 12}
                            >
                              {k + 1}
                            </text>
                          </g>
                        );
                      })}
                      {leftPanel.mode === 'hand' &&
                        leftPanel.via.map((p, i) => (
                          <rect
                            key={`v${i}`}
                            x={p.x - unit * 3}
                            y={vy(p.y) - unit * 3}
                            width={unit * 6}
                            height={unit * 6}
                            fill={SHEET_INK.blue}
                          />
                        ))}
                    </g>
                  )}
                  <g
                    fill='none'
                    stroke={SHEET_INK.green}
                    strokeWidth={unit * 2}
                    pointerEvents='none'
                  >
                    {[...sharedLit].map((i) =>
                      previews[i] ? <polyline key={`s${i}`} points={f32Attr(previews[i])} /> : null,
                    )}
                  </g>
                  {tool === 'shared' && sharedPending && (
                    <g
                      fill='none'
                      stroke={SHEET_INK.green}
                      strokeWidth={unit * 3}
                      strokeDasharray={`${unit * 4} ${unit * 2}`}
                      pointerEvents='none'
                      data-shared-pending={sharedPending.chains.length}
                    >
                      {sharedPending.chains.map((i) =>
                        previews[i] ? (
                          <polyline key={`p${i}`} points={f32Attr(previews[i])} />
                        ) : null,
                      )}
                    </g>
                  )}
                  <g
                    fill='none'
                    stroke={SHEET_INK.blue}
                    strokeWidth={unit * 2}
                    pointerEvents='none'
                  >
                    {[...used].map(([i, r]) =>
                      previews[i] && (r == null || r === rank) ? (
                        <polyline key={`w${i}`} points={f32Attr(previews[i])} />
                      ) : null,
                    )}
                  </g>
                  {tool === 'pan' &&
                    asides
                      .filter((a) => a.areaMm2 > 0)
                      .sort((a, b) => b.areaMm2 - a.areaMm2)
                      .map((a) => (
                        <rect
                          key={a.id}
                          data-key={`aside:${a.id}`}
                          x={a.box.minX}
                          y={vy(a.box.maxY)}
                          width={a.box.maxX - a.box.minX}
                          height={a.box.maxY - a.box.minY}
                          fill='transparent'
                          className='cursor-pointer'
                        />
                      ))}
                  {families
                    .filter((f) => f.candidates.some((c) => c.rank === rank))
                    .sort((a, b) => cand(b).areaMm2 - cand(a).areaMm2)
                    .map((f) => {
                      const c = cand(f);
                      const o = outcomeOf(f);
                      const st = STYLE[o];
                      const on = f.seed === sel;
                      // a tile or a garment picture under the pointer lights its pieces blue
                      // …and, with nothing under the pointer, the piece the active question asks about
                      const lit = hotSeeds ? hotSeeds.has(f.seed) : !!asked?.has(f.seed);
                      const dim = (hotGarment || (asked && !hotSeeds)) && !lit;
                      return (
                        <polygon
                          key={f.seed}
                          data-key={tool === 'pan' ? f.seed : undefined}
                          points={ptsAttr(
                            c.operatorCorner ??
                              c.adjacentGrade?.points ??
                              c.operatorSection?.points ??
                              c.outer,
                          )}
                          fill={lit ? SHEET_INK.blue : on ? SHEET_INK.pick : st.fill}
                          fillOpacity={
                            lit ? 0.15 : o === 'leak' && c.outer.length === 4 ? 0.15 : 0.85
                          }
                          stroke={lit ? SHEET_INK.blue : on ? SHEET_INK.ink : st.stroke}
                          strokeWidth={unit * (lit || on ? 2.2 : 1.2)}
                          strokeDasharray={!lit && st.dash ? `${unit * 8} ${unit * 5}` : undefined}
                          opacity={dim ? (hotGarment ? 0.35 : 0.55) : undefined}
                          className={tool === 'pan' ? 'cursor-pointer' : undefined}
                          onPointerEnter={
                            tool === 'pan'
                              ? () => setHot({ kind: 'piece', seed: f.seed })
                              : undefined
                          }
                          onPointerLeave={tool === 'pan' ? () => setHot(null) : undefined}
                        />
                      );
                    })}
                  {/* B3: each piece's marks in the size on screen, and the places where it waits
                      for the operator. «Waits» and «where» come from what the panel's list and its
                      place window use (waitsForOperator, rowPlace), not an own test: a leak has no
                      outline (outer is empty) but has its mouth; a held outline has its corners.
                      At rest one ring per piece and size, the first place, the one the window opens
                      on; the rest stay in the window and on Check (6f for the owner, 16 Dec: no
                      noise). A size with no outline shows the strokes the run located for it
                      (printedFragments: points of located ink), unfilled, in the leak's colour and
                      drawn as the outline window draws them: the lines it has, the gap left open. */}
                  {families.map((f) => {
                    const c = f.candidates.find((x) => x.rank === rank);
                    if (!c) return null;
                    const places = waitsForOperator(c, f) ? rowPlace(c).places.slice(0, 1) : [];
                    const lines =
                      c.outer.length < 3 && !c.adjacentGrade && !c.operatorCorner
                        ? (c.printedFragments ?? []).filter((l) => l.length > 0)
                        : [];
                    if (c.outer.length < 3 && !places.length && !lines.length) return null;
                    return (
                      <g key={`fm${f.seed}`}>
                        {lines.length > 0 && (
                          <path
                            d={lines
                              .map((l) => 'M' + ptsAttr(l) + (l.length === 1 ? 'h0' : ''))
                              .join('')}
                            fill='none'
                            stroke={STYLE.leak.stroke}
                            strokeWidth={unit * 1.6}
                            strokeLinecap='round'
                            pointerEvents='none'
                            data-testid='flat-lines'
                          />
                        )}
                        {c.outer.length >= 3 && (
                          <FlatMarksLayer
                            marks={flatMarks(f.seed, c, api.flatSemantics)}
                            outer={c.outer}
                            unit={unit}
                          />
                        )}
                        {places.map((at, i) => (
                          <FlatGap key={i} at={at} unit={unit} />
                        ))}
                      </g>
                    );
                  })}
                  {hotGarmentLines.length > 0 && (
                    <g
                      fill='none'
                      stroke={SHEET_INK.blue}
                      strokeWidth={unit * 3}
                      strokeLinecap='round'
                      pointerEvents='none'
                    >
                      {hotGarmentLines.map((l, i) => (
                        <polyline
                          key={`gl${i}`}
                          points={ptsAttr(l)}
                          strokeDasharray={
                            hotGarmentPic?.cutOff[i] ? `${unit * 6} ${unit * 4}` : undefined
                          }
                        >
                          {hotGarmentPic?.cutOff[i] && (
                            <title>drawn off its outline in the PDF</title>
                          )}
                        </polyline>
                      ))}
                    </g>
                  )}
                  {/* an open «left» row marks its own places (below); this is the no-row view */}
                  {!workItem &&
                    !selectedSize?.adjacentGrade &&
                    !decidedWords(selectedSize) &&
                    selectedSize?.guard?.issues.map((issue, i) => (
                      <circle
                        key={i}
                        cx={issue.at.x}
                        cy={vy(issue.at.y)}
                        r={unit * 7}
                        fill='none'
                        stroke={SHEET_INK.red}
                        strokeWidth={unit * 1.6}
                        pointerEvents='none'
                      >
                        <title>{guardLabels[issue.kind]}</title>
                      </circle>
                    ))}
                  {/* b9, 7 Dec (A): the open gap is marked only on the piece and size being worked on
                      — the open «left» row or the panel it opened — as a place, without a word */}
                  {workPlace.places.map((p, i) => (
                    <circle
                      key={`wp${i}`}
                      cx={p.x}
                      cy={vy(p.y)}
                      r={unit * (p === placeAt ? 11 : 7)}
                      fill='none'
                      stroke={SHEET_INK.red}
                      strokeWidth={unit * (p === placeAt ? 2.2 : 1.4)}
                      pointerEvents='none'
                      data-testid='sheet-place'
                    />
                  ))}
                  {workPlace.tried && (
                    <polygon
                      points={ptsAttr(workPlace.tried)}
                      fill='none'
                      stroke={SHEET_INK.red}
                      strokeWidth={unit * 1.6}
                      strokeDasharray={`${unit * 6} ${unit * 4}`}
                      pointerEvents='none'
                      data-testid='sheet-tried'
                    />
                  )}
                  {bridgeRing && tool === 'bridge' && (
                    <circle
                      cx={bridgeRing.x}
                      cy={vy(bridgeRing.y)}
                      r={unit * 10}
                      fill='none'
                      stroke={SHEET_INK.red}
                      strokeWidth={unit * 2}
                      pointerEvents='none'
                      data-testid='bridge-miss'
                    />
                  )}
                  {bridgeAt && (
                    <rect
                      x={bridgeAt.x - unit * 4}
                      y={vy(bridgeAt.y) - unit * 4}
                      width={unit * 8}
                      height={unit * 8}
                      fill='none'
                      stroke={SHEET_INK.blue}
                      strokeWidth={unit * 1.6}
                      pointerEvents='none'
                    />
                  )}
                  {bridges
                    .filter((b) => b.rank == null || b.rank === rank)
                    .map((b, i) => (
                      <g key={`b${i}`} pointerEvents='none'>
                        <line
                          x1={b.from.x}
                          y1={vy(b.from.y)}
                          x2={b.to.x}
                          y2={vy(b.to.y)}
                          stroke={SHEET_INK.blue}
                          strokeWidth={unit * 2}
                        />
                        {[b.from, b.to].map((p, k) => (
                          <rect
                            key={k}
                            x={p.x - unit * 2.5}
                            y={vy(p.y) - unit * 2.5}
                            width={unit * 5}
                            height={unit * 5}
                            fill={SHEET_INK.blue}
                          />
                        ))}
                      </g>
                    ))}
                  {/* the set-aside check: every outline it asks about, the hovered one lit */}
                  {cardShown.map(({ a }, i) => {
                    const off = seen.flip.has(a.id);
                    const lit = !off || (hot?.kind === 'aside' && hot.id === a.id);
                    const r = {
                      x: a.box.minX,
                      y: vy(a.box.maxY),
                      width: a.box.maxX - a.box.minX,
                      height: a.box.maxY - a.box.minY,
                    };
                    return (
                      <g
                        key={`q${a.id}`}
                        onPointerEnter={() => setHot({ kind: 'aside', id: a.id })}
                        onPointerLeave={() => setHot(null)}
                      >
                        <rect
                          {...r}
                          fill={lit ? SHEET_INK.blue : 'none'}
                          fillOpacity={lit ? 0.35 : 0}
                          stroke={lit ? SHEET_INK.blue : SHEET_INK.ink}
                          strokeWidth={unit * (lit ? 3 : 1.6)}
                          strokeDasharray={lit ? undefined : `${unit * 3} ${unit * 3}`}
                          pointerEvents='none'
                        />
                        {cardShown.length > 1 && (
                          <text
                            x={a.box.maxX + unit * 6}
                            y={vy((a.box.minY + a.box.maxY) / 2)}
                            fontSize={unit * 16}
                            fill={lit ? SHEET_INK.blue : SHEET_INK.ink}
                            dominantBaseline='middle'
                            pointerEvents='none'
                          >
                            {letterOf(i)}
                          </text>
                        )}
                        <rect
                          {...r}
                          fill='none'
                          stroke='transparent'
                          strokeWidth={unit * 8}
                          pointerEvents='stroke'
                        />
                      </g>
                    );
                  })}
                  {asides
                    .filter((a) => showExcluded || asideKey(a) === asideOpen || a === asideAt)
                    .map((a) => (
                      <rect
                        key={`a${a.id}`}
                        x={a.box.minX}
                        y={vy(a.box.maxY)}
                        width={a.box.maxX - a.box.minX}
                        height={a.box.maxY - a.box.minY}
                        fill={a === asideAt ? SHEET_INK.pick : 'none'}
                        stroke={a === asideAt ? SHEET_INK.blue : SHEET_INK.mut}
                        strokeWidth={unit * (a === asideAt ? 1.8 : 1)}
                        strokeDasharray={`${unit * 3} ${unit * 3}`}
                        data-key={showExcluded && tool === 'pan' ? `aside:${a.id}` : undefined}
                        pointerEvents={showExcluded && tool === 'pan' ? 'stroke' : 'none'}
                      />
                    ))}
                  {out.seeds.map((s0) => {
                    const m = markOf.get(s0.id);
                    if (!m) return null;
                    const moved = movedTo.get(s0.id);
                    const s = moved ? { ...s0, at: moved } : s0;
                    // the numbers the question is about are drawn large (which part is which)
                    const big = !!asked?.has(s.id) && asked.size > 1;
                    const r = unit * (big ? 18 : 9);
                    const on = s.id === sel;
                    return (
                      <g
                        key={`s${s.id}`}
                        data-key={tool === 'pan' ? s.id : undefined}
                        className={tool === 'pan' ? 'cursor-pointer' : undefined}
                      >
                        <rect
                          x={s.at.x - r}
                          y={vy(s.at.y) - r}
                          width={r * 2}
                          height={r * 2}
                          fill={on || big ? SHEET_INK.blue : SHEET_INK.ink}
                        />
                        <text
                          x={s.at.x}
                          y={vy(s.at.y)}
                          fontSize={unit * (big ? 22 : 11)}
                          fill='var(--color-bgColor)'
                          textAnchor='middle'
                          dominantBaseline='central'
                        >
                          {m}
                        </text>
                        {/* B3 (owner, 15 Dec): the piece's name under its number, from the start */}
                        <text
                          x={s.at.x}
                          y={vy(s.at.y) + r + unit * 13}
                          fontSize={unit * 12}
                          fill={on ? SHEET_INK.blue : SHEET_INK.ink}
                          stroke='var(--color-bgColor)'
                          strokeWidth={unit * 3}
                          paintOrder='stroke'
                          textAnchor='middle'
                          pointerEvents='none'
                          data-testid='flat-name'
                        >
                          {flatName(s.id, m, flatCtx)}
                        </text>
                        {moved && (
                          <text
                            x={s.at.x}
                            y={vy(s.at.y) + r + unit * 25}
                            fontSize={unit * 9}
                            fill={SHEET_INK.mut}
                            textAnchor='middle'
                            pointerEvents='none'
                          >
                            moved
                          </text>
                        )}
                      </g>
                    );
                  })}
                  <title>{`${box.w.toFixed(0)} mm across`}</title>
                </>
              )}
            </SheetViewport>
          </div>
          {/* B3 (owner, 15 Dec): every size is switched here — outline, marks and gaps follow */}
          {runSizes.length > 1 && (
            <div className='flex flex-wrap items-center gap-2 px-2 py-1' data-testid='flat-sizes'>
              <Text size='micro' component='span'>
                size
              </Text>
              <ChipRow>
                {runSizes.map((z) => (
                  <Chip
                    key={z.rank}
                    selected={rank === z.rank}
                    onClick={() => setRank(z.rank)}
                    title={
                      derivedSizes.some((c) => c.rank === z.rank)
                        ? 'derived from the neighbour sizes'
                        : undefined
                    }
                  >
                    {labelOf(z.rank)}
                    {derivedSizes.some((c) => c.rank === z.rank) ? ' · derived' : ''}
                  </Chip>
                ))}
              </ChipRow>
              {selectedSize?.adjacentGrade && (
                <Text size='micro' component='span'>
                  {whyOf(selectedSize).full}
                </Text>
              )}
            </div>
          )}
        </Panel>
      }
      side={
        automaticDraft ? null : (
          <Panel
            className='pieces-panel'
            bodyClassName='pieces-panel-body'
            title={finished ? 'Pieces ✓' : 'Pieces'}
            aside={
              <>
                <span className='pieces-panel-count'>
                  {finished
                    ? 'all sizes closed'
                    : `${plural(left.length, 'size')} left${reviewSizes.length ? ` · ${reviewSizes.length} to check` : ''}`}
                </span>
                <HeaderWarnings
                  items={[
                    // owner, 7 Dec: a garment picked because nothing tells them apart is not a warning —
                    // the quiet «garment: … · change» line in the panel says it
                    ...(out.grade?.ambiguities ?? []).map((a) => a.message),
                  ]}
                />
              </>
            }
          >
            {growth && target && sel === target.seed && (
              <div className='pieces-selected-card' data-testid='pieces-growth-review'>
                <Text component='p' size='micro'>
                  {titleOf(target.seed)} · Details found a smaller cut area at size{' '}
                  {growth.drop.sizeToken}.
                </Text>
                <Text component='p' size='micro'>
                  Select a size to see its outline on the sheet.
                </Text>
                <div className='pieces-growth-sizes'>
                  {[growth.peak, growth.drop].map((size) => (
                    <Chip
                      key={size.rank}
                      selected={rank === size.rank}
                      pressed={rank === size.rank}
                      aria-label={`Size ${size.sizeToken} · ${(size.areaMm2 / 100).toFixed(1)} cm²`}
                      onClick={() => {
                        pickTool('pan');
                        jump({ seed: target.seed, rank: size.rank });
                      }}
                    >
                      <span>
                        <span className='pieces-size-prefix'>Size </span>
                        {`${size.sizeToken} · ${(size.areaMm2 / 100).toFixed(1)} cm²`}
                      </span>
                    </Chip>
                  ))}
                </div>
                {[growth.peak.rank, growth.drop.rank].includes(rank) && (
                  <Button
                    variant='secondary'
                    size='sm'
                    disabled={!!session.busy}
                    onClick={() => {
                      setAllSizes(false);
                      pickTool('wall');
                    }}
                  >
                    Follow the printed line for size {labelOf(rank)}
                  </Button>
                )}
                {finished && (
                  <Button variant='main' size='sm' onClick={() => void api.next()}>
                    {inputs.edits === growthEdits ? 'Return to Details' : 'Recheck in Details'}
                  </Button>
                )}
              </div>
            )}
            {finished && !showPicked && !(growth && sel === target?.seed) && (
              <div className='pieces-panel-done'>
                <Text component='p' size='micro'>
                  Nothing is left on this step.
                </Text>
                <Text component='p' size='micro'>
                  {plural(families.length, 'piece')} closed. Continue in the bar below.
                </Text>
              </div>
            )}
            {asideAt && (
              <div className='flex items-center justify-between gap-2'>
                <Text size='micro' component='span'>
                  Excluded outline · {(asideAt.areaMm2 / 100).toFixed(0)} cm²
                </Text>
                <Button
                  variant='secondary'
                  size='sm'
                  disabled={!!session.busy}
                  onClick={() => void restoreOutline(asideAt)}
                >
                  Restore selected outline
                </Button>
              </div>
            )}
            {penDone && (
              <span className='flex flex-col gap-1' data-testid='pen-done'>
                <Text size='micro' component='p'>
                  {`The lines you showed are size ${penDone.size} now${penDone.scope === 'piece' ? ' on this piece' : ''}. The file records: pen of size ${penDone.size} shown by the operator.`}
                </Text>
                <Button
                  variant='underline'
                  size='sm'
                  disabled={!!session.busy}
                  data-testid='pen-undo'
                  onClick={() => void api.dispatch({ type: 'size-pen-undo' })}
                >
                  {`Undo: the line of size ${penDone.size}`}
                </Button>
              </span>
            )}
            {review && (
              <div className='pieces-selected-card'>
                <span>
                  {leftName(review.family.seed)} · size {labelOf(review.candidate.rank)}
                </span>
                <strong>Is this the outline you would cut?</strong>
                <Button
                  variant='main'
                  disabled={!!session.busy}
                  onClick={() => {
                    jump({ seed: review.family.seed, rank: review.candidate.rank });
                    setLooking(review.key);
                  }}
                >
                  Review cut line
                </Button>
                <Button
                  variant='secondary'
                  disabled={!!session.busy}
                  onClick={() => {
                    const edits = keepOnPieces(inputs.edits, review.candidate);
                    if (edits) void setEdits(edits);
                  }}
                >
                  Keep it as it is
                </Button>
              </div>
            )}
            {selected && showPicked && (
              <div className='pieces-selected-card'>
                <Text size='micro' component='span'>
                  {leftName(selected.seed)} · {sizesOf(selected)}
                </Text>
                <strong>Selected for inspection.</strong>
                <Button
                  variant='secondary'
                  size='sm'
                  disabled={!!session.busy}
                  onClick={() => notAPiece(selected)}
                >
                  not a piece
                </Button>
                <Button
                  variant='secondary'
                  size='sm'
                  aria-pressed={tool === 'reseed'}
                  disabled={!!session.busy}
                  onClick={() => setTool('reseed')}
                  className={cn(tool === 'reseed' && 'bg-pageBg')}
                >
                  try another spot
                </Button>
              </div>
            )}
            {selected &&
              sharedEdits
                .filter((e) => e.seed === selected.seed)
                .map((e) => {
                  const why = sharedBroken(e);
                  return (
                    <div
                      key={e.keys.join('|')}
                      data-shared-line={e.keys.join('|')}
                      className='mt-2 flex flex-wrap items-center gap-1'
                    >
                      <Text size='micro' variant='label' component='span'>
                        shared line{why ? ` · ${why}` : ''} · sizes
                      </Text>
                      {selected.candidates
                        .map((c) => c.rank)
                        .sort((a, b) => a - b)
                        .map((r) => (
                          <Chip
                            quiet
                            key={r}
                            selected={e.ranks.includes(r)}
                            pressed={e.ranks.includes(r)}
                            disabled={!!session.busy}
                            onClick={() => void toggleSharedRank(e, r)}
                          >
                            {labelOf(r)}
                          </Chip>
                        ))}
                      <Button
                        variant='underline'
                        size='xs'
                        disabled={!!session.busy}
                        onClick={() => void setEdits(inputs.edits.filter((x) => x !== e))}
                      >
                        take back
                      </Button>
                    </div>
                  );
                })}
            {active && !hideActive && !askInLeft && (
              <div
                data-ask-zone
                {...ask(ASK_KEY.region, activeCand?.outcome === 'leak' && !activeTouch)}
                tabIndex={activeCand?.outcome === 'leak' && !activeTouch ? -1 : undefined}
                data-ask-label={
                  active.kind === 'aside'
                    ? `${asideQ}${cardNow ? ` · ${quizCards.length - cardsLeft.length + 1} of ${quizCards.length}` : ''}`
                    : `${active.kind === 'region' && !activeTouch && activeCand?.outcome !== 'leak' && markOf.get(active.seed) ? `${markOf.get(active.seed)} · ` : ''}${question}`
                }
                className='flex flex-col gap-3'
              >
                {counter && active.kind !== 'aside' && (
                  <Text size='micro' variant='label' component='span' className='-mb-2 self-end'>
                    {counter}
                  </Text>
                )}
                <Text
                  size='micro'
                  component='p'
                  title={
                    active.kind === 'region'
                      ? activeWhy?.full
                      : active.kind === 'sheet' && sheetQ
                        ? (
                            out.sheets?.alternatives.find((x) => x.key === sheetQ.key)?.evidence ??
                            out.sheets?.copies.find((x) => x.key === sheetQ.key)?.evidence ??
                            out.sheets?.splits.find((x) => x.key === sheetQ.key)?.evidence ??
                            []
                          ).join(' · ')
                        : undefined
                  }
                >
                  {active.kind === 'region' &&
                  !activeTouch &&
                  activeCand?.outcome !== 'leak' &&
                  markOf.get(active.seed)
                    ? `${markOf.get(active.seed)} · `
                    : ''}
                  {question}
                </Text>
                {activeTouch && activeCand && renderTouch(activeTouch)}
                {active.kind === 'touch' && renderTouchAll(active.groups)}
                {active.kind === 'region' && !activeTouch && activeCand?.outcome === 'leak' && (
                  <Text size='micro' variant='label' component='p'>
                    {activeWhy?.full}
                  </Text>
                )}
                {active.kind === 'region' && !activeTouch && activeCand && cropBox && (
                  <RegionCrop
                    box={cropBox}
                    outer={activeCand.outer.length > 4 ? activeCand.outer : []}
                    previews={previews}
                    stroke={SHEET_INK.blue}
                    marks={
                      asked && asked.size > 1
                        ? [...asked].flatMap((id) => {
                            const at = movedTo.get(id) ?? seedAt(id)?.at;
                            return at ? [{ at, n: markWord(id) }] : [];
                          })
                        : undefined
                    }
                    className='w-full border border-hairline bg-bgColor'
                    style={{ height: 160 }}
                  />
                )}
                {/* a garment: its picture IS the answer (hover lights its pieces on the sheet) */}
                {active.kind === 'model' && (
                  <div className='flex flex-col gap-3'>
                    {answers.map((x, i) => {
                      const g = garments.find((y) => y.v === x.label);
                      const on = hot?.kind === 'garment' && hot.v === x.label;
                      // how this garment differs, when the engine says (sure marks only): its own
                      // outlines, its cutting lines in blue, the pieces it changes tinted
                      const pic = garmentPicture(x.label, g?.fams ?? [], marks, {
                        rank,
                        rankOfSize,
                        own: true,
                      });
                      // the card's own suggestion (first in the list) is shown picked in advance
                      const suggested = x.label === named?.pick;
                      return (
                        <button
                          key={x.label}
                          type='button'
                          {...ask(ASK_KEY.model, i === 0)}
                          // the garment the card itself names (strong evidence) is the one-click
                          // fix; a suggestion or no name stays a choice, coached
                          {...(i === 0 && named?.strong && x.label === named.pick
                            ? { 'data-ask-fix': ASK_KEY.model }
                            : {})}
                          data-ask-hint={i === 0 ? x.how : undefined}
                          aria-label={`garment ${x.label}`}
                          title={x.title}
                          disabled={!!session.busy}
                          aria-busy={doing === x.label && !!session.busy}
                          onClick={() => {
                            setDoing(x.label);
                            x.onClick();
                          }}
                          onPointerEnter={() => setHot({ kind: 'garment', v: x.label })}
                          onPointerLeave={() => setHot(null)}
                          onFocus={() => setHot({ kind: 'garment', v: x.label })}
                          onBlur={() => setHot(null)}
                          className={`flex flex-col gap-2 bg-bgColor p-2 text-left hover:border-textColor focus-visible:outline focus-visible:outline-2 focus-visible:outline-textColor disabled:cursor-default ${suggested ? 'border-2 border-textColor' : 'border border-borderColor'}`}
                          data-suggested={suggested || undefined}
                          style={on ? { borderColor: SHEET_INK.blue } : undefined}
                        >
                          <ModelThumb
                            sheet={sheetBox}
                            outlines={pic.outlines}
                            tinted={pic.tinted}
                            cutLines={pic.cutLines}
                            cutOff={pic.cutOff}
                            hot={on}
                            className='w-full'
                            style={{ height: 240 }}
                          />
                          <Text size='micro' component='span'>
                            {doing === x.label && session.busy ? 'opening… · ' : ''}
                            {x.label} · {plural(g?.fams.length ?? 0, 'piece')} · size{' '}
                            {labelOf(pic.rank)}
                            {pic.cutLines.length ? ' · its cutting line in blue' : ''}
                            {suggested && named
                              ? named.strong
                                ? ' · the card names it'
                                : ' · suggested by the card'
                              : ''}
                          </Text>
                        </button>
                      );
                    })}
                  </div>
                )}
                {/* the outlines left out on a guess: one card at a time — one outline, or one kind
                  of likely non-piece with its pictures — the likely answer chosen */}
                {active.kind === 'aside' && (
                  <div
                    className='flex flex-col gap-3'
                    data-aside-quiz
                    data-aside-now={quizNow?.a.id ?? (groupNow ? groupNow.key : undefined)}
                    data-aside-cards={quizCards.length}
                    data-aside-asked={quiz.length}
                    data-aside-auto={autoOut.length}
                    data-aside-failed={seen.applyFailed || undefined}
                    data-aside-plan={asideItems
                      .map((it) => {
                        const c = classOf(it);
                        const j = joinsOf(it)
                          .map(
                            (x) =>
                              `${nameOf(x.seed)}(${Math.round(x.sharedMm)}+${Math.round(x.insideMm)}/${Math.round(x.perimMm)}${x.full ? 'F' : ''}${x.graded ? 'G' : ''}${x.same ? 'S' : ''})`,
                          )
                          .join(',');
                        return `${it.a.id}:${c.kind}${c.kind === 'auto' || c.kind === 'group' ? `/${c.kind === 'group' ? `${c.group}:` : ''}${c.word}` : ''}${j ? `[${j}]` : ''}`;
                      })
                      .join(' ')}
                  >
                    {groupNow ? (
                      <>
                        <div
                          className='grid grid-cols-3 gap-2'
                          data-aside-group={groupNow.group}
                          data-aside-group-n={groupNow.items.length}
                        >
                          {groupNow.items.map((it, i) => {
                            const flipped = seen.flip.has(it.a.id);
                            const js = joinsOf(it);
                            const host = hostOf(it);
                            const hj =
                              groupNow.group === 'join'
                                ? js.slice(0, 1)
                                : host != null
                                  ? js.filter((x) => x.seed === host).slice(0, 1)
                                  : [];
                            return (
                              <button
                                key={it.a.id}
                                type='button'
                                aria-pressed={flipped}
                                data-aside-tile={it.a.id}
                                title='click to give this one the other answer'
                                disabled={!!session.busy || seen.committing > 0}
                                onPointerEnter={() => setHot({ kind: 'aside', id: it.a.id })}
                                onPointerLeave={() => setHot(null)}
                                onClick={() => {
                                  if (flipped) seen.flip.delete(it.a.id);
                                  else seen.flip.add(it.a.id);
                                  bump((n) => n + 1);
                                }}
                                className={cn(
                                  'flex flex-col gap-1 bg-bgColor p-1 text-left hover:border-textColor focus-visible:outline focus-visible:outline-2 focus-visible:outline-textColor',
                                  flipped
                                    ? 'border-2 border-textColor'
                                    : 'border border-borderColor',
                                )}
                              >
                                <AsideSilhouette
                                  box={it.a.box}
                                  previews={previews}
                                  outline={faceOutline(it.a.box, previews) ?? undefined}
                                  hosts={hj}
                                  className='w-full'
                                  style={{ height: 96 }}
                                />
                                <Text size='micro' variant='label' component='span'>
                                  {letterOf(i)} · {groupWord(groupNow.group, it, flipped)}
                                </Text>
                              </button>
                            );
                          })}
                        </div>
                        <div className='flex flex-wrap items-center gap-2'>
                          <Button
                            {...ask(ASK_KEY.aside, true)}
                            data-ask-hint='answer them all at once'
                            variant='secondary'
                            size='sm'
                            data-suggested
                            disabled={!!session.busy || seen.committing > 0}
                            onClick={() => answerGroup(groupNow)}
                            className='border-textColor'
                          >
                            {seen.flip.size
                              ? `yes, with ${plural(seen.flip.size, 'change')}`
                              : groupNow.group === 'join'
                                ? 'yes, join them'
                                : groupNow.group === 'inner'
                                  ? 'yes, part of them'
                                  : 'yes, none are pieces'}
                          </Button>
                          <Text size='micro' variant='label' component='span'>
                            click a picture to change its answer
                          </Text>
                          <Text size='micro' variant='label' component='span' className='ml-auto'>
                            {quizCards.length - cardsLeft.length + 1} of {quizCards.length}
                          </Text>
                        </div>
                      </>
                    ) : quizNow ? (
                      <>
                        <AsideSilhouette
                          box={quizNow.a.box}
                          previews={previews}
                          outline={faceOutline(quizNow.a.box, previews) ?? undefined}
                          hosts={quizJoins}
                          title={`${wordOf(quizNow.a)} · ${asideWords(quizNow.a)}`}
                          className='w-full border border-borderColor bg-bgColor p-2'
                          style={{ height: 220 }}
                        />
                        <div className='flex flex-wrap items-center gap-2'>
                          {(
                            [
                              ...(quizLikely
                                ? [
                                    ...quizJoins.slice(0, 1).map((j) => ({
                                      label: `part of piece ${nameOf(j.seed)}`,
                                      host: j.seed as number | null,
                                      yes: false,
                                    })),
                                    { label: 'its own piece', host: null, yes: true },
                                  ]
                                : [
                                    { label: 'yes, a piece', host: null, yes: true },
                                    ...quizJoins.map((j) => ({
                                      label: `part of piece ${nameOf(j.seed)}`,
                                      host: j.seed as number | null,
                                      yes: false,
                                    })),
                                  ]),
                              { label: 'no', host: null, yes: false },
                            ] as const
                          ).map((x, i) => (
                            <Button
                              {...ask(ASK_KEY.aside, i === 0)}
                              data-ask-hint={i === 0 ? 'say if it is a piece' : undefined}
                              key={x.label}
                              variant='secondary'
                              size='sm'
                              data-join={x.host ?? undefined}
                              disabled={!!session.busy || seen.committing > 0}
                              onPointerEnter={() =>
                                x.host != null && setHot({ kind: 'piece', seed: x.host })
                              }
                              onPointerLeave={() => x.host != null && setHot(null)}
                              onClick={() =>
                                x.host != null
                                  ? answerJoin([{ it: quizNow, host: x.host }])
                                  : quizAnswer(x.yes)
                              }
                            >
                              {x.label}
                            </Button>
                          ))}
                          <Text size='micro' variant='label' component='span' className='ml-auto'>
                            {quizCards.length - cardsLeft.length + 1} of {quizCards.length}
                          </Text>
                        </div>
                      </>
                    ) : (
                      <div className='flex flex-wrap items-center gap-2'>
                        <Button
                          {...ask(ASK_KEY.aside, true)}
                          data-ask-hint={
                            seen.answers.size ? 'send the answers' : 'confirm what was left out'
                          }
                          variant='secondary'
                          size='sm'
                          data-aside-apply
                          disabled={!!session.busy || seen.committing > 0}
                          onClick={() => quizEnd()}
                          className='border-textColor'
                        >
                          {seen.applyFailed ? 'try again' : 'yes'}
                        </Button>
                      </div>
                    )}
                    <div className='flex flex-wrap items-center gap-3'>
                      {cardNow && (
                        <Button
                          variant='underline'
                          size='xs'
                          className='text-labelColor hover:text-textColor'
                          title='every outline still to ask stays as it is now'
                          // an explicit operator choice (it keeps the guesses for unseen outlines):
                          // never the ask line's one-click fix
                          disabled={!!session.busy || seen.committing > 0}
                          onClick={() => quizEnd()}
                        >
                          none of the rest are pieces
                        </Button>
                      )}
                      {seen.asideSteps.length > 0 && seen.answers.size > 0 && (
                        <Button
                          variant='underline'
                          size='xs'
                          className='text-labelColor hover:text-textColor'
                          title='ask the last card again'
                          disabled={!!session.busy || seen.committing > 0}
                          onClick={quizBack}
                        >
                          back
                        </Button>
                      )}
                      {seen.committing > 0 && (
                        <Text size='micro' variant='label' component='span' data-aside-applying>
                          applying {plural(seen.committing, 'answer')}…
                        </Text>
                      )}
                      {seen.applyFailed && !seen.committing && (
                        <Text size='micro' variant='label' component='span' data-aside-error>
                          couldn&apos;t apply · try again
                        </Text>
                      )}
                    </div>
                    {autoLine &&
                      quietList({
                        key: 'auto',
                        line: `left out: ${autoLine}`,
                        items: autoOut.map((it) => ({ it, word: wordAuto(it), host: hostOf(it) })),
                      })}
                  </div>
                )}
                {active.kind === 'region' &&
                  (activeCand?.outcome === 'leak' ? badRanks.length > 1 : partly) && (
                    <div className='flex flex-wrap items-center gap-1'>
                      <Text size='micro' variant='label' component='span'>
                        in size
                      </Text>
                      {badRanks.map((x) => (
                        <button
                          key={x.rank}
                          type='button'
                          title={`size ${labelOf(x.rank)}: ${OUTCOME[x.outcome].word}`}
                          onClick={() => jump({ seed: active.seed, rank: x.rank })}
                          className={cn(
                            'text-micro tabular-nums text-labelColor hover:text-textColor focus-visible:outline focus-visible:outline-2 focus-visible:outline-textColor',
                            x.rank === rank && 'text-textColor underline',
                          )}
                        >
                          {labelOf(x.rank)}
                        </button>
                      ))}
                    </div>
                  )}
                {active.kind !== 'model' &&
                  active.kind !== 'aside' &&
                  active.kind !== 'touch' &&
                  !activeTouch && (
                    <div className='flex flex-wrap items-center gap-2'>
                      {answers.map((x, i) => (
                        <Button
                          {...ask(ASK_KEY[active.kind], i === 0 && activeCand?.outcome !== 'leak')}
                          data-ask-hint={i === 0 ? x.how : undefined}
                          key={x.label}
                          variant='secondary'
                          size='sm'
                          disabled={!!session.busy || x.disabled}
                          aria-pressed={x.pressed}
                          title={x.title}
                          aria-busy={doing === x.label && !!session.busy}
                          onClick={() => {
                            setDoing(x.label);
                            x.onClick();
                          }}
                          className={cn(
                            i === 0 && activeCand?.outcome !== 'leak' && 'border-textColor',
                            x.pressed && 'bg-pageBg',
                          )}
                        >
                          {doing === x.label && session.busy ? `${x.label}…` : x.label}
                        </Button>
                      ))}
                    </div>
                  )}
              </div>
            )}

            <SizesApart
              rows={apartRows(unchecked, asDrawn, asDrawnKept).filter((r) => r.waiting > 0)}
              labelOf={labelOf}
              busy={!!session.busy}
              penOn={
                leftPanel?.kind === 'pen' && leftPanel.key === SHEET_PEN ? leftPanel.rank : null
              }
              onPen={startSheetPen}
              onAsDrawn={(r, on) => void api.editPieces({ kind: 'as-drawn', rank: r, on })}
              pen={
                leftPanel?.kind === 'pen' &&
                leftPanel.key === SHEET_PEN &&
                penPanel(leftPanel.rank, null)
              }
            />
            {shapesAll ? (
              <ShapesAll
                items={left}
                version={session.pieces}
                measure={(it, pred) =>
                  measureShape(pred, inkLines(), otherOutlines(it.family, it.candidate.rank))
                }
                edits={inputs.edits}
                busy={!!session.busy}
                nameOf={leftName}
                labelOf={labelOf}
                current={leftPanel?.kind === 'shape' ? leftPanel.key : null}
                leftCount={left.length}
                onShow={(r) => {
                  jump({ seed: r.it.family.seed, rank: r.it.candidate.rank });
                  setSel(r.it.family.seed);
                  setRank(r.it.candidate.rank);
                  setLeftPanel({ kind: 'shape', key: r.it.key, pred: r.pred, m: r.m });
                }}
                onTake={(es) => {
                  setLeftPanel(null);
                  void api.editPieces(es);
                }}
                onUndo={(taken) => {
                  const tail = inputs.edits.slice(-taken.length);
                  if (tail.length === taken.length && tail.every((e, i) => e === taken[i]))
                    void api.editPieces({ undo: taken.length });
                  else
                    void api.dispatch({
                      type: 'piece-edits',
                      edits: inputs.edits.filter((e) => !taken.includes(e)),
                    });
                }}
                onClose={() => {
                  setLeftPanel(null);
                  setShapesAll(false);
                }}
              />
            ) : null}
            {!shapesAll && (
              <PiecesLeft
                api={api}
                items={left}
                status={statusLine}
                nameOf={leftName}
                labelOf={labelOf}
                selected={
                  activeKey && questions.some((p) => p.key === activeKey) ? null : leftOpen ?? null
                }
                actionsOf={leftActions}
                panelOf={panelOf}
                placeOf={placeOf}
                onSelect={(it) => {
                  setActiveKey(null);
                  setLeftOpen(it.key);
                  setSel(it.family.seed);
                  setRank(it.candidate.rank);
                  goPlace(it, 0);
                  if (lookFirst(it.candidate)) setLooking(it.key);
                }}
                onLook={(it) => setLooking(it.key)}
              />
            )}
            {reviewSizes.length > 0 &&
              leftGroups(reviewSizes).map((group) => (
                <div key={group[0].key} className='pieces-panel-row pieces-held-row'>
                  <Text size='micro' component='span'>
                    {leftName(group[0].family.seed)}
                  </Text>
                  <ChipRow>
                    {group.map((it) => (
                      <Chip
                        key={it.key}
                        tone='attention'
                        dashed
                        title='Review this size'
                        onClick={() => {
                          jump({ seed: it.family.seed, rank: it.candidate.rank });
                          setLooking(it.key);
                        }}
                      >
                        {labelOf(it.candidate.rank)}
                      </Chip>
                    ))}
                  </ChipRow>
                </div>
              ))}
            {questions.map((p) => (
              <Button
                key={p.key}
                variant='simpleReverse'
                size='xs'
                className='pieces-panel-row pieces-question-link'
                onClick={() => {
                  setLeftOpen(null);
                  setActiveKey(p.key);
                  if (p.kind === 'region') jump({ seed: p.seed, rank: p.rank });
                }}
              >
                {p.kind === 'aside'
                  ? 'Review outline relationships'
                  : p.kind === 'model'
                    ? 'Choose the garment'
                    : p.kind === 'sheet'
                      ? 'Review the sheet'
                      : p.kind === 'touch' || p.group
                        ? 'Do these pieces belong together?'
                        : leftName(p.seed)}{' '}
                <span>question</span>
              </Button>
            ))}
            {!shapesAll && shapeCount > 1 && (
              <Button
                variant='underline'
                size='xs'
                className='justify-start !text-left normal-case'
                data-testid='shapes-all-open'
                onClick={() => {
                  // an open tool (the pen of «tell the sizes apart») is put away with its panel
                  setPenLooks([]);
                  setLeftPanel(null);
                  pickTool('pan');
                  setShapesAll(true);
                }}
              >
                {`${shapeCount} sizes can take their shape from a neighbour size — see them all`}
              </Button>
            )}
            {families.length > 0 && (
              <Button
                variant='underline'
                size='xs'
                className='justify-start !text-left normal-case text-labelColor hover:text-textColor'
                aria-pressed={tool === 'seed'}
                disabled={!!session.busy}
                data-testid='pieces-missing'
                onClick={() => pickTool(tool === 'seed' ? 'pan' : 'seed')}
              >
                {tool === 'seed'
                  ? 'Click inside the missing piece on the sheet (Esc to stop)'
                  : 'Add a missing piece'}
              </Button>
            )}
            {selected?.sharedOutline && (
              <SharedOutlineDetails
                key={selected.seed}
                api={api}
                family={selected}
                review={selected.sharedOutline}
                name={
                  out.seeds.find((s) => s.id === selected.seed)?.text?.text ||
                  `Piece ${selected.seed}`
                }
              />
            )}
            {/* no piece found at all: the one answer is to click one on the sheet */}
            {!active && !families.length && (
              <div data-ask-zone data-ask-label='no pieces found' className='flex flex-col gap-3'>
                <Text size='micro' component='p'>
                  no pieces found
                </Text>
                <div className='flex flex-wrap items-center gap-2'>
                  <Button
                    {...ask('pieces-seed', true, 'click inside a piece')}
                    variant='secondary'
                    size='sm'
                    className='border-textColor'
                    aria-pressed={tool === 'seed'}
                    disabled={!!session.busy}
                    onClick={() => pickTool('seed')}
                  >
                    add a piece
                  </Button>
                </div>
              </div>
            )}

            <PanelSections
              className='pieces-panel-more'
              open={drawer}
              onChange={(key) => {
                setDrawer(key);
                setAsideOpen(null);
              }}
              items={[
                {
                  key: 'decisions',
                  label: 'decisions',
                  value: decisions.length,
                  disabled: !decisions.length,
                },
                { key: 'pieces', label: 'pieces', value: families.length },
                {
                  key: 'excluded',
                  label: 'excluded',
                  value: asides.length,
                  disabled: !asides.length,
                },
              ]}
            />
            {drawer === 'decisions' && <WrittenStack rows={decisions} busy={!!session.busy} />}
            {drawer === 'pieces' && (
              <>
                {' '}
                {/* the garment picked for the operator: always said, with «change» */}
                {autoShown && (
                  <div
                    className='flex items-center gap-2 px-1 py-1'
                    data-auto-variant={session.variant}
                  >
                    <Text size='micro' variant='label' component='span' className='min-w-0 flex-1'>
                      garment: {session.variant} · the styles look the same here
                    </Text>
                    <Button
                      variant='underline'
                      size='xs'
                      className='shrink-0 text-labelColor hover:text-textColor'
                      disabled={!!session.busy}
                      onClick={reopenVariant}
                    >
                      change
                    </Button>
                  </div>
                )}
                {/* the garment, once picked: one quiet line */}
                {variants.length > 1 && session.variant && !autoShown && !active && (
                  <div className='flex items-center gap-2 px-1 py-1'>
                    <Text size='micro' variant='label' component='span' className='min-w-0 flex-1'>
                      garment: {session.variant} ✓
                    </Text>
                    <Button
                      variant='underline'
                      size='xs'
                      className='shrink-0 text-labelColor hover:text-textColor'
                      disabled={!!session.busy}
                      onClick={() => void api.dispatch({ type: 'variant', variant: null })}
                    >
                      change
                    </Button>
                  </div>
                )}
                {/* the active question: its title, its picture, and only its own answers */}
                <div className='grid grid-cols-4 gap-3 pt-1'>
                  {families.map((f) => {
                    const c = cand(f);
                    const m = markOf.get(f.seed);
                    return (
                      <div key={f.seed} className='min-w-0'>
                        <OutlineTile
                          box={c.bbox}
                          outline={c.outer}
                          previews={previews}
                          mark={m}
                          picked={f.seed === sel}
                          hot={hotSeeds?.has(f.seed) ?? false}
                          label={titleOf(f.seed)}
                          title={`${titleOf(f.seed)} · ${sizesOf(f)}`}
                          onHover={(o) => setHot(o ? { kind: 'piece', seed: f.seed } : null)}
                          onClick={() => {
                            setPickedPiece(f.seed);
                            setSel(f.seed);
                            const waiting = left.find((item) => item.family.seed === f.seed);
                            setLeftOpen(waiting?.key ?? null);
                            setActiveKey(null);
                            jump({ seed: f.seed, rank: waiting?.candidate.rank ?? rank });
                            setDrawer(null);
                          }}
                        />
                        <Text size='micro' component='p' className='break-words'>
                          {titleOf(f.seed)}
                        </Text>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {drawer === 'excluded' && (
              <ul className='divide-y divide-hairline'>
                {asideGroups.map(({ key: k, list }) => {
                  return (
                    <li key={k} className='pb-1'>
                      <button
                        type='button'
                        aria-expanded={asideOpen === k}
                        onClick={() => {
                          setAsideOpen(asideOpen === k ? null : k);
                          setAsideAt(null);
                        }}
                        className={cn(
                          'flex w-full items-center gap-2 px-1 py-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-textColor',
                          asideOpen === k ? 'bg-pageBg' : 'hover:bg-pageBg',
                        )}
                      >
                        <Text
                          size='micro'
                          component='span'
                          className='min-w-0 flex-1 truncate'
                          title={asideWords(list[0])}
                        >
                          {list.length} · {asideWords(list[0])}
                        </Text>
                        <FoldCaret open={asideOpen === k} />
                      </button>
                      {asideOpen === k && (
                        <ul className='flex flex-col pl-3'>
                          {list.map((a) => (
                            <li key={a.id} className='flex items-center gap-2 py-0.5'>
                              <button
                                type='button'
                                title={a.why || 'Show on sheet'}
                                onClick={() => {
                                  setZoomToAside(true);
                                  setAsideAt(a === asideAt ? null : a);
                                }}
                                className={cn(
                                  'min-w-0 flex-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-textColor',
                                  a === asideAt ? 'bg-pageBg' : 'hover:bg-pageBg',
                                )}
                              >
                                <Text size='micro' component='span' className='tabular-nums'>
                                  {a.seed?.text?.text || `Outline ${a.id}`}
                                  {a.areaMm2 > 0 ? ' · ' : ''}
                                  {a.areaMm2 > 0 ? `${(a.areaMm2 / 100).toFixed(0)} cm²` : ''}
                                </Text>
                              </button>
                              <Button
                                variant='underline'
                                size='xs'
                                disabled={!!session.busy}
                                onClick={() => void restoreOutline(a)}
                              >
                                Restore piece
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        )
      }
    />
  );
}

/** b9 (Leah 7 Dec): said at once after «part of piece N» when the join opened closed sizes. */
function JoinOpenedNote({
  families,
  of,
  nameOf,
}: {
  families: PieceFamily[];
  of: (f: PieceFamily) => { opened: number; was: number; now: number; of: number };
  nameOf: (seed: number) => string;
}) {
  return (
    <>
      {families.map((f) => {
        const n = of(f);
        if (!n.opened) return null;
        return (
          <Text
            key={f.seed}
            size='micro'
            component='span'
            role='alert'
            className='font-bold text-error'
            data-testid='join-opened'
          >
            {`Joining this outline to piece ${nameOf(f.seed)} opened ${n.opened} size${n.opened === 1 ? '' : 's'} that were closed (was ${n.was} of ${n.of}, now ${n.now} of ${n.of}).`}
          </Text>
        );
      })}
    </>
  );
}

// Details step B (1), the coordinator's decision for the owner, 8 Dec: four kinds of question the
// program can answer from its own reading are no longer asked — the reading is written in, shown
// on the piece as «read» with «change». The conditions are the ones the autopilot already acts on
// (autopilot/policy.ts `meaningStep`) and that «skip — decide for me» already takes; nothing about
// the reading or its thresholds changes here, only who gives the answer.
//   grain   — the proposal stands on a line drawn on the sheet (not on geometry alone)
//   fold    — the suggested edge plus a second evidence (a word, the cutting list, the AI's "on fold")
//   outline — the file names the outline's layer «cut line» and nothing on the sheet says otherwise
//   grade   — notches that differ by size: exported as printed, never blocking (asked only on «change»)
import type {
  AllowanceDecision,
  FoldAsk,
  PtMm,
  SemanticsOutput,
  SeedGrainProposal,
  SeedId,
} from 'lib/pattern-import/types';
import { PATIMPORT } from 'lib/pattern-import/types';
import { useEffect, useMemo, useRef } from 'react';
import { layerWordConflict, outlineByLayerWord } from '../autopilot/outline-word';
import type { ImportSessionApi } from '../use-import-session';
import { openQuestions } from '../use-import-session';

export type ReadKind = 'grain' | 'fold' | 'outline' | 'grade';

/** A program answer, keyed like its question: `grain:3`, `fold:5`, `outline`, `grade:<ask key>`. */
export type ProgramRead = { key: string; kind: ReadKind; seed: SeedId | null; words: string };

export const readKey = (kind: ReadKind, id?: SeedId | string) =>
  id == null ? kind : `${kind}:${id}`;

/** A grain proposal the sheet draws: at least one evidence that is not geometry. */
export const drawnGrain = (pr: Pick<SeedGrainProposal, 'evidence'>) =>
  pr.evidence.length > 0 && !pr.evidence.every((e) => e === 'geometry');

/** The fold edge to unfold across when the sheet gives two evidences, else null. */
export function twoEvidenceFold(
  q: FoldAsk | undefined,
  listed: boolean,
  hinted: boolean,
): { a: PtMm; b: PtMm } | null {
  if (!q || q.half || q.suggested == null) return null;
  const e = q.edges[q.suggested];
  const second = (q.evidence.length ? 1 : 0) + (listed ? 1 : 0) + (hinted ? 1 : 0);
  return e && second > 0 ? { a: e.a, b: e.b } : null;
}

export type ReadPatch = {
  operatorGrain: Record<
    SeedId,
    { a: PtMm; b: PtMm; accepted: SeedGrainProposal['evidence']; by: 'program' }
  >;
  operatorFold: Record<SeedId, { a: PtMm; b: PtMm; by: 'program' }>;
  fileAllowance: (AllowanceDecision & { by: 'program' }) | null;
};

/**
 * What the program answers now: the open questions of the four kinds its reading settles, less
 * those the operator asked to answer themself (`changed`, the «change» keys).
 */
export function programAnswers({
  sem,
  hinted,
  outlineCut,
  changed,
}: {
  sem: Pick<SemanticsOutput, 'blocked' | 'grainProposals' | 'folds' | 'foldList'>;
  /** Seeds the AI read "on fold". */
  hinted: ReadonlySet<SeedId>;
  /** The outline is still asked and the file's layer word says «cut line» without a clash. */
  outlineCut: { evidence: string[] } | null;
  changed: ReadonlySet<string>;
}): ReadPatch {
  const out: ReadPatch = { operatorGrain: {}, operatorFold: {}, fileAllowance: null };
  const listed = new Set((sem.foldList?.bound ?? []).map((b) => b.seed));
  for (const b of sem.blocked) {
    if (b.reason === 'no-grain' && !changed.has(readKey('grain', b.seed))) {
      const pr = sem.grainProposals?.find((g) => g.seed === b.seed);
      if (pr && drawnGrain(pr))
        out.operatorGrain[b.seed] = { a: pr.a, b: pr.b, accepted: pr.evidence, by: 'program' };
    }
    if (b.reason === 'fold-question' && !changed.has(readKey('fold', b.seed))) {
      const q = sem.folds?.find((f) => f.seed === b.seed);
      const e = twoEvidenceFold(q, listed.has(b.seed), hinted.has(b.seed));
      if (e) out.operatorFold[b.seed] = { ...e, by: 'program' };
    }
  }
  if (outlineCut && !changed.has(readKey('outline')))
    out.fileAllowance = {
      meaning: 'cut',
      allowanceMm: PATIMPORT.defaultAllowanceMm,
      origin: 'operator',
      evidence: outlineCut.evidence,
      by: 'program',
    };
  return out;
}

export const patchEmpty = (p: ReadPatch) =>
  !Object.keys(p.operatorGrain).length && !Object.keys(p.operatorFold).length && !p.fileAllowance;

/** The answers the program gave that stand now, for «N read by the program» and the rows. */
export function programReads({
  operatorGrain,
  operatorFold,
  fileAllowance,
  gradeAsks,
}: {
  operatorGrain: Partial<Record<SeedId, { by?: 'program' }>>;
  operatorFold?: Partial<Record<SeedId, { by?: 'program' }>>;
  fileAllowance?: { by?: 'program' } | null;
  gradeAsks: readonly {
    key: string;
    seed: SeedId;
    answer?: unknown;
    identity?: string | null;
    kind?: string;
    size?: string;
    feature?: string;
  }[];
  changed: ReadonlySet<string>;
}): ProgramRead[] {
  const out: ProgramRead[] = [];
  if (fileAllowance?.by === 'program')
    out.push({ key: 'outline', kind: 'outline', seed: null, words: 'cut on the drawn line' });
  for (const [s, g] of Object.entries(operatorGrain))
    if (g?.by === 'program')
      out.push({ key: readKey('grain', s), kind: 'grain', seed: Number(s), words: 'grain ✓' });
  for (const [s, f] of Object.entries(operatorFold ?? {}))
    if (f?.by === 'program')
      out.push({
        key: readKey('fold', s),
        kind: 'fold',
        seed: Number(s),
        words: 'on fold · whole piece',
      });
  for (const g of gradeAsks)
    if (!g.answer)
      out.push({
        key: readKey('grade', g.key),
        kind: 'grade',
        seed: g.seed,
        words: g.kind
          ? `${g.identity ? g.identity + ' · ' : ''}${g.kind === 'notch-lone' ? 'Single notch · size ' + g.size : { notches: 'Notch counts', drills: 'Drill counts', internal: 'Inner line counts' }[g.feature ?? 'notches']}`
          : 'notches as printed',
      });
  return out;
}

/**
 * Writes the program's answers in once they are open (one semantics re-run for all of them), and
 * gives back what it has written for the step to show. The same send as the step's own answers.
 */
export function useProgramAnswers(api: ImportSessionApi) {
  const { session, inputs } = api;
  const sem = session.semantics;
  const busy = !!session.busy;
  const changed = useMemo(() => new Set(inputs.programReadOff ?? []), [inputs.programReadOff]);
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (!sem || busy) return;
    const open = openQuestions(sem, session.names, inputs, api.answersNow);
    const sheetSaid = sem.pieces.find(
      (p) => p.allowance.origin === 'text' || p.allowance.origin === 'measured',
    )?.allowance;
    const word = outlineByLayerWord(session);
    const outlineCut =
      open.allowance.length > 0 &&
      inputs.fileAllowance?.origin !== 'operator' &&
      !sheetSaid &&
      word?.kind === 'cut' &&
      !layerWordConflict(session, null)
        ? { evidence: word.evidence }
        : null;
    const patch = programAnswers({
      sem,
      hinted: new Set(session.names.filter((n) => n.suggestion?.onFold).map((n) => n.seed)),
      outlineCut,
      changed,
    });
    if (patchEmpty(patch)) return;
    // one send per reading: a re-run that leaves the same answers open is not sent again
    const sig = JSON.stringify(patch);
    if (sent.current === sig) return;
    sent.current = sig;
    const i = {
      ...inputs,
      operatorGrain: { ...inputs.operatorGrain, ...patch.operatorGrain },
      operatorFold: { ...inputs.operatorFold, ...patch.operatorFold },
      ...(patch.fileAllowance ? { fileAllowance: patch.fileAllowance } : {}),
    };
    void api.programDispatch({
      type: 'semantics',
      input: { ...api.semanticsInput(i), fileAllowance: sendable(i.fileAllowance) },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sem, busy, changed]);
  /** After an undo the same reading may be written again (the undo took the answers back with it). */
  const again = () => {
    sent.current = null;
  };
  const reads = sem
    ? programReads({
        operatorGrain: inputs.operatorGrain,
        operatorFold: inputs.operatorFold,
        fileAllowance: inputs.fileAllowance,
        gradeAsks: sem.gradeAsks ?? [],
        changed,
      })
    : [];
  /** «change»: the program's answer is taken back and the question is the operator's. */
  const change = (r: ProgramRead) => {
    api.patchInputs((i) => ({
      programReadOff: [...new Set([...(i.programReadOff ?? []), r.key])],
    }));
    if (r.kind === 'grade') return Promise.resolve(null);
    const i = { ...inputs };
    if (r.kind === 'grain' && r.seed != null) {
      const g = { ...inputs.operatorGrain };
      delete g[r.seed];
      i.operatorGrain = g;
    }
    if (r.kind === 'fold' && r.seed != null) {
      const f = { ...inputs.operatorFold };
      delete f[r.seed];
      i.operatorFold = f;
    }
    if (r.kind === 'outline') i.fileAllowance = null;
    return api.dispatch({
      type: 'semantics',
      input: { ...api.semanticsInput(i), fileAllowance: sendable(i.fileAllowance) },
    });
  };
  return { reads, changed, change, again };
}

/** Only an operator's (or the program's) answer travels as the file's allowance (as the step's rerun). */
const sendable = (a: AllowanceDecision | null | undefined): AllowanceDecision =>
  a?.origin === 'operator'
    ? a
    : {
        meaning: 'seam',
        allowanceMm: PATIMPORT.defaultAllowanceMm,
        origin: 'default',
        evidence: [],
      };

/**
 * Details B (6f, 8 Dec): the black answer of a question card is the program's own reading — marked
 * `data-reading` — and Enter takes it. A card where the program has no reading has none: Enter
 * takes nothing there.
 */
export const READING = { 'data-reading': '' } as const;

const shown = (el: HTMLElement) =>
  !el.matches(':disabled, [aria-disabled="true"]') && el.getClientRects().length > 0;

/** The program's reading under `root` that Enter takes: the first live one, else null. */
export function readingControl(
  root: ParentNode | null,
  usable: (el: HTMLElement) => boolean = shown,
): HTMLElement | null {
  if (!root) return null;
  return Array.from(root.querySelectorAll<HTMLElement>('[data-reading]')).find(usable) ?? null;
}

/** The grade answer that is the export as printed: what the program writes without an answer. */
export const asPrinted = (kind: string) => (kind === 'notch-lone' ? 'only' : 'intended');

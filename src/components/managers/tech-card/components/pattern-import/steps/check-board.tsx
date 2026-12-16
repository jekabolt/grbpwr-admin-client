import './check-panel.css';
import { AnswerStatus, PanelCount, PanelSections, OperatorQuestion } from '../operator-panel';
// Check by size (b9, owner 7 Dec 2026 — check-built-outlines-mockup.html). Left: one row per piece
// (_L and _R one row), how its sizes were closed and how many are confirmed. Middle: the whole piece
// — every printed line grey, the selected size's cut coloured by where each stretch came from.
// Right: «Size N was <how>. Is this the outline you would cut?», the stretches with their lengths
// (a click frames one), the piece's remarks on the size as lines, the places the program measured
// on a size it read (they open the place window, place-view.tsx), and «Yes — confirm size N» /
// «No — mend it on Pieces». A size is confirmed as a whole (confirm-sizes.ts): the gate gets per
// block what the piece's confirmation gave it. What goes into the file without a confirmation is
// listed, folded, under it — display only.
import { placeOutline } from 'lib/pattern-import/pieces/ink-contour/corner';
import { type PieceTarget, writtenTarget } from '../piece-focus';
export { rankOfSize } from '../piece-focus';
import { outlineLocations, remarkLines } from './outline-reasons';
import { mendOutcome } from './check-mend-outcome';
import { leftPlaces } from './pieces-left';
import { useEffect, useState } from 'react';
import type {
  CheckConfirmation,
  DraftScope,
  GateCheckId,
  GatePlace,
  GateReport,
  PieceEdit,
} from 'lib/pattern-import/types';
import { type PieceToConfirm } from 'lib/pattern-import/gate/confirm';
import { Button, Chip, ChipRow, GroupLabel, Text } from 'ui';
import {
  fmt,
  HOW_WORD,
  howClosed,
  howSentence,
  noteOn,
  notCheckedNote,
  programMendRows,
  remarkLine,
  WITNESS_WORD,
  stretchesOf,
  writtenRing,
  type How,
} from './check-piece-model';
import { KindLegend, StretchList, WholePiece } from './check-piece';
import { FlatBoard, type FlatPiece } from './flat-board';
import { flatMarks } from './pieces-flat';
import { confirmSizes, unconfirmSize } from './confirm-sizes';
import { sideOf } from './not-checked-rows';
import type { ImportSessionApi } from '../use-import-session';
import { plural } from '../stages';
import { Fold, Panel, useQuizSlot } from '../ui-bits';
import {
  InkDefs,
  PlaceWindow,
  decidedWords,
  placeOnSheet,
  placeWords,
  whereWords,
  type PlaceView,
} from './place-view';

type Session = ImportSessionApi['session'];

/** One picture: every check that named this place of this block. */
type Spot = {
  key: string;
  identity: string;
  block: string;
  size: string;
  text: string;
  checks: GateCheckId[];
  place: GatePlace | null;
  mm: number | null;
  view: PlaceView | null;
  /** The size carries an operator's decision: after the others (b9 remark a). */
  decided: boolean;
  /** From a confirmation already given: was it opened then (undefined = an old file: unknown). */
  seenThen?: boolean;
};

/** A place's own key: the block and the written point (a place named by two checks is one). */
const placeKey = (block: string, p: GatePlace | null, check: GateCheckId) =>
  p ? `${block}|${p.at[0]}|${p.at[1]}` : `${block}|${check}`;

const howFar = (s: Spot) => (s.view ? s.mm ?? Infinity : -1);

function spotsOf(
  session: Session,
  scope: DraftScope,
  items: readonly { check: GateCheckId; block: string; place: GatePlace | null }[],
  identity: string,
  piece: string,
  seen?: (p: GatePlace) => boolean | undefined,
  gaps: readonly GatePlace[] = [],
): Spot[] {
  const byKey = new Map<string, Spot>();
  for (const x of items) {
    const key = placeKey(x.block, x.place, x.check);
    const had = byKey.get(key);
    if (had) {
      if (!had.checks.includes(x.check)) had.checks.push(x.check);
      continue;
    }
    const size =
      scope.manifest.blocks.find((b) => b.block === x.block)?.sizeToken ??
      x.block.split('_').pop() ??
      x.block;
    const at = x.place ? placeOnSheet(session, scope, x.place) : null;
    const decided = decidedWords(at?.candidate);
    const gapMm = gaps.find(
      (g) => g.block === x.block && g.at[0] === x.place?.at[0] && g.at[1] === x.place?.at[1],
    )?.mm;
    byKey.set(key, {
      key,
      identity,
      block: x.block,
      size,
      text: x.place ? '' : piece,
      checks: [x.check],
      place: x.place,
      mm: x.place?.mm ?? null,
      decided: !!decided,
      ...(x.place && seen ? { seenThen: seen(x.place) } : {}),
      view: at
        ? {
            key,
            seed: at.seed,
            rank: at.rank,
            at: at.at,
            piece,
            size,
            why: placeWords([x.check], x.place?.mm ?? null),
            ...(decided ? { decided } : {}),
            ...(gapMm != null ? { gapMm } : {}),
            ...(at.offMm > 2
              ? {
                  note: 'The piece is written unfolded; the picture shows the half that is printed.',
                }
              : {}),
          }
        : null,
    });
  }
  const spots = [...byKey.values()];
  for (const s of spots) {
    const why = s.checks.some((c) =>
      ['G3-coverage', 'G4-hausdorff', 'G22-identity', 'G4-shared'].includes(c),
    )
      ? placeWords(s.checks, s.mm)
      : ([s.place?.what ?? '', ''] as [string, string]);
    s.text = [why[0], s.place && whereWords(s.place.rel), s.mm != null && `${s.mm} mm`]
      .filter(Boolean)
      .join(' · ');
    if (s.view) s.view.why = why;
  }
  // worst first; a size the operator decided after the others; a block without a place last
  return spots.sort((a, b) => Number(a.decided) - Number(b.decided) || howFar(b) - howFar(a));
}

export function sizePlaces(
  session: Session,
  scope: DraftScope,
  report: GateReport,
  b: DraftScope['manifest']['blocks'][number],
  piece: string,
  row?: PieceToConfirm,
  confirmation?: CheckConfirmation,
  gaps?: GatePlace[],
): Spot[] {
  const items = (row?.items ?? []).filter((x) => x.block === b.block && x.place);
  const checks = report.checks.filter((c) => !c.ok || c.confirmed?.includes(b.block));
  for (const c of checks) {
    for (const place of c.places ?? [])
      if (place.block === b.block) items.push({ block: b.block, check: c.id, place });
  }
  for (const place of confirmation?.places ?? []) {
    if (
      place.block !== b.block ||
      items.some(
        (x) => x.place && placeKey(b.block, x.place, x.check) === placeKey(b.block, place, x.check),
      )
    )
      continue;
    items.push({ block: b.block, check: 'G4-hausdorff', place });
  }
  const spots = spotsOf(
    session,
    scope,
    items,
    b.identity,
    piece,
    (p) =>
      confirmation?.places?.find(
        (q) => q.block === p.block && q.at[0] === p.at[0] && q.at[1] === p.at[1],
      )?.seen,
    gaps,
  );
  const target = writtenTarget(scope, session.semantics?.pieces ?? [], b.block, '');
  const candidate = session.pieces?.families
    .find((f) => f.seed === target?.seed)
    ?.candidates.find((c) => c.rank === target?.rank);
  const add = (
    key: string,
    text: string,
    at?: PlaceView['at'],
    mm: number | null = null,
    checks: GateCheckId[] = [],
    gapMm?: number,
  ) => {
    const existing = at && spots.find((s) => s.view?.at.x === at.x && s.view.at.y === at.y);
    if (existing?.view) {
      if (gapMm != null) existing.view.gapMm = gapMm;
      existing.text += ` · ${text}`;
      existing.view.why = [existing.text, ''];
      return;
    }
    const view: PlaceView | null =
      candidate && at
        ? {
            key,
            seed: candidate.seed,
            rank: candidate.rank,
            at,
            piece,
            size: b.sizeToken,
            why: [text, ''],
            gapMm,
          }
        : null;
    spots.push({
      key,
      text,
      identity: b.identity,
      block: b.block,
      size: b.sizeToken,
      checks,
      place: null,
      mm,
      view,
      decided: !!candidate?.operatorAccepted,
    });
  };
  for (const c of checks) {
    const turns =
      c.shapeIssues?.filter((i) => i.identity === b.identity && i.size === b.sizeToken) ?? [];
    for (const i of turns) {
      const on = placeOnSheet(session, scope, {
        block: b.block,
        at: [i.at.x, i.at.y],
        rel: [0, 0],
        mm: i.mm,
        what: i.why,
      });
      add(
        `${b.block}/turn/${i.at.x}/${i.at.y}`,
        `${i.kind === 'extra-turn' ? 'An extra corner here' : 'A corner the other sizes have is missing here'} · ${i.mm} mm`,
        on?.at,
        i.mm,
      );
    }
    if (
      c.ok ||
      turns.length ||
      spots.some((s) => s.checks.includes(c.id)) ||
      !c.blocks.some((k) => k === b.block || k === b.identity)
    )
      continue;
    const text = remarkLine(
      c.id,
      noteOn(c.note || 'failed', c.blocks, new Set([b.block, b.identity])),
    );
    if (text) add(`${b.block}/${c.id}`, text, undefined, null, [c.id]);
  }
  for (const gap of gaps ?? []) {
    if (gap.block !== b.block) continue;
    const on = placeOnSheet(session, scope, gap);
    add(
      `${b.block}/gap/${gap.at.join('/')}`,
      gap.mm == null ? 'No print under the cut' : `No print under ${gap.mm} mm of the cut`,
      on?.at,
      gap.mm,
      [],
      gap.mm ?? undefined,
    );
  }
  const issues = candidate?.operatorAccepted?.guard.issues ?? [];
  const located = issues.filter((i) => Number.isFinite(i.at?.x) && Number.isFinite(i.at?.y));
  for (const l of outlineLocations(located, candidate?.operatorCorner ?? [])) {
    const text = remarkLines(l.indices.map((j) => located[j])).join(' · ');
    const fault = located[l.issue];
    add(`${b.block}/guard/${fault.kind}/${fault.at.x}/${fault.at.y}`, text, fault.at, fault.mm);
  }
  for (const [i, f] of issues.entries())
    if (!located.includes(f)) add(`${b.block}/guard/row/${i}`, remarkLines([f]).join(' · '));
  return spots;
}

/** What a picture's caption says the place is. */
const STATE_WORD = {
  kept: 'kept as it is ✓',
  mended: 'mended by you ✓',
  opened: 'looked at',
} as const;
type SpotState = keyof typeof STATE_WORD;

type EditingSpot = {
  identity: string;
  key: string;
  /** «no — mend it here»: the size's own places only, and what to say after the new report */
  mend?: { size: string; confirmed: string[] };
  /** No measured place: the size's own outline place, opened on «draw it myself». */
  own?: PlaceView;
};

/** Keep this spot and visit the next unanswered spot, including spots already inspected. */
export function keepSpot(
  state: Map<string, SpotState>,
  keys: readonly string[],
  key: string,
  at: number,
): string | null {
  state.set(key, 'kept');
  for (let offset = 1; offset < keys.length; offset++) {
    const next = keys[(at + offset) % keys.length];
    const answer = state.get(next);
    if (answer === 'kept' || answer === 'mended') continue;
    state.set(next, 'opened');
    return next;
  }
  return null;
}

export function CheckBoard({
  api,
  scope,
  report,
  rows,
  name,
  noPrint,
  side,
  filePicker,
  otherBlocked,
  fileQuestion,
  fileBlocked,
  questionCanvas,
  questionRows,
  onChooseSize,
  onFixInPieces,
  warnings,
}: {
  api: ImportSessionApi;
  scope: DraftScope;
  report: GateReport;
  rows: readonly PieceToConfirm[];
  name: (identity: string) => string;
  noPrint: readonly { identity: string; places: GatePlace[] }[];
  /** The check step's own panel (other questions, the storage, the files) under the pieces. */
  side: React.ReactNode;
  otherBlocked?: boolean;
  filePicker?: React.ReactNode;
  fileBlocked?: boolean;
  fileQuestion?: React.ReactNode;
  questionCanvas?: React.ReactNode;
  questionRows?: React.ReactNode;
  onChooseSize?: () => void;
  onFixInPieces?: (target: PieceTarget) => void;
  warnings?: React.ReactNode;
}) {
  const { session } = api;
  const scopeKey = scope.target.scopeKey;
  const given: CheckConfirmation[] = api.checkConfirmations[scopeKey] ?? [];
  // the step unmounts while the files are written again: what was looked at lives in the slot
  const memo = useQuizSlot(`check-board/${scopeKey}`, () => ({
    state: new Map<string, SpotState>(),
    lastKeep: null as {
      editing: EditingSpot;
      key: string;
      number: number;
      previous: SpotState | undefined;
      report: GateReport;
    } | null,
    answer: null as {
      key: string;
      size: string;
      label: string;
      before: CheckConfirmation[];
      after: CheckConfirmation[];
    } | null,
    section: null as 'outline' | 'mended' | 'file' | null,
    showFinished: false,
    inspecting: false,
    /** Owner 16 Dec: the step opens on every piece flat (CLO3D view); a piece click leaves it. */
    flat: true,
    flatSize: null as string | null,
    piece: null as string | null,
    size: null as string | null,
    editing: null as EditingSpot | null,
    /** The last mend saved from «mend it here», until the size is left. */
    after: null as {
      number: number;
      beforeEdits: PieceEdit[];
      appliedEdits: PieceEdit[];
      identity: string;
      size: string;
      confirmed: string[];
      key?: string;
      report: GateReport;
    } | null,
    /** The stretch of the right panel's list framed in the picture (-1 = the whole piece). */
    pick: -1,
    /** The program's mend framed in the picture (-1 = none). */
    mend: -1,
    /** Selected map marker, keyed to its written block and place. */
    place: null as string | null,
  }));
  const [viewReset, setViewReset] = useState(0);
  const [, render] = useState(0);
  const redraw = () => render((n) => n + 1);

  const lastKeep = memo.lastKeep?.report === report ? memo.lastKeep : null;
  const undoKeep = () => {
    if (
      api.session.busy ||
      api.writeStorage.rewriting ||
      !lastKeep ||
      memo.state.get(lastKeep.key) !== 'kept'
    )
      return;
    if (lastKeep.previous) memo.state.set(lastKeep.key, lastKeep.previous);
    else memo.state.delete(lastKeep.key);
    memo.editing = lastKeep.editing;
    memo.lastKeep = null;
    redraw();
  };
  const lastAnswer = memo.answer;
  const undoAnswer = () => {
    if (!lastAnswer || api.session.busy || api.writeStorage.rewriting) return;
    memo.answer = null;
    memo.piece = lastAnswer.key;
    memo.size = lastAnswer.size;
    memo.place = null;
    memo.mend = -1;
    memo.pick = -1;
    void api.dispatch({
      type: 'check-confirm-group',
      scopeKey,
      identities: lastAnswer.after.map((c) => c.identity),
      confirmations: lastAnswer.before,
    });
    redraw();
  };
  const answerWritten =
    !!lastAnswer &&
    !api.writeStorage.rewriteError &&
    lastAnswer.after.every((c) => given.find((x) => x.identity === c.identity)?.at === c.at);
  useEffect(() => {
    if (!lastKeep && (!answerWritten || memo.editing || fileQuestion)) return;
    const undo = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== 'z' ||
        event.defaultPrevented
      )
        return;
      if (
        document.querySelector('[data-place-drawing="true"]') ||
        api.session.busy ||
        api.writeStorage.rewriting
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input,textarea'))
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (lastKeep) undoKeep();
      else undoAnswer();
    };
    window.addEventListener('keydown', undo, true);
    return () => window.removeEventListener('keydown', undo, true);
  });
  const keptStatus = lastKeep && (
    <AnswerStatus className='pieces-panel-result'>
      <span>Kept: place {lastKeep.number}</span>
      <Button
        variant='underline'
        size='xs'
        disabled={!!api.session.busy || api.writeStorage.rewriting}
        onClick={undoKeep}
      >
        Undo <kbd>⌘Z</kbd>
      </Button>
    </AnswerStatus>
  );
  function pieceTitle(identity: string) {
    return `${identity} — ${name(identity).toUpperCase()}`;
  }

  const busy = !!session.busy || api.writeStorage.rewriting;

  // ── check by size (b9, 7 Dec — check-built-outlines-mockup.html) ──────────────────────────────
  // the size by the name on its chip (the card's token); the file's label only when there is none
  const labelOfRank = (r: number) =>
    scope.manifest.sizes.find((z) => z.rank === r)?.token ??
    session.sizes?.run.sizes.find((z) => z.rank === r)?.label ??
    `#${r + 1}`;
  const sizeOf = (block: string) =>
    scope.manifest.blocks.find((b) => b.block === block)?.sizeToken ?? block.split('_').pop()!;
  const candOf = (identity: string, token: string) => {
    const block = scope.manifest.blocks.find(
      (b) => b.identity === identity && b.sizeToken === token,
    );
    const target = block && writtenTarget(scope, session.semantics?.pieces ?? [], block.block, '');
    return session.pieces?.families
      .find((f) => f.seed === target?.seed)
      ?.candidates.find((c) => c.rank === target?.rank);
  };
  /** One row per piece: the two hands of a piece (_L, _R) are one row. */
  const groups = (() => {
    const out = new Map<string, { key: string; identities: string[]; sizes: string[] }>();
    for (const b of scope.manifest.blocks) {
      const key = b.identity.replace(/_[LR]$/, '');
      const g = out.get(key) ?? { key, identities: [], sizes: [] };
      if (!g.identities.includes(b.identity)) g.identities.push(b.identity);
      if (!g.sizes.includes(b.sizeToken)) g.sizes.push(b.sizeToken);
      out.set(key, g);
    }
    return [...out.values()];
  })();
  type Group = (typeof groups)[number];
  const rowOf = (identity: string) => rows.find((r) => r.identity === identity) ?? null;
  const givenOf = (identity: string) => given.find((c) => c.identity === identity) ?? null;
  /** open: something left to confirm; confirmed: by the operator; nothing: none was asked. */
  const sizeState = (g: Group, t: string): 'open' | 'confirmed' | 'nothing' => {
    if (g.identities.some((id) => rowOf(id)?.items.some((x) => sizeOf(x.block) === t)))
      return 'open';
    const had = g.identities.some((id) => {
      const c = givenOf(id);
      return (
        !!c && (c.sizes?.some((z) => z.size === t) || c.blocks.some((b) => sizeOf(b.block) === t))
      );
    });
    return had ? 'confirmed' : 'nothing';
  };
  const sidesOf = (g: Group) =>
    g.identities.length > 1
      ? ' · L and R'
      : sideOf(g.identities[0])
        ? ` · ${sideOf(g.identities[0])}`
        : '';
  const howLine = (g: Group) => {
    const n = new Map<How, number>();
    for (const t of g.sizes) {
      const c = candOf(g.identities[0], t);
      if (c) n.set(howClosed(c), (n.get(howClosed(c)) ?? 0) + 1);
    }
    return [...n].map(([h, k]) => `${k} ${HOW_WORD[h]}`).join(' · ');
  };
  // b9/6f, 7 Dec: a piece where nothing was asked is not «confirmed» — the head says the three apart
  const openCount = (g: Group) => g.sizes.filter((t) => sizeState(g, t) === 'open').length;
  const pending = groups.filter((g) => openCount(g));
  const finished = groups.filter((g) => !openCount(g));
  const totalOpen = pending.reduce((n, g) => n + openCount(g), 0);
  const group =
    groups.find((g) => g.key === memo.piece) ??
    groups.find((g) => g.sizes.some((t) => sizeState(g, t) === 'open')) ??
    groups[0];
  if (!group) return null;
  // the size on screen: the one picked, else the first still open, else the first
  const size =
    (memo.size && group.sizes.includes(memo.size) ? memo.size : null) ??
    group.sizes.find((t) => sizeState(group, t) === 'open') ??
    group.sizes[0];
  const blocksHere = scope.manifest.blocks.filter(
    (b) => group.identities.includes(b.identity) && b.sizeToken === size,
  );
  const placesHere = blocksHere.flatMap((b) =>
    sizePlaces(
      session,
      scope,
      report,
      b,
      pieceTitle(b.identity),
      rowOf(b.identity) ?? undefined,
      givenOf(b.identity) ?? undefined,
      noPrint.find((n) => n.identity === b.identity)?.places,
    ),
  );
  const own = memo.editing?.own;
  const editId = memo.editing?.identity;
  const pictured = own ? [] : placesHere.filter((s) => s.view);
  const editing = own ? 0 : pictured.findIndex((s) => s.key === memo.editing?.key);
  const piecesPanel = (
    <div aria-label='Pieces' className='flex flex-col'>
      {!totalOpen && (
        <Button
          variant='underline'
          size='xs'
          aria-expanded={memo.showFinished}
          onClick={() => {
            memo.showFinished = !memo.showFinished;
            redraw();
          }}
        >
          {plural(groups.length, 'piece')} · {memo.showFinished ? 'hide' : 'show'}
        </Button>
      )}
      {(totalOpen || memo.showFinished ? [...pending, ...finished] : []).map((g) => {
        const done = g.sizes.filter((t) => sizeState(g, t) !== 'open').length;
        return (
          <div
            key={g.key}
            className={
              g === group && !fileQuestion && openCount(g) ? 'check-active-piece bg-pageBg' : ''
            }
          >
            <Button
              variant='simpleReverse'
              className='flex h-auto w-full flex-col items-stretch gap-0.5 whitespace-normal border-b border-hairline px-2 py-2 text-left'
              data-testid='check-board-piece'
              onClick={() => {
                memo.inspecting = true;
                onChooseSize?.();
                memo.lastKeep = null;
                memo.flat = false;
                memo.piece = g.key;
                memo.size = null;
                memo.place = null;
                memo.mend = -1;
                memo.editing = null;
                memo.pick = -1;
                redraw();
              }}
            >
              <span className='flex w-full justify-between gap-2'>
                <span className='min-w-0 truncate'>
                  {pieceTitle(g.identities[0]).replace(/_[LR] — /, ' — ')}
                  {sidesOf(g)}
                </span>
                <span
                  hidden={g === group && !fileQuestion && done < g.sizes.length}
                  className={
                    done < g.sizes.length
                      ? 'shrink-0 whitespace-nowrap text-error'
                      : 'shrink-0 whitespace-nowrap text-labelColor'
                  }
                >
                  {done < g.sizes.length
                    ? plural(g.sizes.length - done, 'size')
                    : g.sizes.some((t) => sizeState(g, t) === 'confirmed')
                      ? '✓ Confirmed'
                      : 'No confirmation needed'}
                </span>
              </span>
              <span className='sr-only'>{howLine(g)}</span>
            </Button>
            {g === group && !fileQuestion && !!openCount(g) && (
              <div className='flex flex-wrap gap-1 px-3 pb-2'>
                {g.sizes
                  .filter((t) => sizeState(g, t) === 'open')
                  .map((t) => (
                    <Button
                      key={t}
                      variant='simpleReverse'
                      size='xs'
                      aria-pressed={t === size}
                      className='border border-dashed border-error px-1 text-error aria-pressed:bg-error aria-pressed:text-bgColor'
                      onClick={() => pickSize(t)}
                    >
                      {t}
                    </Button>
                  ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
  const kept = report.checks.find((c) => c.id === 'G25-sizes-kept');
  const reads = report.checks.filter((c) => c.id === 'G1-roundtrip' || c.id === 'G27-simple-cut');
  // b9, 7 Dec: the lines the operator ignored («ignore this line») — per piece, the most of a size
  const ignoredBy = new Map<string, number>();
  for (const b of scope.manifest.blocks)
    if (b.linesIgnored)
      ignoredBy.set(b.identity, Math.max(ignoredBy.get(b.identity) ?? 0, b.linesIgnored));
  const filePanel = (
    <Panel title='file' bodyClassName='flex flex-col gap-2 p-2'>
      <span className='flex flex-col gap-0.5'>
        <span className='flex justify-between gap-2'>
          <Text size='micro' component='span'>
            {plural(scope.manifest.blocks.length, 'outline')} in the file
          </Text>
          <Text size='micro' component='span'>
            {kept?.ok === false ? '! sizes missing' : '✓ none lost'}
          </Text>
        </span>
        <Text size='micro' variant='label' component='p'>
          {kept?.ok === false
            ? `${plural(kept.blocks.length, 'size')} not in the file. Close them on pieces, or mark them not in the file.`
            : 'every size of every piece is in the file'}
        </Text>
      </span>
      <span className='flex flex-col gap-0.5'>
        <span className='flex justify-between gap-2'>
          <Text size='micro' component='span'>
            reads back
          </Text>
          <Text size='micro' component='span'>
            {reads.every((c) => c.ok) ? '✓ closed' : '! does not'}
          </Text>
        </span>
        <Text size='micro' variant='label' component='p'>
          {reads.every((c) => c.ok)
            ? 'each cut is one closed line; seam and grain present'
            : 'A cut does not read back as one closed line. Mend it on pieces.'}
        </Text>
      </span>
      {ignoredBy.size > 0 && (
        <span className='flex flex-col gap-0.5' data-testid='check-ignored-lines'>
          <span className='flex justify-between gap-2'>
            <Text size='micro' component='span'>
              ignored by the operator
            </Text>
            <Text size='micro' component='span'>
              {plural(ignoredBy.size, 'piece')}
            </Text>
          </span>
          <Text size='micro' variant='label' component='p'>
            {`${plural(
              [...ignoredBy.values()].reduce((a, n) => a + n, 0),
              'line',
            )} you ignored: no hole or inner line is written for them.`}
          </Text>
        </span>
      )}
    </Panel>
  );
  if (editing >= 0)
    return (
      <>
        <InkDefs session={session} />
        <PlaceWindow
          api={api}
          places={own ? [own] : pictured.map((s) => s.view!)}
          index={editing}
          statusLine={keptStatus}
          startDrawing={!!own}
          onIndex={(i) => {
            const s = pictured[i];
            if (!s) return;
            if (!memo.state.has(s.key)) memo.state.set(s.key, 'opened');
            memo.editing = { ...memo.editing, identity: s.identity, key: s.key };
            redraw();
          }}
          onKeep={(v) => {
            if (memo.editing && memo.state.get(v.key) !== 'kept') {
              memo.lastKeep = {
                key: v.key,
                editing: { ...memo.editing },
                previous: memo.state.get(v.key),
                number: editing + 1,
                report,
              };
            }
            const next = keepSpot(
              memo.state,
              pictured.map((s) => s.key),
              v.key,
              editing,
            );
            memo.editing =
              next && !own
                ? {
                    ...memo.editing,
                    identity: pictured.find((s) => s.key === next)!.identity,
                    key: next,
                  }
                : null;
            redraw();
          }}
          onBack={() => {
            memo.editing = null;
            redraw();
          }}
          commit={(edits: PieceEdit[]) => {
            memo.lastKeep = null;
            const cur = pictured[editing];
            const m = memo.editing?.mend;
            if (m && editId) {
              memo.after =
                edits.length >= api.inputs.edits.length
                  ? {
                      identity: editId,
                      ...m,
                      number: editing + 1,
                      beforeEdits: api.inputs.edits,
                      appliedEdits: edits,
                      key: cur?.key,
                      report,
                    }
                  : null;
              memo.piece = group?.key ?? null;
              memo.size = m.size;
              memo.editing = null;
            }
            if (cur && edits.length > api.inputs.edits.length) memo.state.set(cur.key, 'mended');
            if (cur && edits.length < api.inputs.edits.length) memo.state.set(cur.key, 'opened');
            redraw();
            void api.editPlace(edits);
          }}
          ifNothing='The black line is written as it is, and the piece stays unconfirmed until you confirm it.'
        />
      </>
    );

  const selectedPlace = pictured.find((spot) => spot.key === memo.place) ?? pictured[0];
  const placeNumber = pictured.indexOf(selectedPlace) + 1;
  const notes = new Map<string, Set<string>>();
  for (const spot of placesHere) {
    if (spot.view) continue;
    if (
      spot.checks.length &&
      spot.checks.every((id) => id.startsWith('G4-') || id.startsWith('G5-'))
    )
      continue;
    const hands = notes.get(spot.text) ?? new Set<string>();
    const hand = sideOf(spot.identity);
    if (hand) hands.add(hand === 'L' ? 'Left half' : 'Right half');
    notes.set(spot.text, hands);
  }
  const shownIdentity =
    selectedPlace?.identity ??
    group.identities.find((id) => candOf(id, size)) ??
    group.identities[0];
  const cand = candOf(shownIdentity, size);
  const stretches = cand ? stretchesOf(cand, labelOfRank) : [];
  const rings = group.sizes.flatMap((t) => {
    const c = candOf(shownIdentity, t);
    const r = c ? writtenRing(c) : undefined;
    return r ? [r] : [];
  });
  const state = sizeState(group, size);
  // state 3: the places the program mended itself on this size, each shown and undone on its own
  const mends = cand ? programMendRows(cand) : [];
  const sizeBlocks = new Set(blocksHere.map((b) => b.block));
  // owner, 7 Dec: «not confirm all, but all sizes of one piece at once» — the open ones
  const openSizes = group.sizes.filter((t) => sizeState(group, t) === 'open');
  const unseenPlaces = new Set<string>();
  for (const id of group.identities) {
    for (const item of rowOf(id)?.items ?? []) {
      if (!item.place || !openSizes.includes(sizeOf(item.block))) continue;
      const key = placeKey(item.block, item.place, item.check);
      if (!memo.state.has(key)) unseenPlaces.add(key);
    }
  }
  const confirmSizesOf = (ts: readonly string[]) => {
    const before: CheckConfirmation[] = [];
    const after: CheckConfirmation[] = [];
    const at = new Date();
    for (const id of group.identities) {
      const row = rowOf(id);
      if (!row) continue;
      const sizes = ts.filter((t) => row.items.some((x) => sizeOf(x.block) === t));
      if (!sizes.length) continue;
      const previous = givenOf(id);
      if (previous) before.push(previous);
      after.push(
        confirmSizes(
          row,
          previous,
          sizeOf,
          sizes,
          at,
          (p) => !!memo.state.get(placeKey(p.block, p, 'G4-hausdorff')),
        ),
      );
    }
    if (!after.length || busy) return;
    memo.lastKeep = null;
    memo.inspecting = false;
    memo.answer = {
      key: group.key,
      size,
      label:
        ts.length === 1 ? `${group.key} · size ${ts[0]}` : `${ts.length} sizes of ${group.key}`,
      before,
      after,
    };
    const nextGroup = group.sizes.some((t) => !ts.includes(t) && sizeState(group, t) === 'open')
      ? group
      : pending.find((g) => g !== group);
    memo.piece = nextGroup?.key ?? group.key;
    memo.size =
      nextGroup?.sizes.find(
        (t) => sizeState(nextGroup, t) === 'open' && (nextGroup !== group || !ts.includes(t)),
      ) ?? size;
    memo.place = null;
    memo.pick = -1;
    memo.mend = -1;
    memo.after = null;
    void api.dispatch({
      type: 'check-confirm-group',
      scopeKey,
      identities: after.map((c) => c.identity),
      confirmations: after,
    });
    redraw();
  };
  const undoSize = () => {
    memo.answer = null;
    const at = new Date();
    const confirmations = given
      .filter((c) => group.identities.includes(c.identity))
      .map((c) => unconfirmSize(c, sizeOf, size, at));
    void api.dispatch({
      type: 'check-confirm-group',
      scopeKey,
      identities: confirmations.map((c) => c.identity),
      confirmations,
    });
    redraw();
  };
  // «no — mend it here» (owner, Leah 8 Dec): the place window on Check, on this size's worst place;
  // a size held with no measured place opens on its own outline, on «draw it myself»
  const mendHere = (t: string, picked?: Spot) => {
    memo.answer = null;
    const confirmed = group.sizes.filter((z) => z !== t && sizeState(group, z) !== 'open');
    const worst = picked ?? pictured.slice().sort((a, b) => howFar(b) - howFar(a))[0];
    memo.flat = false;
    memo.piece = group.key;
    memo.lastKeep = null;
    memo.size = t;
    if (worst) {
      if (!memo.state.has(worst.key)) memo.state.set(worst.key, 'opened');
      memo.editing = {
        identity: worst.identity,
        key: worst.key,
        mend: { size: t, confirmed },
      };
    } else {
      const c = candOf(shownIdentity, t);
      const family = c ? session.pieces?.families.find((f) => f.seed === c.seed) : undefined;
      const place =
        c && family
          ? leftPlaces(
              { family, candidate: c, key: `check/${c.seed}/${c.rank}` },
              name(shownIdentity),
              t,
            )[0]
          : undefined;
      if (!place) return;
      memo.editing = {
        identity: shownIdentity,
        key: place.key,
        mend: { size: t, confirmed },
        own: place,
      };
    }
    redraw();
  };
  const after =
    memo.after &&
    memo.after.size === size &&
    group.identities.includes(memo.after.identity) &&
    memo.after.report !== report &&
    !busy
      ? mendOutcome(
          size,
          memo.after.key
            ? Number(placesHere.some((p) => p.key === memo.after?.key))
            : placesHere.length,
          memo.after.confirmed,
          group.sizes.filter((z) => sizeState(group, z) === 'open'),
        )
      : null;
  const nextSize = group.sizes.find((t) => t !== size && sizeState(group, t) === 'open');
  const pick = (i: number) => {
    memo.pick = i;
    memo.mend = -1;
    memo.place = null;
    redraw();
  };
  const pickMend = (i: number) => {
    memo.mend = memo.mend === i ? -1 : i;
    memo.pick = -1;
    memo.place = null;
    redraw();
  };
  const pickPlace = (spot: Spot) => {
    memo.place = spot.key;
    memo.pick = -1;
    memo.mend = -1;
    redraw();
  };
  const pickSize = (t: string) => {
    memo.inspecting = true;
    memo.lastKeep = null;
    memo.size = t;
    memo.pick = -1;
    memo.mend = -1;
    memo.place = null;
    redraw();
  };
  const noPrintHere = group.identities.flatMap(
    (id) => noPrint.find((r) => r.identity === id)?.places ?? [],
  );
  const sharedItems = group.identities
    .flatMap((id) => rowOf(id)?.items ?? [])
    .filter((x) => x.check === 'G4-shared' && sizeBlocks.has(x.block));
  const kinds = [
    noPrintHere.length && {
      word: 'no print under the cut',
      lines: (() => {
        const mm = noPrintHere.filter((p) => sizeBlocks.has(p.block)).map((p) => p.mm ?? 0);
        return mm.length
          ? [
              `${plural(mm.length, 'stretch', 'stretches')} of this size's cut, ${Math.round(mm.reduce((a, x) => a + x, 0))} mm in all (longest ${Math.round(Math.max(...mm))} mm). Look at them in the picture; nothing to do if the cut is right.`,
            ]
          : [];
      })(),
    },
    sharedItems.length && {
      word: 'stretches along a line you declared shared',
      lines: [
        `${plural(sharedItems.length, 'stretch', 'stretches')} of this size follow a line you declared shared. Undo it on pieces if the line is not shared.`,
      ],
    },
  ].filter((k): k is { word: string; lines: string[] } => !!k && k.lines.length > 0);

  const needsSource = !!cand && !placeOutline(cand);
  const placeAction = (selectedPlace || state === 'open') && (
    <Button
      variant='secondary'
      size='lg'
      disabled={busy || (!selectedPlace && !cand) || (needsSource && !onFixInPieces)}
      data-testid={selectedPlace ? 'check-board-spot-open' : 'check-mend-size'}
      onClick={() => {
        if (needsSource)
          onFixInPieces?.({
            seed: cand.seed,
            rank: cand.rank,
            at: selectedPlace?.view?.at,
            why: 'Review the source outline on Pieces.',
          });
        else mendHere(size, selectedPlace);
      }}
    >
      {needsSource ? 'Review on Pieces' : selectedPlace ? `Mend place ${placeNumber}` : 'Mend it'}
    </Button>
  );
  const remaining = `${plural(openSizes.length, 'size')} left`;
  const bulkSummary = unseenPlaces.size
    ? `${remaining} · ${plural(unseenPlaces.size, 'place')} not looked at`
    : remaining;
  const ready =
    !totalOpen &&
    !memo.inspecting &&
    !memo.after &&
    !fileQuestion &&
    !busy &&
    !api.writeStorage.rewriteError &&
    !report.checks.some((c) => !c.ok && c.severity === 'block') &&
    (given.length > 0 || !placesHere.length);
  const title = `${pieceTitle(group.identities[0]).replace(/_[LR] — /, ' — ')}${sidesOf(group)} · size ${size}`;
  // the flat board: every piece of the card in one size, named as the list on the right names it
  const flatTokens = [...scope.manifest.sizes]
    .sort((a, b) => a.rank - b.rank)
    .map((z) => z.token)
    .filter((t) => groups.some((g) => g.sizes.includes(t)));
  const flatToken =
    (memo.flatSize && flatTokens.includes(memo.flatSize) ? memo.flatSize : null) ?? size;
  const flatPieces: FlatPiece[] = groups.map((g) => ({
    key: g.key,
    label: `${pieceTitle(g.identities[0]).replace(/_[LR] — /, ' — ')}${sidesOf(g)}`,
    sizes: g.sizes,
    shape: (t) => {
      const c = g.identities.map((id) => candOf(id, t)).find(Boolean);
      if (!c) return null;
      return {
        outer: c.outer.length >= 3 ? c.outer : null,
        lines: c.printedFragments,
        marks: flatMarks(c.seed, c, session.semantics),
      };
    },
  }));
  return (
    <div
      className='grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(15rem,45%)_minmax(16rem,1fr)] gap-2 overflow-auto md:grid-cols-[minmax(0,1fr)_22.5rem] md:gap-6 md:grid-rows-1 [&>*]:min-h-0 [&>*]:min-w-0'
      data-testid='check-board'
    >
      <InkDefs session={session} />
      {fileQuestion ? (
        questionCanvas
      ) : memo.flat && !memo.editing ? (
        <Panel title={`All pieces · size ${flatToken}`} bodyClassName='flex min-h-0 flex-col p-2'>
          <FlatBoard
            pieces={flatPieces}
            sizes={flatTokens}
            size={flatToken}
            onSize={(t) => {
              memo.flatSize = t;
              redraw();
            }}
            onPick={(key) => {
              memo.inspecting = true;
              onChooseSize?.();
              memo.lastKeep = null;
              memo.flat = false;
              memo.piece = key;
              memo.size = groups.find((g) => g.key === key)?.sizes.includes(flatToken)
                ? flatToken
                : null;
              memo.place = null;
              memo.mend = -1;
              memo.editing = null;
              memo.pick = -1;
              redraw();
            }}
          />
        </Panel>
      ) : (
        <Panel
          title={title}
          aside={
            <>
              <Button
                variant='underline'
                size='xs'
                data-testid='check-reset-view'
                onClick={() => {
                  pick(-1);
                  setViewReset((n) => n + 1);
                }}
              >
                Whole piece
              </Button>
              <Button
                variant='underline'
                size='xs'
                data-testid='flat-board-back'
                onClick={() => {
                  memo.flat = true;
                  memo.editing = null;
                  redraw();
                }}
              >
                All pieces
              </Button>
            </>
          }
          bodyClassName='flex min-h-0 flex-col gap-2 overflow-y-auto p-2'
        >
          <ChipRow>
            {group.sizes.map((t) => (
              <Chip
                key={t}
                quiet
                selected={t === size}
                onClick={() => pickSize(t)}
                data-testid='check-size-chip'
              >
                {t}
                {sizeState(group, t) === 'confirmed' ? ' ✓' : ''}
              </Chip>
            ))}
          </ChipRow>
          <WholePiece
            key={viewReset}
            previews={session.chains?.chainPreview}
            rings={rings}
            stretches={stretches}
            pick={memo.pick}
            focus={mends[memo.mend]?.at ?? (memo.place ? selectedPlace?.view?.at : undefined)}
            markers={pictured.flatMap((spot, i) =>
              spot.identity === shownIdentity && spot.view
                ? [
                    {
                      key: spot.key,
                      at: spot.view.at,
                      number: i + 1,
                      label: spot.text,
                      selected: spot === selectedPlace,
                      onPick: () => pickPlace(spot),
                    },
                  ]
                : [],
            )}
          />
          <KindLegend stretches={stretches} hasSource={!!session.chains?.chainPreview?.length} />
        </Panel>
      )}
      <Panel
        className='operator-check-panel'
        title={ready ? 'Check ✓' : 'Check'}
        aside={
          <PanelCount notes={warnings}>
            {fileBlocked
              ? 'Cannot write the file'
              : ready
                ? 'All confirmed'
                : plural(totalOpen, 'size') + ' to confirm'}
          </PanelCount>
        }
        bodyClassName='flex min-h-0 flex-col gap-2 overflow-y-auto p-2'
      >
        {ready ? (
          <div className='py-6 text-center'>
            <p className='font-bold'>Nothing left to confirm in this file.</p>
            <p>
              {otherBlocked
                ? 'Open File and select the file marked !.'
                : `${plural(groups.length, 'piece')} · ${plural(
                    groups.reduce((sum, g) => sum + g.sizes.length, 0),
                    'size',
                  )} reviewed. Continue below to review, then download .dxf.`}
            </p>
          </div>
        ) : (
          fileQuestion || (
            <OperatorQuestion className='flex flex-col gap-2'>
              <Text size='micro' component='p'>
                {title}
              </Text>
              <Text size='small' component='p' className='font-bold'>
                {state === 'open'
                  ? 'Is this the outline you would cut?'
                  : state === 'confirmed'
                    ? '✓ Confirmed'
                    : 'No confirmation needed'}
              </Text>
              <details key={group.key + '/' + size} className='group min-w-0 text-micro'>
                <summary className='cursor-pointer truncate group-open:overflow-visible group-open:whitespace-normal'>
                  {cand ? howSentence(cand, labelOfRank) : `Size ${size}.`}
                </summary>
              </details>
              {placesHere.length > 0 && (
                <>
                  <span className='sr-only'>
                    {[
                      pictured.length ? plural(pictured.length, 'place') + ' on the drawing' : null,
                      notes.size ? plural(notes.size, 'note') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {selectedPlace && (
                    <div
                      className='flex flex-col gap-2 border border-hairline p-2'
                      data-testid='check-board-spot'
                    >
                      {group.identities.length > 1 && (
                        <ChipRow>
                          {group.identities.map((id) => {
                            const first = pictured.find((spot) => spot.identity === id);
                            if (!first) return null;
                            return (
                              <Chip
                                key={id}
                                selected={id === shownIdentity}
                                onClick={() => pickPlace(first)}
                              >
                                {sideOf(id) === 'L'
                                  ? 'Left half'
                                  : sideOf(id) === 'R'
                                    ? 'Right half'
                                    : name(id)}
                              </Chip>
                            );
                          })}
                        </ChipRow>
                      )}
                      <div className='check-place-line'>
                        <b aria-hidden='true'>{placeNumber}</b>
                        <span className='min-w-0 truncate' title={selectedPlace.text}>
                          {selectedPlace.text
                            .split(' · ')
                            .filter((part) => !part.endsWith(' mm'))
                            .join(' · ')}
                        </span>
                        {selectedPlace.text
                          .split(' · ')
                          .filter((part) => part.endsWith(' mm'))
                          .map((distance) => (
                            <span className='shrink-0' key={distance}>
                              {distance}
                            </span>
                          ))}
                        <span className='ml-auto flex shrink-0 items-center gap-1'>
                          <Button
                            variant='secondary'
                            size='xs'
                            aria-label='Previous place'
                            disabled={placeNumber === 1}
                            onClick={() => pickPlace(pictured[placeNumber - 2])}
                          >
                            ‹
                          </Button>
                          <span>
                            {placeNumber} of {pictured.length}
                          </span>
                          <Button
                            variant='secondary'
                            size='xs'
                            aria-label='Next place'
                            disabled={placeNumber === pictured.length}
                            onClick={() => pickPlace(pictured[placeNumber])}
                          >
                            ›
                          </Button>
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}
              {keptStatus}
              {memo.after?.size === size && busy && (
                <Text
                  size='micro'
                  variant='label'
                  component='p'
                  role='status'
                  data-testid='check-mend-writing'
                >
                  writing the files again with your mend — the check runs after it
                </Text>
              )}
              {after &&
                memo.after &&
                api.inputs.edits === memo.after.appliedEdits &&
                !api.writeStorage.rewriteError && (
                  <div role='status' className='pieces-panel-result'>
                    Saved: your line at place {memo.after.number}
                    <Button
                      variant='underline'
                      size='xs'
                      disabled={busy}
                      onClick={() => {
                        const saved = memo.after;
                        if (!saved || api.inputs.edits !== saved.appliedEdits) return;
                        void api.editPlace(saved.beforeEdits);
                        memo.after = null;
                        redraw();
                      }}
                    >
                      Undo
                    </Button>
                  </div>
                )}
              {after?.map((l) => (
                <Text
                  key={l}
                  size='micro'
                  component='p'
                  role='status'
                  data-testid='check-mend-after'
                >
                  {l}
                </Text>
              ))}
              {state === 'open' ? (
                <span className='flex flex-col gap-2 pt-2'>
                  <Button
                    variant='main'
                    size='lg'
                    className='h-auto flex-col items-start whitespace-normal px-3 py-3 text-left'
                    disabled={busy}
                    data-testid='check-confirm-size'
                    onClick={() => confirmSizesOf([size])}
                  >
                    <span className='block'>Confirm size {size}</span>
                  </Button>
                  {placeAction}
                </span>
              ) : (
                <span
                  className='flex flex-col gap-1 border border-textColor p-2'
                  data-testid='check-size-done'
                >
                  <Text size='micro' component='p' className='font-bold'>
                    {state === 'confirmed'
                      ? `Confirmed ✓ — size ${size} goes into the file as shown.`
                      : `No confirmation needed for size ${size}`}
                  </Text>
                  {placeAction}
                  <span className='flex gap-3'>
                    {state === 'confirmed' && (
                      <Button variant='underline' size='xs' disabled={busy} onClick={undoSize}>
                        undo
                      </Button>
                    )}
                    {nextSize && (
                      <Button variant='underline' size='xs' onClick={() => pickSize(nextSize)}>
                        show size {nextSize}
                      </Button>
                    )}
                  </span>
                </span>
              )}
              {Array.from(notes, ([text, hands]) => (
                <Text key={text} size='micro' component='p' data-testid='check-place-note'>
                  {hands.size > 1
                    ? 'Both halves · '
                    : hands.size
                      ? Array.from(hands)[0] + ' · '
                      : ''}
                  {text}
                </Text>
              ))}
              {cand && notCheckedNote(cand) && (
                <Text size='micro' component='p' data-testid='check-size-remark'>
                  {notCheckedNote(cand)}
                </Text>
              )}
              {openSizes.length > 1 && (
                <div className='check-bulk-row'>
                  <span title={bulkSummary}>
                    {pictured.length && unseenPlaces.size
                      ? bulkSummary
                      : `This piece · ${remaining}`}
                  </span>
                  <Button
                    variant='secondary'
                    size='sm'
                    disabled={busy}
                    data-testid='check-confirm-piece'
                    onClick={() => confirmSizesOf(openSizes)}
                  >
                    Confirm all {openSizes.length}
                  </Button>
                </div>
              )}
            </OperatorQuestion>
          )
        )}
        {busy && !memo.after && <p role='status'>Writing the files again…</p>}
        {api.writeStorage.rewriteError && (
          <p role='alert'>
            {api.writeStorage.rewriteError} ·{' '}
            <Button variant='underline' onClick={() => void api.retryWrite()}>
              Try again
            </Button>
          </p>
        )}
        {lastAnswer &&
          !busy &&
          !api.writeStorage.rewriteError &&
          answerWritten &&
          !fileQuestion && (
            <AnswerStatus className='pieces-panel-result'>
              Confirmed: {lastAnswer.label}
              <Button variant='underline' size='xs' onClick={undoAnswer}>
                Undo ⌘Z
              </Button>
            </AnswerStatus>
          )}
        {fileBlocked && questionRows}
        {piecesPanel}
        {!fileBlocked && questionRows}
        <PanelSections
          className='check-sections'
          open={memo.section}
          onChange={(key) => {
            memo.section = key;
            redraw();
          }}
          items={[
            {
              key: 'outline',
              label: 'Outline',
              value: fileQuestion || ready ? '—' : plural(stretches.length, 'part'),
              disabled: !!fileQuestion || ready || !stretches.length,
            },
            {
              key: 'mended',
              label: 'Mended',
              value: fileQuestion || ready ? '—' : mends.length,
              disabled: !!fileQuestion || ready || !mends.length,
            },
            {
              key: 'file',
              label: 'File',
              ask:
                otherBlocked && !fileBlocked && memo.section !== 'file' ? 'check-scope' : undefined,
              failed:
                !!otherBlocked || !!fileBlocked || kept?.ok === false || reads.some((c) => !c.ok),
              value:
                kept?.ok === false
                  ? `! ${plural(kept.blocks.length, 'size')} missing`
                  : otherBlocked
                    ? '! work in another file'
                    : `${fileBlocked || reads.some((c) => !c.ok) ? '!' : '✓'} ${plural(scope.manifest.blocks.length, 'outline')}`,
            },
          ]}
        />
        {!fileQuestion && !ready && memo.section === 'outline' && (
          <>
            <StretchList stretches={stretches} size={size} pick={memo.pick} onPick={pick} />
          </>
        )}
        {!fileQuestion && !ready && memo.section === 'mended' && (
          <>
            {mends.length > 0 && (
              <>
                <GroupLabel>{`mended by the program · ${mends.length}`}</GroupLabel>
                {mends.map((m, i) => (
                  <span
                    key={i}
                    className='flex flex-col gap-0.5 border-b border-hairline py-1'
                    data-testid='check-program-mend'
                  >
                    <span className='flex items-baseline justify-between gap-2'>
                      <Text size='micro' component='span' className='font-bold'>
                        {m.word}
                      </Text>
                      <Text size='micro' variant='label' component='span'>
                        {`moved ${fmt(m.shiftMm)} mm over ${Math.round(m.lenMm)} mm`}
                      </Text>
                    </span>
                    <Text size='micro' variant='label' component='span'>
                      {WITNESS_WORD[m.witness]}
                    </Text>
                    <span className='flex items-baseline gap-3'>
                      <Button
                        variant='underline'
                        size='xs'
                        aria-pressed={memo.mend === i}
                        data-testid='check-program-mend-show'
                        onClick={() => pickMend(i)}
                      >
                        {memo.mend === i ? 'shown' : 'show'}
                      </Button>
                      <Button
                        variant='underline'
                        size='xs'
                        disabled={!!session.busy}
                        data-testid='check-program-mend-undo'
                        onClick={() => {
                          memo.mend = -1;
                          void api.editPieces(m.undo);
                        }}
                      >
                        undo
                      </Button>
                    </span>
                  </span>
                ))}
              </>
            )}
          </>
        )}
        {memo.section === 'file' && (
          <>
            {filePicker}
            {filePanel}
            {kinds.length > 0 && (
              <Fold
                label={`goes into the file without a confirmation · ${plural(kinds.length, 'kind')}`}
              >
                <span className='flex flex-col gap-2' data-testid='check-board-unasked'>
                  {kinds.map((k) => (
                    <span key={k.word} className='flex flex-col gap-0.5'>
                      <Text size='micro' component='p'>
                        {k.word}
                      </Text>
                      {k.lines.map((l, i) => (
                        <Text key={i} size='micro' variant='label' component='p'>
                          {l}
                        </Text>
                      ))}
                    </span>
                  ))}
                </span>
              </Fold>
            )}
            {side}
          </>
        )}
      </Panel>
    </div>
  );
}

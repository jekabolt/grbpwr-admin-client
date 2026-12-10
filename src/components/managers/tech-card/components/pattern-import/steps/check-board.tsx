// Check by size (b9, owner 7 Dec 2026 — check-built-outlines-mockup.html). Left: one row per piece
// (_L and _R one row), how its sizes were closed and how many are confirmed. Middle: the whole piece
// — every printed line grey, the selected size's cut coloured by where each stretch came from.
// Right: «Size N was <how>. Is this the outline you would cut?», the stretches with their lengths
// (a click frames one), the piece's remarks on the size as lines, the places the program measured
// on a size it read (they open the place window, place-view.tsx), and «Yes — confirm size N» /
// «No — mend it on Pieces». A size is confirmed as a whole (confirm-sizes.ts): the gate gets per
// block what the piece's confirmation gave it. What goes into the file without a confirmation is
// listed, folded, under it — display only.
import { writtenTarget } from '../piece-focus';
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
  // A3: the gate's «no print under the cut» runs of this piece — a place within one is in a gap
  const gapAt = (pl: GatePlace) => {
    let best: number | undefined;
    for (const g of gaps) {
      if (g.block !== pl.block || g.mm == null) continue;
      if (Math.hypot(g.at[0] - pl.at[0], g.at[1] - pl.at[1]) <= g.mm / 2 + 1)
        best = Math.max(best ?? 0, g.mm);
    }
    return best;
  };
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
    const gapMm = x.place ? gapAt(x.place) : undefined;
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
  const add = (key: string, text: string, at?: PlaceView['at'], mm: number | null = null) => {
    const existing = at && spots.find((s) => s.view?.at.x === at.x && s.view.at.y === at.y);
    if (existing?.view) {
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
          }
        : null;
    spots.push({
      key,
      text,
      identity: b.identity,
      block: b.block,
      size: b.sizeToken,
      checks: [],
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
    if (text) add(`${b.block}/${c.id}`, text);
  }
  for (const gap of gaps ?? []) {
    if (gap.block !== b.block) continue;
    const on = placeOnSheet(session, scope, gap);
    add(
      `${b.block}/gap/${gap.at.join('/')}`,
      gap.mm == null ? 'No print under the cut' : `No print under ${gap.mm} mm of the cut`,
      on?.at,
      gap.mm,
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
}: {
  api: ImportSessionApi;
  scope: DraftScope;
  report: GateReport;
  rows: readonly PieceToConfirm[];
  name: (identity: string) => string;
  noPrint: readonly { identity: string; places: GatePlace[] }[];
  /** The check step's own panel (other questions, the storage, the files) under the pieces. */
  side: React.ReactNode;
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
    piece: null as string | null,
    size: null as string | null,
    editing: null as EditingSpot | null,
    /** The last mend saved from «mend it here», until the size is left. */
    after: null as {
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
  useEffect(() => {
    if (!lastKeep) return;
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
      undoKeep();
    };
    window.addEventListener('keydown', undo, true);
    return () => window.removeEventListener('keydown', undo, true);
  });
  const keptStatus = lastKeep && (
    <div className='pieces-panel-result' role='status'>
      <span>Kept: place {lastKeep.number}</span>
      <Button
        variant='underline'
        size='xs'
        disabled={!!api.session.busy || api.writeStorage.rewriting}
        onClick={undoKeep}
      >
        Undo <kbd>⌘Z</kbd>
      </Button>
    </div>
  );
  function pieceTitle(identity: string) {
    return `${identity} — ${name(identity).toUpperCase()}`;
  }
  const stateOf = (s: Spot): SpotState | null => memo.state.get(s.key) ?? null;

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
        !!c &&
        (c.sizes ? c.sizes.some((z) => z.size === t) : c.blocks.some((b) => sizeOf(b.block) === t))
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
  const headCount = (gs: readonly Group[]) => {
    let open = 0;
    let mine = 0;
    let none = 0;
    for (const g of gs) {
      const st = g.sizes.map((t) => sizeState(g, t));
      if (st.includes('open')) open++;
      else if (st.includes('confirmed')) mine++;
      else none++;
    }
    return [
      open ? `${open} to confirm` : '',
      mine ? `${mine} confirmed by you` : '',
      none ? `${none} need nothing` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };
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
    <Panel
      title='pieces'
      aside={
        <Text size='micro' variant='label' component='span'>
          {headCount(groups)}
        </Text>
      }
      bodyClassName='flex flex-col'
    >
      {groups.map((g) => {
        const done = g.sizes.filter((t) => sizeState(g, t) !== 'open').length;
        return (
          <Button
            key={g.key}
            variant={g === group ? 'main' : 'simpleReverse'}
            className='flex h-auto w-full flex-col items-stretch gap-0.5 whitespace-normal border-b border-hairline px-2 py-2 text-left'
            data-testid='check-board-piece'
            onClick={() => {
              memo.lastKeep = null;
              memo.piece = g.key;
              memo.size = null;
              memo.after = null;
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
              <span className='shrink-0 whitespace-nowrap'>
                {done} of {g.sizes.length}
              </span>
            </span>
            <span className='text-micro'>{howLine(g)}</span>
          </Button>
        );
      })}
    </Panel>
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
  const left = (
    <div className='flex min-h-0 flex-col gap-2 overflow-y-auto'>
      {piecesPanel}
      {filePanel}
      {side}
    </div>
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
          left={left}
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
              memo.after = { identity: editId, ...m, key: cur?.key, report };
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
  const confirmSizesOf = (ts: readonly string[]) => {
    for (const id of group.identities) {
      const row = rowOf(id);
      if (!row || !row.items.some((x) => ts.includes(sizeOf(x.block)))) continue;
      void api.confirmChecks(
        scopeKey,
        confirmSizes(
          row,
          givenOf(id),
          sizeOf,
          ts,
          new Date(),
          (p) => !!memo.state.get(placeKey(p.block, p, 'G4-hausdorff')),
        ),
      );
    }
    redraw();
  };
  const undoSize = () => {
    for (const id of group.identities) {
      const c = givenOf(id);
      if (c) void api.confirmChecks(scopeKey, unconfirmSize(c, sizeOf, size, new Date()));
    }
    redraw();
  };
  // «no — mend it here» (owner, Leah 8 Dec): the place window on Check, on this size's worst place;
  // a size held with no measured place opens on its own outline, on «draw it myself»
  const mendHere = (t: string, picked?: Spot) => {
    const confirmed = group.sizes.filter((z) => z !== t && sizeState(group, z) !== 'open');
    const worst = picked ?? pictured.slice().sort((a, b) => howFar(b) - howFar(a))[0];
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
    memo.lastKeep = null;
    memo.size = t;
    memo.after = null;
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

  const title = `${pieceTitle(group.identities[0]).replace(/_[LR] — /, ' — ')}${sidesOf(group)} · size ${size}`;
  return (
    <div
      className='grid h-full min-h-0 gap-6 [&>*]:min-h-0 [&>*]:min-w-0'
      style={{
        gridTemplateColumns: 'minmax(0,min(300px,25%)) minmax(0,1fr) minmax(0,min(360px,30%))',
      }}
      data-testid='check-board'
    >
      <InkDefs session={session} />
      {left}
      <Panel
        title={title}
        aside={
          <Text size='micro' variant='label' component='span'>
            {memo.pick >= 0 ? `stretch ${memo.pick + 1} of ${stretches.length}` : 'whole piece'}
          </Text>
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
              {sizeState(group, t) !== 'open' ? ' ✓' : ''}
            </Chip>
          ))}
          {memo.pick >= 0 && (
            <Chip quiet onClick={() => pick(-1)}>
              whole piece
            </Chip>
          )}
        </ChipRow>
        <WholePiece
          previews={session.chains?.chainPreview}
          rings={rings}
          stretches={stretches}
          pick={memo.pick}
          focus={mends[memo.mend]?.at}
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
        <KindLegend />
      </Panel>
      <Panel
        title='your decision'
        aside={
          <Text size='micro' variant='label' component='span'>
            size {group.sizes.indexOf(size) + 1} of {group.sizes.length}
          </Text>
        }
        bodyClassName='flex min-h-0 flex-col gap-2 overflow-y-auto p-2'
      >
        <Text size='small' component='p' className='font-bold'>
          {cand ? howSentence(cand, labelOfRank) : `Size ${size}.`}
        </Text>
        <Text size='micro' component='p'>
          Is this the outline you would cut?
        </Text>
        {placesHere.length > 0 && (
          <>
            <GroupLabel>{plural(placesHere.length, 'place')} to review</GroupLabel>
            {selectedPlace && (
              <div className='flex flex-col gap-2' data-testid='check-board-spot'>
                <Text size='micro' component='p'>
                  Select a number on the drawing
                </Text>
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
                <span className='flex items-center justify-between gap-2'>
                  <Text size='small' component='span' className='font-bold'>
                    Place {placeNumber} of {pictured.length}
                  </Text>
                  {pictured.length > 1 && (
                    <span className='flex gap-1'>
                      <Button
                        variant='secondary'
                        size='xs'
                        aria-label='Previous place'
                        disabled={placeNumber === 1}
                        onClick={() => pickPlace(pictured[placeNumber - 2])}
                      >
                        ‹
                      </Button>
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
                  )}
                </span>
                <Text size='small' component='p'>
                  {selectedPlace.text}
                  {stateOf(selectedPlace) ? ` · ${STATE_WORD[stateOf(selectedPlace)!]}` : ''}
                </Text>
                <Button
                  variant='main'
                  size='sm'
                  disabled={busy}
                  data-testid='check-board-spot-open'
                  onClick={() => mendHere(size, selectedPlace)}
                >
                  Edit selected place
                </Button>
              </div>
            )}
            {Array.from(notes, ([text, hands]) => (
              <Text key={text} size='micro' component='p' data-testid='check-place-note'>
                {hands.size > 1 ? 'Both halves · ' : hands.size ? Array.from(hands)[0] + ' · ' : ''}
                {text}
              </Text>
            ))}
          </>
        )}
        <GroupLabel>what the outline is made of — click a row to see it</GroupLabel>
        <StretchList stretches={stretches} size={size} pick={memo.pick} onPick={pick} />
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
        {cand && notCheckedNote(cand) && (
          <Text size='micro' component='p' data-testid='check-size-remark'>
            {notCheckedNote(cand)}
          </Text>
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
        {after?.map((l) => (
          <Text key={l} size='micro' component='p' role='status' data-testid='check-mend-after'>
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
              <span className='block'>yes — confirm size {size}</span>
              <span className='block text-micro normal-case'>It goes into the file as shown.</span>
            </Button>
            <Button
              variant='secondary'
              size='lg'
              className='h-auto flex-col items-start whitespace-normal px-3 py-3 text-left'
              disabled={busy || !cand}
              data-testid='check-mend-size'
              onClick={() => mendHere(size)}
            >
              <span className='block'>no — mend it here</span>
              <span className='block text-micro normal-case'>
                The place window opens on this size&apos;s worst place.
              </span>
            </Button>
          </span>
        ) : (
          <span
            className='flex flex-col gap-1 border border-textColor p-2'
            data-testid='check-size-done'
          >
            <Text size='micro' component='p' className='font-bold'>
              {state === 'confirmed'
                ? `Confirmed ✓ — size ${size} goes into the file as shown.`
                : `Nothing to confirm on size ${size} ✓`}
            </Text>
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
        {openSizes.length > 1 && (
          <Button
            variant='underline'
            size='xs'
            className='self-start'
            disabled={busy}
            data-testid='check-confirm-piece'
            onClick={() => confirmSizesOf(openSizes)}
          >
            {`confirm all ${openSizes.length} sizes of ${pieceTitle(group.identities[0]).replace(/_[LR] — /, ' — ')}`}
          </Button>
        )}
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
      </Panel>
    </div>
  );
}

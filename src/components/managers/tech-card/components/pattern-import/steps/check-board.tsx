// Check by size (b9, owner 7 Dec 2026 — check-built-outlines-mockup.html). Left: one row per piece
// (_L and _R one row), how its sizes were closed and how many are confirmed. Middle: the whole piece
// — every printed line grey, the selected size's cut coloured by where each stretch came from.
// Right: «Size N was <how>. Is this the outline you would cut?», the stretches with their lengths
// (a click frames one), the piece's remarks on the size as lines, the places the program measured
// on a size it read (they open the place window, place-view.tsx), and «Yes — confirm size N» /
// «No — mend it on Pieces». A size is confirmed as a whole (confirm-sizes.ts): the gate gets per
// block what the piece's confirmation gave it. What goes into the file without a confirmation is
// listed, folded, under it — display only.
import { mendOutcome } from './check-mend-outcome';
import { leftPlaces } from './pieces-left';
import { useMemo, useState } from 'react';
import type {
  CheckConfirmation,
  ConfirmedPlace,
  DraftScope,
  GateCheck,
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
  checks: GateCheckId[];
  place: GatePlace | null;
  mm: number | null;
  view: PlaceView | null;
  /** The size carries an operator's decision: after the others (b9 remark a). */
  decided: boolean;
  /** From a confirmation already given: was it opened then (undefined = an old file: unknown). */
  seenThen?: boolean;
};

/**
 * The rank of a written size token. A block written once for two sizes names them both («6-8»);
 * the pieces step shows each size on its own: the pair is its first size. Unknown → undefined.
 */
export function rankOfSize(
  sizes: readonly { token: string; rank: number }[],
  token: string,
): number | undefined {
  const exact = sizes.find((z) => z.token === token);
  if (exact) return exact.rank;
  for (const part of token.split('-')) {
    const z = sizes.find((q) => q.token === part);
    if (z) return z.rank;
  }
  return undefined;
}

/** A place's own key: the block and the written point (a place named by two checks is one). */
const placeKey = (block: string, p: GatePlace | null, check: GateCheckId) =>
  p ? `${block}|${p.at[0]}|${p.at[1]}` : `${block}|${check}`;

const howFar = (s: Spot) => (s.place ? s.mm ?? Infinity : -1);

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
  for (const s of spots) if (s.view) s.view.why = placeWords(s.checks, s.mm);
  // worst first; a size the operator decided after the others; a block without a place last
  return spots.sort((a, b) => Number(a.decided) - Number(b.decided) || howFar(b) - howFar(a));
}

/** What a picture's caption says the place is. */
const STATE_WORD = {
  kept: 'kept as it is ✓',
  mended: 'mended by you ✓',
  opened: 'looked at',
} as const;
type SpotState = keyof typeof STATE_WORD;

/**
 * «The cut is right — keep it» on Check: the spot is marked kept (it is `seen` in the manifest)
 * and the next spot nobody opened yet opens. It writes no edit — the outline stays as written;
 * on the pieces step the same button accepts the held outline (`keepOnPieces`). Returns the key
 * opened next, null when none is left after this one.
 */
export function keepSpot(
  state: Map<string, SpotState>,
  keys: readonly string[],
  key: string,
  at: number,
): string | null {
  state.set(key, 'kept');
  const next = keys.findIndex((k, i) => i > at && !state.has(k));
  if (next < 0) return null;
  state.set(keys[next], 'opened');
  return keys[next];
}

export function CheckBoard({
  api,
  scope,
  report,
  rows,
  name,
  noPrint,
  warns,
  side,
}: {
  api: ImportSessionApi;
  scope: DraftScope;
  report: GateReport;
  rows: readonly PieceToConfirm[];
  name: (identity: string) => string;
  noPrint: readonly { identity: string; places: GatePlace[] }[];
  warns: readonly GateCheck[];
  /** The check step's own panel (other questions, the storage, the files) under the pieces. */
  side: React.ReactNode;
}) {
  const { session } = api;
  const scopeKey = scope.target.scopeKey;
  const given: CheckConfirmation[] = api.checkConfirmations[scopeKey] ?? [];
  // the step unmounts while the files are written again: what was looked at lives in the slot
  const memo = useQuizSlot('check-board', () => ({
    state: new Map<string, SpotState>(),
    piece: null as string | null,
    size: null as string | null,
    editing: null as {
      identity: string;
      key: string;
      /** «no — mend it here»: the size's own places only, and what to say after the new report */
      mend?: { size: string; confirmed: string[] };
      /** No measured place: the size's own outline place, opened on «draw it myself». */
      own?: PlaceView;
    } | null,
    /** The last mend saved from «mend it here», until the size is left. */
    after: null as {
      identity: string;
      size: string;
      confirmed: string[];
      report: GateReport;
    } | null,
    /** The stretch of the right panel's list framed in the picture (-1 = the whole piece). */
    pick: -1,
    /** The turn of the shape hold framed in the picture (-1 = none). */
    turn: -1,
    /** The program's mend framed in the picture (-1 = none). */
    mend: -1,
    /** The measured place framed in the picture (-1 = none). */
    place: -1,
  }));
  const [, render] = useState(0);
  const redraw = () => render((n) => n + 1);

  const pieces = useMemo(() => {
    const open = rows.map((r) => ({
      identity: r.identity,
      row: r as PieceToConfirm | null,
      confirmation: null as CheckConfirmation | null,
    }));
    const done = given
      .filter((c) => !rows.some((r) => r.identity === c.identity))
      .map((c) => ({ identity: c.identity, row: null, confirmation: c }));
    return [...open, ...done];
  }, [rows, given]);

  const spotsBy = useMemo(() => {
    const out = new Map<string, Spot[]>();
    // a confirmation keeps its places without their check: the declared-shared stretches (folded,
    // never a picture) are told apart by the report's own G4-shared places, block + point
    const at = (q: GatePlace) => `${q.block}|${q.at[0]}|${q.at[1]}`;
    const shared = new Set((report.checks.find((c) => c.id === 'G4-shared')?.places ?? []).map(at));
    for (const p of pieces) {
      const items = p.row
        ? p.row.items.filter((x) => x.check !== 'G4-shared')
        : (p.confirmation?.places ?? [])
            .filter((place) => !shared.has(at(place)))
            .map((place) => ({
              check: 'G4-hausdorff' as GateCheckId,
              block: place.block,
              place: place as GatePlace,
            }));
      const seen = p.confirmation ? (q: GatePlace) => (q as ConfirmedPlace).seen : undefined;
      const gaps = noPrint.find((r) => r.identity === p.identity)?.places ?? [];
      out.set(
        p.identity,
        spotsOf(session, scope, items, p.identity, pieceTitle(p.identity), seen, gaps),
      );
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces, session.pieces, session.semantics, scope, report, noPrint]);

  function pieceTitle(identity: string) {
    return `${identity} — ${name(identity).toUpperCase()}`;
  }
  const stateOf = (s: Spot): SpotState | null => memo.state.get(s.key) ?? null;

  // the place window: the spots of the piece the opened one belongs to
  const editId = memo.editing?.identity ?? null;
  const own = memo.editing?.own;
  const mendSize = memo.editing?.mend?.size;
  const pictured = own
    ? []
    : (editId ? spotsBy.get(editId) ?? [] : []).filter(
        (s) => s.view && (!mendSize || s.size === mendSize),
      );
  const editing = own ? 0 : editId ? pictured.findIndex((s) => s.key === memo.editing!.key) : -1;
  const busy = !!session.busy || api.writeStorage.rewriting;

  const open = (s: Spot) => {
    if (!s.view) return;
    if (!memo.state.has(s.key)) memo.state.set(s.key, 'opened');
    memo.editing = { identity: s.identity, key: s.key };
    redraw();
  };

  // ── check by size (b9, 7 Dec — check-built-outlines-mockup.html) ──────────────────────────────
  // the size by the name on its chip (the card's token); the file's label only when there is none
  const labelOfRank = (r: number) =>
    scope.manifest.sizes.find((z) => z.rank === r)?.token ??
    session.sizes?.run.sizes.find((z) => z.rank === r)?.label ??
    `#${r + 1}`;
  const sizeOf = (block: string) =>
    scope.manifest.blocks.find((b) => b.block === block)?.sizeToken ?? block.split('_').pop()!;
  const rankOfToken = (t: string) => rankOfSize(scope.manifest.sizes, t);
  const seedOf = (identity: string) =>
    session.semantics?.pieces.find((p) => p.identity === identity)?.seed;
  const candOf = (identity: string, token: string) => {
    const seed = seedOf(identity);
    const rank = rankOfToken(token);
    return session.pieces?.families
      .find((f) => f.seed === seed)
      ?.candidates.find((c) => c.rank === rank);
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
              memo.piece = g.key;
              memo.size = null;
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
            const next = keepSpot(
              memo.state,
              pictured.map((s) => s.key),
              v.key,
              editing,
            );
            memo.editing =
              next && editId && !own ? { ...memo.editing, identity: editId, key: next } : null;
            redraw();
          }}
          onBack={() => {
            memo.editing = null;
            redraw();
          }}
          commit={(edits: PieceEdit[]) => {
            const cur = pictured[editing];
            const m = memo.editing?.mend;
            if (m && editId) memo.after = { identity: editId, ...m, report };
            if (cur && edits.length > api.inputs.edits.length) memo.state.set(cur.key, 'mended');
            if (cur && edits.length < api.inputs.edits.length) memo.state.set(cur.key, 'opened');
            redraw();
            void api.editPlace(edits);
          }}
          ifNothing='The black line is written as it is, and the piece stays unconfirmed until you confirm it.'
        />
      </>
    );

  if (!group) return null;
  // the size on screen: the one picked, else the first still open, else the first
  const size =
    (memo.size && group.sizes.includes(memo.size) ? memo.size : null) ??
    group.sizes.find((t) => sizeState(group, t) === 'open') ??
    group.sizes[0];
  const cand = candOf(group.identities[0], size);
  const stretches = cand ? stretchesOf(cand, labelOfRank) : [];
  const rings = group.sizes.flatMap((t) => {
    const c = candOf(group.identities[0], t);
    const r = c ? writtenRing(c) : undefined;
    return r ? [r] : [];
  });
  const state = sizeState(group, size);
  // state 3: the places the program mended itself on this size, each shown and undone on its own
  const mends = cand ? programMendRows(cand) : [];
  const how = cand ? howClosed(cand) : 'print';
  // places with a real point on a size the program read (guard / G4): the place window; on
  // stretches the operator drew they are rows of the list, not questions (b9 item 4)
  const programRead = how === 'print' || how === 'derived';
  const placesHere = group.identities
    .flatMap((id) => spotsBy.get(id) ?? [])
    .filter((x) => x.size === size && x.view && x.place && programRead);
  const sizeBlocks = new Set(
    scope.manifest.blocks
      .filter((b) => group.identities.includes(b.identity) && b.sizeToken === size)
      .map((b) => b.block),
  );
  // the piece's remarks on this size with no single point: lines under the list
  // 6f, 7 Dec: the one-shape hold's turns of this size, each at its point on the sheet — a row
  // that frames it, not a count (gate/shape.ts writes `at` in the written frame)
  const turns = report.checks
    .flatMap((c) => c.shapeIssues ?? [])
    .filter((i) => group.identities.includes(i.identity) && i.size === size)
    .flatMap((i) => {
      const block = scope.manifest.blocks.find(
        (b) => b.identity === i.identity && b.sizeToken === i.size,
      )?.block;
      const on = block
        ? placeOnSheet(session, scope, {
            block,
            at: [i.at.x, i.at.y],
            rel: [0, 0],
            mm: i.mm,
            what: i.why,
          })
        : null;
      return on ? [{ issue: i, at: on.at }] : [];
    });
  const remarks = report.checks.filter(
    (c) =>
      !c.ok &&
      c.blocks.some((b) => sizeBlocks.has(b)) &&
      !(c.places ?? []).some((p) => sizeBlocks.has(p.block)) &&
      // said by the turn rows below, at their points
      !(turns.length && c.shapeIssues?.length),
  );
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
  const mendHere = (t: string) => {
    const confirmed = group.sizes.filter((z) => z !== t && sizeState(group, z) !== 'open');
    const worst = group.identities
      .flatMap((id) => spotsBy.get(id) ?? [])
      .filter((x) => x.size === t && x.view)
      .sort((a, b) => howFar(b) - howFar(a))[0];
    if (worst) {
      if (!memo.state.has(worst.key)) memo.state.set(worst.key, 'opened');
      memo.editing = {
        identity: worst.identity,
        key: worst.key,
        mend: { size: t, confirmed },
      };
    } else {
      const c = candOf(group.identities[0], t);
      const family = c ? session.pieces?.families.find((f) => f.seed === c.seed) : undefined;
      const place =
        c && family
          ? leftPlaces(
              { family, candidate: c, key: `check/${c.seed}/${c.rank}` },
              name(group.identities[0]),
              t,
            )[0]
          : undefined;
      if (!place) return;
      memo.editing = {
        identity: group.identities[0],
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
          placesHere.length,
          memo.after.confirmed,
          group.sizes.filter((z) => sizeState(group, z) === 'open'),
        )
      : null;
  const nextSize = group.sizes.find((t) => t !== size && sizeState(group, t) === 'open');
  const pick = (i: number) => {
    memo.pick = i;
    memo.turn = -1;
    memo.mend = -1;
    memo.place = -1;
    redraw();
  };
  const pickTurn = (i: number) => {
    memo.turn = memo.turn === i ? -1 : i;
    memo.pick = -1;
    memo.mend = -1;
    memo.place = -1;
    redraw();
  };
  const pickMend = (i: number) => {
    memo.mend = memo.mend === i ? -1 : i;
    memo.pick = -1;
    memo.turn = -1;
    memo.place = -1;
    redraw();
  };
  const pickPlace = (i: number) => {
    memo.place = memo.place === i ? -1 : i;
    memo.pick = -1;
    memo.turn = -1;
    memo.mend = -1;
    redraw();
  };
  const pickSize = (t: string) => {
    memo.size = t;
    memo.after = null;
    memo.pick = -1;
    memo.turn = -1;
    memo.mend = -1;
    memo.place = -1;
    redraw();
  };
  const blocksOf = sizeBlocks;
  const noPrintHere = group.identities.flatMap(
    (id) => noPrint.find((r) => r.identity === id)?.places ?? [],
  );
  const warnHere = warns.filter((c) => c.blocks.some((b) => blocksOf.has(b)));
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
    warnHere.length && {
      word: 'warnings',
      lines: [
        ...new Set(
          warnHere
            .map((c) => remarkLine(c.id, noteOn(c.note ?? '', c.blocks, sizeBlocks)))
            .filter((l): l is string => !!l),
        ),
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
          focus={mends[memo.mend]?.at ?? turns[memo.turn]?.at ?? placesHere[memo.place]?.view?.at}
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
        {remarks.map((c) => {
          const line = remarkLine(c.id, noteOn(c.note ?? '', c.blocks, sizeBlocks));
          return line ? (
            <Text key={c.id} size='micro' component='p' data-testid='check-size-remark'>
              {line}
            </Text>
          ) : null;
        })}
        {turns.length > 0 && (
          <>
            <GroupLabel>the shape of this size against its other sizes</GroupLabel>
            {turns.map((t, i) => (
              <Button
                key={i}
                variant={memo.turn === i ? 'main' : 'simpleReverse'}
                className='h-auto justify-between whitespace-normal border-b border-hairline px-0 py-1 text-left'
                data-testid='check-turn'
                onClick={() => pickTurn(i)}
              >
                <span className='text-micro'>
                  {t.issue.kind === 'extra-turn'
                    ? 'An extra corner here'
                    : 'A corner the other sizes have is missing here'}
                </span>
                <span className='text-micro'>{`${t.issue.mm} mm`}</span>
              </Button>
            ))}
          </>
        )}
        {placesHere.length > 0 && (
          <>
            <GroupLabel>{plural(placesHere.length, 'place')} the program measured</GroupLabel>
            {placesHere.map((x, i) => (
              <span
                key={x.key}
                className='flex items-baseline gap-2 border-b border-hairline py-1'
                data-testid='check-board-spot'
                data-spot-state={stateOf(x) ?? (x.seenThen ? 'opened' : 'new')}
              >
                {/* owner, Leah 8 Dec: the row says where the place is; a click frames it */}
                <Button
                  variant={memo.place === i ? 'main' : 'simpleReverse'}
                  aria-pressed={memo.place === i}
                  className='h-auto min-w-0 flex-1 justify-between whitespace-normal px-0 text-left'
                  data-testid='check-board-spot-frame'
                  onClick={() => pickPlace(i)}
                >
                  <span className='text-micro'>
                    {placeWords(x.checks, x.mm)[0]}
                    {x.place ? ` · ${whereWords(x.place.rel)}` : ''}
                  </span>
                  <span className='text-micro'>
                    {` ${x.mm != null ? `${x.mm} mm` : 'no print near'}`}
                    {stateOf(x) ? ` · ${STATE_WORD[stateOf(x)!]}` : ''}
                  </span>
                </Button>
                <Button
                  variant='underline'
                  size='xs'
                  className='shrink-0'
                  data-testid='check-board-spot-open'
                  onClick={() => open(x)}
                >
                  open
                </Button>
              </span>
            ))}
          </>
        )}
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

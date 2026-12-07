// 5a (b9, owner OK 6 Dec 2026 — check-step-mockup.html): the check step's places, one picture each.
// Left: the pieces with their status and two rows about the file. Right: one 12 mm picture per place
// of the selected piece — a place named by several checks is one picture — worst first; sizes with
// no remarks get a ✓. A click opens the place-edit window (place-view.tsx) and «back» returns here.
// A picture is not looked at / kept / mended; the confirm button is never disabled for that, it says
// how many spots were not looked at, and the confirmation records which were (`seen`). What goes into
// the file without a confirmation is listed, folded, under the pictures — display only.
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
import { confirmationOf, type PieceToConfirm } from 'lib/pattern-import/gate/confirm';
import { Button, Chip, ChipRow, Text } from 'ui';
import { cn } from 'lib/utility';
import type { ImportSessionApi } from '../use-import-session';
import { plural } from '../stages';
import { Fold, Panel, useQuizSlot } from '../ui-bits';
import {
  InkDefs,
  PlaceLegend,
  PlacePicture,
  PlaceWindow,
  decidedWords,
  placeOnSheet,
  placeWords,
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
    editing: null as { identity: string; key: string } | null,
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
  const selected =
    pieces.find((p) => p.identity === memo.piece) ?? pieces.find((p) => p.row) ?? pieces[0];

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
  const looked = (s: Spot) => !!stateOf(s) || !!s.seenThen;

  if (!selected) return null;
  const spots = spotsBy.get(selected.identity) ?? [];
  const sizesOfPiece = [
    ...new Set(
      scope.manifest.blocks.filter((b) => b.identity === selected.identity).map((b) => b.sizeToken),
    ),
  ];
  const shown = spots.filter((s) => !memo.size || s.size === memo.size);
  const pictured = spots.filter((s) => s.view);
  const editing =
    memo.editing && memo.editing.identity === selected.identity
      ? pictured.findIndex((s) => s.key === memo.editing!.key)
      : -1;
  const busy = !!session.busy || api.writeStorage.rewriting;
  const notLooked = spots.filter((s) => s.place && !looked(s)).length;

  const open = (s: Spot) => {
    if (!s.view) return;
    if (!memo.state.has(s.key)) memo.state.set(s.key, 'opened');
    memo.editing = { identity: s.identity, key: s.key };
    redraw();
  };
  const confirm = (row: PieceToConfirm) =>
    void api.confirmChecks(
      scopeKey,
      confirmationOf(row, new Date(), (p) => {
        const k = placeKey(p.block, p, 'G4-hausdorff');
        return !!memo.state.get(k);
      }),
    );

  const piecesPanel = (
    <Panel
      title='pieces'
      aside={
        <Text size='micro' variant='label' component='span'>
          {pieces.filter((p) => p.confirmation).length} of {pieces.length} confirmed
        </Text>
      }
      bodyClassName='flex flex-col'
    >
      {pieces.map((p) => {
        const all = spotsBy.get(p.identity) ?? [];
        const worst = all.reduce((m, s) => Math.max(m, s.mm ?? 0), 0);
        const sizes = new Set(all.map((s) => s.size)).size;
        const seenN = all.filter(looked).length;
        return (
          <Button
            key={p.identity}
            variant={p === selected ? 'main' : 'simpleReverse'}
            className='flex h-auto w-full flex-col items-stretch gap-0.5 whitespace-normal border-b border-hairline px-2 py-2 text-left'
            data-testid='check-board-piece'
            onClick={() => {
              memo.piece = p.identity;
              memo.size = null;
              memo.editing = null;
              redraw();
            }}
          >
            <span className='flex justify-between gap-2'>
              <span>{pieceTitle(p.identity)}</span>
              <span>{p.confirmation ? '✓ confirmed' : `! ${plural(all.length, 'spot')}`}</span>
            </span>
            <span className='text-micro'>
              {sizesOfSeen(scope, p.identity)} sizes · {sizes} to look at
              {worst ? ` · worst ${worst} mm` : ''}
              {seenN ? ` · ${seenN} looked at` : ''}
            </span>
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
          {kept?.ok === false ? kept.note : 'every size of every piece is in the file'}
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
            : reads.find((c) => !c.ok)?.note}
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
            {[...ignoredBy].map(([id, n]) => `${id}: ${plural(n, 'line')}`).join(' · ')} — no hole
            or inner line written for them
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
          places={pictured.map((s) => s.view!)}
          index={editing}
          left={left}
          onIndex={(i) => {
            const s = pictured[i];
            if (!memo.state.has(s.key)) memo.state.set(s.key, 'opened');
            memo.editing = { identity: s.identity, key: s.key };
            redraw();
          }}
          onKeep={(v) => {
            const next = keepSpot(
              memo.state,
              pictured.map((s) => s.key),
              v.key,
              editing,
            );
            memo.editing = next ? { identity: selected.identity, key: next } : null;
            redraw();
          }}
          onBack={() => {
            memo.editing = null;
            redraw();
          }}
          commit={(edits: PieceEdit[]) => {
            const cur = pictured[editing];
            if (cur && edits.length > api.inputs.edits.length) memo.state.set(cur.key, 'mended');
            if (cur && edits.length < api.inputs.edits.length) memo.state.set(cur.key, 'opened');
            redraw();
            void api.editPlace(edits);
          }}
          ifNothing='The black line is written as it is, and the piece stays unconfirmed until you confirm it.'
        />
      </>
    );

  // what goes into the file without being asked (b9): display only
  const blocksOf = new Set(
    scope.manifest.blocks.filter((b) => b.identity === selected.identity).map((b) => b.block),
  );
  const seed = session.semantics?.pieces.find((p) => p.identity === selected.identity)?.seed;
  const derived =
    session.pieces?.families
      .find((f) => f.seed === seed)
      ?.candidates.filter((c) => c.adjacentGrade)
      .map(
        (c) => session.sizes?.run.sizes.find((z) => z.rank === c.rank)?.label ?? `#${c.rank + 1}`,
      ) ?? [];
  const sharedItems = (selected.row?.items ?? []).filter((x) => x.check === 'G4-shared');
  const noPrintHere = noPrint.find((r) => r.identity === selected.identity)?.places ?? [];
  const warnHere = warns.filter((c) => c.blocks.some((b) => blocksOf.has(b)));
  const kinds = [
    noPrintHere.length && {
      word: 'no print under the cut',
      lines: noPrintHere.map((p) => `${p.block} · ${p.mm ?? '?'} mm`),
    },
    sharedItems.length && {
      word: 'stretches along a line you declared shared',
      lines: sharedItems.map(
        (x) => `${x.block}${x.place?.mm != null ? ` · ${x.place.mm} mm` : ''}`,
      ),
    },
    derived.length && {
      word: 'sizes made from their neighbours',
      lines: [derived.join(', ')],
    },
    warnHere.length && {
      word: 'warnings',
      lines: warnHere.map((c) => `${c.id.split('-')[0]} · ${c.note}`),
    },
  ].filter((k): k is { word: string; lines: string[] } => !!k);

  const row = selected.row;
  return (
    <div
      className='grid h-full min-h-0 gap-2 [&>*]:min-h-0 [&>*]:min-w-0'
      style={{ gridTemplateColumns: 'minmax(0,min(300px,30%)) minmax(0,1fr)' }}
      data-testid='check-board'
    >
      <InkDefs session={session} />
      {left}
      <Panel
        title={pieceTitle(selected.identity)}
        aside={
          <Text size='micro' variant='label' component='span'>
            last look before the file is written
          </Text>
        }
        bodyClassName='flex min-h-0 flex-col gap-3 overflow-y-auto p-2'
      >
        <Text size='micro' component='p' className='max-w-[70ch]'>
          Each picture is a spot where the cut was measured away from the print of its size. Black
          is what goes into the file; green is what the PDF prints for this size. If black lies
          where you would cut, keep it. If not, open the spot and mend it there.
        </Text>
        <PlaceLegend extra='picture = 12 mm' />
        <span className='flex items-center gap-2'>
          <Text size='micro' variant='label' component='span'>
            sizes
          </Text>
          <ChipRow>
            <Chip
              quiet
              selected={!memo.size}
              onClick={() => {
                memo.size = null;
                redraw();
              }}
            >
              all · {plural(spots.length, 'spot')}
            </Chip>
            {sizesOfPiece.map((t) => {
              const m = spots.filter((s) => s.size === t);
              const worst = m.reduce((x, s) => Math.max(x, s.mm ?? 0), 0);
              return (
                <Chip
                  key={t}
                  quiet
                  selected={memo.size === t}
                  disabled={!m.length}
                  onClick={() => {
                    memo.size = t;
                    redraw();
                  }}
                >
                  {t} {m.length ? `· ${m.length}${worst ? ` · ${worst} mm` : ''}` : '✓'}
                </Chip>
              );
            })}
          </ChipRow>
        </span>
        <div
          className='grid gap-2'
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}
          data-testid='check-board-grid'
        >
          {shown.map((s) => {
            const st = stateOf(s) ?? (s.seenThen ? 'opened' : null);
            const [head] = placeWords(s.checks, s.mm);
            return (
              <Button
                key={s.key}
                variant='simpleReverse'
                disabled={!s.view}
                className={cn(
                  'flex h-auto flex-col items-stretch gap-0 whitespace-normal border p-0 text-left',
                  st === 'mended' || st === 'kept' ? 'border-textColor' : 'border-borderColor',
                )}
                data-testid='check-board-spot'
                data-spot-state={st ?? 'new'}
                onClick={() => open(s)}
              >
                {s.view ? (
                  <PlacePicture
                    session={session}
                    seed={s.view.seed}
                    rank={s.view.rank}
                    at={s.view.at}
                  />
                ) : (
                  <span className='flex aspect-square items-center justify-center px-2 text-center text-micro'>
                    the whole block — no single place
                  </span>
                )}
                <span className='flex flex-col gap-0.5 border-t border-hairline px-2 py-1'>
                  <span className='flex justify-between gap-2'>
                    <span>{s.size}</span>
                    <b>{s.mm != null ? `${s.mm} mm` : s.place ? 'no print near' : ''}</b>
                  </span>
                  <span className='text-micro'>{head}</span>
                  {s.view?.decided && (
                    <span className='text-micro text-labelColor'>{s.view.decided}</span>
                  )}
                  {st && (
                    <span className='text-micro'>
                      {st === 'mended' && s.mm != null
                        ? `mended by you · still ${s.mm} mm from the print`
                        : STATE_WORD[st]}
                    </span>
                  )}
                </span>
              </Button>
            );
          })}
        </div>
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
        <span className='mt-auto flex items-center justify-between gap-2 border-t border-hairline pt-2'>
          <Text size='micro' variant='label' component='p' data-testid='check-board-seen'>
            {row
              ? `${spots.filter((s) => s.place && looked(s)).length} of ${spots.filter((s) => s.place).length} spots looked at`
              : 'Confirmed. The file records which spots you looked at.'}
          </Text>
          {row && (
            <Button
              variant={notLooked ? 'secondary' : 'main'}
              size='sm'
              disabled={busy}
              className='flex h-auto flex-col items-center px-4 py-2'
              data-testid='check-confirm'
              onClick={() => confirm(row)}
            >
              <span>confirm {pieceTitle(selected.identity)}</span>
              {notLooked > 0 && (
                <span className='text-micro'>{plural(notLooked, 'spot')} not looked at</span>
              )}
            </Button>
          )}
        </span>
      </Panel>
    </div>
  );
}

/** How many sizes the piece has in this file. */
function sizesOfSeen(scope: DraftScope, identity: string) {
  return new Set(
    scope.manifest.blocks.filter((b) => b.identity === identity).map((b) => b.sizeToken),
  ).size;
}

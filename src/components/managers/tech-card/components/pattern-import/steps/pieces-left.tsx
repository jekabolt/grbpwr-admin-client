// 5a (b9, owner OK 6 Dec 2026 — pieces-step-mockup.html): the pieces step's right column says what
// is left before the file can be written, one row per size that waits for the operator. The
// selected row opens into a card: what is wrong → if you do nothing → how to fix; «look at it»
// opens the place-edit window (place-view.tsx) on that size. Display only: what waits is the
// step's own rule (`waitsForOperator`, the blocker), nothing is counted here that it does not count.
import { useState, type ReactNode } from 'react';
import { Button, Chip, ChipRow, GroupLabel, Text } from 'ui';
import type { PieceCandidate, PieceEdit, PieceFamily } from 'lib/pattern-import/types';
import {
  acceptOutlineEdit,
  shownBase,
  waitsForOperator,
} from 'lib/pattern-import/pieces/accept-outline';
import { placeOutline } from 'lib/pattern-import/pieces/ink-contour/corner';
import { exportedRanks, type ImportSessionApi } from '../use-import-session';
import { PlaceWindow, type PlaceView } from './place-view';
import { leakReason, outlineLocations, outlineReason, remarkLines } from './outline-reasons';

type Session = ImportSessionApi['session'];

/** One size the step waits on. */
export type LeftItem = { family: PieceFamily; candidate: PieceCandidate; key: string };

/** An action of a «left» card (b9, 7 Dec A5: the old question block's answers, moved here). */
export type LeftAction = {
  label: string;
  onClick: () => void;
  main?: boolean;
  pressed?: boolean;
  testid: string;
  /** One line under the button: what the action does (stage 3 mockup #s0). */
  note?: string;
  /** Under «or», as a quiet link: an action that loses a shape (not in this piece, not a piece). */
  quiet?: boolean;
};

/** The sizes of one piece together: one row per piece, its sizes inside (A5). */
export function leftGroups(items: readonly LeftItem[]): LeftItem[][] {
  const groups: LeftItem[][] = [];
  for (const it of items) {
    const g = groups.find((x) => x[0].family.seed === it.family.seed);
    if (g) g.push(it);
    else groups.push([it]);
  }
  return groups;
}

/** The sizes the step waits on, in the blocker's own words (only exported sizes count). */
export function piecesLeft(session: Session): LeftItem[] {
  const mapped = exportedRanks(session.sizes?.map);
  return (session.pieces?.families ?? []).flatMap((family) =>
    family.candidates
      .filter((c) => (!mapped || mapped.has(c.rank)) && waitsForOperator(c, family))
      .map((candidate) => ({ family, candidate, key: `${family.seed}/${candidate.rank}` })),
  );
}

/** What is wrong, in a line or two: the size's own remarks, else why it has no cut. */
function wrongWords(c: PieceCandidate): string[] {
  if (c.outcome === 'closed' && c.guard?.status === 'held') {
    // the remarks of the outline «keep it» accepts and the window shows (`shownBase`)
    const lines = remarkLines(shownBase(c, undefined)?.guard.issues ?? c.guard.issues ?? []);
    return lines.length ? lines : ['the outline check held this outline'];
  }
  if (c.outcome === 'tiny')
    return [`the fill found only a sliver of ${Math.max(1, Math.round(c.areaMm2 / 100))} cm²`];
  if (c.outcome === 'leak') return [leakReason(c, true)];
  return [outlineReason(c)];
}

/** How to fix it, by what the size lacks. */
function fixWords(c: PieceCandidate): string {
  if (c.outcome === 'closed' && c.guard?.status === 'held')
    return 'Look at it: keep the outline if it is where you would cut; if not, use the suggested line or mend it yourself.';
  // b9, 7 Dec: the trace keeps no pair of free ends — no promise of a drawing from one to the other
  if (c.outcome === 'leak') return 'This size has no closed outline here.';
  if (c.outcome === 'tiny')
    return 'Fill from another spot inside the piece, draw the missing stretch, or say the size is not in this piece.';
  return 'Answer the question on the card below.';
}

export function PiecesLeft({
  api,
  items,
  nameOf,
  labelOf,
  selected,
  onSelect,
  onLook,
  actionsOf,
  panelOf,
  placeOf,
}: {
  api: ImportSessionApi;
  items: readonly LeftItem[];
  nameOf: (seed: number) => string;
  labelOf: (rank: number) => string;
  selected: string | null;
  onSelect: (it: LeftItem) => void;
  onLook: (it: LeftItem) => void;
  /** The card's actions beside «look at it» (leak, tiny: fill, draw, not here, not a piece). */
  actionsOf?: (it: LeftItem) => LeftAction[];
  /** Stage 3: a preview or a confirmation in place of «how to fix» while one is open. */
  panelOf?: (it: LeftItem) => ReactNode;
  /** b9, 7 Dec (A): where the row's place is on the sheet («1 of N», or none and why). */
  placeOf?: (it: LeftItem) => ReactNode;
}) {
  if (!items.length) return null;
  const groups = leftGroups(items);
  return (
    <div className='flex flex-col gap-1' data-testid='pieces-left'>
      <GroupLabel>
        {groups.length === items.length
          ? `${items.length} left before the file can be written`
          : `${items.length} sizes of ${groups.length} pieces left before the file can be written`}
      </GroupLabel>
      <ul className='divide-y divide-hairline'>
        {groups.map((group) => {
          const seed = group[0].family.seed;
          const it = group.find((x) => x.key === selected);
          const open = !!it;
          const shown = it ?? group[0];
          const c = shown.candidate;
          const canLook = !!(placeOutline(c) ?? c.operatorSection ?? c.cornerBase);
          const sizes = group.map((x) => labelOf(x.candidate.rank));
          const actions = actionsOf?.(shown) ?? [];
          const loud = actions.filter((a) => !a.quiet);
          const quiet = actions.filter((a) => a.quiet);
          const panel = open ? panelOf?.(shown) : null;
          return (
            <li key={seed} data-left-key={shown.key} data-left-piece={seed}>
              <Button
                variant={open ? 'main' : 'simpleReverse'}
                className='flex h-auto w-full items-center justify-between gap-2 whitespace-normal px-2 py-1.5 text-left'
                aria-expanded={open}
                onClick={() => onSelect(it ?? group[0])}
              >
                <span>
                  {nameOf(seed)} ·{' '}
                  {sizes.length > 1 ? `sizes ${sizes.join(', ')}` : `size ${sizes[0]}`}
                </span>
                <span className='text-micro'>
                  {/* A8: one cause in every size listed is said once, for the piece */}
                  {wrongWords(group[0].candidate)[0]}
                  {group.length > 1 &&
                    group.every(
                      (x) => wrongWords(x.candidate)[0] === wrongWords(group[0].candidate)[0],
                    ) &&
                    ' · the same in each size listed'}
                </span>
              </Button>
              {open && (
                <span className='flex flex-col gap-2 px-2 py-2' data-testid='pieces-left-card'>
                  {group.length > 1 && (
                    <ChipRow>
                      {group.map((x) => (
                        <Chip
                          key={x.key}
                          selected={x.key === shown.key}
                          onClick={() => x.key !== shown.key && onSelect(x)}
                        >
                          {labelOf(x.candidate.rank)}
                        </Chip>
                      ))}
                    </ChipRow>
                  )}
                  <span className='flex flex-col gap-0.5'>
                    <GroupLabel>what is wrong</GroupLabel>
                    {wrongWords(c).map((w) => (
                      <Text key={w} size='micro' component='p'>
                        {w}
                      </Text>
                    ))}
                    {placeOf?.(shown)}
                  </span>
                  <span className='flex flex-col gap-0.5'>
                    <GroupLabel>if you do nothing</GroupLabel>
                    <Text size='micro' component='p'>
                      {`Size ${labelOf(c.rank)} has no confirmed outline, and the file cannot be written.`}
                    </Text>
                  </span>
                  {panel ?? (
                    <span className='flex flex-col gap-1'>
                      <GroupLabel>how to fix</GroupLabel>
                      <Text size='micro' component='p'>
                        {fixWords(c)}
                      </Text>
                      <span className='flex flex-wrap gap-1.5'>
                        {canLook && (
                          <Button
                            variant='main'
                            size='sm'
                            disabled={!!api.session.busy}
                            data-testid='pieces-left-look'
                            onClick={() => onLook(shown)}
                          >
                            look at it
                          </Button>
                        )}
                        {loud.map((a) => (
                          <span key={a.testid} className='flex basis-full flex-col gap-0.5'>
                            <Button
                              variant={a.main && !canLook ? 'main' : 'secondary'}
                              size='sm'
                              aria-pressed={a.pressed}
                              disabled={!!api.session.busy}
                              data-testid={a.testid}
                              onClick={a.onClick}
                            >
                              {a.label}
                            </Button>
                            {a.note && (
                              <Text size='micro' component='p'>
                                {a.note}
                              </Text>
                            )}
                          </span>
                        ))}
                      </span>
                      {quiet.length > 0 && (
                        <span className='flex flex-col items-start gap-0.5'>
                          <GroupLabel>or</GroupLabel>
                          {quiet.map((a) => (
                            <Button
                              key={a.testid}
                              variant='underline'
                              size='sm'
                              disabled={!!api.session.busy}
                              data-testid={a.testid}
                              onClick={a.onClick}
                            >
                              {a.label}
                            </Button>
                          ))}
                        </span>
                      )}
                    </span>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The places of one held size the window walks: its guard remarks, a corner and its spur one. */
export function leftPlaces(it: LeftItem, name: string, size: string): PlaceView[] {
  const c = it.candidate;
  const ring = placeOutline(c) ?? (c.operatorSection ?? c.cornerBase)?.points ?? [];
  const base = c.operatorSection ?? c.cornerBase;
  const issues = base?.guard.issues ?? c.guard?.issues ?? [];
  const locs = outlineLocations(issues, base?.points ?? c.outer);
  if (!locs.length && ring.length)
    return [
      {
        key: `${it.key}/0`,
        seed: c.seed,
        rank: c.rank,
        at: ring[0],
        piece: name,
        size,
        why: ['Held by the outline check', wrongWords(c).join(' · ')],
      },
    ];
  // b9 (B): the headline is THIS place's remark in the same plain words as the list, not the
  // check's label; the size's other remarks are in the window's fold, a held size's line says
  // which place of how many, an open size keeps why it has no cut
  const held = c.outcome === 'closed' && c.guard?.status === 'held';
  return locs.map((l, i) => {
    const own = remarkLines(l.indices.map((j) => issues[j])).join(' · ');
    const which = locs.length > 1 ? `place ${i + 1} of ${locs.length} on this size` : '';
    return {
      key: `${it.key}/${l.issue}`,
      seed: c.seed,
      rank: c.rank,
      at: issues[l.issue].at,
      piece: name,
      size,
      why: [
        own.charAt(0).toUpperCase() + own.slice(1),
        held
          ? which || 'the only place on this size'
          : [wrongWords(c).join(' · '), which].filter(Boolean).join(' · '),
      ],
      issue: { index: l.issue, related: l.indices.filter((j) => j !== l.issue) },
    };
  });
}

/**
 * «The cut is right — keep it» on the pieces step: the held outline accepted as it is — the one
 * `accept-outline` edit of that size (an earlier one replaced). Null when nothing closed is there
 * to accept. On Check the same button only marks the spot kept and writes no edit (check-board).
 */
export function keepOnPieces(edits: readonly PieceEdit[], c: PieceCandidate): PieceEdit[] | null {
  const accept = acceptOutlineEdit(c, undefined);
  if (!accept) return null;
  return [
    ...edits.filter(
      (e) => !(e.kind === 'accept-outline' && e.seed === c.seed && e.rank === c.rank),
    ),
    accept,
  ];
}

/** The window on the pieces step: keep = accept the held outline as it is (the same edit). */
export function PiecesPlaceWindow({
  api,
  item,
  name,
  size,
  onBack,
}: {
  api: ImportSessionApi;
  item: LeftItem;
  name: string;
  size: string;
  onBack: () => void;
}) {
  const [index, setIndex] = useState(0);
  const places = leftPlaces(item, name, size);
  const send = (edits: PieceEdit[]) => void api.dispatch({ type: 'piece-edits', edits });
  return (
    <PlaceWindow
      api={api}
      places={places}
      index={index}
      onIndex={setIndex}
      onKeep={() => {
        const edits = keepOnPieces(api.inputs.edits, item.candidate);
        if (edits) send(edits);
        onBack();
      }}
      onBack={onBack}
      commit={send}
      backLabel='back to the pieces'
      ifNothing={`Size ${size} has no confirmed outline, and the file cannot be written.`}
    />
  );
}

/** What the undo takes back, in the operator's words (5a: the undo row names it). */
export function undoWords(e: PieceEdit | undefined, size: (rank: number) => string): string {
  if (!e) return 'the last edit';
  const sz = 'rank' in e && typeof e.rank === 'number' ? ` · size ${size(e.rank)}` : '';
  switch (e.kind) {
    case 'corner':
      return `the mended outline${sz}`;
    case 'accept-outline':
      return `the accepted outline${sz}`;
    case 'absent-size':
      return `«not here»${sz}`;
    case 'not-a-piece':
      return '«not a piece»';
    case 'bridge':
      return `the drawn stretch${sz}`;
    case 'set-wall':
    case 'wall-override':
      return 'the followed line';
    case 'ignore-line':
      return 'the ignored line';
    case 'shared-line':
      return 'the line shared by sizes';
    case 'shared-outline':
      return 'the shared outline';
    case 'merge':
      return 'the join';
    case 'split':
      return 'the split';
    case 'reseed':
      return 'the fill from another spot';
    default:
      return 'the last edit';
  }
}

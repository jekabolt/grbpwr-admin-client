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
import { Fold } from '../ui-bits';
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

/** The perimeter of the closed size of the piece nearest to `c` (the larger on a tie), mm. */
function nearestClosedPerimeter(c: PieceCandidate, family?: PieceFamily): number | undefined {
  const ring = family?.candidates
    .filter((o) => o.rank !== c.rank && o.outcome === 'closed' && o.outer.length >= 3)
    .sort(
      (x, y) => Math.abs(x.rank - c.rank) - Math.abs(y.rank - c.rank) || y.rank - x.rank,
    )[0]?.outer;
  if (!ring) return undefined;
  return ring.reduce((a, p, i) => {
    const q = ring[(i + 1) % ring.length];
    return a + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);
}

/**
 * The reason a row of the list says (coordinator, 7 Dec): what tells the rows apart for the
 * operator. A size with no closed outline says how much of its line was found; the program's own
 * sentence stays in the card's «What the program found».
 */
export function rowWords(c: PieceCandidate, family?: PieceFamily): string {
  if (c.outcome === 'leak' || c.outcome === 'refused') {
    // coordinator, 7 Dec: the length of the size's found line and its open gaps, not a stroke count;
    // out of the perimeter of the nearest closed size of the piece («~», it is another size's)
    const line = c.stretchLine;
    if (!line || line.foundMm <= 0) return 'no closed outline · nothing found';
    const length = (mm: number) =>
      mm >= 1000 ? `${(mm / 1000).toFixed(1)} m` : `${Math.round(mm)} mm`;
    const whole = nearestClosedPerimeter(c, family);
    const open = line.gaps.filter((g) => !g.closed).length;
    return `no closed outline · ${length(line.foundMm)} of ${whole ? `~${length(whole)}` : 'its line'} found${open ? `, ${open} ${open === 1 ? 'gap' : 'gaps'}` : ''}`;
  }
  return wrongWords(c)[0];
}

const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * The card's one sentence and its question (place-panel mockup, third column, owner «ок» 7 Dec):
 * what is wrong with this size, said once, then what the operator is asked. Every kind of row
 * has its own pair — a held outline, a join that opened the size, a sliver, no closed outline.
 */
export function leftQuestion(c: PieceCandidate, size: string): { what: string; ask: string } {
  if (c.outcome === 'closed' && c.guard?.status === 'held')
    return { what: capital(wrongWords(c)[0]), ask: 'Is the outline where you would cut?' };
  if (c.mergeOpen)
    return {
      what: `Size ${size} lost its closed outline when this piece was joined.`,
      ask: 'Undo the join, or close the size another way?',
    };
  if (c.outcome === 'tiny')
    return {
      what: `Size ${size} closes only a sliver of ${Math.max(1, Math.round(c.areaMm2 / 100))} cm² here.`,
      ask: 'How do you want to close it?',
    };
  if (c.outcome === 'refused')
    return {
      what: `Size ${size} is not told apart from the other sizes on this piece.`,
      ask: `Which line is size ${size}?`,
    };
  return {
    what: `Size ${size} has no closed outline on this piece.`,
    ask: 'How do you want to close it?',
  };
}

/** The label of the folded list of the other tools, by what the two answers are. */
function otherWords(c: PieceCandidate): string {
  return c.outcome === 'closed' && c.guard?.status === 'held'
    ? 'Neither is right — mend it myself'
    : 'Other ways to close it';
}

/** One answer of the card: a full-width button, its line under the label (mockup). */
function Answer({
  a,
  main,
  busy,
}: {
  a: Pick<LeftAction, 'label' | 'note' | 'onClick' | 'pressed' | 'testid'>;
  main: boolean;
  busy: boolean;
}) {
  return (
    <Button
      variant={main ? 'main' : 'secondary'}
      size='lg'
      className='w-full !text-left'
      aria-pressed={a.pressed}
      disabled={busy}
      data-testid={a.testid}
      onClick={a.onClick}
    >
      <span className='block uppercase'>{a.label}</span>
      {a.note && <span className='block normal-case opacity-70'>{a.note}</span>}
    </Button>
  );
}

/** A tool of the folded list: its name, and one line of what it does. */
function Tool({ a, busy }: { a: LeftAction; busy: boolean }) {
  return (
    <Button
      variant='secondary'
      size='xs'
      className='w-full !text-left'
      aria-pressed={a.pressed}
      disabled={busy}
      data-testid={a.testid}
      onClick={a.onClick}
    >
      <span className='flex flex-col items-start'>
        <span className='underline'>{a.label}</span>
        {a.note && <span className='normal-case text-labelColor'>{a.note}</span>}
      </span>
    </Button>
  );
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
          const gi = groups.indexOf(group);
          const it = group.find((x) => x.key === selected);
          const open = !!it;
          const shown = it ?? group[0];
          const c = shown.candidate;
          const canLook = !!(placeOutline(c) ?? c.operatorSection ?? c.cornerBase);
          const sizes = group.map((x) => labelOf(x.candidate.rank));
          const actions = actionsOf?.(shown) ?? [];
          const panel = open ? panelOf?.(shown) : null;
          const busy = !!api.session.busy;
          const size = labelOf(c.rank);
          const q = leftQuestion(c, size);
          // the two answers: «look at it» for a held outline, else the main action (the join's
          // undo first when a join opened the size), then the next one; the rest are folded
          const look: LeftAction[] = canLook
            ? [
                {
                  label: 'Look at it on the sheet',
                  note: 'Keep the outline, or mend it, in the place window.',
                  testid: 'pieces-left-look',
                  onClick: () => onLook(shown),
                },
              ]
            : [];
          const loud = actions.filter((a) => !a.quiet);
          const mains = loud.filter((a) => a.main);
          const ordered = c.mergeOpen
            ? [...mains, ...look, ...loud.filter((a) => !a.main)]
            : [...look, ...mains, ...loud.filter((a) => !a.main)];
          const answers = ordered.slice(0, 2);
          const rest = [...ordered.slice(2), ...actions.filter((a) => a.quiet)];
          const found = [...new Set(wrongWords(c))].filter((w) => capital(w) !== q.what);
          const first = wrongWords(group[0].candidate)[0];
          const same = group.every((x) => wrongWords(x.candidate)[0] === first);
          return (
            <li key={seed} data-left-key={shown.key} data-left-piece={seed}>
              {/* coordinator, 7 Dec (palto p2): two tiers across the full width — the name and the
                  sizes on one line, the reason under it; a narrow column broke the name in four */}
              <Button
                variant={open ? 'main' : 'simpleReverse'}
                className='flex h-auto w-full flex-col items-stretch gap-0.5 whitespace-normal px-2 py-1.5 text-left'
                aria-expanded={open}
                onClick={() => onSelect(it ?? group[0])}
              >
                <span className='block truncate whitespace-nowrap' data-testid='left-row-name'>
                  {`${nameOf(seed)} — ${sizes.length > 1 ? `sizes ${sizes.join(', ')}` : `size ${sizes[0]}`}`}
                </span>
                <span
                  className='block text-micro normal-case opacity-60'
                  data-testid='left-row-why'
                >
                  {/* A8: one cause in every size listed is said once, for the piece */}
                  {rowWords(group[0].candidate, group[0].family)}
                  {group.length > 1 &&
                    group.every(
                      (x) =>
                        rowWords(x.candidate, x.family) ===
                        rowWords(group[0].candidate, group[0].family),
                    ) &&
                    ' · the same in each size listed'}
                </span>
              </Button>
              {open && (
                <span className='flex flex-col gap-3 px-2 py-2' data-testid='pieces-left-card'>
                  {group.length > 1 && (
                    <span className='flex flex-wrap items-center gap-2'>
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
                      {same && (
                        <Text size='micro' variant='label' component='span'>
                          the same in each size listed
                        </Text>
                      )}
                    </span>
                  )}
                  <span className='flex flex-col gap-1' data-testid='left-question'>
                    <Text size='micro' component='p' className='font-bold' data-testid='left-what'>
                      {q.what}
                    </Text>
                    <Text size='micro' component='p'>
                      {q.ask}
                    </Text>
                    {placeOf?.(shown)}
                  </span>
                  {panel ?? (
                    <>
                      <span className='flex flex-col gap-2' data-testid='left-answers'>
                        {answers.map((a, i) => (
                          <Answer key={a.testid} a={a} main={i === 0} busy={busy} />
                        ))}
                      </span>
                      {rest.length > 0 && (
                        <Fold label={otherWords(c)} className='mt-0'>
                          <span className='flex flex-col gap-1.5' data-testid='left-tools'>
                            {rest.map((a) => (
                              <Tool key={a.testid} a={a} busy={busy} />
                            ))}
                          </span>
                        </Fold>
                      )}
                    </>
                  )}
                  {found.length > 0 && (
                    <Fold label={`What the program found (${found.length})`} className='mt-0'>
                      <span className='flex flex-col gap-0.5' data-testid='left-found'>
                        {found.map((w) => (
                          <Text key={w} size='micro' variant='label' component='p'>
                            {w}
                          </Text>
                        ))}
                      </span>
                    </Fold>
                  )}
                  <span
                    className='grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-hairline pt-2'
                    data-testid='left-nav'
                  >
                    <Button
                      variant='secondary'
                      size='xs'
                      className='justify-self-start whitespace-nowrap'
                      disabled={groups.length < 2}
                      onClick={() => onSelect(groups[(gi - 1 + groups.length) % groups.length][0])}
                    >
                      ‹ previous
                    </Button>
                    <span className='flex flex-col items-center'>
                      <Text size='micro' variant='label' component='span'>
                        {`${gi + 1} of ${groups.length}`}
                      </Text>
                      <Button
                        variant='underline'
                        size='xs'
                        data-testid='left-all-rows'
                        onClick={() => onSelect(shown)}
                      >
                        all rows
                      </Button>
                    </span>
                    <Button
                      variant='secondary'
                      size='xs'
                      className='justify-self-end whitespace-nowrap'
                      disabled={groups.length < 2}
                      onClick={() => onSelect(groups[(gi + 1) % groups.length][0])}
                    >
                      next ›
                    </Button>
                  </span>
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

// Place-panel mockup, third column, state after a save (coordinator for the owner, 7 Dec): a «left»
// row the operator's action closed does not vanish without a word — its card says «Closed ✓» and how,
// what is left on the piece, and shows the next size. UI state only: it reads the edits and the
// list, it writes nothing but the undo of the very action it reports.
import { useEffect, useRef, useState } from 'react';
import { Button, Text } from 'ui';
import type { PieceEdit } from 'lib/pattern-import/types';
import type { ImportSessionApi } from '../use-import-session';
import type { LeftItem } from './pieces-left';

/** A row that closed while its card was open: the edits before and after the action. */
export type LeftClosed = {
  key: string;
  seed: number;
  rank: number;
  before: readonly PieceEdit[];
  after: readonly PieceEdit[];
};

/** How the size was closed, from the edits the action added on it (none: the pen, a join undone). */
export function closedWords(
  c: Pick<LeftClosed, 'before' | 'after' | 'seed' | 'rank'>,
  size: (rank: number) => string,
): string {
  const added = c.after.filter((e) => !c.before.includes(e));
  const mine = added.filter((e) => !('seed' in e) || e.seed === c.seed || e.seed == null);
  const e = mine[mine.length - 1] ?? added[added.length - 1];
  if (!e)
    return c.after.length < c.before.length
      ? 'closed again: the join is undone'
      : 'follows the line you showed';
  switch (e.kind) {
    case 'outline-of':
      return e.from == null
        ? 'follows its own line again'
        : `takes the outline of size ${size(e.from)}`;
    case 'shape-from':
      return 'takes the predicted shape you checked';
    case 'stretch':
    case 'found-line':
    case 'stretch-open':
      return 'follows the printed line';
    case 'set-wall':
    case 'wall-override':
      return 'follows the line you named';
    case 'bridge':
      return 'is closed with the stretch you drew';
    case 'reseed':
      return 'is filled from the spot you picked';
    case 'absent-size':
      return 'is left out of the file';
    case 'accept-outline':
      return 'keeps the outline you looked at';
    case 'corner':
      return 'follows the line you mended';
    default:
      return 'is closed';
  }
}

/**
 * Watches the open «left» row: the edits it had while it was on the list, and the moment it left
 * the list after the worker made the pieces again. A row that left is reported once, until the
 * operator moves on (`clear`) or another row closes.
 */
export function useLeftClosed(
  api: ImportSessionApi,
  left: readonly LeftItem[],
  open: string | null | undefined,
) {
  const [closed, setClosed] = useState<LeftClosed | null>(null);
  const seen = useRef<{ it: LeftItem; edits: readonly PieceEdit[] } | null>(null);
  const busy = !!api.session.busy;
  const edits = api.inputs.edits;
  useEffect(() => {
    if (busy) return;
    const it = open ? left.find((x) => x.key === open) : undefined;
    const was = seen.current;
    if (it) {
      seen.current = { it, edits };
      return;
    }
    // the open row is gone from the list while its card was open: the operator's action closed it
    // (the pen writes no piece edit, so the edits need not have moved)
    if (was && was.it.key === open)
      setClosed({
        key: was.it.key,
        seed: was.it.family.seed,
        rank: was.it.candidate.rank,
        before: was.edits,
        after: edits,
      });
    seen.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, left, open, edits]);
  return { closed, clear: () => setClosed(null) };
}

/** The undo of exactly the reported action: only while nothing else was edited since. */
export function undoClosed(api: ImportSessionApi, c: LeftClosed): (() => void) | null {
  const now = api.inputs.edits;
  if (now !== c.after || c.after === c.before) return null;
  const prefix = c.after.length > c.before.length && c.before.every((e, i) => c.after[i] === e);
  return prefix
    ? () => void api.editPieces({ undo: c.after.length - c.before.length })
    : () => void api.dispatch({ type: 'piece-edits', edits: [...c.before] });
}

/** What comes after: the next size of the same piece, else the next row, else nothing. */
export function nextAfter(left: readonly LeftItem[], seed: number): LeftItem | null {
  return left.find((x) => x.family.seed === seed) ?? left[0] ?? null;
}

export function LeftClosedNote({
  closed,
  left,
  piece,
  labelOf,
  busy,
  onUndo,
  onShow,
  nameOf,
}: {
  closed: LeftClosed;
  left: readonly LeftItem[];
  piece: string;
  labelOf: (rank: number) => string;
  busy: boolean;
  onUndo: (() => void) | null;
  onShow: (it: LeftItem) => void;
  /** The next piece's name, for «Show piece …» (item 6 mockup). */
  nameOf?: (seed: number) => string;
}) {
  const size = labelOf(closed.rank);
  const onPiece = left.filter((x) => x.family.seed === closed.seed).length;
  const next = nextAfter(left, closed.seed);
  const out = closedWords(closed, labelOf) === 'is left out of the file';
  return (
    <span
      className='flex flex-col gap-2 px-2 py-2'
      data-testid='left-closed'
      data-left-key={closed.key}
    >
      <Text size='micro' component='p' role='status'>
        <span className='font-bold text-success'>{out ? 'Done ✓' : 'Closed ✓'}</span>
        {` Size ${size} of ${piece} ${closedWords(closed, labelOf)}. `}
        {onUndo && (
          <Button
            variant='underline'
            size='xs'
            className='inline'
            disabled={busy}
            data-testid='left-closed-undo'
            onClick={onUndo}
          >
            Undo
          </Button>
        )}
      </Text>
      {/* the action did change the edits, but later ones were made since: its undo is not lost,
          it is in the step's edit list (coordinator, 7 Dec: not silent) */}
      {!onUndo && closed.after !== closed.before && (
        <Text size='micro' variant='label' component='p' data-testid='left-closed-undo-later'>
          Undo is in the edit list — later edits were made since.
        </Text>
      )}
      <Text size='micro' component='p' data-testid='left-closed-left'>
        {onPiece === 0
          ? 'No size is left on this piece.'
          : `${onPiece} ${onPiece === 1 ? 'size is' : 'sizes are'} left on this piece.`}
      </Text>
      {next ? (
        <Button
          variant='main'
          size='lg'
          className='w-full !text-left'
          disabled={busy}
          data-testid='left-closed-next'
          onClick={() => onShow(next)}
        >
          <span className='block uppercase'>
            {next.family.seed === closed.seed
              ? `Show size ${labelOf(next.candidate.rank)}`
              : nameOf
                ? `Show ${nameOf(next.family.seed)}`
                : 'Show the next row'}
          </span>
          {next.family.seed !== closed.seed && (
            <span className='block normal-case opacity-70'>
              {(() => {
                const open = left.filter((x) => x.family.seed === next.family.seed);
                return `${open.length} ${open.length === 1 ? 'size' : 'sizes'} open: ${open
                  .map((x) => labelOf(x.candidate.rank))
                  .join(', ')}`;
              })()}
            </span>
          )}
        </Button>
      ) : (
        <Text size='micro' component='p' className='font-bold' data-testid='left-closed-all'>
          All rows are closed — go on to the next step.
        </Text>
      )}
    </span>
  );
}

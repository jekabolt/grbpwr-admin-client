// Item 6, step 1 (pieces-left-list-mockup.html, coordinator for the owner 7 Dec): the sizes the
// outline check could not tell apart — the sheet's size key was not read — one row per size with
// its two actions side by side and its own count, instead of ten chips. It stays first: until a
// size has a line of its own, «on the print» below is measured against lines of any size.
// Display only: the actions are the ones that existed (the sheet pen, «as drawn» and its undo).
import type { ReactNode } from 'react';
import { Button, GroupLabel, Text } from 'ui';
import { plural } from '../stages';

export type ApartRow = {
  rank: number;
  /** Pieces where the size waits (not told apart). */
  waiting: number;
  /** Pieces where the operator wrote it as drawn. */
  drawn: number;
  /** Of `drawn`, those that keep the outline the operator had closed them with. */
  kept: number;
};

/** One row per size, smallest first: a size counts when it waits or was written as drawn. */
export function apartRows(
  unchecked: ReadonlyMap<number, ReadonlySet<number>>,
  asDrawn: ReadonlyMap<number, ReadonlySet<number>>,
  kept: ReadonlyMap<number, ReadonlySet<number>>,
): ApartRow[] {
  return [...new Set([...unchecked.keys(), ...asDrawn.keys()])]
    .sort((a, b) => a - b)
    .map((rank) => ({
      rank,
      waiting: unchecked.get(rank)?.size ?? 0,
      drawn: asDrawn.get(rank)?.size ?? 0,
      kept: kept.get(rank)?.size ?? 0,
    }));
}

export function SizesApart({
  rows,
  labelOf,
  busy,
  penOn,
  onPen,
  onAsDrawn,
  pen,
}: {
  rows: readonly ApartRow[];
  labelOf: (rank: number) => string;
  busy: boolean;
  /** The size whose sheet pen is open, if any. */
  penOn: number | null;
  onPen: (rank: number) => void;
  onAsDrawn: (rank: number, on: boolean) => void;
  /** The open pen's panel, shown under its row. */
  pen: ReactNode;
}) {
  if (!rows.length) return null;
  const open = rows.filter((r) => r.waiting > 0).length;
  return (
    <span className='flex flex-col gap-1 px-2 py-1' data-testid='pieces-unchecked'>
      <span className='flex items-baseline justify-between gap-2'>
        <GroupLabel>1 · tell the sizes apart</GroupLabel>
        <Text size='micro' variant='label' component='span' data-testid='apart-count'>
          {open ? `${open} of ${rows.length} sizes` : 'all told apart'}
        </Text>
      </span>
      {open > 0 && (
        <Text size='micro' component='p'>
          The size key was not read. Show one line of each size, or accept it as drawn — first: the
          measures below are taken against the lines you show.
        </Text>
      )}
      <span className='flex flex-col divide-y divide-hairline'>
        {rows.map((r) => {
          const size = labelOf(r.rank);
          return (
            <span key={r.rank} className='flex flex-col' data-testid={`apart-${size}`}>
              <span className='grid grid-cols-[3rem_1fr_auto] items-center gap-2 py-1'>
                <Text size='micro' component='span' className='font-bold'>
                  {size}
                </Text>
                {r.waiting > 0 ? (
                  <>
                    <Text size='micro' variant='label' component='span'>
                      {plural(r.waiting, 'piece')}
                    </Text>
                    <span className='flex items-center gap-2'>
                      <Button
                        variant={penOn === r.rank ? 'main' : 'secondary'}
                        size='xs'
                        aria-pressed={penOn === r.rank}
                        data-testid={`unchecked-pen-${size}`}
                        onClick={() => onPen(r.rank)}
                      >
                        Show its line
                      </Button>
                      <Button
                        variant='underline'
                        size='xs'
                        disabled={busy}
                        data-testid={`unchecked-asdrawn-${size}`}
                        onClick={() => onAsDrawn(r.rank, true)}
                      >
                        as drawn
                      </Button>
                    </span>
                  </>
                ) : (
                  <>
                    <Text
                      size='micro'
                      component='span'
                      className='text-success'
                      data-testid={`unchecked-done-${size}`}
                    >
                      {r.kept
                        ? `as drawn — not checked ✓ · ${r.kept} of ${plural(r.drawn, 'piece')} keep your outline`
                        : 'as drawn — not checked ✓'}
                    </Text>
                    <Button
                      variant='underline'
                      size='xs'
                      disabled={busy}
                      data-testid={`unchecked-undo-${size}`}
                      onClick={() => onAsDrawn(r.rank, false)}
                    >
                      Undo
                    </Button>
                  </>
                )}
              </span>
              {penOn === r.rank && pen}
            </span>
          );
        })}
      </span>
    </span>
  );
}

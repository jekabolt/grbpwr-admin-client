// Coordinator for the owner, 7 Dec: the sizes the file writes on the operator's word — «written as
// drawn» (not checked against the print) and «taken from size» (another size's shape or outline) —
// are ONE group, a row per size, its undo on the right. Before, each was its own paragraph in its
// own place, and only the last «taken from» had an undo.
import { Button, GroupLabel, Text } from 'ui';
import type { PieceEdit } from 'lib/pattern-import/types';
import { plural } from '../stages';

export type WrittenRow = {
  key: string;
  text: string;
  testid: string;
  undoTestid: string;
  undo: () => void;
};

/** The rows: as drawn by size, then each «taken from» answer in the order it was given. */
export function writtenRows({
  edits,
  asDrawn,
  keptBy,
  labelOf,
  nameOf,
  undoAsDrawn,
  undoEdit,
}: {
  edits: readonly PieceEdit[];
  /** rank → the pieces it is written as drawn on. */
  asDrawn: ReadonlyMap<number, ReadonlySet<number>>;
  /** rank → those of its as-drawn pieces the operator had closed another way (shape, copy, strokes). */
  keptBy?: ReadonlyMap<number, ReadonlySet<number>>;
  labelOf: (rank: number) => string;
  nameOf: (seed: number) => string;
  undoAsDrawn: (rank: number) => void;
  undoEdit: (e: PieceEdit) => void;
}): WrittenRow[] {
  const drawn = [...asDrawn.keys()]
    .sort((a, b) => a - b)
    .map((r) => ({
      key: `d${r}`,
      text: keptBy?.get(r)?.size
        ? `Size ${labelOf(r)} as drawn: written for ${plural(asDrawn.get(r)!.size, 'piece')}; on ${keptBy.get(r)!.size} of them it keeps the outline you closed it with.`
        : `Size ${labelOf(r)} · written as drawn on ${plural(asDrawn.get(r)!.size, 'piece')}, not checked against the print`,
      testid: `unchecked-done-${labelOf(r)}`,
      undoTestid: `unchecked-undo-${labelOf(r)}`,
      undo: () => undoAsDrawn(r),
    }));
  const taken = edits.flatMap((e, i): WrittenRow[] => {
    if (e.kind === 'shape-from') {
      const from = e.from
        .slice()
        .sort((a, b) => Math.abs(a - e.rank) - Math.abs(b - e.rank) || a - b)[0];
      return [
        {
          key: `s${i}`,
          text: `Size ${labelOf(e.rank)} of piece ${nameOf(e.seed)} · taken from size ${labelOf(from)} (its shape, checked against the print)`,
          testid: 'shape-done',
          undoTestid: 'shape-undo',
          undo: () => undoEdit(e),
        },
      ];
    }
    if (e.kind === 'outline-of' && e.from != null)
      return [
        {
          key: `o${i}`,
          text: `Size ${labelOf(e.rank)} of piece ${nameOf(e.seed)} · taken from size ${labelOf(e.from)} (its outline as it is)`,
          testid: 'outline-of-done',
          undoTestid: 'outline-of-undo',
          undo: () => undoEdit(e),
        },
      ];
    return [];
  });
  return [...drawn, ...taken];
}

export function WrittenStack({ rows, busy }: { rows: readonly WrittenRow[]; busy: boolean }) {
  if (!rows.length) return null;
  return (
    <span className='flex flex-col gap-1 px-2 py-1' data-testid='written-stack'>
      <GroupLabel>written as drawn / taken from size</GroupLabel>
      <span className='flex flex-col divide-y divide-hairline'>
        {rows.map((r) => (
          <span key={r.key} className='grid grid-cols-[1fr_auto] items-start gap-2 py-1'>
            <Text size='micro' component='p' data-testid={r.testid}>
              {r.text}
            </Text>
            <Button
              variant='underline'
              size='xs'
              disabled={busy}
              data-testid={r.undoTestid}
              onClick={r.undo}
            >
              Undo
            </Button>
          </span>
        ))}
      </span>
      <Text size='micro' variant='label' component='p'>
        The file records each of these, and the check step says it again.
      </Text>
    </span>
  );
}

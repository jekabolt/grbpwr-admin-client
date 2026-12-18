// Stage 3 (owner OK 7 Dec 2026, pieces-no-line-mockup.html): the panels a «left» card shows in
// place of «how to fix» while the operator weighs one action — the shape from a neighbour size
// (#b1), «not in this piece» (#c1). Display only: each confirmation is one edit the operator presses.
import { Button, GroupLabel, Text } from 'ui';
import { plural } from '../stages';

export function ShapeChoice({
  size,
  from,
  busy,
  onUse,
  onCancel,
}: {
  size: string;
  /** The anchor size the shape is named after (the nearer one). */
  from: string;
  busy: boolean;
  onUse: () => void;
  onCancel: () => void;
}) {
  return (
    <span className='flex flex-col gap-1' data-testid='left-shape-panel'>
      <GroupLabel>{`shape from size ${from}`}</GroupLabel>
      <Button variant='main' size='sm' disabled={busy} data-testid='shape-use' onClick={onUse}>
        {`Use it for size ${size}`}
      </Button>
      <Button variant='underline' size='sm' data-testid='shape-cancel' onClick={onCancel}>
        Cancel
      </Button>
    </span>
  );
}

export function AbsentConfirm({
  size,
  piece,
  others,
  busy,
  onYes,
  onBack,
}: {
  size: string;
  piece: string;
  others: string[];
  busy: boolean;
  onYes: () => void;
  onBack: () => void;
}) {
  return (
    <span className='flex flex-col gap-1' data-testid='left-absent-panel'>
      <GroupLabel>{`size ${size} is not in this piece`}</GroupLabel>
      <Text size='micro' component='p'>
        {`The file will be written without size ${size} of ${piece}.${others.length ? ` Sizes ${others.join(', ')} of it stay.` : ''} Use this only if the pattern really does not have this size.`}
      </Text>
      <Button variant='main' size='sm' disabled={busy} data-testid='absent-yes' onClick={onYes}>
        {`Yes, leave size ${size} out of this piece`}
      </Button>
      <Button variant='underline' size='sm' onClick={onBack}>
        Back
      </Button>
    </span>
  );
}

/** One click's worth of lines for size N (worker `pen-preview`), in one scope. */
export type PenLook = {
  mode: 'dash' | 'rhythm';
  chains: number[];
  lengthMm: number;
  rows: { row: string; n: number; mm: number }[];
  pieces: number[];
  reopen: { seed: number; rank: number }[];
};

/**
 * Stage 3 (mockup #a1–#a3, b9 7 Dec): «Show me the line of size N». What one click (and every look
 * added to it) gives the size — on the whole sheet and on this piece — before anything is saved:
 * the lines lit on the sheet, what they belong to now, the outlines that may open, the answers the
 * new reading drops. Display only; the two saves are the operator's.
 */
export function PenChoice({
  size,
  looks,
  all,
  piece,
  dropped,
  labelOf,
  pieceName,
  busy,
  onSaveAll,
  onSavePiece,
  onAgain,
  onCancel,
}: {
  size: string;
  /** Each look clicked so far (a second click ADDS one), whole-sheet scope. */
  looks: PenLook[];
  /** The union of the looks, whole sheet / this piece only. */
  all: PenLook;
  /** Absent when the pen is opened for the whole sheet (no piece of its own). */
  piece?: PenLook;
  /** Answers of the details step a new reading drops (asked again). */
  dropped: number;
  labelOf: (rank: number) => string;
  pieceName: (seed: number) => string;
  busy: boolean;
  onSaveAll: () => void;
  onSavePiece?: () => void;
  onAgain: () => void;
  onCancel: () => void;
}) {
  const own = `size ${size}`;
  const taken = all.rows.filter((r) => r.row !== own);
  // palto, 8 Dec: without this the operator cannot see whether the look holds the size at all
  const already = all.rows.find((r) => r.row === own);
  return (
    <span className='flex flex-col gap-1' data-testid='left-pen-panel'>
      <GroupLabel>{`the line of size ${size}`}</GroupLabel>
      {/* owner, 7 Dec: one status line, then only what the save would change elsewhere */}
      <Text size='micro' component='p' data-testid='pen-all'>
        {`${plural(all.chains.length, 'line')} on ${plural(all.pieces.length, 'piece')} (lit)${
          piece ? ` · ${piece.chains.length} on this piece` : ''
        }${looks.length > 1 ? ` · ${looks.length} looks` : ''}${already ? '' : ` · none is size ${size} now`}`}
      </Text>
      {taken.length > 0 && (
        <Text size='micro' component='p' data-testid='pen-taken'>
          {`takes lines now read as ${taken.map((r) => r.row).join(', ')}`}
        </Text>
      )}
      {all.reopen.length > 0 && (
        <Text size='micro' component='p' data-testid='pen-reopen'>
          {`reopens ${all.reopen
            .map((o) => `${pieceName(o.seed)} size ${labelOf(o.rank)}`)
            .join(', ')}`}
        </Text>
      )}
      {dropped > 0 && (
        <Text size='micro' component='p' data-testid='pen-dropped'>
          {`${plural(dropped, 'answer')} of the details step asked again`}
        </Text>
      )}
      <GroupLabel>your decision</GroupLabel>
      {/* coordinator, 7 Dec: the default is the piece the operator is on — a look clicked on one
          piece renames lines on every piece only when the operator asks for it */}
      {piece && onSavePiece && (
        <Button
          variant='main'
          size='sm'
          disabled={busy || !piece.chains.length}
          data-testid='pen-save-piece'
          onClick={onSavePiece}
        >
          Only on this piece
        </Button>
      )}
      <Button
        variant={piece && onSavePiece ? 'secondary' : 'main'}
        size='sm'
        disabled={busy}
        data-testid='pen-save-all'
        onClick={onSaveAll}
      >
        {`For size ${size} on all pieces`}
      </Button>
      <Button variant='underline' size='sm' data-testid='pen-again' onClick={onAgain}>
        Not this line — I will click another
      </Button>
      <Button variant='underline' size='sm' data-testid='pen-cancel' onClick={onCancel}>
        Cancel
      </Button>
    </span>
  );
}

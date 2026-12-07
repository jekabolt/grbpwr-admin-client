// Stage 3 (owner OK 7 Dec 2026, pieces-no-line-mockup.html): the panels a «left» card shows in
// place of «how to fix» while the operator weighs one action — the shape from a neighbour size
// (#b1), «not in this piece» (#c1). Display only: each confirmation is one edit the operator presses.
import { Button, GroupLabel, Text } from 'ui';
import type { ShapeMeasure } from 'lib/pattern-import/pieces/shape-from';
import { plural } from '../stages';

const m = (mm: number) => (mm >= 1000 ? `${(mm / 1000).toFixed(1)} m` : `${Math.round(mm)} mm`);

export function ShapeChoice({
  size,
  from,
  anchors,
  measure,
  labelOf,
  busy,
  onUse,
  onShowLine,
  onCancel,
}: {
  size: string;
  /** The anchor size the shape is named after (the nearer one). */
  from: string;
  anchors: [string, string];
  measure: ShapeMeasure;
  labelOf: (rank: number) => string;
  busy: boolean;
  onUse: () => void;
  onShowLine?: () => void;
  onCancel: () => void;
}) {
  const pct = measure.lengthMm ? Math.round((100 * measure.onPrintMm) / measure.lengthMm) : 0;
  return (
    <span className='flex flex-col gap-1' data-testid='left-shape-panel'>
      <GroupLabel>{`shape from size ${from}`}</GroupLabel>
      <Text size='micro' component='p' data-testid='shape-on-print'>
        {`lies on printed lines: ${pct} % of ${m(measure.lengthMm)}`}
      </Text>
      <Text size='micro' component='p' data-testid='shape-no-print'>
        {`no print under it: ${m(measure.noPrintMm)} — red on the sheet`}
      </Text>
      {measure.onOther.map((o) => (
        <Text key={o.rank} size='micro' component='p' data-testid='shape-on-other'>
          {`runs on the outline of size ${labelOf(o.rank)} for ${m(o.mm)} — black dotted on the sheet`}
        </Text>
      ))}
      <Text size='micro' component='p'>
        {`built from sizes ${anchors[0]} and ${anchors[1]}`}
      </Text>
      <GroupLabel>your decision</GroupLabel>
      <Text size='micro' component='p'>
        {`Blue is where sizes ${anchors[0]} and ${anchors[1]} put size ${size}. It is not read from the line of size ${size}: it is a prediction, checked against what is printed. Look at the red and the dotted stretches first.`}
      </Text>
      <Button variant='main' size='sm' disabled={busy} data-testid='shape-use' onClick={onUse}>
        {`Use it for size ${size}`}
      </Button>
      <Text size='micro' component='p'>
        {`The file marks this size as taken from ${from}.`}
      </Text>
      {onShowLine && (
        <Button variant='secondary' size='sm' disabled={busy} onClick={onShowLine}>
          No — I will show the line myself
        </Button>
      )}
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
  const kind = (k: PenLook['mode']) =>
    k === 'dash' ? 'one PDF dash pattern' : 'one rhythm of separate strokes';
  return (
    <span className='flex flex-col gap-1' data-testid='left-pen-panel'>
      <GroupLabel>{`the line of size ${size}`}</GroupLabel>
      {looks.map((l, i) => (
        <Text key={i} size='micro' component='p' data-testid='pen-look'>
          {`${looks.length > 1 ? `look ${i + 1}: ` : ''}drawn as ${kind(l.mode)} — ${plural(l.chains.length, 'line')}, ${m(l.lengthMm)}`}
        </Text>
      ))}
      <Text size='micro' component='p' data-testid='pen-all'>
        {`On the whole sheet: ${plural(all.chains.length, 'line')}, ${m(all.lengthMm)}, on ${plural(all.pieces.length, 'piece')} — lit on the sheet`}
      </Text>
      {piece && (
        <Text size='micro' component='p' data-testid='pen-piece'>
          {`On this piece: ${plural(piece.chains.length, 'line')}, ${m(piece.lengthMm)}`}
        </Text>
      )}
      <Text size='micro' component='p' data-testid='pen-already'>
        {already
          ? `already read as size ${size}: ${plural(already.n, 'line')}, ${m(already.mm)}`
          : `none of them is read as size ${size} now`}
      </Text>
      {taken.map((r) => (
        <Text key={r.row} size='micro' component='p' data-testid='pen-taken'>
          {`now read as ${r.row}: ${plural(r.n, 'line')}, ${m(r.mm)}`}
        </Text>
      ))}
      {all.reopen.length > 0 && (
        <Text size='micro' component='p' data-testid='pen-reopen'>
          {`would reopen ${plural(all.reopen.length, 'outline')}: ${all.reopen
            .map((o) => `${pieceName(o.seed)} size ${labelOf(o.rank)}`)
            .join(', ')} — they go back to «left»`}
        </Text>
      )}
      {dropped > 0 && (
        <Text size='micro' component='p' data-testid='pen-dropped'>
          {`${plural(dropped, 'answer')} of the details step will be asked again (the lines are read anew)`}
        </Text>
      )}
      <GroupLabel>your decision</GroupLabel>
      <Button
        variant='main'
        size='sm'
        disabled={busy}
        data-testid='pen-save-all'
        onClick={onSaveAll}
      >
        {`For size ${size} on all pieces`}
      </Button>
      {piece && onSavePiece && (
        <Button
          variant='secondary'
          size='sm'
          disabled={busy || !piece.chains.length}
          data-testid='pen-save-piece'
          onClick={onSavePiece}
        >
          Only on this piece
        </Button>
      )}
      <Text size='micro' component='p'>
        Click another line to add its look to these.
      </Text>
      <Button variant='underline' size='sm' data-testid='pen-again' onClick={onAgain}>
        Not this line — I will click another
      </Button>
      <Button variant='underline' size='sm' data-testid='pen-cancel' onClick={onCancel}>
        Cancel
      </Button>
    </span>
  );
}

// Details B (2), details-step-simple-mockup.html (coordinator for the owner, 8 Dec): the step is a
// list of pieces, not a queue. Each row says in one line what the program read; a row with a
// question is red and its question opens inside the row (the place is shown on the piece); the
// file-wide questions sit in the «All pieces» row on top. Rows the program read with nothing to
// ask fold into «+ N pieces read · show». Display only: the questions, their cards and their
// answers are the step's own (details.tsx `problemCard`).
import { useState, type ReactNode } from 'react';
import type { PieceSpec, SeedId } from 'lib/pattern-import/types';
import { cn } from 'lib/utility';
import { Button, Text } from 'ui';
import { plural } from '../stages';
import type { ProgramRead } from './details-read';

/**
 * What the program read on a piece, in one line: «cut 2 on fold · fabric, lining · grain ✓ ·
 * 4 notches» (the marks are added by the row); null when the piece is not built yet — its row
 * says what is wrong instead.
 */
export function readLine(spec: PieceSpec | undefined, grain: boolean): string | null {
  if (!spec) return null;
  const cut = `cut ${spec.piecesPerGarment}${spec.unfoldedFold ? ' on fold' : ''}`;
  const notches = Math.max(0, ...spec.sizes.map((z) => z.notches.length));
  return [
    cut,
    spec.fabrics.join(', ') || null,
    grain ? 'grain ✓' : null,
    notches ? plural(notches, 'notch', 'notches') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export type ListQ = { key: string; seed: SeedId | null; label: string };

export type ListRow = {
  seed: SeedId;
  title: string;
  read: string | null;
  /** Open questions of this piece, in queue order. */
  asks: ListQ[];
  /** The program's answers on this piece (each with «change»). */
  reads: ProgramRead[];
  /** The operator answered a question here on this run. */
  answered: boolean;
  /** Holes and inner lines written as marking, in words (null: none). */
  marks?: string | null;
};

/** Rows in the order of the pieces; the questions of each keep the queue's order. */
export function listRows<Q extends ListQ>(
  pieces: readonly { seed: SeedId; title: string; read: string | null; marks?: string | null }[],
  asks: readonly Q[],
  reads: readonly ProgramRead[],
  answered: ReadonlySet<SeedId>,
): { file: Q[]; rows: (ListRow & { asks: Q[] })[] } {
  const known = new Set(pieces.map((p) => p.seed));
  return {
    file: asks.filter((q) => q.seed == null || !known.has(q.seed)),
    rows: pieces.map((p) => ({
      ...p,
      asks: asks.filter((q) => q.seed === p.seed),
      reads: reads.filter((r) => r.seed === p.seed),
      answered: answered.has(p.seed),
    })),
  };
}

/** The header count: «3 questions · 14 pieces», «nothing left · 14 pieces». */
export const countWords = (questions: number, pieces: number) =>
  `${questions ? plural(questions, 'question') : 'nothing left'} · ${plural(pieces, 'piece')}`;

export function DetailsList<Q extends ListQ>({
  file,
  rows,
  fileReads,
  activeKey,
  card,
  busy,
  undoSeed,
  onOpen,
  onChange,
  onUndo,
  onMarks,
}: {
  file: readonly Q[];
  rows: readonly (ListRow & { asks: Q[] })[];
  /** The program's answers for the whole file (the outline). */
  fileReads: readonly ProgramRead[];
  activeKey: string | null;
  /** The open question's card, drawn inside its row. */
  card: ReactNode;
  busy: boolean;
  /** The piece of the operator's last answer: its row offers «undo» (null: the file row). */
  undoSeed: SeedId | null | undefined;
  onOpen: (q: Q | null, seed: SeedId | null) => void;
  onChange: (r: ProgramRead) => void;
  onUndo: () => void;
  /** «remove» on a row's marks line: the box over what is not part of the piece. */
  onMarks?: (seed: SeedId) => void;
}) {
  const [showRead, setShowRead] = useState(false);
  // 6f, 8 Dec: a row is one line; a click on it opens what can be changed there
  const [expanded, setExpanded] = useState<SeedId | null>(null);
  const quiet = (r: ListRow) => !r.asks.length && !r.answered && expanded !== r.seed;
  const hidden = rows.filter(quiet);
  const shown = rows.filter((r) => !quiet(r) || showRead);
  const asked = (asks: readonly Q[]) => asks.find((q) => q.key === activeKey);

  const line = (key: string, words: string, act: string, onClick: () => void, testid: string) => (
    <span key={key} className='flex items-baseline gap-2'>
      <Text size='micro' variant='label' component='span'>
        {`${words} —`}
      </Text>
      <Button variant='underline' size='xs' disabled={busy} data-testid={testid} onClick={onClick}>
        {act}
      </Button>
    </span>
  );
  const changeLines = (reads: readonly ProgramRead[]) =>
    reads.map((r) => line(r.key, r.words, 'change', () => onChange(r), 'details-read-change'));

  const row = (
    key: string,
    seed: SeedId | null,
    title: string,
    read: string | null,
    asks: readonly Q[],
    reads: readonly ProgramRead[],
    answered: boolean,
    marks?: string | null,
  ) => {
    const open = asked(asks);
    const isOpen = seed == null || expanded === seed;
    const summary = [read, marks].filter(Boolean).join(' · ');
    return (
      <li
        key={key}
        className={cn(
          'flex flex-col gap-1 py-2',
          (open || (seed != null && isOpen)) && 'bg-pageBg',
        )}
        data-testid='details-row'
        data-row-seed={seed ?? 'file'}
        data-row-ask={asks.length ? 'yes' : undefined}
        data-row-open={isOpen ? 'yes' : undefined}
      >
        <Button
          variant='simpleReverse'
          className='flex h-auto w-full flex-col items-start justify-start gap-0.5 whitespace-normal p-0 text-left normal-case'
          onClick={() => {
            if (seed != null) setExpanded((e) => (e === seed ? null : seed));
            onOpen(asks[0] ?? null, seed);
          }}
        >
          <Text
            size='micro'
            component='span'
            className={cn('font-bold', asks.length && 'text-error')}
          >
            {title}
          </Text>
          {summary && (
            <Text size='micro' variant='label' component='span'>
              {summary}
            </Text>
          )}
          {!open && asks[0] && (
            <Text size='micro' component='span' className='text-error'>
              {asks[0].label}
            </Text>
          )}
        </Button>
        {isOpen && changeLines(reads)}
        {isOpen && marks && seed != null && (
          <span className='flex items-baseline gap-2' data-testid='details-marks-line'>
            <Text size='micro' variant='label' component='span'>
              {`${marks} · written as marking · not part of the piece? —`}
            </Text>
            <Button
              variant='underline'
              size='xs'
              disabled={busy}
              data-testid='details-marks-remove'
              onClick={() => onMarks?.(seed)}
            >
              remove a label
            </Button>
          </span>
        )}
        {answered && !asks.length && (
          <span className='flex items-baseline gap-2'>
            <Text size='micro' variant='label' component='span'>
              answered by you
            </Text>
            {undoSeed === seed && (
              <Button
                variant='underline'
                size='xs'
                disabled={busy}
                data-testid='details-undo'
                onClick={onUndo}
              >
                undo
              </Button>
            )}
          </span>
        )}
        {open && (
          <div className='flex flex-col gap-1' data-testid='details-row-question'>
            {card}
          </div>
        )}
      </li>
    );
  };

  return (
    <ul className='flex flex-col divide-y divide-hairline' data-testid='details-list'>
      {(file.length > 0 || fileReads.length > 0) &&
        row('file', null, 'All pieces', null, file, fileReads, false)}
      {shown.map((r) =>
        row(String(r.seed), r.seed, r.title, r.read, r.asks, r.reads, r.answered, r.marks),
      )}
      {hidden.length > 0 && (
        <li className='flex items-baseline gap-2 py-2'>
          <Text size='micro' variant='label' component='span'>
            {`+ ${plural(hidden.length, 'piece')} read`}
          </Text>
          <Button
            variant='underline'
            size='xs'
            data-testid='details-show-read'
            onClick={() => setShowRead((v) => !v)}
          >
            {showRead ? 'hide' : 'show'}
          </Button>
        </li>
      )}
    </ul>
  );
}

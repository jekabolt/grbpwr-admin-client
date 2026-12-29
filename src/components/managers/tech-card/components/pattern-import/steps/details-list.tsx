// Expand a piece to inspect the program's readings or edit its markings.
import { useState } from 'react';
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
    spec.fabrics
      .map((name) =>
        name.startsWith('TECH_CARD_BOM_PURPOSE_')
          ? name.slice('TECH_CARD_BOM_PURPOSE_'.length).toLowerCase()
          : name,
      )
      .join(', ') || null,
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

export function DetailsList({
  rows,
  fileReads,
  busy,
  onSelect,
  onChange,
  onMarks,
  selected,
}: {
  rows: readonly ListRow[];
  fileReads: readonly ProgramRead[];
  busy: boolean;
  selected: SeedId | null;
  onSelect: (seed: SeedId) => void;
  onChange: (read: ProgramRead) => void;
  onMarks: (seed: SeedId) => void;
}) {
  const [expanded, setExpanded] = useState<SeedId | null>(selected);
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
    asks: readonly ListQ[],
    reads: readonly ProgramRead[],
    answered: boolean,
    marks?: string | null,
  ) => {
    const isOpen = seed == null || expanded === seed;
    const summary = [read, marks].filter(Boolean).join(' · ');
    return (
      <li
        key={key}
        className={cn('flex flex-col gap-1 py-1', seed != null && isOpen && 'bg-pageBg')}
        data-testid='details-row'
        data-row-seed={seed ?? 'file'}
        data-row-ask={asks.length ? 'yes' : undefined}
        data-row-open={isOpen ? 'yes' : undefined}
      >
        <Button
          variant='simpleReverse'
          className='flex h-auto w-full flex-col items-start gap-1 p-0 text-left normal-case'
          aria-expanded={isOpen}
          onClick={() => {
            if (seed != null) setExpanded((e) => (e === seed ? null : seed));
            if (seed != null) onSelect(seed);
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
            <Text
              size='micro'
              variant='label'
              component='span'
              className='min-w-0 whitespace-normal'
              title={summary}
            >
              {summary}
            </Text>
          )}
          {isOpen && asks[0] && (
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
        {isOpen && answered && !asks.length && (
          <span className='flex items-baseline gap-2'>
            <Text size='micro' variant='label' component='span'>
              answered by you
            </Text>
          </span>
        )}
      </li>
    );
  };

  return (
    <ul className='flex flex-col divide-y divide-hairline' data-testid='details-list'>
      {fileReads.length > 0 && row('file', null, 'All pieces', null, [], fileReads, false)}
      {rows.map((r) =>
        row(String(r.seed), r.seed, r.title, r.read, r.asks, r.reads, r.answered, r.marks),
      )}
    </ul>
  );
}
